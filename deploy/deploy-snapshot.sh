#!/usr/bin/env bash
# ============================================================
# UMTK Real Estate — Server-side Restore-Point Snapshot
#
# Deploy မတိုင်မီ (သို့) Rollback မတိုင်မီ — လက်ရှိ server အခြေအနေကို
# "restore point" တစ်ခု အဖြစ် သိမ်းသည်။ သိမ်းသည့် အရာ ၃ မျိုး:
#   1) db.dump     — PostgreSQL dump (pg_dump -F c — pg_restore ဖြင့် ပြန်တင်)
#   2) uploads/    — server/uploads ၏ snapshot (rsync --link-dest → hardlink၊
#                    ပြောင်းမထားသော ဖိုင်များက နေရာ မယူပါ)
#   3) meta.txt    — commit / ဇယား အရေအတွက် / အရွယ်အစား စသည် (rollback စစ်ရန်)
#
# Registry:
#   $BACKUP_ROOT/deploy/index.tsv    — restore point စာရင်း (append-only)
#   $BACKUP_ROOT/deploy/events.tsv   — deploy/rollback ရလဒ် မှတ်တမ်း
#
# Usage:
#   bash deploy-snapshot.sh --kind deploy [--prev-commit SHA] [--new-commit SHA] [--note TEXT]
#
#   → stdout ၏ **နောက်ဆုံး လိုင်း** = snapshot folder path (caller က ယူသုံးသည်)
#   → လူဖတ်ရန် စာသား အားလုံး stderr သို့ (log မှာ မြင်ရသည်)
#
# Env override (server ပေါ် အခြေအနေ ကွာလျှင် / emergency):
#   APP_DIR (default /opt/realestate) · UPLOADS_DIR · BACKUP_ROOT (/opt/realestate-backups)
#   KEEP (default 2 — သိမ်းမည့် restore point အရေအတွက် · snapshot တစ်ခုလျှင် ~450–800MB) · DATABASE_URL
#   SKIP_DB=1 (dump မလုပ် — ⚠️ rollback လုပ်ရင် DB ပြန်တင် မရ) · ALLOW_LOW_DISK=1
# ============================================================
set -euo pipefail

APP_DIR="${APP_DIR:-/opt/realestate}"
BACKUP_ROOT="${BACKUP_ROOT:-/opt/realestate-backups}"
DEPLOY_DIR="$BACKUP_ROOT/deploy"
UPLOADS_DIR="${UPLOADS_DIR:-$APP_DIR/server/uploads}"
KEEP="${KEEP:-2}"
MIN_FREE_KB="${MIN_FREE_KB:-524288}"   # 512MB — အောက်ဆိုရင် deploy ရပ် (disk ပြည့်ခြင်းကို ကာကွယ်)

KIND="deploy"
PREV_COMMIT=""
NEW_COMMIT=""
NOTE=""

while [[ $# -gt 0 ]]; do
  case "$1" in
    --kind)        KIND="${2:-deploy}"; shift 2 ;;
    --prev-commit) PREV_COMMIT="${2:-}"; shift 2 ;;
    --new-commit)  NEW_COMMIT="${2:-}"; shift 2 ;;
    --note)        NOTE="${2:-}"; shift 2 ;;
    --keep)        KEEP="${2:-2}"; shift 2 ;;
    *) echo "⚠️  မသိသော argument: $1" >&2; shift ;;
  esac
done

log() { echo "$*" >&2; }
die() { log "❌ $*"; exit 1; }

CREATED="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
PREV_SHORT="${PREV_COMMIT:0:7}"
[[ -n "$PREV_SHORT" ]] || PREV_SHORT="nogit"
SNAP="$DEPLOY_DIR/${STAMP}_${PREV_SHORT}"

# ဖျက်ရန် လိုအပ်သည့် (မပြီးမြောက်သော) snapshot folder ကို သတိရှိရှိ ရှင်းရန်
cleanup_failed() {
  local rc=$?
  if [[ $rc -ne 0 && -n "${SNAP:-}" && -d "${SNAP:-}" && ! -f "$SNAP/meta.txt" ]]; then
    log "   ⚠️  snapshot မပြီးမြောက် — ဖိုင်မပြည့်စုံသော folder ကို ရှင်းလိုက်သည်: $SNAP"
    rm -rf "$SNAP" || true
  fi
  exit $rc
}
trap cleanup_failed EXIT

# ---------- 0) နေရာ လုံလောက်မှု + folder ပြင်ဆင် ----------
mkdir -p "$DEPLOY_DIR"
FREE_KB="$(df -Pk "$BACKUP_ROOT" 2>/dev/null | awk 'NR==2 {print $4}')"
FREE_KB="${FREE_KB//[^0-9]/}"
if [[ -n "$FREE_KB" && $FREE_KB -lt $MIN_FREE_KB && "${ALLOW_LOW_DISK:-0}" != "1" ]]; then
  die "disk နေရာ မလုံလောက် — ${FREE_KB}KB သာ ကျန် ($BACKUP_ROOT) · ရှင်းပြီးမှ ပြန်စမ်းပါ (သို့) ALLOW_LOW_DISK=1"
