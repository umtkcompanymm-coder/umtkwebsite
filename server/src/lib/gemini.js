// ============================================================
//  Gemini API helper (optional) — GEMINI_API_KEY မရှိလျှင် null ပြန်၍
//  အင်္ဂါရပ်အားလုံးသည် data-driven logic ဖြင့် ဆက်အလုပ်လုပ်သည်
//  (AI သည် enhancement သာ — key ထည့်သည့်အခါ မြန်မာစာသား ပိုကောင်းအောင် မြှင့်တင်ပေးသည်)
// ============================================================

const MODEL = () => process.env.GEMINI_MODEL || 'gemini-2.5-flash';
const KEY = () => process.env.GEMINI_API_KEY || '';
const ENDPOINT = (m) => `https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`;

export function geminiEnabled() {
  return !!KEY();
}

/**
 * Gemini မှ စာသားထုတ်ယူသည် — key မရှိ/ခေါ်၍မရလျှင် null (caller က fallback သုံးရန်)
 * @param {string} prompt
 * @param {{system?: string, timeoutMs?: number, json?: boolean}} opts
 * @returns {Promise<string|null>}
 */
export async function geminiText(prompt, { system = '', timeoutMs = 25000, json = false } = {}) {
  const key = KEY();
  if (!key) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const body = {
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.7, maxOutputTokens: 1024 },
    };
    if (system) body.systemInstruction = { parts: [{ text: system }] };
    if (json) {
      body.generationConfig.responseMimeType = 'application/json';
      body.generationConfig.temperature = 0.2;
    }
    const res = await fetch(`${ENDPOINT(MODEL())}?key=${key}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data = await res.json();
    const text = (data?.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('').trim();
    return text || null;
  } catch {
    return null; // network / timeout / rate-limit — silent fallback
  } finally {
    clearTimeout(timer);
  }
}
