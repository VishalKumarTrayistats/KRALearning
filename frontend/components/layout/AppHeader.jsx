import React, { useEffect, useRef, useState } from 'react';
import {
  Bell,
  Check,
  ChevronRight,
  Cloud,
  Cpu,
  ExternalLink,
  HelpCircle,
  LogIn,
  LogOut,
  Menu,
  Plus,
  RefreshCw,
  Search,
  Shield,
  X,
} from 'lucide-react';
import { useApp } from '../../context/AppContext.jsx';
import { formatRelativeTime } from '../../utils/formatters.js';
import { DaisyThemeSwitcher } from '../common/DaisyThemeSwitcher.jsx';

function formatTokenShort(tokens) {
  if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(tokens % 1_000_000 === 0 ? 0 : 1)}M`;
  if (tokens >= 1_000) return `${(tokens / 1_000).toFixed(tokens >= 10_000 ? 0 : 1)}K`;
  return tokens.toLocaleString();
}

function formatResetCountdown(resetAt) {
  if (!resetAt) return 'Waiting for GitHub sync';
  const diffMs = new Date(resetAt).getTime() - Date.now();
  if (!Number.isFinite(diffMs) || diffMs <= 0) return 'Resets now';
  const mins = Math.ceil(diffMs / 60_000);
  if (mins >= 60) {
    const hrs = Math.floor(mins / 60);
    const remMins = mins % 60;
    return `Resets in ${hrs}h ${remMins}m`;
  }
  return `Resets in ${mins}m`;
}

const PAGE_LABELS = {
  dashboard: 'Dashboard',
  'pull-requests': 'Pull Requests',
  'pr-detail': 'Pull Requests',
  repositories: 'Repositories',
  brain: 'Review Rules',
  'review-history': 'Pull Requests',
  analytics: 'Analytics',
  developers: 'Team',
  team: 'Team',
  integrations: 'Settings',
  settings: 'Settings',
  docs: 'Docs',
};

export const AppHeader = ({ onOpenMobileNav, onOpenNewReview }) => {
  const {
    activePage,
    selectedPrId,
    pullRequests,
    findings,
    repositories,
    navigate,
    notifications,
    markNotificationRead,
    markAllNotificationsRead,
    supabaseUser,
    isAuthenticated,
    githubStatus,
    aiHealth,
    quotaStatus,
    reviewJobs,
    queueMetrics,
    setQueueDrawerOpen,
    refreshAiHealth,
    cloudSynced,
    currentRole,
    currentUserName,
    currentUserSubtitle,
    currentUserInitials,
    signInWithGoogle,
    signOut,
    switchPreviewRole,
  } = useApp();

  const [statusOpen, setStatusOpen] = useState(false);
  const [refreshingQuota, setRefreshingQuota] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [quickQuery, setQuickQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const searchInputRef = useRef(null);

  useEffect(() => {
    const handleKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, []);

  const unreadCount = notifications.filter((n) => !n.read).length;
  const activePr = activePage === 'pr-detail' ? pullRequests.find((p) => p.id === selectedPrId) : null;

  const activeJobsCount = reviewJobs.filter((j) => j.status === 'processing').length;
  const queuedJobsCount = reviewJobs.filter((j) => j.status === 'queued').length;
  const maxQueueConcurrency = Math.min(2, Math.max(1, queueMetrics?.maxConcurrency ?? 2));

  const trimmedQuery = quickQuery.trim().toLowerCase();
  const matchedPrs = trimmedQuery
    ? pullRequests
        .filter(
          (p) =>
            p.title.toLowerCase().includes(trimmedQuery) ||
            p.repoName.toLowerCase().includes(trimmedQuery) ||
            `#${p.prNumber}`.includes(trimmedQuery),
        )
        .slice(0, 4)
    : [];
  const matchedFindings = trimmedQuery
    ? findings
        .filter(
          (f) =>
            f.title.toLowerCase().includes(trimmedQuery) ||
            f.filePath.toLowerCase().includes(trimmedQuery),
        )
        .slice(0, 3)
    : [];
  const matchedRepos = trimmedQuery
    ? repositories.filter((r) => r.fullName.toLowerCase().includes(trimmedQuery)).slice(0, 3)
    : [];

  const ghQuota = quotaStatus?.githubQuota ?? null;
  const ghSynced = Boolean(ghQuota?.synced && ghQuota.limit !== null && ghQuota.remaining !== null);
  const ghLimit = ghQuota?.limit ?? null;
  const ghRemaining = ghQuota?.remaining ?? null;
  const ghPct =
    ghSynced && ghLimit && ghLimit > 0 && ghRemaining !== null
      ? Math.max(0, Math.min(100, Math.round((ghRemaining / ghLimit) * 100)))
      : null;
  const ghCacheSaved = (ghQuota?.etagHits304 ?? 0) + (ghQuota?.cacheHits ?? 0);
  const ghAuthenticated = Boolean(quotaStatus?.githubAuthenticated || githubStatus.connected);

  const gm = quotaStatus?.geminiPacer ?? null;
  const keyPool = aiHealth?.keyPool ?? null;
  const poolHasHealthyKeys = Boolean(keyPool && keyPool.totalHealthy > 0);
  const apiReqLastMin = gm?.requestsLastMinute ?? 0;
  const apiTokensLastMin = gm?.actualTokensLastMinute ?? 0;
  const apiTotalRequests = gm?.totalRequestsObserved ?? aiHealth?.totalRequests ?? 0;
  const apiTotalTokens =
    (gm?.totalPromptTokensObserved ?? aiHealth?.totalPromptTokens ?? 0) +
    (gm?.totalOutputTokensObserved ?? aiHealth?.totalOutputTokens ?? 0);
  const apiRateLimited = Boolean(
    aiHealth?.status === 'cooldown' || (!poolHasHealthyKeys && gm?.rateLimited),
  );

  const quotaSeverity =
    apiRateLimited || (ghPct !== null && ghPct <= 5)
      ? 'critical'
      : aiHealth?.status === 'degraded' || aiHealth?.status === 'unconfigured' || (ghPct !== null && ghPct <= 20)
        ? 'warning'
        : 'healthy';

  const statusDotClass =
    quotaSeverity === 'critical'
      ? 'bg-red-500'
      : quotaSeverity === 'warning'
        ? 'bg-amber-500'
        : 'bg-emerald-500';

  const handleRefreshQuota = async () => {
    setRefreshingQuota(true);
    try {
      await refreshAiHealth(true);
    } finally {
      setRefreshingQuota(false);
    }
  };

  return (
    <>
      <header className="h-14 bg-base-100/95 text-base-content backdrop-blur-sm border-b border-base-300 px-3 sm:px-4 lg:px-6 flex items-center justify-between gap-2 sm:gap-3 sticky top-0 z-30">
        {/* Left: Mobile Menu + Breadcrumb (non-dashboard) + Global Search */}
        <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
          <button
            type="button"
            onClick={onOpenMobileNav}
            aria-label="Open navigation menu"
            className="lg:hidden btn btn-ghost btn-sm btn-square -ml-1 sm:-ml-2 shrink-0"
          >
            <Menu className="w-5 h-5" />
          </button>

          {activePr ? (
            <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-sm min-w-0">
              <button
                type="button"
                onClick={() => navigate('pull-requests')}
                className="font-medium text-base-content/70 hover:text-base-content truncate whitespace-nowrap"
              >
                {PAGE_LABELS[activePage]}
              </button>
              <ChevronRight className="w-4 h-4 text-base-content/40 shrink-0" />
              <span className="font-semibold text-base-content font-mono tabular-nums whitespace-nowrap">
                #{activePr.prNumber}
              </span>
              <span className="hidden md:inline text-base-content/60 truncate max-w-xs">
                {activePr.title}
              </span>
            </nav>
          ) : (
            <div className="relative w-full max-w-md hidden sm:block">
              <label className="input input-bordered input-sm h-9 w-full bg-base-200/70 border-base-300 flex items-center gap-2 focus-within:bg-base-100">
                <Search className="w-4 h-4 text-base-content/45 shrink-0 pointer-events-none" />
                <input
                  ref={searchInputRef}
                  type="search"
                  value={quickQuery}
                  onFocus={() => setSearchFocused(true)}
                  onBlur={() => setTimeout(() => setSearchFocused(false), 160)}
                  onChange={(e) => setQuickQuery(e.target.value)}
                  placeholder="Search repositories, PRs, issues..."
                  aria-label="Search repositories, pull requests, and issues"
                  className="grow text-xs sm:text-sm text-base-content placeholder:text-base-content/45"
                />
                <kbd className="kbd kbd-xs font-mono text-base-content/60 bg-base-100 border-base-300">
                  ⌘ K
                </kbd>
              </label>

              {searchFocused && trimmedQuery.length > 0 && (
                <div className="absolute left-0 right-0 mt-1.5 bg-base-100 border border-base-300 rounded-box shadow-xl z-40 overflow-hidden divide-y divide-base-200">
                  {matchedPrs.length === 0 && matchedFindings.length === 0 && matchedRepos.length === 0 ? (
                    <div className="px-4 py-3 text-xs text-base-content/60">
                      No matching PRs, issues, or repositories.
                    </div>
                  ) : (
                    <>
                      {matchedPrs.map((pr) => (
                        <button
                          key={pr.id}
                          type="button"
                          onMouseDown={() => {
                            setQuickQuery('');
                            navigate('pr-detail', pr.id);
                          }}
                          className="w-full text-left px-4 py-2.5 hover:bg-base-200 flex items-center justify-between gap-2 text-xs"
                        >
                          <span className="truncate font-medium text-base-content">
                            <span className="font-mono text-base-content/55 mr-1.5">#{pr.prNumber}</span>
                            {pr.title}
                          </span>
                          <span className="font-mono text-[11px] text-base-content/50 shrink-0">{pr.repoName}</span>
                        </button>
                      ))}
                      {matchedRepos.map((repo) => (
                        <button
                          key={repo.id}
                          type="button"
                          onMouseDown={() => {
                            setQuickQuery('');
                            navigate('repositories');
                          }}
                          className="w-full text-left px-4 py-2.5 hover:bg-base-200 flex items-center justify-between gap-2 text-xs"
                        >
                          <span className="font-mono font-medium text-base-content truncate">{repo.fullName}</span>
                          <span className="text-[11px] text-base-content/50 shrink-0">Repository</span>
                        </button>
                      ))}
                      {matchedFindings.map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          onMouseDown={() => {
                            setQuickQuery('');
                            navigate('pr-detail', f.prId);
                          }}
                          className="w-full text-left px-4 py-2.5 hover:bg-base-200 flex items-center justify-between gap-2 text-xs"
                        >
                          <span className="truncate text-base-content/85">{f.title}</span>
                          <span className="font-mono text-[11px] text-base-content/50 shrink-0">{f.filePath}</span>
                        </button>
                      ))}
                    </>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right: Live Queue Scene Trigger, Real-Time Quota, Notifications, Theme, Help, Profile, Primary Action */}
        <div className="flex items-center gap-1 sm:gap-2 shrink-0">
          {/* Compact Status Pill (click for Queue, GitHub & AI details) */}
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setStatusOpen((v) => !v);
                setNotifOpen(false);
                setProfileOpen(false);
              }}
              aria-label={`Live status: GitHub ${
                ghSynced && ghRemaining !== null && ghLimit !== null
                  ? `${ghRemaining} of ${ghLimit} requests left`
                  : 'syncing'
              }, AI Pool ${apiRateLimited ? 'all keys rate limited' : `${keyPool?.totalHealthy ?? 1} healthy keys`}`}
              className="btn btn-ghost btn-sm h-8 px-2.5 gap-2 border border-base-300 bg-base-100 hover:bg-base-200 text-xs font-medium text-base-content/80 whitespace-nowrap"
            >
              <span className={`w-2 h-2 rounded-full shrink-0 ${statusDotClass}`} />
              <span className="hidden sm:inline">
                {activeJobsCount > 0
                  ? `Reviewing (${activeJobsCount}/${maxQueueConcurrency})`
                  : apiRateLimited
                    ? 'AI Rate Limited'
                    : quotaSeverity === 'warning'
                      ? 'Check Setup'
                      : 'Ready'}
              </span>
              <span className="sm:hidden">Status</span>
            </button>

            {statusOpen && (
              <div className="absolute right-0 mt-2 w-80 sm:w-96 bg-base-100 text-base-content border border-base-300 rounded-box shadow-xl z-40 overflow-hidden">
                <div className="px-4 py-3 border-b border-base-300 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className={`w-2 h-2 rounded-full ${statusDotClass}`} />
                    <span className="text-sm font-semibold text-base-content">Real-Time GitHub &amp; AI Failover Pool</span>
                  </div>
                  <button
                    type="button"
                    disabled={refreshingQuota}
                    onClick={() => void handleRefreshQuota()}
                    className="btn btn-ghost btn-xs text-primary gap-1 disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${refreshingQuota ? 'animate-spin' : ''}`} />
                    Sync Now
                  </button>
                </div>

                <div className="p-4 space-y-4 text-xs">
                  {/* Live GitHub Request Limit */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-base-content">GitHub Req Limit (Live)</span>
                      <span className="font-mono font-semibold text-base-content tabular-nums">
                        {ghSynced && ghRemaining !== null && ghLimit !== null
                          ? `${ghRemaining.toLocaleString()} / ${ghLimit.toLocaleString()} req/hr`
                          : 'Syncing with GitHub…'}
                      </span>
                    </div>
                    <progress
                      className={`progress w-full h-1.5 ${
                        ghPct === null
                          ? ''
                          : ghPct <= 10
                            ? 'progress-error'
                            : ghPct <= 25
                              ? 'progress-warning'
                              : 'progress-success'
                      }`}
                      value={ghPct ?? 0}
                      max={100}
                    />
                    <div className="flex items-center justify-between text-[11px] text-base-content/60 tabular-nums">
                      <span>{formatResetCountdown(ghQuota?.resetAt ?? null)}</span>
                      <span>
                        {ghQuota?.source === 'github_rate_limit_api'
                          ? 'Live · /rate_limit'
                          : ghQuota?.source === 'github_response_headers'
                            ? 'Live · GitHub headers'
                            : 'Unsynced'}{' '}
                        · {ghCacheSaved} cached
                      </span>
                    </div>
                    {!ghAuthenticated && (
                      <div className="alert alert-warning alert-soft text-[11px] py-2 px-3">
                        Showing live unauthenticated IP quota (60/hr). Connect GitHub OAuth for your live 5,000/hr quota.
                      </div>
                    )}
                  </div>

                  {/* Live 10-Gemini + 10-OpenAI Key Pool & Model Failover Status */}
                  <div className="space-y-2 pt-3 border-t border-base-300">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-base-content">
                        Multi-Key &amp; Model Failover Pool
                      </span>
                      <span
                        className={`font-semibold ${
                          apiRateLimited
                            ? 'text-error'
                            : aiHealth?.configured
                              ? 'text-success'
                              : 'text-warning'
                        }`}
                      >
                        {apiRateLimited
                          ? 'All Keys in Cooldown'
                          : aiHealth?.configured
                            ? `${keyPool?.totalHealthy ?? 1}/${keyPool?.totalConfigured ?? 1} Keys Healthy`
                            : 'Unconfigured'}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div className="bg-base-200 border border-base-300 rounded-lg px-2.5 py-2">
                        <span className="text-[10px] font-medium text-base-content/60 block">
                          Gemini Pool (Max 10)
                        </span>
                        <span className="font-mono font-semibold text-base-content tabular-nums mt-0.5 block">
                          {keyPool?.geminiHealthy ?? (aiHealth?.configured ? 1 : 0)}/
                          {keyPool?.geminiConfigured ?? (aiHealth?.configured ? 1 : 0)} healthy
                        </span>
                      </div>
                      <div className="bg-base-200 border border-base-300 rounded-lg px-2.5 py-2">
                        <span className="text-[10px] font-medium text-base-content/60 block">
                          OpenAI Pool (Max 10)
                        </span>
                        <span className="font-mono font-semibold text-base-content tabular-nums mt-0.5 block">
                          {keyPool?.openaiHealthy ?? 0}/{keyPool?.openaiConfigured ?? 0} healthy
                        </span>
                      </div>
                    </div>

                    <div className="bg-base-200 border border-base-300 rounded-lg px-2.5 py-2 space-y-1">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-base-content/60">Active Key &amp; Model:</span>
                        <span className="font-mono font-semibold text-base-content">
                          {aiHealth?.activeKeySlot || 'Gemini Key #1'} · {aiHealth?.activeModel || 'gemini-4-hydrogen'}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-base-content/60">Auto-Failover Switches:</span>
                        <span className="font-mono font-semibold text-primary tabular-nums">
                          {aiHealth?.failoverSwitchCount ?? 0} switch(es)
                        </span>
                      </div>
                      {aiHealth?.lastFailoverEvent && (
                        <div className="alert alert-info alert-soft text-[11px] py-1.5 px-2 mt-1">
                          {aiHealth.lastFailoverEvent}
                        </div>
                      )}
                    </div>

                    <div className="grid grid-cols-2 gap-2 pt-0.5">
                      <div className="bg-base-200 border border-base-300 rounded-lg px-2.5 py-1.5">
                        <span className="text-[10px] font-medium text-base-content/60 block">Live (Last 60s)</span>
                        <span className="font-mono font-semibold text-base-content tabular-nums mt-0.5 block">
                          {apiReqLastMin} req · {formatTokenShort(apiTokensLastMin)} tok
                        </span>
                      </div>
                      <div className="bg-base-200 border border-base-300 rounded-lg px-2.5 py-1.5">
                        <span className="text-[10px] font-medium text-base-content/60 block">Session Actual</span>
                        <span className="font-mono font-semibold text-base-content tabular-nums mt-0.5 block">
                          {apiTotalRequests} req · {formatTokenShort(apiTotalTokens)} tok
                        </span>
                      </div>
                    </div>
                    {apiRateLimited && gm?.lastRateLimitError && (
                      <div className="alert alert-error alert-soft text-[11px] py-2 px-3">
                        {gm.lastRateLimitError}
                      </div>
                    )}
                    <div className="flex items-center justify-between gap-2 text-[11px] text-base-content/60">
                      <span>Auto-rotates on 429/503 across Gemini &amp; OpenAI.</span>
                      <a
                        href="https://ai.dev/usage?tab=rate-limit"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-medium text-primary hover:underline whitespace-nowrap"
                      >
                        AI Studio Quota
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                  </div>

                  {/* Queue & Provider Footer */}
                  <div className="pt-3 border-t border-base-300 flex items-center justify-between gap-2 text-[11px] text-base-content/70">
                    <button
                      type="button"
                      onClick={() => {
                        setStatusOpen(false);
                        setQueueDrawerOpen(true);
                      }}
                      className="inline-flex items-center gap-1 font-medium text-base-content/80 hover:text-primary tabular-nums"
                    >
                      <Cpu className="w-3.5 h-3.5" />
                      Queue: {activeJobsCount}/{maxQueueConcurrency} active ({queuedJobsCount} waiting)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setStatusOpen(false);
                        navigate('settings');
                      }}
                      className="font-semibold text-primary hover:underline whitespace-nowrap"
                    >
                      Settings
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Notification Bell */}
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setNotifOpen((v) => !v);
                setStatusOpen(false);
                setProfileOpen(false);
              }}
              aria-label={`Notifications (${unreadCount} unread)`}
              className="btn btn-ghost btn-sm btn-square relative text-base-content/75"
            >
              <Bell className="w-[18px] h-[18px]" />
              {unreadCount > 0 && (
                <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-error" />
              )}
            </button>

            {notifOpen && (
              <div className="absolute right-0 mt-2 w-80 bg-base-100 text-base-content border border-base-300 rounded-box shadow-xl z-40 overflow-hidden">
                <div className="px-4 py-3 border-b border-base-300 flex items-center justify-between">
                  <span className="text-sm font-semibold text-base-content">Notifications</span>
                  {unreadCount > 0 && (
                    <button
                      type="button"
                      onClick={markAllNotificationsRead}
                      className="btn btn-ghost btn-xs text-primary"
                    >
                      Mark all read
                    </button>
                  )}
                </div>
                <div className="max-h-72 overflow-y-auto divide-y divide-base-200">
                  {notifications.map((n) => (
                    <button
                      key={n.id}
                      type="button"
                      onClick={() => {
                        markNotificationRead(n.id);
                        setNotifOpen(false);
                        if (n.linkPage === 'pr-detail' && n.linkPrId) {
                          navigate('pr-detail', n.linkPrId);
                        }
                      }}
                      className={`w-full text-left px-4 py-3 hover:bg-base-200 transition-colors ${
                        !n.read ? 'bg-primary/5' : ''
                      }`}
                    >
                      <p className="text-xs font-semibold text-base-content">{n.title}</p>
                      <p className="text-xs text-base-content/70 mt-0.5 line-clamp-2">{n.message}</p>
                      <p className="text-[11px] text-base-content/50 mt-1 tabular-nums">
                        {formatRelativeTime(n.createdAt)}
                      </p>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* DaisyUI Theme Switcher */}
          <DaisyThemeSwitcher variant="dropdown" />

          {/* Architecture & Scoring Guide */}
          <button
            type="button"
            onClick={() => setHelpOpen(true)}
            aria-label="Platform architecture and scoring documentation"
            className="btn btn-ghost btn-sm btn-square text-base-content/70"
          >
            <HelpCircle className="w-[18px] h-[18px]" />
          </button>

          {/* Profile Menu */}
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setProfileOpen((v) => !v);
                setStatusOpen(false);
                setNotifOpen(false);
              }}
              aria-label="Account and role menu"
              className="btn btn-ghost btn-sm rounded-full pl-1 pr-2.5 gap-2 text-base-content"
            >
              <span className="w-7 h-7 rounded-full bg-neutral text-neutral-content text-xs font-semibold flex items-center justify-center shrink-0">
                {currentUserInitials}
              </span>
              <span className="hidden md:inline text-xs font-semibold max-w-[120px] truncate">
                {currentUserName}
              </span>
            </button>

            {profileOpen && (
              <div className="absolute right-0 mt-2 w-72 bg-base-100 text-base-content border border-base-300 rounded-box shadow-xl z-40 p-4">
                <div className="pb-3 border-b border-base-300">
                  <p className="text-sm font-semibold text-base-content truncate">{currentUserName}</p>
                  <p className="text-xs text-base-content/60 mt-0.5 truncate">
                    {currentUserSubtitle} &middot; {currentRole}
                  </p>
                  {cloudSynced && (
                    <p className="text-xs text-success mt-1.5 flex items-center gap-1">
                      <Cloud className="w-3.5 h-3.5 shrink-0" />
                      Synced with Supabase PostgreSQL
                    </p>
                  )}
                  {githubStatus.connected && githubStatus.user && (
                    <p className="text-xs text-base-content/70 mt-1">
                      GitHub connected as <span className="font-mono font-medium">@{githubStatus.user.login}</span>
                    </p>
                  )}
                </div>

                {!supabaseUser && (
                  <div className="py-3 border-b border-base-300">
                    <p className="text-xs font-semibold text-base-content/80 mb-2 flex items-center gap-1.5">
                      <Shield className="w-3.5 h-3.5 text-base-content/50" />
                      Workspace RBAC Role
                    </p>
                    <div className="grid grid-cols-2 gap-1.5">
                      {(['Admin', 'Tech Lead', 'Reviewer', 'Developer']).map((role) => (
                        <button
                          key={role}
                          type="button"
                          onClick={() => switchPreviewRole(role)}
                          className={`btn btn-xs h-8 justify-between font-medium ${
                            currentRole === role
                              ? 'btn-primary btn-soft border border-primary/30'
                              : 'btn-ghost border border-base-300 bg-base-100'
                          }`}
                        >
                          <span>{role}</span>
                          {currentRole === role && <Check className="w-3 h-3" />}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="pt-3 space-y-2">
                  {!supabaseUser && (
                    <button
                      type="button"
                      onClick={() => {
                        setProfileOpen(false);
                        void signInWithGoogle();
                      }}
                      className="btn btn-primary btn-sm w-full gap-2 text-xs font-semibold"
                    >
                      <LogIn className="w-3.5 h-3.5" />
                      Enable Google Cloud Sync
                    </button>
                  )}
                  {isAuthenticated && (
                    <button
                      type="button"
                      onClick={() => {
                        setProfileOpen(false);
                        void signOut();
                      }}
                      className="btn btn-ghost btn-sm w-full gap-2 text-xs font-semibold bg-base-200 hover:bg-base-300"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      Sign Out
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          {onOpenNewReview && (
            <button
              type="button"
              onClick={onOpenNewReview}
              className="hidden sm:inline-flex btn btn-primary btn-sm gap-1.5 text-xs font-semibold whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              New Review
            </button>
          )}
        </div>
      </header>

      {/* Architecture & Scoring Reference Drawer */}
      {helpOpen && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="help-drawer-title"
        >
          <div className="bg-base-100 text-base-content w-full max-w-lg h-full shadow-2xl flex flex-col border-l border-base-300">
            <div className="px-6 py-4 border-b border-base-300 flex items-center justify-between">
              <h2 id="help-drawer-title" className="text-base font-bold text-base-content">
                Architecture &amp; Quality Scoring Reference
              </h2>
              <button
                type="button"
                onClick={() => setHelpOpen(false)}
                aria-label="Close reference guide"
                className="btn btn-ghost btn-xs btn-square"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-6 space-y-5 text-sm text-base-content/75">
              <div>
                <h3 className="font-semibold text-base-content">3-Level Read-Only Analysis</h3>
                <p className="mt-1">
                  Every pull request starts at 100 points across 8 axes (Security, Reliability &amp; Fault Tolerance,
                  Correctness, Modularity, Scalability, Code Quality, Testing, and Ops/Maintainability).
                  Findings are strictly advisory and never merge or approve PRs on GitHub.
                </p>
              </div>
              <div>
                <h3 className="font-semibold text-base-content">Max-2 Concurrent Queue Execution</h3>
                <p className="mt-1">
                  All PR and branch reviews run through a bounded async priority queue limited to at most
                  2 concurrent jobs so GitHub (5,000 req/hr) and Gemini quota remain protected under load.
                </p>
              </div>
              <div>
                <h3 className="font-semibold text-base-content">Security &amp; Prompt-Injection Defense</h3>
                <ul className="mt-1.5 list-disc pl-5 space-y-1">
                  <li>All Gemini SDK requests execute exclusively server-side via queued workers.</li>
                  <li>Untrusted diffs are sanitized for prompt-injection directives and secret leakage prior to AI submission.</li>
                  <li>GitHub requests strictly enforce HTTP GET/HEAD read-only policies.</li>
                </ul>
              </div>
              <div className="pt-3 border-t border-base-300">
                <button
                  type="button"
                  onClick={() => {
                    setHelpOpen(false);
                    navigate('docs');
                  }}
                  className="btn btn-primary btn-sm w-full"
                >
                  Open Full Documentation Center
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
