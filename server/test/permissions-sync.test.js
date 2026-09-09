// ============================================================
//  H-3 — Permission catalog sync check
//  Client နှင့် Server နှစ်ဖက်စလုံးသည် shared/permissions-catalog.js မှသာ
//  catalog ကို ရယူရမည်။ တစ်ဖက်ဖက်က ကိုယ်ပိုင်စာရင်း ထပ်ထည့်/ပြင်လျှင် fail ဖြစ်သည်။
// ============================================================
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

describe('H-3 — permission catalog sync (shared ↔ server ↔ client)', () => {
  it('server re-export matches the shared catalog exactly', async () => {
    const shared = await import('../../shared/permissions-catalog.js');
    const server = await import('../src/lib/permissions.js');
    assert.deepEqual(server.PERMISSION_GROUPS, shared.PERMISSION_GROUPS, 'server PERMISSION_GROUPS drifted from shared');
    assert.deepEqual(server.ALL_PERMS, shared.ALL_PERMS, 'server ALL_PERMS drifted from shared');
    assert.deepEqual(server.ADMIN_ONLY_PERMS, shared.ADMIN_ONLY_PERMS, 'server ADMIN_ONLY_PERMS drifted from shared');
  });

  it('client re-export matches the shared catalog exactly', async () => {
    const shared = await import('../../shared/permissions-catalog.js');
    const client = await import('../../client/src/lib/permissions.js');
    assert.deepEqual(client.PERMISSION_GROUPS, shared.PERMISSION_GROUPS, 'client PERMISSION_GROUPS drifted from shared');
    assert.deepEqual(client.ALL_PERMS, shared.ALL_PERMS, 'client ALL_PERMS drifted from shared');
    assert.deepEqual(client.ADMIN_ONLY_PERMS, shared.ADMIN_ONLY_PERMS, 'client ADMIN_ONLY_PERMS drifted from shared');
  });

  it('catalog is internally consistent (derived lists + unique keys)', async () => {
    const shared = await import('../../shared/permissions-catalog.js');
    const flat = shared.PERMISSION_GROUPS.flatMap((g) => g.perms);
    const keys = flat.map((p) => p.key);
    assert.deepEqual(shared.ALL_PERMS, keys, 'ALL_PERMS must equal the flattened catalog keys');
    assert.deepEqual(shared.ADMIN_ONLY_PERMS, keys.filter((p) => p.endsWith('.delete')), 'ADMIN_ONLY_PERMS must be all *.delete keys');
    assert.equal(new Set(keys).size, keys.length, 'permission keys must be unique');
    for (const p of flat) assert.ok(p.label, `missing label for ${p.key}`);
  });
});