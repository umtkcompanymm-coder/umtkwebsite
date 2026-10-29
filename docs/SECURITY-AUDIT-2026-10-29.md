# 🔐 Cyber Security Audit — UMTK Real Estate

**ရက်စွဲ:** 2026-10-29 · **ပတ်ဝန်းကျင်:** `https://umtkrealestate.com` (Ubuntu 24.04 · Nginx · Node 3001 · PostgreSQL 16 · Redis)
**နည်းလမ်း:** ① ကုဒ် စစ်ဆေးမှု (server/src · client/src) ② live HTTPS probe (headers, auth, CORS, traversal, TLS) ③ server ပေါ်တွင် read-only စစ်ဆေးမှု (ssh/ports/firewall/DB/perms) ④ static security guard tests
**ပြောင်းလဲမှု မလုပ်ခဲ့ပါ** — ဤစာတမ်းသည် ရှာဖွေတွေ့ရှိချက် မှတ်တမ်းသာ။

---

## 1) အခြေအနေ အကျဉ်းချုပ်

| အဆင့် | အရေအတွက် | အဓိကအကြောင်း |
|---|---|---|
| 🔴 Critical | 2 → **0** | Root SSH password login · `.env` လူတိုင်း ဖတ်နိုင်ခြင်း — **နှစ်ခုလုံး ၂၀၂၆-၁၀-၂၉ တွင် ပိတ်ပြီး ✔** |
| 🟠 High | 6 → **1** | ✅ ပိတ်ပြီး — NODE_ENV · plaintext secrets · ufw · app root · patch ၁၉၆/auto-upgrade · **ကျန် — 2FA (H-5)** |
| 🟡 Medium | 7 → **6** | memory rate-limit · AI route throttle မရှိ · fail2ban jail ၁ ခုသာ · SPA soft-404 — ✅ **M-5 JWT rotate ပြီး (2026-10-29)** |
| 🟢 ကောင်းမွန် (သက်သေပါ) | 14 | CSP/HSTS · authz · ownership · upload · signed URL · SQL param · prompt guard |

**အရေးအကြီးဆုံး နှစ်ချက် — ပြင်ပြီး ✔** (1) root ကို password ဖြင့် SSH ဝင်ခြင်း (၂၄ နာရီ ၂,၄၆၆ ကြိမ် ကြိုးစားခံရ) → **key-only** ဖြစ်ပြီး password ငြင်းပယ် ✔၊ (2) `.env` (`JWT_SECRET` + DB password + encryption key) ကို local အကောင့်တိုင်း ဖတ်နိုင်ခြင်း → **600 root:root** ✔။ ကျန် High ၆ ခုကို အောက်တွင် ဆက်ဖတ်ပါ။

---

## 2) 🔴 Critical

### C-1 · Root ကို password ဖြင့် SSH ဝင်နိုင်ခြင်း — ✅ ပြင်ပြီး (2026-10-29)
**ပြင်ပြီး အတည်ပြုချက်**
```
sshd -T → permitrootlogin without-password · passwordauthentication no
/etc/ssh/sshd_config.d/99-umtk-hardening.conf  (drop-in · backup: sshd_config.bak-2026-10-29)
root / ubuntu → authorized_keys 1 key (ED25519)
password auth → Permission denied (publickey) ✔
pubkey auth  → ROOT_KEY_OK / UBUNTU_KEY_OK ✔
```
> ⚠️ ယခု ဝင်ရန် **`~/.ssh/id_ed25519` (ဤစက်ပေါ်)** ကို သုံးရမည်။ ထို private key ကို backup ယူထားပါ — ပျောက်လျှင် provider console (VNC) မှ ပြန်ဝင်ရမည်။

