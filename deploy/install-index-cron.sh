#!/usr/bin/env bash
# ============================================================
#  📊 UMTK — index အသုံးပြုမှု အပတ်စဉ် စစ်ဆေးမှု cron (idempotent)
# ------------------------------------------------------------
#  ဆာဗာပေါ် (root) တစ်ကြိမ် ပြေးရန် —
#    bash /opt/realestate/deploy/install-index-cron.sh
#  (သို့) လက်မှ — ssh root@host 'bash -s' < deploy/install-index-cron.sh
#
#  လုပ်ပေးသည် — /etc/cron.d/realestate-index-usage (တနင်္လာ 03:20)
#   · `scripts/index-usage.mjs --save --alert` (= `npm run db:index-watch -- --alert`) → snapshot သိမ်း
#     + [dup] (သို့) **row တိုးလာသော်လည်း scan 0** တွေ့လျှင် email/log သတိပေး
#   · ရှာရန် — grep '\[ALERT\]' /var/log/realestate-index-usage.log
#   · ရလဒ် log — /var/log/realestate-index-usage.log
#  ဖျက်ရန် — rm -f /etc/cron.d/realestate-index-usage
# ============================================================
set -euo pipefail

APP_DIR="${APP_DIR:-/opt/realestate}"
SCHEDULE="${SCHEDULE:-20 3 * * 1}"      # မိနစ် နာရီ ရက် လ ရက်သတ္တပတ် (1 = တနင်္လာ)
LOG_FILE="${LOG_FILE:-/var/log/realestate-index-usage.log}"
# history/snapshot ဖိုင် — app (re-app user) က admin panel မှ ဖတ်နိုင်ရန် /var/lib/umtk (root:re-app 775 · file 664)
HISTORY_FILE="${HISTORY_FILE:-/var/lib/umtk/index-usage-history.jsonl}"
# history ဖိုင် — ရှိပြီးသား (root ၏ ~/.local/state) မှ ဆက်လက် သုံးနိုင်ရန် လွှဲပြောင်း
HISTORY_DIR="$(dirname "$HISTORY_FILE")"
mkdir -p "$HISTORY_DIR"
if getent group re-app >/dev/null 2>&1; then chown "root:re-app" "$HISTORY_DIR"; chmod 775 "$HISTORY_DIR"; fi
LEGACY_HISTORY="/root/.local/state/umtk/index-usage-history.jsonl"
if [ ! -s "$HISTORY_FILE" ] && [ -s "$LEGACY_HISTORY" ]; then cp "$LEGACY_HISTORY" "$HISTORY_FILE"; echo "ℹ history လွှဲပြောင်း — $LEGACY_HISTORY → $HISTORY_FILE"; fi
touch "$HISTORY_FILE"
if getent group re-app >/dev/null 2>&1; then chown "root:re-app" "$HISTORY_FILE"; fi
chmod 664 "$HISTORY_FILE"

CRON_FILE=/etc/cron.d/realestate-index-usage

NODE_BIN="${NODE_BIN:-$(command -v node || true)}"
[ -n "$NODE_BIN" ] || { echo "❌ node မ တွေ့ပါ — NODE_BIN=/usr/bin/node ဖြင့် ပြေးပါ"; exit 2; }
[ -f "$APP_DIR/server/scripts/index-usage.mjs" ] || { echo "❌ $APP_DIR/server/scripts/index-usage.mjs မ တွေ့ပါ"; exit 2; }

# cron daemon ရှိ/မ ရှိ
if ! command -v crontab >/dev/null 2>&1; then
  echo "⚠ cron မ တပ်ဆင်ထားပါ — apt install cron && systemctl enable --now cron"
fi

cat > "$CRON_FILE" <<CRON
# 📊 UMTK — index အသုံးပြုမှု အပတ်စဉ် စစ်ဆေးမှု ([dup] တွေ့လျှင် သတိပေး)
# တည်ဆောက်သူ — deploy/install-index-cron.sh · ဖျက်ရန် — rm -f $CRON_FILE
# ရလဒ် — $LOG_FILE (သတိပေးချက် — settings ၏ notify_email သို့ email · မ ရလျှင် ထို log ထဲ)
SHELL=/bin/bash
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
MAILTO=""
UMTK_INDEX_HISTORY=$HISTORY_FILE
$SCHEDULE root cd $APP_DIR/server && UMTK_INDEX_HISTORY=$HISTORY_FILE $NODE_BIN scripts/index-usage.mjs --save --alert >> $LOG_FILE 2>&1
CRON
chmod 644 "$CRON_FILE"
: >> "$LOG_FILE"
chmod 640 "$LOG_FILE"

echo "✅ cron တပ်ဆင်ပြီး — $CRON_FILE"
echo "   အချိန် ($SCHEDULE) · node — $NODE_BIN · log — $LOG_FILE"
echo "   snapshot — $HISTORY_FILE (admin panel: /app/index-usage မှ ကြည့်နိုင်)"
echo "   စမ်းရန် — cd $APP_DIR/server && $NODE_BIN scripts/index-usage.mjs --alert-test"
echo "   ရှာရန် — grep '\[ALERT\]' $LOG_FILE (row တိုးလာသော်လည်း scan 0 ပါလျှင် keys=… ပါမည်)"
