# Giochat

Full-stack real-time chat app: Spring Boot + H2 backend, React (Vite) frontend, JWT auth, WebSocket messaging.

## Project layout

```
steve-chat/
├── backend/     Spring Boot app (Java 17, Maven)
├── frontend/    React app (Vite)
└── database/    schema.sql — reference schema for MySQL/PostgreSQL
```

## Running the backend

```
cd backend
mvn spring-boot:run
```

Starts on **http://localhost:8080**. Uses an in-memory H2 database by default (data resets every restart). Set `SPRING_DATASOURCE_URL`, `SPRING_DATASOURCE_USERNAME`, and `SPRING_DATASOURCE_PASSWORD` to connect to Supabase PostgreSQL.

## Running the frontend

```
cd frontend
npm install
npm run dev
```

Starts on **http://localhost:5173**.

## Password recovery email

The login page can email a 6-digit recovery code. Configure SMTP on the backend before enabling it in production:

```
MAIL_HOST=smtp.your-provider.com
MAIL_PORT=587
MAIL_USERNAME=your-smtp-username
MAIL_PASSWORD=your-smtp-password
MAIL_FROM=verified-sender@your-domain.com
MAIL_SMTP_AUTH=true
MAIL_SMTP_STARTTLS=true
```

The code expires after 10 minutes, can be requested once per minute for an email address, and allows at most five incorrect attempts. Recovery records are stored in the application database, so use persistent storage in production.

## International voice and video calls

Calls use TURN relay candidates so they can connect across restrictive Wi-Fi networks and mobile carriers. This means calls require a reachable TURN server; the backend provides a public fallback, but configure a managed TURN provider or run coturn on a server with a public IP for reliable service.

### Cloudflare TURN (recommended)

The backend already requests short-lived ICE credentials from Cloudflare and returns them to the call client. Configure these **on the backend only**, in `backend/.env` for local development:

```
CLOUDFLARE_TURN_KEY_ID=your_turn_key_id
CLOUDFLARE_TURN_API_TOKEN=your_cloudflare_api_token
```

Create a separate Cloudflare API token with **Account → Cloudflare Calls → Edit** permission, scoped to the account that owns the TURN key. A Workers AI token/policy does not authorize TURN credential generation. Keep the TURN key ID and token in the backend environment; do not put them in frontend `VITE_` variables.

For production, set the same variables in your backend host's environment/secrets dashboard (for Render, these variables are declared in `render.yaml`). The API token needs permission to generate Cloudflare Realtime TURN credentials. Keep it out of frontend variables, source control, and browser code. The backend requests credentials with a 24-hour TTL; do not copy static placeholder `username`/`credential` values into the frontend.

Check that the backend is returning Cloudflare TURN configuration by requesting `https://your-backend-host/api/calls/ice-servers`. A successful setup reports `"turnProvider":"cloudflare"` and `"hasDedicatedTurn":true`; the response contains the generated `iceServers`. If it reports `"openrelay-fallback"`, verify the two backend variables and the Cloudflare token permissions, then restart/redeploy the backend. The frontend fetches these servers automatically, so changing TURN settings does not require rebuilding it.

The client also supports static provider credentials through `VITE_TURN_URLS`, `VITE_TURN_USERNAME`, and `VITE_TURN_CREDENTIAL`, but frontend build variables are visible to users. Use them only for deliberately public or restricted credentials. The client combines frontend and backend ICE servers; STUN-only servers cannot relay media when direct connections are blocked by a network.

The TURN server must allow its configured UDP/TCP ports; Cloudflare's generated server list supplies the correct URLs and credentials. Other providers or self-hosted coturn can be configured through the backend variables documented in [backend/.env.example](./backend/.env.example). A normal app server URL, database password, or Fly secret is not a TURN URL and will not work here.

## How it works

1. **Register/Login** → `/auth/register`, `/auth/login` return a JWT, stored in `localStorage`.
2. **Friends list** → `/users/all` lists every other user. Click one to start (or reopen) a conversation via `/conversations/start`.
3. **Chat** → history loads once via `GET /conversations/{id}/messages`, then a STOMP-over-SockJS connection to `/ws` subscribes to `/topic/conversation.{id}` for live updates. Sending publishes to `/app/chat.send`; the server saves the message and broadcasts it to both participants.
4. **Settings** → `PUT /users/me` updates username, avatar URL, and (with current password) the password.

## Genkit AI assistant

The GioAI question interface calls a Genkit flow hosted in Firebase Cloud Functions. The flow uses Gemini 2.5 Flash, requires the caller to be signed in with Firebase Authentication, and exports Genkit traces and metrics to Google Cloud Observability. Cloud Functions deployment requires the Firebase Blaze plan.

1. Create a Gemini API key in [Google AI Studio](https://aistudio.google.com/app/apikey). The project already has `GOOGLE_GENAI_API_KEY` in `backend/.env`; the local Genkit emulator reads only that variable and never sends it to the browser.
2. For local development, install the function dependencies, then run the Firebase Functions emulator and Vite in separate terminals:

   ```
   npm install --prefix functions
   ./frontend/node_modules/.bin/firebase emulators:start --only functions
   ```

   ```
   npm --prefix frontend run dev
   ```

   The local frontend connects to the emulator when opened at `localhost` or `127.0.0.1`.
3. For deployment, store the key as a Firebase Secret and deploy the function:

   ```
   ./frontend/node_modules/.bin/firebase functions:secrets:set GOOGLE_GENAI_API_KEY
   ./frontend/node_modules/.bin/firebase deploy --only functions
   ```

   Firebase CLI will securely prompt for the key. Do not put it in frontend environment variables or source control.
4. Use GioAI while signed in to Firebase Authentication. Genkit telemetry appears in Firebase/Google Cloud after the export delay; telemetry and model usage may incur charges.

If the Genkit function is unavailable, GioAI retains its existing provider fallbacks.

## Database configuration

The backend uses in-memory H2 locally unless a PostgreSQL JDBC URL is configured. To use Supabase, set `SPRING_DATASOURCE_URL`, `SPRING_DATASOURCE_USERNAME`, and `SPRING_DATASOURCE_PASSWORD` in the deployment environment or `backend/.env`; see [backend/.env.example](./backend/.env.example) for the expected URL format. Hibernate detects the database dialect from the URL and creates/updates tables on startup. Do not commit real database credentials.

## Notes

- Controllers talk directly to repositories — no service layer, matching the simple-architecture style used in Steve Forms / Fox Admin.
- JWT secret in `application.properties` is a dev placeholder — replace it before deploying anywhere real.
- CORS and the WebSocket's allowed origin are both hardcoded to `http://localhost:5173`; update both if you deploy the frontend elsewhere.
