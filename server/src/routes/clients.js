import { Router } from 'express';
import fs from 'fs';
import path from 'path';
import { query, q1 } from '../db.js';
import { getSetting } from '../lib/settings.js';
import { requireAuth } from '../middleware/auth.js';
import { requirePerm } from '../lib/permissions.js';
import { logActivity, diffFields } from '../lib/audit.js';
import { upload, UPLOAD_DIR, fixMojibake, imageToDbPayload, verifyUploadContent, verifyUploadSize } from '../middleware/upload.js';
import { withUrlAll, PHOTOS_COL, COVER_POS_COL, COVER_ZOOM_COL } from '../lib/media.js';
import { XLSX_MIME, xlsxFile } from '../lib/excel.js';
import { buildBrandedPdfFile, pdfPageOptions } from '../lib/pdf.js';
import { safeUnlink, streamFileAndDelete } from '../lib/tempArtifacts.js';
import { getSmtpConfig, sendMail, escapeHtml } from '../lib/mail.js';

const router = Router();
router.use(requireAuth);

const CLIENT_FIELDS = [
  'name', 'phone', 'email', 'type', 'status', 'budget_min', 'budget_max',
  'preferred_townships', 'preferred_types', 'lead_source', 'assigned_to',
  'address', 'notes', 'tags', 'is_active',
  'agent_name', 'agent_phone',
];

function pickClient(body) {
  const out = {};
  for (const f of CLIENT_FIELDS) {
    if (body[f] !== undefined) out[f] = body[f];
  }
  // normalize types
  for (const f of ['budget_min', 'budget_max']) {
    if (out[f] !== undefined && out[f] !== null && out[f] !== '') out[f] = parseFloat(out[f]) || null;
  }
  for (const f of ['preferred_townships', 'preferred_types', 'tags']) {
    if (out[f] !== undefined && typeof out[f] === 'string') {
      out[f] = out[f].split(',').map((s) => s.trim()).filter(Boolean);
    }
  }
  if (out.assigned_to === '' || out.assigned_to === 'none') out.assigned_to = null;
  if (out.assigned_to !== undefined && out.assigned_to !== null) {
    const n = parseInt(out.assigned_to, 10);
    out.assigned_to = isNaN(n) ? null : n;
  }
  return out;
}

// ---------------- LIST ---------------- */
router.get('/', requirePerm('clients.view'), async (req, res) => {
  const { q, type, status, lead_source, assigned_to, page = 1, per_page = 20 } = req.query;
  const where = ['1=1'];
  const params = [];
  if (q) { where.push(`(c.name ILIKE $${params.length+1} OR c.phone ILIKE $${params.length+1} OR c.email ILIKE $${params.length+1} OR c.address ILIKE $${params.length+1} OR EXISTS (SELECT 1 FROM unnest(c.tags) t WHERE t ILIKE $${params.length+1}))`); params.push(`%${q}%`); }
  if (type) { where.push(`c.type = $${params.length+1}`); params.push(type); }
  if (status) { where.push(`c.status = $${params.length+1}`); params.push(status); }
  if (lead_source) { where.push(`c.lead_source = $${params.length+1}`); params.push(lead_source); }
  if (assigned_to) { where.push(`c.assigned_to = $${params.length+1}`); params.push(parseInt(assigned_to, 10)); }
  const limit = Math.min(parseInt(per_page, 10) || 20, 100);
  const offset = (Math.max(parseInt(page, 10) || 1, 1) - 1) * limit;
  const count = await q1(`SELECT COUNT(*)::int AS n FROM clients c WHERE ${where.join(' AND ')}`, params);
  const rows = await query(
    `SELECT c.*, u.full_name AS assigned_name,
       (SELECT COUNT(*)::int FROM transactions t WHERE t.client_id = c.id) AS transaction_count,
       (SELECT COUNT(*)::int FROM follow_ups f WHERE f.client_id = c.id AND f.status = 'pending') AS pending_followups,
       (SELECT '/uploads/photo/' || m.filename FROM client_media m
         WHERE m.client_id = c.id AND m.kind = 'photo'
         ORDER BY m.id DESC LIMIT 1) AS photo
     FROM clients c
     LEFT JOIN users u ON u.id = c.assigned_to
     WHERE ${where.join(' AND ')}
     ORDER BY c.updated_at DESC LIMIT $${params.length+1} OFFSET $${params.length+2}`,
    [...params, limit, offset]
  );
  res.json({ total: count.n, page: parseInt(page, 10) || 1, per_page: limit, items: rows.rows });
});

