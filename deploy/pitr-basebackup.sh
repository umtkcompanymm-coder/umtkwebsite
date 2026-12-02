#!/usr/bin/env bash
# ============================================================
#  🕰️ UMTK — PostgreSQL base backup (PITR ၏ အခြေ) (R14)
# ------------------------------------------------------------
#  WAL archive ကို ပြန်လည် အသုံးချရန် **base backup တစ်ခု** လိုသည် —
#  ၎င်း backup ရှိသည့် အချိန်မှစ၍ WAL များကို replay လုပ်ပြီး မိမိလိုချင်သည့်
#  အချိန်သို့ ပြန်ရောက်နိုင်သည်။ ထို့ကြောင့် base backup ကို နေ့စဉ် (သို့) ၂ ရက်တစ်ခါ
#  ဖန်တီးပြီး retention ထိန်းသည် (default ၇ ခု).
#
#  သုံးပုံ — bash deploy/pitr-basebackup.sh
#  cron  — bash deploy/install-pitr-cron.sh (နေ့စဉ် 03:40)
#  log   — /var/log/realestate-pitr-base.log
# ============================================================
set -euo pipefail

APP_DIR="${APP_DIR:-/opt/realestate}"
BASE_DIR="${BASE_DIR:-/opt/realestate-backups/base}"
WAL_DIR="${WAL_DIR:-/opt/realestate-backups/wal}"
KEEP="${KEEP:-7}"
PGPASSFILE="${PGPASSFILE:-/root/.pgpass}"
DB_HOST="${DB_HOST:-127.0.0.1}"
DB_PORT="${DB_PORT:-5432}"   # ⚠️ replication protocol — PgBouncer (6432) မ ဖြတ်ရ
DB_USER="${DB_USER:-reapp}"
MIN_BYTES="${MIN_BYTES:-5242880}"   # 5 MB အောက် = သံသယ (ဗလာ/ကျ)
export PGPASSFILE

log() { printf '%s %s\n' "$(date -u +%FT%TZ)" "$*"; }
die() { log "❌ $*"; exit 1; }

command -v pg_basebackup >/dev/null || die "pg_basebackup မ တွေ့"
[ -f "$PGPASSFILE" ] || die "$PGPASSFILE မ ရှိ (replication ခွင့်ပြုထားသည့် user လို)"

STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
DEST="$BASE_DIR/$STAMP"
TMP="$DEST.part"
mkdir -p "$BASE_DIR"
rm -rf "$TMP"
mkdir -p "$TMP"

# ① base backup — tar + gzip (`-Ft -z`) · WAL ကို stream ဖြင့် ပါ (`-X stream`)
#    ⇒ backup ကို ပြန်ဖြည်ရာတွင် WAL ဖိုင် ပါလာသဖြင့် consistent အခြေအနေ ရသည်
# `--no-password` — .pgpass မ ကိုက်လျှင် prompt ဖြင့် cron/SSH ကို မ ဆိုင်းရ (2026-12-02 တွင် hang ခဲ့)
if ! pg_basebackup -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" -D "$TMP" \
      -Ft -z -X stream -c fast --no-password -l "umtk-pitr-$STAMP" >/dev/null; then
  log "❌ pg_basebackup ကျ"
  # များသောအားဖြင့် — user တွင် REPLICATION မ ရှိ (သို့) .pgpass မ ကိုက် (2026-12-02 prod တွင် မိ)
  log "ℹ️ '$DB_USER' တွင် rolreplication မ ရှိလျှင် `DB_USER=postgres` + .pgpass ဖြင့် ပြန် run ပါ"
  log "   စစ်ရန် — psql — SELECT rolname, rolsuper, rolreplication FROM pg_roles;"
  rm -rf "$TMP"
  exit 1
fi