<details><summary>မူလ တွေ့ရှိချက် (မှတ်တမ်း)</summary>
**သက်သေ**
```
sshd -T → permitrootlogin yes · passwordauthentication yes · port 22
lastb (24h) → 2,466 failed · fail2ban sshd jail → total failed 37,596 · banned 5,302
root / ubuntu / postgres → authorized_keys 0 ခု (key auth လုံးဝ မရှိ)
```
**အန္တရာယ်** — root သည် uid 0 ဖြစ်ပြီး password ခန့်မှန်းမှု (credential stuffing / brute force) ကို fail2ban က ၅ ကြိမ်တွင် ပိတ်သော်လည်း — **password ကို chat/log/file တွင် ဖော်ပြခဲ့ဖူးသဖြင့်** ခိုးယူထားလျှင် ချက်ချင်း root ရသည်။ Botnet ၅,၃၀၂ IP ကို ban ပြီးသားဖြစ်ခြင်းက တိုက်ခိုက်မှု **တကယ်ရှိနေ**ကြောင်း ပြသည်။
**ပြင်ရန်**
```bash
# (ပြုလုပ်ပြီး) sshd_config.d/99-umtk-hardening.conf — PermitRootLogin prohibit-password · PasswordAuthentication no
# ပြန်ဖွင့်လိုလျှင်: rm /etc/ssh/sshd_config.d/99-umtk-hardening.conf && systemctl reload ssh
```
</details>
**ဆက်လုပ်သင့်** — `ubuntu` (sudo) ဖြင့်သာ ဝင်၍ root login ကို `no` လုပ်ခြင်း · SSH port ပြောင်း သို့မဟုတ် `ufw limit 22/tcp` · Tailscale/Cloudflare Tunnel ဖြင့် ၂၂ ကို ပိတ်။

### C-2 · `.env` ကို world-readable (`664`) — ✅ ပြင်ပြီး
```
stat -c '%a %U:%G' /opt/realestate/server/.env → 600 root:root ✔
app /api/health → 200 (ဖိုင်ကို ဆက်ဖတ်နိုင်ဆဲ ✔)
```
<details><summary>မူလ တွေ့ရှိချက် (မှတ်တမ်း)</summary>
**သက်သေ**
```
664 root:root /opt/realestate/server/.env      (dir 775)
ပါဝင်သည် — JWT_SECRET (96), SETTINGS_ENCRYPTION_KEY (64), DATABASE_URL (59)
```
**အန္တရာယ်** — `ubuntu`/`postgres` သို့မဟုတ် app ထဲမှ RCE ရသူ **မည်သူမဆို** JWT အတု ထုတ်နိုင်၊ secrets အားလုံး ဖြည်နိုင်၊ DB ကို တိုက်ရိုက် ဝင်နိုင်။ App က root ဖြစ်နေသဖြင့် ဤဖိုင်ကို ကာကွယ်ရေး အလွှာ တစ်ခုတည်းသာ ကျန်သည်။
**ပြင်ရန်**
```bash
chmod 600 /opt/realestate/server/.env   # ပြုလုပ်ပြီး
chmod 700 /opt/realestate/server        # ဆက်လုပ်ရန် — 775 → 750/700
```
</details>

---

## 3) 🟠 High

### H-7 · Puppeteer PDF export ကို `--no-sandbox` ဖြင့် ဖွင့်ထားခြင်း — ✅ ပြင်ပြီး (2026-10-29)
```
server/src/lib/pdf-html.js  LAUNCH_ARGS (မတိုင်မီ)
  '--no-sandbox' · '--disable-setuid-sandbox'      ← Chrome ၏ OS sandbox ကို ပိတ်ထား

ပြုလုပ်ချက်
  ① LAUNCH_ARGS မှ --no-sandbox / --disable-setuid-sandbox ဖယ် (--disable-dev-shm-usage သာ ကျန်)
  ② /opt/puppeteer-cache/.../chrome-linux64/chrome_sandbox → root:root 4755
  ③ /etc/apparmor.d/chrome-puppeteer  (userns, unconfined)
     → kernel.apparmor_restrict_unprivileged_userns=1 အောက်တွင် userns sandbox ရ
  ④ deploy/install-chrome-deps.sh — ②③ ကို အလိုအလျောက် လုပ်ပေး (server အသစ်/Chrome upgrade အတွက်)

အတည်ပြုချက် (re-app အဖြစ်, 2026-10-29)
  setpriv --reuid=re-app … node _pdftest.mjs  →  OK bytes = 33464 · magic = %PDF- · 1.2s
  launch error တွင် "No usable sandbox" ဖြစ်လျှင် fail-closed + တိတိကျကျ ညွှန်ပြသည့် error
  re-app.service restart → active · /api/health 200 · https://umtkrealestate.com 200
```

