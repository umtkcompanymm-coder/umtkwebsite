// Sample media generator — writes real files under server/uploads/<kind>/ and
// returns { filename, original_name, mime, size } so seed scripts can insert rows.
// Uses SVG for photos (renders fine in <img>) and a plain text document — no
// image libraries needed, works on Render/CI too.
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { UPLOAD_DIR } from '../middleware/upload.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// deterministic-ish palette per property so cards look distinct
const PALETTES = [
  ['#14532d', '#4ade80', '#ffffff'],
  ['#0c4a6e', '#38bdf8', '#ffffff'],
  ['#7c2d12', '#fb923c', '#ffffff'],
  ['#4a044e', '#c084fc', '#ffffff'],
  ['#450a0a', '#f87171', '#ffffff'],
  ['#064e3b', '#34d399', '#ffffff'],
];

function svgPhoto(palette, w = 800, h = 500) {
  const [c1, c2, c3] = palette;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${c1}"/>
      <stop offset="1" stop-color="${c2}"/>
    </linearGradient>
  </defs>
  <rect width="${w}" height="${h}" fill="url(#g)"/>
  <circle cx="${w * 0.82}" cy="${h * 0.18}" r="${h * 0.16}" fill="${c3}" opacity="0.85"/>
  <circle cx="${w * 0.1}" cy="${h * 0.9}" r="${h * 0.22}" fill="${c1}" opacity="0.35"/>
  <!-- house silhouette -->
  <g fill="#ffffff" opacity="0.92">
    <polygon points="${w * 0.5},${h * 0.22} ${w * 0.3},${h * 0.44} ${w * 0.7},${h * 0.44}"/>
    <rect x="${w * 0.34}" y="${h * 0.44}" width="${w * 0.32}" height="${h * 0.3}" rx="4"/>
    <rect x="${w * 0.44}" y="${h * 0.52}" width="${w * 0.12}" height="${h * 0.22}" rx="2"/>
  </g>
</svg>`;
}

function docText(title, code) {
  const line = '='.repeat(44);
  return `${line}\n  ${title}\n  ${code}\n${line}\n\nနမူနာ စာရွက်စာတမ်း (sample document)\nဤဖိုင်သည် စနစ်စမ်းသပ်ရန် ထည့်ထားသော စာရွက်စာတမ်း နမူနာဖြစ်သည်။\n`;
}

/**
 * Write a sample photo for a property. Returns media-ish row data.
 * @param {number} propId
 * @param {{title:string, region:string, code:string}} p
 */
export function makeSamplePhoto(p, idx = 0) {
  const palette = PALETTES[(p.id + idx) % PALETTES.length];
  const svg = svgPhoto(palette);
  const stamp = `${Date.now()}_${Math.floor(Math.random() * 1e9)}`;
  const filename = `${stamp}_${idx}.svg`;
  const dir = path.join(UPLOAD_DIR, 'photo');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, filename), svg, 'utf8');
  return {
    filename,
    original_name: `${p.code || 'PROP'}-photo-${idx + 1}.svg`,
    mime: 'image/svg+xml',
    size: Buffer.byteLength(svg),
  };
}

/** Write a sample document. Returns media-ish row data. */
export function makeSampleDoc(p) {
  const content = docText(p.title, p.code);
  const stamp = `${Date.now()}_${Math.floor(Math.random() * 1e9)}`;
  const filename = `${stamp}.txt`;
  const dir = path.join(UPLOAD_DIR, 'document');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, filename), content, 'utf8');
  return {
    filename,
    original_name: `${p.code || 'PROP'}-document.txt`,
    mime: 'text/plain',
    size: Buffer.byteLength(content),
  };
}
