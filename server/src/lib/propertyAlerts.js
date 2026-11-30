// ============================================================
//  Property Alerts — Website မှ စာရင်းသွင်းထားသော အကြောင်းကြားချက်များ
//  Filter (မြို့နယ်/ဒေသ/ရည်ရွယ်ချက်/အမျိုးအစား/ဈေး) နှင့် ကိုက်ညီသော
//  အိမ်ခြံမြေ အသစ် ပေါ်တိုင်း — email / Telegram ဖြင့် အလိုအလျောက် ပို့သည်
// ============================================================
import crypto from 'crypto';
import { query, q1 } from '../db.js';
import { getSmtpConfig, sendMail, escapeHtml } from './mail.js';
import { isTelegramEnabled, sendMessage } from './telegram.js';
import { priceToKyat, priceTextFor } from './exchangeRates.js';

const SITE_URL = () => (process.env.SITE_URL || 'http://localhost:3001').replace(/\/$/, '');

// ---------------- Subscribe ----------------
export async function createAlert({ email, phone, township, region, purpose, type, maxPriceLakh }) {
  const token = crypto.randomBytes(16).toString('hex');
  const row = await q1(
    `INSERT INTO property_alerts (email, phone, township, region, purpose, type, max_price, token)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id, token`,
    [
      String(email || '').trim().slice(0, 200),
      String(phone || '').trim().slice(0, 40),
      String(township || '').trim().slice(0, 120),
      String(region || '').trim().slice(0, 120),
      String(purpose || '').trim().slice(0, 20),
      String(type || '').trim().slice(0, 20),
      maxPriceLakh && Number(maxPriceLakh) > 0 ? Number(maxPriceLakh) * 100000 : null,
      token,
    ]
  );
  return row;
}

export async function unsubscribeAlert(token) {
  await q1(`UPDATE property_alerts SET active = false, token = '' WHERE token = $1 AND active = true`, [token]);
}

// ---------------- Saved search matching ----------------
// 💾 customer_saved_searches (login user ၏ filter state) — JSON query string ကို သိမ်းသည်
// Listing အသစ် ပေါ်လာလျှင် — ကိုက်ညီသော saved search ရှင်ထံ customer notification ပို့ရန်
// ဤနေရာတွင် query string (URLSearchParams) ကို filter object အဖြစ် ပြောင်းပြီး property နှင့် ကိုက်စစ်သည်
function parseSavedQuery(qs) {
  try {
    const sp = new URLSearchParams(String(qs || ''));
    return {
      type: sp.get('type') || '',
      purpose: sp.get('purpose') || '',
      township: sp.get('township') || '',
      region: sp.get('region') || '',
      max_price: sp.get('max_price') ? Number(sp.get('max_price')) : null, // ကျပ် (Listing page က သိန်း × 100000 ပြောင်းပြီး သုံးသည်)
    };
  } catch { return null; }
}

// saved-search filter နှင့် property ကိုက်ညီမှု — property_alerts.matches နှင့် ခေါ်ဝေဟန် တူ (query key ကွဲ)
function matchesSaved(f, p) {
  if (!f) return false;
  if (f.type && p.type && String(p.type) !== f.type) return false;
  if (f.purpose && p.purpose && String(p.purpose) !== f.purpose) return false;
  if (f.township && p.township && String(p.township) !== f.township) return false;
  if (f.region && p.region && String(p.region) !== f.region) return false;
  if (f.max_price && p.price != null && p.purpose !== 'rent') {
    const price = Number(p.price);
    if (Number.isFinite(price) && price > Number(f.max_price)) return false;
  }
  return true;
}

