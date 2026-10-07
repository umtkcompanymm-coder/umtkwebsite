// ============================================================
//  🤖 chatRag.js — Website AI Chat အတွက် RAG (retrieval + Gemini)
// ------------------------------------------------------------
//  ရည်ရွေးချက် — Website chatbot ကို Gemini နဲ့ တိုက်ရိုက် အဖြေပေးစေခြင်း **မလုပ်ပါ**
//  (public ဖြစ်လို့ quota ကုန်ပြီး အဖြေမှားလျှင် site အတွက် အကျိုးမရှိ)။
//  အစဉ်းစားမှု — **နောက်ဆုံးအဆင့် (last resort) မှာသာ** ခေါ်ပါတယ်။
//   1) rule-based အဖြေ (FAQ/contact/about/feature) — ဒါက အမြန်၊ ဈေးမကုန်
//   2) ဆောင်းပါး/ကြော်ငြာ ရှာဖွေပြခြင်း
//   3) **AI step (ဤဖိုင်)** — ၁၊၂ မှာ ဘာမှ မရတော့လျှင်သာ context နဲ့ အဖြေပြီးးမယ်
//
//  ဘာကြောင့် "train" အစား ဒါကိုလုပ်ရသလဲ —
//   သင့် website က အချက်အလက် (FAQ · ဆောင်းပါး · ကြော်ငြာ · ကုန်စရိတ် · အိမ်ခြံမြေ
//   စာရင်း) သည်သာ prompt ထဲ မထည့်ဘဲ **context အဖြစ် ပေးပို့**တာမို့ အဖြေက ချက်ချင်းတိုက်ရိုက်
//   စာရင်းနဲ့ တူပြီး မှားနေဆဲ မဖြစ်ဘူး။ fine-tune လုပ်ရင် dataset (၅၀၀+ pairs)
//   လိုပါတယ်လောက် အကျိုးရှိပြီး Burmese tone တစ်ခုတည်းသာ ပိုကောင်းတယ်။
// ============================================================
import { query } from '../db.js';
import { askText, aiReady } from './aiProviders.js';

// ---------------- Pure helpers (DB/Gemini မပါ — unit test လုပ်လို့ရ) ----------------

