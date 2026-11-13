// 🎨 QGIS ပြန်တင်လျှင် Admin ချိန်ထားသည့် အရောင် မ ပျောက်ရ — set id ၏ layer index အပိုင်း
// ပြောင်းသွားလျှင်လည်း **layer နာမည် အခြေခံ** ဖြင့် ရှာနိုင်ရမည် (2026-11-12 တိုင်ချက်)။
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { idBaseOf, normLabel } from '../src/routes/plots.js';

describe('🎨 prevStyle label matching — set id ပြောင်းလျှင်လည်း အရောင် ရှာနိုင်ရ', () => {
  it('QGIS layer index (`_<နံပါတ်>`) လွဲသွားလျှင်လည်း label တူသည်', () => {
    assert.equal(normLabel('DagonSeikkan_2'), normLabel('DagonSeikkan_5'));
    assert.equal(normLabel('Wards_4'), normLabel('Wards_11'));
    assert.equal(normLabel('DagonSeikkan_2'), 'dagonseikkan');
  });

  it('layer မတူလျှင် မ ရောထွေးရ', () => {
    assert.notEqual(normLabel('DagonSeikkan_2'), normLabel('NorthDagon_3'));
    assert.notEqual(normLabel('Wards_4'), normLabel('Wards East_4'));
  });

  it('set id အခြေခံ — `-area`/`-<နံပါတ်>` ဖြုတ်သည်', () => {
    assert.equal(idBaseOf('wards-4-area'), 'wards');
    assert.equal(idBaseOf('dagonseikkan-2'), 'dagonseikkan');
    assert.equal(idBaseOf('dagonseikkan'), 'dagonseikkan');
  });

  it('id ကွဲပြားသော်လည်း အခြေခံ id တူလျှင် တူဟု မှတ်သည် (id fallback အတွက်)', () => {
    assert.equal(idBaseOf('dagonseikkan-2'), idBaseOf('dagonseikkan-9'));
    assert.notEqual(idBaseOf('wagonseikkan-2'), idBaseOf('dagonseikkan-9'));
  });
});
