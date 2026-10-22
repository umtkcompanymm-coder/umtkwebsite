// ============================================================
//  🕘 Reports → Timeline — ဖြစ်ရပ် ဇယားသို့ ဆင်းသည့် (drill-down) wiring guard
// ------------------------------------------------------------
//  ဘာကာလဲ — 2026-10-13 အသုံးပြုသူ တိုင်ချက် — “အဲ့လိုဟာတွေဆို သူနဲ့ သက်ဆိုင်တဲ့
//  အသေးစိတ် အချက်အလက် ဘယ်လိုကြည့်မလဲ? ပြင်ဆင်မှု (၄ ကြိမ်) ရောင်းချမှု (၂ ကြိမ်)
//  ဆိုတွေ့ပေမဲ့ အဲ့မှာ ကလစ်လို့မရနေဘူးလေ။”
//  → Timeline tab ၏ badge/KPI ကတ်/Data သွင်းနေ့ များကို **နှိပ်လို့ရ** ဖြစ်စေပြီး
//    ထို အမျိုးအစား (+အိမ်ခြံမြေ) ဖြစ်ရပ်များသာ ပြသော ဖြစ်ရပ် ဇယားသို့ ဆင်းသည်။
//
//  📌 2026-10-22 ထပ်တိုးချက် — ဇယား badge သည် ယခု **အသေးစိတ် popup** (`openTlDetail`) ဖွင့်သည်
//     (ထို အိမ်ခြံမြေ၏ ပြင်ဆင်မှု/ရောင်း-ငှား/ကြော်ငြာ မှတ်တမ်းများ) — popup ထဲက
//     "ဖြစ်ရပ်ဇယားတွင် ကြည့်ရန်" က `diveTl` ဖြင့် ဇယားသို့ ဆင်းသည်။
//
//  ⚠️ ဤ guard သည် **client** wiring ကိုသာ စစ်သည် — server ၏ kind စစ်ထုတ်မှုကို
//     `server/test/report-timeline-kind.test.js` က တကယ့် API/DB ဖြင့် စစ်သည်။
// ============================================================
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');
const countOf = (src, needle) => src.split(needle).length - 1;

const REPORTS = '../pages/admin/Reports.jsx';
const ADMIN_CSS = '../styles/admin.css';

describe('🕘 Reports → Timeline drill-down — wiring', () => {
  it('kind filter ကို URL param (`tl_kind`) အဖြစ် သိမ်းပြီး API သို့ ပို့သည်', () => {
    const src = read(REPORTS);
    expect(src).toContain("kind: params.get('tl_kind') || ''");
    expect(src).toContain("if (next.kind) p.set('tl_kind', next.kind); else p.delete('tl_kind');");
    expect(src).toContain("if (tlFilter.kind) p.set('kind', tlFilter.kind);");
    // effect deps — kind ပြောင်းလျှင် ပြန်ဆွဲရမည် (မဟုတ်လျှင် နှိပ်လျှင် ဘာမှ မပြောင်း)
    expect(src).toContain('[tab, tlFilter.q, tlFilter.property_id, tlFilter.kind]');
  });

  it('badge · KPI ကတ် · Data သွင်းနေ့ များသည် နှိပ်လို့ရသည် (span သာမက button)', () => {
    const src = read(REPORTS);
    // ဇယား badge ၃ ခု (ပြင်ဆင်မှု · ရောင်း/ငှား · ကြော်ငြာ) + ရက်စွဲ link
    expect(countOf(src, 'badge-btn')).toBeGreaterThanOrEqual(3);
    expect(countOf(src, 'tl-link')).toBeGreaterThanOrEqual(1);
    // ၃ ခုသည် အသေးစိတ် popup ဖွင့်သည် (အရေအတွက် 0 ဖြစ်လည်း နှိပ်လို့ရ — "မှတ်တမ်း မရှိပါ" ပြ)
    expect(src).toContain("openTlDetail(p, 'change')");
    expect(src).toContain("openTlDetail(p, 'deal')");
    expect(src).toContain("openTlDetail(p, 'ad')");
    expect(src).toContain("openTlDetail = async (property, kind)");
    expect(src).toContain('property-timeline?property_id=');
    expect(src).toContain("tr('မှတ်တမ်း မရှိပါ')");
    expect(src).toContain("diveTl({ property_id: String(p.id), kind: 'entry' })");
    // KPI ကတ် (စုစုပေါင်း / ပြင်ဆင်မှုများ / ရောင်း/ငှား) — button + is-on
    expect(countOf(src, 'stat-card-btn')).toBeGreaterThanOrEqual(3);
    expect(src).toContain("diveTl({ property_id: '', kind: 'change' })");
    expect(src).toContain("diveTl({ property_id: '', kind: 'deal' })");
    expect(src).toContain("diveTl({ property_id: '', kind: 'ad' })");
    // ဆင်းသည့် နေရာ — ဖြစ်ရပ် ဇယား
    expect(src).toContain('id="tl-events"');
    expect(src).toContain("document.getElementById('tl-events')?.scrollIntoView");
  });

  it('ထပ် နှိပ် (toggle) လျှင် စစ်ထုတ်မှု ပြန်ဖျက် — patch တစ်ခုလုံး တူမှသာ', () => {
    const src = read(REPORTS);
    expect(src).toContain('const same = Object.entries(patch).every(');
    expect(src).toContain('for (const k of Object.keys(patch)) next[k] = \'\';');
  });

  it('ရောင်း/ငှား ကတ်သည် ရောင်း/ငှား ဖြစ်ရပ် အရေအတွက်ကိုသာ ပြသည် (Data သွင်း မရော)', () => {
    const src = read(REPORTS);
    // ယခင်: (counts.deal || 0) + (counts.entry || 0) — ကတ် နှိပ်၍ စစ်ထုတ်လျှင် မကိုက်
    expect(src).not.toContain('(counts.deal || 0) + (counts.entry || 0)');
    expect(src).toContain("{counts.deal || 0} {tr('ခု')}");
  });

  it('အရေအတွက် (counts) သည် စစ်ထုတ်မှု မလိုက်ရ — server က ပေးသည့် counts ကို ဦးစားပေး', () => {
    const src = read(REPORTS);
    expect(src).toContain('const counts = tlData?.counts || events.reduce(');
    // စစ်ထုတ်ထားချိန် စစ် (chip) + ရှင်းမည် ခလုတ် ရှိရမည်
    expect(src).toContain('{filtered && (');
    expect(src).toContain("onClick={() => diveTl({ kind: '', property_id: '' })}");
  });

  it('CSS — clickable badge/ကတ်/link ၏ ပုံစံ သတ်မှတ်ထားသည် (UA button style ဖျက်)', () => {
    const css = read(ADMIN_CSS);
    for (const sel of ['.badge-btn {', '.badge-btn:hover', '.badge-btn.is-on', '.tl-link {', '.stat-card-btn {']) {
      expect(css, `${sel} လိုသည်`).toContain(sel);
    }
    // button သည် font/align ကို အမွေမခံသဖြင့် inherit လုပ်ရမည် — မဟုတ်လျှင် စာလုံး ကွဲ
    expect(css).toContain('font: inherit');
  });
});
