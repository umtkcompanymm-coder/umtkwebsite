# 🚀 Deploy Runbook — Checklist #6 / #10 / #17 (server ပေါ် လက်တွေ့ စစ်ရန်)

> SSH ဝင်ပြီး အစီအစဉ်တိုင်း copy-paste လုပ်ပါ · `DOMAIN` ကို သင့် domain ဖြင့် အစားထိုးပါ ·
> App path `/opt/realestate` (တခြားနေရာ ထားလျှင် လိုက်ပြောင်းပါ) · အသေးစိတ် — `DEPLOYMENT.md` "Deploy-time Security Checklist"

```bash
DOMAIN=umtkrealestate.com          # 👈 ပြင်ပါ
APP=/opt/realestate
```

## 0️⃣ အရင်ဆုံး — App ရှင်သန်မှု

```bash
systemctl is-active re-app@3001                     # 🟢 active
curl -sk https://$DOMAIN/api/health               # {"ok":true,...}
journalctl -u re-app@3001 -n 200 --no-pager | grep -iE "warn|error"   # warning များ ဖတ် (အောက်မှာ ဆက်စစ်)
```

## 1️⃣ Checklist #6 — Environment config

```bash
# JWT_SECRET — setup.sh က auto-generate လုပ်ပြီးသား ဖြစ်ရမည် (hex 96 chars)
grep '^JWT_SECRET=' $APP/server/.env | wc -c      # ≥ 100 ရမည် (နည်း/ပျောက်နေလျှင် fail-fast boot မဝင်)

# SITE_URL / SITE_URLS — https:// နှင့် စရမည်
grep -E '^SITE_URL' $APP/server/.env              # https://$DOMAIN · https://www.$DOMAIN

# SETTINGS_ENCRYPTION_KEY (M-5 + H-2) — 🔐 **မရှိလျှင် production server လုံးဝ မစတင်တော့ပါ** (fail-closed)
#  ⚠️ deploy မတိုင်မီ ထည့်ထားရမည် — မဟုတ်လျှင် systemd service က boot မဝင် (exit 1)။ fresh install ဆိုလျှင် setup.sh က ဖန်တီးပြီးသား။
grep -c '^SETTINGS_ENCRYPTION_KEY=' $APP/server/.env          # 1 ရမည် — 0 ဆိုလျှင် အောက်မှ key ဖြင့် ထည့်ပါ
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"   # key ဖန်တီး → .env ထဲ ထည့် (⚠️ တစ်ကြိမ် သတ်မှတ်ပြီး မပြောင်းပါနှင့်)
systemctl restart re-app@3001 && sleep 5
journalctl -u re-app@3001 -n 300 --no-pager | grep -iE "H-2|SETTINGS_ENCRYPTION_KEY"   # မည်သည့် စာလုံးမှ မထွက်ရမည်
cd $APP/server && npm run secrets:encrypt    # ဟောင်း plaintext secret များ စစ် — ✅ plaintext (0) ရမည်
#  → key ထည့်ခြင်း + ဟောင်း secret ပြန်စာဝှက် + credential rotate အဆင့်များ: docs/H2-Secrets-Encryption-Key-Runbook.md

# TURNSTILE keys (M-11) — server ၂ ခု + client build ၁ ခု
grep -E '^TURNSTILE_(SITE|SECRET)_KEY=' $APP/server/.env      # နှစ်ခုလုံး ရှိရမည် (#17 ဖွင့်ထားပါက)
grep '^VITE_TURNSTILE_SITE_KEY=' $APP/client/.env             # client build က ဤ var ဖြင့် တည်ဆောက်ရမည်
```

**.env ပြင်ပြီးတိုင်း** → `systemctl restart re-app@3001` · client env ပြောင်းလျှင် client ကို **build အသစ်** deploy ရမည်။

## 2️⃣ Checklist #10 — HTTPS-only + HSTS

