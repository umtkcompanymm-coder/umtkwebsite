import crypto from 'crypto';
import { parseCookies, CSRF_COOKIE, setCsrfCookie } from '../lib/cookies.js';
import { logSecurityEvent } from '../lib/audit.js';

// ============================================================
//  Double-submit CSRF ကာကွယ်မှု —
//  · Server က re_csrf (non-httpOnly) cookie ကို ပထမဆုံး request တွင် ထုတ်ပေးသည်
//  · State ပြောင်းလဲသော request (POST/PUT/PATCH/DELETE) တွင် client က cookie တန်ဖိုးကို
//    X-CSRF-Token header ဖြင့် ပြန်ပို့ရန် လိုအပ်သည် — မကိုက်လျှင် 403
//  · sameSite=lax ကြောင့် cross-site POST/fetch များတွင် cookie မပါလာ — token check သည်
//    SameSite ကို မထောက်ပံ့သော browser / same-site subdomain attack အတွက် defense-in-depth
//  · Authorization: Bearer ဖြင့် လာသော API client (script/test) များသည် header ကို
//    cross-site မှ ထည့်၍မရသောကြောင့် CSRF မသက်ဆိုင် — check ကျော်သည်
// ============================================================

// 🔐 M-2/F-04 — CSRF_DISABLED=1 ဖွင့်ထားလျှင် boot ချိန်တွင် စစ်သည် —
// (state-changing request အားလုံးကို CSRF check မလုပ်ဘဲ ကျော်သွားသည် — production တွင်
//  မှားဖွင့်မိပါက CSRF ကာကွယ်မှု လုံးဝ မရှိတော့ပါ → **fail-fast: server မစတင်ပါ**)
if (process.env.CSRF_DISABLED === '1') {
  if (process.env.NODE_ENV === 'production') {
    console.error('🚨🔴 [SECURITY] CSRF_DISABLED=1 ကို PRODUCTION တွင် ဖွင့်ထားသည် — CSRF protection အားလုံး ပိတ်မည်။ server/.env မှ ဖယ်ပြီး ပြန်စပါ။ (F-04 fail-fast)');
    process.exit(1);
  }
  console.warn('⚠️ [SECURITY] CSRF_DISABLED=1 ဖွင့်ထားသည် — CSRF check ပိတ်နေသည် (test-only). Production တွင် ဘယ်တော့မှ မဖွင့်ပါနှင့်။');
}

export function csrfProtect(req, res, next) {
  const cookies = parseCookies(req.headers.cookie || '');
  const token = cookies[CSRF_COOKIE];

  // Cookie မရှိသေးသော ပထမဆုံး request — cookie ထုတ်ပေးပြီး ဆက်ခွင့်ပြုသည်
  // (session မရှိသေးသော request ကို CSRF မလုပ်နိုင် — နောက် request များမှ check ပြင်းထန်သည်)
  if (!token) {
    setCsrfCookie(res, req, crypto.randomBytes(24).toString('hex'));
    return next();
  }
  res.locals.csrfToken = token;

  const unsafe = !['GET', 'HEAD', 'OPTIONS'].includes(req.method);
  if (!unsafe) return next();
  if (process.env.CSRF_DISABLED === '1') return next();
  if ((req.headers.authorization || '').startsWith('Bearer ')) return next();

  // 🔐 M-3 — email unsubscribe form — browser HTML form မှ header ထည့်၍ မရပါ။ ဤ endpoint
  // တွင် ကိုယ်ပိုင် **one-time CSRF token** (GET confirmation page → POST ၆၀ စက္ကန့်အတွင်း ·
  // တစ်ကြိမ်သုံး · replay ပိတ်) ရှိပြီးသားဖြစ်သဖြင့် double-submit check ကို ကျော်သည်
  // (OWASP synchronizer-token pattern — double-submit နှင့် ညီမျှသော ကာကွယ်မှု)
  const pathOnly = String(req.originalUrl || req.url || '').split('?')[0];
  if (req.method === 'POST' && pathOnly === '/api/public/alerts/unsubscribe') return next();

  const header = req.headers['x-csrf-token'] || '';
  if (!header || header !== token) {
    // 🔐 M-10 — CSRF reject ကို security log တွင် မှတ်သည် (session hijack / cross-site attack အချက်ပြ)
    logSecurityEvent(req, 'csrf_reject', { path: req.originalUrl || req.url || '', method: req.method, had_token: Boolean(header) });
    return res.status(403).json({ error: 'CSRF validation failed — စာမျက်နှာကို refresh လုပ်ပြီး ထပ်ကြိုးစားပါ' });
  }
  next();
}

// Login အောင်မြင်ပြီးနောက် CSRF token ပြန်လှည့်သည် (token fixation ကာကွယ်)
export function rotateCsrf(res, req) {
  const token = crypto.randomBytes(24).toString('hex');
  setCsrfCookie(res, req, token);
  res.locals.csrfToken = token;
}
