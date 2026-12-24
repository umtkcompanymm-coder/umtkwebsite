#!/usr/bin/env bash
# ============================================================
#  🔑 UMTK — DB password rotate + protected backup credential (R4)
# ------------------------------------------------------------
#  ဘာကြောင့် — `/etc/cron.d/realestate-backup` တွင် DB password ကို URL ထဲ
#  တိုက်ရိုက် ရေးထားသည် (root ဖတ်နိုင်သူ တိုင်း မြင်သည် · `ps`/cron log တွင်လည်း
#  ပေါ်နိုင်)။ ထို့ကြောင့် — password အသစ် ဖန်တီး → `ALTER ROLE` →
#  `/etc/umtk-realestate/backup.pgpass` (root:root 0600) → **PgBouncer `userlist.txt` (640 + reload)**
#  → cron က protected backup runner `/usr/local/sbin/umtk-realestate-backup` ကို ခေါ် →
#  app `.env` URL လဲ → restart → စစ်ဆေး (dump တစ်ချက် · 6432 · password အဟောင်း
#  ငြင်းကြောင်း · health)။ PgBouncer ကို မ ပြင်လျှင် app က `fe_sendauth` ဖြင့် ကျမည်။
#
#  သုံးပုံ — server ပေါ် root ဖြင့်
#    bash deploy/rotate-db-password.sh --dry-run   # ဘာပြောင်းမည် ကြည့်ရန်
#    bash deploy/rotate-db-password.sh             # တကယ် လုပ်
#
#  ပြန်လှည့်ရန် (rollback) — script က .env · cron · PgBouncer userlist
#  မိတ္တူများကို `/root/{env,cron,pgbouncer-userlist}-backup-<stamp>` တွင် သိမ်းထားသည်; password အဟောင်းကို မသိရလျှင်
#  ပြန်လှည့်၍ မရပါ (ထို့ကြောင့် `--keep-old` ဖြင့် မူလ dump/backup စစ်ပြီးမှ လုပ်ပါ)။
#
#  ⚠️ ဤ script ကို run ခြင်းသည် production ကို ထိသည် — မ run မီ
#  `pg_dump` အသစ် တစ်ခု အောင်ကြောင်း စစ်ပါ။
# ============================================================
set -euo pipefail

APP_DIR="${APP_DIR:-/opt/realestate}"
ENV_FILE="$APP_DIR/server/.env"
CRON_FILE="${CRON_FILE:-/etc/cron.d/realestate-backup}"
PGPASS_FILE="${PGPASS_FILE:-${BACKUP_PGPASS_FILE:-/etc/umtk-realestate/backup.pgpass}}"
# A2 PgBouncer — app က 6432 ဖြင့် ချိတ်သဖြင့် userlist ကို မ ပြင်လျှင် password လဲပြီးနောက်
# app ကျမည် (`fe_sendauth: no password supplied`) ⇒ ဤ script က userlist ပါ ပြင်သည်။
PGBOUNCER_USERLIST="${PGBOUNCER_USERLIST:-/etc/pgbouncer/userlist.txt}"
PGBOUNCER_SERVICE="${PGBOUNCER_SERVICE:-pgbouncer}"
PRIMARY_UNIT="${PRIMARY_UNIT:-re-app@3001}"
HEALTH_URL="${HEALTH_URL:-http://127.0.0.1:3001/api/health}"
DRY_RUN=0
for a in "$@"; do
  case "$a" in
    --dry-run) DRY_RUN=1 ;;
    -h|--help) sed -n '2,26p' "$0"; exit 0 ;;
    *) echo "❌ မသိ flag — $a"; exit 2 ;;
  esac
done

[ -f "$ENV_FILE" ] || { echo "❌ $ENV_FILE မ တွေ့ပါ"; exit 2; }
command -v node >/dev/null || { echo "❌ node မ တွေ့ပါ"; exit 2; }

