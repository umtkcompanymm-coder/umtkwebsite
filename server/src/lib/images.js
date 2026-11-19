import sharp from 'sharp';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { PDFDocument, rgb, degrees, PDFName, PDFDict } from 'pdf-lib';
import crypto from 'crypto';
import { query } from '../db.js';
import { UPLOAD_DIR } from '../middleware/upload.js';
import { runTask, cpuPoolEnabled } from './cpuPool.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Built-in UMTK logo — Admin က logo မတင်ရသေးလျှင် ဒါကို fallback အဖြစ် သုံးသည်
const DEFAULT_LOGO_PATH = path.resolve(__dirname, '../../../client/public/icons/umtk-logo.svg');

// ============================================================
//  Property ဓာတ်ပုံ WebP thumbnail — card/grid/lightbox-thumb များအတွက်
//  (မူရင်းပုံ အရွယ်ပြည့် မဆွဲဘဲ bandwidth/load သက်သာစေရန်)
// ============================================================
export const THUMB_MAX_WIDTH = 800;   // card/grid အတွက် 800px ထက် မလို
export const THUMB_WEBP_QUALITY = 75;

/**
 * ဓာတ်ပုံ (path သို့မဟုတ် Buffer) မှ WebP thumbnail ထုတ်၍ disk တွင်
 * `uploads/photo/thumb-<filename>.webp` အဖြစ် သိမ်းသည်။
 * Thumbnail URL: `/uploads/photo/t/<filename>` (server က thumb ရှိလျှင် ကျွေး၊
 * မရှိလျှင် မူရင်းသို့ fallback — client က `thumbUrl()` ဖြင့် ဆောက်သည်)
 * @param {string|Buffer} input — sharp ဖတ်နိုင်သော ဖိုင်လမ်းကြောင်း သို့မဟုတ် buffer
 * @param {string} filename — multer ပေးသော မူရင်းဖိုင်နာမည် (thumb နာမည် ဆောက်ရန်)
 * @returns {Promise<string|null>} — thumbnail URL သို့မဟုတ် null (မအောင်လျှင် — မူရင်းပုံ ဆက်သုံးရန်)
 */
export async function makePhotoThumbDirect(input, filename) {
  try {
    const thumbName = `thumb-${filename}.webp`;
    const thumbPath = path.join(UPLOAD_DIR, 'photo', thumbName);
    if (fs.existsSync(thumbPath)) return `/uploads/photo/t/${filename}`; // ရှိပြီးသား (idempotent)
    await sharp(input, { failOn: 'none' })
      .rotate() // EXIF orientation ကို မှန်စေရန်
      .resize({ width: THUMB_MAX_WIDTH, withoutEnlargement: true })
      .webp({ quality: THUMB_WEBP_QUALITY })
      .toFile(thumbPath);
    return `/uploads/photo/t/${filename}`;
  } catch (e) {
    console.error('[thumb] generation failed:', filename, e.message);
    return null; // graceful — client က မူရင်းပုံကို ဆက်သုံးမည်
  }
}

/**
 * WebP thumbnail ထုတ်သည် — sharp ၏ decode/resize/encode ကို **worker thread** သို့ ပို့သည်
 * (upload အပြီး route က မစောင့်ဘဲ ဆက်လုပ်နိုင်ရန် · main loop မ ရပ်)။
 * worker မ ရနိုင်လျှင် inline — @see makePhotoThumbDirect
 */
/**
 * worker သို့ ပို့၍ မ ရနိုင်လျှင် inline သို့ ဆင်းသည် (image လုပ်ငန်း ၂ ခုလုံး ဤတစ်နေရာတည်း)။
 * pool ပိတ်ထားလျှင် (CPU_POOL=0 / dev) inline တိုက်ရိုက်။
 */
async function dispatchImageTask(type, payload, inline, label) {
  if (!cpuPoolEnabled()) return inline();
  try {
    return await runTask(type, payload);
  } catch (e) {
    console.error(`${label} worker failed → inline:`, e.message);
    return inline();
  }
}

export async function makePhotoThumb(input, filename) {
  return dispatchImageTask('image.thumb', { input, filename },
    () => makePhotoThumbDirect(input, filename), '[thumb]');
}

// Logo upload optimization — resize if larger, always convert to WebP.
// WebP ဖြင့် သိမ်းသော် ဖိုင်အရွယ်အစား များစွာ လျော့ကျပြီး
// upload/save/ပုံပြသမှု အားလုံး မြန်ဆန်သည်။
export const LOGO_MAX_DIM = 512; // logo များအတွက် 512px ထက် မလိုအပ်
export const LOGO_WEBP_QUALITY = 85;

/**
 * ပုံ buffer ကို WebP (အရွယ်ကြီးလျှင် ချုံ့ပြီး) သို့ ပြောင်းပေးသည်။
 * @param {Buffer} buffer — တင်ထားသော ဖိုင်
 * @returns {Promise<{buffer: Buffer, ext: '.webp'}|null>} — မအောင်လျှင် null (မူရင်းဖိုင် သိမ်းရန်)
 */
export async function optimizeLogo(buffer) {
  try {
    const meta = await sharp(buffer).metadata();
    if (!meta.width || !meta.height) return null;
    const out = await sharp(buffer)
      .resize({
        width: Math.min(meta.width, LOGO_MAX_DIM),
        height: Math.min(meta.height, LOGO_MAX_DIM),
        fit: 'inside',
        withoutEnlargement: true,
      })
      .webp({ quality: LOGO_WEBP_QUALITY })
      .toBuffer();
    return { buffer: out, ext: '.webp' };
  } catch {
    return null; // ပုံမဟုတ်သော ဖိုင် / sharp မအောင်လျှင် — မူရင်းအတိုင်း သိမ်းမည်
  }
}

// disk မှာ ဖိုင်မရှိတော့ပါက — DB ထဲက base64 (logo_data) မှ ပြန်ဆောက်သည်
// (`logo` URL နှင့် ဖိုင်နာမည် ကိုက်ညီမှသာ — အခြား logo အဟောင်းကို မှား မယူစေရ)
async function readLogoFromDb(filename) {
  try {
    const rows = (await query(`SELECT key, value FROM settings WHERE key = ANY($1::text[])`, [['logo', 'logo_data']])).rows;
    const kv = {};
    for (const r of rows) kv[r.key] = r.value;
    if (!kv.logo_data || !kv.logo || !kv.logo.endsWith('/' + filename)) return null;
    const buf = Buffer.from(kv.logo_data, 'base64');
    if (!buf.length) return null;
    // best-effort — disk သို့ ပြန်ရေးသည် (နောက်တစ်ကြိမ် မြန်ရန်)
    try {
      fs.mkdirSync(path.join(UPLOAD_DIR, 'brand'), { recursive: true });
      fs.writeFileSync(path.join(UPLOAD_DIR, 'brand', filename), buf);
    } catch {}
    return buf;
  } catch {
    return null;
  }
}

