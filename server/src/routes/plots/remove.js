// ⚙️ routes/plots/remove.js — plots.js မှ ခွဲထုတ် (2026-12-02)
import { Router } from 'express';
import { bust, logActivity, q1 } from './shared.js';

const router = Router();

router.delete('/:id', async (req, res) => {
  const id = String(req.params.id || '');
  const row = await q1(`DELETE FROM plot_layers WHERE set_id = $1 RETURNING set_id`, [id]);
  bust();
  if (!row) return res.status(404).json({ error: 'မတွေ့ပါ' });
  await logActivity(req.user, 'delete_plot_layer', 'plots', id, null);
  res.json({ ok: true, id: row.set_id });
});

export default router;
