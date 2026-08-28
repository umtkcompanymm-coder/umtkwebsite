import { useMemo, useState } from 'react';
import { useLang } from '../../context/LangContext.jsx';
import { CURRENCIES } from '../../components/Labels.jsx';
import { formatMMKAmount } from '../../api.js';

// 💰 အိမ်ခြံမြေ ချေးငွေ / လစဉ် အရစ်ကျ တွက်စက် (Public website — Home Loan Calculator)
// အသုံးပြုသူက ဈေး + ငွေသွင်း% + သက်တမ်း + အတိုးနှုန်း ထည့် → လစဉ် ဆပ်ရမည့်ငွေ +
// စုစုပေါင်း အတိုး + စုစုပေါင်း ဆပ်ရမည့်ငွေ တွက်ပေးသည် (iMyanmarHouse ၏ Home Loan Calculator နှင့် ယှဉ်ပြိုင်ရန်)
// ငွေကြေးယူနစ် (MMK သိန်း / USD / THB / CNY စသည်) အလိုက် ပြောင်းလဲ ပြနိုင်သည်။
export default function LoanCalculator() {
  const { t } = useLang();
  // Property Detail မှ link (?price=...&currency=...) — စာရင်း၏ ဈေး/ငွေကြေးဖြင့် ကြိုဖြည့်ပေးသည်
  // (မလာလျှင် default MMK 500,000,000 ကို သုံးသည်)
  const qParams = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
  const qPrice = qParams ? Number(qParams.get('price')) : NaN;
  const qCur = qParams ? String(qParams.get('currency') || '').toUpperCase() : '';
  const validCur = CURRENCIES.includes(qCur) ? qCur : '';
  const [currency, setCurrency] = useState(validCur || 'MMK');
  const [price, setPrice] = useState(Number.isFinite(qPrice) && qPrice > 0 ? qPrice : 500000000); // ပမာဏ (ယူနစ်အလိုက်)
  const [downPct, setDownPct] = useState(30);
  const [years, setYears] = useState(10);
  const [rate, setRate] = useState(10);

  // ယူနစ်ပြောင်းလျှင် ဈေးကို ခြုံငုံ အဆင်ပြေအောင် ပြန်ညှိရန် — MMK ဖြစ်လျှင် ကျပ်၊ အခြားဆိုလျှင် ထိုယူနစ်
  // (နှိုင်းယှဉ်ရန် ခန့်မှန်း ပြောင်းချက် — MMK 1 သိန်း ≈ 2900 USD 등 — ဒါက display convenience သာ)
  const setCurrency2 = (c) => {
    setCurrency(c);
    if (c === 'MMK') { setPrice((p) => Math.round((Number(p) || 0) * 100000)); }
    else {
      // အခြား ယူနစ် → MMK မှ ခန့်မှန်း (default: USD2900/THB85/CNY400/SGD2200/EUR3200/JPY20)
      const DIV = { USD: 2900, THB: 85, CNY: 400, SGD: 2200, EUR: 3200, JPY: 20 }[c] || 100;
      setPrice((p) => Math.round((Number(p) || 0) / DIV));
    }
  };

  const r = rate / 100 / 12;
  const n = years * 12;
  const loanAmt = Math.max(0, (Number(price) || 0) * (1 - downPct / 100));
  const monthly = r > 0 && n > 0 && loanAmt > 0 ? Math.round((loanAmt * r) / (1 - Math.pow(1 + r, -n))) : 0;
  const totalPaid = monthly * n;
  const totalInterest = totalPaid - loanAmt;
  const downAmt = Math.max(0, (Number(price) || 0) - loanAmt);

  // ပြသရန် — MMK → formatMMKAmount (သိန်း/သန်း/ကုဋေ) · အခြား → သင်္ကေတ + အရေအတွက်
  const showAmt = useMemo(() => {
    if (currency === 'MMK') return (v) => formatMMKAmount(v);
    const sym = { USD: '$', THB: '฿', CNY: 'CN¥', SGD: 'S$', EUR: '€', JPY: '¥' }[currency] || '';
    return (v) => `${sym}${Math.round(Number(v) || 0).toLocaleString()}`;
  }, [currency]);

  const fmt = (v) => showAmt(Number(v) || 0).replace(/^0$/, '0');

  return (
    <section className="site-section" style={{ maxWidth: 860 }}>
      <h1>💰 {t('အိမ်ခြံမြေ ချေးငွေ တွက်စက်')}</h1>
      <div className="sec-sub">{t('သင့်ရဲ့ အိမ်ခြံမြေ အကြွေးအတွက် လစဉ် ဆပ်ရမည့်ငွေကို ခန့်မှန်း တွက်ချက်ပါ')}</div>

      {/* ရင်းနှီးလွယ်ရန် — ဘယ်လိုသုံးလဲ ပြချက် */}
      <div className="foot-trust" style={{ marginBottom: 20 }}>
        <span className="ft-item"><span className="ft-ico">🏠</span>{t('ဈေး ထည့်ပါ')}</span>
        <span className="ft-item"><span className="ft-ico">💵</span>{t('ငွေသွင်းနှုန်း ရွေးပါ')}</span>
        <span className="ft-item"><span className="ft-ico">📅</span>{t('သက်တမ်း ထည့်ပါ')}</span>
        <span className="ft-item"><span className="ft-ico">📈</span>{t('ခန့်မှန်း လစဉ်ငွေ ကြည့်ပါ')}</span>
      </div>

      <div className="card card-pad" style={{ marginBottom: 18 }}>
        <div className="grid grid-2">
          <div className="field" style={{ gridColumn: '1 / -1' }}>
            <label>{t('ငွေကြေးယူနစ်')}</label>
            <select className="input" value={currency} onChange={(e) => setCurrency2(e.target.value)}>
              {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          <div className="field" style={{ gridColumn: '1 / -1' }}>
            <label>{t('အိမ်ခြံမြေဈေး')} <span className="muted text-xs">({currency === 'MMK' ? t('ကျပ်') : currency})</span></label>
            <input className="input" type="number" min="0" value={price || ''} onChange={(e) => setPrice(Number(e.target.value) || 0)} aria-label={t('အိမ်ခြံမြေဈေး')} />
          </div>
          <div className="field">
            <label>{t('ငွေသွင်း (%)')}</label>
            <input className="input" type="number" min="0" max="100" value={downPct} onChange={(e) => setDownPct(Math.min(100, Math.max(0, Number(e.target.value) || 0)))} />
            <input type="range" min="0" max="100" step="1" value={downPct} onChange={(e) => setDownPct(Number(e.target.value))} style={{ width: '100%', accentColor: 'var(--brand)' }} aria-label={t('ငွေသွင်း (%)')} />
          </div>
          <div className="field">
            <label>{t('သက်တမ်း (နှစ်)')}</label>
            <input className="input" type="number" min="1" max="40" value={years} onChange={(e) => setYears(Math.min(40, Math.max(1, Number(e.target.value) || 1)))} />
          </div>
          <div className="field">
            <label>{t('အတိုးနှုန်း (%/နှစ်)')}</label>
            <input className="input" type="number" min="0" max="40" step="0.5" value={rate} onChange={(e) => setRate(Math.min(40, Math.max(0, Number(e.target.value) || 0)))} />
          </div>
        </div>
      </div>

      {/* ရလဒ် */}
      <div className="card card-pad" style={{ background: 'color-mix(in srgb, var(--brand) 6%, transparent)', border: '1px solid color-mix(in srgb, var(--brand) 25%, transparent)' }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 14 }}>
          <div>
            <div className="text-sm text-3">{t('ခန့်မှန်း လစဉ် ဆပ်ရမည့်ငွေ')}</div>
            <div style={{ fontSize: 26, fontWeight: 800, color: 'var(--brand-600)' }}>
              {currency === 'MMK' ? fmt(monthly) + ' ' + t('ကျပ်') : fmt(monthly)}
            </div>
            <div className="text-xs muted">{t('ခန့်မှန်းချက်သာ')}</div>
          </div>
          <Result label={t('ငွေသွင်း (down payment)')} value={fmt(downAmt)} />
          <Result label={t('ချေးငွေ ပမာဏ')} value={fmt(loanAmt)} />
          <Result label={t('စုစုပေါင်း အတိုး')} value={fmt(totalInterest)} />
          <Result label={t('စုစုပေါင်း ပြန်ဆပ်ရမည့်ငွေ')} value={fmt(totalPaid)} />
        </div>
      </div>

      <div className="muted text-sm" style={{ marginTop: 14 }}>
        ⚠️ {t('ဤသည် ရိုးရှင်းသော ခန့်မှန်းချက်သာ — အတိအကျ အားဖြင့် ဘဏ်/အတိုးနှုန်း၊ ကြား-ကြားငွေ (fees)၊ အာမခံ စသည်တို့ ပါနိုင်ပါသည်။ လက်တွေ့ ချေးယူရန် သင့်ဘဏ်ကို ဆက်သွယ်ပါ။')}
      </div>
    </section>
  );
}

function Result({ label, value }) {
  return (
    <div>
      <div className="text-sm text-3">{label}</div>
      <div style={{ fontSize: 18, fontWeight: 700 }}>{value}</div>
    </div>
  );
}