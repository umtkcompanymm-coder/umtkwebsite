import { useState } from 'react';
import { useLang } from '../context/LangContext.jsx';

// ============================================================
// 📄 PDF စာမျက်နှာ ဆက်တင် — အရွယ်အစား (A4 · Legal · …) + အပြင်အဆင် (Portrait · Landscape)
// ------------------------------------------------------------
// PDF ထုတ်သည့် နေရာ တိုင်း (Properties · Reports · ကြော်ငြာမှတ်တမ်း · လက်စွဲ) က
// ဤ component ကို သုံးသည် — ရွေးချယ်မှု တစ်ခုတည်းသော နေရာမှ ထိန်းရန်။
// ရွေးထားသည့် တန်ဖိုးကို localStorage တွင် မှတ်ထားသဖြင့် နောက်တစ်ခါ ထပ်ရွေးစရာ မလို။
// Server က `pdfPageOptions()` (server/src/lib/pdf.js) ဖြင့် တူညီသော တန်ဖိုးများကို လက်ခံသည်။
// ============================================================
export const PDF_SIZES = ['A4', 'A5', 'A3', 'Letter', 'Legal', 'Tabloid'];
const STORAGE_KEY = 'pdf_page_prefs';
const DEFAULT_PREFS = { format: 'A4', landscape: false };

/** သိမ်းထားသော ရွေးချယ်မှု (မမှန်ကန်လျှင် မူလ A4 · Portrait) */
export function readPdfPrefs() {
  try {
    const o = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    if (o && PDF_SIZES.includes(o.format)) return { format: o.format, landscape: !!o.landscape };
  } catch { /* localStorage မရ / JSON မမှန် — မူလအတိုင်း */ }
  return { ...DEFAULT_PREFS };
}

/** ရွေးချယ်မှု → query string (`format=Legal&landscape=1`) — `?` မပါ */
export function pdfPrefsQuery(prefs) {
  const p = prefs || DEFAULT_PREFS;
  const q = new URLSearchParams({ format: p.format || 'A4' });
  if (p.landscape) q.set('landscape', '1');
  return q.toString();
}

/** ရွေးချယ်မှုကို state + localStorage တွင် ထိန်းသည် */
export function usePdfPrefs() {
  const [prefs, setPrefsState] = useState(readPdfPrefs);
  const setPrefs = (next) => {
    setPrefsState(next);
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); } catch { /* quota/private mode */ }
  };
  return [prefs, setPrefs];
}

/**
 * အရွယ်အစား + အပြင်အဆင် ရွေးသည့် အကွက် ၂ ခု (form တစ်ခုအတွင်း ထည့်ရန် ရိုးရှင်း)
 * @param {{value: {format: string, landscape: boolean}, onChange: (v: object) => void, hint?: boolean}} props
 */
export default function PdfPageOptions({ value, onChange, hint = true }) {
  const { t } = useLang();
  const v = value || DEFAULT_PREFS;
  return (
    <div style={{ marginBottom: 12 }}>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <label className="row" style={{ gap: 6, alignItems: 'center' }}>
          <span className="text-sm muted">{t('စာမျက်နှာ အရွယ်အစား')}</span>
          <select
            className="select"
            style={{ minWidth: 110 }}
            value={v.format}
            onChange={(e) => onChange({ ...v, format: e.target.value })}
          >
            {PDF_SIZES.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </label>
        <label className="row" style={{ gap: 6, alignItems: 'center' }}>
          <span className="text-sm muted">{t('အပြင်အဆင်')}</span>
          <select
            className="select"
            style={{ minWidth: 150 }}
            value={v.landscape ? 'landscape' : 'portrait'}
            onChange={(e) => onChange({ ...v, landscape: e.target.value === 'landscape' })}
          >
            <option value="portrait">{t('ဒေါင်လိုက် (Portrait)')}</option>
            <option value="landscape">{t('အလျားလိုက် (Landscape)')}</option>
          </select>
        </label>
      </div>
      {hint && (
        <div className="hint" style={{ marginTop: 6 }}>
          {t('ရွေးထားသည့် စာမျက်နှာ အရွယ်အစားနှင့် အပြင်အဆင်အတိုင်း PDF ထွက်ပါမည် — ရွေးချယ်မှုကို မှတ်ထားမည်')}
        </div>
      )}
    </div>
  );
}
