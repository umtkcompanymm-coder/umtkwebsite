import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../api.js';
import { useLang } from '../../context/LangContext.jsx';
import ShareMenu from '../../components/ShareMenu.jsx';
import { KNOWLEDGE_CATEGORIES, categoryOf, coverFor } from '../../lib/knowledgeCategories.js';
import { EmptyState } from '../../components/EmptyState.jsx';

const FILE_ICONS = {
  pdf: '📄', doc: '📝', docx: '📝', xls: '📊', xlsx: '📊',
  ppt: '📽️', pptx: '📽️', zip: '📦', rar: '📦', txt: '📃', csv: '📊',
  mp3: '🎵', wav: '🎵', m4a: '🎵',
  mp4: '🎬', webm: '🎬', mov: '🎬', mkv: '🎬',
};
const extOf = (name = '') => String(name).split('.').pop()?.toLowerCase() || '';
const isImgExt = (e) => ['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'avif', 'svg'].includes(e);
const isVidExt = (e) => ['mp4', 'webm', 'mov', 'mkv', 'ogv', 'm4v', '3gp'].includes(e);

// 🌐 ဘာသာစကား အလိုက် ရက်စွဲ format — 中文 က မြန်မာ ရက်စွဲပုံစံ မဖြစ်စေရ (၃ ဘာသာလုံး)
const DATE_LOCALE = { my: 'my-MM', en: 'en-US', zh: 'zh-CN' };

function fmtDate(iso, lang) {
  try {
    return new Date(iso).toLocaleDateString(DATE_LOCALE[lang] || 'my-MM', { day: 'numeric', month: 'short', year: 'numeric' });
  } catch {
    return new Date(iso).toLocaleDateString();
  }
}

function FileChip({ file }) {
  const { t } = useLang();
  // 🛟 မီဒီယာ ဖိုင် မရ (404 — uploads/ ဖိုင် ပျောက်) ဖြစ်လျှင် အလွတ် ပုံပျက် (alt စာသား) မပြဘဲ
  // ဖိုင် chip (မြင်သာသော ဒေါင်းလုဒ် ခလုတ်နှင့်) သို့ ကျသည် — ဖိုင်နာမည်/ဒေါင်းလုဒ်လင့် ဆက်ရှိသည်
  const [broken, setBroken] = useState(false);
  const ext = extOf(file.original_name || file.filename);
  const isImg = !broken && (file.kind === 'photo' || isImgExt(ext));
  const isVid = !broken && (file.kind === 'video' || isVidExt(ext));
  const url = file?.url || '';
  const name = file.original_name || file.filename || '';
  const dlName = name || `knowledge-file-${Date.now()}`;

  // ဓာတ်ပုံ — thumbnail ကတ် (ကြည့်ရန် = ပုံအကြီး ဖွင့် · ဒေါင်းလုဒ်လည်း ရသည်)
  if (isImg) {
    return (
      <span className="kn-media">
        <a className="kn-img" href={url} target="_blank" rel="noopener noreferrer" title={name} aria-label={`${name} — ${t('ဖွင့်ကြည့်ရန်')}`}>
          <img src={url} alt={name} loading="lazy" onError={() => setBroken(true)} />
        </a>
        <a className="kn-media-dl" href={url} download={dlName} title={t('ဒေါင်းလုဒ်')} aria-label={`${name} — ${t('ဒေါင်းလုဒ်')}`} onClick={(e) => e.stopPropagation()}>
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><path d="M7 10l5 5 5-5" /><path d="M12 15V3" />
          </svg>
        </a>
      </span>
    );
  }

  // ဗီဒီယို — thumbnail ကတ် (ကြည့်ရန် = ဗီဒီယို ဖွင့် · ဒေါင်းလုဒ်လည်း ရသည်)
  if (isVid) {
    return (
      <span className="kn-media">
        <a className="kn-img" href={url} target="_blank" rel="noopener noreferrer" title={name} aria-label={`${name} — ${t('ဖွင့်ကြည့်ရန်')}`}>
          <video src={url} muted playsInline preload="metadata" onError={() => setBroken(true)} />
          <span className="kn-vid-play">▶</span>
        </a>
        <a className="kn-media-dl" href={url} download={dlName} title={t('ဒေါင်းလုဒ်')} aria-label={`${name} — ${t('ဒေါင်းလုဒ်')}`} onClick={(e) => e.stopPropagation()}>
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><path d="M7 10l5 5 5-5" /><path d="M12 15V3" />
          </svg>
        </a>
      </span>
    );
  }

  // အခြား ဖိုင်များ — ဒေါင်းလုဒ် chip (ဖိုင် ၄၀၄/မရလျှင်လည်း ဤပုံစံသို့ ကျသည်)
  return (
    <a className="kn-file-chip" href={url} download={dlName} target="_blank" rel="noopener noreferrer">
      <span className="kn-file-ico">{FILE_ICONS[ext] || '📁'}</span>
      <span className="kn-file-name">{name}</span>
      {/* ⬇ ပါသော အစိမ်း ခလုတ် — ဖိုင်တစ်ခုချင်းစီဘေးတွင် ဒေါင်းလုဒ်ခလုတ် ရှင်းရှင်းလင်းလင်း မြင်ရန် */}
      <span className="kn-file-act">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><path d="M7 10l5 5 5-5" /><path d="M12 15V3" />
        </svg>
        {t('ဒေါင်းလုဒ်')}
      </span>
    </a>
  );
}

function ArticleCard({ a, open, onToggle, featured = false }) {
  const { t, lang } = useLang();
  const topic = coverFor(a);
  const files = a.files || [];
  const cat = categoryOf(a.category);

  const download = () => {
    const lines = [
      a.title,
      fmtDate(a.created_at, lang) + (cat ? ` — ${t(cat.label)}` : ''),
      '',
      a.body || '',
      '',
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const slug = String(a.title || '').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'article';
    const link = document.createElement('a');
    link.href = url;
    link.download = `knowledge-${a.id}-${slug}.txt`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <article className={`kn-card${featured ? ' kn-featured' : ''}`} id={`kn-card-${a.id}`}>
      <div className="kn-card-body">
        <div className="kn-card-top">
          <span className="kn-tile" style={{ background: `color-mix(in srgb, ${topic.color} 14%, transparent)`, color: topic.color }}>{topic.icon}</span>
          <div className="kn-card-head">
            <h2 className="kn-title">{a.title}</h2>
            <span className="kn-date">{fmtDate(a.created_at, lang)}</span>
            <span className="kn-badges">
              {a.pinned && (
                <span className="kn-pin-badge" title={t('ထိပ်ဆုံး')}>★ {t('ထိပ်ဆုံး')}</span>
              )}
              {cat && (
                <span className="kn-cat-badge" style={{ color: cat.color, background: `color-mix(in srgb, ${cat.color} 12%, transparent)` }}>
                  {cat.icon} {t(cat.label)}
                </span>
              )}
            </span>
          </div>
        </div>

        {!open && (
          <p className="kn-excerpt">{a.body}</p>
        )}
        {open && (
          <div className="kn-body-open">{a.body}</div>
        )}

        {files.length > 0 && (
          <div className="kn-files">
            {files.map((f) => <FileChip key={f.id} file={f} />)}
          </div>
        )}
      </div>
      {a.body && (
        <div className="kn-foot">
          <span className="kn-count">
            <span className="kn-views" title={t('ကြည့်ရှုမှု')}>👁 {(a.views || 0).toLocaleString()}</span>
            {files.length > 0 && <span>· {files.length} {t('ဖိုင်')}</span>}
          </span>
          <div className="kn-actions">
            <ShareMenu url={`${window.location.origin}${window.location.pathname}#a${a.id}`} title={a.title}
              trigger={
                <button className="kn-act" title={t('မျှဝေရန်')} aria-label={t('မျှဝေရန်')}>
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="18" cy="5" r="3" /><circle cx="6" cy="12" r="3" /><circle cx="18" cy="19" r="3" />
                    <path d="M8.59 13.51l6.83 3.98M15.41 6.51l-6.82 3.98" />
                  </svg>
                </button>
              } />
            <button
              className="kn-act"
              onClick={download}
              title={t('ဒေါင်းလုဒ်')}
              aria-label={t('ဒေါင်းလုဒ်')}
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                <path d="M7 10l5 5 5-5" /><path d="M12 15V3" />
              </svg>
            </button>
            <button className="kn-read" onClick={onToggle}>
              {open ? t('ခေါက်သိမ်းရန်') : t('ဖတ်ရန်')}
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" style={{ transform: open ? 'rotate(180deg)' : 'none', transition: 'transform .2s' }}>
                <path d="M6 9l6 6 6-6" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
          </div>
        </div>
      )}
    </article>
  );
}

export default function SiteKnowledge() {
  const { t, lang } = useLang();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');
  const [openIds, setOpenIds] = useState(new Set());
  // ဖွင့်ပြီးသား article တစ်ခုကို page တစ်ကြိမ်တွင် ၁ ကြိမ်သာ view ရေတွက်ရန်
  const countedRef = useRef(new Set());

  const countView = (id) => {
    if (countedRef.current.has(id)) return;
    countedRef.current.add(id);
    api.post(`/api/public/knowledge/${id}/view`, {})
      .then((res) => {
        if (res && typeof res.views === 'number') {
          setItems((prev) => prev.map((a) => (a.id === id ? { ...a, views: res.views } : a)));
        }
      })
      .catch(() => {}); // view ရေတွက်မှု မအောင်လျှင် page ကို မထိခိုက်စေရ
  };

  useEffect(() => {
    api.get('/api/public/knowledge')
      .then((res) => { setItems(res.items || []); setLoading(false); })
      .catch(() => setLoading(false));
    // 🌐 lang — ဆောင်းပါး ခေါင်းစဉ်/စာသား (DB ဘာသာပြန်) ပါ ပြန်ဆွဲ
  }, [lang]);

  // ကဏ္ဍ filter pills — ဆောင်းပါးတစ်ခုခုတွင် ရှိသော ကဏ္ဍများသာ ပြသည်
  const cats = useMemo(() => {
    const seen = new Set(items.map((a) => a.category).filter(Boolean));
    return KNOWLEDGE_CATEGORIES.filter((c) => seen.has(c.key));
  }, [items]);

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return items.filter((a) => {
      if (cat && a.category !== cat) return false;
      if (!needle) return true;
      return String(a.title || '').toLowerCase().includes(needle) ||
        String(a.body || '').toLowerCase().includes(needle);
    });
  }, [items, q, cat]);

  // Deep link — /knowledge#a{id} ဖြင့် လာလျှင် ထိုဆောင်းပါး ဖွင့်၍ ရွှေ့ပေးသည် (share မှ လာသော link များ)
  // (page ပေါ်တွင် ရှိနေစဉ် hash ပြောင်းလာလျှင်လည်း အလုပ်လုပ်ရန် hashchange နားထောင်သည်)
  const [hash, setHash] = useState(() => window.location.hash);
  useEffect(() => {
    const onChange = () => setHash(window.location.hash);
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);

  useEffect(() => {
    const m = /#a(\d+)/.exec(hash || '');
    if (!m) return;
    const id = Number(m[1]);
    if (!items.some((x) => x.id === id)) return;
    setOpenIds((s) => new Set(s).add(id));
    countView(id);
    requestAnimationFrame(() => {
      setTimeout(() => {
        document.getElementById(`kn-card-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 80);
    });
  }, [items, hash]);

  const totalFiles = useMemo(() => items.reduce((n, a) => n + (a.files?.length || 0), 0), [items]);
  const [featured, ...rest] = q.trim() ? [] : filtered;
  const gridItems = q.trim() ? filtered : rest;

  const toggle = (id) => setOpenIds((s) => {
    const n = new Set(s);
    const opening = !n.has(id);
    if (opening) n.add(id); else n.delete(id);
    if (opening) countView(id); // ဖတ်ရန် ဖွင့်သည့်အခါ view ရေတွက်
    return n;
  });

  const hero = (
    <section className="kn-hero">
      <div className="kn-hero-inner">
        <span className="kn-badge">📚 {t('အသိပညာ')}</span>
        <h1>{t('မြန်မာ့ အိမ်ခြံမြေ အသိပညာ')}</h1>
        <p>{t('အိမ်ခြံမြေ ဝယ်ယူခြင်း၊ ရောင်းချခြင်း၊ ငှားရမ်းခြင်း အတွက် လက်တွေ့ အကြံပြုချက်များ')}</p>
        <div className="kn-search">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <circle cx="11" cy="11" r="7" /><path d="M21 21l-4.35-4.35" strokeLinecap="round" />
          </svg>
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={t('အသိပညာ ရှာရန်…')}
            aria-label={t('အသိပညာ ရှာရန်…')}
          />
        </div>
        <div className="kn-stats">
          <span>{items.length} {t('ဆောင်းပါး')}</span>
          <span className="kn-stat-dot">•</span>
          <span>{totalFiles} {t('ဖိုင်')}</span>
        </div>
      </div>
    </section>
  );

  if (loading) {
    return (
      <>
        {hero}
        <section className="site-section">
          <div className="knowledge-grid">
            {[1, 2, 3].map((i) => (
              <div className="card card-pad" key={i}>
                <div className="sk" style={{ height: 18, width: '60%', marginBottom: 10 }} />
                <div className="sk" style={{ height: 12, width: '100%', marginBottom: 8 }} />
                <div className="sk" style={{ height: 12, width: '90%' }} />
              </div>
            ))}
          </div>
        </section>
      </>
    );
  }

  if (!items.length) {
    return (
      <>
        {hero}
        <section className="site-section">
          <div className="kn-empty">{t('အသိပညာ စာမျက်နှာတွင် စာသား မရှိသေးပါ')}</div>
        </section>
      </>
    );
  }

  return (
    <>
      {hero}
      <section className="site-section">
        {cats.length > 0 && (
          <div className="kn-cats" role="group" aria-label={t('ကဏ္ဍ')}>
            <button className={`pill${!cat ? ' active' : ''}`} onClick={() => setCat('')}>{t('အားလုံး')}</button>
            {cats.map((c) => (
              <button
                key={c.key}
                className={`pill${cat === c.key ? ' active' : ''}`}
                onClick={() => setCat(cat === c.key ? '' : c.key)}
                style={cat === c.key ? { background: c.color, borderColor: c.color } : undefined}
              >
                {c.icon} {t(c.label)}
              </button>
            ))}
          </div>
        )}
        {featured && (
          <div className="kn-featured-wrap">
            <ArticleCard a={featured} open={openIds.has(featured.id)} onToggle={() => toggle(featured.id)} featured />
          </div>
        )}
        {gridItems.length > 0 && (
          <div className="kn-grid">
            {gridItems.map((a) => (
              <ArticleCard key={a.id} a={a} open={openIds.has(a.id)} onToggle={() => toggle(a.id)} />
            ))}
          </div>
        )}
        {!gridItems.length && !featured && (
          <EmptyState compact icon="🔍" title={t('ရှာဖွေမှု ရလဒ် မရှိပါ')} hint={t('ကဏ္ဍ သို့မဟုတ် ရှာဖွေမှု ပြောင်းကြည့်ပါ')} />
        )}
      </section>
    </>
  );
}
