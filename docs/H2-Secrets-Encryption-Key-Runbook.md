# 🔐 H-2 RUNBOOK — Settings Secrets Encryption Key (`SETTINGS_ENCRYPTION_KEY`)

**Date:** 2026-09-29 · **Severity:** High · **Owner:** Admin (VPS)
**Code side (fail-closed) = ✅ ပြီး · VPS side (key ထည့် + secret rotate) = ⬜ ကိုယ်တိုင်လုပ်**

> ⚠️ **ဒီ runbook ကို deploy မတိုင်မီ ဖတ်ပါ။** fail-closed change ပြီးနောက်
> **production တွင် `SETTINGS_ENCRYPTION_KEY` မပါဘဲ server က လုံးဝ မစတင်တော့ပါ** —
> deploy မတိုင်မီ ထည့်ထားရမည် (fresh install ဆိုလျှင် `deploy/setup.sh` က အလိုအလျောက် ဖန်တီးပေးသည်)။

---

## 1) တွေ့ရှိချက် (Evidence)

| အချက် | အသေးစိတ် |
|---|---|
| ပြဿနာ | `SETTINGS_ENCRYPTION_KEY` မရှိလျှင် (သို့) ၂၄ လုံးအောက် အားနည်းလျှင် ယခင် `secretCrypto.js` က encryption ကို **တိတ်တဆိတ် ပိတ်** ပြီး secrets ကို **plaintext** သိမ်းသည် (fail-open) |
| ထိခိုက်သော keys | `smtp_pass` · `mail_api_key` · `tg_token` · `mega_password` · `gemini_api_key` · `zip_password` · `tg_webhook_secret` · `google_maps_api_key` (`SECRET_KEYS`) |
| အတည်ပြုချက် | dev DB ၏ `settings.smtp_pass` သည် plaintext ဖြစ်နေသည် (2026-09-29 audit) · production တန်ဖိုး **မစစ်နိုင်သေး** (VPS access မရှိ) |
| နေရာ (အဟောင်း) | `server/src/lib/secretCrypto.js` (key မရှိ → `encryptSecret()` က plaintext မျှပြန်) · `server/.env.example` (key ကို comment ထားသဖြင့် မချိတ်မိတတ်) · `server/src/lib/ensureSetup.js` seed |
| အန္တရာယ် | DB dump / backup ZIP / DB ခိုးယူခံရခြင်း → mail app password · Telegram bot token · MEGA password · Gemini key အားလုံး တိုက်ရိုက် ဖတ်နိုင် (credential အားလုံး ရေရှည် အန္တရာယ်) |
| ယခု အခြေအနေ | Code fix + tests ပြီး။ **VPS `.env` ထည့်ခြင်း + ဟောင်း (plaintext) secret များ ပြန်စာဝှက် + rotate လုပ်ခြင်း** ကို လက်ဖြင့် လုပ်ရမည် |

**အန္တရာယ် ရှိခဲ့သည့် ကာလ** — key မချိတ်ထားခဲ့သည့် တစ်ချိန်လုံး (DB backup များသည်လည်း plaintext)။
ထို့ကြောင့် **re-encrypt ခြင်းတစ်ခုတည်းဖြင့် မလုံလောက်** — credential များကို **rotate** ရမည် (§4)။

---

## 2) Code fix — ဘာပြောင်းလဲသွားသလဲ (fail-closed)

| နေရာ | အပြုအမူ အသစ် |
|---|---|
| `lib/secretCrypto.js` | `encryptSecret()` သည် key မရှိ/အားနည်းလျှင် **`SecretsKeyError` throw** — plaintext ကို လုံးဝ မသိမ်း။ `encryptionKeyProblem()` / `plaintextSecretKeys()` / `isEncryptedSecret()` အသစ် |
| `routes/settings.js` (admin PUT) | secret များ စာဝှက်၍မရလျှင် **409** + `code: 'secrets_key_missing'` — **ဘာမှ မသိမ်း** (ယခင် — plaintext သိမ်းမိ) |
| `index.js` (boot) | 🔐 **H-2 fail-fast** — `NODE_ENV=production` + key မရှိ/အားနည်း → `process.exit(1)`။ dev/test တွင် သတိပေးချက်ဖြင့် ဆက်လည်ပတ် |
| `index.js` (boot) | key ချိတ်ပြီးသော်လည်း DB ထဲ plaintext row ကျန်နေလျှင် boot log တွင် 🚨🟡 သတိပေးချက် (key အမည်များသာ — တန်ဖိုး မပြ) |
| `lib/ensureSetup.js` | seed (`zip_password`) သည်လည်း key မရှိလျှင် ရပ် — ရှင်းလင်းသော အမှားနှင့် runbook လမ်းညွှန် |
| `routes/auth.js` | admin စကားဝှက် ပြောင်းချိန် ZIP-password sync မအောင်မြင်လျှင် **စကားဝှက် ပြောင်းလဲမှုကို မပျက်စေဘဲ** log (ZIP password သည် စကားဝှက်မှ ဆင်းသက်လာသည်) |
| `scripts/encrypt-plaintext-secrets.mjs` | `npm run secrets:encrypt` (စစ်ရန် · plaintext ရှိလျှင် exit 1) · `npm run secrets:encrypt -- --apply` (ရှိပြီးသား plaintext ကို လက်ရှိ key ဖြင့် ပြန်စာဝှက်) |
| `deploy/setup.sh` | fresh install တွင် `SETTINGS_ENCRYPTION_KEY` ကို **အလိုအလျောက် ဖန်တီး** ပြီး — **ရှိပြီးသား key ကို လုံးဝ မထိ** (မလွှမ်းမိုး) |
| CI (`.github/workflows`) | `ci.yml` · `lighthouse.yml` တွင် CI-only key (throwaway DB) — AUTO_SETUP seed သည် key လိုသည် |
| Tests | `test/secretCrypto.test.js` (fail-closed unit) · `test/env-failfast.test.js` (production boot fail-fast + key မရှိလျှင် admin save → 409 · dev boot ဆက်လည်ပတ်) |

