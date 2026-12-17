import { Router } from 'express';
import { query } from '../db.js';
import { rateLimitBackend } from '../lib/rateLimitStore.js';
import { cpuPoolStats } from '../lib/cpuPool.js';
import { buildAllowedOrigins } from '../lib/corsOrigins.js';

const router = Router();
const ALLOWED_ORIGINS = buildAllowedOrigins();

router.get('/health', async (req, res) => {
  // 🩺 DB readiness — process တက်၍ DB ချိတ်မရ/ကျနေလျှင် site အလုပ် မ လုပ်နိုင်ပါ။
  // ⚠️ `ok` ကို 200 အတိုင်း ထားသည် — deploy/watchdog က health 200 ကို restart အချက်အလက်
  //    အဖြစ် သုံးသဖြင့် DB ကျရုံဖြင့် restart loop မ ဖြစ်စေရ။ ပြင်ပ monitor က `db` ကို စစ်ပါ။
  let db = 'ok';
  let timer = null;
  try {
    await Promise.race([
      query('SELECT 1'),
      new Promise((_, rej) => { timer = setTimeout(() => rej(new Error('db ping timeout')), 1500); }),
    ]);
  } catch {
    db = 'down';
  } finally {
    if (timer) clearTimeout(timer);
  }
  res.json({
  ok: true,
  time: new Date().toISOString(),
  // 🩺 DB ping ရလဒ် — 'ok' / 'down' (1.5s ကျော်လျှင် 'down')
  db,
  // rate-limit backend — 'redis' (multi-instance) / 'memory' (single-instance fallback) —
  // ops က deploy ပြီးနောက် Redis ချိတ်မချိတ် ချက်ချင်း စစ်နိုင်ရန်
  rateLimit: rateLimitBackend(),
  // ⚙️ CPU pool (PDF/Excel/ပုံ worker threads) — ops က export များ worker ပေါ်
  // တကယ် ရောက်နေကြောင်း / queue ပိတ်ဆို့နေကြောင်း ချက်ချင်း စစ်နိုင်ရန်
  cpu: cpuPoolStats(),
  // 🔐 M-12 — CORS whitelist အပြည့်အစုကို မပြန်တော့ (config info disclosure) —
  // အရေအတွက် သာ ပြသည် (ops — Redis ချိတ်မချိတ် + whitelist ချိတ်မချိတ် အမြန်စစ်ရန်)။
  // origin တစ်ခုချင်း စစ်ချင်လျှင် — CORS preflight (OPTIONS + Origin header) ပို့ပြီး
  // Access-Control-Allow-Origin ပြန်လာ/မလာ ကြည့်ပါ (browser behavior အတိုင်း)။
  corsOrigins: ALLOWED_ORIGINS.length,
  });
});

export default router;
