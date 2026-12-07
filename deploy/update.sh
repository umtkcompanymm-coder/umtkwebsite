#!/usr/bin/env bash
# ============================================================
# UMTK Real Estate — server-side update (z.com Cloud VPS)
#
# 1) Local (Windows) — bundle ဆောက်ပြီး server သို့ ပို့ပါ:
#      git bundle create app-update.bundle master
#      scp app-update.bundle root@118.27.151.191:/root/
# 2) Server (root) တွင်:
#      bash /root/update.sh
#    (bundle နေရာ မတူလျှင်:  bash /root/update.sh /root/some-other.bundle)
#
# ဒေတာ (DB + server/uploads) ကို မထိပါ — code သာပြောင်းသည်။
#
# 🛟 Pre-deploy backup (restore point) — code မ ပြောင်းမီ အလိုအလျောက်:
#    · DB dump (pg_dump -F c)   · uploads snapshot (rsync --link-dest)
#    · meta + index  →  $BACKUP_ROOT/deploy/# deploy ကျရှုံးရင် / ပြဿနာ တက်ရင် **ခလုတ်တစ်ချက်** ပြန်တင်ရန်:
#      bash /root/rollback.sh --with-db --yes      (Windows: deploy/rollback-zcom.bat)
#    Env: PRE_DEPLOY_KEEP (default 2) · SKIP_PRE_DEPLOY_BACKUP=1 (emergency)
# ============================================================
set -euo pipefail

BUNDLE="${1:-/root/app-update.bundle}"
APP_DIR="${APP_DIR:-/opt/realestate}"
BACKUP_ROOT="${BACKUP_ROOT:-/opt/realestate-backups}"
PRE_DEPLOY_KEEP="${PRE_DEPLOY_KEEP:-2}"
SNAP_ID=""

# deploy ရလဒ်ကို events.tsv သို့ မှတ် (rollback-zcom.py က ဤ မှတ်တမ်းကို ဖတ်သည်)
record_event() {
  local dir="$BACKUP_ROOT/deploy"
  [[ -d "$dir" ]] || return 0
  [[ -s "$dir/events.tsv" ]] || printf 'at_utc\tkind\tid\tresult\tdetail\n' > "$dir/events.tsv"
  printf '%s\t%s\t%s\t%s\t%s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$1" "$2" "$3" \
    "$(printf '%s' "${4:-}" | tr '\n\t' '  ' | cut -c1-200)" >> "$dir/events.tsv" || true
}
# ကျရှုံးလျှင် အလိုအလျောက် မှတ်တမ်း (rollback လုပ်ရန် လမ်းညွှန်လည်း ပြသည်)
trap 'rc=$?; if [[ $rc -ne 0 && -n "${SNAP_ID:-}" ]]; then record_event deploy "$SNAP_ID" failed "exit=$rc at line $LINENO"; fi' EXIT

if [[ $EUID -ne 0 ]]; then echo "❌ run as root:  sudo bash /root/update.sh"; exit 1; fi
if [[ ! -f "$BUNDLE" ]]; then
  echo "❌ bundle not found: $BUNDLE"
  echo "   → local: git bundle create app-update.bundle master && scp app-update.bundle root@<IP>:/root/"
  exit 1
fi
if [[ ! -d "$APP_DIR/.git" ]]; then echo "❌ $APP_DIR is not a git repo — install first via setup.sh"; exit 1; fi

cd "$APP_DIR"
# bundle ရဲ့ commit hash ကို ကြိုတင် မှတ်သည် — pull/reset ပြီးနောက် server HEAD နှင့် ကိုက်ညီကြောင်း စစ်ရန်
# branch နာမည်: **master** (repo တွင် ကျန်ရှိသည့် တစ်ခုတည်းသော branch) —
# အဟောင်း bundle (main) များနှင့် လိုက်လျောညီထွေရန် main ကိုပါ လက်ခံသည် (transition period)။
# (သတိ: ဟောင်းသော git များတွင် `list-heads <bundle> <ref>` (refname filter) မရ — အကုန်ထုတ်ပြီး awk ဖြင့် ရွေးသည်)
BUNDLE_REF=$(git bundle list-heads "$BUNDLE" | awk '$2 == "refs/heads/master" {print $2; exit} $2 == "refs/heads/main" {alt = $2} END {if (alt) print alt}')
BUNDLE_COMMIT=$(git bundle list-heads "$BUNDLE" | awk -v ref="$BUNDLE_REF" '$2 == ref {print $1}')
if [[ -z "$BUNDLE_REF" || -z "$BUNDLE_COMMIT" ]]; then
  echo "❌ bundle ထဲတွင် master (သို့) main branch မတွေ့ပါ — bundle မှားနေသည်"
  exit 1
