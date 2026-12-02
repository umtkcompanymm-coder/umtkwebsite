#!/usr/bin/env bash
# ============================================================
#  🧪 UMTK — PITR restore drill (R14 · **စမ်းသပ်မှု** — prod DB ကို မ ထိ)
# ------------------------------------------------------------
#  ဘာလုပ်သလဲ —
#   ① အသစ်ဆုံး base backup ကို temp ဖိုဒါသို့ ဖြည်
#   ② WAL archive မှ `restore_command` ဖြင့် replay (လိုလျှင် `recovery_target_time`)
#   ③ cluster ကို **သီးခြား port** (default 55432) တွင် ဖွင့်
#   ④ sentinel query (`properties` count) + replay အခြေအနေ တိုင်း
#   ⑤ ရပ်ပြီး temp ဖိုဒါ ဖျက် (SKIP_CLEANUP=1 ဆိုလျှင် ချန်ထား)
#
#  ⚠️ prod DB / prod port / PGDATA ကို လုံးဝ မ ထိ — DRILL_DIR ကို mktemp ဖြင့် ဖန်တီးသည်။
#  သုံးပုံ —
#    bash deploy/pitr-restore-drill.sh
#    RECOVERY_TARGET_TIME='2026-12-01 03:00:00+06:30' bash deploy/pitr-restore-drill.sh
#  exit — 0 = ပြန်ရ + sentinel ရ · 1 = ကျ · 2 = base backup/WAL မ ရှိ
# ============================================================
set -euo pipefail

BASE_DIR="${BASE_DIR:-/opt/realestate-backups/base}"
WAL_DIR="${WAL_DIR:-/opt/realestate-backups/wal}"
DRILL_PORT="${DRILL_PORT:-55432}"
DRILL_DIR="${DRILL_DIR:-$(mktemp -d "${TMPDIR:-/tmp}/umtk-pitr-drill.XXXXXX")}"
SKIP_CLEANUP="${SKIP_CLEANUP:-0}"
RECOVERY_TARGET_TIME="${RECOVERY_TARGET_TIME:-}"
# Linux prod တွင် default = unix socket (TCP ပိတ်) — ဒေသတွင်း စမ်းရန် TCP ကို ခွင့်ပြုနိုင်
DRILL_HOST="${DRILL_HOST:-}"        # ဗလာလျှင် unix socket dir သုံး · 127.0.0.1 ပိးလျှင် TCP
DRILL_LISTEN="${DRILL_LISTEN:-}"    # ဗလာလျှင် listen မ လုပ် (socket သာ)
PG_USER="${PG_USER:-postgres}"
# ချိတ်ရမည့် DB — base backup က app DB ကို ပြန်လည်ပေးသည် ⇒ `postgres` မဟုတ် (2026-12-02 prod:
# sentinel ကို `postgres` ထဲ မေးသဖြင့် `relation "properties" does not exist` ⇒ drill ကျခဲ့)
DRILL_DB="${DRILL_DB:-realestate_db}"
SENTINEL_SQL="${SENTINEL_SQL:-SELECT count(*) FROM properties}"
# Linux default — Windows ဒေသတွင်း စမ်းလျှင် `cmd /c copy /Y ...` ဖြင့် အစားထိုးနိုင်
RESTORE_COMMAND="${RESTORE_COMMAND:-cp \"$WAL_DIR\"/%f %p}"

log() { printf '%s %s\n' "$(date -u +%FT%TZ)" "$*"; }
die() { log "❌ $*"; [ "$SKIP_CLEANUP" = 1 ] || rm -rf "$DRILL_DIR"; exit 1; }

# ① PG bin (env > PATH > /usr/lib/postgresql/*/bin)
if [ -z "${PG_BIN:-}" ]; then
  if command -v pg_ctl >/dev/null; then PG_BIN="$(dirname "$(command -v pg_ctl)")"
  else PG_BIN="$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)"; fi
fi
[ -x "$PG_BIN/pg_ctl" ] || die "pg_ctl မ တွေ့ (PG_BIN=$PG_BIN)"

