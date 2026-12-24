# ☁️ z.com (Cloud VPS) Deployment Guide — UMTK Real Estate

> **အရေးကြီး:** z.com **Private Hosting (shared)** သည် PHP-based ဖြစ်ပြီး ဤ App ကို run ၍မရပါ။
> **z.com Cloud VPS** (`cloud.z.com` — Cloud Panel ပါသော VM service) သာလျှင် အလုပ်လုပ်နိုင်သည်။
> အောက်ပါအတိုင်း လုပ်လျှင် **`deploy/setup.sh` တစ်ကြောင်း run** ရုံဖြင့် အကုန်အဆင်သင့် ဖြစ်ပါမည်။

---

## 📋 လိုအပ်ချက် အကျဉ်းချုပ်

| အမျိုးအစား | လိုအပ်ချက် | မှတ်ချက် |
|---|---|---|
| **Service** | z.com **Cloud VPS** (Cloud Panel) | Private Hosting shared မရပါ |
| **OS** | **Ubuntu 24.04 LTS** သာ | setup/update/rollback က Ubuntu 24.04 မ ဟုတ်လျှင် fail-closed ရပ်သည် |
| **Spec** | 2 vCPU · **2GB RAM** (4GB ပိုကောင်း) · **40GB+ SSD** | PDF (Chromium) + PostgreSQL အတွက် |
| **Software** | **Node.js 24** · **PostgreSQL 16** · Nginx · **systemd (`re-app@3001`)** | setup.sh က တပ်ပေးသည် · systemd သာ |
| **Domain** | A record → VPS IP | SSL (Let's Encrypt) အတွက် လိုအပ် |
| **Firewall** | port **22, 80, 443** သာ ဖွင့် | 3001 ကို ပြင်ပ မဖွင့်ပါနှင့် |
| **aaPanel** (z.com Private Hosting တွင် preinstalled) | port **8888** (panel) · ၎င်း၏ nginx/php ကို script က အလိုအလျောက် ရပ်ပေးသည် | panel ကိုယ်တိုင် မပျက် |

---

## 🏗️ Production Architecture — systemd-only (2026-12-24)

- **Process manager:** `systemd` သာ။ Fresh setup က `/etc/systemd/system/re-app@.service` template နှင့် `re-app@3001` (port 3001, user `re-app`) ကို install/enable/start လုပ်သည်။ Base `re-app.service` မ ရှိပါ။ `update.sh` နှင့် `rollback.sh` က `re-app@3001` နှင့် enable ထားသော `re-app@3002` ကိုသာ စီမံသည်။
- **Supported target:** Ubuntu 24.04 LTS · PostgreSQL 16 (`postgresql-16`/`postgresql-client-16`) · Node.js 24။ Setup/update/rollback က version မ ကိုက်လျှင် fail-closed ရပ်သည်။
- **Single instance:** `re-app@3001` တစ်ခုတည်း။ Redis မ လိုပါ။ Setup က `redis-server` ကို optional install လုပ်သည်။
- **Multi-instance (`re-app@3002`):** `bash deploy/enable-instance2.sh` က prerequisites အားလုံး မပြည့်လျှင် fail-closed ရပ်သည် — `REDIS_URL` + reachable Redis `PING`, `MULTI_INSTANCE=1` သို့ `RESTORE_REQUIRE_SHARED_STORAGE=1`, `SINGLE_INSTANCE` ပိတ်, နှင့် absolute writable shared roots လေးခု — `UPLOAD_DIR`, `BACKUP_DIR`, `RESTORE_STAGING_ROOT`, `RESTORE_REPLACED_ROOT`။ `re-app@3002` ကို လက်ဖြင့် enable မ လုပ်ရ။
- **Credentials:** Install က unique random DB password ဖန်တီးသည် (သို့) ရှိပြီးသား `.env` ကို ပြန်သုံးသည်။ Password ကို output/log/command line တွင် မ ပြရ။ Fixed default password ကို ဖယ်ထားသည်။
- **Backup credentials:** `/etc/umtk-realestate/backup.pgpass` (root:root · `0600`) နှင့် non-secret `/etc/umtk-realestate/backup.conf` (root:root · `0600`)။ `/etc/cron.d/realestate-backup` (root:root · `0644`) တွင် password/URL မ ပါဘဲ `/usr/local/sbin/umtk-realestate-backup` ကိုသာ ခေါ်သည်။ Runner က credential file မ ရှိ/ownership မ မှန်/permission ပို/symlink ဖြစ်လျှင် fail-closed ရပ်သည်။
- **Credential rotation:** `bash deploy/rotate-db-password.sh` (default dry-run) ဖြင့် rotate လုပ်ပါ။ Password ကို shell history/command line/cron file/log တွင် မ ထည့်ရ။
- **Restore outcome:** API က `databaseOutcome` (`committed`/`rolled-back`/`unknown`) နှင့် `filesystemOutcome` ကို သီးသန့် ပြသည်။ `databaseOutcome: committed` ဖြစ်လျှင် database restore ကို အလိုအလျောက် ထပ်မ run ရ — media/staging ကို operator က စစ်ပြီး ကိုက်ညီစေရမည်။

### 🖥️ Control Panel (aaPanel / CloudPanel)

z.com Private Hosting တွင် server management panel တစ်ခု preinstalled ပါသည် — plan ပေါ်မူတည်၍ **aaPanel** (port 8888) သို့မဟုတ် **CloudPanel** (port 8443 — `https://<VPS_IP>:8443`) ဖြစ်နိုင်သည် (ဤ server တွင် CloudPanel တွေ့ရသည်)။

- **အရေးမကြီးပါ** — နှစ်မျိုးလုံးသည် system **nginx ကိုပဲ သုံးသည်** (aaPanel မှလွဲ၍ — ၎င်း၏ ကိုယ်ပိုင် compiled nginx ကို port 80/443 တွင် ဖွင့်ထားတတ်သည်)။
- **setup.sh က:** aaPanel တွေ့လျှင် ( `/www/server` ) ၎င်း၏ nginx/php-fpm ကို ရပ်ပေးသည် (port လွတ်ရန် — panel ကိုယ်တိုင် မပျက်) · CloudPanel တွေ့လျှင် ( `/usr/local/cloudpanel` ) ဘာမှ ရပ်စရာမလို — ကျွန်တော်တို့ vhost ကိုပဲ ထပ်တပ်သည်။
- **Ubuntu 24.04** ကိုလဲ ထောက်ပံ့သည် (Chromium libs t64 variant fallback ပါ)။
- **ရွေးချယ်စရာ (GUI နှင့် လုပ်ချင်သူ):** panel → Website/Site → Add Site (သို့) **Reverse Proxy** → target `http://127.0.0.1:3001` + SSL တပ်ပါ — ဒါပေမယ့် **setup.sh က ပိုလွယ်ပြီး ပိုစိတ်ချရသည်** (PostgreSQL 16/Node 24/systemd/backup အကုန်လုပ်ပေးသည်)

---

## 1️⃣ Cloud Panel မှာ ပြင်ရမယ့်အရာ

1. **VM ဖန်တီးပါ** — Cloud Panel → Server 생성 → OS: **Ubuntu 24.04 LTS** · Spec: 2 vCPU / 2GB RAM / 40GB SSD
2. **SSH key / password** ရယူပါ — ပထမဆုံး SSH ဝင်ရန် လိုအပ်သည် (`ssh root@<VPS_IP>`)
3. **Firewall** — port `22` (SSH), `80` (HTTP), `443` (HTTPS) ဖွင့်ပါ — **`3001` မဖွင့်ပါနဲ့** (Nginx ကသာ လှမ်းပို့မည်)
4. **DNS** — သင့်ဒိုမိန်း provider မှာ A record တစ်ခု ထည့်ပါ: `yourdomain.com` + `www` → **VPS IP**
5. **(optional)** Cloud Panel ရဲ့ **Snapshot** feature ဖွင့်ထားပါ — ကာကွယ်ရေးအလွှာ တစ်ခုထပ်

---

## 2️⃣ SSH ဝင်ပြီး တစ်ခါနှိပ်ရုံ install

```bash
ssh root@<VPS_IP>

# အနည်းဆုံး (domain မရှိသေးရင်):
sudo bash -c "$(curl -fsSL https://raw.githubusercontent.com/heinzawkounibiz-bit/realestatenewapp/main/deploy/setup.sh)"

# (အကြံပြု) domain + SSL ပါထည့် — DNS က VPS IP ကို ညွှန်ပြီးမှ လုပ်ပါ:
sudo bash -c "$(curl -fsSL https://raw.githubusercontent.com/heinzawkounibiz-bit/realestatenewapp/main/deploy/setup.sh)" bash --domain yourdomain.com --with-ssl
```

> Repo ကို clone ပြီးသားဆိုရင် ပိုလွယ်သည်:
> ```bash
> cd realestatenewapp
> sudo bash deploy/setup.sh --domain yourdomain.com --with-ssl
> ```

**Script က ဘာတွေ လုပ်ပေးသလဲ (idempotent — ပြန်ပြန် run လဲ ရ):**

1. Ubuntu 24.04/Preflight + PostgreSQL 16 packages (`postgresql-16`, client, contrib) + Nginx + Chromium libs (PDF) တပ်သည် · optional `redis-server`
2. Node.js 24 တပ်ပြီး version ကို စစ်သည်
3. DB role + database (`reapp` / `realestate_db`) — unique random password (သို့) ရှိပြီးသား `.env` password; password ကို output တွင် မ ပြပါ
4. App code ကို `/opt/realestate` သို့ clone သည်
5. `server/.env` ကို ဖန်တီး/ဖြည့်သည် — random JWT_SECRET + DB URL; re-run တွင် existing DB password ကို ပြန်သုံးသည်
6. Server deps + headless Chromium (PDF) တပ်သည်
7. `npm run setup` — schema + admin (`admin` / `admin123`) ဖန်တီးသည်
8. Client (React) build လုပ်သည်
9. `re-app` system user + `/opt/realestate/server/uploads` ownership + `.env` `0600`
10. **systemd** template + `re-app@3001` enable/start — reboot ဖြစ်တိုင်း အလိုအလျောက် ပြန်ဖွင့် · `re-app@3002` disabled
11. **Nginx** reverse proxy + **Let's Encrypt SSL** (optional) တပ်သည်
12. **နေ့စဉ် backup** — `/etc/umtk-realestate/backup.pgpass` (root:root 0600) + `backup.conf` + `/usr/local/sbin/umtk-realestate-backup`; cron `/etc/cron.d/realestate-backup` (02:30 · password မ ပါ) → `/opt/realestate-backups` (14 ရက်)

---

## 3️⃣ ပြီးရင် ဘာတွေ စစ်ရမလဲ

```bash
# App အနေအထား
systemctl status re-app@3001 --no-pager   # active (running) ဖြစ်ရမည်
journalctl -u re-app@3001 -n 30 --no-pager   # error ရှိ/မရှိ
curl -s http://localhost:3001/api/health   # {"ok":true} ရရမည်

# Website
curl -sI https://yourdomain.com | head -5   # 200 + nginx header
```

- **Admin:** `https://yourdomain.com/app` → `admin` / `admin123` — **ပထမဆုံး login ပြီး password ချက်ချင်းပြောင်းပါ**
- **Website:** `https://yourdomain.com/`
- Settings → Email (SMTP) ကို ချိန်ပါ (Gmail App Password နဲ့ရသည်) — login OTP / မေးမြန်းချက် သတိပေးစာများအတွက်

---

## 4️⃣ ကိုယ်တိုင် (manual) လုပ်ချင်သူများအတွက် — command တစ်ကြောင်းချင်း

```bash
# 1) System — Ubuntu 24.04 only + PostgreSQL 16
sudo apt update && sudo apt install -y postgresql-16 postgresql-client-16 postgresql-contrib-16 nginx curl build-essential openssl rsync
# Chromium libs (PDF — မဖြစ်မနေ):
sudo apt install -y libnss3 libatk-bridge2.0-0 libx11-xcb1 libxcb1 libxcomposite1 libxcursor1 libxdamage1 libxfixes3 libxi6 libxrandr2 libxrender1 libasound2 libcups2 libgbm1 libpangocairo-1.0-0 libpango-1.0-0 libcairo2

# 2) Node 24
curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash - && sudo apt install -y nodejs
node -v   # v24.x or newer required

# 3) PostgreSQL role + db — unique password ကို ကိုယ်တိုင် ဖန်တီးပြီး stdin ဖြင့်သာ ထည့်ပါ (command line တွင် password မ ထည့်ရ)
sudo -u postgres psql <<'SQL'
CREATE ROLE reapp LOGIN PASSWORD '<UNIQUE_GENERATED_PASSWORD>';
SQL
sudo -u postgres createdb -O reapp realestate_db

# 4) App
sudo git clone https://github.com/heinzawkounibiz-bit/realestatenewapp.git /opt/realestate
cd /opt/realestate/server
sudo cp .env.example .env
# .env ဖွင့်ပြီး ပြင်ပါ (အောက်ပါ section ကြည့်) — password ကို URL-encode လုပ်ပါ
sudo npm install --no-audit --no-fund
sudo npx puppeteer browsers install chrome
sudo npm run setup

# 5) Client build
cd ../client && sudo npm install --no-audit --no-fund && sudo npm run build

# 6) systemd instance unit (user: re-app; base re-app.service မ ရှိ)
sudo useradd --system --no-create-home --shell /usr/sbin/nologin re-app
sudo install -m 644 /opt/realestate/deploy/re-app@.service /etc/systemd/system/re-app@.service
sudo systemctl daemon-reload
sudo systemctl enable --now re-app@3001
# re-app@3002 ကို လက်ဖြင့် enable မ လုပ်ရ — prerequisites အားလုံးပြည့်မှ deploy/enable-instance2.sh ကို run ပါ

# 7) Nginx
sudo cp /opt/realestate/deploy/nginx-realestate.conf /etc/nginx/sites-available/realestate
sudo sed -i 's/__DOMAIN__/yourdomain.com/g' /etc/nginx/sites-available/realestate
sudo ln -sf /etc/nginx/sites-available/realestate /etc/nginx/sites-enabled/realestate
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t && sudo systemctl reload nginx

# 8) SSL (optional)
sudo apt install -y certbot python3-certbot-nginx
sudo certbot --nginx -d yourdomain.com -d www.yourdomain.com --redirect

# 9) Daily backup — protected root-only credential files; cron တွင် password မ ပါရ
sudo install -d -m 700 -o root -g root /etc/umtk-realestate
# /etc/umtk-realestate/backup.pgpass (root:root 0600) — PostgreSQL pgpass format
# /etc/umtk-realestate/backup.conf  (root:root 0600) — non-secret paths/user/db
sudo install -m 700 -o root -g root /opt/realestate/deploy/backup-daily.sh /usr/local/sbin/umtk-realestate-backup
# setup.sh က ဤဖိုင်များ + /etc/cron.d/realestate-backup (root:root 0644) ကို အလိုအလျောက် တပ်ပေးသည်
```

---

## 🔧 `server/.env` — ဘာတွေ ထည့်ရမလဲ

```env
DATABASE_URL=postgres://reapp:<UNIQUE_GENERATED_PASSWORD_URLENCODED>@localhost:5432/realestate_db   # @ ကို %40 ဖြင့် encode; password ကို repo/log တွင် မ ရေးရ
PORT=3001
JWT_SECRET=<random 32+ chars>          # node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
SITE_URL=https://yourdomain.com
SITE_URLS=https://www.yourdomain.com
TRUST_PROXY=true                       # Nginx နောက်ကွယ် — မထည့်ရင် login rate-limit ပိတ်နိုင်
MAX_UPLOAD_MB=200
MAX_DOC_MB=200                         # ⚠️ 50 မထားပါနှင့် — 100MB+ PDF ကို Admin တင်ခွင့်ရရန်
                                       # (50 ကျန်ခဲ့လျှင် "စာရွက်စာတမ်း ဖိုင် အရွယ်အစား ကန့်သတ်ချက် (50MB) ကျော်လွန်နေပါသည်" error တက်)
# DB_SSL မလို — VPS ပေါ်က local PostgreSQL ဖြစ်လို့
# REDIS_URL — single instance (re-app@3001) တွင် မလို။ re-app@3002 enable ရန် REDIS_URL + reachable Redis PING လိုသည်။
# Multi-instance: MULTI_INSTANCE=1 (သို့ RESTORE_REQUIRE_SHARED_STORAGE=1), SINGLE_INSTANCE ပိတ်,
# နှင့် absolute writable UPLOAD_DIR / BACKUP_DIR / RESTORE_STAGING_ROOT / RESTORE_REPLACED_ROOT လိုသည်။
# AUTO_SETUP=true — (optional) boot တိုင်း schema+admin ပြန်စစ် (Render အတွက်သာ လို)
```

---

## ⚠️ သိထားရမယ့် အချက်များ

| အကြောင်းအရာ | ရှင်းလင်းချက် |
|---|---|
| **Uploads မပျောက်တော့ဘူး** | VPS disk က persistent — Render free tier လို deploy တိုင်း ပျောက်တာ မရှိ။ ဒါပေမယ့် **`server/uploads` ကို backup လုပ်ရန်** (script က နေ့စဉ် rsync လုပ်ပေးပြီးသား) |
| **PDF export** | headless Chromium လိုသည် — script က `npx puppeteer browsers install chrome` ထည့်ပေးပြီးသား · PDF မထွက်ရင် libs စစ်ပါ (section 4, step 1) |
| **Rate limit ပိတ်သွားခြင်း** | `TRUST_PROXY=true` ရှိကြောင်း စစ်ပါ — မရှိရင် user အားလုံး 127.0.0.1 မှလာသလို ရေတွက်ပြီး login ပိတ်နိုင် |
| **CORS error** | `SITE_URL` / `SITE_URLS` ထဲ ကိုယ့် domain အတိအကျ (https://...) ရှိကြောင်း စစ်ပါ |
| **Backup နှစ်ထပ်** | App ကိုယ်တိုင် daily auto-backup (Admin → Backup & Restore, 30 သိမ်း) + script ရဲ့ pg_dump cron — နှစ်မျိုးလုံး ရှိသည် |
| **Memory** | 2GB အောက်ဆိုရင် PDF export ချိန်မှာ swap ထည့်ပါ — `sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile` |

---

## 🧯 Troubleshooting

| ပြဿနာ | ဖြေရှင်းနည်း |
|---|---|
| `systemctl status re-app@3001` → failed | `journalctl -u re-app@3001 -n 80 --no-pager` ကြည့်ပါ · အများဆုံး: `.env` ထဲ `DATABASE_URL` password မှား / JWT_SECRET တို |
| PDF မထွက် / စာမျက်နှာဖြူ | `sudo npx puppeteer browsers install chrome` run ပါ · Chromium libs တပ်ထားကြောင်း စစ်ပါ |
| Login "များလွန်းသည်" | မိနစ် 15 စောင့်ပါ · `TRUST_PROXY=true` ရှိကြောင်း စစ်ပါ |
| Site 502 | `systemctl status re-app@3001` (app ပွင့်နေလား) · `sudo systemctl status nginx` · `curl http://localhost:3001/api/health` |
| Port 3001 မရနိုင် | Firewall မှာ 3001 ဖွင့်ထားလား စစ်ပါ — မဖွင့်သင့်ပါ (Nginx ကသာ လှမ်းပို့ရန်) · `journalctl -u re-app@3001 -n 80 --no-pager` |
| `.bat` ပေါ်ချိန် `'…' is not recognized as an internal or external command` | `deploy/*.bat` ထဲ ASCII မဟုတ်သော စာလုံး (မြန်မာ/emoji) ပါနေသည် — bat ထဲ မြန်မာ မထည့်ဘဲ driver `.py` မှာ ရွှေ့ပါ · `cd server && npm run test:guards` ဖြင့် စစ်ပါ |

---

## 📦 Update (နောက်ပိုင်း deploy)

> Repo က **private** ဖြစ်၍ server မှာ GitHub pull မလုပ်နိုင် — **git bundle** နည်းသာ သုံးသည် (setup.sh က deploy လုပ်တုန်းကလဲ ဒီနည်းပဲ)။
> ဒေတာ (DB + `server/uploads`) ကို မထိပါ — code သာပြောင်းသည်။

**1) ကိုယ့်ကွန်ပျူတာ (Windows) မှာ —** project folder ထဲက PowerShell တွင်:

```powershell
git bundle create app-update.bundle main
scp app-update.bundle root@118.27.151.191:/root/
```

**2) Server (root) တွင်:**

