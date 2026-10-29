#!/usr/bin/env node
// ============================================================
//  lh:ci — Lighthouse CI runner with per-group score budgets
//  Run:  cd server && npm run lh:ci        (server must be up)
//
//  ✔ public စာမျက်နှာ (home · properties · contact · login · detail)
//  ✔ admin စာမျက်နှာ (`/app/**`) — login cookie ဖြင့် ဝင်ပြီးမှ စစ်သည်
//  ✔ desktop + mobile preset (LH_CI_PRESETS=desktop,mobile)
//  ✔ အုပ်စု (public/admin) အလိုက် threshold — အောက်ရောက်လျှင် exit 1 (CI ကျ)
//
//  Env (all optional):
//    LH_CI_URL            base URL                    (default http://localhost:3001)
//    LH_CI_PRESETS        desktop | desktop,mobile    (default desktop)
//    LH_CI_PAGES          public (desktop) paths      (default /,/properties,/contact,/login + detail)
//    LH_CI_PAGES_MOBILE   public (mobile) paths       (default /)
//    LH_CI_ADMIN          '1' → admin စာမျက်နှာများ စစ် (login လိုသည်)
//    LH_CI_ADMIN_PAGES    admin paths (non-mobile)    (default /app,/app/properties)
//    LH_CI_ADMIN_PAGES_MOBILE admin paths (mobile)    (default /app)
//    LH_CI_LOGIN          "user:pass"                 (required; no defaults)
//    LH_CI_UNLOCK_ADMIN   '1' → audit user ၏ must_change_password ကို ဖျက်
//                                (⚠️ throwaway CI DB အတွက်သာ — CI workflow သာ သတ်မှတ်သည်)
//    LH_<CAT>_MIN[_<GROUP>][_<PRESET>]  thresholds — ဥပမာ LH_PERF_MIN_ADMIN=0.55
//                                (CAT = PERF · A11Y · BP · SEO — server/src/lib/lhBudget.js)
//    CHROME_PATH          Chrome executable (auto-detected if unset)
//
//  Exit code 1 → ရမှတ်တစ်ခုခု threshold အောက် (သို့) admin audit တောင်းထားသော်လည်း
//  login မဖြစ်ခြင်း (login screen ကို "admin page" အဖြစ် စစ်မိခြင်းကို ကာသည်)။
// ============================================================
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { launch } from 'chrome-launcher';
import lighthouse from 'lighthouse';
import { CATEGORIES, buildAuditPlan, slugFor, thresholdsFor } from '../src/lib/lhBudget.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BASE = (process.env.LH_CI_URL || 'http://localhost:3001').replace(/\/+$/, '');
const OUT_DIR = path.resolve(__dirname, '../../lighthouse/ci');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** preset → Lighthouse flags (⚠️ Lighthouse 13 Node API က `preset` flag ကို ignore လုပ်သည်
 *  (desktop ဖြစ်မသွား) — formFactor/screenEmulation/throttling ကို တိုက်ရိုက် သတ်မှတ်ရမည်) */
function flagsFor(preset, chromePort, extraHeaders) {
  const flags = {
    port: chromePort,
    output: 'json',
    onlyCategories: CATEGORIES,
    formFactor: preset,
    screenEmulation: preset === 'desktop'
      ? { mobile: false, width: 1350, height: 940, deviceScaleFactor: 1, disabled: false }
      : { mobile: true, width: 412, height: 823, deviceScaleFactor: 1.75, disabled: false },
    throttlingMethod: preset === 'desktop' ? 'provided' : 'simulate',
    throttling: preset === 'desktop'
      ? { rttMs: 40, throughputKbps: 10240, cpuSlowdownMultiplier: 1 }
      : { rttMs: 150, throughputKbps: 1638.4, cpuSlowdownMultiplier: 4, requestLatencyMs: 562.5, downloadThroughputKbps: 1474.56, uploadThroughputKbps: 675 },
    logLevel: 'error',
    maxWaitForLoad: 45000,
  };
  // admin စာမျက်နှာများအတွက် session cookie ကို request တိုင်းတွင် ပါစေသည်
  if (extraHeaders) flags.extraHeaders = extraHeaders;
  return flags;
}

/** Set-Cookie header များမှ `name=value; name2=value2` ပြန်ထုတ်သည် (Cookie request header အတွက်) */
function cookieHeaderFrom(res) {
  const raw = typeof res.headers.getSetCookie === 'function'
    ? res.headers.getSetCookie()
    : (res.headers.raw?.()['set-cookie'] || []);
  return raw.map((c) => String(c).split(';')[0]).filter(Boolean).join('; ');
}

