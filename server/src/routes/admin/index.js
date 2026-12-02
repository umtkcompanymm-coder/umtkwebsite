// ============================================================
//  🧩 admin router — တပ်ဆင်သူ (R10 split · 2026-12-01)
// ------------------------------------------------------------
//  ⚠️ group တစ်ခုချင်းစီသည် **ပထမ path segment မတူ** (`/properties` · `/ai` ·
//     `/agents` · `/wanted` · `/inquiries` စသည်; `/testimonials` ကဲ့သို့ ထပ်သည့်
//     နေရာတွင်လည်း method ကွဲသည် GET ↔ POST) ⇒ group အစီအစဉ် ပြောင်းလည်း
//     route တစ်ခုက အခြားတစ်ခုကို မ ဖုံးနိုင်။ group အတွင်း order ကို မ ပြောင်းရ။
// ============================================================
import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.js';
import plansRouter from './plans.js';
import groupsRouter from './groups.js';
import usersRouter from './users.js';
import activityRouter from './activity.js';
import inquiriesRouter from './inquiries.js';
import alertsRouter from './alerts.js';
import wantedRouter from './wanted.js';
import systemRouter from './system.js';

const router = Router();
router.use(requireAuth);

router.use(plansRouter);
router.use(groupsRouter);
router.use(usersRouter);
router.use(activityRouter);
router.use(inquiriesRouter);
router.use(alertsRouter);
router.use(wantedRouter);
router.use(systemRouter);

export default router;
