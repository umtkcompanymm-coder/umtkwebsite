// SSR parity guard: the home page is prerendered server-side (home-shell-parts.js)
// and hydrated by React — the server's hand-written markup must byte-match what the
// client components render, or hydration falls back to a full client re-render
// (breaks the static H1 / LCP). This test locks the footer contact rows
// (SocialLinks.jsx <-> contactRows) to each other.
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import SocialLinks from '../components/SocialLinks.jsx';
import { contactRows } from '../../../server/src/home-shell-parts.js';

const SETTINGS = {
  phone: '09761899991',
  phone2: '09 761 899 992',
  email: 'umtkrealestate@gmail.com',
  open_hours: 'မနက် ၈:၃၀ မှ ညနေ ၅ နာရီ',
  address: 'အခန်း (၃၀၁-၃၀၂)၊ တိုက် (၁၈)၊ မရမ်းကုန်းမြို့နယ်',
};

describe('SSR footer parity', () => {
  test('contact rows match the server-side home shell mirror byte-for-byte', () => {
    const client = renderToStaticMarkup(
      React.createElement(SocialLinks, { s: SETTINGS, contactOnly: true, withAddress: true })
    );
    const server = contactRows(SETTINGS);
    expect(client).toBe(server);
  });

  test('no legacy emoji icons remain in contact rows', () => {
    const client = renderToStaticMarkup(
      React.createElement(SocialLinks, { s: SETTINGS, contactOnly: true, withAddress: true })
    );
    expect(client).not.toMatch(/[📞✉️🕐📍]/);
    expect(client).toContain('<svg');
  });
});
