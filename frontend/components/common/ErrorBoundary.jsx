import React, { Component } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

export class ErrorBoundary extends Component {
  state = {
    hasError: false,
    errorMessage: '',
  };

  static getDerivedStateFromError(error) {
    return { hasError: true, errorMessage: error?.message || 'Unexpected rendering error.' };
  }

  componentDidCatch(error, errorInfo) {
    console.error('Application ErrorBoundary caught:', error, errorInfo);
  }

  componentDidUpdate(prevProps) {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, errorMessage: '' });
    }
  }

  render() {
    if (this.state.hasError) {
      const isCompact = Boolean(this.props.compact);
      return (
        <div
          className={
            isCompact
              ? 'py-16 px-4 flex items-center justify-center'
              : 'min-h-screen bg-base-200 flex items-center justify-center p-6'
          }
        >
          <div className="max-w-md w-full bg-base-100 border border-base-300 rounded-xl p-6 text-center shadow-lg">
            <div className="w-11 h-11 rounded-lg bg-error/10 text-error flex items-center justify-center mx-auto mb-4">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <h2 className="text-lg font-semibold text-base-content">
              {isCompact ? 'This view failed to load' : 'Something went wrong'}
            </h2>
            <p className="text-sm text-base-content/70 mt-1.5 break-words">
              {this.state.errorMessage}
            </p>
            <div className="mt-5 flex items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => this.setState({ hasError: false, errorMessage: '' })}
                className="btn btn-primary btn-sm gap-2"
              >
                <RotateCcw className="w-4 h-4" />
                Reload View
              </button>
              {isCompact && this.props.onRecover && (
                <button
                  type="button"
                  onClick={() => {
                    this.setState({ hasError: false, errorMessage: '' });
                    this.props.onRecover();
                  }}
                  className="btn btn-ghost btn-sm border border-base-300"
                >
                  Back to Dashboard
                </button>
              )}
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
