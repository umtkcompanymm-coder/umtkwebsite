// ============================================================
//  Website view counting — unique visitor စနစ်
//   · Bot/search-engine/social-preview/ကိရိယာ User-Agent များကို မရေတွက်
//   · IP တစ်ခု — property တစ်ခုအတွက် ၂၄ နာရီအတွင်း ၁ ကြိမ်သာ ရေတွက်
//   · privacy — raw IP ကို မသိမ်း (sha256 hash သာ — property_view_log.ip_hash)
// ============================================================
import crypto from 'crypto';
import { query, q1 } from '../db.js';

// Bot / ကိရိယာ / social-preview / crawler User-Agent များ — ရေတွက်ခြင်း မပြုလုပ်ရန်
const BOT_RE = /bot\b|crawl|spider|slurp|preview|facebookexternalhit|whatsapp|telegram|viber|twitterbot|linkedinbot|slackbot|discordbot|skypeuripreview|embedly|iframely|fetch|curl|wget|python-requests|python-urllib|node-fetch|axios|postman|okhttp|httpclient|java\/|headless|phantom|puppeteer|selenium|playwright|monitor|uptime|pingdom|statuscake|gtmetrix|pagespeed|semrush|ahrefs|mj12bot|dotbot|bytebot|applebot|gptbot|googlebot|bingbot|yandex|baiduspider|duckduckbot|ia_archiver|archive\.org|exabot|scrapy|w3c|validator|nagios|zabbix/i;

export function isBot(ua) {
  if (!ua) return true; // User-Agent မရှိလျှင် — bot/ကိရိယာ ဟု သတ်မှတ်
  if (ua.length > 300) return true; // ထူးဆန်းသော UA
  return BOT_RE.test(ua);
}

function ipHash(ip) {
  return crypto.createHash('sha256').update('umtk:view:v1:' + ip).digest('hex').slice(0, 32);
}

// Client IP — nginx နောက်မှ ဆိုလျှင် x-forwarded-for (ပထမဆုံးသာ — proxy chain မယုံ)
function getVisitorIp(req) {
  let ip = '';
  try {
    const fwd = String(req.headers['x-forwarded-for'] || '');
    if (fwd) ip = fwd.split(',')[0].trim();
    if (!ip) ip = String(req.socket?.remoteAddress || '');
    // IPv6 loopback / mapped — ပုံမှန်ဖြစ်အောင် ပြန်
    if (ip.startsWith('::ffff:')) ip = ip.slice(7);
  } catch { /* ignore */ }
  return ip;
}

/**
 * Website property detail ကြည့်ရှုမှုကို ရေတွက်သည် (bot မဟုတ်သူ · IP ၂၄ နာရီ ၁ ကြိမ်သာ)။
 * @param {number} propertyId
 * @param {import('express').Request} req
 * @returns {Promise<boolean>} — ရေတွက်လိုက်လျှင် true
 */
// 🔧 L-7 — အဟောင်းမှတ်တမ်း ရှင်းလင်းရေး background job — ယခင်က view ခေါ်တိုင်း 5% probability ဖြင့်သာ
// ရှင်းခဲ့သည် (traffic နည်းရင် 30 ရက်ကျော် log များ စုနေနိုင်) — အခု setInterval job တစ်ခု ဖြစ်သည်။
const CLEANUP_INTERVAL_MS = 6 * 60 * 60 * 1000; // ၆ နာရီတစ်ခါ — 30-day retention အတွက် လုံလောက် (တစ်ရက် ၄ ကြိမ်)
export function runViewLogCleanup() {
  return Promise.all([
    query(`DELETE FROM property_view_log WHERE viewed_at < now() - interval '30 days'`).then((r) => r.rowCount || 0).catch((e) => { console.error('[views] property_view_log cleanup failed:', e.message); return 0; }),
    query(`DELETE FROM knowledge_view_log WHERE viewed_at < now() - interval '30 days'`).then((r) => r.rowCount || 0).catch((e) => { console.error('[views] knowledge_view_log cleanup failed:', e.message); return 0; }),
  ]);
}
/**
 * @param {object} [opts]
 * @param {(fn: Function) => Function} [opts.wrap] — run တိုင်းကို ပတ်ပေးသည်
 *        (index.js က scheduler leader-lock ဖြင့် ပတ်ရန် ပေးသည် — instance ၂ ခု တွင်
 *         view-log cleanup နှစ်ခါ run ခြင်းကို ကာသည်)
 */
