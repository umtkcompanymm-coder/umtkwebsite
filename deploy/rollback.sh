#!/usr/bin/env bash
# ============================================================
# UMTK Real Estate — One-Click Server Rollback (code · database · uploads)
#
# Deploy ကျရှုံးလျှင် (သို့) ပြဿနာ တက်လျှင် — deploy မတိုင်မီ ယူထားသော
# "restore point" (deploy/deploy-snapshot.sh က ဖန်တီးသည်) သို့ ပြန်တင်သည်။
#
#   Usage (server root):
#     bash /root/rollback.sh --list                       # restore point စာရင်း
#     bash /root/rollback.sh                              # နောက်ဆုံး deploy မတိုင်မီ အခြေအနေသို့ (code သာ)
#     bash /root/rollback.sh --with-db                    # + database ပါ ပြန်တင်
#     bash /root/rollback.sh --with-db --with-uploads     # + uploads ဖိုင်များပါ
#     bash /root/rollback.sh --id 20261005T120000Z_a1b2c3d --with-db
#
# Windows မှ "ခလုတ်တစ်ချက်" — deploy/rollback-zcom.bat (Root password မေးပြီး
# restore point စာရင်း ပြသည် → ရွေး → စစ်ချက် → run)။
#
# ⚠️ --with-db သည် ထို restore point နောက်ပိုင်း ရေးထားသော ဒေတာ (user အသစ်၊
#    စာရင်း အသစ်၊ မေးမြန်းချက်…) ကို ဖျက်ပြီး ထို အချိန်သို့ ပြန်ရောက်သည်။
#    ထို့ကြောင့် run မတိုင်မီ **အလိုအလျောက်** လက်ရှိ အခြေအနေကို
#    kind=pre-rollback restore point အဖြစ် သိမ်းထားသည် → rollback ကိုယ်တိုင်
#    မှားလျှင် ပြန်ပြင် (undo) နိုင်သည် (အောက်ဆုံး summary တွင် command ပြသည်)။
#
# Options:
#   --list              restore point များ ပြ (မည်သည့် အလုပ်မှ မလုပ်)
#   --id ID             ရွေးထားသော restore point
#   --with-db           database ကိုပါ ပြန်တင် (pg_restore — row count စစ်သည်)
#   --with-uploads      uploads/ ဖိုင်များကိုပါ ပြန်တင် (rsync --delete)
#   --yes               အတည်ပြုချက် မေးခြင်း ကျော် (non-interactive/Windows wrapper)
#   --no-snapshot       ⚠️ run မတိုင်မီ safety snapshot မယူ (မထောက်ပံ့ — emergency သာ)
#   --keep N            safety snapshot သိမ်းမည့် အရေအတွက် (default 2)
#   --allow-non-root    root မဟုတ်ဘဲ run (sandbox စမ်းသပ်ရန်သာ)
#
# Env override: APP_DIR · BACKUP_ROOT · PRIMARY_UNIT · HEALTH_URL
#               SKIP_DEPS=1 · SKIP_BUILD=1 · SKIP_HEALTH=1 · SKIP_APP_UNITS=1 (sandbox only)
# ============================================================
set -euo pipefail

APP_DIR="${APP_DIR:-/opt/realestate}"
BACKUP_ROOT="${BACKUP_ROOT:-/opt/realestate-backups}"
DEPLOY_DIR="${DEPLOY_DIR:-$BACKUP_ROOT/deploy}"
PRIMARY_UNIT="${PRIMARY_UNIT:-re-app@3001}"
SKIP_APP_UNITS="${SKIP_APP_UNITS:-0}"            # 1 = sandbox/test only — systemd units ကို မ ထိ
# `-` (colon မ ပါ) — HEALTH_URL='' ပေးလျှင် ကျော်သည် (default သို့ မ ပြန်ရောက်)
HEALTH_URL="${HEALTH_URL-http://localhost:3001/api/health}"
KEEP="${KEEP:-2}"
TMP_BASE="${TMPDIR:-/tmp}"

ORIG_ARGS=("$@")   # arg parsing က shift လုပ်သဖြင့် — staging မှ ပြန် run ရန် မူရင်း args ကို သိမ်းသည်

DO_LIST=0
TARGET_ID=""
WITH_DB=0
WITH_UPLOADS=0
ASSUME_YES=0
NO_SNAPSHOT=0
ALLOW_NON_ROOT=0

