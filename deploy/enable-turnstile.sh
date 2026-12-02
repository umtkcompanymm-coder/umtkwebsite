#!/usr/bin/env bash
# ============================================================
#  🛡️ UMTK — R3 register CAPTCHA (Cloudflare Turnstile) ဖွင့်ရန် — တစ်ချက် တည်း
# ------------------------------------------------------------
#  ကုဒ် (`lib/captcha.js` · register gate · `TurnstileBox.jsx`) က ပြီးပြီးသား —
#  ကျန်သည်က **key ချိတ် + client build အသစ်** သာ။ ဤ script က ထို ၃ နေရာကို
#  တစ်ချက် တည်း လုပ်ပေးသည် (server/.env · client/.env · build · restart · စစ်)။
#
#  Key ရယူရန် (အခမဲ့ · အကောင့် လို · ၅ မိနစ်) —
#    https://dash.cloudflare.com → Turnstile → Add widget
#      domain: umtkrealestate.com (နှင့် www ရှိလျှင် ထည့်)
#      widget mode: Managed (recommended)
#    → Site Key (`0x4AAA…`) · Secret Key (`0x4AAA…`)
#    စမ်းသပ် key (အကောင့် မ လို) — always-pass:
#      site 1x00000000000000000000AA · secret 1x0000000000000000000000000000000AA
#
#  သုံးပုံ (server ပေါ် root) —
#    bash deploy/enable-turnstile.sh --site-key <SITE> --secret-key <SECRET> [--dry-run]
#    bash deploy/enable-turnstile.sh --check          # လက်ရှိ အခြေအနေ သာ
#
#  ⚠️ key ကို command line ဖြင့် ပေးလျှင် shell history တွင် ကျန်သည် —
#  `read -rs` ဖြင့် မေးသည့် mode ကို သုံးလျှင် ပိုကောင်း (`--ask`)။
# ============================================================
set -euo pipefail

APP_DIR="${APP_DIR:-/opt/realestate}"
SERVER_ENV="$APP_DIR/server/.env"
CLIENT_ENV="$APP_DIR/client/.env"
SERVICE="${SERVICE:-re-app}"
SITE_KEY=""; SECRET_KEY=""; DRY=0; CHECK=0; ASK=0
while [ $# -gt 0 ]; do
  case "$1" in
    --site-key) SITE_KEY="${2:-}"; shift 2 ;;
    --secret-key) SECRET_KEY="${2:-}"; shift 2 ;;
    --dry-run) DRY=1; shift ;;
    --check) CHECK=1; shift ;;
    --ask) ASK=1; shift ;;
    -h|--help) sed -n '2,26p' "$0"; exit 0 ;;
    *) echo "❌ မသိ flag — $1"; exit 2 ;;
  esac
done

state() {
  echo "== လက်ရှိ အခြေအနေ =="
  echo "  server env — $(grep -cE '^TURNSTILE_(SITE|SECRET)_KEY=' "$SERVER_ENV" 2>/dev/null || echo 0)/2 key"
  echo "  client env — $(grep -cE '^VITE_TURNSTILE_SITE_KEY=' "$CLIENT_ENV" 2>/dev/null || echo 0)/1 key"
  echo "  API        — $(curl -fsS --max-time 5 http://127.0.0.1:3001/api/auth/captcha-config 2>/dev/null || echo 'မ ရ')"
}
[ "$CHECK" = 1 ] && { state; exit 0; }

if [ "$ASK" = 1 ]; then
  [ -z "$SITE_KEY" ] && { printf 'Site Key: '; read -r SITE_KEY; }
  [ -z "$SECRET_KEY" ] && { printf 'Secret Key: '; read -rs SECRET_KEY; echo; }
fi
[ -n "$SITE_KEY" ] && [ -n "$SECRET_KEY" ] || { echo "❌ --site-key နှင့် --secret-key လိုသည် (သို့) --ask"; exit 2; }

if [ "$DRY" = 1 ]; then
  echo "🔎 --dry-run — server/.env · client/.env · build · restart လုပ်မည် (ဘာမှ မ ပြောင်း)"
  state
  exit 0
fi

cp -a "$SERVER_ENV" "/root/env-backup-turnstile-$(date -u +%Y%m%dT%H%M%SZ)"
set_kv() { # file key value — ရှိလျှင် လဲ · မရှိလျှင် ထည့်
  local f="$1" k="$2" v="$3"
  if grep -qE "^${k}=" "$f"; then
    node -e '
      const fs=require("fs"),[p,k,v]=process.argv.slice(1);
      const out=fs.readFileSync(p,"utf8").split("\n").map(l=>l.startsWith(k+"=")?k+"="+v:l);
      fs.writeFileSync(p,out.join("\n"));
    ' "$f" "$k" "$v"
  else
    printf '%s=%s\n' "$k" "$v" >> "$f"
  fi
}
set_kv "$SERVER_ENV" TURNSTILE_SITE_KEY "$SITE_KEY"
set_kv "$SERVER_ENV" TURNSTILE_SECRET_KEY "$SECRET_KEY"
set_kv "$CLIENT_ENV" VITE_TURNSTILE_SITE_KEY "$SITE_KEY"
echo "✅ env နှစ်ဖိုင် — key ချိတ်ပြီ (တန်ဖိုး မ print)"

# client build — widget က build-time `VITE_TURNSTILE_SITE_KEY` ကို ဖတ်သည်
echo "⏳ client build…"
( cd "$APP_DIR/client" && npm run build >/tmp/turnstile-build.log 2>&1 ) || {
  echo "❌ client build ကျ — /tmp/turnstile-build.log"; tail -20 /tmp/turnstile-build.log; exit 1; }
echo "✅ client build — $(du -sh "$APP_DIR/client/dist" | cut -f1)"

systemctl restart "$SERVICE"
for _ in $(seq 1 60); do curl -fsS --max-time 3 http://127.0.0.1:3001/api/health >/dev/null 2>&1 && break; sleep 2; done

CFG="$(curl -fsS --max-time 5 http://127.0.0.1:3001/api/auth/captcha-config || true)"
echo "   /api/auth/captcha-config → $CFG"
echo "$CFG" | grep -q '"enabled":true' || { echo "❌ gate မ ဖွင့် — env ကို စစ်ပါ"; exit 1; }
# token မ ပါဘဲ register → 400 captcha_failed ဖြစ်ရမည် (gate တကယ် ပိတ်ကြောင်း)
CODE="$(curl -s -o /tmp/turnstile-reg.json -w '%{http_code}' -X POST http://127.0.0.1:3001/api/auth/register \
  -H 'Content-Type: application/json' -d '{"full_name":"captcha probe","email":"probe@invalid.example","phone":"09123456789","password":"x12345678"}')"
echo "   register (token မ ပါ) → HTTP $CODE · $(head -c 120 /tmp/turnstile-reg.json)"
rm -f /tmp/turnstile-reg.json
[ "$CODE" = 400 ] || { echo "❌ 400 မ ရ — gate မ အလုပ်လုပ်"; exit 1; }
echo "🎉 R3 ပြီး — register CAPTCHA ဖွင့်ပြီ (bot mass-signup ပိတ်)"
echo "   ⚠ client browser cache — အသုံးပြုသူ က hard refresh လိုနိုင် (index.html no-cache ဖြစ်လျှင် မ လို)"
