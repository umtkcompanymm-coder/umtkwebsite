import { Router } from 'express';
import { query, q1 } from '../../db.js';
import { getSetting } from '../../lib/settings.js';
import { requireAuth } from '../../middleware/auth.js';
import { requirePerm, requireSuperAdmin } from '../../lib/permissions.js';
import { logActivity } from '../../lib/audit.js';
import { geminiEnabled, geminiText } from '../../lib/gemini.js';
import { parseAiQuery, bestNameMatch } from '../../lib/aiParse.js';
import { cloudConfig, hasCloudDestination } from '../../lib/cloudBackup.js';
import { sendServerError } from '../../lib/httpError.js';
import { rateLimit } from '../../lib/rateLimit.js';
// 📁 uploads/ တည်နေရာ — `UPLOAD_DIR` env ဖြင့် ပြောင်းနိုင် (lib/paths.js က တစ်နေရာတည်းမှ ဆုံးဖြတ်သည်)
import { UPLOAD_DIR } from '../../lib/paths.js';
import fs from 'fs';
import os from 'os';
import path from 'path';

const router = Router();
// ⚠️ `router.use(requireAuth)` ကို index.js သို့ ရွှေ့ပြီး (module router အားလုံးအပေါ် တပ်ရန်)
// — shared ၏ router သည် အလွတ် ဖြစ်သည်။

// ============================================================
//  အသုံးဝင်သော helpers
// ============================================================

// ဧရိယာယူနစ်များကို စတုရန်းပေ (sqft) အဖြစ် ပြောင်း — ဈေးနှုန်း/ယူနစ် နှိုင်းယှဉ်ရန်
export const SQFT_PER = { acres: 43560, sqft: 1, sqm: 10.7639, perch: 272.25, perches: 272.25 };
export function toSqft(area, unit) {
  const a = parseFloat(area);
  if (!a || a <= 0) return null;
  const k = SQFT_PER[String(unit || 'acres').toLowerCase()];
  return k ? a * k : null;
}

export function median(arr) {
  const nums = arr.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (!nums.length) return null;
  const mid = Math.floor(nums.length / 2);
  return nums.length % 2 ? nums[mid] : (nums[mid - 1] + nums[mid]) / 2;
}

// MMK → သိန်း ဖော်မတ် (ဥပမာ 180000000 → "1,800 သိန်း")
export function lakh(v) {
  if (v == null || !Number.isFinite(v)) return null;
  return v / 100000;
}

export const TYPE_LABELS = {
  house: 'အိမ်', condo: 'တိုက်ခန်း/ကွန်ဒို', land: 'မြေကွက်', farm: 'ခြံ/လယ်မြေ',
  shop: 'ဆိုင်', office: 'ရုံး', other: 'အခြား',
};
export const PURPOSE_LABELS = { sale: 'ရောင်းရန်', rent: 'ငှားရန်', both: 'နှစ်မျိုးလုံး' };

// ============================================================
//  1) တန်ဖိုးခန့်မှန်း — GET /api/ai/estimate
//     ?type=&purpose=&township=&region=&area=&area_unit=&bedrooms=
//     DB မှ အလားတူ အိမ်ခြံမြေများ (comparables) ၏ ဈေးနှုန်း ပျမ်းမျှကို အခြေခံ၍
//     ခန့်မှန်းသည် — Gemini ရှိလျှင် မြန်မာလို ရှင်းလင်းချက် ထပ်ထည့်သည်
// ============================================================


// ============================================================
//  2) မြို့နယ် စာရင်းအင်း — GET /api/ai/township-stats
//     (township မပေးလျှင် အကုန် · ပေးလျှင် တစ်ခုတည်း)
// ============================================================


// ============================================================
//  3) AI ရှာဖွေမှု — POST /api/ai/search  { query }
//     မြန်မာလို ရိုက်ရုံဖြင့် filter များကို ခွဲထုတ်၍ သင့်လျော်သော အိမ်ခြံမြေများ ပြန်
//     (rule-based parser + Gemini ရှိလျှင် ပိုမိုတိကျ)
// ============================================================


// ============================================================
//  4) ဖော်ပြချက် auto-generate — POST /api/ai/describe
//     property အကွက်များ ထည့်၍ မြန်မာလို ကြော်ငြာစာသား ပြန်
// ============================================================


