# 🚀 Deploy Runbook — Checklist #6 / #10 / #17 (server ပေါ် လက်တွေ့ စစ်ရန်)

> SSH ဝင်ပြီး အစီအစဉ်တိုင်း copy-paste လုပ်ပါ · `DOMAIN` ကို သင့် domain ဖြင့် အစားထိုးပါ ·
> App path `/opt/realestate` (တခြားနေရာ ထားလျှင် လိုက်ပြောင်းပါ) · အသေးစိတ် — `DEPLOYMENT.md` "Deploy-time Security Checklist"

```bash
DOMAIN=umtkrealestate.com          # 👈 ပြင်ပါ
APP=/opt/realestate
```

## 0️⃣ အရင်ဆုံး — App ရှင်သန်မှု

```bash
pm2 status | grep re-app                          # 🟢 online
curl -sk https://$DOMAIN/api/health               # {"ok":true,...}
pm2 logs re-app --lines 200 --nostream | grep -iE "warn|error"   # warning များ ဖတ် (အောက်မှာ ဆက်စစ်)
```

## 1️⃣ Checklist #6 — Environment config

```bash
# JWT_SECRET — setup.sh က auto-generate လုပ်ပြီးသား ဖြစ်ရမည် (hex 96 chars)
grep '^JWT_SECRET=' $APP/server/.env | wc -c      # ≥ 100 ရမည် (နည်း/ပျောက်နေလျှင် fail-fast boot မဝင်)

# SITE_URL / SITE_URLS — https:// နှင့် စရမည်
grep -E '^SITE_URL' $APP/server/.env              # https://$DOMAIN · https://www.$DOMAIN

# SETTINGS_ENCRYPTION_KEY (M-5 + H-2) — 🔐 **မရှိလျှင် production server လုံးဝ မစတင်တော့ပါ** (fail-closed)
#  ⚠️ deploy မတိုင်မီ ထည့်ထားရမည် — မဟုတ်လျှင် pm2 က boot မဝင် (exit 1)။ fresh install ဆိုလျှင် setup.sh က ဖန်တီးပြီးသား။
grep -c '^SETTINGS_ENCRYPTION_KEY=' $APP/server/.env          # 1 ရမည် — 0 ဆိုလျှင် အောက်မှ key ဖြင့် ထည့်ပါ
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"   # key ဖန်တီး → .env ထဲ ထည့် (⚠️ တစ်ကြိမ် သတ်မှတ်ပြီး မပြောင်းပါနှင့်)
pm2 restart re-app && sleep 5
pm2 logs re-app --nostream --lines 300 | grep -iE "H-2|SETTINGS_ENCRYPTION_KEY"   # မည်သည့် စာလုံးမှ မထွက်ရမည်
cd $APP/server && npm run secrets:encrypt    # ဟောင်း plaintext secret များ စစ် — ✅ plaintext (0) ရမည်
#  → key ထည့်ခြင်း + ဟောင်း secret ပြန်စာဝှက် + credential rotate အဆင့်များ: docs/H2-Secrets-Encryption-Key-Runbook.md

# TURNSTILE keys (M-11) — server ၂ ခု + client build ၁ ခု
grep -E '^TURNSTILE_(SITE|SECRET)_KEY=' $APP/server/.env      # နှစ်ခုလုံး ရှိရမည် (#17 ဖွင့်ထားပါက)
grep '^VITE_TURNSTILE_SITE_KEY=' $APP/client/.env             # client build က ဤ var ဖြင့် တည်ဆောက်ရမည်
```

**.env ပြင်ပြီးတိုင်း** → `pm2 restart re-app` · client env ပြောင်းလျှင် client ကို **build အသစ်** deploy ရမည်။

## 2️⃣ Checklist #10 — HTTPS-only + HSTS

```bash
# HTTP → HTTPS redirect (setup.sh --with-ssl က certbot --redirect ဖြင့် စီစဉ်ပြီးသား ဖြစ်ရမည်)
curl -sI http://$DOMAIN | head -3                 # HTTP/1.1 301 · Location: https://$DOMAIN/ ရမည်

# HSTS header — ⚠️ TRUST_PROXY=true မထားလျှင် မထွက်ပါ (helmet က secure request မှသာ ပြန်သည်)
grep '^TRUST_PROXY=' $APP/server/.env             # true ဖြစ်ရမည် (rate-limit IP မှန်ရန်လည်း လို)
pm2 restart re-app                                # ပြောင်းလျှင် restart
curl -skI https://$DOMAIN | grep -i strict        # strict-transport-security: max-age=… ရမည်

# လက်မှတ် auto-renewal (90 ရက်)
systemctl list-timers | grep certbot              # timer ရှိရမည်
sudo certbot renew --dry-run                      # success ရမည်
```

## 3️⃣ Checklist #17 — Turnstile live keys

