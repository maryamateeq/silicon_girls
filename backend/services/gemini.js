// Optional. Gemini only rewrites or classifies text; it never supplies balances or writes data.
async function askGemini(prompt) {
  const { GEMINI_API_KEY: key, GEMINI_MODEL: model } = process.env;
  if (!key || !model) return null;
  try {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: 'application/json' },
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) { console.warn('Gemini error', res.status); return null; }
    const data = await res.json();
    return JSON.parse(data.candidates[0].content.parts[0].text);
  } catch (err) {
    console.warn('Gemini unavailable:', err.message);
    return null;
  }
}

module.exports = { askGemini };
