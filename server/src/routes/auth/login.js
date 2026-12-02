// ⚙️ routes/auth/login.js — auth.js မှ ခွဲထုတ် (2026-12-02)
import { Router } from 'express';
import { DEVICE_COOKIE, DEVICE_REMEMBER_DAYS, DEVICE_REMEMBER_MS, OTP_MAX_ATTEMPTS, authError, bcrypt, captchaEnabled, captchaSiteKey, codeResetResponse, completeLogin, consumeBackupCode, countWrongOtpCode, devOtpEcho, escapeHtml, failResponse, findDeviceToken, findUserByIdentifier, genOtp, getEffectivePermissions, getSetting, getSmtpConfig, hashDeviceToken, isSecureReq, isSmsEnabled, isTelegramOtpEnabled, isTrustedRequestIp, jwt, logActivity, logSecurityEvent, loginFailTracker, loginIpLimit, newDeviceToken, normalizeMyanmarPhone, otpAttemptBudget, otpChannelList, otpFailTracker, otpSkipExplanation, otpSkipReason, parseCookies, passwordPaddingFix, q1, registerLimit, resendOtpLimit, rotateCsrf, safeUser, saveDeviceToken, sendMail, sendNewOtp, sendOtpSms, setSessionCookie, signToken, tgSendOtp, verifyCaptcha, verifyTotp } from './shared.js';

const router = Router();

