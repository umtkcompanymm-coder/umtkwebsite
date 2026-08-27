// ============================================================
//  Telegram Bot API — OTP code / မေးမြန်းချက် အကြောင်းကြားရန်
//  Token ရင်းမြစ် — Cloud Backup Telegram token (tg_token) သို့မဟုတ် TELEGRAM_BOT_TOKEN env
//  User တစ်ခုချင်းစီ၏ telegram_chat_id ကို users table တွင် သိမ်းထားသည်
// ============================================================

import { query } from '../db.js';

let cachedToken = '';

// ဆက်တင် သိမ်းချိန် (settings route) မှ ခေါ်ရန် — token ပြောင်းလျှင် cache ရှင်း
export function resetTelegramTokenCache() {
  cachedToken = '';
}

// Cloud Backup ဆက်တင် (tg_token) ကို DB မှ ဖတ် — ထို့ကြောင့် Cloud Backup နှင့် OTP သည် တူညီသော bot ကို သုံးသည်။ env (TELEGRAM_BOT_TOKEN) ကို fallback အဖြစ်သာ သုံးသည်
async function getBotToken() {
  if (cachedToken) return cachedToken;
  try {
    const { rows } = await query(`SELECT value FROM settings WHERE key = 'tg_token'`);
    if (rows[0]?.value) cachedToken = String(rows[0].value).trim();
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
    const res = await fetch(`https://api.telegram.org/bot${token}/setWebhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url }),
    });
    const data = await res.json();
    if (!data.ok) {
      console.error('[telegram] setWebhook failed:', data.description);
      return { ok: false, error: data.description || 'Telegram webhook မှတ်ပုံတင်၍ မရပါ' };
    }
    console.log(`[telegram] webhook registered → ${url}`);
    return { ok: true, url };
  } catch (e) {
    console.error('[telegram] setWebhook error:', e.message);
    return { ok: false, error: e.message || 'Telegram webhook မှတ်ပုံတင်၍ မရပါ' };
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
