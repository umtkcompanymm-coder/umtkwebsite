// ============================================================
//  🔀 aiProviders — AI provider failover layer (guard)
// ------------------------------------------------------------
//  ဖြစ်ခဲ့သည် — Gemini API ကို မြန်မာ/တရုတ် network ကနေ ခေါ်လို့ မရ
//  ("User location is not supported")။ အဲဒါကြောင့် project ရဲ့ AI feature အားလုံး (chatbot ·
//  Script Studio · AI ဖော်ပြချက် · ဘာသာပြန်) အေးချိန်မှာ **silent fail** ဖြစ်နေပြီး အမှန်တကယ်အဖြေ
//  ဘယ်လိုမှ မထွက်ခဲ့ဘူး။
//
//  ဖြေနည်း — provider တစ်ခုတည်းပေါ် မီခိုလို့ မဟုတ်ဘူး။ **chain**: Groq (free · အမြန်)
//  → OpenRouter (free models) → Gemini · တစ်ခု မရသေး/quota ကျ/network ပိတ်ဆိုင်းသည် → နောက်တစ်ခုသို့ အလိုအလျောက်။
//
//  ဤ test က pure helper များ + **security wiring** (key များ public/anonymous ထုတ်မပေး) ကို စစ်ပါတယ်။
// ============================================================
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  PROVIDERS,
  PROVIDER_IDS,
  DEFAULT_CHAIN,
  parseChain,
  buildChatBody,
  extractText,
} from '../src/lib/aiProviders.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const SERVER_ROOT = path.join(here, '..');
const read = (rel) => fs.readFileSync(path.join(SERVER_ROOT, rel), 'utf8');

