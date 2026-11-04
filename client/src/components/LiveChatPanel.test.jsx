// ============================================================
// 💬 LiveChatPanel — ဖောက်သည် ဘက် စကားပြောခန်း (polling)
//
//  စစ်သည့် အချက်များ —
//   · စကားပြောခန်း မရှိသေးလျှင် နာမည်/ဖုန်း ပုံစံ ပြသည် · ပို့လိုက်လျှင် POST /api/public/chat/start
//   · token ရလျှင် စာများ ဆွဲယူပြီး ဝန်ထမ်း ပြန်ချက်ကို ပြသည် (poll)
//   · စာ ရိုက်ပို့လျှင် POST /api/public/chat/:token/messages · DOM တွင် ချက်ချင်း ပေါ်
//   · 🟢 staff_online အပေါ် မူတည်၍ “ဝန်ထမ်း အွန်လိုင်း / အော့ဖ်လိုင်း” ပြသည် (အမြဲ အွန်လိုင်း မဟုတ်ရ)
//   · ⚙️ sender='system' စာ (အလုပ်ချိန်ပြင် ပြန်ကြားစာ) ကို ဝန်ထမ်းစာနှင့် မရောရ
//
//  Run:  cd client && npx vitest run src/components/LiveChatPanel.test.jsx
// ============================================================
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import LiveChatPanel from './LiveChatPanel.jsx';
import { LangProvider } from '../context/LangContext.jsx';

const TOKEN = 'a'.repeat(48);
const STAFF_REPLY = { id: 7, sender: 'staff', sender_name: 'ဆရာမ', body: 'မင်္ဂလာပါ — ဘာကူညီပေးရမလဲ', created_at: new Date().toISOString() };

const SYSTEM_MSG = { id: 8, sender: 'system', sender_name: '', body: 'ယခု အလုပ်ချိန် ပြင် ဖြစ်နေပါသည် — စာ ထားခဲ့နိုင်ပါသည်။', created_at: new Date().toISOString() };

// 🟢 server မှ ပြန်သည့် ပစ္စုပ္ပန် ဝန်ထမ်း အခြေအနေ (test တစ်ခုစီ ပြောင်းနိုင်)
let staffOnline = true;
let extraMsgs = [];
const get = vi.fn(async () => ({ thread: { status: 'open' }, staff_online: staffOnline, messages: [...extraMsgs, STAFF_REPLY] }));
const post = vi.fn(async (path, body) => {
  if (path === '/api/public/chat/start') {
    return { token: TOKEN, thread: { status: 'open', visitor_name: body.name }, message: { id: 1, sender: 'visitor', body: body.message, created_at: new Date().toISOString() } };
  }
  return { message: { id: 9, sender: 'visitor', sender_name: '', body: body.body, created_at: new Date().toISOString() } };
});

vi.mock('../api.js', () => ({
  api: { get: (...a) => get(...a), post: (...a) => post(...a) },
}));

function renderPanel(props = {}) {
  return render(
    <LangProvider>
      <LiveChatPanel {...props} />
    </LangProvider>
  );
}

describe('💬 LiveChatPanel', () => {
  beforeEach(() => {
    get.mockClear();
    post.mockClear();
    localStorage.clear();
    staffOnline = true;
    extraMsgs = [];
  });

  it('နာမည်/ဖုန်း ထည့်ပြီး စတင်လျှင် start ကို ခေါ်ပြီး ဝန်ထမ်း ပြန်ချက် ပေါ်သည်', async () => {
    renderPanel();

    fireEvent.change(screen.getByPlaceholderText('နာမည်'), { target: { value: 'ကိုစိမ်း' } });
    fireEvent.change(screen.getByPlaceholderText('ဖုန်းနံပါတ်'), { target: { value: '09123456789' } });
    fireEvent.click(screen.getByRole('button', { name: /စကားပြော စတင်မည်/ }));

    await waitFor(() => expect(post).toHaveBeenCalledWith('/api/public/chat/start', expect.objectContaining({
      name: 'ကိုစိမ်း', phone: '09123456789',
    })));

    // token သိမ်းပြီး poll → ဝန်ထမ်း စာ
    await waitFor(() => expect(screen.getByText(STAFF_REPLY.body)).toBeTruthy());
    expect(get.mock.calls[0][0]).toContain(`/api/public/chat/${TOKEN}/messages`);
    expect(localStorage.getItem('umtk:livechat')).toContain(TOKEN);
  });

  it('စာ ရိုက်ပို့လျှင် messages endpoint ကို ခေါ်ပြီး ချက်ချင်း ပေါ်သည်', async () => {
    localStorage.setItem('umtk:livechat', JSON.stringify({ token: TOKEN, name: 'ကိုစိမ်း', phone: '09123456789' }));
    renderPanel();

    await waitFor(() => expect(screen.getByText(STAFF_REPLY.body)).toBeTruthy());

    fireEvent.change(screen.getByPlaceholderText('စာ ရိုက်ပါ…'), { target: { value: 'ဈေးနှုန်း မေးချင်ပါတယ်' } });
    fireEvent.click(screen.getByRole('button', { name: 'ပို့မည်' }));

    await waitFor(() => expect(post).toHaveBeenCalledWith(
      `/api/public/chat/${TOKEN}/messages`,
      { body: 'ဈေးနှုန်း မေးချင်ပါတယ်' }
    ));
    await waitFor(() => expect(screen.getByText('ဈေးနှုန်း မေးချင်ပါတယ်')).toBeTruthy());
  });

  it('🟢 ဝန်ထမ်း အွန်လိုင်း/အော့ဖ်လိုင်းကို တကယ့် အခြေအနေအတိုင်း ပြသည်', async () => {
    localStorage.setItem('umtk:livechat', JSON.stringify({ token: TOKEN, name: 'ကိုစိမ်း', phone: '09123456789' }));
    const first = renderPanel();
    await waitFor(() => expect(screen.getByText('ဝန်ထမ်း အွန်လိုင်း')).toBeTruthy());
    first.unmount();

    // ဝန်ထမ်း အားလုံး အော့ဖ်လိုင်း ဖြစ်သွားလျှင် “အွန်လိုင်း” ဟု မပြရ
    staffOnline = false;
    renderPanel();
    await waitFor(() => expect(screen.getByText('ဝန်ထမ်း အော့ဖ်လိုင်း — စာ ထားခဲ့နိုင်ပါသည်')).toBeTruthy());
    expect(screen.queryByText('ဝန်ထမ်း အွန်လိုင်း')).toBeNull();
  });

  it('⚙️ အလုပ်ချိန်ပြင် စနစ် စာကို သီးသန့် ပြသည်', async () => {
    localStorage.setItem('umtk:livechat', JSON.stringify({ token: TOKEN, name: 'ကိုစိမ်း', phone: '09123456789' }));
    staffOnline = false;
    extraMsgs = [SYSTEM_MSG];
    const { container } = renderPanel();

    await waitFor(() => expect(container.querySelector('.lc-system')).toBeTruthy());
    expect(container.querySelector('.lc-system').textContent).toContain('အလုပ်ချိန် ပြင်');
  });
});
