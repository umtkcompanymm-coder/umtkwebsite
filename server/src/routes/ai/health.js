// ⚙️ routes/ai/health.js — ai.js မှ ခွဲထုတ် (2026-12-02)
import { Router } from 'express';
import { UPLOAD_DIR, cloudConfig, fs, getSetting, hasCloudDestination, logActivity, os, path, q1, query, requirePerm, requireSuperAdmin, sendServerError } from './shared.js';

const router = Router();

router.get('/health', requirePerm('dashboard'), async (req, res) => {
  try {
    const checks = [];
    // DB
    try {
      const t0 = Date.now();
      const { rows } = await query(`SELECT 1 AS ok LIMIT 1`);
      const ms = Date.now() - t0;
      const ok = rows.length === 1;
      checks.push({ key: 'db', label: 'ဒေတာဘေ့စ် (PostgreSQL)', ok, detail: ok ? `${ms}ms` : 'connection failed', score: ok ? 25 : 0 });
    } catch (e) { checks.push({ key: 'db', label: 'ဒေတာဘေ့စ် (PostgreSQL)', ok: false, detail: e.message, score: 0 }); }
    // Uploads
    try {
      const up = UPLOAD_DIR;
      const exists = fs.existsSync(up);
      let files = 0, size = 0;
      if (exists) {
        const walk = (d) => {
          for (const e of fs.readdirSync(d, { withFileTypes: true })) {
            const p = path.join(d, e.name);
            if (e.isDirectory()) walk(p);
            else { const s = fs.statSync(p); files++; size += s.size; }
          }
        };
        walk(up);
      }
      const ok = exists;
      checks.push({
        key: 'uploads', label: 'ဖိုင်များ (uploads)', ok,
        detail: ok ? `${files} ဖိုင် · ${(size / 1048576).toFixed(1)} MB` : 'uploads folder မရှိ',
        score: ok ? (files > 0 ? 20 : 15) : 0,
      });
    } catch (e) { checks.push({ key: 'uploads', label: 'ဖိုင်များ (uploads)', ok: false, detail: e.message, score: 0 }); }
    // Backup — server-stored backups မဟောင်းတော့ပါ (cloud-first ဒီဇိုင်း — server မှာ မသိမ်း)။
    // ☁️ cloud (Telegram/MEGA) သို့ ပို့မှု အခြေအနေကို အဓိက စစ်သည် · server-stored (အဟောင်း) ကို fallback သာ
    try {
      const [cfg, st] = await Promise.all([cloudConfig(), getSetting('cloud_status')]);
      let lastOk = false, lastFail = '', lastAt = null;
      try {
        const j = JSON.parse(st || '{}');
        if (j.telegram?.ok) { lastOk = true; lastAt = j.telegram.at; }
        else if (j.mega?.ok) { lastOk = true; lastAt = j.mega.at; }
        else if (j.telegram?.ok === false) lastFail = String(j.telegram.error || '');
        else if (j.mega?.ok === false) lastFail = String(j.mega.error || '');
      } catch {}
      const ageDays = lastAt ? (Date.now() - new Date(lastAt).getTime()) / 86400000 : null;
      let ok, detail, score;
      if (hasCloudDestination(cfg)) {
        if (lastOk) {
          ok = true;
          detail = `☁️ cloud သို့ ${Math.round(ageDays * 10) / 10} ရက်က ပို့ပြီး (${new Date(lastAt).toISOString().slice(0, 10)})`;
          score = ageDays !== null && ageDays <= 7 ? 15 : 8;
        } else if (lastFail) {
          ok = false;
          detail = `☁️ cloud ပို့မှု မအောင်ပါ — ${lastFail.slice(0, 60)}`;
          score = 0;
        } else {
          ok = true; // ဖွင့်ထားပြီး ပထမဆုံး backup စောင့်ဆိုင်း — နီ/နီ မဟုတ်
          detail = '☁️ cloud backup ဖွင့်ထားသည် — ပထမဆုံး backup စောင့်ဆိုင်း';
          score = 8;
        }
      } else {
        // cloud မဖွင့်ထား — အဟောင်း server-stored backups ရှိလျှင် အဲဒါကို စစ်
        const { rows } = await query(`SELECT created_at FROM backups ORDER BY created_at DESC LIMIT 1`);
        if (rows.length) {
          const d = (Date.now() - new Date(rows[0].created_at).getTime()) / 86400000;
          ok = d <= 7;
          detail = `${Math.round(d * 10) / 10} ရက်က (${rows[0].created_at.toISOString().slice(0, 10)})`;
          score = d <= 7 ? 15 : 8;
        } else {
          ok = false;
          detail = 'backup မသတ်မှတ်ရသေး — ☁️ Cloud Backup ဖွင့်ပါ (Telegram/MEGA)';
          score = 0;
        }
      }
      checks.push({ key: 'backup', label: 'Backup', ok, detail, score });
    } catch (e) { checks.push({ key: 'backup', label: 'Backup', ok: false, detail: e.message, score: 0 }); }
    // Disk
    try {
      const free = os.freemem(), total = os.totalmem();
      const memPct = ((total - free) / total) * 100;
      const ok = memPct < 90;
      checks.push({
        key: 'memory', label: 'မှတ်ဉာဏ် (RAM)', ok,
        detail: `${Math.round(memPct)}% သုံးနေ`,
        score: memPct < 80 ? 15 : memPct < 90 ? 8 : 0,
      });
    } catch (e) { checks.push({ key: 'memory', label: 'မှတ်ဉာဏ် (RAM)', ok: false, detail: e.message, score: 0 }); }
    // Data sanity
    try {
      const { rows } = await query(`SELECT COUNT(*)::int AS c FROM properties WHERE is_active = true`);
      const { rows: med } = await query(`SELECT COUNT(*)::int AS c FROM property_media LIMIT 1`);
      checks.push({
        key: 'data', label: 'ဒေတာ အခြေအနေ', ok: true,
        detail: `${rows[0].c} အိမ်ခြံမြေ · ${med[0].c} ဓာတ်ပုံ/ဖိုင်`,
        score: 25,
      });
    } catch (e) { checks.push({ key: 'data', label: 'ဒေတာ အခြေအနေ', ok: false, detail: e.message, score: 0 }); }

    const score = Math.round(checks.reduce((s, c) => s + c.score, 0));
    const status = score >= 80 ? 'good' : score >= 50 ? 'warn' : 'bad';
    res.json({ score, status, uptime_s: Math.round(process.uptime()), checks });
  } catch (e) {
    return sendServerError(res, e, 'ai');
  }
});