// DB ထဲက နောက်ဆုံး တင်ထားသည့် logo (logo_data base64) — URL ဖြင့် ဖြေ၍မရလျှင် အသုံးပြုသည်။
// DB ချိတ်မရ/တန်ဖိုးမရှိလျှင် null (caller က fallback ဆက်သွားနိုင်ရန် — throw မလုပ်ပါ)
async function logoDataFromDb() {
  try {
    const row = await query(`SELECT value FROM settings WHERE key = 'logo_data'`);
    const b64 = row?.rows?.[0]?.value;
    if (!b64) return null;
    const buf = Buffer.from(b64, 'base64');
    return buf.length ? buf : null;
  } catch {
    return null;
  }
}

// ============================================================
//  Photo watermark — ဓာတ်ပုံတင်လိုက်လျှင် အပေါ်ညာဘက်ထောင့်တွင်
//  Company Logo (iMyanmarHouse ပုံစံ) ပါသွားအောင် ထည့်ပေးသည်
// ============================================================

/**
 * Brand logo ၏ image buffer ကို ပြန်ပေးသည် — DB base64 (logo_data) မှ အရင်၊
 * disk (uploads/brand/…) မှ နောက်မှ။
 * @returns {Promise<Buffer|null>}
 */
export async function getLogoBuffer() {
  try {
    const rows = (await query(`SELECT key, value FROM settings WHERE key = ANY($1::text[])`, [['logo', 'logo_data']])).rows;
    const kv = {};
    for (const r of rows) kv[r.key] = r.value;
    if (kv.logo_data) {
      const buf = Buffer.from(kv.logo_data, 'base64');
      if (buf.length) return buf;
    }
    const m = /^\/uploads\/brand\/([^/]+)$/.exec(kv.logo || '');
    if (m) {
      const p = path.join(UPLOAD_DIR, 'brand', m[1]);
      if (fs.existsSync(p)) return fs.readFileSync(p);
    }
    // built-in client icon — logo က /icons/… (ဥပမာ /icons/umtk-logo.png) ဖြစ်လျှင် client/public မှ ဖတ်
    // (admin brand upload မဟုတ်သော built-in logo — display နှင့် download တသမတ်တည်း ဖြစ်ရန်)
    const ic = /^\/icons\/([^/]+)$/.exec(kv.logo || '');
    if (ic) {
      const p = path.resolve(__dirname, '../../../client/public/icons', ic[1]);
      if (fs.existsSync(p)) return fs.readFileSync(p);
    }
    // Fallback — Admin က logo မတင်ရသေးလျှင် built-in UMTK logo (SVG → PNG) ကို သုံးသည်
    // (photo watermark + PDF watermark နှစ်ခုလုံး အတွက် — logo မပါဘဲ watermark မဖြစ်မနေ ကာကွယ်ရန်)
    if (fs.existsSync(DEFAULT_LOGO_PATH)) {
      try {
        // density 600 — PDF watermark မှာ 200pt အထိ ချဲ့သည့်အခါ မှုန်မသွားရန် မြင့်မားသော resolution
        return await sharp(fs.readFileSync(DEFAULT_LOGO_PATH), { density: 600 }).png().toBuffer();
      } catch {
        return null;
      }
    }
    return null;
  } catch {
    return null;
  }
}

// Watermark ပုံစံ — photo အကျယ်၏ 16% အရွယ် logo · ထောင့်မှ 2.5% padding · opacity 1 (default)
// opacity ကို Admin slider (photo_watermark_opacity) ဖြင့် ချိန်နိုင်သည် — download route က
// buildPhotoWatermarkComposite(…, { opacity }) ဖြင့် ပို့သည် · backfill/applyPhotoWatermark (opts မပါ)
// ဆိုလျှင် ဤ default (1 = နဂို အပြည့်အဆီး) အတိုင်း ဖြစ်နေသည်။
// ⚠️ sharp ၏ composite() opacity option က ဤ build တွင် အလုပ်မလုပ်ပါ (opaque overlay တွင် no-op) —
// ထို့ကြောင့် opacity ကို overlay ၏ alpha ထဲ ကိုယ်တိုင် ရိုက်၍ ပေါင်းသည် (buildPhotoWatermarkComposite အောက်တွင်)
const WM_WIDTH_RATIO = 0.16;
const WM_PADDING_RATIO = 0.025;
const WM_OPACITY = 1;

// အောက်ခြေ ဆက်သွယ်ရန် strip — ကုမ္ပဏီအမည် + ဖုန်း + email (iMyanmarHouse ပုံစံ)
const STRIP_H_RATIO = 0.09;    // photo အကျယ်၏ % (အကျယ်နှင့် အချိုးကျ)
const STRIP_MIN_H = 52;
const STRIP_MAX_H = 92;
const STRIP_ACCENT = '#10b0f0'; // ထိပ်မျဉ်း — company logo အပြာ (logo မှာ dominant အရောင်) နှင့် လိုက်သည်

// ⚙️ Strip ကို Admin "PDF Watermark" slider များနှင့် တွဲချိန်သည် — photo download မှာ
//    စာလုံးအရွယ်နှင့် နောက်ခံထူမှုကို settings အသစ်မထည့်ဘဲ pdf watermark slider များက ထိန်းသည်:
//    · pdf_watermark_font (36–90pt, default 56) → strip စာလုံးအရွယ် အချိုးကျ (56 = 1.0× လက်ရှိပုံစံ)
//    · pdf_watermark_opacity (5–30%, default 14) → strip နောက်ခံ band alpha (14% = 0.72 လက်ရှိပုံစံ)
const STRIP_FONT_BASE = 56;     // font slider ရင်းမြစ် — ဤအချိန်တွင် 1.0×
const STRIP_ALPHA_BASE = 0.72;  // band alpha @ default opacity (14%)
const STRIP_ALPHA_STEP = 0.014; // opacity % တစ်ခုစီအတွက် alpha ပြောင်းလဲမှု
const STRIP_ALPHA_MIN = 0.55;   // ဖျော့ဆုံး — စာသား မဖတ်ရအောင် မဖျော့
const STRIP_ALPHA_MAX = 0.88;   // နက်ဆုံး — ပုံလုံးမည်းမသွားရန်

