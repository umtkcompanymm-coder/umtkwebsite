#!/usr/bin/env bash
# ============================================================
# UMTK Real Estate — z.com Cloud VPS တစ်ခါနှိပ်ရုံ install script
#
# Target: Ubuntu 20.04 / 22.04 LTS (z.com Cloud VPS — Cloud Panel မှ
#         ဖန်တီးထားသော VM) · root / sudo ဖြင့် run ပါ
#
# Usage:
#   sudo bash setup.sh                                   # အနည်းဆုံး
#   sudo bash setup.sh --domain yourdomain.com           # domain ပါထည့် (SITE_URL + nginx)
#   sudo bash setup.sh --domain yourdomain.com --with-ssl  # SSL (Let's Encrypt) ပါထည့်
#
# Options:
#   --domain DOMAIN   Site domain (e.g. realestate.myanmar.com)
#   --with-ssl        Let's Encrypt SSL တပ်ရန် (--domain လိုအပ် · DNS က VPS IP ကို ညွှန်ပြီးမှ)
#   --db-pass PASS    PostgreSQL password (မထည့်လျှင် random ထုတ်ပေး၍ တစ်ကြိမ်သာ ပြသည်)
#   --db-user USER    PostgreSQL role name (default: reapp)
#   --db-name NAME    Database name (default: realestate_db)
#   --app-dir DIR     App directory (default: /opt/realestate)
#   --bundle FILE     ကုဒ် bundle (server ပေါ် ရောက်ပြီးသား ဖိုင်) — GitHub မှ ဆွဲရန် မလိုဘဲ
#                     ထို bundle မှ clone သည် (provision-zcom.bat က ဤလမ်းဖြင့် တင်သည်)
#
# လိုအပ်သည်မှာ — SSH root password တစ်ခုတည်း။ DB password · JWT_SECRET ·
# SETTINGS_ENCRYPTION_KEY ကို ဤ script ကိုယ်တိုင် ဖန်တီးပေးသည် (မရှိမဖြစ် —
# JWT_SECRET မရှိလျှင် server က "requireStrongSecret" ဖြင့် လုံးဝ မ စတင်ပါ)။
#
# ပြန်ပြန် run လည်း ရသည် (idempotent — .env ထဲက ရှိပြီးသား custom values မပျက်)
# ============================================================
set -euo pipefail

# ---------- Config ----------
DB_USER="reapp"
DB_NAME="realestate_db"
APP_DIR="/opt/realestate"
DOMAIN=""
WITH_SSL=0
BUNDLE_FILE=""
DB_PASS=""             # မထည့်လျှင် အောက်တွင် random ဖန်တီးသည် (hard-code မရှိတော့ပါ)

while [[ $# -gt 0 ]]; do
  case "$1" in
    --domain)   DOMAIN="$2"; shift 2 ;;
    --with-ssl) WITH_SSL=1; shift ;;
    --db-pass)  DB_PASS="$2"; shift 2 ;;
    --db-user)  DB_USER="$2"; shift 2 ;;
    --db-name)  DB_NAME="$2"; shift 2 ;;
    --app-dir)  APP_DIR="$2"; shift 2 ;;
    --bundle)   BUNDLE_FILE="$2"; shift 2 ;;
    *) echo "Unknown option: $1"; exit 1 ;;
  esac
done

# 🔑 DB password — --db-pass မပေးလျှင် random (A-Z a-z 0-9 · 24 လုံး) ဖန်တီးသည်။
# `/dev/urandom | head -c` မသုံးရ — pipefail ရှိသဖြင့် tr က SIGPIPE (141) ဖြင့် သေပြီး
# set -e က script တစ်ခုလုံးကို ရပ်သည် (fresh install မဖြစ်တော့သည့် bug)။
DB_PASS_GENERATED=0
if [[ -z "$DB_PASS" ]]; then
  DB_PASS="$(head -c 4096 /dev/urandom | LC_ALL=C tr -dc 'A-Za-z0-9' | cut -c1-24)"
  DB_PASS_GENERATED=1
