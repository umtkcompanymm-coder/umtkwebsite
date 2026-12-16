# UMTK Real Estate Web App — Professional Technical Audit

- **ရက်စွဲ:** 2026-12-15
- **အမျိုးအစား:** Read-only static audit (Source Code + Database Schema တိုက်ရိုက်စစ်ဆေးခြင်း)
- **အခြေခံ:** `docs/TECHNICAL-DOCUMENTATION.md`
- **ပြောင်းလဲခြင်း:** ဤ audit တွင် **app code တစ်ကြောင်းမျှ မပြင်ခဲ့ပါ** (documentation file နှင့် changelog entry သာဖြစ်သည်)

## Scope နှင့် ကန့်သတ်ချက် (ရိုးသားစွာ ဖော်ပြချက်)

1. **အတည်ပြုနိုင်ခဲ့သည်များ** — repository ထဲရှိ server/client source code, `server/src/migrations/001_initial_schema/up.sql` (+ နောက်ပိုင်း migrations များ) နှင့် `deploy/` scripts များကို တိုက်ရိုက်ဖတ်၍ file/line အတိအကျဖြင့် အတည်ပြုထားသည်။
2. **အတည်မပြုနိုင်ခဲ့သည်များ** — production server ပေါ်တွင် တကယ်တပ်ဆင်ထားမှု (cron, PITR base backup/WAL, offsite upload အောင်မြင်မှု, Redis/PgBouncer အလုပ်လုပ်မှု) ကို local code မှ အတည်ပြု၍မရပါ။ ထို့ကြောင့် ဤ report တွင် **"code ရှိသည်"** နှင့် **"production တွင် အလုပ်လုပ်ကြောင်း အတည်ပြုပြီးသား"** ကို ခွဲခြားဖော်ပြထားသည်။
3. Live app / production DB ကို run ၍ စမ်းသပ်ခြင်း မလုပ်ခဲ့ပါ။

**စစ်ဆေးခဲ့သော နယ်ပယ် ၁၀ ခု:** (1) Architecture design · (2) Frontend/Backend/API ချိတ်ဆက်မှု · (3) Database relationship နှင့် data-loss risk · (4) Transaction/financial data လုံခြုံမှု · (5) Auth/AuthZ/permission · (6) API security (CSRF/XSS/SQLi/file upload) · (7) Performance/query · (8) Backup & restore · (9) Multi-user/concurrent · (10) Production deployment/scalability

---

## 🔴 Critical Issues

### C-1. SQL Injection — `transactions` list ၏ `sort` parameter (whitelist မရှိ)

- **File / Location:** `server/src/routes/transactions.js:28` နှင့် `:100`
- **Code:**
  ```js
  // :28  const { ..., sort = 'deal_date', ... } = req.query;
  // :100 ORDER BY t.${sort} ${dirSql} NULLS LAST, t.id DESC
  ```
- **အခြေအနေ:** `dir` ကို `:43` တွင် `'asc' ? 'ASC' : 'DESC'` ဖြင့် whitelist လုပ်ထားသော်လည်း **`sort` ကို လုံးဝ whitelist မလုပ်ဘဲ** SQL string ထဲ တိုက်ရိုက် interpolation လုပ်ထားသည်။ အခြားနေရာများ (`properties/shared.js`, `properties/list.js`, `agent.js`, `public/listings.js`, `translations.js` ၏ `TABLES` config) တွင် allowed-list ရှိသော်လည်း ဤ route တွင်သာ မရှိပါ။
- **ဖြစ်နိုင်သောအန္တရာယ်:** `requireAuth` + `transactions.view` permission ရှိသူသည် `sort=(CASE WHEN (SELECT ...) THEN price END)` ကဲ့သို့ expression ထိုး၍ blind SQL injection ဖြင့် financial data (price/commission/client phone) ကို တစ်ကွက်ချင်း ခန့်မှန်းဖတ်ရှုနိုင်ပြီး၊ malformed expression ဖြင့် 500 error / query hang လည်း ဖြစ်စေနိုင်သည်။
- **ဖြေရှင်းနည်း:** အခြား routes များကဲ့သို့ allowed list သုံးပါ —
  ```js
  const SORTS = { deal_date:'deal_date', price:'price', commission:'commission', created_at:'created_at', id:'id' };
  const sortCol = SORTS[sort] || 'deal_date';
  // ORDER BY t.${sortCol} ...
  ```

### C-2. App-level Backup/Restore — ဇယား ၅၂ ခုအနက် ၂၁ ခုသာ ပါဝင်ပြီး Restore တွင် ကျန်ဇယားများ ပျောက်နိုင်သည်

- **File / Location:** `server/src/routes/backup.js:29-43` (`TABLES`, ၂၁ ဇယား), wipe `:673-676` (`[...TABLES].reverse()` DELETE), re-insert `:678-690`
- **Schema နှင့် တိုက်ဆိုင်စစ်ဆေးချက် (ဤ audit တွင် တွက်ချက်အတည်ပြု):** Migrations အားလုံးမှ `CREATE TABLE` စုစုပေါင်း **၅၂ ဇယား** ရှိပြီး backup `TABLES` (၂၁) တွင် **မပါသော ဇယား ၃၁ ခု** ရှိသည် —
  `chat_messages, chat_presence, chat_thread_events, chat_threads, chatbot_faqs, chatbot_logs, customer_broadcasts, customer_favorites, customer_notifications, customer_saved_searches, device_tokens, help_overrides, help_section_views, inquiry_replies, ip_bans, knowledge, knowledge_files, knowledge_view_log, lead_unlocks, plan_expiry_notifications, plans, plot_import_log, plot_layers, plot_layers_backup, property_alert_sends, property_alerts, property_reports, security_alerts_sent, testimonials, user_sessions, wanted_listings`