```bash
# HTTP → HTTPS redirect (setup.sh --with-ssl က certbot --redirect ဖြင့် စီစဉ်ပြီးသား ဖြစ်ရမည်)
curl -sI http://$DOMAIN | head -3                 # HTTP/1.1 301 · Location: https://$DOMAIN/ ရမည်

# HSTS header — ⚠️ TRUST_PROXY=true မထားလျှင် မထွက်ပါ (helmet က secure request မှသာ ပြန်သည်)
grep '^TRUST_PROXY=' $APP/server/.env             # true ဖြစ်ရမည် (rate-limit IP မှန်ရန်လည်း လို)
systemctl restart re-app@3001                     # ပြောင်းလျှင် restart
curl -skI https://$DOMAIN | grep -i strict        # strict-transport-security: max-age=… ရမည်

# လက်မှတ် auto-renewal (90 ရက်)
systemctl list-timers | grep certbot              # timer ရှိရမည်
sudo certbot renew --dry-run                      # success ရမည်
```

## 3️⃣ Checklist #17 — Turnstile live keys

```bash
# config endpoint — keys ချိတ်ထားလျှင် on:true ပြန်ရမည် (boot တစ်ကြိမ် ဖတ်သဖြင့် restart လိုနိုင်)
curl -sk https://$DOMAIN/api/auth/captcha-config  # {"on":true,"siteKey":"0x4…"} ရမည်

# fail-closed စမ်းသပ် — CAPTCHA ဖွင့်ထားစဉ် token မပါ register → 400 captcha_failed ရမည်
curl -sk -X POST https://$DOMAIN/api/auth/register \
  -H 'Content-Type: application/json' -d '{"full_name":"probe"}' | head -c 120

# browser စမ်းသပ် — register form ဖွင့် → DevTools Network တွင် challenges.cloudflare.com request မြင်ရမည်
```

> Keys မချိတ်ရသေးလျှင် `on:false` — register CAPTCHA ပိတ် (bot ခံရနိုင်) — Cloudflare Dashboard (free) မှ live keys ယူပါ။

## 4️⃣ One-shot summary — အားလုံး တစ်ပြိုင်တည်း

```bash
bash -c '
echo "== 1.health ==";  curl -sk https://'$DOMAIN'/api/health | head -c 60; echo
echo "== 2.redirect =="; curl -sI http://'$DOMAIN' | grep -i "^location"
echo "== 3.hsts ==";    curl -skI https://'$DOMAIN' | grep -i strict
echo "== 4.captcha =="; curl -sk https://'$DOMAIN'/api/auth/captcha-config | head -c 100; echo
echo "== 5.env (6 ရမည်) =="; grep -cE "^(JWT_SECRET|SITE_URL|TRUST_PROXY|SETTINGS_ENCRYPTION_KEY|TURNSTILE_SITE_KEY|TURNSTILE_SECRET_KEY)=" '$APP'/server/.env'
```

**အစိမ်း အားလုံးရှိမှ deploy ပြီးမြောက်ပါသည်** — `{ok:true}` · `Location: https://` · `max-age` · `on:true` · `6`

## 5️⃣ Data i18n — ဒေတာ ဘာသာပြန် (deploy ပြီးတိုင်း တစ်ကြိမ်)

```bash
cd $APP/server

# ၁။ လက်ရှိ အခြေအနေ (read-only) — EN/中文 လွတ် ဘယ်နှစ်ခု
git pull && npm install --omit=dev
npm run i18n:data                     # ဇယား အလိုက် EN ✓ / zh ✓ / လွတ်

# ၂။ အဘိဓာန် (data/i18n-translations.json) မှ ဖြည့် — default dry-run
npm run i18n:fill                     # ဘာ ဖြည့်မည် / glossary မရှိသေး ဘယ်နှစ်ခု ပြသည်
npm run i18n:fill -- --apply          # တကယ် ရေး (i18n-backup-<timestamp>.json အရင် သိမ်းသည်)

# ၃။ ပြန်စစ်
npm run i18n:data                     # EN လွတ် 0 / zh လွတ် 0 ရမည် (dropdown_options = canonical — ချန်)
curl -sk "https://$DOMAIN/api/public/properties?lang=en&per_page=1" | head -c 200   # title သည် English ဖြစ်ရမည်
curl -sk "https://$DOMAIN/api/public/properties?lang=zh&per_page=1" | head -c 200   # title သည် 中文 ဖြစ်ရမည်
```

