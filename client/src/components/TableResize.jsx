import { useEffect, useRef, useState } from 'react';

// ကော်လံအကျယ် ချိန်ညှိခြင်း hook — ချိန်ထားသည့် အကျယ်များကို localStorage တွင် သိမ်း၍
// page ပြန်ဖွင့်သည့်အခါ ပြန်ယူသည်။ ဇယားတစ်ခုစီအတွက် storageKey သီးခြား ပေးပါ။
export function useColumnResize(storageKey) {
  const load = () => {
    try {
      const raw = localStorage.getItem(storageKey);
      if (!raw) return {};
      const obj = JSON.parse(raw);
      if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return {};
      const out = {};
      for (const [k, v] of Object.entries(obj)) {
        const n = Number(v);
        if (Number.isFinite(n) && n >= 44) out[k] = n;
      }
      return out;
    } catch { return {}; }
  };
  const [colWidths, setColWidths] = useState(load);
  // ချိန်ညှိပြီးတိုင်း localStorage သို့ သိမ်းသည်
  useEffect(() => {
    try { localStorage.setItem(storageKey, JSON.stringify(colWidths)); } catch { /* private mode — ignore */ }
  }, [colWidths, storageKey]);
  const dragRef = useRef(null);
  // mouse + touch (ဖုန်း/တက်ဘလက်) နှစ်မျိုးလုံး ဆွဲ၍ ကော်လံအကျယ် ချိန်နိုင်သည်
  const startResize = (e, idx) => {
    // touch အတွက် preventDefault မလို — .col-resize က CSS touch-action:none ရှိ၍ scroll/zoom ကာကွယ်ပြီးသား
    // (React က root touchstart ကို passive ဖြင့် ချိတ်ထား၍ preventDefault က console warning ဖြစ်သည်)
    if (!e.touches) e.preventDefault();
    e.stopPropagation();
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const th = e.currentTarget.closest('th');
    const startW = th ? th.offsetWidth : 120;
    dragRef.current = { idx, startX: clientX, startW };
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    document.body.style.touchAction = 'none'; // touch drag အတွင်း စာမျက်နှာ scroll မဖြစ်စေရန်
    const onMove = (ev) => {
      const d = dragRef.current;
      if (!d) return;
      const cx = ev.touches ? ev.touches[0].clientX : ev.clientX;
      const w = Math.max(44, d.startW + (cx - d.startX));
      setColWidths((cw) => ({ ...cw, [d.idx]: w }));
    };
    const onUp = () => {
      dragRef.current = null;
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      document.body.style.touchAction = '';
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      window.removeEventListener('touchmove', onMove);
      window.removeEventListener('touchend', onUp);
      window.removeEventListener('touchcancel', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    window.addEventListener('touchmove', onMove, { passive: false });
    window.addEventListener('touchend', onUp);
    window.addEventListener('touchcancel', onUp);
  };
  return { colWidths, startResize, dragRef };
}

// ကော်လံခေါင်းစဉ်၏ ညာဘက်အစွန်း ဆွဲရန် handle
export const ResizeHandle = ({ idx, onResize }) => (
  <span className="col-resize" title="ကော်လံအကျယ် ချိန်ရန် ဆွဲပါ"
    onMouseDown={(e) => onResize(e, idx)}
    onTouchStart={(e) => onResize(e, idx)}
    onClick={(e) => e.stopPropagation()} />
);

// colgroup — ချိန်ထားသော အကျယ်များ သက်ရောက်ရန်
export const ResizeCols = ({ n, colWidths }) => (
  <colgroup>
    {Array.from({ length: n }, (_, i) => (
      <col key={i} style={colWidths[i] ? { width: colWidths[i] } : undefined} />
    ))}
  </colgroup>
);
