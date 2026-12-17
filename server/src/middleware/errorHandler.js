// Global Express error handler (must be registered LAST, after all routes)
export function errorHandler(err, req, res, next) {
  if (err?.code === 'LIMIT_FILE_SIZE') return res.status(400).json({ error: 'File too large' });
  // upload fileFilter မှ ငြင်းပယ်ချက် (ပုံမဟုတ်/အန္တရာယ်ရှိသော ဖိုင်) — 400 ဖြင့် ပြန်သည်
  // 4xx များသည် client ၏ ထည့်သွင်းမှု အပေါ် မူတည်၍ ရည်ရွယ်ချက်ရှိရှိ ပြသသည့် message များ — ဆက်ပြသည်
  if (err?.status && err.status >= 400 && err.status < 500) {
    return res.status(err.status).json({ error: err.message });
  }
  // 🔐 H-4 — 500 error များတွင် အတွင်းပိုင်း အချက်အလက် (SQL detail, file path, library internals) ကို
  // client သို့ မပြန် — generic message သာ · အသေးစိတ်ကို server log သို့သာ ရေးသည်
  console.error('[error]', req.method, req.originalUrl, err instanceof Error ? (err.stack || err.message) : err);
  res.status(500).json({ error: 'Server error' });
}
