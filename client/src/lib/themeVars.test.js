import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { themeVarMap, themeCssDecls, deriveShades, DEFAULT_BRAND, DEFAULT_ACCENT, DEFAULT_SECONDARY } from '../../../shared/themeShades.js';

// 🎨 အရောင် တစ်ခုတည်း စည်းမျဉ်း — `--brand` နှင့် `--brand-50…800` သည် ရင်းမြစ် တစ်ခုတည်း (DB primary_color)
// မှ ဆင်းသက်ရမည်။ မတူလျှင် gradient/ခလုတ်များတွင် “အရောင် ၂ မျိုး ရော” ပေါ်သည်
// (server first paint က အရောင် ၂ ခုသာ ထည့်ခဲ့၍ DB မချိတ်မိချိန် တကယ် ဖြစ်ခဲ့သည်)။
describe('themeShades — အရောင် တစ်ခုတည်း', () => {
  const brand = '#007a2d';

  it('`--brand` နှင့် လှေကား အားလုံး ထွက်သည်', () => {
    const m = themeVarMap(brand, DEFAULT_ACCENT);
    expect(m['--brand']).toBe(brand);
    expect(m['--brand-500']).toBe(brand); // base = 500
    for (const k of ['50', '100', '200', '300', '400', '500', '600', '700', '800']) {
      expect(m[`--brand-${k}`]).toMatch(/^#[0-9a-f]{6}$/);
      expect(m[`--accent-${k}`]).toMatch(/^#[0-9a-f]{6}$/);
    }
    expect(m['--brand-readable']).toMatch(/^#[0-9a-f]{6}$/);
    expect(m['--accent']).toBe(DEFAULT_ACCENT);
  });

  it('လှေကား တစ်ခုလုံး အစိမ်းရင့် အုပ်စုတည်း (emerald/teal မရော)', () => {
    const m = themeVarMap(brand, DEFAULT_ACCENT);
    for (const k of ['50', '100', '200', '300', '400', '500', '600', '700', '800']) {
      const n = parseInt(String(m[`--brand-${k}`]).slice(1), 16);
      const r = (n >> 16) & 0xff, g = (n >> 8) & 0xff, b = n & 0xff;
      // အစိမ်း လွှမ်းရမည် (အပြာ/စိမ်းပြာ — emerald/teal ဘက် မရောက်ရ)
      expect(g).toBeGreaterThan(b);
      expect(g).toBeGreaterThan(r);
    }
  });

  it('အရောင် မမှန်လျှင် မူလ အစိမ်းရင့်သို့ ပြန်ကျ (လှေကား မကွဲ)', () => {
    const m = themeVarMap('', 'not-a-color');
    expect(m['--brand']).toBe(DEFAULT_BRAND);
    for (const k of ['50', '100', '200', '300', '400', '500', '600', '700', '800']) {
      expect(m[`--brand-${k}`]).toBe(deriveShades(DEFAULT_BRAND)[k]);
    }
    expect(m['--accent']).toBe(DEFAULT_ACCENT);
  });

  it('`--accent-readable` ကို CSS (base.css !important) က ထိန်းရန် မထည့်ပါ', () => {
    const css = themeCssDecls(brand, DEFAULT_ACCENT);
    expect(css).not.toContain('--accent-readable');
    expect(css).toContain(`--brand:${brand}`);
  });

  it('base.css ၏ မူလ လှေကား သည် shared တွက်ချက်မှုနှင့် တူသည် (drift guard)', () => {
    const css = fs.readFileSync(path.resolve(process.cwd(), 'src/styles/base.css'), 'utf8');
    const rootBlock = css.slice(css.indexOf(':root {'), css.indexOf('}', css.indexOf(':root {')));
    const read = (name) => (rootBlock.match(new RegExp(`--${name}:\\s*([^;]+);`)) || [])[1]?.trim();
    const shades = deriveShades(DEFAULT_BRAND);
    expect(read('brand')).toBe(DEFAULT_BRAND);
    for (const k of ['50', '100', '200', '300', '400', '500', '600', '700', '800']) {
      expect(read(`brand-${k}`)).toBe(shades[k]);
    }
    expect(read('brand-readable')).toBe(DEFAULT_BRAND);
  });

  it('Second Primary (အပြာ) — `--brand2` လှေကား ထွက်သည် · မပါလျှင် မူလ အပြာ', () => {
    const m = themeVarMap(brand, DEFAULT_ACCENT, '#0077b6');
    expect(m['--brand2']).toBe('#0077b6');
    expect(m['--brand2-500']).toBe('#0077b6');
    for (const k of ['50', '100', '200', '300', '400', '500', '600', '700', '800']) {
      expect(m[`--brand2-${k}`]).toBe(deriveShades('#0077b6')[k]);
      const n = parseInt(String(m[`--brand2-${k}`]).slice(1), 16);
      const bch = n & 0xff, g = (n >> 8) & 0xff, r = (n >> 16) & 0xff;
      expect(bch).toBeGreaterThan(r); // အပြာ လွှမ်းမှု (အစိမ်း Primary နှင့် မရော)
    }
    expect(m['--brand2-readable']).toMatch(/^#[0-9a-f]{6}$/);
    const d = themeVarMap(brand, DEFAULT_ACCENT);
    expect(d['--brand2']).toBe(DEFAULT_SECONDARY);
    expect(themeCssDecls(DEFAULT_BRAND, DEFAULT_ACCENT, '#0077b6')).toContain('--brand2:#0077b6');
  });

  it('premium.css `--brand2` default သည် deriveShades(`#0077b6`) နှင့် တူသည် (drift guard)', () => {
    const css = fs.readFileSync(path.resolve(process.cwd(), 'src/styles/premium.css'), 'utf8');
    const shades = deriveShades(DEFAULT_SECONDARY);
    expect(css).toContain(`--brand2: ${DEFAULT_SECONDARY};`);
    for (const k of ['50', '100', '200', '300', '400', '500', '600', '700', '800']) {
      expect(css).toContain(`--brand2-${k}: ${shades[k]};`);
    }
    // First Primary ကို မလွှမ်းမိုးရန် — premium.css တွင် --brand !important မရှိရ
    expect(css).not.toContain('--brand: #0077b6 !important');
  });
});
