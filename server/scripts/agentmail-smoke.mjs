#!/usr/bin/env node
// ============================================================
//  agentmail:smoke — AgentMail integration check for this project
//
//  Run (from server/):
//    npm run agentmail:smoke                          # inbox + send to itself + read back
//    npm run agentmail:smoke -- --to you@example.com  # inbox + send to a real address
//    npm run agentmail:smoke -- --webhook https://<site>/api/agentmail/webhook
//    npm run agentmail:smoke -- --verify-webhook      # offline signature round-trip
//
//  Env: AGENTMAIL_API_KEY (required) · AGENTMAIL_WEBHOOK_SECRET (webhook checks)
//  Secrets are never printed — only ids / addresses / booleans.
// ============================================================
import { loadServerEnv } from '../src/lib/loadEnv.js';
import {
  agentMailEnabled,
  getAgentMailClient,
  getAgentInbox,
  sendAgentMail,
  signAgentMailWebhook,
  verifyAgentMailWebhook,
} from '../src/lib/agentMail.js';

loadServerEnv();

function argValue(name) {
  const i = process.argv.indexOf(name);
  return i >= 0 ? String(process.argv[i + 1] || '').trim() : '';
}

function hasFlag(name) {
  return process.argv.includes(name);
}

function fail(msg) {
  console.error(`❌ ${msg}`);
  process.exit(1);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Offline check — HMAC signature round-trip with AGENTMAIL_WEBHOOK_SECRET
async function verifyWebhookSecret() {
  const secret = String(process.env.AGENTMAIL_WEBHOOK_SECRET || '').trim();
  if (!secret) fail('AGENTMAIL_WEBHOOK_SECRET is not set (server/.env)');

  const raw = Buffer.from(JSON.stringify({
    event_type: 'message.received',
    event_id: 'evt_selftest',
    message: { inboxId: 'agent@agentmail.to', messageId: '<selftest@agentmail.to>', subject: 'self-test' },
  }), 'utf8');
  const id = 'msg_selftest';
  const timestamp = Math.floor(Date.now() / 1000);
  const headers = {
    'svix-id': id,
    'svix-timestamp': String(timestamp),
    'svix-signature': signAgentMailWebhook(raw, { id, timestamp, secret }),
  };

  const accepted = verifyAgentMailWebhook(raw, headers);
  const rejected = verifyAgentMailWebhook(Buffer.from('{"event_type":"tampered"}', 'utf8'), headers);
  if (!accepted || rejected) fail(`signature verification failed (accepted=${accepted}, tamperedRejected=${!rejected})`);
  console.log('✔ webhook signature — valid payload accepted, tampered payload rejected');

  // API call (when the API key exists) — does the configured secret belong to a registered webhook?
  if (agentMailEnabled()) {
    try {
      const res = await getAgentMailClient().webhooks.list({ limit: 100 });
      const hooks = res.webhooks || [];
      const match = hooks.some((w) => String(w.secret || '') === secret);
      console.log(`✔ AgentMail answered — webhooks listed: ${hooks.length}` +
        (match ? ' · configured secret matches a registered webhook' : ' · no registered webhook uses this secret yet'));
    } catch (e) {
      console.log(`⚠️ AgentMail webhooks.list failed: ${e.message}`);
    }
  }
}

async function main() {
  if (hasFlag('--verify-webhook')) {
    await verifyWebhookSecret();
    console.log('✅ AgentMail webhook secret verified');
    return;
  }

  if (!agentMailEnabled()) {
    fail('AGENTMAIL_API_KEY is not set — add it to server/.env (https://console.agentmail.to → API Keys)');
  }

  const inbox = await getAgentInbox();
  console.log(`✔ inbox ready — ${inbox.email} (${inbox.inboxId})`);

  const to = argValue('--to') || inbox.email;
  const selfSend = to.toLowerCase() === String(inbox.email || '').toLowerCase();
  const sent = await sendAgentMail({
    to,
    subject: 'UMTK AgentMail smoke test',
    text: `AgentMail integration check from ${inbox.email}. If you are reading this, send works.`,
  });
  console.log(`✔ message sent — messageId=${sent.messageId} threadId=${sent.threadId} to=${to}`);

  // Self-send: confirm the inbox actually received it (poll — delivery is asynchronous)
  if (selfSend) {
    let count = 0;
    for (let i = 0; i < 5 && count === 0; i += 1) {
      if (i) await sleep(2000);
      const listed = await getAgentMailClient().inboxes.messages.list(inbox.inboxId, { limit: 10 });
      count = listed.count || (listed.messages || []).length;
    }
    if (!count) fail('inbox did not receive the self-sent message in time');
    console.log(`✔ inbox received — messages visible: ${count}`);
  }

  const webhookUrl = argValue('--webhook');
  if (webhookUrl) {
    const hook = await getAgentMailClient().webhooks.create({
      url: webhookUrl,
      eventTypes: ['message.received'],
      clientId: 'umtk-agent-webhook-v1',
    });
    console.log(`✔ webhook registered — webhookId=${hook.webhookId} url=${hook.url}`);
    console.log('  copy the webhook secret from AgentMail into AGENTMAIL_WEBHOOK_SECRET (never into git).');
  }

  console.log('✅ AgentMail answered');
}

main().catch((e) => fail(e.message || String(e)));