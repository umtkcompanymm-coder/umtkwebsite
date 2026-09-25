// swAssets helpers + service-worker keep-in-sync regression tests.
// ရည်ရွယ်ချက်: stale-cache ကြောင့် အဟောင်းဗားရှင်း ပြန်မပေါ်စေရန် ရေးထားသော sw.js (v5) စနစ် —
// helpers မှန်ကန်ကြောင်းနှင့် sw.js ထဲက inline မိတ္တူများ ကွဲမသွားကြောင်း ကာကွယ်ပေးသည်။
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ASSET_PREFIX,
  extractIndexHash,
  assetBucketFor,
  isStaleAssetBucket,
} from './swAssets.js';

const here = dirname(fileURLToPath(import.meta.url));
const swPath = resolve(here, '../../public/sw.js');

describe('extractIndexHash', () => {
  it('extracts the index chunk hash from a built index.html', () => {
    const html = '<html><head></head><body><script type="module" crossorigin src="/assets/index-1a2b3c4d.js"></script></body></html>';
    expect(extractIndexHash(html)).toBe('1a2b3c4d');
  });

  it('handles hashes with dashes and underscores', () => {
    expect(extractIndexHash('/assets/index-A_b-c9.js')).toBe('A_b-c9');
  });

  it('returns null when no index chunk is present', () => {
    expect(extractIndexHash('<html></html>')).toBeNull();
    expect(extractIndexHash('')).toBeNull();
    expect(extractIndexHash(null)).toBeNull();
    expect(extractIndexHash('/assets/chunk-abc.js')).toBeNull();
  });
});

describe('assetBucketFor', () => {
  it('builds the bucket name from the index hash', () => {
    expect(assetBucketFor('abc123')).toBe('re-assets-abc123');
    expect(ASSET_PREFIX).toBe('re-assets-');
  });

  it('returns null for falsy hashes (no bucket — nothing cached)', () => {
    expect(assetBucketFor(null)).toBeNull();
    expect(assetBucketFor('')).toBeNull();
    expect(assetBucketFor(undefined)).toBeNull();
  });
});

describe('isStaleAssetBucket', () => {
  it('marks other asset buckets as stale', () => {
    expect(isStaleAssetBucket('re-assets-oldhash', 're-assets-newhash')).toBe(true);
  });

  it('keeps the current bucket', () => {
    expect(isStaleAssetBucket('re-assets-newhash', 're-assets-newhash')).toBe(false);
  });

  it('ignores non-asset caches (icons cache etc.)', () => {
    expect(isStaleAssetBucket('re-app-v6', 're-assets-newhash')).toBe(false);
    expect(isStaleAssetBucket('other-cache', 're-assets-newhash')).toBe(false);
  });
});

describe('sw.js keep-in-sync', () => {
  const sw = readFileSync(swPath, 'utf8');

  it('sw.js exists and is the v6 hardened build', () => {
    expect(sw).toContain('service worker v6');
    expect(sw).toContain('re-app-v6');
    // network-only navigation: HTML must never be served from cache
    expect(sw).toContain("request.mode === 'navigate'");
    expect(sw).toContain('OFFLINE_HTML');
  });

  it('/plots (QGIS layer) ကို SW cache မလုပ်ရ — Admin ချိန်ညှိချက် ချက်ချင်း ရောက်ရန်', () => {
    expect(sw).toContain("p.startsWith('/plots')");
  });

  it('ASSET_PREFIX constant matches swAssets.js', () => {
    expect(sw).toContain(`const ASSET_PREFIX = '${ASSET_PREFIX}'`);
  });

  it('inline extractIndexHash matches swAssets.js', () => {
    // extract the inline function body from sw.js between the markers
    const m = sw.match(/function extractIndexHash\(html\) \{([\s\S]*?)\n\}/);
    expect(m).not.toBeNull();
    const inline = m[1].replace(/\r\n/g, '\n').trim(); // sw.js က CRLF — normalize
    // swAssets.js ကိုလည်း normalize (Windows checkout တွင် CRLF ဖြစ်နေနိုင်)
    const ours = extractIndexHash.toString().replace(/^function extractIndexHash\(html\) \{/, '').replace(/\}$/, '').replace(/\r\n/g, '\n').trim();
    expect(inline).toBe(ours);
  });

  it('inline isStaleAssetBucket matches swAssets.js', () => {
    const m = sw.match(/function isStaleAssetBucket\(cacheName, keep\) \{([\s\S]*?)\n\}/);
    expect(m).not.toBeNull();
    const inline = m[1].replace(/\r\n/g, '\n').trim(); // sw.js က CRLF — normalize
    // swAssets.js ကိုလည်း normalize (Windows checkout တွင် CRLF ဖြစ်နေနိုင်)
    const ours = isStaleAssetBucket.toString().replace(/^function isStaleAssetBucket\(cacheName, keep\) \{/, '').replace(/\}$/, '').replace(/\r\n/g, '\n').trim();
    expect(inline).toBe(ours);
  });

  it('inline bucket logic uses the same bucket pattern (re-assets-<hash>)', () => {
    expect(sw).toContain('const bucket = ASSET_PREFIX + h;');
    expect(sw).toContain('pruneStaleBuckets(bucket)');
    expect(sw).toContain("k !== CACHE_ICONS && !k.startsWith(ASSET_PREFIX)");
  });
});
