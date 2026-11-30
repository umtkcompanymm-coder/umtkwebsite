// Regression test — အိမ်ခြံမြေ စာရင်းသွင်း form ရဲ့ တိုင်း/မြို့နယ်/ရပ်ကွက် dropdown များတွင်
// "➕ အသစ်ထည့်မည်…" ဖြင့် အသစ် ထည့်လို့ မရတော့သည့် ပြဿနာ ပြန်မဖြစ်စေရန်။
//
// ဖြစ်ခဲ့သည့် bug: SearchableSelect က စာ မရိုက်ဘဲ ➕ row ကို ရွေးလျှင် onAdd() ကို argument
// မပါဘဲ ခေါ်သည်။ PropertyForm ၏ addNewOpt(field, q) က အမည် မရလျှင် ဘာမှ မလုပ်ဘဲ ပြန်သွားသည်
// (အရင် ဗားရှင်းက ထို အခါ ရိုက်ထည့်ရန် box ဖွင့်ပေးသည်) → ခလုတ် လုံးဝ အလုပ်မလုပ်တော့ဘဲ
// အသစ် ထည့်လို့ မရ ဖြစ်ခဲ့သည်။
import { describe, expect, it } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { http, HttpResponse } from 'msw';
import { server } from '../../../test/server.js';
import PropertyForm from '../PropertyForm.jsx';
import { AuthProvider } from '../../../context/AuthContext.jsx';
import { SettingsProvider } from '../../../context/SettingsContext.jsx';
import { LangProvider } from '../../../context/LangContext.jsx';
import { ToastProvider } from '../../../components/Toast.jsx';
import { ConfirmProvider } from '../../../components/ConfirmDialog.jsx';

function renderForm() {
  server.use(
    http.get('/api/properties/locations', () => HttpResponse.json({
      regions: ['ရန်ကုန်'],
      townships: ['တောင်ဒဂုံ'],
      wards: ['အမှတ်(၁)'],
      townshipsByRegion: { 'ရန်ကုန်': ['တောင်ဒဂုံ'] },
      wardsByTownship: { 'တောင်ဒဂုံ': ['အမှတ်(၁)'] },
    })),
  );
  return render(
    <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <LangProvider>
        <AuthProvider>
          <SettingsProvider>
            <ToastProvider>
              <ConfirmProvider>
                <PropertyForm />
              </ConfirmProvider>
            </ToastProvider>
          </SettingsProvider>
        </AuthProvider>
      </LangProvider>
    </MemoryRouter>,
  );
}

// field label (ဥပမာ "မြို့နယ်") ဖြင့် ထို field ထဲက SearchableSelect trigger ကို ရှာသည်
function fieldOf(labelText) {
  const fields = Array.from(document.querySelectorAll('form .field'));
  return fields.find((f) => (f.querySelector('label')?.textContent || '').includes(labelText));
}

async function waitForForm() {
  await waitFor(() => {
    expect(screen.getAllByText('— ရွေးပါ —').length).toBeGreaterThan(0);
  }, { timeout: 5000 });
}

function openAddRow(labelText) {
  const field = fieldOf(labelText);
  expect(field).toBeTruthy();
  fireEvent.click(field.querySelector('.ss-trigger'));
  const addRow = document.querySelector('.ss-add');
  expect(addRow).toBeTruthy();
  fireEvent.click(addRow);
  return field;
}

describe('PropertyForm — မြို့နယ်/ရပ်ကွက်/တိုင်း dropdown အသစ်ထည့်ခြင်း', () => {
  it('မြို့နယ် dropdown — ➕ ကို နှိပ်လျှင် အမည် ရိုက်ထည့်ရန် box ပေါ်လာသည်', async () => {
    renderForm();
    await waitForForm();
    openAddRow('မြို့နယ်');
    expect(screen.getByPlaceholderText('ဥပမာ — ဗဟန်း')).toBeTruthy();
  });

  it('ရပ်ကွက်/ကျေးရွာ dropdown — ➕ ကို နှိပ်လျှင်လည်း box ပေါ်လာသည်', async () => {
    renderForm();
    await waitForForm();
    openAddRow('ရပ်ကွက် / ကျေးရွာ');
    expect(screen.getByPlaceholderText('ဥပမာ — အမှတ်(၁)ရပ်ကွက်')).toBeTruthy();
  });

  it('တိုင်း dropdown — ရှာသည့်ကွက်တွင် အမည် ရိုက်ပြီး Enter နှိပ်လျှင် တန်ဖိုး ဝင်သွားသည်', async () => {
    renderForm();
    await waitForForm();
    const field = fieldOf('တိုင်း/ပြည်နယ်');
    const trigger = field.querySelector('.ss-trigger');
    fireEvent.click(trigger);
    const search = document.querySelector('.ss-search');
    expect(search).toBeTruthy();
    fireEvent.change(search, { target: { value: 'ဧရာဝတီ' } });
    fireEvent.keyDown(search, { key: 'Enter' });
    await waitFor(() => expect(trigger.textContent).toContain('ဧရာဝတီ'));
  });
});

