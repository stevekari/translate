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

Configure TURN through the frontend build variables below or the backend provider settings documented in [backend/.env.example](./backend/.env.example). The client combines frontend and backend ICE servers; STUN-only servers cannot relay media when direct connections are blocked by a network.

Set these variables in `frontend/.env.production` or pass them as Docker build arguments in the deployment command below:

```
VITE_TURN_URLS=turn:turn.example.com:3478,turns:turn.example.com:5349
VITE_TURN_USERNAME=your-turn-username
VITE_TURN_CREDENTIAL=your-turn-credential
```

The TURN server must allow UDP/TCP port `3478` and TLS port `5349` when using `turns:`. Rebuild and redeploy the frontend after changing these values. Never commit real TURN credentials; browser builds expose these values to users by design, so use short-lived or restricted TURN credentials from your provider.

For this repository's single-image Fly deployment, pass the provider values as Docker build arguments:

```
fly deploy \
	--build-arg VITE_TURN_URLS="turn:turn.example.com:3478,turns:turn.example.com:5349" \
	--build-arg VITE_TURN_USERNAME="your-username" \
	--build-arg VITE_TURN_CREDENTIAL="your-credential"
```

The values come from your TURN provider dashboard. Common options include Metered, Twilio Network Traversal, Xirsys, or a coturn server on a public VPS. A normal app server URL, database password, or Fly secret is not a TURN URL and will not work here.

## How it works

1. **Register/Login** → `/auth/register`, `/auth/login` return a JWT, stored in `localStorage`.
2. **Friends list** → `/users/all` lists every other user. Click one to start (or reopen) a conversation via `/conversations/start`.
3. **Chat** → history loads once via `GET /conversations/{id}/messages`, then a STOMP-over-SockJS connection to `/ws` subscribes to `/topic/conversation.{id}` for live updates. Sending publishes to `/app/chat.send`; the server saves the message and broadcasts it to both participants.
4. **Settings** → `PUT /users/me` updates username, avatar URL, and (with current password) the password.

## Database configuration

The backend uses in-memory H2 locally unless a PostgreSQL JDBC URL is configured. To use Supabase, set `SPRING_DATASOURCE_URL`, `SPRING_DATASOURCE_USERNAME`, and `SPRING_DATASOURCE_PASSWORD` in the deployment environment or `backend/.env`; see [backend/.env.example](./backend/.env.example) for the expected URL format. Hibernate detects the database dialect from the URL and creates/updates tables on startup. Do not commit real database credentials.

## Notes

- Controllers talk directly to repositories — no service layer, matching the simple-architecture style used in Steve Forms / Fox Admin.
- JWT secret in `application.properties` is a dev placeholder — replace it before deploying anywhere real.
- CORS and the WebSocket's allowed origin are both hardcoded to `http://localhost:5173`; update both if you deploy the frontend elsewhere.
