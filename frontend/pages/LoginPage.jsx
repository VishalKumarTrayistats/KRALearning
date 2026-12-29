import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  ArrowRight,
  ArrowUp,
  ChevronDown,
  Code2,
  Cpu,
  Lock,
  Play,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { LiveAuditSandboxSection } from '../components/landing/LandingCodeShowcases.jsx';
import { GsapScrollReveal } from '../components/common/MotionPrimitives.jsx';
import { ArtSurface } from '../components/common/VisualAssets.jsx';
import { DaisyThemeSwitcher } from '../components/common/DaisyThemeSwitcher.jsx';
import { useApp } from '../context/AppContext.jsx';
import { formatAuthError } from '../utils/authHelpers.js';
import { LANDING_FAQS, TRUST_BAR_STATS } from '../utils/landingShowcaseEngine.js';
import {
  MOTION_EASE_OUT,
  prefersReducedMotion,
  resolveActiveScrollSection,
} from '../utils/motionHelpers.js';

const NAV_SECTIONS = [
  { id: 'sandbox', label: 'Sandbox' },
  { id: 'how-it-works', label: 'How It Works' },
  { id: 'capabilities', label: 'Capabilities' },
  { id: 'faq', label: 'FAQ' },
];

const PIPELINE_STEPS = [
  {
    step: '01',
    title: 'Local Babel AST & Policy Scan',
    desc: 'Parses TypeScript, React, Node.js, and SQL locally to flag complexity, injection patterns, and custom repo rules before any AI call.',
  },
  {
    step: '02',
    title: 'Two-Pass AI Verification',
    desc: 'Pass 1 inspects diff hunks with surrounding function context; Pass 2 filters false positives and verifies every suggested patch.',
  },
  {
    step: '03',
    title: 'Deterministic 8-Axis Dossier',
    desc: 'Produces an objective 0–100 score, Before → After diffs, and a printable release report—without ever writing to GitHub.',
  },
];

const CORE_CAPABILITIES = [
  {
    num: '01.',
    icon: <ShieldCheck className="w-4 h-4 text-primary" />,
    title: 'Security & Injection Scanning',
    metric: 'SQLi · XSS · Secrets',
    desc: 'Flags parameterized query gaps, unsafe HTML rendering, auth bypasses, and leaked credentials before merge.',
  },
  {
    num: '02.',
    icon: <Code2 className="w-4 h-4 text-primary" />,
    title: 'Built-In VS Code Diff Viewer',
    metric: 'Zero local cloning',
    desc: 'Inspect pull request diffs and repository files in a syntax-highlighted read-only viewer without cloning locally.',
  },
  {
    num: '03.',
    icon: <Cpu className="w-4 h-4 text-primary" />,
    title: 'Max-2 Queue & 10-Key Failover',
    metric: 'ETag 304 + Auto-Rotate',
    desc: 'Caps concurrent analysis at 2 active PRs and rotates smoothly across up to 10 Gemini and OpenAI API keys.',
  },
  {
    num: '04.',
    icon: <Lock className="w-4 h-4 text-primary" />,
    title: 'Strict Read-Only Protection',
    metric: 'HTTP 403 Write Lock',
    desc: 'Enforces GET/HEAD GitHub access only. Never pushes commits, modifies branches, or auto-merges pull requests.',
  },
];

const GoogleMark = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
    <path
      fill="#4285F4"
      d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.3h6.44a5.5 5.5 0 0 1-2.39 3.61v3h3.87c2.26-2.08 3.57-5.15 3.57-8.64z"
    />
    <path
      fill="#34A853"
      d="M12 24c3.24 0 5.95-1.07 7.93-2.91l-3.87-3c-1.07.72-2.45 1.14-4.06 1.14-3.12 0-5.77-2.11-6.72-4.95H1.28v3.1A12 12 0 0 0 12 24z"
    />
    <path
      fill="#FBBC05"
      d="M5.28 14.28A7.21 7.21 0 0 1 4.9 12c0-.79.14-1.56.38-2.28v-3.1H1.28A12 12 0 0 0 0 12c0 1.94.46 3.77 1.28 5.38l4-3.1z"
    />
    <path
      fill="#EA4335"
      d="M12 4.77c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.28 6.62l4 3.1c.95-2.84 3.6-4.95 6.72-4.95z"
    />
  </svg>
);

