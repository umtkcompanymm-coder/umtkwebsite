# ⚙️ CPU-bound အလုပ်များကို event loop မှ ခွဲထုတ်ခြင်း (worker threads)

> 2026-11-18 · `server/src/lib/cpuPool.js` + `server/src/workers/cpuWorker.js`

## ဘာကို ဘာကြောင့် ရွှေ့ခဲ့သလဲ

| အလုပ် | ယခင် (main loop) | ယခု |
|---|---|---|
| **ExcelJS** — `xlsxBuffer` · `xlsxFile` · `readSheet` (upload parse) | row ၂၀,ဝဝဝ export တွင် event loop **~1.2 s** လုံးဝ ရပ် | worker thread |
| **Puppeteer PDF** — `htmlToPdf` · `htmlToPdfFile` | Chrome render ကိုယ်တိုင် off-loop ဖြစ်သော်လည်း browser/PDF buffer က main process ထဲ | worker thread #0 (Chrome ပါ ထို thread ထဲ) |
| **pdf-lib watermark** — `applyPdfWatermark` (PDF upload) | page တိုင်း JS ဖြင့် ရေး → စာမျက်နှာ များလျှင် ရပ် | worker thread |
| **sharp thumbnail** — `makePhotoThumb` | sharp native (threadpool) ဖြစ်သော်လည်း encode က main process memory ထဲ | worker thread |
| **မြန်မာစာ watermark strip** — SVG → Chrome screenshot | main process ၏ Chrome | worker thread ၏ Chrome |

## ဒီဇိုင်း (အဓိက အချက် ၅ ချက်)

1. **`cpuPool.js`** — worker thread pool (default 2 · `CPU_POOL_SIZE`). FIFO queue၊ task timeout၊ worker crash/timeout ဖြစ်လျှင် job ကို reject လုပ်ပြီး worker အသစ် ဖွင့်။
2. **call site မ ပြောင်း** — `lib` function များအတွင်းတွင် dispatch လုပ်သည် (`cpuPoolEnabled()` စစ်၍ `runTask(...)`၊ မရလျှင် `*Direct` inline)။ route ၂၀ ကျော် မ ထိရ။
3. **Chrome တစ်ခုသာ** — `pdf.file` / `pdf.buffer` / `pdf.watermark` / `render.png` တို့ကို **တစ်ချိန်တည်း ၁** ကန့်သတ် (`TYPE_LIMIT`)။ MemoryMax 1500M အတွင်း နေရန်။
4. **worker #0 ကို ပင်ထား** — boot ချိန် `warmUpPdf()` က `pdf.warm` task ဖြင့် ထို thread ၌ Chrome ကို ကြိုဖွင့်။ ကျန် worker များက idle ၅ မိနစ် ပြီးလျှင် ရပ် (memory ပြန်လွတ်)။
5. **worker ထဲ DB connection ၁ ခုသာ** — `images.js → db.js` ကို worker က ဆွဲမိသဖြင့် `PG_POOL_MAX=1` ကို worker bootstrap တွင် သတ်မှတ်ထားသည် (မဟုတ်လျှင် worker တိုင်း connection ၂၀ ဖွင့်မည်)။

## ချိန်ညှိချက် (server/.env)

```ini
CPU_POOL=1              # 0 = pool ပိတ် (ယခင် inline အပြုအမူ — rollback လမ်း)
CPU_POOL_SIZE=2         # worker အရေအတွက် (max 4)
CPU_WORKER_IDLE_MS=300000   # 0 = idle ဖြစ်လည် မ ရပ်
CPU_TASK_TIMEOUT_MS=180000  # ဤအချိန်ကျော်လျှင် worker ကို ရပ် (Chrome hang)
```

စစ်ရန် — `curl -s https://<host>/api/health | jq .cpu`
```json
{"enabled":true,"workers":2,"size":2,"busy":0,"queued":0,"running":{}}
```

## တိုင်းတာချက် (local · Windows · Node 24)

event loop lag ကို 20 ms တစ်ခါ နှိုး၍ တိုင်းသည် (`loop_worst` = အကြီးဆုံး ရပ်ချိန်)။

| အလုပ် | ယခင် (inline) | ယခု (worker) |
|---|---|---|
| ExcelJS ၂၀,ဝဝဝ row | task 1,619 ms · **loop_worst 1,203 ms** | task 1,785 ms · **loop_worst 15 ms** |
| Puppeteer PDF (၃၀၀ ပိုဒ်) | 511 ms · loop_worst 13 ms | 503 ms · loop_worst 14 ms |
| xlsx ၅ ခု တစ်ပြိုင်နက် (၅,ဝဝဝ row စီ) | — | စုစုပေါင်း 1,314 ms · **loop_worst 15 ms** |

အနှစ်ချုပ် — **ExcelJS/read/watermark** တွင် loop ရပ်ချိန် ~၈၀ ဆ လျော့ (1,203 → 15 ms)။
Puppeteer PDF သည် Chrome ကိုယ်တိုင် process ခွဲဖြစ်ပြီးသားမို့ loop ကို သိပ်မ ရပ်ခဲ့ပါ —
ရွှေ့ရသည့် အကျိုးမှာ **Chrome/buffer ကို API process ထဲမှ ထုတ်**၍ concurrency ကို ၁ ခုတည်း
ကန့်သတ်နိုင်ခြင်း (memory spike မ ဖြစ်စေရ) ဖြစ်သည်။ task အချိန် အနည်းငယ် တိုးသည်
(structured-clone + worker ဖြင့် ပို့/ယူ) — သို့သော် API latency ကို မ ထိခိုက်တော့ပါ။
5. **shutdown** — `shutdownCpuPool()` က worker အားလုံးကို ရပ်သည် (retire helper တစ်ခုတည်း: error · idle · SIGTERM)။ snapshot ယူပြီးမှ ရပ်ရမည် — `retire()` က array မှ ဖယ်သဖြင့် တိုက်ရိုက် `map` လုပ်လျှင် worker ကျန်ခဲ့သည် (2026-11-18 တွင် ပြင်ခဲ့ · `test/cpu-pool-shutdown.test.js` ဖြင့် ချုပ်)။
