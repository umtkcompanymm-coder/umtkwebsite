-- 045 rollback — ဖျက်ထားသော ၆ index ကို ပြန်ထည့်သည် (rollback လိုမှသာ)
CREATE INDEX IF NOT EXISTS idx_properties_active ON properties (is_active);
CREATE INDEX IF NOT EXISTS idx_properties_status ON properties (status);
CREATE INDEX IF NOT EXISTS idx_properties_facets ON properties (is_active, status, township, region, ward_village) WHERE is_active;
CREATE INDEX IF NOT EXISTS idx_properties_street ON properties (street);
CREATE INDEX IF NOT EXISTS idx_properties_township ON properties (township);
CREATE INDEX IF NOT EXISTS idx_properties_region ON properties (region);
