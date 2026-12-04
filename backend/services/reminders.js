const { askGemini } = require('./gemini');

const { query } = require('../db');
const ledger = require('./ledger');
const rules = require('./rules');
const { pkDate } = require('./parser');
const sms = require('./sms');

const getSettings = async () => (await query('SELECT * FROM reminder_settings WHERE id = 1'))[0];

async function saveSettings(b) {
  const time = /^([01]\d|2[0-3]):[0-5]\d(:00)?$/;
  const days = String(b.reminder_days);
  const max = Number(b.max_reminders);
  if (!/^\d{1,2}(,\d{1,2})*$/.test(days) || !Number.isInteger(max) || max < 1 || max > 10 ||
      !time.test(b.quiet_hours_start) || !time.test(b.quiet_hours_end)) throw ledger.fail('Settings durust nahi hain.');
  await query(
    'UPDATE reminder_settings SET automatic_enabled=?, reminder_days=?, max_reminders=?, quiet_hours_start=?, quiet_hours_end=? WHERE id=1',
    [b.automatic_enabled ? 1 : 0, days, max, b.quiet_hours_start, b.quiet_hours_end]);
  return getSettings();
}

const list = () => query(
  `SELECT r.*, c.name AS customer_name FROM reminder_logs r JOIN customers c ON c.id = r.customer_id
   ORDER BY r.id DESC LIMIT 100`);

async function preview(customerId, promiseId = null, event = null) {
  const customer = await ledger.getCustomer(customerId);
  const balance = await ledger.balanceOf(customer.id);
  if (balance <= 0) throw ledger.fail('Is customer ka koi baqaya nahi.');
  if (!customer.phone_number) throw ledger.fail('Phone number mojood nahi.');
  if (!customer.sms_consent) throw ledger.fail('Customer ne SMS ki ijazat nahi di.');
  let promise = null;
  if (promiseId) {
    [promise] = await query('SELECT * FROM payment_promises WHERE id=? AND customer_id=?', [Number(promiseId), customer.id]);
    if (!promise || ['CANCELLED', 'FULFILLED'].includes(promise.status)) throw ledger.fail('Wada active nahi hai.');
  }

  let message = rules.reminderMessage(customer.name, balance, promise);
  if (!event) {
    const ai = await askGemini('Write a short polite Roman Urdu payment reminder. Keep names, amounts and dates exactly, add no facts. ' +
      `Return JSON {"message": string}. Text: ${JSON.stringify(message)}`);
    if (ai && typeof ai.message === 'string' && ai.message.length <= 300 && ai.message.includes(customer.name) &&
        ai.message.includes(rules.rupees(balance)) && rules.onlyKnownNumbers(ai.message, message)) message = ai.message;
  }

  const result = await query(
    "INSERT INTO reminder_logs (customer_id, promise_id, scheduled_event, message, status, scheduled_at) VALUES (?,?,?,?,'PENDING_APPROVAL',NOW())",
    [customer.id, promise ? promise.id : null, event, rules.reminderMessage(customer.name, balance, promise)]);
  return (await query('SELECT * FROM reminder_logs WHERE id=?', [result.insertId]))[0];
}

// Re-checks balance, consent, quiet hours and maximum count right before sending
async function approve(id, editedMessage) {
  const [r] = await query('SELECT * FROM reminder_logs WHERE id=?', [Number(id) || 0]);
  if (!r) throw ledger.fail('Reminder nahi mila.', 404);
  const s = await getSettings();
  const now = new Date().toLocaleTimeString('en-GB', { timeZone: 'Asia/Karachi' });
  if (rules.inQuietHours(now, s.quiet_hours_start, s.quiet_hours_end)) throw ledger.fail('Abhi quiet hours hain. Baad mein bhejein.');
  const customer = await ledger.getCustomer(r.customer_id);
  const balance = await ledger.balanceOf(customer.id);
  if (balance <= 0 || !customer.sms_consent || !customer.phone_number) throw ledger.fail('Reminder ab bheja nahi ja sakta.');
  const [{ n }] = await query(
    "SELECT COUNT(*) AS n FROM reminder_logs WHERE customer_id=? AND promise_id <=> ? AND status IN ('QUEUED','SIMULATED','SENT','DELIVERED')",
    [r.customer_id, r.promise_id]);
  if (n >= s.max_reminders) throw ledger.fail('Maximum reminders ho chuke hain.');

  // Claim the row first, so a double click or the scheduler cannot send twice
  const claim = await query("UPDATE reminder_logs SET status='QUEUED' WHERE id=? AND status='PENDING_APPROVAL'", [r.id]);
  if (!claim.affectedRows) throw ledger.fail('Yeh reminder pehle hi process ho chuka hai.', 409);

  // Balance may have changed since the preview
  let message = String(editedMessage || r.message).trim().slice(0, 500);
  if (!editedMessage && !r.message.includes(rules.rupees(balance))) {
    const [p] = r.promise_id ? await query('SELECT * FROM payment_promises WHERE id=?', [r.promise_id]) : [];
    message = rules.reminderMessage(customer.name, balance, p);
  }
  let out;
  try { out = await sms.send(customer.phone_number, message); }
  catch (err) { console.error(err); out = { status: 'FAILED', providerMessageId: null }; }
  await query(
    "UPDATE reminder_logs SET status=?, message=?, provider_message_id=?, sent_at=IF(? IN ('SENT','DELIVERED'), NOW(), NULL) WHERE id=?",
    [out.status, message, out.providerMessageId, out.status, r.id]);
  return (await query('SELECT * FROM reminder_logs WHERE id=?', [r.id]))[0];
}

async function cancel(id) {
  const res = await query("UPDATE reminder_logs SET status='CANCELLED' WHERE id=? AND status='PENDING_APPROVAL'", [Number(id) || 0]);
  if (!res.affectedRows) throw ledger.fail('Sirf pending reminder cancel ho sakta hai.', 409);
  return { ok: true };
}

async function markMissed() {
  await query("UPDATE payment_promises SET status='MISSED' WHERE status IN ('PENDING','PARTIALLY_FULFILLED') AND promise_date < ?", [pkDate()]);
}

// Scheduler: creates due reminders; sends them only when automatic mode is on
async function runScheduled() {
  await markMissed();
  const s = await getSettings();
  const promises = await query("SELECT * FROM payment_promises WHERE status IN ('PENDING','PARTIALLY_FULFILLED','MISSED')");
  for (const p of promises) {
    const event = rules.dueEvent(p.promise_date, s.reminder_days);
    if (!event) continue;
    try {
      let [log] = await query('SELECT * FROM reminder_logs WHERE promise_id=? AND scheduled_event=?', [p.id, event]);
      if (!log) log = await preview(p.customer_id, p.id, event);
      if (s.automatic_enabled && log.status === 'PENDING_APPROVAL') await approve(log.id);
    } catch (err) {
      console.log(`Reminder skipped for promise ${p.id}: ${err.message}`);
    }
  }
}

module.exports = { getSettings, saveSettings, list, preview, approve, cancel, markMissed, runScheduled };
