// ============================================================
//  Follow-up အလိုအလျောက် သတိပေးချက် — ရက်ကျော်နေသော follow-up များကို
//  တာဝန်ယူထားသော user ထံ Telegram/email ဖြင့် အလိုအလျောက် ပို့သည်
// ============================================================
import { query, q1 } from '../db.js';
import { getSmtpConfig, sendMail, escapeHtml } from './mail.js';
import { isTelegramEnabled, sendMessage } from './telegram.js';

const SITE_URL = () => (process.env.SITE_URL || 'http://localhost:3001').replace(/\/$/, '');

// ရက်ကျော်နေသော pending follow-ups များကို ရှာ → တာဝန်ယူထားသူ (သို့မဟုတ် admin) ထံ ပို့
// နာရီတိုင်း run — တူညီသော follow-up ကို တစ်နေ့ တစ်ကြိမ်သာ သတိပေးရန် last_reminded_at သုံး
export async function runFollowUpReminders() {
  try {
    const rows = await query(
      `SELECT f.id, f.title, f.due_date, f.client_id, c.name AS client_name, c.phone AS client_phone,
              f.assigned_to, u.full_name, u.username, u.email, u.telegram_chat_id
       FROM follow_ups f
       JOIN clients c ON c.id = f.client_id
       LEFT JOIN users u ON u.id = f.assigned_to
       WHERE f.status = 'pending' AND f.due_date IS NOT NULL
         AND f.due_date < (now() AT TIME ZONE 'Asia/Yangon')::date
         AND (f.last_reminded_at IS NULL OR f.last_reminded_at::date < (now() AT TIME ZONE 'Asia/Yangon')::date)
       LIMIT 50`
    );
    if (!rows.rows.length) return { sent: 0 };

    let sent = 0;
    for (const f of rows.rows) {
      const userId = f.assigned_to || (await findAdminId());
      const user = userId ? await q1(`SELECT id, full_name, username, email, telegram_chat_id FROM users WHERE id = $1 AND active = true`, [userId]) : null;
      if (!user) {
        await q1(`UPDATE follow_ups SET last_reminded_at = now() WHERE id = $1`, [f.id]);
        continue;
      }
      const text = [
        `⏰ <b>Follow-up ရက်ကျော်နေပါသည်</b>`,
        ``,
        `👤 Client: ${escapeHtml(f.client_name || '—')}${f.client_phone ? ` (${escapeHtml(f.client_phone)})` : ''}`,
        `📋 ${escapeHtml(f.title || 'Follow-up')}`,
        `📅 ရက်ကျော်: ${f.due_date}`,
        ``,
        `<a href="${SITE_URL()}/app/clients">CRM သို့ သွားရန် →</a>`,
      ].join('\n');

      let ok = false;
      // 1) Telegram — user တွင် chat ID ရှိလျှင်
      if (user.telegram_chat_id && (await isTelegramEnabled())) {
        ok = await sendMessage(user.telegram_chat_id, text);
      }
      // 2) Email — SMTP ဖွင့်ထားပြီး user တွင် email ရှိလျှင်
      if (!ok && user.email) {
        try {
          const cfg = await getSmtpConfig();
          if (cfg) {
            await sendMail(cfg, {
              to: user.email,
              subject: `⏰ Follow-up ရက်ကျော်နေပါသည် — ${escapeHtml(f.client_name || '')}`,
              html: `<div style="font-family:Arial,Helvetica,sans-serif;max-width:520px;margin:auto;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden">
                <div style="background:#b45309;color:#fff;padding:14px 20px"><b>⏰ Follow-up ရက်ကျော်နေပါသည်</b></div>
                <div style="padding:20px;color:#0f172a">
                  <p><b>Client:</b> ${escapeHtml(f.client_name || '—')}${f.client_phone ? ` (${escapeHtml(f.client_phone)})` : ''}</p>
                  <p><b>အကြောင်းအရာ:</b> ${escapeHtml(f.title || '—')}</p>
                  <p><b>ရက်ကျော်:</b> ${f.due_date}</p>
                  <p><a href="${SITE_URL()}/app/clients" style="background:#b45309;color:#fff;padding:8px 16px;border-radius:8px;text-decoration:none">CRM သို့ သွားရန် →</a></p>
                </div>
              </div>`,
            });
            ok = true;
          }
        } catch (e) {
          console.error('[followUp] email failed:', e.message);
        }
      }
      // 3) မည်သူမျှ မရှိလျှင် — admin အကောင့်များထံ (chat ID ရှိသူ)
      if (!ok) {
        const admins = (await query(`SELECT id, telegram_chat_id, email FROM users WHERE role IN ('admin','superadmin') AND active = true`)).rows;
        for (const ad of admins) {
          if (ad.telegram_chat_id && (await isTelegramEnabled())) { ok = await sendMessage(ad.telegram_chat_id, text); if (ok) break; }
        }
      }
      // ⚠️ ပို့ **အောင်မြင်မှ** last_reminded_at တင်သည် — မအောင်လျှင် မ တင်ရ။
      // ယခင် ကုဒ်က ok မ ခွဲဘဲ အစဉ်လိုက် တင်ခဲ့သဖြင့် email/Telegram ကျချိန်တွင်
      // ထို follow-up က “သတိပေးပြီး” ဖြစ်သွားပြီး နောက်နေ့မှသာ ထပ်ကြိုးစားနိုင်သည်
      // (တစ်နေ့တာ သတိပေးချက် တိတ်တဆိတ် လွတ်ကျ)။ ယခု — မ အောင်လျှင် နာရီတိုင်း
      // retry ဖြစ်မည် (channel မ ပြောင်းမချင်း ထပ်ဆင့် ကြိုးစားခြင်းသာ — data မ ပျက်)။
      if (ok) {
        await q1(`UPDATE follow_ups SET last_reminded_at = now() WHERE id = $1`, [f.id]);
        sent++;
      }
    }
    return { sent };
  } catch (e) {
    console.error('[followUp]', e.message);
    return { sent: 0, error: e.message };
  }
}

async function findAdminId() {
  const r = await q1(`SELECT id FROM users WHERE role IN ('admin','superadmin') AND active = true ORDER BY id ASC LIMIT 1`);
  return r?.id ?? null;
}
