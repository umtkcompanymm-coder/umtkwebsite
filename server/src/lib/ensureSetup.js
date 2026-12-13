// Shared DB ensure/setup logic — applies schema.sql + seeds admin/defaults.
// Used by: npm run setup (setup.js) — full one-time setup incl. creating the DB
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import bcrypt from 'bcryptjs';
import { pool } from '../db.js';
// 🔐 M-5 — seed စဉ် zip_password ကို စာဝှက်သိမ်းရန် (SETTINGS_ENCRYPTION_KEY မချိတ်ရသေးလျှင် plaintext passthrough)
import { encryptSecret } from './secretCrypto.js';
import { runMigrations } from '../migrations/runner.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * DB ချိတ်ဆက်နိုင်ခြင်း မရှိသေးချိန် (DB provisioning/DNS နှောင့်နှေးခြင်း) အတွက်
 * အချိန်ပေးစောင့်ပြီး ပြန်စမ်းသည်။ DB ရောက်ရှိနိုင်သည်နှင့် ချက်ချင်း ဆက်လုပ်သည်။
 * @param {number} [attempts] — စုစုပေါင်း စမ်းကြိမ် (12 × 5s ≈ 60s)
 * @param {number} [delayMs] — စမ်းကြိမ်ကြား စောင့်ချိန်
 */