router.post('/login', loginIpLimit, loginFailTracker, async (req, res) => {
  const { username, password } = req.body || {};
  // 🌐 မြန်မာ မူရင်း + `code` — client က code ဖြင့် ဘာသာပြန် (en/zh) ပြသည်
  if (!username || !password) return res.status(400).json(authError('login_fields_required'));
  // Identifier lookup — username · email · phone ဘယ်တစ်ခုမဆို ဝင်နိုင်သည်
  // ⚠️ အစီအစဉ် တိကျစွာ: exact username → email → phone → case-insensitive username
  //    (OR + LIMIT 1 တစ်ခုတည်းဖြင့် ဆိုလျှင် identifier တူညီသည့် အကောင့် ၂ ခု ရှိပါက မှားသည့် row ရောက်နိုင်)
  const { user, matched } = await findUserByIdentifier(q1, username);
  if (!user) { await loginFailTracker.noteFailure(req); logSecurityEvent(req, 'login_fail', { reason: 'unknown_user' }); return failResponse(req, res, loginFailTracker, 'login_invalid'); }
  // 🔐 M-6 — inactive account ကိုပါ generic message သာ ပြန်သည် (user enumeration ကာကွယ်ရန် —
  //  အသေးစိတ် 'အကောင့် ပိတ်ထားပါသည်' message ဖြင့် ထို username ရှိကြောင်း ပြောင်းပြနေသည်)။
  //  password ကိုလည်း စစ်သည် — timing အနေနှင့် အောက်က valid-user path နှင့် အနီးစပ်ညီစေရန်
  //  (server log တွင် inactive rejection ကို ခွဲမှတ်သည် — စီမံခန့်ခွဲသူ စစ်ရန်)
  if (!user.active) {
    await loginFailTracker.noteFailure(req);
    await bcrypt.compare(password, user.password_hash).catch(() => false); // timing normalization
    console.warn(`[auth] login attempt on INACTIVE account: ${user.username}`);
    // 🔐 M-10 — inactive-account login attempt ကို security log တွင် မှတ်သည် (client response မှာ generic သာ)
    logSecurityEvent(req, 'login_inactive', { reason: 'inactive_account', identifier: user.username });
    return failResponse(req, res, loginFailTracker, 'login_invalid');
  }
  let ok = await bcrypt.compare(password, user.password_hash);
  // 🔐 စကားဝှက် အစ/အဆုံးတွင် space · ZWSP · NBSP (copy/paste မှ ပါလာတတ်သည်) ရှိလျှင်
  //    bcrypt က byte တိတိ နှိုင်းသဖြင့် မှန်သည့် စကားဝှက် ပင် “မမှန်” ဖြစ်သည်။
  //    ဖယ်ထားသည့် ဗားရှင်း ကိုက်လျှင် **ဝင်ခွင့် ပေးသည်** (အသုံးပြုသူ ပြဿနာ ချက်ချင်း ပြေရမည်) —
  //    သို့သော် `password_padded: true` ဖြင့် client ကို အသိပေးသဖြင့် ဝင်ပြီးချိန်တွင်
  //    “space ပါနေသည် — ပြန်သတ်မှတ်ပါ” သတိပေးချက် ပြသည် (လုံခြုံရေး မ ထိခိုက်စေရ — စိတ်ကူးဖြင့် မ ရိုက်နိုင်သော
  //    ဗားရှင်း ကိုယ်တိုင် bcrypt ဖြင့် ကိုက်မှသာ ဝင်ခွင့် ရသည်)။
  let paddedLogin = false;
  if (!ok) {
    const unpadded = passwordPaddingFix(password);
    if (unpadded && (await bcrypt.compare(unpadded, user.password_hash))) {
      ok = true;
      paddedLogin = true;
      logSecurityEvent(req, 'login_padded_password', { reason: 'password_edge_padding', role: user.role || '', matched: matched || '' });
    }
    await loginFailTracker.noteFailure(req);
    logSecurityEvent(req, 'login_fail', { reason: 'bad_password' });
    return failResponse(req, res, loginFailTracker, 'login_invalid');
  }
  loginFailTracker.clearFailures(req);
  // client က ဝင်ပြီးချိန်တွင် “space ပါနေသည်” သတိပေးချက် ပြရန် — success / OTP နှစ်လမ်းလုံးတွင် ပါသည်
  const pwFlag = paddedLogin ? { password_padded: true } : {};

  // Login OTP/2FA — ဆက်တင်တွင် ဖွင့်ထားလျှင် code ထည့်ရန် (email OTP သို့မဟုတ် Authenticator App)
  // (agent/customer အကောင့်များ — OTP မမေးပါ · otpAppliesToUser ကြည့်ပါ)
  const otpEnabled = (await getSetting('otp_enabled')) === '1';
  const otpSkip = otpEnabled ? await otpSkipReason(user) : null;
  if (otpEnabled && !otpSkip) {
    // 🔖 Remember Device — အရင် verify-otp မှာ "ကိရိယာ မှတ်မည်" နှိပ်ထားပါက ကိရိယာ token မှန်လျှင် OTP ကျော်
    const devTok = parseCookies(req.headers.cookie || '')[DEVICE_COOKIE];
    if (devTok && (await findDeviceToken(hashDeviceToken(devTok))) === user.id) {
      await q1('UPDATE users SET last_login = now() WHERE id = $1', [user.id]);
      await logActivity({ id: user.id, username: user.username }, 'login', 'user', user.id, { via: 'remembered_device' });
      const permissions2 = await getEffectivePermissions(user.id);
      const token2 = signToken(user);
      const payload2 = jwt.decode(token2);
      await q1(
        `INSERT INTO user_sessions (user_id, token_jti, user_agent, ip) VALUES ($1,$2,$3,$4)`,
        [user.id, payload2.jti, req.headers['user-agent'] || '', req.ip || req.socket?.remoteAddress || '']
      );
      setSessionCookie(res, req, token2);
      rotateCsrf(res, req);
      return res.json({ user: { ...(await safeUser(user)), permissions: permissions2 }, remembered_device: true, ...pwFlag });
    }
    // Authenticator (TOTP) ဖွင့်ထားသူ — email မလို၊ ဖုန်းထဲက App code ဖြင့် ဝင်သည်
    if (user.otp_method === 'authenticator' && user.totp_enabled && user.totp_secret) {
      return res.json({ otp_required: true, method: 'authenticator', username: user.username, ...pwFlag });
    }
    // Telegram OTP — Telegram Bot ဖြင့် code ပို့သည် · 🔧 API Keys tab (Telegram card) မှ otp_method_enabled ဖြင့် ဖွင့်/ပိတ်
    if (user.otp_method === 'telegram' && user.telegram_chat_id && (await isTelegramOtpEnabled())) {
      const code = genOtp();
      await q1("UPDATE users SET otp_code = $1, otp_code_expires = now() + interval '5 minutes', otp_attempts = 0, otp_last_channel = 'telegram' WHERE id = $2", [code, user.id]);
      const companyName = (await getSetting('company_name')) || '';
      const sent = await tgSendOtp(user.telegram_chat_id, code, companyName);
      if (!sent) return res.status(400).json(authError('otp_send_failed', { detail: 'telegram' }));
      // 🔄 Telegram မရလျှင် အခြား ချိတ်ထားသည့် channel (email/SMS/authenticator) သို့ ပြောင်းနိုင်ရန်
      return res.json({ otp_required: true, method: 'telegram', username: user.username, alt_methods: await otpChannelList(user, 'telegram'), ...otpAttemptBudget(), ...pwFlag });
    }
    // SMS default + Email OTP — sendNewOtp() helper သုံးသည် (resend-otp နှင့် တစ်ပြေးညီ ဖြစ်စေရန်)
    const sent = await sendNewOtp(user, req);
    if (!sent.ok) {
      // 🛡️ Trusted-IP fallback — OTP ပို့ရန် မဖြစ်သော်လည်း (Gmail App Password မှန်မမှန် · SMS credit ကုန်) Admin သတ်မှတ်ထားသော
      //    ယုံကြည်ရိုင်းသော network ကနေသာ password ဖြင့် ဝင်ခွင့်ပြုသည် — အခြား IP ကနေသေးဆိုလျှင် မဟုတ် (dead-end မဖြစ်စေရ)
      const trusted = await isTrustedRequestIp(req);
      logSecurityEvent(req, trusted ? 'login_otp_bypass_trusted_ip' : 'login_otp_delivery_failed', {
        reason: trusted ? 'trusted_ip_fallback' : 'delivery_failed',
        channel: sent.channel || '', role: user.role || '',
        ip: req.ip || req.socket?.remoteAddress || '',
      });
      if (!trusted) return res.status(400).json({ ...authError('otp_send_failed'), detail: sent.error });
      // ↓ trusted IP — password ဖြင့် ဆက်လက်သွားပါမည် (OTP မမေးဘဲ session ပေး)
      return completeLogin(req, res, user, { otp_bypassed: true, otp_bypass_reason: 'trusted_ip', ...pwFlag });
    }
    // ရွေးနိုင်သော OTP channels (SMS ⇄ Email switch UI အတွက်) — SMS default account များသာ
    const alt = await otpChannelList(user, sent.method);
    return res.json({ otp_required: true, method: sent.method, username: user.username, alt_methods: alt, ...otpAttemptBudget(), ...devOtpEcho(sent.code), ...pwFlag });
  } else if (otpEnabled) {
    // 🛡️ Strict mode (2026-10-04 — user ဆိုချက်) — OTP ဖွင့်ထားသောအခါ **code ပို့မှသာသောလမ်း** ဖြင့်သာ ဝင်ခွင့်ပေးပါမည်။
    //   · role:agent / role:customer — website အကောင့်များ → role အရ ကျော် (password ဖြင့်သာ ဝင်သည်)။
    //     ⚠️ agent/customer အကောင့်တိုင်းအတွက် OTP မမေးခြင်းသည် စနစ်၏ ရည်ရွယ်ချက် (OTP_EXEMPT_ROLES) —
    //       ဤအခြေအနေကို ပြောင်းလဲလိုပါက otpChannels.js ရှိ OTP_EXEMPT_ROLES ကို လျော့ရိုထားရမည်။
    //   · no_delivery_channel (staff/admin/manager/viewer) — code မပို့နိုင်သဖြင့် **ဝင်ခွင့် မပေး** (403)။
    //     ယခင် password ဖြင့်သာ ဝင်ခွင့်ပြုခြင်း (login_otp_skipped) ကို လုံးဝ ပျက်ပစ်ထားပါသည်။
    if (otpSkip === 'no_delivery_channel') {
      logSecurityEvent(req, 'login_otp_blocked', {
        reason: otpSkip, role: user.role || '', otp_method: user.otp_method || '',
        has_email: Boolean(user.email), has_phone: Boolean(user.phone),
        ip: req.ip || req.socket?.remoteAddress || '',
      });
      return res.status(403).json({
        error: otpSkipExplanation('no_delivery_channel'),
        code: 'otp_no_channel',
        otp_skipped_reason: 'no_delivery_channel',
      });
    }
    logSecurityEvent(req, 'login_otp_skipped', {
      reason: otpSkip, role: user.role || '', otp_method: user.otp_method || '',
      has_email: Boolean(user.email), has_phone: Boolean(user.phone),
    });
  }

  // otp_skipped_reason — OTP မမေးခဲ့သော အကြောင်းရင်း (client/tool များ သိရှိစေရန် · ပုံမှန် login တွင် မပါ)
  return completeLogin(req, res, user, otpSkip
    ? { otp_skipped_reason: otpSkip, otp_skipped_note: otpSkipExplanation(otpSkip), ...pwFlag }
    : { ...pwFlag });
});

