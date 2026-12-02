// 🧩 public — SITE — settings · testimonials(list) · announcements · knowledge · FAQ · tags · stats · regions
// ⚠️ route order ကို မ ပြောင်းရ (sub-path နှင့် `:id` တိုက်မိမှု)
import { Router } from 'express';
import jwt from 'jsonwebtoken';
import { query, q1, readQuery } from '../../db.js';
import { getAllSettings, getSetting } from '../../lib/settings.js';
import { getTokenFromReq, getSecret } from '../../middleware/auth.js';
import { SMTP_PRIVATE_KEYS } from '../../lib/mail.js';
import { shortCache } from '../../lib/publicCache.js';
import { countKnowledgeView } from '../../lib/views.js';
import { sendServerError } from '../../lib/httpError.js';
import { decryptSecretsInPlace } from '../../lib/secretCrypto.js';
import { langOf, localizeRows, localizeSettings, locationLabels } from '../../lib/i18n.js';
const router = Router();

// ---------------- PUBLIC SETTINGS ----------------
// SMTP လျှို့ဝှက်များ (App Password အပါအဝင်) ကို public သို့ မပြ — admin (token ပါလျှင်) သာ မြင်ရ
router.get('/settings', (req, res, next) => {
  // session cookie (httpOnly) သို့မဟုတ် Bearer token ဖြင့် ဝင်ထားသူကိုသာ SMTP secret ပြသည်
  const token = getTokenFromReq(req);
  if (token) {
    try { req.user = jwt.verify(token, getSecret()); } catch {}
  }
  next();
}, shortCache(30 * 1000, 'settings'), async (req, res) => {
  const { values, i18nByKey } = await getAllSettings();
  const s = { ...values };
  // 🌐 ဘာသာပြန် (settings ဇယားတွင် per-key i18n) — မြန်မာ မူရင်း မထိ
  const lang = langOf(req);
  const localized = localizeSettings(s, i18nByKey, lang);
  Object.assign(s, localized);
  // 🔐 M-5 — စာဝှက်ထားသော secret keys ကို ပြန်ဖြည် (admin/authenticated payload အတွက် —
  // anonymous response တွင် အောက်မှာ secret အကုန် ဖျက်ပြီးသား) · legacy plaintext မထိ
  decryptSecretsInPlace(s);
  if (!req.user) {
    for (const k of SMTP_PRIVATE_KEYS) s[k] = '';
    // 🔐 နောက်ထပ် ထည့်လာသော secret ပုံစံ key များကိုပါ မပေါက်စေရန် (defense-in-depth) —
    // pass/secret/api_key/token ပါသော key များကို anonymous အတွက် ဖျောက်သည်
    for (const k of Object.keys(s)) {
      if (/(pass|secret|api_?key|token)/i.test(k)) s[k] = '';
    }
  }
  // authenticated — SMTP secrets ပါသော full payload ကို browser cache တွင် မသိမ်းစေရန်
  // (secret ပေါက်ခြင်း / anonymous request သို့ ပြန်ကျွေးခြင်း ရှောင်)
  if (req.user) res.set('Cache-Control', 'private, no-store');
  res.json({ settings: s });
});


// ---------------- PUBLIC ANNOUNCEMENTS (website banners & news & custom placements) ----------------
// placement = banner|news|custom — active သာလျှင်၊ sort_order → created_at စဉ် (placement မရွေးပါက အားလုံး)
router.get('/testimonials', shortCache(60 * 1000, 'testimonials'), async (req, res) => {
  const agentId = parseInt(req.query.agent_id, 10);
  const rows = await query(
    `SELECT t.id, t.name, t.role, t.content, t.rating, t.agent_id, t.created_at, a.name AS agent_name, t.i18n
     FROM testimonials t LEFT JOIN agents a ON a.id = t.agent_id
     WHERE t.approved = true${agentId ? ' AND t.agent_id = $1' : ''}
     ORDER BY t.sort_order DESC, t.id DESC`,
    agentId ? [agentId] : []
  );
  res.json({ items: localizeRows(rows.rows, langOf(req), 'testimonials') });
});


