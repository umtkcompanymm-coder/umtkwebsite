#!/usr/bin/env bash
# ============================================================
#  ⏰ UMTK — DB-only off-site dump cron (A4 · idempotent)
# ------------------------------------------------------------
#  သုံးပုံ (root) — bash deploy/install-offsite-db-cron.sh
#  ဖန်တီးသည် — /etc/cron.d/realestate-offsite-db (နေ့စဉ် 03:10 UTC host time)
#   · local cron (02:30) ပြီးမှ run ⇒ dump အသစ်ဆုံးကို ထပ်မံ မဖန်တီးဘဲ မ run လည်း ရ
#     (ဤ script က dump ကို ကိုယ်တိုင် ဖန်တီးသည် — 02:30 ဖိုင်ကို မှီခိုသည် မ ဟုတ်)
#  ဖျက်ရန် — rm -f /etc/cron.d/realestate-offsite-db
#  log — /var/log/realestate-offsite-db.log
# ============================================================
set -euo pipefail

APP_DIR="${APP_DIR:-/opt/realestate}"
SCHEDULE="${SCHEDULE:-10 3 * * *}"
LOG_FILE="${LOG_FILE:-/var/log/realestate-offsite-db.log}"
CRON_FILE=/etc/cron.d/realestate-offsite-db

[ -f "$APP_DIR/deploy/offsite-db-dump.sh" ] || { echo "❌ $APP_DIR/deploy/offsite-db-dump.sh မ တွေ့ပါ"; exit 2; }
chmod 755 "$APP_DIR/deploy/offsite-db-dump.sh"
: >> "$LOG_FILE"; chmod 640 "$LOG_FILE"

cat > "$CRON_FILE" <<CRON
# ☁️ UMTK — DB-only off-site dump (Telegram/MEGA) + 30 ရက် ထိန်း (A4)
# တည်ဆောက်သူ — deploy/install-offsite-db-cron.sh · ဖျက်ရန် — rm -f $CRON_FILE
SHELL=/bin/bash
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
MAILTO=""
$SCHEDULE root APP_DIR=$APP_DIR bash $APP_DIR/deploy/offsite-db-dump.sh >> $LOG_FILE 2>&1
CRON
chmod 644 "$CRON_FILE"
echo "✅ cron တပ်ပြီး — $CRON_FILE ($SCHEDULE) · log $LOG_FILE"
