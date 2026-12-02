# 🕰️ RUNBOOK — PITR (Point-in-Time Recovery) · R14

> ဤစာတမ်းသည် **နေ့စဉ် dump** (RPO ≤ 24h) ကို **WAL archive** (RPO ≈ 5 မိနစ်) အထိ တိုးရန် လုပ်ငန်းစဉ် ဖြစ်သည်။
> script များ — `deploy/pitr-enable.sh` · `pitr-basebackup.sh` · `pitr-restore-drill.sh` · `install-pitr-cron.sh`
> guard test — `server/test/deploy-pitr.test.js`

## ၁။ ဘာကြောင့်

| ယခု | PITR ပြီးနောက် |
|---|---|
| နေ့စဉ် 02:30 dump — RPO **≤ 24 နာရီ** | WAL archive — RPO **≈ 5 မိနစ်** (`archive_timeout=300`) |
| "မှားဖျက်လိုက်သည်" ကို မနေ့အထိသာ ပြန်ရ | မိနစ်အလိုက် အချိန် ရွေး၍ ပြန်ရ (`recovery_target_time`) |
| dump ပြန်တင်ရန် ၁၀–၃၀ မိနစ် | base backup + WAL replay — မိနစ်ပိုင်း (ဖိုင်အရွယ် ပေါ် မူတည်) |

⚠️ PITR သည် **dump ကို အစားထိုး မ ဟုတ်** — နှစ်ခုလုံး ဆက် ထားရမည် (dump = ရိုးရှင်း ပြန်လည်သုံး · WAL = အချိန် တိကျ ပြန်ရ).

## ၂။ ဖွင့်ခြင်း (တစ်ကြိမ် · maintenance window)

```bash
cd /opt/realestate
bash deploy/pitr-enable.sh              # dry-run — ဘာပြောင်းမည် ကြည့်
sudo bash deploy/pitr-enable.sh --apply # archive_mode ဖွင့် + PostgreSQL restart
```

- `archive_mode` ကို ဖွင့်ရန် **restart လိုသည်** — nginx/PgBouncer က ခဏ ရပ်မည်; app instance ၂ ခု ရှိသဖြင့် rolling လုပ်နိုင်.
- အောင်မြင်လျှင် — `wal_level=replica` · `archive_mode=on` · `archive_command` (→ `/opt/realestate-backups/wal`) · `archive_timeout=300`.
- drop-in ဖိုင် — `postgresql.conf` ၏ `conf.d/99-umtk-pitr.conf` (ပြန်ဖျက်ရန် ထို ဖိုင် ဖျက် + restart).

## ၃။ base backup + cron

```bash
bash deploy/pitr-basebackup.sh              # ကိုယ်တိုင် တစ်ကြိမ်
sudo bash deploy/install-pitr-cron.sh       # နေ့စဉ် 03:40 (dump 02:30 နောက်)
```

- သိမ်းသည့်နေရာ — `/opt/realestate-backups/base/<STAMP>/` (`base.tar.gz` · `pg_wal.tar.gz`) · `LATEST`
- retention — **၇ ခု** (`KEEP=7`) · log — `/var/log/realestate-pitr-base.log`
- WAL ဖိုင် ပမာဏ — တစ်နေ့ ~16 MB × few (write load နည်းသဖြင့် `archive_timeout` က ၅ မိနစ်တစ်ခါ ဖြတ်) ⇒ လစဉ် ~1–2 GB ခန့်; disk စစ်ပါ (`df -h /opt`).

## ၄။ drill (လစဉ် တစ်ကြိမ် — **prod DB ကို မ ထိ**)

```bash
sudo bash deploy/pitr-restore-drill.sh
# အချိန် တိကျ စမ်းရန်
sudo RECOVERY_TARGET_TIME='2026-12-01 03:00:00+06:30' bash deploy/pitr-restore-drill.sh
```

- temp ဖိုဒါ (`mktemp`) ထဲ ဖြည် · သီးခြား port **55432** (TCP ပိတ် · unix socket သာ) · ပြီးလျှင် ရပ် + ရှင်း.
- အောင်မြင်ရမည့် အထောက်အထား — `in_recovery: f` (promote ပြီး) · `sentinel … > 0` · exit **0**.
- ကျလျှင် — `pg.log` ကို ကြည့် (`restore_command` မ တွေ့ · WAL မ ပြည့် · port ငြိ).

## ၅။ တကယ် ပြန်လည် ရယူခြင်း (အမှား ဖြစ်ပြီးနောက်)

