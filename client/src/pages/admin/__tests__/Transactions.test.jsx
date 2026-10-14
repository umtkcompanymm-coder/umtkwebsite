// 🏠 /app/transactions — အိမ်ခြံမြေ အလိုက် စုစည်းမှု + 📜 History (ကြည့်ရုံသာ)
//
//  ဖောက်သည် တောင်းဆိုချက် (2026-10-13) —
//   ① တူညီသည့် အိမ်ခြံမြေ၏ မှတ်တမ်းများကို လိုင်း များစွာ မပြဘဲ **လိုင်း တစ်ခု** သာ —
//      မှတ်တမ်း အကြိမ်အရေအတွက် + နောက်ဆုံး လုပ်ဆောင်ချက် (စာရင်းသွင်းသူ အပါ) ပြသည်
//   ② 📜 History နှိပ်လျှင် ထို အိမ်ခြံမြေ၏ မှတ်တမ်း အားလုံးကို **ပြင်/ဖျက်/တင် မပါဘဲ**
//      ကြည့်ရုံသာ (စာရွက်စာတမ်း ကြည့်/ဒေါင်းလုဒ် ရ)
import { describe, expect, it } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { http, HttpResponse } from 'msw';
import { server } from '../../../test/server.js';
import Transactions from '../Transactions.jsx';
import { AuthProvider } from '../../../context/AuthContext.jsx';
import { SettingsProvider } from '../../../context/SettingsContext.jsx';
import { LangProvider } from '../../../context/LangContext.jsx';
import { ToastProvider } from '../../../components/Toast.jsx';
import { ConfirmProvider } from '../../../components/ConfirmDialog.jsx';

// 🏠 အိမ်ခြံမြေ တစ်ခုတည်း (UMTK-0204) အတွက် မှတ်တမ်း ၃ ခု → group=property က လိုင်း ၁ ခု ပြန်သည်
const groupedItem = {
  id: 303, property_id: 204, property_code: 'UMTK-0204', property_title: 'Testing 10/12/26 by HZK',
  property_type: 'land', client_name: 'HZK Customer', client_phone: '0946456465',
  agent_name: '—', kind: 'rent', price: 200000000, currency: 'MMK', commission: 4000000,
  deal_date: '2026-10-13', status: 'completed', notes: '',
  creator_name: 'Administrator', created_at: '2026-10-13T03:00:00.000Z',
  txn_count: 3, media_count: 2,
};

const secondItem = {
  ...groupedItem, id: 401, property_id: 401, property_code: 'UMTK-0205',
  property_title: 'သန်လျင် မြေကွက်', client_name: 'ဦးအောင်', client_phone: '0911111111',
  kind: 'sale', price: 50000000, txn_count: 1, media_count: 0,
  deal_date: '2026-10-05', creator_name: 'Staff User', created_at: '2026-10-05T02:00:00.000Z',
};

// 📜 History — မှတ်တမ်း ၃ ခု (အသစ်ဆုံး အရင်) + စာရွက်စာတမ်း ၁ ခု
const historyResponse = {
  property: { id: 204, code: 'UMTK-0204', title: 'Testing 10/12/26 by HZK', type: 'land', purpose: 'sale', status: 'rented', price: 200000000, rent_price: 200000000, currency: 'MMK' },
  items: [
    {
      transaction: { ...groupedItem, id: 303, price: 200000000, kind: 'rent', status: 'completed', deal_date: '2026-10-13' },
      media: [{ id: 9, kind: 'document', original_name: 'contract.pdf', filename: 'contract.pdf', url: '/uploads/document/contract.pdf' }],
    },
    {
      transaction: { ...groupedItem, id: 302, price: 150000000, kind: 'sale', status: 'completed', deal_date: '2026-10-12', creator_name: 'Staff User' },
      media: [],
    },
    {
      transaction: { ...groupedItem, id: 301, price: 100000000, kind: 'sale', status: 'cancelled', deal_date: '2026-10-01' },
      media: [],
    },
  ],
};

