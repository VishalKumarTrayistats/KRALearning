import React, { useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { AnimatePresence, motion } from 'motion/react';
import {
  Activity,
  AlertCircle,
  ArrowRight,
  ArrowUp,
  Check,
  Code2,
  Cpu,
  Layers,
  Loader2,
  Lock,
  Play,
  ShieldCheck,
  Sparkles,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import {
  LiveAuditSandboxSection,
  VsCodeExplorerPreviewSection,
} from '../components/LandingCodeShowcases';
import {
  EightAxisScoreSimulatorSection,
  ReadOnlyComparisonSection,
  TwoPassPipelineSection,
} from '../components/LandingInteractiveWidgets';
import {
  GsapParallaxLayer,
  GsapScrollReveal,
  GsapStaggerGrid,
  SpotlightCard,
} from '../components/MotionPrimitives';
import { ArtSurface } from '../components/VisualAssets';
import { useApp } from '../context/AppContext';
import { formatAuthError } from '../utils/authHelpers';
import {
  MOTION_EASE_OUT,
  computeLayeredParallax,
  computePointerParallax,
  prefersReducedMotion,
  resolveActiveScrollSection,
} from '../utils/motionHelpers';

const NAV_SECTIONS = [
  { id: 'sandbox', label: 'Sandbox' },
  { id: 'pipeline', label: 'Pipeline' },
  { id: 'explorer', label: 'Explorer' },
  { id: 'scoring', label: 'Scoring' },
  { id: 'safety', label: 'Safety' },
] as const;

if (typeof window !== 'undefined') {
  gsap.registerPlugin(ScrollTrigger);
}

const GoogleMark: React.FC = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" aria-hidden="true">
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

const GitHubMark: React.FC = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path
      fillRule="evenodd"
      clipRule="evenodd"
      d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0 1 12 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0 0 22 12.017C22 6.484 17.522 2 12 2z"
    />
  </svg>
);

const CAPABILITIES = [
  {
    num: '01.',
    icon: <Code2 className="w-4 h-4" />,
    title: 'AST Code Quality Analysis',
    desc: 'Detects cyclomatic complexity, deep nesting, duplication, and unclear control flow locally before calling AI models.',
    span: 'lg:col-span-2',
  },
  {
    num: '02.',
    icon: <ShieldCheck className="w-4 h-4" />,
    title: 'Security & Injection Scanning',
    desc: 'Flags SQL/NoSQL injection, unsafe HTML rendering, hardcoded secrets, and unvalidated route paths across diffs.',
    span: 'lg:col-span-2',
  },
  {
    num: '03.',
    icon: <Zap className="w-4 h-4" />,
    title: 'Fault Tolerance Checks',
    desc: 'Catches missing HTTP/DB timeouts, swallowed catch blocks, and unbounded retry loops.',
    span: 'lg:col-span-1',
  },
  {
    num: '04.',
    icon: <Layers className="w-4 h-4" />,
    title: 'Architecture & Cycles',
    desc: 'Maps circular imports, oversized modules, layer leakage, and N+1 database queries.',
    span: 'lg:col-span-1',
  },
  {
    num: '05.',
    icon: <Wrench className="w-4 h-4" />,
    title: 'Before → After Fix Diffs',
    desc: 'Produces copy-ready code patches with clear trade-off notes ranked by production impact.',
    span: 'lg:col-span-1',
  },
  {
    num: '06.',
    icon: <Cpu className="w-4 h-4" />,
    title: 'Max-2 Queue Engine',
    desc: 'Caps active analysis at 2 concurrent PRs so GitHub and AI rate limits stay predictable.',
    span: 'lg:col-span-1',
  },
  {
    num: '07.',
    icon: <Activity className="w-4 h-4" />,
    title: 'Multi-Key Failover & Live Quota',
    desc: 'Reads GitHub rate limit headers and rotates automatically across up to 10 Gemini + OpenAI failover keys.',
    span: 'lg:col-span-2',
  },
  {
    num: '08.',
    icon: <Lock className="w-4 h-4" />,
    title: 'Strict Read-Only Policy',
    desc: 'Never pushes commits, modifies branches, approves PRs, or writes back to GitHub repositories.',
    span: 'lg:col-span-2',
  },
];

interface LoginPageProps {
  onReturnToWorkspace?: () => void;
}

export const LoginPage: React.FC<LoginPageProps> = ({ onReturnToWorkspace }) => {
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
  const [heroParallax, setHeroParallax] = useState({ x: 0, y: 0 });
  const [heroDiffFixed, setHeroDiffFixed] = useState(false);
  const [activeNavId, setActiveNavId] = useState<string | null>(null);
  const [headerScrolled, setHeaderScrolled] = useState(false);
  const [showBackToTop, setShowBackToTop] = useState(false);
  const heroArtRef = useRef<HTMLDivElement | null>(null);
  const scrollProgressRef = useRef<HTMLDivElement | null>(null);

  const isTourMode = Boolean(isAuthenticated && onReturnToWorkspace);
  const combinedError = localError;

  const backLayer = computeLayeredParallax(heroParallax.x, heroParallax.y, 0.6);
  const midLayer = computeLayeredParallax(heroParallax.x, heroParallax.y, 1.0);
  const frontLayer = computeLayeredParallax(heroParallax.x, heroParallax.y, -1.25);

  // GSAP scroll reading hairline across the full product page
  useEffect(() => {
    if (prefersReducedMotion() || !scrollProgressRef.current) return;
    const ctx = gsap.context(() => {
      gsap.to(scrollProgressRef.current, {
        scaleX: 1,
        ease: 'none',
        scrollTrigger: {
          trigger: document.documentElement,
          start: 'top top',
          end: 'bottom bottom',
          scrub: 0.25,
        },
      });
    });
    return () => ctx.revert();
  }, []);

  // Scroll-Spy active section + sticky shadow + floating Back-to-Top visibility
  useEffect(() => {
    const updateScrollState = () => {
      const y = window.scrollY;
      setHeaderScrolled(y > 40);
      setShowBackToTop(y > 560);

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

  // Close auth modal on Escape
  useEffect(() => {
    if (!authModalOpen) return;
    const onKey = (e: KeyboardEvent) => {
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
      if (!res.ok && res.error) {
        setLocalError(res.error);
      }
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
      if (!res.ok && res.error) {
        setLocalError(res.error);
      }
    } catch (err) {
      setLocalError(formatAuthError(err, 'github'));
    } finally {
      setGithubLoading(false);
    }
  };

  const handleHeroMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (prefersReducedMotion() || !heroArtRef.current) return;
    const rect = heroArtRef.current.getBoundingClientRect();
    setHeroParallax({
      x: computePointerParallax(e.clientX - rect.left, rect.width, 9),
      y: computePointerParallax(e.clientY - rect.top, rect.height, 9),
    });
  };

  const renderPrimaryActions = (idPrefix: string) => {
    if (isTourMode && onReturnToWorkspace) {
      return (
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            data-testid={`${idPrefix}-open-workspace-btn`}
            onClick={onReturnToWorkspace}
            className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
          >
            Open Workspace
            <ArrowRight className="w-4 h-4" />
          </button>
          <a
            href="#sandbox"
            className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-white hover:bg-slate-50 text-slate-900 text-sm font-semibold border border-slate-200 transition-colors whitespace-nowrap shrink-0"
          >
            <Play className="w-3.5 h-3.5 text-blue-600" />
            Try Live Sandbox
          </a>
        </div>
      );
    }

    return (
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          data-testid={`${idPrefix}-google-signin-btn`}
          disabled={googleLoading || githubLoading}
          onClick={() => void handleGoogle()}
          className="inline-flex items-center justify-center gap-2.5 px-5 py-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
        >
          {googleLoading ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <span className="w-5 h-5 rounded-full bg-white flex items-center justify-center shrink-0">
              <GoogleMark />
            </span>
          )}
          <span>{googleLoading ? 'Signing in...' : 'Continue with Google'}</span>
        </button>

        <button
          type="button"
          data-testid={`${idPrefix}-github-signin-btn`}
          disabled={googleLoading || githubLoading}
          onClick={() => void handleGitHub()}
          className="inline-flex items-center justify-center gap-2.5 px-5 py-3 rounded-xl bg-white hover:bg-slate-50 text-slate-900 text-sm font-semibold border border-slate-200 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
        >
          {githubLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <GitHubMark />}
          <span>{githubLoading ? 'Connecting...' : 'Continue with GitHub'}</span>
        </button>

        <a
          href="#sandbox"
          className="inline-flex items-center gap-1.5 py-2 text-sm font-semibold text-blue-700 hover:text-blue-800 transition-colors whitespace-nowrap shrink-0"
        >
          Try Live Sandbox
          <ArrowRight className="w-4 h-4" />
        </a>
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-900 flex flex-col">
      {/* Strict 3-Zone Top Bar Contract */}
      <header
        className={`sticky top-0 z-30 bg-white/92 backdrop-blur-md border-b border-slate-200/80 transition-shadow duration-200 ${
          headerScrolled ? 'shadow-sm' : ''
        }`}
      >
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single-line Brand Wordmark */}
          <a
            href="#top"
            className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            Trayistats
          </a>

          {/* Zone 2: 5 Concise Single-Line Navigation Links with Scroll-Spy Underline */}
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
                  className={`relative py-1.5 transition-colors whitespace-nowrap shrink-0 ${
                    active ? 'text-slate-900 font-semibold' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {sec.label}
                  {active && (
                    <motion.span
                      layoutId="topbar-scrollspy-underline"
                      transition={{ duration: 0.22, ease: MOTION_EASE_OUT }}
                      className="absolute inset-x-0 -bottom-0.5 h-0.5 bg-blue-600 rounded-full"
                      aria-hidden="true"
                    />
                  )}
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
                className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
              >
                Open Workspace
              </button>
            ) : (
              <button
                type="button"
                data-testid="topbar-signin-btn"
                onClick={() => setAuthModalOpen(true)}
                className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
              >
                Sign In
              </button>
            )}
          </div>
        </div>

        {/* Scroll-linked reading progress hairline */}
        <div className="h-[2px] w-full bg-transparent overflow-hidden" aria-hidden="true">
          <div
            ref={scrollProgressRef}
            className="h-full w-full bg-blue-600 origin-left"
            style={{ transform: 'scaleX(0)' }}
          />
        </div>
      </header>

      {/* Band 1: Crisp Architectural Light Hero */}
      <section id="top" className="relative bg-white border-b border-slate-200/80 overflow-hidden">
        <div className="max-w-7xl mx-auto px-6 pt-12 pb-16 lg:pt-16 lg:pb-20">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
            {/* Left Proposition Column */}
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.32, ease: MOTION_EASE_OUT }}
              className="lg:col-span-6 flex flex-col justify-center space-y-6"
            >
              <div className="space-y-4">
                <p className="text-xs font-semibold text-blue-700">
                  Read-Only AI &amp; AST Code Review Platform · {settings.organizationName}
                </p>

                <h1
                  className="font-display font-bold tracking-tight text-slate-900 leading-[1.06] [text-wrap:balance]"
                  style={{ fontSize: 'clamp(2.35rem, 4.1vw, 3.65rem)' }}
                >
                  Catch production outages before they ever merge.
                </h1>

                <p className="text-base text-slate-600 leading-relaxed max-w-xl">
                  Inspect GitHub pull requests and full repository branches with local Babel AST
                  checks, two-pass AI verification, and a built-in VS Code Dark+ browser—with zero
                  write access to your code.
                </p>
              </div>

              {renderPrimaryActions('hero')}

              {combinedError && (
                <div
                  role="alert"
                  className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800 flex items-start gap-2.5 max-w-lg"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
                  <span>{combinedError}</span>
                </div>
              )}

              {/* Clean Unboxed Metadata Proof Row */}
              <div className="pt-2 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-500">
                <span className="inline-flex items-center gap-1.5">
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                  8-Axis Deterministic Score
                </span>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1.5">
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                  Max-2 Concurrency Queue
                </span>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1.5">
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                  Strict Read-Only Advisory
                </span>
              </div>
            </motion.div>

            {/* Right 2.5D Multi-Layer Parallax Studio Showcase */}
            <motion.div
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.38, delay: 0.06, ease: MOTION_EASE_OUT }}
              className="lg:col-span-6 flex"
            >
              <div
                ref={heroArtRef}
                onMouseMove={handleHeroMouseMove}
                onMouseLeave={() => setHeroParallax({ x: 0, y: 0 })}
                className="relative w-full min-h-[385px] lg:min-h-[440px] rounded-2xl border border-slate-200/90 overflow-hidden bg-slate-100 shadow-sm"
              >
                {/* Layer 1 (Back 0.6x): Custom studio architectural glass surface */}
                <div
                  className="absolute inset-0 transition-transform duration-300 ease-out will-change-transform"
                  style={{
                    transform: `translate3d(${backLayer.x}px, ${backLayer.y}px, 0) scale(1.06)`,
                  }}
                >
                  <ArtSurface
                    visual="heroArchitecture"
                    alt="Layered architectural glass and brushed dark steel code analysis structure"
                    priority
                    className="w-full h-full"
                  />
                </div>

                {/* Layer 2 (Mid 1.0x): Subtle ambient light scrim */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute -inset-4 transition-transform duration-300 ease-out bg-gradient-to-t from-slate-950/80 via-slate-900/20 to-transparent"
                  style={{
                    transform: `translate3d(${midLayer.x}px, ${midLayer.y}px, 0)`,
                  }}
                />

                {/* Layer 3 (Front -1.25x): Interactive Grounded SQL Diff Card */}
                <GsapParallaxLayer speed={6} className="absolute inset-x-4 bottom-4 sm:inset-x-5 sm:bottom-5">
                  <div
                    className="rounded-xl bg-[#0F172A]/95 backdrop-blur-md border border-white/15 shadow-2xl overflow-hidden text-left transition-transform duration-300 ease-out will-change-transform"
                    style={{
                      transform: `translate3d(${frontLayer.x}px, ${frontLayer.y}px, 0)`,
                    }}
                  >
                    <div className="px-4 py-2.5 border-b border-white/10 flex items-center justify-between gap-2 text-[11px] font-mono">
                      <span className="text-slate-300 truncate">
                        payments-service · src/dao/invoiceDao.ts
                      </span>
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.97 }}
                        data-testid="hero-diff-toggle-btn"
                        onClick={() => setHeroDiffFixed((prev) => !prev)}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-sans font-semibold transition-colors whitespace-nowrap shrink-0 ${
                          heroDiffFixed
                            ? 'bg-white/10 hover:bg-white/15 text-slate-200 border border-white/15'
                            : 'bg-blue-600 hover:bg-blue-500 text-white'
                        }`}
                      >
                        <Sparkles className="w-3 h-3" />
                        {heroDiffFixed ? 'Show Before' : 'Verified Fix'}
                      </motion.button>
                    </div>

                    <AnimatePresence mode="wait" initial={false}>
                      {heroDiffFixed ? (
                        <motion.div
                          key="hero-fixed"
                          initial={{ opacity: 0, y: 4 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -4 }}
                          transition={{ duration: 0.18, ease: MOTION_EASE_OUT }}
                          className="p-3.5 font-mono text-[11.5px] leading-relaxed space-y-1 overflow-x-auto"
                        >
                          <div className="text-slate-400 whitespace-nowrap">
                            <span className="inline-block w-6 text-slate-600 select-none">41</span>
                            export async function findInvoice(id: string) &#123;
                          </div>
                          <div className="bg-emerald-500/20 text-emerald-200 px-2 py-0.5 rounded whitespace-nowrap">
                            <span className="inline-block w-6 text-emerald-400 select-none">42 +</span>
                            const sql = &apos;SELECT * FROM invoices WHERE id = $1&apos;;
                          </div>
                          <div className="bg-emerald-500/20 text-emerald-200 px-2 py-0.5 rounded whitespace-nowrap">
                            <span className="inline-block w-6 text-emerald-400 select-none">43 +</span>
                            return db.query(sql, [id]);
                          </div>
                        </motion.div>
                      ) : (
                        <motion.div
                          key="hero-buggy"
                          initial={{ opacity: 0, y: 4 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -4 }}
                          transition={{ duration: 0.18, ease: MOTION_EASE_OUT }}
                          className="p-3.5 font-mono text-[11.5px] leading-relaxed space-y-1 overflow-x-auto"
                        >
                          <div className="text-slate-400 whitespace-nowrap">
                            <span className="inline-block w-6 text-slate-600 select-none">41</span>
                            export async function findInvoice(id: string) &#123;
                          </div>
                          <div className="bg-red-500/20 text-red-200 px-2 py-0.5 rounded whitespace-nowrap">
                            <span className="inline-block w-6 text-red-400 select-none">42 -</span>
                            const sql = &#96;SELECT * FROM invoices WHERE id = $&#123;id&#125;&#96;;
                          </div>
                          <div className="text-slate-300 px-2 py-0.5 whitespace-nowrap">
                            <span className="inline-block w-6 text-slate-600 select-none">43</span>
                            return db.query(sql);
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>

                    <div className="px-4 py-2 bg-white/[0.04] border-t border-white/10 flex items-center justify-between text-[11px]">
                      <span data-testid="hero-diff-score" className="text-slate-300 font-mono">
                        {heroDiffFixed
                          ? 'Parameterized SQL fix · Security · 96/100'
                          : 'SQL Injection risk · Security · 54/100'}
                      </span>
                      <span
                        className={`font-mono font-semibold ${
                          heroDiffFixed ? 'text-emerald-400' : 'text-amber-400'
                        }`}
                      >
                        {heroDiffFixed ? 'Verified Pass 2' : 'Flagged Pass 1'}
                      </span>
                    </div>
                  </div>
                </GsapParallaxLayer>
              </div>
            </motion.div>
          </div>

          {/* 3-Card Architectural Visual Strip Below Hero */}
          <div className="mt-14 grid grid-cols-1 md:grid-cols-3 gap-6">
            {[
              {
                num: '01.',
                kicker: 'Local AST Engine',
                title: 'Zero-Token Static Pre-Pass',
                desc: 'Parses TypeScript, JavaScript, and dependency graphs locally to flag complexity and outage hazards before calling AI.',
                visual: 'astGraph' as const,
                alt: 'Isometric studio glass cubes and slate cylinders illustrating AST dependency graph',
              },
              {
                num: '02.',
                kicker: 'Two-Pass Verification',
                title: 'Noise-Filtered Code Patches',
                desc: 'Pass-2 challenges every suggestion against surrounding repository imports so only grounded fixes reach your team.',
                visual: 'twopassPipeline' as const,
                alt: 'Dual optical glass lenses on dark titanium plates showing two-pass verification',
              },
              {
                num: '03.',
                kicker: 'Connected Pipelines',
                title: 'GitHub OAuth & Multi-Key Pool',
                desc: 'Browse private repos with ETag caching and automatic 10-key Gemini + OpenAI failover when traffic peaks.',
                visual: 'integrationsBridge' as const,
                alt: 'Isometric glass and slate network nodes symbolizing connected pipelines',
              },
            ].map((card) => (
              <motion.article
                key={card.num}
                whileHover={{ y: -3 }}
                transition={{ duration: 0.18, ease: MOTION_EASE_OUT }}
                className="rounded-2xl border border-slate-200/90 bg-white overflow-hidden flex flex-col"
              >
                <div className="aspect-[16/9] border-b border-slate-200/80 overflow-hidden">
                  <ArtSurface
                    visual={card.visual}
                    alt={card.alt}
                    parallax={10}
                    className="w-full h-full"
                  />
                </div>
                <div className="p-5 space-y-1.5 flex-1">
                  <p className="text-xs font-mono text-blue-700 font-semibold">
                    {card.num} {card.kicker}
                  </p>
                  <h2 className="font-display text-base font-bold text-slate-900">{card.title}</h2>
                  <p className="text-xs text-slate-600 leading-relaxed">{card.desc}</p>
                </div>
              </motion.article>
            ))}
          </div>
        </div>
      </section>

      {/* Band 2 (Dark): Interactive Live Code Audit Sandbox */}
      <LiveAuditSandboxSection />

      {/* Band 3 (Light): Interactive 2-Pass Pipeline & Architecture Infographic */}
      <TwoPassPipelineSection />

      {/* Band 4 (Dark): Live VS Code Dark+ Repo Explorer Preview Widget */}
      <VsCodeExplorerPreviewSection />

      {/* Band 5 (Light): Animated 8-Axis Quality Score Simulator */}
      <EightAxisScoreSimulatorSection />

      {/* Band 6 (Light): Asymmetric Numbered Capabilities Bento Grid */}
      <section className="bg-[#F8FAFC] border-b border-slate-200/80">
        <div className="max-w-7xl mx-auto px-6 py-20 lg:py-24">
          <GsapScrollReveal>
            <div className="max-w-2xl space-y-2.5 mb-12">
              <p className="text-xs font-semibold text-blue-700">Full Platform Coverage</p>
              <h2 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 [text-wrap:balance]">
                Every safeguard required for calmer, faster merges.
              </h2>
              <p className="text-[15px] text-slate-600 leading-relaxed">
                Engineered around production reliability across security, fault tolerance, modular
                architecture, and transparent quota governance.
              </p>
            </div>

            <GsapStaggerGrid className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
              {CAPABILITIES.map((cap) => (
                <SpotlightCard
                  key={cap.num}
                  tone="light"
                  hoverLift={-2}
                  className={`stagger-item ${cap.span} bg-white border border-slate-200/90 rounded-2xl p-6 hover:border-slate-300 transition-colors`}
                >
                  <div className="h-full flex flex-col justify-between gap-4">
                    <div className="flex items-center justify-between gap-3">
                      <span className="font-mono text-xs font-semibold text-slate-400">
                        {cap.num}
                      </span>
                      <div className="w-8 h-8 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
                        {cap.icon}
                      </div>
                    </div>
                    <div className="space-y-1.5">
                      <h3 className="font-display text-base font-bold text-slate-900">
                        {cap.title}
                      </h3>
                      <p className="text-xs text-slate-600 leading-relaxed">{cap.desc}</p>
                    </div>
                  </div>
                </SpotlightCard>
              ))}
            </GsapStaggerGrid>
          </GsapScrollReveal>
        </div>
      </section>

      {/* Band 7 (Dark): Read-Only Safety vs. Auto-Merge Bots Comparison Matrix */}
      <ReadOnlyComparisonSection />

      {/* Band 8 (Light): Final Conversion Band */}
      <section className="bg-white">
        <div className="max-w-7xl mx-auto px-6 py-20 lg:py-24">
          <GsapScrollReveal>
            <div className="rounded-3xl border border-slate-200/90 bg-[#F8FAFC] overflow-hidden">
              <div className="grid grid-cols-1 lg:grid-cols-12 items-stretch">
                <div className="lg:col-span-7 p-8 sm:p-10 lg:p-12 flex flex-col justify-center space-y-6">
                  <div className="space-y-2.5">
                    <p className="text-xs font-semibold text-blue-700">
                      Ready in Under 60 Seconds
                    </p>
                    <h2 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 [text-wrap:balance]">
                      Audit your next pull request with zero write risk.
                    </h2>
                    <p className="text-sm sm:text-[15px] text-slate-600 leading-relaxed max-w-xl">
                      Sign in with Google or GitHub to inspect public or private repositories,
                      browse source code in VS Code Dark+, and export formal engineering dossiers.
                    </p>
                  </div>

                  {renderPrimaryActions('footer-cta')}

                  <p className="text-xs text-slate-500">
                    No credit card required · Strict read-only enforcement · Self-hostable on IIS
                    or Docker
                  </p>
                </div>

                <div className="hidden lg:block lg:col-span-5 relative border-l border-slate-200/80 min-h-[300px]">
                  <ArtSurface
                    visual="cleanShield"
                    alt="Minimalist optical glass shield symbolizing clean verified production code"
                    parallax={10}
                    className="absolute inset-0 w-full h-full"
                  />
                </div>
              </div>
            </div>
          </GsapScrollReveal>
        </div>
      </section>

      {/* Quiet Footer */}
      <footer className="mt-auto border-t border-slate-200/80 bg-white">
        <div className="max-w-7xl mx-auto px-6 py-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500">
          <div className="flex items-center gap-3">
            <span className="font-display font-bold text-slate-900">Trayistats</span>
            <span aria-hidden="true">·</span>
            <span>Read-Only AI Code Reviewer</span>
          </div>
          <div className="flex items-center gap-5">
            <a href="#sandbox" className="hover:text-slate-900 transition-colors">
              Sandbox
            </a>
            <a href="#pipeline" className="hover:text-slate-900 transition-colors">
              Pipeline
            </a>
            <a href="#explorer" className="hover:text-slate-900 transition-colors">
              Explorer
            </a>
            <a href="#scoring" className="hover:text-slate-900 transition-colors">
              Scoring
            </a>
            <a href="#safety" className="hover:text-slate-900 transition-colors">
              Safety
            </a>
          </div>
        </div>
      </footer>

      {/* Sign-In Modal (only when signed out) */}
      <AnimatePresence>
        {authModalOpen && !isTourMode && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="auth-modal-title"
            onClick={(e) => {
              if (e.target === e.currentTarget) setAuthModalOpen(false);
            }}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.97, y: 6 }}
              transition={{ duration: 0.2, ease: MOTION_EASE_OUT }}
              className="w-full max-w-md rounded-2xl bg-white border border-slate-200 shadow-2xl p-6 space-y-5"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 id="auth-modal-title" className="font-display text-xl font-bold text-slate-900">
                    Sign in to Trayistats
                  </h2>
                  <p className="text-xs text-slate-600 mt-1">
                    Access your read-only code review workspace and connected repositories.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setAuthModalOpen(false)}
                  aria-label="Close sign in dialog"
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-3">
                <button
                  type="button"
                  disabled={googleLoading || githubLoading}
                  onClick={() => void handleGoogle()}
                  className="w-full inline-flex items-center justify-center gap-2.5 px-4 py-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold transition-colors disabled:opacity-50"
                >
                  {googleLoading ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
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
                  className="w-full inline-flex items-center justify-center gap-2.5 px-4 py-3 rounded-xl bg-white hover:bg-slate-50 text-slate-900 text-sm font-semibold border border-slate-200 transition-colors disabled:opacity-50"
                >
                  {githubLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <GitHubMark />}
                  <span>
                    {githubLoading
                      ? 'Connecting GitHub...'
                      : githubStatus.oauthConfigured
                        ? 'Continue with GitHub'
                        : 'Continue with GitHub (OAuth)'}
                  </span>
                </button>
              </div>

              {combinedError && (
                <div
                  role="alert"
                  className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800 flex items-start gap-2"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
                  <span>{combinedError}</span>
                </div>
              )}

              <p className="text-[11px] text-slate-500 text-center">
                Strict read-only advisory · Trayistats never pushes commits or merges PRs.
              </p>
            </motion.div>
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
            className="fixed bottom-6 right-6 z-40 inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold shadow-lg border border-white/10"
          >
            <ArrowUp className="w-3.5 h-3.5" />
            Top
          </motion.button>
        )}
      </AnimatePresence>
    </div>
  );
};
