#!/usr/bin/env bash
# ============================================================
#  🧪 UMTK — R8: instance ၂ ခု (multi-instance) စစ်ဆေးမှု
# ------------------------------------------------------------
#  ဘာကြောင့် လိုသည် — R5 (nginx ၂ လိုင်း) · R7 (PgBouncer) တပ်ပြီးနောက်
#  instance ၂ ခုတွင် **scheduler (duplicate email) · upload (shared disk) ·
#  auth (JWT/CSRF) · rate-limit (Redis)** တို့ ကို တကယ် သက်သေပြရန်။
#
#  staging VPS မ ရှိသဖြင့် production host ပေါ် **read-only probe** ဖြင့် စစ်သည် —
#  `--failover` ပေးမှသာ 3002 ကို ~၂ စက္ကူန့် ရပ်ပြီး nginx က 3001 သို့ ကူးမကူး စမ်းမည်
#  (မ ပေးလျှင် ဘာမှ မ ရပ် · ဘာမှ မ ပြောင်း)။
#
#  သုံးပုံ (server ပေါ် root) —
#    bash deploy/two-instance-check.sh              # read-only
#    bash deploy/two-instance-check.sh --failover   # + 3002 stop/start (~၅ စက္ကန့်)
#  exit — 0 = အားလုံး အောင် · 1 = တစ်ခုခု ကျ · 2 = instance မ ရှိ / env မ ရ
# ============================================================
set -uo pipefail

APP_DIR="${APP_DIR:-/opt/realestate}"
SERVER_DIR="$APP_DIR/server"
ENV_FILE="$SERVER_DIR/.env"
DOMAIN="${DOMAIN:-umtkrealestate.com}"
PORTS="${PORTS:-3001 3002}"
UPLOAD_DIR="${UPLOAD_DIR:-$SERVER_DIR/uploads}"
FAILOVER=0
[ "${1:-}" = "--failover" ] && FAILOVER=1

FAIL=0
ok()  { printf '  ✅ %s\n' "$1"; }
no()  { printf '  ❌ %s\n' "$1"; FAIL=$((FAIL + 1)); }
hdr() { printf '\n== %s ==\n' "$1"; }

unit_of() { # port → systemd unit (3001 = re-app · 3002 = re-app@3002)
  if [ "$1" = "3001" ]; then echo "re-app"; else echo "re-app@$1"; fi
}
health() { curl -fsS --max-time 5 "http://127.0.0.1:$1/api/health" 2>/dev/null; }
# nginx ကို စမ်းသည့် helper — port 80 သည် 301 (https redirect) ပြန်သဖြောင့်
# 443 ကို `--resolve` ဖြင့် loopback သို့ ချိတ်ပြီး စစ်ရသည် (2026-12-01 ပထမ run တွင် 0/3 ဖြစ်ခဲ့သည့် အကြောင်း)
nginx_code() { curl -s -o /dev/null -w '%{http_code}' --max-time 5 --resolve "$DOMAIN:443:127.0.0.1" "https://$DOMAIN/api/health" 2>/dev/null; }

printf '🧪 instance စစ်ဆေးမှု — %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)"

# ---------------- ① process ၂ ခု တကယ် တက်/မ တက် ----------------
hdr "① instance (port ၂ ခု)"
ALIVE=""
for p in $PORTS; do
  # ⚠️ `grep -q` ကို pipe ၏ အဆုံးတွင် မ သုံးရ — စောစီး exit လုပ်သဖြင့် ဘယ်ဘက် command
  # က SIGPIPE (141) ရပြီး `pipefail` အောက်တွင် pipeline ကျသည် (ဤ bug ကို R8 ပထမ run တွင် မိသည်)
  if ss -ltn 2>/dev/null | grep -E ":$p[[:space:]]" >/dev/null; then
    ok "$p နားထောင် နေသည်"
    ALIVE="$ALIVE $p"
  else
    no "$p မ နားထောင် — systemctl status $(unit_of "$p")"
  fi
done
[ -n "${ALIVE// /}" ] || { echo "⛔ instance မ ရှိ — ရပ်"; exit 2; }

# ---------------- ② health + rate-limit backend ----------------
hdr "② health + Redis (rate-limit = shared store)"
for p in $PORTS; do
  H="$(health "$p")"
  case "$H" in
    *'"ok":true'*) ok "$p health ok:true" ;;
    *) no "$p health မ မှန် — $(printf '%s' "$H" | head -c 80)" ;;
  esac
  case "$H" in
    *'"rateLimit":"redis"'*) ok "$p rateLimit=redis (instance များ တူညီသော store)" ;;
    *) no "$p rateLimit ≠ redis — Redis မ ချိတ် ⇒ ban/limit/cache ကွဲမည်" ;;
  esac
