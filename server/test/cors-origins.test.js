/**
 * corsOrigins (pure helper) — unit tests (DB မလို)
 *
 * MA-01 Phase 1: index.js မှ ခွဲထုတ်ထားသော normalizeOrigin/buildAllowedOrigins ၏
 * လုပ်ဆောင်ပုံ မပြောင်းကြောင်း စစ်သည်။
 * - production (NODE_ENV=production) တွင် localhost dev origin မပါရ
 * - development/test တွင် localhost dev origin ပါရ
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeOrigin, buildAllowedOrigins } from '../src/lib/corsOrigins.js';

describe('corsOrigins — normalizeOrigin (pure)', () => {
  it('trims, removes trailing slash, lowercases scheme+host', () => {
    assert.equal(normalizeOrigin('  HTTPS://Example.COM/  '), 'https://example.com');
    assert.equal(normalizeOrigin('https://www.umtkrealestate.com/'), 'https://www.umtkrealestate.com');
    assert.equal(normalizeOrigin('http://LOCALHOST:5173/'), 'http://localhost:5173');
  });

  it('keeps already-normal origin stable', () => {
    assert.equal(normalizeOrigin('https://umtkrealestate.com'), 'https://umtkrealestate.com');
  });

  it('returns empty string for empty/nullish input', () => {
    assert.equal(normalizeOrigin(''), '');
    assert.equal(normalizeOrigin(null), '');
    assert.equal(normalizeOrigin(undefined), '');
    assert.equal(normalizeOrigin('   '), '');
  });
});

describe('corsOrigins — buildAllowedOrigins (pure, env-injected)', () => {
  it('production: includes configured origins, excludes localhost dev origins', () => {
    const out = buildAllowedOrigins({
      NODE_ENV: 'production',
      SITE_URL: 'https://umtkrealestate.com/',
      SITE_URLS: 'https://www.umtkrealestate.com/, https://EXAMPLE.com/',
    });
    assert.deepEqual(out, [
      'https://umtkrealestate.com',
      'https://www.umtkrealestate.com',
      'https://example.com',
    ]);
    assert.equal(out.includes('http://localhost:5173'), false);
    assert.equal(out.includes('http://127.0.0.1:5173'), false);
  });

  it('production with no SITE_URL: returns empty list (no localhost leak)', () => {
    const out = buildAllowedOrigins({ NODE_ENV: 'production', SITE_URL: '', SITE_URLS: '' });
    assert.deepEqual(out, []);
  });

  it('development: includes localhost dev origins', () => {
    const out = buildAllowedOrigins({
      NODE_ENV: 'development',
      SITE_URL: 'https://umtkrealestate.com',
      SITE_URLS: '',
    });
    assert.equal(out.includes('https://umtkrealestate.com'), true);
    assert.equal(out.includes('http://localhost:5173'), true);
    assert.equal(out.includes('http://127.0.0.1:5173'), true);
  });

  it('test/non-production default: includes localhost dev origins', () => {
    const out = buildAllowedOrigins({ NODE_ENV: 'test', SITE_URL: '', SITE_URLS: '' });
    assert.deepEqual(out, ['http://localhost:5173', 'http://127.0.0.1:5173']);
  });

  it('normalizes, dedupes, and filters empty entries', () => {
    const out = buildAllowedOrigins({
      NODE_ENV: 'production',
      SITE_URL: 'https://EXAMPLE.com/',
      SITE_URLS: 'https://example.com, , https://example.com/ ,https://api.example.com',
    });
    assert.deepEqual(out, ['https://example.com', 'https://api.example.com']);
  });
});
