// ============================================================
//  🔐 H-4 — Server error helper — အတွင်းပိုင်း error အသေးစိတ်ကို client သို့ ဘယ်တော့မှ မပို့ပါ
//  (SQL detail / file path / library internals — attacker အတွက် reconnaissance အထောက်အကူ
//  မဖြစ်စေရန်)။ အသေးစိတ် (stack trace ပါ) ကို server log သို့သာ ရေးပြီး client ကို
//  generic message သာ ပြန်သည်။
//  · Central error handler (index.js) — unhandled error များအတွက်
//  · Route-level try/catch များ — `res.status(500).json({ error: e.message })` အစား ဤဟာကို သုံး
// ============================================================
export function sendServerError(res, e, context = '') {
  const tag = context ? `[server-error:${context}]` : '[server-error]';
  console.error(tag, e instanceof Error ? (e.stack || e.message) : e);
  return res.status(500).json({ error: 'Server error' });
}