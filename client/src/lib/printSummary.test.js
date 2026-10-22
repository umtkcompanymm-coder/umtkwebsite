// ============================================================
//  🖨️ printSummary — print-out helper guard
// ------------------------------------------------------------
//  · DB မှ လာသော စာသား (username · property title) ကို HTML-escape လုပ်ရမည်
//    (မလုပ်လျှင် print window ထဲ <script>/<b> တိုက်ရိုက် ဝင်သွားမည်)
//  · headers/rows/footer အားလုံး ပါရမည် · row မရှိလျှင် "—" ပြရမည်
//  · Popup ပိတ်ထားလျှင် (window.open → null) false ပြန်ရမည် (caller က toast ပြ)
// ============================================================
import { describe, it, expect, vi, afterEach } from 'vitest';
import { printSummary, rangeLabel } from './printSummary.js';

function fakeWin() {
  const state = { html: '', printed: 0 };
  return {
    state,
    win: {
      document: { write: (h) => { state.html += h; }, close: () => {} },
      focus: () => {},
      print: () => { state.printed += 1; },
    },
  };
}

afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

describe('🖨️ printSummary', () => {
  it('title · subtitle · headers · rows · footer ကို print window ထဲ ရေးသည်', () => {
    const { state, win } = fakeWin();
    vi.spyOn(window, 'open').mockReturnValue(win);
    const ok = printSummary({
      title: 'လုပ်ဆောင်ချက် အကျဉ်းချုပ်',
      subtitle: 'ကာလ: လ',
      headers: ['ကာလ', 'စုစုပေါင်း'],
      rows: [['2026-10', 36], ['2026-09', 12]],
      footer: 'UMTK',
    });
    expect(ok).toBe(true);
    expect(state.html).toContain('လုပ်ဆောင်ချက် အကျဉ်းချုပ်');
    expect(state.html).toContain('ကာလ: လ');
    expect(state.html).toContain('<th>ကာလ</th>');
    expect(state.html).toContain('<td>2026-10</td>');
    expect(state.html).toContain('<td>36</td>');
    expect(state.html).toContain('<td>2026-09</td>');
    expect(state.html).toContain('UMTK');
    expect(state.html).toContain('window.print()');
  });

  it('DB မှ လာသော စာသားကို HTML-escape လုပ်သည် (raw tag မ ဝင်ရ)', () => {
    const { state, win } = fakeWin();
    vi.spyOn(window, 'open').mockReturnValue(win);
    printSummary({
      title: '<b>Risky</b>',
      subtitle: 'a & b',
      headers: ['User'],
      rows: [['<script>alert(1)</script>']],
    });
    expect(state.html).toContain('&lt;b&gt;Risky&lt;/b&gt;');
    expect(state.html).toContain('a &amp; b');
    expect(state.html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(state.html).not.toContain('<script>alert(1)</script>');
    expect(state.html).not.toContain('<b>Risky</b>');
  });

  it('row မရှိလျှင် — ပြီး popup ပိတ်ထားလျှင် false ပြန်သည်', () => {
    const { state, win } = fakeWin();
    vi.spyOn(window, 'open').mockReturnValue(win);
    printSummary({ title: 'x', headers: ['အချိန်', 'စုစုပေါင်း'], rows: [] });
    expect(state.html).toContain('colspan="2"');
    expect(state.html).toContain('—');

    vi.spyOn(window, 'open').mockReturnValue(null);
    expect(printSummary({ title: 'x', headers: ['a'], rows: [['b']] })).toBe(false);
  });

  it('rangeLabel — "မှ → ထိ" ရက်စွဲ အပိုင်းအခြား စာသား', () => {
    expect(rangeLabel('2026-10-01', '2026-10-22')).toBe('2026-10-01 → 2026-10-22');
    expect(rangeLabel('2026-10-01', '')).toBe('2026-10-01 →');
    expect(rangeLabel('', '2026-10-22')).toBe('→ 2026-10-22');
    expect(rangeLabel('', '', 'အားလုံး')).toBe('အားလုံး');
    expect(rangeLabel(null, undefined)).toBe('');
  });

  it('print dialog ကို ဖွင့်သည် (ခဏ စောင့်ပြီး)', () => {
    vi.useFakeTimers();
    const { state, win } = fakeWin();
    vi.spyOn(window, 'open').mockReturnValue(win);
    printSummary({ title: 'x', headers: ['a'], rows: [['b']] });
    expect(state.printed).toBe(0);
    vi.advanceTimersByTime(400);
    expect(state.printed).toBe(1);
  });
});
