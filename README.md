# AI Code Reviewer — Enterprise Engineering Workspace

Enterprise single-organization AI Code Review platform for **TechPlatform**, combining deterministic static code analysis, server-side Gemini structured code reviews, transparent 0–100 quality scoring, GitHub HMAC webhook verification, RBAC governance, and full review lifecycle analytics.

![AI Code Reviewer — PR Review Workspace](public/assets/aistudio/AI_Code_Reviewer_Dashboard_4615da9c.png)

## Included Modules
1. **Dashboard** — Executive quality KPIs, 30-day score trend, issue severity distribution, and recent PR reviews.
2. **Pull Requests** — Searchable PR queue with status filters, score badges, and quick live review launcher.
3. **PR Review Details** — 4-tab review workspace (`AI Review`, `Files Changed`, `Commits`, `Checks`), 6-axis score breakdown, inline diff suggestions, and mandatory human confirmation for Approve / Request Changes.
4. **Issues & Findings** — Cross-repository findings explorer with severity/category/status triage and CSV export.
5. **Repositories** — Connected GitHub service repositories with per-repo quality thresholds and auto-review toggles.
6. **Review History** — Auditable ledger of past AI review runs with timing, score trends, and pagination.
7. **Analytics & Quality Reports** — Score trends, category distribution, top repositories, and report tabs (`Overview`, `Quality`, `Issues`, `Trends`).
8. **Team & Developers** — Role-based access control (`Admin`, `Lead Reviewer`, `Developer`, `Viewer`), member invitations, and audit trail.
9. **Integrations** — GitHub App signed webhook testing & delivery log plus honest connection status for GitLab, Bitbucket, Jenkins, Jira, and Slack.
10. **Settings** — General thresholds, review rules, AI model & live server health telemetry, notifications, and security/RBAC configuration.

## UI Previews

| Dashboard | Pull Requests | PR Review Details |
| :---: | :---: | :---: |
| ![Dashboard](public/assets/aistudio/01_dashboard_2d92cb4b.png) | ![Pull Requests](public/assets/aistudio/02_pull_requests_a1257e20.png) | ![PR Review Details](public/assets/aistudio/03_pr_review_details_19efda45.png) |

| Issues & Findings | Repositories | Analytics & Reports |
| :---: | :---: | :---: |
| ![Issues & Findings](public/assets/aistudio/04_issues_findings_f2eae438.png) | ![Repositories](public/assets/aistudio/05_repositories_8cbe463b.png) | ![Analytics & Reports](public/assets/aistudio/07_analytics_reports_83f8ff5d.png) |

## Quick Start
```bash
npm install
npm test
npm run dev
```
See `docs/DEPLOYMENT.md` for Docker, SQL Server schema migration, GitHub App setup, and production security checklist.