fi
if [[ ${#DB_PASS} -lt 12 ]]; then
  echo "❌ DB password သည် အနည်းဆုံး 12 လုံး ရှိရမည်"
  exit 1
fi

# ---------- Preflight ----------
if [[ $EUID -ne 0 ]]; then
  echo "❌ Please run with sudo:  sudo bash setup.sh"
  exit 1
fi
# URL-encode (password ထဲက @ : / # ? & စသည်တို့ကြောင့် connection string မပျက်စေရန်)
urlencode() {
  local s="$1"
  s="${s//%/%25}"     # % ကို အရင်ဆုံး encode (နှစ်ခါ encode မဖြစ်စေရန်)
  s="${s//@/%40}"
  s="${s//:/%3A}"
  s="${s//\//%2F}"   # pattern ထဲက / ကို \  ဖြင့် escape
  s="${s//#/%23}"
  s="${s//\?/%3F}"   # pattern ထဲက ? ကို \  ဖြင့် escape (မဟုတ်ရင် စာလုံးတိုင်းနှင့် match)
  s="${s//&/%26}"
  s="${s//+/%2B}"
  s="${s//=/%3D}"
  s="${s// /%20}"
  printf '%s' "$s"
}
DB_PASS_ENC="$(urlencode "$DB_PASS")"
if [[ $DB_PASS_GENERATED -eq 1 ]]; then
  echo "🔑 PostgreSQL password (auto-generated · ဤတစ်ကြိမ်သာ ပြသည် — မှတ်ထားပါ): $DB_PASS"
else
  echo "ℹ️  PostgreSQL password for user '$DB_USER': $DB_PASS"
fi
if [[ $WITH_SSL -eq 1 && -z "$DOMAIN" ]]; then
  if [[ -t 0 ]]; then
    read -rp "Domain name (for SSL): " DOMAIN
  else
    echo "⚠️  --with-ssl ပေးထားသော်လည်း domain မပါ · interactive prompt မရနိုင် — SSL ကို ကျော်သည်"
    WITH_SSL=0
  fi
fi

log() { echo; echo "==> $*"; }

# ---------- aaPanel (z.com Private Hosting) coexistence ----------
# aaPanel သည် ၎င်း၏ ကိုယ်ပိုင် nginx/php-fpm ကို port 80/443 တွင် ဖွင့်ထားတတ်သည် —
# ဤ script ၏ nginx နှင့် port မတိုက်စေရန် ဦးစွာ ရပ်ပေးသည်။
# (aaPanel panel ကိုယ်တိုင် port 8888 တွင် ဆက်အလုပ်လုပ်နေမည် · ၎င်း၏ data/site များ မဖျက်ပါ)
if [[ -d /www/server ]]; then
  echo "ℹ️  aaPanel တွေ့ရသည် — ၎င်း၏ nginx/php-fpm ကို ရပ်ပါမည် (port 80/443 လွတ်စေရန်)"
  /etc/init.d/nginx stop >/dev/null 2>&1 || systemctl stop nginx >/dev/null 2>&1 || true
  pkill -f php-fpm >/dev/null 2>&1 || true
  chkconfig --del nginx >/dev/null 2>&1 || update-rc.d nginx remove >/dev/null 2>&1 || true
fi

# ---------- 1. System packages ----------
log "1/11 — System packages (PostgreSQL, Nginx, Chromium libs for PDF)"
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
# Headless Chromium (PDF export) system deps — libavahi-common.so.3 ကဲ့သို့ လိုအပ်သော
# shared libraries အကုန် (Ubuntu 20.04–24.04 · t64 variant အပါအဝင် · idempotent) —
# setup ရော update ရော တစ်နေရာတည်းမှ စီမံရန် helper script သုံးသည်
# git — ကုဒ် clone/pull (bundle မှ clone လုပ်ရန်လည်း လိုသည်) · rsync — backup/restore
if ! apt-get install -y --no-install-recommends postgresql postgresql-contrib nginx curl ca-certificates gnupg build-essential openssl rsync git; then
  echo "⚠️  core packages install မအောင် — ဆက်လုပ်သည်"
fi
bash "$(dirname "$0")/install-chrome-deps.sh" || echo "⚠️  Chromium deps install မအောင် — PDF export ကျရှုံးနိုင်သည်"
# CloudPanel (z.com Private Hosting တွင် တပ်ထားသော panel — https://<IP>:8443) သည်
# system nginx ကိုပဲ သုံးသည် — ကျွန်တော်တို့ vhost နဲ့ အတူနေနိုင်လို့ ဘာမှ ရပ်စရာ မလို။

# ---------- 2. Node.js 20 ----------
log "2/11 — Node.js (20 LTS)"
if ! command -v node >/dev/null 2>&1 || [[ "$(node -v | tr -d 'v' | cut -d. -f1)" -lt 18 ]]; then
  curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
  apt-get install -y nodejs
fi
echo "Node: $(node -v) · npm: $(npm -v)"

# ---------- 3. PostgreSQL role + database ----------
log "3/11 — PostgreSQL start + role + database"
systemctl enable --now postgresql || service postgresql start
sudo -u postgres psql -tAc "SELECT 1 FROM pg_roles WHERE rolname='${DB_USER}'" | grep -q 1 || \
  sudo -u postgres psql -c "CREATE ROLE ${DB_USER} LOGIN PASSWORD '${DB_PASS}'"
# --db-pass ဖြင့် ကိုယ်တိုင် ပေးခဲ့လျှင် ရှိပြီးသား role ၏ password ကိုပါ ကိုက်ညီအောင် ပြောင်းသည်
# (မဟုတ်လျှင် .env ထဲက password နှင့် DB ၏ password မကိုက်၍ "password authentication failed")
if [[ $DB_PASS_GENERATED -eq 0 ]]; then
  sudo -u postgres psql -c "ALTER ROLE ${DB_USER} WITH LOGIN PASSWORD '${DB_PASS}'" >/dev/null
fi
sudo -u postgres psql -tAc "SELECT 1 FROM pg_database WHERE datname='${DB_NAME}'" | grep -q 1 || \
  sudo -u postgres createdb -O "${DB_USER}" "${DB_NAME}"
echo "✅ DB role '$DB_USER' + database '$DB_NAME' ready"

# ---------- 4. App code ----------
log "4/11 — Get app code → ${APP_DIR}"
if [[ ! -d "$APP_DIR/.git" ]]; then
  mkdir -p "$(dirname "$APP_DIR")"
  if [[ -n "$BUNDLE_FILE" ]]; then
    # provision-zcom.py က local ကုဒ်ကို bundle အနေဖြင့် တင်ပေးသည် — GitHub လက်ခံချက် မလို၊
    # လက်ဖြင့် ရိုက်ထည့်ရမည့် အရာ လုံးဝ မရှိ (private repo အတွက် အဓိက လမ်း)
    [[ -f "$BUNDLE_FILE" ]] || { echo "❌ bundle မတွေ့ပါ: $BUNDLE_FILE"; exit 1; }
    git clone "$BUNDLE_FILE" "$APP_DIR"
  elif [[ -n "${GITHUB_TOKEN:-}" ]]; then
    # private repo — GITHUB_TOKEN ထည့်ထားလျှင် ဒီအတိုင်း clone (token ကို run ချိန်တွင် export လုပ်ပါ)
    git clone "https://x-access-token:${GITHUB_TOKEN}@github.com/heinzawkounibiz-bit/realestatenewapp.git" "$APP_DIR"
  elif [[ -t 0 ]]; then
    # private repo — username/token ကို prompt တွင် ရိုက်ထည့်ပါ (password နေရာတွင် GitHub Personal Access Token)
    git clone https://github.com/heinzawkounibiz-bit/realestatenewapp.git "$APP_DIR"
  else
    echo "❌ ကုဒ် bundle မပါ · GITHUB_TOKEN မရှိ · interactive prompt မရနိုင်"
    echo "   → deploy/provision-zcom.bat (bundle ဖြင့် တင်သည်) ကို သုံးပါ"
    exit 1
  fi
else
  git -C "$APP_DIR" pull --ff-only || echo "ℹ️  pull failed — continuing with existing code"
fi

# ---------- 5. server/.env ----------
log "5/11 — server/.env (existing custom values မပျက်)"
cd "$APP_DIR/server"
[[ -f .env ]] || cp .env.example .env

upsert_env() { # key value — sed | delimiter ဖြင့် (&/| ပါသော value မဖြစ်စေရန် သတိပြု)
  local key="$1" val="$2"
  if grep -q "^${key}=" .env; then
    sed -i "s|^${key}=.*|${key}=${val}|" .env
  else
    echo "${key}=${val}" >> .env
  fi
}
# ⚠️ DATABASE_URL — ရှိပြီးသား .env ကို မလွှမ်းမိုးရ။ random password ဖြင့် အစားထိုးလိုက်လျှင်
# DB ၏ role password နှင့် မကိုက်တော့ဘဲ app က "password authentication failed" ဖြင့် မတက်တော့သည့်
# bug ဖြစ်သည် (setup.sh ကို repair/re-run လုပ်တိုင်း)။ --db-pass ကို ကိုယ်တိုင် ပေးမှသာ ပြောင်းသည်။
if [[ $DB_PASS_GENERATED -eq 1 && -f .env ]] && grep -q '^DATABASE_URL=' .env; then
  _existing_url="$(grep -m1 '^DATABASE_URL=' .env || true)"
  if [[ "$_existing_url" =~ ^DATABASE_URL=postgres://[^:]+:([^@]*)@ ]]; then
    DB_PASS_ENC="${BASH_REMATCH[1]}"
  fi
  log "   · DATABASE_URL ရှိပြီးသား — မထိ (ဟောင်း password ဖြင့်သာ ချိတ်သည်)"
else
  upsert_env DATABASE_URL "postgres://${DB_USER}:${DB_PASS_ENC}@localhost:5432/${DB_NAME}"
fi
upsert_env PORT "3001"
# 🔐 JWT_SECRET — server သည် အားနည်း/မရှိလျှင် လုံးဝ မ စတင်ပါ (requireStrongSecret · fail-fast)။
# fresh install တွင် လက်ဖြင့် ရိုက်ထည့်ရန် မလိုအပ်စေရ — မရှိ/placeholder ဖြစ်နေလျှင် အလိုအလျောက် ဖန်တီးသည်။
_jwt_secret="$(grep -m1 '^JWT_SECRET=' .env | cut -d= -f2- || true)"
if [[ ${#_jwt_secret} -lt 32 || "$_jwt_secret" == change-me* ]]; then
  upsert_env JWT_SECRET "$(openssl rand -hex 48)"
  log "   · JWT_SECRET အသစ် ဖန်တီးပြီး (.env) — မရှိမဖြစ် (မရှိလျှင် server မ တက်) · login အားလုံး ပြန် login ရမည်"
fi
# 🔐 H-2 — SETTINGS_ENCRYPTION_KEY (settings secrets · AES-256-GCM at rest)
# ⚠️ `upsert_env` ကဲ့သို့ **မလွှမ်းမိုးရ** — key ကို ပြောင်းလိုက်လျှင် ဟော် ciphertext များကို
#    ဖတ်၍ မရတော့သဖြင့် ရှိပြီးသား key ကို လုံးဝ မထိဘဲ ပထမဆုံးအကြိမ်သာ ဖန်တီးသည်
#    (rotate/setup ပြန်လုပ်လျှင် — docs/H2-Secrets-Encryption-Key-Runbook.md)
if grep -q '^SETTINGS_ENCRYPTION_KEY=' .env; then
  log "   · SETTINGS_ENCRYPTION_KEY ရှိပြီးသား — မထိ (ဖတ်၍မရသော secret ဖြစ်မည် စိုးသဖြင့်)"
else
  echo "SETTINGS_ENCRYPTION_KEY=$(openssl rand -hex 32)" >> .env
  log "   · SETTINGS_ENCRYPTION_KEY အသစ် ဖန်တီးပြီး (.env) — ⚠️ backup ထားပါ၊ ဤ key ပျောက်လျှင် secret များ ဖတ်၍မရတော့ပါ"
fi
upsert_env TRUST_PROXY "true"
upsert_env MAX_UPLOAD_MB "200"
# 📄 စာရွက်စာတမ်း (PDF) cap — 100MB အထက် Admin တင်နိုင်ရန် 200 ထားသည် ·
# ယခင် setup များက `MAX_DOC_MB=50` ကျန်ခဲ့လျှင် ">50MB PDF" error ဆက်တက်နေမည် — ဤ upsert က ပြင်ပေးသည်
upsert_env MAX_DOC_MB "200"
if [[ -n "$DOMAIN" ]]; then
  upsert_env SITE_URL "https://${DOMAIN}"
  upsert_env SITE_URLS "https://www.${DOMAIN}"
fi

# ---------- 6. Server dependencies + Chromium (PDF) ----------
log "6/11 — Server npm install + headless Chromium (PDF export အတွက်)"
# 🧩 repo-root node_modules — shared/schemas.js က 'zod' ကို root မှ ရှာသည် (client build +
#    server ESM resolution). ဤ npm install မပါလျှင် fresh install တွင် client build ကျသည်
cd "$APP_DIR"
npm install --no-audit --no-fund
cd "$APP_DIR/server"
npm install --no-audit --no-fund
npx puppeteer browsers install chrome

# ---------- 7. Database setup ----------
log "7/11 — DB schema + admin user (idempotent)"
cd "$APP_DIR/server"
npm run setup

# ---------- 8. Client build ----------
log "8/11 — Client (React) build"
cd "$APP_DIR/client"
npm install --no-audit --no-fund
npm run build

# ---------- 9. Uploads dir ----------
log "9/11 — server/uploads directory"
mkdir -p "$APP_DIR/server/uploads"
echo "✅ Uploads dir ready (media files များကို ဒီနေရာမှာ သိမ်းမည်)"

# ---------- 10. PM2 ----------
log "10/11 — PM2 process manager (restart/reboot ဖြစ်တိုင်း အလိုအလျောက် ပြန်ဖွင့်)"
if ! command -v pm2 >/dev/null 2>&1; then
  npm install -g pm2
fi
cd "$APP_DIR/server"
# pm2 start ကို ပြန်ပြန် run လျှင် "script already launched" ဖြင့် ကျပြီး set -e က ရပ်သည် →
# ရှိ/မရှိ စစ်ပြီး restart/start ကို ခွဲသည် (idempotent)
# 📦 ecosystem.config.cjs — max_memory_restart (memory leak/spike ကာကွယ်) + restart policy
if [[ -f ecosystem.config.cjs ]]; then
  pm2 startOrReload ecosystem.config.cjs --update-env
elif pm2 describe re-app >/dev/null 2>&1; then
  pm2 restart re-app --update-env
else
  pm2 start src/index.js --name re-app
fi
# 🔁 Log rotation — pm2 log ကို မကန့်သတ်ဘဲ ထားလျှင် disk တဖြည်းဖြည်း ပြည့်သည်
pm2 install pm2-logrotate >/dev/null 2>&1 || echo "⚠️  pm2-logrotate မတင်နိုင် — နောက်မှ ကိုယ်တိုင်: pm2 install pm2-logrotate"
pm2 set pm2-logrotate:max_size 20M >/dev/null 2>&1 || true
pm2 set pm2-logrotate:retain 14 >/dev/null 2>&1 || true
pm2 set pm2-logrotate:compress true >/dev/null 2>&1 || true
pm2 save
pm2 startup systemd -u root --hp /root >/dev/null 2>&1 || true
systemctl enable pm2-root >/dev/null 2>&1 || true

# app တကယ် တက်မတက် စစ် (port 3001 · /api/health) — မတက်လျှင် log ပြပြီး နောက်ဆုံးတွင် exit 1
APP_HEALTHY=0
for _i in $(seq 1 30); do
  if curl -fsS --max-time 3 http://127.0.0.1:3001/api/health >/dev/null 2>&1; then APP_HEALTHY=1; break; fi
  sleep 2
done
if [[ "$APP_HEALTHY" -eq 1 ]]; then
  echo "✅ app online — http://127.0.0.1:3001/api/health OK"
else
  echo "❌ app မ တက်ပါ — အမှား အသေးစိတ်:"
  pm2 logs re-app --lines 40 --nostream 2>/dev/null || true
fi

# ---------- 11. Nginx + SSL ----------
log "11/11 — Nginx reverse proxy (port 80/443 → 3001)"
if [[ -n "$DOMAIN" ]]; then
  # CloudPanel သည် ၎င်း၏ ကိုယ်ပိုင် clp-nginx service ကို သုံးသည် (config /etc/nginx အတူတူ —
  # sites-enabled ကို ဖတ်သည်) · ရိုးရိုး server ဆိုလျှင် nginx service
  NGINX_SVC="nginx"
  if systemctl list-unit-files 2>/dev/null | grep -q '^clp-nginx'; then NGINX_SVC="clp-nginx"; fi

  cat > /etc/nginx/sites-enabled/realestate <<EOF
# 🚀 upstream — instance ၁ ခု (3001) · instance ၂ ခု လုပ်လျှင် 3002 လိုင်းကို ဖွင့်
#  (deploy/re-app@.service + `systemctl enable --now re-app@3002`)
upstream re_app {
  server 127.0.0.1:3001 max_fails=3 fail_timeout=15s;
  # server 127.0.0.1:3002 max_fails=3 fail_timeout=15s;
  keepalive 32;
}

server {
  listen 80;
  listen [::]:80;   # IPv6 — curl/browser က ::1 သုံးလျှင် listen မရှိလျှင် catch-all 444 ဖမ်းခံရမည်
  server_name ${DOMAIN} www.${DOMAIN};

  client_max_body_size 200M;
  gzip on;
  gzip_vary on;
  gzip_min_length 1024;
  gzip_types text/plain text/css application/json application/javascript image/svg+xml;

  # ============================================================
  # 🚀 Static assets — nginx က တိုက်ရိုက် ကျွေး (Node event loop ကို မ ဖြတ်)
  #    · /assets/index-<hash>.js|css → ၁ နှစ် immutable (content-addressed)
  #    · /plots/* — ⚠️ **မ ကျွေးရ** — index.json/geojson ကို server က DB မှ dynamic ပြန်
  #       (plotsServeRoutes) သဖြင့် proxy အတိုင်း ထားရသည်
  #    ⚠️ ဖိုင်မရှိလျှင် **404** ဖြစ်ရမည် (=SPA fallback မ လုပ်ရ) — မဟုတ်လျှင် index.html
  #       (text/html) ကို .js အဖြစ် ကျွေးမိပြီး “Expected a JavaScript module script … MIME
  #       type of text/html” error → tab ဝင်တိုင်း error card ခဏ ပေါ်သည် (2026-11-17 fix)
  #    ⚠️ HTML (/) ကို Node ကသာ ကျွေးသည် — index.html ထဲ company_name · preload များကို
  #       DB မှ dynamic ဖြည့်သဖြင့် proxy အတိုင်း ထားရသည်
  # ============================================================
  root ${APP_DIR}/client/dist;

  location ^~ /assets/ {
    # expires မ သုံးရ — add_header နှင့် တွဲပါက Cache-Control နှစ်ကြောင်း ထွက်သည်
    try_files \$uri =404;
    add_header Cache-Control "public, max-age=31536000, immutable";
    access_log off;
  }


  # deploy အသစ် ချက်ချင်း သက်ရောက်ရန် — cache မ လုပ်ရ
  location = /sw.js { try_files \$uri =404; add_header Cache-Control "no-cache"; }
  location = /manifest.webmanifest { try_files \$uri =404; add_header Cache-Control "no-cache"; }
  location = /favicon.ico { try_files \$uri =404; expires 7d; access_log off; }

  location / {
    proxy_pass http://re_app;
    proxy_http_version 1.1;
    proxy_set_header Connection "";
    proxy_next_upstream error timeout http_502 http_504;
    proxy_next_upstream_tries 2;
    # ⏱️ Cloud backup အပိုင်း ခွဲပို့ခြင်း ကြာနိုင် — nginx default 60s တွင် 504 မ ပေးစေရ
    proxy_read_timeout 3600s;
    proxy_send_timeout 3600s;
    proxy_set_header Host \$host;
    proxy_set_header X-Real-IP \$remote_addr;
    proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto \$scheme;
  }
}
EOF
  echo "✅ Nginx vhost ရေးပြီး → /etc/nginx/sites-enabled/realestate (${DOMAIN})"
  # test + reload — မအောင်လဲ app က PM2 (port 3001) တွင် အလုပ်လုပ်နေဦးမည် (သတိပေးချက်သာ)
  if (command -v nginx >/dev/null 2>&1 && nginx -t >/dev/null 2>&1) || (command -v clp-nginx >/dev/null 2>&1 && clp-nginx -t >/dev/null 2>&1); then
    echo "✅ nginx config valid — reloading ${NGINX_SVC}"
    systemctl reload "$NGINX_SVC" 2>/dev/null || systemctl restart "$NGINX_SVC" 2>/dev/null || nginx -s reload >/dev/null 2>&1 || true
  else
    echo "⚠️  nginx test မအောင်ပါ — vhost ကို /etc/nginx/sites-enabled/realestate တွင် ရေးထားပြီးပြီ။"
    echo "   server ပေါ်တွင် ကိုယ်တိုင် reload: sudo systemctl reload ${NGINX_SVC}"
  fi
else
  echo "ℹ️  --domain မထည့်ထားလို့ Nginx site ကို မတပ်ပါ — deploy/nginx-realestate.conf ကို ကိုယ်တိုင်တပ်ပါ (guide ကြည့်ပါ)"
fi

if [[ $WITH_SSL -eq 1 && -n "$DOMAIN" ]]; then
  apt-get install -y certbot python3-certbot-nginx
  if certbot --nginx -d "$DOMAIN" -d "www.${DOMAIN}" --non-interactive --agree-tos -m "admin@${DOMAIN}" --redirect; then
    echo "✅ Let's Encrypt SSL installed"
    # CloudPanel server များတွင် certbot က default.conf ထဲ ကျွန်တော်တို့ domain အတွက်
    # 'return 444' + ssl_reject_handshake block ထည့်တတ်သည် (site ပိတ်ပစ်သည်) —
    # letsencrypt cert ပါသော block ကိုသာ ဖယ်၍ catch-all ကိုသာ ထားသည်
    if command -v python3 >/dev/null 2>&1 && [[ -f /etc/nginx/sites-enabled/default.conf ]]; then
      python3 - "${DOMAIN}" <<'PY'
import re, sys
domain = sys.argv[1]
p = '/etc/nginx/sites-enabled/default.conf'
s = open(p).read()
blocks = re.findall(r'server\s*{[^}]*}', s, re.S)
keep = [b for b in blocks if 'letsencrypt' not in b and 'managed by Certbot' not in b]
if len(keep) != len(blocks):
    open(p, 'w').write('\n'.join(keep) + '\n')
    print('ℹ️  cleaned certbot 444 block from default.conf')
PY
      nginx -t >/dev/null 2>&1 && systemctl reload "$NGINX_SVC" 2>/dev/null || true
    fi
  else
    echo "⚠️  SSL auto-install မအောင်ပါ — DNS မပျံ့သေးခြင်း သို့မဟုတ် CloudPanel nginx နှင့် ဆက်စပ်မှု ဖြစ်နိုင်သည်။"
    echo "   DNS ပျံ့ပြီးမှ ဒီ command ဖြင့် ပြန်တပ်ပါ:"
    echo "   sudo certbot --nginx -d ${DOMAIN} -d www.${DOMAIN} --redirect"
    echo "   (CloudPanel UI → Site → SSL Settings မှလဲ တပ်နိုင်သည်)"
  fi
fi

# ---------- Daily backup (pg_dump + uploads) ----------
mkdir -p /opt/realestate-backups
cat > /etc/cron.d/realestate-backup <<EOF
# UMTK Real Estate — daily DB dump + uploads copy (keep 14 days)
30 2 * * * root pg_dump "postgres://${DB_USER}:${DB_PASS_ENC}@localhost:5432/${DB_NAME}" -F c -f /opt/realestate-backups/db-\$(date +\%F).dump && # ⚠️ `db-*.dump*` — dump များကို gzip ချ်ထားလျှင် `.gz` ပါ ရှင်းရန် (`.dump` ဖြင့် သာ
# စစ်လျှင် `.gz` များ မ ရှင်းဘဲ disk တဖြည်းဖြည်း ပြည့်သည် — 2026-11-25 တွင် တွေ့)
find /opt/realestate-backups -name 'db-*.dump*' -mtime +14 -delete && rsync -a --delete "${APP_DIR}/server/uploads/" /opt/realestate-backups/uploads/
EOF
echo "✅ Daily backup cron installed → /opt/realestate-backups"

# ---------- Done ----------
log "🎉 Setup complete!"
echo "──────────────────────────────────────────────────"
echo "App dir:    ${APP_DIR}"
echo "Website:    http://localhost:3001"
[[ -n "$DOMAIN" ]] && echo "Public:     http://${DOMAIN}  (SSL: $([[ $WITH_SSL -eq 1 ]] && echo yes || echo no))"
echo "Admin login:  /app  →  admin / admin123   (ပထမဆုံး login ပြီး password ချက်ချင်းပြောင်းပါ)"
echo "Logs:         pm2 logs re-app"
echo "Restart:      pm2 restart re-app"
echo "DB backup:    /opt/realestate-backups (နေ့စဉ် 02:30)"
echo "──────────────────────────────────────────────────"

# app မ တက်လျှင် (JWT_SECRET · DATABASE_URL · port ပြဿနာ) ဤ run ကို ကျမှန်း ပြရမည်
if [[ "$APP_HEALTHY" -ne 1 ]]; then
  exit 1
fi
