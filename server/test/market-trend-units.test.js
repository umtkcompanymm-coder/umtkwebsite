// ============================================================
// 📈 ဈေးလမ်းကြောင်း (trend) — ယူနစ် (သိန်း/သန်း/ကုဋေ) ဖြင့် ထည့်သော်လည်း တူညီသော ရလဒ်
//
// နောက်ခံ — Admin ဖောင်များ (ကြော်ငြာဈေး · အိမ်ခြံမြေဈေး/ငှားဈေး) တွင် ယူနစ် ရွေးနိုင်စနစ်
// ထည့်ပြီးနောက် ဈေးလမ်းကြောင်း (prev_price · change_pct · alert) သည် ရွေးထားသည့် ယူနစ်ကြောင့်
// **လုံးဝ မပြောင်းလဲရ**။ client က "ဂဏန်း + ယူနစ်" → ကျပ် (base) သို့ ပြောင်းပြီးမှ ပို့သည် —
// ဤ test က ထို စည်းမျဉ်းကို API အဆင့်မှ (တကယ့် DB ဖြင့်) စစ်သည်။
//
// စစ်ဆေးချက်များ —
//  1) price-history (drawer/chart) တွင် ကျပ် (base) တန်ဖိုး အတိအကျ ပြန်လာသည် (server က ပြန်မချိန်)
//  2) ယူနစ်အမျိုးမျိုးဖြင့် ထည့်သော တူညီသော တန်ဖိုးများ → prev_price/change_pct/alert တူညီသည်
//  3) price_alert_pct threshold ကျော်လွန်လျှင် alert up/down မှန်ကန်သည်
// ============================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  setupTestDb, dropTestDb, startTestServer, stopNewestTestServer, request, login,
} from './helpers.js';

// ⚠️ keep-in-sync — client/src/components/Labels.jsx ၏ KYAT_UNITS အချိုးများ
// (Admin ဖောင်တွင် "ဂဏန်း + ယူနစ်" ရိုက်လျှင် client က ဤအချိုးဖြင့် ကျပ် ပြောင်းပို့သည်)
const UNIT_FACTOR = { kyat: 1, lakh: 1e5, million: 1e6, crore: 1e7 };
const enterPrice = (value, unit) => Math.round(Number(value) * UNIT_FACTOR[unit]);

let port;
let adminCookie;
let adminCsrf;
const uid = String(Date.now()).slice(-6);

const api = (pathname, opts = {}) => request(port, pathname, {
  ...opts, cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
});

// ဈေးလမ်းကြောင်း စမ်းသပ်ရန် အိမ်ခြံမြေ တစ်ခု (lot_no ဖြင့် သီးခြားခွဲထားသည်)
async function createProperty(lot, price = 100000000) {
  const r = await api('/api/properties', {
    method: 'POST',
    body: {
      title: `Trend test ${lot}`, type: 'land', status: 'available', purpose: 'sale',
      region: 'ရန်ကုန်', township: 'လှိုင်သာယာ', ward_village: '(၁) ရပ်ကွက်', lot_no: lot,
      price, currency: 'MMK',
    },
  });
  assert.equal(r.status, 201, `အိမ်ခြံမြေ ဖန်တီး၍ မရ: ${JSON.stringify(r.body)}`);
  return r.body.property.id;
}

async function addAd(propertyId, { ad_id, price, ad_date, website = 'imyanmarhouse.com' }) {
  const r = await api('/api/ads', {
    method: 'POST',
    body: { property_id: propertyId, ad_id, ad_website: website, agent_name: 'Trend Agent', price, currency: 'MMK', ad_date },
  });
  assert.equal(r.status, 201, `ကြော်ငြာ ထည့်၍ မရ: ${JSON.stringify(r.body)}`);
  return r.body.ad;
}

// market endpoint မှ ထို lot ၏ **နောက်ဆုံး** ကြော်ငြာ row (ad_date DESC)
async function marketRow(lot) {
  const r = await api(`/api/ads/market?lot=${encodeURIComponent(lot)}`);
  assert.equal(r.status, 200);
  assert.ok(r.body.items.length >= 1, `market row မတွေ့ပါ (lot: ${lot})`);
  return r.body.items[0];
}

