// DEMO MODE only: nothing is sent. To add a real provider, replace send() using its official API
// documentation and return { status: 'QUEUED' | 'SENT' | 'FAILED', providerMessageId }.
async function send(phone, message) {
  console.log(`[DEMO SMS - NOT SENT] to ${phone}: ${message}`);
  return { status: 'SIMULATED', providerMessageId: null };
}

module.exports = { send };
