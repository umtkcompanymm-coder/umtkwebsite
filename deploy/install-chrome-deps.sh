#!/usr/bin/env bash
# ============================================================
# Headless Chromium (PDF export) — system dependencies installer
#
# Puppeteer ဒေါင်းလုဒ်လုပ်ထားသော Chrome သည် Ubuntu/Debian မှာ မပါသော
# shared libraries များ လိုသည် (libavahi-common.so.3 ကဲ့သို့) — မရှိလျှင်
# PDF export က "Failed to launch the browser process: Code: 127" ဖြင့် ကျရှုံးသည်။
#
# · idempotent — ရှိပြီးသား package များကို ပြန်မထည့် (apt က ကိုယ်တိုင် skip လုပ်သည်)
# · Ubuntu 20.04–24.04 နှစ်မျိုးလုံး — 24.04 (noble) မှာ t64 variant ဖြင့် ပြန်စမ်းသည်
# · ထည့်ပြီးနောက် chrome binary ကို ldd ဖြင့် စစ် — missing library ကျန်နေလျှင် ပြသည်
# · setup.sh ရော update.sh ရော နှစ်နေရာစလုံးမှ ခေါ်သည် (root လိုအပ်)
# ============================================================
set -u
[[ $EUID -eq 0 ]] || { echo "⚠️  install-chrome-deps: root မဟုတ်ပါ — skip"; exit 0; }
command -v apt-get >/dev/null 2>&1 || { echo "⚠️  install-chrome-deps: apt-get မရှိ — skip"; exit 0; }

export DEBIAN_FRONTEND=noninteractive
# package lists ဟောင်းနေလျှင် "Unable to locate package" ဖြစ်တတ်သည် — update ပြီးမှ install
apt-get update >/dev/null 2>&1 || echo "ℹ️  apt-get update မအောင် — ဆက်လုပ်သည်"
LIBS="libnss3 libnspr4 libatk1.0-0 libatk-bridge2.0-0 libcups2 libdrm2 libxkbcommon0 \
libxcomposite1 libxdamage1 libxfixes3 libxrandr2 libgbm1 libasound2 \
libpango-1.0-0 libcairo2 libx11-xcb1 libxcb1 libxcursor1 libxi6 libxrender1 \
libavahi-common3 libavahi-client3"
# Ubuntu 24.04 (noble) — libasound2→libasound2t64 · libcups2→libcups2t64 · libatk-bridge2.0-0→…t64
LIBS_T64="$(echo "$LIBS" | sed 's/libasound2 /libasound2t64 /; s/libcups2 /libcups2t64 /; s/libatk-bridge2.0-0/libatk-bridge2.0-0t64/g')"

if ! apt-get install -y --no-install-recommends $LIBS >/dev/null 2>&1; then
  echo "ℹ️  t64 variant ဖြင့် ပြန်စမ်းသည် (Ubuntu 24.04)"
  if ! apt-get install -y --no-install-recommends $LIBS_T64 >/dev/null 2>&1; then
    echo "⚠️  Chromium deps apt install မအောင် — PDF export ကျရှုံးနိုင်သည်"
    exit 1
  fi
fi

# verify — chrome binary တွင် missing shared library ကျန်နေသေးလား?
CHROME_BIN="$(ls -d /root/.cache/puppeteer/chrome/*/chrome-linux64/chrome 2>/dev/null | head -1)"
if [[ -z "$CHROME_BIN" ]]; then
  CHROME_BIN="$(ls -d /opt/realestate/.cache/puppeteer/chrome/*/chrome-linux64/chrome 2>/dev/null | head -1)"
fi
if [[ -n "$CHROME_BIN" ]]; then
  MISSING="$(ldd "$CHROME_BIN" 2>/dev/null | grep "not found" | awk '{print $1}' | tr '\n' ' ')"
  if [[ -n "$MISSING" ]]; then
    echo "⚠️  Chrome deps ကျန်နေသေးသည်: $MISSING"
    echo "   → apt-cache search <library-name> ဖြင့် package ရှာပြီး install လုပ်ပါ"
    exit 1
  fi
  echo "✅ Chrome deps verified — missing shared library မရှိ"
else
  echo "ℹ️  chrome binary မတွေ့သေး (npx puppeteer browsers install chrome ပြီးမှ စစ်မည်)"
fi
