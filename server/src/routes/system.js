// ============================================================
//  /api/system — ဆာဗာ အခြေအနေ (Super Admin သီးသန့်)
//
//  · GET /            — disk · RAM · uptime · project path (cache 10s)
//  · GET /?refresh=1  — cache ကို ကျော်၍ အသစ် ဖတ် (UI ၏ "ပြန်စစ်မည်")
//
//  ⚠️ ဤ route က server path · hostname ကို ပြသသဖြင့် **ဆူပါ အက်ဒမင်** သာ。
//     (သာမန် admin ပါ 403) — `/api/security` နှင့် တူညီသော မူဝါဒ。
//  ⚡ ရလဒ်ကို lib/systemInfo.js က 10s cache လုပ်ထားသဖြင့် UI poll များလျှင်ပါ
//     syscall ထပ် မဖြစ်။ ဤ route က ထပ် rate-limit မလို (read-only + cache)။
// ============================================================
import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { requireSuperAdmin } from '../lib/permissions.js';
import { getSystemInfo } from '../lib/systemInfo.js';

const router = Router();

// ဝင်ထားသူ + ဆူပါ အက်ဒမင်
router.use(requireAuth, requireSuperAdmin);

router.get('/', async (req, res, next) => {
  try {
    const info = await getSystemInfo({ force: req.query.refresh === '1' });
    // ကိုယ်ပိုင် (user-specific) အချက်အလက် — proxy/browser cache မလုပ်စေရ
    res.set('Cache-Control', 'no-store');
    res.json(info);
  } catch (e) {
    next(e);
  }
});

export default router;