router.post('/verify-otp', otpFailTracker, async (req, res) => {
  const { username, code, remember, method } = req.body || {};
  if (!username || !code) return res.status(400).json(authError('otp_fields_required'));
  // 🔑 login ကဲ့သို့ **username · email · ဖုန်း** ဘယ်တစ်ခုဖြင့် မဆို ရှာသည် (space ပါလျှင်လည်း ရှာ)
  // ⚠️ ယခင် `username` column အတိအကျသာ ရှာသဖြင့် **email ဖြင့် login ဝင်သူ** သည် OTP screen တွင်
  //    မှန်ကန်သော code ထည့်လျှင်ပင် “Code မမှန်” ရခဲ့သည် (user မ တွေ့ → attempts မတိုး · ကုဒ် မ ပျက်)
  const { user } = await findUserByIdentifier(q1, username);
  if (!user) { await otpFailTracker.noteFailure(req); return failResponse(req, res, otpFailTracker, 'otp_invalid'); }

  // 📱 Authenticator — code ကို စက်ကိုယ်တိုင် ၃၀ စက္ကန့်တစ်ခါ ပြောင်းသဖြင့် per-code limit မ သက်ဆိုင်ပါ
  // 🔐 Authenticator — otp_method မဟုတ်ဘဲ switch (login screen တွင် Authenticator ရွေးထားသူ) ဖြင့်လည်း လက်ခံသည်
  const usesTotp = !!user.totp_enabled && !!user.totp_secret
    && (method === 'authenticator' || user.otp_method === 'authenticator');
  // email · SMS · Telegram အားလုံး တူညီသော စစ်ဆေးမှု — ကုဒ် ရှိ · သက်တမ်း မ ကုန် · တူ
  const codeLive = !!user.otp_code && !!user.otp_code_expires && new Date(user.otp_code_expires) >= new Date();
  let valid = false;
  if (usesTotp) {
    if (verifyTotp(user.totp_secret, code)) {
      valid = true;
    } else {
      // backup code — ဖုန်းမရှိလျှင်
      const used = consumeBackupCode(user.totp_backup_codes, code);
      if (used.ok) {
        valid = true;
        await q1('UPDATE users SET totp_backup_codes = $1 WHERE id = $2', [used.remaining, user.id]);
        await logActivity({ id: user.id, username: user.username }, 'login_otp_backup', 'user', user.id);
      }
    }
  } else if (codeLive && String(user.otp_code) === String(code).trim()) {
    valid = true;
  }

  if (!valid) {
    otpFailTracker.noteFailure(req);
    if (usesTotp) return failResponse(req, res, otpFailTracker, 'otp_invalid');
    // ကုဒ် မရှိ/သက်တမ်းကုန်ပြီ — ခန့်မှန်းစရာ ကုဒ် မ ရှိသဖြင့် ကြိုးစားမှု မ ရေတွက်ရ၊ “ပြန်ပို့” ရုံသာ လိုသည်
    if (!codeLive) return codeResetResponse(res, 'otp_expired');
    const attempt = await countWrongOtpCode(user);
    if (!attempt.reset) {
      return failResponse(req, res, otpFailTracker, 'otp_invalid', { otp_attempts_left: attempt.left });
    }
    // 📝 ၃ ကြိမ် ပြည့် → security event + activity log (admin က “ဘာကြောင့် ကုဒ် မ ရတော့” ကို စစ်နိုင်ရန်)
    logSecurityEvent(req, 'otp_code_reset', {
      reason: 'per_code_attempt_limit',
      username: user.username,
      user_id: user.id,
      method: user.otp_method || 'email',
      attempts: OTP_MAX_ATTEMPTS,
    });
    await logActivity({ id: user.id, username: user.username }, 'login_otp_code_reset', 'user', user.id, {
      reason: 'per_code_attempt_limit',
      method: user.otp_method || 'email',
      attempts: OTP_MAX_ATTEMPTS,
    });
    return codeResetResponse(res, 'otp_attempts_reset');
  }
  otpFailTracker.clearFailures(req);
  // 📱 အဆင့် ၄ — OTP ကို SMS (ဖုန်း) ဖြင့် ပို့ပြီး အတည်ပြုမှု အောင်လျှင် — ဖုန်း အတည်ပြုပြီးကြောင်း အမှတ်သည်
  // (otp_last_channel — sendNewOtp / register-OTP / resend မှ မှတ်ထားသည် — 'sms' | 'email' | 'telegram' | '')
  await q1(
    `UPDATE users SET otp_code = NULL, otp_code_expires = NULL, otp_attempts = 0, last_login = now(),
       phone_verified_at = CASE WHEN otp_last_channel = 'sms' AND phone <> '' THEN now() ELSE phone_verified_at END
     WHERE id = $1`,
    [user.id]
  );
  await logActivity({ id: user.id, username: user.username }, 'login_otp', 'user', user.id);
  const permissions = await getEffectivePermissions(user.id);
  // session row ထည့်သည် (My Devices တွင် ပေါ်ရန်) — token ၏ jti နှင့် ကိုက်ညီ
  const token = signToken(user);
  const payload = jwt.decode(token);
  await q1(
    `INSERT INTO user_sessions (user_id, token_jti, user_agent, ip) VALUES ($1,$2,$3,$4)`,
    [user.id, payload.jti, req.headers['user-agent'] || '', req.ip || req.socket?.remoteAddress || '']
  );
  // httpOnly session cookie ထားပေးသည် (login ကဲ့သို့) — token ကို body ထဲ မထည့်တော့ပါ
  setSessionCookie(res, req, token);
  rotateCsrf(res, req);
  // 🔖 Remember Device — checkbox အဖွင့်ဆို 30 ရက် device token ထုတ်ပြီး httpOnly cookie ချထားသည်
  // (နောက် login များတွင် ဤကိရိယာအတွက် OTP မမေးတော့ပါ — password တစ်ခါတည်းနဲ့ ဝင်ရသည်)
  let remembered = false;
  if (remember) {
    try {
      const raw = newDeviceToken();
      await saveDeviceToken(user.id, hashDeviceToken(raw), req.headers['user-agent'], req.ip || req.socket?.remoteAddress || '', DEVICE_REMEMBER_DAYS);
      res.cookie(DEVICE_COOKIE, raw, { path: '/', sameSite: 'lax', secure: isSecureReq(req), httpOnly: true, maxAge: DEVICE_REMEMBER_MS });
      remembered = true;
    } catch (e) { console.error('device token save failed:', e.message); }
  }
  res.json({ user: { ...(await safeUser(user)), permissions }, remembered_device: remembered });
});

