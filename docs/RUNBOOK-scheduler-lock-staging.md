# RUNBOOK — scheduler leader-lock (instance ၂ ခု · duplicate email · Redis ကျ)

> **အခြေအနေ — ကုဒ် ချိတ်ပြီး (2026-11-28) · ဤ runbook အတိုင်း staging တွင် တကယ် မ run ရသေး။**
> 🆕 **2026-12-01** — production host ပေါ် instance ၂ ခု (3001/3002) ဖြင့် `deploy/two-instance-check.sh` run:
> leader-lock ဖွင့်/`createSchedulerGate` ကုဒ်ထဲ ရှိ/`rateLimit=redis`/uploads sha256 တူ/`{user:null}` ——
> **PASS** (`docs/RUNBOOK-P0.md` §၄.၇)။ **သို့သော်** ဤ runbook §၄.၃ ၏ **duplicate email (A+B mail count)** ကို
> မ တိုင်းရသေးသဖြင့် “duplicate မ ဖြစ်” ကို တိုက်ရိုက် သက်သေ မ ရသေး (lock/gate ရှိခြင်းက သွယ်ဝိုက် သက်သာ)। `index.js` က job ၆ ခုကို
> leader-lock ဖြင့် ပတ်ပြီးပါပြီ (`lib/schedulerGate.js` · `SINGLE_INSTANCE=1` rollback ပါ ·
> `test/scheduler-gate.test.js` 12/12) — ထို့ကြောင့် §၄ သည် baseline မ ဟုတ်တော့ဘဲ **မျှော်မှန်း ၁ လိုင်း** ဖြစ်သည်၊
> ထို ကိန်းကို staging တွင် တကယ် မ တိုင်းရသေး။
> ရည်ရွယ်ချက် — staging တွင် instance **၂ ခု** (3001/3002) + Redis ဖွင့်ပြီး ① duplicate email ပို့/မ ပို့ ကို
> တိုင်းရန် ② Redis ကျလျှင် scheduler များ ဘယ်လို ပြုမူသည်ကို သိရန်။
> ရင်းမြစ် — `docs/ARCHITECTURE-REVIEW.md` §၂.၄ B3 · §၂.၅ (bottleneck အဆင့် ၁) · `server/src/lib/schedulerLock.js` ·
> `docs/RUNBOOK-P0.md` (ပုံစံ)။
>
> ✅ **ကုဒ် ချိတ်ပြီး (2026-11-28) — အဆင့် ၆ ပြီးပြီ။** `index.js` က job ၆ ခုလုံးကို
> `lib/schedulerGate.js` → `lib/schedulerLock.js` မှတဆင့် run သည်; `SINGLE_INSTANCE=1` က rollback လမ်း။
> ထို့ကြောင့် —
> - §၅ (lock module ကိုယ်တိုင် စမ်း) သည် **module level** အထောက်အထား အဖြစ် ဆက်အသုံးဝင်သည်
>   (index.js မှတဆင့် စမ်းလိုလျှင် §၄.၃ ကို သုံး)။
> - §၄ (duplicate email) သည် **ချိတ်ပြီးသား ကုဒ်ဖြင့် မျှော်မှန်း ၁ လိုင်း** — ဒါပေမယ့်
>   **staging တွင် တကယ် မ တိုင်းရသေး** (ထို ကိန်း မ ရှိသေးသဖြင့် “သက်သေပြီ” ဟု မ သတ်မှတ်ရ)။

---

## ၀. အတူတူ အခြေခံ

### ၀.၁ ပတ်ဝန်းကျင် (ဤ runbook တွင် သုံးမည့် အစိတ်အပိုင်း)

| အချက် | တန်ဖိုး |
|---|---|
| Host | staging VPS (prod `re-app.service` ကို **လုံးဝ မ ထိ**) |
| App copy | `/opt/realestate-staging` (`$APP` ဟု ခေါ်မည်) · ကုဒ် သည် ဤ branch အတိုင်း |
| Node | 20.x (`node -v`) |
| Port | instance A **3001** · instance B **3002** (အခြား service များ 3001 ကို မ ကိုင်ရ) |
| DB | **staging DB** (`$APP/server/.env` ၏ `DATABASE_URL`) — prod DB ကို လုံးဝ မ သုံးရ |
| Redis | `redis-server` (7.x) · `127.0.0.1:6379/0` · `REDIS_URL=redis://127.0.0.1:6379/0` |
| Health | `http://127.0.0.1:3001/api/health` → `{ ok, time, rateLimit, cpu, corsOrigins }` — `rateLimit` က Redis ချိတ်မှ `'redis'` ဖြစ်သည် |
| Email | **အစစ် မ ပို့ရ** — `MAIL_DEV_CONSOLE=1` ⇒ `[mail:dev] → <to> · <subject>` ဟု log ထဲသာ ရေးသည် (`server/src/lib/mail.js` `sendMail`) |
| Lock module | `server/src/lib/schedulerLock.js` — `createSchedulerLock({ getRedis, env, log, now, instanceId })` · `withLeader(job, ttl, fn)` · `SET sched:lock:<job> <token> PX <ttl> NX` · Lua compare-and-delete |

### ၀.၂ ရှိပြီးသား အစိတ်အပိုင်း — ဘယ်ဟာကို ဘယ်လို သုံးမည်

