# 🔴 Redis Rate-Limit — Multi-instance Runbook

> **အခြေအနေ:** production တွင် **ချိတ်ပြီး** (2026-11-18) — `GET /api/health` → `"rateLimit":"redis"`
> **ကုဒ်:** `server/src/lib/rateLimitStore.js` (Redis + in-memory fallback) · `ioredis ^6`

---

## ၁) ဘယ်လို အလုပ်လုပ်သလဲ

| အခြေအနေ | backend | အကျိုးသက်ရောက်မှု |
|---|---|---|
| `REDIS_URL` မ ထား (local dev) | `memory` | instance တစ်ခုသာ · restart လျှင် counter ပျောက် |
| `REDIS_URL` ထား (production) | `redis` | instance အားလုံး counter တစ်ခုတည်း မျှဝေ — limit ကို တစ်ပြေးညီ ကျင့် |
| Redis ချိတ်မရ / op fail | `memory` (fail-open) | request မ ပိတ် · `[rate-limit]` log တွင် error တစ်ကြိမ်သာ (60s throttle) |

- Sliding window ကို **Lua script** ဖြင့် atomic လုပ် (`ZADD` + `ZREMRANGEBYSCORE` + `ZCARD`) → instance များကြား race မ ဖြစ်။
- Lock (login failure) ကိုလည်း Lua ဖြင့် atomic (`fail:`/`lock:` key)။
- key အားလုံးတွင် **TTL** ရှိ (`PEXPIRE window` / `PX lockMs`) → အလိုအလျောက် ရှင်း၊ လက်ဖြင့် flush မ လို။
- key ပုံစံ: `login-ip:<ip>` · `forgot:<ip>` · `fail:<key>` · `lock:<key>`

---

## ၂) Production တွင် လုပ်ခဲ့သည့် အဆင့်များ (✅ ပြီး)

```bash
# 1. Redis ရှိပြီးသား ဟုတ်မဟုတ် (Ubuntu: redis-server 7.0.15)
systemctl is-active redis-server && redis-cli ping        # active · PONG

# 2. Local-only ဖြစ်ကြောင်း စစ် (ပြင်ပမှ မ ချိတ်နိုင်ရ)
redis-cli config get bind            # 127.0.0.1 -::1
redis-cli config get protected-mode  # yes

# 3. Memory bound — rate-limit key များသာ သိမ်း၍ ကျန်မည့် RAM ကို ကာကွယ်
redis-cli config set maxmemory 128mb
redis-cli config set maxmemory-policy volatile-lru     # TTL ရှိသော key များသာ ဖယ်
# /etc/redis/redis.conf ထဲတွင်လည် တြဲရေး — restart ပြီးလျှင် ပြန်တပ်ရန်
#   # UMTK rate-limit bounds (2026-11-18)
#   maxmemory 128mb
#   maxmemory-policy volatile-lru

# 4. App ကို ချိတ် (credential မလို — localhost)
#    /opt/realestate/server/.env
echo 'REDIS_URL=redis://127.0.0.1:6379' >> /opt/realestate/server/.env
systemctl restart re-app
```

**✅ 2026-11-18 deploy မှစ၍ boot ချိန်တွင် ကြိုချိတ်သည်** (`warmRateLimitStore()` — `app.listen` မတိုင်မီ) → restart ပြီးချင်း health က `redis` ကို ချက်ချင်း ပြသည်။ အောက်ပါ လက်ဖြင့်စစ်ခြင်းကို မူလ (lazy connect) အခြေအနေအတွက် သိထားရန် ချန်ထားသည်: boot ချိန်တွင် Redis မ ချိတ်သေး။
rate-limit ပါသော route တစ်ခု ခေါ်သည့် အခါမှ ချိတ်ပြီး `backend` က `redis` သို့ ပြောင်းသည်။
ထို့ကြောင့် restart ပြီးချင်း health က `memory` ပြနေလျှင် ချို့ယွင်းမှု မ ဟုတ် — အောက်ပါအတိုင်း စစ်ပါ။

```bash
curl -s -X POST -H 'Content-Type: application/json' -d '{}' http://127.0.0.1:3001/api/auth/login >/dev/null
curl -s http://127.0.0.1:3001/api/health          # → "rateLimit":"redis"
journalctl -u re-app -n 30 --no-pager | grep rate-limit
```

---

## ၃) စစ်ဆေးချက် ရလဒ် (2026-11-18 · production)

