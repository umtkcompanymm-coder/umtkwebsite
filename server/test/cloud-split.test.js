// ============================================================
//  ✂️ Telegram backup — 50 MB အပိုင်း ခွဲပို့ခြင်း (unit)
// ------------------------------------------------------------
//  Telegram Bot API က sendDocument ဖြင့် 50 MB အထိသာ လက်ခံသည်။
//  ထို့ကြောင့် ကြီးသော backup ကို အပိုင်း ခွဲ၍ အစီအစဉ် လိုက် ပို့ရမည် — ဤ test က
//   ① အပိုင်း ခွဲမှု အရွယ်အစား/အစီအစဉ် မှန်
//   ② ပြန်ပေါင်းလျှင် မူရင်း bytes အတိအကျ ပြန် (ဒေတာ မ ပျက်)
//   ③ အပိုင်း တစ်ခု ကျလျှင် ဘယ်အပိုင်း ကျသည်ကို ပြ + temp ဖိုင် ရှင်း
//   ④ ကန့်သတ်ချက် အောက် ဖိုင်ကို မ ခွဲဘဲ တစ်ခါတည်း ပို့
//  ကို စစ်သည် (fetch ကို mock — Telegram သို့ တကယ် မ ပို့ရ)။
// ============================================================
import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  splitFileToParts, telegramPartName, uploadTelegramDocument,
} from '../src/lib/cloudBackup.js';

const realFetch = globalThis.fetch;
const TMP_PREFIX = `umtk-tgpart-${process.pid}-`;

function tmpFile(bytes) {
  const p = path.join(os.tmpdir(), `cloud-split-test-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}.bin`);
  fs.writeFileSync(p, bytes);
  return p;
}

function jsonRes(body, status = 200) {
  return { status, ok: status < 400, json: async () => body };
}

function leftoverParts() {
  return fs.readdirSync(os.tmpdir()).filter((f) => f.startsWith(TMP_PREFIX));
}

afterEach(() => {
  globalThis.fetch = realFetch;
  // တစ်ခုသော test တွင် မရှင်းမိတာ ကျန်ခဲ့လျှင် နောက် test ကို မ ထိခိုက်စေရ
  for (const f of leftoverParts()) { try { fs.unlinkSync(path.join(os.tmpdir(), f)); } catch {} }
});

