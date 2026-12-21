import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { UPLOAD_DIR, ensureUploadDir } from '../lib/paths.js';
import { readOnlySideEffectGate } from '../lib/readOnlyStartup.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// ⚠️ တည်နေရာကို `lib/paths.js` မှ ဆုံးဖြတ်သည် (`UPLOAD_DIR` env · shared volume) —
// ဤနေရာတွင် hardcode မ လုပ်ရ (instance ၂ ခုတွင် ဖိုင် မမြင်ကြစေရ)
export { UPLOAD_DIR };

export const KINDS = ['photo', 'video', 'document'];

function ensureDir() {
  ensureUploadDir(UPLOAD_DIR);
}
// 🔒 MA-06 Phase 6E — read-only startup must not create upload directories at import time.
// Invalid MA06_READ_ONLY_STARTUP values throw here before any mkdir side effect.
if (readOnlySideEffectGate()) {
  console.log('[uploads] read-only mode — skipped upload middleware directory creation');
} else {
  ensureDir();
}

const storage = multer.diskStorage({
  destination(req, file, cb) {
    const kind = req.body.kind || guessKind(file.mimetype, file.originalname);
    const dir = path.join(UPLOAD_DIR, kind);
    fs.mkdirSync(dir, { recursive: true });
    cb(null, dir);
  },
  filename(req, file, cb) {
    const ext = path.extname(file.originalname).toLowerCase() || '.bin';
    const unique = `${Date.now()}_${Math.round(Math.random() * 1e9)}${ext}`;
    cb(null, unique);
  },
});

export function guessKind(mime, name = '') {
  const n = name.toLowerCase();
  if (mime.startsWith('image/') || /\.(jpe?g|png|gif|webp|bmp)$/.test(n)) return 'photo';
  if (mime.startsWith('video/') || /\.(mp4|webm|mov|avi|mkv)$/.test(n)) return 'video';
  return 'document';
}

// 🔐 Upload လုံခြုံရေး — အန္တရာယ်ရှိသော web-executable ဖိုင်များကို လက်မခံ (stored XSS ကာကွယ်)
// photo ဖိုင်မှာ image extension သာ · video မှာ video extension သာ · document မှာ web-executable exts reject
const DANGEROUS_EXT = new Set([
  '.html', '.htm', '.svg', '.js', '.mjs', '.cjs', '.css', '.xml', '.xhtml', '.php', '.phtml', '.php3', '.php4', '.php5',
  '.asp', '.aspx', '.jsp', '.jspx', '.sh', '.bat', '.cmd', '.com', '.exe', '.dll', '.msi', '.scr', '.ps1', '.vbs',
  '.jar', '.war', '.swf', '.py', '.rb', '.pl', '.cgi', '.htaccess', '.eml',
]);
const PHOTO_EXT = new Set(['.jpg', '.jpeg', '.png', '.gif', '.webp', '.bmp', '.avif']);
const VIDEO_EXT = new Set(['.mp4', '.webm', '.mov', '.avi', '.mkv', '.ogv', '.ogg', '.m4v', '.3gp']);

function rejectUpload(msg) {
  const e = new Error(msg);
  e.status = 400;
  return e;
}

const fileFilter = (req, file, cb) => {
  const ext = path.extname(file.originalname || '').toLowerCase();
  const kind = req.body.kind || guessKind(file.mimetype, file.originalname);
  if (kind === 'photo') {
    if (!PHOTO_EXT.has(ext)) return cb(rejectUpload('ပုံဖိုင် (JPG/PNG/GIF/WebP) သာ တင်နိုင်ပါသည်'));
    return cb(null, true);
  }
  if (kind === 'video') {
    if (!VIDEO_EXT.has(ext)) return cb(rejectUpload('ဗီဒီယိုဖိုင် (MP4/WebM/MOV) သာ တင်နိုင်ပါသည်'));
    return cb(null, true);
  }
  if (DANGEROUS_EXT.has(ext)) return cb(rejectUpload('ဤဖိုင်အမျိုးအစား တင်ခွင့်မရှိပါ'));
  return cb(null, true);
};

// မြန်မာလို ဖိုင်နာမည်များ မပျက်စေရန် — multipart ထဲက filename ကို UTF-8 အဖြစ် ဖတ်ပါမည်
// (မရှိပါက browser က UTF-8 bytes ကို Latin-1 escape (á__á…ပုံစံ) လုပ်ပို့ပြီး ပျက်သွားသည်)
// 🔐 M-8 — per-kind size caps — MAX_UPLOAD_MB သည် အားလုံးအတွက် global fallback သာ ·
// kind တစ်ခုချင်းစီကို ကန့်သတ်ပြီး storage exhaustion (video ကြီးများ) ကို ကာကွယ်သည် ·
// env ဖြင့် ချိန်နိုင် (0=အားလုံးအတွက် ပိတ်) — MAX_PHOTO_MB · MAX_VIDEO_MB · MAX_DOC_MB
const maxMb = parseInt(process.env.MAX_UPLOAD_MB || '200', 10);

