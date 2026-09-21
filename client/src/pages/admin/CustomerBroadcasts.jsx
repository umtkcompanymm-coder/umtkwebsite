import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, fmtDateTime } from '../../api.js';
import { useLang } from '../../context/LangContext.jsx';
import { useToast } from '../../components/Toast.jsx';
import { useConfirm } from '../../components/ConfirmDialog.jsx';
import Modal from '../../components/Modal.jsx';
import Pagination from '../../components/Pagination.jsx';
import { IconBell, IconSend } from '../../components/Icons.jsx';
import TableMoreHint from '../../components/TableMoreHint.jsx';

// ============================================================
//  📣 ဝယ်သူ/ငှားသူ များထံ ကြေညာချက် ပို့ခြင်း (Customer broadcasts)
//
//  Admin က ခေါင်းစဉ် + စာသား (+ လင့်) ရေးပြီး **လိုအပ်သူကိုသာ** ရွေးပို့သည် —
//  ပို့လိုက်လျှင် website ရဲ့ ခေါင်းလောင်း (CustomerBell) ထဲ 📢 အသိပေးချက် အဖြစ် ရောက်သည်။
//
//  လက်ခံသူ ၃ မျိုး —
//   · အားလုံး        — ဝယ်သူ/ငှားသူ အကောင့် အားလုံး (role = customer · ဖွင့်ထားသူ)
//   · ရှာဖွေမှု သိမ်းထားသူ — saved search ရှိသူများ (အကြောင်းကြားချက် လိုချင်သူများသာ)
//   · ရွေးထားသူများ   — အမည်/ဖုန်း/အီးမေးလ်ဖြင့် ရှာ၍ ကိုယ်တိုင် အမှတ်ခြစ်ရွေးသူများ
//
//  API — GET /api/announcements/recipients · /audience-count · /sent · POST /api/announcements/send
//  (ခွင့်ပြုချက်: announcements.manage — server မှ requirePerm ဖြင့် ကာထားသည်)
//
//  🧪 စမ်းသပ်ပို့ခြင်း — POST /api/announcements/test က **မိမိ အကောင့်ထံသာ** ထည့်ပေးသည်။
//  ဖောက်သည် အကောင့် မရှိသေးသည့် DB တွင် ပို့လမ်းကြောင်း တစ်ခုလုံး (သိမ်း → ပြန်ဖတ် → ပြသပုံ) ကို
//  ဤနည်းဖြင့် စစ်နိုင်သည်။ ဖောက်သည်ထံ လုံးဝ မရောက်ပါ (မှတ်တမ်းဇယားလည် မထိ)။
// ============================================================

// အသိပေးချက် ခေါင်းလောင်းထဲ မြင်ရမည့် ပုံစံ — ရေးနေစဉ် preview နှင့် စမ်းသပ်ပို့ပြီးနောက်
// (server မှ တကယ် သိမ်းထားသည်ကို ပြန်ဖတ်ပြသည့်) နှစ်နေရာလုံးတွင် **ဤတစ်ခုတည်း** ပြန်သုံးသည် —
// ပုံစံ နှစ်မျိုး ကွဲထွက်ခြင်း မရှိစေရ
function NoticePreview({ title, body, link, phTitle, phBody, linkLabel, newLabel }) {
  return (
    <div style={{ border: '1px solid var(--border)', borderRadius: 10, padding: '10px 12px', background: 'var(--bg)' }}>
      <div className="row-between" style={{ gap: 8 }}>
        <div className="col" style={{ gap: 1, minWidth: 0 }}>
          <div className="bold text-sm">📢 {title || phTitle}</div>
          <div className="text-xs muted" style={{ whiteSpace: 'pre-wrap' }}>{body || phBody}</div>
        </div>
        <span className="badge" style={{ background: 'var(--danger)', color: '#fff' }}>{newLabel}</span>
      </div>
      {link ? <div className="text-xs" style={{ color: 'var(--brand-readable)', marginTop: 4 }}>{linkLabel} →</div> : null}
    </div>
  );
}

