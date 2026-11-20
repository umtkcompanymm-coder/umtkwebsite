// ============================================================
//  /api/system — ဆာဗာ အခြေအနေ + ပြန်စခြင်း (Super Admin သီးသန့်)
//
//  · GET  /            — disk · RAM · uptime · project path (cache 10s)
//  · GET  /?refresh=1  — cache ကို ကျော်၍ အသစ် ဖတ် (UI ၏ "ပြန်စစ်မည်")
//  · POST /restart     — app process ကို systemd ဖြင့် ပြန်စ (2026-11-20)
//
//  ⚠️ ဤ route က server path · hostname ကို ပြသသဖြင့် **ဆူပါ အက်ဒမင်** သာ。
//     (သာမန် admin ပါ 403) — `/api/security` နှင့် တူညီသော မူဝါဒ。
//
//  🔁 POST /restart ၏ ကာကွယ်မှု ၆ ထပ် —
//    ① requireAuth + requireSuperAdmin (အောက်တွင် router.use)
//    ② CSRF — global csrfProtect (double-submit · cookie session) ·
//       ထို့အပြင် ဤ route က **Origin** ကို ကိုယ်တိုင် ထပ်စစ် (same-origin)
//    ③ စာသား ရိုက်အတည်ပြု — body.confirm === "RESTART" (မမှန်လျှင် 400)
//    ④ ၁ မိနစ် cooldown — ထပ်ခေါ်လျှင် 429 + Retry-After
//    ⑤ audit — activity_logs (user · ip · ua · host) + console
//    ⑥ helper — **root-only script** (`/usr/local/sbin/re-app-restart`) ကို
//       sudoers NOPASSWD (arg မပါ) ဖြင့်သာ — shell မ ဖွင့် (`spawn` + arg array)
//       helper မ တပ်ရသေးလျှင် **503** (fail-closed — တိတ်တဆိတ် ဘာမှ မ လုပ်)
//
//  ⚡ GET ရလဒ်ကို lib/systemInfo.js က 10s cache လုပ်ထားသဖြင့် UI poll များလျှင်ပါ
//     syscall ထပ် မ ဖြစ်။
// ============================================================
import { Router } from 'express';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { constants as fsConstants, promises as fsp } from 'node:fs';
import { requireAuth } from '../middleware/auth.js';
import { requireSuperAdmin } from '../lib/permissions.js';
import { getSystemInfo } from '../lib/systemInfo.js';
import { logActivity, logSecurityEvent } from '../lib/audit.js';

const router = Router();

// ဝင်ထားသူ + ဆူပါ အက်ဒမင်
router.use(requireAuth, requireSuperAdmin);

/** root-only helper — deploy/re-app-restart.sh (setup က /usr/local/sbin သို့ တပ်သည်) */
const RESTART_HELPER = process.env.RESTART_HELPER || '/usr/local/sbin/re-app-restart';
/** ရိုက်ရမည့် အတည်ပြု စာသား (case-sensitive) */
const CONFIRM_TEXT = 'RESTART';
/** ထပ်ခေါ်ခွင့် အနိမ့်ဆုံး ကြားကာလ */
const COOLDOWN_MS = 60_000;
/** helper က systemd-run --on-active=3s ဖြင့် စသည် — response ကို အရင် ပြန်ရန် */
const ETA_SEC = 5;

let lastRestartAt = 0;

