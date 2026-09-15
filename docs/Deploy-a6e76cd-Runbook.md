# 🚀 Deploy Runbook — `a6e76cd` → Production (umtkrealestate.com)

> **ဤ commit တွင် ပါဝင်သည်** — 6-feature upgrade (calculators · compare · agents filter · saved-search alerts · new projects · admin featured) + chatbot learning (migration **017**) + customer accounts (CustomerBell · unified register) + fixes (OSM Referrer-Policy · TDZ crash · Excel import · ward optional · listing pills · sidebar accordion · icon size · typo)။
> Migration **015 (customer_notifications) · 016 (new_projects)** — production တွင် ရှိပြီးသား ဖြစ်နိုင်သည် (ယခင် deploy)။ `update.sh` က **idempotent** ဖြစ်သဖြင့် ထပ်ပြေးလည်း ဘာမှ မပျက်ပါ။
> အချိန် — ~၁၀-၁၅ မိနစ် · downtime — `pm2 restart` အတွင်း စက္ကန့် ၂-၃ အတွင်းသာ

---

## 0️⃣ Deploy မပြုလုပ်မီ — Local verification (local machine)

```bash
cd C:/Users/HzK/Desktop/merge-main        # project root

git log --oneline -1                      # a6e76cd ဖြစ်ရမည် — HEAD ထဲ ပါရမည်
git status --short                        # ဗလာ ဖြစ်ရမည် (commit မလုပ်ရသေးသော အရာ မရှိရမည်)
```

✅ **ပြီးပြီ** — `a6e76cd` HEAD တွင် ရှိပြီး · working tree ရှင်းနေပါသည် (2026-09-15 စစ်ဆေးပြီး)။

---

## 1️⃣ Bundle ဆောက် + Server သို့ ပို့ (local machine)

> Local branch သည် `master` — deploy scripts က `main` ref ကို ရှာသဖြင့် ယာယီ pointer ထည့်ပါ (local repo သာ — remote မထိပါ)

```bash
git branch -f main a6e76cd                # main → a6e76cd ညွှန်စေ (ယာယီ)
git bundle create app-update.bundle main  # bundle ထဲ main ပါရမည် (update.sh က စစ်သည်)
git branch -d main                        # ယာယီ pointer ဖျက် (သန့်ရှင်းရေး — မဖျက်လည်း ရ)
```

Server သို့ ပို့ (password = z.com account password · owner ထံမှ):

```bash
scp app-update.bundle root@118.27.151.191:/root/
```

> **အလွယ်ဆုံး နည်း** — `deploy/deploy-zcom.bat` double-click (IP + password ရိုက်ရုံ) — အဆင့် ၁ တစ်ခုလုံး + update + verify အလိုအလျောက်။ ဒါပေမယ့် ထို script က local files ကို **နောက်ထပ် deploy commit** အဖြစ် ချုပ်သည် — `a6e76cd` အတိအကျ ရောက်စေလိုလျှင် အပေါ်မှာ ပြထားသော manual bundle နည်းက ပိုတိကျသည်။

---

## 2️⃣ Server ပေါ်မှာ Update ပြုလုပ် (SSH root)

```bash
ssh root@118.27.151.191
bash /root/update.sh
```

`update.sh` က အလိုအလျောက် ၅ ဆင့် လုပ်ပေးသည် —

| ဆင့် | လုပ်ဆောင်ချက် | မျှော်မှန်ရလဒ် |
|---|---|---|
| 1/5 | `git fetch bundle main` → `merge --ff-only` | `✓ server HEAD = a6e76cd…` |
| 2/5 | `npm install` (server) + Chrome deps | errors မရှိ |
| 3/5 | **DB schema** (`npm run setup` — idempotent) | `schema ready` |
| 4/5 | `npm install` + `vite build` (client) | `✓ built in …` |
| 5/5 | `pm2 restart re-app` + `pm2 save` | `re-app` ✅ online |