## 6️⃣ ဟောင်း ဒေတာ ပြုပြင်ရေး — ဈေးနှုန်း / 1sqft ဈေး ပြန် တွက် (Excel bug မပြင်မီ တင်ခဲ့သည့် row)

```bash
cd $APP/server
npm run props:repair                    # dry-run — ဈေး < 1 သိန်း · 1sqft ဈေး ဗလာ/မဖြစ်နိုင်သည့် row စာရင်း
npm run props:repair -- --json | head -60   # row အားလုံး စစ်ရန်
npm run props:repair -- --apply         # တကယ် ရေး (data/props-repair-backup-<ts>.json သိမ်း)
npm run props:repair                    # ပြန်စစ် — "ပြင်ရန် မရှိပါ" ဖြစ်ရမည် (idempotent)
```

* **အရင် backup ရေးပါ** — database dump အပြင် `data/props-repair-backup-*.json` က ထို row များ၏ မူရင်း `price`/`price_per_sqft` ကို သိမ်းထားသဖြင့် `npm run props:repair -- --restore=data/<file>.json` ဖြင့် ပြန်ထည့်နိုင်သည်။
* 🔎 **အလိုအလျောက် မပြင် ရသည့် row များ** — ဈေးနှုန်း 10 သိန်းအောက် (`lowPrice`) နှင့် 1sqft ဈေး တွက်ချက်မှုနှင့် ၃ ဆ ကျော် ကွာသည့် (`inconsistent`) row များကို report တွင် ပြရုံသာ — ကိုယ်တိုင် စစ်ပြီး ဖောင်/Admin မှ ပြင်ပါ။
* ⚠️ production တွင် ဒုတိယ အကြိမ် run လျှင် (`--apply`) ထပ် ရှာသည့် row မရှိသင့်ပါ — ရှိလျှင် တင်သွင်းထားသည့် အသစ် ဒေတာ ဖြစ်နိုင်သဖြင့် `--json` ဖြင့် ဖိုင် စစ်ပြီးမှ ဆက်ပါ။

## 7️⃣ မြေပုံဧရိယာ ပြန်တွက် (area.js bug — 2026-09-23)

```bash
cd $APP/server
npm run polygon:areas                  # dry-run — ဘယ် row ကွာနေလဲ (မူလ ~၉ ဆ သေး)
npm run polygon:areas -- --apply        # တကယ် ရေး (data/polygon-areas-<ts>.json သိမ်း)
npm run polygon:areas                   # ပြန်စစ် — "ပြင်ရန် မရှိပါ" ဖြစ်ရမည်
```

* အိမ်ခြံမြေ စာရင်းများတွင် **မြေပုံဆွဲထားပြီးသား** (polygon ရှိသည့်) row များ၏ ဧရိယာသည် အရင် ~၉ ဆ သေးခဲ့သည် — `polygon` မှ ပြန်တွက်ပေးသည် (`polygon` ကို မထိ · ဧရိယာ ၃ ကော်လံသာ)။
* မ run မီ **database dump** ယူပါ (backup ဖိုင် ရှိသော်လည်း dump က ပိုလုံခြုံ)။

## 8️⃣ QGIS အကွက်များ → စာရင်း မြေပုံ polygon

```bash
cd $APP/server
npm run qgis:plots -- inspect --src=/path/to/qgis2web_export   # အကွက် စာရင်း
npm run qgis:plots -- match --src=/path/to/qgis2web_export      # စာရင်း ↔ အကွက် တွဲချက် (dry-run)
npm run qgis:plots -- apply --apply --src=/path/to/qgis2web_export
```

