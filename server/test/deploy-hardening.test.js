// ============================================================
//  🚀 Deploy hardening guard — T0 (nginx static · memory cap · DB pool) · T2 (Redis warm-up)
// ------------------------------------------------------------
//  config/source ဖိုင်များကို ဖတ်၍ **ပြန်ပျက်မသွားစေရ** ကာကွယ်သည် (server boot / DB မ လို)။
//  အတိတ် သင်ခန်းစာ — cache/MIME policy မှားလျှင် browser က အဟောင်း bundle သုံး / tab ဝင်တိုင်း
//  error card ပေါ်သည်။ ဤ guard များက ထို policy ကို ပြင်လိုက်လျှင် ချက်ချင်း သတိပေးသည်။
// ============================================================
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(here, '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

describe('nginx — static assets ကို တိုက်ရိုက် ကျွေး', () => {
  const conf = read('deploy/nginx-realestate.conf');

  it('/assets/ ကို nginx က ကျွေးပြီး immutable cache ရှိရမည်', () => {
    assert.match(conf, /location \^~ \/assets\/\s*\{/);
    assert.match(conf, /Cache-Control "public, max-age=31536000, immutable"/);
  });

  it('assets ဖိုင်မရှိလျှင် 404 (=404) — SPA fallback မ လုပ်ရ (MIME error ကာကွယ်)', () => {
    const at = conf.indexOf('location ^~ /assets/');
    assert.ok(at > -1, '/assets/ location မရှိ');
    const body = conf.slice(at, conf.indexOf('}', at));
    assert.match(body, /try_files \$uri =404;/);
    assert.ok(!/try_files \$uri \/index\.html/.test(body), 'assets တွင် index.html fallback မ ရ');
  });

  it('/plots ကို static မ ကျွေးရ — index.json/geojson ကို DB မှ dynamic ပြန်သည်', () => {
    // plotsServeRoutes (routes/plots.js) က DB ထဲက layer များကို /plots/... ဖြင့် ပြန်သည် —
    // nginx က try_files =404 ဖြင့် ဖမ်းလျှင် import လုပ်ထားသော layer များ ပျောက်မည်
    assert.ok(!new RegExp('location ^~ /plots/').test(read('deploy/nginx-realestate.conf')), 'nginx က /plots ကို static မ ကျွေးရ');
    assert.ok(!read('deploy/setup.sh').includes('^~ /plots/'), 'setup.sh က /plots ကို static မ ကျွေးရ');
  });

  it('HTML/API ကို Node သို့ proxy ဆက်လုပ်ရမည် (index.html ကို DB မှ dynamic ဖြည့်သည်)', () => {
    // အဆင့် ၅ (B1 ချဲ့) — proxy_pass က upstream အမည်သို့ ညွှန်ရမည် (3002 လိုင်း ဖွင့်ရင်
    // instance ၂ ခုသို့ ဖြန့်နိုင်ရန်) · 3001 သည် upstream ထဲ တကယ် ပါရမည်
    assert.match(conf, /upstream re_app \{[\s\S]*server 127\.0\.0\.1:3001 max_fails=3 fail_timeout=15s;/);
    assert.match(conf, /location \/ \{[\s\S]*proxy_pass http:\/\/re_app;/);
    assert.match(conf, /proxy_next_upstream error timeout http_502 http_504;/);
    // POST ကဲ့သို့ non-idempotent ကို ပြန်စမ်းခွင့် မ ပေးရ (duplicate create ကာကွယ်)
    assert.ok(!/proxy_next_upstream[^;]*non_idempotent/.test(conf), 'non_idempotent မ ပါရ');
  });

  it('setup.sh ၏ nginx heredoc တွင်လည် static block ပါရမည် (template နှင့် ကိုက်)', () => {
    const sh = read('deploy/setup.sh');
    assert.match(sh, /location \^~ \/assets\//);
    // setup.sh heredoc ကို bash က expand မလုပ်ရန် `\$uri` ဟု escape ထားသည်
    assert.ok(sh.includes('try_files \\$uri =404;'), 'setup.sh heredoc တွင် assets 404 guard မရှိ');
    assert.match(sh, /root \$\{APP_DIR\}\/client\/dist;/);
  });
});

describe('systemd — single process manager + memory cap', () => {
  it('setup.sh က re-app@3001 ကို install/enable လုပ်ရမည် (PM2 မ သုံးရ)', () => {
    const sh = read('deploy/setup.sh');
    assert.match(sh, /install -m 644 "\$APP_DIR\/deploy\/re-app@\.service" \/etc\/systemd\/system\/re-app@\.service/);
    assert.match(sh, /systemctl enable --now re-app@3001/);
    assert.match(sh, /id -u "\$APP_USER"|useradd[^\n]*re-app/);
    assert.doesNotMatch(sh, /\bpm2\b/i);
    assert.doesNotMatch(sh, /ecosystem\.config\.cjs/);
  });

  it('systemd unit template က non-root user နှင့် instance port ကို သုံးရမည်', () => {
    const unit = read('deploy/re-app@.service');
    assert.match(unit, /^User=re-app$/m);
    assert.match(unit, /^Group=re-app$/m);
    assert.match(unit, /^WorkingDirectory=\/opt\/realestate\/server$/m);
    assert.match(unit, /^Environment=PORT=%i$/m);
    assert.match(unit, /^ExecStart=\/usr\/bin\/node src\/index\.js$/m);
  });

  it('systemd drop-in တွင် MemoryMax/High ရှိရမည် (host က systemd ဖြင့် run သည်)', () => {
    const unit = read('deploy/re-app-limits.conf');
    assert.match(unit, /\[Service\]/);
    assert.match(unit, /MemoryMax=\d+M/);
    assert.match(unit, /MemoryHigh=\d+M/);
  });
});

// ============================================================
//  R18 (2026-12-03) — DB/pooler crash auto-restart drop-in
// ------------------------------------------------------------
//  တကယ့် ချို့ယွင်းချက် — prod တွင် postgresql/pgbouncer ‌နှစ်ခုလုံး `Restart=no`
//  ဖြစ်ခဲ့သည်။ crash/OOM ဖြစ်လျှင် watchdog က သတိပေးရုံသာ ⇒ လူ မ ရောက်မချင်း
//  site တစ်ခုလုံး ကျသည်။ ဤ guard က drop-in ပြန်မပျောက်စေရ ကာကွယ်သည်။
// ============================================================
describe('systemd — DB/pooler crash အလိုအလျောက် ပြန်ဖွင့် (SPOF)', () => {
  const src = read('deploy/install-service-restart-policy.sh');

  it('postgresql နှင့် pgbouncer ‌နှစ်ခုလုံးအတွက် Restart=on-failure ရေးရမည်', () => {
    assert.match(src, /UNITS=\(postgresql pgbouncer\)/);
    assert.match(src, /Restart=on-failure/);
    assert.match(src, /RestartSec=5s/);
    // on-failure ဖြစ်ရမည် — `always` ဆိုလျှင် လက်ဖြင့် stop လုပ်သည်ပင် ပြန်လာမည် (rollback ခဲ့)
    assert.ok(!/Restart=always/.test(src), 'DB/pooler တွင် Restart=always မ သုံးရ (manual stop ကို မ ပြန်လာစေရ)');
  });

  it('install လုပ်စဉ် service ကို restart/stop/kill မ လုပ်ရ (လည်ပတ်နေမှုကို မ ထိခိုက်ရ)', () => {
    // comment များကို ချန် — အကြောင်းရင်း ရှင်းပြချက်ထဲတွင် `systemctl stop` ဟု ရေးထားသည်
    const code = src.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');
    assert.ok(!/systemctl\s+(restart|stop|kill)/.test(code), 'installer က service ကို restart/stop/kill မ လုပ်ရ');
  });

  it('--check mode နှင့် daemon-reload ပါရမည်', () => {
    assert.match(src, /--check/);
    assert.match(src, /systemctl daemon-reload/);
  });
});

describe('db.js — pool tuning (env)', () => {
  const src = read('server/src/db.js');

  it('hardcode max: 10 မ ကျန်ရ — PG_POOL_MAX ဖြင့် ချိန်ညှိနိုင်ရမည်', () => {
    assert.ok(!/max:\s*10,/.test(src), 'hardcoded max: 10 ကျန်နေသည်');
    assert.match(src, /PG_POOL_MAX/);
    assert.match(src, /max:\s*POOL_MAX/);
  });

  // 2026-11-28 — read replica pool တတိယ တစ်ခု တိုးလာသည် ⇒ ကိန်း ကို ကြိုတင် မ သတ်မှတ်တော့ဘဲ
  // “`new Pool({` တိုင်းတွင် `...POOL_OPTS,` ပါရမည်” ဟု ဆက်စပ် စစ်သည် (ပိုတင်း · pool အသစ် ထပ်တိုးလျှင်လည်း ဖမ်းနိုင်)
  it('Pool constructor တိုင်း (URL parse / connectionString / replica) POOL_OPTS သုံးရမည်', () => {
    const pools = (src.match(/new Pool\(\{/g) || []).length;
    const uses = (src.match(/\.\.\.POOL_OPTS,/g) || []).length;
    assert.ok(pools >= 2, 'Pool constructor ရှာမတွေ့ပါ');
    assert.equal(uses, pools, `Pool ${pools} ခုနှင့် POOL_OPTS ဖြန့်မှု ${uses} ခု မ ကိုက်ပါ`);
  });

  it('statement_timeout ကို default မ သတ်မှတ်ရ (ရှည်သော report/backup query မ ကျစေရ)', () => {
    assert.match(src, /PG_STATEMENT_TIMEOUT_MS',\s*0\)/);
  });
});

describe('rate-limit store — boot warm-up (T2 · Redis)', () => {
  const storeSrc = read('server/src/lib/rateLimitStore.js');
  const indexSrc = read('server/src/index.js');

  it('warmRateLimitStore ကို export လုပ်ရမည်', () => {
    assert.match(storeSrc, /export async function warmRateLimitStore\(\)/);
  });

  it('warm-up ကို timeout ဖြင့် ကန့်သတ်ရမည် — Redis မရလျှင် boot မ ဆွဲထားရ', () => {
    // `await warmRateLimitStore()` သည် app.listen မတိုင်မီ ဖြစ်သဖြင့် timeout မရှိလျှင်
    // ioredis default (10s) အတိုင်း site လုံးဝ မ တက်ဘဲ နေမည်
    assert.match(storeSrc, /export function withConnectTimeout\(/, 'wall-clock timeout helper မရှိ');
    assert.match(storeSrc, /RATE_LIMIT_REDIS_TIMEOUT_MS/, 'timeout ကို env ဖြင့် ချိန်နိုင်ရမည်');
    assert.match(storeSrc, /connectTimeout:\s*REDIS_CONNECT_TIMEOUT_MS/, 'ioredis connectTimeout ချိန်ရမည်');
    assert.match(storeSrc, /withConnectTimeout\(c\.connect\(\), REDIS_CONNECT_TIMEOUT_MS\)/, 'connect ကို timeout ဖြင့် ဖြတ်ရမည်');
    assert.match(storeSrc, /nextConnectAttemptAt/, 'ကျပြီးနောက် cooldown မရှိလျှင် request တိုင်း timeout စောင့်မည်');
  });

  it("index.js က listen မတိုင်မီ ကြိုချိတ်ရမည် — health က 'redis' ကို ချက်ချင်း ပြရန်", () => {
    const warmAt = indexSrc.indexOf('await warmRateLimitStore()');
    const listenAt = indexSrc.indexOf('app.listen(PORT');
    assert.ok(warmAt > 0, 'warmRateLimitStore() ကို မ ခေါ်ရသေး');
    assert.ok(listenAt > 0, 'app.listen မ တွေ့ရ');
    assert.ok(warmAt < listenAt, 'warm-up သည် listen မတိုင်မီ ဖြစ်ရမည်');
  });
});

// ============================================================
//  🚀 2026-12-03 — deploy pipeline hardening (D-3 · M-2)
// ------------------------------------------------------------
//  D-3 — health 200 ဖြစ်သော်လည်း SPA fallback / public listing / nginx လမ်း ကျနေနိုင်သည်။
//  ယခင် update.sh က `/api/health` သာ စစ်သဖြင့် လူ မြင်ရသည့် လမ်း ကျခြင်းကို မ သိခဲ့ပါ။
//  M-2 — alert sender က token ကို settings DB မှ ဖတ်သဖြင့် DB ကျချိန် alert ကိုယ်တိုင် မ ပို့နိုင်။
// ============================================================
describe('post-deploy smoke — health အပြင် public/login/listing (deploy/update.sh)', () => {
  const sh = read('deploy/update.sh');

  it('smoke လမ်း ၇ ခု — home · login · admin(/app) · auth · listing · sitemap · media', () => {
    assert.match(sh, /SITE_URL/);
    assert.match(sh, /smoke_check "\/"\s+"200" 'id="root"'/);
    assert.match(sh, /smoke_check "\/login"\s+"200" 'id="root"'/);
    // admin app ၏ တကယ့် route က `/app` (App.jsx) — `/admin` မ ဟုတ်
    assert.match(sh, /smoke_check "\/app"\s+"200" 'id="root"'\s+"admin shell \(\/app\)"/);
    assert.ok(!/smoke_check "\/admin"/.test(sh), '/admin သည် route မ ရှိ — smoke မ လုပ်ရ');
    assert.match(sh, /smoke_check "\/api\/auth\/me"\s+"200" '"user":null'/);
    assert.match(sh, /smoke_check "\/api\/public\/properties\?per_page=1"\s+"200"/);
    assert.match(sh, /smoke_check "\/sitemap\.xml"\s+"200" '<urlset'/);
  });

  it('media (public upload) လမ်းကို 404 မျှော်လင့်ပြီး · body marker ကို တကယ် စစ်ရမည်', () => {
    assert.match(sh, /smoke_check "\/uploads\/photo\/__smoke_missing__\.webp"\s+"404"/);
    assert.match(sh, /grep -qF -- "\$marker"/);
  });

  it('health ပြီးနောက် smoke ပြီး မှ record_event ဖြစ်ရမည်', () => {
    const healthAt = sh.indexOf('HEALTH_OK');
    const smokeAt = sh.indexOf('post-deploy smoke');
    // ပထမဆုံး `record_event deploy` က trap EXIT ထဲ (line ~35) ဖြစ်သဖြင့် — ေနာက်ဆုံး (ok) ကို ယူသည်
    const recordAt = sh.lastIndexOf('record_event deploy');
    assert.ok(healthAt > 0 && smokeAt > healthAt, 'smoke သည် health စစ်ပြီးနောက် ဖြစ်ရမည်');
    assert.ok(recordAt > smokeAt, 'smoke သည် record_event မတိုင်မီ ဖြစ်ရမည်');
  });

  it('smoke ကျလျှင် rollback လမ်းညွှန်ဖြင့် ရပ်ရမည် (exit 1)', () => {
    const at = sh.indexOf('post-deploy smoke ကျ');
    assert.ok(at > 0, 'smoke ကျသည့် branch မ တွေ့ရ');
    const after = sh.slice(at);
    assert.match(after, /rollback\.sh/);
    assert.match(after, /exit 1/);
  });
});

describe('alert sender — DB မမှီခိုသော env လမ်း (M-2)', () => {
  const src = read('deploy/umtk-alert.mjs');

  it('TG_TOKEN / TG_CHAT_ID ကို env မှ အရင် ဖတ်ရမည်', () => {
    assert.match(src, /process\.env\.TG_TOKEN/);
    assert.match(src, /process\.env\.TG_CHAT_ID/);
  });

  it('env မရှိမှ DB (cloudConfig) သို့ ရောက်ရမည်', () => {
    const envAt = src.indexOf('process.env.TG_TOKEN');
    const dbAt = src.indexOf('await cloudConfig()');
    assert.ok(envAt > 0 && dbAt > envAt, 'DB ကို env ပြီးမှ ဖတ်ရမည်');
  });

  it('token ကို ဖိုင် 0600 သို့ ရွှေ့သည့် script ရှိရမည် (stdout တွင် token မ ပြရ)', () => {
    const mig = read('deploy/write-alert-env.mjs');
    assert.match(mig, /0o600/);
    assert.match(mig, /TG_TOKEN=/);
    assert.ok(!/console\.log\([^\n]*\.tg_token/.test(mig), 'token ကို stdout မ ရေးရ');
  });
});

// ============================================================
//  🚀 2026-12-03 — host ပေါ် တင်ရန် ၃ ခုကို တစ်ခုတည်း command (apply script)
// ------------------------------------------------------------
//  restart policy · alert env · heartbeat — တစ်ခုချင်း လက်ဖြင့် run ခြင်းကို တစ်ချက်
//  တည်းသို့ စုသည်။ guard က — ① ၃ ခုလုံး ပါမှု ② `systemctl restart` မ ပါမှု (လည်ပတ်နေမှုကို
//  မ ထိရ) ③ token/URL ကို stdout တွင် မ ပြမှု (secret မ ရှုတ်ထွက်ရ) တို့ကို ကာသည်။
// ============================================================
describe('apply-ops-hardening.sh — host တင်ရန် ၃ ခု တစ်ခုတည်း command', () => {
  const sh = read('deploy/apply-ops-hardening.sh');

  it('၃ ခုလုံး ပါရမည် (restart policy · write-alert-env · HEARTBEAT_URL)', () => {
    assert.match(sh, /install-service-restart-policy\.sh/);
    assert.match(sh, /write-alert-env\.mjs/);
    assert.match(sh, /HEARTBEAT_URL/);
  });

  it('service ကို restart/stop/kill မ လုပ်ရ (လည်ပတ်နေမှုကို မ ထိရ)', () => {
    const code = sh.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');
    assert.ok(!/systemctl\s+(restart|stop|kill)/.test(code), 'apply က service ကို restart/stop/kill မ လုပ်ရ');
  });

  it('root ကိုယ်တိုင် စစ်ပြီး --check mode ရှိရမည်', () => {
    assert.match(sh, /id -u/);
    assert.match(sh, /--check/);
  });

  it('token/URL ကို stdout တွင် မ ပြရ (char count/mask သာ)', () => {
    assert.ok(!/echo[^\n]*\$HEARTBEAT_URL[^\n]*$/.test(sh), 'HEARTBEAT_URL တန်ဖိုးကို မ ပြရ');
    assert.match(sh, /\$\{#HEARTBEAT_URL\}/);
  });

  it('alert env ကို 0600 ဖြင့် ရေးရမည်', () => {
    assert.match(sh, /-m 0600/);
    assert.match(sh, /ALERT_ENV/);
  });
});
