#!/usr/bin/env bash
# ============================================================
#  UMTK — server-side watchdog (health · disk · log · backup · service)
#
#  ဘာကြောင့် လိုသည် — 2026-11-20 တွင် nginx access log က လ ၈ လကြာ
#  "0 byte" (ပိတ်ထား) ဖြစ်နေသည်ကို တစ်ဦးမှ မ သိခဲ့ပါ။ ဤ watchdog သည်
#  ထို အမျိုးအစား (ဖိုင် မ ကြီးထွား/collector ရပ်/backup မ ရ/disk ပြည့်)
#  ကို ၁၀ မိနစ်တစ်ခါ စစ်ပြီး လက်ရှိ Telegram channel သို့ ပို့သည်။
#
#  📈 **traffic အရည်အသွေး (collector ဒေတာ)** — §9 တွင် နောက်ဆုံး နာရီ row
#  (`/var/log/umtk-traffic/hourly.tsv`) မှ **5xx တက်** လျှင် သို့မဟုတ် **request
#  ရုတ်တရက် သုည** ဖြစ်လျှင် သတိပေးသည် (collector ကိုယ်တိုင် ရပ်ခြင်းကို #6 က
#  စစ်ပြီးသား — ဤနေရာတွင် “ဒေတာ မ ရှိ” ကို “traffic သုည” ဟု မ မှတ်ရ)။
#  ⚠️ **2026-11-25 — ယာယီ ပိတ်ထားသည်** (`TRAFFIC_ALERTS=0` default)။ collector status
#     ဖတ်ပုံ မ မှန်သေးသဖြင့် ညဘက် false alert မ ဖြစ်စေရ။ ကိန်း ဖတ်/မှတ်ချက် (checks) က
#     ဆက်ထွက်သည် — alert ၂ ခုသာ မ ထုတ်။ ပြန်ဖွင့်ရန် /etc/umtk-alert.env တွင် TRAFFIC_ALERTS=1။
#
#  🌙 **access-log စစ်ချက် (#5)** — ညဘက် request မ ရှိလျှင် log မ ကြီးထွားခြင်းသည် ပုံမှန်
#  ဖြစ်သဖြင့် mtime တစ်ခုတည်းဖြင့် ဆုံးဖြတ်လျှင် false alert ထွက်သည်။ ထို့ကြောင့် stale
#  ဖြစ်လျှင် nginx မှတစ်ဆင့် **probe request** တစ်ခု ပို့ပြီး log ထဲ တကယ် ရေး/မ ရေး ဖြင့်
#  “traffic ငြိမ်း” နှင့် “logging/nginx ပြတ်” ကို ခွဲသည် (2026-11-25)။
#
#  ⚠️ ဤသည် **self-monitor** သာ — host တစ်ခုလုံး သေ/ကွန်ရက် ပြတ်လျှင်
#     alert မ ပို့နိုင်ပါ။ ထို အခြေအနက်အတွက် **ပြင်ပ** monitor (UptimeRobot)
#     ကို ထပ်တွဲ ရမည် — docs/RUNBOOK-P0.md §၂.၂။
#
#  တပ်ရန် (root):
#    install -o root -g root -m 0755 deploy/umtk-watchdog.sh /usr/local/sbin/umtk-watchdog
#    install -o root -g root -m 0755 deploy/umtk-alert.mjs  /usr/local/sbin/umtk-alert.mjs
#    install -o root -g root -m 0644 deploy/umtk-watchdog.service /etc/systemd/system/
#    install -o root -g root -m 0644 deploy/umtk-watchdog.timer   /etc/systemd/system/
#    systemctl daemon-reload && systemctl enable --now umtk-watchdog.timer
#
#  စမ်းရန်:
#    /usr/local/sbin/umtk-watchdog --test      # စစ်ချက် အားလုံး + Telegram test ပို့
#    /usr/local/sbin/umtk-watchdog --json      # machine-readable (alert မ ပို့)
#    journalctl -u umtk-watchdog -n 30 --no-pager
#
#  Env (optional) — /etc/umtk-alert.env · root 0600:
#    HEARTBEAT_URL=https://uptimerobot-push-url…   # ရှိလျှင် run တိုင်း ping
#    DISK_WARN=85 · DISK_CRIT=92 · REALTER_H=6
#    S5XX_MIN=3 · S5XX_PCT=1 · TRAFFIC_ZERO_H=2   # traffic alert ကန့်သတ်ချက် (§9)
#    LOG_PROBE_URL=https://umtkrealestate.com/api/health · LOG_PROBE_HOST=umtkrealestate.com · LOG_PROBE_WAIT=1   # access-log probe (#5 · https vhost)
# ============================================================
set -uo pipefail

