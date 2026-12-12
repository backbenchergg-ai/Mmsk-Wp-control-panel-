// config.js - reads environment variables with safe defaults
const fs = require('fs');
const path = require('path');

function pickAuthDir() {
  let dir = process.env.AUTH_DIR || '/data/auth';
  try {
    fs.mkdirSync(dir, { recursive: true });
    // write test to confirm it is really writable
    const probe = path.join(dir, '.write-test');
    fs.writeFileSync(probe, 'ok');
    fs.unlinkSync(probe);
    return dir;
  } catch (e) {
    // /data not present (Render free plan / local) -> fallback
    dir = path.join(__dirname, '..', 'auth');
    try { fs.mkdirSync(dir, { recursive: true }); } catch (e2) { /* ignore */ }
    return dir;
  }
}

// Extract invite code from a link like:
// https://chat.whatsapp.com/BSeCjchtIrn5KcDy7JszhQ?s=cl&p=a&iam=2
// or accept a bare code
function parseInviteCode(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  const m = s.match(/chat\.whatsapp\.com\/([A-Za-z0-9]+)/);
  if (m) return m[1];
  return s.split('?')[0];
}

const config = {
  port: Number(process.env.PORT || 3000),
  apiKey: process.env.API_KEY || 'change-this-secret-key',
  // Primary way: group invite link (bot joins the group itself)
  // Default group link supplied by the owner; environment variable takes priority.
  groupInviteCode: parseInviteCode(process.env.GROUP_INVITE_LINK || process.env.GROUP_INVITE_CODE || 'https://chat.whatsapp.com/BSeCjchtIrn5KcDy7JszhQ?s=cl&p=a&iam=2'),
  // Fallback way: find group by exact name
  groupName: process.env.GROUP_NAME || 'My Shop Customers',
  shopName: process.env.SHOP_NAME || 'My Shop',
  countryCode: process.env.COUNTRY_CODE || '91',
  authDir: pickAuthDir(),
};

config.parseInviteCode = parseInviteCode;

// Normalize a raw phone number into a WhatsApp JID.
// Returns NULL when the number is clearly invalid - caller then shows a clear
// "bad_number" warning, instead of silently sending the bill to a wrong/empty
// jid (eta chilo "bill details dile customer bill pacche na" er boro karon).
// Handles: 10-digit local number (country code jog hoy), 0-prefix (017...),
// +91..., spaces/dashes, already country-coded numbers (919876543210 / 8801712345678)
config.toJid = function toJid(raw) {
  let d = String(raw || '').replace(/\D/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  while (d.startsWith('0')) d = d.slice(1); // leading zero bad (017... -> 17...)
  if (d.length === 10) d = config.countryCode + d; // local 10 digit -> country code jog
  if (d.length < 10 || d.length > 15) return null; // E.164 range er baire = invalid
  if (!/^\d+$/.test(d)) return null;
  return d + '@s.whatsapp.net';
};

module.exports = config;
