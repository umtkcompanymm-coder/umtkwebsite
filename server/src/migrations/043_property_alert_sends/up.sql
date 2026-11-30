-- 043 — alert အဆင့် idempotency (`property_alert_sends`)
--   ရောဂါ — `runAlertJob` သည် “ပို့ပြီး” ကို `property_alerts.last_notified_at` (subscription
--   တစ်ခုလုံးအတွက် watermark) ဖြင့်သာ မှတ်သည်။ lock ကျခဲ့လျှင် (Redis မရ · TTL ကုန် ·
--   restart) instance ၂ ခု တပြိုင်နက် ပို့နိုင်သည် — lock သည် “များသောအားဖြင့်” သာ ကာကွယ်သည်။
--   ဖြေရှင်းချက် — (alert_id, property_id) တွဲကို DB တွင် တစ်ကြိမ်တည်း ခွင့်ပြုသည်:
--   `INSERT … ON CONFLICT DO NOTHING RETURNING` ဖြင့် row ရမှသာ ပို့သည်။
--   ပို့ မ အောင်လျှင် row ကို ပြန် ဖျက်သည် (နောက် run ထပ်ကြိုးစားရန်) ⇒ ဇယားထဲတွင်
--   **ပို့အောင်မြင်ခဲ့သည့် တွဲများသာ** ကျန်သည်။
--   ⚠️ `property_alerts` တွင် `user_id` မ ရှိပါ (email / telegram_chat_id ဖြင့် မှတ်သည်) ⇒
--   key ကို `alert_id` ဟု သုံးသည် (အဓိပ္ပာယ် အတူတူ — subscription row တစ်ခု)။
--   ℹ️ PK တစ်ခုတည်းက idempotency ကို ကိုင်သည် — ပို့သည့် ရက် (`sent_on`) နှင့် ထို ရက်
--   index ကို မ ထည့်တော့ပါ (ဘယ်သူမှ မ ဖတ်သည့် column/index က ရှုပ်ထွေးမှုသာ တိုးစေသည်;
--   ရက်အလိုက် စစ်လိုလျှင် `created_at` ရှိပြီးသား)။
CREATE TABLE IF NOT EXISTS property_alert_sends (
  alert_id INTEGER NOT NULL REFERENCES property_alerts(id) ON DELETE CASCADE,
  property_id INTEGER NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),   -- ပို့အောင် ခဲ့သည့် အချိန် (စစ်ဆေးရေး)
  PRIMARY KEY (alert_id, property_id)              -- တွဲ တစ်ခုလျှင် တစ်ကြိမ်သာ
);
