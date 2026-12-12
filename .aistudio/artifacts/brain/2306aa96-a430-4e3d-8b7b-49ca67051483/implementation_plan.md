# Repo-Grouped PR Management, Branch Health Switching & Adaptive AI Review Coaching

This upgrade turns AI Code Reviewer into a manager-ready, self-adapting code review hub: Pull Requests are grouped cleanly under each repository with developer and merge-branch visibility, every repository supports instant branch-level health inspection and scanning, code reviews highlight exact lines to improve with copyable replacements, and an interactive AI Review Coach lets you challenge mistaken findings and permanently teach Gemini your engineering approach.

---

## User Review & Critical Decisions

> [!IMPORTANT]
> Your four workflow choices from our discussion are locked in below. Review the plan and approve when ready, or reply with any adjustments before implementation begins.

- **Confirmed Decision 1 — Dashboard PR Organization**: Pull Requests on the Dashboard are **grouped under each repository name**, displaying the **developer name**, **source branch → target merge branch**, quality score, status, and direct review actions.
- **Confirmed Decision 2 — Repository Branch Switching**: Switching branches on a repository card immediately displays that branch's **saved health snapshot** (score, findings, last scanned time) and provides a one-click **Scan Branch** button to trigger a live analysis on demand.
- **Confirmed Decision 3 — Learned AI Rule Scope**: Whenever you teach the AI your preferred pattern, you choose per rule whether it applies to **All repositories (Global)** or **Only this repository (Repo-specific)**, and you can edit, toggle, re-scope, or delete rules anytime.
- **Confirmed Decision 4 — Immediate Chat Correction Behavior**: When you tell the AI in chat that a flagged finding is intentional per your approach, it immediately **dismisses the finding**, **recalculates the PR quality score**, and presents an editable **Save Learned Rule** card so the model remembers your decision for future reviews.
- **Recommended Default — Critical Safety Guardrail**: Learned preferences are always honored by Gemini for architecture, conventions, naming, framework patterns, and accepted helpers, while high-confidence critical secret leaks (exposed private keys or tokens) still emit a brief verification reminder unless explicitly scoped to a specific safe wrapper.

---

## 1. Overview & Core Concept

- **What It Does**:
  1. **Repo-Grouped Pull Request Command Center (Dashboard)**: Every open or analyzed pull request raised by any developer appears inside its parent repository group, showing at a glance who opened it, which branch is being merged into which target branch (`feature/auth → main`), its health score, and one-click actions to run or inspect the AI review.
  2. **Repository Health & Live Branch Switcher (Repositories)**: Every connected GitHub repository displays a clear health badge (**Healthy**, **Needs Attention**, **At Risk**, or **Unscanned**), an inline branch dropdown populated from live GitHub branches, instant saved health recall per branch, and one-click **Scan Branch** execution.
  3. **Actionable "Where to Improve" Code Showcase (PR Review Details)**: After analysis, a dedicated improvement summary highlights the exact files, line numbers, current code snippets, and suggested improved replacements side-by-side with copy-ready fixes, plus a direct **Challenge / Teach AI** action on every finding.
  4. **Interactive AI Review Coach & Adaptive Playbook Memory**: A conversational coaching drawer lets you discuss any PR or challenge any individual finding (*"According to me this is right — we intentionally use this pattern"*). Gemini responds in context, immediately dismisses the false positive, updates the PR score, and offers a one-click **Save Learned Rule** card (Global or Repo-specific) that shapes every subsequent review.
- **Target Audience / Persona**: Engineering leads, senior developers, and solo founders managing multiple active GitHub repositories who want crisp visibility across developer PRs and an AI reviewer that learns their real codebase conventions instead of repeating noisy false positives.
- **Key Value**: Cuts triage time across multi-repo teams, eliminates branch blind spots, makes every AI critique immediately actionable at the code level, and turns reviewer disagreements into permanent AI accuracy gains.

---

## 2. User Experience & Visual Design

### Key User Flows

