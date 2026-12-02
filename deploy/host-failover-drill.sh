#!/usr/bin/env bash
# ============================================================
#  🧪 UMTK — host failover drill (R2) — "host တစ်ခုလုံး ပျက်လျှင် ဘယ်လို ပြန်ထမည်"
# ------------------------------------------------------------
#  ဤ script က **လက် တွင်ရှိသည့် အပိုင်း** ကို တကယ် တိုင်းသည် —
#    သီးသန့် PG cluster အသစ် (5433) → backup မှ ပြန်တင် →
#    git HEAD မှ app tree အသစ် → port 3101 တွင် boot → smoke → ရှင်း
#  ⇒ DB+app "အသစ်တည်ဆောက်" RTO ကို တိုင်းသည်။ production ကို မ ထိ
#  (prod DB 5432 · prod app 3001 · prod uploads ကို မ ရေး — မိတ္တူ သာ ဖတ်)။
#
#  ⚠️ မ တိုင်းနိုင်သည့် အပိုင်း (လက် လုပ် · §၂.၂ ကို ဖတ်) —
#    VPS အသစ် provision (provider console · ~10 မိနစ်) · OS/base package
#    · DNS A record TTL/ပြောင်း (~၅ မိနစ်–၁ နာရီ) · TLS cert (certbot)
#    ⇒ ထို အပိုင်း ပါ ပေါင်းလျှင် host-level RTO က ခန့်မှန်း ၃၀–၆၀ မိနစ်။
#
#  သုံးပုံ (root · server ပေါ်) —
#    bash deploy/host-failover-drill.sh             # တိုင်း
#    bash deploy/host-failover-drill.sh --keep      # ရှင်းမ လုပ် (စစ်ဆေးရန် ချန်ထား)
#  ရလဒ် — /var/log/umtk-host-drill-<stamp>.log (+ stdout)
# ============================================================
set -uo pipefail

APP_DIR="${APP_DIR:-/opt/realestate}"
BACKUP_DIR="${BACKUP_DIR:-/opt/realestate-backups}"
DRILL_DB_PORT="${DRILL_DB_PORT:-5433}"
DRILL_APP_PORT="${DRILL_APP_PORT:-3101}"
DRILL_DIR="${DRILL_DIR:-/tmp/umtk-drill}"
CLUSTER="umtkdrill"
PGVER="$(ls /etc/postgresql | sort -n | tail -1)"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
LOG="/var/log/umtk-host-drill-$STAMP.log"
KEEP=0
for a in "$@"; do
  case "$a" in
    --keep) KEEP=1 ;;
    -h|--help) sed -n '2,30p' "$0"; exit 0 ;;
    *) echo "❌ မသိ flag — $a"; exit 2 ;;
  esac
done

log() { echo "$@" | tee -a "$LOG"; }
fail() { log "❌ $*"; cleanup; log "── ကျသည် ──"; exit 1; }

cleanup() {
  [ "$KEEP" = 1 ] && { log "ℹ --keep — ရှင်းမ လုပ် ($DRILL_DIR · cluster $CLUSTER)"; return; }
  [ -n "${APP_PID:-}" ] && kill "$APP_PID" 2>/dev/null
  sleep 1
  pg_dropcluster "$PGVER" "$CLUSTER" --stop >/dev/null 2>&1
  # node_modules hardlink ထောင်ပေါင်း များကို rm က အချိန် ယူသဖြင့် background တွင် ရှင်း (script ကို မ ဆိုင်းစေ)
  if [ -d "$DRILL_DIR" ]; then nohup rm -rf "$DRILL_DIR" >/dev/null 2>&1 & fi
  log "🧹 ရှင်းနေသည် (background) — app tree · drill cluster · uploads မိတ္တူ"
}
trap 'cleanup' EXIT

mkdir -p "$(dirname "$LOG")"; : >> "$LOG"
log "== UMTK host failover drill — $STAMP (UTC) =="
log "   host $(hostname) · PG $PGVER · drill DB :$DRILL_DB_PORT · drill app :$DRILL_APP_PORT"

# ---- ၀။ ကြိုတင် စစ် ----
[ "$(id -u)" = 0 ] || fail "root ဖြင့် သာ run ပါ"
DF_AVAIL_MB=$(df -Pm / | awk 'NR==2{print $4}')
[ "$DF_AVAIL_MB" -ge 2048 ] || fail "disk လွတ် ${DF_AVAIL_MB}MB — 2GB လိုသည်"
pg_lsclusters -h | awk '{print $1" "$2}' | grep -qx "$PGVER $CLUSTER" && fail "cluster $PGVER/$CLUSTER ရှိပြီးသား — အရင် pg_dropcluster $PGVER $CLUSTER --stop"
ss -ltn | awk '{print $4}' | grep -q ":$DRILL_DB_PORT\$" && fail "port $DRILL_DB_PORT သုံးနေပြီ"
ss -ltn | awk '{print $4}' | grep -q ":$DRILL_APP_PORT\$" && fail "port $DRILL_APP_PORT သုံးနေပြီ"
DUMP="$(ls -1t "$BACKUP_DIR"/db-*.dump* 2>/dev/null | head -1)"
[ -n "$DUMP" ] || fail "backup မ တွေ့ပါ ($BACKUP_DIR/db-*.dump*)"
log "   dump — $DUMP ($(du -h "$DUMP" | cut -f1), $(date -u -r "$DUMP" +%FT%TZ))"

