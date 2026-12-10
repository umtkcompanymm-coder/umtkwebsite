# Runbook — Production EXPLAIN (ANALYZE, BUFFERS) စစ်ရန်

> **ရည်ရွယ်ချက်** — migration 045 (အပိုသော `properties` index ၆ ခုကို ဖျက်ခြင်း) ပြီးနောက်
> production query plans များ regression ရှိမရှိကို `EXPLAIN (ANALYZE, BUFFERS)` ဖြင့် စစ်ရန်။
>
> **သတိထားရန်** — ဤ runbook ရှိ အမိန့်အားလုံးမှာ **read-only** ဖြစ်သည် (SELECT-only)။
> ဒေတာကို မ ပြောင်း။ သို့သော်လည်း `ANALYZE` သည် တကယ် run လုပ်ပြီး အချိန်ယူသည် —
> production traffic နည်းချိန် (ညဘက်) တွင် run ပါ။ DB ခွင့်ပြုချက်ကိုလည်း လိုအပ်သည်။

## ၁။ ကြိုတင် ပြင်ဆင်ရန်

```bash
# production server (sudo) တွင်
cd /opt/realestate
# .env မှ DATABASE_URL ကို ရယူရန် (ဖော်ပြဖို့ မဟုတ်ပါ — shell session အတွင်းသာ)
set -a; . ./server/.env; set +a
echo "$DATABASE_URL" | sed 's/:.*@/:***@/'   # host/db အမည်သာ စစ်ရန်
```

`psql` လိုအပ်သည်။ မရှိလျှင် `apt-get install -y postgresql-client` (သို့) Docker ဖြင့်
`docker run --rm -it postgres:16 psql "$DATABASE_URL"`။

## ၂။ EXPLAIN queries (မူရင်း ကုဒ်မှ တိုက်ရိုက် ထုတ်ယူထားသည်)

### 2.1 အဓိကစာရင်း — featured / non-featured (public listing)

```sql
-- featured အစု (routes/public/listings.js pageRows FEAT branch)
EXPLAIN (ANALYZE, BUFFERS)
SELECT p.id, p.code, p.title, p.type, p.status, p.purpose, p.price, p.rent_price, p.currency,
       p.land_type, p.doc_type, p.area_value, p.area_unit, p.township, p.region, p.address,
       p.ward_village, p.description, p.bedrooms, p.bathrooms, p.floors, p.facing,
       p.latitude, p.longitude, p.polygon, p.polygon_area_acres, p.polygon_area_sqft,
       p.tags, p.views, p.updated_at, p.created_at, p.project_status, p.payment_plan,
       p.featured_until, p.i18n
FROM properties p
WHERE p.is_active = true AND p.status = 'available'
  AND p.featured_until IS NOT NULL AND p.featured_until > now()
ORDER BY p.created_at DESC, p.id DESC LIMIT 12 OFFSET 0;

-- non-featured အစု
EXPLAIN (ANALYZE, BUFFERS)
SELECT p.id, p.code, p.title, p.type, p.status, p.purpose, p.price, p.rent_price, p.currency,
       p.land_type, p.doc_type, p.area_value, p.area_unit, p.township, p.region, p.address,
       p.ward_village, p.description, p.bedrooms, p.bathrooms, p.floors, p.facing,
       p.latitude, p.longitude, p.polygon, p.polygon_area_acres, p.polygon_area_sqft,
       p.tags, p.views, p.updated_at, p.created_at, p.project_status, p.payment_plan,
       p.featured_until, p.i18n
FROM properties p
WHERE p.is_active = true AND p.status = 'available'
  AND (p.featured_until IS NULL OR p.featured_until <= now())
ORDER BY p.created_at DESC, p.id DESC LIMIT 12 OFFSET 0;
```

မျှောင့်လင့်ချက် — `idx_properties_featured` (featured) / `idx_properties_list` (non-featured) ကို သုံးရမည်။
`Seq Scan` ဖြစ်လျှင် 045 regression ဖြစ်သည်။

### 2.2 COUNT (total)

```sql
EXPLAIN (ANALYZE, BUFFERS)
SELECT COUNT(*)::int AS n FROM properties p
WHERE p.is_active = true AND p.status = 'available';
```

မှတ်ချက် — count ကို ၃၀ စက္ကန့် result cache (`memoQuery count:`) ဖြင့် ဖုံးထားသည်
(`routes/public/listings.js`)။ Seq Scan ဖြစ်သော်လည်း cache ကြောင့် user-visible effect မ ရှိပါ။

### 2.3 Facet queries (townships / regions / wards / region×township)

```sql
-- townships facet
EXPLAIN (ANALYZE, BUFFERS)
SELECT DISTINCT township FROM (
     SELECT township FROM properties WHERE is_active=true AND township <> '' AND status='available'
     UNION
     SELECT township FROM locations WHERE township <> ''
   ) t ORDER BY township LIMIT 5000;

-- regions facet
EXPLAIN (ANALYZE, BUFFERS)
SELECT DISTINCT region FROM (
     SELECT region FROM properties WHERE is_active=true AND region IS NOT NULL AND region <> '' AND status='available'
     UNION
     SELECT region FROM locations WHERE region <> ''
   ) t ORDER BY region LIMIT 5000;

-- wards facet
EXPLAIN (ANALYZE, BUFFERS)
SELECT township, ward_village FROM (
     SELECT township, ward_village FROM properties WHERE is_active=true AND status='available' AND ward_village IS NOT NULL AND ward_village <> ''
     UNION
     SELECT township, ward FROM locations WHERE ward IS NOT NULL AND ward <> ''
   ) t ORDER BY township, ward_village LIMIT 5000;

-- region×township facet
EXPLAIN (ANALYZE, BUFFERS)
SELECT region, township FROM (
     SELECT region, township FROM properties WHERE is_active=true AND status='available'
       AND region IS NOT NULL AND region <> '' AND township IS NOT NULL AND township <> ''
     UNION
     SELECT region, township FROM locations WHERE region IS NOT NULL AND region <> '' AND township IS NOT NULL AND township <> ''
   ) t ORDER BY region, township LIMIT 5000;
```

