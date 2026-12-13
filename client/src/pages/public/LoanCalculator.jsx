import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useLang } from '../../context/LangContext.jsx';
import { useToast } from '../../components/Toast.jsx';
import { api } from '../../api.js';
import { CURRENCIES, KYAT_UNITS, kyatToUnit, unitToKyat } from '../../components/Labels.jsx';
import MoneyInput from '../../components/MoneyInput.jsx';
import { formatMMKAmount } from '../../api.js';

// 💰 အိမ်ခြံမြေ ချေးငွေ / လစဉ် အရစ်ကျ တွက်စက် (Public website — Home Loan Calculator)
// အသုံးပြုသူက ဈေး + ငွေသွင်း% + သက်တမ်း + အတိုးနှုန်း ထည့် → လစဉ် ဆပ်ရမည့်ငွေ +
// စုစုပေါင်း အတိုး + စုစုပေါင်း ဆပ်ရမည့်ငွေ တွက်ပေးသည် (iMyanmarHouse ၏ Home Loan Calculator နှင့် ယှဉ်ပြိုင်ရန်)
// ငွေကြေးယူနစ် (MMK သိန်း / USD / THB / CNY စသည်) အလိုက် ပြောင်းလဲ ပြနိုင်သည်။
// Tabs — 💰 Loan · 🧾 Tax (stamp duty 4% · CGT 10%) · 📐 Unit converter (sqft↔sqm↔acre)
export default function LoanCalculator() {
  const { t } = useLang();
  const { toast } = useToast();
  // Property Detail မှ link (?price=...&currency=...&tab=...) — စာရင်း၏ ဈေး/ငွေကြေးဖြင့် ကြိုဖြည့်ပေးသည်
  // (မလာလျှင် default MMK 500,000,000 ကို သုံးသည်)
  // ⚠️ `window.location.search` ကို တိုက်ရိုက်ဖတ်လျှင် mount အချိန်မှာသာ ရသည် — SPA navigation
  // (အခြား စာရင်း တစ်ခု၏ “တွက်စက်” လင့် → /loan-calculator?price=…) ဖြင့် ရောက်လာချိန်
  // component ပြန် render မဖြစ်လို့ ဈေးဟောင်း ကျန်နေတတ်သည်။ useLocation ဖြင့် subscribe လုပ်သည်။
  const { search } = useLocation();
  const qParams = useMemo(() => new URLSearchParams(search), [search]);
  const qPrice = Number(qParams.get('price'));
  const qCur = String(qParams.get('currency') || '').toUpperCase();
  const qTab = String(qParams.get('tab') || 'loan');
  const validCur = CURRENCIES.includes(qCur) ? qCur : '';
  const [tab, setTab] = useState(['loan', 'tax', 'unit'].includes(qTab) ? qTab : 'loan');
  const TAB_KEYS = ['loan', 'tax', 'unit'];
  const tabRefs = useRef({});
  // ♿ Tab keyboard — ←/→ (wrap) · Home · End — ရွေး + focus ပါ ရွှေ့ (APG roving tabindex)
  const onTabKey = (e) => {
    const cur = TAB_KEYS.indexOf(tab);
    let next = null;
    if (e.key === 'ArrowRight') next = TAB_KEYS[(cur + 1) % TAB_KEYS.length];
    else if (e.key === 'ArrowLeft') next = TAB_KEYS[(cur - 1 + TAB_KEYS.length) % TAB_KEYS.length];
    else if (e.key === 'Home') next = TAB_KEYS[0];
    else if (e.key === 'End') next = TAB_KEYS[TAB_KEYS.length - 1];
    if (next) { e.preventDefault(); setTab(next); tabRefs.current[next]?.focus(); }
  };
  const [currency, setCurrency] = useState(validCur || 'MMK');
  const [price, setPrice] = useState(Number.isFinite(qPrice) && qPrice > 0 ? qPrice : 500000000); // ပမာဏ (ကျပ် base)
  // ဈေး ရိုက်သည့် ယူနစ် — သုည များစွာ ရိုက်ရခြင်း မှားတတ်သဖြင့် default "သိန်း" (100 = ကျပ် 10,000,000)
  const [priceUnit, setPriceUnit] = useState('lakh');
  const [downPct, setDownPct] = useState(30);
  const [years, setYears] = useState(10);
  const [rate, setRate] = useState(10);

  // URL query ပြောင်းတိုင်း (စာရင်း အသစ်မှ လင့်လာချိန်) — ပါလာသည့် တန်ဖိုးများကို ဖြည့်ပေးသည်။
  // (သုံးစွဲသူ ကိုယ်တိုင် field ပြင်နေချိန် query မပြောင်းသဖြင့် မထိပါ)
  useEffect(() => {
    const nextTab = ['loan', 'tax', 'unit'].includes(qTab) ? qTab : 'loan';
    setTab(nextTab);
    if (validCur) setCurrency(validCur);
    if (Number.isFinite(qPrice) && qPrice > 0) setPrice(qPrice);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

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

  // ပြသရန် — MMK → formatMMKAmount (ကျပ်/သိန်း) · အခြား → သင်္ကေတ + အရေအတွက်
  const showAmt = useMemo(() => {
    if (currency === 'MMK') return (v) => formatMMKAmount(v);
    const sym = { USD: '$', THB: '฿', CNY: 'CN¥', SGD: 'S$', EUR: '€', JPY: '¥' }[currency] || '';
    return (v) => `${sym}${Math.round(Number(v) || 0).toLocaleString()}`;
  }, [currency]);

  const fmt = (v) => showAmt(Number(v) || 0).replace(/^0$/, '0');

  return (
    <section className="site-section" style={{ maxWidth: 860 }}>
      <h1>💰 {t('အိမ်ခြံမြေ တွက်စက်များ')}</h1>
      <div className="sec-sub">{t('ချေးငွေ · အခွန် · ယူနစ်ပြောင်း — အိမ်ခြံမြေ ဆုံးဖြတ်ချက်ချရန် ကိရိယာများ')}</div>

      {/* ♿ Tabs (APG pattern) — role=tab + aria-selected/aria-controls/tabIndex + panel role=tabpanel/aria-labelledby
          · Arrow/Home/End ဖြင့် ရွေ့ရန် · automatic activation (focus = ရွေး) */}
      <div className="row" style={{ gap: 8, marginBottom: 18, flexWrap: 'wrap' }} role="tablist" aria-label={t('တွက်စက် အမျိုးအစား')}>
        {[
          ['loan', '💰 ' + t('ချေးငွေ တွက်စက်')],
          ['tax', '🧾 ' + t('အခွန် တွက်စက်')],
          ['unit', '📐 ' + t('ယူနစ် ပြောင်းစက်')],
        ].map(([k, label]) => (
          <button key={k} type="button" role="tab" id={`loan-tab-${k}`} aria-selected={tab === k}
            aria-controls={`loan-panel-${k}`} tabIndex={tab === k ? 0 : -1} ref={(el) => { tabRefs.current[k] = el; }}
            className={`btn ${tab === k ? 'btn-primary' : 'btn-ghost'}`}
            style={{ borderRadius: 999, padding: '7px 16px' }}
            onClick={() => setTab(k)} onKeyDown={onTabKey}>
            {label}
          </button>
        ))}
      </div>

      {tab === 'loan' && (
        <div role="tabpanel" id="loan-panel-loan" aria-labelledby="loan-tab-loan" tabIndex={0}>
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
                <label htmlFor="loan-currency">{t('ငွေကြေးယူနစ်')}</label>
                <select id="loan-currency" className="input" value={currency} onChange={(e) => setCurrency2(e.target.value)}>
                  {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
              <div className="field" style={{ gridColumn: '1 / -1' }}>
                <label htmlFor="loan-price">
                  {t('အိမ်ခြံမြေဈေး')}{' '}
                  <span className="muted text-xs">
                    ({currency === 'MMK' ? t(priceUnit === 'lakh' ? 'သိန်း' : 'ကျပ်') : currency})
                  </span>
                </label>
                <div className="row" style={{ gap: 8, flexWrap: 'nowrap' }}>
                  {currency === 'MMK' ? (
                    <>
                      {/* သိန်း ဖြင့် ရိုက်နိုင် — 100 ရိုက်လျှင် ကျပ် 10,000,000 အဖြစ် တွက် */}
                      <MoneyInput id="loan-price" aria-label={t('အိမ်ခြံမြေဈေး')}
                        value={kyatToUnit(price, priceUnit)} decimals={priceUnit === 'lakh' ? 2 : 0}
                        onChange={(v) => setPrice(Number(unitToKyat(v, priceUnit)) || 0)} />
                      <select className="input" style={{ width: 112, flex: '0 0 auto' }}
                        aria-label={t('ဈေးနှုန်း ယူနစ်')} value={priceUnit}
                        onChange={(e) => setPriceUnit(e.target.value)}>
                        {KYAT_UNITS.map((u) => <option key={u.value} value={u.value}>{t(u.label)}</option>)}
                      </select>
                    </>
                  ) : (
                    <input id="loan-price" className="input" type="number" min="0" value={price || ''}
                      onChange={(e) => setPrice(Number(e.target.value) || 0)} aria-label={t('အိမ်ခြံမြေဈေး')} />
                  )}
                </div>
                {currency === 'MMK' && (
                  <div className="hint">
                    {t('သိန်းဖြင့် ရိုက်ပါ (1 သိန်း = 100,000 ကျပ်)')}
                    {' · '}= {Number(price || 0).toLocaleString()} {t('ကျပ်')}
                  </div>
                )}
              </div>
              <div className="field">
                <label htmlFor="loan-down">{t('ငွေသွင်း (%)')}</label>
                <input id="loan-down" className="input" type="number" min="0" max="100" value={downPct} onChange={(e) => setDownPct(Math.min(100, Math.max(0, Number(e.target.value) || 0)))} />
                <input id="loan-down-range" type="range" min="0" max="100" step="1" value={downPct} onChange={(e) => setDownPct(Number(e.target.value))} style={{ width: '100%', minHeight: 24, accentColor: 'var(--brand)' }} aria-label={t('ငွေသွင်း (%)')} />
              </div>
              <div className="field">
                <label htmlFor="loan-years">{t('သက်တမ်း (နှစ်)')}</label>
                <input id="loan-years" className="input" type="number" min="1" max="40" value={years} onChange={(e) => setYears(Math.min(40, Math.max(1, Number(e.target.value) || 1)))} />
              </div>
              <div className="field">
                <label htmlFor="loan-rate">{t('အတိုးနှုန်း (%/နှစ်)')}</label>
                <input id="loan-rate" className="input" type="number" min="0" max="40" step="0.5" value={rate} onChange={(e) => setRate(Math.min(40, Math.max(0, Number(e.target.value) || 0)))} />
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

          {/* 🆕 CTA — ဤအိမ်ခြံမြေကို မေးမြန်းရန် (inquiry → admin inbox) */}
          <LoanInquiryCta currency={currency} price={price} monthly={monthly} years={years} rate={rate} downPct={downPct} />
        </div>
      )}

      {tab === 'tax' && (
        <div role="tabpanel" id="loan-panel-tax" aria-labelledby="loan-tab-tax" tabIndex={0}>
          <TaxCalculator t={t} fmt={fmt} />
        </div>
      )}

      {tab === 'unit' && (
        <div role="tabpanel" id="loan-panel-unit" aria-labelledby="loan-tab-unit" tabIndex={0}>
          <UnitConverter t={t} />
        </div>
      )}

      {tab === 'loan' && (
        <div className="muted text-sm" style={{ marginTop: 14 }}>
          ⚠️ {t('ဤသည် ရိုးရှင်းသော ခန့်မှန်းချက်သာ — အတိအကျ အားဖြင့် ဘဏ်/အတိုးနှုန်း၊ ကြား-ကြားငွေ (fees)၊ အာမခံ စသည်တို့ ပါနိုင်ပါသည်။ လက်တွေ့ ချေးယူရန် သင့်ဘဏ်ကို ဆက်သွယ်ပါ။')}
        </div>
      )}
    </section>
  );

  // ---- 💬 Loan CTA — ရလဒ်အောက် မေးမြန်းချက် form (public inquiries ထဲ ရောက်သည်) ----
  function LoanInquiryCta({ currency, price, monthly, years, rate, downPct }) {
    const [open, setOpen] = useState(false);
    const [name, setName] = useState('');
    const [phone, setPhone] = useState('');
    const [email, setEmail] = useState('');   // 📧 မဖြစ်မနေ — စာ ပြန်ရန်
    const [msg, setMsg] = useState('');
    const [busy, setBusy] = useState(false);

    const submit = async (e) => {
      e.preventDefault();
      if (!name.trim() || !phone.trim() || !email.trim()) { toast(t('အမည်၊ ဖုန်းနံပါတ် နှင့် အီးမေးလ် ထည့်ရပါမည်'), 'warning'); return; }
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) { toast(t('အီးမေးလ် ပုံစံ မမှန်ပါ'), 'warning'); return; }
      setBusy(true);
      try {
        const summary = `💰 ${t('ချေးငွေ တွက်ချက်မှုမှ')}: ${t('ဈေး')} ${fmt(price)} ${currency === 'MMK' ? t('ကျပ်') : currency} · ${t('ငွေသွင်း')} ${downPct}% · ${years}${t('နှစ်')} @ ${rate}% → ${t('လစဉ်')} ${fmt(monthly)}`;
        await api.post('/api/public/inquiries', {
          property_id: null,
          name: name.trim(),
          phone: phone.trim(),
          email: email.trim(),
          message: msg.trim() ? `${summary}\n${msg.trim()}` : summary,
        });
        toast(t('ပေးပို့ပြီးပါပြီ — မကြာမီ ပြန်လည် ဆက်သွယ်ပါမည်'), 'success');
        setName(''); setPhone(''); setEmail(''); setMsg(''); setOpen(false);
      } catch (err) { toast(err.message, 'error'); } finally { setBusy(false); }
    };

    return (
      <div className="card card-pad" style={{ marginTop: 16, textAlign: 'center' }}>
        {!open ? (
          <>
            <div className="bold" style={{ marginBottom: 8 }}>💬 {t('ဤ ခန့်မှန်းချက်အတွက် အကြံဉာဏ် လိုအပ်ပါသလား?')}</div>
            <button type="button" className="btn btn-primary" onClick={() => setOpen(true)}>
              📞 {t('ကျွန်ုပ်တို့ အကျိုးဆောင်နှင့် ဆက်သွယ်ရန်')}
            </button>
          </>
        ) : (
          <form onSubmit={submit} style={{ textAlign: 'left', maxWidth: 480, margin: '0 auto' }}>
            <div className="bold" style={{ marginBottom: 12 }}>📞 {t('ကျွန်ုပ်တို့ အကျိုးဆောင်နှင့် ဆက်သွယ်ရန်')}</div>
            <div className="field">
              <label>{t('အမည်')} *</label>
              <input className="input" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
            </div>
            <div className="field">
              <label>{t('ဖုန်းနံပါတ်')} *</label>
              <input className="input" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} autoComplete="tel" />
            </div>
            <div className="field">
              <label>{t('အီးမေးလ်')} *</label>
              <input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
            </div>
            <div className="field">
              <label>{t('မေးခွန်း (ရွေးချယ်)')}</label>
              <textarea className="input" rows={2} value={msg} onChange={(e) => setMsg(e.target.value)} placeholder={t('ဘယ်အိမ်ခြံမြေအတွက် စုံစမ်းခြင်းလဲ…')} />
            </div>
            <button className="btn btn-primary" disabled={busy}>{busy ? t('ပေးပို့နေသည်…') : t('ပေးပို့မည်')}</button>
          </form>
        )}
      </div>
    );
  }
}

// ---- 🧾 Tax calculator — မြန်မာ အိမ်ခြံမြေ အရောင်းအဝယ် အခွန်များ ----
// Stamp duty — transfer 2% + additional 2% = 4% (ဝယ်သူ ပေးရသည် — IRD/DFDL 2024-25)
// Capital gains tax — 10% (နေထိုင်သူ · ရောင်းသူ ပေးရသည် — actual gain 20% နည်းလမ်း အစား flat 10% estimate)
function TaxCalculator({ t, fmt }) {
  const [price, setPrice] = useState(500000000);
  const [bought, setBought] = useState(300000000);
  // ဈေး ရိုက်သည့် ယူနစ် — သိန်း (default) / ကျပ်
  const [unit, setUnit] = useState('lakh');
  const [who, setWho] = useState('both'); // buyer | seller | both

  const stampDuty = Math.round((Number(price) || 0) * 0.04);
  const cgt = Math.max(0, Math.round(((Number(price) || 0) - (Number(bought) || 0)) * 0.10));
  const buyerTotal = stampDuty;
  const sellerTotal = cgt;

  return (
    <>
      <div className="card card-pad" style={{ marginBottom: 18 }}>
        <p className="text-sm muted" style={{ marginTop: 0 }}>
          {t('မြန်မာ အိမ်ခြံမြေ လွှဲပြောင်းမှု အခွန် ခန့်မှန်းချက် — ဝယ်သူ ပေးရမည့် အရေးမှတ်စာ အခွန် (stamp duty) 4% · ရောင်းသူ ပေးရမည့် အမြတ်ငွေ အခွန် (capital gains) 10%')}
        </p>
        <div className="grid grid-2">
          <div className="field" style={{ gridColumn: '1 / -1' }}>
            <label>{t('ဈေးနှုန်း ယူနစ်')}</label>
            <select className="input" value={unit} onChange={(e) => setUnit(e.target.value)}>
              {KYAT_UNITS.map((u) => <option key={u.value} value={u.value}>{t(u.label)}</option>)}
            </select>
          </div>
          <div className="field">
            <label>{t('အရောင်း ဈေးနှုန်း')} <span className="muted text-xs">({t(unit === 'lakh' ? 'သိန်း' : 'ကျပ်')})</span></label>
            <MoneyInput aria-label={t('အရောင်း ဈေးနှုန်း')} value={kyatToUnit(price, unit)}
              decimals={unit === 'lakh' ? 2 : 0}
              onChange={(v) => setPrice(Number(unitToKyat(v, unit)) || 0)} />
          </div>
          <div className="field">
            <label>{t('မူလ ဝယ်ခဲ့သော ဈေး')} <span className="muted text-xs">({t('ရောင်းသူ အတွက်')})</span></label>
            <MoneyInput aria-label={t('မူလ ဝယ်ခဲ့သော ဈေး')} value={kyatToUnit(bought, unit)}
              decimals={unit === 'lakh' ? 2 : 0}
              onChange={(v) => setBought(Number(unitToKyat(v, unit)) || 0)} />
          </div>
          <div className="hint" style={{ gridColumn: '1 / -1' }}>
            = {Number(price || 0).toLocaleString()} {t('ကျပ်')} · {Number(bought || 0).toLocaleString()} {t('ကျပ်')}
          </div>
          <div className="field" style={{ gridColumn: '1 / -1' }}>
            <label>{t('ဘယ်သူ့ ဘက်ကိုက်စားချင်လဲ')}</label>
            <select className="input" value={who} onChange={(e) => setWho(e.target.value)}>
              <option value="buyer">{t('ဝယ်သူ (stamp duty 4%)')}</option>
              <option value="seller">{t('ရောင်းသူ (capital gains 10%)')}</option>
              <option value="both">{t('နှစ်ဦးစလုံး')}</option>
            </select>
          </div>
        </div>
      </div>
      <div className="card card-pad" style={{ background: 'color-mix(in srgb, var(--brand) 6%, transparent)', border: '1px solid color-mix(in srgb, var(--brand) 25%, transparent)' }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 14 }}>
          {(who === 'buyer' || who === 'both') && (
            <>
              <Result label={t('အရေးမှတ်စာ အခွန် (4%)')} value={fmt(stampDuty)} />
              <Result label={t('ဝယ်သူ ပေးရမည့် စုစုပေါင်း')} value={fmt(buyerTotal)} />
            </>
          )}
          {(who === 'seller' || who === 'both') && (
            <>
              <Result label={t('အမြတ်ငွေ')} value={fmt(Math.max(0, (Number(price) || 0) - (Number(bought) || 0)))} />
              <Result label={t('အမြတ်ငွေ အခွန် (10%)')} value={fmt(cgt)} />
              <Result label={t('ရောင်းသူ ရရှိမည့် စုစုပေါင်း')} value={fmt((Number(price) || 0) - sellerTotal)} />
            </>
          )}
        </div>
        <div className="text-xs muted" style={{ marginTop: 12 }}>
          ⚠️ {t('ခန့်မှန်းချက်သာ — တရားဝင် အခွန် အက်အတ်အလိုက် ကွာခြားနိုင်ပါသည်။ အတိအကျအတွက် ကျွန်ုပ်တို့ အကျိုးဆောင်ကို ဆက်သွယ်ပါ။')}
        </div>
      </div>
    </>
  );
}

