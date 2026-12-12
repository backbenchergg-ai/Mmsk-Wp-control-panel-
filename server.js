// server.js - Main dashboard: QR login + live logs + copyable Busy URLs
//
// Endpoints:
//   GET /                  -> MAIN DASHBOARD: QR scan + status + logs + Busy URL copy boxes (no key)
//   GET /dashboard-data    -> dashboard poll data: status + QR + logs + reply template (no key)
//   POST /template         -> save customer reply message set from dashboard (no key)
//   GET /panel             -> control panel: direct number likhe WhatsApp group e add (no key)
//   GET|POST /add          -> add customer to group + send personal bill (no key)
//   GET /qr                -> WhatsApp QR login page (old page, still works)
//   GET /qr-data           -> QR image + status (JSON)
//   GET /status            -> connection status JSON
//   GET /bill              -> Busy SMS gateway URL target (structured params)
//   GET /sms               -> Busy generic SMS text form (message parsed)
//   POST /bill             -> same as GET /bill but JSON body (manual/API use)
//   GET /send              -> send a custom text message to the group (manual)

const express = require('express');
const config = require('./src/config');
const { startWhatsApp, getStatus, getQrDataUrl, sendBill, sendGroupText, getLogs, pushLog } = require('./src/whatsapp');
const { parseBillQuery, parseMessage } = require('./src/bill');
const template = require('./src/template');

const app = express();
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// ---------- API key check ----------
function checkKey(req, res, next) {
  const key =
    (req.query && req.query.key) ||
    (req.headers && req.headers['x-api-key']) ||
    (req.body && req.body.key);
  if (!config.apiKey || String(key) === String(config.apiKey)) return next();
  return res.status(401).json({ ok: false, error: 'invalid or missing key - main panel theke Busy URL copy korun' });
}

// build base url from request (works on any domain render gives you)
function baseUrl(req) {
  const proto = (req.headers && req.headers['x-forwarded-proto']) || req.protocol || 'https';
  const host = (req.headers && req.headers['x-forwarded-host']) || (req.headers && req.headers.host) || '';
  return proto + '://' + host;
}

// Always show the REAL working key so the Busy URL can be copied as-is (no substitution).
// API_KEY env set korle sei key dekhabe, na korle built-in default key (directly works).
function busyKey() {
  return config.apiKey || 'change-this-secret-key';
}

const STYLE = `
 body{font-family:system-ui,sans-serif;background:#0b141a;color:#eee;margin:0;padding:24px}
 .card{background:#111b21;border-radius:16px;padding:24px;max-width:560px;margin:16px auto;box-shadow:0 4px 24px rgba(0,0,0,.4)}
 h2{color:#25d366;margin-top:0}
 h3{color:#9ad;margin:18px 0 8px;font-size:15px}
 label{display:block;margin:12px 0 4px;font-size:14px;color:#9ad}
 input{width:100%;box-sizing:border-box;padding:10px;border-radius:8px;border:1px solid #2a3942;background:#0b141a;color:#eee;font-size:15px}
 button{margin-top:16px;width:100%;padding:12px;border:none;border-radius:8px;background:#25d366;color:#0b141a;font-size:16px;font-weight:bold;cursor:pointer}
 button:disabled{opacity:.6}
 #result{margin-top:14px;font-size:14px;white-space:pre-wrap}
 textarea{width:100%;box-sizing:border-box;padding:10px;border-radius:8px;border:1px solid #2a3942;background:#0b141a;color:#eee;font-size:14px;font-family:system-ui,sans-serif;resize:vertical}
 #tplres{margin-top:10px;font-size:13px}
 .note{font-size:12px;color:#7a8a99}
 .pill{display:inline-block;padding:6px 14px;border-radius:20px;font-weight:bold;font-size:14px}
 .on{background:#25d366;color:#0b141a}
 .off{background:#f0b100;color:#0b141a}
 .qrwrap{text-align:center}
 .qrwrap img{border-radius:8px;background:#fff;padding:10px}
 .copyrow{display:flex;gap:6px;margin-bottom:6px}
 .copyrow input{flex:1;font-size:12px;padding:8px}
 .copybtn{width:auto;margin-top:0;padding:8px 14px;font-size:13px;background:#2a3942;color:#25d366}
 #logbox{background:#0b141a;border-radius:8px;padding:10px;max-height:260px;overflow-y:auto;font-size:12.5px;line-height:1.7}
 .lg-connect{color:#25d366}.lg-group{color:#53bdeb}.lg-bill{color:#e0c341}.lg-error{color:#ff6b6b}.lg-warn{color:#f0b100}.lg-qr{color:#9ad}
`;