// ============================================================
//  4b) Social Media Content Generator — POST /api/ai/social
//      Property ဒေတာမှ Facebook Post + TikTok Caption + Video Script ထုတ်ပေးသည်
//      (template ဖြင့် အမြဲ အလုပ်လုပ် · Gemini ရှိလျှင် ပိုမို ဆွဲဆောင်မှုရှိအောင် မြှင့်)
// ============================================================
export const TONE_LABELS = { normal: 'သာမန်', friendly: 'ဖော်ရွေ', urgent: 'အလျင်လို' };

export function fmtArea(d) {
  const v = parseFloat(d.area_value);
  if (!v || v <= 0) return '';
  const u = d.area_unit === 'sqft' ? 'စတုရန်းပေ' : d.area_unit === 'sqm' ? 'စတုရန်းမီတာ' : 'ဧက';
  return `${v} ${u}`;
}
export function fmtMoney(v) {
  if (v == null || !Number.isFinite(Number(v)) || Number(v) <= 0) return '';
  return `${Math.round(lakh(Number(v))).toLocaleString('en-US')} သိန်း`;
}
export function excerpt(s, n = 90) {
  const t = String(s || '').replace(/\s+/g, ' ').trim();
  return t.length > n ? t.slice(0, n).trimEnd() + '…' : t;
}
export function socialHashtags(d) {
  const typeTag = { house: '#အိမ်ရောင်းရန် #အိမ်', condo: '#တိုက်ခန်း #ကွန်ဒို', land: '#မြေကွက် #မြေအရောင်း', farm: '#ခြံမြေ #လယ်မြေ', shop: '#ဆိုင်ခန်း', office: '#ရုံးခန်း' }[d.type] || '#အိမ်ခြံမြေ';
  const purposeTag = d.purpose === 'rent' ? '#ငှားရန်' : '#ရောင်းရန်';
  const tags = ['#အိမ်ခြံမြေ', typeTag, purposeTag];
  if (d.region) tags.push(`#${d.region}`);
  if (d.township) tags.push(`#${d.township}`);
  return [...new Set(tags)].join(' ');
}
// Tone အလိုက် ထူးခြားသော စာသား — "ဖော်ရွေ" ရွေးရင် သာမန်နဲ့ မတူအောင် ရှင်းရှင်း ကွဲအောင် သတ်မှတ်ထား
export const TONE_STYLE = {
  normal: {
    emoji: '🏡',
    question: 'မှန်ကန်ပြီး ပွင့်လင်းသော ဈေးနှုန်းဖြင့် ဖော်ဆောင်ပေးပါသည်။',
    hook: (typeL, loc) => `ဒီလို ${typeL}${loc ? ' ' + loc : ''} မြင်ဖူးလား?`,
    cta: '📞 စိတ်ဝင်စားပါက ဆက်သွယ်မေးမြန်းနိုင်ပါသည်။',
    tiktokCta: '👇 အသေးစိတ် သိချင်ရင် DM / Comment ထားခဲ့ပါ!',
  },
  friendly: {
    emoji: '😊',
    question: '😊 စိတ်ဝင်စားရင် လာကြည့်လို့ရပါတယ်နော် — မေးချင်တာရှိရင်လည်း ပြောပါ။',
    hook: (typeL, loc) => `ဟယ်! ဒီလို ${typeL}${loc ? ' ' + loc : ''} လေးတွေ့သွားလား? 😍`,
    cta: '😊 ကြည့်ချင်ရင် ဖုန်းဆက် / DM လုပ်လိုက်ပါနော်!',
    tiktokCta: '😍 ဒီနေရာလေး ကြိုက်ရင် DM ထားခဲ့လိုက်ပါနော်!',
  },
  urgent: {
    emoji: '🔥',
    question: '⏳ အလားတူစာရင်း နည်းပါးနေပါပြီ — အခုပဲ ဆက်သွယ်လိုက်ပါ!',
    hook: (typeL, loc) => `ဒီလို ${typeL}${loc ? ' ' + loc : ''} ရှာနေတာလား? အခုပဲ ကြည့်လိုက်ပါ!`,
    cta: '⏳ နောက်ကျရင် လက်လွတ်နိုင်ပါတယ် — အခုပဲ ဆက်သွယ်ပါ!',
    tiktokCta: '🔥 မြန်မြန် ဆက်သွယ်မှ ရမယ် — နောက်ကျရင် လက်လွတ်နိုင်ပါတယ်!',
  },
};

