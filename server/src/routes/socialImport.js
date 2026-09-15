// ============================================================
//  Social Post Import — /api/agent/social-import
//  Facebook / TikTok / Viber / Website ကြောင်းကြားစာသားကို copy-paste လုပ်ပြီး
//  အိမ်ခြံမြေ draft listing အဖြစ် ပြောင်းလဲပေးသည်။
//  · POST /parse   — text → fields (draft preview; DB မထည့်)
//  · POST /create  — fields (သို့) text တိုက်ရိုက် → draft listing ထည့်
//  Agent Portal (requireAgent) အတွင်းမှာသာ — owner_user_id = ကိုယ့်အကောင့်
// ============================================================
import { Router } from 'express';
import { query, q1 } from '../db.js';
import { requireAuth, requireAgent } from '../middleware/auth.js';
import { requirePerm } from '../lib/permissions.js';
import { logActivity } from '../lib/audit.js';
import { parseSocialPost } from '../lib/socialImport.js';
import {
  pickProperty, findDuplicateProperty, dupMsg, applyNewLocation, applyNewOptions, applyNewAgent,
} from './properties.js';
import { store as rateStore } from '../lib/rateLimitStore.js';

const router = Router();
router.use(requireAuth, requireAgent);

// ─── Admin route — /api/admin/social-import (agent မဟုတ်သူများ · properties.create ခွင့်ပြုချက်လို)
// owner_user_id = req.user.id (admin) — နောက်မှ Properties စာမျက်နှာမှ agent ပြောင်းနိုင်
export const adminRouter = Router();
adminRouter.use(requireAuth, requirePerm('properties.create'));
adminRouter.post('/parse', async (req, res) => {
  const text = String(req.body?.text ?? '');
  if (!text.trim()) return res.status(400).json({ error: 'Post စာသား ထည့်ပါ' });
  if (text.length > 5000) return res.status(400).json({ error: 'စာသား ရှည်လွန်းသည် (5000 လုံး အထိသာ)' });
  const locs = await getLocationNames();
  const parsed = parseSocialPost(text, locs);
  const rl = await rateStore.hit(`social-parse-admin:${req.user.id}`, 60 * 60 * 1000, 100);
  if (!rl.ok) return res.status(429).json({ error: 'ကြိုးစားမှု များလွန်းသည် — ခဏနေပြီး ပြန်ကြိုးစားပါ' });
  res.json({ parsed });
});
adminRouter.post('/create', async (req, res) => {
  const body = req.body || {};
  const text = String(body.text ?? '');
  let fields = body.fields && typeof body.fields === 'object' ? body.fields : null;
  if (!fields) {
    if (!text.trim()) return res.status(400).json({ error: 'Post စာသား ထည့်ပါ' });
    const locs = await getLocationNames();
    fields = parseSocialPost(text, locs);
    delete fields.is_property;
    delete fields.score;
    delete fields.phones;
  }
  if (!fields.title || !String(fields.title).trim()) {
    return res.status(400).json({ error: 'ခေါင်းစဉ် မရှိပါ — post စာသားကို စစ်ပါ' });
  }
  const raw = { ...fields, is_active: false, entry_date: fields.entry_date || new Date().toISOString().slice(0, 10) };
  const located = await applyNewLocation(req, await applyNewOptions(req, await applyNewAgent(req, raw)));
  const picked = pickProperty(located);
  if (!picked.title) return res.status(400).json({ error: 'ခေါင်းစဉ် ထည့်ရပါမည်' });
  const dup = await findDuplicateProperty(picked, null, req.user.id);
  if (dup) return res.status(409).json({ error: dupMsg(dup) });
  const keys = Object.keys(picked);
  const cols = [...keys, 'created_by', 'owner_user_id'];
  const vals = [...keys.map((k) => picked[k]), req.user.id, req.user.id];
  const placeholders = vals.map((_, i) => `$${i + 1}`).join(', ');
  const row = await q1(`INSERT INTO properties (${cols.join(', ')}) VALUES (${placeholders}) RETURNING *`, vals);
  if (!row.code) {
    const upd = await q1(
      `UPDATE properties SET code = COALESCE((SELECT NULLIF(BTRIM(value), '') FROM settings WHERE key = 'code_prefix'), 'PR') || '-' || LPAD($1::text, 4, '0') WHERE id = $1 RETURNING code`,
      [row.id]
    );
    if (upd) row.code = upd.code;
  }
  await logActivity(req.user, 'social_import_create', 'property', row.id, { code: row.code, title: row.title, via: 'admin' });
  res.status(201).json({ property: row });
});

