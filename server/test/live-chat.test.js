// ============================================================
// 💬 Website Live Chat — public (token) + ဝန်ထမ်း (chat.manage) route များ
//
//  စစ်သည့် အချက်များ —
//   · POST /api/public/chat/start  — နာမည်/ဖုန်း မပါလျှင် 400 · မှန်လျှင် 201 + token
//   · GET  /api/public/chat/:token/messages — token မှားလျှင် 404 (id ခန့်မှန်း၍ မရ)
//   · POST /api/public/chat/:token/messages — ဖောက်သည် စာ သိမ်း · staff_unread တိုး
//   · /api/live-chat/* — login မပါ 401 · chat.manage မရှိသော staff 403
//   · ဝန်ထမ်း ပြန်ချက် → ဖောက်သည် poll တွင် မြင်ရ · unread-count ပြန်သုည
//   · ပိတ်ထားသော ခန်းသို့ ဖောက်သည် စာပို့ → 409
//   · 🟢 038 — presence heartbeat မရှိလျှင် staff_online=false + အလုပ်ချိန်ပြင် စနစ်စာ (တစ်ကြိမ်သာ)
//   · 🤝 038 — လက်ခံ/လွှတ် (assign) · စာရင်းတွင် assignee_name ပြန်
// ============================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  setupTestDb, dropTestDb, startTestServer, stopTestServer, login, request,
} from './helpers.js';

let port, admin, adminCsrf, staff, staffCsrf;
const TOKEN_RE = /^[a-f0-9]{48}$/;