async function helperInstalled() {
  try {
    await fsp.access(RESTART_HELPER, fsConstants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function cooldownLeftMs() {
  if (!lastRestartAt) return 0;
  return Math.max(0, COOLDOWN_MS - (Date.now() - lastRestartAt));
}

/**
 * same-origin စစ်ဆေးချက် —
 *  · Origin ပါလာလျှင် request ၏ တကယ့် origin နှင့် တိတိကျကျ တူရမည် (proxy နောက်တွင်ပါ)
 *  · Origin မပါလျှင် — Bearer token ရှိမှ ခွင့်ပြု (non-browser client · cross-site က header ထည့်၍ မရ)
 */
function checkOrigin(req) {
  const origin = String(req.headers.origin || '');
  const bearer = String(req.headers.authorization || '').startsWith('Bearer ');
  if (!origin) return bearer ? { ok: true, mode: 'bearer' } : { ok: false, code: 'origin_required' };
  const proto = req.get('X-Forwarded-Proto') || req.protocol || 'http';
  const host = req.get('X-Forwarded-Host') || req.get('host') || '';
  const expected = `${proto}://${host}`;
  return origin === expected ? { ok: true, mode: 'same-origin' } : { ok: false, code: 'origin_mismatch' };
}

router.get('/', async (req, res, next) => {
  try {
    const info = await getSystemInfo({ force: req.query.refresh === '1' });
    const enabled = await helperInstalled();
    // ကိုယ်ပိုင် (user-specific) အချက်အလက် — proxy/browser cache မ လုပ်စေရ
    res.set('Cache-Control', 'no-store');
    res.json({ ...info, restart: { enabled, cooldown_ms_left: cooldownLeftMs(), confirm_text: CONFIRM_TEXT } });
  } catch (e) {
    next(e);
  }
});

router.post('/restart', async (req, res, next) => {
  try {
    res.set('Cache-Control', 'no-store');

    // ② same-origin
    const org = checkOrigin(req);
    if (!org.ok) {
      logSecurityEvent(req, 'system_restart_origin_reject', { code: org.code });
      return res.status(403).json({ error: 'Cross-origin မှ လုပ်ခွင့် မ ရှိပါ', code: org.code });
    }

    // ③ စာသား ရိုက်အတည်ပြု
    if (String(req.body?.confirm || '').trim() !== CONFIRM_TEXT) {
      return res.status(400).json({ error: `အတည်ပြုရန် "${CONFIRM_TEXT}" ဟု ရိုက်ထည့်ပါ`, code: 'confirm_required' });
    }

    // ④ cooldown
    const left = cooldownLeftMs();
    if (left > 0) {
      res.set('Retry-After', String(Math.ceil(left / 1000)));
      return res.status(429).json({ error: 'ခဏအကြာမှ ထပ်စမ်းပါ (၁ မိနစ် cooldown)', code: 'cooldown', retry_after_ms: left });
    }

    // ⑥ helper ရှိ/မရှိ — မ ရှိလျှင် ဘာမှ မ လုပ်
    if (!(await helperInstalled())) {
      return res.status(503).json({ error: 'restart helper မ တပ်ရသေးပါ — sysadmin ကို ဆက်သွယ်ပါ', code: 'helper_missing' });
    }

    lastRestartAt = Date.now();

    // ⑤ audit (response မတိုင်မီ — မှတ်တမ်း ကျန်ခဲ့စေရ)
    await logActivity(req.user, 'system_restart', 'system', null, {
      ip: req.ip,
      ua: String(req.headers['user-agent'] || '').slice(0, 200),
      host: os.hostname(),
      mode: org.mode,
      helper: RESTART_HELPER,
    });
    console.warn(`[system] restart requested by ${req.user?.username || '?'} (${org.mode}) from ${req.ip}`);

    // response အရင် — client က "စောင့်နေသည်" ပြပြီး health poll စနိုင်ရန်
    res.status(202).json({
      ok: true,
      scheduled: true,
      host: os.hostname(),
      eta_sec: ETA_SEC,
      cooldown_ms: COOLDOWN_MS,
    });

    // helper ကို response ပြီးမှ ခေါ် — shell မ ဖွင့် (arg array) · `-n` (NOPASSWD မဟုတ်လျှင် ကျ)
    setImmediate(() => {
      try {
        const p = spawn('sudo', ['-n', '--', RESTART_HELPER], { detached: true, stdio: 'ignore' });
        p.on('error', (e) => console.error('[system] restart helper spawn failed:', e.message));
        p.unref();
      } catch (e) {
        console.error('[system] restart helper spawn threw:', e.message);
      }
    });
  } catch (e) {
    next(e);
  }
});

export default router;