// စာရင်းအသစ် တစ်ခု ဖန်တီးပြီးသောအခါ ခေါ်သည် (properties.js / agent.js INSERT ပြီးပြီးချင်း)
// customer_saved_searches ထဲ ကိုက်ညီသော filter ရှိသူတိုင်း customer notification ရသည် (in-app bell)
export async function notifySavedSearchMatches(property) {
  try {
    if (!property || !property.id || property.is_active === false) return { matched: 0 };
    const rows = await query(
      `SELECT s.id, s.user_id, s.query, s.name FROM customer_saved_searches s
       JOIN users u ON u.id = s.user_id AND u.active = true`
    );
    if (!rows.rows.length) return { matched: 0 };
    let matched = 0;
    for (const s of rows.rows) {
      const f = parseSavedQuery(s.query);
      if (!matchesSaved(f, property)) continue;
      await q1(
        `INSERT INTO customer_notifications (user_id, type, payload, created_at)
         VALUES ($1, 'new_listing_match', $2, now())`,
        [s.user_id, JSON.stringify({ property_id: property.id, title: property.title, search_id: s.id, search_name: s.name })]
      );
      matched++;
    }
    return { matched };
  } catch (e) {
    console.error('[savedSearchMatch]', e.message);
    return { matched: 0, error: e.message };
  }
}
// နောက်ဆုံး run ကတည်းက ထည့်ထားသော active အိမ်ခြံမြေ အသစ်များကို ရှာ → filter ကိုက်ညီသူများထံ ပို့
// (run ကြားကာလ ၁၀ မိနစ်ထက် ပိုကြာလျှင် — ၂၄ နာရီအတွင်း စာရင်းများသာ ပို့ရန်)
// 🧪 စမ်းသပ်မှု — `deps` ဖြင့် DB (query/q1) နှင့် ပို့ခြင်း (notify) ကို အစားထိုး နိုင်သည်
// (fake pool ဖြင့် watermark အပြုအမူ စစ်ရန် · default မှာ ကုဒ် အတိုင်း)
// 🔁 DB အဆင့် idempotency (migration 043) — (alert_id, property_id) တွဲကို တစ်ကြိမ်သာ
// lock ကျခဲ့လျှင် (Redis မရ · TTL ကုန် · restart) instance ၂ ခု တပြိုင်နက် ပို့နိုင်သဖြင့်
// DB က အဆုံးအဖြတ်ခံ ဖြစ်သည် — row ရမှသာ ပို့။ `DO NOTHING RETURNING` သည်
// ပြိုင် ကြိုးစားသူ တစ်ဦးသာ row ရစေသည် (INSERT⇒NULL ပြန် ⇒ claim မ ရ)။
let sendTableMissingWarned = false;

// 🧹 crash orphan — claim row တင်ပြီး ပို့ မ ပြီးဆုံးဘဲ process သေခဲ့လျှင် ထို (alert, property)
// တွဲက “ပို့ပြီး” ကဲ့သို့ ကျန်နေပြီး ဘယ်တော့မှ မ ပို့တော့ (postgres က claim ကို TTL မ ပေးပါ)။
// ထို့ကြောင့် run တိုင်း အစတွင် ဟောင်းသော claim များကို ရှင်းသည်
//   · default ၆ နာရီ (`ALERT_CLAIM_STALE_HOURS` ဖြင့် ပြောင်း) — ကြာချိန် သည် ၂၄ နာရီ query
//     window အတွင်း ဖြစ်သဖြင့် crash ခံခဲ့သည့် စာရင်းကို နောက် run တွင် ပြန် ပို့နိုင်
//   · PK တွင် created_at ပါ မ ပါသဖြင့် ဇယားငယ် ဖြစ်နေသမျှ full scan သည် ဆက်လက် သက်သာသည်
//     (ဇယားက ပို့အောင်မြင်/ဟောင်းသော row များကို ၆ နာရီထက် ပိုမ သိမ်းသဖြင့် ကြီးထွားမ လာ)
function staleClaimHours() {
  const h = Number(process.env.ALERT_CLAIM_STALE_HOURS);
  return Number.isFinite(h) && h > 0 ? h : 6;
}
async function sweepStaleClaims(dbQ1) {
  const hours = staleClaimHours();
  try {
    await dbQ1(`DELETE FROM property_alert_sends WHERE created_at < now() - make_interval(hours => $1)`, [hours]);
  } catch (e) {
    if (e && e.code === '42P01') return; // ဇယား မ ရှိသေး (migration 043 မ run ရသေး)
    console.error('[alertJob] ဟောင်း claim ရှင်းမ ရပါ:', e.message);
  }
}

