// ============================================================
//  🤖 chatRag — Website chatbot အတွက် RAG guard (pure functions + wiring)
// ------------------------------------------------------------
//  ဖြစ်ခဲ့သည် — chatbot က rule-based pattern တွေမှာမဟုတ်တဲ့ မေးခွန်းတွေကို
//  "အဖြေ မရှိသေးပါ" ဆိုပြီး ပြန်ပြန် တူညီသော အဖြေပဲ ပေးနေသည် (site က မှားပြီး ကျေးဇူးပြုပါက
//  ကုမ္ပဏီအမှန်တကယ် ကျေနပ်ချလိုက်တာ)။
//
//  ဖြေနည်း — **RAG + prompt** (သင့် site အချက်အလက်ကို context အဖြစ် ပေးပို့တာ)။ fine-tune မလိုပါ —
//  dataset (၅၀၀+ pairs) မရှိလောက်ပါ · RAG က အဖြေကို ချက်ချင်းစာရင်နဲ့ တိုက်ရိုက် စာရင်းနဲ့ ကိုက်ညီစေတယ်။
//
//  ဒီ test က (၁) retrieval/prompt helper တွေ မှန်ကန်လား (၂) guardrail prompt မှာ ဘာတွေ ပါပြီးလဲ (၃) public.js က
//  AI step ကို တိုက်ရိုက် ခေါ်နေပြီး **နောက်ဆုံးအဆင့်တွင်သာ** ခေါ်နေလား ဆိုတာ စစ်ပါတယ်။
// ============================================================
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  chatTokens,
  scoreText,
  pickTop,
  buildContextBlock,
  buildSystemPrompt,
  cleanAnswer,
  askBot,
} from '../src/lib/chatRag.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const SERVER_ROOT = path.join(here, '..');
import { readRouteSource } from './routeSource.js';
const read = (rel) => fs.readFileSync(path.join(SERVER_ROOT, rel), 'utf8');
// 🧩 R10 — `routes/public.js` ကို `routes/public/` သို့ ခွဲပြီး ⇒ ပေါင်းဖတ်သည်

describe('chatRag — tokenize / score', () => {
  it('မေးခွန်းကို စကားပိုင်းတွေ ပြောင်းပြီး token filter လုပ်သည်', () => {
    assert.deepEqual(chatTokens('မန္တလေး တိုက်ခန်း'), ['မန္တလေး', 'တိုက်ခန်း']);
    assert.deepEqual(chatTokens('Price badge ဆိုတာဘာလဲ?'), ['price', 'badge', 'ဆိုတာဘာလဲ']);
    assert.deepEqual(chatTokens('a ရန် ကြီး မဟုတ်'), ['ရန်', 'ကြီး', 'မဟုတ်'], '1 စာလုံး token ကို မယူရ');
    assert.deepEqual(chatTokens(''), []);
    assert.deepEqual(chatTokens(null), []);
  });

  it('scoreText — စာလုံး ပါဝင်မှုကို ရေမတွက်သည် (case-insensitive)', () => {
    assert.equal(scoreText('ချေးငွေ တွက်စက်', 'ချေးငွေ/အရစ်ကျ တွက်စက် ဆိုတာ'), 2);
    assert.equal(scoreText('mortgage calculator', 'MORTGAGE Calculator ရှိပါတယ်'), 2);
    assert.equal(scoreText('ချေးငွေ', 'တိုက်ခန်း အိပ်ခန်း ၂ ခန်း'), 0);
    assert.equal(scoreText('ချေးငွေ', ''), 0);
    assert.equal(scoreText('', 'anything'), 0);
  });
});

describe('chatRag — pickTop (retrieval)', () => {
  const rows = [
    { id: 1, text: 'ချေးငွေ တွက်စက် ဆိုတာ' },
    { id: 2, text: 'ချေးငွေ အရစ်ကျ လစဉ် တွက်စက် နှုန်းနှင့် အများဆုံး သက်တမ်း' },
    { id: 3, text: 'နေထိုင်ကွင်း အလင်ရွှင်စက် ဆိုတာ' },
  ];

  it('အကိုက်ညီမှု အမြင့်ဆုံးကို အပေါ်ထားပြီး n အလိုက် ဖြတ်သည်', () => {
    const top = pickTop('ချေးငွေ တွက်စက်', rows, 2);
    assert.equal(top.length, 2);
    assert.equal(top[0].id, 2, 'token ၂ ခု ကိုက်ညီတဲ့ဟာ အပေါ်မှာ ရှိရမယ်');
  });

  it('score 0 ကို မယူပါ — မကိုက်ညီတဲ့ content များ prompt ထဲ မရောက်စေရ', () => {
    assert.deepEqual(pickTop('ချေးငွေ တွက်စက်', rows, 5).map((r) => r.id), [2, 1]);
    assert.deepEqual(pickTop('အလုံးမရှိသော မေးခွန်း', rows, 5), []);
    assert.deepEqual(pickTop('ချေးငွေ', null, 3), []);
  });

  it('tie ဖြစ်လျှင် id အကြီးဆုံး (အသစ်ဖြစ်လောက်) ကို ဦးစားပေးသည်', () => {
    const tie = [{ id: 5, text: 'ချေးငွေ' }, { id: 9, text: 'ချေးငွေ ထိုင်' }];
    assert.equal(pickTop('ချေးငွေ', tie, 2)[0].id, 9);
  });
});