router.get('/integrity', requirePerm('reports.view'), async (req, res) => {
  try {
    const UPLOADS = UPLOAD_DIR;
    const issues = [];

    // 1) ဓာတ်ပုံရှိသော်လည်း မူလပုံ (cover) မသတ်မှတ်ထားသော စာရင်း
    const noCover = await q1(
      `SELECT COUNT(DISTINCT p.id)::int AS n FROM properties p
       WHERE EXISTS (SELECT 1 FROM property_media m WHERE m.property_id = p.id AND m.kind = 'photo')
         AND NOT EXISTS (SELECT 1 FROM property_media m2 WHERE m2.property_id = p.id AND m2.is_cover)`);
    issues.push({ key: 'no_cover', label: 'မူလပုံ (cover) မသတ်မှတ်ရသေးသော စာရင်း', count: noCover.n, fixable: true, sev: noCover.n ? 'warn' : 'ok' });

    // 2) မူလပုံ နှစ်ခုထက် ပိုသတ်မှတ်ထားသော စာရင်း
    const multiCover = await q1(
      `SELECT COUNT(*)::int AS n FROM (
         SELECT property_id FROM property_media WHERE is_cover GROUP BY property_id HAVING COUNT(*) > 1
       ) x`);
    issues.push({ key: 'multi_cover', label: 'မူလပုံ နှစ်ခုထက် ပိုသတ်မှတ်ထားသော စာရင်း', count: multiCover.n, fixable: true, sev: multiCover.n ? 'warn' : 'ok' });

    // 3) ဖိုင်အမည် ရှိသော်လည်း disk ပေါ်မှာ ဖိုင်မရှိ (ပျက်နေ) — ပုံပျက်နေမည်
    const mediaRows = await query(`SELECT id, kind, filename FROM property_media WHERE filename <> ''`);
    let brokenFiles = 0;
    for (const m of mediaRows.rows) {
      const fp = path.join(UPLOADS, String(m.kind || 'photo'), m.filename);
      if (!fs.existsSync(fp)) brokenFiles++;
    }
    issues.push({ key: 'broken_file', label: 'ဖိုင်ပျောက်ဆုံးနေသော မီဒီယာ (ပုံမပြနိုင်)', count: brokenFiles, fixable: true, sev: brokenFiles ? 'warn' : 'ok' });

    // 4) ဈေးနှုန်း မမှန်သော စာရင်း (အနုတ် သို့မဟုတ် ဧရိယာမရှိဘဲ ဈေးရှိ)
    const badPrice = await q1(
      `SELECT COUNT(*)::int AS n FROM properties
       WHERE price < 0 OR rent_price < 0 OR area_value < 0
          OR (price IS NOT NULL AND price > 0 AND (area_value IS NULL OR area_value <= 0))`);
    issues.push({ key: 'bad_price', label: 'ဈေး/ဧရိယာ မမှန်သော စာရင်း', count: badPrice.n, fixable: false, sev: badPrice.n ? 'warn' : 'ok' });

    // 5) ကုဒ်နံပါတ် ထပ်နေသော စာရင်း
    const dupCode = await q1(
      `SELECT COUNT(*)::int AS n FROM (SELECT code FROM properties WHERE code <> '' GROUP BY code HAVING COUNT(*) > 1) x`);
    issues.push({ key: 'dup_code', label: 'ကုဒ်နံပါတ် ထပ်နေသော အုပ်စု', count: dupCode.n, fixable: false, sev: dupCode.n ? 'warn' : 'ok' });

    // 6) ခေါင်းစဉ် ဗလာဖြစ်နေသော စာရင်း
    const emptyTitle = await q1(`SELECT COUNT(*)::int AS n FROM properties WHERE title IS NULL OR trim(title) = ''`);
    issues.push({ key: 'empty_title', label: 'ခေါင်းစဉ် မရှိသော စာရင်း', count: emptyTitle.n, fixable: false, sev: emptyTitle.n ? 'warn' : 'ok' });

    // 7) active စာရင်းဖြစ်သော်လည်း ပုံလုံးဝမရှိ
    const noMedia = await q1(
      `SELECT COUNT(*)::int AS n FROM properties p
       WHERE p.is_active = true AND NOT EXISTS (SELECT 1 FROM property_media m WHERE m.property_id = p.id)`);
    issues.push({ key: 'no_media', label: 'ပုံလုံးဝမရှိသော active စာရင်း', count: noMedia.n, fixable: false, sev: noMedia.n ? 'info' : 'ok' });

    // 8) ဒေတာသွင်းသည့်နေ့ (entry_date) မရှိ
    const noEntry = await q1(`SELECT COUNT(*)::int AS n FROM properties WHERE entry_date IS NULL`);
    issues.push({ key: 'no_entry_date', label: 'Data သွင်းသည့်နေ့ မရှိသော စာရင်း', count: noEntry.n, fixable: false, sev: noEntry.n ? 'info' : 'ok' });

    // 9) မေးမြန်းချက် — Client နှင့် မချိတ်ရသေးသော စာရင်း (CRM)
    const unlinkedInq = await q1(`SELECT COUNT(*)::int AS n FROM inquiries WHERE client_id IS NULL`);
    issues.push({ key: 'unlinked_inquiry', label: 'Client မချိတ်ရသေးသော မေးမြန်းချက်', count: unlinkedInq.n, fixable: false, sev: unlinkedInq.n ? 'info' : 'ok' });

    // 10) orphan မီဒီယာ (FK cascade ရှိသော်လည်း နှစ်ခါ စစ် — import များတွင် ဖြစ်နိုင်)
    const orphan = await q1(
      `SELECT COUNT(*)::int AS n FROM property_media m
       WHERE NOT EXISTS (SELECT 1 FROM properties p WHERE p.id = m.property_id)`);
    issues.push({ key: 'orphan_media', label: 'ပိုင်ရှင်မရှိသော (orphan) မီဒီယာ', count: orphan.n, fixable: true, sev: orphan.n ? 'warn' : 'ok' });

    const bad = issues.filter((i) => i.sev === 'warn').reduce((s, i) => s + i.count, 0);
    const score = Math.max(0, 100 - bad * 4);
    res.json({ score, total_issues: bad, issues });
  } catch (e) {
    return sendServerError(res, e, 'ai');
  }
});