export async function getContactInfo() {
  try {
    const rows = (await query(`SELECT key, value FROM settings WHERE key = ANY($1::text[])`,
      [['company_name', 'phone', 'phone2', 'email', 'website', 'site_url', 'address']])).rows;
    const kv = {};
    for (const r of rows) kv[r.key] = r.value;
    return {
      company: String(kv.company_name || '').trim(),
      phones: [kv.phone, kv.phone2].filter(Boolean).map((v) => String(v).trim()),
      email: String(kv.email || '').trim(),
      website: String(kv.website || kv.site_url || '').trim().replace(/^https?:\/\//i, '').replace(/\/$/, ''),
      address: String(kv.address || '').trim(),
    };
  } catch {
    return { company: '', phones: [], email: '', website: '', address: '' };
  }
}

// Pyidaungsu (မြန်မာ) font — SVG strip တွင် မြန်မာစာ ပုံမှန် မြင်ရန်။
// System မှာ Myanmar font မရှိသည့် hosting (Render/cloud စသည်) တွင်လည်း အလုပ်လုပ်ရန်
// font ကို SVG ထဲ @font-face (base64 data URI) အဖြစ် ထည့်သည် (pdf-html.js နှင့် တူညီသော font)
const STRIP_FONT_PATH = path.resolve(__dirname, '../../assets/fonts/Pyidaungsu-2.5.3_Regular.ttf');
let stripFontDataUri = null;
function stripFontUri() {
  if (stripFontDataUri === null) {
    try {
      stripFontDataUri = `data:font/ttf;base64,${fs.readFileSync(STRIP_FONT_PATH).toString('base64')}`;
    } catch {
      stripFontDataUri = '';
    }
  }
  return stripFontDataUri;
}

// Character အလိုက် အကြမ်းဖျင်း width factor — SVG မှာ text measure မရသောကြောင့်
// line wrap ဆုံးဖြတ်ရန် ဤ estimate ဖြင့် တွက်သည် (latin ~0.58em · မြန်မာ ~0.95em)
function charWFactor(ch) {
  const c = ch.codePointAt(0);
  if (c === 0x20) return 0.33;
  if (c >= 0x1000 && c <= 0x109F) return 0.95;            // Myanmar
  if (c >= 0xA9E0 && c <= 0xA9FF) return 0.9;             // Myanmar Extended-B
  if (c >= 0xAA60 && c <= 0xAA7F) return 0.9;             // Myanmar Extended-A
  if (c >= 0x4E00 && c <= 0x9FFF) return 1.0;             // CJK
  if (c >= 0x3000 && c <= 0x30FF) return 0.95;            // JP/KR punct & kana
  if (c >= 0x0E00 && c <= 0x0E7F) return 0.85;            // Thai
  return 0.58;
}
function textW(s, fs) {
  let w = 0;
  for (const ch of String(s)) w += charWFactor(ch);
  return w * fs;
}

// ကြောင်းတစ်ကြောင်းကို ပုံအကျယ် (maxW) အတွင်း ဝင်အောင် wrap — space / '/' / '|' / '&' တို့တွင်
// ချိုးနိုင်ပြီး ရှည်လွန်းသော စာလုံးဆွဲ (URL စသည်) ကို စာလုံးအဆင့် ခွဲသည် — ဘေးထွက် ဖြတ်ခံရခြင်း မရှိအောင်
function wrapText(s, fs, maxW) {
  const lines = [];
  const raw = String(s).trim();
  if (!raw) return lines;
  const tokens = raw.split(/(\s+|(?<=[\/|&])(?=[^\/|&\s])|(?<=[^\/|&\s])(?=[\/|&]))/).filter(Boolean);
  let cur = '';
  const flush = (hard) => {
    if (cur.trim()) lines.push(cur.trim());
    cur = '';
    if (hard) lines.push(''); // မလို — noop
  };
  for (const tk of tokens) {
    if (/^\s+$/.test(tk)) { // space — wrap point သာ
      if (cur) { if (textW(cur + ' ', fs) <= maxW) cur += ' '; else { lines.push(cur.trim()); cur = ''; } }
      continue;
    }
    // long token (URL/နံပါတ်) — စာလုံးအဆင့် ခွဲ
    if (textW(tk, fs) > maxW) {
      flush();
      let piece = '';
      for (const ch of tk) {
        if (textW(piece + ch, fs) <= maxW) piece += ch;
        else { if (piece.trim()) lines.push(piece.trim()); piece = ch; }
      }
      if (piece.trim()) cur = piece.trim();
      continue;
    }
    const cand = cur ? cur + tk : tk;
    if (textW(cand, fs) <= maxW) cur = cand;
    else { if (cur.trim()) lines.push(cur.trim()); cur = tk; }
  }
  if (cur.trim()) lines.push(cur.trim());
  return lines;
}

// အောက်ခြေ strip SVG — dark band + အဖြူစာသား + ထိပ်မှာ brand accent မျဉ်း။
// မြန်မာစာ ပုံမှန် မြင်ရန် Pyidaungsu ကို @font-face ထည့်ပြီး — ကြောင်းတိုင်းကို wrap ၍
// strip အမြင့်ကို စာသားနှင့် အလိုက်သင့် ချဲ့သည် (စာပြတ်/အောက်ကျော် မရှိစေရန်)
export function buildContactStripSvg(W, info, opts = {}) {
  // ⚠️ မှတ်ချက် — ဤ SVG ကို sharp/librsvg ဖြင့် render သည် — librsvg က @font-face data-URI ကို မ support လို့
  // မြန်မာစာကို system font (မရှိလျှင် tofu/ကွက်လပ်) ဖြင့် ရေးသည်။ ထို့ကြောင့် — strip ထဲမှာ မြန်မာစာ
  // ပါလျှင် buildStripPngWithChrome() (ပေါ်မှာ — headless Chrome ဖြင့် render) ကို အသုံးပြုရမည်။
  // ဤ function ကို မပြင်ဘဲ ထားသည် — Chrome မရှိသော ပတ်ဝန်းကျင် fallback + latin-only strip အတွက်။
  const esc = (s) => String(s).replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]));
  const fontUri = stripFontUri();
  const fontFace = fontUri
    ? `<style>@font-face{font-family:'PyidaungsuStrip';src:url('${fontUri}') format('truetype');font-weight:normal;font-style:normal;}</style>`
    : '';
  const FONT = fontUri ? 'PyidaungsuStrip, "Noto Sans Myanmar", "Padauk", sans-serif' : '"Noto Sans Myanmar", "Padauk", "Segoe UI", Arial, sans-serif';
  const maxH = Number(opts.height) > 0 ? Number(opts.height) : 4000;
  // Admin PDF watermark slider များနှင့် တွဲ — opts.font (pt) · opts.opacity (0–1)
  // (မထည့်လျှင် / slider default များတွင် မူလပုံစံ အတိအကျ)
  const fontPt = Number(opts.font) > 0 ? Number(opts.font) : STRIP_FONT_BASE;
  const opacityPct = Number(opts.opacity) >= 0 ? Number(opts.opacity) * 100 : 14;
  const fontFactor = Math.min(2, Math.max(0.5, fontPt / STRIP_FONT_BASE));
  const bandAlpha = Math.min(STRIP_ALPHA_MAX, Math.max(STRIP_ALPHA_MIN,
    STRIP_ALPHA_BASE + (opacityPct - 14) * STRIP_ALPHA_STEP));
  const padX = Math.max(12, Math.round(W * 0.035));
  const maxW = W - padX * 2;

  const company = (info.company || '').trim();
  const phones = info.phones.length ? info.phones.join(' / ') : '';
  const rest = [info.email, info.website ? String(info.website).replace(/^www\./i, '') : ''].filter(Boolean).join('  |  ');
  const addr = String(info.address || '').trim();
  const srcLines = [phones, rest, addr].filter(Boolean);

  // Base အမြင့်/စာလုံးအရွယ် — ပုံအကျယ်နှင့် အချိုးကျ · font slider မြင့်လေ စာလုံးကြီးလေ
  let stripH = Math.max(STRIP_MIN_H, Math.min(STRIP_MAX_H, Math.round(W * STRIP_H_RATIO)));
  let fs1 = Math.max(11, Math.min(36, Math.round(Math.min(24, Math.max(14, Math.round(stripH * 0.3))) * fontFactor)));
  let fs2 = Math.max(10, Math.min(27, Math.round(Math.min(18, Math.max(11, Math.round(stripH * 0.22))) * fontFactor)));
  const padV = Math.max(8, Math.round(stripH * 0.14));

  // rows တည်ဆောက် + လိုအပ်သော အမြင့် တွက်
  const buildRows = (f1, f2) => {
    const rows = [];
    if (company) for (const ln of wrapText(company, f1, maxW)) rows.push({ t: ln, fs: f1, bold: true });
    for (const line of srcLines) for (const ln of wrapText(line, f2, maxW)) rows.push({ t: ln, fs: f2 });
    return rows;
  };
  const contentH = (rows) => rows.reduce((acc, r) => acc + Math.round(r.fs * 1.42), 0) + (rows.length ? (rows.length - 1) * 3 : 0);
  const totalH = (rows) => padV * 2 + contentH(rows);

  let rows = buildRows(fs1, fs2);
  const softCap = Math.max(STRIP_MIN_H, Math.min(240, Math.round(maxH * 0.55)));
  let need = totalH(rows);
  if (need > softCap && rows.length > 1) {
    // မဆန့်လျှင် ဖောင့် ချုံ့ပြီး နောက်ဆုံးကြောင်း (လိပ်စာ) မှ ဖြတ်ချေ — စာသား ဘယ်တော့မှ strip ပြင်ပ မကျော်
    const scale = Math.min(1, softCap / need);
    fs1 = Math.max(11, Math.round(fs1 * scale));
    fs2 = Math.max(9.5, Math.round(fs2 * scale));
    rows = buildRows(fs1, fs2);
    need = totalH(rows);
    while (need > softCap && rows.length > 1) {
      rows.pop();
      need = totalH(rows);
    }
  }
  stripH = Math.max(STRIP_MIN_H, need);

  // y — strip အတွင်း အကွက် သေချာကျန်ရန် (baseline center) — text သည် svg အတွင်း သာ ရှိ
  const lineH = (fs) => Math.round(fs * 1.42);
  const texts = [];
  let cursor = Math.round((stripH - contentH(rows)) / 2) + Math.round(rows[0]?.fs * 0.82 || 0);
  for (const r of rows) {
    texts.push(`<text x="50%" y="${cursor}" text-anchor="middle" font-family='${FONT}' font-size="${r.fs}" font-weight="${r.bold ? 'bold' : 'normal'}" fill="${r.bold ? '#ffffff' : '#d1d5db'}">${esc(r.t)}</text>`);
    cursor += lineH(r.fs) + 3;
  }
  const svg = `<svg width="${W}" height="${stripH}" xmlns="http://www.w3.org/2000/svg">${fontFace}
  <rect width="100%" height="100%" fill="rgba(2,12,8,${bandAlpha.toFixed(3)})"/>
  <rect width="100%" height="3" fill="${STRIP_ACCENT}"/>
  ${texts.join('\n  ')}
</svg>`;
  return { svg, stripH };
}