const AUDIENCE_OPTS = [
  { key: 'all', label: 'ဝယ်သူ/ငှားသူ အားလုံး', hint: 'ဖွင့်ထားသော အကောင့် အားလုံးထံ ပို့သည်' },
  { key: 'saved_search', label: 'ရှာဖွေမှု သိမ်းထားသူများ', hint: 'အကြောင်းကြားချက် လိုချင်သည့် (saved search ရှိသည့်) သူများသာ' },
  { key: 'ids', label: 'ရွေးထားသူများ', hint: 'အောက်စာရင်းမှ ကိုယ်တိုင် အမှတ်ခြစ် ရွေးသည်' },
];

export default function CustomerBroadcasts() {
  const { t } = useLang();
  const { toast } = useToast();
  const confirm = useConfirm();

  // ✍️ ပို့မည့် အကြောင်းအရာ
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [link, setLink] = useState('');
  // 🎯 လက်ခံသူ
  const [audience, setAudience] = useState('all');
  const [picked, setPicked] = useState([]); // ရွေးထားသည့် အကောင့် id များ (id အလိုက်)
  const [count, setCount] = useState(null); // ပို့မည့် လူဦးရေ (server မှ တွက်)
  const [sending, setSending] = useState(false);

  // 🔍 လက်ခံသူ ရှာရန် (ရွေးထားသူများ ရွေးချယ်မှု ပေါ်လာချိန်သာ)
  const [q, setQ] = useState('');
  const [people, setPeople] = useState({ items: [], total: 0 });
  const [page, setPage] = useState(1);
  const PER_PAGE = 20;

  // 📜 ပို့ခဲ့သည့် မှတ်တမ်း
  const [history, setHistory] = useState([]);
  const [view, setView] = useState(null);

  // 🧪 စမ်းသပ် — မိမိ အကောင့်ထံသာ (server မှ သိမ်းထားသည့် notification ကို ပြန်ပြသည်)
  const [test, setTest] = useState(null);
  const [testing, setTesting] = useState(false);
  const loadTest = useCallback(async () => {
    try { const r = await api.get('/api/announcements/test'); setTest(r.notification || null); }
    catch { /* မရသေးလျှင်/အမှားဖြစ်လျှင် — ဗလာ ပြပါ */ }
  }, []);
  useEffect(() => { loadTest(); }, [loadTest]);
  const loadHistory = useCallback(async () => {
    try { const r = await api.get('/api/announcements/sent'); setHistory(r.items || []); }
    catch (e) { toast(e.message, 'error'); }
  }, [toast]);
  useEffect(() => { loadHistory(); }, [loadHistory]);

  // လူဦးရေ ကြိုတင်ကြည့်သည် — audience (သို့) ရွေးထားသူများ ပြောင်းတိုင်း ပြန်တွက်
  // “ရွေးထားသူများ” တွင် တစ်ဦးမှ မရွေးရသေးလျှင် server မခေါ်ဘဲ ၀ ဟု သတ်မှတ်သည်
  // (ids အလွတ်ဖြင့် ခေါ်လျှင် 400 ပြန်သဖြင့် — console/network တွင် အနီ အမှား မပေါ်စေရ၊
  //  ပြီးတော့ ဖောက်သည်က “ဘာမှ မပြ” ဆိုသော အခြေအနေကို ရှောင်ရန် — အောက်တွင် အကြောင်းရင်း ပြသည်)
  useEffect(() => {
    if (audience === 'ids' && !picked.length) { setCount(0); return undefined; }
    const params = new URLSearchParams({ audience });
    if (audience === 'ids') params.set('ids', picked.join(','));
    let alive = true;
    api.get(`/api/announcements/audience-count?${params}`)
      .then((r) => { if (alive) setCount(r.count); })
      .catch(() => { if (alive) setCount(null); });
    return () => { alive = false; };
  }, [audience, picked]);

  // လက်ခံသူ စာရင်း (ရှာဖွေမှု ၃၀၀ms debounce)
  useEffect(() => {
    if (audience !== 'ids') return undefined;
    let alive = true;
    const timer = setTimeout(() => {
      const params = new URLSearchParams({ q, page: String(page), per_page: String(PER_PAGE) });
      api.get(`/api/announcements/recipients?${params}`)
        .then((r) => { if (alive) setPeople({ items: r.items || [], total: r.total || 0 }); })
        .catch(() => { if (alive) setPeople({ items: [], total: 0 }); });
    }, 300);
    return () => { alive = false; clearTimeout(timer); };
  }, [audience, q, page]);

  const toggle = (id) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const pageIds = people.items.map((u) => u.id);
  const allOnPage = pageIds.length > 0 && pageIds.every((id) => picked.includes(id));
  const togglePage = () => setPicked((p) => (allOnPage ? p.filter((id) => !pageIds.includes(id)) : [...new Set([...p, ...pageIds])]));

  const canSend = useMemo(() => !!title.trim() && !!count && count > 0 && !sending, [title, count, sending]);

  const submit = async () => {
    // လူအများထံ ပို့ပြီးလျှင် ပြန်မရ (recall မရ) — ထို့ကြောင့် အတည်ပြုမေးသည်
    const n = count || 0;
    const ok = await confirm({
      title: t('ကြေညာချက် ပို့မည်'),
      message: `${t('ပို့မည့် လက်ခံသူ')} — ${n}\n${t('ခေါင်းစဉ်')} — ${title.trim()}\n\n${t('ပို့ပြီးလျှင် ပြန်ရုပ်၍ မရပါ။')}`,
      okText: t('ပို့မည်'),
    });
    if (!ok) return;
    setSending(true);
    try {
      const r = await api.post('/api/announcements/send', {
        title, body, link, audience,
        ids: audience === 'ids' ? picked : undefined,
        audience_label: audience === 'ids' ? `${t('ရွေးထားသူ')} ${picked.length}` : AUDIENCE_OPTS.find((a) => a.key === audience)?.label,
      });
      toast(`${t('ပို့ပြီးပါပြီ')} — ${r.recipients} ${t('ဦးထံ')}`);
      setTitle(''); setBody(''); setLink(''); setPicked([]);
      loadHistory();
    } catch (e) { toast(e.message, 'error'); } finally { setSending(false); }
  };

  // စမ်းသပ်ပို့သည် — ခေါင်းစဉ် လိုသည် (လက်ခံသူ/count မလို — ဖောက်သည် ၀ ဖြစ်လည် စမ်းနိုင်ရမည်)
  const sendTest = async () => {
    setTesting(true);
    try {
      const r = await api.post('/api/announcements/test', { title, body, link });
      setTest(r.notification || null);
      toast(t('စမ်းသပ် ပို့ပြီးပါပြီ — သင့်အကောင့်ထံသာ (ဖောက်သည် မရောက်ပါ)'));
    } catch (e) { toast(e.message, 'error'); } finally { setTesting(false); }
  };
  const clearTest = async () => {
    try { await api.del('/api/announcements/test'); setTest(null); }
    catch (e) { toast(e.message, 'error'); }
  };

  return (
    <div>
      <div className="row-between mb-4">
        <div>
          <h1 style={{ marginBottom: 2 }}>{t('ဝယ်သူ အသိပေးချက်များ')}</h1>
          <div className="muted text-sm">
            {t('ဝယ်လိုသူ/ငှားလိုသူ အကောင့်များထံ ကြေညာချက် ပို့သည် — သူတို့ website ခေါင်းလောင်း 🔔 ထဲ ရောက်သည်')}
          </div>
        </div>
      </div>

      <div className="card card-pad mb-4" style={{ maxWidth: 760 }}>
        <div className="field">
          <label>{t('ခေါင်းစဉ်')}</label>
          <input className="input" value={title} maxLength={160} placeholder={t('ဥပမာ — စာရင်းအသစ်များ ထပ်တိုးပါပြီ')} onChange={(e) => setTitle(e.target.value)} />
        </div>
        <div className="field">
          <label>{t('စာသား')}</label>
          <textarea className="textarea" rows={4} value={body} maxLength={4000} placeholder={t('ဝယ်သူများ သိထားသင့်သည့် အသေးစိတ်')} onChange={(e) => setBody(e.target.value)} />
          <div className="hint">{body.length} / 4000</div>
        </div>
        <div className="field">
          <label>{t('လင့် (ရှိလျှင်)')}</label>
          <input className="input" value={link} maxLength={500} placeholder="/properties (အတွင်း) သို့မဟုတ် https://…" onChange={(e) => setLink(e.target.value)} />
          <div className="hint">{t('အတွင်းလမ်းကြောင်း (/) သို့မဟုတ် http(s) လင့်သာ — အခြား လင့်များ အလိုအလျောက် ဖြတ်သည်')}</div>
        </div>

        {/* 🎯 လက်ခံသူ ရွေးချယ်မှု */}
        <div className="field">
          <label>{t('လက်ခံသူ')}</label>
          <div className="col" style={{ gap: 6 }}>
            {AUDIENCE_OPTS.map((a) => (
              <label key={a.key} className="row" style={{ gap: 8, alignItems: 'flex-start', cursor: 'pointer' }}>
                <input type="radio" className="checkbox" style={{ marginTop: 2 }} name="audience" checked={audience === a.key} onChange={() => setAudience(a.key)} />
                <span>
                  <span className="bold text-sm">{t(a.label)}</span>
                  <span className="text-xs muted" style={{ display: 'block' }}>{t(a.hint)}</span>
                </span>
              </label>
            ))}
          </div>
        </div>

        {/* ရွေးထားသူများ — ရှာ၍ အမှတ်ခြစ် ရွေးသည် */}
        {audience === 'ids' && (
          <div className="field" style={{ border: '1px solid var(--border)', borderRadius: 10, padding: 12 }}>
            <div className="row-between" style={{ gap: 8, flexWrap: 'wrap' }}>
              <input className="input" style={{ maxWidth: 320 }} value={q} placeholder={t('အမည် · ဖုန်း · အီးမေးလ် ဖြင့် ရှာ')} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
              <div className="row" style={{ gap: 8 }}>
                <span className="badge badge-contacted">{t('ရွေးထားသူ')} {picked.length}</span>
                {picked.length > 0 && <button type="button" className="btn-link text-xs" onClick={() => setPicked([])}>{t('ရွေးမှု ရှင်းမည်')}</button>}
              </div>
            </div>
            <label className="row text-xs muted" style={{ gap: 8, margin: '8px 0 4px', cursor: 'pointer' }}>
              <input type="checkbox" className="checkbox" checked={allOnPage} onChange={togglePage} />
              {t('ဤစာမျက်နှာရှိ အားလုံး ရွေးမည်')}
            </label>
            <Pagination page={page} perPage={PER_PAGE} total={people.total} onPage={setPage} />
            <div style={{ maxHeight: 320, overflowY: 'auto', border: '1px solid var(--border)', borderRadius: 8 }}>
              {people.items.map((u) => (
                <label key={u.id} className="row" style={{ gap: 8, padding: '7px 10px', borderBottom: '1px solid var(--border)', cursor: 'pointer' }}>
                  <input type="checkbox" className="checkbox" checked={picked.includes(u.id)} onChange={() => toggle(u.id)} />
                  <span className="col" style={{ gap: 1, minWidth: 0 }}>
                    <span className="text-sm bold">{u.full_name || u.username}</span>
                    <span className="text-xs muted">{[u.phone, u.email].filter(Boolean).join(' · ') || u.username}{u.saved_searches ? ` · ${t('ရှာဖွေမှု')} ${u.saved_searches}` : ''}</span>
                  </span>
                </label>
              ))}
              {!people.items.length && <div className="text-sm muted" style={{ padding: 12 }}>{t('အကောင့် မတွေ့ပါ')}</div>}
            </div>
          </div>
        )}

        {/* 👀 ဖောက်သည် မြင်ရမည့် ပုံစံ — ပို့မီ တူတူ ကြည့်နိုင်ရန် */}
        <div className="field">
          <label>{t('ဖောက်သည် ခေါင်းလောင်းထဲ မြင်ရမည့် ပုံစံ')}</label>
          <NoticePreview
            title={title.trim()} body={body.trim()} link={link.trim()}
            phTitle={t('ခေါင်းစဉ်')} phBody={t('စာသား')}
            linkLabel={t('ကြည့်ရန်')} newLabel={t('အသစ်')}
          />
        </div>

        <div className="row" style={{ gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-primary" disabled={!canSend} onClick={submit}>
            <IconSend /> {sending ? t('ပို့နေသည်…') : `${t('ပို့မည်')}${count ? ` (${count})` : ''}`}
          </button>
          {/* 🧪 စမ်းသပ် — မိမိထံသာ ပို့သည် (ဖောက်သည် အကောင့် မရှိသေးလျှင်လည် လမ်းကြောင်း စစ်နိုင်ရန်) */}
          <button type="button" className="btn" disabled={!title.trim() || testing} onClick={sendTest}>
            🧪 {testing ? t('စမ်းပို့နေသည်…') : t('ကျွန်ုပ်ထံ စမ်းပို့မည်')}
          </button>
          {/* ပို့မရသည့် အကြောင်းရင်းကို ရှင်းရှင်းလင်းလင်း ပြသည် (ခလုတ် မှိန်နေရုံဖြင့် မထားခဲ့) */}
          {!title.trim() && <span className="text-xs muted">{t('ခေါင်းစဉ် ထည့်ရပါမည်')}</span>}
          {title.trim() && count === 0 && audience === 'ids' && <span className="text-xs muted">{t('လက်ခံသူ အနည်းဆုံး တစ်ဦး ရွေးပါ')}</span>}
          {title.trim() && count === 0 && audience !== 'ids' && <span className="text-xs muted">{t('ဝယ်သူ/ငှားသူ အကောင့် မရှိသေးသဖြင့် ပို့စရာ မရှိပါ')}</span>}
          {count === 0 && <span className="text-xs muted">{t('🧪 ခလုတ်ဖြင့် ကိုယ့်ထံ စမ်းပို့၍ စစ်ကြည့်နိုင်သည်')}</span>}
        </div>

        {/* 🧪 စမ်းသပ်ပို့ထားသည့် အသိပေးချက် — server မှ ပြန်ဖတ်ပြသည် (ခေါင်းလောင်းထဲ ဤအတိုင်း)
            ဖောက်သည်ထံ လုံးဝ မရောက်ပါ ဟု သိသာစွာ ရေးထားသည် — အစစ်နှင့် မရောထွေးရ */}
        {test && (
          <div className="field" style={{ border: '1px dashed var(--brand)', borderRadius: 10, padding: 12, marginTop: 4 }}>
            <div className="row-between" style={{ gap: 8, flexWrap: 'wrap' }}>
              <div className="col" style={{ gap: 1 }}>
                <span className="text-xs bold" style={{ color: 'var(--brand-readable)' }}>
                  🧪 {t('စမ်းသပ် အသိပေးချက် — သင့်အကောင့်ထံသာ (ဖောက်သည် မရောက်ပါ)')}
                </span>
                <span className="text-xs muted">
                  {fmtDateTime(test.created_at)} · {test.read_at ? t('ဖတ်ပြီး') : t('မဖတ်ရသေး')}
                </span>
              </div>
              <button type="button" className="btn-link text-xs" onClick={clearTest}>{t('ရှင်းမည်')}</button>
            </div>
            <div style={{ marginTop: 8 }}>
              <NoticePreview
                title={(test.payload || {}).title} body={(test.payload || {}).body} link={(test.payload || {}).link}
                phTitle={t('ခေါင်းစဉ်')} phBody={t('စာသား')}
                linkLabel={t('ကြည့်ရန်')} newLabel={t('အသစ်')}
              />
            </div>
          </div>
        )}
      </div>

      {/* 📜 ပို့ခဲ့သည့် မှတ်တမ်း */}
      <div className="table-wrap">
        <div className="card-pad" style={{ paddingBottom: 6 }}>
          <div className="bold">{t('ပို့ခဲ့သည့် အသိပေးချက်များ')}</div>
          <div className="text-xs muted">{t('ဖတ်ပြီး အရေအတွက်သည် ဖောက်သည်များ ခေါင်းလောင်းထဲ ဖတ်သည့်အတိုင်း တိုးလာသည်')}</div>
        </div>
        <div className="table-scroll">
          <table className="data-table">
            <thead><tr>
              <th>{t('ပို့သည့်အချိန်')}</th>
              <th>{t('ခေါင်းစဉ်')}</th>
              <th>{t('လက်ခံသူ')}</th>
              <th>{t('ရောက်သည်')}</th>
              <th>{t('ဖတ်ပြီး')}</th>
              <th>{t('ပို့သူ')}</th>
              <th></th>
            </tr></thead>
            <tbody>
              {history.map((b) => (
                <tr key={b.id}>
                  <td style={{ whiteSpace: 'nowrap' }}>{fmtDateTime(b.created_at)}</td>
                  <td className="bold">{b.title}</td>
                  <td className="text-sm">{b.audience_label || t(AUDIENCE_OPTS.find((a) => a.key === b.audience)?.label || '')}</td>
                  <td className="text-sm">{b.delivered || b.recipients_count}</td>
                  <td className="text-sm">{(b.read_count || 0)} / {(b.delivered || b.recipients_count) || 0}</td>
                  <td className="text-sm">{b.created_by_name || '—'}</td>
                  <td><button type="button" className="btn-link text-xs" onClick={() => setView(b)}>{t('ကြည့်ရန်')}</button></td>
                </tr>
              ))}
              {!history.length && <tr><td colSpan={7} className="text-sm muted" style={{ padding: 14 }}>{t('ပို့ခဲ့သည့် အသိပေးချက် မရှိသေးပါ')}</td></tr>}
            </tbody>
          </table>
          <TableMoreHint />
        </div>
      </div>

      <Modal open={!!view} onClose={() => setView(null)} title={view?.title || ''}>
        {view && (
          <div className="col" style={{ gap: 10 }}>
            <div className="text-xs muted">{fmtDateTime(view.created_at)} · {view.audience_label} · {t('ရောက်သည်')} {view.delivered || view.recipients_count} · {t('ဖတ်ပြီး')} {view.read_count || 0}</div>
            <div className="text-sm" style={{ whiteSpace: 'pre-wrap', lineHeight: 1.7 }}>
              {view.body || <span className="muted">{t('စာသား မပါပါ')}</span>}
            </div>
            {view.link && <div className="text-xs" style={{ color: 'var(--brand-readable)' }}>🔗 {view.link}</div>}
            <div className="row" style={{ gap: 6 }}><IconBell /><span className="text-xs muted">{t('ဖောက်သည်များ၏ website ခေါင်းလောင်းထဲ ရောက်ပြီးသား')}</span></div>
          </div>
        )}
      </Modal>
    </div>
  );
}
