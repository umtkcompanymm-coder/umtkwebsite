#!/usr/bin/env bash
# ============================================================
# UMTK Real Estate — z.com Cloud VPS တစ်ခါနှိပ်ရုံ install script
#
# Target: Ubuntu 24.04 LTS only · PostgreSQL 16 · Node.js 24 (z.com Cloud VPS)
#         root / sudo ဖြင့် run ပါ
#
# Usage:
#   sudo bash setup.sh                                   # အနည်းဆုံး
#   sudo bash setup.sh --domain yourdomain.com           # domain ပါထည့် (SITE_URL + nginx)
#   sudo bash setup.sh --domain yourdomain.com --with-ssl  # SSL (Let's Encrypt) ပါထည့်
#
# Options:
#   --domain DOMAIN   Site domain (e.g. realestate.myanmar.com)
#   --with-ssl        Let's Encrypt SSL တပ်ရန် (--domain လိုအပ် · DNS က VPS IP ကို ညွှန်ပြီးမှ)
#   --db-user USER    PostgreSQL role name (default: reapp)
#   --db-name NAME    Database name (default: realestate_db)
#   --app-dir DIR     App directory (default: /opt/realestate)
#   --bundle FILE     ကုဒ် bundle (server ပေါ် ရောက်ပြီးသား ဖိုင်) — GitHub မှ ဆွဲရန် မလိုဘဲ
#                     ထို bundle မှ clone သည် (provision-zcom.bat က ဤလမ်းဖြင့် တင်သည်)
#
# လိုအပ်သည်မှာ — SSH root password တစ်ခုတည်း။ DB password ကို random ဖန်တီးပြီး
# server/.env နှင့် /etc/umtk-realestate/backup.pgpass (root:root 0600) တွင် သိမ်းသည် —
# command line/log/output တွင် မ ပြပါ။ JWT_SECRET · SETTINGS_ENCRYPTION_KEY ကိုလည်း
# ဤ script ကိုယ်တိုင် ဖန်တီးပေးသည် (မရှိမဖြစ် — JWT_SECRET မရှိလျှင် server မ စတင်ပါ)။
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
DB_PASS=""             # random ဖန်တီးသည် (hard-code မ ရှိ · output တွင် မ ပြရ)

while [[ $# -gt 0 ]]; do
  case "$1" in
    --domain)   DOMAIN="$2"; shift 2 ;;
    --with-ssl) WITH_SSL=1; shift ;;
    --db-user)  DB_USER="$2"; shift 2 ;;
    --db-name)  DB_NAME="$2"; shift 2 ;;
    --app-dir)  APP_DIR="$2"; shift 2 ;;
    --bundle)   BUNDLE_FILE="$2"; shift 2 ;;
    *) echo "Unknown option: $1 (command-line password option ကို မ လက်ခံပါ)"; exit 1 ;;
  esac
done

# 🔑 DB password — random (A-Z a-z 0-9 · 24 လုံး) ဖန်တီးသည်။
# `/dev/urandom | head -c` မသုံးရ — pipefail ရှိသဖြင့် tr က SIGPIPE (141) ဖြင့် သေပြီး
# set -e က script တစ်ခုလုံးကို ရပ်သည် (fresh install မဖြစ်တော့သည့် bug)။
DB_PASS_GENERATED=0
if [[ -z "$DB_PASS" ]]; then
  DB_PASS="$(head -c 4096 /dev/urandom | LC_ALL=C tr -dc 'A-Za-z0-9' | cut -c1-24)"
  DB_PASS_GENERATED=1