### 🗄️ Migrations — ဘယ်အချိန် ရောက်သလဲ

`update.sh` ဆင့် 3/5 (`npm run setup`) က `schema.sql` ကို idempotent apply လုပ်သည် — migration **015/016/017** ရဲ့ `CREATE TABLE IF NOT EXISTS` / `ADD COLUMN IF NOT EXISTS` များ ဤနေရာမှာ အလိုအလျောက် ရောက်သည်:

- `customer_notifications` — saved-search alert notifications ဇယား
- `properties.project_status` / `properties.payment_plan` — New Projects ကော်လံများ
- `chatbot_logs` — AI မေးခွန်း learning မှတ်တမ်းဇယား

> **လက်တွေ့ apply ဖြစ်ကြောင်း အတည်ပြုရန်** — update ပြီးတိုင်း (အောက်ပါ ဆင့် 3️⃣) မှာ psql ဖြင့် ဇယား ၃ ခုလုံး ရှိ/မရှိ စစ်ပါမည်။ setup က ဇယား မဖန်တီးထားသေးလျှင် (သို့) migration အသစ် သီးသန့် ပြေးချင်လျှင် —

```bash
cd /opt/realestate/server
npm run migrate        # migration framework ဖြင့် တရားဝင် apply (015/016/017)
```

---

## 3️⃣ Deploy ပြီးနောက် — Production verification (server ပေါ်မှာ)

### A · App ရှင်သန်မှု + Migration အတည်ပြုချက်

```bash
pm2 status | grep re-app                  # 🟢 online ဖြစ်ရမည်
curl -s http://localhost:3001/api/health  # {"ok":true,...}

# 🗄️ Migration ဇယား ၃ ခုလုံး တကယ် တည်ရှိကြောင်း အတည်ပြု
sudo -u postgres psql -d realestate_db -c "
SELECT table_name FROM information_schema.tables
WHERE table_name IN ('customer_notifications','chatbot_logs');"
# → rows ၂ ကြောင်း ရရမည်

sudo -u postgres psql -d realestate_db -c "
SELECT column_name FROM information_schema.columns
WHERE table_name='properties' AND column_name IN ('project_status','payment_plan');"
# → rows ၂ ကြောင်း ရရမည်
```

### B · OSM map fix (ဒီ commit ရဲ့ အဓိက production bug fix)

```bash
curl -skI https://umtkrealestate.com/api/health | grep -i referrer
# → Referrer-Policy: strict-origin-when-cross-origin   ← no-referrer မဟုတ်တော့ပါ
```

Browser မှာလည်း — `https://umtkrealestate.com` ဖွင့် → မြေပုံ (properties map) က **OSM tiles ပုံမှန် ပြန်ပြ** ကြောင်း စစ်ပါ (OSM block က auto-expire ဖြစ်ပြီးသား ဆိုပါက ချက်ချင်း ပြလာမည် · block ဆက်နေသေးလျှင် ၃၀ မိနစ်-၂၄ နာရီ အတွင်း ပြန်ဖွင့်မည်)။

### C · စနစ်အသစ်များ smoke test (browser)

| စစ်ဆေးချက် | လမ်းကြောင်း | မျှော်မှန်ရလဒ် |
|---|---|---|
| Customer register | `/login` → **အကောင့်အသစ်** tab → 👤 ဝယ်သူ/ငှားသူ | အကောင့် ဖွင့်ပြီး `/account` ရောက် |
| 🔔 CustomerBell | ဝင်ပြီးသား header | bell icon ပေါ် (saved-search match ရှိလျှင် badge) |
| Saved search alert | `/properties` → filter → 💾 သိမ်း | ကိုက်ညီသော စာရင်းအသစ် တင်လျှင် bell ထဲ ရောက် |
| Chatbot learning | `/app/chatbot` (admin) | "မဖြေနိုင်သော မေးခွန်းများ" panel ပေါ် |
| New Projects | Property form | project_status / payment_plan fields ပေါ် |
| Calculators / Compare | `/calculators` · `/compare?ids=…` | ၃ tab · နှိုင်းယှဉ်ဇယား ပေါ် |
| Agent register | `/login` → 🏪 ကုမ္ပဏီ/အကျိုးဆောင် | ၂-ဆင့် wizard (မပျက်ရမည်) |

