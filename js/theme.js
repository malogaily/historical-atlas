// Day and night themes. With no choice saved the page follows the system setting; the header
// button saves a choice. The theme is the data-theme attribute on <html>, which a small script
// in the page head sets before anything is drawn.

const KEY = 'atlas.theme';
const system = matchMedia('(prefers-color-scheme: dark)');
const listeners = new Set();

function saved() {
  try { const v = localStorage.getItem(KEY); return v === 'dark' || v === 'light' ? v : null; } catch { return null; }
}

export const isDark = () => (saved() ?? (system.matches ? 'dark' : 'light')) === 'dark';

function apply() {
  const dark = isDark();
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#120e0a' : '#1d1711');
  listeners.forEach((fn) => fn(dark));
}

export function toggleTheme() {
  try { localStorage.setItem(KEY, isDark() ? 'light' : 'dark'); } catch { /* private mode */ }
  apply();
}

export function onTheme(fn) { listeners.add(fn); }

system.addEventListener('change', () => { if (!saved()) apply(); });
apply();