function renderPage() {
  server.use(
    http.get('/api/transactions', ({ request }) => {
      const url = new URL(request.url);
      expect(url.searchParams.get('group')).toBe('property'); // 🏠 grouped mode ကို အမြဲ တောင်းရမည်
      return HttpResponse.json({ total: 2, page: 1, per_page: 15, grouped: true, items: [groupedItem, secondItem] });
    }),
    http.get('/api/transactions/property/:id', () => HttpResponse.json(historyResponse)),
  );
  return render(
    <MemoryRouter initialEntries={['/app/transactions']} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <LangProvider>
        <AuthProvider>
          <SettingsProvider>
            <ToastProvider>
              <ConfirmProvider>
                <Transactions />
              </ConfirmProvider>
            </ToastProvider>
          </SettingsProvider>
        </AuthProvider>
      </LangProvider>
    </MemoryRouter>,
  );
}

describe('Transactions — အိမ်ခြံမြေ အလိုက် စုစည်းမှု (group=property)', () => {
  it('တူညီသည့် အိမ်ခြံမြေကို လိုင်း တစ်ခုတည်း ပြသည် (မှတ်တမ်း တစ်ခုစီ မဟုတ်)', async () => {
    renderPage();
    await screen.findByText('Testing 10/12/26 by HZK');
    expect(screen.getAllByText('UMTK-0204').length).toBe(1);
    expect(screen.getByText('UMTK-0205')).toBeTruthy();
  });

  it('မှတ်တမ်း အကြိမ်အရေအတွက် + နောက်ဆုံး လုပ်ဆောင်သူ (စာရင်းသွင်းသူ) ကို ပြသည်', async () => {
    renderPage();
    await screen.findByText('Testing 10/12/26 by HZK');
    // ၃ ကြိမ် — “3 ကြိမ်” ဟု ပြ (တစ်ခါသာ ရှိသည့် အိမ်ခြံမြေက 1 ကြိမ်)
    const counts = [...document.querySelectorAll('td b')].map((b) => b.textContent);
    expect(counts).toEqual(['3', '1']);
    expect(screen.getAllByText('ကြိမ်').length).toBeGreaterThanOrEqual(2);
    // 🙋 နောက်ဆုံး လုပ်ဆောင်သူ — မည်သူ စာရင်းသွင်းခဲ့သည်
    expect(screen.getByText('Administrator')).toBeTruthy();
    expect(screen.getByText('Staff User')).toBeTruthy();
  });

  it('📜 History ခလုတ် နှိပ်လျှင် မှတ်တမ်း အားလုံး (အသေးစိတ်) ပေါ်သည် — ကြည့်ရုံသာ', async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('Testing 10/12/26 by HZK');
    await user.click(screen.getAllByRole('button', { name: /📜/ })[0]);

    // modal ပေါ်ပြီး မှတ်တမ်း ၃ ခု (ရောင်းချမှု ၂ · ငှားရမ်းမှု ၁) ပြသည်
    await waitFor(() => expect(screen.getByText(/ရောင်း\/ငှား မှတ်တမ်း အားလုံး/)).toBeTruthy());
    expect(screen.getByText(/ကြည့်ရုံသာ/)).toBeTruthy();
    // စာရွက်စာတမ်း — ကြည့်/ဒေါင်းလုဒ် ရ (document စာရင်း ပေါ်သည်)
    expect(await screen.findByText('contract.pdf')).toBeTruthy();
    // ဤ အိမ်ခြံမြေ၏ မှတ်တမ်း အားလုံး တောင်းသည်
    expect(screen.getAllByText(/ငှားရမ်းမှု|ရောင်းချမှု/).length).toBeGreaterThanOrEqual(3);

    // ⚠️ ပြင်/ဖျက်/တင် **မပါ** (Update လုပ်လို့ရတာမျိုး မလိုချင်ပါ)
    expect(screen.queryByRole('button', { name: 'သိမ်းမည်' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'ဖျက်ရန်' })).toBeNull();
    expect(document.querySelector('input[type="file"]')).toBeNull(); // MediaUploader မပေါ်
  });
});
