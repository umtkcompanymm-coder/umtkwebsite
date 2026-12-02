// ⚙️ routes/plots/index.js — မူလ plots.js ကို ခွဲထုတ်ပြီး တစ်နေရာတည်းမှ တပ်သည် (2026-12-02)
// ⚠️ mount အစီအစဉ်သည် မူလ route အစီအစဉ်အတိုင်း — `/:id` (DELETE) သည် `/style` နောက်မှ
import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.js';
import { requirePerm } from '../../lib/permissions.js';
import list from './list.js';
import ingest from './ingest.js';
import style from './style.js';
import remove from './remove.js';

const router = Router();

// မူလ plots.js (line ~592) — admin route အားလုံးအတွက် import ခွင့်
router.use(requireAuth, requirePerm('properties.import'));

router.use(list);
router.use(ingest);
router.use(style);
router.use(remove);

// မူလ file ၏ named export များ — shim က ပြန် export လုပ်သည်
export { serveRoutes } from './shared.js';
export { idBaseOf, normLabel, SIZE_FIELDS, snapshotBeforeImport } from './shared.js';

export default router;
