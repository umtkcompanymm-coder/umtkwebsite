import crypto from 'node:crypto';
import { AgentMailClient } from 'agentmail';

// ============================================================
//  📧 AgentMail — agent ကိုယ်ပိုင် email inbox (AgentMail SDK)
//
//  · AGENTMAIL_API_KEY ကို env မှ ဖတ်သည် — မရှိလျှင် client null (server boot မကျ)
//  · inbox ကို clientId ဖြင့် တစ်ကြိမ်သာ ဖန်တီး — retry/redeploy တွင် မိတ္တူ မဖြစ်
//  · ဝင်လာသည့် reply ကို Svix signature (AGENTMAIL_WEBHOOK_SECRET) ဖြင့် စစ်ပြီးမှ လုပ်ဆောင်
//  · လုပ်ဆောင်ချက် — admin ထံ notify mail ပို့သည် (settings notify_email)
//
//  runbook — docs.agentmail.to/quickstart · server/ `npm run agentmail:smoke`
// ============================================================

// clientId — AgentMail ဘက်တွင် idempotent key အဖြစ် သိမ်းသည် (တူညီသော key ⇒ inbox တစ်ခုတည်း)
const INBOX_CLIENT_ID = 'umtk-agent-inbox-v1';
// ဝင်လာသည့် event များ — AgentMail delivery သည် at-least-once ဖြစ်သဖြင့် event_id ဖြင့် စစ်သည်
const SEEN_EVENTS_MAX = 500;

let client = null;
let clientKey = '';
let inbox = null;
const seenEvents = new Set();

export function agentMailApiKey() {
  return String(process.env.AGENTMAIL_API_KEY || '').trim();
}

export function agentMailEnabled() {
  return Boolean(agentMailApiKey());
}

// key ပြောင်းလျှင် client/inbox cache ကို ပြန်ဖန်တီးသည် (env reload · key rotation)
export function getAgentMailClient() {
  const key = agentMailApiKey();
  if (!key) return null;
  if (!client || clientKey !== key) {
    client = new AgentMailClient({ apiKey: key });
    clientKey = key;
    inbox = null;
  }
  return client;
}

// agent ၏ inbox — ပထမဆုံး ခေါ်ချိန်တွင် ဖန်တီး၊ ထို့နောက် memory မှ ပြန်သုံး
export async function getAgentInbox() {
  const c = getAgentMailClient();
  if (!c) throw new Error('AGENTMAIL_API_KEY မရှိပါ — server/.env တွင် ထည့်ပါ');
  if (!inbox) inbox = await c.inboxes.create({ clientId: INBOX_CLIENT_ID });
  return inbox;
}

// inbox မှ email အသစ် ပို့သည် — { messageId, threadId }
export async function sendAgentMail({ to, subject, text = '', html = '' } = {}) {
  if (!to || (Array.isArray(to) && !to.length)) throw new Error('လက်ခံမည့် email (to) မရှိပါ');
  const c = getAgentMailClient();
  const box = await getAgentInbox();
  const sent = await c.inboxes.messages.send(box.inboxId, {
    to,
    subject: String(subject || ''),
    text: String(text || ''),
    ...(html ? { html } : {}),
  });
  return { inbox: box, ...sent };
}

// ဝင်လာသည့် message ကို thread ထဲ ပြန်ဖြေသည် — same thread (subject/thread အလိုအလျောက်)
export async function replyToAgentMessage({ inboxId, messageId, text = '', html = '' } = {}) {
  if (!inboxId || !messageId) throw new Error('inboxId / messageId မရှိပါ');
  const c = getAgentMailClient();
  if (!c) throw new Error('AGENTMAIL_API_KEY မရှိပါ — server/.env တွင် ထည့်ပါ');
  return c.inboxes.messages.reply(inboxId, messageId, {
    text: String(text || ''),
    ...(html ? { html } : {}),
  });
}

// ============================================================
//  🔐 Webhook signature (Svix format) — svix-id · svix-timestamp · svix-signature
//     signed content = `${id}.${timestamp}.` + raw body · HMAC-SHA256(base64(secret after whsec_))
//     ⚠️ express.json ဖြင့် parse ပြီးသော object ဖြင့် မစစ်ရ — raw body လိုသည် (index.js raw parser)
// ============================================================
function hmacSignature(secret, id, timestamp, rawBody) {
  const key = Buffer.from(String(secret || '').replace(/^whsec_/, ''), 'base64');
  const body = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(String(rawBody ?? ''), 'utf8');
  return crypto
    .createHmac('sha256', key)
    .update(Buffer.from(`${id}.${timestamp}.`, 'utf8'))
    .update(body)
    .digest();
}

// self-test (`npm run agentmail:smoke -- --verify-webhook`) အတွက် signature ကို တွက်ပေးသည်
export function signAgentMailWebhook(rawBody, { id = 'msg_selftest', timestamp = Math.floor(Date.now() / 1000), secret } = {}) {
  const sig = hmacSignature(secret ?? process.env.AGENTMAIL_WEBHOOK_SECRET, id, timestamp, rawBody);
  return `v1,${sig.toString('base64')}`;
}

