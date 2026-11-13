// ============================================================
// 💬 Website Live Chat — ဖောက်သည် (website widget) ↔ ဝန်ထမ်း (admin inbox)
// ------------------------------------------------------------
//  နည်းလမ်း — **polling** (3–5 စက္ကန့် တစ်ချက်)။ WebSocket/SSE မသုံးပါ —
//   · လက်ရှိ hosting (Node + nginx `proxy_pass`) တွင် အပြောင်းအလဲ မလိုဘဲ အလုပ်လုပ်သည်
//   · dependency အသစ် မလိုပါ (socket.io/ws မထည့်)
//   · proxy/CDN အလယ်တွင် ရှည်လျားသော connection မလိုသဖြင့် drop/reconnect ကိစ္စ မရှိ
//  လျင်မြန်မှု လိုအပ်လာလျှင် `GET /api/public/chat/:token/messages?after=<id>`
//  ကို SSE သို့ ပြောင်းရုံဖြင့် တူညီသော DB/route တည်ဆောက်ပုံကို ဆက်သုံးနိုင်သည်။
//
//  🔐 လုံခြုံရေး
//   · ဖောက်သည် စကားပြောခန်းကို **token** (random 24 bytes) ဖြင့် သာ ဝင်ရသည် —
//     token မပါလျှင် မည်သည့် စာမျှ မဖတ်နိုင်/မရေးနိုင် (id ဖြင့် ခန့်မှန်း၍ မရ)
//   · public route တိုင်းတွင် rate limit (start · send · poll) — spam/DoS ကာကွယ်
//   · ဝန်ထမ်း route များသည် requireAuth + requirePerm('chat.manage') အောက်တွင် ရှိသည်
//   · SELECT projection တွင် `*` မသုံး (public PII guard) — ကော်လံ အတိအကျ သာ
// ============================================================
import crypto from 'node:crypto';
import { Router } from 'express';
import { query, q1 } from '../db.js';
import { requireAuth, optionalUser } from '../middleware/auth.js';
import { requirePerm } from '../lib/permissions.js';
import { rateLimit } from '../lib/rateLimit.js';
import { logActivity } from '../lib/audit.js';
import { sendChatTelegram } from '../lib/mail.js';
import { chatStartSchema, chatMessageSchema, parseOr400 } from '../../../shared/schemas.js';

// ---------------- ဖောက်သည် ဘက် (login မလို) ----------------
export const publicChatRoutes = Router();

const chatStartLimit = rateLimit({
  windowMs: 10 * 60 * 1000, max: 5, keyPrefix: 'chat-start',
  message: 'စကားပြောခန်း ဖွင့်မှု များလွန်းနေပါသည် — ခဏအကြာတွင် ပြန်ကြိုးစားပါ',
});
// စာ ပို့မှု — ဖောက်သည်တစ်ဦး လက်ဖြင့် ရိုက်နိုင်သည့် နှုန်းထက် မပိုရ
const chatSendLimit = rateLimit({
  windowMs: 60 * 1000, max: 20, keyPrefix: 'chat-send',
  message: 'စာ ပို့မှု များလွန်းနေပါသည် — ခဏအကြာတွင် ပြန်ကြိုးစားပါ',
});
// polling (၃ စက္ကန့် တစ်ချက် ≈ ၂၀/မိနစ်) — ဖောက်သည် တစ်ဦးလျှင် မိနစ် ၁၀၀ အထိ
const chatPollLimit = rateLimit({
  windowMs: 60 * 1000, max: 100, keyPrefix: 'chat-poll',
  message: 'ခဏအကြာတွင် ပြန်ကြိုးစားပါ',
});

// token — hex 48 လုံး (24 bytes) သာ လက်ခံသည် (မမှန်သော token ဖြင့် DB ကို မထိရ)
const TOKEN_RE = /^[a-f0-9]{48}$/;
const newToken = () => crypto.randomBytes(24).toString('hex');

