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
// ⏳ auto-assign timeout — ဤ စက္ကန့်အတွင်း ဝန်ထမ်း မ ဖွင့်/မ လက်ခံလျှင် ပြန်လွှတ်၍ နောက်တစ်ဦးကို ခွဲ
const ACCEPT_TIMEOUT_SECONDS = 90;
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
async function pickAutoAssignee(excludeId = null) {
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
         AND ($2::int IS NULL OR u.id <> $2)
       ORDER BY a.last_at ASC NULLS FIRST, p.last_seen_at ASC
       LIMIT 1`,
      [String(PRESENCE_SECONDS), excludeId]
    );
    return row || null;
  } catch (e) {
    // ခွဲမရလျှင် ဖောက်သည် စတင်မှုကို မပျက်စေရ — log သာ (မလက်ခံရသေး အဖြစ် ကျန်)
    console.error('chat auto-assign failed:', e.message);
    return null;
  }
}

// ⏳ ကာလ ကျော်လွန် တာဝန် — auto-assign ဖြစ်ပြီး `ACCEPT_TIMEOUT_SECONDS` အတွင်း ဝန်ထမ်း မ ဖွင့်/မ လက်ခံ
//   သေးလျှင် ပြန်လွှတ်၍ နောက်တစ်ဦး (အွန်လိုင်း ရှိလျှင်) ကို ခွဲပေးသည်။ ဖြစ်ရပ် တစ်ခုစီကို timeline
//   (`chat_thread_events` action `timeout`) + activity log (`chat_assign_timeout`) တွင် မှတ်သည်။
//   Poll တိုင်း ခေါ်သဖြင့် cron မလို — UPDATE ကို အတိတ်တူ စစ်ထားသဖြင့် ဖွင့်ပြီးသား ခန်းကို မ ပြန်လွှတ်ပါ။
async function sweepStaleAssignments() {
  let stale;
  try {
    stale = await query(
      `SELECT t.id, t.assigned_to, COALESCE(NULLIF(u.full_name, ''), u.username) AS assignee_name
       FROM chat_threads t LEFT JOIN users u ON u.id = t.assigned_to
       WHERE t.status = 'open' AND t.assigned_to IS NOT NULL AND t.assigned_at IS NOT NULL
         AND t.assigned_at < now() - ($1 || ' seconds')::interval
         AND (t.assigned_ack_at IS NULL OR t.assigned_ack_at < t.assigned_at)`,
      [String(ACCEPT_TIMEOUT_SECONDS)]
    );
  } catch (e) {
    console.error('chat timeout sweep failed:', e.message);
    return;
  }
  for (const t of stale.rows) {
    try {
      const rel = await q1(
        `UPDATE chat_threads
         SET assigned_to = NULL, assigned_at = NULL, assigned_ack_at = NULL
         WHERE id = $1 AND assigned_to = $2
           AND (assigned_ack_at IS NULL OR assigned_ack_at < assigned_at)
         RETURNING id`,
        [t.id, t.assigned_to]
      );
      if (!rel) continue; // ဤအခိုက် ဝန်ထမ်းက ဖွင့်/လက်ခံလိုက်ပြီ
      const prev = { id: t.assigned_to, full_name: t.assignee_name };
      await addThreadEvent(t.id, prev, 'timeout');
      await logActivity(null, 'chat_assign_timeout', 'chat_thread', t.id, {
        assigned_to: t.assigned_to, name: t.assignee_name, seconds: ACCEPT_TIMEOUT_SECONDS,
      });

      // နောက်တစ်ဦး — timeout ဖြစ်သူ ကလွဲ (အွန်လိုင်း မရှိလျှင် မ ခွဲ · ဖောက်သည် စောင့်နေမည်)
      const next = await pickAutoAssignee(t.assigned_to);
      if (next) {
        await q1(
          `UPDATE chat_threads SET assigned_to = $1, assigned_at = now() WHERE id = $2`,
          [next.id, t.id]
        );
        await addThreadEvent(t.id, { id: next.id, full_name: next.name }, 'auto_assign');
        await logActivity(null, 'chat_auto_assign', 'chat_thread', t.id, { assigned_to: next.id, name: next.name });
      }
    } catch (e) {
      console.error('chat timeout release failed:', e.message);
    }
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
    // စနစ် ခွဲပေးခြင်းကို ဝန်ထမ်းကိုယ်တိုင် လက်ခံခြင်းနှင့် ခွဲပြ (timeline တွင် ရှင်းရန်)
    await addThreadEvent(thread.id, { id: auto.id, full_name: auto.name }, 'auto_assign');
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
// 🔔 popup အတွက် — **filter နှင့် ကင်းလွတ်** သော “ကျွန်ုပ်ထံ အသစ် ရောက်လာ” စာရင်း
//    mine = ကျွန်ုပ်ထံ ခွဲပေးခံရပြီး မ ဖွင့်/မ လက်ခံရသေး (ack မရှိ · ၉၀ စက္ကန့် timeout မတိုင်မီ)
//    open = မည်သူမျှ မ ခွဲရသေး · မ ဖတ်ရသေး (အွန်လိုင်း ဝန်ထမ်း အားလုံး လက်ခံနိုင်)
//    `assigned_at` ပါ ပေးသည် — client က popup ကို “ခန်း × assignment အကြိမ်” အလိုက် စစ်ရန်
const ALERT_COLS = `t.id, t.visitor_name, t.visitor_phone, t.status, t.assigned_to, t.assigned_at,
                    t.last_message_at, m.body AS last_body, m.sender AS last_sender`;
const ALERT_JOIN = `LEFT JOIN LATERAL (
    SELECT body, sender FROM chat_messages WHERE thread_id = t.id ORDER BY id DESC LIMIT 1
  ) m ON true`;
async function loadChatAlerts(userId) {
  const mine = await query(
    `SELECT ${ALERT_COLS} FROM chat_threads t ${ALERT_JOIN}
     WHERE t.status = 'open' AND t.assigned_to = $1
       AND (t.assigned_ack_at IS NULL OR t.assigned_ack_at < t.assigned_at)
     ORDER BY t.assigned_at DESC NULLS LAST LIMIT 5`,
    [userId]
  );
  const open = await query(
    `SELECT ${ALERT_COLS} FROM chat_threads t ${ALERT_JOIN}
     WHERE t.status = 'open' AND t.assigned_to IS NULL AND t.staff_unread > 0
     ORDER BY t.last_message_at DESC LIMIT 5`
  );
  return { mine: mine.rows, open: open.rows };
}

// 🔔 အသိပေးချက် poll — မည်သည့် admin စာမျက်နှာတွင်မဆို (AdminLayout) ခေါ်နိုင်သည်
//    `sweepStaleAssignments()` ကိုပါ မောင်းနှင် → ၉၀ စက္ကန့် timeout ကို အမြဲ အသက်ဝင်စေ
router.get('/alerts', async (req, res) => {
  await sweepStaleAssignments();
  const alerts = await loadChatAlerts(req.user.id);
  const unread = await q1(
    `SELECT COALESCE(SUM(staff_unread), 0)::int AS n FROM chat_threads WHERE status = 'open'`
  );
  const waiting = await q1(
    `SELECT COUNT(*)::int AS n FROM chat_threads
     WHERE status = 'open' AND assigned_to IS NULL AND staff_unread > 0`
  );
  const online = await q1(
    `SELECT COUNT(*)::int AS n FROM chat_presence WHERE last_seen_at > now() - ($1 || ' seconds')::interval`,
    [String(PRESENCE_SECONDS)]
  );
  res.json({
    ...alerts,
    unread_total: unread?.n ?? 0,
    waiting: waiting?.n ?? 0,
    staff_online: online?.n ?? 0,
  });
});

router.get('/unread-count', async (req, res) => {
  // ⏳ sidebar badge က ၃၀ စက္ကန့်တစ်ချက် poll လုပ်သည် — chat စာမျက်နှာ မ ဖွင့်ထားလည်း
  //    ၉၀ စက္ကန့် timeout က အလိုအလျောက် အလုပ်လုပ်ရန် ဤနေရာတွင်လည်း sweep လုပ်
  await sweepStaleAssignments();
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

// 📊 ခွဲခြမ်းစိတ်ဖြာ — ကာလ အလိုက် ဘယ်ဝန်ထမ်း ဘယ်လောက် ဖြေသည် (စာ အရေအတွက် · ခန်း · ပထမ ဖြေချိန် · လက်ခံ/လွှဲ/အချိန်ကုန်)
//    · `from`/`to` = YYYY-MM-DD (မပါလျှင် နောက်ဆုံး ရက် ၃၀) · `to` ရက် အပြည့် ပါဝင်သည်
//    · ဖြေသည့် သူကို `chat_messages.sender_user_id` (တိတိ) ဖြင့် တွက်သည်; sender_user_id မရှိသော စာ
//      (အဟောင်း) ကို အမည်ဖြင့် မ ခွဲ — "စနစ်/မသိ" အောက်တွင် ပေါင်း
router.get('/analytics', async (req, res) => {
  const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));
  const today = new Date();
  const defTo = today.toISOString().slice(0, 10);
  const defFrom = new Date(today.getTime() - 29 * 86400000).toISOString().slice(0, 10);
  const from = isDate(String(req.query.from || '')) ? String(req.query.from) : defFrom;
  const to = isDate(String(req.query.to || '')) ? String(req.query.to) : defTo;
  const start = new Date(`${from}T00:00:00Z`);
  const end = new Date(new Date(`${to}T00:00:00Z`).getTime() + 86400000);
  if (start > end) return res.status(400).json({ error: 'ကာလ မမှန်ပါ' });
  const range = [start.toISOString(), end.toISOString()];

  // ခန်း စုစုပေါင်း · ဖြေပြီး/မ ဖြေရသေး · စာ အရေအတွက် · ပျမ်းမျှ ပထမ ဖြေချိန်
  const totalsRow = await q1(
    `SELECT COUNT(*)::int AS threads,
            COUNT(*) FILTER (WHERE EXISTS (
              SELECT 1 FROM chat_messages m WHERE m.thread_id = t.id AND m.sender = 'staff'
            ))::int AS answered,
            ROUND(AVG(EXTRACT(EPOCH FROM (fs.first_at - t.created_at))))::int AS avg_first_reply_sec
     FROM chat_threads t
     LEFT JOIN LATERAL (
       SELECT MIN(m.created_at) AS first_at FROM chat_messages m
       WHERE m.thread_id = t.id AND m.sender = 'staff'
     ) fs ON true
     WHERE t.created_at >= $1 AND t.created_at < $2`,
    range
  );
  const msgTotals = await q1(
    `SELECT COUNT(*) FILTER (WHERE sender = 'staff')::int AS staff_messages,
            COUNT(*) FILTER (WHERE sender = 'visitor')::int AS visitor_messages
     FROM chat_messages WHERE created_at >= $1 AND created_at < $2`,
    range
  );

  // ဝန်ထမ်း အလိုက် — ဖြေစာ / ဖြေခဲ့သော ခန်း
  const msgRows = await query(
    `SELECT m.sender_user_id AS user_id, COUNT(*)::int AS replies,
            COUNT(DISTINCT m.thread_id)::int AS threads
     FROM chat_messages m
     WHERE m.sender = 'staff' AND m.sender_user_id IS NOT NULL
       AND m.created_at >= $1 AND m.created_at < $2
     GROUP BY m.sender_user_id`,
    range
  );

  // ဝန်ထမ်း အလိုက် — ပထမ ဖြေချိန် (ခန်း တစ်ခုလျှင် ပထမ ဖြေသူကို ချီးမြှင့်)
  const firstRows = await query(
    `WITH fs AS (
       SELECT DISTINCT ON (m.thread_id) m.thread_id, m.sender_user_id, m.created_at
       FROM chat_messages m
       WHERE m.sender = 'staff' AND m.sender_user_id IS NOT NULL
       ORDER BY m.thread_id, m.id
     )
     SELECT fs.sender_user_id AS user_id, COUNT(*)::int AS first_replies,
            ROUND(AVG(EXTRACT(EPOCH FROM (fs.created_at - t.created_at))))::int AS avg_first_reply_sec
     FROM fs JOIN chat_threads t ON t.id = fs.thread_id
     WHERE t.created_at >= $1 AND t.created_at < $2
     GROUP BY fs.sender_user_id`,
    range
  );

  // ဝန်ထမ်း အလိုက် — လက်ခံ / လွှဲ / အချိန်ကုန် (timeline event)
  const evRows = await query(
    `SELECT user_id,
            COUNT(*) FILTER (WHERE action IN ('accept', 'takeover'))::int AS accepts,
            COUNT(*) FILTER (WHERE action = 'reject')::int AS rejects,
            COUNT(*) FILTER (WHERE action = 'timeout')::int AS timeouts
     FROM chat_thread_events
     WHERE user_id IS NOT NULL AND created_at >= $1 AND created_at < $2
     GROUP BY user_id`,
    range
  );

  // 🤝 ငြင်း/လွှဲ (reject) + အချိန်ကုန် (timeout) — ဝန်ထမ်း × အကြောင်းရင်း
  const handRows = await query(
    `SELECT user_id,
            COUNT(*) FILTER (WHERE action = 'reject' AND reason = 'busy')::int AS busy,
            COUNT(*) FILTER (WHERE action = 'reject' AND reason = 'shift_end')::int AS shift_end,
            COUNT(*) FILTER (WHERE action = 'reject' AND reason = 'not_my_area')::int AS not_my_area,
            COUNT(*) FILTER (WHERE action = 'timeout')::int AS timeout,
            COUNT(*)::int AS total
     FROM chat_thread_events
     WHERE user_id IS NOT NULL AND action IN ('reject', 'timeout')
       AND created_at >= $1 AND created_at < $2
     GROUP BY user_id`,
    range
  );

  const names = await query(
    `SELECT id, COALESCE(NULLIF(full_name, ''), username) AS name FROM users LIMIT 5000`
  );
  const nameOf = new Map(names.rows.map((u) => [u.id, u.name]));

  const map = new Map();
  const rowOf = (id) => {
    if (!map.has(id)) {
      map.set(id, {
        user_id: id,
        name: nameOf.get(id) || (id == null ? '—' : `#${id}`),
        replies: 0, threads: 0,
        first_replies: 0, avg_first_reply_sec: null,
        accepts: 0, rejects: 0, timeouts: 0,
      });
    }
    return map.get(id);
  };
  for (const r of msgRows.rows) {
    const o = rowOf(r.user_id);
    o.replies = r.replies;
    o.threads = r.threads;
  }
  for (const r of firstRows.rows) {
    const o = rowOf(r.user_id);
    o.first_replies = r.first_replies;
    o.avg_first_reply_sec = r.avg_first_reply_sec;
  }
  for (const r of evRows.rows) {
    const o = rowOf(r.user_id);
    o.accepts = r.accepts;
    o.rejects = r.rejects;
    o.timeouts = r.timeouts;
  }
  const staff = [...map.values()].sort((a, b) =>
    b.replies - a.replies || b.accepts - a.accepts || String(a.name).localeCompare(String(b.name)));

  res.json({
    from, to,
    totals: {
      threads: totalsRow?.threads ?? 0,
      answered: totalsRow?.answered ?? 0,
      unanswered: (totalsRow?.threads ?? 0) - (totalsRow?.answered ?? 0),
      avg_first_reply_sec: totalsRow?.avg_first_reply_sec ?? null,
      staff_messages: msgTotals?.staff_messages ?? 0,
      visitor_messages: msgTotals?.visitor_messages ?? 0,
    },
    staff,
    // 🤝 ငြင်း/လွှဲ စာရင်း — ဝန်ထမ်း အလိုက် (အကြောင်းရင်း ခွဲ) + အကြောင်းရင်း အလိုက် စုစုပေါင်း
    handoffs: (() => {
      const by_reason = { busy: 0, shift_end: 0, not_my_area: 0, timeout: 0 };
      let total = 0;
      const by_staff = handRows.rows
        .map((h) => ({
          user_id: h.user_id,
          name: nameOf.get(h.user_id) || `#${h.user_id}`,
          busy: h.busy, shift_end: h.shift_end, not_my_area: h.not_my_area, timeout: h.timeout,
          total: h.total,
        }))
        .sort((a, b) => b.total - a.total || String(a.name).localeCompare(String(b.name)));
      for (const s of by_staff) {
        by_reason.busy += s.busy;
        by_reason.shift_end += s.shift_end;
        by_reason.not_my_area += s.not_my_area;
        by_reason.timeout += s.timeout;
        total += s.total;
      }
      return { total, by_reason, by_staff };
    })(),
  });
});

