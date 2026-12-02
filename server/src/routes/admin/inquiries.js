// 🧩 admin — INQUIRIES — counts · report · assign · reply
// ⚠️ route order ကို မ ပြောင်းရ (sub-path နှင့် `:id` တိုက်မိမှု)
import { Router } from 'express';
import { query, q1 } from '../../db.js';
import { getSetting } from '../../lib/settings.js';
import { requirePerm } from '../../lib/permissions.js';
import { logActivity } from '../../lib/audit.js';
const router = Router();

// ---------------- INQUIRIES (from website) ----------------
// Dashboard အတွက် — မဖတ်ရသေးသော (status='new') မေးမြန်းချက် အရေအတွက်
router.get('/inquiries/new-count', requirePerm('inquiries.manage'), async (req, res) => {
  const row = await q1("SELECT COUNT(*)::int AS n FROM inquiries WHERE status = 'new'");
  res.json({ count: row.n });
});


// 🔢 Quick-view counts — routed_to × status အလိုက် အရေအတွက် (tab badges အတွက်)
router.get('/inquiries/counts', requirePerm('inquiries.manage'), async (req, res) => {
  const rows = await query(
    `SELECT routed_to, status, COUNT(*)::int AS n
     FROM inquiries
     WHERE routed_to IN ('company','agent') AND status IN ('new','contacted','closed')
     GROUP BY routed_to, status`
  );
  const by = {};
  for (const r of rows.rows) {
    by[r.routed_to] = by[r.routed_to] || {};
    by[r.routed_to][r.status] = r.n;
  }
  const tot = await q1(
    `SELECT COUNT(*)::int AS total,
            COUNT(*) FILTER (WHERE routed_to = 'company')::int AS company,
            COUNT(*) FILTER (WHERE routed_to = 'agent')::int AS agent
     FROM inquiries`
  );
  res.json({
    company: by.company || {},
    agent: by.agent || {},
    company_total: tot.company || 0,
    agent_total: tot.agent || 0,
    total: tot.total || 0,
  });
});


