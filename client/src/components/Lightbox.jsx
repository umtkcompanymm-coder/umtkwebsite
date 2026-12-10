import { useEffect, useRef, useState } from 'react';
import ImgFallback from './ImgFallback.jsx';
import { thumbUrl, getDocUrl } from '../api.js';
import { useLang } from '../context/LangContext.jsx';
import { useSettings } from '../context/SettingsContext.jsx';
import { docMeta, PREVIEWABLE_DOCS } from './Labels.jsx';

const fileUrl = (m) => m?.url || (m?.kind && m?.filename ? `/uploads/${m.kind}/${m.filename}` : '');
// 🔐 F-07 — document ဖိုင်များသည် public static မှ မရတော့ပါ — **signed URL** (၅ မိနစ် သက်တမ်း)
// ရယူ၍ iframe preview / download လုပ်ရမည် (login+ownership စစ်ပြီးမှ server က URL ပေးသည်)။
// table ကို မသိရသောကြောင့် sign သည် property_media ဖြင့် ပြုလုပ်သည် — property doc မဟုတ်ပါက 404 →
// ခလုတ် နှိပ်သူက error toast မြင်ရမည် (Lightbox က admin/public property page များတွင် သာ အသုံးဝင်)
const openSignedDoc = async (m, download) => {
  try {
    const url = await getDocUrl('property_media', m?.id);
    if (url) {
      if (download) {
        const a = document.createElement('a');
        a.href = url;
        a.download = m?.original_name || '';
        document.body.appendChild(a);
        a.click();
        a.remove();
      } else window.open(url, '_blank');
    }
  } catch { /* 404/401 — ခွင့်ပြုချက်မရှိ */ }
};
// Photo download — contact strip on-the-fly
const downloadUrl = (m) => (m?.kind === 'photo' && m?.filename) ? `/api/public/download-photo/${m.filename}` : fileUrl(m);

// Lightbox အတွင်းရှိ Tab လည်နိုင်သော element များ (focus trap အတွက်)
const FOCUSABLE = 'a[href], button:not([disabled]), video, iframe, input, select, textarea, [tabindex]:not([tabindex="-1"])';

