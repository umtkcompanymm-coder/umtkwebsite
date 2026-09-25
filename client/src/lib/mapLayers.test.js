// ============================================================
//  mapLayers — base tile provider guard
//
//  🚨 ဤ test က ဖြစ်ခဲ့ပြီးသား ပြဿနာ ပြန်မဝင်စေရန် ကာသည် (2026-09-25):
//  CARTO (`*.basemaps.cartocdn.com`) သည် basemap များအတွက် **API key** မဖြစ်မနေ လိုအပ်လာပြီ —
//  key မပါဘဲ ခေါ်လျှင် error မပြ (HTTP 200) ဘဲ "API KEY REQUIRED" **watermark tile** ကို ပြန်သည်။
//  ထို့ကြောင့် အကွက် (plot) ခလုတ် ဖွင့်ထားချိန် base ကို CARTO no-labels tile ဖြင့် အစားထိုးသည့်
//  ကုဒ်ဟောင်းကြောင့် မြေပုံတစ်ခုလုံး watermark ဖြစ်ခဲ့သည်။ ယခု မူဝါဒ — CARTO ကို လုံးဝ မသုံး၊
//  keyless OSM mirror များသာ သုံး၍ base-swap ကိုလည်း လုံးဝ မလုပ်တော့ပါ။
//
//  ဤ test သည် **source text** ကို ဖတ်စစ်သည် (leaflet import မလို — မြန်ဆန်/တည်ငြိမ်)။
// ============================================================
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// comment များကို ဖယ်ပြီးမှ စစ်သည် — ဤ guard က **ကုဒ်** တွင် provider/swap မရှိကြောင်း စစ်သည်
// ("ဘာလို့ ဖျက်ထားလဲ" ဆိုသည့် ရှင်းလင်းချက် comment များထဲ သုံးစကားလုံးများ ပါနိုင်သည်)
function stripComments(src) {
  const out = [];
  let inBlock = false;
  for (const line of src.split('\n')) {
    const t = line.trim();
    if (inBlock) { if (t.includes('*/')) inBlock = false; continue; }
    if (t.startsWith('/*')) { if (!t.includes('*/')) inBlock = true; continue; }
    if (t.startsWith('//')) continue;
    out.push(line); // ⚠️ line အဆုံး comment ကို မဖျက်ရ — URL ထဲက "//" ကိုပါ ဖျက်မိမည်
  }
  return out.join('\n');
}

const SRC = stripComments(fs.readFileSync(path.join(__dirname, 'mapLayers.js'), 'utf8'));
const PLOTS = stripComments(fs.readFileSync(path.join(__dirname, '..', 'components', 'PlotsLayer.jsx'), 'utf8'));
const SERVER_INDEX = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'server', 'src', 'index.js'), 'utf8');

describe('base tile providers — API-key လိုသော/watermark ဖြစ်နိုင်သော provider များ မပါရ', () => {
  test('mapLayers.js တွင် CARTO (cartocdn) လုံးဝ မပါတော့ပါ', () => {
    // ဤစာလုံး ပြန်ပါလာလျှင် base မြေပုံသည် "API KEY REQUIRED" watermark ပြန်ဖြစ်နိုင်သည်
    expect(SRC).not.toMatch(/cartocdn/i);
    expect(SRC).not.toMatch(/carto\s/i);
  });

  test('street providers အားလုံးသည် keyless OSM host များသာ ဖြစ်သည်', () => {
    const urls = [...SRC.matchAll(/url:\s*'([^']+)'/g)].map((m) => m[1]);
    expect(urls.length).toBeGreaterThan(0);
    for (const u of urls) {
      expect(u).toMatch(/^https:\/\/(\{s\}\.)?(tile\.openstreetmap\.(org|de|jp)|server\.arcgisonline\.com)\//);
      // key/token ပါသော URL (api_key=… · ?key=… · access_token=…) မဖြစ်ရ
      expect(u).not.toMatch(/api_?key|access_token|[?&]key=/i);
    }
    // fallback အဆင့် ၂ ခု အနည်းဆုံး ရှိရမည် (OSM ပျက်ချိန် မြေပုံ ဗလာ မဖြစ်စေရ)
    expect(urls.filter((u) => /tile\.openstreetmap\./.test(u)).length).toBeGreaterThanOrEqual(3);
  });

  test('base-swap (label မပါ tile အစားထိုးခြင်း) လုံးဝ မရှိတော့ပါ', () => {
    expect(SRC).not.toMatch(/createNoLabelsTile|NOLABELS_TILE|nolabels/);
    expect(PLOTS).not.toMatch(/createNoLabelsTile|nolabels/);
    // PlotsLayer က base/satellite props လက်ခံတော့မည် မဟုတ် — base ကို မထိရ
    expect(PLOTS).not.toMatch(/base\s*=\s*\{\s*osm:/);
  });

  test('server CSP တွင် သုံးသော tile host များ ပါသည် (fallback mirror အပါ)', () => {
    // CSP ထဲ မပါသော host ကို browser က ပိတ်မည် → fallback မလုပ်နိုင် (မြေပုံ ဗလာ)
    const imgSrc = (SERVER_INDEX.match(/'img-src':\s*\[([\s\S]*?)\]/) || [])[1] || '';
    for (const host of ['https://*.tile.openstreetmap.org', 'https://tile.openstreetmap.de', 'https://tile.openstreetmap.jp']) {
      expect(imgSrc, `CSP img-src တွင် ${host} မပါပါ`).toContain(host);
    }
    expect(imgSrc).not.toContain('basemaps.cartocdn.com');
  });
});
