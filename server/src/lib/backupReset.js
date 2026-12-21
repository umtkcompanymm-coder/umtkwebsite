import fs from 'fs';

import path from 'path';

import { fileURLToPath } from 'url';

import { pool } from '../db.js';

import { getSetting } from '../lib/settings.js';

import { logActivity } from '../lib/audit.js';

import { UPLOAD_DIR } from './paths.js';



const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Resolve a backup filename only when it stays inside the configured backup
// root. Reject absolute paths, traversal, symlinked components, and realpath
// escapes; a missing root or unreadable component fails closed.
export function resolveSafeBackupPath(backupRoot, filename) {

  if (typeof backupRoot !== 'string' || !backupRoot.trim() || typeof filename !== 'string' || !filename.trim() || filename.includes('\0')) {

    return null;

  }

  if (path.isAbsolute(filename) || path.win32.isAbsolute(filename) || path.posix.isAbsolute(filename)) return null;

  const segments = filename.split(/[\\/]+/).filter(Boolean);

  if (!segments.length || segments.some((seg) => seg === '.' || seg === '..')) return null;

  let root;

  let candidate;

  try {

    root = path.resolve(backupRoot);

    candidate = path.resolve(root, filename);

  } catch {

    return null;

  }

  const rel = path.relative(root, candidate);

  if (!rel || rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) return null;

  let rootStat;

  try { rootStat = fs.lstatSync(root); } catch { return null; }

  if (!rootStat.isDirectory() || rootStat.isSymbolicLink()) return null;

  let current = root;

  for (const part of rel.split(path.sep).filter(Boolean)) {

    current = path.join(current, part);

    let stat;

    try { stat = fs.lstatSync(current); }

    catch (e) { if (e?.code === 'ENOENT') break; return null; }

    if (stat.isSymbolicLink()) return null;

    if (current === candidate && !stat.isFile()) return null;

  }

  try {

    const rootReal = fs.realpathSync(root);

    const candidateStat = fs.lstatSync(candidate);

    if (candidateStat.isSymbolicLink() || !candidateStat.isFile()) return null;

    const realRel = path.relative(rootReal, fs.realpathSync(candidate));

    if (!realRel || realRel === '..' || realRel.startsWith(`..${path.sep}`) || path.isAbsolute(realRel)) return null;

  } catch (e) {

    if (e?.code !== 'ENOENT') return null;

  }

  return candidate;

}

export const RESET_SCOPES = {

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




export async function resetDataHandler(req, res, { backupDir } = {}) {

  const BACKUP_DIR = path.resolve(backupDir || path.join(__dirname, '..', '..', 'backups'));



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

      b.rows.forEach((r) => { if (r.filename) backupFiles.push(r.filename); });

      await client.query('TRUNCATE activity_logs, backups RESTART IDENTITY CASCADE');

    }



    await client.query('COMMIT');

  } catch (e) {

    try { await client.query('ROLLBACK'); } catch (rbErr) { console.error('[reset] rollback failed:', rbErr?.message || rbErr); }

    return res.status(400).json({ error: `သုညပြန်ချရန် မအောင်မြင်ပါ: ${e.message}` });

  } finally {

    client.release();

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

    try { const safePath = resolveSafeBackupPath(BACKUP_DIR, p); if (safePath && fs.existsSync(safePath)) fs.unlinkSync(safePath); } catch {}

  }



  await logActivity(req.user, 'reset_data', 'system', null, { scopes: valid });

  res.json({ ok: true, message: 'ရွေးထားသော အကြောင်းအရာများ သုညပြန်ချပြီးပါပြီ' });

}
