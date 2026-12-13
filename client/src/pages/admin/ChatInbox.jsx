// ============================================================
// 💬 Website Live Chat — ဝန်ထမ်း inbox (/app/chat)
// ------------------------------------------------------------
//  · ဘယ်ဘက် — စကားပြောခန်း စာရင်း (မဖတ်ရသေး 🔴 badge · နောက်ဆုံး စာ preview · လက်ခံထားသူ)
//  · ညာဘက် — ရွေးထားသော ခန်း၏ စာများ + ပြန်ချက် ရိုက်ကွက် + ဖွင့်/ပိတ် + လက်ခံ/လွှတ်
//  · polling — tab မြင်နေလျှင် ၅ စက္ကန့် / နောက်ခံတွင် ၁၅ စက္ကန့် (WebSocket မလို)
//  · 🔔 စာ အသစ် ရောက်လျှင် အသံ + Desktop notification + tab title (browserAlerts — မိတ္တူ မဖန်တီးရ)
//  · 💚 ၃၀ စက္ကန့်တစ်ချက် heartbeat — website widget က “ဝန်ထမ်း အွန်လိုင်း/အလုပ်ချိန်ပြင်” ကို
//       ဤအချက်ဖြင့် ဆုံးဖြတ်သည် (မဖွင့်ထားလျှင် ဖောက်သည် အတွက် အော့ဖ်လိုင်း ဖြစ်သည်)
// ============================================================
import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, fmtDateTime } from '../../api.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { useLang } from '../../context/LangContext.jsx';
import { useToast } from '../../components/Toast.jsx';
import { useConfirm } from '../../components/ConfirmDialog.jsx';
import Pagination from '../../components/Pagination.jsx';
import SearchableSelect from '../../components/SearchableSelect.jsx';
import { IconMail, IconTrash } from '../../components/Icons.jsx';
import {
  playChime,
  soundEnabled, setSoundPref, desktopEnabled, setDesktopPref, desktopState, requestDesktop,
} from '../../lib/browserAlerts.js';

// ⏱ polling — မြင်နေချိန် ၅ စက္ကန့် (popup မြန်ရန်) · tab နောက်ခံ ၁၅ စက္ကန့် (server ကို မ နှောင့်ရ)
const POLL_VISIBLE_MS = 5000;
const POLL_HIDDEN_MS = 15000;