1. **Dashboard — Multi-Repo PR Oversight**:
   - The user opens the Dashboard and clicks **Sync GitHub PRs** (or sees already synced PRs).
   - Below the compact top KPI strip, Pull Requests are organized into **collapsible Repository Groups** (`owner/repo`), each header displaying repo health grade, average score, active PR count, and quick **Sync / Scan** controls.
   - Inside each repository group, compact high-density rows list every PR with: **PR # & Title**, **Developer Avatar + Name**, **Merge Flow (`headBranch → baseBranch`)**, **Quality Score**, **Review Status**, and an immediate **Analyze PR** or **View Review** CTA.
   - Live filter bar lets managers filter instantly by repository, developer, branch, or review status.
   - *Empty state*: Guides the user to connect GitHub or click **Sync GitHub PRs** when no PRs exist yet.

2. **Repositories — Branch Health Switching & On-Demand Scanning**:
   - Each repository card features a prominent **Health Status** indicator (`Healthy` ≥ 85, `Needs Attention` 65–84, `At Risk` < 65, or `Not Scanned`) alongside its numeric score.
   - A clean **Branch Selector** dropdown sits directly on the card. Opening it fetches live GitHub branches for that repository (cached per session with a refresh option).
   - Selecting any branch (e.g., `develop`, `release/v2`, `feature/payments`) immediately swaps the card's health strip to show that branch's **saved health snapshot** (score, open findings, last scanned timestamp) or an uncluttered *"Not scanned yet"* prompt.
   - Clicking **Scan Branch** runs static + Gemini analysis on that selected branch, updates and saves the branch's health snapshot, and links directly to the resulting review report.

3. **PR Review Details — Exact Code Improvements**:
   - At the top of the review breakdown, a focused **"Where to Improve"** summary panel indexes every finding that has a concrete code suggestion: exact `file:line`, concise explanation of what to change, red/green `Before → After` code diff block, and one-click **Copy Fix**.
   - Every finding card also includes a **Challenge / Teach AI** button next to **Mark Resolved** and **False Positive** so reviewers can immediately dispute a suggestion without leaving context.

4. **AI Review Coach Chat — Correct, Recalculate & Train**:
   - Clicking **Ask / Teach AI** (page header) or **Challenge / Teach AI** (on a specific finding) opens the docked **AI Review Coach** panel on the right without obscuring the code findings.
   - When opened from a finding, the chat automatically attaches that finding's file, line, snippet, and reasoning as context.
   - The user explains their approach in plain English (e.g., *"This raw helper is our internal parameterized wrapper; we always use it here, don't flag it"*).
   - The AI acknowledges the approach and immediately applies the agreed outcome:
     - **Marks the disputed finding as Dismissed (Accepted / False Positive)** and **recalculates the PR quality score** in real time (with a visible score delta like `72 → 86` and an **Undo** option if needed).
     - Renders an inline **Save Learned Rule** confirmation card pre-filled with a clean, distilled rule instruction, an editable text box, and a two-option scope toggle (**All Repositories** vs **Only `owner/repo`**).
   - Clicking **Save Rule** stores the rule in **AI Memory** and surfaces a confirmation toast; all future reviews automatically include active matching rules.
   - Users can manage all learned rules anytime inside **Settings → AI Memory & Learned Rules** (toggle active/paused, switch Global ↔ Repo-specific, edit wording, or delete).

### Visual Identity & Theme

- **Aesthetic Direction**: Crisp, utilitarian developer SaaS workspace with single-elevation flat surfaces, tight information density, and zero decorative clutter.
- **Color Palette & Mood**: Consistent with the existing zero-purple light workspace theme:
  - Neutral canvas & surfaces: Cool Slate background (`#F8FAFC`), crisp white panels (`#FFFFFF`), 1px structural borders (`#E2E8F0`), deep slate ink (`#0F172A` / `#475569`).
  - Primary interactive accent: Royal Blue (`#2563EB`) for primary CTAs, active tabs, and branch scan triggers.
  - Strict semantic status tones: Emerald (`#059669`) for Healthy / Resolved / Improved code lines, Amber (`#D97706`) for Needs Attention / Medium findings, Crimson (`#DC2626`) for At Risk / Critical findings / Removed code lines.