* QGIS/qgis2web export folder ကို server ပေါ် upload လုပ်ပြီးမှ run ပါ (`--src=` မပေးလျှင် `%TEMP%/qgis2web` ထဲက နောက်ဆုံး export ကို ရှာသည် — server ပေါ်တွင် မရှိသဖြင့် `--src=` လိုသည်)။
* `--apply` သည် polygon ရှိပြီးသား row ကို **မထိ** (`--overwrite` ဖြင့်သာ ထိ) · backup `data/qgis-plot-apply-<ts>.json` → `npm run qgis:plots -- --restore=<file>`။

> **မှတ်ချက် (2026-09-23)** — မြေပုံပေါ် **အကွက် layer ပြခြင်း** အတွက် ဤ CLI **မလိုတော့ပါ** — Admin → မြေပုံ → "QGIS တင်သွင်းရန်" မှ zip တင်ရုံသာ (DB `plot_layers` · auto-update ၆၀ စက္ကန့်) — အသေးစိတ် `PROJECT-GUIDE.md` § (က)။ ဤ §8 CLI သည် စာရင်း row ↔ အကွက် **တွဲချက်** (match) အတွက်သာ ကျန်ရှိသည်။

* မြန်မာမူရင်း ကော်လံများကို **လုံးဝ မ UPDATE** — `i18n` JSONB သာ ရေးသည် (ဘာသာပြန် ဖျက်လျှင်လည် မြန်မာမူရင်း ရှိနေသည်)။
* `--apply` သည် **idempotent** — ထပ် run လျှင် ဘာမှ မ ပြောင်း (ရှိပြီးသား ဘာသာပြန် မဖျက်)။
* glossary ထဲ မရှိသေးသည့် စာသားများကို `--apply` မတိုင်မီ (dry-run တွင်) ပြသည် —
  ဖြည့်ရန် ထို စာသားနှင့် ဘာသာပြန်ကို `server/data/i18n-translations.json` ထဲ ထည့်ပါ (သို့) Admin ဖောင်မှ တစ်ခုချင်း။
* Admin CRUD တွင် `?lang=` မပါသဖြင့် admin ဖောင်သည် မြန်မာမူရင်း ကိုသာ ဖတ်/သိမ်းသည် — ဤဖြည့်ခြင်းကြောင့် ဒေတာ မလွဲပါ။

---

*Runbook — audit checklist #6/#10/#17 လက်တွေ့ စစ်ဆေးရန် (2026-09-14 · data i18n §5 — 2026-09-22) · အသေးစိတ် ရှင်းလင်းချက် — `DEPLOYMENT.md`*

---

## 9️⃣ Restore Recovery Inspection (MA-03 Package 5)

### Read-only recovery inspection

The server performs a read-only restore recovery scan at startup. It inspects:

- `server/backups/restore-staging`
- `server/backups/restore-replaced`

The scan reports unresolved restore journals. It does not repair, recover, promote, roll back, clean, or delete artifacts.

All restore types, including JSON-only upload restores (`restoreKind: "upload-json"`), write a journal under `server/backups/restore-staging` before destructive database work. Journal writes use exclusive temporary files, complete writes with file fsync, atomic rename, and directory fsync where the platform supports it. Failed and unknown outcomes preserve the staging directory, journal, and recovery evidence; successful completion cleans artifacts only after durable completion state is recorded. Incomplete `.tmp` files are ignored by recovery inspection.

Request a fresh scan with:

```bash
curl -sk -X POST https://$DOMAIN/api/backup/restore-recovery/rescan -H "Authorization: Bearer $TOKEN"
```

This endpoint requires authentication and the `backup.manage` permission. It accepts no filesystem paths or roots.

The response includes:

- `recoveries`
- `scan.source`
- `scan.scannedAt`
- `scan.status`