- **ဖြစ်နိုင်သောအန္တရာယ် (၂ မျိုး):**
  1. **Backup မပြည့်:** App backup (JSON/ZIP) ဖြင့် ပြန်တင်လျှင် အထက်ပါ ၃၁ ဇယား၏ ဒေတာ (plans, knowledge ဆောင်းပါးများ, testimonials, chat/chatbot, plot layers, customer features, alerts စသည်) **မပါဘဲ** "full backup" ဖြစ်သွားမည်။
  2. **Restore စဉ် cascade ပျောက်ဆုံးမှု:** Wipe သည် `TABLES` တွင်ပါသော ဇယားများကိုသာ DELETE လုပ်သော်လည်း `DELETE FROM properties/users` များက FK `ON DELETE CASCADE` အားဖြင့် `TABLES` ပြင်ပဇယားများ (ဥပမာ `property_reports`, `wanted_listings` ကဲ့သို့ properties ကို CASCADE ညွှန်းသော ဇယားများ) ကိုပါ **ဖျက်ပစ်မည်** — ထိုဇယားများသည် backup ထဲ မပါသောကြောင့် ပြန်မရနိုင်ပါ။ (`user_sessions`/`device_tokens` ကိုမူ restore စဉ် သိမ်းထားပြီး ပြန်ထည့်ပေးသော M-1 ကာကွယ်ချက် ရှိသည် — `backup.js:634-635, 646-652, 718-740`)
- **မှတ်ချက်:** Database-level `pg_dump` offsite backup (`deploy/offsite-db-dump.sh` — `pg_dump -F c`, TABLE DATA ≥40 integrity check, 30 ရက် retention) သည် ဇယား အားလုံးကို ပါဝင်သောကြောင့် disaster recovery အတွက် ပိုစုံပါသည်။ သို့သော် **၎င်းကို production တွင် cron တပ်ထားပြီး အောင်မြင်စွာ run နေကြောင်း local code မှ အတည်မပြုနိုင်ပါ။**
- **ဖြေရှင်းနည်း:** (က) `TABLES` ကို schema မှ generate လုပ်သော စာရင်းနှင့် guard test ဖြင့် coverage 100% စစ်ပါ (သို့) မပါဝင်ဖို့ ရည်ရွယ်ထားသော ဇယားများကို code တွင် ရှင်းရှင်းလင်းလင်း မှတ်တမ်းတင်ပါ။ (ခ) Restore မလုပ်မီ **pre-restore safety snapshot** ကို အလိုအလျောက် ယူပါ။ (ဂ) `pg_dump` offsite ကို primary DR အဖြစ် သတ်မှတ်ပြီး drill အချိန်ဇယား ထိန်းပါ။

### C-3. Plaintext Backup — ကုဒ်ဝှက်မထားသော JSON backup နှင့် fail-open ZIP

- **File / Location:**
  - `server/src/routes/backup.js` `createBackup()` (`:211` ဝန်းကျင်) — `TABLES` အားလုံး (users password hash များ, settings, clients PII အပါအဝင်) ကို **စာဝှက်မထားသော JSON** အဖြစ် `server/backups/` သို့ `fs.writeFileSync` ရေးသိမ်းသည်။
  - `buildFullZipFile()` (`:300` ဝန်းကျင်) — ZIP password မရလျှင် `console.warn` သာထုတ်ပြီး **unencrypted ZIP** ကိုသာ ဆက်ထုတ်ပေးသည် (fail-open)။
- **ဖြစ်နိုင်သောအန္တရာယ်:** Server ပေါ် backup ဖိုင်များ (သို့) cloud destination (Telegram/MEGA) သို့ plaintext JSON ပို့ထားမှုများသည် password hash + PII + financial data အစုလိုက် ပေါက်ကြားနိုင်သည်။ Password မရှိ၍ မစာဝှက်နိုင်သော အခြေအနေမျိုးတွင် စနစ်က တိတ်တဆိတ် (log warning သာ) unencrypted backup ထုတ်ပေးခြင်းသည် လုံခြုံရေးပျက်ယွင်းမှုကို မည်သူမျှ မသိသေးဘဲ ကျော်သွားစေနိုင်သည်။
- **ဖြေရှင်းနည်း:** (က) `createBackup` JSON ကိုလည်း AES-256 စာဝှက်ပြီးမှသာ သိမ်းပါ/ပို့ပါ။ (ခ) ZIP password မရလျှင် backup ကို **ပယ်ဖျက်ပါ (fail-closed)** — ဖိုင်မထုတ်ရ။ (ဂ) Backup directory permission ကို `0700` နှင့် file mode `0600` ထိန်းပါ။ (ဃ) Cloud push မအောင်မြင်လျှင် retry/alert ပေးပါ (ယခု fire-and-forget + console.error သာ — `backup.js` createBackup နောက်ဆုံးပိုင်း)။

---

## 🟠 High Priority Issues

### H-1. Financial Transaction များ — DB transaction မပါဘဲ ရေးသားခြင်း + Hard Delete + CASCADE ဖျက်ခြင်း

