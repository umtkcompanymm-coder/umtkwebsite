// ============================================================
// 💬 Live Chat ခွက် — ဖောက်သည် ↔ ဝန်ထမ်း (website)
// ------------------------------------------------------------
//  · စကားပြောခန်း စတင်ရန် နာမည် + ဖုန်း ထည့်သည် → server က token ပြန်သည်
//  · token ကို localStorage တွင် သိမ်းထားသဖြင့် page ပြောင်း/ပြန်ဝင်လျှင် စကားပြောခန်း ဆက်ရသည်
//  · **polling** (၃ စက္ကန့် တစ်ချက်) — WebSocket/SSE မလို (server/nginx ပြင်စရာ မရှိ)
//  · server က ပိတ်ထားသော ခန်း (409) ဖြစ်လျှင် စာမပို့နိုင် — “အသစ် ပြန်စ” ပေးသည်
// ============================================================
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { useLang } from '../context/LangContext.jsx';

const LS_KEY = 'umtk:livechat';
// ၃ စက္ကန့် — ဝန်ထမ်း ပြန်ချက်ကို ချက်ချင်းနီးပါး မြင်ရသည် · server rate limit (၁၀၀/မိနစ်) အတွင်း ရှိသည်
const POLL_MS = 3000;

function readStored() {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw);
    if (!v || typeof v.token !== 'string' || !/^[a-f0-9]{48}$/.test(v.token)) return null;
    return { token: v.token, name: String(v.name || ''), phone: String(v.phone || '') };
  } catch {
    return null;
  }
}

function writeStored(v) {
  try {
    if (v) localStorage.setItem(LS_KEY, JSON.stringify(v));
    else localStorage.removeItem(LS_KEY);
  } catch { /* private mode — မသိမ်းနိုင်လျှင် လက်ရှိ session တွင်သာ အလုပ်လုပ်သည် */ }
}

