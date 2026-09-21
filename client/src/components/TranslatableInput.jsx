import { useState } from 'react';
import { useLang } from '../context/LangContext.jsx';

// ============================================================
//  🌐 ဘာသာပြန် အကွက် — မြန်မာ (မူရင်း) / English / 中文
// ------------------------------------------------------------
//  မူ (အရေးကြီး):
//   · "မြန်မာ" tab က ဇယား၏ **မူရင်း ကော်လံ** ကို ရေးသည် — ဤဟာ base data ဖြစ်သည်။
//   · "English" / "中文" tab များက `i18n` JSONB ထဲသာ ရေးသည် — **မြန်မာ မူရင်း ကို လုံးဝ မထိ**။
//   · ဘာသာပြန် မဖြည့်ထားသော အကွက်ကို website တွင် မြန်မာမူရင်း (သို့) English ဖြင့် ပြသည်
//     (မြန်မာလို ရောနှောမှု မဖြစ်စေရန် server fallback: zh → en → မြန်မာမူရင်း)။
//  props:
//   · value / onChange      — မြန်မာ (base) တန်ဖိုး
//   · i18n / onI18nChange   — { en: { field: '…' }, zh: { … } } (မူတည်းရှိသော တစ်ခုလုံး object)
//   · field                 — ဇယား ကော်လံ အမည် (title/description/address …)
// ============================================================
export default function TranslatableInput({
  field, label, required, value, onChange, i18n, onI18nChange,
  multiline, rows = 4, placeholder, hint, inputProps = {},
}) {
  const { t } = useLang();
  const [tab, setTab] = useState('my');
  const bundle = i18n && typeof i18n === 'object' ? i18n : {};
  const has = (lang) => Boolean(bundle[lang] && String(bundle[lang][field] || '').trim());

  const setTranslation = (lang, v) => {
    const next = { ...bundle };
    const block = { ...(next[lang] || {}) };
    if (String(v).trim()) block[field] = v; else delete block[field];
    if (Object.keys(block).length) next[lang] = block; else delete next[lang];
    onI18nChange(next);
  };

  return (
    <div className="field">
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <label style={{ margin: 0 }}>{label}{required ? ' *' : ''}</label>
        {/* ဘာသာစကား tab — ● = ဘာသာပြန် ရှိပြီး · ○ = မရှိသေး */}
        <div role="group" aria-label={t('ဘာသာစကား')} style={{ display: 'inline-flex', gap: 4, marginLeft: 'auto' }}>
          {[['my', 'မြန်မာ'], ['en', 'English'], ['zh', '中文']].map(([code, text]) => (
            <button
              key={code}
              type="button"
              className={`btn btn-sm ${tab === code ? '' : 'btn-outline'}`}
              aria-pressed={tab === code}
              style={{ fontSize: 11.5, padding: '2px 9px' }}
              title={code === 'my'
                ? t('မြန်မာ မူရင်း — ဤအကွက်ကို ပြောင်းလျှင် မူရင်း ဒေတာ ပြောင်းသည်')
                : (has(code) ? t('ဘာသာပြန် ရှိပြီး') : t('ဘာသာပြန် မရှိသေး — မြန်မာ/English မူရင်း ပြမည်'))}
              onClick={() => setTab(code)}
            >
              {code === 'my' ? '🇲🇲' : code === 'en' ? '🇬🇧' : '🇨🇳'} {text}{code === 'my' ? '' : has(code) ? ' ●' : ' ○'}
            </button>
          ))}
        </div>
      </div>

      {tab === 'my' ? (
        <>
          {multiline
            ? <textarea className="textarea" rows={rows} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} {...inputProps} />
            : <input className="input" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} {...inputProps} />}
          {hint ? <div className="muted text-xs" style={{ marginTop: 4 }}>{hint}</div> : null}
        </>
      ) : (
        <>
          {/* ဘာသာပြန် ဖြည့်ခြင်း — server က ဒီတန်ဖိုးကို i18n JSONB ထဲသာ သိမ်းသည် (မြန်မာ မထိ) */}
          {multiline
            ? <textarea className="textarea" rows={rows} value={bundle[tab]?.[field] || ''}
                onChange={(e) => setTranslation(tab, e.target.value)}
                placeholder={tab === 'en' ? 'English translation…' : '中文翻译…'} {...inputProps} />
            : <input className="input" value={bundle[tab]?.[field] || ''}
                onChange={(e) => setTranslation(tab, e.target.value)}
                placeholder={tab === 'en' ? 'English translation…' : '中文翻译…'} {...inputProps} />}
          <div className="muted text-xs" style={{ marginTop: 4, display: 'flex', gap: 8, alignItems: 'flex-start', flexWrap: 'wrap' }}>
            <span style={{ flex: '1 1 220px' }}>
              {tab === 'en' ? '🇬🇧' : '🇨🇳'} {t('မြန်မာ မူရင်း')}: <span className="bold">{String(value || '').trim() || '—'}</span>
            </span>
            {has(tab) && (
              <button type="button" className="btn btn-sm btn-outline" style={{ fontSize: 11, padding: '1px 8px' }}
                onClick={() => setTranslation(tab, '')}>
                ✕ {t('ဘာသာပြန် ဖျက်မည်')}
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