export const upload = multer({
  storage,
  fileFilter,
  limits: { fileSize: maxMb * 1024 * 1024 },
  defParamCharset: 'utf8',
});

// 🔐 M-8 — per-kind cap helper — env (0 = per-kind cap ပိတ် — global MAX_UPLOAD_MB သာ ကျန်)
// unset/invalid → fallback သုံး · kind cap က global (multer limits) ထက် ကြီးလျှင် global က အရင် ပိတ်သည်
const MB = 1024 * 1024;
function capFromEnv(v, fallbackMb) {
  const n = parseFloat(v);
  if (!Number.isFinite(n) || n < 0) return fallbackMb * MB;
  return n * MB;
}

const FALLBACK_MB = { photo: 15, video: maxMb, document: maxMb };
export const UPLOAD_CAPS = {
  photo: capFromEnv(process.env.MAX_PHOTO_MB, FALLBACK_MB.photo),
  video: capFromEnv(process.env.MAX_VIDEO_MB, FALLBACK_MB.video),
  document: capFromEnv(process.env.MAX_DOC_MB, FALLBACK_MB.document),
};

// 📄 PDF/စာရွက်စာတမ်း အကြီးအငယ် မူဝါဒ —
// · document cap = global MAX_UPLOAD_MB (200MB) — PDF အကြီးများ ဖုံးရန် (အရင် 50MB)
// · 100MB အထက် — Internal ဝန်ထမ်း (admin/manager/staff) သာ · Portal (agent) · Customer က 100MB အတွင်းသာ
// · 100MB+ ကို client က confirm dialog ဖြင့် အတည်ပြုပြီးမှ တင်သည်
const OVERSIZE_DOC_MB = 100;
export const OVERSIZE_DOC_BYTES = OVERSIZE_DOC_MB * MB;
// 📄 100MB အထက် စာရွက်စာတမ်း တင်ခွင့်ရှိသူ — **Internal ဝန်ထမ်း (admin/manager/staff) သာ**
// Portal (agent) · Customer (ဝယ်သူ/ငှားသူ) · viewer — 100MB အတွင်းသာ (self-registered အကောင့်ဖြင့်
// disk ကို 200MB ဖိုင် အထိ ဖြည့်နိုင်သည့် storage abuse ကို ကာကွယ်)
export const DOC_APPROVER_ROLES = ['admin', 'manager', 'staff'];

/**
 * M-8 — post-multer per-kind size cap · verifyUploadContent ရှေ့မှာ ခေါ်ရမည်။
 * multer limits.fileSize (MAX_UPLOAD_MB) က global hard ceiling သာ — ဤနေရာတွင် kind အလိုက် စစ်သည်။
 * ကျော်လျှင် — 400 + ဖိုင်များ ဖျက် (batch တစ်ခုလုံး — orphan မကျန်ရန်)။
 */
export function verifyUploadSize(req, res, next) {
  const files = req.files ? (Array.isArray(req.files) ? req.files : [req.files]) : [];
  if (req.file) files.push(req.file);
  if (!files.length) return next();
  // req.body.kind (client ရွေးထား) က single-kind batch (ဥပမာ logo အားလုံး photo) — အားလုံးကို ကန့်သည်
  const batchKind = KINDS.includes(req.body?.kind) ? req.body.kind : null;
  // Portal (agent) · Customer · viewer · (req.user မရှိလျှင်) — 100MB+ စာရွက် မရ (fail-closed)
  const canOversizeDoc = DOC_APPROVER_ROLES.includes(String(req.user?.role || '').toLowerCase());
  for (const f of files) {
    const kind = batchKind || guessKind(f.mimetype, f.originalname);
    const cap = UPLOAD_CAPS[kind] ?? 0;
    if (cap > 0 && f.size > cap) {
      for (const up of files) { try { if (up.path) fs.unlinkSync(up.path); } catch { /* best-effort */ } }
      const label = { photo: 'ပုံ', video: 'ဗီဒီယို', document: 'စာရွက်စာတမ်း' }[kind] || kind;
      return res.status(400).json({ error: `${label} ဖိုင် အရွယ်အစား ကန့်သတ်ချက် (${Math.floor(cap / MB)}MB) ကျော်လွန်နေပါသည်` });
    }
    // 📄 Internal (admin/manager/staff) သာ — 100MB အထက် စာရွက် တင်ခွင့် ရှိသည်
    // (client က confirm dialog ဖြင့် အတည်ပြုပြီးမှ ပို့သည် — lib/largeFileConfirm.js)
    if (kind === 'document' && !canOversizeDoc && f.size > OVERSIZE_DOC_BYTES) {
      for (const up of files) { try { if (up.path) fs.unlinkSync(up.path); } catch { /* best-effort */ } }
      return res.status(400).json({ error: `စာရွက်စာတမ်း အရွယ်အစား ${OVERSIZE_DOC_MB}MB ကျော်လွန်နေပါသည် — ${OVERSIZE_DOC_MB}MB အထက် စာရွက်စာတမ်းများကို Admin/Staff သာ တင်နိုင်ပါသည်` });
    }
  }
  next();
}