| လိုအပ်ချက် | ရှိပြီးသား | ဤ runbook တွင် |
|---|---|---|
| leader-lock | `lib/schedulerLock.js` (`createSchedulerLock`) | §၅ တွင် **real Redis** ဖြင့် process ၂ ခု ပြိုင် စမ်း |
| job များ | `index.js` — alerts 10min · follow-up 1h · plan-expiry 1h · cloud backup · temp sweeper 3h · view-log 6h | §၄ တွင် alerts job ကိုသာ အဓိက ကြည့် |
| Mail observable | `MAIL_DEV_CONSOLE=1` ⇒ `[mail:dev]` log | duplicate တိုင်းသည့် **အဓိက အထောက်အထား** |
| Redis health | `/api/health` ၏ `rateLimit` (`rateLimitBackend()`) | readiness check |
| Unit test | `server/test/scheduler-lock.test.js` (15 case · fake Redis) | §၁ မတိုင်မီ အမြန် စစ် |

### ၀.၃ လုပ်တိုင်း လိုက်နာရန် စည်းမျဉ်း ၈ ချက်

1. **prod ကို မ ထိ** — `re-app.service` · prod DB · prod `.env` ကို လုံးဝ မ ခေါ်ရ။ `$APP` copy သာ။
2. **အစစ် email မ ပို့ရ** — `MAIL_DEV_CONSOLE=1` မပါဘဲ instance မ run ရ။ SMTP setting ကို dummy (`smtp.invalid.test`) သာ ထား။
3. **staging DB သာ** — fixture row များ ထည့်/ဖျက်မည့် နေရာ။ ဖျက်ရန် §၉ တွင် အတိအကျ ပါသည်။
4. Instance run တိုင်း **port 3001/3002** · log `/tmp/sched-a.log` · `/tmp/sched-b.log` · pid `/tmp/sched-{a,b}.pid`။
5. Run မတိုင်မီ `date -u` ကို log ထဲ ထည့်ပါ (duplicate တိုင်းရာတွင် အချိန် လိုသည်)။
6. **secret မ ပြ** — `DATABASE_URL` · `JWT_SECRET` · `REDIS_URL` password ကို terminal/log သို့ မ print ရ (mask သာ)။
7. ပြီးတိုင်း **ဖန်တီးထားသမျှ ဖျက်** — fixture · log · pid · `/tmp/lock-probe.mjs` · (လိုအပ်လျှင်) Redis key များ။
8. ရလဒ်ကို §၁၀ ပုံစံဖြင့် **ချက်ချင်း** ရေးပါ။

---

## ၁. အဆင့် ၀ — ကြိုတင် စစ် (read-only · ၅ မိနစ်)

```bash
cd "$APP/server"
node -v                                  # v20.x
node --test test/scheduler-lock.test.js  # 15/15 ✔ — module ကိုယ်တိုင် မှန်
redis-cli ping                           # Redis မ တက်ရသေး ⇒ PONG မ ရ — §၂ တွင် တင်
ss -ltnp | grep -E ':300[12]\b' || echo "3001/3002 လွတ် ✔"
df -h / | tail -1                        # ≥ 200 MB လွတ်
```

DB ကို သာ ဖတ်သည် (secret မ ပြ):

```bash
psql "$DATABASE_URL" -Atc "select current_database(), count(*) from property_alerts" 
psql "$DATABASE_URL" -Atc "select key, value from settings where key in ('smtp_enabled','smtp_host')"
```

စစ်ရန် — ① `current_database` သည် staging ဖြစ်ရ (prod မဟုတ်) ② `smtp_host` ကို ဤ runbook တွင် dummy သို့ ပြောင်းမည် (အစစ် SMTP ကို မ ခေါ်ရ) ③ port ၂ ခု လွတ်ရ။

---

## ၂. အဆင့် ၁ — Redis တင် (၅ မိနစ် · lock မှီခို)

```bash
sudo apt-get update && sudo apt-get install -y redis-server

# localhost သာ နားထောင်ရ — ပြင်ပ မ ဖွင့်ရ
sudo sed -i 's/^# *bind .*/bind 127.0.0.1 ::1/' /etc/redis/redis.conf
sudo sed -i 's/^# *appendonly .*/appendonly no/' /etc/redis/redis.conf
sudo systemctl restart redis-server
redis-cli ping                    # PONG
redis-cli config get appendonly   # no  — lock key သည် ephemeral (restart လျှင် ပျောက်သည် · ကောင်း)
redis-cli dbsize                  # 0 ဖြစ်ရ (အခြား app မ သုံးရ)
```

⚠️ `appendonly no` ⇒ Redis restart လုပ်လျှင် lock key အားလုံး ပျောက်သည်။ ထို အခိုက်အတန့်တွင်
instance ၂ ခုလုံး lock ရနိုင်သည် (duplicate window) — §၈ တွင် တိုင်းမည်။

**rate-limit လည်း Redis သို့ ကူးသည်** — ဤ staging တွင် `REDIS_URL` ထားသဖြင့် `/api/health` ၏
`rateLimit` က `'redis'` ပြရမည်။ မ ပြလျှင် `REDIS_URL` မရောက်ခြင်း ဖြစ်သည် (§၃.၂ စစ်)။

---

## ၃. အဆင့် ၂ — instance ၂ ခု တင် (၁၀ မိနစ်)

### ၃.၁ `.env` override ကို နားလည်ရန် (အမှား အများဆုံး ဖြစ်သည့် နေရာ)

`server/src/lib/loadEnv.js` က **`server/.env` ကို process env ထက် ဦးစားပေး** သည်။
ထို့ကြောင့် `PORT=3002 node src/index.js` သည် `.env` ထဲ `PORT=3001` ရှိလျှင် **3001 ပဲ တက်မည်**။
ဖြေရှင်းချက် — `DOTENV_NO_OVERRIDE=1` ထည့်ပါ (ထိုအခါ env က ဦးစားပေးသည်):

