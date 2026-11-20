# 📊 တိုင်းတာချက် — 2026-11-18 (production VPS + local)

> ယခင် အစီရင်ခံစာတွင် ❌ (မ တိုင်းနိုင်ခဲ့) ဟု ကျန်ခဲ့သော ၅ ချက်ကို SSH ရရှိပြီးနောက် တိုင်းတာခဲ့သည်။
> ပတ်ဝန်းကျင်: VPS 118.27.151.191 · 2 vCPU Xeon Cascadelake · RAM 3,915 MB · swap 2,047 MB · Redis 7.0.15 · PostgreSQL (20 MB DB)

---

## 1) Load test / QPS capacity ✅

ကိရိယာ: ကိုယ်တိုင်ရေး Node `https` client (keep-alive) · **VPS ပေါ်မှ 127.0.0.1:443** (nginx + TLS + brotli ပါ) · ၁၀ စက္ကန့်/တစ်ကြိမ် · error အားလုံး သုည။

| Endpoint | Concurrency | RPS | p50 | p95 | p99 | max |
|---|---|---|---|---|---|---|
| `/api/health` | 5 | **994** | 4.0 ms | 9.1 ms | 18.3 ms | 30 ms |
| `/api/public/properties?page=1&limit=12` | 5 | **215** | 22.3 ms | 33.1 ms | 44.1 ms | 90 ms |
| `/` (Node SSR home shell) | 5 | **85** | 50.5 ms | 85.7 ms | 103.1 ms | 570 ms |
| `/api/public/properties?page=1&limit=12` | 20 | **205** | 92.4 ms | 130.6 ms | 169.5 ms | 368 ms |

**အနက်ဖွင့်**
- Health ~1,000 rps → nginx + Node overhead သာ (DB မ ထိ)။
- **Properties listing သည် ~200–215 rps တွင် ပြည့်သွားသည်** — concurrency ၅ မှ ၂၀ သို့ တိုးလျှင် RPS မ တိုးဘဲ p50 22 → 92 ms (၄ ဆ) တက် ⇒ **2 vCPU CPU-bound ceiling**။ error မ ရှိ (queue ဖြင့် ခံ)။
- `/` သည် ၈၅ rps — Node က HTML ကို DB မှ dynamic ဖြည့်သဖြင့် အနိမ့်ဆုံး။

## 2) EXPLAIN ANALYZE ✅

Production DB ပေါ် read-only · query တစ်ခုစီ ၂ ကြိမ် (cache warm) · ပြထားသည့် အချိန်သည် ဒုတိယ run။

| Query | Execution | Plan |
|---|---|---|
| listing COUNT (available) | **0.275 ms** | `Index Only Scan using idx_properties_facets` |
| listing page 12 (`ORDER BY created_at`) | **0.064 ms** | `Index Scan using idx_properties_list` + Incremental Sort |
| dashboard properties FILTER agg | **0.124 ms** | `Seq Scan on properties` (79 rows — မှန်ကန်သည်) |
| report transactions GROUP BY month | **0.067 ms** | `Seq Scan on transactions` (9 rows) + Sort |
| sales_stats list (144 rows, LIMIT 200) | **0.473 ms** | `Seq Scan` + Sort |

**ကောက်ချက်** — listing နှစ်ခုလုံး index သုံးသည် · ကျန်မေးခွန်းများသည် row ၁၀၀ အောက် ဇယားများဖြစ်သဖြင့် seq scan သည် optimal (index ထည့်ရန် မ လို)။ အားလုံး **၁ ms အောက်**။

## 3) Server memory / CPU (restart နောက်, T1/T2 deploy ပါ) ✅

| အချက် | တန်ဖိုး |
|---|---|
| Node process RSS | **188 MB** (idle) |
| re-app cgroup memory.current | 424–465 MB (**page cache ပါ ရော** — cgroup v2 က cache ကို ရေတွက်) |
| cgroup memory.peak | 1.1 G (load test အတွင်း page cache တက် — `MemoryHigh` က reclaim လုပ်သည်) |
| MemoryHigh / Max / SwapMax | 1.2 G / 1.5 G / 256 M |
| Load average | 0.01 (idle) → 1.48 (5-conc load test, 2 vCPU) |
| System RAM | used 773 MB · buff/cache 2,481 MB · available 3,142 MB |
| Swap used | 15 MB |

## 4) DB အရွယ်အစား / row count ✅

- DB: **`realestate_db` 20 MB** · **52 tables** · **148 indexes** · migrations 42
- Row အများဆုံး: `activity_logs` 1,217 (416 kB) · `property_history` 454 · `sales_stats` 144 · `settings` 101 · `properties` **82** (368 kB) · `users` 13
- Disk အားဖြင့် အကြီးဆုံး: `property_media` 6.4 MB (35 rows — ပုံများ bytea) 
- PG settings: `max_connections=100` · `shared_buffers=512MB` (2026-11-19 တွင် 512MB — ဤစာကြောင်း၏ မူလ 64MB မှာ ခေတ်မမီ) · `effective_cache_size=4GB` · `work_mem=4MB` · connection အသုံး ၅

## 5) Puppeteer (PDF export) တကယ့် memory ✅

300-row စားပွဲပါ report → PDF (321,991 bytes) · app နှင့် တူညီသော user (`re-app`) ဖြင့် သီးခြား cgroup (`MemoryAccounting=yes`) တွင် တိုင်းတာ။

| အချက် | တန်ဖိုး |
|---|---|
| PDF အရွယ် | 322 KB |
| ပထမ run (Chrome cold launch) | **2,107 ms** |
| ဒုတိယ / တတိယ run (browser reuse) | 627 ms · 655 ms |
| cgroup peak (node + worker + Chrome) | **402 MB** |
| cgroup steady | 366 MB |
| Chrome တစ်ခုတည်း (ခန့်မှန်း) | ~250–280 MB |

**သုံးသပ်ချက်** — `TYPE_LIMIT` ဖြင့် Chrome တစ်ချိန်တည်း ၁ ခုသာ ဖြစ်သဖြင့် PDF အလုပ်တစ်ခုလျှင် **~400 MB** အထိ ကိုင်သည်။ `MemoryMax=1.5 G` အတွင်း အဆင်ပြေ (Chrome ပါ ထည့်တွက်ပြီး)၊ သို့သော် ၂ ခု တပြိုင်နက် မ ဖွင့်ရန် limit ကို မ ဖျက်ရ။

---

## ကန့်သတ်ချက် (တိုင်းတာပုံ၏ အားနည်းချက်)

- Load test ကို **VPS ပေါ်မှ loopback** ဖြင့် လုပ်သဖြင့် internet latency မ ပါ — server capacity ceiling ကို ပြသည်၊ အသုံးပြုသူ ခံစားရသည့် အချိန် မ ဟုတ်။
- Load test ကို ၁၀ စက္ကန့် × ၅/၂၀ concurrency ဖြင့်သာ လုပ်ခဲ့သည် — နာရီကြာ soak test / memory leak ကို မ စစ်နိုင်ခဲ့ပါ။
- PDF memory ကို သီးခြား process ဖြင့် တိုင်းသည် (app ၏ Chrome သည် app cgroup ထဲတွင် ရှိ၍ floor ~400 MB ဖြစ်လာမည်)။
- Load test ပထမ ကြိုးစားမှုသည် HTTP→HTTPS redirect (301) ကို ထိသဖြင့် ရလဒ် မ ယူ — HTTPS ဖြင့် ပြန်လုပ်ထားသည်။

## 6) Authenticated export — HTTP level (route-level) ✅

ယခင် ❌ — admin credential မ ရှိသဖြင့် HTTP မှတဆင့် မ တိုင်းနိုင်ခဲ့သည်။ Local DB admin ကို စကားဝှက် သတ်မှတ်ပြီး cookie session (login → Email OTP → `verify-otp` + `X-CSRF-Token`) ဖြင့် တိုင်းတာ။
ပတ်ဝန်းကျင်: local dev server `127.0.0.1:3001` (Node, CPU pool ON, Chrome warm) · **4 vCPU / 15.9 GB** ကွန်ပျူတာ · run ၃ ကြိမ်/endpoint.

| Endpoint | TTFB (run1 · run2 · run3) | ဖိုင် |
|---|---|---|
| `GET /api/reports/export-data` | 10 ms · 8 ms · 7 ms | 14.5 KB JSON |
| `GET /api/reports/export?tab=transactions` (xlsx) | **1,033 ms** (worker cold) · 33 ms · 49 ms | 8.9 KB |
| `GET /api/reports/export?tab=properties` (xlsx) | 31 ms · 21 ms · 23 ms | 8.2 KB |
| `GET /api/reports/export/pdf?tab=transactions` | **981 ms · 833 ms** | 313 KB |
| `GET /api/reports/export/pdf?tab=properties` | **613 ms · 687 ms** | 280 KB |
| `GET /api/public/download-photo/:file` (1600×1200 JPEG) | **201 ms · 190 ms · 179 ms** | 11 KB → **25 KB** (watermark ရိုက်ပြီး) |

**အနက်ဖွင့်**
- Excel = CPU worker ပေါ်: ပထမ run တွင် worker spawn (1.0 s)၊ ပြီးနောက် **21–49 ms**။
- PDF = Chrome (worker): **0.6–1.0 s** — ဖိုင် ၂၈၀–၃၁၃ KB။ lib-level တိုင်းတာချက် (627–655 ms) နှင့် ကိုက်ညီသည် ⇒ route overhead ~30–80 ms သာ။
- `download-photo` watermark strip: **~180–200 ms** (1600×1200 · sharp composite); output 2.3× ကြီးလာ (11 → 25 KB)။
- PDF route တွင် `rateLimit 5/min` ရှိသည် — run ၃ ခုမြောက်တွင် **429** ပြန်သည် (မှန်ကန်သော အပြုအမူ)။

> ⚠️ ယခင် `download-photo` 500 ဖြစ်ခဲ့သည်မှာ **ပုံ 1×1** ဖြစ်နေသဖြင့် watermark (ပိုကြီး) composite မ ရခြင်း — ကုဒ် မ ဟုတ်၊ ဒေတာ။ ပုံမှန် ဓာတ်ပုံ (1600×1200) တွင် အလုပ်လုပ်သည် ✔။ သို့သော် 1×1 ကဲ့သို့ အလွန်သေးသော ပုံအတွက် watermark ကို ချုံ့ခြင်း မ ရှိသေးပါ (ကျန် gap)။

## 7) CPU offload — production deploy + export-under-load ✅

`79de219` (2026-11-19 01:50 UTC) deploy ပြီးနောက် `umtkrealestate.com` ပေါ်တွင် တိုင်းတာ။ Load ကို VPS loopback (nginx+TLS) မှ ပတ် · export များကို admin session (browser) မှ တပြိုင်နက် လွှတ်။

**`/api/health` → `cpu`**
```json
{"enabled":true,"workers":2,"size":2,"busy":0,"queued":0,"running":{}}
```
export လုပ်နေစဉ် (sample ၂၁ ကြိမ် · ၂၅၀ms) — `maxBusy: 2` · `maxQueued: 1` · `running` တွင် `{"xlsx.file":2}` · `{"pdf.file":1,"xlsx.file":1}` · `{"pdf.file":1}` ⇒ worker thread နှစ်ခုလုံး တကယ် အလုပ်လုပ်ပြီး PDF ကို တစ်ခုချင်း (`TYPE_LIMIT`) ကန့်သတ်ထားသည်။

**Latency — `/api/public/properties?limit=12` @ 5 concurrency, 20s**

| အခြေအနေ | RPS | p50 | p95 | p99 | error |
|---|---|---|---|---|---|
| Baseline (idle) | 227 | 21.20 ms | 31.15 ms | 39.24 ms | 0 |
| **Export ၄၉ ခု + PDF ၂ ခု တပြိုင်နက် (≈၅ စက္ကန့် ထပ်နေ)** | **234** | **20.49 ms** | **29.33 ms** | **37.90 ms** | **0** |

⇒ CPU-bound export များ worker thread ပေါ် ရောက်သဖြင့် **API latency ကျခြင်း မ ရှိ** (baseline နှင့် ကွာခြားမှု noise အတွင်း)။

**Export ရလဒ်များ (အားလုံး 200)**
- PDF: transactions 276 KB · properties 590 KB · timeline 1,509 KB · agents 239 KB · clients 252 KB (4.5–9.2 s — serialized)
- xlsx: 7–25 KB (warm worker တွင် 0.25–0.7 s)

**Memory**
- re-app cgroup: **778 MB** (Chrome ၁ ခု 225 MB + node ~309 MB + cache) · peak 1.1 G · `MemoryMax 1.4 G` အတွင်း ✔
- Chrome browser **တစ်ခုတည်း** ပြန်သုံးသည် (export တစ်ခုစီ Chrome အသစ် မ ဖွင့်)
- ယခင် တိုင်းတာစဉ် ကျန်ခဲ့သော **Chrome orphan ၇ ခု (၁၈.၇ နာရီဟောင်း)** ကို ရှင်းပြီး **~360 MB** ပြန်လွတ် (app ၏ Chrome ကို မ ထိ)

