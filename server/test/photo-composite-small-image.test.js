// ============================================================
//  Photo watermark composite guard — ပုံအသေးတွင် overlay (logo/strip) က base ထက်
//  ကြီးနေလျှင် sharp က "Image to composite must have same dimensions or smaller"
//  ဖြင့် ပျက်သည် → `/api/public/download-photo` 500 ပြန် (watermark မပါဘဲ မ ကျွေး)။
//
//  စစ်သည့်အချက် —
//    (၁) guard self-check — ကြီးနေသော composite ကို fit မလုပ်ဘဲ ပေါင်းလျှင် sharp တကယ် ပျက်ကြောင်း
//    (၂) `fitCompositesToBase()` က overlay ကို base အတွင်း ချုံ့ပြီး left/top ကို ချည့်ကြောင်း
//    (၃) `buildPhotoDownloadComposites()` ရလဒ်ကို ပုံအသေး (at 1×1, 24×18, 64×40) ပေါ် တကယ်
//        composite လုပ်နိုင်ကြောင်း (500 မ ဖြစ်ကြောင်း)
//    (၄) ပုံကြီး (1200×800) တွင် layout မပြောင်းကြောင်း — logo အောက်ဘက်/အပေါ်ဘက် အနေအထား မူလအတိုင်း
// ============================================================
import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import {
  buildPhotoDownloadComposites,
  buildPhotoWatermarkComposite,
  fitCompositesToBase,
} from '../src/lib/images.js';
import { pool } from '../src/db.js';

// DB pool ကို ပိတ် — logo မရလျှင် null/[] ပြန်သည့် လမ်းကြောင်းသာ စမ်းသည်
after(async () => { await pool.end().catch(() => {}); });

const png = (w, h, bg = '#1e6fd9') =>
  sharp({ create: { width: w, height: h, channels: 4, background: bg } }).png().toBuffer();

/** overlay တစ်ခုချင်းစီ base အတွင်း ရှိကြောင်း (sharp ၏ rule အတိအကျ) */
async function assertInside(composites, meta) {
  assert.ok(composites.length > 0, 'composite အနည်းဆုံး တစ်ခု ရှိရမည်');
  for (const c of composites) {
    const m = await sharp(c.input).metadata();
    assert.ok(m.width <= meta.width,
      `overlay width ${m.width} > base ${meta.width} (left=${c.left}) — sharp ပျက်မည်`);
    assert.ok(m.height <= meta.height,
      `overlay height ${m.height} > base ${meta.height} (top=${c.top}) — sharp ပျက်မည်`);
    assert.ok(c.left >= 0 && c.left + m.width <= meta.width, `left ${c.left} က base ပြင်ပ ကျော်`);
    assert.ok(c.top >= 0 && c.top + m.height <= meta.height, `top ${c.top} က base ပြင်ပ ကျော်`);
  }
}

describe('photo watermark composite — ပုံအသေး မပျက်စေရ guard', () => {
  it('guard self-check — fit မလုပ်ထားသော ကြီးနေသည့် overlay ကို sharp က ငြင်းသည်', async () => {
    const base = await png(40, 30);
    const overlay = await png(400, 200);
    await assert.rejects(
      () => sharp(base).composite([{ input: overlay, left: 0, top: 0 }]).toBuffer(),
      /same dimensions or smaller/i,
      'ဤ bug အတန်းအစားကို ဤ guard က ဖမ်းနိုင်ရမည် (sharp က မငြင်းလျှင် guard က ဘာမှ မစစ်နိုင်)'
    );
  });

  it('fitCompositesToBase — overlay ကို base အတွင်း ချုံ့ပြီး left/top ကို ချည့်သည်', async () => {
    const meta = { width: 40, height: 30 };
    const fitted = await fitCompositesToBase([{ input: await png(400, 200), left: 999, top: 999 }], meta);
    await assertInside(fitted, meta);
    const out = await sharp(await png(40, 30)).composite(fitted).toBuffer();
    assert.ok(out.length > 0, 'ချုံ့ပြီးနောက် composite အောင် ရမည်');
  });

  it('buildPhotoDownloadComposites — ပုံအသေး ၃ မျိုးတွင် composite အောင် (500 မ ဖြစ်)', async () => {
    const info = { company: 'UMTK', phones: ['09 000 000 000'], email: 'a@b.c', website: 'umtk.com', address: '' };
    for (const [w, h] of [[1, 1], [24, 18], [64, 40]]) {
      const meta = { width: w, height: h };
      const comps = await buildPhotoDownloadComposites(meta, info, { wmOn: true, wmOpacity: 1, stripFont: 56, stripOpacity: 0.14 });
      await assertInside(comps, meta);
      const out = await sharp(await png(w, h)).composite(comps).toBuffer();
      assert.ok(out.length > 0, `${w}×${h} တွင် composite အောင် ရမည်`);
    }
  });

  it('buildPhotoWatermarkComposite — logo က ပုံထက် ကြီးနေလျှင်လည်း အတွင်း ဝင်သည်', async () => {
    const meta = { width: 30, height: 20 };
    const raw = await buildPhotoWatermarkComposite(meta, await png(600, 300), { opacity: 1 });
    assert.ok(raw && raw.length, 'logo composite ရှိရမည်');
    // fit မလုပ်ရင် ကျော်နိုင်သည် — guard ကို ဖြတ်ပြီးမှ အတွင်းဝင်ကြောင်း စစ်သည်
    const fitted = await fitCompositesToBase(raw, meta);
    await assertInside(fitted, meta);
    await sharp(await png(30, 20)).composite(fitted).toBuffer();
  });

  it('ပုံကြီး 1200×800 — layout မူလအတိုင်း (ချုံ့ခြင်း မ ရှိ)', async () => {
    const meta = { width: 1200, height: 800 };
    const logo = await png(400, 200);
    const raw = await buildPhotoWatermarkComposite(meta, logo, { opacity: 0.9 });
    const fitted = await fitCompositesToBase(raw, meta);
    const m = await sharp(fitted[0].input).metadata();
    const expectW = Math.round(1200 * 0.16);
    assert.equal(m.width, expectW, 'logo အကျယ်က ပုံအကျယ်၏ 16% အတိုင်း (မချုံ့ရ)');
    assert.ok(fitted[0].top === Math.round(1200 * 0.025), 'top padding မူလ 2.5% အတိုင်း');

    const info = { company: 'UMTK', phones: ['09 000 000 000'], email: 'a@b.c', website: 'umtk.com', address: '' };
    const comps = await buildPhotoDownloadComposites(meta, info, { wmOn: false, stripFont: 56, stripOpacity: 0.14 });
    await assertInside(comps, meta);
    const strip = await sharp(comps[0].input).metadata();
    assert.equal(strip.width, meta.width, 'strip အကျယ်က ပုံအကျယ် အတိအကျ');
    assert.equal(comps[0].left, 0, 'strip က ဘယ်ဘက် အစွန်မှ စ');
    assert.equal(comps[0].top, meta.height - strip.height, 'strip က အောက်ခြေ တွင်');
  });
});