```bash
cd "$APP/server"
export DOTENV_NO_OVERRIDE=1
export REDIS_URL=redis://127.0.0.1:6379/0
export MAIL_DEV_CONSOLE=1          # 🔴 အစစ် email ပို့ခြင်းကို ပိတ်သည် — မ ဖျက်ရ
```

### ၃.၂ နှစ်ခု တင်

```bash
date -u
PORT=3001 node src/index.js > /tmp/sched-a.log 2>&1 & echo $! > /tmp/sched-a.pid
PORT=3002 node src/index.js > /tmp/sched-b.log 2>&1 & echo $! > /tmp/sched-b.pid
sleep 10

for p in 3001 3002; do
  echo -n "$p → "; curl -fsS "http://127.0.0.1:$p/api/health" | head -c 200; echo
done
```

စစ်ရန် —
- နှစ်ခုလုံး **`ok:true`** နှင့် **`rateLimit":"redis"`** (Redis ချိတ်ပြီ)
- `grep -c "Real Estate API running" /tmp/sched-a.log /tmp/sched-b.log` → ၁ စီ
- `grep -E "overrid|PORT" /tmp/sched-a.log | head` → PORT override warning မ ရှိရ (ရှိလျှင် `DOTENV_NO_OVERRIDE` မ ရောက်)
- log ထဲ `JWT_SECRET` ကျရှုံး · `ECONNREFUSED 5432` မ ရှိရ

### ၃.၃ log ကို စောင့်ကြည့်

```bash
tail -f /tmp/sched-a.log /tmp/sched-b.log | grep -E "\[mail:dev\]|\[sched-lock\]|\[alertJob\]|\[cloud-backup\]"
```

---

## ၄. အဆင့် ၃ — duplicate email တိုင်း (lock ချိတ်ပြီး ⇒ **မျှော်မှန်း ၁ လိုင်း**)

> ကုဒ် ချိတ်ပြီးဖြစ်သဖြင့် ဤအဆင့်က **verify** ဖြစ်သည် (baseline မ ဟုတ်)။ A+B ရေတွက်ချက်
> **၁** မဟုတ်လျှင် lock မ ရောက်ခြင်း / `SINGLE_INSTANCE=1` ပါနေခြင်း — §၁၀ တွင် စစ်။

### ၄.၁ SMTP ကို dummy သို့ ချိန် (network မ ထွက်စေရ)

`getSmtpConfig()` သည် `smtp_enabled=1` + `smtp_user`/`smtp_pass` ရှိမှ config ပြန်သည်။
`MAIL_DEV_CONSOLE=1` က `sendMail` ကို SMTP မတိုင်မီ ရပ်သဖြင့် **host ကို အစစ် မ ဖြစ်စေရ**။

```bash
psql "$DATABASE_URL" <<'SQL'
INSERT INTO settings(key, value) VALUES
  ('smtp_enabled','1'), ('smtp_host','smtp.invalid.test'), ('smtp_port','587'),
  ('smtp_user','staging@example.test'), ('smtp_pass','dummy-not-a-secret')
ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;
SQL
```

⚠️ `smtp_pass` သည် dummy ဖြစ်သည် (အစစ် secret မ ထည့်ရ)။ Boot-time plaintext-secret scan က
သတိပေးချက် ထုတ်နိုင်သည် — ဤ staging တွင် ပုံမှန်။

### ၄.၂ fixture — subscription ၁ ခု + listing ၁ ခု (township တူ)

```bash
psql "$DATABASE_URL" <<'SQL'
BEGIN;
INSERT INTO properties (title, township, region, purpose, type, price, currency, is_active, created_at)
VALUES ('SCHEDLOCK-STAGING-FIXTURE', 'StagingLockTsp', 'Yangon', 'sale', 'condo', 100000000, 'MMK', true, now())
-- ② type ကို 'condo' ထားသည် — schema ၏ CHECK သည် ('house','condo','land','farm','shop','office','other') သာ လက်ခံသည်
RETURNING id;
INSERT INTO property_alerts (email, township, active, created_at)
VALUES ('sched-lock-staging@example.test', 'StagingLockTsp', true, now())
RETURNING id;
COMMIT;
SQL
```

listing insert ကျလျှင် (NOT NULL column ရှိလျှင်) — Admin UI မှ listing အသစ် တင်ပြီး township ကို
`StagingLockTsp` ထားပါ (fixture နှင့် အတူတူ ရလဒ်)။

### ၄.၃ round တစ်ခု တိုင်း

```bash
# subscription ကို ပြန်ဖွင့် (last_notified_at ရှိလျှင် job က ကျော်သည်)
psql "$DATABASE_URL" -c "UPDATE property_alerts SET last_notified_at = NULL WHERE email = 'sched-lock-staging@example.test'"

# instance နှစ်ခုလုံးကို တစ်ချိန်တည်း ပြန်စ (boot ချိန် runAlertJob() ကို နှစ်ခုလုံး ခေါ်သည်)
kill $(cat /tmp/sched-a.pid) $(cat /tmp/sched-b.pid); sleep 2
PORT=3001 node src/index.js > /tmp/sched-a.log 2>&1 & echo $! > /tmp/sched-a.pid
PORT=3002 node src/index.js > /tmp/sched-b.log 2>&1 & echo $! > /tmp/sched-b.pid
sleep 20

echo "A: $(grep -c '\[mail:dev\] → sched-lock-staging@example.test' /tmp/sched-a.log)"
echo "B: $(grep -c '\[mail:dev\] → sched-lock-staging@example.test' /tmp/sched-b.log)"
```

