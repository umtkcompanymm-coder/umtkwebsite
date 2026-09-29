// CoverPosModal — Cover Reframe editor (ဆွဲ + Zoom) guard tests (api mock · server မလို)
// ကာသည့် အချက်:
//  · သိမ်းထားသည့် cover_pos + cover_zoom မှ စသည် (ချိန်ပြီးသား ပုံ ပြန်ဖွင့်လျှင် မူလအတိုင်း)
//  · ပုံကို ဆွဲရွှေ့လျှင် ဆွဲသည့် ဘက်သို့ ပုံရွေ့ (object-position ကို ဆန့်ကျင်ဘက် ချိန်)
//  · Zoom — +/− နှင့် slider · 1–3 အတွင်း
//  · သိမ်းလျှင် PATCH body တွင် x, y, zoom ပါ (Website တွင် တူညီစွာ ပြရန်)
//  · Website Hero (16:7) + စာရင်းကတ် (16:10) preview များ ပြသည်
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { LangProvider } from '../context/LangContext.jsx';
import { ToastProvider } from './Toast.jsx';

vi.mock('../api.js', () => ({
  api: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), del: vi.fn(), upload: vi.fn(), uploadProgress: vi.fn() },
}));

const { api } = await import('../api.js');
const { default: CoverPosModal } = await import('./CoverPosModal.jsx');

// jsdom တွင် PointerEvent မရှိ — fireEvent.pointerDown က clientX/clientY ပို့နိုင်ရန် polyfill
if (typeof window.PointerEvent === 'undefined') {
  window.PointerEvent = class PointerEvent extends MouseEvent {
    constructor(type, init = {}) {
      super(type, init);
      this.pointerId = init.pointerId ?? 1;
      this.pointerType = init.pointerType || 'mouse';
    }
  };
}

// ဘောင်၏ အရွယ်အစား (800×350) — drag ကို % အဖြစ် တွက်နိုင်ရန် jsdom တွင် မရှိသဖြင့် stub
beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
    left: 0, top: 0, right: 800, bottom: 350, width: 800, height: 350, x: 0, y: 0, toJSON: () => ({}),
  });
  api.patch.mockResolvedValue({ media: { id: 9 } });
});

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const baseMedia = { id: 9, url: '/uploads/photo/a.jpg', cover_pos: '50% 50%', cover_zoom: 1 };

const renderModal = (media = baseMedia, onSaved = vi.fn()) => {
  const onClose = vi.fn();
  render(
    <MemoryRouter>
      <LangProvider>
        <ToastProvider>
          <CoverPosModal open media={media} onClose={onClose} onSaved={onSaved} />
        </ToastProvider>
      </LangProvider>
    </MemoryRouter>,
  );
  return { onClose, onSaved };
};

/** ဘောင် (drag area) + readout */
const frame = () => screen.getByRole('application');
const readout = () => screen.getByText(/% · \d+% · \d\.\d{2}×/);

describe('CoverPosModal — သိမ်းထားသည့် တန်ဖိုးများမှ စတင်', () => {
  it('cover_pos (32% 68%) + cover_zoom (1.5) ကို ပြသည်', () => {
    renderModal({ ...baseMedia, cover_pos: '32% 68%', cover_zoom: '1.5' });
    expect(readout().textContent).toContain('32% · 68% · 1.50×');
  });

  it('zoom မရှိသော ပုံဟောင်း → 1.00× · အလယ်', () => {
    renderModal({ ...baseMedia, cover_pos: '50% 50%' });
    expect(readout().textContent).toContain('50% · 50% · 1.00×');
  });
});

describe('CoverPosModal — ဆွဲရွှေ့ (Reframe)', () => {
  it('ပုံကို ညာသို့ ဆွဲလျှင် ပုံညာရွေ့ → object-position x လျော့ (ဆန့်ကျင်ဘက်)', () => {
    renderModal();
    fireEvent.pointerDown(frame(), { clientX: 200, clientY: 175, pointerId: 1 });
    fireEvent.pointerMove(frame(), { clientX: 400, clientY: 175, pointerId: 1 });  // +200px = +25% အကျယ်
    // x: 50 − 25 = 25 · y မပြောင်း
    expect(readout().textContent).toContain('25% · 50% ·');
  });

  it('အောက်သို့ ဆွဲလျှင် ပုံအောက်ရွေ့ → object-position y လျော့', () => {
    renderModal({ ...baseMedia, cover_pos: '50% 50%' });
    fireEvent.pointerDown(frame(), { clientX: 400, clientY: 100, pointerId: 1 });
    fireEvent.pointerMove(frame(), { clientX: 400, clientY: 170, pointerId: 1 });  // +70px = +20% အမြင့်
    expect(readout().textContent).toContain('50% · 30% ·');
  });

  it('ဘောင်အပြင် ဆွဲပါက 0–100 အတွင်း ရပ် (ပုံ လွတ်မထွက်)', () => {
    renderModal();
    fireEvent.pointerDown(frame(), { clientX: 0, clientY: 0, pointerId: 1 });
    fireEvent.pointerMove(frame(), { clientX: 800, clientY: 350, pointerId: 1 }); // +100% → clamp 0
    expect(readout().textContent).toContain('0% · 0% ·');
  });

  it('pointer up ပြီးနောက် ဆက်ဆွဲလျှင် မရွေ့တော့ပါ', () => {
    renderModal();
    fireEvent.pointerDown(frame(), { clientX: 200, clientY: 175, pointerId: 1 });
    fireEvent.pointerMove(frame(), { clientX: 300, clientY: 175, pointerId: 1 });
    fireEvent.pointerUp(frame(), { clientX: 300, clientY: 175, pointerId: 1 });
    fireEvent.pointerMove(frame(), { clientX: 700, clientY: 175, pointerId: 1 });
    expect(readout().textContent).toContain('38% · 50% ·'); // 50 − 12.5 → 37.5 … ပထမရွေ့မှုသာ (300−200=100px = 12.5%)
  });
});

