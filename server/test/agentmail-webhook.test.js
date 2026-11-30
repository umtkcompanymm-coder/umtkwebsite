// ============================================================
//  📧 AgentMail webhook guard — Svix signature + event dedupe
//
//  · AGENTMAIL_WEBHOOK_SECRET မှန်လျှင် သာ request လက်ခံ (တိတ်တဆိတ် payload လက်မခံရ)
//  · delivery = at-least-once ⇒ event_id တူညီသော retry ကို တစ်ကြိမ်သာ လုပ်ဆောင်
//  · ကိုယ့် inbox မှ ပို့သော mail (from == inbox) ကို ပြန်မလုပ်ဆောင် (loop ကာကွယ်)
//  (DB/mail မလို — signature နှင့် routing logic သာ စမ်းသည်)
// ============================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  signAgentMailWebhook,
  verifyAgentMailWebhook,
  handleAgentMailEvent,
} from '../src/lib/agentMail.js';

const SECRET = `whsec_${Buffer.from('agentmail-test-secret-0123456789').toString('base64')}`;
let previous;

before(() => {
  previous = process.env.AGENTMAIL_WEBHOOK_SECRET;
  process.env.AGENTMAIL_WEBHOOK_SECRET = SECRET;
});

after(() => {
  if (previous === undefined) delete process.env.AGENTMAIL_WEBHOOK_SECRET;
  else process.env.AGENTMAIL_WEBHOOK_SECRET = previous;
});

function signedRequest(payload, { id = 'msg_test', timestamp, secret = SECRET } = {}) {
  const raw = Buffer.from(JSON.stringify(payload), 'utf8');
  const ts = String(timestamp ?? Math.floor(Date.now() / 1000));
  return {
    raw,
    headers: {
      'svix-id': id,
      'svix-timestamp': ts,
      'svix-signature': signAgentMailWebhook(raw, { id, timestamp: ts, secret }),
    },
  };
}

describe('AgentMail webhook signature (Svix)', () => {
  const payload = { event_type: 'message.received', event_id: 'evt_1', message: { messageId: '<a@b>' } };

  it('accepts a payload signed with AGENTMAIL_WEBHOOK_SECRET', () => {
    const { raw, headers } = signedRequest(payload);
    assert.equal(verifyAgentMailWebhook(raw, headers), true);
  });

  it('rejects a tampered body, a wrong secret, and missing headers', () => {
    const { headers } = signedRequest(payload);
    assert.equal(verifyAgentMailWebhook(Buffer.from('{"event_type":"x"}', 'utf8'), headers), false);

    const wrong = signedRequest(payload, { secret: `whsec_${Buffer.from('wrong-secret').toString('base64')}` });
    assert.equal(verifyAgentMailWebhook(wrong.raw, wrong.headers), false);

    assert.equal(verifyAgentMailWebhook(Buffer.from('{}', 'utf8'), {}), false);
    const noSecret = { ...headers };
    delete process.env.AGENTMAIL_WEBHOOK_SECRET;
    try {
      assert.equal(verifyAgentMailWebhook(Buffer.from('{}', 'utf8'), noSecret), false);
    } finally {
      process.env.AGENTMAIL_WEBHOOK_SECRET = SECRET;
    }
  });
});

describe('AgentMail event handling', () => {
  it('does not act on non-received events', async () => {
    const out = await handleAgentMailEvent({ event_type: 'message.sent', event_id: 'evt_sent_1', message: {} });
    assert.equal(out.ok, true);
    assert.equal(out.handled, false);
  });

  it('deduplicates at-least-once retries by event_id', async () => {
    const event = { event_type: 'message.sent', event_id: 'evt_dup_1', message: {} };
    assert.equal((await handleAgentMailEvent(event)).handled, false);
    assert.equal((await handleAgentMailEvent(event)).reason, 'duplicate');
  });

  it('ignores messages sent from the agent inbox itself (no reply loop)', async () => {
    const out = await handleAgentMailEvent({
      event_type: 'message.received',
      event_id: 'evt_self_1',
      message: { inboxId: 'agent@agentmail.to', from: 'Agent <agent@agentmail.to>', labels: ['received'] },
    });
    assert.equal(out.handled, false);
    assert.equal(out.reason, 'own message');
  });
});