`source` is `startup` or `rescan`. `status` is `success` or `failed`. A failed rescan returns HTTP 500. Failed rescans do not overwrite the last successful findings.

### Commit outcome states

A restore can report these database commit states:

- `staged`
- `db-committed`
- `promoting`
- `completed`
- `failed`
- `failed-lock-lost-after-db-commit`
- `commit-outcome-unknown`

`commit-outcome-unknown` means PostgreSQL may have committed, but the application cannot prove it. Preserve all staging files, replaced files, and journals. Do not retry or clean automatically.

### Durable restore attempt marker

Each restore attempt receives a unique attempt ID. The marker is written inside the same PostgreSQL transaction as the restored data. A committed marker proves that the attempt committed. A rolled-back transaction leaves no committed marker.

Reconciliation uses a fresh PostgreSQL connection after the original transaction connection is no longer usable:

- Marker exists and matches the attempt: the database transaction committed.
- Marker is conclusively absent after a successful authoritative query: the transaction did not commit.
- Database unavailable, query failure, or inconclusive evidence: retain `commit-outcome-unknown`.

A failed query is never treated as proof that a marker does not exist.

### Operator handling

- Confirmed committed transaction: inspect database state and preserved artifacts before any manual action.
- Conclusively uncommitted transaction: recovery artifacts may be reviewed and cleaned only after evidence confirms rollback.
- Unknown outcome: preserve artifacts and require manual operator intervention.
- Do not delete recovery artifacts before reconciliation.

### Platform and coverage limitations

- File-symlink protection is not fully verified on Windows; file-symlink creation tests skip on this host.
- Directory junction tests do not prove file-symlink protection.
- Linux-native symlink and filesystem behavior, actual power-loss durability, and real PostgreSQL `COMMIT` connection loss are not verified on this Windows host.
- The isolated PostgreSQL reconciliation test uses a local test database only; it does not prove production crash recovery.
- Direct upload-restore journal-boundary behavior is tested through focused unit tests and isolated database reconciliation, not a real PostgreSQL network failure.
- Reset path validation cannot eliminate the final validation-to-unlink race on platforms without directory-relative no-follow unlink APIs (Node has no `unlinkat`); containment and symlinks are revalidated immediately before deletion.

### Migration 049 rollback policy

- Do not run `rollbackLast` for migration 049 in production while `restore_attempt_markers` contains rows.
- The migration runner now blocks rollback of `049_restore_attempt_markers` when marker rows exist.
- Override is possible only with `ALLOW_RESTORE_MARKER_ROLLBACK=true` after exporting/reconciling markers.
- Never delete unresolved recovery evidence without reconciliation.

## 🔟 Backup Creation, Integrity, and Retention (MA-04)

- Every route under `/api/backup` requires an authenticated administrator with `backup.manage`.
- **Local JSON backup:** `POST /api/backup/create` (or Admin → Backup) creates `backup_<timestamp>.json` under `server/backups`, stores a row in `backups`, and records the note. The JSON contains `app`, `version`, `created_at`, `note`, `data`, and optional `integrity` metadata.
- **Full ZIP backup:** `POST /api/backup/create-download` requires `idempotency_key` (or `idempotencyKey`) and writes an encrypted archive containing `backup.json`, `manifest.json`, and `uploads/`. The temporary archive is created under `umtk-tmp` with mode `0600` and is deleted after streaming.
- **Integrity validation:** new backups carry `integrity: { algorithm: "hmac-sha256", digest: "<64 lowercase hex>" }` keyed by `BACKUP_INTEGRITY_SECRET`, falling back to `JWT_SECRET`. Restore validates the digest in constant time. A present but invalid metadata/digest fails closed. Legacy backups without `integrity` remain readable for compatibility, but they are not tamper-evident. Keep the integrity key stable so older backups can still be verified.
- **Encryption is mandatory:** full ZIP creation requires `zip_password`. Missing or undecryptable configuration returns `503` and never creates or streams an unencrypted full backup.
- **Storage and retention:** `server/backups` is created with mode `0700`; ensure the host account and backup directory permissions remain restrictive. `auto_backup_keep` defaults to `30` and is clamped to `1..500`; old backup files and registry rows are pruned after a new local backup. Keep an off-host copy for disaster recovery and do not rely only on local server disk.
- **Operator check:** create a backup, download it, verify the expected file size/format, and restore it into an isolated test environment before relying on it. Never upload or paste a backup containing real data into an untrusted location.

