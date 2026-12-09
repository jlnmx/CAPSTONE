CREATE EXTENSION IF NOT EXISTS postgis;

CREATE TABLE IF NOT EXISTS incidents (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  description TEXT NOT NULL,
  severity TEXT NOT NULL CHECK (severity IN ('low', 'medium', 'high', 'critical')),
  location_text TEXT NOT NULL,
  latitude DOUBLE PRECISION CHECK (latitude IS NULL OR latitude BETWEEN -90 AND 90),
  longitude DOUBLE PRECISION CHECK (longitude IS NULL OR longitude BETWEEN -180 AND 180),
  location GEOGRAPHY(POINT, 4326) GENERATED ALWAYS AS (
    CASE WHEN latitude IS NOT NULL AND longitude IS NOT NULL
      THEN ST_SetSRID(ST_MakePoint(longitude, latitude), 4326)::geography
      ELSE NULL
    END
  ) STORED,
  photo_uris JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS incidents_location_gix ON incidents USING GIST (location);
CREATE INDEX IF NOT EXISTS incidents_created_at_idx ON incidents (created_at DESC);

ALTER TABLE incidents ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'reported';
ALTER TABLE incidents ADD COLUMN IF NOT EXISTS action_notes TEXT NOT NULL DEFAULT '';
ALTER TABLE incidents ADD COLUMN IF NOT EXISTS verified_by TEXT;
ALTER TABLE incidents ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ;
ALTER TABLE incidents ADD COLUMN IF NOT EXISTS reporter_user_id TEXT;
ALTER TABLE incidents ADD COLUMN IF NOT EXISTS response_people TEXT NOT NULL DEFAULT '';
ALTER TABLE incidents ADD COLUMN IF NOT EXISTS response_organizations TEXT NOT NULL DEFAULT '';
ALTER TABLE incidents ADD COLUMN IF NOT EXISTS response_eta_minutes INTEGER;
ALTER TABLE incidents ADD COLUMN IF NOT EXISTS response_notes TEXT NOT NULL DEFAULT '';
UPDATE incidents SET status = 'reported' WHERE status IS NULL;

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  incident_id TEXT REFERENCES incidents(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS notifications_user_created_idx ON notifications (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS evacuees (
  id TEXT PRIMARY KEY,
  first_name TEXT NOT NULL,
  middle_name TEXT,
  last_name TEXT NOT NULL,
  age INTEGER NOT NULL CHECK (age BETWEEN 0 AND 150),
  sex TEXT NOT NULL,
  contact_number TEXT,
  address TEXT,
  household_size INTEGER CHECK (household_size IS NULL OR household_size BETWEEN 1 AND 100),
  barangay TEXT,
  latitude DOUBLE PRECISION CHECK (latitude IS NULL OR latitude BETWEEN -90 AND 90),
  longitude DOUBLE PRECISION CHECK (longitude IS NULL OR longitude BETWEEN -180 AND 180),
  location GEOGRAPHY(POINT, 4326) GENERATED ALWAYS AS (
    CASE WHEN latitude IS NOT NULL AND longitude IS NOT NULL
      THEN ST_SetSRID(ST_MakePoint(longitude, latitude), 4326)::geography
      ELSE NULL
    END
  ) STORED,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS evacuees_location_gix ON evacuees USING GIST (location);
CREATE INDEX IF NOT EXISTS evacuees_barangay_idx ON evacuees (barangay);

ALTER TABLE evacuees ADD COLUMN IF NOT EXISTS evacuation_status TEXT NOT NULL DEFAULT 'registered';
ALTER TABLE evacuees ADD COLUMN IF NOT EXISTS verified_by TEXT;
ALTER TABLE evacuees ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ;
UPDATE evacuees SET evacuation_status = 'registered' WHERE evacuation_status IS NULL;

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  first_name TEXT NOT NULL DEFAULT '',
  middle_name TEXT,
  last_name TEXT NOT NULL DEFAULT '',
  birthday DATE NOT NULL,
  sex TEXT NOT NULL DEFAULT '',
  mobile_number TEXT NOT NULL,
  current_address TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL,
  responder_type TEXT CHECK (responder_type IS NULL OR responder_type IN ('Official', 'Volunteer')),
  failed_login_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until TIMESTAMPTZ,
  role TEXT NOT NULL CHECK (role IN ('Responder', 'Resident', 'Administrator')),
  status TEXT NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'Inactive', 'Pending')),
  is_superadmin BOOLEAN NOT NULL DEFAULT FALSE,
  admin_category TEXT CHECK (admin_category IS NULL OR admin_category IN ('BCDRRMO', 'CSWD')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE users ADD COLUMN IF NOT EXISTS birthday DATE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS first_name TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS middle_name TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS last_name TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS sex TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS mobile_number TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS current_address TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS profile_picture TEXT;
ALTER TABLE users ALTER COLUMN current_address SET DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS password_hash TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS responder_type TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS responder_organization TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS responder_barangay TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS email_alerts_enabled BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS sms_alerts_enabled BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS is_superadmin BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS admin_category TEXT;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'users_admin_category_check'
      AND conrelid = 'users'::regclass
  ) THEN
    ALTER TABLE users ADD CONSTRAINT users_admin_category_check
      CHECK (admin_category IS NULL OR admin_category IN ('BCDRRMO', 'CSWD'));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'users_admin_category_role_check'
      AND conrelid = 'users'::regclass
  ) THEN
    ALTER TABLE users ADD CONSTRAINT users_admin_category_role_check
      CHECK (admin_category IS NULL OR role = 'Administrator');
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS users_superadmin_idx ON users (id) WHERE is_superadmin;
UPDATE users
SET is_superadmin = TRUE
WHERE id = (
  SELECT id FROM users
  WHERE role = 'Administrator' AND status = 'Active'
  ORDER BY created_at ASC, id ASC
  LIMIT 1
)
  AND NOT EXISTS (SELECT 1 FROM users WHERE is_superadmin = TRUE);

CREATE TABLE IF NOT EXISTS responder_verification_documents (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  file_name TEXT NOT NULL,
  mime_type TEXT NOT NULL CHECK (mime_type IN ('image/jpeg', 'image/png', 'image/webp')),
  file_bytes BYTEA NOT NULL,
  uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reviewed_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  decision TEXT CHECK (decision IS NULL OR decision IN ('approved', 'rejected')),
  review_note TEXT NOT NULL DEFAULT '',
  face_file_name TEXT,
  face_mime_type TEXT,
  face_file_bytes BYTEA,
  face_consent_at TIMESTAMPTZ,
  CONSTRAINT responder_verification_face_consent_check
    CHECK (face_file_bytes IS NULL OR face_consent_at IS NOT NULL),
  CONSTRAINT responder_verification_face_mime_check
    CHECK (face_mime_type IS NULL OR face_mime_type IN ('image/jpeg', 'image/png', 'image/webp')),
  CONSTRAINT responder_verification_face_fields_check CHECK (
    (face_file_name IS NULL AND face_mime_type IS NULL AND face_file_bytes IS NULL)
    OR (face_file_name IS NOT NULL AND face_mime_type IS NOT NULL AND face_file_bytes IS NOT NULL)
  )
);

CREATE TABLE IF NOT EXISTS resident_household_members (
  id TEXT PRIMARY KEY,
  resident_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  relationship TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS resident_household_members_user_idx
  ON resident_household_members (resident_user_id);

CREATE INDEX IF NOT EXISTS users_role_idx ON users (role);
CREATE INDEX IF NOT EXISTS users_status_idx ON users (status);

CREATE TABLE IF NOT EXISTS application_logs (
  id BIGSERIAL PRIMARY KEY,
  category TEXT NOT NULL CHECK (category IN ('sync', 'audit')),
  action TEXT NOT NULL,
  actor_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  details TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'success',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS application_logs_category_created_idx
  ON application_logs (category, created_at DESC);

CREATE TABLE IF NOT EXISTS disasters (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  severity TEXT NOT NULL CHECK (severity IN ('low', 'medium', 'high', 'critical')),
  status TEXT NOT NULL DEFAULT 'Upcoming' CHECK (status IN ('Upcoming', 'Active', 'Archived')),
  affected_areas INTEGER NOT NULL DEFAULT 0 CHECK (affected_areas >= 0),
  affected_barangays TEXT[] NOT NULL DEFAULT '{}',
  started_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS disasters_status_idx ON disasters (status);
CREATE INDEX IF NOT EXISTS disasters_started_at_idx ON disasters (started_at DESC);

CREATE TABLE IF NOT EXISTS evacuation_centers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  location_text TEXT NOT NULL DEFAULT '',
  capacity INTEGER NOT NULL DEFAULT 0 CHECK (capacity >= 0),
  current_occupancy INTEGER NOT NULL DEFAULT 0 CHECK (current_occupancy >= 0),
  status TEXT NOT NULL DEFAULT 'available' CHECK (status IN ('available', 'limited', 'full', 'closed')),
  coordinator_name TEXT NOT NULL DEFAULT '',
  contact_number TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  latitude DOUBLE PRECISION CHECK (latitude IS NULL OR latitude BETWEEN -90 AND 90),
  longitude DOUBLE PRECISION CHECK (longitude IS NULL OR longitude BETWEEN -180 AND 180),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS evacuation_centers_status_idx ON evacuation_centers (status);
ALTER TABLE evacuation_centers ADD COLUMN IF NOT EXISTS coordinator_name TEXT NOT NULL DEFAULT '';
ALTER TABLE evacuation_centers ADD COLUMN IF NOT EXISTS contact_number TEXT NOT NULL DEFAULT '';
ALTER TABLE evacuation_centers ADD COLUMN IF NOT EXISTS notes TEXT NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS evacuation_registrations (
  id TEXT PRIMARY KEY,
  resident_user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  center_id TEXT NOT NULL REFERENCES evacuation_centers(id) ON DELETE RESTRICT,
  first_name TEXT NOT NULL DEFAULT '',
  middle_name TEXT,
  last_name TEXT NOT NULL DEFAULT '',
  age INTEGER NOT NULL DEFAULT 0,
  sex TEXT NOT NULL DEFAULT '',
  contact_number TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  household_size INTEGER NOT NULL DEFAULT 1,
  verification_code TEXT,
  status TEXT NOT NULL DEFAULT 'registered' CHECK (status IN ('registered', 'checked_in', 'evacuated', 'released')),
  registered_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  checked_in_at TIMESTAMPTZ,
  checked_in_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE evacuation_registrations ADD COLUMN IF NOT EXISTS first_name TEXT NOT NULL DEFAULT '';
ALTER TABLE evacuation_registrations ADD COLUMN IF NOT EXISTS middle_name TEXT;
ALTER TABLE evacuation_registrations ADD COLUMN IF NOT EXISTS last_name TEXT NOT NULL DEFAULT '';
ALTER TABLE evacuation_registrations ADD COLUMN IF NOT EXISTS age INTEGER NOT NULL DEFAULT 0;
ALTER TABLE evacuation_registrations ADD COLUMN IF NOT EXISTS sex TEXT NOT NULL DEFAULT '';
ALTER TABLE evacuation_registrations ADD COLUMN IF NOT EXISTS contact_number TEXT NOT NULL DEFAULT '';
ALTER TABLE evacuation_registrations ADD COLUMN IF NOT EXISTS address TEXT NOT NULL DEFAULT '';
ALTER TABLE evacuation_registrations ADD COLUMN IF NOT EXISTS household_size INTEGER NOT NULL DEFAULT 1;
ALTER TABLE evacuation_registrations ALTER COLUMN resident_user_id DROP NOT NULL;
ALTER TABLE evacuation_registrations ADD COLUMN IF NOT EXISTS verification_code TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS evacuation_registrations_verification_code_idx
  ON evacuation_registrations (verification_code)
  WHERE verification_code IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS evacuation_registrations_one_active_per_resident_idx
  ON evacuation_registrations (resident_user_id)
  WHERE status <> 'released';
CREATE INDEX IF NOT EXISTS evacuation_registrations_center_status_idx
  ON evacuation_registrations (center_id, status);

CREATE TABLE IF NOT EXISTS evacuation_household_members (
  id TEXT PRIMARY KEY,
  registration_id TEXT NOT NULL REFERENCES evacuation_registrations(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  relationship TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'registered' CHECK (status IN ('registered', 'checked_in', 'evacuated', 'released')),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS evacuation_household_members_registration_idx
  ON evacuation_household_members (registration_id);

-- Biñan evacuation centers are seeded by the API at startup from backend/app/data/binan_evacuation_centers.json.

ALTER TABLE users ADD COLUMN IF NOT EXISTS token_version INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS password_reset_requests (
  token TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  channel TEXT NOT NULL CHECK (channel IN ('email', 'sms')),
  otp_hash TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS password_reset_requests_user_idx
  ON password_reset_requests (user_id, created_at DESC);
