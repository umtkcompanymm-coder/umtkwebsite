// ============================================================
// 🧩 auth/limits.js — RateLimit နှင့် Brute-force tracker များ (auth/shared.js မှ ခွဲထုတ်သည် · 2026-12-12)
// ------------------------------------------------------------
// login / OTP / password-reset / register / Telegram webhook ကန့်သတ်ချက်များ အားလုံး single source ဖြစ်သည်။
// behavior ပြောင်းလဲမှု မရှိပါ — code ကို နေရာသာ ရွှေ့ထားခဲ့ပါသည် (client import မ ပြောင်း)။
// ============================================================
import { rateLimit, trackFailures } from '../../lib/rateLimit.js';
import { normalizeIdentifier } from '../../lib/loginIdentity.js';

// Login identifier — username · email · phone ဘယ်တစ်ခုမဆို (normalize လုပ်ပြီး အတူတူ သုံးသည်)
// implementation → lib/loginIdentity.js (DB မလိုဘဲ unit-test လုပ်နိုင်ရန် ခွဲထားသည်)
export { normalizeIdentifier } from '../../lib/loginIdentity.js';
// re-export — rateLimit/trackFailures သည်လည်း ဤ module မှတစ်ဆင့် ရနိုင်သည် (shared barrel နှင့် တူညီ)
export { rateLimit, trackFailures } from '../../lib/rateLimit.js';

export const loginIpLimit = rateLimit({ windowMs: 15 * 60 * 1000, max: 30, keyPrefix: 'login-ip', code: 'login_locked' });
// username+IP တွဲအတွက် စကားဝှက်မှား ကြိုးစားမှု ၅ ကြိမ် → ၁၅ မိနစ် lock
export const loginFailTracker = trackFailures({
  windowMs: 15 * 60 * 1000,
  maxFailures: 3,
  lockMsForFailures: (failures) => {
    // ဖုန်း lock screen ပုံစံ — ၃ ကြိမ်တိုင်း lock duration တိုးပြီး အများဆုံး ၁ ရက်
    if (failures <= 3) return 60 * 1000;
    if (failures === 4) return 5 * 60 * 1000;
    if (failures === 5) return 15 * 60 * 1000;
    if (failures === 6) return 60 * 60 * 1000;
    return 24 * 60 * 60 * 1000;
  },
  keyFn: (req) => `login:${req.ip || req.socket?.remoteAddress || '?'}:${normalizeIdentifier(req.body?.username).id.toLowerCase() || normalizeIdentifier(req.body?.username).phone || ''}`,
  code: 'login_locked',
});
// OTP code မှားယွင်းမှု ၅ ကြိမ် → ၁၅ မိနစ် lock
export const otpFailTracker = trackFailures({
  windowMs: 15 * 60 * 1000,
  maxFailures: 5,
  keyFn: (req) => `otp:${req.ip || req.socket?.remoteAddress || '?'}:${String(req.body?.username || '').trim().toLowerCase()}`,
  code: 'otp_locked',
});
// forgot-password — email ကို spam မပို့ရအောင် IP အလိုက် ကန့်သတ်
export const forgotLimit = rateLimit({ windowMs: 60 * 60 * 1000, max: 5, keyPrefix: 'forgot', code: 'forgot_rate_limited' });
// reset link တိုက်စစ်မှု (POST /reset-password) — token 256-bit မို့ brute-force မဖြစ်နိုင်သော်လည်း
// (audit L-table note) ဖမ်းဆီးထားသော/ကူးထားသော link ဖြင့် အစမ်းသပ် probing ကို ကန့်သတ်သည် (၁ နာရီ/၁၀ · per-IP)
export const resetPwLimit = rateLimit({ windowMs: 60 * 60 * 1000, max: 10, keyPrefix: 'reset-pw', code: 'reset_locked' });
// OTP resend — 30 စက္ကန့်တစ်ခါသာ ပြန်ပို့ခွင့် (SMS/email cost ကာကွယ် + spam မဖြစ်စေရန်)
export const resendOtpLimit = rateLimit({ windowMs: 30 * 1000, max: 1, keyPrefix: 'resend-otp', code: 'otp_rate_limited' });

// 🔐 Telegram webhook — Telegram မှ update များကို လက်ခံရန် (C-2 fix — secret_token စစ်ပြီး
// rate-limit ထည့်ထား — attacker မှ အတု update ပို့၍ မရတော့)
export const telegramWebhookLimit = rateLimit({ windowMs: 60 * 1000, max: 30, keyPrefix: 'tg-webhook', code: 'rate_limited' });

export const registerLimit = rateLimit({ windowMs: 60 * 60 * 1000, max: 30, keyPrefix: 'register', code: 'rate_limited' });

// 🔐 M-11 — Turnstile site key (public — browser widget render လုပ်ရန်) · ပိတ်ထားလျှင် enabled:false
// (verifyCaptcha / captchaEnabled / captchaSiteKey သည် lib/captcha.js တွင်ရှိပြီး shared.js barrel မှ ဆက်ရသည်)
