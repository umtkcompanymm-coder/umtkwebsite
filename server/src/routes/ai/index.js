// ⚙️ routes/ai/index.js — မူလ ai.js ကို ခွဲထုတ်ပြီး တစ်နေရာတည်းမှ တပ်သည် (2026-12-02)
import { Router } from 'express';
import { requireAuth } from './shared.js';
import market from './market.js';
import content from './content.js';
import health from './health.js';

const router = Router();

// မူလ ai.js ၏ `router.use(requireAuth)`
router.use(requireAuth);

router.use(market);
router.use(content);
router.use(health);

export default router;
