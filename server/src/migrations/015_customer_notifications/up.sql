-- ============================================================
--  015 — Customer notifications + saved-search alert matching
--  💾 customer_saved_searches (login user ၏ filter state) နှင့်
--  ကိုက်ညီသော စာရင်းအသစ် ပေါ်လာလျှင် — in-app notification (bell) ပို့ရန်
--  ဇယား အသစ် — propertyAlerts.notifySavedSearchMatches() မှ ထည့်သည်
--  (pricing/feature — iMyanmarHouse/Jade ၏ instant alerts နှင့် ယှဉ်ပြိုင်ရန်)
--  idempotent (IF NOT EXISTS) — ရှိပြီး DB တွင် ပြန် run လုပ်၍ ဘာမှ မဖျက်
-- ============================================================

CREATE TABLE IF NOT EXISTS customer_notifications (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type TEXT NOT NULL DEFAULT 'system',             -- new_listing_match | announcement | system
  payload JSONB NOT NULL DEFAULT '{}',             -- { property_id, title, search_id, search_name, ... }
  read_at TIMESTAMPTZ,                             -- null = မဖတ်ရသေး
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_customer_notifications_user ON customer_notifications (user_id, created_at DESC);
