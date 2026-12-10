// ============================================================
//  JSDoc types — editor autocomplete + အမှားစစ်ဆေးမှုအတွက် (TypeScript မလို)
// ============================================================

/**
 * @typedef {Object} Property
 * @property {number} id
 * @property {string} code
 * @property {string} title
 * @property {string} type — အိမ်/ခြံ/မြေ/ကွန်ဒို …
 * @property {string} [status]
 * @property {string} purpose — sale | rent | both
 * @property {number} [price]
 * @property {number} [rent_price]
 * @property {string} [currency] — MMK | USD | THB …
 * @property {number} [area_value]
 * @property {string} [area_unit]
 * @property {number} [area_computed]
 * @property {string} [area_computed_unit]
 * @property {string} [township]
 * @property {string} [region]
 * @property {string} [ward_village]
 * @property {string} [address]
 * @property {string} [description]
 * @property {number} [bedrooms]
 * @property {number} [bathrooms]
 * @property {number} [floors]
 * @property {string} [facing]
 * @property {number} [latitude]
 * @property {number} [longitude]
 * @property {string|null} [polygon] — GeoJSON string
 * @property {number} [polygon_area_acres]
 * @property {number} [polygon_area_sqft]
 * @property {string[]} [tags]
 * @property {number} [views]
 * @property {string} [updated_at]
 * @property {string} [created_at]
 * @property {string} [last_editor_name]
 * @property {string[]} [photos]
 * @property {string} [building_name]
 * @property {string} [lot_no]
 * @property {string} [parcel_no]
 * @property {string} [land_type]
 * @property {string} [doc_type]
 * @property {string} [owner_status]
 * @property {number} [dim_length]
 * @property {number} [dim_width]
 * @property {number} [frontage_ft]
 * @property {number} [price_per_sqft]
 * @property {string} [agent_name]
 * @property {string} [agent_phone]
 */

/**
 * @typedef {Object} Client
 * @property {number} id
 * @property {string} name
 * @property {string} [phone]
 * @property {string} [email]
 * @property {string} [type] — buyer | seller | renter …
 * @property {string} [status] — new | contacted …
 * @property {string} [lead_source]
 * @property {number} [assigned_to]
 * @property {string} [address]
 * @property {string} [notes]
 * @property {string[]} [tags]
 * @property {string} [created_at]
 * @property {string} [avatar]
 */

/**
 * @typedef {Object} Inquiry
 * @property {number} id
 * @property {number|null} [property_id]
 * @property {number|null} [client_id]
 * @property {string} name
 * @property {string} [phone]
 * @property {string} [email]
 * @property {string} [message]
 * @property {string} [created_at]
 */

/**
 * @typedef {Object} Transaction
 * @property {number} id
 * @property {number} property_id
 * @property {string} kind — sale | rent
 * @property {string} status — completed | pending …
 * @property {number} [price]
 * @property {string} [deal_date]
 * @property {string} [note]
 */

// ============================================================

// 🌐 ဘာသာပြန် bridge — ဒီဖိုင်က React component မဟုတ်လို့ useLang() မရပါ
// (formatMMKAmount ရဲ့ 'သိန်း' ယူနစ် စာသားကို English/中文 တွင် ဘာသာပြန်ရန်)
import { T, currentLangCode } from './lib/i18nRuntime.js';

// ============================================================
//  Photo URL → WebP thumbnail URL (card/grid/lightbox-thumb များအတွက်)
//  Server က upload ချိန်တွင် uploads/photo/thumb-<file>.webp ဖြစ်အောင် ထုတ်ထားသည် —
//  /uploads/photo/t/<file> က thumb ရှိလျှင် thumb၊ မရှိလျှင် မူရင်းပုံ ပြန်ကျွေးသည်။
//  ထို့ကြောင့် နေရာတိုင်းတွင် လုံခြုံစွာ သုံးနိုင်သည်။
// ============================================================
export const thumbUrl = (u) => (u && u.startsWith('/uploads/photo/') ? `/uploads/photo/t/${u.slice('/uploads/photo/'.length)}` : u || '');

// ============================================================
//  Session — httpOnly cookie (re_session) + CSRF double-submit
//  JWT ကို localStorage မှာ မသိမ်းတော့ပါ (XSS ဖြင့် token ခိုးယူမခံရအောင်) —
//  session cookie ကို server ကသာ ထုတ်/ဖျက်သည်။ state ပြောင်းလဲသော request တိုင်းတွင်
//  re_csrf cookie တန်ဖိုးကို X-CSRF-Token header ဖြင့် ပြန်ပို့ရန် လိုအပ်သည်။
// ============================================================
const CSRF_COOKIE = 're_csrf';

function getCsrfToken() {
  if (typeof document === 'undefined') return '';
  const m = new RegExp(`(?:^|;\\s*)${CSRF_COOKIE}=([^;]*)`).exec(document.cookie);
  return m ? decodeURIComponent(m[1]) : '';
}

