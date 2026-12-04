// Pure business rules (no database), so they are easy to test.
const { pkDate } = require('./parser');

const rupees = (n) => 'PKR ' + Number(n).toLocaleString('en-PK');

function inQuietHours(time, start, end) {
  const t = time.slice(0, 5), s = start.slice(0, 5), e = end.slice(0, 5);
  if (s === e) return false;
  return s < e ? t >= s && t < e : t >= s || t < e; // second case crosses midnight
}

const daysBetween = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / 86400000);

// Returns the event key due today (e.g. "DAY_3"), or null
function dueEvent(promiseDate, reminderDays, today = pkDate()) {
  const diff = daysBetween(promiseDate, today);
  return String(reminderDays).split(',').map(Number).includes(diff) ? 'DAY_' + diff : null;
}

function reminderMessage(name, balance, promise) {
  let msg = `Assalam o Alaikum ${name}, aap ka baqaya ${rupees(balance)} hai.`;
  if (promise) msg += ` Aap ne ${rupees(promise.promised_amount)} ${promise.promise_date} ko dene ka wada kiya tha.`;
  return msg + ' Meherbani karke adaigi kar dein. Shukriya.';
}

function promiseStatus(promised, fulfilled) {
  if (fulfilled >= promised) return 'FULFILLED';
  return fulfilled > 0 ? 'PARTIALLY_FULFILLED' : 'PENDING';
}

function onlyKnownNumbers(text, facts) {
  const nums = (s) => String(s).replace(/(\d),(?=\d)/g, '$1').match(/\d+(\.\d+)?/g) || [];
  const known = new Set(nums(facts));
  return nums(text).every((n) => known.has(n));
}
module.exports.onlyKnownNumbers = onlyKnownNumbers;

module.exports = { rupees, inQuietHours, dueEvent, reminderMessage, promiseStatus };
