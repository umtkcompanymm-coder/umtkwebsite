# 🚀 Deployment Guide — z.com Production (UMTK Real Estate)

> **ဒီဖိုင်ကို အရင်ဖတ်ပါ။** ဤ project ကို လက်ခံရရှိသူတိုင်း (AI / Developer) — local မှာ ပြင်ပြီးရင် **live site ကို update လုပ်နည်း** ဒီမှာပါ။

## 🌍 Production နေရာ

| အရာ | တန်ဖိုး |
|---|---|
| **Live Website** | `https://umtkrealestate.com` (HTTP → HTTPS auto-redirect) |
| **Server** | z.com Private Hosting (CloudPanel) — Ubuntu 24.04 · IP `118.27.151.191` |
| **App folder (server)** | `/opt/realestate` (client + server + deploy) |
| **Process** | systemd `re-app@3001` (port 3001, user `re-app`) — nginx reverse proxy (clp-nginx နှင့် အတူ) |
| **DB** | PostgreSQL 16 `realestate_db` (user `reapp`) — unique password က `/opt/realestate/server/.env` နှင့် `/etc/umtk-realestate/backup.pgpass` (root:root 0600) ထဲမှာ |
| **Uploads** | `/opt/realestate/server/uploads` (ဓာတ်ပုံ/ဗီဒီယို — git ထဲမပါ) |
| **Backup** | နေ့စဉ် 02:30 → `/opt/realestate-backups` (DB dump + uploads, 14 ရက်) — protected runner `/usr/local/sbin/umtk-realestate-backup` · `/etc/umtk-realestate/backup.pgpass` (root:root 0600) |

## ⚠️ အရေးကြီးဆုံး — သိထားရမယ့်အချက်

- **Branch တစ်ခုတည်းသာ ရှိသည် — `master`** (2026-09-16 တွင် `main` ကို master ထဲ merge ပြီး ဖျက်လိုက်သည်)။ Commit & Push အမြဲ `master` ပေါ်တွင်သာ လုပ်ပါ — folder တစ်ခုမှာ `.git` မရှိဘဲ `git init` အသစ် လုပ်မိလျှင် `main` ကဲ့သို့ branch အသစ် ထပ်ဖြစ်နိုင်သည် (GitHub ရဲ့ default က master မို့ push က branch အသစ် ဖြစ်သွားမည်)။
- GitHub repo က **PRIVATE** ဖြစ်သည် → server ပေါ်မှာ `git pull` (GitHub မှ) **မလုပ်နိုင်**။
- Server ကို deploy လုပ်နည်းမှာ **git bundle** သာ အသုံးပြုသည် (setup ရော update ရော)။
- **Server root password** ကို repo ထဲ **ဘယ်တော့မှ မထည့်ပါနဲ့** — owner ကိုသာ မေးပါ (z.com account password နဲ့ အတူတူ)။
- Local မှာ commit မလုပ်ရသေးသော ပြောင်းလဲမှုများသည် server သို့ **မရောက်ပါ** — update မလုပ်မီ **commit & push ရပါမည်**။

---

## 🔄 Update (ပုံမှန် — အသုံးအများဆုံး)

> Server ပေါ်တွင် `/root/update.sh` ရှိပြီးသား (repo ၏ `deploy/update.sh` မိတ္တူ)။

**ဆင့် ၁ — Local (Windows / ဘာသာရပ်မဆို):** project folder ထဲမှာ

```bash
git bundle create app-update.bundle master
scp app-update.bundle root@118.27.151.191:/root/
```

**ဆင့် ၂ — Server (SSH / VNC console, root):**

```bash
bash /root/update.sh
```

`update.sh` က အလိုအလျောက်: Ubuntu 24.04/PG16/Node 24 preflight → bundle မှ code ယူ → server deps → DB schema (idempotent) → client build → `systemctl restart re-app@3001` + health gate → **site live** ✅

**Data safety:** DB + uploads ကို မထိပါ — code သာပြောင်းသည်။ ပြီးနောက် verify:

```bash
curl -sk https://umtkrealestate.com/api/health   # {"ok":true} ရရမည်
systemctl status re-app@3001 --no-pager           # active (running)
```

### 🖱️ အလွယ်ဆုံး — Windows double-click updater (Codebuff/AI မလို)

Project folder ထဲက **`deploy/update-zcom.bat`** ကို **double-click** လုပ်ပါ — password ၂ ကြိမ် ရိုက်ရုံဖြင့် bundle ဆောက် → server သို့ပို့ → update → site ဖွင့် အကုန်အလိုအလျောက်။

### ⭐ နည်းသစ် — One-Click Deploy (git repo မလို — `deploy/deploy-zcom.bat`)