router.post('/resend-otp', resendOtpLimit, async (req, res) => {
  const { username, method } = req.body || {};
  if (!username) return res.status(400).json(authError('username_required'));
  // 🔄 channel switch — email · sms · telegram · authenticator (အကောင့်တွင် ချိတ်ထားသည့် ဟာသာ)
  const prefer = ['sms', 'email', 'telegram', 'authenticator'].includes(method) ? method : null;
  // verify-otp နှင့် အတူတူ ရှာသည် — username · email · ဖုန်း ဘယ်တစ်ခုဖြင့် မဆို
  // (username အတိအကျသာ ရှာလျှင် email ဖြင့် ဝင်သူ၏ “ကုဒ် ပြန်ပို့” သည် တိတ်တိတ် ဘာမှ မ လုပ်ဘဲ ok သာ ပြန်)
  const { user } = await findUserByIdentifier(q1, username);
  // user မရှိလျှင်လည်း "ပို့ပြီးပါပြီ" သာ ပြန်သည် (OTP verify ကို ရိုက်ကြည့်နေသူ — user enumeration ကာကွယ်ရန်
  // မှန်ကန်သော အကောင့် မဟုတ်ကြောင်း မပေါက်စေရ) · rate limit (30s) က spam ကို ကာကွယ်ပြီးသား
  if (!user) return res.json({ ok: true, method: prefer || 'email' });
  // အကောင့် ပိတ်ထားလျှင် ပို့မည်မဟုတ် — အလားတူ မပေါက်စေရန် generic ok ပြန်သည်
  if (!user.active) return res.json({ ok: true, method: prefer || 'email' });
  const sent = await sendNewOtp(user, req, prefer);
  if (!sent.ok) return res.status(400).json({ error: sent.error });
  // authenticator ဆိုလျှင် code အသစ် မထုတ်ဘဲ ok သာ ပြန်သည် (client က method အသစ် ပြလိမ့်မည်)
  return res.json({ ok: true, method: sent.method, ...otpAttemptBudget(), ...devOtpEcho(sent.code) });
});