// state ပြောင်းလဲသော request မတိုင်မီ CSRF token cookie ရှိကြောင်း သေချာစေသည်
// (ပထမဆုံး request သည် /api/auth/me (GET) ဖြစ်၍ cookie ရပြီးသား — ဤသည်မှာ safety net)
async function ensureCsrf() {
  if (getCsrfToken()) return;
  try {
    await fetch('/api/auth/csrf', { method: 'GET', credentials: 'include', cache: 'no-store' });
  } catch { /* offline — server က 403 ပြန်လျှင် user က refresh လုပ်ရမည် */ }
}

// လုံခြုံရေး — ဒေတာပြောင်းလဲမှုမတိုင်မီ password ပြန်အတည်ပြုရန် (Admin ဆက်တင်တွင် ဖွင့်နိုင်)
let passwordConfirm = null;
export function setPasswordConfirm(fn) { passwordConfirm = fn; }

// auth (login/verify) နှင့် website public (customer inquiry) တို့ကို မမေး — ကျန် data ပြောင်းလဲမှုအကုန်
const GUARD_SKIP = /^\/api\/(auth|public)\//;

async function guardMutate(path) {
  if (!passwordConfirm || GUARD_SKIP.test(path)) return;
  const ok = await passwordConfirm();
  if (!ok) throw new Error('လုပ်ဆောင်မှုကို ဖျက်သိမ်းလိုက်ပါပြီ');
}

// fetch timeout — Tab ဖွင့်ထားကြာလျှင် connection သေသွားနိုင်သည် (laptop sleep / network ပြောင်း /
// Render cold start) — ထာဝရ ရစ်နေမည့်အစား အချိန်ကုန်လျှင် ရှင်းလင်းသော အမှားပြန်ပေးရန်
const REQUEST_TIMEOUT_MS = 40000; // 40s — Render cold start (10-40s) ကို တစ်ခါတည်း ကျော်ရန် (အရင်က 30s ဆို မကြာခဏ ဖြတ်ခံရသည်)
const UPLOAD_TIMEOUT_MS = 90000; // 90s — ဖိုင်/ပုံ တင်ခြင်း၏ **အနိမ့်ဆုံး** timeout
// 📤 2026-09-23 — ဖိုင် အရွယ်အစား အလိုက် upload timeout (အရင် 90s ပုံသေ)
// · ရှေးက 100MB PDF (Admin သာ တင်နိုင်သည်) များသည် 90s ကျော်တာနှင့် အလိုအလျောက် ရပ်ခံရသည် —
//   "တင်ခြင်း ရပ်စဲလိုက်ပါပြီ" ဖြင့် ဖိုင် လုံးဝ မရောက် (စာသားသာ သိမ်းပြီး ကျန် ခဲ့သည်)
// · ခန့်မှန်း 200KB/s (≈1.6 Mbps အတက်) + 1.5× margin · အနိမ့်ဆုံး 90s · အများဆုံး 20 မိနစ်
const UPLOAD_BYTES_PER_SEC = 200 * 1024;
const UPLOAD_MAX_TIMEOUT_MS = 20 * 60 * 1000;
/** ဖိုင် အရွယ်အစား (bytes) အလိုက် upload timeout — တစ်ခုတည်း သော ကိန်းရင်း */
export function uploadTimeoutMs(bytes) {
  const n = Number(bytes) || 0;
  if (n <= 0) return UPLOAD_TIMEOUT_MS;
  const estimate = (n / UPLOAD_BYTES_PER_SEC) * 1000 * 1.5;
  return Math.min(UPLOAD_MAX_TIMEOUT_MS, Math.max(UPLOAD_TIMEOUT_MS, Math.ceil(estimate)));
}
/** FormData ထဲက ဖိုင်များ၏ စုစုပေါင်း bytes — timeout ခန့်မှန်းရန် */
export function formDataBytes(fd) {
  if (!fd || typeof fd.entries !== 'function') return 0;
  let total = 0;
  for (const [, v] of fd.entries()) {
    if (typeof File !== 'undefined' && v instanceof File) total += v.size || 0;
    else if (typeof Blob !== 'undefined' && v instanceof Blob) total += v.size || 0;
  }
  return total;
}
// 📤 XHR upload — progress ရှိနေသရွေ့ မဖြတ် (idle timeout): ဤအချိန်အတွင်း
// တိုးတက်မှု လုံးဝ မရှိမှသာ ရပ်သည် (ကွန်ရက် သေ / server မတုံ့ပြန်မှု)
const UPLOAD_IDLE_TIMEOUT_MS = 120000; // 120s idle

// 🔐 5xx server errors — H-4 အရ server က generic ('Server error') message သာ ပြန်သည် —
// ထို English raw message ကို user ကို မပြ — user-friendly မြန်မာလို + retry hint ဖြင့် အစားထိုးသည်
// (4xx များက client ၏ ထည့်သွင်းမှုအပေါ် မူတည်၍ ရည်ရွယ်ချက်ရှိရှိ ပြသသည့် message — ဆက်ပြသည်)
const SERVER_ERROR_MSG = 'ဆာဗာ အမှားတစ်ခု ဖြစ်ပွားခဲ့သည် — ခဏစောင့်ပြီး ထပ်ကြိုးစားကြည့်ပါ';
const isServerError = (status) => status >= 500 && status < 600;
// PDF ထုတ်ခြင်းသည် Render free tier တွင် cold start (10-40s) + headless Chromium launch
// လိုအပ်နိုင်သည် — 30s timeout ဖြင့်ဆို မကြာခဏ ဖြတ်ခံရပြီး ဒေါင်းလုဒ် မအောင်မြင်သောကြောင့် သီးခြား ပိုရှည်သော timeout သုံးသည်
const PDF_TIMEOUT_MS = 120000; // 120s — PDF export / user manual

