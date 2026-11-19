// ============================================================
// 🔔 Live Chat alert bus — **တစ် browser အတွင်း** popup/အသံ တစ်ကြိမ်သာ
// ------------------------------------------------------------
//  ဝန်ထမ်းက admin tab များစွာ ဖွင့်ထားတတ်သည်။ tab တိုင်းက `/api/live-chat/alerts` ကို
//  ကိုယ်ပိုင် poll လုပ်သဖြင့် ခန်း တစ်ခု ရောက်လာလျှင် **tab တိုင်း** popup + အသံ ထွက်ခဲ့သည်။
//  ဤ module က —
//   · `claimKey`  — localStorage တွင် ပြပြီးသား key (`<threadId>:<assigned_at>`) ကို မှတ်သည်
//                   (tab အသစ် ဖွင့်လျှင်လည်း ထပ် မ တက်)
//   · `createAlertBus` — BroadcastChannel ဖြင့် tab များ ချက်ချင်း အကြောင်းကြားသည်
//                        (တစ် tab က ပြလိုက်လျှင် ကျန်တာ က ပိတ်/မှတ်)
//   · `claimChime` — စက္ကန့် အနည်းငယ်အတွင်း အသံ တစ်ချက်သာ (tab အားလုံး မြည်မနေရ)
//  localStorage မရ (private mode/quota) ဖြစ်လျှင်လည်း မကျိုးစေရ — memory fallback သုံးသည်။
// ============================================================
const LS_SEEN = 'umtk:chat:popupSeen';
const LS_CHIME = 'umtk:chat:lastChime';
const LS_PRESENCE = 'umtk:chat:lastPresence';
const CHANNEL = 'umtk-chat-alerts';
const MAX_KEYS = 300;

// localStorage မ ရနိုင်လျှင် ဤ memory buffers ကို သုံး (tab တစ်ခုအတွင်း သာ)
const mem = { seen: new Set(), chime: 0, presence: 0 };

function store() {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage;
  } catch { return null; }
}

function readSeen() {
  const ls = store();
  if (!ls) return new Set(mem.seen);
  try {
    const arr = JSON.parse(ls.getItem(LS_SEEN) || '[]');
    return new Set(Array.isArray(arr) ? arr : []);
  } catch { return new Set(); }
}

function writeSeen(set) {
  const ls = store();
  if (!ls) { mem.seen = set; return; }
  try {
    ls.setItem(LS_SEEN, JSON.stringify([...set].slice(-MAX_KEYS)));
  } catch { /* quota/private — မ စွမ်းဆောင်နိုင် */ }
}

/** key ကို ပြပြီးသား ဟု မှတ်ထားသလား */
export function hasSeen(key) {
  return readSeen().has(key);
}

/**
 * key ကို “ငါ ပြမည်” ဟု ရယူသည်။ ပြီးသား/အခြား tab က ရယူပြီးသား ဖြစ်လျှင် `false`.
 * (localStorage ရေးမှု ကို အခြေခံသဖြင့် tab များ နီးပါး တစ်ပြိုင်နက် ဖြစ်လျှင်လည်း တစ်ခုသာ ရသည်)
 */
export function claimKey(key) {
  const set = readSeen();
  if (set.has(key)) return false;
  set.add(key);
  writeSeen(set);
  return true;
}

/** အခြား tab က ပြပြီး ဖြစ်ကြောင်း သိ၍ မှတ်ရန် */
export function rememberKey(key) {
  const set = readSeen();
  if (set.has(key)) return;
  set.add(key);
  writeSeen(set);
}

export function clearSeen() {
  const ls = store();
  if (!ls) { mem.seen = new Set(); return; }
  try { ls.removeItem(LS_SEEN); } catch { /* ignore */ }
}

/** အသံ — `windowMs` အတွင်း တစ်ချက်သာ (tab အားလုံး တစ်ပြိုင်နက် မြည်မနေရ) */
export function claimChime(windowMs = 2000) {
  const now = Date.now();
  const ls = store();
  const last = ls ? Number(ls.getItem(LS_CHIME) || 0) : mem.chime;
  if (now - last < windowMs) return false;
  if (ls) { try { ls.setItem(LS_CHIME, String(now)); } catch { mem.chime = now; } }
  else mem.chime = now;
  return true;
}

/** presence heartbeat — tab တိုင်း မ ပို့ရအောင် `windowMs` အတွင်း တစ်ချက်သာ */
export function claimPresence(windowMs = 20000) {
  const now = Date.now();
  const ls = store();
  const last = ls ? Number(ls.getItem(LS_PRESENCE) || 0) : mem.presence;
  if (now - last < windowMs) return false;
  if (ls) { try { ls.setItem(LS_PRESENCE, String(now)); } catch { mem.presence = now; } }
  else mem.presence = now;
  return true;
}

/**
 * tab များ အချင်းချင်း ဆက်သွယ်ရန် (BroadcastChannel မ ရှိလျှင် no-op).
 * `onMessage(msg)` — `{ type: 'shown', key, id }` လက်ခံသည်။
 */
export function createAlertBus(onMessage) {
  if (typeof BroadcastChannel === 'undefined') {
    return { post() {}, close() {} };
  }
  let ch;
  try { ch = new BroadcastChannel(CHANNEL); } catch { return { post() {}, close() {} }; }
  ch.onmessage = (e) => { try { onMessage(e.data); } catch { /* ignore */ } };
  return {
    post(msg) { try { ch.postMessage(msg); } catch { /* ignore */ } },
    close() { try { ch.close(); } catch { /* ignore */ } },
  };
}
