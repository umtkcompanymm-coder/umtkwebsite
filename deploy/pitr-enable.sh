#!/usr/bin/env bash
# ============================================================
#  🕰️ UMTK — PostgreSQL PITR (WAL archiving) ဖွင့်ရန် (R14)
# ------------------------------------------------------------
#  ဘာကြောင့် — လက်ရှိ backup သည် **အချိန် တစ်ခုတည်း** (နေ့စဉ် dump) သာ ရသည် ⇒
#  dump နောက်ပိုင်း ၁၀ နာရီအတွင်း ဖြစ်သည့် အမှား (မှားဖျက်ခြင်း · mass update)
#  ကို ပြန်မရနိုင်ပါ — RPO ကို နာရီအလိုက် ချုံ့ရန် WAL archive လိုသည်။
#  ဤ script ကို run လျှင် — `wal_level=replica` · `archive_mode=on` ·
#  `archive_command` (ကို archive dir သို့ copy) · `archive_timeout=900` (၁၅ မိနစ် ⇒ RPO ≤ 15m)。
#
#  သုံးပုံ —
#    bash deploy/pitr-enable.sh              # dry-run — ဘာပြောင်းမည် ပြသာ (မ ပြောင်)
#    sudo bash deploy/pitr-enable.sh --apply # တကယ် ပြောင်း (archive_mode အတွက် restart လို)
#
#  ⚠️ archive_mode ကို ဖွင့်ခြင်းသည် **restart** လိုသည် (reload မလုံလောက်) —
#     ထို့ကြောင့် `--apply` ကို maintenance window တွင် run ပါ။ nginx/PgBouncer က
#     ခဏ ကျသွားနိုင်သည် (app ၂ ခု ရှိသဖြင့် rolling လုပ်နိုင်သည်)။
#  ပြန်ဖျက်ရန် — `archive_mode=off` ပြန်ထား + restart။ ဤဖိုင် ရေးသည့် drop-in
#     ကို ဖျက်လျှင် ရသည် — `${PG_CONF_D%/postgresql.conf}/conf.d/99-umtk-pitr.conf`
# ============================================================
set -euo pipefail

APPLY=0
for a in "$@"; do
  case "$a" in
    --apply) APPLY=1 ;;
    --dry-run) APPLY=0 ;;
    -h|--help) sed -n '2,26p' "$0"; exit 0 ;;
    *) echo "❌ မ သိေသာ argument: $a"; exit 2 ;;
  esac
done

ARCHIVE_DIR="${ARCHIVE_DIR:-/opt/realestate-backups/wal}"
PG_SERVICE="${PG_SERVICE:-postgresql}"
PG_PORT="${PG_PORT:-5432}"
# ⚠️ archive_timeout သည် "WAL မ ပြည့်လျှင်" အတင်းဖြတ်ချိန် — ၃၀၀ စက္ကန့်ဖြင့် ငြိမ်နေသော DB ပင်
# နေ့စဉ် ၂၈၈ ဖိုင် × 16 MB ≈ 4.6 GB WAL ထွက် ⇒ retention (KEEP ရက်) နှင့် တွဲတွက်ရမည်။
# ၉၀၀ စက္ကန့် = ~1.5 GB/နေ့ · RPO ≤ 15m (RPO ≤ 24h ပန်းတိုင်ထက် ပိုကောင်း)။
ARCHIVE_TIMEOUT="${ARCHIVE_TIMEOUT:-900}"
PG_USER="${PG_USER:-postgres}"

log() { printf '%s %s\n' "$(date -u +%FT%TZ)" "$*"; }
die() { log "❌ $*"; exit 1; }

[ "$(id -u)" = 0 ] || die "root ဖြင့် run ပါ (sudo bash $0 ${APPLY:+--apply})"

# ① PG bin — psql ရှိသည့် ဖိုဒါ
PG_BIN="$(dirname "$(readlink -f "$(command -v psql || true)" 2>/dev/null)")"
[ -x "${PG_BIN:-}/psql" ] || PG_BIN="$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)"
[ -x "${PG_BIN:-}/psql" ] || die "psql မ တွေ့ — PATH / /usr/lib/postgresql/*/bin"

