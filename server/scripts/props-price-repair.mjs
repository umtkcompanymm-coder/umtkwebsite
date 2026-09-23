// ============================================================
//  💰 Excel မှ သွင်းခဲ့သော ဈေးနှုန်း / 1sqft ဈေး — ရှာပြီး ပြန်တွက်ရန်  `npm run props:repair`
// ------------------------------------------------------------
//  ဘာကို ရှာသလဲ — (lib/propertyPriceRepair.js တွင် စည်းမျဉ်း အပြည့်အစုံ)
//    · MMK တွင် `price` < 1 သိန်း (100,000 ကျပ်) ⇒ ဇယားက သိန်းဖြင့် ရေးထားသည် ⇒ ×100,000
//    · `price_per_sqft` ဗလာ ⇒ ဈေး ÷ (ဧရိယာ × ယူနစ်) ဖြင့် ဖည့်
//    · `price_per_sqft` < 1,000 ကျပ် ⇒ တွက်ချက်မှုဖြင့် အစားထိုး ("0.00 သိန်း" ပြသည့် row များ)
//
//  အသုံးပြုပုံ (Usage) —
//    cd server
//    npm run props:repair                       # dry-run — ဘာကိုမှ မ ပြောင်း (default)
//    npm run props:repair -- --rules=price-lakh   # စည်းမျဉ်း တစ်ခုတည်း (price-lakh | per-sqft | both)
//    npm run props:repair -- --limit=200         # ရှေ့ဆုံး N row သာ
//    npm run props:repair -- --json              # machine-readable
//    npm run props:repair -- --apply             # တကယ် ရေး (backup ဖိုင် အရင် သိမ်းသည်)
//    npm run props:repair -- --apply --no-backup # backup မရေးရ
//    npm run props:repair -- --restore=data/props-repair-backup-<ts>.json   # ပြန်ထည့်
//
//  လုံခြုံရေး —
//    · default = dry-run · `--apply` ဖြင့်သာ တကယ် ရေးသည်
//    · `--apply` တွင် ရေးမည့် row အားလုံး၏ **မူရင်း တန်ဖိုး** ကို
//      `data/props-repair-backup-<timestamp>.json` ထဲ အရင် သိမ်းသည် (`--restore` ဖြင့် ပြန်ထည့်နိုင်)
//    · `price` နှင့် `price_per_sqft` **၂ ကော်လံသာ** ထိ — `updated_at`/`entry_date`/`rent_price` မထိ
//    · transaction အတွင်း ရေးသည် · idempotent (ပြန်တွက်ပြီးသားကို ထပ် run လျှင် ဘာမှ မရှာ)
//    · MMK မဟုတ်သော row များ — skip (သိန်း စည်းမျဉ်း မသက်ဆိုင်)
// ============================================================
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';
import { RULES, planPropertyRepair, sameMoney, summarizePlan } from '../src/lib/propertyPriceRepair.js';

const DATA_DIR = path.join(import.meta.dirname, '..', 'data');
const KYAT_PER_LAKH = 100000;

const argv = process.argv.slice(2);
const flag = (name, fallback = null) => {
  const hit = argv.find((a) => a === `--${name}` || a.startsWith(`--${name}=`));
  if (!hit) return fallback;
  const eq = hit.indexOf('=');
  return eq < 0 ? true : hit.slice(eq + 1);
};

const APPLY = Boolean(flag('apply'));
const AS_JSON = Boolean(flag('json'));
const BACKUP = !flag('no-backup');
const LIMIT = Number(flag('limit', 0)) || 0;
const RESTORE = flag('restore', null);
const rulesArg = flag('rules', null);
const rules = rulesArg
  ? String(rulesArg).split(',').map((s) => s.trim()).filter(Boolean)
  : RULES;
const badRules = rules.filter((r) => !RULES.includes(r));
if (badRules.length) {
  console.error(`❌ မသိသော --rules: ${badRules.join(', ')} (ရနိုင်သည် — ${RULES.join(' | ')})`);
  process.exit(1);
}

const money = (n) => (n === null || n === undefined ? '—' : Number(n).toLocaleString('en-US'));
const lakh = (n) => (n === null || n === undefined || !Number(n) ? '—' : `${(Number(n) / KYAT_PER_LAKH).toLocaleString('en-US', { maximumFractionDigits: 2 })} သိန်း`);

