import { Router } from 'express';
import { query, q1 } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import { requirePerm } from '../lib/permissions.js';
import { logActivity, diffFields } from '../lib/audit.js';
import { syncPropertyStatus } from '../lib/propertyStatus.js';
import { withUrlAll, PHOTOS_COL } from '../lib/media.js';
import { resolveTransactionSort } from '../lib/transactionSort.js';

const router = Router();
router.use(requireAuth);

// ---------------- LIST ----------------
// ============================================================
//  🏠 အိမ်ခြံမြေ အလိုက် စုစည်းပြခြင်း (`group=property`)
// ------------------------------------------------------------
//  ဖောက်သည် တောင်းဆိုချက် (2026-10-13) — “UMTK-0204 ကို ရှာလိုက်ရင် နှစ်လိုင်း မပြပဲ
//  တစ်လိုင်းပဲ ပြပြီး မှတ်တမ်း အကြိမ်အရေအတွက်နှင့် နောက်ဆုံး လုပ်ဆောင်ချက် (ဘယ်သူ
//  စာရင်းသွင်းတယ် အပါ) ကို ပြစေချင်တယ်”။
//
//  အိမ်ခြံမြေ တစ်ခုကို အကြိမ်များစွာ ရောင်းဝယ်နိုင်သဖြင့် ဇယားသည် မှတ်တမ်း တစ်ခုစီ
//  ကို လိုင်း တစ်ခုစီ ပြခဲ့သည် — ဤ mode တွင် **property_id တစ်ခုကို လိုင်း တစ်ခု** ဖြစ်ကာ
//  ထို property ၏ **နောက်ဆုံး မှတ်တမ်း** (deal_date/id အကြီးဆုံး) အချက်အလက် +
//  စုစုပေါင်း အကြိမ်အရေအတွက် (`txn_count`) + စုစုပေါင်း မီဒီယာ အရေအတွက် ပါလာသည်။
//  filter/ရှာဖွေမှု (q · kind · status · from · to) သည် မှတ်တမ်း တစ်ခုချင်းစီအပေါ် တူတူ
//  သက်ရောက်သည် (ရလဒ်တွင် ကိုက်သည့် မှတ်တမ်းများကိုသာ ရေတွက်သည်)။
// ============================================================
router.get('/', requirePerm('transactions.view'), async (req, res) => {
  const { q, kind, status, property_id, client_id, from, to, page = 1, per_page = 20, sort = 'deal_date', dir = 'desc', group } = req.query;
  const where = ['1=1'];
  const params = [];
  const add = (cond, val) => { where.push(cond); params.push(val); };

  if (q) add(`(p.title ILIKE $${params.length+1} OR p.code ILIKE $${params.length+1} OR c.name ILIKE $${params.length+1} OR t.notes ILIKE $${params.length+1})`, `%${q}%`);
  if (kind) add(`t.kind = $${params.length+1}`, kind);
  if (status) add(`t.status = $${params.length+1}`, status);
  if (property_id) add(`t.property_id = $${params.length+1}`, parseInt(property_id, 10));
  if (client_id) add(`t.client_id = $${params.length+1}`, parseInt(client_id, 10));
  if (from) add(`t.deal_date >= $${params.length+1}`, from);
  if (to) add(`t.deal_date <= $${params.length+1}`, to);

  const limit = Math.min(parseInt(per_page, 10) || 20, 100);
  const offset = (Math.max(parseInt(page, 10) || 1, 1) - 1) * limit;
  // 🔐 allowlist မှသာ column/direction ရယူသည် (C-1 — user input တိုက်ရိုက် interpolate မလုပ်)
  const { sortCol, dirSql } = resolveTransactionSort(sort, dir);
  const joins = 'FROM transactions t LEFT JOIN properties p ON p.id=t.property_id LEFT JOIN clients c ON c.id=t.client_id';

  // 🏠 အိမ်ခြံမြေ အလိုက် စုစည်းမှု — property တစ်ခုကို လိုင်း တစ်ခု (အသေးစိတ် ဖတ်ချက် အပေါ်)
  if (String(group || '') === 'property') {
    const total = await q1(
      `SELECT COUNT(DISTINCT t.property_id)::int AS n ${joins} WHERE ${where.join(' AND ')}`, params);
    const groups = await query(
      `SELECT t.property_id AS property_id,
              COUNT(*)::int AS txn_count,
              (array_agg(t.id ORDER BY t.deal_date DESC NULLS LAST, t.id DESC))[1] AS last_id,
              MAX(t.deal_date) AS last_deal_date,
              (SELECT COUNT(*)::int FROM transaction_media tm
                 JOIN transactions t2 ON t2.id = tm.transaction_id
                WHERE t2.property_id = t.property_id) AS media_count
         ${joins}
        WHERE ${where.join(' AND ')}
        GROUP BY t.property_id
        ORDER BY last_deal_date ${dirSql} NULLS LAST, last_id DESC
        LIMIT $${params.length+1} OFFSET $${params.length+2}`,
      [...params, limit, offset]
    );
    // နောက်ဆုံး မှတ်တမ်းများကို တစ်ခါတည်း ဖတ် (creator_name · client · property အချက်အလက် အပါ)
    const lastIds = groups.rows.map((g) => g.last_id).filter((x) => x != null);
    const lasts = lastIds.length
      ? (await query(
        `SELECT t.*, p.title AS property_title, p.code AS property_code, p.type AS property_type,
                c.name AS client_name, c.phone AS client_phone, u.full_name AS creator_name,
                (SELECT COUNT(*)::int FROM transaction_media tm WHERE tm.transaction_id = t.id) AS last_media_count
           FROM transactions t
           LEFT JOIN properties p ON p.id = t.property_id
           LEFT JOIN clients c ON c.id = t.client_id
           LEFT JOIN users u ON u.id = t.created_by
          WHERE t.id = ANY($1::int[])`, [lastIds])).rows
      : [];
    const byId = new Map(lasts.map((r) => [r.id, r]));
    const items = groups.rows
      .map((g) => {
        const last = byId.get(g.last_id);
        if (!last) return null; // ⚠️ မှတ်တမ်း ဖျက်လိုက်ခြင်း — လိုင်း ကျော် (UI မကျစေရ)
        return { ...last, property_id: g.property_id, txn_count: g.txn_count, media_count: g.media_count };
      })
      .filter(Boolean);
    return res.json({ total: total.n, page: parseInt(page, 10) || 1, per_page: limit, items, grouped: true });
  }

  const count = await q1(`SELECT COUNT(*)::int AS n ${joins} WHERE ${where.join(' AND ')}`, params);
  const rows = await query(
    `SELECT t.*, p.title AS property_title, p.code AS property_code, p.type AS property_type,
            c.name AS client_name, c.phone AS client_phone, u.full_name AS creator_name,
       (SELECT COUNT(*)::int FROM transaction_media tm WHERE tm.transaction_id = t.id) AS media_count,
       (SELECT ${PHOTOS_COL('tm', false)} FROM transaction_media tm WHERE tm.transaction_id = t.id AND tm.kind='photo') AS photos
     FROM transactions t
     LEFT JOIN properties p ON p.id = t.property_id
     LEFT JOIN clients c ON c.id = t.client_id
     LEFT JOIN users u ON u.id = t.created_by
     WHERE ${where.join(' AND ')}
     ORDER BY t.${sortCol} ${dirSql} NULLS LAST, t.id DESC
     LIMIT $${params.length+1} OFFSET $${params.length+2}`,
    [...params, limit, offset]
  );
  res.json({ total: count.n, page: parseInt(page, 10) || 1, per_page: limit, items: rows.rows });
});

