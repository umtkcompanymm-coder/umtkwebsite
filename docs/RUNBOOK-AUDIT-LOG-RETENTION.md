# 🗄️ RUNBOOK — `AUDIT_LOG_RETENTION_DAYS` (activity_logs ကာလကျော် ဖျက်ခြင်း)

**ရက်စွဲ:** 2026-12-10 · **သက်ရောက်မှု:** production (VPS) · **ကုဒ်:** `server/src/lib/retention.js` (✅ ပြီး) · **production သတ်မှတ်ချက် + restart:** ⬜ ကိုယ်တိုင် လုပ်ရန်

> **ဘာအတွက်** — `activity_logs` သည် အသုံးပြုသူ အမည် · IP · User-Agent ပါသဖြင့် ကိုယ်ရေးအချက်အလက် ဖြစ်သည်။
> ကာလ အကန့်အသတ် မရှိ သိမ်းထားခြင်း မလုပ်ရန် server က တစ်ရက် တစ်ချက် ဖျက်သည်။
> ဤ runbook က **ကာလ သတ်မှတ်ခြင်း + restart + စစ်ဆေးခြင်း** ကို အဆင့်လိုက် ပြသည်။
>
> ⚠️ **ကုဒ် အသစ် မ ပါပြ** လျှင် ဤ job မ run ပါ — `/privacy` စာမျက်နှာ တင်ခဲ့သည့် commit (`6b622ea`) ကို
> server ပေါ် deploy ပြီးမှ ဤ runbook ကို လုပ်ပါ။ စစ်ရန်: `git -C /opt/realestate log -1 --format=%h`.

---

## ၀. အခြေခံ ၃ ချက်

| အချက် | တန်ဖိုး |
|---|---|
| Env ဖိုင် | `/opt/realestate/server/.env` (instance ၂ ခုလုံး ဤဖိုင် တစ်ခုတည်း ဖတ်သည်) |
| Variable | `AUDIT_LOG_RETENTION_DAYS` — သိမ်းသည့် ရက် |
| မမှန် / မထား / ၃၀ အောက် | default **365** ကို သုံးသည် (error မ ထွက် · boot မ ကျ) |
| အနည်းဆုံး | **30** (၂၉ ထားလျှင် 365 ပြန်ကျ) |
| ပထမဆုံး run | boot ပြီး **၁၅ မိနစ်** အကြာ (`AUDIT_CLEANUP_FIRST_MS` ဖြင့် ချိန်နိုင်) |
| ထို့နောက် | **၂၄ နာရီ** တစ်ချက် |
| Log (row ဖျက်ခဲ့လျှင်) | `[retention] activity_logs — <n> row (ကာလ <days> ရက် ကျော်) ဖျက်ပြီး` |
| Log (ကျရှုံးလျှင်) | `[retention] activity_logs cleanup failed: <message>` (server က ဆက် အလုပ်လုပ်) |
| Leader-lock | Redis key `sched:lock:auditlog-cleanup` (TTL ၂၃ နာရီ) — instance ၂ ခု တွင် တစ်ခုတည်း run |

📌 **အရေးကြီး** — ကာလကို `/privacy` စာမျက်နှာက “ရက် ၃၆၅” ဟု ရေးထားသည်။
ကာလ ပြောင်းလျှင် `client/src/pages/public/SitePrivacy.jsx` ထဲက စာသားကိုပါ ပြင်ပါ
(မဟုတ်လျှင် မူဝါဒနှင့် တကယ် ဖျက်ချိန် မကိုက်)။

---

## ၁️⃣ မလုပ်မီ — backup နှင့် လက်ရှိ အခြေအနေ စစ်

