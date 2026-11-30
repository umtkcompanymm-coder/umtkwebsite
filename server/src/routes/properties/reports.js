// 🚩 Listing reports — `routes/properties.js` မှ ခွဲထုတ်သည် (ကုဒ် လိုင်း အတိအကျ ရွှေ့သာ · logic မ ပြင်)
import { Router } from 'express';
import { q1 } from '../../db.js';
import { requirePerm } from '../../lib/permissions.js';
import { logActivity } from '../../lib/audit.js';
import { listPropertyReports } from '../../lib/propertyReports.js';
import { getDeleteImpact, deletePropertyRow } from '../../lib/propertyDeletion.js';

const router = Router();
// ============================================================
//  🚩 Listing reports (scam/spam ကာကွယ်ရေး)
//  Website 🚩 Report ခလုတ်မှ ဝင်လာသော သတင်းပို့ချက်များကို
//  admin မှ ကြည့် → ဖြေရှင်း (resolve) သို့မဟုတ် စာရင်း ဖျက် (takedown)
//  (/:id route ရှေ့တွင် ထားရမည် — 'reports' ကို id အဖြစ် မဖတ်စေရန်)
// ============================================================
router.get('/reports', requirePerm('properties.edit'), async (req, res) => {
  const status = req.query.status === 'resolved' ? 'resolved' : 'open';
  // query ကို lib/propertyReports.js မှ — `/api/admin/db-health` (ops စစ်ဆေးမှု) ကလည်း
  // အတိအကျ တူညီသော SQL ကို သုံးသည် (route ကျိုးလျှင် health check က ချက်ချင်း ပြမည်)
  const items = await listPropertyReports(status);
  const openCount = await q1(`SELECT COUNT(*)::int AS n FROM property_reports WHERE status = 'open'`);
  res.json({ items, open_count: openCount.n });
});

router.patch('/reports/:id', requirePerm('properties.edit'), async (req, res) => {
  const { status } = req.body || {};
  if (status !== 'resolved' && status !== 'open') return res.status(400).json({ error: 'status မမှန်ပါ' });
  const row = await q1(
    `UPDATE property_reports SET status = $1, resolved_by = $2, resolved_at = now()
     WHERE id = $3 RETURNING *`,
    [status, status === 'resolved' ? req.user.id : null, parseInt(req.params.id, 10)]
  );
  if (!row) return res.status(404).json({ error: 'Report not found' });
  await logActivity(req.user, 'property_report_resolve', 'property', row.property_id, { report_id: row.id, status });
  res.json({ report: row });
});

// takedown — report ကို resolve လုပ်ပြီး စာရင်းကို ဖျက်သည် (scam အတည်ပြုလျှင်)
router.delete('/reports/:id', requirePerm('properties.edit'), async (req, res) => {
  const row = await q1(`SELECT * FROM property_reports WHERE id = $1`, [parseInt(req.params.id, 10)]);
  if (!row) return res.status(404).json({ error: 'Report not found' });
  const prop = await q1(`SELECT id, code, title FROM properties WHERE id = $1`, [row.property_id]);
  let deleted = false;
  let hidden = false;
  if (prop) {
    // 🚩 အရောင်းအဝယ် မှတ်တမ်း ရှိလျှင် မ ဖျက် — Website မှ ဖျောက်သာ (ကော်မရှင်/ဒေတာ မ ပျောက်စေရ)
    if ((await getDeleteImpact(prop.id)).can_delete) {
      await deletePropertyRow(req, prop, 'property_report_takedown');
      deleted = true;
    } else {
      await q1('UPDATE properties SET is_active = false, updated_at = now(), updated_by = $2 WHERE id = $1', [prop.id, req.user.id]);
      hidden = true;
    }
  }
  await q1(`UPDATE property_reports SET status = 'resolved', resolved_by = $1, resolved_at = now() WHERE id = $2`,
    [req.user.id, row.id]);
  await logActivity(req.user, 'property_report_takedown', 'property', row.property_id, {
    report_id: row.id, code: prop?.code || '', title: prop?.title || '', deleted, hidden,
  });
  res.json({ ok: true, property_deleted: deleted, property_hidden: hidden });
});

export default router;
