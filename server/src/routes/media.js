import { Router } from 'express';
import fs from 'fs';
import path from 'path';
import { query, q1, pool } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import { requirePerm, getEffectivePermissions } from '../lib/permissions.js';
import { isAdminRole } from '../../../shared/roles.js';
import { canWriteProperty } from '../lib/propertyOwnership.js';
import { upload, UPLOAD_DIR, KINDS, fixMojibake, imageToDbPayload, MAX_DB_PROPERTY_PHOTO, verifyUploadContent, verifyUploadSize } from '../middleware/upload.js';
import { logActivity } from '../lib/audit.js';
import { makePhotoThumb, getLogoBuffer, applyPdfWatermark } from '../lib/images.js';
import { withUrlAll } from '../lib/media.js';
import { sendServerError } from '../lib/httpError.js';
import { signDocumentUrl, verifyDocumentSignature, DEFAULT_TTL_MS } from '../lib/signedUrls.js';

const router = Router();

// 🔐 F-07 — document download (GET /document/:table/:id) သည် **signed URL** (`?sig=`) ပါလျှင်
// session မလို (URL သည် ယခင် sign endpoint တွင် login+ownership စစ်ပြီးမှ ထုတ်ပေးသော
// HMAC လက်မှတ်ဖြင့် ကိုယ်စားလှယ် ဖြစ်သည် — ၅ မိနစ် သက်တမ်း)။ အခြား endpoint အားလုံး requireAuth။
// 🔐 M-2 — bypass ကို document download route တစ်ခုတည်းသို့ ကန့်သတ် + `?sig=` ကို **verify မှသာ** ကျော်စေသည်
// (ယခင် — sig တစ်လုံးတည်း ပါလျှင် ရူတာတစ်ခုလုံး ခွင့်ပြုခံရသည် — route အသစ် ထပ်ထည့်မိပါက
// တိတ်တဆိတ် လူမဲ့ ဝင်ရောက်နိုင်သော အန္တရာယ် · audit M-2)
function authUnlessSigned(req, res, next) {
  const sig = req.query?.sig;
  // router.use() layer တွင် req.params မဖြည့်ရသေးသဖြင့် — path မှ ကိုယ်တိုင် ဖတ်ရမည်
  const m = sig ? /^(\/document\/(?:property_media|transaction_media|client_media)\/\d+)$/.exec(req.path || '') : null;
  if (m) {
    // sign endpoint က login+ownership စစ်ပြီးမှ ထုတ်ပေးသော HMAC — မမှန်/သက်တမ်းကုန်လျှင်
    // ဒီမှာပင် 401 ပြန်သည် (handler ရဲ့ 404 enumeration-blur ကို မထိခိုက်စေရန်)
    const parts = m[1].split('/'); // ['', 'document', table, id]
    const ok = verifyDocumentSignature(parts[2], parts[3], req.query.u, req.query.exp, sig);
    if (ok) return next();
    return res.status(401).json({ error: 'Signed URL မမှန်ပါ သို့မဟုတ် သက်တမ်းကုန်နေပါပြီ — login ပြီး sign ပြန်လုပ်ပါ' });
  }
  return requireAuth(req, res, next);
}
router.use(authUnlessSigned);

// ---- property media ----
// 🔐 ownership (2026-10-23) — multer က disk ပေါ် ရောက်မီ ပိုင်ရှင်စစ် — non-admin သည်
// ကိုယ့်ပိုင် property ၏ media ကိုသာ တင်/ပြင်/ဖျက်နိုင် (admin အဆင့် အားလုံး)
async function requireOwnedProperty(req, res, next) {
  const prop = await q1('SELECT id, owner_user_id FROM properties WHERE id = $1', [parseInt(req.params.propertyId, 10)]);
  if (!prop) return res.status(404).json({ error: 'Property not found' });
  if (!canWriteProperty(req.user, prop)) {
    return res.status(403).json({ error: 'ဤအိမ်ခြံမြေ၏ media များကို စီမံခွင့် မရှိပါ — ကိုယ့်ပိုင် အိမ်ခြံမြေ စာရင်းကိုသာ (admin က အားလုံး)' });
  }
  next();
}
router.post('/property/:propertyId', requirePerm('properties.edit', 'properties.create'), requireOwnedProperty, upload.array('files', 20), verifyUploadSize, verifyUploadContent, async (req, res) => {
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
    // ဖိုင်ကို DB ထဲတွင်လည်း base64 သိမ်းသည်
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
  const row = await q1(
    `SELECT m.*, p.owner_user_id FROM property_media m JOIN properties p ON p.id = m.property_id WHERE m.id = $1`,
    [parseInt(req.params.id, 10)]
  );
  if (!row) return res.status(404).json({ error: 'Not found' });
  // 🔐 ownership (2026-10-23) — ဖျက်မီ ပိုင်ရှင်စစ် (unlink မတိုင်မီ)
  if (!canWriteProperty(req.user, row)) {
    return res.status(403).json({ error: 'ဤ media ကို စီမံခွင့် မရှိပါ — ကိုယ့်ပိုင် အိမ်ခြံမြေ စာရင်းကိုသာ (admin က အားလုံး)' });
  }
  const filePath = path.join(UPLOAD_DIR, row.kind, row.filename);
  try { fs.unlinkSync(filePath); } catch {}
  await q1('DELETE FROM property_media WHERE id = $1', [row.id]);
  await logActivity(req.user, 'delete_property_media', 'property', row.property_id, { file: row.original_name });
  res.json({ ok: true });
});