> **ဒီနည်းက အကြံပြုသည်** — local folder မှာ git repo မရှိရင်တောင် (GitHub က zip ဒေါင်းထားတာ၊ ဘယ် folder မှာ ထားထားလဲ) အလုပ်လုပ်သည်။

1. **`deploy/deploy-zcom.bat`** ကို **double-click** လုပ်ပါ
2. **Server IP** (Enter နှိပ်လျှင် default `118.27.151.191`) နှင့် **Root password** — နှစ်ခုသာ ရိုက်ရသည်
3. ကျန် အကုန် အလိုအလျောက်: server မှ git history ယူ → ဒီ folder ရဲ့ ဖိုင်များ စီ → commit → bundle → SFTP upload → `update.sh` run → commit + health verify

Script: `deploy/deploy-zcom.py` — အလုပ်လုပ်ပုံ:

- server (`/opt/realestate`) ရဲ့ **git history ကို bundle ယူ**ပြီး temp တွင် clone — ဒီနည်းဖြင့် local မှာ history မရှိလည်း server နှင့် `--ff-only` merge ကိုက်ညီသည်
- ဒီ folder မှ ဖိုင်များကို စီသည် (tracked ပြောင်းလဲမှု + အသစ် — gitignore များ မပါ) — **ဖျက်ခြင်း မလုပ်** (လုံခြုံ)
- commit → `app-update.bundle` (master) → upload → `bash /root/update.sh` → deployed commit == local ဖြစ်ကြောင်း + `/api/health` verify
- Password ကို repo ထဲ မသိမ်း — run တစ်ကြိမ်ချင်းစီသာ prompt / `RE_ROOT_PASSWORD` env var

ကိုယ်တိုင် run လိုလျှင်:

```bash
python deploy/deploy-zcom.py --server 118.27.151.191
```

SSH မလိုဘဲ pipeline စမ်းရန် (local test mode):

```bash
python deploy/deploy-zcom.py --local-test C:/path/to/fake-server-repo
```

### 🍃 Server လုံးဝ မရှိသေးလျှင် — One-Click Provision (`deploy/provision-zcom.bat`)

> **အခြေအနေ** — VPS အသစ် ဝယ်ထားပြီး ဘာမှ မရှိသေးသည် (PostgreSQL 16 · Node 24 · systemd · nginx အကုန် မရှိ)။
> ထို အခြေအနေတွင် `deploy-zcom.bat` က အလုပ်မလုပ်ပါ — ၎င်းသည် server ပေါ်ရှိ git history ကို လိုသည်။

1. **`deploy/provision-zcom.bat`** ကို **double-click**
2. **Server IP** နှင့် **Root password** — နှစ်ခုသာ ရိုက်ရသည် (ကျန် အကုန် အလိုအလျောက်)
3. ၁၀–၂၅ မိနစ် အတွင်း app တက်၏ · PostgreSQL password ကို ဖန်တီး/ပြန်သုံးပြီး server/.env နှင့် protected credential file တွင် သိမ်းသည် — output တွင် မ ပြပါ

အလိုအလျောက် ဖန်တီး/ပြင်ပေးသည့် အရာများ (လက်ဖြင့် ရိုက်ရန် လုံးဝ မလို):

| အရာ | ဘယ်လို |
|---|---|
| ကုဒ် | local folder မှ **full bundle** ဆောက် → SFTP → server ပေါ် `git clone` (GitHub token မလို) |
| PostgreSQL 16 | role `reapp` + db `realestate_db` + **unique random password** (output တွင် မ ပြရ; existing `.env` password ကို re-run တွင် ပြန်သုံး) |
| `JWT_SECRET` | `openssl rand -hex 48` (မရှိလျှင် server မ တက် — `requireStrongSecret`) |
| `SETTINGS_ENCRYPTION_KEY` | အလိုအလျောက် (settings secrets → AES-256-GCM) |
| Node.js 24 · Chromium deps · systemd `re-app@3001` · nginx · daily backup cron | `setup.sh` (idempotent) · `re-app@3002` disabled |
| domain | server ပေါ် `SITE_URL` ရှိလျှင် ပြန်သုံး · မရှိလျှင် `umtkrealestate.com` |
| SSL | DNS က ထို server IP ကို ညွှန်နေမှသာ certbot ကြိုးစား (best-effort) — မဟုတ်လျှင် ကျော် |

ပြန်ပြန် run လည်း ရသည် (repair) — **`.env` နှင့် ဒေတာကို မဖျက်**။ app ရှိပြီး အတက်နေလျှင် provision က ဘာမှ မလုပ်ဘဲ update/rollback လမ်း ပြသည်
(အတင်းလုပ်ရန် `deploy/provision-zcom.bat --force` · domain သတ်မှတ်ရန် `--domain yourdomain.com` · SSL မလိုလျှင် `--no-ssl`)။