fi
echo "   bundle ${BUNDLE_REF#refs/heads/} → $BUNDLE_COMMIT"

# ---------- 1/6 restore point (pre-deploy backup) ----------
# ⚠️ code မ ပြောင်းမီ ယခု အခြေအနေကို သိမ်းသည် — deploy ကျရှုံးလျှင်
#    bash /root/rollback.sh --with-db        ဖြင့် ခလုတ်တစ်ချက် ပြန်တင်နိုင်သည်။
#    DB dump မရလျှင် deploy ကို ရပ်သည် (fail-closed — backup မရှိဘဲ မ deploy)
PREV_COMMIT="$(git -C "$APP_DIR" rev-parse HEAD 2>/dev/null || echo '')"
echo "==> 1/7 restore point (pre-deploy backup)"
if [[ "${SKIP_PRE_DEPLOY_BACKUP:-0}" == "1" ]]; then
  echo "   ⚠️  SKIP_PRE_DEPLOY_BACKUP=1 — backup မယူဘဲ ဆက်လုပ်သည် (rollback လုပ်ရင် DB ပြန်တင် မရနိုင်)"
else
  SNAP_LIB="$(dirname "$0")/deploy-snapshot.sh"
  [[ -f "$SNAP_LIB" ]] || SNAP_LIB="$APP_DIR/deploy/deploy-snapshot.sh"
  if [[ ! -f "$SNAP_LIB" ]]; then
    echo "❌ deploy-snapshot.sh မတွေ့ပါ — deploy ရပ်လိုက်သည် (local မှာ deploy/rollback-zcom.bat ကို refresh run ပါ)"
    exit 1
  fi
  if ! SNAP_DIR="$(KEEP="$PRE_DEPLOY_KEEP" bash "$SNAP_LIB" --kind deploy \
        --prev-commit "$PREV_COMMIT" --new-commit "$BUNDLE_COMMIT" \
        --note "deploy ${BUNDLE_COMMIT:0:7}")"; then
    echo "❌ restore point မယူနိုင်ပါ — deploy ရပ်လိုက်သည် (SKIP_PRE_DEPLOY_BACKUP=1 ဖြင့် သာ ကျော်နိုင်)"
    exit 1
  fi
  SNAP_ID="$(basename "${SNAP_DIR:-}")"
  echo "   → rollback လုပ်ရန်:  bash /root/rollback.sh --with-db --yes"
fi

echo "==> 2/7 pull updates from bundle"
# Server က deploy target သာဖြစ်သည် — ပေါ်မှာ ကိုယ်တိုင်ပြင်ထားသော local changes (ဥပမာ npm install က
# ထုတ်ပေးသော package-lock.json အပြောင်းအလဲ) ရှိနေလျှင် merge က abort ဖြစ်တတ်သည် —
# bundle ကို source of truth အဖြစ် အမြဲ ဆွဲရန် working tree ကို အရင် သန့်စင်သည်
if ! git diff --quiet && git diff --stat | head -1; then
  echo "   → working tree မှာ local changes ရှိနေသည် — ရှင်းပြီး merge ဆက်လုပ်သည် (bundle က source of truth)"
  git checkout -- .
fi
# untracked ဖိုင် (ဥပမာ client build ကြွင်းကျန်မှု) ကလည်း pull ကို အနှောင့်အယှက် ပေးနိုင်သည် — ဖျက်သည်
if [[ -n "$(git status --porcelain --untracked-files=all)" ]]; then
  echo "   → untracked files ရှိသည် — ရှင်းပြီး ဆက်လုပ်သည်"
  git clean -fd
fi
git fetch "$BUNDLE" "$BUNDLE_REF"

# ⚠️ server HEAD သည် bundle commit ၏ မျိုးဆက် မဟုတ်တော့လျှင် (local history rewrite /
#    branch unification / အဟောင်း bundle ဖြင့် တင်ခဲ့သော server) `git merge` သည်
#    "fatal: refusing to merge unrelated histories" ဖြင့် ကျသည်။
#    Server သည် deploy target သာဖြစ်သဖြင့် ထိုအခါ bundle commit သို့ အတိအကျ reset လုပ်သည်
#    (ဟောင်း HEAD ကို predeploy-* tag ဖြင့် မှတ်ထား — rollback.sh အတွက် နောက်ဆုံး အရန်လမ်း)။
#    `if !` ဖြစ်ရသည် — set -e ရှိသည်။
if ! MERGE_ERR="$(git merge --ff-only FETCH_HEAD 2>&1)"; then
  echo "   ⚠️ fast-forward မရပါ: $MERGE_ERR"
  OLD_HEAD="$(git rev-parse HEAD)"
  git tag -f "predeploy-$(date -u +%Y%m%dT%H%M%SZ)" "$OLD_HEAD" >/dev/null 2>&1 || true
  echo "   → history ကွဲနေသည် — bundle commit ($BUNDLE_COMMIT) သို့ reset လုပ်သည် (ဟောင်း HEAD = ${OLD_HEAD:0:7})"
  git reset --hard FETCH_HEAD
