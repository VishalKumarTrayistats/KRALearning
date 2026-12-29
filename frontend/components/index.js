/**
 * Central frontend component barrel organized by domain layer:
 * - layout: Application shell (header, sidebar)
 * - common: Reusable UI primitives, theming, error boundary, motion, and visual assets
 * - brain: Technology memory rules & scan insights UI
 * - landing: Marketing & interactive showcase sections
 * - review: Pull request diffing, findings, coach chat, explorer, and modals
 */

// Layout
export * from './layout/AppHeader.jsx';
export * from './layout/AppSidebar.jsx';

// Common UI & Design Primitives
export * from './common/DaisyThemeSwitcher.jsx';
export * from './common/ErrorBoundary.jsx';
export * from './common/LoadingScenes.jsx';
export * from './common/MotionPrimitives.jsx';
export * from './common/TechBrandVisuals.jsx';
export * from './common/VisualAssets.jsx';
export * from './common/ui.jsx';

// Brain Knowledge Memory
export * from './brain/BrainRuleModal.jsx';
export * from './brain/BrainScanInsightsPanel.jsx';
export * from './brain/BrainTechModal.jsx';

// Landing Showcases
export * from './landing/LandingCodeShowcases.jsx';

// Review Workspace & Modals
export * from './review/BranchCompareModal.jsx';
export * from './review/CodeComparisonBlock.jsx';
export * from './review/CodeDiffViewer.jsx';
export * from './review/DecisionMemoryDrawer.jsx';
export * from './review/NewPrReviewModal.jsx';
export * from './review/PrDeveloperReportModal.jsx';
export * from './review/RepoCodeExplorerDrawer.jsx';
export * from './review/RepoHealthReportModal.jsx';
export * from './review/ReviewCoachChat.jsx';
export * from './review/ReviewFindingCard.jsx';
export * from './review/ReviewQueueScene.jsx';
