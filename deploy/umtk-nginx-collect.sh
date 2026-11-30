#!/usr/bin/env bash
# ============================================================
#  UMTK — nginx access log → တစ်နာရီစာ traffic စုစည်းမှု (collector)
#
#  ရည်ရွယ် — docs/ARCHITECTURE-REVIEW.md §၂.၁.၁/§၂.၁.၂ ၏
#  "အတိုဆုံး sample သာ" ကန့်သတ်ချက်ကို ဖြေရန်။ log ကို တစ်နာရီတစ်ခါ
#  စုစည်းသိမ်းထားသဖြင့် ၂၄ နာရီ / ၁၄ ရက် ကိန်းဂဏန်းကို နောက်ပိုင်း
#  ချက်ချင်း ပြန်ထုတ်နိုင်သည် (log ကိုယ်တိုင် logrotate ဖြင့် ၁၄ ရက်သာ
#  ရှိသည် — ဤစုစည်းမှုက ၉၀ ရက် အထိ ထိန်းသည် · ဖိုင် ဆိုဒ် နည်းသည်)။
#
#  တပ်ရန် (root):
#    install -o root -g root -m 0755 deploy/umtk-nginx-collect.sh /usr/local/sbin/umtk-nginx-collect
#    mkdir -p /var/log/umtk-traffic && chmod 0750 /var/log/umtk-traffic
#    # cron — နာရီတိုင်း minute 5 တွင် ယခင် နာရီကို စုစည်း
#    printf '5 * * * * root /usr/local/sbin/umtk-nginx-collect >>/var/log/umtk-traffic/collector.log 2>&1\n' \
#      > /etc/cron.d/umtk-traffic-collect && chmod 0644 /etc/cron.d/umtk-traffic-collect
#
#  အသုံးပြုပုံ:
#    umtk-nginx-collect                          # ယခင် နာရီ (cron သုံး)
#    umtk-nginx-collect --backfill               # log ထဲ ရှိသည့် နာရီ အားလုံး (တစ်ခါတည်း)
#    umtk-nginx-collect --hour 2026-11-24T23     # ရွေးထားသော နာရီ တစ်ခု
#    umtk-nginx-collect --summary --hours 24 --md  # doc ထဲ ထည့်ရန် markdown
#    umtk-nginx-collect --backfill --dry-run     # ဖိုင် မ ရေး · stdout သာ
#
#  ထွက်ရှိသည့် ဖိုင် (OUT_DIR · default /var/log/umtk-traffic):
#    hourly.tsv     — ၁ လိုင်း = ၁ နာရီ (UTC) · header + # မှတ်ချက်
#    endpoints.tsv  — ၁ လိုင်း = (နာရီ, endpoint, count)
#    collector.log  — cron ၏ stdout/stderr
#
#  ⚠️ ဤ script သည် log ကို **ဖတ်ရုံ** သာ — nginx config / log ကို မ ထိ။
#  ⚠️ နာရီ key ကို log ၏ `$time_local` (+0000) မှ ယူသည်။ server TZ = UTC
#     ဖြစ်ကြောင်း 2026-11-25 တွင် စစ်ပြီး (timedatectl → Etc/UTC)။ TZ ပြောင်း
#     လျှင် ဤ key သည် local time ဖြစ်လာမည် — header ကို ပြန်စစ်ပါ။
# ============================================================
set -uo pipefail

LOG_GLOB="${LOG_GLOB:-/var/log/nginx/access.log*}"
OUT_DIR="${OUT_DIR:-/var/log/umtk-traffic}"
HOURLY="$OUT_DIR/hourly.tsv"
ENDPOINTS="$OUT_DIR/endpoints.tsv"
KEEP_DAYS="${KEEP_DAYS:-90}"
LOCK="${LOCK:-/run/umtk-nginx-collect.lock}"

MODE="last"        # last | backfill | hour | summary
WANT_HOUR=""
HOURS="24"
WANT_MD=0
DRY=0

while [[ $# -gt 0 ]]; do
  case "$1" in
    --backfill) MODE=backfill; shift ;;
    --hour)     MODE=hour; WANT_HOUR="${2:-}"; shift 2 ;;
    --summary)  MODE=summary; shift ;;
    --hours)    HOURS="${2:-24}"; shift 2 ;;
    --md)       WANT_MD=1; shift ;;
    --dry-run)  DRY=1; shift ;;
    -h|--help)  sed -n '2,45p' "$0"; exit 0 ;;
    *) echo "⚠️  မသိသော argument: $1" >&2; shift ;;
  esac
done

log() { echo "$*" >&2; }
die() { echo "❌ $*" >&2; exit 1; }

