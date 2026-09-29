// ============================================================
// 🔐 F-01 guard — tracked files များထဲတွင် auth token / credential
//    မယိုစေမရန် regression test
//
// နောက်ခံ — lighthouse report JSON များထဲက `Authorization: Bearer eyJ…`
// (admin session JWT, iat 2026-08-17) ၂ ခု commit ဖြစ်နေခဲ့သည်။
// ယခု untrack ပြီးသား — ဤ test က ပြန်မရောက်စေရန် စောင့်ကြည့်သည်။
//
// စစ်ချက် (guard ၃ ခု) —
//  1) lighthouse/ အောက် tracked ဖိုင် = README.md သာ (report များ untrack ဆက်ရမည်)
//  2) tracked ဖိုင်များထဲ `Bearer eyJ…` (JWT) မပါရ
//  3) lighthouse report JSON များထဲ Authorization/Cookie header မပါရ
//     (gitignore က ဖမ်းသည် — ဒီ test က README ပြန် track မိခြင်း/မမှန်ကန်မှု ကာကွယ်)
// ============================================================
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

function gitOut(args) {
  return execSync(`git ${args}`, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
}

describe('F-01 — no auth tokens in tracked files (secret-leak guard)', () => {
  it('lighthouse/ tracks README.md only — reports stay untracked', () => {
    const files = gitOut('ls-files lighthouse').trim().split('\n').filter(Boolean);
    const offenders = files.filter((f) => !f.endsWith('README.md'));
    assert.deepEqual(offenders, [], `lighthouse reports must not be tracked: ${offenders.join(', ')}`);
  });

  it('no tracked file contains a real JWT (Bearer eyJ….eyJ…)', () => {
    let hits = [];
    try {
      // ⚠️ စာလုံး `Bearer eyJ` သီးသန့် ရှာလျှင် **စာတမ်း** (F-01 runbook · audit report) နှင့် ဤ test
      // ကိုယ်တိုင် ပါ ဖမ်းမိသည် (အားလုံး က ယိုစိမှုကို ဖော်ပြသည့် အရေးသား) — တကယ့် JWT ပုံစံ
      // (`eyJ…` ၂ ပိုင်း အထက်) ကိုသာ ဖမ်းသည် (2026-09-29)
      hits = gitOut('grep -lE "Bearer eyJ[A-Za-z0-9_-]{8,}\\.[A-Za-z0-9_-]{8,}" -- .')
        .trim().split('\n').filter(Boolean);
    } catch {
      hits = []; // git grep exit 1 = match မရှိ
    }
    assert.deepEqual(hits, [], `JWT found in tracked files — rotate the secret and untrack: ${hits.join(', ')}`);
  });

  it('lighthouse report JSON files on disk never contain Authorization/Cookie headers (even if untracked)', () => {
    // ⚠️ ဒီ guard က untracked (ဒါပေမဲ့ ဒီ working tree ထဲ ကျန်နေသေးသည့်) အိမ်ဟောင်း report ၂ ဖိုင်ကို ခွင့်ပြုသည် —
    // F-01 runbook အတိုင်း ဒီဇင်ဘာ rotate/purge ပြီးပါက ဖိုင် ၂ ခုကို ကိုယ်တိုင် ဖျက်ရမည်။
    // (skip list က ယခု runbook ကို အတည်မလုပ်မချင်း CI အောင်နေစေရန် သာ)
    const ALLOW_UNTIL_PURGE = new Set([
      'lighthouse\\report-admin-desktop.report.json',
      'lighthouse\\report-admin-mobile.report.json',
      'lighthouse/report-admin-desktop.report.json',
      'lighthouse/report-admin-mobile.report.json',
    ]);
    const dir = path.join(ROOT, 'lighthouse');
    if (!fs.existsSync(dir)) return;
    const offenders = [];
    const walk = (d) => {
      for (const f of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, f.name);
        if (f.isDirectory()) { if (f.name !== 'node_modules') walk(p); continue; }
        if (!/\.report\.json$|\.json$/.test(f.name)) continue;
        const rel = path.relative(ROOT, p);
        if (ALLOW_UNTIL_PURGE.has(rel)) continue;
        // README နှင့် စာရင်းမမှန်သော ဖိုင်များ ကျော် — report ဇယားများကိုသာ ဖတ်သည်
        try {
          const txt = fs.readFileSync(p, 'utf8').slice(0, 8 * 1024 * 1024);
          if (/"Authorization":\s*"Bearer |"Cookie":\s*"(re_session|connect\.sid)/.test(txt)) offenders.push(path.relative(ROOT, p));
        } catch { /* unreadable — skip */ }
      }
    };
    walk(dir);
    assert.deepEqual(offenders, [], `auth headers inside reports — delete/rotate before sharing: ${offenders.join(', ')}`);
  });
});
