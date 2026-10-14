// ============================================================
//  💰 ကော်မရှင် — ယူနစ် + % တွက်ချက်မှု ချိတ်ဆက်မှု (wiring) guard
//
//  တောင်းဆိုချက် (2026-10-01):
//   ① ကော်မရှင် ပမာဏတွင် Unit (ကျပ်/သိန်း) ပါရမည်
//   ② % ရိုက်လျှင် ကော်မရှင် ပမာဏ အလိုအလျောက် ချိန်၍ **မှတ်တမ်း ပြတာတွင်ပါ** ထို တန်ဖိုး ပေါ်ရမည်
//
//  ဤ test က — ရောင်း/ငှားမှု မှတ်တမ်း မော်ဒယ် နှစ်ခု (Transactions ထည့်/ပြင် · PropertyDetail ထည့်)
//  အားလုံး **တူညီသော CommissionFields** ကိုသာ သုံးကြောင်း (တစ်နေရာ လွဲကျန်လျှင်
//  % တွက်ချက်မှု ပြန်ပျက်မည်) + ပြသရာတွင် ငွေကြေး (tx.currency) ကို ပါ ပေးကြောင်း ကာသည်။
//  (moneyUnitRowLayout.test.js · transactionMediaAttach.test.js နည်းတူ — source ကို text အဖြစ် စစ်သည်။)
// ============================================================
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
// မှတ်ချက် (/* … */ · // …) ကို ဖယ်သည် — မှတ်ချက်ထဲက တူညီသည့် စာသားများ စစ်ဆေးမှုကို မလွဲစေရ
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

const TRANSACTIONS = stripComments(read('pages/admin/Transactions.jsx'));
const PROPERTY_DETAIL = stripComments(read('pages/admin/PropertyDetail.jsx'));
const AGENT_DETAIL = stripComments(read('pages/admin/AgentDetail.jsx'));
// 🧾 မှတ်တမ်း အသေးစိတ် modal — Transactions.jsx မှ ခွဲထုတ်ပြီး (Detail နှစ်နေရာလုံး မျှသုံး)
const TX_DETAIL_MODAL = stripComments(read('components/TransactionDetailModal.jsx'));
// 📜 2026-10-13 — Transactions ဇယားသည် အိမ်ခြံမြေ အလိုက် စုကာ မှတ်တမ်း တစ်ခုချင်း၏
// ကော်မရှင် ကော်လံကို ဖယ်လိုက်သဖြင့် (History modal တွင် ပြ) — ထို component ကိုပါ စစ်သည်
const TX_HISTORY = stripComments(read('components/PropertyTransactionHistory.jsx'));
const FIELDS = read('components/CommissionFields.jsx');

describe('ကော်မရှင် — ယူနစ်နှင့် % တွက်ချက်မှု (wiring)', () => {
  test('💱 CommissionFields ကို ဖောင် နှစ်ခုလုံး (မှတ်တမ်း ထည့်/ပြင် · အိမ်ခြံမြေ detail) သုံးသည်', () => {
    for (const [name, src] of [['Transactions.jsx', TRANSACTIONS], ['PropertyDetail.jsx', PROPERTY_DETAIL]]) {
      expect(src, `${name} — CommissionFields ကို import မလုပ်ပါ`).toMatch(/import CommissionFields from '\.\.\/\.\.\/components\/CommissionFields\.jsx';/);
      expect(src, `${name} — <CommissionFields> ကို မသုံးပါ`).toMatch(/<CommissionFields\b/);
    }
  });

  test('🚫 ကော်မရှင်/ကော်မရှင် % ကို စာမျက်နှာများတွင် ထပ်ပွား မရေးရ (တစ်နေရာတည်း တွက်ရမည်)', () => {
    for (const [name, src] of [['Transactions.jsx', TRANSACTIONS], ['PropertyDetail.jsx', PROPERTY_DETAIL]]) {
      // ယခင် ရိုးရိုး input များ — ပြန်ပေါ်လာလျှင် % တွက်ချက်မှု ပြန်ပျက်မည်
      expect(src, `${name} — ကော်မရှင် ပမာဏ ရိုးရိုး input ပြန်ပေါ်နေသည်`).not.toMatch(/value=\{form\.commission\}/);
      expect(src, `${name} — ကော်မရှင် % ရိုးရိုး input ပြန်ပေါ်နေသည်`).not.toMatch(/value=\{form\.commission_pct\}/);
    }
    // ပမာဏ+ယူနစ်+% — အားလုံး CommissionFields တွင်သာ
    expect(FIELDS).toMatch(/MoneyInput/);
    expect(FIELDS).toMatch(/KYAT_UNITS/);
    expect(FIELDS).toMatch(/commissionFromPct/);
  });

  test('🧮 % နှင့် ပမာဏ နှစ်လမ်းသွား — component တွင် onPctChange/onAmountChange ရှိသည်', () => {
    // % ရိုက်ချိန် ပမာဏ ချိန် · ပမာဏ ရိုက်ချိန် % ချိန် (lib/commission.js — pure)
    expect(FIELDS).toMatch(/const onPctChange = \(v\) => \{/);
    expect(FIELDS).toMatch(/const onAmountChange = \(shown\) => \{/);
    expect(FIELDS).toMatch(/pctFromCommission\(priceNum, kyat\)/);
  });

  test('👁 ငွေကြေး MMK မဟုတ်လျှင် ယူနစ် မပြ (USD/THB — ယူနစ် မရှိ)', () => {
    expect(FIELDS).toMatch(/const unitSafe = isMmk \? unit : 'kyat';/);
    expect(FIELDS).toMatch(/\{isMmk && \(/);
  });

  test('📋 မှတ်တမ်း ပြသရာတွင်ပါ ပမာဏ မှန် — ငွေကြေးဖြင့် (fmtNum(..., currency))', () => {
    // ယခင် — fmtNum(tx.commission) သီးသန့် ဖြစ်သဖြင့် MMK မဟုတ်သည့် deal များပါ "သိန်း" ဖြင့် ပြခဲ့သည်
    // 📜 Transactions ဇယားတွင် မှတ်တမ်း တစ်ခုချင်း ကော်လံ မရှိတော့ — History modal တွင် ပြသည်
    expect(TX_HISTORY).toMatch(/fmtNum\(tx\.commission, tx\.currency\)/);
    expect(TX_DETAIL_MODAL).toMatch(/fmtNum\(t\.commission, t\.currency\)/);
    expect(PROPERTY_DETAIL).toMatch(/fmtNum\(tx\.commission, tx\.currency\)/);
    expect(AGENT_DETAIL).toMatch(/fmtNum\(tr\.commission, tr\.currency\)/);
  });
});
