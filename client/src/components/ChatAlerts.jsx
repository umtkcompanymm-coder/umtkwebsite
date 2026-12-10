// ============================================================
// 🔔 Live Chat အသိပေးချက် — **admin စာမျက်နှာ တိုင်းတွင်** (AdminLayout)
// ------------------------------------------------------------
//  · ယခင် popup သည် ChatInbox (/app/chat) ဖွင့်ထားမှသာ တက်ခဲ့သည် → ဒက်ရှ်ဘုတ်/မြေပုံ/ရောင်းဝယ်မှု
//    စာမျက်နှာ တွင်ရှိစဉ် ခန်း ရောက်လာလျှင် မ သိနိုင်။ ဤ component က layout အဆင့်တွင် တပ်ဆင်သည်။
//  · ရင်းမြစ် — `GET /api/live-chat/alerts` (filter နှင့် ကင်းလွတ် · server က ၉၀ စက္ကန့် timeout sweep ပါ မောင်း)
//  · ခန်း တစ်ခုလျှင် assignment အကြိမ် တစ်ခုအတွက် **တစ်ကြိမ်သာ** popup/အသံ (`id:assigned_at`)
//  · အွန်လိုင်း heartbeat (၃၀ စက္ကန့်) ကိုလည်း ဤနေရာတွင်သာ လုပ်သည် — မည်သည့် စာမျက်နှာ ဖြစ်စေ
//    ဝန်ထမ်း အလုပ်ချိန်အတွင်း ရှိနေလျှင် အွန်လိုင်း ဟု သတ်မှတ် (auto-assign က ဤအချက်ကို သုံး)
// ============================================================
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useLang } from '../context/LangContext.jsx';
import { useToast } from './Toast.jsx';
import { can } from '../lib/permissions.js';
import { playChime, showDesktop, primeOnFirstGesture } from '../lib/browserAlerts.js';
import { claimKey, rememberKey, claimChime, claimPresence, createAlertBus } from '../lib/chatAlertBus.js';

const POLL_VISIBLE_MS = 5000;   // tab မြင်နေလျှင် (popup မြန်ရန်)
const POLL_HIDDEN_MS = 15000;   // tab နောက်ခံ (server ကို မ နှောင့်ရ)
const HEARTBEAT_MS = 30000;
const POPUP_TIMEOUT_S = 90;     // server က ဤ ကာလ အတွင်း မ ဖွင့်လျှင် ပြန်လွှဲ

