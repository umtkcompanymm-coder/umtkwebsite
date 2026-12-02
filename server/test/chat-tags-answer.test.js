// ============================================================
//  🏷 “Tags ဆိုတာဘာလဲ” chatbot အဖြေ — ဖောက်သည် တိုင်ချက် (၂၀၂၆-၁၀-၁၂)
// ------------------------------------------------------------
//  ဖြစ်ခဲ့သည် — အဖြေထဲတွင် “ဥပမာ — ထောင့်ကွက်၊ လမ်းမကြီးကပ်၊ ရေမီးစုံ၊ လှပ…” ဟု
//  ကုဒ်ထဲ ရေးထားသော tag များ ပြခဲ့သည်။ ထို tag များ စာရင်းထဲ တကယ် မရှိသဖြင့်
//  “tag chip ကို နှိပ်ပြီး ရှာလို့ရပါတယ်” ဆိုသည့် စကားနှင့် မကိုက်ညီဘဲ နှိပ်တိုင်း
//  ရလဒ် ၀ ခု ဖြစ်ခဲ့သည်။
//
//  Run:  cd server && node --test test/chat-tags-answer.test.js
// ============================================================
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { tagsAnswerText, normalizedTags } from '../src/lib/tagsAnswer.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const SERVER_ROOT = path.join(here, '..');
import { readRouteSource } from './routeSource.js';
const read = (rel) => fs.readFileSync(path.join(SERVER_ROOT, rel), 'utf8');
// 🧩 R10 — `routes/public.js` ကို `routes/public/` သို့ ခွဲပြီး ⇒ ပေါင်းဖတ်သည်

describe('tagsAnswerText — tag စာရင်းမှ အဖြေ တည်ဆောက်ခြင်း', () => {
  it('ပေးပို့လာသော tag အားလုံး အဖြေထဲ ပါသည် (နှိပ်လို့ရသော chip များနှင့် ကိုက်ညီရန်)', () => {
    const out = tagsAnswerText(['ထောင့်ကွက်', 'လမ်းမတန်း']);
    assert.match(out, /ထောင့်ကွက်/);
    assert.match(out, /လမ်းမတန်း/);
    assert.match(out, /2 ခု/);
    // နှိပ်လို့ရကြောင်း ဆိုသည့် စကား ပါသည် (tag ရှိသဖြင့်)
    assert.match(out, /နှိပ်ပြီး ရှာလို့ရပါတယ်/);
  });

  it('tag မရှိလျှင် “နှိပ်လို့ရတယ်” ဟု မဆိုရ — tag ထည့်နည်းသာ ပြသည်', () => {
    const out = tagsAnswerText([]);
    assert.ok(!out.includes('နှိပ်ပြီး ရှာလို့ရပါတယ်'), `မရှိသော tag ကို နှိပ်လို့ရဟု ဆိုနေသည်: ${out}`);
    assert.match(out, /Admin Panel/);
  });

  it('trim · အလွတ် · ထပ်နေမှု ကို ဖယ်သည် (စာရင်း ရှင်းရန်)', () => {
    const out = tagsAnswerText([' ထောင့်ကွက် ', 'ထောင့်ကွက်', '', null, 'ရေမီးစုံ']);
    assert.match(out, /2 ခု/, 'ထပ်/အလွတ် tag များကို ရေမတွက်ရ');
    assert.equal((out.match(/ထောင့်ကွက်/g) || []).length, 1);
  });

  it('tag အလွန်များလျှင် ဖြတ်သည် (အဖြေ အလွန်ရှည် မဖြစ်ရ)', () => {
    const many = Array.from({ length: 40 }, (_, i) => `tag${i}`);
    const out = tagsAnswerText(many);
    assert.match(out, /tag11/);
    assert.ok(!out.includes('tag12'), 'ကန့်သတ် (default 12) ကို ကျော်နေသည်');
  });

  it('normalizedTags — array မဟုတ်လျှင်လည လုံခြုံ ([] ပြန်)', () => {
    assert.deepEqual(normalizedTags(null), []);
    assert.deepEqual(normalizedTags('ထောင့်ကွက်'), []);
    assert.deepEqual(normalizedTags(['a', 'a', 'b']), ['a', 'b']);
  });
});

// ⚙️ wiring guard — public.js က DB tag စာရင်းကို တကယ် ဆွဲပြီး Tags အဖြေတွင် သုံးကြောင်း
describe('public.js — Tags အဖြေ wiring (ကုဒ်ထဲ ရေးထားသော ဥပမာ tag များ ပြန်မဖြစ်စေရ)', () => {
  const src = readRouteSource('public');

  it('tagsAnswerText ကို import လုပ်ပြီး Tags entry တွင် ခေါ်သည်', () => {
    assert.match(src, /import \{ tagsAnswerText \} from '(?:\.\.\/)+lib\/tagsAnswer\.js'/);
    assert.match(src, /feat\.key === 'tags' \? tagsAnswerText\(await loadTagNames\(\)\)/);
  });

  it('loadTagNames က properties.tags (is_active) မှ DISTINCT tag များသာ ဆွဲသည်', () => {
    const fn = src.slice(src.indexOf('async function loadTagNames'));
    assert.ok(fn.length > 0, 'loadTagNames ပျောက်နေသည်');
    assert.match(fn, /SELECT DISTINCT unnest\(tags\) AS tag FROM properties/);
    assert.match(fn, /is_active = true/);
    // DB မရလျှင် [] (throw မလုပ်ရ — bot အလုပ်ရပ် မဖြစ်စေရ)
    assert.match(fn, /catch \{ return \[\]/);
  });

  it('FEATURE_EXPLANATIONS ၏ ကျန် အဖြေများသည် မူလအတိုင်း (fallback answer ရှိဆဲ)', () => {
    assert.match(src, /out\.answer = feat\.key === 'tags' \?/);
    assert.match(src, /out\.featureAnswer = true/);
    assert.match(src, /answer: '📊 Price Badge ဆိုတာ/);
  });
});
