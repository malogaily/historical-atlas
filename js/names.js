// Localized polity names: curated dictionary → Wikipedia language links → English.

import { langTitles, stripParen } from './wiki.js';
import { takeEarly } from './i18n.js';

const dicts = {};
const wikiNames = {};

const PAREN = /^(.*?)\s*\(([^)]+)\)\s*$/;
const RULERS = { // the "(France)" style suffixes in colonial-era names
  France: 'France', FR: 'France', UK: 'United Kingdom', GB: 'United Kingdom', Italy: 'Italy', IT: 'Italy',
  Portugal: 'Portugal', Belgium: 'Belgium', Spain: 'Spain', USA: 'United States', Netherlands: 'Netherlands',
  Soviet: 'USSR', USSR: 'USSR', Egypt: 'Egypt', 'British Raj': 'British Raj',
};

export async function loadNames(lang) {
  if (lang === 'en' || dicts[lang]) return;
  dicts[lang] = await takeEarly(`data/names/${lang}.json`).then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
  wikiNames[lang] = wikiNames[lang] || {};
}

function lookup(name, lang) {
  const d = dicts[lang] || {};
  if (d[name]) return d[name];
  const m = name.match(PAREN);
  if (m) {
    const base = d[m[1]] || wikiNames[lang]?.[m[1]];
    const ruler = d[RULERS[m[2]] || m[2]];
    if (base) return ruler ? `${base} (${ruler})` : base;
  }
  return wikiNames[lang]?.[name] || null;
}

export function polityName(name, lang) {
  if (!name || lang === 'en') return name;
  return lookup(name, lang) || name;
}

/** Look up names the dictionary lacks via Wikipedia; resolves true if anything new was found. */
export async function resolveMissing(names, lang) {
  if (lang === 'en') return false;
  wikiNames[lang] ||= {};
  const missing = [...new Set(names)].filter((n) => n && !lookup(n, lang))
    .map((n) => (n.match(PAREN)?.[1]) || n);
  if (!missing.length) return false;
  const found = await langTitles([...new Set(missing)], lang);
  let changed = false;
  for (const [en, local] of Object.entries(found)) {
    wikiNames[lang][en] = stripParen(local);
    changed = true;
  }
  return changed;
}
