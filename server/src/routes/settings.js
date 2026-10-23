import { Router } from 'express';
import jwt from 'jsonwebtoken';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { query, q1 } from '../db.js';
import { requireAuth, getTokenFromReq, getSecret } from '../middleware/auth.js';
import { requirePerm } from '../lib/permissions.js';
import { isAdminRole, isSuperAdminRole } from '../../../shared/roles.js';
import { SECURITY_SETTING_KEYS } from '../../../shared/security-settings.js';
import { upload, UPLOAD_DIR, verifyUploadContent, verifyUploadSize } from '../middleware/upload.js';
import { logActivity } from '../lib/audit.js';
import { resetTelegramTokenCache, setTelegramWebhook, testTelegramConnection } from '../lib/telegram.js';
import { resetGeminiCache, testGeminiConnection, DEFAULT_MODEL } from '../lib/gemini.js';
import { resetAiProvidersCache, testProvider, DEFAULT_CHAIN } from '../lib/aiProviders.js';
import { smtpConfig, mailApiConfig, sendMail, SMTP_PRIVATE_KEYS } from '../lib/mail.js';
import { rescheduleCloudAutoBackup } from './backup.js';
import { resetMegaCache, cloudConfig, testMega } from '../lib/cloudBackup.js';
import { sendServerError } from '../lib/httpError.js';
import { optimizeLogo } from '../lib/images.js';
import { shortCache, invalidatePublic } from '../lib/publicCache.js';
// 🌐 Data i18n — ကုမ္ပဏီ အချက်အလက် (company_name/about/address…) ဘာသာပြန်
// localizeSettings — GET handler တွင် ?lang= အတွက် (public site က ဤ endpoint ကို သုံးသည်)
import { sanitizeI18n, TRANSLATABLE, localizeSettings, langOf } from '../lib/i18n.js';
// 🔐 M-5 — secrets encryption-at-rest (settings table)
import { encryptSecret, decryptSecret, decryptSecretsInPlace, isEncryptedSecret, encryptionKeyConfigured, SECRET_KEYS, SecretsKeyError } from '../lib/secretCrypto.js';
// 🛡️ Trusted login IP — OTP ပို့မှု fail အခါ password login fallback
import { clearTrustedIpCache } from '../lib/trustedLoginIps.js';

const router = Router();
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BRAND_DIR = path.join(__dirname, '../../uploads/brand');
fs.mkdirSync(BRAND_DIR, { recursive: true });