// ---------------- DUPLICATES (ဖုန်း/အီးမေးလ် ပွားနေသော Client) ----------------
router.get('/duplicates', requirePerm('clients.view'), async (req, res) => {
  const rows = await query(
    `SELECT * FROM (
       SELECT c.*, COUNT(*) OVER (PARTITION BY COALESCE(NULLIF(phone,''), NULLIF(email,''), name))::int AS dup_cnt,
              (SELECT COUNT(*)::int FROM clients x WHERE x.phone <> '' AND x.phone = c.phone) AS phone_cnt
       FROM clients c
     ) t
     WHERE dup_cnt > 1 OR phone_cnt > 1
     ORDER BY COALESCE(phone, email, name), id`);
  res.json({ items: rows.rows });
});

// ---------------- CRM STATS (Dashboard အကျဉ်းချုပ်) ----------------
router.get('/stats', requirePerm('clients.view'), async (req, res) => {
  const now = new Date();
  const ym = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  // round-trip နှေးခြင်းကို လျှော့ရန် — query ၃ ခု parallel ပြေးသည်
  const [rows, newThisMonthRow, avgBudgetRow] = await Promise.all([
    query(`SELECT status, COUNT(*)::int AS n FROM clients WHERE is_active = true GROUP BY status`),
    q1(
      `SELECT COUNT(*)::int AS n FROM clients WHERE is_active = true AND TO_CHAR(created_at, 'YYYY-MM') = $1`, [ym]),
    q1(
      `SELECT COALESCE(AVG((budget_min + budget_max) / 2), 0)::numeric(15,0) AS avg FROM clients
       WHERE is_active = true AND budget_min IS NOT NULL AND budget_max IS NOT NULL`),
  ]);
  const byStatus = {};
  for (const r of rows.rows) byStatus[r.status || 'new'] = r.n;
  const total = rows.rows.reduce((a, r) => a + r.n, 0);
  const newThisMonth = newThisMonthRow.n;
  const won = byStatus.won || 0;
  const lost = byStatus.lost || 0;
  // conversion rate — အောင်မြင်သော ဆိုင်းထဲက အချိုး (won / (won + lost + negotiating) * 100)
  const pipeline = (byStatus.new || 0) + (byStatus.interested || 0) + (byStatus.negotiating || 0);
  const conversion = pipeline + won > 0 ? Math.round((won / (pipeline + won)) * 100) : 0;
  const avgBudget = avgBudgetRow.avg;
  res.json({
    total, new_this_month: newThisMonth, won, lost, pipeline,
    by_status: byStatus, conversion_pct: conversion, avg_budget: Number(avgBudget),
  });
});

// ---------------- EXPORT (Excel) ----------------
router.get('/export', requirePerm('clients.export'), async (req, res) => {
  const { q, type, status } = req.query;
  const where = ['1=1'];
  const params = [];
  if (q) { where.push(`(c.name ILIKE $${params.length+1} OR c.phone ILIKE $${params.length+1} OR c.email ILIKE $${params.length+1})`); params.push(`%${q}%`); }
  if (type) { where.push(`c.type = $${params.length+1}`); params.push(type); }
  if (status) { where.push(`c.status = $${params.length+1}`); params.push(status); }
  const rows = await query(
    `SELECT c.*, u.full_name AS assigned_name,
       (SELECT COUNT(*)::int FROM transactions t WHERE t.client_id = c.id) AS transaction_count,
       (SELECT COUNT(*)::int FROM follow_ups f WHERE f.client_id = c.id AND f.status = 'pending') AS pending_followups
     FROM clients c LEFT JOIN users u ON u.id = c.assigned_to
     WHERE ${where.join(' AND ')} ORDER BY c.id`, params);
  const labels = { buyer: 'ဝယ်သူ', seller: 'ရောင်းသူ', renter: 'ငှားသူ', landlord: 'အိမ်ရှင်', both: 'နှစ်မျိုးလုံး' };
  const statusLabels = { new: 'အသစ်', interested: 'စိတ်ဝင်စား', negotiating: 'ညှိနှိုင်းနေ', won: 'အောင်မြင်', lost: 'ပျက်ကွက်' };
  const data = rows.rows.map((r) => ({
    name: r.name, phone: r.phone, email: r.email,
    type: labels[r.type] || r.type, status: statusLabels[r.status] || r.status,
    budget_min: r.budget_min, budget_max: r.budget_max,
    preferred_townships: (r.preferred_townships || []).join(', '),
    preferred_types: (r.preferred_types || []).join(', '),
    lead_source: r.lead_source, assigned: r.assigned_name || '',
    address: r.address, tags: (r.tags || []).join(', '),
    transaction_count: r.transaction_count, pending_followups: r.pending_followups,
    notes: r.notes, created_at: r.created_at,
  }));
  // disk ပေါ် ရေးပြီး stream ပို့သည် — xlsx buffer ကို RAM ထဲ မစု (ပို့ပြီးချင်း ဖျက်သည်)
  const xlsxPath = await xlsxFile({ sheets: [{ name: 'Clients', rows: data }] });
  await streamFileAndDelete(res, xlsxPath, { filename: `clients_export_${Date.now()}.xlsx`, contentType: XLSX_MIME });
});

