import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { api } from '../../api.js';
import { useAuth } from '../../context/AuthContext.jsx';
// 🔐 ခွင့်ပြုချက် စစ်ဆေးမှု — ရောင်း/ငှား မှတ်တမ်း ခလုတ်များကို transactions.create ရှိသူသာ
// (AdminLayout nav · App.jsx RequirePerm နှင့် တူညီသော စည်းမျဉ်း — server 403 ထိမီ ဖျောက်)
import { can } from '../../lib/permissions.js';
import { useLang } from '../../context/LangContext.jsx';
import { useToast } from '../../components/Toast.jsx';
import { useConfirm } from '../../components/ConfirmDialog.jsx';
import ChatButtons from '../../components/ChatButtons.jsx';
import PropertySocialLinks from '../../components/PropertySocialLinks.jsx';
import SocialContentModal from '../../components/SocialContentModal.jsx';
import DeletePropertyModal from '../../components/DeletePropertyModal.jsx';
import { PageSkeleton, SkMap } from '../../components/Skeleton.jsx';
import { useSettings } from '../../context/SettingsContext.jsx';
import Modal from '../../components/Modal.jsx';
import MediaUploader from '../../components/MediaUploader.jsx';
// 🧾 ရောင်း/ငှားမှု မှတ်တမ်း၏ မီဒီယာ panel — မှတ်တမ်း ထည့်/ပြင် modal တွင်ပါ တူတူ သုံးသည်
import TransactionMediaPanel from '../../components/TransactionMediaPanel.jsx';
import TransactionDetailModal from '../../components/TransactionDetailModal.jsx';
// 🧾 မှတ်တမ်း အသေးစိတ် modal — ရောင်း/ငှား မှတ်တမ်း page နှင့် တူတူ (record row ကို double-click)
// 💰 ကော်မရှင် — ပမာဏ (ကျပ်/သိန်း ရွေး) + % (နှစ်လမ်းသွား တွက်ချက်) — ရောင်း/ငှားမှု modal များ
import CommissionFields from '../../components/CommissionFields.jsx';
import { TYPE_LABELS, STATUS_LABELS, PURPOSE_LABELS, UNIT_LABELS, areaText, AreaMismatchBadge, priceText, fmtNum, perSqftText, CLIENT_TYPE_LABELS, docMeta, KYAT_UNITS, kyatToUnit, unitToKyat } from '../../components/Labels.jsx';
import { fmtDate, fmtDateTime, timeAgo, toYmd, downloadDoc } from '../../api.js';
import SearchableSelect from '../../components/SearchableSelect.jsx';
import MoneyInput from '../../components/MoneyInput.jsx';
import ImgFallback from '../../components/ImgFallback.jsx';
import { useColumnResize, ResizeHandle, ResizeCols } from '../../components/TableResize.jsx';
import Lightbox from '../../components/Lightbox.jsx';
import CoverPosModal from '../../components/CoverPosModal.jsx';
import {
  IconEdit, IconTrash, IconPlus, IconDoc, IconVideo, IconPhoto, IconLink,
} from '../../components/Icons.jsx';
import { ResponsiveContainer, AreaChart, Area, XAxis, YAxis, Tooltip, CartesianGrid } from 'recharts';
import TableMoreHint from '../../components/TableMoreHint.jsx';

// 🗺 မြေပုံသည် 'မြေပုံ' tab ထဲမှသာ လိုအပ်သည် — static import ဖြစ်နေလျှင် leaflet-draw + turf ပါသော
// MapDrawer chunk သည် စာမျက်နှာ ဖွင့်ချိန်တွင် (tab မနှိပ်သေးသည့်တိုင်) ဆွဲနေမည်။ lazy ဖြစ်၍ tab နှိပ်ချိန်မှ ဆွဲသည်။
const MapDrawer = lazy(() => import('../../components/MapDrawer.jsx'));

const fileUrl = (m) => m?.url || (m?.kind && m?.filename ? `/uploads/${m.kind}/${m.filename}` : '');
// 🔐 F-07 — document များကို signed URL (၅ မိနစ် သက်တမ်း — login+ownership စစ်ပြီးမှ ရ) ဖြင့် ဒေါင်းလုဒ်
const docDl = (m) => downloadDoc('property_media', m?.id, m?.original_name);

