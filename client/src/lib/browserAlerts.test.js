// ============================================================
//  🔊🖥️ browserAlerts — ခွဲဝေခံရချိန် အသံ + Desktop အသိပေးချက်
// ------------------------------------------------------------
//  ဤ guard က ဖမ်းသည့် အချက်များ —
//   (က) AudioContext / Notification API **မရှိသော** device (သို့) browser တွင်
//       ဘယ်တော့မှ crash မဖြစ်ရ (ခေါင်းလောင်း အသိပေးချက် ကြောင့် app ကျိုးလျှင် အလွန်ဆိုးသည်)။
//   (ခ) ဆက်တင် (အသံ ဖွင့် · Desktop ပိတ်) သည် localStorage တွင် တကယ် မှတ်မိရ —
//       မှတ်မမိလျှင် upload/reload တိုင်း ပြန်ပြောင်းရမည်။
//   (ဂ) Desktop notification သည် **ဖွင့်ထားပြီး permission ရရှိမှသာ** ထွက်ရ
//       (permission တောင်းခံမှုကို user gesture မရှိဘဲ အလိုအလျောက် မလုပ်ရ)။
//   (ဃ) notification ကို နှိပ်လျှင် window ပြန်ပေါ်ပြီး ခေါ်ပေးထားသည့် callback (detail သို့
//       သွားခြင်း) တကယ် အလုပ်လုပ်ရ။
//
//  ⚠️ test ordering — ဤဖိုင်၏ ပထမဆုံး describe သည် “AudioContext မရှိ” အခြေအနေကို စစ်သည်။
//  AudioContext cache ကို `audioCtx()` က constructor နှင့် တွဲစစ်သဖြင့် နောက်ဆုံး describe များတွင်
//  fake AudioContext ထည့်လျှင်လည်း အလိုအလျောက် ပြန်ဖန်တီးပေးသည် (order အပေါ် မမှီခိုရ)။
// ============================================================
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  alertAssign, alertSupported, desktopEnabled, desktopState, playChime, primeAudio,
  primeOnFirstGesture, requestDesktop, setDesktopPref, setSoundPref, showDesktop, soundEnabled,
} from './browserAlerts.js';

describe('browserAlerts — AudioContext မရှိသော environment (jsdom)', () => {
  beforeEach(() => { localStorage.clear(); });
  afterEach(() => { localStorage.clear(); });

  it('playChime() သည် crash မဖြစ်ဘဲ false ပြန်သည် (အသံ မရနိုင်သည့် device)', () => {
    expect(() => primeAudio()).not.toThrow();
    expect(playChime()).toBe(false);
  });

  it('primeOnFirstGesture() သည် AudioContext မရှိလျှင်လည်း ပြဿနာ မဖြစ်စေရ', () => {
    const off = primeOnFirstGesture();
    expect(typeof off).toBe('function');
    expect(() => {
      window.dispatchEvent(new Event('pointerdown'));
      window.dispatchEvent(new Event('keydown'));
      off();
    }).not.toThrow();
  });
});

// ------------------------------------------------------------
//  ဆက်တင် — localStorage (device အလိုက်)
// ------------------------------------------------------------
describe('browserAlerts — ဆက်တင် မှတ်သားမှု', () => {
  beforeEach(() => { localStorage.clear(); });
  afterEach(() => { localStorage.clear(); });

  it('မူလအတိုင်း — အသံ ဖွင့် · Desktop ပိတ်', () => {
    expect(soundEnabled()).toBe(true);
    expect(desktopEnabled()).toBe(false);
  });

  it('ဖွင့်/ပိတ် လုပ်လျှင် localStorage တွင် တကယ် မှတ်မိရ (reload ပြီးလည်း အတူတူ)', () => {
    setSoundPref(false);
    setDesktopPref(true);
    expect(localStorage.getItem('umtk_alert_sound')).toBe('0');
    expect(localStorage.getItem('umtk_alert_desktop')).toBe('1');
    expect(soundEnabled()).toBe(false);
    expect(desktopEnabled()).toBe(true);
  });

  it('ဖိုင် ပျက်နေလျှင် (သို့) တန်ဖိုး မမှန်လျှင် မူလသတ်မှတ်ချက်သို့ ကျသည်', () => {
    localStorage.setItem('umtk_alert_sound', 'yes');
    localStorage.setItem('umtk_alert_desktop', '');
    expect(soundEnabled()).toBe(false);
    expect(desktopEnabled()).toBe(false);
  });
});

