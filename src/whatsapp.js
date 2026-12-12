// whatsapp.js - Baileys connection: QR login, session persistence, auto-reconnect,
// group add + bill message sending + activity logs (shown on the dashboard)
const fs = require('fs');
const path = require('path');
const pino = require('pino');
const qrcode = require('qrcode');
const {
  default: makeWASocket,
  useMultiFileAuthState,
  fetchLatestBaileysVersion,
  DisconnectReason,
} = require('@whiskeysockets/baileys');
const config = require('./config');
const template = require('./template');

let sock = null;
let status = 'starting'; // starting | waiting_qr | connecting | connected | logged_out
let qrDataUrl = null;
let lastConnectedAt = null;
let lastQrAt = null;
let groupCache = null; // { id, subject }
let logs = []; // newest first, max 100
let billMsgs = {}; // pathano bill message id -> masked number (delivery status track)

const logger = pino({ level: process.env.LOG_LEVEL || 'warn' });

function isReady() {
  return status === 'connected' && sock !== null;
}

// mask phone: first 3 + last 4 digits (shurur 3 digit e country code dekha jay)
function maskPhone(p) {
  const s = String(p || '').replace(/\D/g, '');
  if (s.length <= 8) return s;
  return s.slice(0, 3) + '****' + s.slice(-4);
}

function pushLog(type, msg) {
  logs.unshift({ t: new Date().toISOString(), type, msg: String(msg) });
  if (logs.length > 100) logs.pop();
}

