import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../../api.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { useLang } from '../../context/LangContext.jsx';
import { useConfirm } from '../../components/ConfirmDialog.jsx';
import { areaText } from '../../components/Labels.jsx';
import { useToast } from '../../components/Toast.jsx';

// ============================================================
//  AI လက်ထောက် — တန်ဖိုးခန့်မှန်း · AI ရှာဖွေ · ဈေးကွက် · စနစ်ကျန်းမာရေး
//  (Gemini key မရှိရင်လည်း data-driven ဖြင့် အလုပ်လုပ်သည်)
// ============================================================

const TYPE_OPTIONS = [
  ['land', 'မြေကွက်'], ['house', 'အိမ်'], ['condo', 'တိုက်ခန်း/ကွန်ဒို'], ['farm', 'ခြံ/လယ်မြေ'],
  ['shop', 'ဆိုင်'], ['office', 'ရုံး'], ['other', 'အခြား'],
];
const UNIT_OPTIONS = [['acres', 'ဧက'], ['sqft', 'စတုရန်းပေ'], ['sqm', 'စတုရန်းမီတာ'], ['perches', 'ပါချာ']];
const TYPE_LABEL = Object.fromEntries(TYPE_OPTIONS);

const lakh = (v) => (v == null || !Number.isFinite(Number(v))) ? '—' : `${Math.round(Number(v) / 100000).toLocaleString('en-US')} သိန်း`;

const TABS = [
  { key: 'estimate', label: '💰 တန်ဖိုးခန့်မှန်း' },
  { key: 'search', label: '🔎 AI ရှာဖွေ' },
  { key: 'studio', label: '📝 Script Studio' },
  { key: 'market', label: '📊 ဈေးကွက်' },
  { key: 'health', label: '🩺 စနစ်ကျန်းမာရေး' },
];

export default function AiPage() {
  const { t } = useLang();
  const [tab, setTab] = useState('estimate');
  return (
    <div className="ai-page">
      <div className="ai-tabs" role="tablist">
        {TABS.map((tb) => (
          <button key={tb.key} type="button" role="tab" aria-selected={tab === tb.key}
            className={`ai-tab${tab === tb.key ? ' on' : ''}`} onClick={() => setTab(tb.key)}>
            {t(tb.label)}
          </button>
        ))}
      </div>
      {tab === 'estimate' && <EstimateTab t={t} />}
      {tab === 'search' && <SearchTab t={t} />}
      {tab === 'studio' && <ScriptStudioTab t={t} />}
      {tab === 'market' && <MarketTab t={t} />}
      {tab === 'health' && <HealthTab t={t} />}
    </div>
  );
}