- **File / Location:** `server/src/routes/transactions.js`
  - CREATE `:165` INSERT → `:175` `syncPropertyStatus()` → `:178` `logActivity()` — **DB transaction (`BEGIN/COMMIT`) မပါဘဲ** pool query များ အသီးသီး run သည်။
  - UPDATE `:198` → `:207` sync — တူညီစွာပင်။
  - DELETE `:219` `DELETE FROM transactions` (hard delete) → `:220` log → `:222` sync။
- **Schema:** `server/src/migrations/001_initial_schema/up.sql:284` — `transactions.property_id ... ON DELETE CASCADE`; ထို့အပြင် `property_media`, `property_history`, `clients` (`:237,248,262`) စသည်တို့လည်း CASCADE ဖြစ်သည်။
- **ဖြစ်နိုင်သောအန္တရာယ်:**
  1. INSERT အောင်ပြီး `syncPropertyStatus` ကျရှုံးလျှင် property status (sold/rented) နှင့် transaction မကိုက်ညီဘဲ ကျန်နေနိုင်သည် (data inconsistency)။
  2. Property တစ်ခုဖျက်လိုက်လျှင် ၎င်းနှင့် ဆက်စပ်သော **အရောင်း/ငှား financial history အားလုံး CASCADE ဖြင့် အပြီးပျောက်သွားမည်** — ပြန်ယူ၍ မရပါ။ (`backup.js` RESET_SCOPES ၏ `properties` scope တွင်လည်း ဤအချက်ကို မှတ်တမ်းတင်ထားပါသည်။)
  3. Transaction hard delete သည် audit trail ကို ဖျက်ပစ်သကဲ့သို့ ဖြစ်ပြီး dispute/accounting ပြန်စစ်ရာတွင် အထောက်အထား မကျန်ပါ။
- **ဖြေရှင်းနည်း:** (က) CREATE/UPDATE/DELETE + status sync + audit log ကို **တစ်ခုတည်း DB transaction** ထဲ ထည့်ပါ။ (ခ) Financial records အတွက် **soft delete** (`deleted_at`, `deleted_by`, အကြောင်းရင်း) သုံးပြီး hard delete ကို ပိတ်ပါ။ (ဂ) Property delete မတိုင်မီ ဆက်စပ် transaction ရှိ/မရှိ စစ်ပြီး confirmation + reason တောင်းပါ။ (ဃ) `transactions` ၏ FK ကို `ON DELETE CASCADE` မှ `RESTRICT` (သို့) `SET NULL` သို့ ပြောင်းရန် စဉ်းစားပါ။

### H-2. `optionalAuth` — Token payload ၏ role ကိုသာ ယုံကြည်ပြီး DB ပြန်မစစ်ခြင်း (settings secrets expose risk)

- **File / Location:** `server/src/routes/settings.js:151-159`
  ```js
  function optionalAuth(req, res, next) {
    const token = getTokenFromReq(req);
    if (token) { try { req.user = jwt.verify(token, getSecret()); } catch {} }
    next();
  }
  ```
- **အခြေအနေ:** ပုံမှန် `requireAuth` (`server/src/middleware/auth.js`) သည် session DB re-check, deactivated account block, 12h idle timeout တို့ကို လုပ်သော်လည်း `optionalAuth` သည် JWT signature သာ စစ်ပြီး **DB တွင် account active ရှိ/မရှိ, role ပြောင်းထားသလား, password ပြောင်းပြီး session revoke လုပ်ပြီးလား** ကို ပြန်မစစ်ပါ။ GET handler က `isAdminRole(req.user?.role)` (token ထဲက role) ဖြင့် secrets (decrypted SMTP/AI/cloud credentials — `tg_token` mask နှင့် `zip_password` delete ကဲ့သို့ ကာကွယ်ချက်များ ရှိသော်လည်း) ကို ပြန်ပေးသည်။
- **ဖြစ်နိုင်သောအန္တရာယ်:** Admin မှ staff သို့ ချထားခံရသူ (သို့) deactivated ဖြစ်သူ၏ token သည် expiry (7 ရက်) မကုန်မီ admin role ဖြင့် ဆက်လက်၍ settings secrets များကို GET (30 စက္ကန့် short cache) ဖြင့် ရယူနိုင်သည်။
- **ဖြေရှင်းနည်း:** `optionalAuth` ကိုလည်း `requireAuth` ၏ DB session check ကို သုံးပြီး req.user ကို DB ရှိ လက်ရှိ role/user ဖြင့် ဖြည့်ပါ (token payload role ကို မယုံပါနှင့်)။

### H-3. Multi-instance အတွက် မူလ (default) အပြုအမူ မလုံခြုံ — Redis/shared storage မရှိလျှင် duplicate/bypass ဖြစ်နိုင်သည်

- **File / Location:**
  - `server/src/lib/schedulerLock.js` — `REDIS_URL` မရှိလျှင် **memory mode** (instance တစ်ခုစီတိုင်း job run သည်); Redis ချိတ်မရလျှင် default fail-closed `skip` ဖြစ်သော်လည်း `SCHED_LOCK_FAIL=run` ထားလျှင် duplicate run နိုင်သည်။
  - `server/src/lib/rateLimitStore.js` — Redis ချိတ်မရလျှင် **fail-open** in-memory သို့ ကျသွားသည် (instance တစ်ခုချင်းစီ၏ counter သာ — cluster-wide limit မရပါ)။
  - `deploy/re-app@.service` — instance ၂ ခု မဖွင့်မီ prerequisites (REDIS_URL leader-lock, shared uploads/NFS, cache to Redis) ပြည့်ရမည်ဟု comment တွင် သတိပေးထားသည်။