## 1️⃣1️⃣ ZIP Password Management (MA-04)

- Required setting name: `zip_password` (admin primary account password used for ZIP encryption). Required server key: `SETTINGS_ENCRYPTION_KEY` for encrypted secret storage.
- Check configuration without revealing the value: `GET /api/backup/zip-password-status` returns only `{ "set": true|false }`.
- Set or rotate through the primary admin flow (`POST /api/backup/zip-password` or Admin → Backup). The supplied password must be at least 8 characters and must match the primary admin password. The value is stored encrypted and must not be logged, printed, committed, or copied into tickets.
- If `zip_password` is missing, undecryptable, or the primary admin password changes unexpectedly, backup creation and cloud upload fail closed with a controlled error. Verify `zip-password-status` returns `set: true` after any admin password change.
- Treat password-protected archives as sensitive. Store them with restrictive permissions, transfer them only over approved channels, and never write the password beside an archive.

## 1️⃣2️⃣ Restore Authorization and Confirmation (MA-04)

- All restore routes require authentication and `backup.manage`. Restore is always a two-step flow.
- **Prepare:** upload a JSON/ZIP with `POST /api/backup/restore/prepare` (or call `/api/backup/restore` without a token and receive `409`). The response contains `confirmationToken`, `expiresAt`, and `requiredConfirmation: "RESTORE"`. The token is bound to the requesting administrator, expires after 5 minutes, and is single-use.
- **Confirm:** call `POST /api/backup/restore/confirm` with `confirmationToken` and `confirmationText: "RESTORE"`. A token used by another administrator returns `403`; a wrong typed phrase, expired token, or replayed token is rejected. By-ID restore uses `POST /api/backup/:id/restore/prepare` followed by `POST /api/backup/:id/restore/confirm` with the same confirmation rules.
- **Operation binding:** every confirmation is bound to its restore kind and, for by-ID restore, the exact backup ID. Every confirm route passes that expected operation into the database consume predicate/transaction; wrong kind, wrong backup ID, or mismatched route/plan is rejected without consuming a valid token.
- **Audit and restore safety:** `restore_confirmations` intentionally has no foreign keys to `users` or `backups`; a destructive restore replaces rows in those tables and must never cascade-delete active confirmation state or consumed audit rows.
- **Path roots and fail-closed validation:** `UPLOAD_DIR` contains restored upload destinations, `BACKUP_DIR` contains by-ID backup files, `RESTORE_STAGING_ROOT` contains per-confirmation staging directories including the temporary uploaded backup file and staged files, and `RESTORE_REPLACED_ROOT` contains replaced-file backups. All four must be non-empty, absolute, existing, non-symlinked directories. Restore upload files are validated as direct children of a `restore-upload-*` staging directory under `RESTORE_STAGING_ROOT`; rejected uploads are removed on request close, and successful or expired confirmations remove the staging directory. Paths are validated before issue, inside the consume transaction before commit, and again immediately before filesystem work. Traversal, symlinked components, realpath escapes, and wrong-root paths return `400`/`503` and never delete outside the configured root.
- **Multi-instance shared storage:** for more than one instance that can serve upload restore, all instances must share the same upload, backup, restore-staging, and restore-replaced filesystem and explicitly set `UPLOAD_DIR`, `BACKUP_DIR`, `RESTORE_STAGING_ROOT`, and `RESTORE_REPLACED_ROOT` in the environment. Set `RESTORE_REQUIRE_SHARED_STORAGE=1` (or `MULTI_INSTANCE=1`) to force startup/preparation to fail closed with `503` when any of these roots is not explicitly configured. A common path string alone does not prove shared storage; verify the mount externally before enabling multi-instance upload restore. Database-backed confirmation tables do not make upload restore safe without shared filesystem state.
- **Ownership and permissions:** run the app account as the owner of these roots with mode `0700` (or stricter); do not place them under world-writable or symlinked parents. Prefer dedicated mounts for `UPLOAD_DIR`, `BACKUP_DIR`, `RESTORE_STAGING_ROOT`, and `RESTORE_REPLACED_ROOT`.
- Prepare validates the backup and integrity metadata, creates the recovery journal/staging area before destructive work, and holds restored files for confirmation. Execution is serialized with the PostgreSQL restore advisory lock; the lock does not make database and filesystem changes atomic.
- **Expiry and cleanup:** PostgreSQL time is authoritative for issue/get/consume/prune. Consumed rows are retained for audit (7 days) unless artifacts or journals still exist. Expired unconsumed rows past a 5-minute grace period can be cleaned only when no other confirmation, live restore, or recovery journal references their staging/replaced/upload artifacts. Cleanup takes a transaction advisory lock, deletes files before the row, does not follow symlinks, and retains replaced directories and unsafe/unknown artifact types for operator handling. Retry cleanup after a crash is safe; never delete a journal, staging/replaced directory, or symlink manually while its outcome is unresolved.
- On success, the completion state is made durable before staging artifacts are removed. On failure or unknown commit outcome, keep the journal and staging/replaced directories for operator inspection. Never delete artifacts while an outcome is unresolved.
- **Rollback safety:** `053_restore_confirmations` down.sql fails closed with a database exception while any unexpired unconsumed confirmation exists. Wait for the 5-minute TTL or resolve active confirmations before rollback; never drop the table to discard active restore state.
- Use the read-only recovery endpoints in §9 to inspect state. `commit-outcome-unknown` requires manual reconciliation through the durable attempt marker; do not retry or clean automatically.

