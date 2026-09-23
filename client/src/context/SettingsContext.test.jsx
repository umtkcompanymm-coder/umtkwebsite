// ============================================================
//  Regression — ဘာသာစကား ပြောင်းလျှင် settings လည်း လိုက်ပြောင်းရမည်
// ------------------------------------------------------------
//  ဖြစ်ခဲ့သည့် အမှား: /api/settings သည် ?lang= အလိုက် address · open_hours · tagline · about
//  များကို ဘာသာပြန်ပြသော်လည်း SettingsProvider သည် **ဘာသာစကားကို မချိတ်ထားခဲ့ပါ**
//  (fetch effect က location.pathname ကိုသာ မှီသည်)။ ထို့ကြောင့် 中文 ဖတ်ပြီး English/မြန်မာ
//  ပြောင်းလျှင် footer မှ ဆက်သွယ်ရန် အချက်အလက် · ဖွင့်ချိန် · နိဒါန်း များသည် 中文 လိုပဲ
//  ကျန်နေသည် (reload လုပ်မှ ပြန်မှန်သည် — ထိုအခါတွင်လည်း ဘာသာစကား မခွဲထားသည့် cache ကြောင့်
//  ခဏ ဆက်ကျန်နိုင်သည်)။
//  ဤ test က ① ဘာသာစကား ပြောင်းတိုင်း ?lang= အသစ်ဖြင့် ပြန်ဆွဲကြောင်း ② cache များသည်
//  ဘာသာစကား အလိုက် ခွဲထားကြောင်း ③ ယခင် (မခွဲထားသည့်) cache များ ရှင်းလင်းကြောင်း စစ်သည်။
// ============================================================
import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { server } from '../test/server.js';
import { LangProvider, useLang } from './LangContext.jsx';
import { SettingsProvider, useSettings } from './SettingsContext.jsx';

// ဘာသာစကား တစ်ခုစီအတွက် server က ပြန်သည့် (ဘာသာပြန်) address
const ADDRESS = { my: 'မြန်မာ လိပ်စာ', en: 'English address', zh: '中文地址' };

function Probe() {
  const { lang, setLang } = useLang();
  const { settings } = useSettings();
  return (
    <div>
      <span data-testid="lang">{lang}</span>
      <span data-testid="addr">{settings?.address || '(none)'}</span>
      <button onClick={() => setLang('en')}>to-en</button>
      <button onClick={() => setLang('zh')}>to-zh</button>
      <button onClick={() => setLang('my')}>to-my</button>
    </div>
  );
}

const renderApp = () => render(
  <LangProvider>
    <SettingsProvider>
      <Probe />
    </SettingsProvider>
  </LangProvider>
);

beforeEach(() => {
  localStorage.clear();
  // ?lang= အလိုက် ဘာသာပြန် ပြန်သည့် server ကို တူသည် (api.js က ?lang= တပ်ပေးသည်)
  server.use(
    http.get('/api/settings', ({ request }) => {
      const lang = new URL(request.url).searchParams.get('lang') || 'my';
      return HttpResponse.json({ settings: { address: ADDRESS[lang], company_name: 'Test Co' } });
    })
  );
});

