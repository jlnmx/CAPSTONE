# HANDA FastAPI Backend

The backend accepts the same `incident` and `evacuee` payloads created by the mobile SQLite outbox and exposes live responder operations.

## Local startup

From `HANDA/`:

```powershell
docker compose up --build
```

The API is available at `http://localhost:8000`. OpenAPI documentation is at `http://localhost:8000/docs`.

Access tokens normally expire after 8 hours. Selecting **Keep me signed in** stores a persistent refresh credential and enables automatic renewal with 30-day access tokens; the remembered session remains active until sign-out or an account-access change revokes it. Without it, web sessions remain tab-only and mobile sessions end when the app is restarted.

## Model-backed chatbot

The authenticated `/api/v1/chatbot/answer` endpoint supports free-form questions through Groq's OpenAI-compatible chat-completions API. For direct local runs, keep `GROQ_API_KEY` and `GROQ_MODEL` in the ignored `backend/.env.groq` file; `GROQ_API_BASE_URL` defaults to `https://api.groq.com/openai/v1`. When using Docker Compose, export those variables in the shell or place them in the project-root `.env` file so Compose can pass them to the API container. The generic `CHATBOT_API_*` and `CHATBOT_MODEL` aliases are also supported. Keep the key server-side; never put it in an `EXPO_PUBLIC_*` variable or commit it.

The chatbot includes recent conversation turns and retrieves live HANDA weather, typhoon, or disaster context when relevant. If the model is not configured or is unavailable, the UI labels built-in responses as fallback guidance; custom questions require a configured model provider.

## Android push notifications

The Android app registers an Expo push token after a resident or responder signs in and grants notification permission. New incidents notify active responders with the incident type, severity and location; status changes and response photos notify the incident's resident reporter. Incident and evacuation registration status notifications include the new status and the name of the responder or administrator who updated it. Tapping an incident notification opens the incident list; evacuation notifications open the resident's status screen. These details may appear on the device lock screen depending on notification privacy settings.

The API creates `push_devices` and `push_deliveries` during startup and runs a delivery worker while the API is running. It sends through Expo, checks delivery receipts, retries temporary failures, and removes tokens that Expo reports as unregistered. Its database user needs permission to create these tables. Devices refresh their registration when the app is opened; registrations inactive for 30 days are not sent notifications. A successful sign-out unregisters that device. If sign-out happens offline, the app warns that notifications may continue until the device is registered again. The Render free service can sleep, so queued notifications can be delayed while it is not running.

Set up Firebase Cloud Messaging v1 for the Android application and upload the private service-account key to EAS, not the repository. The public Firebase Android configuration must be available as both `google-services.json` and `android/app/google-services.json` for this tracked native project. Use a new Android development or preview build on a physical device; Expo Go does not support Android remote push in SDK 52. After deploying the updated API, install the build, sign in, allow notifications, then test a new incident and a status change from separate accounts. Notification delivery and heads-up presentation depend on network availability and the phone's settings; do not rely on push as the only emergency channel.

## Tests

Run the backend authorization tests from `backend/`:

```powershell
python -m unittest discover -s tests -v
```

## Supabase connection

Copy `backend/.env.example` to `backend/.env`, replace `[YOUR-PASSWORD]`, and start the API from the `backend/` directory:

```powershell
Copy-Item .env.example .env
uvicorn app.main:asgi_app --reload --host 0.0.0.0 --port 8000
```

Binding to `0.0.0.0` lets Expo Go on a phone reach the API over the same local network. Keep the phone and development computer on the same Wi-Fi network.

For Supabase, copy **Session pooler** from the project's **Connect** dialog and use that full connection string as `DATABASE_URL`. Its shared pooler supports IPv4-only networks; do not substitute a Direct connection unless the backend host supports the project's required IP version. Preserve `sslmode=require` and use the exact pooler host and username provided by Supabase. Never commit the populated `.env` file.

Before starting the API, run `database/init.sql` in the Supabase SQL Editor so the `incidents` and `evacuees` tables and PostGIS indexes exist.

For an existing Supabase database, also run `database/migrations/20261001_evacuation_status.sql` in the SQL Editor to add resident evacuation registrations and household members. The API adds the same tables at startup for local databases.