```bash
APP=/opt/realestate
cd $APP/server

# ① ကုဒ် ရောက်ပြီလား (job ပါသည့် commit)
git -C $APP log -1 --format='%h %s'
grep -c 'startAuditLogCleanup' src/index.js          # 1 ရမည် (0 = ကုဒ် မရောက်သေး → deploy အရင် လုပ်)

# ② လက်ရှိ တန်ဖိုး (မရှိလျှင် ဗလာ)
grep -E '^AUDIT_LOG_RETENTION_DAYS=' .env || echo '(မသတ်မှတ်ရသေး → 365 သုံးနေသည်)'

# ③ ဖျက်ခံရမည့် row ဘယ်နှစ်ခု (မဖျက်သေး — ရုံစစ်သည်)
sudo -u postgres psql -d realestate -c \
  "SELECT count(*) AS older_than_365 FROM activity_logs WHERE created_at < now() - interval '365 days';"
sudo -u postgres psql -d realestate -c \
  "SELECT count(*) AS total, min(created_at) AS oldest FROM activity_logs;"

# ④ (မဖြစ်မနေ မ ဟုတ်) ဖျက်ခံမည့် row ကို အရင် သိမ်းထားလိုလျှင်
sudo -u postgres pg_dump -t activity_logs realestate | gzip > /root/activity_logs-$(date +%F).sql.gz
chmod 600 /root/activity_logs-$(date +%F).sql.gz     # ⚠️ PII ပါသည် — ကာကွယ်ပါ
```

- ③ တွင် **0** ဖြစ်လျှင် ဤ restart က ဘာ row မှ မ ဖျက်ပါ။ ကာလ စစ်ဆေးရန်သာ ဖြစ်သည်။
- backup ဖိုင် မလိုလျှင် ④ ကို ကျော်ပါ (daily DB backup ရှိပြီးသား — `docs/RUNBOOK-PITR.md`)။

---

## ၂️⃣ `.env` တွင် ကာလ သတ်မှတ်

```bash
cd /opt/realestate/server
cp -a .env .env.bak-$(date +%F-%H%M)                # ပြန်လည် ရယူရန် (rollback)
chmod 600 .env.bak-*

# ① ရှိပြီးသား လိုင်း ရှိ/မရှိ
grep -n '^AUDIT_LOG_RETENTION_DAYS=' .env

# ② မရှိလျှင် ထည့် (365 = default · ကိုယ်ပိုင် ကာလ လိုလျှင် ကိန်း ပြောင်း)
printf '\nAUDIT_LOG_RETENTION_DAYS=365\n' >> .env

# ③ ရှိပြီးသား လိုင်း ရှိလျှင် တန်ဖိုး ပြောင်း
sed -i 's/^AUDIT_LOG_RETENTION_DAYS=.*/AUDIT_LOG_RETENTION_DAYS=365/' .env

# ④ ပြန်စစ် — တစ်ကြောင်းတည်း ရမည်
grep -c '^AUDIT_LOG_RETENTION_DAYS=' .env            # 1
grep '^AUDIT_LOG_RETENTION_DAYS=' .env
chmod 600 .env
```

**ကာလ ရွေးပုံ**

| ရက် | သုံးသင့်သည့် အခြေအနေ |
|---|---|
| `365` | default — ပြဿနာ မ ရှိလျှင် ဤအတိုင်း ထားပါ |
| `180` | ကိုယ်ရေးမှတ်တမ်းကို ပိုတို သိမ်းလိုလျှင် (ဥပဒေ/မူဝါဒ ပြင်ရမည်) |
| `730` | ၂ နှစ် စစ်ဆေးမှု လိုအပ်လျှင် (မူဝါဒ ပြင်ရမည်) |
| `30` အောက် | ❌ လက်မခံ — 365 ပြန်ကျ |

---

## ၃️⃣ Restart

```bash
# ① instance ၁ ခု (ယခု production)
systemctl restart re-app

# ② instance ၂ ခု ဖွင့်ထားလျှင် (port 3002) — နှစ်ခုလုံး restart
# systemctl restart re-app re-app@3002
```

- `.env` ကို boot တွင် တစ်ကြိမ်သာ ဖတ်သဖြင့် **restart မလုပ်လျှင် တန်ဖိုး အသစ် မ ရောက်ပါ**။
- `systemctl restart` ကျလျှင် `systemctl start re-app` ဖြင့် ပြန်စမ်းပါ။
- restart က ဤ job ၏ ၁၅ မိနစ် timer ကို အစမှ ပြန်စသည် (ထို့ကြောင့် ပထမဆုံး run ကို စောင့်ရမည်)။

