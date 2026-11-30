import { Router } from 'express';
import fs from 'fs';
import path from 'path';
import { query, q1 } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import { requirePerm } from '../lib/permissions.js';
import { upload, UPLOAD_DIR, verifyUploadContent, verifyUploadSize, MAX_DB_PROPERTY_PHOTO } from '../middleware/upload.js';
import { logActivity, diffFields } from '../lib/audit.js';
import { invalidatePublic } from '../lib/publicCache.js';
// 🌐 Data i18n — ကြေညာချက် ခေါင်းစဉ်/စာ ဘာသာပြန် (မြန်မာ မူရင်း မထိ)
import { normalizeI18nInput, pushI18nUpdate } from '../lib/i18n.js';
// 📣 ဝယ်သူ/ငှားသူ များထံ ကြေညာချက် ပို့ခြင်း (ခေါင်းလောင်း notification) — routes အောက်ပိုင်းတွင်
import { clearTestForUser, countAudience, getTestForUser, listBroadcasts, searchRecipients, sendBroadcast, sendTestToUser } from '../lib/broadcasts.js';

const router = Router();
router.use(requireAuth, requirePerm('announcements.manage'));

const FIELDS = ['title', 'message', 'link', 'image', 'video', 'placement', 'sort_order', 'active'];

// placement စစ်ဆေး — banner/news အပြင် စိတ်ကြိုက် (custom) ထပ်ထည့်နိုင်သည် — လုံခြုံသော key သာ (a-z0-9_-)
function sanitizePlacement(v) {
  const s = String(v ?? '').trim();
  return /^[a-z0-9_-]{1,40}$/.test(s) ? s : 'banner';
}