# ② integrity — base.tar.gz ရှိ/မရှိ + အရွယ် + `tar -tzf` ဖြင့် ဖတ်နိုင်
[ -f "$TMP/base.tar.gz" ] || { rm -rf "$TMP"; die "base.tar.gz မ ပါ"; }
BYTES=$(stat -c '%s' "$TMP/base.tar.gz")
[ "$BYTES" -ge "$MIN_BYTES" ] || { rm -rf "$TMP"; die "base.tar.gz သေးလွန် ($BYTES < $MIN_BYTES)"; }
tar -tzf "$TMP/base.tar.gz" >/dev/null 2>&1 || { rm -rf "$TMP"; die "base.tar.gz ဖတ်၍ မ ရ (corrupt)"; }

# ③ ပြီးမှ အမည် ပြောင်း (atomic — ဖတ်နေသည့် drill က ကျပ်/မကျပ် မ ဖြစ်ရ)
mv "$TMP" "$DEST"
echo "$STAMP" > "$BASE_DIR/LATEST"
log "✅ $DEST — $(numfmt --to=iec "$BYTES" 2>/dev/null || echo "$BYTES bytes")"

# ④ retention — အသစ်ဆုံး $KEEP ခု သာ ထား
ls -1d "$BASE_DIR"/*/ 2>/dev/null | sort | head -n -"$KEEP" | while read -r old; do
  log "🧹 ဖျက် — $old"
  rm -rf "$old"
done

# ⑤ WAL retention — WAL ကို မ ရှင်းလျှင် archive dir က 16 MB × 288/နေ့
#    (archive_timeout=300) ဖြင့် ကြီးထွားပြီး disk ပြည့်မည်။ ပြန်နိုင်ရန် **အိုဆုံး ထားရှိသည့်
#    base backup** ၏ START WAL မတိုင်မီကို သာ ဖျက်သည် — အသစ်ဆုံး base မှ replay လိုသဖြင့်
#    အန္တရာယ် မ ရှိ (ထို base ကို ဖျက်လိုက်သည့် အခါမှ သက်ဆိုင်သည် — retention နှင့် တွဲထားသည်)။
OLDEST="$(ls -1d "$BASE_DIR"/*/ 2>/dev/null | sort | head -1)"
if command -v pg_archivecleanup >/dev/null && [ -n "${OLDEST:-}" ] && [ -d "$WAL_DIR" ]; then
  # backup_label တွင် LSN က `0/F000028 (file 00000001000000000000000F)` ပုံစံ —
  # ၂၄ လုံး WAL ဖိုင် အမည်က ကွင်းထဲ တွင်သာ ရှိသည် (2026-12-02 prod: LSN ကို ၂၄ လုံးဟု
  # မှားယွင်း ယူဆသဖြင့် retention အလုပ် မ လုပ်ခဲ့ ⇒ WAL ဖိုင် စုပုံနိုင်)
  START_WAL="$(tar -xOf "${OLDEST}base.tar.gz" backup_label 2>/dev/null \
    | sed -n 's/^START WAL LOCATION:.*(file \([0-9A-F]\{24\}\))/\1/p')"
  if [ -n "$START_WAL" ]; then
    BEFORE_N="$(find "$WAL_DIR" -maxdepth 1 -type f -name '0000*' | wc -l)"
    pg_archivecleanup "$WAL_DIR" "$START_WAL" >/dev/null 2>&1 || log "⚠️ pg_archivecleanup ကျ — WAL မ ရှင်း"
    AFTER_N="$(find "$WAL_DIR" -maxdepth 1 -type f -name '0000*' | wc -l)"
    log "🧹 WAL — $BEFORE_N → $AFTER_N ဖိုင် (base $(basename "${OLDEST%/}") မှ စ၍ ထား)"
  else
    log "⚠️ START WAL မ ရ — WAL retention ကို ကျော် (disk စောင့်ကြည့်ပါ)"
  fi
else
  log "⚠️ pg_archivecleanup မ ရ သို့ $WAL_DIR မ ရှိ — WAL retention ကို ကျော်"
fi

log "✅ base backup ပြီး · ထားရှိ $(ls -1d "$BASE_DIR"/*/ 2>/dev/null | wc -l) ခု"
