

export const DOC_CHAPTERS = [
  {
    id: 'getting-started',
    number: '01',
    title: 'Quick Start & Platform Overview',
    readTimeMin: 3,
    tagline: 'Understand how Trayistats works in 60 seconds — from sign-in to your first read-only AI code audit.',
    targetPage: 'dashboard',
    targetLabel: 'Open Dashboard',
    sections: [
      {
        id: 'what-is-trayistats',
        title: 'How the Read-Only Review Platform Works',
        summary:
          'Trayistats combines deterministic local Babel AST & domain checks with two-pass AI verification to inspect pull requests and full repository branches without ever modifying your Git history.',
        bullets: [
          'Strict Read-Only Guarantee: GitHub integrations operate with HTTP GET/HEAD read-only policies and block mutating merge or push calls at the server boundary.',
          'Hybrid Static + AI Pipeline: Local AST parsers catch syntax complexity, missing timeouts, prototype hazards, and SQL/migration risks before AI even runs.',
          'Cross-Model Memory Capsule: File fingerprints (SHA) and past findings persist across scans so unchanged files cost zero LLM tokens on re-runs.',
          'Cloud + Local Persistence: Sign in with Google to sync rules, Brain memories, and review history to Firebase Firestore, or evaluate locally in seconds.',
        ],
        callout: {
          tone: 'safety',
          title: 'Zero Write Access Policy',
          body: 'Trayistats never auto-merges pull requests, pushes commits, or alters branch protections. Every suggested patch is strictly advisory for your engineering team to review and apply.',
        },
      },
      {
        id: 'first-review-workflow',
        title: 'Your First 4-Step Code Review',
        summary: 'Go from an empty workspace to a verified 8-axis PR audit and exportable developer report.',
        steps: [
          'Open Settings -> GitHub & Webhooks (or Repositories) and either connect your GitHub account via OAuth for private repos or paste any public owner/repo.',
          'Click + New Review in the top header (or paste a GitHub PR URL directly into the Dashboard quick-analyze bar).',
          'Watch the live Review Queue (top bar or bottom-left sidebar) process the PR through static AST checks, Pass 1 analysis, and Pass 2 verification.',
          'Open the completed PR to inspect side-by-side diffs, copy GitHub ```suggestion blocks, ask the Review Coach follow-up questions, or export a PDF/Markdown dossier.',
        ],
        quickLink: {
          label: 'Go to Dashboard',
          targetPage: 'dashboard',
        },
      },
      {
        id: 'workspace-roles',
        title: 'Workspace Roles & Access Levels (RBAC)',
        summary: 'Every workspace member operates under one of four role profiles controlling repository management and policy edits.',
        bullets: [
          'Admin: Full access — connect/disconnect repositories, configure webhooks, edit organization scoring weights, manage team roles, and clear caches.',
          'Tech Lead: Trigger PR/branch scans, teach Brain technology rules, approve/override findings, and coach developers.',
          'Reviewer: Inspect diffs, resolve or dismiss false positives, add review notes, and export audit reports.',
          'Developer: View assigned PR reviews, inspect code comparison lessons, explore files, and run interactive Review Coach Q&A.',
        ],
        quickLink: {
          label: 'View Team & Roles',
          targetPage: 'team',
        },
      },
    ],
  },
  {
    id: 'git-integration',
    number: '02',
    title: 'Git & GitHub Integration Guide',
    readTimeMin: 6,
    tagline: 'Connect public or private GitHub repositories, configure OAuth secrets, enable real-time PR webhooks, and schedule branch audits.',
    targetPage: 'integrations',
    targetLabel: 'Open GitHub & Webhooks',
    sections: [
      {
        id: 'public-repos-quick',
        title: 'Option A: Instant Analysis for Public GitHub Repositories (No OAuth Needed)',
        summary:
          'You can analyze any public GitHub repository or pull request immediately without creating a GitHub OAuth app.',
        steps: [
          'Open Settings -> GitHub & Webhooks (or Repositories) from the left sidebar.',
          'Enter any owner/repo (for example, vercel/next.js) or paste a full Pull Request URL into the live analyzer or + New Review modal.',
          'Click Fetch Branches or Analyze to load open PRs, browse source files in the VS Code Dark+ Explorer, or run a full branch health audit.',
        ],
        callout: {
          tone: 'info',
          title: 'Unauthenticated vs Authenticated Rate Limits',
          body: 'Public unauthenticated requests share GitHub’s 60 req/hr IP quota. Connecting GitHub OAuth unlocks your dedicated 5,000 req/hr quota plus ETag 304 caching.',
        },
      },
      {
        id: 'github-oauth-private',
        title: 'Option B: Connecting Private & Organization Repositories via GitHub OAuth',
        summary:
          'To browse and review private repositories or organization branches securely, register a GitHub OAuth App and connect your account.',
        steps: [
          'Open GitHub Developer Settings -> OAuth Apps (github.com/settings/developers) and click New OAuth App.',
          'In Trayistats -> Settings -> GitHub & Webhooks, copy the exact Authorization Callback URL displayed in the GitHub setup panel.',
          'Paste that callback URL into your GitHub OAuth App configuration and generate a Client ID and Client Secret.',
          'Add GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET to your server environment secrets (and restart the server if running self-hosted).',
          'Click Connect with GitHub (OAuth) in Settings -> GitHub & Webhooks or Repositories and authorize access. If an organization repo is missing, check GitHub -> Settings -> Applications -> Authorized OAuth Apps -> Grant organization access.',
        ],
        codeBlock: {
          label: 'Required Server Environment Variables (.env)',
          language: 'bash',
          code: [
            '# GitHub OAuth (enables private repos + 5,000 req/hr live quota)',
            'GITHUB_CLIENT_ID=Iv1.your_oauth_client_id',
            'GITHUB_CLIENT_SECRET=your_oauth_client_secret',
            '',
            '# Optional: HMAC SHA-256 signature verification for PR webhooks',
            'GITHUB_WEBHOOK_SECRET=your_random_32_byte_secret',
          ].join('\n'),
        },
        quickLink: {
          label: 'Open GitHub OAuth Setup',
          targetPage: 'integrations',
        },
      },
      {
        id: 'github-webhooks',
        title: 'Setting Up Real-Time Pull Request Webhooks',
        summary:
          'Automatically queue AI code reviews whenever developers open or synchronize a pull request on GitHub.',
        steps: [
          'Open your GitHub repository -> Settings -> Webhooks -> Add webhook.',
          'Set Payload URL to your app’s webhook endpoint: https://<your-app-domain>/api/v1/webhooks/github.',
          'Set Content type to application/json and enter the same secret stored in GITHUB_WEBHOOK_SECRET.',
          'Under "Which events would you like to trigger this webhook?", select Let me select individual events and check Pull requests and Pushes.',
          'Save the webhook, then return to Trayistats -> Settings -> GitHub & Webhooks and click Test Webhook to verify delivery logging and HMAC signature validation.',
        ],
        callout: {
          tone: 'tip',
          title: 'Replay Protection & Deduplication',
          body: 'Every webhook delivery is tracked by delivery ID in Settings -> GitHub & Webhooks -> Recent Webhook Deliveries. Duplicate redeliveries are safely marked duplicate_ignored without wasting AI quota.',
        },
      },
      {
        id: 'scheduled-branch-scans',
        title: 'Scheduled Branch Health Scans & Multi-Branch Compare',
        summary:
          'Keep main, staging, or release branches continuously healthy even when no new pull requests are opened.',
        steps: [
          'Go to Repositories, find a connected repository, and click Configure (gear icon).',
          'Choose a Scan Cadence (Off, Daily, or Weekly) and specify the target Scheduled Branch (for example, main or develop).',
          'Monitor upcoming and completed scheduled runs under Analytics -> Branch Health Monitor & Scheduled Scans.',
          'Use Pull Requests -> Compare Branches whenever you want an on-demand diff audit between any two branches (such as feature/auth vs main).',
        ],
        quickLink: {
          label: 'Manage Repositories & Schedules',
          targetPage: 'repositories',
        },
      },
    ],
  },
  {
    id: 'menus-reference',
    number: '03',
    title: 'Complete Menu & Navigation Reference',
    readTimeMin: 5,
    tagline: 'A page-by-page guide to every item in the left sidebar and top workspace bar.',
    sections: [
      {
        id: 'sidebar-menus',
        title: 'All Sidebar Menus Explained',
        summary:
          'Click any menu name or action button below to jump straight to that workspace view.',
        menuRows: [
          {
            menuName: 'Dashboard',
            targetPage: 'dashboard',
            purpose:
              'Executive home screen with live KPIs (Reviewed PRs, Open Issues, Avg Quality Score, Avg Review Time), quick PR URL analyzer, 30-day score trend chart, severity breakdown, and repository health summary.',
            keyActions: ['Paste PR URL for instant scan', 'Filter PRs by repo or status', 'Jump into flagged PR reviews'],
          },
          {
            menuName: 'Pull Requests',
            targetPage: 'pull-requests',
            purpose:
              'Unified queue for Active Pull Requests and chronological Review History across connected repositories, with quality score progression.',
            keyActions: ['Sync open PRs from GitHub', 'Switch Active PRs & Review History', 'Compare any two branches', 'Queue batch AI reviews'],
          },
          {
            menuName: 'Issues & Findings',
            targetPage: 'issues',
            purpose:
              'Cross-repository triage inbox aggregating every security, reliability, correctness, and architecture finding.',
            keyActions: ['Filter by severity, category, or repo', 'Resolve or mark false positive', 'Jump directly to finding line in PR diff'],
          },
          {
            menuName: 'Repositories',
            targetPage: 'repositories',
            purpose:
              'Connect GitHub accounts or public repos, browse branches, open the VS Code Dark+ Code Explorer, and run full-branch health audits.',
            keyActions: ['Fetch branches & browse files', 'Run Read-Only Branch Audit', 'Open Repo Health Report', 'Set Daily/Weekly scan cadence'],
          },
          {
            menuName: 'Brain',
            targetPage: 'brain',
            purpose:
              'Teach stack-specific rules (JavaScript, SQL, Node.js, React.js, plus custom stacks), apply post-scan Enhancement Tips, and manage Learned Memory & Anti-Contradiction Decisions.',
            keyActions: ['Teach rules with Bad vs Preferred code', 'Add custom technology stacks', 'Manage Learned Memory & Decision Ledger'],
          },
          {
            menuName: 'Analytics',
            targetPage: 'analytics',
            purpose:
              'Deep engineering telemetry: Quality Score Trend, Issues by Category, Security Trend, Risk Hotspots, Team Velocity, Repeated Finding Patterns, and Scheduled Branch Monitor.',
            keyActions: ['Switch 7d / 30d / 90d windows', 'Inspect transparent scoring formula', 'Spot recurring defect hotspots'],
          },
          {
            menuName: 'Team & Developers',
            targetPage: 'developers',
            purpose:
              'Combined engineering hub featuring Developer Language Mastery & AI Coaching Plans alongside Organization Members, RBAC roles, and Audit Activity Logs.',
            keyActions: ['Inspect language efficiency & coaching', 'Invite members & assign RBAC roles', 'Audit workspace activity log'],
          },
          {
            menuName: 'Settings',
            targetPage: 'settings',
            purpose:
              '6-tab workspace control center: General & Theme, GitHub & Webhooks, Review Rules & Policy Files, AI Model & Quota, Notifications & Slack, and Security & RBAC.',
            keyActions: ['Connect GitHub OAuth & test webhooks', 'Customize 8-axis quality thresholds & REVIEW_RULES.md', 'Switch DaisyUI theme', 'Configure Slack alerts'],
          },
          {
            menuName: 'Docs',
            targetPage: 'dashboard',
            purpose:
              'Searchable documentation center (this page) covering Git integration, every menu, Brain instruction authoring, scoring math, and security guarantees.',
            keyActions: ['Search any workflow or keyword', 'Copy config templates', 'Jump directly to live feature pages'],
          },
        ],
      },
      {
        id: 'topbar-controls',
        title: 'Top Header Bar & Keyboard Shortcuts',
        summary: 'The sticky top header gives instant visibility into live quotas, background workers, search, and theming from any page.',
        bullets: [
          'Global Search (Ctrl+K / Cmd+K): Instantly search repositories, PR numbers, titles, and finding file paths from anywhere.',
          'Queue 0/2 Pill: Shows active and queued review jobs (capped at 2 concurrent workers) and opens the live Review Queue Drawer.',
          'Quota & AI Pool Status: Displays real-time GitHub req/hr remaining, reset countdown, Gemini/OpenAI healthy key counts, and auto-failover switches.',
          'Theme Switcher: Switch instantly between Trayistats Light, Trayistats Dark, and curated DaisyUI themes (persisted across sessions).',
          'Profile & Role Switcher: Check Firebase Firestore cloud sync status, active GitHub login, or preview RBAC roles.',
        ],
      },
    ],
  },
  {
    id: 'pr-review-features',
    number: '04',
    title: 'PR Review Workspace, Diffs & Code Explorer',
    readTimeMin: 5,
    tagline: 'Master scan modes, side-by-side diffs, AI Review Coach, Decision Memory, and formal dossier exports.',
    targetPage: 'pull-requests',
    targetLabel: 'Open Pull Requests',
    sections: [
      {
        id: 'scan-modes',
        title: 'Choosing the Right Scan Mode: Smart Delta vs. Hard Analyze',
        summary:
          'Every PR supports three targeted audit strategies so you never waste tokens on unchanged files.',
        bullets: [
          'Smart Delta Re-Scan: Compares Git blob SHAs against the Cross-Model Memory Capsule and only submits changed hunks to AI, preserving prior findings on untouched files.',
          'Hard Analyze: Bypasses SHA caches, inspects the complete file windows across all rules, and rebuilds the repo memory baseline from scratch.',
          'Audit New Commits: Compares the previous reviewed HEAD SHA with the newest commit SHA, tags newly introduced vs pre-existing issues, and marks resolved issues as Verified Fixed.',
        ],
      },
      {
        id: 'pr-detail-tabs',
        title: 'Inside the 6 Pull Request Detail Tabs',
        summary: 'Click any PR to enter the deep review workspace with six specialized views plus Split View mode.',
        bullets: [
          'Findings Tab: Prioritized list of actionable issues with severity badges, confidence %, Change Origin tags, Old vs. New Code Comparison, and one-click GitHub suggestion copy.',
          'Architecture & Roadmap Tab: Circular dependency detection, layer violations, God files, blast radius impact, and prioritized remediation steps.',
          'Walkthrough & Tests Tab: Plain-English PR change summary, high-risk file highlights, breaking-change alerts, and AI-suggested unit tests.',
          'Files Changed Tab: Unified or Split Side-by-Side diff viewer with Prism syntax highlighting and inline finding annotations.',
          'Commits & Checks Tabs: Commit timeline with SHAs alongside local Babel AST, dependency audit, and domain check results.',
        ],
      },
      {
        id: 'coach-and-exports',
        title: 'Review Coach Chat, Decision Memory & Exports',
        summary:
          'Collaborate with the context-aware Review Coach, keep AI consistent across models, and export signed-off reports.',
        bullets: [
          'Review Coach Chat: Ask why a finding matters, request an alternative fix, or tell the coach to dismiss a false positive—the coach updates PR scores live and can suggest a permanent Learned Rule.',
          'Anti-Contradiction Decision Memory: Records when your team applies or rejects a recommendation so subsequent Gemini or OpenAI runs never re-suggest rejected advice.',
          'GitHub Comment & Patch Export: Copy a GitHub-ready ```suggestion markdown comment or unified git diff patch from any finding card.',
          'Developer PR Dossier & Repo Health PDF: Generate print-isolated PDF previews or download structured Markdown audit reports.',
        ],
      },
      {
        id: 'vscode-explorer',
        title: 'Using the VS Code Dark+ Repository Code Explorer',
        summary:
          'Inspect full source files across any branch without leaving the browser or cloning locally.',
        steps: [
          'Go to Repositories and click Browse Code on any connected repo (or select a branch first).',
          'Use the file tree search bar to filter files by exact filename or nested path tokens.',
          'Click any file to view Prism syntax-highlighted code with line numbers, file size, and highlighted findings mapped to lines.',
          'Copy deep links or inspect highlighted line ranges directly alongside Repo Health metrics.',
        ],
        quickLink: {
          label: 'Explore Repositories',
          targetPage: 'repositories',
        },
      },
    ],
  },
  {
    id: 'brain-and-rules',
    number: '05',
    title: 'Technology Brain & Custom Rules',
    readTimeMin: 4,
    tagline: 'Teach the AI your team’s exact conventions per tech stack and turn scan discoveries into permanent Brain rules.',
    targetPage: 'brain',
    targetLabel: 'Open Technology Brain',
    sections: [
      {
        id: 'how-brain-routing-works',
        title: 'How Technology Brain Auto-Routing Works',
        summary:
          'Instead of stuffing every rule into every prompt, Brain matches files to the right technology memory automatically.',
        bullets: [
          'Built-In Stacks: Ships ready with JavaScript, SQL, Node.js, and React.js memories pre-loaded with high-signal engineering guardrails.',
          'Smart File & Keyword Matching: For example, scanning userDao.ts or *.sql automatically activates SQL Brain rules (parameterized queries, SARGable predicates, transaction boundaries), while *.tsx activates React.js hook & render rules.',
          'Token Efficiency: Only active rules matching the PR’s detected technologies and layers are injected into the AI prompt context.',
        ],
        callout: {
          tone: 'tip',
          title: 'Example: Protecting DAO & Database Layers',
          body: 'Teach a Must Enforce rule in SQL Brain targeting DAO and Migration layers with pattern *Dao*, *.sql and include both a Bad Example (string concatenation) and Preferred Example (parameterized binding). Every future DAO PR checks it automatically.',
        },
      },
      {
        id: 'teaching-and-custom-tech',
        title: 'Teaching Rules, Adding Custom Stacks & Enhancement Tips',
        summary: 'Expand Brain manually anytime or apply AI-recommended improvements after scans.',
        steps: [
          'Open Brain from the sidebar and select a technology on the left rail (or click + Add Technology to register a new stack like Python, Go, GraphQL, or Terraform with custom file globs and keywords).',
          'Click + Teach Rule to define the title, priority (Must Enforce, High Priority, or Recommended), target layers, optional file pattern, instruction, and Bad vs. Preferred code snippets.',
          'After any PR or branch audit completes, check the Enhancement Tips tab (or the Brain Scan Insights panel inside PR details) for newly discovered stack patterns.',
          'Click Add to Brain on any useful tip to review or customize it and promote it into active memory in one click.',
        ],
        quickLink: {
          label: 'Open Brain Memory',
          targetPage: 'brain',
        },
      },
      {
        id: 'repo-policy-files',
        title: 'Combining Brain with .trayistats.yml & REVIEW_RULES.md',
        summary:
          'Layer repository-specific ignore paths, protected path escalations, and markdown team guidelines on top of Brain.',
        codeBlock: {
          label: 'Starter .trayistats.yml Policy Example',
          language: 'yaml',
          code: [
            'version: 1',
            'ignore:',
            '  - dist/**',
            '  - coverage/**',
            '  - "**/*.generated.ts"',
            'protected_paths:',
            '  - src/auth/**',
            '  - database/migrations/**',
            '  - backend/validators/**',
            'rules:',
            '  - id: require-timeout',
            '    severity: high',
            '    message: "All outbound fetch/HTTP calls must configure AbortSignal.timeout."',
          ].join('\n'),
        },
        quickLink: {
          label: 'Configure Rules in Settings',
          targetPage: 'settings',
        },
      },
    ],
  },
  {
    id: 'scoring-and-security',
    number: '06',
    title: '8-Axis Scoring, AI Key Pool & Security',
    readTimeMin: 4,
    tagline: 'Learn how quality scores are computed, how multi-key failover protects uptime, and how secrets stay server-side.',
    targetPage: 'settings',
    targetLabel: 'Open Settings',
    sections: [
      {
        id: 'eight-axis-scoring',
        title: 'Deterministic 8-Axis Quality Score (0–100)',
        summary:
          'Every pull request starts at 100 points and is scored deterministically across eight engineering axes rather than arbitrary LLM guesses.',
        bullets: [
          '8 Scored Axes: Security, Reliability & Fault Tolerance, Correctness, Modularity & Architecture, Scalability, Code Quality & Maintainability, Testing, and Observability.',
          'Severity Weighting: Open Critical, High, Medium, Low, and Informational findings deduct calibrated points—configurable in Settings -> Review Rules.',
          'Critical Blocker Cap: Unresolved critical security vulnerabilities cap the overall grade and trigger Merge Gate warnings until resolved.',
          'Merge Gate Policy: Checks Quality Score against your organization threshold (default 75) and Fail on High Severity setting.',
        ],
      },
      {
        id: 'ai-pool-and-queue',
        title: 'Max-2 Queue Workers & Multi-Key AI Failover Pool',
        summary:
          'Reviews execute asynchronously inside a rate-aware queue with automatic multi-provider key rotation.',
        bullets: [
          'Max-2 Concurrent Queue: Limits parallel review jobs to at most 2 active workers so large PR bursts never exhaust GitHub or LLM API limits.',
          'Up to 10 Gemini + 10 OpenAI Keys: Configure multiple prioritized keys on the backend; if any slot hits HTTP 429 or 503, the key is placed on timed cooldown and traffic seamlessly fails over to the next healthy key.',
          'Server-Side Execution Only: All AI SDK calls, prompt sanitization, and key selection happen exclusively on the Node/Express backend—never in browser code.',
        ],
      },
      {
        id: 'security-controls',
        title: 'Prompt-Injection Defense & Data Privacy',
        summary:
          'Untrusted code from public or forked PRs is treated as untrusted input before reaching any AI model.',
        bullets: [
          'Prompt-Injection Sanitization: Diffs and file comments are scrubbed for hidden instruction overrides before prompt assembly.',
          'Secret Redaction Guard: Dependency and static analyzers flag accidental API keys, private tokens, or hardcoded credentials immediately.',
          'HMAC Webhook Validation: Enforce X-Hub-Signature-256 verification in Settings -> Security so spoofed webhook payloads are rejected.',
        ],
        quickLink: {
          label: 'Review Security Settings',
          targetPage: 'settings',
        },
      },
    ],
  },
];

