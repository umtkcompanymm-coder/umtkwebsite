import { Router } from 'express';
import { query, q1 } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import { requirePerm } from '../lib/permissions.js';
import { logActivity, diffFields } from '../lib/audit.js';
import { invalidatePublic } from '../lib/publicCache.js';
import { upload, UPLOAD_DIR, fixMojibake, verifyUploadContent } from '../middleware/upload.js';
import fs from 'fs';
import path from 'path';

const router = Router();
router.use(requireAuth, requirePerm('knowledge.manage'));

const FIELDS = ['title', 'body', 'sort_order', 'active', 'category', 'pinned', 'cover_emoji', 'cover_color', 'post_type', 'excerpt', 'interviewee'];

// ခွင့်ပြုထားသော post type — article (ဆောင်းပါး) · qa (Q&A) · interview (အင်တာဗျူး)
const POST_TYPES = ['article', 'qa', 'interview'];

router.get('/', async (req, res) => {
  const rows = await query(
    `SELECT id, title, body, post_type, excerpt, interviewee, sort_order, active, category, pinned, cover_emoji, cover_color, views, created_at, updated_at
     FROM knowledge ORDER BY pinned DESC, created_at DESC, id DESC`
  );
  res.json({ items: rows.rows });
});

router.post('/', async (req, res) => {
  const b = req.body || {};
  if (!b.title || !String(b.title).trim()) return res.status(400).json({ error: 'ခေါင်းစဉ် ထည့်ရပါမည်' });
  const postType = POST_TYPES.includes(b.post_type) ? b.post_type : 'article';
  const row = await q1(
    `INSERT INTO knowledge (title, body, post_type, excerpt, interviewee, sort_order, active, category, pinned, cover_emoji, cover_color, created_by, updated_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$12) RETURNING *`,
    [String(b.title).trim(), b.body || '', postType, String(b.excerpt || '').trim(), String(b.interviewee || '').trim(), Math.max(0, parseInt(b.sort_order, 10) || 0), b.active !== false, String(b.category || '').trim(), b.pinned === true, String(b.cover_emoji || '').trim().slice(0, 8), String(b.cover_color || '').trim().slice(0, 16), req.user.id]
  );
  await logActivity(req.user, 'create_knowledge', 'knowledge', row.id, { title: row.title });
  invalidatePublic('knowledge'); // website Knowledge page cache ကို ချက်ချင်း သက်တမ်းတိုး
  res.status(201).json({ article: row });
});

router.put('/:id', async (req, res) => {
  const b = req.body || {};
  const old = await q1('SELECT * FROM knowledge WHERE id = $1', [parseInt(req.params.id, 10)]);
  const sets = [];
  const params = [];
  for (const f of FIELDS) {
    if (b[f] === undefined) continue;
    if (f === 'sort_order') { params.push(Math.max(0, parseInt(b[f], 10) || 0)); sets.push(`sort_order = $${params.length}`); }
    else if (f === 'active') { params.push(b[f] !== false); sets.push(`active = $${params.length}`); }
    else if (f === 'pinned') { params.push(b[f] === true); sets.push(`pinned = $${params.length}`); }
    else if (f === 'post_type') { params.push(POST_TYPES.includes(b[f]) ? b[f] : 'article'); sets.push(`post_type = $${params.length}`); }
    else { params.push(String(b[f] ?? '')); sets.push(`${f} = $${params.length}`); }
  }
  if (!sets.length) return res.status(400).json({ error: 'Nothing to update' });
  sets.push(`updated_at = now()`, `updated_by = $${params.length + 1}`);
  params.push(req.user.id);
  params.push(parseInt(req.params.id, 10));
  const row = await q1(`UPDATE knowledge SET ${sets.join(', ')} WHERE id = $${params.length} RETURNING *`, params);
  await logActivity(req.user, 'update_knowledge', 'knowledge', row.id, { title: row.title, changed: diffFields(old || {}, b, FIELDS) });
  invalidatePublic('knowledge'); // website Knowledge page cache ကို ချက်ချင်း သက်တမ်းတိုး
  res.json({ article: row });
});

router.delete('/:id', async (req, res) => {
  const id = parseInt(req.params.id, 10);
  await q1('DELETE FROM knowledge WHERE id = $1', [id]);
  await logActivity(req.user, 'delete_knowledge', 'knowledge', id);
  invalidatePublic('knowledge'); // website Knowledge page cache ကို ချက်ချင်း သက်တမ်းတိုး
  res.json({ ok: true });
});

router.get('/:id/files', async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const rows = await query(
    `SELECT id, knowledge_id, kind, filename, original_name, mime, size, caption, created_at
     FROM knowledge_files WHERE knowledge_id = $1 ORDER BY id ASC`,
    [id]
  );
  res.json({ files: rows.rows.map(({ data, ...rest }) => ({ ...rest, url: `/uploads/${rest.kind}/${rest.filename}` })) });
});

router.post('/:id/files', upload.single('file'), verifyUploadContent, async (req, res) => {
  const knowledgeId = parseInt(req.params.id, 10);
  const article = await q1('SELECT id FROM knowledge WHERE id = $1', [knowledgeId]);
  if (!article) return res.status(404).json({ error: 'Article not found' });
  if (!req.file) return res.status(400).json({ error: 'No file uploaded' });

  const kind = req.body.kind || (req.file.destination.includes('video') ? 'video' : req.file.destination.includes('photo') ? 'photo' : 'document');
  const row = await q1(
    `INSERT INTO knowledge_files (knowledge_id, kind, filename, original_name, mime, size, caption, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
    [knowledgeId, kind, req.file.filename, fixMojibake(req.file.originalname), req.file.mimetype, req.file.size, req.body.caption || '', req.user.id]
  );
  await logActivity(req.user, 'upload_knowledge_file', 'knowledge', knowledgeId, { file: row.original_name, kind: row.kind });
  invalidatePublic('knowledge'); // website Knowledge page cache ကို ချက်ချင်း သက်တမ်းတိုး
  const { data, ...rest } = row;
  res.status(201).json({ file: { ...rest, url: `/uploads/${rest.kind}/${rest.filename}` } });
});

router.delete('/files/:fileId', async (req, res) => {
  const fileId = parseInt(req.params.fileId, 10);
  const row = await q1('SELECT * FROM knowledge_files WHERE id = $1', [fileId]);
  if (!row) return res.status(404).json({ error: 'File not found' });
  try { fs.unlinkSync(path.join(UPLOAD_DIR, row.kind, row.filename)); } catch {}
  await q1('DELETE FROM knowledge_files WHERE id = $1', [fileId]);
  await logActivity(req.user, 'delete_knowledge_file', 'knowledge', row.knowledge_id, { file: row.original_name });
  invalidatePublic('knowledge'); // website Knowledge page cache ကို ချက်ချင်း သက်တမ်းတိုး
  res.json({ ok: true });
});

export default router;
