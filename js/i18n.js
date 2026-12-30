// Interface strings, number formatting and localized data fields.
//
// Adding a language: add it to locales/index.json, create locales/<code>.json
// (copy en.json), and optionally data/names/<code>.json for polity names.
// Data entries ({ar, en, …}) fall back to English when a language is missing.

import { splitGreg, splitHijri } from './calendar.js';

let index = null;
let strings = {};
let fallback = {};
let current = null;
let numFmt = null;
const listeners = new Set();

/** A fetch the page head started early (index.html), else a new one. Each early one is used once. */
export function takeEarly(url) {
  const early = window.__early?.[url];
  if (early) { delete window.__early[url]; return early.catch(() => fetch(url)); }
  return fetch(url);
}

export async function initI18n() {
  [index, fallback] = await Promise.all(['locales/index.json', 'locales/en.json'].map((u) => takeEarly(u).then((r) => r.json())));
}

export const languages = () => index.languages;
export const lang = () => current.code;
export const dir = () => current.dir;

/** The language asked for (a link's or the saved one), else the browser's first one we have, else English. */
export function resolveLang(wanted) {
  const codes = index.languages.map((l) => l.code);
  if (wanted && codes.includes(wanted)) return wanted;
  // "pt-BR" → "pt"; "in" is the old code some browsers still give for Indonesian.
  // The page head (index.html) makes the same choice, to fetch that language's files early.
  const own = (navigator.languages || [navigator.language]).map((l) => String(l).toLowerCase().split('-')[0].replace(/^in$/, 'id'));
  return own.find((l) => codes.includes(l)) || index.default;
}

export async function setLang(code) {
  code = resolveLang(code);
  const meta = index.languages.find((l) => l.code === code);
  strings = code === 'en' ? fallback : await takeEarly(`locales/${code}.json`).then((r) => r.json()).catch(() => ({}));
  current = meta;
  numFmt = new Intl.NumberFormat(`${code}-u-nu-${meta.numbering || 'latn'}`, { useGrouping: false });
  document.documentElement.lang = code;
  document.documentElement.dir = meta.dir;
  try { localStorage.setItem('atlas.lang', code); } catch { /* private mode */ }
  applyDom();
  listeners.forEach((fn) => fn(code));
}

export const onLangChange = (fn) => listeners.add(fn);

export function t(key, params) {
  let s = strings[key] ?? fallback[key] ?? key;
  if (params) for (const [k, v] of Object.entries(params)) s = s.replaceAll(`{${k}}`, v);
  return s;
}

export function applyDom(root = document) {
  root.querySelectorAll('[data-i18n]').forEach((el) => { el.textContent = t(el.dataset.i18n); });
  root.querySelectorAll('[data-i18n-title]').forEach((el) => {
    el.title = t(el.dataset.i18nTitle);
    el.setAttribute('aria-label', el.title);
  });
  root.querySelectorAll('[data-i18n-placeholder]').forEach((el) => { el.placeholder = t(el.dataset.i18nPlaceholder); });
  root.querySelectorAll('[data-i18n-aria]').forEach((el) => { el.setAttribute('aria-label', t(el.dataset.i18nAria)); });
  document.title = t('app.title');
}

export const num = (n) => numFmt.format(n);

/** Parse a number typed in Western or Arabic-Indic / Persian digits. */
export function parseNum(s) {
  const map = { '٠': 0, '١': 1, '٢': 2, '٣': 3, '٤': 4, '٥': 5, '٦': 6, '٧': 7, '٨': 8, '٩': 9,
    '۰': 0, '۱': 1, '۲': 2, '۳': 3, '۴': 4, '۵': 5, '۶': 6, '۷': 7, '۸': 8, '۹': 9 };
  const norm = String(s).trim().replace(/[٠-٩۰-۹]/g, (d) => map[d]);
  const m = norm.match(/-?\d+/);
  return m ? parseInt(m[0], 10) : NaN;
}

export function fmtGreg(y) {
  const { n, before } = splitGreg(y);
  return `${num(n)} ${t(before ? 'era.greg.before' : 'era.greg.after')}`;
}

export function fmtHijri(h) {
  const { n, before } = splitHijri(h);
  return `${num(n)} ${t(before ? 'era.hijri.before' : 'era.hijri.after')}`;
}

/** Pick the current language from a {ar, en, …} object. */
export function pick(obj) {
  if (obj == null) return '';
  if (typeof obj === 'string') return obj;
  return obj[current.code] ?? obj.en ?? Object.values(obj)[0] ?? '';
}