fi
mkdir -p "$SNAP"
log "🛟 Restore point: $SNAP  (kind=$KIND)"

# ---------- 1) DATABASE dump ----------
DB_URL="${DATABASE_URL:-}"
if [[ -z "$DB_URL" ]]; then
  if [[ -f "$APP_DIR/server/.env" ]]; then
    DB_URL="$(grep -m1 -E '^[[:space:]]*DATABASE_URL=' "$APP_DIR/server/.env" | cut -d= -f2- || true)"
    DB_URL="${DB_URL%$'\r'}"                     # Windows/CRLF ကျန်ရစ်ခြင်း
    DB_URL="${DB_URL%\"}"; DB_URL="${DB_URL#\"}"  # quote ဖြုတ်
    DB_URL="${DB_URL%\'}"; DB_URL="${DB_URL#\'}"
  fi
fi
DB_BYTES=0
DB_STATE="skipped"
DB_COUNTS=""
if [[ "${SKIP_DB:-0}" == "1" ]]; then
  log "   ⚠️  SKIP_DB=1 — database dump မလုပ်ပါ (rollback လုပ်ရင် DB ပြန်တင် မရနိုင်)"
  DB_STATE="skipped(SKIP_DB=1)"
elif [[ -z "$DB_URL" ]]; then
  die "DATABASE_URL မတွေ့ပါ ($APP_DIR/server/.env) — database dump မလုပ်နိုင် (SKIP_DB=1 ဖြင့် ကျော်နိုင်)"
elif ! command -v pg_dump >/dev/null 2>&1; then
  die "pg_dump မရှိပါ — postgresql-client တပ်ပါ (SKIP_DB=1 ဖြင့် ကျော်နိုင်)"
else
  log "   … pg_dump (custom format)"
  if ! PGCONNECT_TIMEOUT=20 pg_dump --format=custom --no-owner --no-privileges \
        --dbname="$DB_URL" --file="$SNAP/db.dump" >/dev/null 2>"$SNAP/db.dump.err"; then
    log "   [pg_dump အမှား] $(tail -3 "$SNAP/db.dump.err" 2>/dev/null | tr '\n' ' ')"
    die "pg_dump ကျရှုံးသည် — deploy ရပ်လိုက်သည် (DB backup မရှိဘဲ deploy မလုပ်သင့်)"
  fi
  rm -f "$SNAP/db.dump.err"
  DB_BYTES="$(stat -c %s "$SNAP/db.dump" 2>/dev/null || wc -c < "$SNAP/db.dump" | tr -d ' ')"
  DB_STATE="ok"
  log "   ✓ db.dump = $(( DB_BYTES / 1024 / 1024 )) MB"
  # ဇယား အရေအတွက် — rollback ပြီးနောက် restore မှန်/မမှန် စစ်ရန် (ဇယား မရှိလျှင် ကျော်)
  if command -v psql >/dev/null 2>&1; then
    for t in users properties transactions clients settings; do
      v="$(PGCONNECT_TIMEOUT=15 psql -tAc "SELECT count(*) FROM ${t}" "$DB_URL" 2>/dev/null | tr -d '[:space:]' || true)"
      [[ "$v" =~ ^[0-9]+$ ]] && DB_COUNTS+="${t}=${v};"
    done
    log "   ✓ row counts: ${DB_COUNTS:-—}"
  fi
fi

# ---------- 2) uploads snapshot (hardlink — နေရာ သက်သာ) ----------
UP_FILES=0
UP_BYTES=0
UP_STATE="skipped"
if [[ -d "$UPLOADS_DIR" ]]; then
  mkdir -p "$SNAP/uploads"
  # နောက်ဆုံး snapshot ၏ uploads/ ကို link-dest ထားသည် —
  # မပြောင်းသော ဖိုင်များ hardlink ဖြစ်၍ နေရာ မယူပါ (immutability လည်း ရသည်:
  # live ဖိုင် ပြောင်းလျှင် snapshot ထဲက inode မထိ)
  LINK_DEST=""
  # ကိုယ်တိုင် ဖန်တီးထားသည့် (အလွတ်) uploads folder ကို မရွေးမိစေရ — grep -Fxv ဖြင့် ဖယ်
  prev_dir="$(ls -1dt "$DEPLOY_DIR"/*/uploads 2>/dev/null | grep -Fxv "$SNAP/uploads" | head -1 || true)"
  if [[ -n "$prev_dir" && -d "$prev_dir" ]]; then
    LINK_DEST="$prev_dir"
  fi
  if command -v rsync >/dev/null 2>&1; then
    if [[ -n "$LINK_DEST" ]]; then
      log "   … uploads snapshot (rsync --link-dest $(basename "$(dirname "$LINK_DEST")"))"
      if rsync -a --delete --link-dest="$LINK_DEST" "$UPLOADS_DIR/" "$SNAP/uploads/" >/dev/null 2>&1; then
        UP_STATE="ok(linked)"
      fi
    else
      log "   … uploads snapshot (rsync — ပထမဆုံး အကြိမ်)"
      if rsync -a --delete "$UPLOADS_DIR/" "$SNAP/uploads/" >/dev/null 2>&1; then
        UP_STATE="ok(copy)"
      fi
    fi
    if [[ "$UP_STATE" == "skipped" ]]; then
      log "   ⚠️  rsync ကျရှုံးသည် — uploads snapshot မရ (DB dump ကို မထိ)"
      rm -rf "$SNAP/uploads"; UP_STATE="failed"
    fi
  else
    log "   ⚠️  rsync မရှိပါ — uploads snapshot ကျော် (apt install rsync)"
    rm -rf "$SNAP/uploads"; UP_STATE="skipped(no rsync)"
  fi
  if [[ -d "$SNAP/uploads" ]]; then
    UP_FILES="$(find "$SNAP/uploads" -type f 2>/dev/null | wc -l | tr -d ' ')"
    UP_BYTES="$(du -sk "$SNAP/uploads" 2>/dev/null | awk '{print $1 * 1024}' | tr -d ' ')"
    UP_BYTES="${UP_BYTES:-0}"
    log "   ✓ uploads = $UP_FILES ဖိုင် ($(( UP_BYTES / 1024 / 1024 )) MB, $UP_STATE)"
  fi
