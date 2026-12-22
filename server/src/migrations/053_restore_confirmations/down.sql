-- 053 down — remove durable restore confirmation state
-- Fail closed while any unexpired, unconsumed confirmation is still active.
DO $$
BEGIN
  IF to_regclass('public.restore_confirmations') IS NOT NULL THEN
    IF EXISTS (
      SELECT 1
        FROM public.restore_confirmations
       WHERE consumed_at IS NULL
         AND expires_at > now()
    ) THEN
      RAISE EXCEPTION 'Rollback of migration 053 is blocked: active restore confirmations exist (unexpired and unconsumed). Wait for the 5-minute TTL to expire or resolve them safely before rollback.'
        USING ERRCODE = 'P0001';
    END IF;
  END IF;
END $$;

DROP TABLE IF EXISTS restore_confirmations;
