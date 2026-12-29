import React, { Suspense, lazy, useEffect, useState } from 'react';
import { MotionConfig } from 'motion/react';
import { AppHeader } from './components/layout/AppHeader.jsx';
import { AppSidebar } from './components/layout/AppSidebar.jsx';
import { ErrorBoundary } from './components/common/ErrorBoundary.jsx';
import { AppBootLoadingScene, PageLoadingScene } from './components/common/LoadingScenes.jsx';
import { BackendOfflineBanner } from './components/common/BackendOfflineBanner.jsx';
import { PageTransitionStage } from './components/common/MotionPrimitives.jsx';
import { AppProvider, useApp } from './context/AppContext.jsx';
import { DaisyThemeProvider, useDaisyTheme } from './context/ThemeContext.jsx';
import { ToastProvider } from './context/ToastContext.jsx';
import {
  DEFAULT_LANDING_THEME,
  DEFAULT_WORKSPACE_THEME,
} from './utils/daisyThemeManager.js';

// Route-level code splitting: keeps initial bundle small & loads heavy pages/charts on demand
const AnalyticsPage = lazy(() =>
  import('./pages/AnalyticsPage.jsx').then((m) => ({ default: m.AnalyticsPage })),
);
const BrainPage = lazy(() =>
  import('./pages/BrainPage.jsx').then((m) => ({ default: m.BrainPage })),
);
const DashboardPage = lazy(() =>
  import('./pages/DashboardPage.jsx').then((m) => ({ default: m.DashboardPage })),
);
const DocsPage = lazy(() =>
  import('./pages/DocsPage.jsx').then((m) => ({ default: m.DocsPage })),
);
const LoginPage = lazy(() =>
  import('./pages/LoginPage.jsx').then((m) => ({ default: m.LoginPage })),
);
const PrReviewDetailsPage = lazy(() =>
  import('./pages/PrReviewDetailsPage.jsx').then((m) => ({ default: m.PrReviewDetailsPage })),
);
const PullRequestsPage = lazy(() =>
  import('./pages/PullRequestsPage.jsx').then((m) => ({ default: m.PullRequestsPage })),
);
const RepositoriesPage = lazy(() =>
  import('./pages/RepositoriesPage.jsx').then((m) => ({ default: m.RepositoriesPage })),
);
const SettingsPage = lazy(() =>
  import('./pages/SettingsPage.jsx').then((m) => ({ default: m.SettingsPage })),
);
const TeamDevelopersPage = lazy(() =>
  import('./pages/TeamDevelopersPage.jsx').then((m) => ({ default: m.TeamDevelopersPage })),
);

// Lazy-load heavy workspace modals & drawers
const NewPrReviewModal = lazy(() =>
  import('./components/review/NewPrReviewModal.jsx').then((m) => ({
    default: m.NewPrReviewModal,
  })),
);
const RepoHealthReportModal = lazy(() =>
  import('./components/review/RepoHealthReportModal.jsx').then((m) => ({
    default: m.RepoHealthReportModal,
  })),
);
const ReviewQueueDrawer = lazy(() =>
  import('./components/review/ReviewQueueScene.jsx').then((m) => ({
    default: m.ReviewQueueDrawer,
  })),
);

