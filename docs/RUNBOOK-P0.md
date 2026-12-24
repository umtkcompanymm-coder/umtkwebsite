# RUNBOOK — P0 သုံးခု (Restore Drill · Uptime Monitor · `cloud_auto_*` စစ်)

> **အခြေအနေ — 2026-11-30 တွင် P0-1 (restore drill) · P0-3 (crash/restart) · P0-4 (`cloud_auto_*`) · P0-5 (traffic alert) ကို production ပေါ် တကယ် run ပြီး။**
> **P0-2 (ပြင်ပ UptimeRobot) ကို မ လုပ်ရသေး** — အကောင့်/အီးမေးလ် လိုသဖြင့် လူက ဖွင့်ရမည် (§၂.၂)။
> **2026-11-30 ထပ်တိုး** — **R4 ✅** DB password rotate + cron credential → `/root/.pgpass` (§၄.၅.၂) · **R2 ✅ (component)** host failover drill — fresh cluster + restore **6s** + boot **17s** = **31s** (§၄.၅.၁) · R1/R3 က ပြင်ပ အကောင့်/key လို (§၂.၂ · `deploy/enable-turnstile.sh`)。
> ရည်ရွယ်ချက် — production ကို မထိဘဲ (သို့) ထိနည်း သိသိသာသာ ကန့်သတ်ပြီး P0 သုံးခုကို အဆင့်လိုက် လုပ်နိုင်ရန်။
> ရင်းမြစ် — `docs/ARCHITECTURE-REVIEW.md` §၅ P0 ဇယား (S3 · S5 · S7)။

---

## ၀. အတူတူ အခြေခံ

### ၀.၁ ပတ်ဝန်းကျင် (စစ်ဆေးပြီးသား အချက်များ)

| အချက် | တန်ဖိုး |
|---|---|
| Host | `root@118.27.151.191` (key auth) · `umtkrealestate.com` |
| App | `/opt/realestate` · Node 20.20.2 · port **3001** · systemd **`re-app.service`** (user `re-app`) |
| Resource | 2 vCPU · RAM 3.9 GB · disk 15G/48G used · PostgreSQL local (20 MB · 52 table · 148 index) |
| Health | `http://127.0.0.1:3001/api/health` → `{ ok, time, rateLimit, cpu, corsOrigins }` |
| Local backup cron | `/etc/cron.d/realestate-backup` → နေ့စဉ် **02:30** `pg_dump -F c` + `rsync` uploads → `/opt/realestate-backups` (14 ရက် ထိန်း) |
| Restore point (deploy/rollback) | `/opt/realestate-backups/deploy/<stamp>_<sha>/` (`db.dump` · `uploads/` · `meta.txt`) · `KEEP=2` · တစ်ခုလျှင် ~450–800 MB |
| App-level backup | Admin → Backup page · JSON **နှင့်** full ZIP (DB + media · AES admin password · `settings.zip_password`) · cloud (Telegram / MEGA) · restore UI **upload ≤ 1 GB** |
| Cloud auto | `settings.cloud_auto_enabled` (default `0`) · `cloud_auto_hours` (default `24`) · `cloud_status` (JSON ရလဒ်) · scheduler `rescheduleCloudAutoBackup()` — ဖွင့်ထားလျှင် restart ပြီး **၅ မိနစ်**အကြာ ပထမဆုံး run |
| Uptime script | `scripts/health-monitor.js` (loop · log သာ · alert မ ပို့) — **တပ်မထားရသေး** |

### ၀.၂ ရှိပြီးသား အစိတ်အပိုင်း — ဘယ်ဟာကို ဘယ်လို သုံးမည်

| လိုအပ်ချက် | ရှိပြီးသား | ဤ runbook တွင် |
|---|---|---|
| DB dump | cron `pg_dump -F c` (နေ့စဉ်) · deploy snapshot `db.dump` | နှစ်မျိုးလုံး စမ်းရန် |
| Media | cron `rsync uploads/` · snapshot `uploads/` (hardlink) · ZIP ထဲ | snapshot ကို အဓိက |
| Restore လမ်း | `rollback.sh --with-db [--with-uploads]` (prod ကို ပြန်တင်) · Admin UI restore (JSON/ZIP) | **drill တွင် prod ကို မ ပြန်တင်** — သီးသန့် DB သာ |
| Health | `/api/health` (200 + JSON) | monitor ၂ လွှာ |
| Alert လမ်းကြော | Telegram bot (settings `tg_token`/`tg_chat_id`) | ပြင်ပ monitor + watchdog အတွက် ပြန်သုံး |

### ၀.၃ လုပ်တိုင်း လိုက်နာရန် စည်းမျဉ်း ၇ ချက်

1. **prod DB ကို drill အတွက် မ ပြန်တင်** — သီးသန့် DB အမည် (`drill_restore`) သာ။
2. ဤ runbook ၏ command များသည် **root shell** (sudo) ဖြစ်သည် — run မတိုင်မီ `date -u` ကို log ထဲ ထည့်ပါ။
3. **secret မ ပြ** — token / password / `mega_password` ကို terminal သို့ log ထဲ မ print ရ (mask သာ)။
4. Drill အတွင်း app instance အသစ် run လျှင် **port 3101** · **သီးသန့် app copy** (`/tmp/drill-app`) — prod `re-app.service` ကို မ ထိ။
5. Disk ~1 GB လွတ်ရမည် (`df -h /`); snapshot တစ်ခု ကူးယူလျှင် ~800 MB တိုးမည်။
6. ပြီးတိုင်း ဖန်တီးထားသော DB / copy / temp ဖိုင် **အားလုံး ဖျက်**ပြီး ဖျက်ကြောင်း မှတ်တမ်းတင်ပါ။
7. ရလဒ်ကို §၀.၄ ပုံစံဖြင့် **ချက်ချင်း** ရေးပါ (မှတ်ဉာဏ်ဖြင့် နောက်မှ မ ရေးရ)။

### ၀.၄ အထောက်အထား မှတ်တမ်း ပုံစံ (drill တစ်ခုလျှင် တစ်တန်း)

| ရက် (UTC) | artifact | အရွယ် | restore အချိန် | table/index | row count | media | login smoke | ရလဒ် |
|---|---|---|---|---|---|---|---|---|
| **2026-11-30** | `db-20261130-023001.dump.gz` | 4.7 MB (dump 4.9 MB) | **1.75 s** (local PG17 · `-j 2`) + boot **24.2 s** = **25.97 s** | **52 / 148** (`pg_indexes`) | **52/52 table တိတိ ကိုက်** (`pg_stat_user_tables`) | backup 96 / prod 99 (3 ဖိုင် = 02:30 နောက်ပိုင်း တင်) · `/uploads` smoke 200 | **port 3101 smoke ✅** — health · listing 12 · media · `/` 200; login flow (OTP) မ စမ်းရ · key decrypt ✅ (`tg_token` · `mega_password`) | **PASS** (DB+app component; host-level မ ပါ) | _YYYY-MM-DD_ | _db-YYYY-MM-DD.dump_ | _MB_ | _s_ | _52 / 148_ | _ကိုက် / မ ကိုက်_ | _ဖိုင် N_ | _OK / FAIL_ | _PASS / FAIL_ |

---

## ၁. P0-1 — Restore Drill (backup တကယ် ပြန်တင်၍ ရ/မ ရ စမ်း)

### ၁.၁ ပန်းတိုင် / RTO / RPO

**ပန်းတိုင်** — "backup ရှိသည်" ဆိုသည်ကို မယုံဘဲ **တကယ် ပြန်တင်၍ app တက်**ကြောင်း ပြရန်။
**RTO ပန်းတိုင် ≤ ၆၀ မိနစ်** · **RPO ≤ ၂၄ နာရီ** (နေ့စဉ် 02:30 dump; deploy snapshot ရှိလျှင် ပိုကောင်း)။

> **2026-11-30 တိုင်းတာချက် (isolated drill · port 3101)** — restore **1.75 စက္ကန့်** · app boot → `/api/health` 200 **24.2 စက္ကန့်** · စုစုပေါင်း **25.97 စက္ကန့်** · RPO = dump age **၂ နာရီ ၃၀ မိနစ်** (02:30 dump → 05:00 drill)။
> Smoke — `/api/health` 200 · `/api/public/properties?limit=12` 200 (26 KB) · `/uploads/…webp` 200 (image/webp) · `/` 200 (192 KB)။
> ⚠️ ဤသည် **DB + app component RTO** သာ — VPS အသစ် provision + code deploy + DNS ပါ host-level RTO (၃၀–၆၀ မိနစ်) ကို မ တိုင်းရ။

### ၁.၂ အဆင့် ၀ — ကြိုတင် စစ်ဆေး (read-only · ၅ မိနစ်)

```bash
date -u
df -h /                                  # ≥ 1 GB လွတ်ရမည်
free -m                                  # drill အတွက် ~400 MB လွတ်ရမည်
systemctl is-active re-app postgresql nginx
psql --version                           # drill host ၏ PG version (prod နှင့် တူ/ပိုသစ် ဖြစ်ရမည်)
curl -fsS http://127.0.0.1:3001/api/health | head -c 200; echo
ls -lh /opt/realestate-backups/ | tail -5
ls -1 /opt/realestate-backups/deploy/ 2>/dev/null | tail -3
```