# service unit က DATABASE_URL ကို ကိုယ်တိုင် သတ်မှတ်ထားလျှင် .env လဲ၍ အကျိုး မ ရ
for u in /etc/systemd/system/re-app@.service /etc/systemd/system/"$PRIMARY_UNIT".service.d/*.conf; do
  [ -f "$u" ] || continue
  if grep -qE '^\s*Environment=.*DATABASE_URL=' "$u"; then
    echo "❌ $u တွင် DATABASE_URL ကို ကိုယ်တိုင် သတ်မှတ်ထားသည် — .env လဲ၍ မ ရပါ။ ထို unit ကို အရင် ပြင်ပါ။"
    exit 2
  fi
done

# ---- လက်ရှိ URL မှ user/pass/host/port/db ကို ခွဲ (secret ကို မ print) ----
read -r CUR_URL CUR_USER CUR_PASS CUR_HOST CUR_PORT CUR_DB < <(node -e '
  const fs = require("fs");
  const line = fs.readFileSync(process.argv[1], "utf8").split(/\r?\n/).filter(l => l.startsWith("DATABASE_URL="));
  if (line.length !== 1) { console.error("DATABASE_URL line = " + line.length); process.exit(2); }
  const u = new URL(line[0].slice("DATABASE_URL=".length).trim());
  const dec = s => decodeURIComponent(s || "");
  console.log([u.href, dec(u.username), dec(u.password), u.hostname, u.port || "5432", u.pathname.replace(/^\//, "")].join(" "));
' "$ENV_FILE")

# 32 hex လုံး — pipe (`tr | head`) SIGPIPE ဖြင့် script ကျခြင်းကို ရှောင်ရန် node သုံး
NEW_PASS="$(node -p "require('crypto').randomBytes(16).toString('hex')")"
NEW_URL="$(node -e '
  const u = new URL(process.argv[1]);
  u.password = process.argv[2];
  console.log(u.href);
' "$CUR_URL" "$NEW_PASS")"

echo "== အခြေအနေ =="
echo "  env        — $ENV_FILE"
echo "  DB user    — $CUR_USER @ $CUR_HOST:$CUR_PORT/$CUR_DB"
echo "  cron       — $CRON_FILE ($( [ -f "$CRON_FILE" ] && echo ရှိ || echo မ ရှိ ))"
echo "  pgpass     — $PGPASS_FILE ($( [ -f "$PGPASS_FILE" ] && echo ရှိ || echo မ ရှိ ))"
echo "  pgbouncer  — $PGBOUNCER_USERLIST ($( [ -f "$PGBOUNCER_USERLIST" ] && echo ရှိ || echo မ ရှိ · လျစ်လျူရှုမည် ))"
echo "  password   — ${#NEW_PASS} လုံး အသစ် ဖန်တီးမည် (တန်ဖိုး မ print)"

# ---- ကြိုတင် စစ် (ပြောင်းပြီး တစ်ဝက် တစ်ပြတ် မ ဖြစ်ရ) ----
# password ကို ALTER ပြီးမှ helper မ ရှိသည်ကို တွေ့လျှင် pgbouncer နှင့် .env မကိုက်ဘဲ
# app တစ်ခုလုံး ကျမည် ⇒ ဘာမှ မ ပြောင်းမီ တိုင် စစ်သည်
if [ -f "$PGBOUNCER_USERLIST" ] && [ ! -f "$APP_DIR/deploy/update-pgbouncer-userlist.mjs" ]; then
  echo "❌ $APP_DIR/deploy/update-pgbouncer-userlist.mjs မ တွေ့ — pgbouncer userlist ကို လဲနိုင်မည် မဟုတ်သဖြင့် ရပ်"
  exit 2
fi

if [ "$DRY_RUN" = 1 ]; then
  echo "🔎 --dry-run — ဘာမှ မ ပြောင်း"
  exit 0
fi

STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
cp -a "$ENV_FILE" "/root/env-backup-$STAMP"
echo "💾 .env မိတ္တူ — /root/env-backup-$STAMP"

# ၁။ password အသစ် (လက်ရှိ credential ဖြင့် — role ကိုယ်တိုင် ပြောင်းခွင့် ရှိ)
PGPASSWORD="$CUR_PASS" psql -h "$CUR_HOST" -p "$CUR_PORT" -U "$CUR_USER" -d "$CUR_DB" \
  -v ON_ERROR_STOP=1 -q -c "ALTER ROLE \"$CUR_USER\" PASSWORD '$NEW_PASS'"
echo "✅ ALTER ROLE — password လဲပြီ"

# ၂။ .pgpass (600) — cron/root က password မ ပါဘဲ ချိတ်နိုင်
# ⚠️ append **မဟုတ်** — ဤ user ၏ လိုင်းများသာ လဲပြီး **ကျန် user (ဥပမာ `pitr_backup`
# replication role) ကို မ ဖျက်ရ**။ ယခင် ဗားရှင်းက ဖိုင်တစ်ခုလုံးကို ပြန်ရေးသဖြင့်
# PITR base backup ၏ credential ပါ ပျောက်မည် (2026-12-02 တွင် တွေ့၍ ပြင်)
umask 077
if [ -f "$PGPASS_FILE" ]; then
  awk -F: -v u="$CUR_USER" '(NF >= 5 && $4 != u)' "$PGPASS_FILE" > "$PGPASS_FILE.new"
else
  : > "$PGPASS_FILE.new"
fi
printf '%s:%s:%s:%s:%s\nlocalhost:%s:%s:%s:%s\n' \
  "$CUR_HOST" "$CUR_PORT" "$CUR_DB" "$CUR_USER" "$NEW_PASS" \
  "$CUR_PORT" "$CUR_DB" "$CUR_USER" "$NEW_PASS" >> "$PGPASS_FILE.new"
mv "$PGPASS_FILE.new" "$PGPASS_FILE"
chmod 600 "$PGPASS_FILE"; chown root:root "$PGPASS_FILE"
echo "✅ $PGPASS_FILE — mode 600"

# ၂-ခ။ PgBouncer userlist (auth_file) — မ ပြင်လျှင် app က 6432 မှ မ ဝင်နိုင်
if [ -f "$PGBOUNCER_USERLIST" ]; then
  cp -a "$PGBOUNCER_USERLIST" "/root/pgbouncer-userlist-backup-$STAMP"
  node "$APP_DIR/deploy/update-pgbouncer-userlist.mjs" "$PGBOUNCER_USERLIST" "$CUR_USER" "$NEW_PASS"
  chown postgres:postgres "$PGBOUNCER_USERLIST" 2>/dev/null || true
  chmod 640 "$PGBOUNCER_USERLIST"
  systemctl reload "$PGBOUNCER_SERVICE" 2>/dev/null || systemctl restart "$PGBOUNCER_SERVICE"
  echo "✅ $PGBOUNCER_USERLIST — လဲပြီ + $PGBOUNCER_SERVICE reload · မိတ္တူ /root/pgbouncer-userlist-backup-$STAMP"
else
  echo "⚠ $PGBOUNCER_USERLIST မ ရှိ — PgBouncer မ သုံးလျှင် လျစ်လျူရှုနိုင်"
fi

# ၃။ .env URL လဲ (URL-encode ပြီးသား ဖြစ်သည်)
node -e '
  const fs = require("fs");
  const p = process.argv[1], url = process.argv[2];
  const lines = fs.readFileSync(p, "utf8").split("\n");
  let n = 0;
  const out = lines.map(l => { if (l.startsWith("DATABASE_URL=")) { n++; return "DATABASE_URL=" + url; } return l; });
  if (n !== 1) { console.error("DATABASE_URL line = " + n); process.exit(2); }
  fs.writeFileSync(p, out.join("\n"));
' "$ENV_FILE" "$NEW_URL"
echo "✅ .env — DATABASE_URL လဲပြီ"

# ၄။ cron — password မ ပါဘဲ protected backup runner ဖြင့်
if [ -f "$CRON_FILE" ]; then
  cp -a "$CRON_FILE" "/root/cron-backup-$STAMP"
  cat > "$CRON_FILE" <<CRON
# UMTK Real Estate — daily DB dump + uploads copy (keep 14 days)
# DB password ကို ဤ cron ဖိုင်/command line တွင် မ ရေးရ — root-only credential file မှ ဖတ်သည်။
# တည်ဆောက်သူ — deploy/rotate-db-password.sh
SHELL=/bin/bash
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
MAILTO=""
30 2 * * * root /usr/local/sbin/umtk-realestate-backup
CRON
  chown root:root "$CRON_FILE"
  chmod 644 "$CRON_FILE"
  echo "✅ $CRON_FILE — password ဖယ်ပြီး protected backup runner သုံး"
else
  echo "⚠ $CRON_FILE မ ရှိပါ — cron ကို မ ပြင်"
fi

# ၅။ restart + health
# ⚠️ instance ၂ (`re-app@3002`) က `.env` ကို process စတင် ချိန်တွင်သာ ဖတ်သည် ⇒ မ restart လျှင်
# password အဟောင်းဖြင့် ဆက် ချိတ်၍ `SASL authentication failed` ဖြစ်သည် (2026-12-02 တွင် တကယ် မိ)။
# ထို့ကြောင့် main unit နှင့် တွဲဖက် `re-app@*` instance အားလုံးကို restart လုပ်သည်။
for u in $(systemctl list-units --plain --no-legend 're-app@*.service' 2>/dev/null | awk '{print $1}'); do
  echo "   ↻ instance — $u"
  systemctl restart "$u" || echo "⚠ $u restart မ အောင်"
done
if systemctl cat "$PRIMARY_UNIT" >/dev/null 2>&1; then
  echo "   ↻ primary — $PRIMARY_UNIT"
  systemctl restart "$PRIMARY_UNIT" || echo "⚠ $PRIMARY_UNIT restart မ အောင်"
fi
ok=0
for _ in $(seq 1 60); do
  if curl -fsS --max-time 3 "$HEALTH_URL" >/dev/null 2>&1; then ok=1; break; fi
  sleep 2
done
if [ "$ok" != 1 ]; then
  echo "❌ health မ ရ — /root/env-backup-$STAMP ဖြင့် ပြန်လှည့်ပါ"
  journalctl -u "$PRIMARY_UNIT" -n 30 --no-pager | tail -30
  exit 1
fi
echo "✅ health 200 — $(curl -fsS "$HEALTH_URL" | head -c 120)"

# ၆။ စစ်ဆေး — .pgpass ဖြင့် dump · password အဟောင်း ငြင်းကြောင်း
TMP_DUMP="/tmp/pgpass-check-$$.dump"
if PGPASSFILE="$PGPASS_FILE" pg_dump -h "$CUR_HOST" -p "$CUR_PORT" -U "$CUR_USER" -d "$CUR_DB" -F c -f "$TMP_DUMP"; then
  echo "✅ .pgpass ဖြင့် pg_dump အောင် — $(stat -c '%s' "$TMP_DUMP") bytes"
  rm -f "$TMP_DUMP"
else
  echo "❌ .pgpass ဖြင့် pg_dump မ အောင်"; exit 1
fi
if PGPASSWORD="$CUR_PASS" psql -h "$CUR_HOST" -p "$CUR_PORT" -U "$CUR_USER" -d "$CUR_DB" -tAc 'select 1' >/dev/null 2>&1; then
  echo "⚠ password အဟောင်း ဖြင့် တိုင် ချိတ်နိုင်နေသည် — ထပ် စစ်ပါ"
else
  echo "✅ password အဟောင်း ငြင်းပြီ (စစ်ပြီး)"
fi
if [ -f "$PGBOUNCER_USERLIST" ] && PGPASSWORD="$NEW_PASS" psql -h 127.0.0.1 -p 6432 -U "$CUR_USER" -d "$CUR_DB" -w -tAc 'select 1' >/dev/null 2>&1; then
  echo "✅ PgBouncer 6432 — password အသစ် ဖြင့် ချိတ်ရ"
elif [ -f "$PGBOUNCER_USERLIST" ]; then
  echo "⚠ PgBouncer 6432 — စစ် မ ရ (userlist/reload ကို စစ်ပါ)"
fi

echo "🎉 R4 ပြီး — .env မိတ္တူ /root/env-backup-$STAMP · cron မိတ္တူ /root/cron-backup-$STAMP"
