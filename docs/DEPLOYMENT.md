# Deployment & Operations Runbook — AI Code Reviewer

## 1. Architecture Overview
- **Frontend (`frontend/`)**: Standalone React 19 + Vite + Tailwind CSS + DaisyUI SPA (`npm run build` outputs `frontend/dist`).
- **Backend (`backend/`)**: Standalone Express API server running on port `3000` (API-only, no Vite or static bundle coupling).
- **AI Engine**: Server-side `@google/genai` SDK (`gemini-4-hydrogen` default) with Babel AST static analysis pre-pass, untrusted diff prompt-injection sanitization, structured JSON schema validation, and deterministic 0–100 quality scoring (`v1.3.0`).
- **Persistence**: Firebase Firestore & Firebase Auth (with strict rules in `firestore.rules`). For air-gapped or self-hosted SQL Server environments, run `backend/database/migrations/001_initial_schema.sql`.
- **GitHub Integration**: Webhook endpoint `POST /api/v1/webhooks/github` with constant-time HMAC-SHA256 verification (`X-Hub-Signature-256`) and delivery ID deduplication.

## 2. Environment Configuration
### Backend (`backend/.env`)
Copy `backend/.env.example` to `backend/.env` and configure:
- `GEMINI_API_KEY` — Server-side Gemini API key (never exposed to browser code).
- `GEMINI_DEFAULT_MODEL` — Defaults to `gemini-4-hydrogen`.
- `GITHUB_APP_ID` / `GITHUB_APP_PRIVATE_KEY` (or `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET`) — GitHub OAuth / App credentials.
- `GITHUB_WEBHOOK_SECRET` — Shared secret configured on your GitHub App webhook.
- `API_KEY_ENCRYPTION_SECRET` — 32+ character secret used for AES-256-GCM encryption of self-hosted integration secrets.
- `APP_URL` — Public backend URL (`http://localhost:3000` locally).
- `FRONTEND_URL` — Public frontend origin (`http://localhost:5173` locally) for CORS allowlisting and OAuth popup redirects.

### Frontend (`frontend/.env`)
Copy `frontend/.env.example` to `frontend/.env` when deploying to a separate origin:
- `VITE_API_BASE_URL` — Public backend API URL (leave empty during local Vite dev to use the dev proxy).
- `VITE_API_PROXY_TARGET` — Local backend URL for Vite dev proxy (defaults to `http://localhost:3000`).

## 3. Running Locally (Windows / macOS / Linux)
Start the backend in Terminal 1:
```bash
cd backend
npm install
npm test
npm run dev
```
Start the frontend in Terminal 2:
```bash
cd frontend
npm install
npm test
npm run dev
```
Open `http://localhost:5173`. Backend health endpoints on `http://localhost:3000`:
- `GET /health`
- `GET /health/live`
- `GET /health/ready`

## 4. Self-Hosted Docker Deployment
```bash
# 1. Configure secrets in backend/.env (never commit .env)
cp backend/.env.example backend/.env

# 2. Build and start frontend, backend, and Redis containers
docker compose up -d --build

# 3. Optional: include SQL Server 2022 container
docker compose --profile self-hosted-sql up -d --build
```

## 5. Production Hosting & Reverse Proxy (Nginx + HTTPS)
Serve `frontend/dist` from static hosting or Nginx and proxy `/api`, `/auth`, and `/health` (or configure `VITE_API_BASE_URL` + `FRONTEND_URL`/`CORS_ORIGINS`) to the backend on port `3000`. Preserve `X-Hub-Signature-256` and `X-GitHub-Delivery` headers and enforce TLS 1.2+.

## 6. Security & Production Readiness Checklist
- [ ] All secrets injected via environment variables / secret manager (zero keys in repo or client bundle).
- [ ] `firestore.rules` reviewed and deployed via Firebase CLI / console before inviting external users.
- [ ] HTTPS enforced in front of frontend and backend with strict `FRONTEND_URL` / `APP_URL` CORS allowlist.
- [ ] Automated CI passing (`npm run lint`, `npm test`, `npm run build` in `frontend/` and `backend/`).
- [ ] Human-in-the-loop PR approval policy enforced (AI never auto-approves or auto-merges PRs).