မှတ်ရန် — `SHOW server_version;` ကို prod DB တွင် ဖတ်၍ drill host ၏ PG version နှင့် ယှဉ်ပါ (မတူလျှင် docker `postgres:<version>` သုံး)။

### ၁.၃ အဆင့် ၁ — artifact ရွေး (၂ မျိုး အနက် တစ်ခု၊ နှစ်ခုလုံး စမ်းလျှင် ပိုကောင်း)

```bash
# (A) နေ့စဉ် cron dump — နောက်ဆုံး
DUMP="$(ls -t /opt/realestate-backups/db-*.dump | head -1)"; echo "$DUMP"
stat -c '%y %s bytes' "$DUMP"

# (B) deploy snapshot (code+DB+media တွဲ)
SNAP="$(ls -1d /opt/realestate-backups/deploy/*/ | tail -1)"; echo "$SNAP"
cat "$SNAP/meta.txt" | head -20
```

ရွေးချယ်မှု စည်းမျဉ်း — DB ပြန်တင်ခြင်းကို စမ်းလျှင် (A) က လုံလောက်သည်; **code rollback ပါ** စမ်းလျှင် (B)။

### ၁.၄ အဆင့် ၂ — Integrity (prod ပေါ် read-only · ၂ မိနစ်)

```bash
pg_restore -l "$DUMP" | head -5
pg_restore -l "$DUMP" | grep -c 'TABLE DATA'          # ဇယား အရေအတွက် ≈ 52
pg_restore -l "$DUMP" | grep -c 'INDEX'               # ≈ 148
sha256sum "$DUMP" | tee /tmp/drill-dump.sha256
```

မျှော်မှန်း — `TABLE DATA` ၅၀±၃ · ဖိုင် အရွယ် 15–40 MB (DB 20 MB)။ `pg_restore -l` ကျလျှင် ထို artifact ကို **ချက်ချင်း FAIL** ဟု မှတ်ပြီး နောက်တစ်ခု ရွေးပါ (ဤအဆင့်က ကျခြင်းသည် အလွန်ဆိုးသည့် လက္ခဏာ)။

### ၁.၅ အဆင့် ၃ — Isolated restore (သီးသန့် DB · ၁၀–၂၀ မိနစ်)

```bash
DRILL=drill_restore
sudo -u postgres psql -tAc "SELECT 1 FROM pg_database WHERE datname='$DRILL'" | grep -q 1 && \
  sudo -u postgres dropdb "$DRILL"          # ယခင် drill ကျန်ရှိလျှင် ရှင်းရန်
sudo -u postgres createdb "$DRILL"
/usr/bin/time -f 'RESTORE_SECONDS=%e' \
  sudo -u postgres pg_restore -d "$DRILL" --no-owner --no-privileges -j 2 "$DUMP" \
  2> /tmp/drill-restore.err | tail -3
echo "exit=$?"; grep -c 'error:' /tmp/drill-restore.err || true
```

မှတ်ရန် —
- `RESTORE_SECONDS` ကို §၀.၄ ဇယားထဲ ရေးပါ (ဤသည်က RTO ၏ အဓိက တိုင်းတာချက်)။
- `error:` အနည်းငယ် (extension / role မရှိ) သည် ပုံမှန် ဖြစ်နိုင်သည် — သို့သော် **`TABLE DATA` error များ** ရှိလျှင် FAIL။
- Snapshot (B) ကို စမ်းလျှင် `"$SNAP/db.dump"` ကို သုံး; uploads ကို သီးသန့် နေရာသို့ ကူး:

```bash
sudo mkdir -p /tmp/drill-uploads && sudo rsync -a --delete "$SNAP/uploads/" /tmp/drill-uploads/
find /tmp/drill-uploads -type f | wc -l
```

### ၁.၆ အဆင့် ၄ — ဒေတာ တိုက်စစ် (၅ မိနစ်)

```bash
# schema အရေအတွက်
sudo -u postgres psql -d "$DRILL" -tAc \
  "SELECT count(*) FROM information_schema.tables WHERE table_schema='public';"      # ≈ 52
sudo -u postgres psql -d "$DRILL" -tAc \
  "SELECT count(*) FROM pg_indexes WHERE schemaname='public';"                        # ≈ 148

# ဇယား တစ်ခုချင်း row အရေအတွက် (အကြီးဆုံး ၁၅) — prod နှင့် ယှဉ်ရန်
sudo -u postgres psql -d "$DRILL" -c \
  "SELECT relname, n_live_tup FROM pg_stat_user_tables ORDER BY n_live_tup DESC LIMIT 15;" \
  > /tmp/drill-counts.txt
sudo -u postgres psql -d realestate_db -c \
  "SELECT relname, n_live_tup FROM pg_stat_user_tables ORDER BY n_live_tup DESC LIMIT 15;" \
  > /tmp/prod-counts.txt
diff /tmp/drill-counts.txt /tmp/prod-counts.txt | head -20 || true
```

မျှော်မှန်း — ကွာဟမှု ၀ (dump သည် နေ့စဉ် 02:30 ဖြစ်၍ ယနေ့ ရေးထားသည့် row အနည်းငယ် ကွာနိုင်သည် — **အကြောင်းရင်း ရှင်းပြနိုင်လျှင်** PASS၊ မရှင်းလျှင် FAIL)။

အရေးကြီး စစ်ချက် — **`settings` ဇယားထဲက secret များ ဖတ်၍ ရ/မ ရ** (SETTINGS_ENCRYPTION_KEY backup ရှိ/မရှိ ကို ဤကြောင့် သိသည်):

```bash
sudo -u postgres psql -d "$DRILL" -tAc \
  "SELECT key, left(value, 12) FROM settings WHERE key IN ('tg_token','mega_password') ;" | sed 's/:.*/:<masked>/'
```

တန်ဖိုး `gAAAA` ဖြင့် စလျှင် encrypt ဖြစ်သည် (ပုံမှန်); **drill app တွင် ဖတ်၍ရ/မရ** ကို §၁.၇ တွင် စစ်မည်။

### ၁.၇ အဆင့် ၅ — App-level smoke (prod ကို မ ထိ · port 3101)

```bash
sudo rsync -a --exclude node_modules --exclude uploads /opt/realestate/ /tmp/drill-app/
sudo ln -s /opt/realestate/node_modules /tmp/drill-app/node_modules 2>/dev/null || true
sudo ln -s /opt/realestate/server/node_modules /tmp/drill-app/server/node_modules 2>/dev/null || true
sudo rsync -a /tmp/drill-uploads/ /tmp/drill-app/server/uploads/ 2>/dev/null || true

# prod .env ကို ကူး (SETTINGS_ENCRYPTION_KEY ပါ လိုသည်) — DB အမည်ကို drill DB သို့ ပြောင်း
# ⚠️ password ကို terminal သို့ မ print ရ — shell variable ဖြင့် သာ ကိုင်
sudo cp /opt/realestate/server/.env /tmp/drill-app/server/.env
PROD_URL=$(sudo grep -m1 '^DATABASE_URL=' /tmp/drill-app/server/.env | cut -d= -f2-)
DRILL_URL="${PROD_URL%/*}/drill_restore"
sudo sed -i "s#^DATABASE_URL=.*#DATABASE_URL=${DRILL_URL}#" /tmp/drill-app/server/.env
unset PROD_URL DRILL_URL

# app ကိုယ်တိုင် .env ကို load လုပ်သည် (dotenv က ရှိပြီးသား env var ကို မ လွှမ်းမိုး) ⇒ PORT ကို env ဖြင့် ပေး
cd /tmp/drill-app/server && sudo -u re-app env PORT=3101 node src/index.js \
  > /tmp/drill-app.log 2>&1 &
sleep 8
curl -fsS http://127.0.0.1:3101/api/health && echo
curl -fsS -o /dev/null -w '%{http_code}\n' http://127.0.0.1:3101/api/properties
```

စစ်ရန် —
- `/api/health` → `ok:true` (200)
- `/api/properties` → 200 (DB မှ ဒေတာ ပြန်)
- log တွင် `SETTINGS_ENCRYPTION_KEY` ဆိုင်ရာ ကျရှုံး/decrypt error မရှိ
- admin login (drill instance) ဖြင့် Backup page ဖွင့်လျှင် cloud setting များ ပြနိုင်သည် ⇒ **key backup မှန်**

ပြီးလျှင် **ချက်ချင်း ရပ်**:

```bash
pkill -f '/tmp/drill-app/server/src/index.js'   # ဤ instance ကိုသာ (prod မ ထိ)
```

### ၁.၈ အဆင့် ၆ — Media / ZIP စစ် (၅ မိနစ်)

