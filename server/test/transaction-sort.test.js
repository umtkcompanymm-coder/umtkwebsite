// ============================================================
//  🔐 C-1 regression — transactions sort allowlist (2026-12-15)
// ------------------------------------------------------------
//  Audit C-1: `GET /api/transactions?sort=...` ကို
//  `ORDER BY t.${sort}` ဖြင့် တိုက်ရိုက် interpolate လုပ်ခဲ့သည် —
//  SQL injection ဖြစ်နိုင်သည်။
//
//  Fix: server-side allowlist (`src/lib/transactionSort.js`) မှ
//  constant column ကိုသာ ရွေးပြီး၊ invalid value သည် safe default
//  (`deal_date`) သို့ fallback လုပ်သည်။ Direction သည် ASC/DESC သာ။
//
//  ℹ️ ဤဖိုင်သည် pure helper ကိုသာ unit test လုပ်သည် (DB မလို) —
//     DB integration အပြုအမူကို `transactions-group.test.js` က ဆက်စစ်သည်။
//
//  Run: cd server && node --test test/transaction-sort.test.js
// ============================================================
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  TRANSACTION_SORT_COLUMNS,
  DEFAULT_TRANSACTION_SORT,
  resolveTransactionSort,
} from '../src/lib/transactionSort.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROUTE_PATH = path.join(__dirname, '..', 'src', 'routes', 'transactions.js');

describe('🔐 C-1 — transactions sort allowlist', () => {
  it('ခွင့်ပြုထားသော sort column တိုင်းကို အတည်ပြု၍ ပြန်ပေးသည်', () => {
    for (const col of TRANSACTION_SORT_COLUMNS) {
      assert.deepEqual(resolveTransactionSort(col, 'desc'), { sortCol: col, dirSql: 'DESC' });
      assert.deepEqual(resolveTransactionSort(col, 'asc'), { sortCol: col, dirSql: 'ASC' });
    }
  });

  it('ယခင် client သုံးသော default (deal_date desc) ကို မပြောင်းပါ', () => {
    assert.deepEqual(resolveTransactionSort('deal_date', 'desc'), { sortCol: 'deal_date', dirSql: 'DESC' });
    assert.deepEqual(resolveTransactionSort(undefined, undefined), { sortCol: 'deal_date', dirSql: 'DESC' });
    assert.deepEqual(resolveTransactionSort('', ''), { sortCol: 'deal_date', dirSql: 'DESC' });
  });

  it('SQL injection ကြိုးစားမှုများကို safe default သို့ fallback လုပ်သည်', () => {
    const payloads = [
      '(CASE WHEN (SELECT 1)=1 THEN deal_date ELSE price END)',
      'deal_date DESC; DROP TABLE transactions; --',
      'deal_date, (SELECT pg_sleep(5))',
      'id DESC NULLS LAST; SELECT pg_sleep(5)',
      'price/**/',
      'DEAL_DATE',
      't.deal_date',
      'deal_date ',
      'nonexistent_column',
      123,
      null,
      ['deal_date'],
      { toString: () => 'deal_date' },
    ];
    for (const p of payloads) {
      const r = resolveTransactionSort(p, 'desc');
      assert.equal(r.sortCol, DEFAULT_TRANSACTION_SORT, `payload ${JSON.stringify(p)} → default`);
      assert.ok(TRANSACTION_SORT_COLUMNS.includes(r.sortCol), 'result must be an allowed constant');
    }
  });

  it('dir — ASC/DESC သာ ခွင့်ပြုပြီး အခြားတန်ဖိုး → DESC default', () => {
    assert.equal(resolveTransactionSort('price', 'asc').dirSql, 'ASC');
    assert.equal(resolveTransactionSort('price', 'ASC').dirSql, 'ASC');
    assert.equal(resolveTransactionSort('price', 'desc').dirSql, 'DESC');
    assert.equal(resolveTransactionSort('price', 'DESC').dirSql, 'DESC');
    // injection အပါအဝင် အခြားအားလုံး → DESC (default — whitelist မဟုတ်လျှင် DESC)
    for (const d of ['asc; DROP TABLE transactions', 'ascending', '', undefined, null, 1, ['asc']]) {
      assert.equal(resolveTransactionSort('price', d).dirSql, 'DESC', `dir=${JSON.stringify(d)}`);
    }
  });

  it('route ဖိုင်တွင် user input တိုက်ရိုက် interpolate မလုပ်တော့ကြောင်း စစ်သည်', () => {
    const src = fs.readFileSync(ROUTE_PATH, 'utf8');
    assert.ok(!src.includes('ORDER BY t.${sort}'), 'raw ${sort} must not appear in ORDER BY');
    assert.ok(src.includes('ORDER BY t.${sortCol}'), 'allowlisted ${sortCol} must be used');
    assert.ok(src.includes("from '../lib/transactionSort.js'"), 'route must use transactionSort helper');
  });
});
