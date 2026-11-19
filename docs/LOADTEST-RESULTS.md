# 📊 Load test ရလဒ်

### Load test — 2026-11-18 04:59

Target `http://127.0.0.1:3001` · duration 10s/run · autocannon 9 · Node v24.20.0

| Endpoint | Concurrency | Throughput (req/s) | TTFB p50 | TTFB p99 | TTFB max | Bytes/s | Errors |
|---|---|---|---|---|---|---|---|
| `/api/health` | 10 | 2355 | 3.0 ms | 15.0 ms | 103.0 ms | 3927 KB | 0 |
| `/api/health` | 50 | 2778 | 17.0 ms | 34.0 ms | 94.0 ms | 4634 KB | 0 |
| `/api/health` | 100 | 2672 | 35.0 ms | 77.0 ms | 158.0 ms | 4457 KB | 0 |
| `/api/public/summary` | 10 | 2580 | 3.0 ms | 8.0 ms | 735.0 ms | 4154 KB | 0 |
| `/api/public/summary` | 50 | 2607 | 17.0 ms | 41.0 ms | 260.0 ms | 4196 KB | 0 |
| `/api/public/summary` | 100 | 2440 | 37.0 ms | 114.0 ms | 626.0 ms | 3929 KB | 0 |
| `/api/public/properties?limit=20` | 10 | 840 | 10.0 ms | 40.0 ms | 125.0 ms | 19607 KB | 0 |
| `/api/public/properties?limit=20` | 50 | 972 | 48.0 ms | 90.0 ms | 127.0 ms | 22667 KB | 0 |
| `/api/public/properties?limit=20` | 100 | 930 | 99.0 ms | 224.0 ms | 361.0 ms | 21691 KB | 0 |
| `/api/public/settings` | 10 | 2349 | 3.0 ms | 11.0 ms | 233.0 ms | 6119 KB | 0 |
| `/api/public/settings` | 50 | 2336 | 20.0 ms | 46.0 ms | 104.0 ms | 6084 KB | 0 |
| `/api/public/settings` | 100 | 2512 | 38.0 ms | 83.0 ms | 131.0 ms | 6543 KB | 0 |
| `/api/public/agents` | 10 | 728 | 13.0 ms | 22.0 ms | 62.0 ms | 1164 KB | 0 |
| `/api/public/agents` | 50 | 746 | 66.0 ms | 104.0 ms | 149.0 ms | 1193 KB | 0 |
| `/api/public/agents` | 100 | 763 | 128.0 ms | 197.0 ms | 226.0 ms | 1220 KB | 0 |

> ⚠️ local server (http://127.0.0.1:3001) တွင် တိုင်းတာချက် — production မ ဟုတ်။