// `?after=` — အနုတ်/မမှန် တန်ဖိုး အားလုံး 0 အဖြစ် (message id သည် SERIAL)
const afterId = (v) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.trunc(n) : 0;
};

// ---------------- ဝန်ထမ်း အွန်လိုင်း အခြေအနေ ----------------
// inbox က ၃၀ စက္ကန့်တစ်ချက် heartbeat ပို့သည် → `chat_presence`။
// ၉၀ စက္ကန့် အတွင်း တွေ့လျှင် “အွန်လိုင်း” (tab ပိတ်/အင်တာနက် ပြတ်လျှင် အလိုအလျောက် အော့ဖ်လိုင်း ဖြစ်သွားစေရ)
const PRESENCE_SECONDS = 90;
export async function staffOnline() {
  try {
    const row = await q1(
      `SELECT COUNT(*)::int AS n
       FROM chat_presence p JOIN users u ON u.id = p.user_id
       WHERE u.active AND p.last_seen_at > now() - ($1 || ' seconds')::interval`,
      [String(PRESENCE_SECONDS)]
    );
    return !!(row && row.n > 0);
  } catch (e) {
    // presence ဇယား မရှိသေးလျှင် (migration မ run ရသေး) — အော့ဖ်လိုင်း ဟု ယူ (fail-safe)
    console.error('chat presence check failed:', e.message);
    return false;
  }
}

// ---------------- အလုပ်ချိန် ပြင် — အလိုအလျောက် ပြန်ကြားစာ ----------------
// ဝန်ထမ်း အွန်လိုင်း မရှိချိန် ဖောက်သည် စာ ပို့လျှင် တစ်ကြိမ် ပြန်ပြောသည် (မည်သူမှ မဖြေဘဲ ဆိတ်ဆိတ်နေမှု မဖြစ်စေရ)
// · တူညီသော ခန်းတွင် ၃ နာရီ အတွင်း ထပ် မပို့ (cooldown)
// · sender='system' — ဝန်ထမ်း မဟုတ်၊ ကိုယ်တိုင် ဖြေသူလည်း မဟုတ် (UI တွင် ခွဲပြသည်)
const OFFLINE_NOTICE =
  'ယခု အလုပ်ချိန် ပြင် ဖြစ်နေပါသည် — ဝန်ထမ်း အွန်လိုင်း ပြန်ရောက်လျှင် ပြန်လည် ဖြေကြားပါမည်။ စာ ထားခဲ့နိုင်ပါသည်။';
const OFFLINE_COOLDOWN_MIN = 180;
async function offlineAutoReply(threadId) {
  try {
    if (await staffOnline()) return null;
    const fresh = await q1(
      `SELECT 1 FROM chat_threads
       WHERE id = $1 AND (offline_reply_at IS NULL OR offline_reply_at < now() - ($2 || ' minutes')::interval)`,
      [threadId, String(OFFLINE_COOLDOWN_MIN)]
    );
    if (!fresh) return null;
    const msg = await q1(
      `INSERT INTO chat_messages (thread_id, sender, sender_name, body)
       VALUES ($1, 'system', '', $2)
       RETURNING id, sender, sender_name, body, created_at`,
      [threadId, OFFLINE_NOTICE]
    );
    await q1(`UPDATE chat_threads SET offline_reply_at = now() WHERE id = $1`, [threadId]);
    return msg;
  } catch (e) {
    // ပြန်ကြားစာ မပို့နိုင်လျှင် ဖောက်သည် စာ ပို့မှုကို မပျက်စေရ — log သာ
    console.error('chat offline reply failed:', e.message);
    return null;
  }
}

