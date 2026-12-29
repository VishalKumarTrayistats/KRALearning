import test from 'node:test';
import assert from 'node:assert/strict';
import { DAISY_THEMES, DAISY_THEME_STORAGE_KEY, applyDaisyThemeToRoot, isDarkDaisyTheme, isValidDaisyTheme, loadStoredDaisyTheme, resolveDaisyTheme, saveStoredDaisyTheme, toggleLightDarkTheme } from './daisyThemeManager.js';

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
  };
}

test('DAISY_THEMES defines custom Trayistats dark/light and curated built-in themes with valid modes', () => {
  assert.equal(DAISY_THEMES.length, 6);
  assert.equal(isValidDaisyTheme('trayistats-dark'), true);
  assert.equal(isValidDaisyTheme('trayistats-light'), true);
  assert.equal(isValidDaisyTheme('nord'), true);
  assert.equal(isValidDaisyTheme('corporate'), true);
  assert.equal(isValidDaisyTheme('dim'), true);
  assert.equal(isValidDaisyTheme('night'), true);
  assert.equal(isValidDaisyTheme('unknown-theme'), false);
  assert.equal(isDarkDaisyTheme('trayistats-dark'), true);
  assert.equal(isDarkDaisyTheme('dim'), true);
  assert.equal(isDarkDaisyTheme('nord'), false);
  assert.equal(isDarkDaisyTheme('trayistats-light'), false);
});

test('toggleLightDarkTheme flips between dark and light custom studio themes cleanly', () => {
  assert.equal(toggleLightDarkTheme('trayistats-dark'), 'trayistats-light');
  assert.equal(toggleLightDarkTheme('dim'), 'trayistats-light');
  assert.equal(toggleLightDarkTheme('night'), 'trayistats-light');
  assert.equal(toggleLightDarkTheme('trayistats-light'), 'trayistats-dark');
  assert.equal(toggleLightDarkTheme('nord'), 'trayistats-dark');
  assert.equal(toggleLightDarkTheme('corporate'), 'trayistats-dark');
});

test('resolveDaisyTheme trims valid names and falls back safely for unknown values', () => {
  assert.equal(resolveDaisyTheme('  nord  '), 'nord');
  assert.equal(resolveDaisyTheme('invalid', 'trayistats-light'), 'trayistats-light');
  assert.equal(resolveDaisyTheme(null, 'trayistats-dark'), 'trayistats-dark');
});

test('saveStoredDaisyTheme and loadStoredDaisyTheme round-trip persisted theme cleanly', () => {
  const storage = createMemoryStorage();
  assert.equal(loadStoredDaisyTheme(storage), null);
  saveStoredDaisyTheme('dim', storage);
  assert.equal(storage.getItem(DAISY_THEME_STORAGE_KEY), 'dim');
  assert.equal(loadStoredDaisyTheme(storage), 'dim');
});

test('applyDaisyThemeToRoot sets data-theme attribute on document root', () => {
  const attrs = {};
  const mockRoot = {
    setAttribute: (name, value) => {
      attrs[name] = value;
    },
  };
  const applied = applyDaisyThemeToRoot('nord', mockRoot);
  assert.equal(applied, 'nord');
  assert.equal(attrs['data-theme'], 'nord');
});
