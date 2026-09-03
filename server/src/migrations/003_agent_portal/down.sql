-- Agent Portal rollback
DROP INDEX IF EXISTS idx_properties_owner_user;
ALTER TABLE properties DROP COLUMN IF EXISTS owner_user_id;
ALTER TABLE users DROP COLUMN IF EXISTS listing_limit;
ALTER TABLE users DROP COLUMN IF EXISTS agency_name;
DROP TABLE IF EXISTS wanted_listings CASCADE;
DROP TABLE IF EXISTS property_reports CASCADE;
ALTER TABLE properties DROP COLUMN IF EXISTS featured_until;