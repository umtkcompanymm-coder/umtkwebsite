// ============================================================
//  Route coverage guard — `client/src/pages/**` ↔ `client/src/App.jsx`
//
//  Route မရှိသော page component သည် dead code ဖြစ်သည် — bundle ထဲ မရောက်သော်လည်း
//  git/checkout တွင် ကျန်နေပြီး နောက်တစ်ချိန် တူညီသော စာမျက်နှာ နှစ်ခု ရှိလာသည့်အခါ
//  (ဥပမာ — `ReportsPage.jsx` ကို `PropertyReportsPage.jsx` မှ တစ်လုံးတည်း ကူးထားခြင်း)
//  တစ်ခုကို ပြင်ရန် ကျန်တစ်ခုက လွဲကျန်နေတတ်သည်။ ဤ test က —
//    (၁) `pages/**/*.jsx` ဖိုင် တိုင်း App.jsx မှ import (route) ဖြစ်ရမည်
//    (၂) App.jsx က import လုပ်သည့် page path တိုင်း disk တွင် ရှိရမည် (typo / rename ဖမ်းရန်)
//
//  မှတ်ချက် — App.jsx က comment များ ဖယ်ပြီးမှ ရည်ညွှန်းချက် ရှာသည် (မဟုတ်လျှင်
//  comment ထဲက ဖိုင် path က "route ရှိသည်" ဟု မှားယွင်းစွာ သတ်မှတ်ခံရမည်)။
//  `*.test.jsx` နှင့် `__tests__/` များသည် page အစစ် မဟုတ်သဖြင့် ချန်ထားသည်။
// ============================================================
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.join(__dirname, '..');

/**
 * block comment နှင့် // comment line များကို ဖယ်ထားသော App.jsx။
 * မှတ်ချက် — regex တစ်ခုတည်းဖြင့် `/* … *​/` ကို ဖျက်လျှင် **မဖြစ်ပါ** — URL ('https://*…') ထဲက
 * `/*` ကို block comment အစ ထင်ပြီး code အပိုင်းကြီး ပျောက်သွားနိုင်သည်။ ထို့ကြောင့် line အလိုက်သာ ဖယ်သည်။
 */
function stripComments(source) {
  const out = [];
  let inBlock = false;
  for (const line of source.split('\n')) {
    const t = line.trim();
    if (inBlock) {
      if (t.includes('*/')) inBlock = false;
      continue;
    }
    if (t.startsWith('/*')) {
      if (!t.includes('*/')) inBlock = true;
      continue;
    }
    if (t.startsWith('//') || t.startsWith('*')) continue; // line comment / JSDoc အဆက်
    out.push(line);
  }
  return out.join('\n');
}

const APP = stripComments(fs.readFileSync(path.join(SRC, 'App.jsx'), 'utf8'));

/** App.jsx မှ ရည်ညွှန်းထားသည့် page path များ (`pages/...` အဖြစ် normalize) */
function referencedPages() {
  const out = new Set();
  const re = /['"](\.\/pages\/[^'"]+)['"]/g;
  let m;
  while ((m = re.exec(APP))) out.add(m[1].replace('./', ''));
  return out;
}

/** `pages/` အောက်ရှိ page component ဖိုင်များ (test ဖိုင် မပါ) */
function pageFiles(dir = path.join(SRC, 'pages'), out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name === '__tests__') continue;
      pageFiles(full, out);
    } else if (e.name.endsWith('.jsx') && !e.name.endsWith('.test.jsx')) {
      out.push(path.relative(SRC, full).split(path.sep).join('/'));
    }
  }
  return out;
}

