import { Router } from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { Writable } from 'stream';
import multer from 'multer';
import bcrypt from 'bcryptjs';
import { ZipWriter, ZipReader, BlobReader, Uint8ArrayWriter, TextReader, configure } from '@zip.js/zip.js/index-native.js';
// Node — Web Worker မသုံး (embedded JS zlib)
configure({ useWebWorkers: false });
import { fileURLToPath } from 'url';
import { query, q1, pool } from '../db.js';
import { getSetting, getSettings } from '../lib/settings.js';
import { requireAuth } from '../middleware/auth.js';
import { requirePerm } from '../lib/permissions.js';
import { logActivity } from '../lib/audit.js';
import { cloudConfig, sendTelegramMessage, testMega, pushBackup, pushCloudFile, hasCloudDestination } from '../lib/cloudBackup.js';
import { UPLOAD_DIR, verifyUploadContent } from '../middleware/upload.js';
import { getZipPassword, setZipPassword } from '../lib/zipPassword.js';
import { ensureTempRoot, newTempPath, readHeadBytes, safeUnlink } from '../lib/tempArtifacts.js';
import { readOnlySideEffectGate } from '../lib/readOnlyStartup.js';

const router = Router();
router.use(requireAuth, requirePerm('backup.manage'));

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const BACKUP_DIR = path.join(__dirname, '../../backups');
// 🔒 MA-06 Phase 6E — read-only startup must not create the backup directory.
// Invalid MA06_READ_ONLY_STARTUP values throw here before any mkdir side effect.
if (readOnlySideEffectGate()) {
  console.log('[backup] read-only mode — skipped BACKUP_DIR creation');
} else {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
}

const TABLES = [
  'settings', 'user_groups', 'users', 'activity_logs', 'properties', 'property_media', 'property_history',
  // Website view log (unique visitor dedup) — properties ပြီးမှ re-insert (FK: property_id → properties)
  'property_view_log',
  'clients', 'client_notes', 'client_media', 'follow_ups', 'transactions', 'transaction_media',
  'inquiries', 'locations', 'announcements', 'sales_stats',
  // အကျိုးဆောင်များ (agents) နှင့် ကြော်ငြာမှတ်တမ်း (ads — Market Watch) —
  // backup/restore တွင် ပါဝင်စေရန် (ads.property_id → properties ON DELETE CASCADE ဖြစ်၍
  // restore စဉ် DELETE FROM properties က ads ကိုပါ cascade ဖျက်နိုင်သည် — TABLES ထဲမပါလျှင် ပျောက်သွားမည်)
  'agents', 'ads',
  // Backup ဖိုင်စာရင်း (registry) — backup/restore တွင် ပါဝင်စေရန်။
  // TABLES ၏ နောက်ဆုံးတွင် ထားသည် — wipe (reverse order) က backups ကို users မဖျက်မီ အရင်ဖျက်၍၊
  // re-insert (TABLES order) က backups ကို users ပြီးမှ ထည့်သည် (FK: backups.created_by → users.id)
  'backups',
];

// ---------------- ZERO SETTINGS (ဒေတာသုညပြန်ချခြင်း) ----------------
// scope → ရှင်းမည့် table များ (child → parent အစဉ် — FK-safe DELETE အတွက်)
// မှတ်ချက်: transactions.property_id → properties ON DELETE CASCADE ဖြစ်၍ —
// အိမ်ခြံမြေစာရင်း scope ဖျက်လျှင် ဆက်စပ် အရောင်း/ငှားမှတ်တမ်းများလည်း ပါဖျက်သည် (ထို scope ထဲတွင် အတူစုထားသည်)
const RESET_SCOPES = {
  properties: {
    label: 'အိမ်ခြံမြေစာရင်းများ (+ အရောင်း/ငှားမှတ်တမ်း)',
    desc: 'အိမ်ခြံမြေစာရင်း + ပုံ/ဗီဒီယို/ဖိုင် + Timeline + ကြော်ငြာမှတ်တမ်း (Market Watch) — ဆက်စပ် အရောင်း/ငှားမှတ်တမ်းများလည်း ပါဖျက်မည် (FK မှီခို)',
    tables: ['ads', 'property_history', 'property_media', 'transaction_media', 'transactions', 'properties'],
  },
  transactions: {
    label: 'အရောင်း/ငှား မှတ်တမ်း',
    desc: 'အရောင်း/အဝယ်/အငှား မှတ်တမ်း + ပူးတွဲဖိုင်များ — အိမ်ခြံမြေစာရင်းများကို မထိပါ',
    tables: ['transaction_media', 'transactions'],
  },
  clients: {
    label: 'Client CRM',
    desc: 'Client များ + မှတ်စု/ပုံ + Follow-up — အရောင်း/ငှားမှတ်တမ်းများမှ Client ချိတ်ဆက်မှု ဖြုတ်ခံရမည် (SET NULL)',
    tables: ['follow_ups', 'client_media', 'client_notes', 'clients'],
  },
  sales_stats: {
    label: 'ဈေးကွက်စာရင်း (Market Watch)',
    desc: 'လက်စွဲ/နှစ်ဟောင်း ဈေးကွက်စာရင်း — ဒေသ Line ဇယားအတွက် ထည့်ထားသော စာရင်းများ',
    tables: ['sales_stats'],
  },
  inquiries: {
    label: 'Website မေးမြန်းချက်များ',
    desc: 'Website Contact နှင့် အိမ်ခြံမြေအသေးစိတ်မှ မေးမြန်းချက်များ',
    tables: ['inquiries'],
  },
  ads: {
    label: 'ကြော်ငြာ/သတင်းများ',
    desc: 'Website ကြော်ငြာ Banner ၊ သတင်းများ နှင့် ၎င်းတို့၏ ပုံ/ဗီဒီယိုများ',
    tables: ['announcements'],
  },
  users: {
    label: 'User များနှင့် အဖွဲ့များ',
    desc: 'User အကောင့်အားလုံး + User အဖွဲ့များ (လက်ရှိဝင်ထားသော စီမံခန့်ခွဲသူ ကိုယ်တိုင် မပါ)',
    tables: ['users', 'user_groups'],
  },
  settings: {
    label: 'ဆက်တင်များ',
    desc: 'ကုမ္ပဏီအမည်/လိုဂို/အရောင်/ဖောင့်၊ dropdown စာရင်းများ စသည် — မူလပုံစံသို့ ပြန်ထား',
    tables: ['settings'],
  },
  logs: {
    label: 'မှတ်တမ်းများ',
    desc: 'လုပ်ဆောင်ချက်မှတ်တမ်း (Activity) နှင့် Backup ဖိုင်စာရင်း',
    tables: ['activity_logs', 'backups'],
  },
};

// scope တစ်ခုချင်းစီ၏ ရှင်းမည့် အရေအတွက်
router.get('/reset-preview', async (req, res) => {
  const scopes = {};
  for (const [key, scope] of Object.entries(RESET_SCOPES)) {
    let count = 0;
    for (const t of scope.tables) {
      const r = await q1(`SELECT COUNT(*)::int AS n FROM ${t} LIMIT 1`);
      count += r.n;
    }
    scopes[key] = { label: scope.label, desc: scope.desc, count };
  }
  res.json({ scopes });
});

