// ============================================================
//  Generate app logo assets from a source image (company logo)
//  Usage: node scripts/gen-logo.mjs <source.png>
//  Output (client/public/icons/):
//  - umtk-logo.png                     — transparent (black background removed)
//  - icon-192.png / icon-512.png       — PWA icons (native black background)
//  - icon-192-maskable.png / icon-512-maskable.png — PWA maskable (80% safe zone)
//  - apple-touch-icon.png              — iOS home-screen icon (180px)
// ============================================================
import sharp from 'sharp';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(__dirname, '../../client/public/icons');
const SRC = process.argv[2];

if (!SRC || !fs.existsSync(SRC)) {
  console.error('Usage: node scripts/gen-logo.mjs <source.png>');
  process.exit(1);
}

fs.mkdirSync(OUT, { recursive: true });

// ---- 1) Transparent logo — near-black pixels → alpha 0 (soft edge) ----
async function makeTransparent(inputPath, outPath, maxSize = 512) {
  const { data, info } = await sharp(inputPath)
    .rotate()
    .resize({ width: maxSize, height: maxSize, fit: 'inside', withoutEnlargement: true })
    .raw()
    .toBuffer({ resolveWithObject: true });
  const out = Buffer.from(data);
  for (let i = 0; i < data.length; i += info.channels) {
    const r = data[i], g = data[i + 1], b = data[i + 2];
    const lum = Math.max(r, g, b);
    let alpha;
    if (lum <= 45) alpha = 0;
    else if (lum >= 110) alpha = 255;
    else alpha = Math.round(((lum - 45) / 65) * 255);
    out[i + 3] = alpha;
  }
  await sharp(out, { raw: { width: info.width, height: info.height, channels: info.channels } })
    .png({ compressionLevel: 9 })
    .toFile(outPath);
  console.log('✓', path.relative(process.cwd(), outPath), `(${info.width}×${info.height})`);
}

// ---- 2) PWA / favicon icons — keep the native black background ----
async function genIcon(inputPath, outPath, size) {
  await sharp(inputPath).rotate().resize(size, size, { fit: 'cover' }).png().toFile(outPath);
  console.log('✓', path.relative(process.cwd(), outPath), `(${size}×${size})`);
}

// Maskable — logo at ~80% centered on black (safe zone for platform cropping)
async function genMaskable(inputPath, outPath, size) {
  const inner = Math.round(size * 0.8);
  const logo = await sharp(inputPath)
    .rotate()
    .resize(inner, inner, { fit: 'cover' })
    .png()
    .toBuffer();
  await sharp({ create: { width: size, height: size, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 1 } } })
    .composite([{ input: logo, left: Math.round((size - inner) / 2), top: Math.round((size - inner) / 2) }])
    .png()
    .toFile(outPath);
  console.log('✓', path.relative(process.cwd(), outPath), `(${size}×${size} maskable)`);
}

await makeTransparent(SRC, path.join(OUT, 'umtk-logo.png'));
await genIcon(SRC, path.join(OUT, 'icon-192.png'), 192);
await genIcon(SRC, path.join(OUT, 'icon-512.png'), 512);
await genMaskable(SRC, path.join(OUT, 'icon-192-maskable.png'), 192);
await genMaskable(SRC, path.join(OUT, 'icon-512-maskable.png'), 512);
await genIcon(SRC, path.join(OUT, 'apple-touch-icon.png'), 180);
console.log('Done — all logo assets generated.');