# ② base backup — LATEST ဖိုင် > အသစ်ဆုံး ဖိုဒါ
if [ -f "$BASE_DIR/LATEST" ]; then
  BASE="$BASE_DIR/$(tr -d '[:space:]' < "$BASE_DIR/LATEST")"
else
  BASE="$(ls -1d "$BASE_DIR"/*/ 2>/dev/null | sort | tail -1)"
fi
[ -n "${BASE:-}" ] && [ -d "$BASE" ] || { log "❌ base backup မ ရှိ — deploy/pitr-basebackup.sh ကို အရင် run ပါ"; exit 2; }
[ -f "$BASE/base.tar.gz" ] || die "base.tar.gz မ ပါ ($BASE)"
ARCHIVED="$(find "$WAL_DIR" -maxdepth 1 -type f -name '0000*' 2>/dev/null | wc -l)"
[ "${ARCHIVED:-0}" -gt 0 ] || { log "❌ WAL archive ဗလာ — deploy/pitr-enable.sh ကို အရင် run ပါ"; exit 2; }

log "▶ drill — base=$(basename "$BASE") · WAL $ARCHIVED ဖိုင် · port $DRILL_PORT · dir $DRILL_DIR"
mkdir -p "$DRILL_DIR/data"

# ③ ဖြည် (tar ကို data/ ထဲ) · pg_wal.tar.gz ရှိလျှင် ပါ ဖြည်
tar -xzf "$BASE/base.tar.gz" -C "$DRILL_DIR/data"
if [ -f "$BASE/pg_wal.tar.gz" ]; then tar -xzf "$BASE/pg_wal.tar.gz" -C "$DRILL_DIR/data/pg_wal"; fi
chmod 700 "$DRILL_DIR/data"

# ③-ခ Debian/Ubuntu တွင် `postgresql.conf`/`pg_hba.conf` က PGDATA ပြင်ပ (`/etc/postgresql/16/main`)
# ⇒ `pg_basebackup` ထဲ မ ပါ ⇒ temp cluster က "could not access the server configuration file" ဖြင့်
# မ ဖွင့်နိုင် (2026-12-02 prod တွင် တွေ့)။ drill အတွက် အနည်းဆုံး ကို ကိုယ်တိုင် ရေးသည် (prod ကို မ ထိ)။
if [ ! -f "$DRILL_DIR/data/postgresql.conf" ]; then
  cat > "$DRILL_DIR/data/postgresql.conf" <<CONF
# 🧪 PITR drill — temp cluster (deploy/pitr-restore-drill.sh)
data_directory = '$DRILL_DIR/data'
hba_file = '$DRILL_DIR/data/pg_hba.conf'
ident_file = '$DRILL_DIR/data/pg_ident.conf'
CONF
fi
if [ ! -f "$DRILL_DIR/data/pg_hba.conf" ]; then
  cat > "$DRILL_DIR/data/pg_hba.conf" <<CONF
# 🧪 drill — သီးသန့် temp cluster သာ (ဒေသတွင်း) ⇒ trust
local   all  all                 trust
host    all  all  127.0.0.1/32   trust
host    all  all  ::1/128        trust
CONF
fi

# ④ recovery config — ဤဖိုင်ကို ဖျက်လျှင် ပြန်ဖြစ်သည် (temp cluster သာ)
cat >> "$DRILL_DIR/data/postgresql.auto.conf" <<CONF
# 🧪 PITR drill — temp cluster (deploy/pitr-restore-drill.sh)
restore_command = '$RESTORE_COMMAND'
recovery_target_action = 'promote'
port = $DRILL_PORT
listen_addresses = '$DRILL_LISTEN'
CONF
# unix socket သည် Linux/macOS တွင်သာ — DRILL_HOST က TCP ဖြစ်လျှင် မ ထည့်
if [ -z "$DRILL_HOST" ]; then echo "unix_socket_directories = '$DRILL_DIR'" >> "$DRILL_DIR/data/postgresql.auto.conf"; fi
if [ -n "$RECOVERY_TARGET_TIME" ]; then
  echo "recovery_target_time = '$RECOVERY_TARGET_TIME'" >> "$DRILL_DIR/data/postgresql.auto.conf"
  echo "recovery_target_inclusive = on" >> "$DRILL_DIR/data/postgresql.auto.conf"
  log "🎯 recovery_target_time = $RECOVERY_TARGET_TIME"