describe('CoverPosModal — Zoom', () => {
  it('+ နှိပ်လျှင် 0.10 တိုး · ထပ်နှိပ်လျှင် ဆက် တိုး', () => {
    renderModal();
    fireEvent.click(screen.getByRole('button', { name: 'ချဲ့' }));
    expect(readout().textContent).toContain('· 1.10×');
    fireEvent.click(screen.getByRole('button', { name: 'ချဲ့' }));
    expect(readout().textContent).toContain('· 1.20×');
  });

  it('− နှိပ်လျှင် လျော့ · 1 အောက် မဆင်း (1 ရောက်လျှင် ခလုတ် disable)', () => {
    renderModal({ ...baseMedia, cover_zoom: 1.1 });
    fireEvent.click(screen.getByRole('button', { name: 'ချုံ့' }));
    expect(readout().textContent).toContain('· 1.00×');
    expect(screen.getByRole('button', { name: 'ချုံ့' }).disabled).toBe(true);
  });

  it('slider ဖြင့် တိုက်ရိုက် ချိန် (1–3)', () => {
    renderModal();
    fireEvent.change(screen.getByRole('slider'), { target: { value: '2.5' } });
    expect(readout().textContent).toContain('· 2.50×');
  });

  it('3 အထက် မတက် (slider max · clamp)', () => {
    renderModal({ ...baseMedia, cover_zoom: 3 });
    expect(screen.getByRole('button', { name: 'ချဲ့' }).disabled).toBe(true);
  });
});

describe('CoverPosModal — Website preview (WYSIWYG)', () => {
  it('Hero (16:7) + စာရင်းကတ် (16:10) preview များ ပြသည်', () => {
    renderModal({ ...baseMedia, cover_pos: '30% 70%', cover_zoom: 2 });
    expect(screen.getByText('Website Hero (16:7)')).toBeTruthy();
    expect(screen.getByText('စာရင်းကတ် (16:10)')).toBeTruthy();
    // preview ပုံများသည် တူညီသည့် object-position + zoom variables ကို ရသည်
    const imgs = [...document.querySelectorAll('.cover-prev img')];
    expect(imgs).toHaveLength(2);
    for (const img of imgs) {
      expect(img.style.objectPosition).toBe('30% 70%');
      expect(img.style.getPropertyValue('--cz')).toBe('2');
      expect(img.style.getPropertyValue('--cz-origin')).toBe('30% 70%');
    }
  });
});

describe('CoverPosModal — သိမ်းခြင်း', () => {
  it('PATCH body တွင် x, y, zoom ပါ · onSaved တွင် cover_zoom ပြန်', async () => {
    const { onSaved, onClose } = renderModal();
    fireEvent.pointerDown(frame(), { clientX: 400, clientY: 175, pointerId: 1 });
    fireEvent.pointerMove(frame(), { clientX: 320, clientY: 175, pointerId: 1 }); // x: 50 + 10 = 60
    fireEvent.click(screen.getByRole('button', { name: 'ချဲ့' }));                 // zoom 1.10
    fireEvent.click(screen.getByRole('button', { name: /သိမ်းမည်/ }));

    await waitFor(() => expect(api.patch).toHaveBeenCalledTimes(1));
    const [path, body] = api.patch.mock.calls[0];
    expect(path).toBe('/api/media/property-media/9/cover-pos');
    expect(body).toEqual({ x: 60, y: 50, zoom: 1.1 });
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(onSaved.mock.calls[0][0]).toMatchObject({ id: 9, cover_pos: '60% 50%', cover_zoom: 1.1 });
    expect(onClose).toHaveBeenCalled();
  });

  it('အလယ် ပြန်ထား → 50/50 + 1.00× (zoom ပါ ပြန်)', () => {
    renderModal({ ...baseMedia, cover_pos: '10% 90%', cover_zoom: 2.5 });
    fireEvent.click(screen.getByRole('button', { name: 'အလယ် ပြန်ထား' }));
    expect(readout().textContent).toContain('50% · 50% · 1.00×');
  });
});
