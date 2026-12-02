#!/usr/bin/env bash
# ============================================================
#  ⏰ UMTK — WAL off-site sync cron (R14 · idempotent)
# ------------------------------------------------------------
#  သုံးပါ (root) — bash deploy/install-offsite-wal-cron.sh
#  ဖန်တီးသည် — /etc/cron.d/realestate-offsite-wal (နာရီတိုင်း :20)
#  ဖျက်ရန် — rm -f /etc/cron.d/realestate-offsite-wal
#  log — /var/log/realestate-offsite-wal.log
#  ⚠️ `archive_mode=on` + base backup ရှိပြီးမှ အကျိုးရှိသည် (deploy/pitr-enable.sh · pitr-basebackup.sh)
# ============================================================
set -euo pipefail

APP_DIR="${APP_DIR:-/opt/realestate}"
SCHEDULE="${SCHEDULE:-20 * * * *}"
LOG_FILE="${LOG_FILE:-/var/log/realestate-offsite-wal.log}"
CRON_FILE=/etc/cron.d/realestate-offsite-wal

[ -f "$APP_DIR/deploy/offsite-wal-sync.sh" ] || { echo "❌ $APP_DIR/deploy/offsite-wal-sync.sh မ တွေ့ပါ"; exit 2; }
chmod 755 "$APP_DIR/deploy/offsite-wal-sync.sh"
: >> "$LOG_FILE"; chmod 640 "$LOG_FILE"

cat > "$CRON_FILE" <<CRON
# ☁️ UMTK — WAL archive → off-site (Telegram/MEGA) (R14)
# တည်ဆောက်သူ — deploy/install-offsite-wal-cron.sh · ဖျက်ရန် — rm -f $CRON_FILE
SHELL=/bin/bash
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
MAILTO=""
$SCHEDULE root APP_DIR=$APP_DIR bash $APP_DIR/deploy/offsite-wal-sync.sh >> $LOG_FILE 2>&1
CRON
chmod 644 "$CRON_FILE"
echo "✅ cron တပ်ပြီး — $CRON_FILE ($SCHEDULE) · log $LOG_FILE"
