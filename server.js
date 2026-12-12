// server.js - Express API + QR login page + Panel (keyless direct add)
//
// Endpoints:
//   GET /                  -> info page
//   GET /panel             -> control panel: direct number likhe WhatsApp group e add (NO KEY needed)
//   GET|POST /add          -> add customer to group + send personal bill (NO KEY needed)
//   GET /qr                -> WhatsApp QR login page (scan from phone)
//   GET /qr-data           -> QR image + status (JSON, auto-refreshed by /qr page)
//   GET /status            -> connection status JSON
//   GET /bill              -> Busy SMS gateway URL target (structured params)
//   GET /sms               -> Busy generic SMS text form (message parsed)
//   POST /bill             -> same as GET /bill but JSON body (manual/API use)
//   GET /send              -> send a custom text message to the group (manual)

const express = require('express');
const config = require('./src/config');
const { startWhatsApp, getStatus, getQrDataUrl, sendBill, sendGroupText } = require('./src/whatsapp');
const { parseBillQuery, parseMessage } = require('./src/bill');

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
  return res.status(401).json({ ok: false, error: 'invalid or missing key (?key=YOUR_API_KEY)' });
}

// ---------- home ----------
app.get('/', (req, res) => {
  const st = getStatus();
  res.type('html').send(
    `<html><body style="font-family:sans-serif;max-width:640px;margin:40px auto">
      <h2>WhatsApp Bill Bot</h2>
      <p>Server chalche. WhatsApp status: <b>${st.status}</b></p>
      <ul>
        <li><a href="/panel">Control Panel (number likhe WhatsApp add)</a> - no password needed</li>
        <li>QR login page: <code>/qr?key=YOUR_API_KEY</code></li>
        <li>Busy bill URL: <code>/bill?key=YOUR_API_KEY&amp;mobile={MOBILE}&amp;billno={BILLNO}&amp;amount={AMOUNT}</code></li>
        <li>Status JSON: <code>/status?key=YOUR_API_KEY</code></li>
      </ul>
    </body></html>`
  );
});

// ---------- control panel: direct number add, no key ----------
function friendlyResult(r) {
  const map = {
    added: 'Group e add hoyeche + bill personal chat e pathano hoyeche',
    already_in_group: 'Customer already group e ache. Personal bill message pathano hoyeche.',
    cannot_add: 'Group e add kora jay ni - bot account ke group ADMIN banate hobe (Group Info > Make Admin)',
    number_not_on_whatsapp: 'Ei number ta WhatsApp e nei',
    bad_number: 'Number ta thik nei - 10 digit othoba 91 soho din',
    sent: 'sent',
    skipped_no_phone: 'number deya hoy ni',
  };
  const add = map[r.added] || r.added;
  const pm = map[r.personalMessage] || r.personalMessage;
  return `Add: ${add} | Personal bill: ${pm}`;
}