# ② ချိတ်ဆက်မှု — root သည် peer auth (`local all all peer`) ဖြင့် postgres role သို့ မ ဝင်နိုင်ပါ
#    (OS user `root` နှင့် ကိုက်သည့် DB role မ ရှိ)။ ထို့ကြောင့် ၃ လမ်း အစီအစဉ်ဖြင့် ရှာသည် —
#      ① `PG_CONN` (DSN) ပေးထားလျှင် ၎င်း ② postgres peer (root မ ဟုတ်လျှင်)
#      ③ `server/.env` ထဲက `DATABASE_URL` (app user)။
#    ⚠️ app user (reapp) သည် superuser မ ဟုတ်သဖြင့် `SHOW config_file/data_directory` မ ရ —
#       ထို အခါ Debian/Ubuntu layout (`pg_lsclusters`) မှ လမ်း ကောက်သည်။
#    (ဤ ပြင်ဆင်ချက် မ ရှိလျှင် script က psql ကျသည့် နေရာတွင် အသံတိတ် exit 2 ဖြစ်ခဲ့သည် —
#     2026-12-02 prod တွင် `bash deploy/pitr-enable.sh` → exit 2 · output ဗလာ)
APP_DIR="${APP_DIR:-/opt/realestate}"
PSQL_DSN="${PG_CONN:-}"
if [ -z "$PSQL_DSN" ] && ! "$PG_BIN/psql" -w -p "$PG_PORT" -U "$PG_USER" -tAc 'SELECT 1' >/dev/null 2>&1; then
  if [ -f "$APP_DIR/server/.env" ]; then
    PSQL_DSN="$(set -a; . "$APP_DIR/server/.env" >/dev/null 2>&1; printf '%s' "${DATABASE_URL:-}")"
  fi
fi
psql_q() {  # $1 = SQL → trimmed single value (မ ရ/ခွင့်မ ရလျှင် ဗလာ · script ကို မ သတ်ရ)
  if [ -n "$PSQL_DSN" ]; then
    "$PG_BIN/psql" -w "$PSQL_DSN" -tAc "$1" 2>/dev/null | tr -d '[:space:]' || true
  else
    "$PG_BIN/psql" -w -p "$PG_PORT" -U "$PG_USER" -tAc "$1" 2>/dev/null | tr -d '[:space:]' || true
  fi
}

# `SHOW config_file`/`data_directory` ကို app user ဖြင့် မ ရနိုင် (superuser-only) ⇒ ဗလာ ပြန်မည့်
# အခြေအနေကို `|| true` ဖြင့် ခွင့်ပြု (2026-12-02 — မ ပါလျှင် `set -e` က အသံတိတ် သတ်ခဲ့သည်)
CONF_FILE="$(psql_q 'SHOW config_file')"
DATA_DIR="$(psql_q 'SHOW data_directory')"
CUR_ARCHIVE_MODE="$(psql_q 'SHOW archive_mode')"
CUR_WAL_LEVEL="$(psql_q 'SHOW wal_level')"
[ -n "$CUR_ARCHIVE_MODE" ] || die "PostgreSQL သို့ မ ချိတ်နိုင် — PG_CONN (DSN) ပေးပါ (သို့) $APP_DIR/server/.env ထဲ DATABASE_URL ရှိရမည်"
if [ -z "$CONF_FILE" ] || [ -z "$DATA_DIR" ]; then
  CLUSTER_ROW="$(pg_lsclusters -h 2>/dev/null | awk -v p="$PG_PORT" '$3==p {print; exit}')"
  [ -n "$CLUSTER_ROW" ] || die "config_file မ ရ — pg_lsclusters မှလည်း မ တွေ့ (port $PG_PORT)"
  set -- $CLUSTER_ROW     # ver cluster port status owner datadir logfile
  CONF_FILE="${CONF_FILE:-/etc/postgresql/$1/$2/postgresql.conf}"
  DATA_DIR="${DATA_DIR:-$6}"
  log "ℹ️ superuser မ ဟုတ်ဘဲ ချိတ်သည် — config/data လမ်းကို pg_lsclusters မှ ကောက်သည်"
