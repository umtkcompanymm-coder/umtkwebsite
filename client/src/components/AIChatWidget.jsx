import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, thumbUrl } from '../api.js';
import { useLang } from '../context/LangContext.jsx';
import { priceText } from './Labels.jsx';
import { useLocationLabels, nameLabel } from '../lib/locationNames.js';
import { T } from '../lib/i18nRuntime.js';
import { linkifyTags } from '../lib/chatTags.js';
import ImgFallback from './ImgFallback.jsx';
// 💬 ဝန်ထမ်းနှင့် တိုက်ရိုက် စကားပြော — AI မဖြေနိုင်လျှင်/လူနှင့် ပြောလိုလျှင် တူညီသော ခွက်ထဲ ကူးပြောင်း
import LiveChatPanel from './LiveChatPanel.jsx';

const TYPE_L = { house: 'အိမ်', condo: 'တိုက်ခန်း/ကွန်ဒို', land: 'မြေကွက်', farm: 'ခြံ/လယ်မြေ', shop: 'ဆိုင်', office: 'ရုံး' };
// "📞 ဆက်သွယ်ရန်" chip က အမြဲ ပထမဆုံး ပြသည် (Admin ဖျက်၍ မရ) — ကျန် chips များကို Admin (Chatbot FAQ page) မှ စီမံနိုင်သည်
const CONTACT_CHIP = '📞 ဆက်သွယ်ရန်';
// "ဖုန်း ချန်/ဆက်သွယ်ချင်" ရည်ရွယ်ချက် — ထိုအခါ ဖောက်သည်က နာမည်+ဖုန်း ထည့်ရန် ပုံစံ ပြပြီး Company ထံ ပို့မည်
const CONTACT_RE = /ဖုန်း|ဆက်သွယ်|phone|contact|ဆက်သွယ်ချင်|ခိုင်း|လိုချင်|စိတ်ဝင်စား/i;

// 🌐 စစ်ထုတ်မှု အနှစ်ချုပ် — T() ဖြင့် လက်ရှိ ဘာသာစကား (hook မဟုတ်သည့် helper အတွက် bridge)
function filtersText(f) {
  const parts = [];
  if (f.type) parts.push(T(TYPE_L[f.type] || f.type));
  if (f.purpose === 'rent') parts.push(T('ငှားရန်'));
  else if (f.purpose === 'sale') parts.push(T('ရောင်းရန်'));
  if (f.township) parts.push(f.township);
  if (f.region) parts.push(f.region);
  if (f.bedrooms) parts.push(`${T('အိပ်ခန်း')} ${f.bedrooms}`);
  if (f.max_price) parts.push(`${(f.max_price / 100000).toLocaleString()} ${T('သိန်း')} ${T('အောက်')}`);
  if (f.min_price) parts.push(`${(f.min_price / 100000).toLocaleString()} ${T('သိန်း')} ${T('အထက်')}`);
  if (f.tags && f.tags.length) parts.push(...f.tags);
  return parts.join(' · ') || T('အားလုံး');
}

