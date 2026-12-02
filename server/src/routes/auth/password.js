// ⚙️ routes/auth/password.js — auth.js မှ ခွဲထုတ် (2026-12-02)
import { Router } from 'express';
import { authError, bcrypt, crypto, escapeHtml, forgotLimit, getSetting, getSmtpConfig, isPrimaryAdmin, logActivity, logSecurityEvent, q1, requireAuth, resetPwLimit, revokeUserSessions, sendMail, setZipPassword } from './shared.js';

const router = Router();

router.post('/forgot-password', forgotLimit, async (req, res) => {
  const { email } = req.body || {};
  if (!email) return res.status(400).json(authError('forgot_email_required'));
  const user = await q1('SELECT * FROM users WHERE email = $1', [String(email).trim().toLowerCase()]);
  // user မရှိလျှင်လဲ "ပို့ပြီးပါပြီ" ဟုသာ ပြန် (email ရှာဖွေစစ်မခံရအောင်)
  if (user && user.email) {
    const cfg = await getSmtpConfig();
    if (!cfg) {
      // SMTP မဖွင့်ရသေးလျှင် — user ရှိ/မရှိ မပေါက်စေရန် အတူတူ "ပို့ပြီးပါပြီ" သာ ပြန် (user enumeration ကာကွယ်)
      return res.json({ ok: true, message: 'Email ရှိပါက reset link ပို့ပြီးပါပြီ — inbox ကို စစ်ပါ' });
    }
    const token = crypto.randomBytes(32).toString('hex');
    const hash = crypto.createHash('sha256').update(token).digest('hex');
    await q1("UPDATE users SET reset_token = $1, reset_token_expires = now() + interval '1 hour' WHERE id = $2", [hash, user.id]);
    const base = (await getSetting('site_url')) || 'http://localhost:5173';
    const link = `${base.replace(/\/$/, '')}/reset-password?token=${token}`;
    // 📮 Spam ထဲ မရောက်စေရန် — HTML တစ်ခုတည်း (link တစ်ခုတည်း) မပို့ဘဲ စာသားဗားရှင်း တွဲပို့သည် ·
    // subject တွင် emoji မထည့် · link ကို စာသားအဖြစ်လည်း ဖော်ပြသည် (filter နှစ်ခုစလုံး လျှော့ချ)
    const company = (await getSetting('company_name')) || 'အိမ်ခြံမြေစနစ်';
    const who = user.full_name || user.username;
    const text = [
      `မင်္ဂလာပါ ${who}၊`,
      '',
      `${company} အကောင့်၏ စကားဝှက် ပြန်လည်သတ်မှတ်ရန် တောင်းဆိုချက် ရောက်လာပါသည်။`,
      'အောက်ပါ link ကို ဖွင့်၍ စကားဝှက်အသစ် သတ်မှတ်ပါ (၁ နာရီ သက်တမ်း):',
      '',
      link,
      '',
      'သင်မတောင်းခဲ့ပါက ဤ email ကို လျစ်လျူရှုပါ — စကားဝှက် မပြောင်းလဲပါ။',
      'ဤ link ကို မည်သူ့ကိုမျှ မ မျှဝေပါနှင့်။',
      '',
      company,
    ].join('\n');
    try {
      await sendMail(cfg, {
        to: user.email,
        subject: `${company} — စကားဝှက် ပြန်လည်သတ်မှတ်ရန်`,
        text,
        html: `<div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden"><div style="background:#14532d;color:#fff;padding:14px 20px"><b>စကားဝှက် ပြန်လည်သတ်မှတ်ရန်</b></div><div style="padding:20px"><p>မင်္ဂလာပါ <b>${escapeHtml(who)}</b>၊</p><p>${escapeHtml(company)} အကောင့်၏ စကားဝှက် ပြန်လည်သတ်မှတ်ရန် တောင်းဆိုချက် ရောက်လာပါသည်။ အောက်ပါ link ကို နှိပ်၍ စကားဝှက်အသစ် သတ်မှတ်ပါ (၁ နာရီ သက်တမ်း):</p><p><a href="${escapeHtml(link)}" style="background:#14532d;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none">စကားဝှက် ပြန်လည်သတ်မှတ်မည်</a></p><p style="color:#475569;font-size:12px;word-break:break-all">${escapeHtml(link)}</p><p style="color:#64748b;font-size:13px">သင်မတောင်းခဲ့ပါက ဤ email ကို လျစ်လျူရှုပါ — စကားဝှက် မပြောင်းလဲပါ။ ဤ link ကို မည်သူ့ကိုမျှ မ မျှဝေပါနှင့်။</p><p style="color:#94a3b8;font-size:12px">${escapeHtml(company)}</p></div></div>`,
      });
      await logActivity({ id: user.id, username: user.username }, 'forgot_password', 'user', user.id);
    } catch (e) {
      // 🔐 F-05 — SMTP failure အသေးစိတ် (e.message — host/credentials/response code) ကို client သို့
      // မပြန် — အကောင့်ရှိသည့် request များတွင်သာ error ပြနေမှုသည် enumeration oracle ဖြစ်စေသည်။
      // generic success response ဖြင့် ဖုံးပြီး အသေးစိတ်ကို server log/security log သို့သာ ရေးသည်။
      console.error('[forgot-password] mail send failed:', e instanceof Error ? (e.stack || e.message) : e);
      logSecurityEvent(req, 'forgot_password_mail_fail', { reason: 'smtp_error' });
    }
  }
  res.json({ ok: true, message: 'Email ရှိပါက reset link ပို့ပြီးပါပြီ — inbox ကို စစ်ပါ' });
});

