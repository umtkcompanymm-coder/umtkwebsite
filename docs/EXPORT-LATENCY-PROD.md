# 📤 Production — authenticated export latency (route level): အစီအစဉ်

ပန်းတိုင် — `xlsx` / `PDF` / `download-photo` route များကို **production ပေါ်** ခေါ်၍ route-level
latency (TTFB · total · size · status) ကို တိုင်းတာ။ ကုဒ်/UI မ ပြောင်း — **တိုင်းတာရေး ကိရိယာ** သာ။

---

## 1) တိုင်းမည့် endpoint များ · လိုအပ်သော ခွင့်ပြုချက်

| Endpoint | Path | Auth / Permission | Route rate limit |
|---|---|---|---|
| reports xlsx | `GET /api/reports/export?tab=transactions\|properties\|timeline` | `requireAuth` + `reports.view` | မ ရှိ |
| reports PDF | `GET /api/reports/export/pdf?tab=…` | `reports.view` | **5 / မိနစ်** |
| reports data (json) | `GET /api/reports/export-data?tab=…` | `reports.view` | **10 / မိနစ်** |
| properties xlsx | `GET /api/properties/export` | `properties.export` | မ ရှိ |
| clients xlsx | `GET /api/clients/export` | `clients.export` | မ ရှိ |
| photo download | `GET /api/public/download-photo/:filename` | **public** (auth မ လို) | **30 / မိနစ်** |

- `/api/reports/*` router တစ်ခုလုံးတွင် `router.use(requireAuth, requirePerm('reports.view'))`။
- Superadmin (`role=superadmin`) သည် ဤ permission အားလုံး ရသည် → **admin အကောင့် တစ်ခုတည်း လုံလောက်သည်**။
- CSRF — `csrfProtect` က **GET/HEAD/OPTIONS ကို မ စစ်**ပါ။ `Authorization: Bearer` ဖြင့် လာလျှင်လည်း ကျော်သည်။
  ⇒ တိုင်းတာရေး script အတွက် `X-CSRF-Token` မ လို။

## 2) Auth ပုံစံ (ကုဒ်မှ အတိအကျ)

1. Login → `POST /api/auth/login` → password (+ OTP အကြည့်အလိုက်) → response cookie `re_session`
   တွင် **JWT** (payload `{id, username, role, full_name, jti}` · `expiresIn: 7d`) + DB `user_sessions`
   တွင် `token_jti = jti` row တစ်ခု။
2. `requireAuth` က JWT ကို စစ်ပြီး **`user_sessions` row ရှိမရှိ** ကိုပါ စစ်သည် (revoke = row ဖျက်)။
   ⇒ လက်ဖြင့် လက်မှတ်ထိုးထားသော JWT တစ်ခုတည်း မ လုံလုံ — **session row ပါ လိုသည်**။
3. `Authorization: Bearer <token>` ကို တရားဝင် ထောက်ပံ့သည် (`getTokenFromReq`) — cookie မ လို၊ CSRF မ လို။

## 3) Credential ရွေးချယ်စရာ ၃ မျိုး

### A. Browser session (အကြံပြု · အန္တရာယ် အနည်းဆုံး)
- သင် (သို့) admin က preview browser တွင် `https://umtkrealestate.com/login` ဖြင့် **ကိုယ်တိုင် login** ဝင်သည်
  (password ကို chat ထဲ မ ရိုက်ရ၊ ကျွန်ုပ် မ မြင်ရ)။
- ပြီးလျှင် ကျွန်ုပ်က same-origin `fetch` ဖြင့် route တစ်ခုချင်း ခေါ်၍ `performance.now()` ဖြင့် တိုင်းသည်
  (browser cookie ကို အလိုအလျောက် ပါသည် · credential အသစ် မ ဖန်တီး).
- ကန့်သတ်ချက် — တိုင်းတာမှုက client↔server latency ပါ ပါသည်။

