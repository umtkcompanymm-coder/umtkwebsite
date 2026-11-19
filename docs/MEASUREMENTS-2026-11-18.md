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
- PG settings: `max_connections=100` · `shared_buffers=64MB` · `effective_cache_size=4GB` · `work_mem=4MB` · connection အသုံး ၅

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
