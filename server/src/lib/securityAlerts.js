// ============================================================
// Security Alerts — failed logins / brute-force locks / CSRF
// rejections from IPs crossing a threshold (email + Telegram to admins)
// ============================================================
import { query, q1 } from '../db.js';
import { getSmtpConfig, sendMail, escapeHtml } from './mail.js';
import { isTelegramEnabled, sendMessage } from './telegram.js';
import { parseEmailList } from '../../../shared/security-settings.js';

const SITE_URL = () => (process.env.SITE_URL || 'http://localhost:3001').replace(/\/$/, '');

function getSetting(key, def = null) {
  return q1('SELECT value FROM settings WHERE key = $1', [key]).then((r) => r?.value ?? def);
}

async function findAdmins() {
  const rows = await query(`
    SELECT id, full_name, username, email, telegram_chat_id
    FROM users
    WHERE role IN ('admin','superadmin') AND active = true
    ORDER BY id ASC
  `);
  return rows.rows;
}

// Ensure cooldown table exists (best-effort; schema.sql also defines it)
async function ensureTable() {
  try {
    await query(`
      CREATE TABLE IF NOT EXISTS security_alerts_sent (
        id SERIAL PRIMARY KEY,
        ip TEXT NOT NULL,
        action TEXT NOT NULL,
        count_at_alert INTEGER NOT NULL DEFAULT 0,
        last_alerted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        details JSONB,
        UNIQUE (ip, action)
      )
    `);
    await query(`
      CREATE INDEX IF NOT EXISTS idx_security_alerts_sent_ip ON security_alerts_sent (ip);
    `);
  } catch (e) {
    console.error('[securityAlerts] ensureTable error:', e.message);
  }
}

function normalizeIp(raw) {
  if (!raw) return '';
  let ip = String(raw).trim();
  if (ip.startsWith('[')) {
    const end = ip.indexOf(']');
    if (end > 0) ip = ip.slice(1, end);
  }
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(ip);
  if (mapped) return mapped[1];
  return ip.toLowerCase();
}

async function isTrustedIp(ip) {
  try {
    const raw = await getSetting('login_trusted_ips', '');
    if (!raw) return false;
    const list = String(raw).split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean);
    if (!list.length) return false;
    const nip = normalizeIp(ip);
    if (!nip) return false;
    for (const rule of list) {
      if (rule === '*') return true;
      const [rangeRaw, bitsRaw] = rule.split('/');
      const range = normalizeIp(rangeRaw);
      if (bitsRaw !== undefined) {
        const bits = Number(bitsRaw);
        if (!Number.isInteger(bits) || bits < 0 || bits > 32) continue;
        const ip4 = nip.split('.').map((x) => parseInt(x, 10));
        const base4 = range.split('.').map((x) => parseInt(x, 10));
        if (ip4.length !== 4 || base4.length !== 4) continue;
        let mask = 0;
        for (let i = 0; i < 32; i++) mask |= (i < bits ? (1 << (31 - i)) : 0);
        const ipN = ((ip4[0] << 24) | (ip4[1] << 16) | (ip4[2] << 8) | ip4[3]) >>> 0;
        const baseN = ((base4[0] << 24) | (base4[1] << 16) | (base4[2] << 8) | base4[3]) >>> 0;
        if ((ipN & mask) === (baseN & mask)) return true;
        continue;
      }
      if (range === nip) return true;
    }
    return false;
  } catch {
    return false;
  }
}

