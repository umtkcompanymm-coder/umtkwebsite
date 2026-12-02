#!/usr/bin/env bash
# ============================================================
#  ☁️  UMTK — DB-only off-site backup (A4)
# ------------------------------------------------------------
#  ဘာကြောင့် — local cron (`/etc/cron.d/realestate-backup`) က dump ကို
#  **တူ host ပေါ်** သာ သိမ်းသည် ⇒ host/VPS ပျက်လျှင် dump ပါ ပျောက်သည်
#  (cloud_auto က full ZIP 773 MB ကို ၂၄ နာရီတစ်ခါ ပို့သည် — ပြန်တင်ရာတွင် ကြီးလှသည်)။
#  ဤ script က **DB-only** dump (gzip ~1–5 MB) ကို နေ့စဉ် ဖန်တီး → integrity စစ် →
#  Telegram/MEGA (settings) သို့ ပို့ → 30 ရက် ထိန်း။
#
#  cron (တစ်ကြိမ်) — bash deploy/install-offsite-db-cron.sh
#  လက်ဖြင့် စမ်း — bash deploy/offsite-db-dump.sh
#  log — /var/log/realestate-offsite-db.log
# ============================================================
set -euo pipefail

APP_DIR="${APP_DIR:-/opt/realestate}"
OUT_DIR="${OUT_DIR:-/opt/realestate-backups/offsite}"
KEEP_DAYS="${KEEP_DAYS:-30}"
PGPASSFILE="${PGPASSFILE:-/root/.pgpass}"
DB_HOST="${DB_HOST:-127.0.0.1}"
DB_PORT="${DB_PORT:-5432}"        # ⚠️ dump ကို PgBouncer (6432) မ ဖြတ်ရ — session-level pg_dump
DB_USER="${DB_USER:-reapp}"
DB_NAME="${DB_NAME:-realestate_db}"
MIN_TABLES="${MIN_TABLES:-40}"
export PGPASSFILE

STAMP="$(date -u +%F)"
TMP="$OUT_DIR/.db-$STAMP.dump.part"
OUT="$OUT_DIR/db-$STAMP.dump.gz"
mkdir -p "$OUT_DIR"

log() { printf '%s %s\n' "$(date -u +%FT%TZ)" "$*"; }

[ -f "$PGPASSFILE" ] || { log "❌ $PGPASSFILE မ ရှိ"; exit 1; }

# ① dump (custom format) → gzip
pg_dump -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" -d "$DB_NAME" -F c -f "$TMP"
TABLES=$(pg_restore -l "$TMP" | grep -c 'TABLE DATA' || true)
if [ "${TABLES:-0}" -lt "$MIN_TABLES" ]; then
  log "❌ integrity ကျ — TABLE DATA $TABLES < $MIN_TABLES"
  rm -f "$TMP"
  exit 1
fi
gzip -9 -c "$TMP" > "$OUT"
rm -f "$TMP"
BYTES=$(stat -c '%s' "$OUT")

# ② off-site (Telegram/MEGA — settings မှ)
UPLOAD_RC=0
( cd "$APP_DIR/server" && node scripts/upload-offsite.mjs "$OUT" ) || UPLOAD_RC=$?

# ③ retention — 30 ရက်
find "$OUT_DIR" -name 'db-*.dump.gz' -mtime +"$KEEP_DAYS" -delete

log "✅ $OUT — $(numfmt --to=iec "$BYTES" 2>/dev/null || echo "$BYTES bytes") · table data $TABLES · off-site rc=$UPLOAD_RC"
[ "$UPLOAD_RC" = 0 ] || exit "$UPLOAD_RC"
