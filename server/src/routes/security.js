// ============================================================
//  /api/security — ဆူပါ အက်ဒမင် (Super Admin) သီးသန့်
//
//  · GET  /                — IP ban စာရင်း + security alert ဆက်တင် + နောက်ဆုံး
//                            security event များ + Email/API အခြေအနေ
//  · POST /ip-bans         — IP/CIDR ပိတ် (သက်တမ်း ရွေးနိုင် · မိမိ IP ကို မပိတ်နိုင်)
//  · DELETE /ip-bans/:id   — ပိတ်မှု ဖြုတ်
//  · PUT  /settings        — alert email/threshold ဆက်တင်များ (သာမန် admin မရ)
//  · POST /test-alert      — စမ်းသပ် security alert email ပို့
//
//  ⚠️ ဤ route များကို ipBanGuard က ကျော်သည် (ban ဖြစ်နေသော ဆူပါ အက်ဒမင်ပါ
//     ပြန်ဝင်၍ ban ဖြုတ်နိုင်ရန်) — သို့သော် requireAuth + requireSuperAdmin က
//     မဖြစ်မနေ ကာကွယ်ထားသည်။
// ============================================================
import { Router } from 'express';
import { query, q1 } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import { requireSuperAdmin } from '../lib/permissions.js';
import { listIpBans, addIpBan, removeIpBan, normalizeIp, parseIpRule, isIpBannedRule } from '../lib/ipBans.js';
import {
  SECURITY_SETTING_DEFAULTS,
  SECURITY_SETTING_KEYS,
  SECURITY_NUMBER_LIMITS,
  IP_BAN_MAX_HOURS,
  parseEmailList,
  isEmailAddress,
} from '../../../shared/security-settings.js';
import { getSmtpConfig, sendMail, escapeHtml } from '../lib/mail.js';
import { logActivity } from '../lib/audit.js';

const router = Router();

// ဤ route အပိုင်းအားလုံး — ဝင်ထားသူ + ဆူပါ အက်ဒမင်
router.use(requireAuth, requireSuperAdmin);

function settingsOf(rows) {
  const out = { ...SECURITY_SETTING_DEFAULTS };
  for (const r of rows) out[r.key] = r.value;
  return out;
}

async function readSettings() {
  const r = await query(
    'SELECT key, value FROM settings WHERE key = ANY($1::text[])',
    [SECURITY_SETTING_KEYS]
  );
  return settingsOf(r.rows);
}

// ------------------------------------------------------------
//  GET /api/security — Dashboard payload
// ------------------------------------------------------------
router.get('/', async (req, res, next) => {
  try {
    const [bans, settings, recentRows, smtp] = await Promise.all([
      listIpBans(),
      readSettings(),
      query(
        `SELECT id, action, details->>'ip' AS ip, details->>'identifier' AS identifier,
                details->>'reason' AS reason, created_at
         FROM activity_logs
         WHERE entity_type = 'security'
         ORDER BY created_at DESC
         LIMIT 25`
      ),
      getSmtpConfig().catch(() => null),
    ]);
    res.json({
      bans,
      settings,
      recent: recentRows.rows,
      email: {
        // ⚠️ secrets မပြ — configured ဟုတ်/မဟုတ် + provider အမည်သာ
        smtp_ready: Boolean(smtp),
        provider: smtp ? String(smtp.host || 'smtp') : '',
      },
      // UI အတွက် ကန့်သတ်ချက်များ (client/server drift မဖြစ်စေရ — shared မှ)
      limits: SECURITY_NUMBER_LIMITS,
      max_ban_hours: IP_BAN_MAX_HOURS,
    });
  } catch (e) {
    next(e);
  }
});

// ------------------------------------------------------------
//  POST /api/security/ip-bans  { ip, note?, expires_in_hours? }
// ------------------------------------------------------------
router.post('/ip-bans', async (req, res, next) => {
  try {
    const body = req.body || {};
    const rule = parseIpRule(body.ip);
    if (!rule) {
      return res.status(400).json({ error: 'IP လိပ်စာ မမှန်ပါ — ဥပမာ 203.0.113.9 သို့မဟုတ် 203.0.113.0/24' });
    }
    // ⚠️ မိမိ လက်ရှိ IP ကို ပိတ်မိလျှင် ချက်ချင်း lockout ဖြစ်မည် — ငြင်းပယ်
    const ownIp = normalizeIp(req.ip || req.socket?.remoteAddress || '');
    if (ownIp && isIpBannedRule(rule, ownIp)) {
      return res.status(400).json({ error: 'သင်လက်ရှိ အသုံးပြုနေသော IP ကို ပိတ်၍ မရပါ — အခြား IP/network မှ ဝင်ပြီးမှ ပိတ်ပါ' });
    }
    let hours = null;
    if (body.expires_in_hours !== undefined && body.expires_in_hours !== '' && body.expires_in_hours !== null) {
      const h = Number(body.expires_in_hours);
      if (!Number.isFinite(h) || h <= 0 || h > IP_BAN_MAX_HOURS) {
        return res.status(400).json({ error: `သက်တမ်း သည် ၁ မှ ${IP_BAN_MAX_HOURS} နာရီ အတွင်း ဖြစ်ရမည် (ဗလာ = အမြဲ)` });
      }
      hours = Math.round(h);
    }
    const ban = await addIpBan({ ip: rule, note: body.note, hours, user: req.user });
    await logActivity(req.user, 'ip_ban_add', 'security', ban.id, { ip: ban.ip, hours, note: ban.note });
    res.status(201).json({ ban });
  } catch (e) {
    next(e);
  }
});

