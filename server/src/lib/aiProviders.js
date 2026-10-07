// ============================================================
//  🔀 aiProviders.js — AI provider layer (failover)
// ------------------------------------------------------------
//  ရည်ရွေးချက် — provider တစ်ခုတည်းပေါ် မှီခိုလို့ မဟုတ်ပါ။
//   ၁။ **Groq** — free tier အမြန်ဆုံး (၁,၀၀၀ ခေါ်/နေ့) · ၂။ **OpenRouter** — free model ၂၀ မျိုး ·
//   ၃။ **Gemini** (ရှိလျှင်) — admin AI feature များအတွက်
//  တစ်ခု မရသေး / quota ကျသွားပြီ / API မရောက်သည် → **နောက်တစ်ခုသို့ အလိုအလျောက်**။
//
//  ⚠️ ဘယ်နည်းလမ်းမှ မဖြစ်ပါ — Gemini API ကို မြန်မာ/တရုတ် network ကနေ
//     ခေါ်လို့ မရ ("User location is not supported") — ဒါကြောင့် Groq/OpenRouter က အဓိကဖြစ်ပါတယ်။
//
//  Key ရှာဖွေမှု — settings table (စာဝှက်ထားသောလည်း ဖြည်ရမယ်) → env fallback
//  အတွက် admin UI မှ key ပြောင်းရင် restart မလိုဘဲ အလုပ်လုပ်သည် (cache reset)။
// ============================================================
import { q1 } from '../db.js';
// 🔐 M-5 — settings ထဲ စာဝှက်ထားသော key များ ဖြည်ရန်
import { decryptSecretsInPlace } from './secretCrypto.js';
import { geminiText, geminiEnabled, DEFAULT_MODEL as GEMINI_DEFAULT_MODEL } from './gemini.js';

// 🌍 Provider များ — Groq နဲ့ OpenRouter နှစ်ခုလုံး OpenAI-compatible ဖြစ်လို့
//    အောက်က callOpenAi() တစ်ခုတည်းနဲ့ နှစ်ခုလုံး ခေါ်နိုင်သည်။
export const PROVIDERS = {
  groq: {
    id: 'groq', name: 'Groq', openai: true,
    env: 'GROQ_API_KEY', keySetting: 'groq_api_key', modelSetting: 'groq_model',
    url: 'https://api.groq.com/openai/v1/chat/completions',
    defaultModel: 'llama-3.3-70b-versatile',
    hint: 'console.groq.com/keys — free ၁,၀၀၀ ခေါ်/နေ့ · အမြန်ဆုံး',
  },
  openrouter: {
    id: 'openrouter', name: 'OpenRouter', openai: true,
    env: 'OPENROUTER_API_KEY', keySetting: 'openrouter_api_key', modelSetting: 'openrouter_model',
    url: 'https://openrouter.ai/api/v1/chat/completions',
    // free model စာရင်းသည် အချိန်နဲ့ ပြောင်းလဲလေ့ရှိသည် — မသုံးလျှင် openrouter.ai/models (":free")
    defaultModel: 'nvidia/nemotron-3-super-120b-a12b:free',
    hint: 'openrouter.ai/keys — free model ၂၀ မျိုး (":free" အဆုံး)',
  },
  gemini: {
    id: 'gemini', name: 'Gemini', openai: false,
    env: 'GEMINI_API_KEY', keySetting: 'gemini_api_key', modelSetting: 'gemini_model',
    defaultModel: GEMINI_DEFAULT_MODEL,
    hint: 'aistudio.google.com/apikey — ⚠️ မြန်မာ/တရုတ် network ကနေ ခေါ်လို့ မရနိုင်ပါ',
  },
};

export const PROVIDER_IDS = Object.keys(PROVIDERS);

/** မူလ chain — Admin → ဆက်တင် (ai_provider_chain) ဖြင့် ပြောင်းနိုင် */
export const DEFAULT_CHAIN = 'groq,openrouter';

/**
 * chain စာရင်းကို သန့်ရှင်းသည် — မသိမ်းချက်ပါ · ပြန်လည်ချရင်ကို ဖယ်ရှား · အစဉ်ကို ဆက်လက်ထိန်း
 * @param {string} str — "groq,openrouter" စသည်
 * @returns {string[]}
 */
export function parseChain(str) {
  const raw = String(str ?? DEFAULT_CHAIN);
  const seen = new Set();
  const out = [];
  for (const part of raw.split(',')) {
    const id = part.trim().toLowerCase();
    if (PROVIDERS[id] && !seen.has(id)) { seen.add(id); out.push(id); }
  }
  return out.length ? out : DEFAULT_CHAIN.split(',');
}

/** OpenAI-compatible chat completion body — provider နှစ်ခုလုံး တူညီသော payload */
export function buildChatBody({ model, system = '', prompt, temperature = 0.3, maxTokens = 1024 }) {
  const messages = [];
  if (system) messages.push({ role: 'system', content: String(system) });
  messages.push({ role: 'user', content: String(prompt) });
  // max_tokens — 0/NaN/ကနေးမကန်ဖြစ်တဲ့တန်ဖိုးက "မထည့်ခဲ့" အဖြစ် ယူဆပြီး default သုံး (0 token ပို့ရင် ဘာမှမရလို့)
  const n = parseInt(maxTokens, 10);
  return {
    model: String(model || ''),
    messages,
    temperature: Number(temperature),
    max_tokens: Number.isFinite(n) && n > 0 ? n : 1024,
  };
}

/** chat completion response → text (pure) — မရှိလျှင် null */
export function extractText(data) {
  const t = data?.choices?.[0]?.message?.content;
  if (typeof t !== 'string') return null;
  const s = t.trim();
  return s || null;
}

// ---------------- config cache ----------------

