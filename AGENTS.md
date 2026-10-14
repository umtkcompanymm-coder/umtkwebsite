# 🤖 AGENTS.md — AI / Agent များ မဖြစ်မနေ လိုက်နာရန် စည်းမျဉ်း

> **ဤဖိုင်ကို ကုဒ် မ​ပြင်မီ အရင် ဖတ်ပါ။** လူ (developer) က ထပ်ပြောစရာ မလိုအောင် စည်းမျဉ်းများကို
> ဤနေရာတွင် တစ်နေရာတည်း ရေးထားသည်။ အလုပ်တစ်ခု ပြီးတိုင်း §1 ကို ပြန်ဖတ်ပြီး လိုက်နာမှု စစ်ပါ။
>
> အကျဉ်းချုပ် — **① ပြင်တိုင်း မှတ်တမ်းထည့် ② duplicate မရှင်းမီ registry ဖတ် ③ စစ်ဆေးပြီးမှ ပြီး။**

---

## 1. မဖြစ်မနေ လိုက်နာရန် ၃ ချက်

### ① ကုဒ်/ဒေတာ ပြင်တိုင်း → `docs/CODE-CHANGELOG.md` တွင် entry ထည့်ပါ

ကုဒ် · ဖိုင် အသစ် · DB migration · settings key · API field/route · package script တစ်ခုခု
ပြောင်းလျှင် **မှတ်တမ်း entry တစ်ကြောင်း** ထည့်ရမည် (§2 = session လက်ရှိ · §3 = commit အလိုက်)။
ကော်လံ ၅ ခု မကျန်ရ —

| ရက်စွဲ/commit | ဖိုင် | ဘာပြင်တယ် | ဒေတာ/API ထိမှု | မိတ္တူ sync + စစ်ဆေးချက် |
|---|---|---|---|---|

- **ဒေတာ/API ထိမှု** — “မထိ” ဆိုလျှင်ပင် ရေးပါ။ DB ထိလျှင် (migration · column · seed · settings key)
  `docs/CODE-CHANGELOG.md` §4 (migration ဇယား) နှင့် `server/src/migrations/` နှစ်ခုလုံး အသစ်ရမည်။
- **မိတ္တူ sync** — §1 မြေပုံထဲက သက်ဆိုင်သည့် group id ကို ရေးပါ (မရှိလျှင် `—`)။
- **မစစ်နိုင်ခဲ့သည့် အချက်/ကျန်သည့် အချက်** — entry အောက်တွင် ရိုးရိုး ရေးပါ (ဖုံးကွယ် မထားရ)။
- CI (`change-record-guard`) က **`client/src`·`server/src`·`shared/` ပြင်ပြီး မှတ်တမ်း မပြင်လျှင် ကျသည်**။
  တကယ် မှတ်တမ်း မလိုသည့် အလုပ်ဖြစ်လျှင် commit message ထဲ `[skip-changelog]` ထည့်ပါ (ရှားရှားသာ)။

### ② duplicate (မိတ္တူ) ရှင်းခင်/ပြင်ခင် → registry ဖတ်ပါ

- စာရင်း + အကြောင်းရင်း: `client/src/lib/dupRegistry.js` · အစီရင်ခံစာ: `cd client && npm run dup:audit`
- **`mirror`** — body တူရမည်။ **တစ်ဖက်တည်း ပြင်လျှင်** `client/src/lib/dupRegistry.test.js` FAIL
  (ဘယ်ဖိုင် ဘယ်တုံး ကွဲသည်အထိ ပြသည်)။ ပြင်လိုလျှင် နှစ်နေရာလုံး ပြင်ပါ (သို့) shared module သို့ ရွှေ့ပါ။
- **`divergence`** — ရည်ရွယ်ချက်ရှိရှိ ကွဲထားသည်။ **de-dup မလုပ်မီ `dedup` မှတ်ချက် ဖတ်ပါ** (UI/PDF/CSV/
  ဒေတာ ပြောင်းသွားနိုင်သည်)။
- **`external`** — အခြား guard test (ဥပမာ SSR shell parity · service worker)။ ထို test ကို မပျက်စေရ။
- **de-dup လုပ်ပြီးလျှင် error မတက်ရ** — registry entry နှင့် `docs/CODE-CHANGELOG.md` §1 row ကို ဖျက်ပါ။
  guard က `resolved` ဟု သာ အစီရင်ခံသည် (FAIL မ​ဖြစ်)။
- ပြင်ချိန်: မိတ္တူ group အသစ် တွေ့လျှင် registry ထဲ entry ထည့်ပါ (kind · `why` · `dedup` · `units`)။