fi

# ⑤ ဖွင့် — ကျ/ပြီးလျှင် အမြဲ ရပ်ရန် trap
cleanup() {
  "$PG_BIN/pg_ctl" -D "$DRILL_DIR/data" -m immediate stop >/dev/null 2>&1 || true
  if [ "$SKIP_CLEANUP" = 0 ]; then rm -rf "$DRILL_DIR"; else log "📁 ချန်ထား — $DRILL_DIR"; fi
}
trap cleanup EXIT INT TERM

chown -R "$PG_USER:$PG_USER" "$DRILL_DIR" 2>/dev/null || true   # root ဖြင့် run လျှင် postgres ပိုင်ရမည်
# port/listen_addresses/socket ကို postgresql.auto.conf ထဲ ရေးထားပြီး — `-o` ဖြင့် ထပ် မ ပေးရ
# (`-o "-c listen_addresses='127.0.0.1'"` သည် quote ကို တိုက်ရိုက် ယူသဖြင့် host name ပျက်တတ်သည်)
if [ "$(id -u)" = 0 ]; then
  su -s /bin/bash "$PG_USER" -c "'$PG_BIN/pg_ctl' -D '$DRILL_DIR/data' -l '$DRILL_DIR/pg.log' -w start"
else
  "$PG_BIN/pg_ctl" -D "$DRILL_DIR/data" -l "$DRILL_DIR/pg.log" -w start
fi || { log "❌ cluster မ ဖွင့်နိုင်"; tail -30 "$DRILL_DIR/pg.log" 2>/dev/null || true; exit 1; }

# ⑥ တိုင်း — recovery အခြေအနေ + sentinel row count
# socket သည် temp dir (postgres ပိုင်) ဖြစ်ပြီး peer auth ⇒ root ဖြင့် တိုက်ရိုက် ချိတ်၍ မ ရ
# (2026-12-02 prod: `set -e` ကြောင့် psql ကျတာနှင့် အသံတိတ် exit 1) ⇒ root ဆိုလျှင်
# postgres OS user အနေဖြင့် ခေါ်သည်။
PSQL_SOCK="${DRILL_HOST:-$DRILL_DIR}"
if [ "$(id -u)" = 0 ]; then
  psq() { runuser -u "$PG_USER" -- "$PG_BIN/psql" -h "$PSQL_SOCK" -p "$DRILL_PORT" -U "$PG_USER" -d "$DRILL_DB" -tAc "$1" 2>/dev/null || true; }
else
  psq() { "$PG_BIN/psql" -h "$PSQL_SOCK" -p "$DRILL_PORT" -U "$PG_USER" -d "$DRILL_DB" -tAc "$1" 2>/dev/null || true; }
fi
IN_RECOVERY="$(psq 'SELECT pg_is_in_recovery()' | tr -d '[:space:]')"
LAST_REPLAY="$(psq "SELECT COALESCE(pg_last_xact_replay_timestamp()::text,'')" | tr -d '[:space:]')"
LAST_WAL="$(psq "SELECT COALESCE(pg_last_wal_replay_lsn()::text,'')" | tr -d '[:space:]')"
ROWS="$(psq "$SENTINEL_SQL" | tr -d '[:space:]')"
VERSION="$(psq 'SHOW server_version' | tr -d '[:space:]')"

log "── drill အဖြေ ─────────────────────────────"
log "  server_version      : ${VERSION:-?}"
log "  in_recovery         : ${IN_RECOVERY:-?}   (promote ပြီးလျှင် false)"
log "  last_replay_time    : ${LAST_REPLAY:-?}"
log "  last_received_lsn   : ${LAST_WAL:-?}"
log "  sentinel ($SENTINEL_SQL) : ${ROWS:-?}"

[ -n "$ROWS" ] || die "sentinel query မ ရ — cluster ကျ"
[ "${ROWS:-0}" -gt 0 ] || die "sentinel 0 row — data မ ပြန်ရ"
log "✅ PITR drill အောင် — data ပြန်ရ · port $DRILL_PORT ကို ရပ်ပြီး temp ဖိုဒါ ရှင်းမည်"
exit 0