// လင့် စစ်ဆေး — အတွင်းလမ်းကြောင်း (/) သို့မဟုတ် http(s):// သာလျှင် ခွင့်ပြုသည် (javascript: စသည်ကို တားမည်)
function sanitizeLink(v) {
  const s = String(v ?? '').trim();
  if (!s) return '';
  if (s.startsWith('/')) return s;
  if (/^https?:\/\//i.test(s)) return s;
  return '';
}

// 🛟 ကြော်ငြာ ပုံကို DB ထဲ base64 အဖြစ် မိတ္တူ သိမ်းသည် — `server/uploads/` ဖိုင် (gitignored)
// ပျောက်သွားလျှင်/checkout အသစ်တွင် မပါလာလျှင် `/uploads/photo/:file` route က DB ထဲမှ
// ပြန်ကျွေးနိုင်ရန် (property_media.data · users.avatar_data တို့နှင့် တူညီသော ပုံစံ —
// server/src/index.js — serveDbPhoto · migration 024_announcement_image_data)။
// ဖိုင် မတွေ့ · ပုံ မဟုတ် · ကြီးလွန်း (10MB အထက်) · /uploads/ မဟုတ်သော (ပြင်ပ) URL ဖြစ်လျှင်
// မိတ္တူ မသိမ်း ('' ပြန်) — မူရင်း URL အလုပ်လုပ်သည့်အတိုင်း ကျန်သည်။
const MIME_BY_EXT = {
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png',
  '.gif': 'image/gif', '.webp': 'image/webp', '.bmp': 'image/bmp', '.avif': 'image/avif',
};

function imageDbSnapshot(imageUrl) {
  const empty = { data: '', mime: '' };
  const url = String(imageUrl || '');
  if (!url.startsWith('/uploads/')) return empty;
  const rel = url.replace(/^\/uploads\//, '');
  if (!rel || rel.includes('..')) return empty;                    // path traversal ကာကွယ်ရန်
  const filePath = path.join(UPLOAD_DIR, rel);
  if (!filePath.startsWith(UPLOAD_DIR + path.sep)) return empty;
  const mime = MIME_BY_EXT[path.extname(filePath).toLowerCase()];
  if (!mime) return empty;                                          // ပုံ အမျိုးအစား မသေချာလျှင် မသိမ်း
  try {
    const buf = fs.readFileSync(filePath);
    if (!buf.length || buf.length > MAX_DB_PROPERTY_PHOTO) return empty;
    return { data: buf.toString('base64'), mime };
  } catch { return empty; }
}

// base64 မိတ္တူ (image_data) ကို response မှ ဖယ် — client က `image` URL သာ သုံးသည်
// (မဖယ်လျှင် admin save response တွင် မိတ္တူ အပြည့် ပါလာမည်)
function withoutImageData(row) {
  if (!row || typeof row !== 'object') return row;
  const { image_data, ...rest } = row;
  return rest;
}

// သိမ်းထားသော မီဒီယာဖိုင် ဖျက်ရန် (best-effort) — URL /uploads/photo/xxx သို့မဟုတ် /uploads/video/xxx → ဖိုင်ကို ဖျက်သည်
// မဖျက်မီ အခြားကြော်ငြာ/သတင်းတစ်ခုခုက ဤဖိုင်ကို ပြန်သုံးနေသေးလျှင် မဖျက်ဘဲ ထားသည် (ဖိုင်တစ်ခုကို နေရာများစွာမှာ သုံးနိုင်သည်)
async function unlinkFile(url, excludeId = null) {
  if (!url || !url.startsWith('/uploads/')) return;
  const rel = url.replace(/^\/uploads\//, '');
  if (rel.includes('..')) return; // path traversal ကာကွယ်ရန်
  try {
    const r = await query(
      `SELECT COUNT(*)::int AS n FROM announcements WHERE (image = $1 OR video = $1) AND id <> $2`,
      [url, excludeId || 0]);
    if (r.rows[0].n > 0) return; // အခြားနေရာတွင် သုံးနေသေးသည် — မဖျက်
    fs.unlink(path.join(UPLOAD_DIR, rel), () => {});
  } catch { /* best-effort */ }
}

router.get('/', async (req, res) => {
  const rows = await query(
    `SELECT id, title, message, link, image, video, placement, sort_order, active, created_at, updated_at, i18n
     FROM announcements ORDER BY placement, sort_order, id DESC LIMIT 500`);
  res.json({ items: rows.rows });
});

// ============================================================
//  📣 Customer broadcasts — ဝယ်သူ/ငှားသူ (role='customer') များထံ ကြေညာချက် ပို့ခြင်း
//  ခေါင်းလောင်း (CustomerBell · website) ထဲ customer_notifications (type='announcement') သို့ ရောက်သည်
//  — စာမျက်နှာ ကြော်ငြာ/သတင်း (အထက်ပိုင်း banner/news) နှင့် မတူ — ဤဟာ အကောင့်သွင်း ဝယ်သူများထံသာ ပို့သည်
//  ဤ route များသည် router.use(requirePerm('announcements.manage')) ဖြင့် ကာထားပြီးသား —
//  ⚠️ `/recipients` `/audience-count` `/sent` ကို `/:id` (PUT/DELETE) များထက် အပေါ်တွင် ထားရမည်
// ============================================================

// လက်ခံသူ ရွေးရန် — ဝယ်သူ/ငှားသူ စာရင်း (အမည် · ဖုန်း · အီးမေးလ် · username ဖြင့် ရှာ)
router.get('/recipients', async (req, res) => {
  const { q = '', page = 1, per_page = 30 } = req.query;
  const limit = Math.min(Math.max(parseInt(per_page, 10) || 30, 1), 100);
  const offset = (Math.max(parseInt(page, 10) || 1, 1) - 1) * limit;
  const out = await searchRecipients({ q, limit, offset });
  res.json(out);
});

// ပို့မည့် လူဦးရေ ကြိုတင်ကြည့်ရန် — ?audience=all|saved_search|ids&ids=1,2,3
router.get('/audience-count', async (req, res) => {
  const ids = String(req.query.ids || '')
    .split(',').map((s) => parseInt(s, 10)).filter((n) => Number.isInteger(n) && n > 0);
  const out = await countAudience({ audience: req.query.audience, ids });
  if (out.error) return res.status(400).json({ error: out.error });
  res.json(out);
});

// ပို့ခဲ့သည့် မှတ်တမ်း — လူဦးရေ · ဖတ်ပြီး အရေအတွက်နှင့်တွဲပြ
router.get('/sent', async (req, res) => {
  const items = await listBroadcasts({ limit: req.query.limit });
  res.json({ items });
});

// ကြေညာချက် ပို့သည် — { title, body, link, audience, ids, audience_label }
router.post('/send', async (req, res) => {
  const b = req.body || {};
  const out = await sendBroadcast({
    title: b.title,
    body: b.body,
    link: b.link,
    audience: b.audience,
    ids: b.ids,
    audienceLabel: b.audience_label,
    userId: req.user.id,
  });
  if (out.error === 'title_required') return res.status(400).json({ error: 'ခေါင်းစဉ် ထည့်ရပါမည်' });
  if (out.error === 'ids_required') return res.status(400).json({ error: 'လက်ခံသူ အနည်းဆုံး တစ်ဦး ရွေးပါ' });
  if (out.error === 'too_many_ids') return res.status(400).json({ error: 'တစ်ကြိမ်လျှင် လက်ခံသူ အများဆုံး ၂၀၀၀ ဦး' });
  if (out.error) return res.status(400).json({ error: out.error });
  await logActivity(req.user, 'send_customer_broadcast', 'broadcast', out.broadcast.id, {
    title: out.broadcast.title, audience: out.broadcast.audience, recipients: out.recipients,
  });
  res.status(201).json(out);
});

// 🧪 စမ်းသပ်ပို့ခြင်း — **မိမိထံသာ** (ဝယ်သူ/ငှားသူ အကောင့် မရှိသေးသည့် DB တွင်လည် စမ်းနိုင်)
// ဖောက်သည်ထံ လုံးဝ မရောက်သဖြင့် broadcast မှတ်တမ်း/audit log မထိပါ။
// စမ်းသပ်မှုကို မျက်မြင်စစ်နိုင်ရန် — ပြန်သည့် notification ကို စာမျက်နှာတွင် ပြသည် (GET /test)
router.post('/test', async (req, res) => {
  const b = req.body || {};
  const out = await sendTestToUser({
    title: b.title, body: b.body, link: b.link, userId: req.user.id,
  });
  if (out.error === 'title_required') return res.status(400).json({ error: 'ခေါင်းစဉ် ထည့်ရပါမည်' });
  if (out.error) return res.status(400).json({ error: out.error });
  res.status(201).json(out);
});

// လက်ရှိ စမ်းသပ် အသိပေးချက် — စာမျက်နှာ ပြန်ဖွင့်ချိန် ပြရန်
router.get('/test', async (req, res) => {
  res.json(await getTestForUser(req.user.id));
});

// စမ်းသပ် အသိပေးချက် ရှင်းလင်း
router.delete('/test', async (req, res) => {
  res.json(await clearTestForUser(req.user.id));
});

router.post('/', async (req, res) => {
  const b = req.body || {};
  if (!b.title || !String(b.title).trim()) return res.status(400).json({ error: 'ခေါင်းစဉ် ထည့်ရပါမည်' });
  // 🌐 ဘာသာပြန် (ပါလာမှ)
  const tr = normalizeI18nInput(b.i18n, 'announcements');
  // 🛟 ပုံ မိတ္တူ — upload လုပ်ပြီးသား ဖိုင်ကို DB ထဲ base64 အဖြစ် သိမ်း (ဖိုင် ပျောက်လျှင် ပြန်ကျွေးရန်)
  const snap = imageDbSnapshot(b.image);
  const row = await q1(
    `INSERT INTO announcements (title, message, link, image, video, placement, sort_order, active, created_by, i18n, image_data, image_mime)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11,$12) RETURNING *`,
    [String(b.title).trim(), b.message || '', sanitizeLink(b.link), b.image || '', b.video || '',
     sanitizePlacement(b.placement),
     Math.max(0, parseInt(b.sort_order, 10) || 0), b.active !== false, req.user.id, tr.ok ? tr.value : '{}',
     snap.data, snap.mime]
  );
  await logActivity(req.user, 'create_announcement', 'announcement', row.id, { title: row.title });
  invalidatePublic('announcements'); // website banner/news cache ကို ချက်ချင်း သက်တမ်းတိုး
  res.status(201).json({ announcement: withoutImageData(row) });
});

router.put('/:id', async (req, res) => {
  const b = req.body || {};
  const old = await q1('SELECT * FROM announcements WHERE id = $1', [parseInt(req.params.id, 10)]);
  const sets = [];
  const params = [];
  for (const f of FIELDS) {
    if (b[f] === undefined) continue;
    if (f === 'sort_order') { params.push(Math.max(0, parseInt(b[f], 10) || 0)); sets.push(`sort_order = $${params.length}`); }
    else if (f === 'active') { params.push(b[f] !== false); sets.push(`active = $${params.length}`); }
    else if (f === 'placement') { params.push(sanitizePlacement(b[f])); sets.push(`placement = $${params.length}`); }
    else if (f === 'link') { params.push(sanitizeLink(b.link)); sets.push(`link = $${params.length}`); }
    else { params.push(String(b[f] ?? '')); sets.push(`${f} = $${params.length}`); }
  }
  // 🛟 ပုံ မိတ္တူ — ပုံ အသစ်ပြောင်းလျှင် (သို့) မိတ္တူ မရှိသေးလျှင် DB ထဲ base64 ပြန်ယူ
  // (image မပို့လာလျှင် — active toggle စသည် — မိတ္တူ ကို လုံးဝ မထိ)
  if (b.image !== undefined && (String(b.image || '') !== String(old?.image || '') || !old?.image_data)) {
    const snap = imageDbSnapshot(b.image);
    params.push(snap.data); sets.push(`image_data = $${params.length}`);
    params.push(snap.mime); sets.push(`image_mime = $${params.length}`);
  }
  // 🌐 ဘာသာပြန် — b.i18n ပါလာမှသာ ထိ
  pushI18nUpdate(sets, params, b.i18n, 'announcements');
  if (!sets.length) return res.status(400).json({ error: 'Nothing to update' });
  sets.push(`updated_at = now()`);
  params.push(parseInt(req.params.id, 10));
  const row = await q1(`UPDATE announcements SET ${sets.join(', ')} WHERE id = $${params.length} RETURNING *`, params);
  // ပုံ/ဗီဒီယို အသစ်ပြောင်းလျှင် အဟောင်း ဖိုင် ဖျက် (အခြားနေရာတွင် သုံးနေပါက မဖျက်)
  if (old && old.image && b.image !== undefined && old.image !== b.image) await unlinkFile(old.image, row.id);
  if (old && old.video && b.video !== undefined && old.video !== b.video) await unlinkFile(old.video, row.id);
  const changed = diffFields(old || {}, b, ['title', 'message', 'link', 'image', 'video', 'placement', 'sort_order', 'active']);
  await logActivity(req.user, 'update_announcement', 'announcement', row.id, { title: row.title, changed });
  invalidatePublic('announcements'); // website banner/news cache ကို ချက်ချင်း သက်တမ်းတိုး
  res.json({ announcement: withoutImageData(row) });
});

router.delete('/:id', async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const old = await q1('SELECT image, video FROM announcements WHERE id = $1', [id]);
  await q1('DELETE FROM announcements WHERE id = $1', [id]);
  if (old) { await unlinkFile(old.image, id); await unlinkFile(old.video, id); }
  await logActivity(req.user, 'delete_announcement', 'announcement', parseInt(req.params.id, 10));
  invalidatePublic('announcements'); // website banner/news cache ကို ချက်ချင်း သက်တမ်းတိုး
  res.json({ ok: true });
});

// ကြော်ငြာ ရုပ်ပုံ တင်ရန် — shared uploader သည် uploads/photo အောက်တွင် သိမ်းသည်
router.post('/image', upload.single('file'), verifyUploadSize, verifyUploadContent, async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'File is required' });
  res.json({ image: `/uploads/photo/${req.file.filename}` });
});

// ကြော်ငြာ ဗီဒီယို တင်ရန် — shared uploader သည် uploads/video အောက်တွင် သိမ်းသည် (ဗီဒီယိုဖိုင်သာ)
router.post('/video', upload.single('file'), verifyUploadSize, verifyUploadContent, async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'File is required' });
  if (!req.file.mimetype.startsWith('video/')) {
    try { fs.unlinkSync(req.file.path); } catch { /* best-effort */ }
    return res.status(400).json({ error: 'ဗီဒီယိုဖိုင်သာ တင်နိုင်သည်' });
  }
  res.json({ video: `/uploads/video/${req.file.filename}` });
});

export default router;
