# Trayistats Code Reviewer — Product Landing Page Redesign

Transform the public entry experience into an engaging, full-featured product showcase website that demonstrates Trayistats Code Reviewer's complete capabilities through bespoke studio infographic visuals, live interactive code experiences, expressive typography, and coordinated Framer Motion + GSAP motion choreography—accessible both to new visitors and to logged-in users via a dedicated Product Tour view.

---

## User Review & Critical Decisions

> [!IMPORTANT]
> All core visual, typographic, interactive, and access choices from our discussion are locked in below. Review the blueprint and click **Proceed** to begin generating the new studio illustrations and building the product landing page.

- **Confirmed Visual Tone**: Hybrid architectural design—crisp editorial light hero and narrative sections alternating with high-contrast obsidian dark code and telemetry showcase bands.
- **Confirmed Typography**: Google Fonts pairing of **Space Grotesk** (display headings), **Plus Jakarta Sans** (body prose), and **JetBrains Mono** (code blocks, diffs, and tabular metrics).
- **Confirmed Interactive Components (All 5 Included)**:
  1. Interactive Live Code Audit Sandbox (click highlighted bugs to preview verified before/after fixes)
  2. Interactive 2-Pass Pipeline & Architecture Infographic (clickable stage walkthrough with custom studio visuals)
  3. Live VS Code Dark+ Repo Explorer Preview Widget (clickable multi-file tree with full syntax coloring)
  4. Animated 8-Axis Quality Score Simulator (interactive sliders updating live deterministic score & merge guidance)
  5. Read-Only Safety vs. Auto-Merge Bots Comparison Matrix (interactive filterable comparison view)
- **Confirmed Entry & Access**: Replaces the current public entry experience for signed-out visitors **and** adds a one-click **Product Tour** access point inside the authenticated workspace so logged-in users can explore or demo the product site anytime and jump straight back to their dashboard.

---

## 1. Overview & Core Concept

- **What It Does**: Presents Trayistats Code Reviewer like a flagship engineering product website rather than a simple login gate. Visitors immediately see what the platform checks, interact directly with realistic code fixes, explore the two-pass architecture, test the 8-axis quality scoring formula, inspect syntax-highlighted repository files, and verify the strict read-only safety guarantee before signing in with Google or GitHub.
- **Target Audience / Persona**: Engineering leads, staff engineers, DevOps/platform owners, and individual developers evaluating an AI + static AST code review tool for GitHub pull requests and repository audits.
- **Key Value**: Builds immediate technical trust through hands-on proof—letting engineers click real diffs, test deterministic scoring, and experience the VS Code Dark+ inspector before connecting a single repository.

---

## 2. User Experience & Visual Design

### Key User Flows
1. **First-Time Visitor Arrival**: Lands on a crisp, spacious light hero with a balanced 2-column layout—clear editorial headline, direct Google & GitHub sign-in buttons, and an interactive parallax hero showcase with a live verified SQL fix preview.
2. **Hands-On Exploration Down the Page**: Scrolls seamlessly across alternating light and dark architectural bands, interacting with all five live product widgets (Sandbox → 2-Pass Infographic → VS Code Explorer Preview → 8-Axis Score Simulator → Read-Only Comparison Matrix).
3. **Zero-Friction Conversion**: Clicking any sign-in action opens the existing real Google (Firebase Auth) or GitHub OAuth flow seamlessly, or lets visitors jump smoothly to the interactive sandbox first via the top navigation anchors.
4. **Signed-In Product Tour Flow**: Authenticated users can click **Product Tour** in the workspace sidebar to open the full product site at any time; the top bar automatically adapts its single primary CTA to **Open Workspace** so they can return in one click.

### Visual Identity & Theme
- **Aesthetic Direction**: Architectural developer-product showcase combining editorial precision (inspired by high-craft developer tools) with deep obsidian workbench bands for code, infographics, and telemetry.
- **Color Palette & Mood (60-30-10 Discipline)**:
  - *Light Canvas Bands (60%)*: Crisp off-white `--background` (`#F8FAFC`) and pure white `--surface` (`#FFFFFF`) with cool hairline borders (`#E2E8F0`) and deep slate ink (`#0F172A`).
  - *Dark Workbench Bands (Contrast Rhythm)*: Deep obsidian slate (`#0B1120` / `#0F172A`), elevated carbon panels (`#131C31`), subtle hairline dividers (`rgba(255,255,255,0.08)`), and optically compensated crisp white/cool-gray typography.
  - *Focused Accent Budget (10%)*: Cobalt blue `--primary` (`#2563EB`) for active indicators, interactive handles, and focus states; emerald (`#059669`) strictly paired with text labels for verified fixes and safe read-only states; crimson/amber strictly for live code bug annotations.
