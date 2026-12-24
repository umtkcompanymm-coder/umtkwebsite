#!/usr/bin/env bash
# ============================================================
#  🚀 အဆင့် ၅ — nginx upstream ကို instance ၂ ခု (3001 + 3002) သို့ ဖွင့်သည်
# ------------------------------------------------------------
#  ဘာကြောင့် script — လက်ဖြင့်လုပ်လျှင် vhost ပြင်ခြင်း · nginx -t ·
#  reload · systemd instance တင်ခြင်း · health စစ်ခြင်းကို အစဉ်လိုက်
#  မှန်ဖို့ လိုသည်။ ဤ script က အဆင့်တိုင်း စစ်ပြီးမှ ရှေ့ဆက်သည်။
#
#  အသုံးပြုပုံ (server ပေါ်တွင် — sudo) —
#    sudo bash deploy/enable-instance2.sh --dry-run     # ဘာလုပ်မည် ကြည့်ရန်
#    sudo bash deploy/enable-instance2.sh               # ဖွင့်သည်
#    sudo bash deploy/enable-instance2.sh --rollback    # ပြန်ပိတ် (3001 တစ်ခုတည်း)
#
#  ⚠️ မဖွင့်မီ မဖြစ်မနေ လိုအပ်ချက်များ (တစ်ခုခု မ ပြည့်လျှင် ရပ် — force option မ ရှိ) —
#    ① `server/.env` တွင် `REDIS_URL` ရှိပြီး Redis ကို တကယ် PING ရမည်
#    ② `MULTI_INSTANCE=1` (သို့) `RESTORE_REQUIRE_SHARED_STORAGE=1`
#    ③ Shared roots လေးခု — UPLOAD_DIR · BACKUP_DIR · RESTORE_STAGING_ROOT ·
#       RESTORE_REPLACED_ROOT — explicit absolute path ဖြစ်ပြီး directory ရှိရမည်
#    ④ `SINGLE_INSTANCE=1` ပိတ်ထားရမည်။ instance ၁ (`re-app@3001`) unit ရှိရမည်။
# ============================================================
set -euo pipefail

if [ -z "${VHOST:-}" ]; then
  if [ -f /etc/nginx/sites-enabled/realestate.conf ]; then VHOST=/etc/nginx/sites-enabled/realestate.conf
  else VHOST=/etc/nginx/sites-enabled/realestate; fi
fi
APP_DIR="${APP_DIR:-/opt/realestate}"
ENV_FILE="$APP_DIR/server/.env"
UNIT_SRC="$APP_DIR/deploy/re-app@.service"
UNIT_DST=/etc/systemd/system/re-app@.service
APP_USER="${APP_USER:-re-app}"
PORT1=3001
PORT2=3002
MODE=enable
DRY=0

for arg in "$@"; do
  case "$arg" in
    --rollback) MODE=rollback ;;
    --dry-run)  DRY=1 ;;
    -h|--help)  sed -n '2,25p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "❌ မ သိသော option: $arg (--dry-run · --rollback)"; exit 2 ;;
  esac
done

say()  { printf '%s\n' "$*"; }
ok()   { printf '✅ %s\n' "$*"; }
warn() { printf '⚠️  %s\n' "$*"; }
die()  { printf '❌ %s\n' "$*" >&2; exit 1; }
run()  { if [[ $DRY -eq 1 ]]; then printf '   [dry] %s\n' "$*"; else "$@"; fi; }

NGINX_SVC=nginx
if systemctl list-unit-files 2>/dev/null | grep -q '^clp-nginx'; then NGINX_SVC=clp-nginx; fi
NGINX_BIN=$(command -v "$NGINX_SVC" 2>/dev/null || command -v nginx 2>/dev/null || true)

env_value() { # key → non-comment value from server/.env
  grep -m1 -E "^[[:space:]]*$1=" "$ENV_FILE" 2>/dev/null | cut -d= -f2- \
    | sed -E 's/^[[:space:]]+//; s/[[:space:]]+$//; s/^"(.*)"$/\1/; s/^'\''(.*)'\''$/\1/' || true
}

flag_enabled() { # key → 1/true/yes
  local v
  v="$(env_value "$1" | tr '[:upper:]' '[:lower:]')"
  [[ "$v" == "1" || "$v" == "true" || "$v" == "yes" ]]
}

require_env_value() {
  local key="$1" value
  value="$(env_value "$key")"
  [[ -n "$value" ]] || die "server/.env မ ${key} ပါ — instance ၂ မ ဖွင့်ပါ"
}