- **ဖြစ်နိုင်သောအန္တရာယ်:** Prerequisites မပြည့်ဘဲ instance နှစ်ခု (3001 + 3002) တက်လျှင် — duplicate emails/alerts/backup ZIP နှစ်ခု တစ်ပြိုင်နက် ဆောက်ခြင်း, rate-limit ကို instance တစ်ခုစီက သီးခြား ကျင့်သုံးသဖြင့် limit effective နှစ်ဆင့်လျော့ကျခြင်း, local disk uploads ပေါ်တွင် တစ်ခု တင်ထားသောပုံကို အခြားတစ်ခုက မတွေ့ခြင်း (ပုံကျိုးခြင်း) စသည်တို့ ဖြစ်နိုင်သည်။
- **ဖြေရှင်းနည်း:** Production တွင် instance >1 ဖွင့်လျှင် `REDIS_URL` မရှိပါက **fail-fast** (boot မတက်စေရ) လုပ်ပါ; uploads ကို shared volume / object storage (`UPLOAD_DIR` env ဖြင့် ညွှန်နိုင်သည်) ကို မဖြစ်မနေသုံးပါ; rate-limit fail-open ကို login endpoint အတွက် fail-closed (သို့) DB-backed counter ဖြင့် ဖြည့်ပါ။ (ယခု repo တွင် `importSessions` က disk manifest ဖြင့် တစ်စိတ်တစ်ပိုင်းကာထားသော်လည်း အထွေထွေကာကွယ်မှုတော့ မဟုတ်ပါ။)

### H-4. Concurrent Edit — Optimistic Locking မရှိသဖြင့် Lost Update ဖြစ်နိုင်သည်

- **File / Location:** `server/src/routes/transactions.js:198` (`UPDATE ... WHERE id = $n RETURNING *`) အပါအဝင် အထွေထွေ update pattern (`WHERE id` သာ၊ version/`updated_at` တိုက်စစ်ချက် မရှိ — ဤ audit တွင် `version`/`optimistic` grep ဖြင့် အတည်ပြုထားပြီး မတွေ့ရပါ)။
- **ဖြစ်နိုင်သောအန္တရာယ်:** User နှစ်ဦး (သို့) admin + agent သည် တစ်ပြိုင်နက် transaction/property/clients ကို ပြင်လျှင် နောက်ဆုံးသိမ်းသူသာ အနိုင်ရပြီး ရှေ့လူ၏ ပြင်ဆင်ချက်များ တိတ်တဆိတ် ပျောက်သွားမည် (lost update) — financial amount ပြင်ဆင်မှုများတွင် အရေးကြီးသည်။
- **ဖြေရှင်းနည်း:** အဓိက entity များတွင် `version INTEGER` column ထည့်၍ `UPDATE ... WHERE id=$1 AND version=$2` ဖြင့် optimistic locking ကျင့်သုံးပါ; မကိုက်လျှင် 409 Conflict ပြန်ပြီး client ကို ပြန်ဖတ်ခိုင်းပါ။

### H-5. Restore လုပ်ငန်းစဉ် — Safety Snapshot မပါဘဲ Destructive Wipe

- **File / Location:** `server/src/routes/backup.js` `performRestore()` (`:638-745` ဝန်းကျင်) — wipe DELETE (`:673-676`) → re-insert (`:678-690`) → sequence reset (SAVEPOINT ဖြင့်) → sessions ပြန်ထည့် → COMMIT။
- **အခြေအနေ:** Restore core သည် DB transaction ဖြင့် လုပ်ထားပြီး sequence/session handling ကောင်းမွန်သော်လည်း **restore မတိုင်မီ လက်ရှိ DB ၏ safety snapshot ကို အလိုအလျောက် မယူပါ**။ ထို့ပြင် full ZIP restore တွင် uploads files များကို DB COMMIT **ပြီးမှသာ** disk ပေါ် ရေးသောကြောင့် (`:780` ဝန်းကျင် `extractFullZipUploads`)၊ extracts ကျရှုံးလျှင် DB က file ရှိသည်ဟု ညွှန်းသော်လည်း disk တွင် မရှိတော့သော အခြေအနေ ဖြစ်နိုင်သည်။
- **ဖြေရှင်းနည်း:** Restore မစမီ pre-restore snapshot (pg_dump သို့ backup) ကို အလိုအလျောက် ဖန်တီးပြီး restore fail လျှင် rollback snapshot ပေးပါ; upload files ကို temp သို့ ဦးစွာ extract ၍ စစ်ပြီးမှ DB commit နှင့်အတူ အစားထိုးပါ။

---

## 🟡 Medium Priority Issues

### M-1. PostgreSQL `statement_timeout` default = 0 (အကန့်အသတ်မရှိ)

