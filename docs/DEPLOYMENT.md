# Deployment & Operations Runbook — AI Code Reviewer

## 1. Architecture Overview
- **Runtime**: Express + React 19 + TypeScript + Tailwind CSS served on port `3000`.
- **AI Engine**: Server-side `@google/genai` SDK (`gemini-4-hydrogen` default) with static analysis pre-pass, untrusted diff prompt-injection sanitization, structured JSON schema validation, and deterministic 0–100 quality scoring (`v1.2.0`).
- **Persistence**: Firebase Firestore & Firebase Auth (with strict Eight-Pillar rules in `firestore.rules`). For air-gapped or self-hosted SQL Server environments, run `database/migrations/001_initial_schema.sql`.
- **GitHub Integration**: Webhook endpoint `POST /api/v1/webhooks/github` with constant-time HMAC-SHA256 verification (`X-Hub-Signature-256`) and delivery ID deduplication.

## 2. Environment Configuration
Copy `.env.example` to `.env` and configure:
- `GEMINI_API_KEY` — Server-side Gemini API key (never exposed to browser code).
- `GEMINI_DEFAULT_MODEL` — Defaults to `gemini-4-hydrogen`.
- `GITHUB_WEBHOOK_SECRET` — Shared secret configured on your GitHub App webhook.
- `API_KEY_ENCRYPTION_SECRET` — 32+ character secret used for AES-256-GCM encryption of self-hosted integration secrets.
- `APP_URL` — Public HTTPS URL for CORS allowlisting and webhook callbacks.

## 3. Running Locally (Windows / macOS / Linux)
```bash
npm install
npm test
npm run dev
```
Open `http://localhost:3000`. Health endpoints:
- `GET /health`
- `GET /health/live`
- `GET /health/ready`

## 4. Self-Hosted Docker Deployment (Windows Docker Desktop & Linux)
```bash
# 1. Configure secrets in .env (never commit .env)
cp .env.example .env

# 2. Build and start the web/API container + Redis
docker compose up -d --build

# 3. Optional: include SQL Server 2022 container
docker compose --profile self-hosted-sql up -d --build
```

## 5. Linux Reverse Proxy (Nginx + HTTPS)
Proxy `https://reviewer.yourcompany.internal` to `http://127.0.0.1:3000`, preserve `X-Hub-Signature-256` and `X-GitHub-Delivery` headers, enforce TLS 1.2+, and restrict `/api/v1/webhooks/github` rate limits appropriately.

## 6. GitHub App Webhook Setup
1. Create a GitHub App under your organization with **Pull requests: Read & Write**, **Contents: Read**, and **Checks: Read & Write** permissions.
2. Subscribe to `pull_request` events (`opened`, `synchronize`, `reopened`).
3. Set Webhook URL to `https://<your-domain>/api/v1/webhooks/github` and store the webhook secret in `GITHUB_WEBHOOK_SECRET`.

## 7. Security & Production Readiness Checklist
- [ ] All secrets injected via environment variables / secret manager (zero keys in repo or client bundle).
- [ ] `firestore.rules` reviewed and deployed via Firebase CLI / console before inviting external users.
- [ ] HTTPS enforced in front of port `3000` with strict `APP_URL` CORS origin.
- [ ] Automated CI passing (`npm run lint`, `npm test`, `npm run build`).
- [ ] Human-in-the-loop PR approval policy enforced (AI never auto-approves or auto-merges PRs).