- **Typography & Hierarchy**:
  - Display & navigation: `Plus Jakarta Sans` (semi-bold/bold headers with tight tracking).
  - Dense UI copy: Clean sans at `12px`–`14px` for effortless table and card scanning.
  - Code, branches, file paths & scores: `JetBrains Mono` with strict `tabular-nums` on every quality score, finding count, PR number, and timestamp to eliminate horizontal jitter.
- **Component Styling & Layout**:
  - Single-elevation cards (`1px` borders, no nested shadow sandwiches).
  - Compact data rows (`40px`–`48px`) in repo-grouped PR lists with clean column alignment (left-aligned text, right-aligned scores/actions).
  - Zero-pill metadata discipline: developer names, branch arrows (`feat/oauth → main`), timestamps, and rule scopes render as clean inline text with subtle dividers (`·` / `→`) rather than pill clutter; solid/bordered surfaces are reserved strictly for real interactive buttons, selectors, and status indicators.

### Interactive Feedback & Motion

- Smooth accordion expand/collapse on repository PR groups and slide-in transition for the AI Review Coach drawer.
- Inline loading states on branch dropdown fetch, **Scan Branch** button spinners, and AI Coach typing indicators with zero layout shift.
- Instant visual feedback when a finding is dismissed in chat: live score recalculation badge, status update on the finding card, and a non-blocking toast confirming rule creation or score updates.

---

## 3. Key Product Decisions & Trade-Offs

