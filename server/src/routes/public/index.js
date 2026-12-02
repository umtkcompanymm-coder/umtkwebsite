// ============================================================
//  🧩 public router — တပ်ဆင်သူ (R10 split · 2026-12-01)
// ------------------------------------------------------------
//  ⚠️ group တစ်ခုချင်းစီသည် **ပထမ path segment မတူ** (`/properties` · `/ai` ·
//     `/agents` · `/wanted` · `/inquiries` စသည်; `/testimonials` ကဲ့သို့ ထပ်သည့်
//     နေရာတွင်လည်း method ကွဲသည် GET ↔ POST) ⇒ group အစီအစဉ် ပြောင်းလည်း
//     route တစ်ခုက အခြားတစ်ခုကို မ ဖုံးနိုင်။ group အတွင်း order ကို မ ပြောင်းရ။
// ============================================================
import { Router } from 'express';
import siteRouter from './site.js';
import listingsRouter from './listings.js';
import aiRouter from './ai.js';
import agentsRouter from './agents.js';
import formsRouter from './forms.js';
import mediaRouter from './media.js';

const router = Router();

router.use(siteRouter);
router.use(listingsRouter);
router.use(aiRouter);
router.use(agentsRouter);
router.use(formsRouter);
router.use(mediaRouter);

export default router;
