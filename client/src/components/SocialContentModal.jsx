import { useState } from 'react';
import Modal from './Modal.jsx';
import { useToast } from './Toast.jsx';
import { api } from '../api.js';
import { labelMap } from './Labels.jsx';

// Script Studio နှင့် တူညီသော type set — တူညီသော engine (/api/ai/script-studio) ကို သုံးသည်
export const SCRIPT_TYPE_OPTS = [
  ['facebook', '📘 Facebook Advertisement'],
  ['tiktok', '🎵 TikTok / Reels'],
  ['youtube', '▶️ YouTube Video'],
  ['radio', '📻 Radio / Voice-over'],
  ['company', '🏢 Company Promotion'],
  ['realestate', '🏠 Real Estate Advertisement'],
];
const TONES = [
  ['professional', '👔 Professional'],
  ['friendly', '😊 Friendly'],
  ['urgent', '🔥 Urgent'],
  ['luxury', '👑 Luxury'],
  ['casual', '🎉 Casual'],
];
const DURATIONS = [
  ['15', '15 စက္ကန့်'],
  ['30', '30 စက္ကန့်'],
  ['45', '45 စက္ကန့်'],
  ['60', '60 စက္ကန့်'],
  ['90', '90 စက္ကန့်'],
  ['120', '120 စက္ကန့်'],
];

// ဖတ်ချိန်တွင် T() ဖြင့် ဘာသာပြန်မည် (Labels.jsx ထဲက Proxy နည်းတူ)
const TYPE_LABELS = labelMap({
  house: 'အိမ်', condo: 'တိုက်ခန်း/ကွန်ဒို', land: 'မြေကွက်', farm: 'ခြံ/လယ်မြေ',
  shop: 'ဆိုင်', office: 'ရုံး', other: 'အိမ်ခြံမြေ',
});

function CopyBtn({ text, label }) {
  const { toast } = useToast();
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text || '');
      toast(label ? `${label} — ကော်ပီပြီးပါပြီ` : 'ကော်ပီပြီးပါပြီ');
    } catch {
      toast('ကော်ပီ မရပါ — ကိုယ်တိုင် ရွေးကူးပါ', 'warning');
    }
  };
  return (
    <button type="button" className="btn btn-outline btn-sm" onClick={copy} title="ကော်ပီကူးရန်">
      📋 ကူးယူ
    </button>
  );
}

// property/ဖောင်ဒေတာ → Script Studio input (topic + details ကို အလိုအလျောက် စီစဉ်သည်)
function propertyTopic(form) {
  const typeL = TYPE_LABELS[form.type] || 'အိမ်ခြံမြေ';
  const purposeL = form.purpose === 'rent' ? 'ငှားရန်' : form.purpose === 'sale' ? 'ရောင်းရန်' : 'ရောင်း/ငှား';
  const loc = [form.region, form.township, form.ward_village].filter(Boolean).join(' ');
  return [typeL, purposeL, loc ? '— ' + loc : ''].filter(Boolean).join(' ');
}

function propertyDetails(form) {
  const lakh = (v) => (v == null || !Number.isFinite(Number(v)) || Number(v) <= 0) ? '' : `${Math.round(Number(v) / 100000).toLocaleString('en-US')} သိန်း`;
  const area = () => {
    const v = parseFloat(form.area_value);
    if (!v || v <= 0) return '';
    const u = form.area_unit === 'sqft' ? 'စတုရန်းပေ' : form.area_unit === 'sqm' ? 'စတုရန်းမီတာ' : 'ဧက';
    return `${v} ${u}`;
  };
  const price = form.purpose === 'rent' ? lakh(form.rent_price) + (form.rent_price ? '/လ' : '') : lakh(form.price);
  const bits = [
    area() && `အကျယ် ${area()}`,
    form.dim_length && form.dim_width ? `အလျား ${form.dim_length}ပေ × အနံ ${form.dim_width}ပေ` : '',
    form.bedrooms ? `အိပ်ခန်း ${form.bedrooms} ခန်း` : '',
    form.bathrooms ? `ရေချိုးခန်း ${form.bathrooms} ခန်း` : '',
    form.facing ? `မျက်နှာမူ ${form.facing}` : '',
    price && `ဈေး ${price}`,
    form.street ? `လမ်း: ${form.street}` : '',
  ].filter(Boolean);
  const desc = typeof form.description === 'string' && form.description.trim()
    ? form.description.replace(/\s+/g, ' ').slice(0, 200) : '';
  return [...bits, desc].filter(Boolean).join(' · ');
}