- **Decision 1 — Structured AI Coach Output for Reliable Actions**
  - *Chosen Approach*: The server-side AI Review Coach calls Gemini (`gemini-4-hydrogen`) with a strict structured JSON response schema that returns both the natural-language explanation and explicit machine-actionable fields (`shouldDismissFinding`, `findingIdToDismiss`, `suggestedRule` with title, instruction, category, and recommended scope).
  - *Why*: Guarantees deterministic UI updates — dismissing the exact disputed finding, recalculating the PR score accurately, and pre-populating an editable **Save Learned Rule** card — instead of fragile free-text parsing.
  - *Alternatives Considered*: Free-form markdown chat with manual dismiss buttons only (slower workflow and misses the user's request for immediate score recalculation and guided training).

- **Decision 2 — Real-Time Prompt Injection + Transparent Rule Memory ("In-Context Adaptation")**
  - *Chosen Approach*: Teach the model via a curated, versioned **Learned Rules Memory** (Global + Repo-specific) injected into every Gemini analysis prompt alongside `REVIEW_RULES.md`, plus a clear management UI in Settings.
  - *Why*: Applies instantaneously to the very next PR or branch scan with zero training wait time, stays 100% inspectable/editable/reversible by the user, and works reliably across all connected repositories without external fine-tuning infrastructure.
  - *Alternatives Considered*: Offline model fine-tuning (slow, opaque, costly, and impossible to undo individual rules cleanly).

- **Decision 3 — Lazy Branch Loading & Cached Per-Branch Health Snapshots**
  - *Chosen Approach*: Fetch a repository's live GitHub branches only when the user opens or refreshes its branch selector, and persist each scanned branch's health snapshot (`score`, `grade`, `openFindings`, `lastScannedAt`, `reviewPrId`) locally alongside synced review history.
  - *Why*: Prevents GitHub API rate-limit exhaustion when a user has dozens of connected repositories while still delivering instant branch-health recall and accurate live scanning on click.
  - *Alternatives Considered*: Auto-scanning every branch of every repo on page load (would rapidly exhaust GitHub and Gemini quotas and slow down page rendering).

- **Decision 4 — Persistence Strategy (Local-First Memory + Firestore Sync)**
  - *Chosen Approach*: Store **Learned Rules**, **Branch Health Snapshots**, and **PR Chat Threads** in persistent browser storage so training and branch health work immediately whether or not Firebase Auth is signed in, while continuing to synchronize PRs, recalculated quality scores, dismissed finding statuses, and audit logs to Firestore when authenticated.
  - *Why*: Respects the existing strict Firestore security schema with zero breaking rule regressions while ensuring instant durability across page reloads.

---

## 4. Technical Architecture & Data Strategy *(Technical Reference)*

### Architecture & Component Diagram

```text
┌─────────────────────────────────────────────────────────────────────────────┐
│                        AI Code Reviewer Web Client                          │
│                                                                             │
│  ┌───────────────────────────────────────────────────────────────────────┐  │
│  │                       Workspace State & Stores                        │  │
│  │  • Connected Repos & Live PRs          • Branch Health Cache (by key) │  │
│  │  • Learned AI Rules (Global + Repo)    • PR Coach Chat Threads        │  │
│  │  • Active Score Recalculator           • Firestore + Local Storage    │  │
│  └───────────────┬──────────────────────┬────────────────────┬───────────┘  │
│                  │                      │                    │              │
│     ┌────────────▼───────────┐ ┌────────▼─────────┐ ┌────────▼───────────┐  │
│     │     Dashboard View     │ │ Repositories View│ │  PR Review Details │  │
│     │  • KPI Summary Strip   │ │  • Health Grade  │ │  • Where to Improve│  │
│     │  • Repo-Grouped PRs    │ │  • Branch Picker │ │    Code Diff Panel │  │
│     │    (Dev + Src → Base)  │ │  • Saved Branch  │ │  • Finding Cards   │  │
│     │  • Repo/Dev/Status     │ │    Health Strip  │ │    + Challenge AI  │  │
│     │    Live Filters        │ │  • Scan Branch   │ │  • AI Review Coach │  │
│     └────────────────────────┘ └──────────────────┘ │    Chat Drawer     │  │
│                                                     └────────┬───────────┘  │
│                                                              │              │
│     ┌────────────────────────────────────────────────────────▼───────────┐  │
│     │                Settings → AI Memory & Learned Rules                │  │
│     │  • Toggle Active/Paused  • Global ↔ Repo Scope  • Edit / Delete    │  │
│     └────────────────────────────────────────────────────────────────────┘  │
└───────────────────────────────────────┬─────────────────────────────────────┘
                                        │ JSON REST (HttpOnly GitHub Cookie)
┌───────────────────────────────────────▼─────────────────────────────────────┐
│                          Express Backend Proxy                              │
│                                                                             │
│  ┌──────────────────────┐  ┌──────────────────────┐  ┌───────────────────┐  │
│  │  GitHub Live Routes  │  │   Analysis Pipeline  │  │  AI Coach Route   │  │
│  │  • Sync PRs (Dev +   │  │  • Static Analyzer   │  │  • Contextual PR  │  │
│  │    Head/Base Branch) │  │  • Merge Active      │  │    & Finding Chat │  │
│  │  • Fetch Repo Refs   │  │    Global + Repo     │  │  • Structured     │  │
│  │    (Live Branches)   │  │    Learned Rules     │  │    Dismiss + Rule │  │
│  │  • Scan Any Branch   │  │  • Gemini Code Audit │  │    Recommendation │  │
│  └──────────┬───────────┘  └──────────┬───────────┘  └─────────┬─────────┘  │
│             │                         │                        │            │
│             ▼                         ▼                        ▼            │
│       GitHub REST API        Gemini API (@google/genai · gemini-4-hydrogen) │
└─────────────────────────────────────────────────────────────────────────────┘
```

### Data Model & State

- **LearnedRule**: `{ id, title, instruction, scope: 'global' | 'repo', repoFullName?, category, enabled, sourceFindingTitle?, createdAt, updatedAt }`
- **BranchHealthSnapshot**: Keyed by `repoFullName::branchName`, storing `{ repoFullName, branchName, qualityScore, healthGrade: 'healthy' | 'attention' | 'at_risk', openFindingsCount, criticalCount, lastScannedAt, lastReviewPrId }`
- **ReviewChatMessage**: `{ id, prId, role: 'user' | 'assistant', content, targetFindingId?, dismissedFindingId?, scoreDelta?: { before, after }, suggestedRule?: { title, instruction, scopeSuggestion, repoFullName?, category, savedRuleId? }, createdAt }`
- **PullRequest (Extended Metadata)**: Already captures `repoName`, `repoFullName`, `authorName`, `sourceBranch`, `targetBranch`, `qualityScore`, `status`, and `findings`; Dashboard groups these deterministically by normalized repository name so every developer's PR appears under its repository heading.

### Interactive Component & State Mapping

| Interactive Area | User Action | State & Backend Mutation | UI Result |
| :--- | :--- | :--- | :--- |
| **Dashboard Repo Groups** | Filter by repo, developer, or status; expand/collapse repo group; click **Analyze PR** or **View Review** | Filters live PR array grouped by `repoFullName`; **Analyze PR** sends active matching Learned Rules to GitHub PR analysis endpoint and updates PR + repo health | Groups update immediately with developer name, `source → target` branch flow, updated score, and navigation to review details |
| **Repo Card Branch Switcher** | Open branch dropdown; pick another branch; click **Scan Branch** | Lazy-fetches live branches via GitHub refs endpoint; reads cached `BranchHealthSnapshot` for selected branch; **Scan Branch** runs live branch analysis with active Learned Rules and saves updated snapshot | Card immediately shows selected branch's saved health (or "Not scanned yet"), transitions smoothly during scan, and persists updated branch score |
| **Where to Improve Panel** | Expand code diff, click **Copy Fix**, or click **Challenge / Teach AI** | Copies `suggestedFixAfter` to clipboard; opens AI Review Coach pre-anchored to that finding's ID, file, line, and code context | Instant copied confirmation or slide-over coach ready to discuss that exact finding |
| **AI Review Coach Chat** | Send correction explaining developer's approach; optionally edit rule & choose scope; click **Save Rule** | Calls server-side structured Gemini Coach endpoint; when AI agrees finding is mistaken, marks finding `false_positive`, recalculates PR + repo quality scores, and persists chat + rule into Learned Rules store | Finding updates to Dismissed immediately, PR score animates to recalculated value, and rule becomes active for all future scans |
| **Settings → AI Memory** | Toggle rule on/off, switch Global ↔ Repo-specific, edit rule instruction, or delete rule | Updates Learned Rules state and local persistence, writing an audit log entry | Active rule count updates immediately; disabled/deleted rules are excluded from subsequent Gemini analyses |

### Key Sequences & Integrations

1. **Adaptive Review Injection Pipeline**:
   - Before every analysis call (PR analysis, Branch scan, Branch diff compare, or Manual Playground review), the client filters active `LearnedRule` entries matching `scope === 'global' || (scope === 'repo' && repoFullName === targetRepo)` and sends them alongside `REVIEW_RULES.md`.
   - The server formats these into a dedicated, sanitized `LEARNED TEAM PREFERENCES & ACCEPTED PATTERNS` instruction block for `gemini-4-hydrogen` (`@google/genai`, server-side only, `ThinkingLevel.MEDIUM`), instructing Gemini to respect accepted patterns, skip previously taught false positives, and return concrete `suggestedFixBefore` / `suggestedFixAfter` code blocks for every real improvement opportunity.
2. **Structured Coaching Loop**:
   - The server-side AI Coach route validates the conversation history, active PR summary, findings list, and optional focused finding, then requests a typed JSON payload from `gemini-4-hydrogen` (`ThinkingLevel.LOW` for snappy conversational latency).
   - If the user justifies their implementation as intentional, the response flags `shouldDismissFinding: true` with `findingIdToDismiss` and distills a crisp, reusable `suggestedRule` so the client immediately dismisses the finding, recalculates the score, and lets the user save the rule with one click.
