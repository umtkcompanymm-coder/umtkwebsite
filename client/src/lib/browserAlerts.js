// ============================================================
//  🔔 Browser-level alert — အသံ (chime) + Desktop notification
// ------------------------------------------------------------
//  မေးမြန်းချက် အသစ် ကိုယ့်ထံ ခွဲဝေခံရချိန် မျက်နှာပြင်ကို မကြည့်နေလည်း သိရစေရန် —
//   (က) ခဏတာ chime အသံ (WebAudio — mp3 ဖိုင် မလိုအပ်၊ bundle မကြီးစေရ)
//   (ခ) browser ၏ Desktop notification (Web Notification API) — နှိပ်လျှင် ထို မေးမြန်းချက် detail သို့
//
//  ⚠️ browser policy ၂ ချက် (ဤ module က အလိုအလျောက် ဖြေရှင်းထားသည်) —
//   · user gesture မရှိသေးလျှင် AudioContext သည် `suspended` ဖြစ်နေပြီး အသံ လုံးဝ မထွက်ပါ။
//     ထို့ကြောင့် `primeOnFirstGesture()` ကို panel mount ချိန် ခေါ်ထားပြီး ပထမဆုံး နှိပ်/ရိုက်မှုတွင်
//     resume လုပ်ထားသည် — နောက်ပိုင်း ခွဲဝေမှု ရောက်လာချိန် အသံ အမှန်တကယ် ထွက်စေရန်။
//   · Notification permission ကို user gesture ဖြင့်သာ တောင်းလို့ရသည်။ ထို့ကြောင့် အလိုအလျောက်
//     မ တောင်းပါ — panel ထဲက 🖥️ button ကို နှိပ်မှ `requestDesktop()` ကို ခေါ်သည် (မနှောင့်ယှက်စေရ)။
//
//  သိမ်းဆည်းမှု — user အကောင့်အလိုက် မဟုတ်ဘဲ device/browser အလိုက် localStorage
//  (အသံ/notification သည် ထို device ၏ စက်ပိုင်းဆိုင်ရာ ဆက်တင် ဖြစ်သဖြင့်)။
// ============================================================

const SOUND_KEY = 'umtk_alert_sound';
const DESKTOP_KEY = 'umtk_alert_desktop';
/** notification တစ်ခုတည်း tag — ခွဲဝေမှု များစွာ တစ်ပြိုင်နက် ရောက်လျှင် ဆက်တွဲ မပြည့်စေရ */
const NOTI_TAG = 'umtk-assign-inquiry';
/** Desktop notification အလိုအလျောက် ပြန်ပိတ်ချိန် (ms) — မျက်နှာပြင်တွင် ကြာကြာ မကျန်စေရ */
const AUTO_CLOSE_MS = 20000;

const readPref = (key, dflt) => {
  try {
    const v = localStorage.getItem(key);
    return v == null ? dflt : v === '1';
  } catch { return dflt; } // private mode / storage ပိတ်ထား
};
const writePref = (key, on) => {
  try { localStorage.setItem(key, on ? '1' : '0'); } catch { /* private mode — ignore */ }
};

/** 🔊 အသံ — မူလအတိုင်း ဖွင့် (browser policy က မခွင့်ပြုသေးလျှင် အလိုအလျောက် ငြိမ်နေမည်) */
export const soundEnabled = () => readPref(SOUND_KEY, true);
export function setSoundPref(on) { writePref(SOUND_KEY, !!on); }

/** 🖥️ Desktop notification — မူလအတိုင်း ပိတ် (permission ကို ကိုယ်တိုင် ရွေးခွင့်ပြုရန်) */
export const desktopEnabled = () => readPref(DESKTOP_KEY, false);
export function setDesktopPref(on) { writePref(DESKTOP_KEY, !!on); }

/** ဤ browser တွင် Notification API ရှိ/မရှိ */
export const alertSupported = () => typeof Notification !== 'undefined';

/** 'default' | 'granted' | 'denied' | 'unsupported' */
export function desktopState() {
  if (!alertSupported()) return 'unsupported';
  try { return Notification.permission || 'default'; } catch { return 'unsupported'; }
}

/** Permission တောင်းသည် (user gesture ဖြင့် ခေါ်ရမည်) — 'granted' | 'denied' | 'default' | 'unsupported' */
export async function requestDesktop() {
  if (!alertSupported() || typeof Notification.requestPermission !== 'function') return 'unsupported';
  try {
    const p = await Notification.requestPermission();
    return p || 'default';
  } catch { return 'denied'; }
}

