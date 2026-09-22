// Regression check — mobile hamburger menu bug:
// Tapping the hamburger used to open the menu and instantly close it. The IconMenu→IconX
// swap detaches the clicked SVG node during React's re-render, so the document click-close
// listener's contains(e.target) check failed (detached target → false) and re-closed the
// menu ~2ms later. Two layers of coverage:
//  1. isInsideRefs unit test — a detached-target click must still be recognized as inside
//     the button (this fails on the old contains()-only code).
//  2. Integration tests — a real click on the icon opens the menu, toggles it, and
//     outside clicks still close it.
import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import SiteLayout, { isInsideRefs } from './SiteLayout.jsx';
import { LangProvider } from '../../context/LangContext.jsx';
import { AuthProvider } from '../../context/AuthContext.jsx';
import { SettingsProvider } from '../../context/SettingsContext.jsx';

vi.mock('../../api.js', () => ({
  api: {
    get: vi.fn(async (path) => {
      if (path === '/api/auth/me') return { user: null };
      if (path === '/api/settings') return { settings: { company_name: 'Test Co' } };
      return {};
    }),
  },
  setMoneyUnit: vi.fn(),
  formatMMKAmount: (n) => String(n),
}));

// async render — SettingsProvider · AIChatWidget (SiteLayout ထဲ) တို့၏ mount-time
// api.get promise များ ဖြေရှင်းပြီး state update များ act() အတွင်း ရောက်စေရန်
// (မဟုတ်လျှင် "An update to … inside a test was not wrapped in act(...)" warnings ပေါ်သည်)
async function renderSite() {
  let view;
  await act(async () => {
    view = render(
      <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <LangProvider>
          <AuthProvider>
            <SettingsProvider>
              <SiteLayout />
            </SettingsProvider>
          </AuthProvider>
        </LangProvider>
      </MemoryRouter>
    );
  });
  return view;
}

function hamburger() {
  return screen.getByRole('button', { name: 'မီနူး' });
}

// The actual tap target: the innermost element of the icon. When the menu opens, the
// icon swaps (IconMenu→IconX) and this node gets detached from the DOM — which is
// exactly what used to fool the document close-listener's contains() check.
function iconTarget(btn) {
  return btn.querySelector('svg path') || btn.querySelector('svg') || btn;
}

describe('isInsideRefs — detached-target click (the regression)', () => {
  it('treats a click whose target was detached mid-dispatch as still inside the button', () => {
    const btn = document.createElement('button');
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    svg.appendChild(path);
    btn.appendChild(svg);
    document.body.appendChild(btn);

    // Dispatch a real bubbling click on the icon, then detach the whole subtree —
    // this simulates the IconMenu→IconX swap happening between dispatch and when the
    // document close-listener runs.
    const ev = new MouseEvent('click', { bubbles: true, composed: true });
    path.dispatchEvent(ev);
    svg.remove();

    // Browsers freeze composedPath() at dispatch time (target → … → button → … → document),
    // so it still includes the button even after the target was detached. jsdom does not
    // implement composedPath (returns []), so build the browser-frozen path explicitly.
    const frozenPath = [path, svg, btn, document.body, document.documentElement, document];
    Object.defineProperty(ev, 'composedPath', { value: () => frozenPath, configurable: true });

    expect(frozenPath.includes(btn)).toBe(true);
    // …whereas the old contains(e.target) check is fooled by the detachment.
    expect(btn.contains(ev.target)).toBe(false);
    // The fix recognizes the click as still inside the button, so the menu must NOT close.
    expect(isInsideRefs(ev, [{ current: btn }])).toBe(true);
  });

  it('still reports outside clicks as outside', () => {
    const btn = document.createElement('button');
    const outside = document.createElement('div');
    document.body.appendChild(btn);
    document.body.appendChild(outside);

    const ev = new MouseEvent('click', { bubbles: true, composed: true });
    outside.dispatchEvent(ev);
    expect(isInsideRefs(ev, [{ current: btn }])).toBe(false);
  });
});