const DEFAULTS = {
  company_name: 'အိမ်ခြံမြေ စနစ်',
  tagline: 'အိမ်၊ ခြံ၊ မြေ အကျိုးဆောင်',
  logo: '',
  logo_bg: '',  // empty = transparent (logo နောက်ခံအရောင်)
  logo_shape: 'rounded',  // rounded / square / circle — logo ပုံသဏ္ဍာန်
  logo_size: '40',  // logo အရွယ်အစား (px)
  logo_padding: '4',  // logo အတွင်း padding (px)
  brand_align: 'center',  // sidebar/login — logo+name+tagline alignment (left / center)
  brand_hero: '0',  // Website Home hero — ကုမ္ပဏီ အမည် + logo + tagline ထင်ရှားစွာ ပြရန် (1 = ပြမည်)
  dropdown_options: '',  // JSON — dropdown စာရင်းများ (Admin မှ ပြင်ဆင်နိုင်)
  pdf_watermark_opacity: '0.14',  // PDF watermark အား (opacity 0.05–0.40) — ပိုထူလေ ဖျက်ရခက်လေ
  pdf_watermark_font: '56',  // PDF watermark company-name font size (pt)
  pdf_watermark_spacing: '140',  // PDF watermark diagonal ကြား အကွာအဝေး (pt — သေးလေ သိပ်လေ)
  photo_watermark_opacity: '1',  // Photo download — ထောင့် logo watermark ထူမှု (opacity 0.1–1.0 — 1 = မူလ အပြည့်)
  primary_color: '#107c2a',  // မူလအရောင် (ကုမ္ပဏီအစိမ်း — production တွင် သတ်မှတ်ထားသည်) — client CSS base (--brand) နှင့် DEFAULT_THEME တို့နှင့် တသမတ်တည်း
  accent_color: '#ef4444',   // accent (red — logo swoosh)
  marker_color_sale: '#16a34a',  // မြေပုံ marker — ရောင်းရန်
  marker_color_rent: '#2563eb',  // မြေပုံ marker — ငှားရန်
  marker_color_both: '#9333ea',  // မြေပုံ marker — နှစ်မျိုးလုံး
  font_scale: '1',
  font_family: 'pyidaungsu',
  website_chart_year: '',
  price_alert_pct: '10',  // ဈေးကွက် စောင့်ကြည့်မှတ်တမ်း — ယခင်ကြော်ငြာဈေးနှင့် နှိုင်းယှဉ်၍ ဤ % ထက် ကျော်လွန်ပြောင်းလဲပါက သတိပေးချက် (ဥပမာ 10 = ±10%)
  site_width: '1200',  // Website အကြောင်းအရာ အကျယ် — 1200 / 1400 / 1600 / auto (min(94%, 1600px))
  glass_effect: '0',  // Water Glass Effect (macOS/iOS ပုံစံ) — Login ကတ် / Admin topbar / Website header / Modal / Follow-up panel
  glass_blur: '12',  // Glass blur အား (px)
  dark_mode: '1',  // Dark Mode (အမှောင်ပုံစံ) — Admin ရော Website ရော ချက်ချင်း သက်ရောက်သည်
  // 💳 Portal Plan / Monetization — စနစ်အဆင့် ငွေကောက်ခံမှုပုံစံ (lib/monetization.js နှင့် တူညီ)
  monetization_mode: 'free',  // free | trial | paid
  monetization_free_until: '',  // trial ကာလ ဆုံးမည့်ရက် (YYYY-MM-DD)
  plan_price_monthly: '',  // လစဉ်ကြေး (ပြသရန် — ငွေကောက်ခံခြင်းကို နောက်ပိုင်း payment gateway ဖြင့် ချိတ်ဆက်မည်)
  code_prefix: 'PR',
  currency: 'MMK',
  money_unit: 'lakh',  // ငွေပမာဏ ပြသယူနစ် — lakh (သိန်း) / million (သန်း) / crore (ကုဋေ)
  // ငွေလဲနှုန်း (MMK per 1 unit) — Website ဈေးစစ်ထုတ်မှု (အကြောင်းကြားချက် max သိန်း) ကို
  // USD/THB/CNY/SGD/EUR/JPY စာရင်းများနှင့် နှိုင်းယှဉ်ရန် (lib/exchangeRates.js DEFAULT_EXCHANGE_RATES နှင့် ကိုညီ)
  exchange_rates: '{"USD":2900,"THB":85,"CNY":400,"SGD":2200,"EUR":3200,"JPY":20}',
  phone: '',
  phone2: '',
  phone3: '',
  email: '',
  address: '',
  open_hours: '',
  about: '',
  about_trust: '',  // JSON — About စာမျက်နှာ "ဘာကြောင့် ရွေးချယ်သင့်သလဲ" အချက် ၄ ခု [{icon,title,text}] (Website About မှ ဖတ်သည်)
  facebook: '',
  website: '',
  whatsapp: '',
  viber: '',
  telegram: '',
  tiktok: '',
  youtube: '',
  instagram: '',
  linkedin: '',
  x: '',  // X (Twitter)
  google_maps_api_key: '',
  default_township: '',
  require_password_on_save: '0',  // ဒေတာပြောင်းလဲမှုတိုင်း password ပြန်အတည်ပြုရန် (ဝန်ထမ်း tracking)
  otp_enabled: '0',  // Login OTP/2FA — password ပြီးနောက် email code
  register_otp_enabled: '0',  // Agent အကောင့်ဖွင့်ခြင်း → email OTP အတည်ပြုမှု (SMTP ဖွင့်ထားမှသာ အလုပ်လုပ်သည်)
  otp_sms_enabled: '0',  // OTP via SMS (ဖုန်းနံပါတ်) — groundwork: server .env တွင် SMS_HTTP_URL ချိတ်ပြီးမှ အလုပ်လုပ်သည် (docs/PHONE-OTP-PLAN.md)
  // 🛡️ Trusted login IP — OTP ပို့မှု fail ဖြစ်သောအခါ (Gmail App Password မှန်မမှန် · SMS credit ကုန်) ဤ network ကနေသာ
  //    password ဖြင့် ဝင်ခွင့်ပြုသည် (admin အကောင့်များ lockout မဖြစ်စေရန်) · comma/newline ဖြင့်ခွဲထား —
  //    `192.168.1.50` · `192.168.1.0/24` · `*` (⚠️ အလုံးလုံး — OTP ကာကွယ် အလုံးလုံး ပျက်ပါမယ်) · ဗလာ = ပိတ်
  login_trusted_ips: '',
  // (trusted-IP cache — settings ပြောင်းတိုင်း ချင်းစီရှင်းရန် `clearTrustedIpCache()` ခေါ်သည်)
  site_url: 'http://localhost:5173',  // reset link စသည် website base URL (production တွင် ပြောင်းရန်)
  smtp_enabled: '0',
  smtp_host: 'smtp.gmail.com',
  smtp_port: '587',
  smtp_user: '',
  smtp_pass: '',  // လျှို့ဝှက် — public GET တွင် မပြ (Admin သာမြင်)
  smtp_from: '',
  notify_email: '',  // မေးမြန်းချက်အသစ်ရောက်လျှင် ပို့မည့်လိပ်စာ
  notify_telegram_chat: '',  // မေးမြန်းချက်အသစ်ရောက်လျှင် ပို့မည့် Telegram chat ID (ပိုင်ရှင် ဖုန်း)
  notify_telegram_enabled: '1',  // မေးမြန်းချက် Telegram အကြောင်းကြားချက် ဖွင့်/ပိတ် (API Keys tab — Telegram card မှ tick) — chat ID ရှိမှသာ ပို့မည်
  otp_method_enabled: '1',  // OTP ပို့ရန် Telegram လမ်းကြောင်း ဖွင့်/ပိတ် (API Keys tab — Telegram card မှ tick) — user က otp_method=telegram ရွေးထားမှသာ သက်ရောက်
  // HTTP Mail API — SMTP ပိတ်ထားသော hosting အတွက် (brevo / sendgrid / resend)
  // mail_api ရွေးထားလျှင် ဤ API က SMTP ထက် ဦးစားပေးသုံးသည်
  mail_api: '',
  mail_api_key: '',  // လျှို့ဝှက်
  mail_from_email: '',  // API ဖြင့် ပို့မည့် လိပ်စာ (provider တွင် အတည်ပြုထားရန် လို) — ဗလာလျှင် smtp_user သုံး
  mail_from_name: '',  // API ဖြင့် ပို့မည့် အမည် — ဗလာလျှင် smtp_from သုံး
  // Cloud Backup (Telegram / MEGA) — backup ဖိုင်ကို cloud သို့ အလိုအလျောက် ပို့ (Google Cloud Console မလို)
  tg_enabled: '0',  // Telegram ဖွင့်/ပိတ်
  tg_token: '',  // BotFather မှ bot token — လျှို့ဝှက် (public GET တွင် မပြ)
  tg_chat_id: '',  // Channel/chat ID (ဥပမာ -1001234567890)
  mega_enabled: '0',  // MEGA ဖွင့်/ပိတ်
  mega_email: '',  // MEGA account email
  mega_password: '',  // MEGA account password — လျှို့ဝှက် (public GET တွင် မပြ)
  mega_folder: 'umtk-backups',  // MEGA ထဲ backup folder နာမည်
  cloud_status: '',  // JSON — နောက်ဆုံး cloud upload ရလဒ် ({ telegram: {ok,at,error}, mega: {...} })
  cloud_auto_enabled: '0',  // Cloud Auto Backup — cloud ကိုပဲ အလိုအလျောက် (local မသိမ်း)
  cloud_auto_hours: '24',  // Cloud Auto Backup ကြားကာလ (နာရီ) — 1 / 6 / 12 / 24 / 48 / 72 / 168
  gemini_api_key: '',  // 🤖 Gemini (AI) API key — လျှို့ဝှက် (public GET တွင် မပြ) · env GEMINI_API_KEY ထက် ဦးစားပေး
  gemini_model: DEFAULT_MODEL,  // Gemini model — env GEMINI_MODEL မရှိလျှင် ဤတန်ဖိုး သုံး
  // 🤖 AI provider layer (chatbot + admin AI) — Groq အဓိက၊ OpenRouter ဒုတိယ (မြန်မာ/တရုတ် network က Gemini မခေါ်နိုင်)
  groq_api_key: '',  // Groq API key — လျှို့ဝှက် (free ၁,၀၀၀ ခေါ်/နေ့) · env GROQ_API_KEY
  groq_model: '',  // Groq model — ဗလာဖြစ်လျှင် provider default (llama-3.3-70b-versatile)
  openrouter_api_key: '',  // OpenRouter API key — လျှို့ဝှက် · env OPENROUTER_API_KEY
  openrouter_model: '',  // OpenRouter model — ဗလာဖြစ်လျှင် provider default (":free" model)
  ai_provider_chain: DEFAULT_CHAIN,  // AI provider အစဉ် — groq,openrouter,gemini (အရှေ့က provider အမှန်တကယ်ဖြစ်ရမယ်)
};



