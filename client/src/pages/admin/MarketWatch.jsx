import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, fmtDate, toYmd, downloadWithAuth } from '../../api.js';
import { useToast } from '../../components/Toast.jsx';
import { useConfirm } from '../../components/ConfirmDialog.jsx';
import { fmtNum, locLine, areaText, KYAT_UNITS, kyatToUnit, unitToKyat } from '../../components/Labels.jsx';
import MoneyInput from '../../components/MoneyInput.jsx';
import Modal from '../../components/Modal.jsx';
import useDraftCommit from '../../lib/useDraftCommit.js';
import { PageSkeleton } from '../../components/Skeleton.jsx';
import SearchableSelect from '../../components/SearchableSelect.jsx';
import { useLang } from '../../context/LangContext.jsx';
import { useSettings } from '../../context/SettingsContext.jsx';
import { useColumnResize, ResizeHandle, ResizeCols } from '../../components/TableResize.jsx';
import { IconPlus, IconTrash, IconSearch, IconDownload, IconDoc, IconAlert, IconMail, IconEdit } from '../../components/Icons.jsx';
import { ResponsiveContainer, LineChart, Line, XAxis, YAxis, Tooltip, CartesianGrid, ReferenceLine } from 'recharts';
import TableMoreHint from '../../components/TableMoreHint.jsx';
import PdfPageOptions, { usePdfPrefs, pdfPrefsQuery } from '../../components/PdfPageOptions.jsx';

// ဈေးလမ်းကြောင်း အရောင် — badge (▲=ဈေးတက် / ▼=ဈေးကျ) နှင့် ညီညွတ်ရန်
// light: ▲=အနီ · ▼=အစိမ်း — dark: ▲=rose · ▼=cyan (dark mode တွင် အစိမ်းစာသား ရှောင် · modern)
const trendColor = (up, dark) => (up ? (dark ? '#fb7185' : '#dc2626') : (dark ? '#22d3ee' : '#16a34a'));

// Mini ဈေးလိုင်း (sparkline) — တစ်ချက်ကြည့်ရင်း ဈေးအတက်အကျ မြင်ရရန် (SVG inline — library မလို)
function Sparkline({ prices, width = 132, height = 34, dark = false }) {
  if (!prices || prices.length < 2) {
    // တစ်ခုတည်းဆို — အစက် ပြသည်
    return <svg width={width} height={height}><circle cx={width / 2} cy={height / 2} r={3.5} fill="var(--text-2)" /></svg>;
  }
  const min = Math.min(...prices);
  const max = Math.max(...prices);
  const range = max - min || 1;
  const pad = 3;
  const pts = prices.map((p, i) => {
    const x = pad + (i / (prices.length - 1)) * (width - pad * 2);
    const y = pad + (1 - (p - min) / range) * (height - pad * 2);
    return [x, y];
  });
  const up = prices[prices.length - 1] >= prices[0];
  const color = trendColor(up, dark);
  const line = pts.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const last = pts[pts.length - 1];
  const area = `${line} L${last[0].toFixed(1)},${height} L${pts[0][0].toFixed(1)},${height} Z`;
  return (
    <svg width={width} height={height} role="img" aria-label="price trend">
      <path d={area} fill={color} opacity="0.12" />
      <path d={line} fill="none" stroke={color} strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={last[0]} cy={last[1]} r="2.6" fill={color} />
    </svg>
  );
}

const EMPTY_AD = { ad_id: '', ad_website: '', agent_name: '', agent_phone: '', price: '', currency: 'MMK', ad_date: toYmd(new Date()), note: '', status: 'active' };