- **Typography & Hierarchy (2+1 Google Font Rule)**:
  - *Display Headings*: **Space Grotesk** (weights `500`, `600`, `700`), tight tracking (`-0.025em`), balanced line wrapping (`text-wrap: balance`), hero scale `clamp(2.5rem, 4.2vw, 3.85rem)`.
  - *Body Copy*: **Plus Jakarta Sans** (weights `400`, `500`, `600`), 15–16px comfortable measure (`65ch`), generous line height (`1.6`).
  - *Code & Quantitative Data*: **JetBrains Mono** with `tabular-nums` across scores, line numbers, diffs, and slider readouts.
- **Top Bar Contract & Anti-Slop Discipline**:
  - Strict 3-zone single-row header: single-line `Trayistats` wordmark — 5 concise anchor links (`Sandbox`, `Pipeline`, `Explorer`, `Scoring`, `Safety`) — 1 primary CTA button (`Sign In` when signed out, `Open Workspace` when signed in).
  - Unboxed typographic metadata with clean `·` separators (no pill-badge sandwiches), natural editorial numbering (`01.`, `02.`) with zero mechanical `//` prefixes, zero decorative pulsing dots, and zero thick left accent borders.

### Visual Assets & Bespoke Infographic Artwork
To deliver rich product storytelling alongside the 4 existing studio illustrations, we will generate **4 new custom studio & infographic images** in a single coordinated batch:
1. **Two-Pass Verification Infographic (`16:9`)**: Dark-studio technical cutaway showing raw code diffs passing through dual architectural inspection lenses into clean verified patches.
2. **AST & Dependency Graph Visual (`16:9`)**: Isometric glass-and-slate architectural diagram illustrating cross-file module imports and cycle isolation.
3. **Workbench Code Inspector Visual (`16:9`)**: Minimalist dark architectural hardware-inspired visual framing the VS Code Dark+ exploration experience.
4. **Read-Only Vault Shield (`4:3`)**: Tactile brushed aluminum and optical glass security emblem reinforcing strict zero-write repository protection.

Every image renders inside a resilient fallback frame (`referrerPolicy="no-referrer"`, smooth load fade, styled gradient + vector fallback on failure).

### Interactive Feedback & Motion Choreography (Framer Motion + GSAP)
- **GSAP + ScrollTrigger**:
  - Top-of-page slim scroll-progress hairline driven smoothly by scroll position.
  - Subtle scrubbed parallax depth (`transform` only) on hero visuals and dark band architectural artwork.
  - Scroll-triggered section reveals (`once: true`, `clearProps: 'transform,opacity'`) so content is immediately accessible and never traps fixed overlays.
  - Smooth numeric count-ups when quality scores change in the Sandbox and 8-Axis Simulator.
- **Framer Motion (`motion/react`)**:
  - Shared-element `layoutId` sliding highlights across interactive tabs (Sandbox scenarios, Pipeline stages, Repo Explorer file tabs, Comparison filters).
  - Fast `<= 220ms` `AnimatePresence` transitions when toggling between Buggy Code and Verified Fix diffs.
  - Tactile hover micro-lifts on capability cards and interactive nodes, wrapped globally in `MotionConfig reducedMotion="user"`.

---

## 3. Key Product Decisions & Trade-Offs

- **Decision 1: Hybrid Light/Dark Band Alternation vs. Single-Theme Page**
  - *Chosen Approach*: Light editorial hero, capabilities overview, and final CTA paired with dark obsidian bands for the Live Code Sandbox, 2-Pass Architecture Infographic, and VS Code Dark+ Explorer Preview.
  - *Why*: Code syntax highlighting and technical infographics shine on high-contrast dark surfaces, while editorial headlines and sign-in actions feel airy, trustworthy, and readable on crisp light canvas—creating clear visual rhythm across a long product showcase.
  - *Alternatives Considered*: All-dark studio theme (feels heavier for enterprise evaluators) or all-light page (reduces contrast for dark VS Code syntax demos).

