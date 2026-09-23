# ☁️ z.com (Cloud VPS) Deployment Guide — UMTK Real Estate

> **အရေးကြီး:** z.com **Private Hosting (shared)** သည် PHP-based ဖြစ်ပြီး ဤ App ကို run ၍မရပါ။
> **z.com Cloud VPS** (`cloud.z.com` — Cloud Panel ပါသော VM service) သာလျှင် အလုပ်လုပ်နိုင်သည်။
> အောက်ပါအတိုင်း လုပ်လျှင် **`deploy/setup.sh` တစ်ကြောင်း run** ရုံဖြင့် အကုန်အဆင်သင့် ဖြစ်ပါမည်။

---

## 📋 လိုအပ်ချက် အကျဉ်းချုပ်

| အမျိုးအစား | လိုအပ်ချက် | မှတ်ချက် |
|---|---|---|
| **Service** | z.com **Cloud VPS** (Cloud Panel) | Private Hosting shared မရပါ |
| **OS** | Ubuntu 20.04 / 22.04 / **24.04** LTS | Cloud Panel → VM template မှ ရွေး · 24.04 ကိုလဲ script က ထောက်ပံ့သည် |
| **Spec** | 2 vCPU · **2GB RAM** (4GB ပိုကောင်း) · **40GB+ SSD** | PDF (Chromium) + PostgreSQL အတွက် |
| **Software** | Node.js 20 · PostgreSQL 13+ · Nginx · PM2 | setup.sh က အလိုအလျောက် တပ်ပေးသည် |
| **Domain** | A record → VPS IP | SSL (Let's Encrypt) အတွက် လိုအပ် |
| **Firewall** | port **22, 80, 443** သာ ဖွင့် | 3001 ကို ပြင်ပ မဖွင့်ပါနှင့် |
| **aaPanel** (z.com Private Hosting တွင် preinstalled) | port **8888** (panel) · ၎င်း၏ nginx/php ကို script က အလိုအလျောက် ရပ်ပေးသည် | panel ကိုယ်တိုင် မပျက် |

---

### 🖥️ Control Panel (aaPanel / CloudPanel)

z.com Private Hosting တွင် server management panel တစ်ခု preinstalled ပါသည် — plan ပေါ်မူတည်၍ **aaPanel** (port 8888) သို့မဟုတ် **CloudPanel** (port 8443 — `https://<VPS_IP>:8443`) ဖြစ်နိုင်သည် (ဤ server တွင် CloudPanel တွေ့ရသည်)။

- **အရေးမကြီးပါ** — နှစ်မျိုးလုံးသည် system **nginx ကိုပဲ သုံးသည်** (aaPanel မှလွဲ၍ — ၎င်း၏ ကိုယ်ပိုင် compiled nginx ကို port 80/443 တွင် ဖွင့်ထားတတ်သည်)။
- **setup.sh က:** aaPanel တွေ့လျှင် ( `/www/server` ) ၎င်း၏ nginx/php-fpm ကို ရပ်ပေးသည် (port လွတ်ရန် — panel ကိုယ်တိုင် မပျက်) · CloudPanel တွေ့လျှင် ( `/usr/local/cloudpanel` ) ဘာမှ ရပ်စရာမလို — ကျွန်တော်တို့ vhost ကိုပဲ ထပ်တပ်သည်။
- **Ubuntu 24.04** ကိုလဲ ထောက်ပံ့သည် (Chromium libs t64 variant fallback ပါ)။
- **ရွေးချယ်စရာ (GUI နှင့် လုပ်ချင်သူ):** panel → Website/Site → Add Site (သို့) **Reverse Proxy** → target `http://127.0.0.1:3001` + SSL တပ်ပါ — ဒါပေမယ့် **setup.sh က ပိုလွယ်ပြီး ပိုစိတ်ချရသည်** (PostgreSQL/Node/PM2/backup အကုန်လုပ်ပေးသည်)

---

## 1️⃣ Cloud Panel မှာ ပြင်ရမယ့်အရာ

1. **VM ဖန်တီးပါ** — Cloud Panel → Server 생성 → OS: **Ubuntu 22.04 LTS** · Spec: 2 vCPU / 2GB RAM / 40GB SSD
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

1. PostgreSQL + Nginx + Chromium libs (PDF အတွက်) တပ်သည်
2. Node.js 20 တပ်သည် (မရှိလျှင်)
3. DB role + database (`reapp` / `realestate_db`) ဖန်တီးသည် — password `UMTK@121317` (default)
4. App code ကို `/opt/realestate` သို့ clone သည်
5. `server/.env` ကို ဖန်တီး/ဖြည့်သည် — random JWT_SECRET + DB password
6. Server deps + headless Chromium (PDF) တပ်သည်
7. `npm run setup` — schema + admin (`admin` / `admin123`) ဖန်တီးသည်
8. Client (React) build လုပ်သည်
9. `server/uploads/` ပြင်ဆင်သည် (media files)
10. **PM2** ဖြင့် app ကို ဖွင့်ထားသည် — reboot ဖြစ်တိုင်း အလိုအလျောက် ပြန်ဖွင့်
11. **Nginx** reverse proxy + **Let's Encrypt SSL** (optional) တပ်သည်
12. **နေ့စဉ် backup cron** — 02:30 တွင် DB dump + uploads copy → `/opt/realestate-backups` (14 ရက် သိမ်း)

---

## 3️⃣ ပြီးရင် ဘာတွေ စစ်ရမလဲ

```bash
# App အနေအထား
pm2 status                        # re-app → online ဖြစ်ရမည်
pm2 logs re-app --lines 30        # error ရှိ/မရှိ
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
# 1) System
sudo apt update && sudo apt install -y postgresql nginx curl build-essential openssl rsync
# Chromium libs (PDF — မဖြစ်မနေ):
sudo apt install -y libnss3 libatk-bridge2.0-0 libx11-xcb1 libxcb1 libxcomposite1 libxcursor1 libxdamage1 libxfixes3 libxi6 libxrandr2 libxrender1 libasound2 libcups2 libgbm1 libpangocairo-1.0-0 libpango-1.0-0 libcairo2

# 2) Node 20
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash - && sudo apt install -y nodejs

# 3) PostgreSQL role + db
sudo -u postgres psql -c "CREATE ROLE reapp LOGIN PASSWORD 'UMTK@121317';"
sudo -u postgres createdb -O reapp realestate_db

# 4) App
sudo git clone https://github.com/heinzawkounibiz-bit/realestatenewapp.git /opt/realestate
cd /opt/realestate/server
sudo cp .env.example .env
# .env ဖွင့်ပြီး ပြင်ပါ (အောက်ပါ section ကြည့်)
sudo npm install --no-audit --no-fund
sudo npx puppeteer browsers install chrome
sudo npm run setup

# 5) Client build
cd ../client && sudo npm install --no-audit --no-fund && sudo npm run build

# 6) PM2
sudo npm i -g pm2
cd ../server && sudo pm2 start src/index.js --name re-app && sudo pm2 save && sudo pm2 startup

# 7) Nginx
sudo cp /opt/realestate/deploy/nginx-realestate.conf /etc/nginx/sites-available/realestate
sudo sed -i 's/__DOMAIN__/yourdomain.com/g' /etc/nginx/sites-available/realestate
sudo ln -sf /etc/nginx/sites-available/realestate /etc/nginx/sites-enabled/realestate
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t && sudo systemctl reload nginx

# 8) SSL (optional)
sudo apt install -y certbot python3-certbot-nginx
sudo certbot --nginx -d yourdomain.com -d www.yourdomain.com --redirect

# 9) Daily backup
sudo mkdir -p /opt/realestate-backups
echo "30 2 * * * root pg_dump postgres://reapp:UMTK%40121317@localhost:5432/realestate_db -F c -f /opt/realestate-backups/db-\$(date +\%F).dump && find /opt/realestate-backups -name 'db-*.dump' -mtime +14 -delete" | sudo tee /etc/cron.d/realestate-backup
```

---

## 🔧 `server/.env` — ဘာတွေ ထည့်ရမလဲ

```env
DATABASE_URL=postgres://reapp:UMTK%40121317@localhost:5432/realestate_db   # password ထဲက @ ကို %40 ဖြင့် encode (မလုပ်ရင် connection ပျက်)
PORT=3001
JWT_SECRET=<random 32+ chars>          # node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
SITE_URL=https://yourdomain.com
SITE_URLS=https://www.yourdomain.com
TRUST_PROXY=true                       # Nginx နောက်ကွယ် — မထည့်ရင် login rate-limit ပိတ်နိုင်
MAX_UPLOAD_MB=200
MAX_DOC_MB=200                         # ⚠️ 50 မထားပါနှင့် — 100MB+ PDF ကို Admin တင်ခွင့်ရရန်
                                       # (50 ကျန်ခဲ့လျှင် "စာရွက်စာတမ်း ဖိုင် အရွယ်အစား ကန့်သတ်ချက် (50MB) ကျော်လွန်နေပါသည်" error တက်)
# DB_SSL မလို — VPS ပေါ်က local PostgreSQL ဖြစ်လို့
# REDIS_URL မလို — single instance ဆိုရင် in-memory rate limit နဲ့ ရတယ်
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
| `pm2 status` → errored | `pm2 logs re-app --lines 50` ကြည့်ပါ · အများဆုံး: `.env` ထဲ `DATABASE_URL` password မှား / JWT_SECRET တို |
| PDF မထွက် / စာမျက်နှာဖြူ | `sudo npx puppeteer browsers install chrome` run ပါ · Chromium libs တပ်ထားကြောင်း စစ်ပါ |
| Login "များလွန်းသည်" | မိနစ် 15 စောင့်ပါ · `TRUST_PROXY=true` ရှိကြောင်း စစ်ပါ |
| Site 502 | `pm2 status` (app ပွင့်နေလား) · `sudo systemctl status nginx` · `curl http://localhost:3001/api/health` |
| Port 3001 မရနိုင် | Firewall မှာ 3001 ဖွင့်ထားလား စစ်ပါ — မဖွင့်သင့်ပါ (Nginx ကသာ လှမ်းပို့ရန်) |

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

`deploy/update.sh` က: bundle မှ pull → server deps → DB schema (idempotent) → client build → `pm2 restart re-app` အကုန်လုပ်ပေးသည်။ (bundle နေရာ မတူလျှင် `bash /root/update.sh /path/to.bundle`)

> အလွယ်ဆုံးနည်း: ဒီ project ထဲမှာ ကျွန်တော် (Codebuff) နဲ့ပဲ **"app update"** လို့ပြောရုံပဲ — bundle ဆောက် → server သို့ပို့ → rebuild → restart အကုန် လုပ်ပေးပါမယ်။