done

# ---------------- ③ scheduler leader-lock (duplicate email ကာကွယ်မှု) ----------------
hdr "③ scheduler leader-lock (job တစ်ခုကို တစ်ခုတည်း)"
if grep -qE '^REDIS_URL=.' "$ENV_FILE" 2>/dev/null; then
  ok "$ENV_FILE ထဲ REDIS_URL ရှိ"
else
  no "$ENV_FILE ထဲ REDIS_URL မ ရှိ ⇒ memory mode (instance ၁ ခုသာ ခွင့်ပြု)"
fi
if grep -qE '^SINGLE_INSTANCE=1' "$ENV_FILE" 2>/dev/null; then
  no "SINGLE_INSTANCE=1 — lock ပိတ်ထား ⇒ instance ၂ ခုတွင် job နှစ်ခါ run မည်"
else
  ok "SINGLE_INSTANCE ပိတ်ထား (lock ဖွင့်)"
fi
if grep -q 'createSchedulerGate' "$SERVER_DIR/src/index.js" 2>/dev/null; then
  ok "index.js — job များ createSchedulerGate ဖြင့် ပတ်ထား"
else
  no "index.js — createSchedulerGate မ တွေ့ ⇒ job များ lock မ ပါ"
fi
for p in $PORTS; do
  u="$(unit_of "$p")"
  if journalctl -u "$u" -o cat --no-pager 2>/dev/null | grep 'Redis leader-lock ဖွင့်ထား' >/dev/null; then
    ok "$u boot log — Redis leader-lock ဖွင့်ထား"
  else
    no "$u boot log — leader-lock လိုင်း မ တွေ့ (log rotate ဖြစ်နိုင် — restart ပြီး ပြန်စစ်)"
  fi
done
LOCKS="$(redis-cli --scan --pattern 'sched:lock:*' 2>/dev/null | wc -l | tr -d ' ')"
printf '  ℹ redis sched:lock:* = %s (ephemeral — tick အကြား 0 ဖြစ်နိုင်သည်)\n' "${LOCKS:-?}"

# ---------------- ④ upload — shared disk (instance ၂ ခုလုံး တူညီသော ဖိုင် ပြန်) ----------------
hdr "④ upload — shared volume"
PICK="$(find "$UPLOAD_DIR" -type f 2>/dev/null | head -1)"
if [ -z "$PICK" ]; then
  no "$UPLOAD_DIR ထဲ ဖိုင် မ တွေ့ — စမ်းလို့ မ ရ"
else
  REL="${PICK#"$UPLOAD_DIR"/}"
  DISK_SHA="$(sha256sum "$PICK" | cut -d' ' -f1)"
  printf '  ℹ စမ်းသည့် ဖိုင် — %s (%s bytes)\n' "$REL" "$(stat -c%s "$PICK")"
  for p in $PORTS; do
    S="$(curl -fsS --max-time 10 "http://127.0.0.1:$p/uploads/$REL" 2>/dev/null | sha256sum | cut -d' ' -f1)"
    if [ -n "$S" ] && [ "$S" = "$DISK_SHA" ]; then
      ok "$p /uploads/$REL — disk နှင့် hash တူ (shared disk ✔)"
    else
      no "$p /uploads/$REL — hash မ တူ / မ ရ ⇒ instance က အခြား disk ဖတ်နေသည်"
    fi
  done
fi

# ---------------- ⑤ auth — JWT/CSRF (instance နှစ်ခု တူညီသော secret) ----------------
hdr "⑤ auth — CSRF cookie + token မ ပါလျှင် 401"
for p in $PORTS; do
  if curl -sSI --max-time 5 "http://127.0.0.1:$p/" 2>/dev/null | grep -i 'set-cookie: *re_csrf=' >/dev/null; then
    ok "$p — re_csrf cookie ထုတ် (CSRF secret တူ)"
  else
    no "$p — re_csrf cookie မ တွေ့"
  fi
  # `/api/auth/me` သည် token မ မှန်လျှင် 200 + `{"user":null}` ပြန်သည် (401 မ ဟုတ်) —
  # ထို့ကြောင့် "anonymous ပြန်/မ ပြန်" ကို စစ်သည် (token မှား ⇒ user မ ရ)
  CODE="$(curl -s -o /tmp/.tic-auth.$$ -w '%{http_code}' --max-time 5 -H 'Authorization: Bearer invalid.probe.token' "http://127.0.0.1:$p/api/auth/me" 2>/dev/null)"
  BODY="$(cat /tmp/.tic-auth.$$ 2>/dev/null | tr -d ' ')"
  if { [ "$CODE" = "401" ] || [ "$CODE" = "403" ]; } || { [ "$CODE" = "200" ] && [ "$BODY" = '{"user":null}' ]; }; then
    ok "$p /api/auth/me (token မှား) → $CODE ${BODY:-}"
  else
    no "$p /api/auth/me (token မှား) → $CODE ${BODY:0:40} (anonymous မ ဖြစ်)"
  fi
