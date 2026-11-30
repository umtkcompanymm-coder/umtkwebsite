import { Router } from 'express';
import fs from 'fs';
import path from 'path';
import { query, q1 } from '../db.js';
import { getSetting } from '../lib/settings.js';
import { requireAuth } from '../middleware/auth.js';
import { requirePerm } from '../lib/permissions.js';
import { logActivity } from '../lib/audit.js';
import { upload, UPLOAD_DIR, imageToDbPayload, verifyUploadContent, verifyUploadSize } from '../middleware/upload.js';
import { buildBrandedPdfFile, pdfPageOptions } from '../lib/pdf.js';
import { safeUnlink, streamFileAndDelete } from '../lib/tempArtifacts.js';
import { getSmtpConfig, sendMail, escapeHtml } from '../lib/mail.js';

// အကျိုးဆောင်များ (Agent) စာရင်းအုပ်ချုပ်မှု — Administration မှ စီမံသော စာရင်း
// အိမ်ခြံမြေစာရင်းထည့်ရာတွင် ဤစာရင်းမှ ရွေးနိုင် (agent_name/agent_phone auto-fill)
const router = Router();
router.use(requireAuth);

// GET /api/agents — စာရင်း (တစ်ခုချင်းစီ၏ အိမ်ခြံမြေ/ရောင်းငှား/ကြော်ငြာ အရေအတွက် ပါ —
// ဒေတာများကို name (ခေါင်းစဉ်စာသား) ဖြင့် ချိတ်ထားသောကြောင့် agents table နှင့် name match လုပ်သည်)
router.get('/', async (req, res) => {
  const rows = await query(
    `SELECT a.*,
       (SELECT COUNT(*)::int FROM properties p WHERE p.agent_name = a.name AND p.is_active = true) AS property_count,
       (SELECT COUNT(*)::int FROM transactions t WHERE t.agent_name = a.name) AS transaction_count,
       (SELECT COUNT(*)::int FROM ads ad WHERE ad.agent_name = a.name) AS ad_count,
       (SELECT COUNT(*)::int FROM clients c WHERE c.agent_name = a.name) AS client_count
     FROM agents a
     ORDER BY a.active DESC, a.name NULLS LAST`
  );
  res.json({ items: rows.rows });
});

// GET /api/agents/:id/detail — အကျိုးဆောင်တစ်ဦးချင်း၏ စုစည်းချက်
// (သူ့ရဲ့ အိမ်ခြံမြေများ + ရောင်း/ငှားမှတ်တမ်းများ + ကြော်ငြာမှတ်တမ်းများ)
router.get('/:id/detail', async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const agent = await q1('SELECT * FROM agents WHERE id = $1', [id]);
  if (!agent) return res.status(404).json({ error: 'Agent not found' });
  const name = agent.name;
  const [props, txs, ads, clts, counts] = await Promise.all([
    query(
      `SELECT id, code, title, type, purpose, price, rent_price, currency, township, region, status, created_at
       FROM properties WHERE agent_name = $1 AND is_active = true
       ORDER BY created_at DESC, id DESC LIMIT 200`,
      [name]
    ),
    query(
      `SELECT t.*, p.title AS property_title, p.code AS property_code, c.name AS client_name
       FROM transactions t
       LEFT JOIN properties p ON p.id = t.property_id
       LEFT JOIN clients c ON c.id = t.client_id
       WHERE t.agent_name = $1
       ORDER BY t.deal_date DESC NULLS LAST, t.id DESC LIMIT 200`,
      [name]
    ),
    query(
      `SELECT ad.*, p.title AS property_title, p.code AS property_code
       FROM ads ad
       LEFT JOIN properties p ON p.id = ad.property_id
       WHERE ad.agent_name = $1
       ORDER BY ad.ad_date DESC NULLS LAST, ad.id DESC LIMIT 200`,
      [name]
    ),
    // Client CRM — ဤအကျိုးဆောင်က ကိုင်တွယ်နေသော clients
    query(
      `SELECT c.id, c.name, c.phone, c.email, c.type, c.status, c.budget_min, c.budget_max, c.created_at, c.updated_at
       FROM clients c
       WHERE c.agent_name = $1
       ORDER BY c.updated_at DESC, c.id DESC LIMIT 200`,
      [name]
    ),
    // စစ်မှန်သော စုစုပေါင်း အရေအတွက် (list ထဲက count များနှင့် ကိုက်ညီရန် — rows က limit 200 သာဖြစ်၍)
    q1(
      `SELECT
        (SELECT COUNT(*) FROM properties p WHERE p.agent_name = $1 AND p.is_active = true)::int AS property_count,
        (SELECT COUNT(*) FROM transactions t WHERE t.agent_name = $1)::int AS transaction_count,
        (SELECT COUNT(*) FROM ads ad WHERE ad.agent_name = $1)::int AS ad_count,
        (SELECT COUNT(*) FROM clients c WHERE c.agent_name = $1)::int AS client_count`,
      [name]
    ),
  ]);
  res.json({
    agent,
    properties: props.rows,
    transactions: txs.rows,
    ads: ads.rows,
    clients: clts.rows,
    counts: counts || { property_count: props.rows.length, transaction_count: txs.rows.length, ad_count: ads.rows.length, client_count: clts.rows.length },
  });
});