// ---------- MAIN DASHBOARD (no key) ----------
app.get('/', (req, res) => {
  const base = baseUrl(req);
  const k = busyKey();
  const smsUrl = `${base}/sms?key=${k}&mobile=<mob>&message=<text>`;
  const billUrl = `${base}/bill?key=${k}&mobile={MOBILE}&billno={BILLNO}&amount={AMOUNT}&party={PARTY}&date={DATE}`;
  res.type('html').send(`<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>MMSK WhatsApp Control Panel</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>${STYLE}</style></head><body>
<div class="card">
 <h2>MMSK WhatsApp Bill Bot</h2>
 <p>WhatsApp Status: <span id="status" class="pill off">Loading...</span></p>
 <div id="qrwrap" class="qrwrap" style="display:none">
   <h3>WhatsApp Login QR</h3>
   <img id="qrimg" alt="QR">
   <p>Mobile WhatsApp open kore:<br><b>Settings &gt; Linked Devices &gt; Link a Device</b><br>die ei QR scan korun</p>
 </div>
 <p id="qrnote" class="note">Connected thakle QR dekha jabe na. Logout hole fresh QR ekhanei asbe.</p>
</div>

<div class="card">
 <h3>Busy te bosanor URL (copy button e chapun)</h3>
 <div class="copyrow">
   <input id="smsurl" readonly value="${smsUrl.replace(/</g, '&lt;').replace(/>/g, '&gt;')}">
   <button class="copybtn" onclick="cp('smsurl',this)">COPY</button>
 </div>
 <p class="note">Busy &gt; Administration &gt; Configuration &gt; SMS API Configuration &gt; Add New Format &gt; ei URL "SMS API" te paste korun. Parameter: Mobile = &lt;mob&gt;, Message = &lt;text&gt;</p>
 <div class="copyrow">
   <input id="billurl" readonly value="${billUrl.replace(/</g, '&lt;').replace(/>/g, '&gt;')}">
   <button class="copybtn" onclick="cp('billurl',this)">COPY</button>
 </div>
 <p class="note">Browser e khule manual test korar URL (mobile/billno/amount bosiye test korun).</p>
</div>

<div class="card">
 <h3>Customer Reply Message (bill er por auto jabe)</h3>
 <textarea id="tpl" rows="8" placeholder="*{shop}* - Aapnar Bill&#10;Bill No : {billno}&#10;Party : {party}&#10;Amount : Rs. {amount}&#10;Date : {date}&#10;&#10;Dhonnobad! Aapnar kharid er jonno."></textarea>
 <button id="tplsave" onclick="saveTpl()">SAVE MESSAGE</button>
 <div id="tplres"></div>
 <p class="note">Busy te bill save hole ei message ta customer er personal chat e automatically jabe. {shop} {billno} {party} {amount} {date} &mdash; ei gulo te bill er asol data boshbe. Khali kore save korle default bill message jabe.</p>
</div>

<div class="card">
 <h3>Customer Add Panel</h3>
 <label>Customer WhatsApp Number *</label>
 <input id="mobile" placeholder="9876543210 (othoba 919876543210)" inputmode="numeric">
 <label>Bill No</label>
 <input id="billno" placeholder="101">
 <label>Amount</label>
 <input id="amount" placeholder="500">
 <label>Party / Customer Name</label>
 <input id="party" placeholder="Rahim">
 <label>Date</label>
 <input id="date" placeholder="${new Date().toISOString().slice(0, 10)}">
 <button id="go" onclick="addNow()">WhatsApp Group e Add + Bill Pathao</button>
 <div id="result"></div>
 <p class="note">Shudhu number dileo customer group e add hobe + personal chat e bill jabe (bill no/amount dile bill e details dekhabe). Bill na gele niche Activity Log dekhun - "Bill DELIVERED" na asle number ta / COUNTRY_CODE (India 91, Bangladesh 880) thik ache kina check korun. Group e kono bill message jay na.</p>
</div>

<div class="card">
 <h3>Activity Log (auto refresh)</h3>
 <div id="logbox">Loading...</div>
</div>

<script>
async function poll(){
  try{
    const r = await fetch('/dashboard-data');
    const d = await r.json();
    const s = document.getElementById('status');
    if(d.connected){ s.className='pill on'; s.textContent='Connected - Ready'; document.getElementById('qrwrap').style.display='none'; document.getElementById('qrnote').textContent='WhatsApp connected ache. Ekhon Busy theke bill dilei customer group e add hobe + personal bill jabe.'; }
    else { s.className='pill off'; s.textContent='Not Connected ('+d.status+')'; if(d.qr){ document.getElementById('qrwrap').style.display='block'; document.getElementById('qrimg').src=d.qr; document.getElementById('qrnote').textContent='QR scan korun - 3 sec por por refresh hocche.'; } }
    const box = document.getElementById('logbox');
    if(d.logs && d.logs.length){
      const cls = {connect:'lg-connect',group:'lg-group',bill:'lg-bill',error:'lg-error',warn:'lg-warn',qr:'lg-qr'};
      box.innerHTML = d.logs.map(function(l){
        const t = l.t ? l.t.slice(11,19) : '';
        const c = cls[l.type] || '';
        return '<div class="'+c+'"><b>'+t+'</b> '+l.msg+'</div>';
      }).join('');
    } else { box.textContent = 'Ekhono kono activity nei.'; }
    const tpl = document.getElementById('tpl');
    if(tpl && !tpl.dataset.loaded && typeof d.template === 'string'){ tpl.value = d.template; tpl.dataset.loaded = '1'; }
  }catch(e){}
  setTimeout(poll, 3000);
}
function cp(id, btn){
  const el = document.getElementById(id);
  const txt = el.value.replace(/&lt;/g,'<').replace(/&gt;/g,'>');
  if(navigator.clipboard){ navigator.clipboard.writeText(txt).then(function(){ btn.textContent='COPIED!'; setTimeout(function(){ btn.textContent='COPY'; },1500); }); }
  else { el.select(); document.execCommand('copy'); btn.textContent='COPIED!'; setTimeout(function(){ btn.textContent='COPY'; },1500); }
}
async function addNow(){
  const b = document.getElementById('go');
  const out = document.getElementById('result');
  const mobile = document.getElementById('mobile').value.trim();
  if(!mobile){ out.innerHTML='<span style="color:#f0b100">Number din!</span>'; return; }
  b.disabled = true; out.textContent = 'Sending...';
  try{
    const r = await fetch('/add', { method:'POST', headers:{'Content-Type':'application/json'},
      body: JSON.stringify({
        mobile,
        billno: document.getElementById('billno').value.trim(),
        amount: document.getElementById('amount').value.trim(),
        party: document.getElementById('party').value.trim(),
        date: document.getElementById('date').value.trim()
      })});
    const d = await r.json();
    if(d.ok){ out.innerHTML = '<span style="color:#25d366">' + d.msg + '</span>'; }
    else { out.innerHTML = '<span style="color:#ff6b6b">' + d.error + '</span>'; }
  }catch(e){ out.innerHTML = '<span style="color:#ff6b6b">Error: ' + e.message + '</span>'; }
  b.disabled = false;
}
async function saveTpl(){
  const b = document.getElementById('tplsave');
  const out = document.getElementById('tplres');
  b.disabled = true; out.textContent = 'Saving...';
  try{
    const r = await fetch('/template', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ text: document.getElementById('tpl').value }) });
    const d = await r.json();
    if(d.ok){ out.innerHTML = '<span style="color:#25d366">Save holo! ' + (d.savedToDisk ? 'Disk e thakbe - restart por o thakbe.' : 'Disk nei - restart hole abar set korte hobe.') + '</span>'; }
    else { out.innerHTML = '<span style="color:#ff6b6b">Save fail holo, abar try korun</span>'; }
  }catch(e){ out.innerHTML = '<span style="color:#ff6b6b">Error: ' + e.message + '</span>'; }
  b.disabled = false;
}
poll();
</script></body></html>`);
});