---

## ၄️⃣ စစ်ဆေး

### ၄.၁ app ပြန် တက်ပြီလား

```bash
systemctl is-active re-app                          # active
curl -fsS http://127.0.0.1:3001/api/health          # {"ok":true,...}
journalctl -u re-app -n 40 --no-pager | tail -20    # boot error မ ရှိရ
```

### ၄.၂ server က တန်ဖိုး အသစ် ကို တကယ် ဖတ်ပြီလား (တိုက်ရိုက် စစ်)

```bash
cd /opt/realestate/server
node -e "import('./src/lib/retention.js').then(m=>{console.log('effective days =', m.auditRetentionDays());process.exit(0)}).catch(e=>{console.error(e.message);process.exit(1)})"
# ရမည် — effective days = 365   (ကိုယ် ထည့်သည့် ကိန်း ဖြစ်ရမည်)
```

ဤ command သည် `.env` ကို ကိုယ်တိုင် load လုပ်ပြီး **ဖျက်ခြင်း မ လုပ်** — ကိန်း ဖတ်ရုံသာ။

### ၄.၃ job ကို လက်ဖြင့် တစ်ကြိမ် run (ချက်ချင်း သက်သေလိုလျှင်)

```bash
cd /opt/realestate/server
node -e "import('./src/lib/retention.js').then(async m=>{const n=await m.runAuditLogCleanup();console.log('deleted rows =', n);process.exit(0)}).catch(e=>{console.error(e.message);process.exit(1)})"
# ရမည် — deleted rows = <n>   (0 ဖြစ်လျှင် ကာလကျော် row မ ရှိ)
```

- ⚠️ ဤ command သည် **တကယ် ဖျက်သည်** (ကာလကျော် row သာ)။
- အရင် ဖိုင် သိမ်းထားလိုလျှင် §၁ ④ ကို အရင် လုပ်ပါ။
- ပြီးလျှင် §၁ ③ ကို ပြန် run — `older_than_365` = **0** ဖြစ်ရမည်။

### ၄.၄ အလိုအလျောက် run ကို စောင့်ကြည့် (restart ပြီး ၁၅ မိနစ်အကြာ)

```bash
# ၁၆ မိနစ် စောင့်ပြီး
journalctl -u re-app --since "20 min ago" --no-pager | grep -i retention
#  row ဖျက်ခဲ့လျှင် — [retention] activity_logs — 12 row (ကာလ 365 ရက် ကျော်) ဖျက်ပြီး
#  ဘာ row မှ မ ကျန်လျှင် — လိုင်း မ ထွက်ပါ (ပုံမှန်) ⇒ ၄.၃ ဖြင့် သက်သေပြပါ
#  restart ပြီး ၁၅ မိနစ် မ ပြည့်သေးလျှင် job မ run သေး — `journalctl -u re-app | grep -i "listening\\|running"` ဖြင့် boot အချိန် စစ်ပါ
```

📌 **ကန့်သတ်ချက် (မဖုံးကွယ်ရ)** — row 0 ဖျက်သည့် run ကို log တွင် မ မြင်ရပါ။
ထို့ကြောင့် “job run ပြီ” ဟု သက်သေပြရန် §၄.၃ (လက်ဖြင့် run) ကို သုံးပါ။

### ၄.၅ instance ၂ ခု ဖွင့်ထားလျှင် — lock စစ်

```bash
grep -E '^(REDIS_URL|SINGLE_INSTANCE)=' .env
redis-cli --scan --pattern 'sched:lock:auditlog-cleanup' | head -3   # tick အတွင်း ရှိနိုင် · မရှိလည်း ပုံမှန်
```

- `REDIS_URL` ရှိ + `SINGLE_INSTANCE` မ ထား → instance တစ်ခုတည်း ဖျက်မည် (မှန်)။
- `SINGLE_INSTANCE=1` → lock ပိတ်; instance ၂ ခု ပြိုင်တူ run နိုင်သည် (DELETE နှစ်ခါ ဖြစ်နိုင်; row တူ မ ကျန်)။