// ---------------- CLIENTS PDF / EMAIL (ဒေါင်းလုဒ် + email — export နှင့် တူညီသော filter) ----------------
const CLIENT_TYPE_L = { buyer: 'ဝယ်သူ', seller: 'ရောင်းသူ', renter: 'ငှားသူ', landlord: 'အိမ်ရှင်', both: 'နှစ်မျိုးလုံး' };
const CLIENT_STATUS_L = { new: 'အသစ်', interested: 'စိတ်ဝင်စား', negotiating: 'ညှိနှိုင်းနေ', won: 'အောင်မြင်', lost: 'ပျက်ကွက်' };
const fmtD = (d) => (d ? new Date(d).toISOString().slice(0, 10) : '—');

async function buildClientsPdf(src, user) {
  const { q, type, status } = src;
  const where = ['1=1'];
  const params = [];
  if (q) { where.push(`(c.name ILIKE $${params.length + 1} OR c.phone ILIKE $${params.length + 1} OR c.email ILIKE $${params.length + 1})`); params.push(`%${q}%`); }
  if (type) { where.push(`c.type = $${params.length + 1}`); params.push(type); }
  if (status) { where.push(`c.status = $${params.length + 1}`); params.push(status); }
  const rows = await query(
    `SELECT c.*, u.full_name AS assigned_name,
       (SELECT COUNT(*)::int FROM transactions t WHERE t.client_id = c.id) AS transaction_count,
       (SELECT COUNT(*)::int FROM follow_ups f WHERE f.client_id = c.id AND f.status = 'pending') AS pending_followups
     FROM clients c LEFT JOIN users u ON u.id = c.assigned_to
     WHERE ${where.join(' AND ')} ORDER BY c.id`, params);
  // branding (ကုမ္ပဏီ/logo/ငွေယူနစ်) ကို buildBrandedPdfFile က တစ်ခါတည်း ဆွဲပေးသည်
  // PDF ကို disk ပေါ်သို့ တိုက်ရိုက် ရေးသည် — RAM ထဲ buffer မစု (caller က ဖျက်ရမည်)
  const pdfPath = await buildBrandedPdfFile({
    ...pdfPageOptions(src), // ?format=Legal&landscape=1 — မပေးလျှင် A4 · Portrait
    title: 'Client CRM စာရင်း',
    subtitle: `စုစုပေါင်း ${rows.rows.length} ဦး`,
    user: user.full_name || user.username,
    generatedAt: new Date(),
    columns: [
      { header: '#', width: 24, key: 'no', align: 'center' },
      { header: 'အမည်', width: 110, key: 'name' },
      { header: 'ဖုန်း', width: 88, key: 'phone' },
      { header: 'အီးမေးလ်', width: 110, key: 'email' },
      { header: 'အမျိုးအစား', width: 56, key: 'type', align: 'center' },
      { header: 'အခြေအနေ', width: 64, key: 'status', align: 'center' },
      { header: 'ဘတ်ဂျက်', width: 80, key: 'budget', align: 'right' },
      { header: 'တာဝန်ခံ', width: 90, key: 'assigned' },
      { header: 'အရောင်းအဝယ်', width: 46, key: 'transaction_count', align: 'center' },
      { header: 'Follow-up ကျန်', width: 54, key: 'pending_followups', align: 'center' },
      { header: 'ထည့်သွင်းရက်', width: 58, key: 'created_at', align: 'center' },
    ],
    rows: rows.rows.map((r, i) => ({
      no: i + 1,
      name: r.name || '—',
      phone: r.phone || '—',
      email: r.email || '—',
      type: CLIENT_TYPE_L[r.type] || r.type || '—',
      status: CLIENT_STATUS_L[r.status] || r.status || '—',
      budget: r.budget_min != null || r.budget_max != null
        ? [r.budget_min, r.budget_max].filter((v) => v != null).map((v) => Number(v).toLocaleString()).join(' – ')
        : '—',
      assigned: r.assigned_name || '—',
      transaction_count: r.transaction_count || 0,
      pending_followups: r.pending_followups || 0,
      created_at: fmtD(r.created_at),
    })),
    totals: [{ col: 0, label: `စုစုပေါင်း ${rows.rows.length} ဦး` }],
  });
  return { path: pdfPath, rows };
}