describe('chatRag — buildContextBlock', () => {
  it('FAQ / ဆောင်းပါး / ကြော်ငြာ / ကုန်စရိတ် / site အကျဉ်း အားလုံးကို ပေါင်းစပ်သည်', () => {
    const ctx = buildContextBlock({
      info: { company_name: 'UMTK', phone: '09xxx', about: '' },
      properties: ['- စာရင်း ၁၂ ခု'],
      faqs: [{ question: 'Q1', answer: 'A1' }],
      articles: [{ title: 'K1', excerpt: 'K1 body' }],
      announcements: [{ title: 'N1', excerpt: 'N1 msg' }],
    });
    for (const needle of ['UMTK', 'စာရင်း ၁၂ ခု', 'Q1', 'A1', 'K1 body', 'N1 msg']) {
      assert.ok(ctx.includes(needle), `context ထဲ "${needle}" မရှိပါ`);
    }
    assert.ok(ctx.includes('## ကြော်ငြာ/အကြောင်းအရာ'), 'ကြော်ငြာ section header ပါရမယ်');
  });

  it('ဗလာ field (အလွတ်) ကို ချန်မထားပါ — အလွတ် ကျန်ရှိန်မှု မရှိစေရ', () => {
    const ctx = buildContextBlock({ info: { company_name: 'UMTK', tagline: '', about: null }, faqs: [], articles: [], announcements: [], properties: [] });
    assert.ok(ctx.includes('UMTK'));
    assert.ok(!/\b-\s*:/.test(ctx), '"- :" ဟုတ်တဲ့ ဗလာ entry မရှိရ');
    assert.ok(!ctx.includes('undefined'), 'undefined မဖြစ်ရ');
  });

  it('context ကို ကန့်သတ်ထားသည် (prompt budget ကာကွယ်ရန်)', () => {
    const huge = 'က'.repeat(6000);
    const ctx = buildContextBlock({ info: { about: huge }, faqs: [], articles: [], announcements: [], properties: [] });
    assert.ok(ctx.length <= 4100, `context ရှည်နေပါသည် — ${ctx.length} chars`);
  });

  it('ဘာမှမပါလျှင် ဗလာ string ပြန်သည် (Gemini ကို မပို့ရ)', () => {
    assert.equal(buildContextBlock({}), '');
    assert.equal(buildContextBlock(), '');
  });
});

describe('chatRag — buildSystemPrompt (guardrail)', () => {
  it('မြန်မာဘာသာ prompt တွင် "CONTEXT သာ အခြေခံရမည်" စည်းမျဉ်း ပါရမယ်', () => {
    const s = buildSystemPrompt('my');
    assert.match(s, /CONTEXT/);
    assert.match(s, /မသိပါ/);
    assert.match(s, /မလေးပြီး မမှားမယ်/, 'မှားလို့ မဟုတ် (hallucination) ဆိုတာ ပါရမယ်');
  });

  it('အတွင်းအချက်အလက် မဖော်ရန် ပိတ်ဆိုင်းချက် ပါရမယ် (OTP/password/admin/API key)', () => {
    const s = buildSystemPrompt('my');
    for (const needle of ['OTP', 'password', 'API key', 'admin', 'database']) {
      assert.ok(s.includes(needle), `guardrail မှာ "${needle}" ပါပြီးမရှိပါ`);
    }
  });

  it('ဈေးနှုန်းကို ခန့်မှန်းဟု ပြောရန် ညွှန်ကန်ပါမယ်', () => {
    assert.match(buildSystemPrompt('my'), /ခန့်မှန်းချက်သာ/);
  });

  it('အခြားဘာသာများ (en/zh) — prompt ကို ရွေးချယ်သုံးပါတယ်', () => {
    const en = buildSystemPrompt('en');
    assert.match(en, /Answer ONLY from the CONTEXT/);
    assert.match(en, /Answer in English/);
    const zh = buildSystemPrompt('zh');
    assert.match(zh, /只能依据/);
    assert.match(zh, /请用中文回答/);
    assert.equal(buildSystemPrompt(), buildSystemPrompt('my'), 'lang မပေးလျှင် မြန်မာဘာသာသာ');
  });
});