export function buildSocialTemplates(d) {
  const tone = TONE_STYLE[d.tone] || TONE_STYLE.normal;
  const typeL = TYPE_LABELS[d.type] || 'အိမ်ခြံမြေ';
  const purposeL = d.purpose === 'rent' ? 'ငှားရန်' : d.purpose === 'both' ? 'နှစ်မျိုးလုံး' : 'ရောင်းရန်';
  const loc = [d.region, d.township, d.ward_village].filter(Boolean).join('၊ ');
  const area = fmtArea(d);
  const price = d.purpose === 'rent' ? fmtMoney(d.rent_price) : fmtMoney(d.price);
  const beds = d.bedrooms ? `အိပ်ခန်း ${d.bedrooms} ခန်း` : '';
  const baths = d.bathrooms ? `ရေချိုးခန်း ${d.bathrooms} ခန်း` : '';
  const facing = d.facing ? `မျက်နှာမူ ${d.facing}` : '';
  const features = [area, beds, baths, facing].filter(Boolean).join(' · ');
  const contact = d.phone ? `\n📞 ဆက်သွယ်ရန်: ${d.phone}` : '\n📞 ဆက်သွယ်ရန်: DM / ဖုန်း';
  const question = tone.question;

  const title = `${tone.emoji} ${typeL} ${purposeL}${loc ? ' — ' + loc : ''}`;
  const body = [
    title,
    features ? `📍 ${loc}${features ? ' · ' + features : ''}` : `📍 ${loc}`,
    price ? `💰 ဈေးနှုန်း: ${price}` : '',
    d.description ? `📝 ${excerpt(d.description)}` : '',
    question,
    '✅ UMTK Real Estate — ယုံကြည်စိတ်ချရသော အိမ်ခြံမြေ အကျိုးဆောင်',
  ].filter(Boolean).join('\n');

  const tiktok = [
    `${tone.emoji} ${typeL} ${purposeL} ${loc ? '📍' + loc : ''}`,
    [features, price].filter(Boolean).join(' | '),
    tone.tiktokCta,
  ].filter(Boolean).join('\n') + '\n' + socialHashtags(d);

  // Video Script — duration (s) အလိုက် shot များ
  const shots = [];
  const dur = Number(d.script_duration) || 30;
  const hook = tone.hook(typeL, loc);
  shots.push({ t: '0-3s', visual: 'Hook — အိမ်ရှေ့/မြေကွက်ရှေ့ ချဲ့ပြ (ကျယ်ကျယ်)', audio: hook });
  shots.push({ t: '3-8s', visual: 'ပတ်ဝန်းကျင်/လမ်းမတန်း ရိုက်ပြ — နေရာကောင်းကြောင်း ပြ', audio: `${loc ? loc + ' မှာ ' : ''}${features ? features + ' ပါဝင်ပါတယ်' : 'နေရာကောင်း ဖြစ်ပါတယ်'}` });
  if (dur >= 30) shots.push({ t: '8-15s', visual: 'အတွင်း/အသေးစိတ် ရိုက်ပြ (အခန်း၊ မီးဖိုချောင်၊ ရေချိုးခန်း)', audio: 'အတွင်းပိုင်း အခြေအနေ ကြည့်လိုက်ပါ — ဝင်ပြီးသုံးလို့ရပါတယ်' });
  if (dur >= 60) {
    shots.push({ t: '15-25s', visual: 'ဧရိယာ/အကျယ် ထောင့်ကြီးဖြင့် ပြ', audio: `အကျယ် ${area || 'သိရှိရန် ဆက်သွယ်ပါ'} — ကျယ်ဝန်းသော နေရာ` });
    shots.push({ t: '25-40s', visual: 'အိမ်နီးချင်း/အဆောက်အဦး ဝန်းကျင် + မြေပုံပြ', audio: 'ပတ်ဝန်းကျင် လမ်းမတန်း၊ စျေး၊ ကျောင်း အနီးဖြစ်ပါတယ်' });
  }
  shots.push({ t: dur >= 60 ? '40-55s' : dur >= 30 ? '15-25s' : '8-13s', visual: 'ဈေး/အကျယ် စာသားဖြင့် ပြ', audio: price ? `ဈေးနှုန်း ${price}` : 'ဈေးနှုန်း သိလိုပါက ဆက်သွယ်ပါ' });
  shots.push({ t: dur >= 60 ? '55-60s' : dur >= 30 ? '25-30s' : '13-15s', visual: 'CTA — ဖုန်းနံပါတ်/အမှတ်တံဆိပ် ပြ', audio: `${tone.cta} UMTK Real Estate` });

  return {
    facebook: { title, body, hashtags: socialHashtags(d) },
    tiktok: { caption: tiktok },
    script: { duration: dur, shots },
  };
}



