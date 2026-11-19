// ============================================================
//  PaddedPasswordNotice — “စကားဝှက်တွင် space ပါနေသည်” သတိပေးချက်
//    · sessionStorage flag ရှိမှ ပြ · အကောင့် ဝင်ပြီးမှသာ ပြ (OTP screen တွင် မ ပြ)
//    · ပြပြီးလျှင် flag ဖျက် (ထပ်ခါ မ ပေါ်) · ✕ နှိပ်လျှင် ပျောက်
// ============================================================
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import PaddedPasswordNotice from './PaddedPasswordNotice.jsx';

// 🔑 ဝင်ပြီး/မ ဝင်ရသေး အခြေအနေ နှစ်မျိုး စမ်းရန် — auth ကို mock
let mockUser = null;
vi.mock('../context/AuthContext.jsx', () => ({ useAuth: () => ({ user: mockUser }) }));

const FLAG = 'pw_padded_notice';

beforeEach(() => { sessionStorage.clear(); mockUser = null; });
afterEach(() => { sessionStorage.clear(); });

describe('PaddedPasswordNotice', () => {
  it('flag မရှိလျှင် ဘာမှ မ ပြ', () => {
    render(<MemoryRouter><PaddedPasswordNotice /></MemoryRouter>);
    expect(screen.queryByText(/space ပါနေသည်/)).toBeNull();
  });

  it('flag ရှိပြီး အကောင့် မ ဝင်ရသေးလျှင် မ ပြ (OTP screen တွင် မ နှောင့်ရ)', () => {
    sessionStorage.setItem(FLAG, '1');
    render(<MemoryRouter><PaddedPasswordNotice /></MemoryRouter>);
    expect(screen.queryByText(/space ပါနေသည်/)).toBeNull();
    expect(sessionStorage.getItem(FLAG)).toBe('1'); // flag မ ဖျက်ရသေး
  });

  it('ဝင်ပြီးလျှင် သတိပေးချက် ပြ + flag ဖျက် + မှန်သည့် စာမျက်နှာသို့ link', () => {
    sessionStorage.setItem(FLAG, '1');
    mockUser = { id: 1, role: 'admin' };
    render(<MemoryRouter><PaddedPasswordNotice /></MemoryRouter>);
    expect(screen.getByRole('status').textContent).toMatch(/space ပါနေသည်/);
    expect(screen.getByRole('link', { name: 'စကားဝှက် ပြန်သတ်မှတ်ရန်' }).getAttribute('href')).toBe('/app/settings');
    expect(sessionStorage.getItem(FLAG)).toBeNull();
  });

  it('agent → /portal/settings · customer → /account', () => {
    sessionStorage.setItem(FLAG, '1');
    mockUser = { id: 2, role: 'agent' };
    const { unmount } = render(<MemoryRouter><PaddedPasswordNotice /></MemoryRouter>);
    expect(screen.getByRole('link', { name: 'စကားဝှက် ပြန်သတ်မှတ်ရန်' }).getAttribute('href')).toBe('/portal/settings');
    unmount();
    sessionStorage.setItem(FLAG, '1');
    mockUser = { id: 3, role: 'customer' };
    render(<MemoryRouter><PaddedPasswordNotice /></MemoryRouter>);
    expect(screen.getByRole('link', { name: 'စကားဝှက် ပြန်သတ်မှတ်ရန်' }).getAttribute('href')).toBe('/account');
  });
});
