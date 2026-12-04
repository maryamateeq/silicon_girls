const { query, inTransaction } = require('../db');
const { promiseStatus } = require('./rules');

const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const normalize = (name) => name.trim().toLowerCase().replace(/\s+/g, ' ');
const BALANCE = "COALESCE(SUM(CASE WHEN t.type='CREDIT_GIVEN' THEN t.amount WHEN t.type='PAYMENT_RECEIVED' THEN -t.amount END),0)";

function validAmount(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0 || n > 10000000 || Math.round(n * 100) / 100 !== n) throw fail('Raqam durust nahi hai.');
  return n;
}

const listCustomers = () => query(
  `SELECT c.id, c.name, c.normalized_name, c.phone_number, c.sms_consent, ${BALANCE} AS balance
   FROM customers c LEFT JOIN transactions t ON t.customer_id = c.id
   GROUP BY c.id ORDER BY balance DESC, c.name`);

async function getCustomer(id, conn) {
  const [row] = await query('SELECT * FROM customers WHERE id = ?', [Number(id) || 0], conn);
  if (!row) throw fail('Customer nahi mila.', 404);
  return row;
}

async function balanceOf(id, conn) {
  const [row] = await query(`SELECT ${BALANCE} AS balance FROM transactions t WHERE t.customer_id = ?`, [id], conn);
  return Number(row.balance);
}

async function createCustomer({ name, phoneNumber, smsConsent, allowDuplicate }) {
  if (typeof name !== 'string' || name.trim().length < 2 || name.length > 100) throw fail('Naam zaroori hai.');
  const phone = String(phoneNumber || '').replace(/[\s-]/g, '');
  if (phone && !/^\+?\d{10,15}$/.test(phone)) throw fail('Phone number durust nahi hai.');
  const same = await query('SELECT id FROM customers WHERE normalized_name = ?', [normalize(name)]);
  if (same.length && !allowDuplicate) throw fail('Is naam ka customer pehle se hai.', 409);
  const result = await query(
    'INSERT INTO customers (name, normalized_name, phone_number, sms_consent) VALUES (?,?,?,?)',
    [name.trim(), normalize(name), phone || null, smsConsent === true ? 1 : 0]);
  return getCustomer(result.insertId);
}

// Idempotent: the same clientTransactionId is only ever saved once
async function addTransaction(body) {
  const { clientTransactionId, customerId, type, originalText, promiseId } = body || {};
  if (typeof clientTransactionId !== 'string' || !/^[\w-]{8,64}$/.test(clientTransactionId)) throw fail('clientTransactionId zaroori hai.');
  if (!['CREDIT_GIVEN', 'PAYMENT_RECEIVED'].includes(type)) throw fail('Type durust nahi hai.');
  const amount = validAmount(body.amount);

  return inTransaction(async (conn) => {
    // Lock the customer row so two payments cannot both pass the balance check
    const [customer] = await query('SELECT id FROM customers WHERE id = ? FOR UPDATE', [Number(customerId) || 0], conn);
    if (!customer) throw fail('Customer nahi mila.', 404);
    const [old] = await query('SELECT * FROM transactions WHERE client_transaction_id = ?', [clientTransactionId], conn);
    if (old) return { duplicate: true, transaction: old, balance: await balanceOf(customer.id, conn) };

    const balance = await balanceOf(customer.id, conn);
    if (type === 'PAYMENT_RECEIVED' && amount > balance) throw fail(`Payment baqaya (PKR ${balance}) se zyada hai. Raqam theek karein.`, 422);

    const result = await query(
      'INSERT INTO transactions (client_transaction_id, customer_id, amount, type, original_text) VALUES (?,?,?,?,?)',
      [clientTransactionId, customer.id, amount, type, String(originalText || '').slice(0, 500)], conn);

    // Shopkeeper chose to apply this payment to a promise
    if (promiseId && type === 'PAYMENT_RECEIVED') {
      const [p] = await query(
        "SELECT * FROM payment_promises WHERE id = ? AND customer_id = ? AND status NOT IN ('CANCELLED','FULFILLED') FOR UPDATE",
        [Number(promiseId), customer.id], conn);
      if (!p) throw fail('Wada nahi mila.', 404);
      const done = Math.min(p.promised_amount, p.fulfilled_amount + amount);
      await query('UPDATE payment_promises SET fulfilled_amount = ?, status = ? WHERE id = ?',
        [done, promiseStatus(p.promised_amount, done), p.id], conn);
    }
    const newBalance = await balanceOf(customer.id, conn);
    if (newBalance <= 0) {
      await query("UPDATE reminder_logs SET status='CANCELLED' WHERE customer_id = ? AND status='PENDING_APPROVAL'", [customer.id], conn);
    }
    return { duplicate: false, transaction: { id: result.insertId }, balance: newBalance };
  });
}

const listTransactions = (customerId) => query(
  `SELECT t.*, c.name AS customer_name FROM transactions t JOIN customers c ON c.id = t.customer_id
   ${customerId ? 'WHERE t.customer_id = ?' : ''} ORDER BY t.created_at DESC, t.id DESC LIMIT 100`,
  customerId ? [Number(customerId)] : []);

module.exports = { fail, normalize, validAmount, listCustomers, getCustomer, balanceOf, createCustomer, addTransaction, listTransactions };