router.post('/integrity/repair', requireSuperAdmin, async (req, res) => {
  try {
    const fixed = {};
    // 1) မူလပုံ မရှိသော စာရင်း — ပထမဆုံး ဓာတ်ပုံကို မူလပုံ သတ်မှတ်ပေး
    const noCover = await q1(
      `SELECT p.id FROM properties p
       WHERE EXISTS (SELECT 1 FROM property_media m WHERE m.property_id = p.id AND m.kind = 'photo')
         AND NOT EXISTS (SELECT 1 FROM property_media m2 WHERE m2.property_id = p.id AND m2.is_cover)`);
    const { rows: noCoverRows } = await query(
      `SELECT DISTINCT p.id FROM properties p
       WHERE EXISTS (SELECT 1 FROM property_media m WHERE m.property_id = p.id AND m.kind = 'photo')
         AND NOT EXISTS (SELECT 1 FROM property_media m2 WHERE m2.property_id = p.id AND m2.is_cover)`);
    let noCoverFixed = 0;
    for (const r of noCoverRows) {
      const first = await q1(`SELECT id FROM property_media WHERE property_id = $1 AND kind = 'photo' ORDER BY is_cover DESC, id ASC LIMIT 1`, [r.id]);
      if (first) {
        await query(`UPDATE property_media SET is_cover = true WHERE id = $1`, [first.id]);
        noCoverFixed++;
      }
    }
    fixed.no_cover = noCoverFixed;

    // 2) မူလပုံ နှစ်ထပ် — ပထမဆုံးတစ်ခုသာ ထား၊ ကျန်တာ ဖြုတ်
    const { rows: multiRows } = await query(
      `SELECT property_id FROM property_media WHERE is_cover GROUP BY property_id HAVING COUNT(*) > 1`);
    let multiFixed = 0;
    for (const r of multiRows) {
      const { rows: covers } = await query(
        `SELECT id FROM property_media WHERE property_id = $1 AND is_cover ORDER BY id ASC`, [r.property_id]);
      const keep = covers.shift();
      if (keep && covers.length) {
        await query(`UPDATE property_media SET is_cover = false WHERE id = ANY($1)`, [covers.map((c) => c.id)]);
        multiFixed++;
      }
    }
    fixed.multi_cover = multiFixed;

    // 3) ဖိုင်ပျောက်နေသော မီဒီယာ — စာရင်းထဲမှ ဖယ်ရှား (ပုံပျက် မကျန်စေရန်)
    const UPLOADS = UPLOAD_DIR;
    const mediaRows = await query(`SELECT id, kind, filename FROM property_media WHERE filename <> ''`);
    const brokenIds = [];
    for (const m of mediaRows.rows) {
      const fp = path.join(UPLOADS, String(m.kind || 'photo'), m.filename);
      if (!fs.existsSync(fp)) brokenIds.push(m.id);
    }
    if (brokenIds.length) {
      await query(`DELETE FROM property_media WHERE id = ANY($1)`, [brokenIds]);
    }
    fixed.broken_file = brokenIds.length;

    // 4) orphan မီဒီယာ — ပိုင်ရှင်မရှိသော စာရင်း ဖျက်
    const { rows: orphRows } = await query(
      `SELECT m.id FROM property_media m
       WHERE NOT EXISTS (SELECT 1 FROM properties p WHERE p.id = m.property_id)`);
    if (orphRows.length) {
      await query(`DELETE FROM property_media WHERE id = ANY($1)`, [orphRows.map((r) => r.id)]);
    }
    fixed.orphan_media = orphRows.length;

    // 🔐 ပြင်ဆင်မှု အကုန်ကို audit log တွင် မှတ် (ဘယ်သူ · ဘာပြင်ခဲ့သည်)
    await logActivity(req.user, 'ai.integrity.repair', 'system', null, { fixed });

    res.json({ ok: true, fixed });
  } catch (e) {
    return sendServerError(res, e, 'ai');
  }
});