export function filterDocChapters(
  chapters,
  category,
  query,
) {
  const q = query.trim().toLowerCase();
  const categoryFiltered =
    category === 'all' ? chapters : chapters.filter((ch) => ch.id === category);

  if (!q) {
    return [...categoryFiltered];
  }

  const matched = [];
  for (const chapter of categoryFiltered) {
    const chapterMatches =
      chapter.title.toLowerCase().includes(q) || chapter.tagline.toLowerCase().includes(q);

    const matchingSections = chapter.sections.filter((sec) => {
      if (chapterMatches) return true;
      if (sec.title.toLowerCase().includes(q) || sec.summary.toLowerCase().includes(q)) return true;
      if (sec.steps?.some((s) => s.toLowerCase().includes(q))) return true;
      if (sec.bullets?.some((b) => b.toLowerCase().includes(q))) return true;
      if (
        sec.callout &&
        (sec.callout.title.toLowerCase().includes(q) || sec.callout.body.toLowerCase().includes(q))
      ) {
        return true;
      }
      if (
        sec.codeBlock &&
        (sec.codeBlock.label.toLowerCase().includes(q) ||
          sec.codeBlock.code.toLowerCase().includes(q))
      ) {
        return true;
      }
      if (
        sec.menuRows?.some(
          (row) =>
            row.menuName.toLowerCase().includes(q) ||
            row.purpose.toLowerCase().includes(q) ||
            row.keyActions.some((a) => a.toLowerCase().includes(q)),
        )
      ) {
        return true;
      }
      return false;
    });

    if (matchingSections.length > 0) {
      matched.push({
        ...chapter,
        sections: matchingSections,
      });
    }
  }

  return matched;
}

export function countMatchingSections(chapters) {
  return chapters.reduce((sum, ch) => sum + ch.sections.length, 0);
}
