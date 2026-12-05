const $ = (s) => document.querySelector(s);
const rupees = (n) => 'PKR ' + Number(n).toLocaleString('en-PK');
let customers = [];
let promises = [];
let unclear = ''; // sentence waiting for a follow-up answer
let lastCustomerId = null; // for follow-up questions

// Build elements with textContent, so customer names can never inject HTML
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}
const say = (text) => { $('#msg').textContent = text; if (text) $('#msg').scrollIntoView({ block: 'nearest' }); };
const button = (text, onclick, className = '') =>
  el('button', { type: 'button', textContent: text, className, onclick: () => Promise.resolve(onclick()).catch((e) => say(e.message)) });

async function api(url, method = 'GET', body) {
  let res;
  try {
    res = await fetch('/api' + url, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
  } catch {
    throw Object.assign(new Error('Server se rabta nahi.'), { offline: true });
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || 'Error'), { status: res.status, offline: res.status >= 500 });
  return data;
}

// ---------- IndexedDB: pending (unsynced) transactions ----------
function idb(mode, action) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('bolkelikho', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('pending', { keyPath: 'clientTransactionId' });
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction('pending', mode);
      const req = action(tx.objectStore('pending'));
      tx.oncomplete = () => { open.result.close(); resolve(req.result); };
      tx.onerror = () => reject(tx.error);
    };
  });
}
const getPending = () => idb('readonly', (s) => s.getAll());

async function showPending() {
  const items = await getPending();
  $('#pending').replaceChildren(...items.map((t) => el('li', {},
    `${t.customerName}: ${rupees(t.amount)} (${t.type === 'CREDIT_GIVEN' ? 'udhaar' : 'payment'}) PENDING_SYNC ${t.error ? ' - ' + t.error : ''}`,
    ...(t.error ? [button('Hata dein', async () => {
      if (!confirm('Yeh record hamesha ke liye hata dein?')) return;
      await idb('readwrite', (s) => s.delete(t.clientTransactionId));
      await showPending();
    }, 'secondary')] : []))));
}

let syncing = false;
async function sync() {
  if (syncing) return;
  syncing = true;
  try {
    const items = await getPending();
    if (!items.length) return;
    const { results } = await api('/sync/transactions', 'POST', { transactions: items.slice(0, 100) });
    for (const r of results) {
      const item = items.find((t) => t.clientTransactionId === r.clientTransactionId);
      // Delete only what the server confirmed; keep failures visible
      if (r.ok) await idb('readwrite', (s) => s.delete(r.clientTransactionId));
      else await idb('readwrite', (s) => s.put({ ...item, error: r.error }));
    }
    await refresh();
  } finally {
    syncing = false;
    await showPending();
  }
}

// ---------- Data and screens ----------
async function refresh() {
  try {
    const [summary, list, tx, pr, rem, settings] = await Promise.all([
      api('/summary'), api('/customers'), api('/transactions'), api('/promises'), api('/reminders'), api('/reminders/settings')]);
    customers = list;
    promises = pr;
    localStorage.setItem('cache', JSON.stringify({ customers, promises, tx }));
    $('#net').textContent = '🟢 Online';
    $('#outstanding').textContent = rupees(summary.outstanding);
    $('#received').textContent = rupees(summary.received);
    $('#count').textContent = summary.customers;
    showRecent(tx);
    showReminders(rem);
    const form = $('#settings');
    form.automatic_enabled.checked = !!settings.automatic_enabled;
    for (const k of ['reminder_days', 'max_reminders']) form[k].value = settings[k];
    for (const k of ['quiet_hours_start', 'quiet_hours_end']) form[k].value = settings[k].slice(0, 5);
  } catch (e) {
    if (!e.offline) return say(e.message);
    $('#net').textContent = '🔴 Offline';
    const cache = JSON.parse(localStorage.getItem('cache') || '{}');
    customers = cache.customers || [];
    promises = cache.promises || [];
    showRecent(cache.tx || []);
  }
  showCustomers();
  showPromises();
}

