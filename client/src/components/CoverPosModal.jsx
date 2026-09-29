import { useEffect, useRef, useState } from 'react';
import Modal from './Modal.jsx';
import { api } from '../api.js';
import { useToast } from './Toast.jsx';
import { useLang } from '../context/LangContext.jsx';
import {
  COVER_HERO_RATIO, COVER_CARD_RATIO, COVER_ZOOM_MIN, COVER_ZOOM_MAX,
  parseCoverPos, parseCoverZoom, formatCoverPos, coverStyle,
} from '../lib/cover.js';

const clamp = (v, min, max) => Math.min(max, Math.max(min, v));

/**
 * Cover Reframe editor — Website တွင် မြင်ရသည့် မူလပုံကို Landscape (16:7)
 * ဘောင်အတွင်း **ဆွဲရွှေ့ + Zoom** ဖြင့် ဘောင်ခတ် (reframe) လုပ်သည်။
 *
 *  · ဆွဲရွှေ့  — ပုံကို ဖိဆွဲသည့် အတိုင်း ရွှေ့ (object-position)
 *  · Zoom     — Slider / −+ / mouse wheel / ကီးဘုတ် (+ −)
 *  · Preview  — Website hero (16:7) + စာရင်းကတ် (16:10) ကို တူညီသည့်
 *               တွက်ချက်မှုဖြင့် ပြသသဖြင့် ချိန်သည့်အတိုင်း တိတိကျကျ (WYSIWYG)
 *
 * သိမ်းသည့် တန်ဖိုး — cover_pos ("x% y%") + cover_zoom (1–3)
 * (Website တွင် object-position + transform: scale ဖြင့် ပြန်ပြ)
 */
