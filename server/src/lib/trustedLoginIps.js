// ============================================================
//  🛡️ Trusted login IP — SMTP/OTP မပို့နိုင်သောအခါ password ဖြင့်ဝင်ခွင့်ပြုရန်
// ------------------------------------------------------------
//  ပြဿနာ (2026-10-03): Admin အကောင့်များ OTP ဖွင့်ထားသောအခါ login တိုင်း အလိုအလျောက်
//  OTP code ပို့ရန် ကြိုးစားသည် — ဒါပေမယ့် Gmail App Password မမှန်ကန်သည့်အခါ
//  (`535-5.7.8`) **အကောင့်အားလုံး login လုံးဝ ပိတ်သွားပါသည်**။ အခြားအကောင့်သာမကြိုတ်ပေးပါ။
//
//  ဖြေရှင်းချက် — ယုံကြည်ရိုင်းသော network (ဥပမာ ကိုယ်တိုင်ရီနေတဲ့ LAN · VPN)
//  ကနေသာ OTP ပို့မှု မရှိသည့်အခါ password ဖြင့် ဝင်ခွင့်ပြုသည်။
//  ⚠️ အခြား IP ကနေသေးဆိုလျှင် မဟုတ် — OTP ပို့မှုမရှိသေးဘူးဆိုတဲ့ error ပြပြီး fail ပါမယ်။
//     (လုံခြုံရေး ကျိုးနှင့်ကျော်လွှား၍ **ဘယ်လိုမှ fallback မပြုလုပ်ခြင်း မရှိပါ**)
//
//  ပံ့ပိုးသော ပုံစံများ (setting `login_trusted_ips` — comma / newline / space ဖြင့် ခွဲထား) —
//   · `192.168.1.50`          — တိကျသော IP
//   · `192.168.1.0/24`       — CIDR block
//   · `::1` / `127.0.0.1`     — IPv6 / IPv4 localhost
//   · `*`                    — ⚠️ အားလုံး (ခြင်းကြောက်စွာ — OTP အကာအကွယ် အလုံးလုံး ပျက်ပါမယ်)
//
//  pure function — DB မလို (parse/match) · စမ်းသပ်လွယ်။
// ============================================================
import { query } from '../db.js';

/** req.ip / socket.remoteAddress ကို ချိန်ညီးစွာ ပြောင်းလဲ — `::ffff:127.0.0.1` ကို `127.0.0.1` အဖြစ် */
export function normalizeIp(raw) {
  if (!raw) return '';
  let ip = String(raw).trim();
  // [::1]:3001 → ::1
  if (ip.startsWith('[')) ip = ip.slice(1, ip.indexOf(']') > 0 ? ip.indexOf(']') : undefined);
  // ::ffff:192.168.0.1 → 192.168.0.1
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(ip);
  if (mapped) return mapped[1];
  return ip.toLowerCase();
}

/** IPv4 string → 32-bit unsigned number (မမှန်လျှင် null) */
function ipv4ToInt(ip) {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  if (!m) return null;
  let n = 0;
  for (let i = 1; i <= 4; i++) {
    const o = Number(m[i]);
    if (o > 255) return null;
    n = (n * 256) + o;
  }
  return n;
}

/** IPv6 (ပုံမှန်အတိုင်းမဟုတ်သော compressed forms) → BigInt */
function ipv6ToBigInt(ip) {
  if (!/^[0-9a-f:]+$/.test(ip)) return null;
  const dbl = ip.indexOf('::');
  let head = [];
  let tail = [];
  if (dbl >= 0) {
    const left = ip.slice(0, dbl);
    const right = ip.slice(dbl + 2);
    head = left ? left.split(':') : [];
    tail = right ? right.split(':') : [];
  } else {
    head = ip.split(':');
  }
  const missing = 8 - head.length - tail.length;
  if (dbl < 0 && head.length !== 8) return null;
  if (dbl >= 0 && missing < 0) return null;
  const parts = [...head, ...Array(Math.max(0, missing)).fill('0'), ...tail];
  if (parts.length !== 8 || parts.some((p) => p === '' || !/^[0-9a-f]{1,4}$/.test(p))) return null;
  return parts.reduce((acc, p) => (acc << 16n) + BigInt(parseInt(p, 16)), 0n);
}

/** setting စာလုံး (string | array | null) → ချိန်ညီးသော rule စာရင်း */
export function parseTrustedIpList(raw) {
  const list = Array.isArray(raw) ? raw : String(raw || '').split(/[\s,;]+/);
  return list.map((x) => String(x).trim()).filter(Boolean);
}

/**
 * စာမျက်နှာအတွက် IP သည် ယုံကြည်ရိုင်းသော rule ထဲမှာ ရှိသလား?
 * @param {string} rawIp — req.ip (normalizeIp ကြီးဖြင့် မသုံးစေရ)
 * @param {string[]|string} rules — parseTrustedIpList ကြီးဖြင့် ရသည်
 */
export function isTrustedIp(rawIp, rules) {
  const list = parseTrustedIpList(rules);
  if (!list.length) return false;                 // မသတ်မှတ်ထားပါ → ယုံကြည်မထား (ပုံမှန်အားဖြင့် ပိတ်ပါမယ်)
  const ip = normalizeIp(rawIp);
  if (!ip) return false;
  const ip4 = ipv4ToInt(ip);
  const ip6 = ip4 === null ? ipv6ToBigInt(ip) : null;
  for (const rule of list) {
    if (rule === '*') return true;
    const [rangeRaw, bitsRaw] = rule.split('/');
    const range = normalizeIp(rangeRaw);
    // CIDR — IPv4
    if (bitsRaw !== undefined && ip4 !== null) {
      const bits = Number(bitsRaw);
      const base = ipv4ToInt(range);
      if (!Number.isInteger(bits) || bits < 0 || bits > 32 || base === null) continue;
      const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
      if (((ip4 & mask) >>> 0) === ((base & mask) >>> 0)) return true;
      continue;
    }
    // CIDR — IPv6
    if (bitsRaw !== undefined) {
      const bits = Number(bitsRaw);
      const base = ipv6ToBigInt(range);
      if (!Number.isInteger(bits) || bits < 0 || bits > 128 || base === null || ip6 === null) continue;
      const shift = BigInt(128 - bits);
      if ((ip6 >> shift) === (base >> shift)) return true;
      continue;
    }
    // တိကျသော match
    if (range === ip) return true;
  }
  return false;
}

// ---- setting reader (short cache — login အလုပ်အမှန်တွင် မလိုပါ) ----
let cache = { value: null, at: 0 };
const TTL_MS = 60_000;

async function readSetting() {
  if (cache.value !== null && Date.now() - cache.at < TTL_MS) return cache.value;
  const res = await query("SELECT value FROM settings WHERE key = 'login_trusted_ips'");
  const raw = res.rows[0]?.value || '';
  cache = { value: raw, at: Date.now() };
  return raw;
}

/** Admin သတ်မှတ်ထားသော trusted network ထဲမှ လာသလား (settings ဖတ်ပြီးသား) */
export async function isTrustedRequestIp(req) {
  try {
    const raw = await readSetting();
    if (!parseTrustedIpList(raw).length) return false;
    return isTrustedIp(req?.ip || req?.socket?.remoteAddress || '', raw);
  } catch {
    return false;   // setting ဖတ်ခြင်း မအလုပ်လုပ်လျှင် လုံးဝ မယုံကြည် (fail-closed)
  }
}

/** Admin UI တွင် သိမ်းပြီးနောက် cache ချင်းစီရှင်းရန် */
export function clearTrustedIpCache() { cache = { value: null, at: 0 }; }