```bash
bash /root/update.sh
```

`deploy/update.sh` က: Ubuntu 24.04/PG16/Node 24 preflight → bundle မှ pull → server deps → DB schema (idempotent) → client build → systemd unit refresh → `systemctl restart re-app@3001` (နှင့် enable ထားသော `re-app@3002`) + health gate အကုန်လုပ်ပေးသည်။ (bundle နေရာ မတူလျှင် `bash /root/update.sh /path/to.bundle`)

> အလွယ်ဆုံးနည်း: ဒီ project ထဲမှာ ကျွန်တော် (Codebuff) နဲ့ပဲ **"app update"** လို့ပြောရုံပဲ — bundle ဆောက် → server သို့ပို့ → rebuild → restart အကုန် လုပ်ပေးပါမယ်။

---

## 🔐 Protected backup credentials & rotation (2026-12-24)

- **Credential file:** `/etc/umtk-realestate/backup.pgpass` — `root:root`, mode `0600`, regular non-symlink file. PostgreSQL `pgpass` format (`host:port:db:user:password`). File မရှိ/ownership မ မှန်/permission ပို/symlink ဖြစ်လျှင် `/usr/local/sbin/umtk-realestate-backup` က fail-closed ရပ်သည်။
- **Non-secret config:** `/etc/umtk-realestate/backup.conf` — `root:root`, mode `0600`; paths (`BACKUP_DIR`, `UPLOAD_DIR`), `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_NAME`, `BACKUP_PGPASS_FILE`, `RETENTION_DAYS` သာ ပါသည် — password မ ပါ။
- **Cron:** `/etc/cron.d/realestate-backup` — `root:root`, mode `0644`; `30 2 * * * root /usr/local/sbin/umtk-realestate-backup` သာ ပါသည်။ Cron command line/environment တွင် `PGPASSWORD` သို့ password ပါ URL မ ထည့်ရ။
- **Rotation:** `bash deploy/rotate-db-password.sh` (dry-run default) က password အသစ် → `ALTER ROLE` → `/etc/umtk-realestate/backup.pgpass` → PgBouncer userlist → `.env` → cron runner → restart/health စစ်သည်။ Password ကို terminal/log/chat တွင် မ ပြရ။
- **Fixed default:** legacy fixed default DB password ကို docs/scripts မှ ဖယ်ထားပြီး install တိုင်း unique password ဖန်တီး/ပြန်သုံးသည်။