/**
 * Photo meta + logo buffer မှ အပေါ်ညာဘက်ထောင့် logo watermark composite array ကို ဆောက်သည်။
 * ⚠️ Upload ချိန်တွင် ဖိုင်ထဲ မရိုက်တော့ပါ (Banner စသည်ဖြင့် cover-crop လုပ်ချိန် logo ဖြတ်မခံရအောင် —
 * မူရင်းပုံ သန့်သန့် သိမ်းသည်) — ဤ helper ကို download ချိန်တွင် ဖိုင်ထဲ ရိုက်သွင်းရန် သုံးသည်။
 * @param {object} meta — sharp(filePath).metadata() ရလဒ် { width, height }
 * @param {Buffer} logoBuf — brand logo buffer
 * @param {object} [opts] — { opacity: 0–1 } — Admin photo watermark slider (မပါလျှင် 1 = မူလ)
 * @returns {Promise<Array|null>} — sharp .composite() အတွက် array (logo မရလျှင် null)
 */
export async function buildPhotoWatermarkComposite(meta, logoBuf, opts = {}) {
  try {
    if (!meta?.width || !meta?.height || !logoBuf || !logoBuf.length) return null;
    const W = meta.width;
    // ထောင့် logo ၏ ထူမှု — Admin slider (photo_watermark_opacity 0–1) · မပေးလျှင်/မှားနေလျှင် မူလ 0.9
    const o = Number(opts.opacity);
    const opacity = Number.isFinite(o) && o >= 0 && o <= 1 ? o : WM_OPACITY;
    const logoW = Math.max(64, Math.round(W * WM_WIDTH_RATIO));
    const pad = Math.max(10, Math.round(W * WM_PADDING_RATIO));
    let resized = await sharp(logoBuf)
      .resize({ width: logoW, withoutEnlargement: true })
      .png({ quality: 90 })
      .toBuffer();
    let rMeta = await sharp(resized).metadata();
    let rw = rMeta.width || logoW;
    let rh = rMeta.height || Math.round(logoW / 2);
    // logo က ပုံထက် ကြီးနေရင် သေးအောင် resize (ဘယ်တော့မှ မထည့်ဘဲ မပြန်)
    if (rw > W * 0.5 || rh > meta.height * 0.3) {
      const maxW = Math.min(Math.round(W * 0.35), Math.round(meta.height * 0.25));
      const resized2 = await sharp(logoBuf).resize({ width: Math.max(48, maxW), withoutEnlargement: true }).png().toBuffer();
      const m2 = await sharp(resized2).metadata();
      resized = resized2; rw = m2.width || maxW; rh = m2.height || Math.round(maxW / 2);
    }
    // opacity ကို overlay alpha ထဲ တိုက်ရိုက် မြှောက်သည် (sharp composite opacity ကို မှီခိုလျှင်
    // no-op ဖြစ်၍ slider က မသက်ရောက်ပါ — alpha ဖြင့် ရိုက်ထည့်မှသာ 'over' blend တွင် ထူ/ဖျော့ ပေါ်သည်)
    if (opacity < 0.999) {
      const raw = await sharp(resized).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      const px = raw.data;
      for (let i = 3; i < px.length; i += 4) px[i] = Math.round(px[i] * opacity);
      resized = await sharp(px, { raw: { width: raw.info.width, height: raw.info.height, channels: 4 } }).png().toBuffer();
    }
    // top-right — ထောင့်မှ pad အကွာ
    return [{ input: resized, left: Math.max(0, W - rw - pad), top: pad }];
  } catch (e) {
    console.error('[watermark-composite] failed:', e.message);
    return null;
  }
}

