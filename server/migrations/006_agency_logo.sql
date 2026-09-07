-- 006 — Company/Agent Logo — Portal Profile Settings မှာ တင်နိုင်ရန်
-- (personal avatar နှင့် သီးသန့် — ကုမ္ပဏီ/အေဂျင်စီ အမှတ်အသား)
ALTER TABLE users ADD COLUMN IF NOT EXISTS agency_logo TEXT DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS agency_logo_data TEXT DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS agency_logo_mime TEXT DEFAULT '';
