import { useEffect, useRef, useState } from 'react';
import Modal from './Modal.jsx';
import { api } from '../api.js';
import { useToast } from './Toast.jsx';
import { useLang } from '../context/LangContext.jsx';

// \"x% y%\" → {x, y} — cover_pos မရှိလျှင် အလယ် (50/50)
const parsePos = (pos) => {
  const m = String(pos || '').match(/(-?\d+(?:\.\d+)?)%\s+(-?\d+(?:\.\d+)?)%/);
  if (!m) return { x: 50, y: 50 };
  return { x: Number(m[1]), y: Number(m[2]) };
};
const clamp = (v) => Math.max(0, Math.min(100, Math.round(v)));

/**
 * Cover focal-point adjuster — Portrait/Landscape ပုံ နှစ်မျိုးလုံး Cover လှအောင်
 * မြင်ချင်သည့် နေရာ (object-position) ကို ဆွဲရွေးပြီး သိမ်းနိုင်သည်။
 * Website hero/စာရင်းကတ်များတွင် ထိုနေရာကို ဗဟိုပြု၍ ပြမည်။
 */
export default function CoverPosModal({ open, media, onClose, onSaved }) {
  const { toast } = useToast();
  const { t } = useLang();
  const [pos, setPos] = useState({ x: 50, y: 50 });
  const [busy, setBusy] = useState(false);
  const boxRef = useRef(null);
  const dragging = useRef(false);

  // ပုံပြောင်းတိုင်း သိမ်းထားသော နေရာမှ စတင်သည်
  useEffect(() => {
    if (open && media) setPos(parsePos(media.cover_pos));
  }, [open, media]);

  const posFromEvent = (e) => {
    const box = boxRef.current;
    if (!box) return pos;
    const r = box.getBoundingClientRect();
    const x = clamp(((e.clientX - r.left) / r.width) * 100);
    const y = clamp(((e.clientY - r.top) / r.height) * 100);
    return { x, y };
  };
  const onDown = (e) => {
    if (busy) return;
    dragging.current = true;
    setPos(posFromEvent(e));
    e.currentTarget.setPointerCapture?.(e.pointerId);
    e.preventDefault();
  };
  const onMove = (e) => {
    if (!dragging.current || busy) return;
    setPos(posFromEvent(e));
  };
  const onUp = () => { dragging.current = false; };

  const save = async () => {
    setBusy(true);
    try {
      await api.patch(`/api/media/property-media/${media.id}/cover-pos`, { x: pos.x, y: pos.y });
      toast(t('မူလပုံ ပြသပုံ ချိန်ညှိပြီးပါပြီ'));
      onSaved?.({ ...media, cover_pos: `${pos.x}% ${pos.y}%` });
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
          <span className="text-sm muted" style={{ marginRight: 'auto' }}>{pos.x}% · {pos.y}%</span>
          <button className="btn btn-outline" onClick={() => setPos({ x: 50, y: 50 })}>{t('အလယ် ပြန်ထား')}</button>
          <button className="btn btn-ghost" onClick={onClose}>{t('မလုပ်တော့ပါ')}</button>
          <button className="btn btn-primary" onClick={save} disabled={busy}>
            {busy ? t('သိမ်းနေသည်…') : t('💾 သိမ်းမည်')}
          </button>
        </div>
      }
    >
      <div className="hint mb-3" style={{ marginTop: 0 }}>
        {t('💡 ပုံထဲတွင် အဓိကမြင်ချင်သည့် နေရာ (ဥပမာ အိမ်/အဆောက်အဦး) ကို နှိပ်၍ ဆွဲပါ — Portrait/Landscape ပုံနှစ်မျိုးလုံး ဤနေရာကို ဗဟိုပြု၍ Cover ပြမည်')}
      </div>
      <div
        ref={boxRef}
        className="cover-pos-box"
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        style={{ cursor: busy ? 'wait' : 'crosshair', touchAction: 'none' }}
      >
        <img
          src={media?.url}
          alt=""
          draggable={false}
          style={{ objectPosition: `${pos.x}% ${pos.y}%` }}
        />
        <span className="cover-pos-grid" aria-hidden="true" />
        <span className="cover-pos-marker" style={{ left: `${pos.x}%`, top: `${pos.y}%` }}>
          <span className="cover-pos-ring" />
        </span>
      </div>
    </Modal>
  );
}