// 🤖 အလိုအလျောက် တာဝန်ခွဲ (auto-assign) — အွန်လိုင်း ဝန်ထမ်းများထဲမှ "နောက်ဆုံး တာဝန်ရခဲ့သည့် အချိန်
// အနည်းဆုံးသူ" ကို ရွေးသည် (လှည့်ပတ် · round-robin)။ မည်သူမျှ အွန်လိုင်း မရှိလျှင် မ ခွဲ (inbox တွင်
// "မလက်ခံရသေး" အဖြစ် ကျန်မည်)။ လုပ်ပိုင်ခွင့် — admin role သို့ 'chat.manage' perm ရှိသူသာ
async function pickAutoAssignee() {
  try {
    const row = await q1(
      `SELECT u.id, COALESCE(NULLIF(u.full_name, ''), u.username) AS name
       FROM chat_presence p
       JOIN users u ON u.id = p.user_id
       LEFT JOIN LATERAL (
         SELECT MAX(t.assigned_at) AS last_at FROM chat_threads t WHERE t.assigned_to = u.id
       ) a ON true
       WHERE u.active
         AND (u.role IN ('superadmin', 'admin') OR 'chat.manage' = ANY(u.permissions))
         AND p.last_seen_at > now() - ($1 || ' seconds')::interval
       ORDER BY a.last_at ASC NULLS FIRST, p.last_seen_at ASC
       LIMIT 1`,
      [String(PRESENCE_SECONDS)]
    );
    return row || null;
  } catch (e) {
    // ခွဲမရလျှင် ဖောက်သည် စတင်မှုကို မပျက်စေရ — log သာ (မလက်ခံရသေး အဖြစ် ကျန်)
    console.error('chat auto-assign failed:', e.message);
    return null;
  }
}

// စကားပြောခန်း စတင် — နာမည် + ဖုန်း (ဝန်ထမ်း ပြန်ဆက်သွယ်နိုင်ရန်) + ပထမ စာ (မဖြစ်မနေ မဟုတ်)
publicChatRoutes.post('/start', chatStartLimit, optionalUser, async (req, res) => {
  const parsed = parseOr400(chatStartSchema, req.body);
  if (parsed.error) return res.status(400).json({ error: parsed.error });
  const b = parsed.value;

  const thread = await q1(
    `INSERT INTO chat_threads (token, visitor_name, visitor_phone, user_id, staff_unread)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING id, token, visitor_name, status`,
    [newToken(), b.name, b.phone, req.user?.id ?? null, b.message ? 1 : 0]
  );

  let message = null;
  if (b.message) {
    message = await q1(
      `INSERT INTO chat_messages (thread_id, sender, sender_name, body)
       VALUES ($1, 'visitor', $2, $3)
       RETURNING id, sender, sender_name, body, created_at`,
      [thread.id, b.name, b.message]
    );
  }

  // 🤖 အွန်လိုင်း ဝန်ထမ်း ရှိလျှင် အလိုအလျောက် တာဝန်ခွဲ (လှည့်ပတ်) — activity log တွင် ကျန်
  const auto = await pickAutoAssignee();
  if (auto) {
    await q1(
      `UPDATE chat_threads SET assigned_to = $1, assigned_at = now() WHERE id = $2`,
      [auto.id, thread.id]
    );
    // လုပ်သူ = စနစ် (system) · ခွဲခံရသူ ကို details တွင် မှတ်
    await logActivity(null, 'chat_auto_assign', 'chat_thread', thread.id, { assigned_to: auto.id, name: auto.name });
    thread.assigned_to = auto.id;
    thread.assignee_name = auto.name;
  }

  // ဝန်ထမ်း အွန်လိုင်း မရှိလျှင် အလုပ်ချိန်ပြင် ပြန်ကြားစာ (ပထမ စာ ပါလာမှ)
  if (b.message) await offlineAutoReply(thread.id);

  res.status(201).json({
    ok: true,
    token: thread.token,
    thread: {
      visitor_name: thread.visitor_name,
      status: thread.status,
      assigned_to: thread.assigned_to ?? null,
      assignee_name: thread.assignee_name ?? null,
    },
    staff_online: await staffOnline(),
    message,
  });

  // 🔔 ဝန်ထမ်းထံ Telegram (ဖွင့်ထားလျှင်) — fire-and-forget
  if (b.message) {
    sendChatTelegram({ visitor_name: b.name, visitor_phone: b.phone }, message)
      .catch((e) => console.error('chat telegram failed:', e.message));
  }
});