---

## ၅️⃣ ပြန်လည် ရုတ်သိမ်းခြင်း (rollback)

```bash
cd /opt/realestate/server
# ① .env ကို ပြန်
cp -a .env.bak-<ရက်စွဲ-အချိန်> .env && chmod 600 .env
# ② restart
systemctl restart re-app
# ③ တန်ဖိုး ပြန် စစ်
node -e "import('./src/lib/retention.js').then(m=>{console.log(m.auditRetentionDays());process.exit(0)})"
```

- **ဖျက်ပြီးသား row ကို env ပြန်ပြောင်း၍ မ ရနိုင်ပါ** — ပြန်လိုလျှင် §၁ ④ ဖိုင် (သို့) daily DB backup မှ ပြန်ထည့်ပါ။
- Job ကို လုံးဝ ရပ်လိုလျှင် `AUDIT_LOG_RETENTION_DAYS` ကို မ ဖျက်ပါနှင့် (ဖျက်လျှင် 365 ပြန်ဖြစ်သည်) —
  `AUDIT_CLEANUP_FIRST_MS=0` က job ကို မရပ်ပါ။ ရပ်ရန် ကုဒ် ပြင်ရမည် (ဤ runbook တွင် မ ပါ)။

---

## ၆️⃣ Checklist

- [ ] `git -C /opt/realestate log -1` တွင် `6b622ea` (သို့ နောက်ပိုင်း) ရောက်ပြီ
- [ ] `.env.bak-*` သိမ်းပြီ (`chmod 600`)
- [ ] `AUDIT_LOG_RETENTION_DAYS` ထည့်ပြီ (ကာလ ရွေးပြီး) · `grep -c` = **1**
- [ ] `systemctl restart re-app` ပြီး · `is-active` = **active**
- [ ] `/api/health` = **`{"ok":true,...}`**
- [ ] `effective days = <ကိုယ့် ကိန်း>` (§၄.၂)
- [ ] §၄.၃ လက်ဖြင့် run → `deleted rows` ရ · §၁ ③ ပြန်စစ် → **0**
- [ ] ၁၆ မိနစ် စောင့်ပြီး `journalctl -u re-app | grep retention` — ကျရှုံး လိုင်း မ ရှိရ
- [ ] `/privacy` စာမျက်နှာပါ ကာလ စာသားနှင့် `.env` ကိန်း **ကိုက်**သည်
- [ ] instance ၂ ခု ရှိလျှင် `re-app@3002` ပါ restart ပြီ

---

## ၇️⃣ မှတ်ချက်

- **ဤ runbook ကို production တွင် မ run ရသေး** — ဤစာတမ်းသည် အဆင့်လမ်းညွှန် သာ။ ဖြည့်ပြီးသည့်
  checklist ကို ဤဖိုင် အောက်တွင် (သို့) `docs/RISK-REGISTER-2026-12.md` တွင် မှတ်ပါ။
- ဖျက်ခြင်းသည် **table အတွင်း row သာ** — schema · index · အခြား ဇယား မ ထိ။
- `activity_logs` သည် admin မှ ကြည့်သည့် လုပ်ဆောင်ချက် မှတ်တမ်း ဖြစ်သည်။ ကာလ တို ထားလျှင်
  audit စစ်ဆေးမှု (ဘယ်သူ ဘာ လုပ်ခဲ့) ကို ရှာနိုင်သည့် ကာလလည်း တိုသွားမည် — ဥပဒေ/မူဝါဒ လိုအပ်ချက်နှင့် ညှိပါ။
- `property_view_log` (ရက် ၃၀ · `server/src/lib/views.js`) သည် ဤ job နှင့် **မသက်ဆိုင်** — သီးခြား run သည်။
- ဆက်စပ် — `docs/PRIVACY-DATA-REQUESTS.md` (အသုံးပြုသူ ဒေတာ တောင်းခံမှု) · `docs/RISK-REGISTER-2026-12.md` (P2)