// Public settings (no auth needed) — လျှို့ဝှက်ချက်များကို role='admin' မှသာ ပြသည်
// (C-1 fix — ယခင်က ဝင်ထားသော user တိုင်း (customer/agent ပါ) SMTP/cloud/AI secrets ရသည်)
function optionalAuth(req, res, next) {
  // session cookie (httpOnly) သို့မဟုတ် Bearer token ဖြင့် ဝင်ထားသူကို req.user ထဲ ထည့်သည် —
  // role စစ်ခြင်းကို GET handler တွင် ပြုလုပ်သည် (admin မှသာ secrets)
  const token = getTokenFromReq(req);
  if (token) {
    try { req.user = jwt.verify(token, getSecret()); } catch {}
  }
  next();
}

// Public (anonymous) site အတွက် လိုအပ်သော settings fields — ကျန် admin-သာ fields (marker အရောင် / code_prefix /
// backup / OTP / price-alert / google-maps key စသည်) ကို ဖယ်ကာ payload သေးစေရန် (admin ဝင်ထားသူအား
// full response — settings ဖောင် အကုန်လိုသည် · ဤ list သည် client/src ရှိ အသုံးပြုမှုနှင့် ညှိထားသည်)
const PUBLIC_SETTINGS = [
  'company_name', 'tagline', 'logo', 'logo_bg', 'logo_shape', 'logo_size', 'logo_padding', 'brand_align', 'brand_hero',
  'primary_color', 'accent_color', 'font_scale', 'font_family', 'glass_effect', 'glass_blur', 'dark_mode',
  'money_unit', 'currency', 'site_width', 'dropdown_options',
  'marker_color_sale', 'marker_color_rent', 'marker_color_both', // public map (SiteMap) — lib/mapMarkers မှ သုံး
  'photo_watermark', // website ပုံပြချိန် client logo overlay ပြရန် (download မှာ server က ရိုက်သည်)
  'photo_watermark_opacity', // photo download ထောင့် logo ထူမှု (Admin slider)
  'phone', 'phone2', 'phone3', 'email', 'address', 'open_hours', 'about', 'about_trust',
  'facebook', 'website', 'whatsapp', 'viber', 'telegram', 'tiktok', 'youtube', 'instagram', 'linkedin', 'x',
];