router.patch('/property-media/:id', requirePerm('properties.edit', 'properties.create'), async (req, res) => {
  const id = parseInt(req.params.id, 10);
  // 🔐 ownership (2026-10-23) — ပြင်ဆင်မီ ပိုင်ရှင်စစ် (row မရှိပါက အောက်က UPDATE pass-through — ယခင်အတိုင်း)
  const chk = await q1(
    `SELECT m.id, p.owner_user_id FROM property_media m JOIN properties p ON p.id = m.property_id WHERE m.id = $1`,
    [id]
  );
  if (chk && !canWriteProperty(req.user, chk)) {
    return res.status(403).json({ error: 'ဤ media ကို ပြင်ဆင်ခွင့် မရှိပါ — ကိုယ့်ပိုင် အိမ်ခြံမြေ စာရင်းကိုသာ (admin က အားလုံး)' });
  }
  const row = await q1('UPDATE property_media SET caption = $1 WHERE id = $2 RETURNING *', [req.body?.caption || '', id]);
  const { data, ...rest } = row || {};
  res.json({ media: rest });
});

// ဤဓာတ်ပုံ၏ "မူလပုံ ပြသပုံ" (cover focal point + reframe zoom) ကို ချိန်ညှိရန်
//  · x, y  — object-position (0–100%) — landscape ဘောင်အတွင်း မြင်ချင်သည့် နေရာ
//  · zoom  — 1 = မူလ · 1–3 (transform: scale) — ဘောင်ခတ် (reframe) ချုံ့/ချဲ့
// Website hero/ကတ်များသည် object-position + scale ကို တွဲသုံး၍
// admin ချိန်ထားသည့် အတိုင်း (WYSIWYG) ပြမည်။
router.patch('/property-media/:id/cover-pos', requirePerm('properties.edit', 'properties.create'), async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const target = await q1(
    `SELECT m.*, p.owner_user_id FROM property_media m JOIN properties p ON p.id = m.property_id WHERE m.id = $1 AND m.kind = $2`,
    [id, 'photo']
  );
  if (!target) return res.status(404).json({ error: 'Photo not found' });
  // 🔐 ownership (2026-10-23) — ပိုင်ရှင်သာ ဖျိုး/zoom ပြင်နိုင်
  if (!canWriteProperty(req.user, target)) {
    return res.status(403).json({ error: 'ဤဓာတ်ပုံကို ပြင်ဆင်ခွင့် မရှိပါ — ကိုယ့်ပိုင် အိမ်ခြံမြေ စာရင်းကိုသာ (admin က အားလုံး)' });
  }
  const x = Math.max(0, Math.min(100, Number(req.body?.x)));
  const y = Math.max(0, Math.min(100, Number(req.body?.y)));
  if (isNaN(x) || isNaN(y)) return res.status(400).json({ error: 'x, y (0–100) လိုအပ်ပါသည်' });
  // zoom — မပို့လျှင် ရှိရင်းစွဲ တန်ဖိုး ထား (အဟောင်း client များ မကျိုးစေရန်)
  const rawZoom = req.body?.zoom;
  let zoom = target.cover_zoom == null ? 1 : Number(target.cover_zoom);
  if (rawZoom !== undefined && rawZoom !== null && rawZoom !== '') {
    const z = Number(rawZoom);
    if (!Number.isFinite(z)) return res.status(400).json({ error: 'zoom (1–3) မမှန်ပါ' });
    zoom = Math.max(1, Math.min(3, z));
  }
  zoom = Math.round(zoom * 100) / 100;
  const updated = await q1(
    'UPDATE property_media SET cover_pos = $1, cover_zoom = $2 WHERE id = $3 RETURNING *',
    [`${x}% ${y}%`, zoom, id]
  );
  await logActivity(req.user, 'set_property_cover_pos', 'property', target.property_id, { file: target.original_name, pos: `${x}% ${y}%`, zoom });
  const { data, ...rest } = updated || {};
  res.json({ media: rest });
});

