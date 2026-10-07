// ⚠️ ဧရိယာ မကိုက်ညီ badge — စာရင်း/detail တွင် ပြသမှု (Track: area mismatch)
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { AreaMismatchBadge } from './Labels.jsx';

describe('AreaMismatchBadge', () => {
  it('မကိုက်ညီလျှင် ⚠️ badge ပေါ်သည် — tooltip တွင် dims နှင့် area_value နှစ်ခုလုံး ပါသည်', () => {
    render(<AreaMismatchBadge p={{ dim_length: 40, dim_width: 60, area_value: 2000, area_unit: 'sqft' }} />);
    const badge = screen.getByText(/ဧရိယာ မကိုက်/);
    const title = badge.getAttribute('title');
    expect(title).toContain('40×60'); // dims (အလျား × အနံ)
    expect(title).toContain('2,400'); // dims → စတုရန်းပေ
    expect(title).toContain('2,000'); // area_value
    expect(title).toMatch(/\d+\.\d%/); // ကွာဟမှု %
  });

  it('ကိုက်ညီ / dims မရှိ / ယူနစ် မသိ — badge မပေါ်ပါ (DOM မထုတ်)', () => {
    const { container: ok } = render(
      <AreaMismatchBadge p={{ dim_length: 40, dim_width: 60, area_value: 2400, area_unit: 'sqft' }} />
    );
    expect(ok.textContent).toBe('');

    const { container: noDims } = render(<AreaMismatchBadge p={{ area_value: 2400, area_unit: 'sqft' }} />);
    expect(noDims.textContent).toBe('');

    const { container: badUnit } = render(
      <AreaMismatchBadge p={{ dim_length: 40, dim_width: 60, area_value: 2400, area_unit: 'rai' }} />
    );
    expect(badUnit.textContent).toBe('');

    const { container: nothing } = render(<AreaMismatchBadge p={null} />);
    expect(nothing.textContent).toBe('');
  });
});