/**
 * Mojibake ပြုပြင်ရေး — UTF-8 bytes ကို Latin-1 အဖြစ် အမှတ်မှား ဖတ်ထားသော မြန်မာစာ ဖိုင်နာမည်များကို ပြန်၍ မှန်အောင် ပြုပြင်သည်။
 * ဥပမာ: "á__á__á_ºá__á_¶á__á__á__" → "စာရွက်စာတမ်း"
 * @param {string} s
 * @returns {string}
 */
export function fixMojibake(s) {
  if (!s) return s;
  // ပျက်စီးမှု pattern: Latin-1 ဇယားအဖြစ် ပြောင်းထားသော UTF-8 bytes (U+00A0–U+00FF range)
  if (!/[ -ÿ]/.test(s)) return s;
  try {
    // ယခု string ရဲ့ code points များကို byte အဖြစ် ပြန်၍ UTF-8 decode လုပ်ကြည့်သည်
    const bytes = Buffer.from(s, 'latin1');
    const fixed = bytes.toString('utf8');
    // decode လုပ်ပြီးနောက် replacement char (�) မရှိလျှင်သာ မှန်သည်ဟု ယူဆသည်
    return fixed.includes('\ufffd') ? s : fixed;
  } catch {
    return s;
  }
}

// ---------- Magic-byte (ဖိုင် အကြောင်းအရာ) စစ်ဆေးခြင်း ----------
// extension ကို ပြောင်း၍ အန္တရာယ်ရှိသော အကြောင်းအရာ တင်ခြင်း (polyglot / disguised files) ကို တားရန် —
// ဖိုင်၏ ပထမဆုံး bytes (signature) က အမျိုးအစားနှင့် ကိုက်ညီမှသာ လက်ခံသည်။
// sig = မဖြစ်မနေ signature · need = (optional) အားလုံး ကိုက်ရမည့် အပိုစစ်ဆေးမှုများ —
// ဥပမာ WebP က offset 8 မှာ 'WEBP' ရှိရုံမက offset 0 မှာ 'RIFF' လည်း ရှိရမည်
const MAGIC = {
  photo: [
    { sig: [0xff, 0xd8, 0xff], off: 0 },                       // JPEG
    { sig: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], off: 0 }, // PNG
    { sig: [0x47, 0x49, 0x46, 0x38], off: 0 },                  // GIF
    { sig: [0x57, 0x45, 0x42, 0x50], off: 8, need: [{ sig: [0x52, 0x49, 0x46, 0x46], off: 0 }] }, // WebP = RIFF....WEBP
    { sig: [0x42, 0x4d], off: 0 },                              // BMP
    // AVIF/HEIC — 'ftyp' @4 + brand (avif/avis) @8 (MP4 rename ကို photo အဖြစ် မလက်ခံရန်)
    { sig: [0x66, 0x74, 0x79, 0x70], off: 4, need: [{ sig: [0x61, 0x76, 0x69, 0x66], off: 8 }, { sig: [0x61, 0x76, 0x69, 0x73], off: 8 }, { sig: [0x6d, 0x69, 0x66, 0x31], off: 8 }] },
  ],
  video: [
    { sig: [0x1a, 0x45, 0xdf, 0xa3], off: 0 },                  // WebM / MKV
    { sig: [0x66, 0x74, 0x79, 0x70], off: 4 },                  // MP4 / MOV / 3GP (....ftyp)
    { sig: [0x41, 0x56, 0x49, 0x20], off: 8, need: [{ sig: [0x52, 0x49, 0x46, 0x46], off: 0 }] }, // AVI = RIFF....AVI 
  ],
  document: [
    { sig: [0x25, 0x50, 0x44, 0x46], off: 0 },                  // PDF (%PDF)
    { sig: [0x50, 0x4b, 0x03, 0x04], off: 0 },                  // ZIP / DOCX / XLSX / PPTX
    // NOTE: .xls/.doc (OLE2) ကို exceljs က မဖတ်နိုင်တော့ — upload ချိန်မှာပင် ငြင်းပယ်သည် (fail fast)
  ],
};
// text စာရွက်များ — signature မရှိ (ဘာစာသားမဆို ခွင့်ပြု — .json က backup restore ဖိုင်)
const TEXT_DOC_EXT = new Set(['.txt', '.csv', '.log', '.md', '.json']);