fi

# pull ပြီးနောက် — server HEAD သည် bundle ထဲက commit နှင့် အတိအကျ တူရမည် (deploy မှား ကာကွယ်)
if [[ "$(git rev-parse HEAD)" != "$BUNDLE_COMMIT" ]]; then
  echo "❌ server HEAD ($(git rev-parse HEAD)) ≠ bundle ${BUNDLE_REF#refs/heads/} ($BUNDLE_COMMIT) — update ရပ်သည်"
  exit 1
fi
echo "   ✓ server HEAD = $BUNDLE_COMMIT (bundle နှင့် ကိုက်ညီ)"

echo "==> 3/7 server dependencies"
# repo root — shared/ မှ import သုံးသော zod (client build rollup + server runtime ESM resolution နှစ်ခုလုံး)
# shared/schemas.js → 'zod' ကို repo-root node_modules မှ ရှာသည် — မinstall လျှင် build ကျ + server boot ကျမည်
cd "$APP_DIR"
npm install --no-audit --no-fund 2>&1 | tail -2
cd server
npm install --no-audit --no-fund 2>&1 | tail -3
# headless Chromium (PDF) system deps — deploy ကြောင့် Chrome အသစ်ကျလာလျှင်
# libavahi-common.so.3 ကဲ့သို့ library မရှိ၍ PDF export ပျက်ခြင်း မဖြစ်စေရန် (idempotent)
bash "$APP_DIR/deploy/install-chrome-deps.sh" || echo "⚠️  Chrome deps install မအောင် — PDF export ကျရှုံးနိုင်သည်"

echo "==> 4/7 database schema (idempotent — admin/settings မထိပါ)"
npm run setup 2>&1 | tail -2

echo "==> 5/7 client build"
cd "$APP_DIR/client"
npm install --no-audit --no-fund 2>&1 | tail -2
# build ကျပါက အကြောင်းရင်း (error message အပြည့်အစုံ) မြင်ရန် — tail -30 (tail -3 က stack trace အဆုံးပိုင်းသာ ပြသည်)
npm run build 2>&1 | tail -30

echo "==> 6/7 database migrations (pending only — idempotent)"
# 🗄 **ကုဒ် အသစ်များ restart မတိုင်မီ** migration အားလုံး run ရမည် —
#   schema.sql တွင် ထည့်ထားသော column အသစ် (ဥပမာ users.otp_attempts · 2026-11-13) သည်
#   `npm run setup` (src/setup.js) ဖြင့် **လက်ရှိ DB သို့ မ ရောက်**သဖြင့် ကုဒ်အသစ်က ထို column ကို
#   ဖတ်/ရေးလျှင် 500 ဖြစ်ခဲ့သည်။ migration (src/migrations/NNN_*) ကသာ တကယ့် အလုပ်လုပ်သော လမ်း။
# ⚠️ set -e ရှိသဖြင့် migration ကျလျှင် **restart မ လုပ်** — ကုဒ်ဟောင်း + DB ဟောင်း အတိုင်း
#    site ဆက် အလုပ်လုပ်နေမည် (တစ်ဝက် တစ်ပြတ် မ ဖြစ်စေရ)။
cd "$APP_DIR/server"
npm run migrate 2>&1 | tail -20

# 🗂 **instance ၂ (re-app@3002) ၏ ReadWritePaths ဖိုဒါများ** — `server/tmp` · `server/backups` သည်
#   git တွင် မ ပါသော (empty) ဖိုဒါ ဖြစ်သဖြင့် deploy ၏ reset/clean ကြောင့် ပျောက်နိုင်သည်။
#   ပျောက်လျှင် systemd က `Failed to set up mount namespacing: … No such file or directory`
#   (status=226/NAMESPACE) ဖြင့် **instance ၂ မ တက်** — 2026-12-02 တွင် တကယ် ဖြစ်ခဲ့သည်။
#   ⇒ restart မတိုင်မီ idempotent ဖန်တီး (ပိုင်ရှင် re-app — app က ဤနေရာ ရေးသည်)။
mkdir -p "$APP_DIR/server/tmp" "$APP_DIR/server/backups"
chown re-app:re-app "$APP_DIR/server/tmp" "$APP_DIR/server/backups" 2>/dev/null || true

