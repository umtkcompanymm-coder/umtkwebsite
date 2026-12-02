// 🧩 admin — WANTED — list · export · pdf · detail
// ⚠️ route order ကို မ ပြောင်းရ (sub-path နှင့် `:id` တိုက်မိမှု)
import { Router } from 'express';
import { query, q1 } from '../../db.js';
import { requirePerm } from '../../lib/permissions.js';
import { logActivity } from '../../lib/audit.js';
import { XLSX_MIME, xlsxFile } from '../../lib/excel.js';
import { buildBrandedPdfFile, pdfPageOptions } from '../../lib/pdf.js';
import { streamFileAndDelete } from '../../lib/tempArtifacts.js';
import { WANTED_PURPOSE_L, WANTED_STATUS_L, fetchWantedRows, fmtWantedBudget } from './shared.js';
const router = Router();

// ---------------- WANTED LISTINGS (Website မှ ဝယ်လိုသူ စာရင်းများ) ----------------
// agents များ ကြည့်၍ status ပြောင်း · ကိုက်ညီသော စာရင်း (matched_property_id) ချိတ် · ဆက်သွယ်နိုင်
router.get('/wanted/new-count', requirePerm('wanted.manage'), async (req, res) => {
  const row = await q1("SELECT COUNT(*)::int AS n FROM wanted_listings WHERE status = 'new'");
  res.json({ count: row.n });
});


