#!/usr/bin/env bash
# ============================================================
#  🚀 အဆင့် ၅ — nginx upstream ကို instance ၂ ခု (3001 + 3002) သို့ ဖွင့်သည်
# ------------------------------------------------------------
#  ဘာကြောင့် script — လက်ဖြင့် လုပ်လျှင် အဆင့် ၅ ခု (vhost ပြင်ခြင်း · nginx -t ·
#  reload · systemd instance တင်ခြင်း · health စစ်ခြင်း) ကို အစဉ်လိုက် မှန်ဖို့ လိုသည်။
#  အလယ်တွင် ကျလျှင် nginx က 502 ပြနိုင်သည် ⇒ ဤ script က **အဆင့်တိုင်း စစ်ပြီးမှ ရှေ့ဆက်**
#  ဖြစ်ပြီး `--rollback` ဖြင့် ယခင် အတိုင်း ပြန်ထားနိုင်သည်။
#
#  အသုံးပြုပုံ (server ပေါ်တွင် — sudo) —
#    sudo bash deploy/enable-instance2.sh --dry-run     # ဘာလုပ်မည် ကြည့်ရန် (ဘာ မ ပြောင်း)
#    sudo bash deploy/enable-instance2.sh               # ဖွင့်သည်
#    sudo bash deploy/enable-instance2.sh --rollback    # ပြန်ပိတ် (3001 တစ်ခုတည်း)
#
#  ⚠️ မဖွင့်မီ လိုအပ်ချက် (မပြည့်လျှင် email ၂ ကြိမ် / cache ကွဲ / ပုံ 404) —
#    ① `server/.env` တွင် `REDIS_URL` (leader-lock + cache မျှဝေရန်)
#    ② `server/.env` တွင် `UPLOAD_DIR` = **shared** volume (instance ၂ ခု တူညီသော လမ်း)
#  မပြည့်လျှင် script က ရပ်ပြီး ဘာ လိုသည်ကို ပြသည် (`--force` ဖြင့် သာ ကျော်နိုင်)။
# ============================================================
set -euo pipefail

# production တွင် ဖိုင် အမည်က `realestate.conf` ဖြစ်သည် — နှစ်မျိုးလုံး ရှာ
if [ -z "${VHOST:-}" ]; then
  if [ -f /etc/nginx/sites-enabled/realestate.conf ]; then VHOST=/etc/nginx/sites-enabled/realestate.conf
  else VHOST=/etc/nginx/sites-enabled/realestate; fi
fi
APP_DIR="${APP_DIR:-/opt/realestate}"
ENV_FILE="$APP_DIR/server/.env"
UNIT_SRC="$APP_DIR/deploy/re-app@.service"
UNIT_DST=/etc/systemd/system/re-app@.service
PORT2=3002
MODE=enable
FORCE=0
DRY=0

for arg in "$@"; do
  case "$arg" in
    --rollback) MODE=rollback ;;
    --dry-run)  DRY=1 ;;
    --force)    FORCE=1 ;;
    -h|--help)  sed -n '2,26p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "❌ မ သိသော option: $arg (--dry-run · --rollback · --force)"; exit 2 ;;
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

# ---------- ကြိုတင် စစ်ဆေးချက် ----------
preflight() {
  say "🔍 ကြိုတင် စစ်ဆေးချက်"
  [[ -f "$VHOST" ]] || die "vhost မ တွေ့ပါ: $VHOST (setup.sh --domain ဖြင့် တပ်ပြီးလား?)"
  [[ -f "$UNIT_SRC" ]] || die "unit template မ တွေ့ပါ: $UNIT_SRC"
  [[ -n "$NGINX_BIN" ]] || die "nginx binary မ တွေ့ပါ (nginx / clp-nginx)"
  if [[ $DRY -eq 0 && $EUID -ne 0 ]]; then die "root လိုသည် — sudo ဖြင့် run ပါ"; fi

  if [[ $MODE == enable ]]; then
    # ① Redis — မရှိလျှင် leader-lock က memory mode ⇒ email ၂ ကြိမ်
    if [[ -f "$ENV_FILE" ]] && ! grep -qE '^\s*REDIS_URL=.+' "$ENV_FILE"; then
      warn "server/.env တွင် REDIS_URL မ ရှိ — leader-lock/cache က process-memory ဖြစ်မည် (email ၂ ကြိမ် နိုင်)"
      [[ $FORCE -eq 1 ]] || die "REDIS_URL မပါဘဲ မ ဖွင့်ပါ (သို့) --force သုံးပါ"
    fi
    # ② UPLOAD_DIR — မ ရှိလျှင် instance တစ်ခုစီ၏ local disk ⇒ ပုံ 404
    if [[ -f "$ENV_FILE" ]] && ! grep -qE '^\s*UPLOAD_DIR=.+' "$ENV_FILE"; then
      warn "server/.env တွင် UPLOAD_DIR မ ရှိ — instance ၂ ခုတွင် ပုံ တစ်ဖက်တွင် 404 နိုင်"
      [[ $FORCE -eq 1 ]] || die "UPLOAD_DIR (shared volume) မပါဘဲ မ ဖွင့်ပါ (runbook §၁၃) · --force ဖြင့် ကျော်နိုင်"
    fi
    # ③ port 3002 အလွတ် ဖြစ်ရ (သို့) ရှိပြီးသား ကျွန်တော်တို့ instance ဖြစ်ရ
    if ss -ltn 2>/dev/null | grep -q ":$PORT2 "; then
      warn "port $PORT2 ပွင့်နေပြီ — instance ရှိပြီးသား ဖြစ်နိုင် (idempotent ဆက်)"
    fi
  fi
  ok "ကြိုတင် စစ်ဆေးချက် အောင်"
}

# nginx vhost တွင် 3002 လိုင်း ဖွင့်/ပိတ် (comment ⇄ active)
set_upstream_line() {
  local action="$1"   # on|off
  if [[ $action == on ]]; then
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
    # လိုင်းတွင် နောက်ဆုံး comment ပါနိုင်သဖြင့် `;` ထိ သာ ယူ၍ ပြန် comment လုပ်သည်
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
  say "📦 systemd template တင်"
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
    health 3001 || warn "instance 3001 health မ ရ — ရှိပြီးသား instance ကို စစ်ပါ"
  fi

  say ""
  ok "အဆင့် ၅ ပြီး — upstream 3001 + $PORT2"
  say "   စစ်ရန် — curl -sI http://127.0.0.1/api/health  (nginx မှ ဖြန့်သည်)"
  say "   ပြန်လမ်း — sudo bash deploy/enable-instance2.sh --rollback"
}

# ---------- rollback ----------
do_rollback() {
  say "↩️  instance $PORT2 ပိတ်"
  run systemctl disable --now "re-app@$PORT2" || warn "instance $PORT2 ပိတ်လို့ မ ရ (ရှိပြီးသား မ ဖြစ်နိုင်)"
  say "🌐 nginx upstream ပြန်ပိတ်"
  set_upstream_line off
  nginx_test_reload
  ok "rollback ပြီး — instance 3001 တစ်ခုတည်း (ယခင် အပြုအမူ)"
}

case "$MODE" in
  enable)   do_enable ;;
  rollback) do_rollback ;;
esac