// 📊 မေးမြန်းချက် Ops အစီရင်ခံစာ — လမ်းကြောင်း (Company/Agent) အလိုက် volume နှင့်
// တာဝန်ခံဝန်ထမ်းများ၏ “လက်ခံချိန်” (assigned_at → accepted_at) / “ပထမဆုံး ဖြေကြားချိန်” (created_at → ပထမ reply)။
// ⚠️ ဤ route သည် `/inquiries/:id` မတိုင်မီ ရှိရမည် (မဟုတ်လျှင် 'report' သည် id အဖြစ် ဖတ်ခံရမည်)။
// ⏱️ မိနစ်ဖြင့် တွက်သည် — UI က နာရီ/ရက် အဖြစ် ပြောင်းပြသည်။
router.get('/inquiries/report', requirePerm('inquiries.manage'), async (req, res) => {
  const dateOk = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s);
  const from = dateOk(String(req.query.from || '')) ? String(req.query.from) : null;
  const to = dateOk(String(req.query.to || '')) ? String(req.query.to) : null;
  // ကာလ စစ်ထုတ်မှု — ဖန်တီးချိန် (created_at) အပေါ် သာ (အစီရင်ခံစာ ကာလနှင့် တူညီသော အခြေခံ)
  const params = [];
  const where = ['1=1'];
  if (from) { params.push(from); where.push(`i.created_at >= $${params.length}::date`); }
  if (to) { params.push(to); where.push(`i.created_at < ($${params.length}::date + INTERVAL '1 day')`); }
  const W = where.join(' AND ');
  const ACCEPT_MIN = `EXTRACT(EPOCH FROM (i.accepted_at - i.assigned_at)) / 60`;
  const FIRST_REPLY_MIN = `EXTRACT(EPOCH FROM (fr.replied_at - i.created_at)) / 60`;

  // (၁) ခြုံငုံ — volume · status · တာဝန်ခွဲဝေမှု အခြေအနေ · ပျမ်းမျှ လက်ခံချိန်
  const summary = await q1(
    `SELECT COUNT(*)::int AS total,
            COUNT(*) FILTER (WHERE i.routed_to = 'company')::int AS company,
            COUNT(*) FILTER (WHERE i.routed_to = 'agent')::int AS agent,
            COUNT(*) FILTER (WHERE i.status = 'new')::int AS new,
            COUNT(*) FILTER (WHERE i.status = 'contacted')::int AS contacted,
            COUNT(*) FILTER (WHERE i.status = 'closed')::int AS closed,
            COUNT(*) FILTER (WHERE i.assigned_to IS NULL)::int AS unassigned,
            COUNT(*) FILTER (WHERE i.assigned_to IS NULL AND i.status = 'new')::int AS backlog,
            COUNT(*) FILTER (WHERE i.assigned_to IS NOT NULL)::int AS assigned,
            COUNT(*) FILTER (WHERE i.accepted_at IS NOT NULL)::int AS accepted,
            COUNT(*) FILTER (WHERE i.assigned_to IS NOT NULL AND i.accepted_at IS NULL)::int AS pending_accept,
            ROUND(AVG(${ACCEPT_MIN}) FILTER (WHERE i.accepted_at IS NOT NULL AND i.assigned_at IS NOT NULL))::int AS avg_accept_min
     FROM inquiries i WHERE ${W}`, params
  );
  // (၂) ဖြေဆိုချိန် — ဤကာလအတွင်း ဝင်လာသည့် မေးမြန်းချက်များ အပေါ် “ပထမဆုံး reply” သာ (။နောက်ဆက်တွဲ reply များ မရောစေရ)
  const repliesQ = (groupBy, groupCols) => query(
    `WITH first_reply AS (
       SELECT inquiry_id, MIN(created_at) AS replied_at FROM inquiry_replies GROUP BY inquiry_id
     )
     SELECT ${groupCols}
            COUNT(fr.inquiry_id)::int AS replied,
            ROUND(AVG(${FIRST_REPLY_MIN}))::int AS avg_first_reply_min
     FROM inquiries i
     LEFT JOIN first_reply fr ON fr.inquiry_id = i.id
     WHERE ${W}
     ${groupBy}`, params
  );
  // ⚠️ COUNT(*) က “reply ရှိသည့် မေးမြန်းချက်” အရေအတွက်သာ — fr.inquiry_id IS NULL များ မပါ (LEFT JOIN ဖြစ်သဖြင့်)
  const replyAll = (await repliesQ('', '')).rows[0] || {};

  // (၃) လမ်းကြောင်း အလိုက် (Company / Agent) — volume · status · ခွဲဝေမှု · ဖြေဆိုချိန်
  const byChannel = await query(
    `SELECT i.routed_to,
            COUNT(*)::int AS total,
            COUNT(*) FILTER (WHERE i.status = 'new')::int AS new,
            COUNT(*) FILTER (WHERE i.status = 'contacted')::int AS contacted,
            COUNT(*) FILTER (WHERE i.status = 'closed')::int AS closed,
            COUNT(*) FILTER (WHERE i.assigned_to IS NOT NULL)::int AS assigned,
            COUNT(*) FILTER (WHERE i.accepted_at IS NOT NULL)::int AS accepted,
            COUNT(*) FILTER (WHERE i.assigned_to IS NOT NULL AND i.accepted_at IS NULL)::int AS pending_accept,
            ROUND(AVG(${ACCEPT_MIN}) FILTER (WHERE i.accepted_at IS NOT NULL AND i.assigned_at IS NOT NULL))::int AS avg_accept_min
     FROM inquiries i WHERE ${W}
     GROUP BY i.routed_to ORDER BY i.routed_to`, params
  );
  const repliesByChannel = await repliesQ('GROUP BY i.routed_to', 'i.routed_to,');

  // (၄) ဝန်ထမ်း တစ်ဦးချင်း — ခွဲခံရ · လက်ခံ · ⏳ မလက်ခံရသေး · ပျမ်းမျှ လက်ခံချိန်
  const byStaff = await query(
    `SELECT u.id AS user_id, COALESCE(NULLIF(u.full_name, ''), u.username) AS name,
            COUNT(*)::int AS assigned,
            COUNT(*) FILTER (WHERE i.accepted_at IS NOT NULL)::int AS accepted,
            COUNT(*) FILTER (WHERE i.accepted_at IS NULL)::int AS pending_accept,
            COUNT(*) FILTER (WHERE i.status = 'closed')::int AS closed,
            ROUND(AVG(${ACCEPT_MIN}) FILTER (WHERE i.accepted_at IS NOT NULL AND i.assigned_at IS NOT NULL))::int AS avg_accept_min
     FROM inquiries i JOIN users u ON u.id = i.assigned_to
     WHERE ${W}
     GROUP BY u.id, u.full_name, u.username
     ORDER BY assigned DESC, name`, params
  );
  // ဝန်ထမ်း တစ်ဦးချင်း — ဖြေကြားချက် အရေအတွက် + ပထမဆုံး ဖြေဆိုချိန် (ပထမ reply ပို့သူအပေါ် သာ မှတ်)
  const repliesByStaff = await query(
    `WITH first_reply AS (
       SELECT inquiry_id, MIN(created_at) AS replied_at FROM inquiry_replies GROUP BY inquiry_id
     )
     SELECT r.replied_by AS user_id,
            COUNT(*)::int AS replies,
            ROUND(AVG(${FIRST_REPLY_MIN}))::int AS avg_first_reply_min
     FROM inquiry_replies r
     JOIN inquiries i ON i.id = r.inquiry_id
     JOIN first_reply fr ON fr.inquiry_id = i.id AND fr.replied_at = r.created_at
     WHERE ${W} AND r.replied_by IS NOT NULL
     GROUP BY r.replied_by`, params
  );

  // (၅) ရက် အလိုက် volume (chart) — လမ်းကြောင်း ၂ မျိုး ခွဲပြ
  const daily = await query(
    `SELECT to_char(i.created_at::date, 'YYYY-MM-DD') AS d,
            COUNT(*)::int AS total,
            COUNT(*) FILTER (WHERE i.routed_to = 'company')::int AS company,
            COUNT(*) FILTER (WHERE i.routed_to = 'agent')::int AS agent
     FROM inquiries i WHERE ${W}
     GROUP BY 1 ORDER BY 1`, params
  );

  const replyByChannel = new Map(repliesByChannel.rows.map((r) => [r.routed_to, r]));
  const channels = byChannel.rows.map((c) => {
    const r = replyByChannel.get(c.routed_to) || {};
    return { ...c, replied: r.replied ?? 0, avg_first_reply_min: r.avg_first_reply_min ?? null };
  });
  const replyByStaff = new Map(repliesByStaff.rows.map((r) => [r.user_id, r]));
  const staff = byStaff.rows.map((s) => {
    const r = replyByStaff.get(s.user_id) || {};
    return {
      ...s,
      replies: r.replies ?? 0,
      avg_first_reply_min: r.avg_first_reply_min ?? null,
      accept_rate: s.assigned ? Math.round((s.accepted / s.assigned) * 100) : null,
    };
  });

  res.json({
    range: { from, to },
    summary: {
      ...summary,
      replied: replyAll.replied ?? 0,
      avg_first_reply_min: replyAll.avg_first_reply_min ?? null,
    },
    channels,
    staff,
    daily: daily.rows,
  });
});