### H-1 · App က **root** အဖြစ် run နေခြင်း — ✅ ပြင်ပြီး (2026-10-29)
```systemd unit re-app.service → User=re-app (uid 997)
ps → re-app 997 /usr/bin/node src/index.js        (root process မရှိ)
ExecStart=/usr/bin/node src/index.js · WorkingDirectory=/opt/realestate/server
Environment=NODE_ENV=production HOME=/home/re-app PUPPETEER_CACHE_DIR=/opt/puppeteer-cache
enabled (boot တွင် အလိုအလျောက်) · Restart=always
Puppeteer: `/opt/puppeteer-cache` (re-app ပိုင်) — PDF generation ကို re-app အဖြစ် စမ်းပြီး ✔ (PDF_BYTES=6096)
```
**ဆက်စပ် ပြောင်းလဲမှုများ**
- `/opt/realestate` နှင့် `.env` (600) ကို `re-app:re-app` ပိုင်ပြောင်း
- PM2 (`pm2-root` / `pm2-re-app`) **ပိတ်** — supervisor အဖြစ် systemd သုံး
- [deploy/update.sh](deploy/update.sh) · [deploy/rollback.sh](deploy/rollback.sh) — systemd unit ရှိလျှင် `systemctl restart re-app` သုံး (မရှိလျှင် pm2 သို့ ပြန်ကျ) — server copy ပါ အပ်ဒိတ်လုပ်၍ `bash -n` စစ်ပြီး

<details><summary>မူလ တွေ့ရှိချက် (မှတ်တမ်း)</summary>
### H-1 · App က **root** အဖြစ် run နေသည်
```
pm2-root.service → re-app pid 1776725 → user root (uid 0)
```
Node process တွင် RCE တစ်ခု ရလျှင် server တစ်ခုလုံး root။ ထပ်ဆောင်း အန္တရာယ် — `server/src/lib/pdf-html.js` က runtime တွင် **`apt-get update && apt-get install -y`** ကို root ဖြင့် ခေါ်သည် (Chrome deps self-heal)၊ Puppeteer ကို **`--no-sandbox`** ဖြင့် ဖွင့်ထားသည်။
**ပြင်ရန် (ပြုလုပ်ပြီး)** — `useradd -r` → systemd `User=re-app` · self-heal apt-get သည် non-root ဖြစ်သဖြင့် အလိုအလျောက် ကျော်သွားသည် (`getuid() !== 0` guard) · `--no-sandbox` ကို H-7 (2026-10-29) တွင် ဖယ်ပြီ ✔
</details>

