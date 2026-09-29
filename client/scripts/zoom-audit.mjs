#!/usr/bin/env node
// ============================================================
//  🔍 plots:zoom-audit — index.json ထဲက layer တိုင်းအတွက် zoom (မူလ 3–20) ကို
//     တစ်လှမ်းချင်း လျှောက်၍ **ဘယ် zoom မှာ ဘယ် layer ပေါ်/ပျောက်** သည် ကို ပြသည် +
//     🚫 အကွက် (plot) သည် zoom ချဲ့လာစဉ် ပြန်ပျောက်လျှင် exit 1 (check အဖြစ် သုံးနိုင်)
//
//  အသုံး —
//    npm run plots:zoom-audit
//      → client/public/plots/index.json (build-time bundle · မူလ)
//    npm run plots:zoom-audit -- --url http://localhost:3001/plots/index.json
//      → လက်ရှိ dev server ၏ DB မှ index (အစစ်အမှန် ဒေတာ)
//    npm run plots:zoom-audit -- --url https://umtkrealestate.com/plots/index.json
//      → ထုတ်လုပ်မှု ဒေတာ (deploy မလုပ်မီ စစ်ရန်)
//    npm run plots:zoom-audit -- --from 15 --to 22 --json
//
//  ⚠️ ဤစစ်ဆေးမှုသည် *ဒေတာ + စည်းမျဉ်း* ကို ကြည့်သည် (leaflet မဆွဲ) —
//     စည်းမျဉ်း = lib/plots.js ၏ layerVisibleAtZoom/visibleSets အတိုင်း။
// ============================================================
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { auditZoomRanges, formatAudit, AUDIT_FROM, AUDIT_TO } from '../src/lib/zoomAudit.js';
import { layerVisibleAtZoom } from '../src/lib/plots.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

function parseArgs(argv) {
  const out = { from: AUDIT_FROM, to: AUDIT_TO, json: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--url') out.url = argv[++i];
    else if (a === '--file') out.file = argv[++i];
    else if (a === '--from') out.from = Number(argv[++i]);
    else if (a === '--to') out.to = Number(argv[++i]);
    else if (a === '--json') out.json = true;
    else if (a === '--legacy') out.legacy = true;
    else if (a === '--no-color') out.noColor = true;
    else if (a === '--help' || a === '-h') out.help = true;
  }
  return out;
}

const USAGE = `plots:zoom-audit — layer တိုင်း၏ zoom ပေါ်/ပျောက် စစ်ဆေးမှု

  npm run plots:zoom-audit [-- --url <index.json URL> | --file <path>]
                           [--from 3] [--to 20] [--json] [--no-color]

  --url   index.json ၏ URL (base ပေးလျှင် /plots/index.json တပ်ပေးသည်)
  --file  index.json ဖိုင် (မူလ: client/public/plots/index.json)
  --from  စစ်မည့် zoom အစ (မူလ 3)   --to zoom အဆုံး (မူလ 20)
  --json  ဇယားအစား JSON (script/CI အတွက်)
  --legacy ယခင် စည်းမျဉ်း (အကွက် တွင် maxZoom ကို လိုက်နာ) ဖြင့် စစ် —
           ထုတ်လုပ်မှု deploy အဟောင်း၏ အပြုအမူကို ပြန်ဖန်တီးရန် (2026-09-29 မတိုင်မီ)
`;

/** URL မှ JSON — `fetch` အစား node:http/https (connection: close) — process.exit ချိန်
 *  undici keep-alive socket ကြောင့် Windows တွင် assertion မဖြစ်စေရန် (2026-09-29) */
function fetchJson(url) {
  return new Promise((resolve, reject) => {
    const mod = url.startsWith('https:') ? https : http;
    const req = mod.get(url, { headers: { connection: 'close', accept: 'application/json' } }, (res) => {
      if (res.statusCode !== 200) {
        res.resume();
        reject(new Error(`${url} → HTTP ${res.statusCode}`));
        return;
      }
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { body += c; });
      res.on('end', () => {
        try { resolve(JSON.parse(body)); } catch (e) { reject(new Error(`${url} — JSON မမှန်: ${e.message}`)); }
      });
    });
    req.on('error', reject);
    req.setTimeout(15000, () => req.destroy(new Error(`${url} — timeout`)));
  });
}

async function loadIndex({ url, file }) {
  if (url) {
    const full = /index\.json(\?|$)/.test(url) ? url : `${url.replace(/\/+$/, '')}/plots/index.json`;
    return { source: full, json: await fetchJson(full) };
  }
  const p = path.resolve(ROOT, file || 'public/plots/index.json');
  if (!fs.existsSync(p)) throw new Error(`index.json မတွေ့ပါ: ${p}`);
  return { source: path.relative(ROOT, p), json: JSON.parse(fs.readFileSync(p, 'utf8')) };
}

const args = parseArgs(process.argv.slice(2));
if (args.help) {
  process.stdout.write(USAGE);
  process.exit(0);
}

try {
  const { source, json } = await loadIndex(args);
  // --legacy — ယခင် စည်းမျဉ်း: အကွက် layer သည် မိမိ maxZoom (QGIS minResolution) ကို လိုက်နာခဲ့သည်
  const visibleAt = args.legacy
    ? (s, z) => (s.kind === 'plot' && s.maxZoom != null && z > s.maxZoom ? false : layerVisibleAtZoom(s, z))
    : undefined;
  const report = auditZoomRanges(json.sets, { from: args.from, to: args.to, ...(visibleAt ? { visibleAt } : {}) });

  if (args.json) {
    process.stdout.write(`${JSON.stringify({ source, ...report }, null, 2)}\n`);
  } else {
    const color = !args.noColor && process.stdout.isTTY;
    console.log(`\n🔍 Zoom audit — ${source}`);
    console.log(`   layer ${report.rows.length} ခု · zoom ${report.from}–${report.to}${args.legacy ? ' · ⏪ legacy စည်းမျဉ်း (မတိုင်မီ အပြုအမူ)' : ''}\n`);
    console.log(formatAudit(report, { color }));
    console.log('');
  }
  process.exit(report.violations.length ? 1 : 0);
} catch (e) {
  console.error(`❌ ${e.message}`);
  process.exit(2);
}
