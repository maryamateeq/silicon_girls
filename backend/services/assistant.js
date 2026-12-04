// Read-only questions. Every number comes from MySQL; answers are built from fixed templates.
const { query } = require('../db');
const ledger = require('./ledger');
const { rupees } = require('./rules');
const { askGemini } = require('./gemini');
const { pkDate } = require('./parser');

const INTENTS = ['TOP_DEBTOR', 'MONTH_COLLECTIONS', 'LAST_WEEK_CREDIT', 'UNPAID', 'HYPOTHETICAL', 'BALANCE'];

function detectIntent(q) {
  if (/sab ?se zy?ada|highest|most/.test(q)) return 'TOP_DEBTOR';
  if (/(mahine|month).*(vasooli|wasooli|collect|payment|received)/.test(q)) return 'MONTH_COLLECTIONS';
  if (/(last week|pichle hafte|pichlay haftay|7 din).*(udhaa?r|credit)/.test(q)) return 'LAST_WEEK_CREDIT';
  if (/(clear nahi|unpaid|kon se|kaun se|which customers)/.test(q)) return 'UNPAID';
  if (/\b(agar|if)\b/.test(q)) return 'HYPOTHETICAL';
  if (/(baqaya|baqi|baaki|balance|owe)/.test(q)) return 'BALANCE';
  return null;
}

async function answer(question) {
  const q = String(question || '').toLowerCase().slice(0, 300);
  const customers = await ledger.listCustomers();
  const words = ` ${q.replace(/[^\p{L}\p{N}]+/gu, ' ')} `;
  let matches = customers.filter((c) => words.includes(` ${c.normalized_name} `));
  let intent = detectIntent(q);
  if (!intent) {
    const ai = await askGemini(`Classify this shopkeeper question. Return JSON {"intent": one of ${INTENTS.join(',')} or null}. Question: ${JSON.stringify(q)}`);
    if (ai && INTENTS.includes(ai.intent)) intent = ai.intent;
  }
  if (!intent) return 'Maaf kijiye, yeh sawal samajh nahi aaya. Poochein: "Ali ka kitna baqaya hai?"';

  const unpaid = customers.filter((c) => c.balance > 0);
  if (intent === 'TOP_DEBTOR') {
    if (!unpaid.length) return 'Kisi ka koi baqaya nahi.';
    const top = unpaid.filter((c) => c.balance === unpaid[0].balance).map((c) => c.name).join(', ');
    return `Sab se zyada baqaya ${top} ka hai: ${rupees(unpaid[0].balance)}.`;
  }
  if (intent === 'UNPAID') {
    return unpaid.length ? 'Baqaya wale: ' + unpaid.map((c) => `${c.name} (${rupees(c.balance)})`).join(', ') : 'Sab clear hain.';
  }
  if (intent === 'MONTH_COLLECTIONS') {
    const [r] = await query("SELECT COALESCE(SUM(amount),0) AS total FROM transactions WHERE type='PAYMENT_RECEIVED' AND created_at >= ?",
      [pkDate().slice(0, 8) + '01']);
    return `Is mahine ${rupees(r.total)} ki vasooli hui.`;
  }

  // The remaining questions need exactly one customer
  if (!matches.length) return 'Customer ka naam saaf likhein.';
  if (matches.length > 1) return 'Is naam ke ek se zyada customers hain. Customers list se phone number dekh kar check karein.';
  const c = matches[0];
  if (intent === 'LAST_WEEK_CREDIT') {
    const [r] = await query("SELECT COALESCE(SUM(amount),0) AS total FROM transactions WHERE customer_id=? AND type='CREDIT_GIVEN' AND created_at >= ?",
      [c.id, pkDate(-7)]);
    return `${c.name} ne pichle 7 din mein ${rupees(r.total)} udhaar liya.`;
  }
  if (intent === 'HYPOTHETICAL') {
    const m = q.replace(/,/g, '').match(/\d+(\.\d+)?/);
    if (!m) return 'Raqam bhi likhein.';
    const left = c.balance - Number(m[0]);
    if (left < 0) return `Yeh raqam ${c.name} ke baqaya ${rupees(c.balance)} se zyada hai.`;
    return `Agar ${c.name} ${rupees(m[0])} de dein to baqaya ${rupees(left)} reh jayega. (Sirf hisaab, kuch save nahi hua.)`;
  }
  let text = `${c.name} ka total baqaya ${rupees(c.balance)} hai.`;
  const promises = await query(
    "SELECT * FROM payment_promises WHERE customer_id=? AND status IN ('PENDING','PARTIALLY_FULFILLED') ORDER BY promise_date", [c.id]);
  for (const p of promises) {
    const when = p.promise_date === pkDate() ? 'aaj' : p.promise_date === pkDate(1) ? 'kal' : p.promise_date + ' ko';
    text += ` Unhon ne ${rupees(p.promised_amount - p.fulfilled_amount)} ${when} dene ka wada kiya hai.`;
  }
  return text;
}

module.exports = { answer, detectIntent };

async function answerWithMemory(question, lastCustomerId) {
  let q = String(question || '').toLowerCase();
  const customers = await ledger.listCustomers();
  const words = ` ${q.replace(/[^\p{L}\p{N}]+/gu, ' ')} `;
  let found = customers.filter((c) => words.includes(` ${c.normalized_name} `));
  if (!found.length && /\b(us|uska|uski|unka|unki|un|his|her)\b/.test(q)) {
    found = customers.filter((c) => c.id === Number(lastCustomerId));
    if (found.length) q = `${found[0].normalized_name} ${q}`;
  }
  return { answer: await answer(q), customerId: found.length === 1 ? found[0].id : null };
}
module.exports.answerWithMemory = answerWithMemory;