// စာ ဆွဲယူ — `after` ထက် အသစ်သော စာများ (ဝန်ထမ်း စာများကို ဖတ်ပြီးအဖြစ် မှတ်သည်)
publicChatRoutes.get('/:token/messages', chatPollLimit, async (req, res) => {
  const { token } = req.params;
  if (!TOKEN_RE.test(token)) return res.status(404).json({ error: 'စကားပြောခန်း မတွေ့ပါ' });

  const thread = await q1(
    `SELECT id, visitor_name, status, last_message_at
     FROM chat_threads WHERE token = $1`,
    [token]
  );
  if (!thread) return res.status(404).json({ error: 'စကားပြောခန်း မတွေ့ပါ' });

  const rows = await query(
    `SELECT id, sender, sender_name, body, created_at
     FROM chat_messages WHERE thread_id = $1 AND id > $2
     ORDER BY id ASC LIMIT 100`,
    [thread.id, afterId(req.query.after)]
  );

  // ဖောက်သည် ဖတ်ပြီး — staff စာ အားလုံးကို ဖတ်ပြီးအဖြစ် မှတ်သည်
  if (rows.rows.some((m) => m.sender === 'staff')) {
    await q1(
      `UPDATE chat_threads SET visitor_unread = 0, last_visitor_seen_at = now() WHERE id = $1`,
      [thread.id]
    );
  }

  res.json({
    thread: { status: thread.status, visitor_name: thread.visitor_name, last_message_at: thread.last_message_at },
    // 🟢 widget ခေါင်းစဉ်တွင် “အွန်လိုင်း” ကို တကယ့် အခြေအနေအတိုင်း ပြရန် (PII မပါ)
    staff_online: await staffOnline(),
    messages: rows.rows,
  });
});

// စာ ပို့ — ပိတ်ထားသော စကားပြောခန်းသို့ မရေးနိုင် (409)
publicChatRoutes.post('/:token/messages', chatSendLimit, async (req, res) => {
  const { token } = req.params;
  if (!TOKEN_RE.test(token)) return res.status(404).json({ error: 'စကားပြောခန်း မတွေ့ပါ' });

  const thread = await q1(`SELECT id, status FROM chat_threads WHERE token = $1`, [token]);
  if (!thread) return res.status(404).json({ error: 'စကားပြောခန်း မတွေ့ပါ' });
  if (thread.status !== 'open') {
    return res.status(409).json({ error: 'ဤ စကားပြောခန်းကို ပိတ်ထားပါသည် — အသစ် ပြန်စပါ' });
  }

  const parsed = parseOr400(chatMessageSchema, req.body);
  if (parsed.error) return res.status(400).json({ error: parsed.error });

  const message = await q1(
    `INSERT INTO chat_messages (thread_id, sender, sender_name, body)
     VALUES ($1, 'visitor', (SELECT visitor_name FROM chat_threads WHERE id = $1), $2)
     RETURNING id, sender, sender_name, body, created_at`,
    [thread.id, parsed.value.body]
  );

  // RETURNING သည် ဤ thread ၏ ကိုယ်ပိုင် ဒေတာ (ဖောက်သည် ကိုယ်တိုင် ရိုက်ထည့်ထားသော ဖုန်း) — PII guard က RETURNING ကို မစစ်ပါ
  const upd = await q1(
    `UPDATE chat_threads SET staff_unread = staff_unread + 1, last_message_at = now()
     WHERE id = $1
     RETURNING staff_unread, visitor_name, visitor_phone`,
    [thread.id]
  );

  // ဝန်ထမ်း အွန်လိုင်း မရှိလျှင် အလုပ်ချိန်ပြင် ပြန်ကြားစာ (cooldown အတွင်း တစ်ကြိမ်သာ)
  await offlineAutoReply(thread.id);

  res.status(201).json({ ok: true, message });

  // 🔔 ဝန်ထမ်း မဖတ်ရသေး စာ ပထမဆုံး တစ်စောင် ဖြစ်မှသာ (တစ်ခေါ်တွင် တစ်ကြိမ်) အကြောင်းကြားသည်
  if (upd && upd.staff_unread === 1) {
    sendChatTelegram({ visitor_name: upd.visitor_name, visitor_phone: upd.visitor_phone }, message)
      .catch((e) => console.error('chat telegram failed:', e.message));
  }
});