// locations စာရင်း (cache 60s) — parser ရဲ့ မြို့နယ်/တိုင်း/ရပ်ကွက် ကိုက်စစ်မှု အတွက်
let locCache = null;
let locCacheAt = 0;
async function getLocationNames() {
  if (locCache && Date.now() - locCacheAt < 60 * 1000) return locCache;
  const [tw, rg, wd, pr] = await Promise.all([
    query(`SELECT DISTINCT township FROM locations WHERE township <> ''`),
    query(`SELECT DISTINCT region FROM locations WHERE region <> ''`),
    query(`SELECT DISTINCT ward FROM locations WHERE ward IS NOT NULL AND ward <> ''`),
    // မြို့နယ် → တိုင်း mapping — တိုင်း စာသားထဲ မပါလျှင် မြို့နယ်မှ တိုင်း ပြန်တွက်ရန် (parser fallback ထက် ဦးစား)
    query(`SELECT DISTINCT township, region FROM locations WHERE township <> '' AND region <> ''`),
  ]);
  const townshipRegions = {};
  for (const r of pr.rows) if (!townshipRegions[r.township]) townshipRegions[r.township] = r.region;
  locCache = {
    townships: tw.rows.map((r) => r.township),
    regions: rg.rows.map((r) => r.region),
    wards: wd.rows.map((r) => r.ward),
    townshipRegions,
  };
  locCacheAt = Date.now();
  return locCache;
}

// POST /api/agent/social-import/parse  { text }
router.post('/parse', async (req, res) => {
  const text = String(req.body?.text ?? '');
  if (!text.trim()) return res.status(400).json({ error: 'Post စာသား ထည့်ပါ' });
  if (text.length > 5000) return res.status(400).json({ error: 'စာသား ရှည်လွန်းသည် (5000 လုံး အထိသာ)' });

  const locs = await getLocationNames();
  const parsed = parseSocialPost(text, locs);
  // anti-spam: agent တစ်ဦး ၁ နာရီတွင် parse ၁၀၀ ခု (create အတွက် သီးသန့် ကန့်သတ်ချက် ရှိပြီးသား)
  const rl = await rateStore.hit(`social-parse:${req.user.id}`, 60 * 60 * 1000, 100);
  if (!rl.ok) return res.status(429).json({ error: 'ကြိုးစားမှု များလွန်းသည် — ခဏနေပြီး ပြန်ကြိုးစားပါ' });
  res.json({ parsed });
});

// POST /api/agent/social-import/create  { text }  (သို့) { fields: {...} }
router.post('/create', async (req, res) => {
  const body = req.body || {};
  const text = String(body.text ?? '');
  let fields = body.fields && typeof body.fields === 'object' ? body.fields : null;

  // fields မပါလာရင် text ကနေ parse (client က preview ပြပြီးသား ဖြစ်နိုင်လို့ နှစ်မျိုးလုံး ခွင့်ပြု)
  if (!fields) {
    if (!text.trim()) return res.status(400).json({ error: 'Post စာသား ထည့်ပါ' });
    const locs = await getLocationNames();
    fields = parseSocialPost(text, locs);
    delete fields.is_property;
    delete fields.score;
    delete fields.phones;
  }
  if (!fields.title || !String(fields.title).trim()) {
    return res.status(400).json({ error: 'ခေါင်းစဉ် မရှိပါ — post စာသားကို စစ်ပါ' });
  }

  // draft — agent portal ရဲ့ auto-publish စည်းမျဉ်းကို လေးစားစေရန် is_active=false (draft)
  const raw = {
    ...fields,
    is_active: false,
    entry_date: fields.entry_date || new Date().toISOString().slice(0, 10),
  };
  const located = await applyNewLocation(req, await applyNewOptions(req, await applyNewAgent(req, raw)));
  const picked = pickProperty(located);
  if (!picked.title) return res.status(400).json({ error: 'ခေါင်းစဉ် ထည့်ရပါမည်' });

  const dup = await findDuplicateProperty(picked, null, req.user.id);
  if (dup) return res.status(409).json({ error: dupMsg(dup) });

  const keys = Object.keys(picked);
  const cols = [...keys, 'created_by', 'owner_user_id'];
  const vals = [...keys.map((k) => picked[k]), req.user.id, req.user.id];
  const placeholders = vals.map((_, i) => `$${i + 1}`).join(', ');
  const row = await q1(`INSERT INTO properties (${cols.join(', ')}) VALUES (${placeholders}) RETURNING *`, vals);
  if (!row.code) {
    const upd = await q1(
      `UPDATE properties SET code = COALESCE((SELECT NULLIF(BTRIM(value), '') FROM settings WHERE key = 'code_prefix'), 'PR') || '-' || LPAD($1::text, 4, '0') WHERE id = $1 RETURNING code`,
      [row.id]
    );
    if (upd) row.code = upd.code;
  }
  await logActivity(req.user, 'social_import_create', 'property', row.id, { code: row.code, title: row.title });
  res.status(201).json({ property: row });
});

export default router;