// ---------------- 🏠 PROPERTY ၏ မှတ်တမ်းများ အားလုံး (ကွင်း/ဖတ်ရုံသာ — History view) ----------------
//  History modal အတွက် — အိမ်ခြံမြေ တစ်ခု၏ ရောင်း/ငှား မှတ်တမ်း အားလုံးကို မီဒီယာ
//  (ဓာတ်ပုံ/စာချုပ်/စာရွက်စာတမ်း) နှင့်အတူ တစ်ခါတည်း ပေးသည် (N+1 ခေါ်မှု မဖြစ်စေရ)။
router.get('/property/:propertyId', requirePerm('transactions.view'), async (req, res) => {
  const id = parseInt(req.params.propertyId, 10);
  if (!id) return res.status(400).json({ error: 'Invalid property id' });
  const property = await q1(
    `SELECT id, code, title, type, purpose, status, price, rent_price, currency FROM properties WHERE id = $1`, [id]);
  if (!property) return res.status(404).json({ error: 'Property not found' });

  const rows = (await query(
    `SELECT t.*, c.name AS client_name, c.phone AS client_phone, u.full_name AS creator_name
       FROM transactions t
       LEFT JOIN clients c ON c.id = t.client_id
       LEFT JOIN users u ON u.id = t.created_by
      WHERE t.property_id = $1
      ORDER BY t.deal_date DESC NULLS LAST, t.id DESC`, [id])).rows;
  const ids = rows.map((r) => r.id);
  const media = ids.length
    ? withUrlAll((await query(
      'SELECT * FROM transaction_media WHERE transaction_id = ANY($1::int[]) ORDER BY id', [ids])).rows)
    : [];
  const byTx = new Map();
  for (const m of media) {
    const list = byTx.get(m.transaction_id) || [];
    list.push(m);
    byTx.set(m.transaction_id, list);
  }
  res.json({ property, items: rows.map((t) => ({ transaction: t, media: byTx.get(t.id) || [] })) });
});

