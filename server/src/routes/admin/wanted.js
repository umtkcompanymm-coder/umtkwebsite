// 🧩 admin — WANTED — list · export · pdf · detail · M:N matches · mail
// ⚠️ route order ကို မ ပြောင်းရ (sub-path နှင့် `:id` တိုက်မိမှု)
// စာရင်း တစ်ခုထက်ပို ချိတ်ရန် `wanted_property_matches` (047) ကို သုံးသည်။
// `matched_property_id` ကော်လံက ပထမဆုံး/primary match ကို ဆက်ပြသည် (old export/UI ဆက်အလုပ်လုပ်ရန်)။
const WANTED_STATUSES = ['new', 'contacted', 'closed'];
const SITE_URL = () => (process.env.SITE_URL || 'http://localhost:3001').replace(/\/$/, '');
import { Router } from 'express';
import { pool, query, q1 } from '../../db.js';
import { requirePerm } from '../../lib/permissions.js';
import { logActivity } from '../../lib/audit.js';
import { getSetting } from '../../lib/settings.js';
import { getSmtpConfig, sendMail, escapeHtml } from '../../lib/mail.js';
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
            COALESCE((SELECT jsonb_agg(q ORDER BY qm.created_at, q.id) FROM wanted_property_matches qm JOIN properties q ON q.id = qm.property_id WHERE qm.wanted_id = w.id), '[]'::jsonb) AS matched_properties,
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
    matched_code: r.matched_codes || r.matched_code || '',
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
      matched: r.matched_codes || r.matched_code || '—',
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
            COALESCE((SELECT jsonb_agg(q ORDER BY qm.created_at, q.id) FROM wanted_property_matches qm JOIN properties q ON q.id = qm.property_id WHERE qm.wanted_id = w.id), '[]'::jsonb) AS matched_properties,
            c.name AS client_name, c.phone AS client_phone, c.email AS client_email
     FROM wanted_listings w
     LEFT JOIN properties mp ON mp.id = w.matched_property_id
     LEFT JOIN clients c ON c.id = w.client_id
     WHERE w.id = $1`, [id]
  );
  if (!row) return res.status(404).json({ error: 'စာရင်း မတွေ့ပါ' });
  res.json({ wanted: row });
});


// status (new/contacted/closed) · matched_properties (M:N — ပေးလျှင် wanted_property_matches ကို အစားထိုး) ·
// matched_property_id (legacy — matched_properties မ ပေးလျှင် တစ်ခုတည်း ချိတ်) · notes
// ⚠️ pool.connect() transaction — link ပြောင်းလဲမှုနှင့် status/primary match ကို တချိန်တည်း ပြောင်းသည် (partial update မ ဖြစ်)
router.patch('/wanted/:id', requirePerm('wanted.manage'), async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!id) return res.status(400).json({ error: 'id မမှန်ပါ' });
  const b = req.body || {};
  const status = WANTED_STATUSES.includes(b.status) ? b.status : null;
  if (b.matched_properties !== undefined && !Array.isArray(b.matched_properties)) {
    return res.status(400).json({ error: 'matched_properties သည် စာရင်း [] ဖြစ်ရမည်' });
  }
  if (Array.isArray(b.matched_properties) && b.matched_properties.length > 50) {
    return res.status(400).json({ error: 'တစ်ကြိမ်တွင် စာရင်း ၅၀ ခု အထိသာ ချိတ်နိုင်သည်' });
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const cur = await client.query('SELECT status, matched_property_id, notes FROM wanted_listings WHERE id = $1 FOR UPDATE', [id]);
    if (!cur.rows.length) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'စာရင်း မတွေ့ပါ' }); }
    const row = cur.rows[0];
    let propertyIds = null;
    let newPrimary = row.matched_property_id;
    if (Array.isArray(b.matched_properties)) {
      propertyIds = [...new Set(b.matched_properties.map((v) => parseInt(v, 10)).filter((v) => Number.isInteger(v) && v > 0))].slice(0, 50);
      if (propertyIds.length) {
        const found = await client.query('SELECT id FROM properties WHERE id = ANY($1::int[])', [propertyIds]);
        const foundIds = new Set(found.rows.map((r) => r.id));
        const missing = propertyIds.filter((v) => !foundIds.has(v));
        if (missing.length) { await client.query('ROLLBACK'); return res.status(400).json({ error: `စာရင်း မတွေ့ပါ: ${missing.join(', ')}` }); }
      }
      await client.query('DELETE FROM wanted_property_matches WHERE wanted_id = $1', [id]);
      for (const pid of propertyIds) {
        await client.query('INSERT INTO wanted_property_matches (wanted_id, property_id) VALUES ($1, $2)', [id, pid]);
      }
      newPrimary = propertyIds[0] || null;
    } else if (b.matched_property_id !== undefined) {
      const pid = b.matched_property_id ? parseInt(b.matched_property_id, 10) : null;
      if (pid && Number.isInteger(pid) && pid > 0) {
        const found = await client.query('SELECT id FROM properties WHERE id = $1', [pid]);
        if (!found.rows.length) { await client.query('ROLLBACK'); return res.status(400).json({ error: `စာရင်း မတွေ့ပါ: ${pid}` }); }
        propertyIds = [pid];
        await client.query('DELETE FROM wanted_property_matches WHERE wanted_id = $1', [id]);
        await client.query('INSERT INTO wanted_property_matches (wanted_id, property_id) VALUES ($1, $2)', [id, pid]);
        newPrimary = pid;
      } else {
        propertyIds = [];
        await client.query('DELETE FROM wanted_property_matches WHERE wanted_id = $1', [id]);
        newPrimary = null;
      }
    }
    const newStatus = status || row.status;
    const notes = b.notes !== undefined ? String(b.notes) : row.notes;
    const upd = await client.query(
      `UPDATE wanted_listings SET status = $1, matched_property_id = $2, notes = $3, updated_at = now() WHERE id = $4 RETURNING *`,
      [newStatus, newPrimary, notes, id]
    );
    await client.query('COMMIT');
    res.json({ wanted: upd.rows[0] });
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
});


// ✉️ ဝယ်လိုသူ email သို့ ကိုက်ညီသော စာရင်းများ ပို့ခြင်း — ပို့ထားသော စာရင်းများကို ပြန်ပြ (`matched_properties`) ·
//    recipient ကို override လုပ်နိုင်သည် (စမ်း/ပြင်ပ လိပ်စာ) · subject/message ကို agent က ချိန်နိုင်သည်
//    body — { to?, subject?, message?, property_ids? } · property_ids မ ပေးလျှင် တွဲထားသော စာရင်း အားလုံး ပို့သည်
router.post('/wanted/:id/email', requirePerm('wanted.manage'), async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!id) return res.status(400).json({ error: 'id မမှန်ပါ' });
  const b = req.body || {};
  const row = await q1(
    `SELECT w.*,
            COALESCE((SELECT jsonb_agg(q ORDER BY qm.created_at, q.id) FROM wanted_property_matches qm JOIN properties q ON q.id = qm.property_id WHERE qm.wanted_id = w.id), '[]'::jsonb) AS matched_properties
     FROM wanted_listings w WHERE w.id = $1`, [id]
  );
  if (!row) return res.status(404).json({ error: 'စာရင်း မတွေ့ပါ' });
  const to = String(b.to || row.email || '').trim();
  if (!to) return res.status(400).json({ error: 'လက်ခံသူ email မရှိပါ — စာရင်းတွင် email ထည့်ပါ (သို့) to ဖြင့် သတ်မှတ်ပေးပါ' });
  let props = Array.isArray(row.matched_properties) ? row.matched_properties : [];
  if (Array.isArray(b.property_ids) && b.property_ids.length) {
    const ids = [...new Set(b.property_ids.map((v) => parseInt(v, 10)).filter((v) => Number.isInteger(v) && v > 0))].slice(0, 50);
    if (!ids.length) return res.status(400).json({ error: 'property_ids မမှန်ပါ' });
    const found = await query('SELECT * FROM properties WHERE id = ANY($1::int[]) ORDER BY id', [ids]);
    if (found.rows.length !== ids.length) return res.status(400).json({ error: 'အိမ်ခြံမြေ စာရင်း တစ်ခု (သို့) တစ်ခုထက်ပို မတွေ့ပါ' });
    props = found.rows;
  }
  if (!props.length) return res.status(400).json({ error: 'ပို့ရန် တွဲထားသော စာရင်း မရှိပါ — အရင် စာရင်း ချိတ်ပါ' });
  const company = (await getSetting('company_name')) || 'အိမ်ခြံမြေစနစ်';
  const subject = String(b.subject || '').trim() || `${company} — သင့်လိုအပ်ချက်နှင့် ကိုက်ညီသော စာရင်းများ`;
  const message = String(b.message || '').trim();
  const fmtPrice = (p) => {
    const v = p.purpose === 'rent' ? p.rent_price : p.price;
    if (v == null || v === '') return '—';
    return `${Number(v).toLocaleString()} ${p.currency || 'MMK'}${p.purpose === 'rent' ? ' /လ' : ''}`;
  };
  const cards = props.map((p) => {
    const url = `${SITE_URL()}/properties/${p.id}`;
    const area = [p.region, p.township].filter(Boolean).join('၊ ');
    return `<div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:12px 14px;margin:0 0 10px">
      <p style="margin:0 0 4px"><b>${escapeHtml(p.title || '')}</b>${p.code ? ` <span style="color:#64748b">(${escapeHtml(p.code)})</span>` : ''}</p>
      <p style="margin:0;color:#475569;font-size:13px">${area ? `${escapeHtml(area)} · ` : ''}<b>${escapeHtml(fmtPrice(p))}</b></p>
      <p style="margin:8px 0 0"><a href="${escapeHtml(url)}" style="color:#14532d;text-decoration:none;font-weight:bold">အသေးစိတ် ကြည့်ရန် →</a></p>
    </div>`;
  }).join('');
  const html = `
    <div style="font-family:Arial,Helvetica,sans-serif;max-width:560px;margin:auto;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden">
      <div style="background:#14532d;color:#fff;padding:14px 20px;font-size:16px"><b>${escapeHtml(company)} — ကိုက်ညီသော အိမ်ခြံမြေ စာရင်းများ</b></div>
      <div style="padding:20px;color:#0f172a">
        <p>မင်္ဂလာပါ <b>${escapeHtml(row.name || '')}</b> — သင်တင်ထားသော လိုအပ်ချက်နှင့် ကိုက်ညီသည့် စာရင်း <b>${props.length} ခု</b> ကို ဤတွင် ဖော်ပြပေးလိုက်ပါသည်။</p>
        ${cards}
        ${message ? `<p style="white-space:pre-wrap;line-height:1.7">${escapeHtml(message)}</p>` : ''}
        <p style="color:#64748b;font-size:13px;margin-top:16px">${escapeHtml(company)} မှ ပို့ပါသည် — မေးမြန်းလိုပါက ဤ email ကို ပြန်ကြည့်နိုင်ပါသည်။</p>
      </div>
    </div>`;
  try {
    const devMail = process.env.MAIL_DEV_CONSOLE === '1';
    const cfg = devMail ? { kind: 'dev' } : await getSmtpConfig();
    if (!cfg) return res.status(400).json({ error: 'အီးမေးလ်စနစ် မဖွင့်ရသေးပါ — Administration → ဆက်တင်မှ အီးမေးလ် ဖွင့်ပါ' });
    await sendMail(cfg, { to, subject, html });
  } catch (e) {
    return res.status(400).json({ error: `Email ပို့၍မရပါ: ${e.message}` });
  }
  await logActivity(req.user, 'wanted_email', 'wanted_listing', id, { to, count: props.length, property_ids: props.map((p) => p.id) });
  await q1("UPDATE wanted_listings SET status = CASE WHEN status = 'new' THEN 'contacted' ELSE status END, updated_at = now() WHERE id = $1", [id]);
  res.json({ ok: true, message: `Email ကို ${to} သို့ ပို့ပြီးပါပြီ (${props.length} ခု)`, count: props.length });
});


router.delete('/wanted/:id', requirePerm('wanted.manage'), async (req, res) => {
  await q1('DELETE FROM wanted_listings WHERE id = $1', [parseInt(req.params.id, 10)]);
  res.json({ ok: true });
});

export default router;