---

## 3) VPS ပေါ်တွင် လုပ်ရမည့် အဆင့်များ

> App path `/opt/realestate` · pm2 app `re-app` (တခြားနေရာ ဆိုလျှင် လိုက်ပြောင်းပါ)

### 3.1 — Backup အရင် (မဖြစ်မနေ)

```bash
APP=/opt/realestate

# settings ကော်လံ အတိအကျကို ဖိုင် ခွဲထုတ်ထားပါ (re-encrypt မှားလျှင် ပြန်လည်ရန်)
sudo -u postgres psql -d realestate -c "\copy (SELECT key, value FROM settings WHERE key IN
 ('smtp_pass','mail_api_key','tg_token','mega_password','gemini_api_key','zip_password','tg_webhook_secret','google_maps_api_key'))
 TO '/tmp/settings-secrets-backup.csv' CSV HEADER"
sudo chmod 600 /tmp/settings-secrets-backup.csv      # ⚠️ plaintext ဖြစ်နိုင်သည် — ကာကွယ်ပါ
ls -l /tmp/settings-secrets-backup.csv

# (အကောင်းဆုံး) full DB dump ကိုပါ ယူထားပါ
sudo -u postgres pg_dump realestate > /root/realestate-$(date +%F).sql
```

ကော်လံ အတိအကျကို ဖိုင် ခွဲထုတ်ခြင်းသည် **ပြန်လည်ရယူရန်** အလွယ်ဆုံးဖြစ်သည် — မည်သည့် key မှန်သည်ဖြစ်စေ
`UPDATE settings SET value = '…'` ဖြင့် ပြန်ထည့်နိုင်သည် (တန်ဖိုးများကို screenshot/စာရွက်ပေါ် မရေးပါနှင့်)။

### 3.2 — Key ဖန်တီးပြီး `.env` ထဲ ထည့်

```bash
cd $APP/server
grep -c '^SETTINGS_ENCRYPTION_KEY=' .env      # 0 = မရှိသေး · 1 = ရှိပြီး
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"   # hex 64 chars
# → output ကို .env တွင်:  SETTINGS_ENCRYPTION_KEY=<hex 64 chars>
nano .env
chmod 600 .env
grep -c '^SETTINGS_ENCRYPTION_KEY=' .env      # 1
```

- 📌 **key ကို password manager** (သို့) offline secure note တွင် သိမ်းထားပါ။
- 📌 `git`/backup ZIP/chat တွင် ထည့်မပို့ပါနှင့်။
- 📌 **တစ်ကြိမ် သတ်မှတ်ပြီးလျှင် မပြောင်းပါနှင့်** — ပြောင်းလျှင် ယခင် ciphertext များ ဖတ်၍မရ (key ပျောက်လျှင်လည်း အတူတူ — §5)။
- 📌 `setup.sh` ပြန် run လျှင်လည်း ရှိပြီးသား key ကို မထိ (မလွှမ်းမိုး)။

### 3.3 — Deploy + restart → boot log စစ်

```bash
cd $APP && git pull          # (သို့) deploy/update.sh အသုံးပြုပါ
cd $APP/client && npm run build && cd $APP/server && npm ci
pm2 restart re-app
sleep 5
curl -sk https://<DOMAIN>/api/health                 # {"ok":true,…}
pm2 logs re-app --no-stream --lines 300 | grep -iE "H-2|SECURITY|SETTINGS_ENCRYPTION_KEY"
#  ရမည် — မည်သည့် စာလုံးမှ မထွက်ရ (key ချိတ်ပြီး · plaintext row မရှိ)
#  ထွက်လျှင် — key ပါ/မပါ စစ်ပါ (3.2) ; plaintext ရှိသေးလျှင် — 3.4 ဆက်လုပ်ပါ
```