export function startViewLogCleanup({ wrap = null } = {}) {
  // boot ပြီး ၅ မိနစ်အတွင်း ပထမဆုံး ပြေး — boot-time DB setup (AUTO_SETUP စသည်) နှင့် မရှုပ်စေရန်
  // (VIEW_CLEANUP_FIRST_MS — test များအတွက် ချက်ချင်း ပြေးစေရန် override)
  // · timer.unref() — server ကို graceful shutdown မှာ process မဆွဲထားစေရန်
  const run = wrap ? wrap(runViewLogCleanup) : runViewLogCleanup;
  const firstMs = parseInt(process.env.VIEW_CLEANUP_FIRST_MS || '', 10);
  const first = setTimeout(() => {
    run();
    setInterval(() => run(), CLEANUP_INTERVAL_MS).unref();
  }, Number.isFinite(firstMs) && firstMs >= 0 ? firstMs : 5 * 60 * 1000);
  first.unref();
}

export async function countPropertyView(propertyId, req) {
  if (isBot(String(req.headers['user-agent'] || '').slice(0, 300))) return false;
  const ip = getVisitorIp(req);
  if (!ip) return false;
  const h = ipHash(ip);
  try {
    // ၂၄ နာရီအတွင်း ရေတွက်ပြီးသား IP → skip
    const dup = await q1(
      `SELECT 1 FROM property_view_log WHERE property_id = $1 AND ip_hash = $2
       AND viewed_at > now() - interval '24 hours' LIMIT 1`, [propertyId, h]);
    if (dup) return false;
    // race-safe — (property, ip, နေ့) unique index + ON CONFLICT
    const ins = await query(
      `INSERT INTO property_view_log (property_id, ip_hash) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
      [propertyId, h]);
    if (!ins.rowCount) return false; // ဒီနေ့ ရေတွက်ပြီးသား (တစ်ပြိုင်နက် request နှစ်ခု)
    await q1('UPDATE properties SET views = views + 1 WHERE id = $1', [propertyId]);
    return true;
  } catch (e) {
    // error ဖြစ်လျှင် view မရေတွက်ပါ — page load ကို မထိခိုက်စေရန်
    console.error('[views] countPropertyView failed:', e.message);
    return false;
  }
}

/**
 * Website Knowledge article ဖတ်ရှုမှုကို ရေတွက်သည် (bot မဟုတ်သူ · IP ၂၄ နာရီ ၁ ကြိမ်သာ)။
 * property_view_log ပုံစံ — သီးခြား table (knowledge_view_log) သုံးသည်။
 * @param {number} knowledgeId
 * @param {import('express').Request} req
 * @returns {Promise<boolean>} — ရေတွက်လိုက်လျှင် true
 */
export async function countKnowledgeView(knowledgeId, req) {
  if (isBot(String(req.headers['user-agent'] || '').slice(0, 300))) return false;
  const ip = getVisitorIp(req);
  if (!ip) return false;
  const h = ipHash(ip);
  try {
    // ၂၄ နာရီအတွင်း ရေတွက်ပြီးသား IP → skip
    const dup = await q1(
      `SELECT 1 FROM knowledge_view_log WHERE knowledge_id = $1 AND ip_hash = $2
       AND viewed_at > now() - interval '24 hours' LIMIT 1`, [knowledgeId, h]);
    if (dup) return false;
    // race-safe — (article, ip, နေ့) unique index + ON CONFLICT
    const ins = await query(
      `INSERT INTO knowledge_view_log (knowledge_id, ip_hash) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
      [knowledgeId, h]);
    if (!ins.rowCount) return false; // ဒီနေ့ ရေတွက်ပြီးသား (တစ်ပြိုင်နက် request နှစ်ခု)
    await q1('UPDATE knowledge SET views = views + 1 WHERE id = $1', [knowledgeId]);
    return true;
  } catch (e) {
    // error ဖြစ်လျှင် view မရေတွက်ပါ — page load ကို မထိခိုက်စေရန်
    console.error('[views] countKnowledgeView failed:', e.message);
    return false;
  }
}
