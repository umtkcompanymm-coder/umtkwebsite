// 🧩 public — MEDIA — photo download · watermark preview
// ⚠️ route order ကို မ ပြောင်းရ (sub-path နှင့် `:id` တိုက်မိမှု)
import { Router } from 'express';
import { getContactInfo, buildPhotoDownloadComposites, compositePhotoSafely } from '../../lib/images.js';
import { sendServerError } from '../../lib/httpError.js';
import { UPLOAD_DIR } from '../../lib/paths.js';
import sharp from 'sharp';
import fs from 'fs';
import path from 'path';
import { SAMPLE_H, SAMPLE_W, downloadPhotoLimit, getSampleBase, readPhotoWmSettings } from './shared.js';
const router = Router();

router.get('/download-photo/:filename', downloadPhotoLimit, async (req, res) => {
  const { filename } = req.params;
  if (!filename || /[\\/\.]{2}|\.\./.test(filename)) return res.status(400).json({ error: 'Invalid filename' });
  const filePath = path.join(UPLOAD_DIR, 'photo', filename);
  if (!fs.existsSync(filePath)) return res.status(404).json({ error: 'Photo not found' });
  try {
    const meta = await sharp(filePath).metadata();
    if (!meta.width || !meta.height) return res.sendFile(filePath);
    const [info, wm] = await Promise.all([getContactInfo(), readPhotoWmSettings()]);
    const composites = await buildPhotoDownloadComposites(meta, info, wm);
    if (!composites.length) return res.sendFile(filePath);
    // 🖼 ပုံအလွန်သေး (1×1 ကဲ့သို့) တွင်လည်း မ ကျစေရ — compositePhotoSafely() က overlay များကို
    // base အတွင်း fit လုပ်ပြီး တစ်ကြိမ်တည်း composite လုပ်သည် (ထပ် ချုံ့သည့် retry မ ရှိ။ 2026-11-20)။
    const result = await compositePhotoSafely(filePath, composites, meta);
    const mime = filename.endsWith('.webp') ? 'image/webp' : filename.endsWith('.png') ? 'image/png' : 'image/jpeg';
    res.set('Content-Type', mime);
    res.set('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(result);
  } catch (e) {
    // 🔐 F-02 — fail-open ပိတ် — error path မှ မူရင်း (watermark မပါ) ဖိုင်ကို ဘယ်တော့မှ မကျွေးပါ။
    // (ယခင်က sharp composite မအောင်လျှင် original ပြန်ပို့သည် — watermark ကာကွယ်မှု ကျော်လွယ်သည်)
    console.error('[download-photo] failed:', e.message);
    return sendServerError(res, e, 'download-photo');
  }
});

// နမူနာကြည့်ရှုမှု — public (logo/contact info များက website တွင် ပြီးသား public) — cache မလုပ်ရန် no-store
router.get('/photo-watermark-preview', async (req, res) => {
  try {
    const [info, wm] = await Promise.all([getContactInfo(), readPhotoWmSettings()]);
    const base = await getSampleBase();
    const meta = { width: SAMPLE_W, height: SAMPLE_H };
    const composites = await buildPhotoDownloadComposites(meta, info, wm);
    const out = composites.length
      ? await sharp(base).composite(composites).jpeg({ quality: 90 }).toBuffer()
      : base;
    res.set('Content-Type', 'image/jpeg');
    res.set('Cache-Control', 'no-store');
    res.send(out);
  } catch (e) {
    return sendServerError(res, e, 'photo-watermark-preview');
  }
});


export default router;
