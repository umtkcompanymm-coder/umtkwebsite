// ============================================================
// 💬 Website Live Chat — ဝန်ထမ်း inbox (/app/chat)
// ------------------------------------------------------------
//  · ဘယ်ဘက် — စကားပြောခန်း စာရင်း (မဖတ်ရသေး 🔴 badge · နောက်ဆုံး စာ preview · လက်ခံထားသူ)
//  · ညာဘက် — ရွေးထားသော ခန်း၏ စာများ + ပြန်ချက် ရိုက်ကွက် + ဖွင့်/ပိတ် + လက်ခံ/လွှတ်
//  · polling ၃ စက္ကန့် (website widget နှင့် တူညီ) — WebSocket မလို
//  · 🔔 စာ အသစ် ရောက်လျှင် အသံ + Desktop notification + tab title (browserAlerts — မိတ္တူ မဖန်တီးရ)
//  · 💚 ၃၀ စက္ကန့်တစ်ချက် heartbeat — website widget က “ဝန်ထမ်း အွန်လိုင်း/အလုပ်ချိန်ပြင်” ကို
//       ဤအချက်ဖြင့် ဆုံးဖြတ်သည် (မဖွင့်ထားလျှင် ဖောက်သည် အတွက် အော့ဖ်လိုင်း ဖြစ်သည်)
// ============================================================
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, fmtDateTime } from '../../api.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { useLang } from '../../context/LangContext.jsx';
import { useToast } from '../../components/Toast.jsx';
import { useConfirm } from '../../components/ConfirmDialog.jsx';
import Pagination from '../../components/Pagination.jsx';
import SearchableSelect from '../../components/SearchableSelect.jsx';
import { IconMail, IconTrash } from '../../components/Icons.jsx';
import {
  playChime, showDesktop, primeOnFirstGesture,
  soundEnabled, setSoundPref, desktopEnabled, setDesktopPref, desktopState, requestDesktop,
} from '../../lib/browserAlerts.js';

const POLL_MS = 3000;
// ၃၀ စက္ကန့် — server က ၉၀ စက္ကန့် အတွင်း တွေ့လျှင် အွန်လိုင်းဟု ယူသည် (နှစ်ခါ လွတ်သွားလည်း မပြတ်စေရ)
const HEARTBEAT_MS = 30000;

