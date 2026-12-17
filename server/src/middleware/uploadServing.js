import path from 'path';
import fs from 'fs';
import express from 'express';
import { q1, query } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import { requirePerm } from '../lib/permissions.js';

function registerUploadServing(app, { UPLOAD_DIR }) {

// 🔐 Uploads လုံခြုံရေး — (1) nosniff (MIME sniffing ဖြင့် HTML အတု run မခံရအောင်)
// (2) ပုံ/ဗီဒီယို မဟုတ်သော ဖိုင်များ (.html/.svg/.js… ) ကို browser ထဲ inline ဖွင့်၍ XSS မဖြစ်စေရန်
//     Content-Disposition: attachment (download သာ ခိုင်း) — stored XSS ကာကွယ်ရန် အရေးကြီးဆုံး အလွှာ
const IMAGE_EXT = new Set(['.jpg', '.jpeg', '.png', '.gif', '.webp', '.bmp', '.avif']); // svg မပါ — svg သည် script ထည့်နိုင်သော format (legacy svg များပါ download သာ)
const VIDEO_EXT = new Set(['.mp4', '.webm', '.mov', '.avi', '.mkv', '.ogg', '.ogv']);
// browser ထဲ (iframe/lightbox) တွင် ဘေးကင်းစွာ inline ဖွင့်၍ရသော ဖိုင်များ — PDF သည် browser ၏
// sandboxed PDF viewer ဖြင့် ပြသည် (script run မလုပ်နိုင်) · txt သည် text/plain ဖြစ်၍ လုံခြုံ
const INLINE_EXT = new Set(['.pdf', '.txt']);
app.use('/uploads', (req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  const ext = path.extname(req.path).toLowerCase();
  // ပုံ/ဗီဒီယို + inline-ဖွင့်နိုင်သော ဖိုင်များ မှလွဲ၍ ကျန်အကုန် (.html/.svg/.js/.docx/.xlsx…) ကို
  // Content-Disposition: attachment (download သာ ခိုင်း) — stored XSS ကာကွယ်ရန် အရေးကြီးဆုံး အလွှာ
  if (!IMAGE_EXT.has(ext) && !VIDEO_EXT.has(ext) && !INLINE_EXT.has(ext)) {
    res.setHeader('Content-Disposition', 'attachment');
  }
  next();
});
// ⚡ Performance — upload ဖိုင်နာမည်များသည် timestamp+random ဖြင့် ဖန်တီး၍
// များသောအားဖြင့် မပြောင်းသော်လည်း — watermark backfill ကဲ့သို့ ဖိုင်ကို
// နာမည်တူနှင့် in-place ပြန်ရေးနိုင်သည် (ပုံ/ဗီဒီယို ပြန်လည်ကြည့်ရှုမှု မြန်စေရန်)
// → immutable မသုံးဘဲ ၇ ရက် cache ထားသည် — reload လုပ်တိုင်း browser က
// ပြန်စစ်ပြီး (revalidate) ပြောင်းထားသော ဖိုင်ကို ချက်ချင်းမြင်ရသည်
// 🔐 Sensitive document guard (H-2 fix + F-07) — /uploads/document/* ကို auth မလိုဘဲ ဒေါင်းလုဒ်လို့မရအောင်:
//  · knowledge_files (public knowledge articles) → public အတိုင်း (website ဆောင်းပါး ပူးတွဲဖိုင်)
//  · property_media (ပိုင်ရှင်/ID/စာချုပ်) → F-07 အရ public မဟုတ်တော့ပါ —
//    staff (properties.view) သို့မဟုတ် ပိုင်ရှင် agent (properties.owner_user_id)
//  · client_media (ID card / စာချုပ်) → staff (clients.view) သို့မဟုတ် ပိုင်ရှင် agent (clients.assigned_to)
//  · transaction_media (contracts) → staff (transactions.view) သို့မဟုတ် ပိုင်ရှင် agent (t.created_by / client.assigned_to)
//  · unknown file → 404 (filename မသိ၍ guess လုပ်လို့မရ — timestamp+random)
//  · protected ဖိုင်အားလုံး — Cache-Control: private, no-store (shared cache/proxy မှ မသိမ်းစေရန်)
// photo/video များကို public အတိုင်း ထား (website ပေါ်တွင် လိုအပ်)
// ⚠️ express.static မတိုင်မီ မှတ်ပုံတင်ရမည် (static က ဖိုင်ရှိလျှင် guard ကို မရောက်ဘဲ ကျွေးသည်)
app.use('/uploads/document', async (req, res, next) => {
  const raw = String(req.path || '').replace(/^\/+/, '');
  const file = raw.replace(/[^A-Za-z0-9._-]/g, ''); // path traversal guard (photo thumb နှင့် တူညီသော policy)
  if (!file || file !== raw) return res.status(404).json({ error: 'Not found' });
  try {
    // public by design — knowledge attachments (ဆောင်းပါး ပူးတွဲဖိုင်)
    if (await q1('SELECT 1 FROM knowledge_files WHERE filename = $1 LIMIT 1', [file])) return next();
    // 🔐 F-07 — property documents: staff (properties.view) သို့မဟုတ် ပိုင်ရှင် agent (owner_user_id)
    const pm = await q1(
      `SELECT p.owner_user_id FROM property_media m
       JOIN properties p ON p.id = m.property_id
       WHERE m.filename = $1 AND m.kind = $2 LIMIT 1`, [file, 'document']
    );
    if (pm) {
      // requireAuth က req.user ကို ဖြည့်ပေးသည် (uploads path မှာ global auth မရှိ)
      return requireAuth(req, res, async (err) => {
        if (err) return next(err);
        res.setHeader('Cache-Control', 'private, no-store');
        if (req.user.role === 'agent' && pm.owner_user_id === req.user.id) return next();
        return requirePerm('properties.view')(req, res, () => next());
      });
    }
    // protected — client documents: staff (clients.view) သို့မဟုတ် ပိုင်ရှင် agent (assigned_to)
    const cm = await q1(
      `SELECT c.assigned_to FROM client_media cm
       JOIN clients c ON c.id = cm.client_id
       WHERE cm.filename = $1 AND cm.kind = $2 LIMIT 1`, [file, 'document']
    );
    if (cm) {
      // requireAuth က req.user ကို ဖြည့်ပေးသည် (uploads path မှာ global auth မရှိ)
      return requireAuth(req, res, async (err) => {
        if (err) return next(err);
        res.setHeader('Cache-Control', 'private, no-store');
        if (req.user.role === 'agent' && cm.assigned_to === req.user.id) return next();
        return requirePerm('clients.view')(req, res, () => next());
      });
    }
    // protected — transaction contracts: staff (transactions.view) သို့မဟုတ် ပိုင်ရှင် agent (created_by / client.assigned_to)
    const tm = await q1(
      `SELECT t.created_by, c.assigned_to FROM transaction_media tm
       JOIN transactions t ON t.id = tm.transaction_id
       LEFT JOIN clients c ON c.id = t.client_id
       WHERE tm.filename = $1 AND tm.kind = $2 LIMIT 1`, [file, 'document']
    );
    if (tm) {
      return requireAuth(req, res, async (err) => {
        if (err) return next(err);
        res.setHeader('Cache-Control', 'private, no-store');
        if (req.user.role === 'agent' && (tm.created_by === req.user.id || tm.assigned_to === req.user.id)) return next();
        return requirePerm('transactions.view')(req, res, () => next());
      });
    }
    return res.status(404).json({ error: 'Not found' });
  } catch (e) {
    console.error('[uploads-doc-guard]', e.message);
    return res.status(500).json({ error: 'Internal error' });
  }
});
app.use('/uploads', express.static(UPLOAD_DIR, { maxAge: '7d' }));



// ⚡ Performance — WebP thumbnail (card/grid/lightbox-thumb များအတွက်)
// upload ချိန်တွင် uploads/photo/thumb-<file>.webp ဖြစ်အောင် ထုတ်ထားသည် —
// thumb မရှိလျှင် (အဟောင်း/seed ပုံများ) မူရင်းပုံကို ပြန်ကျွေးသည်
app.get('/uploads/photo/t/:file', (req, res, next) => {
  const file = String(req.params.file).replace(/[^A-Za-z0-9._-]/g, ''); // path traversal ကာကွယ်
  if (!file) return next();
  const thumbPath = path.join(UPLOAD_DIR, 'photo', `thumb-${file}.webp`);
  if (fs.existsSync(thumbPath)) {
    res.set('Cache-Control', 'public, max-age=604800');
    res.set('X-Content-Type-Options', 'nosniff');
    return res.sendFile(thumbPath);
  }
  const origPath = path.join(UPLOAD_DIR, 'photo', file);
  if (fs.existsSync(origPath)) {
    res.set('Cache-Control', 'public, max-age=604800');
    res.set('X-Content-Type-Options', 'nosniff');
    return res.sendFile(origPath);
  }
  return res.redirect(302, '/uploads/photo/' + encodeURIComponent(file));
});

// 🛟 DB base64 fallback — /uploads/photo/:file ကို disk မှာ မတွေ့ရင် (backup restore ပြီးနောက်
// ဒါမှမဟုတ် ဖိုင် sync လွဲခြင်း · uploads/ သည် .gitignore ဖြစ်သဖြင့် clone/zip ဖြင့် မပါလာခြင်း)
// DB ထဲမှ သိမ်းထားသော base64 (property_media.data · announcements.image_data · avatar_data ·
// agency_logo_data · logo_data) မှ ပြန်ကျွေးသည် — schema.sql က ကတိပြုထားသော အပြုအမူ။
// (static က disk မှာ ရှိသော ဖိုင်ကို အရင်ကျွေးပြီးမှ next() → ဤ route ရောက်သည်)
const IMG_MIME_RE = /^image\/(jpeg|png|gif|webp|bmp|avif)$/;
async function serveDbPhoto(req, res, next) {
  try {
    const file = String(req.params.file || '').replace(/[^A-Za-z0-9._-]/g, ''); // path traversal ကာကွယ်
    if (!file || file.startsWith('thumb-')) return next();
    const url = '/uploads/photo/' + file;
    // 1) property photos — data column (base64)
    let row = (await query(
      `SELECT data, mime FROM property_media WHERE filename = $1 AND kind = 'photo' AND COALESCE(data, '') <> '' LIMIT 1`, [file]
    )).rows[0];
    // 2) ကြော်ငြာ/သတင်း Banner ပုံ — image_data (base64 · migration 024)
    //    (announcements.image သည် URL အဖြစ် သိမ်း — ဖိုင် ပျောက်လျှင် ဤမိတ္တူမှ ကျွေး)
    if (!row) row = (await query(
      `SELECT image_data AS data, image_mime AS mime FROM announcements WHERE image = $1 AND COALESCE(image_data, '') <> '' LIMIT 1`, [url]
    )).rows[0];
    // 3) user avatar / agency logo · agent avatar · client avatar
    if (!row) row = (await query(
      `SELECT COALESCE(avatar_data, agency_logo_data) AS data, COALESCE(avatar_mime, agency_logo_mime) AS mime
         FROM users WHERE avatar = $1 OR agency_logo = $1 LIMIT 1`, [url]
    )).rows[0];
    if (!row) row = (await query(
      `SELECT avatar_data AS data, avatar_mime AS mime FROM agents WHERE avatar = $1 LIMIT 1`, [url]
    )).rows[0];
    if (!row) row = (await query(
      `SELECT avatar_data AS data, avatar_mime AS mime FROM clients WHERE avatar = $1 LIMIT 1`, [url]
    )).rows[0];
    // 4) brand logo (settings key-value)
    if (!row) {
      const kv = (await query(
        `SELECT key, value FROM settings WHERE key = ANY($1::text[])`, [['logo', 'logo_data']]
      )).rows;
      const m = {};
      for (const r of kv) m[r.key] = r.value;
      if (m.logo_data && m.logo === url) row = { data: m.logo_data, mime: 'image/webp' };
    }
    if (!row || !row.data) return next(); // တကယ့် 404 — SPA catch-all က uploads/ ကို ကျော်နေမို့ default 404
    const mime = IMG_MIME_RE.test(String(row.mime || '')) ? row.mime : 'application/octet-stream';
    res.set('Content-Type', mime);
    res.set('Cache-Control', 'public, max-age=604800');
    res.set('X-Content-Type-Options', 'nosniff');
    if (mime === 'application/octet-stream') res.setHeader('Content-Disposition', 'attachment');
    return res.send(Buffer.from(row.data, 'base64'));
  } catch (e) {
    console.error('[uploads-db-fallback]', e.message);
    return next();
  }
}
app.get('/uploads/photo/:file', serveDbPhoto);
}

export { registerUploadServing };