### B. ခေတ္တ session token (server ပေါ်တွင် ထုတ် · chat တွင် မ ပြ)
```bash
cd /opt/realestate/server
node scripts/session-token.mjs --username <admin-user> --ttl 15 --yes --allow-prod   # → /root/.export-token (0600)
node scripts/export-latency.mjs --base https://umtkrealestate.com \
  --token-file /root/.export-token --repeat 3 --photo auto \
  --out /opt/realestate/docs/EXPORT-LATENCY.md
node scripts/session-token.mjs --revoke-file /root/.export-token        # ပြီးလျှင် ချက်ချင်း ရုပ်
```
- token တန်ဖိုးကို **screen/log တွင် မ ပြ** — ဖိုင် (0600) ထဲသာ။
- `user_sessions.user_agent = 'export-latency (session-token.mjs)'` ⇒ audit တွင် ဘယ်သူ/ဘာအတွက် ဆိုတာ မြင်ရသည်။
- ⚠️ token သည် ထို admin ၏ အပြည့်အဝ ခွင့်ပြုချက် — **≤ 60 မိနစ်** သာ၊ ပြီးလျှင် revoke။
- 🔐 **OTP/2FA ကျော်ခြင်း (bypass) — ရှင်းလင်းချက်** — ဤ script သည် password **နှင့် OTP/2FA ကို မ ဖြတ်ဘဲ**
  `user_sessions` row တိုက်ရိုက် ရေးပြီး JWT လက်မှတ်ထိုးသဖြင့် session တစ်ခု ဖန်တီးသည် (ထို့ကြောင့်
  login flow ၏ OTP ကို ကျော်သည်)။ ကာကွယ်မှု —
  - **production ဟု မှတ်မိလျှင် `--allow-prod` မ ပါဘဲ ငြင်းသည် (exit 2)**။ မှတ်မိသည့် လက္ခဏာ —
    `NODE_ENV` / `APP_ENV` / `ENVIRONMENT` = `production` သို့မဟုတ် cwd က `/opt/realestate` · `/var/www`။
  - **audit** — ထုတ်တိုင်း `activity_logs` သို့ `session_token_mint` (prod · allow_prod · ttl · jti အစ · host)
    နှင့် ငြင်းတိုင်း `session_token_denied` (ဘယ်စက်/ဘယ် user)။ revoke ကို `session_token_revoke` ဖြင့် မှတ်သည်။
  - `user_sessions.user_agent` = `export-latency (session-token.mjs · --allow-prod)` — browser session နှင့် ခွဲမြင်ရ။
  - revoke ကို gate မ လို (လုံခြုံရေး ပိုကောင်းသည့် လမ်းဖြစ်သဖြင့် ဘယ်နေရာမှ ခေါ်နိုင်)။
- ဤလုပ်ဆောင်ချက်ကို **သင်၏ ခွင့်ပြုချက် တောင်းပြီးမှ** run မည် (credential တစ်ခု တကယ် ဖန်တီးသဖြင့်)။

### C. တိုင်းတာရေး သီးသန့် အကောင့်
- Admin UI → Users တွင် `admin` role ဖြင့် အကောင့်အသစ် (reports.view + properties.export + clients.export ပါသည်)။
- အားသာချက် — သီးသန့် · ရုပ်သိမ်းရ လွယ်။ အားနည်းချက် — OTP channel ဖွင့်ထားလျှင် ကုဒ် လိုသည် · UI အလုပ် ပိုများ။

## 4) တိုင်းတာမှု စည်းမျဉ်း (ရလဒ် ယှဉ်နိုင်ရန်)

- `--repeat` ကို rate limit အောက် ထား — PDF **≤ 5/မိနစ်** · export-data **≤ 10/မိနစ်** · photo **≤ 30/မိနစ်**။
- PDF/photo တွင် **Chrome (worker) ပထမ run က cold** — warm-up run တစ်ခု ထည့်ပြီးမှ မှတ်တမ်းတင်ရန်
  (script က run အားလုံးကို ပြသသဖြင့် cold/warm ကို ခွဲမြင်နိုင်သည်)။
- ၃ ကြိမ် (မိနစ်ခြား) ပြန်တိုင်း → p50/p95 ကို ဇယားထဲ ထည့်။
- ရလဒ်ကို `docs/EXPORT-LATENCY-PROD.md` အောက်တွင် ရက်စွဲဖြင့် မှတ် (script `--out` က md+json ထုတ်သည်)။

## 5) ကိရိယာ

| ဖိုင် | တာဝန် |
|---|---|
| `server/scripts/export-latency.mjs` | endpoint matrix ကို တိုင်း — `--base` `--repeat` `--token-file` `--cookie-file` `--photo auto` `--only` `--out` |
| `server/scripts/session-token.mjs` | ခေတ္တ session token (Bearer) ထုတ်/ရုပ် — token ကို ဖိုင် 0600 ထဲသာ |

## 6) လုပ်ပြီးသား (credential မ လိုသော အပိုင်း)

- **auth boundary** — unauth `GET /api/reports/export` → **401** ✔ (script ဖြင့် production ပေါ် စစ်ပြီး)
- **public route** — `download-photo` (real photo, auto-picked) → **200** · p50 **735 ms** · p95 777 ms · 203 KB
  (Chrome watermark render ပါသဖြင့် xlsx ထက် နှေးသည် — မျှော်မှန်းထားသည့် အတိုင်း)
- **harness အလုပ်လုပ်ကြောင်း** — local server + local admin token ဖြင့် route ၆ ခုလုံး **200**:
  reports xlsx 26 ms · properties xlsx 37 ms · clients xlsx 18 ms · export-data 8 ms · reports PDF **814 ms** (306 KB) ·
  photo 175 ms — token ကို ရုပ်၍ ဖိုင် ဖျက်ပြီး ✔

## 7) လိုအပ်နေသေး

- **A** (browser login) သို့ **B** (ခေတ္တ token · ခွင့်ပြုချက် လို) ကို ရွေးပေးပါ — ရွေးပြီးလျှင်
  production route-level ဇယား အပြည့်အစုံ (xlsx/PDF/photo · p50/p95 · size) ကို တိုင်း၍ ဤ ဖိုင်ထဲ ဖြည့်ပါမည်။