router.get('/inquiries', requirePerm('inquiries.manage'), async (req, res) => {
  const { status, routed_to, assigned_to, page = 1, per_page = 30 } = req.query;
  const where = ['1=1'];
  const params = [];
  // inquiries.status ကို ရှင်းရှင်းလင်းလင်း သုံးရန် — properties JOIN ကြောင့် ambiguous မဖြစ်စေရန်
  if (status) { where.push(`i.status = $${params.length+1}`); params.push(status); }
  // 🚦 routed_to filter — 🏢 company (free agent စာရင်းမှ — Company က စီမံရန်) / 🏪 agent (paid — agent inbox)
  if (routed_to === 'company' || routed_to === 'agent') { where.push(`i.routed_to = $${params.length+1}`); params.push(routed_to); }
  // 👤 တာဝန်ခံ filter — 'unassigned' = မခွဲရသေး · ဂဏန်း = user id
  if (assigned_to === 'unassigned') { where.push('i.assigned_to IS NULL'); }
  else if (assigned_to) { const aid = parseInt(assigned_to, 10); if (aid) { where.push(`i.assigned_to = $${params.length+1}`); params.push(aid); } }
  const limit = Math.min(parseInt(per_page, 10) || 30, 200);
  const offset = (Math.max(parseInt(page, 10) || 1, 1) - 1) * limit;
  const count = await q1(`SELECT COUNT(*)::int AS n FROM inquiries i WHERE ${where.join(' AND ')}`, params);
  const rows = await query(
    `SELECT i.*, p.title AS property_title, p.code AS property_code,
            u.full_name AS owner_name, u.username AS owner_username,
            a.full_name AS assigned_name, a.username AS assigned_username,
            ab.full_name AS assigned_by_name, ab.username AS assigned_by_username
     FROM inquiries i
     LEFT JOIN properties p ON p.id = i.property_id
     LEFT JOIN users u ON u.id = p.owner_user_id
     LEFT JOIN users a ON a.id = i.assigned_to
     LEFT JOIN users ab ON ab.id = i.assigned_by
     WHERE ${where.join(' AND ')} ORDER BY i.created_at DESC LIMIT $${params.length+1} OFFSET $${params.length+2}`,
    [...params, limit, offset]
  );
  res.json({ total: count.n, items: rows.rows });
});