const DashboardShell = () => {
  const {
    activePage,
    selectedPrId,
    authReady,
    githubStatusReady,
    workspaceHydrating,
    isAuthenticated,
    navigate,
  } = useApp();
  const { applyDefaultIfUnset } = useDaisyTheme();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [newReviewOpen, setNewReviewOpen] = useState(false);
  const [productTourOpen, setProductTourOpen] = useState(false);

  const showingLanding = !isAuthenticated || productTourOpen;

  useEffect(() => {
    if (!authReady || !githubStatusReady) return;
    applyDefaultIfUnset(showingLanding ? DEFAULT_LANDING_THEME : DEFAULT_WORKSPACE_THEME);
  }, [authReady, githubStatusReady, showingLanding, applyDefaultIfUnset]);

  if (!authReady || !githubStatusReady) {
    return <AppBootLoadingScene authReady={authReady} githubReady={githubStatusReady} />;
  }

  if (!isAuthenticated) {
    return (
      <Suspense fallback={<AppBootLoadingScene authReady={authReady} githubReady={githubStatusReady} />}>
        <LoginPage />
      </Suspense>
    );
  }

  if (productTourOpen) {
    return (
      <Suspense fallback={<PageLoadingScene page="dashboard" />}>
        <LoginPage onReturnToWorkspace={() => setProductTourOpen(false)} />
      </Suspense>
    );
  }

  const renderPage = () => {
    if (workspaceHydrating) {
      return <PageLoadingScene page={activePage} />;
    }

    switch (activePage) {
      case 'dashboard':
        return <DashboardPage onOpenNewReview={() => setNewReviewOpen(true)} />;
      case 'pull-requests':
        return (
          <PullRequestsPage
            initialView="active"
            onOpenNewReview={() => setNewReviewOpen(true)}
          />
        );
      case 'review-history':
        return (
          <PullRequestsPage
            initialView="history"
            onOpenNewReview={() => setNewReviewOpen(true)}
          />
        );
      case 'pr-detail':
        return <PrReviewDetailsPage />;
      case 'repositories':
        return <RepositoriesPage />;
      case 'brain':
        return <BrainPage />;
      case 'analytics':
        return <AnalyticsPage />;
      case 'developers':
        return <TeamDevelopersPage initialSection="skills" />;
      case 'team':
        return <TeamDevelopersPage initialSection="members" />;
      case 'integrations':
        return <SettingsPage initialTab="github" />;
      case 'settings':
        return <SettingsPage initialTab="general" />;
      case 'docs':
        return <DocsPage />;
      default:
        return <DashboardPage onOpenNewReview={() => setNewReviewOpen(true)} />;
    }
  };

  const transitionKey = workspaceHydrating
    ? `loading-${activePage}`
    : activePage === 'pr-detail'
      ? `pr-detail-${selectedPrId || 'none'}`
      : activePage;

  return (
    <div className="min-h-screen flex bg-base-200 text-base-content transition-colors duration-200 overflow-x-clip">
      <AppSidebar
        mobileOpen={mobileNavOpen}
        onCloseMobile={() => setMobileNavOpen(false)}
        onOpenProductTour={() => {
          setMobileNavOpen(false);
          setProductTourOpen(true);
        }}
      />

      <div className="flex-1 flex flex-col min-w-0">
        <AppHeader
          onOpenMobileNav={() => setMobileNavOpen(true)}
          onOpenNewReview={() => setNewReviewOpen(true)}
        />
        <BackendOfflineBanner />
        <main className="flex-1 min-w-0 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          <ErrorBoundary
            compact
            resetKey={transitionKey}
            onRecover={() => navigate('dashboard')}
          >
            <Suspense fallback={<PageLoadingScene page={activePage} />}>
              <PageTransitionStage pageKey={transitionKey}>{renderPage()}</PageTransitionStage>
            </Suspense>
          </ErrorBoundary>
        </main>
      </div>

      <Suspense fallback={null}>
        {newReviewOpen && (
          <NewPrReviewModal open={newReviewOpen} onClose={() => setNewReviewOpen(false)} />
        )}
        <RepoHealthReportModal />
        <ReviewQueueDrawer />
      </Suspense>
    </div>
  );
};

export default function App() {
  return (
    <ErrorBoundary>
      <DaisyThemeProvider>
        <MotionConfig reducedMotion="user">
          <ToastProvider>
            <AppProvider>
              <DashboardShell />
            </AppProvider>
          </ToastProvider>
        </MotionConfig>
      </DaisyThemeProvider>
    </ErrorBoundary>
  );
}