# ---------- summary mode (ဖတ်ရုံ · ဖိုင် မ ရေး) ----------
if [[ "$MODE" == "summary" ]]; then
  [[ -s "$HOURLY" ]] || die "စုစည်းမှု ဖိုင် မရှိသေး: $HOURLY (အရင် --backfill run ပါ)"
  awk -F'\t' -v n="$HOURS" -v md="$WANT_MD" -v epf="$ENDPOINTS" '
    function num(x) { return (x == "" ? 0 : x + 0) }
    /^#/ || $1 == "hour_utc" { next }
    { rows[++c] = $0 }
    END {
      if (c == 0) { print "❌ ဒေတာ မရှိ"; exit 1 }
      s = (c - n + 1 < 1) ? 1 : c - n + 1
      req = 0; s2 = 0; s3 = 0; s4 = 0; s5 = 0; g = 0; p = 0; probe = 0
      prps = 0; pmin = 0; pminat = ""; pmaxip = 0; pmaxipat = ""; hours = 0
      first = ""; last = ""
      for (i = s; i <= c; i++) {
        split(rows[i], f, "\t")
        hours++
        if (first == "") first = f[1]
        last = f[1]
        req += num(f[2]); s2 += num(f[6]); s3 += num(f[7]); s4 += num(f[8]); s5 += num(f[9])
        g += num(f[10]); p += num(f[11]); probe += num(f[12])
        if (num(f[4]) > prps) prps = num(f[4])
        if (num(f[5]) > pmin) { pmin = num(f[5]); pminat = f[1] }
        if (num(f[13]) > pmaxip) { pmaxip = num(f[13]); pmaxipat = f[1] }
      }
      secs = hours * 3600
      avg = (secs > 0) ? req / secs : 0

      # endpoint စုစည်းမှု (window အတွင်း · တိတိ)
      epc = 0
      while ((getline line < epf) > 0) {
        if (line ~ /^#/ || line ~ /^hour_utc/) continue
        split(line, e, "\t")
        if (e[1] < first || e[1] > last) continue
        key = e[2]; cnt[key] += e[3] + 0
        if (!(key in seen)) { seen[key] = 1; order[++epc] = key }
      }
      close(epf)

      if (md) {
        printf "**ကာလ** — `%s` → `%s` UTC · **%d နာရီ** (ဤ window အတွင်း log ရှိသည့် နာရီ)\n\n", first, last, hours
        print "| အချက် | တန်ဖိုး |"
        print "|---|---|"
        printf "| request စုစုပေါင်း | **%d** |\n", req
        printf "| ပျမ်းမျှ | **%.3f rps** · ~%.1f req/min |\n", avg, avg * 60
        printf "| peak rps (၁ စက္ကန့်) | **%d rps** |\n", prps
        printf "| peak req/min | **%d** (`%s` နာရီ) |\n", pmin, pminat
        printf "| status | 2xx **%d** · 3xx **%d** · 4xx **%d** · 5xx **%d** |\n", s2, s3, s4, s5
        printf "| method | GET **%d** · POST **%d** |\n", g, p
        printf "| probe/scan (`wp-*` · `*.php` · `.env` …) | **%d** (%.1f%%) |\n", probe, (req ? probe * 100 / req : 0)
        printf "| unique IP (အများဆုံး နာရီ) | **%d** (`%s`) |\n", pmaxip, pmaxipat
        print ""
        print "| # | endpoint | count |"
        print "|---|---|---|"
        # count အလိုက် ကြီး→ငယ် (top 10)
        for (i = 1; i <= epc; i++) {
          for (j = i + 1; j <= epc; j++) {
            if (cnt[order[j]] > cnt[order[i]]) { t = order[i]; order[i] = order[j]; order[j] = t }
          }
        }
        lim = (epc < 10) ? epc : 10
        for (i = 1; i <= lim; i++) printf "| %d | `%s` | %d |\n", i, order[i], cnt[order[i]]
      } else {
        printf "window\t%s\t%s\thours=%d\n", first, last, hours
        printf "requests\t%d\navg_rps\t%.3f\npeak_rps\t%d\npeak_min\t%d\t%s\n", req, avg, prps, pmin, pminat
        printf "status\t2xx=%d\t3xx=%d\t4xx=%d\t5xx=%d\n", s2, s3, s4, s5
        printf "methods\tGET=%d\tPOST=%d\n", g, p
        printf "probe\t%d\nunique_ip_peak\t%d\t%s\n", probe, pmaxip, pmaxipat
        for (i = 1; i <= epc; i++) printf "ep\t%s\t%d\n", order[i], cnt[order[i]]
      }
    }
  ' "$HOURLY"
  exit 0
fi

# ---------- collect mode ----------
[[ -d "$OUT_DIR" ]] || { [[ $DRY -eq 1 ]] || mkdir -p "$OUT_DIR"; }

# တစ်ချိန်တည်း run နှစ်ခု မ ဖြစ်စေရ (cron + manual)
if [[ $DRY -eq 0 && -w "$(dirname "$LOCK")" ]]; then
  exec 9>"$LOCK" || true
  if command -v flock >/dev/null 2>&1; then
    flock -n 9 || { log "ℹ️ အခြား collector တစ်ခု လုပ်နေသည် — ကျော်သည်"; exit 0; }
  fi
fi

if [[ "$MODE" == "last" ]]; then
  WANT_HOUR="$(date -u -d '1 hour ago' +%Y-%m-%dT%H)"
fi
[[ "$MODE" == "hour" && -z "$WANT_HOUR" ]] && die "--hour အတွက် ဥပမာ 2026-11-24T23 ပေးပါ"

TMP_H="$(mktemp)"; TMP_E="$(mktemp)"
trap 'rm -f "$TMP_H" "$TMP_E"' EXIT

# ⚠️ glob ကို array ဖြင့် ဖြန့် — path တွင် space ပါလျှင် (ဥပမာ local စမ်းချိန်) unquoted
# `$LOG_GLOB` က စကားလုံး ခွဲပြီး zcat ကို ဖိုင် မမှန် ပေးမိနစ်သည် (rows 0 ဖြစ်သည့် bug)
mapfile -t LOG_FILES < <(compgen -G "$LOG_GLOB" || true)
[[ ${#LOG_FILES[@]} -gt 0 ]] || die "log ဖိုင် မ တွေ့ပါ: $LOG_GLOB"
zcat -f "${LOG_FILES[@]}" 2>/dev/null | awk -v want="$WANT_HOUR" -v oh="$TMP_H" -v oe="$TMP_E" '
  function mon2(m) {
    return (m=="Jan"?1:m=="Feb"?2:m=="Mar"?3:m=="Apr"?4:m=="May"?5:m=="Jun"?6:
            m=="Jul"?7:m=="Aug"?8:m=="Sep"?9:m=="Oct"?10:m=="Nov"?11:m=="Dec"?12:0)
  }
  function isnum(x) { return x ~ /^[0-9]+$/ }
  {
    # [dd/Mon/yyyy:HH:MM:SS +0000]
    if (!match($0, /\[[0-9][0-9]\/[A-Za-z][A-Za-z][A-Za-z]\/[0-9][0-9][0-9][0-9]:[0-9][0-9]:[0-9][0-9]:[0-9][0-9] [+-][0-9][0-9][0-9][0-9]\]/)) next
    ts = substr($0, RSTART + 1, RLENGTH - 2)
    day = substr(ts, 1, 2); mon = mon2(substr(ts, 4, 3)); year = substr(ts, 8, 4)
    hh = substr(ts, 13, 2); mi = substr(ts, 16, 2)
    if (!mon || !isnum(day) || !isnum(hh)) next
    hour = sprintf("%s-%02d-%02dT%s", year, mon, day + 0, hh)
    if (want != "" && hour != want) next

    # request — "GET /path?query HTTP/1.1"
    rest = substr($0, RSTART + RLENGTH)
    if (!match($0, /"[A-Z]+ [^"]*"/)) next
    reqline = substr($0, RSTART + 1, RLENGTH - 2)
    split(reqline, rq, " ")
    method = rq[1]; path = rq[2]
    sub(/\?.*/, "", path)
    if (path == "") path = "-"

    # status — request ၏ ပိတ် quote ပြီးမှသာ ယူရမည်။
    # ⚠️ ယခင် ကုဒ်က timestamp ပြီးကတည်းက ပထမဆုံး ဂဏန်း ၃ လုံးကို status ဟု ယူသဖြင့်
    #    request path/query ထဲက ကိန်း (ဥပမာ /missing/999 · /api/x/123) ကို status ဟု
    #    မှားယူပြီး 3xx/2xx ကို 5xx/4xx အဖြစ် ရေတွက်ခဲ့သည် (2026-11-25 တွင် တွေ့)။
    st = 0
    if (match(rest, /"[^"]*"/)) {
      after_req = substr(rest, RSTART + RLENGTH)
      split(after_req, af, " ")
      if (af[1] ~ /^[0-9][0-9][0-9]$/) st = af[1] + 0
    }

    split($0, ipf, " ")
    ip = ipf[1]

    n[hour]++
    if (st >= 200 && st < 300) s2[hour]++
    else if (st >= 300 && st < 400) s3[hour]++
    else if (st >= 400 && st < 500) s4[hour]++
    else if (st >= 500) s5[hour]++
    if (method == "GET") g[hour]++
    else if (method == "POST") p[hour]++
    if (path ~ /(^|\/)wp-(admin|login|content|includes)|\.php$|(^|\/)\.env|(^|\/)\.git\/|xmlrpc|\/cgi-bin\//) probe[hour]++
    if (!((hour SUBSEP ip) in seenip)) { seenip[hour SUBSEP ip] = 1; ips[hour]++ }
    sc[hour SUBSEP substr(ts, 13, 8)]++
    mc[hour SUBSEP substr(ts, 13, 5)]++
    epc[hour SUBSEP path]++
  }
  END {
    for (h in n) {
      prps = 0; pmin = 0
      for (k in sc) { split(k, a, SUBSEP); if (a[1] == h && sc[k] > prps) prps = sc[k] }
      for (k in mc) { split(k, a, SUBSEP); if (a[1] == h && mc[k] > pmin) pmin = mc[k] }
      printf "%s\t%d\t%.3f\t%d\t%d\t%d\t%d\t%d\t%d\t%d\t%d\t%d\t%d\n", \
        h, n[h], n[h] / 3600, prps, pmin, s2[h], s3[h], s4[h], s5[h], g[h], p[h], probe[h], ips[h] > oh
      for (k in epc) {
        split(k, a, SUBSEP)
        if (a[1] == h) printf "%s\t%s\t%d\n", h, a[2], epc[k] > oe
      }
    }
    if (length(n) == 0) print "NO_ROWS" > "/dev/stderr"
  }
' 2>/tmp/umtk-collect-awk.err

if grep -q NO_ROWS /tmp/umtk-collect-awk.err 2>/dev/null; then
  log "ℹ️ ရွေးထားသည့် နာရီ/window တွင် request မ ရှိ — ဘာမှ မ ရေး"
  rm -f /tmp/umtk-collect-awk.err
  exit 0
fi
rm -f /tmp/umtk-collect-awk.err

if [[ $DRY -eq 1 ]]; then
  echo "== hourly (new) =="; cat "$TMP_H"
  echo "== endpoints (new) =="; cat "$TMP_E" | head -20
  exit 0
fi

[[ -s "$TMP_H" ]] || { log "ℹ️ အသစ် မ ရှိ — ဘာမှ မ ရေး"; exit 0; }

CUTOFF="$(date -u -d "$KEEP_DAYS days ago" +%Y-%m-%dT%H)"
HDR_H='# UMTK nginx hourly traffic — UTC · 1 row = 1 hour · generated by umtk-nginx-collect.sh
hour_utc	requests	rps	peak_rps	peak_min	s2xx	s3xx	s4xx	s5xx	get	post	probe	unique_ip'
HDR_E='# hour_utc	endpoint	count'

# ယခင် ဖိုင် မရှိလျှင် header ဖြင့် စ
[[ -f "$HOURLY" ]] || printf '%s\n' "$HDR_H" > "$HOURLY"
[[ -f "$ENDPOINTS" ]] || printf '%s\n' "$HDR_E" > "$ENDPOINTS"

# merge — နာရီ တူလျှင် အသစ်က လွှမ်း · ဟောင်းလွန်း (KEEP_DAYS) ဖျက် · key အလိုက် စီ
merge_tsv() { # new old hdr_lines keycols (hourly = 2/1 · endpoints = 1/2)
  local new="$1" old="$2" hdr_lines="${3:-2}" keycols="${4:-1}"
  awk -F'\t' -v OFS='\t' -v cutoff="$CUTOFF" -v kc="$keycols" '
    # endpoints က (နာရီ, endpoint) နှစ်ခုလုံးဖြင့် ခွဲရမည် — နာရီ တစ်ခုတည်းဖြင့် ခွဲလျှင်
    # ထို နာရီ၏ endpoint လိုင်း များထဲ နောက်ဆုံး တစ်လိုင်းသာ ကျန်မည် (bug)
    function keyof() { return (kc == 2) ? ($1 SUBSEP $2) : $1 }
    FILENAME == ARGV[1] { newkey[keyof()] = $0; next }
    /^#/ { next }
    $1 == "hour_utc" { next }
    (keyof() in newkey) { next }
    ($1 < cutoff) { next }
    { print }
    END {
      n = asorti(newkey, keys)
      for (i = 1; i <= n; i++) print newkey[keys[i]]
    }
  ' "$new" "$old" | sort -t$'\t' -k1,1 -k2,2 > "$old.merged"
  # header ကို ထိပ် ပြန်တင်
  local hdr; hdr="$(head -n "$hdr_lines" "$old")"
  { printf '%s\n' "$hdr"; cat "$old.merged"; } > "$old.new"
  mv "$old.new" "$old"
  rm -f "$old.merged"
}

merge_tsv "$TMP_H" "$HOURLY" 2 1
merge_tsv "$TMP_E" "$ENDPOINTS" 1 2

chmod 0640 "$HOURLY" "$ENDPOINTS" 2>/dev/null || true
log "✅ စုစည်းပြီး — $(wc -l < "$HOURLY") လိုင်း ($HOURLY) · $(wc -l < "$ENDPOINTS") လိုင်း ($ENDPOINTS)"
