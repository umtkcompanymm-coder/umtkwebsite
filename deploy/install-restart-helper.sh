#!/bin/bash
# ============================================================
#  🔧 restart helper တပ်ဆင်ရန် — **root သာ run** (2026-11-20)
# ------------------------------------------------------------
#  run:
#    bash deploy/install-restart-helper.sh
#
#  လုပ်သည် —
#    ① `re-app-restart.sh` → `/usr/local/sbin/re-app-restart` (root:root 0755)
#    ② `sudoers-re-app-restart` → `/etc/sudoers.d/re-app-restart` (root:root 0440)
#    ③ `visudo -c` ဖြင့် syntax စစ် (မမှန်လျှင် ဖျက်ပြီး ရပ် — lock-out မဖြစ်စေရ)
#    ④ `re-app` user ၏ အခွင့် စာရင်း ပြ (helper တစ်ခုတည်း ဖြစ်ရမည်)
# ============================================================
set -euo pipefail

if [ "$(id -u)" -ne 0 ]; then
  echo "install-restart-helper: root သာ run နိုင်သည်" >&2
  exit 1
fi

SRC_DIR="$(cd "$(dirname "$0")" && pwd)"
HELPER=/usr/local/sbin/re-app-restart
DROPIN=/etc/sudoers.d/re-app-restart

install -o root -g root -m 0755 "$SRC_DIR/re-app-restart.sh" "$HELPER"
install -o root -g root -m 0440 "$SRC_DIR/sudoers-re-app-restart" "$DROPIN"

# syntax မမှန် ⇒ sudo လုံးဝ ပျက် — ချက်ချင်း ဖျက်
if ! visudo -c -f "$DROPIN" >/dev/null 2>&1; then
  echo "install-restart-helper: $DROPIN syntax မမှန် — ဖျက်လိုက်သည်" >&2
  rm -f "$DROPIN"
  exit 1
fi

echo "✔ helper: $HELPER"
ls -l "$HELPER" "$DROPIN"

# `re-app` က ဘာ run နိုင်သည် — helper တစ်ခုတည်း ဖြစ်ရမည်
echo "--- re-app ၏ အခွင့် ---"
sudo -l -U re-app 2>/dev/null | sed -n '/may run/,$p' || true

# argument ပါလျှင် ငြင်းကြောင်း စမ်း (helper ကို မ run — systemd-run အထိ မ ရောက်)
if sudo -u re-app sudo -n -- "$HELPER" --probe >/dev/null 2>&1; then
  echo "install-restart-helper: ⚠️ argument ပါသော ခေါ်ဆိုမှုကို လက်ခံနေသည် — စစ်ပါ" >&2
  exit 1
fi
echo "✔ argument ပါသော ခေါ်ဆိုမှု ငြင်းသည်"
