-- Add unique household lookup codes for fast evacuee verification.
BEGIN;

ALTER TABLE public.evacuation_registrations
  ALTER COLUMN resident_user_id DROP NOT NULL;

ALTER TABLE public.evacuation_registrations
  ADD COLUMN IF NOT EXISTS verification_code TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS evacuation_registrations_verification_code_idx
  ON public.evacuation_registrations (verification_code)
  WHERE verification_code IS NOT NULL;

COMMIT;