async function claimSend(dbQ1, alertId, propertyId) {
  try {
    const row = await dbQ1(
      `INSERT INTO property_alert_sends (alert_id, property_id) VALUES ($1, $2)
       ON CONFLICT (alert_id, property_id) DO NOTHING RETURNING alert_id`,
      [alertId, propertyId]);
    return !!row;
  } catch (e) {
    // 42P01 = undefined_table — migration 043 မ run ရသေးသည့် DB တွင် alert job တစ်ခုလုံး
    // ရပ်မ သွားစေရ (ယခင် အတိုင်း watermark ဖြင့်သာ ဆက် — fail-open)
    if (e && e.code === '42P01') {
      if (!sendTableMissingWarned) {
        sendTableMissingWarned = true;
        console.warn('[alertJob] property_alert_sends မ ရှိသေး (migration 043 မ run ရသေး) — watermark ဖြင့်သာ အလုပ်လုပ်သည်');
      }
      return true;
    }
    throw e;
  }
}
// ပို့ မ အောင် ဖြစ်လျှင် ကိုင်ထားသည့် row ကို ပြန် ဖျက်သည် — နောက် run ထပ် ကြိုးစားနိုင်ရန်
async function releaseSend(dbQ1, alertId, propertyId) {
  try {
    await dbQ1(`DELETE FROM property_alert_sends WHERE alert_id = $1 AND property_id = $2`, [alertId, propertyId]);
  } catch (e) {
    console.error('[alertJob] claim ဖျက် မ ရပါ:', e.message);
  }
}

export async function runAlertJob(deps = {}) {
  const dbQuery = deps.query || query;
  const dbQ1 = deps.q1 || q1;
  const notify = deps.notify || notifyOne;
  try {
    // 🧹 crash ကြောင့် ကျန်ခဲ့သော claim များကို အရင် ရှင်း (မဟုတ်လျှင် ထို စာရင်း ထာဝရ လွတ်)
    await sweepStaleClaims(dbQ1);
    const rows = await dbQuery(
      `SELECT p.id, p.title, p.code, p.township, p.region, p.purpose, p.type, p.price, p.currency, p.created_at
       FROM properties p
       WHERE p.is_active = true
         AND p.created_at > now() - interval '24 hours'
       ORDER BY p.id DESC
       LIMIT 50`
    );
    if (!rows.rows.length) return { checked: 0, sent: 0 };

    const subs = await dbQuery(`SELECT * FROM property_alerts WHERE active = true AND (email <> '' OR telegram_chat_id <> '')`);
    if (!subs.rows.length) return { checked: rows.rows.length, sent: 0 };

    let sent = 0;
    // 🔔 watermark — subscription တစ်ခုချင်းစီ *ပို့အောင်မြင်ခဲ့သော* စာရင်း၏ အနောက်ဆုံး created_at
    // ⚠️ ပို့ မ အောင်လျှင် (SMTP မ ရှိ · Telegram ကျ · email/chat မ ရှိ) — watermark မ တင်ရ။
    // ယခင် ကုဒ်က subscription အားလုံးကို now() ဖြင့် တင်ခဲ့သဖြင့် — ပို့မှု ကျသည့် အချိန်တွင် ထို
    // စာရင်းတွေက “ပို့ပြီး” ကဲ့သို့ ကျော်သွားပြီး ဘယ်တော့မှ ပြန်မ ပို့တော့ပါ (တိတ်တဆိတ် ပျောက်)။
    // ထို့ကြောင့် ပို့အောင်မြင်သည့် id များသာ အောက်တွင် တင်သည် — ကျန်သူများ နောက် run တွင် ထပ်ကြိုးစားမည်။
    const watermark = new Map(); // id → ပို့အောင်မြင်သည့် စာရင်း၏ အနောက်ဆုံး created_at
    for (const p of rows.rows) {
      for (const a of subs.rows) {
        if (!(await matches(a, p))) continue;
        // တစ်ခါပို့ပြီးသော စာရင်းကို ထပ်မပို့ — last_notified_at ပြီးနောက် ပေါ်ခဲ့သော စာရင်းသာ
        if (a.last_notified_at && new Date(p.created_at) <= new Date(a.last_notified_at)) continue;
        // 🔁 တွဲ တစ်ခုကို တစ်ကြိမ်သာ — row ရမှ ဆက်ပို့ (lock ကျလည်း ထပ်ပို့ မ ဖြစ်)
        const claimed = await claimSend(dbQ1, a.id, p.id);
        if (!claimed) continue;
        const ok = await notify(a, p);
        if (!ok) {
          await releaseSend(dbQ1, a.id, p.id);
          continue;
        }
        sent++;
        const prev = watermark.get(a.id);
        if (!prev || new Date(p.created_at) > new Date(prev)) watermark.set(a.id, p.created_at);
      }
    }
    // ပို့အောင်မြင်ခဲ့သော subscriptions များသာ အမှတ်အသား တင်သည်
    // (now() မ ဟုတ် — တကယ် ပို့ခဲ့သည့် စာရင်း၏ created_at ⇒ run အတွင်း ပေါ်လာသည့် စာရင်း မ ကျော်ရ)
    for (const [id, at] of watermark) {
      await dbQ1(`UPDATE property_alerts SET last_notified_at = $2 WHERE id = $1`, [id, at]);
    }
    return { checked: rows.rows.length, sent };
  } catch (e) {
    console.error('[alertJob]', e.message);
    return { checked: 0, sent: 0, error: e.message };
  }
}

