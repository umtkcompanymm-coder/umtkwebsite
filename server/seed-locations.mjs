import dotenv from 'dotenv';
dotenv.config();
import pg from 'pg';

const c = new pg.Client({ connectionString: process.env.DATABASE_URL });
await c.connect();
const seed = [
  ['ရန်ကုန်', 'ဗဟန်း', 'အမှတ်(၁)ရပ်ကွက်'],
  ['ရန်ကုန်', 'ဗဟန်း', 'အမှတ်(၂)ရပ်ကွက်'],
  ['ရန်ကုန်', 'မရမ်းကုန်း', 'အမှတ်(၁)ရပ်ကွက်'],
  ['ရန်ကုန်', 'ဒဂုံမြို့သစ်မြောက်ပိုင်း', ''],
  ['မန္တလေး', 'ချမ်းမြသာစည်', 'အမှတ်(၁)ရပ်ကွက်'],
  ['မန္တလေး', 'ချမ်းမြသာစည်', 'အမှတ်(၂)ရပ်ကွက်'],
  ['မန္တလေး', 'အောင်မြေသာဇံ', ''],
];
for (const [region, township, ward] of seed) {
  await c.query('INSERT INTO locations (region, township, ward) VALUES ($1,$2,$3)', [region, township, ward]);
}
const r = await c.query('SELECT COUNT(*)::int AS n FROM locations');
console.log('seeded, total rows:', r.rows[0].n);
await c.end();
