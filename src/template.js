// template.js - Customer reply message store.
// Dashboard theke ei message set kora jay - Busy te bill hole ei message ta
// customer er personal chat e automatically jabe.
// Render er persistent disk (/data) thakle file e save hoy, restart por o thake.
const fs = require('fs');
const path = require('path');
const config = require('./config');

const templateFile = path.join(config.authDir, 'bill-reply-template.txt');
let custom = null; // null = default bill message cholbe

function load() {
  try {
    if (fs.existsSync(templateFile)) {
      const t = fs.readFileSync(templateFile, 'utf8').trim();
      custom = t || null;
    }
  } catch (e) { /* ignore */ }
}
load();

function getTemplate() {
  return custom || '';
}

function hasCustom() {
  return !!custom;
}

// text khali kore save korle default message e fire jabe
function setTemplate(text) {
  const t = String(text || '').trim();
  custom = t || null;
  try {
    fs.mkdirSync(config.authDir, { recursive: true });
    if (custom) fs.writeFileSync(templateFile, custom, 'utf8');
    else if (fs.existsSync(templateFile)) fs.unlinkSync(templateFile);
    return { savedToDisk: true };
  } catch (e) {
    // disk nei (free plan) - memory te thakbe, restart hole abar set korte hobe
    return { savedToDisk: false };
  }
}

// {shop} {billno} {party} {amount} {date} placeholder gulo bill er data diye boshai
function render(text, bill) {
  const b = bill || {};
  const map = {
    shop: config.shopName,
    billno: b.billNo || '-',
    party: b.party || '-',
    amount: b.amount || '-',
    date: b.date || '-',
  };
  return String(text || '').replace(/\{(shop|billno|party|amount|date)\}/g, (m, k) =>
    map[k] === undefined ? m : String(map[k])
  );
}

module.exports = { getTemplate, setTemplate, render, hasCustom };