// ============================================================
//  4c) Script Studio — ယေဘုယျ ကြော်ငြာ/ဗီဒီယို Script ထုတ်လုပ်သူ
//      POST /api/ai/script-studio
//      { script_type, topic, duration, tone, language, brand, phone, details }
//      Facebook/TikTok/YouTube/Radio/Company Promotion/Real Estate — professional script
//      (template ဖြင့် အမြဲ အလုပ်လုပ် · Gemini ရှိလျှင် professional level ဖြင့် ပြန်ရေး)
// ============================================================
export const SCRIPT_TYPES = ['facebook', 'tiktok', 'youtube', 'radio', 'company', 'realestate'];
export const TYPE_META = {
  facebook: { label: 'Facebook Advertisement', lang: 'my' },
  tiktok: { label: 'TikTok / Reels', lang: 'my' },
  youtube: { label: 'YouTube Video', lang: 'my' },
  radio: { label: 'Radio / ကြော်ငြာ Voice-over', lang: 'my' },
  company: { label: 'Company Promotion', lang: 'my' },
  realestate: { label: 'Real Estate Advertisement', lang: 'my' },
};
export const TONES_MM = ['professional', 'friendly', 'urgent', 'luxury', 'casual'];
export const TONE_META = {
  professional: { icon: '👔', d: 'Professional — ယုံကြည်စိတ်ချရပြီး တည်ငြိမ် ကျွမ်းကျင်သော လေသံ' },
  friendly: { icon: '😊', d: 'Friendly — ဖော်ရွေပြီး နွေးထွေးသော စကားပြောလေသံ' },
  urgent: { icon: '🔥', d: 'Urgent — အရေးတကြီး ဖိတ်ခေါ်သော လေသံ' },
  luxury: { icon: '👑', d: 'Luxury — မြင့်မြတ် ဂုဏ်ယူဖွယ် စတိုင်' },
  casual: { icon: '🎉', d: 'Casual — ပေါ့ပါး ရယ်ရွှင်ဖွယ် လေသံ' },
};
// script_type အုပ်စု — output shape ကွဲသည်
export const SOCIAL_TYPES = new Set(['facebook', 'tiktok']);
export const STORY_TYPES = new Set(['youtube', 'radio', 'company', 'realestate']);
// tone နာမည် (မြန်မာ) — ကြော်ငြာ စာသားထဲ ထည့်ရန်
export function toneName(t) { return (TONE_META[t] || TONE_META.professional).icon + ' ' + t; }  // topic → မြန်မာလို ကြော်ငြာခေါင်းစဉ် ဖော်မတ် (topic ထဲ purpose ပါနေလျှင် ထပ်မထည့်)
export function topicTitle(topic, purpose) {
  const t = String(topic || '').trim();
  if (!t) return 'UMTK Real Estate — ယုံကြည်စိတ်ချရသော ဝန်ဆောင်မှု';
  // topic ထဲ purpose ပါခြင်း — နောက်ဆုံးစကားလုံး (သို့) "— နေရာ" ရှေ့မှာ ပါနေလျှင်
  const hasPurpose = /(?:ရောင်းရန်|ငှားရန်)\s*(?:$|[\s—])/.test(t) || /^[^—]*(?:ရောင်းရန်|ငှားရန်)[\s—]/.test(t);
  if (!hasPurpose && purpose === 'sale') return `🔥 ${t} ရောင်းရန် — အခုပဲ စုံစမ်းပါ`;
  if (!hasPurpose && purpose === 'rent') return `🏠 ${t} ငှားရန် — နေရာကောင်း ရှားပါးသည်`;
  return `✨ ${t}`;
}