router.get('/captcha-config', (req, res) => {
  res.json({ enabled: captchaEnabled(), siteKey: captchaSiteKey() });
});

router.post('/register', registerLimit, async (req, res) => {
  // 🔐 M-11 — CAPTCHA gate — TURNSTILE_SITE_KEY/TURNSTILE_SECRET_KEY ချိတ်ထားမှ စစ်သည်
  // (မချိတ်ရသေးလျှင် ပိတ် — backward compatible) · bot က token မပါ/မမှန် ပို့လျှင် 400
  const captcha = await verifyCaptcha(req.body?.['cf-turnstile-response'], req.ip);
  if (!captcha.ok) {
    logSecurityEvent(req, 'captcha_fail', { route: 'register', reason: captcha.reason });
    return res.status(400).json({
      error: 'လူဖြစ်ကြောင်း အတည်ပြုမှု (CAPTCHA) မအောင်မြင်ပါ — စာမျက်နှာကို ပြန်ဖွင့်ပြီး ထပ်စမ်းပါ',
      captcha_failed: true,
    });
  }
  const { full_name, email, phone, password, agency_name, account_type } = req.body || {};
  // account_type — 'agent' (default, ယခင် အပြုအမူ) | 'customer' (public website ဝယ်သူ/ငှားသူ)
  const isCustomer = account_type === 'customer';
  if (!full_name || !String(full_name).trim()) return res.status(400).json({ error: 'အမည် ထည့်ပါ' });
  // 📱 အဆင့် ၄ — ကုမ္ပဏီ/အကျိုးဆောင် (agent) အကောင့်တွင် **Email နှင့် ဖုန်းနံပါတ် နှစ်ခုလုံး** လိုသည်
  // (2026-09-29 — owner သတ်မှတ်ချက်: email = OTP/အကောင့်ဝင်ရန် · ဖုန်း = ဆက်သွယ်ရန်)
  // (customer flow ယခင်အတိုင်း — email (သို့) ဖုန်း တစ်ခု ရရန် · ပေးလျှင် normalize + dup check သာ)
  const mail = String(email || '').trim().toLowerCase();
  if (mail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) return res.status(400).json({ error: 'Email မှန်ကန်စွာ ထည့်ပါ', field: 'email' });
  if (!isCustomer && !mail) {
    return res.status(400).json({
      error: 'Email ထည့်ပါ — ကုမ္ပဏီ/အကျိုးဆောင် အကောင့်အတွက် Email နှင့် ဖုန်းနံပါတ် နှစ်ခုလုံး လိုအပ်သည်',
      field: 'email',
    });
  }
  if (!isCustomer && (!phone || !String(phone).trim())) return res.status(400).json({ error: 'ဖုန်းနံပါတ် ထည့်ပါ', field: 'phone' });
  if (!password || password.length < 8) return res.status(400).json({ error: 'စကားဝှက် အနည်းဆုံး 8 လုံး ထည့်ပါ' });
  const phoneRaw = String(phone || '').trim();
  const phoneNorm = phoneRaw ? normalizeMyanmarPhone(phoneRaw) : '';
  if (phoneRaw && !phoneNorm) return res.status(400).json({ error: 'ဖုန်းနံပါတ် မှန်ကန်စွာ ထည့်ပါ — 09xxxxxxxxx သို့မဟုတ် +959xxxxxxxxx' });
  // 📱 Customer — email (သို့) ဖုန်းနံပါတ် — တစ်ခု ရှိရမည် (ဖုန်းသီးသန့် အကောင့် ခွင့်ပြု — username ကို ဖုန်းမှ ဖန်တီး)
  if (isCustomer && !mail && !phoneNorm) return res.status(400).json({ error: 'Email (သို့) ဖုန်းနံပါတ် — တစ်ခုစောင့် ထည့်ပါ' });
  // username — email ရှိလျှင် email (ယခင် အပြုအမူ) · မရှိလျှင် ဖုန်းနံပါတ်မှ ဖန်တီး (u09xxxxxxxxx)
  const usernameBase = mail || `u${phoneNorm}`;
  // dup check — username/email + ဖုန်းနံပါတ် + email ကိုယ်တိုင်
  // (email UNIQUE — username နှင့် မတူသော ရှေးဟောင်း username (ဥပမာ owncardtest_*) ရှိသည့်
  //  အကောင့်များနှင့်ပါ ထပ်မကျစေရန် email ကိုပါ သီးခြား စစ်သည်)
  const dup = await q1(
    `SELECT id FROM users WHERE LOWER(username) = $1 OR phone = $2 OR (email <> '' AND LOWER(email) = $3)`,
    [usernameBase.toLowerCase(), phoneNorm || '—none—', mail.toLowerCase()]
  );
  if (dup) return res.status(409).json({ error: 'ဤ ဖုန်းနံပါတ် (သို့) email ဖြင့် အကောင့် ရှိပြီးသားပါ — login လုပ်ပါ (သို့) အကောင့်များစွာ ဖွင့်ထားလျှင် Portal အကောင့်များ မှ Merge လုပ်ပါ' });
  // username collision (u09... ပုံစံ ရှိပြီးသား) — numeric suffix ထည့်သည်
  let username = usernameBase;
  let nSuffix = 0;
  while (await q1('SELECT id FROM users WHERE LOWER(username) = $1', [username.toLowerCase()])) {
    nSuffix++;
    username = `${usernameBase}${nSuffix}`;
    if (nSuffix > 50) return res.status(409).json({ error: 'Username ဖန်တီး၍မရပါ — နောက်တစ်ခါ ပြန်ကြိုးစားပါ' });
  }
  // 📱 Register OTP — Agent/Customer **၂ မျိုးလုံး** (register_otp_enabled ဖွင့်ထားလျှင်) အတွက်
  // channel အရင် စစ်သည် (အကောင့် မဖန်တီးမီ)။ ⚠️ fail-closed: SMS/Email channel မရှိလျှင် အကောင့် မဖွင့်ပေးတော့ပါ —
  // ယခင် အပြုအမူက OTP ကို တိတ်တဆိတ် ကျော်၍ auto-login ဖြစ်စေသည် (Admin ဖွင့်ထားသော လုံခြုံရေး ပျက်သည်)။
  // 🧹 code ပို့၍မရသော အခြေအနေများတွင် ဖန်တီးထားသော အကောင့်ကို **ဖျက်**သည် — active=false အဖြစ် ကျန်ခဲ့လျှင်
  // ထို email/ဖုန်းဖြင့် ပြန်ကြိုးစားတိုင်း 409 ("အကောင့် ရှိပြီးသားပါ") ဖြစ်၍ လုံးဝ ပြန်မလုပ်နိုင်တော့ပါ (dead-end)။
  const registerOtpOn = (await getSetting('register_otp_enabled')) === '1';
  const devMail = process.env.MAIL_DEV_CONSOLE === '1';
  const mailCfg = devMail ? { kind: 'dev' } : await getSmtpConfig();
  const canSms = !!(phoneNorm && (await isSmsEnabled()));
  const canMail = !!(mail && mailCfg);
  const acctLabel = isCustomer ? 'ဝယ်ယူသူ အကောင့်' : 'အကျိုးဆောင် အကောင့်';
  if (registerOtpOn && !canSms && !canMail) {
    logSecurityEvent(req, 'register_blocked_no_otp_channel', {
      account_type: isCustomer ? 'customer' : 'agent', sms_ready: canSms, mail_ready: Boolean(mailCfg),
    });
    // Email လမ်း ဖွင့်ထားပြီး registrant က email မထည့်ထားလျှင် — Email ထည့်ရုံဖြင့် ရနိုင်သည်
    // (SMS မချိတ်ထားသော site တွင် ဖုန်းသီးသန့် အကောင့်ဖွင့်သူများ dead-end မဖြစ်စေရ)
    if (mailCfg && !mail) {
      return res.status(400).json({
        error: 'အတည်ပြုကုဒ် ပို့ရန် Email ထည့်ပါ — SMS ဆက်တင် မဖွင့်ထားသေးပါ (Email ထည့်လျှင် အကောင့် ဖွင့်နိုင်သည်)',
        field: 'email',
      });
    }
    return res.status(400).json({
      error: 'အတည်ပြုကုဒ် (OTP) ပို့ရန် နည်းလမ်း မရှိသေးပါ — Admin ကို ဆက်သွယ်ပါ (Email သို့မဟုတ် SMS ဆက်တင် ဖွင့်ရန် လိုသည်)',
    });
  }
  const hash = await bcrypt.hash(password, 10);
  const row = await q1(
    `INSERT INTO users (username, password_hash, full_name, email, phone, role, agency_name, active, listing_limit)
     VALUES ($1,$2,$3,$4,$5,${isCustomer ? "'customer'" : "'agent'"},$6,true,${isCustomer ? 0 : 999999}) RETURNING *`,
    [username, hash, String(full_name).trim(), mail, phoneNorm, isCustomer ? '' : String(agency_name || '').trim()]
  );
  await logActivity({ id: row.id, username: row.username }, isCustomer ? 'customer_register' : 'agent_register', 'user', row.id, { via: 'public' });

  // 🔐 Register OTP အတည်ပြုမှု (Agent · Customer ၂ မျိုးလုံး — ဆက်တင်တွင် ဖွင့်ထားပါက) —
  // SMS channel ရှိလျှင် SMS · မရလျှင် Email — code ပို့ပြီး session မထုတ်တော့ပါ (verify-otp မှ ဝင်ရမည်)
  if (registerOtpOn) {
    const smsOn = canSms;
    let sentVia = null;
    if (smsOn) {
      const code = genOtp();
      await q1("UPDATE users SET otp_code = $1, otp_code_expires = now() + interval '5 minutes', otp_attempts = 0, otp_last_channel = 'sms' WHERE id = $2", [code, row.id]);
      const companyName = (await getSetting('company_name')) || '';
      sentVia = (await sendOtpSms(row.phone, code, companyName)) ? 'sms' : null;
      if (sentVia) {
        await logActivity({ id: row.id, username: row.username }, 'register_otp_sent_sms', 'user', row.id);
        // alt_methods — register OTP ကိုလည်း switch လုပ်နိုင်ရန် (SMS ⇄ Email)
        const alt = await otpChannelList(row, 'sms');
        return res.status(202).json({ otp_required: true, method: 'sms', username: row.username, register_otp: true, alt_methods: alt, ...otpAttemptBudget(), ...devOtpEcho(code) });
      }
    }
    // SMS ပို့၍မရပါက — Email သို့ ကျဆင်းသည် · Email channel လည်း မရှိလျှင် fail-closed (OTP မပို့နိုင်သော အကောင့်ကို မဖွင့်ပေး)
    if (!canMail) {
      // SMS မရ + email လမ်းလည်း မရှိ → ယာယီအကောင့်ကို ဖျက် (ချို့ယွင်းအကောင့် မကျန်စေရ)
      await q1('DELETE FROM users WHERE id = $1', [row.id]);
      await logActivity(null, 'register_otp_send_failed', 'user', null, {
        error: 'no email channel', username: row.username, phone: row.phone, account_type: isCustomer ? 'customer' : 'agent',
      });
      return res.status(400).json({ error: 'အတည်ပြုကုဒ် ပို့၍မရပါ — Email ထည့်ပြီး ပြန်စမ်းပါ (သို့) Admin ကို ဆက်သွယ်ပါ' });
    } else {
      const code = genOtp();
      await q1("UPDATE users SET otp_code = $1, otp_code_expires = now() + interval '5 minutes', otp_attempts = 0, otp_last_channel = 'email' WHERE id = $2", [code, row.id]);
      try {
        await sendMail(mailCfg, {
          to: row.email,
          subject: `🔐 ${acctLabel} အတည်ပြုချက် — ${(await getSetting('company_name')) || 'အိမ်ခြံမြေစနစ်'}`,
          html: `<div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden"><div style="background:#14532d;color:#fff;padding:14px 20px"><b>🔐 ${acctLabel} အတည်ပြုချက်</b></div><div style="padding:20px"><p>မင်္ဂလာပါ <b>${escapeHtml(row.full_name || row.username)}</b>၊</p><p>သင့် အကောင့်ဖွင့်ရန် အတည်ပြု code မှာ:</p><p style="font-size:28px;letter-spacing:8px;font-weight:800;color:#14532d">${code}</p><p style="color:#64748b;font-size:13px">Code သည် ၅ မိနစ်အတွင်း သက်တမ်းကုန်မည်။</p></div></div>`,
        });
      } catch (e) {
        // email မပို့နိုင် (SMTP ပျက်/ငြင်းခံ) — ယာယီအကောင့်ကို ဖျက်၍ ပြန်ကြိုးစားနိုင်စေရ +
        // admin သတိပြုနိုင်ရန် log (F-05 နည်းတူ — user ကို e.message မပြ)
        await q1('DELETE FROM users WHERE id = $1', [row.id]);
        await logActivity(null, 'register_otp_send_failed', 'user', null, {
          error: String(e.message || '').slice(0, 200), username: row.username, email: row.email, account_type: isCustomer ? 'customer' : 'agent',
        });
        logSecurityEvent(req, 'register_otp_mail_fail', { channel: 'email' });
        return res.status(400).json({ error: 'အတည်ပြုကုဒ် ပို့၍မရပါ — ခဏနေ ပြန်ကြိုးစားပါ (သို့) Admin ကို ဆက်သွယ်ပါ' });
      }
      // otp_required — ဤ response တွင် session cookie မပါ (OTP အတည်ပြုမှသာ ရမည်)
      // alt_methods — register OTP ကိုလည်း switch လုပ်နိုင်ရန် (SMS ⇄ Email)
      await logActivity({ id: row.id, username: row.username }, 'register_otp_sent_email', 'user', row.id);
      const alt = await otpChannelList(row, 'email');
      return res.status(202).json({ otp_required: true, method: 'email', username: row.username, register_otp: true, alt_methods: alt, ...otpAttemptBudget(), ...devOtpEcho(code) });
    }
  }

  // ချက်ချင်း login (auto-login) — session cookie + CSRF token
  const token = signToken(row);
  const payload = jwt.decode(token);
  await q1(
    `INSERT INTO user_sessions (user_id, token_jti, user_agent, ip) VALUES ($1,$2,$3,$4)`,
    [row.id, payload.jti, req.headers['user-agent'] || '', req.ip || req.socket?.remoteAddress || '']
  );
  setSessionCookie(res, req, token);
  rotateCsrf(res, req);
  const permissions = await getEffectivePermissions(row.id);
  res.status(201).json({ user: { ...(await safeUser(row)), permissions } });
});

export default router;