For Supabase deployments, run `database/migrations/20261106_realtime_broadcast.sql` and `database/migrations/20261117_api_privacy_and_presence.sql` in the SQL Editor as the project database owner. The first migration separates the resident-safe incident feed from the operational responder/admin feed and restricts Realtime access by role. The second revokes direct Supabase Data API access to application tables and creates short-lived responder-presence storage. These policies assume clients use the HANDA API; do not apply them if another application is meant to access these tables directly. Review the grants and default privileges against the actual project roles before applying. No production database is changed by a code deployment.

After those migrations, run `database/migrations/20261202_incident_photo_broadcast.sql` in the Supabase SQL Editor. It broadcasts incident and responder scene-photo changes to authorized admin/responder clients; the Command Center also refreshes automatically on a 15-second polling fallback.

Run `database/migrations/20261209_evacuation_verification_codes.sql` to enable household verification codes for newly registered evacuees and permit walk-in registrations without a linked Resident account. Codes are shown on the linked Resident's evacuation status and at the registration desk; responders can search their evacuee list by code and compare the registered household roster. Existing registrations remain searchable by name and do not receive a code automatically.

## Responder presence and database capacity

The mobile app posts an authenticated responder heartbeat every 15 seconds. The Command Center polls the HANDA API every 15 seconds and also attempts Supabase Realtime; the API poll remains the fallback when the Realtime quota is exhausted. A responder is considered online for 45 seconds (three missed heartbeat intervals), while GPS coordinates and locality are returned only while the location update is newer than 60 seconds (four intervals, allowing location fixes to arrive less often). Expired presence rows are deleted after two minutes. This location is briefly stored in PostgreSQL for the fallback, so the existing Realtime-only retention behavior no longer applies.

`DB_POOL_MAX_SIZE` bounds the PostgreSQL connection pool per API process (default 4, range 1–20); Render sets it to 4. Total connections scale with the number of running processes/instances, so coordinate this value with the Supabase plan's connection limit. The pool does not increase Supabase quota or prevent a free Render service from sleeping. Realtime remains unavailable until its Supabase quota is restored; the API fallback provides online status but does not restore Realtime features.

Resident incident reports allow up to four JPEG/PNG/WebP photos at 1.5 MB encoded each; responder scene photos use the same per-photo cap. Report descriptions are capped at 2,000 characters. Password-reset requests are throttled per account to one per 60 seconds. These application safeguards do not replace provider-side quota monitoring or broader edge-level request-rate limits.

When using Docker Compose with Supabase, set `DATABASE_URL` in the shell before starting it; Compose will use that value instead of the local Postgres fallback. Use the Session pooler connection string copied from the Dashboard, not a constructed or placeholder host:

```powershell
$env:DATABASE_URL = "postgresql://postgres.[PROJECT-REF]:[YOUR-PASSWORD]@[POOLER-HOST]:5432/postgres?sslmode=require"
docker compose up --build api
```

Check application liveness and database readiness separately:

```powershell
Invoke-RestMethod http://localhost:8000/health
Invoke-RestMethod http://localhost:8000/health/ready
```

`/health` reports whether FastAPI is running and does not contact PostgreSQL. `/health/ready` performs a lightweight database query and returns `503` when the database cannot be reached.

The API adds HSTS and `X-Content-Type-Options: nosniff` headers to normal responses, CORS preflight responses, and unhandled errors. The reverse-proxy/hosting layer must continue to serve the API over HTTPS for browsers to honor HSTS.

### Email and OTP delivery

Registration, password reset, and signed-in password changes support an OTP sent to the email address or mobile number selected by the user. Changing an email address requires the current password and an SMS code sent to the account's existing mobile number. Semaphore's dedicated `/api/v4/otp` endpoint sends SMS codes; the backend verifies the code and never returns it to the client. Configure `SEMAPHORE_API_KEY` on the API service and optionally set `SEMAPHORE_SENDER_NAME` to a sender name registered with Semaphore. Keep both values server-side; never put them in Expo or Vite environment variables. Twilio credentials remain supported as a legacy fallback.

Incident reports send SMS to active responders who opted in to SMS alerts. Dispatch messages go to newly assigned responders who opted in; status updates go to the reporter and dispatched responders according to their alert preferences. High- and critical-severity incident messages use Semaphore's priority queue, which costs 2 credits per 160-character SMS. Other alerts use `/api/v4/messages`; broadcast messages are batched in groups of at most 1,000 recipients. Email and push delivery remain separate channels.

