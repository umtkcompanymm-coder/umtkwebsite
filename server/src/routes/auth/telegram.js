// ⚙️ routes/auth/telegram.js — auth.js မှ ခွဲထုတ် (2026-12-02)
import { Router } from 'express';
import { crypto, getSetting, getWebhookSecret, isTelegramEnabled, logActivity, q1, requireAuth, safeEqual, safeUser, telegramWebhookLimit } from './shared.js';

const router = Router();

router.get('/telegram/link', requireAuth, async (req, res) => {
  if (!(await isTelegramEnabled())) return res.status(400).json({ error: 'Telegram Bot မဖွင့်ရသေးပါ' });
  const botName = String((await getSetting('telegram_bot_name')) || 'YourBot').replace(/^@+/, '');
  const linkToken = crypto.randomBytes(24).toString('hex');
  await q1(
    "UPDATE users SET telegram_link_token = $1, telegram_link_token_expires = now() + interval '10 minutes' WHERE id = $2",
    [linkToken, req.user.id]
  );
  const link = `https://t.me/${botName}?start=link_${req.user.id}_${linkToken}`;
  res.json({ link, bot_name: botName, expires_in_minutes: 10 });
});

router.post('/telegram/webhook', telegramWebhookLimit, async (req, res) => {
  // 🔐 C-2 fix (1/2) — Telegram မှ ပို့သော update ဖြစ်ကြောင်း secret_token header ဖြင့် စစ်သည်
  // (setWebhook မှတ်ပုံတင်ချိန်တွင် ဤ secret ကို Telegram သို့ ပေးထားသည် —
  //  attacker မှ endpoint သို့ အတု POST ပို့လျှင် 403)
  const secret = await getWebhookSecret();
  if (!secret || !safeEqual(req.headers['x-telegram-bot-api-secret-token'], secret)) {
    return res.status(403).json({ error: 'Unauthorized webhook' });
  }
  try {
    const msg = req.body?.message || req.body?.my_chat_member;
    if (!msg) return res.json({ ok: true });
    const chatId = String(msg.chat?.id || '');
    const text = msg.text || '';
    // 🔐 C-2 fix (2/2) — token ပါမှသာ bind · /start link_<userId> (token မပါ) ဟောင်းပုံစံကို
    // လက်မခံတော့ပါ — token ကိုလည်း DB ရှိ one-time token နှင့် ကိုက်ညီမှသာ
    const m = /^\/start\s+link_(\d+)_([A-Za-z0-9]{16,})/.exec(text);
    if (m && chatId) {
      const userId = parseInt(m[1], 10);
      const linkToken = m[2];
      if (userId) {
        const user = await q1(
          `SELECT * FROM users WHERE id = $1 AND telegram_link_token = $2 AND telegram_link_token_expires >= now()`,
          [userId, linkToken]
        );
        if (user) {
          await q1(
            "UPDATE users SET telegram_chat_id = $1, telegram_link_token = '', telegram_link_token_expires = NULL WHERE id = $2",
            [chatId, userId]
          );
          const { sendMessage } = await import('../../lib/telegram.js');
          await sendMessage(chatId, `✅ <b>Telegram ချိတ်ဆက်ပြီးပါပြီ!</b>\n\n${user.full_name || user.username} အတွက် OTP code များကို ဤ Bot မှ ပို့ပေးမည်။`);
          await logActivity({ id: user.id, username: user.username }, 'telegram_link', 'user', user.id, { chat_id: chatId });
        }
      }
    }
  } catch (e) {
    console.error('[telegram-webhook] error:', e.message);
  }
  res.json({ ok: true });
});

router.post('/telegram/unlink', requireAuth, async (req, res) => {
  await q1("UPDATE users SET telegram_chat_id = '' WHERE id = $1", [req.user.id]);
  if (req.user.otp_method === 'telegram') {
    await q1("UPDATE users SET otp_method = 'email' WHERE id = $1", [req.user.id]);
  }
  await logActivity(req.user, 'telegram_unlink', 'user', req.user.id);
  const row = await q1('SELECT * FROM users WHERE id = $1', [req.user.id]);
  res.json({ user: await safeUser(row) });
});

export default router;
