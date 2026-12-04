// Deterministic Roman Urdu / English parser. When unsure it asks; it never guesses.
const PROMISE = /\b(dega|degi|denge|dengay|de ga|de gi|will pay|promise[sd]?|wada)\b/;
const PAYMENT = /\b(wapas|wapis|paid|returned|repaid|jama|vasool|wasool|ada kiy?[ae]|de diy?[ae]|diy?e wapas)\b/;
const CREDIT = /\b(udhaa?r|udha+r|credit|borrowed|qarz)\b/;
const NEGATION = /\b(nahi|nahin|nai|not|never|didn't|won't)\b/;

// Date as YYYY-MM-DD in Pakistan time
function pkDate(offsetDays = 0, now = new Date()) {
  const d = new Date(now.getTime() + offsetDays * 86400000);
  return d.toLocaleDateString('en-CA', { timeZone: 'Asia/Karachi' });
}

function findName(text) {
  const m = text.trim().match(/^([\p{L} .'-]{2,60}?)\s+(?:ne|nay|has|paid|borrowed|returned|will|kal|aaj|parson|\d)/iu);
  if (!m) return null;
  return m[1].trim().replace(/\b\p{L}/gu, (c) => c.toUpperCase());
}

function parseCommand(input, now = new Date()) {
  const originalText = String(input || '').trim();
  const text = originalText.toLowerCase().replace(/(\d),(?=\d)/g, '$1');
  const ask = (question) => ({ status: 'NEEDS_CLARIFICATION', question, originalText });

  const numbers = text.match(/\d+(\.\d+)?/g) || [];
  if (numbers.length !== 1) return ask('Ek raqam hindson mein likhein, jaise 500.');
  if (/\d\s*(hazaa?r|lakh|k\b|thousand|sau\b|hundred)/.test(text)) return ask('Poori raqam hindson mein likhein, jaise 5000.');
  const amount = Number(numbers[0]);
  if (!(amount > 0 && amount <= 10000000)) return ask('Raqam durust nahi hai.');

  const customerName = findName(originalText);
  if (!customerName) return ask('Customer ka naam shuru mein likhein, jaise "Ali ne ...".');
  if (NEGATION.test(text)) return ask('Jumle mein "nahi" hai. Saaf likhein ke kya record karna hai.');

  if (/\bko\b/.test(text)) return ask('"ko" se saaf nahi ke paise kis ne diye. Likhein "Ali ne ... udhaar liye" ya "Ali ne ... wapas kiye".');

  if (PROMISE.test(text)) {
    let promiseDate = null;
    if (/\b(aaj|today)\b/.test(text)) promiseDate = pkDate(0, now);
    else if (/\b(kal|tomorrow)\b/.test(text)) promiseDate = pkDate(1, now);
    else if (/\b(parson|parso)\b/.test(text)) promiseDate = pkDate(2, now);
    if (!promiseDate) return ask('Kis din dega? "aaj", "kal" ya "parson" likhein.');
    return { status: 'READY_FOR_CONFIRMATION', kind: 'PROMISE', customerName, promisedAmount: amount, promiseDate, originalText };
  }

  const isPayment = PAYMENT.test(text);
  const isCredit = CREDIT.test(text);
  if (isPayment === isCredit) return ask('Yeh udhaar diya gaya hai ya payment mili hai? (Was this on credit, or was money received?)');
  return {
    status: 'READY_FOR_CONFIRMATION', kind: 'TRANSACTION', customerName, amount,
    type: isPayment ? 'PAYMENT_RECEIVED' : 'CREDIT_GIVEN', originalText,
  };
}

function followUp(previous, reply, now = new Date()) {
  const r = String(reply).trim().toLowerCase();
  const prev = String(previous).trim().replace(/(\d),(?=\d)/g, '$1');
  const name = findName(prev);
  const amount = (prev.match(/\d+(\.\d+)?/) || [])[0];
  let sentence = null;
  if (name && amount && /^(udhaa?r|credit|udhaa?r par)$/.test(r)) sentence = `${name} ne ${amount} rupay udhaar liye`;
  else if (name && amount && /^(payment|wapas|payment mili)$/.test(r)) sentence = `${name} ne ${amount} rupay wapas kiye`;
  else if (name && amount && /^(aaj|kal|parson)$/.test(r) && PROMISE.test(prev.toLowerCase())) sentence = `${name} ${r} ${amount} rupay dega`;
  if (!sentence) return null;
  return { ...parseCommand(sentence, now), originalText: `${previous} / ${reply}` };
}

module.exports = { parseCommand, followUp, pkDate };