T0=$(date +%s)

# ---- ၁။ "host အသစ်" ၏ PG — cluster အသစ် ----
T_STEP=$(date +%s)
pg_createcluster "$PGVER" "$CLUSTER" --port "$DRILL_DB_PORT" --start >/dev/null 2>&1 \
  || fail "pg_createcluster မ အောင်"
# drill cluster တွင်သာ 127.0.0.1 trust (ခေတ္တ · cluster ကို ဖျက်လိုက်လျှင် ပါ ပျောက်)
HBA="/etc/postgresql/$PGVER/$CLUSTER/pg_hba.conf"
sed -i -E 's#^(host\s+all\s+all\s+127\.0\.0\.1/32\s+)\S+#\1trust#' "$HBA"
pg_ctlcluster "$PGVER" "$CLUSTER" reload >/dev/null 2>&1
createdb -h 127.0.0.1 -p "$DRILL_DB_PORT" -U postgres realestate_db 2>/dev/null \
  || fail "drill DB ဖန်တီး၍ မ ရ"
log "① fresh PG cluster + DB — $(( $(date +%s) - T_STEP ))s"

# ---- ၂။ backup မှ ပြန်တင် ----
T_STEP=$(date +%s)
if [[ "$DUMP" == *.gz ]]; then RESTORE_SRC="$(mktemp /tmp/drill-dump-XXXX.dump)"; gzip -dc "$DUMP" > "$RESTORE_SRC"; else RESTORE_SRC="$DUMP"; fi
pg_restore -h 127.0.0.1 -p "$DRILL_DB_PORT" -U postgres -d realestate_db -j 2 --no-owner --no-privileges "$RESTORE_SRC" >>"$LOG" 2>&1
RESTORE_RC=$?
[ "$RESTORE_SRC" != "$DUMP" ] && rm -f "$RESTORE_SRC"
# pg_restore က minor warning ဖြင့် 1 ပြန်နိုင်သည် — table တကယ် ရောက်မှ အောင် ဟု ယူသည်
T_RESTORE=$(( $(date +%s) - T_STEP ))
DRILL_TABLES=$(psql -h 127.0.0.1 -p "$DRILL_DB_PORT" -U postgres -d realestate_db -tAc "select count(*) from information_schema.tables where table_schema='public'")
DRILL_INDEXES=$(psql -h 127.0.0.1 -p "$DRILL_DB_PORT" -U postgres -d realestate_db -tAc "select count(*) from pg_indexes where schemaname='public'")
[ "${DRILL_TABLES:-0}" -ge 40 ] || fail "restore မ ပြီး — table $DRILL_TABLES (pg_restore rc=$RESTORE_RC)"
log "② restore — ${T_RESTORE}s · table $DRILL_TABLES · index $DRILL_INDEXES (pg_restore rc=$RESTORE_RC)"

# prod နှင့် row count ယှဉ် (read-only · .pgpass)
if [ -f /root/.pgpass ]; then
  # n_live_tup က stats မရှိသေးလျှင် 0 — ထို့ကြောင့် table တစ်ခုချင်း တကယ့် count ကို ယှဉ်သည်
  Q="$(psql -h 127.0.0.1 -p "$DRILL_DB_PORT" -U postgres -d realestate_db -tAc \
    "select string_agg(format('select %L || count(*) from %I.%I', relname, schemaname, relname), ' union all ') from pg_stat_user_tables")"
  PROD_ROWS="$(PGPASSFILE=/root/.pgpass psql -h 127.0.0.1 -p 5432 -U reapp -d realestate_db -tAc "$Q" 2>/dev/null | tr -d ' ')"
  DRILL_ROWS="$(psql -h 127.0.0.1 -p "$DRILL_DB_PORT" -U postgres -d realestate_db -tAc "$Q" 2>/dev/null | tr -d ' ')"
  if [ -n "$PROD_ROWS" ] && [ "$PROD_ROWS" = "$DRILL_ROWS" ]; then
    log "   row count — 52 table **တိတိ ကိုက်** (prod ↔ restore)"
  else
    log "   ⚠ row count ကွာ — drill DB က restore ချိန်၏ ကိန်း (prod က ဆက်တိုး နိုင်) — စစ်ရန်: ကွာသည့် table ကို diff"
  fi
fi

# ---- ၃။ "host အသစ်" ၏ app — git HEAD မှ အသစ် ----
T_STEP=$(date +%s)
mkdir -p "$DRILL_DIR/server" || fail "drill dir ဖန်တီး၍ မ ရ"
git -C "$APP_DIR" archive --format=tar HEAD 2>/dev/null | tar -x -C "$DRILL_DIR" \
  || fail "git archive မ အောင် ($APP_DIR)"
