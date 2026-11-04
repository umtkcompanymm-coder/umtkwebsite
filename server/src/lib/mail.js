import nodemailer from 'nodemailer';
import dns from 'dns/promises';
import { query } from '../db.js';
import { isTelegramEnabled, sendMessage } from './telegram.js';
// 🔐 M-5 — getSmtpConfig() မှ smtp_pass/mail_api_key စာဝှက်ပြန်ဖြည်ရန် (864d305 တွင် call ထည့်ခဲ့သော်လည်း import လွတ်နေ — OTP ပို့တိုင်း ReferenceError)
import { decryptSecretsInPlace } from './secretCrypto.js';

// Public GET တွင် မပြရမည့် လျှို့ဝှက်ဆက်တင်များ (website သို့ မပေါက်ကြားစေရန်)
export const SMTP_PRIVATE_KEYS = ['smtp_enabled', 'smtp_host', 'smtp_port', 'smtp_user', 'smtp_pass', 'smtp_from', 'notify_email', 'mail_api', 'mail_api_key', 'mail_from_email', 'mail_from_name'];

// HTTP Mail API ပို့ပေးနည်းများ — SMTP egress (port 587/465) ပိတ်ထားသော hosting တွင်
// HTTPS (port 443) ဖြင့် မေးမြန်းချက်အသစ် email ပို့နိုင်ရန် (Brevo / SendGrid / Resend)
const MAIL_API_NAMES = { brevo: 'Brevo', sendgrid: 'SendGrid', resend: 'Resend' };

export function mailApiConfig(s) {
  if (!s) return null;
  const provider = String(s.mail_api || '').trim().toLowerCase();
  const key = String(s.mail_api_key || '').trim().replace(/\s+/g, '');
  if (!provider || !key || !MAIL_API_NAMES[provider]) return null;
  const fromEmail = (s.mail_from_email || '').trim() || (s.smtp_user || '').trim();
  if (!fromEmail) return null;
  const fromName = (s.mail_from_name || '').trim() || (s.smtp_from || '').trim() || 'အိမ်ခြံမြေစနစ်';
  return { kind: 'api', provider, key, fromEmail, fromName };
}