// scope များ သုညပြန်ချခြင်း
router.post('/reset', async (req, res) => {
  const scopes = Array.isArray(req.body?.scopes) ? req.body.scopes : [];
  const valid = [...new Set(scopes.filter((s) => RESET_SCOPES[s]))];
  if (!valid.length) return res.status(400).json({ error: 'ရွေးစရာ အနည်းဆုံးတစ်ခု ရွေးပါ' });

  const files = []; // ဖျက်ရမည့် upload ဖိုင်များ (relative — DB အောင်မြင်မှသာ ဖျက်မည်)
  const backupFiles = []; // backup ဖိုင်များ (full path — DB အောင်မြင်မှသာ ဖျက်မည်)
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // ဒေတာ scope များ — FK-safe DELETE (child → parent) + serial sequence ပြန်ချိန်
    // (TRUNCATE CASCADE မသုံး — scope တစ်ခုခွဲဖျက်လျှင် အခြားဇယားများကို မတော်တဆ ပါမဖျက်စေရန်)
    const collectMediaRows = async (table) => {
      // 🗑 reset မတိုင်မီ ဖိုင် **အားလုံး** ကို စုရသည် — LIMIT ထည့်လျှင် ဖိုင် ကျန်မည် (arch:full-scan)
      const r = await client.query(`SELECT kind, filename FROM ${table} /* arch:full-scan */`);
      r.rows.forEach((row) => { if (row.filename) files.push(path.join(row.kind, row.filename)); });
    };
    const resetSeq = (table) => client.query(
      `SELECT setval(pg_get_serial_sequence('${table}', 'id'), COALESCE((SELECT MAX(id) FROM ${table}), 0) + 1, false) LIMIT 1`
    );
    const clearTables = async (tables) => {
      for (const t of tables) { await client.query(`DELETE FROM ${t}`); await resetSeq(t); }
    };

    if (valid.includes('properties')) {
      await collectMediaRows('property_media');
      await collectMediaRows('transaction_media');
      await clearTables(RESET_SCOPES.properties.tables);
    }
    if (valid.includes('transactions')) {
      await collectMediaRows('transaction_media');
      await clearTables(RESET_SCOPES.transactions.tables);
    }
    if (valid.includes('clients')) {
      await collectMediaRows('client_media');
      await clearTables(RESET_SCOPES.clients.tables);
    }
    if (valid.includes('sales_stats')) {
      await clearTables(RESET_SCOPES.sales_stats.tables);
    }
    if (valid.includes('inquiries')) {
      await clearTables(RESET_SCOPES.inquiries.tables);
    }

    if (valid.includes('ads')) {
      const a = await client.query('SELECT image, video FROM announcements /* arch:full-scan */');
      a.rows.forEach((r) => {
        for (const u of [r.image, r.video]) {
          if (u && u.startsWith('/uploads/')) files.push(u.replace(/^\/uploads\//, ''));
        }
      });
      await client.query('TRUNCATE announcements RESTART IDENTITY CASCADE');
    }

    if (valid.includes('users')) {
      await client.query('DELETE FROM user_groups');
      await client.query('DELETE FROM users WHERE id <> $1', [req.user.id]);
      await client.query('UPDATE users SET group_id = NULL, role = $2 WHERE id = $1', [req.user.id, 'admin']);
      await client.query(`SELECT setval(pg_get_serial_sequence('users', 'id'), COALESCE((SELECT MAX(id) FROM users), 1), false) LIMIT 1`);
      await client.query(`SELECT setval(pg_get_serial_sequence('user_groups', 'id'), 1, false) LIMIT 1`);
    }

    if (valid.includes('settings')) {
      const logo = await getSetting('logo', { exec: (sql, params) => client.query(sql, params) });
      if (logo && logo.startsWith('/uploads/')) files.push(logo.replace(/^\/uploads\//, ''));
      await client.query('TRUNCATE settings RESTART IDENTITY CASCADE');
    }

    if (valid.includes('logs')) {
      const b = await client.query('SELECT filename FROM backups /* arch:full-scan */');
      b.rows.forEach((r) => { if (r.filename) backupFiles.push(path.join(BACKUP_DIR, r.filename)); });
      await client.query('TRUNCATE activity_logs, backups RESTART IDENTITY CASCADE');
    }

    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK');
    return res.status(400).json({ error: `သုညပြန်ချရန် မအောင်မြင်ပါ: ${e.message}` });
  }

  // upload ဖိုင်များ ရှင်းလင်း — best-effort (path traversal မဖြစ်အောင် စစ်ထားသည်)
  for (const rel of files) {
    try {
      if (!rel || rel.includes('..') || path.isAbsolute(rel)) continue;
      const p = path.join(UPLOAD_DIR, rel);
      if (p.startsWith(UPLOAD_DIR + path.sep) && fs.existsSync(p)) fs.unlinkSync(p);
    } catch {}
  }
  // backup ဖိုင်များ ရှင်းလင်း — best-effort
  for (const p of backupFiles) {
    try { if (fs.existsSync(p) && p.startsWith(BACKUP_DIR)) fs.unlinkSync(p); } catch {}
  }

  await logActivity(req.user, 'reset_data', 'system', null, { scopes: valid });
  res.json({ ok: true, message: 'ရွေးထားသော အကြောင်းအရာများ သုညပြန်ချပြီးပါပြီ' });
});

// ---------------- CREATE BACKUP (လက်ဖြင့် + အလိုအလျောက် နှစ်မျိုးလုံး သုံးသည့် core function) ----------------
export async function createBackup({ note = '', userId = null, activity = null } = {}) {
  const data = {};
  for (const t of TABLES) {
    // 📦 backup သည် ဇယား **အားလုံး** လိုသည် (LIMIT ထည့်လျှင် backup မ ပြည့် · restore တွင် ဒေတာ ပျောက်)
    const rows = await query(`SELECT * FROM ${t} /* arch:full-scan */`);
    data[t] = rows.rows;
  }
  const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
  const filename = `backup_${stamp}.json`;
  const content = JSON.stringify({ app: 're-app', version: 1, created_at: new Date().toISOString(), note, data }, null, 1);
  const filePath = path.join(BACKUP_DIR, filename);
  fs.writeFileSync(filePath, content, 'utf8');
  const row = await q1(
    `INSERT INTO backups (filename, size, note, created_by) VALUES ($1,$2,$3,$4) RETURNING *`,
    [filename, Buffer.byteLength(content), note, userId]
  );
  // နောက်ဆုံး keep ခုသာ သိမ်းမည် — disk ပြည့်မသွားစေရန် (auto_backup_keep ဆက်တင်မှ)
  let keep = 30;
  try {
    const keepVal = await getSetting('auto_backup_keep');
    if (keepVal) keep = Math.max(1, Math.min(500, parseInt(keepVal, 10) || 30));
  } catch {}
  // နောက်ဆုံး keep ခုသာ သိမ်းမည် — OFFSET (keep-1) ဖြင့် ဖျက်သည်
  // (WHERE id <> $1 က အသစ်ထည့်ထားသော row ကို ဖယ်ထားလို့ — OFFSET keep ဆိုလျှင်
  //  စုစုပေါင်း keep+1 ဖြစ်နေချိန်တွင် ဘာမှ မဖျက်ဖြစ်ဘဲ အရေအတွက် keep+1 မှာ ကပ်နေသည်)
  const old = await query(
    `SELECT id, filename FROM backups WHERE id <> $1 ORDER BY created_at DESC OFFSET ${Math.max(0, keep - 1)}`,
    [row.id]
  );
  for (const o of old.rows) {
    try { if (fs.existsSync(path.join(BACKUP_DIR, o.filename))) fs.unlinkSync(path.join(BACKUP_DIR, o.filename)); } catch {}
    await q1('DELETE FROM backups WHERE id = $1', [o.id]);
  }
  if (activity) await logActivity(activity, 'create_backup', 'backup', row.id, { filename });
  // Cloud Backup (Telegram / MEGA) — ဖွင့်ထားလျှင် ဖိုင် upload (fire-and-forget — backup ဖန်တီးခြင်းကို မနှောင့်ရန်)
  pushBackup(filePath, filename).catch((e) => console.error('[cloud-backup] push failed:', e.message));
  return row;
}

router.post('/create', async (req, res) => {
  const row = await createBackup({ note: req.body?.note || '', userId: req.user.id, activity: req.user });
  res.status(201).json({ backup: row });
});

// uploads/ အောက်ရှိ ဖိုင်အစစ်အားလုံး စာရင်း — full backup (ZIP) တွင် ထည့်ရန်
// (rel = uploads/ နှင့် ဆက်စပ်သော လမ်းကြောင်း · thumbnails (thumb-*.webp) ပါ ပါဝင်သည်)
function collectUploadFiles() {
  const out = [];
  if (!fs.existsSync(UPLOAD_DIR)) return out;
  const walk = (dir, rel) => {
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const abs = path.join(dir, e.name);
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(abs, r);
      else if (e.isFile()) {
        let size = 0;
        try { size = fs.statSync(abs).size; } catch {}
        out.push({ rel: `uploads/${r}`, abs, size });
      }
    }
  };
  walk(UPLOAD_DIR, '');
  return out;
}

// Full backup ZIP တည်ဆောက်ခြင်း — ⚠️ temp **ဖိုင်သို့ stream ရေးသည်** (RAM ထဲ လုံးဝ မဆောက်) —
// 1) DB dump (ဇယား ၂၁ ခုလုံး — activity_logs အပါအဝင်) → backup.json
// 2) uploads/ အောက်ရှိ ဖိုင်အစစ်အားလုံး (photo/video/document/brand) → uploads/…
// 3) manifest.json (အသေးစိတ်) → ZIP ထဲ ထည့်
// 4) password ပေးထားလျှင် WinZIP AES-256 ဖြင့် ကာကွယ် (zip.js) — မပေးလျှင် ကာကွယ်မှုမရှိ
//
// 🚨 OOM ကာကွယ်ချက် (2026-10-14) — ယခင် အကောင်အထည်ဖော်မှုသည် ZIP တစ်ခုလုံးကို
// `Uint8ArrayWriter` ဖြင့် RAM ထဲ ဆောက်ပြီး `Buffer.from(uint8)` ဖြင့် ထပ်ကူး၊ Telegram ပို့ရန်
// `new Blob([buf])` ဖြင့် နောက်တစ်ကြိမ် ထပ်ကူးခဲ့သည်။ media 752 MB ရှိသော server တွင်
// peak ~3.5 GB ဖြစ်၍ kernel OOM killer က process ကို သတ်ခဲ့သည် (2026-10-14 — ၅ ကြိမ်)။
// ယခု — ZIP ကို `Writable.toWeb(fs.createWriteStream(...))` သို့ တိုက်ရိုက် stream ရေးပြီး
// ဖိုင်တစ်ခုချင်းကို `fs.openAsBlob()` ၏ file-backed Blob အဖြစ် chunk အလိုက် ဖတ်သည် —
// ထို့ကြောင့် RAM အသုံးသည် media အရွယ်အစားနှင့် မတိုးတော့ပါ။
// ဖိုင်သည် `lib/tempArtifacts.js` ၏ `umtk-tmp` ဖိုဒါ (mode 0700 — client စာရွက်စာတမ်းများ ပါနိုင်သဖြင့်)
// ထဲတွင် ခေတ္တ ရှိပြီး caller က အသုံးပြုပြီးချင်း ဖျက်သည် — `server/backups/` ထဲ လုံးဝ မဝင်ပါ (cloud-first မူ မပြောင်း)။
// crash/ကွက်ကျန်ခဲ့လျှင်လည်း temp sweeper က အလိုအလျောက် ရှင်းသည်။
async function buildFullZipFile({ note = '', password = '' } = {}) {
  // 🔐 fail-open warning — ZIP password သည် admin စကားဝှက် (settings[zip_password]) မှ လာသည်။
  // key ပျောက်/ပြောင်းလျှင် getZipPassword() က '' ပြန်သဖြင့် backup သည် **မစာဝှက်** ဖြစ်သွားသည်
  // (DB + upload ဖိုင် အားလုံး ပါသည်)။ ထို case ကို တိတ်တဆိတ် မ ဖြတ်ရ — ops က log တွင် မြင်ရမည်။
  if (!password) {
    console.warn('[backup] ⚠️ ZIP password မရ — ဤ backup ကို စာဝှက် မလုပ်နိုင်ပါ (PII အပြည့် ပါသည်) — settings[zip_password] နှင့် SETTINGS_ENCRYPTION_KEY ကို စစ်ပါ');
  }
  const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
  const filename = `full-backup_${stamp}.zip`;
  const data = {};
  for (const t of TABLES) {
    // 📦 backup သည် ဇယား **အားလုံး** လိုသည် (LIMIT ထည့်လျှင် backup မ ပြည့် · restore တွင် ဒေတာ ပျောက်)
    const rows = await query(`SELECT * FROM ${t} /* arch:full-scan */`);
    data[t] = rows.rows;
  }
  const files = collectUploadFiles();
  const created_at = new Date().toISOString();
  // 🗂️ ဖန်တီးထားသော ZIP သည် `umtk-tmp` ထဲတွင်သာ ခဏ ရှိပြီး upload ပြီးချင်း ဖျက်သည်
  // (ဖိုင် အမည်တွင် pid + ms + random ပါသဖြင့် backup ၂ ခု တစ်ပြိုင်နက် run လျှင်လည်း မတိုက်မိ)
  const tmpPath = newTempPath('.zip', 'full-backup');
  const zipWriter = new ZipWriter(Writable.toWeb(fs.createWriteStream(tmpPath, { mode: 0o600 })), password ? { password } : {});
  try {
    await zipWriter.add('backup.json', new TextReader(JSON.stringify({ app: 're-app', version: 1, created_at, note, data }, null, 1)));
    await zipWriter.add('manifest.json', new TextReader(JSON.stringify({
      app: 're-app', type: 'full', created_at, note, encrypted: !!password,
      tables: TABLES.length, media_files: files.length, media_bytes: files.reduce((n, f) => n + f.size, 0),
    }, null, 1)));
    for (const f of files) {
      try {
        // BlobReader + openAsBlob — ဖိုင်တစ်ခုလုံးကို RAM ထဲ မဖတ်တော့ပါ (chunk အလိုက် ဆွဲသည်)
        await zipWriter.add(f.rel, new BlobReader(await fs.openAsBlob(f.abs)));
      } catch { /* ဖိုင် ပျောက်နေလျှင် ကျော် */ }
    }
    await zipWriter.close();
  } catch (e) {
    try { fs.unlinkSync(tmpPath); } catch {}
    throw e;
  }
  return { path: tmpPath, filename, size: fs.statSync(tmpPath).size, media_files: files.length, encrypted: !!password };
}

// Encrypted/unencrypted ZIP ဖတ်ခြင်း — backup.json + uploads ဖိုင်များ ပြန်ထုတ်
// password မှားလျှင် (သို့) ZIP ပျက်နေလျှင် → throw (caller က ကိုင်တွယ်သည်)
//
// 🔐 L-6 — ZIP password verification (restore ဘက်):
// Backup သည် WinZIP AES-256 (zip.js `password` option) ဖြင့် ကာကွယ်ထားပြီး — entry.getData()
// ခေါ်တိုင်း AES HMAC auth tag ကို အတည်ပြုသည်။ စကားဝှက် မှားလျှင် decrypt/auth fail → throw
// → ဤ function က null backup ပြန်ပြီး caller က 400 (စကားဝှက် မှားနေပါသည်) ပြန်သည် —
// ဆိုလိုသည်မှာ မှားယွင်းသော စကားဝှက်ဖြင့် restore လုပ်၍ မရ (tamper လုပ်ထားသော ZIP လည်း
// auth tag ကြောင့် မဖွင့်နိုင်)။ unencrypted (အဟောင်း) ZIP များ ဆက်လည်ပတ်ရန် '' ဖြင့် ပြန်စမ်းသည်။
// ⚠️ (2026-10-14) ယခင် `extractFullZip(buf)` သည် archive တစ်ခုလုံးကို RAM ထဲ ဖတ်ပြီး uploads ဖိုင်အားလုံးကို
// `out.files` တွင် Buffer အဖြစ် စုခဲ့သည် (752 MB uploads → 752 MB RAM → OOM)။ ယခု **အဆင့် ၂ ဆင့်** ဖြင့်
// ဖိုင်လမ်းကြောင်းမှ ဖတ်ပြီး entry တစ်ခုချင်းသာ RAM ထဲ ရှိသည် — archive အရွယ်အစားနှင့် မတိုးတော့ပါ။
// အစီအစဉ် မူ မပြောင်း — ① backup.json ဖတ်၍ password စစ် → ② DB restore → ③ uploads ဖိုင်များ disk ပေါ် ရေး။
//
// အဆင့် ၁ — `backup.json` ကိုသာ ဖတ်သည် (ကျန် entry များ၏ data ကို မဖတ်) · password မှားလျှင် throw
// (zip.js AES HMAC auth tag — L-6 verification မူ အတိုင်း) · ဖိုင်မရှိ/မဖွင့်နိုင်လျှင်လည်း throw
async function extractFullZipBackup(filePath, password = '') {
  const zipReader = new ZipReader(new BlobReader(await fs.openAsBlob(filePath)), password ? { password } : {});
  try {
    const entries = await zipReader.getEntries();
    const entry = entries.find((e) => !e.directory && e.filename === 'backup.json');
    if (!entry) return { backup: null, password };
    const data = await entry.getData(new Uint8ArrayWriter());
    return { backup: Buffer.from(data).toString('utf8'), password };
  } finally {
    try { await zipReader.close(); } catch {}
  }
}

// အဆင့် ၃ — `uploads/` entry တစ်ခုချင်းကို disk ပေါ် တိုက်ရိုက် ရေးသည် (အားလုံးကို RAM ထဲ မစု)။
// `onFile(name, buf)` က ရေးပြီးလျှင် true ပြန်ရမည် — ရေးခဲ့သည့် ဖိုင် အရေအတွက် ပြန်သည်။
async function extractFullZipUploads(filePath, password = '', onFile) {
  const zipReader = new ZipReader(new BlobReader(await fs.openAsBlob(filePath)), password ? { password } : {});
  let written = 0;
  try {
    const entries = await zipReader.getEntries();
    for (const entry of entries) {
      if (entry.directory || !entry.filename.startsWith('uploads/')) continue;
      const data = await entry.getData(new Uint8ArrayWriter());
      try { if (onFile(entry.filename, Buffer.from(data))) written++; } catch { /* entry တစ်ခု မအောင်လျှင် ကျော် */ }
    }
    return written;
  } finally {
    try { await zipReader.close(); } catch {}
  }
}

// Cloud-first manual backup — App တစ်ခုလုံး (ဒေတာ + ပုံ/ဗီဒီယို/ဖိုင်အစစ်အကုန်)
// admin စကားဝှက်ဖြင့် AES-ကာကွယ်ထားသော ZIP အဖြစ် server တွင် လုံးဝ မသိမ်းဘဲ PC သို့ တိုက်ရိုက် download —
// 1) ZIP တည်ဆောက် → 2) ဖွင့်ထားသော cloud (Telegram/MEGA) သို့ ဦးစားပေး ပို့ → 3) browser သို့ attachment ပြန်ပို့
// ⚠️ ZIP ကို RAM ထဲ မကိုင်တော့ပါ — temp ဖိုင်မှ browser သို့ stream ဖြင့် ပို့သည် (OOM ကာကွယ်ချက်)
router.post('/create-download', async (req, res) => {
  let built = null;
  try {
    const note = req.body?.note || '';
    const password = await getZipPassword(); // admin ၏ စကားဝှက် (settings မှ)
    built = await buildFullZipFile({ note, password });
    // Cloud (Telegram / MEGA) — ပထမဦးစားပေး (ပြီးသည်အထိ စောင့်ပြီး ရလဒ်ကို cloud_status တွင် မှတ်သည်)
    await pushCloudFile(built.path, built.filename, built.size);
    await logActivity(req.user, 'create_backup', 'backup', null, { filename: built.filename, cloud: true, server_storage: false, full: true, media_files: built.media_files, encrypted: built.encrypted });
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${built.filename}"`);
    res.setHeader('Content-Length', built.size);
    // temp ဖိုင်မှ browser သို့ stream — header ပို့ပြီးနောက် error ဖြစ်လျှင် JSON ပြန်၍ မရတော့သဖြင့် ချိတ်ဆက်မှုကို ရပ်သည်
    await new Promise((resolve, reject) => {
      const rs = fs.createReadStream(built.path);
      rs.on('error', reject);
      res.on('close', () => { rs.destroy(); resolve(); });
      rs.on('end', resolve);
      rs.pipe(res);
    });
  } catch (e) {
    if (!res.headersSent) res.status(400).json({ error: `Backup ဖန်တီးမှု မအောင်ပါ: ${e.message}` });
  } finally {
    if (built?.path) { try { fs.unlinkSync(built.path); } catch {} }
  }
});

// Backup ZIP password အခြေအနေ — သတ်မှတ်ပြီးပြီလား (တန်ဖိုး မပြ · set ရ/မရ သာ)
router.get('/zip-password-status', async (req, res) => {
  res.json({ set: !!(await getZipPassword()) });
});

// Backup ZIP password သတ်မှတ်ခြင်း — admin ၏ စကားဝှက် မှန်ကြောင်း စစ်ပြီးမှသာ သိမ်းသည်
// (admin စကားဝှက် = ZIP password ဖြစ်ကြောင်း အာမခံ — မှားရိုက်ထည့်၍ မရ)
router.post('/zip-password', async (req, res) => {
  try {
    const { password } = req.body || {};
    if (!password || password.length < 8) {
      return res.status(400).json({ error: 'စကားဝှက် အနည်းဆုံး 8 လုံး ရှိရမည်' });
    }
    const admin = await q1(`SELECT * FROM users WHERE role IN ('admin','superadmin') ORDER BY id ASC LIMIT 1`);
    if (!admin) return res.status(400).json({ error: 'admin အကောင့် မတွေ့ပါ' });
    const ok = await bcrypt.compare(password, admin.password_hash);
    if (!ok) return res.status(400).json({ error: 'admin စကားဝှက် မမှန်ပါ — ZIP password သည် admin ၏ စကားဝှက် ဖြစ်ရမည်' });
    await setZipPassword(password);
    await logActivity(req.user, 'update_settings', 'settings', null, { keys: ['zip_password'] });
    res.json({ ok: true, message: '✅ Backup ZIP password = admin စကားဝှက် — သတ်မှတ်ပြီးပါပြီ' });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// Telegram bot အချက်အလက် — သိမ်းထားသော token မှ bot username (@...) ကို getMe ဖြင့် ပြန်
// (bot ကို channel ထဲ မှန်မှန် ထည့်နိုင်ရန် — token မှားလျှင်လည်း ဒီမှာ သိမည်)
// ⚠️ သိမ်းထားသော token ဖြင့်သာ စစ်သည် — ဖောင်ထဲ ရိုက်ထည့်ထားသော မသိမ်းရသေးသော token မဟုတ်
router.get('/telegram-bot-info', async (req, res) => {
  try {
    const cfg = await cloudConfig();
    if (!cfg.tg_token) return res.json({ ok: false, error: 'token-not-saved', message: 'Bot token မသိမ်းရသေးပါ — ဆက်တင် သိမ်းပြီးမှ bot နာမည် ပြနိုင်မည်' });
    const r = await fetch(`https://api.telegram.org/bot${cfg.tg_token}/getMe`, { signal: AbortSignal.timeout(15000) });
    const data = await r.json();
    if (!data.ok) return res.json({ ok: false, error: 'invalid-token', message: data.description || 'Token မမှန်ပါ' });
    res.json({
      ok: true,
      // ⚠️ `@` ကို ဤနေရာတွင် မထည့်ရ — client (BackupPage.jsx) က `🤖 @{username}` ဖြင့် ပြသသဖြင့်
      //    နှစ်ဖက်လုံး ထည့်လျှင် `@@umtkbackupbot` ကဲ့သို့ ထပ်နေသည် (username သည် raw ဖြစ်ရမည်)
      username: data.result.username ? String(data.result.username).replace(/^@+/, '') : '',
      name: data.result.first_name || '',
      bot_id: data.result.id,
    });
  } catch (e) {
    res.status(400).json({ error: `Bot အချက်အလက် ရယူ၍ မရပါ: ${e.message}` });
  }
});

// Cloud Backup ဆက်တင် စမ်းသပ်ချက် — Telegram: test message ပို့ · MEGA: ချိတ်ဆက်မှု စစ်
// (သိမ်းထားပြီးသား ဆက်တင်များဖြင့် — ဖောင်ထဲက မသိမ်းရသေးသော တန်ဖိုးနှင့် စမ်းရန် body.tg_token စသည် ထည့်နိုင်)
router.post('/test-cloud', async (req, res) => {
  const b = req.body || {};
  const cfg = await cloudConfig();
  const merged = { ...cfg, ...Object.fromEntries(Object.entries(b).filter(([, v]) => v !== undefined && v !== null && v !== '')) };
  // 🔐 မျက်နှာဖုံး (••••••••abcd) ကို client က ပြန်ပို့မိလျှင် — သိမ်းထားသည့် token ကို သုံးမည် (mask ဖြင့် Telegram API မခေါ်ရ)
  if (String(merged.tg_token || '').includes('•')) merged.tg_token = cfg.tg_token;
  try {
    if (b.service === 'telegram') {
      if (!merged.tg_token || !merged.tg_chat_id) return res.status(400).json({ error: 'Telegram token + Chat ID နှစ်ခုလုံး ဖြည့်ပါ' });
      await sendTelegramMessage(merged.tg_token, merged.tg_chat_id, '✅ Cloud Backup စနစ် — Telegram ချိတ်ဆက်မှု အောင်မြင်ပါပြီ');
      res.json({ ok: true, message: '✅ Telegram စမ်းသပ်မှု အောင်မြင်ပါပြီ — Channel/chat ထဲ ဝင်ကြည့်ပါ' });
    } else if (b.service === 'mega') {
      if (!merged.mega_email || !merged.mega_password) return res.status(400).json({ error: 'MEGA email + password နှစ်ခုလုံး ဖြည့်ပါ' });
      await testMega(merged);
      res.json({ ok: true, message: '✅ MEGA ချိတ်ဆက်မှု အောင်မြင်ပါပြီ' });
    } else {
      return res.status(400).json({ error: 'service = telegram သို့မဟုတ် mega ဖြစ်ရမည်' });
    }
  } catch (e) {
    res.status(400).json({ error: `စမ်းသပ်မှု မအောင်ပါ: ${e.message}` });
  }
});

// ---------------- CLOUD AUTO BACKUP (cloud ကိုပဲ — local မသိမ်း) ----------------
// ဖွင့်ထားသော cloud service (Telegram/MEGA) များသို့ backup ကို နာရီအလိုက် အလိုအလျောက်
// ပို့သည် — local ဖိုင် / backups ဇယား row လုံးဝ မသိမ်း (disk မကုန်)
let cloudTimer = null;
let cloudFirstRunTimer = null;

export async function createCloudBackup({ note = '☁️ Cloud Auto Backup' } = {}) {
  // Auto backup လည်း manual ကဲ့သို့ပင် — admin စကားဝှက်ဖြင့် ကာကွယ်ထားသော full ZIP (cloud ကိုသာ — local မသိမ်း)
  const password = await getZipPassword();
  const built = await buildFullZipFile({ note, password });
  try {
    await pushCloudFile(built.path, built.filename, built.size);
  } finally {
    // upload ပြီး/မအောင် ဖြစ်ပါစေ temp ဖိုင် ချက်ချင်း ဖျက်သည် (disk မကုန်စေရ)
    try { fs.unlinkSync(built.path); } catch {}
  }
  return { filename: built.filename, size: built.size, media_files: built.media_files, encrypted: built.encrypted };
}

// စမ်းသပ်ရန် — schedule စောင့်စရာမလိုဘဲ cloud backup ချက်ချင်း ပို့
router.post('/create-cloud', async (req, res) => {
  try {
    const r = await createCloudBackup({ note: req.body?.note || '☁️ Cloud Auto Backup' });
    res.status(201).json({ ok: true, message: `☁️ Cloud backup "${r.filename}" ပို့ပြီးပါပြီ`, filename: r.filename });
  } catch (e) {
    res.status(400).json({ error: `Cloud backup မအောင်ပါ: ${e.message}` });
  }
});

async function cloudAutoConfig() {
  const cfg = { enabled: '0', hours: '24' };
  try {
    const v = await getSettings(['cloud_auto_enabled', 'cloud_auto_hours']);
    if (v.cloud_auto_enabled !== undefined) cfg.enabled = v.cloud_auto_enabled;
    if (v.cloud_auto_hours !== undefined) cfg.hours = v.cloud_auto_hours;
  } catch { /* settings table missing / startup race — defaults */ }
  return cfg;
}

/**
 * @param {object} [opts]
 * @param {boolean} [opts.firstRun] boot ပြီး ၅ မိနစ်အကြာ ပထမဆုံး run
 * @param {((fn: Function) => Function)|null} [opts.wrap] — run တိုင်းကို ပတ်ပေးသည်
 *        (index.js က scheduler leader-lock ဖြင့် ပတ်ရန် ပေးသည် — instance ၂ ခု ဖွင့်လျှင်
 *         backup ZIP (၇၆၃ MB အထိ) နှစ်ခု တပြိုင်နက် ဆောက်ခြင်းကို ကာသည်)
 */
export async function rescheduleCloudAutoBackup({ firstRun = true, wrap = null } = {}) {
  if (cloudTimer) { clearInterval(cloudTimer); cloudTimer = null; }
  if (cloudFirstRunTimer) { clearTimeout(cloudFirstRunTimer); cloudFirstRunTimer = null; }
  const cfg = await cloudAutoConfig();
  if (cfg.enabled !== '1') {
    console.log('[cloud-backup] auto disabled — no schedule');
    return;
  }
  const hours = Math.max(1, Math.min(720, parseInt(cfg.hours, 10) || 24));
  const run = async () => {
    try {
      const c = await cloudConfig();
      if (!hasCloudDestination(c)) {
        console.log('[cloud-backup] auto skip — no cloud destination configured');
        return;
      }
      const r = await createCloudBackup();
      console.log(`[cloud-backup] auto pushed ${r.filename} (${r.size} bytes)`);
    } catch (e) {
      console.error('[cloud-backup] auto push failed:', e.message);
    }
  };
  const gatedRun = wrap ? wrap(run) : run;
  cloudTimer = setInterval(gatedRun, hours * 60 * 60 * 1000);
  cloudTimer.unref?.();
  // ပထမဆုံးအကြိမ် — server စတင်ပြီး ၅ မိနစ်အကြာတွင် (restart တိုင်း ချက်ချင်း မလုပ်ဘဲ)
  if (firstRun) {
    cloudFirstRunTimer = setTimeout(gatedRun, 5 * 60 * 1000);
    cloudFirstRunTimer.unref?.();
  }
  console.log(`[cloud-backup] auto scheduled — every ${hours}h (cloud only, no local)`);
}

// backward-compat — index.js မှ ခေါ်သည်
export function startCloudAutoBackup({ wrap = null } = {}) {
  rescheduleCloudAutoBackup({ wrap });
}

// ---------------- LIST ----------------
router.get('/', async (req, res) => {
  const rows = await query(
    `SELECT b.*, u.full_name AS creator_name FROM backups b LEFT JOIN users u ON u.id=b.created_by ORDER BY b.created_at DESC LIMIT 200`);
  res.json({ items: rows.rows });
});

// ---------------- DOWNLOAD ----------------
router.get('/:id/download', async (req, res) => {
  const row = await q1('SELECT * FROM backups WHERE id = $1', [parseInt(req.params.id, 10)]);
  if (!row) return res.status(404).json({ error: 'Backup not found' });
  const filePath = path.join(BACKUP_DIR, row.filename);
  if (!fs.existsSync(filePath)) return res.status(404).json({ error: 'Backup file missing' });
  res.download(filePath);
});

// ---------------- DELETE ----------------
router.delete('/:id', async (req, res) => {
  const row = await q1('SELECT * FROM backups WHERE id = $1', [parseInt(req.params.id, 10)]);
  if (!row) return res.status(404).json({ error: 'Backup not found' });
  try { fs.unlinkSync(path.join(BACKUP_DIR, row.filename)); } catch {}
  await q1('DELETE FROM backups WHERE id = $1', [row.id]);
  res.json({ ok: true });
});

// ---------------- RESTORE ----------------
// Full backup (ZIP — ဒေတာ + ပုံ/ဖိုင်) အတွက် ပိုကြီးသော ကန့်သတ်ချက် (1GB)
// 🚨 (2026-10-14) memoryStorage → **diskStorage** — 1 GB အထိရှိသော ZIP ကို RAM ထဲ လုံးဝ တင်တော့သည်
// မဟုတ်ပါ (ယခင် ကုဒ်သည် `req.file.buffer` အဖြစ် တစ်ခုလုံး RAM ထဲ ရောက်သဖြင့် backup restore တစ်ကြိမ်
// လုပ်လျှင်ပင် OOM ဖြစ်နိုင်ခဲ့သည်)။ ဖိုင်သည် `umtk-tmp` ထဲ ရောက်ပြီး route ပြီးချင်း ဖျက်သည်။
// `verifyUploadContent` ကို diskStorage အတွက် ပြင်ထားပြီးသား (buffer မရှိလျှင် readHead(path) သုံးသည်)။
const RESTORE_MAX_BYTES = 1024 * 1024 * 1024; // 1 GB (full backup ZIP)
const upload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => cb(null, ensureTempRoot()),
    filename: (req, file, cb) => cb(null, `restore-${process.pid}-${Date.now()}-${crypto.randomBytes(6).toString('hex')}.up`),
  }),
  limits: { fileSize: RESTORE_MAX_BYTES },
});

/**
 * 🗂️ temp upload ကို response ပိတ်ချိန်တွင် သေချာ ရှင်းသည်။
 *
 * ဘာကြောင့် လိုအပ်လဲ — diskStorage သည် multer ဖတ်နေစဉ်အတွင်းမှာပင် ဖိုင်ကို disk ပေါ် တကယ် ရေးသည်။
 * route handler ကို **မရောက်ဘဲ** (abort / `verifyUploadContent` က ငြင်း / multer limit) သို့မဟုတ်
 * handler က try မဝင်မီ throw လုပ်လျှင် ၎င်း၏ `finally { safeUnlink() }` မ run နိုင်သဖြင့် ဖိုင် ကျန်နိုင်သည်
 * (ယခင် `memoryStorage` ခေတ်တွင် buffer သာ ဖြစ်၍ disk ပေါ် ဘာမှ မကျန်ခဲ့ပါ)။
 * `safeUnlink()` သည် idempotent (မရှိလျှင် မပေါက်) ဖြစ်သဖြင့် ထပ်ဖျက်လျှင်လည်း အန္တရာယ် မရှိပါ။
 */
function sweepUploadTempOnClose(req, res, next) {
  res.once('close', () => {
    if (req.__uploadCleaned) return; // route က ကိုယ်တိုင် ရှင်းပြီးသား
    const files = [req.file, ...(Array.isArray(req.files) ? req.files : [])].filter(Boolean);
    for (const f of files) if (f.path) safeUnlink(f.path);
  });
  next();
}

// 🔐 M-1 — restore သည် `DELETE FROM users` ဖြင့် FK CASCADE အားဖြင့် user_sessions/device_tokens
// အားလုံးပါ ဖျက်ပစ်သည် (ဤဇယားများသည် backup TABLES ထဲတွင် မပါ — ရည်ရွယ်ချက်ရှိသည်:
// ဟောင်းနေသော backup မှ session များ ပြန်ရှင်လာခြင်း မဖြစ်စေရန်)။
// Restore က login အားလုံးကို မဖြုတ်ချသင့်သောကြောင့် — wipe မတိုင်မီ လက်ရှိ sessions/device tokens
// များကို သိမ်း၍ re-insert ပြီးနောက် ပြန်ထည့်သည် (ထို session ၏ user သည် restore ပြီးနောက်
// ရှိနေမှသာ — backup ထဲ မပါသော user ၏ session ကို ကျော်သည်)
const SESSION_COLS = ['user_id', 'token_jti', 'user_agent', 'ip', 'last_seen'];
const DEVICE_COLS = ['user_id', 'token_hash', 'user_agent', 'ip', 'created_at', 'expires_at'];

// restore core — upload (ဖိုင်ရွေး) နှင့် by-id (စာရင်းထဲက ဖိုင်တိုက်ရိုက်) နှစ်မျိုးလုံး သုံးသည်
async function performRestore(backup) {
  if (!backup?.data || backup.app !== 're-app') {
    const err = new Error('Not a valid backup from this system');
    err.status = 400;
    throw err;
  }
  const client = await pool.connect();
  try {
    // 🔐 M-1 — wipe မတိုင်မီ လက်ရှိ sessions + remember-device tokens ကို သိမ်းထားသည်
    const keptSessions = (await client.query(
      `SELECT ${SESSION_COLS.join(', ')} FROM user_sessions /* arch:full-scan */`
    )).rows;
    const keptDevices = (await client.query(
      `SELECT ${DEVICE_COLS.join(', ')} FROM device_tokens /* arch:full-scan */`
    )).rows;
    // JSONB/json ကော်လံများ — plain-string တန်ဖိုးများကို JSON အနေနှင့် ပြန်ထည့်ရန်
    // (property_history.old_value/new_value ကဲ့သို့ စာသားတန်ဖိုးများ — "invalid input syntax for type json" မဖြစ်စေရန်)
    const jsonCols = {};
    try {
      const jc = await client.query(
        `SELECT table_name, column_name FROM information_schema.columns WHERE table_schema='public' AND data_type IN ('json','jsonb')`
      );
      for (const r of jc.rows) (jsonCols[r.table_name] = jsonCols[r.table_name] || []).push(r.column_name);
    } catch { /* information_schema ရနိုင်မှသာ — မရပါက JSONB ကော်လံ မပါ (မဖြစ်နိုင်သော်လည်း) */ }
    const toDbValue = (t, c, v) => {
      // JSONB/json ကော်လံမှ ပြန်ရလာသော JS string သည် မူလက JSON string ဖြစ်သည်
      // (JSONB က string တန်ဖိုးများကို unquote လုပ်ပြန်သည်) — ပြန်ထည့်ရန် re-stringify
      if (v === null || v === undefined) return v;
      if (jsonCols[t]?.includes(c) && typeof v === 'string') return JSON.stringify(v);
      return v;
    };
    await client.query('BEGIN');
    // wipe in dependency order — TRUNCATE ... CASCADE မသုံးပါ (CASCADE သည် TABLES ထဲမပါသော FK-table
    // များကိုပါ ဖျက်ပစ်နိုင်သည် — restore ပြီးနောက် ရည်ရွယ်ထားသော ဒေတာများ ပျောက်မသွားစေရန်
    // DELETE FROM (children → parents) အသုံးပြုသည် — backups ကို TABLES ၏ နောက်ဆုံးတွင် ထားသောကြောင့်
    // wipe စဉ် users မဖျက်မီ အရင်ဖျက်ခံရသည် — sequence များကို အောက်တွင် ပြန်ညှိသည်)
    for (const t of [...TABLES].reverse()) {
      await client.query(`DELETE FROM ${t}`);
    }
    for (const t of TABLES) {
      const rows = backup.data[t] || [];
      for (const row of rows) {
        const cols = Object.keys(row);
        if (!cols.length) continue;
        const vals = cols.map((c) => toDbValue(t, c, row[c]));
        const placeholders = vals.map((_, i) => `$${i + 1}`).join(', ');
        await client.query(
          `INSERT INTO ${t} (${cols.map((c) => `"${c}"`).join(', ')}) VALUES (${placeholders})`,
          vals
        );
      }
    }
    // sequence များ ပြန်ညှိ — restore ပြီးနောက် အသစ်ထည့်တိုင်း duplicate key (id) မဖြစ်စေရန်
    // ⚠️ ၂ ဆင့် ကာကွယ်ထားသည်:
    //   1) id ကော်လံရှိမှသာ စစ်သည် — settings (key PRIMARY KEY) ကဲ့သို့ id မရှိသော ဇယားမှာ
    //      pg_get_serial_sequence က error ဖြစ်၍ PostgreSQL က transaction တစ်ခုလုံး abort လုပ်သည်
    //      (JS try/catch က transaction ကို ပြန်မကောင်းစေဘဲ COMMIT → ROLLBACK silent-fail ဖြစ်ခဲ့သည်)
    //   2) SAVEPOINT ဖြင့် တစ်ခုချင်း ခွဲထား — မမျှော်လင့်သော error ဖြစ်ပါက ထို table ကိုသာ ကျော်သည်
    for (const t of TABLES) {
      try {
        const hasId = await client.query(
          `SELECT COUNT(*)::int AS n FROM information_schema.columns WHERE table_schema='public' AND table_name=$1 AND column_name='id'`,
          [t]
        );
        if (!hasId.rows[0]?.n) continue; // id column မရှိသော ဇယား — ကျော်သည်
        const s = await client.query(`SELECT pg_get_serial_sequence($1, 'id') AS seq LIMIT 1`, [t]);
        const seq = s.rows[0]?.seq;
        if (!seq) continue;
        await client.query('SAVEPOINT seq_reset');
        try {
          await client.query(
            `SELECT setval($1, COALESCE((SELECT MAX(id) FROM ${t}), 1), (SELECT MAX(id) FROM ${t}) IS NOT NULL) LIMIT 1`,
            [seq]
          );
          await client.query('RELEASE SAVEPOINT seq_reset');
        } catch {
          await client.query('ROLLBACK TO SAVEPOINT seq_reset').catch(() => {});
        }
      } catch { /* မမျှော်လင့်သော error — ထို ဇယားကိုသာ ကျော်သည် */ }
    }
    // 🔐 M-1 — wipe မတိုင်မီ သိမ်းထားသော လက်ရှိ sessions + remember-device tokens ပြန်ထည့်
    // (user သည် restore ပြီးနောက် ရှိနေမှသာ — backup ထဲ မပါသော user ၏ row ကို ကျော်)
    const restoredUserIds = new Set((await client.query('SELECT id FROM users /* arch:full-scan */')).rows.map((r) => r.id));
    for (const s of keptSessions) {
      if (!restoredUserIds.has(s.user_id)) continue;
      await client.query(
        `INSERT INTO user_sessions (${SESSION_COLS.join(', ')})
         VALUES ($1,$2,$3,$4,$5) ON CONFLICT (token_jti) DO NOTHING`,
        [s.user_id, s.token_jti, s.user_agent || '', s.ip || '', s.last_seen]
      );
    }
    for (const d of keptDevices) {
      if (!restoredUserIds.has(d.user_id)) continue;
      await client.query(
        `INSERT INTO device_tokens (${DEVICE_COLS.join(', ')})
         VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (token_hash) DO NOTHING`,
        [d.user_id, d.token_hash, d.user_agent || '', d.ip || '', d.created_at, d.expires_at]
      );
    }
    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK');
    const err = new Error(`Restore failed: ${e.message}`);
    err.status = 400;
    throw err;
  }
}

// Restore #1 — ဖိုင်ရွေးတင်ခြင်း (JSON backup သို့မဟုတ် full ZIP backup — ဒေတာ + ပုံ/ဖိုင်ပြန်ထည့်)
router.post('/restore', sweepUploadTempOnClose, upload.single('file'), verifyUploadContent, async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Backup file is required' });
  // diskStorage — ဖိုင်က disk ပေါ် · magic-byte ကို ထိပ်ပိုင်း ၄ byte သာ ဖတ်သည် (RAM ထဲ မတင်)
  const upPath = req.file.path;
  let isZip = false;
  let backup;
  let restoredFiles = 0;
  try {
    // ⚠️ readHeadBytes သည် try **အတွင်း** ရှိရမည် — အပြင်တွင် throw လုပ်လျှင် အောက်က
    // finally မ run ဘဲ temp ဖိုင် ကျန်ခဲ့မည် (ထိုအခြေအနေကို `sweepUploadTempOnClose` က ဖုံးသည်)
    const head = readHeadBytes(upPath, 4);
    isZip = head.length >= 4
      && head[0] === 0x50 && head[1] === 0x4b
      && head[2] === 0x03 && head[3] === 0x04;
    if (isZip) {
      // Full backup (ZIP — admin စကားဝှက်ဖြင့် ကာကွယ်ထားနိုင်) — backup.json ဖတ်၍ DB restore ပြီး
      // 🔐 L-6 — password verify ပုံ — extractFullZipBackup() က zip.js AES HMAC auth tag ဖြင့် စကားဝှက်
      // အတည်ပြုသည် (မှားလျှင် throw → အောက်တွင် 400 ပြန်) · အစီအစဉ် — '' (unencrypted/အဟောင်း) ဖြင့်
      // အရင်စမ်း → မရလျှင် settings မှ admin စကားဝှက် (getZipPassword) ဖြင့် ပြန်စမ်း → မရလျှင် 400
      // uploads/ ဖိုင်များ ပြန်ထည့် · password မရှိသော (အဟောင်း) ZIP များလည်း ဖွင့်နိုင်
      let ext = null;
      try { ext = await extractFullZipBackup(upPath, ''); } catch { ext = null; }
      if (!ext?.backup) {
        // encrypted ZIP — admin စကားဝှက်ဖြင့် ပြန်စမ်း
        const pw = await getZipPassword();
        try { ext = await extractFullZipBackup(upPath, pw); } catch { ext = null; }
      }
      if (!ext?.backup) {
        return res.status(400).json({ error: 'ZIP ဖွင့်၍မရပါ — backup.json မတွေ့ပါ (သို့) စကားဝှက် မှားနေပါသည် (admin စကားဝှက်ဖြင့် ကာကွယ်ထားသော ZIP ဖြစ်ရမည်)' });
      }
      backup = JSON.parse(ext.backup);
      await performRestore(backup);
      // uploads ဖိုင်များကို တစ်ခုချင်း disk ပေါ် ရေးသည် (archive တစ်ခုလုံး RAM ထဲ မစု)
      restoredFiles = await extractFullZipUploads(upPath, ext.password, (name, buf) => {
        const rel = name.slice('uploads/'.length);
        if (!rel || rel.includes('..') || path.isAbsolute(rel)) return false; // path traversal ကာကွယ်
        const dest = path.join(UPLOAD_DIR, rel);
        if (!dest.startsWith(UPLOAD_DIR + path.sep)) return false;
        try {
          fs.mkdirSync(path.dirname(dest), { recursive: true });
          fs.writeFileSync(dest, buf);
          return true;
        } catch { return false; /* ဖိုင် တစ်ခုမအောင်လျှင် ကျော် (best-effort) */ }
      });
    } else {
      backup = JSON.parse(fs.readFileSync(upPath, 'utf8'));
      await performRestore(backup);
    }
  } catch (e) {
    if (e.message?.includes('Unexpected token') || e instanceof SyntaxError) {
      return res.status(400).json({ error: 'Invalid backup file (must be JSON/ZIP exported from this system)' });
    }
    return res.status(e.status || 400).json({ error: e.message });
  } finally {
    // 🗂️ temp upload — အောင်သည်/ကျသည်ပါစေ ဖျက်သည် (client စာရွက်များ ကျန်မနေရ)
    safeUnlink(upPath);
    req.__uploadCleaned = true; // `sweepUploadTempOnClose` က ထပ်မဖျက်ရ
  }
  await logActivity(req.user, 'restore_backup', 'backup', null, { file: req.file.originalname, full: isZip, media_files: restoredFiles });
  res.json({ ok: true, message: isZip
    ? `✅ Full backup ပြန်သွင်းပြီးပါပြီ — ဒေတာများ + ဖိုင် ${restoredFiles} ခု (ပုံ/ဗီဒီယို/စာရွက်)`
    : 'Backup restored successfully' });
});

