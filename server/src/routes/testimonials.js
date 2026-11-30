import { Router } from 'express';
import { query, q1 } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import { requirePerm } from '../lib/permissions.js';
import { logActivity } from '../lib/audit.js';
import { invalidatePublic } from '../lib/publicCache.js';
// 🌐 Data i18n — ချီးကျူးစာ ဘာသာပြန် (မြန်မာ မူရင်း မထိ)
import { normalizeI18nInput } from '../lib/i18n.js';

const router = Router();

// Admin — အကုန် (approve/pending အပါအဝင်)
router.get('/', requireAuth, requirePerm('testimonials.manage'), async (req, res) => {
  const rows = await query(
    `SELECT t.id, t.name, t.role, t.content, t.rating, t.approved, t.sort_order, t.agent_id,
            t.created_by, t.created_at, a.name AS agent_name, t.i18n
     FROM testimonials t LEFT JOIN agents a ON a.id = t.agent_id
     ORDER BY t.sort_order DESC, t.id DESC LIMIT 2000`
  );
  res.json({ items: rows.rows });
});

router.post('/', requireAuth, requirePerm('testimonials.manage'), async (req, res) => {
  const b = req.body || {};
  if (!b.name || !String(b.name).trim()) return res.status(400).json({ error: 'အမည် ထည့်ပါ' });
  if (!b.content || !String(b.content).trim()) return res.status(400).json({ error: 'ချီးကျူးစာ ထည့်ပါ' });
  const rating = Math.max(1, Math.min(5, parseInt(b.rating, 10) || 5));
  // 🌐 ဘာသာပြန် (ပါလာမှ)
  const tr = normalizeI18nInput(b.i18n, 'testimonials');
  const row = await q1(
    `INSERT INTO testimonials (name, role, content, rating, approved, sort_order, agent_id, created_by, i18n)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb) RETURNING *`,
    [String(b.name).trim().slice(0, 120), String(b.role || '').trim().slice(0, 120),
     String(b.content).trim(), rating, b.approved !== false,
     Math.max(0, parseInt(b.sort_order, 10) || 0),
     b.agent_id ? parseInt(b.agent_id, 10) : null, req.user.id, tr.ok ? tr.value : '{}']
  );
  invalidatePublic('testimonials'); // website About စာမျက်နှာ cache ကို ချက်ချင်း သက်တမ်းတိုး
  await logActivity(req.user, 'create_testimonial', 'testimonial', row.id, { name: row.name });
  res.status(201).json({ item: row });
});

router.put('/:id', requireAuth, requirePerm('testimonials.manage'), async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const row = await q1('SELECT * FROM testimonials WHERE id = $1', [id]);
  if (!row) return res.status(404).json({ error: 'မတွေ့ပါ' });
  const b = req.body || {};
  const name = b.name !== undefined ? String(b.name).trim().slice(0, 120) : row.name;
  const content = b.content !== undefined ? String(b.content).trim() : row.content;
  if (!name) return res.status(400).json({ error: 'အမည် ထည့်ပါ' });
  if (!content) return res.status(400).json({ error: 'ချီးကျူးစာ ထည့်ပါ' });
  const rating = b.rating !== undefined ? Math.max(1, Math.min(5, parseInt(b.rating, 10) || 5)) : row.rating;
  const sets = ['name=$1', 'role=$2', 'content=$3', 'rating=$4', 'approved=$5', 'sort_order=$6', 'agent_id=$7'];
  const params = [name, b.role !== undefined ? String(b.role).trim().slice(0, 120) : row.role, content,
    rating, b.approved !== undefined ? !!b.approved : row.approved,
    b.sort_order !== undefined ? Math.max(0, parseInt(b.sort_order, 10) || 0) : row.sort_order,
    b.agent_id !== undefined ? (b.agent_id ? parseInt(b.agent_id, 10) : null) : row.agent_id];
  // 🌐 ဘာသာပြန် — b.i18n ပါလာမှသာ ထိ
  const tr = normalizeI18nInput(b.i18n, 'testimonials');
  if (tr.ok) { params.push(tr.value); sets.push(`i18n = $${params.length}::jsonb`); }
  params.push(id);
  const updated = await q1(
    `UPDATE testimonials SET ${sets.join(', ')} WHERE id=$${params.length} RETURNING *`, params
  );
  invalidatePublic('testimonials'); // website About စာမျက်နှာ cache ကို ချက်ချင်း သက်တမ်းတိုး
  await logActivity(req.user, 'update_testimonial', 'testimonial', id, { name });
  res.json({ item: updated });
});

router.delete('/:id', requireAuth, requirePerm('testimonials.manage'), async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const row = await q1('SELECT * FROM testimonials WHERE id = $1', [id]);
  if (!row) return res.status(404).json({ error: 'မတွေ့ပါ' });
  await q1('DELETE FROM testimonials WHERE id = $1', [id]);
  invalidatePublic('testimonials'); // website About စာမျက်နှာ cache ကို ချက်ချင်း သက်တမ်းတိုး
  await logActivity(req.user, 'delete_testimonial', 'testimonial', id, { name: row.name });
  res.json({ ok: true });
});

export default router;