echo "==> 7/7 restart app"
# 🔁 Update တိုင်း app ကို **တကယ်** restart ဖြစ်ရမည် — restart ကျလျှင် `set -e` က deploy ကို
#   7/7 တွင် abort စေသည် (site က ကုဒ်အောင်း အတိုင်း ကျန် — တစ်ဝက် တစ်ပြတ် မ ဖြစ်စေရ)။
# 🔐 2026-10-29 — app သည် root မဟုတ်ဘဲ dedicated user `re-app` အောက်တွင် **systemd**
#   (`re-app.service`) ဖြင့် run သည်။
# 🧹 2026-11-20 — **PM2 ကို host မှ လုံးဝ ဖျက်ပြီး** (pm2-root/pm2-re-app unit · /root/.pm2 ·
#   global `pm2` package) သဖြင့် **pm2 fallback branch ကို ဖယ်လိုက်သည်** — unit မ ရှိလျှင်
#   pm2 ဖြင့် တိတ်တဆိတ် ဆက်မလုပ်ဘဲ **fail-closed ရပ်သည်** (host တိုင်းတွင် setup.sh က
#   unit ကို ဖန်တီးသည်; ထို branch က 2026-10-29 မတိုင်မီ pm2-only install များအတွက်သာ ဖြစ်ခဲ့သည်)။
# ⚠️ `systemctl list-unit-files | grep -q` ကို **မသုံးရ** — `set -o pipefail` ရှိသဖြင့် grep က
#   အစောင့်ထွက်သည်နှင့် systemctl သည် SIGPIPE ရ၍ pipeline status ≠ 0 ဖြစ်သည်။
#   `systemctl cat` က pipe မလိုဘဲ unit ရှိ/မရှိ စစ်နိုင်သည် (pipefail နှင့် လုံခြုံသည်)။
if ! systemctl cat re-app >/dev/null 2>&1; then
  echo "❌ re-app.service မ ရှိ — deploy ရပ် (2026-11-20 တွင် PM2 fallback ကို ဖယ်ပြီး)"
  echo "   → /etc/systemd/system/re-app.service ကို ပြန်တပ် (deploy/setup.sh) ပြီးမှ deploy ပြန်လုပ်"
  exit 1
fi
if ! systemctl restart re-app; then
  echo "   ⚠️ systemctl restart မအောင် — start ဖြင့် ပြန်စမ်းသည်"
  systemctl start re-app
fi

# restart ပြီးနောက် တကယ် အလုပ်လုပ်မလုပ် စစ်သည် (port 3001 · /api/health) —
# "restart ပြီး" ဆိုရုံနှင့် မပြီး: .env မှား/lock ပြဿနာကြောင့် process တက်၍ ချက်ချင်း သေနိုင်သည်
HEALTH_OK=0
for _i in $(seq 1 30); do
  if curl -fsS --max-time 3 http://127.0.0.1:3001/api/health >/dev/null 2>&1; then HEALTH_OK=1; break; fi
  sleep 2
done
if [[ "$HEALTH_OK" -ne 1 ]]; then
  echo "❌ app restart ပြီးနောက် health မရ — အမှား အသေးစိတ်:"
  journalctl -u re-app -n 40 --no-pager 2>/dev/null || true
  echo "   → ဒေတာ မထိပါ · ကုဒ် ပြန်တင်ရန်: bash /root/rollback.sh --with-db --yes"
  exit 1
fi
echo "   ✓ app online — health OK (restart ပြီးပါပြီ)"

