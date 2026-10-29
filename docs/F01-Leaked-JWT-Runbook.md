# 🔐 F-01 RUNBOOK — Leaked Admin JWT (Git History) ကို ရှင်းလင်းရန်

**Date:** 2026-09-28 · **Severity:** High · **Owner:** Admin
**Phase 1 (Untrack) = ✅ ပြီး · Phase 2 (Rotate) = ✅ 2026-10-29 ပြီး · Phase 3 (History purge) = ✅ 2026-10-28 ပြီး**

> **2026-10-29 — Phase 2 ပြီးစီး (အသုံးပြုသူ ခိုင်းသည့်အတိုင်း)** — `server/.env` ၏ `JWT_SECRET` ကို 48-byte hex အသစ်ဖြင့်
> အစားထိုးပြီး `systemctl restart re-app` · `user_sessions` အားလုံး ဖျက် (ကိရိယာအားလုံး login ပြန်ရမည်)။
> စစ်ဆေးချက် — ① rotate မတိုင်ီ login 200 ✔ ② အဟောင်း cookie → `user=null` ✔ ③ အဟောင်း secret ဖြင့် လက်မှတ်ထိုး token (cookie+bearer) → `user=null` ✔
> ④ rotate ပြီးနောက် login 200 + `/api/auth/me` → user ✔ ⑤ `user_sessions` = 0 (requireAuth က session row မရှိလျှင် `SESSION_REVOKED` 401) ✔
> ⑥ `.env` mode 600 · re-app:re-app · `JWT_SECRET` ၁ လိုင်းသာ · old-secret backup ဖိုင်များ ဖျက်ပြီ ✔ · site `/` 200 · `/api/health` 200
> · ကျန် — admin password မပြောင်းရသေး (**`admin123` default ဖြစ်နေလျှင် အရေးကြီး**) · GitHub Support GC request (§4.4)။

> **2026-10-28 — Phase 3 ပြီးစီး (အသုံးပြုသူ ခိုင်းသည့်အတိုင်း)** — `git filter-repo` ဖြင့် `lighthouse/` report ဖိုင်များကို
> history တစ်ခုလုံးမှ ဖျက်ပြီး master ကို force-push (`9aef723 → b0887ed`) · ကျန် Dependabot branch ၅ ခု ဖျက် · local report ဖိုင်များ ဖျက်။
> စစ်ဆေးချက် — JWT header prefix ဖြင့် history ရှာလျှင် output မရှိ · `lighthouse/` history တွင် README.md သာ · `secret-leak-guard` 3/3 ✔
> · backup bundle `../umtk-history-backup-20261028.bundle`။ **ကျန် — Phase 2 (JWT_SECRET rotate + admin password) နှင့် GitHub Support GC request (§4.4)။**
> ⚠️ အခြား clone / deploy server ရှိလျှင် `git fetch && git reset --hard origin/master` ပြန်လုပ်ရမည် (hash အားလုံး ပြောင်းပြီ)။

---

## 1) တွေ့ရှိချက် (Evidence)