| စစ်ချက် | ရလဒ် |
|---|---|
| Redis ဗားရှင်း / bind | 7.0.15 · `127.0.0.1 -::1` · protected-mode `yes` |
| `maxmemory` / policy | `128 MB` · `volatile-lru` (live + `/etc/redis/redis.conf`) |
| app log | `[rate-limit] Redis backend active — multi-instance ready` ✅ |
| `/api/health` | `"rateLimit":"redis"` ✅ |
| forgot limiter (5/1h) | #1–#5 → 400 `forgot_email_required` · #6,#7 → **429** ✅ |
| **အခြား process** မှ တူညီသော counter | `store.hit(forgot:::ffff:127.0.0.1, 1h, 5)` → `ok:false` (retry ~1h) ✅ — counter မျှဝေပြီး |
| Redis memory | ~1.2 MB · keys ၂ ခု (စမ်းသပ်မှု key ကို ရှင်းပြီး) |

> စမ်းသပ်မှုကို **localhost IP** ဖြင့်သာ လုပ်ခဲ့သည် — အသုံးပြုသူ အမှန်တကယ်၏ counter ကို မ ထိ။

---

## ၄) ဒုတိယ instance ထည့်ရန် (multi-instance အဆင့်)

1. **Port အသစ်** — `.env` ထဲ `PORT=3001` ပါသဖြင့် platform env ကို override လုပ်သည်။
   ဒုတိယ instance ကို `PORT=3002` ဖြင့် run လိုလျှင် `DOTENV_NO_OVERRIDE=1` နှင့် တြဲရမည်
   (မဟုတ်လျှင် `.env` က 3001 သို့ ပြန်ချသည်)။
2. **nginx upstream** — `deploy/nginx-realestate.conf` တွင်
   ```nginx
   upstream re_app { server 127.0.0.1:3001; server 127.0.0.1:3002; keepalive 32; }
   proxy_pass http://re_app;
   proxy_http_version 1.1;
   proxy_set_header Connection "";
   ```
   `location /` နှင့် `/api/` နှစ်ခုလုံး `re_app` ကို ညွှန်ရမည်။
3. **systemd** — `re-app@.service` template (သို့) `re-app2.service` ကို `PORT=3002` ဖြင့်။
   memory cap ကို instance တစ်ခုစီအတွက် **750M** ခန့် (လက်ရှိ 1500M ကို နှစ်ပိုင်း) သတ်မှတ်ပါ။
4. **မျှဝေရမည့် အရာများ**
   - `REDIS_URL` — အားလုံး တူညီရမည် (မဟုတ်လျှင် counter ကွဲမည်)
   - uploads folder — instance များ တူညီသော disk ကို သုံးရမည် (သို့) object storage သို့ ရွှေ့ရမည်။
     server တစ်ခုတည်းတွင် port ကွဲရုံသာ ဖြစ်လျှင် ပြဿနာ မ ရှိ။
   - JWT — `JWT_SECRET` တူညီရမည် (မဟုတ်လျှင် တစ်ခုမှ ထုတ်သော token ကို ကျန်တစ်ခု လက်မ ခံ)။
5. **Session affinity မ လို** — auth သည် JWT ဖြစ်ပြီး rate-limit state က Redis တွင် ရှိသည်။

---

## ၅) နေ့စဉ် စောင့်ကြည့်ရန်

```bash
redis-cli info memory | grep -E 'used_memory_human|maxmemory_human'
redis-cli dbsize                                  # key အရေအတွက် (TTL ဖြင့် အလိုအလျောက် ရှင်း)
redis-cli info stats | grep -E 'evicted_keys|rejected_connections'
journalctl -u re-app --since '1 hour ago' | grep '\[rate-limit\]'
```

- `evicted_keys` တက်လာလျှင် `maxmemory` ကို တိုးပါ (rate-limit key များသာ ဖြစ်သဖြင့် ဆုံးရှုံးမှု မ ဆိုးရွား — limit အနည်းငယ် လျော့သွားရုံ)။
- `[rate-limit] redis op failed — fail-open` ထပ်ခါတလဲ ပေါ်လျှင် Redis/ကွန်ရက် စစ်ပါ — app သည် memory backend သို့ ကျသွားမည် (limit က instance တစ်ခုစီတွင် သီးခြား ဖြစ်မည်)။
- backup/restore: rate-limit key များသည် သည် **ephemeral** — RDB/AOF ကို မှီခိုရန် မ လို။

---

## ၆) ပြန်လည် ဖြုတ်ရန် (rollback)

```bash
# .env ထဲမှ REDIS_URL ကို comment/ဖျက် → restart
systemctl restart re-app        # → in-memory backend (single instance)
```
Redis service ကို မ ဖျက်ရ — single instance တွင် memory backend ဖြင့် ဆက်အလုပ်လုပ်သည်။