# 🧪 post-deploy smoke — health သာမက **လူ မြင်ရသည့် လမ်း ၇ ခု** ကို တကယ် ဆွဲပြီး စစ်သည်
#  (health 200 ဖြစ်သော်လည်း SPA shell / public API / sitemap / media လမ်း ကျနေနိုင်သည် —
#   D-3 · runbook တွင် လက်ဖြင့် စစ်ခဲ့ရသည်ကို အလိုအလျောက် ပြောင်း)
# ⚠️ `set -e` ရှိသဖြင့် curl ကျလျှင် script ကိုယ်တိုင် ရပ်မည် — `|| true` ဖြင့်
#    status (000) ကို ဖမ်းပြီး smoke ကျလျှင် အောက်တွင် ရှင်းရှင်းလင်းလင်း ရပ်သည်။
# ⚠️ SITE_URL ကို https ဖြင့် ပို့သည် (nginx + TLS လမ်းပါ စစ်ရန်) — DNS/TLS ကျလျှင် 000 ဖြစ်မည်။
SITE_URL="${SITE_URL:-https://umtkrealestate.com}"
# status သာမက body marker ပါ စစ်သည် — nginx error page (200 ဖြင့် ပြန်သည့် ကဲ့သို့) ကို မ လွတ်စေရ
smoke_check() { # path · expected HTTP · body marker (""=မစစ်) · label
  local path="$1" expect="$2" marker="${3:-}" label="$4"
  local code body_file="/tmp/.umtk-smoke.$$"
  code="$(curl -sS -m 10 -o "$body_file" -w '%{http_code}' "$SITE_URL$path" 2>/dev/null || true)"
  code="${code:-000}"
  local ok=1
  [[ "$code" == "$expect" ]] || ok=0
  if [[ "$ok" -eq 1 && -n "$marker" ]] && ! grep -qF -- "$marker" "$body_file" 2>/dev/null; then ok=0; fi
  rm -f "$body_file"
  if [[ "$ok" -eq 1 ]]; then
    echo "   ✓ smoke $label ($path) = $code${marker:+ + body '$marker'}"
  else
    echo "   ❌ smoke $label ($path) = HTTP $code (expect $expect${marker:+ · body '$marker'})"
    smoke_fail="$smoke_fail $label:$code"
  fi
}
smoke_fail=""
# ၁–၃ SPA shell — markup မပါလျှင် (nginx error/blank) ကျ
smoke_check "/"      "200" 'id="root"' "home"
smoke_check "/login" "200" 'id="root"' "login shell"
# ⚠️ admin app ၏ တကယ့် route က **`/app`** ဖြစ်သည် (`client/src/App.jsx` — `RequireAuth`); `/admin` သည်
#    route မ ရှိပါ (SPA fallback က shell ပြန်သဖြင့် 200 ဖြစ်နေမည် — ထို အတွက် မ စစ်တော့).
# ⚠️ `/app` ၏ "login သို့ ပြန်ညွှန်" က **client-side** (React Router `<Navigate to="/login">`) ဖြစ်သဖြင့်
#    HTTP ဖြင့် တိုက်ရိုက် မ တိုင်းနိုင် — redirect ၏ အခြေခံ input (/api/auth/me user:null) နှင့်
#    admin shell ကို စစ်သည် (shell မ ရလျှင် browser တွင် redirect ပင် မ ဖြစ်နိုင်).
smoke_check "/app"         "200" 'id="root"'   "admin shell (/app)"
smoke_check "/api/auth/me" "200" '"user":null' "auth guard (anonymous)"
smoke_check "/api/public/properties?per_page=1" "200" "" "public listing"
# SEO — sitemap က DB (properties) ကို ဖတ်သဖြင့် DB ကျလျှင် 500 ဖြစ်မည် (deploy တွင် သိကောင်းသည်)
smoke_check "/sitemap.xml" "200" '<urlset' "sitemap"
# 🖼 media (public upload) routing — ဖိုင် မ ရှိသော နာမည်ဖြင့် စစ်သည်: 404 = nginx→Node လမ်း အသက်ရှိပြီး
#    (502/500/HTML မဟုတ်) · 200 မ ဖြစ်နိုင်ရခြင်း — `server/src/index.js` တွင် SPA fallback က
#    `/^\/(?!api\/|uploads\/).*/` ဖြစ်သဖြင့် `/uploads/*` ကို shell (200) အဖြစ် မ ဖမ်းပါ;
#    `express.static(UPLOAD_DIR)` က ဖိုင် မ ရှိလျှင် next() ⇒ Express default **404** ပြန်သည်.
smoke_check "/uploads/photo/__smoke_missing__.webp" "404" "" "media routing"
if [[ -n "$smoke_fail" ]]; then
  echo "❌ post-deploy smoke ကျ (${smoke_fail# }) — rollback လုပ်ရန်:"
  echo "   bash /root/rollback.sh --with-db --yes   (restore point: ${SNAP_ID:-—})"
  exit 1
fi

[[ -n "$SNAP_ID" ]] && record_event deploy "$SNAP_ID" ok "HEAD=$(git -C "$APP_DIR" rev-parse --short HEAD) health=ok smoke=ok"

echo
echo "✅ Update complete — https://umtkrealestate.com"
echo "   Server code : $(git -C "$APP_DIR" rev-parse --short HEAD) ($(git -C "$APP_DIR" log -1 --format='%s' | cut -c1-60))"
echo "   Logs:  journalctl -u re-app -f"
echo "   Rollback:  bash /root/rollback.sh --with-db --yes   (restore point: ${SNAP_ID:-—})"
