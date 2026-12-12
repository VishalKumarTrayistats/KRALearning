import React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Info,
  Search,
  X,
} from 'lucide-react';
import type { ReviewOutcome, ReviewStatus, Severity } from '../../shared/types';
import type { ToastMessage } from '../context/AppContext';
import { MOTION_EASE_OUT } from '../utils/motionHelpers';
import { ArtSurface, type StudioVisualKey } from './VisualAssets';

export const PageHeader: React.FC<{
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
}> = ({ title, subtitle, actions }) => (
  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-6">
    <div className="min-w-0">
      <h1 className="text-2xl font-bold tracking-tight text-slate-900">{title}</h1>
      {subtitle && <p className="text-sm text-slate-500 mt-1">{subtitle}</p>}
    </div>
    {actions && <div className="flex items-center gap-2.5 flex-wrap shrink-0">{actions}</div>}
  </div>
);

export const MetricCard: React.FC<{
  label: string;
  value: React.ReactNode;
  delta?: string;
  deltaTone?: 'positive' | 'negative' | 'neutral';
  icon: React.ReactNode;
  iconBg?: string;
  tint?: 'default' | 'warm';
}> = ({ label, value, delta, deltaTone = 'positive', icon, iconBg = 'bg-blue-50 text-blue-600', tint = 'default' }) => (
  <div
    className={`rounded-xl border p-5 transition-all duration-200 hover:border-slate-300 ${
      tint === 'warm'
        ? 'bg-red-50/40 border-red-100'
        : 'bg-white border-slate-200/90'
    }`}
  >
    <div className="flex items-start gap-3.5">
      <div className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${iconBg}`}>
        {icon}
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-xs font-medium text-slate-500 truncate">{label}</p>
        <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums leading-tight">
          {value}
        </div>
        {delta && (
          <p
            className={`text-xs font-medium mt-1.5 tabular-nums ${
              deltaTone === 'positive'
                ? 'text-emerald-600'
                : deltaTone === 'negative'
                  ? 'text-red-600'
                  : 'text-slate-500'
            }`}
          >
            {delta}
          </p>
        )}
      </div>
    </div>
  </div>
);

export const SeverityBadge: React.FC<{ severity: Severity }> = ({ severity }) => {
  const styles: Record<Severity, { text: string; dot: string; label: string }> = {
    critical: {
      text: 'text-red-700',
      dot: 'bg-red-600',
      label: 'Critical',
    },
    high: {
      text: 'text-red-600',
      dot: 'bg-red-500',
      label: 'High',
    },
    medium: {
      text: 'text-amber-700',
      dot: 'bg-amber-500',
      label: 'Medium',
    },
    low: {
      text: 'text-blue-700',
      dot: 'bg-blue-500',
      label: 'Low',
    },
    informational: {
      text: 'text-slate-600',
      dot: 'bg-slate-400',
      label: 'Info',
    },
  };

  const normalized = String(severity ?? 'low').toLowerCase() as Severity;
  const cfg = styles[normalized] ?? styles.low;
  return (
    <span
      className={`inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide whitespace-nowrap shrink-0 ${cfg.text}`}
    >
      <span className={`w-2 h-2 rounded-full shrink-0 ${cfg.dot}`} aria-hidden="true" />
      {cfg.label}
    </span>
  );
};

export const PrStatusLabel: React.FC<{ status: ReviewStatus; outcome: ReviewOutcome }> = ({
  status,
  outcome,
}) => {
  if (outcome === 'approved') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 whitespace-nowrap">
        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
        Approved
      </span>
    );
  }
  if (outcome === 'changes_requested') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-700 whitespace-nowrap">
        <AlertCircle className="w-3.5 h-3.5 text-red-600" />
        Changes Requested
      </span>
    );
  }
  if (outcome === 'closed') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 whitespace-nowrap">
        <span className="w-1.5 h-1.5 rounded-full bg-slate-400" />
        Closed
      </span>
    );
  }
  if (status === 'needs_review') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700 whitespace-nowrap">
        <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
        Needs Review
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 whitespace-nowrap">
      <span className="w-1.5 h-1.5 rounded-full bg-blue-600" />
      AI Reviewed
    </span>
  );
};

export const SearchInput: React.FC<{
  value: string;
  onChange: (val: string) => void;
  placeholder?: string;
  ariaLabel?: string;
  className?: string;
}> = ({ value, onChange, placeholder = 'Search...', ariaLabel = 'Search', className = '' }) => (
  <div className={`relative ${className}`}>
    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
    <input
      type="search"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      aria-label={ariaLabel}
      className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-colors"
    />
  </div>
);

export const EmptyState: React.FC<{
  title: string;
  description: string;
  action?: React.ReactNode;
  visual?: StudioVisualKey | 'none';
}> = ({ title, description, action, visual = 'cleanShield' }) => (
  <motion.div
    initial={{ opacity: 0, y: 8 }}
    animate={{ opacity: 1, y: 0 }}
    transition={{ duration: 0.24, ease: MOTION_EASE_OUT }}
    className="bg-white border border-slate-200/90 rounded-2xl p-8 sm:p-10 text-center"
  >
    {visual !== 'none' && (
      <div className="w-36 h-27 mx-auto mb-5 rounded-xl overflow-hidden border border-slate-200/80 shadow-xs">
        <ArtSurface
          visual={visual}
          alt={title}
          className="w-full h-full"
        />
      </div>
    )}
    <h3 className="text-base font-semibold text-slate-900">{title}</h3>
    <p className="text-sm text-slate-500 mt-1.5 max-w-md mx-auto leading-relaxed">{description}</p>
    {action && <div className="mt-5 flex justify-center">{action}</div>}
  </motion.div>
);

export const LoadingSkeleton: React.FC<{ rows?: number }> = ({ rows = 4 }) => (
  <div className="space-y-3" aria-busy="true" aria-label="Loading content">
    {Array.from({ length: rows }).map((_, i) => (
      <div
        key={i}
        className="h-14 border border-slate-200/80 rounded-xl shimmer-bone"
      />
    ))}
  </div>
);

export const Pagination: React.FC<{
  page: number;
  totalPages: number;
  onPageChange: (next: number) => void;
}> = ({ page, totalPages, onPageChange }) => {
  if (totalPages <= 1) return null;
  const pages = Array.from({ length: totalPages }, (_, i) => i + 1);
  return (
    <div className="flex items-center justify-between pt-4 border-t border-slate-200 mt-4">
      <p className="text-xs text-slate-500 tabular-nums">
        Page {page} of {totalPages}
      </p>
      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={() => onPageChange(Math.max(1, page - 1))}
          disabled={page === 1}
          aria-label="Previous page"
          className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>
        {pages.map((p) => (
          <button
            key={p}
            type="button"
            onClick={() => onPageChange(p)}
            aria-label={`Page ${p}`}
            aria-current={p === page ? 'page' : undefined}
            className={`w-8 h-8 rounded-lg text-xs font-semibold tabular-nums transition-colors ${
              p === page
                ? 'bg-blue-50 text-blue-700 border border-blue-200'
                : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
            }`}
          >
            {p}
          </button>
        ))}
        <button
          type="button"
          onClick={() => onPageChange(Math.min(totalPages, page + 1))}
          disabled={page === totalPages}
          aria-label="Next page"
          className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};

export const ConfirmDialog: React.FC<{
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  confirmTone?: 'blue' | 'red';
  showCommentField?: boolean;
  commentLabel?: string;
  commentPlaceholder?: string;
  requireComment?: boolean;
  onCancel: () => void;
  onConfirm: (comment: string) => void;
}> = ({
  open,
  title,
  description,
  confirmLabel,
  confirmTone = 'blue',
  showCommentField = false,
  commentLabel = 'Reviewer Comment',
  commentPlaceholder = 'Provide review context for the author...',
  requireComment = false,
  onCancel,
  onConfirm,
}) => {
  const [comment, setComment] = React.useState('');
  const [error, setError] = React.useState('');

  React.useEffect(() => {
    if (open) {
      setComment('');
      setError('');
    }
  }, [open]);

  const handleConfirm = () => {
    if (requireComment && !comment.trim()) {
      setError('Please enter a brief explanation before confirming.');
      return;
    }
    onConfirm(comment.trim());
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-[1px] p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-dialog-title"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 4 }}
            transition={{ duration: 0.2, ease: MOTION_EASE_OUT }}
            className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-6 shadow-xl"
          >
            <div className="flex items-start justify-between gap-3">
              <h2 id="confirm-dialog-title" className="text-lg font-semibold text-slate-900">
                {title}
              </h2>
              <button
                type="button"
                onClick={onCancel}
                aria-label="Close dialog"
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-sm text-slate-600 mt-2">{description}</p>

            {showCommentField && (
              <div className="mt-4">
                <label
                  htmlFor="confirm-dialog-comment"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  {commentLabel} {requireComment && <span className="text-red-600">*</span>}
                </label>
                <textarea
                  id="confirm-dialog-comment"
                  rows={3}
                  value={comment}
                  onChange={(e) => {
                    setComment(e.target.value);
                    if (error) setError('');
                  }}
                  placeholder={commentPlaceholder}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                />
                {error && <p className="text-xs text-red-600 mt-1">{error}</p>}
              </div>
            )}

            <div className="flex items-center justify-end gap-2.5 mt-6">
              <button
                type="button"
                onClick={onCancel}
                className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirm}
                className={`px-4 py-2 text-sm font-medium text-white rounded-lg transition-colors ${
                  confirmTone === 'red'
                    ? 'bg-red-600 hover:bg-red-700'
                    : 'bg-blue-600 hover:bg-blue-700'
                }`}
              >
                {confirmLabel}
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

export const ToastContainer: React.FC<{
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
}> = ({ toasts, onDismiss }) => {
  return (
    <div
      className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm w-full pointer-events-none"
      aria-live="polite"
    >
      <AnimatePresence initial={false}>
        {toasts.map((t) => (
          <motion.div
            key={t.id}
            initial={{ opacity: 0, y: 12, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, x: 24, scale: 0.96 }}
            transition={{ duration: 0.2, ease: MOTION_EASE_OUT }}
            className="pointer-events-auto bg-white border border-slate-200 rounded-xl p-4 shadow-lg flex items-start gap-3"
          >
            <div className="mt-0.5 shrink-0">
              {t.type === 'success' && <CheckCircle2 className="w-4 h-4 text-emerald-600" />}
              {t.type === 'error' && <AlertCircle className="w-4 h-4 text-red-600" />}
              {t.type === 'warning' && <AlertTriangle className="w-4 h-4 text-amber-600" />}
              {t.type === 'info' && <Info className="w-4 h-4 text-blue-600" />}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-slate-900">{t.title}</p>
              {t.description && <p className="text-xs text-slate-600 mt-0.5">{t.description}</p>}
            </div>
            <button
              type="button"
              onClick={() => onDismiss(t.id)}
              aria-label="Dismiss notification"
              className="text-slate-400 hover:text-slate-600 p-0.5"
            >
              <X className="w-4 h-4" />
            </button>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
};