router.get('/export/pdf', requirePerm('clients.export'), async (req, res) => {
  const { path: pdfPath } = await buildClientsPdf(req.query, req.user);
  // disk မှ stream ပို့ပြီး ပို့ပြီးချင်း ဖျက်သည် (client ကြားဖြတ်ရပ်လည်း ဖျက်သည်)
  await streamFileAndDelete(res, pdfPath, { filename: `clients_${Date.now()}.pdf`, contentType: 'application/pdf' });
});

router.post('/email', requirePerm('clients.export'), async (req, res) => {
  const { q, type, status, recipient, format, landscape } = req.body || {};
  const cfg = await getSmtpConfig();
  if (!cfg) return res.status(400).json({ error: 'SMTP မဖွင့်ရသေးပါ — Administration → ဆက်တင်မှ အီးမေးလ် ဖွင့်ပါ' });
  const to = String(recipient || '').trim() || cfg.auth.user;
  if (!to) return res.status(400).json({ error: 'လက်ခံမည့် email ထည့်ပါ' });
  const { path: pdfPath, rows } = await buildClientsPdf({ q, type, status, format, landscape }, req.user);
  const company = (await getSetting('company_name')) || 'အိမ်ခြံမြေစနစ်';
  try {
    await sendMail(cfg, {
      to,
      subject: `🤝 Client CRM စာရင်း — ${company} (${rows.rows.length} ဦး)`,
      html: `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden">
        <div style="background:#14532d;color:#fff;padding:16px 22px"><b>🤝 ${escapeHtml(company)} — Client CRM စာရင်း</b></div>
        <div style="padding:20px">
          <p style="margin-top:0">Client စုစုပေါင်း: <b>${rows.rows.length} ဦး</b> — အမည်၊ ဖုန်း၊ အမျိုးအစား၊ အခြေအနေ၊ ဘတ်ဂျက်၊ Follow-up များ ပါဝင်သော PDF ကို ဖိုင်တွဲ (attachment) တွင် ပူးတွဲထားပါသည်။</p>
        </div>
        <div style="background:#f8fafc;padding:10px 22px;color:#64748b;font-size:12px">${escapeHtml(req.user.full_name || req.user.username)} မှ ${new Date().toLocaleString()} တွင် ပို့လိုက်ပါသည်။</div>
      </div>`,
      // content (buffer) မဟုတ်တော့ဘဲ path — nodemailer က disk မှ တိုက်ရိုက် stream ဖတ်သည်
      attachments: [{ filename: `clients_${Date.now()}.pdf`, path: pdfPath }],
    });
    res.json({ ok: true, message: `Client စာရင်း PDF ကို ${to} သို့ ပို့ပြီးပါပြီ` });
  } catch (e) {
    res.status(400).json({ error: `Email ပို့၍မရပါ: ${e.message}` });
  } finally {
    safeUnlink(pdfPath); // ပို့ပြီး/ကျပြီးချင်း temp PDF ကို ဖျက်သည်
  }
});