// စကားပြောခန်း စာရင်း — နောက်ဆုံး စာ (preview) ပါ
router.get('/threads', async (req, res) => {
  // ⏳ ကာလ ကျော် တာဝန်များကို ဦးစွာ ပြန်လွှတ်/ပြန်ခွဲ (ရလဒ် မှန် ဖြစ်ရန်)
  await sweepStaleAssignments();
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
  // 💚 အွန်လိုင်း ဝန်ထမ် ရှိ/မရှိ + စောင့်နေသူ (ဖောက်သည် စာ ရောက်ပြီး မ ခွဲရသေး) — UI က
  //    အွန်လိုင်း ဝန်ထမ်း မ ရှိလျှင် အားလုံးကို “စောင့်နေသူ ရှိသည်” သတိပေးနိုင်ရန်
  const online = await q1(
    `SELECT COUNT(*)::int AS n
     FROM chat_presence p JOIN users u ON u.id = p.user_id
     WHERE u.active
       AND (u.role IN ('superadmin', 'admin') OR 'chat.manage' = ANY(u.permissions))
       AND p.last_seen_at > now() - ($1 || ' seconds')::interval`,
    [String(PRESENCE_SECONDS)]
  );
  const waiting = await q1(
    `SELECT COUNT(*)::int AS n FROM chat_threads
     WHERE status = 'open' AND assigned_to IS NULL AND staff_unread > 0`
  );
  const alerts = await loadChatAlerts(req.user.id);
  res.json({
    items: rows.rows,
    total: total ? total.count : 0,
    page,
    per_page: perPage,
    staff_online: online ? online.n : 0,
    waiting: waiting ? waiting.n : 0,
    alerts,
  });
});