// ---------------- GET ONE (with media) ----------------
router.get('/:id', requirePerm('transactions.view'), async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const tx = await q1(
    `SELECT t.*, p.title AS property_title, p.code AS property_code, c.name AS client_name,
            u.full_name AS creator_name
     FROM transactions t
     LEFT JOIN properties p ON p.id = t.property_id
     LEFT JOIN clients c ON c.id = t.client_id
     LEFT JOIN users u ON u.id = t.created_by
     WHERE t.id = $1`, [id]);
  if (!tx) return res.status(404).json({ error: 'Transaction not found' });
  const media = withUrlAll((await query('SELECT * FROM transaction_media WHERE transaction_id = $1 ORDER BY id', [id])).rows);
  res.json({ transaction: tx, media });
});

// ---------------- CREATE ----------------
router.post('/', requirePerm('transactions.create'), async (req, res) => {
  const b = req.body || {};
  if (!b.property_id) return res.status(400).json({ error: 'Property is required' });
  const prop = await q1('SELECT * FROM properties WHERE id = $1', [parseInt(b.property_id, 10)]);
  if (!prop) return res.status(400).json({ error: 'Property not found' });

  const price = b.price !== '' && b.price != null ? parseFloat(b.price) || 0 : (b.kind === 'rent' ? prop.rent_price : prop.price);
  const commission = b.commission !== '' && b.commission != null ? parseFloat(b.commission) || 0 : 0;
  const commission_pct = b.commission_pct != null && b.commission_pct !== '' ? parseFloat(b.commission_pct) || 0 : 0;

  const row = await q1(
    `INSERT INTO transactions (property_id, client_id, kind, price, currency, commission, commission_pct, deal_date, status, notes, agent_name, agent_phone, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING *`,
    [prop.id, b.client_id ? parseInt(b.client_id, 10) : null, b.kind || 'sale', price,
     b.currency || 'MMK', commission, commission_pct, b.deal_date || null, b.status || 'completed', b.notes || '',
     b.agent_name || '', b.agent_phone || '', req.user.id]
  );

  // စာရင်း အခြေအနေ ပြန်ညှိ (sold/rented) — transaction မှ ပြန်တွက်သည်
  // allowRevert:false — ဆိုင်းငံ့ (pending) စာချုပ် အသစ် ထည့်လျှင် ရောင်းထားပြီး status မပျက်စေရ
  await syncPropertyStatus(prop.id, req.user, {
    allowRevert: false, action: 'property_status_sync:create', transactionId: row.id,
  });
  await logActivity(req.user, 'create_transaction', 'transaction', row.id, { kind: row.kind, price });
  res.status(201).json({ transaction: row });
});

// ---------------- UPDATE ----------------
router.put('/:id', requirePerm('transactions.edit'), async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const existing = await q1('SELECT * FROM transactions WHERE id = $1', [id]);
  if (!existing) return res.status(404).json({ error: 'Transaction not found' });
  const b = req.body || {};
  const sets = [];
  const params = [];
  for (const f of ['property_id', 'client_id', 'kind', 'price', 'currency', 'commission', 'commission_pct', 'deal_date', 'status', 'notes', 'agent_name', 'agent_phone']) {
    if (b[f] !== undefined) {
      params.push(b[f]);
      sets.push(`${f} = $${params.length}`);
    }
  }
  if (!sets.length) return res.json({ transaction: existing });
  params.push(id);
  const row = await q1(`UPDATE transactions SET ${sets.join(', ')} WHERE id = $${params.length} RETURNING *`, params);
  const changed = diffFields(existing || {}, b, ['property_id', 'client_id', 'kind', 'price', 'currency', 'commission', 'commission_pct', 'deal_date', 'status', 'notes', 'agent_name', 'agent_phone']);
  await logActivity(req.user, 'update_transaction', 'transaction', id, { changed });

  // 🔁 property status ပြန်ညှိ — ပယ်ဖျက်/ဆိုင်းငံ့/ပြင်လျှင် sold/rented ကျန်မနေစေရ။
  //    property_id ပြောင်းလျှင် အဟောင်း + အသစ် နှစ်ခုလုံး ပြန်စစ်ရသည် (အဟောင်းက ရောင်းပြီး
  //    ကျန်ခဲ့မည် · အသစ်က sold မဖြစ်ရသေး)။
  const touched = new Set([existing.property_id, row.property_id].filter(Boolean));
  for (const pid of touched) {
    await syncPropertyStatus(pid, req.user, {
      allowRevert: true, action: 'property_status_sync:update', transactionId: id,
    });
  }
  res.json({ transaction: row });
});

// ---------------- DELETE ----------------
router.delete('/:id', requirePerm('transactions.delete'), async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const row = await q1('SELECT * FROM transactions WHERE id = $1', [id]);
  if (!row) return res.status(404).json({ error: 'Transaction not found' });
  await q1('DELETE FROM transactions WHERE id = $1', [id]);
  await logActivity(req.user, 'delete_transaction', 'transaction', id);
  // 🔁 property status ပြန်ညှိ — ကုန်ဆုံးသည့် စာချုပ် ဖျက်ပြီးပါက sold/rented ကျန်မနေစေရ
  await syncPropertyStatus(row.property_id, req.user, {
    allowRevert: true, action: 'property_status_sync:delete', transactionId: id,
  });
  res.json({ ok: true });
});

export default router;