APP_URL="${APP_URL:-http://127.0.0.1:3001/api/health}"
DISK_WARN="${DISK_WARN:-85}"
DISK_CRIT="${DISK_CRIT:-92}"
MEM_MIN_MB="${MEM_MIN_MB:-150}"
LOG_MAX_AGE_H="${LOG_MAX_AGE_H:-6}"
COLLECTOR_MAX_AGE_H="${COLLECTOR_MAX_AGE_H:-3}"
BACKUP_MAX_AGE_H="${BACKUP_MAX_AGE_H:-26}"
REALTER_H="${REALTER_H:-6}"
NODE_BIN="${NODE_BIN:-/usr/bin/node}"
ALERT_JS="${ALERT_JS:-/usr/local/sbin/umtk-alert.mjs}"
APP_ENV="${APP_ENV:-/opt/realestate/server/.env}"
STATE_DIR="${STATE_DIR:-/var/lib/umtk-watchdog}"
ALERT_ENV="${ALERT_ENV:-/etc/umtk-alert.env}"
HOURLY="${HOURLY:-/var/log/umtk-traffic/hourly.tsv}"
ACCESS_LOG="${ACCESS_LOG:-/var/log/nginx/access.log}"
# access-log stale ဖြစ်လျှင် ပို့မည့် probe — အ​သုံးပြုသူ တကယ်ဝင်သည့် **https vhost** ကို ပစ်ရမည်
# (backend http://127.0.0.1:3001 ကို တိုက်ရိုက် မ ဟုတ် · http vhost က 301 သာ ပြန်သည်)။
# ⚠️ 2026-11-25 — ယခင် default က http://127.0.0.1/api/health ဖြစ်သဖြင့် http vhost က **301**
#    ပြန်ပြီး access log ထဲ 301 အဖြစ် ဝင်သည် ⇒ “log ရေး/မ ရေး” စမ်းသပ်ချက်က https vhost ကို
#    မ စစ်မိဘဲ အလွယ်တကူ အောင်​သွားနိုင်သည်။ ယခု https vhost ကို ပစ်သည်။
# ⚠️ https://127.0.0.1 ကို တိုက်ရိုက် ပစ်လို့ မ ရ — nginx တွင် `ssl_reject_handshake on` (default_server)
#    ဖြစ်သဖြင့် SNI=127.0.0.1 ကို ငြင်းပြီး TLS error (HTTP 000) ဖြစ်သည်။ ထို့ကြောင့် URL တွင်
#    hostname ထည့်၍ `--resolve` ဖြင့် 127.0.0.1 သို့ ချိတ် (SNI/Host မှန် · ကွန်ရက် မ ထွက်) · `-k` ဖြင့် cert စစ် ပိတ်။
LOG_PROBE_HOST="${LOG_PROBE_HOST:-umtkrealestate.com}"
LOG_PROBE_URL="${LOG_PROBE_URL:-https://${LOG_PROBE_HOST}/api/health}"
# host:port:addr — URL ၏ host ကို loopback သို့ ချိတ် (https vhost ကို SNI မှန်ဖြင့် စမ်းရန်)
LOG_PROBE_RESOLVE="${LOG_PROBE_RESOLVE:-${LOG_PROBE_HOST}:443:127.0.0.1}"
LOG_PROBE_WAIT="${LOG_PROBE_WAIT:-1}"   # log ထဲ ရေး/မ ရေး ပြန်ဖတ်မီ စောင့်သည့် စက္ကန့်
BACKUP_DIR="${BACKUP_DIR:-/opt/realestate-backups}"
# 📈 traffic alert (collector hourly.tsv) — 5xx အနည်းဆုံး အရေအတွက် နှင့် %
S5XX_MIN="${S5XX_MIN:-3}"
S5XX_PCT="${S5XX_PCT:-1}"
# နောက်ဆုံး request မှတ်တမ်း ဤ နာရီအရေအတွက် ကျော်လျှင် “traffic ရပ်” (0 request)
TRAFFIC_ZERO_H="${TRAFFIC_ZERO_H:-2}"
# ⚠️ traffic alert ၂ ခု (traffic_5xx · traffic_zero) ၏ ခလုတ် — 2026-11-25 တွင် **0 (ပိတ်)**
#    ထားသည်: collector status ဖတ်ပုံ မ မှန်‌သေးဘဲ ညဘက် false alert ထွက်နိုင်သဖြင့်။
#    checks ထဲက traffic_5xx / traffic_zero ကိန်းများ ဆက်ထွက်သည် (စောင့်ကြည့်ရန်) — alert သာ မ ပို့။
#    ပြန်ဖွင့်ရန် /etc/umtk-alert.env တွင် TRAFFIC_ALERTS=1 ထည့်ပါ။
TRAFFIC_ALERTS="${TRAFFIC_ALERTS:-0}"

