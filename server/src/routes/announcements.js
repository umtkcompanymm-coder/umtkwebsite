import { Router } from 'express';
import fs from 'fs';
import path from 'path';
import { query, q1 } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import { requirePerm } from '../lib/permissions.js';
import { upload, UPLOAD_DIR, verifyUploadContent, verifyUploadSize } from '../middleware/upload.js';
import { logActivity, diffFields } from '../lib/audit.js';
import { invalidatePublic } from '../lib/publicCache.js';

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
    `SELECT id, title, message, link, image, video, placement, sort_order, active, created_at, updated_at
     FROM announcements ORDER BY placement, sort_order, id DESC`);
  res.json({ items: rows.rows });
});

router.post('/', async (req, res) => {
  const b = req.body || {};
  if (!b.title || !String(b.title).trim()) return res.status(400).json({ error: 'ခေါင်းစဉ် ထည့်ရပါမည်' });
  const row = await q1(
    `INSERT INTO announcements (title, message, link, image, video, placement, sort_order, active, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
    [String(b.title).trim(), b.message || '', sanitizeLink(b.link), b.image || '', b.video || '',
     sanitizePlacement(b.placement),
     Math.max(0, parseInt(b.sort_order, 10) || 0), b.active !== false, req.user.id]
  );
  await logActivity(req.user, 'create_announcement', 'announcement', row.id, { title: row.title });
  invalidatePublic('announcements'); // website banner/news cache ကို ချက်ချင်း သက်တမ်းတိုး
  res.status(201).json({ announcement: row });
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
  res.json({ announcement: row });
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