// filter ကိုက်ညီမှု — ဈေးနှိုင်းယှဉ်ချက် ကို ကျပ် (MMK) ဖြင့် ပြုလုပ်သည်။
// buyer က max_price_lakh (သိန်း) ထည့်ထားသည် → ကျပ်သို့ ပြောင်းပြီး (lakh × 100,000) သိမ်းထားသည် —
// USD/THB/CNY စသည် ဖြင့် သွင်းထားသော စာရင်း ဖြစ်လျှင် ထို ဈေးကို ငွေလဲနှုန်းဖြင့် ကျပ်သို့ ပြောင်း၍ နှိုင်းယှဉ်သည်
// (rate မရှိသော ငွေကြေး → ဈေးအပိုင်း ခွင့်ပြု — စာရင်း မပျောက်)
async function matches(a, p) {
  if (a.township && p.township && String(p.township) !== a.township) return false;
  if (a.region && p.region && String(p.region) !== a.region) return false;
  if (a.purpose && p.purpose && String(p.purpose) !== a.purpose && !(a.purpose === 'both' && p.purpose !== 'rent' && p.purpose !== 'sale')) return false;
  if (a.type && p.type && String(p.type) !== a.type) return false;
  if (a.max_price && p.price != null && !(p.purpose === 'rent')) { // ငှားစာရင်း ဈေးနှိုင်းယှဉ်မှု မလို
    const kyat = await priceToKyat(p.price, p.currency);
    if (kyat != null && kyat > Number(a.max_price)) return false;
  }
  return true;
}

async function notifyOne(a, p) {
  const url = `${SITE_URL()}/properties/${p.id}`;
  const title = `${p.title}${p.code ? ` (${p.code})` : ''}`;
  let sent = false;
  if (a.email) {
    try {
      const cfg = await getSmtpConfig();
      if (cfg) {
        const company = escapeHtml(process.env.COMPANY_NAME || 'အိမ်ခြံမြေစနစ်');
        const price = p.price ? ` · ${priceTextFor(p.price, p.currency)}` : '';
        const html = `
          <div style="font-family:Arial,Helvetica,sans-serif;max-width:520px;margin:auto;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden">
            <div style="background:#1d4ed8;color:#fff;padding:14px 20px"><b>🏠 ${company} — စာရင်းအသစ် 🔔</b></div>
            <div style="padding:20px;color:#0f172a">
              <h3 style="margin:0 0 6px">${escapeHtml(title)}</h3>
              <p style="margin:0 0 4px">📍 ${escapeHtml([p.township, p.region].filter(Boolean).join(', ') || '—')}${price}</p>
              <p><a href="${url}" style="background:#1d4ed8;color:#fff;padding:8px 16px;border-radius:8px;text-decoration:none">စာရင်းကြည့်ရန် →</a></p>
              <p style="color:#64748b;font-size:12px;margin-top:12px">ဤအကြောင်းကြားချက်ကို မလိုအပ်ပါက — <a href="${SITE_URL()}/api/public/alerts/unsubscribe?token=${a.token}">အကြောင်းကြားချက် ဖြုတ်ရန် (နှိပ်ပြီး အတည်ပြုပါ)</a></p>
            </div>
          </div>`;
        await sendMail(cfg, { to: a.email, subject: `🏠 ${company} — စာရင်းအသစ်: ${escapeHtml(title)}`, html });
        sent = true;
      }
    } catch (e) {
      console.error('[alertJob] email failed:', e.message);
    }
  }
  if (a.telegram_chat_id) {
    try {
      if (await isTelegramEnabled()) {
        const txt = [
          `🏠 <b>${escapeHtml(title)}</b>`,
          `📍 ${escapeHtml([p.township, p.region].filter(Boolean).join(', ') || '—')}${p.price ? ` · ${priceTextFor(p.price, p.currency)}` : ''}`,
          ``,
          `<a href="${url}">စာရင်းကြည့်ရန် →</a>`,
        ].join('\n');
        sent = await sendMessage(a.telegram_chat_id, txt);
      }
    } catch (e) {
      console.error('[alertJob] telegram failed:', e.message);
    }
  }
  return sent;
}