| အချက် | အသေးစိတ် |
|---|---|
| ယိုစိမှု | `lighthouse/report-admin-desktop.report.json:5496` နှင့် `report-admin-mobile.report.json:5471` — `"Authorization": "Bearer eyJ…"` (admin **session JWT**) |
| Token အသေးစိတ် | user `admin` · role `admin` · **iat 2026-08-17T09:12:42Z** · **exp 2026-08-24T09:12:42Z** (၇ ရက် သက်တမ်း — နှစ်ခုလုံး **တစ်.session တည်း**၊ နှစ်ခုလုံး **သက်တမ်းကုန်ပြီး** (`expired: true` ယနေ့တွင်) |
| မည်သည့် commit မှာ ရောက်လာ | `2c9c3ec` "Initial commit" (2026-08-27) — **repo တစ်ခုလုံး၏ ပထမဆုံး commit မှာပါ ပါပြီးသား** |
| Push ဖြစ်ပြီးလား | **ဟုတ်** — `origin/master` (`https://github.com/heinzawkoservice/umtknewapp.git`) နှင့် တူညီနေ (`1228811 [origin/master]`) |
| ဘယ်လို ယိုစိ | Lighthouse CI/admin audit run က admin session နှင့် page ခေါ်ရာမှ **network request header မှတ်တမ်း** ထဲ ရောက်နေသော header — report JSON ထဲ သိမ်းမိသည် (ယနေ့ `lh-ci.mjs` သည် `Cookie` header သာ ပေးပို့သည် — Bearer header သည် အဟောင်း version/run မှ) |
| အခြား eyJ ပါသည့် ဖိုင် | အခြား `lighthouse/pages/*.report.json` များတွင် eyJ string များ ရှိသော်လည်း `Bearer eyJ` (Authorization header) **မရှိ** — token ၂ ခုတည်း ဖြစ်သည် |
| Risk ယနေ့ | Token သက်တမ်းကုန်ပြီး → replay မရနိုင်။ **သို့သော်** (၁) `JWT_SECRET` မပြောင်းရသေးပါက နည်းတူ ရေးသားထားသော အခြား token ၏ signing key သည် အတူတူဖြစ်နေဆဲ၊ (၂) history ထဲ ရှိနေဆဲဖြစ်သဖြင့် repo ကို ရယူသူတိုင်း မြင်နိုင်။ **Rotation က အဲ့ဒီ root risk ကို ဖြတ်သည်။** |

> ⚠️ **အရေးကြီး** — production သည် **deploy အဟောင်း** ဖြစ်နေသေးသည် (F-09)။ Rotation ပြုလုပ်ပြီး production server ကို **restart မလုပ်မချင်း** အဟောင်း secret ဖြင့် ဆက်တည်နေမည် — ထို့ကြောင့် **rotate → restart production** ကို တစ်ဆက်တည်း စီစဉ်ပါ။

---

## 2) Phase 1 — Untrack (✅ ပြီးပြီ)

လောလော လုပ်ပြီးသား (commit မလုပ်ရသေး) —

- `git rm --cached` — `lighthouse/*.report.json`, `lighthouse/pages/`, `lighthouse/report-mobile.*`, `lighthouse/report-admin-dom.json` စသည် (အားလုံး)။ **README.md သာ track ဆက်ရမည်။**
- `.gitignore` တွင် `lighthouse/*.report.json`, `lighthouse/*.json`, `lighthouse/*.html` ထည့်ပြီး။
- Guard test အသစ် — `server/test/secret-leak-guard.test.js` (၃ ချက် — lighthouse/ track README သာ · tracked ဖိုင်ထဲ `Bearer eyJ` မပါ · ဖိုင်ပေါ် report များထဲ Authorization/Cookie header မပါ) — **3/3 pass ✓**

Commit လုပ်ပါ —

```bash
git add .gitignore server/test/secret-leak-guard.test.js
git add -u lighthouse/   # deletions (index မှ ဖယ်ရုံး)
git commit -m "Remove committed Lighthouse reports that leaked an admin JWT (F-01) + add secret-leak guard"
git push origin master
```

> ဤ commit သည် **HEAD မှ ဖယ်ရုံးရုံသာ** — history အတွင်း (2c9c3ec … HEAD-1) ဆက်ရှိနေမည်။ Phase 3 က အဲ့ကို ရှင်းမည်။

---

## 3) Phase 2 — JWT_SECRET Rotation (✅ 2026-10-29 ပြီး — အောက်တွင် မှတ်တမ်း)

**ဘာကြောင့် လို** — token ၂ ခု သက်တမ်းကုန်ပြီးဖြစ်သော်လည်း signing secret ကို မပြောင်းလျှင် (၁) ယိုစိသည့် payload ၏ အရေးကြီးသည့် အချက်အလက် (user id/role structure) ဆက်မှန်နေမည်၊ (၂) အခြားနေရာမှ secret ထပ်ယိုပါက အဟောင်း စာရင်းများ ပြန်အလုပ်လုပ်မည်၊ (၃) repo ဖတ်ရသူက ထို secret ဖြင့် **ကိုယ်ပိုင် token အသစ် ဖန်တီး၍ မရနိုင်** ကြောင်း အာမခံချက် မရှိ။

### 3.1 မလုပ်မီ သိထားရမည့် သက်ရောက်မှု (Impact)

`getSecret()` (`server/src/middleware/auth.js:24`) ကို အသုံးပြုသည့် အရာအားလုံး —

| ထိခိုက်မှု | အကြောင်း | ပြန်ရန် |
|---|---|---|
| **logged-in session cookies အားလုံး ပျက်** (admin/staff/agent/customer) | JWT verify မအောင်း → 401 | user များ **login ပြန်** ရုံသာ |
| "မှတ်ထားသော ကိရိယာ" (device token) | ထိမည် မဟုတ် — DB hash ဖြင့် စစ်သည် | မလို |
| Password reset links / OTP | ယိုပြီး link များ ပျက်သည် | ပြန်တောင်းရုံ |
| Backup ZIP password | ထိမည် မဟုတ် (`zipPassword.js` သီးခြား) | — |
| Settings secrets encryption | ထိမည် မဟုတ် (`SETTINGS_ENCRYPTION_KEY` သီးခြား — **မမှားရန်**) | — |

**လုပ်ငန်းခွင့် ဆုံးရှုံးမှု** — လူအားလုံး login ပြန်ရမည် (~၁ မိနစ် လုပ်ငန်း) · deploy နှင့် restart တစ်ခါတည်း ပြုလုပ်ရန် အကောင်းဆုံး။

### 3.2 လုပ်ဆောင်ရန် အဆင့်များ (production server ပေါ်တွင်)

```bash
# 1) Secret အသစ် ဖန်တီး (48 bytes hex — .env.example ရှိ ညွှန်ကြားချက်နှင့် တူညီ)
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
# တစ်ကြိမ်သာ ပြသည် — clipboard/1Password စသည့် လျှို့ဝှက်သိုလှောင်မှုထဲ ချက်ချင်း သိမ်းပါ

# 2) production server ၏ server/.env တွင် အစားထိုး
#    (DB/admin panel မှ မဟုတ် — .env ဖိုင် တည်းဖြတ်ပါ)
#    JWT_SECRET=<new-secret>

# 3) Restart (deploy အသစ် ရောက်နေပါက တစ်ပြိုင်နက် deploy)
#    Windows service / pm2 / systemd အလိုက် restart လုပ်ပါ

# 4) အတည်ပြု
#    - /api/health → ok
#    - admin login ပြန်ဝင် → session အသစ် ရမည်
#    - အဟောင်း cookie ဖြင့် request → 401 ရမည် (curl ဖြင့် စစ်နိုင်)
```

### 3.3 အခြား credential များလည်း လှည့်ပါ (defense-in-depth)

`server/.env` (သို့) admin settings မှ — password များ/key များ repo ထဲ မရှိသော်လည်း Lighthouse CI run သည် admin အကောင့် (`LH_CI_LOGIN admin:admin123` — **default password**!) ဖြင့် login လုပ်ခဲ့သည် —

- ☐ **admin password ပြောင်း** (default `admin123` ဆက်မသုံးပါနှင့် — CI workflow တွင်ပါ default ဖြစ်နေသည်)
- ☐ CI/production login အတွက် **သီးခြား** user တစ်ခု ဖန်တီး (ဥပမာ `ci-lh`) — admin အစား `reports.view`/`properties.view` သာ ပေး
- ☐ `SETTINGS_ENCRYPTION_KEY` မထားရသေးလျှင် **ထည့်ပါ** (`.env.example` ရှိ command ဖြင့်) — settings ဇယား secrets AES-256-GCM စာဝှက်ရန်

---

## 4) Phase 3 — Git History မှ ဖယ်ရှား (⬜ ဆုံးဖြတ်ရမည်)

### 4.1 Risk တွက်ချက်ချက် (မလုပ်မီ ဖတ်ပါ)

| အချက် | အသေးစိတ် | အဆင့် |
|---|---|---|
| Repo တစ်ခုလုံး hash ပြောင်း | Filter မှ တစ်ဆင့် commit များ အားလုံး (သို့) တစ်စိတ် ပြန်ရေးသားရသည် — `2c9c3ec` မှ ယနေ့အထိ | 🔴 High |
| Force-push လို | `origin/master` ကို `--force` ဖြင့် ပြန်တင်ရမည် — protected branch ဆိုလျှင် အရင် ဖွင့်ရမည် | 🔴 High |
| **Open PRs / local clones များ ပျက်** | Clone ထားသူ တိုင်း `fetch + reset --hard origin/master` ပြန်လုပ်ရ (local uncommitted work **ပျက်နိုင်** — လက်ရှိ `35 uncommitted files` ရှိနေသေးသဖြင့် **အရင် commit/deploy ပြီးမှ** လုပ်ပါ) | 🔴 High |
| Deployment pinning | တချို့ deploy (bundle file) သည် commit hash မှတ်ထားနိုင် — hash ပြောင်းလျှင် bundle အဟောင်း မကိုက်တော့ | 🟡 Medium |
| GitHub cache | Force-push ပြီးလျှင်ပါ GitHub ၏ dangling objects / cached views (`github.com/<user>/<repo>/commit/<old-hash>`) တွင် တစ်ပတ်အတွင်း ကျန်နိုင် — **GitHub Support ကို GC request ပြုလုပ်ရမည်** | 🟡 Medium |
| Forks/backup clones | တစ်စုံတစ်ယောက် fork/clone ထားပြီးသား ဆိုလျှင် ထိုသူ့ဘက်မှ history က မပျောက် — **ယိုစိမှုကို လုံးဝ မဖျက်နိုင်** (rotation က အမှန်တကယ် ဖြေရှင်းချက်) | 🔴 Assumed |
| လက်ရှိ token | သက်တမ်းကုန်ပြီး — history ကို မဖျက်ဘဲနေလျှင်ပါ risk နိမ့် | 🟢 Mitigated by Phase 2 |

**ကောက်ချက် (recommendation)** — Phase 2 (rotate) ပြီးပါက history purge ၏ လုံခြုံရေး အမြတ် **နည်းသည်** (token ပျက်ပြီး) — purge သည် **လုပ်ငန်း risk များသည်** (force-push + clone breakage + GitHub cache)။ ထို့ကြောင့် —

- **Option A (Recommended)** — Phase 1 + 2 သာ လုပ် · history purge **မလုပ်** · risk-accept note တစ်ကြောင်း မှတ်တမ်းတင် (token expired + secret rotated)
- **Option B** — Private repo + clone အနည်းငယ်သာရှိပါက Option A ပြီးမှ စိတ်ချရသည့် အချိန် (deploy ပြီး၊ uncommitted work commit ပြီး) တွင် Option B.1/B.2 အတိုင်း purge လုပ်

### 4.2 Option B.1 — `git filter-repo` (recommended tool)

```bash
# 0) အရင်ဆုံး — uncommitted ဖိုင် ၃၅ ခု commit + deploy + backup အားလုံး ပြီးမှ
git clone --mirror https://github.com/heinzawkoservice/umtknewapp.git umtk-mirror.git
cd umtk-mirror.git

# 1) lighthouse report များကို history တစ်ခုလုံးမှ ဖျက်
pip install git-filter-repo   # (သို့) python3 -m pip
git filter-repo --path lighthouse --invert-paths

# 2) remote ပြန်ချိတ် (filter-repo က origin ဖျက်သည်)
git remote add origin https://github.com/heinzawkoservice/umtknewapp.git
git push --force --mirror origin

# 3) GitHub Support ကို request — "run a GC on my repository to purge cached data"
#    https://support.github.com/request  (cached commit views ပျောက်ရန်)

# 4) main working copy ကို ပြန် sync (uncommitted မထားပါနှင့်!)
cd ../umtknewapp-master
git fetch origin
git reset --hard origin/master
```

### 4.3 Option B.2 — BFG Repo-Cleaner (alternative)

```bash
java -jar bfg.jar --delete-files 'report-admin-*.report.json' umtk-mirror.git
cd umtk-mirror.git && git reflog expire --expire=now --all && git gc --prune=now --aggressive
git push --force
```

### 4.4 Purge ပြီးလျှင် စစ်ရမည့် အချက်များ

- ☐ `git log --all --oneline -S"Bearer eyJ" -- lighthouse` → **output မရှိ**
- ☐ CI (`ci.yml`, `lighthouse.yml`) ပြန်အလုပ်လုပ်မှု အောင်
- ☐ Deploy runbook ရှိ bundle hash များ ပြန်တင်
- ☐ Team members ၏ clones ပြန် sync ပြီးကြောင်း အတည်ပြု

---

## 5) ပြန်လည် ဖြစ်မလာစေရန် (Prevention — ✅ ဒီ turn တွင် ထည့်ပြီး)

- ☑ `server/test/secret-leak-guard.test.js` — tracked file ထဲ JWT (`Bearer eyJ`) / lighthouse report ထဲ Authorization/Cookie header တွေ့လျှင် test fail
- ☑ `.gitignore` — `lighthouse/*.report.json|*.json|*.html` (README သာ track)
- ☐ `lh-ci.mjs` က report ရေးချိန် report အတွင်း request headers များကို sanitize (Lighthouse `network-requests` details က header values ပါနိုင်) — **ဆက်လုပ်ရန်** (ဤ runbook Phase 4)
- ☐ CI တွင် admin အစား read-only CI user (`LH_CI_LOGIN` env ဖြင့် ပြောင်းနိုင်ပြီးသား)

---

## 6) အနှစ်ချုပ် လုပ်ဆောင်စဉ် (Checklist)

```
☐ 1. git add + commit + push  (Phase 1 — untrack + guard test)
☐ 2. JWT_SECRET အသစ် ဖန်တီး → server/.env ထဲ ထည့် (Phase 2)
☐ 3. Production server restart (deploy အသစ်နှင့် တစ်ပြိုင်နက် — F-09)
☐ 4. Admin password ပြောင်း (default admin123 မဆက်သုံး)
☐ 5. login ပြန်ဝင်၍ အလုပ်လုပ်ကြောင်း အတည်ပြု / အဟောင်း cookie → 401
☐ 6. (Option B ရွေးလျှင်) clone mirror → git filter-repo → force-push → GitHub GC request
☐ 7. docs ထဲ risk-accept note (Option A ရွေးလျှင်) — ဤဖိုင်ကိုပဲ မှတ်တမ်းအဖြစ် ထား
```

---

*ဖန်တီးသည် — F-01 audit finding (docs/Audit-Report-2026-09-28.md §C) အရ · 2026-09-28*