/**
 * Composite overlay များကို base ပုံ၏ အတိုင်းအတာ အတွင်း အံဝင်စေရန် ချိန်သည်။
 * ⚠️ sharp ၏ `.composite()` က overlay ကို base ထက် ကြီးလျှင်
 * "Image to composite must have same dimensions or smaller" ဖြင့် ပျက်သည် —
 * ပုံအသေး (thumbnail/ပုံပျက်/၁×၁) များတွင် logo (အနိမ့်ဆုံး 64px) သို့မဟုတ် အောက်ခြေ strip
 * (အနိမ့်ဆုံး 52px) က base ထက် ကြီးနေတတ်သည်။ ဤနေရာတွင် overlay ကို အချိုးကျ ချုံ့ပြီး
 * left/top ကို base အတွင်း ချည့်သည် (ပုံအသေးတွင်လည်း watermark ပါသည့် ရလဒ် ရသည် — 500 မ ပေးတော့)။
 * @param {Array} composites — [{ input: Buffer, left, top }]
 * @param {object} meta — base ပုံ၏ sharp metadata { width, height }
 * @returns {Promise<Array>} — base အတွင်း အံဝင်သော composites
 */
export async function fitCompositesToBase(composites, meta) {
  const baseW = Math.round(Number(meta?.width) || 0);
  const baseH = Math.round(Number(meta?.height) || 0);
  if (!Array.isArray(composites) || !composites.length) return [];
  if (baseW < 1 || baseH < 1) return [];
  const out = [];
  for (const c of composites) {
    if (!c || !c.input) continue;
    try {
      const m = await sharp(c.input).metadata();
      let w = Math.round(m.width || 0);
      let h = Math.round(m.height || 0);
      if (w < 1 || h < 1) continue;
      let input = c.input;
      if (w > baseW || h > baseH) {
        const scale = Math.min(baseW / w, baseH / h);
        w = Math.max(1, Math.floor(w * scale));
        h = Math.max(1, Math.floor(h * scale));
        input = await sharp(c.input).resize({ width: w, height: h, fit: 'fill' }).png().toBuffer();
      }
      const left = Math.max(0, Math.min(Math.round(Number(c.left) || 0), baseW - w));
      const top = Math.max(0, Math.min(Math.round(Number(c.top) || 0), baseH - h));
      out.push({ input, left, top });
    } catch (e) {
      console.error('[watermark-composite] fit failed:', e.message);
    }
  }
  return out;
}

/**
 * ပုံပေါ် watermark ကို **ဘယ်အရွယ်မဆို** ဆုံးအောင် ပေါင်းပေးသည် (route အားလုံး ဤတစ်နေရာတည်း ဖြတ်သည်)။
 * ① overlay များကို base အတွင်း fit ② ပျက်လျှင် overlay ကို ထက်ဝက် ချုံ့၍ ထပ် (၄ ကြိမ်အထိ —
 * နောက်ဆုံး 1×1 အထိ ရောက်သည်) ⇒ `Image to composite must have same dimensions or smaller`
 * ကြောင့် 500 ဖြစ်ခြင်း ဖြစ်မနိုင်။
 * @param {string} filePath — မူရင်း ဓာတ်ပုံ
 * @param {Array} composites — [{ input: Buffer, left, top }] (fit မ လုပ်ရသေး)
 * @param {object} meta — base ပုံ၏ sharp metadata { width, height }
 * @returns {Promise<Buffer>} — watermark ပါ ရလဒ် (sharp ဖိုင်ဖော်မတ် အတိုင်း)
 */
export async function compositePhotoSafely(filePath, composites, meta) {
  const baseW = Math.max(1, Math.round(Number(meta?.width) || 1));
  const baseH = Math.max(1, Math.round(Number(meta?.height) || 1));
  let list = await fitCompositesToBase(composites, meta);
  if (!list.length) return sharp(filePath).toBuffer();
  let lastErr = null;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      return await sharp(filePath).composite(list).toBuffer();
    } catch (e) {
      lastErr = e;
      console.warn(`[watermark-composite] attempt ${attempt + 1} failed — shrinking overlays:`, e.message);
      const next = [];
      for (const c of list) {
        try {
          const m = await sharp(c.input).metadata();
          const w = Math.max(1, Math.floor((m.width || 1) / 2));
          const h = Math.max(1, Math.floor((m.height || 1) / 2));
          const input = await sharp(c.input).resize({ width: w, height: h, fit: 'fill' }).png().toBuffer();
          next.push({
            input,
            left: Math.max(0, Math.min(Math.round(Number(c.left) || 0), baseW - w)),
            top: Math.max(0, Math.min(Math.round(Number(c.top) || 0), baseH - h)),
          });
        } catch { /* မဖြစ်နိုင်သော overlay — ကျော် */ }
      }
      if (!next.length) break;
      list = next;
    }
  }
  throw lastErr || new Error('watermark composite failed');
}

/**
 * Photo download အတွက် composites အားလုံး (ထောင့် logo + အောက်ခြေ strip) ကို ဆောက်သည် —
 * download route (/api/public/download-photo) ရော Settings ရဲ့ နမူနာ ကြိုကြည့်ရှုမှု
 * (/api/public/photo-watermark-preview) ရော ဤ function တစ်ခုတည်းကို သုံး၍ ရလဒ် အတူတူ
 * ဖြစ်အောင် အာမခံသည် (Admin slider ပြောင်းတာနဲ့ preview က download အစစ်အတိုင်း ပြ)
 * @param {object} meta — sharp metadata { width, height }
 * @param {object} info — getContactInfo() ရလဒ် (strip စာသား)
 * @param {object} opts — { wmOn, wmOpacity (0–1), stripFont (pt), stripOpacity (0–1) }
 * @returns {Promise<Array>} — sharp .composite() အတွက် array (ထည့်စရာ မရှိလျှင် [])
 */
