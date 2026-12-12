import React, { useState } from 'react';
import { MotionConfig } from 'motion/react';
import { AppHeader } from './components/AppHeader';
import { AppSidebar } from './components/AppSidebar';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AppBootLoadingScene, PageLoadingScene } from './components/LoadingScenes';
import { PageTransitionStage } from './components/MotionPrimitives';
import { NewPrReviewModal } from './components/NewPrReviewModal';
import { RepoHealthReportModal } from './components/RepoHealthReportModal';
import { ReviewQueueDrawer } from './components/ReviewQueueScene';
import { ToastContainer } from './components/ui';
import { AppProvider, useApp } from './context/AppContext';
import { AnalyticsPage } from './pages/AnalyticsPage';
import { DashboardPage } from './pages/DashboardPage';
import { DevelopersPage } from './pages/DevelopersPage';
import { IntegrationsPage } from './pages/IntegrationsPage';
import { IssuesFindingsPage } from './pages/IssuesFindingsPage';
import { LoginPage } from './pages/LoginPage';
import { PrReviewDetailsPage } from './pages/PrReviewDetailsPage';
import { PullRequestsPage } from './pages/PullRequestsPage';
import { RepositoriesPage } from './pages/RepositoriesPage';
import { ReviewHistoryPage } from './pages/ReviewHistoryPage';
import { SettingsPage } from './pages/SettingsPage';
import { TeamPage } from './pages/TeamPage';

const DashboardShell: React.FC = () => {
  const {
    activePage,
    selectedPrId,
    authReady,
    githubStatusReady,
    workspaceHydrating,
    isAuthenticated,
    toasts,
    dismissToast,
  } = useApp();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [newReviewOpen, setNewReviewOpen] = useState(false);
  const [productTourOpen, setProductTourOpen] = useState(false);

  if (!authReady || !githubStatusReady) {
    return <AppBootLoadingScene authReady={authReady} githubReady={githubStatusReady} />;
  }

  if (!isAuthenticated) {
    return (
      <>
        <LoginPage />
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  if (productTourOpen) {
    return (
      <>
        <LoginPage onReturnToWorkspace={() => setProductTourOpen(false)} />
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </>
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
        return <PullRequestsPage onOpenNewReview={() => setNewReviewOpen(true)} />;
      case 'pr-detail':
        return <PrReviewDetailsPage />;
      case 'issues':
        return <IssuesFindingsPage />;
      case 'repositories':
        return <RepositoriesPage />;
      case 'review-history':
        return <ReviewHistoryPage />;
      case 'analytics':
        return <AnalyticsPage />;
      case 'developers':
        return <DevelopersPage />;
      case 'team':
        return <TeamPage />;
      case 'integrations':
        return <IntegrationsPage />;
      case 'settings':
        return <SettingsPage />;
    }
  };

  const transitionKey = workspaceHydrating
    ? `loading-${activePage}`
    : activePage === 'pr-detail'
      ? `pr-detail-${selectedPrId || 'none'}`
      : activePage;

  return (
    <div className="min-h-screen flex bg-[#F8FAFC] text-[#0F172A]">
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
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          <PageTransitionStage pageKey={transitionKey}>{renderPage()}</PageTransitionStage>
        </main>
      </div>

      <NewPrReviewModal open={newReviewOpen} onClose={() => setNewReviewOpen(false)} />
      <RepoHealthReportModal />
      <ReviewQueueDrawer />
      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
};

export default function App() {
  return (
    <ErrorBoundary>
      <MotionConfig reducedMotion="user">
        <AppProvider>
          <DashboardShell />
        </AppProvider>
      </MotionConfig>
    </ErrorBoundary>
  );
}