## 🔁 Restore outcome semantics

- `databaseOutcome`: `committed` (DB transaction အောင်မြင်) · `rolled-back` (confirmed rollback) · `unknown` (အတိအကျ မ သိ)။
- `filesystemOutcome` ကို သီးသန့် ပြသည် — filesystem failure ကြောင့် database rollback ဟု မ ကောက်ချက်ချရ။
- `databaseOutcome: committed` ဖြစ်လျှင် API guidance က database restore ကို အလိုအလျောက် ထပ်မ run ရန် သတိပေးသည်။ Media/staging/replaced artifacts ကို operator က စစ်ပြီး manually reconcile လုပ်ရမည်။
- Legacy journal status များကို explicit `databaseOutcome` → `databaseCommittedAt` → post-commit statuses → `unknown` အစဉ်အတိုင်း ဖတ်သည်။

## 🛟 Pre-deploy Backup & One-Click Rollback (deploy ကျရှုံး ချက်ချင်း ပြန်တင်)

> **deploy တိုင်း** — code မ ပြောင်းမီ server ပေါ်တွင် **restore point** တစ်ခု အလိုအလျောက် ယူသည်။
> deploy ကျရှုံး / site ပြဿနာ တက်ရင် **ခလုတ်တစ်ချက်** နှင့် ထို အခြေအနေသို့ ပြန်တင်နိုင်သည် (code + database + uploads)။

