// ============================================================
//  🌐 နေရာနာမည် ဘာသာပြန် (တိုင်း · မြို့နယ် · ရပ်ကွက်)
// ------------------------------------------------------------
//  နာမည်များသည် **ဒေတာ** ဖြစ်သဖြင့် စစ်ထုတ်သည့် တန်ဖိုး (`?township=တောင်ဒဂုံ`) နှင့်
//  link များတွင် မြန်မာမူရင်းအတိုင်း ရှိရမည် — ဘာသာပြန်လျှင် ရှာဖွေမှု ပျက်မည်။
//  ထို့ကြောင့် server က { မြန်မာနာမည် → ဘာသာပြန် } map ကို ပေးသည် — ဒီ hook က
//  `labels[raw] || raw` ဖြင့် ပြသရာတွင်သာ ပြောင်းသည်။
//
//  ⏱ Cache — ဘာသာစကား တစ်ခုစီကို TTL (၆၀ စက္ကန့်) ဖြင့် သိမ်းသည်။
//     Admin က ဘာသာပြန်အသစ် သိမ်းလျှင် `refreshLocationLabels()` ကို ခေါ်သဖြင့်
//     **reload မလိုဘဲ** ချက်ချင်း ပေါ်သည် (မဟုတ်ပါက သိမ်းပြီးနောက်လည်း
//     စာမျက်နှာ အဟောင်းထဲတွင် တန်ဖိုးအဟောင်း ကျန်နေမည်)။
//  · ဘာသာပြန် မဖြည့်ထားသေးသည့် နာမည် → မြန်မာမူရင်း (ဗလာ မဖြစ်)
//  · မြန်မာ (default) တွင် fetch လုံးဝ မခေါ် — cache အလွတ် ပြန်သည် (အမြန်နှုန်း မထိ)
// ============================================================
import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useLang } from '../context/LangContext.jsx';

const EMPTY = {};
const TTL_MS = 60 * 1000;
const cache = new Map(); // lang -> { labels, at }
const inflight = new Map(); // lang -> Promise

function fresh(lang) {
  const e = cache.get(lang);
  return e && Date.now() - e.at < TTL_MS ? e.labels : null;
}

function load(lang) {
  const hit = fresh(lang);
  if (hit) return Promise.resolve(hit);
  if (inflight.has(lang)) return inflight.get(lang);
  const p = api.get('/api/public/location-names')
    .then((res) => {
      const labels = (res && res.labels) || EMPTY;
      cache.set(lang, { labels, at: Date.now() });
      return labels;
    })
    .catch(() => (fresh(lang) || EMPTY))
    .finally(() => inflight.delete(lang));
  inflight.set(lang, p);
  return p;
}

/** ဘာသာပြန် အသစ် သိမ်းပြီးနောက် ခေါ်ရန် — cache ကို ဖျက်၍ နောက်တစ်ခါ ပြန်ဆွဲစေသည် */
export function refreshLocationLabels() {
  cache.clear();
  inflight.clear();
}

/** လက်ရှိ ဘာသာစကားအတွက် နေရာနာမည် ဘာသာပြန် map — `labels[myanmarName] || myanmarName` */
export function useLocationLabels() {
  const { lang } = useLang();
  const [labels, setLabels] = useState(() => fresh(lang) || EMPTY);

  useEffect(() => {
    if (lang === 'my') { setLabels(EMPTY); return; }
    const hit = fresh(lang);
    if (hit) { setLabels(hit); return; }
    let alive = true;
    load(lang).then((l) => { if (alive) setLabels(l); });
    return () => { alive = false; };
  }, [lang]);

  return labels;
}

/** နာမည် တစ်ခုချင်း — ဘာသာပြန် ရှိလျှင် ပြန်၊ မရှိလျှင် မူရင်း */
export const nameLabel = (labels, name) => (labels && labels[name]) || name;
