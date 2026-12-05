const test = require('node:test');
const assert = require('node:assert');
const { parseCommand } = require('../services/parser');
const rules = require('../services/rules');

const now = new Date('2026-12-05T01:30:00+05:00');

test('credit and payment', () => {
  const a = parseCommand('Ahmed ne 5000 rupay udhaar liye.', now);
  assert.deepStrictEqual([a.customerName, a.amount, a.type], ['Ahmed', 5000, 'CREDIT_GIVEN']);
  const b = parseCommand('Sara ne 1,000 rupay wapas kar diye.', now);
  assert.deepStrictEqual([b.amount, b.type], [1000, 'PAYMENT_RECEIVED']);
});

test('promise uses Pakistan date and is not a transaction', () => {
  const p = parseCommand('Ahmed kal 2000 rupay dega.', now);
  assert.deepStrictEqual([p.kind, p.customerName, p.promisedAmount, p.promiseDate], ['PROMISE', 'Ahmed', 2000, '2026-12-06']);
});

test('unclear input asks instead of guessing', () => {
  for (const s of ['Ahmed ne 500 rupay ka samaan khareeda.', 'Ali ne udhaar liya', 'Ali ne 5 hazar udhaar liye',
    'Ali ne 500 udhaar nahi liye', 'Ali ne 500 udhaar wapas kiye', 'Ali ne 500 liye aur 200 diye',
    'Ali ko 500 rupay de diye', 'Maine Ali ko 500 de diye']) {
    assert.strictEqual(parseCommand(s, now).status, 'NEEDS_CLARIFICATION', s);
  }
});

test('quiet hours across midnight', () => {
  assert.ok(rules.inQuietHours('01:30:00', '21:00:00', '09:00:00'));
  assert.ok(!rules.inQuietHours('12:00', '21:00', '09:00'));
});

test('reminder schedule and promise status', () => {
  assert.strictEqual(rules.dueEvent('2026-12-06', '0,3,7', '2026-12-09'), 'DAY_3');
  assert.strictEqual(rules.dueEvent('2026-12-06', '0,3,7', '2026-12-08'), null);
  assert.strictEqual(rules.promiseStatus(2000, 500), 'PARTIALLY_FULFILLED');
  assert.strictEqual(rules.promiseStatus(2000, 2000), 'FULFILLED');
});

test('follow-up answer completes an unclear sentence', () => {
  const { followUp } = require('../services/parser');
  const r = followUp('Ahmed ne 500 rupay ka samaan khareeda', 'udhaar', now);
  assert.deepStrictEqual([r.customerName, r.amount, r.type], ['Ahmed', 500, 'CREDIT_GIVEN']);
});

test('AI text with invented numbers is rejected', () => {
  assert.ok(rules.onlyKnownNumbers('Baqaya PKR 5,000 hai', 'PKR 5000'));
  assert.ok(!rules.onlyKnownNumbers('Baqaya PKR 6,000 hai', 'PKR 5,000'));
});
