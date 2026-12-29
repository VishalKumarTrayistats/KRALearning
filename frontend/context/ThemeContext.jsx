import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { DEFAULT_LANDING_THEME, applyDaisyThemeToRoot, isDarkDaisyTheme, loadStoredDaisyTheme, resolveDaisyTheme, saveStoredDaisyTheme } from '../utils/daisyThemeManager.js';

const DaisyThemeContext = createContext(null);

export const DaisyThemeProvider = ({ children }) => {
  const [hasUserPreference, setHasUserPreference] = useState(() => loadStoredDaisyTheme() !== null);
  const [theme, setThemeState] = useState(() => {
    const stored = loadStoredDaisyTheme();
    const initial = stored ?? DEFAULT_LANDING_THEME;
    applyDaisyThemeToRoot(initial);
    return initial;
  });

  useEffect(() => {
    applyDaisyThemeToRoot(theme);
  }, [theme]);

  const setTheme = useCallback((nextTheme) => {
    const safe = resolveDaisyTheme(nextTheme);
    setHasUserPreference(true);
    setThemeState(safe);
    saveStoredDaisyTheme(safe);
    applyDaisyThemeToRoot(safe);
  }, []);

  const applyDefaultIfUnset = useCallback(
    (defaultTheme) => {
      if (hasUserPreference) return;
      const safe = resolveDaisyTheme(defaultTheme);
      setThemeState(safe);
      applyDaisyThemeToRoot(safe);
    },
    [hasUserPreference],
  );

  const value = useMemo(
    () => ({
      theme,
      isDark: isDarkDaisyTheme(theme),
      hasUserPreference,
      setTheme,
      applyDefaultIfUnset,
    }),
    [theme, hasUserPreference, setTheme, applyDefaultIfUnset],
  );

  return <DaisyThemeContext.Provider value={value}>{children}</DaisyThemeContext.Provider>;
};

export function useDaisyTheme() {
  const ctx = useContext(DaisyThemeContext);
  if (!ctx) {
    throw new Error('useDaisyTheme must be used inside DaisyThemeProvider');
  }
  return ctx;
}
