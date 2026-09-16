// Integration test — ⚖️ နှိုင်းယှဉ်ရန် စာမျက်နှာ (/compare?ids=…)
//
//  ကာဖွယ်သည့် အချက် ၂ ခု:
//   ၁။ “✕ ဖယ်ရှား” နှိပ်လျှင် ထို column **ချက်ချင်း ပျောက်ရသည်** — URL သာ ပြောင်းပြီး
//      ဇယားက ဟောင်းအတိုင်း ကျန်နေခဲ့သည့် bug (window.location.search ကို render အချိန်ဖတ်ခဲ့လို့
//      SPA navigation တွင် component ပြန် render မဖြစ်ခဲ့ခြင်း) ပြန်မဖြစ်စေရ။
//   ၂။ ဖယ်ရှားပြီးနောက် API က ကျန်သည့် ids များဖြင့် ပြန်ခေါ်သည် (items အသစ် ရရန်)
import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { http, HttpResponse } from 'msw';
import { server } from '../../test/server.js';
import ComparePage from './ComparePage.jsx';
import { LangProvider } from '../../context/LangContext.jsx';

const ALL = [
  { id: 6, title: 'ဒဂုံမြို့သစ်မြောက်ပိုင်း မြေကွက် ငှားရန်', price: 3000000, currency: 'MMK', area_computed: '0.4560', area_computed_unit: 'acres' },
  { id: 5, title: 'လှိုင်မြို့နယ် နေအိမ် အရောင်း', price: 650000000, currency: 'MMK', area_computed: '0.1345', area_computed_unit: 'acres' },
  { id: 4, title: 'သင်္ဃန်းကျွန်းမြို့နယ် ခြံမြေ အရောင်း', price: 1200000000, currency: 'MMK', area_computed: '1.3485', area_computed_unit: 'acres' },
];

// properties API — `ids` param အတိုင်း သာ ပြန်သည် (server နှင့် တူညီသော အပြုအမူ)
function propertiesHandler(seen) {
  return http.get('/api/public/properties', ({ request }) => {
    const ids = (new URL(request.url).searchParams.get('ids') || '')
      .split(',').map((s) => parseInt(s, 10)).filter((n) => Number.isInteger(n));
    seen.push(ids.join(','));
    return HttpResponse.json({ total: ids.length, items: ALL.filter((p) => ids.includes(p.id)) });
  });
}

function renderPage(entries = ['/compare?ids=6,5,4']) {
  return render(
    <MemoryRouter initialEntries={entries} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <LangProvider>
        <ComparePage />
      </LangProvider>
    </MemoryRouter>
  );
}

describe('ComparePage — ✕ ဖယ်ရှား', () => {
  // favorites က localStorage မှ ဖတ်သည် — test တစ်ခုခြင်း မှာ သီးခြား စတင်ရန်
  beforeEach(() => { localStorage.removeItem('umtk_favorites'); });

  it('removes the clicked column immediately and keeps the others', async () => {
    const seen = [];
    server.use(propertiesHandler(seen));
    const user = userEvent.setup();
    renderPage();

    // column သုံးခု ပေါ်လာသည် (ခေါင်းစဉ်ဖြင့် တစ်ခုစီ တစ်ခါသာ — ဇယား row များထဲတွင်လည်း ပါသေးသည်)
    expect(await screen.findByRole('link', { name: /ဒဂုံမြို့သစ်မြောက်ပိုင်း မြေကွက် ငှားရန်/ })).toBeTruthy();

    // ပထမ column ၏ ✕ ဖယ်ရှား
    const removeLinks = await screen.findAllByRole('link', { name: /ဖယ်ရှား/ });
    expect(removeLinks.length).toBe(3);
    await user.click(removeLinks[0]);

    // ⚠️ URL သာ မဟုတ် — ဇယားထဲမှ column က တကယ် ပျောက်ရမည် (မဖယ်သွားသည့် bug ၏ lock)
    await waitFor(() => {
      expect(screen.queryByText(/ဒဂုံမြို့သစ်မြောက်ပိုင်း မြေကွက် ငှားရန်/)).toBeNull();
    });
    expect(screen.getByText(/လှိုင်မြို့နယ် နေအိမ် အရောင်း/)).toBeTruthy();
    expect(screen.getByText(/သင်္ဃန်းကျွန်းမြို့နယ် ခြံမြေ အရောင်း/)).toBeTruthy();
    expect(screen.getAllByRole('link', { name: /ဖယ်ရှား/ }).length).toBe(2);

    // API က ကျန်သည့် ids များဖြင့် ပြန်ခေါ်သည်
    await waitFor(() => expect(seen).toContain('5,4'));
  });

  it('falls back to the favorites picker when the last column is removed', async () => {
    const seen = [];
    server.use(propertiesHandler(seen));
    const user = userEvent.setup();
    renderPage(['/compare?ids=6']);

    expect(await screen.findByRole('link', { name: /ဒဂုံမြို့သစ်မြောက်ပိုင်း မြေကွက် ငှားရန်/ })).toBeTruthy();
    await user.click(screen.getAllByRole('link', { name: /ဖယ်ရှား/ })[0]);

    // ids အားလုံး ကုန်လျှင် “Favorites ထဲမှ ရွေးပါ” အခြေအနေ ပြန်ရောက်သည် (တိတ်ဆိတ် မနေရ)
    expect(await screen.findByText(/Favorites ထဲမှ စာရင်း ၂-၃ ခု ရွေး၍ နှိုင်းယှဉ်နိုင်သည်/)).toBeTruthy();
    expect(screen.queryByRole('link', { name: /ဖယ်ရှား/ })).toBeNull();
  });

  it('offers the saved listings when no ids are given (favorites ရှိပါလျက် “မရှိသေးပါ” မပြရ)', async () => {
    // ❤️ ထဲ စာရင်း ရှိသည် — /compare သို့ ids မပါဘဲ ရောက်လျှင် ရွေးရန် စာရင်းများ ပေါ်ရမည်
    localStorage.setItem('umtk_favorites', JSON.stringify(['6', '5']));
    const seen = [];
    server.use(propertiesHandler(seen));
    renderPage(['/compare']);

    expect(await screen.findByText(/ဒဂုံမြို့သစ်မြောက်ပိုင်း မြေကွက် ငှားရန်/)).toBeTruthy();
    expect(screen.getByText(/လှိုင်မြို့နယ် နေအိမ် အရောင်း/)).toBeTruthy();
    expect(screen.queryByText(/သိမ်းထားသော စာရင်း မရှိသေးပါ/)).toBeNull();
    expect(seen).toContain('6,5');
  });
});