fi
if [[ ${#DB_PASS} -lt 12 ]]; then
  echo "❌ DB password သည် အနည်းဆုံး 12 လုံး ရှိရမည"
  exit 1
fi

# ---------- Preflight ----------
if [[ $EUID -ne 0 ]]; then
  echo "❌ Please run with sudo:  sudo bash setup.sh"
  exit 1
fi
if [[ ! -r /etc/os-release ]]; then
  echo "❌ Ubuntu 24.04 is required (cannot read /etc/os-release)" >&2
  exit 1
fi
# shellcheck disable=SC1091
. /etc/os-release
if [[ "${ID:-}" != "ubuntu" || "${VERSION_ID:-}" != "24.04" ]]; then
  echo "❌ Ubuntu 24.04 LTS is required; found: ${PRETTY_NAME:-unknown}" >&2
  exit 1
fi
if [[ ! "$DB_USER" =~ ^[A-Za-z_][A-Za-z0-9_]*$ || ! "$DB_NAME" =~ ^[A-Za-z_][A-Za-z0-9_]*$ ]]; then
  echo "❌ DB_USER / DB_NAME must contain only letters, digits, and underscores" >&2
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
urldecode() {
  local s="$1"
  s="${s//+/ }"
  printf '%b' "${s//%/\\x}"
}
# ရှိပြီးသား server/.env ရှိလျှင် DATABASE_URL ထဲက password ကို ပြန်သုံးသည်
# (re-run/repair တွင် DB password ကို တိတ်တဆိတ် မ ပြောင်းရ)။
DB_PASS_FROM_ENV=0
DB_PASS_ENC=""
if [[ -f "$APP_DIR/server/.env" ]] && grep -qE '^[[:space:]]*DATABASE_URL=' "$APP_DIR/server/.env"; then
  _existing_url="$(grep -m1 -E '^[[:space:]]*DATABASE_URL=' "$APP_DIR/server/.env" || true)"
  if [[ "$_existing_url" =~ ^[[:space:]]*DATABASE_URL=postgres(ql)?://[^:]+:([^@]*)@ ]]; then
    DB_PASS_ENC="${BASH_REMATCH[1]}"
    DB_PASS="$(urldecode "$DB_PASS_ENC")"
    DB_PASS_FROM_ENV=1
    DB_PASS_GENERATED=0
  fi
fi
if [[ -z "$DB_PASS_ENC" ]]; then
  DB_PASS_ENC="$(urlencode "$DB_PASS")"
fi
echo "ℹ️  PostgreSQL credentials ကို server/.env နှင့် protected backup credential file တွင် သိမ်းမည် — တန်ဖိုးကို output တွင် မ ပြပါ"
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
log "1/11 — System packages (PostgreSQL 16, Nginx, Chromium libs for PDF)"
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
# Headless Chromium (PDF export) system deps — libavahi-common.so.3 ကဲ့သို့ လိုအပ်သော
# shared libraries အကုန် (Ubuntu 24.04 · t64 variant အပါအဝင် · idempotent) —
# setup ရော update ရော တစ်နေရာတည်းမှ စီမံရန် helper script သုံးသည်
# git — ကုဒ် clone/pull (bundle မှ clone လုပ်ရန်လည်း လိုသည်) · rsync — backup/restore
# PostgreSQL ကို 16 အတိအကျ install လုပ်သည် — distro-default / 17 ကို တိတ်တဆိတ် မ သုံးရ။
if ! apt-get install -y --no-install-recommends postgresql-16 postgresql-client-16 postgresql-contrib-16 nginx curl ca-certificates gnupg build-essential openssl rsync git; then
  echo "❌ PostgreSQL 16 and required packages must install on Ubuntu 24.04 — setup stopped" >&2
  exit 1
fi
# Redis — single-instance တွင် မလိုအပ်သော်လည်း multi-instance အတွက် install လုပ်ထားသည်။
# မ install နိုင်လျှင် single-instance setup ကို မ ရပ်ဘဲ သတိပေးသည်; instance ၂ script က Redis ကို မ ရှိလျှင် ရပ်မည်။
if ! apt-get install -y --no-install-recommends redis-server; then
  echo "⚠️  redis-server install မအောင် — single-instance ဆက်လုပ်သည်; multi-instance အတွက် Redis လိုသည်" >&2
else
  systemctl enable --now redis-server >/dev/null 2>&1 || true
fi
bash "$(dirname "$0")/install-chrome-deps.sh" || echo "⚠️  Chromium deps install မအောင် — PDF export ကျရှုံးနိုင်သည်"
# CloudPanel (z.com Private Hosting တွင် တပ်ထားသော panel — https://<IP>:8443) သည်
# system nginx ကိုပဲ သုံးသည် — ကျွန်တော်တို့ vhost နဲ့ အတူနေနိုင်လို့ ဘာမှ ရပ်စရာ မလို။

# ---------- 2. Node.js 24 ----------
log "2/11 — Node.js (24 LTS)"
NODE_MAJOR="$(node -v 2>/dev/null | tr -d 'v' | cut -d. -f1 || true)"
if ! command -v node >/dev/null 2>&1 || [[ -z "$NODE_MAJOR" || "$NODE_MAJOR" -lt 24 ]]; then
  curl -fsSL https://deb.nodesource.com/setup_24.x | bash -
  apt-get install -y nodejs
fi
NODE_MAJOR="$(node -v 2>/dev/null | tr -d 'v' | cut -d. -f1 || true)"
if [[ -z "$NODE_MAJOR" || "$NODE_MAJOR" -lt 24 ]]; then
  echo "❌ Node.js 24 or newer is required; found: $(node -v 2>/dev/null || echo none)"
  exit 1
fi
echo "Node: $(node -v) · npm: $(npm -v)"

# ---------- 3. PostgreSQL 16 role + database ----------
log "3/11 — PostgreSQL 16 start + role + database"
systemctl enable --now postgresql || service postgresql start
PG_MAJOR="$(psql --version 2>/dev/null | awk '{print $3}' | cut -d. -f1 || true)"
if [[ "$PG_MAJOR" != "16" ]]; then
  echo "❌ PostgreSQL 16 is required before setup continues; found: $(psql --version 2>/dev/null || echo none)" >&2
  exit 1
fi
# Password ကို command line (ps -o) မ ပေါ်စေရ — SQL ကို stdin မှ ပို့သည်။
SQL_PASS="${DB_PASS//\'/\'\'}"
ROLE_EXISTS="$(sudo -u postgres psql -tAc "SELECT 1 FROM pg_roles WHERE rolname='${DB_USER}'" 2>/dev/null | tr -d '[:space:]' || true)"
if [[ "$ROLE_EXISTS" != "1" ]]; then
  sudo -u postgres psql -v ON_ERROR_STOP=1 >/dev/null <<SQL
CREATE ROLE ${DB_USER} LOGIN PASSWORD '${SQL_PASS}';
SQL
elif [[ "$DB_PASS_FROM_ENV" -ne 1 ]]; then
  # ရှိပြီးသား role နှင့် .env မ ရှိသော repair run — generated password နှင့် ကိုက်ညီအောင် ပြောင်းသည်။
  sudo -u postgres psql -v ON_ERROR_STOP=1 >/dev/null <<SQL
ALTER ROLE ${DB_USER} WITH LOGIN PASSWORD '${SQL_PASS}';
SQL
fi
DB_EXISTS="$(sudo -u postgres psql -tAc "SELECT 1 FROM pg_database WHERE datname='${DB_NAME}'" 2>/dev/null | tr -d '[:space:]' || true)"
if [[ "$DB_EXISTS" != "1" ]]; then
  sudo -u postgres createdb -O "${DB_USER}" "${DB_NAME}"
fi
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
ENV_EXISTED=0
if [[ -f .env ]]; then ENV_EXISTED=1; else cp .env.example .env; fi

upsert_env() { # key value — sed | delimiter ဖြင့် (&/| ပါသော value မဖြစ်စေရန် သတိပြု)
  local key="$1" val="$2"
  if grep -q "^${key}=" .env; then
    sed -i "s|^${key}=.*|${key}=${val}|" .env
  else
    echo "${key}=${val}" >> .env
  fi
}
# ⚠️ DATABASE_URL — ရှိပြီးသား real .env ကို မ လွှမ်းမိုးရ။ fresh install (.env.example မှ ကူးထားသော
# placeholder ပါ) တွင်သာ generated URL ကို ရေးသည်။ repair run တွင် existing password ကို ပြန်သုံးသည်။
if [[ "$ENV_EXISTED" -eq 1 ]] && grep -qE '^[[:space:]]*DATABASE_URL=' .env; then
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

# ---------- 9. App user + writable dirs ----------
log "9/11 — re-app system user + uploads/backups/tmp directories"
APP_USER="re-app"
APP_GROUP="re-app"
if ! getent group "$APP_GROUP" >/dev/null 2>&1; then groupadd --system "$APP_GROUP"; fi
if ! id -u "$APP_USER" >/dev/null 2>&1; then
  useradd --system --gid "$APP_GROUP" --home-dir "$APP_DIR" --no-create-home --shell /usr/sbin/nologin "$APP_USER"
fi
mkdir -p "$APP_DIR/server/uploads" "$APP_DIR/server/backups" "$APP_DIR/server/tmp"
chown -R "$APP_USER:$APP_GROUP" "$APP_DIR/server/uploads" "$APP_DIR/server/backups" "$APP_DIR/server/tmp"
chown "$APP_USER:$APP_GROUP" "$APP_DIR/server/.env"
chmod 600 "$APP_DIR/server/.env"
echo "✅ App user '${APP_USER}' + writable dirs ready (app ကို root အောက်တွင် မ run ပါ)"

# ---------- 10. systemd (single supported process manager) ----------
log "10/11 — systemd instance unit re-app@3001 (user: re-app; instance 3002 disabled)"
cd "$APP_DIR/server"
UNIT_SRC="$APP_DIR/deploy/re-app@.service"
if [[ ! -f "$UNIT_SRC" ]]; then
  echo "❌ systemd unit template မ တွေ့ပါ: $UNIT_SRC" >&2
  exit 1
fi
install -m 644 "$APP_DIR/deploy/re-app@.service" /etc/systemd/system/re-app@.service
systemctl daemon-reload
systemctl enable --now re-app@3001
systemctl restart re-app@3001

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
  journalctl -u re-app@3001 -n 40 --no-pager 2>/dev/null || true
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
#  (deploy/re-app@.service; instance 3002 ကို deploy/enable-instance2.sh က prerequisites စစ်ပြီးမှသာ ဖွင့်သည်)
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
  # test + reload — မအောင်လဲ app က systemd re-app@3001 (port 3001) တွင် အလုပ်လုပ်နေဦးမည် (သတိပေးချက်သာ)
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

# ---------- Daily backup (protected credential file + runner; password မ ပါ) ----------
BACKUP_ROOT="/opt/realestate-backups"
BACKUP_CRED_DIR="/etc/umtk-realestate"
BACKUP_PGPASS_FILE="$BACKUP_CRED_DIR/backup.pgpass"
BACKUP_CONFIG_FILE="$BACKUP_CRED_DIR/backup.conf"
mkdir -p "$BACKUP_ROOT"
install -d -m 700 -o root -g root "$BACKUP_CRED_DIR"
# PostgreSQL password file — root:root 0600, field များကို pgpass rule အတိုင်း escape လုပ်သည်။
pgpass_escape() {
  printf '%s' "$1" | sed -e 's/\\/\\\\/g' -e 's/:/\\:/g'
}
PGPASS_PASS_ESC="$(pgpass_escape "$DB_PASS")"
PASS_TMP="$(mktemp "$BACKUP_CRED_DIR/.backup.pgpass.XXXXXX")"
chmod 600 "$PASS_TMP"
chown root:root "$PASS_TMP"
printf 'localhost:5432:%s:%s:%s\n' "$DB_NAME" "$DB_USER" "$PGPASS_PASS_ESC" > "$PASS_TMP"
mv -f "$PASS_TMP" "$BACKUP_PGPASS_FILE"
chown root:root "$BACKUP_PGPASS_FILE"
chmod 600 "$BACKUP_PGPASS_FILE"
# Runner config — non-secret paths/user/db only; root:root 0600.
CONF_TMP="$(mktemp "$BACKUP_CRED_DIR/.backup.conf.XXXXXX")"
chmod 600 "$CONF_TMP"
chown root:root "$CONF_TMP"
{
  printf 'BACKUP_DIR=%q\n' "$BACKUP_ROOT"
  printf 'DB_HOST=%q\n' "localhost"
  printf 'DB_PORT=%q\n' "5432"
  printf 'DB_USER=%q\n' "$DB_USER"
  printf 'DB_NAME=%q\n' "$DB_NAME"
  printf 'UPLOAD_DIR=%q\n' "$APP_DIR/server/uploads"
  printf 'BACKUP_PGPASS_FILE=%q\n' "$BACKUP_PGPASS_FILE"
  printf 'RETENTION_DAYS=%q\n' "14"
} > "$CONF_TMP"
mv -f "$CONF_TMP" "$BACKUP_CONFIG_FILE"
chown root:root "$BACKUP_CONFIG_FILE"
chmod 600 "$BACKUP_CONFIG_FILE"
# Daily backup runner — root-only; reads backup.conf + backup.pgpass and fails closed if unsafe.
install -m 700 -o root -g root "$APP_DIR/deploy/backup-daily.sh" /usr/local/sbin/umtk-realestate-backup
cat > /etc/cron.d/realestate-backup <<'EOF'
# UMTK Real Estate — daily DB dump + uploads copy (keep 14 days)
# DB password ကို ဤ cron ဖိုင်/command line တွင် မ ရေးရ — root-only credential file မှ ဖတ်သည်။
SHELL=/bin/bash
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
MAILTO=""
30 2 * * * root /usr/local/sbin/umtk-realestate-backup
EOF
chown root:root /etc/cron.d/realestate-backup
chmod 644 /etc/cron.d/realestate-backup
echo "✅ Daily backup runner + protected credential file installed → ${BACKUP_ROOT}"

# ---------- Done ----------
log "🎉 Setup complete!"
echo "──────────────────────────────────────────────────"
echo "App dir:    ${APP_DIR}"
echo "Website:    http://localhost:3001"
[[ -n "$DOMAIN" ]] && echo "Public:     http://${DOMAIN}  (SSL: $([[ $WITH_SSL -eq 1 ]] && echo yes || echo no))"
echo "Admin login:  /app  →  admin / admin123   (ပထမဆုံး login ပြီး password ချက်ချင်းပြောင်းပါ)"
echo "Logs:         journalctl -u re-app@3001 -f"
echo "Restart:      sudo systemctl restart re-app@3001"
echo "DB backup:    /opt/realestate-backups (နေ့စဉ် 02:30)"
echo "──────────────────────────────────────────────────"

# app မ တက်လျှင် (JWT_SECRET · DATABASE_URL · port ပြဿနာ) ဤ run ကို ကျမှန်း ပြရမည်
if [[ "$APP_HEALTHY" -ne 1 ]]; then
  exit 1
fi