**မျှော်မှန်း (ယခု ကုဒ် · lock မ ချိတ်)** — A: 1 · B: 1 ⇒ **စုစုပေါင်း ၂ = duplicate** (baseline အထောက်အထား)။
`last_notified_at` update က တစ်ခုနှင့်တစ်ခု နှောင့်ယှက်နိုင်သဖြင့် **round ၃ ခု** လုပ်ပြီး ရလဒ် တူ/မ တူ ကို မှတ်ပါ။
B က `0` ဖြစ်နေလျှင် race (B က `last_notified_at` update ပြီးမှ ဖတ်ခြင်း) — §၅ ၏ lock probe က **deterministic** အထောက်အထား ဖြစ်သည်။

---

## ၅. အဆင့် ၄ — lock module ကိုယ်တိုင် စမ်း (real Redis · deterministic · ၁၅ မိနစ်)

> `index.js` မှတဆင့် မ စမ်းဘဲ module ကို **process ၂ ခု** ဖြင့် တိုက်ရိုက် စမ်းသည် (lock semantics ကို
> job/timer နှင့် ကင်းကင်း သီးသန့် ကြည့်ရန်)။ `/tmp` ထဲ ဖိုင် သာ — repo ကို မ ထိ။

### ၅.၁ harness

```bash
cat > /tmp/lock-probe.mjs <<'JS'
// staging probe — schedulerLock ကို real Redis ဖြင့် စမ်း (repo ကို မ ပြင်ရ)
import { pathToFileURL } from 'node:url';
const { createSchedulerLock } = await import(pathToFileURL(process.env.LOCK_MODULE).href);

const holdMs = Number(process.env.HOLD_MS || 3000);
const id = process.env.INSTANCE_ID || 'probe';
const lock = createSchedulerLock({ env: process.env, instanceId: id });
const r = await lock.withLeader('probe', Number(process.env.TTL_MS || 20000), async () => {
  console.log(`[probe ${id}] ran · hold ${holdMs}ms · backend=${lock.backend}`);
  await new Promise((res) => setTimeout(res, holdMs));
  console.log(`[probe ${id}] done`);
  return 'ok';
});
console.log(`[probe ${id}] result ${JSON.stringify(r)}`);
JS
export LOCK_MODULE="$APP/server/src/lib/schedulerLock.js"
```

### ၅.၂ case A — ပြိုင်တူ run ⇒ တစ်ခုတည်း run

```bash
REDIS_URL=redis://127.0.0.1:6379/0 INSTANCE_ID=A HOLD_MS=3000 node /tmp/lock-probe.mjs > /tmp/probe-a.log 2>&1 &
REDIS_URL=redis://127.0.0.1:6379/0 INSTANCE_ID=B HOLD_MS=3000 node /tmp/lock-probe.mjs > /tmp/probe-b.log 2>&1 &
wait
cat /tmp/probe-a.log /tmp/probe-b.log
redis-cli keys 'sched:lock:*' | wc -l     # 0 — release ပြီး
```

**မျှော်မှန်း** — `ran` လိုင်း **၁** ခုတည်း · ကျန်တစ်ခုက `{"ran":false,"skipped":"held"}` ⇒ **PASS**

### ၅.၃ case B — holder ကို `kill -9` ⇒ TTL ကုန်မှ ကျန်တစ်ခု ရ

```bash
REDIS_URL=redis://127.0.0.1:6379/0 INSTANCE_ID=A HOLD_MS=20000 TTL_MS=12000 node /tmp/lock-probe.mjs > /tmp/probe-a.log 2>&1 &
PA=$!; sleep 2
redis-cli pttl sched:lock:probe        # ~10000 (ms ကျန်)
kill -9 $PA; sleep 1
REDIS_URL=redis://127.0.0.1:6379/0 INSTANCE_ID=B HOLD_MS=500 node /tmp/lock-probe.mjs > /tmp/probe-b.log 2>&1
cat /tmp/probe-b.log
```

**မျှော်မှန်း** — kill ပြီးချင်း ချက်ချင်း run လျှင် `skipped:"held"` (TTL ကျန်) · TTL ကုန်ပြီးနောက် (၁၂ စက္ကန့်) run ⇒ `ran:true`။

### ၅.၄ case C — token မှန် (RELEASE) နှင့် TTL server-side ဖြစ်ကြောင်း

```bash
redis-cli pttl sched:lock:probe         # PX ဖြင့် သတ်မှတ်ထားသဖြင့် ~ms တန်ဖိုး
redis-cli get  sched:lock:probe         # token = "<host>:<pid>:probe:<uuid>"
```

**မျှော်မှန်း** — key ကို ဖတ်လျှင် token ပုံစံ မြင်ရ · `pttl` > 0 (server-side expiry ရှိ) · ကိုယ် မ ဟုတ်သူ ဖျက်လျှင် မ ပျောက် (`scheduler-lock.test.js` က unit level တွင် ကာထားသည်)။

---

## ၆. အဆင့် ၅ — ချိတ်ခြင်း — ✅ **ပြီးပြီ (2026-11-28)**

> `index.js` တွင် job ၆ ခုလုံး `createSchedulerGate` ဖြင့် ပတ်ပြီးပါပြီ — ဤအပိုင်းကို **ကိုးကား** အဖြစ် ထားသည်
> (ကုဒ် တကယ်ရှိသည့် ပုံစံကို ပြရန်)။ ကျန်သည်က staging တွင် §၄.၃ ကို ပြန် run ပြီး
> **A+B = ၁ လိုင်း** ဖြစ်ကြောင်း တိုင်းရန်သာ (ထို တိုင်းတာချက် မ ရသေး)။
> ယခု ကုဒ် (`server/src/index.js`) —