// 📊 Ad Performance — ဘယ်ကြော်ငြာက လူမေးလာစေလဲ (ဖုန်းနံပါတ် တိုက်ဆိုင်မှုဖြင့်)
function AdPerformancePanel({ id }) {
  const { t } = useLang();
  const [st, setSt] = useState(null);
  const load = () => api.get(`/api/ads/performance?property_id=${id}`).then(setSt).catch(() => {});
  useEffect(() => { load(); }, [id]);
  if (!st) return null;
  const withAds = st.items.filter((a) => a.ad_website || a.agent_name || a.ad_id);
  return (
    <div className="card card-pad mb-4">
      <div className="row-between" style={{ marginBottom: 8 }}>
        <div className="card-title" style={{ margin: 0 }}>📊 {t('ကြော်ငြာ စွမ်းဆောင်ရည်')}
          <span className="text-xs muted" style={{ fontWeight: 400, marginLeft: 8 }}>{t('မေးမြန်းမှု စုစုပေါင်း')}: {st.total_inquiries} · {t('ကြော်ငြာမှ ကိုက်ညီ')}: {st.matched_inquiries}</span>
        </div>
        <button type="button" className="btn btn-sm btn-ghost" onClick={load} aria-label={t('ပြန်လည် စတင်ရန်')} title={t('ပြန်လည် စတင်ရန်')}>🔄</button>
      </div>
      {!withAds.length ? (
        <div className="text-sm muted">{t('ကြော်ငြာမှတ်တမ်း မရှိသေးပါ — ကြော်ငြာ ထည့်ပြီးပါက ဘယ်ကြော်ငြာက လူမေးလာစေလဲ ဤနေရာတွင် ပြပါမည်')}</div>
      ) : (
        <div className="col" style={{ gap: 6 }}>
          {withAds.map((a) => (
            <div key={a.id} className="row-between" style={{ border: '1px solid var(--border)', borderRadius: 8, padding: '6px 10px', gap: 10, flexWrap: 'wrap' }}>
              <div className="col" style={{ gap: 2 }}>
                <span className="text-sm bold">{a.ad_website || a.agent_name || a.ad_id || '—'}{a.ad_id ? <span className="mono muted text-xs"> · {a.ad_id}</span> : null}</span>
                <span className="text-xs muted">{a.agent_name || '—'}{a.ad_date ? ` · ${fmtDate(a.ad_date)}` : ''}</span>
              </div>
              <span className={`pill ${a.inquiries > 0 ? 'active' : ''}`} style={{ fontSize: 12 }}>
                {t('မေးမြန်းမှု')}: {a.inquiries}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// 📈 Lead Attribution — ဤစာရင်းက ဘယ်လောက် ကြည့်ခံရလဲ · ဘယ်နှစ်ယောက် မေးမြန်းလဲ · ဖြစ်သွားလဲ
function LeadAttributionPanel({ id }) {
  const { t } = useLang();
  const [st, setSt] = useState(null);
  const load = () => api.get(`/api/properties/${id}/lead-stats`).then(setSt).catch(() => {});
  useEffect(() => { setSt(null); load(); }, [id]);
  if (!st) return null;
  const cell = (label, val, sub) => (
    <div className="spec-item">
      <div className="k">{label}</div>
      <div className="v">{val}<span className="text-xs muted"> {sub || ''}</span></div>
    </div>
  );
  return (
    <div className="card card-pad mb-4">
      <div className="row-between" style={{ marginBottom: 10 }}>
        <div className="card-title" style={{ margin: 0 }}>📈 {t('စွမ်းဆောင်ရည် (Lead Attribution)')}</div>
        <button type="button" className="btn btn-sm btn-ghost" onClick={load} aria-label={t('ပြန်လည် စတင်ရန်')} title={t('ပြန်လည် စတင်ရန်')}>🔄</button>
      </div>
      <div className="spec-grid">
        {cell(t('စုစုပေါင်း ကြည့်ရှုမှု'), st.views, `(${t('နောက်ဆုံး ၃၀ ရက်')}: ${st.views_last30})`)}
        {cell(t('ထူးခြားသော ကြည့်ရှုသူ'), st.unique_visitors)}
        {cell(t('မေးမြန်းမှု'), st.inquiries, `(${t('နောက်ဆုံး ၃၀ ရက်')}: ${st.inquiries_last30})`)}
        {cell(t('ဖြစ်သွားသော အရောင်း'), st.transactions)}
        {cell(t('ကြည့်→မေး အချိုး'), `${st.conversion_pct}%`)}
      </div>
      {st.recent_inquiries.length > 0 && (
        <div className="mt-3">
          <div className="text-sm bold mb-2">🕐 {t('နောက်ဆုံး မေးမြန်းချက်များ')}</div>
          <div className="col" style={{ gap: 6 }}>
            {st.recent_inquiries.map((q) => (
              <div key={q.id} className="row-between" style={{ border: '1px solid var(--border)', borderRadius: 8, padding: '6px 10px', gap: 10, flexWrap: 'wrap' }}>
                <span className="text-sm"><b>{q.name}</b>{q.phone ? <span className="muted"> · {q.phone}</span> : null}{q.email ? <span className="muted"> · {q.email}</span> : null}</span>
                <span className="text-xs muted">{fmtDateTime(q.created_at)} · {q.status}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
// ကီးဘုတ် (Enter/Space) ဖြင့်လည်း gallery item ကို ဖွင့်နိုင်ရန် — အတွင်းက ခလုတ်/link များကိုမူ မသက်ရောက်စေရ
const openOnKey = (fn) => (e) => {
  if (e.target !== e.currentTarget) return;
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn(); }
};

export default function PropertyDetail() {
  const { id } = useParams();
  const { t } = useLang();
  const { toast } = useToast();
  const confirm = useConfirm();
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [tab, setTab] = useState('overview');
  const [showTx, setShowTx] = useState(false);
  const [txDetail, setTxDetail] = useState(null); // 🧾 row double-click → { transaction, media }
  const [showFollow, setShowFollow] = useState(false);
  const [clients, setClients] = useState([]);
  const [lbIndex, setLbIndex] = useState(null);
  // 🩺 A-F-01 — မရှိသော ID (404) ကို "မတွေ့ပါ" စာ ပြရန်။ ယခင် — catch တွင် toast သာ ပြ၍
  // data မရှိသဖြင့် PageSkeleton က အမြဲ လည်နေခဲ့သည် (Admin က page ပျက်သည်ဟု ထင်ရ)
  const [notFound, setNotFound] = useState(false);
  const [viewHistory, setViewHistory] = useState([]);
  const [showSocial, setShowSocial] = useState(false); // 📱 Script Studio — FB/TikTok/Video Script ထုတ်ပေးရန်
  // 🔄 ပြန်ရောင်းရန် — ရောင်းပြီး စာရင်းကို ဈေးအသစ်ဖြင့် status=available ပြန်လုပ်ရန် (modal)
  const [showRelist, setShowRelist] = useState(false);
  const [showFeatMenu, setShowFeatMenu] = useState(false); // ⭐ ထိပ်တန်း ရက်ရွေး menu
  const featMenuRef = useRef(null);
  const [relistPrice, setRelistPrice] = useState(''); // ကျပ် (base) — DB ထဲလည်း ကျပ်ဖြင့်သာ သိမ်းသည်
  const [relistUnit, setRelistUnit] = useState('lakh');
  const [relistBusy, setRelistBusy] = useState(false);
  // မူလပုံ ပြသပုံ (focal point) ချိန်ညှိရန် — ရွေးထားသော ပုံ
  const [coverPosFor, setCoverPosFor] = useState(null);
  // Online ကြော်ငြာမှတ်တမ်း (Ads) — ထည့်/ပြင်/ဖျက်
  const [showAdForm, setShowAdForm] = useState(false);
  const [editingAdId, setEditingAdId] = useState(null);
  const [adForm, setAdForm] = useState({ ad_id: '', ad_website: '', agent_name: '', agent_phone: '', price: '', currency: 'MMK', ad_date: '', note: '' });
  const [adBusy, setAdBusy] = useState(false);
  const { settings } = useSettings() || {};
  const s = settings || {};
  // ကော်လံအကျယ် ချိန်ညှိခြင်း — localStorage မှတ်မိသည်
  const { colWidths, startResize } = useColumnResize('umtk:propdetail-txn');

  const load = async () => {
    setNotFound(false);
    try {
      const res = await api.get(`/api/properties/${id}`);
      setData(res);
    } catch (e) {
      if (e.status === 404) { setNotFound(true); return; }
      toast(e.message, 'error');
    }
  };
  useEffect(() => { load(); }, [id]);

  useEffect(() => {
    if (!showFeatMenu) return;
    const onClick = (e) => {
      if (featMenuRef.current && !featMenuRef.current.contains(e.target)) {
        setShowFeatMenu(false);
      }
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, [showFeatMenu]);

  // 🗑 ဖျက်ခြင်း — ၂ ဆင့် အတည်ပြုချက် modal (အရောင်းအဝယ် မှတ်တမ်း ရှိလျှင် server က ပိတ်)
  const [delOpen, setDelOpen] = useState(false);
  const del = () => setDelOpen(true);

  // အရောင်း ဖွင့်/ပိတ် — is_active ကို toggle (Website တွင် ပြမပြ)
  const toggleActive = async () => {
    const next = !p.is_active;
    try {
      const res = await api.patch(`/api/properties/${id}/active`, { is_active: next });
      toast(res.property.is_active ? t('✅ အရောင်း ဖွင့်ပြီးပါပြီ — Website တွင် ပြမည်') : t('⛔ အရောင်း ပိတ်ပြီးပါပြီ — Website တွင် မပြတော့ပါ'));
      load();
    } catch (e) { toast(e.message, 'error'); }
  };

  // ⭐ ထိပ်တန်း (Featured) — Admin ဘက်မှ သတ်မှတ်/ဖြုတ် (ရက်စွဲ ရွေး — 30/60/90 ရက် · သို့မဟုတ် ဖြုတ်)
  // ⭐ ထိပ်တန်း — `p` (line အောက်တွင် declare) မတိုင်မီ ဖန်တီးမိသဖြင့် TDZ crash ဖြစ်ခဲ့သည် —
  // helper function အဖြစ် ရေး (hoisted) · render တွင် `p` ရနိုင်မှ ခေါ်သည်
  const isFeaturedOf = (prop) => Boolean(prop?.featured_until && new Date(prop.featured_until) > new Date());
  const toggleFeatured = async (days) => {
    try {
      if (days === null) {
        await api.patch(`/api/properties/${id}/featured`, { featured_until: null });
        toast(t('ထိပ်တန်း ဖြုတ်ပြီးပါပြီ'));
      } else {
        const until = new Date(Date.now() + days * 86400000).toISOString();
        await api.patch(`/api/properties/${id}/featured`, { featured_until: until });
        toast(t('⭐ ထိပ်တန်း သတ်မှတ်ပြီးပါပြီ'));
      }
      load();
    } catch (e) { toast(e.message, 'error'); }
  };

  // 🔄 ပြန်ရောင်းရန် — ဈေးနှုန်းအသစ် (သိန်း/ကျပ် ရွေး) ထည့်ပြီး status ကို available ပြန်လုပ်သည်
  // reset_last_update=true — "Last Update" ကို ပြန်လည် ရောင်းချချိန်အဖြစ် အခုအချိန် သတ်မှတ် (website တွင် အသစ်ဖြစ်စေရန်)
  const openRelist = () => {
    const isMmk = (p?.currency || 'MMK') === 'MMK';
    const unit = isMmk ? (s.money_unit === 'kyat' ? 'kyat' : 'lakh') : 'kyat';
    setRelistUnit(unit);
    setRelistPrice(p?.price == null || p?.price === '' ? '' : (isMmk ? kyatToUnit(p.price, unit) : String(p.price)));
    setShowRelist(true);
  };
  const submitRelist = async () => {
    const isMmk = (p.currency || 'MMK') === 'MMK';
    const kyat = isMmk ? unitToKyat(relistPrice, relistUnit) : relistPrice;
    if (relistPrice === '' || !(parseFloat(kyat) > 0)) { toast(t('ဈေးနှုန်း ထည့်ပါ'), 'warning'); return; }
    setRelistBusy(true);
    try {
      await api.put(`/api/properties/${id}`, {
        status: 'available', purpose: 'sale',
        price: isMmk ? Number(kyat) : kyat,
        reset_last_update: true,
      });
      toast(t('ပြန်တင်ပြီးပါပြီ — Website တွင် ရောင်းရန် ပြန်ပေါ်မည်'));
      setShowRelist(false);
      load();
    } catch (e) { toast(e.message, 'error'); }
    finally { setRelistBusy(false); }
  };

  const delMedia = async (m) => {
    if (!(await confirm({ title: t('ဖိုင် ဖျက်မည်'), message: `"${m.original_name}" ${t('ကို ဖျက်မည်လား?')}`, danger: true, okText: t('ဖျက်မည်') }))) return;
    try {
      await api.del(`/api/media/property-media/${m.id}`);
      toast(t('ဖျက်ပြီးပါပြီ'));
      load();
    } catch (e) { toast(e.message, 'error'); }
  };

  // ဤပုံကို "မူလပုံ" အဖြစ် သတ်မှတ် — စာရင်း/ကတ်/မြေပုံ popup များတွင် ဤပုံကို ပြမည်
  const setCover = async (m) => {
    try {
      await api.patch(`/api/media/property-media/${m.id}/cover`);
      toast(t('မူလပုံ သတ်မှတ်ပြီးပါပြီ'));
      load();
    } catch (e) { toast(e.message, 'error'); }
  };

  const loadClients = async () => {
    const res = await api.get('/api/clients?per_page=200');
    setClients(res.items);
  };

  const openTxModal = () => { loadClients(); setShowTx(true); };
  // 🧾 မှတ်တမ်း အသေးစိတ် (row ကို double-click) — Transactions page နှင့် တူတူ modal
  const openTxDetail = async (tx) => {
    try {
      const res = await api.get(`/api/transactions/${tx.id}`);
      setTxDetail(res);
    } catch (e) { toast(e.message, 'error'); }
  };
  // မီဒီယာ ဖျက်/တင် ပြီးတိုင်း detail ကို ပြန်ဆွဲ (မီဒီယာ panel က onChanged ခေါ်သည်)
  const refreshTxDetail = async () => {
    const id = txDetail?.transaction?.id;
    if (!id) return;
    try { setTxDetail(await api.get(`/api/transactions/${id}`)); } catch { /* detail ဟောင်း ဆက်ပြ */ }
  };
  const openFollowModal = () => { loadClients(); setShowFollow(true); };

  // ---------- ကြော်ငြာမှတ်တမ်း (Ads) ----------
  const openAdForm = () => {
    const prop = data?.property;
    setAdForm({ ad_id: '', ad_website: '', agent_name: prop?.agent_name || '', agent_phone: prop?.agent_phone || '', price: prop?.price ?? '', currency: prop?.currency || 'MMK', ad_date: new Date().toISOString().slice(0, 10), note: '' });
    setEditingAdId(null);
    setShowAdForm(true);
  };
  const startEditAd = (a) => {
    setAdForm({ ad_id: a.ad_id || '', ad_website: a.ad_website || '', agent_name: a.agent_name || '', agent_phone: a.agent_phone || '', price: a.price ?? '', currency: a.currency || 'MMK', ad_date: toYmd(a.ad_date), note: a.note || '' });
    setEditingAdId(a.id);
    setShowAdForm(true);
  };
  const submitAd = async (e) => {
    e.preventDefault();
    setAdBusy(true);
    try {
      const body = { ...adForm, property_id: Number(id), price: adForm.price === '' ? null : adForm.price };
      if (editingAdId) await api.put(`/api/ads/${editingAdId}`, body);
      else await api.post('/api/ads', body);
      toast(editingAdId ? t('ကြော်ငြာ ပြင်ပြီးပါပြီ') : t('ကြော်ငြာ ထည့်ပြီးပါပြီ'));
      setShowAdForm(false);
      setEditingAdId(null);
      load();
    } catch (err) { toast(err.message, 'error'); }
    finally { setAdBusy(false); }
  };
  const delAd = async (a) => {
    if (!(await confirm({ title: t('ကြော်ငြာ ဖျက်မည်'), message: `${t('ဤကြော်ငြာ မှတ်တမ်း')} (${a.agent_name || a.ad_id || `#${a.id}`}) ${t('ကို ဖျက်မည်လား?')}`, danger: true, okText: t('ဖျက်မည်') }))) return;
    try {
      await api.del(`/api/ads/${a.id}`);
      toast(t('ဖျက်ပြီးပါပြီ'));
      load();
    } catch (err) { toast(err.message, 'error'); }
  };

  if (!data) {
    if (notFound) {
      return (
        <div className="empty" role="alert">
          <div style={{ fontSize: 40, marginBottom: 8 }}>🔍</div>
          <h2 style={{ marginBottom: 6 }}>{t('ဤအိမ်ခြံမြေ မတွေ့ပါ')}</h2>
          <p className="text-sm muted" style={{ marginBottom: 16 }}>
            {t('ဖျက်ပြီး ဖြစ်နိုင်သည် (သို့) လင့် မှားနေသည်။')}
          </p>
          <Link to="/app/properties" className="btn btn-primary">← {t('အိမ်ခြံမြေ စာရင်းသို့ ပြန်')}</Link>
        </div>
      );
    }
    return <PageSkeleton variant="detail" />;
  }
  const p = data.property;
  const isFeatured = isFeaturedOf(p); // ⭐ p declare ပြီးမှ တွက် (TDZ bug fix)
  // 🔐 ရောင်း/ငှား မှတ်တမ်း ထည့်နိုင်ခွင့် — မရှိသူအတွက် ခလုတ် (header + tab) မပြပါ
  // (server က transactions.create လိုအပ်သဖြင့် ခလုတ်ပြလျှင် 403 error သာ ရမည်)
  const canTxCreate = can(user?.permissions, 'transactions.create');
  // 🔐 အသေးစိတ် တင်၍ ကြည့်ခြင်းသည် transactions.view လိုသည် (Transactions page ၏ route နှင့် တူ)
  const canTxView = can(user?.permissions, 'transactions.view');
  const photos = data.media.filter((m) => m.kind === 'photo');
  const videos = data.media.filter((m) => m.kind === 'video');
  const docs = data.media.filter((m) => m.kind === 'document');
  const mediaItems = [...photos, ...videos, ...docs];
  // ဈေးနှုန်းသမိုင်း — ကြော်ငြာများ + အိမ်ခြံမြေ ဈေးနှုန်း ပြောင်းလဲမှု (property_history) ပေါင်းစပ်
  const priceEntries = [
    ...(data.ads || []).map((a) => ({ kind: 'ad', ...a })),
    ...(data.history || []).filter((h) => h.field === 'price').map((h) => ({
      kind: 'price_change', id: `h${h.id}`, old_price: h.old_value == null ? null : Number(h.old_value),
      new_price: h.new_value == null ? null : Number(h.new_value), changed_at: h.changed_at, username: h.username || '',
    })),
  ].sort((a, b) => (new Date(b.ad_date || b.created_at || b.changed_at) - new Date(a.ad_date || a.created_at || a.changed_at)));

  return (
    <div>
      <div className="row-between mb-4">
        <Link to="/app/properties" className="btn btn-outline btn-sm">← {t('စာရင်းသို့')}</Link>
        <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
          {/* 💰 ရောင်း/ငှား မှတ်တမ်းတင်ရန် — ရှိပြီးသား modal (property ချိတ်ပြီး · purpose အလိုက် ရောင်း/ငှား ဖြည့်ပြီး)
              မှတ်တမ်း tab ထဲ ဝင်ရှာစရာ မလိုတော့ပါ။ သိမ်းပြီးလျှင် အသစ်ထည့်သည့် မှတ်တမ်းကို မြင်ရအောင် tab ကို လှည့်ပေးသည် */}
          {canTxCreate && (<button className="btn btn-primary btn-sm" onClick={openTxModal} title={t('ရောင်း/ငှား မှတ်တမ်းတင်ရန်')}>
            💰 {t('ရောင်း/ငှား မှတ်တမ်းတင်ရန်')}
          </button>)}
          <ChatButtons s={s} p={p} compact />
          <PropertySocialLinks p={p} />
          <button className="btn btn-accent btn-sm" onClick={() => setShowSocial(true)} title={t('Script Studio မှ FB/TikTok + Video Script ထုတ်ပေးရန်')}>✨ {t('FB/TikTok Script')}</button>
          <button className={`btn btn-outline ${p.is_active ? '' : 'danger-outline'}`} onClick={toggleActive} title={t('Website တွင် ပြမပြ ချိန်ရန်')}>
            {p.is_active ? t('🔓 အရောင်းဖွင့်ထား') : t('🔒 အရောင်းပိတ်ထား')}
          </button>
          {/* ⭐ ထိပ်တန်း — Admin ထိန်းချုပ်မှု (agent portal နည်းတူ) */}
          <div style={{ position: 'relative' }}>
            <button
              className="btn btn-outline"
              style={isFeatured ? { borderColor: '#f59e0b', color: '#b45309' } : {}}
              onClick={() => setShowFeatMenu((v) => !v)}
              title={isFeatured ? `${t('ထိပ်တန်း သက်တမ်း')}: ${new Date(p.featured_until).toLocaleDateString()}` : t('ထိပ်တန်း သတ်မှတ်ရန်')}
            >
              ⭐ {isFeatured ? t('ထိပ်တန်း') : t('ထိပ်တန်း')}
            </button>
            {showFeatMenu && (
              <div
                ref={featMenuRef}
                className="card"
                style={{
                  position: 'absolute',
                  right: 0,
                  top: 'calc(100% + 6px)',
                  zIndex: 20,
                  minWidth: 160,
                  padding: 6,
                  boxShadow: '0 8px 24px rgba(0,0,0,0.12)',
                  borderRadius: 8,
                }}
              >
                {!isFeatured && (
                  <>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      style={{ width: '100%', justifyContent: 'flex-start' }}
                      onClick={() => { setShowFeatMenu(false); toggleFeatured(30); }}
                    >
                      ⭐ 30 {t('ရက်')}
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      style={{ width: '100%', justifyContent: 'flex-start' }}
                      onClick={() => { setShowFeatMenu(false); toggleFeatured(90); }}
                    >
                      ⭐ 90 {t('ရက်')}
                    </button>
                  </>
                )}
                {isFeatured && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    style={{ width: '100%', justifyContent: 'flex-start', color: 'var(--danger)' }}
                    onClick={() => { setShowFeatMenu(false); toggleFeatured(null); }}
                  >
                    ✖ {t('ထိပ်တန်း ဖြုတ်ရန်')}
                  </button>
                )}
              </div>
            )}
          </div>
          {/* 🔄 ပြန်ရောင်းရန် — ရောင်းပြီး စာရင်းအတွက်သာ (ဈေးအသစ်ဖြင့် ပြန်တင်) · properties.edit ရှိသူသာ */}
          {p.status === 'sold' && can(user?.permissions, 'properties.edit') && (
            <button className="btn btn-accent btn-sm" onClick={openRelist} title={t('ရောင်းပြီး စာရင်း ပြန်တင်ရန်')}>
              🔄 {t('ပြန်ရောင်းရန်')}
            </button>
          )}
          <Link to={`/app/properties/${id}/edit`} className="btn btn-outline"><IconEdit /> {t('ပြင်ရန်')}</Link>
          <button className="btn btn-danger-outline" onClick={del}><IconTrash /> {t('ဖျက်ရန်')}</button>
          <DeletePropertyModal
            open={delOpen}
            onClose={() => setDelOpen(false)}
            onDeleted={() => { window.location.href = '/app/properties'; }}
            property={{ id: Number(id), code: p.code, title: p.title }}
            editHref={`/app/properties/${id}/edit`}
            requireCode
          />
        </div>
      </div>

      <SocialContentModal open={showSocial} onClose={() => setShowSocial(false)} form={p} />

      {/* 🔄 ပြန်ရောင်းရန် modal — ဈေးအသစ် မေးပြီး status=available ပြန်လုပ် (website တွင် ရောင်းရန် ပြန်ပေါ်မည်) */}
      <Modal open={showRelist} onClose={() => setShowRelist(false)} title={t('ရောင်းပြီး စာရင်း ပြန်တင်ရန်')}
        footer={(
          <>
            <button className="btn btn-outline" onClick={() => setShowRelist(false)}>{t('မလုပ်တော့ပါ')}</button>
            <button className="btn btn-primary" disabled={relistBusy} onClick={submitRelist}>{t('ပြန်တင်မည်')}</button>
          </>
        )}>
        <div className="hint mb-3">{t('ဈေးနှုန်းအသစ် ထည့်ပြီး ပြန်တင်ပါ — အခြေအနေ "ရောင်းရန်" ပြောင်း · Website ပြန်ပေါ်မည် · Last Update အသစ်ဖြစ်မည်')}</div>
        <div className="field">
          <label>{t('ဈေးနှုန်း (အသစ်)')} ({p.currency || 'MMK'})</label>
          <div className="row" style={{ gap: 8, flexWrap: 'nowrap' }}>
            <MoneyInput style={{ flex: 1, minWidth: 0 }} value={relistPrice} onChange={setRelistPrice} placeholder={t('ဥပမာ 1500')} />
            {(p.currency || 'MMK') === 'MMK' && (
              <SearchableSelect style={{ width: 104, flex: '0 0 auto' }}
                options={KYAT_UNITS.map((u) => ({ value: u.value, label: t(u.label) }))}
                value={relistUnit} onChange={setRelistUnit} placeholder={t('ယူနစ်')} />
            )}
          </div>
        </div>
      </Modal>

      <div className="detail-hero mb-4">
        <div className="row-between" style={{ position: 'relative', zIndex: 1 }}>
          <div>
            <div className="row" style={{ gap: 8, marginBottom: 6 }}>
              <span className="badge badge-available" style={{ background: 'rgba(255,255,255,0.18)', color: '#fff' }}>{p.code}</span>
              <span className={`badge badge-${p.status}`}>{p.status === 'available' ? (PURPOSE_LABELS[p.purpose] || STATUS_LABELS[p.status]) : STATUS_LABELS[p.status]}</span>
              <span className="badge" style={{ background: 'rgba(255,255,255,0.18)', color: '#fff' }}>{TYPE_LABELS[p.type]}</span>
              {!p.is_active && <span className="badge" style={{ background: 'rgba(220,38,38,0.75)', color: '#fff' }}>{t('🔒 အရောင်းပိတ်')}</span>}
            </div>
            <h2>{p.title}</h2>
            <div className="sub">📍 {[p.region, p.township, p.ward_village, p.street].filter(Boolean).join('၊ ') || t('နေရာ မဖော်ပြရသေး')}</div>
            {p.address && <div className="sub" style={{ fontSize: 12.5, opacity: 0.85, marginTop: 2 }}>📌 {p.address}</div>}
          </div>
          <div className="text-right">
            <div style={{ fontSize: 24, fontWeight: 800 }}>{priceText(p)}</div>
            <div className="text-sm" style={{ opacity: 0.85 }}>{areaText(p)}</div>
          </div>
        </div>
      </div>

      <div className="tabs">
        <button className={`tab ${tab === 'overview' ? 'active' : ''}`} onClick={() => setTab('overview')}>{t('အကျဉ်းချုပ်')}</button>
        <button className={`tab ${tab === 'media' ? 'active' : ''}`} onClick={() => setTab('media')}>{t('ဓာတ်ပုံ/ဗီဒီယို/စာရွက်စာတမ်း')} ({data.media.length})</button>
        <button className={`tab ${tab === 'map' ? 'active' : ''}`} onClick={() => setTab('map')}>{t('မြေပုံ')}</button>
        <button className={`tab ${tab === 'history' ? 'active' : ''}`} onClick={() => setTab('history')}>{t('ပြောင်းလဲမှုမှတ်တမ်း')} ({data.history.length})</button>
        <button className={`tab ${tab === 'transactions' ? 'active' : ''}`} onClick={() => setTab('transactions')}>{t('ရောင်း/ငှားမှတ်တမ်း')} ({data.transactions.length})</button>
        <button className={`tab ${tab === 'ads' ? 'active' : ''}`} onClick={() => setTab('ads')}>{t('📣 ကြော်ငြာ / ဈေးနှုန်းသမိုင်း')} ({data.ads.length})</button>
        {/* 📊 အစီရင်ခံစာ — **ဤအိမ်** တစ်လုံးတည်း၏ စွမ်းဆောင်ရည် (ကြည့်ရှုမှု · မေးမြန်းမှု · အရောင်းအဝယ်) ·
            စနစ် အစီရင်ခံစာ (အားလုံး ချုပ်) နှင့် ရောနှော မ ထားရ — ထို စာမျက်နှာသို့ filter ဖြင့် link ချိတ်သည် */}
        <button className={`tab ${tab === 'views' ? 'active' : ''}`} onClick={() => { setTab('views'); if (!viewHistory.length) api.get(`/api/properties/${id}/view-history`).then((r) => setViewHistory(r.items || [])).catch(() => {}); }}>
          {t('📊 အစီရင်ခံစာ (ဤအိမ်)')}
          {Number(p.open_report_count) > 0 && (
            <span className="badge" style={{ marginLeft: 6, background: 'var(--danger-50, #fee2e2)', color: 'var(--danger-readable, #b91c1c)' }} title={t('ဤစာရင်းအပေါ် ဖြေရှင်းရန် ကျန် တိုင်ချက်')}>🚩 {p.open_report_count}</span>
          )}
        </button>
      </div>

      {tab === 'views' && (
        <div>
          {/* 🔗 ကြည့်ရှုမှု/စွမ်းဆောင်ရည် ဇယား အပြင် — စနစ် အစီရင်ခံစာသို့ ဤအိမ် filter ဖြင့် ဆက်ကြည့်ရန် +
              ဖောက်သည် တိုင်ချက် ရှိလျှင် ထို queue သို့ */}
          <div className="card card-pad mb-4 row" style={{ gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
            <Link className="btn btn-outline btn-sm" to={`/app/reports?tab=timeline&tl_id=${id}`}>
              📈 {t('စနစ် အစီရင်ခံစာတွင် ဤအိမ် filter ဖြင့် ကြည့်ရန်')}
            </Link>
            {Number(p.open_report_count) > 0 && (
              <Link className="btn btn-danger btn-sm" to="/app/property-reports">
                🚩 {t('ဤစာရင်းအပေါ် တိုင်ချက်')} {p.open_report_count} {t('ခု — ဖြေရှင်းရန် ကျန်')}
              </Link>
            )}
            <span className="text-xs muted">{t('ဤဇယားသည် ဤအိမ် တစ်လုံးတည်း၏ ဒေတာ — အားလုံး ချုပ် ကိန်းဂဏန်းများကို စနစ် အစီရင်ခံစာတွင် ကြည့်ပါ')}</span>
          </div>
          <div className="card card-pad mb-4">
            <div className="card-title">{t('📊 ကြည့်ရှုမှု — နေ့စဉ် ကြည့်ရှုမှု အကြိမ်ရေ')} <span className="text-xs muted">({t('နောက်ဆုံး ၃၀ ရက်')})</span></div>
            {!viewHistory.length ? (
              <div className="empty">{t('ကြည့်ရှုမှု မှတ်တမ်း မရှိသေးပါ')}</div>
            ) : (
              <div style={{ width: '100%', height: 260 }}>
                <ResponsiveContainer>
                  <AreaChart data={viewHistory} margin={{ top: 10, right: 16, left: 0, bottom: 0 }}>
                    <defs>
                      <linearGradient id="viewGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="var(--brand-600, #059669)" stopOpacity={0.35} />
                        <stop offset="100%" stopColor="var(--brand-600, #059669)" stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border-2, #e2e8f0)" />
                    <XAxis dataKey="date" tick={{ fontSize: 12 }} tickFormatter={(d) => d.slice(5)} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                    <Tooltip formatter={(v) => [`${v} ${t('ကြိမ်')}`, t('ကြည့်ရှုမှု')]} labelFormatter={(d) => fmtDate(d)} contentStyle={{ borderRadius: 8, border: '1px solid var(--border)', fontSize: 13 }} />
                    <Area type="monotone" dataKey="views" stroke="var(--brand-600, #059669)" fill="url(#viewGrad)" strokeWidth={2} dot={{ r: 3 }} activeDot={{ r: 5 }} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            )}
            <div className="text-sm muted" style={{ marginTop: 8 }}>{t('စုစုပေါင်း')} {viewHistory.reduce((a, x) => a + Number(x.views || 0), 0)} {t('ကြိမ်')}</div>
          </div>
        </div>
      )}

      {tab === 'overview' && (
        <div>
          <div className="spec-grid mb-4">
            <div className="spec-item"><div className="k">{t('ဈေး')}</div><div className="v">{fmtNum(p.price, p.currency)}</div></div>
            <div className="spec-item"><div className="k">{t('ငှားဈေး/လ')}</div><div className="v">{fmtNum(p.rent_price, p.currency)}</div></div>
            <div className="spec-item"><div className="k">{t('ဧရိယာ')}</div><div className="v">{areaText(p)}<AreaMismatchBadge p={p} /></div></div>
            <div className="spec-item"><div className="k">{t('မြေပုံဧရိယာ')}</div><div className="v">{p.polygon_area_acres ? `${Number(p.polygon_area_acres).toLocaleString(undefined, { maximumFractionDigits: 3 })} ${t('ဧက')}` : '—'}</div></div>
            <div className="spec-item"><div className="k">{t('အိပ်ခန်း')}</div><div className="v">{p.bedrooms || '—'}</div></div>
            <div className="spec-item"><div className="k">{t('ရေချိုးခန်း')}</div><div className="v">{p.bathrooms || '—'}</div></div>
            <div className="spec-item"><div className="k">{t('အထပ်')}</div><div className="v">{p.floors || '—'}</div></div>
            <div className="spec-item"><div className="k">{t('မျက်နှာမူ')}</div><div className="v">{p.facing || '—'}</div></div>
            <div className="spec-item"><div className="k">{t('ကြည့်ရှုမှု')}</div><div className="v">{p.views}</div></div>
            <div className="spec-item"><div className="k">{t('ရောင်း/ငှားအကြိမ်')}</div><div className="v">{data.transactions.length} {t('ကြိမ်')}</div></div>
          </div>

          <LeadAttributionPanel id={id} />

          {(p.building_name || p.ward_village || p.street || p.lot_no || p.parcel_no || p.land_type || p.doc_type || p.owner_status || p.dim_length || p.frontage_ft || p.price_per_sqft) && (
            <div className="card card-pad mb-4">
              <div className="card-title">{t('🏛️ မြေမှတ်တမ်း (ပိုင်ဆိုင်မှု အသေးစိတ်)')}</div>
              <div className="spec-grid">
                {p.building_name && <div className="spec-item"><div className="k">{t('အဆောက်အဦး/အိမ်/ကွင်းအမည်')}</div><div className="v">{p.building_name}</div></div>}
                {p.ward_village && <div className="spec-item"><div className="k">{t('ရပ်ကွက်/ကျေးရွာ')}</div><div className="v">{p.ward_village}</div></div>}
                {p.street && <div className="spec-item"><div className="k">{t('လမ်း')}</div><div className="v">{p.street}</div></div>}
                {p.lot_no && <div className="spec-item"><div className="k">{t('အိမ်/ကွင်း/အကွက်အမှတ်')}</div><div className="v">{p.lot_no}</div></div>}
                {p.parcel_no && <div className="spec-item"><div className="k">{t('ဦးပိုင်/မြေကွက်အမှတ်')}</div><div className="v">{p.parcel_no}</div></div>}
                {p.land_type && <div className="spec-item"><div className="k">{t('မြေအမျိုးအစား')}</div><div className="v">{p.land_type}</div></div>}
                {p.doc_type && <div className="spec-item"><div className="k">{t('စာရွက်စာတမ်း')}</div><div className="v">{p.doc_type}</div></div>}
                {p.owner_status && <div className="spec-item"><div className="k">{t('ပိုင်ရှင် အသက်ရှိ/သေဆုံး')}</div><div className="v">{p.owner_status === 'alive' ? t('အသက်ရှင်') : t('သေဆုံး')}</div></div>}
                {p.dim_length && p.dim_width && <div className="spec-item"><div className="k">{t('အလျားအနံ')}</div><div className="v">{Number(p.dim_length)} × {Number(p.dim_width)} {t('ပေ')}</div></div>}
                {p.frontage_ft && <div className="spec-item"><div className="k">{t('မျက်နှာစာ')}</div><div className="v">{Number(p.frontage_ft).toLocaleString()} {t('ပေ')}</div></div>}
                {p.price_per_sqft && <div className="spec-item"><div className="k">{t('1 စတုရန်းပေ ဈေး')}</div><div className="v">{perSqftText(p.price_per_sqft, p.currency)}</div></div>}
              </div>
            </div>
          )}

          <div className="grid grid-stack" style={{ gridTemplateColumns: '1.6fr 1fr' }}>
            <div className="card card-pad">
              <div className="card-title">{t('ဖော်ပြချက်')}</div>
              <p style={{ whiteSpace: 'pre-wrap' }}>{p.description || t('ဖော်ပြချက် မရှိသေးပါ')}</p>
              {(p.tags || []).length > 0 && (
                <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                  {(p.tags || []).map((t) => <span key={t} className="badge badge-pending" style={{ background: 'var(--bg)' }}>{t}</span>)}
                </div>
              )}
              {p.features && Object.keys(p.features).length > 0 && (
                <div className="type-pills mt-3">
                  {Object.entries(p.features).filter(([, v]) => v).map(([k]) => <span key={k} className="pill active" style={{ cursor: 'default' }}>{t(k)}</span>)}
                </div>
              )}
            </div>
            <div className="card card-pad">
              <div className="card-title">{t('ပိုင်ရှင် အချက်အလက်')}</div>
              <div className="col">
                <div className="row-between"><span className="text-2">{t('အမည်')}</span><span className="bold">{p.owner_name || '—'}</span></div>
                <div className="row-between"><span className="text-2">{t('ဖုန်း')}</span><span className="bold">{p.owner_phone || '—'}</span></div>
                {(p.agent_name || p.agent_phone || p.agent_phone2) && (
                  <>
                    <div style={{ height: 1, background: 'var(--border)', margin: '2px 0' }} />
                    <div className="row-between"><span className="text-2">{t('အကျိုးဆောင်')}</span><span className="bold">{p.agent_name || '—'}</span></div>
                    <div className="row-between"><span className="text-2">{t('အကျိုးဆောင် ဖုန်း')}</span><span className="bold">{p.agent_phone || '—'}</span></div>
                    {/* 📞 ဒုတိယနံပါတ် — Social Post Import မှ ရရှိသည် (မရှိလျှင် လုံးလုံး မပြ) */}
                    {p.agent_phone2 && (
                      <div className="row-between"><span className="text-2">{t('အကျိုးဆောင် ဖုန်း ၂')}</span><span className="bold">{p.agent_phone2}</span></div>
                    )}
                  </>
                )}
                <div className="row-between"><span className="text-2">{t('ထည့်သွင်းသူ')}</span><span>{p.creator_name || '—'}</span></div>
                <div className="row-between"><span className="text-2">{t('ဖန်တီးရက်')}</span><span>{fmtDate(p.created_at)}</span></div>
                <div className="row-between"><span className="text-2">{t('Data သွင်းသည့်နေ့')}</span><span>{fmtDate(p.entry_date)}</span></div>
                <div className="row-between"><span className="text-2">Last Update</span>
                  <span className="bold" title={fmtDateTime(p.updated_at)} style={{ textAlign: 'right' }}>
                    {timeAgo(p.updated_at)}
                  </span>
                </div>
                <a className="btn btn-outline btn-sm" target="_blank" rel="noreferrer"
                  href={p.google_map_url || (p.latitude && p.longitude ? `https://www.google.com/maps?q=${p.latitude},${p.longitude}` : 'https://www.google.com/maps')}>
                  <IconLink /> {t('Google Maps တွင်ကြည့်ရန်')}
                </a>
              </div>
            </div>
          </div>
        </div>
      )}

      {tab === 'media' && (
        <div>
          <div className="card card-pad mb-4">
            <div className="card-title">{t('မီဒီယာ အသစ် တင်ရန်')}</div>
            <MediaUploader url={`/api/media/property/${id}`} onUploaded={load} />
          </div>

          {photos.length > 0 && (
            <div className="mb-4">
              <div className="card-title"><IconPhoto /> {t('ဓာတ်ပုံများ')} ({photos.length})</div>
              <div className="hint mb-3">{t('💡 စာရင်း/ကတ်များတွင် ပြလိုသည့်ပုံကို ရွေးရန်')} "{t('မူလပုံ သတ်မှတ်ရန်')}" {t('ကိုနှိပ်ပါ — ပုံမသတ်မှတ်ပါက ပထမပုံကို ပြမည်')}</div>
              <div className="gallery">
                {photos.map((m, k) => (
                  <div key={m.id} role="button" tabIndex={0} className={`gallery-item ${m.is_cover ? 'is-cover' : ''}`} onClick={() => setLbIndex(k)} onKeyDown={openOnKey(() => setLbIndex(k))} aria-label={m.caption || m.original_name || `${t('ဓာတ်ပုံ')} ${k + 1}`}>
                    <ImgFallback src={fileUrl(m)} alt={m.caption || m.original_name} fallbackClass="gallery-item-fb" />
                    <span className="g-zoom" title={t('ချဲ့ကြည့်ရန်')}>🔍</span>
                    {m.is_cover && <span className="cover-badge">★ {t('မူလပုံ')}</span>}
                    <div className="g-overlay">
                      <span className="text-xs" style={{ color: '#fff' }}>{m.caption}</span>
                      <div className="row" style={{ gap: 4, marginLeft: 'auto' }}>
                        {/* aria-label ထည့်ထားသည် — button ထဲတွင် emoji သာပါသဖြင့် screen reader က
                            "⭐" ဟုသာ ဖတ်မည် · ဖုန်း/Touch တွင် title tooltip လည်း မပေါ်ပါ */}
                        {m.is_cover && (
                          <button className="del cover-pos-btn" title={t('မူလပုံ ပြသပုံ ချိန်ညှိရန်')} aria-label={t('မူလပုံ ပြသပုံ ချိန်ညှိရန်')}
                            onClick={(e) => { e.stopPropagation(); setCoverPosFor(m); }}>🎯</button>
                        )}
                        {!m.is_cover && (
                          <button className="del cover-btn" title={t('မူလပုံ သတ်မှတ်ရန်')} aria-label={t('မူလပုံ သတ်မှတ်ရန်')}
                            onClick={(e) => { e.stopPropagation(); setCover(m); }}>⭐</button>
                        )}
                        <button className="del" title={t('ဖျက်ရန်')} aria-label={t('ဖျက်ရန်')} onClick={(e) => { e.stopPropagation(); delMedia(m); }}>🗑</button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
          {videos.length > 0 && (
            <div className="mb-4">
              <div className="card-title"><IconVideo /> {t('ဗီဒီယိုများ')} ({videos.length})</div>
              <div className="gallery">
                {videos.map((m, k) => (
                  <div key={m.id} role="button" tabIndex={0} className="gallery-item gallery-item-video" onClick={() => setLbIndex(photos.length + k)} onKeyDown={openOnKey(() => setLbIndex(photos.length + k))} aria-label={m.original_name || t('ဗီဒီယို')}>
                    <video src={fileUrl(m)} muted preload="metadata" className="gallery-video-thumb" />
                    <span className="g-video"><i>▶</i></span>
                    <div className="g-overlay"><button className="del" aria-label={t('ဖျက်ရန်')} onClick={(e) => { e.stopPropagation(); delMedia(m); }}>🗑</button></div>
                  </div>
                ))}
              </div>
            </div>
          )}
          {docs.length > 0 && (
            <div>
              <div className="card-title"><IconDoc /> {t('စာရွက်စာတမ်းများ')} ({docs.length})</div>
              <div className="doc-list">                  {docs.map((m, k) => {
                    const dm = docMeta(m.original_name);
                    return (
                      <div key={m.id} role="button" tabIndex={0} className="doc-item" onClick={() => setLbIndex(photos.length + videos.length + k)} onKeyDown={openOnKey(() => setLbIndex(photos.length + videos.length + k))} aria-label={m.original_name}>
                        <span className="doc-ic" style={{ background: dm.color + '1a', color: dm.color }}>{dm.icon}</span>
                      <div className="flex-1" style={{ minWidth: 0 }}>
                        <div className="text-sm bold ellipsis">{m.original_name}</div>
                        <div className="text-xs muted">{dm.ext.toUpperCase()} {t('ဖိုင်')}</div>
                      </div>
                      <span className="g-zoom small" title={t('ကြည့်ရန်')}>👁</span>
                      <button className="doc-dl" title={t('ဒေါင်းလုဒ်')} onClick={(e) => { e.stopPropagation(); docDl(m); }}>⬇</button>
                      <button className="icon-btn danger" aria-label={t('ဖျက်ရန်')} title={t('ဖျက်ရန်')} onClick={(e) => { e.stopPropagation(); delMedia(m); }}>🗑</button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {tab === 'map' && (
        <div style={{ position: 'relative' }}>
          <Suspense fallback={<SkMap h={520} />}>
            <MapDrawer polygon={p.polygon} latlng={p.latitude && p.longitude ? [Number(p.latitude), Number(p.longitude)] : null} readOnly height={520} showToolbar={false} searchable={false} priceText={priceText(p)} />
          </Suspense>
          {!(p.polygon || (p.latitude && p.longitude)) && (
            <div className="map-empty-hint">
              <div className="bold">{t('🗺️ ဤအိမ်ခြံမြေအတွက် မြေပုံဒေတာ မထည့်ရသေးပါ')}</div>
              <p className="text-sm muted" style={{ margin: '4px 0 10px' }}>{t('ပြင်ရန် မှ ခြံကွက်ဆွဲပါက ဧရိယာကို အလိုအလျောက် တွက်ပေးမည်')}</p>
              <Link to={`/app/properties/${id}/edit`} className="btn btn-primary btn-sm"><IconEdit /> {t('ပြင်ရန်')}</Link>
            </div>
          )}
        </div>
      )}

      {tab === 'history' && (
        <div className="card card-pad">
          <div className="card-title">{t('အချက်အလက် ပြောင်းလဲမှုမှတ်တမ်း')}</div>
          {!data.history.length && <div className="empty">{t('ပြောင်းလဲမှု မရှိသေးပါ')}</div>}
          <div className="timeline tl-cards">
            {data.history.map((h) => (
              <div key={h.id} className="tl-item">
                <div className="row-between">
                  <span className="tl-field">{FIELD_LABELS[h.field] || h.field}</span>
                  <span className="tl-time">{fmtDateTime(h.changed_at)}</span>
                </div>
                <div className="tl-change">
                  <span className="tl-old">{formatVal(h.field, h.old_value)}</span>
                  <span>→</span>
                  <span className="tl-new">{formatVal(h.field, h.new_value)}</span>
                </div>
                <div className="tl-user">{h.username}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'transactions' && (
        <div>
          <div className="row-between mb-4">
            <div className="muted text-sm">{t('ဤ အိမ်ခြံမြေကို ရောင်း/ငှားခဲ့သည့် မှတ်တမ်းအားလုံး — တစ်အိမ်တည်းကို အကြိမ်များစွာ ရောင်းဝယ်လျှင်လည်း အားလုံးထည့်နိုင်သည်')}</div>
            {canTxCreate && <button className="btn btn-primary" onClick={openTxModal}><IconPlus /> {t('ရောင်း/ငှားမှု ထည့်ရန်')}</button>}
          </div>
          <div className="table-wrap">
            <div className="table-scroll">
              <table className="data-table">
                <ResizeCols n={8} colWidths={colWidths} />
                <thead><tr>
                  <th style={{ minWidth: colWidths[0] }}>#<ResizeHandle idx={0} onResize={startResize} /></th>
                  <th style={{ minWidth: colWidths[1] }}>{t('အမျိုးအစား')}<ResizeHandle idx={1} onResize={startResize} /></th>
                  <th style={{ minWidth: colWidths[2] }}>Client<ResizeHandle idx={2} onResize={startResize} /></th>
                  <th style={{ minWidth: colWidths[3] }}>{t('ပမာဏ')}<ResizeHandle idx={3} onResize={startResize} /></th>
                  <th style={{ minWidth: colWidths[4] }}>{t('ကော်မရှင်')}<ResizeHandle idx={4} onResize={startResize} /></th>
                  <th style={{ minWidth: colWidths[5] }}>{t('နေ့စွဲ')}<ResizeHandle idx={5} onResize={startResize} /></th>
                  <th style={{ minWidth: colWidths[6] }}>{t('အခြေအနေ')}<ResizeHandle idx={6} onResize={startResize} /></th>
                  <th style={{ minWidth: colWidths[7] }}>{t('မှတ်စု')}<ResizeHandle idx={7} onResize={startResize} /></th>
                </tr></thead>
                <tbody>
                  {/* 🧾 Row ကို နှစ်ချက်နှိပ်လျှင် အသေးစိတ် (Transactions page ၏ row click နှင့် တူတူ modal) —
                      transactions.view ရှိသူသာ (မရှိလျှင် server 403 ဖြစ်သဖြင့် နှိပ်လို့ မရစေရ) */}
                  {data.transactions.map((tx, i) => (
                    <tr key={tx.id} className={canTxView ? 'clickable' : undefined}
                      onDoubleClick={canTxView ? () => openTxDetail(tx) : undefined}
                      title={canTxView ? t('Row ကို နှစ်ချက်နှိပ်ပါ — အသေးစိတ် ကြည့်ရန်') : undefined}>
                      <td className="muted">{i + 1}</td>
                      <td><span className={`badge badge-${tx.kind}`}>{tx.kind === 'sale' ? t('ရောင်း') : t('ငှား')}</span></td>
                      <td>{tx.client_name || '—'}</td>
                      <td className="bold">{fmtNum(tx.price, tx.currency)}</td>
                      <td>{fmtNum(tx.commission, tx.currency)}</td>
                      <td>{fmtDate(tx.deal_date)}</td>
                      <td><span className={`badge badge-${tx.status}`}>{STATUS_LABELS[tx.status] || tx.status}</span></td>
                      <td className="text-sm muted" style={{ maxWidth: 200 }}>{tx.notes}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <TableMoreHint />
            </div>
            {/* 🧾 Row ကို နှစ်ချက်နှိပ်လျှင် အသေးစိတ် (tooltip နှင့် တူတူ) — ရှာမတွေ့မှာ မဟုတ်စေရ */}
            {!!data.transactions.length && canTxView && (
              <div className="muted text-xs" style={{ marginTop: 8 }}>💡 {t('Row ကို နှစ်ချက်နှိပ်ပါ — အသေးစိတ် ကြည့်ရန်')}</div>
            )}
            {!data.transactions.length && <div className="empty">{t('ရောင်း/ငှားမှု မရှိသေးပါ')}</div>}
          </div>
        </div>
      )}

      {tab === 'ads' && (
        <div>
          <div className="row-between mb-4">
            <div className="muted text-sm">{t('ဤအိမ်ခြံမြေအတွက် Online ကြော်ငြာများနှင့် ဈေးနှုန်းပြောင်းလဲမှုမှတ်တမ်း — ရက်စွဲအလိုက် ဈေးနှုန်းသမိုင်း ကြည့်ရှုနိုင်သည်')}</div>
            <button className="btn btn-primary" onClick={openAdForm}><IconPlus /> {t('ကြော်ငြာ ထည့်ရန်')}</button>
          </div>

          {showAdForm && (
            <form className="card card-pad mb-4" onSubmit={submitAd} style={{ borderColor: 'var(--brand, #059669)' }}>
              <div className="card-title" style={{ marginBottom: 10 }}>{editingAdId ? t('✏️ ကြော်ငြာ ပြင်ရန်') : t('➕ ကြော်ငြာ မှတ်တမ်း အသစ်')}</div>
              <div className="grid grid-3">
                <div className="field"><label>{t('ကြော်ငြာ ID')}</label><input className="input mono" value={adForm.ad_id} onChange={(e) => setAdForm({ ...adForm, ad_id: e.target.value })} placeholder="iMyanmar-12345" /></div>
                <div className="field"><label>Website</label><input className="input" value={adForm.ad_website} onChange={(e) => setAdForm({ ...adForm, ad_website: e.target.value })} placeholder="iMyanmarHouse.com" /></div>
                <div className="field"><label>{t('ကြော်ငြာတင်သည့်ရက်')}</label><input className="input" type="date" value={adForm.ad_date} onChange={(e) => setAdForm({ ...adForm, ad_date: e.target.value })} /></div>
                <div className="field"><label>{t('အကျိုးဆောင်')}</label><input className="input" value={adForm.agent_name} onChange={(e) => setAdForm({ ...adForm, agent_name: e.target.value })} /></div>
                <div className="field"><label>{t('ဖုန်း')}</label><input className="input" value={adForm.agent_phone} onChange={(e) => setAdForm({ ...adForm, agent_phone: e.target.value })} /></div>
                <div className="field"><label>{t('ကြော်ငြာဈေး')}</label><input className="input" type="number" value={adForm.price} onChange={(e) => setAdForm({ ...adForm, price: e.target.value })} /></div>
                <div className="field"><label>{t('ငွေကြေး')}</label>
                  <SearchableSelect options={['MMK', 'USD', 'THB', 'SGD']} value={adForm.currency} onChange={(v) => setAdForm({ ...adForm, currency: v })} placeholder={t('ငွေကြေး')} />
                </div>
                <div className="field" style={{ gridColumn: 'span 2' }}><label>{t('မှတ်စု')}</label><input className="input" value={adForm.note} onChange={(e) => setAdForm({ ...adForm, note: e.target.value })} placeholder={t('ကြော်ငြာ အကြောင်း မှတ်စု (မဖြစ်မနေ မလို)')} /></div>
              </div>
              <div className="row" style={{ gap: 8, marginTop: 4 }}>
                <button type="submit" className="btn btn-primary" disabled={adBusy}>{adBusy ? t('သိမ်းနေသည်…') : t('💾 သိမ်းမည်')}</button>
                <button type="button" className="btn btn-outline" onClick={() => { setShowAdForm(false); setEditingAdId(null); }}>{t('မလုပ်တော့ပါ')}</button>
              </div>
              <div className="hint" style={{ marginTop: 8 }}>{t('💡 ကြော်ငြာ ID/website/အကျိုးဆောင် တူသော ကြော်ငြာဟောင်း ရှိပါက အလိုအလျောက် အစားထိုးပြီး ဈေးနှုန်းသမိုင်းတွင် မှတ်တမ်းသစ် ပေါ်မည်')}</div>
            </form>
          )}

          <AdPerformancePanel id={id} />

          <div className="card card-pad">
            <div className="card-title">{t('📈 ဈေးနှုန်းသမိုင်း (ရက်စွဲအလိုက်)')}</div>
            {!priceEntries.length && <div className="empty">{t('ကြော်ငြာ/ဈေးနှုန်းမှတ်တမ်း မရှိသေးပါ')} — "{t('ကြော်ငြာ ထည့်ရန်')}" {t('မှ စတင်နိုင်သည်')}</div>}
            <div className="timeline tl-cards">
              {priceEntries.map((en) => en.kind === 'ad' ? (
                <div key={en.id} className={`tl-item ${en.status === 'superseded' ? 'tl-dim' : ''}`}>
                  <div className="row-between">
                    <span className="tl-field">{en.ad_date ? fmtDate(en.ad_date) : t('ရက်မသတ်မှတ်ရ')}</span>
                    <span className="tl-time">{en.status === 'superseded' ? t('⏪ အစားထိုးပြီး') : t('📡 ကြော်ငြာ')}</span>
                  </div>
                  <div className="tl-change">
                    <span className="tl-new bold">{en.price != null ? fmtNum(en.price, en.currency) : t('ဈေးမဖော်ပြ')}</span>
                    {en.note && <span className="muted text-xs" style={{ marginLeft: 8 }}>{en.note}</span>}
                  </div>
                  <div className="row-between">
                    <div className="tl-user">{en.agent_name || '—'} {en.ad_website ? `· ${en.ad_website}` : ''} {en.ad_id ? `· ${en.ad_id}` : ''}</div>
                    <div className="row" style={{ gap: 6 }}>
                      <button className="icon-btn" aria-label={t('ပြင်ရန်')} title={t('ပြင်ရန်')} onClick={() => startEditAd(en)}><IconEdit /></button>
                      <button className="icon-btn danger" aria-label={t('ဖျက်ရန်')} title={t('ဖျက်ရန်')} onClick={() => delAd(en)}><IconTrash /></button>
                    </div>
                  </div>
                </div>
              ) : (
                <div key={en.id} className="tl-item">
                  <div className="row-between">
                    <span className="tl-field">{t('🔄 ဈေးနှုန်း ပြောင်းလဲမှု')}</span>
                    <span className="tl-time">{fmtDateTime(en.changed_at)}</span>
                  </div>
                  <div className="tl-change">
                    <span className="tl-old">{en.old_price != null ? fmtNum(en.old_price, p.currency) : '(empty)'}</span>
                    <span>→</span>
                    <span className="tl-new">{en.new_price != null ? fmtNum(en.new_price, p.currency) : '(empty)'}</span>
                  </div>
                  <div className="tl-user">{en.username}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      <AddTransactionModal open={showTx} onClose={() => setShowTx(false)} property={p} clients={clients} setClients={setClients} onSaved={() => { setShowTx(false); setTab('transactions'); load(); }} onChanged={load} />
      {/* 🧾 row double-click → အသေးစိတ် modal (Transactions page နှင့် တူတူ component) */}
      <TransactionDetailModal detail={txDetail} onClose={() => setTxDetail(null)} onChanged={refreshTxDetail} />
      <AddFollowUpModal open={showFollow} onClose={() => setShowFollow(false)} property={p} clients={clients} setClients={setClients} onSaved={() => { setShowFollow(false); load(); }} />

      {/* Lightbox */}
      {lbIndex !== null && mediaItems.length > 0 && (
        <Lightbox items={mediaItems} index={lbIndex} onClose={() => setLbIndex(null)} />
      )}

      {/* မူလပုံ ပြသပုံ (focal point) ချိန်ညှိရန် */}
      <CoverPosModal open={!!coverPosFor} media={coverPosFor} onClose={() => setCoverPosFor(null)} onSaved={load} />
    </div>
  );
}

// field name → human-readable label
const FIELD_LABELS = {
  is_active: 'Website ပေါ်ပြ', code: 'ကုဒ်', title: 'ခေါင်းစဉ်', type: 'အမျိုးအစား',
  status: 'အခြေအနေ', purpose: 'ရည်ရွယ်ချက်', price: 'ဈေးနှုန်း', rent_price: 'ငှားဈေး',
  currency: 'ငွေကြေး', township: 'မြို့နယ်', region: 'တိုင်း/ဒေသ',
  ward_village: 'ရပ်ကွက်', address: 'လိပ်စာ', description: 'ဖော်ပြချက်',
  bedrooms: 'အိပ်ခန်း', bathrooms: 'ရေချိုးခန်း', floors: 'အထပ်', facing: 'မျက်နှာမူ',
  land_type: 'မြေအမျိုးအစား', doc_type: 'စာရွက်စာတမ်း', area_value: 'ဧရိယာ',
  owner_name: 'ပိုင်ရှင်', agent_name: 'အကျိုးဆောင်', polygon_area_acres: 'မြေပုံဧရိယာ',
};

function formatVal(field, v) {
  if (v === null || v === undefined || v === '') return '(empty)';
  if (typeof v === 'boolean' || v === 'true' || v === 'false') {
    const b = v === true || v === 'true';
    return b ? '✅ ဖွင့်ထား' : '❌ ပိတ်ထား';
  }
  if (typeof v === 'object') {
    if (field === 'polygon') return 'မြေပုံခြံကွက် ပြောင်းလဲခဲ့';
    if (field === 'features' && !Array.isArray(v)) return Object.entries(v).filter(([, x]) => x).map(([k]) => k).join(', ') || '(none)';
    if (field === 'tags' && Array.isArray(v)) return v.join(', ');
    return JSON.stringify(v);
  }
  if (field === 'price' || field === 'rent_price') return Number(v).toLocaleString();
  return String(v);
}

function AddTransactionModal({ open, onClose, property, clients, setClients, onSaved, onChanged }) {
  const { toast } = useToast();
  const { t: tr } = useLang();
  const { settings } = useSettings() || {};
  const [form, setForm] = useState({ kind: 'sale', client_id: '', price: property?.price ?? '', currency: 'MMK', commission: '', commission_pct: '', deal_date: new Date().toISOString().slice(0, 10), status: 'completed', notes: '' });
  const [priceUnit, setPriceUnit] = useState('lakh'); // သိန်း (lakh) / ကျပ် (kyat) — MMK အတွက် ရွေးရန်
  // ဆက်တင် money_unit ကို လိုက် (ဖောင်ဖွင့်ချိန် ပမာဏများ၏ ယူနစ် မူလတန်ဖိုး)
  const defUnit = settings?.money_unit === 'kyat' ? 'kyat' : 'lakh';
  const [busy, setBusy] = useState(false);
  // 🧾 မှတ်တမ်း သိမ်းပြီးမှ ရသည့် id — ရောင်းငှားမှု လုပ်လိုက်တုန်း ဓာတ်ပုံ/ဗီဒီယို/စာချုပ်
  // တွဲနိုင်ရန် (id မရှိဘဲ `/api/media/transaction/<id>` သို့ တင်၍ မရပါ — ပြဿနာ 2026-10-01)
  const [txId, setTxId] = useState(null);
  const [media, setMedia] = useState([]);
  const [showClientForm, setShowClientForm] = useState(false);
  const [clientForm, setClientForm] = useState({ name: '', phone: '', type: 'buyer' });
  const [clientBusy, setClientBusy] = useState(false);

  // ဖောင့် ပြန်ဖွင့်တိုင်း ယခင် မှတ်တမ်း၏ မီဒီယာ မကပ်ကျန်စေရ
  useEffect(() => { if (open) { setTxId(null); setMedia([]); } }, [open]);

  const loadMedia = useCallback(async (id) => {
    if (!id) { setMedia([]); return; }
    try { const r = await api.get(`/api/transactions/${id}`); setMedia(r.media || []); }
    catch { setMedia([]); }
  }, []);

  useEffect(() => {
    if (open && property) setForm((f) => ({ ...f, price: property.price ?? '', kind: property.purpose === 'rent' ? 'rent' : 'sale' }));
  }, [open, property]);

  const openClientForm = () => {
    setClientForm({ name: '', phone: '', type: 'buyer' });
    setShowClientForm(true);
  };

  const submitClient = async (e) => {
    e.preventDefault();
    if (!clientForm.name.trim()) { toast(tr('Client အမည် ထည့်ပါ'), 'warning'); return; }
    setClientBusy(true);
    try {
      const res = await api.post('/api/clients', clientForm);
      const newClient = res.client;
      setClients((prev) => [...prev, newClient]);
      setForm((f) => ({ ...f, client_id: String(newClient.id) }));
      setShowClientForm(false);
      toast(tr('Client အသစ် ထည့်ပြီးပါပြီ'));
    } catch (e) { toast(e.message, 'error'); } finally { setClientBusy(false); }
  };

  const submit = async (e) => {
    e.preventDefault();
    if (!form.client_id) { toast(tr('Client ရွေးပါ'), 'warning'); return; }
    setBusy(true);
    try {
      // 🧾 သိမ်းပြီးသည့်နှင့် ဖောင့်ကို မပိတ်ဘဲ မီဒီယာ တွဲရန် အခွင့်အရေး ပေးသည်
      // (ယခင်: ချက်ချင်း ပိတ်သဖြင့် ရောင်းငှားမှု လုပ်လိုက်တုန်း ဖိုင် တွဲလို့ မရခဲ့ပါ)
      if (txId) {
        await api.put(`/api/transactions/${txId}`, { ...form, property_id: property.id });
        toast(tr('ရောင်း/ငှားမှု မှတ်တမ်း ပြင်ဆင်ပြီးပါပြီ'));
        onSaved();
      } else {
        const res = await api.post('/api/transactions', { ...form, property_id: property.id });
        setTxId(res.transaction?.id || res.id || null);
        setMedia([]);
        toast(tr('မှတ်တမ်းသစ် ထည့်ပြီးပါပြီ — ဓာတ်ပုံ · ဗီဒီယို · စာချုပ်/စာရွက်စာတမ်း တွဲနိုင်ပါသည်'));
        onChanged?.();
      }
    } catch (err) { toast(err.message, 'error'); } finally { setBusy(false); }
  };

  return (
    <>
    <Modal open={open} onClose={onClose} title={`${property?.code} — ${tr('ရောင်း/ငှားမှု ထည့်ရန်')}`} footer={<div className="row"><button className="btn btn-ghost" onClick={onClose}>{tr('ပိတ်မည်')}</button><button className="btn btn-primary" onClick={submit} disabled={busy}>{tr('သိမ်းမည်')}</button></div>}>
      <form onSubmit={submit}>
        <div className="grid grid-2">
          <div className="field"><label>{tr('အမျိုးအစား')}</label>
            <SearchableSelect options={[{ value: 'sale', label: tr('ရောင်းချမှု') }, { value: 'rent', label: tr('ငှားရမ်းမှု') }]} value={form.kind} onChange={(v) => setForm({ ...form, kind: v })} placeholder={tr('အမျိုးအစား')} />
          </div>
          <div className="field"><label>Client *</label>
            <SearchableSelect options={clients.map((c) => ({ value: String(c.id), label: `${c.name} (${CLIENT_TYPE_LABELS[c.type]})` }))} value={form.client_id} onChange={(v) => setForm({ ...form, client_id: v })} emptyLabel={tr('— ရွေးပါ —')} placeholder="Client"
              addLabel={tr('➕ Client အသစ်')} onAdd={openClientForm} />
          </div>
          <div className="field"><label>{tr('ပမာဏ')}</label>
            <div className="row" style={{ gap: 8 }}>
              <MoneyInput value={(() => { const k = form.price; if (k === '' || k === null || k === undefined) return ''; const n = Number(k); if (isNaN(n)) return ''; return String((form.currency === 'MMK' ? priceUnit : 'kyat') === 'lakh' ? n / 100000 : n); })()}
                onChange={(d) => { const v = d === '' ? '' : parseFloat(d); const unit = form.currency === 'MMK' ? priceUnit : 'kyat'; const kyat = v === '' || isNaN(v) ? '' : unit === 'lakh' ? v * 100000 : v; setForm((f) => ({ ...f, price: kyat })); }}
                placeholder={form.currency === 'MMK' ? (priceUnit === 'lakh' ? tr('ဥပမာ 1500') : tr('ဥပမာ 150000000')) : tr('ဥပမာ 50000')} />
              {form.currency === 'MMK' ? (
                <SearchableSelect style={{ width: 130 }} options={[{ value: 'lakh', label: tr('သိန်း') }, { value: 'kyat', label: tr('ကျပ်') }]}
                  value={priceUnit} onChange={(v) => setPriceUnit(v)} placeholder={tr('ယူနစ်')} />
              ) : (
                <span className="price-unit-tag">{form.currency}</span>
              )}
            </div>
            {form.currency === 'MMK' && form.price !== '' && form.price != null && !isNaN(Number(form.price)) && (
              <div className="hint">= MMK {Number(form.price).toLocaleString()} {priceUnit === 'lakh' ? `(${(Number(form.price) / 100000).toLocaleString(undefined, { maximumFractionDigits: 2 })} ${tr('သိန်း')})` : ''}</div>
            )}
          </div>
          <div className="field"><label>{tr('ငွေကြေး')}</label><SearchableSelect options={['MMK', 'USD', 'THB', 'SGD']} value={form.currency} onChange={(v) => setForm({ ...form, currency: v })} placeholder={tr('ငွေကြေး')} /></div>
          {/* ကော်မရှင် — ပမာဏ (ကျပ်/သိန်း ရွေး) + % (နှစ်လမ်းသွား အလိုအလျောက် ချိန်) */}
          <CommissionFields
            price={form.price}
            currency={form.currency}
            commission={form.commission}
            commissionPct={form.commission_pct}
            defaultUnit={defUnit}
            onChange={(patch) => setForm((f) => ({ ...f, ...patch }))} />
          <div className="field"><label>{tr('ရက်')}</label><input className="input" type="date" value={form.deal_date} onChange={(e) => setForm({ ...form, deal_date: e.target.value })} /></div>
          <div className="field"><label>{tr('အခြေအနေ')}</label>
            <SearchableSelect options={[{ value: 'pending', label: tr('လုပ်ဆောင်ဆဲ') }, { value: 'completed', label: tr('ပြီးစီး') }, { value: 'cancelled', label: tr('ပယ်ဖျက်') }]} value={form.status} onChange={(v) => setForm({ ...form, status: v })} placeholder={tr('အခြေအနေ')} />
          </div>
        </div>
        <div className="field"><label>{tr('မှတ်စု')}</label><textarea className="textarea" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder={tr('ဥပမာ — ပထမအကြိမ် ရောင်းချမှု')} /></div>
      </form>
      {/* 🧾 ရောင်း/ငှားမှု လုပ်လိုက်တုန်း ဓာတ်ပုံ/ဗီဒီယို/စာချုပ် တွဲရန် — မှတ်တမ်း သိမ်းပြီးသည့်နှင့်
          ဤနေရာတွင် uploader ပေါ်လာသည် (id မရှိသေးလျှင် သိမ်းရန် သတိပေးစာ သာ ပြသည်) */}
      <div style={{ marginTop: 16 }}>
        <TransactionMediaPanel transactionId={txId} media={media} onChanged={() => { loadMedia(txId); onChanged?.(); }} />
      </div>
    </Modal>

    {/* Client အသစ် Form Modal */}
    <Modal open={showClientForm} onClose={() => setShowClientForm(false)} title={tr('➕ Client အသစ် ထည့်ရန်')} footer={<div className="row"><button className="btn btn-ghost" onClick={() => setShowClientForm(false)}>{tr('ပိတ်မည်')}</button><button className="btn btn-primary" onClick={submitClient} disabled={clientBusy}>{tr('သိမ်းမည်')}</button></div>}>
      <form onSubmit={submitClient}>
        <div className="grid grid-2">
          <div className="field"><label>{tr('အမည်')} *</label><input className="input" value={clientForm.name} onChange={(e) => setClientForm({ ...clientForm, name: e.target.value })} placeholder={tr('Client အမည်')} autoFocus /></div>
          <div className="field"><label>{tr('ဖုန်း')}</label><input className="input" value={clientForm.phone} onChange={(e) => setClientForm({ ...clientForm, phone: e.target.value })} placeholder="09-..." /></div>
          <div className="field"><label>{tr('အမျိုးအစား')}</label>
            <SearchableSelect options={[{ value: 'buyer', label: tr('ဝယ်သူ') }, { value: 'renter', label: tr('ငှားသူ') }, { value: 'both', label: tr('နှစ်မျိုးလုံး') }]} value={clientForm.type} onChange={(v) => setClientForm({ ...clientForm, type: v })} />
          </div>
        </div>
      </form>
    </Modal>
    </>
  );
}

function AddFollowUpModal({ open, onClose, property, clients, setClients, onSaved }) {
  const { toast } = useToast();
  const { t: tr } = useLang();
  const { user } = useAuth();
  const [form, setForm] = useState({ client_id: '', title: 'Follow up', due_date: new Date().toISOString().slice(0, 10), notes: '', assigned_to: user?.id ?? '' });
  const [assignees, setAssignees] = useState([]);
  useEffect(() => {
    api.get('/api/clients/assignees').then((r) => setAssignees(r.items || [])).catch(() => {});
  }, []);
  const submit = async () => {
    if (!form.client_id) { toast(tr('Client ရွေးပါ'), 'warning'); return; }
    try {
      await api.post('/api/clients/follow-ups', { ...form, property_id: property.id });
      toast(tr('Follow-up ထည့်ပြီးပါပြီ'));
      onSaved();
    } catch (e) { toast(e.message, 'error'); }
  };
  const addClient = async (name) => {
    try {
      const res = await api.post('/api/clients', { name });
      const newClient = res.client;
      setClients((prev) => [...prev, newClient]);
      setForm((f) => ({ ...f, client_id: String(newClient.id) }));
      toast(tr('Client အသစ် ထည့်ပြီးပါပြီ'));
    } catch (e) { toast(e.message, 'error'); }
  };
  return (
    <Modal open={open} onClose={onClose} title={tr('Follow-up အသစ်')} footer={<div className="row"><button className="btn btn-ghost" onClick={onClose}>{tr('ပိတ်မည်')}</button><button className="btn btn-primary" onClick={submit}>{tr('သိမ်းမည်')}</button></div>}>
      <div className="field"><label>Client</label>
        <SearchableSelect options={clients.map((c) => ({ value: String(c.id), label: c.name }))} value={form.client_id} onChange={(v) => setForm({ ...form, client_id: v })} emptyLabel={tr('— ရွေးပါ —')} placeholder="Client"
          addLabel={tr('➕ Client အသစ်')} onAdd={addClient} />
      </div>
      <div className="field"><label>{tr('ခေါင်းစဉ်')}</label><input className="input" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></div>
      <div className="field"><label>{tr('ရက်')}</label><input className="input" type="date" value={form.due_date} onChange={(e) => setForm({ ...form, due_date: e.target.value })} /></div>
      <div className="field"><label>{tr('တာဝန်ယူမည့်သူ')} <span className="text-xs muted">({tr('မရွေးပါက မိမိကိုယ်တိုင်')})</span></label>
        <SearchableSelect options={assignees.map((u) => ({ value: String(u.id), label: u.full_name || u.username }))} value={form.assigned_to} onChange={(v) => setForm({ ...form, assigned_to: v })} emptyLabel={`(${tr('မရွေးပါ')})`} placeholder={tr('တာဝန်ယူမည့်သူ')} />
      </div>
      <div className="field"><label>{tr('မှတ်စု')}</label><textarea className="textarea" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></div>
    </Modal>
  );
}