### 3.4 — ဟောင်း (plaintext) secret များကို ပြန်စာဝှက်

```bash
cd $APP/server
npm run secrets:encrypt                 # စစ်ရုံ — ⚠️ plaintext (n) ရှိလျှင် exit code 1
npm run secrets:encrypt -- --apply      # plaintext များကို လက်ရှိ key ဖြင့် စာဝှက်၍ DB ထဲ ပြန်ရေး
npm run secrets:encrypt                 # ပြန်စစ် — ✅ စာဝှက်ပြီး (n) · plaintext (0)
pm2 restart re-app                      # boot warning မရှိတော့ကြောင်း အတည်ပြု
```

တူညီသော ရလဒ်ကို Admin UI မှလည်း ရနိုင်သည် — **Settings → 🔑 API Keys** တွင် secret တစ်ခုချင်း ပြန်သိမ်းခြင်း
(encrypt-on-write ဖြစ်သဖြင့် သိမ်းတိုင်း စာဝှက်သွားသည်)။ နည်းလမ်း နှစ်ခုလုံး အတူတူပါ — လွယ်ရာကို ရွေးပါ။

### 3.5 — အလုပ်လုပ်နေကြောင်း စစ်ဆေး

```bash
# admin session cookie ဖြင့် (UI: Settings → 🔑 API Keys)
#   · Telegram → "test-telegram" ခလုတ် — token ပြန်ဖွဲ့နိုင်ကြောင်း
#   · Email   → "test-email" ခလုတ်
#   · Gemini / MEGA → test ခလုတ်များ
# DB ထဲ ခုနှစ်ခုလုံး prefix ပါကြောင်း (တန်ဖိုး မပြ):
sudo -u postgres psql -d realestate -c "SELECT key, left(value, 8) AS prefix, length(value) FROM settings
  WHERE key IN ('smtp_pass','mail_api_key','tg_token','mega_password','gemini_api_key','zip_password','tg_webhook_secret','google_maps_api_key') ORDER BY key"
#  → ဗလာမဟုတ်သော row တိုင်း 'enc:v1§§' ဖြင့် စရမည်
```

---

## 4) ချက်ချင်း rotate လုပ်ရမည့် credential များ (plaintext ခဲ့သောကြောင့်)

> re-encrypt သည် **ယခုမှစ၍** ကာကွယ်သည်။ plaintext အဖြစ် ရှိခဲ့သည့် ကာလအတွင်း ယူထားသော
> backup/dump များထဲတွင် credential အဟောင်း ဆက်ပါနေသည် → **အဟောင်း တန်ဖိုးများကို ဖျက်ပစ်ရမည်**။

| # | Credential | ဘယ်လို rotate | မှတ်ချက် |
|---|---|---|---|
| 1 | **SMTP / Mail App Password** (`smtp_pass`, `mail_api_key`) | Google Account → Security → App passwords → အဟောင်း **revoke** → အသစ် ဖန်တီး | Settings → 🔑 API Keys တွင် အသစ် သိမ်း → `test-email` |
| 2 | **Telegram Bot Token** (`tg_token`) | BotFather → `/revoke` (token အသစ်) | သိမ်းပြီးနောက် webhook အလိုအလျောက် ပြန်မှတ်မည် · `tg_chat_id` မထိ |
| 3 | **Telegram Webhook Secret** (`tg_webhook_secret`) | Admin က အသစ် ဖန်တီး/သိမ်း (setWebhook က secret အသစ် ပြန်မှတ်သည်) | မသတ်မှတ်လျှင် bot update တွေ 403 ဖြစ်သည် — test လုပ်ပါ |
| 4 | **MEGA password** (`mega_password`) | mega.nz → Change password → `.env`/Settings တွင် အသစ် သိမ်း | cloud auto-backup ကို `test-cloud` ဖြင့် စမ်း |
| 5 | **Gemini API key** (`gemini_api_key`) | Google AI Studio → key အဟောင်း **delete** → အသစ် | `test-gemini` |
| 6 | **Google Maps key** (`google_maps_api_key`) | GCP → Credentials → အဟောင်း delete → အသစ် + HTTP referrer/API restriction | public site မှ သုံးသည် — restriction မဖြစ်မနေ |
| 7 | **Admin စကားဝှက် (= Backup ZIP password)** | Admin → Account → Change password | `zip_password` သည် admin စကားဝှက်မှ ဆင်းသက်သည် (ပြောင်းလျှင် အလိုအလျောက် update) · audit က `admin123` seed ကိုပါ အလံထောင်ထားသည် |
| 8 | **DB password** (၅ ခုလုံး plaintext ဖြစ်ခဲ့သော DB တွင် သိမ်း) | PostgreSQL `ALTER USER … PASSWORD` + `.env` `DATABASE_URL` အသစ် | optional — သင့် risk အကဲဖြတ်ချက်အရ |

