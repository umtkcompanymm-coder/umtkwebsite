import pg from 'pg';
// .env ကို process env ထက် ဦးစားပေး load — pool မဆောက်မီ၊ module အစောဆုံးတွင်
// (db.js သည် server တစ်ခုလုံး၏ dependency ဖြစ်၍ env override သည် အားလုံးထက် အရင် ပြေးသည်)
import { loadServerEnv } from './lib/loadEnv.js';

loadServerEnv();

const { Pool, types } = pg;

// 🔢 PostgreSQL NUMERIC/BIGINT → JS number (string မဟုတ်ရန်)
// ------------------------------------------------------------
//  node-postgres က NUMERIC (OID 1700) · BIGINT (OID 20) ကို precision မဆုံးရှုံ့စေရန်
//  **string** အဖြစ် ပြန်ပေးသည် — SUM(price) ကဲ့သို့ ဈေးနှုန်း sum များ အကုန် string ဖြစ်နေသည်။
//  ၎င်းကြောင့် recharts (client) ၏ Y-axis `auto` domain တွက်ချက်မှု (lodash max — string ကို
//  lexicographic နှိုင်းယှဉ်) မှားပြီး “4000000000” > “18550000000” ဖြစ်ကာ axis က ဈေးကြီးသော
//  လ (ဥပမာ 185,500 သိန်း) ကို ချန်ထားခဲ့ — “ရောင်းရငွေ line ထောင်တက်သွားရင် မမြင်ရ” bug။
//  ဒေတာ ပမာဏများသည် MMK ဈေးနှုန်းများသာဖြစ်၍ float64 (9e15 အထိ အတိအကျ) လုံလောက်သည်။
types.setTypeParser(1700, (v) => (v === null ? null : Number(v))); // numeric
types.setTypeParser(20, (v) => (v === null ? null : Number(v)));   // bigint/int8

// 🔧 DATABASE_URL ထဲတွင် password ၌ `@` (သို့) အခြား special character ပါလျှင် —
// pg library ၏ connectionString parser က URL-encoded (%40) ကို မှန်ကန်စွာ မဖြေနိုင်ပါ
// (SASL: SCRAM-SERVER-FIRST-MESSAGE: client password must be a string error)
// ထို့ကြောင့် connection string ကို ကိုယ်တိုင် parse ပြီး password ကို decode လုပ်ပေးသည်
function parseDbUrl(url) {
  if (!url) return null;
  const m = url.match(/^postgres(ql)?:\/\/([^:]+):([^@]+)@([^:]+):(\d+)\/(.+)$/);
  if (!m) return null;
  return {
    user: decodeURIComponent(m[2]),
    password: decodeURIComponent(m[3]),
    host: m[4],
    port: parseInt(m[5], 10),
    database: m[6],
  };
}

const dbUrl = parseDbUrl(process.env.DATABASE_URL);

// Cloud DB (Supabase/Neon) များသည် SSL လိုအပ်သည် — server/.env တွင် DB_SSL=true ထည့်ပါ
// (local PostgreSQL အတွက် DB_SSL မထည့်ဘဲ ယခင်အတိုင်း ဆက်သုံးနိုင်သည်)
export const pool = dbUrl
  ? new Pool({
      ...dbUrl,
      ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : false,
      max: 10,
      idleTimeoutMillis: 30000,
    })
  : new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : false,
      max: 10,
      idleTimeoutMillis: 30000,
    });

pool.on('error', (err) => {
  console.error('[db] unexpected pool error', err.message);
});

/**
 * SQL query ကို parameter binding ဖြင့် လုပ်ဆောင်သည်
 * @param {string} text — SQL query ($1, $2 … placeholder)
 * @param {Array<unknown>} [params] — bound parameters
 * @returns {Promise<import('pg').QueryResult>}
 */
export async function query(text, params) {
  const res = await pool.query(text, params);
  return res;
}

/**
 * Query တစ်ခုမှ ပထမဆုံး row သာ ပြန် (မရှိလျှင် undefined)
 * @param {string} text — SQL query
 * @param {Array<unknown>} [params] — bound parameters
 * @returns {Promise<Record<string, any> | undefined>}
 */
export async function q1(text, params) {
  const res = await query(text, params);
  return res.rows[0];
}