fi
[ -f "$CONF_FILE" ] || die "config_file မ တွေ့ ($CONF_FILE)"
[ -n "$DATA_DIR" ] || die "data_directory မ ရ"

CONF_DIR="$(dirname "$CONF_FILE")"
DROP_IN="$CONF_DIR/conf.d/99-umtk-pitr.conf"
# PostgreSQL သည် conf.d/ ကို အလိုအလျောက် ဖတ်သည် (Debian/Ubuntu ပုံစံ) —
# မ ဖတ်လျှင် (non-Debian) postgresql.conf ထဲ တိုက်ရိုက် ရေးရန် သတိပေး
INCLUDE_OK=0
grep -qE "^\s*include_dir\s*=\s*'conf\.d'" "$CONF_FILE" 2>/dev/null && INCLUDE_OK=1

cat <<EOF
── PITR အခြေအနေ ─────────────────────────────
 PG bin        : $PG_BIN
 config_file   : $CONF_FILE
 data_directory: $DATA_DIR
 archive_mode  : $CUR_ARCHIVE_MODE   (လိုချင်: on)
 wal_level     : $CUR_WAL_LEVEL      (လိုချင်: replica)
 archive dir   : $ARCHIVE_DIR
 include_dir   : $([ "$INCLUDE_OK" = 1 ] && echo "ရှိ (conf.d ကို ဖတ်သည်)" || echo "မ ရှိ — drop-in မ အလုပ်၊ postgresql.conf ကို လက်ဖြင့် ပြင်ရမည်")
EOF

if [ "$CUR_ARCHIVE_MODE" = "on" ] && [ "$CUR_WAL_LEVEL" = "replica" ] && [ -f "$DROP_IN" ]; then
  log "✅ PITR ဖွင့်ပြီးသား — ဘာမှ မ ပြောင်း (idempotent)"
  "$PG_BIN/psql" -p "$PG_PORT" -U "$PG_USER" -tAc "SELECT archived_count, last_archived_wal, last_failed_wal FROM pg_stat_archiver" || true
  exit 0
fi

if [ "$INCLUDE_OK" != 1 ]; then
  die "conf.d/ ကို မ ဖတ်ပါ — အလိုအလျောက် မ ရေးတော့ပါ။ postgresql.conf ထဲ ဤ ၄ ကြောင်း ကို လက်ဖြင့် ထည့်ပါ:
  wal_level = replica
  archive_mode = on
  archive_command = 'test ! -f $ARCHIVE_DIR/%f && cp %p $ARCHIVE_DIR/%f'
  archive_timeout = $ARCHIVE_TIMEOUT"
fi

if [ "$APPLY" != 1 ]; then
  log "🔎 dry-run — ပြောင်းမည့် အချက်များ:"
  echo "  ① mkdir -p $ARCHIVE_DIR && chown $PG_USER:$PG_USER $ARCHIVE_DIR && chmod 700 $ARCHIVE_DIR"
  echo "  ② $DROP_IN ရေးမည်:"
  echo "       wal_level = replica"
  echo "       archive_mode = on"
  echo "       archive_command = 'test ! -f $ARCHIVE_DIR/%f && cp %p $ARCHIVE_DIR/%f'"
  echo "       archive_timeout = $ARCHIVE_TIMEOUT"
  echo "  ③ service $PG_SERVICE restart   # archive_mode ကို ဖွင့်ရန် restart လို"
  echo "  ④ verify: pg_switch_wal() → pg_stat_archiver.archived_count တိုး + $ARCHIVE_DIR ထဲ ဖိုင် ရှိ"
  log "ပြောင်းရန် — sudo bash $0 --apply"
  exit 0
fi

# ② archive dir
install -d -m 700 -o "$PG_USER" -g "$PG_USER" "$ARCHIVE_DIR"
install -d -m 755 -o "$PG_USER" -g "$PG_USER" "$CONF_DIR/conf.d"