// Restore #2 — စာရင်းထဲက backup ကို ဖိုင်ရွေးစရာမလိုဘဲ တိုက်ရိုက် ပြန်သွင်းခြင်း
// 🔐 L-6 — ဤ path သည် local `backups/` ထဲက JSON file (server ကိုယ်တိုင် ဖန်တီးထားသော) ကိုသာ
// ဖတ်သည် — ZIP/password မပါ (ZIP များကို `POST /restore` (upload) မှသာ လက်ခံသည်)။
// server-local ဖိုင် ဖြစ်သောကြောင့် အခြားသူ စကားဝှက်ထည့်ပြင်၍ မရ — password verify မလို။
router.post('/:id/restore', async (req, res) => {
  const row = await q1('SELECT * FROM backups WHERE id = $1', [parseInt(req.params.id, 10)]);
  if (!row) return res.status(404).json({ error: 'Backup not found' });
  const filePath = path.join(BACKUP_DIR, row.filename);
  if (!fs.existsSync(filePath)) return res.status(404).json({ error: 'Backup file missing' });
  let backup;
  try {
    backup = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return res.status(400).json({ error: 'Invalid backup file (must be JSON exported from this system)' });
  }
  try {
    await performRestore(backup);
  } catch (e) {
    return res.status(e.status || 400).json({ error: e.message });
  }
  await logActivity(req.user, 'restore_backup', 'backup', row.id, { file: row.filename });
  res.json({ ok: true, message: `Backup "${row.filename}" ပြန်လည်သွင်းပြီးပါပြီ` });
});

export default router;