### အလိုအလျောက် ယူသည့် အရာ (deploy မတိုင်မီ — `update.sh` ၏ 1/6 အဆင့်)

| အရာ | ဖိုင်/နေရာ | မှတ်ချက် |
|---|---|---|
| **Database** | `<snapshot>/db.dump` | `pg_dump -F c` (pg_restore ဖြင့် ပြန်တင်) |
| **uploads** | `<snapshot>/uploads/` | `rsync --link-dest` → **hardlink** (မပြောင်းသော ဖိုင် = နေရာ မ ယူ) |
| **meta + index** | `meta.txt` · `index.tsv` · `events.tsv` | commit, row count, အရွယ်အစား, deploy/rollback မှတ်တမ်း |
| Root | `/opt/realestate-backups/deploy/` | နောက်ဆုံး **5** ခု သိမ်း (`PRE_DEPLOY_KEEP`) — အဟောင်း အလိုအလျောက် ရှင်း |

* ⛔ **Fail-closed** — DB dump မ ရလျှင် **deploy ကို ရပ်သည်** (backup မရှိဘဲ code မ ပြောင်း)။ emergency သာ: `SKIP_PRE_DEPLOY_BACKUP=1 bash /root/update.sh …`
* ⚠️ ဤ restore point များသည် **server disk တစ်ခုတည်းပေါ်** ရှိသည် — ပျက်စီးမှုကြီး (disk ကျ/IDC ပျက်) အတွက် **Admin → Backup & Restore** (Telegram/MEGA cloud) နှင့် နေ့စဉ် 02:30 cron ကို ဆက်သုံးပါ။
* ⚠️ `server/.env` ဤ backup ထဲ **မ ပါ** — `SETTINGS_ENCRYPTION_KEY` ပျောက်လျှင် စာဝှက်ထားသော secret များ ပြန်ဖတ် မရနိုင်သဖြင့် key ကို သီးသန့် လုံခြုံစွာ သိမ်းထားပါ။