// 🎬 ဗီဒီယို တင်ပြီးနောက် “ဘယ်ဗီဒီယို တင်မိသည်ကို မ မြင်ရ” ခြင်း (2026-11-28) — ပြန်မဖြစ်စေရန်
// (ယခင်: ဗီဒီယို/စာရွက်စာတမ်း tile တွင် 🎬/📄 icon သာ ⇒ ဖိုင်အမည် မ မြင် · ဗီဒီယို ကို ကြည့်လို့ မ ရ)
function renderEditForm() {
  server.use(
    http.get('/api/properties/locations', () => HttpResponse.json({ regions: [], townships: [], wards: [], townshipsByRegion: {}, wardsByTownship: {} })),
    http.get('/api/agents', () => HttpResponse.json({ items: [] })),
    http.get('/api/properties/9', () => HttpResponse.json({
      property: { id: 9, title: 'စမ်းသပ် ခြံ', type: 'land', status: 'available', purpose: 'sale', currency: 'MMK', region: 'ရန်ကုန်', ads: [] },
      ads: [],
      media: [
        { id: 11, kind: 'video', url: '/uploads/video/tour.mp4', original_name: 'house-tour.mp4', is_cover: false },
        { id: 12, kind: 'document', url: '/uploads/document/a.pdf', original_name: 'ပိုင်ဆိုင်မှု-စာချုပ်.pdf', is_cover: false },
      ],
    })),
  );
  return render(
    <MemoryRouter initialEntries={['/app/properties/9/edit']} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <LangProvider>
        <AuthProvider>
          <SettingsProvider>
            <ToastProvider>
              <ConfirmProvider>
                <Routes>
                  <Route path="/app/properties/:id/edit" element={<PropertyForm />} />
                </Routes>
              </ConfirmProvider>
            </ToastProvider>
          </SettingsProvider>
        </AuthProvider>
      </LangProvider>
    </MemoryRouter>,
  );
}

// 📝 စာရိုက်နေစဉ် တခြား page သို့ သွားခြင်း — စာလက်စ ပျက် မသွားစေရန် draft autosave + ပြန်ဖြည့်ခြင်း
// (2026-11-28) — localStorage ထဲ အလိုအလျောက် သိမ်း · ဖောင်ပြန်ဖွင့်လျှင် ပြန်ဖြည့်မည်လား မေး
function titleInput() {
  const fields = Array.from(document.querySelectorAll('form .field'));
  const f = fields.find((x) => (x.querySelector('label')?.textContent || '').includes('ခေါင်းစဉ်'));
  return f && f.querySelector('input, textarea');
}

describe('PropertyForm — မပြီးသေးသော စာရင်း (draft) ပြန်လည် ဖြည့်ခြင်း', () => {
  it('စာရိုက်ပြီး page ပြောင်းလျှင် draft သိမ်းပြီး ပြန်လာလျှင် ပြန်ဖြည့်နိုင်သည်', async () => {
    localStorage.clear();
    const first = renderForm();
    await waitForForm();
    const input = titleInput();
    expect(input).toBeTruthy();
    fireEvent.change(input, { target: { value: 'ဒဂုံ ခြံ စမ်းသပ်' } });
    // debounce 700ms + သိမ်းခြင်း
    await waitFor(() => {
      const raw = localStorage.getItem('umtk:propertyDraft:new');
      expect(raw).toBeTruthy();
      expect(JSON.parse(raw).form.title).toBe('ဒဂုံ ခြံ စမ်းသပ်');
    }, { timeout: 4000 });
    // page မှ ထွက် (တခြား page သို့ သွား)
    first.unmount();
    // ပြန်ဝင်လာသည် → ပြန်ဖြည့်မည်လား modal ပေါ်
    renderForm();
    fireEvent.click(await screen.findByText('ပြန်ဖြည့်မည်', {}, { timeout: 4000 }));
    await waitFor(() => expect(titleInput().value).toBe('ဒဂုံ ခြံ စမ်းသပ်'));
    localStorage.clear();
  });
});

describe('PropertyForm — မီဒီယာ tile (ဗီဒီယို ဖိုင်အမည် + preview)', () => {
  it('ဗီဒီယို tile တွင် <video> preview နှင့် မူရင်း ဖိုင်အမည် ပြသည်', async () => {
    renderEditForm();
    const video = await waitFor(() => {
      const v = document.querySelector('video');
      expect(v).toBeTruthy();
      return v;
    }, { timeout: 5000 });
    expect(video.getAttribute('src')).toContain('tour.mp4');
    expect(screen.getByText('house-tour.mp4')).toBeTruthy();
  });

  it('စာရွက်စာတမ်း tile တွင်လည်း မူရင်း ဖိုင်အမည် ပြသည်', async () => {
    renderEditForm();
    await waitFor(() => expect(document.querySelector('video')).toBeTruthy(), { timeout: 5000 });
    expect(screen.getByText('ပိုင်ဆိုင်မှု-စာချုပ်.pdf')).toBeTruthy();
  });
});