// ---------- 1) တန်ဖိုးခန့်မှန်း ----------
function EstimateTab({ t }) {
  const [f, setF] = useState({ type: 'land', purpose: 'sale', township: '', region: '', area: '1', area_unit: 'acres', bedrooms: '' });
  const [res, setRes] = useState(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');
  const [stats, setStats] = useState(null);
  const [statRegion, setStatRegion] = useState('');
  const [townships, setTownships] = useState([]);
  const [townshipsByRegion, setTownshipsByRegion] = useState({});

  useEffect(() => {
    api.get('/api/ai/township-stats').then((j) => setStats(j.items || [])).catch(() => setStats([]));
    // မြို့နယ် dropdown — Administration မှ စီမံထားသော စာရင်း + ရှိပြီးသား ဒေတာမှ စုသည်
    api.get('/api/properties/locations')
      .then((j) => {
        setTownships(j.townships || []);
        setTownshipsByRegion(j.townshipsByRegion || {});
      })
      .catch(() => {});
  }, []);

  const set = (k, v) => setF((s) => ({ ...s, [k]: v }));
  // ဒေသ ရွေးလျှင် — ထိုဒေသအတွင်းရှိ မြို့နယ်များသာ dropdown မှာ ပြ (ရွေးထားသော မြို့နယ် မပါလျှင် ရှင်း)
  const townshipOptions = f.region && townshipsByRegion[f.region]
    ? townshipsByRegion[f.region]
    : townships;
  const setRegion = (v) => {
    const opts = v && townshipsByRegion[v] ? townshipsByRegion[v] : townships;
    if (f.township && opts.length && !opts.includes(f.township)) set('township', '');
    set('region', v);
  };

  const run = async () => {
    setLoading(true); setErr(''); setRes(null);
    try {
      const q = new URLSearchParams();
      for (const [k, v] of Object.entries(f)) if (v !== '' && v != null) q.set(k, v);
      setRes(await api.get(`/api/ai/estimate?${q.toString()}`));
    } catch (e) { setErr(e.message); } finally { setLoading(false); }
  };

  const rows = (stats || []).filter((r) => !statRegion || r.region === statRegion);
  const regions = [...new Set((stats || []).map((r) => r.region).filter(Boolean))];

  return (
    <div className="ai-grid admin-ai">
      <div className="ai-card">
        <h3 className="ai-card-title">📍 ဈေးနှုန်း ခန့်မှန်း — အလားတူ စာရင်းများမှ တွက်ချက်သည်</h3>
        <div className="ai-est-wrap">
        <div className="ai-form">
          <label>အမျိုးအစား
            <select value={f.type} onChange={(e) => set('type', e.target.value)}>
              {TYPE_OPTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </label>
          <label>ရည်ရွယ်ချက်
            <select value={f.purpose} onChange={(e) => set('purpose', e.target.value)}>
              <option value="sale">ရောင်းရန်</option><option value="rent">ငှားရန်</option>
            </select>
          </label>
          <label>မြို့နယ်
            <select value={f.township} onChange={(e) => set('township', e.target.value)}>
              <option value="">— ရွေးပါ —</option>
              {townshipOptions.map((tw) => <option key={tw} value={tw}>{tw}</option>)}
            </select>
          </label>
          <label>ဒေသ (မြို့နယ် မသေချာလျှင်)
            <select value={f.region} onChange={(e) => setRegion(e.target.value)}>
              <option value="">—</option>
              {regions.map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
          </label>
          <label>အကျယ်
            <input type="number" min="0" step="any" value={f.area} onChange={(e) => set('area', e.target.value)} />
          </label>
          <label>ယူနစ်
            <select value={f.area_unit} onChange={(e) => set('area_unit', e.target.value)}>
              {UNIT_OPTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </label>
          <label>အိပ်ခန်း
            <input type="number" min="0" value={f.bedrooms} onChange={(e) => set('bedrooms', e.target.value)} placeholder="မလို" />
          </label>
        </div>
        <div className="ai-est-act">
          <button className="btn" onClick={run} disabled={loading}>
            {loading ? 'ခန့်မှန်းနေသည်…' : '✨ ခန့်မှန်းမည်'}
          </button>
        </div>
        </div>
        {err && <div className="ai-err">{err}</div>}
      </div>

      {res && (
        <div className="ai-card">
          <h3 className="ai-card-title">📋 ခန့်မှန်းချက် — {res.locality} ({TYPE_LABEL[f.type] || f.type})</h3>
          <div className="ai-stat-row">
            <div className="ai-stat"><span className="ai-stat-v">{lakh(res.estimate)}</span><span className="ai-stat-l">ခန့်မှန်း ဈေးနှုန်း</span></div>
            <div className="ai-stat"><span className="ai-stat-v">{lakh(res.estimateMin)} – {lakh(res.estimateMax)}</span><span className="ai-stat-l">ဈေးအကွာအဝေး</span></div>
            <div className="ai-stat"><span className="ai-stat-v">{res.per_sqft ? Math.round(res.per_sqft).toLocaleString('en-US') : '—'}</span><span className="ai-stat-l">ကျပ်/စတုရန်းပေ (ပျမ်းမျှ)</span></div>
            <div className="ai-stat"><span className="ai-stat-v">{res.rent_estimate ? lakh(res.rent_estimate) + '/လ' : '—'}</span><span className="ai-stat-l">အငှား ခန့်မှန်း</span></div>
            <div className="ai-stat"><span className="ai-stat-v">{res.roi != null ? `${res.roi.toFixed(1)}%` : '—'}</span><span className="ai-stat-l">ROI (နှစ်စဉ်)</span></div>
            <div className="ai-stat"><span className="ai-stat-v">{res.comparables} ခု</span><span className="ai-stat-l">နှိုင်းယှဉ်စာရင်း</span></div>
          </div>
          {res.gemini?.narrative && <div className="ai-note">🤖 {res.gemini.narrative}</div>}
          {!res.gemini?.enabled && (
            <div className="ai-hint">💡 ပိုမိုတိကျသော ရှင်းလင်းချက် လိုချင်လျှင် server/.env မှာ GEMINI_API_KEY ထည့်ပါ — ခန့်မှန်းချက်ကိုယ်တိုင်က ဒေတာမှ တွက်ထားပြီးသားပါ။</div>
          )}
        </div>
      )}

      <div className="ai-card ai-card-wide">
        <h3 className="ai-card-title">🏘️ မြို့နယ် စာရင်းအင်း (median ဈေး)</h3>
        <div className="ai-filter">
          <select value={statRegion} onChange={(e) => setStatRegion(e.target.value)}>
            <option value="">ဒေသ အားလုံး</option>
            {regions.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
        </div>
        <div className="ai-table-wrap">
        <table className="ai-table">
          <thead><tr><th>မြို့နယ်</th><th>ဒေသ</th><th>စာရင်း</th><th>ရနိုင်သည်</th><th>Median ဈေး</th><th>Median ငှားခ</th><th>ပျမ်းမျှ ကြည့်မှု</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.township}>
                <td>{r.township}</td><td>{r.region}</td>
                <td>{r.count}</td><td>{r.available}</td>
                <td>{lakh(r.median_price)}</td><td>{r.median_rent ? lakh(r.median_rent) + '/လ' : '—'}</td>
                <td>{r.avg_views}</td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan="7" style={{ textAlign: 'center', opacity: 0.6 }}>စာရင်း မရှိသေးပါ</td></tr>}
          </tbody>
        </table>
        </div>
      </div>
    </div>
  );
}

// ---------- 2) AI ရှာဖွေ ----------
function SearchTab({ t }) {
  const [q, setQ] = useState('');
  const [res, setRes] = useState(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');

  const run = async () => {
    if (!q.trim()) return;
    setLoading(true); setErr(''); setRes(null);
    try { setRes(await api.post('/api/ai/search', { query: q }, { skipGuard: true })); }
    catch (e) { setErr(e.message); } finally { setLoading(false); }
  };

  const chip = (k, v) => v && <span className="ai-chip" key={k}>{k}: {v}</span>;

  return (
    <div className="ai-grid admin-ai">
      <div className="ai-card ai-card-wide">
        <h3 className="ai-card-title">🔎 မြန်မာလို ရိုက်ရုံဖြင့် ရှာပါ</h3>
        <div className="ai-search-row">
          <input className="ai-search-input" value={q} onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && run()}
            placeholder='ဥပမာ — "တိုက်ခန်း မန္တလေး ၂ လုံး သိန်း ၅၀၀ အောက်" · "မြေကွက် ရန်ကုန် ငှားရန်"' />
          <button className="btn" onClick={run} disabled={loading}>{loading ? 'ရှာနေသည်…' : 'ရှာမည်'}</button>
        </div>
        {err && <div className="ai-err">{err}</div>}
        {res && (
          <>
            <div className="ai-chips">
              {chip('အမျိုးအစား', res.filters?.type ? TYPE_LABEL[res.filters.type] : '')}
              {chip('ရည်ရွယ်ချက်', res.filters?.purpose === 'sale' ? 'ရောင်း' : res.filters?.purpose === 'rent' ? 'ငှား' : '')}
              {chip('မြို့နယ်', res.filters?.township)}
              {chip('ဒေသ', res.filters?.region)}
              {chip('ဈေးအမြင့်ဆုံး', res.filters?.max_price ? lakh(res.filters.max_price) : '')}
              {chip('ဈေးအနိမ့်ဆုံး', res.filters?.min_price ? lakh(res.filters.min_price) : '')}
              {chip('အိပ်ခန်း', res.filters?.bedrooms ? `${res.filters.bedrooms} ခန်း` : '')}
              <span className="ai-hint"> · {res.count} ခု တွေ့သည်{res.gemini?.note ? ` · ${res.gemini.note}` : ''}</span>
            </div>
            <div className="ai-results">
              {res.items.map((p) => (
                <div key={p.id} className="ai-result">
                  <div>
                    <b>{p.title}</b>
                    <div className="ai-sub">{TYPE_LABEL[p.type] || p.type} · {[p.region, p.township].filter(Boolean).join('၊ ')} · {p.status === 'available' ? 'ရနိုင်သည်' : p.status}</div>
                  </div>
                  <div className="ai-price">{p.purpose === 'rent' || p.rent_price ? `${lakh(p.rent_price)}/လ` : lakh(p.price)}</div>
                </div>
              ))}
              {!res.items.length && <div className="ai-hint" style={{ padding: 12 }}>ဤ filter နှင့် ကိုက်ညီသော စာရင်း မရှိပါ — စာသားကို ပြောင်းကြည့်ပါ။</div>}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

// ---------- 2b) Script Studio — professional ကြော်ငြာ/ဗီဒီယို script ထုတ်လုပ်သူ ----------
const SCRIPT_TYPE_OPTS = [
  ['facebook', '📘 Facebook Advertisement'],
  ['tiktok', '🎵 TikTok / Reels'],
  ['youtube', '▶️ YouTube Video'],
  ['radio', '📻 Radio / Voice-over'],
  ['company', '🏢 Company Promotion'],
  ['realestate', '🏠 Real Estate Advertisement'],
];
const SCRIPT_TONE_OPTS = [
  ['professional', '👔 Professional'], ['friendly', '😊 Friendly'], ['urgent', '🔥 Urgent'], ['luxury', '👑 Luxury'], ['casual', '🎉 Casual'],
];
const SCRIPT_DUR_OPTS = [['15', '15 စက္ကန့်'], ['30', '30 စက္ကန့်'], ['45', '45 စက္ကန့်'], ['60', '60 စက္ကန့်'], ['90', '90 စက္ကန့်'], ['120', '120 စက္ကန့်']];
const SCRIPT_FEATURES = [
  '📘 Facebook / TikTok / YouTube Script', '🏢 Company Promotion', '🏠 Real Estate Advertisement',
  '🎙️ Voice-over Script', '💡 Hook / Storytelling / CTA', '📝 Short / Long Script', '🔄 နောက်ပိုင်း Paid Model သို့ upgrade လုပ်လို့ရ',
];

function StudioCopyBtn({ text, label }) {
  const { toast } = useToast();
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text || '');
      toast(`${label || 'စာသား'} — ကော်ပီပြီးပါပြီ`);
    } catch { toast('ကော်ပီ မရပါ — ကိုယ်တိုင် ရွေးကူးပါ', 'warning'); }
  };
  return (
    <button type="button" className="btn btn-outline btn-sm" onClick={copy} title="ကော်ပီကူးရန်">📋 ကူးယူ</button>
  );
}

function ScriptStudioTab({ t }) {
  const { toast } = useToast();
  const [f, setF] = useState({
    script_type: 'facebook', purpose: '', topic: '',
    duration: '60', tone: 'professional', language: 'my',
    brand: '', phone: '', details: '',
  });
  const [out, setOut] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const set = (k, v) => setF((s) => ({ ...s, [k]: v }));

  const generate = async () => {
    if (!f.topic.trim()) { toast('Topic ရိုက်ထည့်ပါ — ဘာကို ကြော်ငြာမလဲ', 'warning'); return; }
    setBusy(true); setErr(''); setOut(null);
    try {
      const j = await api.post('/api/ai/script-studio', {
        ...f, duration: Number(f.duration), topic: f.topic.trim(),
      }, { skipGuard: true });
      setOut(j);
    } catch (e) { setErr(e.message || 'ထုတ်၍ မရပါ'); }
    finally { setBusy(false); }
  };

  const typeLabel = SCRIPT_TYPE_OPTS.find(([k]) => k === f.script_type)?.[1] || '';
  const toneLabel = SCRIPT_TONE_OPTS.find(([k]) => k === f.tone)?.[1] || '';
  const mainText = out ? [out.title, out.hook, out.narration, out.cta, out.hashtags].filter(Boolean).join('\n\n') : '';
  const scriptText = out && out.shots?.length
    ? out.shots.map((s) => `[${s.t}] ${s.visual}\n${s.audio}`).join('\n\n')
    : out?.narration || '';

  return (
    <div className="ai-grid admin-ai">
      {/* ---- ထည့်သွင်းပုံစံ ---- */}
      <div className="ai-card">
        <h3 className="ai-card-title">🎬 Video / Advertisement Script — Professional Script Generator</h3>
        <div className="ai-sub" style={{ marginBottom: 10 }}>
          📱 Facebook / TikTok / YouTube Script · 🏢 Company Promotion · 🏠 Real Estate Advertisement · 🎙️ Voice-over Script —
          Hook / Storytelling / CTA တည်ဆောက်ပုံဖြင့် ထုတ်ပေးသည်။
        </div>
        <div className="studio-feats">
          {SCRIPT_FEATURES.map((x) => <span key={x} className="chip">{x}</span>)}
        </div>
        <div className="ai-form">
          <label>Script Type
            <select value={f.script_type} onChange={(e) => set('script_type', e.target.value)}>
              {SCRIPT_TYPE_OPTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </label>
          <label>ရည်ရွယ်ချက် (Real Estate အတွက်)
            <select value={f.purpose} onChange={(e) => set('purpose', e.target.value)}>
              <option value="">— အထွေထွေ —</option>
              <option value="sale">ရောင်းရန်</option>
              <option value="rent">ငှားရန်</option>
            </select>
          </label>
          <label>Topic *
            <input value={f.topic} onChange={(e) => set('topic', e.target.value)}
              placeholder='ဥပမာ — "အရှေ့ဒဂုံ မြေကွက် ၂၄၆၀ စတုရန်းပေ" · "ကျွန်းတောမြို့နယ် ကွန်ဒို"' />
          </label>
          <label>Duration
            <select value={f.duration} onChange={(e) => set('duration', e.target.value)}>
              {SCRIPT_DUR_OPTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </label>
          <label>Tone
            <select value={f.tone} onChange={(e) => set('tone', e.target.value)}>
              {SCRIPT_TONE_OPTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </label>
          <label>Language
            <select value={f.language} onChange={(e) => set('language', e.target.value)}>
              <option value="my">မြန်မာ (Myanmar)</option>
              <option value="en">English</option>
            </select>
          </label>
          <label>အမှတ်တံဆိပ် / ကုမ္ပဏီ
            <input value={f.brand} onChange={(e) => set('brand', e.target.value)} placeholder="UMTK Real Estate (မထည့်ရင် default)" />
          </label>
          <label>ဆက်သွယ်ရန် ဖုန်း
            <input value={f.phone} onChange={(e) => set('phone', e.target.value)} placeholder="09-…" />
          </label>
          <label style={{ gridColumn: '1 / -1' }}>ထည့်သွင်းလိုသော အသေးစိတ် (ဈေး / နေရာ / ထူးခြားချက်)
            <textarea rows="3" value={f.details} onChange={(e) => set('details', e.target.value)}
              placeholder='ဥပမာ — ဈေး ၇၅၀၀ သိန်း · မျက်နှာမူ အရှေ့ · လမ်းမတန်း · ကျောင်း/ဈေးနှင့် နီး' />
          </label>
        </div>
        <div className="ai-est-act">
          <button className="btn btn-accent" onClick={generate} disabled={busy}>
            {busy ? '⏳ Script ရေးနေသည်…' : '✨ Generate Script'}
          </button>
        </div>
        {err && <div className="ai-err">{err}</div>}
        {out && out.gemini?.note && <div className="ai-hint">🤖 {out.gemini.note}</div>}
        {!out && !busy && (
          <div className="ai-hint" style={{ marginTop: 8 }}>💡 Topic ရိုက်ပြီး Generate နှိပ်ပါ — AI key မပါဘဲလည်း professional template ဖြင့် အလုပ်လုပ်သည်။</div>
        )}
      </div>

      {/* ---- ရလဒ် ---- */}
      {out && (
        <>
          <div className="ai-card ai-card-wide studio-out">
            <div className="row-between" style={{ marginBottom: 8, flexWrap: 'wrap', gap: 8 }}>
              <div className="bold" style={{ fontSize: '1.05em' }}>
                {typeLabel} <span className="text-xs muted">({toneLabel} · {f.duration}s · {f.language === 'en' ? 'English' : 'မြန်မာ'})</span>
              </div>
              <StudioCopyBtn text={mainText} label="Script" />
            </div>
            <div className="studio-article">
              <h4 className="studio-hook">💡 {out.hook}</h4>
              <pre className="social-pre">{out.narration}</pre>
              {out.shots?.length > 0 && (
                <>
                  <h4 className="studio-sec">🎬 Scene-by-Scene Breakdown</h4>
                  <table className="table studio-table">
                    <thead>
                      <tr><th style={{ width: 74 }}>အချိန်</th><th>ရိုက်ကွက် (Visual)</th><th>စကားပြော (Audio)</th></tr>
                    </thead>
                    <tbody>
                      {out.shots.map((s, i) => (
                        <tr key={i}><td className="mono">{s.t}</td><td>{s.visual}</td><td>{s.audio}</td></tr>
                      ))}
                    </tbody>
                  </table>
                </>
              )}
              <div className="studio-cta-row">
                <div className="studio-cta">📣 {out.cta}</div>
                {out.hashtags && <div className="studio-hash">{out.hashtags}</div>}
              </div>
            </div>
          </div>
          {out.shots?.length > 0 && (
            <div className="ai-card ai-card-wide">
              <div className="row-between" style={{ marginBottom: 6 }}>
                <div className="bold">🎙️ Voice-over / ဇာတ်ညွှန်း (စကားပြော သက်သက်)</div>
                <StudioCopyBtn text={scriptText} label="Voice-over Script" />
              </div>
              <pre className="social-pre">{scriptText}</pre>
            </div>
          )}
        </>
      )}
    </div>
  );
}

// ---------- 3) ဈေးကွက် ----------
function MarketTab({ t }) {
  const [region, setRegion] = useState('');
  const [data, setData] = useState(null);
  const [regions, setRegions] = useState([]);

  useEffect(() => {
    api.get('/api/ai/township-stats').then((j) => {
      setRegions([...new Set((j.items || []).map((r) => r.region).filter(Boolean))]);
    }).catch(() => {});
    load('');
  }, []);
  const load = async (rg) => {
    try {
      const j = await api.get(`/api/ai/market${rg ? `?region=${encodeURIComponent(rg)}` : ''}`);
      setData(j.items || []);
    } catch { setData([]); }
  };

  return (
    <div className="ai-grid admin-ai">
      <div className="ai-card ai-card-wide">
        <h3 className="ai-card-title">📊 မြို့နယ်အလိုက် supply / demand</h3>
        <div className="ai-filter">
          <select value={region} onChange={(e) => { setRegion(e.target.value); load(e.target.value); }}>
            <option value="">ဒေသ အားလုံး</option>
            {regions.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
        </div>
        <div className="ai-table-wrap">
        <table className="ai-table">
          <thead><tr><th>မြို့နယ်</th><th>ရနိုင်သော စာရင်း</th><th>90 ရက် ရောင်း/ငှား</th><th>ပျမ်းမျှ ကြည့်မှု</th><th>Demand Score</th><th>အခြေအနေ</th><th>Median ဈေး</th></tr></thead>
          <tbody>
            {(data || []).map((r) => (
              <tr key={r.township}>
                <td>{r.township}</td><td>{r.supply}</td><td>{r.demand_90d}</td><td>{r.avg_views}</td>
                <td>{r.demand_score}</td>
                <td><span className="ai-level" style={{ background: r.color }}>{r.level}</span></td>
                <td>{lakh(r.median_price)}</td>
              </tr>
            ))}
            {!(data || []).length && <tr><td colSpan="7" style={{ textAlign: 'center', opacity: 0.6 }}>ဒေတာ မရှိသေးပါ</td></tr>}
          </tbody>
        </table>
        </div>
        <div className="ai-hint">💡 Demand Score = (90 ရက် ပြီးစီးမှု + ကြည့်ရှုမှု/50) ÷ ရနိုင်သော စာရင်း — မြင့်လေ ဝယ်လိုအား ကောင်းလေ</div>
      </div>
    </div>
  );
}

// ---------- 4) စနစ်ကျန်းမာရေး ----------
function HealthTab({ t }) {
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [intg, setIntg] = useState(null); // 🛡️ ဒေတာ ခိုင်မာမှု (integrity) စစ်ဆေးချက်
  const [intBusy, setIntBusy] = useState(false);
  const [repairBusy, setRepairBusy] = useState(false);
  const { user } = useAuth();
  // 🔐 H-5 — Self-Healing ခလုတ်ကို ဆူပါ အက်ဒမင်သာ မြင်ရ (server က ပိတ်ထားသည့်အတိုင်း
  //    403 ကျမခင် ခလုတ် မပေါ်စေရ) — ခွင့်ပြုချက် မရှိသူ နှိပ်လျှင် error မတက်စေရန်
  const isSuperAdmin = user?.role === 'superadmin';
  const [issueList, setIssueList] = useState(null); // { key, label, count, rows } — item နှိပ်လျှင် ပြရန်
  const [listBusy, setListBusy] = useState(false);
  const confirm = useConfirm();
  const { toast } = useToast();

  useEffect(() => {
    api.get('/api/ai/health').then(setData).catch((e) => setErr(e.message));
  }, []);

  const runAudit = async () => {
    setIntBusy(true);
    try { setIntg(await api.get('/api/ai/integrity')); }
    catch (e) { setErr(e.message); }
    finally { setIntBusy(false); }
  };

  // item တစ်ခုချင်း — ပြဿနာရှိသော စာရင်းအသေးစိတ် ဖွင့်ရန်
  const openIssue = async (issue) => {
    if (!issue.count) return;
    setListBusy(true);
    try { setIssueList(await api.get(`/api/ai/integrity/${issue.key}`)); }
    catch (e) { setErr(e.message); }
    finally { setListBusy(false); }
  };

  const repair = async () => {
    if (!(await confirm({
      title: '🛠 Self-Healing — ပြုပြင်မည်',
      message: 'ဘေးကင်းသော ပြုပြင်ချက်များသာ လုပ်မည် — ① မူလပုံ မရှိသော စာရင်းများအတွက် ပထမဓာတ်ပုံကို မူလပုံ သတ်မှတ် · ② မူလပုံ နှစ်ထပ်ဖြစ်နေသော စာရင်း ရှင်း · ③ ဖိုင်ပျောက်နေသော မီဒီယာ/ပိုင်ရှင်မရှိ မီဒီယာ ဖယ်။ ဒေတာကို ပြန်ဖျက်မှု မလုပ်ပါ။',
      okText: 'ပြုပြင်မည်', danger: false,
    }))) return;
    setRepairBusy(true);
    try {
      const j = await api.post('/api/ai/integrity/repair', {}, { skipGuard: true });
      const parts = Object.entries(j.fixed || {}).filter(([, n]) => n > 0).map(([k, n]) => `${k}: ${n}`);
      toast(`✅ ပြုပြင်ပြီးပါပြီ — ${parts.length ? parts.join(' · ') : 'ပြုပြင်စရာ မရှိပါ'}`);
      await runAudit(); // ပြန်စစ်
    } catch (e) { setErr(e.message); }
    finally { setRepairBusy(false); }
  };

  const score = data?.score ?? 0;
  const color = score >= 80 ? '#16a34a' : score >= 50 ? '#d97706' : '#dc2626';
  const fixable = (intg?.issues || []).filter((i) => i.fixable && i.count > 0);

  return (
    <div>
      <div className="ai-grid admin-ai">
        <div className="ai-card">
          <h3 className="ai-card-title">🩺 စနစ်ကျန်းမာရေး ရမှတ်</h3>
          <div className="ai-score-wrap">
            <div className="ai-score" style={{ borderColor: color, color }}>
              <b>{data ? score : '—'}</b><span>/ 100</span>
            </div>
            <div className="ai-score-label" style={{ color }}>{score >= 80 ? 'ကောင်းမွန်သည်' : score >= 50 ? 'သတိထားရန်' : 'အားနည်းသည်'}</div>
          </div>
          {data && <div className="ai-hint">Server အလုပ်လုပ်ချိန်: {Math.floor(data.uptime_s / 60)} မိနစ်</div>}
          {err && <div className="ai-err">{err}</div>}
        </div>
        <div className="ai-card">
          <h3 className="ai-card-title">စစ်ဆေးချက်များ</h3>
          {(data?.checks || []).map((c) => (
            <div key={c.key} className="ai-check">
              <span className={`ai-check-icon ${c.ok ? 'ok' : 'fail'}`}>{c.ok ? '✓' : '✕'}</span>
              <div>
                <div className="ai-check-label">{c.label}</div>
                <div className="ai-sub">{c.detail}</div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* 🛡️ ဒေတာ ခိုင်မာမှု (Data Integrity) + Self-Healing — Video ထဲက audit ပုံစံ */}
      <div className="ai-card" style={{ marginTop: 14 }}>
        <div className="row-between" style={{ marginBottom: 10, flexWrap: 'wrap', gap: 8 }}>
          <h3 className="ai-card-title" style={{ margin: 0 }}>🛡️ ဒေတာ ခိုင်မာမှု (Data Integrity) + Self-Healing</h3>
          <div className="row" style={{ gap: 8 }}>
            <button type="button" className="btn btn-outline btn-sm" onClick={runAudit} disabled={intBusy}>
              {intBusy ? 'စစ်နေသည်…' : (intg ? '🔁 ပြန်စစ်မည်' : '🔎 စစ်ဆေးမည်')}
            </button>
            {isSuperAdmin && fixable.length > 0 && (
              <button type="button" className="btn btn-accent btn-sm" onClick={repair} disabled={repairBusy}>
                {repairBusy ? 'ပြုပြင်နေသည်…' : `🛠 Self-Healing ပြုပြင်မည် (${fixable.reduce((s, i) => s + Number(i.count || 0), 0)})`}
              </button>
            )}
          </div>
        </div>
        {!intg && !intBusy && <div className="ai-sub">ဒေတာရဲ့ ချွတ်ယွင်းချက်များ (မူလပုံ မရှိ · ဖိုင်ပျောက် · ဈေးမမှန် …) ကို စစ်ဆေးရန် "🔎 စစ်ဆေးမည်" နှိပ်ပါ။</div>}
        {intBusy && <div className="ai-hint">စစ်ဆေးနေသည်…</div>}
        {intg && (
          <>
            <div className="ai-hint" style={{ marginBottom: 8 }}>
              ဒေတာ ခိုင်မာမှု ရမှတ်: <b style={{ color: intg.score >= 80 ? '#16a34a' : intg.score >= 50 ? '#d97706' : '#dc2626' }}>{intg.score}/100</b> · သတိထားရန် ပြဿနာ {intg.total_issues} ခု
            </div>
            {(intg.issues || []).map((i) => (
              <div key={i.key} className="ai-check"
                role={i.count > 0 ? 'button' : undefined}
                tabIndex={i.count > 0 ? 0 : undefined}
                onClick={() => openIssue(i)}
                onKeyDown={(e) => { if (i.count > 0 && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openIssue(i); } }}
                title={i.count > 0 ? 'နှိပ်၍ ပြဿနာရှိသော စာရင်းများ ကြည့်ရန်' : ''}
                style={{ cursor: i.count > 0 ? 'pointer' : 'default', borderRadius: 8, padding: '4px 6px', transition: 'background .12s ease' }}
                onMouseEnter={(e) => { if (i.count > 0) e.currentTarget.style.background = 'color-mix(in srgb, var(--brand) 7%, transparent)'; }}
                onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent'; }}>
                <span className={`ai-check-icon ${i.count === 0 ? 'ok' : i.sev === 'info' ? 'info' : 'fail'}`}>
                  {i.count === 0 ? '✓' : i.sev === 'info' ? 'ℹ' : '✕'}
                </span>
                <div>
                  <div className="ai-check-label">{i.label} <span className="muted">({i.count})</span>
                    {i.count > 0 && <span className="ai-sub" style={{ marginLeft: 6, color: 'var(--brand)' }}>→ {t('စာရင်းကြည့်ရန်')}</span>}
                  </div>
                  {i.fixable && i.count > 0 && <div className="ai-sub" style={{ color: '#16a34a' }}>🛠 ပြုပြင်နိုင်</div>}
                  {i.sev === 'info' && <div className="ai-sub">အချက်အလက်သာ — မဖြစ်မနေ မလို</div>}
                </div>
              </div>
            ))}
          </>
        )}
      </div>

      {/* 🗂️ ပြဿနာရှိသော စာရင်း အသေးစိတ် — item နှိပ်လျှင် ပေါ်လာသည် */}
      {issueList && (
        <div className="modal-backdrop" onClick={() => setIssueList(null)}>
          <div className="modal" style={{ maxWidth: 640 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <h3 style={{ margin: 0, fontSize: '1.05em' }}>{issueList.label} <span className="muted">({issueList.count})</span></h3>
              <button type="button" className="icon-btn" onClick={() => setIssueList(null)} aria-label={t('ပိတ်မည်')}>✕</button>
            </div>
            <div className="modal-body" style={{ maxHeight: '62vh', overflowY: 'auto' }}>
              {listBusy ? (
                <div className="ai-hint">စာရင်း ရှာနေသည်…</div>
              ) : issueList.rows.length === 0 ? (
                <div className="empty">ပြဿနာ မရှိပါ ✅</div>
              ) : (
                <div className="col" style={{ gap: 6 }}>
                  {issueList.rows.map((r, idx) => (
                    <div key={idx} className="row-between" style={{ border: '1px solid var(--border)', borderRadius: 10, padding: '8px 12px', gap: 10 }}>
                      {r.type === 'inquiry' ? (
                        <div className="col" style={{ gap: 2 }}>
                          <span className="text-sm bold">{r.name || '(နာမည် မရှိ)'}{r.phone ? <span className="muted"> · {r.phone}</span> : null}</span>
                          <span className="text-xs muted">{String(r.message || '').slice(0, 90)}</span>
                        </div>
                      ) : r.type === 'media' ? (
                        <div className="col" style={{ gap: 2 }}>
                          <span className="mono text-sm">#{r.id} · {r.kind}/{r.filename}</span>
                          <span className="text-xs muted">property_id = {r.property_id ?? '—'}</span>
                        </div>
                      ) : (
                        <>
                          <div className="col" style={{ gap: 2 }}>
                            <span className="text-sm bold">{r.code ? <span className="mono">{r.code}</span> : null} {r.title || '(ခေါင်းစဉ် မရှိ)'}</span>
                            <span className="text-xs muted">
                              {r.township || '—'}{r.price != null && r.price > 0 ? ` · ${lakh(r.price)}` : ''}{r.rent_price ? ` · ငှား ${lakh(r.rent_price)}` : ''}{r.area_value ? ` · ${areaText(r)}` : ''}
                            </span>
                          </div>
                          <button type="button" className="btn btn-sm btn-outline" onClick={() => navigate(`/app/properties/${r.id}/edit`)}>
                            {t('ပြင်မည်')} →
                          </button>
                        </>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div className="modal-foot row" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="btn btn-ghost" onClick={() => setIssueList(null)}>{t('ပိတ်မည်')}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
