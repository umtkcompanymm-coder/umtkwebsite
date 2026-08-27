import { useState } from 'react';
import Modal from './Modal.jsx';
import { useToast } from './Toast.jsx';
import { api } from '../api.js';

const TONES = [
  ['normal', 'သာမန်'],
  ['friendly', 'ဖော်ရွေ'],
  ['urgent', 'အလျင်လို'],
];
const TONE_ICON = { normal: '🏡', friendly: '😊', urgent: '🔥' };
const DURATIONS = [
  ['15', '15 စက္ကန့်'],
  ['30', '30 စက္ကန့်'],
  ['60', '60 စက္ကန့်'],
];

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
      📋 ကော်ပီ
    </button>
  );
}

export default function SocialContentModal({ open, onClose, form }) {
  const { toast } = useToast();
  const [tone, setTone] = useState('normal');
  const [duration, setDuration] = useState('30');
  const [busy, setBusy] = useState(false);
  const [out, setOut] = useState(null);

  const generate = async () => {
    setBusy(true);
    try {
      const j = await api.post('/api/ai/social', {
        type: form.type, purpose: form.purpose,
        region: form.region, township: form.township, ward_village: form.ward_village,
        price: form.price, rent_price: form.rent_price,
        area_value: form.area_value, area_unit: form.area_unit,
        bedrooms: form.bedrooms, bathrooms: form.bathrooms, facing: form.facing,
        description: form.description, phone: form.agent_phone || form.owner_phone,
        tone, script_duration: Number(duration),
      }, { skipGuard: true });
      setOut(j);
    } catch (e) {
      toast(e.message || 'ထုတ်ယူ၍ မရပါ', 'error');
    } finally {
      setBusy(false);
    }
  };

  const fbText = out ? [out.facebook.title, out.facebook.body, out.facebook.hashtags].filter(Boolean).join('\n\n') : '';
  const ttText = out ? out.tiktok.caption : '';
  const scriptText = out ? out.script.shots.map((s) => `[${s.t}] ${s.visual}\n${s.audio}`).join('\n\n') : '';

  return (
    <Modal open={open} onClose={onClose} title="📱 Social Media Content — FB / TikTok / Video Script" size="lg">
      <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
        <div className="field" style={{ margin: 0 }}>
          <label className="text-sm" style={{ marginBottom: 2 }}>ပုံစံ (Tone)</label>
          <select className="input" value={tone} onChange={(e) => setTone(e.target.value)} style={{ width: 150 }}>
            {TONES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </div>
        <div className="field" style={{ margin: 0 }}>
          <label className="text-sm" style={{ marginBottom: 2 }}>Video ကြာချိန်</label>
          <select className="input" value={duration} onChange={(e) => setDuration(e.target.value)} style={{ width: 150 }}>
            {DURATIONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </div>
        <button type="button" className="btn btn-accent" onClick={generate} disabled={busy} style={{ marginTop: 18 }}>
          {busy ? 'ထုတ်နေသည်…' : '✨ FB/TikTok ပစ္စည်း ထုတ်ပေးမည်'}
        </button>
      </div>

      {out && out.gemini && out.gemini.note && (
        <div className="text-xs muted" style={{ marginBottom: 10 }}>🤖 {out.gemini.note}</div>
      )}

      {out && (
        <div className="social-content-grid">
          <div className="card">
            <div className="row-between" style={{ marginBottom: 8 }}>
              <div className="bold">📘 Facebook Post <span className="text-xs muted">({TONE_ICON[tone]} {TONES.find(([k]) => k === tone)?.[1]} · {duration}s)</span></div>
              <CopyBtn text={fbText} label="Facebook Post" />
            </div>
            <pre className="social-pre">{fbText}</pre>
          </div>

          <div className="card">
            <div className="row-between" style={{ marginBottom: 8 }}>
              <div className="bold">🎵 TikTok Caption <span className="text-xs muted">({TONE_ICON[tone]} {TONES.find(([k]) => k === tone)?.[1]} · {duration}s)</span></div>
              <CopyBtn text={ttText} label="TikTok Caption" />
            </div>
            <pre className="social-pre">{ttText}</pre>
          </div>

          <div className="card" style={{ gridColumn: '1 / -1' }}>
            <div className="row-between" style={{ marginBottom: 8 }}>
              <div className="bold">🎬 Video Script ({out.script.duration}s · {TONE_ICON[tone]} {TONES.find(([k]) => k === tone)?.[1]})</div>
              <CopyBtn text={scriptText} label="Video Script" />
            </div>
            <table className="table">
              <thead>
                <tr><th style={{ width: 70 }}>အချိန်</th><th>ရိုက်ကွက် (Visual)</th><th>စကားပြော (Audio)</th></tr>
              </thead>
              <tbody>
                {out.script.shots.map((s, i) => (
                  <tr key={i}><td className="mono">{s.t}</td><td>{s.visual}</td><td>{s.audio}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </Modal>
  );
}
