// ============================================================
//  📣 Customer broadcast — လက်ခံသူ ရွေးချယ်မှု (audience targeting) guard
//
//  Admin က ကြေညာချက် ပို့သည့်အခါ လက်ခံသူ ရွေးသည့် အပိုင်းသည် "ဘယ်သူထံ ရောက်မည်" ကို
//  ဆုံးဖြတ်သည် — မှားလျှင် (က) အားလုံးထံ မလိုဘဲ ရောက်ခြင်း (သို့) (ခ) ရွေးထားသူ မရောက်ခြင်း
//  ဖြစ်သည်။ ဤ test သည် DB မလိုဘဲ (pure functions များသာ) အဲဒီ ဆုံးဖြတ်ချက်ကို လော့ထားသည်။
//
//  · audience ၃ မျိုး (all · saved_search · ids) သာ ခွင့်ပြု — အခြား အားလုံး ငြင်း
//  · ids လျှင် အနည်းဆုံး ၁ ဦး လိုပြီး — အကောင့် ဖောက်သည် (role='customer') သာ ပါရမည်
//    (Admin/Staff/Agent များထံ မရောက်ရ — ခေါင်းလောင်း မရှိသူများ）
//  · ဖောက်ထားသူ (active=false) ထံ မရောက်ရ
//  · လင့်တွင် javascript: စသည် မဝင်ရ (အတွင်းလမ်းကြောင်း / · http(s) သာ)
// ============================================================
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

const {
  AUDIENCES, MAX_PICKED, normalizeAudience, audienceWhere, sanitizeLink, normalizeBroadcast,
} = await import('../src/lib/broadcasts.js');

describe('broadcast audience — လက်ခံသူ ရွေးချယ်မှု', () => {
  it('audience ၃ မျိုးသာ ခွင့်ပြု — အခြား ငြင်း', () => {
    assert.deepEqual(AUDIENCES, ['all', 'saved_search', 'ids']);
    assert.equal(normalizeAudience('all', []).audience, 'all');
    assert.equal(normalizeAudience('saved_search', []).audience, 'saved_search');
    for (const bad of ['', 'everyone', 'ALL', 'agents', null, 'ids; drop table users']) {
      assert.equal(normalizeAudience(bad, [1, 2]).error, 'bad_audience', `ငြင်းရမည်: ${bad}`);
    }
  });

  it('ids — အနည်းဆုံး ၁ ဦး · ထပ်နေသည့် id ဖယ် · မကောင်းသော တန်ဖိုး ဖယ်', () => {
    assert.equal(normalizeAudience('ids', []).error, 'ids_required');
    assert.equal(normalizeAudience('ids', ['x', 0, -3, null]).error, 'ids_required');
    const ok = normalizeAudience('ids', [5, '7', 5, 0, 'abc', 7, 9]);
    assert.deepEqual(ok.ids, [5, 7, 9]);
    assert.equal(ok.audience, 'ids');
    // all/saved_search တွင် ids ပေးထားလျှင်လည် မယူ (လက်ခံသူ အလိုအလျောက် ရွေးသည်)
    assert.deepEqual(normalizeAudience('all', [3, 4]).ids, []);
  });

  it('ids အရေအတွက် အများဆုံး ကန့်သတ်ချက် ရှိရမည်', () => {
    const many = Array.from({ length: MAX_PICKED + 1 }, (_, i) => i + 1);
    assert.equal(normalizeAudience('ids', many).error, 'too_many_ids');
    assert.equal(normalizeAudience('ids', many.slice(1)).ids.length, MAX_PICKED);
  });

  it('WHERE — ဖောက်သည် (customer) ဖြစ်ပြီး ဖွင့်ထားသူ (active) သာ အမြဲ ပါရမည်', () => {
    for (const a of ['all', 'saved_search', 'ids']) {
      const { where } = audienceWhere(a);
      assert.match(where, /u\.role = 'customer'/, `${a}: ဖောက်သည် မဟုတ်သူ မပါရ`);
      assert.match(where, /u\.active = true/, `${a}: ဖောက်ထားသူ မပါရ`);
    }
    // saved_search — ရှာဖွေမှု သိမ်းထားသူသာ (အကြောင်းကြားချက် လိုချင်သူများ)
    assert.match(audienceWhere('saved_search').where, /EXISTS \(SELECT 1 FROM customer_saved_searches/);
    assert.equal(audienceWhere('saved_search').usesIds, false);
    // all — စစ်ထုတ်မှု ထပ်မထည့်ရ (ဖောက်သည် အားလုံး)
    assert.equal(audienceWhere('all').where, `u.role = 'customer' AND u.active = true`);
    assert.equal(audienceWhere('all').usesIds, false);
    // ids — ရွေးထားသည့် id များသာ (parameter $1)
    assert.match(audienceWhere('ids').where, /u\.id = ANY\(\$1::int\[\]\)/);
    assert.equal(audienceWhere('ids').usesIds, true);
  });

  it('လင့် — အတွင်းလမ်းကြောင်း / သို့မဟုတ် http(s) သာ (javascript: တားရမည်)', () => {
    assert.equal(sanitizeLink('/properties/12'), '/properties/12');
    assert.equal(sanitizeLink('https://example.com/x'), 'https://example.com/x');
    assert.equal(sanitizeLink('http://example.com'), 'http://example.com');
    for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'vbscript:x', 'properties/12']) {
      assert.equal(sanitizeLink(bad), '', `ဖြတ်ရမည်: ${bad}`);
    }
  });

  it('ခေါင်းစဉ် မပါလျှင် ပို့လို့မရ · စာသား/ခေါင်းစဉ် အရှည် ကန့်သတ်ရမည်', () => {
    assert.equal(normalizeBroadcast({ title: '   ' }).error, 'title_required');
    assert.equal(normalizeBroadcast({}).error, 'title_required');
    const long = normalizeBroadcast({ title: 'က'.repeat(500), body: 'ခ'.repeat(9000) });
    assert.equal(long.title.length, 160);
    assert.equal(long.body.length, 4000);
    const ok = normalizeBroadcast({ title: ' ကြေညာချက် ', body: ' စာသား ', link: '/wanted' });
    assert.equal(ok.title, 'ကြေညာချက်');
    assert.equal(ok.body, 'စာသား');
    assert.equal(ok.link, '/wanted');
  });
});
