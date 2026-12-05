
// Groq API integration.
// Keeps the askGemini function name for compatibility with server.js.

async function askGemini(prompt) {
  const { GROQ_API_KEY: key, GROQ_MODEL: model } = process.env;

  if (!key || !model) {
    console.warn('Groq API key or model is missing from .env');
    return null;
  }

  try {
    const res = await fetch(
      'https://api.groq.com/openai/v1/chat/completions',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${key}`
        },
        body: JSON.stringify({
          model,
          messages: [
            { role: 'user', content: prompt }
          ],
          temperature: 0,
          max_completion_tokens: 500,
          response_format: { type: 'json_object' }
        }),
        signal: AbortSignal.timeout(12000)
      }
    );

    if (!res.ok) {
      const errorText = await res.text();
      console.error('Groq API error:', res.status, errorText);
      return null;
    }

    const data = await res.json();
    const content = data.choices?.[0]?.message?.content;

    if (!content) {
      console.error('Groq returned an empty response');
      return null;
    }

    return JSON.parse(content);

  } catch (err) {
    console.error('Groq unavailable:', err.message);
    return null;
  }
}

module.exports = { askGemini };
