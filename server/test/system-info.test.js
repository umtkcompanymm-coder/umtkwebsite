// ============================================================
//  🖥️ systemInfo — ဆာဗာ အခြေအနေ collector ၏ cache/ပုံစံ စစ်ချက်
//
//  DB မလို (node builtins သာ) — `node --test test/system-info.test.js`
// ============================================================
import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { getSystemInfo, resetSystemInfoCache } from '../src/lib/systemInfo.js';

const ORIGINAL_TTL = process.env.SYSTEM_INFO_CACHE_MS;

beforeEach(() => {
  process.env.SYSTEM_INFO_CACHE_MS = '60000';
  resetSystemInfoCache();
});

afterEach(() => {
  if (ORIGINAL_TTL === undefined) delete process.env.SYSTEM_INFO_CACHE_MS;
  else process.env.SYSTEM_INFO_CACHE_MS = ORIGINAL_TTL;
  resetSystemInfoCache();
});

describe('systemInfo — ပုံစံ', () => {
  it('host · node · project · app · system · disk အားလုံး ပါသည်', async () => {
    const info = await getSystemInfo();
    assert.equal(typeof info.host, 'string');
    assert.ok(info.host.length > 0);
    assert.match(info.node, /^v\d+\./);
    assert.equal(typeof info.platform, 'string');

    assert.equal(typeof info.project.root, 'string');
    assert.equal(path.isAbsolute(info.project.root), true, 'project.root သည် absolute path ဖြစ်ရမည်');
    assert.equal(path.isAbsolute(info.project.cwd), true);

    assert.equal(typeof info.app.pid, 'number');
    assert.ok(info.app.uptime_sec >= 0);
    assert.ok(info.app.rss > 0, 'app RSS သည် 0 ထက် ကြီးရမည်');
    assert.ok(info.app.heap_used > 0);

    assert.ok(info.system.uptime_sec > 0, 'server uptime ရှိရမည်');
    assert.ok(info.system.cpus >= 1);
    assert.equal(info.system.load_avg.length, 3);
    assert.ok(info.system.mem.total > 0);
    assert.ok(info.system.mem.used_pct >= 0 && info.system.mem.used_pct <= 100);
  });

  it('disk ဂဏန်းများ သဘာဝကျသည် (total > 0 · used + free ≤ total · pct 0–100)', async () => {
    const { disk } = await getSystemInfo();
    assert.ok(disk, 'disk ဖတ်နိုင်ရမည် (statfs)');
    assert.ok(disk.total > 0);
    assert.ok(disk.free >= 0);
    assert.ok(disk.used >= 0);
    // filesystem က block အနည်းငယ် ဖုံးထားတတ်သဖြင့် total နှင့် အတိအကျ မတူနိုင် — 5% အနားသတ်
    assert.ok(disk.used + disk.free <= disk.total * 1.05, 'used + free သည် total ကို မကျော်ရ');
    assert.ok(disk.used_pct >= 0 && disk.used_pct <= 100);
    assert.equal(path.isAbsolute(disk.path), true);
  });

  it('project.root သည် cwd ၏ မိခင် (repo root) ဖြစ်သည်', async () => {
    const { project } = await getSystemInfo();
    if (project.root !== project.cwd) {
      assert.equal(path.dirname(project.cwd), project.root);
    }
  });
});

describe('systemInfo — cache (performance)', () => {
  it('TTL အတွင်း ဒုတိယ ခေါ်မှုသည် cache မှ ပြန်သည်', async () => {
    const first = await getSystemInfo();
    assert.equal(first.cached, false);
    const second = await getSystemInfo();
    assert.equal(second.cached, true);
    assert.equal(second.generated_at, first.generated_at, 'cache ဖြစ်လျှင် အချိန်တံဆိပ် တူရမည်');
  });

  it('force=true ဖြင့် cache ကို ကျော်သည်', async () => {
    const first = await getSystemInfo();
    await new Promise((r) => setTimeout(r, 5));
    const forced = await getSystemInfo({ force: true });
    assert.equal(forced.cached, false);
    assert.notEqual(forced.generated_at, first.generated_at);
  });

  it('တစ်ပြိုင်နက် ခေါ်မှုများ သည် ဖတ်ချက် တစ်ခါတည်းကို မျှဝေသည် (in-flight sharing)', async () => {
    const [a, b, c] = await Promise.all([getSystemInfo(), getSystemInfo(), getSystemInfo()]);
    assert.equal(a.generated_at, b.generated_at);
    assert.equal(b.generated_at, c.generated_at);
    assert.equal(a.cached, false);
    // တစ်ချိန်တည်း ခေါ်သူများ အားလုံး တူညီသော ရလဒ် ရသည်
    assert.deepEqual(a.disk, b.disk);
  });

  it('resetSystemInfoCache() ပြီးနောက် ပြန်ဖတ်သည်', async () => {
    const first = await getSystemInfo();
    resetSystemInfoCache();
    const fresh = await getSystemInfo();
    assert.equal(fresh.cached, false);
    assert.ok(Date.parse(fresh.generated_at) >= Date.parse(first.generated_at));
  });

  it('SYSTEM_INFO_CACHE_MS < 1000 ကို လျစ်လျူ (အနည်းဆုံး 1s)', async () => {
    process.env.SYSTEM_INFO_CACHE_MS = '10';
    resetSystemInfoCache();
    const info = await getSystemInfo();
    assert.ok(info.cache_ms >= 1000, 'cache TTL သည် ၁ စက္ကန့်အောက် မဖြစ်ရ');
  });
});