// Hook လိုင်း — tone + topic ပေါ် မူတည် (topic ရှည်လွန်းလျှင် ကောင်းသော အပိုင်း ဖြတ်သည်)
export function buildHook(topic, tone) {
  const t = String(topic || '').trim() || 'ဒီကမ်းလှမ်းချက်';
  // topic ထဲက "— နေရာ" အပိုင်း ဖယ် — hook မှာ နေရာကြောင်းကြောင်း ထပ်မနေရန်
  const short = t.split(/\s*—\s*/)[0].trim() || t;
  // ရှည်သော topic တွင် နောက်ဆုံး "…ရောင်းရန်/…ငှားရန်" ကို ဖြတ်ပြီး နာမ်ပိုင်းသာ ထား
  const nice = short.replace(/\s*(?:ရောင်းရန်|ငှားရန်)\s*$/, '').trim() || short;
  const subject = nice.length > 40 ? nice.slice(0, 40).trimEnd() + '…' : nice;
  const h = {
    professional: `ထိပ်တန်း အိမ်ခြံမြေ ဝန်ဆောင်မှုက ${subject} အတွက် အထူးအခွင့်အရေး တစ်ခုကို ယူဆောင်လာပါပြီ။`,
    friendly: `ဟယ်… ${subject} ရှာနေတာလား? ဒီဟာက ခင်ဗျားအတွက်ပဲနော်! 😍`,
    urgent: `⏳ ${subject} ရရှိနိုင်တဲ့ ဈေးနှုန်းက နောက်ဆုံး ရက်အနည်းငယ်ပဲ လိုပါတော့တယ်!`,
    luxury: `ဘဝရဲ့ နောက်တစ်ဆင့်ကို တက်လှမ်းဖို့ — ${subject} က သင့်ကို စောင့်ကြိုနေပါတယ်။`,
    casual: `ခင်ဗျားတို့ ${subject} ကြားဖူးကြလား? ကြားဖူးရင် ပြန်ပြောပြဖို့ လိုမယ်နော်!`,
  }[tone] || `ဒီ ${subject} လေးကို ကြည့်လိုက်ပါဦး —`;
  return h;
}

// CTA — tone + brand
export function buildCta(tone, brand, phone) {
  const b = String(brand || '').trim() || 'UMTK Real Estate';
  const c = {
    professional: `အသေးစိတ် သိရှိလိုပါက ${b} သို့ ယနေ့ပဲ ဆက်သွယ်မေးမြန်းနိုင်ပါတယ်။${phone ? ` ဖုန်း: ${phone}` : ''}`,
    friendly: `စိတ်ဝင်စားရင် ${b} ကို DM / ဖုန်းဆက်ပြီး မေးကြည့်လိုက်ပါနော်!${phone ? ` 📞 ${phone}` : ''}`,
    urgent: `📞 အခုပဲ ${b} ကို ဆက်သွယ်လိုက်ပါ — နောက်ကျရင် လက်လွတ်နိုင်ပါတယ်!${phone ? ` (${phone})` : ''}`,
    luxury: `${b} မှ သင့်အတွက် သီးသန့် ကမ်းလှမ်းချက် — ဆက်သွယ်စုံစမ်းရန် ကြိုဆိုပါတယ်။${phone ? ` ${phone}` : ''}`,
    casual: `ကြိုက်ရင် ${b} ကို ပြောလိုက်ရုံပါပဲ — ကျွန်တော်တို့ ကူညီဖို့ အသင့်ပါ!`,
  }[tone] || `${b} သို့ ဆက်သွယ်ပါ။`;
  return c;
}