// ------------------------------------------------------------
//  အသံ — WebAudio oscillator ၂ ခု (A5 → D6) ၏ တိုတောင်းသော chime
//  mp3/wav ဖိုင် မထည့်သဖြင့် service-worker precache list ကိုလည်း မထိခိုက်စေရ။
// ------------------------------------------------------------
let ctx = null;

function audioCtx() {
  const AC = typeof window !== 'undefined' ? (window.AudioContext || window.webkitAudioContext) : null;
  // environment မှာ AudioContext မရှိတော့လျှင် cache ကို ဖျက် (test/SSR တွင် ပြောင်းလဲနိုင်)
  if (!AC) { ctx = null; return null; }
  // တူညီသော API constructor ဖြစ်မှ cache ကို ပြန်သုံး (တစ်ခါတည်း ဖန်တီးထားသော ctx ကို မဖျက်ရ)
  if (ctx && ctx.constructor === AC) return ctx;
  try { ctx = new AC(); } catch { ctx = null; }
  return ctx;
}

/** AudioContext ကို resume လုပ်သည် (user gesture အတွင်း ခေါ်ရမည်) */
export function primeAudio() {
  const c = audioCtx();
  if (c && c.state === 'suspended' && typeof c.resume === 'function') {
    try { c.resume(); } catch { /* ignore */ }
  }
}

/**
 * ပထမဆုံး နှိပ်/ရိုက်မှု (user gesture) တွင် AudioContext ကို resume လုပ်ပြီး listener ကို ဖျက်သည်။
 * ပြန်ခေါ်ရန် cleanup function ကို ပြန်ပေးသည် (component unmount တွင် သုံး)။
 */
export function primeOnFirstGesture() {
  if (typeof window === 'undefined') return () => {};
  const on = () => { primeAudio(); off(); };
  const off = () => {
    window.removeEventListener('pointerdown', on);
    window.removeEventListener('keydown', on);
  };
  window.addEventListener('pointerdown', on);
  window.addEventListener('keydown', on);
  return off;
}

/** ပိတ်မထားလျှင် chime တိုတို ဖွင့်သည် — အသံ မထွက်နိုင်လျှင် `false` */
export function playChime() {
  if (!soundEnabled()) return false;
  const c = audioCtx();
  if (!c) return false;
  try {
    primeAudio();
    const now = c.currentTime;
    // နှစ်သံ — ဒုတိယသံကို 0.14s နောက်ကျ ဖွင့်သည် (ခေါင်းလောင်း လို ခံစားမှု၊ ဆူညံမှု မဖြစ်စေရ)
    [[880, 0], [1174.7, 0.14]].forEach(([freq, at]) => {
      const osc = c.createOscillator();
      const gain = c.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, now + at);
      gain.gain.exponentialRampToValueAtTime(0.2, now + at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + at + 0.34);
      osc.connect(gain);
      gain.connect(c.destination);
      osc.start(now + at);
      osc.stop(now + at + 0.36);
    });
    return true;
  } catch { return false; }
}

/**
 * Desktop notification ပြသည် — ဖွင့်ထားပြီး permission ရရှိမှသာ။
 * နှိပ်လျှင် `onClick()` ကို ခေါ်ပြီး window ကို ရှေးရှု ပေါ်စေသည် (tab မှ ပြန်ပေါ်စေရ)။
 */
export function showDesktop(title, body, onClick) {
  if (!desktopEnabled() || desktopState() !== 'granted') return false;
  try {
    const n = new Notification(title, {
      body: body || '',
      tag: NOTI_TAG,
      icon: '/icons/icon-192.png',
    });
    n.onclick = () => {
      try { window.focus(); } catch { /* ignore */ }
      try { n.close(); } catch { /* ignore */ }
      if (typeof onClick === 'function') onClick();
    };
    if (typeof setTimeout === 'function') {
      setTimeout(() => { try { n.close(); } catch { /* ignore */ } }, AUTO_CLOSE_MS);
    }
    return true;
  } catch { return false; } // permission ဖြုတ်လိုက် / API ပိတ်ထား — မည်သည့် အခြေအနေတွင်မှ မကျိုးစေရ
}

/**
 * 🎯 ခွဲဝေမှု အသစ် — အသံ + Desktop နှစ်မျိုးလုံး (ဖွင့်ထားသည့် အရာ ရှိမှသာ ထွက်သည်)။
 * @returns {{played: boolean, shown: boolean}}
 */
export function alertAssign({ title, body, onClick } = {}) {
  const played = playChime();
  const shown = showDesktop(title, body, onClick);
  return { played, shown };
}