### H-2 · Security patches + auto-update — ✅ ပြင်ပြီး (2026-10-29)
```
apt-get upgrade → 235 packages set up · ကျန် 0
/etc/apt/apt.conf.d/20auto-upgrades → Update-Package-Lists "1" · Unattended-Upgrade "1" · Autoclean "7"
/etc/apt/apt.conf.d/51umtk-auto-upgrade.conf → Automatic-Reboot "false" · Remove-Unused-Kernel-Packages "true"
unattended-upgrades → enabled + active · next run: daily 06:54 UTC
✅ reboot ပြီး (2026-10-29 05:37Z) — ~၈၀ စက္ကန့်အတွင်း ပြန်တက် · reboot-required ဖိုင် မရှိတော့
   kernel 6.8.0-138-generic · uptime 0 · re-app active/enabled · nginx+postgresql active
   home/properties/admin/api-health → 200 · failed unit: (none — proftpd disabled ✔)
```
<details><summary>မူလ တွေ့ရှိချက် (မှတ်တမ်း)</summary>
### H-2 · Security patch ၁၉၆ ခု မတင်ရသေး · auto-update ပိတ်ထား
```
apt-get -s dist-upgrade → 245 upgradable (security pocket 196)
/etc/apt/apt.conf.d/20auto-upgrades → Update-Package-Lists "0" · Unattended-Upgrade "0"
kernel 6.8.0-138-generic · uptime 15 days · reboot-required: no
```
`unattended-upgrades.service` "active" ဟု ပြသော်လည်း **config က ပိတ်ထား**သဖြင့် အလုပ်မလုပ်ပါ။
**ပြင်ရန် (ပြုလုပ်ပြီး)**
```bash
cat >/etc/apt/apt.conf.d/20auto-upgrades <<'EOF'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
EOF
apt-get update && apt-get -y upgrade
```
</details>

### H-3 · `NODE_ENV` မသတ်မှတ်ထားခြင်း — ✅ ပြင်ပြီး (2026-10-29)
```
/opt/realestate/server/.env  →  NODE_ENV=production   (mode 600 · backup .env.bak-20261029)
pm2 restart re-app --update-env
/api/health → corsOrigins: 4 → 2   (dev origin ၂ ခု ဖယ်သွား ✔)
Origin: http://localhost:5173      → ACAO မပြန် ✔
Origin: http://127.0.0.1:5173      → ACAO မပြန် ✔
Origin: https://umtkrealestate.com → ACAO ပြန် ✔
Origin: https://evil.example       → ACAO မပြန် ✔
site / → 200 · /api/public/settings → 200 · boot log တွင် error မရှိ ✔
```
> NODE_ENV ကို app ကိုယ်တိုင် (lib/loadEnv.js) က ဖတ်သဖြင့် `pm2 env` တွင် မပါပါ — သက်သေမှာ `corsOrigins: 2` နှင့် အထက်ပါ CORS အပြုအမူ ဖြစ်သည်။

<details><summary>မူလ တွေ့ရှိချက် (မှတ်တမ်း)</summary>
### H-3 · `NODE_ENV` မသတ်မှတ်ထား — production တွင် dev သတိပေးချက်များ ပျောက်နေသည်
**သက်သေ (live)**
```
GET /api/health → {"rateLimit":"memory","corsOrigins":4}
curl -H 'Origin: http://localhost:5173' → Access-Control-Allow-Origin: http://localhost:5173   ← dev origin ကို prod က လက်ခံ
runtime env → NODE_ENV absent
```
**အန္တရာယ်**
- CORS whitelist ထဲ `http://localhost:5173`, `127.0.0.1:5173` ပါလာ — user စက်ပေါ်တွင် run သော စာမျက်နှာက API ခေါ်နိုင် (SameSite=Lax + CSRF က တားသဖြင့် တိုက်ရိုက် session ခိုးမရသော်လည်း မလိုအပ်သော အတွင်းပေါက်)။
- `CSRF_DISABLED=1` · `SKIP_RATE_LIMITS=1` · `AUTO_SETUP=true` · `OTP_DEV_ECHO=1` တို့၏ **production fail-fast ကာကွယ်မှု အားလုံး အလုပ်မလုပ်** — မှားဖွင့်မိလျှင် server က ရပ်မည့်အစား ဆက်လည်ပတ်မည်။
**ပြင်ရန် (ပြုလုပ်ပြီး)**
```bash
grep -q '^NODE_ENV=' /opt/realestate/server/.env || echo 'NODE_ENV=production' >> /opt/realestate/server/.env
pm2 restart re-app --update-env
```
</details>

