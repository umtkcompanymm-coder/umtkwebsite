// ============================================================
//  🌐 ဘာသာပြန် လုပ်ငန်းခွင် (Translations) — Admin စာမျက်နှာ test
//
//  ကာကွယ်သည့် အချက် ၃ ခု —
//   ၁။ ဘာသာပြန် ရိုက်ထည့်လိုက်လျှင် PUT /api/translations/bulk သို့ **မှန်ကန်သော shape**
//      (table · id · i18n.en/zh) ဖြင့် ပို့ရသည် — id က integer ပြန်ဖြစ်ရမည် (string မဖြစ်ရ)
//   ၂။ ✨ AI က **အကြံပြုချက် သာ** ဖြည့်ရသည် — သူ့အလိုလို မသိမ်းရ (PUT မခေါ်ရ)
//   ၃။ Gemini key မရှိလျှင် (ai.enabled=false) AI က ဖောင်ထဲ မထည့်ရ (မြန်မာစာ ပျက်မသွားစေရ)
// ============================================================
import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { http, HttpResponse } from 'msw';
import { server } from '../../test/server.js';
import Translations from './Translations.jsx';
import { LangProvider } from '../../context/LangContext.jsx';
import { ToastProvider } from '../../components/Toast.jsx';

const COVERAGE = {
  langs: ['en', 'zh'],
  ai: { enabled: true },
  groups: [
    {
      table: 'announcements',
      label: 'ကြော်ငြာ/သတင်း (Banner)',
      permission: 'announcements.manage',
      fields: ['title', 'message'],
      total: 1,
      missing: { en: 2, zh: 2 },
      items: [
        {
          id: 8,
          ref: 'ဈေးကွက် သတင်း',
          base: { title: 'ဈေးကွက် သတင်း', message: 'မြန်မာ မူရင်း စာ' },
          i18n: {},
          missing: { en: ['title', 'message'], zh: ['title', 'message'] },
        },
      ],
    },
  ],
};

const sent = { puts: [], ais: 0 };

function baseHandlers({ aiEnabled = true } = {}) {
  return [
    http.get('/api/translations/coverage', () =>
      HttpResponse.json({ ...COVERAGE, ai: { enabled: aiEnabled } })),
    http.put('/api/translations/bulk', async ({ request }) => {
      sent.puts.push(await request.json());
      const body = sent.puts[sent.puts.length - 1];
      return HttpResponse.json({ ok: true, saved: body.entries.length, skipped: [] });
    }),
    http.post('/api/translations/ai', () => {
      sent.ais += 1;
      // ⚠️ aiEnabled=false ဖြစ်လျှင် server က suggestion လုံးဝ မပေးပါ (key မရှိလို့) —
      // mock ကလည်း ထိုအတိုင်း ပြန်ရမည် (မဟုတ်လျှင် test က တကယ့် အပြုအမူကို မစစ်တော့ပါ)
      return HttpResponse.json({
        ai: { enabled: aiEnabled },
        langs: ['en', 'zh'],
        suggestions: aiEnabled
          ? { 'announcements:8': { en: { title: 'Market news' }, zh: { title: '市场新闻' } } }
          : {},
        errors: [],
        note: aiEnabled ? '' : 'Gemini API key မရှိသေးပါ',
      });
    }),
  ];
}

function renderPage() {
  return render(
    <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <LangProvider>
        <ToastProvider>
          <Translations />
        </ToastProvider>
      </LangProvider>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  sent.puts.length = 0;
  sent.ais = 0;
});

describe('🌐 ဘာသာပြန် လုပ်ငန်းခွင်', () => {
  it('မြန်မာမူရင်း စာသားနှင့် English/中文 အကွက်များကို ပြသည်', async () => {
    server.use(...baseHandlers());
    renderPage();
    // အတန်း အမည်နှင့် မူရင်းစာသား — နှစ်နေရာစလုံးတွင် ပေါ်သည် (များစွာ တွေ့လျှင် getAll သုံးရမည်)
    expect((await screen.findAllByText('ဈေးကွက် သတင်း')).length).toBeGreaterThan(0);
    expect((await screen.findAllByText('မြန်မာ မူရင်း စာ')).length).toBeGreaterThan(0);
    expect(screen.getAllByPlaceholderText('English — English translation…').length).toBe(2);
    expect(screen.getAllByPlaceholderText('中文 — 中文翻译…').length).toBe(2);
  });

  it('ရိုက်ထည့်ပြီး Save နှိပ်လျှင် table · id (integer) · i18n ဖြင့် ပို့သည်', async () => {
    server.use(...baseHandlers());
    const user = userEvent.setup();
    renderPage();

    const enInputs = await screen.findAllByPlaceholderText('English — English translation…');
    await user.type(enInputs[0], 'Market news');
    // 中文 အကွက်ကို ဗလာ ထားသည် — i18n.zh ပါလာလျှင် (မဖြစ်ရ) မြန်မာစာ ဖုံးနိုင်သည်
    // Save ခလုတ် ၂ ခု ရှိသည် (ထိပ်ပိုင်း + အောက်ကပ် toolbar) — ပထမတစ်ခုကို နှိပ်သည်
    await user.click(screen.getAllByRole('button', { name: /^သိမ်းမည်/ })[0]);

    await waitFor(() => expect(sent.puts.length).toBe(1));
    const entry = sent.puts[0].entries[0];
    expect(entry.table).toBe('announcements');
    expect(entry.id).toBe(8); // integer ဖြစ်ရမည် (string '8' မဖြစ်ရ)
    expect(entry.i18n).toEqual({ en: { title: 'Market news' } });
    expect(entry.i18n.zh).toBeUndefined(); // ဗလာ အကွက် မပို့ရ
  });

  it('✨ AI — အကြံပြုချက် ဖောင်ထဲ ဖြည့်သည်၊ ဒါပေမယ့် သူ့အလိုလို မသိမ်းရ', async () => {
    server.use(...baseHandlers());
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole('button', { name: '✨ AI' }));
    await waitFor(() => expect(sent.ais).toBe(1));
    await waitFor(() => {
      const input = screen.getAllByPlaceholderText('English — English translation…')[0];
      expect(input.value).toBe('Market news');
    });
    // ⚠️ AI က DB ထဲ မထိရ — Save မနှိပ်မချင်း PUT မခေါ်ရ
    expect(sent.puts.length).toBe(0);
  });

  it('Gemini key မရှိလျှင် AI က ဖောင်ထဲ မထည့်ရ (မြန်မာစာ မပျောက်ရ)', async () => {
    server.use(...baseHandlers({ aiEnabled: false }));
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole('button', { name: '✨ AI' }));
    await waitFor(() => expect(sent.ais).toBe(1));
    const input = screen.getAllByPlaceholderText('English — English translation…')[0];
    expect(input.value).toBe(''); // ဘာမှ မဖြည့်ရ
    expect(sent.puts.length).toBe(0);
  });
});
