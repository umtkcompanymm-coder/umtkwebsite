// ============================================================
//  🗺 /properties မြေပုံ data ဆွဲမှု — server load guard (static)
// ------------------------------------------------------------
//  ဘာကာလဲ — 2026-10-15 “Project က Map ကို ပြရင် server မှာဆိုအရမ်းလေးနေတယ်”
//  မြေပုံ data ကို **စာရင်း query ကိုပင်** `limit=500` ဖြင့် ခေါ်ခဲ့သဖြင့် —
//    ① page load တွင် (map မမြင်ရသေးဘဲ) ထို query ထွက်နေသည်
//    ② server က description · polygon · tags · area_* … အပါ ကော်လံ ၄၁ ခု × ၅၀၀ တန်း +
//       တန်းတိုင်း correlated subquery ၃ ခု + COUNT + facet ၄ ခု ကို ပြန်ပေးရသည်
//  ဖြေရှင်းချက် — (1) မြေပုံ viewport နီးမှသာ ဆွဲ (`mapNear` gate) (2) `view=map` ဖြင့်
//  server က marker အတွက် ကော်လံ ၁၇ ခုသာ ပြန်သော **သီးသန့် query** ခေါ် + ၃၀ စက္ကန့် cache။
//
//  ⚠️ ဤ guard သည် **client** wiring ကိုသာ စစ်သည် — server ၏ map view
//     (lean projection · cache · facet မပါ) ကို `server/test/public-map-view.test.js` က
//     တကယ့် API/DB ဖြင့် စစ်သည်။
// ============================================================
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');
const LISTING = '../pages/public/Listing.jsx';

describe('🗺 /properties မြေပုံ data — server load guard', () => {
  const src = read(LISTING);

  it('မြေပုံ data သည် `view=map` ဖြင့်သာ ဆွဲသည် (စာရင်း query ကို 500-row မဆွဲ)', () => {
    // server ၏ map view — lean projection + cache (server/test/public-map-view.test.js)
    expect(src).toContain("new URLSearchParams({ page: 1, limit: 500, view: 'map' })");
    // မြေပုံ data ဆွဲမှု တစ်ခုတည်းသာ `limit=500` သုံးသည် (favorites ကဲ့သို့ အခြား မဟုတ်)
    expect(src.split('limit: 500').length - 1).toBe(1);
  });

  it('မြေပုံ data ကို **mapNear** (viewport နီးမှသာ) gate လုပ်ထားသည်', () => {
    // မြေပုံ မမြင်ရသေးလျှင် query လုံးဝ မထွက် (page load server load လျှော့)
    expect(src).toContain('if (!mapNear) return undefined;');
    // effect deps — filter ပြောင်းလျှင် ပြန်ဆွဲ (mapNear ပါရမည်) · lang — DB ဘာသာပြန် ပြန်ဆွဲ
    expect(src).toContain('[mapNear, q, type, purpose, land_type, doc_type, project_status, township, region, ward, min_price, max_price, lang]');
  });

  it('map section သည် `allMap` ရှိမှသာ render (SiteMap chunk/leaflet ကို ပထမ paint မစောင့်)', () => {
    expect(src).toContain('allMap.length > 0 && (');
    expect(src).toContain('const SiteMap = lazy(');
  });
});
