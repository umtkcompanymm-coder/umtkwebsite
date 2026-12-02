// ============================================================
//  🧩 public router — မျှဝေ helper (R10 split · 2026-12-01)
// ------------------------------------------------------------
//  ကုဒ် လိုင်းများကို `routes/public.js` မှ **အတိအကျ ရွှေ့သည်** —
//  handler logic · SQL · default များကို မ ပြင်ရ။ `index.js` က sub-router များကို
//  မူလ အတိုင်း တပ်သည်။
// ============================================================

import crypto from 'crypto';
import { query } from '../../db.js';
import { getSettings } from '../../lib/settings.js';
import { rateLimit } from '../../lib/rateLimit.js';
import { PHOTOS_COL, COVER_POS_COL, COVER_ZOOM_COL } from '../../lib/media.js';
import { askBot } from '../../lib/chatRag.js';
import { tagsAnswerText } from '../../lib/tagsAnswer.js';
import { shortCache } from '../../lib/publicCache.js';
import sharp from 'sharp';

// ---------------- helpers · constants (route အားလုံး သုံးသည်) ----------------


// ---------------- လုံခြုံရေး: Website မေးမြန်းချက် spam ကာကွယ် ----------------
// IP တစ်ခုမှ ၁၀ မိနစ်အတွင်း ၁၀ ကြိမ်ထက် ပိုမပို့ရ (ပုံမှန် Customer များကို မထိခိုက်စေရန်)
export const inquiryLimit = rateLimit({ windowMs: 10 * 60 * 1000, max: 10, keyPrefix: 'inquiry', message: 'မေးမြန်းချက် ပို့မှု များလွန်းနေပါသည် — ခဏအကြာတွင် ပြန်ကြိုးစားပါ' });

// 🔐 F-02 — photo download သည် request တစ်ခုချင်းစီတွင် sharp composite (CPU စားသည်) —
// IP တစ်ခုမှ ၁ မိနစ်အတွင်း ၃၀ ကြိမ်ထက် မပိုရ (DoS amplifier ဖြစ်ခြင်း + watermark bypass ကြိုးစားမှု ကန့်သတ်ရန်)
export const downloadPhotoLimit = rateLimit({ windowMs: 60 * 1000, max: 30, keyPrefix: 'dlphoto', message: 'ဓာတ်ပုံ ဒေါင်းလုဒ် များလွန်းနေပါသည် — ခဏအကြာတွင် ပြန်ကြိုးစားပါ' });

// ---------------- PUBLIC PROPERTIES LIST ----------------

// 📊 Listing facets — "SELECT DISTINCT township/region/ward/region×township" ၄ ခုသည်
// **request ၏ filter များနှင့် မသက်ဆိုင်ဘဲ** (`is_active=true AND status='available'` သာ)၊
// ပြောင်းလဲမှုလည်း ရှားသည် — သို့သော် ယခင် code က ခေါ်တိုင်း ပြန်တွက်ခဲ့သည်
// (မြေပုံအတွက် `limit=500` ခေါ်ချက်တွင်ပါ အသုံးမပြုဘဲ)။ → 60s TTL memo ဖြင့်
// process တစ်ခုလျှင် ၆၀ စက္ကန့်တစ်ကြိမ်သာ တွက်သည် (listing တစ်ခုလျှင် query ၁၂ ခု → ၄ ခု)။
export const FACET_TTL_MS = 60 * 1000;

// 🗺 မြေပုံ view (`view=map`) — SiteMap ၏ marker/popup အတွက် **လိုသော ကော်လံများသာ**
// ယခင် — မြေပုံသည် စာရင်း query ကိုပင် `limit=500` ဖြင့် ခေါ်ခဲ့သဖြင့် မြေပုံ ကြည့်သူတိုင်း
//   (၁) description · polygon · tags · address · area_* · payment_plan … အပါ ကော်လံ ၄၁ ခု × ၅၀၀ တန်း
//   (၂) တန်းတိုင်း correlated subquery ၃ ခု (photos · cover_pos · cover_zoom)
//   (၃) COUNT + facet ၄ ခု
// ကို တစ်ခါတည်း ပေးခဲ့ရသည် — SiteMap က title · ဈေး · နေရာ · ဓာတ်ပုံ · ကိုဩဒိနိတ်သာ သုံးသည်။
// ယခု — marker အတွက် လိုသည့် ကော်လံများသာ (ဘာသာပြန်ရန် i18n ပါ) · COUNT/facet မလုပ် ·
// ၃၀ စက္ကန့် cache (anonymous သာ · URL key → filter တူသူများ query မထပ်)။
export const MAP_VIEW_TTL_MS = 30 * 1000;
export const mapViewCache = shortCache(MAP_VIEW_TTL_MS, 'properties-map');
export const MAP_COLS = `p.id, p.code, p.title, p.purpose, p.type, p.price, p.rent_price, p.currency,
       p.latitude, p.longitude, p.township, p.region, p.ward_village, p.i18n,
       (SELECT ${PHOTOS_COL('m')} FROM property_media m WHERE m.property_id = p.id AND m.kind='photo') AS photos,
       ${COVER_POS_COL()} AS cover_pos, ${COVER_ZOOM_COL()} AS cover_zoom`;

// cache ကို မြေပုံ view တွင်သာ ခံသည် — စာရင်း view ၏ freshness ကို မထိ
// (admin က အိမ်ခြံမြေ အသစ်ထည့်လျှင် စာရင်းတွင် ချက်ချင်း ပေါ်ရမည် · မြေပုံက marker အကူသာ)
export const cacheMapViewOnly = (req, res, next) => (req.query.view === 'map' ? mapViewCache(req, res, next) : next());