router.get('/', optionalAuth, shortCache(30 * 1000, 'settings'), async (req, res) => {
  // 🌐 i18n ကိုပါ ဆွဲ — website (public) က ဤ endpoint ကို ?lang= ဖြင့် ခေါ်သဖြင့်
  // ဘာသာပြန် တန်ဖိုးများ (settings.i18n — tagline · open_hours · about · address …)
  // ဒီမှ ပြန်ရမည် (ယခင်က /api/public/settings မှသာ localize လုပ်ခဲ့သည် —
  // SettingsContext က /api/settings ကို သုံးသဖြင့် EN/中文 တွင် မြန်မာလိုပဲ ကျန်နေခဲ့သည်)
  const rows = await query('SELECT key, value, i18n FROM settings');
  const s = { ...DEFAULTS };
  const i18nByKey = {};
  for (const r of rows.rows) {
    s[r.key] = r.value;
    if (r.i18n && typeof r.i18n === 'object' && !Array.isArray(r.i18n)) i18nByKey[r.key] = r.i18n;
  }
  // 🌐 ဘာသာပြန် (settings ဇယားတွင် per-key i18n) — မြန်မာ မူရင်း ကော်လံ မထိ
  Object.assign(s, localizeSettings(s, i18nByKey, langOf(req)));
  // 🔐 M-5 — DB ထဲ စာဝှက်ထားသော secret keys ကို plaintext ပြန် (admin မြင်ရမည့် payload —
  // non-admin response တွင် အောက်မှာ ဖျက်ပြီးသားဖြစ်သည်)။ legacy plaintext rows များလည်း
  // ဒီမှ မထိခိုက်ဘဲ ပြန်ရသည် (backward compatible)။
  decryptSecretsInPlace(s);
  // logo_data/logo_mime (base64 — 47KB+) ကို client သို့ မပို့ — client က မသုံး (logo URL သာ သုံး၊
  // server က disk မရှိလျှင် DB base64 မှ ပြန်ဖတ်သည် readLogoFromDb)
  // admin settings page loading မြန်စေရန် GET payload 49KB → 2KB
  delete s.logo_data;
  delete s.logo_mime;
  // 🔐 zip_password (admin စကားဝှက်) ကို API မှ ဘယ်တော့မှ မပြန် (လုံခြုံရေး — plaintext admin password)
  delete s.zip_password;
  // 🔐 Credential keys — SMTP_PRIVATE_KEYS ပြင်၍ admin မဟုတ်သူများအတွက် ထပ်မံ ဖျောက်ရန်
  // (smtp_pass / mail_api_key များကို SMTP_PRIVATE_KEYS တွင် ပြီးသား — ဤဟာများမှာ
  //  Telegram bot token · MEGA password · Gemini API key · Google Maps key)
  const CREDENTIAL_KEYS = ['tg_token', 'mega_password', 'gemini_api_key', 'google_maps_api_key', 'groq_api_key', 'openrouter_api_key'];
  const isAdmin = isAdminRole(req.user?.role);
  if (!isAdmin) {
    // C-1 fix — non-admin (anonymous + ဝင်ထားသော staff/agent/customer) အတွက်
    // လျှို့ဝှက်ချက်အားလုံး ဖျောက်သည် (SMTP/cloud/AI credentials မပေါက်ကြားစေရန်)
    for (const k of SMTP_PRIVATE_KEYS) s[k] = '';
    for (const k of CREDENTIAL_KEYS) s[k] = '';
    if (!req.user) {
      for (const k of Object.keys(s)) {
        if (!PUBLIC_SETTINGS.includes(k)) delete s[k]; // anonymous — payload သေး
      }
    }
  }
  // 🔐 Telegram bot token — plaintext ကို client သို့ ဘယ်တော့မှ မပြန်တော့ပါ (2026-10-23)၊
  //   · Super Admin — မျက်နှာဖုံး (•••••••• + နောက်ဆုံး ၄ လုံး) သာ မြင်ရ (token မှန်/မမှန် ခွဲဖို့)
  //   · အခြား admin — '' သာ · `tg_token_set` ဖြင့် သတ်မှတ်ပြီး/မပြီး သိရ (UI badge မမှားစေရ)
  //   · non-admin — အပေါ်တွင် '' ပြီးသား (ဖျက်ခံရသည်)
  // ပြောင်းခြင်း/ရှင်းခြင်းကို Super Admin သာ လုပ်နိုင်သည် (PUT handler) — mask ကို ပြန်ပို့မိလျှင်လည်း မသိမ်းရ
  if (isAdmin) {
    const tgPlain = String(s.tg_token || '').trim();
    s.tg_token_set = tgPlain ? '1' : '0';
    s.tg_token = tgPlain && isSuperAdminRole(req.user?.role) ? maskTokenTail(tgPlain) : '';
  }
  // 🔐 Security alert ဆက်တင်များ (Super Admin → Security) — သာမန် admin/အခြားသူများသို့ မ​ပြ
  // (သာမန် admin က Settings form ဖြင့် မပြင်နိုင်ရန် — GET တွင်ပါ မပြထားခြင်းက ပိုလုံခြုံ)
  if (!isSuperAdminRole(req.user?.role)) {
    for (const k of SECURITY_SETTING_KEYS) delete s[k];
  }
  // Secrets ပါသော full payload ကို admin မှသာ ရသည် — browser cache (heuristic caching
  // အပါအဝင်) တွင် မသိမ်းစေရန် no-store။ (non-admin response သည် shortCache မှ
  // Vary: Cookie + public, max-age=30 ရပြီးသား — secrets မပါသောကြောင့် ဘေးကင်း)
  if (isAdmin) res.set('Cache-Control', 'private, no-store');
  res.json({ settings: s });
});