while [[ $# -gt 0 ]]; do
  case "$1" in
    --list)           DO_LIST=1; shift ;;
    --id)             TARGET_ID="${2:-}"; shift 2 ;;
    --with-db)        WITH_DB=1; shift ;;
    --with-uploads)   WITH_UPLOADS=1; shift ;;
    --yes|-y)         ASSUME_YES=1; shift ;;
    --no-snapshot)    NO_SNAPSHOT=1; shift ;;
    --keep)           KEEP="${2:-5}"; shift 2 ;;
    --allow-non-root) ALLOW_NON_ROOT=1; shift ;;
    --help|-h)        sed -n '2,40p' "$0"; exit 0 ;;
    *) echo "⚠️  မသိသော argument: $1" >&2; shift ;;
  esac
done

log()  { echo "$*"; }
warn() { echo "⚠️  $*"; }
die()  { echo "❌ $*" >&2; exit 1; }

IDX="$DEPLOY_DIR/index.tsv"
EVENTS="$DEPLOY_DIR/events.tsv"
INDEX_HEADER='id	kind	created_utc	prev_commit	new_commit	db_bytes	uploads_files	uploads_bytes'

# ---------- 0) root + script staging ----------
if [[ ${EUID:-1} -ne 0 && $ALLOW_NON_ROOT -ne 1 ]]; then
  die "root ဖြင့် run ပါ:  sudo bash /root/rollback.sh"
fi
[[ -d "$APP_DIR" ]] || die "$APP_DIR မရှိပါ"
[[ -f "$APP_DIR/server/.env" ]] || warn "$APP_DIR/server/.env မတွေ့ — DATABASE_URL ကို env မှ ယူမည်"

# Node.js 24 preflight — rollback မစမီ runtime စစ်သည်
NODE_BIN="${NODE_BIN:-/usr/bin/node}"
if [[ ! -x "$NODE_BIN" ]]; then NODE_BIN="$(command -v node || true)"; fi
NODE_MAJOR="$("$NODE_BIN" -v 2>/dev/null | tr -d 'v' | cut -d. -f1 || true)"
if [[ -z "$NODE_MAJOR" || "$NODE_MAJOR" -lt 24 ]]; then
  die "Node.js 24+ required before rollback; found: $("$NODE_BIN" -v 2>/dev/null || echo none)"
fi

# Ubuntu 24.04 + PostgreSQL 16 preflight — documented production target
check_host_prereqs() {
  [[ -r /etc/os-release ]] || die "Ubuntu 24.04 is required (cannot read /etc/os-release)"
  # shellcheck disable=SC1091
  . /etc/os-release
  [[ "${ID:-}" == "ubuntu" && "${VERSION_ID:-}" == "24.04" ]] \
    || die "Ubuntu 24.04 LTS is required; found: ${PRETTY_NAME:-unknown}"
  command -v psql >/dev/null 2>&1 || die "PostgreSQL 16 client (psql) is required before rollback"
  local pg_major
  pg_major="$(psql --version 2>/dev/null | awk '{print $3}' | cut -d. -f1 || true)"
  [[ "$pg_major" == "16" ]] \
    || die "PostgreSQL 16 is required before rollback; found: $(psql --version 2>/dev/null || echo none)"
}
check_host_prereqs

# script ကို temp သို့ ကူးထားသည် — အောက်တွင် `git reset --hard` လုပ်ချိန်
# APP_DIR အတွင်းက ဖိုင် ပြောင်း/ပျောက်သွားလျှင် run နေသော script မပျက်စေရ
SELF="${BASH_SOURCE[0]}"
SNAP_LIB="${ROLLBACK_SNAP_LIB:-}"
if [[ -z "$SNAP_LIB" ]]; then
  for cand in "/root/deploy-snapshot.sh" "$APP_DIR/deploy/deploy-snapshot.sh" "$(dirname "$SELF")/deploy-snapshot.sh"; do
    [[ -f "$cand" ]] && { SNAP_LIB="$cand"; break; }
  done
