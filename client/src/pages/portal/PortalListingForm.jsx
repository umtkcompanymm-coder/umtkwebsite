import { useState, useEffect, useRef } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api, thumbUrl } from '../../api.js';
import { useLang } from '../../context/LangContext.jsx';
import { useToast } from '../../components/Toast.jsx';
import { PageSkeleton } from '../../components/Skeleton.jsx';

const CURRENCIES = ['MMK', 'USD', 'THB', 'CNY', 'SGD', 'EUR', 'JPY'];
const TYPES = ['house', 'condo', 'land', 'farm', 'shop', 'office', 'other'];
const AREA_UNITS = ['acres', 'sqft', 'sqm', 'perches'];
const LAKH = 100000;

const EMPTY = {
  title: '', type: 'house', purpose: 'sale', status: 'available',
  currency: 'MMK', price: '', rent_price: '', area_value: '', area_unit: 'sqft',
  description: '', region: '', township: '', ward_village: '', address: '',
  bedrooms: '', bathrooms: '', floors: '', facing: '', tags: '',
};

export default function PortalListingForm() {
  const { id } = useParams();
  const isEdit = !!id;
  const { t } = useLang();
  const toast = useToast();
  const navigate = useNavigate();
  const fileRef = useRef(null);
  const [form, setForm] = useState(EMPTY);
  const [media, setMedia] = useState([]);
  const [regions, setRegions] = useState([]);
  const [loading, setLoading] = useState(isEdit);
  const [busy, setBusy] = useState(false);
  const [up, setUp] = useState(null);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  useEffect(() => {
    api.get('/api/public/regions').then((r) => setRegions(r.regions || [])).catch(() => {});
    if (!isEdit) return;
    (async () => {
      try {
        const r = await api.get(`/api/agent/properties/${id}`);
        const p = r.property;
        const toLakh = (v) => (p.currency === 'MMK' && v ? String(Number(v) / LAKH) : v ?? '');
        setForm({
          title: p.title || '', type: p.type || 'house', purpose: p.purpose || 'sale', status: p.status || 'available',
          currency: p.currency || 'MMK', price: toLakh(p.price), rent_price: toLakh(p.rent_price),
          area_value: p.area_value ?? '', area_unit: p.area_unit || 'sqft',
          description: p.description || '', region: p.region || '', township: p.township || '',
          ward_village: p.ward_village || '', address: p.address || '',
          bedrooms: p.bedrooms || '', bathrooms: p.bathrooms || '', floors: p.floors || '',
          facing: p.facing || '', tags: (p.tags || []).join(', '),
        });
        setMedia(r.media || []);
      } catch (e) { toast(e.message, 'error'); }
      finally { setLoading(false); }
    })();
  }, [id, isEdit, toast]);

  const toKyat = (v) => (form.currency === 'MMK' && v !== '' && v !== null && v !== undefined && !isNaN(Number(v)) ? Number(v) * LAKH : v);

  const uploadFiles = async (files) => {
    const arr = Array.from(files || []);
    if (!arr.length) return;
    if (!form.title.trim()) { toast(t('ခေါင်းစဉ် ဦးစွာ ထည့်ပါ'), 'warning'); return; }
    // အသစ် ဖြစ်လျှင် draft မရှိသေး — upload မလုပ်နိုင် (သိမ်းပြီးမှ) · edit ဖြစ်လျှင် ချက်ချင်း တင်သည်
    if (!isEdit) { toast(t('စာရင်း ဦးစွာ သိမ်းပြီးမှ ပုံ တင်နိုင်ပါသည်'), 'warning'); if (fileRef.current) fileRef.current.value = ''; return; }
    setUp({ pct: 0, files: arr.length });
    try {
      const fd = new FormData();
      fd.append('kind', 'photo');
      arr.forEach((f) => fd.append('files', f));
      const r = await api.uploadProgress(`/api/agent/properties/${id}/media`, fd, ({ loaded, total }) => {
        setUp((u) => ({ ...u, pct: total ? Math.round((loaded / total) * 100) : 0 }));
      });
      toast(t('ပုံ တင်ပြီးပါပြီ'));
      setMedia((l) => [...l, ...(r.media || [])]);
    } catch (e) { toast(e.message, 'error'); }
    finally { setUp(null); if (fileRef.current) fileRef.current.value = ''; }
  };

  const delMedia = async (m) => {
    try {
      await api.del(`/api/agent/media/${m.id}`);
      setMedia((l) => l.filter((x) => x.id !== m.id));
      toast(t('ပုံ ဖျက်ပြီးပါပြီ'));
    } catch (e) { toast(e.message, 'error'); }
  };
  const setCover = async (m) => {
    try {
      await api.patch(`/api/agent/media/${m.id}/cover`);
      setMedia((l) => l.map((x) => ({ ...x, is_cover: x.id === m.id })));
      toast(t('မူလပုံ သတ်မှတ်ပြီးပါပြီ'));
    } catch (e) { toast(e.message, 'error'); }
  };

  const save = async (e) => {
    e.preventDefault();
    if (!form.title.trim()) { toast(t('ခေါင်းစဉ် ထည့်ရပါမည်'), 'warning'); return; }
    setBusy(true);
    try {
      const body = {
        ...form,
        price: toKyat(form.price),
        rent_price: toKyat(form.rent_price),
        area_value: form.area_value === '' ? null : Number(form.area_value),
        bedrooms: form.bedrooms === '' ? null : Number(form.bedrooms),
        bathrooms: form.bathrooms === '' ? null : Number(form.bathrooms),
        floors: form.floors === '' ? null : Number(form.floors),
        tags: form.tags.split(',').map((s) => s.trim()).filter(Boolean),
      };
      if (isEdit) {
        await api.put(`/api/agent/properties/${id}`, body);
        toast(t('စာရင်း ပြင်ဆင်ပြီးပါပြီ'));
      } else {
        await api.post('/api/agent/properties', body);
        toast(t('စာရင်း တင်ပြီးပါပြီ — website ပေါ်တွင် ချက်ချင်း ဖော်ပြပါမည်'));
        navigate('/portal/properties');
        return;
      }
      navigate('/portal/properties');
    } catch (err) { toast(err.message, 'error'); }
    finally { setBusy(false); }
  };

  if (loading) return <PageSkeleton variant="form" />;

  const priceHint = form.currency === 'MMK'
    ? 'သိန်းဖြင့် ရိုက်ပါ — ဥပမာ 1500 = ကျပ် 150,000,000'
    : `တန်ဖိုးကို ${form.currency} ဖြင့် တိုက်ရိုက် ရိုက်ပါ — ဥပမာ ${form.currency === 'USD' ? '50,000' : '1,500,000'}`;

  return (
    <form onSubmit={save}>
      <div className="row-between mb-4">
        <h2>{isEdit ? '✏️ ' + t('စာရင်း ပြင်ဆင်ရန်') : '➕ ' + t('စာရင်းအသစ် တင်ရန်')}</h2>
        <div className="row" style={{ gap: 8 }}>
          <button type="button" className="btn btn-outline" onClick={() => navigate('/portal/properties')}>{t('ပယ်ဖျက်')}</button>
          <button className="btn btn-primary" disabled={busy} type="submit">{busy ? t('သိမ်းနေသည်…') : t('💾 သိမ်းမည်')}</button>
        </div>
      </div>

      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 16 }}>
        <div className="chart-card">
          <div className="card-title mb-2">📝 {t('အခြေခံ အချက်အလက်')}</div>
          <div className="field"><label>{t('ခေါင်းစဉ်')} *</label><input className="input" value={form.title} onChange={set('title')} placeholder={t('ဥပမာ — ဗဟန်း အိမ် အရောင်း')} /></div>
          <div className="grid" style={{ gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <div className="field"><label>{t('အမျိုးအစား')}</label>
              <select className="input" value={form.type} onChange={set('type')}>{TYPES.map((x) => <option key={x} value={x}>{t(x)}</option>)}</select>
            </div>
            <div className="field"><label>{t('ရည်ရွယ်ချက်')}</label>
              <select className="input" value={form.purpose} onChange={set('purpose')}>
                <option value="sale">{t('ရောင်းရန်')}</option><option value="rent">{t('ငှားရန်')}</option><option value="both">{t('နှစ်မျိုးလုံး')}</option>
              </select>
            </div>
          </div>
          <div className="field"><label>{t('အခြေအနေ')}</label>
            <select className="input" value={form.status} onChange={set('status')}>
              <option value="available">{t('ရောင်း/ငှားရန်')}</option><option value="sold">{t('ရောင်းပြီး')}</option>
              <option value="rented">{t('ငှားပြီး')}</option><option value="withdrawn">{t('ရုပ်သိမ်း')}</option>
            </select>
          </div>
          <div className="field"><label>{t('ဖော်ပြချက်')}</label>
            <textarea className="input" rows={4} value={form.description} onChange={set('description')} placeholder={t('အိမ်ခြံမြေ အသေးစိတ် — ရေ/မီး၊ လမ်းအကျယ်၊ စာရွက်စာတမ်း စသည်')} />
          </div>
        </div>

        <div className="chart-card">
          <div className="card-title mb-2">💰 {t('ဈေးနှုန်း')}</div>
          <div className="field"><label>{t('ငွေကြေး')}</label>
            <select className="input" value={form.currency} onChange={(e) => setForm((f) => ({ ...f, currency: e.target.value, price: '', rent_price: '' }))}>
              {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          <div className="field"><label>{form.purpose !== 'rent' ? t('ရောင်းဈေး') : t('ဈေး')}</label>
            <input className="input" type="number" min="0" value={form.price} onChange={set('price')} placeholder={priceHint} />
            <div className="muted text-xs">{priceHint}</div>
          </div>
          {(form.purpose === 'rent' || form.purpose === 'both') && (
            <div className="field"><label>{t('လစဉ် ငှားဈေး')}</label>
              <input className="input" type="number" min="0" value={form.rent_price} onChange={set('rent_price')} />
            </div>
          )}
          <div className="field"><label>{t('ဧရိယာ')}</label>
            <div className="row" style={{ gap: 8 }}>
              <input className="input" type="number" min="0" style={{ flex: 1 }} value={form.area_value} onChange={set('area_value')} />
              <select className="input" style={{ width: 130 }} value={form.area_unit} onChange={set('area_unit')}>
                {AREA_UNITS.map((u) => <option key={u} value={u}>{t(u)}</option>)}
              </select>
            </div>
          </div>
          <div className="grid" style={{ gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <div className="field"><label>{t('အိပ်ခန်း')}</label><input className="input" type="number" min="0" value={form.bedrooms} onChange={set('bedrooms')} /></div>
            <div className="field"><label>{t('ရေချိုးခန်း')}</label><input className="input" type="number" min="0" value={form.bathrooms} onChange={set('bathrooms')} /></div>
            <div className="field"><label>{t('အထပ်')}</label><input className="input" type="number" min="0" value={form.floors} onChange={set('floors')} /></div>
            <div className="field"><label>{t('မျက်နှာမူရာ')}</label><input className="input" value={form.facing} onChange={set('facing')} placeholder={t('ဥပမာ — အရှေ့')} /></div>
          </div>
          <div className="field"><label>{t('Tags (၊ ခြား)')}</label><input className="input" value={form.tags} onChange={set('tags')} placeholder="lake, မြေကွက်, corner" /></div>
        </div>

        <div className="chart-card">
          <div className="card-title mb-2">📍 {t('နေရာဒေသ')}</div>
          <div className="field"><label>{t('တိုင်း/ပြည်နယ်')}</label>
            <input className="input" list="portal-regions" value={form.region} onChange={set('region')} />
            <datalist id="portal-regions">{regions.map((r) => <option key={r} value={r} />)}</datalist>
          </div>
          <div className="field"><label>{t('မြို့နယ်')}</label><input className="input" value={form.township} onChange={set('township')} /></div>
          <div className="field"><label>{t('ရပ်ကွက်/ကျေးရွာ')}</label><input className="input" value={form.ward_village} onChange={set('ward_village')} /></div>
          <div className="field"><label>{t('လိပ်စာ')}</label><input className="input" value={form.address} onChange={set('address')} /></div>

          <div className="card-title mb-2 mt-4">📷 {t('ဓာတ်ပုံများ')}</div>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
            {media.map((m) => (
              <div key={m.id} style={{ position: 'relative' }}>
                <img src={thumbUrl(m.url)} alt={m.original_name || ''} style={{ width: 90, height: 68, objectFit: 'cover', borderRadius: 8, border: m.is_cover ? '2px solid var(--primary,#14532d)' : '1px solid var(--border)' }} />
                <div className="row" style={{ gap: 4, marginTop: 3 }}>
                  {!m.is_cover && <button type="button" className="btn btn-sm btn-outline" onClick={() => setCover(m)}>⭐</button>}
                  <button type="button" className="btn btn-sm btn-outline" style={{ color: 'var(--danger,#dc2626)' }} onClick={() => delMedia(m)}>🗑</button>
                </div>
              </div>
            ))}
          </div>
          <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => uploadFiles(e.target.files)} />
          <button type="button" className="btn btn-outline btn-block" disabled={!!up} onClick={() => fileRef.current?.click()}>
            {up ? `${t('တင်နေသည်…')} ${up.pct}%` : `📤 ${t('ဓာတ်ပုံများ တင်ရန်')}`}
          </button>
          {!isEdit && <div className="muted text-xs mt-2">{t('💡 စာရင်း သိမ်းပြီးမှ ဓာတ်ပုံ တင်နိုင်ပါသည် — အရင်သိမ်းပါ')}</div>}
        </div>
      </div>

      <div className="row-between mt-4">
        <span className="muted text-sm">✅ {t('သိမ်းပြီးသည်နှင့် website ပေါ်တွင် ချက်ချင်း ဖော်ပြပါမည် (auto-publish)')}</span>
        <button className="btn btn-primary" disabled={busy} type="submit">{busy ? t('သိမ်းနေသည်…') : t('💾 သိမ်းမည်')}</button>
      </div>
    </form>
  );
}