export default function SocialContentModal({ open, onClose, form }) {
  const { toast } = useToast();
  const [scriptType, setScriptType] = useState('facebook');
  const [tone, setTone] = useState('professional');
  const [duration, setDuration] = useState('30');
  const [busy, setBusy] = useState(false);
  const [out, setOut] = useState(null);

  const generate = async () => {
    setBusy(true);
    try {
      const payload = {
        script_type: scriptType,
        purpose: form.purpose === 'rent' ? 'rent' : form.purpose === 'sale' ? 'sale' : '',
        topic: propertyTopic(form),
        details: propertyDetails(form),
        duration: Number(duration),
        tone,
        language: 'my',
        brand: '',
        // ဖုန်း ၂ ခုရှိလျှင် နှစ်ခုလုံး ထည့်သည် — AI script ထဲ ဒုတိယနံပါတ်ပါ ပါစေရန်
        // (Social Post Import မှ form.agent_phone2 ကို ဖြည့်ပေးသည်)
        phone: [form.agent_phone, form.agent_phone2].filter(Boolean).join(' / ') || form.owner_phone || '',
      };
      const j = await api.post('/api/ai/script-studio', payload, { skipGuard: true });
      setOut(j);
    } catch (e) {
      toast(e.message || 'ထုတ်ယူ၍ မရပါ', 'error');
    } finally {
      setBusy(false);
    }
  };

  // option ထဲ emoji ပါပြီးသား (📘 Facebook …) — panel ခေါင်းစီးတွင် အပြည့်အစုံ သုံးသည်
  const typeLabel = SCRIPT_TYPE_OPTS.find(([k]) => k === scriptType)?.[1] || '';
  const toneLabel = TONES.find(([k]) => k === tone)?.[1] || '';
  const title = out?.title || '';
  const hook = out?.hook || '';
  const hashtags = out?.hashtags || '';
  const cta = out?.cta || '';
  // Script Studio တစ်ခုတည်းမှ ထွက်သော စာသားများ — အမျိုးအစားအလိုက် ပေါင်းစပ်ပြသည်
  const mainText = out
    ? [title, hook, out.narration, hashtags].filter(Boolean).join('\n\n')
    : '';
  const scriptText = out && out.shots?.length
    ? out.shots.map((s) => `[${s.t}] ${s.visual}\n${s.audio}`).join('\n\n')
    : (out?.narration || '');

  return (
    <Modal open={open} onClose={onClose} title="📱 Social Media Content — FB / TikTok / Video Script" size="lg">
      <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
        <div className="field" style={{ margin: 0 }}>
          <label className="text-sm" style={{ marginBottom: 2 }}>Script Type</label>
          <select className="input" value={scriptType} onChange={(e) => { setScriptType(e.target.value); setOut(null); }} style={{ width: 210 }}>
            {SCRIPT_TYPE_OPTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </div>
        <div className="field" style={{ margin: 0 }}>
          <label className="text-sm" style={{ marginBottom: 2 }}>ပုံစံ (Tone)</label>
          <select className="input" value={tone} onChange={(e) => { setTone(e.target.value); setOut(null); }} style={{ width: 150 }}>
            {TONES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </div>
        <div className="field" style={{ margin: 0 }}>
          <label className="text-sm" style={{ marginBottom: 2 }}>Video ကြာချိန်</label>
          <select className="input" value={duration} onChange={(e) => { setDuration(e.target.value); setOut(null); }} style={{ width: 140 }}>
            {DURATIONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </div>
        <button type="button" className="btn btn-accent" onClick={generate} disabled={busy} style={{ marginTop: 18 }}>
          {busy ? 'Script ရေးနေသည်…' : '✨ FB/TikTok Script ထုတ်ပေးမည်'}
        </button>
      </div>

      {out && out.gemini && out.gemini.note && (
        <div className="text-xs muted" style={{ marginBottom: 10 }}>🤖 {out.gemini.note}</div>
      )}

      {out && (
        <div className="social-content-grid">
          {out.shots?.length > 0 ? (
            // Storyboard type (YouTube/Radio/Company/Real Estate) — narration + scene-by-scene
            <div className="card" style={{ gridColumn: '1 / -1' }}>
              <div className="row-between" style={{ marginBottom: 8 }}>
                <div className="bold">{typeLabel} <span className="text-xs muted">({toneLabel} · {duration}s)</span></div>
                <CopyBtn text={mainText} label="Script" />
              </div>
              {title && <div className="text-sm bold" style={{ marginBottom: 6 }}>{title}</div>}
              {hook && <div className="text-sm" style={{ marginBottom: 6, color: 'var(--brand-600, #059669)' }}>💡 {hook}</div>}
              <pre className="social-pre">{out.narration}</pre>
              <table className="table" style={{ marginTop: 10 }}>
                <thead>
                  <tr><th style={{ width: 70 }}>အချိန်</th><th>ရိုက်ကွက် (Visual)</th><th>စကားပြော (Audio)</th></tr>
                </thead>
                <tbody>
                  {out.shots.map((s, i) => (
                    <tr key={i}><td className="mono">{s.t}</td><td>{s.visual}</td><td>{s.audio}</td></tr>
                  ))}
                </tbody>
              </table>
              {cta && <div className="text-sm" style={{ marginTop: 10, fontWeight: 700, color: 'var(--brand-600, #059669)' }}>📣 {cta}</div>}
              {hashtags && <div className="text-xs muted" style={{ marginTop: 6 }}>{hashtags}</div>}
            </div>
          ) : (
            // Social type (Facebook/TikTok) — script စာသားတစ်ခုတည်း
            <div className="card" style={{ gridColumn: '1 / -1' }}>
              <div className="row-between" style={{ marginBottom: 8 }}>
                <div className="bold">{typeLabel} <span className="text-xs muted">({toneLabel} · {duration}s)</span></div>
                <CopyBtn text={mainText} label={typeLabel} />
              </div>
              <pre className="social-pre">{mainText}</pre>
            </div>
          )}

          {out.shots?.length > 0 && (
            <div className="card" style={{ gridColumn: '1 / -1' }}>
              <div className="row-between" style={{ marginBottom: 8 }}>
                <div className="bold">🎙️ Voice-over / ဇာတ်ညွှန်း (စကားပြော သက်သက်)</div>
                <CopyBtn text={scriptText} label="Voice-over Script" />
              </div>
              <pre className="social-pre">{scriptText}</pre>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