## 1️⃣3️⃣ Cloud Backup Operations (MA-04)

- **Configuration names (values are secrets and must never be printed):** Telegram Bot API uses settings `tg_enabled`, `tg_token`, `tg_chat_id`; MEGA uses `mega_enabled`, `mega_email`, `mega_password`, `mega_folder` (default folder name `umtk-backups`). MTProto selectors/env names are `TELEGRAM_TRANSPORT`, `TELEGRAM_MT_PROTO_ENABLED`, `TELEGRAM_API_ID`, `TELEGRAM_API_HASH`, `TELEGRAM_BOT_TOKEN` (or `tg_token`), `TELEGRAM_MT_PROTO_PEER` (or `tg_chat_id`), and `TELEGRAM_MT_PROTO_SESSION`.
- Missing or incomplete destination configuration does not block server boot; scheduled uploads skip when no destination is configured, and an explicitly selected MTProto configuration with missing/invalid values fails closed without silently falling back to Bot API.
- Upload attempts use durable claims and leases in `cloud_backup_attempts` (migrations 050–052). The logical idempotency key and `attempt_id` stay stable across retries/restarts. Ownership fencing prevents a stale worker from completing a claim it no longer owns. Expired never-started claims can be taken over; expired uploading/ambiguous claims fail closed and must be reconciled.
- Telegram Bot API has no provider-side lookup; MTProto uses persisted 64-bit `random_id` and duplicate/unknown outcomes remain ambiguous. MEGA lookup requires exactly one matching remote filename; multiple matches are not treated as success. Ambiguous uploads remain unresolved until reconciliation confirms a result; never invent a new key for the same logical retry.
- Check current state with `GET /api/backup/cloud-status` (optional `?backup_id=<id>`). Aggregate values are `cloud_pending`, `cloud_success`, `partial_cloud_success`, `all_cloud_failed`, `no_cloud_destination`, and `cloud_ambiguous`. Only `cloud_success` and `partial_cloud_success` are successful cloud outcomes; `cloud_pending` and `cloud_ambiguous` are not success.
- `/api/backup/create` returns local backup success plus tracked cloud metadata and starts the async upload only when pending status was durably persisted. `/api/backup/create-cloud` returns `201` only for full/partial success, `400` for no destination/all failed/persistence failure, and `409` for ambiguous outcome. Background reconciliation recovers claims/status evidence; it does not hide ambiguity.
- **Scheduler leadership and shutdown:** the single boot scheduler (`index.js` → `registerBackgroundJobs()` → `startCloudAutoBackup()`) wraps both the main backup timer and reconciliation timer with the scheduler leader-lock gate. Settings-driven rescheduling preserves that active wrapper and is serialized so repeated/concurrent reschedules cannot create duplicate timers. A non-leader cannot trigger upload/reconciliation side effects; leader loss blocks later provider work, and claim ownership fencing stops stale in-flight status updates. Shutdown stops all timers and releases only idle claims owned by that process instance; uploading or `ambiguous` claims are retained for lease expiry and reconciliation. Startup errors are logged and surfaced without marking the scheduler active; a temporary provider outage does not block web-server boot, and startup performs no immediate upload. Troubleshoot by checking logs for `[cloud-backup] scheduler startup failed`, leader-lock backend/fail mode, and `GET /api/backup/cloud-status`; do not force-release ambiguous claims.
- **Verification level:** focused unit, mock, and isolated PostgreSQL tests verify code behavior only. Real Telegram/MEGA acceptance requires an explicitly authorized environment, test credentials entered privately, and the operator checklist in the final MA-04 report. Do not claim provider acceptance from mocks.