describe('💬 /api/public/chat + /api/live-chat', () => {
  before(async () => {
    await setupTestDb();
    port = await startTestServer();
    const [a, s] = await Promise.all([
      login(port, 'admin', 'admin123'),
      login(port, 'staff', 'staff123'),
    ]);
    admin = a.cookie;
    adminCsrf = a.csrf;
    staff = s.cookie;
    staffCsrf = s.csrf;
  });
  after(async () => {
    await stopTestServer();
    await dropTestDb();
  });

  const startChat = async (body = {}) => request(port, '/api/public/chat/start', {
    method: 'POST',
    body: { name: 'ကိုစိမ်း', phone: '09123456789', message: 'ဈေးနှုန်း သိချင်ပါတယ်', ...body },
  });

  it('start — နာမည် မပါလျှင် 400 · မှန်လျှင် 201 + token', async () => {
    const bad = await startChat({ name: '' });
    assert.equal(bad.status, 400);

    const ok = await startChat();
    assert.equal(ok.status, 201);
    assert.match(ok.body.token, TOKEN_RE);
    assert.equal(ok.body.thread.visitor_name, 'ကိုစိမ်း');
    assert.equal(ok.body.message.sender, 'visitor');
    // 🔐 ဖုန်းနံပါတ် ပြန်မပါ (response တွင် မလို)
    assert.equal(ok.body.thread.visitor_phone, undefined);
  });

  it('messages — token မှားလျှင် 404 · မှန်လျှင် ဖောက်သည် စာ ပြန်ရ', async () => {
    const { body } = await startChat();
    const wrong = await request(port, '/api/public/chat/deadbeef/messages');
    assert.equal(wrong.status, 404);

    const r = await request(port, `/api/public/chat/${body.token}/messages?after=0`);
    assert.equal(r.status, 200);
    // ဝန်ထမ်း အွန်လိုင်း မရှိသေးသဖြင့် စနစ် စာ (အလုပ်ချိန်ပြင် ပြန်ကြားစာ) ပါလာသည်
    const visitorMsgs = r.body.messages.filter((m) => m.sender === 'visitor');
    assert.equal(visitorMsgs.length, 1);
    assert.equal(visitorMsgs[0].body, 'ဈေးနှုန်း သိချင်ပါတယ်');
    assert.equal(r.body.thread.status, 'open');
    // 🟢 presence မရှိသေးလျှင် အော့ဖ်လိုင်း — widget က “အွန်လိုင်း” ဟု မပြရ
    assert.equal(r.body.staff_online, false);

    // after=<id> — ပြီးသား စာ ပြန်မပါ
    const after = await request(port, `/api/public/chat/${body.token}/messages?after=${body.message.id}`);
    assert.equal(after.body.messages.filter((m) => m.sender === 'visitor').length, 0);
  });

  it('🍊 အလုပ်ချိန်ပြင် — စနစ် ပြန်ကြားစာ တစ်ကြိမ်သာ (cooldown)', async () => {
    const { body } = await startChat({ name: 'ညသမား', message: 'အခု ရှိလား' });
    const t1 = await request(port, `/api/public/chat/${body.token}/messages?after=0`);
    const sys1 = t1.body.messages.filter((m) => m.sender === 'system');
    assert.equal(sys1.length, 1, 'အော့ဖ်လိုင်း စနစ်စာ တစ်စောင် ရမည်');
    assert.match(sys1[0].body, /အလုပ်ချိန် ပြင်/);

    // ထပ် စာ ပို့လျှင် cooldown အတွင်း စနစ်စာ ထပ် မပေါ်ရ
    const sent = await request(port, `/api/public/chat/${body.token}/messages`, {
      method: 'POST', body: { body: 'ထပ် မေးချင်ပါတယ်' },
    });
    assert.equal(sent.status, 201);
    const t2 = await request(port, `/api/public/chat/${body.token}/messages?after=0`);
    assert.equal(t2.body.messages.filter((m) => m.sender === 'system').length, 1);
  });

  it('🟢 presence heartbeat — ဝန်ထမ်း အွန်လိုင်း ဖြစ်သွားလျှင် စနစ်စာ မပို့တော့', async () => {
    const beat = await request(port, '/api/live-chat/presence', {
      method: 'POST', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
    });
    assert.equal(beat.status, 200);

    const { body } = await startChat({ name: 'နေ့ခင်း', message: 'ဟယ်လို' });
    assert.equal(body.staff_online, true, 'start response တွင် အွန်လိုင်း ဟု ပြရမည်');
    const r = await request(port, `/api/public/chat/${body.token}/messages?after=0`);
    assert.equal(r.body.staff_online, true);
    assert.equal(r.body.messages.filter((m) => m.sender === 'system').length, 0, 'အွန်လိုင်း ရှိလျှင် စနစ်စာ မပို့ရ');
  });

  it('ဝန်ထမ်း route — login မပါ 401 · chat.manage မရှိသော staff 403', async () => {
    const anon = await request(port, '/api/live-chat/threads');
    assert.equal(anon.status, 401);

    const forbidden = await request(port, '/api/live-chat/threads', { cookie: staff, csrfCookie: staffCsrf, csrfHeader: staffCsrf });
    assert.equal(forbidden.status, 403);
  });

  it('admin — စာရင်း · unread · ပြန်ချက် · ဖောက်သည် မြင်ရ · ပိတ် → 409', async () => {
    // ဝန်ထမ်း အွန်လိုင်း (heartbeat) — ဤ test တွင် စနစ်စာ မပါစေရ
    await request(port, '/api/live-chat/presence', {
      method: 'POST', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
    });
    const { body } = await startChat({ name: 'မခင်', phone: '09987654321', message: 'လာကြည့်ချင်ပါတယ်' });
    const token = body.token;

    // ဖောက်သည် စာ တစ်စောင် ထပ်ပို့ → staff_unread = 2
    const sent = await request(port, `/api/public/chat/${token}/messages`, {
      method: 'POST', body: { body: 'ဒီနေ့ လာလို့ ရလား' },
    });
    assert.equal(sent.status, 201);
    assert.equal(sent.body.message.sender, 'visitor');

    const list = await request(port, '/api/live-chat/threads?status=open', {
      cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
    });
    assert.equal(list.status, 200);
    const thread = list.body.items.find((t2) => t2.visitor_name === 'မခင်');
    assert.ok(thread, 'စကားပြောခန်း စာရင်းထဲ ပါရမည်');
    assert.equal(thread.staff_unread, 2);
    assert.equal(thread.visitor_phone, '09987654321');
    assert.equal(thread.last_sender, 'visitor');

    const unread = await request(port, '/api/live-chat/unread-count', {
      cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
    });
    assert.equal(unread.status, 200);
    assert.ok(unread.body.count >= 1);

    // စာများ ဖတ် → staff_unread သုည
    const msgs = await request(port, `/api/live-chat/threads/${thread.id}/messages?after=0`, {
      cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
    });
    assert.equal(msgs.status, 200);
    assert.equal(msgs.body.messages.length, 2);
    assert.equal(msgs.body.thread.visitor_phone, '09987654321');

    const list2 = await request(port, '/api/live-chat/threads?status=open', {
      cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
    });
    assert.equal(list2.body.items.find((t2) => t2.id === thread.id).staff_unread, 0);

    // ဝန်ထမ်း ပြန်ချက် → ဖောက်သည် poll တွင် မြင်ရ
    const reply = await request(port, `/api/live-chat/threads/${thread.id}/messages`, {
      method: 'POST', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { body: 'ရပါတယ် — ဒီနေ့ လာနိုင်ပါတယ်' },
    });
    assert.equal(reply.status, 201);
    assert.equal(reply.body.message.sender, 'staff');

    const lastId = sent.body.message.id;
    const poll = await request(port, `/api/public/chat/${token}/messages?after=${lastId}`);
    assert.equal(poll.status, 200);
    assert.equal(poll.body.messages.length, 1);
    assert.equal(poll.body.messages[0].sender, 'staff');
    assert.equal(poll.body.messages[0].body, 'ရပါတယ် — ဒီနေ့ လာနိုင်ပါတယ်');

    // ပိတ်လိုက်ပြီး ဖောက်သည် စာ ထပ်ပို့ → 409
    const close = await request(port, `/api/live-chat/threads/${thread.id}`, {
      method: 'PATCH', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { status: 'closed' },
    });
    assert.equal(close.status, 200);
    assert.equal(close.body.thread.status, 'closed');

    const closedSend = await request(port, `/api/public/chat/${token}/messages`, {
      method: 'POST', body: { body: 'ထပ်မေးချင်ပါတယ်' },
    });
    assert.equal(closedSend.status, 409);

    const pollClosed = await request(port, `/api/public/chat/${token}/messages?after=0`);
    assert.equal(pollClosed.body.thread.status, 'closed');
  });

  it('🤝 လက်ခံ / လွှတ် — assignee_name ပြန် · စာရင်းတွင် ပြည့်စုံ', async () => {
    const { body } = await startChat({ name: 'လက်ခံစမ်း', message: 'မင်္ဂလာပါ' });
    const list = await request(port, '/api/live-chat/threads?status=open', {
      cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
    });
    const th = list.body.items.find((x) => x.visitor_name === 'လက်ခံစမ်း');
    assert.ok(th);
    assert.equal(th.assigned_to, null, 'အစတွင် မလက်ခံရသေး');

    const on = await request(port, `/api/live-chat/threads/${th.id}/assign`, {
      method: 'POST', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, body: { assign: true },
    });
    assert.equal(on.status, 200);
    assert.ok(on.body.thread.assigned_to > 0);

    const listed = await request(port, '/api/live-chat/threads?status=open', {
      cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
    });
    const th2 = listed.body.items.find((x) => x.id === th.id);
    assert.ok(th2.assignee_name, 'လက်ခံထားသူ အမည် ပါရမည်');

    // စာများ detail တွင်လည်း ပါ
    const detail = await request(port, `/api/live-chat/threads/${th.id}/messages?after=0`, {
      cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
    });
    assert.equal(detail.body.thread.assigned_to, on.body.thread.assigned_to);
    assert.ok(detail.body.thread.assignee_name);

    const off = await request(port, `/api/live-chat/threads/${th.id}/assign`, {
      method: 'POST', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, body: { assign: false },
    });
    assert.equal(off.status, 200);
    assert.equal(off.body.thread.assigned_to, null);
    assert.equal(off.body.assignee_name, null);

    // ခွင့်မရှိသူ လက်ခံလို့ မရ
    const forbidden = await request(port, `/api/live-chat/threads/${th.id}/assign`, {
      method: 'POST', cookie: staff, csrfCookie: staffCsrf, csrfHeader: staffCsrf, body: { assign: true },
    });
    assert.equal(forbidden.status, 403);
  });

  it('ဖောက်သည် စာ ဗလာ → 400', async () => {
    const { body } = await startChat({ message: '' });
    const r = await request(port, `/api/public/chat/${body.token}/messages`, {
      method: 'POST', body: { body: '   ' },
    });
    assert.equal(r.status, 400);
  });
});
