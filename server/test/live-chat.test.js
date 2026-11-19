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
import pg from 'pg';
import {
  setupTestDb, dropTestDb, startTestServer, stopTestServer, login, request, testDbUrl,
} from './helpers.js';

// ဒုတိယ ဝန်ထမ်း (chat.manage ပါ) — တစ်ပြိုင်နက် လက်ခံခြင်း စမ်းရန်
async function makeSecondStaff() {
  const c = new pg.Client({ connectionString: testDbUrl() });
  await c.connect();
  try {
    await c.query(
      `INSERT INTO users (username, password_hash, full_name, role, permissions)
       SELECT 'admin2', password_hash, 'Second Admin', 'admin', '{}'::text[] FROM users WHERE username = 'admin'
       ON CONFLICT (username) DO NOTHING`
    );
  } finally { await c.end(); }
}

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
    // auto-assign (ဝန်ထမ်း အွန်လိုင်း ရှိလျှင် round-robin) ဖြစ်နိုင်သဖြင့် ဦးစွာ လွှတ်ပြီး စစ်
    if (th.assigned_to) {
      await request(port, `/api/live-chat/threads/${th.id}/assign`, {
        method: 'POST', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, body: { assign: false },
      });
    }
    const fresh = await request(port, '/api/live-chat/threads?status=open', { cookie: admin });
    assert.equal(fresh.body.items.find((x) => x.id === th.id).assigned_to, null, 'အစတွင် မလက်ခံရသေး');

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

  it('⚡ accept atomic — တစ်ပြိုင်နက် နှစ်ဦး နှိပ်လျှင် တစ်ဦးသာ ရ · ကျန်သူ 409', async () => {
    await makeSecondStaff();
    const a2 = await login(port, 'admin2', 'admin123');
    const { body } = await startChat({ name: 'Atomic စမ်း', message: 'မင်္ဂလာပါ' });
    const list = await request(port, '/api/live-chat/threads?status=open', { cookie: admin });
    const th = list.body.items.find((x) => x.visitor_name === 'Atomic စမ်း');
    assert.ok(th && body.token);

    const post = (cookie, csrf, extra = {}) => request(port, `/api/live-chat/threads/${th.id}/assign`, {
      method: 'POST', cookie, csrfCookie: csrf, csrfHeader: csrf, body: { assign: true, ...extra },
    });
    const [r1, r2] = await Promise.all([post(admin, adminCsrf), post(a2.cookie, a2.csrf)]);
    const codes = [r1.status, r2.status].sort();
    assert.deepEqual(codes, [200, 409], 'တစ်ဦး အောင် · တစ်ဦး 409 ရမည်');
    const loser = r1.status === 409 ? r1 : r2;
    assert.equal(loser.body.code, 'ASSIGNED_TO_OTHER');
    assert.ok(loser.body.assignee_name, 'ကိုင်ထားသူ အမည် ပြန်ရမည်');

    // ရရှိသူက ထပ်နှိပ် → idempotent 200
    const winner = r1.status === 200 ? { cookie: admin, csrf: adminCsrf } : { cookie: a2.cookie, csrf: a2.csrf };
    const again = await post(winner.cookie, winner.csrf);
    assert.equal(again.status, 200);

    // ငြင်း (မအား) → လွှတ် + event တွင် အကြောင်းရင်း ပါ
    const rej = await request(port, `/api/live-chat/threads/${th.id}/assign`, {
      method: 'POST', cookie: winner.cookie, csrfCookie: winner.csrf, csrfHeader: winner.csrf,
      body: { assign: false, reason: 'busy' },
    });
    assert.equal(rej.status, 200);
    assert.equal(rej.body.thread.assigned_to, null);

    const detail = await request(port, `/api/live-chat/threads/${th.id}/messages?after=0`, {
      cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
    });
    const evs = detail.body.events;
    assert.ok(Array.isArray(evs) && evs.length >= 3, 'accept ×2 + reject မှတ်ရမည်');
    const acc = evs.filter((e) => e.action === 'accept');
    assert.equal(acc.length, 2, 'လက်ခံ ၂ ကြိမ် (ထပ်နှိပ်မှု အပါ) · atomic ကြောင့် ၁ သာ ဖြစ်လျှင် ဤနေရာ ကျမည်');
    const rej2 = evs.find((e) => e.action === 'reject');
    assert.ok(rej2, 'reject event ရှိရမည်');
    assert.equal(rej2.reason, 'busy', 'ငြင်းသည့် အကြောင်းရင်း မှတ်ရမည်');
    assert.ok(rej2.user_name, 'ဘယ်ဝန်ထမ်း လွှဲခဲ့သည် ပါရမည်');
    assert.equal(evs[evs.length - 1].action, 'reject', 'timeline အစီအစဉ် (အဟောင်း → အသစ်)');

    // မသိသော အကြောင်းရင်း → 'release' (reason ဗလာ) — အတု reason မ သိမ်းရ
    await post(admin, adminCsrf);
    const rel = await request(port, `/api/live-chat/threads/${th.id}/assign`, {
      method: 'POST', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { assign: false, reason: 'hacked' },
    });
    assert.equal(rel.status, 200);
    const d2 = await request(port, `/api/live-chat/threads/${th.id}/messages?after=0`, {
      cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
    });
    const last = d2.body.events[d2.body.events.length - 1];
    assert.equal(last.action, 'release');
    assert.equal(last.reason, '');

    // 🪲 object prototype key ('toString'/'constructor') ကို အကြောင်းရင်း အဖြစ် မ လက်ခံရ (Set ဖြင့် စစ်)
    await post(admin, adminCsrf);
    const proto = await request(port, `/api/live-chat/threads/${th.id}/assign`, {
      method: 'POST', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { assign: false, reason: 'toString' },
    });
    assert.equal(proto.status, 200);
    const d3 = await request(port, `/api/live-chat/threads/${th.id}/messages?after=0`, {
      cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
    });
    const pLast = d3.body.events[d3.body.events.length - 1];
    assert.equal(pLast.action, 'release', 'prototype key ကို reject အဖြစ် မ မှတ်ရ');
    assert.equal(pLast.reason, '');
  });

  it('🔔 /alerts — admin စာမျက်နှာ တိုင်းမှ poll လုပ်နိုင်သော အသိပေးချက် endpoint', async () => {
    const r401 = await request(port, '/api/live-chat/alerts');
    assert.equal(r401.status, 401, 'login မပါ → 401');

    await request(port, '/api/live-chat/presence', {
      method: 'POST', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, body: {},
    });
    const j = await request(port, '/api/live-chat/alerts', { cookie: admin });
    assert.equal(j.status, 200);
    assert.ok(Array.isArray(j.body.mine), 'mine ပါရမည်');
    assert.ok(Array.isArray(j.body.open), 'open ပါရမည်');
    assert.equal(typeof j.body.unread_total, 'number');
    assert.equal(typeof j.body.waiting, 'number');
    assert.ok(j.body.staff_online >= 1, 'presence ရိုက်ပြီး → အွန်လိုင်း ≥ 1');
    // /threads ၏ alerts နှင့် တူညီသော ပုံစံ
    const list = await request(port, '/api/live-chat/threads?status=open', { cookie: admin });
    assert.ok(Array.isArray(list.body.alerts?.mine));
  });

  it('⏳ timeout sweep — sidebar `/unread-count` poll ကလည်း ၉၀ စက္ကန့် timeout ကို မောင်းနှင်', async () => {
    await makeSecondStaff();
    const c = new pg.Client({ connectionString: testDbUrl() });
    await c.connect();
    try {
      const staffIds = await c.query(`SELECT id, username FROM users WHERE username IN ('admin', 'admin2')`);
      const adminId = staffIds.rows.find((x) => x.username === 'admin').id;
      const admin2Id = staffIds.rows.find((x) => x.username === 'admin2').id;
      for (const id of [adminId, admin2Id]) {
        await c.query(
          `INSERT INTO chat_presence (user_id, last_seen_at) VALUES ($1, now())
           ON CONFLICT (user_id) DO UPDATE SET last_seen_at = now()`, [id]
        );
      }

      const { body } = await startChat({ name: 'Badge timeout', message: 'ဟယ်လို' });
      assert.ok(body.token);
      const list = await request(port, '/api/live-chat/threads?status=open', { cookie: admin });
      const th = list.body.items.find((x) => x.visitor_name === 'Badge timeout');
      assert.ok(th);
      await request(port, `/api/live-chat/threads/${th.id}/assign`, {
        method: 'POST', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, body: { assign: true, takeover: true },
      });

      const before = await c.query('SELECT assigned_to FROM chat_threads WHERE id = $1', [th.id]);
      const prevId = before.rows[0].assigned_to;
      assert.ok(prevId, 'တာဝန် ရထားသူ ရှိရမည်');
      // ၂ မိနစ် ကျော် + မ ဖွင့် အတိုင်း
      await c.query(
        `UPDATE chat_threads SET assigned_ack_at = NULL, assigned_at = now() - interval '2 minutes' WHERE id = $1`,
        [th.id]
      );

      // chat page မ ဖွင့်ဘဲ — sidebar badge poll သာ ခေါ်
      const badge = await request(port, '/api/live-chat/unread-count', { cookie: admin });
      assert.equal(badge.status, 200);

      const after = await c.query('SELECT assigned_to FROM chat_threads WHERE id = $1', [th.id]);
      assert.notEqual(after.rows[0].assigned_to, prevId, 'unread-count ခေါ်မှုကြောင့် timeout sweep အလုပ် လုပ်ရမည်');
      const ev = await c.query(
        `SELECT action FROM chat_thread_events WHERE thread_id = $1 ORDER BY id DESC LIMIT 3`, [th.id]
      );
      assert.ok(ev.rows.some((x) => x.action === 'timeout'), 'timeline တွင် timeout မှတ်ရမည်');
    } finally {
      await c.end();
    }
  });

  it('🔔 alerts — filter နှင့် ကင်းလွတ် (ကျွန်ုပ်ထံ ရောက်လာသည့် ခန်း popup အတွက်)', async () => {
    const { body } = await startChat({ name: 'Alert စမ်း', message: 'ဈေးနှုန်း မေးချင်ပါတယ်' });
    assert.ok(body.token);
    const list = await request(port, '/api/live-chat/threads?status=open', { cookie: admin });
    const th = list.body.items.find((x) => x.visitor_name === 'Alert စမ်း');
    assert.ok(th);
    assert.ok(th.id);

    // ကျွန်ုပ်ထံ ခေါ်ယူ (ဖွင့် မ ရသေး → ack မ ရှိ)
    await request(port, `/api/live-chat/threads/${th.id}/assign`, {
      method: 'POST', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, body: { assign: true, takeover: true },
    });
    // ack ရှိနေလျှင် ဖျက် (ဖွင့် မ ကြည့်ရသေး အတိုင်း)
    const c = new pg.Client({ connectionString: testDbUrl() });
    await c.connect();
    try {
      await c.query('UPDATE chat_threads SET assigned_ack_at = NULL WHERE id = $1', [th.id]);
    } finally { await c.end(); }

    // ⚠️ filter က “မ ခွဲရသေး” ဖြစ်နေလျှင် items တွင် မ ပါ — သို့သော် alerts.mine တွင် ပါရမည်
    const filtered = await request(port, '/api/live-chat/threads?status=open&assigned=unassigned', { cookie: admin });
    assert.equal(filtered.status, 200);
    assert.ok(!filtered.body.items.some((x) => x.id === th.id), 'filter ကြောင့် items တွင် မ ပါ');
    assert.ok(Array.isArray(filtered.body.alerts?.mine), 'alerts.mine ပါရမည်');
    assert.ok(filtered.body.alerts.mine.some((x) => x.id === th.id), 'filter နှင့် ကင်းလွတ် — alerts.mine တွင် ပါရမည်');
    const a = filtered.body.alerts.mine.find((x) => x.id === th.id);
    assert.equal(a.visitor_name, 'Alert စမ်း');
    // 🔑 popup dedupe key အတွက် `assigned_at` ပါရမည် (ပြန်လွှဲခံရလျှင် အသစ် ဖြစ်လာမည်)
    assert.ok(a.assigned_at, 'assigned_at ပါရမည်');
    assert.ok(typeof a.last_body === 'string' && a.last_body.length > 0, 'စာ preview ပါရမည်');

    // ဖွင့်ကြည့် (ack) → alerts.mine မှ ပျောက်
    await request(port, `/api/live-chat/threads/${th.id}/messages`, { cookie: admin });
    const after = await request(port, '/api/live-chat/threads?status=open', { cookie: admin });
    assert.ok(!after.body.alerts.mine.some((x) => x.id === th.id), 'ack ရပြီးနောက် alert မ ပါတော့');

    // status filter က “ပိတ်ထား” ဖြစ်နေလျှင်လည်း alerts ပါလာ (filter ကို မ မှီခို)
    const closedView = await request(port, '/api/live-chat/threads?status=closed', { cookie: admin });
    assert.ok(Array.isArray(closedView.body.alerts?.mine));
    assert.ok(Array.isArray(closedView.body.alerts?.open));
  });

  it('🔒 ပိတ်ထားသော ခန်း — လက်ခံ/ခေါ်ယူ မ ရ (409 THREAD_CLOSED)', async () => {
    const { body } = await startChat({ name: 'Closed စမ်း', message: 'မင်္ဂလာပါ' });
    assert.ok(body.token);
    const list = await request(port, '/api/live-chat/threads?status=open', { cookie: admin });
    const th = list.body.items.find((x) => x.visitor_name === 'Closed စမ်း');
    assert.ok(th);

    // ပိတ်
    const closed = await request(port, `/api/live-chat/threads/${th.id}`, {
      method: 'PATCH', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, body: { status: 'closed' },
    });
    assert.equal(closed.status, 200);

    // လက်ခံ ကြိုးစား → 409 + code
    const acc = await request(port, `/api/live-chat/threads/${th.id}/assign`, {
      method: 'POST', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, body: { assign: true },
    });
    assert.equal(acc.status, 409, 'ပိတ်ထားသော ခန်း လက်ခံ မ ရ');
    assert.equal(acc.body.code, 'THREAD_CLOSED');

    // ခေါ်ယူ ကြိုးစား (takeover) လည်း မ ရ
    const tk = await request(port, `/api/live-chat/threads/${th.id}/assign`, {
      method: 'POST', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, body: { assign: true, takeover: true },
    });
    assert.equal(tk.status, 409);
    assert.equal(tk.body.code, 'THREAD_CLOSED');

    // DB တွင် တာဝန်ရသူ မ ရှိရ (ဘေးထွက် ပြောင်းလဲမှု မ ဖြစ်ရ) + timeline event မ တိုးရ
    const c = new pg.Client({ connectionString: testDbUrl() });
    await c.connect();
    try {
      const row = await c.query(
        'SELECT assigned_to, assigned_at, assigned_ack_at, status FROM chat_threads WHERE id = $1', [th.id]
      );
      // 🔒 ပိတ်ချိန် တာဝန် အချက်အလက် ရှင်းရမည် (status နှင့် ကိုက်ညီ)
      assert.equal(row.rows[0].assigned_to, null, 'ပိတ်လျှင် တာဝန်ရသူ ရှင်းရမည်');
      assert.equal(row.rows[0].assigned_at, null);
      assert.equal(row.rows[0].assigned_ack_at, null);
      assert.equal(row.rows[0].status, 'closed');
      const ev = await c.query(`SELECT COUNT(*)::int AS n FROM chat_thread_events WHERE thread_id = $1 AND action IN ('accept', 'takeover')`, [th.id]);
      assert.equal(ev.rows[0].n, 0, 'accept/takeover event မ မှတ်ရ');
    } finally { await c.end(); }

    // ပြန်ဖွင့်ပြီးမှ လက်ခံ ရ (ပြန်ဖွင့်ချိန်တွင်လည်း တာဝန် အချက်အလက် ရှင်း နေရမည်)
    await request(port, `/api/live-chat/threads/${th.id}`, {
      method: 'PATCH', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, body: { status: 'open' },
    });
    const c2 = new pg.Client({ connectionString: testDbUrl() });
    await c2.connect();
    try {
      const ro = await c2.query('SELECT assigned_to, assigned_at, assigned_ack_at FROM chat_threads WHERE id = $1', [th.id]);
      assert.equal(ro.rows[0].assigned_to, null, 'ပြန်ဖွင့်ချိန် လည်း တာဝန်ရသူ ရှင်းရမည်');
      assert.equal(ro.rows[0].assigned_at, null);
      assert.equal(ro.rows[0].assigned_ack_at, null);
    } finally { await c2.end(); }
    const ok = await request(port, `/api/live-chat/threads/${th.id}/assign`, {
      method: 'POST', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, body: { assign: true, takeover: true },
    });
    assert.equal(ok.status, 200, 'ပြန်ဖွင့်ပြီးလျှင် လက်ခံ ရမည်');
  });

  it('🔁 ပိတ်/ပြန်ဖွင့် — တာဝန် အချက်အလက် ကိုက်ညီ (ပြန်ဖွင့်သည်နှင့် timeout ချက်ချင်း မ လွှဲ)', async () => {
    const { body } = await startChat({ name: 'Reopen စမ်း', message: 'ပြန်ဖွင့် စမ်း' });
    assert.ok(body.token);
    const list = await request(port, '/api/live-chat/threads?status=open', { cookie: admin });
    const th = list.body.items.find((x) => x.visitor_name === 'Reopen စမ်း');
    assert.ok(th);

    const c = new pg.Client({ connectionString: testDbUrl() });
    await c.connect();
    try {
      const adminRow = await c.query(`SELECT id FROM users WHERE username = 'admin'`);
      const adminId = adminRow.rows[0].id;

      // ── (က) ယခင် ဖြစ်ခဲ့သည့် အနေအထား — ပိတ်ထားသော်လည်း တာဝန်ရသူ ကျန် (assigned_at အို)
      await c.query(
        `UPDATE chat_threads
         SET status = 'closed', assigned_to = $2, assigned_at = now() - interval '10 minutes', assigned_ack_at = NULL
         WHERE id = $1`, [th.id, adminId]
      );

      const re = await request(port, `/api/live-chat/threads/${th.id}`, {
        method: 'PATCH', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, body: { status: 'open' },
      });
      assert.equal(re.status, 200);
      const afterOpen = await c.query(
        'SELECT status, assigned_to, assigned_at, assigned_ack_at FROM chat_threads WHERE id = $1', [th.id]
      );
      assert.equal(afterOpen.rows[0].status, 'open');
      assert.equal(afterOpen.rows[0].assigned_to, null, 'ပြန်ဖွင့်လျှင် တာဝန်ရသူ မ ကျန်ရ');
      assert.equal(afterOpen.rows[0].assigned_at, null);
      assert.equal(afterOpen.rows[0].assigned_ack_at, null);

      // poll → timeout sweep က ချက်ချင်း ပြန်လွှဲ/ခွဲ မ လုပ်ရ
      await request(port, '/api/live-chat/threads?status=open', { cookie: admin });
      const afterPoll = await c.query('SELECT assigned_to FROM chat_threads WHERE id = $1', [th.id]);
      assert.equal(afterPoll.rows[0].assigned_to, null, 'ပြန်ဖွင့်ပြီးချင်း auto-assign မ ဖြစ်ရ');
      const ev = await c.query(
        `SELECT COUNT(*)::int AS n FROM chat_thread_events WHERE thread_id = $1 AND action = 'timeout'`, [th.id]
      );
      assert.equal(ev.rows[0].n, 0, 'timeout event မ မှတ်ရ');

      // ── (ခ) status မ ပြောင်းဘဲ PATCH (open → open) လျှင် ရှိနေသော တာဝန်ကို မ ရှင်းရ
      await request(port, `/api/live-chat/threads/${th.id}/assign`, {
        method: 'POST', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, body: { assign: true },
      });
      await request(port, `/api/live-chat/threads/${th.id}`, {
        method: 'PATCH', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, body: { status: 'open' },
      });
      const kept = await c.query('SELECT assigned_to FROM chat_threads WHERE id = $1', [th.id]);
      assert.equal(kept.rows[0].assigned_to, adminId, 'status မ ပြောင်းလျှင် တာဝန် မ ပျောက်ရ');

      // ── (ဂ) ပိတ်လိုက်လျှင် ရှင်းရ
      await request(port, `/api/live-chat/threads/${th.id}`, {
        method: 'PATCH', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, body: { status: 'closed' },
      });
      const closed = await c.query(
        'SELECT assigned_to, assigned_at, assigned_ack_at FROM chat_threads WHERE id = $1', [th.id]
      );
      assert.equal(closed.rows[0].assigned_to, null);
      assert.equal(closed.rows[0].assigned_at, null);
      assert.equal(closed.rows[0].assigned_ack_at, null);
    } finally { await c.end(); }
  });

  it('📊 analytics — ကာလ အလိုက် ဝန်ထမ်း အလိုက် ဖြေစာ/ခန်း/ပထမ ဖြေချိန်', async () => {
    const { body } = await startChat({ name: 'Analysis စမ်း', message: 'ဈေးနှုန်း မေးချင်ပါတယ်' });
    const list = await request(port, '/api/live-chat/threads?status=open', { cookie: admin });
    const th = list.body.items.find((x) => x.visitor_name === 'Analysis စမ်း');
    assert.ok(th);
    await request(port, `/api/live-chat/threads/${th.id}/assign`, {
      method: 'POST', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, body: { takeover: true },
    });
    const sent = await request(port, `/api/live-chat/threads/${th.id}/messages`, {
      method: 'POST', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, body: { body: 'ကျွန်တော် ကူညီပါရစေ' },
    });
    assert.equal(sent.status, 201, 'ဝန်ထမ်း ပြန်ချက် ရေးရမည်');

    const today = new Date().toISOString().slice(0, 10);
    const an = await request(port, `/api/live-chat/analytics?from=${today}&to=${today}`, { cookie: admin });
    assert.equal(an.status, 200);
    assert.ok(an.body.totals.threads >= 1, 'ခန်း အနည်းဆုံး ၁');
    assert.ok(an.body.totals.staff_messages >= 1, 'ဝန်ထမ်း စာ အနည်းဆုံး ၁');
    assert.equal(typeof an.body.totals.avg_first_reply_sec, 'number', 'ပျမ်းမျှ ပထမ ဖြေချိန် ပါရမည်');
    const me = (an.body.staff || []).find((s) => s.replies > 0);
    assert.ok(me, 'ဝန်ထမ်း တစ်ဦး၏ စာရင်း ရှိရမည်');
    assert.ok(me.replies >= 1 && me.threads >= 1);
    assert.equal(typeof me.avg_first_reply_sec, 'number');
    assert.ok(me.accepts >= 1, 'လက်ခံ/ခေါ်ယူ အရေအတွက် ပါရမည်');

    // 🤝 ငြင်း/လွှဲ စာရင်း — ဝန်ထမ်း × အကြောင်းရင်း
    await request(port, `/api/live-chat/threads/${th.id}/assign`, {
      method: 'POST', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { assign: false, reason: 'shift_end' },
    });
    const an2 = await request(port, `/api/live-chat/analytics?from=${today}&to=${today}`, { cookie: admin });
    assert.equal(an2.status, 200);
    const ho = an2.body.handoffs;
    assert.ok(ho, 'handoffs ပါရမည်');
    assert.ok(ho.total >= 1, 'ငြင်း/လွှဲ စာရင်း ≥ 1');
    assert.ok(ho.by_reason.shift_end >= 1, 'အကြောင်းရင်း အလိုက် — shift_end ≥ 1');
    assert.equal(
      ho.by_reason.busy + ho.by_reason.shift_end + ho.by_reason.not_my_area + ho.by_reason.timeout,
      ho.total, 'အကြောင်းရင်း ခွဲ စုစုပေါင်း = total'
    );
    const hoStaff = (ho.by_staff || []).find((h) => h.total > 0);
    assert.ok(hoStaff && hoStaff.name, 'ဝန်ထမ်း အမည် ပါရမည်');
    assert.ok(hoStaff.shift_end >= 1);

    // ကာလ မမှန် (from > to) → 400
    const bad = await request(port, '/api/live-chat/analytics?from=2026-12-31&to=2026-01-01', { cookie: admin });
    assert.equal(bad.status, 400);

    // login မပါ → 401 (perm guard)
    const noAuth = await request(port, `/api/live-chat/analytics?from=${today}&to=${today}`);
    assert.equal(noAuth.status, 401);
  });

  it('⏳ ၉၀ စက္ကန့် timeout — မ ဖွင့်လျှင် ပြန်လွှတ်၍ နောက်တစ်ဦးကို ခွဲ · ဖြစ်ရပ် မှတ်တမ်း တင်ရမည်', async () => {
    await makeSecondStaff();
    const c = new pg.Client({ connectionString: testDbUrl() });
    await c.connect();
    try {
      const staffIds = await c.query(`SELECT id, username FROM users WHERE username IN ('admin', 'admin2')`);
      const adminId = staffIds.rows.find((x) => x.username === 'admin').id;
      const admin2Id = staffIds.rows.find((x) => x.username === 'admin2').id;

      // နှစ်ဦးလုံး အွန်လိုင်း (heartbeat) — timeout ဖြစ်လျှင် နောက်တစ်ဦး ခွဲနိုင်ရ
      for (const id of [adminId, admin2Id]) {
        await c.query(
          `INSERT INTO chat_presence (user_id, last_seen_at) VALUES ($1, now())
           ON CONFLICT (user_id) DO UPDATE SET last_seen_at = now()`, [id]
        );
      }

      const { body } = await startChat({ name: 'Timeout စမ်း', message: 'ဟယ်လို' });
      const list = await request(port, '/api/live-chat/threads?status=open', { cookie: admin });
      const th = list.body.items.find((x) => x.visitor_name === 'Timeout စမ်း');
      assert.ok(th, 'ခန်း ရှိရမည်');

      await request(port, `/api/live-chat/threads/${th.id}/assign`, {
        method: 'POST', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, body: {},
      });

      // ── (က) ack မရှိ + ၉၀ စက္ကန့် ကျော် → ပြန်လွှတ်၍ admin2 ထံ ခွဲ
      await c.query(
        `UPDATE chat_threads SET assigned_ack_at = NULL, assigned_at = now() - interval '2 minutes' WHERE id = $1`,
        [th.id]
      );
      const before = await c.query('SELECT assigned_to FROM chat_threads WHERE id = $1', [th.id]);
      const prevId = before.rows[0].assigned_to;
      assert.ok([adminId, admin2Id].includes(prevId), 'တာဝန် ရထားသူ ရှိရမည်');

      await request(port, '/api/live-chat/threads?status=open', { cookie: admin });

      const after = await c.query('SELECT assigned_to FROM chat_threads WHERE id = $1', [th.id]);
      assert.notEqual(after.rows[0].assigned_to, prevId, 'timeout ဖြစ်သူထံ မ ကျန်ရ');
      assert.ok([adminId, admin2Id].includes(after.rows[0].assigned_to), 'နောက်တစ်ဦးထံ ခွဲရမည်');

      const ev = await c.query(
        `SELECT action, user_id, user_name FROM chat_thread_events WHERE thread_id = $1 ORDER BY id`, [th.id]
      );
      assert.ok(ev.rows.some((x) => x.action === 'timeout' && x.user_id === prevId), 'timeline တွင် timeout ဖြစ်ရပ် (မူလ တာဝန်ရသူ) ရှိရမည်');
      assert.ok(ev.rows.some((x) => x.action === 'auto_assign'), 'ပြန်ခွဲမှု auto_assign ဖြစ်ရပ် ရှိရမည်');

      const act = await c.query(
        `SELECT action, details FROM activity_logs WHERE action = 'chat_assign_timeout' AND entity_id = $1`, [th.id]
      );
      assert.equal(act.rows.length, 1, 'activity log တွင် chat_assign_timeout တစ်ကြိမ် ရှိရမည်');
      assert.equal(Number(act.rows[0].details.seconds), 90, 'မှတ်တမ်းတွင် timeout စက္ကန့် ပါရမည်');

      // ── (ခ) ဝန်ထမ်း ဖွင့်ကြည့်ပြီး (ack) → ၉၀ စက္ကန့် ကျော်လည်း မ လွှတ်
      await request(port, `/api/live-chat/threads/${th.id}/assign`, {
        method: 'POST', cookie: adminCsrf ? admin : admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
        body: { takeover: true },
      });
      await request(port, `/api/live-chat/threads/${th.id}/messages`, { cookie: admin }); // = ဖွင့်ကြည့်သည်
      await c.query(
        `UPDATE chat_threads SET assigned_at = now() - interval '5 minutes' WHERE id = $1`, [th.id]
      );
      await request(port, '/api/live-chat/threads?status=open', { cookie: admin });
      const kept = await c.query('SELECT assigned_to FROM chat_threads WHERE id = $1', [th.id]);
      assert.equal(kept.rows[0].assigned_to, adminId, 'ဖွင့်ကြည့်ပြီးသား ခန်းကို မ လွှတ်ရ');
    } finally {
      await c.end();
    }
  });

  it('🟡 staff_online · waiting — popup/သတိပေးချက် အတွက် စာရင်း response တွင် ပါ', async () => {
    await request(port, '/api/live-chat/presence', {
      method: 'POST', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, body: {},
    });
    const { body } = await startChat({ name: 'Waiting စမ်း', message: 'မင်္ဂလာပါ' });
    assert.ok(body.token);

    const list = await request(port, '/api/live-chat/threads?status=open', { cookie: admin });
    assert.equal(typeof list.body.staff_online, 'number', 'staff_online ပါရမည်');
    assert.ok(list.body.staff_online >= 1, 'presence ပို့ပြီးသဖြင့် အွန်လိုင်း ≥ ၁');
    assert.equal(typeof list.body.waiting, 'number', 'waiting ပါရမည်');

    // ခန်းကို လွှတ် (မ ခွဲရသေး + မ ဖတ်ရသေး) → waiting ≥ 1 (အွန်လိုင်း ဝန်ထမ်း မ ရှိလျှင် UI က သတိပေးမည်)
    const th = list.body.items.find((x) => x.visitor_name === 'Waiting စမ်း');
    assert.ok(th, 'ခန်း ရှိရမည်');
    await request(port, `/api/live-chat/threads/${th.id}/assign`, {
      method: 'POST', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, body: { assign: false },
    });
    const again = await request(port, '/api/live-chat/threads?status=open&assigned=unassigned', { cookie: admin });
    assert.ok(again.body.items.some((x) => x.id === th.id), 'မ ခွဲရသေး စာရင်းတွင် ပါရမည်');
    assert.ok(again.body.waiting >= 1, 'မ ခွဲရသေး · မ ဖတ်ရသေး → waiting ≥ 1');
  });

  it('ဖောက်သည် စာ ဗလာ → 400', async () => {
    const { body } = await startChat({ message: '' });
    const r = await request(port, `/api/public/chat/${body.token}/messages`, {
      method: 'POST', body: { body: '   ' },
    });
    assert.equal(r.status, 400);
  });
});