```bash
# config endpoint — keys ချိတ်ထားလျှင် on:true ပြန်ရမည် (boot တစ်ကြိမ် ဖတ်သဖြင့် restart လိုနိုင်)
curl -sk https://$DOMAIN/api/auth/captcha-config  # {"on":true,"siteKey":"0x4…"} ရမည်

# fail-closed စမ်းသပ် — CAPTCHA ဖွင့်ထားစဉ် token မပါ register → 400 captcha_failed ရမည်
curl -sk -X POST https://$DOMAIN/api/auth/register \
  -H 'Content-Type: application/json' -d '{"full_name":"probe"}' | head -c 120

# browser စမ်းသပ် — register form ဖွင့် → DevTools Network တွင် challenges.cloudflare.com request မြင်ရမည်
```

> Keys မချိတ်ရသေးလျှင် `on:false` — register CAPTCHA ပိတ် (bot ခံရနိုင်) — Cloudflare Dashboard (free) မှ live keys ယူပါ။

## 4️⃣ One-shot summary — အားလုံး တစ်ပြိုင်တည်း

```bash
bash -c '
echo "== 1.health ==";  curl -sk https://'$DOMAIN'/api/health | head -c 60; echo
echo "== 2.redirect =="; curl -sI http://'$DOMAIN' | grep -i "^location"
echo "== 3.hsts ==";    curl -skI https://'$DOMAIN' | grep -i strict
echo "== 4.captcha =="; curl -sk https://'$DOMAIN'/api/auth/captcha-config | head -c 100; echo
echo "== 5.env (6 ရမည်) =="; grep -cE "^(JWT_SECRET|SITE_URL|TRUST_PROXY|SETTINGS_ENCRYPTION_KEY|TURNSTILE_SITE_KEY|TURNSTILE_SECRET_KEY)=" '$APP'/server/.env'
```

**အစိမ်း အားလုံးရှိမှ deploy ပြီးမြောက်ပါသည်** — `{ok:true}` · `Location: https://` · `max-age` · `on:true` · `6`

## 5️⃣ Data i18n — ဒေတာ ဘာသာပြန် (deploy ပြီးတိုင်း တစ်ကြိမ်)

```bash
cd $APP/server

# ၁။ လက်ရှိ အခြေအနေ (read-only) — EN/中文 လွတ် ဘယ်နှစ်ခု
git pull && npm install --omit=dev
npm run i18n:data                     # ဇယား အလိုက် EN ✓ / zh ✓ / လွတ်

# ၂။ အဘိဓာန် (data/i18n-translations.json) မှ ဖြည့် — default dry-run
npm run i18n:fill                     # ဘာ ဖြည့်မည် / glossary မရှိသေး ဘယ်နှစ်ခု ပြသည်
npm run i18n:fill -- --apply          # တကယ် ရေး (i18n-backup-<timestamp>.json အရင် သိမ်းသည်)

# ၃။ ပြန်စစ်
npm run i18n:data                     # EN လွတ် 0 / zh လွတ် 0 ရမည် (dropdown_options = canonical — ချန်)
curl -sk "https://$DOMAIN/api/public/properties?lang=en&per_page=1" | head -c 200   # title သည် English ဖြစ်ရမည်
curl -sk "https://$DOMAIN/api/public/properties?lang=zh&per_page=1" | head -c 200   # title သည် 中文 ဖြစ်ရမည်
```

## 6️⃣ ဟောင်း ဒေတာ ပြုပြင်ရေး — ဈေးနှုန်း / 1sqft ဈေး ပြန် တွက် (Excel bug မပြင်မီ တင်ခဲ့သည့် row)

```bash
cd $APP/server
npm run props:repair                    # dry-run — ဈေး < 1 သိန်း · 1sqft ဈေး ဗလာ/မဖြစ်နိုင်သည့် row စာရင်း
npm run props:repair -- --json | head -60   # row အားလုံး စစ်ရန်
npm run props:repair -- --apply         # တကယ် ရေး (data/props-repair-backup-<ts>.json သိမ်း)
npm run props:repair                    # ပြန်စစ် — "ပြင်ရန် မရှိပါ" ဖြစ်ရမည် (idempotent)
```