let cache = null;      // { keys, models, chain }
let loading = null;

async function loadOnce() {
  if (cache) return cache;
  if (loading) return loading;
  loading = (async () => {
    const keys = {};
    const models = {};
    for (const p of Object.values(PROVIDERS)) {
      keys[p.id] = String(process.env[p.env] || '').trim();
      models[p.id] = p.defaultModel;
    }
    let chain = parseChain(process.env.AI_PROVIDER_CHAIN || DEFAULT_CHAIN);
    try {
      const settingKeys = PROVIDER_IDS.flatMap((id) => [PROVIDERS[id].keySetting, PROVIDERS[id].modelSetting]);
      const { rows } = await q1(
        `SELECT key, value FROM settings WHERE key = ANY($1::text[])`,
        [settingKeys]
      );
      const map = {};
      for (const r of rows || []) map[r.key] = r.value;
      // 🔐 စာဝှက်ထားသော key များ ဖြည်ရန် (legacy plaintext မထိ · decrypt မရလျှင် env fallback)
      const decrypted = decryptSecretsInPlace(map);
      for (const p of Object.values(PROVIDERS)) {
        const v = String(decrypted?.[p.keySetting] || '').trim();
        if (v) keys[p.id] = v;
        const m = String(map?.[p.modelSetting] || '').trim();
        if (m) models[p.id] = m;
      }
      if (map?.ai_provider_chain !== undefined && String(map.ai_provider_chain).trim()) {
        chain = parseChain(map.ai_provider_chain);
      }
    } catch {
      // DB မရသေးလျှင် env သာ (fresh install / boot အစောပိုင်း)
    }
    cache = { keys, models, chain };
    return cache;
  })();
  return loading;
}

/** Admin ဆက်တင်တွင် key/model ပြောင်းရင် ခေါ်ရန် — restart မလိုဘဲ အလုပ်လုပ်ပေးသည် */
export function resetAiProvidersCache() {
  cache = null;
  loading = null;
}

/** chain ထဲတွင် key ရှိသော provider တစ်ခုချင်းမှ ရှိသလား (chatbot က ခေါ်ရန် လိုသလား ဆုံးဖြတ်) */
export async function aiReady() {
  const { keys, chain } = await loadOnce();
  if (chain.includes('gemini')) { try { if (await geminiEnabled()) return true; } catch { /* ignore */ } }
  return chain.some((id) => !!keys[id]);
}

// ---------------- OpenAI-compatible call ----------------

async function callOpenAi({ url, apiKey, model, system, prompt, timeoutMs, temperature, maxTokens }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify(buildChatBody({ model, system, prompt, temperature, maxTokens })),
      signal: controller.signal,
    });
    if (!res.ok) return null;
    return extractText(await res.json());
  } catch {
    return null; // network / timeout / rate-limit — silent (failover က နောက် provider ကို ဆက်သွားမယ်)
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Chain အလိုက် prompt ပို့ပြီး အဖြေရမည် — ဒုတိယ provider ပျက်သွားလျှင် နောက်တစ်ခု အလိုအလျောက်ရွှေ့
 * @returns {Promise<{text:string, provider:string}|null>} — ဘယ်လိုမှ မအလုပ်လုပ်လျှင် null
 */
export async function askText({ prompt, system = '', timeoutMs = 15000, temperature = 0.3, maxTokens = 1024 } = {}) {
  const p = String(prompt || '').trim();
  if (!p) return null;
  const { keys, models, chain } = await loadOnce();
  for (const id of chain) {
    if (id === 'gemini') {
      const t = await geminiText(p, { system, timeoutMs }).catch(() => null);
      if (t) return { text: t, provider: 'gemini' };
      continue;
    }
    const key = keys[id];
    if (!key) continue;
    const t = await callOpenAi({
      url: PROVIDERS[id].url, apiKey: key, model: models[id] || PROVIDERS[id].defaultModel,
      system, prompt: p, timeoutMs, temperature, maxTokens,
    });
    if (t) return { text: t, provider: id };
  }
  return null;
}

/**
 * Admin → API Keys မှာ "Test connection" အတွက် — သိမ်းမထားဘဲ ပေးပို့ထားသော key/model ဖြင့် စမ်းနိုင်သည်
 * @param {string} id
 * @param {{apiKey?:string, model?:string, timeoutMs?:number}} opts
 */
export async function testProvider(id, { apiKey = '', model = '', timeoutMs = 20000 } = {}) {
  const p = PROVIDERS[String(id || '').toLowerCase()];
  if (!p) return { ok: false, error: `Provider မသိပါ — ${PROVIDER_IDS.join(' / ')}` };
  const cfg = await loadOnce();
  const key = String(apiKey || '').trim() || cfg.keys[p.id];
  if (!key) return { ok: false, error: `${p.name} API key မထည့်ရသေးပါ` };
  const m = String(model || '').trim() || cfg.models[p.id] || p.defaultModel;

  if (!p.openai) {
    const { testGeminiConnection } = await import('./gemini.js');
    const r = await testGeminiConnection(key, m).catch((e) => ({ ok: false, error: e.message }));
    return { ...r, model: r.model || m, source: apiKey ? 'form' : 'saved' };
  }

  const text = await callOpenAi({
    url: p.url, apiKey: key, model: m, system: 'Reply with one short word.',
    prompt: 'Say: ok', timeoutMs, temperature: 0, maxTokens: 10,
  });
  if (!text) return { ok: false, error: `${p.name} ချိတ်ဆက်မှု မရပါ — key မှား၊ model မရှိသေး၊ quota ကျသွားသည် သို့မဟုတ် network ပိတ်ဆိုင်းနေပါသည် (model: ${m})` };
  return { ok: true, model: m, source: apiKey ? 'form' : 'saved' };
}
