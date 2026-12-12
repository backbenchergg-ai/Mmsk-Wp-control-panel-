// bill.js - parse Busy SMS-gateway style requests into bill data
//
// Busy's custom SMS gateway sends something like:
//   GET /bill?key=KEY&mobile={MOBILE}&billno={BILLNO}&amount={AMOUNT}&party={PARTY}
// or the generic text form:
//   GET /sms?key=KEY&mobile={MOBILE}&message={MESSAGE}
//
// Param names are kept flexible so different Busy versions work as-is.

function firstOf(q, names) {
  for (const n of names) {
    if (q[n] !== undefined && String(q[n]).trim() !== '') return String(q[n]).trim();
  }
  return '';
}

function parseBillQuery(q) {
  return {
    phone: firstOf(q, ['mobile', 'phone', 'no', 'number', 'mobileno', 'mobile_no', 'to']),
    billNo: firstOf(q, ['billno', 'bill_no', 'bill', 'vchno', 'vch_no', 'voucherno', 'voucher_no', 'invno', 'invoice']),
    amount: firstOf(q, ['amount', 'amt', 'total', 'netamt', 'net_amount', 'billamt', 'bill_amount']),
    party: firstOf(q, ['party', 'partyname', 'party_name', 'name', 'customer', 'account']),
    date: firstOf(q, ['date', 'billdate', 'bill_date']),
  };
}

// Extract bill number + amount out of a free SMS text template
// e.g. "Bill 123 total Rs.1500 at My Shop" / "Invoice #45 of 2500/-" etc.
function parseMessage(text, q) {
  const t = String(text || '');
  const data = parseBillQuery(q);

  if (!data.billNo) {
    const m =
      t.match(/(?:bill|invoice|vch|voucher|receipt)[^0-9]{0,12}(\d{1,10})/i) ||
      t.match(/(?:no|num|#)[.:;#\s]*([0-9]{1,10})/i);
    if (m) data.billNo = m[1];
  }
  if (!data.amount) {
    const m =
      t.match(/(?:rs\.?|inr|\u20b9|total|amt|amount)[.:;\s]*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/i) ||
      t.match(/([0-9][0-9,]*(?:\.[0-9]{1,2})?)\s*(?:\/-|rs|inr|\u20b9)/i);
    if (m) data.amount = m[1].replace(/,/g, '');
  }
  if (!data.date) {
    const m = t.match(/(\d{1,2}[-\/.]\d{1,2}[-\/.]\d{2,4})/);
    if (m) data.date = m[1];
  }
  return data;
}

module.exports = { parseBillQuery, parseMessage };