```js
// server/src/index.js — ထိပ်တွင်
import { schedulerLock } from './lib/schedulerLock.js';
import { createSchedulerGate } from './lib/schedulerGate.js';

// app.listen callback ထဲတွင်
const gate = createSchedulerGate({ lock: schedulerLock, disabled: SCHED_LOCK_OFF });
const alertsJob = gate('property-alerts', 8 * 60 * 1000)(runAlertJob);
setInterval(alertsJob, ALERT_INTERVAL);
// start* သုံးခု — ကိုယ်ပိုင် timer ရှိသဖြင့် `wrap` ဖြင့် ပတ်သည်
startTempSweeper({ wrap: gate('temp-sweeper', 150 * 60 * 1000) });
```

TTL အကြံပြုချက် (interval ထက် ၂၀% နည်းရ — job ပြီးဆုံးချိန် တွဲ မကျစေရ):

| job | interval | ttl |
|---|---|---|
| alert | 10 min | 8 min |
| follow-up · plan-expiry | 1 h | 50 min |
| cloud backup | settings `hours` (default 24h) | `hours*0.8` · ကြာလျှင် `renew()` |
| temp sweeper | 3 h | 2.5 h |
| view-log cleanup | 6 h | 5 h |

ချိတ်ပြီးနောက် **§၄.၃ ကို ပြန် run** — **မျှော်မှန်း A+B = ၁ လိုင်း** (ကျန်တစ်ခုက skip)။

---

## ၇. အဆင့် ၆ — **Redis ကျလျှင် ဘာဖြစ်မည်** (ဤ runbook ၏ အဓိက မေးခွန်း)

### ၇.၁ အခြေအနေ ၃ မျိုး (module ၏ တကယ့် အပြုအမူ)

| အခြေအနေ | `schedulerLock` အပြုအမူ | job | duplicate |
|---|---|---|---|
| `REDIS_URL` **မ ထား** | memory mode (process တစ်ခုစီ) | run သည် (ယခ် အပြုအမူ အတိုင်း) | ✅ ဖြစ်နိုင် |
| `REDIS_URL` ထား · Redis **ကျ** · default (`skip`) | fail-closed ⇒ `{ran:false, skipped:'error'}` · warn ၁ မိနစ်လျှင် ၁ ကြိမ် | **မ run** (job အားလုံး ရပ်) | ❌ မ ဖြစ် (သို့) email မ ရောက် |
| Redis ကျ · `SCHED_LOCK_FAIL=run` | fail-open ⇒ run သည် | run သည် | ✅ ဖြစ်နိုင် |

> fail-closed ဆိုသည်မှာ alerts · follow-up · plan-expiry · cloud backup · temp sweeper · view-log **အားလုံး** ရပ်သည်။
> ထို အခြေအနေတွင် **log ကို အချိန်မှန် ကြည့်ရမည်** — မကြည့်လျှင် email မ ပို့ခြင်းကို သတိမထားမိနိုင်။

### ၇.၂ စမ်းရန် အဆင့် (Redis ကို ရပ်ခြင်း — staging သာ)

```bash
# ① instance ၂ ခု ကို default (skip) ဖြင့် တင် (SCHED_LOCK_FAIL မ ထား)
sudo systemctl stop redis-server
redis-cli ping 2>&1 | head -1              # Could not connect ⇒ ကျပြီ

# ② health ကို ကြည့် — rate-limit က memory သို့ ပြန်ကျသည် (app မ ရပ်)
curl -fsS http://127.0.0.1:3001/api/health; echo

# ③ job တစ်ခု run ဖြစ်/မ ဖြစ် စစ် (alert job ကို စောင့်ရန် ၁၀ မိနစ်၊ သို့ instance ပြန်စ)
psql "$DATABASE_URL" -c "UPDATE property_alerts SET last_notified_at = NULL WHERE email = 'sched-lock-staging@example.test'"
kill $(cat /tmp/sched-a.pid); PORT=3001 node src/index.js > /tmp/sched-a.log 2>&1 & echo $! > /tmp/sched-a.pid
sleep 20
grep -E "\[sched-lock\]|\[mail:dev\] → sched-lock-staging" /tmp/sched-a.log | head -5
```

**မျှော်မှန်း (ချိတ်ပြီးသားဖြစ်လျှင်)** — `[sched-lock] redis မရ … ⇒ alert skip` လိုင်း · `[mail:dev]` လိုင်း **၀** ⇒ fail-closed မှန်။
**(lock ချိတ်ပြီး · 2026-11-28)** — `[mail:dev]` လိုင်း **၀** ဖြစ်ရမည်; ရှိနေလျှင်
`SINGLE_INSTANCE=1` ပါနေခြင်း သို့ `REDIS_URL` မ ရောက်ခြင်း (§၁၀) ကို စစ်ပါ။

### ၇.၃ `SCHED_LOCK_FAIL=run` ဖြင့် ပြန်စမ်း

```bash
kill $(cat /tmp/sched-a.pid); sleep 1
SCHED_LOCK_FAIL=run PORT=3001 node src/index.js > /tmp/sched-a.log 2>&1 & echo $! > /tmp/sched-a.pid
sleep 20
grep -E "\[sched-lock\]" /tmp/sched-a.log | head -3
```

