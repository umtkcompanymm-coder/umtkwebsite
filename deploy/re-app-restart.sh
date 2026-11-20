#!/bin/bash
# ============================================================
#  🔁 re-app restart helper — **root သာ run နိုင်** (2026-11-20)
# ------------------------------------------------------------
#  တပ်ရန် (root အနေဖြင့်):
#    install -o root -g root -m 0755 deploy/re-app-restart.sh /usr/local/sbin/re-app-restart
#    install -o root -g root -m 0440 deploy/sudoers-re-app-restart /etc/sudoers.d/re-app-restart
#    visudo -c -f /etc/sudoers.d/re-app-restart
#
#  app (`re-app` user) က `sudo -n -- /usr/local/sbin/re-app-restart` ဖြင့် ခေါ်သည်
#  (`POST /api/system/restart` → routes/system.js)။
#  ⚠️ script ကို root:root 0755 ထားရမည် — re-app က ပြင်နိုင်လျှင် sudoers က အလကား။
# ============================================================
set -euo pipefail

# root မဟုတ်လျှင် ရပ် (sudoers က ကာကွယ်သော်လည်း defense-in-depth)
if [ "$(id -u)" -ne 0 ]; then
  echo "re-app-restart: root သာ run နိုင်သည်" >&2
  exit 1
fi

# argument လုံးဝ မ လက်ခံ (sudoers တွင်လည်း arg မပါဟု ချုပ်ထားသည်)
if [ "$#" -ne 0 ]; then
  echo "re-app-restart: argument မ လက်ခံပါ" >&2
  exit 1
fi

if [ ! -x /usr/bin/systemd-run ]; then
  echo "re-app-restart: systemd-run မ ရှိပါ" >&2
  exit 1
fi

# ⏱ ၃ စက္ကန့်အကြာမှ restart — HTTP response က app မသေမီ ပြန်ရန်
# (systemd-run က transient unit ဖြစ်၍ re-app ၏ cgroup နှင့် မ ကြောင်း — restart က မ သတ်နိုင်)
exec /usr/bin/systemd-run --quiet --collect --unit=re-app-restart --on-active=3s /bin/systemctl restart re-app
