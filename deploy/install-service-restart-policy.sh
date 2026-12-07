#!/usr/bin/env bash
# ============================================================
#  🔁 Service restart policy — postgresql · pgbouncer (SPOF ကွက်လပ် ပိတ်)
# ------------------------------------------------------------
#  ဘာကြောင့် (2026-12-03 စစ်ဆေးချက်) —
#    `systemctl show -p Restart` ရလဒ်:
#      nginx=always · redis-server=always · re-app(+@3002)=always
#      postgresql=**no** · pgbouncer=**no**
#  ⇒ DB (သို့) connection pooler သည် OOM/panic ဖြင့် ရပ်သွားလျှင် watchdog က
#    Telegram သာ သတိပေးသည် — လူ မ ရောက်မချင်း site တစ်ခုလုံး ကျနေမည်
#    (RTO က လူကို မှီခို)။ ဤ script က drop-in ၂ ခု ထည့်ပြီး
#    `Restart=on-failure` (5s) ပေးသည် —
#      · crash / OOM kill ⇒ systemd က အလိုအလျောက် ပြန်ဖွင့် (လူ မ လို)
#      · `systemctl stop` (လက်ဖြင့်) ⇒ on-failure က မပြန်ဖွင့် ⇒ rollback လွယ်
#
#  ⚠️ install လုပ်စဉ် service များကို **restart မ လုပ်** — drop-in က နောက်
#     restart/reboot တွင် သက်ရောက်သည် (လက်ရှိ လည်ပတ်နေမှုကို မ ထိခိုက်)။
#
#  run (root):
#    bash deploy/install-service-restart-policy.sh           # တပ်
#    bash deploy/install-service-restart-policy.sh --check   # လက်ရှိ အနေအထား သာ
# ============================================================
set -euo pipefail

CHECK=0
[ "${1:-}" = "--check" ] && CHECK=1

UNITS=(postgresql pgbouncer)

state() {
  for u in "${UNITS[@]}"; do
    printf '  %-12s active=%-8s restart=%s\n' "$u" \
      "$(systemctl is-active "$u" 2>/dev/null || true)" \
      "$(systemctl show -p Restart --value "$u" 2>/dev/null || echo '?')"
  done
}

if [ "$CHECK" = 1 ]; then
  echo "== restart policy အခြေအနေ =="
  state
  exit 0
fi

if [ "$(id -u)" -ne 0 ]; then
  echo "install-service-restart-policy: root သာ run နိုင်သည်" >&2
  exit 1
fi

for u in "${UNITS[@]}"; do
  if ! systemctl cat "$u" >/dev/null 2>&1; then
    echo "⚠️  unit မ တွေ့ — $u (ကျော်)"
    continue
  fi
  dir="/etc/systemd/system/${u}.service.d"
  mkdir -p "$dir"
  cat > "$dir/10-restart.conf" <<'EOF'
# ============================================================
#  🔁 Auto-restart on crash — 2026-12-03 (deploy/install-service-restart-policy.sh)
#  ဘာကြောင့် — unit မူလတွင် Restart=no ဖြစ်သဖြင့် crash/OOM ဖြစ်လျှင်
#  လူ မ ရောက်မချင်း ကျနေသည်။ on-failure ဖြင့် crash ကို အလိုအလျောက်
#  ပြန်ဖွင့်သည်; လက်ဖြင့် `systemctl stop` ကိုမူ မ ပြန်ဖွင့် (rollback လွယ်)။
# ============================================================
[Service]
Restart=on-failure
RestartSec=5s
EOF
  echo "✅ $dir/10-restart.conf"
done

systemctl daemon-reload
echo "== ပြီးနောက် =="
state
echo "ℹ️  လက်ရှိ process များကို မ ရပ်ရ — နောက် restart/reboot တွင် သက်ရောက်မည်"