// ---------------- ASSIGNEES (ပိုင်ဆိုင်သူ ရွေးရန် user စာရင်း) — /:id မတိုင်မီ ထားရန် ----------------
router.get('/assignees', requirePerm('clients.edit'), async (req, res) => {
  const rows = await query(`SELECT id, username, full_name FROM users WHERE active = true ORDER BY full_name`);
  res.json({ items: rows.rows });
});

// ---------------- GET ONE (အသေးစိတ် + match + notes + media) ----------------
router.get('/:id', requirePerm('clients.view'), async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const client = await q1(
    `SELECT c.*, u.full_name AS assigned_name, u.email AS assigned_email
     FROM clients c LEFT JOIN users u ON u.id = c.assigned_to WHERE c.id = $1`, [id]);
  if (!client) return res.status(404).json({ error: 'Client not found' });
  const transactions = (await query(
    `SELECT t.*, p.title AS property_title, p.code AS property_code, u.full_name AS creator_name
     FROM transactions t LEFT JOIN properties p ON p.id=t.property_id LEFT JOIN users u ON u.id=t.created_by
     WHERE t.client_id = $1 ORDER BY t.deal_date DESC NULLS LAST`, [id])).rows;
  const followUps = (await query(
    `SELECT f.*, p.title AS property_title, au.full_name AS assigned_name, au.username AS assigned_username
     FROM follow_ups f
     LEFT JOIN properties p ON p.id=f.property_id
     LEFT JOIN users au ON au.id = f.assigned_to
     WHERE f.client_id = $1 ORDER BY f.due_date NULLS LAST, f.id DESC`, [id])).rows;
  const notes = (await query(
    `SELECT n.*, u.full_name AS creator_name FROM client_notes n LEFT JOIN users u ON u.id=n.created_by
     WHERE n.client_id = $1 ORDER BY n.created_at DESC LIMIT 100`, [id])).rows;
  const media = withUrlAll((await query(
    `SELECT m.*, u.full_name AS creator_name FROM client_media m LEFT JOIN users u ON u.id=m.created_by
     WHERE m.client_id = $1 ORDER BY m.id DESC`, [id])).rows);
  const inquiries = (await query(
    `SELECT i.id, i.property_id, i.status, i.created_at, p.title AS property_title, p.code AS property_code
     FROM inquiries i LEFT JOIN properties p ON p.id=i.property_id
     WHERE i.client_id = $1 ORDER BY i.created_at DESC LIMIT 20`, [id])).rows;

  // ---- Match — ဤ Client ၏ ဦးစားပေးအချက်အလက်နှင့် ကိုက်ညီသော အိမ်ခြံမြေများ ----
  const matches = [];
  const types = client.preferred_types || [];
  const townships = client.preferred_townships || [];
  if ((client.budget_min || client.budget_max) || types.length || townships.length) {
    const w = [`p.is_active = true`, `p.status = 'available'`, `(p.currency = 'MMK' OR p.currency IS NULL OR p.currency = '')`];
    const ps = [];
    // ဈေး — MMK (သိန်းတန်ဖိုး ထည့်ထားလျှင် သိန်း → ကျပ် ပြောင်း: budget = သိန်း × 100,000)
    const min = client.budget_min ? client.budget_min * 100000 : null;
    const max = client.budget_max ? client.budget_max * 100000 : null;
    if (min) { w.push(`COALESCE(p.price, 0) >= $${ps.length+1}`); ps.push(min); }
    if (max) { w.push(`COALESCE(p.price, 0) <= $${ps.length+1}`); ps.push(max); }
    if (types.length) { w.push(`p.type = ANY($${ps.length+1}::text[])`); ps.push(types); }
    if (townships.length) { w.push(`p.township = ANY($${ps.length+1}::text[])`); ps.push(townships); }
    const rows = await query(
      `SELECT p.id, p.code, p.title, p.type, p.purpose, p.price, p.rent_price, p.currency,
         p.township, p.region, p.polygon_area_acres, p.updated_at,
         (SELECT ${PHOTOS_COL('m')} FROM property_media m WHERE m.property_id = p.id AND m.kind='photo') AS photos,
         ${COVER_POS_COL()} AS cover_pos, ${COVER_ZOOM_COL()} AS cover_zoom
       FROM properties p WHERE ${w.join(' AND ')} ORDER BY p.updated_at DESC LIMIT 12`, ps);
    matches.push(...rows.rows);
  }

  res.json({ client, transactions, follow_ups: followUps, notes, media, inquiries, matches });
});