const GitHubMark = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path
      fillRule="evenodd"
      clipRule="evenodd"
      d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0 1 12 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0 0 22 12.017C22 6.484 17.522 2 12 2z"
    />
  </svg>
);

export const LoginPage = ({ onReturnToWorkspace }) => {
  const {
    signInWithGoogle,
    connectGitHubOAuth,
    githubStatus,
    settings,
    isAuthenticated,
  } = useApp();

  const [googleLoading, setGoogleLoading] = useState(false);
  const [githubLoading, setGithubLoading] = useState(false);
  const [localError, setLocalError] = useState('');
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [heroDiffFixed, setHeroDiffFixed] = useState(false);
  const [openFaqIdx, setOpenFaqIdx] = useState(0);
  const [activeNavId, setActiveNavId] = useState(null);
  const [headerScrolled, setHeaderScrolled] = useState(false);
  const [showBackToTop, setShowBackToTop] = useState(false);

  const isTourMode = Boolean(isAuthenticated && onReturnToWorkspace);
  const faqs = LANDING_FAQS.slice(0, 5);

  useEffect(() => {
    const updateScrollState = () => {
      const y = window.scrollY;
      setHeaderScrolled(y > 32);
      setShowBackToTop(y > 520);

      const rects = NAV_SECTIONS.flatMap((sec) => {
        const el = document.getElementById(sec.id);
        if (!el) return [];
        const r = el.getBoundingClientRect();
        return [{ id: sec.id, top: r.top, bottom: r.bottom }];
      });
      setActiveNavId(resolveActiveScrollSection(rects, 220));
    };

    updateScrollState();
    window.addEventListener('scroll', updateScrollState, { passive: true });
    window.addEventListener('resize', updateScrollState, { passive: true });
    return () => {
      window.removeEventListener('scroll', updateScrollState);
      window.removeEventListener('resize', updateScrollState);
    };
  }, []);

  useEffect(() => {
    if (!authModalOpen) return;
    const onKey = (e) => {
      if (e.key === 'Escape') setAuthModalOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [authModalOpen]);

  const handleGoogle = async () => {
    setLocalError('');
    setGoogleLoading(true);
    try {
      const res = await signInWithGoogle({ suppressErrorToast: true });
      if (!res.ok && res.error) setLocalError(res.error);
    } catch (err) {
      setLocalError(formatAuthError(err, 'google'));
    } finally {
      setGoogleLoading(false);
    }
  };

  const handleGitHub = async () => {
    setLocalError('');
    setGithubLoading(true);
    try {
      const res = await connectGitHubOAuth({ suppressErrorToast: true });
      if (!res.ok && res.error) setLocalError(res.error);
    } catch (err) {
      setLocalError(formatAuthError(err, 'github'));
    } finally {
      setGithubLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-base-100 text-base-content flex flex-col transition-colors duration-200">
      {/* Strict 3-Zone Top Bar (DaisyUI Navbar) */}
      <header
        className={`sticky top-0 z-30 bg-base-100/92 backdrop-blur-md border-b border-base-300/70 transition-shadow duration-200 ${
          headerScrolled ? 'shadow-sm' : ''
        }`}
      >
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-6">
          {/* Zone 1: Single-line Brand Wordmark */}
          <a
            href="#top"
            className="inline-flex items-center gap-2.5 font-display text-[15px] sm:text-lg font-bold tracking-[-0.02em] text-base-content whitespace-nowrap shrink-0"
          >
            <span className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg overflow-hidden border border-base-300 shrink-0">
              <ArtSurface
                visual="brandLogo"
                alt="Trayistats Code Reviewer emblem"
                priority
                className="w-full h-full"
              />
            </span>
            <span>
              Trayistats <span className="text-primary">Code Reviewer</span>
            </span>
          </a>

          {/* Zone 2: 4 Clean Single-Line Nav Links */}
          <nav
            aria-label="Product sections"
            className="hidden md:flex items-center gap-7 text-sm font-medium"
          >
            {NAV_SECTIONS.map((sec) => {
              const active = activeNavId === sec.id;
              return (
                <a
                  key={sec.id}
                  href={`#${sec.id}`}
                  data-testid={`topbar-nav-${sec.id}`}
                  aria-current={active ? 'location' : undefined}
                  className={`py-1 transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'text-primary font-semibold'
                      : 'text-base-content/70 hover:text-base-content'
                  }`}
                >
                  {sec.label}
                </a>
              );
            })}
          </nav>

          {/* Zone 3: Single Primary Action */}
          <div className="flex items-center shrink-0">
            {isTourMode && onReturnToWorkspace ? (
              <button
                type="button"
                data-testid="topbar-open-workspace-btn"
                onClick={onReturnToWorkspace}
                className="btn btn-primary btn-sm text-xs font-semibold whitespace-nowrap shrink-0"
              >
                Open Workspace
              </button>
            ) : (
              <button
                type="button"
                data-testid="topbar-signin-btn"
                onClick={() => setAuthModalOpen(true)}
                className="btn btn-primary btn-sm text-xs font-semibold whitespace-nowrap shrink-0"
              >
                Sign In
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Section 1: Focused 2-Column Hero + Full-Width DaisyUI Stats Strip */}
      <section id="top" className="relative bg-base-100 overflow-hidden">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'radial-gradient(ellipse 55% 50% at 72% 28%, color-mix(in oklab, var(--color-primary) 11%, transparent), transparent 70%)',
          }}
        />

        <div className="relative z-10 max-w-6xl mx-auto px-4 sm:px-6 pt-12 pb-16 lg:pt-16 lg:pb-20 space-y-12">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
            {/* Left Proposition & Direct OAuth Actions */}
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.25, ease: MOTION_EASE_OUT }}
              className="lg:col-span-6 space-y-6"
            >
              <div className="space-y-3">
                <p className="text-xs font-semibold text-primary">
                  {isTourMode
                    ? 'Product Tour · Read-Only Workspace'
                    : `Read-Only AI & AST Code Reviewer · ${settings.organizationName}`}
                </p>

                <h1
                  className="font-display font-bold tracking-[-0.025em] text-base-content leading-[1.1] [text-wrap:balance]"
                  style={{ fontSize: 'clamp(2.35rem, 3.8vw, 3.4rem)' }}
                >
                  Ship fast. Never <span className="text-primary">merge blind.</span>
                </h1>

                <p className="text-sm sm:text-base text-base-content/75 leading-relaxed max-w-xl">
                  Audit pull requests and full GitHub branches with local Babel AST checks, two-pass
                  AI verification, and a built-in VS Code viewer—with zero write access.
                </p>
              </div>

              {/* Clean Direct Action Row */}
              {isTourMode && onReturnToWorkspace ? (
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    data-testid="hero-open-workspace-btn"
                    onClick={onReturnToWorkspace}
                    className="btn btn-primary gap-2 font-semibold whitespace-nowrap"
                  >
                    Open Workspace
                    <ArrowRight className="w-4 h-4" />
                  </button>
                  <a
                    href="#sandbox"
                    className="btn btn-ghost border border-base-300 gap-2 font-semibold whitespace-nowrap"
                  >
                    <Play className="w-3.5 h-3.5 text-primary" />
                    Try Live Sandbox
                  </a>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      data-testid="hero-google-signin-btn"
                      disabled={googleLoading || githubLoading}
                      onClick={() => void handleGoogle()}
                      className="btn btn-primary gap-2.5 font-semibold whitespace-nowrap"
                    >
                      {googleLoading ? (
                        <span className="loading loading-spinner loading-xs" aria-hidden="true" />
                      ) : (
                        <span className="w-5 h-5 rounded-full bg-white flex items-center justify-center shrink-0">
                          <GoogleMark />
                        </span>
                      )}
                      <span>{googleLoading ? 'Signing in...' : 'Continue with Google'}</span>
                    </button>

                    <button
                      type="button"
                      data-testid="hero-github-signin-btn"
                      disabled={googleLoading || githubLoading}
                      onClick={() => void handleGitHub()}
                      className="btn btn-neutral gap-2.5 font-semibold whitespace-nowrap"
                    >
                      {githubLoading ? (
                        <span className="loading loading-spinner loading-xs" aria-hidden="true" />
                      ) : (
                        <GitHubMark />
                      )}
                      <span>{githubLoading ? 'Connecting...' : 'Continue with GitHub'}</span>
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-4 text-xs text-base-content/65">
                    <a
                      href="#sandbox"
                      className="inline-flex items-center gap-1.5 font-semibold text-primary hover:underline whitespace-nowrap"
                    >
                      <Play className="w-3.5 h-3.5" />
                      Try interactive live sandbox
                    </a>
                    <span aria-hidden="true">·</span>
                    <span>Strict HTTP 403 read-only protection</span>
                  </div>
                </div>
              )}

              {localError && (
                <div role="alert" className="alert alert-error alert-soft text-xs py-2.5">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{localError}</span>
                </div>
              )}
            </motion.div>

            {/* Right Focal Carrier: Interactive Before / Verified Fix Diff Card */}
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.28, delay: 0.05, ease: MOTION_EASE_OUT }}
              className="lg:col-span-6"
            >
              <div className="card bg-base-200 border border-base-300 shadow-lg overflow-hidden">
                <div className="px-4 py-3 bg-base-200 border-b border-base-300 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2 min-w-0 font-mono text-xs text-base-content/80">
                    <Code2 className="w-4 h-4 text-primary shrink-0" />
                    <span className="truncate font-semibold text-base-content">invoiceDao.ts</span>
                    <span className="text-base-content/40" aria-hidden="true">
                      ·
                    </span>
                    <span className="text-base-content/60 whitespace-nowrap">Line 42</span>
                  </div>

                  <button
                    type="button"
                    data-testid="hero-diff-toggle-btn"
                    onClick={() => setHeroDiffFixed((prev) => !prev)}
                    className={`btn btn-xs gap-1.5 font-semibold whitespace-nowrap shrink-0 ${
                      heroDiffFixed ? 'btn-soft btn-primary' : 'btn-primary'
                    }`}
                  >
                    <Sparkles className="w-3 h-3" />
                    {heroDiffFixed ? 'Show Before' : 'Verified Fix'}
                  </button>
                </div>

                {/* Dark Code Diff Surface */}
                <div className="bg-[#0f141d] p-4 sm:p-5 font-mono text-xs leading-6 overflow-x-auto">
                  <div className="text-slate-500 select-none">
                    41 &nbsp; export async function findInvoice(id: string) &#123;
                  </div>

                  <AnimatePresence mode="wait" initial={false}>
                    {heroDiffFixed ? (
                      <motion.div
                        key="hero-fixed"
                        initial={{ opacity: 0, y: 4 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -4 }}
                        transition={{ duration: 0.16, ease: MOTION_EASE_OUT }}
                        className="my-1.5 space-y-1"
                      >
                        <div className="bg-emerald-500/15 text-emerald-200 px-2.5 py-1 rounded whitespace-nowrap">
                          <span className="inline-block w-5 text-emerald-400 select-none">+</span>
                          const q = &apos;SELECT * FROM orders WHERE id = $1&apos;;
                        </div>
                        <div className="bg-emerald-500/15 text-emerald-200 px-2.5 py-1 rounded whitespace-nowrap">
                          <span className="inline-block w-5 text-emerald-400 select-none">+</span>
                          return db.query(q, [id]);
                        </div>
                      </motion.div>
                    ) : (
                      <motion.div
                        key="hero-buggy"
                        initial={{ opacity: 0, y: 4 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -4 }}
                        transition={{ duration: 0.16, ease: MOTION_EASE_OUT }}
                        className="my-1.5 space-y-1"
                      >
                        <div className="bg-red-500/20 text-red-200 px-2.5 py-1 rounded whitespace-nowrap">
                          <span className="inline-block w-5 text-red-400 select-none">-</span>
                          const q = &#96;SELECT * FROM orders WHERE id = $&#123;id&#125;&#96;;
                        </div>
                        <div className="text-slate-300 px-2.5 py-1 whitespace-nowrap">
                          <span className="inline-block w-5 text-slate-600 select-none">&nbsp;</span>
                          return db.query(q);
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>

                  <div className="text-slate-500 select-none">44 &nbsp; &#125;</div>
                </div>

                {/* Live Score & Pass Status Footer */}
                <div className="px-4 py-3 bg-base-100 border-t border-base-300 flex items-center justify-between gap-3 text-xs font-mono">
                  <span data-testid="hero-diff-score" className="text-base-content font-semibold">
                    {heroDiffFixed ? 'Parameterized SQL · 96/100' : 'SQL Injection · 54/100'}
                  </span>
                  <span
                    className={`font-semibold whitespace-nowrap shrink-0 ${
                      heroDiffFixed ? 'text-success' : 'text-error'
                    }`}
                  >
                    {heroDiffFixed ? 'Pass 2 Verified' : 'Pass 1 Risk'}
                  </span>
                </div>
              </div>
            </motion.div>
          </div>

          {/* Full-Width DaisyUI Stats Strip */}
          <div className="stats stats-vertical sm:stats-horizontal w-full bg-base-200 border border-base-300 shadow-xs">
            {TRUST_BAR_STATS.map((stat) => (
              <div key={stat.value} className="stat px-6 py-4">
                <div className="stat-value font-display text-2xl font-bold text-base-content tabular-nums">
                  {stat.value}
                </div>
                <div className="stat-desc text-xs font-medium text-primary mt-1">{stat.label}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Section 2: Interactive Live Audit Sandbox */}
      <LiveAuditSandboxSection />

      {/* Section 3: How It Works (3 Steps) + Core Capabilities (4 Cards) */}
      <section id="how-it-works" className="scroll-mt-16 bg-base-100 py-16 lg:py-20">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 space-y-16">
          {/* 3-Step Pipeline */}
          <GsapScrollReveal>
            <div className="space-y-8">
              <div className="max-w-xl space-y-2">
                <p className="text-xs font-semibold text-primary">Review Architecture</p>
                <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-[-0.02em] text-base-content leading-tight [text-wrap:balance]">
                  Three verified stages before a single comment appears.
                </h2>
              </div>

              <ul className="steps steps-horizontal w-full hidden sm:grid text-xs font-medium text-base-content/75">
                <li className="step step-primary">Local AST Scan</li>
                <li className="step step-primary">Two-Pass AI Audit</li>
                <li className="step step-primary">8-Axis Dossier</li>
              </ul>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                {PIPELINE_STEPS.map((item) => (
                  <article
                    key={item.step}
                    className="card bg-base-200/70 border border-base-300"
                  >
                    <div className="card-body p-6 gap-2.5">
                      <span className="font-mono text-xs font-bold text-primary">{item.step}.</span>
                      <h3 className="font-display text-base font-bold text-base-content">
                        {item.title}
                      </h3>
                      <p className="text-xs sm:text-sm text-base-content/70 leading-relaxed">
                        {item.desc}
                      </p>
                    </div>
                  </article>
                ))}
              </div>
            </div>
          </GsapScrollReveal>

          {/* 4 Core Capabilities */}
          <div id="capabilities" className="scroll-mt-20 pt-8 border-t border-base-300/70 space-y-8">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <div className="max-w-xl space-y-2">
                <p className="text-xs font-semibold text-primary">Core Capabilities</p>
                <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-[-0.02em] text-base-content leading-tight [text-wrap:balance]">
                  Built for production engineering teams.
                </h2>
              </div>
              <p className="text-xs font-mono text-base-content/60">
                TypeScript · React · Node.js · Python · SQL · IIS &amp; Docker
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {CORE_CAPABILITIES.map((cap) => (
                <article
                  key={cap.num}
                  className="card bg-base-100 border border-base-300 hover:border-primary/45 transition-colors"
                >
                  <div className="card-body p-6 gap-3">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5">
                        <span className="w-8 h-8 rounded-lg bg-base-200 border border-base-300 flex items-center justify-center shrink-0">
                          {cap.icon}
                        </span>
                        <span className="font-mono text-xs font-semibold text-base-content/55">
                          {cap.num}
                        </span>
                      </div>
                      <span className="font-mono text-xs font-semibold text-primary">
                        {cap.metric}
                      </span>
                    </div>
                    <h3 className="font-display text-base font-bold text-base-content">
                      {cap.title}
                    </h3>
                    <p className="text-xs sm:text-sm text-base-content/70 leading-relaxed">
                      {cap.desc}
                    </p>
                  </div>
                </article>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Section 4: Compact FAQ Accordion (DaisyUI Collapse) */}
      <section
        id="faq"
        className="scroll-mt-16 bg-base-200/45 border-t border-base-300/70 py-16 lg:py-20"
      >
        <div className="max-w-3xl mx-auto px-4 sm:px-6 space-y-8">
          <div className="text-center space-y-2">
            <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-[-0.02em] text-base-content leading-tight">
              Frequently asked questions
            </h2>
            <p className="text-sm text-base-content/65">
              Security permissions, local AST checks, key failover, and self-hosting.
            </p>
          </div>

          <div className="space-y-2.5">
            {faqs.map((faq, idx) => {
              const isOpen = openFaqIdx === idx;
              return (
                <div
                  key={faq.q}
                  className={`collapse rounded-xl bg-base-100 border transition-colors ${
                    isOpen ? 'collapse-open border-primary/50' : 'collapse-close border-base-300'
                  }`}
                >
                  <button
                    type="button"
                    data-testid={`faq-toggle-${idx}`}
                    aria-expanded={isOpen}
                    onClick={() => setOpenFaqIdx(isOpen ? null : idx)}
                    className="collapse-title w-full px-5 pe-5 py-4 flex items-center justify-between gap-4 text-left"
                  >
                    <span className="font-display text-sm font-semibold text-base-content">
                      {faq.q}
                    </span>
                    <ChevronDown
                      className={`w-4 h-4 shrink-0 transition-transform duration-200 ${
                        isOpen ? 'rotate-180 text-primary' : 'text-base-content/55'
                      }`}
                    />
                  </button>
                  <div className="collapse-content px-5">
                    <p className="text-xs sm:text-sm text-base-content/75 leading-relaxed pb-1">
                      {faq.a}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Section 5: Compact Closing CTA + Quiet Semantic Footer */}
      <footer className="mt-auto bg-base-100 border-t border-base-300 text-base-content">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-12 space-y-10">
          <div className="card bg-base-200 border border-base-300 p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
            <div className="space-y-1.5 max-w-xl">
              <h2 className="font-display text-xl sm:text-2xl font-bold text-base-content">
                Merge clean. <span className="text-primary">Zero write risk.</span>
              </h2>
              <p className="text-xs sm:text-sm text-base-content/70">
                Sign in with Google or GitHub OAuth to audit branches and export signed-off
                engineering dossiers.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3 shrink-0">
              {isTourMode && onReturnToWorkspace ? (
                <button
                  type="button"
                  data-testid="footer-cta-open-workspace-btn"
                  onClick={onReturnToWorkspace}
                  className="btn btn-primary btn-sm h-10 px-4 gap-2 font-semibold whitespace-nowrap"
                >
                  Open Workspace
                  <ArrowRight className="w-4 h-4" />
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    data-testid="footer-cta-google-signin-btn"
                    disabled={googleLoading || githubLoading}
                    onClick={() => void handleGoogle()}
                    className="btn btn-primary btn-sm h-10 px-4 gap-2 font-semibold whitespace-nowrap"
                  >
                    {googleLoading ? (
                      <span className="loading loading-spinner loading-xs" aria-hidden="true" />
                    ) : (
                      <span className="w-4 h-4 rounded-full bg-white flex items-center justify-center shrink-0">
                        <GoogleMark />
                      </span>
                    )}
                    <span>{googleLoading ? 'Signing in...' : 'Continue with Google'}</span>
                  </button>

                  <button
                    type="button"
                    data-testid="footer-cta-github-signin-btn"
                    disabled={googleLoading || githubLoading}
                    onClick={() => void handleGitHub()}
                    className="btn btn-neutral btn-sm h-10 px-4 gap-2 font-semibold whitespace-nowrap"
                  >
                    {githubLoading ? (
                      <span className="loading loading-spinner loading-xs" aria-hidden="true" />
                    ) : (
                      <GitHubMark />
                    )}
                    <span>{githubLoading ? 'Connecting...' : 'Continue with GitHub'}</span>
                  </button>
                </>
              )}
            </div>
          </div>

          <div className="flex flex-col md:flex-row items-center justify-between gap-4 text-xs text-base-content/65">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="font-display font-bold text-base-content">
                Trayistats Code Reviewer
              </span>
              <span aria-hidden="true">·</span>
              <span>Read-Only AI &amp; AST PR Auditor · Self-Hostable IIS &amp; Docker</span>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-5">
              {NAV_SECTIONS.map((sec) => (
                <a
                  key={sec.id}
                  href={`#${sec.id}`}
                  className="hover:text-primary transition-colors whitespace-nowrap"
                >
                  {sec.label}
                </a>
              ))}
              <DaisyThemeSwitcher variant="compact" />
            </div>
          </div>
        </div>
      </footer>

      {/* Sign-In Modal (DaisyUI modal + modal-box) */}
      <AnimatePresence>
        {authModalOpen && !isTourMode && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="modal modal-open z-50"
            role="dialog"
            aria-modal="true"
            aria-labelledby="auth-modal-title"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.97, y: 6 }}
              transition={{ duration: 0.2, ease: MOTION_EASE_OUT }}
              className="modal-box w-full max-w-md bg-base-100 text-base-content border border-base-300 shadow-2xl p-6 space-y-5"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl overflow-hidden border border-base-300 shrink-0">
                    <ArtSurface
                      visual="brandLogo"
                      alt="Trayistats Code Reviewer emblem"
                      priority
                      className="w-full h-full"
                    />
                  </div>
                  <div>
                    <h2
                      id="auth-modal-title"
                      className="font-display text-lg font-bold text-base-content"
                    >
                      Trayistats <span className="text-primary">Code Reviewer</span>
                    </h2>
                    <p className="text-xs text-base-content/65 mt-0.5">
                      Sign in to your read-only code review workspace.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setAuthModalOpen(false)}
                  aria-label="Close sign in dialog"
                  className="btn btn-ghost btn-xs btn-square"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-3">
                <button
                  type="button"
                  disabled={googleLoading || githubLoading}
                  onClick={() => void handleGoogle()}
                  className="btn btn-primary w-full gap-2.5 text-sm font-semibold"
                >
                  {googleLoading ? (
                    <span className="loading loading-spinner loading-xs" aria-hidden="true" />
                  ) : (
                    <span className="w-5 h-5 rounded-full bg-white flex items-center justify-center shrink-0">
                      <GoogleMark />
                    </span>
                  )}
                  <span>{googleLoading ? 'Signing in...' : 'Continue with Google'}</span>
                </button>

                <button
                  type="button"
                  disabled={googleLoading || githubLoading}
                  onClick={() => void handleGitHub()}
                  className="btn btn-neutral w-full gap-2.5 text-sm font-semibold"
                >
                  {githubLoading ? (
                    <span className="loading loading-spinner loading-xs" aria-hidden="true" />
                  ) : (
                    <GitHubMark />
                  )}
                  <span>
                    {githubLoading
                      ? 'Connecting GitHub...'
                      : githubStatus.oauthConfigured
                        ? 'Continue with GitHub'
                        : 'Continue with GitHub (OAuth)'}
                  </span>
                </button>
              </div>

              {localError && (
                <div role="alert" className="alert alert-error alert-soft text-xs py-2.5">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{localError}</span>
                </div>
              )}

              <p className="text-[11px] text-base-content/60 text-center">
                Strict read-only advisory · Trayistats Code Reviewer never pushes commits or merges
                PRs.
              </p>
            </motion.div>
            <div
              className="modal-backdrop bg-black/60 backdrop-blur-[2px]"
              onClick={() => setAuthModalOpen(false)}
            />
          </motion.div>
        )}
      </AnimatePresence>

      {/* Quiet Floating Back-to-Top Control */}
      <AnimatePresence>
        {showBackToTop && (
          <motion.button
            type="button"
            data-testid="landing-back-to-top-btn"
            aria-label="Back to top"
            initial={{ opacity: 0, y: 12, scale: 0.92 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.92 }}
            whileTap={{ scale: 0.95 }}
            transition={{ duration: 0.2, ease: MOTION_EASE_OUT }}
            onClick={() =>
              window.scrollTo({
                top: 0,
                behavior: prefersReducedMotion() ? 'auto' : 'smooth',
              })
            }
            className="btn btn-sm fixed bottom-6 right-6 z-40 gap-1.5 bg-base-200 hover:bg-base-300 text-base-content border border-base-300 shadow-lg"
          >
            <ArrowUp className="w-3.5 h-3.5 text-primary" />
            Top
          </motion.button>
        )}
      </AnimatePresence>
    </div>
  );
};