describe('SettingsProvider — ဘာသာစကား လိုက်ပြောင်းခြင်း', () => {
  it('ပထမဆုံး load — default (မြန်မာ) တန်ဖိုး ပြသည်', async () => {
    renderApp();
    await waitFor(() => expect(screen.getByTestId('addr').textContent).toBe(ADDRESS.my));
    expect(screen.getByTestId('lang').textContent).toBe('my');
  });

  it('English ပြောင်းလျှင် settings သည် English သို့ ချက်ချင်း လိုက်သည် (reload မလို)', async () => {
    const user = userEvent.setup();
    renderApp();
    await waitFor(() => expect(screen.getByTestId('addr').textContent).toBe(ADDRESS.my));

    await user.click(screen.getByText('to-en'));
    await waitFor(() => expect(screen.getByTestId('addr').textContent).toBe(ADDRESS.en));
  });

  it('中文 → English → မြန်မာ အစဉ်လိုက် ပြောင်းလည်း တိုင်း မှန်သည် (cache ကြောင့် မကျန်)', async () => {
    const user = userEvent.setup();
    renderApp();
    await waitFor(() => expect(screen.getByTestId('addr').textContent).toBe(ADDRESS.my));

    await user.click(screen.getByText('to-zh'));
    await waitFor(() => expect(screen.getByTestId('addr').textContent).toBe(ADDRESS.zh));

    await user.click(screen.getByText('to-en'));
    await waitFor(() => expect(screen.getByTestId('addr').textContent).toBe(ADDRESS.en));

    // ပြန်လည် — 中文 cache သည် 中文 တန်ဖိုးသာ ပြန်ရမည် (English ကို မယူရ)
    await user.click(screen.getByText('to-zh'));
    await waitFor(() => expect(screen.getByTestId('addr').textContent).toBe(ADDRESS.zh));

    await user.click(screen.getByText('to-my'));
    await waitFor(() => expect(screen.getByTestId('addr').textContent).toBe(ADDRESS.my));
  });

  it('cache များသည် ဘာသာစကား အလိုက် ခွဲထားပြီး ယခင်စနစ်က cache များ ရှင်းလင်းသည်', async () => {
    // ယခင် (ဘာသာစကား မခွဲထားသည့်) cache — 中文 ကျန်ခဲ့သည့် တန်ဖိုးဖြင့် ပြည့်ထားကြည့်
    localStorage.setItem('re_brand_cache', JSON.stringify({ name: 'X', address: ADDRESS.zh }));
    localStorage.setItem('re_settings_cache', JSON.stringify({ ts: Date.now(), data: { address: ADDRESS.zh } }));

    const user = userEvent.setup();
    renderApp();
    await waitFor(() => expect(screen.getByTestId('addr').textContent).toBe(ADDRESS.my));

    await user.click(screen.getByText('to-zh'));
    await waitFor(() => expect(screen.getByTestId('addr').textContent).toBe(ADDRESS.zh));

    // English UI သည် 中文 cache ကို လုံးဝ မယူရ
    await user.click(screen.getByText('to-en'));
    await waitFor(() => expect(screen.getByTestId('addr').textContent).toBe(ADDRESS.en));

    // ဘာသာစကား အလိုက် key များ ဖြစ်လာပြီး ယခင် key များ ဖယ်ရှားခံရသည်
    expect(localStorage.getItem('re_settings_cache_en')).toBeTruthy();
    expect(localStorage.getItem('re_settings_cache_zh')).toBeTruthy();
    expect(localStorage.getItem('re_brand_cache_en')).toBeTruthy();
    expect(localStorage.getItem('re_settings_cache')).toBeNull();
    expect(localStorage.getItem('re_brand_cache')).toBeNull();
    // English cache ထဲ English တန်ဖိုးသာ ပါရမည်
    expect(JSON.parse(localStorage.getItem('re_settings_cache_en')).data.address).toBe(ADDRESS.en);
  });
});

// ============================================================
//  Regression — secrets ကို localStorage ထဲ ဘယ်တော့မှ မ ရေးရ
// ------------------------------------------------------------
//  ဖြစ်ခဲ့သည့် drift: SettingsContext ၏ SETTINGS_CACHE_STRIP သည် server ၏ SMTP_PRIVATE_KEYS
//  နှင့်သာ ကိုက်ပြီး CREDENTIAL_KEYS (tg_token · mega_password · gemini_api_key ·
//  google_maps_api_key) ကို မ ဖြည့်ခဲ့ပါ။ admin session cookie ပါသော request တွင် server က
//  ထို secrets များ ပြန်သဖြင့် cache ထဲ plaintext ရောက်ခဲ့သည် (comment က "secrets က memory
//  ထဲသာ" ဟု ဆိုသည်နှင့် လွဲနေသည်)။
// ============================================================
describe('SettingsProvider — secrets ကို localStorage ထဲ မ သိမ်းရ', () => {
  const SECRET_KEYS = ['smtp_pass', 'mail_api_key', 'tg_token', 'mega_password', 'gemini_api_key', 'google_maps_api_key'];

  it('admin အတွက် ပြန်လာသော full payload ထဲက secrets များသည် cache ထဲ မ ကျရ', async () => {
    server.use(
      http.get('/api/settings', () => HttpResponse.json({
        settings: {
          company_name: 'Test Co', address: ADDRESS.my,
          smtp_enabled: '1', smtp_pass: 'abcd efgh ijkl mnop', mail_api_key: 'mail-key',
          tg_token: '123456:ABC-DEF', mega_password: 'mega-pw',
          gemini_api_key: 'AIzaSyTESTKEY000', google_maps_api_key: 'gmaps-key',
          logo_data: 'data:image/png;base64,AAAA',
        },
      })),
    );
    renderApp();
    await waitFor(() => expect(screen.getByTestId('addr').textContent).toBe(ADDRESS.my));

    const raw = localStorage.getItem('re_settings_cache_my');
    expect(raw).toBeTruthy();
    const cached = JSON.parse(raw).data;
    for (const k of [...SECRET_KEYS, 'logo_data']) {
      expect(cached[k], `${k} သည် cache ထဲ မ ပါရ`).toBeUndefined();
    }
    // လျှို့ဝှက်မဟုတ်သော field များကိုမူ ဆက်သိမ်းရမည် (settings ပြန်မဆွဲရန် cache က လိုအပ်သည်)
    expect(cached.company_name).toBe('Test Co');
  });
});