- **File:** `server/src/db.js` (`PG_STATEMENT_TIMEOUT_MS` default `0`; pool `max` default 20, connection timeout 10s)
- **အန္တရာယ်:** Bad query / lock contention တစ်ခုသည် pool connection များကို အကန့်အသတ်မရှိ ချုပ်ထားနိုင်ပြီး pool အားလုံး ကုန်သွားပါက site တစ်ခုလုံး hang ဖြစ်မည်။
- **ဖြေရှင်းနည်း:** Production တွင် `PG_STATEMENT_TIMEOUT_MS` ကို သင့်လျော်သော တန်ဖိုး (ဥပမာ 30s) သတ်မှတ်ပါ; instance ၂ ခု × pool 20 သည် DB connection 40 ဖြစ်သဖြင့် PgBouncer (`deploy/pgbouncer.ini` ရှိသော်လည်း production တွင် သုံးနေကြောင်း အတည်မပြုနိုင်ပါ) သုံးရန် ပြန်စစ်ပါ။

### M-2. `NUMERIC` → JS `Number` ပြောင်းလဲရာတွင် Precision ဆုံးရှုံးနိုင်မှု

- **File:** `server/src/db.js:19-20` (`types.setTypeParser(1700, v => Number(v))`, BIGINT လည်း တူညီစွာ)
- **အန္တရာယ်:** `price`/`commission` ကို `NUMERIC(15,2)` သုံးထားသော်လည်း JS `Number` သည် 2^53 (~9.007×10¹⁵) ကျော်လျှင် integer precision ဆုံးရှုံးသည်။ အလွန်ကြီးမားသောငွေပမာဏ/စုစည်းတွက်ချက်မှုများတွင် reports/totals ကွာခြားနိုင်သည်။
- **ဖြေရှင်းနည်း:** Money တန်ဖိုးများအတွက် string/decimal library (သို့) cents integer အဖြစ် ကိုင်တွယ်ပါ; အနည်းဆုံး report aggregation များကို DB side (`SUM(numeric)`) တွင်သာ လုပ်ပါ။

### M-3. Transactions List Query — Row တစ်ခုချင်းစီ Correlated Subquery

- **File:** `server/src/routes/transactions.js:90-104` (`media_count` နှင့် `photos` ကို row တိုင်းအတွက် subquery) နှင့် group mode `:53-61`။
- **အန္တရာယ်:** Page size 100 အထိ ကန့်သတ်ထားသောကြောင့် လက်ရှိ scale တွင် လက်ခံနိုင်သော်လည်း transaction/media ကြီးထွားလာလျှင် per-row subquery များသည် latency ကို တိုးစေမည်။
- **ဖြေရှင်းနည်း:** `LEFT JOIN ... GROUP BY` (သို့) `LATERAL JOIN` ဖြင့် media aggregation ကို တစ်ကြိမ်တည်း ဆွဲပါ; `transactions(property_id, deal_date)`, `(status, kind)` ကဲ့သို့ composite index ရှိမရှိ `EXPLAIN ANALYZE` ဖြင့် prod တွင် ပြန်စစ်ပါ။

### M-4. Backup Creation — Memory နှင့် Blocking I/O

- **File:** `server/src/routes/backup.js` `createBackup()` — ဇယား ၂၁ ခု အားလုံးကို RAM ထဲ ဆွဲပြီး `JSON.stringify` တစ်ခုလုံး လုပ်ကာ `fs.writeFileSync` (synchronous) ဖြင့် ရေးသည်။ (Full ZIP လမ်းကြောင်းကိုမူ streaming သို့ ပြောင်းထားပြီး OOM ကာကွယ်ချက် ရှိသည် — `:300` ဝန်းကျင် မှတ်ချက်များအရ 2026-10-14 OOM ဖြစ်ရပ်နောက် ပြင်ထားသည်။)
- **အန္တရာယ်:** DB ကြီးထွားလာလျှင် JSON backup သည် event loop ကို block လုပ်ပြီး memory spike ဖြစ်စေနိုင်သည်။
- **ဖြေရှင်းနည်း:** JSON backup ကိုလည်း streaming writer သို့ ပြောင်းပါ (သို့) `createBackup` ကို background worker/job queue တွင် run ပါ။

### M-5. Error Message များ — Internal Error အသေးစိတ် Client သို့ ပြန်ပေးခြင်း

- **File / Location:** ဥပမာ `server/src/routes/backup.js` restore/reset handlers (`e.message` ကို တိုက်ရိုက် JSON ပြန်ပေးသည်)၊ အခြား routes များတွင်လည်း တူညီသောပုံစံ တွေ့ရသည်။
- **အန္တရာယ်:** SQL/table/column အမည်များ၊ filesystem path များကဲ့သို့ internal အသေးစိတ်သည် attacker အား recon အတွက် အထောက်အကူ ဖြစ်နိုင်သည်။
- **ဖြေရှင်းနည်း:** Client သို့ generic message + error code သာ ပြန်ပါ; အသေးစိတ်ကို server log တွင်သာ မှတ်ပါ (စနစ်တွင် error logging ရှိပြီးသားဖြစ်သော်လည်း response ပုံစံကို ညီညွတ်အောင် လုပ်ရန် လိုသည်)။

### M-6. Restore ZIP Upload Extraction — Entry တစ်ခုချင်းစီကို RAM ထဲ အပြည့်ဖတ်ခြင်း