done
rm -f "/tmp/.tic-auth.$$"

# ---------------- ⑥ public read — DB/cache နှစ်ဖက် တူ/မ တူ ----------------
hdr "⑥ public API — instance ၂ ခု ပြန်သည့် body တူ/မ တူ"
BODIES=""
for p in $PORTS; do
  B="$(curl -fsS --max-time 10 "http://127.0.0.1:$p/api/public/properties?limit=1" 2>/dev/null | sha256sum | cut -d' ' -f1)"
  printf '  ℹ %s → %s\n' "$p" "${B:-မ ရ}"
  BODIES="$BODIES $B"
done
UNIQ="$(printf '%s\n' $BODIES | sort -u | wc -l | tr -d ' ')"
if [ "$UNIQ" = "1" ] && ! printf '%s' "$BODIES" | grep -q '^ *$'; then
  ok "body hash တူ — shared DB/cache ✔"
else
  no "body hash မ တူ ($UNIQ မျိုး) — cache/DB ကွဲခြင်း ရှိ/မ ရှိ စစ်ပါ"
fi

# ---------------- ⑦ restart churn ----------------
hdr "⑦ restart (crash-loop မ ရှိ/ရှိ)"
for p in $PORTS; do
  u="$(unit_of "$p")"
  N="$(systemctl show -p NRestarts --value "$u" 2>/dev/null | tr -d ' ')"
  if [ "${N:-0}" = "0" ]; then ok "$u NRestarts=0"; else no "$u NRestarts=$N (crash-loop ဖြစ်ဖူး)"; fi
done

# ---------------- ⑧ nginx failover (--failover ပေးမှသာ) ----------------
if [ "$FAILOVER" = "1" ]; then
  hdr "⑧ nginx failover — 3002 ကို ~၂ စက္ကန့် ရပ်စမ်း"
  NGINX_OK=0
  for i in 1 2 3; do
    C="$(nginx_code)"
    [ "$C" = "200" ] && NGINX_OK=$((NGINX_OK + 1))
  done
  [ "$NGINX_OK" = "3" ] && ok "nginx (instance ၂ ခု) → 200 ×3" || no "nginx → 200 ရသည်က $NGINX_OK/3"

  STOPPED=0
  trap '[ "$STOPPED" = 1 ] && systemctl start re-app@3002' EXIT
  if systemctl stop re-app@3002; then
    STOPPED=1
    sleep 2
    FOK=0
    for i in 1 2 3; do
      C="$(nginx_code)"
      [ "$C" = "200" ] && FOK=$((FOK + 1))
    done
    [ "$FOK" = "3" ] && ok "3002 ရပ်ချိန် nginx → 200 ×3 (3001 သို့ ကူး ✔)" || no "3002 ရပ်ချိန် nginx → 200 ရသည်က $FOK/3"
    systemctl start re-app@3002
    STOPPED=0
    for _ in $(seq 1 30); do curl -fsS --max-time 3 http://127.0.0.1:3002/api/health >/dev/null 2>&1 && break; sleep 2; done
    case "$(health 3002)" in
      *'"ok":true'*) ok "3002 ပြန် တက် (health ok:true)" ;;
      *) no "3002 ပြန် မ တက် — systemctl status re-app@3002" ;;
    esac
  else
    no "systemctl stop re-app@3002 မ ရ — failover မ စမ်းရ"
  fi
  trap - EXIT
else
  hdr "⑧ nginx failover"
  printf '  ⏭ မ စမ်းရ (--failover မ ပေး) — 3002 ရပ်စမ်းမည် မ ဟုတ်\n'
fi

# ---------------- summary ----------------
printf '\n================ summary ================\n'
if [ "$FAIL" = "0" ]; then
  printf '🎉 PASS — စစ်ချက် အားလုံး အောင် (instance %s)\n' "$PORTS"
  exit 0
fi
printf '❌ FAIL — ကျသည့် စစ်ချက် %s ခု (အထက်ပါ ❌ လိုင်း ကြည့်)\n' "$FAIL"
exit 1