// 🧩 2026-11-28 — `pages/**/panel/` သည် **route မဟုတ်သော tab module** များဖြစ်သည်
// (AdminPanel 2,398 လိုင်း → `panel/` ၁၂ ဖိုင် ခွဲပြီး)။ ထို module များသည် App.jsx မှ
// တိုက်ရိုက် မ import ဘဲ page ဖိုင် (AdminPanel.jsx) မှ import ဖြစ်သည် — ထို့ကြောင့်
// ဤစစ်ချက်ကို "App.jsx မှ import" အစား "page ဖိုင် တစ်ခုခုမှ import" အဖြစ် ဆက်လက် စစ်သည်
// (dead module ကို ဖမ်းနိုင်သည့် အာမခံချက် မ လျော့ပါ)။
const isPanelModule = (f) => f.includes('/panel/');

// `pages/<dir>/panel/` အောက်ရှိ module (.jsx + .js) — test ဖိုင် မပါ
// (block comment ထဲ `*/` မထည့်ရ — ဤနေရာတွင် line comment သုံးသည်)
function panelModules(out = []) {
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) { if (e.name !== '__tests__') walk(full); continue; }
      if (/\.test\.jsx?$/.test(e.name)) continue;
      if (/\.(jsx|js)$/.test(e.name)) out.push(path.relative(SRC, full).split(path.sep).join('/'));
    }
  };
  walk(path.join(SRC, 'pages'));
  return out.filter(isPanelModule);
}

describe('route coverage — page ဖိုင် တိုင်း App.jsx မှ import ဖြစ်ရမည်', () => {
  const referenced = referencedPages();
  const files = pageFiles();

  test('guard ကိုယ်တိုင် အလုပ်လုပ်နေသည် (regex / directory walk ပျက်လျှင် အလွတ် pass မဖြစ်စေရ)', () => {
    expect(files.length, 'pages/**/*.jsx ဖိုင် ရှာမတွေ့ပါ — route coverage guard ပျက်နေသည်').toBeGreaterThan(30);
    expect(referenced.size, 'App.jsx မှ page path ရှာမတွေ့ပါ — route coverage guard ပျက်နေသည်').toBeGreaterThan(30);
  });

  test('route မရှိသော (orphan) page ဖိုင် မရှိရ', () => {
    const orphans = files.filter((f) => !isPanelModule(f) && !referenced.has(f));
    expect(
      orphans,
      `Route မရှိသော page ဖိုင် — App.jsx မှ import မဖြစ်ပါ (ဖျက်ပါ သို့မဟုတ် App.jsx တွင် route ထည့်ပါ):\n  ${orphans.join('\n  ')}`
    ).toEqual([]);
  });

  test('panel/ tab module တိုင်း page ဖိုင် တစ်ခုခုမှ import ဖြစ်ရမည် (dead tab မရှိရ)', () => {
    const panels = panelModules();
    expect(panels.length, 'panel/*.jsx|js ရှာမတွေ့ပါ — guard ပျက်နေသည်').toBeGreaterThan(5);
    const dead = panels.filter((target) => {
      const base = target.split('/').pop();
      const dirPrefix = target.slice(0, target.lastIndexOf('/') + 1);
      return !files.some((f) => {
        if (f === target) return false;
        const src2 = fs.readFileSync(path.join(SRC, f), 'utf8');
        return src2.includes(`panel/${base}`) || (f.startsWith(dirPrefix) && src2.includes(`./${base}`));
      }) && !panels.some((p) => {
        if (p === target) return false;
        return fs.readFileSync(path.join(SRC, p), 'utf8').includes(`./${base}`);
      });
    });
    expect(dead, `ဘယ်သူမှ import မ လုပ်သည့် panel module (dead code):\n  ${dead.join('\n  ')}`).toEqual([]);
  });

  test('App.jsx မှ import လုပ်သည့် page path တိုင်း disk တွင် ရှိရမည် (renamed / typo ဖြစ်နေလျှင် ပေါ်မည်)', () => {
    const missing = [...referenced].filter((f) => !fs.existsSync(path.join(SRC, f)));
    expect(
      missing,
      `App.jsx က import လုပ်နေသော်လည်း disk တွင် မရှိသော page ဖိုင် (lazy import ကျိုးသည်):\n  ${missing.join('\n  ')}`
    ).toEqual([]);
  });
});