// ------------------------------------------------------------
//  🔊 အသံ — fake AudioContext
// ------------------------------------------------------------
const oscs = [];
class FakeGainNode {
  constructor() {
    this.gain = { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() };
  }
  connect() {}
}
class FakeOscillator {
  constructor() {
    this.type = ''; this.frequency = { value: 0 };
    this.started = []; this.stopped = [];
    oscs.push(this);
  }
  connect() {}
  start(t) { this.started.push(t); }
  stop(t) { this.stopped.push(t); }
}
class FakeAudioContext {
  constructor() {
    this.state = 'suspended';
    this.currentTime = 5;
    this.destination = {};
    this.resume = vi.fn(() => { this.state = 'running'; });
  }
  createOscillator() { return new FakeOscillator(); }
  createGain() { return new FakeGainNode(); }
}

describe('browserAlerts — အသံ (WebAudio chime)', () => {
  let ctxInstances;
  beforeEach(() => {
    localStorage.clear();
    oscs.length = 0;
    ctxInstances = [];
    const Ctor = FakeAudioContext;
    vi.stubGlobal('AudioContext', class extends Ctor {
      constructor() { super(); ctxInstances.push(this); }
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it('chime တွင် သံ ၂ ခု (နှစ်သံ) ဖွင့်ပြီး suspended ဖြစ်နေလျှင် resume လုပ်သည်', () => {
    expect(playChime()).toBe(true);
    expect(oscs.length).toBe(2);
    expect(oscs[0].frequency.value).toBe(880);
    expect(oscs[1].frequency.value).toBeGreaterThan(880); // ဒုတိယသံ မြင့်သည်
    expect(oscs[1].started[0]).toBeGreaterThan(oscs[0].started[0]); // နောက်ကျ စသည်
    expect(ctxInstances[0].resume).toHaveBeenCalled();
  });

  it('အသံ ပိတ်ထားလျှင် လုံးဝ မထွက်ရ (oscillator မဖန်တီးရ)', () => {
    setSoundPref(false);
    expect(playChime()).toBe(false);
    expect(oscs.length).toBe(0);
  });

  it('AudioContext တစ်ခုတည်းကိုသာ ပြန်သုံးသည် (chime တိုင်း အသစ် မဖန်တီးရ)', () => {
    playChime();
    playChime();
    expect(ctxInstances.length).toBe(1);
    expect(oscs.length).toBe(4);
  });

  it('primeOnFirstGesture() သည် ပထမဆုံး gesture တွင် resume လုပ်ပြီး နောက်တစ်ခါ ထပ် မလုပ်ရ', () => {
    playChime(); // AudioContext ကို ဖန်တီး (suspended) — chime ကိုယ်တိုင်ကလည်း resume ကြည့်သည်
    const c = ctxInstances[0];
    expect(c.resume).toHaveBeenCalledTimes(1);
    const off = primeOnFirstGesture();
    c.state = 'suspended';
    window.dispatchEvent(new Event('pointerdown'));
    expect(c.resume).toHaveBeenCalledTimes(2);
    c.state = 'suspended';
    window.dispatchEvent(new Event('pointerdown'));
    expect(c.resume, 'listener ကို ဖျက်ပြီးဖြစ်ရမည် (gesture တိုင်း resume မခေါ်ရ)').toHaveBeenCalledTimes(2);
    off();
  });
});

// ------------------------------------------------------------
//  🖥️ Desktop notification — fake Notification API
// ------------------------------------------------------------
const notifications = [];
class FakeNotification {
  static permission = 'default';
  static requestPermission = vi.fn(async () => FakeNotification.permission);
  constructor(title, opts = {}) {
    this.title = title; this.opts = opts; this.onclick = null; this.closed = false;
    notifications.push(this);
  }
  close() { this.closed = true; }
}

describe('browserAlerts — Desktop notification', () => {
  beforeEach(() => {
    localStorage.clear();
    notifications.length = 0;
    FakeNotification.permission = 'default';
    FakeNotification.requestPermission.mockClear();
    vi.stubGlobal('Notification', FakeNotification);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it('Notification API မရှိလျှင် unsupported ဟု ပြန်သည် (crash မဖြစ်ရ)', () => {
    vi.unstubAllGlobals();
    expect(alertSupported()).toBe(false);
    expect(desktopState()).toBe('unsupported');
    expect(showDesktop('t', 'b')).toBe(false);
    return expect(requestDesktop()).resolves.toBe('unsupported');
  });

  it('permission တောင်းခံမှုကို user gesture ဖြင့် ခေါ်သည့်အခါ ရလဒ်ကို ပြန်ပေးသည်', async () => {
    FakeNotification.permission = 'granted';
    FakeNotification.requestPermission.mockImplementation(async () => FakeNotification.permission);
    await expect(requestDesktop()).resolves.toBe('granted');
    FakeNotification.permission = 'denied';
    await expect(requestDesktop()).resolves.toBe('denied');
  });

  it('ဖွင့်မထားလျှင် (သို့) permission မရလျှင် notification လုံးဝ မထွက်ရ', () => {
    expect(showDesktop('👤 အသစ်', 'x')).toBe(false); // မူလအတိုင်း ပိတ်
    setDesktopPref(true);
    expect(desktopState()).toBe('default');
    expect(showDesktop('👤 အသစ်', 'x')).toBe(false); // permission မတောင်းရသေး
    FakeNotification.permission = 'denied';
    expect(showDesktop('👤 အသစ်', 'x')).toBe(false);
    expect(notifications.length).toBe(0);
  });

  it('ဖွင့်ထားပြီး permission ရလျှင် — ခေါင်းစဉ်/စာ ပါ notification ထွက်ပြီး နှိပ်လျှင် callback ခေါ်သည်', () => {
    setDesktopPref(true);
    FakeNotification.permission = 'granted';
    const onClick = vi.fn();
    const focus = vi.spyOn(window, 'focus').mockImplementation(() => {});
    expect(showDesktop('👤 ကိုယ့်ထံ လွဲပြောင်းထားသော မေးမြန်းချက် အသစ်', 'ကိုဇော် · 0997', onClick)).toBe(true);
    expect(notifications.length).toBe(1);
    expect(notifications[0].title).toContain('မေးမြန်းချက် အသစ်');
    expect(notifications[0].opts.body).toBe('ကိုဇော် · 0997');
    expect(notifications[0].opts.tag).toBe('umtk-assign-inquiry'); // tag တူညီလျှင် အဟောင်းကို အစားထိုးသည်
    notifications[0].onclick();
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(focus).toHaveBeenCalled();
    expect(notifications[0].closed).toBe(true);
    focus.mockRestore();
  });
});

// ------------------------------------------------------------
//  🎯 alertAssign — အသံ + Desktop ပေါင်းစည်းမှု
// ------------------------------------------------------------
describe('browserAlerts — alertAssign (ခွဲဝေမှု အသစ်)', () => {
  beforeEach(() => {
    localStorage.clear();
    notifications.length = 0;
    oscs.length = 0;
    FakeNotification.permission = 'granted';
    vi.stubGlobal('Notification', FakeNotification);
    vi.stubGlobal('AudioContext', FakeAudioContext); // အသံ ဘက်ကိုပါ တကယ် ထွက်ကြောင်း စစ်နိုင်ရန်
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it('နှစ်မျိုးလုံး ပိတ်ထားလျှင် ဘာမှ မထွက်ရ', () => {
    setSoundPref(false);
    setDesktopPref(false);
    const r = alertAssign({ title: 'x', body: 'y' });
    expect(r).toEqual({ played: false, shown: false });
    expect(notifications.length).toBe(0);
  });

  it('အသံသာ ဖွင့်ထားလျှင် Desktop မထွက်ရ (ဆက်တင် အလိုက် တစ်ခုချင်း ခွဲထားသည်)', () => {
    setSoundPref(false);
    setDesktopPref(true);
    expect(alertAssign({ title: 'x', body: 'y' })).toEqual({ played: false, shown: true });
    expect(oscs.length, 'အသံ ပိတ်ထားလျှင် oscillator လုံးဝ မဖန်တီးရ').toBe(0);
    setSoundPref(true);
    setDesktopPref(false);
    expect(alertAssign({ title: 'x', body: 'y' })).toEqual({ played: true, shown: false });
    expect(oscs.length).toBe(2);
    expect(notifications.length).toBe(1);
  });
});
