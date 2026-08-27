import sharp from 'sharp';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { PDFDocument, rgb, degrees, PDFName, PDFDict } from 'pdf-lib';
import crypto from 'crypto';
import { query } from '../db.js';
import { UPLOAD_DIR } from '../middleware/upload.js';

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
export async function makePhotoThumb(input, filename) {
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

// Logo upload optimization — resize if larger, always convert to WebP.
// WebP ဖြင့် သိမ်းသော် ဖိုင်အရွယ်အစား များစွာ လျော့ကျပြီး Render ပေါ်တွင်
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

/**
 * PDFKit သည် WebP ကို မထောက်ခံပါ — brand logo က webp ဖြစ်လျှင် PNG buffer သို့ ပြောင်းပေးသည်။
 * PNG/JPEG ဖြစ်လျှင် ဖိုင်လမ်းကြောင်း (string) ကို ပြန်ပေးသည်။
 * @param {string|null} logoUrl — settings 'logo' တန်ဖိုး (/uploads/brand/xxx.webp)
 * @returns {Promise<string|Buffer|null>} — PDFKit image() အတွက် သုံးနိုင်သော ပုံစံ
 */
// Render ကဲ့သို့ ephemeral filesystem တွင် disk မှာ ဖိုင်မရှိတော့ပါက — DB ထဲက base64 (logo_data) မှ ပြန်ဆောက်သည်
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

// ============================================================
//  Photo watermark — ဓာတ်ပုံတင်လိုက်လျှင် အပေါ်ညာဘက်ထောင့်တွင်
//  Company Logo (iMyanmarHouse ပုံစံ) ပါသွားအောင် ထည့်ပေးသည်
// ============================================================

/**
 * Brand logo ၏ image buffer ကို ပြန်ပေးသည် — DB base64 (logo_data) မှ အရင်၊
 * disk (uploads/brand/…) မှ နောက်မှ (Render ephemeral disk ပျောက်လျှင်လည်း ရ)။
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

// Watermark ပုံစံ — photo အကျယ်၏ 16% အရွယ် logo · ထောင့်မှ 2.5% padding · opacity 0.9
const WM_WIDTH_RATIO = 0.16;
const WM_PADDING_RATIO = 0.025;
const WM_OPACITY = 0.9;

// အောက်ခြေ ဆက်သွယ်ရန် strip — ကုမ္ပဏီအမည် + ဖုန်း + email (iMyanmarHouse ပုံစံ)
const STRIP_H_RATIO = 0.09;    // photo အကျယ်၏ % (အကျယ်နှင့် အချိုးကျ)
const STRIP_MIN_H = 52;
const STRIP_MAX_H = 92;
const STRIP_ACCENT = '#10b0f0'; // ထိပ်မျဉ်း — company logo အပြာ (logo မှာ dominant အရောင်) နှင့် လိုက်သည်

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

// အောက်ခြေ strip SVG — dark band + အဖြူစာသား + ထိပ်မှာ brand အစိမ်းမျဉ်း
// ကျဉ်းသော (portrait) ပုံ — ဖုန်း/email/website တို့ကို ၂ ကြောင်း ခွဲပြ (ဖတ်ရလွယ်ရန်)
export function buildContactStripSvg(W, info) {
  const esc = (s) => String(s).replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]));
  const FONT = 'DejaVu Sans, Noto Sans Myanmar, Padauk, Arial, sans-serif';
  const company = info.company || '';
  const phones = info.phones.length ? info.phones.join(' / ') : '';
  const rest = [info.email, info.website ? info.website.replace(/^www\./i, '') : ''].filter(Boolean).join('  |  ');
  const addr = String(info.address || '').trim();
  // ကြောင်းအစီအစဉ် — ဖုန်း | email | website ပြီးလျှင် လိပ်စာ သီးသန့် နောက်ဆုံးကြောင်း
  let contactLines = [[phones, rest].filter(Boolean).join('  |  '), addr].filter(Boolean);
  let stripH = Math.max(STRIP_MIN_H, Math.min(STRIP_MAX_H, Math.round(W * STRIP_H_RATIO)));
  let fs1 = Math.round(stripH * 0.34);
  let fs2 = Math.round(stripH * 0.25);
  // တစ်ကြောင်းထဲ မဝင်နိုင်သော ကျဉ်းသော ပုံ — ဖုန်း / email|website / လိပ်စာ ခွဲပြ
  const comb = contactLines.join(' ');
  if (comb && comb.length * 0.62 * fs2 > W * 0.94) {
    contactLines = [phones, rest, addr].filter(Boolean);
    if (contactLines.length > 1) {
      stripH = Math.round(stripH * 1.3);
      fs1 = Math.round(stripH * 0.34);
      fs2 = Math.round(stripH * 0.25);
    }
  }
  // အရှည်ဆုံး ကြောင်းကို ပုံအကျယ် အတွင်း ဝင်အောင် ဖောင့် အလိုအလျောက် ချိန်
  const longest = contactLines.reduce((m, l) => (l.length > m.length ? l : m), '');
  if (longest) fs2 = Math.max(12, Math.min(fs2, Math.floor((W * 0.94) / (longest.length * 0.62))));
  const n = contactLines.length;
  const ys = n >= 3
    ? [Math.round(stripH * 0.2), Math.round(stripH * 0.4), Math.round(stripH * 0.6), Math.round(stripH * 0.8)].slice(0, n + 1)
    : n === 2
      ? [Math.round(stripH * 0.28), Math.round(stripH * 0.54), Math.round(stripH * 0.8)]
      : [Math.round(stripH * 0.42), Math.round(stripH * 0.74)];
  const texts = [company, ...contactLines];
  const svg = `<svg width="${W}" height="${stripH}" xmlns="http://www.w3.org/2000/svg">
  <rect width="100%" height="100%" fill="rgba(2,12,8,0.66)"/>
  <rect width="100%" height="3" fill="${STRIP_ACCENT}"/>
  <text x="50%" y="${ys[0]}" text-anchor="middle" font-family="${FONT}" font-size="${fs1}" font-weight="bold" fill="#ffffff">${esc(texts[0])}</text>
  ${texts[1] ? `<text x="50%" y="${ys[1]}" text-anchor="middle" font-family="${FONT}" font-size="${fs2}" fill="#d1d5db">${esc(texts[1])}</text>` : ''}
  ${texts[2] ? `<text x="50%" y="${ys[2]}" text-anchor="middle" font-family="${FONT}" font-size="${fs2}" fill="#d1d5db">${esc(texts[2])}</text>` : ''}
  ${texts[3] ? `<text x="50%" y="${ys[3]}" text-anchor="middle" font-family="${FONT}" font-size="${fs2}" fill="#d1d5db">${esc(texts[3])}</text>` : ''}
</svg>`;
  return { svg, stripH };
}

/**
 * Photo meta + logo buffer မှ အပေါ်ညာဘက်ထောင့် logo watermark composite array ကို ဆောက်သည်။
 * ⚠️ Upload ချိန်တွင် ဖိုင်ထဲ မရိုက်တော့ပါ (Banner စသည်ဖြင့် cover-crop လုပ်ချိန် logo ဖြတ်မခံရအောင် —
 * မူရင်းပုံ သန့်သန့် သိမ်းသည်) — ဤ helper ကို download ချိန်တွင် ဖိုင်ထဲ ရိုက်သွင်းရန် သုံးသည်။
 * @param {object} meta — sharp(filePath).metadata() ရလဒ် { width, height }
 * @param {Buffer} logoBuf — brand logo buffer
 * @returns {Promise<Array|null>} — sharp .composite() အတွက် array (logo မရလျှင် null)
 */
export async function buildPhotoWatermarkComposite(meta, logoBuf) {
  try {
    if (!meta?.width || !meta?.height || !logoBuf || !logoBuf.length) return null;
    const W = meta.width;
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
    // top-right — ထောင့်မှ pad အကွာ
    return [{ input: resized, left: Math.max(0, W - rw - pad), top: pad, opacity: WM_OPACITY }];
  } catch (e) {
    console.error('[watermark-composite] failed:', e.message);
    return null;
  }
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
    const composites = await buildPhotoWatermarkComposite(meta, logoBuf);
    if (!composites) return false;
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
export async function applyPdfWatermark(filePath, logoBuf, companyName = '', opts = {}) {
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
    const tmp = filePath + '.wm';
    fs.writeFileSync(tmp, watermarkedBytes);
    fs.renameSync(tmp, filePath);
    return true;
  } catch (e) {
    console.error('[pdf-watermark] failed:', filePath, e.message);
    return false;
  }
}

export async function logoForPdf(logoUrl) {
  if (logoUrl) {
    const m = /^\/uploads\/brand\/([^/]+)$/.exec(logoUrl);
    if (m) {
      const p = path.join(UPLOAD_DIR, 'brand', m[1]);
      if (fs.existsSync(p)) {
        if (/\.webp$/i.test(m[1])) {
          try {
            return await sharp(p).png().toBuffer();
          } catch {
            return p; // ပြောင်း၍မရပါက path ကို ပြန်ပေး (PDFKit က error ဖမ်းမည်)
          }
        }
        return p;
      }
      const dbBuf = await readLogoFromDb(m[1]);
      if (dbBuf) {
        if (/\.webp$/i.test(m[1])) {
          try { return await sharp(dbBuf).png().toBuffer(); } catch { return null; }
        }
        return dbBuf; // PNG/JPEG — PDFKit က buffer ကို လက်ခံသည်
      }
    }
  }
  // Fallback — Admin က logo မတင်ရသေးလျှင် built-in UMTK logo (SVG → PNG) ကို သုံးသည်
  // (report PDF / manual PDF / property PDF — အားလုံးတွင် logo ပါဝင်စေရန်)
  if (fs.existsSync(DEFAULT_LOGO_PATH)) {
    try {
      return await sharp(fs.readFileSync(DEFAULT_LOGO_PATH), { density: 600 }).png().toBuffer();
    } catch {
      return null;
    }
  }
  return null;
}