> ⚠️ ဤအဆင့်သည် prod ကို ရပ်ရသည် — **ခွင့်ပြုချက် ရှိမှ** လုပ်. ပထမ စည်းကမ်း — လက်ရှိ data ကို ဖျက် မ လုပ်ရ; ဖိုဒါ အမည် ပြောင်း၍ ဖယ်ထားရ.

1. ရပ်ရမည့် အစီအစဉ် — `systemctl stop re-app` → `systemctl stop pgbouncer`
2. လက်ရှိ PGDATA ကို ဖယ် — `mv /var/lib/postgresql/<ver>/main /var/lib/postgresql/<ver>/main.bak-$(date +%s)`
3. base backup ဖြည် — `tar -xzf <base>/base.tar.gz -C /var/lib/postgresql/<ver>/main` (+ `pg_wal.tar.gz` ရှိလျှင် `pg_wal/` ထဲ)
4. `postgresql.auto.conf` တွင်:
   ```
   restore_command = 'cp /opt/realestate-backups/wal/%f %p'
   recovery_target_time = '2026-12-01 03:00:00+06:30'
   recovery_target_action = 'promote'
   ```
5. `systemctl start postgresql` → log တွင် `recovery stopping before …` / `database system is ready to accept connections` စစ်
6. စစ်ဆေး — `SELECT count(*) FROM properties;` · မှန်ကန်လျှင် `systemctl start pgbouncer re-app`
7. မှားလျှင် — `main` ကို ပြန်ရွှေ့ (`.bak-*`) + `systemctl start postgresql` (base backup ကို ထပ် စမ်း)

## ၆။ ကန့်သတ်ချက် / မ လုပ်ရသေးချက်

- **replica (hot standby) မ ရှိ** — host တစ်ခုတည်းတွင် WAL archive သာ ⇒ host ပျက်လျှင် PITR မ ကူညီ (ထို အခြေအနေအတွက် off-site dump ကို ဆက် သုံး). replica လိုလျှင် **ဒုတိယ host** လိုသည် (R16).
- ~~WAL archive ကို **ဒေသတွင်း disk** တွင် ထားသည် — host ပျက်လျှင် WAL ပါ ပျောက်~~ —
  **၂၀၂၆-၁၂-၀၂ တွင် off-site sync ပြီး** (§၉) · နာရီတိုင်း `:20` · gzip bundle → Telegram/MEGA · ၃ bundle local။
- ~~**ဤစက်တွင် တကယ် မ စမ်းရသေး**~~ — **၂၀၂၆-၁၂-၀၂ တွင် prod ပေါ် တကယ် ဖွင့်ပြီး** (§၈) ⇒ ဤ ကန့်သတ်ချက် မရှိတော့။

---

## ၈။ Production တကယ် အတွေ့အကြုံ (2026-12-02)

**ပတ်ဝန်းကျင်** — `root@118.27.151.191` · `/opt/realestate` · **PostgreSQL 16/main** ·
`wal_level=replica` (ရှိပြီး) · `archive_mode=off` · `conf.d/` ကို ဖတ်သည် · disk 33 GB လွတ်။

| အချက် | တွေ့ရှိချက် |
|---|---|
| `psql -U postgres` (peer) | **မ ရ** — OS user `root` နှင့် ကိုက်သည့် DB role မ ရှိ ⇒ ယခင် `pitr-enable.sh` က **အသံတိတ် exit 2** ဖြစ်ခဲ့ |
| `SHOW config_file` / `data_directory` | app user (`reapp`) ဖြင့် **မ ရ** (superuser-only) ⇒ script က `pg_lsclusters` မှ လမ်း ကောက်သည် |
| `reapp` ၏ အခွင့် | `rolsuper=false` · `rolreplication=false` ⇒ **`pg_basebackup` မ ဆွဲနိုင်** |
| `pg_switch_wal()` | superuser သာ ⇒ verification က `archive_timeout` (300s) ကို စောင့်သည် |
| `/root/.pgpass` | `reapp` အတွက်သာ (postgres အတွက် မ ပါ) |

### ၂၀၂၆-၁၂-၀၂ — တကယ် ဖွင့်ပြီး (✅ ပြီးစီး)

**ပထမ — replication role (password ကို chat/log/repo ထဲ မ ရေး)**

`reapp` တွင် `rolreplication=false` ဖြစ်သဖြင့် `pg_basebackup` မ ဆွဲနိုင်။ `postgres` role ကို
password ပေး၍ မ သုံးဘဲ **သီးသန့် role** တစ်ခု ဖန်တီးပြီး password ကို `/root/.pgpass` (600) ထဲသာ ထားသည်
(`runuser -u postgres -- psql` ဖြင့် peer auth — root မှ `psql -U postgres` မ ရပါ)။

