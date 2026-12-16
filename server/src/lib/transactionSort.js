// 🔐 C-1 (2026-12-15) — transactions sort allowlist
// ------------------------------------------------------------
//  User-supplied `sort` ကို SQL `ORDER BY t.<column>` ထဲ တိုက်ရိုက်
//  interpolate လုပ်ခြင်းသည် SQL injection ဖြစ်သည်။ Column identifier
//  နှင့် ASC/DESC keyword ကို parameter binding လုပ်၍မရသောကြောင့်
//  ဤ pure helper သည် server-side allowlist မှ constant တစ်ခုကိုသာ
//  ရွေးပေးပြီး၊ allowlist ထဲမပါလျှင် safe default သို့ fallback လုပ်သည်။
export const TRANSACTION_SORT_COLUMNS = Object.freeze([
  'deal_date', 'created_at', 'price', 'commission', 'commission_pct',
  'kind', 'status', 'id', 'property_id', 'client_id',
]);

export const DEFAULT_TRANSACTION_SORT = 'deal_date';

export function resolveTransactionSort(sort, dir) {
  const sortCol = TRANSACTION_SORT_COLUMNS.includes(sort) ? sort : DEFAULT_TRANSACTION_SORT;
  // string မဟုတ်လျှင် (array/object duplicate query param) DESC default — ASC/DESC constant သာ SQL ထဲဝင်သည်
  const dirSql = typeof dir === 'string' && dir.toLowerCase() === 'asc' ? 'ASC' : 'DESC';
  return { sortCol, dirSql };
}
