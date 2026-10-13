import { Router } from 'express';
import { query, q1 } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import { requirePerm } from '../lib/permissions.js';
import { logActivity, diffFields } from '../lib/audit.js';
import { syncPropertyStatus } from '../lib/propertyStatus.js';
import { withUrlAll, PHOTOS_COL } from '../lib/media.js';

const router = Router();
router.use(requireAuth);

// ---------------- LIST ----------------
router.get('/', requirePerm('transactions.view'), async (req, res) => {
  const { q, kind, status, property_id, client_id, from, to, page = 1, per_page = 20, sort = 'deal_date', dir = 'desc' } = req.query;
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
  const dirSql = dir === 'asc' ? 'ASC' : 'DESC';

  const count = await q1(`SELECT COUNT(*)::int AS n FROM transactions t LEFT JOIN properties p ON p.id=t.property_id LEFT JOIN clients c ON c.id=t.client_id WHERE ${where.join(' AND ')}`, params);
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
     ORDER BY t.${sort} ${dirSql} NULLS LAST, t.id DESC
     LIMIT $${params.length+1} OFFSET $${params.length+2}`,
    [...params, limit, offset]
  );
  res.json({ total: count.n, page: parseInt(page, 10) || 1, per_page: limit, items: rows.rows });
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
