#!/usr/bin/env bash
# ============================================================
#  🚀 UMTK — ops hardening apply (server · root · တစ်ခုတည်း command)
# ------------------------------------------------------------
#  ဘာကြောင့် — DevOps စစ်ဆေးချက် (2026-12-03) တွင် host ပေါ် တင်ရန် ၃ ခု ကျန်ခဲ့သည်။
#  ထို ၃ ခုကို တစ်နေရာတည်းမှ idempotent ဖြင့် တင်ပေးသည် —
#    ① DB/pooler crash auto-restart — postgresql/pgbouncer `Restart=on-failure`
#       (`deploy/install-service-restart-policy.sh` — drop-in · လည်ပတ်နေမှုကို မ ရပ်)
#    ② alert ကို DB မမှီခိုစေရန် — `umtk-alert.mjs` + `write-alert-env.mjs` တပ်ပြီး
#       settings (encrypt) မှ bot token ကို `/etc/umtk-alert.env` (root 0600) သို့ ရွှေ့
#    ③ dead-man's switch — `HEARTBEAT_URL` (watchdog ကိုယ်တိုင် ရပ်လျှင် ပြင်ပ က သိ)
#
#  ⚠️ **`systemctl restart` မ လုပ်** — restart policy က နောက် restart/reboot တွင် သက်ရောက်သည်;
#     alert script က နောက် watchdog run (၁၀ မိနစ်) မှ စမည်။ ဒေတာ/DB ကို မ ထိ။
#  ⚠️ **② alert env ကျလျှင် ③ heartbeat ကို ဆက် လုပ်** — ③ က ② ပေါ် မ မှီခို (alert env
#     ဖိုင် မ ရှိလျှင် ③ က ဖိုင် အသစ် ဖန်တီး · ② ပြန် run ချိန် `HEARTBEAT_URL` ကို မ ဖျက်)။
#     ဆုံးတွင် ② ကျခဲ့ကြောင်း သတိပေးပြီး `exit 1` ဖြင့် ရပ်သည် (ပုံမှန် `set -e` ဖြင့် ချက်ချင်း
#     ရပ်ခြင်းကို ဖယ်သည် — ③ ကို မ လုပ်ဘဲ ကျန်ခဲ့သည့် အခြေအနေကို ဖၼ်း)။
#  ⚠️ token/URL ကို stdout/log/screen ထဲ မ ရေးရ — အောက်တွင် set/char count သာ ပြသည်။
#
#  သုံးပုံ (server · root):
#    bash deploy/apply-ops-hardening.sh --check                    # လက်ရှိ အနေအထား သာ
#    HEARTBEAT_URL='https://…' bash deploy/apply-ops-hardening.sh   # ၃ ခုလုံး တင်
#    bash deploy/apply-ops-hardening.sh --heartbeat='https://…'      # ပုံစံ ၂
#
#  Env override: APP_DIR · ALERT_ENV · SBIN · NODE_BIN · SKIP_RESTART_POLICY=1
#  ⚠️ UptimeRobot အကောင့် (ပြင်ပ monitor) က လူ လုပ်ရမည့် အလုပ်သာ — ဤ script က
#     UptimeRobot ကို မ ဖန်တီးပါ (API key/account မ ရှိ) · `deploy/check-external-monitor.sh` ဖြင့် စစ်ပါ။
# ============================================================
set -euo pipefail

APP_DIR="${APP_DIR:-/opt/realestate}"
ALERT_ENV="${ALERT_ENV:-/etc/umtk-alert.env}"
SBIN="${SBIN:-/usr/local/sbin}"
NODE_BIN="${NODE_BIN:-/usr/bin/node}"
SELF_DIR="$(cd "$(dirname "$0")" && pwd)"   # script ရှိရာ — deploy/ (repo သို့ /opt/realestate/deploy)
HEARTBEAT_URL="${HEARTBEAT_URL:-}"
CHECK=0
FAILED=0   # ② alert env ကျခဲ့လျှင် 1 — ③ ကို ဆက်လုပ်ပြီး ဆုံးတွင် ရပ်သည်

while [[ $# -gt 0 ]]; do
  case "$1" in
    --check)          CHECK=1; shift ;;
    --heartbeat=*)    HEARTBEAT_URL="${1#*=}"; shift ;;
    --heartbeat)      HEARTBEAT_URL="${2:-}"; shift; [[ $# -gt 0 ]] && shift ;;
    -h|--help)        sed -n '2,40p' "$0"; exit 0 ;;
    *) echo "⚠️  မသိသော argument: $1" >&2; shift ;;
  esac