describe('SiteLayout — public sign-in links', () => {
  it('sends the Login entry to the Agent Portal and keeps only a discreet footer Admin link', async () => {
    const view = await renderSite();
    const links = screen.getAllByRole('link');
    // Public site sign-in → unified login (single form for staff/companies/agents)
    expect(links.some((l) => l.getAttribute('href') === '/login' && l.textContent.includes('ဝင်ရန်'))).toBe(true);
    // Staff access: exactly one Admin-labelled link, in the footer only (not the header/mobile menu)
    // (ဝင်ရန်/Portal links now also point at /login — unified single-form login)
    const admin = links.filter((l) => l.getAttribute('href') === '/login' && l.textContent.includes('Admin'));
    expect(admin.length).toBe(1);
    expect(admin[0].closest('.site-foot')).toBeTruthy();
  });
});

// ============================================================
//  No hidden public page — ဖောက်သည် သုံးနိုင်သည့် စာမျက်နှာ တိုင်း header (desktop
//  သို့မဟုတ် footer) မှ လင့်ရှိရမည်။ လင့်မရှိသော route သည် “ဖျောက်ထားသော feature” ဖြစ်သည် —
//  ဖောက်သည်က ရှာလို့ မတွေ့နိုင် (/agents စာမျက်နှာ တစ်ချိန် ဤအခြေအနေ ဖြစ်ခဲ့သည်)။
//  ⚠️ route များကို App.jsx မှ တိုက်ရိုက် ဆွဲသည် — route အသစ် ထည့်ချိန် nav/footer လင့်
//  မေ့လျှင် ဤ test FAIL မည် (drift ကို အလိုအလျောက် ဖမ်းသည်)။
// ============================================================
function publicRoutes() {
  // App.jsx ကို disk မှ တိုက်ရိုက်ဖတ်သည် — cwd (client/) · repo-root မှ run ချိန် ၂ မျိုးလုံး ခံနိုင်ရန်
  const candidates = ['src/App.jsx', 'client/src/App.jsx'].map((p) => path.resolve(process.cwd(), p));
  const file = candidates.find((p) => fs.existsSync(p));
  if (!file) throw new Error(`App.jsx မတွေ့ပါ — ရှာခဲ့သည့်လမ်းကြောင်း: ${candidates.join(' · ')}`);
  const src = fs.readFileSync(file, 'utf8');
  const block = src.slice(src.indexOf('Public customer-view website'), src.indexOf('{/* Admin app */}'));
  return [...block.matchAll(/<Route\s+[^>]*?path="([^"]+)"/g)].map((m) => m[1]);
}