check_redis() {
  require_env_value REDIS_URL
  say "🔍 Redis connectivity စစ်နေသည်"
  if ! ( cd "$APP_DIR/server" && env -u REDIS_URL DOTENV_CONFIG_PATH="$ENV_FILE" node --input-type=module -e '
      import "dotenv/config";
      import Redis from "ioredis";
      const url = String(process.env.REDIS_URL || "").trim();
      if (!url) process.exit(2);
      const client = new Redis(url, {
        lazyConnect: true,
        connectTimeout: 3000,
        maxRetriesPerRequest: 1,
        enableOfflineQueue: false,
        retryStrategy: () => null,
      });
      try {
        await client.connect();
        const pong = await client.ping();
        if (pong !== "PONG") process.exit(3);
      } finally {
        try { client.disconnect(); } catch {}
      }
    ' >/dev/null 2>&1 ); then
    die "Redis ကို REDIS_URL ဖြင့် မ ချိတ်နိုင်ပါ — leader-lock/rate-limit အတွက် Redis လိုသည်"
  fi
  ok "Redis PING အောင်"
}

check_shared_storage() {
  if ! flag_enabled MULTI_INSTANCE && ! flag_enabled RESTORE_REQUIRE_SHARED_STORAGE; then
    die "server/.env မ MULTI_INSTANCE=1 (သို့) RESTORE_REQUIRE_SHARED_STORAGE=1 မထားပါ — shared restore guard ဖွင့်ရမည်"
  fi
  if flag_enabled SINGLE_INSTANCE; then
    die "SINGLE_INSTANCE ဖွင့်ထားသည် — scheduler lock ပိတ်ထားလျှင် instance ၂ ခုတွင် job နှစ်ခါ run မည်"
  fi
  local key value
  for key in UPLOAD_DIR BACKUP_DIR RESTORE_STAGING_ROOT RESTORE_REPLACED_ROOT; do
    value="$(env_value "$key")"
    [[ -n "$value" ]] || die "server/.env မ ${key} (shared root) မထားပါ"
    [[ "$value" == /* ]] || die "${key} သည် absolute path ဖြစ်ရမည်"
    [[ -d "$value" && ! -L "$value" ]] || die "${key} directory မ ရှိ / symlink ဖြစ်နေသည်: $value — shared mount ကို အရင် စစ်ပါ"
    if id -u "$APP_USER" >/dev/null 2>&1 && command -v runuser >/dev/null 2>&1; then
      runuser -u "$APP_USER" -- test -w "$value" \
        || die "${key} ကို ${APP_USER} က မ ရေးနိုင်ပါ: $value"
    fi
  done
  ok "shared storage roots လေးခု explicit + writable"
}

# ---------- ကြိုတင် စစ်ဆေးချက် ----------
preflight() {
  say "🔍 ကြိုတင် စစ်ဆေးချက်"
  [[ -f "$VHOST" ]] || die "vhost မ တွေ့ပါ: $VHOST (setup.sh --domain ဖြင့် တပ်ပြီးလား?)"
  [[ -f "$UNIT_SRC" ]] || die "unit template မ တွေ့ပါ: $UNIT_SRC"
  [[ -n "$NGINX_BIN" ]] || die "nginx binary မ တွေ့ပါ (nginx / clp-nginx)"
  if [[ $DRY -eq 0 && $EUID -ne 0 ]]; then die "root လိုသည် — sudo ဖြင့် run ပါ"; fi

  if [[ $MODE == enable ]]; then
    [[ -f "$ENV_FILE" ]] || die "server/.env မ တွေ့ပါ: $ENV_FILE"
    systemctl cat "re-app@$PORT1" >/dev/null 2>&1 \
      || die "instance ၁ unit (re-app@$PORT1) မ တွေ့ပါ — deploy/setup.sh ဖြင့် အရင် install လုပ်ပါ"
    check_redis
    check_shared_storage
    # port 3002 အလွတ် ဖြစ်ရ (သို့) ရှိပြီးသား ကျွန်တော်တို့ instance ဖြစ်ရ
    if ss -ltn 2>/dev/null | grep -q ":$PORT2 "; then
      warn "port $PORT2 ပွင့်နေပြီ — instance ရှိပြီးသား ဖြစ်နိုင် (idempotent ဆက်)"
    fi
  fi
  ok "ကြိုတင် စစ်ဆေးချက် အောင်"
}

# nginx vhost တွင် 3002 လိုင်း ဖွင့်/ပိတ် (comment ⇄ active)
set_upstream_line() {
  local action="$1"   # on|off
  if [[ "$action" == on ]]; then
    if grep -qE '^\s*server 127\.0\.0\.1:3002' "$VHOST"; then
      ok "vhost တွင် 3002 လိုင်း ဖွင့်ပြီးသား"
      return 0
    fi
    grep -qE '^\s*#\s*server 127\.0\.0\.1:3002' "$VHOST" || die "vhost တွင် 3002 လိုင်း (comment ဖြစ်စေ) မ တွေ့ပါ — deploy/nginx-realestate.conf အသစ် လိုသည်"
    run cp -a "$VHOST" "$VHOST.bak.$(date +%Y%m%d-%H%M%S)"
    run sed -i -E 's|^(\s*)#\s*(server 127\.0\.0\.1:3002[^#]*)|\1\2|' "$VHOST"
  else
    if grep -qE '^\s*#\s*server 127\.0\.0\.1:3002' "$VHOST"; then
      ok "vhost တွင် 3002 လိုင်း ပိတ်ပြီးသား (comment)"
      return 0
    fi
    run cp -a "$VHOST" "$VHOST.bak.$(date +%Y%m%d-%H%M%S)"
    run sed -i -E 's|^(\s*)(server 127\.0\.0\.1:3002[^;]*;).*$|\1# \2   # ← အဆင့် ၅ တွင် ဖွင့်|' "$VHOST"
  fi
}

nginx_test_reload() {
  say "🧪 nginx config စစ်ဆေး"
  if [[ $DRY -eq 1 ]]; then printf '   [dry] %s -t && systemctl reload %s\n' "$NGINX_SVC" "$NGINX_SVC"; return 0; fi
  if ! "$NGINX_BIN" -t; then
    die "nginx -t မ အောင် — vhost ကို မ ပြောင်းထားပါ (အပေါ်က error ကို ဖတ်ပါ)"
  fi
  systemctl reload "$NGINX_SVC" 2>/dev/null || systemctl restart "$NGINX_SVC"
  ok "nginx reload ပြီး ($NGINX_SVC)"
}

health() {
  local port="$1" i
  for i in $(seq 1 20); do
    if curl -fsS --max-time 3 "http://127.0.0.1:$port/api/health" >/dev/null 2>&1; then
      ok "instance $port · /api/health ok"
      return 0
    fi
    sleep 1
  done
  warn "instance $port မှ health မ ရပါ (20s)"
  return 1
}

# ---------- enable ----------
do_enable() {
  preflight
  say "📦 systemd instance unit template တင်"
  if [[ -f "$UNIT_DST" ]] && cmp -s "$UNIT_SRC" "$UNIT_DST"; then
    ok "unit ရှိပြီးသား (တူသည်)"
  else
    run install -m 644 "$UNIT_SRC" "$UNIT_DST"
    run systemctl daemon-reload
    ok "unit တင်ပြီး"
  fi

  say "⚙️  instance $PORT2 ဖွင့်"
  run systemctl enable --now "re-app@$PORT2"
  if [[ $DRY -eq 0 ]]; then
    sleep 2
    health "$PORT2" || die "instance $PORT2 မ တက် — journalctl -u re-app@$PORT2 -n 50 ကြည့်ပါ"
  fi

  say "🌐 nginx upstream ဖွင့်"
  set_upstream_line on
  nginx_test_reload

  if [[ $DRY -eq 0 ]]; then
    health "$PORT1" || warn "instance $PORT1 health မ ရ — ရှိပြီးသား instance ကို စစ်ပါ"
  fi

  say ""
  ok "အဆင့် ၅ ပြီး — upstream $PORT1 + $PORT2"
  say "   စစ်ရန် — bash deploy/two-instance-check.sh"
  say "   ပြန်လမ်း — sudo bash deploy/enable-instance2.sh --rollback"
}

# ---------- rollback ----------
do_rollback() {
  say "↩️  instance $PORT2 ပိတ်"
  run systemctl disable --now "re-app@$PORT2" || warn "instance $PORT2 ပိတ်လို့ မ ရ (ရှိပြီးသား မ ဖြစ်နိုင်)"
  say "🌐 nginx upstream ပြန်ပိတ်"
  set_upstream_line off
  nginx_test_reload
  ok "rollback ပြီး — instance $PORT1 တစ်ခုတည်း (ယခင် အပြုအမူ)"
}

case "$MODE" in
  enable)   do_enable ;;
  rollback) do_rollback ;;
esac
