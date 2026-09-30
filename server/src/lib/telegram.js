// ============================================================
//  Telegram Bot API — OTP code / မေးမြန်းချက် အကြောင်းကြားရန်
//  Token ရင်းမြစ် — Cloud Backup Telegram token (tg_token) သို့မဟုတ် TELEGRAM_BOT_TOKEN env
//  User တစ်ခုချင်းစီ၏ telegram_chat_id ကို users table တွင် သိမ်းထားသည်
// ============================================================

import crypto from 'crypto';
import { query, q1 } from '../db.js';
// 🔐 M-5 — DB settings ထဲ စာဝှက်ထားသော secrets ဖြည်ရန်
import { decryptSecretsInPlace, encryptSecret } from './secretCrypto.js';

let cachedToken = '';

// 🔐 Webhook secret token (C-2 fix) — Telegram က update ပို့တိုင်း 'X-Telegram-Bot-Api-Secret-Token'
// header တွင် ဤတန်ဖိုးကို ထည့်ပို့သည် — server က ကိုက်ညီမှသာ လက်ခံသည် (attacker မှ
// webhook endpoint သို့ အတုပို့၍ မရတော့)။
// ရင်းမြစ် (ဦးစားပေး): env TELEGRAM_WEBHOOK_SECRET → DB settings 'tg_webhook_secret'
// (မရှိလျှင် 32-byte random generate + DB တွင် သိမ်းသည် — restart ဖြစ်လျှင် တည်ငြိမ်)
let cachedSecret = null;