router.get('/integrity/:key', requirePerm('reports.view'), async (req, res) => {
  try {
    const UPLOADS = UPLOAD_DIR;
    const { key } = req.params;
    // property စာရင်းများ — panel အတွက် လိုအပ်သော ကော်လံများသာ (အားလုံး တစ်ပုံစံတည်း)
    const propRows = (sql, params = []) => query(sql, params).then((r) => r.rows.map((p) => ({
      id: p.id, title: p.title, code: p.code, price: p.price, rent_price: p.rent_price,
      area_value: p.area_value, area_unit: p.area_unit, township: p.township, is_active: p.is_active,
    })));
    const P = 'p.id, p.title, p.code, p.price, p.rent_price, p.area_value, p.area_unit, p.township, p.is_active';
    let label = '';
    let rows = [];
    switch (key) {
      case 'no_cover':
        label = 'မူလပုံ (cover) မသတ်မှတ်ရသေးသော စာရင်း';
        rows = await propRows(
          `SELECT DISTINCT ${P} FROM properties p
           WHERE EXISTS (SELECT 1 FROM property_media m WHERE m.property_id = p.id AND m.kind = 'photo')
             AND NOT EXISTS (SELECT 1 FROM property_media m2 WHERE m2.property_id = p.id AND m2.is_cover)`);
        break;
      case 'multi_cover':
        label = 'မူလပုံ နှစ်ခုထက် ပိုသတ်မှတ်ထားသော စာရင်း';
        rows = await propRows(
          `SELECT ${P} FROM properties p
           WHERE p.id IN (SELECT property_id FROM property_media WHERE is_cover GROUP BY property_id HAVING COUNT(*) > 1)`);
        break;
      case 'broken_file': {
        label = 'ဖိုင်ပျောက်ဆုံးနေသော မီဒီယာ (ပုံမပြနိုင်)';
        const media = await query(
          `SELECT m.property_id, m.kind, m.filename FROM property_media m JOIN properties p ON p.id = m.property_id WHERE m.filename <> ''`);
        const brokenProps = new Set();
        for (const m of media.rows) {
          const fp = path.join(UPLOADS, String(m.kind || 'photo'), m.filename);
          if (!fs.existsSync(fp)) brokenProps.add(m.property_id);
        }
        if (brokenProps.size) {
          rows = await propRows(`SELECT ${P} FROM properties p WHERE p.id = ANY($1)`, [[...brokenProps]]);
        }
        break;
      }
      case 'bad_price':
        label = 'ဈေး/ဧရိယာ မမှန်သော စာရင်း';
        rows = await propRows(
          `SELECT ${P} FROM properties p
           WHERE price < 0 OR rent_price < 0 OR area_value < 0
              OR (price IS NOT NULL AND price > 0 AND (area_value IS NULL OR area_value <= 0))`);
        break;
      case 'dup_code':
        label = 'ကုဒ်နံပါတ် ထပ်နေသော အုပ်စု';
        rows = await propRows(
          `SELECT ${P} FROM properties p
           WHERE p.code IN (SELECT code FROM properties WHERE code <> '' GROUP BY code HAVING COUNT(*) > 1)
           ORDER BY p.code`);
        break;
      case 'empty_title':
        label = 'ခေါင်းစဉ် မရှိသော စာရင်း';
        rows = await propRows(
          `SELECT ${P} FROM properties p WHERE title IS NULL OR trim(title) = ''`);
        break;
      case 'no_media':
        label = 'ပုံလုံးဝမရှိသော active စာရင်း';
        rows = await propRows(
          `SELECT ${P} FROM properties p
           WHERE p.is_active = true AND NOT EXISTS (SELECT 1 FROM property_media m WHERE m.property_id = p.id)`);
        break;
      case 'no_entry_date':
        label = 'Data သွင်းသည့်နေ့ မရှိသော စာရင်း';
        rows = await propRows(`SELECT ${P} FROM properties p WHERE entry_date IS NULL`);
        break;
      case 'unlinked_inquiry':
        label = 'Client မချိတ်ရသေးသော မေးမြန်းချက်';
        rows = (await query(
          `SELECT id, name, phone, message, created_at FROM inquiries WHERE client_id IS NULL ORDER BY created_at DESC`
        )).rows.map((r) => ({ type: 'inquiry', ...r }));
        break;
      case 'orphan_media':
        label = 'ပိုင်ရှင်မရှိသော (orphan) မီဒီယာ';
        rows = (await query(
          `SELECT id, kind, filename, property_id FROM property_media m
           WHERE NOT EXISTS (SELECT 1 FROM properties p WHERE p.id = m.property_id) ORDER BY id`
        )).rows.map((r) => ({ type: 'media', ...r }));
        break;
      default:
        return res.status(400).json({ error: 'မသိသော စစ်ဆေးချက်' });
    }
    res.json({ key, label, count: rows.length, rows });
  } catch (e) {
    return sendServerError(res, e, 'ai');
  }
});

export default router;