// ---------------- CREATE ----------------
router.post('/', requirePerm('clients.create'), async (req, res) => {
  const b = pickClient(req.body || {});
  if (!b.name) return res.status(400).json({ error: 'အမည် ထည့်ရပါမည်' });
  const row = await q1(
    `INSERT INTO clients (name, phone, email, type, status, budget_min, budget_max, preferred_townships,
       preferred_types, lead_source, assigned_to, address, notes, tags, agent_name, agent_phone, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17) RETURNING *`,
    [b.name, b.phone || '', b.email || '', b.type || 'buyer', b.status || 'new',
     b.budget_min ?? null, b.budget_max ?? null, b.preferred_townships || [], b.preferred_types || [],
     b.lead_source || '', b.assigned_to ?? null, b.address || '', b.notes || '',
     Array.isArray(b.tags) ? b.tags : [], b.agent_name || '', b.agent_phone || '', req.user.id]
  );
  await logActivity(req.user, 'create_client', 'client', row.id, { name: row.name });
  res.status(201).json({ client: row });
});

// ---------------- UPDATE ----------------
router.put('/:id', requirePerm('clients.edit'), async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const b = pickClient(req.body || {});
  const old = await q1('SELECT * FROM clients WHERE id = $1', [id]);
  if (!old) return res.status(404).json({ error: 'Client not found' });
  const sets = [];
  const params = [];
  for (const f of CLIENT_FIELDS) {
    if (b[f] !== undefined) { params.push(b[f]); sets.push(`${f} = $${params.length}`); }
  }
  if (!sets.length) return res.json({ client: old });
  params.push(id);
  const row = await q1(`UPDATE clients SET ${sets.join(', ')}, updated_at = now() WHERE id = $${params.length} RETURNING *`, params);
  const changed = diffFields(old || {}, b, CLIENT_FIELDS);
  await logActivity(req.user, 'update_client', 'client', id, { name: row.name, changed });
  res.json({ client: row });
});

// ---------------- DELETE ----------------
router.delete('/:id', requirePerm('clients.delete'), async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const row = await q1('SELECT * FROM clients WHERE id = $1', [id]);
  if (!row) return res.status(404).json({ error: 'Client not found' });
  await q1('DELETE FROM clients WHERE id = $1', [id]);
  await logActivity(req.user, 'delete_client', 'client', id, { name: row.name });
  res.json({ ok: true });
});

// ---------------- COMMUNICATION LOG (client_notes) ----------------
router.post('/:id/notes', requirePerm('clients.edit'), async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const b = req.body || {};
  if (!b.note || !String(b.note).trim()) return res.status(400).json({ error: 'မှတ်တမ်း ထည့်ပါ' });
  const row = await q1(
    `INSERT INTO client_notes (client_id, kind, note, created_by) VALUES ($1,$2,$3,$4) RETURNING *`,
    [id, b.kind || 'note', String(b.note).trim(), req.user.id]
  );
  const full = await q1(
    `SELECT n.*, u.full_name AS creator_name FROM client_notes n LEFT JOIN users u ON u.id=n.created_by WHERE n.id = $1`, [row.id]);
  await logActivity(req.user, 'add_client_note', 'client', id, { kind: row.kind });
  res.status(201).json({ note: full });
});

router.delete('/notes/:noteId', requirePerm('clients.edit'), async (req, res) => {
  await q1('DELETE FROM client_notes WHERE id = $1', [parseInt(req.params.noteId, 10)]);
  res.json({ ok: true });
});

