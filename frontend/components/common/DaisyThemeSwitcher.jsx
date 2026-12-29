import React from 'react';
import { Check, Moon, Palette, Sun } from 'lucide-react';
import { useDaisyTheme } from '../../context/ThemeContext.jsx';
import { DAISY_THEMES, isDarkDaisyTheme, toggleLightDarkTheme } from '../../utils/daisyThemeManager.js';

export const DaisyThemeSwitcher = ({
  variant = 'dropdown',
  className = '',
}) => {
  const { theme, setTheme } = useDaisyTheme();
  const isDark = isDarkDaisyTheme(theme);

  if (variant === 'cards') {
    return (
      <div className={`grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 ${className}`}>
        {DAISY_THEMES.map((option) => {
          const active = theme === option.id;
          return (
            <button
              key={option.id}
              type="button"
              data-testid={`daisy-theme-card-${option.id}`}
              aria-pressed={active}
              onClick={() => setTheme(option.id)}
              className={`card text-left border transition-all cursor-pointer bg-base-100 hover:border-primary/60 ${
                active ? 'border-primary ring-2 ring-primary/20' : 'border-base-300'
              }`}
            >
              <div className="card-body p-3.5 gap-3">
                {/* Scoped live DaisyUI miniature UI preview */}
                <div
                  data-theme={option.id}
                  className="rounded-lg bg-base-100 border border-base-300 overflow-hidden"
                >
                  <div className="px-2.5 py-1.5 bg-base-200 border-b border-base-300 flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-base-content truncate">
                      {option.label}
                    </span>
                    <div className="flex items-center gap-1 shrink-0" aria-hidden="true">
                      <span className="w-2.5 h-2.5 rounded-full bg-primary" />
                      <span className="w-2.5 h-2.5 rounded-full bg-secondary" />
                      <span className="w-2.5 h-2.5 rounded-full bg-accent" />
                    </div>
                  </div>
                  <div className="p-2.5 flex items-center justify-between gap-2">
                    <div className="space-y-1.5 flex-1">
                      <div className="h-1.5 w-3/4 rounded-full bg-base-content/20" />
                      <div className="h-1.5 w-1/2 rounded-full bg-base-content/10" />
                    </div>
                    <span className="px-2 py-0.5 rounded bg-primary text-primary-content text-[10px] font-semibold shrink-0">
                      Review
                    </span>
                  </div>
                </div>

                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-base-content">
                      {option.mode === 'dark' ? (
                        <Moon className="w-3.5 h-3.5 text-base-content/60 shrink-0" />
                      ) : (
                        <Sun className="w-3.5 h-3.5 text-base-content/60 shrink-0" />
                      )}
                      <span className="truncate">{option.label}</span>
                    </div>
                    <p className="text-[11px] text-base-content/65 mt-1 leading-snug">
                      {option.description}
                    </p>
                  </div>
                  {active && (
                    <span className="w-5 h-5 rounded-full bg-primary text-primary-content flex items-center justify-center shrink-0">
                      <Check className="w-3 h-3" />
                    </span>
                  )}
                </div>
              </div>
            </button>
          );
        })}
      </div>
    );
  }

  if (variant === 'compact') {
    return (
      <div className={`inline-flex items-center gap-2 ${className}`}>
        <button
          type="button"
          data-testid="daisy-quick-mode-toggle"
          aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
          onClick={() => setTheme(toggleLightDarkTheme(theme))}
          className="btn btn-ghost btn-xs btn-square border border-base-300 bg-base-200 text-base-content"
          title={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
        >
          {isDark ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
        </button>

        <label className="inline-flex items-center gap-2 text-xs text-base-content/75">
          <Palette className="w-3.5 h-3.5 text-primary shrink-0" aria-hidden="true" />
          <span className="sr-only">Theme</span>
          <select
            aria-label="Select DaisyUI color theme"
            data-testid="daisy-theme-select"
            value={theme}
            onChange={(e) => setTheme(e.target.value)}
            className="select select-xs select-bordered bg-base-200 text-base-content border-base-300 font-medium min-w-[144px]"
          >
            {DAISY_THEMES.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
      </div>
    );
  }

  const lightThemes = DAISY_THEMES.filter((t) => t.mode === 'light');
  const darkThemes = DAISY_THEMES.filter((t) => t.mode === 'dark');

  const renderMenuOption = (option) => {
    const active = theme === option.id;
    return (
      <li key={option.id}>
        <button
          type="button"
          data-testid={`header-theme-option-${option.id}`}
          onClick={() => {
            setTheme(option.id);
            if (document.activeElement instanceof HTMLElement) {
              document.activeElement.blur();
            }
          }}
          className={`flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs ${
            active ? 'menu-active font-semibold' : ''
          }`}
        >
          <span className="flex items-center gap-2 min-w-0">
            <span
              data-theme={option.id}
              className="inline-flex items-center gap-0.5 p-1 rounded bg-base-100 border border-base-300 shrink-0"
              aria-hidden="true"
            >
              <span className="w-1.5 h-3 rounded-xs bg-primary" />
              <span className="w-1.5 h-3 rounded-xs bg-secondary" />
              <span className="w-1.5 h-3 rounded-xs bg-accent" />
            </span>
            <span className="truncate">{option.label}</span>
          </span>
          {active && <Check className="w-3.5 h-3.5 shrink-0" />}
        </button>
      </li>
    );
  };

  return (
    <div className={`dropdown dropdown-end ${className}`}>
      <button
        type="button"
        tabIndex={0}
        aria-label="Switch DaisyUI theme"
        data-testid="header-daisy-theme-btn"
        className="btn btn-ghost btn-sm px-2.5 gap-1.5 text-xs font-medium text-base-content/80 hover:text-base-content"
      >
        <Palette className="w-4 h-4 shrink-0 text-primary" />
        <span className="hidden xl:inline whitespace-nowrap">Theme</span>
      </button>

      <div
        tabIndex={0}
        className="dropdown-content z-50 mt-2 w-64 rounded-box bg-base-100 border border-base-300 shadow-xl p-2 space-y-2"
      >
        <div className="px-2.5 py-1.5 flex items-center justify-between border-b border-base-300">
          <span className="text-[11px] font-semibold text-base-content/70">Workspace Theme</span>
          <button
            type="button"
            onClick={() => setTheme(toggleLightDarkTheme(theme))}
            className="btn btn-ghost btn-xs gap-1 text-[11px] font-medium"
          >
            {isDark ? <Sun className="w-3 h-3" /> : <Moon className="w-3 h-3" />}
            {isDark ? 'Light' : 'Dark'}
          </button>
        </div>

        <ul className="menu menu-sm p-0 gap-0.5">
          <li className="menu-title text-[10px] py-0.5 px-2.5 text-base-content/50">Light</li>
          {lightThemes.map(renderMenuOption)}
          <li className="menu-title text-[10px] py-0.5 px-2.5 mt-1 text-base-content/50">Dark</li>
          {darkThemes.map(renderMenuOption)}
        </ul>
      </div>
    </div>
  );
};