* **အရင် backup ရေးပါ** — database dump အပြင် `data/props-repair-backup-*.json` က ထို row များ၏ မူရင်း `price`/`price_per_sqft` ကို သိမ်းထားသဖြင့် `npm run props:repair -- --restore=data/<file>.json` ဖြင့် ပြန်ထည့်နိုင်သည်။
* 🔎 **အလိုအလျောက် မပြင် ရသည့် row များ** — ဈေးနှုန်း 10 သိန်းအောက် (`lowPrice`) နှင့် 1sqft ဈေး တွက်ချက်မှုနှင့် ၃ ဆ ကျော် ကွာသည့် (`inconsistent`) row များကို report တွင် ပြရုံသာ — ကိုယ်တိုင် စစ်ပြီး ဖောင်/Admin မှ ပြင်ပါ။
* ⚠️ production တွင် ဒုတိယ အကြိမ် run လျှင် (`--apply`) ထပ် ရှာသည့် row မရှိသင့်ပါ — ရှိလျှင် တင်သွင်းထားသည့် အသစ် ဒေတာ ဖြစ်နိုင်သဖြင့် `--json` ဖြင့် ဖိုင် စစ်ပြီးမှ ဆက်ပါ။

## 7️⃣ မြေပုံဧရိယာ ပြန်တွက် (area.js bug — 2026-09-23)

```bash
cd $APP/server
npm run polygon:areas                  # dry-run — ဘယ် row ကွာနေလဲ (မူလ ~၉ ဆ သေး)
npm run polygon:areas -- --apply        # တကယ် ရေး (data/polygon-areas-<ts>.json သိမ်း)
npm run polygon:areas                   # ပြန်စစ် — "ပြင်ရန် မရှိပါ" ဖြစ်ရမည်
```

* အိမ်ခြံမြေ စာရင်းများတွင် **မြေပုံဆွဲထားပြီးသား** (polygon ရှိသည့်) row များ၏ ဧရိယာသည် အရင် ~၉ ဆ သေးခဲ့သည် — `polygon` မှ ပြန်တွက်ပေးသည် (`polygon` ကို မထိ · ဧရိယာ ၃ ကော်လံသာ)။
* မ run မီ **database dump** ယူပါ (backup ဖိုင် ရှိသော်လည်း dump က ပိုလုံခြုံ)။

## 8️⃣ QGIS အကွက်များ → စာရင်း မြေပုံ polygon

```bash
cd $APP/server
npm run qgis:plots -- inspect --src=/path/to/qgis2web_export   # အကွက် စာရင်း
npm run qgis:plots -- match --src=/path/to/qgis2web_export      # စာရင်း ↔ အကွက် တွဲချက် (dry-run)
npm run qgis:plots -- apply --apply --src=/path/to/qgis2web_export
```

* QGIS/qgis2web export folder ကို server ပေါ် upload လုပ်ပြီးမှ run ပါ (`--src=` မပေးလျှင် `%TEMP%/qgis2web` ထဲက နောက်ဆုံး export ကို ရှာသည် — server ပေါ်တွင် မရှိသဖြင့် `--src=` လိုသည်)။
* `--apply` သည် polygon ရှိပြီးသား row ကို **မထိ** (`--overwrite` ဖြင့်သာ ထိ) · backup `data/qgis-plot-apply-<ts>.json` → `npm run qgis:plots -- --restore=<file>`။

> **မှတ်ချက် (2026-09-23)** — မြေပုံပေါ် **အကွက် layer ပြခြင်း** အတွက် ဤ CLI **မလိုတော့ပါ** — Admin → မြေပုံ → "QGIS တင်သွင်းရန်" မှ zip တင်ရုံသာ (DB `plot_layers` · auto-update ၆၀ စက္ကန့်) — အသေးစိတ် `PROJECT-GUIDE.md` § (က)။ ဤ §8 CLI သည် စာရင်း row ↔ အကွက် **တွဲချက်** (match) အတွက်သာ ကျန်ရှိသည်။

* မြန်မာမူရင်း ကော်လံများကို **လုံးဝ မ UPDATE** — `i18n` JSONB သာ ရေးသည် (ဘာသာပြန် ဖျက်လျှင်လည် မြန်မာမူရင်း ရှိနေသည်)။
* `--apply` သည် **idempotent** — ထပ် run လျှင် ဘာမှ မ ပြောင်း (ရှိပြီးသား ဘာသာပြန် မဖျက်)။
* glossary ထဲ မရှိသေးသည့် စာသားများကို `--apply` မတိုင်မီ (dry-run တွင်) ပြသည် —
  ဖြည့်ရန် ထို စာသားနှင့် ဘာသာပြန်ကို `server/data/i18n-translations.json` ထဲ ထည့်ပါ (သို့) Admin ဖောင်မှ တစ်ခုချင်း။
* Admin CRUD တွင် `?lang=` မပါသဖြင့် admin ဖောင်သည် မြန်မာမူရင်း ကိုသာ ဖတ်/သိမ်းသည် — ဤဖြည့်ခြင်းကြောင့် ဒေတာ မလွဲပါ။

---

*Runbook — audit checklist #6/#10/#17 လက်တွေ့ စစ်ဆေးရန် (2026-09-14 · data i18n §5 — 2026-09-22) · အသေးစိတ် ရှင်းလင်းချက် — `DEPLOYMENT.md`*
