import React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  BarChart3,
  BookOpen,
  Brain,
  Building2,
  Compass,
  Cpu,
  FolderGit2,
  GitPullRequest,
  Home,
  Settings,
  Users,
  X,
} from 'lucide-react';
import { useApp } from '../../context/AppContext.jsx';
import { MOTION_EASE_OUT } from '../../utils/motionHelpers.js';
import { TrayistatsBrandLogo } from '../common/TechBrandVisuals.jsx';

export const AppSidebar = ({
  mobileOpen,
  onCloseMobile,
  onOpenProductTour,
}) => {
  const {
    activePage,
    navigate,
    pullRequests,
    settings,
    reviewJobs,
    queueMetrics,
    setQueueDrawerOpen,
    brainTips,
  } = useApp();

  const openPrCount = pullRequests.filter(
    (p) => p.outcome === 'open' || p.outcome === 'changes_requested',
  ).length;
  const pendingBrainTipsCount = brainTips.filter((t) => t.status === 'pending').length;

  const activeCount = reviewJobs.filter((j) => j.status === 'processing').length;
  const queuedCount = reviewJobs.filter((j) => j.status === 'queued').length;
  const maxSlots = Math.min(2, Math.max(1, queueMetrics?.maxConcurrency ?? 2));
  const workerLoadPct = Math.min(100, Math.round((activeCount / maxSlots) * 100));

  const navSections = [
    {
      label: 'Core',
      items: [
        { id: 'dashboard', label: 'Dashboard', icon: <Home className="w-4 h-4" /> },
        {
          id: 'pull-requests',
          label: 'Pull Requests',
          icon: <GitPullRequest className="w-4 h-4" />,
          badge: openPrCount > 0 ? openPrCount : undefined,
          matches: ['pull-requests', 'pr-detail', 'review-history'],
        },
        { id: 'repositories', label: 'Repositories', icon: <FolderGit2 className="w-4 h-4" /> },
      ],
    },
    {
      label: 'Insights',
      items: [
        {
          id: 'brain',
          label: 'Review Rules',
          icon: <Brain className="w-4 h-4" />,
          badge: pendingBrainTipsCount > 0 ? pendingBrainTipsCount : undefined,
        },
        { id: 'analytics', label: 'Analytics', icon: <BarChart3 className="w-4 h-4" /> },
        {
          id: 'developers',
          label: 'Team',
          icon: <Users className="w-4 h-4" />,
          matches: ['developers', 'team'],
        },
      ],
    },
    {
      label: 'System',
      items: [
        {
          id: 'settings',
          label: 'Settings',
          icon: <Settings className="w-4 h-4" />,
          matches: ['settings', 'integrations'],
        },
        { id: 'docs', label: 'Docs', icon: <BookOpen className="w-4 h-4" /> },
      ],
    },
  ];

  const handleNav = (id) => {
    navigate(id);
    onCloseMobile();
  };

  const sidebarContent = (
    <div className="flex flex-col h-full bg-base-100 text-base-content select-none">
      {/* Brand Header */}
      <div className="h-14 px-3.5 flex items-center justify-between border-b border-base-300 shrink-0">
        <button
          type="button"
          onClick={() => handleNav('dashboard')}
          className="flex items-center gap-2 text-left focus:outline-none min-w-0"
        >
          <TrayistatsBrandLogo size="sm" />
          <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-md border border-base-300 bg-base-200 text-base-content/75 shrink-0">
            {settings.plan === 'Enterprise' || settings.plan === 'Pro Plan' ? 'Pro' : settings.plan.replace(/\s+Plan$/i, '')}
          </span>
        </button>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close navigation"
          className="lg:hidden btn btn-ghost btn-xs btn-square"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Primary Navigation */}
      <nav aria-label="Primary Navigation" className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
        {navSections.map((section) => (
          <div key={section.label} className="space-y-1">
            <p className="px-3 text-[10px] font-semibold uppercase tracking-wider text-base-content/45 mb-1">
              {section.label}
            </p>
            {section.items.map((item) => {
              const isActive = item.matches
                ? item.matches.includes(activePage)
                : activePage === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNav(item.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`relative w-full flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl text-[13.5px] transition-colors whitespace-nowrap ${
                    isActive
                      ? 'text-base-content font-semibold'
                      : 'text-base-content/70 font-medium hover:bg-base-200 hover:text-base-content'
                  }`}
                >
                  {isActive && (
                    <motion.span
                      layoutId="sidebar-active-pill"
                      transition={{ duration: 0.2, ease: MOTION_EASE_OUT }}
                      className="absolute inset-0 rounded-xl bg-base-200 border border-base-300"
                      aria-hidden="true"
                    />
                  )}
                  <span className="relative z-10 flex items-center gap-3 min-w-0">
                    <span className={isActive ? 'text-primary' : 'text-base-content/45'}>
                      {item.icon}
                    </span>
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.badge !== undefined && (
                    <span className="relative z-10 px-1.5 py-0.5 rounded-md bg-base-100 border border-base-300 text-[11px] font-mono font-semibold tabular-nums text-base-content/80">
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        ))}
        {onOpenProductTour && (
          <div className="pt-3 mt-3 border-t border-base-300">
            <button
              type="button"
              data-testid="sidebar-product-tour-btn"
              onClick={onOpenProductTour}
              className="w-full flex items-center gap-3 px-3 py-2 rounded-xl text-[13.5px] font-medium text-primary hover:bg-primary/10 transition-colors whitespace-nowrap"
            >
              <Compass className="w-4 h-4 text-primary shrink-0" />
              <span className="truncate">Product Tour</span>
            </button>
          </div>
        )}
      </nav>

      {/* Workspace & Live Max-2 Queue Meter */}
      <div className="p-3 border-t border-base-300 space-y-2.5 shrink-0">
        <button
          type="button"
          onClick={() => handleNav('settings')}
          className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl hover:bg-base-200 border border-base-300 transition-colors text-left"
        >
          <div className="w-8 h-8 rounded-lg bg-base-200 flex items-center justify-center shrink-0 text-base-content/70">
            <Building2 className="w-4 h-4" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-medium text-base-content/55 leading-none">Workspace</p>
            <p className="text-xs font-semibold text-base-content truncate mt-1">
              {settings.organizationName}
            </p>
            <p className="text-[11px] text-base-content/60 truncate">Read-Only Advisory</p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setQueueDrawerOpen(true);
            onCloseMobile();
          }}
          className="w-full text-left px-3 py-2.5 rounded-xl bg-base-200/80 hover:bg-base-200 border border-base-300 transition-colors space-y-1.5"
        >
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 font-semibold text-base-content">
              <Cpu
                className={`w-3.5 h-3.5 ${
                  activeCount > 0 ? 'text-primary animate-pulse' : 'text-base-content/55'
                }`}
              />
              Review Queue
            </span>
            <span className="font-mono text-[11px] font-semibold text-base-content/80 tabular-nums">
              {activeCount}/{maxSlots}
              {queuedCount > 0 ? ` (+${queuedCount})` : ''}
            </span>
          </div>
          <progress
            className={`progress w-full h-1.5 ${activeCount > 0 ? 'progress-primary' : ''}`}
            value={Math.max(activeCount > 0 ? workerLoadPct : 8, 8)}
            max={100}
          />
          <p className="text-[11px] text-base-content/60 tabular-nums">
            {activeCount > 0
              ? `${activeCount} active · ${queuedCount} waiting (max 2)`
              : `${queueMetrics?.processedCount ?? 0} processed · Max 2 concurrent`}
          </p>
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-60 shrink-0 h-screen sticky top-0 border-r border-base-300 bg-base-100">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      <AnimatePresence>
        {mobileOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              className="fixed inset-0 bg-black/50 backdrop-blur-[1px]"
              onClick={onCloseMobile}
              aria-hidden="true"
            />
            <motion.aside
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ duration: 0.22, ease: MOTION_EASE_OUT }}
              className="relative w-64 max-w-[82vw] h-full shadow-2xl bg-base-100"
            >
              {sidebarContent}
            </motion.aside>
          </div>
        )}
      </AnimatePresence>
    </>
  );
};