```bash
# Media — snapshot နှင့် prod ဖိုင် အရေအတွက် ယှဉ်
find /opt/realestate/server/uploads -type f | wc -l
find /tmp/drill-uploads -type f | wc -l 2>/dev/null || true

# ZIP backup ရှိလျှင် (admin ကူးထားသည့် ဖိုင်) — ဖွင့်၍ backup.json ပါ/မပါ
unzip -l /path/to/backup.zip | head -10
unzip -p /path/to/backup.zip backup.json | head -c 200; echo
```

ZIP ကို AES password ဖြင့် ကာကွယ်ထားလျှင် `unzip` က မ ဖွင့်နိုင် — ထိုအခြေအနေတွင် **Admin UI restore** ကို drill instance (port 3101) ပေါ် ဖြင့် စမ်းပါ (prod မ ထိ)။ ကန့်သတ်ချက် — upload ≤ **1 GB**, `MAX_UPLOAD_MB=200` ဖြစ်၍ 200 MB ကျော် ZIP ကို UI မှ တင်၍ မရနိုင် (ထို အခြေအနေကို FAIL မဟုတ်ဘဲ **သိထားရမည့် ကန့်သတ်ချက်** ဟု မှတ်)။

### ၁.၉ အဆင့် ၇ — ရှင်းလင်း + မှတ်တမ်း

```bash
sudo -u postgres dropdb "$DRILL"
sudo rm -rf /tmp/drill-app /tmp/drill-uploads /tmp/drill-restore.err
sudo -u postgres psql -tAc "SELECT datname FROM pg_database WHERE datname LIKE 'drill%';"   # ဗလာ ဖြစ်ရမည်
df -h /
```

§၀.၄ ဇယားတွင် တစ်တန်း ဖြည့်ပါ။ **PASS ဆိုလျှင်** RTO တိုင်းတာချက်ကို `docs/ARCHITECTURE-REVIEW.md` §၄ S3 နှင့် §၂.၇ တွင် "ခန့်မှန်း" မှ "တိုင်းတာပြီး" သို့ ပြောင်းရန် မှတ်ထားပါ။

### ၁.၁၀ ကျရှုံးလျှင် (FAIL) — အဆင့်လိုက် စစ်

| လက္ခဏာ | ဖြစ်နိုင်သည့် အကြောင်းရင်း | လုပ်ရန် |
|---|---|---|
| `pg_restore -l` ကျ | dump ဖိုင် ပျက် / မပြည့်စုံ | cron log (`grep CRON /var/log/syslog`) စစ် · နောက်တစ်ရက် dump စမ်း · disk ပြည့်ခြင်း ရှိ/မရှိ |
| restore ကျ (relation မရှိ) | PG version မတူ | drill host တွင် တူညီသော version (docker) သုံး |
| row count မကိုက် | dump သည် ရက်အနည်းငယ် ဟောင်း | `stat` ဖြင့် အချိန် စစ် · ကွာဟမှု ရှင်းပြနိုင်/မ |
| settings decrypt ကျ | `SETTINGS_ENCRYPTION_KEY` backup မ ရှိ | **အရေးကြီးဆုံး ချို့ယွင်းချက်** — key ကို password manager/offline သိမ်း · `docs/H2-Secrets-Encryption-Key-Runbook.md` |
| app မ တက် (port 3101) | drill `.env` မှား (DATABASE_URL/PORT) | log ဖတ် · `.env` ပြန် စစ် |
| media ဖိုင် နည်း | rsync မ ပြီးဆုံး / snapshot uploads မ ပါ | snapshot `meta.txt` ၏ uploads_files နှင့် ယှဉ် |

### ၁.၁၁ ထပ်ခါ လုပ်ရန်

- **၃ လ တစ်ကြိမ်** (Jan/Apr/Jul/Oct ပထမဆုံး ရက်သတ္တပတ်) — DB + media drill
- **၆ လ တစ်ကြိမ်** — deploy snapshot (B) ဖြင့် code+DB rollback drill (isolated)
- ပြောင်းလဲမှု ရှိလျှင် ချက်ချင်း — PG upgrade · backup format ပြောင်း · host ပြောင်း · `SETTINGS_ENCRYPTION_KEY` rotate

---

## ၂. P0-2 — Uptime Monitor

**ပန်းတိုင်** — ဆိုင် ကျ / disk ပြည့် / **access log ပိတ်** / backup ရပ် ကို **၅–၁၀ မိနစ်အတွင်း** သိရန်။
လက်ရှိ တပ်ထားသည်မှာ **လွှာ ၂ ခု** —

① **ပြင်ပ** — UptimeRobot free (host တစ်ခုလုံး သေ / ကွန်ရက် ပြတ် / nginx ပျက် ဖြစ်လျှင်ပါ သိရန်)
② **ပြည်တွင်း** — `umtk-watchdog` (systemd timer · ၁၀ မိနစ်) → လက်ရှိ Telegram channel (disk · log · backup · service · collector · traffic 5xx/သုည)

### ၂.၁ စစ်ချက် ၉ ခု — ဘယ်သူ စစ်သည်

| # | အချက် | စစ်သူ | ကျလျှင် အဓိပ္ပာယ် |
|---|---|---|---|
| 1 | `GET /api/health` → 200 + `"ok":true` | **ပြင်ပ** + ပြည်တွင်း | app/nginx/PG ကျ |
| 2 | ပင်မ စာမျက်နှာ `/` → 200 | **ပြင်ပ** | SSR/build ပြဿနာ |
| 3 | TLS `notAfter` > ၁၄ ရက် | **ပြင်ပ** (SSL monitor) | certbot renewal ကျ |
| 4 | disk `/` ≥ 85% (crit ≥ 92%) | ပြည်တွင်း | log/backup ပြည့် |
| 5 | backup အသစ်ဆုံး `db-*.dump*` < ၂၆ နာရီ | ပြည်တွင်း | cron ကျ ⇒ RPO ပျက် |
| 6 | **nginx access log ကြီးထွားမှု < ၆ နာရီ** — stale ဖြစ်လျှင် nginx မှတစ်ဆင့် **probe request** ပို့၍ log ထဲ တကယ် ရေး/မ ရေး စစ် | ပြည်တွင်း | **2026-11-20 bug** ပြန်ဖြစ် (probe အောင်‌သော်လည်း log မ ရေး) / nginx မှတစ်ဆင့် ဝင်မရ · ညဘက် traffic ငြိမ်းလျှင် alert မ ထုတ် |
| 7 | hourly collector < ၃ နာရီ | ပြည်တွင်း | cron/script ရပ် |
| 8 | **5xx တက်** — hourly row `s5xx` ≥ ၃ **နှင့်** ≥ ၁% | ပြည်တွင်း | app error တက် (route/DB/upstream) |
| 9 | **request ရုတ်တရက် သုည** — row `requests=0` သို့မဟုတ် row အသစ် ၂ နာရီ ကျော် မ ရှိ | ပြည်တွင်း | traffic ရပ် / nginx မ ရေး / upstream ပြတ် |
| + | `journalctl -k` OOM kill (၁၅ မိနစ်) | ပြည်တွင်း | memory ပြဿနာ |

### ၂.၂ ပြင်ပ monitor — UptimeRobot (⚠️ **ကျန် တစ်ခုတည်း** · အကောင့် လို · ၅ မိနစ်)

ဤအဆင့်ကို အလိုအလျောက် မ လုပ်နိုင်ပါ (အကောင့်/အီးမေးလ် လို)။ လုပ်ရန် —

1. https://uptimerobot.com → free account (ကတ် မ လို · monitor ၅၀ · ၅ မိနစ်)
2. **New monitor** ① — Type **HTTP(s)** · URL `https://umtkrealestate.com/api/health`
   · Interval 5 min · Timeout 10 s · **Keyword**: `"ok":true` (Alert when keyword **not exists**)
3. **New monitor** ② — `https://umtkrealestate.com/` · keyword: ကုမ္ပဏီ အမည် (သို့) `<title`
4. **SSL monitoring** — ② ၏ setting တွင် ဖွင့် · ၁၄ ရက် ကြိုတင် သတိပေး
5. **Alert contacts** — email + Telegram (UptimeRobot → Integrations → Telegram) · "Alert after 2 failed checks"
6. (ရွေးချယ်) **Push monitor** တစ်ခု ဖန်တီး → ရသည့် URL ကို server ပေါ်
   `printf 'HEARTBEAT_URL=%s\n' '<push-url>' > /etc/umtk-alert.env && chmod 0600 /etc/umtk-alert.env`
   ⇒ watchdog ရပ်သွားလျှင် (host မ သေ၊ script သာ ရပ်) ပြင်ပ က သတိပေးမည်။
7. **စစ်ဆေးရန်** — UptimeRobot → My Settings → API Settings → **Read-Only API Key** ကို
   `printf 'UPTIMEROBOT_API_KEY=%s\n' '<key>' >> /etc/umtk-alert.env && chmod 0600 /etc/umtk-alert.env`
   ထို့နောက် `bash deploy/check-external-monitor.sh` ⇒ monitor ≥ ၂ ခု **up** ဖြစ်မှ exit 0
   (domain အတွက် monitor မ တွေ့လျှင်/ကျလျှင် exit 1 · key မ ရှိလျှင် exit 2 = R1 မ ပြီး)။

