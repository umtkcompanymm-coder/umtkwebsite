// Generate docs/App-Blueprint.pdf from docs/App-Blueprint.html
// Reuses the project's own HTML→PDF pipeline (Puppeteer + Pyidaungsu).
// Usage:  cd server && PUPPETEER_CACHE_DIR="$PWD/.cache/puppeteer" node scripts/build-blueprint-pdf.mjs
import { readFileSync, writeFileSync, mkdirSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { htmlToPdf } from '../src/lib/pdf-html.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const src = join(__dirname, '..', '..', 'docs', 'App-Blueprint.html');
const out = join(__dirname, '..', '..', 'docs', 'App-Blueprint.pdf');

const html = readFileSync(src, 'utf8');
console.log('Rendering PDF (headless Chromium, ~10-30s)...');
const buf = await htmlToPdf(html, { footer: 'UMTK Real Estate — App Blueprint · docs/App-Blueprint.pdf' });
writeFileSync(out, buf);
console.log(`PDF written: ${out} (${(buf.length / 1024).toFixed(0)} KB)`);