function getLogs() {
  return logs;
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

// sendMessage er response theke bill message id mone rakhi,
// pore messages.update e deliver/read/fail status dekhi
function rememberBillMsg(sent, mask) {
  try {
    const id = sent && sent.key && sent.key.id;
    if (id) {
      billMsgs[id] = mask;
      const ids = Object.keys(billMsgs);
      if (ids.length > 50) delete billMsgs[ids[0]]; // memory cap
    }
  } catch (e) { /* ignore */ }
}

// Resolve the target group JID.
// 1) GROUP_INVITE_LINK (primary): get group id from invite info; if the bot
//    account is not a member yet, it JOINS the group via the invite link.
//    User should then make the bot a group ADMIN so it can add customers.
// 2) GROUP_NAME (fallback): match among groups the account already joined.
async function findGroupId() {
  if (!isReady()) {
    const err = new Error('WhatsApp connected nei. Dashboard e giye QR scan korun.');
    err.code = 'NOT_CONNECTED';
    throw err;
  }
  if (groupCache) return groupCache;

  // --- 1) invite link path ---
  if (config.groupInviteCode) {
    try {
      const meta = await sock.groupGetInviteInfo(config.groupInviteCode);
      const gid = meta && meta.id;
      if (gid) {
        const groups = await sock.groupFetchAllParticipating();
        if (groups[gid]) {
          // already joined
          groupCache = gid;
          return gid;
        }
        // not a member yet -> join via invite link
        await sock.groupAcceptInvite(config.groupInviteCode);
        pushLog('group', 'Bot group e invite link diye join korlo');
        groupCache = gid;
        return gid;
      }
    } catch (e) {
      logger.warn({ e }, 'invite link resolve failed, trying GROUP_NAME lookup');
      pushLog('warn', 'Invite link resolve fail - GROUP_NAME diye khujchi');
    }
  }

  // --- 2) name fallback ---
  const groups = await sock.groupFetchAllParticipating();
  const wanted = String(config.groupName || '').trim().toLowerCase();
  const exact = Object.values(groups).find(
    (g) => g.subject && g.subject.toLowerCase() === wanted
  );
  const loose = Object.values(groups).find(
    (g) => g.subject && g.subject.toLowerCase().includes(wanted)
  );
  const g = exact || loose;
  if (!g) {
    const names = Object.values(groups)
      .map((x) => x.subject)
      .join(', ');
    const err = new Error(
      `Group khuje paoa gelo na. GROUP_INVITE_LINK thik ache kina check korun (invite link expire hole group admin theke notun link nin), othoba GROUP_NAME er sathe group er naam milan. Present groups: ${names || 'none'}`
    );
    err.code = 'GROUP_NOT_FOUND';
    pushLog('error', 'Group khuje paoa jay ni - invite link / group name check korun');
    throw err;
  }
  groupCache = g.id;
  return g.id;
}

// 1) Add the customer to the group (bot account must be a group ADMIN)
//    - group e ar kono bill details/message jabe NA
// 2) Full bill message sent PERSONALLY to the customer
async function sendBill({ phone, billNo, amount, party, date }) {
  if (!isReady()) {
    const err = new Error('WhatsApp connected nei. Dashboard e giye QR scan korun.');
    err.code = 'NOT_CONNECTED';
    throw err;
  }

  const gid = await findGroupId();
  let addResult = 'skipped_no_phone';
  let personalResult = 'skipped_no_phone';
  let jid = null;

  if (phone) {
    jid = config.toJid(phone);
    if (!jid) {
      // number clearly invalid - kono silent send NA (bill kokhono ajaira jabe na)
      addResult = 'bad_number';
      personalResult = 'bad_number';
      pushLog('error', `Number ta valid na: ${maskPhone(phone)} - 10 digit local number (jemon 1712345678) othoba country code soho din (jemon 919876543210 / 8801712345678)`);
    } else {
      // COUNTRY_CODE mismatch dhora: Indian mobile 6-9 diye shuru hoy.
      // onno digit diye shuru hole number/COUNTRY_CODE bhul - agei warning.
      const rawD = String(phone).replace(/\D/g, '').replace(/^0+/, '');
      if (config.countryCode === '91' && rawD.length === 10 && !/^[6-9]/.test(rawD)) {
        pushLog('warn', `${maskPhone(jid)} number ta Indian format e mile na (Indian mobile 6-9 diye shuru hoy). Bangladesh er customer hole Render e COUNTRY_CODE=880 din`);
      }
      try {
        const metadata = await sock.groupMetadata(gid);
        const ownJid = String((sock.user && sock.user.id) || '').split(':')[0];
        const ownParticipant = (metadata.participants || []).find((p) =>
          String(p.id || p.jid || '').split(':')[0] === ownJid
        );
        const isAdmin = ownParticipant &&
          (ownParticipant.admin === 'admin' || ownParticipant.admin === 'superadmin' || ownParticipant.admin === true);
        if (!isAdmin) {
          addResult = 'cannot_add - QR login account is not a group admin';
          pushLog('error', 'Customer add bondho: QR login WhatsApp account group ADMIN noy');
        } else {
          const res = await sock.groupParticipantsUpdate(gid, [jid], 'add');
          const r = res && res[0];
          const code = r ? r.status : null;
          if (code === 200) {
            addResult = 'added';
            pushLog('group', `Customer ${maskPhone(jid)} group e add hoyeche`);
          } else if (code === 409) {
            addResult = 'already_in_group';
            pushLog('group', `Customer ${maskPhone(jid)} already group e ache`);
          } else if (code === 403) {
            addResult = 'cannot_add - bot account group ADMIN kina check korun, na hole privacy setting / number WhatsApp e nei';
            pushLog('error', `${maskPhone(jid)} add kora jay ni - bot ADMIN kina check korun`);
          } else if (code === 404) {
            addResult = 'number_not_on_whatsapp';
            pushLog('error', `${maskPhone(jid)} ei number WhatsApp e nei`);
          } else {
            addResult = 'add_failed_code_' + (code === undefined ? 'unknown' : code);
            pushLog('error', `${maskPhone(jid)} add fail (code ${code})`);
          }
        }
      } catch (e) {
        addResult = 'add_error: ' + (e.message || 'unknown');
        pushLog('error', 'Group add error: ' + (e.message || 'unknown'));
      }
    }
  }

  const shop = config.shopName;

  // NOTE: group e kono message jay na - only customer add

  // --- personal bill message to the customer (retry + delivery log) ---
  // Dashboard er "Customer Reply Message" box e custom message set korle OI message jabe
  // ({shop} {billno} {party} {amount} {date} placeholder bill er asol data diye boshbe).
  // Khali rakle niche er default bill message jabe.
  let text;
  if (template.hasCustom()) {
    text = template.render(template.getTemplate(), { billNo, amount, party, date });
  } else {
    const pLines = [];
    pLines.push(`*${shop}* - Aapnar Bill`);
    if (billNo) pLines.push(`Bill No : ${billNo}`);
    if (party) pLines.push(`Party   : ${party}`);
    if (amount) pLines.push(`Amount  : Rs. ${amount}`);
    if (date) pLines.push(`Date    : ${date}`);
    pLines.push('');
    pLines.push('Dhonnobad! Aapnar kharid er jonno.');
    text = pLines.join('\n');
  }

  if (jid) {
    await sleep(600); // group add er por thik moto propagate hote choto wait
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const sent = await sock.sendMessage(jid, { text });
        personalResult = 'sent';
        rememberBillMsg(sent, maskPhone(jid));
        pushLog('bill', `Bill pathano holo ${maskPhone(jid)} - Bill ${billNo || '-'} Rs. ${amount || '-'} ("Bill DELIVERED" log ta asle customer paise)`);
        break;
      } catch (e) {
        if (attempt === 1) {
          pushLog('warn', `Bill pathate prothom bar fail holo ${maskPhone(jid)} - abar try korchi...`);
          await sleep(2000);
        } else {
          personalResult = 'send_failed: ' + (e.message || 'unknown');
          pushLog('error', `Bill pathate FAIL ${maskPhone(jid)}: ` + (e.message || 'unknown'));
        }
      }
    }
  }

  return { added: addResult, personalMessage: personalResult, groupJid: gid, customerJid: jid };
}