const client = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : false });
await client.connect();

const SELECT = `SELECT id, code, title, price, currency, area_value, area_unit, price_per_sqft FROM properties`;

// ---------- RESTORE ----------
if (RESTORE) {
  const file = path.isAbsolute(String(RESTORE)) ? String(RESTORE) : path.join(DATA_DIR, String(RESTORE).replace(/^data[\\/]/, ''));
  if (!fs.existsSync(file)) {
    console.error(`❌ backup ဖိုင် မတွေ့ပါ: ${file}`);
    process.exit(1);
  }
  const backup = JSON.parse(fs.readFileSync(file, 'utf8'));
  const rows = Array.isArray(backup?.rows) ? backup.rows : [];
  let restored = 0;
  let skipped = 0;
  await client.query('BEGIN');
  try {
    for (const r of rows) {
      // ပြန်မလှန်မီ — လက်ရှိ တန်ဖိုးသည် ဤ script ရေးခဲ့သည့် တန်ဖိုး ဖြစ်နေသေးသလား
      // (မဟုတ်လျှင် အခြားသူ ပြင်ထားသည် — သူ့ တန်ဖိုးကို မဖျက်ရ)
      const cur = await client.query(`SELECT price, price_per_sqft FROM properties WHERE id = $1`, [r.id]);
      if (!cur.rows.length) { skipped++; continue; }
      const c = cur.rows[0];
      const unchanged = sameMoney(c.price, r.to.price) && sameMoney(c.price_per_sqft, r.to.price_per_sqft);
      if (!unchanged) { skipped++; continue; }
      await client.query(`UPDATE properties SET price = $1, price_per_sqft = $2 WHERE id = $3`, [r.from.price, r.from.price_per_sqft, r.id]);
      restored++;
    }
    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  }
  console.log(`♻️  ပြန်ထည့်ပြီး — ${restored} row · ကျော်လိုက် ${skipped} (အခြားသူ ပြင်ထားသည်/row မရှိ)`);
  await client.end();
  process.exit(0);
}

// ---------- PLAN ----------
const sql = `${SELECT} ORDER BY id${LIMIT ? ` LIMIT ${LIMIT}` : ''}`;
const { rows } = await client.query(sql);
const plans = rows.map((r) => planPropertyRepair(r, { rules }));
const sum = summarizePlan(plans);
const toFix = plans.filter((p) => p.actions.length);
const inconsistent = plans.filter((p) => p.inconsistent);
const lowPrice = plans.filter((p) => p.lowPrice);

