const { query } = require('../db');
const ledger = require('./ledger');
const { rupees, onlyKnownNumbers } = require('./rules');
const { askGemini } = require('./gemini');
const { markMissed } = require('./reminders');
const { pkDate } = require('./parser');

async function getInsights() {
  await markMissed();
  const unpaid = (await ledger.listCustomers()).filter((c) => c.balance > 0);
  const [month] = await query("SELECT COALESCE(SUM(amount),0) AS total FROM transactions WHERE type='PAYMENT_RECEIVED' AND created_at >= ?",
    [pkDate().slice(0, 8) + '01']);
  const [missed] = await query("SELECT COUNT(*) AS n FROM payment_promises WHERE status='MISSED'");
  const facts = [
    `Kul baqaya: ${rupees(unpaid.reduce((sum, c) => sum + c.balance, 0))} (${unpaid.length} customers)`,
    `Is mahine vasooli: ${rupees(month.total)}`,
    `Toote hue waade: ${missed.n}`,
    ...unpaid.slice(0, 3).map((c) => `${c.name}: ${rupees(c.balance)}`),
  ];
  const ai = await askGemini('Advise a Pakistani shopkeeper in at most 2 short Roman Urdu sentences. Use only these facts, ' +
    `no new numbers. Return JSON {"advice": string}. Facts: ${JSON.stringify(facts)}`);
  const ok = ai && typeof ai.advice === 'string' && onlyKnownNumbers(ai.advice, facts.join(' '));
  return { facts, advice: ok ? ai.advice.slice(0, 400) : null };
}

module.exports = { getInsights };