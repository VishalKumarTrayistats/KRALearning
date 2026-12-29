# AI Code Reviewer — Enterprise Engineering Workspace

Enterprise single-organization AI Code Review platform for **TechPlatform**, combining deterministic AST & static code analysis, server-side Gemini structured code reviews, transparent 0–100 quality scoring, GitHub HMAC webhook verification, RBAC governance, and full review lifecycle analytics.

## Repository Structure
The project is split into two fully standalone folders with zero cross-folder imports:

- `backend/` — Standalone Express REST API, AST/static analyzers, Gemini review pipeline, GitHub OAuth & webhook integration, and unit tests.
- `frontend/` — Standalone React 19 + Vite + Tailwind CSS + DaisyUI SPA with Firebase Auth/Firestore integration and unit tests.

## Quick Start

### Recommended (One Command)
```bash
npm run setup   # creates .env files (if missing) & installs backend + frontend deps
# Add your GEMINI_API_KEY to backend/.env
npm run dev     # starts backend (:3000) and frontend (:5173) together
```

Open `http://localhost:5173`. You can review code immediately by pasting a snippet/diff, or connect GitHub for PR and branch reviews.

### Manual Setup (Separate Terminals)
```bash
# Terminal 1 — Backend (http://localhost:3000)
cd backend
cp .env.example .env   # set GEMINI_API_KEY
npm install
npm run dev

# Terminal 2 — Frontend (http://localhost:5173)
cd frontend
cp .env.example .env   # optional; proxies /api, /auth, /health to localhost:3000
npm install
npm run dev
```

## Included Modules
1. **Dashboard** — Executive quality KPIs, 30-day score trend, issue severity distribution, and recent PR reviews.
2. **Pull Requests** — Searchable PR queue with status filters, score badges, and quick live review launcher.
3. **PR Review Details** — 4-tab review workspace (`AI Review`, `Files Changed`, `Commits`, `Checks`), 8-axis score breakdown, inline diff suggestions, and mandatory human confirmation.
4. **Issues & Findings** — Cross-repository findings explorer with severity/category/status triage and CSV export.
5. **Repositories** — Connected GitHub service repositories with per-repo quality thresholds and auto-review toggles.
6. **Review History** — Auditable ledger of past AI review runs with timing, score trends, and pagination.
7. **Analytics & Quality Reports** — Score trends, category distribution, top repositories, and report tabs.
8. **Team & Developers** — Role-based access control (`Admin`, `Lead Reviewer`, `Developer`, `Viewer`), member invitations, and developer coaching.
9. **Integrations** — GitHub App signed webhook testing & delivery log plus connection status.
10. **Settings** — General thresholds, review rules, AI model & live server health telemetry, notifications, and security/RBAC configuration.

See `docs/DEPLOYMENT.md` for Docker, SQL Server schema migration, GitHub App setup, and production security checklist.
