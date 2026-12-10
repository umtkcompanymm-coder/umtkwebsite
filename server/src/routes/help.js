import { Router } from 'express';
import { query } from '../db.js';
import { getAllSettings } from '../lib/settings.js';
import { requireAuth } from '../middleware/auth.js';
import { requirePerm, getEffectivePermissions } from '../lib/permissions.js';
// 📖 Help အခန်း → Permission မြေပုံ — client HelpPage နှင့် တူညီသော shared ဖိုင်
// (မိမိ ခွင့် မရှိသော လုပ်ဆောင်ချက်၏ လမ်းညွှန်ကို list/PDF ထဲ မထည့်ရ — UI တွင်သာ ဖျောက်ထားရင်
//  PDF မှ ဖတ်နိုင်နေမည် ဖြစ်သဖြင့် server ကပါ စစ်ထုတ်သည်)
import { sectionAllowed } from '../../../shared/help-perms.js';
import { CHAPTERS } from '../../../shared/help-chapters.js';
import { logActivity } from '../lib/audit.js';
import { buildManualPdfFile } from '../lib/manual-pdf.js';
import { pdfPageOptions } from '../lib/pdf.js';
import { streamFileAndDelete } from '../lib/tempArtifacts.js';
import { sendServerError } from '../lib/httpError.js';

const router = Router();

// ---------------- လက်စွဲ အကြောင်းအရာ (client Help စာမျက်နှာနှင့် ကိုက်ညီ) ----------------
// အခန်း စာသားများသည် shared/help-chapters.js တွင် တစ်ခုတည်း ရှိသည် —
// client HelpPage.jsx ကပါ ထို ဖိုင်ကို ဖတ်သဖြင့် စာသားကို နှစ်နေရာ ပြင်ရန် မလိုပါ။

// ---------------- Help အကြောင်းအရာ (DB overrides နှင့် ပေါင်းပြီး) ----------------
// Admin က Help စာမျက်နှာမှ တည်းဖြတ်ထားသော အခန်းများကို ဦးစားပေးသည် (overrides)
async function mergedChapters() {
  try {
    const rows = (await query('SELECT chapter_key, data FROM help_overrides LIMIT 2000')).rows;
    const ov = {};
    for (const r of rows) ov[r.chapter_key] = r.data || {};
    return CHAPTERS.map((c) => {
      const o = ov[c.key];
      if (!o) return c;
      // string list fields သာ ပြန်ရေးသည် (schema မလိုက် ပျက်မသွားစေရန် — array မဟုတ်ပါက default ပြန်သုံး)
      const pick = (k) => Array.isArray(o[k]) ? o[k] : c[k];
      return {
        ...c,
        title: typeof o.title === 'string' && o.title.trim() ? o.title : c.title,
        intro: typeof o.intro === 'string' ? o.intro : c.intro,
        keywords: pick('keywords'),
        steps: pick('steps'),
        tips: pick('tips'),
        warnings: pick('warnings'),
      };
    });
  } catch {
    return CHAPTERS; // table မရှိသေး (schema မကျသေး) — defaults သာ
  }
}

// GET /api/help — Help စာမျက်နှာအတွက် အခန်းအားလုံး (overrides ပေါင်းပြီး)
router.get('/', requireAuth, async (req, res) => {
  try {
    const permissions = await getEffectivePermissions(req.user.id);
    const chapters = (await mergedChapters()).filter((c) => sectionAllowed(permissions, c.key));
    res.json({ items: chapters });
  } catch (e) {
    return sendServerError(res, e, 'help');
  }
});

// PUT /api/help/:key — Admin က Help အခန်းတစ်ခုကို တည်းဖြတ်ခြင်း (settings.manage)
router.put('/:key', requireAuth, requirePerm('settings.manage'), async (req, res) => {
  const key = String(req.params.key || '');
  const ch = CHAPTERS.find((c) => c.key === key);
  if (!ch) return res.status(404).json({ error: 'အခန်း မတွေ့ပါ' });
  const b = req.body || {};
  const data = {
    title: typeof b.title === 'string' ? b.title : undefined,
    intro: typeof b.intro === 'string' ? b.intro : undefined,
    keywords: Array.isArray(b.keywords) ? b.keywords.filter((k) => typeof k === 'string') : undefined,
    steps: Array.isArray(b.steps) ? b.steps.filter((s) => typeof s === 'string') : undefined,
    tips: Array.isArray(b.tips) ? b.tips.filter((s) => typeof s === 'string') : undefined,
    warnings: Array.isArray(b.warnings) ? b.warnings.filter((s) => typeof s === 'string') : undefined,
  };
  for (const k of Object.keys(data)) if (data[k] === undefined) delete data[k];
  await query(
    `INSERT INTO help_overrides (chapter_key, data, updated_by) VALUES ($1,$2,$3)
     ON CONFLICT (chapter_key) DO UPDATE SET data = EXCLUDED.data, updated_by = EXCLUDED.updated_by, updated_at = now()`,
    [key, JSON.stringify(data), req.user.id]
  );
  await logActivity(req.user, 'update_help', 'help', null, { key });
  res.json({ ok: true });
});