### H-4 · DB ထဲ secret ၂ ခု **plaintext** — ✅ ပြင်ပြီး
```
အရင် → smtp_pass PLAINTEXT · tg_webhook_secret PLAINTEXT
ယခု  → 4/4 encrypted (smtp_pass · tg_webhook_secret · tg_token · mega_password)
boot log → decrypt error 0 · telegram webhook "secret set" ဖြင့် ပြန် register ✔ (decrypt အလုပ်လုပ်ကြောင်း လက်တွေ့ သက်သေ)
backup → /root/settings-secrets-backup-20261029.sql (mode 600 — စစ်ပြီးလျှင် ဖျက်ပါ)
```
<details><summary>မူလ တွေ့ရှိချက် (မှတ်တမ်း)</summary>
### H-4 · DB ထဲ secret ၂ ခု **plaintext**
```
smtp_pass → PLAINTEXT      tg_webhook_secret → PLAINTEXT
tg_token / mega_password → encrypted
```
Boot log တွင်လည်း `🚨🟡 [SECURITY] settings ထဲ plaintext အဖြစ် ကျန်နေသော secret 2 ခု` ဟု ထပ်ခါထပ်ခါ ရေးနေသည်။ DB dump/backup ပေါက်ကြားလျှင် SMTP password နှင့် Telegram webhook secret ပေါ်မည်။
**ပြင်ရန် (ပြုလုပ်ပြီး)**
```bash
cd /opt/realestate/server && npm run secrets:encrypt -- --apply
```
</details>

### H-5 · မည်သည့်အကောင့်တွင်မှ Authenticator 2FA မရှိ
```
otp_enabled = 1 (စနစ်တစ်ခုလုံး)
admin: totp=0/10 · superadmin: totp=0/1 · agent: totp=0/1
```
OTP သည် email/Telegram ပေါ် မှီခိုသည်။ SMTP/Telegram ချိတ်ဆက်မှု ပျက်လျှင် **trusted-IP fallback** က OTP ကို ကျော်ခွင့်ပြုသည် (လက်ရှိ trusted IP မသတ်မှတ်ထား — ကောင်း)။
**ပြင်ရန်** — superadmin အကောင့်မှ Authenticator (TOTP) ဖွင့် + backup code ကို ပုံနှိပ် သိမ်း · ထို့နောက် admin ၁၀ ခုကို တစ်ခုချင်း ဖွင့်။

### H-6 · Firewall (ufw) တွင် မလိုအပ်သော အကွက်ကြီးများ ပွင့်နေ — ✅ ရှင်းပြီး
```
ufw status → 22/tcp · 80/tcp · 443 · 443/udp (QUIC) သာ ကျန် ✔
ဖျက်လိုက်သည် → 3389/tcp (RDP) · 20:21/tcp (FTP) · 49152:65534/tcp · 8433:8443/tcp
```
<details><summary>မူလ တွေ့ရှိချက် (မှတ်တမ်း)</summary>
### H-6 · Firewall (ufw) တွင် မလိုအပ်သော အကွက်ကြီးများ ပွင့်နေ
```
ufw allow 22, 80, 443, 443/udp, 8433:8443/tcp, 20:21/tcp, 49152:65534/tcp, 3389/tcp
listener မရှိ — 3389 (RDP), 21 (FTP), 8433-8443, 49152-65534
```
လက်ရှိ listener မရှိသဖြင့် အသုံးမခံရသေးသော်လည်း ဝန်ဆောင်မှုတစ်ခု မတော်တဆ ပေါ်လာလျှင် (သို့) အနာဂတ် install တစ်ခုက bind လုပ်လျှင် တိုက်ရိုက် ထိတွေ့မည်။ Port 3001 ကို ufw က ပိတ်ထားသဖြင့် (ပြင်ပ probe → timeout ✔) app ကို nginx မှသာ ဝင်နိုင်သည်။
**ပြင်ရန် (ပြုလုပ်ပြီး)**
```bash
ufw delete allow 3389/tcp; ufw delete allow 20:21/tcp
ufw delete allow 49152:65534/tcp; ufw delete allow 8433:8443/tcp
```
</details>