# ③ drop-in config
cat > "$DROP_IN" <<CONF
# 🕰️ UMTK — PITR / WAL archiving (R14 · deploy/pitr-enable.sh က ဖန်တီးသည်)
# ဖျက်ရန် — ဤဖိုင် ဖျက် + service $PG_SERVICE restart
wal_level = replica
archive_mode = on
archive_command = 'test ! -f $ARCHIVE_DIR/%f && cp %p $ARCHIVE_DIR/%f'
archive_timeout = $ARCHIVE_TIMEOUT
CONF
chown "$PG_USER:$PG_USER" "$DROP_IN"
chmod 640 "$DROP_IN"
log "✅ config ရေးပြီး — $DROP_IN"

# ④ restart (archive_mode ကို ဖွင့်ရန်) + verify
systemctl restart "$PG_SERVICE"
for _ in $(seq 1 30); do
  "$PG_BIN/pg_isready" -p "$PG_PORT" -q && break
  sleep 1
done
"$PG_BIN/pg_isready" -p "$PG_PORT" -q || die "restart ပြီးနောက် PostgreSQL မ ရ — journalctl -u $PG_SERVICE"

MODE_AFTER="$(psql_q 'SHOW archive_mode')"
[ "$MODE_AFTER" = "on" ] || die "archive_mode = $MODE_AFTER (လိုချင်: on) — config မ ဖတ်ခဲ့"

BEFORE="$(psql_q 'SELECT archived_count FROM pg_stat_archiver')"
# pg_switch_wal() ကို superuser / pg_operate သာ ခေါ်နိုင် — app user ဖြင့် ဗလာ ပြန်မည်
SWITCHED="$(psql_q 'SELECT pg_switch_wal()')"
VERIFY_SECONDS="${VERIFY_SECONDS:-120}"
AFTER="$BEFORE"
for _ in $(seq 1 "$VERIFY_SECONDS"); do
  AFTER="$(psql_q 'SELECT archived_count FROM pg_stat_archiver')"
  [ "${AFTER:-0}" -gt "${BEFORE:-0}" ] && break
  sleep 1
done
FILES="$(find "$ARCHIVE_DIR" -maxdepth 1 -type f -name '0000*' 2>/dev/null | wc -l)"
if [ "${FILES:-0}" -gt 0 ] && [ "${AFTER:-0}" -gt "${BEFORE:-0}" ]; then
  log "✅ PITR ဖွင့်ပြီး — archived_count ${BEFORE:-?} → ${AFTER:-?} · WAL ဖိုင် $FILES"
elif [ -z "$SWITCHED" ]; then
  # superuser မ ဟုတ်လျှင် WAL switch ကို မ တွန်းနိုင် — `archive_timeout` ပြည့်လျှင် ကိုယ်တိုင် archive ဖြစ်မည်
  log "⚠️ WAL switch ကို မ ခေါ်နိုင် (superuser မ ဟုတ်) — archive_timeout ${ARCHIVE_TIMEOUT}s အတွင်း ကိုယ်တိုင် archive ဖြစ်မည်"
  log "   စစ်ရန် — psql \"\$PG_CONN\" -c 'SELECT archived_count,last_archived_wal,last_failed_wal FROM pg_stat_archiver'"
else
  die "archive မ ဖြစ် — archived_count ${BEFORE:-?} → ${AFTER:-?} · WAL ဖိုင် ${FILES:-0} (postgres log ထဲ archive error စစ်ပါ)"
fi
log "⚠️ သတိ — base backup + WAL retention မပါဘဲ archive ကို ရေရှည် မ ထားပါ (disk ပြည့်နိုင်) ⇒ နောက် အဆင့် ကို ချက်ချင်း လုပ်"
log "နောက် အဆင့် — bash deploy/pitr-basebackup.sh (base backup) + bash deploy/pitr-restore-drill.sh (စမ်း) · cron အတွက် — bash deploy/install-pitr-cron.sh"