router.get('/announcements', shortCache(60 * 1000, 'announcements'), async (req, res) => {
  const placement = req.query.placement ? String(req.query.placement).slice(0, 40) : null;
  const params = [];
  let where = 'active = true';
  if (placement) { where += ` AND placement = $${params.length + 1}`; params.push(placement); }
  const rows = await query(
    `SELECT id, title, message, link, image, video, placement, sort_order, created_at, i18n
     FROM announcements WHERE ${where}
     ORDER BY placement, sort_order, id DESC`, params);
  res.json({ items: localizeRows(rows.rows, langOf(req), 'announcements') });
});


// ---------------- PUBLIC KNOWLEDGE ARTICLES ----------------
// Pin (★) ထားသော ဆောင်းပါးများ ထိပ်ဆုံး → ကျန်တာများ အသစ်ဆုံး (created_at) အရင်ပြ
// ?category= ဖြင့် ကဏ္ဍအလိုက် filter လုပ်နိုင်သည် (cache က originalUrl အတိုင်း
// key ခွဲထားလို့ ကဏ္ဍတစ်ခုစီက သီးခြား cache entry ရသည်)
router.get('/knowledge', shortCache(60 * 1000, 'knowledge'), async (req, res) => {
  const category = req.query.category ? String(req.query.category).slice(0, 40) : null;
  const params = [];
  let where = 'active = true';
  if (category) { where += ` AND category = $${params.length + 1}`; params.push(category); }
  const rows = await query(
    `SELECT id, title, body, sort_order, category, pinned, cover_emoji, cover_color, views, created_at, i18n
     FROM knowledge WHERE ${where}
     ORDER BY pinned DESC, created_at DESC, id DESC`, params
  );
  // 🌐 knowledge — ခေါင်းစဉ်/စာကိုယ်/ကဏ္ဍ ဘာသာပြန်
  const knLang = langOf(req);
  const localized = localizeRows(rows.rows, knLang, 'knowledge');
  const items = await Promise.all((localized || []).map(async (a) => {
    const files = await query(
      `SELECT id, kind, filename, original_name, mime, size, caption, created_at
       FROM knowledge_files WHERE knowledge_id = $1 ORDER BY id ASC`,
      [a.id]
    );
    return { ...a, files: (files.rows || []).map(({ data, ...rest }) => ({ ...rest, url: `/uploads/${rest.kind}/${rest.filename}` })) };
  }));
  res.json({ items });
});


// Knowledge article ဖတ်ရှုမှု ရေတွက်ခြင်း — frontend က ဆောင်းပါး ဖွင့်သည့်အခါ fire-and-forget ခေါ်သည်
// (bot မရေတွက် · IP တစ်ခု ၂၄ နာရီ ၁ ကြိမ်သာ — property view ပုံစံ)
router.post('/knowledge/:id/view', async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!id) return res.status(400).json({ error: 'Invalid id' });
  const row = await q1('SELECT id, views FROM knowledge WHERE id = $1', [id]);
  if (!row) return res.status(404).json({ error: 'Article not found' });
  await countKnowledgeView(id, req); // fire-and-forget မလို — light + fast · errors ကို internally ကိုင်တွယ်ပြီးသား
  const fresh = await q1('SELECT views FROM knowledge WHERE id = $1', [id]);
  res.json({ ok: true, views: fresh?.views ?? row.views });
});


// ---------------- PUBLIC CHATBOT FAQ (suggested question chips) ----------------
// Website AI chat widget မှာ "ဘာမေးရမလဲ" အဖြစ် ပြရန် — active FAQ မေးခွန်းများ + Admin သတ်မှတ်ထားသော chips
// ("ဆက်သွယ်ရန်" chip ကို client ဘက်တွင် အမြဲ ပထမဆုံး ထည့်ပေးသည်)
router.get('/chatbot-faqs', shortCache(60 * 1000, 'chatbot-faqs'), async (req, res) => {
  try {
    const rows = await readQuery(
      `SELECT id, question, i18n FROM chatbot_faqs WHERE active = true ORDER BY sort_order ASC, id ASC`);
    const chipValue = await getSetting('chatbot_chips');
    let chips = [];
    try {
      const a = JSON.parse(chipValue || '[]');
      if (Array.isArray(a)) chips = a.map((c) => String(c).trim()).filter(Boolean).slice(0, 12);
    } catch {}
    // 🌐 မေးခွန်း chip များ ဘာသာပြန်
    res.json({ items: localizeRows(rows.rows, langOf(req), 'chatbot_faqs'), chips });
  } catch (e) {
    return sendServerError(res, e, 'public');
  }
});