### 🎯 ဘယ်ခလုတ် ဘယ်အခါ (ရိုးရှင်း — ၂၀၂၆-၁၀-၀၇ တိုင်ချက်)

| ဘာလုပ်ချင်လဲ | double-click လုပ်သည့် ဖိုင် | ဒေတာ (DB / uploads) |
|---|---|---|
| **ပုံမှန် update** — code အသစ် တင် (DB structure လိုအပ်လျှင် အလိုအလျောက် ပြောင်း) | `deploy/update-zcom.bat` | **လုံးဝ မ ထိ** |
| **အရေးပေါ် ပြန်တင်** — deploy ကျ / site ပြဿနာ တက် | `deploy/rollback-zcom.bat` | mode `[1]` = မ ထိ · `[2]`/`[3]` = ပြန် (ထို့နောက်ပိုင်း ဒေတာ ဆုံးရှုံး) |

* Update ၏ **4/6** အဆင့်က `npm run setup` → migrations (idempotent) ကို run သဖြင့် **DB structure အသစ် အလိုအလျောက် ပြောင်းသည်** — data/admin setting ကို မ ထိ (update.sh ၏ ထိပ်တွင် “ဒေတာ မ ထိပါ — code သာပြောင်းသည်”)။
* `ROLLBACK` ဟု မ ရိုက်မိလျှင် / Enter နှိပ်လျှင် — **ဘာမှ မ ဖြစ်ပါ** (server ဘက် လုံးဝ မ ထိ၊ restore point/ကုဒ်/ဒေတာ ယခင် အတိုင်း)။
  driver က ရိုက်ထားသည့် စာသားကို ပြန်ပြ၍ **exit 0** ဖြင့် ဆုံးသဖြင့် ကျရှုံးမှု မ ဟုတ်ပါ — ထို့ကြောင့်
  `.bat` က `[FAIL] Rollback failed or aborted` ကို ယခု **မ ပြတော့ပါ** (`[STOP] … did not finish` + “if you cancelled, nothing was changed” သာ)။
  (စာလုံး အကြီး/အသေး + ပိုလျှံ ကွက်လပ် သည်းခံသည် — `rollback` လည် ရ)