### ၂.၃ ပြည်တွင်း watchdog — ✅ **တပ်ပြီး** (2026-11-25 03:09 UTC)

| အရာ | တန်ဖိုး |
|---|---|
| Script | `deploy/umtk-watchdog.sh` → `/usr/local/sbin/umtk-watchdog` (root 0755) |
| Alert sender | `deploy/umtk-alert.mjs` → `/usr/local/sbin/umtk-alert.mjs` — **env (`TG_TOKEN`/`TG_CHAT_ID`) ကို အရင် ဖတ်** → မရှိမှ DB (settings) မှ ဖတ် (app ကျနေလည်း · **DB ကျနေလည်း** ပို့နိုင် · §၂.၃.၁) |
| Timer | `umtk-watchdog.timer` — boot+3min, ထို့နောက် **၁၀ မိနစ်တစ်ခါ** (`RandomizedDelaySec=30`) |
| State | `/var/lib/umtk-watchdog/<code>` — alert ပြီး **၆ နာရီ** အတွင်း ထပ် မ ပို့ (dedupe) · ပြန်ကောင်းလျှင် **recovery** တစ်ခါ ပို့ |
| Exit code | ပြဿနာ ရှိလျှင် `exit 1` ⇒ `systemctl --failed` တွင် မြင်ရသည် (ဒုတိယ အချက်ပြ) |
| Traffic alert | `hourly.tsv` နောက်ဆုံး row မှ **`traffic_5xx`** (5xx ≥ 3 နှင့် ≥ 1%) · **`traffic_zero`** (request 0 / ၂ နာရီ ကျော် row မ ရှိ) — threshold ကို `/etc/umtk-alert.env` (`S5XX_MIN` · `S5XX_PCT` · `TRAFFIC_ZERO_H`) ဖြင့် လဲနိုင် (§၂.၃.၂) |

```bash
/usr/local/sbin/umtk-watchdog --json     # စစ်ချက် အားလုံး (alert မ ပို့)
/usr/local/sbin/umtk-watchdog --test     # Telegram test ပို့
journalctl -u umtk-watchdog -n 30 --no-pager
systemctl list-timers umtk-watchdog.timer --no-pager
```

⚠️ ဤသည် **self-monitor** သာ — host သေ/ကွန်ရက် ပြတ်လျှင် alert မ ပို့နိုင် ⇒ §၂.၂ ကို မဖြစ်မနေ ထပ်တွဲရမည်။

#### ၂.၃.၁ Alert ကို DB မမှီခိုစေရန် — `/etc/umtk-alert.env` (2026-12-03 · M-2)

**တစ်ခုတည်း command (① restart policy · ② alert env · ③ heartbeat ကို တစ်ချိန်တည်း):**

```bash
bash /opt/realestate/deploy/apply-ops-hardening.sh --check                        # အနေအထား သာ
HEARTBEAT_URL='https://…' bash /opt/realestate/deploy/apply-ops-hardening.sh       # ၃ ခုလုံး တင်
```

- script က အောက်က step 1–3 ကို idempotent ဖြင့် လုပ်သည် (ထပ် run လျှင် မ ကျ · `TRAFFIC_ALERTS` កဲ့သို့ ကျန်လိုင်း မ ထိ)
- `HEARTBEAT_URL` မ ပေးလျှင် step ③ သာ skip — ① · ② က တင်ပြီး ဖြစ်မည်
- `SKIP_RESTART_POLICY=1` ဖြင့် ① ကို ကျော်နိုင်သည်
- **② alert env ကျလျှင် ③ heartbeat ကို ဆက် လုပ်** — ② က ကျပေမယ့် ③ က အလုပ်လုပ်သည် (ဖိုင် မ ရှိလျှင် ③ က ဖိုင် အသစ် ဖန်တီး) · ဆုံးတွင် ② ကျခဲ့ကြောင်း သတိပေးပြီး `exit 1` ဖြင့် ရပ်သည် (အကြောင်းရင်း စစ်ပြီး ပြန် run ရန်)
- **`systemctl restart` မ လုပ်** — restart policy က နောက် restart/reboot တွင် သက်ရောက် · alert script က နောက် watchdog run မှ စမည်

အောက်က step များကို လက်ဖြင့် လုပ်လိုလျှင်သာ သုံးပါ:

> **ဘာကြောင့်** — `postgresql`/`pgbouncer` ကျ（OOM/crash）ချိန် alert ကိုယ်တိုင် မ ပို့နိုင်ခဲ့သည်။
> watchdog က token ကို settings DB မှ ဖတ်သဖြင့် **DB alert ကို DB မှ ပို့ရမည်** ဖြစ်နေသည်။
> ယခု `umtk-alert.mjs` က env ကို အရင် စစ်ပြီး မရှိမှ DB သို့ ရောက်သည် — ထို့ကြောင့် token ကို
> ဖိုင်သို့ တစ်ခါ ရွှေ့ထားရုံဖြင့် DB ကျချိန်လည် alert ပို့နိုင်သည်။

```bash
# 0) ဒီ commit ကို update.sh (bat · လက်ဖြင့်) ဖြင့် deploy ပြီးမှ စရန် — /opt/realestate/deploy/ ထဲ ဖိုင် ၂ ခု ရှိပြီးဖြစ်မည်

# 1) script ၂ ခု တပ် (root 0755)
install -o root -g root -m 0755 /opt/realestate/deploy/umtk-alert.mjs     /usr/local/sbin/umtk-alert.mjs
install -o root -g root -m 0755 /opt/realestate/deploy/write-alert-env.mjs /usr/local/sbin/write-alert-env.mjs

# 2) settings (encrypt) မှ token ကို /etc/umtk-alert.env (0600) သို့ ရွှေ့ — token ကို screen ပေါ် မ ပြပါ
node --env-file=/opt/realestate/server/.env /usr/local/sbin/write-alert-env.mjs
ls -l /etc/umtk-alert.env        # -rw------- root root

# 3) စစ် — Telegram test
/usr/local/sbin/umtk-watchdog --test
```

- ဖိုင် ထဲ ရှိပြီးသား `TRAFFIC_ALERTS` · `HEARTBEAT_URL` · `DISK_WARN` စသည့် လိုင်းများကို **မ ဖျက်**ပါ — script က `TG_TOKEN`/`TG_CHAT_ID` ၂ လိုင်းသာ အစားထိုးသည်။
- **Bot token rotate** （Admin → Backup → Telegram）တိုင်း step 2 ကို ပြန် run ရမည် — မဟုတ်လျှင် ဖိုင်ထဲက အဟောင်းဖြင့် alert မ ပို့နိုင်တော့ပါ။
- `/etc/umtk-alert.env` ကို git/repo ထဲ **မ ထည့်ရ** (root 0600 host ပေါ် သာ) · backup မှ token ကို မ ကူးရ။

#### ၂.၃.၂ traffic alert — 5xx တက် / request သုည (2026-11-25 ထပ်တိုး · ⏸ ပိတ်ထား)

> ✅ **2026-11-30 တွင် ပြန်ဖွင့်ပြီ — `TRAFFIC_ALERTS=1` (`/etc/umtk-alert.env` · 0600)။** watchdog `--json` တွင် `traffic_alerts=on` စစ်ပြီး (5xx 0/471)။ မူလ မှတ်ချက် — collector status ဖတ်ပုံ မ မှန်‌သေးသဖြင့် ညဘက် false alert မ ဖြစ်စေရန် `traffic_5xx` · `traffic_zero` alert ၂ ခုကို မ ပို့။ `--json` checks တွင် ကိန်း (`traffic_5xx=…` · `traffic_alerts=off`) ဆက်ပါသည် — စောင့်ကြည့်ရန်။ ပြန်ဖွင့်ရန် `/etc/umtk-alert.env` တွင် `TRAFFIC_ALERTS=1` ထည့်ပါ။

`hourly.tsv` သည် **နာရီအလိုက် အစဉ်လိုက်** (အဟောင်း အပေါ် → အသစ် အောက်ဆုံး) ဖြစ်သဖြင့် watchdog က
**အောက်ဆုံး row** ကို လက်ရှိ အခြေအနေ အဖြစ် ဖတ်သည်။

| code | ဖြစ်သည့် အခြေအနေ | မက်ဆေ့ချ်တွင် ပါသည် |
|---|---|---|
| `traffic_5xx` | နောက်ဆုံး နာရီ `s5xx ≥ S5XX_MIN` (default **3**) **နှင့်** `s5xx ÷ requests ≥ S5XX_PCT` (default **1%**) | 5xx အရေအတွက်/ratio · ယခင် နာရီ၏ 5xx (ယှဉ်ရန်) |
| `traffic_zero` | ⑴ row `requests = 0` ⑵ နောက်ဆုံး row သည် `TRAFFIC_ZERO_H` (default **2**) နာရီ ကျော် ဟောင်း | နာရီ · ကွာဟ နာရီ |