## 1️⃣4️⃣ Migration Pre-deployment Checks (049 → 050 → 051 → 052 → 053)

- Required order: `049_restore_attempt_markers` → `050_cloud_backup_attempts` → `051_cloud_backup_claim_ownership` → `052_telegram_random_id` → `053_restore_confirmations`.
- Migration `049` creates `restore_attempt_markers` and is independent of 050. Migration `050` creates `cloud_backup_attempts`. Migrations `051` and `052` alter `cloud_backup_attempts`, so both depend on `050`; do not run them before 050 exists. Migration `053` creates `restore_confirmations` and is independent of 049–052; its down.sql refuses rollback while active unexpired unconsumed confirmations exist.
- Pre-deployment: take a verified local/off-host database backup first. Inspect the target read-only before starting the application:

```bash
# Read-only inspection (preferred over migrate:status, which ensures the schema_migrations table)
psql "$DATABASE_URL" -Atc "SELECT version, name, applied_at FROM schema_migrations WHERE version IN ('049','050','051','052','053') ORDER BY version;"
```

- Expected state before starting code that needs these features: all five rows `049`, `050`, `051`, `052`, `053` present in order. If rows are missing, partial, out of order, or report checksum/name mismatch, stop deployment before restarting the app and hand off to the authorized migration owner. Do not manually edit `schema_migrations`.
- Apply migrations only through the authorized deployment process, after backup and read-only verification. Check `schema_migrations` again after migration and confirm the five rows exist. Never run migration commands merely to inspect status.
- Rollback order is the reverse: `053` → `052` → `051` → `050` → `049`. Do not roll back `053` while unexpired unconsumed restore confirmations exist (down.sql fails closed; wait for the 5-minute TTL or resolve them safely first). Do not roll back `049` while `restore_attempt_markers` has rows; the runner blocks it unless `ALLOW_RESTORE_MARKER_ROLLBACK=true` is set after exporting and reconciling markers. Do not roll back 051/052 while unresolved cloud claims depend on their columns. Preserve recovery artifacts and stop the deployment if migration state is unexpected.
