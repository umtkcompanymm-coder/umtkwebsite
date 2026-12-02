#!/usr/bin/env bash
# ============================================================
#  ⏰ UMTK — PITR base backup cron (R14 · idempotent)
# ------------------------------------------------------------
#  သုံးပုံ (root) — bash deploy/install-pitr-cron.sh
#  ဖန်တီးသည် — /etc/cron.d/realestate-pitr-base (နေ့စဉ် 03:40 · local 02:30 dump နောက်)
#  ဖျက်ရန် — rm -f /etc/cron.d/realestate-pitr-base
#  log — /var/log/realestate-pitr-base.log
#  ⚠️ ဤ cron သည် **base backup သာ** — WAL archive ကို PostgreSQL ကိုယ်တိုင်
#     (`archive_command`) က ဆက်ရေးသည် ⇒ deploy/pitr-enable.sh ကို အရင် run ထားရမည်။
# ============================================================
set -euo pipefail

APP_DIR="${APP_DIR:-/opt/realestate}"
SCHEDULE="${SCHEDULE:-40 3 * * *}"
LOG_FILE="${LOG_FILE:-/var/log/realestate-pitr-base.log}"
# cron က root ဖြင့် run သည် — `reapp` တွင် REPLICATION မ ရှိ (2026-12-02 prod) ⇒ သတ်မှတ်
# replication role ကို သုံးရမည်။ password က /root/.pgpass (600) မှ ဖတ်သည် — cron ထဲ မ ရေးရ။
DB_USER="${DB_USER:-pitr_backup}"
# base backup ၇ ခု = ၇ ရက် ⇒ WAL retention က အိုဆုံး base မှ စ၍ ထားသဖြင့် WAL ပါ ၇ ရက်
# (archive_timeout=900 ဖြင့် ~1.5 GB/ရက် ⇒ ~10 GB) စုပုံမည်။ disk 33 GB ⇒ ၃ ရက် (~4.5 GB) သာ။
KEEP="${KEEP:-3}"
CRON_FILE=/etc/cron.d/realestate-pitr-base

[ -f "$APP_DIR/deploy/pitr-basebackup.sh" ] || { echo "❌ $APP_DIR/deploy/pitr-basebackup.sh မ တွေ့ပါ"; exit 2; }
chmod 755 "$APP_DIR/deploy/pitr-basebackup.sh" "$APP_DIR/deploy/pitr-enable.sh" "$APP_DIR/deploy/pitr-restore-drill.sh"
: >> "$LOG_FILE"; chmod 640 "$LOG_FILE"

cat > "$CRON_FILE" <<CRON
# 🕰️ UMTK — PITR base backup (နေ့စဉ်) + $KEEP ခု ထိန်း (R14)
# တည်ဆောက်သူ — deploy/install-pitr-cron.sh · ဖျက်ရန် — rm -f $CRON_FILE
SHELL=/bin/bash
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
MAILTO=""
$SCHEDULE root APP_DIR=$APP_DIR DB_USER=$DB_USER KEEP=$KEEP bash $APP_DIR/deploy/pitr-basebackup.sh >> $LOG_FILE 2>&1
CRON
chmod 644 "$CRON_FILE"
echo "✅ cron တပ်ပြီး — $CRON_FILE ($SCHEDULE) · log $LOG_FILE"
