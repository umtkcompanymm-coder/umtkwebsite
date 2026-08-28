import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { query, q1 } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import { requirePerm } from '../lib/permissions.js';
import { logActivity } from '../lib/audit.js';
import { isPrimaryAdmin, setZipPassword } from '../lib/zipPassword.js';

const router = Router();
router.use(requireAuth);

// ---------------- USER GROUPS ----------------
router.get('/groups', requirePerm('groups.manage'), async (req, res) => {
  const rows = await query(
    `SELECT g.id, g.name, g.description, g.permissions, g.created_at, COUNT(u.id)::int AS user_count
     FROM user_groups g LEFT JOIN users u ON u.group_id = g.id
     GROUP BY g.id ORDER BY g.id`);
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

// ---------------- USERS ----------------
router.get('/users', requirePerm('users.manage'), async (req, res) => {
  const rows = await query(
    `SELECT u.id, u.username, u.full_name, u.email, u.phone, u.role, u.group_id,
            u.permissions, u.active, u.last_login, u.created_at, g.name AS group_name,
            u.plan_tier, u.plan_until, u.agent_verified, u.listing_limit
     FROM users u LEFT JOIN user_groups g ON g.id = u.group_id
     ORDER BY u.id`);
  res.json({ items: rows.rows });
});

router.post('/users', requirePerm('users.manage'), async (req, res) => {
  const b = req.body || {};
  if (!b.username || !b.password) return res.status(400).json({ error: 'Username and password required' });
  const hash = await bcrypt.hash(b.password, 10);
  try {
    const row = await q1(
      `INSERT INTO users (username, password_hash, full_name, email, phone, role, group_id, permissions, active)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id, username, full_name, role, group_id, permissions, active`,
      [b.username.trim(), hash, b.full_name || '', b.email || '', b.phone || '', b.role || 'staff',
       b.group_id ? parseInt(b.group_id, 10) : null, Array.isArray(b.permissions) ? b.permissions : [], b.active !== false]
    );
    await logActivity(req.user, 'create_user', 'user', row.id, { username: row.username });
    res.status(201).json({ user: row });
  } catch (e) {
    if (e.code === '23505') return res.status(400).json({ error: 'Username already exists' });
    throw e;
  }
});

router.put('/users/:id', requirePerm('users.manage'), async (req, res) => {
  const b = req.body || {};
  const sets = [];
  const params = [];
  for (const f of ['full_name', 'email', 'phone', 'role', 'active', 'listing_limit']) {
    if (b[f] !== undefined) { params.push(b[f]); sets.push(`${f} = $${params.length}`); }
  }
  if (b.group_id !== undefined) { params.push(b.group_id ? parseInt(b.group_id, 10) : null); sets.push(`group_id = $${params.length}`); }
  if (Array.isArray(b.permissions)) { params.push(b.permissions); sets.push(`permissions = $${params.length}`); }
  // Monetization — agent အကောင့်၏ လစဉ်ကြေးအစီအစဉ် (plan_tier = free|paid · plan_until = သက်တမ်းဆုံးရက်)
  if (b.plan_tier !== undefined) { params.push(['free', 'totally_free', 'paid'].includes(b.plan_tier) ? b.plan_tier : 'free'); sets.push(`plan_tier = $${params.length}`); }
  if (b.plan_until !== undefined) {
    const d = b.plan_until ? new Date(b.plan_until) : null;
    params.push(d && !isNaN(d.getTime()) ? d.toISOString() : null);
    sets.push(`plan_until = $${params.length}`);
  }
  if (b.agent_verified !== undefined) { params.push(!!b.agent_verified); sets.push(`agent_verified = $${params.length}`); }
  if (!sets.length) return res.status(400).json({ error: 'Nothing to update' });
  params.push(parseInt(req.params.id, 10));
  const row = await q1(`UPDATE users SET ${sets.join(', ')} WHERE id = $${params.length} RETURNING id, username, full_name, email, phone, role, group_id, permissions, active, plan_tier, plan_until, agent_verified, listing_limit`, params);
  await logActivity(req.user, 'update_user', 'user', row.id, { username: row.username });
  res.json({ user: row });
});

router.post('/users/:id/reset-password', requirePerm('users.manage'), async (req, res) => {
  const b = req.body || {};
  if (!b.password || b.password.length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters' });
  const hash = await bcrypt.hash(b.password, 10);
  await q1('UPDATE users SET password_hash = $1 WHERE id = $2', [hash, parseInt(req.params.id, 10)]);
  await logActivity(req.user, 'reset_password', 'user', parseInt(req.params.id, 10));
  // အဓိက admin ၏ စကားဝှက်ကို reset လုပ်ပါက backup ZIP password ကိုလည်း ထပ်တူပြုသည်
  if (await isPrimaryAdmin(parseInt(req.params.id, 10))) await setZipPassword(b.password);
  res.json({ ok: true });
});

router.delete('/users/:id', requirePerm('users.manage'), async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (id === req.user.id) return res.status(400).json({ error: 'Cannot delete your own account' });
  await q1('DELETE FROM users WHERE id = $1', [id]);
  await logActivity(req.user, 'delete_user', 'user', id);
  res.json({ ok: true });
});

// ---------------- ACTIVITY LOGS ----------------
router.get('/activity', requirePerm('activity.view'), async (req, res) => {
  const { q, action, entity, page = 1, per_page = 30 } = req.query;
  const where = ['1=1'];
  const params = [];
  if (q) { where.push(`(username ILIKE $${params.length+1} OR action ILIKE $${params.length+1} OR entity_type ILIKE $${params.length+1})`); params.push(`%${q}%`); }
  if (action) { where.push(`action = $${params.length+1}`); params.push(action); }
  if (entity) { where.push(`entity_type = $${params.length+1}`); params.push(entity); }
  const limit = Math.min(parseInt(per_page, 10) || 30, 200);
  const offset = (Math.max(parseInt(page, 10) || 1, 1) - 1) * limit;
  const count = await q1(`SELECT COUNT(*)::int AS n FROM activity_logs WHERE ${where.join(' AND ')}`, params);
  const rows = await query(
    `SELECT * FROM activity_logs WHERE ${where.join(' AND ')}
     ORDER BY created_at DESC LIMIT $${params.length+1} OFFSET $${params.length+2}`,
    [...params, limit, offset]
  );
  res.json({ total: count.n, items: rows.rows });
});

// ---------------- PROPERTY CHANGE HISTORY (global) ----------------
router.get('/property-history', requirePerm('history.view'), async (req, res) => {
  const { property_id, page = 1, per_page = 30 } = req.query;
  const where = ['1=1'];
  const params = [];
  if (property_id) { where.push(`ph.property_id = $${params.length+1}`); params.push(parseInt(property_id, 10)); }
  const limit = Math.min(parseInt(per_page, 10) || 30, 200);
  const offset = (Math.max(parseInt(page, 10) || 1, 1) - 1) * limit;
  const count = await q1(`SELECT COUNT(*)::int AS n FROM property_history ph WHERE ${where.join(' AND ')}`, params);
  const rows = await query(
    `SELECT ph.*, p.title AS property_title, p.code AS property_code
     FROM property_history ph LEFT JOIN properties p ON p.id = ph.property_id
     WHERE ${where.join(' AND ')} ORDER BY ph.changed_at DESC LIMIT $${params.length+1} OFFSET $${params.length+2}`,
    [...params, limit, offset]
  );
  res.json({ total: count.n, items: rows.rows });
});

// ---------------- INQUIRIES (from website) ----------------
// Dashboard အတွက် — မဖတ်ရသေးသော (status='new') မေးမြန်းချက် အရေအတွက်
router.get('/inquiries/new-count', requirePerm('inquiries.manage'), async (req, res) => {
  const row = await q1("SELECT COUNT(*)::int AS n FROM inquiries WHERE status = 'new'");
  res.json({ count: row.n });
});

router.get('/inquiries', requirePerm('inquiries.manage'), async (req, res) => {
  const { status, page = 1, per_page = 30 } = req.query;
  const where = ['1=1'];
  const params = [];
  // inquiries.status ကို ရှင်းရှင်းလင်းလင်း သုံးရန် — properties JOIN ကြောင့် ambiguous မဖြစ်စေရန်
  if (status) { where.push(`i.status = $${params.length+1}`); params.push(status); }
  const limit = Math.min(parseInt(per_page, 10) || 30, 200);
  const offset = (Math.max(parseInt(page, 10) || 1, 1) - 1) * limit;
  const count = await q1(`SELECT COUNT(*)::int AS n FROM inquiries i WHERE ${where.join(' AND ')}`, params);
  const rows = await query(
    `SELECT i.*, p.title AS property_title, p.code AS property_code
     FROM inquiries i LEFT JOIN properties p ON p.id = i.property_id
     WHERE ${where.join(' AND ')} ORDER BY i.created_at DESC LIMIT $${params.length+1} OFFSET $${params.length+2}`,
    [...params, limit, offset]
  );
  res.json({ total: count.n, items: rows.rows });
});

// တစ်ခုချင်းစီ အသေးစိတ် — NotificationsBell မှ နှိပ်လျှင် detail page သို့ သွားရန်
router.get('/inquiries/:id', requirePerm('inquiries.manage'), async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!id) return res.status(400).json({ error: 'id မမှန်ပါ' });
  const row = await q1(
    `SELECT i.*, p.title AS property_title, p.code AS property_code,
            c.name AS client_name, c.phone AS client_phone, c.email AS client_email
     FROM inquiries i
     LEFT JOIN properties p ON p.id = i.property_id
     LEFT JOIN clients c ON c.id = i.client_id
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

// ---------------- WANTED LISTINGS (Website မှ ဝယ်လိုသူ စာရင်းများ) ----------------
// agents များ ကြည့်၍ status ပြောင်း · ကိုက်ညီသော စာရင်း (matched_property_id) ချိတ် · ဆက်သွယ်နိုင်
router.get('/wanted/new-count', requirePerm('wanted.manage'), async (req, res) => {
  const row = await q1("SELECT COUNT(*)::int AS n FROM wanted_listings WHERE status = 'new'");
  res.json({ count: row.n });
});

router.get('/wanted', requirePerm('wanted.manage'), async (req, res) => {
  const { status, page = 1, per_page = 30 } = req.query;
  const where = ['1=1'];
  const params = [];
  if (status) { where.push(`w.status = $${params.length + 1}`); params.push(status); }
  const limit = Math.min(parseInt(per_page, 10) || 30, 200);
  const offset = (Math.max(parseInt(page, 10) || 1, 1) - 1) * limit;
  const count = await q1(`SELECT COUNT(*)::int AS n FROM wanted_listings w WHERE ${where.join(' AND ')}`, params);
  const rows = await query(
    `SELECT w.*, mp.title AS matched_property_title, mp.code AS matched_property_code,
            c.name AS client_name
     FROM wanted_listings w
     LEFT JOIN properties mp ON mp.id = w.matched_property_id
     LEFT JOIN clients c ON c.id = w.client_id
     WHERE ${where.join(' AND ')} ORDER BY w.created_at DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, limit, offset]
  );
  res.json({ total: count.n, items: rows.rows });
});