router.post('/reset-password', resetPwLimit, async (req, res) => {
  const { token, new_password } = req.body || {};
  if (!token || !new_password || new_password.length < 8) {
    return res.status(400).json(authError('forgot_link_invalid'));
  }
  const hash = crypto.createHash('sha256').update(token).digest('hex');
  const user = await q1('SELECT * FROM users WHERE reset_token = $1', [hash]);
  if (!user || !user.reset_token_expires || new Date(user.reset_token_expires) < new Date()) {
    return res.status(400).json(authError('forgot_link_expired'));
  }
  const newHash = await bcrypt.hash(new_password, 10);
  await q1("UPDATE users SET password_hash = $1, reset_token = NULL, reset_token_expires = NULL, must_change_password = false WHERE id = $2", [newHash, user.id]);
  // 🔐 M-1 — reset ပြီးနောက် session + remember-device tokens အားလုံး ရုပ်သိမ်း
  // (ခိုးယူထားသော session cookie / မှတ်ထားသော ကိရိယာ token များက စကားဝှက်အသစ်နှင့် မသက်ဆိုင်တော့)
  await revokeUserSessions(user.id);
  await logActivity({ id: user.id, username: user.username }, 'reset_password_self', 'user', user.id);
  // အဓိက admin ဖြစ်ပါက backup ZIP password ကိုလည်း အသစ်နှင့် ထပ်တူပြုသည်
  // 🔐 H-2 — key မရှိ/အားနည်းလျှင် setZipPassword က encryptSecret() throw လုပ်သဖြင့် (plaintext မသိမ်း)
  // စကားဝှက် ပြောင်းလဲမှုကိုမူ မပျက်စေရ — log တွင် ရှင်းလင်းစွာ ဖော်ပြသည် (ZIP password သည် စကားဝှက်မှ
  // ဆင်းသက်လာသော တန်ဖိုးသာ · production တွင် boot fail-fast က ဤအခြေအနေသို့ မရောက်စေရ)
  if (await isPrimaryAdmin(user.id)) {
    try { await setZipPassword(new_password); }
    catch (e) { console.error('[H-2] reset-password — backup ZIP password ကို အသစ်နှင့် မထပ်တူပြုနိုင်ပါ:', e.message); }
  }
  res.json({ ok: true, message: 'စကားဝှက် ပြောင်းလဲပြီးပါပြီ — ဝင်နိုင်ပါပြီ' });
});

router.post('/verify-password', requireAuth, async (req, res) => {
  const { password } = req.body || {};
  if (!password) return res.status(400).json({ error: 'စကားဝှက် ထည့်ပါ' });
  const user = await q1('SELECT * FROM users WHERE id = $1', [req.user.id]);
  if (!user) return res.status(404).json({ error: 'User not found' });
  const ok = await bcrypt.compare(password, user.password_hash);
  if (!ok) return res.status(401).json({ error: 'စကားဝှက် မမှန်ပါ' });
  res.json({ ok: true });
});

router.post('/change-password', requireAuth, async (req, res) => {
  const { current_password, new_password } = req.body || {};
  const user = await q1('SELECT * FROM users WHERE id = $1', [req.user.id]);
  const ok = await bcrypt.compare(current_password || '', user.password_hash);
  if (!ok) return res.status(400).json({ error: 'လက်ရှိ စကားဝှက် မမှန်ပါ' });
  if (!new_password || new_password.length < 8) return res.status(400).json({ error: 'စကားဝှက်အသစ်သည် အနည်းဆုံး 8 လုံး ရှိရပါမည်' });
  const hash = await bcrypt.hash(new_password, 10);
  await q1('UPDATE users SET password_hash = $1, must_change_password = false WHERE id = $2', [hash, user.id]);
  // 🔐 M-1 — စကားဝှက် ပြောင်းပြီးနောက် အခြား session များ + remember-device tokens အားလုံး ရုပ်သိမ်း
  // (လက်ရှိ session (ဤ browser) ကိုမူ ချန်ထားသည် — user က လက်ရှိ စကားဝှက် မှန်ကန်စွာ ရိုက်ထည့်ပြီးဖြစ်၍)
  await revokeUserSessions(user.id, { keepJti: req.user.jti || null });
  await logActivity(user, 'change_password', 'user', user.id);
  // အဓိက admin ဖြစ်ပါက backup ZIP password ကိုလည်း အသစ်နှင့် ထပ်တူပြုသည်
  // 🔐 H-2 — key မရှိလျှင် encryptSecret throw → စကားဝှက် ပြောင်းလဲမှုကို မပျက်စေရ (အထက်တွင် ရှင်းလင်းထား)
  if (await isPrimaryAdmin(user.id)) {
    try { await setZipPassword(new_password); }
    catch (e) { console.error('[H-2] change-password — backup ZIP password ကို အသစ်နှင့် မထပ်တူပြုနိုင်ပါ:', e.message); }
  }
  res.json({ ok: true });
});

export default router;