**မျှော်မှန်း** — `[sched-lock] redis မရ … SCHED_LOCK_FAIL=run ⇒ alert ကို run` + `[mail:dev]` လိုင်း ရှိ ⇒ fail-open အလုပ်လုပ်။

### ၇.၄ ပြန်ကောင်းလာခြင်း (recovery)

```bash
sudo systemctl start redis-server && sleep 2 && redis-cli ping
# cooldown ၃၀ စက္ကန့် + နောက် tick (≤10 မိနစ်) ကို စောင့်
sleep 40
curl -fsS http://127.0.0.1:3001/api/health | grep -o '"rateLimit":"[a-z]*"'
grep -c "\[sched-lock\] redis မရ" /tmp/sched-a.log    # တိုးမ နေရ (နောက် tick တွင် lock ပြန်ရ)
```

**မျှော်မှန်း** — `rateLimit":"redis"` ပြန်ဖြစ် · နောက် tick တွင် job run (mail ၁ လိုင်း) · `sched-lock` error log တိုးမ နေ။

### ၇.၅ Redis restart ကြောင့် lock ပျောက်သည့် window

```bash
redis-cli set sched:lock:probe dummy PX 60000 NX   # lock ရှိကြောင် အတု
sudo systemctl restart redis-server && sleep 2
redis-cli get sched:lock:probe                      # (nil) ⇒ key ပျောက်
```

**မျှော်မှန်း** — restart ချိန် lock အားလုံး ပျောက်သဖြင့် **တိုတောင်းသည့် duplicate window** ရှိသည် (appendonly no)။
လိုအပ်လျှင် `appendonly yes` သုံးနိုင်သည် — သို့သော် lock သည် ephemeral ဖြစ်သဖြင့် ဤ window ကို **လက်ခံနိုင်သည့် အဆင့်** တွင် မှတ်တမ်းတင်ပါ။

---

## ၈. အဆင့် ၇ — ရှင်းလင်း (မဖြစ်မနေ)

```bash
kill $(cat /tmp/sched-a.pid) $(cat /tmp/sched-b.pid) 2>/dev/null; sleep 1
ss -ltnp | grep -E ':300[12]\b' || echo "instance ရပ် ✔"

psql "$DATABASE_URL" <<'SQL'
DELETE FROM property_alerts WHERE email = 'sched-lock-staging@example.test';
DELETE FROM properties      WHERE title = 'SCHEDLOCK-STAGING-FIXTURE';
DELETE FROM settings        WHERE key IN ('smtp_enabled','smtp_host','smtp_port','smtp_user','smtp_pass');
SQL

redis-cli --scan --pattern 'sched:lock:*' | wc -l     # 0
rm -f /tmp/sched-a.log /tmp/sched-b.log /tmp/sched-a.pid /tmp/sched-b.pid \
      /tmp/lock-probe.mjs /tmp/probe-a.log /tmp/probe-b.log
```

⚠️ `smtp_*` သည် staging တွင် မူလ တန်ဖိုး ရှိခဲ့လျှင် **ဖျက်မည် မဟုတ်** — ပြန်ထည့်ပါ (မူလ တန်ဖိုးကို §၁ တွင် ကြိုတင် မှတ်ထားရမည်)။

---

## ၉. အထောက်အထား မှတ်တမ်း ပုံစံ

| ရက် (UTC) | case | instance | မျှော်မှန်း | တကယ် | ရလဒ် |
|---|---|---|---|---|---|
| _YYYY-MM-DD_ | §၅.၂ lock ပြိုင် | A + B | ran ၁ ခုတည်း | _ran N · skipped M_ | _PASS / FAIL_ |
| _YYYY-MM-DD_ | §၅.၃ kill -9 | A → B | TTL ကုန်မှ run | _s_ | _PASS / FAIL_ |
| _YYYY-MM-DD_ | §၄.၃ duplicate (မ ချိတ်) | A + B | ၂ လိုင်း | _N_ | _PASS (baseline)_ |
| _YYYY-MM-DD_ | §၆ duplicate (ချိတ်ပြီး) | A + B | ၁ လိုင်း | _N_ | _PASS / FAIL_ |
| _YYYY-MM-DD_ | §၇.၂ Redis ကျ (skip) | A | mail ၀ · skip log | _N_ | _PASS / FAIL_ |
| _YYYY-MM-DD_ | §၇.၃ Redis ကျ (run) | A | mail ≥ ၁ · run log | _N_ | _PASS / FAIL_ |
| _YYYY-MM-DD_ | §၇.၄ recovery | A | rateLimit redis · mail ၁ | _—_ | _PASS / FAIL_ |

---

## ၁၀. ကျရှုံးလျှင် (FAIL) — အဆင့်လိုက် စစ်

| ရောဂါလက္ခဏာ | စစ်ရန် |
|---|---|
| instance B က 3001 ပဲ တက် | `DOTENV_NO_OVERRIDE=1` မ ရောက် (`.env` က override) — §၃.၁ |
| `rateLimit` က `'memory'` | `REDIS_URL` မ ရောက် · Redis မ တက် · `redis-cli ping` |
| lock probe နှစ်ခုလုံး `ran` | Redis မှာ key မ ရောက် (db အမှား · `redis-cli dbsize`) · သို့ `.env` က `REDIS_URL` ကို လွှမ်းမိုး |
| cache/ban နှစ်ဖက် မ ကိုက် | `REDIS_URL` နှစ်ခုလုံး တူ/မ တူ · `node --test test/redis-two-instance.test.js` (local သက်သေ) · `redis-cli --scan --pattern 'cache:*' \| head` |
| duplicate မ ထွက် (baseline တွင်) | `last_notified_at` update race · township မ ကိုက် · listing `created_at` ၂၄ နာရီ ကျော် · SMTP config null ⇒ email လမ်း မ ခေါ် |
| `[mail:dev]` မ ပေါ် ဘဲ SMTP error | `MAIL_DEV_CONSOLE=1` မ ရောက် ⇒ **အစစ် SMTP သို့ ကြိုးစား** — ချက်ချင်း ရပ်ပါ |
| job အားလုံး ရပ် (Redis ကျချိန်) | fail-closed မှန် — log ရှိ/မ ရှိ စစ် · လိုအပ်လျှင် `SCHED_LOCK_FAIL=run` |

