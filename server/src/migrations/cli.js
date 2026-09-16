// ============================================================
//  Migration CLI — run from command line
// ============================================================
// Usage:
//   node src/migrations/cli.js migrate     — apply all pending migrations
//   node src/migrations/cli.js rollback    — rollback last migration
//   node src/migrations/cli.js status      — show migration status
//   node src/migrations/cli.js stamp <ver> — mark a version as applied (for existing DBs)
// ============================================================

import { pool } from '../db.js';
import { runMigrations, rollbackLast, getMigrationStatus, stampMigration } from './runner.js';
import { loadServerEnv } from '../lib/loadEnv.js';

// .env ကို process env ထက် ဦးစားပေး load (idempotent — ../db.js ကလည်း ခေါ်ပြီးသား)
loadServerEnv();

const [,, command, ...args] = process.argv;

async function main() {
  try {
    switch (command) {
      case 'migrate': {
        const result = await runMigrations(pool);
        console.log(`\nResult: ${result.applied} applied, ${result.skipped} already applied`);
        break;
      }
      case 'rollback': {
        const count = parseInt(args[0] || '1', 10);
        await rollbackLast(pool, count);
        break;
      }
      case 'status': {
        const { all } = await getMigrationStatus(pool);
        console.log('\n📦 Migration Status:\n');
        for (const m of all) {
          const icon = m.status === 'applied' ? '✅' : '⏳';
          const date = m.applied_at ? ` (${new Date(m.applied_at).toLocaleString()})` : '';
          console.log(`  ${icon} ${m.version} ${m.name}${date}`);
        }
        const applied = all.filter((m) => m.status === 'applied').length;
        const pending = all.filter((m) => m.status === 'pending').length;
        console.log(`\n  ${applied} applied, ${pending} pending`);
        break;
      }
      case 'stamp': {
        const version = args[0];
        if (!version) {
          console.error('Usage: node src/migrations/cli.js stamp <version>');
          process.exit(1);
        }
        await stampMigration(pool, version);
        break;
      }
      default:
        console.log(`
📦 DB Migration CLI

Usage:
  node src/migrations/cli.js migrate       Apply all pending migrations
  node src/migrations/cli.js rollback [N]  Rollback last N migrations (default: 1)
  node src/migrations/cli.js status        Show migration status
  node src/migrations/cli.js stamp <ver>   Mark version as applied (for existing DBs)
        `);
    }
  } catch (e) {
    console.error(`\n❌ Error: ${e.message}`);
    process.exit(1);
  } finally {
    await pool.end();
  }
}

main();