// ကြာချိန် → (အစပိုင်း ကဏ္ဍအရေအတွက် · အဆုံးသတ်) — script beat များ ဖြန့်ရန်
export function buildBeats(d) {
  const dur = Number(d.duration) || 30;
  const topic = String(d.topic || '').trim() || 'ဒီအခွင့်အရေး';
  const tone = TONE_META[d.tone] ? d.tone : 'professional';
  const brand = String(d.brand || '').trim() || 'UMTK Real Estate';
  const hook = buildHook(topic, tone);
  // beat တစ်ခုစီ၏ အချိန်အပိုင်းအခြား (s)
  const mk = (a, b) => ({
    t: `${a}-${b}s`,
    visual: '', audio: '', // အောက်တွင် ဖြည့်မည်
  });
  const n = 5; // beat ၅ ပိုင်း: hook → ပြသ → အကျိုးကျေးဇူး → ယုံကြည်မှု → CTA
  const seg = Math.round(dur / n);
  const shots = [];
  for (let i = 0; i < n; i++) shots.push(mk(i * seg, Math.min((i + 1) * seg, dur)));
  const parts = [
    { v: 'အနီးကပ် — စိတ်ဝင်စားဖွယ် အခိုက်အတန့် / ထုတ်ကုန်ကို ပထမဆုံး မြင်ကွင်း', a: hook },
    { v: 'ကျယ်ပြန့်သော ရိုက်ချက် — နေရာ/အသေးစိတ် ပတ်ဝန်းကျင်ကို ပြ', a: `${topic} ရဲ့ ထူးခြားချက်တွေကို အနီးကပ် ကြည့်လိုက်ပါ — အခုမှ ဒီလို အခွင့်အရေးမျိုး ရှားပါတယ်။` },
    { v: 'သုံးစွဲသူ မြင်ကွင်း / အားသာချက် ဖော်ပြ', a: 'အကျိုးအမြတ် တစ်ခုချင်းစီက ခင်ဗျားရဲ့ ဘဝကို ပိုကောင်းအောင် ပြောင်းလဲပေးနိုင်ပါတယ် — ဒါက ရင်းနှီးမြှုပ်နှံမှု အကောင်းဆုံး နေရာပါ။' },
    { v: 'ယုံကြည်မှု — ဖောက်သည် ထောက်ခံချက် / နာမည် ပြသချက်', a: `${brand} ရဲ့ အတွေ့အကြုံရင့် အဖွဲ့သားတွေက ခြေလှမ်းတိုင်းမှာ အတူ ရှိပါတယ် — စိတ်ချယုံကြည်စွာ ဆက်သွယ်လို့ရပါတယ်။` },
    { v: 'CTA — ဖုန်း/အမှတ်တံဆိပ် ပြသချက်', a: buildCta(tone, brand, d.phone) },
  ];
  return shots.map((s, i) => ({ ...s, visual: parts[i].v, audio: parts[i].a }));
}

export function buildStudioTemplates(d) {
  const type = String(d.script_type || 'facebook');
  const t = String(d.topic || '').trim() || 'အိမ်ခြံမြေ ရင်းနှီးမြှုပ်နှံမှု';
  const tone = TONE_META[d.tone] ? d.tone : 'professional';
  const brand = String(d.brand || '').trim() || 'UMTK Real Estate';
  const purpose = d.purpose === 'rent' ? 'rent' : d.purpose === 'sale' ? 'sale' : '';
  // topic ထဲ purpose (ရောင်းရန်/ငှားရန်) ပါနေလျှင် ခေါင်းစဉ် နှစ်ခါမထပ်စေရန် ဖယ်သည်
  const bare = t.replace(/\s*(ရောင်းရန်|ငှားရန်)\s*$/g, '').trim();
  const title = topicTitle(bare || t, purpose);
  const hook = buildHook(t, tone);
  const cta = buildCta(tone, brand, d.phone);
  // Myanmar စာလုံး (ဗျည်း/သရ/သင်္ကေတ) — 1040-1049 မှာ ဂဏန်းများသာ ဖြစ်၍ ဖယ်သည်
  const hasLetter = (w) => /[\u1000-\u103F\u1050-\u109Fa-zA-Z]/.test(w);
  const cleanTag = (w) => '#' + w.replace(/[^\u1000-\u109F0-9a-zA-Z]/g, '');
  const topicTags = String(t).split(/[\s၊။,]+/).slice(0, 3).map((w) => w.trim())
    .filter((w) => hasLetter(w)) // ဂဏန်းသက်သက် (ဥပမာ ၂၄၆၀) မပါ — စာလုံးပါမှသာ tag
    .map(cleanTag);
  const hashes = ['#အိမ်ခြံမြေ', '#ရင်းနှီးမြှုပ်နှံမှု', purpose === 'rent' ? '#ငှားရန်' : purpose === 'sale' ? '#ရောင်းရန်' : '#အခွင့်အရေး', ...topicTags].filter(Boolean);
  const hashtags = [...new Set(hashes)].join(' ');
  const contact = d.phone ? `\n📞 ${d.phone}` : '';

  // --- ပုံစံ ၁: Social (Facebook / TikTok) ---
  if (SOCIAL_TYPES.has(type)) {
    // hook က သီးခြားလိုင်း — narration ထဲ မထည့် (UI က hook ကို ခေါင်းစီးအနေဖြင့် ပြသည်)
    const why = '✅ ပွင့်လင်းမြင်သာသော ဈေးနှုန်း · ယုံကြည်စိတ်ချရသော ဝန်ဆောင်မှု · နေရာကောင်းများကို ဦးစားပေး ရွေးချယ်ပေးပါသည်။';
    const intro = `✨ ${t} — အခုပဲ ဒီအခွင့်အရေးကို လက်လွတ်မခံပါနဲ့။`;
    if (type === 'tiktok') {
      // TikTok caption — အတိုချုံး (hook ကို UI က သီးခြားပြ၍ ထပ်မထည့်) · CTA (DM/comment)
      const caption = `${intro}\n\n${why}\n\n📩 အသေးစိတ်သိချင်ရင် DM / Comment ထားခဲ့ပါ — ${brand}${contact}`;
      return { title, hook, narration: caption, hashtags, shots: [], cta: caption.slice(caption.lastIndexOf('📩')) };
    }
    const narration = `${intro}\n${why}\n\n${cta + contact}`;
    return { title, hook, narration, hashtags, shots: [], cta: cta + contact };
  }

  // --- ပုံစံ ၂: Storyboard (YouTube / Radio / Company / Real Estate) ---
  const shots = buildBeats({ ...d, tone });
  // narration — ပုံပြင်ပုံစံ (hook + beats + cta)
  const narration = shots.map((s) => `🎬 [${s.t}] ${s.audio}`).join('\n');
  return { title, hook, narration, hashtags, shots, cta };
}



