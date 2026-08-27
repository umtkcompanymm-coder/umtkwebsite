import crypto from 'crypto';
import { parseCookies, CSRF_COOKIE, setCsrfCookie } from '../lib/cookies.js';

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

  const header = req.headers['x-csrf-token'] || '';
  if (!header || header !== token) {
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