### D · One-shot summary (server ပေါ်မှာ)

```bash
DOMAIN=umtkrealestate.com; APP=/opt/realestate
bash -c '
echo "== 1.health ==";  curl -sk https://'"$DOMAIN"'/api/health | head -c 60; echo
echo "== 2.redirect =="; curl -sI http://'"$DOMAIN"' | grep -i "^location"
echo "== 3.hsts ==";    curl -skI https://'"$DOMAIN"' | grep -i strict
echo "== 4.referrer =="; curl -skI https://'"$DOMAIN"' | grep -i referrer
echo "== 5.env (6 ရမည်) =="; grep -cE "^(JWT_SECRET|SITE_URL|TRUST_PROXY|SETTINGS_ENCRYPTION_KEY|TURNSTILE_SITE_KEY|TURNSTILE_SECRET_KEY)=" '"$APP"'/server/.env'
```

> Audit checklist #6/#10/#17 အသေးစိတ် — `docs/Deploy-Runbook.md` (SETTINGS_ENCRYPTION_KEY · TURNSTILE · certbot အပြည့်အစုံ)

---

## 4️⃣ ⚠️ Deploy ပြီးချိန် သတိထားစရာ

1. **Cache-busting** — Client build အသစ် ဖြစ်သဖြင့် အချို့ သုံးစွဲသူ browser မှာ အဟောင်း JS ကပ်နေနိုင် (hard refresh လုပ်ရုံ) — assets hashed ဖြစ်သဖြင့် ပုံမှန် refresh လည်း ရတတ်သည်။
2. **OSM block ချက်ချင်း မပြန်ဖွင့်နိုင်** — Referrer-Policy fix က အနာဂတ် block ကာကွယ်သည် · လက်ရှိ block က အချိန်အလိုက် ကုန်သွားမည် (၃၀ မိနစ်-၂၄ နာရီ)။
3. **Rollback လိုလျှင်** —

```bash
cd /opt/realestate
git log --oneline -5              # ဟောင်း commit ရှာ (ဥပမာ b95b23e)
git checkout b95b23e
cd server && npm install && cd ../client && npm install && npm run build
cd ../server && pm2 restart re-app
```

> ⚠️ Rollback က **code သာ** ပြန်သည် — `chatbot_logs` စသော ဇယားများ DB ထဲ ကျန်နေမည် (data loss မရှိ · ဘာမှ မပျက်)။

---

## 📋 အချုပ် — copy-paste အစီအစဉ်

```bash
# ─── LOCAL ───────────────────────────────────────────
cd C:/Users/HzK/Desktop/merge-main
git branch -f main a6e76cd && git bundle create app-update.bundle main && git branch -d main
scp app-update.bundle root@118.27.151.191:/root/

# ─── SERVER ──────────────────────────────────────────
ssh root@118.27.151.191
bash /root/update.sh                      # ၅ ဆင့် အလိုအလျောက် — migrations အပါအဝင်

# ─── VERIFY ──────────────────────────────────────────
curl -s http://localhost:3001/api/health                          # {"ok":true}
sudo -u postgres psql -d realestate_db -tc "SELECT table_name FROM information_schema.tables WHERE table_name IN ('customer_notifications','chatbot_logs')"   # ၂ ကြောင်း
curl -skI https://umtkrealestate.com/api/health | grep -i referrer  # strict-origin-when-cross-origin
```

---

*Runbook အတွက် commit `a6e76cd` — 2026-09-15 ဖန်တီး · အထွေထွေ deploy လမ်းညွှန် — `DEPLOYMENT.md` · audit checklist runbook — `docs/Deploy-Runbook.md`*