- **File:** `server/src/routes/backup.js` `extractFullZipUploads()` (`:355` ဝန်းကျင်) — `entry.getData(new Uint8ArrayWriter())` ဖြင့် တစ်ဖိုင်ချင်းကို RAM ထဲ ဆွဲသည်။
- **အန္တရာယ်:** ဗီဒီယိုဖိုင်ကြီး (ရာဂဏန်း MB) တစ်ဖိုင်တည်းပါနေလျှင် RAM spike / OOM ဖြစ်နိုင်သည် (build ဘက်ကို streaming ပြင်ထားသော်လည်း extract ဘက်တွင် ကျန်ရှိနေသည်)။
- **ဖြေရှင်းနည်း:** Entry data ကို stream ဖြင့် disk သို့ တိုက်ရိုက် ရေးပါ (`zip.js` streaming reader)။ Path traversal ကာကွယ်ချက် (`..` စစ်ခြင်း၊ `UPLOAD_DIR` အောက် ချုပ်ထားခြင်း) ရှိပြီးသားဖြစ်သည်ကို မှတ်သားပါ။

---

## 🔵 Low Priority Improvements

| # | အရာ | File / Location | မှတ်ချက် / လုပ်ဆောင်ရန် |
|---|---|---|---|
| L-1 | `express.json` limit 20mb ကြီးမားခြင်း | `server/src/index.js` | လိုအပ်ပါက လျှော့ချပြီး အလွဲသုံးမှု surface ကို ကျဉ်းပါ (သို့) route အလိုက် limit ခွဲပါ။ |
| L-2 | Central safe-sort helper မရှိခြင်း | `server/src/routes/transactions.js` နှင့် အခြား list routes | Route တစ်ခုချင်းစီ allowed-list ထည့်မည့်အစား shared helper (`parseSort(req, ALLOWED)`) သုံးခြင်းဖြင့် C-1 ကဲ့သို့ ကွက်လပ်ကို အခြေခံအားဖြင့် ပိတ်ပါ။ |
| L-3 | translations coverage query သည် config-driven ဖြစ်သော်လည်း `SELECT *` | `server/src/routes/translations.js:199` | Table/order/limit များသည် **static config (`TABLES`) မှ** လာပြီး user input (`tables` query) ကို `TABLES[t]` whitelist ဖြင့် စစ်ထားသောကြောင့် injection မဟုတ်ပါ (အတည်ပြုပြီး). သို့သော် `SELECT *` ကို လိုအပ်သော column များသာ ရွေးရန် လျှော့ချပါ။ |
| L-4 | ZIP password = admin password reuse | `server/src/routes/backup.js` `/zip-password` | Backup decryptability သည် admin password rotation နှင့် ချိတ်ဆက်နေသည် — operational tradeoff ကို runbook တွင် ရှင်းရှင်းလင်းလင်း မှတ်တမ်းတင်ပါ။ |
| L-5 | API versioning / contract test | Architecture အထွေထွေ | `/api/...` route များတွင် version prefix မရှိပါ; OpenAPI (သို့) contract test ဖြင့် frontend-backend မကိုက်ညီမှုကို စောစောဖမ်းနိုင်ရန် စဉ်းစားပါ။ |
| L-6 | `client/vite.config.js` dev proxy | `client/vite.config.js` | Dev-only (`localhost:3001`) ဖြစ်သောကြောင့် production risk မရှိပါ — အခု အတိုင်းထား၍ ရသည် (မှတ်တမ်းသာ)။ |

---

## ✅ Current Strengths (အတည်ပြုပြီး ကောင်းမွန်သောအချက်များ)

**Authentication / Authorization**
- JWT secret ≥32 chars fail-fast, 7-day expiry, `jti` session DB re-check, deactivated account block, 12h idle timeout, password ပြောင်း/reset လျှင် session revocation (`server/src/middleware/auth.js`)။
- Permission single source (`shared/permissions-catalog.js`); `requirePerm` က DB မှ effective permissions ပြန်စစ်သည်; `ADMIN_ONLY_PERMS` ကို non-admin မှ ဖယ်ထားသည် (`server/src/lib/permissions.js`)။
- Settings GET တွင် non-admin အား secrets ဖျောက်ထားခြင်း (C-1 fix), `zip_password` ကို API မှ လုံးဝမပြန်ခြင်း, telegram token ကို superadmin အား masked သာ ပြခြင်း (`server/src/routes/settings.js`) — H-2 ၏ token-payload ယုံကြည်မှုမှလွဲ၍ ကောင်းမွန်သည်။

**API / Web Security**
- Helmet CSP, CORS whitelist (`server/src/index.js`), `express.json` limit သတ်မှတ်ထားသည်။
- CSRF double-submit (`re_csrf` cookie + `X-CSRF-Token`) (`server/src/middleware/csrf.js`); Bearer requests exempt ထားသည်မှာ SPA pattern အတွက် သင့်လျော်သည်။
- Client သည် JWT ကို localStorage မသိမ်းဘဲ httpOnly cookie သုံး, mutations တိုင်းတွင် CSRF header ထည့်, timeout/retry ရှိသည် (`client/src/api.js`) — frontend-backend contract မှန်ကန်ကြောင်း အထောက်အထား။
- XSS: print summary တွင် `esc()` ဖြင့် escape လုပ်ပြီးမှ `document.write` သုံးသည် (`client/src/lib/printSummary.js`); `client/src` တွင် `dangerouslySetInnerHTML` **မတွေ့ရပါ** (grep အတည်ပြုပြီး); `MapDrawer.jsx` ၏ `innerHTML` သည် static SVG သာဖြစ်သည်။
- SQL injection ဆန့်ကျင်ရေး: အများစု route များတွင် parameterized queries နှင့် sort whitelist ရှိသည် (C-1 မှလွဲ၍)။