describe('✂️ Telegram backup — အပိုင်း ခွဲပို့', () => {
  it('telegramPartName — အစီအစဉ်/စုစုပေါင်း ပါပြီး အတူတူ အလျား', () => {
    assert.equal(telegramPartName('b.zip', 1, 3), 'b.zip.part01of03');
    assert.equal(telegramPartName('b.zip', 3, 3), 'b.zip.part03of03');
    // အပိုင်း ၁၀၀ ကျော်လျှင် ဂဏန်း အလျား တိုးသည် (အစီအစဉ် မ ပျက်)
    assert.equal(telegramPartName('b.zip', 7, 120), 'b.zip.part007of120');
  });

  it('splitFileToParts — အပိုင်း အရွယ်အစား မှန် + ပြန်ပေါင်းလျှင် မူရင်း အတိအကျ', async () => {
    const src = Buffer.alloc(2500);
    for (let i = 0; i < src.length; i += 1) src[i] = i % 251;
    const file = tmpFile(src);
    try {
      const parts = await splitFileToParts(file, 1000);
      assert.deepEqual(parts.map((p) => p.size), [1000, 1000, 500]);
      const joined = Buffer.concat(parts.map((p) => fs.readFileSync(p.path)));
      assert.equal(joined.length, src.length);
      assert.ok(joined.equals(src), 'အပိုင်းများ ပြန်ပေါင်းလျှင် မူရင်း bytes အတိအကျ ဖြစ်ရမည်');
      // splitFileToParts ကိုယ်တိုင် မရှင်းပါ — ခေါ်သူ ရှင်းရမည် (upload က finally တွင် ရှင်းသည်)
      for (const p of parts) fs.unlinkSync(p.path);
      assert.deepEqual(leftoverParts(), [], 'temp အပိုင်း ဖိုင် မကျန်ရ');
    } finally { fs.unlinkSync(file); }
  });

  it('uploadTelegramDocument — ကြီးသော ဖိုင်ကို အပိုင်း ခွဲပို့ပြီး temp ဖိုင် ရှင်း', async () => {
    const src = Buffer.alloc(2500, 7);
    const file = tmpFile(src);
    const docs = [];
    let messages = 0;
    globalThis.fetch = async (url, opts) => {
      if (String(url).endsWith('/sendMessage')) { messages += 1; return jsonRes({ ok: true }); }
      const f = opts.body.get('document');
      docs.push({ name: f.name, size: f.size, buf: Buffer.from(await f.arrayBuffer()) });
      return jsonRes({ ok: true });
    };
    try {
      const r = await uploadTelegramDocument('TOKEN', '-100', file, 'full.zip', {
        maxBytes: 1000, partBytes: 1000,
      });
      assert.equal(r.parts, 3);
      assert.equal(docs.length, 3, 'အပိုင်း ၃ ခု ပို့ရမည်');
      assert.deepEqual(docs.map((d) => d.name), [
        'full.zip.part01of03', 'full.zip.part02of03', 'full.zip.part03of03',
      ]);
      assert.deepEqual(docs.map((d) => d.size), [1000, 1000, 500]);
      assert.ok(Buffer.concat(docs.map((d) => d.buf)).equals(src), 'ပို့သည့် အပိုင်းများ ပြန်ပေါင်းလျှင် မူရင်း');
      assert.equal(messages, 1, 'ပြန်ပေါင်းနည်း ညွှန်ကြားချက် စာ တစ်စောင် ပို့ရမည်');
      assert.deepEqual(leftoverParts(), [], 'temp အပိုင်း ဖိုင် မကျန်ရ');
    } finally { fs.unlinkSync(file); }
  });

  it('ကန့်သတ်ချက် အောက် ဖိုင်ကို မ ခွဲဘဲ တစ်ခါတည်း (အမည် မ ပြောင်း)', async () => {
    const src = Buffer.alloc(500, 3);
    const file = tmpFile(src);
    const names = [];
    globalThis.fetch = async (url, opts) => {
      if (String(url).endsWith('/sendMessage')) return jsonRes({ ok: true });
      const f = opts.body.get('document');
      names.push(f.name);
      return jsonRes({ ok: true });
    };
    try {
      const r = await uploadTelegramDocument('TOKEN', '-100', file, 'small.zip', { maxBytes: 1000, partBytes: 1000 });
      assert.equal(r.parts, 1);
      assert.deepEqual(names, ['small.zip']);
    } finally { fs.unlinkSync(file); }
  });

  it('အပိုင်း တစ်ခု ကျလျှင် — ဘယ်အပိုင်း ကျသည်ကို ပြ + temp ဖိုင် ရှင်း', async () => {
    const file = tmpFile(Buffer.alloc(2500, 9));
    let n = 0;
    globalThis.fetch = async (url) => {
      if (String(url).endsWith('/sendMessage')) return jsonRes({ ok: true });
      n += 1;
      return n === 2 ? jsonRes({ ok: false, description: 'Bad Request: file is too big' }) : jsonRes({ ok: true });
    };
    try {
      await assert.rejects(
        () => uploadTelegramDocument('TOKEN', '-100', file, 'big.zip', { maxBytes: 1000, partBytes: 1000 }),
        (e) => /အပိုင်း 2\/3/.test(e.message) && /file is too big/.test(e.message),
      );
      assert.deepEqual(leftoverParts(), [], 'ကျသည့်တောင် temp အပိုင်း ဖိုင် ရှင်းရမည်');
    } finally { fs.unlinkSync(file); }
  });

  it('အပိုင်း အရေအတွက် ကန့်သတ်ချက် ကျော်လျှင် မ ပို့ဘဲ ရှင်းလင်းသော error', async () => {
    const file = tmpFile(Buffer.alloc(3000, 1));
    let called = 0;
    globalThis.fetch = async () => { called += 1; return jsonRes({ ok: true }); };
    try {
      await assert.rejects(
        () => uploadTelegramDocument('TOKEN', '-100', file, 'huge.zip', { maxBytes: 1000, partBytes: 1000, maxParts: 2 }),
        /အပိုင်း 3 ခု/,
      );
      assert.equal(called, 0, 'ကန့်သတ်ချက် ကျော်လျှင် တစ်ခါမှ မ ပို့ရ');
    } finally { fs.unlinkSync(file); }
  });
});
