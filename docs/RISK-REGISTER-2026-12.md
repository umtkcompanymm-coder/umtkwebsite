# 📊 Risk Register — 2026-12-10 (code/config အခြေခံ)

> Risk Analyst အမြင် — code နှင့် config ကို ကြည့်၍ ရေးထားသည်။ **ဥပဒေ အတည်ပြု သုံးသပ်ချက် မဟုတ်ပါ။**
> ဤဇယားသည် လုပ်ငန်း အန္တရာယ် စာရင်း ဖြစ်သည် — code မဟုတ်။ ကုဒ် ပြောင်းလဲရင် changelog ထဲ မှတ်ပါ။
>
> Priority = Impact × Effort (P0 = အရေးအကြီးဆုံး)

| # | အန္တရာယ် | Priority | ကုဒ်/အထောက်အထား | အခြေအနေ (2026-12-10) | ကျန်သည့် လုပ်ဆောင်ချက် |
|---|---|---|---|---|---|
| 1 | Production backup → restore အောင်မြင်မှု အတည်ပြု မရသေး | **P0** | `deploy/pitr-restore-drill.sh` · `docs/RUNBOOK-PITR.md` §၄ · `deploy/offsite-db-dump.sh` | script/doc ရှိသည် — **production တွင် မ run ရသေး** | drill တစ်ကြိမ် run ပြီး ရလဒ် (in_recovery · sentinel · exit) မှတ်တမ်းတင်ရန် |
| 2 | Admin အကောင့်/secret ပေါက်ကြားလျှင် data leak + reset | **P1** | `middleware/auth.js` (`requireStrongSecret`) · `lib/secretCrypto.js` (AES-256-GCM · fail-closed) · `lib/totp.js` · `routes/backup.js` reset scope | ကာကွယ်မှု ရှိသည် (csheen fail-fast · CSRF · rate limit · TOTP) | superadmin အားလုံး TOTP ဖွင့်ထားမှု စစ်ရန် · secret rotation ရက်ချိန်း |
| 3 | Privacy notice / data-rights လုပ်ငန်းစဉ် မရှိ | **P1 → ကုဒ် ပိုင်း ပိတ်ပြီး** | `/privacy` (`client/src/pages/public/SitePrivacy.jsx`) · footer လင့် + Admin ဖွင့်/ပိတ် (`privacy_page_on`) · sitemap · `docs/PRIVACY-DATA-REQUESTS.md` | စာမျက်နှာ + runbook + toggle ရှိပြီ (live စမ်းပြီး) | ဥပဒေအကြံပေး အတည်ပြုချက် · တောင်းဆိုမှု လက်ခံမည့် ပုဂ္ဂိုလ် သတ်မှတ်ရန် |
| 4 | Cookie consent မရှိ | **P3 → ပိတ်** | `lib/cookies.js` — cookie ၂ ခုသာ (session · CSRF) · tracking မရှိ | လိုအပ်သော cookie သာ ဖြစ်သဖြင့် banner မလို — `/privacy` တွင် ရှင်းပြထားသည် | နောက် ပတ် analytics/ကြော်ငြာ cookie ထည့်လျှင် consent ပြန်စစ်ရန် |
| 5 | ပြင်ပ uptime monitor မပြည့်စုံနိုင် | **P1** | `deploy/umtk-watchdog.sh` (self-monitor သာ · script ထိပ် မှတ်ချက်) · `deploy/check-external-monitor.sh` | script ရှိသည် — အကောင့်/URL ကို မစစ်နိုင်ခဲ့ | UptimeRobot (သို့) ပြင်ပ monitor တပ်ပြီး alert လမ်းကြောင်း စမ်းရန် |
| 6 | Backup ဖိုင် (PII ပါ) cloud account ပေါ် မှီခို | **P2** | `routes/backup.js` `create-download`/`create-cloud` · `lib/cloudBackup.js` · `lib/zipPassword.js` | ZIP စကားဝှက် ကာကွယ်မှု ရှိသည် (admin password) · **2026-12-10 — password မရလျှင် စာဝှက် မ လုပ်နိုင်ကြောင်း log warning ထည့်ပြီး** (တိတ်တဆိတ် မ ဖြတ်ရ) | cloud အကောင့် MFA · key rotation · access ကန့်သတ်ရန် · production တွင် password ရှိကြောင်း စစ်ရန် |
| 7 | မှတ်တမ်း retention မရှင်း | **P2 → ပိတ်ပြီး** | **ဤ commit** — `server/src/lib/retention.js` (`AUDIT_LOG_RETENTION_DAYS` default 365) · view log ၃၀ ရက် (`lib/views.js`) | job ရှိပြီ · အဆင့်လမ်းညွှန် — `docs/RUNBOOK-AUDIT-LOG-RETENTION.md` | production တွင် `AUDIT_LOG_RETENTION_DAYS` သတ်မှတ်ပြီး restart ရန် (runbook §၂–§၆) |
| 8 | Single server/DB dependency (HA မရှိ) | **P2** | `deploy/` — 2-instance script ရှိသည် (`enable-instance2.sh` · `two-instance-check.sh`) | အခြေခံ ရှိသည် — architecture အတည်ပြု မရ | DB failover · off-site replica စသည့် ဆုံးဖြတ်ချက် |
| 9 | Disk ပြည့်ခြင်း | **P2** | `umtk-watchdog.sh` disk check (85/92%) · backup keep limit | စစ်ချက် ရှိသည် | production disk အခြေအနေ စစ်ရန် |
| 10 | Accessibility ကျန်ချက် (screen reader အစစ် · 200% zoom) | **P3** | `client/src` P0/P1/P2 ပြင်ပြီး (စာမျက်နှာ ၈ ခု axe violation 0) | code ပြင်ပြီး — NVDA/VoiceOver မ စစ်ရသေး | screen reader ဖြင့် လက်တွေ့ စမ်းရန် |
| 11 | Admin/အသုံးပြုသူ MFA coverage မစစ်ရသေး | **P1** | `routes/admin/users.js` `/otp-channel-audit` · `lib/otpChannels.js` (`auditOtpChannels`) · `routes/auth/totp.js` | tool ရှိပြီ (at-risk account စာရင်း) — production တွင် မ run ရသေး | Admin → Users → OTP channel audit ကို run ပြီး admin/superadmin အားလုံး TOTP သို့ Telegram ချိတ်ရန် |

## ဤ repo တွင် မ ပြင်နိုင်သော အချက် (ကိုယ်တိုင် လုပ်ရမည်)

1. Production restore drill (DB ခွင့်ပြုချက် + maintenance window လိုသည်)
2. UptimeRobot/ပြင်ပ monitor အကောင့် ဖွင့်ခြင်း
3. Privacy notice ၏ ဥပဒေအကြံပေး အတည်ပြုချက်
4. Cloud (Telegram/MEGA) အကောင့် MFA/access limit
5. NVDA/VoiceOver ဖြင့် လက်တွေ့ စစ်ဆေးခြင်း
6. MFA audit run (production data လိုသည် — `otp-channel-audit`)
7. Disk usage · last backup age ကို production တွင် စစ်ခြင်း
