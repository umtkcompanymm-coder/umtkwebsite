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

describe('pm2 / systemd — memory cap + log rotation', () => {
  it('ecosystem.config.cjs တွင် max_memory_restart နှင့် instances: 1 ရှိရမည်', () => {
    const eco = read('server/ecosystem.config.cjs');
    assert.match(eco, /max_memory_restart:/);
    assert.match(eco, /instances:\s*1,/);   // in-process schedulers ကြောင့် 1 သာ
    assert.match(eco, /name:\s*'re-app'/);
  });

  it('setup.sh က ecosystem ဖြင့် ဖွင့်ပြီး log rotation ကို ချိန်ညှိရမည်', () => {
    const sh = read('deploy/setup.sh');
    assert.match(sh, /pm2-logrotate:max_size/);
    assert.match(sh, /pm2-logrotate:retain/);
    assert.match(sh, /ecosystem\.config\.cjs/);
  });

  it('systemd drop-in တွင် MemoryMax/High ရှိရမည် (host က systemd ဖြင့် run သည်)', () => {
    const unit = read('deploy/re-app-limits.conf');
    assert.match(unit, /\[Service\]/);
    assert.match(unit, /MemoryMax=\d+M/);
    assert.match(unit, /MemoryHigh=\d+M/);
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