else
  log "   … uploads folder မရှိပါ ($UPLOADS_DIR) — ကျော်"
fi

# ---------- 3) meta.txt + index.tsv ----------
HOSTNAME_S="$(hostname 2>/dev/null || echo unknown)"
PREV_SUBJECT=""
if [[ -n "$PREV_COMMIT" && -d "$APP_DIR/.git" ]]; then
  PREV_SUBJECT="$(git -C "$APP_DIR" log -1 --format=%s "$PREV_COMMIT" 2>/dev/null | tr -d '"\\' | tr '\n' ' ' | cut -c1-120 || true)"
fi
DB_NAME="$(printf '%s' "$DB_URL" | sed -E 's#^.*/##; s#\?.*$##' | tr -d '"' || true)"
UP_TOTAL_KB="$(du -sk "$UPLOADS_DIR" 2>/dev/null | awk '{print $1}' | tr -d ' ' || true)"

{
  printf 'id=%s\n'            "$(basename "$SNAP")"
  printf 'kind=%s\n'          "$KIND"
  printf 'created_utc=%s\n'   "$CREATED"
  printf 'host=%s\n'          "$HOSTNAME_S"
  printf 'app_dir=%s\n'       "$APP_DIR"
  printf 'prev_commit=%s\n'   "$PREV_COMMIT"
  printf 'prev_subject=%s\n'  "$PREV_SUBJECT"
  printf 'new_commit=%s\n'    "$NEW_COMMIT"
  printf 'db_state=%s\n'      "$DB_STATE"
  printf 'db_name=%s\n'       "$DB_NAME"
  printf 'db_bytes=%s\n'      "$DB_BYTES"
  printf 'db_counts=%s\n'     "$DB_COUNTS"
  printf 'uploads_state=%s\n' "$UP_STATE"
  printf 'uploads_files=%s\n' "$UP_FILES"
  printf 'uploads_bytes=%s\n' "$UP_BYTES"
  printf 'uploads_total_kb=%s\n' "${UP_TOTAL_KB:-0}"
  printf 'note=%s\n'          "$(printf '%s' "$NOTE" | tr '\n\t' '  ' | cut -c1-200)"
} > "$SNAP/meta.txt"

IDX="$DEPLOY_DIR/index.tsv"
if [[ ! -s "$IDX" ]]; then
  printf 'id\tkind\tcreated_utc\tprev_commit\tnew_commit\tdb_bytes\tuploads_files\tuploads_bytes\n' > "$IDX"
fi
printf '%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\n' \
  "$(basename "$SNAP")" "$KIND" "$CREATED" "$PREV_COMMIT" "$NEW_COMMIT" "$DB_BYTES" "$UP_FILES" "$UP_BYTES" >> "$IDX"

# ---------- 4) retention (အဟောင်း ရှင်းလင်း) ----------
mapfile -t ALL_DIRS < <(ls -1dt "$DEPLOY_DIR"/*/ 2>/dev/null || true)
PRUNED=0
for i in "${!ALL_DIRS[@]}"; do
  [[ $i -lt $KEEP ]] && continue
  d="${ALL_DIRS[$i]}"
  base="$(basename "$d")"
  # သတိရှိရှိ — ကျွန်ုပ်တို့ ဖန်တီးသည့် ပုံစံ (YYYYMMDDTHHMMSSZ_*) သာ ဖျက်သည်
  [[ "$base" =~ ^[0-9]{8}T[0-9]{6}Z_ ]] || continue
  [[ "${d%/}" == "$SNAP" ]] && continue
  rm -rf "$d" && PRUNED=$((PRUNED + 1))
done
[[ $PRUNED -gt 0 ]] && log "   ♻️  restore point အဟောင်း $PRUNED ခု ရှင်းလိုက်သည် (keep=$KEEP)"

log "   ✅ restore point အဆင်သင့် — rollback လုပ်ရန်: bash /root/rollback.sh --id $(basename "$SNAP")"
trap - EXIT
echo "$SNAP"