// ============================================================
//  5) စနစ်ကျန်းမာရေး — GET /api/ai/health
//     DB / uploads / backup / disk / memory — 0-100 ရမှတ်
// ============================================================


// ============================================================
//  5b) ဒေတာ ခိုင်မာမှု စစ်ဆေးချက် (Data Integrity Audit) — GET /api/ai/integrity
//      Video ထဲက "Database integrity audit + self-healing" ပုံစံ — ဒေတာ အရည်အသွေး ချွတ်ယွင်းချက်များ ရှာပြသည်
//      (FK cascade ကြောင့် orphan ကိုးကားချက် မရှိ — ဒါကြောင့် cover မရှိ/နှစ်ထပ်၊ ဖိုင်ပျောက်၊ ဈေးမမှန် စသည် စစ်သည်)
// ============================================================


//  ဒေတာ Self-Healing — POST /api/ai/integrity/repair
//  ဘေးကင်းသော အလိုအလျောက် ပြုပြင်ချက်များသာ (ဒေတာ ဖျက်မှု မပြုလုပ်ပါ —
//  orphan မီဒီယာ (ပိုင်ရှင်မရှိ) နှင့် ဖိုင်ပျောက်နေသော စာရင်းကလွဲ၍)
//
// 🔐 H-5 — **ဆူပါ အက်ဒမင် သီးသန့်** (ယခင် `reports.view` = ဖတ်ခွင့် ဖြင့်သာ ကာထားခဲ့သည် —
//    ဤ endpoint က UPDATE + DELETE (write op) လုပ်သဖြင့် ဖတ်ခွင့်ထက် ပိုလွတ်ဟု
//    ခွင့်ပြုချက် မမျှခဲ့ပါ: `properties.edit` ဖြင့် ပုံမှန် media delete လုပ်နိုင်သော်လည်း
//    ဤ endpoint က DB-wide (property အားလုံး) ဖျက်/ပြင်နိုင်သည်။ superadmin သီးသန့် +
//    audit log ထည့်သည် — ဘယ်သူ ပြင်ခဲ့သည်ကို ခြေရာခံနိုင်ရန်)။


// စစ်ဆေးချက် တစ်ခုချင်းစီ၏ ပြဿနာရှိသော စာရင်းအသေးစိတ် — GET /api/ai/integrity/:key
// (Panel ထဲက item ကို နှိပ်လျှင် — နာမည်/ကုဒ်/ဈေး စာရင်း + အသေးစိတ်စာမျက်နှာ သွားရန် id)


// ============================================================
//  6) ဈေးကွက် ခွဲခြမ်းစိတ်ဖြာ — GET /api/ai/market?region=
//     မြို့နယ်အလိုက် supply / demand / median ဈေး
// ============================================================


export default router;

// shared ကို မှီသည့် module များ အတွက် import များ ပြန် export
export { Router, UPLOAD_DIR, bestNameMatch, cloudConfig, fs, geminiEnabled, geminiText, getSetting, hasCloudDestination, logActivity, os, parseAiQuery, path, q1, query, rateLimit, requireAuth, requirePerm, requireSuperAdmin, sendServerError };