// ---------------- CLIENT MEDIA (attachments) ----------------
router.post('/:id/media', requirePerm('clients.edit'), upload.array('files', 10), verifyUploadSize, verifyUploadContent, async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const client = await q1('SELECT id FROM clients WHERE id = $1', [id]);
  if (!client) return res.status(404).json({ error: 'Client not found' });
  if (!req.files || !req.files.length) return res.status(400).json({ error: 'No files uploaded' });
  const saved = [];
  let photoPayload = null;
  for (const f of req.files) {
    const kind = req.body.kind || (f.destination.includes('video') ? 'video' : f.destination.includes('document') ? 'document' : 'photo');
    const row = await q1(
      `INSERT INTO client_media (client_id, kind, filename, original_name, mime, size, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
      [id, kind, f.filename, fixMojibake(f.originalname), f.mime, f.size, req.user.id]
    );
    saved.push(row);
    // ပုံကို DB ထဲတွင်လည်း base64 သိမ်းသည်
    if (kind === 'photo' && !photoPayload) photoPayload = imageToDbPayload(f);
  }
  // ပုံအသစ်တင်လျှင် clients.avatar/avatar_data ကို နောက်ဆုံးပုံဖြင့် sync လုပ်သည်
  if (photoPayload) {
    const photo = saved.find((m) => m.kind === 'photo');
    await q1(`UPDATE clients SET avatar = $1, avatar_data = $2, avatar_mime = $3 WHERE id = $4`,
      [`/uploads/photo/${photo.filename}`, photoPayload.data, photoPayload.mime, id]);
  }
  // photo ပုံအသစ် တင်တိုင်း — ယခင်ဟောင်း photo များကို ဖျက်သည် (DB + ဖိုင်) — data မစုမိရန်
  if (saved.some((m) => m.kind === 'photo')) {
    const newIds = saved.filter((m) => m.kind === 'photo').map((m) => m.id);
    const olds = await query(
      `SELECT * FROM client_media WHERE client_id = $1 AND kind = 'photo' AND id <> ALL($2::int[])`,
      [id, newIds]
    );
    for (const o of olds.rows) {
      try { fs.unlinkSync(path.join(UPLOAD_DIR, o.kind, o.filename)); } catch {}
    }
    if (olds.rows.length) {
      await query(
        `DELETE FROM client_media WHERE id = ANY($1::int[])`,
        [olds.rows.map((o) => o.id)]
      );
    }
  }
  await logActivity(req.user, 'upload_client_media', 'client', id, { files: saved.length });
  res.status(201).json({ media: saved });
});

router.delete('/media/:mediaId', requirePerm('clients.edit'), async (req, res) => {
  const row = await q1('SELECT * FROM client_media WHERE id = $1', [parseInt(req.params.mediaId, 10)]);
  if (!row) return res.status(404).json({ error: 'Not found' });
  const filePath = path.join(UPLOAD_DIR, row.kind, row.filename);
  try { fs.unlinkSync(filePath); } catch {}
  await q1('DELETE FROM client_media WHERE id = $1', [row.id]);
  // ကိုယ်ပိုင်ပုံ (photo) ဖျက်လျှင် clients.avatar/avatar_data ကိုပါ ရှင်းသည်
  if (row.kind === 'photo') {
    await q1(`UPDATE clients SET avatar = '', avatar_data = '', avatar_mime = '' WHERE id = $1`, [row.client_id]);
  }
  await logActivity(req.user, 'delete_client_media', 'client', row.client_id, { file: row.original_name });
  res.json({ ok: true });
});

// ---------------- FOLLOW-UPS ---------------- */
// သတိပေးချက် (alert) အတွက် — နောက်ကျနေသော + ယနေ့ ကျရောက်မည့် follow-up များ
// admin/manager → အားလုံး · staff → မိမိချိတ်ထားသော + မချိတ်ရသေးသော များ (ဘယ်သူမှ မလွဲချော်စေရန်)
router.get('/follow-ups/due', requirePerm('clients.view'), async (req, res) => {
  const isManager = ['admin', 'manager'].includes(req.user.role);
  const where = [`f.status = 'pending'`];
  const params = [];
  if (!isManager) {
    where.push(`(f.assigned_to = $${params.length+1} OR f.assigned_to IS NULL)`);
    params.push(req.user.id);
  }
  // overdue = ရက်ကျော် (CURRENT_DATE ထက် ရှေ့) · due = ယနေ့ + နောက်ကျ (SQL ထဲမှာပဲ တစ်သမတ်တည်း)
  const rows = await query(
    `SELECT f.id, f.client_id, f.property_id, f.title, f.due_date, f.status, f.notes,
       f.assigned_to, au.full_name AS assigned_name, au.username AS assigned_username,
       c.name AS client_name, c.phone AS client_phone, p.title AS property_title, p.code AS property_code
     FROM follow_ups f
     LEFT JOIN clients c ON c.id = f.client_id
     LEFT JOIN properties p ON p.id = f.property_id
     LEFT JOIN users au ON au.id = f.assigned_to
     WHERE ${where.join(' AND ')} AND f.due_date <= CURRENT_DATE
     ORDER BY f.due_date ASC LIMIT 100`, params);
  const overdueRow = await q1(
    `SELECT COUNT(*)::int AS n FROM follow_ups f WHERE ${where.join(' AND ')} AND f.due_date < CURRENT_DATE`, params);
  res.json({ items: rows.rows, overdue: overdueRow.n });
});

router.get('/follow-ups/all', requirePerm('clients.view'), async (req, res) => {
  const { status, from, to, mine, limit = 50 } = req.query;
  const where = ['1=1'];
  const params = [];
  if (status) { where.push(`f.status = $${params.length+1}`); params.push(status); }
  if (from) { where.push(`f.due_date >= $${params.length+1}`); params.push(from); }
  if (to) { where.push(`f.due_date <= $${params.length+1}`); params.push(to); }
  // mine=1 — မိမိချိတ်ထားသော + မချိတ်ရသေးသော များကိုသာ
  if (mine === '1' && !['admin', 'manager'].includes(req.user.role)) {
    where.push(`(f.assigned_to = $${params.length+1} OR f.assigned_to IS NULL)`);
    params.push(req.user.id);
  }
  const rows = await query(
    `SELECT f.*, c.name AS client_name, c.phone AS client_phone, p.title AS property_title,
       au.full_name AS assigned_name, au.username AS assigned_username
     FROM follow_ups f
     LEFT JOIN clients c ON c.id = f.client_id
     LEFT JOIN properties p ON p.id = f.property_id
     LEFT JOIN users au ON au.id = f.assigned_to
     WHERE ${where.join(' AND ')} ORDER BY f.due_date NULLS LAST LIMIT $${params.length+1}`,
    [...params, parseInt(limit, 10) || 50]
  );
  res.json({ items: rows.rows });
});

router.post('/follow-ups', requirePerm('clients.edit'), async (req, res) => {
  const b = req.body || {};
  if (!b.client_id) return res.status(400).json({ error: 'Client is required' });
  // assigned_to မရွေးပါက ဖန်တီးသူ (မိမိ) ကိုယ်တိုင်သို့ ချိတ်ပေးသည်
  const assigned = b.assigned_to === undefined || b.assigned_to === null || b.assigned_to === ''
    ? req.user.id : parseInt(b.assigned_to, 10);
  const row = await q1(
    `INSERT INTO follow_ups (client_id, property_id, title, due_date, status, notes, assigned_to, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
    [parseInt(b.client_id, 10), b.property_id ? parseInt(b.property_id, 10) : null, b.title || 'Follow up',
     b.due_date || null, b.status || 'pending', b.notes || '', Number.isNaN(assigned) ? req.user.id : assigned, req.user.id]
  );
  await logActivity(req.user, 'create_followup', 'client', row.client_id, { title: row.title, assigned_to: assigned });
  res.status(201).json({ follow_up: row });
});

router.put('/follow-ups/:id', requirePerm('clients.edit'), async (req, res) => {
  const b = req.body || {};
  const sets = [];
  const params = [];
  for (const f of ['title', 'due_date', 'status', 'notes', 'assigned_to']) {
    if (b[f] !== undefined) {
      let v = b[f];
      if (f === 'assigned_to') {
        const n = parseInt(b[f], 10);
        v = (b[f] === '' || b[f] === null || Number.isNaN(n)) ? null : n;
      }
      params.push(v); sets.push(`${f} = $${params.length}`);
    }
  }
  if (!sets.length) return res.status(400).json({ error: 'Nothing to update' });
  params.push(parseInt(req.params.id, 10));
  const row = await q1(`UPDATE follow_ups SET ${sets.join(', ')} WHERE id = $${params.length} RETURNING *`, params);
  if (!row) return res.status(404).json({ error: 'Follow-up not found' });
  await logActivity(req.user, 'update_followup', 'client', row.client_id, { title: row.title, changes: sets });
  res.json({ follow_up: row });
});

router.delete('/follow-ups/:id', requirePerm('clients.edit'), async (req, res) => {
  await q1('DELETE FROM follow_ups WHERE id = $1', [parseInt(req.params.id, 10)]);
  res.json({ ok: true });
});

export default router;