// စကားပြောခန်း တစ်ခု၏ စာများ — ဖောက်သည် စာများကို ဖတ်ပြီးအဖြစ် မှတ်သည်
router.get('/threads/:id/messages', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id) || id <= 0) return res.status(400).json({ error: 'id မမှန်ပါ' });

  const thread = await q1(
    `SELECT t.id, t.visitor_name, t.visitor_phone, t.status, t.created_at, t.last_message_at,
            t.assigned_to, t.assigned_at, t.assigned_ack_at,
            COALESCE(au.full_name, au.username) AS assignee_name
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

  // ⏳ တာဝန်ရသူ ကိုယ်တိုင် ခန်း ဖွင့်ကြည့်လျှင် ack မှတ် → timeout က မ ပြန်လွှတ်တော့ပါ
  if (thread.assigned_to === req.user.id) {
    await q1(
      `UPDATE chat_threads SET assigned_ack_at = now()
       WHERE id = $1 AND (assigned_ack_at IS NULL OR assigned_ack_at < assigned_at)`,
      [id]
    );
    thread.assigned_ack_at = new Date();
  }

  if (rows.rows.some((m) => m.sender === 'visitor')) {
    await q1(
      `UPDATE chat_threads SET staff_unread = 0, last_staff_seen_at = now() WHERE id = $1`,
      [id]
    );
  }

  // 🤝 တာဝန်ခံမှု သမိုင်း — ဘယ်ဝန်ထမ်းက လက်ခံ/ငြင်း/လွှဲခဲ့သည် (chat timeline)
  const events = await query(
    `SELECT id, user_id, user_name, action, reason, created_at
     FROM chat_thread_events WHERE thread_id = $1
     ORDER BY id DESC LIMIT 30`,
    [id]
  );

  res.json({ thread, messages: rows.rows, events: events.rows.reverse() });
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

  // 🔒 တာဝန် အချက်အလက်ကို status နှင့် ကိုက်ညီစေ — ပိတ်ချိန်/ပြန်ဖွင့်ချိန် ၂ မျိုးလုံးတွင်
  //    `assigned_to`/`assigned_at`/`assigned_ack_at` ကို တစ်ပြိုင်နက် ရှင်းသည်။
  //    ယခင် — ပိတ်ထားစဉ် တာဝန်ရသူ ကျန်ခဲ့သဖြင့် ပြန်ဖွင့်လိုက်သည်နှင့် `assigned_at` က
  //    ကြာမြင့်ပြီးသား ဖြစ်နေ၍ ၉၀ စက္ကန့် timeout sweep က ချက်ချင်း ပြန်လွှဲပစ်နိုင်ခဲ့သည်။
  //    status မ ပြောင်းလျှင် (open → open) ရှိနေသော တာဝန်ကို မ ထိပါ။
  const cur = await q1(`SELECT id, status, assigned_to FROM chat_threads WHERE id = $1`, [id]);
  if (!cur) return res.status(404).json({ error: 'စကားပြောခန်း မတွေ့ပါ' });
  const clearing = cur.status !== status;
  const row = await q1(
    clearing
      ? `UPDATE chat_threads
           SET status = $1, assigned_to = NULL, assigned_at = NULL, assigned_ack_at = NULL
         WHERE id = $2
         RETURNING id, status, assigned_to, assigned_at, assigned_ack_at`
      : `UPDATE chat_threads SET status = $1 WHERE id = $2 RETURNING id, status`,
    [status, id]
  );
  if (!row) return res.status(404).json({ error: 'စကားပြောခန်း မတွေ့ပါ' });
  await logActivity(req.user, 'chat_status', 'chat_thread', id,
    clearing ? { status, cleared_assignee: cur.assigned_to } : { status });
  res.json({ ok: true, thread: row });
});

// 📝 တာဝန်ခံမှု event — ဘယ်ဝန်ထမ်းက လက်ခံ/ငြင်း/လွှဲခဲ့သည် (chat timeline အတွက်)
//    failure ဖြစ်လျှင် လက်ခံမှု ကို မ ပျက်စေရ — log သာ
//    `reason` ကို တရားဝင် တန်ဖိုး ဖြစ်မှသာ လွှဲပေးရသည် — စစ်ဆေးမှု တစ်နေရာတည်း (ခေါ်သူ) တွင်
const REJECT_REASONS = new Set(['busy', 'shift_end', 'not_my_area']);
async function addThreadEvent(threadId, user, action, reason = '') {
  try {
    await q1(
      `INSERT INTO chat_thread_events (thread_id, user_id, user_name, action, reason)
       VALUES ($1, $2, $3, $4, $5)`,
      [threadId, user?.id ?? null, user?.full_name || user?.username || '', action, reason]
    );
  } catch (e) {
    console.error('chat thread event failed:', e.message);
  }
}

// 🤝 လက်ခံခြင်း — မိမိ လက်ခံမည် (assign=true) / လွှတ်မည် (assign=false)
// · idempotent — မိမိ လက်ခံထားပြီးသားကို ထပ်နှိပ်လျှင်လည်း အတူတူ ရလဒ်
// · ဝန်ထမ်း တစ်ဦးသာ တာဝန်ယူနိုင် — လက်ရှိ လက်ခံထားသူ ရှိနေလျှင် အခြားသူ လက်ခံလိုက်ပါက
//   လက်ရှိ သူ့အစား ဖြစ်သွားမည် (ခေါ်ယူခြင်း) — Activity log တွင် ခြေရာကျန်
router.post('/threads/:id/assign', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id) || id <= 0) return res.status(400).json({ error: 'id မမှန်ပါ' });
  const b = req.body || {};
  const who = req.user.full_name || req.user.username || '';

  // ── တာဝန်ယူ (accept · takeover) — **atomic** UPDATE တစ်ခုတည်း
  //    · ဝန်ထမ်း ၂ ဦး တစ်ပြိုင်နက် နှိပ်လျှင် တစ်ဦးသာ ရမည် (ကျန်သူ 409)
  //    · takeover မဟုတ်လျှင် `assigned_to` ဗလာ/မိမိ ဖြစ်မှသာ (ခေါ်ယူခြင်း မပါ)
  //    · `before` CTE က မူလ ကိုင်ထားသူကို တစ်ချက်တည်း ယူသည် — audit `from` နှင့် 409 အမည်
  if (b.assign !== false) {
    const takeover = b.takeover === true;
    const r = await q1(
      `WITH before AS (
         SELECT t.id, t.assigned_to, t.status,
                COALESCE(NULLIF(u.full_name, ''), u.username) AS holder
         FROM chat_threads t LEFT JOIN users u ON u.id = t.assigned_to
         WHERE t.id = $2
       ), upd AS (
         UPDATE chat_threads t
         SET assigned_to = $1, assigned_at = now(), assigned_ack_at = now()
         FROM before b
         WHERE t.id = b.id AND b.status = 'open'      -- 🔒 ပိတ်ထားသော ခန်း လက်ခံ မ ရ
           AND ($3::boolean OR t.assigned_to IS NULL OR t.assigned_to = $1)
         RETURNING t.id, t.assigned_to, t.assigned_at
       )
       SELECT b.assigned_to AS prev_assigned_to, b.holder, b.status, u.id, u.assigned_to, u.assigned_at
       FROM before b LEFT JOIN upd u ON true`,
      [req.user.id, id, takeover]
    );
    if (!r) return res.status(404).json({ error: 'စကားပြောခန်း မတွေ့ပါ' });
    if (!r.id) {
      // 🔒 ပိတ်ထားသော ခန်း — လက်ခံ/ခေါ်ယူ မ ရ (ပြန်ဖွင့်မှ)
      if (r.status === 'closed') {
        return res.status(409).json({
          error: 'ပိတ်ထားသော စကားပြောခန်း ဖြစ်သည် — ပြန်ဖွင့်မှ လက်ခံနိုင်မည်',
          code: 'THREAD_CLOSED',
        });
      }
      // အခြားသူ ကိုင်ထားပြီး — client က ခေါ်ယူမည်လား မေးနိုင်
      return res.status(409).json({
        error: `ဤစကားပြောခန်းကို ${r.holder || 'အခြား ဝန်ထမ်း'} လက်ခံထားပြီးဖြစ်သည်`,
        code: 'ASSIGNED_TO_OTHER',
        assignee_name: r.holder || null,
      });
    }
    await addThreadEvent(id, req.user, takeover ? 'takeover' : 'accept');
    await logActivity(req.user, 'chat_assign', 'chat_thread', id,
      takeover ? { who, takeover: true, from: r.prev_assigned_to } : { who });
    return res.json({
      ok: true,
      thread: { id: r.id, assigned_to: r.assigned_to, assigned_at: r.assigned_at },
      assignee_name: who,
    });
  }

  // ── လွှတ် / ငြင်း (release·reject) — အကြောင်းရင်း ပါလျှင် 'reject' အဖြစ် မှတ်သည်
  const raw = String(b.reason || '').trim();
  const reason = REJECT_REASONS.has(raw) ? raw : '';
  const row = await q1(
    `UPDATE chat_threads SET assigned_to = NULL, assigned_at = NULL, assigned_ack_at = NULL
     WHERE id = $1 RETURNING id, assigned_to, assigned_at`,
    [id]
  );
  if (!row) return res.status(404).json({ error: 'စကားပြောခန်း မတွေ့ပါ' });
  await addThreadEvent(id, req.user, reason ? 'reject' : 'release', reason);
  await logActivity(req.user, reason ? 'chat_reject' : 'chat_unassign', 'chat_thread', id, { who, reason });
  res.json({ ok: true, thread: row, assignee_name: null });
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