- **collector က request 0 နာရီကို row မ ရေး** (`NO_ROWS` skip) ⇒ “သုည” ကို **stale-hour** ဖြင့် စစ်ရသည်။
  ထို အတွက် `TRAFFIC_ZERO_H` (2h) သည် collector freshness (#6 · 3h) ထက် **တို** အောင် ထားသည် — collector
  ရပ်လျှင် traffic alert က အရင် ဆော်ပြီး #6 က နောက်မှ အတည်ပြုမည်။
- **ဖိုင် မ ရှိ / header သာ ရှိ** လျှင် traffic alert **မ ထုတ်** — #6 က သာ သတိပေး (false positive မ ဖြစ်စေရ)။
- ratio ကို ကိန်းပြည့် % ဖြင့် ဖြတ်ချလျှင် 0.9% → 0% ဖြစ်သဖြင့် **cross-multiply** (`s5xx × 100 ≥ pct × requests`) ဖြင့် နှိုင်းယှဉ်သည်။
- **ခလုတ်** — `TRAFFIC_ALERTS` (default **0 = ပိတ်** · 2026-11-25)။ `1` ထည့်မှ alert ၂ ခု ပြန်ထွက်မည်။
- threshold လဲရန် — `/etc/umtk-alert.env` (root 0600) တွင် `TRAFFIC_ALERTS=1` · `S5XX_MIN=…` · `S5XX_PCT=…` · `TRAFFIC_ZERO_H=…` ထည့်ပါ။
- `--json` တွင် `checks` ထဲ `traffic_5xx=a/b(x%)@hour` · `traffic_prev_5xx=n` · `traffic_alerts=on|off` ကို အမြဲ မြင်ရသည် (alert မ ထုတ်လည်း)။
- ဟန်ဆောင် စမ်းရန် (production ဒေတာကို မ ထိ):

  ```bash
  printf 'hour_utc\trequests\trps\tpeak_rps\tpeak_min\ts2xx\ts3xx\ts4xx\ts5xx\tget\tpost\tprobe\tunique_ip\n2026-11-25T02\t1000\t0.278\t10\t36\t960\t0\t0\t40\t1000\t0\t0\t2\n' > /tmp/t.tsv
  TRAFFIC_ALERTS=1 HOURLY=/tmp/t.tsv /usr/local/sbin/umtk-watchdog --json | tr ',' '\n' | grep traffic
  ```

#### ၂.၃.၃ access-log false alert ကာကွယ်ချက် — probe ဖြင့် ခွဲခြား (2026-11-25)

လက်ရှိ traffic ~0.005 rps ဖြစ်သဖြင့် ညဘက် **၆ နာရီကျော် request လုံးဝ မ ရှိသည့်** အချိန် ရှိသည်။
ထို အချိန်တွင် access log ဖိုင်၏ mtime မ ပြောင်းခြင်းသည် ပုံမှန် — mtime တစ်ခုတည်းဖြင့်
ဆုံးဖြတ်လျှင် ညတိုင်း false alert ဖြစ်မည်။

ထို့ကြောင့် `access_log_age > LOG_MAX_AGE_H` (6h) ဖြစ်လျှင် watchdog က
`LOG_PROBE_URL` (default `https://umtkrealestate.com/api/health` · **https vhost** ကို `--resolve` ဖြင့် 127.0.0.1 သို့ ချိတ် · `-k`) သို့ `Host: umtkrealestate.com` (`LOG_PROBE_HOST`) ဖြင့် request တစ်ခု ပို့ပြီး
ဖိုင် အရွယ်အစား ပြောင်း/မ ပြောင်း ကို ၁ စက္ကန့်အကြာ ပြန်ဖတ်သည်။

| ရလဒ် | အဓိပ္ပာယ် | လုပ်ဆောင် |
|---|---|---|
| ဖိုင် ကြီးထွား | traffic ငြိမ်းခြင်းသာ · logging ကောင်း | alert **မ ထုတ်** (`checks` တွင် `access_log=quiet(probe recorded)`) |
| probe HTTP 000 | nginx မှတစ်ဆင့် ဝင်မရ / logging ပြတ် | 🚨 alert (`systemctl status nginx` · `nginx -t`) |
| probe 200/5xx အောင်‌သော်လည်း ဖိုင် မ ကြီးထွား | **access_log ရေး ပျက်** (2026-11-20 bug) | 🚨 alert (vhost ရှိ `access_log` စစ် · `nginx -T`) |

- probe သည် နာရီ ၆ လျှင် ၁ ကြိမ်သာ (stale ဖြစ်မှ) ဖြစ်သဖြင့် collector စာရင်း (၄၄၄ req/day) ကို လွှမ်းမိုးနိုင်‌သည် မ ဟုတ်။
- `LOG_MAX_AGE_H` (6) · `LOG_PROBE_URL` · `LOG_PROBE_HOST` · `LOG_PROBE_RESOLVE` · `LOG_PROBE_WAIT` (1s) ကို `/etc/umtk-alert.env` မှ လဲနိုင်။
- server ၏ nginx `default_server` သည် **Host မပါလျှင် empty reply** ပေးသဖြင့် loopback probe တွင် Host မဖြစ်မနေ ထည့်ရသည် (မပါလျှင် probe 000 ဖြစ်ပြီး false alert ထွက်မည် — 2026-11-25 စမ်းတွင် တွေ့)။
- **https vhost ကို ပစ်ရသည် (2026-11-25 ပြင်)** — ယခင် default က `http://127.0.0.1/api/health` ဖြစ်သဖြင့် http vhost က **301** ပြန်ပြီး log ထဲ 301 အဖြစ် ဝင်သည် ⇒ log ကြီးထွားသဖြင့် “logging ကောင်း” ဟု မှား ဆုံးဖြတ်နိုင်သည် (https vhost ၏ log ကို မ စစ်မိ)။ ယခု probe က https vhost ကို ပစ်သည်။
- `https://127.0.0.1` ကို တိုက်ရိုက် ပစ်၍ မ ရ — `ssl_reject_handshake on` (default_server) က SNI `127.0.0.1` ကို ငြင်းသဖြင့် HTTP 000 ဖြစ်သည်။ ထို့ကြောင့် URL တွင် hostname ထည့်၍ `--resolve <host>:443:127.0.0.1` (`LOG_PROBE_RESOLVE`) ဖြင့် loopback သို့ ချိတ်သည် · cert ကို `-k` ဖြင့် မ စစ်ရ။
- `--json` တွင် `access_log_age=…h` · `access_log_probe=<code>:<bytes_before>-><bytes_after>` အမြဲ ပါသည်။

### ၂.၄ တပ်ဆင်စဉ် တွေ့သည့် ချို့ယွင်းချက် ၂ ခု (ပြင်ပြီး · 2026-11-25)

| # | ချို့ယွင်းချက် | အထောက်အထား | ပြင်ဆင်ချက် |
|---|---|---|---|
| 1 | watchdog က `db-*.dump` ဖြင့် စစ်သဖြင့် `.dump.gz` ကို မ မြင် ⇒ **"backup 668 နာရီ ဟောင်း" false alert** | စစ်ချိန် `backup_age=668h`; တကယ်တွင် `db-20261125-023001.dump.gz` (နေ့စဉ် 02:30) ရှိ | glob `db-*.dump*` သို့ ပြင် · `gzip -t` ✔ (4.7 MB · ဖတ်၍ရ) |
| 2 | cron retention `find … -name 'db-*.dump' -mtime +14 -delete` က `.gz` မ ရှင်း ⇒ backup ဖိုင် အကန့်အသတ် မ ရှိ | `/opt/realestate-backups` 1.6 GB · `.gz` ၅ ဖိုင် စုပုံ | server cron + `deploy/setup.sh` နှစ်ခုလုံး `db-*.dump*` သို့ ပြင် (ဟောင်း >၁၄ ရက် ဖိုင်များ နောက် run တွင် အလိုအလျောက် ရှင်းမည်) |

### ၂.၅ Alert စမ်းသပ်ချက် — ✅ လုပ်ပြီး

> ⚠️ ဇယားထဲက `traffic_5xx`/`traffic_zero` row များကို ယခင် (alert ဖွင့်ထားစဉ်) စမ်းခဲ့သည်။ **2026-11-25 မှစ၍ default ပိတ်** (`TRAFFIC_ALERTS=0`) ဖြစ်သဖြင့် ပြန်စမ်းလျှင် `TRAFFIC_ALERTS=1` ကို env ဖြင့် ထည့်ရမည်။

| စမ်းချက် | ရလဒ် |
|---|---|
| `--test` (Telegram) | ✅ ပို့ပြီ |
| disk alert ( `DISK_WARN=10` ဖြင့် ဟန်ဆောင်) | ✅ 🚨 ပို့ · exit 1 |
| ထပ် run (dedupe) | ✅ alert အသစ် မ ပို့ (syslog အရေအတွက် မ တိုး) |
| state ကို ၇ နာရီ ဟောင်း ဟန်ဆောင် | ✅ re-alert ပို့ (၆ နာရီ စည်းမျဉ်း အလုပ်) |
| ပြဿနာ ပျောက် | ✅ recovery ပို့ · state ရှင်း |
| **5xx ဟန်ဆောင်** (`HOURLY=<tsv>` · 40/1000 = 4%) | ✅ `traffic_5xx` alert ထုတ် (local fixture · 2026-11-25) |
| 5xx 4/400 = **1.0%** (ကန့်သတ်ချက် နယ်စပ်) | ✅ alert ထုတ် · 5/1000 = 0.5% ကို ✅ မ ထုတ် |
| **request 0** ဟန်ဆောင် | ✅ `traffic_zero` (“သုည”) |
| row ၅ နာရီ ဟောင်း ဟန်ဆောင် | ✅ `traffic_zero` (“ရပ်” · ၂ နာရီ စည်းမျဉ်း) |
| ပုံမှန် row (5xx 0 · ၁ နာရီအတွင်း) | ✅ alert ၀ |
| access log stale + probe က log ထဲ **ရေး** (ညဘက် traffic ငြိမ်း ဟန်ဆောင်) | ✅ alert မ ထုတ် · `access_log=quiet(probe recorded)` |
| access log stale + probe **မ အောင်** (nginx ပြတ် ဟန်ဆောင်) | ✅ alert “ဝင်မရ / logging ပြတ်” |
| access log stale + probe အောင်‌သော်လည်း log မ ရေး | ✅ alert “access_log ရေး ပျက်” |
| access log လတ်ဆတ် (< ၆ နာရီ) | ✅ probe မ ပို့ · alert ၀ |
| server ပေါ် တကယ့် 5xx/သုည ဖြင့် စမ်း | ⛔ **မ လုပ်ရသေး** — production traffic ကို မ ထိ (ဟန်ဆောင် ဖိုင် သာ သုံး) |
| `systemctl stop re-app` ဖြင့် တကယ့် outage စမ်း | ⛔ **မ လုပ်ရသေး** (maintenance window လို) |

### ၂.၆ ကျလျှင် triage (၅ မိနစ်)

```bash
curl -sS -o /dev/null -w '%{http_code} %{time_total}\n' https://umtkrealestate.com/api/health
systemctl status re-app --no-pager | head -20
journalctl -u re-app -n 50 --no-pager
journalctl -k -n 50 --no-pager | grep -i -E 'oom|killed process' || true
df -h / ; free -m
systemctl status nginx postgresql --no-pager | head -20
awk -F'\t' '$1 !~ /^#/ && $1 != "hour_utc"' /var/log/umtk-traffic/hourly.tsv | tail -6   # traffic 5xx/သုည (alert ယာယီ ပိတ်ထား — ကိုယ်တိုင် စစ်)
stat -c '%y %s' /var/log/nginx/access.log ; tail -1 /var/log/nginx/access.log   # log ရေး/မ ရေး
curl -sS -k -m 5 --resolve umtkrealestate.com:443:127.0.0.1 -o /dev/null -w 'nginx probe: %{http_code}\n' https://umtkrealestate.com/api/health
/usr/local/sbin/umtk-watchdog --json
```

`/api/health` က 200 ဖြစ်သော်လည်း site မရ ဆိုလျှင် — nginx/SSL/SSR; `re-app` ကျ ဆိုလျှင် —
`MemoryMax=1250M` နှင့် `Restart=always` က ပြန်ဖွင့်ပြီး/မပြီး စစ်။

## ၃. P0-3 — `cloud_auto_*` တကယ့် တန်ဖိုး စစ် (နှင့် ဖွင့်/ပိတ်)

**အခြေခံ** — 2026-10-14 OOM အဖြစ်အပျက်အပြီး `cloud_auto_enabled` ကို `0` သတ်မှတ်ခဲ့သည် (`docs/CODE-CHANGELOG.md` · 2026-10-14 တန်း)။ fix deploy ပြီး MEGA သတ်မှတ်ပြီးမှ ပြန်ဖွင့်ရန် မှတ်ထားခဲ့သည်။ **ထို အခြေအနေ တကယ် ဖြစ်/မ ဖြစ် ကို မ စစ်ရသေး။**

### ၃.၁ လက်ရှိ တန်ဖိုး ဖတ် (read-only · secret မ ပြ · ၂ မိနစ်)

```bash
cd /opt/realestate/server
node --input-type=module -e "
import { query } from './src/db.js';
const r = await query(\`SELECT key,
  CASE
    WHEN key IN ('tg_token','mega_password','zip_password') THEN
      CASE WHEN coalesce(value,'')='' THEN 'EMPTY' ELSE 'SET(len='||length(value)||')' END
    WHEN key = 'cloud_status' THEN left(value, 400)
    ELSE value END AS value
  FROM settings
  WHERE key IN ('cloud_auto_enabled','cloud_auto_hours','tg_enabled','tg_chat_id','tg_token',
                'mega_enabled','mega_email','mega_password','cloud_status','zip_password')
  ORDER BY key\`);
for (const row of r.rows) console.log(row.key.padEnd(20), '=', row.value);
process.exit(0);
"
```

မျှော်မှန်း / မှတ်ရန် —
- **2026-11-30 တွင် တကယ် ဖတ်ပြီး — `cloud_auto_enabled=1` · `cloud_auto_hours=24` ⇒ auto backup ဖွင့်ထားသည်။**
  `cloud_status` အရ နောက်ဆုံး cloud backup **အောင်**သည် — Telegram `2026-11-29T12:17Z` (16 parts · 773,705,460 B) · MEGA `2026-10-21T03:38Z` ⇒ runbook ထဲက "default 0" မှတ်ချက် ဟောင်းနေပြီ (စာတမ်း ပြင်ရန် မှတ်)။
- `tg_enabled` / `mega_enabled` နှင့် `cloud_status` (နောက်ဆုံး ရလဒ်) ကို ဖတ်
- `SET(len=…)` ဆိုသည်မှာ တန်ဖိုး ရှိသည် (encrypt ဖြစ်နိုင်) — **တန်ဖိုး ကို မ ဖော်ပါ**

### ၃.၂ ဆုံးဖြတ်ချက် (ဤစာတမ်းက အကြံပြုသည့် မူဝါဒ)

| အခြေအနေ | ဆောင်ရွက် |
|---|---|
| MEGA မရှိ · Telegram သာ | **`cloud_auto_enabled=0` ထားပါ** — full ZIP (761 MB) သည် Telegram Bot API 50 MB ကန့်သတ်ချက်ကြောင့် upload အမြဲကျမည် (RAM ကုန်ပြီးမှ ကျ) · local cron dump က RPO 24h ကို ဖုံးသည် |
| MEGA ရှိ (test အောင်) | `cloud_auto_hours=24` ဖြင့် ဖွင့်နိုင် — full ZIP ကို MEGA သို့ တင်; Telegram ကို ပိတ်ထား (သို့) note သာ |
| နှစ်ခုလုံး မရှိ | ဖွင့်ရန် အဓိပ္ပာယ် မရှိ — အရင် MEGA/Telegram သတ်မှတ် |

နောက်ထပ် စည်းမျဉ်း — `cloud_auto_hours` ကို ၂၄ ထက် နည်းမထားပါ (ZIP တစ်ခု ဆောက်ရန် CPU/IO များသည် · RAM 3.9 GB).

### ၃.၃ ဖွင့်ရန် အဆင့် (MEGA/Telegram ရှိမှသာ)

1. Admin → **Backup** → cloud section တွင် MEGA (သို့) Telegram ဖြည့် → **connection test** ခလုတ် (`POST /api/backup/test-*`) → အောင်
2. **Cloud backup တစ်ကြိမ် ကိုယ်တိုင် run** (`POST /api/backup/create-cloud`) — ရလဒ် `cloud_status` တွင် ကြည့်
3. ထို run အတွင်း တိုင်းတာ —
   ```bash
   systemctl show re-app -p MemoryCurrent -p MemoryMax
   df -h / ; ls -lh /tmp | tail -3
   journalctl -u re-app -n 40 --no-pager | grep -E 'cloud-backup|OOM'
   ```
   peak RAM သည် `MemoryMax` (1250M) နှင့် နီးလျှင် **မ ဖွင့်ရ**။
4. Auto ဖွင့် — Backup page ၏ "Cloud Auto Backup" checkbox + interval `24` (သို့) setting ပြောင်း (`settings.js` က `rescheduleCloudAutoBackup({ firstRun:false })` ကို ခေါ်သည် ⇒ restart မ လို)
5. ပထမဆုံး auto run ကို **၅ မိနစ်** အတွင်း စစ် (scheduler က `firstRun` ဖြစ်လျှင် ၅ မိနစ်; UI မှ ပြောင်းလျှင် `firstRun:false` ⇒ interval အလိုက်)
6. `cloud_status` ကို §၃.၁ command ဖြင့် ပြန်ဖတ် — `ok:true` + timestamp သစ်

### ၃.၄ ဖွင့်ပြီး နောက် ၄၈ နာရီ စောင့်ကြည့်

- နေ့စဉ် — `cloud_status` ၏ timestamp သစ်/မ · `MemoryCurrent` peak · `/tmp` ကျန် ဖိုင်
- OOM မရှိ စစ် — `journalctl -k --since '48 hours ago' | grep -i 'killed process'`
- backup ဖိုင် အရေအတွက် (retention က အလိုအလျောက် ရှင်းသည်) — cloud ဘက်တွင် စစ်

### ၃.၅ ပြန်ပိတ် (rollback · ၂ မိနစ်)

1. Admin → Backup → "Cloud Auto Backup" checkbox ဖြုတ် → Save (မ ရလျှင် SQL ဖြင့် `UPDATE settings SET value='0' WHERE key='cloud_auto_enabled'` — **prod ဒေတာ ပြင်ဆင်မှု ဖြစ်သဖြင့် ခွင့်ပြုချက် လိုသည်**)
2. `journalctl -u re-app -n 20 | grep 'auto disabled'` ဖြင့် အတည်ပြု
3. လုပ်ကြောင်း §၀.၄ တွင် မှတ်

### ၃.၆ သတိထားရမည့် အချက်

- **Telegram 50 MB** — full ZIP ကို ပို့၍ မ ရ; ထို error ကို `cloud_status` တွင် မှတ်သည် (backup ကို မဖျက်ပါ)
- **RAM** — ZIP ကို temp ဖိုင်သို့ stream ရေးသည် (2026-10-14 fix) သို့သော် 761 MB ZIP အတွက် disk ~1 GB လွတ်ရမည်
- **`cloud_auto_enabled=1` + destination မရှိ** ⇒ scheduler က run လုပ်တိုင်း skip လုပ်ပြီး log သာ ရေးသည် (အန္တရာယ် မရှိ — သို့သော် backup မ ရဟု မှားယူနိုင်)
- **retention** — local `backups/` နှင့် cloud နှစ်ခုလုံး ရှင်းလင်းမှု ရှိ/မရှိ ကို ဖွင့်ပြီး တစ်ပတ်အကြာ စစ်

---

## ၄. အချိန်ဇယား + တာဝန် (အကြံပြု)

| အလုပ် | ကြိမ် | ကြာချိန် | မှတ်တမ်း |
|---|---|---|---|
| Restore drill (DB+media) | ၃ လ | ၉၀ မိနစ် | §၀.၄ |
| Deploy-snapshot rollback drill | ၆ လ | ၆၀ မိနစ် | §၀.၄ |
| Monitor/alerts ပြန် စစ် (alert test ပါ) | ၆ လ | ၃၀ မိနစ် | alert log |
| `cloud_auto_*` စစ် + cloud backup ၁ ကြိမ် စမ်း | ၁ လ | ၂၀ မိနစ် | §၀.၄ |
| Backup freshness (watchdog က စစ်ပြီးသား) | ၁၀ မိနစ် | — | journal |

---

## ၄.၅ R2 — host failover drill · R4 — DB password rotate (2026-11-30)

### ၄.၅.၁ host failover drill — `deploy/host-failover-drill.sh`

"VPS တစ်လုံး လုံး ပျက်လျှင် ဘယ်လို ပြန်ထမည်" ကို **လက် တွင်ရှိသည့် အပိုင်း** ဖြင့် တိုင်းသည် —
production ကို မ ထိ (prod DB 5432 · app 3001 · uploads ကို မ ရေး)။

```bash
bash deploy/host-failover-drill.sh          # တိုင်း (~၁ မိနစ်)
bash deploy/host-failover-drill.sh --keep   # ရှင်းမ လုပ် (စစ်ရန်)
```

လုပ်သည့် အဆင့် — ① သီးသန့် PG cluster အသစ် (`umtkdrill` :5433) ② backup မှ `pg_restore`
③ `git archive HEAD` မှ app tree အသစ် (+ `node_modules` hardlink = `npm ci` အစား) ④ port **3101** boot
⑤ smoke (health · listing · `/` · `/uploads` media) ⑥ ရှင်း (cluster · app tree · uploads မိတ္တူ)။
Drill app သည် **dummy `SETTINGS_ENCRYPTION_KEY`** သုံးသဖြင့် settings secret မ ဖတ်နိုင် ⇒
alert/cloud backup မ ပို့ (အစစ်အမှန် သတိပေးချက် မ ထွက်)။

| ရက် (UTC) | dump | fresh cluster | restore | boot→health | စုစုပေါင်း | smoke | ရလဒ် |
|---|---|---|---|---|---|---|---|
| **2026-11-30 10:05** | `db-20261130-023001.dump.gz` 4.7 MB | 4s | **6s** (table 52 · index 148) | **17s** | **31s** | 4/4 = 200 | **PASS** |

⚠️ **မ တိုင်းရ** — VPS အသစ် provision (~၁၀ မိနစ်) · OS/base package · DNS A record (TTL ပေါ်)
· TLS certbot ⇒ ထို အပိုင်း ပါ ပေါင်းလျှင် host-level RTO **ခန့်မှန်း ၃၀–၆၀ မိနစ်** (ခန့်မှန်း သာ · တိုင်းမ ရ)။

### ၄.၅.၂ DB password rotate — `deploy/rotate-db-password.sh`

```bash
bash deploy/rotate-db-password.sh --dry-run   # ဘာပြောင်းမည်
bash deploy/rotate-db-password.sh             # တကယ် (restart ပါ ပါ)
```

- password အသစ် (32 hex · print မ လုပ်) → `ALTER ROLE` → `/root/.pgpass` (600) →
  **`/etc/pgbouncer/userlist.txt` (640 · `update-pgbouncer-userlist.mjs` · `reload`)** →
  `/etc/cron.d/realestate-backup` က `PGPASSFILE` ဖြင့် ဖတ် (password မ ပါ · 600) → `.env` URL → restart → စစ်
  (health · `.pgpass` ဖြင့် `pg_dump` စမ်း · 6432 စမ်း · password အဟောင်း ငြင်းကြောင်း)
- ⚠️ PgBouncer userlist ကို မ ပြင်လျှင် app က 6432 မှ `fe_sendauth: no password supplied` ဖြင့် ကျမည် (2026-12-02
  တွင် ထို အဆင့် မပါဘဲ တွေ့သဖြင့် `update-pgbouncer-userlist.mjs` ကို ခွဲထုတ်ပြီး ထည့်သည်)
- မိတ္တူ — `/root/env-backup-<stamp>` · `/root/cron-backup-<stamp>` · `/root/pgbouncer-userlist-backup-<stamp>` (rollback အတွက်)
- ⚠️ password အဟောင်းကို မသိဘဲ script မှ ဖန်တီးသဖြင့် **ပြန်လှည့်ရန် = အဟောင်း password မ ရ** —
  ထို့ကြောင့် run မတိုင်မီ `pg_dump` အသစ် အောင်ကြောင်း စစ်ပါ။
- ကို run ပြီးသား — 2026-11-30 09:50 UTC (cron `password ပါ` = **0** · `.pgpass` 600 · `.pgpass` dump 5,080,658 bytes · health 200)။

---

## ၄.၆ A1/A2/A4 — instance ၂ · PgBouncer · DB-only off-site (2026-11-30)

| # | အခြေအနေ | အထောက်အထား / ပြန်လမ်း |
|---|---|---|
| **A1** | ✅ instance **3001 + 3002** | `UPLOAD_DIR=/opt/realestate/server/uploads` · vhost `upstream re_app` (keepalive 32 · `proxy_next_upstream`) · `systemctl is-active re-app re-app@3002` = active/active · health 200 တူ · nginx 200 |
| **A2** | ✅ PgBouncer 1.22 · 6432 | `DATABASE_URL` port 6432 · `PG_POOL_MAX=10` · `ss -ltn` 6432 · 6432 transaction စမ်း ✔ · pg_stat_activity **8/100** |
| **A3** | ⛔ ဒုတိယ host မ ရှိ | ကုဒ္ သက်သေ — `node --test test/read-replica.test.js` **10/10 ✔** (same-host replica က HA အကျိုး မ ရ) |
| **A4** | ✅ DB-only off-site | `deploy/offsite-db-dump.sh` + cron `10 3 * * *` → Telegram ✅ 4.69 MB · drill PASS 35s (restore 2s · row 52/52 ကိုက်) |

### ၄.၆.၁ ပြန်လမ်း (တစ်ခုချင်း)

```bash
# A1 — instance ၂ ပိတ် (nginx upstream ပါ ပိတ်ရမည် — မ ပိတ်လျှင် 502)
bash /opt/realestate/deploy/enable-instance2.sh --rollback

# A2 — bouncer ဖြတ်ခြင်း ရပ် (`.env` ကို 5432 ပြန်) → instance ၂ ခု restart
cp /root/env-backup-pgbouncer-<stamp> /opt/realestate/server/.env && systemctl restart re-app@3001 re-app@3002

# A4 — cron ဖျက် (ဖိုင်များ ကျန်သည်)
rm -f /etc/cron.d/realestate-offsite-db
```

### ၄.၆.၂ ⚠️ သတိထားရမည့် အချက်

- **`EnvironmentFile=` ကို `re-app@.service` တွင် မ ထည့်ရ** — systemd က `Environment=` ကို
  လွှမ်းမိုးသဖြင့် `.env` ထဲက `PORT=3001` က `PORT=%i` ကို ဖျက်သည် ⇒ `EADDRINUSE` crash-loop
  (2026-11-30 တွင် ၅၃ ကြိမ်)။ `.env` ကို app ကိုယ်တိုင် dotenv ဖြင့် ဖတ်သည်။
- **migration · backup-restore ကို 5432 တိုက်ရိုက်** ဖြင့် run ပါ (`DATABASE_URL=…:5432/… npm run migrate`) —
  bouncer transaction mode ဖြင့် DDL/prepared အချို့ အဆင်မ ပြေနိုင်။
- **off-site cron (03:10) သည် ကိုယ်တိုင် dump ဖန်တီးသည်** — 02:30 local dump ကို မှီခိုသည် မ ဟုတ်။
- ခဏတာ **ဒုတိယ host မ ရှိသေးမီ A3 ကို မ စရ** — instance ၂ ခုသည် တူ host ဖြစ်သဖြင့် host SPOF မ ပျောက်။

---

## ၄.၇ P1 (R5–R8) — instance ၂ ခု တကယ် စစ်ဆေးမှု (2026-12-01)

| # | အခြေအနေ | အထောက်အထား |
|---|---|---|
| **R5** | ✅ ပြီး (= A1) | `re-app` (3001) + `re-app@3002` active · vhost `upstream re_app` (keepalive 32 · `proxy_next_upstream`) · uploads တူ disk (hash တူ) |
| **R6** | ⛔ **provider console လို** | `nproc` = **2** · RAM **3.9 GB** · `dmidecode`/`sys_vendor` = **OpenStack Nova (KVM)** ⇒ flavor resize ကို hosting console/API မှ သာ လုပ်နိုင် (server အတွင်းမှ မ ရ) |
| **R7** | ✅ ပြး (= A2) | pgbouncer 1.22 · `127.0.0.1:6432` · `DATABASE_URL` 6432 · `PG_POOL_MAX=10` · PG conn **8/100** |
| **R8** | ✅ **ပြး (2026-12-01)** | `deploy/two-instance-check.sh` — read-only **PASS** · `--failover` **PASS** (3002 ရပ်ချိန် nginx 200 ×3) |

### ၄.၇.၁ script — `deploy/two-instance-check.sh`

```bash
bash /opt/realestate/deploy/two-instance-check.sh              # read-only (ဘာမှ မ ပြောင်း)
bash /opt/realestate/deploy/two-instance-check.sh --failover   # + 3002 ကို ~၂ စက္ကန့် ရပ်စမ်း (trap ဖြင့် ပြန်တင်သည်)
# exit — 0 = အားလုံး အောင် · 1 = တစ်ခုခု ကျ · 2 = instance မ ရှိ
```

စစ်သည့် အချက် ၈ မျိုး — ① port ၂ ခု တက်/မ တက် ② `health ok:true` + `rateLimit:"redis"` (shared store) ③ scheduler leader-lock (`REDIS_URL` ရှိ · `SINGLE_INSTANCE` မ ပါ · `createSchedulerGate` ကုဒ်ထဲ ရှိ · boot log) ④ uploads တူ disk (disk sha256 ↔ 3001/3002 `/uploads` sha256) ⑤ auth (`re_csrf` cookie · token မှား ⇒ `{"user":null}`) ⑥ public API body hash တူ ⑦ `NRestarts=0` ⑧ nginx failover (`--failover`)

### ၄.၇.၂ ရလဒ် — 2026-12-01 09:27 UTC

| စစ်ချက် | 3001 | 3002 |
|---|---|---|
| health + `rateLimit` | `ok:true` · redis | `ok:true` · redis |
| leader-lock (boot log + env + code) | ✅ | ✅ |
| `/uploads/brand/…webp` sha256 (35,292 B) | disk နှင့် တူ | disk နှင့် တူ |
| `re_csrf` cookie | ✅ | ✅ |
| `/api/auth/me` (token မှား) | `200 {"user":null}` | `200 {"user":null}` |
| `/api/public/properties?limit=1` body hash | `02566780…49cdc` | တူ (hash တူ) |
| `NRestarts` | 0 | 0 |

nginx failover — instance ၂ ခု ဖြင့် `https …/api/health` **200 ×3** → `systemctl stop re-app@3002` → **200 ×3** (3001 သို့ ကူး) → start → health `ok:true`။ redis `sched:lock:*` = **0** (tick အကြား · ephemeral)။

### ၄.၇.၃ ⚠️ မ စစ်နိုင်ချက် (ရိုးသားစွာ)

- **duplicate email (A+B mail count)** — `docs/RUNBOOK-scheduler-lock-staging.md` §၄.၃ အတိုင်း ၂ instance boot ချိန် mail ရေတွက်မှုကို **မ တိုင်းရ** (production တွင် fixture alert + SMTP dummy လိုသဖြင့် မ လုပ်ရ) — သက်သေက **lock ဖွင့်ထား + gate ကုဒ်ထဲ ရှိ** ဆိုသည့် သွယ်ဝိုက် အထောက်အထား သာ။
- **upload POST end-to-end** — auth (agent/admin) လို ⇒ `/uploads` GET ဖြင့် shared disk သာ စစ်ရ။
- **staging မ ရှိ** — production host ပေါ် တိုက်ရိုက် စမ်းသည် (read-only + ခဏတာ 3002 stop သာ)။
- **vCPU 4 · load test** — R6 မ ပြီးသေးသဖြင့် ၂ vCPU ပေါ် သာ တိုင်းသည် (throughput မ တိုင်း)။

### ၄.၇.၄ script ရေးရင်း မိသည့် bug ၂ ခု (ပြင်ပြီး)

| ရောဂါ | အကြောင်း |
|---|---|
| `grep -q` + `pipefail` | `journalctl … \| grep -q` သည် grep စောစီး exit လုပ်သဖြင့် ဘယ်ဘက် command က **SIGPIPE (141)** ရ ⇒ `pipefail` အောက်တွင် pipeline ကျသည် (boot log ရှိပါလျက် ❌ ၂ လိုင်း ထွက်ခဲ့သည်) — `grep -q` ကို ဖယ်၍ `>/dev/null` သုံးရ |
| port 80 က 301 | nginx vhost က `http` → `https` redirect သဖြင့် `http://127.0.0.1/api/health` က **301** ပြန်သည် ⇒ failover probe ကို `--resolve $DOMAIN:443:127.0.0.1 https://$DOMAIN/api/health` ဖြင့် စစ်ရ |

---

## ၅. ဤ runbook က မ ဖုံးသည့် အရာ

- **PostgreSQL replica / PITR** — မရှိ (S3)၊ ဤ runbook က daily dump အဆင့်သာ ဖုံးသည်
- **ပြင်ပ service အကောင့် ဖွင့်ခြင်း** — UptimeRobot/Better Stack အကောင့်ကို ဤစာတမ်းတွင် မ ဖွင့်ရသေး
- **Multi-instance / Redis** — §၂.၅ တွင် ရှင်းထားသည်; ဤ runbook နှင့် သီးခြား
- **တကယ် လုပ်ဆောင်ချက်** — P0-1/P0-3/P0-4/P0-5 · R2 (component) · R4 · A1/A2/A4 ကို server ပေါ် တကယ် run ပြီး;
  P0-2 (ပြင်ပ monitor) · R1/R3 က ပြင်ပ အကောင့်/key လိုသဖြင့် မ ပြီးသေး — script အသင့် ချထားသည်

---

## ၆. ရင်းမြစ်

- `deploy/setup.sh` (cron `realestate-backup` protected runner · systemd `re-app@3001` · `/api/health` စစ်ချက်)
- `deploy/deploy-snapshot.sh` · `deploy/rollback.sh` (`--with-db` · `--with-uploads` · safety snapshot)
- `deploy/re-app-limits.conf` (`MemoryHigh=1100M` · `MemoryMax=1250M`) · `deploy/re-app-restart.sh`
- `server/src/routes/backup.js` (`cloudAutoConfig` · `rescheduleCloudAutoBackup` · `/restore` · `BACKUP_DIR`)
- `server/src/lib/cloudBackup.js` (`tg_*` · `mega_*` · `cloud_status` · `hasCloudDestination`)
- `server/src/lib/zipPassword.js` (`zip_password`) · `server/src/routes/settings.js` (`cloud_auto_*` default)
- `server/src/index.js` (`/api/health` တုံ့ပြန်ချက်)
- `deploy/umtk-watchdog.sh` · `deploy/umtk-alert.mjs` · `deploy/umtk-watchdog.service` · `.timer` (တပ်ပြီး 2026-11-25)
- `deploy/umtk-nginx-collect.sh` (hourly traffic — `docs/ARCHITECTURE-REVIEW.md` §၂.၁.၃)
- `scripts/health-monitor.js` (log-only script — အသုံး မ လုပ်တော့)
- `docs/ARCHITECTURE-REVIEW.md` §၄ S3/S5/S7 · §၅ P0 · `docs/CODE-CHANGELOG.md` 2026-10-14 (OOM)