// ကြော်ငြာမှတ်တမ်း (အသစ်/ပြင်ဆင်) — မြေကွက်ရှာ → ရွေး → ad အချက်အလက် ထည့်မည်
// editing ပါလာလျှင် ရှိပြီးသား ကြော်ငြာကို ပြင်ဆင်သည် (PUT)
function AddAdModal({ open, onClose, onSaved, editing, preSelect }) {
  const { t } = useLang();
  const { toast } = useToast();
  const [loc, setLoc] = useState({ township: '', ward_village: '', street: '', lot_no: '' });
  const [matches, setMatches] = useState([]);
  const [checked, setChecked] = useState(false);
  const [searching, setSearching] = useState(false);
  const [selected, setSelected] = useState(null);      // { id, code, title }
  const [form, setForm] = useState(EMPTY_AD);
  const [busy, setBusy] = useState(false);
  const [qRes, setQRes] = useState([]);

  // ကြော်ငြာဈေး — ယူနစ် (ကျပ်/သိန်း) ရွေးပြီး ဂဏန်းသာ ရိုက်ရန် (1 သိန်း = 100,000 ကျပ်)
  // ⚠️ DB/API သို့ ကျပ် (base) အဖြစ်သာ ပို့သည် — ဈေးနှိုင်းယှဉ်မှု (trend/price-alert) မပျက်စေရန်
  const { settings } = useSettings();
  // ရွေးနိုင်သည့် ယူနစ်များ — ကျပ် / သိန်း သာ (သန်း/ကုဋေ ဖြုတ်ပြီး) · ဆက်တင်ဟောင်း ဆိုလျှင်ပါ သိန်းသို့ ချိန်
  const defUnit = settings?.money_unit === 'kyat' ? 'kyat' : 'lakh';
  const [priceUnit, setPriceUnit] = useState('lakh');
  const [priceInput, setPriceInput] = useState('');        // ရွေးထားသော ယူနစ်အလိုက် ဂဏန်း (string)
  const [priceTouched, setPriceTouched] = useState(false); // ကိုယ်တိုင် ရိုက်/ပြင်ထားလျှင် submit တွင် ပြောင်းလဲသည်
  const isMmk = (form.currency || 'MMK') === 'MMK';

  // ပွင့်တိုင်း — edit ဆိုလျှင် ရှိပြီးသား တန်ဖိုးများ ဖြည့်ပေး · အသစ်ဆိုလျှင် ဗလာ
  const [q, setQ] = useDraftCommit('', async (v) => {
    if (!v.trim()) { setQRes([]); return; }
    try {
      const res = await api.get(`/api/properties?q=${encodeURIComponent(v)}&per_page=8`);
      setQRes(res.items || []);
    } catch { setQRes([]); }
  });
  useEffect(() => {
    if (!open) return;
    setLoc({ township: '', ward_village: '', street: '', lot_no: '' });
    setMatches([]);
    setChecked(false);
    setQRes([]);
    setQ('');
    // ကြော်ငြာဈေး — ယူနစ်ကို ဆက်တင် money_unit (မူလ) သို့ ပြန်ချိန်၊ ဂဏန်းကို ထိုယူနစ်ဖြင့် ပြသည် (ကျပ် မဟုတ်သော ငွေကြေးဆိုလျှင် မူရင်းအတိုင်း)
    setPriceUnit(defUnit);
    setPriceTouched(false);
    setPriceInput(editing && editing.price != null && editing.price !== ''
      ? ((editing.currency || 'MMK') === 'MMK' ? kyatToUnit(editing.price, defUnit) : String(editing.price))
      : '');
    if (editing) {
      setForm({
        ad_id: editing.ad_id || '',
        ad_website: editing.ad_website || '',
        agent_name: editing.agent_name || '',
        agent_phone: editing.agent_phone || '',
        price: editing.price ?? '',
        currency: editing.currency || 'MMK',
        ad_date: editing.ad_date ? toYmd(editing.ad_date) : toYmd(new Date()),
        note: editing.note || '',
        status: editing.status || 'active',
      });
      setSelected(editing.property_id ? { id: editing.property_id, code: editing.property_code || '', title: editing.property_title || '' } : null);
    } else if (preSelect) {
      setForm(EMPTY_AD);
      setSelected({ id: preSelect.id, code: preSelect.code || preSelect.property_code || '', title: preSelect.title || preSelect.property_title || '' });
    } else {
      setForm(EMPTY_AD);
      setSelected(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, editing, preSelect]);

  const setLocF = (k, v) => setLoc((f) => ({ ...f, [k]: v }));

  // ယူနစ် ပြောင်းလျှင် တန်ဖိုးအမှန် (ကျပ်) ကို မပြောင်းဘဲ ဂဏန်းကို အသစ်ယူနစ်ဖြင့် ပြသည်
  // (15000 သိန်း ↔ 1,500,000,000 ကျပ် — တူညီသော တန်ဖိုး · priceTouched ကို မထိ)
  const changePriceUnit = (next) => {
    if (next === priceUnit) return;
    if (priceInput !== '') setPriceInput(kyatToUnit(unitToKyat(priceInput, priceUnit), next));
    setPriceUnit(next);
  };

  // ငွေကြေး ပြောင်းလျှင် ယူနစ်၏ အဓိပ္ပာယ်ပါ ပြောင်းသဖြင့် ဂဏန်းကို base သို့ ပြန်ပြီး အသစ်ပြသည်
  // (MMK ⇄ အခြားငွေကြေး — ကျပ် မဟုတ်သော ငွေကြေးတွင် ယူနစ် selector မရှိ)
  const changeCurrency = (cur) => {
    const next = cur || 'MMK';
    const toMmk = next === 'MMK';
    if (toMmk !== isMmk && priceInput !== '') {
      const base = isMmk ? unitToKyat(priceInput, priceUnit) : String(priceInput).replace(/[^0-9.]/g, '');
      setPriceInput(toMmk ? kyatToUnit(base, defUnit) : base);
      setPriceTouched(true);
    }
    if (toMmk) setPriceUnit(defUnit);
    setForm({ ...form, currency: next });
  };

  // မြေကွက်တူရှာရန် — မြို့နယ်/ရပ်ကွက်/လမ်း/အိမ်အမှတ် ဖြင့်
  const findSimilar = async () => {
    setSearching(true);
    setChecked(true);
    try {
      const res = await api.post('/api/properties/similar', loc, { skipGuard: true });
      setMatches(res.items || []);
    } catch (e) { toast(e.message, 'error'); }
    finally { setSearching(false); }
  };


  // stayOpen=true — "သိမ်းပြီး နောက်တစ်ခု ထပ်ထည့်မည်" — modal မပိတ်ဘဲ အိမ်ခြံမြေ ရွေးထားတာ ထားပြီး
  // ad အချက်အလက်တွေ ဗလာပြန်လုပ်ကာ နောက်တစ်ကြော်ငြာ ဆက်ထည့်နိုင်သည် (တစ်ခါထဲ များများ ထည့်ရန်)
  const submit = async (e, stayOpen = false) => {
    e.preventDefault();
    if (!selected) { toast(t('အိမ်ခြံမြေ ရွေးပါ — မြေကွက်တူရှာ သို့မဟုတ် ရှာဖွေ၍ ရွေးပါ'), 'warning'); return; }
    setBusy(true);
    try {
      // ကြော်ငြာဈေး — ရွေးထားသော ယူနစ် + ဂဏန်း → ကျပ် (MMK) / အခြားငွေကြေးဆိုလျှင် ဂဏန်းအတိုင်း
      // မထိထားလျှင် (priceTouched=false) မူလတန်ဖိုးအတိုင်း — ဒဿမ အကြွင်းအကျန် မဆုံးရှုံးရ
      const unitPrice = priceInput === ''
        ? null
        : (isMmk ? unitToKyat(priceInput, priceUnit) : String(priceInput).replace(/[^0-9.]/g, ''));
      const price = priceTouched ? unitPrice : (form.price === '' || form.price == null ? null : form.price);
      const payload = { property_id: selected.id, ...form, price };
      if (editing) {
        await api.put(`/api/ads/${editing.id}`, payload);
        toast(t('ကြော်ငြာမှတ်တမ်း ပြင်ဆင်ပြီးပါပြီ'));
      } else {
        await api.post('/api/ads', payload);
        toast(t('ကြော်ငြာမှတ်တမ်း ထည့်ပြီးပါပြီ'));
      }
      if (stayOpen && !editing) {
        // နောက်တစ်ခု ဆက်ထည့်ရန် — ရွေးထားသော အိမ်ခြံမြေ ထား၊ ad ဖောင်သာ ဗလာပြန်
        setForm({ ...EMPTY_AD, ad_date: toYmd(new Date()) });
        setLoc({ township: '', ward_village: '', street: '', lot_no: '' });
        setMatches([]);
        setChecked(false);
        setQ('');
        setQRes([]);
        setPriceInput('');
        setPriceTouched(false);
        setPriceUnit(defUnit);
        toast(t('ထည့်ပြီးပါပြီ — နောက်တစ်ခု ဆက်ထည့်နိုင်ပါသည်'));
        onSaved(true); // စာရင်း refresh သာ — modal မပိတ်
      } else {
        onSaved(); // ပိတ် + refresh
      }
    } catch (err) { toast(err.message, 'error'); }
    finally { setBusy(false); }
  };

  return (
    <Modal open={open} onClose={onClose} title={editing ? `✏️ ${t('ကြော်ငြာမှတ်တမ်း ပြင်ဆင်ရန်')} ${editing.property_code ? `— ${editing.property_code}` : ''}` : t('➕ ကြော်ငြာမှတ်တမ်း အသစ် (အခြားအကျိုးဆောင်၏ ကြော်ငြာကို မှတ်တမ်းသွင်းရန်)')} size="lg">
      <form onSubmit={submit}>
        <div className="grid grid-stack" style={{ gridTemplateColumns: '1.1fr 1fr', gap: 18 }}>
          {/* ဘယ် — အိမ်ခြံမြေ ရွေးချယ်ခြင်း */}
          <div>
            {editing ? (
              <>
            <div className="card-title" style={{ fontSize: 13 }}>① {t('အိမ်ခြံမြေ')}</div>
              <div className="hint" style={{ marginTop: 4 }}>✅ {t('ဤကြော်ငြာက ချိတ်ထားသော အိမ်ခြံမြေ')} — <b>{selected?.code}</b> — {selected?.title}</div>
              </>
            ) : (
              <>
            <div className="card-title" style={{ fontSize: 13 }}>① {t('အိမ်ခြံမြေ ရွေးရန် (မြေကွက်တူ ရှာပြီး)')}</div>
            <div className="grid grid-2">
              <div className="field" style={{ margin: 0 }}><label>{t('မြို့နယ်')}</label><input className="input" value={loc.township} onChange={(e) => setLocF('township', e.target.value)} placeholder={t('အရှေ့ဒဂုံ')} /></div>
              <div className="field" style={{ margin: 0 }}><label>{t('ရပ်ကွက်/ကျေးရွာ')}</label><input className="input" value={loc.ward_village} onChange={(e) => setLocF('ward_village', e.target.value)} placeholder={t('(၂)ရပ်ကွက်')} /></div>
              <div className="field" style={{ margin: 0 }}><label>{t('လမ်း')}</label><input className="input" value={loc.street} onChange={(e) => setLocF('street', e.target.value)} placeholder={t('ကျန်စစ်သားလမ်း')} /></div>
              <div className="field" style={{ margin: 0 }}><label>{t('အိမ်/အကွက်အမှတ်')}</label><input className="input mono" value={loc.lot_no} onChange={(e) => setLocF('lot_no', e.target.value)} placeholder={t('ကွင်း(၅)')} /></div>
            </div>
            <button type="button" className="btn btn-outline btn-sm" style={{ marginTop: 10 }} onClick={findSimilar} disabled={searching}>
              <IconSearch /> {searching ? t('ရှာနေသည်…') : t('မြေကွက်တူ ရှာရန်')}
            </button>
            {checked && (
              <div style={{ marginTop: 8 }}>
                {!searching && matches.length === 0 && <div className="hint">{t('ဆင်တူမြေကွက် မတွေ့ပါ — အောက်မှ ရှာဖွေပြီး ရွေးပါ')}</div>}
                {matches.map((m) => (
                  <label key={m.id} className="row-between" style={{ padding: '7px 10px', border: selected && selected.id === m.id ? '1px solid var(--brand, #059669)' : '1px solid var(--border)', borderRadius: 8, marginBottom: 6, cursor: 'pointer', background: selected && selected.id === m.id ? 'rgba(16,185,129,0.07)' : 'transparent' }}>
                    <div>
                      <div className="bold" style={{ fontSize: 13 }}>{m.title} <span className="muted text-xs">({m.code})</span></div>
                      <div className="muted text-xs">{[m.township, m.ward_village, m.street, m.lot_no].filter(Boolean).join('၊ ')} · <span style={{ color: 'var(--brand-readable, #059669)' }}>{m.reason}</span></div>
                    </div>
                    <div className="text-right">
                      <div className="bold" style={{ fontSize: 13 }}>{m.price != null ? fmtNum(m.price, m.currency) : '—'}</div>
                      <input type="radio" name="prop-pick" checked={selected && selected.id === m.id} onChange={() => setSelected({ id: m.id, code: m.code, title: m.title })} />
                    </div>
                  </label>
                ))}
              </div>
            )}
            <div className="muted text-xs" style={{ margin: '10px 0 4px' }}>— {t('သို့မဟုတ်')} — {t('နာမည်/ကုဒ်ဖြင့် ရှာပါ')}:</div>
            <input className="input" value={q} onChange={(e) => { setQ(e.target.value); if (!e.target.value) setQRes([]); }} placeholder={t('ကုဒ် သို့မဟုတ် ခေါင်းစဉ် ရိုက်ပါ…')} />
            {qRes.length > 0 && (
              <div style={{ marginTop: 6 }}>
                {qRes.map((m) => (
                  <label key={m.id} className="row-between" style={{ padding: '6px 10px', border: selected && selected.id === m.id ? '1px solid var(--brand, #059669)' : '1px solid var(--border)', borderRadius: 8, marginBottom: 6, cursor: 'pointer', background: selected && selected.id === m.id ? 'rgba(16,185,129,0.07)' : 'transparent' }}>
                    <div>
                      <div className="bold" style={{ fontSize: 13 }}>{m.title} <span className="muted text-xs">({m.code})</span></div>
                      <div className="muted text-xs">{[m.township, m.ward_village, m.street, m.lot_no].filter(Boolean).join('၊ ')}</div>
                    </div>
                    <input type="radio" name="prop-pick" checked={selected && selected.id === m.id} onChange={() => setSelected({ id: m.id, code: m.code, title: m.title })} />
                  </label>
                ))}
              </div>
            )}
            {selected && <div className="hint" style={{ marginTop: 8 }}>✅ {t('ရွေးထားသည်')}: <b>{selected.code}</b> — {selected.title}</div>}
              </>
            )}
          </div>

          {/* ညာ — ကြော်ငြာအချက်အလက် */}
          <div>
            <div className="card-title" style={{ fontSize: 13 }}>{editing ? '② ' + t('ကြော်ငြာမှတ်တမ်း အချက်အလက်') : '② ' + t('ကြော်ငြာမှတ်တမ်း (အခြားအကျိုးဆောင်၏ ကြော်ငြာမှ ဖတ်ယူ)')}</div>
            <div className="grid grid-2">
              <div className="field" style={{ margin: 0 }}><label>{t('အကျိုးဆောင် အမည်')} *</label><input className="input" value={form.agent_name} onChange={(e) => setForm({ ...form, agent_name: e.target.value })} placeholder="iMyanmar House" /></div>
              <div className="field" style={{ margin: 0 }}><label>{t('ဖုန်း')}</label><input className="input" value={form.agent_phone} onChange={(e) => setForm({ ...form, agent_phone: e.target.value })} placeholder="09-…" /></div>
              <div className="field" style={{ margin: 0 }}><label>{t('ကြော်ငြာတင်သည့်ရက်')}</label><input className="input" type="date" value={form.ad_date} onChange={(e) => setForm({ ...form, ad_date: e.target.value })} /></div>
              <div className="field" style={{ margin: 0 }}><label>Website</label><input className="input" value={form.ad_website} onChange={(e) => setForm({ ...form, ad_website: e.target.value })} placeholder="iMyanmarHouse.com" /></div>
              <div className="field" style={{ margin: 0 }}><label>{t('ကြော်ငြာ ID')}</label><input className="input mono" value={form.ad_id} onChange={(e) => setForm({ ...form, ad_id: e.target.value })} placeholder="iMyanmar-12345" /></div>
              {/* ညာဘက် ကော်လံ ကျဉ်းသဖြင့် ဈေးကွက်ကို အတန်းလုံး ယူစေသည် — ဂဏန်း + ယူနစ် + ငွေကြေး တစ်တန်းတည်း ရှိနိုင်ရန် */}
              <div className="field" style={{ margin: 0, gridColumn: '1 / -1' }}>
                <label>{t('ကြော်ငြာဈေး')}</label>
                <div className="row" style={{ gap: 8, flexWrap: 'nowrap' }}>
                  <MoneyInput value={priceInput} decimals={isMmk && priceUnit === 'kyat' ? 0 : 2}
                    onChange={(v) => { setPriceInput(v); setPriceTouched(true); }}
                    placeholder={isMmk ? t('ကျပ်') : (form.currency || '')}
                    style={{ flex: 1, minWidth: 0 }} />
                  {isMmk && (
                    <select className="select" style={{ width: 96, flex: '0 0 auto' }} value={priceUnit}
                      onChange={(e) => changePriceUnit(e.target.value)} title={t('ယူနစ်')} aria-label={t('ယူနစ်')}>
                      {KYAT_UNITS.map((u) => <option key={u.value} value={u.value}>{t(u.label)}</option>)}
                    </select>
                  )}
                  {/* ငွေကြေး — ယူနစ်နှင့် ကပ်လျက် (ကော်လံ သီးသန့် မလိုတော့ပါ) */}
                  <SearchableSelect style={{ width: 88, flex: '0 0 auto' }} options={['MMK', 'USD', 'THB', 'SGD']}
                    value={form.currency} onChange={changeCurrency} placeholder={t('ငွေကြေး')} />
                </div>
                {isMmk && priceInput !== '' && (
                  // ရိုက်ထားသော ဂဏန်း၏ တကယ့် တန်ဖိုး — ကျပ် အပြည့်အစုံ (မှားထည့်ခြင်း မဖြစ်စေရန်)
                  <div className="hint" style={{ marginTop: 4 }}>= {Number(unitToKyat(priceInput, priceUnit) || 0).toLocaleString()} {t('ကျပ်')}</div>
                )}
              </div>
              <div className="field" style={{ margin: 0 }}><label>{t('မှတ်စု')}</label><input className="input" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} placeholder={t('ကြော်ငြာအကြောင်း')} /></div>
              <div className="field" style={{ margin: 0 }}><label>{t('အခြေအနေ')}</label>
                <SearchableSelect options={[{ value: 'active', label: t('တက်နေ') }, { value: 'superseded', label: t('အစားထိုးပြီး') }]} value={form.status} onChange={(v) => setForm({ ...form, status: v })} placeholder={t('အခြေအနေ')} />
              </div>
            </div>
            <div className="hint" style={{ marginTop: 6 }}>💡 {t('ကြော်ငြာဈေးကို ကျပ် (သို့) ငွေကြေး အလိုက် ထည့်ပါ — မှတ်တမ်းတွင် ရက်စွဲ/အကျိုးဆောင်/ဈေးနှုန်း အတိအကျ ပြမည်')}</div>
          </div>
        </div>
        <div className="row" style={{ gap: 8, marginTop: 16, justifyContent: 'flex-end' }}>
          <button type="button" className="btn btn-outline" onClick={onClose}>{t('မလုပ်တော့ပါ')}</button>
          {!editing && (
            <button type="button" className="btn btn-outline" onClick={(e) => submit(e, true)} disabled={busy}
              title={t('သိမ်းပြီး ရွေးထားသော အိမ်ခြံမြေအတွက် နောက်ကြော်ငြာတစ်ခု ဆက်ထည့်ပါ — modal မပိတ်ဘဲ ဖောင်ဗလာပြန်လုပ်သည်')}>
              {busy ? t('သိမ်းနေသည်…') : '➕ ' + t('သိမ်းပြီး နောက်တစ်ခု ထပ်ထည့်မည်')}
            </button>
          )}
          <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? t('သိမ်းနေသည်…') : '💾 ' + t('မှတ်တမ်းတင်မည်')}</button>
        </div>
      </form>
    </Modal>
  );
}