# shellcheck disable=SC1090
[[ -f "$ALERT_ENV" ]] && . "$ALERT_ENV"

MODE="run"
case "${1:-}" in
  --test) MODE="test" ;;
  --json) MODE="json" ;;
  -h|--help) sed -n '2,40p' "$0"; exit 0 ;;
  "") ;;
  *) echo "⚠️  မသိသော argument: $1" >&2 ;;
esac

now="$(date -u +%s)"
problems=()          # "code|ဖော်ပြချက်"
checks=()            # "name=ok|fail:detail" (json/test)

add() { problems+=("$1|$2"); }
note() { checks+=("$1"); }

hours_ago() { # epoch → integer hours
  local t="$1"
  [[ -n "$t" && "$t" -gt 0 ]] || { echo "-1"; return; }
  echo $(( (now - t) / 3600 ))
}

# ---------- 1) health (local app) ----------
body_file="$(mktemp)"; trap 'rm -f "$body_file"' EXIT
code="$(curl -sS -m 5 -o "$body_file" -w '%{http_code}' "$APP_URL" 2>/dev/null || echo 000)"
if [[ "$code" == "200" ]] && grep -q '"ok"[[:space:]]*:[[:space:]]*true' "$body_file"; then
  note "health=ok"
else
  note "health=fail:$code"
  add "health" "health endpoint မ ဖြေ — HTTP $code ($APP_URL)"
fi

# ---------- 2) disk ----------
disk="$(df --output=pcent / | tail -1 | tr -dc '0-9')"
disk="${disk:-0}"
if (( disk >= DISK_CRIT )); then
  note "disk=$disk%"
  add "disk_crit" "disk ${disk}% ပြည့်ပြီ (≥${DISK_CRIT}%) — / (48G)"
elif (( disk >= DISK_WARN )); then
  note "disk=$disk%"
  add "disk_warn" "disk ${disk}% (≥${DISK_WARN}%) — စောင့်ကြည့်ပါ"
else
  note "disk=$disk%"
fi

# ---------- 3) memory ----------
mem_mb="$(awk '/^MemAvailable:/ { printf "%d", $2/1024 }' /proc/meminfo 2>/dev/null || echo -1)"
if [[ "$mem_mb" -ge 0 ]] && (( mem_mb < MEM_MIN_MB )); then
  note "mem=${mem_mb}MB"
  add "mem" "MemAvailable ${mem_mb} MB (<${MEM_MIN_MB} MB) — OOM အန္တရာယ်"
else
  note "mem=${mem_mb}MB"
fi

# ---------- 4) services ----------
for svc in re-app nginx postgresql; do
  if systemctl is-active --quiet "$svc"; then
    note "svc:$svc=active"
  else
    note "svc:$svc=fail"
    add "svc_$svc" "$svc.service မ လည်ပတ် (systemctl status $svc)"
  fi
done

