// Regression test — အိမ်ခြံမြေ စာရင်းသွင်း form ရဲ့ တိုင်း/မြို့နယ်/ရပ်ကွက် dropdown များတွင်
// "➕ အသစ်ထည့်မည်…" ဖြင့် အသစ် ထည့်လို့ မရတော့သည့် ပြဿနာ ပြန်မဖြစ်စေရန်။
//
// ဖြစ်ခဲ့သည့် bug: SearchableSelect က စာ မရိုက်ဘဲ ➕ row ကို ရွေးလျှင် onAdd() ကို argument
// မပါဘဲ ခေါ်သည်။ PropertyForm ၏ addNewOpt(field, q) က အမည် မရလျှင် ဘာမှ မလုပ်ဘဲ ပြန်သွားသည်
// (အရင် ဗားရှင်းက ထို အခါ ရိုက်ထည့်ရန် box ဖွင့်ပေးသည်) → ခလုတ် လုံးဝ အလုပ်မလုပ်တော့ဘဲ
// အသစ် ထည့်လို့ မရ ဖြစ်ခဲ့သည်။
import { describe, expect, it } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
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
