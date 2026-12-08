// Theme switch: System (default), Light, Dark. The choice is stored in the browser and applied
// as data-theme on <html>; the CSS holds both colour sets (docs/BRANDING.md).

export const THEMES = ['system', 'light', 'dark'];
export const STORAGE_KEY = 'studbench.theme';

export function normalizeTheme(value) {
  return THEMES.includes(value) ? value : 'system';
}

/** The colours actually in use: "light" or "dark". */
export function effectiveTheme(choice, prefersDark) {
  const theme = normalizeTheme(choice);
  if (theme === 'system') return prefersDark ? 'dark' : 'light';
  return theme;
}

export function readTheme(storage) {
  try {
    return normalizeTheme(storage.getItem(STORAGE_KEY));
  } catch {
    return 'system';
  }
}

export function storeTheme(storage, value) {
  try {
    storage.setItem(STORAGE_KEY, normalizeTheme(value));
  } catch {
    // private mode or storage disabled: the choice lasts until the page is closed
  }
}
