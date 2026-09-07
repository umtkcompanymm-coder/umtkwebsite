// SSR parity guard: the home page is prerendered server-side (home-shell-parts.js)
// and hydrated by React — the server's hand-written markup must byte-match what the
// client components render, or hydration falls back to a full client re-render
// (breaks the static H1 / LCP). This test locks the footer contact rows
// (SocialLinks.jsx <-> contactRows) and the shared chrome glyphs (nav heart,
// footer link icons, language globe, chat FAB) to their server mirrors.
// Note: hydration uses renderToString semantics (<!-- --> text separators), so the
// client side is rendered with renderToString here, not renderToStaticMarkup.
import React from 'react';
import { renderToString } from 'react-dom/server';
import SocialLinks from '../components/SocialLinks.jsx';
import { IconHeart, IconAgent, IconSettings, IconGlobe } from '../components/Icons.jsx';
import {
  contactRows,
  NAV_FAV,
  MOBILE_FAV,
  MOBILE_LANG_LABEL,
  PORTAL_LINK,
  ADMIN_LINK,
  LANG_H2,
  CHAT_FAB,
} from '../../../server/src/home-shell-parts.js';

const SETTINGS = {
  phone: '09761899991',
  phone2: '09 761 899 992',
  email: 'umtkrealestate@gmail.com',
  open_hours: 'မနက် ၈:၃၀ မှ ညနေ ၅ နာရီ',
  address: 'အခန်း (၃၀၁-၃၀၂)၊ တိုက် (၁၈)၊ မရမ်းကုန်းမြို့နယ်',
};

describe('SSR footer parity', () => {
  test('contact rows match the server-side home shell mirror byte-for-byte', () => {
    const client = renderToString(
      React.createElement(SocialLinks, { s: SETTINGS, contactOnly: true, withAddress: true })
    );
    const server = contactRows(SETTINGS);
    expect(client).toBe(server);
  });

  test('no legacy emoji icons remain in contact rows', () => {
    const client = renderToString(
      React.createElement(SocialLinks, { s: SETTINGS, contactOnly: true, withAddress: true })
    );
    expect(client).not.toMatch(/[📞✉️🕐📍]/);
    expect(client).toContain('<svg');
  });

  test('chrome glyphs match their server mirrors byte-for-byte', () => {
    const t = (s) => s;
    const lang = 'my';
    const favEmpty = [];
    const heart = React.createElement(IconHeart, { 'aria-hidden': 'true' });
    const globe = React.createElement(IconGlobe, { 'aria-hidden': 'true' });
    const agent = React.createElement(IconAgent, { 'aria-hidden': 'true' });
    const settings = React.createElement(IconSettings, { 'aria-hidden': 'true' });
    const bot = React.createElement('span', { className: 'ai-chat-fab-emoji', 'aria-hidden': 'true' }, '🤖');
    const cases = [
      // desktop nav favorites heart
      [NAV_FAV, React.createElement('a', { title: 'သိမ်းထားသော စာရင်းများ', className: 'nav-fav', href: '/favorites' },
        heart,
        favEmpty.length > 0 ? React.createElement('span', { className: 'fav-count' }, favEmpty.length) : null)],
      // mobile menu favorites heart + label
      [MOBILE_FAV, React.createElement('a', { className: '', href: '/favorites' },
        heart, ' ', t('သိမ်းထားသော စာရင်းများ'))],
      // mobile language label
      [MOBILE_LANG_LABEL, React.createElement('span', { className: 'mobile-lang-label' },
        globe, ' ', t('ဘာသာစကား'))],
      // footer Agent Portal link
      [PORTAL_LINK, React.createElement('a', { href: '/login' },
        agent, ' ကုမ္ပဏီ/အကျိုးဆောင် Portal')],
      // footer Admin link
      [ADMIN_LINK, React.createElement('a', { className: 'foot-admin', href: '/login' },
        settings, ' Admin')],
      // footer Language heading
      [LANG_H2, React.createElement('h2', null,
        globe, ' ', lang === 'my' ? 'Language' : 'ဘာသာစကား')],
      // chat FAB closed state
      [CHAT_FAB, React.createElement('button', { type: 'button', className: 'ai-chat-fab ', 'aria-label': 'AI Chat Bot' },
        bot, React.createElement('span', { className: 'ai-chat-fab-pulse' }))],
    ];
    for (const [server, clientEl] of cases) {
      expect(renderToString(clientEl)).toBe(server);
    }
  });
});