done

is_root() { [[ "$(id -u)" -eq 0 ]]; }
need_root() {
  if ! is_root; then
    echo "❌ root သာ run နိုင်သည် — sudo bash $0 $*" >&2
    exit 1
  fi
}

# deploy/ ထဲက ဖိုင် — /opt/realestate/deploy မရှိလျှင် ဤ script ရှိရာ ဖိုဒါ (repo မှ run)
deploy_file() { # name — ဖိုင် လမ်း
  if [[ -f "$APP_DIR/deploy/$1" ]]; then
    echo "$APP_DIR/deploy/$1"
  else
    echo "$SELF_DIR/$1"
  fi
}

state_report() {
  echo "== ops hardening — လက်ရှိ အနေအထား =="
  local policy
  policy="$(deploy_file install-service-restart-policy.sh)"
  if [[ -f "$policy" ]]; then
    bash "$policy" --check || true
  else
    echo "  ⚠️ install-service-restart-policy.sh မ တွေ့ — DB/pooler restart policy ကို မ စစ်နိုင်"
  fi
  if [[ -x "$SBIN/umtk-alert.mjs" ]]; then
    echo "  alert sender   : ✅ $SBIN/umtk-alert.mjs"
  else
    echo "  alert sender   : ❌ မ တပ်ရသေး ($SBIN/umtk-alert.mjs)"
  fi
  if [[ -f "$ALERT_ENV" ]]; then
    echo "  alert env      : $ALERT_ENV ($(stat -c '%a %U:%G' "$ALERT_ENV" 2>/dev/null || echo '?'))"
    if grep -q '^TG_TOKEN=.\+' "$ALERT_ENV" 2>/dev/null; then
      echo "  TG_TOKEN       : ✅ set (တန်ဖိုး မ ပြပါ)"
    else
      echo "  TG_TOKEN       : ❌ မ ရှိ — alert သည် DB သို့ သာ ရောက်မည် (M-2)"
    fi
    if grep -q '^HEARTBEAT_URL=.\+' "$ALERT_ENV" 2>/dev/null; then
      echo "  HEARTBEAT_URL  : ✅ set (တန်ဖိုး မ ပြပါ)"
    else
      echo "  HEARTBEAT_URL  : ❌ မ ရှိ (dead-man's switch မ ရှိ)"
    fi
  else
    echo "  alert env      : ❌ $ALERT_ENV မ ရှိ"
  fi
  echo "  ℹ️  ပြင်ပ UptimeRobot monitor ကို ဤ script မ လုပ်ပါ — deploy/check-external-monitor.sh ဖြင့် စစ်ပါ"
}

if [[ "$CHECK" == "1" ]]; then
  state_report
  exit 0
fi

need_root "$@"

# ---------- ① DB/pooler crash auto-restart ----------
if [[ "${SKIP_RESTART_POLICY:-0}" == "1" ]]; then
  echo "⚠️  SKIP_RESTART_POLICY=1 — ① ကို ကျော် (postgresql/pgbouncer Restart=no အတိုင်း ကျန်)"
else
  POLICY="$(deploy_file install-service-restart-policy.sh)"
  if [[ ! -f "$POLICY" ]]; then
    echo "❌ install-service-restart-policy.sh မ တွေ့ — ① ကို မ တင်နိုင် ($POLICY)" >&2
    exit 2
  fi
  echo "==> ① DB/pooler restart policy (Restart=on-failure · လည်ပတ်နေမှုကို မ ရပ်)"
  bash "$POLICY"
fi