// 🌐 Data i18n — website (public) တောင်းခံမှုတိုင်းတွင် လက်ရှိ ဘာသာစကား (?lang=) ပါသွားရန်။
// Server က မြန်မာ မူရင်း ကော်လံများကို မထိဘဲ i18n JSONB ထဲက ဘာသာပြန် ပြသည်။
// မြန်မာ (default) ဖြစ်လျှင် မထည့် — URL/cache key အတိုင်း ကျန်သည် (backward compatible)။
// ?lang= တပ်ရမည့် endpoint များ — public data အားလုံး + settings (SettingsContext က သုံးသည် —
// မူရင်း `/api/public/` prefix ဖြင့် ကန့်သတ်ခဲ့သော်လည်း settings က `/api/settings` တွင် ရှိသည်)
// ⚠️ query string ပါလျှင်လည်း ကိုက်ရမည် — ယခင် `public\/[^?]*$` က `/api/public/properties?…`
// ကဲ့သို့ query ပါသော (အသုံးအများဆုံး) လမ်းကြောင်းများကို လွတ်သွားစေ၍ `?lang=` မတပ်မိခဲ့ပါ
// (DB ဘာသာပြန် ဒေတာများ ဘာသာစကား မလိုက်ဘဲ မြန်မာမူရင်း ပြန်လာခဲ့သည်)။
const PUBLIC_API_RE = /^\/api\/(?:public\/|settings$)/;
function withLang(path) {
  if (typeof path !== 'string' || !PUBLIC_API_RE.test(path)) return path;
  if (/[?&]lang=/.test(path)) return path;
  // ⚠️ **localStorage ကို လုံးဝ မဖတ်ရ** — LangProvider က render အတွင်း (children မတိုင်မီ)
  // setTranslator() ဖြင့် အသစ်ဆုံး ဘာသာစကားကို သတ်မှတ်သဖြင့် `currentLangCode()` သာ ကိုက်သည်။
  // localStorage ('site_lang') သည် LangProvider ၏ **effect** မှ ရေးသဖြင့် children ၏ effect
  // (ဒေတာ ဆွဲသည့် နေရာ) သည် ၎င်းကို မမီသေးပါ — မြန်မာ (default) သို့ ပြောင်းချိန်တွင်
  // အဟောင်း 'en'/'zh' ကို ဖတ်မိပြီး **ဘာသာစကား အဟောင်း၏ ဒေတာ** ပြန်လာမည်
  // (ဥပမာ — 中文 ဖတ်ထားသည့် ဆက်တင် စာသား English/မြန်မာ UI တွင် ဆက်ကျန်နေခြင်း)။
  const lang = currentLangCode();
  if (!lang || lang === 'my') return path;
  return `${path}${path.includes('?') ? '&' : '?'}lang=${encodeURIComponent(lang)}`;
}