### Rollback လုပ်နည်း — Windows (ခလုတ်တစ်ချက်)

`deploy/rollback-zcom.bat` ကို **double-click** ပါ — အစဉ်က မေးခွန်း ၃ မျိုး:

1. **ဘယ်စားလုပ်မလဲ (အဆင့် ၁/၃ — ပထမဆုံး မေးပါမယ်)** — `[1]` code သာ (Enter နိုင် · အန္တရာယ် အနည်းဆုံး) · `[2]` code + database · `[3]` code + database + uploads
2. **Server (အဆင့် ၂/၃)** — IP ထည့်ရန် · Enter နိုင်လည်း (default `118.27.151.191`)
3. **Root password (အဆင့် ၃/၃)** — ရိုက်တိုင်း * မပေါ်ဘူး* (ပုံမှန်ပါ) · မထည့်လျှင် `[FAIL] Root password is empty` နဲ့ ရပ်
4. **restore point စာရင်း** ပြ → ★ မှာ အကြံပြု (Enter နိုင်) — အဆင့် ၁ မှာ mode ရွေးထားသောကြောင့် ထပ်မေးမြန်းခြင်း မလုပ်
5. `ROLLBACK` ဟု ရိုက်၍ အတည်ပြု (Enter = ပယ်ဖျက် — ဘာမှ မ ဖြစ်၊ `[STOP]` သာ ပြ) → server ပေါ် အလိုအလျောက် run → ပြီးရင် commit + health ပြန်စစ်