// 👤 တာဝန်ခံ ရွေးချယ်ရန် — active user စာရင်း (clients assignees pattern အတိုင်း)
router.get('/inquiries/assignees', requirePerm('inquiries.manage'), async (req, res) => {
  const rows = await query('SELECT id, username, full_name FROM users WHERE active = true ORDER BY full_name');
  res.json({ items: rows.rows });
});


// 👤 တာဝန်ခံ ခွဲဝေခြင်း — PATCH { assigned_to: id | null } (ဝန်ထမ်း/Admin ထံ ဖြေရှင်းရန် လွှဲပြောင်း)
router.patch('/inquiries/:id/assign', requirePerm('inquiries.manage'), async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!id) return res.status(400).json({ error: 'id မမှန်ပါ' });
  const raw = req.body?.assigned_to;
  let aid = null;
  if (raw != null && raw !== '') {
    aid = parseInt(raw, 10);
    if (!aid) return res.status(400).json({ error: 'assigned_to မမှန်ပါ' });
    const u = await q1('SELECT id FROM users WHERE id = $1 AND active = true', [aid]);
    if (!u) return res.status(400).json({ error: 'User မတွေ့ပါ (သို့) inactive' });
  }
  // assigned_by — ခွဲပေးလိုက်သူ (028)။ ပြန်ခွဲ/ရုပ်သိမ်းတိုင်း accepted_at ကို **ရှင်းသည်** —
  // တာဝန်ခံ အသစ်က ကိုယ်တိုင် လက်ခံကြောင်း ပြန်အတည်ပြုရမည် (အဟောင်း၏ လက်ခံမှု မကူးစေရ)။
  const row = aid != null
    ? await q1(
      'UPDATE inquiries SET assigned_to = $1, assigned_at = now(), assigned_by = $3, accepted_at = NULL WHERE id = $2 RETURNING *',
      [aid, id, req.user.id]
    )
    : await q1(
      'UPDATE inquiries SET assigned_to = NULL, assigned_at = NULL, assigned_by = NULL, accepted_at = NULL WHERE id = $1 RETURNING *',
      [id]
    );
  if (!row) return res.status(404).json({ error: 'မေးမြန်းချက် မတွေ့ပါ' });
  await logActivity(req.user, 'assign_inquiry', 'inquiry', id, { assigned_to: aid, assigned_by: aid != null ? req.user.id : null });
  res.json({ inquiry: row });
});