// POST /api/agents — အသစ်ထည့်ရန် { name, phone?, note?, active? }
router.post('/', requirePerm('agents.manage'), async (req, res) => {
  const name = String(req.body?.name || '').trim();
  if (!name) return res.status(400).json({ error: 'အကျိုးဆောင် အမည် ထည့်ပါ' });
  const phone = String(req.body?.phone || '').trim();
  const note = String(req.body?.note || '').trim();
  const active = req.body?.active !== undefined ? !!req.body.active : true;
  const ins = await q1(
    `INSERT INTO agents (name, phone, note, active, created_by) VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [name, phone, note, active, req.user.id]
  );
  await logActivity(req.user, 'add_agent', 'agents', ins.id, { name });
  res.status(201).json({ agent: ins });
});

// PUT /api/agents/:id — ပြင်ဆင်ရန်
router.put('/:id', requirePerm('agents.manage'), async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const existing = await q1('SELECT * FROM agents WHERE id = $1', [id]);
  if (!existing) return res.status(404).json({ error: 'Agent not found' });
  const name = String(req.body?.name ?? existing.name).trim();
  if (!name) return res.status(400).json({ error: 'အကျိုးဆောင် အမည် ထည့်ပါ' });
  const phone = String(req.body?.phone ?? existing.phone).trim();
  const note = String(req.body?.note ?? existing.note).trim();
  const active = req.body?.active !== undefined ? !!req.body.active : existing.active;
  const row = await q1(
    `UPDATE agents SET name = $1, phone = $2, note = $3, active = $4 WHERE id = $5 RETURNING *`,
    [name, phone, note, active, id]
  );
  await logActivity(req.user, 'update_agent', 'agents', id, { name });
  res.json({ agent: row });
});

// DELETE /api/agents/:id — ဖျက်ရန် (အိမ်ခြံမြေများတွင် agent_name က စာသားအဖြစ် ကျန်ရှိနေမည်)
router.delete('/:id', requirePerm('agents.manage'), async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const row = await q1('DELETE FROM agents WHERE id = $1 RETURNING id, name', [id]);
  if (!row) return res.status(404).json({ error: 'Agent not found' });
  await logActivity(req.user, 'delete_agent', 'agents', id, { name: row.name });
  res.json({ ok: true });
});

// POST /api/agents/:id/avatar — အကျိုးဆောင် ပရိုဖိုင်ပုံ တင်ခြင်း (disk + DB base64)
router.post('/:id/avatar', requirePerm('agents.manage'), upload.single('file'), verifyUploadSize, verifyUploadContent, async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const agent = await q1('SELECT * FROM agents WHERE id = $1', [id]);
  if (!agent) return res.status(404).json({ error: 'Agent not found' });
  if (!req.file) return res.status(400).json({ error: 'ပုံဖိုင် လိုအပ်ပါသည်' });
  if (!String(req.file.mimetype || '').startsWith('image/')) {
    try { fs.unlinkSync(req.file.path); } catch {}
    return res.status(400).json({ error: 'ပုံဖိုင် (JPG/PNG) သာ တင်နိုင်ပါသည်' });
  }
  const avatar = `/uploads/photo/${req.file.filename}`;
  const { data, mime } = imageToDbPayload(req.file);
  await q1('UPDATE agents SET avatar = $1, avatar_data = $2, avatar_mime = $3 WHERE id = $4', [avatar, data, mime, id]);
  // အဟောင်း ပရိုဖိုင်ပုံ ဖိုင် ဖျက် (best-effort) — orphan မကျန်စေရန်
  if (agent.avatar && agent.avatar !== avatar) {
    const m = /^\/uploads\/photo\/([^/]+)$/.exec(agent.avatar);
    if (m) { try { fs.unlinkSync(path.join(UPLOAD_DIR, 'photo', m[1])); } catch { /* ဖိုင် မရှိတော့လျှင် ဒုက္ခမရှိ */ } }
  }
  await logActivity(req.user, 'update_agent_avatar', 'agents', id, { name: agent.name });
  const row = await q1('SELECT * FROM agents WHERE id = $1', [id]);
  res.json({ agent: row });
});

// DELETE /api/agents/:id/avatar — အကျိုးဆောင် ပရိုဖိုင်ပုံ ဖျက်ခြင်း
router.delete('/:id/avatar', requirePerm('agents.manage'), async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const agent = await q1('SELECT * FROM agents WHERE id = $1', [id]);
  if (!agent) return res.status(404).json({ error: 'Agent not found' });
  if (agent.avatar) {
    const m = /^\/uploads\/photo\/([^/]+)$/.exec(agent.avatar);
    if (m) { try { fs.unlinkSync(path.join(UPLOAD_DIR, 'photo', m[1])); } catch { /* ဖိုင် မရှိတော့လျှင် ဒုက္ခမရှိ */ } }
  }
  await q1(`UPDATE agents SET avatar = '', avatar_data = '', avatar_mime = '' WHERE id = $1`, [id]);
  await logActivity(req.user, 'remove_agent_avatar', 'agents', id, { name: agent.name });
  res.json({ ok: true });
});

// ---------------- PDF / EMAIL — အကျိုးဆောင် စာရင်း (ဒေါင်းလုဒ် + email) ----------------
async function buildAgentsPdf(user, src = {}) {
  const rows = await query(
    `SELECT a.*,
       (SELECT COUNT(*)::int FROM properties p WHERE p.agent_name = a.name AND p.is_active = true) AS property_count,
       (SELECT COUNT(*)::int FROM transactions t WHERE t.agent_name = a.name) AS transaction_count,
       (SELECT COUNT(*)::int FROM ads ad WHERE ad.agent_name = a.name) AS ad_count,
       (SELECT COUNT(*)::int FROM clients c WHERE c.agent_name = a.name) AS client_count
     FROM agents a
     ORDER BY a.active DESC, a.name NULLS LAST`
  );
  // branding (ကုမ္ပဏီ/logo/ငွေယူနစ်) ကို buildBrandedPdfFile က တစ်ခါတည်း ဆွဲပေးသည်
  // PDF ကို disk ပေါ်သို့ တိုက်ရိုက် ရေးသည် — RAM ထဲ buffer မစု (caller က ဖျက်ရမည်)
  const pdfPath = await buildBrandedPdfFile({
    ...pdfPageOptions(src), // ?format=Legal&landscape=1 — မပေးလျှင် A4 · Portrait
    title: 'အကျိုးဆောင်များ (Agents)',
    subtitle: `စုစုပေါင်း ${rows.rows.length} ဦး`,
    user: user.full_name || user.username,
    generatedAt: new Date(),
    columns: [
      { header: '#', width: 26, key: 'no', align: 'center' },
      { header: 'အမည်', width: 120, key: 'name' },
      { header: 'ဖုန်း', width: 92, key: 'phone' },
      { header: 'မှတ်စု', width: 150, key: 'note' },
      { header: 'အိမ်ခြံမြေ', width: 50, key: 'property_count', align: 'center' },
      { header: 'ရောင်း/ငှား', width: 50, key: 'transaction_count', align: 'center' },
      { header: 'ကြော်ငြာ', width: 44, key: 'ad_count', align: 'center' },
      { header: 'Client', width: 44, key: 'client_count', align: 'center' },
      { header: 'အခြေအနေ', width: 58, key: 'active', align: 'center' },
    ],
    rows: rows.rows.map((r, i) => ({
      no: i + 1,
      name: r.name || '—',
      phone: r.phone || '—',
      note: (r.note || '').replace(/\s+/g, ' ').slice(0, 90) || '—',
      property_count: r.property_count || 0,
      transaction_count: r.transaction_count || 0,
      ad_count: r.ad_count || 0,
      client_count: r.client_count || 0,
      active: r.active ? 'ဖွင့်' : 'ပိတ်',
    })),
    totals: [{ col: 0, label: `စုစုပေါင်း ${rows.rows.length} ဦး` }],
  });
  return { path: pdfPath, rows };
}

router.get('/export/pdf', requirePerm('agents.manage'), async (req, res) => {
  const { path: pdfPath } = await buildAgentsPdf(req.user, req.query);
  // disk မှ stream ပို့ပြီး ပို့ပြီးချင်း ဖျက်သည် (client ကြားဖြတ်ရပ်လည်း ဖျက်သည်)
  await streamFileAndDelete(res, pdfPath, { filename: `agents_${Date.now()}.pdf`, contentType: 'application/pdf' });
});

router.post('/email', requirePerm('agents.manage'), async (req, res) => {
  const cfg = await getSmtpConfig();
  if (!cfg) return res.status(400).json({ error: 'SMTP မဖွင့်ရသေးပါ — Administration → ဆက်တင်မှ အီးမေးလ် ဖွင့်ပါ' });
  const to = String(req.body?.recipient || '').trim() || cfg.auth.user;
  if (!to) return res.status(400).json({ error: 'လက်ခံမည့် email ထည့်ပါ' });
  const { path: pdfPath, rows } = await buildAgentsPdf(req.user, req.body || {});
  const company = (await getSetting('company_name')) || 'အိမ်ခြံမြေစနစ်';
  try {
    await sendMail(cfg, {
      to,
      subject: `👥 အကျိုးဆောင် စာရင်း — ${company} (${rows.rows.length} ဦး)`,
      html: `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden">
        <div style="background:#14532d;color:#fff;padding:16px 22px"><b>👥 ${escapeHtml(company)} — အကျိုးဆောင် စာရင်း</b></div>
        <div style="padding:20px">
          <p style="margin-top:0">အကျိုးဆောင် စုစုပေါင်း: <b>${rows.rows.length} ဦး</b> — အမည်၊ ဖုန်း၊ အိမ်ခြံမြေ/ရောင်းငှား/ကြော်ငြာ အရေအတွက်များ ပါဝင်သော PDF ကို ဖိုင်တွဲ (attachment) တွင် ပူးတွဲထားပါသည်။</p>
        </div>
        <div style="background:#f8fafc;padding:10px 22px;color:#64748b;font-size:12px">${escapeHtml(req.user.full_name || req.user.username)} မှ ${new Date().toLocaleString()} တွင် ပို့လိုက်ပါသည်။</div>
      </div>`,
      // content (buffer) မဟုတ်တော့ဘဲ path — nodemailer က disk မှ တိုက်ရိုက် stream ဖတ်သည်
      attachments: [{ filename: `agents_${Date.now()}.pdf`, path: pdfPath }],
    });
    res.json({ ok: true, message: `အကျိုးဆောင် စာရင်း PDF ကို ${to} သို့ ပို့ပြီးပါပြီ` });
  } catch (e) {
    res.status(400).json({ error: `Email ပို့၍မရပါ: ${e.message}` });
  } finally {
    safeUnlink(pdfPath); // ပို့ပြီး/ကျပြီးချင်း temp PDF ကို ဖျက်သည်
  }
});

export default router;
