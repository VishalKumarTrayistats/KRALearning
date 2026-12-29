

export const DAISY_THEME_STORAGE_KEY = 'trayistats_daisy_theme_v1';
export const DEFAULT_LANDING_THEME = 'trayistats-dark';
export const DEFAULT_WORKSPACE_THEME = 'trayistats-light';

export const DAISY_THEMES = [
  {
    id: 'trayistats-dark',
    label: 'Trayistats Dark',
    mode: 'dark',
    description: 'Obsidian studio dark canvas with crisp emerald primary actions',
    isCustom: true,
  },
  {
    id: 'trayistats-light',
    label: 'Trayistats Light',
    mode: 'light',
    description: 'Clean studio light console with cobalt primary accents',
    isCustom: true,
  },
  {
    id: 'nord',
    label: 'Nord',
    mode: 'light',
    description: 'Calm Arctic light surfaces with soft slate contrast',
  },
  {
    id: 'corporate',
    label: 'Corporate',
    mode: 'light',
    description: 'Structured enterprise light palette with crisp borders',
  },
  {
    id: 'dim',
    label: 'Dim',
    mode: 'dark',
    description: 'Balanced charcoal dark mode tuned for long PR reviews',
  },
  {
    id: 'night',
    label: 'Night',
    mode: 'dark',
    description: 'Deep midnight slate dark theme with high readability',
  },
];

const VALID_THEME_SET = new Set(DAISY_THEMES.map((t) => t.id));

export function isValidDaisyTheme(value) {
  return typeof value === 'string' && VALID_THEME_SET.has(value.trim());
}

export function resolveDaisyTheme(
  candidate,
  fallback = DEFAULT_LANDING_THEME,
) {
  if (typeof candidate === 'string') {
    const normalized = candidate.trim();
    if (isValidDaisyTheme(normalized)) {
      return normalized;
    }
  }
  return fallback;
}

export function getDaisyThemeMeta(themeId) {
  return DAISY_THEMES.find((t) => t.id === themeId) ?? DAISY_THEMES[0];
}

export function isDarkDaisyTheme(themeId) {
  return getDaisyThemeMeta(themeId).mode === 'dark';
}

export function toggleLightDarkTheme(currentTheme) {
  return isDarkDaisyTheme(currentTheme) ? 'trayistats-light' : 'trayistats-dark';
}

export function loadStoredDaisyTheme(
  storage,
) {
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
    if (!store) return null;
    const raw = store.getItem(DAISY_THEME_STORAGE_KEY);
    return isValidDaisyTheme(raw) ? raw : null;
  } catch {
    return null;
  }
}

export function saveStoredDaisyTheme(
  themeId,
  storage,
) {
  const safeTheme = resolveDaisyTheme(themeId);
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
    store?.setItem(DAISY_THEME_STORAGE_KEY, safeTheme);
  } catch {
    // Ignore storage quota or sandbox restrictions
  }
  return safeTheme;
}

export function applyDaisyThemeToRoot(
  themeId,
  rootElement,
) {
  const safeTheme = resolveDaisyTheme(themeId);
  const target =
    rootElement ?? (typeof document !== 'undefined' ? document.documentElement : null);
  target?.setAttribute('data-theme', safeTheme);
  return safeTheme;
}