export default function LiveChatPanel({ onBack }) {
  const { t } = useLang();
  const [stored, setStored] = useState(readStored);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [firstMsg, setFirstMsg] = useState('');
  const [msgs, setMsgs] = useState([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [starting, setStarting] = useState(false);
  const [closed, setClosed] = useState(false);
  // 🟢 ဝန်ထမ်း တကယ် အွန်လိုင်း/အော့ဖ်လိုင်း — server က chat_presence heartbeat ဖြင့် ဆုံးဖြတ်သည်
  // (ယခင် widget ခေါင်းစဉ်တွင် အမြဲ “အွန်လိုင်း” ဟု ပြခဲ့သည် — ဖောက်သည်ကို မှားယွင်းစွာ ကတိပေးနေခြင်း)
  const [staffOnline, setStaffOnline] = useState(null);
  const [err, setErr] = useState('');
  const listRef = useRef(null);
  const lastIdRef = useRef(0);

  const poll = useCallback(async () => {
    if (!stored) return;
    try {
      const j = await api.get(`/api/public/chat/${stored.token}/messages?after=${lastIdRef.current}`);
      const list = Array.isArray(j.messages) ? j.messages : [];
      if (list.length) {
        lastIdRef.current = list[list.length - 1].id;
        setMsgs((prev) => {
          const seen = new Set(prev.map((m) => m.id));
          return [...prev, ...list.filter((m) => !seen.has(m.id))];
        });
      }
      setClosed(j.thread && j.thread.status !== 'open');
      setStaffOnline(typeof j.staff_online === 'boolean' ? j.staff_online : null);
      setErr('');
    } catch (e) {
      // 404 — token အဟောင်း (DB ရှင်းခံရ/ဖျက်ခံရ) → စကားပြောခန်း အသစ် ပြန်စရန်
      if (e && e.status === 404) {
        writeStored(null);
        setStored(null);
        setErr(t('စကားပြောခန်း မတွေ့ပါ — အသစ် ပြန်စပါ'));
      }
      // ကျန် error (network) — နောက် poll တွင် ပြန်ကြိုးစားမည် (popup ဖြင့် မနှောင့်ယှက်)
    }
  }, [stored, t]);

  // polling — token ရှိမှသာ · panel ပေါ်နေစဉ် (component mounted) သာ
  useEffect(() => {
    if (!stored) return undefined;
    poll();
    // ⚡ 2026-12-03 (performance အဆင့် ၅) — tab ကို နောက်ခံ ထားလျှင် ၃ စက္ကန့်တိုင်း မ ခေါ်ရ
    //    (၃s poll သည် အိပ်ထားသည့် tab တွင်လည် ဆက်ပြေးလျှင် server load · battery ပို) —
    //    server ၏ chat-presence heartbeat (အွန်လိုင်း/အော့ဖ်လိုင်း) က သီးခြား ဆက်လုပ်သည် ·
    //    tab ပြန် ပေါ်လာချိန်တွင် ချက်ချင်း poll (visibilitychange)
    const id = setInterval(() => { if (!document.hidden) poll(); }, POLL_MS);
    const onVis = () => { if (!document.hidden) poll(); };
    document.addEventListener('visibilitychange', onVis);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', onVis); };
  }, [stored, poll]);

  useEffect(() => {
    if (listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight;
  }, [msgs]);

  const start = async () => {
    if (starting) return;
    if (!name.trim() || !phone.trim()) {
      setErr(t('⚠️ နာမည် နှင့် ဖုန်းနံပါတ် နှစ်ခုလုံး ထည့်ပေးပါ'));
      return;
    }
    setStarting(true);
    setErr('');
    try {
      const j = await api.post('/api/public/chat/start', {
        name: name.trim(),
        phone: phone.trim(),
        message: firstMsg.trim(),
      });
      if (typeof j.staff_online === 'boolean') setStaffOnline(j.staff_online);
      const v = { token: j.token, name: name.trim(), phone: phone.trim() };
      writeStored(v);
      lastIdRef.current = 0;
      setMsgs([]);
      setStored(v);
      setFirstMsg('');
    } catch (e) {
      setErr(e.message || t('ပို့၍ မရပါ — ခဏအကြာတွင် ပြန်ကြိုးစားပါ'));
    } finally {
      setStarting(false);
    }
  };

  const send = async () => {
    const body = input.trim();
    if (!body || busy || !stored) return;
    setBusy(true);
    setErr('');
    try {
      const j = await api.post(`/api/public/chat/${stored.token}/messages`, { body });
      setInput('');
      if (j.message && j.message.id) {
        lastIdRef.current = Math.max(lastIdRef.current, j.message.id);
        setMsgs((prev) => (prev.some((m) => m.id === j.message.id) ? prev : [...prev, j.message]));
      }
    } catch (e) {
      if (e && e.status === 409) setClosed(true);
      else setErr(e.message || t('ပို့၍ မရပါ — ခဏအကြာတွင် ပြန်ကြိုးစားပါ'));
    } finally {
      setBusy(false);
    }
  };

  const restart = () => {
    writeStored(null);
    setStored(null);
    setMsgs([]);
    lastIdRef.current = 0;
    setClosed(false);
    setErr('');
  };

  // ---------- စကားပြောခန်း မရှိသေး — နာမည်/ဖုန်း ပုံစံ ----------
  if (!stored) {
    return (
      <div className="lc-body">
        <div className={`lc-status${staffOnline ? ' online' : ' offline'}`}>
          <i className="lc-dot" />
          {staffOnline
            ? t('ဝန်ထမ်း အွန်လိုင်း')
            : t('ဝန်ထမ်း အော့ဖ်လိုင်း — စာ ထားခဲ့နိုင်ပါသည်')}
        </div>
        <div className="lc-intro">{t('ဝန်ထမ်းနှင့် တိုက်ရိုက် စကားပြောပါ — မေးခွန်း ရိုက်ထည့်လိုက်ရင် ချက်ချင်း ပြန်ဖြေပါမည်။')}</div>
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder={t('နာမည်')} maxLength={120} disabled={starting} />
        <input className="input" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder={t('ဖုန်းနံပါတ်')} inputMode="tel" maxLength={40} disabled={starting} />
        <input className="input" value={firstMsg} onChange={(e) => setFirstMsg(e.target.value)} placeholder={t('မက်ဆေ့ချ် (မလိုလျှင် ချန်)')} maxLength={2000} disabled={starting} />
        {err && <div className="lc-err" role="alert">{err}</div>}
        <button type="button" className="ai-chat-send" style={{ width: '100%' }} onClick={start} disabled={starting || !name.trim() || !phone.trim()}>
          {starting ? t('ချိတ်ဆက်နေသည်…') : `💬 ${t('စကားပြော စတင်မည်')}`}
        </button>
        {onBack && (
          <button type="button" className="lc-link" onClick={onBack}>🤖 {t('AI လက်ထောက်သို့ ပြန်')}</button>
        )}
      </div>
    );
  }

  // ---------- စကားပြောခန်း ----------
  return (
    <div className="lc-body lc-body-chat">
      <div className={`lc-status${staffOnline ? ' online' : ' offline'}`}>
        <i className="lc-dot" />
        {staffOnline
          ? t('ဝန်ထမ်း အွန်လိုင်း')
          : t('ဝန်ထမ်း အော့ဖ်လိုင်း — စာ ထားခဲ့နိုင်ပါသည်')}
      </div>
      <div className="lc-list" ref={listRef}>
        {!msgs.length && <div className="lc-empty">{t('ဝန်ထမ်း ပြန်ဖြေရန် စောင့်နေသည်…')}</div>}
        {msgs.map((m) => (
          m.sender === 'system' ? (
            // ⚙️ စနစ် စာ (အလုပ်ချိန်ပြင် ပြန်ကြားစာ) — ဝန်ထမ်း စာ မဟုတ်ကြောင်း ခွဲပြ
            <div key={m.id} className="lc-system">{m.body}</div>
          ) : (
            <div key={m.id} className={`ai-msg ${m.sender === 'staff' ? 'bot' : 'user'}`}>
              <div className="ai-msg-text">{m.body}</div>
              <div className="lc-meta">
                {m.sender === 'staff' ? `👤 ${m.sender_name || t('ဝန်ထမ်း')} · ` : ''}
                {new Date(m.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              </div>
            </div>
          )
        ))}
      </div>
      {err && <div className="lc-err" role="alert">{err}</div>}
      {closed ? (
        <div className="lc-closed">
          <div>{t('ဤ စကားပြောခန်းကို ပိတ်ထားပါသည်။')}</div>
          <button type="button" className="ai-chat-send" style={{ width: '100%' }} onClick={restart}>💬 {t('အသစ် ပြန်စမည်')}</button>
        </div>
      ) : (
        <div className="ai-chat-input-row">
          <input
            className="input ai-chat-input"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') send(); }}
            placeholder={t('စာ ရိုက်ပါ…')}
            maxLength={2000}
          />
          <button type="button" className="ai-chat-send" onClick={send} disabled={busy || !input.trim()} aria-label={t('ပို့မည်')}>
            <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M2.01 21L23 12 2.01 3 2 10l15 2-15 2z" /></svg>
          </button>
        </div>
      )}
      <div className="lc-foot">
        {onBack && <button type="button" className="lc-link" onClick={onBack}>🤖 {t('AI လက်ထောက်သို့ ပြန်')}</button>}
        <button type="button" className="lc-link" onClick={restart}>{t('အသစ် ပြန်စမည်')}</button>
      </div>
    </div>
  );
}
