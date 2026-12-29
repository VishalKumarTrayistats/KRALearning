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
import { MOTION_EASE_OUT } from '../../utils/motionHelpers.js';
import { ArtSurface } from './VisualAssets.jsx';

export const SeverityBadge = ({ severity }) => {
  const styles = {
    critical: {
      text: 'text-error',
      dot: 'bg-error',
      label: 'Critical',
    },
    high: {
      text: 'text-error',
      dot: 'bg-error',
      label: 'High',
    },
    medium: {
      text: 'text-warning',
      dot: 'bg-warning',
      label: 'Medium',
    },
    low: {
      text: 'text-info',
      dot: 'bg-info',
      label: 'Low',
    },
    informational: {
      text: 'text-base-content/70',
      dot: 'bg-base-content/40',
      label: 'Info',
    },
  };

  const normalized = String(severity ?? 'low').toLowerCase();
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

export const PrStatusLabel = ({
  status,
  outcome,
}) => {
  if (outcome === 'approved') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-success whitespace-nowrap">
        <CheckCircle2 className="w-3.5 h-3.5" />
        Approved
      </span>
    );
  }
  if (outcome === 'changes_requested') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-error whitespace-nowrap">
        <AlertCircle className="w-3.5 h-3.5" />
        Changes Requested
      </span>
    );
  }
  if (outcome === 'closed') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-base-content/60 whitespace-nowrap">
        <span className="w-1.5 h-1.5 rounded-full bg-base-content/40" />
        Closed
      </span>
    );
  }
  if (status === 'needs_review') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-warning whitespace-nowrap">
        <span className="w-1.5 h-1.5 rounded-full bg-warning" />
        Needs Review
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-secondary whitespace-nowrap">
      <span className="w-1.5 h-1.5 rounded-full bg-secondary" />
      AI Reviewed
    </span>
  );
};

export const SearchInput = ({ value, onChange, placeholder = 'Search...', ariaLabel = 'Search', className = '' }) => (
  <label
    className={`input input-bordered input-sm h-10 bg-base-100 border-base-300 flex items-center gap-2 w-full ${className}`}
  >
    <Search className="w-4 h-4 text-base-content/45 shrink-0 pointer-events-none" />
    <input
      type="search"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      aria-label={ariaLabel}
      className="grow text-sm text-base-content placeholder:text-base-content/45"
    />
  </label>
);

export const EmptyState = ({ title, description, action, visual = 'cleanShield' }) => (
  <motion.div
    initial={{ opacity: 0, y: 8 }}
    animate={{ opacity: 1, y: 0 }}
    transition={{ duration: 0.24, ease: MOTION_EASE_OUT }}
    className="card bg-base-100 border border-base-300"
  >
    <div className="card-body p-8 sm:p-10 items-center text-center">
      {visual !== 'none' && (
        <div className="w-36 h-27 mx-auto mb-4 rounded-xl overflow-hidden border border-base-300">
          <ArtSurface visual={visual} alt={title} className="w-full h-full" />
        </div>
      )}
      <h3 className="text-base font-semibold text-base-content">{title}</h3>
      <p className="text-sm text-base-content/65 mt-1 max-w-md mx-auto leading-relaxed">
        {description}
      </p>
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  </motion.div>
);

export const Pagination = ({ page, totalPages, onPageChange }) => {
  if (totalPages <= 1) return null;
  const pages = Array.from({ length: totalPages }, (_, i) => i + 1);
  return (
    <div className="flex items-center justify-between pt-4 border-t border-base-300 mt-4">
      <p className="text-xs text-base-content/65 tabular-nums">
        Page {page} of {totalPages}
      </p>
      <div className="join">
        <button
          type="button"
          onClick={() => onPageChange(Math.max(1, page - 1))}
          disabled={page === 1}
          aria-label="Previous page"
          className="join-item btn btn-sm btn-ghost border border-base-300 bg-base-100"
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
            className={`join-item btn btn-sm tabular-nums ${
              p === page
                ? 'btn-primary btn-active'
                : 'btn-ghost border border-base-300 bg-base-100'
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
          className="join-item btn btn-sm btn-ghost border border-base-300 bg-base-100"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};

export const ConfirmDialog = ({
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
          className="modal modal-open z-50"
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-dialog-title"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 4 }}
            transition={{ duration: 0.2, ease: MOTION_EASE_OUT }}
            className="modal-box bg-base-100 border border-base-300 max-w-md w-full p-6 shadow-xl"
          >
            <div className="flex items-start justify-between gap-3">
              <h2 id="confirm-dialog-title" className="text-lg font-semibold text-base-content">
                {title}
              </h2>
              <button
                type="button"
                onClick={onCancel}
                aria-label="Close dialog"
                className="btn btn-ghost btn-xs btn-square"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-sm text-base-content/75 mt-2">{description}</p>

            {showCommentField && (
              <div className="mt-4">
                <label
                  htmlFor="confirm-dialog-comment"
                  className="block text-xs font-semibold text-base-content/80 mb-1.5"
                >
                  {commentLabel} {requireComment && <span className="text-error">*</span>}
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
                  className="textarea textarea-bordered w-full text-sm bg-base-100 text-base-content"
                />
                {error && <p className="text-xs text-error mt-1">{error}</p>}
              </div>
            )}

            <div className="modal-action mt-6">
              <button type="button" onClick={onCancel} className="btn btn-ghost btn-sm border border-base-300">
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirm}
                className={`btn btn-sm ${confirmTone === 'red' ? 'btn-error' : 'btn-primary'}`}
              >
                {confirmLabel}
              </button>
            </div>
          </motion.div>
          <div className="modal-backdrop bg-black/50" onClick={onCancel} />
        </motion.div>
      )}
    </AnimatePresence>
  );
};

export const ToastContainer = ({ toasts, onDismiss }) => {
  const alertTone = {
    success: 'alert-success',
    error: 'alert-error',
    warning: 'alert-warning',
    info: 'alert-info',
  };

  return (
    <div
      className="toast toast-end toast-bottom z-50 max-w-sm w-full pointer-events-none"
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
            role="status"
            className={`alert alert-soft ${alertTone[t.type]} pointer-events-auto shadow-lg border border-base-300/60 items-start text-left`}
          >
            <div className="mt-0.5 shrink-0">
              {t.type === 'success' && <CheckCircle2 className="w-4 h-4" />}
              {t.type === 'error' && <AlertCircle className="w-4 h-4" />}
              {t.type === 'warning' && <AlertTriangle className="w-4 h-4" />}
              {t.type === 'info' && <Info className="w-4 h-4" />}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold">{t.title}</p>
              {t.description && <p className="text-xs opacity-80 mt-0.5">{t.description}</p>}
            </div>
            <button
              type="button"
              onClick={() => onDismiss(t.id)}
              aria-label="Dismiss notification"
              className="btn btn-ghost btn-xs btn-square shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
};