// ---- 📐 Unit converter — sqft ↔ sqm ↔ acre ↔ ပေ×ပေ (မြေ အတိုင်းအတာ ပြောင်းလဲမှု) ----
function UnitConverter({ t }) {
  const SQFT = { sqft: 1, sqm: 10.7639, acre: 43560 }; // 1 sqft = ... (multiply factor)
  const [val, setVal] = useState(1200);
  const [from, setFrom] = useState('sqft');

  const sqftTotal = (Number(val) || 0) * SQFT[from];
  const sqmTotal = sqftTotal * 0.092903;
  const acreTotal = sqftTotal / 43560;
  const ft = Math.sqrt(sqftTotal);

  return (
    <>
      <div className="card card-pad" style={{ marginBottom: 18 }}>
        <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
          <div className="field" style={{ flex: '1 1 160px' }}>
            <label>{t('တန်ဖိုး')}</label>
            <input className="input" type="number" min="0" step="any" value={val || ''} onChange={(e) => setVal(Number(e.target.value) || 0)} />
          </div>
          <div className="field" style={{ flex: '1 1 160px' }}>
            <label>{t('ယူနစ်')}</label>
            <select className="input" value={from} onChange={(e) => setFrom(e.target.value)}>
              <option value="sqft">{t('စတုရန်းပေ (sqft)')}</option>
              <option value="sqm">{t('စတုရန်းမီတာ (sqm)')}</option>
              <option value="acre">{t('ဧက (acre)')}</option>
            </select>
          </div>
        </div>
      </div>
      <div className="card card-pad" style={{ background: 'color-mix(in srgb, var(--brand) 6%, transparent)', border: '1px solid color-mix(in srgb, var(--brand) 25%, transparent)' }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 14 }}>
          <Result label={t('စတုရန်းပေ (sqft)')} value={Math.round(sqftTotal).toLocaleString()} />
          <Result label={t('စတုရန်းမီတာ (sqm)')} value={sqmTotal.toFixed(1)} />
          <Result label={t('ဧက (acre)')} value={acreTotal.toFixed(4)} />
          <Result label={t('အနည်းဆုံး အလျား/အနံ (ပေ)')} value={ft > 0 ? `${ft.toFixed(1)} × ${ft.toFixed(1)}` : '—'} />
        </div>
        <div className="text-xs muted" style={{ marginTop: 12 }}>
          💡 {t('1 ဧက = 43,560 စတုရန်းပေ = 4,047 စတုရန်းမီတာ')}
        </div>
      </div>
    </>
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