### Rollback လုပ်နည်း — Server (root)

```bash
bash /root/rollback.sh --list                          # restore point စာရင်း (ကုဒ်→ / မုဒ် စသည်)
bash /root/rollback.sh                                 # နောက်ဆုံး deploy မတိုင်မီ အခြေအနေသို့ (code သာ)
bash /root/rollback.sh --with-db                       # database ပါ
bash /root/rollback.sh --with-db --with-uploads        # uploads ပါ
bash /root/rollback.sh --id 20261005T120000Z_a1b2c3d --with-db --yes   # တိကျသော restore point
bash /root/rollback.sh --id <pre-rollback-id> --with-db --with-uploads --yes   # rollback ကို undo
```

**Windows driver (`rollback-zcom.py`)** — mode ကို `--mode code|code+db|uploads|code+db+uploads` နဲ့ တိုင်းရိုင်းပေးနိုင် (BAT က အဆင့် ၁ တွင် ရွေးပြီး ပို့ပါတယ် · interactive prompt ထပ်မဖြင့်) · `--list` က restore point စာရင်းပဲ ပြသပြီး ဘာမှ မလုပ်ပါ

> 🛟 **restore point မရှိသေးဟု ပြလျှင်** — driver က server ပေါ်မှာ အကြောင်းရင်းကို အလိုအလျောက် စစ်ပြသည်
> (deploy-snapshot.sh · /root/update.sh အဟောင်း/အသစ် · index.tsv · **disk နေရာ 512MB ကန့်သတ်ချက်** · pg_dump · DATABASE_URL · server commit ရက်စွဲ)။
> ထို့နောက် restore point တစ်ခု ဖန်တီးကြည့်မလား ဟု မေးလျှင် `y` ဖြင့် `deploy-snapshot.sh` ကို တကယ် run ကြည့်နိုင်သည်
> (DB dump + uploads hardlink — deploy မတိုင်မီ လုပ်သည့် အလုပ်အတိုင်း၊ လက်ရှိ ဒေတာ/ကုဒ်ကို မထိ) → ကျရှုံးလျှင် အမှား အတိအကျ မြင်ရသည်။
> non-interactive အတွက် — `deploy/rollback-zcom.bat --snapshot-test` (သို့) `python deploy/rollback-zcom.py --snapshot-test`။

**တစ်ကြိမ် rollback လုပ်တိုင်း လုပ်ဆောင်သည့် အစီအစဉ်:**

