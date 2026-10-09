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

/** ဖိုင်ထဲမှ `https://<host>` များ (host သာ) */
function hostsIn(src) {
  return [...new Set([...src.matchAll(/https:\/\/([a-z0-9.*-]+\.[a-z]{2,})/gi)].map((m) => m[1]))];
}

/** 🔗 **navigation** link များကို ဖြုတ် — `connect-src` သည် `<a href>` navigation ကို
 *  မထိန်းချုပ်ပါ (ထိန်းချုပ်သည်မှာ fetch/XHR/WebSocket/beacon သာ)။
 *  ⚠️ ၂၀၂၆-၁၀-၀၈ — `MapSearchBox` ၏ popup ထဲ "🧭 လမ်းကြောင်းပြ" သည်
 *  `https://www.google.com/maps/dir/...` (target=_blank) ဖြစ်သည်။ ထို host ကို
 *  `connect-src` ထဲ ထည့်ရန် **မလိုပါ** — ထည့်လျှင် policy အနည်းမဟုတ် ကျယ်သွားမည်
 *  (JS မှ google.com သို့ fetch လုပ်နိုင်သွားမည်)။ ဤ helper က navigation ကို ဖြုတ်၍
 *  **fetch လုပ်သည့် host များကိုသာ** ဆက်လက် တိုက်စစ်စေသည်။ */
function fetchHostsIn(src) {
  return hostsIn(src.replace(/href\s*=\s*"[^"]*"/gi, ''));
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
  const src = read(CLIENT_GEOCODER);
  const clientHosts = hostsIn(src);
  const fetchHosts = fetchHostsIn(src);
  const csp = connectSrc();

  it('MapSearchBox ၏ host များကို ဖတ်နိုင်သည် (nominatim + overpass mirrors)', () => {
    assert.ok(clientHosts.includes('nominatim.openstreetmap.org'), clientHosts.join(', '));
    assert.ok(clientHosts.filter((h) => h.startsWith('overpass')).length >= 2, 'Overpass mirror ≥ ၂ ခု လိုသည်');
  });

  it('fetch host တိုင်း `connect-src` ထဲ ပါသည် (မပါလျှင် ရှာဖွေမှု production တွင် ကျ)', () => {
    const missing = fetchHosts.filter((h) => !allows(csp, h));
    assert.deepEqual(missing, [], `CSP ထဲ မပါသော host: ${missing.join(', ')}`);
    // guard ကိုယ်တိုင် အလုပ်လုပ်နေသည် — fetch host များ ဖြုတ်မခံရ (href ဖြုတ်ခြင်းကြောင့်
    // စာရင်း အလွတ် ဖြစ်သွားလျှင် ဤ guard သည် တိတ်တဆိတ် ပျက်သွားမည်)
    assert.ok(fetchHosts.includes('nominatim.openstreetmap.org'), fetchHosts.join(', '));
    assert.ok(
      fetchHosts.filter((h) => h.startsWith('overpass')).length >= 3,
      `Overpass mirror သုံးခုလုံး စစ်ရန် လိုသည် — ရသည်: ${fetchHosts.join(', ')}`,
    );
  });

  it('🔗 navigation link များကို CSP နှင့် မတိုက်ရ (connect-src က navigation ကို မထိန်းချုပ်)', () => {
    // "🧭 လမ်းကြောင်းပြ" — Google Maps; navigation သာ ဖြစ်၍ connect-src မလိုပါ
    assert.ok(clientHosts.includes('www.google.com'), 'Google Maps လမ်းကြောင်းပြ link ရှိရမည်');
    assert.equal(allows(csp, 'www.google.com'), false, 'connect-src ထဲ မထည့်ရ (policy ကျယ်သွားမည်)');
    assert.equal(fetchHosts.includes('www.google.com'), false, 'href ဖြုတ်ပြီးလျှင် fetch host မကျန်ရ');
  });

  it("`'self'` နှင့် tile host များ မပျောက်ရ (policy အားနည်းသွားခြင်း ကာရန်)", () => {
    const raw = read(SERVER_INDEX);
    assert.match(raw, /'connect-src':\s*\["'self'"/);
    assert.ok(csp.length >= 5, `connect-src entries: ${csp.length}`);
    assert.equal(csp.includes('https://www.google.com') || csp.includes('www.google.com'), false,
      'navigation အတွက် google.com မထည့်ရ — connect-src = fetch သာ');
  });
});