// ---------------- PUBLIC PROPERTY TAGS (AI Chat chip suggestions) ----------------
// အိမ်ခြံမြေထဲမှ သုံးထားသော tag များကို chip အဖြစ် ပြရန် — AI Chat Bot မှ နှိပ်၍ ရှာနိုင်ရန်
router.get('/tags', shortCache(300 * 1000, 'property-tags'), async (req, res) => {
  try {
    const { rows } = await readQuery(
      `SELECT DISTINCT unnest(tags) AS tag FROM properties
       WHERE is_active = true AND tags IS NOT NULL AND array_length(tags, 1) > 0
       ORDER BY tag`);
    res.json({ items: rows.map((r) => r.tag) });
  } catch (e) {
    return sendServerError(res, e, 'public');
  }
});


// ---------------- PUBLIC SALES STATS (website chart) ----------------
router.get('/stats', shortCache(60 * 1000, 'stats'), async (req, res) => {
  const year = parseInt(req.query.year, 10) || new Date().getFullYear();
  const rows = await query(
    `SELECT TO_CHAR(deal_date,'YYYY-MM') AS period,
       COUNT(*) FILTER (WHERE kind='sale')::int AS sale_count,
       COUNT(*) FILTER (WHERE kind='rent')::int AS rent_count,
       COALESCE(SUM(CASE WHEN kind='sale' THEN COALESCE(price,0) END),0) AS sale_amount,
       COALESCE(SUM(CASE WHEN kind='rent' THEN COALESCE(price,0) END),0) AS rent_amount
     FROM transactions
     WHERE status='completed' AND deal_date IS NOT NULL
       AND EXTRACT(YEAR FROM deal_date) = $1
     GROUP BY 1 ORDER BY period`, [year]);
  const years = await query(
    `SELECT DISTINCT EXTRACT(YEAR FROM deal_date)::int AS y FROM transactions
     WHERE deal_date IS NOT NULL ORDER BY y DESC`);
  const totals = rows.rows.reduce((a, x) => ({
    sale_count: a.sale_count + x.sale_count,
    rent_count: a.rent_count + x.rent_count,
    sale_amount: a.sale_amount + Number(x.sale_amount || 0),
    rent_amount: a.rent_amount + Number(x.rent_amount || 0),
  }), { sale_count: 0, rent_count: 0, sale_amount: 0, rent_amount: 0 });
  res.json({ year, items: rows.rows, totals, years: years.rows.map((r) => r.y) });
});


// ---------------- PUBLIC SUMMARY (login panel — live platform stats) ----------------
// login page ဘယ်ဘက် panel တွင် ပြသမည့် အချက်အလက် — active စာရင်း · မြို့နယ် · အကျိုးဆောင် အရေအတွက်
router.get('/summary', shortCache(60 * 1000, 'summary'), async (req, res) => {
  const [props, towns, agents] = await Promise.all([
    query(`SELECT COUNT(*)::int AS n FROM properties WHERE is_active = true`),
    query(`SELECT COUNT(DISTINCT township)::int AS n FROM properties WHERE is_active = true AND township IS NOT NULL AND township <> ''`),
    query(`SELECT COUNT(*)::int AS n FROM users WHERE role = 'agent' AND active = true`),
  ]);
  res.json({
    properties: props.rows[0]?.n || 0,
    townships: towns.rows[0]?.n || 0,
    agents: agents.rows[0]?.n || 0,
  });
});


// ---------------- PUBLIC LOCATION NAME LABELS (တိုင်း/မြို့နယ်/ရပ်ကွက် နာမည် ဘာသာပြန်) ----------------
// 🌐 နာမည်များသည် ဒေတာ (စစ်ထုတ်သည့် တန်ဖိုး · link) ဖြစ်သဖြင့် တန်ဖိုးကို လုံးဝ မပြောင်း —
// ပြသရာတွင်သာ ပြောင်းနိုင်ရန် { မြန်မာနာမည်: ဘာသာပြန် } map ကို ပြန်သည်။
// client က `labels[raw] || raw` ဖြင့် သုံးသဖြင့် ဘာသာပြန် မဖြည့်ထားသေးသည့် နာမည်များက
// မြန်မာမူရင်းအတိုင်း ပေါ်သည် (ဗလာ မပြပါ)။
router.get('/location-names', shortCache(300 * 1000, 'location-names'), async (req, res) => {
  const lang = langOf(req);
  if (lang === 'my') return res.json({ labels: {} });
  const rows = await query('SELECT region, township, ward, i18n FROM locations LIMIT 5000');
  res.json({ labels: locationLabels(rows.rows, lang) });
});