export async function buildPhotoDownloadComposites(meta, info, opts = {}) {
  const composites = [];
  const wmOn = opts.wmOn !== false;
  const hasContact = !!(info?.company || (info?.phones && info.phones.length) || info?.email || info?.website);
  if (wmOn) {
    const wmOp = Number(opts.wmOpacity);
    const opacity = Number.isFinite(wmOp) && wmOp >= 0 && wmOp <= 1 ? wmOp : 1;
    const logoBuf = await getLogoBuffer();
    const wm = await buildPhotoWatermarkComposite(meta, logoBuf, { opacity });
    if (wm && wm.length) composites.push(...wm);
  }
  if (hasContact) {
    const font = Number(opts.stripFont) > 0 ? Number(opts.stripFont) : 56;
    const so = Number(opts.stripOpacity);
    const sOpacity = Number.isFinite(so) && so >= 0 ? Math.min(1, Math.max(0, so)) : 0.14;
    const { svg, stripH } = buildContactStripSvg(meta.width, info, { height: meta.height, font, opacity: sOpacity });
    // မြန်မာစာ ပါလျှင် — sharp/librsvg က @font-face မ support သဖြင့် headless Chrome (PDF export နှင့် အတူ
    // ရှိပြီးသား browser) ဖြင့် render သည် — Chrome က web font အပြည့်အဝ လိုက်နာလို့ မြန်မာစာ ကွက်ကွက်မြင်
    const hasMyanmar = /[\u1000-\u109F]/.test(svg.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>[\s\S]*$/, ''));
    let strip;
    if (hasMyanmar) {
      strip = await renderSvgPngViaChrome(svg).catch((e) => { console.warn('[images] chrome strip render failed → sharp fallback:', e.message); return null; });
    }
    if (!strip) strip = await sharp(Buffer.from(svg)).png().toBuffer(); // fallback — latin-only / Chrome fail
    composites.push({ input: strip, left: 0, top: Math.max(0, meta.height - stripH) });
  }
  // ပုံအသေးတွင် overlay က base ထက် ကြီးနိုင်သဖြင့် ဤနေရာတစ်ခုတည်းတွင် အံဝင်အောင် ချိန်သည်
  // (download route + settings preview — နှစ်ခုလုံး ဤ function ကို ဖြတ်သည်)
  return fitCompositesToBase(composites, meta);
}

// SVG → PNG — headless Chrome ဖြင့် (မြန်မာ @font-face support အတွက်)
// pdf-html.js ၏ shared browser ကို ပြန်သုံးသဖြင့် memory ထပ်မစား — fail လျှင် null (sharp fallback)
async function renderSvgPngViaChrome(svg) {
  // ⚙️ Chrome က PDF worker thread ထဲတွင် ရှိသည် — renderHtmlPng က ထို thread သို့ ပို့သည်
  // (main loop မ ရပ်) · worker/pool မ ရနိုင်လျှင် null → sharp fallback
  const mod = await import('./pdf-html.js');
  if (!mod.renderHtmlPng) return null;
  return mod.renderHtmlPng(svg, 'svg');
}

/**
 * Photo ဖိုင်ထဲ အပေါ်ညာဘက်ထောင့်တွင် logo watermark ကို ထည့်၍ ဖိုင်ကို ပြန်ရေးသည်။
 * (မူရင်း format ကို ထိန်းထားသည် — jpg/webp/png အကုန်) — backfill script အတွက် ထားသည်၊
 * upload လမ်းကြောင်းမှ မသုံးတော့ပါ
 * @param {string} filePath — multer သိမ်းထားသော photo ဖိုင်လမ်းကြောင်း (in-place)
 * @param {Buffer} logoBuf — brand logo buffer
 * @returns {Promise<boolean>}
 */
export async function applyPhotoWatermark(filePath, logoBuf) {
  try {
    const meta = await sharp(filePath).metadata();
    if (!meta.width || !meta.height) return false;
    const fitted = await fitCompositesToBase(await buildPhotoWatermarkComposite(meta, logoBuf), meta);
    if (!fitted.length) return false;
    const composites = fitted;
    const tmp = filePath + '.wm';
    await sharp(filePath)
      .composite(composites)
      .toFile(tmp);
    fs.renameSync(tmp, filePath);
    return true;
  } catch (e) {
    console.error('[watermark] failed:', filePath, e.message);
    return false;
  }
}

// ============================================================
//  PDF Watermark — စာရွက်စာတမ်း PDF တိုင်းတွင် Company Logo + Name Watermark
//  ထည့်ပေးသည် ( forgery ကာကွယ်ရန်)
//  pdf-lib ဖြင့် existing PDF ထဲသို့ watermark layer ထည့်သည်
// ============================================================

// Watermark settings
const PDF_WM_OPACITY = 0.2;       // 20% opacity — ရှင်းရှင်း မြင်ရပြီး content အောက်မှာ ဆက်ဖတ်ရလွယ်
const PDF_WM_FONT_SIZE = 56;      // Company name font size
const PDF_WM_LOGO_MAX = 200;      // Logo max width/height in points
const PDF_WM_DIAGONAL_SPACE = 140; // Diagonal watermark spacing — ပိုသိပ်သည်

/**
 * PDF ဖိုင်တစ်ခုချင်းစီ၏ စာမျက်နှာတိုင်းတွင် Company Logo + Name Watermark ထည့်သည်။
 * Watermark ပုံစံ — diagonal pattern (ဖျက်ရခက်အောင်)
 * @param {string} filePath — multer သိမ်းထားသော PDF ဖိုင်လမ်းကြောင်း (in-place)
 * @param {Buffer|null} logoBuf — brand logo buffer (PNG/JPEG)
 * @param {string} companyName — ကုမ္ပဏီအမည်
 * @returns {Promise<boolean>}
 */