rotate တစ်ခုချင်းစီ ပြီးတိုင်း **အလုပ်လုပ်ကြောင်း စမ်းသပ်** (test ခလုတ်များ · backup တစ်ခု ဖန်တီး)။

---

## 5) Key ပျောက်/ပြောင်းလိုလျှင် (recovery)

1. `decryptSecretsInPlace()` သည် ဖြည်၍မရသော secret ကို `''` အဖြစ် ကျဆင်းစေပြီး server log တွင် ဖော်ပြသည်
   (service မပျက် — “configured မဟုတ်” သဖွယ် အလုပ်လုပ်သည်)။
2. key အသစ် တစ်ခု `.env` ထဲ ထည့်ပြီး restart — server boot ဖြစ်မည် (fail-fast ကို ကျော်သည်)။
3. session / OTP / login များ မထိခိုက်ပါ (၎င်းတို့သည် `JWT_SECRET` နှင့် DB hash များသာ သုံးသည်)။
4. **secret များကို ပြန်ထည့်ရမည်** — Settings → 🔑 API Keys တွင် တစ်ခုချင်း (mail · Telegram · MEGA · Gemini · Maps)
   နှင့် backup ZIP password (= admin စကားဝှက် ပြန်သတ်မှတ်ခြင်းဖြင့်)။
5. ပြန်လည်ရယူရန် §3.1 ၏ CSV backup ကို သုံးနိုင်သည် — `UPDATE settings SET value='…' WHERE key='…';` (ထို့နောက် 3.4 ကို ပြန် run)။

---

## 6) Verification checklist

- [ ] `grep -c '^SETTINGS_ENCRYPTION_KEY=' /opt/realestate/server/.env` → **1** (hex 64 chars)
- [ ] key ကို password manager တွင် သိမ်းထားပြီ (VPS ပြင်ပ backup)
- [ ] `pm2 logs re-app --lines 300 | grep -iE "H-2|SETTINGS_ENCRYPTION_KEY"` → **မည်သည့် စာလုံးမှ မထွက်**
- [ ] `npm run secrets:encrypt` → ✅ စာဝှက်ပြီး (n) · **plaintext (0)**
- [ ] DB ထဲ row အားလုံး `enc:v1§§` prefix (SQL စစ်ချက် 3.5)
- [ ] `test-email` · `test-telegram` · `test-gemini` · `test-mega/cloud` → အားလုံး ✅
- [ ] backup ZIP တစ်ခု ဖန်တီး၍ admin စကားဝှက်ဖြင့် ဖွင့်နိုင် (ZIP password မှန်)
- [ ] §4 credential rotate (1–7 အနည်းဆုံး) ပြီး + အဟောင်း key/token များ revoke ပြီ
- [ ] `/tmp/settings-secrets-backup.csv` ကို rotate ပြီးနောက် **ဖျက်ပြီ** (`shred -u`) — plaintext အဟောင်း ပါနေသည်

---

## 7) မှတ်ချက် (limits)

- `zip_password` ကို `SELECT` အခြား route (`admin.js`) မှ ဖတ်ရာတွင် decrypt မရလျှင် `''` ဖြစ်ပြီး
  backup တွင် password mode မပါတော့ပါ — backup ဖန်တီးပြီးတိုင်း ပြန်စစ်ပါ။
- `decryptSecretsInPlace()` သည် `''` သို့ **ကျဆင်း** စေသည် (throw မလုပ်) — ဤဒီဇိုင်းသည် request တစ်ခုလုံး
  မပျက်စေရန်အတွက်ဖြစ်ပြီး log တွင် အမြဲ ဖော်ပြသည်။ Boot စစ်ချက် (§2 — `index.js`) က လွတ်သွားသော
  plaintext row များကို တစ်ကြိမ် ပြန်ဖော်ပြသည်။
- `SETTINGS_ENCRYPTION_KEY` ကို **၆၄ hex** အဖြစ် အကြံပြုသည် · ≥ 24 လုံး passphrase ကိုလည်း လက်ခံသည်
  (scrypt derive) · အတိုလျှင် **fail-closed** (encrypt ငြင်း · production boot မဖြစ်)။
- ဤ H-2 fix သည် **encryption-at-rest** ကိုသာ ဖိအားပေးသည် — DB/backup သို့ ဝင်ရောက်ခွင့်၊ VPS hardening
  နှင့် အခြား audit finding များ (M-2 · M-7 · L-1 …) ကို မဖြေရှင်းပါ — `docs/audit/2026-09-29-full-project-audit.md` ကို ဆက်ကြည့်ပါ။