# ---------- 5) nginx access log freshness (2026-11-20 bug) ----------
# ⚠️ **false positive ကာကွယ်** — ဤ site ၏ traffic ~0.005 rps ဖြစ်သဖြင့် ညဘက် (နာရီ ၆ ကျော်)
#    request လုံးဝ မ ရှိသည့် အချိန် ရှိသည်။ ထို အခြေအနေတွင် log မ ကြီးထွားခြင်းသည်
#    **ပုံမှန်** ဖြစ်သည် — mtime တစ်ခုတည်းဖြင့် alert ထုတ်လျှင် ညတိုင်း false alert ဖြစ်မည်။
#
# ထို့ကြောင့် stale ဖြစ်လျှင် **nginx ကိုယ်တိုင်မှတစ်ဆင့် probe request** ပို့ပြီး log ထဲ
# တကယ် မှတ်တမ်း တင်/မ တင် ဖြင့် ၃ မျိုး ခွဲသည် —
#   ① log ကြီးထွား        ⇒ traffic ငြိမ်းခြင်း သာ (logging ကောင်း) → alert မ ထုတ်
#   ② probe မ အောင် (000) ⇒ nginx မှတစ်ဆင့် ဝင်မရ (real outage) → alert
#   ③ probe အောင်​သော်လည်း log မ ကြီးထွား ⇒ access_log ရေး ပျက် (2026-11-20 bug) → alert
# probe သည် ၆ နာရီလျှင် ၁ ကြိမ်သာ ဖြစ်သဖြင့် collector စာရင်းကို လွှမ်းမိုးနိုင်​သည် မ ဟုတ်။
if [[ -f "$ACCESS_LOG" ]]; then
  age_h="$(hours_ago "$(stat -c %Y "$ACCESS_LOG")")"
  note "access_log_age=${age_h}h"
  if (( age_h > LOG_MAX_AGE_H )); then
    size_before="$(stat -c %s "$ACCESS_LOG" 2>/dev/null || echo 0)"
    # ⚠️ `|| echo 000` ဖြင့် ရေးလျှင် curl က 000 ကို ကိုယ်တိုင် ရေးပြီး ကျသည့်အခါ
    #    “000000” ဖြစ်သဖြင့် 000 branch ကို မ မီဘဲ မှားသည့် အကိုင်းသို့ ရောက်သည် (စမ်းတွင် တွေ့)
    pcode="$(curl -sS -k -m 5 --resolve "${LOG_PROBE_RESOLVE}" -H "Host: ${LOG_PROBE_HOST}" -o /dev/null -w '%{http_code}' "$LOG_PROBE_URL" 2>/dev/null || true)"
    pcode="${pcode:-000}"
    sleep "$LOG_PROBE_WAIT"
    size_after="$(stat -c %s "$ACCESS_LOG" 2>/dev/null || echo 0)"
    note "access_log_probe=${pcode}:${size_before}->${size_after}"
    if (( size_after > size_before )); then
      note "access_log=quiet(probe recorded)"
    elif [[ "$pcode" == "000" ]]; then
      add "access_log" "nginx access log ${age_h} နာရီ မ ကြီးထွား — probe (${LOG_PROBE_URL}) မ အောင် (HTTP 000) ⇒ nginx မှတစ်ဆင့် ဝင်မရ / logging ပြတ်"
    else
      add "access_log" "nginx access log ${age_h} နာရီ မ ကြီးထွား — probe HTTP ${pcode} အောင်‌သော်လည်း log ထဲ မ မှတ်တမ်းတင် ⇒ access_log ရေး ပျက် (2026-11-20 bug)"
    fi
  fi
else
  note "access_log=absent"
  add "access_log" "nginx access log ဖိုင် မ ရှိ ($ACCESS_LOG)"
fi

# ---------- 6) hourly collector freshness ----------
if [[ -s "$HOURLY" ]]; then
  last_hour="$(grep -v '^#' "$HOURLY" | tail -1 | cut -f1)"
  last_epoch="$(date -u -d "${last_hour}:00:00" +%s 2>/dev/null || echo 0)"
  age_h="$(hours_ago "$last_epoch")"
  note "collector_age=${age_h}h"
  if (( age_h > COLLECTOR_MAX_AGE_H )); then
    add "collector" "hourly collector ${age_h} နာရီ မ run (>${COLLECTOR_MAX_AGE_H}h) — cron/script စစ်ပါ"
  fi
else
  note "collector=absent"
  add "collector" "traffic စုစည်းမှု ဖိုင် မ ရှိ ($HOURLY)"
fi

# ---------- 7) backup freshness ----------
# ⚠️ `db-*.dump*` — cron က `db-YYYYMMDD-HHMMSS.dump.gz` ဖြင့် ရေးသည်
#    (`db-*.dump` ဖြင့် စစ်လျှင် .gz ကို မ မြင်ဘဲ "668 နာရီ ဟောင်း" false positive ထွက်ခဲ့သည် — 2026-11-25)
newest_dump="$(ls -t "$BACKUP_DIR"/db-*.dump* 2>/dev/null | head -1)"
if [[ -n "$newest_dump" ]]; then
  age_h="$(hours_ago "$(stat -c %Y "$newest_dump")")"
  note "backup_age=${age_h}h"
  if (( age_h > BACKUP_MAX_AGE_H )); then
    add "backup" "backup ${age_h} နာရီ ဟောင်း (>${BACKUP_MAX_AGE_H}h) — $(basename "$newest_dump")"
  fi