export async function applyPdfWatermarkDirect(filePath, logoBuf, companyName = '', opts = {}) {
  try {
    // watermark အား — Admin ဆက်တင်မှ ချိန်နိုင် (မထားလျှင် ပိုခိုင်မာသော default)
    const wmOpacity = Math.min(0.4, Math.max(0.05, opts.opacity || PDF_WM_OPACITY));
    const wmFont = opts.font || PDF_WM_FONT_SIZE;
    const wmSpacing = opts.spacing || PDF_WM_DIAGONAL_SPACE;
    const wmLogoMax = opts.logoMax || PDF_WM_LOGO_MAX;
    const pdfBytes = fs.readFileSync(filePath);
    const pdfDoc = await PDFDocument.load(pdfBytes, { ignoreEncryption: true });
    const pages = pdfDoc.getPages();
    if (!pages.length) return false;

    // Embed logo if available
    let logoImage = null;
    if (logoBuf && logoBuf.length) {
      try {
        // pdf-lib supports PNG and JPEG directly
        if (logoBuf[0] === 0xFF && logoBuf[1] === 0xD8) {
          logoImage = await pdfDoc.embedJpg(logoBuf);
        } else {
          // PNG or other — try PNG first, fallback to JPEG conversion
          try {
            logoImage = await pdfDoc.embedPng(logoBuf);
          } catch {
            // WebP/other format — convert to PNG first
            const pngBuf = await sharp(logoBuf).png().toBuffer();
            logoImage = await pdfDoc.embedPng(pngBuf);
          }
        }
      } catch {
        logoImage = null; // logo embed fail — text watermark သာ ထည့်မည်
      }
    }

    const textWatermark = companyName || '';

    for (const page of pages) {
      const { width, height } = page.getSize();

      // 1) Center logo watermark — large, semi-transparent
      if (logoImage) {
        const logoScale = Math.min(
          wmLogoMax / logoImage.width,
          wmLogoMax / logoImage.height,
          0.3 // page ရဲ့ 30% ထက် မကြီးစေရန်
        );
        const logoW = logoImage.width * logoScale;
        const logoH = logoImage.height * logoScale;
        page.drawImage(logoImage, {
          x: (width - logoW) / 2,
          y: (height - logoH) / 2,
          width: logoW,
          height: logoH,
          // logo ကို text ထက် အနည်းငယ် ပိုထင်ရှားစေရန် (မှုန်မသွားဘဲ အမှတ်တံဆိပ် မြင်ရသည်)
          opacity: Math.min(0.35, wmOpacity * 1.5),
        });
      }

      // 2) Diagonal text watermarks — company name repeated across page
      if (textWatermark) {
        const font = await pdfDoc.embedFont('Helvetica');

        // Diagonal pattern — 45 degree angle, repeated across page.
        // စာလုံးအကျယ် (text width) ကိုသိပြီး ကိုယ်ပိုင်ဝင်ရိုး (u=လမ်းကြောင်းအတိုင်း,
        // v=နောက်တစ်တန်းသို့ ထောင်လိုက်) အတိုင်း ခွာထားသည် — grid spacing ကသေးလွန်းလျှင်
        // 45° စာလုံးရှည်များ အချင်းချင်း ထပ်တက်သွားသည် (နှစ်ထပ် ပေါ်နေသော ပြဿနာ)
        const textW = font.widthOfTextAtSize(textWatermark, wmFont);
        const textH = wmFont * 1.2; // Helvetica ascender+descender ခန့်မှန်း
        const gap = wmSpacing;      // စာလုံးချင်း / တန်းချင်း အကွာ (Admin ချိန်နိုင်)
        const stepU = Math.max(1, textW + gap); // တစ်ကြောင်းတည်းပေါ်မှာ စာလုံးတွေ မထပ်ရန်
        const stepV = Math.max(1, textH + gap); // တန်းချင်း မထပ်ရန်
        const cos45 = Math.SQRT1_2;
        const sin45 = Math.SQRT1_2;
        for (let v = -height; v < height * 2; v += stepV) {
          for (let u = -width; u < width * 2; u += stepU) {
            page.drawText(textWatermark, {
              x: u * cos45 - v * sin45,
              y: u * sin45 + v * cos45,
              size: wmFont,
              font,
              color: rgb(0.5, 0.5, 0.5),
              opacity: wmOpacity,
              rotate: degrees(45),
            });
          }
        }
      }
    }

    // 3) Steganographic (invisible) watermark — PDF metadata + content stream
    //    AI tools ဖြင့် visible watermark ဖျက်သည့်အခါပါ မပျက်နိုင် —
    //    metadata ထဲတွင် company info + fingerprint ဝှက်ထားပြီး
    //    content stream ထဲတွင် invisible text (extractable by PDF tools) ထည့်ထားသည်
    try {
      // PDF Document Info metadata — company + timestamp + unique hash
      const fingerprint = crypto.createHash('sha256')
        .update(`${companyName}-${Date.now()}-${filePath}`)
        .digest('hex').slice(0, 16);
      pdfDoc.setTitle(`${companyName} Document`);
      pdfDoc.setAuthor(companyName || 'UMTK');
      pdfDoc.setSubject(`Fingerprint: ${fingerprint}`);
      pdfDoc.setProducer(`${companyName} Document System`);
      pdfDoc.setCreator(`${companyName}`);

      // Custom metadata — XMP-style hidden properties via raw PDF manipulation
      const infoDict = pdfDoc.context.lookup(pdfDoc.context.obj('Info'));
      if (infoDict && infoDict instanceof PDFDict) {
        pdfDoc.context.assign(pdfDoc.context.obj('Keywords'), pdfDoc.context.obj(`UMTK|${companyName}|${fingerprint}|${new Date().toISOString()}`));
        pdfDoc.context.assign(pdfDoc.context.obj('Company'), pdfDoc.context.obj(companyName || 'UMTK'));
      }

      // Invisible text in content stream — near-zero opacity
      // PDF tools (search, copy, extract) can read this but human eye cannot see it
      // AI removal tools will also miss it since it blends into the content stream
      for (const page of pages) {
        const { width, height } = page.getSize();
        const invisFont = await pdfDoc.embedFont('Helvetica');
        const stampText = `${companyName || 'UMTK'}|${fingerprint}`;

        // Draw invisible text at multiple positions across each page
        // Opacity 0.003 — invisible to eye but in PDF content stream
        const positions = [
          { x: 0.5, y: 0.5 },   // bottom-left
          { x: width * 0.5, y: 0.5 }, // bottom-center
          { x: width - 2, y: 0.5 },    // bottom-right
          { x: 0.5, y: height * 0.5 }, // mid-left
          { x: width * 0.5, y: height * 0.5 }, // center
          { x: width - 2, y: height * 0.5 },    // mid-right
          { x: 0.5, y: height - 2 },   // top-left
          { x: width * 0.5, y: height - 2 }, // top-center
          { x: width - 2, y: height - 2 },    // top-right
        ];
        for (const pos of positions) {
          page.drawText(stampText, {
            x: pos.x,
            y: pos.y,
            size: 1,           // 1pt font — micro text, invisible
            font: invisFont,
            color: rgb(1, 1, 1), // white on white
            opacity: 0.003,       // near-zero opacity
          });
        }
        // Also stamp with slightly larger invisible text along edges
        const edgeText = `${companyName} • ${fingerprint} • ${new Date().toISOString().slice(0, 10)}`;
        page.drawText(edgeText, {
          x: 0,
          y: -5,
          size: 2,
          font: invisFont,
          color: rgb(0.99, 0.99, 0.99), // nearly white
          opacity: 0.005,
          rotate: degrees(0),
        });
      }
    } catch (metaErr) {
      console.error('[pdf-watermark] steganographic metadata failed (non-fatal):', metaErr.message);
      // visible watermark already applied — metadata failure is non-fatal
    }

    // Write watermarked PDF back to disk
    const watermarkedBytes = await pdfDoc.save();
    // ⚠️ temp သည် မူရင်းဖိုင်၏ ဘေးတွင်သာ ရှိရသည် — တူညီသော filesystem ဖြစ်မှ rename က atomic ဖြစ်သည်။
    // finally ဖြင့် အောင်သည်/ကျသည်ပါစေ temp မကျန်စေရ (ယခင် — rename မတိုင်မီ error ဖြစ်လျှင်
    // `.wm` ဖိုင် uploads/ ထဲ ကျန်ခဲ့ပြီး DB မှ မကိုးကားသဖြင့် ဘယ်သူမှ မရှင်းတော့ပါ)
    const tmp = filePath + '.wm';
    try {
      fs.writeFileSync(tmp, watermarkedBytes);
      fs.renameSync(tmp, filePath);
      return true;
    } finally {
      if (fs.existsSync(tmp)) { try { fs.unlinkSync(tmp); } catch { /* best-effort */ } }
    }
  } catch (e) {
    console.error('[pdf-watermark] failed:', filePath, e.message);
    return false;
  }
}