if (AS_JSON) {
  console.log(JSON.stringify({ apply: APPLY, rules, summary: sum, rows: toFix, inconsistent, lowPrice }, null, 2));
} else {
  const mode = APPLY ? '🖊  APPLY — တကယ် ရေးမည်' : '🔍 dry-run — ဘာကိုမှ မ ပြောင်းရသေး (--apply ဖြင့် တကယ် ရေးပါ)';
  console.log(`\n💰 ဈေးနှုန်း / 1sqft ဈေး ပြန်တွက်စစ် — ${mode}`);
  console.log(`   properties: ${sum.total} row စစ်ပြီး · ပြင်ရန် ${sum.changed} row (စည်းမျဉ်း: ${rules.join(' + ')})`);
  console.log(`     · ဈေးနှုန်း သိန်း→ကျပ် : ${sum.priceLakh}`);
  console.log(`     · 1sqft ဈေး ဖြည့် ${sum.perSqftFilled} · အစားထိုး ${sum.perSqftFixed}`);
  if (sum.skipped) console.log(`     · MMK မဟုတ် (skip) : ${sum.skipped}`);
  if (sum.notComputable) console.log(`     · 1sqft တွက်မရ (ဧရိယာ/ဈေး လွတ်) : ${sum.notComputable}`);

  if (toFix.length) {
    console.log(`\n   ${'id'.padEnd(7)}${'code'.padEnd(13)}${'ဈေးနှုန်း (ကျပ်)'.padEnd(30)}${'1sqft ဈေး (ကျပ်)'.padEnd(28)}လုပ်ဆောင်ချက်`);
    console.log(`   ${'─'.repeat(100)}`);
    for (const p of toFix.slice(0, 40)) {
      const priceTxt = p.from.price === p.to.price ? money(p.to.price) : `${money(p.from.price)} → ${money(p.to.price)}`;
      const perTxt = p.from.price_per_sqft === p.to.price_per_sqft
        ? money(p.to.price_per_sqft)
        : `${money(p.from.price_per_sqft)} → ${money(p.to.price_per_sqft)}`;
      console.log(`   ${String(p.id).padEnd(7)}${String(p.code).padEnd(13)}${priceTxt.padEnd(30)}${perTxt.padEnd(28)}${p.actions.join(', ')}`);
    }
    if (toFix.length > 40) console.log(`   … အခြား ${toFix.length - 40} row (row အားလုံးကို --json ဖြင့် ကြည့်နိုင်)`);
    console.log(`\n   ဥပမာ — #${toFix[0].id} ${String(toFix[0].title).slice(0, 46)}`);
    for (const n of toFix[0].notes) console.log(`      · ${n}`);
  } else {
    console.log('\n   ✅ ပြင်ရန် မရှိပါ — ဈေးနှုန်း/1sqft ဈေး အားလုံး မှန်နေသည်\n');
  }

  if (inconsistent.length) {
    const shown = inconsistent.slice(0, 5).map((p) => `#${p.id} ${p.code}`).join(' · ');
    console.log(`\n   🔎 1sqft ဈေး ကွာဟသည် ${inconsistent.length} row (ကိုယ်တိုင် ထည့်ထားပုံရသည် — **အလိုအလျောက် မပြင်ပါ**):`);
    console.log(`      ${shown}${inconsistent.length > 5 ? ' …' : ''}`);
    console.log(`      စစ်ရန်: SELECT id, code, price, area_value, area_unit, price_per_sqft FROM properties WHERE id IN (${inconsistent.slice(0, 12).map((p) => p.id).join(',')});`);
  }
  if (lowPrice.length) {
    const shown = lowPrice.slice(0, 5).map((p) => `#${p.id} ${p.code} (${lakh(p.to.price)})`).join(' · ');
    console.log(`\n   🔎 ဈေးနှုန်း 10 သိန်းအောက် ${lowPrice.length} row — ဒုတိယ အကြိမ် စစ်ပါ (မှားသွင်းခဲ့နိုင် — **ဈေးနှုန်း ၁ · ထို ဈေးမှ ဆင်းသက်သည့် 1sqft ဈေး ၂ မလုပ်**):`);
    console.log(`      ${shown}${lowPrice.length > 5 ? ' …' : ''}`);
  }
  if (!APPLY && toFix.length) {
    console.log('\n   👉 တကယ် ရေးရန်:  npm run props:repair -- --apply   (backup ဖိုင် အလိုအလျောက် သိမ်းမည်)\n');
  }
}

if (!APPLY) {
  await client.end();
  process.exit(0);
}

// ---------- APPLY ----------
let backupFile = null;
if (BACKUP) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  backupFile = path.join(DATA_DIR, `props-repair-backup-${Date.now()}.json`);
  fs.writeFileSync(backupFile, JSON.stringify({
    createdAt: new Date().toISOString(),
    rules,
    note: 'props-price-repair — မူရင်း တန်ဖိုးများ (--restore ဖြင့် ပြန်ထည့်နိုင်)',
    rows: toFix.map((p) => ({ id: p.id, code: p.code, from: p.from, to: p.to, actions: p.actions })),
  }, null, 2));
}

let updated = 0;
await client.query('BEGIN');
try {
  for (const p of toFix) {
    await client.query(
      `UPDATE properties SET price = $1, price_per_sqft = $2 WHERE id = $3`,
      [p.to.price, p.to.price_per_sqft, p.id]
    );
    updated++;
  }
  await client.query('COMMIT');
} catch (e) {
  await client.query('ROLLBACK');
  console.error(`❌ မအောင်မြင်ပါ (rollback လုပ်ပြီး — ဒေတာ မပြောင်း): ${e.message}`);
  await client.end();
  process.exit(1);
}

if (!AS_JSON) {
  console.log(`\n✅ ပြင်ပြီး — ${updated} row (price + price_per_sqft သာ)`);
  if (backupFile) console.log(`   💾 backup: ${path.relative(process.cwd(), backupFile)}`);
  console.log('   ↻ စစ်ရန်:  npm run props:repair   (ထပ် run လျှင် "ပြင်ရန် မရှိပါ" ဖြစ်ရမည်)\n');
}
await client.end();
