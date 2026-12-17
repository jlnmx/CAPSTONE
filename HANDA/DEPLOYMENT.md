# HANDA Deployment

This repository deploys three services on Render and two separate frontend projects on Vercel. The resident/responder interface is an Expo web export for browser testing; these web deployments do not create Android or iOS binaries. To build a standalone Android APK for direct installation, see [Build an Installable APK with Expo EAS](README.md#build-an-installable-apk-with-expo-eas). iOS builds require macOS and Xcode.

## Render

Connect the `CAPSTONE` repository to Render and set the Blueprint file path to `HANDA/render.yaml`. The Blueprint's Docker and static-site paths are relative to the cloned repository root, while the npm commands use `--prefix HANDA`. It defines:

- `handa-api`: FastAPI Docker service, health check `/health/ready`.
- `handa-mobile-web`: Expo web export.
- `handa-admin-web`: Vite admin console.

The Command Center generates a fresh Content Security Policy nonce for each HTML response on both hosts. Inline style attributes are blocked; charts and cached map markers use SVG attributes, and Google Maps receives the response nonce. Render serves the built admin app through `admin-web/server.mjs`; its Blueprint pins Node.js 22. Vercel also applies a host-scoped fallback policy without inline styles and disables caching for the Command Center HTML. The resident/responder static site has a separate CSP on Render and Vercel; its policy permits inline styles required by React Native Web but restricts scripts to the same origin and Google Maps.

The API uses the existing PostgreSQL database. During the initial Blueprint setup, provide `DATABASE_URL` from the database provider. For Supabase, use its Session pooler URL and preserve `sslmode=require`; see [backend/README.md](backend/README.md). Render generates `AUTH_SECRET` for the API. Set `REALTIME_JWT_PRIVATE_KEY` on the API service to the private JWK matching the verification key configured in Supabase; the key is server-only and is never added to either frontend.

The Render Blueprint declares `GOOGLE_WEATHER_API_KEY` as a secret for the `handa-api` service. Set its value in Render to enable Resident and Responder weather forecasts. Use a separate server-side key restricted to the Google Weather API and Air Quality API; never expose it in Expo or Vite environment variables. The API proxies and caches provider responses.

To enable SMS, add the Semaphore `SEMAPHORE_API_KEY` to the Render `handa-api` environment. Optionally add `SEMAPHORE_SENDER_NAME` for a sender name already registered with Semaphore. These values are server-only. Registration/password/email-change OTPs use Semaphore's OTP endpoint; incident and storm advisories use its message endpoints. Do not configure these values on either frontend.

The frontend services use `https://handa-api.onrender.com` as their API origin. If Render assigns a different service URL, update both frontend variables to that URL and redeploy:

- `EXPO_PUBLIC_API_URL` for the resident/responder web app.
- `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY` for responder Online presence and live locations. The URL must be the project root (`https://<project-ref>.supabase.co`), not the REST endpoint (`/rest/v1`); the clients remove a trailing `/rest/v1` if one is pasted accidentally.
- `EXPO_PUBLIC_MAPBOX_TOKEN` (optional) for Mapbox maps and directions. Without it, the app uses OpenStreetMap tiles and routing.
- `VITE_API_URL` for the admin web app.
- `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` for the Command Center's online responder presence and live locations. Use the same project-root URL as the mobile app (`https://<project-ref>.supabase.co`), not a URL ending in `/rest/v1`.

`CORS_ORIGIN_REGEX` allows only the configured `handa-mobile-web` and `handa-admin-web` Vercel project domains and their Vercel preview variants, plus the corresponding Render sites. Keep the Vercel project names aligned with those prefixes. `CORS_ORIGINS` includes the production admin origin and local development origins.

## Native Android and cellular data

The EAS development, preview, and production profiles set `EXPO_PUBLIC_API_URL` to the public HTTPS API. Native builds also default to that URL if the variable is missing, rather than trying to reach the Expo development host or `localhost`, which are not reachable from a phone over mobile data. If testing against a local backend, explicitly set `EXPO_PUBLIC_API_URL` to an address the phone can reach. Expo inlines this value into the app bundle, so rebuild and reinstall after changing it.

The Render free API service may sleep while idle. The app checks `/health/ready` and waits for it to respond before submitting login, retrying during startup. This avoids racing a cold start, but the first login after inactivity can still take longer; an always-on API plan removes that sleep delay.

## Vercel

Create two separate Vercel projects from the same Git repository. For both, set **Framework Preset** to **Other**, **Root Directory** to `HANDA`, and the install command to `npm ci`. Enable **Include source files outside of the Root Directory in the Build Step** because HANDA references the sibling `leaflet-2.0.0-alpha.1` package. The `HANDA/vercel.json` file provides history fallback for Expo's single-page export and the admin app's client-side routes.

**Resident/responder project**

- Project name: `handa-mobile-web`
- Build command: `npm run web:export`
- Output directory: `dist`
- Environment variable: `EXPO_PUBLIC_API_URL=https://handa-api.onrender.com`
- Optional environment variable: `EXPO_PUBLIC_MAPBOX_TOKEN=<restricted-public-mapbox-token>`
- `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY` (public Supabase project URL and anon/publishable key)
- Weather data is requested from the authenticated Render API; do not add a Google Weather key to Vercel.

**Admin project**

- Project name: `handa-admin-web`
- Build command: `npm run admin:build`
- Output directory: `admin-web/dist`
- Set the Vercel project’s Node.js version to `22.x`.
- Environment variable: `VITE_API_URL=https://handa-api.onrender.com`
- `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (public Supabase project URL and anon/publishable key)
- Add `HANDA_CSP_INTERNAL_TOKEN` as a random secret in the Vercel project’s Preview and Production environments. The middleware uses it only to retrieve the static HTML document internally; do not expose it through a `VITE_` variable. Generate one with `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"`.

Set the API URL for both Preview and Production environments. If using Mapbox, set its optional token in both environments as well. Vite and Expo inline public values during the build, so redeploy after changing them. Restrict the Mapbox public token to the deployed site URLs in the Mapbox dashboard; never use a secret server token in a frontend build.

When no Mapbox token is configured, resident and responder maps use OpenStreetMap tiles and the public OpenStreetMap routing service for driving, cycling, and walking directions. The fallback route service receives the start and destination coordinates.

## Database and release checks

Use the existing database rather than creating a second database for these frontends. Make sure the configured database is reachable from Render and has the schema/migrations described in [backend/README.md](backend/README.md). After deployment, check:

- `https://handa-api.onrender.com/health/ready` returns a healthy response.
- Both frontends can load and sign in against the same API.
- Deep links such as `/account/profile` and admin routes still load after a browser refresh.

Build locally from `HANDA/` with `npm run web:export` and `npm run admin:build` before connecting the Git repository to the hosts.