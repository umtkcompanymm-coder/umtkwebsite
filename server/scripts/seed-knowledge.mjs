// Existing-DB backfill — ရှိပြီးသား database ထဲက knowledge articles များကို
// category ဖြည့်ပေးရန် (schema column အသစ် ထည့်ပြီး sample articles များကို
// KNOWLEDGE_ARTICLES မှ category နှင့် ကိုက်ညီအောင် update လုပ်သည်)
// Run: node scripts/seed-knowledge.mjs
import { pool } from '../src/db.js';
import { KNOWLEDGE_ARTICLES } from '../src/lib/knowledgeSamples.js';

async function main() {
  // 1) columns ရှိကြောင်း သေချာစေသည် (idempotent)
  await pool.query(`ALTER TABLE knowledge ADD COLUMN IF NOT EXISTS category TEXT NOT NULL DEFAULT ''`);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_knowledge_category ON knowledge (category)`);
  await pool.query(`ALTER TABLE knowledge ADD COLUMN IF NOT EXISTS pinned BOOLEAN NOT NULL DEFAULT false`);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_knowledge_pinned ON knowledge (pinned, created_at DESC)`);
  await pool.query(`ALTER TABLE knowledge ADD COLUMN IF NOT EXISTS cover_emoji TEXT NOT NULL DEFAULT ''`);
  await pool.query(`ALTER TABLE knowledge ADD COLUMN IF NOT EXISTS cover_color TEXT NOT NULL DEFAULT ''`);

  // 2) sample articles (title ကိုက်ညီသူများ) ကို category ဖြည့်သည် —
  //    user ကိုယ်တိုင် ရေးထားပြီး category မရွေးရသေးသော ဆောင်းပါးများကို မထိပါ
  let updated = 0;
  for (const a of KNOWLEDGE_ARTICLES) {
    const res = await pool.query(
      `UPDATE knowledge SET category = $1 WHERE title = $2 AND category = ''`,
      [a.category || '', a.title]
    );
    updated += res.rowCount || 0;
  }

  // 3) sample articles ကို pinned သတ်မှတ်သည် (sample များတွင် pinned: true ရှိသူ)
  let pinned = 0;
  for (const a of KNOWLEDGE_ARTICLES.filter((x) => x.pinned)) {
    const res = await pool.query(
      `UPDATE knowledge SET pinned = true WHERE title = $1 AND NOT pinned`,
      [a.title]
    );
    pinned += res.rowCount || 0;
  }

  // 4) sample articles အတွက် cover (emoji + အရောင်) ဖြည့်သည် — cover မရွေးရသေးသူများသာ
  let covers = 0;
  for (const a of KNOWLEDGE_ARTICLES.filter((x) => x.cover_emoji)) {
    const res = await pool.query(
      `UPDATE knowledge SET cover_emoji = $1, cover_color = $2 WHERE title = $3 AND cover_emoji = ''`,
      [a.cover_emoji, a.cover_color || '', a.title]
    );
    covers += res.rowCount || 0;
  }
  console.log(`✅ ${updated} sample knowledge articles categorized · ${pinned} pinned · ${covers} covers (${KNOWLEDGE_ARTICLES.length} sample titles)`);
  await pool.end();
  process.exit(0);
}

main().catch((e) => {
  console.error('❌ Failed:', e.message);
  process.exit(1);
});