/**
 * Logo bytes (PNG / JPEG / WebP / SVG) → PDF ထဲ ထည့်ရန် **PNG buffer**။
 *
 * ဘာကြောင့် PNG buffer အမြဲ ပြန်ပေးသလဲ — `logoDataUri()` (pdf-html.js) သည် Buffer ကို
 * `data:image/png;base64,…` ဟု သတ်မှတ်သဖြင့် JPEG/WebP/SVG bytes ကို တိုက်ရိုက် ပြန်ပေးလျှင်
 * data URI ၏ mime မှား၍ Chromium က ပုံကို decode မလုပ်နိုင်ဘဲ PDF ထဲ logo ပျောက်သွားသည်။
 * (density 600 — SVG ဖြစ်လျှင် ပုံရိပ် မှုန်မသွားရန် · raster input တွင် သက်ရောက်မှု မရှိ)
 */
// ဤအရွယ်ထက် ငယ်သော ပုံကို logo အဖြစ် မယူပါ — 1×1/အလွတ် stub ဖိုင် ဖြစ်နိုင်သည်
// (test/api.test.js က 1 pixel PNG တင်သဖြင့် uploads/brand/ တွင် 1×1 webp ကျန်ခဲ့ဖူးသည် —
//  ထိုဖိုင်ကို embed လုပ်မိလျှင် PDF ထဲ logo လုံးဝ မမြင်ရဘဲ blank ဖြစ်မည်)
const MIN_LOGO_DIM = 8;

/**
 * PDF watermark (pdf-lib) ကို **worker thread** သို့ ပို့သည် — pdf-lib သည် page တိုင်း
 * watermark/text/fingerprint ကို JS ဖြင့် ရေးသဖြင့် စာမျက်နှာ များလျှင် event loop ကို
 * စက္ကန့်ပိုင်း ရပ်စေသည် (PDF upload တင်ချိန်တွင် API တစ်ခုလုံး စောင့်နေရသည်)။
 * worker မ ရနိုင်လျှင် inline — @see applyPdfWatermarkDirect
 */
export async function applyPdfWatermark(filePath, logoBuf, companyName = '', opts = {}) {
  return dispatchImageTask('pdf.watermark', { filePath, logoBuf, companyName, opts },
    () => applyPdfWatermarkDirect(filePath, logoBuf, companyName, opts), '[pdf-watermark]');
}

async function pngFromLogo(input) {
  if (!input) return null;
  try {
    const img = sharp(input, { density: 600 });
    const meta = await img.metadata();
    if (!meta.width || !meta.height) return null;
    if (Math.min(meta.width, meta.height) < MIN_LOGO_DIM) return null;
    return await img.png().toBuffer();
  } catch {
    return null; // logo အဖြစ် ဖတ်မရသော ဖိုင် — နောက်လမ်းသို့ ဆက်ဆင်း
  }
}

/**
 * PDF ထဲ ထည့်ရန် logo ကို ရှာသည် — **website/Admin UI တွင် မြင်ရသည့် logo အတိအကျ** ဖြစ်စေရန်
 * `getLogoBuffer()` (ဓာတ်ပုံ watermark) နှင့် တူညီသော လမ်းများကို ဖြေသည် — ကွာခြားချက်မှာ
 * ဤနေရာတွင် **Admin ရွေးထားသည့် `logo` URL ကို ဦးစားပေး**သည် (`getLogoBuffer()` သည် DB
 * `logo_data` ကို ရှေးဦးစွာ ယူသည်)။ URL ကို ဖြေ၍မရမှသာ DB သို့ ကျသည် —
 *
 *   ① settings `logo` = `/uploads/brand/<file>` (Admin upload) → disk ဖိုင် → မရှိလျှင် DB `logo_data`
 *   ② settings `logo` = `/icons/<file>` (client/public/icons — built-in icon, ဥပမာ `/icons/umtk-logo.png`)
 *   ③ တစ်ခြား URL (သို့) ဖိုင်မရှိတော့လျှင် — DB `logo_data` (admin တင်ထားသည့် ပုံ ဆက်ရှိနေသည်)
 *   ④ နောက်ဆုံး — built-in UMTK logo (SVG → PNG)
 *
 * မပြင်မီက ① တစ်ခုတည်းကိုသာ လက်ခံသဖြင့် `/icons/umtk-logo.png` ကဲ့သို့ built-in icon URL
 * (Admin UI ၏ မူလ တန်ဖိုး) ဖြစ်နေလျှင် တိတ်တဆိတ် ④ (အစိမ်းရောင် built-in badge — မတူသော အမှတ်တံဆိပ်)
 * သို့ ကျသွားခဲ့သည် — website တွင် logo မှန်၊ PDF တွင် မှား ဖြစ်နေခဲ့သည်။
 *
 * @param {string|null} logoUrl — settings `logo` တန်ဖိုး
 * @returns {Promise<Buffer|null>} — PNG buffer (PDF ထဲ embed လုပ်ရန်) သို့မဟုတ် null
 */
export async function logoForPdf(logoUrl) {
  const url = String(logoUrl || '');

  // ① Admin upload — /uploads/brand/<file>
  const up = /^\/uploads\/brand\/([^/]+)$/.exec(url);
  if (up) {
    const p = path.join(UPLOAD_DIR, 'brand', up[1]);
    if (fs.existsSync(p)) {
      const png = await pngFromLogo(fs.readFileSync(p));
      if (png) return png;
    }
    const dbBuf = await readLogoFromDb(up[1]);
    if (dbBuf) {
      const png = await pngFromLogo(dbBuf);
      if (png) return png;
    }
  }

  // ② built-in client icon — /icons/<file> → client/public/icons/<file>
  const ic = /^\/icons\/([^/]+)$/.exec(url);
  if (ic) {
    const p = path.resolve(__dirname, '../../../client/public/icons', ic[1]);
    if (fs.existsSync(p)) {
      const png = await pngFromLogo(fs.readFileSync(p));
      if (png) return png;
    }
  }

  // ③ URL က မရ/တစ်ခြား prefix ဖြစ်နေလျှင် — DB logo_data (admin တင်ထားသည့် ပုံ)
  const dbPng = await pngFromLogo(await logoDataFromDb());
  if (dbPng) return dbPng;

  // ④ Fallback — Admin က logo မတင်ရသေးလျှင် built-in UMTK logo (SVG → PNG) ကို သုံးသည်
  // (report PDF / manual PDF / property PDF — အားလုံးတွင် logo ပါဝင်စေရန်)
  if (fs.existsSync(DEFAULT_LOGO_PATH)) {
    return await pngFromLogo(fs.readFileSync(DEFAULT_LOGO_PATH));
  }
  return null;
}
