// i18n runtime bridge guard — hook မဟုတ်သည့် helper များ (Labels.jsx · api.js) ဘာသာပြန်
//
// ဖြစ်ခဲ့ဖူးသည့် အမှား: `areaText/priceText/fmtNum/formatMMKAmount` နှင့် label ဇယား
// (`TYPE_LABELS` …) များသည် React component မဟုတ်သဖြင့် t() မရခဲ့ပါ — ရလဒ်အားဖြင့်
// English/中文 ရွေးထားလျှင်ပင် '3,500 သိန်း' · '2,400 စတုရန်းပေ' · 'အနောက်' စသည့်
// မြန်မာစာ ကျန်နေခဲ့သည်။ ဤစမ်းသပ်မှုက အလွှာ ၃ ခုကို ကာကွယ်သည်:
//   ၁။ Provider မရှိလျှင် — မူရင်းစာသား (မြန်မာ) လုံးဝ မပြောင်း (test/standalone)
//   ၂။ Provider ရှိပြီး English/中文 ဖြစ်လျှင် — format helper + label ဇယား ဘာသာပြန်
//   ၃။ Provider unmount ဖြစ်လျှင် — bridge မူလ (identity) သို့ ပြန် (test များကြား မကူး)
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, render, waitFor } from '@testing-library/react';
import { LangProvider, useLang } from '../context/LangContext.jsx';
import { T } from './i18nRuntime.js';
import {
  TYPE_LABELS, UNIT_LABELS, PURPOSE_LABELS, FACINGS, labelOptions,
  areaText, priceText, perSqftText, fmtNum,
} from '../components/Labels.jsx';
import { formatMMKAmount, setMoneyUnit } from '../api.js';

let langApi = null;
function Probe() {
  langApi = useLang();
  return null;
}

async function withProvider(lang, fn) {
  localStorage.setItem('site_lang', lang);
  let view;
  await act(async () => {
    // JSX မသုံးပါ — ဤဖိုင် .js ဖြစ်သဖြင့် (lib/ convention) createElement ဖြင့် တည်ဆောက်သည်
    view = render(createElement(LangProvider, null, createElement(Probe)));
  });
  try {
    return await fn(view);
  } finally {
    await act(async () => { view.unmount(); });
  }
}

beforeEach(() => {
  localStorage.clear();
  setMoneyUnit('lakh');
  langApi = null;
});

afterEach(() => {
  localStorage.clear();
});

describe('i18n runtime bridge', () => {
  it('Provider မရှိလျှင် — မူရင်းစာသားကိုပင် ပြန်သည် (မြန်မာ default မထိ)', () => {
    expect(T('သိန်း')).toBe('သိန်း');
    expect(perSqftText(1291667)).toBe('12.92 သိန်း');
    expect(formatMMKAmount(3500 * 100000)).toBe('3,500 သိန်း');
    expect(TYPE_LABELS.land).toBe('မြေကွက်');
    expect(UNIT_LABELS.sqft).toBe('စတုရန်းပေ');
  });

  it('English — format helper များနှင့် label ဇယားများ ဘာသာပြန် (မြန်မာစာ မကျန်)', async () => {
    await withProvider('en', async () => {
      // dictionary သည် lazy chunk — ဆွဲပြီးသည်အထိ စောင့်ရန်
      // ⚠️ 'သိန်း' သည် site dict (eager) ထဲ ရောက်သွားပြီး ဖြင့်ချက်ချင်း အောင်သည် —
      //    lazy dict ကို စောင့်ရန် assert လုပ်မည့် key ကိုပင် စောင့်ရမည် (စတုရန်းပေ → sq ft)
      await waitFor(() => expect(T('စတုရန်းပေ')).toBe('sq ft'));
      expect(T('သိန်း')).toBe('Lakh');

      // ၁။ ငွေယူနစ် (api.js — hook မရသည့် ဖိုင်)
      expect(formatMMKAmount(3500 * 100000)).toBe('3,500 Lakh');
      expect(perSqftText(1291667)).toBe('12.92 Lakh');
      expect(fmtNum(3500 * 100000)).toBe('3,500 Lakh');

      // ၂။ label ဇယား — ဖတ်ချိန်တွင် ဘာသာပြန် (key များ မထိ)
      expect(TYPE_LABELS.land).toBe('Land');
      expect(PURPOSE_LABELS.sale).toBe('For Sale');
      expect(UNIT_LABELS.sqft).toBe('sq ft');
      expect(Object.keys(TYPE_LABELS)).toContain('land');

      // ၃။ ရွေးချယ်စရာ array — value က မြန်မာမူရင်း (DB တန်ဖိုး) ကျန်၊ label သာ ဘာသာပြန်
      const opts = labelOptions(FACINGS);
      expect(opts[0].value).toBe('တောင်');
      expect(opts[0].label).toBe('South');

      // ၄။ ဧရိယာ စာသား (ယူနစ် ဘာသာပြန်)
      expect(areaText({ area_value: 2400, area_unit: 'sqft' })).toBe('2,400 sq ft');
      // ၅။ အလျား × အနံ — ထည့်သွင်းစဉ် (40 → အလျား · 60 → အနံ) အတိုင်း ပြရမည်
      // (ယခင် — အနံ × အလျား ဟု ပြနေသဖြင့် 40×60 ထည့်ရာ 60×40 ပြခဲ့သည် — 2026-10-01)
      // (unit word — ဘာသာပြန် လိုက်ပြောင်းသဖြင့် ဂဏနး အစဉ်ကိုသာ စစ်သည်)
      expect(areaText({ dim_length: 40, dim_width: 60 })).toMatch(/^40×60 /);
      expect(priceText({ price: 35 * 100000 * 100, currency: 'MMK' })).toBe('3,500 Lakh');
      expect(priceText({ rent_price: 1200000, purpose: 'rent', currency: 'MMK' })).toBe('12 Lakh /mo');
    });
  });

  it('中文 — ဘာသာပြန် ရှိသည့် key များ 中文၊ မရှိသေးသည့် key က English သို့ ဆက် (မြန်မာ ပြန်မဖြစ်)', async () => {
    await withProvider('zh', async () => {
      // ⚠️ EN test ကဲ့သို့ — 'သိန်း' သည် site dict ထဲ ချက်ချင်း အောင်သဖြင့်
      //    lazy ZH dict ကို တောင် (南) ဖြင့် စောင့်သည်
      await waitFor(() => expect(T('တောင်')).toBe('南'));
      expect(T('သိန်း')).toBe('十万');
      expect(T('ဧက')).toBe('英亩');
      // zh မရှိသေးသည့် key → English fallback (မြန်မာမူရင်း ပြန်မဖြစ်ရ)
      expect(labelOptions(FACINGS)[0].label).toBe('南');
    });
  });

  it('Provider unmount လျှင် bridge မူလသို့ ပြန် (တစ်ခြား test/နေရာ မကူး)', async () => {
    await withProvider('en', async () => {
      await waitFor(() => expect(T('သိန်း')).toBe('Lakh'));
    });
    expect(T('သိန်း')).toBe('သိန်း');
    expect(TYPE_LABELS.land).toBe('မြေကွက်');
  });

  it('useLang() — provider ရှိလျှင် တကယ့် t() ရသည် (bridge နှင့် တူညီသော ရလဒ်)', async () => {
    await withProvider('en', async () => {
      await waitFor(() => expect(langApi?.t('သိန်း')).toBe('Lakh'));
      expect(langApi.t('ဧက')).toBe('acres');
    });
  });
});