// ✅ လက်ခံပြီး — ခွဲဝေခံရသူ ကိုယ်တိုင် “ဤတာဝန် ကျွန်ုပ် လက်ခံပြီ” ဟု အတည်ပြုသည် (accepted_at)
// (ခွဲပေးသူ Admin/Manager က ခွဲပြီးပြီ ဟု ထင်နေရာမှ တာဝန်ခံ တကယ် မမြင်ဘဲ ကျန်ခဲ့ခြင်းကို ဖယ်ရှားရန်)
router.post('/inquiries/:id/accept', requirePerm('inquiries.manage'), async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!id) return res.status(400).json({ error: 'id မမှန်ပါ' });
  const inq = await q1('SELECT id, assigned_to, accepted_at FROM inquiries WHERE id = $1', [id]);
  if (!inq) return res.status(404).json({ error: 'မေးမြန်းချက် မတွေ့ပါ' });
  if (!inq.assigned_to) return res.status(400).json({ error: 'ဤမေးမြန်းချက်ကို မခွဲရသေးပါ — ခွဲထားမှသာ လက်ခံနိုင်သည်' });
  // တာဝန်ခံ ကိုယ်တိုင်သာ လက်ခံနိုင်သည် — အခြားသူ၏ တာဝန်ကို လက်ခံကြောင်း အတည်ပြုလို့ မရ
  if (Number(inq.assigned_to) !== Number(req.user.id)) {
    return res.status(403).json({ error: 'ဤမေးမြန်းချက်သည် သင့်ထံ ခွဲထားခြင်း မရှိပါ' });
  }
  // ထပ်ခေါ်လျှင် ပထမဆုံး လက်ခံချိန် အတိုင်း (idempotent — နှစ်ချက် နှိပ်လည်း ပြဿနာ မရှိစေရ)
  const row = await q1('UPDATE inquiries SET accepted_at = COALESCE(accepted_at, now()) WHERE id = $1 RETURNING *', [id]);
  await logActivity(req.user, 'accept_inquiry', 'inquiry', id, { accepted_at: row.accepted_at });
  res.json({ inquiry: row });
});


// 👤 ကျွန်ုပ်ထံ ခွဲထားသည့် မေးမြန်းချက်များ — 🔔 bell section (assigned-to-me) အတွက်
// တာဝန်ခံကိုယ်တိုင် (admin/manager မဟုတ်လျှင်) သာ · အသစ် (status='new') များသာ · assigned_at အရင် အဆုံး
router.get('/inquiries/assigned-to-me', requirePerm('inquiries.manage'), async (req, res) => {
  const rows = await query(
    `SELECT i.id, i.name, i.phone, i.email, i.message, i.status, i.created_at, i.assigned_at, i.accepted_at,
            ab.full_name AS assigned_by_name, ab.username AS assigned_by_username,
            p.code AS property_code, p.title AS property_title
     FROM inquiries i
     LEFT JOIN properties p ON p.id = i.property_id
     LEFT JOIN users ab ON ab.id = i.assigned_by
     WHERE i.assigned_to = $1 AND i.status = 'new'
     ORDER BY (i.accepted_at IS NULL) DESC, i.assigned_at DESC NULLS LAST
     LIMIT 30`, [req.user.id]
  );
  res.json({ items: rows.rows });
});


// တစ်ခုချင်းစီ အသေးစိတ် — NotificationsBell မှ နှိပ်လျှင် detail page သို့ သွားရန်
router.get('/inquiries/:id', requirePerm('inquiries.manage'), async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!id) return res.status(400).json({ error: 'id မမှန်ပါ' });
  const row = await q1(
    `SELECT i.*, p.title AS property_title, p.code AS property_code,
            c.name AS client_name, c.phone AS client_phone, c.email AS client_email,
            u.full_name AS owner_name, u.username AS owner_username,
            a.full_name AS assigned_name, a.username AS assigned_username, a.email AS assigned_email,
            ab.full_name AS assigned_by_name, ab.username AS assigned_by_username
     FROM inquiries i
     LEFT JOIN properties p ON p.id = i.property_id
     LEFT JOIN clients c ON c.id = i.client_id
     LEFT JOIN users u ON u.id = p.owner_user_id
     LEFT JOIN users a ON a.id = i.assigned_to
     LEFT JOIN users ab ON ab.id = i.assigned_by
     WHERE i.id = $1`, [id]
  );
  if (!row) return res.status(404).json({ error: 'မေးမြန်းချက် မတွေ့ပါ' });
  res.json({ inquiry: row });
});


router.patch('/inquiries/:id', requirePerm('inquiries.manage'), async (req, res) => {
  const row = await q1('UPDATE inquiries SET status = $1 WHERE id = $2 RETURNING *', [req.body?.status || 'new', parseInt(req.params.id, 10)]);
  res.json({ inquiry: row });
});