// ---------------- PUBLIC REGIONS LIST (website chart dropdown) ----------------
// စာရင်းများ (properties) + လက်စွဲ/နှစ်ဟောင်းစာရင်း (sales_stats) နှစ်ခုလုံးမှ စုသည် —
// ဈေးကွက်စာရင်းမှာသာ ထည့်ထားသော ဒေသကိုပါ ဇယားမှာ ရွေးလို့ရရန်
router.get('/regions', shortCache(300 * 1000, 'regions'), async (req, res) => {
  const rows = await query(
    `SELECT DISTINCT region FROM (
       SELECT region FROM properties
       WHERE is_active = true AND region IS NOT NULL AND region <> ''
       UNION
       SELECT region FROM sales_stats
       WHERE region IS NOT NULL AND region <> ''
     ) r ORDER BY region`);
  res.json({ regions: rows.rows.map((r) => r.region) });
});


// ---------------- PUBLIC REGION TREND (website line chart) ----------------
// Fixed: current year, month granularity, count only (ဒေသ ရွေးလို့ရတယ်၊
// လ/နှစ် + အရေအတွက်/ငွေပမာဏ toggle မပါ).
//   region = ALL  → one line per region (compare regions)
//   region = X    → one line per township inside region X
// လက်စွဲ/နှစ်ဟောင်း စာရင်း (sales_stats) ကိုလဲ ပေါင်းထည့်သည် — township='' ဆိုလျှင်
// ALL mode တွင် ထိုဒေသအတွက်၊ ဒေသရွေးထားလျှင် '(မြို့နယ် မသတ်မှတ်ရသေး)' အဖြစ် ပြသည်
router.get('/region-trend', shortCache(60 * 1000, 'trend'), async (req, res) => {
  const year = parseInt(req.query.year, 10) || new Date().getFullYear();
  const { region } = req.query;
  const isAll = !region || region === 'ALL';
  const groupExpr = isAll
    ? "COALESCE(NULLIF(p.region,''),'(မသိရသေး)')"
    : "COALESCE(NULLIF(p.township,''),'(မသိရသေး)')";
  // ALL mode: မြို့နယ်စာရင်းကို သူ့ဒေသဆီ ပြန်ပေါင်းသည် · ဒေသရွေးထားလျှင် မြို့နယ်လိုက် ပြသည်
  const statLabel = isAll
    ? "ss.region"
    : "COALESCE(NULLIF(ss.township,''), '(မြို့နယ် မသတ်မှတ်ရသေး)')";
  const labelCol = isAll ? 'region' : 'township';
  const params = [year];
  let realWhere = `t.status='completed' AND t.deal_date IS NOT NULL
    AND EXTRACT(YEAR FROM t.deal_date) = $1`;
  if (!isAll) { params.push(region); realWhere += ` AND p.region = $${params.length}`; }
  let statWhere = `ss.year = $${params.length + 1}`;
  params.push(year);
  if (!isAll) { params.push(region); statWhere += ` AND ss.region = $${params.length}`; }
  const rows = await query(
    `SELECT period, ${labelCol}, SUM(cnt)::int AS cnt,
       SUM(sale_count)::int AS sale_count, SUM(rent_count)::int AS rent_count FROM (
       SELECT TO_CHAR(t.deal_date, 'YYYY-MM') AS period,
         ${groupExpr} AS ${labelCol},
         COUNT(*)::int AS cnt,
         COUNT(*) FILTER (WHERE t.kind='sale')::int AS sale_count,
         COUNT(*) FILTER (WHERE t.kind='rent')::int AS rent_count
       FROM transactions t LEFT JOIN properties p ON p.id = t.property_id
       WHERE ${realWhere}
       GROUP BY 1, 2
       UNION ALL
       SELECT TO_CHAR(MAKE_DATE(ss.year, ss.month, 1), 'YYYY-MM') AS period,
         ${statLabel} AS ${labelCol},
         ss.count AS cnt, 0 AS sale_count, 0 AS rent_count
       FROM sales_stats ss
       WHERE ${statWhere}
     ) x GROUP BY 1, 2 ORDER BY period`,
    params
  );
  res.json({ year, scope: isAll ? 'all' : region, items: rows.rows });
});

export default router;
