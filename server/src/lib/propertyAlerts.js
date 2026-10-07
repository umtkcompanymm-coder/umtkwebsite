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
export async function runAlertJob() {
  try {
    const rows = await query(
      `SELECT p.id, p.title, p.code, p.township, p.region, p.purpose, p.type, p.price, p.currency, p.created_at
       FROM properties p
       WHERE p.is_active = true
         AND p.created_at > now() - interval '24 hours'
       ORDER BY p.id DESC
       LIMIT 50`
    );
    if (!rows.rows.length) return { checked: 0, sent: 0 };

    const subs = await query(`SELECT * FROM property_alerts WHERE active = true AND (email <> '' OR telegram_chat_id <> '')`);
    if (!subs.rows.length) return { checked: rows.rows.length, sent: 0 };

    let sent = 0;
    for (const p of rows.rows) {
      for (const a of subs.rows) {
        if (!(await matches(a, p))) continue;
        // တစ်ခါပို့ပြီးသော စာရင်းကို ထပ်မပို့ — last_notified_at ပြီးနောက် ပေါ်ခဲ့သော စာရင်းသာ
        if (a.last_notified_at && new Date(p.created_at) <= new Date(a.last_notified_at)) continue;
        const ok = await notifyOne(a, p);
        if (ok) sent++;
      }
    }
    // ပို့ပြီးသော subscriptions များကို အမှတ်အသား ပြန်လုပ်သည်
    for (const a of subs.rows) {
      if (a.last_notified_at) continue;
      await q1(`UPDATE property_alerts SET last_notified_at = now() WHERE id = $1`, [a.id]);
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