**File Upload / Serving**
- Dangerous extensions (`.svg`, `.html`, executables) reject, magic-byte စစ်ဆေးမှု, per-kind size caps (`server/src/middleware/upload.js`)။
- Upload serving: `/uploads` တွင် `nosniff` header, image/video/PDF/TXT မှလွဲ၍ `Content-Disposition: attachment` (stored-XSS ကာကွယ်ခြင်း), SVG ကို inline မကျွေးခြင်း (`server/src/index.js:190-209`); sensitive documents (`/uploads/document/*`) ကို auth + ownership/permission guard ဖြင့် ကာကွယ်ထားပြီး `Cache-Control: private, no-store` ပေးသည် (`index.js:220-278`); signed URL (HMAC, 5 မိနစ်) + download audit logging (`media.js:310-343`)။
- `offsite-db-dump.sh` — `pg_dump -F c` + gzip, TABLE DATA ≥ 40 integrity check, 30 ရက် retention; `upload-offsite.mjs` သည် destination အနည်းဆုံး တစ်ခုအောင်မှ exit 0 ပေးသည်။

**Database / Performance**
- Money columns များကို `NUMERIC(15,2)` သုံးထားသည်; အဓိက join/filter များအတွက် indexes များစွာ ပါဝင်သည် (ဥပမာ `idx_transactions_status_deal`, `idx_properties_*`)။
- Pool config (max 20, connection timeout 10s), optional read replica support (`DATABASE_REPLICA_URL` — `server/src/db.js`), PgBouncer config နှင့် two-instance systemd template ရှိသည်။
- Backup ZIP တည်ဆောက်မှုကို RAM မှ file streaming သို့ ပြောင်းထားသည် (2026-10-14 OOM ဖြစ်ရပ်နောက်) — `backup.js` buildFullZipFile မှတ်ချက်များတွင် အတည်ပြုထားသည်။

**Backup / Restore (code အဆင့်)**
- Restore core သည် DB transaction ဖြင့် wipe/re-insert လုပ်ပြီး sequence ကို SAVEPOINT ဖြင့် လုံခြုံစွာ ပြန်ညှိသည်; restore စဉ် လက်ရှိ sessions/device tokens ကို ထိန်းသိမ်းပေးသည် (M-1)။
- ZIP restore တွင် AES HMAC auth tag ဖြင့် password/tamper စစ်ဆေးသည် (L-6); zip upload extraction တွင် path traversal ကာကွယ်ချက်ရှိသည်။
- PITR scripts (base backup, WAL, restore drill — `deploy/pitr-*.sh`) နှင့် offsite cron installer များ repo တွင် ရှိသည် (production တွင် တပ်ထားကြောင်း မအတည်ပြုနိုင်ပါ — C-2 မှတ်ချက် ကြည့်ပါ)။

**Operations**
- `/api/health` endpoint, SIGTERM/SIGINT graceful shutdown, scheduler leader-lock (Redis `SET NX PX` + Lua compare-and-delete, fail-closed default) (`server/src/lib/schedulerLock.js`, `index.js`)။
- `re-app@.service` နှင့် `re-app-limits.conf` — memory limits နှင့် hardening (`NoNewPrivileges`, `ProtectSystem`) ပါဝင်သည်။

---

## 🏗️ Recommended Architecture Improvements (အဆင့်ဆင့်)

1. **Backup coverage ကို schema-driven ဖြစ်စေပါ** — `information_schema` (သို့) migrations မှ table စာရင်းကို generate လုပ်၍ backup `TABLES` နှင့် နှိုင်းယှဉ်သော guard test ထည့်ပါ။ မပါဝင်ရန် ရည်ရွယ်သောဇယားများကို "intentionally excluded" စာရင်းဖြင့် ရှင်းလင်းစွာ မှတ်တမ်းတင်ပါ။ App backup နှင့် `pg_dump` offsite နှစ်ခုလုံးကို DR plan တွင် နေရာချပါ။
2. **Financial data ကို append-only ledger ပုံစံသို့** — transactions များကို immutable record အဖြစ် ထိန်းပြီး ပြင်ဆင်မှုများကို reversal/correction entry အသစ်ဖြင့် မှတ်ပါ; soft delete + `deleted_by/reason` ထည့်ပါ; FK CASCADE ကို financial tables အတွက် `RESTRICT`/`SET NULL` သို့ ပြန်စဉ်းစားပါ။
3. **Central query-safety helper** — sort/order/limit များကို shared helper (`parseSort`) ဝင်စေပြီး interpolation နေရာအားလုံးကို စာရင်းဖြင့် စစ်ပါ (CI တွင် `ORDER BY ${` pattern ကို grep guard အဖြစ် ထည့်နိုင်သည်)။
4. **Worker/queue separation** — backup ZIP တည်ဆောက်ခြင်း, email/alerts, image processing တို့ကို Express process မှ ခွဲထုတ်၍ background worker (BullMQ/Redis-based သို့ cron worker) တွင် run ပါ။ API process သည် request/response သာ ကိုင်တွယ်ပါစေ။
5. **Object storage for uploads** — `UPLOAD_DIR` shared volume အစား S3-compatible storage (R2/MinIO) သို့ ရွှေ့ပြီး served URL ကို storage/CDN မှ ပေးပါ; multi-instance တွင် ပုံကျိုးခြင်း ပြဿနာ ပျောက်သွားမည်။
6. **Multi-instance gate ကို fail-fast လုပ်ပါ** — instance >1 တွင် `REDIS_URL` မရှိ (သို့) Redis မရလျှင် boot မတက်စေရ; rate-limit store သည် Redis မရှိပါက memory အစား လုံခြုံသော fallback (DB counter သို့) သုံးပါ။
7. **Optimistic locking + auditability** — အဓိက entity များတွင် `version` column; financial ပြင်ဆင်မှုတိုင်းတွင် old/new value အပြည့် audit (ယခု `diffFields` ရှိသော်လည်း old value သိမ်းပုံစံကို ပြန်သုံးသပ်ပါ)။
8. **DB hardening** — `PG_STATEMENT_TIMEOUT_MS` သတ်မှတ်ပါ; PgBouncer ကို production standard အဖြစ် အတည်ပြုပါ; `EXPLAIN ANALYZE` ဖြင့် အဓိက list/report queries ကို index coverage ပြန်စစ်ပါ; money ကို decimal/string အဖြစ် ကိုင်တွယ်ပါ။
9. **Secrets/encryption** — Settings secrets များကို DB တွင် encrypted သိမ်းထားသည့် စနစ် (ရှိပြီးသား) ကို backup များအတွက်လည်း ကျင့်သုံးပါ (encrypted backup only, fail-closed); rotation runbook ကို လက်ရှိ `docs/H2-Secrets-Encryption-Key-Runbook.md` နှင့် ချိတ်ထားပါ။
10. **Observability & drills** — backup success/failure alert (cloud_status အပြင် offsite dump + PITR drill ရလဒ်ပါ), PITR restore drill ကို အချိန်ဇယားဖြင့် ပုံမှန်လုပ်ပြီး မှတ်တမ်းတင်ပါ; `/api/health` တွင် Redis backend, replica lag, pool usage တို့ကို ပါဝင်ဖော်ပြပါ (ယခုလည်း အချို့ပါဝင်ပြီး — ထပ်တိုးရန်)။

