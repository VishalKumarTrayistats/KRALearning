import React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  BarChart3,
  Building2,
  Code2,
  Compass,
  Cpu,
  FolderGit2,
  GitPullRequest,
  History,
  Home,
  Plug,
  Settings,
  ShieldAlert,
  Users,
  X,
} from 'lucide-react';
import { NavPage, useApp } from '../context/AppContext';
import { MOTION_EASE_OUT } from '../utils/motionHelpers';
import { TrayistatsBrandLogo } from './TechBrandVisuals';

interface SidebarProps {
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onOpenProductTour?: () => void;
}

export const AppSidebar: React.FC<SidebarProps> = ({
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
  } = useApp();

  const openPrCount = pullRequests.filter(
    (p) => p.outcome === 'open' || p.outcome === 'changes_requested',
  ).length;

  const activeCount = reviewJobs.filter((j) => j.status === 'processing').length;
  const queuedCount = reviewJobs.filter((j) => j.status === 'queued').length;
  const maxSlots = Math.min(2, Math.max(1, queueMetrics?.maxConcurrency ?? 2));
  const workerLoadPct = Math.min(100, Math.round((activeCount / maxSlots) * 100));

  const navItems: Array<{
    id: NavPage;
    label: string;
    icon: React.ReactNode;
    badge?: number;
  }> = [
    { id: 'dashboard', label: 'Dashboard', icon: <Home className="w-4 h-4" /> },
    {
      id: 'pull-requests',
      label: 'Pull Requests',
      icon: <GitPullRequest className="w-4 h-4" />,
      badge: openPrCount > 0 ? openPrCount : undefined,
    },
    { id: 'issues', label: 'Issues & Findings', icon: <ShieldAlert className="w-4 h-4" /> },
    { id: 'repositories', label: 'Repositories', icon: <FolderGit2 className="w-4 h-4" /> },
    { id: 'review-history', label: 'Review History', icon: <History className="w-4 h-4" /> },
    { id: 'analytics', label: 'Analytics', icon: <BarChart3 className="w-4 h-4" /> },
    { id: 'developers', label: 'Developers', icon: <Code2 className="w-4 h-4" /> },
    { id: 'team', label: 'Team', icon: <Users className="w-4 h-4" /> },
    { id: 'integrations', label: 'Integrations', icon: <Plug className="w-4 h-4" /> },
    { id: 'settings', label: 'Settings', icon: <Settings className="w-4 h-4" /> },
  ];

  const handleNav = (id: NavPage) => {
    navigate(id);
    onCloseMobile();
  };

  const sidebarContent = (
    <div className="flex flex-col h-full bg-white text-slate-700 select-none">
      {/* Brand Header */}
      <div className="h-14 px-3.5 flex items-center justify-between border-b border-slate-200/80 shrink-0">
        <button
          type="button"
          onClick={() => handleNav('dashboard')}
          className="flex items-center gap-2 text-left focus:outline-none min-w-0"
        >
          <TrayistatsBrandLogo size="sm" />
          <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-md border border-slate-200 bg-slate-50 text-slate-600 shrink-0">
            {settings.plan === 'Enterprise' || settings.plan === 'Pro Plan' ? 'Pro' : settings.plan.replace(/\s+Plan$/i, '')}
          </span>
        </button>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close navigation"
          className="lg:hidden p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Primary Navigation */}
      <nav aria-label="Primary Navigation" className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
        {navItems.map((item) => {
          const isActive =
            activePage === item.id ||
            (activePage === 'pr-detail' && item.id === 'pull-requests');
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNav(item.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`relative w-full flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl text-[13.5px] transition-colors whitespace-nowrap ${
                isActive
                  ? 'text-slate-900 font-semibold'
                  : 'text-slate-600 font-medium hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              {isActive && (
                <motion.span
                  layoutId="sidebar-active-pill"
                  transition={{ duration: 0.2, ease: MOTION_EASE_OUT }}
                  className="absolute inset-0 rounded-xl bg-slate-100 border border-slate-200/70"
                  aria-hidden="true"
                />
              )}
              <span className="relative z-10 flex items-center gap-3 min-w-0">
                <span className={isActive ? 'text-slate-900' : 'text-slate-400'}>
                  {item.icon}
                </span>
                <span className="truncate">{item.label}</span>
              </span>
              {item.badge !== undefined && (
                <span className="relative z-10 px-1.5 py-0.5 rounded-md bg-white/90 border border-slate-200/80 text-[11px] font-mono font-semibold tabular-nums text-slate-700">
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
        {onOpenProductTour && (
          <div className="pt-3 mt-3 border-t border-slate-100">
            <button
              type="button"
              data-testid="sidebar-product-tour-btn"
              onClick={onOpenProductTour}
              className="w-full flex items-center gap-3 px-3 py-2 rounded-xl text-[13.5px] font-medium text-blue-700 hover:bg-blue-50/80 transition-colors whitespace-nowrap"
            >
              <Compass className="w-4 h-4 text-blue-600 shrink-0" />
              <span className="truncate">Product Tour</span>
            </button>
          </div>
        )}
      </nav>

      {/* Workspace & Live Max-2 Queue Meter */}
      <div className="p-3 border-t border-slate-200/80 space-y-2.5 shrink-0">
        <button
          type="button"
          onClick={() => handleNav('settings')}
          className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl hover:bg-slate-50 border border-slate-200/70 transition-colors text-left"
        >
          <div className="w-8 h-8 rounded-lg bg-slate-100 flex items-center justify-center shrink-0 text-slate-600">
            <Building2 className="w-4 h-4" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-medium text-slate-400 leading-none">Workspace</p>
            <p className="text-xs font-semibold text-slate-900 truncate mt-1">
              {settings.organizationName}
            </p>
            <p className="text-[11px] text-slate-500 truncate">Read-Only Advisory</p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setQueueDrawerOpen(true);
            onCloseMobile();
          }}
          className="w-full text-left px-3 py-2.5 rounded-xl bg-slate-50 hover:bg-slate-100/80 border border-slate-200/80 transition-colors space-y-1.5"
        >
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
              <Cpu
                className={`w-3.5 h-3.5 ${
                  activeCount > 0 ? 'text-blue-600 animate-pulse' : 'text-slate-500'
                }`}
              />
              Review Queue
            </span>
            <span className="font-mono text-[11px] font-semibold text-slate-700 tabular-nums">
              {activeCount}/{maxSlots}
              {queuedCount > 0 ? ` (+${queuedCount})` : ''}
            </span>
          </div>
          <div className="h-1.5 w-full bg-slate-200 rounded-full overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                activeCount > 0 ? 'bg-slate-900' : 'bg-slate-400'
              }`}
              style={{ width: `${Math.max(activeCount > 0 ? workerLoadPct : 8, 8)}%` }}
            />
          </div>
          <p className="text-[11px] text-slate-500 tabular-nums">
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
      <aside className="hidden lg:block w-60 shrink-0 h-screen sticky top-0 border-r border-slate-200/80 bg-white">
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
              className="fixed inset-0 bg-slate-900/50 backdrop-blur-[1px]"
              onClick={onCloseMobile}
              aria-hidden="true"
            />
            <motion.aside
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ duration: 0.22, ease: MOTION_EASE_OUT }}
              className="relative w-64 max-w-[82vw] h-full shadow-2xl bg-white"
            >
              {sidebarContent}
            </motion.aside>
          </div>
        )}
      </AnimatePresence>
    </>
  );
};
