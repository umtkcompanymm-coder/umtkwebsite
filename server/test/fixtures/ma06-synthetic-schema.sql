-- ============================================================
-- MA-06 Phase 6E — minimal synthetic schema + synthetic seed
-- ------------------------------------------------------------
-- SAFETY:
--   · Synthetic data ONLY. No production rows, credentials, or secrets.
--   · Intended ONLY for a newly created, isolated localhost PostgreSQL
--     instance/database (never production, never an existing DATABASE_URL).
--   · No DROP / TRUNCATE / DELETE. Safe to load into an empty synthetic DB.
--   · Covers ONLY the approved read-only smoke endpoints:
--       GET /api/health            (SELECT 1)
--       GET /api/public/properties (properties + property_media + locations)
--       global ipBanGuard          (ip_bans)
--     plus the boot-time read-only settings queries.
--   · Missing tables/routes are expected to fail; this is NOT the full schema
--     and must never be used as a migration substitute.
-- ============================================================

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL DEFAULT '',
  i18n JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS properties (
  id SERIAL PRIMARY KEY,
  code TEXT UNIQUE,
  title TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'land',
  status TEXT NOT NULL DEFAULT 'available',
  purpose TEXT NOT NULL DEFAULT 'sale',
  price NUMERIC(15,2),
  rent_price NUMERIC(15,2),
  currency TEXT NOT NULL DEFAULT 'MMK',
  area_value NUMERIC(14,4),
  area_unit TEXT DEFAULT 'acres',
  area_computed NUMERIC(14,4),
  area_computed_unit TEXT DEFAULT 'acres',
  description TEXT,
  address TEXT,
  township TEXT DEFAULT '',
  region TEXT DEFAULT '',
  latitude DOUBLE PRECISION,
  longitude DOUBLE PRECISION,
  google_map_url TEXT DEFAULT '',
  polygon JSONB,
  polygon_area_acres NUMERIC(14,6),
  polygon_area_sqft NUMERIC(14,4),
  polygon_area_sqm NUMERIC(14,4),
  bedrooms INTEGER,
  bathrooms INTEGER,
  floors INTEGER,
  facing TEXT DEFAULT '',
  building_name TEXT DEFAULT '',
  ward_village TEXT DEFAULT '',
  street TEXT DEFAULT '',
  lot_no TEXT DEFAULT '',
  parcel_no TEXT DEFAULT '',
  land_type TEXT DEFAULT '',
  doc_type TEXT DEFAULT '',
  owner_status TEXT DEFAULT '',
  dim_length NUMERIC(14,4),
  dim_width NUMERIC(14,4),
  frontage_ft NUMERIC(14,4),
  price_per_sqft NUMERIC(15,2),
  tags TEXT[] DEFAULT '{}',
  features JSONB,
  entry_date DATE,
  fb_url TEXT DEFAULT '',
  tiktok_url TEXT DEFAULT '',
  youtube_url TEXT DEFAULT '',
  instagram_url TEXT DEFAULT '',
  linkedin_url TEXT DEFAULT '',
  x_url TEXT DEFAULT '',
  views INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT true,
  owner_user_id INTEGER,
  featured_until TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  project_status TEXT DEFAULT '',
  payment_plan TEXT DEFAULT '',
  i18n JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS property_media (
  id SERIAL PRIMARY KEY,
  property_id INTEGER NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  kind TEXT NOT NULL DEFAULT 'photo',
  filename TEXT NOT NULL,
  original_name TEXT NOT NULL DEFAULT '',
  mime TEXT DEFAULT '',
  size BIGINT DEFAULT 0,
  caption TEXT DEFAULT '',
  is_cover BOOLEAN NOT NULL DEFAULT false,
  cover_pos TEXT NOT NULL DEFAULT '50% 50%',
  cover_zoom NUMERIC(4,2) NOT NULL DEFAULT 1,
  data TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS locations (
  id SERIAL PRIMARY KEY,
  region TEXT NOT NULL DEFAULT '',
  township TEXT NOT NULL DEFAULT '',
  ward TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (region, township, ward)
);

CREATE TABLE IF NOT EXISTS ip_bans (
  id SERIAL PRIMARY KEY,
  ip TEXT NOT NULL UNIQUE,
  note TEXT NOT NULL DEFAULT '',
  created_by INTEGER,
  created_by_name TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ
);

-- Synthetic seed (no production data).
INSERT INTO settings (key, value)
VALUES ('company_name', 'MA-06 Synthetic Validation')
ON CONFLICT (key) DO NOTHING;

INSERT INTO properties (code, title, type, status, purpose, price, currency, township, region, description, tags, is_active)
VALUES (
  'MA06-SYNTH-0001',
  'MA-06 Synthetic Validation Listing',
  'land',
  'available',
  'sale',
  1,
  'MMK',
  'Synthetic Township',
  'Synthetic Region',
  'Synthetic fixture row for MA-06 read-only smoke validation only.',
  ARRAY[]::text[],
  true
)
ON CONFLICT (code) DO NOTHING;

INSERT INTO locations (region, township, ward)
VALUES ('Synthetic Region', 'Synthetic Township', 'Synthetic Ward')
ON CONFLICT (region, township, ward) DO NOTHING;