---

## ၁၁. ဤ runbook ၏ ကန့်သတ်ချက် (မစစ်နိုင်ခဲ့ / မ ပါဝင်)

1. **ကုဒ် ချိတ်ပြီး (2026-11-28) ဒါပေမယ့် staging တွင် တကယ် မ run ရသေး** ⇒ §၄ ၏ “A+B = ၁ လိုင်း” ကို
   ကုဒ်/unit test (`test/scheduler-gate.test.js` 12/12) မှ သာ အာမခံထားသည် — တကယ့် instance ၂ ခု အထောက်အထား မ ရှိ။
2. **အစစ် SMTP မ စမ်း** — `MAIL_DEV_CONSOLE=1` ဖြင့် log သာ (ပို့ခြင်း latency/bounce မ တိုင်း)။
3. **Redis single node** — failover/sentinel · cluster မ ပါဝင်။ Redis ကျလျှင် job ရပ်ခြင်းကို လက်ခံသည့် မူဝါဒ ဖြစ်သည်။
4. **နာရီ skew** — TTL ကို Redis server-side သတ်မှတ်သဖြင့် မ ထိသင့်သော်လည်း instance ၂ ခု၏ နာရီ ကွာခြားမှုကို **တကယ် မ စမ်း**။
5. **load test မ ပါ** — 2 vCPU · request များပြားချိန် scheduler နှေးခြင်း မ တိုင်း။
6. **cloud backup / Telegram** — ဤ runbook တွင် alerts job ကိုသာ အဓိက စစ်သည်။ backup timer ကို ချိတ်လျှင် TTL `hours*0.8` နှင့် `renew()` ကို သီးခြား စမ်းရမည်။

---

## ၁၂. alert claim (`property_alert_sends`) — ရှင်းလင်းရေး

### ၁၂.၁ ရောဂါ — crash ကြောင့် ကျန်သည့် claim

`property_alert_sends` သည် **PK (alert_id, property_id)** ဖြင့် “ပို့ပြီး/ပို့နေဆဲ” ကို မှတ်သည် (migration 043)။
claim row ကို **ပို့မီ** တင်သဖြင့် ပို့နေချိန် process ကျ/`kill -9`/OOM ဖြစ်လျှင် ထို row က ကျန်ခဲ့ပြီး
duplicate ကို ကာကွယ်သော်လည်း **ထို (alert, property) တွဲကို ထာဝရ “ပို့ပြီး” ကဲ့သို့** ဖြစ်စေသည် (Postgres တွင် TTL မ ရှိ)။

### ၁၂.၂ အလိုအလျောက် ရှင်းခြင်း (ကုဒ် ထဲ ပါပြီ · 2026-11-28)

`runAlertJob()` သည် **run တိုင်း အစတွင်** ဟောင်းသော claim များကို ရှင်းသည်:

```sql
DELETE FROM property_alert_sends WHERE created_at < now() - make_interval(hours => $1);
```

| env | default | အဓိပ္ပာယ် |
|---|---|---|
| `ALERT_CLAIM_STALE_HOURS` | **6** | ဤ ကြာချိန်ထက် ဟောင်းသော claim ကို ရှင်း (ထို တွဲ နောက် run တွင် ပြန် ပို့နိုင်) |

- ကြာချိန် ၆ နာရီသည် listing query ၏ **၂၄ နာရီ window** အတွင်း ဖြစ်သဖြင့် crash ခံခဲ့သည့် စာရင်းကို နောက် run တွင် အမှန် ပြန် ပို့နိုင်သည်။
- ဇယားက ဟောင်းသော row ကို ၆ နာရီထက် မ သိမ်းသဖြင့် **ကြီးထွားမ လာ** (idempotency လိုသည့် အချိန်ကာလမှာ lock TTL ၈ မိနစ်ခန့်သာ)။
- ဇယား မ ရှိသေး (migration မ တင်ရသေး · `42P01`) လျှင် ရှင်းခြင်းကို တိတ်တဆိတ် ကျော် — job မ ရပ်။

**စစ်ဆေးပုံ** — log တွင် `[alertJob] ဟောင်း claim ရှင်းမ ရပါ: …` မ ရှိရ။
DB တွင်: `SELECT count(*) FROM property_alert_sends WHERE created_at < now() - interval '6 hours';` ⇒ **0** ဖြစ်သင့်။

### ၁၂.၃ လက်ဖြင့် ရှင်းခြင်း (တိကျသည့် တွဲ တစ်ခုသာ)

အသုံးပြုသူ တစ်ဦးက “alert မ ရဘူး” ဟု ဆိုလာပြီး crash ဖြစ်ခဲ့သည်ကို သိရလျှင်:

