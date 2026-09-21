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
    await fetch('/api/auth/csrf', { method: 'GET', credentials: 'include' });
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
const UPLOAD_TIMEOUT_MS = 90000; // 90s — ဖိုင်/ပုံ တင်ခြင်း (ပိုကြီးသော payload)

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
const PUBLIC_API_RE = /^\/api\/public\//;   // regex (string literal မဟုတ် — api-sync guard က string သာ ရေတွက်သည်)
function withLang(path) {
  if (typeof path !== 'string' || !PUBLIC_API_RE.test(path)) return path;
  if (/[?&]lang=/.test(path)) return path;
  let lang = 'my';
  try { lang = localStorage.getItem('site_lang') || 'my'; } catch { /* private mode */ }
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
  const timeoutMs = options.timeout || (isUpload ? UPLOAD_TIMEOUT_MS : REQUEST_TIMEOUT_MS);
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
    try {
      // credentials: 'include' — httpOnly session cookie (re_session) ကို တွဲပို့သည်
      res = await fetch(withLang(path), { ...options, method, headers, credentials: 'include', signal: ctrl ? ctrl.signal : undefined });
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
      throw e;
    }
    return data;
  }
  if (!res.ok) throw new Error(isServerError(res.status) ? SERVER_ERROR_MSG : `Request failed (${res.status})`);
  return res;
}

export const api = {
  get: (path) => request(path),
  post: async (path, body, opts = {}) => { if (!opts.skipGuard) await guardMutate(path); return request(path, { method: 'POST', body: body instanceof FormData ? body : JSON.stringify(body) }); },
  put: async (path, body, opts = {}) => { if (!opts.skipGuard) await guardMutate(path); return request(path, { method: 'PUT', body: JSON.stringify(body) }); },
  patch: async (path, body, opts = {}) => { if (!opts.skipGuard) await guardMutate(path); return request(path, { method: 'PATCH', body: JSON.stringify(body) }); },
  del: async (path, opts = {}) => { if (!opts.skipGuard) await guardMutate(path); return request(path, { method: 'DELETE' }); },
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
        const timeoutMs = opts.timeout || UPLOAD_TIMEOUT_MS;
        let timedOut = false;
        const timer = setTimeout(() => { timedOut = true; xhr.abort(); }, timeoutMs);
        xhr.upload.onprogress = (e) => {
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
          reject(new Error(timedOut ? 'ဆာဗာနှင့် ချိတ်ဆက်မှု အချိန်ကုန်သည် — ထပ်စမ်းကြည့်ပါ (Refresh နှိပ်လျှင် ပြန်ရနိုင်သည်)' : 'တင်ခြင်း ရပ်စဲလိုက်ပါပြီ'));
        };
        xhr.send(formData);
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

// ငွေပမာဏ ပြသယူနစ် — 'lakh' (သိန်း) / 'million' (သန်း) / 'crore' (ကုဋေ) — Administration → ဆက်တင်မှ ပြောင်းနိုင်သည်
let moneyUnit = 'lakh';
export function setMoneyUnit(u) { moneyUnit = ['lakh', 'million', 'crore'].includes(u) ? u : 'lakh'; }

// MMK ပမာဏကြီးများကို ရွေးထားသော ယူနစ်ဖြင့် အပြည့်တန်ဖိုး ဖော်ပြသည် — နေရာအားလုံး (api.fmtMoney + Labels.fmtNum) တစ်ပြေးညီ ဖြစ်ရန်
//   1,930,000,000 → lakh: 19,300 သိန်း · million: 1,930 သန်း · crore: 193 ကုဋေ
export function formatMMKAmount(num) {
  const abs = Math.abs(num);
  if (moneyUnit === 'lakh') {
    if (abs >= 1e5) return `${(num / 1e5).toLocaleString('en-US', { maximumFractionDigits: 1 })} သိန်း`;
    return num.toLocaleString();
  }
  if (moneyUnit === 'million') {
    if (abs >= 1e6) return `${(num / 1e6).toLocaleString('en-US', { maximumFractionDigits: 1 })} သန်း`;
    return num.toLocaleString();
  }
  // crore
  if (abs >= 1e7) return `${(num / 1e7).toLocaleString('en-US', { maximumFractionDigits: 2 })} ကုဋေ`;
  if (abs >= 1e5) return `${(num / 1e5).toLocaleString('en-US', { maximumFractionDigits: 1 })} သိန်း`;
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
export function timeAgo(d) {
  if (!d) return '—';
  const dt = new Date(d);
  if (isNaN(dt)) return '—';
  const diffMs = Date.now() - dt.getTime();
  const sec = Math.max(0, Math.floor(diffMs / 1000));
  if (sec < 60) return 'ယခုလေးတင် Update လုပ်ခဲ့သည်';
  const min = Math.floor(sec / 60);
  if (min < 60) return `လွန်ခဲ့သော ${min} မိနစ်က Update လုပ်ခဲ့သည်`;
  const hrs = Math.floor(min / 60);
  const remMin = min % 60;
  if (hrs < 24) {
    // e.g. 1:00PM မှာ ပြင်ခဲ့ပြီး အခု 3:50 ဆိုလျှင် — "လွန်ခဲ့သော 3 နာရီ 50 မိနစ်"
    if (remMin > 0) return `လွန်ခဲ့သော ${hrs} နာရီ ${remMin} မိနစ်က Update လုပ်ခဲ့သည်`;
    return `လွန်ခဲ့သော ${hrs} နာရီ ခန့်က Update လုပ်ခဲ့သည်`;
  }
  const days = Math.floor(hrs / 24);
  if (days < 7) return days === 1 ? 'မနေ့က (1 ရက်) Update လုပ်ခဲ့သည်' : `လွန်ခဲ့သော ${days} ရက်က Update လုပ်ခဲ့သည်`;
  if (days < 30) return `လွန်ခဲ့သော ${Math.floor(days / 7)} ပတ်ခန့်က Update လုပ်ခဲ့သည်`;
  if (days < 365) return `လွန်ခဲ့သော ${Math.floor(days / 30)} လခန့်က Update လုပ်ခဲ့သည်`;
  return `လွန်ခဲ့သော ${Math.floor(days / 365)} နှစ်ခန့်က Update လုပ်ခဲ့သည်`;
}

// Short version for cards/rows: "3 နာရီ 50 မိနစ် ခန့်က" / "1 ရက် ခန့်က"
export function timeAgoShort(d) {
  if (!d) return '—';
  const dt = new Date(d);
  if (isNaN(dt)) return '—';
  const diffMs = Date.now() - dt.getTime();
  const sec = Math.max(0, Math.floor(diffMs / 1000));
  if (sec < 60) return 'ယခုလေးတင်';
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min} မိနစ် ခန့်က`;
  const hrs = Math.floor(min / 60);
  const remMin = min % 60;
  if (hrs < 24) return remMin > 0 ? `${hrs} နာရီ ${remMin} မိနစ်ခန့်က` : `${hrs} နာရီ ခန့်က`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days} ရက် ခန့်က`;
  if (days < 30) return `${Math.floor(days / 7)} ပတ် ခန့်က`;
  if (days < 365) return `${Math.floor(days / 30)} လ ခန့်က`;
  return `${Math.floor(days / 365)} နှစ် ခန့်က`;
}
