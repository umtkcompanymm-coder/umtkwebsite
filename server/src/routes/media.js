import { Router } from 'express';
import fs from 'fs';
import path from 'path';
import { query, q1, pool } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import { requirePerm } from '../lib/permissions.js';
import { upload, UPLOAD_DIR, KINDS, fixMojibake, imageToDbPayload, MAX_DB_PROPERTY_PHOTO, verifyUploadContent } from '../middleware/upload.js';
import { logActivity } from '../lib/audit.js';
import { makePhotoThumb, getLogoBuffer, applyPdfWatermark } from '../lib/images.js';
import { withUrlAll } from '../lib/media.js';

const router = Router();
router.use(requireAuth);

// ---- property media ----
router.post('/property/:propertyId', requirePerm('properties.edit', 'properties.create'), upload.array('files', 20), verifyUploadContent, async (req, res) => {
  const propertyId = parseInt(req.params.propertyId, 10);
  const prop = await q1('SELECT id FROM properties WHERE id = $1', [propertyId]);
  if (!prop) return res.status(404).json({ error: 'Property not found' });
  if (!req.files || !req.files.length) return res.status(400).json({ error: 'No files uploaded' });

  const saved = [];
  for (const f of req.files) {
    const kind = req.body.kind || (f.destination.includes('video') ? 'video' : f.destination.includes('document') ? 'document' : 'photo');
    // ပထမဆုံး ဓာတ်ပုံ ဖြစ်ပါက မူလပုံ အဖြစ် အလိုအလျောက် သတ်မှတ်ပေး (စာရင်း/ကတ်များတွင် ပြမည့်ပုံ)
    let isCover = false;
    if (kind === 'photo') {
      const cnt = await q1('SELECT COUNT(*)::int AS n FROM property_media WHERE property_id = $1 AND kind = $2', [propertyId, 'photo']);
      isCover = cnt.n === 0;
    }
    // ⚠️ Photo watermark ကို upload ချိန်တွင် ဖိုင်ထဲ မရိုက်တော့ပါ — မူရင်းပုံ သန့်သန့် သိမ်းသည်။
    // (Banner စသည်ဖြင့် cover-crop လုပ်သည့်အခါ logo ဖြတ်မခံရအောင်)
    // Logo ကို (၁) website ပုံပြချိန် client overlay အနေဖြင့် · (၂) download ချိန်တွင်
    // server /api/public/download-photo က ဖိုင်ထဲ ရိုက်သွင်း — နှစ်နေရာတွင် သက်ရောက်သည်။
    // Company Logo + Name Watermark — PDF ဖိုင်ဖြစ်လျှင် စာမျက်နှာတိုင်းတွင်
    // diagonal watermark (logo + company name) ထည့်ပေးသည် (forgery ကာကွယ်ရန်)
    // ဆက်တင်မှ pdf_watermark = '0' ထားလျှင် ပိတ်ထားနိုင်သည်
    if (kind === 'document' && /\.pdf$/i.test(f.originalname || '')) {
      const pdfWmRow = await q1(`SELECT value FROM settings WHERE key = 'pdf_watermark'`);
      if (!pdfWmRow || pdfWmRow.value !== '0') {
        const logoBuf = await getLogoBuffer();
        const brandRow = await q1(`SELECT value FROM settings WHERE key = 'company_name'`);
        const companyName = brandRow?.value || '';
        // watermark အား (opacity/font/spacing) — Admin ဆက်တင်မှ ချိန်နိုင် (မထားလျှင် ပိုခိုင်မာသော default)
        const wmRows = await Promise.all([
          q1(`SELECT value FROM settings WHERE key = 'pdf_watermark_opacity'`),
          q1(`SELECT value FROM settings WHERE key = 'pdf_watermark_font'`),
          q1(`SELECT value FROM settings WHERE key = 'pdf_watermark_spacing'`),
        ]);
        await applyPdfWatermark(f.path, logoBuf, companyName, {
          opacity: wmRows[0]?.value ? parseFloat(wmRows[0].value) : undefined,
          font: wmRows[1]?.value ? parseFloat(wmRows[1].value) : undefined,
          spacing: wmRows[2]?.value ? parseFloat(wmRows[2].value) : undefined,
        });
      }
    }
    // ဖိုင်ကို DB ထဲတွင်လည်း base64 သိမ်းသည် — Render ephemeral disk ပျောက်လျှင်လည်း ပြန်ကျွေးနိုင်ရန်
    // (avatar_data / photo pattern အတိုင်း — disk မရလျှင် property_media.data မှ ပြန်ကျွေးသည်)
    const { data } = kind === 'photo' ? imageToDbPayload(f, MAX_DB_PROPERTY_PHOTO) : (kind === 'document' ? imageToDbPayload(f, MAX_DB_PROPERTY_PHOTO) : { data: '' });
    const row = await q1(
      `INSERT INTO property_media (property_id, kind, filename, original_name, mime, size, caption, is_cover, data, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
      [propertyId, kind, f.filename, fixMojibake(f.originalname), f.mimetype, f.size, req.body.caption || '', isCover, data, req.user.id]
    );
    // ⚡ Performance — card/grid များတွင် မူရင်းပုံအရွယ်ပြည့် မဆွဲစေရန် WebP thumbnail ထုတ်သည်
    // (best-effort — မအောင်လျှင် client က မူရင်းပုံ ဆက်သုံးမည်)
    if (kind === 'photo') await makePhotoThumb(f.path, f.filename);
    saved.push(row);
  }
  await logActivity(req.user, 'upload_property_media', 'property', propertyId, { files: saved.length });
  // base64 (data) ကို response မှ ဖယ် — client က URL သာ သုံးသည် (payload မကြီးစေရန်)
  res.status(201).json({ media: saved.map(({ data, ...rest }) => ({ ...rest, url: `/uploads/${rest.kind}/${rest.filename}` })) });
});

router.delete('/property-media/:id', requirePerm('properties.edit', 'properties.create'), async (req, res) => {
  const row = await q1('SELECT * FROM property_media WHERE id = $1', [parseInt(req.params.id, 10)]);
  if (!row) return res.status(404).json({ error: 'Not found' });
  const filePath = path.join(UPLOAD_DIR, row.kind, row.filename);
  try { fs.unlinkSync(filePath); } catch {}
  await q1('DELETE FROM property_media WHERE id = $1', [row.id]);
  await logActivity(req.user, 'delete_property_media', 'property', row.property_id, { file: row.original_name });
  res.json({ ok: true });
});

router.patch('/property-media/:id', requirePerm('properties.edit', 'properties.create'), async (req, res) => {
  const row = await q1('UPDATE property_media SET caption = $1 WHERE id = $2 RETURNING *', [req.body?.caption || '', parseInt(req.params.id, 10)]);
  const { data, ...rest } = row || {};
  res.json({ media: rest });
});

// ဤဓာတ်ပုံ၏ "မူလပုံ ပြသပုံ" (cover focal point) ကို ချိန်ညှိရန် — object-position (x% y%) သိမ်းသည်။
// Portrait/Landscape ပုံနှစ်မျိုးလုံး Cover လှအောင် မြင်ချင်သည့် နေရာကို ရွေးနိုင်သည်
router.patch('/property-media/:id/cover-pos', requirePerm('properties.edit', 'properties.create'), async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const target = await q1('SELECT * FROM property_media WHERE id = $1 AND kind = $2', [id, 'photo']);
  if (!target) return res.status(404).json({ error: 'Photo not found' });
  const x = Math.max(0, Math.min(100, Number(req.body?.x)));
  const y = Math.max(0, Math.min(100, Number(req.body?.y)));
  if (isNaN(x) || isNaN(y)) return res.status(400).json({ error: 'x, y (0–100) လိုအပ်ပါသည်' });
  const updated = await q1(
    'UPDATE property_media SET cover_pos = $1 WHERE id = $2 RETURNING *',
    [`${x}% ${y}%`, id]
  );
  await logActivity(req.user, 'set_property_cover_pos', 'property', target.property_id, { file: target.original_name, pos: `${x}% ${y}%` });
  const { data, ...rest } = updated || {};
  res.json({ media: rest });
});

// ဤဓာတ်ပုံကို "မူလပုံ" (cover) အဖြစ် သတ်မှတ်ရန် — ထို အိမ်ခြံမြေ၏ အခြားပုံများ အားလုံးကို cover မဟုတ်တော့ပါ
router.patch('/property-media/:id/cover', requirePerm('properties.edit', 'properties.create'), async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const target = await q1('SELECT * FROM property_media WHERE id = $1 AND kind = $2', [id, 'photo']);
  if (!target) return res.status(404).json({ error: 'Photo not found' });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('UPDATE property_media SET is_cover = false WHERE property_id = $1 AND kind = $2', [target.property_id, 'photo']);
    const updated = (await client.query('UPDATE property_media SET is_cover = true WHERE id = $1 RETURNING *', [id])).rows[0];
    await client.query('COMMIT');
    await logActivity(req.user, 'set_property_cover', 'property', target.property_id, { file: target.original_name });
    const { data, ...rest } = updated || {};
    res.json({ media: rest });
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
});

// ---- transaction media ----
router.post('/transaction/:transactionId', requirePerm('transactions.edit'), upload.array('files', 20), verifyUploadContent, async (req, res) => {
  const txId = parseInt(req.params.transactionId, 10);
  const tx = await q1('SELECT id FROM transactions WHERE id = $1', [txId]);
  if (!tx) return res.status(404).json({ error: 'Transaction not found' });
  if (!req.files || !req.files.length) return res.status(400).json({ error: 'No files uploaded' });

  const saved = [];
  for (const f of req.files) {
    const kind = req.body.kind || 'document';
    const row = await q1(
      `INSERT INTO transaction_media (transaction_id, kind, filename, original_name, mime, size, caption, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
      [txId, kind, f.filename, f.originalname, f.mimetype, f.size, req.body.caption || '', req.user.id]
    );
    saved.push(row);
  }
  await logActivity(req.user, 'upload_transaction_media', 'transaction', txId, { files: saved.length });
  res.status(201).json({ media: saved });
});

router.delete('/transaction-media/:id', requirePerm('transactions.edit'), async (req, res) => {
  const row = await q1('SELECT * FROM transaction_media WHERE id = $1', [parseInt(req.params.id, 10)]);
  if (!row) return res.status(404).json({ error: 'Not found' });
  const filePath = path.join(UPLOAD_DIR, row.kind, row.filename);
  try { fs.unlinkSync(filePath); } catch {}
  await q1('DELETE FROM transaction_media WHERE id = $1', [row.id]);
  await logActivity(req.user, 'delete_transaction_media', 'transaction', row.transaction_id, { file: row.original_name });
  res.json({ ok: true });
});

router.get('/transaction/:transactionId', requirePerm('transactions.view'), async (req, res) => {
  const rows = await query('SELECT * FROM transaction_media WHERE transaction_id = $1 ORDER BY id', [parseInt(req.params.transactionId, 10)]);
  res.json({ media: withUrlAll(rows.rows) });
});

export default router;