describe('chatRag — cleanAnswer', () => {
  it('code fence / markdown heading / bullet ကို ရှင်းလင်းသည်', () => {
    assert.equal(cleanAnswer('```\nဟိုင်း\n```'), 'ဟိုင်း');
    assert.equal(cleanAnswer('### ခေါင်းစဉ်\nအကြောင်း'), 'ခေါင်းစဉ်\nအကြောင်း');
    assert.equal(cleanAnswer('* အချက်တစ်\n* အချက်နှစ်'), '- အချက်တစ်\n- အချက်နှစ်');
    assert.equal(cleanAnswer('ကုမ္ပဏီက **UMTK** ပါ'), 'ကုမ္ပဏီက UMTK ပါ', 'bold/italic markdown မကျန်စေရ (chat bubble မှာ ** ပေါ်မစေ)');
    assert.equal(cleanAnswer('__အလေးအနက်__ စာလုံး'), 'အလေးအနက် စာလုံး');
  });

  it('ဗလာ/အလွတ် → null (caller က fallback သွားမယ်)', () => {
    assert.equal(cleanAnswer(''), null);
    assert.equal(cleanAnswer('   \n  '), null);
    assert.equal(cleanAnswer(null), null);
    assert.equal(cleanAnswer(undefined), null);
  });

  it('အလွန်ရှည် စာသားကို ဖြတ်သည်', () => {
    const out = cleanAnswer('က'.repeat(3000));
    assert.ok(out.length <= 1201, `ဖြတ်မထား — ${out.length}`);
    assert.ok(out.endsWith('…'));
  });
});

// ⚙️ askBot guard — key မရှိ/အချိန်ကုန်ချိန် မရှိစေ (bot က အလုပ်မလုပ်ခြင်း = silent failure မဖြစ်ရ)
// ⚠️ မှတ်ချက် — Gemini API ကို မြန်မာ/တရုတ် network ကနေ ခေါ်လို့ မရ ("User location is not supported")။
//    အတွက် **live e2e စမ်းခြင်းကို ဒီ test မှာ မလုပ်ထား** — အောက်က guard တွေက environment-independent သာ စစ်တယ်။
describe('askBot — result shape + cache', () => {
  it('cache ထဲမှာ {answer, provider} အပြည့် result ထည့်သည် (string မဟုတ် — ဒါမကြောင်းဆိုလျှင် cache hit အခါ AI step ကျော်မည်)', () => {
    const src = read('src/lib/chatRag.js');
    assert.match(src, /setCached\(key, result\)/);
    assert.match(src, /const result = answer \? \{ answer, provider: out\.provider \} : null;/);
    assert.match(src, /if \(hit && hit\.expires > Date\.now\(\)\) return hit\.value;/);
  });
});

describe('askBot — fail-safe guards', () => {
  it('မေးခွန်း မရှိ/တိုလျှင် null (network မခေါ်)', async () => {
    assert.equal(await askBot(''), null);
    assert.equal(await askBot('   '), null);
    assert.equal(await askBot('abc'), null, 'token မရင့်လောက်သော မေးခွန်း မခေါ်ရ');
  });

  it('throw မလုပ်ဘူး — ခေါ်တာ မအလုပ်လုပ်ခဲ့လည်း caller အမှားမရှိစေ', async () => {
    // key မရှိရှိ မရှိစေ — ရလဒ်က {answer, provider} သို့ null သာ ဖြစ်ရမယ် (throw မဟုတ်ရ)
    const r = await askBot('ဒါက မေးခွန်း စမ်းသပ်ချက် ဖြစ်ပါတယ်');
    const ok = r === null || (typeof r?.answer === 'string' && typeof r?.provider === 'string');
    assert.ok(ok, '{answer, provider} သို့ null သာ ပြန်ရမယ်');
  });
});