### ③ စစ်ဆေးချက် အောင်မှ “ပြီးသည်” (build/exit code တစ်ခုတည်း မလုံလောက်)

| ပြင်သည့် နေရာ | စစ်ရမည့် command |
|---|---|
| client | `cd client && npm test` (+ သက်ဆိုင်ရာ ဖိုင်: `npx vitest run <path>`) |
| server logic | `cd server && npm test` · အမြန်: `npm run test:guards` |
| UI ပြင်လျှင် | `cd client && npm run build` + live/browser စမ်း (shell ဖြစ်လျှင် `homeShellParity`) |
| db/schema | `cd server && npm run migrate:status` · `test/schema-sync.test.js` |
| မိတ္တူ | `cd client && npm run dup:audit` |
| အလွှာ (import) | `node scripts/check-import-boundaries.mjs` (`--list` ဖြင့် စည်းမျဉ်း စာရင်း · script ထိပ် တွင် အကြောင်းရင်း ရေးပြီး ချွင်းချက် ထည့်ရမည်) |
| မှတ်တမ်း | `node scripts/check-code-changelog.mjs --worktree` |
| i18n | `cd client && npm run i18n:audit` · strict pages တွင် EN+ZH နှစ်ခုလုံး ဖြည့်ပါ (`npm run i18n:baseline` ဖြင့် ratchet ချုံ့) |

Test ကို အားနည်းအောင် ပြင်ခြင်း · skip လုပ်ခြင်း · error ကို ဖုံးခြင်း ဖြင့် pass မလုပ်ရ။
မစစ်နိုင်သည့် အချက် (env/credential/DB မရှိ) ကို **“မစစ်နိုင်ခဲ့”** ဟု တိုက်ရိုက် ရေးပါ။

### ④ အလွှာ (layer) ဖြတ် import — “တစ်ခု ပြင်လျှင် တစ်ခု မထိအောင်”

ကုဒ် တစ်ခု ပြင်တိုင်း အခြား ကုဒ် မထိအောင် **လုံးဝ** ရပ်တန့်လို့ မရပါ (contract များဖြင့် ချိတ်ထားသည်)။
ရပ်တန့်နိုင်သည်က **မမြင်ဘဲ** ကျိုးကျခြင်း ဖြစ်သည် — ဥပမာ `client/src/lib/plots.js` (pure · test လွယ်) က
UI component တစ်ခုကို import လိုက်လျှင် မြေပုံ logic တစ်ခုလုံး node/jsdom မလိုဘဲ စမ်းလို့ မရတော့ဘဲ အမှား
တစ်နေရာမှ အားလုံးသို့ ပျံ့သည်။ ထို အမျိုးအစားကို `scripts/check-import-boundaries.mjs` က စက်ဖြင့် ဖမ်းသည်။

- **စည်းမျဉ်း ၆ ခု** — `client/src/lib` → components/pages/context/api မရ · component → page မရ ·
  client → server မရ · server → client မရ · `server/src/lib` → routes/middleware/index မရ ·
  `shared/` → ဘက်တစ်ဘက် code မရ။
- **ဖိုင် တစ်ခု တွင် စည်းမျဉ်း အားလုံး စစ်သည်** — ပထမ တစ်ခုဖြင့် ရပ်လျှင် ကျန် စည်းမျဉ်း ဖုံးသွားသည်
  (ဤ bug ကို ဖမ်းမိသည့် အတွက် `server/src/lib` ရှိ ချိုးဖောက်မှု ၃ ခု ထွက်လာပြီး ချွင်းချက်ဖြင့် ရှင်းထားသည်)။
- **ချွင်းချက် သည် ဖိုင် တစ်ခုလုံး မဟုတဘဲ specifier တစ်ခုချင်း** — `LIB_UI_EXCEPTIONS` /
  `SERVER_LIB_IMPORTS` (script ထိပ်) တွင် **အကြောင်းရင်း ရေးပြီး** ထည့်ရမည်။ မဟုတ်လျှင် guard ကျသည် —
  ဆိုလိုသည်မှာ ချိတ်ဆက်မှု အသစ် တစ်ခု ရည်ရွယ်ချက်ရှိရှိ ဖြစ်ရမည်။
- **စည်းမျဉ်း အသစ် မထည့်မီ** — လက်ရှိ ကုဒ် ကျော်လွန်မလား အရင် စစ်ပါ (`--json`)။ မဟုတ်လျှင် guard ကိုယ်တိုင်
  အလွတ် pass ဖြစ်သည့် အခြေအနေ ဖြစ်လာသည် — ထို အလွတ် pass ကို `--self-test` က ဖမ်းသည်။