export default function AIChatWidget() {
  const { t } = useLang();
  const locNames = useLocationLabels(); // 🌐 တိုင်း/မြို့နယ် ဘာသာပြန်
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  // 'ai' = AI လက်ထောက် · 'live' = ဝန်ထမ်းနှင့် တိုက်ရိုက် စကားပြော (polling)
  const [mode, setMode] = useState('ai');
  const [busy, setBusy] = useState(false);
  const [input, setInput] = useState('');
  const [cf, setCf] = useState(null); // ဆက်သွယ်ရန် ပုံစံ — { propId, title } သို့မဟုတ် null
  const [cfBusy, setCfBusy] = useState(false);
  const [cfName, setCfName] = useState('');
  const [cfPhone, setCfPhone] = useState('');
  const [cfEmail, setCfEmail] = useState('');   // 📧 မဖြစ်မနေ — စာ ပြန်ရန်
  const [cfMsg, setCfMsg] = useState('');
  const [msgs, setMsgs] = useState([
    { role: 'bot', text: `👋 ${t('မင်္ဂလာပါ! မြန်မာလို ရိုက်ပြီး အိမ်ခြံမြေ ရှာနိုင်ပါတယ်။')}\n📚 ${t('အသိပညာဆောင်းပါး')} · 📞 ${t('ဆက်သွယ်ရန်')} · 🏢 ${t('ကုမ္ပဏီအကြောင်း')} — ${t('ဘာမဆို မေးနိုင်ပါတယ်')}` },
  ]);
  const [faqChips, setFaqChips] = useState([]);
  const [adminChips, setAdminChips] = useState([]);
  const [tagChips, setTagChips] = useState([]);
  // 🏷 bot အဖြေ **စာသားထဲ** ပါလာတဲ့ tag များကို ခလုတ်အဖြစ် ဆွဲရန် — tag အားလုံး (chip စာရင်းက ၈ ခုသာ)
  const [allTags, setAllTags] = useState([]);
  const listRef = useRef(null);

  // Admin က ထည့်ထားသော FAQ မေးခွန်းများ + suggestion chips များကို မေးခွန်း ခလုတ် (chip) အဖြစ် ပြရန်
  useEffect(() => {
    let alive = true;
    api.get('/api/public/chatbot-faqs')
      .then((r) => {
        if (!alive) return;
        setFaqChips((r.items || []).map((f) => f.question).filter(Boolean));
        setAdminChips((r.chips || []).filter((c) => c !== CONTACT_CHIP));
      })
      .catch(() => {});
    // Property tags — AI Chat Bot မှ နှိပ်၍ tag-based search ပြုလုပ်နိုင်ရန်
    api.get('/api/public/tags')
      .then((r) => {
        if (!alive) return;
        const all = (r.items || []).map((x) => String(x ?? '').trim()).filter(Boolean);
        setAllTags(all);        // စာသားထဲ linkify အတွက် — တကယ် ရှိသော tag အားလုံး
        setTagChips(all.slice(0, 8)); // အောက်က chip စာရင်း — အနည်းဆုံး ၈ ခု
      })
      .catch(() => {});
    return () => { alive = false; };
  }, []);
  const inputRef = useRef(null);
  const boxRef = useRef(null);

  // ပြင်ပ (panel/ခလုတ် မဟုတ်သော) နေရာကို နှိပ်လျှင် panel ပိတ်ရန် — X ခလုတ်ပဲ မဟုတ်ဘဲ ဘယ်နေရာကိုမဆို နှိပ်ရင် ပိတ်သည်
  useEffect(() => {
    if (!open) return;
    const onDown = (e) => {
      if (boxRef.current && !boxRef.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('touchstart', onDown);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('touchstart', onDown);
    };
  }, [open]);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  // Esc နှိပ်လျှင် ဆက်သွယ်ရန် ပုံစံ (contact form) ကို ပိတ်ရန် — panel ကိုယ်တိုင်လည်း Esc ဖြင့် ပိတ်နိုင်ရန် ပထမဦးစွာ form ကို ဦးစားပေး ပိတ်သည်
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === 'Escape') {
        if (cf) setCf(null);
        else setOpen(false);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, cf]);

  useEffect(() => {
    if (listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight;
  }, [msgs, busy]);

  const send = async (text) => {
    const q = String(text || input).trim();
    if (!q || busy) return;
    setInput('');
    setMsgs((m) => [...m, { role: 'user', text: q }]);
    setBusy(true);
    try {
      const j = await api.post('/api/public/ai/search', { query: q });
      if (!j || !Array.isArray(j.items)) throw new Error('bad response');
      const c = j.content || {};
      const ms = [];
      // ① တိုက်ရိုက် အဖြေ (ဆက်သွယ်ရန်/ကုမ္ပဏီအကြောင်း/နှုတ်ဆက်)
      if (c.answer) ms.push({ role: 'bot', text: c.answer });
      // ①-ခ) ဆက်သွယ်လိုသော ရည်ရွယ်ချက် — ဖောင်ကို ချက်ချင်း မပြဘဲ "ထားခဲ့မည်" ခလုတ် နှိပ်မှသာ ပြမည်
      if (CONTACT_RE.test(q)) {
        const prop = j.items && j.items.length ? j.items[0] : null;
        ms.push({
          role: 'bot',
          text: `📝 ${t('ကျွန်ုပ်တို့ ပြန်ဆက်သွယ်ရန် သင့် နာမည် + ဖုန်းနံပါတ် ထားခဲ့လိုပါသလား?')}`,
          contactOffer: true,
          propId: prop ? prop.id : null,
          title: prop ? prop.title : (j.filters ? filtersText(j.filters) : ''),
        });
      }
      // ② အသိပညာ ဆောင်းပါး
      if (c.articles && c.articles.length) ms.push({ role: 'bot', text: `📚 ${t('အသိပညာ ဆောင်းပါး')} (${c.articles.length}) — ${t('ဤအကြောင်းအရာနှင့် ဆက်စပ်')}`, articles: c.articles });
      // ③ ကြေညာချက်
      if (c.announcements && c.announcements.length) ms.push({ role: 'bot', text: `📢 ${t('ကြေညာချက်')} (${c.announcements.length})`, announcements: c.announcements });
      // ④ အိမ်ခြံမြေ — summary ပြပြီး 'ကြည့်မည်' ခလုတ်ဖြင့်သာ items ပြမည်
      if (j.items.length) ms.push({ role: 'bot', text: `🔎 ${t('အိမ်ခြံမြေ ရှာဖွေမှု')}: ${filtersText(j.filters)} — ${j.count} ${t('ခု တွေ့ပါသည်')}`, hiddenItems: j.items, expanded: false });
      // ⑤ ဘာမှ မတွေ့ — suggestions ပါရင် ပေါင်းပြ
      if (!ms.length) {
        if (c.suggestions && c.suggestions.length) {
          ms.push({ role: 'bot', text: c.answer || t('🤖 ဒီမေးခွန်းကို ဖြေဖို့ မသိသေးပါ။'), suggestions: c.suggestions });
        } else {
          ms.push({ role: 'bot', text: `🤖 ${t('ဒီမေးခွန်းကို ဖြေဖို့ မသိသေးပါ။')}\n\n${t('အောက်ပါ အကြောင်းအရာတွေကို မေးနိုင်ပါတယ်')} —` });
        }
      } else {
        // answer ရှိပြီး suggestions ပါရင် နောက်ထပ် ထည့်
        if (c.suggestions && c.suggestions.length) {
          ms.push({ role: 'bot', text: '', suggestions: c.suggestions });
        }
      }
      setMsgs((m) => [...m, ...ms]);
    } catch {
      setMsgs((m) => [...m, { role: 'bot', text: `🤔 ${t('ဒီအချိန်မှာ ဖြေကြားလို့ မရသေးပါ')}\n\n${t('ခဏအကြာမှာ ထပ်ကြိုးစားကြည့်ပါ')}\n\n${t('ဥပမာ — "ဆက်သွယ်ရန်" · "မြေကွက် ရန်ကုန်" · "ဈေးနှုန်း"')}` }]);
    } finally {
      setBusy(false);
    }
  };

  const submitContact = async () => {
    if (cfBusy) return;
    if (!cfName.trim() || !cfPhone.trim() || !cfEmail.trim()) {
      setMsgs((m) => [...m, { role: 'bot', text: t('⚠️ နာမည်၊ ဖုန်းနံပါတ် နှင့် အီးမေးလ် ထည့်ပေးပါ') }]);
      return;
    }
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(cfEmail.trim())) {
      setMsgs((m) => [...m, { role: 'bot', text: `⚠️ ${t('အီးမေးလ် ပုံစံ မမှန်ပါ')}` }]);
      return;
    }
    setCfBusy(true);
    try {
      await api.post('/api/public/inquiries', {
        property_id: cf.propId,
        name: cfName.trim(),
        phone: cfPhone.trim(),
        email: cfEmail.trim(),
        message: (cfMsg.trim() || `${cf.title ? '「' + cf.title + '」 စိတ်ဝင်စားပါသည်' : 'AI Chat မှ ဆက်သွယ်လိုပါသည်'}`),
        source: 'ai_chat',
      });
      setMsgs((m) => [...m, { role: 'user', text: `👤 ${cfName.trim()} — 📞 ${cfPhone.trim()}` }]);
      setMsgs((m) => [...m, { role: 'bot', text: `✅ ${cf.title ? `「${cf.title}」 ` : ''}${t('အချက်အလက် ရောက်ရှိပါပြီ — ကျွန်ုပ်တို့ အဖွဲ့က မကြာမီ ဆက်သွယ်ပေးပါမည်။ ကျေးဇူးတင်ပါသည်! 🙏')}` }]);
      setCf(null); setCfName(''); setCfPhone(''); setCfEmail(''); setCfMsg('');
    } catch {
      setMsgs((m) => [...m, { role: 'bot', text: t('⚠️ ပို့၍ မရပါ — ခဏအကြာတွင် ပြန်ကြိုးစားပါ သို့မဟုတ် ဖုန်းဖြင့် တိုက်ရိုက် ဆက်သွယ်ပါ') }]);
    } finally {
      setCfBusy(false);
    }
  };

  const go = (id) => {
    setOpen(false);
    navigate(`/properties/${id}`);
  };
  const goArticle = (id) => {
    setOpen(false);
    navigate(`/knowledge#a${id}`);
  };

  // 📢 ကြော်ငြာ/ကြေညာချက် ကတ်ကို နှိပ်လို့ရအောင် (ဖောက်သည် တိုင်ချက် ၂၀၂၆-၁၀-၁၂ —
  //    ကြေညာချက် ကတ်သည် <div cursor:default> ဖြစ်သဖြင့် နှိပ်လို့ မရခဲ့ပါ · AdCard/CustomerBell နည်းတူ)
  //  ① link ရှိသည် — အတွင်း လမ်းကြောင်း → SPA · အပြင် http(s) → tab အသစ်
  //  ② link မရှိသည် — ထို ကြော်ငြာ နေရာ (/ad/:placement) စာမျက်နှာသို့ (မရှိလျှင် /ad/news)
  const openAnnouncement = (a) => {
    const target = String(a?.link || '').trim();
    if (target.startsWith('/')) { setOpen(false); navigate(target); return; }
    if (/^https?:\/\//i.test(target)) { window.open(target, '_blank', 'noopener,noreferrer'); return; }
    setOpen(false);
    navigate(`/ad/${encodeURIComponent(String(a?.placement || '').trim() || 'news')}`);
  };

  // 🏷 bot အဖြေ စာသားထဲက tag များ → နှိပ်လို့ရသော chip
  //    (ဖောက်သည် တိုင်ချက် ၂၀၂၆-၁၀-၁၂ — bot က “tag chip ကို နှိပ်ပြီး ရှာလို့ရတယ်” ဆိုသော်လည်း
  //     စာသားထဲက tag ကို နှိပ်လို့ မရဘဲ အောက်က chip စာရင်းမှာသာ ရခဲ့သည်။) — tag ရှိမှသာ
  //    ခွဲပြီး မရှိလျှင် မူရင်း စာသားအတိုင်း ပြသည်။
  const renderMsgText = (m) => {
    const segs = m.role === 'bot' && allTags.length ? linkifyTags(m.text, allTags) : [{ text: m.text }];
    if (segs.every((sg) => !sg.tag)) return <div className="ai-msg-text">{m.text}</div>;
    return (
      <div className="ai-msg-text">
        {segs.map((sg, k) => (sg.tag ? (
          <button
            key={k}
            type="button"
            className="ai-tag-link"
            title={sg.tag}
            onClick={() => send(sg.tag)}
            disabled={busy}
          >{sg.text}</button>
        ) : <span key={k}>{sg.text}</span>))}
      </div>
    );
  };

  return (
    <>
      {/* Floating chat button + panel — boxRef အတွင်းနှိပ်လျှင် မပိတ် · ပြင်ပကို နှိပ်လျှင် ပိတ် */}
      <div ref={boxRef} className="ai-chat-root">
      <button
        type="button"
        className={`ai-chat-fab ${open ? 'open' : ''}`}
        aria-label="AI Chat Bot"
        onClick={() => setOpen((o) => !o)}
      >
        {open ? <svg className="x-close" viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="2.4"><path d="M18 6L6 18M6 6l12 12" /></svg> : <span className="ai-chat-fab-emoji" aria-hidden="true">🤖</span>}
        {!open && <span className="ai-chat-fab-pulse" />}
      </button>

      {/* Chat panel */}
      {open && (
        <div className="ai-chat-panel" role="dialog" aria-label="AI Chat Bot">
          <div className="ai-chat-head">
            <span className="ai-chat-avatar">{mode === 'live' ? '💬' : '🤖'}</span>
            <span className="ai-chat-title">{mode === 'live' ? t('ဝန်ထမ်းနှင့် စကားပြော') : 'AI Chat Bot'}</span>
            <button
              type="button"
              className="ai-chat-mode"
              onClick={() => setMode((m) => (m === 'ai' ? 'live' : 'ai'))}
              title={mode === 'live' ? t('AI လက်ထောက်သို့ ပြန်') : t('ဝန်ထမ်းနှင့် စကားပြော')}
            >
              {mode === 'live' ? '🤖 AI' : `💬 ${t('ဝန်ထမ်း')}`}
            </button>
            {/* 🟢 AI mode တွင်သာ — live mode တွင် LiveChatPanel က တကယ့် ဝန်ထမ်း အွန်လိုင်းအခြေအနေ ပြသည် */}
            {mode !== 'live' && <span className="ai-chat-live"><i className="ai-live-dot" />{t('အွန်လိုင်း')}</span>}
          </div>
          {mode === 'live' ? (
            <LiveChatPanel onBack={() => setMode('ai')} />
          ) : (
          <>
          <div className="ai-chat-list" ref={listRef}>
            {msgs.map((m, i) => (
              <div key={i} className={`ai-msg ${m.role}`}>
                {renderMsgText(m)}
                {m.contactOffer && (
                  <button
                    type="button"
                    className="ai-card ai-contact-offer"
                    onClick={() => setCf({ propId: m.propId, title: m.title })}
                  >
                    <span className="ai-card-ico">📝</span>
                    <div className="ai-card-body">
                      <div className="ai-card-title">{t('ဆက်သွယ်ရန် အချက်အလက် ထားခဲ့မည်')}</div>
                      <div className="ai-card-desc">{t('နာမည် + ဖုန်းနံပါတ် ထည့်၍ ပို့ပါ — ကျွန်ုပ်တို့ ပြန်ဆက်သွယ်ပါမည်')}</div>
                    </div>
                  </button>
                )}
                {m.articles && m.articles.length > 0 && (
                  <div className="ai-msg-cards">
                    {m.articles.map((a) => (
                      <button key={a.id} type="button" className="ai-card" onClick={() => goArticle(a.id)}>
                        <span className="ai-card-ico">📚</span>
                        <div className="ai-card-body">
                          <div className="ai-card-title">{a.title}</div>
                          {a.category && <div className="ai-card-loc">🏷 {a.category}</div>}
                          <div className="ai-card-desc">{a.excerpt}</div>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
                {m.announcements && m.announcements.length > 0 && (
                  <div className="ai-msg-cards">
                    {m.announcements.map((a) => (
                      <button
                        key={a.id}
                        type="button"
                        className="ai-card ai-ann-card"
                        title={a.title}
                        onClick={() => openAnnouncement(a)}
                      >
                        <span className="ai-card-ico">📢</span>
                        <div className="ai-card-body">
                          <div className="ai-card-title">{a.title}</div>
                          <div className="ai-card-desc">{a.message}</div>
                          {/* နှိပ်လို့ရကြောင်း ဖောက်သည် သိစေရန် — CustomerBell/AdCard နည်းတူ */}
                          <div className="ai-card-more">{t('ကြည့်ရန်')} →</div>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
                {m.hiddenItems && m.hiddenItems.length > 0 && !m.expanded && (
                  <button type="button" className="ai-chip ai-chip-view" onClick={() => setMsgs((prev) => prev.map((msg, idx) => idx === i ? { ...msg, expanded: true, items: msg.hiddenItems } : msg))} disabled={busy}>
                    👁 {t('ကြည့်မည်')} ({m.hiddenItems.length})
                  </button>
                )}
                {m.items && m.items.length > 0 && (
                  <div className="ai-msg-cards">
                    {m.items.slice(0, 4).map((p) => (
                      <button key={p.id} type="button" className="ai-card" onClick={() => go(p.id)}>
                        <ImgFallback src={thumbUrl(p.photos?.[0] || null)} alt="" className="ai-card-img" fallbackClass="ai-card-img ai-card-img-fb" />
                        <div className="ai-card-body">
                          <div className="ai-card-title">{p.title}</div>
                          {/* 🌐 နေရာနာမည် — ဒေတာတန်ဖိုး မထိ၊ ပြသရာတွင် ဘာသာပြန် */}
                          <div className="ai-card-loc">📍 {[nameLabel(locNames, p.township), nameLabel(locNames, p.region)].filter(Boolean).join(', ')}</div>
                          <div className="ai-card-price">{priceText(p)}</div>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
                {m.suggestions && m.suggestions.length > 0 && (
                  <div className="ai-msg-suggestions">
                    {m.suggestions.map((sg, si) => (
                      <button key={si} type="button" className="ai-chip ai-chip-sg" onClick={() => send(sg)} disabled={busy}>{sg}</button>
                    ))}
                  </div>
                )}
              </div>
            ))}
            {busy && <div className="ai-msg bot"><div className="ai-msg-text ai-typing"><span /> <span /> <span /></div></div>}
          </div>
          {cf && (
            <div className="ai-chat-form">
              <div className="ai-chat-form-head">
                <div className="ai-chat-form-title">📞 {t('ဆက်သွယ်ရန် အချက်အလက် ထည့်ပါ')}{cf.title ? ` — ${cf.title}` : ''}</div>
                <button type="button" className="ai-chat-form-close" aria-label={t('ပိတ်မည်')} onClick={() => setCf(null)} disabled={cfBusy}>✕</button>
              </div>
              <input className="input" value={cfName} onChange={(e) => setCfName(e.target.value)} placeholder={t('နာမည်')} disabled={cfBusy} />
              <input className="input" value={cfPhone} onChange={(e) => setCfPhone(e.target.value)} placeholder={t('ဖုန်းနံပါတ်')} inputMode="tel" disabled={cfBusy} />
              <input className="input" type="email" value={cfEmail} onChange={(e) => setCfEmail(e.target.value)} placeholder={t('အီးမေးလ်')} autoComplete="email" disabled={cfBusy} />
              <input className="input" value={cfMsg} onChange={(e) => setCfMsg(e.target.value)} placeholder={t('မက်ဆေ့ချ် (မလိုလျှင် ချန်)')} disabled={cfBusy} />
              <button type="button" className="ai-chat-send" style={{ width: '100%' }} onClick={submitContact} disabled={cfBusy || !cfName.trim() || !cfPhone.trim() || !cfEmail.trim()}>
                {cfBusy ? t('ပို့နေသည်…') : `📨 ${t('ပို့မည် — ကျွန်ုပ်တို့ ပြန်ဆက်သွယ်ပါမည်')}`}
              </button>
            </div>
          )}
          {/* 🌐 chip စာသား — fixed contact chip ကိုသာ ဘာသာပြန် (send() သို့ မူရင်းမြန်မာ စာသား ပို့သည်) */}
          <div className="ai-chat-chips">
            {/* 💬 ဝန်ထမ်းနှင့် တိုက်ရိုက် စကားပြော — AI မှ မဟုတ်ဘဲ လူက ဖြေရန် */}
            <button type="button" className="ai-chip ai-chip-live" onClick={() => setMode('live')}>
              💬 {t('ဝန်ထမ်းနှင့် စကားပြော')}
            </button>
            {[CONTACT_CHIP, ...adminChips, ...tagChips.map((tg) => `🏷️ ${tg}`), ...faqChips].map((c, i) => (
              <button key={`${i}-${c}`} type="button" className="ai-chip" onClick={() => send(c.replace(/^🏷️\s*/, ''))} disabled={busy}>{c === CONTACT_CHIP ? t(c) : c}</button>
            ))}
          </div>
          <div className="ai-chat-input-row">
            <input
              ref={inputRef}
              className="input ai-chat-input"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') send(); }}
              placeholder={t('မြန်မာလို ရိုက်ပါ…')}
            />
            {/* svg သာ ပါသဖြင့် screen reader က ဘာ မ ဖတ်နိုင် — aria-label မဖြစ်မနေ */}
            <button type="button" className="ai-chat-send" aria-label={t('ပို့မည်')} onClick={() => send()} disabled={busy || !input.trim()}>
              <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M2.01 21L23 12 2.01 3 2 10l15 2-15 2z" /></svg>
            </button>
          </div>
          </>
          )}
        </div>
      )}
      </div>
    </>
  );
}