---

## 4) 🟡 Medium

| # | ပြဿနာ | သက်သေ | အကြံပြုချက် |
|---|---|---|---|
| M-1 | Rate-limit store = **memory** | `/api/health` → `"rateLimit":"memory"`, `REDIS_URL` မပါ | restart တိုင်း counter ပျောက် · instance ၂ ခုဆို မျှမည် မဟုတ် → Redis ချိတ် |
| M-2 | Auth ရပြီးသား API တွင် global throttle မရှိ (`/api/auth`, `/api/public` သာ ရှိ) | `grep -l "rateLimit(" routes/` → ၂ ဖိုင် | `/api/ai/*` (LLM cost) နှင့် `/api/reports/*` အတွက် per-user limit |
| M-3 | မသိသော path အားလုံး **index.html + 200** | `/.env`, `/.git/config`, `/package.json` → 200 `text/html` 157KB (ဖိုင်တကယ် မပေါက် ✔) | API 404 ကို JSON ဖြင့် ပြန် · SPA fallback ကို `/app/*` သာ ကန့်သတ် (soft-404 လျော့) |
| M-4 | fail2ban jail **sshd တစ်ခုတည်း** | `jail.d/` → `[sshd]` သာ | app login fail ၄၂၉ များအတွက် `nginx` / log-based jail ထည့် (defense-in-depth) |
| M-5 | **F-01 `JWT_SECRET` rotate — ✅ ပြီး (2026-10-29)** | `server/.env` တွင် 48-byte hex အသစ် · `user_sessions` = 0 · အဟောင်း cookie/token → `user=null` ✔ · login အသစ် 200 ✔ · `.env` 600 re-app:re-app | runbook — [F01-Leaked-JWT-Runbook.md](F01-Leaked-JWT-Runbook.md) Phase 2 ✅ · **admin password `admin123` ဖြစ်နေသေးလား စစ်ရန် ကျန်** |
| M-6 | Production တွင် **GUI (lightdm)** run နေ | `systemctl is-active lightdm` → active | `systemctl disable --now lightdm` (server တွင် မလိုအပ်) |
| M-7 | Journal ၄၉၃MB · `.env` backup မရှိ | `journalctl --disk-usage` | `journalctl --vacuum-size=200M` + `.env` ကို လုံခြုံသော နေရာ backup |

**npm audit (server) — ✅ 0 vulnerability (2026-10-29 · M-7 ပိတ်ပြီ)**
```
မတိုင်မီ → 6 high / 2 moderate      ယခု → 0
  body-parser <=1.20.8   → 1.20.9      (express 4.22.3 ဖြင့်)
  express 4.22.2         → 4.22.3
  qs 6.16.0 (override)   → 6.17.1
  puppeteer 25.5         → 25.16.0     (chromium-bidi)
  nodemailer 9.1         → 10.3.0      (major)
  zod 3.25               → 4.6.7       (major · root + server)
```
စစ်ဆေးချက် — non-DB server test suite **404/404 ✔** · zod 4 ဖြင့် `shared/schemas.js` (မြန်မာ error message · `.catch` fallback) ✔ ·
`nodemailer` jsonTransport sendMail ✔ · deploy ပြီးနောက် boot `/api/health` **200** · live site **200** ·
PDF export **20,160 bytes · 1.4s · Chrome 156.0.8078.47** (sandbox ဖွင့် · re-app user) ✔ · live API validation `POST /api/public/inquiries` (မမှန်သော payload) → **400 + မြန်မာ error** ✔

---

## 5) 🟢 စစ်ပြီး **ကောင်းမွန်** ကြောင်း သက်သေနှင့်