const txLine = (t) => el('li', {},
  `${t.customer_name}: ${rupees(t.amount)} ${t.type === 'CREDIT_GIVEN' ? 'udhaar' : 'wapas mile'} · ${t.created_at}`);
const showRecent = (tx) => $('#recent').replaceChildren(...tx.slice(0, 10).map(txLine));

function showCustomers() {
  const term = $('#search').value.toLowerCase();
  $('#customerList').replaceChildren(...customers.filter((c) => c.normalized_name.includes(term)).map((c) =>
    el('li', {}, el('strong', { textContent: c.name }), ` ${c.phone_number || '(phone nahi)'} · Baqaya ${rupees(c.balance)} `,
      el('br'),
      button('Tafseel', () => showDetails(c)),
      button('SMS reminder', () => makeReminder(c.id), 'secondary'))));
}

async function showDetails(c) {
  const tx = await api(`/customers/${c.id}/transactions`);
  const box = $('#details');
  box.hidden = false;
  box.replaceChildren(el('h2', { textContent: `${c.name} · ${rupees(c.balance)}` }), el('ul', {}, ...tx.map(txLine)));
  box.scrollIntoView();
}

async function makeReminder(customerId, promiseId) {
  await api('/reminders/preview', 'POST', { customerId, promiseId });
  await refresh();
  openTab('reminders');
  say('Message check karein, phir approve karein.');
}

function showPromises() {
  $('#promiseList').replaceChildren(...promises.map((p) => {
    const active = !['CANCELLED', 'FULFILLED'].includes(p.status);
    return el('li', {},
      el('strong', { textContent: p.customer_name }),
      ` ${rupees(p.promised_amount)} · ${p.promise_date} · ${p.status} · mile ${rupees(p.fulfilled_amount)}`,
      el('br'),
      ...(active ? [
        button('SMS reminder', () => makeReminder(p.customer_id, p.id)),
        button('Cancel', async () => { await api('/promises/' + p.id, 'PATCH', { status: 'CANCELLED' }); await refresh(); }, 'secondary'),
      ] : []));
  }));
}

function showReminders(list) {
  $('#reminderList').replaceChildren(...list.map((r) => {
    const pending = r.status === 'PENDING_APPROVAL';
    const box = el('textarea', { value: r.message, rows: 4, readOnly: !pending });
    let edited = false;
    box.oninput = () => { edited = true; };
    const act = async (action, body) => { await api(`/reminders/${r.id}/${action}`, 'POST', body); say(''); await refresh(); };
    return el('li', {},
      el('strong', { textContent: `${r.customer_name} · ${r.status === 'SIMULATED' ? 'SIMULATED (SMS nahi bheja gaya)' : r.status}` }),
      box,
      ...(pending ? [
        button('Approve (demo)', () => act('approve', edited ? { message: box.value } : {})),
        button('Cancel', () => act('cancel'), 'secondary'),
      ] : []));
  }));
}