/** မေးခွန်းကို စကားပိုင်းတွေဖြူဖြူ ပြီး token အဖြစ် ပြောင်းသည် — public.js ရဲ့ tokenizer နဲ့ တူညီ */
export function chatTokens(q) {
  return String(q || '')
    .split(/[\s၊။,!?"']+/)
    .map((t) => t.trim().toLowerCase())
    .filter((t) => t.length >= 2);
}

/** token တွေ ဘယ်လောက် ပါဝင်လဲ — ရိုးရှင်းသော overlap score (0..tokens.length) */
export function scoreText(q, text) {
  const hay = String(text || '').toLowerCase();
  if (!hay) return 0;
  let score = 0;
  for (const tok of chatTokens(q)) if (hay.includes(tok)) score++;
  return score;
}

/**
 * ကိုက်ညီမှု အလိုက် rows ကို အမြင့်ဆုံးကလောက် ရွေး — tie ဖြစ်လျှင် id အကြီးဆုံး (အသစ်ဖြစ်လောက်) ရှေးပြီး
 * score 0 ကို မယူပါ (မကိုက်ညီတဲ့ content များ မှားပြီး မပို့ရ)။
 * @param {string} q
 * @param {Array<{id?:number, text:string}>} rows
 * @param {number} n
 */
export function pickTop(q, rows, n = 3) {
  return (rows || [])
    .map((r) => ({ r, score: scoreText(q, r.text) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || (b.r.id || 0) - (a.r.id || 0))
    .slice(0, n)
    .map((x) => x.r);
}

/** context block — prompt ထဲသွားမယ့် စာသားကို ကန့်သတ်ထားပြီး (token/prompt budget ကာကွယ်ရန်) */
const MAX_SECTION_CHARS = 900;
const MAX_TOTAL_CHARS = 4000;

function section(title, lines) {
  const body = (lines || []).filter(Boolean).join('\n');
  if (!body) return '';
  const cut = body.length > MAX_SECTION_CHARS ? body.slice(0, MAX_SECTION_CHARS) + '…' : body;
  return `## ${title}\n${cut}`;
}

/**
 * ရှာဖွေထားတဲ့ context တွေကို prompt အတွက် စီမံဖွဲ့သည် — ဆိုင်ရာ နယ်ပယ်တွေ (secret/key/internal)
 * ဒီမှာ မဝင်သည့်အတွက် public site မှာ ဘေးမြို့ရန် မရှိပါ။
 */
export function buildContextBlock({ faqs = [], articles = [], announcements = [], info = {}, properties = [] } = {}) {
  const infoLines = Object.entries(info || {})
    .filter(([, v]) => String(v || '').trim())
    .map(([k, v]) => `- ${k}: ${String(v).trim().slice(0, 300)}`);

  const blocks = [
    section('ကုမ္ပဏီအချက်အလက်', infoLines),
    section('အိမ်ခြံမြေ အချက်အလက်', properties),
    section('FAQ မေးခွန်း/အဖြေ', faqs.map((f) => `Q: ${f.question}\nA: ${String(f.answer || '').slice(0, 400)}`)),
    section('ဆောင်းပါးများ', articles.map((a) => `${a.title}: ${String(a.excerpt || a.body || '').slice(0, 400)}`)),
    section('ကြော်ငြာ/အကြောင်းအရာ', announcements.map((a) => `${a.title}: ${String(a.excerpt || a.message || '').slice(0, 300)}`)),
  ].filter(Boolean);

  let out = blocks.join('\n\n');
  if (out.length > MAX_TOTAL_CHARS) out = out.slice(0, MAX_TOTAL_CHARS) + '\n…';
  return out;
}

/** ဘာသာ (lang) အလိုက် system instruction — guardrail ပါ (hallucination + လျှောက်နီးပါတိုင်း ကန့်သတ်) */
export function buildSystemPrompt(lang = 'my') {
  if (lang === 'en') {
    return [
      'You are the AI assistant of UMTK Real Estate, a Myanmar real-estate website.',
      'Rules:',
      '1) Answer ONLY from the CONTEXT below. If the context does not contain the answer, say you do not know and suggest contacting the company. Never invent prices, listings, phone numbers, or policies.',
      '2) Keep it short (max ~150 words), plain text with a few "-" bullets. No markdown headings, no code blocks, no tables.',
      '3) Never reveal internal details: no database, no admin, no OTP, no passwords, no API keys, no other users\' personal data.',
      '4) Prices are estimates — always say so. Answer in English.',
    ].join('\n');
  }
  if (lang === 'zh') {
    return [
      '你是 UMTK Real Estate（缅甸房产网站）的 AI 助手。',
      '规则：',
      '1) 只能依据下面 CONTEXT 回答。context 里没有的信息就说不知道，并建议联系公司。不得编造价格、房源、电话或政策。',
      '2) 简短（最多约 150 字），纯文本 + 少量 "-" 列表，不要 markdown 标题/代码块/表格。',
      '3) 不得泄露内部信息：数据库、管理员、OTP、密码、API key、其他用户隐私一律不说。',
      '4) 价格为参考价，必须说明。请用中文回答。',
    ].join('\n');
  }
  return [
    'သင်မြန်မာဘာသာစာနဲ့ သတိပြုဆိုင်ရေးပါ — သင်မြန်မာဘာသာ AI အကူအညီဖြစ်ပါတယ်။',
    'စည်းမျဉ်းများ —',
    '1) အောက်က CONTEXT ထဲမှာ ပါတဲ့ အချက်အလက်ကိုသာ အခြေခံပြီး အဖြေပေးရမယ်။ CONTEXT မှာ မရှိလျှင် "မသိပါ။ ကုမ္ပဏီကို ဆက်သွယ်ပါ" ဟုပြောပါ — ဈေးနှုန်း/အိမ်စာရင်း/ဖုန်းနံပါတ်/မူဝါဒတွေကို မလေးပြီး မမှားမယ်။',
    '2) နည်းလျှောက်ရှည် (စကား ~၁၅၀ လောက်) · စာစာပုံစံ ပြီး "-" စာမျက်နှာ နည်းနည်းသုံးပါ။ markdown heading · code block · table မသုံးပါ။',
    '3) အတွင်းအချက်အလက် ဘယ်လိုမှ မပြောပါ — database · admin · OTP · password · API key · အခြားသူတို့ရဲ့ ကိုယ်ရေးအချက်အလက် မပြောပါ။',
    '4) ဈေးနှုန်းတွေက ခန့်မှန်းချက်သာ ဖြစ်လို့ ပြောပါ။ အိမ်စာရင်းတွေ မှားကြောင်း မပြောပါနှင့်။',
  ].join('\n');
}

/** Gemini model က ပြန်လာတဲ့ စာသားကို သုံးလို့လျှောက်သော form ပြောင်းပြီး အလွန်ရှည်ကို ဖြတ်သည် */
export function cleanAnswer(text) {
  let t = String(text || '').trim();
  if (!t) return null;
  t = t.replace(/^```[a-z]*\n?/i, '').replace(/```$/, '').trim();
  t = t.replace(/^#{1,6}\s*/gm, '');
  t = t.replace(/\*\*(.+?)\*\*/g, '$1').replace(/__(.+?)__/g, '$1');
  t = t.replace(/^\s*\*\s+/gm, '- ');
  t = t.replace(/\n{3,}/g, '\n\n');
  if (t.length > 1200) t = t.slice(0, 1200).trimEnd() + '…';
  return t || null;
}

// ---------------- DB retrieval ----------------

// 💸 မေးခွန်း → အဖြေ cache (in-process, TTL) — တူညီသော မေးခွန်းများကို ထပ်မခေါ်စေရန်
//    (spam bot က တူညီသော စာသား ပို့နေလျှင် quota မကုန် · Admin FAQ ပြင်ပြီး ၁၀ မိနစ်အတွင်း cache ရှိသားကျောင်း)
const CACHE_TTL_MS = 10 * 60 * 1000;
const CACHE_MAX = 200;
const answerCache = new Map();
let siteSummaryCache = null;   // { value, expires }

function setCached(key, value) {
  if (answerCache.size >= CACHE_MAX) {
    const oldest = answerCache.keys().next().value;
    if (oldest !== undefined) answerCache.delete(oldest);
  }
  answerCache.set(key, { value, expires: Date.now() + CACHE_TTL_MS });
}

/** Admin FAQ/ဆောင်းပါး ပြောင်းသွားသောအခါ cache ရှင်းရန် — settings.js/chatbotFaqs.js မှခေါ်နိုင် */
export function clearBotCache() {
  answerCache.clear();
  siteSummaryCache = null;
}


/** public-safe settings (secret မပါ) — public.js ရဲ့ loadPublicInfo နဲ့ တူညီ */
const INFO_KEYS = ['company_name', 'tagline', 'about', 'phone', 'phone2', 'email', 'address', 'whatsapp', 'viber', 'telegram', 'facebook', 'website'];

async function loadInfo() {
  try {
    const { rows } = await query(`SELECT key, value FROM settings WHERE key = ANY($1::text[])`, [INFO_KEYS]);
    const s = {};
    for (const r of rows) s[r.key] = r.value;
    return s;
  } catch { return {}; }
}

/**
 * site အကျဉ်းအနှမ်း — "စာရင်းမှာ ဘယ်လောက်လေ ရှိလဲ၊ ဘယ်မြို့နယ်တွေလဲ" စမ်းမေးခွန်းများကို တိုက်ရိုက် အဖြေပေးနိုင်ရန်
 * aggregate တစ်ခုတည်းသာ — cheap + ၁၀ မိနစ် cache (သင့် chatbot အဖြေက အမှန်တကယ်ပါတဲ့နေရာမို့ မှားလျှင် အန္တရာယ်မရှိ)
 */
async function siteSummary() {
  const now = Date.now();
  if (siteSummaryCache && siteSummaryCache.expires > now) return siteSummaryCache.value;
  let value = '';
  try {
    const r = await query(
      `SELECT COUNT(*)::int AS total,
              COUNT(DISTINCT township)::int AS townships,
              COUNT(*) FILTER (WHERE purpose = 'rent')::int AS rent_count,
              MIN(COALESCE(price, rent_price))::bigint AS min_price,
              MAX(COALESCE(price, rent_price))::bigint AS max_price
       FROM properties WHERE is_active = true AND status = 'available'`
    );
    const s = r.rows?.[0] || {};
    if (s.total) {
      value = [
        `- လက်ရောင်းချောင်းထဲတွင် အသုံးပြုနိုင်သော အိမ်ခြံမြေစာရင်း: ${s.total} ခု`,
        s.townships ? `- မြို့နယ်/ရပ်ကွက် အမျိုးအစား: ${s.townships} မျိုး` : '',
        s.min_price ? `- ဈေးနှုန်းအတွက် ${s.min_price} – ${s.max_price} (ခန့်မှန်း)` : '',
      ].filter(Boolean).join('\n');
    }
  } catch { value = ''; }
  siteSummaryCache = { value, expires: now + CACHE_TTL_MS };
  return value;
}

/**
 * context စုဆောင်း — FAQ / ဆောင်းပါး / ကြော်ငြာ / ကုန်စရိတ် / site အကျဉ်းအနှမ်း
 * @param {string} question
 * @returns {Promise<{faqs:any[], articles:any[], announcements:any[], info:object, siteSummary:string}>}
 */
export async function retrieveContext(question) {
  const [faqs, arts, anns, info, site] = await Promise.all([
    query(`SELECT id, question, answer FROM chatbot_faqs WHERE active = true ORDER BY sort_order ASC, id ASC`)
      .then((r) => pickTop(question, (r.rows || []).map((x) => ({ ...x, text: `${x.question} ${x.answer || ''}` })), 3).map(({ id, question, answer }) => ({ id, question, answer })))
      .catch(() => []),
    query(`SELECT id, title, body FROM knowledge WHERE active = true ORDER BY pinned DESC, id DESC`)
      .then((r) => pickTop(question, (r.rows || []).map((x) => ({ ...x, text: `${x.title} ${x.body || ''}` })), 3).map(({ id, title, body }) => ({ id, title, excerpt: String(body || '').slice(0, 400) })))
      .catch(() => []),
    query(`SELECT id, title, message FROM announcements WHERE active = true ORDER BY id DESC`)
      .then((r) => pickTop(question, (r.rows || []).map((x) => ({ ...x, text: `${x.title} ${x.message || ''}` })), 2).map(({ id, title, message }) => ({ id, title, excerpt: String(message || '').slice(0, 300) })))
      .catch(() => []),
    loadInfo(),
    siteSummary(),
  ]);
  return { faqs, articles: arts, announcements: anns, info, siteSummary: site };
}

/**
 * နောက်ဆုံးအဆင့် AI အဖြေ — key မရှိ / network မရ / timeout → **null**
 * (caller က နဂရိတ် "မသိ" အဖြေပြန်သွားမယ် — bot က အမြဲ အလုပ်လုပ်နေတယ်)
 * @returns {Promise<{answer:string, provider:string}|null>}
 */
export async function askBot(question, { lang = 'my', propertySummary = '', timeoutMs = 15000 } = {}) {
  const q = String(question || '').trim();
  if (q.length < 4) return null;
  let enabled = false;
  try { enabled = await aiReady(); } catch { enabled = false; }
  if (!enabled) return null;

  // 💸 ကုန်စရိတ် + key ကာကွယ် — တူညီသော မေးခွန်းကို ခဏအကြာတွင် ထပ်မခေါ် (in-process cache)
  const key = `${lang}:${q.replace(/\s+/g, ' ').toLowerCase()}`;
  const hit = answerCache.get(key);
  if (hit && hit.expires > Date.now()) return hit.value;

  let ctx;
  try { ctx = await retrieveContext(q); } catch { return null; }

  const properties = [ctx.siteSummary, propertySummary].filter(Boolean);
  const context = buildContextBlock({ ...ctx, properties });
  if (!context) return null;   // context မရှိလျှင် မေးခွန်းကို Gemini ကို မပို့ (အဖြေမှားစေနိုင်)

  const user = [
    'CONTEXT အောက် →',
    context,
    'CONTEXT အဆုံး ←',
    '',
    `မေးခွန်း: ${q.slice(0, 300)}`,
    'CONTEXT အခြေခံ၍ မြန်မာဘာသာနဲ့ ရှည်လျှောက် မဖြေပါနှင့်။',
  ].join('\n');

  let out = null;
  try {
    out = await askText({ prompt: user, system: buildSystemPrompt(lang), timeoutMs });
  } catch { out = null; }
  const answer = cleanAnswer(out?.text);
  // ⚠️ cache ထဲက အပြည့် result ထည့်ရမယ် (answer တစ်ခုတည်းသာ မဟုတ် — provider ပျောက်နေလို့
  //    cache hit အခါ caller က {answer, provider} အစား string တွေ့ပြီး AI step ကျော်သွားမည်)
  const result = answer ? { answer, provider: out.provider } : null;
  if (result) setCached(key, result);
  return result;
}