> ⚠️ `setup.sh` က `server/.env` ရှိပြီးသားဖြစ်လျှင် **`DATABASE_URL` ကို မလွှမ်းမိုး**တော့ပါ — random password အသစ်ဖြင့်
> အစားထိုးလိုက်လျှင် DB role password နှင့် မကိုက်တော့ဘဲ app မ တက်သည့် bug ကို ပိတ်ထားသည်။

### 🔁 Update တိုင်း restart ဖြစ်ကြောင်း အာမခံချက်

`update.sh` က systemd instance unit ကိုသာ စီမံသည် — base `re-app.service` မ သုံးရ:

- `PRIMARY_UNIT=re-app@3001` · `systemctl cat "$PRIMARY_UNIT"` မ ရှိလျှင် fail-closed ရပ် (legacy process-manager fallback မ ရှိ)
- repo မှ `deploy/re-app@.service` ကို `/etc/systemd/system/re-app@.service` သို့ refresh + `systemctl daemon-reload`
- `systemctl restart re-app@3001`; `re-app@3002` ကို enable ထားလျှင်သာ restart/health စစ်
- restart ပြီးနောက် `http://127.0.0.1:3001/api/health` ကို စက္ကန့် ၆၀ အထိ စောင့်စစ် — မရလျှင် `journalctl -u re-app@3001 -n 40 --no-pager` ပြပြီး deploy ကို **ကျမှန်း** ပြ

### 📁 `deploy/` ထဲက ဖိုင် တစ်ခုချင်း — ဘယ်ဟာ တကယ် တင်လဲ

> **အဓိက** — Windows မှ local ကုဒ်ကို server သို့ **တကယ် upload လုပ်သည့် ဖိုင် ၂ ခုသာ** ရှိသည်:
> `deploy/deploy-zcom.py` နှင့် `deploy/update-zcom.py` (SFTP + SSH)။ ကျန်အားလုံးက server ပေါ်တွင်သာ run
> သည့် script များ (သို့) အလိုအလျောက် တင်ခံရသည့် ဖိုင်များ ဖြစ်သည်။

| ဖိုင် | ဘယ်မှာ run | တကယ် upload လား | အလုပ်အတိအက် |
|---|---|---|---|
| `deploy/deploy-zcom.bat` | Windows (double-click) | ✔ (`deploy-zcom.py` ကို ခေါ်) | **အကြံပြုသည့် deploy** — git repo မလိုဘဲ server history ကို ဆွဲ၍ ဤ folder ရဲ့ ဖိုင်များ တင် |
| `deploy/deploy-zcom.py` | Windows | ✔ **SFTP + SSH** | history bundle → overlay → commit → bundle → upload → `update.sh` → verify |
| `deploy/update-zcom.bat` | Windows (double-click) | ✔ (`update-zcom.py` ကို ခေါ်) | local git commit မှ bundle ဆောက်ပြီး တင် (client test အောင်‌ရမည်) |
| `deploy/update-zcom.py` | Windows | ✔ **SFTP + SSH** | `--commit` ဖြင့် local commit → test → bundle → upload → verify + ကျရှုံးလျှင် rollback မေး |
| `deploy/rollback-zcom.bat` · `rollback-zcom.py` | Windows | ✔ SSH (ကုဒ် တင် မဟုတ်၊ **ပြန်တင်**) | restore point စာရင်း → ရွေး → `rollback.sh` run |
| `deploy/provision-zcom.bat` · `provision-zcom.py` | Windows (double-click) | ✔ **SFTP + SSH** | **ဗလာ server အတွက်** — full bundle → `setup.sh` → PG16/Node 24/systemd/nginx/SSL · password ကို မ ပြ |
| `deploy/update.sh` | server (`/root`) | ✘ — bundle လိုအပ် | bundle မှ code merge → deps → schema → client build → **restart + health gate** (မတက်လျှင် ရပ်) |
| `deploy/rollback.sh` | server (`/root`) | ✘ | restore point သို့ code/DB/uploads ပြန်တင် |
| `deploy/deploy-snapshot.sh` | server (`/root`) | ✘ (deployer က တင်ပေးသည်) | deploy မတိုင်မီ DB dump + uploads snapshot |
| `deploy/setup.sh` | server (provision က တင်ပေးသည်) | ✘ — **bundle မှ `git clone`** (GITHUB_TOKEN / prompt လမ်းလည်း ရှိ) | Ubuntu 24.04/PG16/Node 24/Chromium/systemd `re-app@3001`/nginx + unique DB pass + JWT_SECRET + protected backup credentials |
| `deploy/nginx-realestate.conf` · `install-chrome-deps.sh` | server | ✘ | config / Chrome libs |
| `app-update.bundle` (root) | — | ✘ | deploy တစ်ခါ run ခဲ့သည့် ကျန်ဖိုင် (gitignored) — ဖျက်နိုင် |

