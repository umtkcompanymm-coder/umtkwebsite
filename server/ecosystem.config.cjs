// ============================================================
//  PM2 — production process config
//
//  သုံးပုံ (server တွင်):   pm2 startOrReload ecosystem.config.cjs --update-env
//
//  ⚠️ instances ကို **1 ထက် မ တင်ရ** — schedulers (alert · follow-up · plan expiry ·
//     view cleanup · cloud backup) ကို process ထဲတွင် setInterval ဖြင့် run သဖြင့်
//     instance နှစ်ခု ဖြစ်လျှင် notification/backup နှစ်ခါ ပွင့်မည်။ Horizontal scale
//     လုပ်မည့် အခါ ထို jobs များကို သီးခြား worker process သို့ အရင် ရွှေ့ရမည်။
//
//  max_memory_restart — memory leak/spike ဖြစ်လျှင် pm2 က အလိုအလျောက် restart
//  ⚠️ လက်ရှိ production host က **systemd** (`re-app.service`) ဖြင့် run သည် → ထို host တွင်
//     ဤ ဖိုင် မ သက်ရောက်ပါ။ systemd အတွက် → deploy/re-app-limits.conf (MemoryHigh/MemoryMax)
// ============================================================

const path = require('path');

module.exports = {
  apps: [
    {
      name: 're-app',
      script: 'src/index.js',
      cwd: __dirname,
      instances: 1,                              // ⚠️ in-process schedulers ကြောင့် 1 သာ
      exec_mode: 'fork',
      max_memory_restart: process.env.PM2_MAX_MEMORY || '1500M',
      min_uptime: '30s',
      max_restarts: 10,                          // 30s အတွင်း ၁၀ ကြိမ် ကျလျှင် ရပ် (crash loop ကာကွယ်)
      restart_delay: 2000,
      kill_timeout: 8000,
      time: true,                                // log တိုင်းတွင် timestamp
      merge_logs: true,
      env: { NODE_ENV: 'production' },
    },
  ],
};
