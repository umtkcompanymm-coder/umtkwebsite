// ============================================================
//  🤖 AI Chat Bot — bot အဖြေ **စာသားထဲက** tag ကို နှိပ်လို့ရကြောင်း guard
// ------------------------------------------------------------
//  ဖောက်သည် တိုင်ချက် (၂၀၂၆-၁၀-၁၂) —
//    bot က “🏷 Tags …” အဖြေတွင် tag နာမည်များကို စာသားထဲ ဖော်ပြပြီး
//    “AI Chat Bot မှာ tag chip တွေကို နှိပ်ပြီး ရှာလို့ရပါတယ်” ဟု ဆိုသော်လည်း
//    **စာသားထဲက** tag ကို နှိပ်လို့ မရခဲ့ပါ — အောက်က chip စာရင်း (tag စာရင်း)
//    မှာသာ နှိပ်လို့ ရသည်။ ဤ test က အဖြေထဲက tag သည် ခလုတ် (.ai-tag-link) ဖြစ်ပြီး
//    နှိပ်လျှင် ထို tag ဖြင့် ရှာမှု (POST /api/public/ai/search) ကို တကယ် ခေါ်ကြောင်း စစ်သည်။
//
//  Run:  cd client && npx vitest run src/components/AIChatWidget.test.jsx
// ============================================================
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import AIChatWidget from './AIChatWidget.jsx';
import { LangProvider } from '../context/LangContext.jsx';

const TAG = 'ထောင့်ကွက်';
// server-side (server/src/lib/tagsAnswer.js) က ထုတ်ပေးသော အဖြေ ပုံစံအတိုင်း — tag ကို စာသားထဲ ဖော်ပြသည်
const TAGS_ANSWER = `🏷 Tags ဆိုတာ — အိမ်ခြံမြေရဲ့ အထူးလက္ခဏာတွေကို မှတ်သားထားတာပါ။\n\nဒီ website မှာ အခု ရှိတဲ့ tag (1 ခု) — ${TAG}\n\nAI Chat Bot မှာ အဖြေထဲက tag (သို့) အောက်က tag chip ကို နှိပ်ပြီး ရှာလို့ရပါတယ်။`;

// 📢 ကြော်ငြာ/ကြေညာချက် — test တစ်ခုချင်းအလိုက် (server payload: link + placement ပါလာသည်)
let anns = [];

const get = vi.fn(async (path) => {
  if (path === '/api/public/tags') return { items: [TAG] };
  if (path === '/api/public/chatbot-faqs') return { items: [], chips: ['🏷️ Tags(စုံစမ်း)'] };
  return {};
});
const post = vi.fn(async (path) => {
  if (path === '/api/public/ai/search') {
    return { query: '', filters: {}, count: 0, items: [], content: { answer: TAGS_ANSWER, featureAnswer: true, announcements: anns } };
  }
  return {};
});

vi.mock('../api.js', () => ({
  api: { get: (...a) => get(...a), post: (...a) => post(...a), put: vi.fn(async () => ({})), del: vi.fn(async () => ({})) },
  thumbUrl: (x) => x,
}));

// လမ်းကြောင်း ရွေ့/မရွေ့ စစ်ရန် probe (MemoryRouter ထဲ)
function PathProbe() {
  const { pathname } = useLocation();
  return <div data-testid="path">{pathname}</div>;
}

function renderWidget() {
  return render(
    <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <LangProvider>
        <AIChatWidget />
        <Routes>
          <Route path="*" element={<PathProbe />} />
        </Routes>
      </LangProvider>
    </MemoryRouter>
  );
}

const pathNow = () => screen.getByTestId('path').textContent;

/** bot အဖြေ (ကြော်ငြာ ကတ် ပါသော) ကို ပြပြီးသား အခြေအနေ */
async function openWithAnnouncement() {
  renderWidget();
  fireEvent.click(document.querySelector('.ai-chat-fab'));
  await waitFor(() => expect(screen.getByText(`🏷️ ${TAG}`)).toBeTruthy());
  fireEvent.click(screen.getByText('🏷️ Tags(စုံစမ်း)'));
  return waitFor(() => expect(document.querySelector('.ai-ann-card')).toBeTruthy());
}