**ဘာကြောင့် `update-zcom` က "မတင်" ဖြစ်တတ်သလဲ** — ၎င်းသည် ① local git repo ရှိရမည်
② uncommitted ရှိလျှင် `--commit` မပါဘဲ ရပ် ③ `client` တွင် `npm test` ကျလျှင် မတင်။
ထို ၃ ချက်ထဲ တစ်ခုခုတွင် ရပ်လျှင် upload အဆင့်သို့ မ ရောက်ပါ — ထို အခြေအနေများတွင်
`deploy/deploy-zcom.bat` ကို သုံးပါ (test မ run · git repo မ လို · အမြဲ upload အထိ ရောက်သည်)။

### 🖥️ Browser-only (CloudPanel + VNC — terminal မသုံးချင်သူ)

1. CloudPanel (https://118.27.151.191:8443) → **File Manager** မှ `app-update.bundle` ကို site folder (ဥပမာ `/home/<site-user>/htdocs/...`) သို့ upload (drag & drop)
2. z.com panel → **VNC Console** ဖွင့်ပြီး: `bash /root/update.sh /home/<site-user>/htdocs/<site>/app-update.bundle`

---

## 🆕 Initial Deploy (အသစ်တည်ဆောက်လျှင်)

**အလွယ်ဆုံး — Windows မှ `deploy/provision-zcom.bat` ကို double-click** (IP + root password သာ ရိုက်ရသည် · အထက်က အပိုင်း ကြည့်)။

လက်ဖြင့် လုပ်လိုလျှင်:

```bash
# 1) ကုဒ် — bundle နည်း (provision driver က ဤအလုပ်ကို အလိုအလျောက် လုပ်သည်):
#    server ပေါ်: bash /root/setup.sh --domain umtkrealestate.com --bundle /root/app-full.bundle --with-ssl
# 2) setup script (Ubuntu 24.04/PG16/Node 24/Chromium/systemd/nginx/SSL/protected backup အကုန်လုပ်ပေးသည်):
cd /opt/realestate && bash deploy/setup.sh --domain umtkrealestate.com --with-ssl
```

- DB: `realestate_db` / user `reapp` / **unique random password (auto)** — output/log တွင် မ ပြပါ; `/opt/realestate/server/.env` နှင့် `/etc/umtk-realestate/backup.pgpass` (root:root 0600) တွင် သိမ်းသည်။ Re-run တွင် existing `.env` password ကို ပြန်သုံးသည်။ Command-line password option မ ရှိပါ။
- `JWT_SECRET` ကို setup.sh ကိုယ်တိုင် ဖန်တီးပေးသည် (မရှိလျှင် server က လုံးဝ မ တက်) — `.env.example` ထဲက placeholder ကို ရိုက်ထည့်ရန် မလို။
- Setup ပြီးရင် admin login: `https://umtkrealestate.com/app` → `admin` / `admin123` → **password ချက်ချင်းပြောင်းပါ**။
- အပြည့်အစုံ: [`docs/deploy-zcom.md`](docs/deploy-zcom.md) · nginx template: [`deploy/nginx-realestate.conf`](deploy/nginx-realestate.conf)

---

## 🔑 SSH ဝင်နည်း (server ပေါ်လုပ်ရန်)

```bash
ssh root@118.27.151.191     # password = z.com account password (owner ထံမှ ရယူ)
```

- z.com web panel: `https://cp-mm-v2.cloud.z.com` (VNC Console လည်း ရသည်) · CloudPanel: `https://118.27.151.191:8443`

---

## 🔒 SSL လက်မှတ် သက်တမ်းတိုးခြင်း (Auto-renewal)

Let's Encrypt လက်မှတ်သည် **90 ရက်** သက်တမ်းရှိသည်။ `setup.sh --with-ssl` က certbot auto-renewal cron ကို အလိုအလျောက် ထည့်ပေးသည်။ စစ်ရန်:

```bash
# certbot renewal timer စစ်ရန်
systemctl list-timers | grep certbot
# သို့မဟုတ် manual renewal test
sudo certbot renew --dry-run
```

 certbot မအောင်လျှင် (DNS မပျံ့ / port 80 block):

```bash
sudo certbot --nginx -d umtkrealestate.com -d www.umtkrealestate.com --redirect
```

> ⚠️ CloudPanel server များတွင် certbot က `default.conf` ထဲ 444 block ထည့်တတ်သည် — `setup.sh` က auto-clean ပါပြီးသား။

---

## 📋 Logs — systemd journald (log rotation)

Process manager သည် systemd ဖြစ်သဖြင့် application log ကို `journalctl` ဖြင့် ဖတ်သည်:

```bash
journalctl -u re-app@3001 -f                         # live logs
journalctl -u re-app@3001 -n 200 --no-pager          # recent 200 lines
journalctl -u re-app@3001 -p err --no-pager          # errors only
journalctl -u re-app@3002 -n 200 --no-pager          # (enable ထားလျှင်)
```

Systemd journal rotation ကို `/etc/systemd/journald.conf` (`SystemMaxUse=`, `MaxRetentionSec=`) ဖြင့် ချိန်ညှိပါ။ Application log ကို disk ပြည့်သည်အထိ မ ထားရ။

## ⏪ Rollback
## ⏪ Rollback (Update မအောင်ဖြစ်လျှင်)

`update.sh` က `--ff-only` merge သုံးသည် — conflict ဖြစ်လျှင် merge ပျက်ပြီး app က အဟောင်းအတိုင်း ဆက်အလုပ်လုပ်နေမည်။ သို့သော် update ပြီးပြီးချင်း site ပျက်နေလျှင်:

```bash
# 1) systemd status စစ်
systemctl status re-app@3001 --no-pager                     # re-app online/errored?
journalctl -u re-app@3001 -n 50 --no-pager     # error ကြည့်

# 2) App restart ကြိုးစား
systemctl restart re-app@3001

# 3) Rollback — ဟောင်းသော commit ကို ပြန်သွား
cd /opt/realestate
git log --oneline -10           # ဟောင်းသော commit hash ရှာ
git checkout <old-commit-hash>  # ဥပမာ git checkout abc1234
cd server && npm install
cd ../client && npm install && npm run build
cd ../server && systemctl restart re-app@3001

# 4) အမှန်တကယ် rollback လိုလျှင် — bundle အဟောင်းဖြင့်
git checkout master             # master ပြန်
git reset --hard <old-commit>   # commit အဟောင်းသို့ ပြန်
cd server && npm install
cd ../client && npm install && npm run build
cd ../server && systemctl restart re-app@3001
```

> ⚠️ Rollback သည် **code သာ** ပြန်ပြောင်းသည် — DB schema ပြောင်းထားလျှင် migration ပြန်ရန် လိုနိုင်သည်။ DB backup မှ ပြန်ဆည်းနည်းကို အောက်ပါ Disaster Recovery section တွင် ကြည့်ပါ။

---

## 🆘 Disaster Recovery (ဒေတာပျက်စီးမှု ပြန်ဆည်းခြင်း)

> MA-04 operational backup/restore, ZIP password, cloud backup, and migration pre-deployment checks are in [docs/Deploy-Runbook.md](docs/Deploy-Runbook.md) §9–§14. Never apply migrations or delete recovery artifacts without resolving their state first.

### DB Backup မှ ပြန်ဆည်း

```bash
# Backup ဖိုင်များကြည့်
ls -lh /opt/realestate-backups/db-*.dump | tail -5

# DB အသစ်ဖန်တီးပြီး restore
sudo -u postgres dropdb realestate_db
sudo -u postgres createdb -O reapp realestate_db
pg_restore -U reapp -d realestate_db /opt/realestate-backups/db-2024-01-15.dump

# App restart
systemctl restart re-app@3001
```

### Uploads ပြန်ဆည်း

```bash
# Uploads backup မှ restore
rsync -a /opt/realestate-backups/uploads/ /opt/realestate/server/uploads/
```

### Full Server Restore (Server အသစ်တွင်)

```bash
# 1) setup.sh ဖြင့် server အသစ်တည်ဆောက်
sudo bash setup.sh --domain umtkrealestate.com --with-ssl

# 2) Backup မှ DB restore
pg_restore -U reapp -d realestate_db /opt/realestate-backups/db-LATEST.dump

# 3) Uploads restore
rsync -a /opt/realestate-backups/uploads/ /opt/realestate/server/uploads/

# 4) App restart
systemctl restart re-app@3001
```

---

## 🔒 Security Hardening (အကြံပြုချက်)

| အကြောင်းအရာ | လုပ်ဆောင်ရန် |
|---|---|
| **SSH Key-only Auth** | Password login ပိတ်: `/etc/ssh/sshd_config` ထဲ `PasswordAuthentication no` · `systemctl restart sshd` |
| **Fail2ban** | `apt install fail2ban` — SSH brute-force ကာကွယ် |
| **UFW Firewall** | `ufw allow 22,80,443/tcp && ufw enable` — port 3001 မဖွင့်ပါနှင့် |
| **Auto-updates** | `apt install unattended-upgrades` — security patches အလိုအလျောက် |
| **DB Password** | Default `<DB_PASSWORD>` ကို ပြောင်းပါ: `ALTER ROLE reapp WITH PASSWORD 'new-secure-password';` · `.env` ထဲပါ ပြောင်းပါ |
| **JWT_SECRET** | Default မသုံးပါနှင့် — random 64+ char သုံးပါ: `openssl rand -hex 48` |
| **Admin Password** | `admin123` ကို ချက်ချင်းပြောင်းပါ |

---

## 🔐 Protected backup credentials & host prerequisites (2026-12-24)

- **Supported host:** Ubuntu 24.04 LTS · PostgreSQL 16 · Node.js 24. `setup.sh`, `update.sh`, `rollback.sh` က version မ ကိုက်လျှင် fail-closed ရပ်သည်။
- **systemd only:** `re-app@3001` (primary 3001, user `re-app`) · `re-app@3002` disabled until `deploy/enable-instance2.sh` prerequisites pass. Base `re-app.service` မ ရှိ။
- **Backup credential files:** `/etc/umtk-realestate/backup.pgpass` (root:root 0600) နှင့် `/etc/umtk-realestate/backup.conf` (root:root 0600, non-secret). Runner `/usr/local/sbin/umtk-realestate-backup` က ownership/permission/symlink စစ်ပြီး မ မှန်လျှင် fail-closed ရပ်။
- **Cron:** `/etc/cron.d/realestate-backup` (root:root 0644) တွင် password/connection URL မ ပါ — runner ကိုသာ ခေါ်သည်။
- **Rotation:** `bash deploy/rotate-db-password.sh` (dry-run default) ဖြင့် rotate လုပ်ပါ; password ကို command line/log/cron config တွင် မ ထည့်ရ။ Fixed default DB password ကို ဖယ်ထားပြီး install က unique password ဖန်တီးသည်။
- **Multi-instance:** `re-app@3002` enable ရန် `REDIS_URL` + reachable Redis PING, `MULTI_INSTANCE=1` သို့ `RESTORE_REQUIRE_SHARED_STORAGE=1`, `SINGLE_INSTANCE` ပိတ်, absolute writable `UPLOAD_DIR`/`BACKUP_DIR`/`RESTORE_STAGING_ROOT`/`RESTORE_REPLACED_ROOT` လိုသည်။

## 📊 Disk Space Monitoring

Uploads (ဓာတ်ပုံ/ဗီဒီယို) ကြောင့် disk ပြည့်နိုင်သည်။ Monitor လုပ်ရန်:

```bash
# Disk usage စစ်
df -h /opt/realestate

# Uploads ဘယ်လောက်ကြီးလဲ
du -sh /opt/realestate/server/uploads/

# Auto-alert script (cron ထဲထည့်)
cat > /etc/cron.d/disk-alert <<'EOF'
0 */6 * * * root df -h /opt/realestate | awk 'NR==2 && int($5)>80{print "⚠️ Disk usage " $5 " on " $6}' | mail -s "Disk Alert" admin@umtkrealestate.com 2>/dev/null || true
EOF
```

> ⚠️ **Disk 80% ပြည့်လျှင်:** old uploads ဖျက် · backup ဖိုင်များရှင်း · DB vacuum: `VACUUM FULL realestate_db;`

---

## 🧾 Deploy-time Security Checklist (Audit #6 / #10)

> Audit Report ၏ Production Checklist အသုံးအနှုန်းများ — deploy လုပ်တိုင်း ဤစာရင်းအတိုင်း စစ်ပါ။
>
> ⚡ **SSH ဝင်ပြီး copy-paste လုပ်ရလွယ်သော command runbook** — [docs/Deploy-Runbook.md](docs/Deploy-Runbook.md) (#6/#10/#17 + one-shot summary script)

### #6 — Environment config (JWT_SECRET · DB_SSL · SITE_URL/SITE_URLS)

| Item | အခြေအနေ | စစ်/လုပ်ဆောင်ရန် |
|---|---|---|
| **JWT_SECRET** | ✅ setup.sh က အလိုအလျောက် generate လုပ်ပေးသည် (`openssl rand -hex 48`) — hand-check မလို | `grep '^JWT_SECRET=' server/.env` — 64-char hex ရှိမရှိ · server fail-fast (weak/missing → boot မ၀င်) |
| **SITE_URL / SITE_URLS** | ✅ `setup.sh --domain` က အလိုအလျောက် ရေးပေးသည် (`https://<domain>` + `www`) | `grep -E '^SITE_URL' server/.env` — CORS whitelist (M-7) · password-reset links · Telegram webhook တို့က အသုံးပြုသည် |
| **DB_SSL** | ☑️ z.com တွင် **မလို** — PostgreSQL က server တူ (local) | Cloud DB (Neon/Supabase/Render) သုံးမှ `DB_SSL=true` ထည့်ရမည် — local postgres တွင် `true` ထားလျှင် connection ပျက်မည် |
| **SETTINGS_ENCRYPTION_KEY** (M-5) | ⚠️ optional — မထားလျှင် settings secrets plaintext သိမ်း (boot warning ထွက်သည်) | ထည့်ရန် အကြံပြု: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` — တစ်ကြိမ် သုံးပြီးလျှင် key မပြောင်းပါနှင့် |
| **TURNSTILE keys** (M-11) | ⚠️ optional — မချိတ်ရသေးလျှင် register CAPTCHA ပိတ် (production boot warning ထွက်သည်) | Cloudflare Turnstile (free) → `TURNSTILE_SITE_KEY` + `TURNSTILE_SECRET_KEY` (server/.env) + `VITE_TURNSTILE_SITE_KEY` (client/.env) |

`.env` ကို setup.sh က တစ်ကြိမ်သာ ဖန်တီးသည် (`.env.example` မှ) · `update.sh` က `.env` ကို **မထိပါ** — custom values များ update တိုင်း ရှင်သန်သည်။

### #10 — HTTPS-only + HSTS (M-9)

| Item | အခြေအနေ | စစ်/လုပ်ဆောင်ရန် |
|---|---|---|
| **HTTP → HTTPS redirect** | ✅ `setup.sh --with-ssl` (certbot `--redirect`) က စီစဉ်ပေးသည် — nginx template မှာ မပါ (certbot က ထည့်သည်) | `curl -sI http://umtkrealestate.com | grep -i location` → `https://...` ပြန်ရမည် |
| **HSTS header** | ⚠️ helmet က secure request မှသာ `Strict-Transport-Security` ပြန်သည် — nginx နောက်ကွယ်မှာ **`TRUST_PROXY=true` မထားလျှင် header မထွက်** | 1) `server/.env` တွင် `TRUST_PROXY=true` ထည့် (nginx proxy ဖြစ်သောကြောင့် — rate-limit IP မှန်ရန်လည်း လို) · 2) `systemctl restart re-app@3001` · 3) `curl -skI https://umtkrealestate.com | grep -i strict` → `max-age` ပါရမည် |
| **TLS cert renew** | ✅ certbot auto-renewal timer (`--with-ssl` က ထည့်ပေး) | `systemctl list-timers \| grep certbot` · `sudo certbot renew --dry-run` |

