// One-time setup: create database, apply schema, seed admin user + defaults.
// Usage: npm run setup   (edit server/.env first)
// NOTE: schema + admin + defaults seeding lives in lib/ensureSetup.js so the
//       server can also auto-run it at boot when AUTO_SETUP=true (Render free
//       tier does not support preDeployCommand — see index.js).
import pg from 'pg';
import dotenv from 'dotenv';
import { ensureSetup } from './lib/ensureSetup.js';

dotenv.config();

const DATABASE_URL = process.env.DATABASE_URL;
if (!DATABASE_URL) {
  console.error('❌ DATABASE_URL not set. Copy server/.env.example to server/.env and edit it.');
  process.exit(1);
}
if (DATABASE_URL.includes('YOUR_PASSWORD')) {
  console.error('❌ server/.env still has the placeholder password. Open server/.env and put your PostgreSQL password.');
  process.exit(1);
}

const url = new URL(DATABASE_URL);
const dbName = url.pathname.slice(1);
const adminUrl = new URL(DATABASE_URL);
adminUrl.pathname = '/postgres';

// Cloud DB (Render/Supabase/Neon) များအတွက် SSL — server/.env တွင် DB_SSL=true ထည့်ပါ
const SSL = process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : false;

async function main() {
  // 1) try to create target db if missing — cloud DBs (Render/Neon/Supabase) usually
  //    cannot connect to the maintenance 'postgres' DB → skip silently, the DB already exists
  try {
    const adminClient = new pg.Client({ connectionString: adminUrl.toString(), ssl: SSL });
    await adminClient.connect();
    const exists = await adminClient.query('SELECT 1 FROM pg_database WHERE datname = $1', [dbName]);
    if (exists.rowCount === 0) {
      await adminClient.query(`CREATE DATABASE "${dbName}"`);
      console.log(`✅ Database "${dbName}" created`);
    } else {
      console.log(`ℹ️  Database "${dbName}" already exists`);
    }
    await adminClient.end();
  } catch (e) {
    console.warn(`⚠️  Cannot access maintenance DB (${e.message}) — assuming database "${dbName}" already exists (cloud DB?)`);
  }

  // 2) schema + admin + defaults + sample announcements (idempotent)
  await ensureSetup();
  console.log('\n🎉 Setup complete! Start the server with:  npm run dev  (in server/)\n');
}

main().catch((e) => {
  console.error('❌ Setup failed:', e.message);
  if (e.message.includes('password authentication')) {
    console.error('   → The PostgreSQL password in server/.env is wrong.');
  }
  if (e.message.includes('ECONNREFUSED')) {
    console.error('   → PostgreSQL is not running. Start it from Services (postgresql-x64-18).');
  }
  process.exit(1);
});