export default function ChatInbox() {
  const { t } = useLang();
  const { user } = useAuth();
  const { toast } = useToast();
  const confirm = useConfirm();

  const [status, setStatus] = useState('open');
  // 🤝 တာဝန် အလိုက် စစ်ထုတ်ခြင်း — '' = အားလုံး · 'me' = ကျွန်ုပ်၏ · 'unassigned' = မလက်ခံရသေး
  const [assignScope, setAssignScope] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState({ items: [], total: 0 });
  const [activeId, setActiveId] = useState(null);
  const [thread, setThread] = useState(null);
  const [msgs, setMsgs] = useState([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  // 🔔 အသိပေးချက် ဆက်တင် (device အလိုက် — browserAlerts က localStorage တွင် သိမ်း)
  const [sound, setSound] = useState(soundEnabled);
  const [desktop, setDesktop] = useState(desktopEnabled);
  const [deskState, setDeskState] = useState(desktopState);
  const listRef = useRef(null);
  const lastIdRef = useRef(0);
  // polling callback များက အသစ်ဆုံး state ကို ဖတ်နိုင်ရန် ref
  const activeRef = useRef(null);
  activeRef.current = activeId;
  // မဖတ်ရသေး စာ စုစုပေါင်း — တိုးလာမှ အသံ/notification ထွက်ရန် (poll တစ်ချက်စီ မထွက်စေရ)
  const unreadRef = useRef(null);
  const titleRef = useRef('');

  const loadThreads = useCallback(async () => {
    const params = new URLSearchParams({ page, per_page: 20 });
    if (status) params.set('status', status);
    if (assignScope) params.set('assigned', assignScope);
    try {
      const res = await api.get(`/api/live-chat/threads?${params}`);
      setData(res);
    } catch (e) {
      setErr(e.message);
    }
  }, [page, status, assignScope]);

  const loadMessages = useCallback(async () => {
    const id = activeRef.current;
    if (!id) return;
    try {
      const res = await api.get(`/api/live-chat/threads/${id}/messages?after=${lastIdRef.current}`);
      setThread(res.thread);
      const list = Array.isArray(res.messages) ? res.messages : [];
      if (list.length) {
        lastIdRef.current = list[list.length - 1].id;
        setMsgs((prev) => {
          const seen = new Set(prev.map((m) => m.id));
          return [...prev, ...list.filter((m) => !seen.has(m.id))];
        });
      }
      setErr('');
    } catch (e) {
      if (e.status === 404) {
        setActiveId(null);
        setThread(null);
        setMsgs([]);
      } else setErr(e.message);
    }
  }, []);

  // စာရင်း — filter/page ပြောင်းတိုင်း
  useEffect(() => { loadThreads(); }, [loadThreads]);

  // စကားပြောခန်း ရွေးလိုက်လျှင် အဟောင်း စာများ ရှင်းပြီး အစကနေ ဆွဲ
  useEffect(() => {
    setMsgs([]);
    lastIdRef.current = 0;
    setThread(null);
    loadMessages();
  }, [activeId, loadMessages]);

  // polling — ၃ စက္ကန့်
  useEffect(() => {
    const id = setInterval(() => {
      loadThreads();
      loadMessages();
    }, POLL_MS);
    return () => clearInterval(id);
  }, [loadThreads, loadMessages]);

  // 💚 ဝန်ထမ်း အွန်လိုင်း heartbeat — inbox ဖွင့်ထားချိန် (tab ပိတ်လျှင် ရပ် → အော့ဖ်လိုင်း ဖြစ်သည်)
  useEffect(() => {
    let stopped = false;
    const beat = () => {
      if (stopped || document.hidden) return;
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
  }, []);

  // 🔊 ပထမဆုံး နှိပ်/ရိုက်မှုတွင် AudioContext ကို ဖွင့် (browser policy — မဖွင့်ထားလျှင် အသံ မထွက်)
  useEffect(() => primeOnFirstGesture(), []);

  // 🔔 စာ အသစ် တိုးလာလျှင် — အသံ + Desktop notification + tab title
  useEffect(() => {
    const total = (data.items || []).reduce((s, x) => s + (x.staff_unread || 0), 0);
    const prev = unreadRef.current;
    unreadRef.current = total;
    if (prev !== null && total > prev) {
      const latest = (data.items || []).find((x) => x.staff_unread > 0);
      playChime();
      showDesktop(
        t('Website Live Chat — စာ အသစ်'),
        `${latest?.visitor_name || t('ဖောက်သည်')}: ${latest?.last_body || ''}`,
        () => { if (latest?.id) setActiveId(latest.id); },
      );
    }
    // 📑 tab title — မဖတ်ရသေး အရေအတွက် (တခြား tab မှာလည်း သိနိုင်ရန်)
    if (!titleRef.current) titleRef.current = document.title;
    document.title = total > 0 ? `(${total}) ${t('Website Live Chat')}` : titleRef.current;
  }, [data.items, t]);

  // unmount — title ကို မူလအတိုင်း ပြန်ထား
  useEffect(() => () => { if (titleRef.current) document.title = titleRef.current; }, []);

  useEffect(() => {
    if (listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight;
  }, [msgs]);

  const toggleSound = () => {
    const next = !sound;
    setSoundPref(next);
    setSound(next);
    if (next) playChime(); // ဖွင့်လိုက်ကြောင်း ကိုယ်တိုင် ကြားရစေရန်
  };

  const toggleDesktop = async () => {
    if (desktop) {
      setDesktopPref(false);
      setDesktop(false);
      return;
    }
    if (deskState !== 'granted') {
      const p = await requestDesktop();
      setDeskState(p);
      if (p !== 'granted') {
        toast(t('ဘရောက်ဇာက အသိပေးချက် ခွင့်မပြုထားပါ — browser ဆက်တင်တွင် ဖွင့်ပါ'), 'warning');
        return;
      }
    }
    setDesktopPref(true);
    setDesktop(true);
    toast(t('Desktop အသိပေးချက် ဖွင့်ပြီးပါပြီ'));
  };

  // 🔒 ဤခန်းကို အခြားသူ လက်ခံထားသလား — ထိုသို့ဖြစ်လျှင် စာ မ ပို့နိုင်ရ (ခေါ်ယူမှ ပို့နိုင်)
  const lockedByOther = !!(thread && thread.assigned_to && user && thread.assigned_to !== user.id);
  const assigneeName = thread?.assignee_name || t('အခြား ဝန်ထမ်း');

  const postMessage = async (body, takeover = false) => {
    const j = await api.post(`/api/live-chat/threads/${activeId}/messages`, takeover ? { body, takeover: true } : { body });
    setInput('');
    if (j.message && j.message.id) {
      lastIdRef.current = Math.max(lastIdRef.current, j.message.id);
      setMsgs((prev) => (prev.some((m) => m.id === j.message.id) ? prev : [...prev, j.message]));
    }
    if (takeover) {
      setThread((th) => (th ? { ...th, assigned_to: user?.id ?? null, assignee_name: user?.full_name || user?.username || null } : th));
      toast(t('ခေါ်ယူပြီး ပြန်ပါပြီ — ဤခန်းကို သင်က ဆက်တာဝန်ယူထားသည်'));
    }
    loadThreads();
  };

  const send = async () => {
    const body = input.trim();
    if (!body || busy || !activeId) return;
    setBusy(true);
    try {
      await postMessage(body);
    } catch (e) {
      // 409 — အခြားသူ လက်ခံထားသောကြောင့် ကျခြင်း ဖြစ်နိုင် → ခေါ်ယူမည်လား မေး
      if (e.status === 409) {
        loadMessages();
        const ok = await confirm({
          title: t('ခေါ်ယူပြီး ပြန်မည်လား?'),
          message: t('ဤခန်းကို အခြားသူ လက်ခံထားသည်။ သင်က ခေါ်ယူပြီး ပြန်လျှင် တာဝန် သင့်ထံ ရောက်မည်။'),
          okText: t('ခေါ်ယူပြီး ပို့မည်'),
        });
        if (ok) {
          try {
            await postMessage(body, true);
          } catch (e2) {
            toast(e2.message, 'error');
          }
        }
        return;
      }
      toast(e.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const setThreadStatus = async (s) => {
    if (!activeId) return;
    try {
      await api.patch(`/api/live-chat/threads/${activeId}`, { status: s });
      toast(t('ပြောင်းပြီးပါပြီ'));
      setThread((th) => (th ? { ...th, status: s } : th));
      loadThreads();
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  // 🤝 လက်ခံ / လွှတ် — ဝန်ထမ်း တစ်ဦးသာ တာဝန်ယူနိုင်ရန် (အခြားသူ လက်ခံလိုက်လျှင် သူ့အစား ဖြစ်သည်)
  const mine = !!(thread && user && thread.assigned_to === user.id);
  const toggleAssign = async () => {
    if (!activeId) return;
    try {
      const j = await api.post(`/api/live-chat/threads/${activeId}/assign`, { assign: !mine });
      setThread((th) => (th ? { ...th, assigned_to: j.thread?.assigned_to ?? null, assignee_name: j.assignee_name || null } : th));
      toast(mine ? t('လက်ခံမှု လွှတ်ပြီးပါပြီ') : t('သင်သည် ဤ စကားပြောခန်းကို လက်ခံပြီးပါပြီ'));
      loadThreads();
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  const remove = async (id) => {
    if (!(await confirm({ title: t('ဖျက်မည်'), message: t('ဖျက်မည်လား?'), danger: true, okText: t('ဖျက်မည်') }))) return;
    try {
      await api.del(`/api/live-chat/threads/${id}`);
      if (id === activeId) setActiveId(null);
      loadThreads();
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  const pick = (id) => {
    if (id === activeId) return;
    setActiveId(id);
    setInput('');
  };

  return (
    <div>
      <div className="row-between mb-4">
        <div>
          <h1 style={{ marginBottom: 2 }}>💬 {t('Website Live Chat')}</h1>
          <div className="muted text-sm">
            {t('Website မှ ဖောက်သည်များ ဝန်ထမ်းနှင့် တိုက်ရိုက် စကားပြောသည့် စာများ — ၃ စက္ကန့်တစ်ချက် အလိုအလျောက် ပြန်စစ်သည်')}
          </div>
        </div>
        <div className="row" style={{ gap: 6 }}>
          {/* 🔔 ဆက်တင် — ဤ browser/device တွင်သာ (device အလိုက်) */}
          <button
            type="button"
            className="btn btn-sm btn-outline"
            onClick={toggleSound}
            aria-pressed={sound}
            title={t('အသံ ဖွင့်/ပိတ်')}
          >{sound ? '🔊' : '🔇'}</button>
          <button
            type="button"
            className="btn btn-sm btn-outline"
            onClick={toggleDesktop}
            aria-pressed={desktop}
            title={t('Desktop အသိပေးချက်')}
          >🖥️</button>
          <SearchableSelect
            options={[{ value: 'open', label: t('ဖွင့်ထား') }, { value: 'closed', label: t('ပိတ်ထား') }]}
            value={status}
            onChange={(v) => { setStatus(v); setPage(1); }}
            emptyLabel={t('အားလုံး')}
            placeholder={t('အခြေအနေ')}
          />
          {/* 🤝 တာဝန် အလိုက် — ကျွန်ုပ်၏ ခန်းများ / မလက်ခံရသေး */}
          <SearchableSelect
            options={[
              { value: 'me', label: t('ကျွန်ုပ်၏ ခန်းများ') },
              { value: 'unassigned', label: t('မလက်ခံရသေး') },
            ]}
            value={assignScope}
            onChange={(v) => { setAssignScope(v === 'all' ? '' : v); setPage(1); }}
            emptyLabel={t('တာဝန် အားလုံး')}
            placeholder={t('တာဝန်')}
          />
        </div>
      </div>

      {err && <div className="lc-err" role="alert" style={{ margin: '0 0 10px' }}>{err}</div>}

      <div className="ci-wrap">
        {/* ---- စကားပြောခန်း စာရင်း ---- */}
        <div className="ci-side">
          <div className="ci-side-head">
            <span>{t('စကားပြောခန်းများ')}</span>
            <span className="muted text-xs">{data.total}</span>
          </div>
          <div className="ci-list">
            {data.items.map((th) => (
              <button
                key={th.id}
                type="button"
                className={`ci-item${th.id === activeId ? ' active' : ''}`}
                onClick={() => pick(th.id)}
              >
                <div className="ci-item-top">
                  <span className="ci-name">{th.visitor_name || t('ဖောက်သည်')}</span>
                  {th.staff_unread > 0 && <span className="ci-unread">{th.staff_unread}</span>}
                </div>
                <div className="ci-phone">{th.visitor_phone}</div>
                <div className="ci-preview">
                  {th.last_sender === 'staff' ? `👤 ${t('ဝန်ထမ်း')}: ` : ''}{th.last_body || ''}
                </div>
                <div className="ci-time">
                  {fmtDateTime(th.last_message_at)}
                  {th.assignee_name ? ` · 🤝 ${th.assignee_name}` : ''}
                </div>
              </button>
            ))}
            {!data.items.length && <div className="ci-empty">{t('စကားပြောခန်း မရှိသေးပါ')}</div>}
          </div>
          <div className="ci-pager">
            <Pagination page={page} perPage={20} total={data.total} onPage={setPage} />
          </div>
        </div>

        {/* ---- စာများ ---- */}
        <div className="ci-main">
          {!activeId ? (
            <div className="ci-placeholder"><IconMail /><div>{t('စကားပြောခန်း တစ်ခု ရွေးပါ')}</div></div>
          ) : (
            <>
              <div className="ci-main-head">
                <div>
                  <div className="bold">{thread?.visitor_name || t('ဖောက်သည်')}</div>
                  <div className="muted text-sm">
                    {thread?.visitor_phone || ''}
                    {thread?.created_at ? ` · ${fmtDateTime(thread.created_at)}` : ''}
                  </div>
                  <div className={`ci-assign${mine ? ' mine' : ''}`}>
                    🤝 {thread?.assignee_name || t('မလက်ခံရသေး')}
                  </div>
                </div>
                <div className="row" style={{ gap: 6 }}>
                  <button type="button" className="btn btn-sm btn-outline" onClick={toggleAssign}>
                    {mine ? t('လွှတ်မည်') : t('လက်ခံမည်')}
                  </button>
                  {thread?.status === 'open' ? (
                    <button type="button" className="btn btn-sm btn-outline" onClick={() => setThreadStatus('closed')}>{t('ပိတ်မည်')}</button>
                  ) : (
                    <button type="button" className="btn btn-sm btn-outline" onClick={() => setThreadStatus('open')}>{t('ပြန်ဖွင့်မည်')}</button>
                  )}
                  <button type="button" className="icon-btn danger" title={t('ဖျက်ရန်')} onClick={() => remove(activeId)}><IconTrash /></button>
                </div>
              </div>

              <div className="ci-msgs" ref={listRef}>
                {msgs.map((m) => (
                  m.sender === 'system' ? (
                    // ⚙️ စနစ် စာ (အလုပ်ချိန်ပြင် ပြန်ကြားစာ) — လူတစ်ဦး၏ စာ မဟုတ်ကြောင်း ခွဲပြ
                    <div key={m.id} className="lc-system">{m.body}</div>
                  ) : (
                    <div key={m.id} className={`ai-msg ${m.sender === 'staff' ? 'user' : 'bot'}`}>
                      <div className="ai-msg-text">{m.body}</div>
                      <div className="lc-meta">
                        {m.sender === 'staff' ? `👤 ${m.sender_name || t('ဝန်ထမ်း')}` : `🙋 ${thread?.visitor_name || t('ဖောက်သည်')}`}
                        {' · '}
                        {new Date(m.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </div>
                    </div>
                  )
                ))}
                {!msgs.length && <div className="ci-empty">{t('စာ မရှိသေးပါ')}</div>}
              </div>

              {thread?.status === 'open' ? (
                lockedByOther ? (
                  // 🔒 အခြားသူ လက်ခံထားသည် — စာ မ ပို့နိုင်ရ (နှစ်ယောက် ဖြေမိခြင်း ကာကွယ်)
                  <div className="ci-lock" role="status">
                    <span>🔒 {t('ဤခန်းကို')} <b>{assigneeName}</b> {t('လက်ခံထားသည် — ပြန်လိုလျှင် ခေါ်ယူပါ')}</span>
                    <button type="button" className="btn btn-sm" onClick={toggleAssign}>{t('ခေါ်ယူပြီး ပြန်မည်')}</button>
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
                )
              ) : (
                <div className="ci-closed">{t('ပိတ်ထားသော စကားပြောခန်း — ပြန်ဖွင့်မှ ဖြေနိုင်မည်')}</div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
