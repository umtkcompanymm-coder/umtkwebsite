import { q1 } from '../db.js';

// Configurable prefix for auto-generated property codes (e.g. "PR" → PR-0001).
// Falls back to "PR" when the setting is missing or blank.
export async function getCodePrefix() {
  const row = await q1(`SELECT value FROM settings WHERE key = 'code_prefix'`);
  const v = String(row?.value || '').trim();
  return v || 'PR';
}

export function formatPropertyCode(prefix, id) {
  return `${prefix}-${String(id).padStart(4, '0')}`;
}