// ⚙️ wiring guard — public.js မှာ AI step ကို ဘယ်လို ခေါ်နေလဲ စစ်သည် (regression ကာကွယ်ရန်)
describe('public.js — AI step wiring (last resort only)', () => {
  const src = readRouteSource('public');
  const fn = src.slice(src.indexOf('async function searchSiteContent'));

  it('chatRag ကို import လုပ်ထားပြီး askBot ကို ခေါ်နေသည်', () => {
    assert.match(src, /import \{ askBot \} from '(?:\.\.\/)+lib\/chatRag\.js'/);
    assert.match(fn, /await askBot\(/);
  });

  it('AI step — rule-based/ဆောင်းပါး/ကြော်ငြာ ဘာမှ မရတော့မှသာ ခေါ်သည် (ကုန်စရိတ် + အမှား ကာကွယ်)', () => {
    const step = fn.slice(fn.indexOf('AI step (last resort)'));
    assert.ok(step.length > 0, 'AI step block ပျောက်နေသည်');
    assert.match(step, /!out\.answer && !out\.articles\.length && !out\.announcements\.length/);
    assert.ok(
      step.indexOf('await askBot(') < step.indexOf('// 5) မသိတဲ့မေးခွန်း'),
      'AI step က "မသိတဲ့မေးခွန်း" fallback မတိုင်မီ ရှိရမယ်'
    );
  });

  it('AI step က **propertyIntent early-return မတိုင်မီ** ရှိရမယ် (2026-10-06 live-test bug)', () => {
    // regression — AI step က propertyIntent return အောက်မှာ ရှိခဲ့လျှင် rule-based parser က
    // "ငှားရန် လျှောက်ဆိုင်တဲ့အခါ ဘယ်ဒေတာတွေကြည့်ရမလဲ" ကို filter အဖြစ် တွယ်သည့်
    // မေးခွန်းတွေအတွက် AI ကို ဘယ်တော့မှ မခေါ်ဘဲ နဂရိတ် "မသိ" ဖြေပေးခဲ့သည်။
    const at = fn.indexOf('await askBot(');
    const ret = fn.indexOf('if (propertyIntent) return out;');
    assert.ok(at > 0 && ret > 0, 'AI step / propertyIntent return နှစ်ခုလုံး ရှိရမယ်');
    assert.ok(at < ret, 'AI step က propertyIntent early-return မတိုင်မီ ထားရမယ်');
    // ရလဒ် (rows) ရှိပြီးဆိုလျှင်သာ AI ကို ကျော်မယ် (ကုန်စရိတ်)
    assert.match(fn, /!\(propertyIntent && opts\.hasResults\)/);
    assert.match(src, /hasResults: rows\.length > 0/, 'route က property ရလဒ်ရှိမှုကို ပို့ပေးရမယ်');
  });

  it('AI အဖြေ ရရှိလျှင် aiAnswer flag ပြပြီး — "မသိ" fallback ကို ကျော်သည်', () => {
    const step = fn.slice(fn.indexOf('AI step (last resort)'));
    assert.match(step, /if \(ai && ai\.answer\) \{/);
    assert.match(step, /out\.aiAnswer = true/);
    assert.match(step, /out\.aiProvider = ai\.provider/, 'ဘယ် provider က ဖြေတာ မှတ်တမ်းတင်ရမယ်');
  });

  it('key မရှိ/အမှားတွေကို swallow လုပ်ပြီး rule-based အဖြေကို ဆက်လက် ပေးသည် (bot က အလုပ်မလုပ်)', () => {
    const step = fn.slice(fn.indexOf('AI step (last resort)'));
    assert.match(step, /catch \{[^}]*\}\s*\}/, 'askBot ကို try\/catch ထဲ ခေါ်ထားရမယ်');
    assert.ok(step.includes('/* AI step'), 'catch comment ပါရမယ်');
  });

  it('ဘာသာကို route က (?lang) pass လုပ်သည်', () => {
    assert.match(src, /searchSiteContent\(q, propertyIntent, \{ lang: langOf\(req\)/);
  });

  it('AI အဖြေ က chatbot_logs မှာ "ဖြေပြီး" အဖြစ် မှတ်တမ်းရှိပါ (learning loop မဖျက်စေရ)', () => {
    assert.match(src, /Boolean\(content\?\.answer \|\| featureAnswer\)/);
  });

  it('rate limit က AI step အတွက်လည်း အလုပ်လုပ်သည် (တစ် endpoint တည်းကို ကာကွယ်)', () => {
    assert.match(src, /router\.post\('\/ai\/search', aiSearchLimit/);
    assert.match(src, /max: 20, keyPrefix: 'aisearch'/);
  });
});
