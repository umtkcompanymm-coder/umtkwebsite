// ============================================================
//  Plan ကုန်ခါနီး အကြောင်းကြားချက် — Portal အကောင့်၏ plan_until မကုန်မီ
//  30 / 7 / 1 ရက် ကျန်ချိန်တွင် agent (နှင့် admin) ထံ email အလိုအလျောက် ပို့သည်
// ============================================================
import { query, q1 } from '../db.js';
import { getSmtpConfig, sendMail, escapeHtml } from './mail.js';

const SITE_URL = () => (process.env.SITE_URL || 'http://localhost:3001').replace(/\/$/, '');

// သတိပေးမည့် ရက်ပိုင်း — plan_until မကုန်မီ ဤမျှ ရက် ကျန်လျှင် ပို့သည်
const THRESHOLDS = [30, 7, 1];

// သတိပေးရန် ကျန်နေသော အကောင့်များ — ယနေ့အထိ ရက်ခြားနား = 30 / 7 / 1 နှင့် ကိုက်သူများ
// (plan_until ကုန်သွားပြီးသူ / ရက် ၃၀ ကျော်ကျန်သူတွေ မပါ — နောက်တစ်နေ့ run တိုင်း ချိန်ညှိပေးသည်)
export async function planExpiryDue() {
  const rows = await query(
    `SELECT u.id, u.full_name, u.username, u.email, u.plan_until,
            COALESCE(p.label, u.plan_tier) AS plan_label,
            (u.plan_until AT TIME ZONE 'Asia/Yangon')::date - (now() AT TIME ZONE 'Asia/Yangon')::date AS days_left
     FROM users u
     LEFT JOIN plans p ON p.id = u.plan_id
     WHERE u.role = 'agent' AND u.active = true
       AND u.plan_until IS NOT NULL AND u.plan_until > now()
       AND (u.plan_until AT TIME ZONE 'Asia/Yangon')::date - (now() AT TIME ZONE 'Asia/Yangon')::date IN (30, 7, 1)
     ORDER BY u.plan_until ASC
     LIMIT 50`
  );
  return rows.rows;
}

// Agent ထံ email — ကိုယ့် plan သက်တမ်း ကုန်ခါနီးကြောင်း
async function sendAgentEmail(u) {
  const daysLeft = Number(u.days_left);
  const dateStr = u.plan_until instanceof Date ? u.plan_until.toISOString().slice(0, 10) : String(u.plan_until || '').slice(0, 10);
  // MAIL_DEV_CONSOLE=1 — SMTP မရှိသော dev/test အတွက် console transport (auth.js နှင့် အတူတူ)
  const devMail = process.env.MAIL_DEV_CONSOLE === '1';
  const cfg = devMail ? { kind: 'dev' } : await getSmtpConfig();
  if (!cfg) throw new Error('အီးမေးလ်စနစ် မဖွင့်ရသေးပါ');
  await sendMail(cfg, {
    to: u.email,
    subject: `⏳ Plan သက်တမ်း ကုန်ခါနီး — ${daysLeft} ရက်အတွင်း (${escapeHtml(u.plan_label || '')})`,
    html: `<div style="font-family:Arial,Helvetica,sans-serif;max-width:520px;margin:auto;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden">
      <div style="background:#b45309;color:#fff;padding:14px 20px"><b>⏳ သင့် Plan သက်တမ်း ကုန်ခါနီးပါပြီ</b></div>
      <div style="padding:20px;color:#0f172a">
        <p>မင်္ဂလာပါ ${escapeHtml(u.full_name || u.username)}၊</p>
        <p>သင့် Portal အကောင့်၏ <b>${escapeHtml(u.plan_label || '')}</b> plan သည် <b>${daysLeft} ရက်</b>အတွင်း (${dateStr}) ကုန်ဆုံးတော့မည် ဖြစ်ပါသည်။</p>
        <p>Plan သက်တမ်း ကုန်သွားပါက သင့်စာရင်းများအတွက် ကန့်သတ်ချက်များ သက်ရောက်နိုင်ပါသည် — သက်တမ်းတိုးရန် Company ကို ဆက်သွယ်ပါ။</p>
        <p><a href="${SITE_URL()}/portal/settings" style="background:#b45309;color:#fff;padding:8px 16px;border-radius:8px;text-decoration:none">Portal သို့ သွားရန် →</a></p>
      </div>
    </div>`,
  });
}