describe('aiProviders — registry', () => {
  it('Groq · OpenRouter · Gemini သုံးခု ရှိပြီး setting/env/model key အားလုံး ဖြည့်ထားသည်', () => {
    assert.deepEqual(PROVIDER_IDS.sort(), ['gemini', 'groq', 'openrouter']);
    for (const id of PROVIDER_IDS) {
      const p = PROVIDERS[id];
      assert.ok(p.name, `${id}.name`);
      assert.match(p.env, /^[A-Z0-9_]+$/, `${id}.env`);
      assert.match(p.keySetting, /_api_key$/, `${id}.keySetting`);
      assert.ok(p.modelSetting && p.defaultModel, `${id} model setting/default`);
      assert.ok(p.hint, `${id}.hint`);
    }
  });

  it('Groq/OpenRouter က OpenAI-compatible endpoint သုံးသည် · https + chat/completions', () => {
    for (const id of ['groq', 'openrouter']) {
      assert.equal(PROVIDERS[id].openai, true, `${id} က OpenAI-compatible ဖြစ်ရမယ်`);
      assert.match(PROVIDERS[id].url, /^https:\/\//, `${id} — http မစသင့် (key လုံခြုံမှု)`);
      assert.match(PROVIDERS[id].url, /\/chat\/completions$/);
    }
    assert.equal(PROVIDERS.gemini.openai, false, 'Gemini က native SDK/endpoint သုံးသည်');
  });

  it('free tier သုံးလို့ default model များ — Groq မှာ open model၊ OpenRouter မှာ ":free" ပါ', () => {
    assert.match(PROVIDERS.groq.defaultModel, /llama|qwen|mixtral/);
    assert.ok(PROVIDERS.openrouter.defaultModel.endsWith(':free'), 'OpenRouter default က free model ဖြစ်ရမယ်');
  });
});

describe('aiProviders — parseChain', () => {
  it('အစဉ်ကို သန့်ရှင်းပြီး အစဉ်ကို ဆက်လက်ထိန်းသည်', () => {
    assert.deepEqual(parseChain('groq,openrouter'), ['groq', 'openrouter']);
    assert.deepEqual(parseChain(' OpenRouter , GROQ '), ['openrouter', 'groq'], 'space/case ချိန်ရမယ်');
    assert.deepEqual(parseChain('groq,gemini,groq'), ['groq', 'gemini'], 'ပြန်လည်ထားတဲ့ provider ဖယ်ရှားရမယ်');
  });

  it('မသိသော provider ကို ဖယ်ရှားပြီး default chain ကို ပြန်သုံးသည်', () => {
    assert.deepEqual(parseChain('bogus,alsofake'), DEFAULT_CHAIN.split(','));
    assert.deepEqual(parseChain(''), DEFAULT_CHAIN.split(','));
    assert.deepEqual(parseChain(null), DEFAULT_CHAIN.split(','));
    assert.deepEqual(parseChain(undefined), DEFAULT_CHAIN.split(','));
  });

  it('မူလ chain က Groq အပေါ်မှာ ရှိသည် (မြန်မာ/တရုတ်အတွက် အမှန်တကယ်သုံးနိုင်သော provider ဖြစ်ရမယ်)', () => {
    assert.equal(DEFAULT_CHAIN, 'groq,openrouter');
    assert.equal(parseChain(DEFAULT_CHAIN)[0], 'groq');
  });
});

describe('aiProviders — buildChatBody (OpenAI-compatible)', () => {
  it('system + user messages နှစ်ခု ပါဝင်ပြီး model/temperature/max_tokens ပါသည်', () => {
    const b = buildChatBody({ model: 'm', system: 'S', prompt: 'P', temperature: 0.2, maxTokens: 256 });
    assert.equal(b.model, 'm');
    assert.deepEqual(b.messages, [{ role: 'system', content: 'S' }, { role: 'user', content: 'P' }]);
    assert.equal(b.temperature, 0.2);
    assert.equal(b.max_tokens, 256);
  });

  it('system မရှိလျှင် message တစ်ခုတည်းသာ (empty system မပို့ရ)', () => {
    const b = buildChatBody({ model: 'm', prompt: 'P' });
    assert.equal(b.messages.length, 1);
    assert.equal(b.messages[0].role, 'user');
  });

  it('ကာကွယ် — max_tokens မရှိ/ကနေးမကန်ဖြစ်လျှင် default (အဖြေ မရလို့ API error မဖြစ်ရဘူး)', () => {
    assert.equal(buildChatBody({ model: 'm', prompt: 'P', maxTokens: 0 }).max_tokens, 1024);
    assert.equal(buildChatBody({ model: 'm', prompt: 'P', maxTokens: -5 }).max_tokens, 1024);
    assert.equal(buildChatBody({ model: 'm', prompt: 'P', maxTokens: 'abc' }).max_tokens, 1024);
    assert.equal(buildChatBody({ model: 'm', prompt: 'P', maxTokens: 77 }).max_tokens, 77);
    assert.equal(buildChatBody({ model: 'm', prompt: 123 }).messages[0].content, '123');
    assert.equal(buildChatBody({ model: undefined, prompt: 'P' }).model, '');
  });
});

describe('aiProviders — extractText', () => {
  it('choices[0].message.content ကို ယူသည်', () => {
    assert.equal(extractText({ choices: [{ message: { content: ' ok ' } }] }), 'ok');
  });

  it('မရှိ/ဗလာ/မှားသော payload → null (failover အကျော်စေရန်)', () => {
    assert.equal(extractText(null), null);
    assert.equal(extractText({}), null);
    assert.equal(extractText({ choices: [] }), null);
    assert.equal(extractText({ choices: [{ message: { content: '   ' } }] }), null);
    assert.equal(extractText({ choices: [{ message: {} }] }), null);
    assert.equal(extractText({ error: { message: 'rate limit' } }), null);
  });
});

// ---------------- wiring / security guards ----------------
describe('settings.js — provider key များ လျှို့ဝှက်ထားသလို့', () => {
  const src = read('src/routes/settings.js');

  it('default အားလုံး ရှိသည် (Admin UI က ဖတ်နိုင်ရန်)', () => {
    for (const k of ['groq_api_key', 'groq_model', 'openrouter_api_key', 'openrouter_model', 'ai_provider_chain']) {
      assert.match(src, new RegExp(`\\b${k}:`), `${k} default မရှိပါ`);
    }
  });

  it('CREDENTIAL_KEYS + CLEAR sentinel list နှစ်ခုလုံးတွင် ပါဝင်ရမယ် (non-admin/staff ကို ပြန်မပေး)', () => {
    const hits = src.match(/const CREDENTIAL_KEYS = \[[^\]]*\]/)?.[0] || '';
    assert.ok(hits.includes('groq_api_key') && hits.includes('openrouter_api_key'), 'CREDENTIAL_KEYS တွင် မပါ');
    const clearList = src.match(/for \(const k of \[[^\]]*'gemini_api_key'[^\]]*\]\)/)?.[0] || '';
    assert.ok(clearList.includes('groq_api_key') && clearList.includes('openrouter_api_key'), '__CLEAR__ sentinel list တွင် မပါ');
  });

  it('key/model/chain ပြောင်းသွားလျှင် cache ရှင်းသည် (restart မလိုဘဲ အလုပ်လုပ်ရန်)', () => {
    assert.match(src, /resetAiProvidersCache\(\)/);
    assert.match(src, /'groq_api_key', 'groq_model', 'openrouter_api_key', 'openrouter_model', 'ai_provider_chain'/);
  });

  it('POST /test-ai-provider — admin + settings.manage ကိုသာ', () => {
    assert.match(src, /router\.post\('\/test-ai-provider', requireAuth, requirePerm\('settings\.manage'\)/);
    assert.match(src, /await testProvider\(b\.provider/);
  });
});

describe('chatRag.js — provider layer ကိုသာ သုံးသည်', () => {
  const src = read('src/lib/chatRag.js');

  it('gemini ကို တိုက်ရိုက်ခေါ်မထားဘူး (failover layer အတွက်)', () => {
    assert.match(src, /import \{ askText, aiReady \} from '\.\/aiProviders\.js'/);
    assert.ok(!/geminiText/.test(src), 'geminiText ကို တိုက်ရိုက်ခေါ်မထားရ');
    assert.match(src, /await askText\(\{/);
    assert.match(src, /const result = answer \? \{ answer, provider: out\.provider \} : null;/);
    assert.match(src, /setCached\(key, result\)/, 'cache ထဲမှာ အပြည့် result ထည့်ရမယ် (cache hit အခါ provider မပျောက်ရ)');
  });
});
