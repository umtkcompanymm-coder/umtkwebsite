import fs from 'fs';
import path from 'path';
import sharp from 'sharp';

const PHOTO_DIR = '/opt/realestate/server/uploads/photo';

const files = fs.readdirSync(PHOTO_DIR)
  .filter(f => /\.(jpe?g|webp|png)$/i.test(f) && !f.startsWith('thumb-'));

console.log(`Found ${files.length} photos to process`);

// Step 1: Crop contact strip from old photos
for (const file of files) {
  const filePath = path.join(PHOTO_DIR, file);
  try {
    const meta = await sharp(filePath).metadata();
    if (!meta.width || !meta.height) { console.log(`${file}: SKIP (no metadata)`); continue; }
    
    const W = meta.width;
    const H = meta.height;
    
    // Contact strip height = 9% of width, clamped to 52-92px
    const stripH = Math.max(52, Math.min(92, Math.round(W * 0.09)));
    const newH = H - stripH;
    
    if (newH < 100) { console.log(`${file}: SKIP (too small after crop)`); continue; }
    
    // Check if bottom area looks like a contact strip (dark band)
    const sampleH = Math.round(H * 0.1);
    const sample = await sharp(filePath)
      .extract({ top: H - sampleH, left: 0, width: W, height: sampleH })
      .raw()
      .toBuffer();
    let sum = 0;
    for (let i = 0; i < sample.length; i += 3) {
      sum += sample[i] + sample[i + 1] + sample[i + 2];
    }
    const avgBrightness = sum / (sample.length / 3) / 3;
    
    if (avgBrightness > 120) {
      console.log(`${file}: SKIP (bottom brightness ${Math.round(avgBrightness)} - no contact strip)`);
      continue;
    }
    
    // Crop off the contact strip
    const cropped = await sharp(filePath)
      .extract({ top: 0, left: 0, width: W, height: newH })
      .toBuffer();
    
    fs.writeFileSync(filePath, cropped);
    console.log(`${file}: CROPPED ${W}x${H} -> ${W}x${newH} (removed ${stripH}px strip, brightness=${Math.round(avgBrightness)})`);
    
  } catch (e) {
    console.error(`${file}: ERROR ${e.message}`);
  }
}

// Step 2: Apply logo watermark
console.log('\nApplying logo watermark...');

const images = await import('/opt/realestate/server/src/lib/images.js');
const { applyPhotoWatermark, getLogoBuffer } = images;

const logo = await getLogoBuffer();
if (!logo) {
  console.error('No logo found');
  process.exit(1);
}

const photoFiles = fs.readdirSync(PHOTO_DIR)
  .filter(f => /\.(jpe?g|webp|png)$/i.test(f) && !f.startsWith('thumb-'));

for (const file of photoFiles) {
  const filePath = path.join(PHOTO_DIR, file);
  try {
    const ok = await applyPhotoWatermark(filePath, logo);
    console.log(`Watermark ${file}: ${ok ? 'OK' : 'SKIP'}`);
  } catch (e) {
    console.error(`Watermark ${file}: ERROR ${e.message}`);
  }
}

console.log('\nDone!');