fi
[[ -n "$SNAP_LIB" && -f "$SNAP_LIB" ]] || die "deploy-snapshot.sh မတွေ့ပါ — refresh: deploy/rollback-zcom.bat --refresh-scripts"
STAGE="$(mktemp -d "$TMP_BASE/umtk-rollback-XXXXXX")"
cp "$SELF" "$STAGE/rollback.sh"
cp "$SNAP_LIB" "$STAGE/deploy-snapshot.sh"
chmod +x "$STAGE"/*.sh 2>/dev/null || true
SNAP_LIB="$STAGE/deploy-snapshot.sh"
SELF_HINT="$SELF"                                   # ပြန်ပြမည့် command (အောက်တွင် ချိန်)
# APP_DIR အတွင်းမှ run နေလျှင် — temp copy မှ ပြန် run (self-heal — git reset က
# ဖိုင် ကို ဖျက်/ပြောင်းလျှင် run နေသော script မပျက်စေရ)။ pwd -P ဖြစ်၍ /root နှင့်
# APP_DIR နှစ်ဖက်လုံး တူညီသော ပုံစံဖြင့် ယှဉ်နိုင်သည်
APP_DIR_REAL="$(cd "$APP_DIR" 2>/dev/null && pwd -P || printf '%s' "$APP_DIR")"
SELF_REAL="$(cd "$(dirname "$SELF")" 2>/dev/null && pwd -P || printf '%s' "$(dirname "$SELF")")/$(basename "$SELF")"
case "$SELF_REAL" in
  "$APP_DIR_REAL"/*) SELF_HINT="/root/rollback.sh"; exec bash "$STAGE/rollback.sh" "${ORIG_ARGS[@]}" ;;
esac

FMT_MB() { awk -v b="${1:-0}" 'BEGIN { printf "%.0f MB", b / 1048576 }'; }
SHORT()  { printf '%s' "${1:0:7}"; }

record_event() { # kind  id  result  detail
  [[ -d "$DEPLOY_DIR" ]] || return 0
  if [[ ! -s "$EVENTS" ]]; then
    printf 'at_utc\tkind\tid\tresult\tdetail\n' > "$EVENTS"
  fi
  printf '%s\t%s\t%s\t%s\t%s\n' \
    "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$1" "$2" "$3" \
    "$(printf '%s' "${4:-}" | tr '\n\t' '  ' | cut -c1-200)" >> "$EVENTS" || true
}

running_commit() { git -C "$APP_DIR" rev-parse HEAD 2>/dev/null || echo ''; }

# ---------- 1) restore point စာရင်း ----------
list_points() {
  [[ -s "$IDX" ]] || { echo "  (restore point မရှိသေး — deploy တစ်ကြိမ် run ရင် deploy-snapshot.sh က ဖန်တီးမည်)"; return 0; }
  local cur; cur="$(running_commit)"
  echo "  လက်ရှိ server code : ${cur:-?}"
  echo
  printf '  %-3s %-38s %-13s %-20s %-8s %-8s %-9s %s\n' '#' 'restore point' 'kind' 'created (UTC)' 'code→' 'was' 'db' 'uploads'
  printf '  %s\n' '────────────────────────────────────────────────────────────────────────────────────────────'
  local i=0
  # index.tsv က အနောက်ဆုံး လိုင်းက အသစ်ဆုံး — reverse ဖြင့် အသစ်ဆုံး အပေါ်မှာ
  while IFS=$'\t' read -r id kind created prev new dbb upf upb; do
    [[ -z "$id" || "$id" == "id" ]] && continue
    i=$((i + 1))
    local mark=""
    [[ $i -eq 1 ]] && mark=" (latest)"
    printf '  %-3s %-38s %-13s %-20s %-8s %-8s %-9s %s\n' \
      "$i" "$id$mark" "$kind" "$created" "$(SHORT "$prev")" "$(SHORT "$new")" "$(FMT_MB "$dbb")" "${upf:-0} ဖိုင်"
  done < <(tail -n +2 "$IDX" | tac)
  echo
  echo "  ℹ️  'code→' = ထို restore point သို့ ပြန်တင်လျှင် ရောက်မည့် commit"
  echo "      'was'   = ထို restore point ယူချိန် လည်ပတ်နေသေး code (များသောအားဖြင့် ဖျက်ခံရမည့် version)"
}

if [[ $DO_LIST -eq 1 ]]; then
  list_points
  exit 0
fi

# ---------- 2) restore point ရွေး ----------
if [[ -z "$TARGET_ID" ]]; then
  [[ -s "$IDX" ]] || die "restore point မရှိသေး — deploy မတိုင်မီ backup မရှိလျှင် rollback မလုပ်နိုင် (bash $SELF_HINT --list)"
  # kind=deploy အနောက်ဆုံး → ထို deploy မတိုင်မီ အခြေအနေ
  TARGET_ID="$(tail -n +2 "$IDX" | awk -F'\t' '$2 == "deploy" { id = $1 } END { print id }')"
  [[ -n "$TARGET_ID" ]] || TARGET_ID="$(tail -n +2 "$IDX" | awk -F'\t' '{ id = $1 } END { print id }')"
fi
SNAP="$DEPLOY_DIR/$TARGET_ID"
[[ -d "$SNAP" ]] || die "restore point မတွေ့ပါ: $SNAP  (bash $SELF_HINT --list)"
[[ -f "$SNAP/meta.txt" ]] || die "meta.txt မရှိပါ — restore point မပြည့်စုံ: $SNAP"

meta() { grep -m1 -E "^$1=" "$SNAP/meta.txt" 2>/dev/null | cut -d= -f2- || true; }
TARGET_SHA="$(meta prev_commit)"
TARGET_KIND="$(meta kind)"
TARGET_CREATED="$(meta created_utc)"
[[ -n "$TARGET_SHA" ]] || die "ဤ restore point ထဲ prev_commit မရှိ — code rollback မလုပ်နိုင် (DB သာ ပြန်တင်လိုလျှင် --with-db)"
git -C "$APP_DIR" cat-file -e "${TARGET_SHA}^{commit}" 2>/dev/null \
  || die "commit $TARGET_SHA သည် ဤ repo history ထဲ မရှိပါ (force-push/rewrite ဖြစ်နိုင်) — manual ပြန်လုပ်ရမည်"
CUR_SHA="$(running_commit)"

if [[ $WITH_DB -eq 1 && ! -f "$SNAP/db.dump" ]]; then die "--with-db လိုသည် ဆိုသော်လည်း db.dump မရှိပါ ($SNAP)"; fi
if [[ $WITH_UPLOADS -eq 1 && ! -d "$SNAP/uploads" ]]; then die "--with-uploads လိုသည် ဆိုသော်လည်း uploads snapshot မရှိပါ ($SNAP)"; fi

MODE="code သာ"
[[ $WITH_DB -eq 1 ]] && MODE="code + database"
[[ $WITH_DB -eq 1 && $WITH_UPLOADS -eq 1 ]] && MODE="code + database + uploads"

echo
echo "============================================================"
echo "  🛟 UMTK Server Rollback"
echo "============================================================"
echo "  restore point : $TARGET_ID"
echo "                (kind=$TARGET_KIND · created $TARGET_CREATED)"
echo "  code          : ${CUR_SHA:-?}  →  $TARGET_SHA"
echo "  mode          : $MODE"
[[ $WITH_DB -eq 1 ]] && echo "  ⚠️  database ကို $TARGET_CREATED အချိန်သို့ ပြန်တင်မည် — ထိုနောက်ပိုင်း ဒေတာ အားလုံး ဆုံးရှုံးမည်"
[[ $WITH_UPLOADS -eq 1 ]] && echo "  ⚠️  uploads/ ကို $TARGET_CREATED အချိန်သို့ ပြန်တင်မည် (ထိုနောက်ပိုင်း တင်ထားသော ပုံ/ဖိုင် ဆုံးရှုံးမည်)"
echo "============================================================"
echo

if [[ $ASSUME_YES -ne 1 ]]; then
  if [[ -t 0 ]]; then
    read -r -p "  ဆက်လုပ်ရန် 'ROLLBACK' ဟု ရိုက်ပါ (ပယ်ဖျက်ရန် Enter): " ans
    [[ "$ans" == "ROLLBACK" ]] || die "ပယ်ဖျက်လိုက်သည်"
  else
    die "အတည်ပြုချက် မရနိုင် (non-interactive) — --yes ဖြင့် run ပါ"
  fi
fi

# ---------- 3) safety snapshot (rollback ကိုယ်တိုင် ပြန်ပြင် နိုင်ရန်) ----------
SAFETY_ID=""
if [[ $NO_SNAPSHOT -eq 1 ]]; then
  warn "--no-snapshot — လက်ရှိ အခြေအနေ သိမ်းမထားပါ (ပြန်ပြင် မရနိုင်)"
else
  echo "==> 1/7 safety snapshot (လက်ရှိ အခြေအနေ — rollback ကို undo လုပ်ရန်)"
  set +e
  SAFETY_DIR="$(KEEP="$KEEP" bash "$SNAP_LIB" --kind pre-rollback --prev-commit "$CUR_SHA" --new-commit "$TARGET_SHA" \
        --note "before rollback to $TARGET_SHA (restore point $TARGET_ID)")"
  SNAP_RC=$?
  set -e
  if [[ $SNAP_RC -ne 0 || -z "$SAFETY_DIR" ]]; then
    die "safety snapshot မအောင် (exit $SNAP_RC) — rollback ရပ်လိုက်သည် (--no-snapshot ဖြင့် သာ ကျော်နိုင်)"
  fi
  SAFETY_ID="$(basename "$SAFETY_DIR")"
  echo "    ✓ $SAFETY_ID"
fi

STOPPED=0
APP_UNITS=()
if [[ "$SKIP_APP_UNITS" != "1" ]]; then
  if systemctl cat "$PRIMARY_UNIT" >/dev/null 2>&1; then
    APP_UNITS+=("$PRIMARY_UNIT")
  fi
  if systemctl cat re-app@3002 >/dev/null 2>&1 && { systemctl is-enabled --quiet re-app@3002 2>/dev/null || systemctl is-active --quiet re-app@3002 2>/dev/null; }; then
    APP_UNITS+=("re-app@3002")
  fi
fi
restart_app() {
  [[ "${#APP_UNITS[@]}" -gt 0 ]] || return 0
  for unit in "${APP_UNITS[@]}"; do
    systemctl restart "$unit" >/dev/null 2>&1 || systemctl start "$unit" >/dev/null 2>&1 || true
  done
}

on_error() {
  local rc=$?
  [[ $rc -eq 0 ]] && return 0
  warn "rollback ကျရှုံးသည် (exit $rc) — app ကို ပြန်ဖွင့်ရန် ကြိုးစားနေသည်"
  [[ $STOPPED -eq 1 ]] && restart_app
  record_event rollback "${TARGET_ID}" failed "exit=$rc at line ${BASH_LINENO[0]:-?}"
  warn "အခြေအနေ စစ်ရန်:  journalctl -u $PRIMARY_UNIT -n 60 --no-pager   ·   bash $SELF_HINT --list"
  [[ -n "$SAFETY_ID" ]] && warn "မူလ အခြေအနေ ပြန်လိုလျှင်:  bash $SELF_HINT --id $SAFETY_ID --with-db --with-uploads --yes"
  exit $rc
}
trap on_error ERR

# ---------- 4) app ရပ် (DB/uploads မပြောင်းနိုင်ရန်) ----------
if [[ "${#APP_UNITS[@]}" -gt 0 ]]; then
  echo "==> 2/7 app ရပ် (systemd: ${APP_UNITS[*]})"
  STOP_FAIL=0
  for unit in "${APP_UNITS[@]}"; do
    if systemctl stop "$unit" >/dev/null 2>&1; then STOPPED=1; else warn "systemd stop မအောင်: $unit"; STOP_FAIL=1; fi
  done
  [[ "$STOP_FAIL" -eq 0 ]] || die "instance unit ရပ်လို့ မ ရ — rollback ရပ်"
elif [[ "$SKIP_APP_UNITS" == "1" ]]; then
  echo "==> 2/7 app ရပ် — SKIP_APP_UNITS=1 (ကျော် · sandbox/test mode)"
else
  die "systemd instance unit ($PRIMARY_UNIT) မ တွေ့ပါ — deploy/setup.sh ဖြင့် install လုပ်ပါ"
fi

# ---------- 5) database ပြန်တင် ----------
RESTORED_COUNTS=""
if [[ $WITH_DB -eq 1 ]]; then
  echo "==> 3/7 database ပြန်တင် (pg_restore — single transaction)"
  DB_URL="${DATABASE_URL:-}"
  if [[ -z "$DB_URL" && -f "$APP_DIR/server/.env" ]]; then
    DB_URL="$(grep -m1 -E '^[[:space:]]*DATABASE_URL=' "$APP_DIR/server/.env" | cut -d= -f2- || true)"
    DB_URL="${DB_URL%$'\r'}"; DB_URL="${DB_URL%\"}"; DB_URL="${DB_URL#\"}"
    DB_URL="${DB_URL%\'}"; DB_URL="${DB_URL#\'}"
  fi
  [[ -n "$DB_URL" ]] || die "DATABASE_URL မတွေ့ — DB ပြန်တင် မရ"
  command -v pg_restore >/dev/null 2>&1 || die "pg_restore မရှိပါ (postgresql-client တပ်ပါ)"
  # --single-transaction — တစ်ခုခု ကျလျှင် တစ်ခုလုံး ပြန် rollback (DB မပျက်)
  set +e
  PGCONNECT_TIMEOUT=30 pg_restore --clean --if-exists --no-owner --no-privileges --single-transaction \
      --dbname="$DB_URL" "$SNAP/db.dump" >"$STAGE/pg_restore.log" 2>&1
  RC=$?
  set -e
  # ⚠️ pg_restore က warning များအတွက် exit 1 ပြန်တတ်သည် (ဥပမာ --clean စဉ်
  #    "does not exist" များ) — ထို့ကြောင့် row count ဖြင့် **အမှန်** စစ်သည်
  if [[ $RC -ne 0 ]]; then
    warn "pg_restore exit=$RC (warning ဖြစ်နိုင်) — row count ဖြင့် စစ်မည်"
    tail -3 "$STAGE/pg_restore.log" | sed 's/^/     /'
  fi
  EXPECT_COUNTS="$(meta db_counts)"
  if command -v psql >/dev/null 2>&1 && [[ -n "$EXPECT_COUNTS" ]]; then
    mismatch=""
    IFS=';' read -ra pairs <<< "$EXPECT_COUNTS"
    for p in "${pairs[@]}"; do
      [[ -z "$p" ]] && continue
      t="${p%%=*}"; want="${p##*=}"
      got="$(PGCONNECT_TIMEOUT=15 psql -tAc "SELECT count(*) FROM ${t}" "$DB_URL" 2>/dev/null | tr -d '[:space:]' || true)"
      if [[ "$got" != "$want" ]]; then mismatch+=" ${t}(လိုချင် ${want}/${got})"; fi
    done
    if [[ -n "$mismatch" ]]; then
      die "database စစ်ဆေးချက် မအောင် —${mismatch}  → rollback ရပ် (မူလ အခြေအနေ: $SAFETY_ID)"
    fi
    echo "    ✓ row count ကိုက်ညီ: $EXPECT_COUNTS"
    RESTORED_COUNTS="$EXPECT_COUNTS"
  else
    warn "row count စစ်ခြင်း မလုပ်နိုင် (psql မရှိ / meta ထဲ count မရှိ) — pg_restore exit=$RC"
    [[ $RC -ne 0 ]] && die "pg_restore ကျရှုံးပြီး စစ်လည်း မစစ်နိုင် — rollback ရပ်"
  fi
else
  echo "==> 3/7 database — ကျော် (--with-db မပါ)"
fi

# ---------- 6) uploads ပြန်တင် ----------
if [[ $WITH_UPLOADS -eq 1 ]]; then
  echo "==> 4/7 uploads ပြန်တင် (rsync --delete)"
  command -v rsync >/dev/null 2>&1 || die "rsync မရှိပါ — uploads မပြန်တင်နိုင်"
  target_up="$APP_DIR/server/uploads"
  # snapshot မှာ rsync မရခဲ့လျှင် (uploads_state=skipped*) folder အလွတ် ဖြစ်နိုင် — စစ်
  up_state="$(meta uploads_state)"
  [[ "$up_state" == ok* ]] || die "ဤ restore point ၏ uploads snapshot မပြည့်စုံ ($up_state) — --with-uploads မလုပ်နိုင်"
  mkdir -p "$target_up"
  rsync -a --delete "$SNAP/uploads/" "$target_up/"
  echo "    ✓ uploads ပြန်တင်ပြီး ($(find "$target_up" -type f 2>/dev/null | wc -l | tr -d ' ') ဖိုင်)"
else
  echo "==> 4/7 uploads — ကျော် (--with-uploads မပါ)"
fi

# ---------- 7) code ပြန်တင် ----------
echo "==> 5/7 code ပြန် (git reset --hard $(SHORT "$TARGET_SHA"))"
cd "$APP_DIR"
git reset --hard "$TARGET_SHA" >/dev/null
# untracked build ကြွင်းကျန်များ ရှင်းသည် (update.sh နဲ့ တူညီသော မူဝါဒ)
git clean -fd >/dev/null 2>&1 || true
[[ "$(git rev-parse HEAD)" == "$TARGET_SHA" ]] || die "git HEAD သည် ရည်ရွယ်သည့် commit မဟုတ်ပါ"
echo "    ✓ HEAD = $(git rev-parse --short HEAD) ($(git log -1 --format='%s' | cut -c1-60))"

if [[ "${SKIP_DEPS:-0}" != "1" ]]; then
  echo "    … server dependencies"
  npm install --no-audit --no-fund >"$STAGE/npm-root.log" 2>&1 || { tail -5 "$STAGE/npm-root.log" | sed 's/^/     /'; die "root npm install ကျရှုံး"; }
  ( cd server && npm install --no-audit --no-fund 2>&1 | tail -2 )
else
  warn "SKIP_DEPS=1 — npm install ကျော်"
fi

echo "==> 6/7 client build"
if [[ "${SKIP_BUILD:-0}" != "1" ]]; then
  ( cd client && npm install --no-audit --no-fund 2>&1 | tail -2 )
  if ! ( cd client && npm run build 2>&1 | tail -15 ); then
    die "client build ကျရှုံး — rollback မပြီးမြောက် (မူလ အခြေအနေ: $SAFETY_ID)"
  fi
else
  warn "SKIP_BUILD=1 — client build ကျော်"
fi

echo "==> 7/7 app ပြန်ဖွင့်"
if [[ "${#APP_UNITS[@]}" -gt 0 ]]; then
  for unit in "${APP_UNITS[@]}"; do
    systemctl restart "$unit" >/dev/null 2>&1 || systemctl start "$unit" >/dev/null 2>&1 \
      || die "systemd ဖွင့် မရ ($unit) — ကိုယ်တိုင် စစ်ပါ: journalctl -u $unit -n 40 --no-pager"
    echo "    ✓ $unit ပြန်ဖွင့်ပြီး (user: re-app)"
  done
  STOPPED=0
elif [[ "$SKIP_APP_UNITS" == "1" ]]; then
  warn "systemd instance units ကျော် (SKIP_APP_UNITS=1)"
else
  die "systemd instance unit မ ရှိပါ — app ကို မ ပြန်ဖွင့်နိုင်"
fi

# ---------- 8) health check ----------
HEALTH="skipped"
if [[ "${SKIP_HEALTH:-0}" != "1" && -n "$HEALTH_URL" ]]; then
  if command -v curl >/dev/null 2>&1; then
    for i in $(seq 1 12); do
      body="$(curl -fsS --max-time 10 "$HEALTH_URL" 2>/dev/null || true)"
      if [[ "$body" == *'"ok":true'* ]]; then HEALTH="ok"; break; fi
      sleep 5
    done
    if [[ "$HEALTH" != "ok" ]]; then
      if [[ "${#APP_UNITS[@]}" -gt 0 ]]; then
        warn "health check မအောင် ($HEALTH_URL) — journalctl -u ${APP_UNITS[0]} -n 60 --no-pager"
      else
        warn "health check မအောင် ($HEALTH_URL)"
      fi
      HEALTH="failed"
    else
      echo "    ✓ $HEALTH_URL → $body"
    fi
  else
    warn "curl မရှိ — health check ကျော်"
  fi
else
  echo "    … health check ကျော် (HEALTH_URL='' / SKIP_HEALTH=1)"
fi

record_event rollback "$TARGET_ID" "$([[ "$HEALTH" == failed ]] && echo warn || echo ok)" \
  "code=$(SHORT "$TARGET_SHA") db=$WITH_DB uploads=$WITH_UPLOADS health=$HEALTH safety=$SAFETY_ID"

echo
echo "============================================================"
if [[ "$HEALTH" == "failed" ]]; then
  echo "  ⚠️  Rollback ပြီး — သို့သော် health check မအောင်"
else
  echo "  ✅ Rollback ပြီးမြောက်"
fi
echo "     code    : ${CUR_SHA:-?} → $(running_commit)  ($MODE)"
[[ -n "$RESTORED_COUNTS" ]] && echo "     db      : $RESTORED_COUNTS"
[[ -n "$SAFETY_ID" ]] && echo "     undo    : bash $SELF_HINT --id $SAFETY_ID --with-db --with-uploads --yes"
echo "     history : $EVENTS"
echo "============================================================"
rm -rf "$STAGE" 2>/dev/null || true
