// Search box: people and events (names in every language), cities and routes, and polities (any snapshot).

import { t, lang, pick, fmtGreg } from './i18n.js';
import { CAT_GLYPH, polityHue } from './map.js';

const MAX_RESULTS = 12;

/** Fold case, accents and Arabic spelling variants so "ابن سينا", "إبن سينا" and "ibn sina" all match. */
export function normalize(s) {
  return String(s || '')
    .toLocaleLowerCase('en') // before NFD, so Turkish İ loses its dot below
    .normalize('NFD')
    .replace(/[\u0300-\u036f\u064b-\u065f\u0670\u0640]/g, '') // Latin accents, Arabic harakat, tatweel
    .replace(/ı/g, 'i')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/[ةۀہھ]/g, 'ه') // Persian and Urdu forms of heh
    .replace(/[ىیےې]/g, 'ي') // Persian and Urdu yeh
    .replace(/ک/g, 'ك')
    .replace(/[ؤ]/g, 'و')
    .replace(/[ئ]/g, 'ي')
    .replace(/\u200c/g, ' ') // Persian half-space
    .replace(/[ʼʻ'’`‘-]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

// 0 = the whole name starts with the query, 1 = a word does, 2 = it appears inside.
// Arabic names also match after a leading "ال" ("سلاجقة" finds "السلاجقة").
function score(hay, q) {
  if (hay.startsWith(q)) return 0;
  const i = hay.indexOf(q);
  if (i < 0) return -1;
  const prev = hay.slice(Math.max(0, i - 2), i);
  return (hay[i - 1] === ' ' || prev === 'ال' || hay[i - 1] === '(') ? 1 : 2;
}

export function initSearch({
  input, list, getItems, getPolities, getPlaces = () => [], placeMeta, nameOf, initialOf, spanOf, onPick,
  parseYear = () => [], parseDate = () => [],
}) {
  let results = [];
  let active = -1;
  let polityIndex = null; // [{ name, years, keys }] for the current language
  let polityLang = null;
  const itemKeys = new WeakMap(); // item or place -> its names, normalized

  function polities() {
    const src = getPolities();
    if (!src) return [];
    if (polityLang !== lang() || !polityIndex) {
      polityLang = lang();
      polityIndex = Object.entries(src).map(([name, years]) => {
        const local = nameOf(name);
        return { name, years, keys: [...new Set([normalize(local), normalize(name)])] };
      });
    }
    return polityIndex;
  }

  function keysOf(it) {
    // a city's names of other eras find it too: "Londinium", "Khanbaliq", "إيلياء"
    if (!itemKeys.has(it)) itemKeys.set(it, [it.name, ...(it.names || []).map((e) => e.name)].flatMap((n) => Object.values(n || {})).map(normalize));
    return itemKeys.get(it);
  }

  function find(raw) {
    // a year ("1453", "857 AH", "500 BC"...) comes first: picking it moves the timeline there
    const years = [...parseDate(raw), ...parseYear(raw).map((y) => ({ kind: 'year', ...y }))];
    const q = normalize(raw);
    if (q.length < 2) return years;
    const out = [];
    for (const it of getItems()) {
      const s = Math.min(...keysOf(it).map((k) => score(k, q)).filter((v) => v >= 0));
      if (Number.isFinite(s)) out.push({ kind: 'item', item: it, s, len: pick(it.name).length });
    }
    for (const { place, kind } of getPlaces()) {
      const s = Math.min(...keysOf(place).map((k) => score(k, q)).filter((v) => v >= 0));
      if (Number.isFinite(s)) out.push({ kind: 'place', placeKind: kind, place, s: s + 0.25, len: pick(place.name).length });
    }
    for (const p of polities()) {
      const s = Math.min(...p.keys.map((k) => score(k, q)).filter((v) => v >= 0));
      if (Number.isFinite(s)) out.push({ kind: 'polity', name: p.name, years: p.years, s: s + 0.5, len: nameOf(p.name).length });
    }
    // Polities that live long (many snapshots) are the ones people usually mean.
    const sorted = out.sort((a, b) => a.s - b.s
      || (b.years?.length || 0) - (a.years?.length || 0)
      || a.len - b.len);
    // The best city or monument found also offers its place history ("What happened here?").
    const at = sorted.findIndex((r) => r.kind === 'place' && (r.placeKind === 'city' || r.placeKind === 'monument'));
    if (at >= 0 && at < MAX_RESULTS - 1) sorted.splice(at + 1, 0, { kind: 'here', place: sorted[at].place, placeKind: sorted[at].placeKind });
    return [...years, ...sorted].slice(0, MAX_RESULTS);
  }

  function row(r, i) {
    const li = document.createElement('li');
    li.className = 'sr-item';
    li.id = `sr-${i}`;
    li.setAttribute('role', 'option');
    li.innerHTML = '<span class="sr-icon"></span><span><div class="sr-name"></div><div class="sr-meta"></div></span>';
    const icon = li.querySelector('.sr-icon');
    if (r.kind === 'year') {
      li.classList.add('sr-year');
      icon.textContent = '⧗';
      li.querySelector('.sr-name').textContent = r.label;
      li.querySelector('.sr-meta').textContent = t('search.goYear');
    } else if (r.kind === 'date') {
      li.classList.add('sr-year', 'sr-date');
      icon.textContent = '▦';
      li.querySelector('.sr-name').textContent = r.label;
      li.querySelector('.sr-meta').textContent = t('search.goDate');
    } else if (r.kind === 'item') {
      const it = r.item;
      li.classList.add(`sr-${it.type}`, `cat-${it.cat}`);
      li.querySelector('.sr-name').textContent = pick(it.name);
      if (it.type === 'person') {
        icon.textContent = initialOf(pick(it.name));
        li.querySelector('.sr-meta').textContent = `${t('type.person')}${it.alive ? ` · ${t('person.living')}` : ''} · ${spanOf(it)}`;
      } else {
        icon.textContent = CAT_GLYPH[it.cat] || '◆';
        icon.style.background = `var(--cat-${it.cat})`;
        li.querySelector('.sr-meta').textContent = `${t(`cat.${it.cat}`)} · ${spanOf(it)}`;
      }
    } else if (r.kind === 'here') {
      li.classList.add('sr-here');
      icon.textContent = '⌖';
      li.querySelector('.sr-name').textContent = t('here.searchRow', { name: pick(r.place.name) });
      li.querySelector('.sr-meta').textContent = t('here.searchMeta');
    } else if (r.kind === 'place') {
      li.classList.add('sr-place', `sr-${r.placeKind}`);
      if (r.placeKind === 'route') li.classList.add(`route-${r.place.kind}`);
      if (r.placeKind === 'region') li.classList.add(`region-${r.place.kind}`);
      if (r.placeKind === 'journey') li.classList.add(`journey-${r.place.kind}`);
      li.querySelector('.sr-name').textContent = pick(r.place.name);
      li.querySelector('.sr-meta').textContent = placeMeta ? placeMeta(r.place, r.placeKind) : '';
    } else {
      li.classList.add('sr-polity');
      const local = nameOf(r.name);
      li.querySelector('.sr-name').textContent = local;
      icon.style.setProperty('--c', `hsl(${polityHue(r.name)} 45% 42%)`);
      const first = r.years[0]; const last = r.years[r.years.length - 1];
      const when = first === last ? fmtGreg(first) : `${fmtGreg(first)} – ${fmtGreg(last)}`;
      li.querySelector('.sr-meta').textContent = `${t('type.polity')} · ${t('search.onMaps', { years: when })}${local !== r.name ? ` · ${r.name}` : ''}`;
    }
    li.addEventListener('mousedown', (e) => { e.preventDefault(); choose(i); });
    return li;
  }

  function render() {
    if (!results.length) {
      const q = normalize(input.value);
      if (q.length < 2 && !parseYear(input.value).length && !parseDate(input.value).length) { close(); return; }
      const li = document.createElement('li');
      li.className = 'sr-empty';
      li.textContent = t('search.none');
      list.replaceChildren(li);
    } else {
      list.replaceChildren(...results.map(row));
    }
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    setActive(results.length ? 0 : -1);
  }

  function setActive(i) {
    active = i;
    list.querySelectorAll('.sr-item').forEach((el, k) => el.setAttribute('aria-selected', String(k === i)));
    if (i >= 0) {
      input.setAttribute('aria-activedescendant', `sr-${i}`);
      list.children[i]?.scrollIntoView({ block: 'nearest' });
    } else input.removeAttribute('aria-activedescendant');
  }

  function close() {
    list.hidden = true;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
    active = -1;
  }

  function choose(i) {
    const r = results[i];
    if (!r) return;
    close();
    input.blur();
    onPick(r);
  }

  let timer = null;
  input.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => { results = find(input.value); render(); }, 80);
  });
  input.addEventListener('focus', () => { if (input.value) { results = find(input.value); render(); } });
  input.addEventListener('blur', () => setTimeout(close, 120));
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' && results.length) { e.preventDefault(); setActive((active + 1) % results.length); }
    else if (e.key === 'ArrowUp' && results.length) { e.preventDefault(); setActive((active - 1 + results.length) % results.length); }
    else if (e.key === 'Enter') { e.preventDefault(); if (active >= 0) choose(active); }
    else if (e.key === 'Escape') { close(); input.blur(); }
  });

  return {
    /** Re-run the query (after a language change, or when Wikipedia names arrive). */
    refresh() { polityIndex = null; if (!list.hidden) { results = find(input.value); render(); } },
  };
}
