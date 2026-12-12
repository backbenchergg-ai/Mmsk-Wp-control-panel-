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

// Normalize a raw phone number into a WhatsApp JID
// Handles: 10-digit (add country code), 0-prefix, +91..., spaces/dashes
config.parseInviteCode = parseInviteCode;

config.toJid = function toJid(raw) {
  let d = String(raw || '').replace(/\D/g, '');
  if (d.length === 10 && /^[6-9]/.test(d)) d = config.countryCode + d; // 10-digit mobile
  if (d.length === 11 && d.startsWith('0')) d = config.countryCode + d.slice(1); // 0-prefix
  if (d.startsWith('00')) d = d.slice(2);
  return d + '@s.whatsapp.net';
};

module.exports = config;
