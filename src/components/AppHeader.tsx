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
import type { UserRole } from '../../shared/types';
import { NavPage, useApp } from '../context/AppContext';
import { formatRelativeTime } from '../utils/formatters';

function formatTokenShort(tokens: number): string {
  if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(tokens % 1_000_000 === 0 ? 0 : 1)}M`;
  if (tokens >= 1_000) return `${(tokens / 1_000).toFixed(tokens >= 10_000 ? 0 : 1)}K`;
  return tokens.toLocaleString();
}

function formatResetCountdown(resetAt: string | null): string {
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

const PAGE_LABELS: Record<NavPage, string> = {
  dashboard: 'Dashboard',
  'pull-requests': 'Pull Requests',
  'pr-detail': 'Pull Requests',
  issues: 'Issues & Findings',
  repositories: 'Repositories',
  'review-history': 'Review History',
  analytics: 'Analytics & Reports',
  developers: 'Developers',
  team: 'Team & Developers',
  integrations: 'Integrations',
  settings: 'Settings',
};

export const AppHeader: React.FC<{
  onOpenMobileNav: () => void;
  onOpenNewReview?: () => void;
}> = ({ onOpenMobileNav, onOpenNewReview }) => {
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
    firebaseUser,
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
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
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

  const quotaSeverity: 'healthy' | 'warning' | 'critical' =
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
      <header className="h-14 bg-white/95 backdrop-blur-sm border-b border-slate-200/80 px-4 lg:px-6 flex items-center justify-between gap-3 sticky top-0 z-30">
        {/* Left: Mobile Menu + Breadcrumb (non-dashboard) + Global Search */}
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <button
            type="button"
            onClick={onOpenMobileNav}
            aria-label="Open navigation menu"
            className="lg:hidden p-2 -ml-2 rounded-lg text-slate-600 hover:bg-slate-100"
          >
            <Menu className="w-5 h-5" />
          </button>

          {activePr ? (
            <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-sm min-w-0">
              <button
                type="button"
                onClick={() => navigate('pull-requests')}
                className="font-medium text-slate-600 hover:text-slate-900 truncate whitespace-nowrap"
              >
                {PAGE_LABELS[activePage]}
              </button>
              <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
              <span className="font-semibold text-slate-900 font-mono tabular-nums whitespace-nowrap">
                #{activePr.prNumber}
              </span>
              <span className="hidden md:inline text-slate-500 truncate max-w-xs">
                {activePr.title}
              </span>
            </nav>
          ) : (
            <div className="relative w-full max-w-md hidden sm:block">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={searchInputRef}
                type="search"
                value={quickQuery}
                onFocus={() => setSearchFocused(true)}
                onBlur={() => setTimeout(() => setSearchFocused(false), 160)}
                onChange={(e) => setQuickQuery(e.target.value)}
                placeholder="Search repositories, PRs, issues..."
                aria-label="Search repositories, pull requests, and issues"
                className="w-full h-9 pl-9 pr-14 text-xs sm:text-sm bg-slate-50/70 border border-slate-200 rounded-xl text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:ring-2 focus:ring-slate-900/10 focus:border-slate-300"
              />
              <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 px-1.5 py-0.5 text-[10px] font-mono text-slate-400 bg-white border border-slate-200 rounded">
                ⌘ K
              </span>

              {searchFocused && trimmedQuery.length > 0 && (
                <div className="absolute left-0 right-0 mt-1.5 bg-white border border-slate-200 rounded-xl shadow-xl z-40 overflow-hidden divide-y divide-slate-100">
                  {matchedPrs.length === 0 && matchedFindings.length === 0 && matchedRepos.length === 0 ? (
                    <div className="px-4 py-3 text-xs text-slate-500">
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
                          className="w-full text-left px-4 py-2.5 hover:bg-slate-50 flex items-center justify-between gap-2 text-xs"
                        >
                          <span className="truncate font-medium text-slate-800">
                            <span className="font-mono text-slate-500 mr-1.5">#{pr.prNumber}</span>
                            {pr.title}
                          </span>
                          <span className="font-mono text-[11px] text-slate-400 shrink-0">{pr.repoName}</span>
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
                          className="w-full text-left px-4 py-2.5 hover:bg-slate-50 flex items-center justify-between gap-2 text-xs"
                        >
                          <span className="font-mono font-medium text-slate-800 truncate">{repo.fullName}</span>
                          <span className="text-[11px] text-slate-400 shrink-0">Repository</span>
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
                          className="w-full text-left px-4 py-2.5 hover:bg-slate-50 flex items-center justify-between gap-2 text-xs"
                        >
                          <span className="truncate text-slate-700">{f.title}</span>
                          <span className="font-mono text-[11px] text-slate-400 shrink-0">{f.filePath}</span>
                        </button>
                      ))}
                    </>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right: Live Queue Scene Trigger, Real-Time Quota, Notifications, Help, Profile, Primary Action */}
        <div className="flex items-center gap-2 shrink-0">
          {/* Live Max-2 Queue Trigger */}
          <button
            type="button"
            onClick={() => {
              setQueueDrawerOpen(true);
              setStatusOpen(false);
              setNotifOpen(false);
              setProfileOpen(false);
            }}
            aria-label={`Open review queue (${activeJobsCount} of ${maxQueueConcurrency} running, ${queuedJobsCount} queued)`}
            className={`inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg border text-xs transition-colors whitespace-nowrap ${
              activeJobsCount > 0 || queuedJobsCount > 0
                ? 'border-blue-200 bg-blue-50/70 text-blue-800 hover:bg-blue-100/70'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            }`}
          >
            <Cpu
              className={`w-3.5 h-3.5 shrink-0 ${
                activeJobsCount > 0 ? 'text-blue-600 animate-pulse' : 'text-slate-400'
              }`}
            />
            <span className="font-mono font-semibold tabular-nums">
              Queue {activeJobsCount}/{maxQueueConcurrency}
              {queuedJobsCount > 0 ? ` (+${queuedJobsCount})` : ''}
            </span>
          </button>

          {/* Real-Time GitHub Req Limit & Live AI Failover Pool Status */}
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
              className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs text-slate-600 transition-colors"
            >
              <span className={`w-2 h-2 rounded-full shrink-0 ${statusDotClass}`} />
              <span className="hidden xl:inline-flex items-center gap-2 whitespace-nowrap">
                <span>
                  GitHub{' '}
                  <strong className="font-mono font-semibold text-slate-900 tabular-nums">
                    {ghSynced && ghRemaining !== null && ghLimit !== null
                      ? `${ghRemaining.toLocaleString()}/${ghLimit.toLocaleString()}`
                      : 'Syncing…'}
                  </strong>
                </span>
                <span className="w-px h-3.5 bg-slate-200" aria-hidden="true" />
                <span>
                  AI Pool{' '}
                  {apiRateLimited ? (
                    <strong className="font-semibold text-red-600">All Keys Cooldown</strong>
                  ) : (
                    <strong className="font-mono font-semibold text-slate-900 tabular-nums">
                      {keyPool ? `${keyPool.totalHealthy}/${keyPool.totalConfigured} keys` : '1/1 key'} · {apiReqLastMin} rpm
                    </strong>
                  )}
                </span>
              </span>
              <span className="xl:hidden font-medium text-slate-700">Quota</span>
            </button>

            {statusOpen && (
              <div className="absolute right-0 mt-2 w-80 sm:w-96 bg-white border border-slate-200 rounded-xl shadow-lg z-40 overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className={`w-2 h-2 rounded-full ${statusDotClass}`} />
                    <span className="text-sm font-semibold text-slate-900">Real-Time GitHub &amp; AI Failover Pool</span>
                  </div>
                  <button
                    type="button"
                    disabled={refreshingQuota}
                    onClick={() => void handleRefreshQuota()}
                    className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-700 disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${refreshingQuota ? 'animate-spin' : ''}`} />
                    Sync Now
                  </button>
                </div>

                <div className="p-4 space-y-4 text-xs">
                  {/* Live GitHub Request Limit */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-800">GitHub Req Limit (Live)</span>
                      <span className="font-mono font-semibold text-slate-900 tabular-nums">
                        {ghSynced && ghRemaining !== null && ghLimit !== null
                          ? `${ghRemaining.toLocaleString()} / ${ghLimit.toLocaleString()} req/hr`
                          : 'Syncing with GitHub…'}
                      </span>
                    </div>
                    <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all ${
                          ghPct === null
                            ? 'bg-slate-300'
                            : ghPct <= 10
                              ? 'bg-red-500'
                              : ghPct <= 25
                                ? 'bg-amber-500'
                                : 'bg-emerald-500'
                        }`}
                        style={{ width: `${ghPct ?? 0}%` }}
                      />
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-slate-500 tabular-nums">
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
                      <p className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-md px-2.5 py-1.5">
                        Showing live unauthenticated IP quota (60/hr). Connect GitHub OAuth for your live 5,000/hr quota.
                      </p>
                    )}
                  </div>

                  {/* Live 10-Gemini + 10-OpenAI Key Pool & Model Failover Status */}
                  <div className="space-y-2 pt-3 border-t border-slate-100">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-800">
                        Multi-Key &amp; Model Failover Pool
                      </span>
                      <span
                        className={`font-semibold ${
                          apiRateLimited
                            ? 'text-red-600'
                            : aiHealth?.configured
                              ? 'text-emerald-700'
                              : 'text-amber-700'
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
                      <div className="bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-2">
                        <span className="text-[10px] uppercase tracking-wide text-slate-500 block">
                          Gemini Pool (Max 10)
                        </span>
                        <span className="font-mono font-semibold text-slate-900 tabular-nums mt-0.5 block">
                          {keyPool?.geminiHealthy ?? (aiHealth?.configured ? 1 : 0)}/
                          {keyPool?.geminiConfigured ?? (aiHealth?.configured ? 1 : 0)} healthy
                        </span>
                      </div>
                      <div className="bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-2">
                        <span className="text-[10px] uppercase tracking-wide text-slate-500 block">
                          OpenAI Pool (Max 10)
                        </span>
                        <span className="font-mono font-semibold text-slate-900 tabular-nums mt-0.5 block">
                          {keyPool?.openaiHealthy ?? 0}/{keyPool?.openaiConfigured ?? 0} healthy
                        </span>
                      </div>
                    </div>

                    <div className="bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-2 space-y-1">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-slate-500">Active Key &amp; Model:</span>
                        <span className="font-mono font-semibold text-slate-900">
                          {aiHealth?.activeKeySlot || 'Gemini Key #1'} · {aiHealth?.activeModel || 'gemini-4-hydrogen'}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-slate-500">Auto-Failover Switches:</span>
                        <span className="font-mono font-semibold text-blue-700 tabular-nums">
                          {aiHealth?.failoverSwitchCount ?? 0} switch(es)
                        </span>
                      </div>
                      {aiHealth?.lastFailoverEvent && (
                        <p className="text-[11px] text-blue-800 bg-blue-50 border border-blue-200 rounded px-2 py-1 mt-1">
                          {aiHealth.lastFailoverEvent}
                        </p>
                      )}
                    </div>

                    <div className="grid grid-cols-2 gap-2 pt-0.5">
                      <div className="bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5">
                        <span className="text-[10px] uppercase tracking-wide text-slate-500 block">Live (Last 60s)</span>
                        <span className="font-mono font-semibold text-slate-900 tabular-nums mt-0.5 block">
                          {apiReqLastMin} req · {formatTokenShort(apiTokensLastMin)} tok
                        </span>
                      </div>
                      <div className="bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5">
                        <span className="text-[10px] uppercase tracking-wide text-slate-500 block">Session Actual</span>
                        <span className="font-mono font-semibold text-slate-900 tabular-nums mt-0.5 block">
                          {apiTotalRequests} req · {formatTokenShort(apiTotalTokens)} tok
                        </span>
                      </div>
                    </div>
                    {apiRateLimited && gm?.lastRateLimitError && (
                      <p className="text-[11px] text-red-700 bg-red-50 border border-red-200 rounded-md px-2.5 py-1.5">
                        {gm.lastRateLimitError}
                      </p>
                    )}
                    <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                      <span>Auto-rotates on 429/503 across Gemini &amp; OpenAI.</span>
                      <a
                        href="https://ai.dev/usage?tab=rate-limit"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-medium text-blue-600 hover:text-blue-700 whitespace-nowrap"
                      >
                        AI Studio Quota
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                  </div>

                  {/* Queue & Provider Footer */}
                  <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2 text-[11px] text-slate-600">
                    <span className="tabular-nums">
                      Queue: {queuedJobsCount} queued · {activeJobsCount}/{maxQueueConcurrency} active ·{' '}
                      {gm?.reviewCacheHitRatePct ?? 0}% SHA cache
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setStatusOpen(false);
                        navigate('settings');
                      }}
                      className="font-semibold text-blue-600 hover:text-blue-700 whitespace-nowrap"
                    >
                      Provider Health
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
              className="relative p-2 rounded-lg text-slate-600 hover:bg-slate-100 transition-colors"
            >
              <Bell className="w-[18px] h-[18px]" />
              {unreadCount > 0 && (
                <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-red-600" />
              )}
            </button>

            {notifOpen && (
              <div className="absolute right-0 mt-2 w-80 bg-white border border-slate-200 rounded-xl shadow-lg z-40 overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
                  <span className="text-sm font-semibold text-slate-900">Notifications</span>
                  {unreadCount > 0 && (
                    <button
                      type="button"
                      onClick={markAllNotificationsRead}
                      className="text-xs font-medium text-blue-600 hover:text-blue-700"
                    >
                      Mark all read
                    </button>
                  )}
                </div>
                <div className="max-h-72 overflow-y-auto divide-y divide-slate-100">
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
                      className={`w-full text-left px-4 py-3 hover:bg-slate-50 transition-colors ${
                        !n.read ? 'bg-blue-50/40' : ''
                      }`}
                    >
                      <p className="text-xs font-semibold text-slate-900">{n.title}</p>
                      <p className="text-xs text-slate-600 mt-0.5 line-clamp-2">{n.message}</p>
                      <p className="text-[11px] text-slate-400 mt-1 tabular-nums">
                        {formatRelativeTime(n.createdAt)}
                      </p>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Architecture & Scoring Guide */}
          <button
            type="button"
            onClick={() => setHelpOpen(true)}
            aria-label="Platform architecture and scoring documentation"
            className="p-2 rounded-lg text-slate-600 hover:bg-slate-100 transition-colors"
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
              className="inline-flex items-center gap-2 pl-1 pr-2 py-1 rounded-full hover:bg-slate-100 transition-colors"
            >
              <span className="w-7 h-7 rounded-full bg-slate-900 text-white text-xs font-semibold flex items-center justify-center shrink-0">
                {currentUserInitials}
              </span>
              <span className="hidden md:inline text-xs font-semibold text-slate-800 max-w-[120px] truncate">
                {currentUserName}
              </span>
            </button>

            {profileOpen && (
              <div className="absolute right-0 mt-2 w-72 bg-white border border-slate-200 rounded-xl shadow-lg z-40 p-4">
                <div className="pb-3 border-b border-slate-100">
                  <p className="text-sm font-semibold text-slate-900 truncate">{currentUserName}</p>
                  <p className="text-xs text-slate-500 mt-0.5 truncate">
                    {currentUserSubtitle} &middot; {currentRole}
                  </p>
                  {cloudSynced && (
                    <p className="text-xs text-emerald-700 mt-1.5 flex items-center gap-1">
                      <Cloud className="w-3.5 h-3.5 shrink-0" />
                      Synced with Firebase Firestore
                    </p>
                  )}
                  {githubStatus.connected && githubStatus.user && (
                    <p className="text-xs text-slate-600 mt-1">
                      GitHub connected as <span className="font-mono font-medium">@{githubStatus.user.login}</span>
                    </p>
                  )}
                </div>

                {!firebaseUser && (
                  <div className="py-3 border-b border-slate-100">
                    <p className="text-xs font-semibold text-slate-700 mb-2 flex items-center gap-1.5">
                      <Shield className="w-3.5 h-3.5 text-slate-400" />
                      Workspace RBAC Role
                    </p>
                    <div className="grid grid-cols-2 gap-1.5">
                      {(['Admin', 'Tech Lead', 'Reviewer', 'Developer'] as UserRole[]).map((role) => (
                        <button
                          key={role}
                          type="button"
                          onClick={() => switchPreviewRole(role)}
                          className={`px-2 py-1.5 rounded-md text-xs font-medium flex items-center justify-between border transition-colors ${
                            currentRole === role
                              ? 'bg-blue-50 border-blue-200 text-blue-700'
                              : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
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
                  {!firebaseUser && (
                    <button
                      type="button"
                      onClick={() => {
                        setProfileOpen(false);
                        void signInWithGoogle();
                      }}
                      className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors"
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
                      className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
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
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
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
          className="fixed inset-0 z-50 flex justify-end bg-slate-900/40"
          role="dialog"
          aria-modal="true"
          aria-labelledby="help-drawer-title"
        >
          <div className="bg-white w-full max-w-lg h-full shadow-2xl flex flex-col border-l border-slate-200">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 id="help-drawer-title" className="text-base font-bold text-slate-900">
                Architecture & Quality Scoring Reference
              </h2>
              <button
                type="button"
                onClick={() => setHelpOpen(false)}
                aria-label="Close reference guide"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-6 space-y-5 text-sm text-slate-600">
              <div>
                <h3 className="font-semibold text-slate-900">3-Level Read-Only Analysis (v1.3.0)</h3>
                <p className="mt-1">
                  Every pull request starts at 100 points across 8 axes (Security, Reliability &amp; Fault Tolerance,
                  Correctness, Modularity, Scalability, Code Quality, Testing, and Ops/Maintainability).
                  Findings are strictly advisory and never merge or approve PRs on GitHub.
                </p>
              </div>
              <div>
                <h3 className="font-semibold text-slate-900">Max-2 Concurrent Queue Execution</h3>
                <p className="mt-1">
                  All PR and branch reviews run through a bounded async priority queue limited to at most
                  2 concurrent jobs so GitHub (5,000 req/hr) and Gemini quota remain protected under load.
                </p>
              </div>
              <div>
                <h3 className="font-semibold text-slate-900">Security & Prompt-Injection Defense</h3>
                <ul className="mt-1.5 list-disc pl-5 space-y-1">
                  <li>All Gemini SDK requests execute exclusively server-side via queued workers.</li>
                  <li>Untrusted diffs are sanitized for prompt-injection directives and secret leakage prior to AI submission.</li>
                  <li>GitHub requests strictly enforce HTTP GET/HEAD read-only policies.</li>
                </ul>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
