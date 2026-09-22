// ============================================================
//  🌐 AI ဘာသာပြန် helper — prompt ဖန်တီးခြင်း + တုံ့ပြန်ချက် ဖတ်ခြင်း
// ------------------------------------------------------------
//  ဤဖိုင်သည် **pure** (network မလိုပါ) — prompt နှင့် parse ကို test လုပ်နိုင်ရန်
//  geminiText ကို သီးခြား function (`translateItems`) တွင်သာ ခေါ်သည်။
//
//  အရေးကြီး — AI သည် **အကြံပြုချက်** သာ ထုတ်သည် (DB မထိ)။
//  Admin က စစ်ပြီး Save နှိပ်မှသာ သိမ်းသည် (မှားသော ဘာသာပြန် မဝင်စေရ)။
//
//  မြန်မာ မူရင်း ကော်လံများကို ဘယ်တော့မှ မထိပါ — ဘာသာပြန်များသည်
//  `i18n` JSONB ထဲသာ ရောက်သည် (lib/i18n.js ၏ TRANSLATABLE အလိုက်)။
// ============================================================

import { geminiText } from './gemini.js';

/** ဘာသာပြန် ထုတ်လုပ်ပေးသည့် ဘာသာစကား အမည်များ (prompt ထဲ ရေးရန်) */
export const LANG_NAMES = {
  en: 'English (natural, professional real-estate wording)',
  zh: 'Simplified Chinese (简体中文，自然专业的房地产用词)',
};

/** item တစ်ခုစီ၏ အများဆုံး အလျား (prompt ဖောင်းပွမှု ကာကွယ်ရန်) */
const MAX_FIELD = 1500;

/**
 * ဘာသာပြန် prompt ဖန်တီးသည်။
 * @param {Array<{key: string, fields: Record<string,string>}>} items
 * @param {'en'|'zh'} lang
 */
export function buildTranslatePrompt(items, lang) {
  const target = LANG_NAMES[lang] || LANG_NAMES.en;
  const payload = {};
  for (const it of items) {
    payload[it.key] = it.fields;
  }
  return [
    'You translate Myanmar (Burmese) real-estate website content into ' + target + '.',
    'Rules:',
    '- Translate every value faithfully; never add or remove information.',
    '- Keep numbers, prices, dimensions, phone numbers, property codes and URLs unchanged.',
    '- Keep Myanmar proper nouns (township, street, project names) in their common English/Chinese form; if there is no established form, transliterate to Latin letters (e.g. ဒဂုံ → Dagon).',
    '- Do not translate an empty string; omit that field instead.',
    '- Return STRICT JSON only, no markdown fence, no commentary: an object whose keys are the given ids and whose values are objects of translated fields.',
    '',
    'Content (JSON):',
    JSON.stringify(payload, null, 0),
  ].join('\n');
}

/** JSON တုံ့ပြန်ချက်မှ code fence/စကားလုံးပိုများ ဖယ်ရှား */
function stripFence(text) {
  let s = String(text || '').trim();
  const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) s = fence[1].trim();
  const first = s.indexOf('{');
  const last = s.lastIndexOf('}');
  if (first > 0 || (last !== -1 && last < s.length - 1)) {
    if (first !== -1 && last > first) s = s.slice(first, last + 1);
  }
  return s;
}

/**
 * AI တုံ့ပြန်ချက်ကို စစ်ထုတ်သည် — **တောင်းထားသည့် key/field သာ** လက်ခံသည်
 * (prompt injection / hallucinated key များက DB မရောက်စေရ)။
 * @returns {Record<string, Record<string,string>>}
 */
export function parseTranslateReply(text, items) {
  let raw;
  try {
    raw = JSON.parse(stripFence(text));
  } catch {
    return {};
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out = {};
  for (const it of items) {
    const block = raw[it.key];
    if (!block || typeof block !== 'object' || Array.isArray(block)) continue;
    const picked = {};
    for (const field of Object.keys(it.fields)) {
      const v = block[field];
      if (v === null || v === undefined) continue;
      // array/object တန်ဖိုး လက်မခံ — AI က ဖွဲ့စည်းပုံ လွဲပြန်လာလျှင် DB ထဲ မဝင်စေရ
      if (typeof v !== 'string' && typeof v !== 'number') continue;
      const s = String(v).trim().slice(0, MAX_FIELD);
      if (s) picked[field] = s;
    }
    if (Object.keys(picked).length) out[it.key] = picked;
  }
  return out;
}

/**
 * item များကို AI ဖြင့် ဘာသာပြန်သည် (တစ်ကြိမ် ခေါ်မှုတည်း — batch)။
 *  · Gemini key မရှိ/ခေါ်၍မရလျှင် `{}` ပြန်သည် (caller က "AI မရ" ပြရန်)
 *  · မည့်သည့် item မျှ မပြန်လာလျှင် `{}`
 * @param {Array<{key: string, fields: Record<string,string>}>} items
 * @param {'en'|'zh'} lang
 * @param {{timeoutMs?: number}} [opts]
 */
export async function translateItems(items, lang, { timeoutMs = 45000 } = {}) {
  if (!Array.isArray(items) || !items.length) return {};
  const prompt = buildTranslatePrompt(items, lang);
  const reply = await geminiText(prompt, { timeoutMs, json: true });
  if (!reply) return {};
  return parseTranslateReply(reply, items);
}
