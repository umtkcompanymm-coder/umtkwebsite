// ============================================================
//  🧩 properties router — တပ်ဆင်သူ (R9 split · 2026-12-01)
// ------------------------------------------------------------
//  ⚠️ တပ်သည့် **အစီအစဉ်သည် အရေးကြီး** (မူလ ဖိုင်အတိုင်း) —
//     list (`/locations` · `/search-terms` · `/compare`) → import/export →
//     🚩 reports → crud (`/:id` များ)။ `/:id` ကို ရှေ့ တင်လျှင်
//     `/locations` သည် id အဖြစ် ဖတ်ခံရမည်။
// ============================================================
import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.js';
import propertyReportsRouter from './reports.js';
import listRouter from './list.js';
import importExportRouter from './importExport.js';
import crudRouter from './crud.js';

const router = Router();
router.use(requireAuth);

router.use(listRouter);
router.use(importExportRouter);
// 🚩 listing reports — `/:id` မတိုင်မီ တင်ရမည် (မူလ ဖိုင် ~line 969 အတိုင်း)
router.use(propertyReportsRouter);
router.use(crudRouter);

export default router;
