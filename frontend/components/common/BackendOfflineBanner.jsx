import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw, WifiOff } from 'lucide-react';
import { apiFetch } from '../../services/http.js';

export const BackendOfflineBanner = () => {
  const [offline, setOffline] = useState(false);
  const [checking, setChecking] = useState(false);

  const checkHealth = useCallback(async () => {
    setChecking(true);
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4000);
      const res = await apiFetch('/health/live', {
        method: 'GET',
        signal: controller.signal,
      });
      clearTimeout(timer);
      setOffline(!res.ok);
    } catch {
      setOffline(true);
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    void checkHealth();
  }, [checkHealth]);

  useEffect(() => {
    if (!offline) return undefined;
    const id = setInterval(() => {
      void checkHealth();
    }, 15000);
    return () => clearInterval(id);
  }, [offline, checkHealth]);

  if (!offline) return null;

  return (
    <div
      role="status"
      className="bg-warning/15 border-b border-warning/30 px-4 py-2 text-xs text-base-content flex items-center justify-between gap-3 flex-wrap"
    >
      <span className="inline-flex items-center gap-2 font-medium">
        <WifiOff className="w-3.5 h-3.5 text-warning shrink-0" />
        Backend server is unreachable. Start it with{' '}
        <code className="font-mono bg-base-100/70 px-1.5 py-0.5 rounded border border-base-300">
          npm run dev
        </code>
        .
      </span>
      <button
        type="button"
        onClick={() => void checkHealth()}
        disabled={checking}
        className="btn btn-xs btn-ghost border border-warning/40 gap-1"
      >
        <RefreshCw className={`w-3 h-3 ${checking ? 'animate-spin' : ''}`} />
        Retry
      </button>
    </div>
  );
};