export default function Lightbox({ items, index = 0, onClose }) {
  const { t } = useLang();
  const { settings } = useSettings() || {};
  const s = settings || {};
  // Company Logo overlay — ပုံပြချိန် ထောင့်မှာ (photo_watermark ဖွင့်ထားမှ) — download က server မှာ ရိုက်သည်
  const wmOn = String(s.photo_watermark ?? '1') !== '0';
  const [i, setI] = useState(index);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [drag, setDrag] = useState(null);
  const iRef = useRef(index);
  const stageRef = useRef(null);
  const rootRef = useRef(null);
  const closeRef = useRef(null);
  const prevFocusRef = useRef(null);
  const n = items.length;

  const goTo = (idx) => { setI(((idx % n) + n) % n); setZoom(1); setPan({ x: 0, y: 0 }); };

  useEffect(() => { iRef.current = i; }, [i]);
  useEffect(() => { goTo(index); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [index]);

  // Mount: ပိတ်ခလုတ်ကို auto-focus + ပိတ်သည့်အခါ မူလနေရာသို့ ပြန်ပို့ရန် မှတ်ထား
  useEffect(() => {
    prevFocusRef.current = document.activeElement;
    const t = setTimeout(() => { closeRef.current?.focus(); }, 30);
    return () => { clearTimeout(t); prevFocusRef.current?.focus?.(); };
  }, []);

  // Keyboard — one-time listener, reads latest index from a ref (no re-attach churn)
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); onClose(); return; }
      if (e.key === 'Tab') {
        // Focus trap — Tab ကို lightbox အတွင်းမှာပဲ လည်စေသည်
        const root = rootRef.current;
        if (!root) return;
        const els = [...root.querySelectorAll(FOCUSABLE)].filter((el) => el.getClientRects().length > 0);
        if (!els.length) { e.preventDefault(); return; }
        const first = els[0];
        const last = els[els.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); return; }
        if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); return; }
        return;
      }
      if (e.key === 'ArrowLeft') goTo(iRef.current - 1);
      else if (e.key === 'ArrowRight') goTo(iRef.current + 1);
      else if (e.key === '+' || e.key === '=') setZoom((z) => Math.min(4, +(z + 0.25).toFixed(2)));
      else if (e.key === '-' || e.key === '_') setZoom((z) => Math.max(1, +(z - 0.25).toFixed(2)));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    /* eslint-disable-next-line react-hooks/exhaustive-deps */
  }, []);

  // Wheel zoom — native non-passive listener (React's onWheel is passive → preventDefault won't work)
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const onWheel = (e) => {
      e.preventDefault();
      setZoom((z) => Math.min(4, Math.max(1, +(z + (e.deltaY < 0 ? 0.1 : -0.1)).toFixed(2))));
    };
    stage.addEventListener('wheel', onWheel, { passive: false });
    return () => stage.removeEventListener('wheel', onWheel);
  }, []);

  // Body scroll lock while open
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, []);

  const onPointerDown = (e) => {
    if (zoom <= 1) return;
    e.preventDefault();
    setDrag({ x: e.clientX - pan.x, y: e.clientY - pan.y });
  };
  const onPointerMove = (e) => {
    if (!drag) return;
    setPan({ x: e.clientX - drag.x, y: e.clientY - drag.y });
  };
  const onPointerUp = () => setDrag(null);

  const item = items[i];
  const isPhoto = item?.kind === 'photo';
  const isVideo = item?.kind === 'video';
  const isDoc = item?.kind === 'document';
  const dm = isDoc ? docMeta(item?.original_name || item?.filename) : null;
  const canPreview = isDoc && dm && PREVIEWABLE_DOCS.has(dm.ext);
  // 🔐 F-07 — document preview URL သည် **signed URL** ဖြစ်ရမည် — mount/နှိပ်တိုင်း sign endpoint မှ
  // ၅ မိနစ် သက်တမ်း URL ရယူသည် (PDF iframe preview အတွက်)။ မရလျှင် fallback panel ပြမည်။
  const [docSrc, setDocSrc] = useState('');
  const [docErr, setDocErr] = useState(false);
  useEffect(() => {
    if (!isDoc) return;
    let alive = true;
    setDocSrc('');
    setDocErr(false);
    getDocUrl('property_media', item?.id)
      .then((u) => { if (alive) { if (u) setDocSrc(u); else setDocErr(true); } })
      .catch(() => { if (alive) setDocErr(true); });
    return () => { alive = false; };
  }, [isDoc, item?.id]);

  return (
    <div
      className="lb-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={t("မီဒီယာ ကြည့်ရှုရန်")}
      ref={rootRef}
      tabIndex={-1}
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerLeave={onPointerUp}
    >
      {/* Top bar */}
      <div className="lb-bar">
        <span className="lb-count">{i + 1} / {n}</span>
        {item?.original_name && <span className="lb-name" title={item.original_name}>{item.original_name}</span>}
        <button ref={closeRef} className="lb-btn" title={t("ပိတ်ရန် (Esc)")} aria-label={t("ပိတ်ရန်")} onClick={onClose}>✕</button>
      </div>

      {/* Stage */}
      <div className="lb-stage" ref={stageRef} onPointerDown={onPointerDown}>
        {isPhoto && (
          /* wrapper — wm-logo ကို photo ပေါ်တည့်တည့် ထောင့်မှာ ပြရန် (stage ထောင့်မှာ မဟုတ်ဘဲ) */
          <div style={{ position: 'relative', display: 'inline-flex' }}>
            {s.logo && wmOn && <img className="wm-logo tr" src={s.logo} alt="" aria-hidden="true" />}
            <ImgFallback
              src={fileUrl(item)}
              alt=""
              imgStyle={{
                maxWidth: '88vw', maxHeight: '72vh', borderRadius: 10,
                transform: `scale(${zoom}) translate(${pan.x / zoom}px, ${pan.y / zoom}px)`,
                transformOrigin: 'center', cursor: zoom > 1 ? 'grab' : 'default', transition: 'transform .1s linear',
              }}
              fallback="🏠"
              fallbackStyle={{ fontSize: 90, padding: 60 }}
            />
          </div>
        )}
        {isVideo && <video src={fileUrl(item)} controls autoPlay className="lb-video" />}
        {isDoc && (
          <div className="lb-doc" style={{ width: 'min(900px, 90vw)' }}>
            {docErr ? (
              <div className="lb-doc-fallback">
                <span style={{ fontSize: 64 }}>{dm?.icon || '📄'}</span>
                <div className="bold" style={{ marginTop: 10 }}>{item.original_name}</div>
                <div className="text-sm muted" style={{ marginTop: 4 }}>{t('ဤဖိုင်ကို ကြည့်ခွင့် မရှိပါ (သို့) ဖိုင် မရှိပါ')}</div>
              </div>
            ) : canPreview && docSrc ? (
              <iframe src={docSrc} title={item.original_name} className="lb-iframe" />
            ) : (
              <div className="lb-doc-fallback">
                <span style={{ fontSize: 64 }}>{dm?.icon || '📄'}</span>
                <div className="bold" style={{ marginTop: 10 }}>{item.original_name}</div>
                <div className="text-sm muted" style={{ marginTop: 4 }}>{docSrc ? t('ဤဖိုင်အမျိုးအစားကို မျက်နှာပြင်ပေါ်တွင် ကြည့်၍မရပါ — ဒေါင်းလုဒ်ဆွဲ၍ ကြည့်ပါ') : t('ဖိုင် ပြင်ဆင်နေပါသည်…')}</div>
                {docSrc && <button className="btn btn-primary mt-3" onClick={() => openSignedDoc(item, true)}>{t('⬇ ဒေါင်းလုဒ်')}</button>}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Controls */}
      <div className="lb-controls">
        {n > 1 && <button className="lb-btn lb-big" title={t("ရှေ့သို့ (←)")} aria-label={t("ရှေ့သို့ (←)")} onClick={() => goTo(i - 1)}>‹</button>}
        {isPhoto && (
          <div className="lb-zooms">
            <button className="lb-btn" title={t("ချုံ့ (–)")} aria-label={t("ချုံ့ (–)")} onClick={() => setZoom((z) => Math.max(1, +(z - 0.25).toFixed(2)))} disabled={zoom <= 1}>−</button>
            <button className="lb-btn lb-zoom-val" title={t("မူလအရွယ်သို့ (1:1)")} aria-label={t("မူလအရွယ်သို့ (1:1)")} onClick={() => { setZoom(1); setPan({ x: 0, y: 0 }); }}>{Math.round(zoom * 100)}%</button>
            <button className="lb-btn" title={t("ချဲ့ (+)")} aria-label={t("ချဲ့ (+)")} onClick={() => setZoom((z) => Math.min(4, +(z + 0.25).toFixed(2)))} disabled={zoom >= 4}>+</button>
          </div>
        )}
        {(isPhoto || (isDoc && !canPreview)) && (
          isDoc
            ? <button className="lb-btn" title={t("ဒေါင်းလုဒ်")} aria-label={t("ဒေါင်းလုဒ်")} onClick={() => openSignedDoc(item, true)}>⬇</button>
            : <a className="lb-btn" title={t("ဒေါင်းလုဒ်")} aria-label={t("ဒေါင်းလုဒ်")} href={downloadUrl(item)} download={isPhoto ? (item.original_name || item.filename) : undefined} target="_blank" rel="noreferrer">⬇</a>
        )}
        {n > 1 && <button className="lb-btn lb-big" title={t("နောက်သို့ (→)")} aria-label={t("နောက်သို့ (→)")} onClick={() => goTo(i + 1)}>›</button>}
      </div>

      {/* Thumbnails */}
      {n > 1 && (
        <div className="lb-thumbs">
          {items.map((m, k) => (
            <button
              key={m.id || k}
              className={'lb-thumb' + (k === i ? ' active' : '')}
              onClick={() => goTo(k)}
              title={m.original_name || ''}
              aria-label={m.original_name || `${t('မီဒီယာ ကြည့်ရှုရန်')} ${k + 1}`}
              aria-current={k === i ? 'true' : undefined}
            >
              {m.kind === 'photo' ? (
                <ImgFallback src={thumbUrl(fileUrl(m))} alt="" fallback="🏠" fallbackClass="lb-thumb-fb" />
              ) : m.kind === 'video' ? (
                <video src={fileUrl(m)} preload="metadata" muted playsInline />
              ) : (
                <span className="lb-thumb-ic">{docMeta(m.original_name || m.filename).icon}</span>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