// ---------- Confirmation: nothing is saved without it ----------
function showConfirm(p) {
  const form = $('#confirm');
  const isPromise = p.kind === 'PROMISE';
  const clientTransactionId = crypto.randomUUID();
  const same = customers.filter((c) => c.normalized_name === p.customerName.toLowerCase());

  const who = el('select', { required: true });
  who.append(el('option', { value: '', textContent: '-- Customer chunein --' }),
    ...customers.map((c) => el('option', { value: c.id, textContent: `${c.name} (${c.phone_number || 'phone nahi'}) ${rupees(c.balance)}` })),
    ...(isPromise ? [] : [el('option', { value: 'new', textContent: `+ Naya customer: ${p.customerName}` })]));
  if (same.length === 1) who.value = same[0].id;
  else if (!same.length && !isPromise) who.value = 'new';

  const amount = el('input', { type: 'number', min: '1', step: '0.01', required: true, value: isPromise ? p.promisedAmount : p.amount });
  const type = el('select', {}, el('option', { value: 'CREDIT_GIVEN', textContent: 'Udhaar diya' }),
    el('option', { value: 'PAYMENT_RECEIVED', textContent: 'Payment mili' }));
  const date = el('input', { type: 'date', value: p.promiseDate || '', required: isPromise });
  const link = el('select');
  const fillLinks = () => {
    link.replaceChildren(el('option', { value: '', textContent: 'Kisi wade se na jorein' }),
      ...promises.filter((x) => String(x.customer_id) === who.value && !['CANCELLED', 'FULFILLED'].includes(x.status))
        .map((x) => el('option', { value: x.id, textContent: `${rupees(x.promised_amount)} · ${x.promise_date}` })));
    linkLabel.hidden = isPromise || type.value !== 'PAYMENT_RECEIVED';
  };
  const linkLabel = el('label', {}, 'Wade par lagayein', link);
  if (!isPromise) type.value = p.type;
  who.onchange = type.onchange = fillLinks;
  fillLinks();

  const close = () => { form.hidden = true; form.replaceChildren(); };
  form.replaceChildren(
    el('h2', { textContent: isPromise ? 'Wada confirm karein (payment nahi)' : 'Len den confirm karein' }),
    el('p', { textContent: `"${p.originalText}"` }),
    el('label', {}, 'Customer', who),
    el('label', {}, 'Raqam (PKR)', amount),
    isPromise ? el('label', {}, 'Tareekh', date) : el('label', {}, 'Qisam', type),
    linkLabel,
    el('button', { textContent: 'Confirm' }),
    button('Edit jumla', () => { close(); $('#command').focus(); }, 'secondary'),
    button('Cancel', () => { close(); $('#command').value = ''; }, 'secondary'));
  form.hidden = false;
  form.scrollIntoView();

  let busy = false;
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (busy) return;
    busy = true;
    try {
      let customerId = who.value;
      if (customerId === 'new') {
        customerId = (await api('/customers', 'POST', { name: p.customerName })).id;
        who.append(el('option', { value: customerId, textContent: p.customerName }));
        who.value = customerId;
      }
      if (isPromise) {
        await api('/promises', 'POST', { customerId, promisedAmount: Number(amount.value), promiseDate: date.value, notes: p.originalText });
      } else {
        const tx = { clientTransactionId, customerId: Number(customerId), amount: Number(amount.value), type: type.value,
          originalText: p.originalText, promiseId: type.value === 'PAYMENT_RECEIVED' ? Number(link.value) || null : null };
        try {
          await api('/transactions', 'POST', tx);
        } catch (e) {
          if (!e.offline) throw e;
          await idb('readwrite', (s) => s.put({ ...tx, customerName: customers.find((c) => c.id === tx.customerId)?.name || p.customerName }));
          close();
          $('#command').value = '';
          await showPending();
          return say('Offline: record is device par mehfooz hai (PENDING_SYNC).');
        }
      }
      close();
      $('#command').value = '';
      say('Mehfooz ho gaya.');
      await refresh();
      sync().catch(() => {});
    } catch (e) {
      say(e.offline && who.value === 'new' ? 'Offline mein naya customer nahi ban sakta.' : e.message);
    } finally {
      busy = false;
    }
  };
}

// Offline parsing: only the two simplest transaction forms
function offlineParse(text) {
  const m = text.trim().match(/^(.+?)\s+ne\s+(\d+)\s+(?:rupay\s+|rupees\s+)?(udhaa?r li[ay]e?|wapas (?:kiye|kar diy?e))\.?$/i);
  if (!m) return null;
  return { kind: 'TRANSACTION', customerName: m[1], amount: Number(m[2]), originalText: text,
    type: /^wapas/i.test(m[3]) ? 'PAYMENT_RECEIVED' : 'CREDIT_GIVEN' };
}

