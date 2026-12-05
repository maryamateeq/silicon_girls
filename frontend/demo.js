// Preview only: used when index.html is opened by double-click (no server).
// With your server (http or https) this file does nothing.
if (location.protocol === 'file:') {
  const at = (h, m) => new Date(new Date().setHours(h, m, 0, 0)).toISOString();
  const customers = [['Ahmed', '0300 0000000', 12500], ['Bilal', '0300 0000001', 8000], ['Sana', '', 4000], ['Imran', '0300 0000002', 0]]
    .map(([name, phone_number, balance], i) => ({ id: i + 1, name, normalized_name: name.toLowerCase(), phone_number, balance }));
  const tx = [['Ahmed', 5000, 'CREDIT_GIVEN', at(11, 40)], ['Bilal', 2000, 'PAYMENT_RECEIVED', at(10, 15)], ['Sana', 750, 'CREDIT_GIVEN', at(9, 5)]]
    .map(([customer_name, amount, type, created_at]) => ({ customer_name, amount, type, created_at }));
  const data = {
    '/summary': { outstanding: 24500, received: 8000, customers: customers.length },
    '/customers': customers, '/transactions': tx, '/promises': [], '/reminders': [],
    '/insights': { facts: ['Preview: sample data'], advice: null },
    '/reminders/settings': { automatic_enabled: 0, reminder_days: '1,3', max_reminders: 3, quiet_hours_start: '21:00', quiet_hours_end: '09:00' },
  };
  window.demoApi = async (url, method, body) => {
    if (url === '/transactions/parse') {
      const parsed = offlineParse(body.text);
      return parsed || { status: 'NEEDS_CLARIFICATION', question: 'Preview mein likhein: Ahmed ne 5000 rupay udhaar liye' };
    }
    if (method !== 'GET') throw new Error('Preview mode: kuch save nahi hota. Server se chalayein.');
    return data[url] || [];
  };
}
