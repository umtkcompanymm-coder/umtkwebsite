// ============================================================
//  🔁 system restart guard — route/helper/sudoers ကို ပြန်မပျက်စေရ
//  (DB/server boot မ လို — ဖိုင်များကို ဖတ်၍ စစ်သည်)
// ============================================================
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseServiceShow, serviceTiming } from '../src/lib/systemInfo.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(here, '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

describe('POST /api/system/restart — ကာကွယ်မှု', () => {
  const route = read('server/src/routes/system.js');

  it('superadmin သီးသန့်', () => {
    assert.match(route, /requireSuperAdmin/);
    assert.match(route, /router\.use\(requireAuth, requireSuperAdmin\)/);
  });

  it('same-origin / Origin စစ်ဆေးချက် ရှိရမည်', () => {
    assert.match(route, /function checkOrigin/);
    assert.match(route, /origin_mismatch/);
    assert.match(route, /X-Forwarded-Host/);
  });

  it('စာသား ရိုက်အတည်ပြု (RESTART) မပါလျှင် 400', () => {
    assert.match(route, /CONFIRM_TEXT = 'RESTART'/);
    assert.match(route, /code: 'confirm_required'/);
    assert.match(route, /res\.status\(400\)/);
  });

  it('၁ မိနစ် cooldown + Retry-After', () => {
    assert.match(route, /COOLDOWN_MS = 60_000/);
    assert.match(route, /res\.status\(429\)/);
    assert.match(route, /Retry-After/);
  });

  it('audit log (activity_logs) မှတ်ရမည်', () => {
    assert.match(route, /logActivity\(req\.user, 'system_restart'/);
  });

  it('helper ကို shell မဖွင့်ဘဲ spawn(arg array) ဖြင့် ခေါ်ရမည်', () => {
    assert.match(route, /spawn\('sudo', \['-n', '--', RESTART_HELPER\]/);
    const afterSpawn = route.split("spawn('sudo'")[1] || '';
    const call = afterSpawn.split(')')[0];
    assert.ok(!/`|\$\{|exec/.test(call), 'helper ခေါ်ရာတွင် shell interpolation မ ပါရ');
  });

  it('helper မ တပ်ရသေးလျှင် fail-closed (503)', () => {
    assert.match(route, /code: 'helper_missing'/);
    assert.match(route, /res\.status\(503\)/);
  });
});

describe('restart helper + sudoers', () => {
  const helper = read('deploy/re-app-restart.sh');
  const sudoers = read('deploy/sudoers-re-app-restart');

  it('helper က root-only + argument မ လက်ခံ', () => {
    assert.match(helper, /id -u\)" -ne 0/);
    assert.match(helper, /\$#" -ne 0/);
  });

  it('helper က systemd-run --on-active ဖြင့် နောက်မှ restart (response အရင် ပြန်ရန်)', () => {
    assert.match(helper, /systemd-run .*--on-active=\d+s/);
    assert.match(helper, /systemctl restart re-app/);
  });

  it('sudoers က helper တစ်ခုတည်း · NOPASSWD · arg မ ပါ · wildcard မ ပါ', () => {
    const body = sudoers.replace(/^#.*$/gm, '').trim();
    assert.match(body, /^re-app ALL=\(root\) NOPASSWD: \/usr\/local\/sbin\/re-app-restart ""$/m);
    assert.ok(!body.includes('*'), 'sudoers တွင် wildcard မ ပါရ');
    assert.ok(!/\(ALL\)/.test(body), 'root အပြင် အခြား မ ခွင့်ပြုရ');
  });

  it('route ၏ helper path နှင့် sudoers path တူရမည်', () => {
    assert.ok(sudoers.includes('/usr/local/sbin/re-app-restart'));
    assert.match(read('server/src/routes/system.js'), /\/usr\/local\/sbin\/re-app-restart/);
  });
});

describe('systemInfo — systemd active time + နောက်ဆုံး restart ချိန်', () => {
  it('`systemctl show` output ကို key=value ဖြင့် ဖတ်သည်', () => {
    const p = parseServiceShow('ActiveState=active\nSubState=running\nBlank=\nNoEquals\n');
    assert.equal(p.ActiveState, 'active');
    assert.equal(p.SubState, 'running');
    assert.equal(p.Blank, '');
    assert.ok(!('NoEquals' in p), '= မပါသော လိုင်း မပါရ');
  });

  it('monotonic မှ active time နှင့် restart ချိန် တွက်သည်', () => {
    const nowMs = Date.UTC(2026, 10, 20, 5, 0, 0);
    const t = serviceTiming(
      { ActiveState: 'active', SubState: 'running', ActiveEnterTimestampMonotonic: String(5_000_000_000), NRestarts: '2' },
      { uptimeSec: 15_000, nowMs },
    );
    assert.equal(t.active, true);
    assert.equal(t.state, 'active');
    assert.equal(t.uptime_sec, 10_000);                       // 15,000 s − 5,000 s
    assert.equal(t.last_restart_at, new Date(nowMs - 10_000_000).toISOString());
    assert.equal(t.restarts, 2);
  });

  it('monotonic မရလျှင် null — ကတ်က “—” ပြ (အမှား မ တက်)', () => {
    const t = serviceTiming({ ActiveState: 'inactive' }, { uptimeSec: 100 });
    assert.equal(t.active, false);
    assert.equal(t.uptime_sec, null);
    assert.equal(t.last_restart_at, null);
    assert.equal(t.restarts, null);
  });

  it('systemctl ကို shell မ ဖွင့်ဘဲ · timeout ဖြင့် ခေါ်ရမည် · error လျှင် null', () => {
    const src = read('server/src/lib/systemInfo.js');
    assert.match(src, /execFileAsync\('\/bin\/systemctl', \['show', SERVICE_NAME/);
    assert.match(src, /timeout: 1500/);
    assert.match(src, /\/proc\/uptime/);
    assert.ok(!/shell:\s*true/.test(src), 'shell: true မ ပါရ');
    assert.match(src, /catch \{\s*\n?\s*return null;/);
  });

  it('/api/system တွင် app.service (uptime_sec · last_restart_at) ပါလာရမည်', () => {
    const src = read('server/src/lib/systemInfo.js');
    assert.match(src, /const service = await serviceInfo\(\);/);
    assert.match(src, /service,\s*\n\s*\},/);
  });
});
