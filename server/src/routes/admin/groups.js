// 🧩 admin — GROUPS — CRUD
// ⚠️ route order ကို မ ပြောင်းရ (sub-path နှင့် `:id` တိုက်မိမှု)
import { Router } from 'express';
import { query, q1 } from '../../db.js';
import { requirePerm } from '../../lib/permissions.js';
import { logActivity } from '../../lib/audit.js';
const router = Router();

// ---------------- USER GROUPS ----------------
router.get('/groups', requirePerm('groups.manage'), async (req, res) => {
  const rows = await query(
    `SELECT g.id, g.name, g.description, g.permissions, g.created_at, COUNT(u.id)::int AS user_count
     FROM user_groups g LEFT JOIN users u ON u.group_id = g.id
     GROUP BY g.id ORDER BY g.id LIMIT 200`);
  res.json({ items: rows.rows });
});


router.post('/groups', requirePerm('groups.manage'), async (req, res) => {
  const b = req.body || {};
  if (!b.name || !b.name.trim()) return res.status(400).json({ error: 'Group name required' });
  try {
    const row = await q1(
      `INSERT INTO user_groups (name, description, permissions) VALUES ($1,$2,$3)
       RETURNING id, name, description, permissions`,
      [b.name.trim(), b.description || '', Array.isArray(b.permissions) ? b.permissions : []]
    );
    await logActivity(req.user, 'create_group', 'user_group', row.id, { name: row.name });
    res.status(201).json({ group: row });
  } catch (e) {
    if (e.code === '23505') return res.status(400).json({ error: 'Group name already exists' });
    throw e;
  }
});


router.put('/groups/:id', requirePerm('groups.manage'), async (req, res) => {
  const b = req.body || {};
  const sets = [];
  const params = [];
  if (b.name !== undefined) { params.push(b.name.trim()); sets.push(`name = $${params.length}`); }
  if (b.description !== undefined) { params.push(b.description || ''); sets.push(`description = $${params.length}`); }
  if (Array.isArray(b.permissions)) { params.push(b.permissions); sets.push(`permissions = $${params.length}`); }
  if (!sets.length) return res.status(400).json({ error: 'Nothing to update' });
  params.push(parseInt(req.params.id, 10));
  const row = await q1(`UPDATE user_groups SET ${sets.join(', ')} WHERE id = $${params.length} RETURNING id, name, description, permissions`, params);
  await logActivity(req.user, 'update_group', 'user_group', row.id, { name: row.name });
  res.json({ group: row });
});


router.delete('/groups/:id', requirePerm('groups.manage'), async (req, res) => {
  const id = parseInt(req.params.id, 10);
  await q1('DELETE FROM user_groups WHERE id = $1', [id]);
  await logActivity(req.user, 'delete_group', 'user_group', id);
  res.json({ ok: true });
});

export default router;
