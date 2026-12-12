// whatsapp.js - Baileys connection: QR login, session persistence, auto-reconnect,
// group add + bill message sending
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

let sock = null;
let status = 'starting'; // starting | waiting_qr | connecting | connected | logged_out
let qrDataUrl = null;
let lastConnectedAt = null;
let lastQrAt = null;
let groupCache = null; // { id, subject }

const logger = pino({ level: process.env.LOG_LEVEL || 'warn' });

function isReady() {
  return status === 'connected' && sock !== null;
}

// Resolve the target group JID.
// 1) GROUP_INVITE_LINK (primary): get group id from invite info; if the bot
//    account is not a member yet, it JOINS the group via the invite link.
//    User should then make the bot a group ADMIN so it can add customers.
// 2) GROUP_NAME (fallback): match among groups the account already joined.
async function findGroupId() {
  if (!isReady()) {
    const err = new Error('WhatsApp connected nei. /qr page e giye QR scan korun.');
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
        groupCache = gid;
        return gid;
      }
    } catch (e) {
      logger.warn({ e }, 'invite link resolve failed, trying GROUP_NAME lookup');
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
    throw err;
  }
  groupCache = g.id;
  return g.id;
}

// 1) Add the customer to the group (bot account must be a group ADMIN)
//    - group e ar kono bill details/message jabe NA
// 2) Full bill message sent PERSONALLY to the customer
// Returns a small result object so the API can report what happened
async function sendBill({ phone, billNo, amount, party, date }) {
  if (!isReady()) {
    const err = new Error('WhatsApp connected nei. /qr page e giye QR scan korun.');
    err.code = 'NOT_CONNECTED';
    throw err;
  }

  const gid = await findGroupId();
  let addResult = 'skipped_no_phone';
  let jid = null;

  if (phone) {
    jid = config.toJid(phone);
    if (!jid.startsWith(config.countryCode) && !/^\d+@s\.whatsapp\.net$/.test(jid)) {
      addResult = 'bad_number';
    } else {
      try {
        const res = await sock.groupParticipantsUpdate(gid, [jid], 'add');
        const r = res && res[0];
        const code = r ? r.status : null;
        if (code === 200) addResult = 'added';
        else if (code === 409) addResult = 'already_in_group';
        else if (code === 403)
          addResult =
            'cannot_add - bot account group ADMIN kina check korun, na hole privacy setting / number WhatsApp e nei';
        else if (code === 404) addResult = 'number_not_on_whatsapp';
        else addResult = 'add_failed_code_' + (code === undefined ? 'unknown' : code);
      } catch (e) {
        addResult = 'add_error: ' + (e.message || 'unknown');
      }
    }
  }

  const shop = config.shopName;

  // NOTE: group e kono message jay na - only customer add

  // --- personal bill message to the customer ---
  const pLines = [];
  pLines.push(`*${shop}* - Aapnar Bill`);
  if (billNo) pLines.push(`Bill No : ${billNo}`);
  if (party) pLines.push(`Party   : ${party}`);
  if (amount) pLines.push(`Amount  : Rs. ${amount}`);
  if (date) pLines.push(`Date    : ${date}`);
  pLines.push('');
  pLines.push('Dhonnobad! Aapnar kharid er jonno.');

  let personalResult = 'skipped_no_phone';
  if (jid) {
    try {
      await sock.sendMessage(jid, { text: pLines.join('\n') });
      personalResult = 'sent';
    } catch (e) {
      personalResult = 'send_failed: ' + (e.message || 'unknown');
    }
  }

  return { added: addResult, personalMessage: personalResult, groupJid: gid, customerJid: jid };
}

// Send a plain text message to the fixed group (extra / manual use)
async function sendGroupText(text) {
  const gid = await findGroupId();
  await sock.sendMessage(gid, { text });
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
      printQRInTerminal: false, // QR web page e dekhano hobe
      logger,
      markOnlineOnConnect: false,
    });

    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('connection.update', async (u) => {
      if (u.qr) {
        status = 'waiting_qr';
        lastQrAt = new Date();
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
        logger.info('WhatsApp connected');
      }

      if (u.connection === 'close') {
        const code = u.lastDisconnect?.error?.output?.statusCode;
        if (code === DisconnectReason.loggedOut) {
          // Phone theke logout hoye geche -> session delete kore fresh QR dekhate hobe
          status = 'logged_out';
          qrDataUrl = null;
          await resetSession();
          setTimeout(startWhatsApp, 3000);
        } else {
          status = 'connecting';
          // temporary drop (restart, timeout...) -> reconnect
          setTimeout(startWhatsApp, 5000);
        }
      }
    });

    // Incoming messages: we do NOT auto-reply, just make sure nothing crashes
    sock.ev.on('messages.upsert', () => { /* intentionally ignored */ });
  } catch (e) {
    logger.error({ e }, 'startWhatsApp failed');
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

module.exports = { startWhatsApp, getStatus, getQrDataUrl, isReady, sendBill, sendGroupText };