> ℹ️ `TRUST_PROXY` ကို deploy တိုင်း ထည့်ရန် မမေ့ပါနှင့် — HSTS header + rate-limit IP counting နှစ်ခုလုံး ဤ flag ပေါ် မူတည်သည်။

## 🔧 ထပ်ဖြည့် Environment Variables

DEPLOYMENT.md ထဲမပါသေးသော `.env` options:

| Variable | ရှင်းလင်းချက် | Default |
|---|---|---|
| `SITE_URLS` | CORS whitelist ထဲ ထပ်ထည့်ရန် (comma-separated) — `www` · `staging` · etc. | *(ထည့်ရန် မလို)* |
| `REDIS_URL` | Multi-instance deploy တွင် rate limit counter များ Redis တွင် သိမ်းရန် | *(single instance မလို)* |
| `PDF_WARM` | `0` = server boot ချိန် Chrome warm-up ပိတ် (memory ချွေတရန်) · `1` = ဖွင့် (ပထမဆုံး PDF export မြန်ရန်) | `1` |
| `TRUST_PROXY` | Nginx/reverse proxy နောက်ကွယ်တွင် `true` — rate limit IP မှန်မှန်ရေတွက်ရန် **· HSTS header ထွက်ရန်လည်း လိုသည်** (helmet က secure request မှသာ ပြန်သည်) | `false` |
| `SETTINGS_ENCRYPTION_KEY` | 🔐 M-5 — settings-table secrets (smtp_pass/tg_token/mega_password/gemini_api_key/zip_password) AES-256-GCM စာဝှက် သိမ်းရန် — hex 64 chars · မထားလျှင် plaintext ဆက်သိမ်း (boot warning) | *(မထားရသေး)* |
| `TURNSTILE_SITE_KEY` / `TURNSTILE_SECRET_KEY` | 🔐 M-11 — public register CAPTCHA (Cloudflare Turnstile) — နှစ်ခုလုံး ချိတ်မှ ဖွင့်မည် · client မှာ `VITE_TURNSTILE_SITE_KEY` ပါ လိုသည် | *(မချိတ်ရသေး — ပိတ်)* |