// HTML ထဲ ထည့်မည့် စာသားများ escape — email ထဲ code/script ဝင်မပါစေရန်
export function escapeHtml(v) {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// settings မှ SMTP ဖွဲ့စည်းမှု ဖတ် — မဖွင့်ရသေး / စာလုံးမပြည့်လျှင် null
export function smtpConfig(s) {
  if (!s) return null;
  const on = String(s.smtp_enabled || '');
  if (on !== '1' && on !== 'true') return null;
  const user = (s.smtp_user || '').trim();
  // Gmail App Password က ၁၆ လုံး (space မပါ) — "abcd efgh ijkl mnop" ပုံစံ space ပါကူးထည့်မိတာ
  // အဖြစ်များသောကြောင့် space/whitespace အားလုံးကို ဖြုတ်ပေးသည်
  const pass = (s.smtp_pass || '').replace(/\s+/g, '');
  if (!user || !pass) return null;
  const port = parseInt(s.smtp_port || '587', 10);
  const fromRaw = (s.smtp_from || '').trim();
  // From ကို "နာမည် <email>" ပုံစံ အမြဲ မှန်အောင်ပြုလုပ်သည် — နာမည်တစ်ခုတည်း ထည့်ထားလျှင် smtp_user ကို လိပ်စာအဖြစ် ဖြည့်ပေး
  // (Gmail က From ထဲတွင် လိပ်စာ မပါလျှင် 553/501 ဖြင့် ငြင်းတတ်သည်)
  const from = fromRaw && fromRaw.includes('@')
    ? fromRaw
    : (fromRaw ? `"${fromRaw.replace(/"/g, '')}" <${user}>` : user);
  return {
    host: (s.smtp_host || 'smtp.gmail.com').trim(),
    port,
    secure: port === 465,
    auth: { user, pass },
    from,
  };
}

// DB မှ Mail config ဖတ် — Mail API (Brevo/SendGrid/Resend) ရှိလျှင် ၎င်း၊ မရှိလျှင် SMTP သုံးမည်
// (SMTP ပိတ်ထားသော hosting တွင် Mail API ကို ဦးစားပေးသည်)
export async function getSmtpConfig() {
  const rows = await query(`SELECT key, value FROM settings WHERE key LIKE 'smtp_%' OR key LIKE 'mail_%' OR key = 'notify_email'`);
  const s = {};
  for (const r of rows.rows) s[r.key] = r.value;
  // 🔐 M-5 — smtp_pass / mail_api_key စာဝှက်ထားလျှင် ပြန်ဖြည် (legacy plaintext မထိ)
  decryptSecretsInPlace(s);
  return mailApiConfig(s) || smtpConfig(s);
}

// attachment ဖိုင်အမည်မှ MIME type ခန့်မှန်း (SendGrid အတွက် type လိုအပ်နိုင်)
function mimeFromFilename(name = '') {
  const ext = String(name).split('.').pop().toLowerCase();
  const map = {
    pdf: 'application/pdf',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    xls: 'application/vnd.ms-excel',
    csv: 'text/csv',
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    svg: 'image/svg+xml',
  };
  return map[ext] || 'application/octet-stream';
}

// Mail API (HTTPS fetch) ဖြင့် ပို့သည် — provider: brevo / sendgrid / resend
async function sendViaApi(cfg, { to, subject, html, text = '', attachments = [] }) {
  let url, headers, payload;
  const plain = text || 'Please view this email in HTML format';
  // API providers အားလုံး attachment content ကို base64 လိုအပ်သည် (Buffer → base64)
  const atts = attachments.map((a) => ({
    filename: a.filename,
    contentType: a.contentType || mimeFromFilename(a.filename),
    content: Buffer.isBuffer(a.content) ? a.content.toString('base64') : String(a.content || ''),
  }));
  if (cfg.provider === 'brevo') {
    url = 'https://api.brevo.com/v3/smtp/email';
    headers = { 'api-key': cfg.key, 'Content-Type': 'application/json' };
    payload = {
      sender: { name: cfg.fromName, email: cfg.fromEmail },
      to: [{ email: to }],
      subject,
      htmlContent: html,
      textContent: plain,
      ...(atts.length ? { attachment: atts.map((a) => ({ name: a.filename, content: a.content })) } : {}),
    };
  } else if (cfg.provider === 'sendgrid') {
    url = 'https://api.sendgrid.com/v3/mail/send';
    headers = { Authorization: `Bearer ${cfg.key}`, 'Content-Type': 'application/json' };
    payload = {
      from: { email: cfg.fromEmail, name: cfg.fromName },
      personalizations: [{ to: [{ email: to }] }],
      subject,
      content: [
        { type: 'text/plain', value: plain },
        { type: 'text/html', value: html },
      ],
      ...(atts.length ? { attachments: atts.map((a) => ({ content: a.content, filename: a.filename, type: a.contentType })) } : {}),
    };
  } else if (cfg.provider === 'resend') {
    url = 'https://api.resend.com/emails';
    headers = { Authorization: `Bearer ${cfg.key}`, 'Content-Type': 'application/json' };
    payload = {
      from: `${cfg.fromName} <${cfg.fromEmail}>`,
      to: [to],
      subject,
      html,
      text: plain,
      ...(atts.length ? { attachments: atts.map((a) => ({ content: a.content, filename: a.filename })) } : {}),
    };
  } else {
    throw new Error(`မသိသော Mail API provider: ${cfg.provider}`);
  }
  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(25000),
  });
  if (!res.ok) {
    const bodyText = await res.text().catch(() => '');
    throw new Error(`${MAIL_API_NAMES[cfg.provider]} API ${res.status}: ${bodyText.slice(0, 300)}`);
  }
}

// အချိန်ကန့်သတ်များ — hosting ဆာဗာမှ SMTP ပိတ်ထားချိန်တွင် ၂ မိနစ်အထိ hang မဖြစ်ဘဲ
// မြန်မြန် fail ပြီး error ရှင်းရှင်းလင်းလင်း ပြရန်
const SMTP_TIMEOUTS = {
  connectionTimeout: 15000,
  greetingTimeout: 15000,
  socketTimeout: 25000,
};

async function trySend(cfg, opts, hostOverride) {
  const transporter = nodemailer.createTransport({
    host: hostOverride?.host || cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    auth: cfg.auth,
    // IPv4 ဖြင့် ပြန်စမ်းချိန်တွင် TLS servername ကို မူရင်း host အတိုင်း ထားရန် (certificate ကိုက်ရန်)
    tls: hostOverride ? { servername: cfg.host } : undefined,
    ...SMTP_TIMEOUTS,
  });
  return transporter.sendMail(opts);
}