```bash
# server ပေါ် root ဖြင့် — password ကို တိုက်ရိုက် မ ရိုက်ထည့်ရ (ဖိုင် ထဲသာ)
runuser -u postgres -- psql -c "CREATE ROLE pitr_backup WITH LOGIN REPLICATION PASSWORD '<random-32-hex>'"
printf '127.0.0.1:5432:*:pitr_backup:<password>\nlocalhost:5432:*:pitr_backup:<password>\n' >> /root/.pgpass
chmod 600 /root/.pgpass
```

**ဒုတိယ — အစဉ်လိုက် ၄ ခု**

```bash
cd /opt/realestate
PG_CONN="postgresql://pitr_backup@127.0.0.1:5432/realestate_db" bash deploy/pitr-enable.sh --apply  # ①
DB_USER=pitr_backup bash deploy/pitr-basebackup.sh    # ②
bash deploy/install-pitr-cron.sh                     # ③ DB_USER=pitr_backup ကို cron ထဲ ရေးသည်
bash deploy/pitr-restore-drill.sh                    # ④ drill — port 55432
```

**ရလဒ် (2026-12-02)**

| အဆင့် | ရလဒ် |
|---|---|
| ① `archive_mode` | `off → on` · drop-in `/etc/postgresql/16/main/conf.d/99-umtk-pitr.conf` · restart **၂၃ စက္ကန့်** · `pg_switch_wal()` ကို postgres ဖြင့် တွန်း → `archived_count` **0 → 1** · WAL dir `/opt/realestate-backups/wal` |
| ② base backup | `20261202T050907Z` — `base.tar.gz` **9.5 MB** · `tar -tzf` ဖတ်နိုင် · WAL retention 10 → 8 ဖိုင် (အိုဆုံး base ၏ START WAL မှ စ) |
| ③ cron | `/etc/cron.d/realestate-pitr-base` · `40 3 * * *` · `DB_USER=pitr_backup` · log `/var/log/realestate-pitr-base.log` |
| ④ drill | temp cluster port 55432 · PG **16.15** · `in_recovery=f` (promote) · **sentinel `properties` = 89 row** · rc=0 · temp ရှင်း |
| WAL ပမာဏ | **`archive_timeout=900`** (RPO ≤ 15m) · cron **`KEEP=3`** ⇒ WAL ~1.5 GB/နေ့ · bound ~**4.5 GB** |
| disk | 33 GB လွတ် · WAL dir 129 MB (စမ်းသပ်ကာလ) |

> ⚠️ **`archive_timeout` ကို မ မြှင့်ပါနှင့်** — `300` ဖြင့် ငြိမ်နေသော DB ပင်နေ့စဉ် 16 MB × 288 =
> **4.6 GB** WAL ထွက်သည်။ WAL retention က **အိုဆုံး base backup** မှ စ၍ ထားသဖြင့်
> base ၇ ခု (၇ ရက်) ထားလျှင် WAL က ~32 GB ⇒ disk 33 GB ပြည့်မည်။
> ထို့ကြောင့် `archive_timeout=900` + `KEEP=3` (၃ ရက် ≈ 4.5 GB) ကို တွဲ သုံးသည်။

**ဤ run တွင် တွေ့ပြီး ပြင်ခဲ့သည့် အမှား ၄ ခု (script များထဲ ပြင်ပြီး)**

1. `backup_label` ထဲက START WAL က `0/F000028 (file 00000001000000000000000F)` ပုံစံ — ၂၄ လုံး ဖိုင် အမည်က **ကွင်းထဲ** တွင်သာ ရှိသည် ⇒ ယခင် sed က retention မ လုပ်ခဲ့ (WAL စုပုံနိုင်)။
2. Debian layout တွင် `postgresql.conf`/`pg_hba.conf` က PGDATA ပြင်ပ ⇒ base backup ထဲ မ ပါ ⇒ drill cluster မ ဖွင့်နိုင် (`could not access the server configuration file`)။ drill က အနည်းဆုံး config ကို ကိုယ်တိုင် ရေးသည်။
3. drill ကို root ဖြင့် run လျှင် socket ကို peer auth ဖြင့် မ ချိတ်နိုင် ⇒ `runuser -u postgres -- psql` သုံးရသည် (မ ပါလျှင် အသံတိတ် exit 1)။
4. sentinel ကို `postgres` DB ထဲ မေးသဖြင့် `relation "properties" does not exist` ⇒ `DRILL_DB` (default `realestate_db`) ထဲ မေးရသည်။