async function processCommand() {
  const text = $('#command').value.trim();
  if (!text) return;
  say('');
  $('#confirm').hidden = true;
  let result;
  try {
    result = await api('/transactions/parse', 'POST', { text, previous: unclear });
  } catch (e) {
    if (!e.offline) return say(e.message);
    result = offlineParse(text);
    if (!result) return say('Offline: likhein "Ali ne 500 rupay udhaar liye" ya "Ali ne 500 rupay wapas kiye".');
  }
  if (result.status === 'NEEDS_CLARIFICATION') {
    unclear = text;
    $('#command').value = '';
    return say(`"${text}": ${result.question} Jawab neeche likhein (udhaar / payment / kal) ya poora jumla dobara likhein.`);
  }
  unclear = '';
  showConfirm(result);
}

// ---------- Events ----------
const openTab = (name) => {
  document.querySelectorAll('.tab').forEach((s) => { s.hidden = s.id !== name; });
  document.querySelectorAll('nav button').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
};
document.querySelectorAll('nav button').forEach((b) => { b.onclick = () => openTab(b.dataset.tab); });

const run = (fn) => async (event) => {
  event?.preventDefault?.();
  try { await fn(event); } catch (e) { say(e.message); }
};
$('#process').onclick = run(processCommand);
$('#insightsBtn').onclick = run(async () => {
  const { facts, advice } = await api('/insights');
  $('#insights').replaceChildren(...facts.map((f) => el('li', { textContent: f })),
    el('li', { textContent: advice ? 'AI mashwara: ' + advice : 'AI mashwara dastiyab nahi.' }));
});
$('#sync').onclick = run(sync);
$('#search').oninput = showCustomers;
$('#ask').onclick = run(async () => {
  const { answer, customerId } = await api('/assistant/query', 'POST', { question: $('#question').value, lastCustomerId });
  lastCustomerId = customerId || lastCustomerId;
  $('#answer').textContent = answer;
  if (window.speechSynthesis) speechSynthesis.speak(new SpeechSynthesisUtterance(answer));
});
$('#addCustomer').onsubmit = run(async () => {
  const f = $('#addCustomer');
  const body = { name: f.elements.name.value, phoneNumber: f.elements.phoneNumber.value, smsConsent: f.elements.smsConsent.checked };
  try {
    await api('/customers', 'POST', body);
  } catch (e) {
    if (e.status !== 409 || !confirm(e.message + ' Phir bhi alag customer banayein?')) throw e;
    await api('/customers', 'POST', { ...body, allowDuplicate: true });
  }
  f.reset();
  say('Customer add ho gaya.');
  await refresh();
});
$('#settings').onsubmit = run(async () => {
  const f = $('#settings');
  await api('/reminders/settings', 'PUT', {
    automatic_enabled: f.automatic_enabled.checked, reminder_days: f.reminder_days.value,
    max_reminders: Number(f.max_reminders.value),
    quiet_hours_start: f.quiet_hours_start.value, quiet_hours_end: f.quiet_hours_end.value });
  say('Settings save ho gayin.');
});

const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
if (!Recognition) {
  $('#mic').disabled = true;
  $('#mic').textContent = 'Voice nahi chalti, type karein';
} else {
  const rec = new Recognition();
  rec.lang = 'ur-PK'; // Urdu script needs Gemini to be understood
  rec.onresult = (e) => { $('#command').value = e.results[0][0].transcript; say('Jumla check karein, phir "Samjhein" dabayein.'); };
  rec.onerror = (e) => say('Voice error: ' + e.error + '. Type kar lein.');
  rec.onend = () => $('#mic').classList.remove('listening');
  $('#mic').onclick = () => {
    try { rec.start(); $('#mic').classList.add('listening'); } catch { rec.stop(); }
  };
}

window.addEventListener('online', run(async () => { await refresh(); await sync(); }));
window.addEventListener('offline', () => { $('#net').textContent = '🔴 Offline'; });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
run(async () => { await refresh(); await showPending(); await sync(); })();