describe('ဈေးလမ်းကြောင်း (trend) — ယူနစ် မခွဲခြား', () => {
  let propUnits;  // သိန်း/ကုဋေ ဖြင့် ထည့်ထားသော အိမ်ခြံမြေ
  let propKyat;   // ထပ်တူ တန်ဖိုးများကို ကျပ် ဖြင့် တိုက်ရိုက် ထည့်ထားသော control

  before(async () => {
    await setupTestDb();
    port = await startTestServer();
    const a = await login(port, 'admin', 'admin123');
    adminCookie = a.cookie;
    adminCsrf = a.csrf;
  });

  after(async () => {
    await stopNewestTestServer();
    await dropTestDb();
  });

  it('သိန်း/ကုဋေ ဖြင့် ထည့်သော်လည်း price-history တွင် ကျပ် (base) တန်ဖိုး အတိအကျ ပြန်လာသည်', async () => {
    const lot = `TR-${uid}-A`;
    propUnits = await createProperty(lot);
    // "15000 သိန်း" ရိုက်သည် → client က 1,500,000,000 ကျပ် ပို့သည်
    await addAd(propUnits, { ad_id: `${uid}-A1`, price: enterPrice(15000, 'lakh'), ad_date: '2026-02-01' });
    // "180 ကုဋေ" ရိုက်သည် → client က 1,800,000,000 ကျပ် ပို့သည်
    await addAd(propUnits, { ad_id: `${uid}-A2`, price: enterPrice(180, 'crore'), ad_date: '2026-02-05' });

    const hist = await api(`/api/ads/price-history/${propUnits}`);
    assert.equal(hist.status, 200);
    const adPrices = hist.body.items.filter((i) => i.kind === 'ad').map((i) => Number(i.price)).sort((x, y) => x - y);
    assert.deepEqual(adPrices, [1500000000, 1800000000], 'ကျပ် (base) တန်ဖိုး အတိအကျ ရှိရမည် — server က ယူနစ် ပြန်မချိန်ရ');
  });

  it('change % · prev_price · alert သည် ယူနစ်ကြောင့် မပြောင်းလဲ (သိန်း+ကုဋေ vs ကျပ် သီးသန့်)', async () => {
    // control — ထပ်တူ တန်ဖိုးများကို ကျပ် ဖြင့် တိုက်ရိုက် ထည့်သည် (user က ကျပ် ရွေးထားသည့်အခါ)
    propKyat = await createProperty(`TR-${uid}-B`);
    await addAd(propKyat, { ad_id: `${uid}-B1`, price: 1500000000, ad_date: '2026-02-01' });
    await addAd(propKyat, { ad_id: `${uid}-B2`, price: 1800000000, ad_date: '2026-02-05' });

    const mUnits = await marketRow(`TR-${uid}-A`);
    const mKyat = await marketRow(`TR-${uid}-B`);

    // ⚠️ pg က numeric ကော်လံကို string အဖြစ် ပြန်သည် ('1800000000.00') — Number() ဖြင့် နှိုင်းယှဉ်ရမည်
    assert.equal(Number(mUnits.price), 1800000000);
    assert.equal(Number(mUnits.prev_price), 1500000000);
    assert.equal(mUnits.change_pct, 20, '(1.8B − 1.5B) / 1.5B = +20%');
    // ⚠️ အဓိက စစ်ဆေးချက် — ထည့်သည့် ယူနစ် မတူလည်း ရလဒ် တူညီရမည်
    assert.equal(Number(mKyat.price), Number(mUnits.price));
    assert.equal(Number(mKyat.prev_price), Number(mUnits.prev_price));
    assert.equal(mKyat.change_pct, mUnits.change_pct);
    assert.equal(mKyat.alert, mUnits.alert);
  });

  it('ဈေးကျသွားလျှင် change_pct အနုတ် · alert = down (threshold ကျော်လွန်)', async () => {
    // "150 ကုဋေ" (1.5B) — 1.8B မှ ပြန်ကျ → −16.7% → threshold (default 10) ကျော် → down
    await addAd(propUnits, { ad_id: `${uid}-A3`, price: enterPrice(150, 'crore'), ad_date: '2026-02-10' });
    const m = await marketRow(`TR-${uid}-A`);
    assert.equal(Number(m.price), 1500000000);
    assert.equal(Number(m.prev_price), 1800000000);
    assert.equal(m.change_pct, -16.7);
    assert.equal(m.alert, 'down');
  });

  it('threshold အောက် ပြောင်းလဲမှုတွင် alert မတက် (10% အောက်)', async () => {
    // "15450 သိန်း" (1,545,000,000) — 1.5B မှ +3% သာ → alert မရှိရ
    await addAd(propUnits, { ad_id: `${uid}-A4`, price: enterPrice(15450, 'lakh'), ad_date: '2026-02-15' });
    const m = await marketRow(`TR-${uid}-A`);
    assert.equal(Number(m.price), 1545000000);
    assert.equal(m.change_pct, 3);
    assert.equal(m.alert, null, 'threshold (10%) အောက် — alert မဖြစ်ရ');
  });

  // ⭐ အဓိက — user က အိမ်ခြံမြေဖောင်ထဲ (Online ကြော်ငြာမှတ်တမ်း) မှ ယူနစ်ရွေးပြီး ရိုက်သည့်လမ်းကြောင်း
  it('အိမ်ခြံမြေဖောင်၏ ကြော်ငြာ row (ads[]) မှ လာသည့် ဈေးသည် trend တွင် ကျပ် (base) ဖြင့် မှတ်တမ်းဝင်သည်', async () => {
    const lot = `TR-${uid}-C`;
    const pid = await createProperty(lot);
    // form က "သိန်း" ဖြင့် ရိုက်သည့် ဂဏန်းများကို ကျပ် ပြောင်းပြီး ad_price အဖြစ် ပို့သည်
    // ad_unit သည်လည်း ပါလာသည် — ဒါပေမယ့် ပြသရန်သာ (DB တွင် မသိမ်းရ)
    const r = await api(`/api/properties/${pid}`, {
      method: 'PUT',
      body: {
        ads: [
          { ad_id: `${uid}-C1`, ad_website: 'imyanmarhouse.com', ad_date: '2026-03-01', ad_price: String(enterPrice(15000, 'lakh')), ad_currency: 'MMK', ad_unit: 'lakh' },
          { ad_id: `${uid}-C2`, ad_website: 'imyanmarhouse.com', ad_date: '2026-03-05', ad_price: String(enterPrice(18000, 'lakh')), ad_currency: 'MMK', ad_unit: 'lakh' },
        ],
      },
    });
    assert.equal(r.status, 200, `အိမ်ခြံမြေ သိမ်း၍ မရ: ${JSON.stringify(r.body)}`);

    const m = await marketRow(lot);
    assert.equal(Number(m.price), 1800000000, 'form မှ ပို့သည့် ကျပ် တန်ဖိုး အတိအကျ');
    assert.equal(Number(m.prev_price), 1500000000);
    assert.equal(m.change_pct, 20);
    assert.equal(m.alert, 'up', '1.8B vs 1.5B = +20% → threshold (10%) ကျော် → alert up');

    // ယူနစ် (ad_unit) သည် input/ပြသမှုအတွက်သာ — DB/API တွင် လုံးဝ မပါရ
    const ads = await api(`/api/ads?property_id=${pid}`);
    assert.equal(ads.status, 200);
    assert.equal(ads.body.items.length, 2);
    assert.ok(ads.body.items.every((a) => a.ad_unit === undefined), 'ad_unit သည် DB တွင် မသိမ်းရ — ယူနစ်လိုက် သိမ်းလျှင် နှိုင်းယှဉ်မှု မှားမည်');
    const stored = ads.body.items.map((a) => Number(a.price)).sort((x, y) => x - y);
    assert.deepEqual(stored, [1500000000, 1800000000]);
  });

  it('ကြော်ငြာဈေး မထည့်လျှင် အိမ်ခြံမြေဈေး (ကျပ်) ကို အစားထိုးသုံးသည် — ယူနစ်ဖြင့် မြှောက်ခြင်း မရှိရ', async () => {
    const lot = `TR-${uid}-D`;
    const pid = await createProperty(lot, 1500000000);
    const r = await api(`/api/properties/${pid}`, {
      method: 'PUT',
      body: { ads: [{ ad_id: `${uid}-D1`, ad_website: 'imyanmarhouse.com', ad_date: '2026-03-01', ad_price: '', ad_currency: 'MMK', ad_unit: 'crore' }] },
    });
    assert.equal(r.status, 200, `အိမ်ခြံမြေ သိမ်း၍ မရ: ${JSON.stringify(r.body)}`);
    const m = await marketRow(lot);
    assert.equal(Number(m.price), 1500000000, 'ကြော်ငြာဈေး မထည့်လျှင် အိမ်ခြံမြေဈေး (ကျပ်) အတိုင်း — ယူနစ်ဖြင့် မြှောက်ခြင်း မရှိရ');
  });
});
