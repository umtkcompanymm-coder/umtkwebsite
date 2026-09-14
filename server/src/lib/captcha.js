// ============================================================
// 🔐 M-11 — Register CAPTCHA (Cloudflare Turnstile) — server side
// ============================================================
// Public POST /api/auth/register သည် bot account mass-creation ခံရလွယ်သည်
// (rate limit 30/hr/IP ရှိသော်လည်း botnet ဖြင့် ကျော်နိုင်သည်)။ Turnstile token
// မပါ / မမှန်လျှင် registration ကို ငြင်းပယ်သည်။
//
// Key များ — server/.env:
//   TURNSTILE_SITE_KEY   → client widget (VITE_TURNSTILE_SITE_KEY အဖြစ်လည်း လို)
//   TURNSTILE_SECRET_KEY → server siteverify
//   နှစ်ခုလုံး မချိတ်ရသေးလျှင် — CAPTCHA ပိတ် (ယခင် အပြုအမူ — backward compatible)။
//   စမ်းသပ်ရန် Cloudflare test keys:
//     site:   1x00000000000000000000AA   (always passes, visible)
//     secret: 1x0000000000000000000000000000000AA (always passes)
//     (always-blocks pair လည်း ရှိသည် — docs.cloudflare.com/turnstile/troubleshooting/testing)
// ============================================================

const SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

let cachedConfig = null; // { on, siteKey, secretKey } — boot တစ်ကြိမ် ဖတ် (env မပြောင်းလဲသောကြောင့်)

function getConfig() {
  if (cachedConfig) return cachedConfig;
  const siteKey = String(process.env.TURNSTILE_SITE_KEY || process.env.VITE_TURNSTILE_SITE_KEY || '').trim();
  const secretKey = String(process.env.TURNSTILE_SECRET_KEY || '').trim();
  cachedConfig = { on: !!(siteKey && secretKey), siteKey, secretKey };
  return cachedConfig;
}

/** CAPTCHA gate ဖွင့်ထား/မထား — /api/config နှင့် boot warning အတွက် */
export function captchaEnabled() {
  return getConfig().on;
}

/** Client widget render လုပ်ရန် site key (ပိတ်ထားလျှင် '') */
export function captchaSiteKey() {
  return getConfig().siteKey;
}

/**
 * Register request ထဲပါ token ကို Cloudflare siteverify ဖြင့် စစ်သည်။
 * · gate ပိတ်ထားလျှင် → { ok: true } (backward compatible — key မချိတ်ရသေးသော deploy)
 * · token မပါ → { ok: false, reason: 'missing' }
 * · siteverify fail/မရောက် (network) → { ok: false, reason } — fail-closed
 * @param {string} token — client မှ 'cf-turnstile-response'
 * @param {string} [remoteip] — attacker IP (optional hint)
 * @returns {Promise<{ok: boolean, reason?: string, codes?: string[]}>}
 */
export async function verifyCaptcha(token, remoteip = '') {
  const cfg = getConfig();
  if (!cfg.on) return { ok: true }; // ပိတ်ထားလျှင် မစစ် (backward compatible)

  const t = String(token || '').trim();
  if (!t) return { ok: false, reason: 'missing' };

  try {
    const body = new URLSearchParams({ secret: cfg.secretKey, response: t });
    if (remoteip) body.set('remoteip', remoteip);
    const r = await fetch(SITEVERIFY_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) return { ok: false, reason: `siteverify HTTP ${r.status}` };
    const data = await r.json();
    if (data?.success) return { ok: true };
    return { ok: false, reason: 'invalid', codes: data?.['error-codes'] || [] };
  } catch (e) {
    // siteverify မရောက် (network ပျက်) — fail-closed (bot က network အားကိုး၍ မျှော်လင့်ချက် မရ)
    return { ok: false, reason: `network: ${e.message}` };
  }
}