1. app ရပ် (`systemctl stop re-app@3001` နှင့် enable ထားသော `re-app@3002`) — DB/uploads မပြောင်းနိုင်ရန်
2. **safety snapshot** (`kind=pre-rollback`) — ထို့ကြောင့် rollback ကိုယ်တိုင် မှားလျှင် **undo လုပ်နိုင်သည်** (summary တွင် command ပြ)
3. *(mode)* `pg_restore --clean --if-exists --single-transaction` + **row count တိုက်စစ်** (မ ကိုက်လျှင် ရပ် — ကြားထဲ ရပ်မနေရ)
4. *(mode)* `rsync -a --delete` ဖြင့် uploads ပြန်တင်
5. `git reset --hard <target commit>` (update.sh နှင့် တူညီသော မူဝါဒ)
6. `npm install` (root + server) → `client` build
7. `systemctl restart re-app@3001` (နှင့် enabled `re-app@3002`) → `http://localhost:3001/api/health` စစ် → `events.tsv` မှတ်

> ⚠️ `--with-db` / `--with-uploads` သည် ထို restore point နောက်ပိုင်း ရေးထားသော ဒေတာ/ဖိုင်များကို **ဖျက်**သည်။ ထို့ကြောင့် mode `[1] code သာ` သည် အသုံးအများဆုံး (deploy bug ပြန်ပြင်) ဖြစ်သည်။

### Deploy script (`update-zcom.py`) နှင့် တွဲထားသည့် အချက်

* deploy တိုင်း — `/root/update.sh` · `/root/rollback.sh` · `/root/deploy-snapshot.sh` ကို repo ထဲက version ဖြင့် **refresh** လုပ်သည် (server ပေါ်က အဟောင်း ဖြစ်နေလျှင် feature မ လုပ်ဆောင်သဖြင့်)
  * `deploy-zcom.py` လည်း ထို script ၃ ဖိုင်ကို တင်သည် — မတင်လျှင် `update.sh` သည် **1/6 (restore point)** တွင် fail-closed ရပ်၍ restore point တစ်ခုမှ မ ဖန်တီးနိုင် (rollback လုံးဝ လုပ်မရ)
* deploy ကျရှုံး (update.sh non-zero / commit မ ကိုက် / health မ ရ) — `update-zcom.py` က **rollback လုပ်မလား မေးသည်** (`[1]` code / `[2]` code+db)
* non-interactive အတွက်: `python deploy/update-zcom.py --auto-rollback=code` (သို့) `--auto-rollback=code+db`

> ⚠️ **`deploy/*.bat` ဖိုင်များထဲ မြန်မာ/emoji စာလုံး မထည့်ပါနှင့်** — cmd.exe သည် batch ဖိုင်ကို **byte offset** အလိုက် ဖတ်ပြီး `chcp 65001` (UTF-8) နဲ့ multi-byte စာသား ပါရင် character အလယ်မှာ နေရာမှန်မြင့် sync ပျက်သွားလောက် စာကြောင်းအစိတ်အပိုင်းကို **command** လို့ အမှာတ်ထုတ်ပြီး `'…' is not recognized as an internal or external command` ပေါ်ပြီး script ရပ်သွားသည်။
> * မြန်မာ လိုအပ်သော စာသားများကို `deploy/rollback-zcom.py` (သို့) `deploy/update-zcom.py` တို့မှာပဲ ထားပါ — bat က `chcp 65001` ကြောင့် Python output ကို မြန်မာ မှန်စွာ ပြသည်။
> * `.bat` = **CRLF**, `.sh` / `.py` = **LF** သာ (`.gitattributes` က ညှိထား) — server သို့ SFTP တင်သည့် `.sh` များ CRLF ဖြစ်ပါက Linux ပေါ် `"$'\r': command not found"` ဖြစ်မည်။
> * guard: `npm run test:guards --prefix server` အား `test/deploy-script-encoding.test.js` (bat ASCII + CRLF · shell LF · `sftp_put_text` normalizer) က စစ်ပေးသည်။

### Env knobs (server ပေါ် — လိုအပ်လျှင်သာ)

| Env | Default | လုပ်ဆောင်ချက် |
|---|---|---|
| `PRE_DEPLOY_KEEP` | 5 | သိမ်းမည့် restore point အရေအတွက် |
| `BACKUP_ROOT` | `/opt/realestate-backups` | restore point နေရာ |
| `SKIP_PRE_DEPLOY_BACKUP` | 0 | `1` = backup မ ယူဘဲ deploy (⚠️ rollback လုပ်ရင် DB မရ) |
| `PRIMARY_UNIT` | `re-app@3001` | primary systemd instance unit |
| `SKIP_APP_UNITS=1` | 0 | sandbox/test သာ — systemd units ကို မ ထိရ |
| `SKIP_DEPS=1` / `SKIP_BUILD=1` | 0 | rollback စဉ် npm/build ကျော် (အလျင်မြန်ရန်) |
| `SKIP_HEALTH=1` / `HEALTH_URL=''` | — | health check ကျော် |