---

## 📋 Quick Reference (အမြန်စစ်ရန်)

```bash
# App status
systemctl status re-app@3001 --no-pager       # active (running)?
curl -sk https://umtkrealestate.com/api/health   # {"ok":true}

# Logs
journalctl -u re-app@3001 -n 50 --no-pager           # recent logs
journalctl -u re-app@3001 -p err --no-pager                # errors only

# Restart
systemctl restart re-app@3001

# Disk
 df -h /opt/realestate               # disk usage
du -sh /opt/realestate/server/uploads/  # uploads size

# DB
psql -U reapp -d realestate_db -c "SELECT count(*) FROM properties;"  # record count

# Backup
ls -lh /opt/realestate-backups/db-*.dump | tail -5  # recent backups
```

---

## 🧯 အဖြစ်များသောအခက် (troubleshooting)

| ပြဿနာ | ဖြေရှင်းနည်း |
|---|---|
| Site 502 / down | `journalctl -u re-app@3001 -n 50 --no-pager` · `systemctl restart re-app@3001` · `curl http://localhost:3001/api/health` |
| `permission denied for schema public` | DB ပိုင်ရှင် မှားနေသည် — `ALTER DATABASE realestate_db OWNER TO reapp;` |
| nginx site မလာ | vhost ဖိုင်နာမည် `.conf` ဖြစ်ရမည် (`/etc/nginx/sites-enabled/realestate.conf`) · `nginx -t && systemctl reload nginx` |
| certbot က domain ကို 444 block ထည့်သည် | setup.sh ထဲမှာ auto-clean ပါပြီးသား — ကိုယ်တိုင်ဆိုလျှင် `default.conf` မှ certbot block ဖျက်ပါ |
| Update ပြီးမှ site က အဟောင်းပြ | browser cache ရှင်းပါ · static assets hashed ဖြစ်လို့ refresh လုပ်ရုံနဲ့ ရတတ်သည် |
| Disk space ပြည့် | `du -sh server/uploads/` · old uploads ဖျက် · backup ဖိုင်ရှင်း · `VACUUM FULL realestate_db;` |
| systemd app failed | `journalctl -u re-app@3001 -n 100 --no-pager` · `.env` ထဲ DB password / JWT_SECRET စစ် · `systemctl restart re-app@3001` |
| SSL certificate expired | `sudo certbot renew --dry-run` · `sudo certbot --nginx -d umtkrealestate.com -d www.umtkrealestate.com --redirect` |
| Memory ပြည့် (PDF export) | 2GB RAM server: swap ထည့်: `fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile` |
| PDF export က `Failed to launch the browser process: Code: 127 … libavahi-common.so.3 …` | Chrome system deps မရှိခြင်း — `apt-get install -y libavahi-common3 libavahi-client3 libnspr4 libatk1.0-0 libdrm2 libxkbcommon0` ပြီး `systemctl restart re-app@3001` · နောက် deploy များမှာ `deploy/install-chrome-deps.sh` (update.sh ထဲ ပါပြီး) က ကိုယ်တိုင် ပြင်ပေးမည် |
| DB connection refused | PostgreSQL ရပ်နေ: `systemctl status postgresql` · `systemctl start postgresql` |
| Port 3001 မရနိုင် | Process တစ်ခုခု သုံးနေ: `lsof -i :3001` · kill · `systemctl restart re-app@3001` |

---

## 🐍 Python Deploy Script (update-zcom.py)

Windows မှာ Python + paramiko ရှိလျှင် `deploy/update-zcom.py` ဖြင့် တစ်ခါတည်း deploy လုပ်နိုင်သည် — bundle ဆောက် · SFTP ပို့ · update.sh run · verify အကုန်ပါသည်။

```bash
# Password env var ဖြင့်
set RE_ROOT_PASSWORD=yourpassword
python deploy/update-zcom.py

# သို့မဟုတ် prompt မှာ ရိုက်ထည့်
python deploy/update-zcom.py

# Auto-commit uncommitted changes ပါ
python deploy/update-zcom.py --commit

# Verification ကျော်လွှား
python deploy/update-zcom.py --no-verify
```

> `paramiko` package လိုအပ်: `pip install paramiko`

---

## 🤖 Codebuff နှင့် အလုပ်လုပ်လျှင်

"**app update လုပ်ပေးပါ**" ဆိုရုံဖြင့် Codebuff က: bundle ဆောက် → scp → `update.sh` run → verify အကုန်လုပ်ပေးနိုင်သည် (SSH access ရှိလျှင်)။