**ကန့်သတ်ချက်** — export ကို admin session ဖြင့် browser မှ လွှတ်သဖြင့် client↔server latency ပါ ပါသည် (loopback load နှင့် တွဲတိုင်း) · ၂၀ စက္ကန့် window သာ · PDF ၂ ခုသာ (route limit ၅/မိနစ်)။

## 8) CPU offload deploy `e083cab` + memory peak ( export ချိန် )

2026-11-19 02:12:36 UTC — `e083cab` deploy (server = local) · migrations 41 applied · health 200 · `rateLimit:"redis"` · pool worker ၂ ခု။

**`/api/health` → `cpu`**
```json
{"enabled":true,"workers":2,"size":2,"busy":0,"queued":0,"running":{}}
```

**Export burst (admin session မှ တပြိုင်နက်)** — ၂၃ ခု (PDF ၅ + xlsx ၁၈) · ၆.၂ စက္ကန့် · **၂၃ ခုလုံး 200**။

**Memory — cgroup `re-app.service` (sample ၂၀၀ms)**

| တိုင်းတာချက် | တန်ဖိုး |
|---|---|
| Export ချိန် sampled peak | **1,199 MiB** |
| Export ချိန် ပျမ်းမျှ | 954 MiB |
| Export ပြီးနောက် current | 976 MiB |
| `MemoryHigh` | 1,200 MiB |
| `MemoryMax` | **1,500 MiB** |
| `memory.events` | `max 0` · `oom 0` · `oom_kill 0` (high: reclaim ဖြစ်သည်) |

⇒ Peak က **MemoryMax 1,500 MiB အတွင်း ~300 MiB ခေါင်း** ကျန်သည် · OOM မ ဖြစ်။
⚠️ ၅ PDF တပြိုင်နက် ဖြစ်လျှင် `MemoryHigh` (1,200) ကို ထိ၍ reclaim စသည် — PDF concurrency ကို ၃–၄ ခုအောက် ထိန်းလျှင် high watermark အောက် နေမည်။

**မှတ်ချက်** — cgroup ကို systemd က ပြန်မဖန်တီးသဖြင့် `memory.peak` သည် ယမန် ၂၀၂၆-၁၁-၁၈ 08:00 ကတည်းက lifetime peak (1,200 MiB) ဖြစ်သည် — restart ဖြင့် reset မ ဖြစ်ပါ။ ဤအပိုင်း၏ ကိန်းဂဏန်းများသည် sampler မှ တိုက်ရိုက် တိုင်းတာချက် ဖြစ်သည်။

## 9) PostgreSQL `effective_cache_size` 4GB → 2GB · restart · before/after ✅

**လက်ရှိ တန်ဖိုး (ပြင်မီ)** — `shared_buffers = 512MB` (**64MB မဟုတ်တော့** — §4 တွင် ရေးထားသည့် 64MB သည် ခေတ်မမီ) · `effective_cache_size = 4GB` (default) · `work_mem 4MB` · `max_connections 100` · PG **16.15**.

**ပြောင်းလဲမှု** — `postgresql.conf:414` → `effective_cache_size = 2GB` (backup: `/root/postgresql.conf.bak.*`) · `systemctl restart postgresql` · `shared_buffers` ကို 512MB အတိုင်း ထား (ပြီးသား ဖြစ်နေ)။
`ALTER SYSTEM` ကို app role က superuser မ ဟုတ်သဖြင့် ငြင်း ⇒ conf ဖိုင်ကို တိုက်ရိုက် ပြင်သည်။
Restart ပြီးနောက် — `SHOW`: `shared_buffers=512MB · effective_cache_size=2GB` · app health **200** · `properties` 82 rows ဖတ်နိုင် ✔ · PG uptime 1m08s · PG RSS 188MB (shared_buffers က shared memory ဖြစ်၍ RSS ထဲ မ ပါ)။

**pgbench** (`-M simple -t 300 -c 1`) · query တစ်ခုလျှင် ၃ ကြိမ် · ပြသည် ပျမ်းမျှ (median)

| Query | BEFORE (ecs 4GB) | AFTER (ecs 2GB) | ကွာခြားမှု |
|---|---|---|---|
| listing COUNT (available) | 0.214 ms | **0.197 ms** | −8% |
| listing page (LIMIT 12 OFFSET 132) | 0.362 ms | **0.343 ms** | −5% |
| dashboard FILTER agg (status GROUP BY) | 0.367 ms | **0.328 ms** | −11% |
| report transactions GROUP BY month | 0.223 ms | **0.223 ms** | 0% |
| sales_stats LIMIT 200 | 0.497 ms | **0.445 ms** | −10% |

**ကောက်ချက် (ရိုးသားစွာ)** — ကွာခြားမှုများသည် run-to-run noise (±10%) အတွင်းသာ ဖြစ်သည် ⇒ **တိုင်းတာနိုင်သော အမြန်နှုန်း ပြောင်းလဲမှု မ ရှိ**။ အကြောင်းရင်း — DB တစ်ခုလုံး **20 MB** သာ ဖြစ်သဖြင့် `shared_buffers` 512MB ထဲ အပြည့် ဝင်နေပြီး၊ `effective_cache_size` သည် planner အတွက် ခန့်မှန်းချက်သာ (memory တကယ် မ ယူ) ဖြစ်သည်။
Plan များ — `properties`/`sales_stats` သည် **Seq Scan + Sort** (row ၈၂/၁၄၄ — optimal) · listing COUNT သည် index only scan အတိုင်း။ Restart-only (ecs မ ပြောင်းရသေး) တိုင်းတာချက်သည်လည်း ဤအတိုင်း အတူတူ — restart ၏ သက်ရောက်မှု မ ရှိ။

**ကန့်သတ်ချက်** — `pgbench` သည် ပူနေသော cache ကို loop ပတ်သဖြင့် cold-start အခြေအနေ မ ပါ · ၂၀ MB DB ပေါ်တွင် ဤဆက်တင်သည် အကျိုးသက်ရောက်မှု နည်းမည် ဖြစ်ကြောင်း သာ ပြသည် (DB ကြီးလာလျှင် ပြန်တိုင်းရမည်)။

## 10) PM2 God daemon ရပ်ခြင်း — memory ပြန်လွတ် ✅

**အခြေအနေ** — app ကို systemd (`re-app.service`, user `re-app`) က run နေပြီး **PM2 ကို မသုံးတော့**။ သို့သော် `PM2 v7.0.3: God Daemon (/root/.pm2)` (PID 1876583, PPID 1) က **18.5 နာရီ** ကြာ အလုပ်မလုပ်ဘဲ run နေ၍ **RSS 62 MB** ကိုင်ထားသည် · `pm2 list` = **app ၀** · `pm2-root.service`/`pm2-re-app.service` = disabled · `/root/.pm2/dump.pm2` = 2 bytes (ဗလာ)။

**လုပ်ခဲ့သည်**
1. `pm2 kill` → God Daemon ရပ် · `pgrep -fc 'PM2 v'` = **0** · `pm2.pid` ဖိုင် မ ကျန်
2. `systemctl disable pm2-root.service pm2-re-app.service` → `disabled` / `inactive`
3. **အမြစ်အကြောင်းရင်း ပြင်သည်** — `deploy/update.sh` ၏ systemd branch က `pm2 describe re-app` ကို တိုက်ရိုက် ခေါ်ခဲ့သည်။ PM2 CLI သည် daemon မ run လျှင် **အလိုအလျောက် ပြန်တက်** သဖြင့် deploy တိုင်း 62MB daemon ပြန်လာမည်။ `pm2_daemon_running()` (pid ဖိုင် + `kill -0`) guard ထည့်၍ daemon မ run လျှင် pm2 ကို လုံးဝ မ ခေါ်တော့ပါ။

**Memory (before → after)**

| အချက် | မတိုင်မီ | ပြီးနောက် |
|---|---|---|
| System used | 1,333 MB | **789 MB** |
| MemAvailable | 2,582 MB | **3,126 MB** |
| PM2 daemon | RSS 62 MB | **0** |
| `re-app` cgroup | 617 MB | 121 MB (restart အသစ်) |

**အတည်ပြု** — `6310efc` deploy (ဤ deploy သည် update.sh အသစ်ကို တကယ် run သည်) ပြီးနောက် **daemon မ ပြန်တက်** (`daemon_procs=0`, `pm2.pid` မ ရှိ) · health **200** · `/` **200** · `/login` **200** · `/api/public/properties` **200** · `re-app.service` active ✔

**ကန့်သတ်ချက်** — “used” ကျဆင်းမှု ~544 MB ထဲတွင် PM2 ၏ 62 MB အပြင် app restart (617 → 121 MB — cgroup v2 က page cache ကို ရေတွက်သဖြင့် reclaim ဖြစ်သွားခြင်း) ပါ ပါသည်။ reboot နောက် PM2 မ ပြန်တက်ကြောင်း မ စမ်းရသေးပါ (unit များ disabled ဖြစ်သဖြင့် မ တက်နိုင်ပါ)။

## 11) 30 မိနစ် sustained load (soak) — memory leak / latency တိုးမှု စစ် ✅

2026-11-19 02:57:24 → 03:27:24 UTC · production `umtkrealestate.com` · loopback HTTPS (Host/SNI) · path `/api/public/properties?page=1&limit=12` · **concurrency 5** · **1800s** · ၃၀ စက္ကန့်တစ်ခါ sample (`memory.current` + node RSS + ထို bucket ၏ p50/p95/p99).

**စုစုပေါင်း** — request **511,683** · error **0** · bucket **59** · rps 274–295 (တည်ငြိမ်)

| အချိန် | RPS | p50 | p95 | p99 | cgroup mem | node RSS |
|---|---|---|---|---|---|---|
| ပထမ ၂ မိနစ် (first 4 buckets) | 274.5 | 17.33 ms | **25.61 ms** | 34.76 ms | 573 MiB | 282 MiB |
| အလယ် (t≈10min) | 289–296 | 16.1–16.5 ms | 22.9–23.7 ms | 31–33 ms | 573–575 MiB | 322–325 MiB |
| နောက်ဆုံး ၂ မိနစ် (last 4 buckets) | **294.5** | **16.24 ms** | **23.52 ms** | 31.43 ms | 574 MiB | 324 MiB |

**Memory**
- cgroup: min **572** / max **577** MiB · ကွာဟမှု **5 MiB** (၃၀ မိနစ်လုံး)
- node RSS: **274 → 327 MiB** — ပထမ ~၁၀ မိနစ်တွင် တက် (V8 heap/allocator warm-up) ပြီးနောက် **ပြားသွား** (နောက်ဆုံး ၇ မိနစ်တွင် ±2 MiB)
- load ရပ်ပြီး ၆၀ စက္ကန့်အတွင်း **538–539 MiB** သို့ ပြန်ကျ (load မတိုင်မီ 543 MiB ထက် နိမ့်) ⇒ **leak မ ရှိ** · page cache ပြန်လွတ်
- `memory.peak` 1,200 MiB (cgroup lifetime) · `memory.events` — `max 0 · oom 0 · oom_kill 0` ✔

**သုံးသပ်ချက်** — sustained load အောက်တွင် **latency တိုးမလာ** (p95 25.6 → 23.5 ms၊ အနည်းငယ် ပိုမြန် — cache warm) · **memory တက်မနေ** (trend ~0 MiB) ⇒ ၁၀ စက္ကန့် test ဖြင့် မ တွေ့နိုင်ခဲ့သည့် leak ကို ၃၀ မိနစ်အတွင်း မ တွေ့ရ။

**ကန့်သတ်ချက်** — ① public read path တစ်ခုတည်း (cache 30s ရှိသဖြင့် DB load သည် တကယ့် mixed traffic ထက် နည်း) ② authenticated export/PDF (worker + Chrome) မ ပါ ③ `memory.current` တွင် page cache ပါ ရော ④ raw data — `docs/SOAK-2026-11-19.jsonl` (59 bucket) · script က ယခင် `/tmp/soak.mjs` (VPS၊ ephemeral — `/tmp` ရှင်းလင်းချိန် ပျောက်ခဲ့သည်) ဖြစ်ခဲ့ပြီး **2026-11-20 မှစ၍ `server/scripts/soak.mjs` (`npm run soak`)** ဖြင့် repo ထဲ ပြန်တိုင်းနိုင်ပြီ — bucket JSONL ပုံစံ အတိအကျ တူသည်။

## §12 — 2026-11-19 04:05 UTC · shutdown Chrome leak fix (deploy `41e64f0`) စစ်ဆေးချက်

