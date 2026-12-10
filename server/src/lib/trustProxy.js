// ============================================================
//  🌐 Reverse proxy — `trust proxy` တန်ဖိုးကို ဘေးကင်းစွာ ဖတ်သည်
//
//  ပြဿနာ (မူလ) — `TRUST_PROXY=true` ကို `app.set('trust proxy', true)` အဖြစ် သုံးခဲ့သည်။
//  Express ၏ `true` သည် **hop အားလုံးကို ယုံ** သဖြင့် X-Forwarded-For ထဲက
//  ဘယ်ဘက်ဆုံး တန်ဖိုးကို `req.ip` အဖြစ် ယူသည်။ nginx က `$proxy_add_x_forwarded_for`
//  ဖြင့် client ပေးပို့သော XFF ကို မဖျက်ဘဲ ရှေ့တွင် ပေါင်းထည့်သဖြင့် —
//  `X-Forwarded-For: 1.2.3.4` အတုကို ပို့လျှင် `req.ip` = `1.2.3.4` ဖြစ်သည် ⇒
//  rate limit · IP ban · trusted-IP OTP channel ကို ကျော်နိုင်သည် (spoof)။
//
//  ဖြေရှင်းချက် — hop အရေအတွက် (သို့) proxy subnet စာရင်းဖြင့်သာ ယုံသည်:
//    · မထားရ (unset)            → ပိတ် (proxy မရှိ · ယခင် အတိုင်း)
//    · 'true' / '1' / '0 hops'?   → **hop 1** (nginx/Render တစ်ခုတည်း — deploy အတိုင်း ကျိုးမည် မဟုတ်)
//    · '2' … '9'                 → hop N (ဥပမာ Cloudflare + nginx = 2)
//    · '10.0.0.0/8,127.0.0.1'    → proxy subnet စာရင်း (ပို၍ တိကျ)
//  ⚠️ hop 1 တွင် အတု entry များကို ကျော်ပြီး proxy ပေါင်းထည့်ထားသော
//     ညာဘက်ဆုံး (= တကယ့် client IP) ကိုသာ ယူသည်။
// ============================================================

/**
 * TRUST_PROXY env တန်ဖိုးကို express `trust proxy` setting အဖြစ် ပြောင်းသည်။
 * @param {string|undefined} raw — `TRUST_PROXY` တန်ဖိုး (ဥပမာ 'true' · '2' · '10.0.0.0/8')
 * @returns {false|number|string[]} — express `app.set('trust proxy', …)` အတွက် တန်ဖိုး
 */
export function parseTrustProxy(raw) {
  const v = String(raw ?? '').trim();
  if (!v || v === 'false' || v === '0') return false;
  // ⚠️ ယခင် deploy များ 'true' ထားသဖြင့် — hop အားလုံး မဟုတ်ဘဲ proxy ၁ ခုသာ ယုံသည်
  if (v === 'true') return 1;
  if (/^\d+$/.test(v)) return Number(v);
  // CIDR/IP စာရင်း (comma-separated) — မမှန်သော entry ကို ချန်ထားသည်
  // (`.` သို့ `:` မပါသော စာလုံး — ဥပမာ `abc` — ကို IP အဖြစ် မ ယူရ)
  const list = v
    .split(',')
    .map((s) => s.trim())
    .filter((s) => /^[0-9a-f:.\/]+$/i.test(s) && /[.:]/.test(s) && /\d/.test(s));
  return list.length ? list : 1;
}