/** panel ဖွင့်ပြီး bot အဖြေ (tag စာသား ပါသော) ကို ပြပြီးသား အခြေအနေ ရောက်စေရန် */
async function openWithTagsAnswer() {
  renderWidget();
  fireEvent.click(document.querySelector('.ai-chat-fab'));
  // tag chip — တကယ် ရှိသော tag (DB) မှ လာသည်
  await waitFor(() => expect(screen.getByText(`🏷️ ${TAG}`)).toBeTruthy());
  // tag အကြောင်း မေးလိုက်သည် (Admin chip) → bot က tag စာသား ပါသော အဖြေ ပြန်သည်
  fireEvent.click(screen.getByText('🏷️ Tags(စုံစမ်း)'));
  return waitFor(() => expect(document.querySelector('.ai-msg.bot .ai-tag-link')).toBeTruthy());
}

describe('AIChatWidget — bot အဖြေ စာသားထဲက tag ကို နှိပ်နိုင်သည်', () => {
  beforeEach(() => { get.mockClear(); post.mockClear(); anns = []; });

  it('အဖြေထဲ ပါလာသော tag သည် ခလုတ် (.ai-tag-link) အဖြစ် ပေါ်သည် (စာသား ဆုံးရှုံးမှု မရှိ)', async () => {
    await openWithTagsAnswer();
    const chip = document.querySelector('.ai-msg.bot .ai-tag-link');
    expect(chip.textContent).toBe(TAG);
    // ခလုတ်သည် panel အတွင်း အလိုအလျောက် ပြ — နှိပ်လို့ရသော အခြေအနေတွင် ရှိသည်
    expect(chip.disabled).toBe(false);
    // segment များ ပြန်ပေါင်းလျှင် မူရင်း အဖြေ စာသား အတိအကျ (စာလုံး မပျောက်ရ)
    const bubble = chip.closest('.ai-msg-text');
    expect(bubble.textContent).toBe(TAGS_ANSWER);
  });

  it('tag ခလုတ်ကို နှိပ်လျှင် ထို tag ဖြင့် ရှာမှု ခေါ်သည် (အောက်က chip နှင့် တူညီသော ရလဒ်)', async () => {
    await openWithTagsAnswer();
    post.mockClear();
    fireEvent.click(document.querySelector('.ai-msg.bot .ai-tag-link'));
    await waitFor(() => expect(post).toHaveBeenCalled());
    const [path, body] = post.mock.calls[0];
    expect(path).toBe('/api/public/ai/search');
    expect(body).toEqual({ query: TAG }, 'tag စာသားအတိုင်း ရှာရမည် (မွမ်းမံ/ဖြတ်တောက် မလုပ်ရ)');
    // ဖောက်သည် ရိုက်သည့် စာသားအဖြစ် မှတ်တမ်း ဝင်သည် (နောက်ဆုံး user bubble)
    const userBubbles = () => [...document.querySelectorAll('.ai-msg.user .ai-msg-text')];
    await waitFor(() => expect(userBubbles().pop().textContent).toBe(TAG));
  });

  it('ဖောက်သည် ရိုက်သည့် စာသားထဲက tag ကို မခွဲရ (bot အဖြေတွင်သာ ခလုတ် ဖြစ်ရမည်)', async () => {
    await openWithTagsAnswer();
    fireEvent.click(document.querySelector('.ai-msg.bot .ai-tag-link'));
    await waitFor(() => expect(document.querySelector('.ai-msg.user .ai-msg-text')).toBeTruthy());
    expect(document.querySelector('.ai-msg.user .ai-tag-link'), 'ဖောက်သည် စာသားတွင် ခလုတ် မဖြစ်ရ').toBeNull();
  });

  it('tag chip စာရင်း (အောက်ခြေ) သည် မူလအတိုင်း အလုပ်လုပ်သည် (regression)', async () => {
    renderWidget();
    fireEvent.click(document.querySelector('.ai-chat-fab'));
    await waitFor(() => expect(screen.getByText(`🏷️ ${TAG}`)).toBeTruthy());
    post.mockClear();
    fireEvent.click(screen.getByText(`🏷️ ${TAG}`));
    await waitFor(() => expect(post).toHaveBeenCalled());
    expect(post.mock.calls[0][1]).toEqual({ query: TAG });
  });
});