မှတ်ချက် — facet ၄ ခုလုံးကို ၅ မိနစ် cache (`FACET_TTL_MS`) ဖြင့် ဖုံးထားသည်။ `Seq Scan` ဖြစ်သော်လည်း
`idx_properties_facets` ကို ပြန်ထည့်ရန် လိုအပ်ချက် မ ရှိပါ (50k-row run တွင် planner က မ ရွေးခဲ့ပါ)။

### 2.4 Township / region equality queries (ads / ai / reports)

```sql
-- ads.js marketWhere region = $ (JOIN ဖြင့်)
EXPLAIN (ANALYZE, BUFFERS)
SELECT a.*, p.code, p.township FROM ads a
JOIN properties p ON p.id = a.property_id
WHERE p.region = 'Yangon' LIMIT 12;

-- public/ai.js township = $ + ORDER BY updated_at
EXPLAIN (ANALYZE, BUFFERS)
SELECT p.id, p.code, p.township, p.region FROM properties p
WHERE p.is_active = true AND p.status = 'available' AND p.township = 'Kamayut'
ORDER BY p.updated_at DESC LIMIT 12;

-- reportQueries.js region = $ (yearly market × period)
EXPLAIN (ANALYZE, BUFFERS)
SELECT TO_CHAR(t.deal_date, 'YYYY-MM') AS period,
       COALESCE(NULLIF(p.township,''),'(none)') AS township, COUNT(*)::int AS cnt
FROM transactions t LEFT JOIN properties p ON p.id = t.property_id
WHERE t.status='completed' AND t.deal_date IS NOT NULL
  AND EXTRACT(YEAR FROM t.deal_date) = 2026 AND p.region = 'Yangon'
GROUP BY 1, 2;
```

မျှောင့်လင့်ချက် — `idx_properties_list` / `idx_properties_updated_at` / `properties_pkey` ကိုသာ သုံးရမည်။
`Seq Scan on properties` ဖြင့် township/region filter ကို စစ်နေလျှင် `(township, updated_at)` သို့မဟုတ်
`(region)` composite ကို စဉ်းစားရန်။

### 2.5 Status-only query (admin list filter)

```sql
EXPLAIN (ANALYZE, BUFFERS)
SELECT p.id, p.code, p.status, p.purpose FROM properties p
WHERE p.status = 'available' AND p.purpose = 'sale' LIMIT 12;
```

`idx_properties_status` scans=208 အစပိုင်းတွင် တွေ့ခဲ့ရသော query များမှာ count/status
filter များဖြစ်သည်။ 045 ပြီးနောက် `Seq Scan` ဖြစ်သွားသော်လည်း 50k-row dev run တွင်
cost 2265 ဖြင့် လက်ခံနိုင်ဖွယ်ရှိသည် — production အချိန်ဖြင့် အတည်ပြုပါ။

## ၃။ ရလဒ် မှတ်တမ်းတင်ရန်

```bash
# ရလဒ်များကို log ဖိုင်တွင် သိမ်းပါ
psql "$DATABASE_URL" -f docs/prod-explain-queries.sql > /tmp/prod-explain-$(date +%F).log 2>&1
# (သို့) တစ်ခုချင်းစီ query ကို run ပြီး output ကို issue/PR ထဲ ကူးထည့်ပါ
```

မှတ်တမ်းတင်ရန် — `Execution Time` · `Buffers` · plan အမျိုးအစား (Index Scan / Seq Scan) ·
စစ်ဆေးသည့်ရက်စွဲ။

## ၄။ Regression တွေ့လျှင်

1. `idx_properties_facets` ကို ပြန်ထည့်ရန် — migration 046 (သို့) `CREATE INDEX` လက်ဖြင့်။
2. Equality query တွင် Seq Scan တွေ့လျှင် — `(township, updated_at DESC)` (သို့)
   `(region, status)` composite ကို စဉ်းစားရန်။
3. `idx_properties_status` ပြန်ထည့်ရန်မှာ — status-only count ကို ထိခိုက်လျှင်သာ စဉ်းစားပါ။

## ၅။ Rollback

045 ကို ပြန်လှည့်ရန် — `server/src/migrations/045_drop_redundant_property_indexes/down.sql` ကို run ပါ:

```bash
psql "$DATABASE_URL" -f server/src/migrations/045_drop_redundant_property_indexes/down.sql
```

## ဆက်စပ်စာတမ်းများ

- `docs/AUDIT-2026-12-10.md` — EXPLAIN ရလဒ် (dev · 50k-row realistic run)
- `docs/RISK-REGISTER-2026-12.md` — #11 MFA audit · #5 ပြင်ပ monitor
- `deploy/` — restore drill runbook (`docs/RUNBOOK-PITR.md`)