export default function CoverPosModal({ open, media, onClose, onSaved }) {
  const { toast } = useToast();
  const { t } = useLang();
  const [pos, setPos] = useState({ x: 50, y: 50 });
  const [zoom, setZoom] = useState(1);
  const [busy, setBusy] = useState(false);
  const boxRef = useRef(null);
  const drag = useRef(null); // { px, py, x, y } — ဆွဲစချိန် အခြေအနေ

  // ပုံပြောင်းတိုင်း သိမ်းထားသော နေရာ/zoom မှ စတင်သည်
  useEffect(() => {
    if (open && media) {
      setPos(parseCoverPos(media.cover_pos));
      setZoom(parseCoverZoom(media.cover_zoom));
      drag.current = null;
    }
  }, [open, media]);

  // Mouse wheel ဖြင့် ချဲ့/ချုံ့ — React ၏ onWheel သည် passive ဖြစ်သဖြင့်
  // page scroll ကို တားရန် native listener (passive: false) ဖြင့် တွဲသည်
  useEffect(() => {
    const box = boxRef.current;
    if (!open || !box) return;
    const onWheel = (e) => {
      e.preventDefault();
      setZoom((z) => parseCoverZoom(z + (e.deltaY < 0 ? 0.1 : -0.1)));
    };
    box.addEventListener('wheel', onWheel, { passive: false });
    return () => box.removeEventListener('wheel', onWheel);
  }, [open]);

  const posStr = formatCoverPos(pos);
  const zoomBy = (d) => setZoom((z) => parseCoverZoom(z + d));

  // ဆွဲရွှေ့ — ပုံကို cursor နှင့် အတူ ရွှေ့သည် (mouse ညာ → ပုံညာ)
  // ထို့ကြောင့် object-position သည် ဆန့်ကျင်ဘက် ရွေ့သည် (x − Δ)
  const onDown = (e) => {
    if (busy) return;
    const box = boxRef.current;
    if (!box) return;
    drag.current = { px: e.clientX, py: e.clientY, x: pos.x, y: pos.y };
    e.currentTarget.setPointerCapture?.(e.pointerId);
    e.preventDefault();
  };
  const onMove = (e) => {
    const d = drag.current;
    const box = boxRef.current;
    if (!d || !box || busy) return;
    const r = box.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const dx = ((e.clientX - d.px) / r.width) * 100;
    const dy = ((e.clientY - d.py) / r.height) * 100;
    setPos({ x: clamp(d.x - dx, 0, 100), y: clamp(d.y - dy, 0, 100) });
  };
  const onUp = () => { drag.current = null; };

  const onKey = (e) => {
    const step = e.shiftKey ? 5 : 2;
    if (e.key === 'ArrowLeft') { setPos((p) => ({ ...p, x: clamp(p.x + step, 0, 100) })); }
    else if (e.key === 'ArrowRight') { setPos((p) => ({ ...p, x: clamp(p.x - step, 0, 100) })); }
    else if (e.key === 'ArrowUp') { setPos((p) => ({ ...p, y: clamp(p.y + step, 0, 100) })); }
    else if (e.key === 'ArrowDown') { setPos((p) => ({ ...p, y: clamp(p.y - step, 0, 100) })); }
    else if (e.key === '+' || e.key === '=') { zoomBy(0.1); }
    else if (e.key === '-' || e.key === '_') { zoomBy(-0.1); }
    else return;
    e.preventDefault();
  };

  const reset = () => { setPos({ x: 50, y: 50 }); setZoom(1); };

  const save = async () => {
    setBusy(true);
    try {
      const body = { x: Math.round(pos.x), y: Math.round(pos.y), zoom };
      await api.patch(`/api/media/property-media/${media.id}/cover-pos`, body);
      toast(t('မူလပုံ ပြသပုံ ချိန်ညှိပြီးပါပြီ'));
      onSaved?.({ ...media, cover_pos: posStr, cover_zoom: zoom });
      onClose();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`🎯 ${t('မူလပုံ ပြသပုံ ချိန်ညှိရန်')}`}
      size="lg"
      footer={
        <div className="row" style={{ gap: 8, justifyContent: 'flex-end', width: '100%' }}>
          <span className="text-sm muted" style={{ marginRight: 'auto' }}>
            {Math.round(pos.x)}% · {Math.round(pos.y)}% · {zoom.toFixed(2)}×
          </span>
          <button className="btn btn-outline" onClick={reset}>{t('အလယ် ပြန်ထား')}</button>
          <button className="btn btn-ghost" onClick={onClose}>{t('မလုပ်တော့ပါ')}</button>
          <button className="btn btn-primary" onClick={save} disabled={busy}>
            {busy ? t('သိမ်းနေသည်…') : t('💾 သိမ်းမည်')}
          </button>
        </div>
      }
    >
      <div className="hint mb-3" style={{ marginTop: 0 }}>
        {t('💡 ပုံကို ဖိဆွဲ၍ နေရာချပါ · Slider / စက်ဘီး (သို့) +− ဖြင့် ချဲ့/ချုံ့ပါ — ဤ Landscape ဘောင်အတိုင်း Website တွင် ပြမည်')}
      </div>

      <div className="cover-frame-wrap">
        <div
          ref={boxRef}
          className="cover-pos-box"
          tabIndex={0}
          role="application"
          aria-label={t('မူလပုံ ပြသပုံ ချိန်ညှိရန်')}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
          onKeyDown={onKey}
          style={{ cursor: busy ? 'wait' : 'grab', touchAction: 'none' }}
        >
          <img src={media?.url} alt="" draggable={false} style={coverStyle(posStr, zoom)} />
          <span className="cover-pos-grid" aria-hidden="true" />
        </div>

        <div className="cover-side">
          <div className="cover-zoom-row">
            <button type="button" className="btn btn-outline cover-zoom-btn" onClick={() => zoomBy(-0.1)}
              disabled={zoom <= COVER_ZOOM_MIN} aria-label={t('ချုံ့')}>−</button>
            <input
              type="range"
              className="cover-zoom-range"
              min={COVER_ZOOM_MIN}
              max={COVER_ZOOM_MAX}
              step={0.05}
              value={zoom}
              onChange={(e) => setZoom(parseCoverZoom(e.target.value))}
              aria-label={t('ချဲ့/ချုံ့')}
            />
            <button type="button" className="btn btn-outline cover-zoom-btn" onClick={() => zoomBy(0.1)}
              disabled={zoom >= COVER_ZOOM_MAX} aria-label={t('ချဲ့')}>+</button>
            <span className="cover-zoom-val">{zoom.toFixed(2)}×</span>
          </div>

          <div className="cover-prev-title">{t('Website တွင် ပြသပုံ')}</div>
          <div className="cover-prev" style={{ aspectRatio: COVER_HERO_RATIO }}>
            <img src={media?.url} alt="" style={coverStyle(posStr, zoom)} />
            <span className="cover-prev-tag">{t('Website Hero (16:7)')}</span>
          </div>
          <div className="cover-prev" style={{ aspectRatio: COVER_CARD_RATIO }}>
            <img src={media?.url} alt="" style={coverStyle(posStr, zoom)} />
            <span className="cover-prev-tag">{t('စာရင်းကတ် (16:10)')}</span>
          </div>
        </div>
      </div>
    </Modal>
  );
}