| နယ်ပယ် | စစ်ဆေးချက် | ရလဒ် |
|---|---|---|
| Security headers | live HTTPS response | CSP · HSTS (1 နှစ်, includeSubDomains) · COOP · CORP · nosniff · X-Frame-Options · Referrer-Policy · `script-src-attr 'none'` ✔ |
| TLS | `--tlsv1.1` → handshake fail · `--tlsv1.2` → 200 | TLS 1.2/1.3 သာ · cert ၇၇ ရက် ကျန် · `server_tokens off` ✔ |
| AuthZ | `/api/system`, `/api/security/overview`, `/api/admin/users`, `/api/backup/list`, `/api/reports/summary` | အားလုံး **401** ✔ |
| Ownership (IDOR) | `agent.js` — `ownProperty()` က `id + owner_user_id` · media/clients/transactions route များ scope ✔ | တခြားသူ listing ကို 404 ✔ |
| Document access | `/uploads/document/*` | staff perm သို့မဟုတ် ပိုင်ရှင် · HMAC signed URL ၅ မိနစ် (`timingSafeEqual`) ✔ |
| Path traversal | `/uploads/document/../../etc/passwd` (`--path-as-is`) နှင့် `..%2f` | **404** ✔ |
| SQL injection | dynamic SQL အားလုံး | whitelist (`SORTS`, `TABLES`) + `$n` parameter သာ · ORDER BY user input မပါ ✔ |
| Public settings | `/api/settings` (unauth) | key ၄၂ ခု — pass/token/secret/api_key **တစ်ခုမှ မပါ** ✔ |
| Secrets masking | settings.js | Super Admin သာ masked preview · non-superadmin `''` + `tg_token_set` ✔ |
| Upload | extension whitelist + **magic byte** စစ် + per-kind cap + `nosniff`/`attachment` | svg/html/js ပိတ် ✔ |
| Password hash | DB | hash အားနည်း/ဗလာ **0** (bcrypt) ✔ |
| 2FA / OTP logic | `auth.js` | OTP echo ကို `OTP_DEV_ECHO=1` နှင့် non-prod နှစ်ခုလုံး လိုအပ် (ချိတ်မထား ✔) · brute-force lock + audit log ✔ |
| AI (prompt injection) | `chatRag.js` | context whitelist (`INFO_KEYS`) · secret မပါ · ၄,၀၀၀ char cap · system prompt တွင် "internal မပြ" · public `/ai/search` rate-limited ✔ |
| SSRF | `maps.js` | Google ဒိုမိန်း whitelist · `redirect: manual` · hop ၁၀ · body မပြန် ✔ |
| CSRF / cookies | `csrf.js` · `cookies.js` | double-submit · login တွင် token rotate · session `httpOnly` `Secure` `SameSite=Lax` · JWT ကို localStorage မထည့် ✔ |
| Session revoke | `auth.js` | password change/reset → `user_sessions` + `device_tokens` အကုန် ဖျက် · idle ၁၂ နာရီ ✔ |
| Frontend XSS | `grep dangerouslySetInnerHTML` | **0** နေရာ ✔ |
| Static guard tests | `node --test` (၅ ဖိုင်) | **26/26 pass** — permissions-sync · secretCrypto · secret-leak-guard · ai-guard · csp-geocoder ✔ |
| DB exposure | `ss -tlnp` · `pg_hba.conf` | Postgres/Redis `127.0.0.1` သာ · TCP က `scram-sha-256` ✔ |
| Mail | postfix | `inet_interfaces = loopback-only` · 25/tcp localhost သာ ✔ |

---

## 6) လုပ်သင့်သည့် အစီအစဉ်

**✅ ပြီးသွားပြီ (2026-10-29)**
- ~~`chmod 600 .env`~~ — C-2 ✔
- ~~SSH key + password login ပိတ်~~ — C-1 ✔ (key-only · verified)
- ~~`NODE_ENV=production`~~ — H-3 ✔ · ~~plaintext secrets encrypt~~ — H-4 ✔ · ~~ufw ရှင်း~~ — H-6 ✔

- ~~`apt-get upgrade` + auto-upgrade~~ — H-2 ✔ · ~~app ကို non-root user~~ — H-1 ✔