async function notifyAdmins({ ip, action, count, windowMinutes, extraEmails = [] }) {
  const admins = await findAdmins();
  // ဆူပါ အက်ဒမင် သတ်မှတ်ထားသော အပို လိပ်စာများ (admin email များအပြင်)
  const emails = new Set([
    ...admins.map((a) => String(a.email || '').trim()).filter(Boolean),
    ...extraEmails,
  ]);
  if (!admins.length && !emails.size) return false;

  const actionLabel = {
    login_fail: 'Login မအောင်မြင်မှု (Failed logins)',
    brute_force_lock: 'Brute-force lock',
    csrf_reject: 'CSRF reject',
  }[action] || action;

  const textLines = [
    `🚨 <b>Security Alert</b>`,
    '',
    `Event: ${actionLabel}`,
    `IP: <code>${escapeHtml(normalizeIp(ip) || ip)}</code>`,
    `Count: ${count} in last ${windowMinutes} min`,
    '',
    `<a href="${SITE_URL()}/app/history">Activity Log →</a>`,
  ];
  const text = textLines.join('\n');

  let sentAny = false;

  // Try Telegram first for admins who have chat id
  if (await isTelegramEnabled()) {
    for (const ad of admins) {
      if (ad.telegram_chat_id) {
        try {
          const ok = await sendMessage(ad.telegram_chat_id, text);
          if (ok) sentAny = true;
        } catch (e) {
          console.error('[securityAlerts] telegram send failed:', e.message);
        }
      }
    }
  }

  // Try email
  if (!sentAny || true) {
    // Always try email to all admins with email; sending to multiple is fine
    try {
      const cfg = await getSmtpConfig();
      if (cfg) {
        const html = `
          <div style="font-family:Arial,Helvetica,sans-serif;max-width:520px;margin:auto;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden">
            <div style="background:#b91c1c;color:#fff;padding:14px 20px"><b>🚨 Security Alert</b></div>
            <div style="padding:20px;color:#0f172a">
              <p><b>Event:</b> ${escapeHtml(actionLabel)}</p>
              <p><b>IP:</b> <code>${escapeHtml(normalizeIp(ip) || ip)}</code></p>
              <p><b>Count:</b> ${count} in last ${windowMinutes} minutes</p>
              <p><a href="${SITE_URL()}/app/history" style="background:#b91c1c;color:#fff;padding:8px 16px;border-radius:8px;text-decoration:none">View Activity Log →</a></p>
            </div>
          </div>
        `;
        for (const addr of emails) {
          try {
            await sendMail(cfg, {
              to: addr,
              subject: `🚨 Security Alert — ${actionLabel}`,
              html,
            });
            sentAny = true;
          } catch (e) {
            console.error('[securityAlerts] email send failed:', e.message);
          }
        }
      }
    } catch (e) {
      console.error('[securityAlerts] email config failed:', e.message);
    }
  }

  return sentAny;
}

export async function runSecurityAlerts() {
  try {
    await ensureTable();

    // 🔕 ဆက်တင် ပိတ်ထားလျှင် လုံးဝ မ​ပို့ (Super Admin → Security)
    if ((await getSetting('security_alert_enabled', '1')) === '0') return { ok: true, skipped: 'disabled' };
    const extraEmails = parseEmailList(await getSetting('security_alert_emails', ''));

    const windowMin = parseInt(await getSetting('security_alert_window_minutes', '10'), 10) || 10;
    const cooldownMin = parseInt(await getSetting('security_alert_cooldown_minutes', '60'), 10) || 60;
    const failThresh = parseInt(await getSetting('security_alert_failed_logins_threshold', '5'), 10) || 5;
    const lockThresh = parseInt(await getSetting('security_alert_brute_lock_threshold', '1'), 10) || 1;
    const csrfThresh = parseInt(await getSetting('security_alert_csrf_reject_threshold', '5'), 10) || 5;
    const ignoreTrusted = (await getSetting('security_alert_ignore_trusted_ips', '1')) !== '0';

    const actions = [
      { action: 'login_fail', threshold: failThresh },
      { action: 'brute_force_lock', threshold: lockThresh },
      { action: 'csrf_reject', threshold: csrfThresh },
    ];

    for (const a of actions) {
      const rows = await query(
        `
        SELECT
          COALESCE((details->>'ip'), '') AS ip,
          COUNT(*)::int AS cnt
        FROM activity_logs
        WHERE entity_type = 'security'
          AND action = $1
          AND created_at > now() - ($2 || ' minutes')::interval
          AND COALESCE((details->>'ip'), '') <> ''
        GROUP BY COALESCE((details->>'ip'), '')
        HAVING COUNT(*) >= $3
        ORDER BY COUNT(*) DESC
        LIMIT 20
      `,
        [a.action, String(windowMin), a.threshold]
      );

      for (const r of rows.rows) {
        const ip = r.ip;
        const cnt = r.cnt;
        const nip = normalizeIp(ip);

        if (ignoreTrusted && (await isTrustedIp(ip))) {
          continue;
        }
        if (!nip) continue;

        // Check cooldown
        const last = await q1(
          'SELECT last_alerted_at FROM security_alerts_sent WHERE ip = $1 AND action = $2',
          [nip, a.action]
        );
        if (last && last.last_alerted_at) {
          const since = (Date.now() - new Date(last.last_alerted_at).getTime()) / 60000;
          if (since < cooldownMin) {
            continue; // still in cooldown
          }
        }

        // Send alert
        const sent = await notifyAdmins({ ip: nip, action: a.action, count: cnt, windowMinutes: windowMin, extraEmails });
        if (sent) {
          await query(
            `
            INSERT INTO security_alerts_sent (ip, action, count_at_alert, last_alerted_at)
            VALUES ($1, $2, $3, now())
            ON CONFLICT (ip, action)
            DO UPDATE SET count_at_alert = EXCLUDED.count_at_alert, last_alerted_at = now()
          `,
            [nip, a.action, cnt]
          );
        }
      }
    }

    return { ok: true };
  } catch (e) {
    console.error('[securityAlerts]', e.message);
    return { ok: false, error: e.message };
  }
}