app.get('/panel', (req, res) => {
  const st = getStatus();
  const connHtml = st.connected
    ? '<span style="color:#25d366;font-weight:bold">Connected - ready</span>'
    : `<span style="color:#f0b100">Not connected (${st.status}) - /qr?key=API_KEY page e giye QR scan korun</span>`;
  res.type('html').send(`<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>WhatsApp Control Panel</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
 body{font-family:system-ui,sans-serif;background:#0b141a;color:#eee;margin:0;padding:24px}
 .card{background:#111b21;border-radius:16px;padding:24px;max-width:460px;margin:16px auto;box-shadow:0 4px 24px rgba(0,0,0,.4)}
 h2{color:#25d366;margin-top:0}
 label{display:block;margin:12px 0 4px;font-size:14px;color:#9ad}
 input{width:100%;box-sizing:border-box;padding:10px;border-radius:8px;border:1px solid #2a3942;background:#0b141a;color:#eee;font-size:15px}
 button{margin-top:16px;width:100%;padding:12px;border:none;border-radius:8px;background:#25d366;color:#0b141a;font-size:16px;font-weight:bold;cursor:pointer}
 button:disabled{opacity:.6}
 #result{margin-top:14px;font-size:14px;white-space:pre-wrap}
 .note{font-size:12px;color:#7a8a99}
</style></head><body>
<div class="card">
 <h2>WhatsApp Bill Bot</h2>
 <p>Status: ${connHtml}</p>
 <label>Customer WhatsApp Number *</label>
 <input id="mobile" placeholder="9876543210 (othoba 919876543210)" inputmode="numeric">
 <label>Bill No</label>
 <input id="billno" placeholder="101">
 <label>Amount</label>
 <input id="amount" placeholder="500">
 <label>Party / Customer Name</label>
 <input id="party" placeholder="Rahim">
 <label>Date</label>
 <input id="date" placeholder="${new Date().toISOString().slice(0,10)}">
 <button id="go" onclick="addNow()">WhatsApp Group e Add + Bill Pathao</button>
 <div id="result"></div>
 <p class="note">Shudhu number dileo customer group e add hobe. Bill no / amount dile tar personal chat e bill message jabe. Group e kono bill message jay na.</p>
</div>
<script>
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
</script></body></html>`);
});

// Open add endpoint (no key) - used by /panel and by your own website form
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

// ---------- QR login page ----------
app.get('/qr', checkKey, (req, res) => {
  res.type('html').send(`<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>WhatsApp QR Login</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
 body{font-family:system-ui,sans-serif;background:#0b141a;color:#eee;text-align:center;margin:0;padding:24px}
 .card{background:#111b21;border-radius:16px;padding:28px;max-width:420px;margin:24px auto;box-shadow:0 4px 24px rgba(0,0,0,.4)}
 img{border-radius:8px;background:#fff;padding:10px}
 .ok{color:#25d366;font-size:20px;font-weight:bold}
 .warn{color:#f0b100}
 h2{color:#25d366}
</style></head><body>
<h2>WhatsApp Bill Bot</h2>
<div class="card"><div id="state">Loading...</div>
<div id="qrbox" style="display:none"><img id="qrimg" alt="QR"><p>WhatsApp open kore:<br><b>Settings &gt; Linked Devices &gt; Link a Device</b><br>die ei QR scan korun</p></div>
</div>
<script>
async function poll(){
  try{
    const r = await fetch('/qr-data?key=${encodeURIComponent(String(req.query.key || ''))}');
    const d = await r.json();
    const s = document.getElementById('state');
    if(d.status==='connected'){ document.getElementById('qrbox').style.display='none'; s.innerHTML='<span class="ok">Connected!</span><br><small>Ekhon bill dile customer group e add hobe + bill customer er personal chat e jabe. Ei page ta band kore dite paren.</small>'; return; }
    if(d.qr){ document.getElementById('qrbox').style.display='block'; document.getElementById('qrimg').src=d.qr; s.innerHTML='<span class="warn">QR scan korun...</span>'; }
    else if(d.status==='logged_out'){ s.textContent='Phone theke logout hoyeche. Fresh QR er jonno page refresh korun.'; }
    else { s.textContent='Status: '+d.status+' ... QR asha mathay refresh hobe'; }
  }catch(e){ document.getElementById('state').textContent='Connection error, retrying...'; }
  setTimeout(poll, 3000);
}
poll();
</script></body></html>`);
});

// QR image data + status (polled by the /qr page)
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
  console.log(`  Panel     : /panel (no key - direct number add)`);
  console.log(`  QR page   : /qr?key=${config.apiKey === 'change-this-secret-key' ? 'YOUR_API_KEY' : '****'}`);
  console.log(`  Bill URL  : /bill?key=...&mobile={MOBILE}&billno={BILLNO}&amount={AMOUNT}`);
  console.log(`  Auth dir  : ${config.authDir}`);
  startWhatsApp();
});
