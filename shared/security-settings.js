// ============================================================
//  Security settings (Super Admin only) — Single source of truth
//
//  · server/src/routes/security.js — GET/PUT
//  · server/src/lib/securityAlerts.js — runSecurityAlerts() က ဤ key များကို ဖတ်သည်
//  · server/src/routes/settings.js — သာမန် admin က ဤ key များကို မရ/မပြင်နိုင်
//  · client/src/pages/admin/SuperAdminSecurity.jsx — UI
//
//  ⚠️ ဤဖိုင်သည် pure data သာ — server (db) / browser မှီခိုမှု မရှိ။
// ============================================================

export const SECURITY_SETTING_DEFAULTS = {
  security_alert_enabled: '1',            // security alert email/Telegram ပို့/မပို့
  security_alert_emails: '',              // အပိုလိပ်စာများ (comma/newline) — admin/superadmin email များအပြင်
  security_alert_window_minutes: '10',    // မည်သည့် ကာလအတွင်း အရေအတွက် ရေတွက်မည်
  security_alert_cooldown_minutes: '60',  // တူညီသော IP/action အတွက် ထပ်မပို့မီ စောင့်ချိန်
  security_alert_failed_logins_threshold: '5',
  security_alert_brute_lock_threshold: '1',
  security_alert_csrf_reject_threshold: '5',
  security_alert_ignore_trusted_ips: '1', // Trusted IP (OTP fallback) များအတွက် alert မပို့
};

export const SECURITY_SETTING_KEYS = Object.keys(SECURITY_SETTING_DEFAULTS);

// ဂဏန်း ကန့်သတ်ချက် — UI slider/input နှင့် server validation နှစ်ဖက်လုံး သုံးသည်
export const SECURITY_NUMBER_LIMITS = {
  security_alert_window_minutes: { min: 1, max: 1440 },
  security_alert_cooldown_minutes: { min: 1, max: 10080 },
  security_alert_failed_logins_threshold: { min: 1, max: 1000 },
  security_alert_brute_lock_threshold: { min: 1, max: 1000 },
  security_alert_csrf_reject_threshold: { min: 1, max: 1000 },
};

// IP ban အများဆုံး သက်တမ်း (နာရီ) — ၁ နှစ် · 0/ဗလာ = အမြဲ
export const IP_BAN_MAX_HOURS = 24 * 365;

// လိပ်စာ စာရင်း — comma / semicolon / newline / space ဖြင့် ခွဲထားနိုင်
export function parseEmailList(raw) {
  return String(raw || '')
    .split(/[\s,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

// ရိုးရှင်းသော email စစ်ဆေးမှု (အလွန်တင်းကျပ်သော RFC validator မလို — spam/typo ကာကွယ်ရန်သာ)
export function isEmailAddress(s) {
  const v = String(s || '').trim();
  return v.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v);
}