else
  note "backup=absent"
  add "backup" "db-*.dump* မ ရှိ ($BACKUP_DIR) — cron backup စစ်ပါ"
fi

# ---------- 8) recent OOM kill ----------
oom="$(journalctl -k --since '-15 min' --no-pager 2>/dev/null | grep -c 'Killed process' || true)"
oom="${oom:-0}"
note "oom15m=$oom"
if (( oom > 0 )); then
  add "oom" "လွန်ခဲ့သည့် ၁၅ မိနစ်အတွင်း OOM kill ${oom} ခု (journalctl -k စစ်ပါ)"
fi

# ---------- 9) traffic quality — 5xx တက် / request ရုတ်တရက် သုည (collector) ----------
# hourly.tsv (deploy/umtk-nginx-collect.sh) ကော်လံ:
#   1 hour_utc · 2 requests · 3 rps · 4 peak_rps · 5 peak_min · 6 s2xx · 7 s3xx
#   8 s4xx · 9 s5xx · 10 get · 11 post · 12 probe · 13 unique_ip
# ⚠️ collector ကိုယ်တိုင် ရပ်နေလျှင် #6 (collector freshness) က သတိပေးမည် —
#    ဤနေရာတွင် “ဖိုင် မ ရှိ/ဒေတာ မ ရှိ” ကို “traffic သုည” ဟု မ မှတ်ရ။
if [[ -s "$HOURLY" ]]; then
  traffic_rows="$(grep -v '^#' "$HOURLY" | grep -v '^hour_utc' || true)"
  last_row="$(printf '%s\n' "$traffic_rows" | tail -1)"
  prev_row="$(printf '%s\n' "$traffic_rows" | tail -2 | head -1)"
  if [[ -n "$last_row" ]]; then
    IFS=$'\t' read -r t_hour t_req _ _ _ _ _ _ t_5xx _ _ _ _ <<<"$last_row"
    prev_5xx=0
    [[ -n "$prev_row" ]] && prev_5xx="$(printf '%s' "$prev_row" | cut -f9)"
    prev_5xx="${prev_5xx:-0}"
    # % ကို ကိန်းပြည့်ဖြင့် ဖြတ်ချလျှင် 0.9% သည် 0% ဖြစ်သွားမည် — ထို
    # အတွက် နှိုင်းယှဉ်ချက်ကို cross-multiply (t_5xx*100 ≥ S5XX_PCT*t_req) ဖြင့် လုပ်၍
    # ပြသရန်သာ x10 (တစ်ဆယ်ပုံ) ကို တွက်သည်။
    t_ratio_x10=0
    (( t_req > 0 )) && t_ratio_x10=$(( t_5xx * 1000 / t_req ))
    t_ratio_str="$(( t_ratio_x10 / 10 )).$(( t_ratio_x10 % 10 ))%"
    note "traffic_5xx=${t_5xx}/${t_req}(${t_ratio_str})@${t_hour}"
    note "traffic_prev_5xx=${prev_5xx}"

    if [[ "$TRAFFIC_ALERTS" == "1" ]] && (( t_5xx >= S5XX_MIN && t_5xx * 100 >= S5XX_PCT * t_req )); then
      add "traffic_5xx" "5xx တက် — ${t_hour} UTC တွင် 5xx ${t_5xx}/${t_req} (${t_ratio_str} · ယခင် နာရီ ${prev_5xx}) — journalctl -u re-app · /var/log/nginx/error.log စစ်ပါ"
    fi

    # ရုတ်တရက် သုည — (က) နောက်ဆုံး နာရီ row တွင် request 0
    #                  (ခ) TRAFFIC_ZERO_H နာရီကျော် row အသစ် မ ရှိ (collector က request မ တွေ့)
    t_epoch="$(date -u -d "${t_hour}:00:00" +%s 2>/dev/null || echo 0)"
    gap_h="$(hours_ago "$t_epoch")"
    if [[ "$TRAFFIC_ALERTS" == "1" ]]; then
      if (( t_req == 0 )); then
        add "traffic_zero" "traffic သုည — ${t_hour} UTC နာရီတွင် request 0 (nginx access log · collector စစ်ပါ)"
      elif (( gap_h >= TRAFFIC_ZERO_H )); then
        add "traffic_zero" "traffic ရပ် — နောက်ဆုံး request မှတ်တမ်း ${t_hour} UTC (${gap_h} နာရီ ကျော်) — access log · collector cron စစ်ပါ"
      fi
    fi
    note "traffic_alerts=$([[ "$TRAFFIC_ALERTS" == "1" ]] && echo on || echo off)"
  fi
