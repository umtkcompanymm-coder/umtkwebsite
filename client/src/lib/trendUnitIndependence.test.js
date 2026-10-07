// ============================================================
// 📈 ဈေးလမ်းကြောင်း (trend) UI — ငွေယူနစ် (သိန်း/သန်း/ကုဋေ) ရွေးချယ်မှုနှင့် ကင်းကွာသည်
//
// နောက်ခံ — Admin ဖောင်များတွင် ဈေးနှုန်းကို "ဂဏန်း + ယူနစ်" ဖြင့် ရိုက်နိုင်စနစ် ထည့်ပြီးနောက်
// ဈေးလမ်းကြောင်း (▲/▼ % · alert · chart · timeline) သည် ရွေးထားသည့် ယူနစ်ကြောင့်
// **လုံးဝ မပြောင်းလဲရ**။ ဤ test သည် client ကုဒ်တွင် ထို စည်းမျဉ်း ရှိနေကြောင်း စစ်သည် —
// (ယူနစ်အလိုက် ဈေးကို ပြန်စားခြင်း · trend % ကို ယူနစ်ဖြင့် တွက်ခြင်း မရှိရ)
// ============================================================
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { kyatToUnit, unitToKyat } from '../components/Labels.jsx';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// ဈေးကွက်စောင့်ကြည့် (trend UI အားလုံး ဤဖိုင်တွင်) — AddAdModal က export မလုပ်သဖြင့် source ကို စစ်သည်
const MARKET_WATCH = fs.readFileSync(path.join(__dirname, '..', 'pages', 'admin', 'MarketWatch.jsx'), 'utf8');
const MW_LINES = MARKET_WATCH.split('\n');

describe('ဈေးလမ်းကြောင်း UI — ယူနစ် မခွဲခြား', () => {
  test('trend % သည် API မှ လာသည့် ဈေးနှစ်ခုကိုသာ စားသည် — ယူနစ်အချိုး မပါရ', () => {
    // (curr − prev) / prev — ads[] နှစ်ခု၏ တကယ့် ကျပ် တန်ဖိုးများ
    expect(MARKET_WATCH).toMatch(/_change_pct = Math\.round\(\(\(curr - prev\) \/ prev\)/);
    // ယူနစ်ပြောင်းမှု (KYAT_UNITS/kyatUnitFactor/unitToKyat/kyatToUnit) သည် trend တွက်ချက်မှုထဲ မပါရ
    const trendLines = MW_LINES.filter((l) => /change_pct/.test(l));
    expect(trendLines.length).toBeGreaterThan(0);
    for (const l of trendLines) {
      expect(l, `trend % တွက်ချက်မှုထဲ ယူနစ်အချိုး ပါဝင်နေသည်: ${l.trim()}`)
        .not.toMatch(/kyatUnitFactor|unitToKyat|kyatToUnit|KYAT_UNITS|100000|1e5|1e7/);
    }
  });

  test('chart/sparkline သည် API ဈေးတန်ဖိုးများကို တိုက်ရိုက် သုံးသည် (ယူနစ်ဖြင့် ပြန်စားထားခြင်း မရှိရ)', () => {
    // sparkline ဈေးလိုင်း · drawer chart data — နှစ်ခုလုံး ads[].price (base ကျပ်) မှ တိုက်ရိုက်
    expect(MARKET_WATCH).toMatch(/const prices = g\.ads\.filter\(\(a\) => a\.price != null && a\.price > 0\)\.map\(\(a\) => Number\(a\.price\)\);/);
    expect(MARKET_WATCH).toMatch(/const chartData = view\.ads\.map/);
    expect(MARKET_WATCH).toMatch(/<Sparkline prices=\{prices\}/);
    // chart ၏ dataKey သည် 'price' (base) — ယူနစ်အလိုက် ပြောင်းထားသော ကော်လံ မဟုတ်ရ
    expect(MARKET_WATCH).toMatch(/dataKey="price"/);
  });

  test('ပြသမှုသာ ယူနစ်ပြောင်းသည် — fmtNum (Settings money_unit) ဖြင့်သာ', () => {
    // YAxis tick · tooltip — တန်ဖိုးကို မပြောင်းဘဲ ပြသစာသားသာ ယူနစ်လိုက် ပြောင်းသည်
    expect(MARKET_WATCH).toMatch(/tickFormatter=\{\(v\) => fmtNum\(v, 'MMK'\)\}/);
    expect(MARKET_WATCH).toMatch(/fmtNum\(v, item\?\.payload\?\.cur \|\| 'MMK'\)/);
    // timeline · alert chip များလည်း fmtNum ဖြင့်သာ
    expect(MARKET_WATCH).toMatch(/\{a\.price != null \? fmtNum\(a\.price, a\.currency\) : '—'\}/);
    expect(MARKET_WATCH).toMatch(/fmtNum\(a\.price, a\.currency\)/);
  });

  test('alert (▲/▼) သည် ယူနစ်နှင့် မသက်ဆိုင် — server ၏ change_pct/alert ကို တိုက်ရိုက် သုံးသည်', () => {
    // alert list — server က တွက်ပေးသော change_pct + alert (threshold နှင့် နှိုင်းယှဉ်ပြီးသား)
    expect(MARKET_WATCH).toMatch(/const alerts = \[\];/);
    expect(MARKET_WATCH).toMatch(/if \(!r\.alert \|\| r\.price == null\) continue;/);
    expect(MARKET_WATCH).toMatch(/Math\.abs\(r\.change_pct\)/);
    // badge သည် _change_pct (ဈေးနှစ်ခုမှ တွက်ထားသည်) — ယူနစ်အလိုက် ပြန်မတွက်ရ
    expect(MARKET_WATCH).toMatch(/const lastPct = last \? last\._change_pct : null;/);
  });

  test('ဂဏန်းအရ — ယူနစ် ဘယ်လိုပြောင်းပြောင်း ရာခိုင်နှုန်း တူညီသည်', () => {
    // 1.5B → 1.8B (ကျပ်) = +20%
    const raw = ((1800000000 - 1500000000) / 1500000000) * 100;
    // ပြသယူနစ် သိန်း ဖြင့် တွက်လျှင်လည်း (15000 → 18000) ထပ်တူ +20% ရမည်
    const lakh = ((Number(kyatToUnit(1800000000, 'lakh')) - Number(kyatToUnit(1500000000, 'lakh'))) / Number(kyatToUnit(1500000000, 'lakh'))) * 100;
    expect(raw).toBe(20);
    expect(lakh).toBe(20);
    // ပြောင်းပြန် — ယူနစ်ဖြင့် ရိုက်ထည့်သည့် တန်ဖိုးများလည်း ကျပ် ပြန်ရလျှင် ထပ်တူ
    expect(unitToKyat('18000', 'lakh')).toBe('1800000000');
    // ယူနစ်ဟောင်း (crore) — ရွေးစရာစာရင်းမှ ဖြုတ်ပြီးသော်လည်း ကျန်နေသော တန်ဖိုးများ မှန်ရမည်
    expect(unitToKyat('180', 'crore')).toBe('1800000000');
  });
});