- **အသုံးပုံ** — `node scripts/check-import-boundaries.mjs` (စစ်) · `--list` (စည်းမျဉ်း စာရင်း) ·
  `--json` · `--self-test` (guard ကိုယ်တိုင် တကယ် ဖမ်းကြောင်း သက်သေ)။
  guard test — `client/src/lib/importBoundaries.test.js` (client suite ၏ `npm test` ထဲ အလိုအလျောက် ပါ ·CI job `import-boundary-guard`)
- **ပြင်ရန်** — မှီချင်သည့် အရာကို လွှာ မှန်ရာသို့ ရွှေ့ပါ (pure helper → `lib/` · တန်ဖိုး ကို middleware မှ lib သို့)၊
  မဖြစ်မနေ လိုလျှင် ချွင်းချက် စာရင်း (အကြောင်းရင်း အပါ) ထည့်ပါ။

---

## 2. Project စည်းမျဉ်းများ (လိုက်နာပါ — project ရှိရင်းစွဲ ပုံစံ)

- **Comment/စာတမ်း** — မြန်မာလိုတွင်ရှိသည် (ဘာကြောင့် ဤလုပ်ပုံ · ဘယ် bug ကြောင့် ဖြစ်လာသည်)။
  ရှိရင်းစွဲ ပုံစံအတိုင်း ရေးပါ · ASCII/emoji ခေါင်းစဉ်များကို လိုက်နာပါ။
- **SSR shell parity** — `client/src/pages/public/Home.jsx` / `SiteLayout.jsx` ပြင်လျှင်
  `server/src/home-shell-parts.js` ကို **byte-exact** လိုက်ပြင်ပါ (မဟုတ်လျှင် hydration mismatch →
  `client/src/lib/homeShellParity.test.js` FAIL)။
- **i18n** — `t('မြန်မာ…')` ဖွင့်တိုင်း `lang-en.js` + `lang-zh.js` ထဲ entry ထည့်ပါ; `pages/public/**` ·
  `Login` · `ResetPassword` တွင် ဘာသာပြန် မလွတ်ရ (baseline မရ)။ ဒေတာ ဘာသာပြန်က Admin → ဘာသာပြန်။
- **DB** — `server/src/schema.sql` (canonical) ↔ `server/src/migrations/<NNN_name>/{up,down}.sql` ↔
  `test/schema-sync.test.js` သုံးခု ညီရမည်။ Migration အသစ် = `docs/CODE-CHANGELOG.md` §4 အသစ်။
- **Shared code** — server/client နှစ်ဘက်လုံး သုံးလျှင် `shared/` ထဲ (ဥပမာ `shared/schemas.js`)။
- **Secret** — API key/token/password ကို repo ဖိုင် · log · chat ထဲ မ​ရေးရ (env/Admin Settings ဖြင့်သာ)။
- **ဖိုင် အရွယ်အစား** — ကြီးလွန်းသည့် ဖိုင်များ (AdminPanel · routes/properties) ရှိပြီးဖြစ်သည် —
  အလုပ်လုပ်ရင်း ဖြည့်မထည့်ပါနှင့်; ခွဲလျှင် သက်ဆိုင်သည့် test နှင့် တွဲခွဲပါ။
- **မလုပ်ရ** — `git commit`/`push`/deploy ကို တောင်းဆိုမှသာ · အခြားသူ၏ ပြင်ဆင်ချက်ကို ပြန်ဖျက်ခြင်း ·
  `git add -A` ဖြင့် အလုံးစုံ stage လုပ်ခြင်း။

---

## 3. ဖတ်ရန် လမ်းညွှန်

| ဖိုင် | ဘာအတွက် |
|---|---|
| `docs/PROJECT-GUIDE.md` | architecture · feature · command cheat sheet · သိရှိထားသည့် အားနည်းချက် |
| `docs/CODE-CHANGELOG.md` | **ကုဒ်/ဒေတာ ပြင်ဆင်မှုမှတ်တမ်း + မိတ္တူမြေပုံ + de-dup checklist** |
| `client/src/lib/dupRegistry.js` | မိတ္တူ ကုဒ် registry (mirror · divergence · external) |
| `docs/TESTING-GUIDE.md` | test အားလုံး run ပုံ |
| `docs/Deploy-Runbook.md` · `DEPLOYMENT.md` | deploy |
| `README.md` | setup · tech stack · folder structure |
