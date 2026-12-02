// 🧩 admin — SYSTEM — db-health · index-usage
// ⚠️ route order ကို မ ပြောင်းရ (sub-path နှင့် `:id` တိုက်မိမှု)
import { Router } from 'express';
import { query, q1 } from '../../db.js';
import { requirePerm } from '../../lib/permissions.js';
import { REPORT_LIST_SQL } from '../../lib/propertyReports.js';
import { INDEX_STATS_SQL, buildIndexReport, readIndexHistory } from '../../lib/indexTrend.js';
const router = Router();

// ---------------- 🩺 DB HEALTH (ops စစ်ဆေးမှု) ----------------
// ဘာကြောင့် လိုလဲ — production တွင် စာမျက်နှာ တစ်ခု "ဆာဗာ အမှား" (500) တက်လျှင်
// client ကို H-4 အရ generic message သာ ပြန်သည် → ဘာကျိုးလဲ မသိနိုင်။ ဤ endpoint က
// **admin အတွက်** ဖွဲ့စည်းပုံ (ဇယား/ကော်လံ/owner) + တကယ့် query ရဲ့ error message ကို
// JSON ဖြင့် ပြသည် — SSH/log မလိုဘဲ browser ဖြင့် စစ်နိုင်သည်။
// 🔐 ဖတ်ရုံသာ (SELECT/information_schema) — ဒေတာ မပြောင်း · admin/settings ခွင့်ရှိသူသာ
router.get('/db-health', requirePerm('settings.manage'), async (req, res) => {
  const checks = [];
  const add = (name, ok, detail = '') => checks.push({ name, ok, detail: String(detail || '') });

  // ၁) ချိတ်ဆက်မှု + ဆာဗာ version
  try {
    const v = await q1('SELECT version() AS v LIMIT 1');
    add('database', true, String(v?.v || '').split(',')[0]);
  } catch (e) {
    add('database', false, e.message);
  }

  // ၂) migration အခြေအနေ (boot တွင် ဘယ်အထိ ရောက်ပြီးလဲ)
  try {
    const n = await q1('SELECT COUNT(*)::int AS n FROM schema_migrations LIMIT 1');
    const latest = await q1('SELECT name, applied_at FROM schema_migrations ORDER BY version DESC LIMIT 1');
    add('migrations', true, `${n?.n || 0} applied · latest ${latest?.name || '—'}`);
  } catch (e) {
    // 42P01 = ဇယားမရှိ — schema.sql snapshot ဖြင့် ဆောက်ထားသော DB (test · migrate မဖြစ်ရသေး)
    // တွင် ပုံမှန် ဖြစ်နိုင်သဖြင့် ကျရှုံးမှုအဖြစ် မမှတ် (အချက်အလက်အဖြစ်သာ ပြ)
    if (e.code === '42P01') add('migrations', true, 'schema_migrations မရှိပါ — schema.sql snapshot DB (migrate မဖြစ်ရသေး)');
    else add('migrations', false, e.message);
  }

  // ၃) 🚩 property_reports ဇယား — ရှိ/မရှိ · ကော်လံ · owner (owner မကိုက်လျှင် permission ကျ)
  try {
    const cols = await query(
      `SELECT column_name FROM information_schema.columns
       WHERE table_schema = current_schema() AND table_name = 'property_reports'
       ORDER BY ordinal_position`
    );
    const owner = await q1(
      `SELECT tableowner FROM pg_tables WHERE schemaname = current_schema() AND tablename = 'property_reports'`
    );
    const names = cols.rows.map((r) => r.column_name);
    add('table property_reports', names.length > 0,
      names.length ? `${names.length} columns · owner ${owner?.tableowner || '—'}` : 'ဇယား မတွေ့ပါ');
  } catch (e) {
    add('table property_reports', false, e.message);
  }

  // ၄) admin list က တကယ် သုံးသည့် query ကို အတိအကျ dry-run (LIMIT 1)
  try {
    const r = await query(REPORT_LIST_SQL, ['open', 1]);
    add('property reports list query', true, `${r.rows.length} row(s) · ${r.fields?.length || 0} columns`);
  } catch (e) {
    add('property reports list query', false, `${e.code || ''} ${e.message}`.trim());
  }

  // ၅) table အရေအတွက် (အခြေခံ ဒေတာ ကျန်းမာရေး)
  for (const [name, sql] of [
    ['properties', 'SELECT COUNT(*)::int AS n FROM properties LIMIT 1'],
    ['users', 'SELECT COUNT(*)::int AS n FROM users LIMIT 1'],
    ['property_reports', 'SELECT COUNT(*)::int AS n FROM property_reports LIMIT 1'],
  ]) {
    try {
      const n = await q1(sql);
      add(`count ${name}`, true, `${n?.n ?? 0}`);
    } catch (e) {
      add(`count ${name}`, false, e.message);
    }
  }

  // ၆) 🔌 connection အရေအတွက် (B6) — `max_connections` နှင့် နှိုင်းယှဉ်
  //    instance ၂ ခု (pool ×2) + CPU worker များ ပါလာလျှင် ၁၀၀ ပြည့်နိုင် — SSH/psql မ လိုဘဲ
  //    ဤစာမျက်နှာတွင် မြင်ရ (PgBouncer ထည့်ရန်/`PG_POOL_MAX` လျှော့ရန် ဆုံးဖြတ်ရန် တိုင်းတာချက်)
  try {
    const c = await q1(
      `SELECT (SELECT COUNT(*)::int FROM pg_stat_activity) AS used,
              current_setting('max_connections')::int AS max,
              (SELECT COUNT(*)::int FROM pg_stat_activity WHERE datname = current_database()) AS db_used
       LIMIT 1`
    );
    const used = Number(c?.used) || 0;
    const max = Number(c?.max) || 0;
    const pct = max ? Math.round((used / max) * 100) : 0;
    // ok က “ကျန်နေသေး” ကို သာ ဆိုလိုသည် — ၈၀% ကို ကျော်လျှင် သတိပေးချက်သာ ထည့် (test/dev တွင်
    // test DB များ များစွာ တစ်ပြိုင်နက် ဖွင့်ထားလျှင် ၈၀% ကျော်နိုင်သဖြင့် health ok ကို မ လွှဲရ)
    add('connections', used < max,
      `${used} / ${max} (${pct}%) · ဤ DB ${Number(c?.db_used) || 0}` +
      (pct >= 80 ? ' — ⚠️ PgBouncer ထည့်ပါ (သို့) PG_POOL_MAX လျှော့ပါ' : ''));
  } catch (e) {
    add('connections', false, e.message);
  }

  res.json({ ok: checks.every((c) => c.ok), time: new Date().toISOString(), checks });
});

/**
 * 📊 Index အသုံးပြုမှု trend — admin panel စာမျက်နှာကို ဖြည့်ရန် (ဖတ်ရုံ)။
 *  · လက်ရှိ pg_stat_user_indexes (scan · row · အရွယ် · [dup]/[unused]) ကို တိုက်ရိုက် query
 *  · cron/script က သိမ်းထားသည့် history (JSONL) နှင့် နှိုင်းယှဉ်၍ scan တိုးမှု · row တိုးလာသော်လည်း scan 0
 *  · `?minGrowth=` ဖြင့် “row တိုး” သတ်မှတ်ချက် ချိန်နိုင် (ပုံသေ ၁၀၀)
 */

router.get('/index-usage', requirePerm('settings.manage'), async (req, res, next) => {
  try {
    const minRowGrowth = Math.max(1, Number(req.query.minGrowth) || 100);
    const rows = (await query(INDEX_STATS_SQL)).rows || [];
    const { snapshots, source } = readIndexHistory();
    res.set('Cache-Control', 'no-store');
    res.json(buildIndexReport(rows, { snapshots, source, minRowGrowth }));
  } catch (e) {
    next(e);
  }
});


export default router;