async function request(path, options = {}) {
  // Offline ဆိုလျှင် အချိန်ကုန်စောင့်နေစရာမလို — ချက်ချင်း ပြန်အမှား
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error('အင်တာနက် ချိတ်ဆက်မှု မရှိပါ — ဆက်သွယ်မှု ပြန်ရပြီးမှ ထပ်စမ်းကြည့်ပါ');
  }
  const headers = { ...(options.headers || {}) };
  const method = String(options.method || 'GET').toUpperCase();
  // CSRF double-submit — state ပြောင်းလဲသော request (POST/PUT/PATCH/DELETE) တွင်
  // re_csrf cookie တန်ဖိုးကို X-CSRF-Token header ဖြင့် ပြန်ပို့သည်
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
    await ensureCsrf();
    const csrf = getCsrfToken();
    if (csrf) headers['X-CSRF-Token'] = csrf;
  }
  if (options.body && !(options.body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
  }
  const isUpload = options.body instanceof FormData;
  // upload ဆိုလျှင် ဖိုင် အရွယ်အစား အလိုက် — 100MB+ PDF များ ဖြတ်မခံရရန်
  const timeoutMs = options.timeout || (isUpload ? uploadTimeoutMs(formDataBytes(options.body)) : REQUEST_TIMEOUT_MS);
  // GET/HEAD — idempotent ဖြစ်၍ Render cold start / connection ပြတ်ချက် ဖြစ်လျှင် တစ်ကြိမ် auto-retry လုပ်သည်
  // (ဆာဗာ နိုးလာပြီး ပြန်ရလာလျှင် error မပြဘဲ အောင်မြင်သည် — "အချိန်ကုန်" banner ခဏခဏ မပေါ်ရန်)
  // mutation (POST/PUT/DELETE) ကို ပြန်မလုပ်ရ — duplicate မဖြစ်စေရန်
  const attempts = (method === 'GET' || method === 'HEAD') ? 2 : 1;
  let res;
  let lastErr = null;
  for (let attempt = 0; attempt < attempts; attempt++) {
    if (attempt > 0) await new Promise((r) => setTimeout(r, 2000)); // backoff — ဆာဗာ နိုးနိုင်ရန် ခဏစောင့်
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
    // 🏁 2026-12-03 (⚡ performance အဆင့် ၄) — ခေါ်သူ၏ AbortController (component unmount /
    //    filter ပြောင်း) ကို ဤ request ၏ abort နှင့် ချိတ်ပြီ — အဟောင်း response က အသစ်ကို
    //    မ လွှမ်းမိုးနိုင်တော့ (timeout timer က မူလအတိုင်း ကျန်)
    const ext = options.signal;
    const onExtAbort = ctrl && ext ? () => ctrl.abort() : null;
    if (onExtAbort) {
      if (ext.aborted) ctrl.abort();
      else ext.addEventListener('abort', onExtAbort);
    }
    try {
      // credentials: 'include' — httpOnly session cookie (re_session) ကို တွဲပို့သည်
      // 🚫 cache: 'no-store' — API GET များကို browser cache ထဲမှ ပြန်မကောက်စေရ
      // (ယခင်က Cache-Control မပါသောကြောင့် mutation အပြီး refetch လုပ်သော်လည်း
      //  cached ဟောင်း ပြန်ရပြီး UI မပြောင်းခဲ့သည် — server ဘက်မှာလည်း no-store ထားပြီး)
      res = await fetch(withLang(path), { ...options, method, headers, credentials: 'include', cache: 'no-store', signal: ctrl ? ctrl.signal : undefined });
      lastErr = null;
      break;
    } catch (e) {
      lastErr = e;
      if (attempt + 1 >= attempts) {
        if (ctrl && e && e.name === 'AbortError') {
          throw new Error('ဆာဗာနှင့် ချိတ်ဆက်မှု အချိန်ကုန်သည် — ထပ်စမ်းကြည့်ပါ (Refresh နှိပ်လျှင် ပြန်ရနိုင်သည်)');
        }
        // fetch ကိုယ်တိုင် network error (TypeError: Failed to fetch) — connection ပြတ်ခြင်း
        throw new Error('အင်တာနက် ချိတ်ဆက်မှု ပြဿနာရှိသည် — ဆက်သွယ်မှု ပြန်ရပြီးမှ ထပ်စမ်းကြည့်ပါ');
      }
    } finally {
      if (timer) clearTimeout(timer);
      if (onExtAbort) ext.removeEventListener('abort', onExtAbort);
    }
  }
  const type = res.headers.get('content-type') || '';
  if (type.includes('application/json')) {
    const data = await res.json();
    if (res.status === 401) {
      // login နှင့် verify-password (စကားဝှက်မှားခြင်း) သည် session မကုန် — ကျန်ဟာ session ကုန်ခြင်း
      const isWrongPw = path.includes('/api/auth/verify-password') && data.error === 'စကားဝှက် မမှန်ပါ';
      if (!path.includes('/auth/login') && !path.includes('/auth/logout') && !isWrongPw) {
        window.dispatchEvent(new CustomEvent('reauth'));
      }
    }
    if (!res.ok) {
      const e = new Error(isServerError(res.status) ? SERVER_ERROR_MSG : (data.error || 'Request failed'));
      e.data = data; // attempts_left / locked / retry_after_seconds တို့ကို UI မှ ဖတ်နိုင်ရန်
      e.status = res.status; // HTTP status — UI က 404/409 ကဲ့သို့ အခြေအနေ ခွဲခြားနိုင်ရန် (XHR လမ်းကြောင်းနှင့် တူညီ)
      throw e;
    }
    return data;
  }
  if (!res.ok) throw new Error(isServerError(res.status) ? SERVER_ERROR_MSG : `Request failed (${res.status})`);
  return res;
}