export async function getWebhookSecret() {
  if (cachedSecret !== null) return cachedSecret;
  const envSecret = String(process.env.TELEGRAM_WEBHOOK_SECRET || '').trim();
  if (envSecret) { cachedSecret = envSecret; return cachedSecret; }
  try {
    const row = await q1(`SELECT value FROM settings WHERE key = 'tg_webhook_secret'`);
    let s = String(decryptSecretsInPlace({ tg_webhook_secret: row?.value || '' }).tg_webhook_secret || '').trim();
    if (!s) {
      s = crypto.randomBytes(32).toString('hex');
      // 🔐 H-2 — DB ထဲ **စာဝှက်ပြီးသာ** သိမ်းသည် (ယခင်: raw ရိုးရိုး — key ချိတ်ထားလည်း
      // ဤတန်ဖိုးတစ်ခုတည်း plaintext ကျန်ခဲ့သည်)။ key မရှိလျှင် encryptSecret() က throw လုပ်သဖြင့်
      // အောက်က catch က in-memory secret (restart တွင် webhook ပြန်မှတ်ရမည်) အဖြစ် ကျဆင်းသည် —
      // plaintext ကို DB ထဲ လုံးဝ မရေးပါ (production တွင် boot fail-fast က ဤအခြေအနေသို့ မရောက်စေရ)။
      await query(
        `INSERT INTO settings (key, value) VALUES ('tg_webhook_secret', $1) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
        [encryptSecret(s)]
      );
    }
    cachedSecret = s;
  } catch {
    // DB မရသေးချိန် (boot အစောပိုင်း) — random fallback (restart ချိန်တွင် webhook ပြန်မှတ်ပုံတင်မည်)
    cachedSecret = crypto.randomBytes(32).toString('hex');
  }
  return cachedSecret;
}

// ဆက်တင် သိမ်းချိန် (settings route) မှ ခေါ်ရန် — token ပြောင်းလျှင် cache ရှင်း
export function resetTelegramTokenCache() {
  cachedToken = '';
}

// Cloud Backup ဆက်တင် (tg_token) ကို DB မှ ဖတ် — ထို့ကြောင့် Cloud Backup နှင့် OTP သည် တူညီသော bot ကို သုံးသည်။ env (TELEGRAM_BOT_TOKEN) ကို fallback အဖြစ်သာ သုံးသည်
async function getBotToken() {
  if (cachedToken) return cachedToken;
  try {
    const { rows } = await query(`SELECT value FROM settings WHERE key = 'tg_token'`);
    if (rows[0]?.value) cachedToken = String(decryptSecretsInPlace({ tg_token: rows[0].value }).tg_token).trim();
  } catch { /* DB မရသေး — env သုံး */ }
  return cachedToken || process.env.TELEGRAM_BOT_TOKEN || '';
}

/**
 * Telegram Bot ဖွင့်ထားလား စစ်ဆေးချက်
 * @returns {Promise<boolean>}
 */
export async function isTelegramEnabled() {
  return Boolean(await getBotToken());
}

/**
 * OTP ပို့ရန် Telegram လမ်းကြောင်း ဖွင့်/ပိတ် — API Keys tab (Telegram card → "OTP (Telegram)" tick) မှ
 * otp_method_enabled ဆက်တင် ('0' = ပိတ်)။ မရှိလျှင် (test/env-only setups) ဖွင့်ထားသည် ဟု ယူသည် —
 * သိမ်းထားသော token ရှိရုံသည် OTP လမ်းကြောင်းကို မဆုံးဖြတ်ရ — Admin က tick ဖြုတ်ထားလျှင် code မပို့ရ။
 * @returns {Promise<boolean>}
 */
export async function isTelegramOtpEnabled() {
  if (!(await isTelegramEnabled())) return false;
  try {
    const { rows } = await query(`SELECT value FROM settings WHERE key = 'otp_method_enabled'`);
    if (rows[0] && String(rows[0].value ?? '1').trim() === '0') return false;
  } catch { /* DB မရသေးချိန် — token ရှိလျှင် ဖွင့်ထားသည် ဟု ယူ */ }
  return true;
}

/**
 * Telegram Bot webhook မှတ်ပုံတင်ခြင်း — user က /start link နှိပ်လျှင် server သို့
 * message ပြန်ရောက်ရန် bot ကို webhook URL နှင့် ချိတ်သည် (setWebhook)
 * ဤမရှိလျှင် Telegram က update များကို server သို့ မပို့ဘဲ link ချိတ်လို့ မရပါ။
 * @param {string} baseUrl — public site URL (ဥပမာ https://umtkrealestate.com)
 * @returns {Promise<{ok: boolean, url?: string, error?: string}>}
 */
export async function setTelegramWebhook(baseUrl, tokenOverride = '') {
  const token = String(tokenOverride || '').trim() || await getBotToken();
  if (!token || !baseUrl) return { ok: false, error: !token ? 'Telegram bot token မရှိပါ' : 'Webhook base URL မရှိပါ' };
  try {
    const url = `${String(baseUrl).replace(/\/$/, '')}/api/auth/telegram/webhook`;
    // 🔐 C-2 fix — secret_token ပါ မှတ်ပုံတင်သည် — Telegram က update တိုင်း
    // X-Telegram-Bot-Api-Secret-Token header ဖြင့် ပြန်ပို့သည် (server က verify လုပ်သည်)
    const secret = await getWebhookSecret();
    const body = { url };
    if (secret) body.secret_token = secret;
    const res = await fetch(`https://api.telegram.org/bot${token}/setWebhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    if (!data.ok) {
      console.error('[telegram] setWebhook failed:', data.description);
      return { ok: false, error: data.description || 'Telegram webhook မှတ်ပုံတင်၍ မရပါ' };
    }
    console.log(`[telegram] webhook registered → ${url} (secret ${secret ? 'set' : 'MISSING'})`);
    return { ok: true, url };
  } catch (e) {
    console.error('[telegram] setWebhook error:', e.message);
    return { ok: false, error: e.message || 'Telegram webhook မှတ်ပုံတင်၍ မရပါ' };
  }
}

/**
 * Telegram ဆက်တင် စမ်းသပ်ခြင်း — မသိမ်းရသေးသော token/chat id ဖြင့်လည်း စမ်းနိုင်သည်
 * (Admin ဆက်တင်မှ "🔌 စမ်းသပ်မည်" ခလုတ်အတွက် — token မှန်/မမှန် + chat သို့ စာ ရောက်/မရောက်)
 * @param {string} tokenOverride — ဖောင်ထဲက token (ဗလာလျှင် DB/env သုံး)
 * @param {string|number} chatId — စာ စမ်းပို့မည့် chat (ဗလာလျှင် token သာ စစ်)
 * @returns {Promise<{ok: boolean, error?: string, message?: string, bot?: string, sent?: boolean}>}
 */
export async function testTelegramConnection(tokenOverride = '', chatId = '') {
  const token = String(tokenOverride || '').trim() || await getBotToken();
  if (!token) return { ok: false, error: 'Bot token မရှိပါ — @BotFather မှ token ရယူပြီး ထည့်ပါ' };
  const apiBase = `https://api.telegram.org/bot${token}`;
  try {
    // ၁။ token မှန်/မမှန် + bot အမည်
    const meRes = await fetch(`${apiBase}/getMe`, { signal: AbortSignal.timeout(15000) });
    const me = await meRes.json().catch(() => ({}));
    if (!me.ok) {
      return { ok: false, error: `Token မမှန်ပါ: ${me.description || 'getMe မဖြေပါ'} (BotFather မှ token အပြည့်အစုံ ကူးထည့်ပါ)` };
    }
    const bot = me.result?.username ? `@${me.result.username}` : '';
    if (!String(chatId || '').trim()) {
      return { ok: true, bot, sent: false, message: `✅ Token မှန်ပါသည် (${bot || 'bot'}) — ဒါပေမဲ့ Chat ID မထည့်ရသေးသဖြင့် စာ မပို့နိုင်ပါ (ချိတ်ဆက်မှု အောင်မြင်ကြောင်း အတည်ပြုလိုလျှင် Chat ID ပါ ထည့်ပါ)` };
    }
    // ၂။ chat သို့ စမ်းသပ် message ပို့ (chat id မှန်/မမှန် + bot ကို chat ထဲ ထည့်ထားခြင်း ရှိ/မရှိ)
    const sendRes = await fetch(`${apiBase}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: String(chatId).trim(), text: '✅ အိမ်ခြံမြေစနစ် — Telegram ချိတ်ဆက်မှု စမ်းသပ်ချက် အောင်မြင်ပါပြီ', parse_mode: 'HTML' }),
    });
    const sent = await sendRes.json().catch(() => ({}));
    if (!sent.ok) {
      return { ok: false, error: `Chat ID ${chatId} သို့ ပို့၍ မရပါ: ${sent.description || 'sendMessage မဖြေပါ'} (bot ကို chat/channel ထဲ ထည့်ပြီး /start နှိပ်ထားပါ)` };
    }
    return { ok: true, bot, sent: true, message: `✅ Telegram အောင်မြင်ပါပြီ — ${bot} မှ ${chatId} သို့ စမ်းသပ် message ပို့ပြီးပါပြီ (Telegram ဖွင့်ကြည့်ပါ)` };
  } catch (e) {
    return { ok: false, error: `Telegram သို့ ချိတ်ဆက်၍ မရပါ: ${e.message}` };
  }
}

/**
 * Telegram Bot ဖြင့် message ပို့သည်
 * @param {number|string} chatId — Telegram chat ID
 * @param {string} text — message text
 * @returns {Promise<boolean>}
 */
export async function sendMessage(chatId, text) {
  const token = await getBotToken();
  const apiBase = token ? `https://api.telegram.org/bot${token}` : '';
  if (!apiBase || !chatId) return false;
  try {
    const res = await fetch(`${apiBase}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        parse_mode: 'HTML',
      }),
    });
    const data = await res.json();
    if (!data.ok) {
      console.error('[telegram] sendMessage failed:', data.description);
      return false;
    }
    return true;
  } catch (e) {
    console.error('[telegram] sendMessage error:', e.message);
    return false;
  }
}

/**
 * Telegram Bot ဖြင့် OTP code ပို့သည်
 * @param {number|string} chatId — Telegram chat ID
 * @param {string} code — 6-digit OTP code
 * @param {string} companyName — ကုမ္ပဏီအမည်
 * @returns {Promise<boolean>}
 */
export async function sendOtp(chatId, code, companyName = '') {
  const name = companyName || 'System';
  const text = [
    `🔐 <b>Login OTP</b>`,
    ``,
    `မင်္ဂလာပါ!`,
    `သင့် login code မှာ:`,
    ``,
    `<code>${code}</code>`,
    ``,
    `⏰ Code သည် ၅ မိနစ်အတွင်း သက်တမ်းကုန်မည်။`,
    `🔒 သင်မဝင်ခဲ့ပါက ဤ message ကို လျစ်လျူရှုနိုင်ပါသည်။`,
    ``,
    `<i>${name}</i>`,
  ].join('\n');
  return sendMessage(chatId, text);
}