// ---------------- Help အခန်း ဖွင့်မှု analytics ----------------
// Help စာမျက်နှာရှိ အခန်းတစ်ခုချင်းစီကို ဘယ် user များ အများဆုံး ဖွင့်ကြောင်း စာရင်းထားသည်
// (migration 022_help_section_views · schema.sql → help_section_views)

// POST /api/help/track — client မှ အခန်း ဖွင့်မှုတစ်ခုစီ ပို့သည် (login ဝင်ထားသူ အားလုံး)
// fire-and-forget — client ဘက်မှာ await မလုပ် · မှတ်တမ်း မရေးနိုင်လျှင်လည်း Help အသုံးပြုမှု မပျက်
router.post('/track', requireAuth, async (req, res) => {
  try {
    const key = String(req.body?.section || '').trim();
    if (!key || key.length > 80) return res.status(400).json({ error: 'section key မမှန်ပါ' });
    await query(
      'INSERT INTO help_section_views (section_key, user_id) VALUES ($1, $2)',
      [key, req.user.id]
    );
    res.json({ ok: true });
  } catch (e) {
    // analytics မှားယွင်းခြင်းက Help အသုံးပြုမှုကို မထိခိုက်စေရ — တိတ်တဆိတ် ကျော်
    console.error('[help/track]', e.message);
    res.json({ ok: false });
  }
});

// GET /api/help/stats — အခန်းအလိုက် ဖွင့်မှု + user တစ်ဦးချင်း ဖွင့်မှု (settings.manage)
router.get('/stats', requireAuth, requirePerm('settings.manage'), async (req, res) => {
  try {
    const days = Math.min(Math.max(parseInt(req.query.days, 10) || 30, 1), 365);
    const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    const bySection = (await query(
      `SELECT section_key, COUNT(*)::int AS views, COUNT(DISTINCT user_id)::int AS users, MAX(viewed_at) AS last_viewed
       FROM help_section_views
       WHERE viewed_at >= $1
       GROUP BY section_key
       ORDER BY views DESC`,
      [since]
    )).rows;
    const topUsers = (await query(
      `SELECT v.user_id, u.username, u.full_name, u.role, COUNT(*)::int AS views
       FROM help_section_views v
       LEFT JOIN users u ON u.id = v.user_id
       WHERE v.viewed_at >= $1 AND v.user_id IS NOT NULL
       GROUP BY v.user_id, u.username, u.full_name, u.role
       ORDER BY views DESC
       LIMIT 20`,
      [since]
    )).rows;
    res.json({ days, bySection, topUsers });
  } catch (e) {
    return sendServerError(res, e, 'help');
  }
});

// ---------------- PDF တည်ဆောက်ခြင်း ----------------
// GET /api/help/manual — အသုံးပြုသူလက်စွဲ PDF ထုတ်ယူရန် (login ဝင်ထားသူ အားလုံး)
router.get('/manual', requireAuth, async (req, res) => {
  try {
    const { values: s } = await getAllSettings();
    // 🔐 ခွင့် မရှိသော အခန်းများကို PDF ထဲ မ ထည့်ပါ (user ၏ effective permissions အလိုက်)
    const permissions = await getEffectivePermissions(req.user.id);
    // PDF ကို disk ပေါ်သို့ တိုက်ရိုက် ရေးသည် — RAM ထဲ buffer မစု
    const pdfPath = await buildManualPdfFile({
      ...pdfPageOptions(req.query), // ?format=Legal&landscape=1 — မပေးလျှင် A4 · Portrait
      chapters: (await mergedChapters()).filter((c) => sectionAllowed(permissions, c.key)),
      companyName: s.company_name,
      tagline: s.tagline,
      logoUrl: s.logo,
      logoBg: s.logo_bg,
      logoShape: s.logo_shape,
      logoSize: s.logo_size,
      logoPadding: s.logo_padding,
      user: req.user.full_name || req.user.username,
    });
    // disk မှ stream ပို့ပြီး ပို့ပြီးချင်း ဖျက်သည် (client ကြားဖြတ်ရပ်လည်း ဖျက်သည်)
    await streamFileAndDelete(res, pdfPath, { filename: 'user-manual.pdf', contentType: 'application/pdf' });
  } catch (e) {
    console.error('[help/manual]', e);
    return sendServerError(res, e, 'help');
  }
});

export default router;