// header များမှ လာသော signature ကို secret နှင့် တိုက်စစ်သည် — မှန်လျှင် true
export function verifyAgentMailWebhook(rawBody, headers = {}) {
  const secret = String(process.env.AGENTMAIL_WEBHOOK_SECRET || '').trim();
  const id = headers['svix-id'];
  const timestamp = headers['svix-timestamp'];
  const signature = headers['svix-signature'];
  if (!secret || !id || !timestamp || !signature) return false;
  const expected = hmacSignature(secret, id, timestamp, rawBody);
  if (!expected.length) return false;
  // svix-signature = "v1,<base64> v1,<base64>" (space-separated — key rotation အတွက် တစ်ခုထက်ပို)
  return String(signature).split(' ').some((entry) => {
    const [version, value] = entry.split(',');
    if (version !== 'v1' || !value) return false;
    const received = Buffer.from(value, 'base64');
    return received.length === expected.length && crypto.timingSafeEqual(received, expected);
  });
}

// ============================================================
//  📥 ဝင်လာသည့် reply များကို လုပ်ဆောင်ခြင်း
// ============================================================

function messageText(message) {
  return String(message?.extractedText || message?.text || message?.preview || '').trim();
}

// reply တစ်ခုကို admin ထံ notify mail ပို့သည် — mail config မရှိလျှင် ဘာမှ မလုပ် (false)
// db.js/mail.js ကို dynamic import — smoke script သည် DB မလိုဘဲ agentMail.js ကို သုံးနိုင်ရန်
async function notifyAdminOfReply(message) {
  const [{ query }, { getSmtpConfig, sendMail, escapeHtml }] = await Promise.all([
    import('../db.js'),
    import('./mail.js'),
  ]);
  const rows = await query("SELECT key, value FROM settings WHERE key IN ('notify_email', 'company_name')");
  const s = {};
  for (const r of rows.rows) s[r.key] = r.value;
  const to = String(s.notify_email || '').trim();
  const cfg = await getSmtpConfig();
  if (!cfg || !to) return false;

  const company = escapeHtml(s.company_name || 'UMTK');
  const from = String(message?.from || '').trim() || '—';
  const subject = String(message?.subject || '').trim().replace(/[\r\n]+/g, ' ') || '(no subject)';
  const body = escapeHtml(messageText(message).slice(0, 2000)) || '—';
  await sendMail(cfg, {
    to,
    subject: `📧 ${company} — AgentMail reply (${subject})`,
    html: `
      <div style="font-family:Arial,Helvetica,sans-serif;max-width:560px;margin:auto;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden">
        <div style="background:#14532d;color:#fff;padding:14px 20px;font-size:16px"><b>${company} — AgentMail reply</b></div>
        <div style="padding:20px;color:#0f172a">
          <p><b>From:</b> ${escapeHtml(from)}</p>
          <p><b>Subject:</b> ${escapeHtml(subject)}</p>
          <p style="white-space:pre-wrap">${body}</p>
          <p style="color:#64748b;font-size:13px;margin-top:16px">Inbox: ${escapeHtml(String(message?.inboxId || ''))}</p>
        </div>
      </div>`,
  });
  return true;
}

// webhook payload တစ်ခုကို လုပ်ဆောင်သည် — duplicate (retry) ကို event_id ဖြင့် ကျော်သည်
export async function handleAgentMailEvent(payload = {}) {
  const type = String(payload.event_type || '').trim();
  const message = payload.message;
  const eventId = String(payload.event_id || '').trim()
    || `${type}:${message?.messageId || ''}`;
  if (!eventId) return { ok: true, handled: false, reason: 'no event id' };

  if (seenEvents.has(eventId)) return { ok: true, handled: false, reason: 'duplicate' };
  seenEvents.add(eventId);
  if (seenEvents.size > SEEN_EVENTS_MAX) {
    // အဟောင်းဆုံး တစ်ခုကို ဖျက်သည် (Set = insertion order)
    seenEvents.delete(seenEvents.values().next().value);
  }

  // ဝင်လာသည့် email သာ — sent/delivered/bounced စသည်ကို log သာ
  if (type !== 'message.received' || !message) {
    console.log(`[agentmail] ${type || 'unknown'} event — no action`);
    return { ok: true, handled: false, reason: type || 'unknown' };
  }

  const labels = Array.isArray(message.labels) ? message.labels : [];
  if (labels.length && !labels.includes('received')) {
    return { ok: true, handled: false, reason: 'not a received message' };
  }

  const from = String(message.from || '').toLowerCase();
  const self = String(message.inboxId || '').toLowerCase();
  // ကိုယ့် inbox မှ ပို့သည့် မိတ္တူ (from == self) — loop မဖြစ်ရန် မလုပ်ဆောင်
  if (self && from.includes(self)) return { ok: true, handled: false, reason: 'own message' };

  console.log(`[agentmail] reply received · ${message.subject || '(no subject)'} · from ${message.from || '—'}`);
  let notified = false;
  try {
    notified = await notifyAdminOfReply(message);
  } catch (e) {
    console.warn('[agentmail] admin notify failed:', e.message);
  }
  return { ok: true, handled: true, notified, inboxId: message.inboxId, messageId: message.messageId };
}