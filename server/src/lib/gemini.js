// ============================================================
//  Gemini API helper (optional) — key မရှိလျှင် null ပြန်၍
//  အင်္ဂါရပ်အားလုံးသည် data-driven logic ဖြင့် ဆက်အလုပ်လုပ်သည်
//  (AI သည် enhancement သာ — key ထည့်သည့်အခါ မြန်မာစာသား ပိုကောင်းအောင် မြှင့်တင်ပေးသည်)
//
//  Key/Model ကို Admin ဆက်တင် (DB settings → gemini_api_key / gemini_model) မှ ဖတ်သည် —
//  settings.js မှ သိမ်းလိုက်လျှင် resetGeminiCache() ခေါ်၍ server restart မလိုဘဲ ချက်ချင်း သက်ရောက်သည်
//  (DB တွင် မထည့်ရသေးလျှင် env — GEMINI_API_KEY / GEMINI_MODEL ကို fallback အဖြစ် သုံးသည်)
// ============================================================

import { q1 } from '../db.js';
// 🔐 M-5 — settings ထဲ စာဝှက်ထားသော gemini_api_key ဖြည်ရန်
import { decryptSecretsInPlace } from './secretCrypto.js';

// 🤖 မူလငန် model — အရင် `gemini-2.5-flash` ကို Google က "no longer available to new users"
//    ဟု ပြောပြီး API က `gemini-3.8-flash` ကို အကြံပြုထားသည် (2026-10 တွင် API error message မှ အတည်ပြုထား)။
//    ⚠️ DB setting `gemini_model` က အချိန်ကုန်ပြီး အဟောင်းတန်ဖိုးနေပါက ဒီ default ကို ကျော်မည် → Admin → Settings
//    တွင် ပြောင်းနိုင်သည် (သို့မဟုတ် env GEMINI_MODEL)။ ပြောင်းပြီး "Test connection" နှိပ်စစ်နိုင်သည်။
export const DEFAULT_MODEL = 'gemini-3.8-flash';

let keyCache = null;      // null = မဖတ်ရသေး · '' = key မရှိ
let modelCache = null;
let loading = null;       // တစ်ပြိုင်နက် ခေါ်မှု များလျှင် တစ်ကြိမ်တည်း ဖတ်ရန် in-flight promise

async function loadOnce() {
  if (keyCache !== null) return;
  if (loading) return loading;
  loading = (async () => {
    let k = process.env.GEMINI_API_KEY || '';
    let m = process.env.GEMINI_MODEL || DEFAULT_MODEL;
    try {
      const kRow = await q1(`SELECT value FROM settings WHERE key = 'gemini_api_key'`);
      // 🔐 M-5 — စာဝှက်ထားလျှင် ပြန်ဖြည် (legacy plaintext မထိ) · decrypt မရလျှင် '' → env fallback
      const kDec = decryptSecretsInPlace({ gemini_api_key: kRow?.value || '' }).gemini_api_key;
      if (kDec && String(kDec).trim()) k = String(kDec).trim();
      const mRow = await q1(`SELECT value FROM settings WHERE key = 'gemini_model'`);
      if (mRow?.value && String(mRow.value).trim()) m = String(mRow.value).trim();
    } catch {
      // DB မရသေးလျှင် env သာ သုံးသည် (fresh install / boot အစောပိုင်း)
    }
    keyCache = k;
    modelCache = m;
  })();
  return loading;
}

async function getKey() { await loadOnce(); return keyCache; }
async function getModel() { await loadOnce(); return modelCache; }

// Admin ဆက်တင် သိမ်းပြီးနောက် cache ရှင်းရန် — settings.js မှ ခေါ်သည်
export function resetGeminiCache() {
  keyCache = null;
  modelCache = null;
  loading = null;
}

/** Gemini key ရှိ/မရှိ — async (DB မှ ဖတ်ရန်) · ai.js တွင် await ဖြင့် သုံးသည် */
export async function geminiEnabled() {
  await loadOnce();
  return !!keyCache;
}

const ENDPOINT = (m) => `https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`;

/**
 * Gemini မှ စာသားထုတ်ယူသည် — key မရှိ/ခေါ်၍မရလျှင် null (caller က fallback သုံးရန်)
 * @param {string} prompt
 * @param {{system?: string, timeoutMs?: number, json?: boolean}} opts
 * @returns {Promise<string|null>}
 */
export async function geminiText(prompt, { system = '', timeoutMs = 25000, json = false } = {}) {
  const key = await getKey();
  if (!key) return null;
  const model = await getModel();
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
    // 🔐 M-3 — API key ကို URL query (?key=) မှာ မထည့်တော့ပါ — reverse proxy / access log တွင်
    // key မှတ်တမ်းဝင်နိုင်သောကြောင့် — Gemini က ထောက်ပံ့သော X-Goog-Api-Key header ဖြင့် ပို့သည်
    const res = await fetch(ENDPOINT(model), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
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

/**
 * ချိတ်ဆက်မှု စမ်းသပ်ရန် — ဖောင်ထဲက key/model ဖြင့် သိမ်းမထားဘဲ စမ်းနိုင်သည်
 * (key ဗလာဆိုလျှင် သိမ်းထားပြီးသား/env key ကို သုံးသည်)
 * @param {string} [apiKey]
 * @param {string} [model]
 * @returns {Promise<{ok: boolean, error?: string, model?: string, source?: string}>}
 */
export async function testGeminiConnection(apiKey, model) {
  const key = String(apiKey || '').trim();
  const effKey = key || (await getKey());
  if (!effKey) {
    return { ok: false, error: 'Gemini API key မထည့်ရသေးပါ — အပေါ်က အကွက်တွင် key ထည့်ပြီး စမ်းပါ (သို့မဟုတ် server/.env → GEMINI_API_KEY ထည့်ပါ)' };
  }
  const m = String(model || '').trim() || (await getModel()) || DEFAULT_MODEL;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    // 🔐 M-3 — URL query (?key=) အစား X-Goog-Api-Key header — access log/proxy တွင် key မပေါက်
    const res = await fetch(ENDPOINT(m), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': effKey },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: 'Hi' }] }],
        generationConfig: { maxOutputTokens: 5 },
      }),
      signal: controller.signal,
    });
    if (!res.ok) {
      let detail = '';
      try {
        const d = await res.json();
        detail = d?.error?.message || JSON.stringify(d).slice(0, 200);
      } catch { /* ignore */ }
      return { ok: false, error: detail ? `Gemini API အမှား (${res.status}): ${detail}` : `Gemini API အမှား (HTTP ${res.status})` };
    }
    await res.json();
    return { ok: true, model: m, source: key ? 'form' : 'saved' };
  } catch (e) {
    return { ok: false, error: `Gemini သို့ ချိတ်ဆက်၍မရပါ: ${e.name === 'AbortError' ? 'timeout (20s)' : e.message}` };
  } finally {
    clearTimeout(timer);
  }
}