| အခြေအနေ | chrome procs | journal `left-over process` | systemd SIGKILL(chrome) | cgroup memory |
|---|---|---|---|---|
| restart မတိုင်မီ (photo ၃ ခု ခေါ်ပြီး) | 12 | — | — | 1,146 MB (ဟောင်း ကုဒ် · ယခင် leak စုပုံ) |
| restart (ကုဒ် အဟောင်း — deploy က ရပ်လိုက်သည့် အချိန်) | — | **10** | 7 | 859 MB |
| restart (ကုဒ် အသစ် · #2) | 12 → **0** | **0** | **0** | 101 MB |
| restart (ကုဒ် အသစ် · #3) | **0** | **0** | **0** | **98 MB** (peak 114 MB) |
| photo ၃ ခု ခေါ်ပြီး (+3s / +20s) | 12 / 9 (shared browser) | — | — | 379 / 309 MB |

- `health.cpu`: boot `workers:0 → 1` (lazy spawn), `size:2`, `busy:0`, `queued:0`; ၅ မိနစ် idle ပြီး non-pinned worker ရပ် (`CPU_WORKER_IDLE_MS`)
- `oom-kill` event **0** · MemoryMax 1,500 MB အောက် အမြဲ
- **ကျန်ရှိ design**: shared browser ကို ပထမဆုံး Chrome အလုပ်ပြီးနောက် **ဖွင့်ထားသည်** (pinned worker က idle-retire မ ခံ) ⇒ photo/PDF မ ခေါ်ဘဲနေလျှင်လည်း ~200–300 MB ကိုင်ထားမည်; idle-close လိုလျှင် `CPU_WORKER_IDLE_MS` ကဲ့သို့ `PDF_IDLE_MS` ထည့်ရမည် (မလုပ်ရသေး)

## §13 — 2026-11-19 04:25–04:32 UTC · xlsx export ကို **၆၀ စက္ကန့် load တစ်လျှောက် ဖြန့်** တိုင်းတာ (production `41e64f0`)

**ပြဿနာ (ယခင် §7)** — export ၄၉ ခုကို တစ်ချိန်တည်း လွှတ်သဖြင့် ၂၀ စက္ကန့် window ၏ **ပထမ ~၇ စက္ကန့်** အတွင်း ကုန်သွားသည် ⇒ window တစ်လျှောက် latency ကို မ ပြနိုင်ခဲ့။

**နည်းလမ်းအသစ်** — export ကို **၅ စက္ကန့်တစ်ခါ** ဖြန့်၍ (browser session မှ same-origin `fetch`, tab နှစ်မျိုး တလှည့်စီ) load ၇၀ စက္ကန့်နှင့် တွဲတိုင်း; load ကို server-side loopback (`/api/public/properties?page=1&limit=12` · c=5 · 10s buckets)။

### Load (server-side, loopback)

| run | window (UTC) | req | err | rps | p50 | p95 (10s buckets) | p99 |
|---|---|---|---|---|---|---|---|
| A | 04:25:08 → 04:26:18 | 23,224 | **0** | 317–344 | 14.0–14.9 | 22.8 / 20.9 / 20.0 / 20.4 / 20.9 / 21.0 / 21.1 | 24.8–30.2 |
| B | 04:30:35 → 04:31:45 | 22,684 | **0** | 297–334 | 14.4–15.8 | 25.1 / 20.5 / 21.8 / 22.2 / 21.0 / 21.5 / 20.6 | 25.1–31.9 |

⇒ load ကိုယ်တိုင် **ကျမသွား** (p95 20–25 ms · error 0) — export က load ကို မ ထိခိုက်။

### xlsx export (client-observed, browser session · **အားလုံး 200**)

| အခြေအနေ | export | transactions ms | properties ms |
|---|---|---|---|
| **Idle control** (04:29:05, load မ ရှိ) | 8 | 79 · 79 · 82 · 83 (**med 82**) | 151 · 160 · 161 · 167 (**med 161**) |
| **Run A — load အောက်** (12 ခု · 0–60s တစ်လျှောက်) | 12 | 83 · 120 · 137 · 137 · 141 · 149 · 156 (**med 141**) | 151 · 212 · 217 · 227 · 227 · 240 · 259 (**med 227**) |
| **Run B — load အောက်** (14 ခု · 5–70s တစ်လျှောက်) | 14 | 122 · 122 · 131 · 131 · 133 · 138 · 149 · 170 (**med ~131**) | 212 · 214 · 217 · 218 · 226 · 239 · 257 (**med 217**) |
| **Run B — load ရပ်ပြီး ချက်ချင်း** (post) | 3 | 84 | 157 · 160 |

- **trend မ ရှိ** — Run B transactions: ၁၀s 122 → ၂၀s 138 → ၃၀s 133 → ၄၀s 149 → ၅၀s 170 → ၆၀s 131 → ၇၀s 122 (အမြင့်ဆုံး အလယ်တွင်၊ အဆုံးတွင် ပြန်ကျ) · properties 212–257 ကြား လှည့်ပတ် (အပေါ်သို့ မ တက်)
- **load ရပ်ပြီး ချက်ချင်း baseline ပြန်ရောက်** (84 / 157–160 ms) ⇒ ကျန်ခဲ့သည့် queue/backlog မ ရှိ
- **အမြဲတမ်း ကွာခြားချက်** — load အောက်တွင် transactions **+45–60 ms** · properties **+56–66 ms** (≈1.4×) — ဤသည် **contention** (PG pool 10 · CPU pool 2 ကို c=5 load နှင့် မျှဝေ) ဖြစ်ပြီး **time-dependent degradation မ ဟုတ်**
- size တူညီ (transactions 8,063–8,064 B · properties 14,929–14,931 B) · error/timeout **0/32** · route limit မ ထိ

**ကန့်သတ်ချက်** — export ကို browser (client) မှ လွှတ်သဖြင့် WAN RTT ပါ ပါသည်; server-side route time သီးသန့် မ တိုင်းရ။ Idle control ကို တူညီသော နည်းလမ်းဖြင့် ယှဉ်သဖြင့် ကွာခြားချက်သည် load ၏ သက်ရောက်မှုကို ကိုယ်စားပြုသည်။ ⇒ **§30** တွင် server-side phase (data/build/queue/cpu) ကို ခွဲတိုင်းပြီး — commit ပြီး၊ production deploy မလုပ်ရသေး။

## §14 — 2026-11-19 04:57–05:02 UTC · PDF `TYPE_LIMIT` A/B စမ်းတိုင်း (2 vCPU) → **1 ကို ဆက်ထား**

**မေးခွန်း** — PDF export များ တစ်ခုချင်း serialize ဖြစ်နေသည် (၄.၅–၉.၂s); 2 vCPU ပေါ်တွင် `TYPE_LIMIT` ကို ၂ ထိ တင်သင့်သလား။
**ကိရိယာ** — `CPU_PDF_PARALLEL` env အသစ် (default 1 · clamp 1…min(4, `CPU_POOL_SIZE`)) · `/api/health` တွင် `cpu.limits.pdf` ပြသည်။

### A/B — ၅ PDF တပြိုင်နက် (`/api/properties/export/pdf` · 614 KB · Chrome warm)

| config | wall | export တစ်ခုချင်း (ms) | ပျမ်း တစ်ခု |
|---|---|---|---|
| `pdf=1` | **5,897 ms** | 1,461 · 2,514 · 3,639 · 4,811 · 5,895 | ~1.12s |
| `pdf=1` (ထပ်) | **6,228 ms** | 1,566 · 2,696 · 3,790 · 5,058 · 6,225 | ~1.17s |
| `pdf=2` | **6,562 ms** | 1,617 · 2,799 · 4,202 · 5,281 · 6,561 | ~1.24s |
| `pdf=2` (warm) | **6,278 ms** | 1,461 · 2,595 · 3,844 · 5,010 · 6,277 | ~1.19s |

⇒ **limit 2 က အကျိုး မ ရှိ** (6.28–6.56s vs 5.90–6.23s) — အနည်းငယ် ပိုပင် နှေး။

### ဘာကြောင့် — phase ခွဲတိုင်း (server-side · `runuser -u re-app`)

| တိုင်းတာ | ရလဒ် | peak `running.pdf` |
|---|---|---|
| Chrome render သာ (HTML ကြိုဆောက်ပြီး) × ၂ တပြိုင်နက် | **632 ms** | **2** ⇒ render တကယ် parallel |
| `buildPdfFile()` အပြည့် × ၂ တပြိုင်နက် | **3,530 ms** | 2 |

⇒ PDF တစ်ခု၏ အချိန် အများစုသည် **`renderPdfHtml()` (main thread · synchronous HTML string build)** ≈ **1.4s/ခု** ဖြစ်ပြီး ၎င်းက တစ်ခုချင်း သာ လုပ်သည်။ Chrome render က ~0.3s သာ ဖြစ်သဖြင့် limit တင်လည်း မ ကူညီ။

### သတ်မှတ်ချက်

- **`TYPE_LIMIT` PDF = 1 ကို ဆက်ထား** (production တွင် override ဖျက်ပြီး · `health.cpu.limits.pdf = 1`) — 2 vCPU တွင် ၂ ခု ဖွင့်လျှင် Chrome ၂ ခု (~+250MB) နှင့် CPU ယှဉ်ပြိုင်မှု ရှိစေပြီး အကျိုး မ ရှိ။
- `CPU_PDF_PARALLEL=2` ကို အနာဂတ် (vCPU ပိုသော server) တွင် စမ်းနိုင်ရန် env အဖြစ် ထားသည် — default 1 (ယခင် အပြုအမူ အတူတူ)။
- **ကျန်ရှိ bottleneck** — `renderPdfHtml()` ကို worker ထဲ ရွှေ့ (သို့) string build ကို မြန်အောင် ပြင်လျှင် ထိုအခါမှ limit 2 က အကျိုး ရှိလာမည်; ယခု မ လုပ်ရသေး။

## §15 — 2026-11-19 05:03–05:10 UTC · idle worker အလိုအလျောက် retire စစ်ဆေးချက် (`CPU_WORKER_IDLE_MS` = 5 မိနစ်)

**မေးခွန်း** — worker ၂ ခု ကျန်နေသည်; ၅ မိနစ် idle ပြီး retire ဖြစ်သလား · memory ပြန်ကျသလား။
**နည်းလမ်း** — ၁ စက္ကန့်တစ်ခါ `/api/health` + cgroup `memory.current` ကို ၇ မိနစ် နမူနာယူ (`/tmp/w.log` 420 မှတ်) · PDF ၁ + xlsx ၆ concurrently ဖြင့် worker ၂ ခု တကယ် ဖန်တီး (`running:{"pdf.file":1}` + `workers:2` အတည်ပြု)။

| အချိန် (UTC) | workers | memory.current | မှတ်ချက် |
|---|---|---|---|
| 05:03:08 (restart ပြီး) | 0 | **145 MB** | worker ၀ · Chrome ၀ |
| 05:04:35 (burst) | 2 | 418 MB | `running:{"pdf.file":1}` · worker ၂ ခု |
| 05:04:43 (burst ပြီး) | 2 | 394 MB | idle |
| 05:06:34 → 05:07:37 | 2 | 351 → **1,199 MB** | cloud auto-backup (boot+5min) page cache — `memory.stat file = 812 MB` |
| 05:09:20 | **2** | 1,184 MB | retire မတိုင်မီ |
| **05:09:35** | **1** | 1,162 MB | **retire ဖြစ်သည်** — နောက်ဆုံး job 05:04:38 → **၄ မိနစ် ၅၇ စက္ကန့်** |
| 05:10:01 | 1 | **422 MB** | worker heap လွတ် + page cache reclaim |
| 05:10:18 | 1 | **401 MB** | တည်ငြိမ် · node RSS 239 MB · chrome 11 proc (၁ instance) |

- **အဖြေ** — ✅ ၅ မိနစ် idle တွင် non-pinned worker **retire ဖြစ်သည်** (2 → 1) · memory **1,195 → 401 MB** (~794 MB ပြန်လွတ်)။
- **ကျန်သည့် 1 worker = pinned** — `spawnWorker()` တွင် `pinned: !workers.some(r => r.pinned)` ဖြစ်သဖြင့် **ပထမဆုံး worker** က warm Chrome ကို ကိုင်ထားပြီး အမြဲ မ ရပ် (`armIdle` က pinned ကို ကျော်)။ ဤသည် ရည်ရွယ်ချက်ရှိသော design — ပထမဆုံး PDF export ပြန် နှေးမ သွားစေရ။
- memory 1,199 MB ဖြစ်ခဲ့သည်မှာ **cloud auto-backup** ဖတ်သည့် file page cache (812 MB) ဖြစ်ပြီး worker မ ဟုတ်; kernel က reclaim လုပ်သဖြင့် ပြန်ကျသည် (anon 328 MB သာ)။

## §16 — 2026-11-19 05:15–05:44 UTC · export ချိန် memory peak ကို MemoryHigh အောက် ထိန်း (production `711a5f0`)

**ပြဿနာ** — PDF ၅ ခု တပြိုင်နက် လုပ်ချိန်တွင် memory က `MemoryHigh` (1,200 MB) ကို ထိနေသည်။

**ပြင်ဆင်ချက် ၂ ဆင့်**
1. **`pdf.js` pipeline semaphore** (`CPU_PDF_BUILD_LIMIT`, default **1**) — ယခင် `TYPE_LIMIT` က **render task** ကိုသာ ကန့်သတ်ခဲ့သည်။ `renderPdfHtml()` (HTML string ကြီး ဆောက်ခြင်း) ကတော့ တောင်းဆိုချက် တိုင်းတွင် တစ်ပြိုင်နက် လုပ်နေသဖြင့် PDF ၅ ခု = HTML string ၅ ခု + ဒေတာ ၅ စု memory တွင် ရှိနေသည်။ ယခု pipeline တစ်ခုလုံး (HTML build + Chrome render) ကို တစ်ချိန်တည်း ၁ ခုသာ။
2. **memory-aware gate** (`CPU_MEMORY_HIGH_MB`, default **900** · `0` = ပိတ်) — Chrome အလုပ် (`pdf.file`/`pdf.buffer`/`render.png`) စတင်မည့်အခါ cgroup `memory.current` ကို ဖတ်ပြီး ကန့်သတ်တန်ဖိုး အောက် ရှိမှ စေသည်; ၂၅၀ms တစ်ခါ ပြန်စစ်; `CPU_MEMORY_MAX_WAIT_MS` (default ၅ မိနစ်) ကျော်လျှင် deadlock မ ဖြစ်စေရ ဆက်ခွင့်ပြု။ `/api/health` တွင် `cpu.memMb` · `cpu.memGateMb` · `cpu.memGateHits` ပြသည်။

### တိုင်းတာချက် (production · 0.2s နမူနာ · `MemoryHigh` = 1,200 MB)

| run | အခြေအနေ | requests | peak `memory.current` | wall | gate hits | `memory.events` |
|---|---|---|---|---|---|---|
| A | PDF ၅ (fix မတိုင်မီ · 05:16) | 5/5 = 200 | **792 MB** | 6.78s | — | high 0 |
| B | ရောနှော (PDF ၅ + xlsx ၈ + photo ၃) · gate ပိတ် · semaphore မ ရှိ | 16/16 = 200 | **982 MB** | 10.8s | 0 | high 0 |
| C | ရောနှော · gate 900 · semaphore မ ရှိ | 16/16 = 200 | **1,020 MB** | 13.4s | **128** | high 0 |
| D | ရောနှော · gate 900 + **semaphore 1** | 16/16 = 200 | **1,000 MB** | 10.8s | **0** | high 0 |
| E | PDF ၅ (fix ပြီး · 05:43) | 5/5 = 200 | **860 MB** | 6.18s | 0 | high 0 |

- **ဘယ် run မှ 1,200 MB မ ထိပါ** (`high 0 · max 0 · oom 0`) — peak အမြင့်ဆုံး **1,020 MB** (15% ခေါင်းကျန်)
- semaphore ဖြင့် gate မ လိုအပ် (hits 0) ⇒ **latency ပြစ်ဒဏ် မ ရှိ** (D = B နှင့် wall တူ: 10.8s)
- gate တစ်ခုတည်း (C) က peak ကို မ လျှော့ဘဲ wall ကို ၁၃.၄s အထိ ဆွဲသည် ⇒ gate ကို **backstop** အဖြစ်သာ ထား
- PDF ၅ ခု: 860 MB / 6.18s (fix မတိုင်မီ 792 MB / 6.78s) — latency မြန်လာ၊ peak ကား MemoryHigh အောက်

### ဘေးထွက် တွေ့ရှိချက် — PM2 instance နှစ်ခု ပြိုင်ခြင်း (ဖြေရှင်းပြီး)

`systemctl restart` နှင့် deploy တိုက်မိစဉ် `EADDRINUSE` များ ဖြစ်ခဲ့သည်။ အကြောင်းရင်း — **PM2 God Daemon** (`/root/.pm2`, ~2.7h) က ကုဒ်အဟောင်း instance တစ်ခုကို ပြန်ပြန်တင်ပေးနေပြီး port 3001 ကို ကိုင်ထားသည်။ ဖြေရှင်း: `pm2-root`/`pm2-re-app` **disable** · daemon ရပ် · `/root/.pm2/dump.pm2` ဖျက် · stray process သတ် ⇒ ယခု `listener pid == systemd MainPID`, strays 0, `EADDRINUSE` 0။

## §17 — 2026-11-19 05:53–06:35 UTC · ၃၀ မိနစ် ဆက်တိုက် export · steady-state (production `22092c9`)

**စမ်းသပ်ပုံ** — browser (superadmin session, same-origin fetch) မှ ၃၀ မိနစ် ဆက်တိုက်
**PDF ၁ ခု / ၁၅ စက္ကန့် (၄/မိနစ် — limit ၅/မိနစ် အတွင်း)** + **xlsx ၁ ခု / ၃ စက္ကန့် (~၂၀/မိနစ်)**။
စက်ပေါ်တွင် ၅ စက္ကန့်တစ်ခါ cgroup memory (`mem`/`anon`/`file`) · node RSS · Chrome proc အရေအတွက် · workers · gate hits ကို မှတ်တမ်းတင်သည်။

### ရလဒ် — throughput/latency (ကျရှုံး ၀)
| အမျိုးအစား | အရေအတွက် | 200 | p50 | p95 | max | ပျမ်း |
|---|---|---|---|---|---|---|
| PDF | **119** | 119 | 1,477 ms | 1,912 ms | 3,158 ms | 1,554 ms |
| xlsx | **530** | 530 | 119 ms | 190 ms | 1,016 ms | 129 ms |

- **ယိုယွင်းမှု မ ရှိ** — ပထမ ပိုင်းဝက် PDF ပျမ်း 1,634 ms → ဒုတိယ ပိုင်းဝက် **1,513 ms** (ပိုမြန်)
- gate hits **0** တစ်လျှောက်လုံး (semaphore က memory ကို ကြိုထိန်းထားသဖြင့် gate မ လိုအပ်) ⇒ latency ပြစ်ဒဏ် မ ရှိ

### ရလဒ် — memory (MemoryHigh 1,200 MB · MemoryMax 1,500 MB)
| အချိန် | anon | total | node RSS | Chrome procs | workers |
|---|---|---|---|---|---|
| 05:53:36 (restart ပြီး) | 73 | 139 | 125 | 0 | 0 |
| 05:57 (၃ မိနစ်) | 418 | 536 | 245 | 13 | 1 |
| 06:02 (၈ မိနစ်) | 703 | 845 | 352 | 24 | 2 |
| 06:12 (၁၈ မိနစ်) | 880 | 1,061 | 381 | 35 | 2 |
| 06:22 (၂၈ မိနစ်) | **935 (peak anon)** | 1,071 | 398 | 35 | 2 |
| 06:25 (ရပ်ပြီး ၁ မိနစ်) | 740 | 911 | 357 | 33 | **1** |

- **`memory.high` ထိတွေ့မှု**: 05:59 တွင် `memory.current` **1,199 MB** ထိ (anon 586 · **file/page-cache 579–662**) ⇒ `memory.events high` **8,051** တစ်ကြိမ် ကျော်၊ ထို့နောက် **ပြန်မ ကျော်တော့**; `max 0 · oom 0`
  - ဆိုလိုသည်မှာ ယခင် "PDF ၅ ခု → 1,200 MB ထိ" ဖြစ်ရသည့် အကြောင်းရင်းတွင် **page cache** ပါ ပါသည် — process memory (anon) က 590 MB ခန့်သာ။ ထို့ကြောင့် gate ကို `memory.current` မှ **`memory.stat` ၏ `anon`** သို့ ပြောင်းပြီး (`memTotalMb` ကို သီးသန့် ပြထား)
- `anon` သည် မိနစ် ၂၀ လွန်လျှင် **~880–935** တွင် တည်ငြိမ် (ဆက်တိုက် တက် မ နေ)

### 🐘 တွေ့ရှိချက် — **idle retire က Chrome မ ပိတ်ဘဲ ကျန်ခဲ့သည်** (ဖြေရှင်းပြီး)
ရပ်ပြီးနောက် workers 2→1 ကျသော်လည်း cgroup ထဲ Chrome browser root **၃ ခု** (RSS ~218 MB စီ) ကျန်နေသည်; `anon` က 401 MB အစား **742 MB** တွင် ရပ်နေသည်။
အကြောင်းရင်း — `armIdle()` က `retire()` ကို တိုက်ရိုက်ခေါ်ပြီး `terminate()` လုပ်သဖြင့် **worker thread အတွင်းရှိ Chrome child process က orphan ဖြစ်ကျန်**သည် (shutdown လမ်းကြောင်းကသာ `askWorkerClose()` ဖြင့် ပိတ်ခဲ့သည်)။ ပြင်ဆင်ချက် — idle retire သည်လည်း `askWorkerClose(rec, 3000)` ပြီးမှ `retire()`; ရပ်ရန် ပြင်ဆင်နေသော worker ကို `freeWorker()` က မ ရွေး (`rec.retiring`)။ guard test ၁ ခု ထပ်ထည့် ⇒ 16/16 ✔

**စစ်ဆေးချက် (fix ပြီး · `CPU_WORKER_IDLE_MS=60000` ဖြင့် ခေတ္တ စမ်း)** — burst ပြီးနောက် workers **2→1** ကျပြီး cgroup ထဲ Chrome browser **၁ ခုတည်း** (procs 12) ကို ရောက်; `anon` **274–351 MB** · `total` **~420 MB**။ ယခင် တူညီသော အခြေအနေတွင် Chrome browser **၃ ခု** + `anon` **742 MB** ကျန်ခဲ့သည် ⇒ orphan မ ကျန်တော့။ စမ်းပြီးနောက် drop-in ဖျက် · ၅ မိနစ် default ဖြင့် ပြန် restart (health 200 · listener = systemd MainPID · pm2 0 · `EADDRINUSE` 0 · idle `anon` 98 MB)

## §18 — 2026-11-19 06:50–06:52 UTC · `/api/public/properties` HTTP load (c=5) — PG `effective_cache_size=2GB` ပြီးနောက် baseline နှိုင်းယှဉ်

**ရည်ရွယ်** — PG restart + `effective_cache_size` 4GB→2GB ပြီးနောက် app ၏ စွမ်းဆောင်ရည် ကျသွားခြင်း ရှိ/မရှိ စစ်။
**နည်းလမ်း** — production server ပေါ်တွင်ပင် `scripts/loadtest.mjs --raw` ဖြင့် loopback (keep-alive) · **concurrency 5 · 20s/run · ၃ ကြိမ်**
`GET /api/public/properties?page=1&limit=24` (TTFB တိုင်း)။ PG: `shared_buffers=512MB · effective_cache_size=2GB` · uptime 266 မိနစ်။

| run | RPS | p50 | p95 | p99 | max | codes |
|---|---|---|---|---|---|---|
| **baseline (§7 · 2026-11-18)** | **227** | **21.2 ms** | **31.15 ms** | 39.2 ms | — | 200 |
| run 1 | 216 | 22.15 ms | 33.52 ms | 46.69 ms | 108.74 ms | 200×4,316 · err 0 |
| run 2 | 237 | 20.34 ms | 29.59 ms | 35.90 ms | 72.88 ms | 200×4,752 · err 0 |
| run 3 | 216 | 22.03 ms | 33.79 ms | 45.97 ms | 160.02 ms | 200×4,317 · err 0 |
| **ပျမ်း (၃ run)** | **223** (−1.8%) | 21.5 ms (+1.5%) | **32.3 ms (+3.7%)** | 42.9 ms | — | err 0 |

**ကောက်ချက်** — run ၃ ခုသည် **216 ↔ 237 rps** ကြား နှစ်ဖက် ခုန်သည် (baseline 227 သည် ထို အကွာအဝေး အတွင်း); p95 29.6–33.8ms။ ကွာခြားမှုသည် run-to-run noise (±5%) အတွင်းဖြစ်၍ **PG config ပြောင်းလဲမှုကြောင့် ကျဆင်းမှု မ တွေ့ရ** (error 0 · timeout 0)။

## §19 — 2026-11-19 06:55–06:58 UTC · 4 GB VPS အောက်တွင် export အန္တရာယ် — swap/OOM တိုင်းတာ

**စက်** — RAM **3,915 MB** · swap **2 GB** (`/home/.swap` file · သုံး 51 MB) · `vm.swappiness=60` · `overcommit_memory=0`
**ကန့်သတ်ချက်** — `re-app`: `MemoryHigh` **1.2 GiB** · `MemoryMax` **1.5 GiB** · `MemorySwapMax` **256 MB** · `postgresql@16-main`: **ကန့်သတ်ချက် မ ရှိ (`infinity`)** · `shared_buffers=512MB` · `work_mem=4MB` · `max_connections=100` · DB အရွယ် ~20 MB

### တိုင်းတာချက် — ၁၈ တောင်းဆိုချက် တပြိုင်နက် (PDF ၅ + xlsx ၁၀ + photo ၃)
| အချက် | တန်ဖိုး |
|---|---|
| တောင်းဆိုချက် | **18/18 = 200** (error 0) |
| system `used` အနိမ့်/အမြင့် | 788 MB → **1,606 MB** (peak) |
| `MemAvailable` အနိမ့်ဆုံး | **2,309 MB** |
| swap အသုံး | **51 MB တွင် မလှုပ်** (မတိုင်မီ = ပြီးနောက်) |
| `pswpin` / `pswpout` | 1,061→1,062 / 15,398→**15,398** ⇒ **swap လုံးဝ မ ဖြစ်** |
| `re-app` cgroup anon / total | 868 MB / **1,199 MB** (MemoryHigh အောက်) |
| `postgres` RSS | **188 MB** (shared_buffers က shared memory) |
| `memory.events` (re-app) | `high` 1,433 → **2,020** (+587) · **`max 0` · `oom 0` · `oom_kill 0`** |
| memory PSI (re-app · system) | `some avg10 = 0.00` |
| kernel OOM (၇ ရက်) | **0** |

### အန္တရာယ် အကဲဖြတ်
- **လက်ရှိ အခြေအနေတွင် OOM/swap အန္တရာယ် နည်း** — export peak အနေဖြင့် စက်တွင် **2.3 GB ကျန်**; swap လုံးဝ မ ထိ။ `MemoryMax` ထိတွေ့မှုလည်း မ ရှိ
- **အဆိုးဆုံး ခန့်မှန်းချက်** — app က `MemoryMax 1.5 GiB` အထိ တက် + PG က `shared_buffers 512 MB` + connection ၁၀၀ × `work_mem 4 MB` (~400 MB) + nginx/redis/OS (~400 MB) ≈ **2.8–3.0 GB** ⇒ 3.9 GB ထဲ ကျန်သေးသည် (သို့သော် ခေါင်းကျန် ~1 GB သာ)
- ⚠️ **အားနည်းချက် ၂ ချက်**
  1. `postgresql` တွင် `MemoryMax` **မ ရှိ** — connection spike ဖြစ်လျှင် ပထမဆုံး ကြီးထွားနိုင်သူ (ကာကွယ်ချက် မ ရှိ)
  2. swap သည် **`/home` ပေါ်ရှိ 2 GB file** — `/home` ပြည့်လျှင် သို့မဟုတ် ဖိုင် ပျက်လျှင် safety net ပျောက်မည်; disk-backed swap ဖြစ်သဖြင့် ထိလျှင် latency ဆိုးစွာ ကျမည်
- `re-app` ၏ `MemorySwapMax 256 MB` က **ကောင်း** — app က swap 256 MB ထက် ကျော်လျှင် kernel က *app ကို* သတ်မည် (စက်တစ်ခုလုံး မ ထိခိုက်)
- `memory.events high` (+587) က **page cache** ကြောင့် ဖြစ်သည် (kernel က ပြန်လွှတ်သည်) — throttling ဒဏ် မ ခံရကြောင်း PSI `0.00` က ပြသည်

## §20 — 2026-11-20 03:11–03:13 UTC · reboot ပြီးနောက် — PM2 မ ပြန် · `re-app` အလိုအလျောက် တက် · deploy restart လမ်း စစ်ဆေး

**ရည်ရွယ်** — PM2 ကို လုံးဝ ပိတ်ပြီး systemd `re-app.service` တစ်ခုတည်း listener ဖြစ်သည့် အခြေအနေတွင် **စက် reboot ဖြစ်လျှင်** ① PM2 မ ပြန်တက် ② app အလိုအလျောက် တက် ③ site နှင့် deploy flow ပုံမှန် ဖြစ်ကြောင်း စစ်သည်။ reboot မတိုင်မီ uptime **2 weeks 1 day** (boot `0ae00822…`)။

### reboot မတိုင်မီ (static config)
| အချက် | တန်ဖိုး |
|---|---|
| `re-app.service` | `enabled` · link → `/etc/systemd/system/multi-user.target.wants/re-app.service` ✔ |
| `pm2-root` / `pm2-re-app` | **disabled** · `multi-user.target.wants` တွင် link **မ ရှိ** |
| PM2 state | `pm2 list` = app **၀** · `dump.pm2` **မ ရှိ** (`/root`, `/home/re-app` နှစ်ခုလုံး) · `@reboot` cron **မ ရှိ** · linger user **မ ရှိ** · `rc.local` **မ ရှိ** |
| idle daemon | `PM2 v7.0.3 God Daemon` (app ၀) ရှိနေသဖြင့် `pm2 kill` ⇒ daemon **gone** · `pm2.pid` မကျန် |
| deploy script | `/root/update.sh` md5 = `67cf11a2…` = repo `deploy/update.sh` ⇒ deploy က **systemd branch** (`systemctl cat re-app` → `systemctl restart re-app`) ကို run မည် |
| ထောက်ပံ့ service | nginx · postgresql · postgresql@16-main · redis `enabled` |

### reboot ပြီးနောက်
| အချက် | တန်ဖိုး |
|---|---|
| boot_id | `0ae00822…` → **`7a179bef-444d-46dd-af73-6a6fe764bba3`** (reboot တကယ် ဖြစ်) |
| host ပြန်တက် | SSH attempt 5 (~၃၀ စက္ကန့်) · `uptime -s` = **2026-11-20 03:11:17** |
| `re-app` | `enabled` · `active` · `ActiveEnterTimestamp 03:11:44` · **MainPID 1386** · user `re-app` · `NRestarts 0` |
| ready အထိ | 03:11:17 → 03:12:01 ≈ **44 s** (brotli precompress 105 assets ~10 s ပါ) · log: `✅ Real Estate API running on http://localhost:3001` |
| listener | `*:3001` → **`node pid=1386`** (systemd MainPID နှင့် တူ · ပြိုင် instance မ ရှိ) |
| memory ကန့်သတ်ချက် | drop-in ရှိနေဆဲ — `MemoryHigh 1,258,291,200` · `MemoryMax 1,572,864,000` ✔ |
| PM2 | `pm2-root`/`pm2-re-app` **inactive** · daemon **NOT running** · `pm2.pid`/`dump.pm2` **မ ရှိ** · pm2 process **၀** ✔ |
| failed units | **0** |
| health (loopback) | `/api/health` **200** (25 ms) · `rateLimit:"redis"` · cpu `workers:0 · size:2 · memMb 88 · memGateHits 0` |
| site (public) | `/` **200** (0.51 s) · `/api/health` **200** · `/api/public/properties?page=1&limit=3` **200** |

### deploy restart လမ်း (update.sh 7/7 နှင့် တူသော အမိန့်)
- `systemctl restart re-app` → exit **0** · health ပြန်ရ **14.2 s** (health loop 30×2 s အတွင်း) · MainPID 1386 → **1595** · `NRestarts 0`
- restart ပြီးနောက်လည်း **pm2 daemon မ ရှိ** · `/api/health` 200 · `https://umtkrealestate.com/` 200 (0.17 s)

**ကောက်ချက်** — ① PM2 သည် reboot ဖြင့် **လုံးဝ မ ပြန်** (unit disabled + dump မရှိ + cron မရှိ) ② `re-app` က **အလိုအလျောက် တက်**ပြီး ~44 s အတွင်း အလုပ်လုပ် ③ deploy ၏ restart အဆင့်က systemd ကို သုံး၍ ပြိုင် instance မ ဖြစ်။ **ကန့်သတ်ချက်** — `deploy-zcom.py` တစ်ခုလုံး (bundle → update.sh → migrate → restart → verify) ကို end-to-end **မ run ခဲ့** (deploy လုပ်ရန် တောင်းဆိုမှု မ ရှိ) — restart အဆင့်ကိုသာ တကယ် run ၍ စစ်သည်။

## §21 — 2026-11-20 03:20–03:29 UTC · PM2 ကို host မှ လုံးဝ ရှင်း + `update.sh` pm2 fallback ဖယ်

**ဆုံးဖြတ်ချက် — `update.sh` ၏ pm2 fallback branch ကို ဖယ်လို့ ရသည်** (ဖယ်ပြီး)။ အကြောင်းရင်း: ① production host တွင် `re-app.service` ရှိပြီး PM2 ကို လုံးဝ မ သုံးတော့ ② ထို branch သည် 2026-10-29 မတိုင်မီ pm2-only install များအတွက်သာ ဖြစ်ခဲ့သည် ③ branch က `pm2 describe` ခေါ်တိုင်း PM2 CLI က God Daemon ကို အလိုအလျောက် ပြန်တက်စေခဲ့သည် (2026-11-19 တွင် တကယ် ကြုံ) ⇒ ယခု unit မ ရှိလျှင် **fail-closed ရပ်**သည် (pm2 ဖြင့် တိတ်တဆိတ် ဆက်မ လုပ်)။

### ရှင်းလိုက်သည်များ (server `118.27.151.191`)
| အရာ | အရွယ်/အခြေအနေ |
|---|---|
| `/etc/systemd/system/pm2-root.service` · `pm2-re-app.service` | `disable --now` → ဖိုင် ဖျက် → `daemon-reload` · `reset-failed` |
| `npm uninstall -g pm2` | **77 packages** ဖယ် · `/usr/local/lib/node_modules/pm2` **25 MB** ဖျက် |
| `/usr/local/bin/pm2` · `pm2-runtime` · `pm2-dev` · `pm2-docker` | ဖျက် |
| `/root/.pm2` (164 KB · logs · `dump.pm2.bak`) · `/home/re-app/.pm2` (24 KB) | ဖျက် |

### လိုက်ပြင်ရသည့် မှီခိုမှုများ (မ ပြင်ရင် pm2 ဖျက်ပြီးနောက် ကျိုးမည်)
1. **`/opt/server-alerts.sh` (hourly cron)** — `pm2 jlist | grep '"name":"re-app"'` → **`systemctl is-active --quiet re-app`**; `pm2 restart re-app` → **`systemctl restart re-app`** (backup `/root/server-alerts.sh.bak.*` · `bash -n` ✔ · တစ်ကြိမ် run → exit **0**)
2. **`/opt/cleanup.sh`** — `find /root/.pm2/logs …` အဆင့် ဖယ် (backup `/root/cleanup.sh.bak.*` · `bash -n` ✔)
3. **`deploy/update.sh`** — pm2 fallback branch ဖယ် → `if ! systemctl cat re-app; then … exit 1; fi` · health-fail log hint မှ `pm2 logs` ဖယ် · pm2 **executable code ၀** (ရှင်းလင်းချက် comment သာ) · `bash -n` ✔ · `/root/update.sh` သို့ sync (md5 `c0d940be…` = repo)

### စစ်ဆေးချက် (ရှင်းပြီးနောက်)
| အချက် | ရလဒ် |
|---|---|
| `command -v pm2` | **ABSENT** |
| pm2 unit files | **မ ရှိ** (`systemctl list-unit-files` တွင် `systemd-tpm2-*` သာ ကျန်) |
| `/root/.pm2` · `/home/re-app/.pm2` · `/usr/local/lib/node_modules/pm2` | **မ ရှိ** |
| global npm | `corepack@0.34.6` · `npm@10.8.2` သာ |
| `re-app` | **active · enabled** · listener `*:3001` pid 1595 |
| health / site | `/api/health` **200** (`rateLimit:"redis"`) · `/` **200** |
| failed units | **0** |

**ကန့်သတ်ချက် / ကျန်ရှိ** — ① `deploy/setup.sh` တွင် **PM2 အဆင့် (10/11) ရှိနေဆဲ** ဖြစ်ပြီး `re-app.service` ကို **မ ဖန်တီး**သဖြင့် fresh provision တွင် PM2 ပြန်တပ်မည် (ဤပြောင်းလဲမှုကို deploy/setup.sh သို့ မ ချဲ့ရသေး) ② `/root/pm2-bin-corrupted.bak` (ဟောင်း ဖိုင်) ကျန် ③ `deploy/rollback.sh` တွင် pm2 branch ရှိသော်လည်း systemd ကို ဦးစားပေးသဖြင့် မ ရောက် ④ deploy end-to-end နှင့် reboot ကို ပြန် မ စမ်းခဲ့။

## §22 — 2026-11-20 03:35–03:48 UTC · 4 GB အတွင်း လုံခြုံရန် `work_mem` + `MemoryHigh/Max` ပြန်ချိန် (export load စမ်း)

**ပန်းတိုင်** — `shared_buffers 512MB` ကို မထိဘဲ RAM **3,915 MB** အတွင်း worst-case ကို လုံခြုံအောင် ချိန်။ ပြောင်းလဲမှု: PG `work_mem` **4MB (default) → 2MB** (reload သာ · restart မ လို) · `re-app` `MemoryHigh` **1200M → 1100M** · `MemoryMax` **1500M → 1250M** (`MemorySwapMax 256M` မ ပြောင်း) · conf backup `/root/postgresql.conf.bak.*` · `/root/re-app-limits.conf.bak.*` · repo `deploy/re-app-limits.conf` ကို sync။

### ဘတ်ဂျက် တွက်ချက် (worst case)
| အပိုင်း | ပမာဏ |
|---|---|
| OS + nginx + redis + systemd + kernel | ~700 MB (တိုင်းတာချက်: app မပါဘဲ used ~660–700 MB) |
| `shared_buffers` | 512 MB (မ ပြောင်း) |
| PG private (peak RSS တိုင်းတာချက် **335 MB**) | ~340 MB |
| `work_mem` ceiling (100 conns × **2 MB**) | **200 MB** (ယခင် 400 MB) |
| `re-app` `MemoryMax` | **1,250 MB** (ယခင် 1,500) |
| **စုစုပေါင်း worst case** | **≈ 3,000 MB** ⇒ ခေါင်းကျန် **~900 MB** (ယခင် ~3,360 MB / 550 MB) |

### စမ်းသပ်ချက် — export burst (PDF ၅ + reports xlsx ၁၀ + properties/clients xlsx ၆ = ၂၁ တပြိုင်နက် · ၁ စက္ကန့် sample)
| run | requests | wall | PDF ms | peak anon | peak cur | peak used | min avail | swap | `high` Δ | `max`/`oom` |
|---|---|---|---|---|---|---|---|---|---|---|
| A · High 1000M (cold) | 21/21 = 200 | 9.83 s | p50 8,592 · max 9,822 | 447 MB | 736 MB | 1,087 MB | 2,828 MB | 0 | 0 | 0/0 |
| B · High 1000M (warm) | 21/21 = 200 | 4.89 s | 2,146–4,835 | **555 MB** | **996 MB** | 1,185 MB | 2,730 MB | **55 MB** ထိ | **+2,898** | 0/0 |
| C · High 1100M (cold) | 21/21 = 200 | 8.04 s | 4,167–7,981 | **605 MB** | **674 MB** | **1,290 MB** | **2,625 MB** | **0** | **0** | 0/0 |

**ဘာကြောင့် 1000M → 1100M** — run B တွင် cgroup total (page cache ပါ) 996 MB ထိ တက်၍ `MemoryHigh 1000M` ကို ထိ ⇒ `memory.events high` **+2,898** နှင့် swap 55 MB (anon peak 555 MB ဖြစ်သဖြင့် *အလကား* ဖိအား — export ဒေတာ မ ဟုတ်)။ 1100M ဖြင့် ပြန်စမ်း (run C): `high 0` · swap 0 · `pswpout` Δ0 · `max/oom 0`။

**`work_mem` 2MB သည် spill မ ဖြစ်** — `pg_stat_database` (realestate_db): `temp_files 20 · temp_bytes 31,714,432` သည် run A/B/C အားလုံးတွင် **တူညီ** (တိုးမှု ၀) ⇒ sort/hash အားလုံး memory ထဲ ပြီး; DB 20 MB သေးသဖြင့် 2MB လုံလောက်။

**run 2 (+2s) တွင် 5 PDF ထပ်ခေါ်လျှင် 429 (rate limit 5/min)** — ဒါသည် ရည်ရွယ်ချက်အတိုင်း ဖြစ်ပြီး tuning ၏ ပြဿနာ မ ဟုတ်။

**နောက်ဆုံး state** — `MemoryHigh 1,153,433,600` · `MemoryMax 1,310,720,000` · `work_mem 2MB` · `shared_buffers 512MB` · `max_connections 100` · cgroup anon 459 MB / total 539 MB · `high 0 · max 0 · oom_kill 0` · swap 0 · `/api/health` **200** · `/` **200** (live preview ပြထားသည်)။

**ကန့်သတ်ချက်** — ① burst သည် ၂၁ တောင်းဆိုချက်/၁၀ စက္ကန့်သာ (၃၀ မိနစ် sustained ကို ဤ config ဖြင့် မ ပြန်စမ်းခဲ့) ② PDF latency သည် cold run များတွင် 4–8 s (Chrome warm-up + ၁ ခုချင်း semaphore) — config ပြောင်းမှုကြောင့် မ ဟုတ် ③ PG တွင် cgroup `MemoryMax` မ ရှိသေး ④ `max_connections 100` ကို မ ပြောင်း (worst-case work_mem ကို 2MB ဖြင့် ထိန်း)။

## §23 — 2026-11-20 03:55–04:05 UTC · rateLimitStore boot-timeout fix deploy + boot/health စစ်ဆေး

**Deploy** — `python deploy/deploy-zcom.py --server 118.27.151.191 --key-auth` → ✅ code **`b5cbab55`** (local = server) · restore point `20261120T035550Z_64be13f` (db.dump 4 MB · uploads 96 ဖိုင်/752 MB linked) · migrations **41 applied / 0 pending** · health **200**.

⚠️ **မှတ်ချက်** — `server/src/lib/rateLimitStore.js` ၏ fix သည် ဤ deploy မတိုင်မီကပင် production တွင် **ရှိပြီးသား** ဖြစ်သည် (md5 `c820f3ac…` = local · deploy `dd9080e0` 2026-11-19 10:23)။ ဤ deploy က docs/config commit များကို သာ ပို့သည်။

### `/api/health` — rate-limit backend မှန်/မမှန်
| စစ်ဆေးချက် | ရလဒ် |
|---|---|
| loopback `/api/health` | **`"rateLimit":"redis"`** |
| public `https://umtkrealestate.com/api/health` | **`"rateLimit":"redis"`** |
| code path | `src/index.js:494` → `rateLimit: rateLimitBackend()` (hardcode မ ဟုတ် — runtime backend) |
| Redis တကယ် သုံး/မသုံး | `redis-cli dbsize` = **2** · keys `login-ip:::ffff:127.0.0.1` · `fail:login:::ffff:127.0.0.1:nope` ⇒ label သာ မ ဟုတ်၊ key တကယ် ရေးနေသည် |
| Redis မရလျှင် ဘာ ပြမည် | သီးသန့် process (`REDIS_URL=192.0.2.1:6390`) တွင် `rateLimitBackend()` = **`memory`** |

### Boot အချိန် — systemd start → `Real Estate API running` (journal, ၃ ရက်)
| ရက်စွဲ (UTC) | ready |
|---|---|
| 2026-11-19 05:53:07 | 13.00 s |
| 2026-11-19 06:38:44 | 13.00 s |
| 2026-11-19 06:45:49 | 13.00 s |
| 2026-11-20 03:11:44 (reboot ပြီး) | 17.00 s |
| 2026-11-20 03:12:51 | 13.00 s |
| 2026-11-20 03:35:31 | 12.00 s |
| 2026-11-20 03:45:23 | 13.00 s |
| **2026-11-20 03:57:02 (ဤ deploy)** | **13.00 s** |

`n=8 · min 12.00s · max 17.00s · avg 13.38s` — ပုံမှန် (အတွင်း၌ brotli precompress 105 assets ~10 s ပါ)။ boot sequence: `03:57:02 Started` → `03:57:03 [db] pool` → `03:57:04 [rate-limit] trust proxy` → **`03:57:15 Redis backend active`** → `03:57:15 ✅ running`။ Redis ကို စောင့်၍ ဆွဲထားခြင်း **မ ရှိ**။

### Boot-timeout guard — production node **20.20.2** ပေါ် တိုက်ရိုက် စမ်း
```
DOTENV_NO_OVERRIDE=1 REDIS_URL=redis://192.0.2.1:6390 RATE_LIMIT_REDIS_TIMEOUT_MS=600
→ [rate-limit] Redis connect failed — using in-memory (single-instance), next retry in 30s: redis connect timeout (600ms)
→ RESULT {"dt":610,"backend":"memory","defaultTimeout":600}
```
`REDIS_CONNECT_TIMEOUT_MS` env မပါလျှင် **2000 ms** ✔ (default)။ ဆိုလိုသည်မှာ Redis host မ ရ / DNS ဆွဲထားလျှင်ပင် boot က **≤2 s** ဆက်ပြီး in-memory backend ဖြင့် တက်မည် (ယခင် ioredis 10 s hang)။

### ⚠️ တွေ့ရှိချက် — test harness node 20 တွင် မ run နိုင်
`node --test test/rate-limit-boot-timeout.test.js` (server node **20.20.2**) → **tests 5 · pass 0 · cancelled 5**, error `Promise resolution is still pending but the event loop has already resolved` (31 ms)။ တူညီသော ဖိုင်ကို local node **24.20.0** တွင် **5/5 ✔**၊ server ပေါ်တွင် `test/cpu-pool.test.js` **16/16 ✔** ⇒ runner မ ဟုတ်၊ **ဤဖိုင်-specific**: `withConnectTimeout()` ၏ timer ကို `unref()` လုပ်သဖြင့် ref'd handle မ ရှိတော့လျှင် node 20 ၏ test runner က pending test များကို cancel လုပ်သည်။ **ကုဒ် မ ပြင်ရသေး** (test-only ပြောင်းလဲမှု ဖြစ်သဖြင့် ဤ အလုပ်အတွင်း မ ထိပါ) — လိုအပ်လျှင် test ထဲ ref'd `setTimeout` တစ်ခု ထည့်၍ ဖြေရှင်းနိုင်သည်။

**နောက်ဆုံး state** — `re-app` active/enabled · `*:3001` pid 9198 · `NRestarts 0` · health 200 (`rateLimit:"redis"`) · `/` 200 · used 766 MB / available 3,149 MB။

## §24 — 2026-11-20 04:14–04:18 UTC · Local မှာ production mode boot · Redis မ ရောက်နိုင်သော `REDIS_URL` ဖြင့် (လက်တွေ့)

**စမ်းပုံ** — local repo (`server/`, node **v24.20.0**) တွင် `NODE_ENV=production`, `PDF_WARM=0`, `DOTENV_NO_OVERRIDE=1` (သို့ `.env` က shell env ကို မ လွှမ်းစေရ) ဖြင့် `node src/index.js` ကို port သီးသန့် (3094–3097) ပေါ် တင်၍ `/api/health` ကို 50ms ခြား poll လုပ်ပြီး **boot → health 200** အချိန်နှင့် log တစ်လိုင်းချင်း အချိန်ကို မှတ်သည်။ `scripts/bootprobe.sh` (throwaway · /tmp · repo ထဲ မ ထည့်)။

| run | `REDIS_URL` | guard | redis-fail log (TURNSTILE မှ) | running | health 200 | `rateLimit` |
|---|---|---|---|---|---|---|
| **A1** | `redis://192.0.2.1:6390` | 2000ms (default) | **+1,958 ms** | 34,376 ms | **34,648 ms** | **`memory`** |
| **B1** (control) | (မသတ်မှတ်) | — | — | 29,302 ms | 29,576 ms | `memory` |
| **A2** | `redis://192.0.2.1:6390` | 2000ms | ~+1,8xx ms | ~33,1xx ms | **33,115 ms** | **`memory`** |
| **A3** | `redis://192.0.2.1:6390` | `RATE_LIMIT_REDIS_TIMEOUT_MS=600` | **+742 ms** | 35,928 ms | **36,298 ms** | **`memory`** |

**အဓိက ရလဒ် — Redis မရလျှင် boot က timeout အတိုင်း သာ စောင့်သည်**
- 2000 ms guard → boot က **+1.96 s** သာ ပိုကြာ (A1 vs B1: TURNSTILE→running `103 ms` vs `2,023 ms`) ⇒ ioredis ၏ 10 s hang လုံးဝ မ ရှိ
- 600 ms guard → **+742 ms** (A3) ⇒ တန်ဖိုးနှင့် အချိုးကျ (guard က တကယ် အလုပ်လုပ်)
- run လေးခုလုံးတွင် `/api/health` = **`"rateLimit":"memory"`** · `/` (static build) = **200** · log: `[rate-limit] Redis connect failed — using in-memory (single-instance), next retry in 30s` ⇒ memory backend ဖြင့် အချိန်မီ တက်

**Boot အချိန် တစ်ခုလုံး (local) 29–36 s** — အတွင်း၌ **brotli quality-11 precompress 105 assets ~26–28 s** ပါသည် (ဤ laptop ပေါ်; production 2 vCPU တွင် ~10 s) ⇒ ဤ ကိန်းသည် local စက်၏ ကုန်ကျစရိတ် ဖြစ်ပြီး Redis guard ၏ သက်ရောက်မှု မ ဟုတ်။ ထို့ကြောင့် **guard ၏ marginal cost** (A vs B) ကိုသာ နှိုင်းယှဉ်ရသည်။

**ကန့်သတ်ချက်** — ① local တွင် Redis service မ run သဖြင့် `rateLimit:"redis"` အခြေအနေကို ဤစက်တွင် မ ပြန်စမ်းနိုင် (prod တွင် စစ်ပြီး — §23) ② 30s ပြီးနောက် ပြန် ချိတ်ဆက်မှု (self-heal) ကို မ စောင့်ကြည့်ခဲ့ ③ port 3094–3097 ကို သုံးပြီး ရပ်လိုက်သည် (production 3001 မ ထိ)။

## §25 — 2026-11-20 04:25–04:29 UTC · `5aa947a` rate-limit timeout fix ကို production တင် + boot/health ပြန်စစ်

**Deploy** — `python deploy/deploy-zcom.py --server 118.27.151.191 --key-auth` → ✅ code **`0c7355c1`** (local = server) · restore point `20261120T042537Z_b5cbab5` (db.dump 4 MB · users 13 / properties 82 / transactions 10 / clients 7 / settings 101) · migrations **41 applied / 0 pending** · health **200**.

**`5aa947a` ပါဝင်မှု (deploy မတိုင်မီကတည်းက တိုင်း)**
| ဖိုင် | local md5 | prod md5 | |
|---|---|---|---|
| `server/src/lib/rateLimitStore.js` | `c820f3ac…` | `c820f3ac…` | ✅ တူ (fix ရောက်ပြီးသား) |
| `server/src/lib/rateLimit.js` | `b91574ad…` | `b91574ad…` | ✅ တူ |
| `server/test/deploy-hardening.test.js` | `c9618ad2…` | `c9618ad2…` | ✅ တူ |
| `server/.env.example` | `4fb82075…` | `77cd68e2…` | ⚠️ မတူ — deploy bundle က `.env*` (gitignore) ကို **မပို့**သဖြင့် prod တွင် အဟောင်း ကျန် (server မ သုံး၊ ပြဿနာ မ ဟုတ်) |

⇒ `5aa947a` ၏ rate-limit အပိုင်းသည် **`dd9080e0` (2026-11-19 10:23) ကတည်းက live** ဖြစ်ပြီး ဤ deploy က ကုဒ် မ ပြောင်း (docs commit များ သာ ပို့)။

### Boot အချိန် (ဤ deploy restart)
`04:26:36 Started re-app` → `04:26:37 [db] pool` → `04:26:37 [rate-limit] trust proxy` → **`04:26:48 Redis backend active`** → `04:26:48 ✅ running` ⇒ **12.00 s**။ တစ်နာရီအတွင်း restart ၄ ကြိမ်: **12 / 13 / 13 / 12 s** — ယခင် ၈ ကြိမ် (12–17 s) နှင့် တူ ⇒ ပုံမှန်၊ Redis စောင့်ဆွဲခြင်း မ ရှိ။

### `/api/health` — backend မှန်/မမှန်
| စစ်ဆေးချက် | ရလဒ် |
|---|---|
| loopback | **`"rateLimit":"redis"`** |
| public `https://umtkrealestate.com/api/health` | **`"rateLimit":"redis"`** |
| Redis တကယ် သုံး | login fail ၃ ကြိမ် ပြီး `dbsize=2` · keys `login-ip:::ffff:127.0.0.1` · `lock:login:::ffff:127.0.0.1:zz-boot-check` |
| deployed code ပေါ် guard (node **20.20.2**) | `REDIS_URL=192.0.2.1:6390` + 600 ms → log `Redis connect failed … timeout (600ms)` · **`{"dt":606,"backend":"memory"}`** |

**နောက်ဆုံး** — `re-app` active/enabled · `*:3001` pid **12297** · `NRestarts 0` · `/` **200** · used 703 MB / available 3,212 MB။

**ကန့်သတ်ချက်** — ① deploy ကို ထပ် run လုပ်ခြင်းဖြစ်၍ ကုဒ် အပြောင်းအလဲ မ ပါ (fix ရှိပြီးသား) ② 30 s နောက် redis self-heal ကို မ စောင့်ကြည့်ခဲ့ ③ test lock key (`zz-boot-check`) ကို TTL ကုန်သည်အထိ ထားခဲ့ (localhost key)။

## §26 — 2026-11-20 04:34–04:37 UTC · ထပ် deploy ပြီး health `redis` + site အပြည့် စစ်

**Deploy** — ✅ code **`225137cb`** (local = server) · restore point `20261120T043422Z_0c7355c` (db.dump 4 MB) · migrations **41 applied / 0 pending** · deploy ကိုယ်တိုင်၏ health check `HTTP 200 {"rateLimit":"redis"}`။ (ကုဒ် အပြောင်းအလဲ မ ပါ — §25 နှင့် တူညီသော tree၊ docs commit သာ ပို့။)

### `/api/health` — `rateLimit:"redis"` ✔
| နေရာ | ရလဒ် |
|---|---|
| loopback `127.0.0.1:3001` | **`"rateLimit":"redis"`** |
| public `https://umtkrealestate.com/api/health` | **`"rateLimit":"redis"`** |

### Site အလုပ်လုပ်/မလုပ် (public HTTPS)
| route | status | content-type | အချိန် |
|---|---|---|---|
| `/` | **200** | `text/html; charset=utf-8` | 0.347 s |
| `/login` | **200** | `text/html; charset=utf-8` | 0.360 s |
| `/properties` | **200** | `text/html; charset=utf-8` | 0.339 s |
| `/api/public/properties?page=1&limit=3` | **200** | `application/json` | 0.397 s — `{"total":73,"items":[…]}` |
| static asset `/assets/index-dUvPp6R_.js` | **200** | `application/javascript` | 282,049 B |

### Boot + backend
- `04:35:21 Started` → `04:35:34 ✅ running` = **13.00 s** (restart ၃ ကြိမ် နောက်ဆုံး: 13 / 12 / 13 s) · sequence တွင် `[rate-limit] Redis backend active` ပါ
- Redis: `PING → PONG` · login fail ၂ ကြိမ် ပြီး `dbsize=2` (`login-ip:::ffff:127.0.0.1`, `fail:login:::ffff:127.0.0.1:zz-post-deploy`) ⇒ label သာ မ ဟုတ်
- `re-app` active/enabled · `*:3001` pid 13659 · failed units **0** · used 696 MB / available 3,219 MB

**ကန့်သတ်ချက်** — ① deploy ၃ ကြိမ် ဆက်တိုက် (၂၅၊ ၂၆) ဖြစ်ပြီး ကုဒ် မ ပြောင်း; ထို့ကြောင့် ဤစစ်ဆေးချက်သည် *runtime state* ကို ပြသည် ② authenticated route (dashboard) ကို browser session ဖြင့် မ စမ်းခဲ့ — public route များနှင့် asset သာ ③ 30 s redis self-heal မ စောင့်ကြည့်ခဲ့။

## §27 — 2026-11-20 04:40–04:43 UTC · ဒုတိယ reboot စမ်း (swap fstab fix ပါ) — PM2 မ ပြန် · re-app auto · health 200

**Reboot မတိုင်မီ ကြိုစစ်ချက် (အန္တရာယ်)**
| အန္တရာယ် | အခြေအနေ |
|---|---|
| **swap** | `/home/.swap` (2 GB) ကို လက်ဖြင့် `swapon` ထားပြီး **`/etc/fstab` ထဲ မ ပါ** ⇒ reboot ပြီး swap ပျောက်မည် (`MemorySwapMax 256M` အလကား ဖြစ်) → **fstab ထည့်ပြီး** reboot (backup `/root/fstab.bak.20261120-044040` · `findmnt --verify` ✔ · `swapoff` → `swapon -a` ✔) |
| Redis | `appendonly no` (RDB သာ) ⇒ rate-limit counter အနည်းငယ် ပျောက်နိုင်; user session များ DB ထဲ ⇒ login မ ပျက် |
| downtime | reboot ကာလ in-flight export/upload ကျမည် (~၃၈ s + client retry) |
| PM2 | command · units ၀ · `/root/.pm2` · `/home/re-app/.pm2` ဖျက်ပြီးသား ⇒ ပြန်တက်ရန် အရာ မ ရှိ |
| enabled units | `re-app` · `nginx` · `postgresql` · `redis-server` enabled ✔ (`ssh` disabled သော်လည်း socket-activated) |
| disk / job | 31% သုံး (34 GB ကျန်) · journald 503 MB · backup/deploy လုပ်နေမှု မ ရှိ |
| `/home` | root fs (`/dev/vda1`) ပေါ် ⇒ boot အစောပိုင်းတွင် swap file ရနိုင် |

**Reboot** — boot_id `0ae00822…` → `03:57` ခေတ် … → **`23015a6c-d73e-4d58-9bb0-551e0c1c4b94`** · `uptime -s` **04:41:21** · SSH attempt 3 (~၁၈ s) ပြန်တက်။

### စစ်ဆေးချက်
| အချက် | ရလဒ် |
|---|---|
| **PM2** | `command -v pm2` **ABSENT** · units **0** · `pm2-root`/`pm2-re-app` **inactive** · God Daemon **NOT running** · `/root/.pm2`, `/home/re-app/.pm2` **none** ✔ |
| **`re-app`** | **enabled · active** · `ActiveEnterTimestamp 04:41:43` · **MainPID 1399** (user `re-app`) · `NRestarts 0` ✔ |
| memory caps | `MemoryHigh 1,153,433,600` · `MemoryMax 1,310,720,000` · `MemorySwapMax 268,435,456` — drop-in ပြန်တက် ✔ |
| listener | `*:3001` → pid **1399** (systemd MainPID တစ်ခုတည်း) |
| **health** | loopback **200** (`"rateLimit":"redis"`, `memMb 78 / memTotal 164`) · public **200** · `/` **200** (0.274 s) ✔ |
| **swap** | **`/home/.swap 2G` ပြန်တက်** (fstab မှ · used 0B) ✔ |
| boot timing | kernel 04:41:21 → systemd `Started` **04:41:43** → `Redis backend active` + `✅ running` **04:41:59** ⇒ systemd→ready **16.00 s** (ပုံမှန် 12–13 s; ယခု brotli cold) · kernel→serving **≈38 s** |
| core units | nginx · postgresql · redis = **active** · failed units **0** |
| memory | used 607 MB / available 3,308 MB |

**ကောက်ချက်** — reboot နှစ်ကြိမ် ဆက်တိုက် (03:11 နှင့် 04:41) အတူတူ: PM2 လုံးဝ မ ပြန်၊ `re-app` အလိုအလျောက် တက်၊ health 200။ ဒီတစ်ကြိမ်တွင် **swap လည်း fstab မှ ပြန်တက်**သဖြင့် §19 တွင် တွေ့ခဲ့သော အားနည်းချက် (swap က `/home` file ပေါ် · reboot တွင် ပျောက်) ကို ဖြေရှင်းပြီး။

**ကန့်သတ်ချက်** — ① fstab ပြင်ဆင်မှုကို `findmnt --verify` + `swapon -a` ဖြင့်သာ စစ်ပြီး (အခြား reboot မလုပ်) ② export/PDF ကို reboot ပြီး မ ပြန်စမ်းခဲ့ ③ downtime ကို external monitor ဖြင့် မ တိုင်းခဲ့ — SSH ပြန်ရချိန် (~၁၈ s) နှင့် app ready (04:41:59) မှ ခန့်မှန်း။
---

## §28 — 🔁 ဆာဗာ အခြေအနေ ကတ်မှ restart (2026-11-20 · `b5931de1` + helper တပ်)

**ရည်ရွယ်** — superadmin က Dashboard ရှိ "ဆာဗာ အခြေအနေ" ကတ်မှ app process ကို ပြန်စနိုင်ရန်
(shell မ လိုဘဲ · လုံခြုံစွာ · ပြန်တက်လာကြောင်း ကတ်ကိုယ်တိုင် ပြ)။

**တည်ဆောက်ပုံ** — `POST /api/system/restart` → `routes/system.js` က `sudo -n -- /usr/local/sbin/re-app-restart`
(spawn · arg array · shell မ ဖွင့်) → helper က root-only ဖြစ်ပြီး `systemd-run --on-active=3s systemctl restart re-app`
⇒ HTTP response (202) က app မသေမီ ပြန်ရသည်။ Client က ပြီးနောက် `/api/health` ကို ၂ စက္ကန့်ခြား poll လုပ်၍
ကျချိန်/ပြန်တက်ချိန်ကို ကတ်တွင် ပြသည်။

| စစ်ဆေးချက် | ရလဒ် |
|---|---|
| `node --test server/test/system-restart-guard.test.js` | **11/11 pass** (route · helper · sudoers path တူညီမှု) |
| `client` `npm run build` | ✔ 25.4 s · `Dashboard-*.js` ထဲတွင် restart UI ပါ |
| `GET /api/system` (superadmin) | `restart: {enabled: true, cooldown_ms_left: 0, confirm_text: "RESTART"}` |
| ① `confirm` မပါ | **400** `confirm_required` |
| ② `Origin: https://evil.example` | **403** `origin_mismatch` |
| ③ `confirm: "restart"` (case မှား) | **400** `confirm_required` |
| ④ သာမန် admin (`MSZ`) | **403** "ဆူပါ အက်ဒမင် သာ" |
| ⑤ token မပါ | **401** |
| ⑥ အတည်ပြု (`admin`) | **202** `{ok:true, scheduled:true, host:"umtk-server", eta_sec:5}` |
| ⑦ ချက်ချင်း ထပ် | **429** `retry_after_ms: 59972` · `Retry-After: 60` |
| ⑧ MainPID | **3686 → 4129** (systemd restart တကယ် ဖြစ်) |
| ⑨ health (1s poll) | t=1–3s **200** (မသေမီ) · **t=4–15s 000** (ကျ) · **t=16s 200** ⇒ **downtime ≈12 s** |
| ⑩ audit `activity_logs` | `system_restart \| system \| {"ip":"::ffff:127.0.0.1","ua":"curl/8.5.0","host":"umtk-server","mode":"bearer","helper":"/usr/local/sbin/re-app-restart"}` |
| ⑪ sudoers စစ် | `re-app` က `(root) NOPASSWD: /usr/local/sbin/re-app-restart ""` **တစ်ခုတည်း** · argument ပါလျှင် **ငြင်း** ✔ |
| ⑫ public | `https://umtkrealestate.com/api/health` **200** · `/login` **200** |

**helper/sudoers တပ်ဆင်မှု** — `deploy/install-restart-helper.sh` (root) က
`/usr/local/sbin/re-app-restart` **root:root 0755** · `/etc/sudoers.d/re-app-restart` **root:root 0440** ·
`visudo -c` ✔ (မမှန်လျှင် drop-in ကို ဖျက်ပြီး ရပ် — sudo lock-out ကာကွယ်)။

**ကန့်သတ်ချက်** — ① UI ကို browser ဖြင့် **မ နှိပ်စမ်းခဲ့** (ဖိုင်တင်/API အဆင့်သာ စစ်) ② cooldown က process
memory ထဲမှာ ဖြစ်၍ restart ပြီးသည်နှင့် ပြန်စသည် (double-click ကာကွယ်ရန် ရည်ရွယ် — restart ကြားတွင်
ပြန်ခေါ်လျှင် ထပ်ခွင့်ပြု) ③ restart ချိန် ~၁၂ စက္ကန့် site ရပ်သည် (in-flight request များ ကျမည်)။
---

## §29 — 🧾 authenticated export/PDF ရောသည့် ၃၀ မိနစ် soak (2026-11-20)

**ရည်ရွယ်** — §11 ၏ soak က public read path တစ်ခုတည်း ဖြစ်သဖြင့် CPU worker (xlsx) နှင့် Chrome (PDF)
လမ်းကြောင်းကို လုံးဝ မ စစ်ဖြစ်ခဲ့။ ယခု ထို authenticated လမ်းကြောင်းကို နိမ့်သော အချိုးဖြင့် ရောပြီး
**memory က `MemoryMax` အတွင်း ရှိမရှိ** ကို ၃၀ မိနစ် တိုင်းတာ။

**ပတ်ဝန်းကျင်** — production `umtkrealestate.com` · loopback `http://127.0.0.1:3001` · 2026-11-20 05:56:24Z → 06:26:24Z (1800s)
· `/api/public/properties?page=1&limit=12` @ **c=5** · export mix **1/4000** —
`/api/reports/export?tab=properties` (xlsx) + `/api/reports/export/pdf?tab=properties` (Chrome) · Bearer token (admin, TTL 45m)
· bucket 30s · script `server/scripts/soak.mjs` (`npm run soak`) · raw `docs/SOAK-2026-11-20.jsonl` (60 bucket)

**စုစုပေါင်း** — request **581,523** · **error 0** (`200×581,523`) · rps **297–334** · p95 **20.5–24.9 ms**
· export mix **145 ခု** (xlsx ~73 · pdf ~72) · **export error 0** · 429 လုံးဝ မ တွေ့ (PDF 5/min limit ကို မ ထိ)

| အချိန် | RPS | p95 | error | cgroup mem | node RSS |
|---|---|---|---|---|---|
| t=30–300 (၅ မိနစ်) | 322.0 | 21.8 ms | 0 | 747.8 MiB | 317.7 MiB |
| t=330–601 | 322.2 | 21.5 ms | 0 | 849.9 MiB | 348.3 MiB |
| t=631–901 | 323.7 | 21.4 ms | 0 | 877.4 MiB | 373.1 MiB |
| t=931–1202 | 324.1 | 21.4 ms | 0 | 886.0 MiB | 382.4 MiB |
| t=1232–1502 | 317.7 | 22.4 ms | 0 | 885.1 MiB | 383.6 MiB |
| t=1532–1800 | 326.8 | 21.7 ms | 0 | **896.0 MiB** | 394.6 MiB |

**Memory စစ်ဆေးချက် (အဓိက မေးခွန်း)**

| တိုင်းတာချက် | တန်ဖိုး | ဆန့်ကျင်ဘက် |
|---|---|---|
| `MemoryHigh` | **1,100 MiB** (1,153,433,600 B) | — |
| `MemoryMax` | **1,250 MiB** (1,310,720,000 B) | ယခင် 1500M ကို §22 တွင် 1250M သို့ ချထားပြီး |
| soak အတွင်း cgroup အမြင့်ဆုံး | **922 MiB** (492–922) | Max ၏ **73.8%** · High ၏ 83.8% |
| bucket 60 ခုအတွင်း `≥1100 MiB` | **0 ခု** | High ကို မ ထိ |
| `MemoryPeak` (service တက်ချိန်မှ စုစုပေါင်း) | **993 MiB** | 30 မိနစ် soak အပါအဝင် — High အောက် |
| `memory.events` | `low 0 · high 0 · max 0 · oom 0 · oom_kill 0` | throttle/OOM လုံးဝ မ ဖြစ် |
| `MemorySwapCurrent` | **0 B** | swap ကို မ ထိ |
| `NRestarts` | **0** | soak အတွင်း crash/restart မ ရှိ |
| ရပ်ပြီး 45s | 820 MiB (cgroup) | load ရပ်လျှင် ပြန်ကျ |

**သုံးသပ်ချက်** — PDF (Chrome) + xlsx worker ပါ ၃၀ မိနစ်ကြာ ရောထားသော်လည်း **`MemoryMax` နှင့် ကွာ 328 MiB**
ကျန်သည် (922 vs 1250)၊ `memory.events` တွင် `high/max/oom` အားလုံး 0 ⇒ **memory ကန့်သတ်ချက်အတွင်း လုံးဝ ရှိသည်**။
Latency လည်း တိုးမလာ (p95 21.8 → 21.7 ms)။ cgroup သည် ပထမ ၁၀ မိနစ်တွင် 747 → 877 MiB တက် (page cache + Chrome warm)
ပြီးနောက် **ပြား** (877 → 896 MiB၊ နောက်ဆုံး ၁၅ မိနစ် +19 MiB)။ RSS 306 → 403 MiB (+97) — အများစု ပထမ ၁၅ မိနစ်
(V8 heap/Chrome) ပြီးနောက် နှေးသွား ⇒ ဤ ၃၀ မိနစ်အတွင်း **leak အထောက်အထား မ တွေ့**။

**ကန့်သတ်ချက်** — ① export အချိုး 1/4000 (≈4.8 ခု/မိနစ်) သာ — PDF 5/min rate limit ကို မ ထိစေရန် ရည်ရွယ်ချက်ရှိရှိ နိမ့်ထားသည်
(တကယ့် အသုံးပြုသူ အချိုးနှင့် မ တူ) ② export ၂ မျိုးသာ (xlsx properties · pdf properties) — report တခြား tab မ ပါ
③ HTTP loopback (nginx/TLS မ ပါ) ⇒ latency တွင် TLS မ ပါ ④ `memory.current` တွင် page cache ပါ ရော (kernel က လိုအပ်လျှင် ပြန်လွှတ်နိုင်)
⑤ ၃၀ မိနစ်သာ — နာရီကြာ leak ကို မ စစ်နိုင်။
## §30 — 2026-11-20 14:00–14:40 UTC · export latency ကို **server-side phase** အဖြစ် ခွဲတိုင်း (`Server-Timing`) + §13 နှင့် ယှဉ်

**မေးခွန်း (§13 ၏ ကန့်သတ်ချက်)** — §13 တွင် export ကို browser မှ လွှတ်သဖြင့် **WAN RTT + download** ပါ ပါသည်။ "server က နှေး" လား "ကွန်ရက် က နှေး" လား ကို ခွဲ မ ပြနိုင်ခဲ့။

### ဖြေရှင်းချက် — ကုဒ် (commit `bf44bd3` နောက်)

`server/src/lib/exportTiming.js` (အသစ်) + wiring ၅ နေရာ —
`Server-Timing` header (browser DevTools → Network → Timing; curl/soak ကလည်း ဖတ်နိုင်) နှင့် journal log `[export-timing] 200 GET /reports/export · data=… build=… queue=… cpu=… prep=… ms`

| phase | အဓိပ္ပါယ် | တိုင်းသည့်နေရာ |
|---|---|---|
| `data` | DB မှ export row ဆွဲချိန် | `routes/reports.js` |
| `buildq` | PDF build slot (`PDF_BUILD_LIMIT`) စောင့်ချိန် | `lib/pdf.js` |
| `build` | main thread HTML string ဆောက်ချိန် | `lib/pdf.js` |
| `queue` | CPU pool တွင် worker လွတ်သည်အထိ စောင့်ချိန် | `lib/cpuPool.js` |
| `cpu` | worker ကိုယ်တိုင် တိုင်းသည့် handler ကြာချိန် (Chrome / exceljs) | `workers/cpuWorker.js` → `cpuPool` |
| `prep` | request စ → ပထမ byte = **server-side တစ်ခုလုံး** (send/download မ ပါ) | middleware |

`client total − prep` = ကွန်ရက် (WAN RTT + download) + client overhead။
Request တစ်ခုချင်း သီးခြား ရေတွက်ရန် AsyncLocalStorage; worker message callback တွင် store မ ရှိသဖြင့် job တွင် timing object ကို ယူသွားပြီး `addPhaseTo()` ဖြင့် ပြန်ရေးသည်။

### ရလဒ် ① — production loopback (server-side total; WAN မ ပါ · `118.27.151.191`)

| endpoint | samples (ms) | ပျမ်း/median | ဖိုင် |
|---|---|---|---|
| `GET /api/reports/export?tab=transactions` | 63.0 (cold) · 36.3 · 20.5 · **16.9 · 19.2 · 18.9 · 23.4 · 18.6** | med **19.0** | 8,063 B |
| `GET /api/reports/export?tab=properties` | 50.5 · 54.3 · 43.1 · 38.5 · 56.6 · 53.7 · 34.5 · 42.2 | med **46.8** | 14,929 B |
| `GET /api/reports/export/pdf?tab=transactions` | 719 · **613** · 609 | med **613** | 282.8 KB |

### ရလဒ် ② — phase ခွဲ (local loopback · ဤကုဒ် · 3 samples/endpoint)

| endpoint | data | buildq | build | queue | cpu | prep |
|---|---|---|---|---|---|---|
| xlsx transactions | 1.7–2.0 | — | — | 0.0 | 16.4–18.8 | **22.3–25.2** |
| xlsx properties | 3.1 / 2.1 / 2.4 | — | — | 0.0–0.1 | 10.5–19.9 | **17.4–27.4** |
| reports PDF (txns, 313 KB) | 1.8–3.3 | 0.0 | 30.7–44.1 | 0.0 | **685.5–774.0** | **725–824** |
| properties PDF (285 KB) | — | 0.0 | 25.6–32.2 | 0.0 | **606.0–628.2** | **640–674** |

⇒ **PDF ၏ 88–94% သည် Chrome `cpu`** (0.61–0.77 s); `build` 26–44 ms သာ (§14 တွင် တိုင်းခဲ့သည့် ~1.4 s/ခု မဟုတ်တော့ — ထိုအချိန်က export row ကြီးများ ဖြစ်သည်)။ xlsx က လုံးဝ worker ပေါ် (cpu 10–20 ms) — queue စောင့်ချိန် ~0 (idle pool)။ rate-limit ကျလျှင် `429` တွင်လည်း `prep≈2 ms` ဖြင့် ပြသည်။

### §13 နှင့် ယှဉ် (တူညီသော endpoint · တူညီသော ဖိုင်အရွယ်အစား)

| အခြေအနေ | §13 (client-observed · WAN ပါ) | ယခု server-side (loopback) | ကွာခြားချက် = ကွန်ရက်+client |
|---|---|---|---|
| xlsx transactions · idle | **82 ms** (79 · 79 · 82 · 83) | **19 ms** (med) | **≈ 63 ms** |
| xlsx properties · idle | **161 ms** (151 · 160 · 161 · 167) | **47 ms** (med) | **≈ 114 ms** |
| xlsx transactions · load | 141 ms (med) | — | (WAN 63 နှုတ်လျှင် server-side ≈ 78 ms) |
| xlsx properties · load | 227 ms (med) | — | (WAN 114 နှုတ်လျှင် server-side ≈ 113 ms) |

- ဖိုင်အရွယ်အစား §13 နှင့် တိတိကျကျ တူ (8,063–8,064 B · 14,929–14,931 B) ⇒ တူညီသော အလုပ်ကို နှိုင်းယှဉ်သည်။
- **§13 ၏ latency တွင် ~77% / ~71% သည် ကွန်ရက်+client** ဖြစ်သည် (63/82 · 114/161) — server ကိုယ်တိုင် 19/47 ms သာ။
- §13 တွင် load အောက် **+45–66 ms** တိုးသည်ဟု မြင်ရသည် — WAN ကို ကိန်းသားယူလျှင် ထို တိုးမှုသည် **server-side contention** (PG pool · CPU pool) ဖြစ်ကြောင်း ဤခွဲတိုင်းချက်က အတည်ပြု ပုံစံ ဖြစ်သည် (§13 ၏ အဓိပ္ပာယ်ဖွင့်ဆိုချက်နှင့် ကိုက်)။
- PDF: §13 တွင် PDF မ ပါ; §6 (local dev · vCPU 4) တွင် 613–981 ms / 280–313 KB; prod loopback ယခု **613 ms / 282.8 KB** ⇒ §6 နှင့် တူညီအဆင့်။

**ကန့်သတ်ချက်** — ① `Server-Timing` ကို **ဤပြင်ဆင်ချက် deploy ပြီးမှ** production တွင် ရမည် (ဤပိုင်း prod deploy မ လုပ်ရသေး) ⇒ အထက်ပါ phase ခွဲသည် local (Windows · 4 vCPU) တိုင်းတာချက်; prod ၏ server-side total က loopback curl ဖြင့် သီးသန့် တိုင်းထားသည် ② client session token (admin) ဖြင့် ဖြစ်သဖြင့် same-auth; browser cache/compression မ ပါ ③ `cpu` သည် worker thread ၏ handler ကြာချိန် — worker spawn/import (ပထမ run) ပါဝင်သည် (cold 63 / 2.6 s ဟု မြင်ရ) ④ 3–8 sample သာ ⇒ p95 မ ဟုတ် median ဖြင့် နှိုင်းယှဉ်သည်။
