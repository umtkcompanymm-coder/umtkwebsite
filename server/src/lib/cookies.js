// ============================================================
//  Cookie helpers — httpOnly session cookie (JWT) + CSRF token
// ============================================================

export const SESSION_COOKIE = 're_session';
export const CSRF_COOKIE = 're_csrf';
// JWT expiresIn '7d' နှင့် ကိုက်ညီ — cookie ကိုလည်း ထိုနှင့်အတူ သက်တမ်းကုန်သည်
export const SESSION_MAX_AGE = 7 * 24 * 60 * 60 * 1000;

// Set-Cookie header မှ cookie တန်ဖိုးများ ဖတ်ရန် (cookie-parser dependency မလို)
export function parseCookies(header = '') {
  const out = {};
  for (const part of String(header).split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    const k = part.slice(0, eq).trim();
    const v = part.slice(eq + 1).trim();
    if (k) {
      try { out[k] = decodeURIComponent(v); } catch { out[k] = v; }
    }
  }
  return out;
}

// Secure flag — https (production / reverse proxy) တွင်သာ ဖွင့်သည် —
// local http dev (localhost) မှာ cookie မပျောက်စေရန်
export function isSecureReq(req) {
  return !!(req.secure || req.headers['x-forwarded-proto'] === 'https');
}

const baseOpts = (req) => ({ path: '/', sameSite: 'lax', secure: isSecureReq(req) });

// httpOnly session cookie — JWT ကို browser JS မှ မဖတ်နိုင် (XSS ဖြင့် token ခိုးယူမခံရအောင်) —
// server ကသာ ထုတ်/ဖျက်သည်
export function setSessionCookie(res, req, token) {
  res.cookie(SESSION_COOKIE, token, { ...baseOpts(req), httpOnly: true, maxAge: SESSION_MAX_AGE });
}
export function clearSessionCookie(res, req) {
  res.clearCookie(SESSION_COOKIE, { ...baseOpts(req), httpOnly: true });
}

// CSRF double-submit token cookie — httpOnly မဟုတ် (client JS မှ ဖတ်၍
// X-CSRF-Token header ဖြင့် ပြန်ပို့နိုင်ရန်)
export function setCsrfCookie(res, req, token) {
  res.cookie(CSRF_COOKIE, token, baseOpts(req));
}
export function clearCsrfCookie(res, req) {
  res.clearCookie(CSRF_COOKIE, baseOpts(req));
}