export default function ChatAlerts() {
  const { user } = useAuth();
  const { t } = useLang();
  const { toast } = useToast();
  const navigate = useNavigate();
  const allowed = can(user?.permissions, 'chat.manage');

  const [popup, setPopup] = useState(null);   // { id, visitor_name, visitor_phone, last_body, mode }
  const [left, setLeft] = useState(POPUP_TIMEOUT_S);
  const seenRef = useRef(new Set());          // ပြပြီးသား key (id:assigned_at) — ဤ tab အတွင်း
  const busRef = useRef(null);                // 📡 tab များ အချင်းချင်း (BroadcastChannel)
  const unreadRef = useRef(null);

  // 🔊 ပထမဆုံး နှိပ်/ရိုက်မှုတွင် AudioContext ကို ဖွင့် (browser policy)
  useEffect(() => primeOnFirstGesture(), []);

  // 💚 presence heartbeat — အွန်လိုင်း ဝန်ထမ်း ဟု သတ်မှတ်ရန် (tab ပိတ်/နောက်ခံ တွင် ရပ်)
  useEffect(() => {
    if (!allowed) return undefined;
    let stopped = false;
    const beat = () => {
      if (stopped || document.hidden) return;
      // tab များစွာ ဖွင့်ထားလျှင် တစ်ခုသာ ပို့ (၂၀ စက္ကန့် အတွင်း)
      if (!claimPresence(20000)) return;
      api.post('/api/live-chat/presence', {}).catch(() => {});
    };
    beat();
    const id = setInterval(beat, HEARTBEAT_MS);
    const onVisible = () => { if (!document.hidden) beat(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      stopped = true;
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [allowed]);

  // 🔔 poll — အသစ် ရောက်လာသည့် ခန်း → popup + အသံ + desktop
  const poll = useCallback(async () => {
    try {
      const j = await api.get('/api/live-chat/alerts');
      // 🔑 key = ခန်း id + assignment အကြိမ် — ပြန်လွှဲခံရလျှင် (timeout ပြီး ပြန်ခွဲ · ခေါ်ယူခံရ)
      //    assignment အသစ် ဖြစ်သဖြင့် ၉၀ စက္ကန့် အသစ် ပြန်စ → popup လည်း ပြန် တက်ရမည်
      const keyOf = (a) => `${a.id}:${a.assigned_at || 'open'}`;
      const fresh = [
        ...(j.mine || []).map((a) => ({ ...a, mode: 'mine' })),
        ...(j.open || []).map((a) => ({ ...a, mode: 'open' })),
      ].filter((a) => !seenRef.current.has(keyOf(a)));
      const total = j.unread_total || 0;
      const prev = unreadRef.current;
      unreadRef.current = total;

      // 📡 တစ် browser အတွင်း **တစ် tab သာ** ပြရန် — key ကို claim (localStorage) လုပ်သည်
      let first = null;
      for (const a of fresh) {
        const k = keyOf(a);
        seenRef.current.add(k);
        if (first) { rememberKey(k); continue; }      // တစ်ချိန်တည်း က ခန်း ၂ ခု — ကျန် ကို မှတ်သာ
        if (claimKey(k)) { first = a; } else { /* အခြား tab က ပြပြီး */ }
      }

      if (first) {
        setPopup(first);
        if (claimChime(2500)) playChime();            // tab အားလုံး မြည်မနေရ
        busRef.current?.post({ type: 'shown', key: keyOf(first), id: first.id });
        showDesktop(
          first.mode === 'mine' ? t('သင့်ထံ စကားပြောခန်း အသစ် ရောက်လာသည်') : t('Website Live Chat — စာ အသစ်'),
          `${first.visitor_name || t('ဖောက်သည်')}: ${first.last_body || ''}`,
          () => navigate(`/app/chat?thread=${first.id}`),
        );
      } else if (!fresh.length && prev !== null && total > prev) {
        // ဖွင့်ထားပြီးသား ခန်းတွင် စာ အသစ် — ခန်း အသစ် မ ဟုတ်သဖြင့် popup မ တက်, အသံ သာ
        if (claimChime(2500)) playChime();
      }
    } catch { /* network ပြတ် — နောက် tick တွင် ပြန်ကြိုးစား */ }
  }, [navigate, t]);

  useEffect(() => {
    if (!allowed) return undefined;
    let alive = true;
    let timer = null;
    // 📡 tab များ အချင်းချင်း — တစ် tab ပြလိုက်လျှင် ကျန် tab က မှတ်ပြီး popup ပိတ်
    busRef.current = createAlertBus((msg) => {
      if (!msg || msg.type !== 'shown' || !msg.key) return;
      rememberKey(msg.key);
      seenRef.current.add(msg.key);
      setPopup((p) => (p && p.id === msg.id ? null : p));
    });
    const tick = async () => {
      if (!alive) return;
      // ⚡ 2026-12-03 (performance အဆင့် ၅) — tab ကို နောက်ခံ ထားလျှင် alerts ကို မ ဆွဲရ
      //    (ယခင် tick သည် hidden tab တွင်လည် `/alerts` ကို ခေါ်ခဲ့) — visibilitychange တွင် ချက်ချင်း poll
      if (!document.hidden) await poll();
      if (!alive) return;
      // 🎲 tab များ တစ်ချိန်တည်း poll မ ဖြစ်စေရန် jitter (claim race ကို လျှော့)
      const base = document.hidden ? POLL_HIDDEN_MS : POLL_VISIBLE_MS;
      timer = setTimeout(tick, base + Math.floor(Math.random() * 1200));
    };
    tick();
    const onVisible = () => { if (!document.hidden && alive) poll(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
      busRef.current?.close();
      busRef.current = null;
    };
  }, [allowed, poll]);

  // ⏳ ကျွန်ုပ်ထံ ခွဲပေးခံရသော ခန်း — ၉၀ စက္ကန့် countdown (ကုန်လျှင် popup ပိတ် · server က ပြန်လွှဲမည်)
  useEffect(() => {
    if (!popup || popup.mode !== 'mine') return undefined;
    setLeft(POPUP_TIMEOUT_S);
    const id = setInterval(() => {
      setLeft((s) => {
        if (s <= 1) { setPopup(null); return POPUP_TIMEOUT_S; }
        return s - 1;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [popup]);

  // 🤝 လက်ခံ — server က atomic → ခန်း ဖွင့်ရန် chat စာမျက်နှာ သို့
  const accept = async () => {
    const p = popup;
    setPopup(null);
    try {
      await api.post(`/api/live-chat/threads/${p.id}/assign`, { assign: true });
      toast(t('သင်သည် ဤ စကားပြောခန်းကို လက်ခံပြီးပါပြီ'));
      navigate(`/app/chat?thread=${p.id}`);
    } catch (e) {
      // 409 — အခြားသူ အလျင် လက်ခံ/ကိုင်ထားသည်
      toast(e.message, 'error');
    }
  };

  // 🙅 မအားပါ လွှဲ — reason: busy (timeline/activity တွင် မှတ်)
  const release = async () => {
    const p = popup;
    setPopup(null);
    try {
      await api.post(`/api/live-chat/threads/${p.id}/assign`, { assign: false, reason: 'busy' });
      toast(t('လွှဲပြီးပါပြီ — အခြားဝန်ထမ်း လက်ခံနိုင်သည်'));
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  if (!allowed || !popup) return null;

  return (
    <div
      role="dialog"
      aria-label={t('စကားပြောခန်း အသစ်')}
      style={{
        position: 'fixed', right: 18, bottom: 18, zIndex: 4000, width: 320,
        maxWidth: 'calc(100vw - 36px)', padding: 14,
        // 🌗 ကာလာ — hard-coded အဖြူ/အမည်း မ သုံးရ: dark mode တွင် စာ အဖြူ + နောက်ခံ အဖြူ ဖြစ်၍
        //    စာ မ မြင်ရ (popup ကို AdminLayout တွင် မည်သည့် ကာလာ mode တွင်မဆို ပြသည်)
        background: 'var(--surface, #fff)', color: 'var(--text, #0f172a)',
        borderRadius: 12, border: '1px solid var(--border, #e2e8f0)',
        boxShadow: 'var(--shadow, 0 10px 30px rgba(15,23,42,.25))',
        lineHeight: 1.55,   // မြန်မာ စာ ထပ် စာလုံး (အပေါ်/အောက် သင်္ကေတ) မ ညပ်/မ ဖြတ်ရ
      }}
    >
      <div className="row-between" style={{ marginBottom: 6 }}>
        <b>💬 {t('စကားပြောခန်း အသစ်')}</b>
        <button type="button" className="icon-btn" aria-label={t('ပိတ်မည်')} onClick={() => setPopup(null)}>✕</button>
      </div>
      <div className="text-sm" style={{ marginBottom: 2 }}>
        <b>{popup.visitor_name || t('ဖောက်သည်')}</b>
        {popup.visitor_phone ? ` · ${popup.visitor_phone}` : ''}
      </div>
      <div className="text-sm muted" style={{ marginBottom: 10, overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' }}>
        {popup.last_body || t('စာ အသစ်')}
      </div>
      <div className="text-xs muted" style={{ marginBottom: 8 }}>
        {popup.mode === 'mine'
          ? <>⏳ {t('၉၀ စက္ကန့် အတွင်း မ ဖွင့်လျှင် အလိုအလျောက် လွှဲမည်')} · {left}s</>
          : <>🔔 {t('အွန်လိုင်း ဝန်ထမ်း တစ်ဦး လက်ခံရန် လိုသည်')}</>}
      </div>
      <div className="row" style={{ gap: 6 }}>
        <button type="button" className="btn btn-sm btn-primary" onClick={accept}>{t('လက်ခံမည်')}</button>
        {popup.mode === 'mine' ? (
          <button type="button" className="btn btn-sm btn-outline" onClick={release}>{t('မအားပါ — လွှဲမည်')}</button>
        ) : (
          <button type="button" className="btn btn-sm btn-outline" onClick={() => setPopup(null)}>{t('ပိတ်မည်')}</button>
        )}
      </div>
    </div>
  );
}
