// server.js - Express API + QR login page
//
// Endpoints (all protected with ?key=API_KEY except "/"):
//   GET /                  -> info page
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
        <li>QR login page: <code>/qr?key=YOUR_API_KEY</code></li>
        <li>Busy bill URL: <code>/bill?key=YOUR_API_KEY&amp;mobile={MOBILE}&amp;billno={BILLNO}&amp;amount={AMOUNT}</code></li>
        <li>Status JSON: <code>/status?key=YOUR_API_KEY</code></li>
      </ul>
    </body></html>`
  );
});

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
  console.log(`  QR page   : /qr?key=${config.apiKey === 'change-this-secret-key' ? 'YOUR_API_KEY' : '****'}`);
  console.log(`  Bill URL  : /bill?key=...&mobile={MOBILE}&billno={BILLNO}&amount={AMOUNT}`);
  console.log(`  Auth dir  : ${config.authDir}`);
  startWhatsApp();
});