describe('SiteLayout — no hidden public page', () => {
  // စာရင်း/detail စာမျက်နှာများ — nav တွင် ထည့်ရန် မဟုတ် (မိခင် route မှ ရောက်သည်)
  const DEEP = ['properties/:id', 'agent/:id', 'ad/:placement'];
  // ဝင်ထားမှ ရသည့် page · guest render တွင် လင့် မရှိခြင်း မှန်သည် (header “ဝင်ရန်” မှ ရောက်သည်)
  const AUTH_ONLY = ['account'];

  it('links every public page from the header or the footer', async () => {
    const view = await renderSite();
    const hrefs = new Set(
      [...document.querySelectorAll('.site-links a, .site-mobile-menu a, .site-foot a')]
        .map((a) => a.getAttribute('href'))
    );
    // App.jsx တွင် path="/" သည် public layout route ကိုယ်တိုင် (index=Home) — "//" မဖြစ်စေရန် normalize
    const hrefOf = (p) => (p.startsWith('/') ? p : `/${p}`);
    const missing = publicRoutes().filter(
      (p) => !DEEP.includes(p) && !AUTH_ONLY.includes(p) && !hrefs.has(hrefOf(p))
    );
    expect(
      missing,
      `header/footer မှ လင့်မထားသော (ဖျောက်ထားသော) public page — ${missing.join(', ')} ·\n` +
      `App.jsx တွင် route ရှိလျှင် SiteLayout ၏ nav/footer တွင် လင့် ထည့်ပါ`
    ).toEqual([]);
  });

  it('shows the merged tab set — ပေါင်းထားသော စာမျက်နှာများ header tab မဖြစ်ရ', async () => {
    const view = await renderSite();
    const header = [...document.querySelectorAll('.site-links a')].map((a) => a.getAttribute('href'));
    // ကိုယ်ပိုင် tab ရှိသည့် စာမျက်နှာများ (၅ ခု + ❤️ + ဝင်ရန်) — ဤစာရင်း တိုးလာလျှင်
    // “ပေါင်းလို့ရလျှင် ပေါင်းပါ” မူအရ ပြန်စိစစ်ရန် (tab များလာခြင်းကို ဖမ်းသည်)
    expect(header.filter((h) => h !== '/favorites' && h !== '/login')).toEqual([
      '/', '/properties', '/wanted', '/knowledge', '/about',
    ]);
    // ပေါင်းထားသည့် စာမျက်နှာများက header/mobile tab မဖြစ်ရ — footer + စာမျက်နှာအတွင်း လင့်ဖြင့်သာ
    expect(header).not.toContain('/contact'); // → /about#contact (“အကြောင်း” အတွင်း)
    expect(header).not.toContain('/compare'); // → ❤️ သိမ်းထားသော စာရင်း အတွင်း ⚖️ ခလုတ်
    const mobile = [...document.querySelectorAll('.site-mobile-menu a')].map((a) => a.getAttribute('href'));
    expect(mobile).not.toContain('/contact');
    expect(mobile).not.toContain('/compare');
    expect(mobile).toContain('/wanted');
    // ဖောက်သည် လင့်ဖြင့် လိုက်နိုင်ခြင်း မပြတ်ရ — footer က လင့် တိုက်ရိုက် ဆက်ထားသည်
    const foot = [...document.querySelectorAll('.site-foot a')].map((a) => a.getAttribute('href'));
    expect(foot).toContain('/contact');
    expect(foot).toContain('/compare');
  });
});

describe('SiteLayout — mobile hamburger menu', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('stays open when the hamburger icon itself is tapped (icon swap must not re-close it)', async () => {
    const view = await renderSite();
    const btn = hamburger();
    fireEvent.click(iconTarget(btn));

    await waitFor(() => expect(btn.getAttribute('aria-expanded')).toBe('true'));
    expect(document.querySelector('.site-mobile-menu').classList.contains('open')).toBe(true);

    // Give React a chance to flush effects (the moment the old code re-closed the menu),
    // then confirm the menu is still open.
    await new Promise((r) => setTimeout(r, 20));
    expect(btn.getAttribute('aria-expanded')).toBe('true');
    expect(document.querySelector('.site-mobile-menu').classList.contains('open')).toBe(true);
  });

  it('still toggles closed on a second icon tap', async () => {
    const view = await renderSite();
    const btn = hamburger();
    fireEvent.click(iconTarget(btn));
    await waitFor(() => expect(btn.getAttribute('aria-expanded')).toBe('true'));

    fireEvent.click(iconTarget(btn));
    await waitFor(() => expect(btn.getAttribute('aria-expanded')).toBe('false'));
    expect(document.querySelector('.site-mobile-menu').classList.contains('open')).toBe(false);
  });

  it('closes when tapping outside the menu', async () => {
    const view = await renderSite();
    const btn = hamburger();
    fireEvent.click(iconTarget(btn));
    await waitFor(() => expect(btn.getAttribute('aria-expanded')).toBe('true'));

    fireEvent.click(document.body);
    await waitFor(() => expect(btn.getAttribute('aria-expanded')).toBe('false'));
    expect(document.querySelector('.site-mobile-menu').classList.contains('open')).toBe(false);
  });
});
