// ============================================================
//  🚩 Listing reports — shared query (admin list · ops health check)
// ------------------------------------------------------------
//  ဤ SQL ကို တစ်နေရာတည်းတွင် ထားရခြင်း — `/api/properties/reports` (admin list)
//  နှင့် `/api/admin/db-health` (ops စစ်ဆေးမှု) နှစ်ခုလုံး **အတိအကျ တူညီသော**
//  query ကို သုံးရန် (drift မဖြစ်စေရ — health check က စစ်သည့် query နှင့်
//  တကယ့် route က သုံးသည့် query မတူလျှင် စစ်ဆေးမှု အဓိပ္ပါယ် မရှိတော့ပါ)။
// ============================================================
import { query } from '../db.js';

// status အလိုက် — အသစ်ဆုံးအရင် · summary column များ (property code/title) ပါ
export const REPORT_LIST_SQL = `
  SELECT r.*, p.code AS property_code, p.title AS property_title,
         u.full_name AS reporter_resolved_by
  FROM property_reports r
  JOIN properties p ON p.id = r.property_id
  LEFT JOIN users u ON u.id = r.resolved_by
  WHERE r.status = $1
  ORDER BY r.created_at DESC
  LIMIT $2`;

/**
 * Admin list — status ('open' | 'resolved') အလိုက် report များ (အသစ်ဆုံးအရင်)
 * @param {string} status
 * @param {number} [limit=200]
 */
export async function listPropertyReports(status = 'open', limit = 200) {
  const res = await query(REPORT_LIST_SQL, [status, limit]);
  return res.rows;
}