---

## နယ်ပယ်အလိုက် အကျဉ်းချုပ် (10 Areas)

| # | နယ်ပယ် | အခြေအနေ |
|---|---|---|
| 1 | Architecture design | Monolith SPA+API+PГ scheduler/backup တစ်ခု — လက်ရှိ scale အတွက် အလုပ်လုပ်သော်လည်း backup/worker ခွဲထုတ်ရန် လိုသည် (Rec. #4) |
| 2 | Frontend/Backend/API | Cookie+CSRF contract မှန်ကန်၊ proxy/config သင့်လျော်သည် (`api.js`, `vite.config.js` အတည်ပြုပြီး) |
| 3 | Database relationship / data loss | CASCADE များပြားသည် (`transactions`, `property_media`, clients child tables) — H-1/C-2 |
| 4 | Transaction/financial လုံခြုံမှု | NUMERIC + audit log ရှိသော်လည်း atomicity/soft-delete မရှိ — H-1 |
| 5 | Auth/AuthZ/Permission | ယေဘုယျအားဖြင့် ခိုင်မာသည်; `optionalAuth` payload-trust သည် ခြွင်းချက်ဖြစ်သည် — H-2 |
| 6 | API security | CSRF/XSS/file-upload ကောင်းမွန်သည်; SQLi တစ်နေရာ (C-1) နှင့် error-message leak (M-5) |
| 7 | Performance/query | Indexes + pagination ရှိသည်; correlated subquery + statement_timeout မရှိခြင်း (M-1, M-3) |
| 8 | Backup & Restore | Core logic ကောင်းမွန်သော်လည်း coverage 21/52 + plaintext/fail-open + safety snapshot မရှိခြင်း — C-2, C-3, H-5 |
| 9 | Multi-user/concurrent | Scheduler lock ရှိသော်လည်း default memory/fail-open behaviors + optimistic locking မရှိခြင်း — H-3, H-4 |
| 10 | Production deployment/scalability | systemd/PgBouncer/PITR/offsite scripts ရှိသည်; prerequisites (Redis, shared storage) ကို fail-fast ဖြင့် အတင်းအကျပ် ကျင့်သုံးရန် လိုသည် — H-3 |

---

## နိဂုံး

စနစ်၏ အခြေခံလုံခြုံရေး (auth/session, CSRF, upload validation, document guard, permission single source) နှင့် operational tooling (scheduler lock, health/shutdown, pg_dump offsite, PITR scripts) တို့သည် ပျမ်းမျှအားဖြင့် ကောင်းမွန်စွာ တည်ဆောက်ထားသည်။ အရေးအကြီးဆုံး ပြင်ဆင်ရန်များကို ဦးစားပေးအစီအစဉ်ဖြင့် အောက်ပါအတိုင်း တင်ပြပါသည် — **ခွင့်ပြုချက်မရမချင်း code မပြင်ပါ။**

**P0 (ချက်ချင်း):** C-1 sort whitelist → C-3 plaintext/fail-open backup ပိတ်ခြင်း → C-2 backup coverage + pre-restore snapshot
**P1:** H-1 financial atomicity + soft delete → H-2 optionalAuth DB recheck → H-3 multi-instance fail-fast gate
**P2:** M-1 statement timeout/PgBouncer → M-2 decimal money → H-4 optimistic locking
**P3:** Worker separation, object storage, observability/drill ပုံမှန်လုပ်ဆောင်ခြင်း (Rec. #4, #5, #10)
