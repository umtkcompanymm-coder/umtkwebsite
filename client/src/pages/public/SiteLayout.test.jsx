// Regression check — mobile hamburger menu bug:
// Tapping the hamburger used to open the menu and instantly close it. The IconMenu→IconX
// swap detaches the clicked SVG node during React's re-render, so the document click-close
// listener's contains(e.target) check failed (detached target → false) and re-closed the
// menu ~2ms later. Two layers of coverage:
//  1. isInsideRefs unit test — a detached-target click must still be recognized as inside
//     the button (this fails on the old contains()-only code).
//  2. Integration tests — a real click on the icon opens the menu, toggles it, and
//     outside clicks still close it.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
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

function renderSite() {
  return render(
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
  it('sends the Login entry to the Agent Portal and keeps only a discreet footer Admin link', () => {
    renderSite();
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

describe('SiteLayout — mobile hamburger menu', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('stays open when the hamburger icon itself is tapped (icon swap must not re-close it)', async () => {
    renderSite();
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
    renderSite();
    const btn = hamburger();
    fireEvent.click(iconTarget(btn));
    await waitFor(() => expect(btn.getAttribute('aria-expanded')).toBe('true'));

    fireEvent.click(iconTarget(btn));
    await waitFor(() => expect(btn.getAttribute('aria-expanded')).toBe('false'));
    expect(document.querySelector('.site-mobile-menu').classList.contains('open')).toBe(false);
  });

  it('closes when tapping outside the menu', async () => {
    renderSite();
    const btn = hamburger();
    fireEvent.click(iconTarget(btn));
    await waitFor(() => expect(btn.getAttribute('aria-expanded')).toBe('true'));

    fireEvent.click(document.body);
    await waitFor(() => expect(btn.getAttribute('aria-expanded')).toBe('false'));
    expect(document.querySelector('.site-mobile-menu').classList.contains('open')).toBe(false);
  });
});
