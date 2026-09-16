import { useLang } from '../context/LangContext.jsx';

// ============================================================
//  🤖 Parser သေချာမှု (confidence) banner — Social Post Import
//  parser ဖမ်းမိသော field တစ်ခုချင်းစီ၏ သေချာမှုကို chip ဖြင့်ပြသည်:
//    🟢 high  = စာသားမှ တိုက်ရိုက်/တိကျစွာ ဖမ်းမိ
//    🔵 med   = ခန့်မှန်း/auto-generate (title စသည်)
//    🟡 low   = မသေချာ — အဝါရောင် ⚠️ ဖြင့် မှတ် → သိမ်းမီ ကိုယ်တိုင် ပြန်စစ်ရန်
// စာရင်း — [{ label, level }] (level: 'high' | 'med' | 'low')
// ============================================================
export default function ImportConfidence({ items = [], hasValue = (i) => !!i.value }) {
  const { t } = useLang();
  const shown = items.filter((i) => hasValue(i));
  if (!shown.length) return null;
  const LEVEL_META = {
    high: { color: '#16a34a', bg: 'rgba(22,163,74,.12)', icon: '✓', label: t('သေချာ') },
    med: { color: '#2563eb', bg: 'rgba(37,99,235,.12)', icon: '◐', label: t('ခန့်မှန်း') },
    low: { color: '#b45309', bg: 'rgba(217,119,6,.15)', icon: '⚠️', label: t('မသေချာ — ပြန်စစ်ပါ') },
  };
  return (
    <div className="card card-pad" style={{ borderColor: 'rgba(217,119,6,.35)', marginBottom: 14 }}>
      <div className="card-title" style={{ marginBottom: 6 }}>🤖 {t('Parser သေချာမှု')}
        <span className="text-xs muted" style={{ fontWeight: 400 }}>
          {' '}— {t('အဝါရောင် ⚠️ ပါသော field များကို သိမ်းမီ ကိုယ်တိုင် ပြန်စစ်ပါ')}
        </span>
      </div>
      <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
        {shown.map((i, idx) => {
          const m = LEVEL_META[i.level] || LEVEL_META.med;
          return (
            <span key={idx}
              title={i.label}
              style={{
                display: 'inline-flex', alignItems: 'center', gap: 5,
                padding: '3px 9px', borderRadius: 999, fontSize: 12,
                background: m.bg, color: m.color,
                border: i.level === 'low' ? '1.5px dashed rgba(217,119,6,.6)' : `1px solid ${m.color}44`,
              }}>
              <b>{m.icon}</b> {i.label}
              {i.level === 'low' && <em style={{ fontStyle: 'normal', opacity: .85 }}>({m.label})</em>}
            </span>
          );
        })}
      </div>
      <div className="text-xs muted" style={{ marginTop: 6 }}>
        {t('အစိမ်း = တိကျ · အပြာ = ခန့်မှန်း ·')} <b style={{ color: '#b45309' }}>အဝါ = မသေချာ — ချိန်ညှိရန်</b>
      </div>
    </div>
  );
}