// email ပို့ — မအောင်မြင်ပါက throw (caller မှ catch)
export async function sendMail(cfg, { to, subject, html, text = '', attachments }) {
  if (!cfg) throw new Error('အီးမေးလ်စနစ် မဖွင့်ရသေးပါ');
  if (!to) throw new Error('လက်ခံမည့် email (notify_email) မထည့်ရသေးပါ');
  const msg = {
    to,
    subject,
    html: html || text,
    text: text || 'Please view this email in HTML format',
    ...(attachments && attachments.length ? { attachments } : {}),
  };
  // Dev/test transport — SMTP မရှိသော local/dev environment အတွက် email အစား console သို့ ရေးသည်
  // ( MAIL_DEV_CONSOLE=1 — OTP code / link များ server log တွင် မြင်ရသည် )
  if (process.env.MAIL_DEV_CONSOLE === '1') {
    const plain = String(msg.html || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    console.log(`[mail:dev] → ${to} · ${subject}\n[mail:dev] ${plain.slice(0, 400)}`);
    return { dev: true, messageId: 'dev-console' };
  }
  // Mail API mode (Brevo/SendGrid/Resend) — SMTP ပိတ်ထားသော hosting အတွက် HTTPS ဖြင့် ပို့သည်
  if (cfg.kind === 'api') return sendViaApi(cfg, msg);
  // SMTP mode
  const opts = { from: cfg.from, ...msg };
  try {
    return await trySend(cfg, opts);
  } catch (firstErr) {
    // cloud server မှ IPv6 egress မရလျှင် connection hang/ကျတတ်သည် —
    // host ၏ IPv4 လိပ်စာဖြင့် တစ်ကြိမ် ပြန်ကြိုးစားသည်
    try {
      const addrs = await dns.resolve4(cfg.host);
      if (!addrs || !addrs.length) throw firstErr;
      return await trySend(cfg, opts, { host: addrs[0] });
    } catch (secondErr) {
      throw new Error(`${firstErr.message}${secondErr && secondErr.message !== firstErr.message ? ` (IPv4 retry: ${secondErr.message})` : ''}`);
    }
  }
}

// Customer မေးမြန်းချက်အသစ် → စီမံခန့်ခွဲသူထံ email — fire-and-forget
export async function sendInquiryEmail(inquiry, property) {
  const rows = await query(`SELECT key, value FROM settings WHERE key = 'notify_email' OR key = 'smtp_user' OR key = 'smtp_enabled' OR key = 'company_name'`);
  const s = {};
  for (const r of rows.rows) s[r.key] = r.value;
  const cfg = await getSmtpConfig();
  const to = (s.notify_email || '').trim() || cfg?.auth.user;
  if (!cfg) {
    // ဖွင့်ထားပေမဲ့ မပြည့်စုံလျှင် — silent မဖြစ်စေဘဲ log ထားသည်
    if (String(s.smtp_enabled || '') === '1' || String(s.smtp_enabled || '') === 'true') {
      console.warn('[mail] SMTP ဖွင့်ထားသော်လည်း smtp_user / smtp_pass မပြည့်စုံ — email မပို့ပါ (ဆက်တင်တွင် စစ်ပါ)');
    }
    return; // SMTP မဖွင့်ရသေးလျှင် ဘာမှမလုပ်
  }
  if (!to) return;

  const company = escapeHtml(s.company_name || 'အိမ်ခြံမြေစနစ်');
  const prop = property
    ? `<p><b>အိမ်ခြံမြေ:</b> ${escapeHtml(property.title || '')}${property.code ? ` (${escapeHtml(property.code)})` : ''}</p>`
    : '';
  const html = `
    <div style="font-family:Arial,Helvetica,sans-serif;max-width:560px;margin:auto;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden">
      <div style="background:#14532d;color:#fff;padding:14px 20px;font-size:16px"><b>${company} — မေးမြန်းချက်အသစ် 🔔</b></div>
      <div style="padding:20px;color:#0f172a">
        ${prop}
        <p><b>အမည်:</b> ${escapeHtml(inquiry.name)}</p>
        <p><b>ဖုန်း:</b> ${escapeHtml(inquiry.phone) || '—'}</p>
        ${inquiry.email ? `<p><b>Email:</b> ${escapeHtml(inquiry.email)}</p>` : ''}
        ${inquiry.message ? `<p><b>မက်ဆေ့ချ်:</b> ${escapeHtml(inquiry.message)}</p>` : ''}
        <p style="color:#64748b;font-size:13px;margin-top:16px">Admin စနစ်တွင် အသေးစိတ် ကြည့်ရန် — Administration → Website မေးမြန်းချက်များ</p>
      </div>
    </div>`;
  await sendMail(cfg, {
    to,
    subject: `🔔 ${company} — မေးမြန်းချက်အသစ် (${escapeHtml(inquiry.name)})`,
    html,
  });
}

// Telegram — မေးမြန်းချက်အသစ် ပိုင်ရှင် ဖုန်းထဲသို့ တိုက်ရိုက် အကြောင်းကြား (Bot ဖွင့်ထားလျှင်)
// notify_telegram_chat ဆက်တင် (Admin → ဆက်တင်) သို့မဟုတ် TELEGRAM_NOTIFY_CHAT env မှ ရယူသည်
export async function sendInquiryTelegram(inquiry, property) {
  if (!(await isTelegramEnabled())) return false;
  // 🔧 API Keys tab (Telegram card → "အကြောင်းကြားချက်" tick) — Admin က ပိတ်ထားလျှင် မပို့
  const tgRows = await query(`SELECT key, value FROM settings WHERE key = 'notify_telegram_enabled'`);
  if (tgRows.rows[0] && String(tgRows.rows[0].value ?? '1').trim() === '0') return false;
  const rows = await query(`SELECT key, value FROM settings WHERE key = 'notify_telegram_chat' OR key = 'company_name'`);
  const s = {};
  for (const r of rows.rows) s[r.key] = r.value;
  const chatId = (s.notify_telegram_chat || '').trim() || (process.env.TELEGRAM_NOTIFY_CHAT || '').trim();
  if (!chatId) return false;
  const company = escapeHtml(s.company_name || 'အိမ်ခြံမြေစနစ်');
  const lines = [
    `🔔 <b>${company} — မေးမြန်းချက်အသစ်</b>`,
    '',
    `👤 <b>${escapeHtml(inquiry.name)}</b>`,
    inquiry.phone ? `📞 ${escapeHtml(inquiry.phone)}` : '',
    inquiry.email ? `✉️ ${escapeHtml(inquiry.email)}` : '',
    inquiry.message ? `💬 ${escapeHtml(inquiry.message)}` : '',
  ].filter(Boolean);
  if (property) lines.push(`🏠 ${escapeHtml(property.title || '')}${property.code ? ` (${escapeHtml(property.code)})` : ''}`);
  return sendMessage(chatId, lines.join('\n'));
}

// 💬 Live Chat — ဖောက်သည်က ဝန်ထမ်းနှင့် စကားပြောခန်း စတင်/စာပို့သည့်အခါ ပိုင်ရှင် ဖုန်းထဲသို့
// အကြောင်းကြားသည် (sendInquiryTelegram နှင့် တူညီသော ဆက်တင် — notify_telegram_enabled / notify_telegram_chat)။
// ⚠️ fire-and-forget သာ — စာပို့မှု (DB write) ကို မထိခိုက်ရ။
export async function sendChatTelegram(thread, message) {
  if (!(await isTelegramEnabled())) return false;
  const tgRows = await query(`SELECT key, value FROM settings WHERE key = 'notify_telegram_enabled'`);
  if (tgRows.rows[0] && String(tgRows.rows[0].value ?? '1').trim() === '0') return false;
  const rows = await query(`SELECT key, value FROM settings WHERE key = 'notify_telegram_chat' OR key = 'company_name'`);
  const s = {};
  for (const r of rows.rows) s[r.key] = r.value;
  const chatId = (s.notify_telegram_chat || '').trim() || (process.env.TELEGRAM_NOTIFY_CHAT || '').trim();
  if (!chatId) return false;
  const company = escapeHtml(s.company_name || 'အိမ်ခြံမြေစနစ်');
  const lines = [
    `💬 <b>${company} — Live Chat အသစ်</b>`,
    '',
    `👤 <b>${escapeHtml(thread.visitor_name || 'ဖောက်သည်')}</b>`,
    thread.visitor_phone ? `📞 ${escapeHtml(thread.visitor_phone)}` : '',
    message && message.body ? `💬 ${escapeHtml(message.body)}` : '',
  ].filter(Boolean);
  return sendMessage(chatId, lines.join('\n'));
}
