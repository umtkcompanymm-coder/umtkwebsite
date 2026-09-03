-- Migration 002: Seed sample data (announcements + company intro)
-- This is an example migration showing how to add data changes.

-- Sample announcements (banner + news)
DO $$
BEGIN
  IF (SELECT COUNT(*) FROM announcements) = 0 THEN
    INSERT INTO announcements (title, message, link, placement, sort_order, active) VALUES
      ('UMTK Real Estate — ယုံကြည်စိတ်ချရသော အိမ်ခြံမြေ အကျိုးဆောင်', 'အိမ်၊ ခြံ၊ မြေ ရောင်း/ငှားရန် ရှာဖွေနေပါသလား? UMTK Real Estate ထံ ဆက်သွယ်ပါ', '/listing', 'banner', 1, true),
      ('သင့်အိမ်ခြံမြေ ရောင်းရန်/ငှားရန် ရှိပါသလား?', 'သင့်အိမ်ခြံမြေကို UMTK Real Estate ၏ ကွန်ရက်ဖြင့် ကြော်ငြာပေးပါမည်', '/contact', 'banner', 2, true),
      ('နေအိမ် အရောင်း အသစ် — UMTK Real Estate', 'လှိုင်မြို့နယ်တွင် နေအိမ် အရောင်း — အိပ်ခန်း ၄ ခန်း၊ ရေမီးစုံ၊ ကားပါကင် ပါဝင်သည်။', '', 'news', 1, true),
      ('မြေကွက် ရောင်းရန် — UMTK Real Estate', 'သန်လျင်မြို့နယ်တွင် မြေကွက် ရောင်းရန် — စက်မှုဇုန်အနီး၊ လမ်းမတန်း', '', 'news', 2, true),
      ('ကွန်ဒို အခန်း ငှားရန် — UMTK Real Estate', 'မဟာအောင်မြေမြို့နယ်တွင် ကွန်ဒို အခန်း ငှားရန် — ဓာတ်လှေကား၊ လုံခြုံရေး', '', 'news', 3, true),
      ('ခြံ/လယ်မြေ အရောင်း — UMTK Real Estate', 'အမရပူရမြို့နယ်တွင် ခြံမြေ အရောင်း — သီးပင်စားပင် စိုက်ပျိုးရန် သင့်တော်', '', 'news', 4, true);
    RAISE NOTICE 'Seeded 6 sample announcements';
  END IF;
END $$;

-- Company intro (about) — if empty
INSERT INTO settings (key, value)
SELECT 'about', 'UMTK Real Estate သည် အိမ်၊ ခြံ၊ မြေ ရောင်းဝယ်ငှားရမ်းမှုကို တစ်နေရာတည်းတွင် ယုံကြည်စိတ်ချစွာ ရှာဖွေနိုင်ရန် စီစဉ်ထားသော အိမ်ခြံမြေ အကျိုးဆောင် ဝန်ဆောင်မှု ဖြစ်ပါသည်။'
WHERE NOT EXISTS (SELECT 1 FROM settings WHERE key = 'about' AND value <> '');