// dashboard poll data (no key)
app.get('/dashboard-data', (req, res) => {
  const st = getStatus();
  res.json({ ...st, qr: getQrDataUrl() || undefined, logs: getLogs(), template: template.getTemplate() });
});

// ---------- customer reply message (dashboard theke set kora jay) ----------
// Busy te bill hole customer ke je reply/message jabe - seta dashboard er
// "Customer Reply Message" box theke set kora hoy. Disk thakle file e save hoy.
app.post('/template', (req, res) => {
  const text = req.body && typeof req.body.text === 'string' ? req.body.text : '';
  const r = template.setTemplate(text);
  if (text.trim()) {
    pushLog('bill', r.savedToDisk
      ? 'Customer reply message UPDATE holo - disk e save holo, restart por o thakbe'
      : 'Customer reply message UPDATE holo - disk nei, restart hole abar set korte hobe');
  } else {
    pushLog('bill', 'Customer reply message khali kora holo - DEFAULT bill message jabe');
  }
  res.json({ ok: true, savedToDisk: r.savedToDisk });
});

// ---------- control panel (kept for compatibility) ----------
function friendlyResult(r) {
  const map = {
    added: 'Group e add hoyeche + bill personal chat e pathano hoyeche',
    already_in_group: 'Customer already group e ache. Personal bill message pathano hoyeche.',
    cannot_add: 'Group e add kora jay ni - bot account ke group ADMIN banate hobe (Group Info > Make Admin)',
    number_not_on_whatsapp: 'Ei number ta WhatsApp e nei',
    bad_number: 'Number ta thik nei - 10 digit local number (jemon 1712345678) othoba country code soho din (919876543210 / 8801712345678). Render e COUNTRY_CODE (India 91 / Bangladesh 880) thik ache kina o dekhun',
    sent: 'personal chat e PATHANO HOYECHHE - Activity Log e "Bill DELIVERED" dekhle customer paise',
    skipped_no_phone: 'number deya hoy ni',
  };
  const add = map[r.added] || r.added;
  const pm = map[r.personalMessage] || r.personalMessage;
  return `Add: ${add} | Personal bill: ${pm}`;
}

