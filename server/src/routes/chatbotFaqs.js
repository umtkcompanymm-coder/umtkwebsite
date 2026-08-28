import { Router } from 'express';
import { query, q1 } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import { requirePerm } from '../lib/permissions.js';
import { logActivity, diffFields } from '../lib/audit.js';
import { invalidatePublic } from '../lib/publicCache.js';

const router = Router();
router.use(requireAuth, requirePerm('chatbot.manage'));

const FIELDS = ['question', 'keywords', 'answer', 'sort_order', 'active'];

router.get('/', async (req, res) => {
  const rows = await query(
    `SELECT id, question, keywords, answer, sort_order, active, created_at, updated_at
     FROM chatbot_faqs ORDER BY sort_order ASC, id ASC`
  );
  res.json({ items: rows.rows });
});

// ---- Suggestion chips (chat widget မှာ ပြမည့် မေးခွန်း ခလုတ်များ) ----
// ⚠️ ဤ /chips routes များကို /:id မတိုင်မီ ထားရမည် — Express က အစဉ်လိုက် ကိုက်ညီသည် ("chips" သည် id နှင့် မရောရန်)
// settings ထဲတွင် JSON array အဖြစ် သိမ်းသည် — "ဆက်သွယ်ရန်" chip က အမြဲ client ဘက်တွင် ပထမဆုံး ပြသည်
const CHIPS_KEY = 'chatbot_chips';
function parseChips(value) {
  try {
    const a = JSON.parse(value || '[]');
    return Array.isArray(a) ? a.map((c) => String(c).trim()).filter(Boolean).slice(0, 12) : [];
  } catch { return []; }
}

router.get('/chips', async (req, res) => {
  const row = await q1(`SELECT value FROM settings WHERE key = $1`, [CHIPS_KEY]);
  res.json({ chips: parseChips(row?.value) });
});

router.put('/chips', async (req, res) => {
  const b = req.body || {};
  const chips = (Array.isArray(b.chips) ? b.chips : []).map((c) => String(c).trim()).filter(Boolean).slice(0, 12);
  await q1(
    `INSERT INTO settings (key, value) VALUES ($1, $2)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
    [CHIPS_KEY, JSON.stringify(chips)]
  );
  await logActivity(req.user, 'update_chatbot_chips', 'settings', null, { count: chips.length });
  invalidatePublic('chatbot-faqs');
  res.json({ chips });
});

router.post('/', async (req, res) => {
  const b = req.body || {};
  if (!b.question || !String(b.question).trim()) return res.status(400).json({ error: 'မေးခွန်း ထည့်ရပါမည်' });
  const row = await q1(
    `INSERT INTO chatbot_faqs (question, keywords, answer, sort_order, active, created_by, updated_by)
     VALUES ($1,$2,$3,$4,$5,$6,$6) RETURNING *`,
    [
      String(b.question).trim(),
      String(b.keywords || '').trim(),
      String(b.answer || ''),
      Math.max(0, parseInt(b.sort_order, 10) || 0),
      b.active !== false,
      req.user.id,
    ]
  );
  await logActivity(req.user, 'create_chatbot_faq', 'chatbot_faq', row.id, { question: row.question });
  invalidatePublic('chatbot-faqs');
  res.status(201).json({ faq: row });
});

router.put('/:id', async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!Number.isFinite(id)) return res.status(400).json({ error: 'Invalid id' });
  const b = req.body || {};
  const old = await q1('SELECT * FROM chatbot_faqs WHERE id = $1', [id]);
  if (!old) return res.status(404).json({ error: 'FAQ not found' });
  const sets = [];
  const params = [];
  for (const f of FIELDS) {
    if (b[f] === undefined) continue;
    if (f === 'sort_order') { params.push(Math.max(0, parseInt(b[f], 10) || 0)); sets.push(`sort_order = $${params.length}`); }
    else if (f === 'active') { params.push(b[f] !== false); sets.push(`active = $${params.length}`); }
    else { params.push(String(b[f] ?? '')); sets.push(`${f} = $${params.length}`); }
  }
  if (!sets.length) return res.status(400).json({ error: 'Nothing to update' });
  sets.push(`updated_at = now()`, `updated_by = $${params.length + 1}`);
  params.push(req.user.id);
  params.push(parseInt(req.params.id, 10));
  const row = await q1(`UPDATE chatbot_faqs SET ${sets.join(', ')} WHERE id = $${params.length} RETURNING *`, params);
  await logActivity(req.user, 'update_chatbot_faq', 'chatbot_faq', row.id, { question: row.question, changed: diffFields(old || {}, b, FIELDS) });
  invalidatePublic('chatbot-faqs');
  res.json({ faq: row });
});

router.delete('/:id', async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!Number.isFinite(id)) return res.status(400).json({ error: 'Invalid id' });
  await q1('DELETE FROM chatbot_faqs WHERE id = $1', [id]);
  await logActivity(req.user, 'delete_chatbot_faq', 'chatbot_faq', id);
  invalidatePublic('chatbot-faqs');
  res.json({ ok: true });
});

export default router;