const EMPTY_FILTERS = { land_type: '', region: '', township: '', ward: '', address: '', from: '', to: '', status: '' };

export default function MarketWatch() {
  const { t } = useLang();
  const { toast } = useToast();
  const confirm = useConfirm();
  const { effDark } = useSettings();
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [applied, setApplied] = useState(EMPTY_FILTERS);
  const [showAdd, setShowAdd] = useState(false);
  const [editingAd, setEditingAd] = useState(null);
  const [preSelectProp, setPreSelectProp] = useState(null);
  const [view, setView] = useState(null); // ဇယားတန်း click → ဈေးနှုန်းအသေးစိတ် drawer (group)
  const [alertTh, setAlertTh] = useState(10);
  const [locs, setLocs] = useState({ regions: [], townships: [], wards: [], landTypes: [], townshipsByRegion: {}, wardsByTownship: {} });
  const debounceRef = useRef(null);
  const filtersRef = useRef(filters);
  useEffect(() => { filtersRef.current = filters; }, [filters]);
  // ကော်လံအကျယ် ချိန်ညှိခြင်း — localStorage မှတ်မိသည်
  const { colWidths, startResize } = useColumnResize('umtk:marketwatch-table-col-widths');

  const load = async (f) => {
    setLoading(true);
    setApplied(f);
    try {
      const qs = new URLSearchParams();
      for (const [k, v] of Object.entries(f)) if (v) qs.set(k, v);
      const res = await api.get(`/api/ads/market${qs.toString() ? `?${qs}` : ''}`);
      setRows(res.items || []);
      setAlertTh(res.alert_threshold ?? 10);
    } catch (e) { toast(e.message, 'error'); }
    finally { setLoading(false); }
  };
  useEffect(() => { load(EMPTY_FILTERS); }, []);

  // Filter ရွေးတာနဲ့ ချက်ချင်း စစ်ထုတ်ရန် — စာရိုက်နေစဉ် ရပ်မသွားအောင် 300ms debounce
  // NOTE: filtersRef သုံးသည် — rapid changes များတွင် stale closure ကြောင့် ပထမပြောင်းလဲမှု ပျောက်မသွားစေရန်
  const applyF = (patch) => {
    const next = { ...filtersRef.current, ...patch };
    filtersRef.current = next;
    setFilters(next);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => load(next), 300);
  };
  const setF = (k, v) => applyF({ [k]: v });
  // cascade — တိုင်းရွေးလျှင် ထိုတိုင်းရှိ မြို့နယ်များသာ · မြို့နယ်ရွေးလျှင် ထိုမြို့နယ်ရှိ ရပ်ကွက်များသာ
  const onRegion = (v) => {
    const patch = { region: v };
    const ts = (v && locs.townshipsByRegion[v]) || [];
    if (!v || !ts.includes(filtersRef.current.township)) {
      patch.township = '';
      patch.ward = '';
    }
    applyF(patch);
  };
  const onTownship = (v) => {
    const patch = { township: v };
    const ws = (v && locs.wardsByTownship[v]) || [];
    if (!v || !ws.includes(filtersRef.current.ward)) patch.ward = '';
    applyF(patch);
  };
  // dropdown ပြရန် စာရင်းများ — cascade အရ စစ်ထားသည်
  const townshipOpts = filters.region ? (locs.townshipsByRegion[filters.region] || []) : locs.townships;
  const wardOpts = filters.township ? (locs.wardsByTownship[filters.township] || []) : locs.wards;
  useEffect(() => () => { if (debounceRef.current) clearTimeout(debounceRef.current); }, []);
  // dropdown စာရင်းများ (တိုင်း/မြို့နယ်/ရပ်ကွက်) — စာရိုက်မှားမှု ရှောင်ရန်
  useEffect(() => {
    (async () => {
      try {
        const r = await api.get('/api/properties/locations');
        setLocs({ regions: r.regions || [], townships: r.townships || [], wards: r.wards || [], landTypes: r.landTypes || [], townshipsByRegion: r.townshipsByRegion || {}, wardsByTownship: r.wardsByTownship || {} });
      } catch { /* dropdown မရလျှင် ရိုးရိုးရိုက်လို့ရသည် */ }
    })();
  }, []);

  const delAd = async (a) => {
    if (!(await confirm({ title: t('ကြော်ငြာ ဖျက်မည်'), message: `${t('ဤကြော်ငြာမှတ်တမ်း')} (${a.agent_name || a.ad_id || `#${a.id}`} — ${fmtDate(a.ad_date)}) ${t('ကို ဖျက်မည်လား?')}`, danger: true, okText: t('ဖျက်မည်') }))) return;
    try {
      await api.del(`/api/ads/${a.id}`);
      toast(t('ဖျက်ပြီးပါပြီ'));
      load(filters);
    } catch (e) { toast(e.message, 'error'); }
  };

  // ဇယားတွင် အမှန်တကယ် အသုံးပြုထားသော (အတည်ပြုပြီး) filter များကို query string အဖြစ် — export နှင့် မြင်နေရသော ဇယားကို တူညီအောင်
  const exportQs = () => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(applied)) if (v) qs.set(k, v);
    return qs.toString() ? `?${qs}` : '';
  };
  const exportExcel = () => downloadWithAuth(`/api/ads/market/export${exportQs()}`, `${t('ကြော်ငြာမှတ်တမ်း')}.xlsx`);
  // 📄 PDF မထုတ်မီ စာမျက်နှာ အရွယ်အစား/အပြင်အဆင် ရွေးသည်
  const [pdfPage, setPdfPage] = usePdfPrefs();
  const [showPdfOpts, setShowPdfOpts] = useState(false);
  const exportPdf = async () => {
    setShowPdfOpts(false);
    toast(t('PDF ထုတ်နေသည် — ပထမအကြိမ် တစ်မိနစ်ခန့် ကြာနိုင်သည်…'));
    const sep = exportQs() ? '&' : '?';
    try { await downloadWithAuth(`/api/ads/market/export/pdf${exportQs()}${sep}${pdfPrefsQuery(pdfPage)}`, `${t('ကြော်ငြာမှတ်တမ်း')}.pdf`); toast(t('PDF ဒေါင်းလုဒ် စတင်ပါပြီ')); }
    catch (e) { toast(e.message || t('PDF ထုတ်မရပါ'), 'error'); }
  };

  const [showEmail, setShowEmail] = useState(false);
  const [emailTo, setEmailTo] = useState('');
  const [sending, setSending] = useState(false);
  const sendEmail = async () => {
    if (!emailTo.trim()) { toast(t('Email လိပ်စာ ထည့်ပါ'), 'warning'); return; }
    setSending(true);
    try {
      // 📄 email ပါ ရွေးထားသည့် စာမျက်နှာ ဆက်တင်အတိုင်း ထွက်ရန်
      const body = { recipient: emailTo.trim(), ...applied, format: pdfPage.format, landscape: pdfPage.landscape ? '1' : '' };
      const res = await api.post('/api/ads/market/email', body);
      toast(res.message || t('Email ပို့ပြီးပါပြီ'));
      setEmailTo('');
      setShowEmail(false);
    } catch (e) { toast(e.message, 'error'); }
    finally { setSending(false); }
  };

  // row တစ်ခုချင်းစီတွင် နေရာ အပါအဝင် အကုန်လုံး တစ်ကြောင်းတည်း ပြရန် — နေရာကော်လံ အမြဲ ပြမည်
  // ဈေးနှုန်း သတိပေးချက် — မြေကွက်တစ်ခုချင်းစီ၏ လက်ရှိ ကြော်ငြာဈေး ပြောင်းလဲမှု အများဆုံးကို စုပြသည်
  const alerts = [];
  const byProp = new Map();
  for (const r of rows) {
    if (!r.alert || r.price == null) continue;
    if (!byProp.has(r.property_id) || Math.abs(r.change_pct) > Math.abs(byProp.get(r.property_id).change_pct)) {
      byProp.set(r.property_id, r);
    }
  }
  for (const r of byProp.values()) {
    alerts.push({
      ...r,
      fmt: `${r.alert === 'up' ? '▲' : '▼'} ${Math.abs(r.change_pct)}%`,
      cls: r.alert === 'up' ? 'alert-up' : 'alert-down',
    });
  }
  alerts.sort((a, b) => Math.abs(b.change_pct) - Math.abs(a.change_pct));

  // မြေကွက်အလိုက် စုပြီး ဈေးနှုန်းမှတ်တမ်း timeline အဖြစ် ပြရန် — feature A: တစ်ကြောင်းတည်းမှာ အားလုံး
  const groups = new Map();
  const orphans = [];
  for (const a of rows) {
    if (a.property_id) {
      if (!groups.has(a.property_id)) groups.set(a.property_id, []);
      groups.get(a.property_id).push(a);
    } else {
      orphans.push(a);
    }
  }
  const grouped = [...groups.values()].map((ads) => {
    ads.sort((x, y) => new Date(x.ad_date) - new Date(y.ad_date) || x.id - y.id);
    for (let i = 1; i < ads.length; i++) {
      const prev = ads[i - 1].price;
      const curr = ads[i].price;
      if (prev != null && curr != null && prev !== 0) {
        ads[i]._change_pct = Math.round(((curr - prev) / prev) * 1000) / 10;
      }
    }
    return { prop: ads[0], ads };
  });
  // အုပ်စုမပါသော ရက်စွဲများကိုလည်း ထည့်ရန်
  for (const o of orphans) grouped.push({ prop: o, ads: [o] });

  if (loading && !rows.length) return <PageSkeleton variant="table" />;

  return (
    <div>
      <div className="row-between mb-4" style={{ alignItems: 'flex-start' }}>
        <div>
          <h1 style={{ marginBottom: 2 }}>{t('📡 ကြော်ငြာမှတ်တမ်း (ဈေးကွက် စောင့်ကြည့်)')}</h1>
          <div className="muted text-sm">{t('အခြားအကျိုးဆောင်များ website များတွင် တင်ထားသော ကြော်ငြာများကို မှတ်တမ်းသွင်းထားခြင်း — မြေကွက်တစ်ခုချင်းစီကို ဘယ်သူက ဘယ်ရက်က ဘယ်ဈေးခေါ်ထားလဲ ကြည့်နိုင်သည်')}</div>
        </div>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <button className="btn btn-outline" onClick={exportExcel} title={t('လက်ရှိ filter စာရင်းကို Excel ထုတ်ရန်')}><IconDownload /> Excel</button>
          <button className="btn btn-outline" onClick={() => setShowPdfOpts(true)} title={t('လက်ရှိ filter စာရင်းကို PDF ထုတ်ရန်')}><IconDoc /> PDF</button>
          <button className="btn btn-outline" onClick={() => setShowEmail((v) => !v)} title={t('ကြော်ငြာမှတ်တမ်း PDF ကို email သို့ ပို့ရန်')}><IconMail /> {t('Email ပို့ရန်')}</button>
          <button className="btn btn-primary" onClick={() => { setPreSelectProp(null); setShowAdd(true); }}><IconPlus /> {t('ကြော်ငြာမှတ်တမ်း ထည့်ရန်')}</button>
        </div>
      </div>

      {/* 📄 PDF စာမျက်နှာ ဆက်တင် — ထုတ်မည့် အရွယ်အစား/အပြင်အဆင် ရွေး */}
      <Modal open={showPdfOpts} onClose={() => setShowPdfOpts(false)} title={t('PDF စာမျက်နှာ ဆက်တင်')}
        footer={<>
          <button className="btn btn-outline" onClick={() => setShowPdfOpts(false)}>{t('မလုပ်တော့ပါ')}</button>
          <button className="btn btn-primary" onClick={exportPdf}>{t('PDF ထုတ်မည်')}</button>
        </>}>
        <PdfPageOptions value={pdfPage} onChange={setPdfPage} />
      </Modal>

      {showEmail && (
        <div className="filter-bar mb-4" style={{ border: '1px dashed var(--brand)', background: 'color-mix(in srgb, var(--brand) 4%, white)' }}>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <IconMail />
            <input className="input" style={{ maxWidth: 340 }} type="email" placeholder="recipient@example.com" value={emailTo}
              onChange={(e) => setEmailTo(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && sendEmail()} />
            <button className="btn btn-brand" disabled={sending} onClick={sendEmail}>
              {sending ? t('ပို့နေသည်…') : '📧 ' + t('ကြော်ငြာမှတ်တမ်း PDF ပို့မည်')}
            </button>
          </div>
        </div>
      )}

      {alerts.length > 0 && (
        <div className="card card-pad mb-4" style={{ borderColor: 'var(--alert-border, #fbbf24)', background: 'var(--alert-bg, rgba(251,191,36,0.08))' }}>
          <div className="row-between" style={{ alignItems: 'center' }}>
            <div className="row" style={{ gap: 8, alignItems: 'center' }}>
              <IconAlert />
              <b>{t('🔔 ဈေးနှုန်း သတိပေးချက်')}</b>
              <span className="muted text-sm">— {t('ယခင်ကြော်ငြာဈေးနှင့် နှိုင်းယှဉ်၍')} ±{alertTh}% {t('ကျော် ပြောင်းလဲသော မြေကွက်များ')} ({alerts.length})</span>
            </div>
          </div>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginTop: 10 }}>
            {alerts.map((a) => (
              <Link key={a.id} to={`/app/properties/${a.property_id}`} className={`price-alert-chip ${a.cls}`}>
                <b>{a.property_code}</b> {a.fmt}
                <span className="muted text-xs">{a.agent_name || '—'} · {fmtNum(a.price, a.currency)}</span>
              </Link>
            ))}
          </div>
        </div>
      )}

      <div className="card card-pad mb-4">
        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10 }}>
          <div className="field" style={{ margin: 0 }}><label>{t('မြေအမျိုးအစား (ဂရန်/ပါမစ်)')}</label>
            <SearchableSelect emptyLabel={t('အားလုံး')} options={locs.landTypes} value={filters.land_type} onChange={(v) => setF('land_type', v)} />
          </div>
          <div className="field" style={{ margin: 0 }}><label>{t('တိုင်း/ပြည်နယ်')}</label><SearchableSelect emptyLabel={t('အားလုံး')} options={locs.regions} value={filters.region} onChange={onRegion} /></div>
          <div className="field" style={{ margin: 0 }}><label>{t('မြို့နယ်')}</label><SearchableSelect emptyLabel={t('အားလုံး')} options={townshipOpts} value={filters.township} onChange={onTownship} placeholder={filters.region ? t('ဦးစွာ မြို့နယ်ရွေးပါ') : t('အားလုံး')} /></div>
          <div className="field" style={{ margin: 0 }}><label>{t('ရပ်ကွက်/ကျေးရွာ')}</label><SearchableSelect emptyLabel={t('အားလုံး')} options={wardOpts} value={filters.ward} onChange={(v) => setF('ward', v)} placeholder={filters.township ? t('ဦးစွာ ရပ်ကွက်ရွေးပါ') : t('အားလုံး')} /></div>
          <div className="field" style={{ margin: 0 }}><label>{t('ရှာရန်')}</label><input className="input" value={filters.address} onChange={(e) => setF('address', e.target.value)} placeholder={t('လိပ်စာ၊ လမ်း၊ အမှတ် ရိုက်ပါ…')} /></div>
          <div className="field" style={{ margin: 0 }}><label>{t('ရက်အစ')}</label><input className="input" type="date" value={filters.from} onChange={(e) => setF('from', e.target.value)} /></div>
          <div className="field" style={{ margin: 0 }}><label>{t('ရက်အဆုံး')}</label><input className="input" type="date" value={filters.to} onChange={(e) => setF('to', e.target.value)} /></div>
          <div className="field" style={{ margin: 0 }}><label>{t('အခြေအနေ')}</label>
            <SearchableSelect emptyLabel={t('အားလုံး')} options={[{ value: 'active', label: t('တက်နေ') }, { value: 'superseded', label: t('အစားထိုးပြီး') }]} value={filters.status} onChange={(v) => setF('status', v)} />
          </div>
        </div>
        <div className="row" style={{ gap: 8, marginTop: 12, alignItems: 'center' }}>
          <span className="text-sm muted">{t('Filter ရွေးတာနဲ့ ချက်ချင်း စစ်ထုတ်ပါသည်')}</span>
          {(Object.values(filters).some(Boolean)) && (
            <button className="btn btn-outline btn-sm" onClick={() => { filtersRef.current = { ...EMPTY_FILTERS }; setFilters({ ...EMPTY_FILTERS }); load({ ...EMPTY_FILTERS }); }}>{t('ရှင်းမည်')}</button>
          )}
        </div>
      </div>

      <div className="table-wrap">
        <div className="row-between" style={{ padding: '8px 2px' }}>
          <span className="text-sm muted">{t('မြေကွက်')} <b style={{ color: 'var(--text-1)' }}>{grouped.length}</b> {t('ခု')} · {t('ကြော်ငြာစုစုပေါင်း')} <b style={{ color: 'var(--text-1)' }}>{rows.length}</b> {t('ခု')}</span>
          {loading && <span className="text-xs muted">{t('ရှာနေသည်…')}</span>}
        </div>
        <div className="table-scroll">
          <table className="data-table" style={{ minWidth: 900 }}>
            <ResizeCols n={6} colWidths={colWidths} />
            <thead><tr>
              <th style={{ minWidth: colWidths[0] }}>{t('ကုဒ်')}<ResizeHandle idx={0} onResize={startResize} /></th>
              <th style={{ minWidth: colWidths[1] }}>{t('အမှတ်')}<ResizeHandle idx={1} onResize={startResize} /></th>
              <th style={{ minWidth: colWidths[2] }}>{t('နေရာ')}<ResizeHandle idx={2} onResize={startResize} /></th>
              <th style={{ minWidth: colWidths[3] }}>{t('မြေအမျိုးအစား')}<ResizeHandle idx={3} onResize={startResize} /></th>
              <th style={{ minWidth: colWidths[4] }}>{t('ဧရိယာ')}<ResizeHandle idx={4} onResize={startResize} /></th>
              <th style={{ minWidth: colWidths[5] || 500 }}>
                <span className="mw-col-head">📊 {t('ကြော်ငြာထားသည့် Website မှတ်တမ်းများ')}</span>
                <span className="mw-col-sub">{t('Website · ရက် · ဈေး (ပြောင်းလဲမှုနှင့်အတူ)')}</span>
                <ResizeHandle idx={5} onResize={startResize} />
              </th>
            </tr></thead>
            <tbody>
              {grouped.map((g) => {
                const p = g.prop;
                const prices = g.ads.filter((a) => a.price != null && a.price > 0).map((a) => Number(a.price));
                const last = g.ads[g.ads.length - 1];
                const lastPct = last ? last._change_pct : null;
                const clickable = g.ads.length > 0;
                return (
                  <tr key={p.property_id || p.id} onClick={clickable ? () => setView(g) : undefined}
                    style={clickable ? { cursor: 'pointer' } : undefined}>
                    <td>
                      {p.property_code ? (
                        <Link to={`/app/properties/${p.property_id}`} className="text-sm" style={{ color: 'var(--brand-readable, #059669)' }} onClick={(e) => e.stopPropagation()}>{p.property_code}</Link>
                      ) : '—'}
                    </td>
                    <td className="bold text-sm" style={{ whiteSpace: 'nowrap' }} title={`${t('အိမ်/အကွက်အမှတ်')}: ${p.lot_no || '—'} · ${t('မြေကွက်အမှတ်')}: ${p.parcel_no || '—'}`}>
                      {[p.lot_no, p.parcel_no].filter(Boolean).join(' · ') || '—'}
                    </td>
                    <td className="text-sm muted" title={locLine(p)} style={{ maxWidth: 200, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {[p.region, p.township, p.ward_village, p.street].filter(Boolean).join('၊ ') || '—'}
                    </td>
                    <td className="text-sm">{p.land_type || '—'}</td>
                    {/* ဧရိယာ — စာရင်းသွင်းတုန်း တန်ဖိုးအတိုင်း (40×60 ပေ · 2,400 စတုရန်းပေ · 0.5 ဧက) — raw 'sqft' မပြောင်းပါ */}
                    <td className="text-sm">{areaText(p)}</td>
                    <td>
                      <div className="mw-cell">
                        {prices.length >= 2 && <Sparkline prices={prices} dark={effDark} />}
                        <div className="mw-last">
                          <span className={`tl-price ${g.ads.length ? 'tl-last' : ''}`}>
                            {last && last.price != null ? fmtNum(last.price, last.currency) : '—'}
                          </span>
                          {lastPct != null && lastPct !== 0 && (
                            <span className={`price-alert-badge ${lastPct > 0 ? 'alert-up' : 'alert-down'}`}>
                              {lastPct > 0 ? '▲' : '▼'} {Math.abs(lastPct)}%
                            </span>
                          )}
                        </div>
                        <div className="mw-site-head">
                          <span className="mw-site-title">{t('ကြော်ငြာထားသည့် Website မှတ်တမ်းများ')}</span>
                          {g.ads.length > 0 && <span className="mw-site-badge">{g.ads.length}</span>}
                        </div>
                        <div className="mw-site-list">
                          {g.ads.length === 0 && <div className="mw-site-empty">{t('မှတ်တမ်း မရှိသေးပါ')}</div>}
                          {[...g.ads].reverse().slice(0, 3).map((a) => (
                            <div key={a.id} className="mw-site-row" title={clickable ? t('ဈေးနှုန်းအသေးစိတ် ကြည့်ရန် — နှိပ်ပါ') : undefined}>
                              <span className="mw-site-line1" title={(a.agent_name || '').trim() || undefined}>🌐 {a.ad_website || '—'}{a.ad_id ? `/${a.ad_id}` : ''}</span>
                              <span className="mw-site-line2">
                                <span>📅 {a.ad_date ? fmtDate(a.ad_date) : t('ရက်မသတ်မှတ်ရ')}</span>
                                <span>💰 {a.price != null ? fmtNum(a.price, a.currency) : t('ဈေးမဖော်ပြ')}</span>
                              </span>
                            </div>
                          ))}
                          {g.ads.length > 3 && (
                            <div className="mw-site-more">{t('› မှတ်တမ်း')} {g.ads.length} {t('ခုလုံး — အသေးစိတ်ကြည့်ရန်')}</div>
                          )}
                          {clickable && (
                            <button type="button" className="btn-link text-xs" style={{ alignSelf: 'flex-start' }}
                              aria-label={`${t('ဈေးနှုန်းအသေးစိတ် ကြည့်ရန် — နှိပ်ပါ')}: ${p.property_code || p.title || ''}`}
                              onClick={(e) => { e.stopPropagation(); setView(g); }}>
                              {t('အသေးစိတ် ကြည့်ရန်')} →
                            </button>
                          )}
                        </div>
                        {p.property_id && (
                          <button type="button" className="mw-add-ad" onClick={(e) => { e.stopPropagation(); setPreSelectProp({ id: p.property_id, code: p.property_code, title: p.title }); setShowAdd(true); }}>
                            <IconPlus /> {t('ကြော်ငြာမှတ်တမ်း ထပ်ထည့်ရန်')}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <TableMoreHint />
        </div>
        {!loading && rows.length === 0 && <div className="empty">{t('မှတ်တမ်း မရှိသေးပါ — "+ ကြော်ငြာမှတ်တမ်း ထည့်ရန်" မှ စတင်ပါ')}</div>}
      </div>

      {/* ---- ဈေးနှုန်းအသေးစိတ် drawer (row click) ---- */}
      <Modal open={!!view} onClose={() => setView(null)} drawer title={view ? `${view.prop.property_code || ''} · ${t('ဈေးနှုန်းမှတ်တမ်း')}` : ''}>
        {view && (() => {
          const p = view.prop;
          const chartData = view.ads.map((a) => ({
            date: fmtDate(a.ad_date),
            price: a.price != null ? Number(a.price) : null,
            agent: a.agent_name || '—',
            site: `${a.ad_website || ''}${a.ad_id ? `/${a.ad_id}` : ''}`,
            cur: a.currency || 'MMK',
          })).filter((d) => d.price != null);
          const prices = chartData.map((d) => d.price);
          const up = prices.length >= 2 ? prices[prices.length - 1] >= prices[0] : true;
          const lineColor = trendColor(up, effDark);
          return (
            <>
              {/* အကျဉ်းချုပ် */}
              <div className="mw-summary">
                <div className="mw-sum-main">
                  <div className="mw-code">{p.property_code || '—'}</div>
                  <div className="mw-loc">📍 {locLine(p) || '—'}</div>
                </div>
                <div className="mw-sum-chips">
                  {p.land_type && <span className="chip">🏷 {p.land_type}</span>}
                  {(p.area_value != null || p.dim_length || p.polygon_area_acres != null) && <span className="chip">📐 {areaText(p)}</span>}
                  {[p.lot_no, p.parcel_no].filter(Boolean).length > 0 && <span className="chip">🔢 {[p.lot_no, p.parcel_no].filter(Boolean).join(' · ')}</span>}
                  <span className="chip">📊 {view.ads.length} {t('ခု')}</span>
                </div>
              </div>

              {/* ဈေးနှုန်းမြေပုံ */}
              {chartData.length >= 2 ? (
                <div className="chart-card" style={{ margin: '14px 0' }}>
                  <div className="card-title">📈 {t('ဈေးနှုန်း ပြောင်းလဲမှုမြေပုံ')}</div>
                  <div style={{ height: 240 }}>
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={chartData} margin={{ top: 8, right: 16, bottom: 4, left: 8 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                        <XAxis dataKey="date" tick={{ fontSize: 11, fill: 'var(--text-2)' }} tickLine={false} axisLine={{ stroke: 'var(--border)' }} />
                        <YAxis tick={{ fontSize: 11, fill: 'var(--text-2)' }} tickLine={false} axisLine={false} width={74}
                          tickFormatter={(v) => fmtNum(v, 'MMK')} />
                        <Tooltip contentStyle={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 10, fontSize: 12.5 }}
                          labelStyle={{ fontWeight: 700, marginBottom: 4 }}
                          formatter={(v, _n, item) => [fmtNum(v, item?.payload?.cur || 'MMK'), t('ဈေး')]}
                          labelFormatter={(l, items) => {
                            const d = items?.[0]?.payload;
                            return `${l} · ${d?.site || ''} · ${d?.agent || ''}`;
                          }} />
                        <ReferenceLine y={chartData[0].price} stroke="var(--text-3)" strokeDasharray="4 4" />
                        <Line type="monotone" dataKey="price" stroke={lineColor} strokeWidth={2.5}
                          dot={{ r: 3.5, fill: lineColor, strokeWidth: 0 }} activeDot={{ r: 5 }} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              ) : chartData.length === 1 ? (
                <div className="muted" style={{ margin: '14px 0' }}>
                  {t('ဈေးနှုန်း မှတ်တမ်း ၁ ခုသာ ရှိသည် — မျဉ်းကွေး ဆွဲရန် မလုံလောက်သေးပါ')}
                </div>
              ) : null}

              {/* timeline စာရင်း */}
              <div className="card-title" style={{ marginTop: 8 }}>🕒 {t('ဈေးနှုန်းမှတ်တမ်း အပြည့်အစုံ')}</div>
              <div className="mw-drawer-tl">
                {view.ads.map((a, i) => {
                  const isLast = i === view.ads.length - 1;
                  const pc = a._change_pct;
                  return (
                    <div key={a.id} className={`mw-tl-item ${isLast ? 'mw-tl-last' : ''}`}>
                      <div className="mw-tl-left">
                        <span className="tl-date">{fmtDate(a.ad_date)}</span>
                        <span className="tl-site">{a.ad_website}{a.ad_id ? `/${a.ad_id}` : ''}</span>
                        <span className="tl-agent">{a.agent_name || '—'}{a.agent_phone ? ` · ${a.agent_phone}` : ''}</span>
                      </div>
                      <div className="mw-tl-right">
                        <span className={`tl-price ${isLast ? 'tl-last' : ''}`}>{a.price != null ? fmtNum(a.price, a.currency) : '—'}</span>
                        {pc != null && pc !== 0 && (
                          <span className={`price-alert-badge ${pc > 0 ? 'alert-up' : 'alert-down'}`}>{pc > 0 ? '▲' : '▼'} {Math.abs(pc)}%</span>
                        )}
                        <button type="button" className="tl-del" title={t('ပြင်ရန်')} onClick={() => { setEditingAd(a); setView(null); }}>
                          <IconEdit />
                        </button>
                        <button type="button" className="tl-del" title={t('ဖျက်ရန်')} onClick={() => { setView(null); delAd(a); }}>
                          <IconTrash />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          );
        })()}
      </Modal>

      <AddAdModal open={showAdd || !!editingAd} onClose={() => { setShowAdd(false); setEditingAd(null); setPreSelectProp(null); }} editing={editingAd} preSelect={!editingAd ? preSelectProp : null}
        onSaved={(stayOpen) => { if (!stayOpen) { setShowAdd(false); setEditingAd(null); setPreSelectProp(null); } load(filters); }} />
    </div>
  );
}