// ⏱ စက္ကန့် → ဖတ်ရလွယ်သော ကာလ (ပထမ ဖြေချိန် ပြရန်)
function fmtDur(sec) {
  if (sec == null || Number.isNaN(Number(sec))) return '—';
  const s = Math.max(0, Math.round(Number(sec)));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${s % 60}s`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}
// ၃၀ စက္ကန့် — server က ၉၀ စက္ကန့် အတွင်း တွေ့လျှင် အွန်လိုင်းဟု ယူသည် (နှစ်ခါ လွတ်သွားလည်း မပြတ်စေရ)
const HEARTBEAT_MS = 30000;

// 🙅 ငြင်းရသည့် အကြောင်းရင်း → ပြသမည့် စာသား
const REJECT_REASON_L = { busy: 'မအား', shift_end: 'အလုပ်ချိန် ကုန်', not_my_area: 'အပိုင်း မဟုတ်' };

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
  // 🔗 `?thread=<id>` — popup/desktop notification မှ “လက်ခံမည်” နှိပ်လျှင် ထို ခန်း ကို တိုက်ရိုက် ဖွင့်ရန်
  const [searchParams, setSearchParams] = useSearchParams();
  const [activeId, setActiveId] = useState(() => Number(searchParams.get('thread')) || null);
  const [thread, setThread] = useState(null);
  const [events, setEvents] = useState([]);   // 🤝 ဘယ်သူ လက်ခံ/ငြင်း/လွှဲခဲ့သည် (timeline)
  // 📊 ခွဲခြမ်းစိတ်ဖြာ — ကာလ အလိုက် ဘယ်ဝန်ထမ်း ဘယ်လောက် ဖြေသည်
  const [showAnalysis, setShowAnalysis] = useState(false);
  const [anFrom, setAnFrom] = useState(new Date(Date.now() - 29 * 86400000).toISOString().slice(0, 10));
  const [anTo, setAnTo] = useState(new Date().toISOString().slice(0, 10));
  const [analysis, setAnalysis] = useState(null);
  const [anBusy, setAnBusy] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false); // ငြင်းရန် အကြောင်းရင်း ရွေးခြင်း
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

  useEffect(() => {
    const qid = Number(searchParams.get('thread')) || null;
    if (qid && qid !== activeId) setActiveId(qid);
    if (qid) setSearchParams({}, { replace: true }); // တစ်ကြိမ် သုံးပြီး ရှင်း
  }, [searchParams]); // eslint-disable-line react-hooks/exhaustive-deps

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
      if (Array.isArray(res.events)) setEvents(res.events);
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
    setEvents([]);
    setRejectOpen(false);
    loadMessages();
  }, [activeId, loadMessages]);

  // polling — မြင်နေလျှင် ၅ စက္ကန့် / နောက်ခံ ၁၅ စက္ကန့် (tab ပြောင်းလဲမှုကို တစ်ချက်စီ ပြန်တွက်)
  useEffect(() => {
    let stop = false;
    let timer = null;
    const tick = async () => {
      if (stop) return;
      await Promise.all([loadThreads(), loadMessages()]);
      if (stop) return;
      timer = setTimeout(tick, document.hidden ? POLL_HIDDEN_MS : POLL_VISIBLE_MS);
    };
    tick();
    return () => { stop = true; if (timer) clearTimeout(timer); };
  }, [loadThreads, loadMessages]);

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

  // 🔁 အခြားသူ ကိုင်ထားသည့် ခန်းကို ခေါ်ယူ (ခြေရာ — timeline တွင် 'ခေါ်ယူသည်')
  // 🤝 တာဝန်ယူ — လက်ခံ (accept) / အခြားသူ ထံမှ ခေါ်ယူ (takeover)
  //    server က atomic (assigned_to ဗလာ/မိမိ ဖြစ်မှသာ ရသည်)။ အခြားသူ ကိုင်ထားလျှင် 409
  const mine = !!(thread && user && thread.assigned_to === user.id);
  const claimThread = async (takeover = false) => {
    if (!activeId) return;
    if (takeover) {
      const ok = await confirm({
        title: t('ခေါ်ယူပြီး ပြန်မည်လား?'),
        message: t('ဤခန်းကို အခြားသူ လက်ခံထားသည်။ သင်က ခေါ်ယူပြီး ပြန်လျှင် တာဝန် သင့်ထံ ရောက်မည်။'),
        okText: t('ခေါ်ယူမည်'),
      });
      if (!ok) return;
    }
    try {
      const j = await api.post(`/api/live-chat/threads/${activeId}/assign`,
        takeover ? { assign: true, takeover: true } : { assign: true });
      setThread((th) => (th ? { ...th, assigned_to: j.thread?.assigned_to ?? null, assignee_name: j.assignee_name || null } : th));
      toast(takeover
        ? t('ခေါ်ယူပြီး ပါပြီ — ဤခန်းကို သင်က ဆက်တာဝန်ယူထားသည်')
        : t('သင်သည် ဤ စကားပြောခန်းကို လက်ခံပြီးပါပြီ'));
      loadMessages();
      loadThreads();
    } catch (e) {
      // 409 — အခြားသူ အလျင် လက်ခံသွားပြီ (နှစ်ဦး တစ်ပြိုင်နက် နှိပ်လျှင် တစ်ဦးသာ ရမည်)
      toast(e.message, 'error');
      loadMessages();
      loadThreads();
    }
  };

  // 🙅 ငြင်း / လွှဲ — အကြောင်းရင်း တွဲမှတ် (မအား · အလုပ်ချိန်ကုန် · အပိုင်းမဟုတ်)
  // 🙅 ငြင်း / လွှဲ — အကြောင်းရင်း တွဲမှတ် (မအား · အလုပ်ချိန်ကုန် · အပိုင်းမဟုတ်)
  //    `threadId` မပါလျှင် လက်ရှိ ဖွင့်ထားသော ခန်း (popup က မိမိ id ကို ပေးသည်)
  const rejectThread = async (reason, threadId = activeId) => {
    if (!threadId) return;
    setRejectOpen(false);
    try {
      const j = await api.post(`/api/live-chat/threads/${threadId}/assign`, { assign: false, reason });
      setThread((th) => (th && th.id === threadId
        ? { ...th, assigned_to: j.thread?.assigned_to ?? null, assignee_name: null }
        : th));
      toast(t('လွှဲပြီးပါပြီ — အခြားဝန်ထမ်း လက်ခံနိုင်သည်'));
      loadMessages();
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

  // 📊 ကာလ အလိုက် ခွဲခြမ်းစိတ်ဖြာ ဒေတာ ဆွဲ
  const loadAnalytics = useCallback(async () => {
    setAnBusy(true);
    try {
      const j = await api.get(`/api/live-chat/analytics?from=${anFrom}&to=${anTo}`);
      setAnalysis(j);
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setAnBusy(false);
    }
  }, [anFrom, anTo, toast]);

  useEffect(() => { if (showAnalysis) loadAnalytics(); }, [showAnalysis, loadAnalytics]);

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
        {/* ခလုတ်အတန်းကို ကျပ်လျှင် wrap ပြုပါ — ခလုတ်၏ စာကို တစ်ကြောင်းတည်း ထားပါ (အိုင်ကွန် နှင့် စာ ထပ် မ နေ) */}
        <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
          {/* 📊 ကာလ အလိုက် ဆန်းစစ်ချက် — ဘယ်ဝန်ထမ်း ဘယ်လောက် ဖြေသည် */}
          <button
            type="button"
            className="btn btn-sm btn-outline"
            style={{ flexShrink: 0, whiteSpace: 'nowrap' }}
            onClick={() => setShowAnalysis((v) => !v)}
            aria-pressed={showAnalysis}
          >📊 {t('ခွဲခြမ်းစိတ်ဖြာ')}</button>
          {/* 🔔 ဆက်တင် — ဤ browser/device တွင်သာ (device အလိုက်) */}
          <button
            type="button"
            className="btn btn-sm btn-outline"
            onClick={toggleSound}
            aria-pressed={sound}
            aria-label={t('အသံ ဖွင့်/ပိတ်')}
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

      {/* 📊 ခွဲခြမ်းစိတ်ဖြာ — ကာလ ရွေး၍ ဝန်ထမ်း အလိုက် ဖြေစာ/ခန်း/ပထမ ဖြေချိန် */}
      {showAnalysis && (
        <div className="card mb-4">
          <div className="row-between" style={{ gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
            <div className="card-title" style={{ margin: 0 }}>📊 {t('ဘယ်ဝန်ထမ်း ဘယ်လောက် ဖြေသည်')}</div>
            <div className="row" style={{ gap: 6, alignItems: 'center' }}>
              <input className="input input-sm" type="date" value={anFrom} max={anTo}
                onChange={(e) => setAnFrom(e.target.value)} aria-label={t('မှ')} />
              <span className="muted">—</span>
              <input className="input input-sm" type="date" value={anTo} min={anFrom}
                onChange={(e) => setAnTo(e.target.value)} aria-label={t('အထိ')} />
              <button type="button" className="btn btn-sm" onClick={loadAnalytics} disabled={anBusy}>
                {anBusy ? '…' : t('ကြည့်မည်')}
              </button>
            </div>
          </div>

          {!analysis ? (
            <div className="muted text-sm">{anBusy ? t('တွက်ချက်နေသည်…') : t('ကာလ ရွေးပြီး “ကြည့်မည်” နှိပ်ပါ')}</div>
          ) : (
            <>
              <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
                {[
                  [t('စကားပြောခန်း'), analysis.totals.threads],
                  [t('ဖြေပြီး'), analysis.totals.answered],
                  [t('မ ဖြေရသေး'), analysis.totals.unanswered],
                  [t('ပျမ်းမျှ ပထမ ဖြေချိန်'), fmtDur(analysis.totals.avg_first_reply_sec)],
                  [t('ဝန်ထမ်း ဖြေစာ'), analysis.totals.staff_messages],
                  [t('ဖောက်သည် စာ'), analysis.totals.visitor_messages],
                ].map(([label, val]) => (
                  <div key={label} style={{ padding: '6px 10px', border: '1px solid var(--border, #e2e8f0)', borderRadius: 8, minWidth: 120 }}>
                    <div className="muted text-xs">{label}</div>
                    <div style={{ fontWeight: 700, fontSize: 18 }}>{val}</div>
                  </div>
                ))}
              </div>

              <div style={{ overflowX: 'auto' }}>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>{t('ဝန်ထမ်း')}</th>
                      <th>{t('ဖြေစာ')}</th>
                      <th>{t('ခန်း')}</th>
                      <th>{t('ပထမ ဖြေချိန် (ပျမ်း)')}</th>
                      <th>{t('လက်ခံ')}</th>
                      <th>{t('လွှဲ')}</th>
                      <th>{t('အချိန်ကုန်')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(analysis.staff || []).map((s) => (
                      <tr key={s.user_id}>
                        <td>{s.name}</td>
                        <td className="mono">{s.replies}</td>
                        <td className="mono">{s.threads}</td>
                        <td className="mono">{fmtDur(s.avg_first_reply_sec)}</td>
                        <td className="mono">{s.accepts}</td>
                        <td className="mono">{s.rejects}</td>
                        <td className="mono">{s.timeouts}</td>
                      </tr>
                    ))}
                    {!(analysis.staff || []).length && (
                      <tr><td colSpan={7} className="muted">{t('ဤ ကာလတွင် ဝန်ထမ်း ဖြေချက် မ ရှိပါ')}</td></tr>
                    )}
                  </tbody>
                </table>
              </div>

              {/* 🤝 ငြင်း / လွှဲ စာရင်း — ဝန်ထမ်း × အကြောင်းရင်း (reject + timeout) */}
              <div className="card-title" style={{ margin: '16px 0 8px' }}>
                🤝 {t('ငြင်း / လွှဲ စာရင်း')} — <b>{analysis.handoffs?.total ?? 0}</b> {t('ကြိမ်')}
              </div>
              <div style={{ overflowX: 'auto' }}>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>{t('ဝန်ထမ်း')}</th>
                      <th>{t('စုစုပေါင်း')}</th>
                      <th>{t('မအား')}</th>
                      <th>{t('အလုပ်ချိန် ကုန်')}</th>
                      <th>{t('အပိုင်း မဟုတ်')}</th>
                      <th>{t('အချိန်ကုန်')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(analysis.handoffs?.by_staff || []).map((h) => (
                      <tr key={h.user_id}>
                        <td>{h.name}</td>
                        <td className="mono">{h.total}</td>
                        <td className="mono">{h.busy}</td>
                        <td className="mono">{h.shift_end}</td>
                        <td className="mono">{h.not_my_area}</td>
                        <td className="mono">{h.timeout}</td>
                      </tr>
                    ))}
                    {!(analysis.handoffs?.by_staff || []).length && (
                      <tr><td colSpan={6} className="muted">{t('ဤ ကာလတွင် ငြင်း/လွှဲ မ ရှိပါ')}</td></tr>
                    )}
                  </tbody>
                  {!!(analysis.handoffs?.by_staff || []).length && (
                    <tfoot>
                      <tr style={{ fontWeight: 700 }}>
                        <td>{t('စုစုပေါင်း')}</td>
                        <td className="mono">{analysis.handoffs.total}</td>
                        <td className="mono">{analysis.handoffs.by_reason.busy}</td>
                        <td className="mono">{analysis.handoffs.by_reason.shift_end}</td>
                        <td className="mono">{analysis.handoffs.by_reason.not_my_area}</td>
                        <td className="mono">{analysis.handoffs.by_reason.timeout}</td>
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            </>
          )}
        </div>
      )}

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
                  {mine ? (
                    <button type="button" className="btn btn-sm btn-outline" onClick={() => setRejectOpen((v) => !v)}>
                      {t('လွှဲမည် / မအားပါ')}
                    </button>
                  ) : thread?.status === 'open' ? (
                    <button type="button" className="btn btn-sm btn-primary" onClick={() => claimThread()}>
                      {t('လက်ခံမည်')}
                    </button>
                  ) : null}
                  {thread?.status === 'open' ? (
                    <button type="button" className="btn btn-sm btn-outline" onClick={() => setThreadStatus('closed')}>{t('ပိတ်မည်')}</button>
                  ) : (
                    <button type="button" className="btn btn-sm btn-outline" onClick={() => setThreadStatus('open')}>{t('ပြန်ဖွင့်မည်')}</button>
                  )}
                  <button type="button" className="icon-btn danger" aria-label={t('ဖျက်ရန်')} title={t('ဖျက်ရန်')} onClick={() => remove(activeId)}><IconTrash /></button>
                </div>
              </div>

              {/* 🙅 ငြင်းရသည့် အကြောင်းရင်း — timeline တွင် ဘယ်သူ/ဘာကြောင့် လွှဲခဲ့သည်ကို မှတ်သည် */}
              {rejectOpen && (
                <div className="ci-lock" role="dialog" aria-label={t('လွှဲရသည့် အကြောင်းရင်း')}>
                  <span>{t('ဤ ခန်းကို လွှဲရသည့် အကြောင်းရင်း ရွေးပါ —')}</span>
                  <button type="button" className="btn btn-sm" onClick={() => rejectThread('busy')}>{t('မအား')}</button>
                  <button type="button" className="btn btn-sm" onClick={() => rejectThread('shift_end')}>{t('အလုပ်ချိန် ကုန်')}</button>
                  <button type="button" className="btn btn-sm" onClick={() => rejectThread('not_my_area')}>{t('အပိုင်း မဟုတ်')}</button>
                  <button type="button" className="btn btn-sm btn-ghost" onClick={() => setRejectOpen(false)}>{t('မလုပ်တော့')}</button>
                </div>
              )}

              {/* 🤝 တာဝန်ခံမှု သမိုင်း — ဘယ်ဝန်ထမ်းက လက်ခံ/ငြင်း/ခေါ်ယူခဲ့သည် */}
              {!!events.length && (
                <div style={{ padding: '6px 12px', borderBottom: '1px solid var(--border, #e2e8f0)', fontSize: 12 }}>
                  <div className="muted" style={{ marginBottom: 2 }}>{t('🤝 တာဝန်ခံမှု သမိုင်း')}</div>
                  {[...events].reverse().map((ev) => (
                    <div key={ev.id} className="muted">
                      {new Date(ev.created_at).toLocaleString([], { month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit' })}
                      {' · '}<b>{ev.user_name || t('ဝန်ထမ်း')}</b>
                      {' — '}
                      {ev.action === 'accept' ? t('လက်ခံသည်')
                        : ev.action === 'auto_assign' ? t('စနစ်က ခွဲပေးသည်')
                        : ev.action === 'timeout' ? t('အချိန်ကုန်၍ ပြန်လွှဲသည်')
                        : ev.action === 'takeover' ? t('ခေါ်ယူသည်')
                          : ev.action === 'reject' ? `${t('လွှဲသည်')} (${Object.hasOwn(REJECT_REASON_L, ev.reason) ? t(REJECT_REASON_L[ev.reason]) : t('အကြောင်းရင်း မ ပြ')})`
                            : t('လွှတ်သည်')}
                    </div>
                  ))}
                </div>
              )}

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
                    <button type="button" className="btn btn-sm" onClick={() => claimThread(true)}>{t('ခေါ်ယူပြီး ပြန်မည်')}</button>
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

      {/* 🟡 အွန်လိုင်း ဝန်ထမ်း မ ရှိဘဲ ဖောက်သည် စောင့်နေလျှင် — အားလုံးကို သတိပေး */}
      {data.staff_online === 0 && data.waiting > 0 && (
        <div className="lc-err" role="status" style={{ margin: '10px 0 0', background: '#fef3c7', color: '#92400e', borderColor: '#fcd34d' }}>
          🟡 {t('အွန်လိုင်း ဝန်ထမ်း မ ရှိပါ — ဖောက်သည်')} {data.waiting} {t('ဦး စောင့်နေသည်။ အမြန်ဆုံး လက်ခံပါ။')}
        </div>
      )}

    </div>
  );
}