/**
 * Admin session ယူသည် — POST /api/auth/login → (OTP လိုလျှင် dev code ဖြင့် verify) → Cookie header။
 * CI (AUTO_SETUP fresh DB) တွင် OTP ပိတ်ထားသဖြင့် တစ်ဆင့်တည်း ပြီးသည်။
 * @returns {Promise<{cookieSession:string, user:object}>}
 */
async function loginSession() {
  const login = process.env.LH_CI_LOGIN;
  if (!login || !login.includes(':')) {
    throw new Error('LH_CI_LOGIN must be set as "user:pass" (no default credentials in CI script)');
  }
  const [username, ...rest] = String(login).split(':');
  const password = rest.join(':');
  if (!username || !password) {
    throw new Error('LH_CI_LOGIN must include both username and password');
  }
  const post = (url, body, cookie) =>
    fetch(`${BASE}${url}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
      body: JSON.stringify(body),
    });

  const res = await post('/api/auth/login', { username, password });
  let body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`login မအောင် (${res.status}): ${body.error || 'unknown'}`);

  let cookie = cookieHeaderFrom(res);
  if (body.otp_required) {
    // Dev/test server (OTP_DEV_ECHO=1) တွင် code ပါလာသည် — ထို့ကြောင့် flow ကို အဆုံးထိ ဆက်နိုင်သည်
    if (!body.dev_code) {
      throw new Error(
        `audit user (${username}) တွင် OTP လိုနေသည် (method: ${body.method || '?'}) — ` +
        'CI DB တွင် otp_enabled ပိတ်ထားရမည်၊ local တွင် OTP_DEV_ECHO=1 ဖြင့် server စတင်ပါ',
      );
    }
    const res2 = await post('/api/auth/verify-otp', { username, code: body.dev_code }, cookie);
    body = await res2.json().catch(() => ({}));
    if (!res2.ok) throw new Error(`verify-otp မအောင် (${res2.status}): ${body.error || 'unknown'}`);
    cookie = cookieHeaderFrom(res2) || cookie;
  }

  // must_change_password=true ဖြစ်နေလျှင် AdminLayout က ForcePasswordChange ဖန်သားပြင်ကိုသာ ပြသည်
  // → admin page အစစ် မဟုတ်တော့သဖြင့် ရမှတ်ကို မယုံရ (CI fresh DB တွင် အမြဲ true ဖြစ်သည်)
  if (body.user?.must_change_password) {
    if (String(process.env.LH_CI_UNLOCK_ADMIN || '') !== '1') {
      throw new Error(
        `audit user (${username}) တွင် must_change_password=true — admin page အစစ် မပေါ်ဘဲ ` +
        'password ပြောင်းရန် ဖန်သားပြင် စစ်မိမည်။ CI DB အတွက်သာ LH_CI_UNLOCK_ADMIN=1 သတ်မှတ်ပါ',
      );
    }
    const { pool } = await import('../src/db.js');
    await pool.query('UPDATE users SET must_change_password = false WHERE username = $1', [username]);
    await pool.end();
    console.log(`🔓 ${username} — must_change_password ဖျက်လိုက်သည် (LH_CI_UNLOCK_ADMIN=1 · throwaway DB only)`);
  }
  return { cookieSession: cookie, user: body.user || {} };
}

/** Auto-discover one property detail page (needs seeded data — CI workflow runs npm run seed) */
async function discoverDetailPaths() {
  try {
    const res = await fetch(`${BASE}/api/public/properties?limit=1`);
    const data = await res.json();
    const id = data?.items?.[0]?.id;
    return id ? [`/properties/${id}`] : [];
  } catch (e) {
    console.warn('⚠  could not discover property detail page:', e.message);
    return [];
  }
}

async function run() {
  const plan = buildAuditPlan(process.env);
  const wantAdmin = plan.some((s) => s.group === 'admin');
  fs.mkdirSync(OUT_DIR, { recursive: true });

  // admin audit တောင်းထားလျှင် session ကို ကြိုယူသည် — မရလျှင် ဆက်မလုပ်ဘဲ ချက်ချင်း ကျသည်
  // (cookie မပါဘဲ `/app` ကို စစ်လျှင် login screen ရမှတ် ရပြီး "အတု အစိမ်း" ဖြစ်မည်)
  let session = null;
  if (wantAdmin) {
    session = await loginSession();
    console.log(`🔑 admin session ✓ (${session.user.username || process.env.LH_CI_LOGIN || 'admin'} · role ${session.user.role || '?'})`);
  }
  const adminHeaders = session ? { Cookie: session.cookieSession } : null;

  const failures = [];
  const summary = [];

  for (const step of plan) {
    const pages = [...step.pages];
    // detail page ကို public desktop group တွင်သာ ထည့်သည် (seed data လိုသည် · mobile run ကို မလေးစေရ)
    if (step.group === 'public' && step.preset === 'desktop' && !pages.some((p) => p.includes('/properties/') && p !== '/properties')) {
      pages.push(...(await discoverDetailPaths()));
    }
    if (!pages.length) continue;

    const chrome = await launch({
      chromePath: process.env.CHROME_PATH || undefined,
      chromeFlags: ['--headless', '--no-sandbox', '--disable-gpu'],
    });

    try {
      for (const page of pages) {
        const url = BASE + page;
        const thresholds = thresholdsFor({ group: step.group, preset: step.preset, env: process.env });
        console.log(`\n🔍 Auditing ${url} (${step.preset} · ${step.group})…`);
        const auditsFlags = flagsFor(step.preset, chrome.port, step.group === 'admin' ? adminHeaders : null);
        // runtimeError (NO_FCP / NO_NAVSTART စသည်) သည် တစ်ခါတစ်ရံ ဖြစ်တတ်သည် —
        // တစ်ကြိမ်သာ ကျပြီး CI ကို အတု အနီ မဖြစ်စေရန် ရွှေ့ပြီး ပြန်စမ်းသည် (lh-median ၏ နည်းတူ)
        let lhr = null;
        let lastError = null;
        for (let attempt = 1; attempt <= 2; attempt++) {
          try {
            const result = await lighthouse(url, auditsFlags, null);
            lhr = result?.lhr;
          } catch (e) {
            lastError = e.message;
            lhr = null;
          }
          if (lhr && !lhr.runtimeError) break;
          lastError = lhr?.runtimeError?.code || lastError || 'no report produced';
          console.error(`   attempt ${attempt}: ${lastError}`);
          if (attempt < 2) { await sleep(2000); }
        }
        if (!lhr || lhr.runtimeError) {
          failures.push({ preset: step.preset, page, group: step.group, error: lastError });
          continue;
        }

        fs.writeFileSync(path.join(OUT_DIR, `${slugFor(page, step.preset)}.report.json`), JSON.stringify(lhr, null, 2));

        const row = {
          preset: step.preset,
          group: step.group,
          page,
          ...Object.fromEntries(CATEGORIES.map((c) => [c, +(lhr.categories?.[c]?.score ?? -1).toFixed(2)])),
        };
        summary.push(row);
        console.log('   ' + CATEGORIES.map((c) => `${c}: ${row[c]}`).join('  ·  '));

        for (const c of CATEGORIES) {
          const score = lhr.categories?.[c]?.score ?? -1;
          if (score < thresholds[c]) {
            failures.push({ preset: step.preset, page, group: step.group, category: c, score: +score.toFixed(2), min: thresholds[c] });
          }
        }
        await sleep(500); // runs အကြား စက် အနည်းငယ် အနားယူစေရန် (noise လျှော့ရန်)
      }
    } finally {
      try { await chrome.kill(); } catch { /* Windows EPERM on temp-profile cleanup — ignore */ }
    }
  }

  console.log('\n═══════════════ Summary ═══════════════');
  if (summary.length) console.table(summary);
  for (const step of plan) {
    const t = thresholdsFor({ group: step.group, preset: step.preset, env: process.env });
    console.log(`   budget  ${step.preset.padEnd(7)} ${step.group.padEnd(6)} ` +
      CATEGORIES.map((c) => `${c.slice(0, 4)}≥${t[c]}`).join(' · '));
  }
  console.log('Reports →', OUT_DIR);

  if (failures.length) {
    console.error('\n❌ FAILED (below threshold):');
    for (const f of failures) console.error('   ' + JSON.stringify(f));
    process.exit(1);
  }
  console.log('\n✅ All scores meet thresholds');
  process.exit(0);
}

run().catch((e) => { console.error('lh:ci crashed:', e.message || e); process.exit(1); });