async function waitForDb(attempts = 12, delayMs = 5000) {
  for (let i = 1; i <= attempts; i++) {
    try {
      await pool.query('SELECT 1');
      return;
    } catch (e) {
      if (i === attempts) throw e;
      console.log(`[db-ready] DB not reachable yet (${e.message}) — retry ${i}/${attempts} in ${delayMs / 1000}s…`);
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }
}

/**
 * Apply schema + seed admin user + settings defaults + sample announcements.
 * Idempotent — every statement is safe to run repeatedly (IF NOT EXISTS /
 * ON CONFLICT DO NOTHING / count-checks), so this can run on every server boot.
 * @returns {Promise<void>}
 */
export async function ensureSetup() {
  // 0) wait until the DB is reachable (provisioning race on cloud deploys)
  await waitForDb();

  // 1) apply schema via migrations (idempotent — only pending migrations run)
  await runMigrations(pool);

  // 2) seed admin user if no users exist — this also marks a true first-run
  const u = await pool.query('SELECT COUNT(*)::int AS n FROM users');
  const firstRun = u.rows[0].n === 0;
  if (firstRun) {
    const hash = await bcrypt.hash('admin123', 10);
    await pool.query(
      `INSERT INTO users (username, password_hash, full_name, role, must_change_password) VALUES ('admin', $1, 'Administrator', 'admin', true)`,
      [hash]
    );
    // backup ZIP password = admin ၏ စကားဝှက် (ပထမအဆင့် — admin ပြောင်းလျှင် auth route မှ အလိုအလျောက် update)
    // 🔐 M-5 + H-2 — zip_password ကို စာဝှက်ပြီးသာ သိမ်းသည်။ key မရှိ/အားနည်းလျှင် encryptSecret()
    // က **throw** လုပ်သဖြင့် seed လုပ်ခြင်း ရပ်သည် (plaintext credential သိမ်းခြင်း လုံးဝ မရတော့ပါ) —
    // ဤအခြေအနေတွင် server/.env တွင် key ထည့်ပြီး `npm run setup` ကို ပြန်ပါ
    // (production ဆိုလျှင် index.js ရဲ့ H-2 fail-fast က boot ကိုပါ တားဆီးသည်) — docs/H2-Secrets-Encryption-Key-Runbook.md
    let zipSeed;
    try {
      zipSeed = encryptSecret('admin123');
    } catch (e) {
      throw new Error(`zip_password (backup) ကို စာဝှက်၍မရပါ: ${e.message} — server/.env တွင် SETTINGS_ENCRYPTION_KEY ထည့်ပြီး ပြန်စမ်းပါ (docs/H2-Secrets-Encryption-Key-Runbook.md)`);
    }
    await pool.query(
      `INSERT INTO settings (key, value) VALUES ('zip_password', $1) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
      [zipSeed]
    );
    console.log('✅ Admin user created → username: admin  password: admin123  (ပထမဆုံး ဝင်ပြီးနောက် password ပြောင်းရန် ဖိအားပေးမည်!)');
  }

  // 🔐 အားနည်းသော မူလ password (admin123) ဖြင့် ကျန်နေသော ရှိပြီးသား အကောင့်များကိုပါ အလံထောင် —
  // (ဤ fix မတိုင်ခင် ဖန်တီးထားသော admin အကောင့် — deploy ပြီးတာနဲ့ ပထမဆုံး ဝင်တာနဲ့ ပြောင်းခိုင်းသည်)
  // bcrypt compare သည် per-user ~100ms ကြာသည် — ဤ scan ကို တစ်ကြိမ်သာ လုပ်ပြီး settings marker ဖြင့် မှတ်သည်
  const scanDone = (await pool.query(`SELECT value FROM settings WHERE key = 'weak_password_scan_done'`)).rows[0]?.value;
  if (!scanDone) {
    const weak = await pool.query('SELECT id, password_hash FROM users');
    for (const w of weak.rows) {
      let isWeak = false;
      try { isWeak = await bcrypt.compare('admin123', w.password_hash); } catch { /* hash ပျက်နေလျှင် ကျော် */ }
      if (isWeak) {
        await pool.query('UPDATE users SET must_change_password = true WHERE id = $1', [w.id]);
        console.log('🔐 Weak default password detected → user id ' + w.id + ' must change password on next login');
      }
    }
    await pool.query(`INSERT INTO settings (key, value) VALUES ('weak_password_scan_done', '1') ON CONFLICT (key) DO UPDATE SET value = '1'`);
    console.log('🔐 Weak-password scan done (marked once)');
  }

  // 3) settings defaults (do not overwrite existing values)
  //    primary_color — production (www.umtkrealestate.com) တွင် သတ်မှတ်ထားသော ကုမ္ပဏီအစိမ်း #007a2d သည် မူလအရောင် —
  //    client CSS base (--brand) နှင့် lib/theme.js DEFAULT_THEME တို့နှင့် တသမတ်တည်း
  const defaults = {
    company_name: 'UMTK Real Estate',
    tagline: 'စေတနာကောင်းလျှင် ကံကောင်းမည်',
    primary_color: '#007a2d',
    secondary_color: '#0077b6',
    accent_color: '#ef4444',
    font_scale: '1',
    font_family: 'pyidaungsu',
    website_chart_year: '',
    currency: 'MMK',
    site_url: process.env.SITE_URL || 'http://localhost:5173',
  };
  for (const [k, v] of Object.entries(defaults)) {
    await pool.query(`INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO NOTHING`, [k, v]);
  }
  // brand_align — မူလ default ကို 'center' အဖြစ် ပြောင်းသည် (အရင်က 'left' default ဖြင့် သိမ်းထားသော
  // စာရင်းများကိုပါ center ဖြစ်စေရန် — Admin က ကိုယ်တိုင် ရွေးထားလျှင် dropdown မှ ပြန်ပြောင်းနိုင်သည်)
  await pool.query(`UPDATE settings SET value = 'center' WHERE key = 'brand_align' AND value = 'left'`);
  // ယခင် default အရောင် (sky cyan #0284c7) ဖြင့် ကျန်နေသော DB များကိုပါ မူလအစိမ်းသို့ ပြောင်းသည် —
  // Admin ကိုယ်တိုင် ရွေးထားသော အစိမ်းရင့် `#007a2d` ကို **မထိ** (အရောင် တစ်ခုတည်း ထားရန်)
  await pool.query(`UPDATE settings SET value = '#007a2d' WHERE key = 'primary_color' AND LOWER(value) = '#0284c7'`);

  // 4) sample content — announcements (banner + news) + company intro (about).
  //    Seeded ONCE per database, guarded by a settings marker, so that:
  //      · previously-deployed DBs (which predate this feature) also get the defaults, and
  //      · a user who deliberately deletes/empties announcements later is NOT re-seeded
  //        on every server restart.
  const contentMarker = (await pool.query("SELECT value FROM settings WHERE key = 'sample_content_seeded'")).rows[0]?.value;
  if (!contentMarker) {
    const ads = [
      { title: 'UMTK Real Estate — ယုံကြည်စိတ်ချရသော အိမ်ခြံမြေ အကျိုးဆောင်', placement: 'banner', sort_order: 1, link: '/listing',
        message: 'အိမ်၊ ခြံ၊ မြေ ရောင်း/ငှားရန် ရှာဖွေနေပါသလား? UMTK Real Estate ထံ ဆက်သွယ်ပါ — သင့်အတွက် သင့်တော်သော အိမ်ခြံမြေကို ရှာဖွေပေးပါမည်။' },
      { title: 'သင့်အိမ်ခြံမြေ ရောင်းရန်/ငှားရန် ရှိပါသလား?', placement: 'banner', sort_order: 2, link: '/contact',
        message: 'သင့်အိမ်ခြံမြေကို UMTK Real Estate ၏ ကွန်ရက်ဖြင့် ကြော်ငြာပေးပါမည် — ဈေးကွက်ဝယ်လိုအား မြင့်မားသော နေရာတွင် စတင်ရောင်းချလိုက်ပါ။' },
      { title: 'မြေပုံပေါ်တွင် ကြည့်ရှုနိုင်သည်', placement: 'banner', sort_order: 3, link: '/listing',
        message: 'UMTK Real Estate ၏ အိမ်ခြံမြေတိုင်း နေရာအတိအကျကို မြေပုံပေါ်တွင် ကြည့်ရှုနိုင်သည် — ဧရိယာ တိကျစွာ တွက်ချက်ထားသည်။' },
      { title: 'နေအိမ် အရောင်း အသစ် — UMTK Real Estate', placement: 'news', sort_order: 1,
        message: 'လှိုင်မြို့နယ်တွင် နေအိမ် အရောင်း — အိပ်ခန်း ၄ ခန်း၊ ရေမီးစုံ၊ ကားပါကင် ပါဝင်သည်။ UMTK Real Estate မှ ဆက်သွယ်မေးမြန်းနိုင်ပါသည်။' },
      { title: 'မြေကွက် ရောင်းရန် — UMTK Real Estate', placement: 'news', sort_order: 2,
        message: 'သန်လျင်မြို့နယ်တွင် မြေကွက် ရောင်းရန် — စက်မှုဇုန်အနီး၊ လမ်းမတန်း၊ ကုန်ပစ္စည်းသိုလှောင်ရန် သင့်တော်သည်။ UMTK Real Estate မှ စီစဉ်ပေးပါသည်။' },
      { title: 'ကွန်ဒို အခန်း ငှားရန် — UMTK Real Estate', placement: 'news', sort_order: 3,
        message: 'မဟာအောင်မြေမြို့နယ်တွင် ကွန်ဒို အခန်း ငှားရန် — ဓာတ်လှေကား၊ လုံခြုံရေး၊ ရေချိုစနစ် ပြည့်စုံသည်။ လစဉ်ငှားရမ်းခ သက်သာသည် — UMTK Real Estate။' },
      { title: 'ခြံ/လယ်မြေ အရောင်း — UMTK Real Estate', placement: 'news', sort_order: 4,
        message: 'အမရပူရမြို့နယ်တွင် ခြံမြေ အရောင်း — သီးပင်စားပင် စိုက်ပျိုးရန် သင့်တော်၊ ရေမြောင်း ကောင်းမွန်သည်။ UMTK Real Estate ထံ ဆက်သွယ်နိုင်ပါသည်။' },
    ];
    const an = (await pool.query('SELECT COUNT(*)::int AS n FROM announcements')).rows[0].n;
    if (an === 0) {
      for (const a of ads) {
        await pool.query(
          `INSERT INTO announcements (title, message, link, placement, sort_order, active) VALUES ($1,$2,$3,$4,$5,true)`,
          [a.title, a.message, a.link || '', a.placement, a.sort_order]
        );
      }
      console.log(`✅ ${ads.length} sample announcements seeded (banner + news)`);
    }

    // company intro (about) — Website footer/contact တွင် ပြရန် (empty ဖြစ်မှသာ ထည့်သည်)
    const aboutRow = (await pool.query("SELECT value FROM settings WHERE key = 'about'")).rows[0];
    if (!aboutRow || !(aboutRow.value || '').trim()) {
      const about = `UMTK Real Estate သည် အိမ်၊ ခြံ၊ မြေ ရောင်းဝယ်ငှားရမ်းမှုကို တစ်နေရာတည်းတွင် ယုံကြည်စိတ်ချစွာ ရှာဖွေနိုင်ရန် စီစဉ်ထားသော အိမ်ခြံမြေ အကျိုးဆောင် ဝန်ဆောင်မှု ဖြစ်ပါသည်။\n\nကျွန်ုပ်တို့သည် ရန်ကုန်၊ မန္တလေး၊ ဧရာဝတီ အပါအဝင် တစ်နိုင်ငံလုံးရှိ အိမ်၊ ကွန်ဒို၊ မြေကွက်၊ ခြံ/လယ်မြေများကို စနစ်တကျ စာရင်းပြုစုပြီး ဖောက်သည်တိုင်းအတွက် မှန်ကန်ရှင်းလင်းသော သတင်းအချက်အလက်၊ ပွင့်လင်းမြင်သာသော ဈေးနှုန်းများဖြင့် ဝန်ဆောင်မှုပေးလျက်ရှိပါသည်။\n\nရောင်းလို၊ ငှားလိုသူများအတွက်ရော ဝယ်ယူလို၊ ငှားယူလိုသူများအတွက်ပါ အဆင်ပြေချောမွေ့စေရန် ရည်ရွယ်၍ — နေရာဒေသအလိုက် ရှာဖွေနိုင်ခြင်း၊ မြေပုံပေါ်တွင် တည်နေရာအတိအကျ ကြည့်ရှုနိုင်ခြင်း၊ ဧရိယာတိကျစွာ တွက်ချက်နိုင်ခြင်း စသည့် အသုံးဝင်သော လုပ်ဆောင်ချက်များဖြင့် သင့်ဆုံးဖြတ်ချက်ကို ပိုမိုလွယ်ကူစေပါသည်။\n\nယုံကြည်စိတ်ချရမှုကို အဓိကထား၍ UMTK Real Estate နှင့်အတူ သင့်အိမ်ခြံမြေ ခရီးစဉ်ကို စတင်လိုက်ပါ။`;
      await pool.query(
        `INSERT INTO settings (key, value) VALUES ('about', $1)
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
        [about]
      );
      console.log('✅ Sample company intro (about) seeded');
    }

    await pool.query(`INSERT INTO settings (key, value) VALUES ('sample_content_seeded', '1') ON CONFLICT (key) DO NOTHING`);
    console.log('✅ Sample content marker set (won\'t re-seed)');
  }
}
