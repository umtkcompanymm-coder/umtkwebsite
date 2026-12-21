import pg from 'pg';
// .env ကို process env ထက် ဦးစားပေး load — pool မဆောက်မီ၊ module အစောဆုံးတွင်
// (db.js သည် server တစ်ခုလုံး၏ dependency ဖြစ်၍ env override သည် အားလုံးထက် အရင် ပြေးသည်)
import { loadServerEnv } from './lib/loadEnv.js';
import { createReadRouter } from './lib/readReplica.js';

loadServerEnv();

const { Pool, types, Client } = pg;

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

// 🔧 Pool tuning — env ဖြင့် ချိန်ညှိနိုင် (ကုဒ် မ ပြင်ဘဲ)
//  · PG_POOL_MAX               — တစ်ချိန်တည်း connection အများဆုံး (default 20 · ယခင် hardcode 10)
//      ⚠️ PostgreSQL ၏ max_connections ထက် နည်းရမည် (default PG = 100)
//  · PG_IDLE_TIMEOUT_MS        — idle connection ဖြတ်ချိန် (default 30000)
//  · PG_CONNECTION_TIMEOUT_MS  — connection ရရန် အများဆုံး စောင့်ချိန် (default 10000)
//  · PG_STATEMENT_TIMEOUT_MS   — query တစ်ခု အများဆုံး ကြာချိန် (default 0 = မ သတ်မှတ် —
//      ရှည်သော report/backup query များ မ ကျစေရ)
const intEnv = (key, dflt) => {
  const n = parseInt(process.env[key] || '', 10);
  return Number.isFinite(n) && n >= 0 ? n : dflt;
};
export const POOL_MAX = Math.max(1, intEnv('PG_POOL_MAX', 20));
const POOL_OPTS = {
  max: POOL_MAX,
  idleTimeoutMillis: intEnv('PG_IDLE_TIMEOUT_MS', 30000),
  connectionTimeoutMillis: intEnv('PG_CONNECTION_TIMEOUT_MS', 10000),
};
export const STMT_TIMEOUT = intEnv('PG_STATEMENT_TIMEOUT_MS', 0);
if (STMT_TIMEOUT > 0) POOL_OPTS.statement_timeout = STMT_TIMEOUT;

// Cloud DB (Supabase/Neon) များသည် SSL လိုအပ်သည် — server/.env တွင် DB_SSL=true ထည့်ပါ
// (local PostgreSQL အတွက် DB_SSL မထည့်ဘဲ ယခင်အတိုင်း ဆက်သုံးနိုင်သည်)
// 🔐 2026-12-12 (audit P1) — certificate စစ်ဆေးမှုကို ပုံမှန်အားဖြင့် ဖွင့်ထားသည်
// (`lib/dbSsl.js` — DB_SSL_INSECURE=1 ကိုယ်တိုင် ဖွင့်မှသာ ပိတ်သည်)
import { pgSslOptions, describePgSslMode } from './lib/dbSsl.js';
export const DB_SSL_OPTS = pgSslOptions();

/**
 * Standalone (non-pooled) PostgreSQL connection config.
 * Used for long-held session locks (for example backup restore advisory lock)
 * so the lock session is never returned to the shared pool by mistake.
 */
export function createStandaloneClientConfig() {
  const url = parseDbUrl(process.env.DATABASE_URL);
  const statementTimeout = STMT_TIMEOUT > 0 ? { statement_timeout: STMT_TIMEOUT } : {};
  if (url) {
    return {
      ...url,
      ssl: DB_SSL_OPTS,
      connectionTimeoutMillis: POOL_OPTS.connectionTimeoutMillis,
      ...statementTimeout,
    };
  }
  return {
    connectionString: process.env.DATABASE_URL,
    ssl: DB_SSL_OPTS,
    connectionTimeoutMillis: POOL_OPTS.connectionTimeoutMillis,
    ...statementTimeout,
  };
}

export function createStandaloneClient() {
  return new Client(createStandaloneClientConfig());
}

export const pool = dbUrl
  ? new Pool({
      ...dbUrl,
      ssl: DB_SSL_OPTS,
      ...POOL_OPTS,
    })
  : new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: DB_SSL_OPTS,
      ...POOL_OPTS,
    });

// ============================================================
//  🔁 Read replica (opt-in) — `DATABASE_REPLICA_URL`
// ------------------------------------------------------------
//  မ ထားလျှင် **လုံးဝ ဘာ မ ပြောင်း** (replicaPool = null ⇒ readQuery = primary)။
//  ထားလျှင် `readQuery` / `readQ1` က SELECT (lock မ ပါ) ကို replica သို့ ပို့သည် —
//  `query` / `q1` ကမူ ယခင်အတိုင်း primary (ရေးမှု + “ရေးပြီးချင်း ဖတ်” လမ်းကြောင်း)။
//  · `READ_REPLICA=0`  — URL ရှိပါလျက် တမင် ပိတ် (rollback · ကုဒ် မ ပြင်ဘဲ)
//  · `PG_REPLICA_POOL_MAX` — replica connection အများဆုံး (default 10)
//  ⚠️ replica lag — သိမ်းပြီးချင်း ပြန်ဖတ်သည့် နေရာတွင် `readQuery` မ သုံးရ (readReplica.js ထိပ်)
// ============================================================
const replicaUrl = process.env.READ_REPLICA === '0' ? null : parseDbUrl(process.env.DATABASE_REPLICA_URL);
export const replicaPool = replicaUrl
  ? new Pool({
      ...replicaUrl,
      ssl: DB_SSL_OPTS,
      ...POOL_OPTS,
      max: Math.max(1, intEnv('PG_REPLICA_POOL_MAX', 10)),
    })
  : null;

const readRouter = createReadRouter({ primary: pool, replica: replicaPool });
/** SELECT ကို replica (ရှိလျှင်) ဖြင့် — မ ရှိလျှင် primary အတိုင်း */
export const readQuery = readRouter.query;
/** `readQuery` ၏ ပထမဆုံး row */
export const readQ1 = readRouter.q1;
/** လက်ရှိ mode + ကိန်း (`/api/health` ကဲ့သို့ စစ်ဆေးရန်) */
export const readReplicaInfo = readRouter.info;

if (replicaPool) {
  replicaPool.on('error', (err) => console.error('[db] replica pool error', err.message));
  // 📌 scripts/test များက `pool.end()` ကိုသာ ခေါ်သည် — replica pool ကို လည်း တွဲပိတ်ရန်
  // (မဟုတ်လျှင် replica connection ရှိနေပါက process မ ကုန်နိုင်)
  const endPrimary = pool.end.bind(pool);
  pool.end = async (...a) => {
    await Promise.allSettled([endPrimary(...a), replicaPool.end()]);
  };
}

// boot log — ဘယ် တန်ဖိုးဖြင့် ချိတ်ထားသည် (လျှို့ဝှက် တန်ဖိုး မ ပါ)
console.log(
  `[db] pool max=${POOL_MAX} idle=${POOL_OPTS.idleTimeoutMillis}ms` +
  ` connTimeout=${POOL_OPTS.connectionTimeoutMillis}ms` +
  (STMT_TIMEOUT > 0 ? ` statement_timeout=${STMT_TIMEOUT}ms` : '')
);

console.log(`[db] read replica: ${replicaPool ? `on (pool max=${intEnv('PG_REPLICA_POOL_MAX', 10)})` : 'off — SELECT အားလုံး primary'}`);
console.log(`[db] ssl: ${describePgSslMode(DB_SSL_OPTS)}`);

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
