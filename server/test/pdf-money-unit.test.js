// ============================================================
//  PDF/Excel ငွေပမာဏ ယူနစ် (server — lib/pdf.js fmtMoney)
//
//  Admin ဆက်တင် money_unit ကို client (api.js formatMMKAmount) နှင့် server (pdf.js fmtMoney)
//  နှစ်ဖက်လုံး တူညီစွာ ဖတ်သည် — ထို့ကြောင့် PDF/Excel နှင့် မျက်နှာပြင် စာသား မကွဲရ။
//
//  ယူနစ် — 'lakh' (သိန်း) / 'kyat' (ကျပ် အလုံးစုံ)။
//  ⚠️ ဆက်တင်ဟောင်း ('million'/'crore' = သန်း/ကုဋေ) ကျန်နေလျှင် သိန်း အဖြစ်သာ ပြရမည်
//     (သန်း/ကုဋေ ကို ဖြုတ်ပြီး — သို့သော် တန်ဖိုး ယူနစ် မှားပြီး မပြရ)။
// ============================================================
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { fmtMoney } from '../src/lib/pdf.js';

describe('PDF/Excel — ငွေပမာဏ ယူနစ် (fmtMoney)', () => {
  it('lakh (မူလ) — 1e5 အထက် သိန်း အဖြစ် · သိန်း ၁ အောက် ကျပ် အတိုင်း', () => {
    assert.equal(fmtMoney(1930000000, 'MMK', 'lakh'), '19,300 သိန်း');
    assert.equal(fmtMoney(40000, 'MMK', 'lakh'), '40,000');
    // default သည် lakh — parameter မပေးလျှင်လည်း ထပ်တူ
    assert.equal(fmtMoney(1930000000, 'MMK'), '19,300 သိန်း');
  });

  it('kyat — ကော်မာဖြင့် အလုံးစုံ ကျပ်', () => {
    assert.equal(fmtMoney(1930000000, 'MMK', 'kyat'), '1,930,000,000');
    assert.equal(fmtMoney(5000, 'MMK', 'kyat'), '5,000');
  });

  it("ဆက်တင်ဟောင်း ('million'/'crore') — သိန်း အဖြစ်သာ (သန်း/ကုဋေ မပြတော့)", () => {
    assert.equal(fmtMoney(1930000000, 'MMK', 'million'), '19,300 သိန်း');
    assert.equal(fmtMoney(1930000000, 'MMK', 'crore'), '19,300 သိန်း');
  });

  it('ငွေကြေး အခြား — သင်္ကေတ ရှေ့ထား · MMK ယူနစ် တွက်ချက်မှု မထိ', () => {
    assert.equal(fmtMoney(50000, 'USD', 'kyat'), '$ 50,000');
    assert.equal(fmtMoney(50000, 'THB', 'lakh'), '฿ 50,000');
    // တန်ဖိုး မရှိ/မမှန် → dash (ယခင်အတိုင်း)
    assert.equal(fmtMoney(null, 'MMK', 'lakh'), '—');
    assert.equal(fmtMoney('', 'MMK', 'kyat'), '—');
  });
});