The API polls the existing PAGASA/GDACS cyclone feed every 10 minutes while the service is running. It sends a storm advisory once when a storm enters the Philippine Area of Responsibility, then again only if its classification or PAR status changes. SMS goes to active users who enabled SMS alerts. Track-position changes do not trigger repeated messages. The Render free service can sleep, so it cannot guarantee timely advisory polling while asleep; use an always-on API service for continuous monitoring.

Set the backend `GMAIL_API_CLIENT_ID`, `GMAIL_API_CLIENT_SECRET`, `GMAIL_API_REFRESH_TOKEN`, and `SMTP_FROM` to send Gmail messages through the Gmail API over HTTPS. This requires OAuth credentials with the `https://www.googleapis.com/auth/gmail.send` scope; a Gmail App Password is for SMTP and cannot be used with the Gmail API. Configure `SMTP_HOST`, `SMTP_PORT`, `SMTP_USERNAME`, `SMTP_PASSWORD`, and `SMTP_FROM` for SMTP delivery; when both providers are configured, SMTP is used if Gmail's OAuth token exchange fails. Gmail send failures are not retried through SMTP because delivery may already have occurred. Keep all credentials server-side and never put them in frontend or `EXPO_PUBLIC_*` variables.

To obtain the OAuth values, enable the Gmail API in Google Cloud, configure the OAuth consent screen, and create a Web application OAuth client with `https://developers.google.com/oauthplayground` as an allowed redirect URI. In OAuth Playground settings, enable “Use your own OAuth credentials” and enter that client ID and secret. Authorize `https://www.googleapis.com/auth/gmail.send`, exchange the authorization code for tokens, and keep the returned refresh token private. For a production deployment, use an OAuth consent configuration appropriate for production; refresh tokens for external apps left in Testing can expire after seven days.

The same Gmail API delivers opted-in incident updates and evacuation-center status changes. Center status updates go only to users with alerts enabled who have an active registration at that center. Set `SMTP_FROM` to the Gmail account authorized by the refresh token. Add the Gmail API variables and `SMTP_FROM` to the Render `handa-api` environment; for SMTP instead, set the SMTP variables and `SMTP_FROM`. The blueprint declares these settings, but their values are not copied from local `backend/.env`. Add `SEMAPHORE_API_KEY` there to enable Semaphore SMS; set `SEMAPHORE_SENDER_NAME` only if a registered sender name should be used. Restart or redeploy the API after saving credentials. SMTP works only on hosts that permit outbound SMTP.

Responder and administrator data is available from `/api/v1/disasters`, `/api/v1/incidents`, `/api/v1/evacuees`, and `/api/v1/centers`; residents can read only the limited incident type, location, and time feed and cannot read the evacuee directory. Administrators select responders from `/api/v1/responders/active` and dispatch them with `POST /api/v1/incidents/{id}/dispatch`; responders receive an incident-specific notification and can submit scene photos. Only administrators can change incident status with `PATCH /api/v1/incidents/{id}/status`. Responders can still update evacuee state with `PATCH /api/v1/evacuees/{id}/status` and household check-in state with `PATCH /api/v1/evacuation-registrations/{id}/status`.

## Sync contract

The signed-in mobile account sends its pending SQLite outbox events in batches of up to 100. SQLite rows are tagged with their owner, and queries, sync acknowledgements, and retries are scoped to that user ID. On the server, create retries use `ON CONFLICT (id) DO NOTHING`; a retry cannot overwrite an existing incident or evacuee record. The mobile app marks an outbox row complete only when its corresponding result has `status: "accepted"`. Logout never clears local data. Older rows created before owner tagging remain unclaimed and unsynced until a user explicitly chooses to claim them for the current account; otherwise they remain on the device for later recovery. Permanently rejected reports are retained and shown separately from reports awaiting sync; they are not retried automatically.

```json
{
  "events": [
    {
      "entityType": "incident",
      "operation": "create",
      "payload": {
        "id": "incident-123",
        "type": "Flooding",
        "description": "Water is entering the ground floor.",
        "severity": "high",
        "location": "Barangay Hall",
        "photoUris": [],
        "createdAt": "2026-09-20T10:00:00Z"
      }
    }
  ]
}
```

## Database

`database/init.sql` enables PostGIS and creates the `incidents` and `evacuees` tables. Latitude and longitude are stored as a PostGIS `GEOGRAPHY(POINT, 4326)` value when available, while the original human-readable location remains in `location_text`.
