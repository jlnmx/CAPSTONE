-- Refresh private incident feeds for any incident change and responder scene-photo change.
-- Run in the Supabase SQL Editor after 20261106_realtime_broadcast.sql.

DROP TRIGGER IF EXISTS handa_incidents_broadcast ON public.incidents;
CREATE TRIGGER handa_incidents_broadcast
AFTER INSERT OR UPDATE OR DELETE ON public.incidents
FOR EACH ROW EXECUTE FUNCTION public.handa_broadcast_incident();

CREATE OR REPLACE FUNCTION public.handa_broadcast_incident_response_photo()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  photo_incident_id TEXT;
BEGIN
  IF TG_OP = 'DELETE' THEN
    photo_incident_id := OLD.incident_id;
  ELSE
    photo_incident_id := NEW.incident_id;
  END IF;
  PERFORM realtime.send(
    jsonb_build_object('op', 'UPDATE', 'incident', jsonb_build_object('id', photo_incident_id)),
    'incident_changed',
    'incidents:feed',
    true
  );
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'incident response photo broadcast failed: %', SQLERRM;
  RETURN NULL;
END
$$;

REVOKE ALL ON FUNCTION public.handa_broadcast_incident_response_photo() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS handa_incident_response_photos_broadcast ON public.incident_response_photos;
CREATE TRIGGER handa_incident_response_photos_broadcast
AFTER INSERT OR UPDATE OR DELETE ON public.incident_response_photos
FOR EACH ROW EXECUTE FUNCTION public.handa_broadcast_incident_response_photo();