export const api = {
  get: (path, opts = {}) => request(path, opts),
  post: async (path, body, opts = {}) => { if (!opts.skipGuard) await guardMutate(path); return request(path, { ...opts, method: 'POST', body: body instanceof FormData ? body : JSON.stringify(body) }); },
  put: async (path, body, opts = {}) => { if (!opts.skipGuard) await guardMutate(path); return request(path, { ...opts, method: 'PUT', body: JSON.stringify(body) }); },
  patch: async (path, body, opts = {}) => { if (!opts.skipGuard) await guardMutate(path); return request(path, { ...opts, method: 'PATCH', body: JSON.stringify(body) }); },
  del: async (path, opts = {}) => { if (!opts.skipGuard) await guardMutate(path); return request(path, { ...opts, method: 'DELETE' }); },
  upload: async (path, formData, opts = {}) => { if (!opts.skipGuard) await guardMutate(path); return request(path, { method: 'POST', body: formData }); },
  // တင်နေစဉ် အစစ်အမှန် % ပြရန် — XMLHttpRequest (fetch က upload progress မပေးပါ)
  // onProgress({ loaded, total, pct }) — pct 100 ရောက်ပြီးနောက် ဆာဗာက ပုံများ ပြင်ဆင်နေချိန် ဖြစ်သည်
  uploadProgress: (path, formData, onProgress, opts = {}) =>
    new Promise((resolve, reject) => {
      (async () => {
        if (!opts.skipGuard) await guardMutate(path);
        await ensureCsrf();
        const xhr = new XMLHttpRequest();
        xhr.open('POST', path);
        xhr.withCredentials = true;
        const csrf = getCsrfToken();
        if (csrf) xhr.setRequestHeader('X-CSRF-Token', csrf);
        // 📤 progress တစ်ကြိမ် တိုင်း idle timer ပြန်စ — ကြီးသော ဖိုင် (100MB+) များ
        // ဝင်ရောက်မှု မရှိမှသာ ရပ် (အရင် — 90s ပုံသေ: 2 Mbps လိုင်းတွင် 100MB ဆိုလျှင် ဖြတ်ခဲ့)
        const idleMs = opts.idleTimeout || UPLOAD_IDLE_TIMEOUT_MS;
        const hardMs = opts.timeout || uploadTimeoutMs(formDataBytes(formData));
        const startedAt = Date.now();
        let timedOut = false;
        let timer = null;
        const arm = (ms) => {
          if (timer) clearTimeout(timer);
          const left = hardMs - (Date.now() - startedAt);
          const ms2 = Math.min(ms, Math.max(1000, left));
          timer = setTimeout(() => { timedOut = true; xhr.abort(); }, ms2);
        };
        arm(idleMs);
        xhr.upload.onprogress = (e) => {
          arm(idleMs); // တိုးတက်မှု ရှိနေသည် — အချိန် ပြန်ရေတွက်
          if (e.lengthComputable && onProgress) {
            onProgress({ loaded: e.loaded, total: e.total, pct: Math.min(100, Math.round((e.loaded / e.total) * 100)) });
          }
        };
        xhr.onload = () => {
          clearTimeout(timer);
          let data = null;
          try { data = JSON.parse(xhr.responseText || 'null'); } catch { /* non-JSON */ }
          if (xhr.status === 401 && data) {
            const isWrongPw = path.includes('/api/auth/verify-password') && data.error === 'စကားဝှက် မမှန်ပါ';
            if (!path.includes('/auth/login') && !path.includes('/auth/logout') && !isWrongPw) {
              window.dispatchEvent(new CustomEvent('reauth'));
            }
          }
          if (xhr.status >= 200 && xhr.status < 300) { resolve(data); return; }
          const e = new Error(isServerError(xhr.status) ? SERVER_ERROR_MSG : ((data && data.error) || `Request failed (${xhr.status})`));
          e.data = data; // attempts_left / locked / retry_after_seconds တို့ကို UI မှ ဖတ်နိုင်ရန်
          reject(e);
        };
        xhr.onerror = () => {
          clearTimeout(timer);
          reject(new Error('အင်တာနက် ချိတ်ဆက်မှု ပြဿနာရှိသည် — ဆက်သွယ်မှု ပြန်ရပြီးမှ ထပ်စမ်းကြည့်ပါ'));
        };
        xhr.onabort = () => {
          clearTimeout(timer);
          reject(new Error(timedOut ? 'ဖိုင် တင်ပို့နေစဉ် တိုးတက်မှု မရှိတော့ပါ — ကွန်နက်ရှင် စစ်ပြီး ထပ်စမ်းကြည့်ပါ (Refresh နှိပ်လျှင် ပြန်ရနိုင်သည်)' : 'တင်ခြင်း ရပ်စဲလိုက်ပါပြီ'));
        };
        xhr.send(formData);
      })().catch(reject);
    }),

  /**
   * 📡 အပိုင်းလိုက် တင်ခြင်း (resumable import) — `File`/`Blob` တစ်ခုကို FormData ဖြင့် ပို့သည်။
   * `uploadProgress` နှင့် တူညီသည့် timeout/CSRF/progress အပြုအမူ (ဖိုင်ကြီး zip များ အပိုင်းလိုက်
   * ဖြတ်၍ တင်ရန် — အင်တာနက် ပြတ်လျှင် ကျန်သည့် အပိုင်းများသာ ပြန်တင်နိုင်)။
   * fields — `{ chunk: Blob }` (zip အပိုင်း) (သို့) `{ files: File[] }` (ဖိုဒါ ဖိုင် အစု)
   */
  uploadFields: (path, fields, onProgress, opts = {}) =>
    new Promise((resolve, reject) => {
      (async () => {
        if (!opts.skipGuard) await guardMutate(path);
        await ensureCsrf();
        const form = new FormData();
        const names = [];
        let bytes = 0;
        for (const [k, v] of Object.entries(fields || {})) {
          const list = Array.isArray(v) ? v : [v];
          for (const item of list) {
            if (!item) continue;
            // ⚠️ ဖိုဒါ တင်လျှင် နှိုင်းရ path (layers/Wards_2.js) ကို ဖိုင်နာမည်အဖြစ် ပို့ရမည် —
            // server က ထို path ဖြင့်သာ QGIS export ဖွဲ့စည်းပုံကို ဖတ်နိုင်သည်
            const fname = item.name && !/^blob:|^https?:/.test(String(item.name)) ? String(item.name) : undefined;
            form.append(k, item.blob || item, fname);
            names.push(k);
            bytes += Number(item.size ?? item.blob?.size ?? 0) || 0;
          }
        }
        const xhr = new XMLHttpRequest();
        xhr.open('POST', path);
        xhr.withCredentials = true;
        const csrf = getCsrfToken();
        if (csrf) xhr.setRequestHeader('X-CSRF-Token', csrf);
        const idleMs = opts.idleTimeout || UPLOAD_IDLE_TIMEOUT_MS;
        const hardMs = opts.timeout || uploadTimeoutMs(bytes);
        const startedAt = Date.now();
        let timedOut = false;
        let timer = null;
        const arm = (ms) => {
          if (timer) clearTimeout(timer);
          const left = hardMs - (Date.now() - startedAt);
          timer = setTimeout(() => { timedOut = true; xhr.abort(); }, Math.min(ms, Math.max(1000, left)));
        };
        arm(idleMs);
        xhr.upload.onprogress = (e) => {
          arm(idleMs);
          if (e.lengthComputable && onProgress) {
            onProgress({ loaded: e.loaded, total: e.total, pct: Math.min(100, Math.round((e.loaded / e.total) * 100)) });
          }
        };
        xhr.onload = () => {
          clearTimeout(timer);
          let data = null;
          try { data = JSON.parse(xhr.responseText || 'null'); } catch { /* non-JSON */ }
          if (xhr.status === 401 && data) {
            window.dispatchEvent(new CustomEvent('reauth'));
          }
          if (xhr.status >= 200 && xhr.status < 300) { resolve(data); return; }
          const e = new Error(isServerError(xhr.status) ? SERVER_ERROR_MSG : ((data && data.error) || `Request failed (${xhr.status})`));
          e.data = data;
          e.status = xhr.status;
          reject(e);
        };
        xhr.onerror = () => {
          clearTimeout(timer);
          const e = new Error('အင်တာနက် ချိတ်ဆက်မှု ပြဿနာရှိသည် — ဆက်သွယ်မှု ပြန်ရပြီးမှ ထပ်စမ်းကြည့်ပါ');
          e.network = true;
          reject(e);
        };
        xhr.onabort = () => {
          clearTimeout(timer);
          const e = new Error(timedOut ? 'အပိုင်း တင်ပို့နေစဉ် တိုးတက်မှု မရှိတော့ပါ — ဆက်သွယ်မှု စစ်ပြီး ပြန်စပါ' : 'တင်ခြင်း ရပ်စဲလိုက်ပါပြီ');
          e.network = true;
          reject(e);
        };
        xhr.send(form);
      })().catch(reject);
    }),
};

