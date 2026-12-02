#!/usr/bin/env bash
# ============================================================
#  ☁️  UMTK — WAL archive ကို off-site (Telegram/MEGA) သို့ ပို့ (R14 နောက်ဆက်တွဲ)
# ------------------------------------------------------------
#  ဘာကြောင့် — `archive_mode=on` ဖြင့် WAL ကို **ဒေသတွင်း disk** တွင် သာ သိမ်းသည် ⇒
#  host/VPS ပျက်လျှင် base backup + WAL နှစ်ခုလုံး ပျောက်ပြီး PITR ၏ တန်ဖိုး ကုန်သည်။
#  ဤ script က archive ထဲမှ **အသစ်** WAL ဖိုင်များကို tar.gz အစု အဖြစ် ချုံ့ → Telegram/MEGA
#  (A4 ၏ `scripts/upload-offsite.mjs` — settings မှ credential) သို့ ပို့သည်။
#
#  ဘာကြောင့် gzip — ငြိမ်နေသော DB ၏ 16 MB WAL သည် တကယ် ဒေတာ မပါသဖြင့်
#  ~100 KB အထိ ကျသည် ⇒ ၁ နာရီ တစ်ခါ ပို့လျှင်ပင် bandwidth/storage မပြဿနာ။
#
#  cron (တစ်ကြိမ်) — bash deploy/install-offsite-wal-cron.sh
#  လက်ဖြင့် စမ်း — bash deploy/offsite-wal-sync.sh
#  log — /var/log/realestate-offsite-wal.log
# ============================================================
set -euo pipefail

APP_DIR="${APP_DIR:-/opt/realestate}"
WAL_DIR="${WAL_DIR:-/opt/realestate-backups/wal}"
BASE_DIR="${BASE_DIR:-/opt/realestate-backups/base}"
OUT_DIR="${OUT_DIR:-/opt/realestate-backups/offsite/wal}"
STATE="$OUT_DIR/.synced"          # နောက်ဆုံး ပို့ပြီး WAL အမည်
KEEP_BUNDLES="${KEEP_BUNDLES:-3}"
MAX_FILES="${MAX_FILES:-96}"      # တစ်ကြိမ် ပို့မည့် အများဆုံး WAL ဖိုင် (ရှေ့ကျန် နောက် run က ဆက်)

log() { printf '%s %s\n' "$(date -u +%FT%TZ)" "$*"; }

[ -d "$WAL_DIR" ] || { log "❌ $WAL_DIR မ ရှိ — deploy/pitr-enable.sh ကို အရင် run ပါ"; exit 2; }
[ -f "$APP_DIR/server/scripts/upload-offsite.mjs" ] || { log "❌ upload-offsite.mjs မ တွေ့"; exit 2; }
mkdir -p "$OUT_DIR"

# ① အိုဆုံး လိုအပ်သော WAL — အသစ်ဆုံး base backup ၏ START WAL (ထိုမတိုင်မီက ပြန်လည်ရန် မ လို)
BASE=""
if [ -f "$BASE_DIR/LATEST" ]; then
  BASE="$BASE_DIR/$(tr -d '[:space:]' < "$BASE_DIR/LATEST")"
else
  BASE="$(ls -1d "$BASE_DIR"/*/ 2>/dev/null | sort | tail -1)"
fi
[ -n "${BASE:-}" ] && [ -f "${BASE:-}/base.tar.gz" ] || { log "❌ base backup မ ရှိ — deploy/pitr-basebackup.sh ကို အရင် run ပါ"; exit 2; }
START_WAL="$(tar -xOf "$BASE/base.tar.gz" backup_label 2>/dev/null \
  | sed -n 's/^START WAL LOCATION:.*(file \([0-9A-F]\{24\}\))/\1/p')"
[ -n "$START_WAL" ] || { log "❌ base backup ၏ START WAL မ ရ — base ${BASE} ကို စစ်ပါ"; exit 2; }

LAST="$(cat "$STATE" 2>/dev/null | tr -d '[:space:]' || true)"

# ② ပို့ရန် ဖိုင် ရွေး (အမည် အစီအစဉ်ဖြင့် နှိုင်းယှဉ်နိုင် — 24 hex)
# ⚠️ awk တွင် `$0 > l` မ သုံးရ — WAL အမည် ကိန်းဂဏန်း သက်သက် ဖြစ်လျှင် ကိန်းအဖြစ်
# နှိုင်းယှဉ် (16 ဆ ကွာ ⇒ အစီအစဉ် ပျက်)။ `($0 "")` ဖြင့် string အဖြစ် အတင်း ပြောင်း။
# (2026-12-02 တွင် တွေ့ — state ပြီးနောက် ဖိုင် အသစ် မ ရွေးချ့)
mapfile -t FILES < <(
  find "$WAL_DIR" -maxdepth 1 -type f -name '0000*' ! -name '*.backup' ! -name '*.partial' 2>/dev/null \
    | xargs -r -n1 basename | sort \
    | awk -v s="$START_WAL" -v l="$LAST" '{ n = $0 ""; if ((n >= (s "")) && (l == "" || n > (l ""))) print n }' \
    | head -n "$MAX_FILES"
)

if [ "${#FILES[@]}" -eq 0 ]; then
  log "✅ ပို့ရန် WAL အသစ် မ ရှိ (state ${LAST:-—} · start $START_WAL)"
  exit 0
fi

# ③ တစ်စု တည် ချုံ့
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
FIRST="${FILES[0]}"
LAST_NEW="${FILES[${#FILES[@]}-1]}"
BUNDLE="$OUT_DIR/wal-$STAMP-$FIRST-$LAST_NEW.tar.gz"
tar -czf "$BUNDLE" -C "$WAL_DIR" "${FILES[@]}"

# ④ integrity — ဖိုင် အရေအတွက် ကိုက်/မကိုက် + gzip ဖတ်နိုင်
IN_TAR="$(tar -tzf "$BUNDLE" | wc -l)"
if [ "$IN_TAR" -ne "${#FILES[@]}" ]; then
  log "❌ bundle integrity ကျ — $IN_TAR ≠ ${#FILES[@]} ⇒ $BUNDLE ကို မ ပို့"
  rm -f "$BUNDLE"
  exit 1
fi
BYTES="$(stat -c '%s' "$BUNDLE")"

# ⑤ off-site (Telegram/MEGA) — အောင်မှ state ကို တိုး
UPLOAD_RC=0
( cd "$APP_DIR/server" && node scripts/upload-offsite.mjs "$BUNDLE" ) || UPLOAD_RC=$?
if [ "$UPLOAD_RC" != 0 ]; then
  log "❌ off-site မ အောင် (rc=$UPLOAD_RC) — $BUNDLE ကို ချန်ထား (နောက် run က ထပ် စမ်း)"
  exit "$UPLOAD_RC"
fi

printf '%s\n' "$LAST_NEW" > "$STATE"

# ⑥ ဒေသတွင်း မိတ္တူ — နောက်ဆုံး $KEEP_BUNDLES ခု သာ (off-site တွင် ရှိပြီ)
ls -1t "$OUT_DIR"/wal-*.tar.gz 2>/dev/null | tail -n +"$((KEEP_BUNDLES + 1))" | while read -r old; do
  rm -f "$old"
  log "🧹 ဖျက် — $(basename "$old")"
done

log "✅ WAL ${#FILES[@]} ဖိုင် ($FIRST → $LAST_NEW) · $(numfmt --to=iec "$BYTES" 2>/dev/null || echo "$BYTES bytes") · off-site rc=0"
