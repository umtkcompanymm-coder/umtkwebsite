import { Router } from 'express';
import { verifyAgentMailWebhook, handleAgentMailEvent } from '../lib/agentMail.js';
import { rateLimit } from '../lib/rateLimit.js';

const router = Router();

// 🔐 webhook brute-force ကာကွယ် — AgentMail retry (8 ကြိမ် · ~27h) ကို မဆီးရန် သင့်တင့်သော cap
const webhookLimit = rateLimit({ windowMs: 60 * 1000, max: 120, keyPrefix: 'agentmail-webhook', code: 'rate_limited' });

// ============================================================
//  📥 POST /api/agentmail/webhook — AgentMail message.received (reply) လက်ခံ
//
//  · index.js တွင် express.json မတိုင်မီ express.raw() ဖြင့် mount ထားသဖြင့် req.body = Buffer
//    (Svix signature သည် exact raw body လိုသည် — parse ပြီး object ဖြင့် မစစ်နိုင်)
//  · signature မှားလျှင် 401 — အတု request ဖြင့် admin ထံ mail မပို့နိုင်ရန်
//  · ack ကို အရင်ပို့ပြီး mail ပို့ခြင်းကို background တွင် လုပ်သည် (AgentMail timeout မဖြစ်ရန်)
// ============================================================
router.post('/webhook', webhookLimit, (req, res) => {
  const raw = Buffer.isBuffer(req.body)
    ? req.body
    : Buffer.from(String(req.body ?? ''), 'utf8');

  if (!verifyAgentMailWebhook(raw, req.headers)) {
    return res.status(401).json({ error: 'Invalid signature' });
  }

  let payload;
  try {
    payload = JSON.parse(raw.toString('utf8'));
  } catch {
    return res.status(400).json({ error: 'Invalid JSON' });
  }

  res.status(200).json({ ok: true });
  handleAgentMailEvent(payload).catch((e) => console.error('[agentmail] handler failed:', e.message));
});

export default router;