export function downloadFile(url, filename) {
  const a = document.createElement('a');
  a.href = url;
  a.download = filename || '';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

// 🔐 F-07 — Document (ပိုင်ရှင်/ID/စာချုပ်) ဖိုင်များအတွက် **signed URL** ရယူသည် —
// server က login + ownership/permission စစ်ပြီးမှ ၅ မိနစ် သက်တမ်းရှိ HMAC-signed URL ပြန်သည်။
// ပြန်လာသည့် url ကို <a href> / window.open / <iframe src> တွင် တိုက်ရိုက် သုံးနိုင်သည် —
// (signed URL သည် ၅ မိနစ်အကြာ သက်တမ်းကုန်သဖြင့် နှိပ်တိုင်း ပြန်ခေါ်သင့်သည်)
export async function getDocUrl(table, id, ttlMs) {
  const q = ttlMs ? `?ttl=${encodeURIComponent(ttlMs)}` : '';
  const r = await api.get(`/api/media/document/${table}/${id}/sign${q}`);
  return r?.url || null;
}

// Signed URL ရယူ၍ ချက်ချင်း ဒေါင်းလုဒ် — ခလုတ် onClick များအတွက် အဆင်သင့်
export async function downloadDoc(table, id, filename) {
  const url = await getDocUrl(table, id);
  if (!url) throw new Error('ဖိုင် ရယူ၍မရပါ — ခွင့်ပြုချက် မရှိပါ (သို့) ဖိုင် မရှိပါ');
  downloadFile(url, filename || '');
}

export async function downloadWithAuth(path, filename, opts = {}) {
  // PDF export များသည် cold start + Chromium ကြောင့် ပုံမှန် API ထက် ကြာနိုင်သည်
  const res = await request(path, { timeout: opts.timeout || PDF_TIMEOUT_MS });
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename || 'download';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

// ငွေပမာဏ ပြသယူနစ် — 'lakh' (သိန်း) / 'kyat' (ကျပ် အလုံးစုံ) — Administration → ဆက်တင်မှ ပြောင်းနိုင်သည်
// 🌐 ယူနစ် စာသားများကို T() ဖြင့် ဖတ်သည် — English/中文 တွင် '3,500 Lakh' ဖြစ်လာသည်
// (မြန်မာ default တွင် T() က မူရင်းစာသားကိုပင် ပြန်သဖြင့် လုံးဝ မပြောင်း)
// ⚠️ ဆက်တင်ဟောင်း ('million'/'crore' = သန်း/ကုဋေ) ကျန်နေလျှင် သိန်း အဖြစ်သာ ပြသည် — သန်း/ကုဋေ ဖြုတ်ပြီး
let moneyUnit = 'lakh';
export function setMoneyUnit(u) { moneyUnit = u === 'kyat' ? 'kyat' : 'lakh'; }

// MMK ပမာဏကြီးများကို ရွေးထားသော ယူနစ်ဖြင့် အပြည့်တန်ဖိုး ဖော်ပြသည် — နေရာအားလုံး (api.fmtMoney + Labels.fmtNum) တစ်ပြေးညီ ဖြစ်ရန်
//   1,930,000,000 → lakh: 19,300 သိန်း · kyat: 1,930,000,000 (အလုံးစုံ)
export function formatMMKAmount(num) {
  // ကျပ် အလုံးစုံ — ကော်မာဖြင့် အတိအကျ (ဥပမာ 1,930,000,000)
  if (moneyUnit === 'kyat') return num.toLocaleString();
  // သိန်း — 1 သိန်း = 100,000 ကျပ် (သိန်း ၁ အောက် သေးသော ပမာဏမှာ ကျပ် အတိုင်း ပြသည်)
  const abs = Math.abs(num);
  if (abs >= 1e5) return `${(num / 1e5).toLocaleString('en-US', { maximumFractionDigits: 1 })} ${T('သိန်း')}`;
  return num.toLocaleString();
}

export const fmtMoney = (n, currency = 'MMK') => {
  if (n === null || n === undefined || n === '') return '—';
  const num = Number(n);
  if (isNaN(num)) return '—';
  if (currency === 'MMK') return formatMMKAmount(num);
  const sym = currency === 'USD' ? '$' : currency === 'THB' ? '฿' : currency === 'SGD' ? 'S$' : currency === 'EUR' ? '€' : currency === 'JPY' ? '¥' : '';
  return `${sym}${num.toLocaleString()}`;
};

export const fmtDate = (d) => {
  if (!d) return '—';
  const dt = new Date(d);
  if (isNaN(dt)) return d;
  return dt.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
};

// DATE/timestamp → local YYYY-MM-DD (မြန်မာစံတော်ချိန် အတိုင်း) — input[type=date] အတွက်
// pg က DATE ကို UTC ISO ပြန်ပို့တတ်သောကြောင့် String(x).slice(0,10) သုံးလျှင် တစ်ရက် နောက်ပြန်ကျတတ်သည်
export const toYmd = (d) => {
  if (!d) return '';
  const dt = new Date(d);
  if (isNaN(dt)) return String(d).slice(0, 10);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
};

export const fmtDateTime = (d) => {
  if (!d) return '—';
  const dt = new Date(d);
  if (isNaN(dt)) return d;
  return dt.toLocaleString('en-GB', {
    day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
  });
};

// Relative time in Burmese — e.g. "လွန်ခဲ့သော 3 နာရီ 50 မိနစ်", "1 ရက် ခန့်က"
// 🌐 အချိန် အလိုက် စာသား — မြန်မာလို ဆက်စပ်ရိုက်ထားသည့် စာသားများ ('1 ပတ် ခန့်က') က
// English/中文 တွင် မြန်မာစာ ကျန်နေခဲ့သည် (dict key အဖြစ် ထားလို့ မရ — ဂဏန်း ပါလို့).
// ထို့ကြောင့် တွက်ချက်ပြီးသည့် တန်ဖိုးများ (unit + number) ကို ဘာသာစကား အလိုက် ရိုက်သည်။
// မြန်မာမူရင်း စာသားများ အတိအကျ တူညီအောင် ထိန်းထားသည် (လက်ရှိ UI မပြောင်း)။
// မြန်မာလို ယူနစ် (wk/mo/yr) — ကျန် ဘာသာများက ရှေ့တွင် တိုက်ရိုက် ရိုက်ထားသည်
const MY_UNIT = { wk: 'ပတ်', mo: 'လ', yr: 'နှစ်' };

/** "Update လုပ်ခဲ့သည်" ပါ အပြည့်အစုံ (PropertyDetail · SitePropertyDetail) */
function agoFull(lang, parts) {
  const { kind, a, b } = parts;
  if (lang === 'en') {
    if (kind === 'now') return 'Updated just now';
    if (kind === 'min') return `Updated ${a} min ago`;
    if (kind === 'hr') return b ? `Updated ${a}h ${b}m ago` : `Updated about ${a}h ago`;
    if (kind === 'day1') return 'Updated yesterday';
    if (kind === 'day') return `Updated ${a} days ago`;
    if (kind === 'wk') return `Updated about ${a} week${a === 1 ? '' : 's'} ago`;
    if (kind === 'mo') return `Updated about ${a} month${a === 1 ? '' : 's'} ago`;
    return `Updated about ${a} year${a === 1 ? '' : 's'} ago`;
  }
  if (lang === 'zh') {
    if (kind === 'now') return '刚刚更新';
    if (kind === 'min') return `更新于 ${a} 分钟前`;
    if (kind === 'hr') return b ? `${a} 小时 ${b} 分钟前更新` : `约 ${a} 小时前更新`;
    if (kind === 'day1') return '昨天更新（1 天前）';
    if (kind === 'day') return `${a} 天前更新`;
    if (kind === 'wk') return `约 ${a} 周前更新`;
    if (kind === 'mo') return `约 ${a} 个月前更新`;
    return `约 ${a} 年前更新`;
  }
  // မြန်မာမူရင်း (အတိအကျ)
  if (kind === 'now') return 'ယခုလေးတင် Update လုပ်ခဲ့သည်';
  if (kind === 'min') return `လွန်ခဲ့သော ${a} မိနစ်က Update လုပ်ခဲ့သည်`;
  if (kind === 'hr') return b
    ? `လွန်ခဲ့သော ${a} နာရီ ${b} မိနစ်က Update လုပ်ခဲ့သည်`
    : `လွန်ခဲ့သော ${a} နာရီ ခန့်က Update လုပ်ခဲ့သည်`;
  if (kind === 'day1') return 'မနေ့က (1 ရက်) Update လုပ်ခဲ့သည်';
  if (kind === 'day') return `လွန်ခဲ့သော ${a} ရက်က Update လုပ်ခဲ့သည်`;
  if (kind === 'wk') return `လွန်ခဲ့သော ${a} ပတ်ခန့်က Update လုပ်ခဲ့သည်`;
  if (kind === 'mo') return `လွန်ခဲ့သော ${a} လခန့်က Update လုပ်ခဲ့သည်`;
  return `လွန်ခဲ့သော ${a} နှစ်ခန့်က Update လုပ်ခဲ့သည်`;
}

/** အကျဉ်း (card/row): "3 နာရီ 50 မိနစ် ခန့်က" / "1d ago" / "3 天前" */
function agoShort(lang, parts) {
  const { kind, a, b } = parts;
  if (lang === 'en') {
    if (kind === 'now') return 'Just now';
    if (kind === 'min') return `${a}m ago`;
    if (kind === 'hr') return b ? `${a}h ${b}m ago` : `${a}h ago`;
    // ⚠️ day1 ({ kind:'day1' } — ရက် ၁) သည် branch မရှိလျှင် နောက်ဆုံးလိုင်းသို့ ကျပြီး
    // "undefinedy ago" ပေါ်မည် (2026-09-22 တွင် တကယ် ဖြစ်ခဲ့သည်)
    if (kind === 'day1') return '1d ago';
    if (kind === 'day') return `${a}d ago`;
    if (kind === 'wk') return `${a}w ago`;
    if (kind === 'mo') return `${a}mo ago`;
    return `${a}y ago`;
  }
  if (lang === 'zh') {
    if (kind === 'now') return '刚刚';
    if (kind === 'min') return `${a} 分钟前`;
    if (kind === 'hr') return b ? `${a} 小时 ${b} 分钟前` : `${a} 小时前`;
    if (kind === 'day1') return '1 天前';
    if (kind === 'day') return `${a} 天前`;
    if (kind === 'wk') return `${a} 周前`;
    if (kind === 'mo') return `${a} 个月前`;
    return `${a} 年前`;
  }
  // မြန်မာမူရင်း (အတိအကျ)
  if (kind === 'now') return 'ယခုလေးတင်';
  if (kind === 'min') return `${a} မိနစ် ခန့်က`;
  if (kind === 'hr') return b ? `${a} နာရီ ${b} မိနစ်ခန့်က` : `${a} နာရီ ခန့်က`;
  // ⚠️ ရက် ၁ (day1) — branch မရှိလျှင် "undefined နှစ် ခန့်က" ပေါ်မည် (card တွင် တကယ် ပေါ်ခဲ့သည်)
  if (kind === 'day1') return 'မနေ့က';
  if (kind === 'day') return `${a} ရက် ခန့်က`;
  if (kind === 'wk') return `${a} ${MY_UNIT.wk} ခန့်က`;
  if (kind === 'mo') return `${a} ${MY_UNIT.mo} ခန့်က`;
  return `${a} ${MY_UNIT.yr} ခန့်က`;
}

/** ရက်စွဲ → အချိန် အပိုင်းအခြား (ဘာသာစကား မခွဲခြားသော တွက်ချက်မှု) */
function agoParts(d) {
  if (!d) return null;
  const dt = new Date(d);
  if (isNaN(dt)) return null;
  const sec = Math.max(0, Math.floor((Date.now() - dt.getTime()) / 1000));
  if (sec < 60) return { kind: 'now' };
  const min = Math.floor(sec / 60);
  if (min < 60) return { kind: 'min', a: min };
  const hrs = Math.floor(min / 60);
  if (hrs < 24) return { kind: 'hr', a: hrs, b: min % 60 };
  const days = Math.floor(hrs / 24);
  if (days < 7) return days === 1 ? { kind: 'day1' } : { kind: 'day', a: days };
  if (days < 30) return { kind: 'wk', a: Math.floor(days / 7) };
  if (days < 365) return { kind: 'mo', a: Math.floor(days / 30) };
  return { kind: 'yr', a: Math.floor(days / 365) };
}

export function timeAgo(d) {
  const parts = agoParts(d);
  if (!parts) return '—';
  return agoFull(currentLangCode(), parts);
}

// Short version for cards/rows: "3 နာရီ 50 မိနစ် ခန့်က" / "1d ago" / "3 天前"
export function timeAgoShort(d) {
  const parts = agoParts(d);
  if (!parts) return '—';
  return agoShort(currentLangCode(), parts);
}