else
  note "traffic=nodata"
fi

# ---------- output ----------
if [[ "$MODE" == "json" ]]; then
  printf '{"ok":%s,"checks":[' "$([[ ${#problems[@]} -eq 0 ]] && echo true || echo false)"
  sep=""
  for c in "${checks[@]}"; do printf '%s"%s"' "$sep" "$c"; sep=","; done
  printf '],"problems":['
  sep=""
  for p in "${problems[@]}"; do printf '%s"%s"' "$sep" "${p#*|}"; sep=","; done
  printf ']}\n'
  exit 0
fi

if [[ "$MODE" == "test" ]]; then
  echo "== checks =="; printf '%s\n' "${checks[@]}"
  echo "== problems (${#problems[@]}) =="; for p in "${problems[@]}"; do echo "• ${p#*|}"; done
fi

# ---------- heartbeat (external dead-man's switch) ----------
if [[ -n "${HEARTBEAT_URL:-}" ]]; then
  curl -fsS -m 10 "$HEARTBEAT_URL" >/dev/null 2>&1 || echo "⚠️ heartbeat ping မ အောင်" >&2
fi

mkdir -p "$STATE_DIR" 2>/dev/null || true

send() { # text — DB မှ bot token ဖတ်ပြီး ပို့ (secret ဖိုင် မ လိုပါ)
  local text="$1"
  logger -t umtk-watchdog -- "$text" 2>/dev/null || true
  if [[ -f "$ALERT_JS" ]]; then
    "$NODE_BIN" "--env-file=$APP_ENV" "$ALERT_JS" "$text" >/dev/null 2>&1 \
      || echo "⚠️ alert ပို့ မ အောင် — journal သာ (node --env-file=$APP_ENV $ALERT_JS)" >&2
  else
    echo "⚠️ $ALERT_JS မ ရှိ — journal တွင် သာ မှတ်သည်" >&2
  fi
}

if [[ "$MODE" == "test" ]]; then
  send "🧪 UMTK watchdog test — $(hostname) $(date -u +%FT%TZ)
• problem ${#problems[@]} ခု
$(for p in "${problems[@]}"; do echo "• ${p#*|}"; done)"
  echo "✅ test alert ပို့ပြီ (Telegram ကို စစ်ပါ)"
  exit 0
fi

# problems → dedupe ဖြင့် alert (REALTER_H နာရီတစ်ခါ သာ ထပ်)
current_codes=""
if (( ${#problems[@]} )); then
  msg="🚨 UMTK $(hostname) · $(date -u +%FT%TZ)
$(for p in "${problems[@]}"; do echo "• ${p#*|}"; done)"
  to_send=0
  for p in "${problems[@]}"; do
    code="${p%%|*}"; current_codes+="$code "
    f="$STATE_DIR/$code"
    # ⚠️ ဖိုင်ထဲတွင် **epoch** ကို ပထမ ကော်လံ အဖြစ် သိမ်းရမည် — ISO timestamp ကို
    # `(( … ))` ဖြင့် တွက်လျှင် "value too great for base" ဖြစ်ပြီး re-alert အမြဲ မ ဖြစ်ခဲ့ (2026-11-25)
    last="$(cut -f1 "$f" 2>/dev/null | tr -dc '0-9')"
    [[ -n "$last" ]] || last=0
    if (( now - last >= REALTER_H * 3600 )); then
      to_send=1
      printf '%s\t%s' "$now" "${p#*|}" > "$f" 2>/dev/null || true
    fi
  done
  (( to_send )) && send "$msg"
  exit 1
fi

# ပြဿနာ အားလုံး ပျောက် → recovery တစ်ခါ ပို့ပြီး state ရှင်း
recovered=""
for f in "$STATE_DIR"/*; do
  [[ -f "$f" ]] || continue
  recovered+="• $(basename "$f") — $(cut -f2- "$f" 2>/dev/null)"$'\n'
  rm -f "$f"
done
if [[ -n "$recovered" ]]; then
  send "✅ UMTK $(hostname) · $(date -u +%FT%TZ) — ပြန်ကောင်းပြီ
$recovered"
fi
echo "OK $(date -u +%FT%TZ)"
