// ⚙️ routes/auth/index.js — မူလ auth.js ကို ခွဲထုတ်ပြီး တစ်နေရာတည်းမှ တပ်သည် (2026-12-02)
import { Router } from 'express';
import login from './login.js';
import password from './password.js';
import totp from './totp.js';
import telegram from './telegram.js';
import profile from './profile.js';

const router = Router();

router.use(login);
router.use(password);
router.use(totp);
router.use(telegram);
router.use(profile);

export default router;