router.get('/wanted', requirePerm('wanted.manage'), async (req, res) => {
  const { status, page = 1, per_page = 30 } = req.query;
  const where = ['1=1'];
  const params = [];
  if (status) { where.push(`w.status = $${params.length + 1}`); params.push(status); }
  const limit = Math.min(parseInt(per_page, 10) || 30, 200);
  const offset = (Math.max(parseInt(page, 10) || 1, 1) - 1) * limit;
  const count = await q1(`SELECT COUNT(*)::int AS n FROM wanted_listings w WHERE ${where.join(' AND ')}`, params);
  const rows = await query(
    `SELECT w.*, mp.title AS matched_property_title, mp.code AS matched_property_code,
            c.name AS client_name
     FROM wanted_listings w
     LEFT JOIN properties mp ON mp.id = w.matched_property_id
     LEFT JOIN clients c ON c.id = w.client_id
     WHERE ${where.join(' AND ')} ORDER BY w.created_at DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, limit, offset]
  );
  res.json({ total: count.n, items: rows.rows });
});


router.get('/wanted/export', requirePerm('wanted.manage'), async (req, res) => {
  const { status, q } = req.query;
  const rows = await fetchWantedRows({ status, q });
  const data = rows.rows.map((r) => ({
    created_at: r.created_at,
    name: r.name,
    phone: r.phone || '',
    email: r.email || '',
    property_type: r.property_type || '',
    purpose: WANTED_PURPOSE_L[r.purpose] || r.purpose || '',
    region: r.region || '',
    township: r.township || '',
    budget_min: r.budget_min,
    budget_max: r.budget_max,
    currency: r.currency || 'MMK',
    matched_code: r.matched_code || '',
    matched_title: r.matched_title || '',
    status: WANTED_STATUS_L[r.status] || r.status || '',
    client_name: r.client_name || '',
    notes: r.notes || '',
  }));

  await logActivity(req.user, 'wanted_export', 'wanted_listing', null, {
    count: data.length, status: status || 'all', q: q || '',
  });
  // disk ပေါ် ရေးပြီး stream ပို့သည် — xlsx buffer ကို RAM ထဲ မ စု (ပို့ပြီးချင်း ဖျက်သည်)
  const xlsxPath = await xlsxFile({ sheets: [{ name: 'Wanted', rows: data }] });
  await streamFileAndDelete(res, xlsxPath, { filename: `wanted_export_${Date.now()}.xlsx`, contentType: XLSX_MIME });
});


// 📄 Wanted စာရင်း → PDF (Excel နှင့် တူညီသော filter · ကုမ္ပဏီ branding ပါ)
//    အသုံး — အစည်းအဝေး/ဖုန်းဖြင့် ဆက်သွယ်ရန် စာရွက် အဖြစ် ပုံနှိပ်ရန်။ `?format=Legal&landscape=0` ဖြင့် ချိန်နိုင် (default — A4 landscape)
router.get('/wanted/pdf', requirePerm('wanted.manage'), async (req, res) => {
  const { status, q } = req.query;
  const rows = await fetchWantedRows({ status, q });
  const page = pdfPageOptions(req.query);
  if (req.query.landscape === undefined) page.landscape = true; // ကော်လံ များသဖြင့် default landscape
  const pdfPath = await buildBrandedPdfFile({
    ...page,
    title: 'ဝယ်လိုသူ စာရင်း (Wanted)',
    subtitle: `${status ? `${WANTED_STATUS_L[status] || status} · ` : ''}စုစုပေါင်း ${rows.rows.length} ခု`,
    user: req.user.full_name || req.user.username,
    generatedAt: new Date(),
    columns: [
      { header: '#', width: 24, key: 'no', align: 'center' },
      { header: 'အချိန်', width: 60, key: 'created_at', align: 'center' },
      { header: 'အမည်', width: 105, key: 'name' },
      { header: 'ဖုန်း', width: 85, key: 'phone' },
      { header: 'လိုချင်သည်', width: 70, key: 'type' },
      { header: 'နေရာ', width: 90, key: 'area' },
      { header: 'ဘတ်ဂျက်', width: 100, key: 'budget', align: 'right' },
      { header: 'တွဲစာရင်း', width: 75, key: 'matched' },
      { header: 'အခြေအနေ', width: 60, key: 'status', align: 'center' },
    ],
    rows: rows.rows.map((r, i) => ({
      no: i + 1,
      created_at: r.created_at ? new Date(r.created_at).toISOString().slice(0, 10) : '—',
      name: r.name || '—',
      phone: r.phone || '—',
      type: `${r.property_type || '—'} · ${WANTED_PURPOSE_L[r.purpose] || r.purpose || '—'}`,
      area: [r.region, r.township].filter(Boolean).join('၊ ') || '—',
      budget: fmtWantedBudget(r),
      matched: r.matched_code || '—',
      status: WANTED_STATUS_L[r.status] || r.status || '—',
    })),
    // totals row မ ထည့်ပါ — subtitle တွင် စုစုပေါင်း ပါပြီး; တန်း ၁ ခုတည်း စာမျက်နှာ အသစ်သို့ ကျော်တက်တတ်သဖြင့်
  });
  await logActivity(req.user, 'wanted_pdf', 'wanted_listing', null, { count: rows.rows.length, status: status || 'all', q: q || '' });
  // disk မှ stream ပို့ပြီး ပို့ပြီးချင်း ဖျက်သည် (client ကြားဖြတ်ရပ်လည်း ဖျက်သည်)
  await streamFileAndDelete(res, pdfPath, { filename: `wanted_${Date.now()}.pdf`, contentType: 'application/pdf' });
});


router.get('/wanted/:id', requirePerm('wanted.manage'), async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!id) return res.status(400).json({ error: 'id မမှန်ပါ' });
  const row = await q1(
    `SELECT w.*, mp.title AS matched_property_title, mp.code AS matched_property_code,
            c.name AS client_name, c.phone AS client_phone, c.email AS client_email
     FROM wanted_listings w
     LEFT JOIN properties mp ON mp.id = w.matched_property_id
     LEFT JOIN clients c ON c.id = w.client_id
     WHERE w.id = $1`, [id]
  );
  if (!row) return res.status(404).json({ error: 'စာရင်း မတွေ့ပါ' });
  res.json({ wanted: row });
});


// status (new/contacted/matched/closed) · matched_property_id (ကိုက်ညီသော စာရင်း) · notes
router.patch('/wanted/:id', requirePerm('wanted.manage'), async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!id) return res.status(400).json({ error: 'id မမှန်ပါ' });
  const b = req.body || {};
  const row = await q1(
    `UPDATE wanted_listings SET status = $1, matched_property_id = $2, notes = COALESCE($3, notes), updated_at = now()
     WHERE id = $4 RETURNING *`,
    [['new', 'contacted', 'matched', 'closed'].includes(b.status) ? b.status : 'new',
     b.matched_property_id ? parseInt(b.matched_property_id, 10) : null,
     b.notes !== undefined ? String(b.notes) : null,
     id]
  );
  res.json({ wanted: row });
});


router.delete('/wanted/:id', requirePerm('wanted.manage'), async (req, res) => {
  await q1('DELETE FROM wanted_listings WHERE id = $1', [parseInt(req.params.id, 10)]);
  res.json({ ok: true });
});

export default router;