> ⚠️ ① တစ်ခုတည်းကို မ ထားပါနှင့် — base backup + WAL retention မ ရှိဘဲ archive ဖွင့်ထားလျှင်
> WAL က 16 MB × 288/နေ့ (≈4.6 GB) ကြီးထွားပြီး disk ပြည့်မည်။ ①–③ ကို တစ်ဆက် တည်း လုပ်ပါ။
> cron 03:40 ကို ၂၄ နာရီ မ စောင့်ရသေး — `DB_USER=pitr_backup bash deploy/pitr-basebackup.sh`
> ကို လက်ဖြင့် run စစ်ပြီး (cron နှင့် တူသော command)၊ ပထမ cron run ပြီးနောက်
> `/var/log/realestate-pitr-base.log` ကို တစ်ချက် စစ်ပါ။

---

## ၉။ WAL off-site sync (၂၀၂၆-၁၂-၀၂ ဖွင့်ပြီး)

`archive_mode=on` ဖြစ်သဖြင့် WAL ကို **ဒေသတွင်း disk** (`/opt/realestate-backups/wal`) တွင် သာ သိမ်းထား
သဖြင့် host ပျက်လျှင် base backup + WAL နှစ်ခုလုံး ပျောက်ပြီး PITR က အလုပ်မ​လုပ်တော့ပါ။ ထို့ကြောင့်:

```bash
bash deploy/offsite-wal-sync.sh        # လက်ဖြင့်
bash deploy/install-offsite-wal-cron.sh # cron (နာရီတိုင်း :20) — တစ်ကြိမ်
```

| အချက် | အခြေအနေ |
|---|---|
| ရွေးပုံ | အသစ်ဆုံး base backup ၏ **START WAL** မှ စ၍၊ `.backup`/`.partial` ဖယ် · state (`.synced`) ပြီးနောက် ဖိုင်သာ |
| ချုံ့ပုံ | ဖိုင်များကို `wal-<stamp>-<first>-<last>.tar.gz` အစု တစ်ခု အဖြစ် (ငြိမ်နေသော 16 MB WAL → **~18K**) |
| ပို့ပုံ | A4 ၏ `server/scripts/upload-offsite.mjs` (Telegram/MEGA · Admin → Settings) — credential တစ်နေရာတည်း |
| state | ပို့ **အောင်**မှ သာ တိုးသည် (`UPLOAD_RC != 0` ဆိုလျှင် ဖိုင် ချန် + `exit 1`) ⇒ နောက် run က ထပ် စမ်း |
| ဒေသတွင်း retention | bundle ၃ ခု သာ (`KEEP_BUNDLES`) · WAL ဖိုင် ၁၃ ခု (၃ base × retained) |
| log | `/var/log/realestate-offsite-wal.log` |

**စမ်းသပ်ချက် (၂၀၂၆-၁၂-၀၂)**

| စစ်ချက် | ရလဒ် |
|---|---|
| cron (တကယ် run, 06:11 UTC) | ✅ Telegram `1/1` · `wal-…1A.tar.gz` 17782 bytes · state = `…1A` |
| ၂ ကြိမ် ထပ် run | ✅ "ပို့ရန် အသစ် မ ရှိ" (အလကား မ ပို့) |
| ပို့ ကျ | ✅ state မ တိုး · bundle ချန် · rc=1 |
| ဖိုင် ၁၃ → ၁၉ ၏ WAL ၂ ဖိုင် သာ ပို့ (အိုဆုံး base မတိုင်မီက ကျော်) | ✅ |

> ⚠️ **မ ကျန်**: off-site (Telegram/MEGA) bundle ကို **အလိုအလျောက် ဖျက်ခြင်း မ ရှိ** — ပို့သွားသမျှ
> ရှိနေသည် (gzip ဖြစ်သဖြင့် သေးသည်: ၁ နာရီ ~18–30 KB ငြိမ်နေလျှင်)။ retention လိုလျှင်
> MEGA/Telegram API ဖြင့် ဖျက်သည့် အဆင့် ထပ်ထည့်ရမည်။

## ၁၀။ DB password rotate — instance ၂ ခုလုံး restart ရမည်

`re-app@3002` က `.env` ကို process စတင်ချိန်တွင်သာ ဖတ်သဖြင့် main `re-app` ကိုသာ restart လျှင်
3002 က password အဟောင်းဖြင့် ဆက် ချိတ်၍ `SASL authentication failed` ဖြစ်သည် (၂၀၂၆-၁၂-၀၂ တွင်
တကယ် မိ — 3002 ၏ `/api/health` က DB မထိသဖြင့် 200 ပြသော်လည်း DB လိုသည့် route ကျ)။
`rotate-db-password.sh` က `re-app@*` instance အားလုံးကို restart စေပြီး။
စစ်ရန် — instance တိုင်း `/properties` (DB ထိသည့် SSR page) 200 ဖြစ်ရမည်။
