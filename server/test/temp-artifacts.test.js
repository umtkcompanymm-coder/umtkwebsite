// ============================================================
// 🗂️ tempArtifacts — ဖန်တီးထားသော ဖိုင်များ disk ပေါ်တွင်သာ ခဏ ရှိပြီး အသုံးပြုပြီးချင်း ဖျက်ကြောင်း၊
// sweeper က **မိမိ temp ဖိုဒါအတွင်းကိုသာ** ထိကြောင်း စစ်သည် (uploads/ · DB ကို မထိရ)။
// ============================================================
import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { Writable } from 'stream';
import {
  TEMP_ROOT, ensureTempRoot, newTempPath, readHeadBytes, safeUnlink,
  streamFileAndDelete, sweepTempArtifacts,
} from '../src/lib/tempArtifacts.js';

const made = [];
const track = (p) => { made.push(p); return p; };

after(() => {
  for (const p of made) { try { fs.rmSync(p, { force: true, recursive: true }); } catch { /* ignore */ } }
});

describe('tempArtifacts — disk-only, always deleted', () => {
  it('TEMP_ROOT သည် os.tmpdir() အောက်တွင်သာ — repo/uploads ထဲ မရောက်', () => {
    assert.equal(path.dirname(TEMP_ROOT), os.tmpdir());
    assert.ok(!TEMP_ROOT.includes('uploads'));
  });

  it('newTempPath — ဖိုဒါ ဖန်တီးပြီး ထူးခြားသော လမ်းကြောင်း ပြန် (ဖိုင်ကို မဖန်တီးသေး)', () => {
    ensureTempRoot();
    assert.ok(fs.existsSync(TEMP_ROOT), 'TEMP_ROOT must exist');
    const a = newTempPath('.zip', 'test');
    const b = newTempPath('.zip', 'test');
    assert.notEqual(a, b, 'paths must be unique');
    assert.ok(a.startsWith(TEMP_ROOT));
    assert.ok(a.endsWith('.zip'));
    assert.ok(!fs.existsSync(a), 'newTempPath must not create the file itself');
  });

  it('readHeadBytes — n byte သာ ဖတ်သည် (ဖိုင်တစ်ခုလုံး မဖတ်)', () => {
    const p = track(newTempPath('.bin', 'head'));
    fs.writeFileSync(p, Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x09, 0x09]));
    assert.deepEqual([...readHeadBytes(p, 4)], [0x50, 0x4b, 0x03, 0x04]);
    // ဖိုင်တို (n ထက် သေး) လျှင်လည်း မပေါက်
    const small = track(newTempPath('.bin', 'small'));
    fs.writeFileSync(small, Buffer.from([1, 2]));
    assert.equal(readHeadBytes(small, 16).length, 2);
  });

  it('streamFileAndDelete — bytes ရောက်ပြီး ဖိုင်ကို ဖျက်သည်', async () => {
    const p = track(newTempPath('.bin', 'stream'));
    const payload = Buffer.from('hello-umtk-'.repeat(500));
    fs.writeFileSync(p, payload);

    const chunks = [];
    const headers = {};
    const res = new Writable({ write(c, e, cb) { chunks.push(c); cb(); } });
    res.setHeader = (k, v) => { headers[k] = v; };

    await streamFileAndDelete(res, p, { filename: 'report.pdf', contentType: 'application/pdf' });

    assert.equal(Buffer.concat(chunks).toString(), payload.toString());
    assert.equal(headers['Content-Type'], 'application/pdf');
    assert.equal(headers['Content-Length'], String(payload.length));
    assert.ok(headers['Content-Disposition'].includes('report.pdf'));
    assert.equal(fs.existsSync(p), false, 'temp file must be deleted after streaming');
  });

  it('streamFileAndDelete — error ဖြစ်လည်း ဖျက်သည် (ဖိုင်မရှိ)', async () => {
    const missing = path.join(TEMP_ROOT, 'does-not-exist.zip');
    const res = new Writable({ write(c, e, cb) { cb(); } });
    res.setHeader = () => {};
    await assert.rejects(() => streamFileAndDelete(res, missing));
    assert.equal(fs.existsSync(missing), false);
  });

  it('sweepTempArtifacts — အဟောင်း ဖျက် · အသစ် မထိ', async () => {
    const old = track(newTempPath('.zip', 'sweep-old'));
    const fresh = track(newTempPath('.zip', 'sweep-fresh'));
    fs.writeFileSync(old, 'old');
    fs.writeFileSync(fresh, 'fresh');
    const past = new Date(Date.now() - 48 * 60 * 60 * 1000);
    fs.utimesSync(old, past, past);

    const { removed } = await sweepTempArtifacts({ maxAgeMs: 6 * 60 * 60 * 1000 });

    assert.equal(fs.existsSync(old), false, 'stale artifact must be removed');
    assert.ok(fs.existsSync(fresh), 'fresh artifact must survive');
    assert.ok(removed >= 1);
  });

  it('sweeper သည် TEMP_ROOT အပြင်ဘက် ဖိုင်ကို မထိ (uploads/ လုံခြုံ)', async () => {
    // TEMP_ROOT အတွင်း မဟုတ်သော ဖိုဒါတွင် ဖိုင် ဖန်တီး (ဥပမာ uploads/ ကို တုပသည်)
    const outside = track(fs.mkdtempSync(path.join(os.tmpdir(), 'not-umtk-')));
    const keep = path.join(outside, 'client-contract.pdf');
    fs.writeFileSync(keep, 'client data — must never be deleted');
    const past = new Date(Date.now() - 72 * 60 * 60 * 1000);
    fs.utimesSync(keep, past, past);
    fs.utimesSync(outside, past, past);

    await sweepTempArtifacts({ maxAgeMs: 6 * 60 * 60 * 1000 });

    assert.ok(fs.existsSync(keep), 'files outside TEMP_ROOT must never be swept');
  });

  it('safeUnlink — မရှိသော/မမှန်သော လမ်းကြောင်းတွင်လည်း မပေါက်', () => {
    assert.doesNotThrow(() => safeUnlink(null));
    assert.doesNotThrow(() => safeUnlink(path.join(TEMP_ROOT, 'nope.zip')));
  });
});