// ------------------------------------------------------------
//  DELETE /api/security/ip-bans/:id
// ------------------------------------------------------------
router.delete('/ip-bans/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'id မမှန်ပါ' });
    const row = await removeIpBan(id);
    if (!row) return res.status(404).json({ error: 'IP Ban မတွေ့ပါ' });
    await logActivity(req.user, 'ip_ban_remove', 'security', row.id, { ip: row.ip });
    res.json({ ok: true, id: row.id });
  } catch (e) {
    next(e);
  }
});

// ------------------------------------------------------------
//  PUT /api/security/settings — alert email/threshold
// ------------------------------------------------------------
router.put('/settings', async (req, res, next) => {
  try {
    const body = req.body || {};
    const updates = {};

    for (const key of SECURITY_SETTING_KEYS) {
      if (body[key] === undefined || body[key] === null) continue;
      const val = String(body[key]);

      if (key === 'security_alert_emails') {
        const list = parseEmailList(val);
        const bad = list.find((x) => !isEmailAddress(x));
        if (bad) return res.status(400).json({ error: `အီးမေးလ် မမှန်ပါ — ${bad}` });
        // ထပ်နေမှု ဖယ် · စာလုံးအသေး
        updates[key] = [...new Set(list.map((x) => x.toLowerCase()))].join(', ');
        continue;
      }

      if (key === 'security_alert_enabled' || key === 'security_alert_ignore_trusted_ips') {
        if (!['0', '1'].includes(val)) return res.status(400).json({ error: `${key} သည် 0 သို့မဟုတ် 1 သာ ဖြစ်ရမည်` });
        updates[key] = val;
        continue;
      }

      const lim = SECURITY_NUMBER_LIMITS[key];
      const n = Number(val);
      if (!Number.isFinite(n) || n < lim.min || n > lim.max) {
        return res.status(400).json({ error: `${key} သည် ${lim.min}–${lim.max} အတွင်း ဖြစ်ရမည်` });
      }
      updates[key] = String(Math.round(n));
    }

    if (!Object.keys(updates).length) {
      return res.status(400).json({ error: 'ပြောင်းလဲရန် တန်ဖိုး မပါပါ' });
    }

    const entries = Object.entries(updates);
    const params = [];
    const values = entries.map(([key, value], i) => {
      params.push(key, value);
      return `($${i * 2 + 1}, $${i * 2 + 2})`;
    });
    await query(
      `INSERT INTO settings (key, value) VALUES ${values.join(', ')}
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
      params
    );
    await logActivity(req.user, 'update_security_settings', 'security', null, { keys: Object.keys(updates) });
    res.json({ settings: await readSettings() });
  } catch (e) {
    next(e);
  }
});

// ------------------------------------------------------------
//  POST /api/security/test-alert  { email? }
// ------------------------------------------------------------
router.post('/test-alert', async (req, res, next) => {
  try {
    const cfg = await getSmtpConfig();
    if (!cfg) {
      return res.status(400).json({
        error: 'အီးမေးလ် မပို့နိုင်ပါ — စနစ် ဆက်တင် → Email (SMTP) ကို အရင် ဖွင့်/ဖြည့်ပါ',
        code: 'smtp_not_configured',
      });
    }
    const body = req.body || {};
    let to = parseEmailList(body.email);
    if (to.length) {
      const bad = to.find((x) => !isEmailAddress(x));
      if (bad) return res.status(400).json({ error: `အီးမေးလ် မမှန်ပါ — ${bad}` });
    } else {
      const settings = await readSettings();
      to = parseEmailList(settings.security_alert_emails);
      if (!to.length) {
        const me = await q1('SELECT email FROM users WHERE id = $1', [req.user.id]);
        if (me?.email) to = [me.email];
      }
    }
    if (!to.length) {
      return res.status(400).json({ error: 'လိပ်စာ မရှိပါ — alert email ထည့်ပါ သို့မဟုတ် သင့်အကောင့်တွင် email ဖြည့်ပါ' });
    }

    const html = `
      <div style="font-family:Arial,Helvetica,sans-serif;max-width:520px;margin:auto;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden">
        <div style="background:#b91c1c;color:#fff;padding:14px 20px"><b>🚨 Security Alert — စမ်းသပ်မှု</b></div>
        <div style="padding:20px;color:#0f172a">
          <p>ဤသည် စမ်းသပ် အီးမေးလ် ဖြစ်သည် — ဆူပါ အက်ဒမင် က Security Alert ဆက်တင် စစ်ဆေးနေသည်။</p>
          <p style="color:#475569;font-size:13px">Security alert ဖွင့်ထားလျှင် failed login / brute-force lock / CSRF reject များကို ဤလိပ်စာသို့ အလိုအလျောက် ပို့မည်။</p>
        </div>
      </div>`;

    for (const addr of to) {
      await sendMail(cfg, { to: addr, subject: '🧪 Security Alert — စမ်းသပ်မှု', html });
    }
    await logActivity(req.user, 'security_alert_test', 'security', null, { to });
    res.json({ sent: true, to });
  } catch (e) {
    next(e);
  }
});

export default router;
