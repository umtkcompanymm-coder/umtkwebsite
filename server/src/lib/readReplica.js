// ============================================================
//  🔁 Read replica router — SELECT ကို replica သို့၊ ကျန် အားလုံး primary သို့
// ------------------------------------------------------------
//  ဘာကြောင့် — traffic ၃ ဆ ရောက်လျှင် ဖတ်မှု (listing · facets · report · PDF) က
//  ရေးမှုကို ရေစုပ် ပိတ်ဆို့နေသည် (B1: 215 rps ceiling — CPU/DB တွင် တန်းစီ)။
//  replica တစ်ခု ထပ်ထည့်လျှင် ဖတ်မှုကို ခွဲနိုင်သည်။
//
//  🎯 ဒီ module က ဆုံးဖြတ်ချက် သက်သက် — connection မ ဖွင့်ပါ (pool ကို အပြင် မှ ထည့်သည်)
//  ⇒ fake pool ဖြင့် test လုပ်နိုင်သည် (DB မ လို)။
//
//  ⚠️ Replica lag — ရေးပြီးချင်း ဖတ်သည့် လမ်းကြောင်း (ဥပမာ “သိမ်းပြီးသား row ကို ပြန်ဖတ်”)
//  တွင် replica က နောက်ကျနိုင်သဖြင့် ထို နေရာများတွင် `readQuery` ကို **မ သုံးရ** —
//  `query` (primary) ကို ဆက်သုံးပါ။ `readQuery` သည် public/listing/facets ကဲ့သို့
//  ၃၀–၆၀ စက္ကန့် cache ရှိပြီးသား၊ နောက်ကျလျှင် လက်ခံနိုင်သည့် ဖတ်မှုများအတွက် ဖြစ်သည်။
// ============================================================

/** ရေးမှု ပါသော / replica တွင် မ လုပ်သင့်သည့် statement လား */
const WRITE_RE = /^\s*(insert|update|delete|merge|truncate|alter|create|drop|grant|revoke|comment|copy|vacuum|analyze|refresh|reindex|lock|call|do|begin|commit|rollback|savepoint|set|reset)\b/i;

/**
 * Statement တစ်ခု replica သို့ ပို့နိုင် မလား
 * — `WITH … INSERT/UPDATE` (data-modifying CTE) နှင့် `SELECT … FOR UPDATE/SHARE`
 *   (lock ယူသည် ⇒ replica တွင် မ ရ) ကို ပယ်သည်။
 */
export function isReadOnlyStatement(sql) {
  const s = String(sql || '');
  if (!s.trim()) return false;
  // `/* primary */` marker — အလိုအလျောက် ခွဲထားသည့် စစ်ချက်ကို တမင် ပယ်ရန်
  if (s.includes('/* primary */')) return false;
  if (WRITE_RE.test(s)) return false;
  if (!/^\s*(select|with|table|values)\b/i.test(s)) return false;
  // data-modifying CTE: `WITH x AS (INSERT …)` / `WITH … DELETE`
  if (/\b(insert|update|delete|merge)\b/i.test(s) && !/^\s*select\b/i.test(s)) return false;
  if (/\bfor\s+(update|share|no\s+key\s+update|key\s+share)\b/i.test(s)) return false;
  return true;
}

/**
 * read router — `{ query, q1, info }` ကို ပြန်သည်
 *
 * @param {object} o
 * @param {{query: Function}} o.primary — မဖြစ်မနေ (write/fallback အားလုံး ဒီကို)
 * @param {{query: Function}|null} [o.replica] — မ ရှိလျှင် primary သာ (ယခင် အပြုအမူ အတိအကျ)
 * @param {(msg: string) => void} [o.log] — fallback/မှားယွင်းမှု အသိပေး
 * @param {() => number} [o.now] — test အတွက် နာရီ
 * @param {number} [o.logThrottleMs] — ထပ် မ log ရသည့် ကြားချိန် (default ၆၀ စက္ကန့်)
 */
export function createReadRouter({ primary, replica = null, log = console.warn, now = Date.now, logThrottleMs = 60 * 1000 } = {}) {
  if (!primary || typeof primary.query !== 'function') {
    throw new TypeError('createReadRouter: primary pool လိုအပ်သည်');
  }
  const stats = { read: 0, write: 0, fallback: 0 };
  let lastLogAt = 0;

  const say = (msg) => {
    const t = now();
    if (t - lastLogAt < logThrottleMs) return;
    lastLogAt = t;
    try { log(msg); } catch { /* log မရ ⇒ ဆက် */ }
  };

  async function query(text, params) {
    const readOnly = isReadOnlyStatement(text);
    if (readOnly) stats.read += 1;
    else stats.write += 1;
    // replica မ ရှိ / ရေးမှု / lock ⇒ primary (ယခင် အပြုအမူ အတိအကျ)
    if (!replica || !readOnly) return primary.query(text, params);
    try {
      return await replica.query(text, params);
    } catch (e) {
      // 🔻 fail-open — replica ကျ/နောက်ကျ/ဇယား မ ကိုက် ⇒ primary ဖြင့် ဆက်
      // (စာမျက်နှာ မ ကျစေရ — မြန်မှုသာ ဆုံးရှုံး)
      stats.fallback += 1;
      say(`[read-replica] ${e.code || ''} ${e.message} — primary သို့ ပြန်ကျသည်`.trim());
      return primary.query(text, params);
    }
  }

  async function q1(text, params) {
    const res = await query(text, params);
    return res.rows[0];
  }

  return {
    query,
    q1,
    info: {
      mode: replica ? 'replica' : 'primary',
      stats,
    },
  };
}