// ဤဓာတ်ပုံကို "မူလပုံ" (cover) အဖြစ် သတ်မှတ်ရန် — ထို အိမ်ခြံမြေ၏ အခြားပုံများ အားလုံးကို cover မဟုတ်တော့ပါ
router.patch('/property-media/:id/cover', requirePerm('properties.edit', 'properties.create'), async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const target = await q1(
    `SELECT m.*, p.owner_user_id FROM property_media m JOIN properties p ON p.id = m.property_id WHERE m.id = $1 AND m.kind = $2`,
    [id, 'photo']
  );
  if (!target) return res.status(404).json({ error: 'Photo not found' });
  // 🔐 ownership (2026-10-23) — ပိုင်ရှင်/admin သာ cover ပြောင်းနိုင်
  if (!canWriteProperty(req.user, target)) {
    return res.status(403).json({ error: 'ဤဓာတ်ပုံကို ပြင်ဆင်ခွင့် မရှိပါ — ကိုယ့်ပိုင် အိမ်ခြံမြေ စာရင်းကိုသာ (admin က အားလုံး)' });
  }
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
router.post('/transaction/:transactionId', requirePerm('transactions.edit'), upload.array('files', 20), verifyUploadSize, verifyUploadContent, async (req, res) => {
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

// ============================================================
// 🔐 F-07 — Document private download — property/transaction/client document ဖိုင်များသည်
// ပိုင်ရှင်/ID scan (ပုဂ္ဂလိက အချက်အလက်) ဖြစ်သဖြင့် /uploads/document/* guard (index.js H-2+F-07)
// က login + ownership/permission စစ်ပြီးမှ ကျွေးသည်။
//
// ဤ route သည် agent portal UI အတွက် **media id ဖြင့်** ရယူနိုင်သော API ဖြစ်သည် —
// (uploads static သည် filename ဖြင့်သာ — agent portal တွင် filename မပါသော media row များ ရှိနိုင်)
//
// Authz (deny-by-default):
//  · admin → အားလုံး
//  · property document → property ၏ owner_user_id (သို့) properties.view/edit/create perm
//  · transaction document → transactions.view/edit perm (သို့) ပိုင်ရှင် agent (t.created_by / client.assigned_to)
//  · client document → clients.view perm (သို့) ပိုင်ရှင် agent (clients.assigned_to)
//  · customer role / ခွင့်ပြုချက်မဲ့ → 404 (enumeration မပေါက်စေရန် 403 အစား 404)
//
// Signed URL path — `?u=&exp=&sig=` ပါလာလျှင် session အစား HMAC signature ကို စစ်သည်
// (login ပြီး user က /document/:table/:id/sign မှ ၅ မိနစ် သက်တမ်း URL ရယူ၍ iframe/window.open သုံးရန်)
// ============================================================
async function docAllowed(table, row, u, effectivePerms) {
  if (isAdminRole(u.role)) return true;
  if (table === 'property_media') {
    const p = await q1('SELECT owner_user_id FROM properties WHERE id = $1', [row.property_id]);
    const hasPerm = ['properties.view', 'properties.edit', 'properties.create'].some((perm) => (effectivePerms || []).includes(perm));
    return hasPerm || (p && p.owner_user_id === u.id);
  }
  if (table === 'transaction_media') {
    const t = await q1(
      `SELECT t.created_by, c.assigned_to FROM transactions t
       LEFT JOIN clients c ON c.id = t.client_id WHERE t.id = $1`, [row.transaction_id]
    );
    const hasPerm = ['transactions.view', 'transactions.edit'].some((perm) => (effectivePerms || []).includes(perm));
    return hasPerm || (t && (t.created_by === u.id || t.assigned_to === u.id));
  }
  if (table === 'client_media') {
    const c = await q1('SELECT assigned_to FROM clients WHERE id = $1', [row.client_id]);
    return (effectivePerms || []).includes('clients.view') || (c && c.assigned_to === u.id);
  }
  return false;
}

// 🔐 Signed URL ဖန်တီး — login ပြီးသား user က ကိုယ်ပိုင်/ကြည့်ခွင့်ရှိသော document အတွက်
// ၅ မိနစ် သက်တမ်းရှိ download URL ရယူသည် (iframe preview / window.open / <a download> သုံးရန်)
router.get('/document/:table/:id/sign', async (req, res) => {
  try {
    const { table } = req.params;
    const id = parseInt(req.params.id, 10);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'Invalid id' });
    if (!['property_media', 'transaction_media', 'client_media'].includes(table)) {
      return res.status(400).json({ error: 'Invalid table' });
    }
    const row = await q1(`SELECT * FROM ${table} WHERE id = $1`, [id]);
    if (!row || row.kind !== 'document') return res.status(404).json({ error: 'Not found' });
    req.effectivePermissions = await getEffectivePermissions(req.user.id);
    const ok = await docAllowed(table, row, req.user, req.effectivePermissions);
    if (!ok) return res.status(404).json({ error: 'Not found' });
    const ttl = Math.min(Number(req.query.ttl) || DEFAULT_TTL_MS, 15 * 60 * 1000);
    const { url, expiresAt } = signDocumentUrl(table, id, req.user.id, ttl);
    await logActivity(req.user, 'sign_document_url', table === 'property_media' ? 'property' : table === 'transaction_media' ? 'transaction' : 'client', row.property_id ?? row.transaction_id ?? row.client_id ?? null, { file: row.original_name, expires_at: new Date(expiresAt).toISOString() });
    res.json({ url, expires_at: new Date(expiresAt).toISOString() });
  } catch (e) {
    return sendServerError(res, e, 'document-sign');
  }
});

router.get('/document/:table/:id', async (req, res) => {
  try {
    const { table } = req.params;
    const id = parseInt(req.params.id, 10);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'Invalid id' });
    if (!['property_media', 'transaction_media', 'client_media'].includes(table)) {
      return res.status(400).json({ error: 'Invalid table' });
    }
    const row = await q1(`SELECT * FROM ${table} WHERE id = $1`, [id]);
    if (!row || row.kind !== 'document') return res.status(404).json({ error: 'Not found' });

    const u = req.user;
    let allowed = false;
    // 🔐 Signed URL path — `?u=&exp=&sig=` ပါလာလျှင် HMAC signature + expiry ကို အရင် စစ်သည်။
    // signature မှန်လျှင် session/ownership ပြန်မစစ်ဘဲ ကျွေးသည် (sign endpoint က ownership စစ်ပြီးသား —
    // JWT_SECRET ဖြင့် လက်မှတ်ထိုးထားသဖြင့် တံဆိပ်မကိုက်ပါက ပယ်မည်)။
    const signed = verifyDocumentSignature(table, id, req.query.u, req.query.exp, req.query.sig);
    if (signed) {
      allowed = true;
    } else if (u) {
      // session path — requirePerm ကျော်၍ တိုက်ရိုက် handler ဖြစ်သဖြင့် effective permissions ကို ကိုယ်တိုင် ဆွဲ
      req.effectivePermissions = await getEffectivePermissions(u.id);
      allowed = await docAllowed(table, row, u, req.effectivePermissions);
    }
    // u မရှိ (sig ပါသော်လည်း မမှန် — tampered/expired) → allowed=false → 404 အောက်တွင်
    if (!allowed) return res.status(404).json({ error: 'Not found' }); // enumeration မပေါက်စေရန် 404 (403 မဟုတ်)

    const filePath = path.join(UPLOAD_DIR, row.kind, row.filename);
    if (!fs.existsSync(filePath)) return res.status(404).json({ error: 'File missing' });
    await logActivity(u, 'download_document', table === 'property_media' ? 'property' : table === 'transaction_media' ? 'transaction' : 'client', row.property_id ?? row.transaction_id ?? row.client_id ?? null, { file: row.original_name });
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', `attachment; filename="${(row.original_name || row.filename).replace(/[\r\n"\\]/g, '_')}"`);
    if (row.mime && /^[-\w.+]+\/[-\w.+]+$/.test(row.mime)) res.setHeader('Content-Type', row.mime);
    fs.createReadStream(filePath).pipe(res);
  } catch (e) {
    return sendServerError(res, e, 'document-download');
  }
});

export default router;