- ~~Puppeteer `--no-sandbox` ဖယ်၍ PDF export စမ်း~~ — ✅ H-7 (2026-10-29 အောက်တွင်)

- ~~proftpd (FTP server) ကျိုးနေမှု~~ — ✅ ပိတ်ပြီ (2026-10-29 · L-9)

### L-9 · proftpd — ကျိုးနေသည့် FTP service (✅ ပိတ်ပြီ — 2026-10-29)

```
fatal: error processing configuration file '/etc/proftpd/proftpd.conf'
① /etc/proftpd/proftpd.conf အဆုံးသတ်သည် လိုင်း 215 တွင် ဖြတ်ထားသည် —
   ဖိုင်အဆုံး = "DefaultRoot ~ ftp-user" (newline မပါ · လက်ဖြင့် တည်းဖြတ်ရင်း ပျက်ခဲ့)
   → "warning: handling possibly truncated configuration data at line 215"
② "unable to determine IP address of 'umtk-server'" → "no valid servers configured"
   (hostname umtk-server ကို /etc/hosts တွင် မသတ်မှတ် → resolve မရ)
ယခင် boot (04:34) တွင်လည်း ကျရှုံးပြီးသား — reboot ကြောင့် မဟုတ်ပါ
```

အသုံးမပြုကြောင်း သက်သေ — ufw တွင် 21/tcp မဖွင့် · `/var/log/auth.log` တွင် ftp မှတ်တမ်း 0 ·
`/var/log/proftpd/*.log` 0 byte · `ftp-user` အကောင့် မရှိ · ကုဒ်/deploy တွင် FTP မသုံး

ပြုလုပ်ချက် —
```
systemctl disable proftpd   → disabled  (multi-user.target.wants မှ ဖယ်ပြီး)
systemctl stop proftpd      → inactive
systemctl reset-failed      → failed unit စာရင်း ဗလာ
```
package ကို မဖျက်ထား — လိုအပ်လာလျှင် config ကို အရင်ပြင်ပြီး `systemctl enable --now proftpd`။

**ကျန် — ဒီတစ်ပတ်**
1. Superadmin Authenticator 2FA ဖွင့် — H-5 · admin ၁၀ ခု တစ်ခုချင်း
2. ~~kernel reboot~~ — ✅ ပြီး (2026-10-29) · ~၈၀ စက္ကန့် downtime
3. ~~Puppeteer `--no-sandbox` ဖယ်၍ PDF export ပြန်စမ်း~~ — ✅ H-7 ပြီး

**ဒီလ**
9. ~~`JWT_SECRET` rotate (F-01 Phase 2)~~ — ✅ ပြီး (2026-10-29) · ကျန် — admin password မပြောင်းရသေး
10. ~~npm dependency patch (high ၆ ခု)~~ — ✅ ပြီး (2026-10-29 · `npm audit` = 0)
11. Redis ချိတ်၍ rate-limit ကို မျှဝေ — M-1 · `/api/ai/*` throttle — M-2

---

## 7) မစစ်နိုင်ခဲ့သည့် အချက်များ (ကန့်သတ်ချက်)

- **Authenticated UI flow** — admin/superadmin အကောင့်ဖြင့် login ဝင်၍ မစမ်းခဲ့ပါ (credential မသုံး)။ Super Admin Security tab ၏ UI အပြုအမူ ကို ကုဒ်ဖြင့်သာ စစ်သည်။
- **Brute-force / lockout စမ်းသပ်မှု** — production တွင် တမင်မှားဝင်ခြင်း မလုပ်ခဲ့ပါ (ကိုယ့် IP ကို lock/ban ဖြစ်စေနိုင်)။ ကုဒ်နှင့် unit test ဖြင့်သာ အတည်ပြု။
- **DAST / fuzzing** (ZAP/Burp) မလုပ်ခဲ့ပါ · ၎င်းကို staging တွင် လုပ်သင့်သည်။
- Client bundle တွင် source map ပါ/မပါ ကို build အလိုက် မစစ်ရသေး။