// ---------------- ဝန်ထမ်း ဘက် (admin inbox) ----------------
const router = Router();
router.use(requireAuth, requirePerm('chat.manage'));

// မဖတ်ရသေး စကားပြောခန်း အရေအတွက် — sidebar 🔔 badge
router.get('/unread-count', async (req, res) => {
  const row = await q1(
    `SELECT COUNT(*)::int AS count, COALESCE(SUM(staff_unread), 0)::int AS messages
     FROM chat_threads WHERE status = 'open' AND staff_unread > 0`
  );
  res.json({ count: row ? row.count : 0, messages: row ? row.messages : 0 });
});

// 💚 ဝန်ထမ်း အွန်လိုင်း heartbeat — inbox ဖွင့်ထားချိန် ၃၀ စက္ကန့်တစ်ချက်
// (website widget က ဤအချက်ကို ကြည့်၍ “အွန်လိုင်း / အလုပ်ချိန်ပြင်” ပြသည်)
router.post('/presence', async (req, res) => {
  await q1(
    `INSERT INTO chat_presence (user_id, last_seen_at) VALUES ($1, now())
     ON CONFLICT (user_id) DO UPDATE SET last_seen_at = now()`,
    [req.user.id]
  );
  res.json({ ok: true, staff_online: true });
});