# ---------- ② alert — env လမ်း (DB မမှီခိုရန်) ----------
# ⚠️ ဤ step ကို function ဖြင့် ထုပ်သည် — ကျလျှင် ③ (heartbeat) ကို မ ရပ်စေရ။
#    `set -e` ကို ဖယ်ရန် function ကို `if ! …` ဖြင့် ခေါ်ပြီး အတွင်းတွင် တစ်ခုချင်း
#    `|| return 1` ဖြင့် ကိုယ်တိုင် စစ်သည် (set -e က ဖုံးသွားလျှင် မ ကျစေရ)။
apply_alert_env() {
  local ALERT_JS MIGRATE_JS
  ALERT_JS="$(deploy_file umtk-alert.mjs)"
  MIGRATE_JS="$(deploy_file write-alert-env.mjs)"
  if [[ ! -f "$ALERT_JS" || ! -f "$MIGRATE_JS" ]]; then
    echo "❌ deploy/umtk-alert.mjs သို့ deploy/write-alert-env.mjs မ တွေ့ — deploy ကို အရင် လုပ်ပါ" >&2
    return 1
  fi
  install -o root -g root -m 0755 "$ALERT_JS" "$SBIN/umtk-alert.mjs" || return 1
  install -o root -g root -m 0755 "$MIGRATE_JS" "$SBIN/write-alert-env.mjs" || return 1
  # settings (encrypt) မှ token ကို ဖိုင်သို့ ရွှေ့ — token ကို stdout တွင် မ ပြပါ
  "$NODE_BIN" --env-file="$APP_DIR/server/.env" "$SBIN/write-alert-env.mjs" || return 1
  echo "   ✓ $ALERT_ENV — TG_TOKEN · TG_CHAT_ID (root 0600)"
}

echo "==> ② alert sender — env လမ်း (token ကို settings မှ /etc/umtk-alert.env သို့)"
if ! apply_alert_env; then
  echo "❌ ② alert env မ အောင် — ③ (heartbeat) ကို ဆက် လုပ်သည် (ဆုံးတွင် exit 1)" >&2
  FAILED=1
fi

# ---------- ③ dead-man's switch (HEARTBEAT_URL) ----------
echo "==> ③ heartbeat (dead-man's switch)"
if [[ -z "$HEARTBEAT_URL" ]]; then
  echo "   ⚠️ HEARTBEAT_URL မ ပေးထား — skip"
  echo "      → HEARTBEAT_URL='https://…' bash $0   (UptimeRobot → Alert Contacts → Webhook/Push URL)"
  echo "      → ကျန် ၂ ခု (① · ②) က တင်ပြီးဖြစ်သည်"
else
  if [[ ! "$HEARTBEAT_URL" =~ ^https?:// ]]; then
    echo "❌ HEARTBEAT_URL သည် http(s) URL မဟုတ်ပါ — skip" >&2
    exit 4
  fi
  # key တစ်ခုသာ အစားထိုး · TRAFFIC_ALERTS ကဲ့သို့ ကျန်လိုင်း မ ထိ · mode 0600
  tmp="$(mktemp)"
  if [[ -f "$ALERT_ENV" ]]; then
    grep -v '^HEARTBEAT_URL=' "$ALERT_ENV" > "$tmp" || true
  fi
  printf 'HEARTBEAT_URL=%s\n' "$HEARTBEAT_URL" >> "$tmp"
  install -o root -g root -m 0600 "$tmp" "$ALERT_ENV"
  rm -f "$tmp"
  echo "   ✓ HEARTBEAT_URL set (${#HEARTBEAT_URL} chars) — $ALERT_ENV (root 0600)"
fi

# ---------- စစ်ဆေးချက် — watchdog တစ်ခါ run (alert မ ပို့) ----------
echo "==> စစ်ဆေးချက်"
if [[ -x "$SBIN/umtk-watchdog" ]]; then
  "$SBIN/umtk-watchdog" --json >/dev/null && echo "   ✓ umtk-watchdog --json အောင်"
  echo "   → Telegram test: /usr/local/sbin/umtk-watchdog --test"
else
  echo "   ⚠️ $SBIN/umtk-watchdog မ တွေ့ — watchdog ကို အရင် တပ်ပါ (RUNBOOK-P0 §၂.၃)"
fi

echo
echo "== ပြီးနောက် =="
state_report
echo
if [[ "$FAILED" != "0" ]]; then
  echo "❌ ops hardening apply — ② alert env ကျခဲ့သည် (① · ③ က တင်ပြီး · ဒေတာ/DB မ ထိ)"
  echo "   → အကြောင်းရင်း စစ်ပြီး ပြန် run: HEARTBEAT_URL='…' bash $0"
  echo "   → ထပ် run လျှင် မ ကျ (idempotent) · ③ က `HEARTBEAT_URL` ကို မ ဖျက်"
  exit 1
fi
echo "✅ ops hardening apply ပြီး — ① restart policy · ② alert env · ③ heartbeat"
echo "   ကျန်: UptimeRobot (ပြင်ပ monitor) ကို လူ က ဖွင့်ရမည် — deploy/check-external-monitor.sh"