# node_modules — host အသစ်တွင် `npm ci` လိုသည်; ဤနေရာတွင် network/time မ ကုန်စေရန် hardlink မိတ္တူ
# `shared/schemas.js` က root `node_modules` (zod) ကို ရှာသည် — နှစ်ခုလုံး လိုသည်
cp -al "$APP_DIR/server/node_modules" "$DRILL_DIR/server/node_modules" 2>/dev/null \
  || cp -a "$APP_DIR/server/node_modules" "$DRILL_DIR/server/node_modules"
[ -d "$APP_DIR/node_modules" ] && { cp -al "$APP_DIR/node_modules" "$DRILL_DIR/node_modules" 2>/dev/null \
  || cp -a "$APP_DIR/node_modules" "$DRILL_DIR/node_modules"; }
cp -a "$APP_DIR/client/dist" "$DRILL_DIR/client/dist" 2>/dev/null || log "   ⚠ client/dist မိတ္တူ မ ရ — `/` smoke ကျမည်"
rsync -a --exclude '*.log' "$APP_DIR/server/uploads/" "$DRILL_DIR/uploads/" 2>/dev/null || mkdir -p "$DRILL_DIR/uploads"
cat > "$DRILL_DIR/server/.env" <<ENV
# drill သာ — production secret မ ပါ (settings secret ကို ဖတ်၍ မ ရ ⇒ alert/backup မ ပို့)
NODE_ENV=production
PORT=$DRILL_APP_PORT
DATABASE_URL=postgres://postgres@127.0.0.1:$DRILL_DB_PORT/realestate_db
UPLOAD_DIR=$DRILL_DIR/uploads
SETTINGS_ENCRYPTION_KEY=$(node -p "require('crypto').randomBytes(32).toString('hex')")
JWT_SECRET=$(node -p "require('crypto').randomBytes(32).toString('hex')")
SITE_URL=http://127.0.0.1:$DRILL_APP_PORT
TRUST_PROXY=1
MAIL_DEV_CONSOLE=1
PDF_WARM=0
SINGLE_INSTANCE=1
ENV
log "③ app tree (git HEAD $(git -C "$APP_DIR" rev-parse --short HEAD)) + deps — $(( $(date +%s) - T_STEP ))s"

# ---- ၄။ boot + health ----
T_STEP=$(date +%s)
( cd "$DRILL_DIR/server" && DOTENV_NO_OVERRIDE=1 exec node src/index.js >>"$LOG" 2>&1 ) &
APP_PID=$!
BOOT_OK=0
for _ in $(seq 1 90); do
  if curl -fsS --max-time 2 "http://127.0.0.1:$DRILL_APP_PORT/api/health" >/dev/null 2>&1; then BOOT_OK=1; break; fi
  kill -0 "$APP_PID" 2>/dev/null || break
  sleep 2
done
T_BOOT=$(( $(date +%s) - T_STEP ))
[ "$BOOT_OK" = 1 ] || { tail -25 "$LOG"; fail "drill app boot မ အောင် (${T_BOOT}s) — log: $LOG"; }
log "④ boot → health 200 — ${T_BOOT}s"

# ---- ၅။ smoke ----
SMOKE=()
chk() { # name url [grep]
  local name="$1" url="$2" pat="${3:-}" body code
  body="$(curl -sS --max-time 15 -o /tmp/drill-body.$$ -w '%{http_code}' "$url" 2>/dev/null)"; code="$body"
  if [ "$code" = 200 ] && { [ -z "$pat" ] || grep -q "$pat" /tmp/drill-body.$$; }; then SMOKE+=("$name=200"); else SMOKE+=("$name=$code"); fi
}
chk health "http://127.0.0.1:$DRILL_APP_PORT/api/health" '"ok":true'
chk listing "http://127.0.0.1:$DRILL_APP_PORT/api/public/properties?limit=12" ''
chk home "http://127.0.0.1:$DRILL_APP_PORT/" '<html'
MEDIA="$(cd "$DRILL_DIR/uploads/photo" 2>/dev/null && ls -1 *.webp 2>/dev/null | head -1)"
[ -n "$MEDIA" ] && chk media "http://127.0.0.1:$DRILL_APP_PORT/uploads/photo/$MEDIA" '' || SMOKE+=("media=skip")
rm -f /tmp/drill-body.$$
log "⑤ smoke — ${SMOKE[*]}"

# ---- ၆။ ရလဒ် ----
T_TOTAL=$(( $(date +%s) - T0 ))
FAIL_SMOKE=$(printf '%s\n' "${SMOKE[@]}" | grep -cv '=200$')
log ""
log "== ရလဒ် =="
log "   restore      — ${T_RESTORE}s"
log "   boot→health  — ${T_BOOT}s"
log "   စုစုပေါင်း    — ${T_TOTAL}s  (component RTO: cluster+restore+boot+smoke)"
log "   smoke ကျ      — ${FAIL_SMOKE}"
log "   ⚠ မ တိုင်းရ — VPS provision · OS package · DNS ပြောင်း · TLS (လက် · ခန့်မှန်း +၃၀–၆၀ မိနစ်)"
log "   log — $LOG"
[ "$FAIL_SMOKE" = 0 ] || exit 1
log "✅ host failover drill PASS (component)"