// ---------------- PUBLIC AI SEARCH (Website AI Chat) ----------------
// မြန်မာလို ရိုက်ရုံနဲ့ အိမ်ခြံမြေ ရှာပေးသည် — rule-based parser (အခမဲ့/အကန့်အသတ်မဲ့)
// 🤖 Gemini — **နောက်ဆုံးအဆင့်တွင်သာ** (searchSiteContent ၏ AI step) · rule-based အဖြေမရှိမှသာ ခေါ်သောကြောင့်
//    public traffic အများစုက ဈေးမကုန်ပါ · rate limit + မေးခွန်း cache (chatRag.js) + context မရှိလျှင် မခေါ်
export const aiSearchLimit = rateLimit({ windowMs: 60 * 1000, max: 20, keyPrefix: 'aisearch', message: 'ရှာဖွေမှု များလွန်းနေပါသည် — ခဏအကြာတွင် ပြန်ကြိုးစားပါ' });

// ============ Website အကြောင်းအရာ ရှာဖွေမှု (AI Chat — content answers) ============
// AI ဖြစ်သည့်အတွက် property သာမက — အသိပညာဆောင်းပါး၊ ကြော်ငြာ၊ ဆက်သွယ်ရန်၊
// ကုမ္ပဏီအကြောင်း စသည်တို့ကိုပါ မေးနိုင်သည် — rule-based ဖြင့် အခမဲ့ ဖြေပေးသည်
export function excerptText(s, n = 140) {
  const t = String(s || '').replace(/\s+/g, ' ').trim();
  return t.length > n ? t.slice(0, n).trimEnd() + '…' : t;
}
export function queryTokens(q) {
  return String(q || '').split(/[\s၊။,!?"']+/).filter((x) => x.length >= 2);
}
// public-safe ဆက်တင်များသာ (secrets မပါ)
export async function loadPublicInfo() {
  return getSettings([
    'company_name', 'tagline', 'about', 'phone', 'phone2', 'email', 'address',
    'whatsapp', 'viber', 'telegram', 'facebook', 'website',
  ]);
}

// 🏷 အိမ်ခြံမြေများတွင် တကယ် အသုံးပြုနေသော tag များ (အက္ခရာ အစီအစဉ်) — AI Chat အဖြေထဲ
//    ဖော်ပြသည့် tag တိုင်း နှိပ်လို့ရရန် (client က /api/public/tags မှ ထို စာရင်းကို ယူသည်)
//    ⚠️ DB မရ/မဖြစ်လျှင် [] — အဖြေက fallback စာသားသို့ ပြန်ကျသည် (bot အလုပ်ရပ် မဖြစ်ရ)
export async function loadTagNames(limit = 12) {
  try {
    const { rows } = await query(
      `SELECT DISTINCT unnest(tags) AS tag FROM properties
       WHERE is_active = true AND tags IS NOT NULL AND array_length(tags, 1) > 0
       ORDER BY tag LIMIT $1`, [limit]);
    return rows.map((r) => r.tag);
  } catch { return []; }
}

export async function searchSiteContent(q, propertyIntent = false, opts = {}) {
  const out = { answer: null, articles: [], announcements: [] };

  // 0) နှုတ်ဆက်ခြင်း — FAQ/feature ထက် ဦးစားပေး ("hello" article body ကြောင့် မပျက်စေရ)
  if (/^\s*(မင်္ဂလာ|ဟိုင်း|hello|hi\b|ကျေးဇူး|thanks|thank)/.test(q.trim())) {
    out.answer = '👋 မင်္ဂလာပါ! အိမ်ခြံမြေ ရှာဖွေမှု၊ ကုမ္ပဏီ အကြောင်း၊ ဆက်သွယ်ရန် — ဘာမဆို မေးနိုင်ပါတယ်။';
    return out;
  }

  // 1) Admin FAQ — ထည့်ထားသော မေးခွန်း/စာလုံးများနှင့် အကောင်းဆုံး ကိုက်ညီမှုကို ရှာပြီး တိုက်ရိုက် အဖြေ
  //    (FAQ က priority အမြင့်ဆုံး — Admin က ထိန်းချုပ်ထားသော အဖြေများကို ဦးစားပေး)
  try {
    const faqs = await query(
      `SELECT id, question, keywords, answer FROM chatbot_faqs WHERE active = true ORDER BY sort_order ASC, id ASC`);
    if (faqs.rows.length) {
      const tokens = queryTokens(q);
      let best = null, bestScore = 0;
      for (const f of faqs.rows) {
        const hay = `${f.question} ${f.keywords || ''}`.toLowerCase();
        let score = 0;
        for (const tok of tokens) if (hay.includes(tok.toLowerCase())) score++;
        if (score > bestScore) { bestScore = score; best = f; }
      }
      if (best && bestScore > 0) {
        out.answer = `❓ ${best.question}\n\n${best.answer}`;
        out.matchedFaqId = best.id; // 📚 learning log — ဘယ် FAQ က ဖြေသလဲ
        return out;
      }
    }
  } catch { /* optional */ }

  // 1) ဆက်သွယ်ရန် — ဖုန်း/လိပ်စာ/email/contact
  //    "ဘယ်မှာ" ကို property-related context မှာသာ သုံး ("အစားအစာ ဘယ်မှာ" မပါ)
  const contactKeywords = /ဖုန်း|ဆက်သွယ်|လိပ်စာ|email|address|phone|contact|ဘယ်လိုဆက်သွယ်/;
  const whereLocation = /ဘယ်မှာ.*(ရှိ|တည်|ဆက်)|ရုံး.*ဘယ်မှာ|office.*ဘယ်မှာ/;
  if (contactKeywords.test(q) || whereLocation.test(q)) {
    const s = await loadPublicInfo();
    const lines = [];
    if (s.company_name) lines.push(`🏢 ${s.company_name}`);
    if (s.phone) lines.push(`📞 ${s.phone}`);
    if (s.phone2) lines.push(`📞 ${s.phone2}`);
    if (s.email) lines.push(`✉️ ${s.email}`);
    if (s.address) lines.push(`📍 ${s.address}`);
    if (s.whatsapp) lines.push(`💬 WhatsApp: ${s.whatsapp}`);
    if (s.viber) lines.push(`💬 Viber: ${s.viber}`);
    if (s.telegram) lines.push(`💬 Telegram: ${s.telegram}`);
    if (s.facebook) lines.push(`👍 Facebook: ${s.facebook}`);
    out.answer = lines.length > 1
      ? `📞 ${q.includes('ဖုန်း') ? 'ဖုန်းနံပါတ်' : 'ဆက်သွယ်ရန် အချက်အလက်'}:\n${lines.join('\n')}`
      : '📞 ဆက်သွယ်ရန် အချက်အလက် မရရှိနိုင်သေးပါ — မကြာမီ ထည့်သွင်းပေးပါမည်';
    return out; // တိုက်ရိုက် အဖြေ ရှိပြီးသား — ဆောင်းပါး မရော
  }

  // 2) ကုမ္ပဏီ/အကြောင်း — about/tagline ("အကြောင်း" တစ်လုံးတည်းနဲ့ မဖြစ်စေရန်
  //    company-ညွှန်သော စကားလုံး ပါမှသာ — "အခွန် အကြောင်း" ကို ကုမ္ပဏီအဖြေ မပေးရ)
  if (!out.answer && /(umtk|ကုမ္ပဏီ|company|about|ဝန်ဆောင်မှု|အကျိုးဆောင်|ဘာတွေလုပ်ကိုင်|ဘာတွေလုပ်ပါ)/i.test(q)) {
    const s = await loadPublicInfo();
    const story = s.about || s.tagline || '';
    out.answer = story
      ? `🏢 ${s.company_name || 'UMTK Real Estate'} — ${excerptText(story, 220)}`
      : '🏢 အကြောင်း အချက်အလက် မရရှိနိုင်သေးပါ — မကြာမီ ထည့်သွင်းပေးပါမည်';
    return out;
  }

  // 2.5) Built-in Feature Explanations — software feature အကြောင်း မေးရင် ဖြေပေး
  //     Admin FAQ ထက် priority နည်း — FAQ မရှိမှသာ built-in ကို သုံး
  const FEATURE_EXPLANATIONS = [
    { keywords: ['price.badge', 'price badge', 'ဈေး.*badge', '📊', 'ဈေးနှိုင်းယှဉ်', 'price.compare', 'price compare', 'ဈေး.*ပျမ်းမျှ', 'ဈေး.*သက်သာ', 'ဈေး.*မြင့်'],
      answer: '📊 Price Badge ဆိုတာ — ဒီအိမ်ခြံမြေရဲ့ဈေးက တခြားတူညီတဲ့အိမ်ခြံမြေတွေနဲ့ နှိုင်းယှဉ်ပြီး ဘယ်လောက် မျှတလဲ ပြပေးတာပါ။\n\n🟢 သက်သာပါတယ် = ပျမ်းမျှထက် ဈေးပေါတယ် (ကောင်းတယ်!)\n🟡 ညီပါတယ် = ပျမ်းမျှနဲ့ ဈေးတူတယ်\n🔴 မြင့်ပါတယ် = ပျမ်းမျှထက် ဈေးမြင့်တယ်\n\nရပ်ကွက်တူ + typeတူ ရှိတဲ့ အိမ်ခြံမြေတွေနဲ့ပဲ ယှဉ်ပါတယ် — မတူတဲ့နေရာက ဈေးတွေနဲ့ မယှဉ်ပါဘူး။' },
    { keywords: ['lead.attribution', 'lead attribution', 'စွမ်းဆောင်ရည်', 'lead', 'ကြည့်ရှုမှု', 'unique.visitor', 'unique visitor', 'ထူးခြားသော.*ကြည့်', 'ထူးခြား.*visitor', 'conversion', 'ကြည့်.*မေး.*အချိုး'],
      answer: '📈 Lead Attribution ဆိုတာ — ဒီအိမ်ခြံမြေကို ဘယ်လောက်ကြည့်ခံရလဲ၊ ဘယ်နှစ်ယောက်မေးလဲ၊ ဖြစ်သွားလဲ ခြေရာခံပေးတာပါ။\n\n• စုစုပေါင်း ကြည့်ရှုမှု = ဘယ်နှစ်ခါ page ဖွင့်လဲ\n• ထူးခြားသော ကြည့်ရှုသူ = IP dedup — တစ်ယောက်ချင်းစီ (၂၄ နာရီအတွင်း)\n• မေးမြန်းမှု = WhatsApp/Viber/Telegram/Email inquiry\n• ကြည့်→မေး အချိုး = conversion rate\n\nဘယ် marketing channel က ပိုထိရောက်လဲ သိနိုင်ပါတယ်။' },
    { keywords: ['spec.card', 'spec card', 'spec card grid', 'အသေးစိတ်.*card', 'အိပ်ခန်း.*အနံ', 'အလျားအနံ', 'မျက်နှာစာ', 'စာရွက်စာတမ်း.*card'],
      answer: '📋 Spec Cards ဆိုတာ — အိမ်ခြံမြေရဲ့ အသေးစိတ် အချက်အလက်တွေကို card ပုံစံနဲ့ ပြပေးတာပါ။\n\n🛏 အိပ်ခန်း · 🛁 ရေချိုးခန်း · 🏢 အထပ်\n🧭 မျက်နှာမူ · 📐 အလျားအနံ · 📏 မျက်နှာစာ\n📄 စာရွက်စာတမ်း · 🗺 မြေပုံဧရိယာ\n\nField တစ်ခုချင်းစီ ဗလာဖြစ်ရင် မပေါ်ဘဲ ရှောင်ထားပါတယ်။' },
    { keywords: ['mortgage', 'ချေးငွေ', 'အရစ်ကျ', 'တွက်စက်', 'loan', 'installment', 'monthly.payment'],
      answer: '🧮 ချေးငွေ/အရစ်ကျ တွက်စက် ဆိုတာ — အိမ်ခြံမြေဈေးကို ဘဏ်ချေးငွေနဲ့ ဝယ်ရင် လစဉ် ဘယ်လောက်ဆပ်ရမလဲ ခန့်မှန်းပေးတာပါ။\n\n• ငွေသွင်း (%) — ပထမဆုံး ဘယ်လောက်ထည့်မလဲ\n• သက်တမ်း (နှစ်) — ဘယ်နှစ်နှစ် ဆပ်မလဲ\n• အတိုးနှုန်း (%/နှစ်) — ဘဏ်အတိုးနှုန်း\n\nခန့်မှန်းချက်သာဖြစ်ပြီး တကယ့်ဘဏ်ချေးငွေနဲ့ ကွာခြားနိုင်ပါတယ်။' },
    { keywords: ['ad.performance', 'ad performance', 'ad perf', 'ကြော်ငြာ.*စွမ်းဆောင်ရည်', 'ကြော်ငြာ.*performance', 'ဘယ်ကြော်ငြာ', 'ad.*track'],
      answer: '📊 Ad Performance ဆိုတာ — ဘယ်ကြော်ငြာက ဖောက်သည်မေးလာစေလဲ ခြေရာခံပေးတာပါ။\n\n• ဖုန်းနံပါတ် တိုက်ဆိုင်မှု — inquiry ထဲက ဖုန်းနံပါတ်ကို client/transaction နဲ့ တိုက်စစ်\n• ကြော်ငြာ website — Facebook, Google, WhatsApp...\n• Agent name — ဘယ် agent က ကြော်ငြာထားလဲ\n\nFacebook Ad က ပိုထိရောက်ရင် budget ကို အဲ့ဘက် ပိုချထားနိုင်ပါတယ်။' },
    // 🏷 Tags — `answer` က fallback သာ · တကယ့် အဖြေကို အောက်တွင် DB tag စာရင်းဖြင့် တည်ဆောက်သည်
    //    (tagsAnswer.js) — “နှိပ်လို့ရတယ်” ဆိုသည့် tag တိုင်း တကယ် ရှိရမည်
    { key: 'tags', keywords: ['tag', 'tags', 'tag.*search', 'tag.*chip', '🏷', 'label.*search'],
      answer: '🏷 Tags ဆိုတာ — အိမ်ခြံမြေရဲ့ အထူးလက္ခဏာတွေကို မှတ်သားထားတာပါ။\n\nAI Chat Bot မှာ tag chip တွေကို နှိပ်ပြီး ရှာလို့ရပါတယ်။' },
    { keywords: ['polygon', 'မြေပုံ', 'map', 'မြေပုံပေါ်', 'ဧရိယာ.*တွက်', 'area.*compute', 'polygon.*area'],
      answer: '🗺 မြေပုံ ဆိုတာ — အိမ်ခြံမြေ မြေပုံပေါ်မှာ ခြံကွက်ကို ဆွဲပြီး ဧရိယာကို အလိုအလျောက် တွက်ပေးတာပါ။\n\n• Admin Panel → မြေပုံ tab မှာ ခြံကွက်ဆွဲလို့ရပါတယ်\n• ဧရိယာကို acres/ sqft/ sqm နဲ့ ပြပေးပါတယ်\n• Website မှာ visitor တွေကို မြေပုံပေါ်မှာ ကြည့်ခိုင်းလို့ရပါတယ်' },
    { keywords: ['view', 'views', 'ကြည့်ရှု', 'visitor', 'visitor.*track', 'unique.*visitor', 'IP.*hash'],
      answer: '👁 View Tracking ဆိုတာ — အိမ်ခြံမြေ page ကို ဘယ်နှစ်ခါ ကြည့်လဲ ရေတွက်ပေးတာပါ။\n\n• Bot တွေကို ဖယ်ပေးတယ် (Googlebot, Facebook...)\n• IP hash နဲ့ တစ်ယောက်ချင်းစီ ခွဲခြမ်းတယ် (privacy ကောင်း)\n• ၂၄ နာရီအတွင်း ပြန်ကြည့်ရင် count မတိုးဘူး\n• ၃၀ ရက်ကျော် log တွေကို auto-cleanup လုပ်ပေးတယ်' },
    { keywords: ['compare', 'ဈေးနှိုင်း', 'price.*compare', 'ဈေး.*နှိုင်းယှဉ်', 'market.*rate', 'ဈေးကွက်'],
      answer: '⚖️ Price Compare ဆိုတာ — ဒီအိမ်ခြံမြေရဲ့ဈေးကို တခြားတူညီတဲ့အိမ်ခြံမြေတွေနဲ့ နှိုင်းယှဉ်ပေးတာပါ။\n\nရပ်ကွက်တူ + typeတူ ရှိတဲ့ အိမ်ခြံမြေတွေနဲ့ပဲ ယှဉ်ပါတယ် — မတူတဲ့နေရာက ဈေးတွေနဲ့ မယှဉ်ဘူး။ ဒါကြောင့် တိကျပါတယ်။' },
    { keywords: ['confirm.*modal', 'confirm modal', 'အတည်ပြု', 'confirm.*save', 'သိမ်းမည်.*confirm'],
      answer: '✅ Confirm Modal ဆိုတာ — အိမ်ခြံမြေ ထည့်/ပြင်တဲ့အခါ သိမ်းခါနီးမှာ ထည့်ထားတဲ့ data အကုန်ကို card view နဲ့ ပြပြီး Confirm လုပ်ခိုင်းတာပါ။\n\n• Enter နှိပ်ရုံနဲ့ သိမ်းမသွားတော့ဘူး\n• ဖောင်ဖြည့်ထားတာ မှန်လား ပြန်စစ်လို့ရတယ်\n• ပြန်ပြင်ချင်ရင် ပြန်ပြင်လို့ရတယ်' },
    { keywords: ['dark.mode', 'dark mode', 'မှောင်ဘက်', 'mode.*dark', 'theme.*dark', 'အမှောင်'],
      answer: '🌙 Dark Mode ဆိုတာ — Website ကို မှောင်ညိတဲ့ ပုံစံနဲ့ ပြောင်းလို့ရတာပါ။\n\n• ထိပ်ပိုင်း ညာဘက်ထောင့်က 🌙 icon ကို နှိပ်ပြီး ပြောင်းလို့ရပါတယ်\n• Browser ရဲ့ dark mode setting ကိုလည်း အလိုအလျောက် လိုက်ပါတယ်\n• Dark mode မှာလည်း စာတွေ ပြတ်သားစွာ မြင်ရပါတယ်' },
  ];

  if (!out.answer) {
    const qLower = q.toLowerCase();
    for (const feat of FEATURE_EXPLANATIONS) {
      const matched = feat.keywords.some((kw) => {
        try { return new RegExp(kw, 'i').test(qLower) || qLower.includes(kw.toLowerCase()); } catch { return qLower.includes(kw.toLowerCase()); }
      });
      if (matched) {
        // 🏷 Tags အဖြေတွင် တကယ် ရှိသော tag များကို ဖော်ပြသည် (နှိပ်လို့ရသော chip များနှင့် ကိုက်ညီစေရ)
        out.answer = feat.key === 'tags' ? tagsAnswerText(await loadTagNames()) : feat.answer;
        out.featureAnswer = true;
        break;
      }
    }
  }

  // 4.5) 🤖 AI step (last resort) — **propertyIntent early-return မတိုင်မီ** ထားရမယ်
  //      (2026-10-06 live test တွင် တွေ့သော bug — rule-based parser က
  //       "ငှားရန် လျှောက်ဆိုင်တဲ့အခါ ဘယ်ဒေတာတွေကြည့်ရမလဲ" ကို filter အဖြစ် တွယ်သောအခါ
  //       AI step ကျော်သွားပြီး ဘာမှ မဖြေခဲ့ပါ)
  //      · ရလဒ် (rows) ရှိပြီးဆိုလျှင် အိမ်စာရင်းကိုသာ ပြတင်ခတ် (AI မခေါ် — ကုန်စရိတ်)
  //      · ရလဒ် ၀ ခု / မသိတဲ့မေးခွန်း → AI ဖြင့် ရှင်းပြပေး
  //      · သင့် site အချက်အလက် (FAQ · ဆောင်းပါး · ကြော်ငြာ · ကုန်စရိတ် · site အကျဉ်း) ကို context အဖြစ် ပေးပို့
  //      · provider chain — Groq → OpenRouter → Gemini (aiProviders.js) · တစ်ခုမရသေးလျှင် နောက်တစ်ခုသို့ အလိုအလျောက်
  //      · key မရှိ/အချိန်ကုန်/context မရှိ → null → အောက်က နဂရိတ် "မသိ" အဖြေပြန်သည် (feature အလုံး ဆက်လက်အလုပ်လုပ်)
  if (!out.answer && !out.articles.length && !out.announcements.length
    && !(propertyIntent && opts.hasResults)) {
    try {
      const ai = await askBot(q, { lang: opts.lang || 'my' });
      if (ai && ai.answer) {
        out.answer = ai.answer;
        out.aiAnswer = true;
        out.aiProvider = ai.provider;   // ဘယ် provider က ဖြေတာ (log/monitor အတွက်)
      }
    } catch { /* AI step မအလုပ်လုပ်ရင် rule-based အဖြေပြန်ပါသည် */ }
  }

  // property ရည်ရွယ်ချက် ရှင်းရှင်း ရှိလျှင် (အမျိုးအစား/မြို့နယ်/ဈေး …) — ဆောင်းပါး/ကြေညာချက် မရော (အိမ်ခြံမြေ ရလဒ်သာ)
  if (propertyIntent) return out;

  // 3) အသိပညာ ဆောင်းပါးများ — title/body တွင် မေးခွန်း စာလုံးများ ပါမှု အလိုက် ရှာ
  try {
    const arts = await query(
      `SELECT id, title, category, body FROM knowledge WHERE active = true ORDER BY pinned DESC, id DESC`);
    const tokens = queryTokens(q);
    const matched = [];
    for (const a of arts.rows) {
      const hay = `${a.title} ${a.body || ''}`.toLowerCase();
      let score = 0;
      for (const tok of tokens) if (hay.includes(tok.toLowerCase())) score++;
      if (score > 0) matched.push({ a, score });
    }
    matched.sort((x, y) => y.score - x.score || y.a.id - x.a.id);
    out.articles = matched.slice(0, 3).map((m) => ({
      id: m.a.id, title: m.a.title, category: m.a.category || '', excerpt: excerptText(m.a.body, 130),
    }));
  } catch { /* optional */ }

  // 4) ကြော်ငြာ/ကြေညာချက်များ
  try {
    // link/placement ပါ ပို့သည် — AI Chat တွင် ကြော်ငြာ ကတ်ကို နှိပ်လို့ရအောင်
    // (ဖောက်သည် တိုင်ချက် ၂၀၂၆-၁၀-၁၂ — "ကြေညာချက် ကတ်ကို Click လုပ်လို့မရ")
    const anns = await query(`SELECT id, title, message, link, placement FROM announcements WHERE active = true ORDER BY id DESC`);
    const tokens = queryTokens(q);
    const matched = [];
    for (const a of anns.rows) {
      const hay = `${a.title} ${a.message || ''}`.toLowerCase();
      let score = 0;
      for (const tok of tokens) if (hay.includes(tok.toLowerCase())) score++;
      if (score > 0) matched.push({ a, score });
    }
    matched.sort((x, y) => y.score - x.score || y.a.id - x.a.id);
    out.announcements = matched.slice(0, 2).map((m) => ({
      id: m.a.id, title: m.a.title, message: excerptText(m.a.message, 120),
      link: m.a.link || '', placement: m.a.placement || '',
    }));
  } catch { /* optional */ }

  // 5) မသိတဲ့မေးခွန်း — modern fallback with suggestions
  if (!out.answer && !out.articles.length && !out.announcements.length) {
    out.answer = '🤖 ဒီမေးခွန်းကို ဖြေဖို့ ကျွန်တော့်မှာ အဖြေ မရှိသေးပါ။ ဒါပေမယ့် အောက်ပါ အကြောင်းအရာတွေကို မေးနိုင်ပါတယ် —';
    out.suggestions = [
      '🏢 ကုမ္ပဏီအကြောင်း',
      '📞 ဆက်သွယ်ရန်',
      '🏷 Tags ဆိုတာဘာလဲ',
      '📊 Price badge ဆိုတာဘာလဲ',
      '🧮 ချေးငွေ/အရစ်ကျ တွက်စက်',
      'မြေကွက် ရန်ကုန်',
    ];
  }

  return out;
}

// ---------------- PUBLIC PRICE COMPARE (detail badge) ----------------
// ဈေးနှိုင်းယှဉ် badge — အမျိုးအစားတူ + အကျယ်အလိုက် (per-sqft) ယှဉ်တွက်သည်
// (တန်ဖိုးခန့်မှန်း tool နှင့် နည်းလမ်းတူ — ပျမ်းမျှ ယူနစ်ဈေး × ဤစာရင်း အကျယ်)
//  မလုံလောက်လျှင်: အမျိုးအစားတူ ပျမ်းမျှ ဈေး → မြို့နယ် ပျမ်းမျှ ဈေး သို့ အဆင့်ဆင့် ဆုတ်
export const SQFT_FACTOR = { acres: 43560, sqft: 1, sqm: 10.7639, perches: 272.25, perch: 272.25 };
export function toSqft(v, unit) {
  const a = parseFloat(v);
  if (!a || a <= 0) return null;
  const k = SQFT_FACTOR[String(unit || 'acres').toLowerCase()];
  return k ? a * k : null;
}
export function median(arr) {
  const nums = arr.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (!nums.length) return null;
  const mid = Math.floor(nums.length / 2);
  return nums.length % 2 ? nums[mid] : (nums[mid - 1] + nums[mid]) / 2;
}

// ---------------- WANTED (ဝယ်လိုသူ စာရင်းများ — Buyer များက လိုချင်သော အိမ်ခြံမြေ တင်နိုင်) ----------------
export const wantedLimit = rateLimit({ windowMs: 10 * 60 * 1000, max: 10, keyPrefix: 'wanted', message: 'တင်မှု များလွန်းနေပါသည် — ခဏအကြာတွင် ပြန်ကြိုးစားပါ' });

// ---------------- PUBLIC LISTING REPORT (🚩 scam/spam သတင်းပို့) ----------------
// Website မှ စာရင်းတစ်ခုကို သတင်းပို့နိုင်သည် — rate-limit (IP ၁ နာရီ ၅ ကြိမ်)
export const reportLimit = rateLimit({ windowMs: 60 * 60 * 1000, max: 5, keyPrefix: 'report', message: 'သတင်းပို့မှု များလွန်းနေပါသည် — ခဏအကြာတွင် ပြန်ကြိုးစားပါ' });

// ============================================================
//  PUBLIC PROPERTY DETAIL — view counting (unique visitor)
// ============================================================
// 🔐 H-1 — public property payload အတွက် ကော်လံ allow-list (SELECT p.* မသုံး)
// "SELECT p.*" ဖြင့် ဆွဲလျှင် ဝန်ထမ်းထည့်ထားသော ဆက်သွယ်ရန် (owner_phone/agent_phone/
// agent_phone2) နှင့် စနစ်တွင်းသူ (created_by/updated_by, last_editor_name) သည် login
// မလိုသော endpoint မှတဆင့် ယိုထွက်ပြီး paid-plan contact gate (:847) ကိုပါ ကျော်သည်။
// ဤစာရင်းထဲ မပါသော ကော်လံ = public မပေါ် (ကော်လံ အသစ် ထည့်လျှင် ကိုယ်တိုင် ဤစာရင်းသို့
// ထည့်မှ ပေါ်မည် · default က မပေါ်ခြင်း ဖြစ်သည်)။ ဆက်သွယ်ရန်ကို gated `owner` object ဖြင့်သာ ပေးသည်။
export const PUBLIC_PROPERTY_COLUMNS = [
  'id', 'code', 'title', 'type', 'status', 'purpose', 'price', 'rent_price', 'currency',
  'area_value', 'area_unit', 'area_computed', 'area_computed_unit', 'description',
  'address', 'township', 'region', 'latitude', 'longitude', 'google_map_url',
  'polygon', 'polygon_area_acres', 'polygon_area_sqft', 'polygon_area_sqm',
  'bedrooms', 'bathrooms', 'floors', 'facing', 'building_name', 'ward_village', 'street',
  'lot_no', 'parcel_no', 'land_type', 'doc_type', 'owner_status',
  'dim_length', 'dim_width', 'frontage_ft', 'price_per_sqft',
  'tags', 'features', 'entry_date',
  'fb_url', 'tiktok_url', 'youtube_url', 'instagram_url', 'linkedin_url', 'x_url',
  'views', 'is_active', 'created_at', 'updated_at',
  'owner_user_id', 'featured_until', 'project_status', 'payment_plan', 'i18n',
];
export const PUBLIC_PROPERTY_SELECT = PUBLIC_PROPERTY_COLUMNS.map((c) => `p.${c}`).join(', ');

// 🔐 H-1 — public property detail ထဲ ပို့သော media ကော်လံများ ("SELECT *" မသုံး)။
// `created_by` (စနစ်တွင်းသူ id) နှင့် `data` (DB base64 — payload ကြီးစေသည် · withUrl က ဖျက်ပြီးသား)
// မပါ — client က `url`/`filename`/`cover_pos` များသာ သုံးသည်။
export const PUBLIC_PROPERTY_MEDIA_COLUMNS = [
  'id', 'property_id', 'kind', 'filename', 'original_name', 'mime', 'size',
  'caption', 'is_cover', 'cover_pos', 'cover_zoom', 'created_at',
];
export const PUBLIC_PROPERTY_MEDIA_SELECT = PUBLIC_PROPERTY_MEDIA_COLUMNS.map((c) => `m.${c}`).join(', ');

// ---------------- PUBLIC TESTIMONIAL SUBMISSION (customer reviews) ----------------
// Website မှ ဖောက်သည်များ ကိုယ်တိုင် ချီးကျူးစာ ရေးပို့နိုင်သည် — spam ကာကွယ်ရန် rate limit
// (10/10min) + honeypot (bot များ ဖြည့်တတ်သော ဝှက်ထားသည့် field) — Admin approve ပြီးမှသာ
// လူအများ မြင်ရမည် (public GET က approved=true သာ ပြန်ပေးသည်)
export const testimonialLimit = rateLimit({ windowMs: 10 * 60 * 1000, max: 10, keyPrefix: 'testimonial', message: 'ချီးကျူးစာ ပို့မှု များလွန်းနေပါသည် — ခဏအကြာတွင် ပြန်ကြိုးစားပါ' });

// ---------------- PROPERTY ALERTS (စာရင်းအသစ် အကြောင်းကြားချက်) ----------------
export const alertLimit = rateLimit({ windowMs: 10 * 60 * 1000, max: 10, keyPrefix: 'alert', message: 'အကြောင်းကြားချက် စာရင်းသွင်းမှု များလွန်းနေပါသည် — ခဏအကြာတွင် ပြန်ကြိုးစားပါ' });

// ============================================================
// 🔐 M-3 — unsubscribe ကို **POST ဖြင့်သာ** လုပ်သည် (ယခင် — GET + token → scanner/prefetcher
// ဖွင့်ရုံဖြင့် စာရင်းပယ်ဖျက်ခံရသည် · token က access log/Referer/history ထဲ ကျန်သည်)။
//
// စီစဉ်ချက် —
//  · GET /alerts/unsubscribe?token=… → ဘာမှ မပြောင်းလဲပါ — token ကို **တစ်စက္ကန့်အတွင်း
//    အသုံးပြုနိုင်သော (၆၀ စက္ကန့်) one-time CSRF token** ဖြင့် confirmation page (HTML)
//    render လုပ်ပြီး form (method=POST) ထဲ hidden field အဖြစ် ထည့်ပေးသည်။
//    (page render ချင်း session cookie မထည့်သောကြောင့် re_csrf cookie မရှိ — csrfProtect က
//    cookie-less POST ကို ခွင့်ပြုသည်၊ ထို့ကြောင့် one-time token ဖြင့် ကာကွယ်သည်)
//  · POST /alerts/unsubscribe (application/x-www-form-urlencoded · token + xcsrf) →
//    token မှန် + one-time CSRF မှန်မှ သာ active=false — တစ်ကြိမ်သုံးပြီးသော CSRF token
//    ပြန်သုံးမိလျှင် 403 (replay ပိတ်)
//  · token သည် unsubscribe အောင်မြင်လျှင် `''` ဖြစ်သွားသည် (unsubscribeAlert) — link ထပ်ဖွင့်မိလျှင်
//    "ရှာမတွ့" page ပြသည် (တစ်ကြိမ်တည်း အလုပ်လုပ်သော link)
// ============================================================
export const UNSUB_CSRF_TTL_MS = 60 * 1000;
export const unsubCsrfTokens = new Map(); // one-time token → issuedAt (process-memory · စာမျက်နှာ ၆၀ စက္ကန့်အတွင်း submit)

export function issueUnsubCsrfToken() {
  // အဟောင်းများ သန့်ရှင်းရေး (Map ကြီးမပေါက်စေရန်)
  const now = Date.now();
  for (const [t, at] of unsubCsrfTokens) if (now - at > UNSUB_CSRF_TTL_MS) unsubCsrfTokens.delete(t);
  const tok = crypto.randomBytes(24).toString('hex');
  unsubCsrfTokens.set(tok, now);
  return tok;
}

export function consumeUnsubCsrfToken(tok) {
  const at = String(tok || '').length === 48 ? unsubCsrfTokens.get(String(tok)) : undefined;
  if (at === undefined || Date.now() - at > UNSUB_CSRF_TTL_MS) return false;
  unsubCsrfTokens.delete(String(tok)); // one-time — replay ပိတ်
  return true;
}

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function unsubscribePageHtml({ token, csrf, error, done }) {
  const lang = `<!doctype html><html lang="my"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>အကြောင်းကြားချက် ဖြုတ်ခြင်း</title>
<style>body{font-family:system-ui,'Noto Sans Myanmar',Arial,sans-serif;background:#f1f5f9;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0}.card{background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:32px;max-width:420px;text-align:center;box-shadow:0 4px 12px rgba(15,23,42,.06)}h1{font-size:20px;margin:0 0 10px;color:#0f172a}p{color:#475569;font-size:14px;line-height:1.7;margin:0 0 18px}button{background:#1d4ed8;color:#fff;border:0;border-radius:8px;padding:10px 22px;font-size:14px;font-family:inherit;cursor:pointer}button:hover{background:#1e40af}.ok{color:#047857}.err{color:#b91c1c}.muted{font-size:12px;color:#94a3b8;margin-top:14px}</style></head>
<body><div class="card">`;
  if (done) {
    return `${lang}<h1 class="ok">✅ အကြောင်းကြားချက်မှ ဖြုတ်ပြီးပါပြီ</h1><p>ဤ filter အတွက် နောက်ထပ် အကြောင်းကြားချက် မပို့တော့ပါ။</p></div></body></html>`;
  }
  if (error) {
    return `${lang}<h1 class="err">⚠️ ${esc(error)}</h1><p>အကြောင်းကြားချက် ဆက်လက်ရရှိနေပါမည်။ email ထဲမှ link ကို ပြန်ဖွင့်ပါ။</p></div></body></html>`;
  }
  return `${lang}<h1>🔔 အကြောင်းကြားချက် ဖြုတ်မလား?</h1><p>ဤစာရင်းကို ဖြုတ်လျှင် ကိုက်ညီသော အိမ်ခြံမြေ အသစ်များအတွက် အကြောင်းကြားချက် မရတော့ပါ။</p>
<form method="POST" action="/api/public/alerts/unsubscribe">
<input type="hidden" name="token" value="${esc(token)}"><input type="hidden" name="xcsrf" value="${esc(csrf)}">
<button type="submit">အကြောင်းကြားချက် ဖြုတ်မည်</button></form>
<p class="muted">မဖြုတ်လိုပါက ဤစာမျက်နှာကို ပိတ်လိုက်ပါ။</p></div></body></html>`;
}

// ---------------- PHOTO DOWNLOAD (logo watermark + contact strip on-the-fly) ----------------
// ဓာတ်ပုံ download လုပ်တဲ့အခါ — (၁) အပေါ်ညာဘက်ထောင့်တွင် Company Logo watermark
// (photo_watermark ဖွင့်ထားမှ) + (၂) အောက်ခြေ contact strip — ဖိုင်ထဲကို ရိုက်သွင်းပေးသည်။
// (upload ချိန်တွင် မရိုက်တော့ပါ — မူရင်းပုံ သန့်သန့် သိမ်း၊ website က client overlay ဖြင့် ပြသည်)
// watermark settings များကို တစ်ကြိမ်တည်း ဖတ်၍ download ရော preview ရော သုံးရန်
export async function readPhotoWmSettings() {
  const kv = await getSettings([
    'photo_watermark', 'photo_watermark_opacity', 'pdf_watermark_font', 'pdf_watermark_opacity',
  ]);
  const wmOpacityNum = parseFloat(kv.photo_watermark_opacity);
  const stripOpNum = parseFloat(kv.pdf_watermark_opacity);
  return {
    wmOn: String(kv.photo_watermark ?? '1') !== '0',
    wmOpacity: Number.isFinite(wmOpacityNum) && wmOpacityNum >= 0 && wmOpacityNum <= 1 ? wmOpacityNum : 1,
    stripFont: parseFloat(kv.pdf_watermark_font) > 0 ? parseFloat(kv.pdf_watermark_font) : 56,
    stripOpacity: Number.isFinite(stripOpNum) && stripOpNum >= 0 ? Math.min(1, Math.max(0, stripOpNum)) : 0.14,
  };
}

// ⚡ Settings ရဲ့ နမူနာ ကြိုကြည့်ရှုမှု — Admin က watermark slider ပြောင်းတာနဲ့ download အစစ်မှာ
// ရမည့် ရလဒ် (ထောင့် logo + အောက်ခြေ contact strip) ကို ချက်ချင်း မြင်ရအောင် sample ပုံပေါ်တွင် ပြသည်။
// (တူညီသော buildPhotoDownloadComposites pipeline ကို သုံး၍ preview == download အစစ်)
export const SAMPLE_W = 1200;
export const SAMPLE_H = 800;
let sampleBaseCache = null;
export function sampleSceneSvg() {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${SAMPLE_W}" height="${SAMPLE_H}" viewBox="0 0 ${SAMPLE_W} ${SAMPLE_H}">` +
    '<defs>' +
    '<linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8ec5f7"/><stop offset="1" stop-color="#edf7ff"/></linearGradient>' +
    '<linearGradient id="grass" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8ccd70"/><stop offset="1" stop-color="#3d8b41"/></linearGradient>' +
    '</defs>' +
    '<rect width="1200" height="470" fill="url(#sky)"/>' +
    '<circle cx="160" cy="140" r="150" fill="#ffffff" opacity="0.4"/>' +
    '<circle cx="160" cy="140" r="64" fill="#ffe28a"/>' +
    '<rect y="450" width="1200" height="350" fill="url(#grass)"/>' +
    '<path d="M0 520 Q210 400 430 500 T840 495 T1200 470 V560 H0 Z" fill="#aade97" opacity="0.85"/>' +
    '<g stroke="#ffffff" stroke-opacity="0.6" stroke-width="3" fill="none">' +
    '<rect x="90" y="585" width="250" height="160"/><rect x="360" y="585" width="250" height="160"/>' +
    '<rect x="630" y="585" width="250" height="160"/><rect x="900" y="585" width="230" height="160"/>' +
    '</g>' +
    '<g fill="#d8eec4">' +
    '<rect x="150" y="630" width="130" height="80"/><rect x="420" y="645" width="130" height="70"/>' +
    '<rect x="690" y="625" width="130" height="95"/><rect x="950" y="640" width="120" height="75"/>' +
    '</g>' +
    '<circle cx="80" cy="535" r="26" fill="#2e7d32"/><circle cx="80" cy="560" r="30" fill="#256d29"/>' +
    '<circle cx="560" cy="555" r="30" fill="#2e7d32"/><circle cx="1120" cy="530" r="24" fill="#2e7d32"/>' +
    '</svg>';
}
export async function getSampleBase() {
  if (sampleBaseCache) return sampleBaseCache;
  sampleBaseCache = await sharp(Buffer.from(sampleSceneSvg())).jpeg({ quality: 90 }).toBuffer();
  return sampleBaseCache;
}
