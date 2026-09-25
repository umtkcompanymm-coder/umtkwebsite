// ============================================================
//  🔐 CSP ↔ Geocoder host guard — "ရှာဖွေရန် ရလဒ် မပေါ်" ပြန်မဖြစ်စေရ
// ------------------------------------------------------------
//  ဖြစ်ခဲ့သည် အမျိုးအစား — `MapSearchBox` က Overpass mirror ၃ ခု (primary + fallback ၂)
//  ဖြင့် အိမ်အမှတ်/အကွက်အမှတ် ရှာသည်။ သို့သော် server ၏ CSP `connect-src` တွင်
//  **primary (`overpass-api.de`) သာ** ပါသဖြင့် —
//    ① primary mirror နှေး/ကျ → ② fallback နှစ်ခုကို browser က CSP ဖြင့် ဖြတ်ပစ်
//    → user မြင်သည်မှာ "ရလဒ် မပေါ် / OSM ဆာဗာ နှေးနေသည်" (production တွင် အမြဲ)။
//  dev (vite) တွင် CSP မကျသဖြင့် စမ်းသပ်ရာတွင် အလုပ်လုပ်နေတတ်သည် — ထို့ကြောင့်
//  ဤ guard က **source နှစ်ဖိုင်ကို တိုက်စစ်**သည် (server boot မလို)။
// ============================================================
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(here, '..', '..'); // repo root
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const CLIENT_GEOCODER = 'client/src/components/MapSearchBox.jsx';
const SERVER_INDEX = 'server/src/index.js';

/** ဖိုင်ထဲမှ `https://<host>` များ (CSP connect-src နှင့် တိုက်ရန် host သာ) */
function hostsIn(src) {
  return [...new Set([...src.matchAll(/https:\/\/([a-z0-9.*-]+\.[a-z]{2,})/gi)].map((m) => m[1]))];
}

/** `connect-src` directive ၏ စာရင်း (index.js ၏ directives object မှ) */
function connectSrc() {
  const src = read(SERVER_INDEX);
  const m = /'connect-src':\s*\[([\s\S]*?)\]/.exec(src);
  assert.ok(m, 'server/src/index.js တွင် CSP `connect-src` မတွေ့ပါ');
  return [...m[1].matchAll(/'([^']+)'|"(https?:\/\/[^"]+)"/g)]
    .map((x) => x[1] || x[2])
    .filter((v) => v && !v.startsWith("'"));
}

/** CSP host/wildcard တစ်ခုက ထို host ကို ခွင့်ပြုလား (`*.example.com` က xx.example.com ကို ဖုံး)
 *  ⚠️ CSP ထဲတွင် scheme ပါလာသည် (`https://overpass-api.de`) — host အဖြစ် ချုံ့၍ တိုက်သည် */
function allows(cspList, host) {
  return cspList.some((raw) => {
    const rule = String(raw).replace(/^https?:\/\//, '');
    if (rule === host) return true;
    if (rule.startsWith('*.')) {
      const base = rule.slice(2);
      return host === base || host.endsWith(`.${base}`);
    }
    return false;
  });
}

describe('🔐 CSP connect-src — geocoder host အားလုံး ခွင့်ပြုထားရမည်', () => {
  const clientHosts = hostsIn(read(CLIENT_GEOCODER));
  const csp = connectSrc();

  it('MapSearchBox ၏ host များကို ဖတ်နိုင်သည် (nominatim + overpass mirrors)', () => {
    assert.ok(clientHosts.includes('nominatim.openstreetmap.org'), clientHosts.join(', '));
    assert.ok(clientHosts.filter((h) => h.startsWith('overpass')).length >= 2, 'Overpass mirror ≥ ၂ ခု လိုသည်');
  });

  it('host တိုင်း `connect-src` ထဲ ပါသည် (မပါလျှင် ရှာဖွေမှု production တွင် ကျ)', () => {
    const missing = clientHosts.filter((h) => !allows(csp, h));
    assert.deepEqual(missing, [], `CSP ထဲ မပါသော host: ${missing.join(', ')}`);
  });

  it("`'self'` နှင့် tile host များ မပျောက်ရ (policy အားနည်းသွားခြင်း ကာရန်)", () => {
    const raw = read(SERVER_INDEX);
    assert.match(raw, /'connect-src':\s*\["'self'"/);
    assert.ok(csp.length >= 5, `connect-src entries: ${csp.length}`);
  });
});