app.get('/panel', (req, res) => {
  res.redirect('/');
});

// Open add endpoint (no key) - used by dashboard panel and your own website
async function handleOpenAdd(data, res) {
  try {
    const result = await sendBill(data);
    res.json({ ok: true, msg: friendlyResult(result), ...result });
  } catch (e) {
    res.status(e.code === 'NOT_CONNECTED' ? 503 : e.code === 'GROUP_NOT_FOUND' ? 404 : 500).json({
      ok: false,
      error: e.message,
    });
  }
}

app.get('/add', (req, res) => handleOpenAdd(parseBillQuery(req.query), res));
app.post('/add', (req, res) => handleOpenAdd(parseBillQuery({ ...(req.query || {}), ...(req.body || {}) }), res));

// ---------- QR login page (old, still works) ----------
app.get('/qr', checkKey, (req, res) => {
  res.type('html').send(`<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>WhatsApp QR Login</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>${STYLE}</style></head><body>
<div class="card qrwrap"><h2>WhatsApp Bill Bot</h2><div id="state">Loading...</div>
<div id="qrbox" style="display:none"><img id="qrimg" alt="QR"><p>WhatsApp open kore:<br><b>Settings &gt; Linked Devices &gt; Link a Device</b><br>die ei QR scan korun</p></div>
</div>
<script>
async function poll(){
  try{
    const r = await fetch('/dashboard-data');
    const d = await r.json();
    const s = document.getElementById('state');
    if(d.status==='connected'){ document.getElementById('qrbox').style.display='none'; s.innerHTML='<span class="ok">Connected!</span>'; return; }
    if(d.qr){ document.getElementById('qrbox').style.display='block'; document.getElementById('qrimg').src=d.qr; s.textContent='QR scan korun...'; }
    else if(d.status==='logged_out'){ s.textContent='Phone theke logout hoyeche. Fresh QR er jonno page refresh korun.'; }
    else { s.textContent='Status: '+d.status; }
  }catch(e){ document.getElementById('state').textContent='Connection error, retrying...'; }
  setTimeout(poll, 3000);
}
poll();
</script></body></html>`);
});

// QR image data + status (polled)
app.get('/qr-data', checkKey, (req, res) => {
  const st = getStatus();
  res.json({ ...st, qr: getQrDataUrl() || undefined });
});

// ---------- status ----------
app.get('/status', checkKey, (req, res) => res.json({ ok: true, ...getStatus() }));

// ---------- main bill endpoint (Busy SMS gateway URL) ----------
async function handleBill(data, res) {
  try {
    const result = await sendBill(data);
    res.json({ ok: true, ...result, bill: data });
  } catch (e) {
    res.status(e.code === 'GROUP_NOT_FOUND' ? 404 : 500).json({
      ok: false,
      error: e.message,
      hint: e.code || undefined,
    });
  }
}

app.get('/bill', checkKey, (req, res) => {
  handleBill(parseBillQuery(req.query), res);
});

// Busy's generic SMS gateway form: /sms?mobile={MOBILE}&message={MESSAGE}
app.get('/sms', checkKey, (req, res) => {
  handleBill(parseMessage(req.query.message, req.query), res);
});

// POST version (JSON body) for manual/API use
app.post('/bill', checkKey, (req, res) => {
  handleBill(parseBillQuery({ ...(req.query || {}), ...(req.body || {}) }), res);
});

// ---------- manual send ----------
app.get('/send', checkKey, async (req, res) => {
  if (!req.query.text) return res.status(400).json({ ok: false, error: '?text= missing' });
  try {
    const gid = await sendGroupText(String(req.query.text));
    res.json({ ok: true, groupJid: gid });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

app.listen(config.port, () => {
  console.log(`WhatsApp Bill Bot running on port ${config.port}`);
  console.log(`  Dashboard : / (QR + logs + Busy URL copy boxes, no key)`);
  console.log(`  QR page   : /qr?key=${config.apiKey === 'change-this-secret-key' ? config.apiKey : '****'}`);
  console.log(`  Bill URL  : /bill?key=...&mobile={MOBILE}&billno={BILLNO}&amount={AMOUNT}`);
  console.log(`  Auth dir  : ${config.authDir}`);
  startWhatsApp();
});
