require('dotenv').config();
const path = require('path');
const express = require('express');
const { query } = require('./db');
const ledger = require('./services/ledger');
const reminders = require('./services/reminders');
const assistant = require('./services/assistant');
const { parseCommand, followUp, pkDate } = require('./services/parser');
const { askGemini } = require('./services/gemini');

const { getInsights } = require('./services/insights');

const app = express();
app.use(express.json({ limit: '100kb' }));
app.use(express.static(path.join(__dirname, '..', 'frontend')));

// Wrap async handlers so errors reach the error handler
const route = (fn) => (req, res, next) => fn(req, res).then((data) => res.json(data)).catch(next);

app.get('/api/customers', route(() => ledger.listCustomers()));
app.post('/api/customers', route((req) => ledger.createCustomer(req.body || {})));
app.get('/api/customers/:id', route(async (req) => {
  const c = await ledger.getCustomer(req.params.id);
  return { ...c, balance: await ledger.balanceOf(c.id) };
}));
app.get('/api/customers/:id/balance', route(async (req) => {
  const c = await ledger.getCustomer(req.params.id);
  return { balance: await ledger.balanceOf(c.id) };
}));
app.get('/api/customers/:id/transactions', route(async (req) => {
  const c = await ledger.getCustomer(req.params.id);
  return ledger.listTransactions(c.id);
}));

app.get('/api/transactions', route(() => ledger.listTransactions()));
app.get('/api/summary', route(async () => {
  const customers = await ledger.listCustomers();
  const [r] = await query("SELECT COALESCE(SUM(amount),0) AS received FROM transactions WHERE type='PAYMENT_RECEIVED'");
  return { outstanding: customers.reduce((sum, c) => sum + c.balance, 0), received: r.received, customers: customers.length };
}));

app.post('/api/transactions/parse', route(async (req) => {
  const text = String((req.body || {}).text || '').slice(0, 300);
  const previous = String((req.body || {}).previous || '').slice(0, 300);
  const combined = previous && followUp(previous, text);
  if (combined) return combined;
  const result = parseCommand(text);
  if (result.status === 'READY_FOR_CONFIRMATION') return result;
  // Gemini may rephrase an unclear sentence; the strict parser still has to accept it
  const ai = await askGemini(
    'Rewrite as one simple Roman Urdu sentence "<name> ne <digits> rupay udhaar liye", "<name> ne <digits> rupay wapas kiye" or ' +
    '"<name> aaj|kal|parson <digits> rupay dega". If the meaning is at all unclear return null. ' +
    `Return JSON {"sentence": string|null}. Input: ${JSON.stringify(text)}`);
  if (ai && typeof ai.sentence === 'string') {
    const second = parseCommand(ai.sentence);
    if (second.status === 'READY_FOR_CONFIRMATION') return { ...second, originalText: text, usedAI: true };
  }
  return result;
}));
app.post('/api/transactions', route((req) => ledger.addTransaction(req.body)));

app.post('/api/sync/transactions', route(async (req) => {
  const items = Array.isArray((req.body || {}).transactions) ? req.body.transactions.slice(0, 100) : [];
  const results = [];
  for (const item of items) {
    try {
      await ledger.addTransaction(item);
      results.push({ clientTransactionId: item.clientTransactionId, ok: true });
    } catch (err) {
      if (!err.status) console.error(err);
      results.push({ clientTransactionId: item && item.clientTransactionId, ok: false, error: err.status ? err.message : 'Server error' });
    }
  }
  return { results };
}));

app.get('/api/insights', route(() => getInsights()));

app.post('/api/assistant/query', route((req) => assistant.answerWithMemory((req.body || {}).question, (req.body || {}).lastCustomerId)));
app.get('/api/promises', route(async () => {
  await reminders.markMissed();
  return query(`SELECT p.*, c.name AS customer_name FROM payment_promises p
                JOIN customers c ON c.id = p.customer_id ORDER BY p.id DESC LIMIT 100`);
}));
app.post('/api/promises', route(async (req) => {
  const b = req.body || {};
  const c = await ledger.getCustomer(b.customerId);
  const amount = ledger.validAmount(b.promisedAmount);
  const date = String(b.promiseDate);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date)) || date < pkDate()) throw ledger.fail('Tareekh durust nahi hai.');
  const r = await query('INSERT INTO payment_promises (customer_id, promised_amount, promise_date, notes) VALUES (?,?,?,?)',
    [c.id, amount, date, String(b.notes || '').slice(0, 500)]);
  return { id: r.insertId };
}));
// Fulfilment happens only through a confirmed payment, so PATCH only cancels or edits notes
app.patch('/api/promises/:id', route(async (req) => {
  const { status, notes } = req.body || {};
  if (status !== undefined && status !== 'CANCELLED') throw ledger.fail('Sirf CANCELLED set ho sakta hai.');
  const id = Number(req.params.id) || 0;
  const r = await query('UPDATE payment_promises SET status=COALESCE(?, status), notes=COALESCE(?, notes) WHERE id=?',
    [status || null, notes === undefined ? null : String(notes).slice(0, 500), id]);
  if (!r.affectedRows) throw ledger.fail('Wada nahi mila.', 404);
  if (status === 'CANCELLED') await query("UPDATE reminder_logs SET status='CANCELLED' WHERE promise_id=? AND status='PENDING_APPROVAL'", [id]);
  return { ok: true };
}));

app.get('/api/reminders', route(() => reminders.list()));
app.get('/api/reminders/settings', route(() => reminders.getSettings()));
app.put('/api/reminders/settings', route((req) => reminders.saveSettings(req.body || {})));
app.post('/api/reminders/preview', route((req) => reminders.preview((req.body || {}).customerId, (req.body || {}).promiseId)));
app.post('/api/reminders/:id/approve', route((req) => reminders.approve(req.params.id, (req.body || {}).message)));
app.post('/api/reminders/:id/cancel', route((req) => reminders.cancel(req.params.id)));

app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));
app.use((err, req, res, next) => {
  const status = err.status || 500;
  if (status >= 500) console.error(err);
  res.status(status).json({ error: status >= 500 ? 'Server error' : err.message });
});

const PORT = process.env.PORT || 5000;
// Local only: this MVP has no login, so do not expose it to a network
app.listen(PORT, '127.0.0.1', () => console.log(`Bol Ke Likho: http://localhost:${PORT}`));

const tick = () => reminders.runScheduled().catch((err) => console.error('Scheduler:', err.message));
tick();
setInterval(tick, 60000);
