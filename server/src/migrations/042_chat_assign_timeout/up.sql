-- 042 — live chat တာဝန် ၉၀ စက္ကန့် timeout
--   auto-assign ဖြစ်ပြီး ဝန်ထမ်း မ ဖွင့်/မ လက်ခံမခဲ့လျှင် အလိုအလျောက် ပြန်လွှတ် (နောက်တစ်ဦး ခွဲ)
--   assigned_ack_at = တာဝန်ရသူ ခန်း ဖွင့်သည် / လက်ခံသည် ဟူသော အမှတ် (NULL = မ ဖွင့်ရသေး)
ALTER TABLE chat_threads ADD COLUMN IF NOT EXISTS assigned_ack_at TIMESTAMPTZ;
