import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { ToastContainer } from '../components/common/ui.jsx';

const ToastActionsContext = createContext(null);

export const ToastProvider = ({ children }) => {
  const [toasts, setToasts] = useState([]);

  const pushToast = useCallback((toast) => {
    const id = `t_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { ...toast, id }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 4500);
  }, []);

  const dismissToast = useCallback((id) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  // Stable object reference so consumers never re-render when toasts change
  const actions = useMemo(() => ({ pushToast, dismissToast }), [pushToast, dismissToast]);

  return (
    <ToastActionsContext.Provider value={actions}>
      {children}
      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </ToastActionsContext.Provider>
  );
};

export function useToast() {
  const ctx = useContext(ToastActionsContext);
  if (!ctx) {
    throw new Error('useToast must be used inside ToastProvider');
  }
  return ctx;
}
