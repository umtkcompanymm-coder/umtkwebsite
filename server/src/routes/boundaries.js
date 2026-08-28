import { Router } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

// ============================================================
//  နယ်နိမိတ်မျဉ်း static bundle — /api/boundaries/:level
//  ကြိုထုတ်ထားသော server/data/boundaries/level{N}.json ဖိုင်များကို
//  ဖတ်၍ bbox အတွင်း ကျရောက်သော မျဉ်းများသာ ပြန်ပေးသည်။
//  (scripts/export-boundaries.mjs ဖြင့် ထုတ်သည် — Overpass မှ တစ်ကြိမ်တည်း)
//  → client က နှေးသော external Overpass API ကို ထပ်မခေါ်ရ · payload ပါ
//    bbox အတိုင်း အသေးငယ်စီ ဖြစ်နေသည်။
//  ဖိုင် မရှိသော level သို့မဟုတ် မထုတ်ရသေးပါက 404 — client က Overpass ပြန်သုံးမည်။
// ============================================================

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, '../../data/boundaries');
const VALID_LEVELS = new Set(['2', '4', '6', '7']);

// level → prepared items: { name, geo:[...], bb:[minLat,minLng,maxLat,maxLng] per line }
const cache = new Map();

function lineBbox(line) {
  let min = Infinity, minL = Infinity, max = -Infinity, maxL = -Infinity;
  for (const [la, lo] of line) {
    if (la < min) min = la;
    if (la > max) max = la;
    if (lo < minL) minL = lo;
    if (lo > maxL) maxL = lo;
  }
  return [min, minL, max, maxL];
}

function loadLevel(level) {
  if (cache.has(level)) return cache.get(level);
  const file = path.join(DATA_DIR, `level${level}.json`);
  let items = null;
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    items = raw.map((it) => ({
      name: it.name || '',
      lines: (it.geo || []).map((line) => ({ bb: lineBbox(line), pts: line })),
    }));
  } catch {
    items = null; // ဖိုင် မရှိ/မဖတ်နိုင် — Overpass fallback သုံးရန်
  }
  cache.set(level, items);
  return items;
}

function intersects(q, bb) {
  return !(bb[2] < q[0] || bb[0] > q[2] || bb[3] < q[1] || bb[1] > q[3]);
}

const router = Router();

// GET /api/boundaries/:level?bbox=south,west,north,east
router.get('/:level', (req, res) => {
  const level = req.params.level;
  if (!VALID_LEVELS.has(level)) return res.status(400).json({ error: 'Level range: 4,6,7' });

  // bundle ရှိမှသာ ထို့ဖြင့် — မရှိပါက client က Overpass fallback သုံးရန် 404
  const items = loadLevel(level);
  if (!items) return res.status(404).json({ error: 'boundaries not bundled for this level' });

  let q = null;
  if (req.query.bbox) {
    const [s, w, n, e] = String(req.query.bbox).split(',').map(Number);
    if ([s, w, n, e].every(Number.isFinite)) q = [s, w, n, e];
  }

  const result = [];
  if (q) {
    for (const it of items) {
      const geo = [];
      for (const l of it.lines) if (intersects(q, l.bb)) geo.push(l.pts);
      if (geo.length) result.push({ name: it.name, geo });
    }
  } else {
    for (const it of items) result.push({ name: it.name, geo: it.lines.map((l) => l.pts) });
  }

  // ဒေတာသည် deploy နှင့် ပြောင်းနိုင်သည် — နာရီဝက် မဟုတ်ဘဲ ၅ မိနစ်သာ cache (stale boundary မပြနိုင်စေရန်)
  res.set('Cache-Control', 'public, max-age=300');
  res.set('X-Content-Type-Options', 'nosniff');
  res.json({ level: Number(level), items: result });
});

export default router;