// Send a plain text message to the fixed group (extra / manual use)
async function sendGroupText(text) {
  const gid = await findGroupId();
  await sock.sendMessage(gid, { text });
  pushLog('group', 'Group e manual message pathano hoyeche');
  return gid;
}

async function resetSession() {
  groupCache = null;
  try {
    fs.rmSync(config.authDir, { recursive: true, force: true });
    fs.mkdirSync(config.authDir, { recursive: true });
  } catch (e) {
    logger.error({ e }, 'failed to reset auth dir');
  }
}

let starting = false;
async function startWhatsApp() {
  if (starting) return;
  starting = true;
  try {
    const { state, saveCreds } = await useMultiFileAuthState(config.authDir);
    const { version } = await fetchLatestBaileysVersion();

    sock = makeWASocket({
      version,
      auth: state,
      browser: ['Ubuntu', 'Chrome', '20.0.04'],
      printQRInTerminal: false, // QR dashboard e dekhano hobe
      logger,
      markOnlineOnConnect: false,
    });

    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('connection.update', async (u) => {
      if (u.qr) {
        status = 'waiting_qr';
        lastQrAt = new Date();
        pushLog('qr', 'Notun QR ready - dashboard theke scan korun');
        try {
          qrDataUrl = await qrcode.toDataURL(u.qr, { width: 320, margin: 1 });
        } catch (e) {
          logger.error({ e }, 'qr encode failed');
        }
      }

      if (u.connection === 'connecting') status = 'connecting';

      if (u.connection === 'open') {
        status = 'connected';
        qrDataUrl = null;
        lastConnectedAt = new Date();
        groupCache = null;
        pushLog('connect', 'WhatsApp CONNECTED - ekhon bill dile customer add hobe');
        logger.info('WhatsApp connected');
      }

      if (u.connection === 'close') {
        const code = u.lastDisconnect?.error?.output?.statusCode;
        if (code === DisconnectReason.loggedOut) {
          // Phone theke logout hoye geche -> session delete kore fresh QR dekhate hobe
          status = 'logged_out';
          qrDataUrl = null;
          pushLog('error', 'Phone theke logout hoyeche - notun QR scan korte hobe');
          await resetSession();
          setTimeout(startWhatsApp, 3000);
        } else {
          status = 'connecting';
          pushLog('warn', 'Connection chole geche - auto reconnect hocche...');
          // temporary drop (restart, timeout...) -> reconnect
          setTimeout(startWhatsApp, 5000);
        }
      }
    });

    // Outgoing bill er delivery status track kori - customer bill ASOLE paayechhe
    // kina seta dashboard er Activity Log e dekha jabe
    sock.ev.on('messages.update', (updates) => {
      for (const u of updates || []) {
        const id = u && u.key && u.key.id;
        if (!id || !billMsgs[id]) continue;
        const st = u.update && u.update.status;
        const who = billMsgs[id];
        // Baileys status: 0=ERROR, 2=SERVER_ACK, 3=DELIVERY_ACK, 4=READ, 5=PLAYED
        if (st === 3) {
          pushLog('bill', `Bill DELIVERED holo ${who} - customer er WhatsApp e paoa geche`);
        } else if (st === 4 || st === 5) {
          pushLog('bill', `Customer ${who} bill ta READ korlo`);
          delete billMsgs[id];
        } else if (st === 0) {
          pushLog('error', `Bill deliver FAIL ${who} - number ta WhatsApp e nei othoba thik nei`);
          delete billMsgs[id];
        }
      }
    });

    // Incoming messages: we do NOT auto-reply, just make sure nothing crashes
    sock.ev.on('messages.upsert', () => { /* intentionally ignored */ });
  } catch (e) {
    logger.error({ e }, 'startWhatsApp failed');
    pushLog('error', 'WhatsApp start fail: ' + (e.message || 'unknown'));
    status = 'connecting';
    setTimeout(startWhatsApp, 10000);
  } finally {
    starting = false;
  }
}

function getStatus() {
  return {
    status,
    connected: isReady(),
    group: config.groupInviteCode ? 'via invite link (' + config.groupInviteCode + ')' : config.groupName,
    authDir: path.basename(path.resolve(config.authDir)),
    lastConnectedAt,
    lastQrAt,
    qrReady: !!qrDataUrl,
  };
}

function getQrDataUrl() {
  return qrDataUrl;
}

module.exports = { startWhatsApp, getStatus, getQrDataUrl, isReady, sendBill, sendGroupText, getLogs, pushLog };