// ============================================================
//  📢 ကြော်ငြာ/ကြေညာချက် ကတ် — နှိပ်လို့ရကြောင်း guard
// ------------------------------------------------------------
//  ဖောက်သည် တိုင်ချက် (၂၀၂၆-၁၀-၁၂): “အဲ့မှာ Click လုပ်လို့မရဘူး … AI Chat bot မှာပြောတာ” —
//  ကြေညာချက် ကတ်သည် `<div style={{ cursor: 'default' }}>` (onClick မပါ) ဖြစ်သဖြင့်
//  နှိပ်လျှင် ဘာမှ မဖြစ်ခဲ့သည် — AdCard (သတင်းကတ်) နှင့် CustomerBell တို့တွင်မူ နှိပ်လို့ရသည်။
//
//  ယခု — ကတ်သည် **ခလုတ်** ဖြစ်ပြီး link အလိုက် ရောက်သည် (အတွင်း → SPA · အပြင် → tab အသစ် ·
//  link မရှိ → /ad/:placement)။
// ============================================================
describe('AIChatWidget — 📢 ကြော်ငြာ ကတ် နှိပ်လို့ရသည်', () => {
  beforeEach(() => { get.mockClear(); post.mockClear(); anns = []; });

  it('ကတ်သည် ခလုတ် ဖြစ်ပြီး “ကြည့်ရန် →” လမ်းညွှန် ပါသည်', async () => {
    anns = [{ id: 7, title: 'မြေကွက် ရောင်းရန်', message: 'သန်လျင်မြို့နယ်တွင် မြေကွက်', link: '/listing', placement: 'news' }];
    await openWithAnnouncement();
    const card = document.querySelector('.ai-ann-card');
    expect(card.tagName, 'ကတ်သည် ခလုတ် ဖြစ်ရမည် (div cursor:default မဖြစ်ရ)').toBe('BUTTON');
    expect(card.disabled).toBe(false);
    expect(card.textContent).toContain('ကြည့်ရန်');
  });

  it('အတွင်း link (/listing) — နှိပ်လျှင် ထို စာမျက်နှာသို့ SPA အတွင်း ရောက်သည်', async () => {
    anns = [{ id: 7, title: 'မြေကွက် ရောင်းရန်', message: '…', link: '/listing', placement: 'news' }];
    await openWithAnnouncement();
    fireEvent.click(document.querySelector('.ai-ann-card'));
    await waitFor(() => expect(pathNow()).toBe('/listing'));
  });

  it('အပြင် link (https) — tab အသစ်ဖြင့် ဖွင့်ပြီး SPA အတွင်း မရွေ့ရ', async () => {
    anns = [{ id: 8, title: 'သတင်း', message: '…', link: 'https://example.com/news', placement: 'news' }];
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    await openWithAnnouncement();
    fireEvent.click(document.querySelector('.ai-ann-card'));
    expect(open).toHaveBeenCalledWith('https://example.com/news', '_blank', expect.stringContaining('noopener'));
    expect(pathNow()).toBe('/');
    open.mockRestore();
  });

  it('link မပါလျှင် ထို ကြော်ငြာ နေရာ (/ad/:placement) သို့ ရောက်သည်', async () => {
    anns = [{ id: 9, title: 'နေအိမ် အရောင်း', message: '…', link: '', placement: 'banner' }];
    await openWithAnnouncement();
    fireEvent.click(document.querySelector('.ai-ann-card'));
    await waitFor(() => expect(pathNow()).toBe('/ad/banner'));
  });

  it('link ရော placement ပါ မပါလျှင် /ad/news သို့ (အဟောင်း payload — bot မကျိုးရ)', async () => {
    anns = [{ id: 10, title: 'သတင်း အသစ်', message: '…', link: '', placement: '' }];
    await openWithAnnouncement();
    fireEvent.click(document.querySelector('.ai-ann-card'));
    await waitFor(() => expect(pathNow()).toBe('/ad/news'));
  });
});