// Save settings (admin) — requireAuth ဦးစွာ (req.user မရှိလျှင် requirePerm က 401 ပြန်သည်)
router.put('/', requireAuth, requirePerm('settings.manage'), async (req, res) => {
  const body = req.body || {};
  // 🔐 Security alert ဆက်တင်များကို ဆူပါ အက်ဒမင် သာ ပြင်နိုင်သည် — သာမန် admin ပို့မိလျှင်
  // တိတ်ဆိတ်စွာ ဖယ်သည် (အခြား settings သိမ်းမှု မပျက်စေရ · တန်ဖိုးလည်း မ​ပြောင်း)
  if (!isSuperAdminRole(req.user.role)) {
    for (const k of SECURITY_SETTING_KEYS) delete body[k];
  }
  // 🔐 Telegram bot token — Super Admin သာ ပြောင်း/ရှင်းနိုင်။ သာမန် admin ပို့မိလျှင်
  // တိတ်ဆိတ်စွာ ဖယ်သည် (အခြား setting သိမ်းမှု မပျက်စေရ — SECURITY_SETTING_KEYS နှင့် တူညီသော ပုံစံ)။
  // မျက်နှာဖုံး (••••••••abcd) ကို ပြန်ပို့မိလျှင်လည်း "မပြောင်း" ဟု ယူ — mask ကို token အဖြစ် မသိမ်းရ။
  if (body.tg_token !== undefined) {
    if (!isSuperAdminRole(req.user.role)) delete body.tg_token;
    else if (typeof body.tg_token === 'string' && body.tg_token.includes('•')) delete body.tg_token;
  }
  // 🔐 zip_password (admin စကားဝှက်) ကို ဤ endpoint မှ မသိမ်းနိုင် —
  // backup/zip-password (admin စကားဝှက် မှန်ကြောင်း စစ်ပြီးမှသာ) / password ပြောင်းသည့် routes များမှသာ သိမ်းသည်
  delete body.zip_password;
  // smtp_pass ဗလာပို့လျှင် သိမ်းထားပြီးသားကို မပြောင်း (သိမ်းတိုင်း မဖျက်ရန်)
  if (body.smtp_pass === undefined || body.smtp_pass === '' || body.smtp_pass === null) {
    delete body.smtp_pass;
  } else {
    // App Password ထဲ space မရှိသင့် — "abcd efgh ijkl mnop" ပုံစံ space ပါကူးထည့်မိလျှင် ဖြုတ်ပြီး သိမ်းသည်
    body.smtp_pass = String(body.smtp_pass).replace(/\s+/g, '');
  }
  // mail_api_key ဗလာပို့လျှင် သိမ်းထားပြီးသားကို မပြောင်း (သိမ်းတိုင်း မဖျက်ရန်)
  if (body.mail_api_key === undefined || body.mail_api_key === '' || body.mail_api_key === null) {
    delete body.mail_api_key;
  } else {
    body.mail_api_key = String(body.mail_api_key).replace(/\s+/g, '');
  }
  // Cloud Backup လျှို့ဝှက်များ — tg_token / mega_password / gemini_api_key ဗလာပို့လျှင် သိမ်းထားပြီးသားကို မပြောင်း (space ဖြုတ်ပြီး သိမ်း)
  // '__CLEAR__' = ရည်ရွယ်ချက်ရှိရှိ ရှင်းလင်းခြင်း (Admin ဆက်တင်မှ "ဖျက်မည်" ခလုတ်) — ဗလာ ပို့ခြင်းနှင့်
  // မတူ — ဗလာက "မထိပါ"၊ sentinel က "ဖျက်ပါ" ဟု ခွဲထားသည် (မဟုတ်လျှင် အကောင့်ပြောင်းသည့်အခါ အဟောင်း ဆက်ကျန်)
  for (const k of ['tg_token', 'mega_password', 'gemini_api_key', 'google_maps_api_key', 'groq_api_key', 'openrouter_api_key']) {
    if (body[k] === CLEAR_SENTINEL) { body[k] = ''; continue; }
    if (body[k] === undefined || body[k] === '' || body[k] === null) {
      delete body[k];
    } else {
      body[k] = String(body[k]).replace(/\s+/g, '');
    }
  }
  // smtp_pass / mail_api_key လည်း အလားတူ (ဤနှစ်ခုကို အပေါ်တွင် သီးသန့် စစ်ထားသည် — sentinel ကို ဤနေရာမှ ကိုင်သည်)
  for (const k of ['smtp_pass', 'mail_api_key']) {
    if (body[k] === CLEAR_SENTINEL) body[k] = '';
  }
  // 🌐 Data i18n — settings key တစ်ခုစီ၏ ဘာသာပြန် ({ key: { en:{value}, zh:{value} } })။
  // settings key အနေဖြင့် မသိမ်းမိစေရန် body မှ ဖြုတ်ပြီး သီးသန့် UPDATE လုပ်သည် (မြန်မာ value ကော်လံ မထိ)။
  const i18nBody = body.i18n && typeof body.i18n === 'object' && !Array.isArray(body.i18n) ? body.i18n : null;
  delete body.i18n;
  // code_prefix ပြောင်းလျှင် — ရှိပြီးသား အိမ်ခြံမြေကုဒ်များကိုပါ လိုက်ပြောင်းပေး
  // (auto-format ကုဒ် "PREFIX-0001" ပုံစံများကို ပြောင်းသည် — Excel မှ စိတ်ကြိုက်ရိုက်ထည့်ထားသော ကုဒ်များကို မထိ)
  // NOTE: သိမ်းခြင်း (အောက်က for loop) မတိုင်မီ old prefix ကို ဖတ်ရမည်
  let codesUpdated = 0;
  if (body.code_prefix !== undefined && body.code_prefix !== null) {
    const oldRow = await q1(`SELECT value FROM settings WHERE key = 'code_prefix'`);
    const oldPrefix = String(oldRow?.value || '').trim() || 'PR';
    const newPrefix = String(body.code_prefix ?? '').trim() || 'PR';
    if (newPrefix !== oldPrefix) {
      // N+1 ရှောင် — property တစ်ခုချင်းစီ UPDATE (query ၁ ခုစီ) အစား single UPDATE တစ်ခုတည်း
      // ကုဒ်ဗလာ သို့မဟုတ် ဟောင်းပုံစံ "OLD-1234" နှင့် ကိုက်သော စာရင်းများကိုသာ ပြောင်းသည်
      // (Excel မှ စိတ်ကြိုက်ရိုက်ထည့်ထားသော ကုဒ်များကို မထိ) — formatPropertyCode နှင့် တူညီသော ဖော်မက်
      const pattern = '^' + escapeRegExp(oldPrefix) + '-[0-9]+$';
      const upd = await query(
        `UPDATE properties SET code = $1 || '-' || LPAD(id::text, 4, '0')
         WHERE code IS NULL OR code = '' OR code ~ $2`,
        [newPrefix, pattern]
      );
      codesUpdated = upd.rowCount || 0;
    }
  }
  // Telegram token ပြောင်းလျှင် — cache ရှင်း (သိမ်းပြီး ချက်ချင်း အသုံးပြုရန်)
  // getMe ဖြင့် token နှင့်ကိုက်ညီသော bot @username ကို အလိုအလျောက် သိမ်းသည်။
  let telegramWebhook = null;
  if (body.tg_token !== undefined) {
    // Token အသစ်ကို DB မသိမ်းမီ Telegram API စမ်းပြီးမှ webhook မှတ်ပုံတင်မည်။
    // setTelegramWebhook သည် cache ထဲရှိ token ကို သုံးနိုင်သောကြောင့် token အသစ်ကို တိုက်ရိုက်ပေးသည်။
    const incomingToken = String(body.tg_token || '').trim();
    resetTelegramTokenCache();
    // Bot webhook ကို ချက်ချင်း မှတ်ပုံတင်သည် — user က /start link နှိပ်လျှင် ဤ server သို့
    // message ပြန်ရောက်ရန် (Telegram OTP ချိတ်ဆက်မှု အလုပ်လုပ်ရန် မဖြစ်မနေ လို)
    // site_url ကို Admin ဆက်တင်တွင် သိမ်းထားသည် — မရှိလျှင် SITE_URL env သုံး
    try {
      const siteRow = await q1(`SELECT value FROM settings WHERE key = 'site_url'`);
      const base = String(siteRow?.value || process.env.SITE_URL || '').trim().replace(/\/$/, '');
      if (base && incomingToken) telegramWebhook = await setTelegramWebhook(base, incomingToken);
    } catch { /* webhook မအောင်လျှင် boot ချိန်တွင်လည်း ပြန်ကြိုးစားမည် */ }
    // Bot @username ကို getMe ဖြင့် အလိုအလျောက် ရယူပြီး telegram_bot_name ထဲ သိမ်းသည်
    // — OTP /start link (https://t.me/<bot_name>?start=link_<id>) က token နှင့် ကိုက်ညီသော
    //   bot ကို ညွှန်ရန် (ဆက်တင်ထဲ ကိုယ်တိုင်ရိုက်စရာမလို)
    try {
      const token = String(body.tg_token).trim();
      if (token) {
        const r = await fetch(`https://api.telegram.org/bot${token}/getMe`, { signal: AbortSignal.timeout(15000) });
        const data = await r.json();
        if (data.ok && data.result?.username) {
          body.telegram_bot_name = `@${String(data.result.username).replace(/^@+/, '')}`;
        } else if (data.ok) {
          console.error('[telegram] getMe returned no username');
        } else {
          console.error('[telegram] getMe failed:', data.description);
        }
      }
    } catch (e) {
      console.error('[telegram] getMe (bot name auto-fill) error:', e.message);
    }
  }
  // 💳 Monetization — mode တန်ဖိုး မမှန်လျှင် ငြင်းပယ် (မမှန်သော တန်ဖိုးကို သိမ်းမိလျှင်
  // monetization က silent ပိတ်သွားပြီး အားလုံး free ဖြစ်တတ်သည် — အမှားကို ကြိုတင်ကာကွယ်)
  if (body.monetization_mode !== undefined) {
    const m = String(body.monetization_mode);
    if (!['free', 'trial', 'paid'].includes(m)) {
      return res.status(400).json({ error: 'monetization_mode သည် free / trial / paid သာ ဖြစ်ရမည်' });
    }
    body.monetization_mode = m;
  }
  // 🔐 M-5 + H-2 — secret keys ကို စာဝှက်ပြီးမှ သိမ်းသည် (settings table ထဲ plaintext မကျန်ရန်)။
  // ရှိပြီးသား ciphertext ကို ထပ်စာဝှက်ခြင်း မရှိ (prefix စစ် — encryptSecret)။
  // 🔐 H-2 fail-closed — **အသစ်/ပြောင်းလဲသော** secret ကို key မရှိဘဲ သိမ်းလျှင် 409 ပြန်သည်
  // (ယခင် fail-open — plaintext သိမ်းမိသည်)။
  // 🔐 fix (2026-09-29) — admin form သည် GET ပြန်လာသော (decrypt ဖြည်ပြီး) value ကို မပြောင်းဘဲ
  // ပြန်ပို့တတ်သည် — ထို **မပြောင်းလဲသော** value ကို stored နှင့် တူလျှင် skip လုပ်သည်
  // (stored row လုံးဝ မထိ — encrypted/plaintext မည်သို့ပင် ဖြစ်စေ)။ မဟုတ်ရင် toggle သို့မဟုတ်
  // အခြား setting တစ်ခုတည်း ပြင်လိုက်တိုင်း secret ပြန်ရေးရန် ကြိုးစားပြီး key မရှိပါက 409
  // ဖြင့် save အားလုံး ပိတ်သွားသည် (2026-09-29 Telegram Cloud Backup test တွင် ဖမ်းမိ)။
  const secretKeysInBody = SECRET_KEYS.filter((k) => body[k] !== undefined && body[k] !== null && body[k] !== '');
  let storedRaw = {};
  if (secretKeysInBody.length) {
    const rows = await query('SELECT key, value FROM settings WHERE key = ANY($1::text[])', [secretKeysInBody]);
    for (const r of rows.rows) storedRaw[r.key] = String(r.value ?? '');
  }
  try {
    for (const k of secretKeysInBody) {
      const incoming = String(body[k]);
      const enc = isEncryptedSecret(storedRaw[k] || '');
      let storedPlain = enc ? null : (storedRaw[k] ?? null); // ciphertext ဖြည်၍ မရပါက null (changed အနေဖြင့် ဆက်)
      if (enc) { try { storedPlain = decryptSecret(storedRaw[k]); } catch { storedPlain = null; } }
      if (storedPlain !== null && storedPlain === incoming) {
        // မပြောင်းလဲ — stored row လုံးဝ မထိ။ · encrypted ဖြစ်ပြီးသားလျှင် skip အမြဲ လုံခြုံ (IV churn မရှိ)
        // · legacy plaintext လျှင် key မရှိမှသာ skip — key ရှိလျှင် အောက်မှ encryptSecret က at-rest upgrade လုပ်သည်
        if (enc || !encryptionKeyConfigured()) { delete body[k]; continue; }
      }
      body[k] = encryptSecret(incoming); // key မရှိလျှင် SecretsKeyError → အောက်တွင် 409
    }
  } catch (e) {
    if (e instanceof SecretsKeyError) {
      return res.status(409).json({
        error: `လျှို့ဝှက် တန်ဖိုးအသစ်/ပြောင်းလဲမှုကို စာဝှက်၍ မရပါ — ${e.message} (plaintext သိမ်းခြင်းကို ပိတ်ထားသည် · H-2)`,
        code: 'secrets_key_missing',
      });
    }
    throw e;
  }
  // သိမ်းမြန်ရန် — key တစ်ခုချင်းစီ query ပြေးမည့်အစား တစ်ကြိမ်တည်း batch upsert
  const entries = Object.entries(body);
  if (entries.length) {
    const values = [];
    const params = [];
    entries.forEach(([key, value], i) => {
      params.push(key, String(value ?? ''));
      values.push(`($${i * 2 + 1}, $${i * 2 + 2})`);
    });
    await query(
      `INSERT INTO settings (key, value) VALUES ${values.join(', ')}
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
      params
    );
  }
  // 🌐 ဘာသာပြန် — ရှိပြီးသား key များအတွက်သာ (key အသစ် မဖန်တီး — မူရင်း value ကော်လံ မထိ)
  if (i18nBody) {
    for (const [key, val] of Object.entries(i18nBody)) {
      const clean = sanitizeI18n(val, TRANSLATABLE.settings);
      if (!Object.keys(clean).length) continue;
      await q1(`UPDATE settings SET i18n = $2::jsonb WHERE key = $1`, [String(key).slice(0, 80), JSON.stringify(clean)]);
    }
  }
  await logActivity(req.user, 'update_settings', 'settings', null, { keys: Object.keys(body), codesUpdated, i18n_keys: i18nBody ? Object.keys(i18nBody) : [] });
  // Public settings cache ကို ချက်ချင်း ဖျက် — website ပေါ်တွင် နာမည်/logo/အရောင် အသစ် ချက်ချင်း သက်ရောက်ရန်
  invalidatePublic('settings');
  // Cloud Auto Backup ဆက်တင်ပြောင်းလျှင် — timer ကို ချက်ချင်း ပြန်စီစဉ်ပေး (restart စောင့်စရာမလို)
  if (Object.keys(body).some((k) => ['cloud_auto_enabled', 'cloud_auto_hours'].includes(k))) {
    // firstRun:false — ၅ မိနစ် first-run ကို ပြန်မစီစဉ်ဘဲ interval ကိုသာ ပြောင်း
    try { await rescheduleCloudAutoBackup({ firstRun: false }); } catch (e) { console.error('[cloud-backup] reschedule failed:', e.message); }
  }
  // MEGA credentials ပြောင်းလျှင် — cache ရှင်းပြီး အသစ်ချိတ်ရန်
  if (Object.keys(body).some((k) => ['mega_email', 'mega_password'].includes(k))) {
    resetMegaCache();
  }
  // Gemini (AI) key/model ပြောင်းလျှင် — cache ရှင်း၍ server restart မလိုဘဲ ချက်ချင်း သက်ရောက်ရန်
  if (Object.keys(body).some((k) => k === 'gemini_api_key' || k === 'gemini_model')) {
    resetGeminiCache();
  }
  // 🤖 AI provider chain (Groq/OpenRouter/Gemini) ပြောင်းလျှင် — ချက်ချင်း အလုပ်လုပ်စေရန် cache ရှင်း
  if (Object.keys(body).some((k) => ['groq_api_key', 'groq_model', 'openrouter_api_key', 'openrouter_model', 'ai_provider_chain'].includes(k))) {
    resetAiProvidersCache();
  }
  // 🛡️ Trusted login IP ပြောင်းလျှင် — cache ရှင်း (သိမ်းပြီးချင်း အသက်ရောက်စေရန်)
  if (Object.keys(body).includes('login_trusted_ips')) clearTrustedIpCache();
  res.json({ ok: true, codesUpdated, telegramWebhook });
});

// လျှို့ဝှက် token ကို မျက်နှာဖုံးပြ — နောက်ဆုံး ၄ လုံးသာ ကျန် (••••••••abcd)
function maskTokenTail(v) {
  const str = String(v || '');
  return str ? `••••••••${str.slice(-4)}` : '';
}

function escapeRegExp(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// သိမ်းထားပြီးသား mail/SMTP ဆက်တင်များ (secret များကို ပြန်ဖွဲ့ပြီး) — စမ်းသပ်မှုများအတွက်
// fetch config function များသည် args မှသာ ဖတ်သဖြင့် "စမ်းသပ်မည်" နှိပ်တိုင်း secret ပြန်ရိုက်ရန် မလိုစေရ
// (ဖောင်မှ ပို့လာသော တန်ဖိုး ရှိလျှင် ၎င်းက ဦးစားပေး — မသိမ်းရသေးသော တန်ဖိုးဖြင့်လည်း စမ်းနိုင်)
// Admin ဆက်တင်မှ secret တစ်ခုကို ရှင်းလင်းရန် sentinel (ဗလာ = မထိပါ)
const CLEAR_SENTINEL = '__CLEAR__';

async function storedMailSettings() {
  const { rows } = await query(
    `SELECT key, value FROM settings WHERE key LIKE 'smtp_%' OR key LIKE 'mail_%' OR key IN ('notify_email', 'company_name')`
  );
  const s = {};
  for (const r of rows) s[r.key] = r.value;
  decryptSecretsInPlace(s); // smtp_pass / mail_api_key စာဝှက်ထားလျှင် ပြန်ဖြည်
  return s;
}

// ဖောင်မှ ပို့လာသော တန်ဖိုး (ဗလာ/undefined မဟုတ်သော) ဖြင့် သိမ်းထားပြီးသား ဆက်တင်ကို ဖုံးသည်
function mergeStored(stored, body) {
  const over = Object.fromEntries(
    Object.entries(body || {}).filter(([, v]) => v !== undefined && v !== null && v !== '')
  );
  return { ...stored, ...over };
}

// 🤖 AI provider (Groq / OpenRouter / Gemini) စမ်းသပ်ရန် — သိမ်းမထားဘဲ ဖောင်ထဲက key/model ဖြင့် စမ်းနိုင်သည်
router.post('/test-ai-provider', requireAuth, requirePerm('settings.manage'), async (req, res) => {
  try {
    const b = req.body || {};
    const r = await testProvider(b.provider, { apiKey: b.api_key, model: b.model });
    if (!r.ok) return res.status(400).json({ error: r.error });
    res.json({ ok: true, provider: String(b.provider || '').toLowerCase(), model: r.model, message: `✅ ${String(b.provider || '').toUpperCase()} ချိတ်ဆက်မှု အောင်မြင်ပါပြီ (${r.model})` });
  } catch (e) {
    res.status(400).json({ error: 'AI provider စမ်းသပ်၍မရပါ: ' + e.message });
  }
});

// Gemini (AI) API key စမ်းသပ်ရန် — သိမ်းမထားဘဲ ဖောင်ထဲက key/model ဖြင့် စမ်းနိုင်သည်
router.post('/test-gemini', requireAuth, requirePerm('settings.manage'), async (req, res) => {
  try {
    const b = req.body || {};
    const r = await testGeminiConnection(b.gemini_api_key, b.gemini_model);
    if (!r.ok) return res.status(400).json({ error: r.error });
    res.json({ ok: true, message: `✅ Gemini ချိတ်ဆက်မှု အောင်မြင်ပါပြီ (${r.model}${r.source === 'form' ? '' : ' — သိမ်းထားပြီးသား key'})`, model: r.model });
  } catch (e) {
    res.status(400).json({ error: 'Gemini စမ်းသပ်၍မရပါ: ' + e.message });
  }
});

// Telegram စမ်းသပ်ရန် — သိမ်းမထားဘဲ ဖောင်ထဲက token/chat id ဖြင့် စမ်းနိုင်သည်
// (token မှန်/မမှန် + chat သို့ စာ ရောက်/မရောက် — bot အမည်ပါ ပြန်ပေးသည်)
router.post('/test-telegram', requireAuth, requirePerm('settings.manage'), async (req, res) => {
  const b = req.body || {};
  const r = await testTelegramConnection(b.tg_token, b.tg_chat_id);
  if (!r.ok) return res.status(400).json({ error: r.error });
  res.json({ ok: true, message: r.message, bot: r.bot || '', sent: !!r.sent });
});

// Test email စမ်းပို့ — သိမ်းမထားဘဲ ဖောင်ထဲက တန်ဖိုးများနှင့် စမ်းနိုင်သည်
// (Mail API ရွေးထားလျှင် API ဖြင့်၊ မရွေးလျှင် SMTP ဖြင့်)
router.post('/test-email', requireAuth, requirePerm('settings.manage'), async (req, res) => {
  const b = req.body || {};
  // သိမ်းထားပြီးသား ဆက်တင်အပေါ် ဖောင်တန်ဖိုးများ ဖုံး၍ စမ်းသည် — secret (SMTP password/
  // API key) ကို မပြောင်းလိုဘဲ စမ်းလိုလျှင် ပြန်ရိုက်စရာ မလိုတော့ပါ (အရင် — ဗလာဆို စမ်းလို့မရ)
  const merged = mergeStored(await storedMailSettings(), b);
  const cfg = mailApiConfig(merged) || smtpConfig(merged);
  const isApi = !!(cfg && cfg.kind === 'api');
  if (!cfg) return res.status(400).json({ error: 'ပို့ပေးနည်း (Mail API သို့မဟုတ် SMTP) + user/API key ပြည့်စုံအောင် ဖြည့်ပါ' });
  const to = (merged.notify_email || '').trim() || (isApi ? cfg.fromEmail : cfg.auth.user);
  try {
    await sendMail(cfg, {
      to,
      subject: `✅ ${merged.company_name || 'အိမ်ခြံမြေစနစ်'} — အီးမေးလ်စမ်းသပ်မှု အောင်မြင်ပါပြီ`,
      html: `<div style="font-family:Arial,sans-serif;padding:24px"><h2 style="color:#166534">✅ အီးမေးလ်စနစ် အလုပ်လုပ်ပါပြီ</h2><p>ဤစာကို မြင်ရပါက ${isApi ? 'Mail API' : 'SMTP'} ဆက်တင်များ မှန်ကန်ပါပြီ — Customer မေးမြန်းချက်အသစ်ဝင်တိုင်း ဤနေရာသို့ အလိုအလျောက် email ရောက်မည်ဖြစ်သည်။</p><p style="color:#64748b">ပို့သည့်အချိန်: ${new Date().toLocaleString()}</p></div>`,
    });
    res.json({ ok: true, message: `✅ Test email ပို့ပြီးပါပြီ — ${to} သို့ ဝင်ကြည့်ပါ (${isApi ? 'Mail API' : 'SMTP'})` });
  } catch (e) {
    res.status(400).json({ error: `ပို့၍မရပါ: ${e.message}` });
  }
});

// MEGA (Cloud Backup) စမ်းသပ်ခြင်း — settings.manage ဖြင့် (Backup & Restore page ရဲ့
// /api/backup/test-cloud သည် backup.manage လိုသဖြင့် ဤ Hub မှ ဆက်တင်ခွင့်ဖြင့်သာ စမ်းနိုင်ရန်)
router.post('/test-mega', requireAuth, requirePerm('settings.manage'), async (req, res) => {
  try {
    const merged = mergeStored(await cloudConfig(), req.body || {});
    if (!merged.mega_email || !merged.mega_password) {
      return res.status(400).json({ error: 'MEGA email + password နှစ်ခုလုံး ဖြည့်ပါ' });
    }
    await testMega(merged);
    res.json({ ok: true, message: '✅ MEGA ချိတ်ဆက်မှု အောင်မြင်ပါပြီ' });
  } catch (e) {
    res.status(400).json({ error: `MEGA စမ်းသပ်မှု မအောင်ပါ: ${e.message}` });
  }
});

// Logo upload — WebP အဖြစ် ချုံ့၍ သိမ်းသည် (အရွယ်ကြီးလျှင် resize)
router.post('/logo', requireAuth, requirePerm('settings.manage'), upload.single('file'), verifyUploadSize, verifyUploadContent, async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No file' });
  let buffer = null;
  let ext = path.extname(req.file.originalname).toLowerCase() || '.png';
  try {
    buffer = await fs.promises.readFile(req.file.path);
    const opt = await optimizeLogo(buffer);
    if (opt) { buffer = opt.buffer; ext = opt.ext; }
  } catch (e) {
    try { fs.unlinkSync(req.file.path); } catch {}
    return sendServerError(res, e, 'logo-save');
  }
  let url = null;
  try {
    fs.mkdirSync(BRAND_DIR, { recursive: true });
    const filename = `${Date.now()}_${Math.round(Math.random() * 1e9)}${ext}`;
    const dest = path.join(BRAND_DIR, filename);
    await fs.promises.writeFile(dest, buffer);
    try { fs.unlinkSync(req.file.path); } catch {} // multer temp ဖိုင် ဖျက်
    url = `/uploads/brand/${filename}`;
    // logo ပုံဒေတာကို DB ထဲပါ base64 အဖြစ် သိမ်းသည်
    const b64 = buffer.toString('base64');
    const mime = { '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.svg': 'image/svg+xml' }[ext] || 'application/octet-stream';
    const old = (await q1(`SELECT value FROM settings WHERE key='logo'`))?.value; // DB မရေးမီ old တန်ဖိုး
    // DB ကို အရင် ရေးသည် — အောင်မှသာ old logo ဖိုင် ဖျက်မည် (DB fail ဖြစ်လျှင် logo မပျက်)
    await q1(`INSERT INTO settings (key, value) VALUES ('logo', $1) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`, [url]);
    await q1(`INSERT INTO settings (key, value) VALUES ('logo_data', $1) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`, [b64]);
    await q1(`INSERT INTO settings (key, value) VALUES ('logo_mime', $1) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`, [mime]);
    if (old && old !== url && old.startsWith('/uploads/brand/')) {
      try { fs.unlinkSync(path.join(BRAND_DIR, path.basename(old))); } catch {}
    }
    res.json({ logo: url });
  } catch (e) {
    // မအောင်လျှင် အသစ်ရေးထားသော ဖိုင်ကို ရှင်း (temp ဖိုင်နှင့် မရောထွေးစေရန်)
    if (url) { try { fs.unlinkSync(path.join(BRAND_DIR, path.basename(url))); } catch {} }
    else { try { fs.unlinkSync(req.file.path); } catch {} }
    return sendServerError(res, e, 'logo-save');
  }
});

export default router;
