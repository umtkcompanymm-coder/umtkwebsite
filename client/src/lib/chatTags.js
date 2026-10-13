// ============================================================
//  🏷 AI Chat Bot — အဖြေ စာသားထဲက tag များကို နှိပ်လို့ရသော chip အဖြစ် ခွဲထုတ်ခြင်း
// ------------------------------------------------------------
//  ဖောက်သည် တိုင်ချက် (၂၀၂၆-၁၀-၁၂) —
//    bot က “🏷 Tags …” အဖြေတွင် “ဥပမာ — ထောင့်ကွက်၊ လမ်းမကြီးကပ်၊ ရေမီးစုံ” ဟု
//    tag နာမည်များ **စာသားထဲ** ဖော်ပြပြီး “tag chip တွေကို နှိပ်ပြီး ရှာလို့ရပါတယ်”
//    ဟု ဆိုသော်လည်း စာသားထဲက tag ကို နှိပ်လို့ **မရ**ခဲ့ပါ — အောက်က chip စာရင်း
//    (tag အားလုံး) မှာသာ နှိပ်လို့ ရသည်။ ဖောက်သည် ကလစ်လိုက်လျှင် ဘာမှ မဖြစ်သဖြင့်
//    bot က မုသား ပြောနေသကဲ့သို့ ဖြစ်နေသည်။
//
//  ဤ helper က bot အဖြေ စာသားကို chip အပိုင်းအစ (segment) များအဖြစ် ခွဲပေးသည် —
//  tag တစ်ခုနှင့် ကိုက်ညီသည့် အပိုင်းတိုင်း `{ text, tag }` ဖြစ်လာသဖြင့်
//  component (AIChatWidget) က ၎င်းကို ခလုတ်အဖြစ် ဆွဲပြီး နှိပ်လိုက်လျှင်
//  ထို tag ဖြင့် ရှာမှုကို တိုက်ရိုက် ခေါ်နိုင်သည်။
//
//  ⚠️ ကိုက်ညီသည့် tag စာရင်းကို **တကယ် ရှိသော tag (DB)** မှသာ ပေးပို့ရသည် —
//     မရှိသော tag ကို chip ဖြစ်စေလျှင် နှိပ်တိုင်း ရလဒ် ၀ ဖြစ်ပြီး ပြဿနာ ပြန်ဖြစ်မည်။
// ============================================================

/** tag စာရင်း — trim · အလွတ် ဖယ် · ထပ်နေမှု ဖယ် · ရှည်သည့်အရင်စီ (ရှည်သည့် tag ကို ဦးစားပေး) */
export function normalizeTags(tags) {
  const seen = new Set();
  return (Array.isArray(tags) ? tags : [])
    .map((t) => String(t ?? '').trim())
    .filter((t) => {
      if (!t || seen.has(t)) return false;
      seen.add(t);
      return true;
    })
    .sort((a, b) => b.length - a.length);
}

/**
 * စာသားကို segment များအဖြစ် ခွဲသည်။
 * ပြန် — `[{ text }]` (ရိုးရိုး အပိုင်း) · `[{ text, tag }]` (နှိပ်လို့ရသော tag chip)။
 * အစီအစဉ်အတိုင်း ဆက်စပ် ရိုးရိုးအပိုင်းများကို တစ်ခုတည်း အဖြစ် ပေါင်းပေးသည် (DOM သေး/ပေါ့)။
 *
 * @param {string} text bot အဖြေ စာသား
 * @param {string[]} tags တကယ် ရှိသော tag စာရင်း (DB မှ)
 * @returns {Array<{text: string, tag?: string}>}
 */
export function linkifyTags(text, tags) {
  const src = String(text ?? '');
  const list = normalizeTags(tags);
  if (!src || !list.length) return [{ text: src }];

  const out = [];
  const pushPlain = (chunk) => {
    if (!chunk) return;
    const last = out[out.length - 1];
    if (last && !last.tag) last.text += chunk;
    else out.push({ text: chunk });
  };

  let i = 0;
  let plain = '';
  while (i < src.length) {
    // စာသား လက်ရှိ နေရာမှ စပြီး တိုက်ဆိုင်သည့် အရှည်ဆုံး tag (normalizeTags က ရှည်သည့်အရင် စီပြီးသား)
    const hit = list.find((tg) => src.startsWith(tg, i));
    if (hit) {
      pushPlain(plain);
      plain = '';
      out.push({ text: hit, tag: hit });
      i += hit.length;
    } else {
      plain += src[i];
      i += 1;
    }
  }
  pushPlain(plain);
  return out.length ? out : [{ text: src }];
}