function readHead(filePath, n = 16) {
  const fd = fs.openSync(filePath, 'r');
  try {
    const b = Buffer.alloc(n);
    const r = fs.readSync(fd, b, 0, n, 0);
    return b.subarray(0, r);
  } finally {
    fs.closeSync(fd);
  }
}

function sigMatches(buf, { sig, off }) {
  if (buf.length < off + sig.length) return false;
  for (let i = 0; i < sig.length; i++) {
    if (buf[off + i] !== sig[i]) return false;
  }
  return true;
}

export function matchesMagic(buf, kind) {
  if (!buf || !buf.length) return false;
  const sigs = MAGIC[kind];
  if (!sigs) return true; // အမျိုးအစား မသိလျှင် မပိတ်
  return sigs.some(({ need, ...main }) => {
    if (!sigMatches(buf, main)) return false;
    // need ပါလျှင် — အကုန် ကိုက်ညီရမည် (WebP=RIFF+WEBP · AVI=RIFF+AVI · AVIF=ftyp+brand)
    return !need || need.every((n) => sigMatches(buf, n));
  });
}

// post-multer middleware — တင်ထားသော ဖိုင်(များ)၏ အကြောင်းအရာကို စစ်၍ မကိုက်ညီပါက 400 + ဖိုင် ဖျက်
// (single → req.file · array → req.files · memoryStorage → file.buffer · diskStorage → file.path)
export function verifyUploadContent(req, res, next) {
  const files = req.files ? (Array.isArray(req.files) ? req.files : [req.files]) : [];
  if (req.file) files.push(req.file);
  for (const f of files) {
    const ext = path.extname(f.originalname || '').toLowerCase();
    const kind = req.body?.kind || guessKind(f.mimetype, f.originalname);
    if (kind === 'document' && TEXT_DOC_EXT.has(ext)) continue; // text — မစစ်
    let buf;
    try {
      buf = f.buffer || (f.path ? readHead(f.path) : null);
    } catch {
      buf = null;
    }
    if (!matchesMagic(buf, kind)) {
      // batch (files ၂၀ အထိ) တွင် တစ်ဖိုင် မကိုက်လျှင် — ထို request အတွင်း multer ရေးပြီးသား ဖိုင်အကုန် ဖျက် (orphan မကျန်)
      for (const up of files) { try { if (up.path) fs.unlinkSync(up.path); } catch { /* best-effort */ } }
      return res.status(400).json({
        error: 'ဖိုင်၏ အကြောင်းအရာသည် အမျိုးအစားနှင့် မကိုက်ပါ — ပုံ/ဗီဒီယို/စာရွက် အစစ်ကိုသာ တင်ပါ',
      });
    }
  }
  next();
}

// Avatar/ပရိုဖိုင်ပုံ များကို DB ထဲတွင်လည်း base64 သိုလှောင်ရန် payload ပြန်ပေးသည်။
// (disk မရှိတော့လျှင်ပင် DB ထဲမှ ပြန်ကျွေးနိုင်ရန်)
// Avatar (user/agent/client ပရိုဖိုင်ပုံ) အတွက် DB base64 backup ကန့်သတ်ချက် —
// ဖုန်းကင်မရာ ပုံအများစု (JPEG 5–12MB) ပါ ဖုံးနိုင်ရန် 15MB
export const MAX_DB_IMAGE = 15 * 1024 * 1024;
export const MAX_DB_PROPERTY_PHOTO = 10 * 1024 * 1024; // Property ဓာတ်ပုံများအတွက် ပိုများသော ကန့်သတ်ချက် (ဖုန်းပုံအများစု ဖုံးရန်)

export function imageToDbPayload(file, maxBytes = MAX_DB_IMAGE) {
  if (!file) return { data: '', mime: '' };
  try {
    const buf = fs.readFileSync(file.path);
    return {
      data: buf.length <= maxBytes ? buf.toString('base64') : '',
      mime: String(file.mimetype || 'image/png'),
    };
  } catch {
    return { data: '', mime: '' };
  }
}
