#!/usr/bin/env bash
# ============================================================
#  📡 UMTK — R1 ပြင်ပ uptime monitor စစ်ဆေးမှု (UptimeRobot API v2)
# ------------------------------------------------------------
#  ပြည်တွင်း watchdog (`umtk-watchdog`) က host သေ / ကွန်ရက် ပြတ်လျှင် မ ပို့နိုင် —
#  ထို အခြေအနက်ကို ပြင်ပ က သတိပေးရမည်။ ဤ script က **monitor တကယ် ရှိ/run နေ**
#  ကို API ဖြင့် စစ်သည် (`/docs/RUNBOOK-P0.md §၂.၂` အဆင့်များ လုပ်ပြီးမှ run)။
#
#  API key ထည့်ရန် (root · 0600) —
#    printf 'UPTIMEROBOT_API_KEY=%s\n' '<read-only key>' >> /etc/umtk-alert.env
#    (UptimeRobot → My Settings → API Settings → Read-Only API Key)
#
#  သုံးပုံ — bash deploy/check-external-monitor.sh [--json]
#  exit — 0 = monitor ၂ ခုလုံး ရှိ၍ up (သို့ status 2 = paused/not checked)
#         1 = ကျ/မ တွေ့ · 2 = key မ ရှိ (R1 မ ပြီးသေး)
# ============================================================
set -uo pipefail

ENV_FILE="${ENV_FILE:-/etc/umtk-alert.env}"
WANT="${WANT:-umtkrealestate.com}"
JSON=0
[ "${1:-}" = "--json" ] && JSON=1

KEY=""
[ -f "$ENV_FILE" ] && KEY="$(grep -E '^UPTIMEROBOT_API_KEY=' "$ENV_FILE" | tail -1 | cut -d= -f2- | tr -d '"' )"
[ -n "$KEY" ] || { echo "❌ UPTIMEROBOT_API_KEY မ ရှိ — $ENV_FILE တွင် ထည့်ပါ (R1 မပြီး)"; exit 2; }

RESP="$(curl -fsS --max-time 20 -X POST https://api.uptimerobot.com/v2/getMonitors \
  -H 'Content-Type: application/x-www-form-urlencoded' \
  --data-urlencode "api_key=$KEY" --data-urlencode 'format=json' --data-urlencode 'logs=0' 2>/dev/null)" || {
  echo "❌ UptimeRobot API မ ရ — ကွန်ရက်/key စစ်ပါ"; exit 1; }

node - "$RESP" "$WANT" "$JSON" <<'NODE'
const [resp, want, jsonFlag] = process.argv.slice(2);
const d = JSON.parse(resp);
if (d.stat !== 'ok') { console.error('❌ API stat=' + d.stat + ' ' + JSON.stringify(d.error || {})); process.exit(1); }
const STATUS = { 0: 'paused', 1: 'not-checked', 2: 'up', 8: 'seems-down', 9: 'down' };
const mons = (d.monitors || []).filter(m => String(m.url || '').includes(want));
const out = mons.map(m => ({
  name: m.friendly_name, url: m.url, type: m.type,
  status: STATUS[m.status] ?? String(m.status), interval: m.interval,
  ssl: m.ssl_expiry_days ?? null,
}));
if (jsonFlag === '1') { console.log(JSON.stringify({ count: out.length, monitors: out }, null, 2)); }
else {
  console.log('== ပြင်ပ monitor — ' + want + ' (' + out.length + ' ခု) ==');
  for (const m of out) console.log('  • ' + m.name + ' — ' + m.status + ' · ' + m.url + ' · ' + m.interval + 's' + (m.ssl != null ? ' · SSL ' + m.ssl + 'd' : ''));
  if (out.length === 0) console.log('  ⚠ ဤ domain အတွက် monitor မ တွေ့ — §၂.၂ အဆင့် ၂–၃ လုပ်ပါ');
}
const bad = out.filter(m => !['up', 'paused', 'not-checked'].includes(m.status));
process.exit(out.length >= 2 && bad.length === 0 ? 0 : 1);
NODE