router.delete('/inquiries/:id', requirePerm('inquiries.manage'), async (req, res) => {
  await q1('DELETE FROM inquiries WHERE id = $1', [parseInt(req.params.id, 10)]);
  res.json({ ok: true });
});


// 📩 Company reply — company-routed inquiry ကို Admin က ဖောက်သည်ထံ email/SMS ဖြင့် တိုက်ရိုက် ဖြေကြား
// (ဖြေကြားပြီးလျှင် status ကို 'contacted' အလိုအလျောက် ပြောင်းသည် — မှတ်တမ်း inquiry_replies တွင် သိမ်းသည်)
router.post('/inquiries/:id/reply', requirePerm('inquiries.manage'), async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const message = String(req.body?.message || '').trim();
  const viaEmail = !!req.body?.via_email;
  const viaSms = !!req.body?.via_sms;
  if (!id) return res.status(400).json({ error: 'id မမှန်ပါ' });
  if (!message) return res.status(400).json({ error: 'ဖြေကြားချက် ထည့်ပါ' });
  if (!viaEmail && !viaSms) return res.status(400).json({ error: 'Email (သို့) SMS — အနည်းဆုံး တစ်ခု ရွေးပါ' });
  const inq = await q1('SELECT * FROM inquiries WHERE id = $1', [id]);
  if (!inq) return res.status(404).json({ error: 'မေးမြန်းချက် မတွေ့ပါ' });
  // agent-routed inquiry ကို company က တိုက်ရိုက် မဖြေရ — agent inbox တွင် စီမံမည်
  if (inq.routed_to === 'agent') return res.status(400).json({ error: 'ဤမေးမြန်းချက်သည် 🏪 Agent inbox ထံ ရောက်နေပြီးဖြစ်သည် — Agent မှ ဖြေကြားရမည်' });

  const results = { email_ok: null, sms_ok: null, email_to: '', phone_to: '' };
  // property title — email template အတွက်
  let propTitle = '';
  if (inq.property_id) {
    const p = await q1('SELECT title, code FROM properties WHERE id = $1', [inq.property_id]);
    propTitle = p ? `${p.title}${p.code ? ` (${p.code})` : ''}` : '';
  }
  const companyName = (await getSetting('company_name')) || 'အိမ်ခြံမြေစနစ်';

  // ✉️ Email — inquiry ၏ email ရှိမှသာ
  if (viaEmail) {
    if (!inq.email) return res.status(400).json({ error: 'ဤမေးမြန်းချက်တွင် email မပါပါ — SMS ဖြင့်သာ ဖြေကြားနိုင်သည်' });
    results.email_to = inq.email;
    try {
      const { sendMail, getSmtpConfig } = await import('../../lib/mail.js');
      // MAIL_DEV_CONSOLE=1 — SMTP မရှိသော dev/test အတွက် console transport (register/login flow နှင့် အတူတူ)
      const devMail = process.env.MAIL_DEV_CONSOLE === '1';
      const cfg = devMail ? { kind: 'dev' } : await getSmtpConfig();
      const esc = (v) => String(v || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      const html = `
        <div style="font-family:Arial,Helvetica,sans-serif;max-width:560px;margin:auto;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden">
          <div style="background:#14532d;color:#fff;padding:14px 20px;font-size:16px"><b>${esc(companyName)} — သင့်မေးမြန်းချက်အတွက် ဖြေကြားချက်</b></div>
          <div style="padding:20px;color:#0f172a">
            ${propTitle ? `<p><b>အိမ်ခြံမြေ:</b> ${esc(propTitle)}</p>` : ''}
            <p><b>သင့်မေးမြန်းချက်:</b></p>
            <p style="background:#f8fafc;padding:10px 14px;border-radius:8px;border-left:3px solid #cbd5e1">${esc(inq.message) || '—'}</p>
            <p><b>ဖြေကြားချက်:</b></p>
            <p style="white-space:pre-wrap;line-height:1.7">${esc(message)}</p>
            <p style="color:#64748b;font-size:13px;margin-top:16px">${esc(companyName)} မှ ဖြေကြားပါသည် — အသေးစိတ် သိရှိလိုပါက ဤ email ကို ပြန်ကြည့်နိုင်ပါသည်။</p>
          </div>
        </div>`;
      await sendMail(cfg, { to: inq.email, subject: `💬 ${companyName} — သင့်မေးမြန်းချက်အတွက် ဖြေကြားချက်`, html });
      results.email_ok = true;
    } catch (e) {
      results.email_ok = false;
      results.email_error = e.message;
    }
  }

  // 📱 SMS — inquiry ၏ ဖုန်းရှိမှသာ (SMS စနစ် ဖွင့်ထားမှ)
  if (viaSms) {
    if (!inq.phone) return res.status(400).json({ error: 'ဤမေးမြန်းချက်တွင် ဖုန်းနံပါတ် မပါပါ — Email ဖြင့်သာ ဖြေကြားနိုင်သည်' });
    results.phone_to = inq.phone;
    try {
      const { isSmsEnabled, sendOtpSms, normalizeMyanmarPhone } = await import('../../lib/sms.js');
      if (!(await isSmsEnabled())) {
        results.sms_ok = false;
        results.sms_error = 'SMS စနစ် မဖွင့်ရသေးပါ (ဆက်တင် → OTP via SMS)';
      } else {
        const phone = normalizeMyanmarPhone(inq.phone);
        if (!phone) {
          results.sms_ok = false;
          results.sms_error = 'ဖုန်းနံပါတ် မမှန်ပါ';
        } else {
          const smsMsg = `${(await getSetting('company_name')) || 'အိမ်ခြံမြေစနစ်'} — သင့်မေးမြန်းချက်အတွက် ဖြေကြားချက်: ${message.slice(0, 300)}`;
          // sendOtpSms သည် generic template ကို အသုံးပြုသည် — message placeholder ဖြင့် ပို့နိုင်ရန်
          const url = String(process.env.SMS_HTTP_URL || '')
            .replaceAll('{phone}', encodeURIComponent(phone))
            .replaceAll('{sender}', encodeURIComponent(process.env.SMS_SENDER || ''))
            .replaceAll('{message}', encodeURIComponent(smsMsg));
          const method = (process.env.SMS_HTTP_METHOD || 'GET').toUpperCase();
          const headers = {};
          if (process.env.SMS_API_KEY) headers.Authorization = `Bearer ${process.env.SMS_API_KEY}`;
          const rr = await fetch(url, { method, headers, body: method === 'POST' ? JSON.stringify({ to: phone, message: smsMsg }) : undefined });
          results.sms_ok = rr.ok;
          if (!rr.ok) results.sms_error = `SMS gateway ${rr.status} ပြန်သည်`;
        }
      }
    } catch (e) {
      results.sms_ok = false;
      results.sms_error = e.message;
    }
  }

  // မှတ်တမ်း + status → contacted (ဖြေကြားမှု တစ်ခုခု အောင်မြင်မှသာ — နှစ်ခုလုံး error ဖြစ်နေလျှင် မပြောင်း)
  const anyOk = results.email_ok === true || results.sms_ok === true;
  const rep = await q1(
    `INSERT INTO inquiry_replies (inquiry_id, replied_by, message, via_email, via_sms, email_to, phone_to, email_ok, sms_ok)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
    [id, req.user.id, message, viaEmail, viaSms, results.email_to, results.phone_to, results.email_ok, results.sms_ok]
  );
  if (anyOk) {
    await q1("UPDATE inquiries SET status = 'contacted' WHERE id = $1", [id]);
    await logActivity(req.user, 'reply_inquiry', 'inquiry', id, { via: viaEmail && viaSms ? 'email+sms' : viaEmail ? 'email' : 'sms' });
  }
  res.json({ ok: true, reply: rep, ...results, status_set: anyOk });
});


// reply history — InquiryDetail မှ ဖြေကြားချက်များ ပြန်ဖတ်ရန်
router.get('/inquiries/:id/replies', requirePerm('inquiries.manage'), async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!id) return res.status(400).json({ error: 'id မမှန်ပါ' });
  const rows = await query(
    `SELECT r.*, u.username AS replied_by_name
     FROM inquiry_replies r LEFT JOIN users u ON u.id = r.replied_by
     WHERE r.inquiry_id = $1 ORDER BY r.created_at DESC`, [id]
  );
  res.json({ items: rows.rows });
});

export default router;