- **Decision 2: Real PrismJS Highlighting & Pure Scoring Engine in Landing Widgets**
  - *Chosen Approach*: Power the Live Sandbox and VS Code Explorer preview with the app's existing PrismJS Dark+ highlighter, and drive the 8-Axis Quality Score Simulator with a decoupled pure TypeScript calculation module verified by unit tests.
  - *Why*: Visitors experience the exact syntax colors and deterministic scoring behavior they get inside the real workspace—no fake screenshots or static mock boxes.
  - *Alternatives Considered*: Static SVG/image mockups of code (far less engaging and doesn't prove real product quality).

- **Decision 3: Dual Public + Signed-In Product Tour Access**
  - *Chosen Approach*: Keep the redesigned landing page as the default unauthenticated view and add a lightweight workspace route/overlay toggle (**Product Tour**) in the sidebar so logged-in users can view or present the full product site without signing out.
  - *Why*: Preserves zero-friction onboarding for visitors while letting existing users demo the product's full capabilities to teammates anytime.
  - *Alternatives Considered*: Hiding the landing page completely after login (forces users to sign out just to preview or share the showcase).

---

## 4. Technical Architecture & Data Strategy *(Technical Reference)*

### Architecture & Component Diagram
```text
┌──────────────────────────────────────────────────────────────────────────┐
│                         App Shell & Route Layer                          │
│   Signed-Out Default  ──▶  Product Landing Page  ◀──  "Product Tour"     │
│   (Sign In / OAuth)                                   (Signed-In Nav)    │
└───────────────────────────────────┬──────────────────────────────────────┘
                                    │
                                    ▼
┌──────────────────────────────────────────────────────────────────────────┐
│                     Product Landing Page Orchestrator                    │
│   • 3-Zone Sticky Top Bar + GSAP Scroll-Progress Hairline                │
│   • Hybrid Light/Dark Section Rhythm + Auth Modal / Direct OAuth Hooks   │
├──────────────────────────────────────────────────────────────────────────┤
│  Band 1 (Light) : Editorial Hero + GSAP Parallax Art + Live Diff Card    │
│  Band 2 (Dark)  : Interactive Live Code Audit Sandbox (PrismJS Dark+)    │
│  Band 3 (Light) : Interactive 2-Pass Pipeline & Studio Infographic       │
│  Band 4 (Dark)  : Live VS Code Dark+ Repo Explorer Preview Widget        │
│  Band 5 (Light) : Animated 8-Axis Quality Score Simulator (Pure Engine)  │
│  Band 6 (Light) : Asymmetric Capabilities Bento + Studio Visuals         │
│  Band 7 (Dark)  : Read-Only Safety vs. Auto-Merge Bots Comparison Matrix │
│  Band 8 (Light) : Conversion Banner (Google / GitHub) + Quiet Footer     │
└──────────────────┬───────────────────────────────────┬───────────────────┘
                   │                                   │
                   ▼                                   ▼
┌──────────────────────────────────────┐ ┌─────────────────────────────────┐
│    Pure Client Showcase Engines      │ │   Existing Auth & Visual Core   │
│  • 8-Axis Deterministic Score Model  │ │  • Firebase Google Sign-In      │
│  • Sandbox Scenario & Diff Presets   │ │  • GitHub OAuth Popup Flow      │
│  • Explorer Sample Files + PrismJS   │ │  • Studio Image Registry + Art  │
│  • Unit-Tested via node:test         │ │  • Framer Motion + GSAP Helpers │
└──────────────────────────────────────┘ └─────────────────────────────────┘
```

### Data Model & State
- **Pure Showcase Data & Scoring State**: Deterministic client-side scenarios for the Live Code Audit Sandbox (3 realistic pull-request bug scenarios with line-anchored findings and verified fixes), multi-file sample codebase for the VS Code Dark+ Explorer Preview (3 realistic files with inline finding markers), 4 interactive 2-Pass Pipeline stage records, and the 8-Axis Quality Score Simulator parameters (`0–100` axis weights, composite score, grade tier, and merge advisory).
- **Authentication & Navigation State**: Reuses existing `AppContext` authentication state (`isAuthenticated`, `signInWithGoogle`, `connectGitHubOAuth`, `authBusy`, `authError`) plus a clean `product-tour` view state so logged-in users can toggle cleanly between the product site and their active dashboard without losing workspace data.

### Interactive Component & State Mapping
- **Live Code Audit Sandbox**: Scenario selector (`SQL Injection`, `Missing Timeout`, `N+1 Query Loop`) updates active code buffer → clicking any annotated finding focuses that exact line and reveals root-cause analysis → toggling **View Verified Fix** animates the code diff and triggers a GSAP count-up of the quality score (e.g., `62 → 96`).
- **2-Pass Pipeline Infographic**: Clicking any of the 4 pipeline stages updates the shared Framer Motion indicator, advances the visual progress bridge, swaps the stage technical breakdown + latency/token profile, and highlights how noise is filtered before output.
- **VS Code Dark+ Explorer Preview**: Clicking folders/files in the left tree switches the active PrismJS Dark+ highlighted buffer, updates breadcrumbs and file metadata, and lets visitors click finding pins to jump to affected lines or copy code cleanly.
- **8-Axis Quality Score Simulator**: Adjusting any of the 8 sliders (or clicking quick presets like `Clean PR`, `Risky Hotfix`, `Legacy Refactor`) recalculates the deterministic composite score in real time, animates the circular score dial and axis bars, and updates the read-only merge recommendation.
- **Read-Only Safety vs. Auto-Merge Bots Matrix**: Filter buttons (`All Safeguards`, `GitHub Permissions`, `Code Quality`, `Rate Limits`) smoothly filter comparison rows via Framer Motion while highlighting Trayistats' server-enforced read-only guarantee.