router.get('/wanted/:id', requirePerm('wanted.manage'), async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!id) return res.status(400).json({ error: 'id မမှန်ပါ' });
  const row = await q1(
    `SELECT w.*, mp.title AS matched_property_title, mp.code AS matched_property_code,
            c.name AS client_name, c.phone AS client_phone, c.email AS client_email
     FROM wanted_listings w
     LEFT JOIN properties mp ON mp.id = w.matched_property_id
     LEFT JOIN clients c ON c.id = w.client_id
     WHERE w.id = $1`, [id]
  );
  if (!row) return res.status(404).json({ error: 'စာရင်း မတွေ့ပါ' });
  res.json({ wanted: row });
});

// status (new/contacted/matched/closed) · matched_property_id (ကိုက်ညီသော စာရင်း) · notes
router.patch('/wanted/:id', requirePerm('wanted.manage'), async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!id) return res.status(400).json({ error: 'id မမှန်ပါ' });
  const b = req.body || {};
  const row = await q1(
    `UPDATE wanted_listings SET status = $1, matched_property_id = $2, notes = COALESCE($3, notes), updated_at = now()
     WHERE id = $4 RETURNING *`,
    [['new', 'contacted', 'matched', 'closed'].includes(b.status) ? b.status : 'new',
     b.matched_property_id ? parseInt(b.matched_property_id, 10) : null,
     b.notes !== undefined ? String(b.notes) : null,
     id]
  );
  res.json({ wanted: row });
});

router.delete('/wanted/:id', requirePerm('wanted.manage'), async (req, res) => {
  await q1('DELETE FROM wanted_listings WHERE id = $1', [parseInt(req.params.id, 10)]);
  res.json({ ok: true });
});

// ---------------- PROPERTY ALERTS (Website မှ စာရင်းသွင်းသူများ) ----------------
router.get('/alerts', requirePerm('settings.manage'), async (req, res) => {
  const rows = await query(
    `SELECT id, email, phone, township, region, purpose, type, max_price, active, created_at, last_notified_at
     FROM property_alerts ORDER BY id DESC LIMIT 500`);
  res.json({ items: rows.rows });
});

router.delete('/alerts/:id', requirePerm('settings.manage'), async (req, res) => {
  await q1('DELETE FROM property_alerts WHERE id = $1', [parseInt(req.params.id, 10)]);
  res.json({ ok: true });
});

export default router;
