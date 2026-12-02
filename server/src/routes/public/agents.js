// 🧩 public — AGENTS — list · detail
// ⚠️ route order ကို မ ပြောင်းရ (sub-path နှင့် `:id` တိုက်မိမှု)
import { Router } from 'express';
import { query, q1 } from '../../db.js';
import { PHOTOS_COL, COVER_POS_COL, COVER_ZOOM_COL } from '../../lib/media.js';
import { getMonetizationConfig, isEffectivelyPaid } from '../../lib/monetization.js';
import { langOf, localizeRows } from '../../lib/i18n.js';
const router = Router();

// ---------------- PUBLIC AGENT PROFILES (Public Marketplace) ----------------
// ပြင်ပ Agent/Company အကောင့်များ — လက်ရှိ တက်ကြွသော စာရင်းရှိသူများသာ စာရင်းတွင် ပေါ်သည်
router.get('/agents', async (req, res) => {
  // 🔍 Filter/sort — q (အမည်/agency ရှာ) · verified=1 · sort = listings|views|newest|name (default listings)
  const { q, verified, sort = 'listings' } = req.query;
  const where = ["u.role = 'agent'", 'u.active = true',
    'EXISTS (SELECT 1 FROM properties p WHERE p.owner_user_id = u.id AND p.is_active = true)'];
  const params = [];
  if (q) {
    where.push(`(u.full_name ILIKE $${params.length + 1} OR u.agency_name ILIKE $${params.length + 1})`);
    params.push(`%${q}%`);
  }
  if (verified === '1') where.push('u.agent_verified = true');
  const SORTS = {
    listings: 'listing_count DESC, u.id',
    views: 'total_views DESC, u.id',
    newest: 'u.created_at DESC, u.id',
    name: 'u.full_name ASC, u.id',
  };
  const orderBy = SORTS[sort] || SORTS.listings;
  const rows = await query(
    `SELECT u.id, u.full_name, u.agency_name, u.agent_verified, u.phone, u.avatar,
            u.plan_tier, u.plan_until, u.plan_id, u.direct_contact, u.featured_limit, u.plan_price_monthly,
            (SELECT COUNT(*)::int FROM properties p WHERE p.owner_user_id = u.id AND p.is_active = true AND p.status = 'available') AS listing_count,
            (SELECT COALESCE(SUM(p.views),0)::int FROM properties p WHERE p.owner_user_id = u.id) AS total_views,
            u.created_at
     FROM users u
     WHERE ${where.join(' AND ')}
     ORDER BY ${orderBy}
     LIMIT 200`,
    params
  );
  const cfg = await getMonetizationConfig();
  for (const a of rows.rows) {
    a.direct_contact = await isEffectivelyPaid(a, cfg);
    a.plan_paid = a.plan_tier === 'paid' && (!a.plan_until || new Date(a.plan_until) > new Date());
    if (!a.direct_contact) a.phone = '';
    delete a.plan_tier; delete a.plan_until; delete a.plan_price_monthly;
  }
  res.json({ items: rows.rows });
});


router.get('/agents/:id', async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const agent = await q1(
    `SELECT u.id, u.full_name, u.email, u.phone, u.agency_name, u.agent_verified, u.avatar,
            u.plan_tier, u.plan_until, u.plan_id, u.direct_contact, u.featured_limit, u.plan_price_monthly, u.created_at
     FROM users u WHERE u.id = $1 AND u.role = 'agent' AND u.active = true`, [id]);
  if (!agent) return res.status(404).json({ error: 'Agent not found' });
  const cfg = await getMonetizationConfig();
  agent.direct_contact = await isEffectivelyPaid(agent, cfg);
  if (!agent.direct_contact) { agent.phone = ''; agent.email = ''; }
  delete agent.plan_price_monthly;
  const listings = await query(
    `SELECT p.id, p.code, p.title, p.type, p.status, p.purpose, p.price, p.rent_price, p.currency,
       p.area_value, p.area_unit, p.dim_length, p.dim_width, p.area_computed, p.area_computed_unit, p.township, p.region, p.ward_village,
       p.facing, p.bedrooms, p.bathrooms, p.floors, p.tags, p.updated_at, p.featured_until, p.i18n,
       (SELECT ${PHOTOS_COL('m')} FROM property_media m WHERE m.property_id = p.id AND m.kind='photo') AS photos,
       ${COVER_POS_COL()} AS cover_pos, ${COVER_ZOOM_COL()} AS cover_zoom
     FROM properties p
     WHERE p.owner_user_id = $1 AND p.is_active = true AND p.status = 'available'
     ORDER BY p.featured_until DESC NULLS LAST, p.updated_at DESC`,
    [id]
  );
  const testimonials = await query(
    `SELECT id, name, role, content, rating, created_at, i18n FROM testimonials WHERE agent_id = $1 ORDER BY created_at DESC LIMIT 10`,
    [id]
  );
  // 🌐 အိမ်ခြံမြေစာရင်းနှင့် ချီးကျူးစာများ ဘာသာပြန်
  const agLang = langOf(req);
  res.json({
    agent,
    listings: localizeRows(listings.rows, agLang, 'properties'),
    testimonials: localizeRows(testimonials.rows, agLang, 'testimonials'),
  });
});

export default router;