// Admin ထံ email — မည်သည့်အကောင့် plan ကုန်ခါနီးကြောင်း
async function sendAdminEmail(a, u) {
  const daysLeft = Number(u.days_left);
  const dateStr = u.plan_until instanceof Date ? u.plan_until.toISOString().slice(0, 10) : String(u.plan_until || '').slice(0, 10);
  const devMail = process.env.MAIL_DEV_CONSOLE === '1';
  const cfg = devMail ? { kind: 'dev' } : await getSmtpConfig();
  if (!cfg) throw new Error('အီးမေးလ်စနစ် မဖွင့်ရသေးပါ');
  await sendMail(cfg, {
    to: a.email,
    subject: `⏳ Portal အကောင့် Plan ကုန်ခါနီး — ${escapeHtml(u.full_name || u.username)} (${daysLeft} ရက်)`,
    html: `<div style="font-family:Arial,Helvetica,sans-serif;max-width:520px;margin:auto;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden">
      <div style="background:#b45309;color:#fff;padding:14px 20px"><b>⏳ Portal အကောင့် Plan ကုန်ခါနီး</b></div>
      <div style="padding:20px;color:#0f172a">
        <p><b>အကောင့်:</b> ${escapeHtml(u.full_name || u.username)} (${escapeHtml(u.username)})</p>
        <p><b>Plan:</b> ${escapeHtml(u.plan_label || '')}</p>
        <p><b>ကုန်ဆုံးမည့်ရက်:</b> ${dateStr} — <b>${daysLeft} ရက်</b> ကျန်ပါသည်</p>
        <p><a href="${SITE_URL()}/app/portal-accounts" style="background:#b45309;color:#fff;padding:8px 16px;border-radius:8px;text-decoration:none">Portal အကောင့်များ →</a></p>
      </div>
    </div>`,
  });
}

// နာရီတိုင်း run — (user_id, days) ပို့ပြီးသားကို plan_expiry_notifications မှာ မှတ်တမ်းထား၍ မထပ်ပို့
// ပြန်တန်ဖိုး: { sent, notified: [{ username, days_left, plan_until, plan_label, recipients: [...] }] }
export async function runPlanExpiryReminders() {
  try {
    const due = await planExpiryDue();
    if (!due.length) return { sent: 0, notified: [] };

    const admins = (
      await query(`SELECT full_name, email FROM users WHERE role IN ('admin','superadmin') AND active = true AND email IS NOT NULL AND email <> ''`)
    ).rows;

    const notified = [];
    let sent = 0;
    for (const u of due) {
      // duplicate ကာကွယ် — (user_id, days) တွဲ ပို့ပြီးသားဆိုလျှင် ကျော်
      const ex = await q1('SELECT id FROM plan_expiry_notifications WHERE user_id = $1 AND days = $2', [u.id, Number(u.days_left)]);
      if (ex) continue;

      const recipients = [];
      if (u.email) recipients.push({ kind: 'agent', email: u.email });
      for (const a of admins) {
        if (a.email && a.email.toLowerCase() !== String(u.email || '').toLowerCase()) {
          recipients.push({ kind: 'admin', email: a.email, name: a.full_name });
        }
      }
      if (!recipients.length) continue; // ပို့မည့်သူ မရှိ → မှတ်တမ်းလည်း မတင်း

      let okCount = 0;
      for (const r of recipients) {
        try {
          if (r.kind === 'agent') await sendAgentEmail(u);
          else await sendAdminEmail(r, u);
          okCount++;
        } catch (e) {
          console.error('[planExpiry] email failed:', e.message);
        }
      }
      if (okCount > 0) {
        await q1('INSERT INTO plan_expiry_notifications (user_id, days) VALUES ($1, $2)', [u.id, Number(u.days_left)]);
        sent += okCount;
        notified.push({
          username: u.username,
          full_name: u.full_name,
          days_left: Number(u.days_left),
          plan_until: u.plan_until,
          plan_label: u.plan_label,
          recipients: recipients.map((r) => r.email),
        });
      }
    }
    return { sent, notified };
  } catch (e) {
    console.error('[planExpiry]', e.message);
    return { sent: 0, notified: [], error: e.message };
  }
}