```bash
# ① ဟောင်းသော claim များကို ကြည့် (ဖတ်ရုံ)
psql "$DATABASE_URL" -c "SELECT alert_id, property_id, created_at FROM property_alert_sends\
  WHERE created_at < now() - interval '1 hour' ORDER BY created_at LIMIT 50;"

# ② ထို alert အတွက် ကျန်သည့် claim အားလုံး ရှင်း (နောက် run တွင် ပြန် ကြိုးစားမည်)
psql "$DATABASE_URL" -c "DELETE FROM property_alert_sends WHERE alert_id = <ALERT_ID>;"

# ③ (ရွေးချယ်) watermark ကြောင့် စာရင်းကို ကျော်နေလျှင် watermark ကိုပါ ရှင်း
psql "$DATABASE_URL" -c "UPDATE property_alerts SET last_notified_at = NULL WHERE id = <ALERT_ID>;"
```

⚠️ `DELETE FROM property_alert_sends;` (အားလုံး) ကို မ လုပ်ပါနှင့် — idempotency ကို ယာယီ ဖျက်သလို
ဖြစ်ပြီး နောက် run တွင် ပို့ပြီးသား စာရင်းများ ထပ် ပို့နိုင်သည်။ ရှင်းလိုလျှင် **ဟောင်းသော row** (`created_at < …`) သာ။

### ၁၂.၄ ပြန်လည် စမ်းသပ်ရန် (local · DB မ လို)

```bash
cd server && node --test test/alert-idempotency.test.js   # ဟောင်း claim sweep case ပါ (10/10)
```

---

## ၁၃. media shared storage (`UPLOAD_DIR`) — instance ၂ ခု မတင်မီ

### ၁၃.၁ ရောဂါ

`uploads/` (ပုံ · ဗီဒီယို · စာရွက်) သည် default တွင် instance ၏ **local disk** ဖြစ်သည်။
instance ၂ ခု ဖွင့်လျှင် A သို့ တင်ထားသော ဓာတ်ပုံကို B က မ မြင် ⇒ `/uploads/...` ၄✕ 404 ဖြစ်သည်
(DB တွင် ဖိုင် နာမည် ရှိသော်လည်း ဖိုင် မရှိ)။

### ၁၃.၂ ဖြေ — ကုဒ် ထဲ ပါပြီ (2026-11-28)

ယခု တည်နေရာကို `server/src/lib/paths.js` **တစ်နေရာတည်းမှ** ဆုံးဖြတ်သည်:

| env | default | အဓိပ္ပာယ် |
|---|---|---|
| `UPLOAD_DIR` | `<server>/uploads` | ဖိုင် တင်သည့်နေရာ · `/uploads` static · AI ဖတ်သည့်နေရာ **အားလုံး** ဤတန်ဖိုးကို လိုက်သည် |
| `TEMP_DIR` | `os.tmpdir()/umtk-tmp` | backup ZIP · report ကြားဖြတ်ဖိုင် (per-instance ဖြစ်ခြင်း မှန်သည်) |

Boot log တွင် တကယ် သုံးနေသည့် လမ်းကို ပြသည် — `[uploads] /mnt/shared/uploads (UPLOAD_DIR env)`။

### ၁၃.၃ ရွှေ့ခြင်း — အဆင့်လိုက် (ဖိုင် မ ပျောက်စေရ)

```bash
# ① ရပ်ပြီး ဖိုင် အားလုံး ကို shared နေရာသို့ ကူး (rsync -a — မ time-stamp ပျောက်)
sudo systemctl stop re-app
sudo mkdir -p /mnt/shared/uploads
sudo rsync -a --info=progress2 /opt/umtknewapp/server/uploads/ /mnt/shared/uploads/

# ② ပိုင်ရှင်/ခွင့်ပြုချက် — service user (ဥပမာ `umtk`) က ရေး/ဖတ်နိုင်ရ
sudo chown -R umtk:umtk /mnt/shared/uploads

# ③ .env တွင် ထည့်ပြီး စတင်
#     UPLOAD_DIR=/mnt/shared/uploads
sudo systemctl start re-app
sudo journalctl -u re-app -n 30 | grep '\[uploads\]'   # လမ်း မှန်/မ မှန် စစ်

# ④ စစ်ဆေး — အဟောင်း ဓာတ်ပုံ တစ်ပုံ ရ/မ ရ + အသစ် တင်ပြီး ၂ ဖက်လုံး မြင်/မ မြင်
curl -sI https://<domain>/uploads/photo/<အဟောင်းဖိုင်>.jpg | head -3
```

- **instance ၂ ခု** — `re-app@.service` နှစ်ခုလုံးတွင် **တူညီသော** `UPLOAD_DIR` ထားရမည်
  (`journalctl -u re-app@3002 | grep '\[uploads\]'` ဖြင့် တိုက်စစ်)။
- NFS ဖြစ်လျှင် mount option `hard,intr` နှင့် **mount မရချိန်** app ကို မ စတင်ရ
  (`RequiresMountsFor=/mnt/shared` ကို unit ထဲ ထည့်နိုင်) — မဟုတ်လျှင် app က local ဖိုဒါ အလွတ်ကို
  သုံးမိပြီး ဖိုင် အသစ်များ ပျောက်သည်။
- **rollback** — `.env` မှ `UPLOAD_DIR` ဖျက်ပြီး restart ⇒ ယခင် `<server>/uploads` သို့ ပြန် (ဖိုင် copy လုပ်ထားသဖြင့် မ ပျောက်)။

### ၁၃.၄ စစ်ဆေးရန် (DB မ လို)

```bash
cd server && node --test test/upload-dir-config.test.js   # 6/6 — env ဖြေရှင်းမှု + hardcode guard
```