// စကားပြောခန်း စာရင်း — နောက်ဆုံး စာ (preview) ပါ
router.get('/threads', async (req, res) => {
  const status = String(req.query.status || '').trim();
  // 🤝 တာဝန် အလိုက် စစ်ထုတ်ခြင်း — all (default) | me (ကျွန်ုပ် လက်ခံထားသော) | unassigned (မလက်ခံရသေး)
  const assigned = String(req.query.assigned || '').trim();
  const page = Math.max(1, Number(req.query.page) || 1);
  const perPage = Math.min(50, Math.max(5, Number(req.query.per_page) || 20));
  const conds = [];
  const params = [];
  if (status === 'open' || status === 'closed') {
    params.push(status);
    conds.push(`t.status = $${params.length}`);
  }
  if (assigned === 'me') {
    params.push(req.user.id);
    conds.push(`t.assigned_to = $${params.length}`);
  } else if (assigned === 'unassigned') {
    conds.push('t.assigned_to IS NULL');
  }
  const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';

  const total = await q1(
    `SELECT COUNT(*)::int AS count FROM chat_threads t ${where}`,
    params
  );
  // LIMIT/OFFSET ကို parameter ဖြင့် (အပေါ်တွင် number အဖြစ် စစ်ပြီးသား)
  const rows = await query(
    `SELECT t.id, t.visitor_name, t.visitor_phone, t.status, t.staff_unread, t.visitor_unread,
            t.last_message_at, t.created_at, t.assigned_to, t.assigned_at,
            COALESCE(au.full_name, au.username) AS assignee_name,
            m.body AS last_body, m.sender AS last_sender
     FROM chat_threads t
     LEFT JOIN users au ON au.id = t.assigned_to
     LEFT JOIN LATERAL (
       SELECT body, sender FROM chat_messages WHERE thread_id = t.id ORDER BY id DESC LIMIT 1
     ) m ON true
     ${where}
     ORDER BY t.last_message_at DESC, t.id DESC
     LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, perPage, (page - 1) * perPage]
  );
  res.json({ items: rows.rows, total: total ? total.count : 0, page, per_page: perPage });
});

// စကားပြောခန်း တစ်ခု၏ စာများ — ဖောက်သည် စာများကို ဖတ်ပြီးအဖြစ် မှတ်သည်
router.get('/threads/:id/messages', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id) || id <= 0) return res.status(400).json({ error: 'id မမှန်ပါ' });

  const thread = await q1(
    `SELECT t.id, t.visitor_name, t.visitor_phone, t.status, t.created_at, t.last_message_at,
            t.assigned_to, t.assigned_at, COALESCE(au.full_name, au.username) AS assignee_name
     FROM chat_threads t LEFT JOIN users au ON au.id = t.assigned_to
     WHERE t.id = $1`,
    [id]
  );
  if (!thread) return res.status(404).json({ error: 'စကားပြောခန်း မတွေ့ပါ' });

  const rows = await query(
    `SELECT id, sender, sender_name, body, created_at
     FROM chat_messages WHERE thread_id = $1 AND id > $2
     ORDER BY id ASC LIMIT 200`,
    [id, afterId(req.query.after)]
  );

  if (rows.rows.some((m) => m.sender === 'visitor')) {
    await q1(
      `UPDATE chat_threads SET staff_unread = 0, last_staff_seen_at = now() WHERE id = $1`,
      [id]
    );
  }

  res.json({ thread, messages: rows.rows });
});

// ဝန်ထမ်း ပြန်ချက်
router.post('/threads/:id/messages', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id) || id <= 0) return res.status(400).json({ error: 'id မမှန်ပါ' });
  const parsed = parseOr400(chatMessageSchema, req.body);
  if (parsed.error) return res.status(400).json({ error: parsed.error });

  const thread = await q1(`SELECT id, status, assigned_to FROM chat_threads WHERE id = $1`, [id]);
  if (!thread) return res.status(404).json({ error: 'စကားပြောခန်း မတွေ့ပါ' });
  if (thread.status !== 'open') {
    return res.status(409).json({ error: 'ပိတ်ထားသော စကားပြောခန်းဖြစ်သည် — ပြန်ဖွင့်မှ ဖြေနိုင်မည်' });
  }

  // 🔒 Reply guard — အခြားသူ လက်ခံထားသော ခန်းကို တိုက်ရိုက် မ ပြန်နိုင်ရ (နှစ်ယောက် တစ်ချိန်တည်း
  //    ဖြေမိခြင်း ကာကွယ်)။ `takeover: true` ဖြင့် သာ ခေါ်ယူပြီး ပြန်နိုင်သည် — Activity log ကျန်
  const takeover = (req.body || {}).takeover === true;
  if (thread.assigned_to && thread.assigned_to !== req.user.id) {
    const holder = await q1(
      `SELECT COALESCE(NULLIF(full_name, ''), username) AS name FROM users WHERE id = $1`,
      [thread.assigned_to]
    );
    const holderName = (holder && holder.name) || 'အခြား ဝန်ထမ်း';
    if (!takeover) {
      return res.status(409).json({
        error: `ဤစကားပြောခန်းကို ${holderName} လက်ခံထားသည် — ခေါ်ယူပြီးမှ ပြန်နိုင်ပါမည်`,
        code: 'ASSIGNED_TO_OTHER',
        assignee_name: holderName,
      });
    }
    await q1(
      `UPDATE chat_threads SET assigned_to = $1, assigned_at = now() WHERE id = $2`,
      [req.user.id, id]
    );
    await logActivity(req.user, 'chat_assign', 'chat_thread', id, { takeover: true, from: thread.assigned_to });
  }

  const senderName = req.user.full_name || req.user.username || '';
  const message = await q1(
    `INSERT INTO chat_messages (thread_id, sender, sender_user_id, sender_name, body)
     VALUES ($1, 'staff', $2, $3, $4)
     RETURNING id, sender, sender_name, body, created_at`,
    [id, req.user.id, senderName, parsed.value.body]
  );
  await q1(
    `UPDATE chat_threads SET visitor_unread = visitor_unread + 1, last_message_at = now() WHERE id = $1`,
    [id]
  );
  await logActivity(req.user, 'chat_reply', 'chat_thread', id, { length: parsed.value.body.length });

  res.status(201).json({ ok: true, message });
});

// ဖွင့်/ပိတ်
router.patch('/threads/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id) || id <= 0) return res.status(400).json({ error: 'id မမှန်ပါ' });
  const status = String((req.body || {}).status || '').trim();
  if (status !== 'open' && status !== 'closed') return res.status(400).json({ error: 'အခြေအနေ မမှန်ပါ' });

  const row = await q1(
    `UPDATE chat_threads SET status = $1 WHERE id = $2 RETURNING id, status`,
    [status, id]
  );
  if (!row) return res.status(404).json({ error: 'စကားပြောခန်း မတွေ့ပါ' });
  await logActivity(req.user, 'chat_status', 'chat_thread', id, { status });
  res.json({ ok: true, thread: row });
});

// 🤝 လက်ခံခြင်း — မိမိ လက်ခံမည် (assign=true) / လွှတ်မည် (assign=false)
// · idempotent — မိမိ လက်ခံထားပြီးသားကို ထပ်နှိပ်လျှင်လည်း အတူတူ ရလဒ်
// · ဝန်ထမ်း တစ်ဦးသာ တာဝန်ယူနိုင် — လက်ရှိ လက်ခံထားသူ ရှိနေလျှင် အခြားသူ လက်ခံလိုက်ပါက
//   လက်ရှိ သူ့အစား ဖြစ်သွားမည် (ခေါ်ယူခြင်း) — Activity log တွင် ခြေရာကျန်
router.post('/threads/:id/assign', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id) || id <= 0) return res.status(400).json({ error: 'id မမှန်ပါ' });
  const assign = (req.body || {}).assign !== false;

  // ⚠️ parameter အရေအတွက် ကွဲပြားသဖြင့် query နှစ်ခုကို ခွဲရေးသည် ($2 မပါဘဲ [id] ပို့လျှင်
  //    bind error → 500 ဖြစ်သည်)
  const row = assign
    ? await q1(
      `UPDATE chat_threads SET assigned_to = $1, assigned_at = now()
       WHERE id = $2 RETURNING id, assigned_to, assigned_at`,
      [req.user.id, id]
    )
    : await q1(
      `UPDATE chat_threads SET assigned_to = NULL, assigned_at = NULL
       WHERE id = $1 RETURNING id, assigned_to, assigned_at`,
      [id]
    );
  if (!row) return res.status(404).json({ error: 'စကားပြောခန်း မတွေ့ပါ' });

  const who = req.user.full_name || req.user.username || '';
  await logActivity(req.user, assign ? 'chat_assign' : 'chat_unassign', 'chat_thread', id, { who });
  res.json({ ok: true, thread: row, assignee_name: assign ? who : null });
});

// စကားပြောခန်း ဖျက်ခြင်း — admin သာ (activity log မှတ်သည် · စာများ CASCADE ဖြင့် ပါသွားသည်)
router.delete('/threads/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id) || id <= 0) return res.status(400).json({ error: 'id မှန်ပါ' });
  const row = await q1(`DELETE FROM chat_threads WHERE id = $1 RETURNING id`, [id]);
  if (!row) return res.status(404).json({ error: 'စကားပြောခန်း မတွေ့ပါ' });
  await logActivity(req.user, 'chat_delete', 'chat_thread', id, null);
  res.json({ ok: true });
});

export default router;
