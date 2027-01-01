import {
  initI18n, setLang, resolveLang, languages, lang, t, onLangChange, dir,
  fmtGreg, fmtHijri, num, pick, parseNum, takeEarly,
} from './i18n.js';
import { hijriRangeOfGregYear, gregOfHijriYear, splitHijri, addYears, CALENDARS, calRange, gregOfCalYear } from './calendar.js';
import { Timeline, yearToPos, posToYear, yearsPerFrac, MIN_YEAR, MAX_YEAR } from './timeline.js';
import { AtlasMap, CAT_GLYPH, featureSpot, polityHue } from './map.js';
import { Globe } from './globe.js';
import { loadNames, polityName, resolveMissing } from './names.js';
import { summary, localizedSummary, arabicThumb, imagePage, imageCredits } from './wiki.js';
import { initSearch } from './search.js';
import { makeSheet } from './sheet.js';
import { isDark, toggleTheme, onTheme } from './theme.js';
import { mapPictureSafe } from './export.js';
import {
  canSpeak, speak, stopSpeaking, onSpeech, speakingKey, setDownloadPrompt, voiceProgress,
  RATES, speechPrefs, setSpeechPrefs, voiceChoices, voiceInUse,
} from './speech.js';
import { allFavs, isFav, onFavs, toggleFav, removeFav, addFavs, encodeFavs, decodeFavs } from './favs.js';

const $ = (id) => document.getElementById(id);

const state = {
  year: 1500,
  filters: { person: true, event: true, labels: true, places: true, living: false, women: false, blank: true },
  places: { cities: [], routes: [], regions: [], journeys: [], battles: [], monuments: [], discoveries: [] }, // data/places.json, journeys.json, battles.json, monuments.json
  battleParties: {},
  journeyStop: null, // { journey, index }: the stop picked in a journey's card
  cats: new Set(Object.keys(CAT_GLYPH)),
  polityNames: null, // name -> snapshot years, for search
  bordersReady: Promise.resolve(),
  primaryCal: localStorage.getItem('atlas.cal') || 'greg', // which calendar comes first
  cals: [], // the calendar shown beside the Gregorian one, if any: an id of CALENDARS (applyCalendars)
  snapshots: [],
  borderUrls: [],
  corrections: {},
  borderYear: null,
  items: [],
  playing: null,
  play: null, // playback options, filled from this device at start
  sharedFavs: null, // a favourites list opened from a link, until it is added or put aside
  open: null, // what the info card shows
  compare: null, // year of the border map shown beside the current one, or null
  tours: [],
  tour: null, // { tour, step } while a guided tour is open; { tour: null } while choosing one
};

const borderCache = new Map();
let borderToken = 0;

// ------------------------------------------------------------------ helpers

function fmtHijriRange(y) {
  const [a, b] = hijriRangeOfGregYear(y);
  if (a === b) return fmtHijri(a);
  const sa = splitHijri(a); const sb = splitHijri(b);
  if (sa.before === sb.before) return `${num(sa.n)}–${num(sb.n)} ${t(sa.before ? 'era.hijri.before' : 'era.hijri.after')}`;
  return `${fmtHijri(a)} – ${fmtHijri(b)}`;
}

// A Gregorian year or span in one of the other calendars, or '' if it starts before that calendar's
// first year (Hijri goes on, as years before the Hijra).
function fmtCal(id, a, b = null) {
  if (id === 'hijri') return b == null || a === b ? fmtHijriRange(a) : fmtHijriSpan(a, b);
  const from = calRange(id, a);
  if (from[1] < 1) return '';
  const lo = Math.max(1, from[0]);
  const hi = b == null || a === b ? from[1] : calRange(id, b)[1];
  const sep = b == null || a === b ? '–' : ' – ';
  return `${lo === hi ? num(lo) : `${num(lo)}${sep}${num(hi)}`} ${t(`era.${id}`)}`;
}
/** The same in every calendar shown: { hijri: '583 AH', … }, for calText and calLead. */
const inCals = (a, b) => Object.fromEntries(state.cals.map((id) => [id, fmtCal(id, a, b)]));

/** A year or span: { g: in the Gregorian calendar, alt: in the others shown }. */
function fmtSpan(a, b) {
  if (b == null || a === b) return { g: fmtGreg(a), alt: inCals(a) };
  const sameEra = (a < 0) === (b < 0);
  const g = sameEra ? `${num(Math.abs(a))} – ${fmtGreg(b)}` : `${fmtGreg(a)} – ${fmtGreg(b)}`;
  return { g, alt: inCals(a, b) };
}

function fmtHijriSpan(a, b) {
  const ha = hijriRangeOfGregYear(a)[0]; const hb = hijriRangeOfGregYear(b)[1];
  const sa = splitHijri(ha); const sb = splitHijri(hb);
  return sa.before === sb.before ? `${num(sa.n)} – ${fmtHijri(hb)}` : `${fmtHijri(ha)} – ${fmtHijri(hb)}`;
}

// ------------------------------------------------------------------ calendars

// Gregorian years are always shown. One other calendar (CALENDARS in js/calendar.js) can be
// added with the calendar button beside the year box; until someone chooses, there is none, in any
// language (except for whoever had already put Hijri years first). Another calendar needs a line in
// CALENDARS and its name and era in the locales (cal.<id>, era.<id>).
const WIDE = '  ·  ';
/** A date in the calendars shown, the leading one first. `alt` is inCals' or fmtDay's object. */
function calText(g, alt, sep = ' · ') {
  const all = { greg: g, ...alt };
  return [state.primaryCal, 'greg', ...state.cals].filter((id, i, a) => a.indexOf(id) === i && all[id]).map((id) => all[id]).join(sep);
}
/** A date in the leading calendar alone (Gregorian where that calendar has no such year). */
const calLead = (g, alt) => alt[state.primaryCal] || g;
/** A year in the leading calendar, with the Gregorian one after it: "583 AH (1187 CE)". */
const calBoth = (y) => { const g = fmtGreg(y); const lead = calLead(g, inCals(y)); return lead === g ? g : `${lead} (${g})`; };
const calKey = () => `${state.primaryCal}|${state.cals}`;
function applyCalendars() {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem('atlas.cals')); } catch { /* not a list */ }
  const first = localStorage.getItem('atlas.cal');
  const want = Array.isArray(saved) ? saved : first === 'hijri' ? ['hijri'] : [];
  state.cals = Object.keys(CALENDARS).filter((id) => want.includes(id)).slice(0, 1);
  state.primaryCal = state.cals.includes(first) ? first : 'greg';
  document.body.classList.toggle('one-cal', !state.cals.length);
  renderCalList();
}

// A living person ("alive": true) has no end year: shown up to today and dated "1961 –".
const lifeEnd = (it) => it.end ?? (it.alive ? MAX_YEAR : it.start + 60);
// The first year a person is on the map: from about 20, when they could have made their mark, or
// from halfway through a shorter life (Tutankhamun). Nobody is shown as a newborn.
const activeFrom = (it) => it.start + Math.min(20, Math.floor((lifeEnd(it) - it.start) / 2));
// Whether a person or event passes the list's filters ("Living people" shows only those alive today,
// "Women" only women).
const passes = (it) => state.filters[it.type] && state.cats.has(it.cat) && (!state.filters.living || !!it.alive)
  && (!state.filters.women || !!it.woman);
// A person's age in a year of their life, or null (only the birth year is known, so it is "about").
const ageIn = (it, y) => (it.type === 'person' && y >= it.start && y <= lifeEnd(it) ? y - it.start : null);
// Exact days ("day" and "endDay", "MM-DD") are written as the sources give them: in the Julian calendar
// before 15 October 1582, in the Gregorian after. Its date in another calendar is that of the same day.
const isJulian = (y, m, d) => y < 1582 || (y === 1582 && (m < 10 || (m === 10 && d < 15)));
function dayToDate(y, m, d) {
  const a = Math.floor((14 - m) / 12); const yy = (y < 0 ? y + 1 : y) + 4800 - a; const mm = m + 12 * a - 3;
  const base = d + Math.floor((153 * mm + 2) / 5) + 365 * yy + Math.floor(yy / 4);
  const jd = isJulian(y, m, d) ? base - 32083 : base - Math.floor(yy / 100) + Math.floor(yy / 400) - 32045;
  return { jd, date: new Date((jd - 2440588) * 86400000) };
}
const HIJRA_JD = 1948440; // 16 July 622 (Julian), 1 Muharram 1 AH
/** A day of a year as "23 April 1564 CE" and in the other calendars shown, in the chosen language. */
function fmtDay(y, key) {
  const [m, d] = key.split('-').map(Number);
  const loc = lang() === 'en' ? 'en-GB' : lang(); // "14 June", not "June 14"
  let g = `${new Intl.DateTimeFormat(loc, { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(Date.UTC(2000, m - 1, d))} ${fmtGreg(y)}`;
  if (isJulian(y, m, d)) g += ` ${t('card.julian')}`;
  const { jd, date } = dayToDate(y, m, d);
  g = localDigits(g);
  const alt = {};
  for (const id of state.cals) {
    if (id === 'hijri' ? jd >= HIJRA_JD : calRange(id, y)[0] >= 1) alt[id] = calDay(id, date, y);
  }
  return calText(g, alt);
}
/** A day in another calendar, in the chosen language: "2 Rajab 971 AH", "13 Esfand 571 SH". */
function calDay(id, date, y) {
  if (id === 'buddhist') return fmtCal(id, y); // its days are the Gregorian ones: only the year differs
  const loc = lang() === 'en' ? 'en-GB' : lang();
  try {
    const f = new Intl.DateTimeFormat(`${loc}-u-ca-${CALENDARS[id].intl}`, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
    if (id === 'hijri') return localDigits(f.format(date));
    // the browser's own era marks differ ("AP", "ERA1"): the atlas's go in their place
    const p = Object.fromEntries(f.formatToParts(date).map((x) => [x.type, x.value]));
    return localDigits(`${p.day.replace(/^0/, '')} ${p.month} ${p.year} ${t(`era.${id}`)}`);
  } catch { return ''; } // no such calendar here
}
/** The card's exact days: born and died, or the day an event happened and ended. */
function renderDays(it) {
  const lines = [];
  const w = it.woman ? 'W' : '';
  if (it.day) lines.push(t(it.type === 'person' ? `card.bornOn${w}` : 'card.on', { date: fmtDay(it.start, it.day) }));
  if (it.endDay && it.end != null) lines.push(t(it.type === 'person' ? `card.diedOn${w}` : 'card.endedOn', { date: fmtDay(it.end, it.endDay) }));
  $('infoDays').textContent = lines.join('\n');
  $('infoDays').hidden = !lines.length;
}
function itemSpan(it) {
  if (!it.alive || it.end != null) return fmtSpan(it.start, it.end);
  return { g: `${fmtGreg(it.start)} –`, alt: Object.fromEntries(Object.entries(inCals(it.start)).map(([id, v]) => [id, v && `${v} –`])) };
}

const nameOf = (n) => polityName(n, lang());
const isPeople = (n) => Boolean(state.peoples?.has(n));

// First meaningful letter of a name, for markers without a picture
// (skips Arabic titles and the article "ال").
function initialOf(name) {
  const s = name.replace(/^(الإمام|الشيخ|الشريف|الأمير|الملك|السلطان|الشاه|النبي|المعمار|المهاتما)\s+/, '')
    .replace(/^ال(?=\S{2})/, '');
  return s.match(/[\p{Lu}\p{Ll}\p{Lt}\p{Lo}]/u)?.[0].toLocaleUpperCase() || '•'; // past a leading ʿ, as in "ʿAmr"
}

function snapshotFor(y) {
  let s = null;
  for (const snap of state.snapshots) if (snap.year <= y) s = snap;
  return s;
}

// ------------------------------------------------------------------ borders

// Zoomed out, the map uses light copies of the border maps (data/borders/lo, about half the size:
// see tools/build_lo_borders.py); zooming in past LO_ZOOM loads the full one. The globe goes by its
// own zoom (its zoom 1 is the flat map's 3).
const LO_ZOOM = 4;
const viewZoom = () => (globe?.on ? Math.log2(globe.zoom) + 3 : atlas.map.getZoom());
const wantLo = () => viewZoom() <= LO_ZOOM;
// On a slow or data-saving connection nothing is fetched ahead of need.
const slowNet = () => Boolean(navigator.connection?.saveData) || /2g|3g/.test(navigator.connection?.effectiveType || '');
const whenIdle = (fn) => (window.requestIdleCallback ? requestIdleCallback(fn, { timeout: 5000 }) : setTimeout(fn, 1500));

async function fetchBorders(snap, { lo = false, fallback = true } = {}) {
  const key = lo ? `lo/${snap.file}` : snap.file;
  if (borderCache.has(key)) return borderCache.get(key);
  // Local copy first; the pinned CDN copy only if the local file is missing (it has no light copies).
  const urls = lo ? state.borderUrls.slice(0, 1) : state.borderUrls;
  const get = async (i) => {
    try {
      const r = await takeEarly(urls[i] + key);
      if (!r.ok) throw new Error(r.status);
      return await r.json();
    } catch (err) {
      if (i + 1 < urls.length) return get(i + 1);
      throw err;
    }
  };
  const p = get(0).then((gj) => applyCorrections(gj, snap.year));
  borderCache.set(key, p);
  p.catch(() => borderCache.delete(key));
  if (!fallback) return p;
  // no light copy: the full map will do; and offline without the full map, the light copy
  return p.catch(() => fetchBorders(snap, { lo: !lo, fallback: false }));
}

// Our label fixes (data/corrections.json) on top of the dataset: names and links only.
function applyCorrections(gj, year) {
  const fix = state.corrections[year];
  if (!fix || !gj?.features) return gj;
  for (const f of gj.features) {
    const p = f.properties;
    if (!p) continue;
    const c = fix[p.NAME];
    if (c) {
      p.ORIG_NAME = p.NAME;
      p.FIX_WHY = c.why;
      p.NAME = c.NAME;
      if (c.wiki) p.wikipedia = `https://en.wikipedia.org/wiki/${encodeURIComponent(c.wiki.replace(/ /g, '_'))}`;
    }
    for (const k of ['SUBJECTO', 'PARTOF']) if (fix[p[k]]) p[k] = fix[p[k]].NAME;
  }
  return gj;
}

async function updateBorders() {
  const snap = snapshotFor(state.year);
  // the light copy only while zoomed out, and never once the full map is here anyway
  const lo = Boolean(snap) && wantLo() && !borderCache.has(snap.file);
  if (snap?.year === state.borderYear && (!state.borderLo || lo)) return;
  const token = ++borderToken;
  const badge = $('bordersBadge');
  if (!snap) {
    state.borderYear = null;
    state.borderGj = null;
    state.shownYear = null;
    atlas.setBorders(null);
    globe?.setBorders(null);
    badge.textContent = t('map.noData');
    badge.hidden = false;
    return;
  }
  const loading = setTimeout(() => { $('mapLoading').hidden = false; }, 150);
  try {
    const gj = await fetchBorders(snap, { lo });
    if (token !== borderToken) return;
    // the same year in more detail: keep the open state selected
    const keep = state.borderYear === snap.year && state.open?.kind === 'polity' ? state.open.name : null;
    state.borderYear = snap.year;
    state.borderLo = gj === await borderCache.get(`lo/${snap.file}`)?.catch(() => null);
    // the same year in more detail stays still; a new year's borders move
    atlas.setBorders(gj, { still: state.shownYear === snap.year, ms: state.playing ? 1700 : 1100 });
    state.shownYear = snap.year;
    state.borderGj = gj;
    globe?.setBorders(gj);
    if (keep) atlas.selectByName(keep, { fly: false });
    renderBadge();
    if (['polity', 'here'].includes(state.open?.kind)) renderSource(state.open.loc);
    state.open?.retitle?.();
    renderRelLegend();
    translateVisibleNames(gj);
    // Warm the cache for the next map while the user is moving forward, once the page is idle.
    const i = state.snapshots.indexOf(snap);
    const next = state.snapshots[i + 1];
    if (next && !slowNet()) whenIdle(() => fetchBorders(next, { lo: wantLo() }).catch(() => {}));
  } catch {
    if (token === borderToken) { badge.textContent = t('map.loadError'); badge.hidden = false; }
  } finally {
    clearTimeout(loading);
    if (token === borderToken) $('mapLoading').hidden = true;
  }
}

// On a phone the note on the map's year shows only when it isn't the year shown.
function syncBadge() {
  $('bordersBadge').classList.toggle('is-same', state.borderYear === state.year);
}

function renderBadge() {
  const badge = $('bordersBadge');
  if (state.borderYear == null) return;
  badge.textContent = t('map.bordersAsOf', { year: fmtGreg(state.borderYear) });
  syncBadge();
  badge.hidden = Boolean(state.compare); // the divider's tags say it in compare mode
  if (state.compare != null) updateCompare();
}

// ------------------------------------------------------------------ compare two years

function fillCompareSelect() {
  const sel = $('cmpYear');
  sel.replaceChildren(...state.snapshots.map((s) => new Option(fmtGreg(s.year), String(s.year))));
  if (state.compare != null) sel.value = String(state.compare);
}

/** Turn compare mode on (with a year, or the next border map after the current one) or off (null). */
function setCompare(year) {
  if (year === undefined) {
    const i = state.snapshots.indexOf(snapshotFor(state.year));
    year = (state.snapshots[i + 1] || state.snapshots[i - 1] || state.snapshots[0]).year;
  }
  state.compare = year;
  $('cmpBar').hidden = year == null;
  if (year == null) {
    atlas.setCompare(null);
    state.compareGj = null;
    globe?.setCompare(null);
    renderBadge();
  } else {
    fillCompareSelect();
    updateCompare();
  }
  commitHash('replace');
}

let cmpToken = 0;
async function updateCompare() {
  const snap = state.snapshots.find((s) => s.year === state.compare);
  if (!snap) return;
  const token = ++cmpToken;
  const gj = await fetchBorders(snap).catch(() => null);
  if (token !== cmpToken || state.compare !== snap.year) return;
  atlas.setCompare({
    year: snap.year,
    geojson: gj,
    mainTag: state.borderYear == null ? t('map.noData') : fmtGreg(state.borderYear),
    otherTag: fmtGreg(snap.year),
    handleLabel: t('compare.divider'),
  });
  $('bordersBadge').hidden = true;
  state.compareGj = gj;
  globe?.setCompare({ geojson: gj, year: snap.year });
  translateVisibleNames(gj);
}

async function translateVisibleNames(gj) {
  const l = lang();
  if (l === 'en' || !gj) return;
  const names = gj.features.map((f) => f.properties?.NAME).filter(Boolean);
  if (await resolveMissing(names, l)) { atlas.renderLabels(); search?.refresh(); }
}

// ------------------------------------------------------------------ people & events

function visibleItems(y) {
  const w = Math.max(2, yearsPerFrac(y, 0.009));
  const out = [];
  for (const it of state.items) {
    if (!passes(it)) continue;
    let fade = 1;
    if (it.type === 'person') {
      // the open card's person shows in any year of their life (a link to their birth, say)
      const from = state.open?.item === it ? it.start : activeFrom(it);
      if (y < from || y > lifeEnd(it)) continue;
    } else {
      const end = it.end ?? it.start;
      // while the years play, an event stays a little longer after it, so it can be seen
      const after = state.playing ? w * 3 : w;
      if (y < it.start - w || y > end + after) continue;
      const d = y < it.start ? it.start - y : y > end ? y - end : 0;
      fade = 1 - 0.55 * Math.min(1, d / (y > end ? after : w));
    }
    out.push({ item: it, fade });
  }
  return out.sort((a, b) => a.item.start - b.item.start);
}

const thumbs = new Map();

function thumbFor(it) {
  if (it.noImage || !it.wiki) return Promise.resolve(null);
  if (it.image) return Promise.resolve(smallThumb(it.image)); // chosen by hand
  if (thumbs.has(it.id)) return thumbs.get(it.id);
  // Without a picture on English Wikipedia, try the Arabic article (many scholars have only a
  // calligraphy panel there).
  // When Wikipedia does not answer, the marker keeps its letter and is asked about again later: the
  // Arabic article's picture is not a stand-in for an English one that merely failed to arrive.
  const p = summary(it.wiki, 'en')
    .then((s) => (s === null ? null : s.thumb || arabicThumb(it.wiki)))
    .then((t) => {
      if (t === null) { thumbs.delete(it.id); askAgain(it); return null; }
      retryWait = RETRY_FIRST; // Wikipedia answers
      return t ? smallThumb(t) : null;
    });
  thumbs.set(it.id, p);
  return p;
}

// Pictures Wikipedia did not answer for are asked for again by themselves, if their person is still on
// the map or in a list: after the pause js/wiki.js makes, then less and less often while it stays silent.
const RETRY_FIRST = 32000;
const unanswered = new Map();
let retryWait = RETRY_FIRST;
let retryTimer = null;
function askAgain(it) {
  unanswered.set(it.id, it);
  retryTimer ??= setTimeout(retryThumbs, retryWait);
}
function retryThumbs() {
  retryTimer = null;
  if (document.hidden) { // nobody is looking: wait until the page is shown again
    document.addEventListener('visibilitychange', () => { retryTimer ??= setTimeout(retryThumbs, 1000); }, { once: true });
    return;
  }
  retryWait = Math.min(retryWait * 2, 300000);
  const again = [...unanswered.values()];
  unanswered.clear();
  again.forEach((it) => {
    if (!atlas.markers.has(it.id) && !document.querySelector(`.item[data-id="${it.id}"]`)) return;
    thumbFor(it).then((url) => {
      if (url) { atlas.setThumb(it.id, url); setListThumb(it.id, url); }
    });
  });
}

// Markers and list rows are about 40px wide: ask Wikimedia for its 120px thumbnail (sharp on
// 3x screens) instead of the 330px one the summary gives, a third of the download.
function smallThumb(url) {
  const [path, query] = url.split('?');
  const m = path.match(/^(https:\/\/(?:upload|thumb)\.wikimedia\.org\/wikipedia\/commons\/thumb\/.+\/)(\d+)px-([^/]+)$/);
  if (!m || Number(m[2]) <= 120) return url;
  return `${m[1]}120px-${m[3]}${query ? `?${query}` : ''}`;
}

// Cities and routes in their active years (a city without an end date still exists).
// Regions (states the border data leaves out) are part of the map, so the filter leaves them on.
function visiblePlaces(y) {
  const regions = state.places.regions.flatMap((p) => {
    const shape = regionShape(p, y);
    return shape ? [{ place: p, kind: 'region', label: pick(p.name), shape }] : [];
  });
  const live = (p) => y >= p.start && (p.end == null || y <= p.end);
  const points = [
    ...(atlas?.show.monuments ? state.places.monuments.filter(live).map((p) => ({ place: p, kind: 'monument', label: pick(p.name) })) : []),
    ...(atlas?.show.battles ? visibleBattles(y) : []),
    ...visibleDiscoveries(y),
  ];
  if (!state.filters.places) return [...regions, ...points];
  return [
    ...regions,
    ...points,
    ...state.places.journeys.filter(live).map((p) => ({ place: p, kind: 'journey', label: pick(p.name), upto: journeyUpto(p, y) })),
    ...state.places.routes.filter(live).map((p) => ({ place: p, kind: 'route', label: pick(p.name) })),
    ...state.places.cities.filter(live).map((p) => ({ place: p, kind: 'city', label: cityName(p, y), size: popSize(popAt(p, y)) })),
  ];
}

/**
 * The battles shown in year y: those of the last stretch of the timeline (longer where it is
 * squeezed), fading with age, and one a year or two ahead so it can be seen coming.
 */
function visibleBattles(y) {
  const w = Math.max(12, yearsPerFrac(y, 0.03));
  return state.places.battles.filter((b) => b.start <= y + 2 && b.start >= y - w).map((b) => ({
    place: b, kind: 'battle', label: pick(b.name), fade: b.start > y ? 0.7 : 1 - 0.6 * ((y - b.start) / w),
  }));
}
/** The discoveries shown in year y: as battles, over a longer stretch (they are fewer). */
// Poets and literature (lit: 1) have a layer of their own, beside scholars and discoveries.
const discLayer = (d) => (d?.lit ? 'literature' : 'discoveries');
function visibleDiscoveries(y) {
  const w = Math.max(25, yearsPerFrac(y, 0.05));
  const on = (d) => atlas?.show[discLayer(d)];
  return state.places.discoveries.filter((d) => on(d) && d.start <= y + 2 && d.start >= y - w).map((d) => ({
    place: d, kind: 'discovery', label: pick(d.name), fade: d.start > y ? 0.7 : 1 - 0.5 * ((y - d.start) / w),
  }));
}
/** Events (data/events.json) drawn by the battles or discoveries layer, so not twice. */
function battleEvents() {
  const out = new Set();
  if (atlas?.show.battles) for (const id of state.battleEvents || []) out.add(id);
  for (const id of state.discEvents || []) if (atlas?.show[discLayer(state.discOf.get(id))]) out.add(id);
  return out.size ? out : null;
}

/**
 * A city's population in year y (city.pop: [[year, people], ...], rough estimates): between two
 * estimates not too far apart, a value in between (on a log scale); else the nearest estimate,
 * if it is close enough in time. Returns { n, year, exact } or null.
 */
function popAt(p, y) {
  const pts = p.pop;
  if (!pts?.length) return null;
  const near = (yy) => Math.max(30, 0.08 * (2050 - yy));
  const i = pts.findIndex(([py]) => py >= y);
  if (i >= 0 && pts[i][0] === y) return { n: pts[i][1], year: y, exact: true };
  if (i > 0) {
    const [y0, n0] = pts[i - 1], [y1, n1] = pts[i];
    if (y1 - y0 <= 4 * near(y0)) {
      const f = (y - y0) / (y1 - y0);
      return { n: Math.exp(Math.log(n0) + f * (Math.log(n1) - Math.log(n0))), year: y, exact: false };
    }
  }
  const best = pts.reduce((a, b) => (Math.abs(b[0] - y) < Math.abs(a[0] - y) ? b : a));
  return Math.abs(best[0] - y) <= near(best[0]) ? { n: best[1], year: best[0], exact: best[0] === y } : null;
}
/** The dot size for a population: 0 (unknown or small) to 4 (a million or more). */
const popSize = (pop) => (!pop ? 0 : pop.n >= 1e6 ? 4 : pop.n >= 3e5 ? 3 : pop.n >= 1e5 ? 2 : 1);

/** People, rounded for reading: "about 1.1 million", "450,000". */
function fmtPeople(n) {
  if (n >= 995000) return t('pop.million', { n: num(Math.round(n / 1e5) / 10) });
  if (n < 1e4) return num(Math.round(n / 100) * 100);
  return t('pop.thousand', { n: num(n >= 1e5 ? Math.round(n / 1e4) * 10 : Math.round(n / 1e3)) });
}

/** On a city's card: its population in the year shown, and every estimate. */
function renderPop(p) {
  const el = $('infoPop');
  const now = p && popAt(p, state.year);
  if (!p?.pop?.length) { el.hidden = true; return; }
  const line = now
    ? t(now.exact ? 'pop.now' : 'pop.near', { n: fmtPeople(now.n), year: fmtGreg(now.year) })
    : t('pop.unknown', { year: fmtGreg(state.year) });
  const all = p.pop.map(([y, n]) => `${fmtGreg(y)}: ${fmtPeople(n)}`).join(' · ');
  el.replaceChildren(Object.assign(document.createElement('strong'), { textContent: line }), document.createElement('br'),
    Object.assign(document.createElement('span'), { className: 'pop-all', textContent: `${t('pop.all')}: ${all}` }));
  el.hidden = false;
}

/**
 * In the side panel: the five largest cities of the year shown, from the estimates (hidden when
 * fewer than three cities have one then). Each opens the city.
 */
function renderBigCities() {
  const box = $('bigCities');
  if (!box) return;
  const y = state.year;
  const live = (c) => (c.start ?? -Infinity) <= y && (c.end ?? Infinity) >= y;
  const top = state.places.cities.filter(live).map((c) => ({ c, pop: popAt(c, y) })).filter((x) => x.pop)
    .sort((a, z) => z.pop.n - a.pop.n).slice(0, 5);
  box.hidden = top.length < 3;
  if (box.hidden) return;
  $('bigCitiesTitle').textContent = t('big.title', { year: fmtGreg(y) });
  const key = lang() + top.map((x) => `${x.c.id}:${Math.round(x.pop.n / 1e4)}:${cityName(x.c, y)}`).join();
  if (box.dataset.key === key) return;
  box.dataset.key = key;
  const max = top[0].pop.n;
  $('bigCitiesList').replaceChildren(...top.map(({ c, pop }) => {
    const li = document.createElement('li');
    const b = Object.assign(document.createElement('button'), { type: 'button', className: 'bc-btn' });
    const bar = Object.assign(document.createElement('span'), { className: 'bc-bar' });
    bar.style.inlineSize = `${Math.max(6, (100 * pop.n) / max)}%`;
    bar.setAttribute('aria-hidden', 'true');
    b.append(Object.assign(document.createElement('span'), { className: 'bc-name', textContent: cityName(c, y) }),
      Object.assign(document.createElement('span'), { className: 'bc-n', textContent: fmtPeople(pop.n) }), bar);
    b.addEventListener('click', () => { openPlace(c, 'city', { focus: true }); atlas.focusPlace(c, 'city'); });
    li.append(b);
    return li;
  }));
}

/** A city's name in year y: the name it had then (city.names), else its own. */
const cityEra = (p, y) => p.names?.find((e) => y >= e.start && (e.end == null || y <= e.end)) || null;
const cityName = (p, y) => pick((cityEra(p, y) || p).name);

const regionShape = (p, y) => p.shapes.find((s) => y >= s.start && y <= s.end);
const PLACE_LISTS = { city: 'cities', route: 'routes', region: 'regions', journey: 'journeys', battle: 'battles', monument: 'monuments', discovery: 'discoveries' };
const findPlace = (kind, id) => (id ? state.places[PLACE_LISTS[kind]].find((p) => p.id === id) : null);
// A place named by an address or a tour step: a city, route, region or journey id.
function placeFrom({ city, route, region, journey, battle, monument, discovery }) {
  const kind = (city && 'city') || (route && 'route') || (region && 'region') || (journey && 'journey') || (battle && 'battle') || (monument && 'monument') || (discovery && 'discovery');
  const place = kind && findPlace(kind, city || route || region || journey || battle || monument || discovery);
  return place ? { place, kind } : null;
}
/** What a monument was in year y: Hagia Sophia a church, then a mosque (monuments.json "became"). */
const monumentKind = (p, y) => (p.became || []).reduce((k, [from, kind]) => (y >= from ? kind : k), p.kind);
function placeKindName(p, kind) {
  if (kind === 'city') return t('type.city');
  if (kind === 'journey') return t(`type.journey.${p.kind}`);
  if (kind === 'battle') return t('type.battle');
  if (kind === 'discovery') return pick(state.discFields?.[p.field] || { en: '' });
  if (kind === 'monument') return t(`type.monument.${monumentKind(p, state.year)}`);
  return kind === 'region' ? t(`type.region.${p.kind}`) : t(`type.route.${p.kind}`);
}

// How far a journey has got in year y: the last stop reached, or the stop picked in its card.
function journeyUpto(j, y) {
  const picked = state.journeyStop;
  if (picked?.journey === j && j.stops[picked.index]?.year === y) return picked.index;
  let upto = 0;
  j.stops.forEach((s, i) => { if (s.year <= y) upto = i; });
  return upto;
}
const stopName = (s) => (s.city ? pick(findPlace('city', s.city)?.name || {}) : s.name ? pick(s.name) : '');

// The stops of the open journey, as buttons that take the map there.
function renderStops(j) {
  const list = $('infoStops');
  if (!j) { list.hidden = true; list.replaceChildren(); return; }
  list.setAttribute('aria-label', t('journey.stops'));
  list.replaceChildren(...j.stops.flatMap((s, i) => {
    if (!s.city && !s.name) return [];
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.index = String(i);
    const yr = document.createElement('span');
    yr.className = 'stop-year';
    yr.textContent = calLead(fmtGreg(s.year), inCals(s.year));
    b.append(yr, document.createTextNode(stopName(s)));
    b.addEventListener('click', () => goToStop(j, i));
    li.append(b);
    return [li];
  }));
  list.hidden = false;
  markStops(j);
}
function markStops(j) {
  const upto = journeyUpto(j, state.year);
  $('infoStops').querySelectorAll('button').forEach((b) => {
    const i = Number(b.dataset.index);
    b.classList.toggle('is-reached', i <= upto);
    if (i === upto) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current');
  });
  // Keep the current stop in sight inside the list (without scrolling the page).
  const list = $('infoStops');
  const cur = list.querySelector('[aria-current]')?.closest('li');
  if (cur && (cur.offsetTop < list.scrollTop || cur.offsetTop + cur.offsetHeight > list.scrollTop + list.clientHeight)) {
    list.scrollTop = cur.offsetTop - list.clientHeight / 2;
  }
}
function goToStop(j, i) {
  const s = j.stops[i];
  state.journeyStop = { journey: j, index: i };
  if (s.year !== timeline.year) timeline.setYear(s.year, 'journey');
  renderItems();
  atlas.view([s.lat, s.lng], Math.max(atlas.map.getZoom(), 4));
}
// Regions show whatever the filter says; cities and routes need it on.
function showPlaceKind(kind, place) {
  const layer = kind === 'discovery' ? discLayer(place) : { battle: 'battles', monument: 'monuments' }[kind];
  if (layer) { atlas.showPoints(layer); return; }
  if (kind !== 'region' && !state.filters.places) setPlacesFilter(true);
}

function renderItems() {
  // "Living people only" is offered in years it can match someone (or while it is on, to switch it off)
  document.querySelector('.key-row[data-filter="living"]').hidden = !state.filters.living
    && !state.items.some((it) => it.alive && activeFrom(it) <= state.year);
  atlas.setPlaces(visiblePlaces(state.year));
  if (state.open?.kind === 'journey') markStops(state.open.place);
  const vis = visibleItems(state.year);
  const asBattles = battleEvents();
  atlas.setItems(vis.filter(({ item }) => !asBattles?.has(item.id)).map(({ item, fade }) => ({ item, fade, label: pick(item.name) })));
  vis.forEach(({ item }) => {
    if (item.type === 'person') {
      atlas.setInitial(item.id, initialOf(pick(item.name)));
      thumbFor(item).then((url) => {
        if (url) { atlas.setThumb(item.id, url); setListThumb(item.id, url); }
      });
    }
  });
  renderList(vis);
  globePoints();
}

function renderList(vis) {
  const ul = $('itemList');
  ul.replaceChildren(...vis.map(({ item, fade }) => {
    const li = document.createElement('li');
    li.className = `item item-${item.type} cat-${item.cat}`;
    li.style.setProperty('--fade', fade.toFixed(2));
    li.dataset.id = item.id;
    const span = itemSpan(item);
    li.innerHTML = `
      <button type="button" class="item-btn">
        <span class="item-thumb"><span class="item-glyph"></span></span>
        <span class="item-text">
          <span class="item-name"></span>
          <span class="item-date"></span>
        </span>
        <span class="item-type"></span>
      </button>`;
    li.querySelector('.item-name').textContent = pick(item.name);
    li.querySelector('.item-date').textContent = calText(span.g, span.alt);
    li.querySelector('.item-type').textContent = t(`cat.${item.cat}`);
    li.querySelector('.item-glyph').textContent = item.type === 'person' ? initialOf(pick(item.name)) : (CAT_GLYPH[item.cat] || '◆');
    li.querySelector('button').addEventListener('click', () => { openItem(item, { focus: true }); atlas.focus(item); });
    thumbs.get(item.id)?.then((url) => url && setListThumb(item.id, url));
    return li;
  }));
  $('emptyList').hidden = vis.length > 0;
}

function setListThumb(id, url) {
  // the same person can be in the era list and in the favourites
  for (const el of document.querySelectorAll(`.item[data-id="${CSS.escape(id)}"] .item-thumb`)) {
    el.style.backgroundImage = `url("${url.replace(/"/g, '%22')}")`;
    el.classList.add('has-img');
  }
}

// ------------------------------------------------------------------ info card

// When a card is opened by the user, focus moves to its title (so screen readers read it
// and Tab continues inside it); closing it puts focus back where it was.
let returnFocus = null;
let cardSheet = null;

function showCard(focus) {
  // a new card: stop reading the one before
  if (speakingKey() === 'card') stopSpeaking();
  if ($('infoCard').hidden) cardSheet?.reset();
  $('infoCard').hidden = false;
  renderFavBtn();
  if (globe?.on) setTimeout(() => globe.draw(), 280); // a phone's card sheet moves the globe up
  if (!focus) return;
  const from = document.activeElement;
  if (from && from !== document.body && !$('infoCard').contains(from)) returnFocus = from;
  $('infoTitle').focus({ preventScroll: true });
}

function setPanel(open, { keep = true } = {}) {
  document.body.classList.toggle('panel-hidden', !open);
  $('panelToggle').setAttribute('aria-pressed', String(open));
  if (keep) try { localStorage.setItem('atlas.listOpen', open ? '1' : '0'); } catch { /* private mode */ }
  setTimeout(() => { atlas.map.invalidateSize(); globe?.draw(); }, 260);
}

function closeCard({ history: h = 'replace' } = {}) {
  if ($('infoCard').hidden && !state.open) return;
  state.pendingPlace = null;
  const hadFocus = $('infoCard').contains(document.activeElement);
  $('infoCard').hidden = true;
  if (globe?.on) globe.draw();
  if (speakingKey() === 'card') stopSpeaking();
  if (hadFocus && returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
  returnFocus = null;
  state.open = null;
  atlas.select(null);
  atlas.highlightPlace(null);
  leaveHere();
  globe?.select(null);
  clearLife();
  if (h) commitHash(h);
}

// Descriptions come one language at a time (data/desc/<lang>.json, made from data/events.json).
const descLoads = new Map();
const descLoaded = (code) => state.descLangs?.has(code);
function loadDesc(code) {
  if (!descLoads.has(code)) {
    const p = fetch(`data/desc/${code}.json`).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }).then((d) => {
      for (const it of state.items) if (d[it.id]) (it.desc ??= {})[code] = d[it.id];
      (state.descLangs ??= new Set()).add(code);
    });
    descLoads.set(code, p);
    p.catch(() => descLoads.delete(code));
  }
  return descLoads.get(code);
}

function showDesc(item) {
  $('infoDesc').textContent = localDigits(pick(item.desc));
  // Descriptions not yet translated are shown in English, marked as such for screen readers.
  const descLang = item.desc?.[lang()] ? null : 'en';
  $('infoDesc').lang = descLang || '';
  $('infoDesc').dir = descLang ? 'ltr' : '';
  if (descLang && !descLoaded('en')) loadDesc('en').then(() => { if (state.open?.item === item) showDesc(item); }, () => {});
}

// ---------- rulers by year (data/rulers.json, fetched when a state's card first needs it) ----------
let rulersLoad = null;
// Religions (data/religions.json): each state's main or official religion by period, for the
// religions layer, its legend, the tooltips and the state card.
let religionsLoad = null;
function loadReligions() {
  religionsLoad ??= fetch('data/religions.json').then((r) => r.json()).then((d) => {
    state.religions = {
      kinds: d.religions,
      byName: new Map(d.states.map((x) => [x.name, x.from])),
      patterns: d.patterns.map(([re, key]) => [new RegExp(re, 'i'), key]),
      // the years in which some state changes religion: the map is redrawn only when one is crossed
      changes: [...new Set(d.states.flatMap((x) => x.from.map(([y]) => y).filter((y) => y != null)))].sort((a, b) => a - b),
    };
  }).catch(() => { religionsLoad = null; });
  return religionsLoad;
}
/** The religion of state `name` in year y: { key, color, label } or null (none listed); undefined before the data loads. */
function religionAt(name, y = state.year) {
  const R = state.religions;
  if (!R) return undefined;
  const from = R.byName.get(name);
  let key = null;
  if (from) for (const [start, k] of from) { if (start == null || y >= start) key = k; }
  else key = R.patterns.find(([re]) => re.test(name))?.[1] ?? null;
  const kind = key && R.kinds[key];
  return kind ? { key, color: kind.color, label: pick(kind.name) } : null;
}

/** The legend of the religions layer: the religions on the map in this year. */
function renderRelLegend() {
  const box = $('relLegend');
  const on = Boolean(atlas?.relMode && state.religions);
  box.hidden = !on;
  if (!on) return;
  const seen = new Map();
  atlas.polities.eachLayer((l) => {
    const r = religionAt(l.feature?.properties?.NAME);
    if (r && !seen.has(r.key)) seen.set(r.key, r);
  });
  const order = Object.keys(state.religions.kinds);
  const rows = [...seen.values()].sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key)).map((r) => {
    const li = document.createElement('li');
    const sw = Object.assign(document.createElement('span'), { className: 'rl-sw' });
    sw.style.background = r.color;
    li.append(sw, document.createTextNode(r.label));
    return li;
  });
  $('relLegendList').replaceChildren(...rows);
}

let relStyledYear = null;
/** Redraw the religions layer if the year crossed a change of religion (or always, with force). */
function updateReligionLayer(force = false) {
  if (!atlas?.relMode || !state.religions) return;
  const a = relStyledYear;
  const b = state.year;
  const crossed = a == null || state.religions.changes.some((c) => c > Math.min(a, b) && c <= Math.max(a, b));
  relStyledYear = b;
  if (force || crossed) { atlas.restyle(); globe?.restyle(); }
  renderRelLegend();
}

// Flags by era (data/flags.json): a state's card shows the flag in use in the chosen year, and
// never a later one. Wikipedia's lead picture of a state is often today's flag, so a picture that
// is a flag is shown only when this list confirms it for the year.
let flagsLoad = null;
function loadFlags() {
  flagsLoad ??= fetch('data/flags.json').then((r) => r.json()).then((d) => { state.flagLists = d.lists; })
    .catch(() => { flagsLoad = null; });
  return flagsLoad;
}
function flagAt(name, y) {
  const list = state.flagLists?.find((l) => l.match.includes(name));
  // a flag that gave way in year y yields to the one adopted in y
  return list?.flags.filter((f) => f.start <= y && y <= f.end).sort((a, b) => b.start - a.start)[0] || null;
}
const isFlagPicture = (url) => /(?:^|[/_-])(?:flag|banner|bandera|drapeau|flagge|standard|ensign|pavillon)[_(.-]/i
  .test(decodeURIComponent(url || '').split('/').pop());
const commonsFile = (file, width = 330) =>
  `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(file)}?width=${width}`;

/** On a route's card: what moved along it; on the map, pictures of it along the line. */
function renderGoods(route) {
  const el = $('infoGoods');
  const goods = (route?.goods || []).map((k) => state.goods?.[k]).filter(Boolean);
  atlas.showGoods(route, goods.map((g) => g.icon));
  el.hidden = !goods.length;
  if (!goods.length) return;
  const head = Object.assign(document.createElement('span'), { className: 'goods-head', textContent: `${t(route.kind === 'pilgrimage' ? 'goods.pilgrim' : 'goods.title')}:` });
  el.replaceChildren(head, ...route.goods.filter((k) => state.goods?.[k]).map((k) => {
    const g = state.goods[k];
    const chip = Object.assign(document.createElement('button'), { type: 'button', className: 'goods-chip', title: t('goods.open') });
    const icon = Object.assign(document.createElement('span'), { textContent: g.icon });
    icon.setAttribute('aria-hidden', 'true');
    chip.append(icon, document.createTextNode(pick(g.name)));
    chip.addEventListener('click', () => openGood(k));
    return chip;
  }));
}

/** A good's own card: where it came from and went, and the routes that carried it. */
function openGood(key) {
  const g = state.goods?.[key];
  if (!g) return;
  const dlg = $('goodsDlg');
  const icon = Object.assign(document.createElement('span'), { textContent: `${g.icon} ` });
  icon.setAttribute('aria-hidden', 'true');
  $('goodsTitle').replaceChildren(icon, pick(g.name));
  $('goodsAbout').textContent = pick(g.about || {}) || '';
  const routes = state.places.routes.filter((r) => r.goods?.includes(key)).sort((p, q) => p.start - q.start);
  $('goodsRoutesHead').textContent = t(key === 'pilgrims' ? 'goods.pilgrimRoutes' : 'goods.routes', { n: num(routes.length) });
  $('goodsRoutes').replaceChildren(...routes.map((r) => {
    const li = document.createElement('li');
    const b = Object.assign(document.createElement('button'), { type: 'button', className: 'goods-route' });
    b.classList.toggle('is-now', r.start <= state.year && state.year <= (r.end ?? MAX_YEAR));
    if (b.classList.contains('is-now')) b.setAttribute('aria-current', 'true');
    b.append(
      Object.assign(document.createElement('span'), { className: 'gr-name', textContent: pick(r.name) }),
      Object.assign(document.createElement('span'), { className: 'gr-yrs', textContent: `${fmtGreg(r.start)} – ${fmtGreg(r.end ?? MAX_YEAR)}` }),
    );
    b.addEventListener('click', () => {
      dlg.close();
      const end = r.end ?? MAX_YEAR;
      if (state.year < r.start || state.year > end) timeline.setYear(Math.min(end, Math.max(r.start, Math.round(r.start + (end - r.start) / 3))), 'jump');
      openPlace(r, 'route', { focus: true });
      atlas.focusPlace(r, 'route');
    });
    li.append(b);
    return li;
  }));
  if (!dlg.open) dlg.showModal();
}
function bindGoods() {
  const dlg = $('goodsDlg');
  $('goodsClose').addEventListener('click', () => dlg.close());
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
}

/**
 * On a discovery's card: who made it, and its line, what came before and after, as buttons that
 * move the timeline to them and open them.
 */
function renderDisc(d) {
  const el = $('infoDisc');
  if (!d?.field) { el.hidden = true; return; }
  const all = state.places.discoveries;
  const before = d.after ? all.find((x) => x.id === d.after) : null;
  const after = all.filter((x) => x.after === d.id);
  const by = d.by ? state.items.find((it) => it.id === d.by) : null;
  const btn = (text, onClick) => {
    const b = Object.assign(document.createElement('button'), { type: 'button', className: 'link-btn disc-link', textContent: text });
    b.addEventListener('click', onClick);
    return b;
  };
  const row = (label, nodes) => {
    const p = document.createElement('span');
    p.className = 'disc-row';
    p.append(Object.assign(document.createElement('span'), { className: 'disc-label', textContent: `${label}: ` }), ...nodes.flatMap((n, i) => (i ? [' · ', n] : [n])));
    return p;
  };
  const goDisc = (x) => btn(`${pick(x.name)} (${fmtGreg(x.start)})`, () => openDisc(x));
  const rows = [];
  if (by) rows.push(row(t('disc.by'), [btn(pick(by.name), () => { openItem(by, { focus: true }); atlas.focus(by); })]));
  if (before) rows.push(row(t('disc.before'), [goDisc(before)]));
  if (after.length) rows.push(row(t('disc.after'), after.map(goDisc)));
  el.replaceChildren(...rows);
  el.hidden = !rows.length;
}
/** Move the timeline to a discovery and open it. */
async function openDisc(x) {
  atlas.showPoints(discLayer(x));
  timeline.setYear(x.start, 'jump');
  await nextFrame();
  const ev = x.event && state.items.find((it) => it.id === x.event);
  if (ev) openItem(ev, { focus: true });
  else openPlace(x, 'discovery', { focus: true });
  atlas.focusPlace(x, 'discovery');
}

/** On a battle's card: who fought and who won (null hides the line). */
function renderBattle(b) {
  const el = $('infoBattle');
  if (!b?.sides) { el.hidden = true; return; }
  const side = (keys) => keys.map((k) => pick(state.battleParties[k] || { en: k })).join(t('battle.and'));
  const [a, z] = b.sides.map(side);
  const sw = Object.assign(document.createElement('span'), { className: 'pt-icon', innerHTML: '⚔' });
  sw.setAttribute('aria-hidden', 'true');
  const vs = document.createElement('span');
  vs.textContent = t('battle.sides', { a, b: z });
  const res = document.createElement('strong');
  res.textContent = b.winner == null ? t('battle.draw') : t('battle.won', { side: b.winner === 0 ? a : z });
  el.replaceChildren(sw, vs, document.createElement('br'), res);
  el.hidden = false;
}

/** On a state's card: its religion in the year shown. */
function renderPolityReligion() {
  const el = $('infoReligion');
  const open = state.open;
  if (open?.kind !== 'polity') { el.hidden = true; return; }
  const show = () => {
    if (state.open !== open) return;
    const r = religionAt(open.name);
    el.hidden = !r;
    if (!r) return;
    const sw = Object.assign(document.createElement('span'), { className: 'rl-sw' });
    sw.style.background = r.color;
    el.replaceChildren(sw, document.createTextNode(`${t('rel.state')}: ${r.label}`));
  };
  if (state.religions) show();
  else { el.hidden = true; loadReligions().then(show).catch(console.error); }
}

/** The state card's picture for the year: its flag then, else Wikipedia's picture unless that is a flag. */
async function renderPolityMedia() {
  const open = state.open;
  if (open?.kind !== 'polity') return;
  await loadFlags();
  if (state.open !== open) return;
  const flag = flagAt(open.name, state.year);
  const key = `${open.name}|${flag?.file || ''}|${open.thumb || ''}|${lang()}`;
  if ($('infoMedia').dataset.key === key) return;
  $('infoMedia').dataset.key = key;
  $('infoMedia').classList.toggle('is-flag', Boolean(flag));
  if (flag) {
    setMedia(commonsFile(flag.file), t('flag.alt', { name: nameOf(open.name) }),
      t('flag.used', { from: fmtGreg(flag.start), to: flag.end >= MAX_YEAR ? t('flag.today') : fmtGreg(flag.end) }));
  } else if (open.thumb && !isFlagPicture(open.thumb)) {
    setMedia(open.thumb, nameOf(open.name));
  } else {
    $('infoMedia').replaceChildren();
    $('infoMedia').hidden = true;
  }
  setCredit(open.loc, flag ? `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(flag.file.replace(/ /g, '_'))}` : (open.thumb && !isFlagPicture(open.thumb) ? open.thumb : null));
}

function loadRulers() {
  rulersLoad ??= fetch('data/rulers.json').then((r) => r.json()).then((d) => { state.rulerLists = d.lists; state.rulerPeople = d.people || {}; })
    .catch(() => { rulersLoad = null; });
  return rulersLoad;
}
const rulerListFor = (name) => state.rulerLists?.find((l) => l.match.includes(name));

/** The rulers of `list` in year `y`: a ruler who left in `y` gives way to one who came in `y`. */
function rulersAt(list, y) {
  const on = list.rulers.filter((r) => r.start <= y && y <= r.end);
  const fresh = on.filter((r) => r.start === y);
  return fresh.length && on.length > fresh.length ? on.filter((r) => r.end !== y || r.start === y) : on;
}

/** Who a ruler was: a small portrait and the first sentence of their Wikipedia article. */
async function rulerBio(r) {
  const [loc, en] = await Promise.all([localizedSummary(r.wiki, lang()), summary(r.wiki, 'en')]);
  if (!loc && !en) return null;
  // brackets hold dates, lineage and other spellings, which the reign line already covers
  const text = ((loc || en).extract || '').replace(/\s*[(（][^()（）]*[)）]/g, '').replace(/\s+([،,.])/g, '$1');
  // the first sentence, or the first 200 letters of a long one
  let first = text.match(/^.+?[.!?؟۔](?=\s|$)/u)?.[0] || text;
  // Arabic articles often open with titles and lineage; the sentence proper starts at «هو» / «هي»
  const at = first.length > 120 ? first.search(/(^|\s)(هو|هي)\s/) : -1;
  if (at > 0) first = first.slice(at).trim();
  return { line: trim(first, 200), url: (loc || en).url, thumb: loc?.thumb || en?.thumb || null };
}
/** Fill `box` with a ruler's portrait and line; `extra` (a button) goes under the text. */
async function renderBio(box, r, extra = null) {
  const token = String((Number(box.dataset.token) || 0) + 1);
  box.dataset.token = token;
  box.hidden = false;
  box.replaceChildren(Object.assign(document.createElement('p'), { className: 'bio-wait', textContent: t('bio.loading') }));
  if (extra) box.append(extra);
  const bio = await rulerBio(r).catch(() => null);
  if (box.dataset.token !== token) return;
  const parts = [];
  if (bio?.thumb) {
    const img = Object.assign(document.createElement('img'), { className: 'bio-img', src: bio.thumb, alt: pick(r.name), loading: 'lazy', decoding: 'async' });
    img.addEventListener('error', () => img.remove());
    parts.push(img);
  }
  const body = Object.assign(document.createElement('div'), { className: 'bio-body' });
  body.append(Object.assign(document.createElement('strong'), { className: 'bio-name', textContent: pick(r.name) }),
    Object.assign(document.createElement('span'), { className: 'bio-reign', textContent: reignText(r) }));
  if (bio?.line) body.append(Object.assign(document.createElement('p'), { className: 'bio-line', textContent: bio.line }));
  else body.append(Object.assign(document.createElement('p'), { className: 'bio-line bio-off', textContent: t('bio.none') }));
  if (bio?.url) {
    const credit = Object.assign(document.createElement('p'), { className: 'bio-credit' });
    credit.append(Object.assign(document.createElement('a'), { href: bio.url, target: '_blank', rel: 'noopener', textContent: t('bio.wiki') }));
    const page = bio.thumb && imagePage(bio.thumb);
    if (page) credit.append(' · ', Object.assign(document.createElement('a'), { href: page, target: '_blank', rel: 'noopener', textContent: t('bio.picture') }));
    body.append(credit);
  }
  if (extra) body.append(extra);
  parts.push(body);
  box.replaceChildren(...parts);
}

function reignText(r) {
  const span = fmtSpan(r.start, r.end);
  return calText(span.g, span.alt, WIDE);
}

async function renderRulers() {
  const box = $('infoRulers');
  if (state.open?.kind !== 'polity') { box.hidden = true; return; }
  const name = state.open.name;
  await loadRulers();
  const list = state.open?.kind === 'polity' && state.open.name === name ? rulerListFor(name) : null;
  if (!list) { box.hidden = true; return; }
  const y = state.year;
  // drawn again only when something it shows changed (the timeline calls this on every move)
  const key = `${name}|${y}|${lang()}|${calKey()}`;
  if (box.dataset.key === key && !box.hidden) return;
  box.dataset.key = key;
  const now = rulersAt(list, y);
  $('rulersNow').textContent = t('rulers.now', { year: fmtGreg(y) });
  const cur = $('rulersCurrent');
  if (now.length) {
    cur.replaceChildren(...now.flatMap((r, i) => {
      const n = document.createElement('strong');
      n.textContent = pick(r.name);
      const d = document.createElement('span');
      d.className = 'rulers-reign';
      d.textContent = reignText(r);
      return i ? [document.createElement('br'), n, d] : [n, d];
    }));
  } else cur.textContent = t('rulers.none');
  if (now.length) renderBio($('rulersBio'), now[0]); else $('rulersBio').hidden = true;
  // the ruler before and after: around the current reign, or around the year in a gap
  const idx = now.length ? list.rulers.indexOf(now[0]) : -1;
  const prev = now.length ? list.rulers[idx - 1] : list.rulers.filter((r) => r.end < y).pop();
  const lastNow = now.length ? list.rulers.indexOf(now[now.length - 1]) : -1;
  const next = now.length ? list.rulers[lastNow + 1] : list.rulers.find((r) => r.start > y);
  for (const [btn, txt, r, key] of [[$('rulerPrev'), $('rulerPrevText'), prev, 'rulers.prev'], [$('rulerNext'), $('rulerNextText'), next, 'rulers.next']]) {
    btn.hidden = !r;
    if (!r) continue;
    txt.textContent = t(key, { name: pick(r.name) });
    btn.onclick = () => goRuler(r);
  }
  $('rulersAllText').textContent = t('rulers.all', { n: num(list.rulers.length) });
  $('rulersList').replaceChildren(...list.rulers.map((r) => {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.type = 'button';
    b.innerHTML = '<span class="rl-name"></span><span class="rl-reign"></span>';
    b.firstChild.textContent = pick(r.name);
    b.lastChild.textContent = reignText(r);
    if (now.includes(r)) { li.className = 'is-now'; b.setAttribute('aria-current', 'true'); }
    b.addEventListener('click', () => goRuler(r));
    li.append(b);
    return li;
  }));
  $('rulersNote').textContent = `${list.partial ? `${t('rulers.partial')} ` : ''}${t('rulers.source')}`;
  // the family tree, where Wikidata links at least two of these rulers
  $('rulersTreeBtn').hidden = !list.rulers.some((r) => (r.father || r.mother));
  box.hidden = false;
}

// ---------- a dynasty's family tree (father and mother links from Wikidata, rulers.json)

/**
 * The family tree of a ruler list: root nodes { q, ruler, name, reigns: [ruler...], kids: [...] }
 * in order of first reign; one node per person (a ruler who reigned twice is one node). A ruler
 * hangs from a parent who rules in the same list, else from the father; a relative who did not rule
 * (rulers.json "people") is kept only where they join rulers. The same rule as tools/build_ruler_family.py.
 */
function familyTree(list) {
  const people = state.rulerPeople || {};
  const nodes = new Map();
  for (const r of list.rulers) {
    const q = r.qid || `w:${r.wiki}`;
    if (!nodes.has(q)) nodes.set(q, { q, ruler: true, name: r.name, reigns: [], father: r.father, mother: r.mother, kids: [] });
    nodes.get(q).reigns.push(r);
  }
  const up = new Map();
  for (const n of nodes.values()) up.set(n.q, [n.father, n.mother].find((q) => q && nodes.has(q)) || n.father || null);
  // relatives up the fathers' line, as far as rulers.json names them
  const todo = [...up.values()].filter(Boolean);
  while (todo.length) {
    const q = todo.pop();
    if (up.has(q) || !people[q]) continue;
    nodes.set(q, { q, ruler: false, name: people[q].name, reigns: [], kids: [] });
    up.set(q, people[q].father || null);
    if (people[q].father) todo.push(people[q].father);
  }
  for (const [q, p] of up) if (p && !up.has(p)) up.set(q, null);
  // drop relatives with no ruler below them, and those at the top with one line below them
  for (let changed = true; changed;) {
    changed = false;
    const kids = new Map();
    for (const [q, p] of up) if (p) kids.set(p, [...(kids.get(p) || []), q]);
    for (const q of up.keys()) {
      if (nodes.get(q).ruler) continue;
      const k = kids.get(q) || [];
      if (!k.length || (!up.get(q) && k.length === 1)) {
        for (const c of k) up.set(c, null);
        up.delete(q);
        nodes.delete(q);
        changed = true;
        break;
      }
    }
  }
  // a loop in the data (A father of B, B father of A) is cut where it is found
  for (const q of up.keys()) {
    const seen = new Set([q]);
    for (let a = up.get(q); a; a = up.get(a)) { if (seen.has(a)) { up.set(q, null); break; } seen.add(a); }
  }
  const roots = [];
  for (const [q, p] of up) (p ? nodes.get(p).kids : roots).push(nodes.get(q));
  const first = (n) => Math.min(...n.reigns.map((r) => r.start), ...n.kids.map(first));
  const sortAll = (arr) => { arr.sort((a, b) => first(a) - first(b)); arr.forEach((n) => sortAll(n.kids)); return arr; };
  return sortAll(roots);
}

function renderFamilyTree() {
  const list = state.open?.kind === 'polity' ? rulerListFor(state.open.name) : null;
  if (!list) return;
  const now = new Set(rulersAt(list, state.year));
  const roots = familyTree(list);
  // a father-to-son line runs straight down; it splits into indented branches where brothers rule
  const node = (n) => {
    const li = document.createElement('li');
    li.className = n.ruler ? 'ft-ruler' : 'ft-kin';
    const label = pick(n.name).replace(/\s*\([^)]*\)$/, ''); // "(again)" belongs to a reign, not a person
    if (n.ruler) {
      const b = document.createElement('button');
      b.type = 'button';
      b.innerHTML = '<span class="ft-name"></span><span class="ft-reign"></span>';
      b.firstChild.textContent = label;
      b.lastChild.textContent = n.reigns.map((r) => `${fmtGreg(r.start)} – ${fmtGreg(r.end)}`).join(['ar', 'fa', 'ur'].includes(lang()) ? '، ' : ', ');
      if (n.reigns.some((r) => now.has(r))) { li.classList.add('is-now'); b.setAttribute('aria-current', 'true'); }
      b.addEventListener('click', () => { $('familyTree').close(); goRuler(n.reigns[0]); });
      li.append(b);
    } else {
      li.append(Object.assign(document.createElement('span'), { className: 'ft-name', textContent: label }));
    }
    if (n.kids.length > 1) li.append(branches(n.kids));
    return li;
  };
  const line = (n) => [node(n), ...(n.kids.length === 1 ? line(n.kids[0]) : [])];
  const branches = (arr) => {
    const ul = document.createElement('ul');
    ul.className = 'ft-branches';
    ul.append(...arr.map((k) => {
      const li = document.createElement('li');
      li.className = 'ft-branch';
      const ol = document.createElement('ul');
      ol.className = 'ft-line';
      ol.append(...line(k));
      li.append(ol);
      return li;
    }));
    return ul;
  };
  $('ftTitle').textContent = t('tree.title', { name: nameOf(state.open.name) });
  $('ftTree').replaceChildren(...roots.flatMap((r) => (roots.length > 1 ? [branches([r])] : line(r))));
  const linked = roots.filter((n) => n.kids.length).length;
  $('ftNote').textContent = t(linked ? 'tree.note' : 'tree.none');
}

/** Move the timeline into a ruler's reign, keeping this state's card open. */
async function goRuler(r) {
  const name = state.open?.name;
  // the first year of the reign, unless it is shared with the one before
  const y = r.start === r.end ? r.start : r.start + (rulersAt(rulerListFor(name), r.start).length > 1 ? 1 : 0);
  timeline.setYear(y, 'jump');
  await state.bordersReady;
  if (state.open?.kind !== 'polity' || state.open.name !== name) return;
  const f = atlas.selectByName(name, { fly: false });
  if (f) openPolity(f, { history: 'replace' });
  else renderRulers();
}

// ---------- people of the same time ----------
// Up to eight others alive together with this person for at least five years, those nearby and in
// the same field first, then listed by birth.
function contemporaries(item) {
  if (item.type !== 'person') return [];
  const rad = Math.PI / 180;
  const km = (a, b) => 6371 * Math.acos(Math.min(1, Math.sin(a.lat * rad) * Math.sin(b.lat * rad)
    + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.cos((a.lng - b.lng) * rad)));
  const end = (it) => lifeEnd(it);
  return state.items
    .filter((o) => o.type === 'person' && o !== item)
    .map((o) => {
      const overlap = Math.min(end(item), end(o)) - Math.max(item.start, o.start);
      return { o, overlap, score: overlap + (km(item, o) < 1500 ? 25 : 0) + (o.cat === item.cat ? 10 : 0) };
    })
    .filter((x) => x.overlap >= 5)
    .sort((a, b) => b.score - a.score)
    .slice(0, 8)
    .map((x) => x.o)
    .sort((a, b) => a.start - b.start);
}

function renderRel(item) {
  const list = item ? contemporaries(item) : [];
  $('infoRel').hidden = !list.length;
  $('infoRelList').replaceChildren(...list.map((o) => {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'rel-chip';
    const span = fmtSpan(o.start, o.end);
    b.innerHTML = '<span class="rel-name"></span><span class="rel-years"></span>';
    b.firstChild.textContent = pick(o.name);
    b.lastChild.textContent = calLead(span.g, span.alt);
    b.addEventListener('click', () => {
      // stay in this year if they were alive then, else go to the nearest year of their life
      const y = Math.min(Math.max(state.year, activeFrom(o)), lifeEnd(o));
      openFav({ k: 'i', id: o.id, y });
    });
    li.append(b);
    return li;
  }));
}

/** The "What happened here?" button of a card about one spot (a person, event, city...). */
function setHereBtn(spot) {
  $('infoHereBtn').hidden = !spot;
  $('infoHereBtn').dataset.at = spot ? `${spot[0]},${spot[1]}` : '';
}

function leaveHere() {
  $('infoHere').hidden = true;
  atlas.setHereMark(null);
  globe?.setMark(null);
}

async function openItem(item, { history: h = 'push', focus = false } = {}) {
  state.open = { kind: 'item', item };
  if (item.type === 'person') {
    // a person too young to be on the map yet joins it; one tucked behind a shared portrait takes it
    if (state.year >= item.start && state.year < activeFrom(item)) renderItems();
    else atlas.layoutItems();
  }
  if (h) commitHash(h);
  leaveHere();
  setHereBtn(item.lat != null ? [item.lat, item.lng] : null);
  globe?.select(null);
  globe?.flyTo(item.lat, item.lng);
  atlas.highlightPlace(null);
  clearLife();
  $('infoReligion').hidden = true;
  renderCityNames(null);
  renderStops(null);
  renderBattle(state.battleOf?.get(item.id) || null);
  renderDisc(state.discOf?.get(item.id) || null);
  renderGoods(null);
  renderPop(null);
  renderCityHeld(null);
  renderRel(item);
  $('infoRulers').hidden = true;
  const span = itemSpan(item);
  $('infoKicker').textContent = `${t(`type.${item.type}`)} · ${t(`cat.${item.cat}`)}${item.alive ? ` · ${t('person.living')}` : ''}`;
  $('infoTitle').textContent = pick(item.name);
  $('infoDates').textContent = calText(span.g, span.alt, WIDE);
  const age = ageIn(item, state.year);
  if (age != null && age > 0) $('infoDates').textContent += `  ·  ${t('person.ageIn', { n: num(age), year: fmtGreg(state.year) })}`;
  renderDays(item);
  showDesc(item);
  if (!descLoaded(lang())) {
    $('infoDesc').textContent = '';
    loadDesc(lang()).then(() => { if (state.open?.item === item) showDesc(item); }, () => {});
  }
  $('infoExtract').textContent = '';
  $('infoMedia').replaceChildren();
  $('infoMedia').hidden = true;
  $('infoLink').hidden = true;
  $('infoCredit').hidden = true;
  renderSource();
  showCard(focus);

  const l = lang();
  const [loc, en] = await Promise.all([localizedSummary(item.wiki, l), item.noImage ? null : summary(item.wiki, 'en')]);
  if (state.open?.item !== item) return;
  let img = item.noImage ? null : (item.image || loc?.thumb || en?.thumb);
  if (!img && !item.noImage && l !== 'ar' && en !== null) { // null: Wikipedia did not answer
    img = await arabicThumb(item.wiki);
    if (state.open?.item !== item) return;
  }
  if (img) setMedia(img, pick(item.name));
  if (loc) {
    $('infoExtract').textContent = trim(loc.extract, 420);
    $('infoLink').href = loc.url;
    $('infoLink').hidden = false;
  }
  setCredit(loc, img);
  renderSource(loc);
  // The card grew with the text and picture: keep the place in view.
  setTimeout(() => { if (state.open?.item === item) atlas.reveal([item.lat, item.lng]); }, 900);
}

async function openPolity(feature, { history: h = 'push', focus = false } = {}) {
  const p = feature.properties;
  state.open = { kind: 'polity', name: p.NAME, props: p };
  if (h) commitHash(h);
  leaveHere();
  setHereBtn(null);
  globe?.select(p.NAME);
  atlas.highlightPlace(null);
  $('infoKicker').textContent = t('type.polity');
  $('infoTitle').textContent = nameOf(p.NAME);
  const parts = [t('info.bordersFrom', { year: fmtGreg(state.borderYear) })];
  const parent = p.SUBJECTO && p.SUBJECTO !== p.NAME ? p.SUBJECTO : (p.PARTOF && p.PARTOF !== p.NAME ? p.PARTOF : null);
  if (parent) parts.push(t('info.partOf', { name: nameOf(parent) }));
  if (lang() !== 'en' && nameOf(p.NAME) !== p.NAME) parts.unshift(p.NAME);
  $('infoDates').textContent = parts.join('  ·  ');
  $('infoDays').hidden = true;
  $('infoDesc').textContent = p.FIX_WHY
    ? `${localDigits(pick(p.FIX_WHY))} ${t('info.corrected', { name: nameOf(p.ORIG_NAME) })}`
    : '';
  $('infoExtract').textContent = '';
  $('infoMedia').replaceChildren();
  $('infoMedia').hidden = true;
  $('infoMedia').dataset.key = '';
  $('infoLink').hidden = true;
  $('infoCredit').hidden = true;
  renderPolityMedia().catch(console.error); // the flag can show before Wikipedia answers
  renderStops(null);
  renderRel(null);
  renderBattle(null);
  renderDisc(null);
  renderGoods(null);
  renderPop(null);
  renderCityHeld(null);
  renderCityNames(null);
  renderPolityReligion();
  $('infoLife').hidden = true;
  if ($('infoRulers').dataset.name !== p.NAME) $('lifeShapes').hidden = true;
  renderLife(p.NAME).catch(console.error);
  if (state.open?.name !== $('infoRulers').dataset.name) $('rulersAll').open = false;
  $('infoRulers').dataset.name = p.NAME;
  renderRulers().catch(console.error);
  renderSource();
  showCard(focus);

  const title = wikiTitleFromProps(p) || p.NAME;
  const loc = await localizedSummary(title, lang());
  if (state.open?.name !== p.NAME || !loc) return;
  Object.assign(state.open, { thumb: loc.thumb, loc });
  $('infoMedia').dataset.key = '';
  renderPolityMedia().catch(console.error);
  $('infoExtract').textContent = trim(loc.extract, 420);
  $('infoLink').href = loc.url;
  $('infoLink').hidden = false;
  renderSource(loc);
}

// State names and the maps they are on (about 100 KB): fetched when search or a state's card
// first needs them.
let polityLoad = null;
function loadPolityNames() {
  polityLoad ??= fetch('data/polities.json').then((r) => r.json())
    .then((d) => { state.polityNames = d.names; search?.refresh(); })
    .catch(() => { polityLoad = null; });
  return polityLoad;
}

// A state's lifespan: the border maps it is on, marked on the timeline, and buttons to step
// to the previous or next map that has it.
const lifeYears = (name) => (state.polityNames?.[name] || []).slice().sort((a, b) => a - b);

async function renderLife(name) {
  await loadPolityNames();
  if (state.open?.kind !== 'polity' || state.open.name !== name) return;
  const years = lifeYears(name);
  timeline.setLife(years);
  if (!years.length) { $('infoLife').hidden = true; return; }
  $('infoLifeText').textContent = years.length === 1
    ? t('life.one', { year: fmtGreg(years[0]) })
    : t('life.span', { n: num(years.length), total: num(state.snapshots.length), from: fmtGreg(years[0]), to: fmtGreg(years[years.length - 1]) });
  $('infoLife').hidden = false;
  updateLifeNav();
  renderShapes(name).catch(console.error);
  renderArea(name).catch(console.error);
}
// The state's shape on every map it is on (data/shapes/<n>.json, made by tools/build_shapes.py).
const SHAPE_SHARDS = 16;
function shardOf(name) {
  let h = 0;
  for (const c of name) h = (h * 31 + c.codePointAt(0)) >>> 0;
  return h % SHAPE_SHARDS;
}
const shapeLoads = new Map();
function loadShapes(name) {
  const n = shardOf(name);
  if (!shapeLoads.has(n)) {
    const p = fetch(`data/shapes/${n}.json`).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); });
    shapeLoads.set(n, p);
    p.catch(() => shapeLoads.delete(n));
  }
  return shapeLoads.get(n).then((d) => d[name] || null);
}
const loadArea = (name) => (loadShapes(name), shapeLoads.get(shardOf(name)).then((d) => d._area?.[name] || null));

/** An area in km², rounded for reading: "5.3 million km²", "742,000 km²". */
function fmtArea(km2) {
  if (km2 >= 1e6) return t('area.million', { n: num(Math.round(km2 / 1e5) / 10) });
  return t('area.km2', { n: num(km2 >= 1e5 ? Math.round(km2 / 1e4) * 1e4 : Math.round(km2 / 1e3) * 1e3 || Math.round(km2)) });
}

// Every state's areas (data/areas.json), loaded when a comparison is first asked for.
let allAreas = null;
const loadAllAreas = () => (allAreas ??= fetch('data/areas.json').then((r) => r.json()).catch((e) => { allAreas = null; throw e; }));

/**
 * On a state's card: a bar for its area on every border map it is on; a tap goes to that map.
 * With a second state chosen (state.areaCmp), its areas are a line over the bars, on one scale.
 */
async function renderArea(name) {
  const box = $('lifeArea');
  const cmpName = state.areaCmp && state.areaCmp !== name ? state.areaCmp : null;
  const [areas, other] = await Promise.all([
    loadArea(name).catch(() => null),
    cmpName ? loadAllAreas().then((a) => a[cmpName] || null).catch(() => null) : null,
  ]);
  if (state.open?.kind !== 'polity' || state.open.name !== name) return;
  const own = areas ? Object.keys(areas).map(Number).sort((a, b) => a - b) : [];
  if (own.length < 2) { box.hidden = true; return; }
  const years = other ? [...new Set([...own, ...Object.keys(other).map(Number)])].sort((a, b) => a - b) : own;
  const max = Math.max(...own.map((y) => areas[y]));
  const peak = own.find((y) => areas[y] === max);
  const top = other ? Math.max(max, ...Object.values(other)) : max;
  // compared, on a square-root scale, so a state a tenth the size still shows
  const scale = (a) => (other ? Math.sqrt(a / top) : a / top);
  const NS = 'http://www.w3.org/2000/svg';
  const W = 100, H = 40, gap = years.length > 30 ? 0.4 : 1;
  const bw = (W - gap * (years.length - 1)) / years.length;
  const svg = $('lifeAreaChart');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  const tipFor = (y) => [areas[y] && `${nameOf(name)}: ${fmtArea(areas[y])}`, other?.[y] && `${nameOf(cmpName)}: ${fmtArea(other[y])}`]
    .filter(Boolean).join('\n');
  const bars = years.map((y, i) => {
    if (!areas[y]) return null;
    const h = Math.max(0.8, scale(areas[y]) * (H - 2));
    const r = document.createElementNS(NS, 'rect');
    r.setAttribute('x', String(i * (bw + gap)));
    r.setAttribute('y', String(H - h));
    r.setAttribute('width', String(bw));
    r.setAttribute('height', String(h));
    r.setAttribute('rx', '0.6');
    r.dataset.year = String(y);
    r.setAttribute('class', 'la-bar');
    const tip = document.createElementNS(NS, 'title');
    tip.textContent = other ? `${fmtGreg(y)}\n${tipFor(y)}` : `${fmtGreg(y)}: ${fmtArea(areas[y])}`;
    r.append(tip);
    r.addEventListener('click', () => goLifeYear(y));
    return r;
  }).filter(Boolean);
  const marks = [];
  if (other) {
    // the second state: a line through its maps, broken where it is missing from one
    const pt = (y) => [years.indexOf(y) * (bw + gap) + bw / 2, H - Math.max(0.8, scale(other[y]) * (H - 2))];
    let d = '';
    years.forEach((y, i) => {
      if (!other[y]) return;
      const [x, yy] = pt(y);
      d += `${i && other[years[i - 1]] ? 'L' : 'M'}${x.toFixed(2)} ${yy.toFixed(2)}`;
    });
    const line = document.createElementNS(NS, 'path');
    line.setAttribute('d', d);
    line.setAttribute('class', 'la-line');
    line.setAttribute('vector-effect', 'non-scaling-stroke');
    marks.push(line);
    for (const y of years.filter((yy) => other[yy])) {
      const [x, yy] = pt(y);
      const c = document.createElementNS(NS, 'rect');
      c.setAttribute('x', String(x - 0.7));
      c.setAttribute('y', String(yy - 1.1));
      c.setAttribute('width', '1.4');
      c.setAttribute('height', '2.2');
      c.setAttribute('class', 'la-dot');
      const tip = document.createElementNS(NS, 'title');
      tip.textContent = `${fmtGreg(y)}\n${tipFor(y)}`;
      c.append(tip);
      c.addEventListener('click', () => goLifeYear(y));
      marks.push(c);
    }
  }
  svg.replaceChildren(...bars, ...marks);
  const legend = $('areaLegend');
  legend.hidden = !other;
  if (other) {
    const peakOf = (a) => { const m = Math.max(...Object.values(a)); return [m, Object.keys(a).map(Number).find((y) => a[y] === m)]; };
    const [om, oy] = peakOf(other);
    const item = (cls, label, m, y) => {
      const sp = Object.assign(document.createElement('span'), { className: 'la-key' });
      sp.append(Object.assign(document.createElement('span'), { className: `la-sw ${cls}` }), `${label}: ${t('area.peakShort', { area: fmtArea(m), year: fmtGreg(y) })}`);
      return sp;
    };
    legend.replaceChildren(item('la-sw-bar', nameOf(name), max, peak), item('la-sw-line', nameOf(cmpName), om, oy));
  }
  $('areaCmpBtn').hidden = !!state.areaCmp;
  $('areaCmpForm').hidden = !state.areaCmp;
  if (state.areaCmp) $('areaCmpInput').value = nameOf(state.areaCmp);
  $('lifeAreaFrom').textContent = fmtGreg(years[0]);
  $('lifeAreaTo').textContent = fmtGreg(years[years.length - 1]);
  $('lifeAreaPeak').textContent = t('area.peak', { area: fmtArea(max), year: fmtGreg(peak) });
  box.dataset.name = name;
  box.areas = areas;
  box.hidden = false;
  markArea();
}
/** The compare control under the area chart: a field to pick a state by name, and × to clear. */
function bindAreaCompare() {
  const input = $('areaCmpInput');
  let byLabel = new Map();
  const fill = async () => {
    const all = await loadAllAreas();
    // the larger states first, so the list opens on the ones most worth comparing
    const names = Object.keys(all).filter((n) => !n.startsWith('_')).sort((a, b) => Math.max(...Object.values(all[b])) - Math.max(...Object.values(all[a])));
    byLabel = new Map(names.map((n) => [nameOf(n).toLowerCase(), n]));
    $('areaCmpList').replaceChildren(...names.slice(0, 400).map((n) => Object.assign(document.createElement('option'), { value: nameOf(n) })));
  };
  $('areaCmpBtn').addEventListener('click', async () => {
    $('areaCmpBtn').hidden = true;
    $('areaCmpForm').hidden = false;
    input.value = '';
    input.focus();
    await fill().catch(console.error);
  });
  const pickIt = async () => {
    if (!byLabel.size) await fill().catch(() => {});
    const n = byLabel.get(input.value.trim().toLowerCase());
    if (!n || n === state.areaCmp) return;
    state.areaCmp = n;
    if (state.open?.kind === 'polity') renderArea(state.open.name).catch(console.error);
  };
  input.addEventListener('change', pickIt);
  input.addEventListener('input', () => { if (byLabel.has(input.value.trim().toLowerCase())) pickIt(); });
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); pickIt(); } });
  $('areaCmpClose').addEventListener('click', () => {
    state.areaCmp = null;
    $('areaLegend').hidden = true;
    $('areaCmpForm').hidden = true;
    $('areaCmpBtn').hidden = false;
    if (state.open?.kind === 'polity') renderArea(state.open.name).catch(console.error);
  });
}

/** Mark the bar of the border map on show, and say the area then. */
function markArea() {
  const box = $('lifeArea');
  if (box.hidden || !box.areas) return;
  for (const r of $('lifeAreaChart').querySelectorAll('.la-bar')) r.classList.toggle('is-now', Number(r.dataset.year) === state.borderYear);
  const a = box.areas[state.borderYear];
  $('lifeAreaNow').textContent = a ? t('area.now', { year: fmtGreg(state.borderYear), area: fmtArea(a) }) : '';
}

async function renderShapes(name) {
  const box = $('lifeShapes');
  const shapes = await loadShapes(name).catch(() => null);
  if (state.open?.kind !== 'polity' || state.open.name !== name) return;
  if (!shapes) { box.hidden = true; return; }
  const NS = 'http://www.w3.org/2000/svg';
  const all = Object.values(shapes).join('');
  const years = Object.keys(shapes).map(Number).sort((a, b) => a - b);
  $('lifeShapeList').replaceChildren(...years.map((y) => {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'life-shape';
    b.dataset.year = String(y);
    b.setAttribute('aria-label', t('life.shapeAt', { year: fmtGreg(y) }));
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '-2 -2 104 104');
    svg.setAttribute('aria-hidden', 'true');
    // every map's outline faintly behind, this map's on top
    for (const [d, cls] of [[all, 'ls-all'], [shapes[y], 'ls-now']]) {
      const path = document.createElementNS(NS, 'path');
      path.setAttribute('d', d);
      path.setAttribute('class', cls);
      svg.append(path);
    }
    const cap = document.createElement('span');
    cap.textContent = fmtGreg(y);
    b.append(svg, cap);
    b.addEventListener('click', () => goLifeYear(y));
    li.append(b);
    return li;
  }));
  box.hidden = false;
  markShape();
}
/** Mark the small map of the border map on show, and bring it into view. */
function markShape() {
  markArea();
  let on = null;
  for (const b of $('lifeShapeList').children) {
    const btn = b.firstChild;
    const now = Number(btn.dataset.year) === state.borderYear;
    btn.setAttribute('aria-current', String(now));
    if (now) on = btn;
  }
  if (on && !$('lifeShapes').hidden) {
    // by position on screen, which works the same right to left
    const list = $('lifeShapeList');
    const a = on.getBoundingClientRect();
    const b = list.getBoundingClientRect();
    list.scrollBy({ left: (a.left + a.width / 2) - (b.left + b.width / 2), behavior: reducedMotionPref() ? 'auto' : 'smooth' });
  }
}
const reducedMotionPref = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

function lifeStep(delta) {
  const years = state.open?.kind === 'polity' ? lifeYears(state.open.name) : [];
  const y = state.borderYear;
  return delta < 0 ? years.filter((x) => x < y).pop() : years.find((x) => x > y);
}
function updateLifeNav() {
  if (state.open?.kind !== 'polity') return;
  $('lifePrev').disabled = lifeStep(-1) == null;
  $('lifeNext').disabled = lifeStep(1) == null;
}
async function goLife(delta) {
  const year = lifeStep(delta);
  if (year != null) await goLifeYear(year);
}
async function goLifeYear(year) {
  const name = state.open.name;
  // the names this state has on other maps (the Eastern Roman and the Byzantine Empire)
  const same = await shapeLoads.get(shardOf(name))?.then((d) => (d._same || []).find((g) => g.includes(name)) || [], () => []) || [];
  timeline.setYear(year, 'jump');
  await state.bordersReady;
  if (state.open?.kind !== 'polity' || state.open.name !== name) return;
  for (const n of [name, ...same.filter((x) => x !== name)]) {
    const f = atlas.selectByName(n, { fly: false });
    if (f) { openPolity(f, { history: 'replace' }); return; }
  }
}
function clearLife() {
  timeline.setLife(null);
  $('infoLife').hidden = true;
  $('lifeShapes').hidden = true;
}

// A city's names over time, the one of the chosen year marked: "Gadir · Gades · Qadis · Cádiz".
function renderCityNames(city) {
  const el = $('infoNames');
  if (!city?.names?.length) { el.hidden = true; el.replaceChildren(); return; }
  const now = cityEra(city, state.year);
  const spans = [];
  let from = city.start;
  for (const e of [...city.names].sort((a, b) => a.start - b.start)) {
    if (e.start > from) spans.push({ start: from, end: e.start - 1, name: city.name, era: null });
    spans.push({ start: e.start, end: e.end ?? null, name: e.name, era: e });
    from = (e.end ?? MAX_YEAR) + 1;
  }
  if (from <= (city.end ?? MAX_YEAR)) spans.push({ start: from, end: city.end ?? null, name: city.name, era: null });
  // neighbouring periods with the same name in this language are one ("قادس" for Qadis and Cádiz)
  const merged = [];
  for (const sp of spans) {
    const text = pick(sp.name);
    const last = merged[merged.length - 1];
    if (last && last.text === text) { last.end = sp.end; last.now ||= sp.era === now; }
    else merged.push({ ...sp, text, now: sp.era === now });
  }
  const parts = merged.map((sp) => {
    const b = document.createElement(sp.now ? 'strong' : 'span');
    b.textContent = sp.text;
    const d = document.createElement('small');
    d.textContent = ` (${sp.end == null ? t('info.since', { year: fmtGreg(sp.start) }) : `${fmtGreg(sp.start)} – ${fmtGreg(sp.end)}`})`;
    const wrap = document.createElement('span');
    wrap.append(b, d);
    return wrap;
  });
  const head = Object.assign(document.createElement('span'), { className: 'info-names-head', textContent: `${t('city.names')}: ` });
  el.replaceChildren(head, ...parts.flatMap((x, i) => (i ? [' · ', x] : [x])));
  el.hidden = false;
}

function placeDates(p) {
  if (p.sides || p.field) { const sp = fmtSpan(p.start, p.start); return calText(sp.g, sp.alt, WIDE); }
  if (p.end == null) return t('info.since', { year: fmtGreg(p.start) });
  const span = fmtSpan(p.start, p.end);
  return calText(span.g, span.alt, WIDE);
}

async function openPlace(place, kind, { history: h = 'push', focus = false, at = null } = {}) {
  state.open = { kind, place };
  if (h) commitHash(h);
  leaveHere();
  setHereBtn(['city', 'monument', 'battle', 'discovery'].includes(kind) && place.lat != null ? [place.lat, place.lng] : null);
  globe?.select(null);
  atlas.select(null);
  atlas.highlightPlace(place);
  $('infoKicker').textContent = placeKindName(place, kind);
  $('infoTitle').textContent = kind === 'city' ? cityName(place, state.year) : pick(place.name);
  $('infoDates').textContent = placeDates(place);
  $('infoDays').hidden = true;
  renderCityNames(kind === 'city' ? place : null);
  $('infoDesc').textContent = place.desc ? localDigits(pick(place.desc)) : '';
  $('infoDesc').lang = '';
  $('infoDesc').dir = '';
  clearLife();
  $('infoReligion').hidden = true;
  renderStops(kind === 'journey' ? place : null);
  renderBattle(kind === 'battle' ? place : null);
  renderDisc(kind === 'discovery' ? place : null);
  renderGoods(kind === 'route' ? place : null);
  renderPop(kind === 'city' ? place : null);
  renderCityHeld(kind === 'city' ? place : null);
  renderRel(null);
  $('infoRulers').hidden = true;
  $('infoExtract').textContent = '';
  $('infoMedia').replaceChildren();
  $('infoMedia').hidden = true;
  $('infoLink').hidden = true;
  $('infoCredit').hidden = true;
  renderSource();
  showCard(focus);

  const loc = await localizedSummary(place.wiki, lang());
  if (state.open?.place !== place) return;
  if (loc) {
    if (loc.thumb) setMedia(loc.thumb, pick(place.name));
    $('infoExtract').textContent = trim(loc.extract, 420);
    $('infoLink').href = loc.url;
    $('infoLink').hidden = false;
    setCredit(loc, loc.thumb);
  }
  state.open.loc = loc;
  renderSource(loc);
  // The card grew with the text: keep the clicked spot in view.
  const here = kind === 'journey' && place.stops[journeyUpto(place, state.year)];
  const spot = at || (kind === 'city' ? [place.lat, place.lng] : kind === 'region' ? regionShape(place, state.year)?.label
    : here ? [here.lat, here.lng] : null);
  if (spot) setTimeout(() => { if (state.open?.place === place) atlas.reveal(spot); }, 900);
  if (spot) globe?.flyTo(spot[0], spot[1]);
}

// Wikipedia text is CC BY-SA: say where the excerpt is from, and link each picture's licence.
function setCredit(loc, img) {
  const el = $('infoCredit');
  const link = (href, text) => Object.assign(document.createElement('a'), { href, textContent: text, target: '_blank', rel: 'noopener' });
  const parts = [];
  if (loc) {
    parts.push(link(loc.url, t('credit.excerpt')));
    parts.push(link('https://creativecommons.org/licenses/by-sa/4.0/deed.' + lang(), 'CC BY-SA 4.0'));
  }
  const page = img?.startsWith('https://commons.wikimedia.org/wiki/File:') ? img : imagePage(img);
  if (page) parts.push(link(page, t('credit.image')));
  el.replaceChildren(...parts.flatMap((a, i) => (i ? [' · ', a] : [a])));
  el.hidden = !parts.length;
}

function wikiTitleFromProps(p) {
  const w = p.wikipedia || p.INFO_UR || '';
  const m = String(w).match(/wikipedia\.org\/wiki\/([^?#]+)/);
  return m ? decodeURIComponent(m[1]).replace(/_/g, ' ') : null;
}

function setMedia(src, alt, caption = '') {
  const img = new Image();
  img.alt = alt;
  // Not lazy: the box stays hidden until the picture arrives, and a lazy image in a hidden box
  // is never fetched.
  img.decoding = 'async';
  img.referrerPolicy = 'no-referrer';
  img.src = src;
  img.onload = () => { if ($('infoMedia').contains(img)) $('infoMedia').hidden = false; };
  const parts = [img];
  if (caption) parts.push(Object.assign(document.createElement('span'), { className: 'info-media-cap', textContent: caption }));
  $('infoMedia').replaceChildren(...parts);
}

const localDigits = (s) => s.replace(/\d/g, (d) => num(Number(d))); // one by one: "28,000" keeps its zeros

function trim(s, n) {
  if (!s || s.length <= n) return s || '';
  const cut = s.slice(0, n);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), n - 40))}…`;
}

// ------------------------------------------------------------------ year

function renderYear() {
  const g = fmtGreg(state.year);
  const alt = inCals(state.year);
  const lead = calLead(g, alt);
  $('cyPrimary').textContent = lead;
  $('yearBack').disabled = state.year <= MIN_YEAR;
  $('yearOn').disabled = state.year >= MAX_YEAR;
  $('cySecondary').textContent = calText(g, alt).split(' · ').filter((x) => x !== lead).join(' · ');
  syncBadge();
  renderEra();
  renderBigCities();
  if (state.open?.kind === 'polity') { renderRulers().catch(console.error); renderPolityMedia().catch(console.error); renderPolityReligion(); }
  if (state.open?.kind === 'here') renderHeld();
  updateReligionLayer();
  if (state.open?.kind === 'city') {
    const name = cityName(state.open.place, state.year);
    if ($('infoTitle').textContent !== name) $('infoTitle').textContent = name;
    renderCityNames(state.open.place);
    renderPop(state.open.place);
    renderCityHeld(state.open.place);
  }
}

// The overview of the era at the top of the side panel (data/eras.json, loaded after the map).
function eraAt(y) {
  const eras = state.eras || [];
  return eras.find((e) => e.from <= y && y < e.to) || (y >= (eras.at(-1)?.to ?? Infinity) ? eras.at(-1) : null);
}

function renderEra() {
  const e = eraAt(state.year);
  const box = $('eraNote');
  box.hidden = !e;
  if (!e) return;
  const key = `${e.from}|${lang()}|${calKey()}`;
  if (box.dataset.key === key) return;
  box.dataset.key = key;
  if (speakingKey() === 'era') stopSpeaking();
  const span = fmtSpan(e.from, e.to);
  $('eraTitle').textContent = pick(e.title);
  $('eraDates').textContent = calLead(span.g, span.alt);
  // years in the text follow the language's digits, like every other number on the page
  $('eraText').textContent = localDigits(pick(e.text));
}

// The address holds the view: #y=1187&l=ar, plus i=<item id>, s=<state NAME>, c=<city id>,
// r=<route id> or g=<region id> for an open card.
// Opening something or jumping adds a history entry (so Back steps through what you viewed);
// dragging the timeline or playback only rewrites the current entry.
function hashFor() {
  const q = new URLSearchParams({ y: String(state.year), l: lang() });
  if (state.compare != null) q.set('cmp', String(state.compare));
  if (state.tour?.tour) { q.set('tour', state.tour.tour.id); q.set('st', String(state.tour.step + 1)); }
  if (state.open?.kind === 'item') q.set('i', state.open.item.id);
  else if (state.open?.kind === 'polity') q.set('s', state.open.name);
  else if (state.open?.kind === 'city') q.set('c', state.open.place.id);
  else if (state.open?.kind === 'route') q.set('r', state.open.place.id);
  else if (state.open?.kind === 'region') q.set('g', state.open.place.id);
  else if (state.open?.kind === 'journey') q.set('j', state.open.place.id);
  else if (state.open?.kind === 'battle') q.set('b', state.open.place.id);
  else if (state.open?.kind === 'monument') q.set('m', state.open.place.id);
  else if (state.open?.kind === 'discovery') q.set('d', state.open.place.id);
  else if (state.open?.kind === 'here') q.set('w', `${state.open.at.lat},${state.open.at.lng},${state.open.km}`);
  // a card named by the address whose data is still loading stays in the address
  else if (!state.open && state.pendingPlace) q.set(state.pendingPlace[0], state.pendingPlace[1]);
  return `#${q.toString()}`;
}

let hashTimer = null;
let applyingHash = false;
function commitHash(mode) {
  clearTimeout(hashTimer);
  if (applyingHash) return;
  const h = hashFor();
  if (h === location.hash) return;
  if (mode === 'push') history.pushState(null, '', h);
  else history.replaceState(null, '', h);
}
function writeHash() {
  clearTimeout(hashTimer);
  hashTimer = setTimeout(() => commitHash('replace'), 250);
}

function readHash() {
  const q = new URLSearchParams(location.hash.slice(1));
  const y = parseInt(q.get('y'), 10);
  return {
    year: Number.isFinite(y) ? y : null, lang: q.get('l'), item: q.get('i'), polity: q.get('s'),
    city: q.get('c'), route: q.get('r'), region: q.get('g'), journey: q.get('j'), battle: q.get('b'), monument: q.get('m'), discovery: q.get('d'),
    compare: Number.isFinite(parseInt(q.get('cmp'), 10)) ? parseInt(q.get('cmp'), 10) : null,
    tour: q.get('tour'), step: Math.max(1, parseInt(q.get('st'), 10) || 1) - 1,
    fav: q.get('fav'),
    here: (() => {
      const [la, ln, km] = (q.get('w') || '').split(',').map(Number);
      return Number.isFinite(la) && Number.isFinite(ln) && Math.abs(la) <= 90 ? { lat: la, lng: ln, km: Number.isFinite(km) && km > 0 ? Math.min(km, 2000) : null } : null;
    })(),
  };
}

/** Bring the page to what the address says (Back/Forward, an edited or shared link). */
async function applyHash() {
  const h = readHash();
  applyingHash = true;
  try {
    if (h.fav) showSharedFavs(decodeFavs(h.fav));
    if (h.lang && resolveLang(h.lang) !== lang()) await switchLang(h.lang);
    // A tour step sets the year, the view and the card by itself.
    if (h.tour) await loadTours();
    const tour = h.tour && state.tours.find((x) => x.id === h.tour);
    if (tour) {
      if (state.tour?.tour !== tour || state.tour.step !== h.step) await openTour(tour, h.step);
      return;
    }
    if (state.tour) endTour({ history: null });
    if (h.year != null && h.year !== timeline.year) timeline.setYear(h.year, 'hash');
    const cmp = state.snapshots.some((s) => s.year === h.compare) ? h.compare : null;
    if (cmp !== state.compare) setCompare(cmp);
    const item = h.item && state.items.find((it) => it.id === h.item);
    const found = placeFrom(h);
    if (found) {
      if (state.open?.place !== found.place) {
        showPlaceKind(found.kind, found.place);
        openPlace(found.place, found.kind, { history: null });
        // Show it, as a link to a person or event does.
        await nextFrame(); await nextFrame();
        atlas.focusPlace(found.place, found.kind);
      }
    } else if (item) {
      if (state.open?.item !== item) {
        await nextFrame(); await nextFrame();
        openItem(item, { history: null });
        atlas.focus(item);
      }
    } else if (h.here) {
      const o = state.open;
      if (o?.kind !== 'here' || o.at.lat !== h.here.lat || o.at.lng !== h.here.lng) openHere(h.here, { history: null, focus: false, km: h.here.km });
    } else if (h.polity) {
      await state.bordersReady;
      if (state.open?.name !== h.polity) {
        const f = atlas.selectByName(h.polity);
        if (f) openPolity(f, { history: null });
      }
    } else closeCard({ history: null });
  } finally {
    applyingHash = false;
  }
}

let itemsRaf = null;
function onYear(y, source) {
  state.year = y;
  if (source !== 'journey') state.journeyStop = null;
  renderYear();
  writeHash();
  cancelAnimationFrame(itemsRaf);
  itemsRaf = requestAnimationFrame(renderItems);
  state.bordersReady = updateBorders();
  state.bordersReady.then(updateLifeNav, () => {});
  if (source !== 'play') { if (state.playing) stopPlay(); hideCaption(); }
  if (source === 'jump' || source === 'step') commitHash('push');
}

// ------------------------------------------------------------------ playback

// Options, kept on this device: speed ('smooth' glides along the timeline, or a number of years a
// step), whether to pause at each new border map, and an optional span (from / to, null = an end).
const PLAY_KEY = 'atlas.play';
const PLAY_TICK = { smooth: 90, 1: 260, 10: 380, 100: 650 };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function loadPlayOpts() {
  const base = { speed: 'smooth', pause: true, subs: true, from: null, to: null };
  try {
    const o = { ...base, ...JSON.parse(localStorage.getItem(PLAY_KEY) || '{}') };
    if (!(String(o.speed) in PLAY_TICK)) o.speed = 'smooth';
    return o;
  } catch { return base; }
}

function playSpan() {
  let from = state.play.from ?? MIN_YEAR, to = state.play.to ?? MAX_YEAR;
  if (from > to) [from, to] = [to, from];
  return [from, to];
}

function togglePlay() { if (state.playing) stopPlay(); else startPlay(); }

/** Playing is for watching: whatever lies open over the map closes. */
function clearStage() {
  if (state.tour) endTour();
  closeMenu();
  closeCard();
  setExportMenu(false);
  $('welcomeExplore').closest('.welcome').hidden || $('welcomeExplore').click();
  for (const [box, btn] of [['playOpts', 'playOptsBtn'], ['calOpts', 'calBtn']]) {
    $(box).hidden = true;
    $(btn).setAttribute('aria-expanded', 'false');
  }
  setPanel(false, { keep: false });
}

async function startPlay() {
  if (document.body.classList.contains('quizzing')) return;
  clearStage();
  const [from, to] = playSpan();
  if (timeline.year < from || timeline.year >= to) timeline.setYear(from, 'play');
  const token = Symbol('play');
  state.playing = token;
  document.body.classList.add('playing');
  $('playBtn').setAttribute('aria-pressed', 'true');
  $('playBtn').focus({ preventScroll: true });
  globe?.setSpin(true); // the globe turns slowly while the years go by
  loadDesc(lang()).catch(() => {});
  let p = yearToPos(timeline.year);
  let snap = snapshotFor(timeline.year);
  let era = eraAt(timeline.year);
  if (state.play.subs) showCaption({ head: era && pick(era.title) });
  while (state.playing === token) {
    const speed = state.play.speed;
    await sleep(PLAY_TICK[speed]);
    if (state.playing !== token) return;
    const was = timeline.year;
    let y;
    if (speed === 'smooth') {
      p += 0.0006;
      y = posToYear(p);
    } else {
      // whole steps from the start, so a decade-by-decade run lands on 1250, 1260 …
      y = Math.floor((was + Number(speed)) / Number(speed)) * Number(speed);
      p = yearToPos(y);
    }
    const last = y >= to;
    if (last) y = to;
    const now = snapshotFor(y);
    // a map marked "same" repeats the one before it (2010 after 2008): nothing to announce
    const newMap = now !== snap && !(now.same && state.snapshots[state.snapshots.indexOf(now) - 1] === snap);
    const newEra = eraAt(y) !== era;
    snap = now;
    era = eraAt(y);
    const subs = state.play.subs;
    const events = subs && y !== was ? eventsIn(was, y) : [];
    if (events.length || (subs && (newMap || newEra))) {
      // the subtitle on screen is read first
      await sleep(Math.max(0, captionUntil - performance.now()));
      if (state.playing !== token) return;
    }
    if (y !== was) timeline.setYear(y, 'play');
    if (newMap) {
      // let the new borders arrive
      try { await state.bordersReady; } catch { /* keep going */ }
      const changes = subs ? await atlas.changed : null;
      if (state.playing !== token) return;
      if (subs) showCaption({ head: newEra && era ? pick(era.title) : t('cap.map'), changes, events });
      if (state.play.pause) await sleep(subs ? Math.max(2200, captionUntil - performance.now()) : 1900);
      if (state.playing !== token) return;
    } else if (events.length || (subs && newEra && era)) {
      showCaption({ head: newEra && era ? pick(era.title) : null, events });
    } else if (performance.now() > captionUntil + 2500) hideCaption();
    if (last) { stopPlay(); return; }
  }
}

function stopPlay() {
  state.playing = null;
  document.body.classList.remove('playing');
  $('playBtn').setAttribute('aria-pressed', 'false');
  globe?.setSpin(false);
}

// ---------- subtitles while the years play ----------
// What happens in the part of the map on screen: the events of the years just passed, and the states
// that appear, grow, shrink or go when the borders change.
let captionUntil = 0;

/** The events that began after one year and up to another, in the part of the map on screen. */
function eventsIn(from, to) {
  const seen = ({ lat, lng }) => (globe?.on ? Boolean(globe.project(lat, lng)) : atlas.inView([lat, lng]));
  return state.items.filter((it) => it.type === 'event' && it.start > from && it.start <= to && passes(it) && seen(it))
    .sort((a, b) => a.start - b.start);
}

function showCaption({ head = null, changes = null, events = [] }) {
  const el = (tag, cls, text) => Object.assign(document.createElement(tag), { className: cls || '', textContent: text ?? '' });
  const box = $('playCaption');
  const comma = ['ar', 'fa', 'ur'].includes(lang()) ? '، ' : ', ';
  const lines = [];
  const title = el('p', 'pc-head');
  title.append(el('span', 'pc-year', yearLabel(timeline.year)));
  const link = (it) => {
    const b = el('button', '', pick(it.name));
    b.type = 'button';
    b.addEventListener('click', () => { stopPlay(); openItem(it, { focus: true }); atlas.reveal([it.lat, it.lng]); });
    return b;
  };
  const shown = events.slice(0, 3);
  if (head) title.append(` · ${head}`);
  else if (shown.length === 1) title.append(' · ', link(shown[0]));
  lines.push(title);
  const renamed = (changes?.renamed || []).map(([from, to]) => [nameOf(from), nameOf(to)]).filter(([x, y]) => x !== y).slice(0, 2);
  if (renamed.length) {
    const p = el('p');
    p.append(el('span', 'pc-kind', `${t('cap.renamed')} `), renamed.map((x) => x.join(dir() === 'rtl' ? ' ← ' : ' → ')).join(comma));
    lines.push(p);
  }
  const kinds = [['added', 'cap.new'], ['gone', 'cap.gone'], ['larger', 'cap.larger'], ['smaller', 'cap.smaller']];
  for (const [kind, key] of kinds) {
    const names = [...new Set((changes?.[kind] || []).map((n) => nameOf(n)))].slice(0, isPhone() ? 2 : 3);
    if (!names.length || lines.length > 3) continue; // three lines are enough to read in passing
    const p = el('p');
    p.append(el('span', 'pc-kind', `${t(key)} `), names.join(comma));
    lines.push(p);
  }
  if (shown.length === 1 && !head) {
    // zoomed in there are few events, so there is time to say what happened
    const desc = (globe?.on || atlas.map.getZoom() >= 4) && shown[0].desc?.[lang()];
    if (desc) lines.push(el('p', '', localDigits(desc)));
  } else for (const it of shown) {
    const p = el('p');
    if (it.start !== timeline.year) p.append(el('span', 'pc-kind', `${yearLabel(it.start)} `));
    p.append(link(it));
    lines.push(p);
  }
  box.replaceChildren(...lines);
  box.hidden = false;
  box.classList.remove('is-in');
  void box.offsetWidth;
  box.classList.add('is-in');
  captionUntil = performance.now() + Math.min(6000, 1100 + 34 * box.textContent.length);
  for (const it of shown) atlas.pulse(it.id);
}

function hideCaption() {
  $('playCaption').hidden = true;
  captionUntil = 0;
}

function renderPlayOpts() {
  const o = state.play;
  document.querySelectorAll('#poSpeed button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.speed === String(o.speed))));
  $('poPause').checked = o.pause;
  $('poSubs').checked = o.subs;
  const whole = o.from == null && o.to == null;
  const label = (y) => calBoth(y);
  const [from, to] = playSpan();
  $('poSpanText').textContent = whole ? t('play.whole') : t('play.spanText', { from: label(from), to: label(to) });
  $('poClear').disabled = whole;
  // the span as a light band on the timeline
  const band = $('tlSpan');
  band.hidden = whole;
  if (!whole) {
    const a = yearToPos(from), b = yearToPos(to);
    band.style.left = `${(dir() === 'rtl' ? 1 - b : a) * 100}%`;
    band.style.width = `${(b - a) * 100}%`;
  }
}

function setPlayOpts(change) {
  Object.assign(state.play, change);
  try { localStorage.setItem(PLAY_KEY, JSON.stringify(state.play)); } catch { /* private mode */ }
  renderPlayOpts();
}

function bindPlayOpts() {
  const box = $('playOpts');
  const btn = $('playOptsBtn');
  const open = () => !box.hidden;
  const set = (on) => {
    box.hidden = !on;
    btn.setAttribute('aria-expanded', String(on));
    if (on) { renderPlayOpts(); box.querySelector('[aria-pressed="true"]')?.focus(); }
  };
  btn.addEventListener('click', () => set(!open()));
  $('poSpeed').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-speed]');
    if (b) setPlayOpts({ speed: b.dataset.speed === 'smooth' ? 'smooth' : Number(b.dataset.speed) });
  });
  $('poPause').addEventListener('change', (e) => setPlayOpts({ pause: e.target.checked }));
  $('poSubs').addEventListener('change', (e) => { setPlayOpts({ subs: e.target.checked }); if (!e.target.checked) hideCaption(); });
  $('poFrom').addEventListener('click', () => setPlayOpts({ from: timeline.year, ...(state.play.to != null && state.play.to <= timeline.year ? { to: null } : {}) }));
  $('poTo').addEventListener('click', () => setPlayOpts({ to: timeline.year, ...(state.play.from != null && state.play.from >= timeline.year ? { from: null } : {}) }));
  $('poClear').addEventListener('click', () => { setPlayOpts({ from: null, to: null }); $('poFrom').focus(); });
  box.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); set(false); btn.focus(); }
  });
  document.addEventListener('pointerdown', (e) => {
    if (open() && !box.contains(e.target) && !btn.contains(e.target) && !e.target.closest('#track, #playBtn')) set(false);
  }, true);
}

function stepSnapshot(delta) {
  const ys = state.snapshots.map((s) => s.year);
  const y = timeline.year;
  const target = delta > 0 ? ys.find((v) => v > y) : [...ys].reverse().find((v) => v < y);
  if (target != null) timeline.setYear(target, 'step');
}

// ------------------------------------------------------------------ guided tours

/** Open the tour panel: the list of tours, or a tour at a step. */
// Tours are fetched the first time someone opens one (or an address names one).
let toursLoad = null;
function loadTours() {
  toursLoad ??= fetch('data/tours.json').then((r) => r.json()).then((d) => { state.tours = (d.tours || []).sort((x, y) => x.steps[0].year - y.steps[0].year); })
    .catch(() => { toursLoad = null; });
  return toursLoad;
}

async function openTour(tour = null, step = 0) {
  await loadTours();
  endQuiz();
  const first = !state.tour;
  stopPlay();
  document.body.classList.add('touring');
  $('tour').hidden = false;
  atlas.toursBtn?.setAttribute('aria-pressed', 'true');
  if (!tour) {
    state.tour = { tour: null, step: 0 };
    renderTour();
    if (first) $('tourList').querySelector('button')?.focus({ preventScroll: true });
    commitHash('replace');
    return;
  }
  const n = Math.min(Math.max(step, 0), tour.steps.length - 1);
  const fromList = !state.tour?.tour;
  state.tour = { tour, step: n };
  renderTour();
  if (state.tourRead) readTourStep();
  else if (speakingKey() === 'tour') stopSpeaking();
  if (first || fromList) $('tourTitle').focus({ preventScroll: true });
  await showTourStep(tour.steps[n]);
}

function renderTour() {
  const tr = state.tour;
  if (!tr) return;
  $('tourList').hidden = Boolean(tr.tour);
  $('tourStep').hidden = !tr.tour;
  if (!tr.tour) {
    $('tourKicker').textContent = t('tour.choose');
    $('tourList').replaceChildren(...state.tours.map((tour) => {
      const li = document.createElement('li');
      const b = document.createElement('button');
      b.type = 'button';
      const title = document.createElement('strong');
      title.textContent = localDigits(pick(tour.title)).replace(/–/g, '\u2060–\u2060'); // "610–750" stays on one line
      const meta = document.createElement('small');
      meta.textContent = t('tour.stops', { n: num(tour.steps.length) });
      b.append(title, meta);
      b.addEventListener('click', () => openTour(tour, 0).catch(console.error));
      li.append(b);
      return li;
    }));
    return;
  }
  const step = tr.tour.steps[tr.step];
  const last = tr.step === tr.tour.steps.length - 1;
  $('tourKicker').textContent = localDigits(pick(tr.tour.title));
  $('tourTitle').textContent = localDigits(pick(step.title));
  $('tourText').textContent = localDigits(pick(step.text));
  $('tourCount').textContent = t('tour.count', { n: num(tr.step + 1), total: num(tr.tour.steps.length) });
  $('tourPrev').disabled = tr.step === 0;
  $('tourNext').textContent = last ? t('tour.finish') : t('tour.next');
}

let tourToken = 0;
async function showTourStep(step) {
  const token = ++tourToken;
  // On a narrow screen the tour panel and the card would cover the whole map: show the tour only.
  const roomForCard = !matchMedia('(max-width: 900px)').matches;
  applyingHash = true; // the step writes the address itself, once, at the end
  try {
    if (step.year !== timeline.year) timeline.setYear(step.year, 'tour');
    const cmp = step.compare ?? null;
    if (cmp !== state.compare) setCompare(cmp);
    await nextFrame(); await nextFrame();
    if (token !== tourToken) return;

    const found = placeFrom(step);
    const item = step.item && state.items.find((it) => it.id === step.item);
    if (found) {
      showPlaceKind(found.kind, found.place);
      if (roomForCard) openPlace(found.place, found.kind, { history: null });
      else { closeCard({ history: null }); atlas.highlightPlace(found.place); }
    } else if (item) {
      if (roomForCard) openItem(item, { history: null });
      else closeCard({ history: null });
    } else if (step.polity) {
      await state.bordersReady;
      if (token !== tourToken) return;
      const f = atlas.selectByName(step.polity, { fly: false });
      if (f && roomForCard) openPolity(f, { history: null });
      else if (!f) closeCard({ history: null });
      else state.open = null;
    } else closeCard({ history: null });

    await nextFrame();
    if (token !== tourToken) return;
    if (step.center) atlas.view(step.center, step.zoom ?? 5);
    renderTourPath();
    if (item) setTimeout(() => { if (token === tourToken) atlas.pulse(item.id); }, 1200);
  } finally {
    applyingHash = false;
  }
  commitHash('replace');
}

/** Points along the great circle from a to b ([lat, lng]), for a tour's arcs. */
function arcPoints(a, b, n = 24) {
  const R = Math.PI / 180;
  const v = ([la, ln]) => [Math.cos(la * R) * Math.cos(ln * R), Math.cos(la * R) * Math.sin(ln * R), Math.sin(la * R)];
  const p = v(a); const q = v(b);
  const d = Math.acos(Math.min(1, Math.max(-1, p[0] * q[0] + p[1] * q[1] + p[2] * q[2])));
  if (d < 1e-6) return [a, b];
  const out = [];
  for (let k = 0; k <= n; k++) {
    const f = k / n; const s1 = Math.sin((1 - f) * d) / Math.sin(d); const s2 = Math.sin(f * d) / Math.sin(d);
    const x = s1 * p[0] + s2 * q[0]; const y = s1 * p[1] + s2 * q[1]; const z = s1 * p[2] + s2 * q[2];
    out.push([Math.atan2(z, Math.hypot(x, y)) / R, Math.atan2(y, x) / R]);
  }
  return out;
}

/** Where a tour stop is on the map: its person's or event's place, else the middle of its view. */
function stopSpot(step) {
  const it = step.item && state.items.find((x) => x.id === step.item);
  if (it?.lat != null) return [it.lat, it.lng];
  return step.center || null;
}

/** Draws the open tour's path, with its current stop marked (none when no tour is open). */
function renderTourPath() {
  const tr = state.tour;
  if (!tr?.tour) { atlas.setTourPath(null); globe?.setTourPath(null); return; }
  const stops = tr.tour.steps.map((st, i) => {
    const at = stopSpot(st);
    return at && { lat: at[0], lng: at[1], n: num(i + 1), title: `${num(i + 1)}. ${pick(st.title)}`, i };
  }).filter(Boolean);
  const path = [];
  for (let k = 1; k < stops.length; k++) {
    const seg = arcPoints([stops[k - 1].lat, stops[k - 1].lng], [stops[k].lat, stops[k].lng]);
    path.push(...(k > 1 ? seg.slice(1) : seg));
  }
  const tp = { path, stops, current: stops.findIndex((s) => s.i === tr.step) };
  atlas.setTourPath(tp);
  globe?.setTourPath(tp);
}

/** A tour path's badge, clicked: go to that stop. */
function goTourStop(n) {
  const tr = state.tour;
  if (tr?.tour && n !== tr.step && tr.tour.steps[n]) openTour(tr.tour, n).catch(console.error);
}

function moveTour(delta) {
  const tr = state.tour;
  if (!tr?.tour) return;
  const n = tr.step + delta;
  if (n >= tr.tour.steps.length) { endTour(); return; }
  if (n < 0) return;
  openTour(tr.tour, n).catch(console.error);
}

function endTour({ history: h = 'replace' } = {}) {
  if (!state.tour) return;
  const hadFocus = $('tour').contains(document.activeElement);
  const step = state.tour.tour?.steps[state.tour.step];
  tourToken++;
  state.tour = null;
  state.tourRead = false;
  if (speakingKey() === 'tour') stopSpeaking();
  renderSpeak();
  $('tour').hidden = true;
  document.body.classList.remove('touring');
  renderTourPath();
  atlas.toursBtn?.setAttribute('aria-pressed', 'false');
  // A comparison the tour opened goes with it.
  if (step?.compare != null && state.compare === step.compare) setCompare(null);
  if (hadFocus) $(isPhone() ? 'dockTools' : 'menuBtn').focus({ preventScroll: true });
  if (h) commitHash(h);
}

// ---------- reading aloud (js/speech.js) ----------
const shown = (el) => el && !el.closest('[hidden]') && el.textContent.trim();
function cardText() {
  const texts = [$('infoTitle').textContent, shown($('infoDesc'))];
  if (shown($('infoRulers'))) {
    const names = [...$('rulersCurrent').querySelectorAll('strong')].map((n) => n.textContent);
    texts.push(names.length ? `${$('rulersNow').textContent}: ${names.join('، ')}` : '');
  }
  texts.push(shown($('infoExtract')));
  return texts.filter(Boolean);
}
function readTourStep() {
  const tr = state.tour;
  if (!tr?.tour || !state.tourRead) return;
  const at = tr.step;
  speak([$('tourTitle').textContent, $('tourText').textContent], lang(), 'tour').then((done) => {
    if (!done || !state.tourRead || state.tour?.tour !== tr.tour || state.tour.step !== at) return;
    // the next stop by itself, after a breath; the tour stays open at its last stop
    if (at + 1 >= tr.tour.steps.length) { state.tourRead = false; renderSpeak(); return; }
    setTimeout(() => {
      if (state.tourRead && state.tour?.tour === tr.tour && state.tour.step === at) moveTour(1);
    }, 1200);
  });
}
function renderSpeak() {
  const ok = canSpeak(lang());
  const key = speakingKey();
  $('speakSetBtn').hidden = !ok;
  if ($('speakSet').open) $('ssTry').firstElementChild.textContent = t(key === 'try' ? 'speak.stop' : 'speakSet.try');
  for (const [btn, on] of [[$('infoSpeak'), key === 'card'], [$('eraSpeak'), key === 'era'], [$('tourSpeak'), Boolean(state.tourRead)]]) {
    btn.hidden = !ok;
    btn.setAttribute('aria-pressed', String(on));
    btn.classList.toggle('is-speaking', on);
    if (btn.id !== 'tourSpeak') btn.title = t(on ? 'speak.stop' : 'speak.read');
  }
  if ($('eraSpeak').lastChild) $('eraSpeak').lastChild.textContent = t(key === 'era' ? 'speak.stop' : 'speak.read');
  // the built-in Arabic voice downloading: the pressed button shows how far it has got
  const p = voiceProgress();
  const busy = p === null ? null : ({ card: $('infoSpeak'), era: $('eraSpeak'), tour: $('tourSpeak') })[key];
  for (const btn of [$('infoSpeak'), $('eraSpeak'), $('tourSpeak')]) {
    btn.classList.toggle('is-loading', btn === busy);
    btn.style.setProperty('--load', btn === busy ? `${Math.round(p * 100)}%` : '0%');
    if (btn === busy) btn.title = t('speak.loading', { p: num(Math.round(p * 100)) });
  }
  if (busy === $('eraSpeak')) $('eraSpeak').lastChild.textContent = t('speak.loading', { p: num(Math.round(p * 100)) });
}
function renderSpeakSet() {
  const code = lang();
  const { rate } = speechPrefs();
  const near = RATES.reduce((a, r, i) => (Math.abs(r - rate) < Math.abs(RATES[a] - rate) ? i : a), 0);
  for (const b of $('ssRate').querySelectorAll('button')) b.setAttribute('aria-pressed', String(+b.dataset.rate === near));
  $('ssVoiceHead').textContent = t('speakSet.voice', { lang: languages().find((l) => l.code === code)?.name || code });
  const choices = voiceChoices(code);
  const chosen = speechPrefs().voice[code] || '';
  const inUse = voiceInUse(code);
  const row = (id, name, tag, checked) => {
    const label = document.createElement('label');
    label.className = 'ss-voice';
    const input = Object.assign(document.createElement('input'), { type: 'radio', name: 'ssVoice', value: id, checked });
    const span = document.createElement('span');
    span.textContent = name;
    label.append(input, span);
    if (tag) { const em = document.createElement('small'); em.textContent = tag; label.append(em); }
    return label;
  };
  const best = choices.find((c) => !c.builtin) || choices[0];
  $('ssVoices').replaceChildren(
    ...(choices.length ? [row('', `${t('speakSet.auto')}${best ? ` — ${best.name}` : ''}`, '', !chosen)] : []),
    ...choices.map((c) => row(c.id, c.name, c.builtin ? t('speakSet.builtin') : [c.natural ? t('speakSet.natural') : '', c.lang].filter(Boolean).join(' · '), chosen === c.id)),
  );
  for (const l of $('ssVoices').querySelectorAll('label')) l.classList.toggle('is-used', l.querySelector('input').value === (chosen || '') && Boolean(inUse));
  $('ssNone').hidden = choices.length > 0;
  $('ssTry').hidden = !canSpeak(code);
  $('ssTry').firstElementChild.textContent = t(speakingKey() === 'try' ? 'speak.stop' : 'speakSet.try');
}

function bindFamilyTree() {
  const dlg = $('familyTree');
  $('rulersTreeBtn').addEventListener('click', () => { renderFamilyTree(); dlg.showModal(); });
  $('ftClose').addEventListener('click', () => dlg.close());
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
}

// ------------------------------------------------------------------ dynasties side by side
let dynData = null;
const loadDynasties = () => (dynData ??= fetch('data/dynasties.json').then((r) => r.json()).catch((e) => { dynData = null; throw e; }));
const DYN_SPANS = [200, 500, 1000, 0]; // years shown around the year on the map; 0: all of history
let dynSpan = 500;

/**
 * The dynasties view: every dynasty of data/dynasties.json that lived in the years around the
 * one on the map, as a band on one time axis, grouped by region (a region's bands are packed
 * into as few rows as they fit), with a line at the year shown. A band moves the map there.
 */
async function renderDynasties() {
  const data = await loadDynasties();
  const y = state.year;
  const [a, b] = dynSpan ? [Math.max(MIN_YEAR, y - dynSpan / 2), Math.min(MAX_YEAR, y + dynSpan / 2)] : [MIN_YEAR, MAX_YEAR];
  const from = dynSpan && b - a < dynSpan ? (a === MIN_YEAR ? a : b - dynSpan) : a;
  const to = dynSpan ? from + dynSpan : b;
  const pct = (yy) => (100 * (Math.min(Math.max(yy, from), to) - from)) / (to - from);
  $('dynSpan').replaceChildren(...DYN_SPANS.map((n) => {
    const btn = Object.assign(document.createElement('button'), { type: 'button', className: 'chip', textContent: n ? t('dyn.span', { n: num(n) }) : t('dyn.all') });
    btn.classList.toggle('is-on', n === dynSpan);
    btn.setAttribute('aria-pressed', String(n === dynSpan));
    btn.addEventListener('click', () => { dynSpan = n; renderDynasties().catch(console.error); });
    return btn;
  }));
  $('dynYear').textContent = yearLabel(y);
  // the axis: a tick at round years
  const step = [10, 25, 50, 100, 250, 500, 1000].find((s) => (to - from) / s <= 6) || 1000;
  const axis = Object.assign(document.createElement('div'), { className: 'dyn-axis' });
  for (let t0 = Math.ceil(from / step) * step; t0 <= to; t0 += step) {
    const tick = Object.assign(document.createElement('span'), { className: 'dyn-tick', textContent: fmtGreg(t0 || 1) });
    tick.style.insetInlineStart = `${pct(t0)}%`;
    axis.append(tick);
  }
  const rows = [axis];
  for (const [rk, rname] of Object.entries(data.regions)) {
    const list = data.dynasties.filter((d) => d.region === rk && d.start <= to && (d.end ?? MAX_YEAR) >= from).sort((p, q) => p.start - q.start);
    if (!list.length) continue;
    // pack into lanes: a band goes in the first lane whose last band has ended (with a little room)
    const lanes = [];
    const room = (to - from) * 0.01;
    for (const d of list) {
      const lane = lanes.find((l) => (l.at(-1).end ?? MAX_YEAR) + room < d.start) || (lanes.push([]), lanes.at(-1));
      lane.push(d);
    }
    const group = Object.assign(document.createElement('section'), { className: `dyn-region dyn-r-${rk}` });
    group.append(Object.assign(document.createElement('h3'), { textContent: pick(rname) }));
    for (const lane of lanes) {
      const row = Object.assign(document.createElement('div'), { className: 'dyn-row' });
      for (const d of lane) {
        const end = d.end ?? MAX_YEAR;
        const btn = Object.assign(document.createElement('button'), { type: 'button', className: 'dyn-band' });
        btn.style.insetInlineStart = `${pct(d.start)}%`;
        btn.style.inlineSize = `${Math.max(0.6, pct(end) - pct(d.start))}%`;
        const span = `${fmtGreg(d.start)} – ${d.end == null ? t('dyn.today') : fmtGreg(d.end)}`;
        btn.title = `${pick(d.name)}\n${span}`;
        btn.setAttribute('aria-label', `${pick(d.name)}، ${span}`.replace('،', lang() === 'ar' || lang() === 'fa' || lang() === 'ur' ? '،' : ','));
        btn.classList.toggle('is-now', d.start <= y && end >= y);
        btn.append(Object.assign(document.createElement('span'), { className: 'dyn-name', textContent: pick(d.name) }));
        btn.classList.toggle('is-sel', dynSel === d.id);
        btn.setAttribute('aria-pressed', String(dynSel === d.id));
        btn.dataset.dyn = d.id;
        btn.addEventListener('click', () => pickDynasty(d));
        row.append(btn);
      }
      group.append(row);
    }
    rows.push(group);
  }
  const now = Object.assign(document.createElement('div'), { className: 'dyn-now' });
  now.style.insetInlineStart = `${pct(y)}%`;
  now.setAttribute('aria-hidden', 'true');
  rows.push(now);
  $('dynChart').replaceChildren(...rows);
  const sel = dynSel && data.dynasties.find((d) => d.id === dynSel);
  if (sel) await renderDynDetail(sel); else $('dynDetail').replaceChildren(Object.assign(document.createElement('p'), { className: 'dyn-hint', textContent: t('dyn.pick') }));
}

let dynSel = null;
/** A tap on a band: mark it and show it under the chart, with its rulers where we have them. */
async function pickDynasty(d) {
  dynSel = d.id;
  for (const b of $('dynChart').querySelectorAll('.dyn-band')) {
    b.classList.toggle('is-sel', b.dataset.dyn === d.id);
    b.setAttribute('aria-pressed', String(b.dataset.dyn === d.id));
  }
  await renderDynDetail(d);
  // keyboard and screen reader users land on the dynasty's name, under the chart
  const head = $('dynDetail').querySelector('h3');
  head?.focus({ preventScroll: true });
  $('dynDetail').scrollIntoView({ block: 'nearest', behavior: reducedMotionPref() ? 'auto' : 'smooth' });
}

/** The rulers of a dynasty: from every ruler list that names one of its states, inside its years. */
function dynastyRulers(d) {
  const end = d.end ?? MAX_YEAR;
  const names = new Set(d.maps || []);
  const seen = new Set();
  return (state.rulerLists || []).filter((l) => l.id === d.id || l.match.some((m) => names.has(m)))
    .flatMap((l) => l.rulers.map((r) => ({ r, list: l })))
    .filter(({ r }) => r.end >= d.start && r.start <= end && !seen.has(r.wiki || pick(r.name)) && seen.add(r.wiki || pick(r.name)))
    .sort((p, q) => p.r.start - q.r.start);
}

async function renderDynDetail(d) {
  await loadRulers();
  const end = d.end ?? MAX_YEAR;
  const box = $('dynDetail');
  const head = Object.assign(document.createElement('div'), { className: 'dyn-d-head' });
  head.append(
    Object.assign(document.createElement('h3'), { textContent: pick(d.name), tabIndex: -1 }),
    Object.assign(document.createElement('span'), { className: 'dyn-d-span', textContent: `${fmtGreg(d.start)} – ${d.end == null ? t('dyn.today') : fmtGreg(d.end)}` }),
  );
  const go = Object.assign(document.createElement('button'), { type: 'button', className: 'chip dyn-go', textContent: t('dyn.show') });
  go.addEventListener('click', () => goDynasty(d));
  head.append(go);
  const parts = [head];
  const rulers = dynastyRulers(d);
  if (rulers.length) {
    parts.push(Object.assign(document.createElement('p'), { className: 'dyn-d-sub', textContent: t('dyn.rulers', { n: num(rulers.length) }) }));
    const ol = Object.assign(document.createElement('ol'), { className: 'dyn-rulers' });
    for (const { r } of rulers) {
      const li = document.createElement('li');
      const b = Object.assign(document.createElement('button'), { type: 'button', className: 'dyn-ruler' });
      b.classList.toggle('is-now', r.start <= state.year && state.year <= r.end);
      if (b.classList.contains('is-now')) b.setAttribute('aria-current', 'true');
      b.append(
        Object.assign(document.createElement('span'), { className: 'dyn-r-name', textContent: pick(r.name) }),
        Object.assign(document.createElement('span'), { className: 'dyn-r-yrs', textContent: r.start === r.end ? fmtGreg(r.start) : `${fmtGreg(r.start)}–${fmtGreg(r.end)}` }),
      );
      b.title = `${pick(r.name)}\n${reignText(r)}`;
      // the middle of the reign, inside the dynasty's own years
      b.addEventListener('click', () => {
        for (const x of ol.querySelectorAll('.dyn-ruler')) x.setAttribute('aria-pressed', String(x === b));
        const go = Object.assign(document.createElement('button'), { type: 'button', className: 'chip dyn-go-ruler', textContent: t('bio.go') });
        go.addEventListener('click', () => goDynasty(d, Math.min(end, Math.max(d.start, Math.round((r.start + r.end) / 2)))));
        renderBio(bioBox, r, go).then(() => bioBox.scrollIntoView({ block: 'nearest' }));
      });
      b.setAttribute('aria-pressed', 'false');
      li.append(b);
      ol.append(li);
    }
    parts.push(ol);
    var bioBox = Object.assign(document.createElement('div'), { className: 'ruler-bio dyn-bio', hidden: true });
    bioBox.setAttribute('aria-live', 'polite');
    parts.push(bioBox);
  }
  box.replaceChildren(...parts);
  box.querySelector('.dyn-ruler.is-now')?.scrollIntoView({ block: 'nearest' });
}
/** Close the view, move to a year the dynasty lived in (this one if it did), and show it. */
async function goDynasty(d, at = null) {
  $('dynasties').close();
  const end = d.end ?? MAX_YEAR;
  // drawn as an outline in data/places.json: open that, in a year one of its shapes covers
  const region = d.outline && state.places?.regions.find((r) => r.id === d.outline);
  if (region) {
    const want = at ?? state.year;
    const shape = region.shapes.find((sh) => want >= sh.start && want <= sh.end) || region.shapes[0];
    const yy = want >= shape.start && want <= shape.end ? want : shape.start + Math.min(10, Math.floor((shape.end - shape.start) / 2));
    if (yy !== state.year) timeline.setYear(yy, 'jump');
    openPlace(region, 'region', { focus: true });
    atlas.focusPlace?.(region, 'region');
    return;
  }
  let year = at ?? state.year;
  if (year < d.start || year > end) {
    // a year with a border map, early in its life, so it is drawn
    const aim = d.start + Math.min(50, (end - d.start) / 3);
    const maps = d.on?.length ? d.on : state.snapshots.map((x) => x.year).filter((yy) => yy >= d.start && yy <= end);
    year = maps.length ? maps.reduce((p, q) => (Math.abs(q - aim) < Math.abs(p - aim) ? q : p)) : Math.round(aim);
  }
  if (year !== state.year) timeline.setYear(year, 'jump');
  await state.bordersReady;
  for (const n of d.maps || []) {
    const f = atlas.selectByName(n);
    if (f) { openPolity(f, { focus: true }); return; }
  }
  closeCard();
}
function bindDynasties() {
  const dlg = $('dynasties');
  $('dynClose').addEventListener('click', () => dlg.close());
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
}
function openDynasties() {
  renderDynasties().then(() => {
    $('dynasties').showModal();
    $('dynChart').querySelector('.dyn-band.is-now')?.scrollIntoView({ block: 'nearest' });
  }).catch(console.error);
}

function bindSpeech() {
  $('infoSpeak').addEventListener('click', () => {
    if (speakingKey() === 'card') stopSpeaking();
    else speak(cardText(), lang(), 'card');
  });
  $('eraSpeak').addEventListener('click', () => {
    if (speakingKey() === 'era') stopSpeaking();
    else speak([$('eraTitle').textContent, $('eraText').textContent], lang(), 'era');
  });
  $('tourSpeak').addEventListener('click', () => {
    state.tourRead = !state.tourRead;
    if (state.tourRead) readTourStep();
    else if (speakingKey() === 'tour') stopSpeaking();
    renderSpeak();
  });
  onSpeech((e) => { renderSpeak(); if ((e.prefs || e.voicesChanged) && $('speakSet').open) renderSpeakSet(); });
  setDownloadPrompt(async () => window.confirm(t('speak.download')));
  // the settings: speed, and the voice for the current language
  const dlg = $('speakSet');
  const openSet = () => { if ($('about').open) $('about').close(); renderSpeakSet(); dlg.showModal(); };
  $('speakSetBtn').addEventListener('click', openSet);
  $('speakSetOpen').addEventListener('click', openSet);
  $('speakSetClose').addEventListener('click', () => dlg.close());
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
  dlg.addEventListener('close', () => { if (speakingKey() === 'try') stopSpeaking(); });
  $('ssRate').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-rate]');
    if (b) setSpeechPrefs({ rate: RATES[+b.dataset.rate] });
  });
  $('ssVoices').addEventListener('change', (e) => {
    if (e.target.name !== 'ssVoice') return;
    stopSpeaking();
    setSpeechPrefs({ code: lang(), voice: e.target.value });
  });
  $('ssTry').addEventListener('click', () => {
    if (speakingKey() === 'try') stopSpeaking();
    else speak(t('speakSet.sample'), lang(), 'try');
  });
  onLangChange(() => { stopSpeaking(); state.tourRead = false; renderSpeak(); });
  renderSpeak();
}

function bindTour() {
  $('tourClose').addEventListener('click', () => endTour());
  $('tourPrev').addEventListener('click', () => moveTour(-1));
  $('tourNext').addEventListener('click', () => moveTour(1));
  $('tour').addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); endTour(); return; }
    if (!state.tour?.tour || e.target.closest('input, select')) return;
    const fwd = dir() === 'rtl' ? 'ArrowLeft' : 'ArrowRight';
    const back = dir() === 'rtl' ? 'ArrowRight' : 'ArrowLeft';
    if (e.key === fwd) { e.preventDefault(); moveTour(1); }
    else if (e.key === back) { e.preventDefault(); moveTour(-1); }
  });
}

// ------------------------------------------------------------------ quiz

// A short round of questions on the map: who held a place in a given year, which year a border
// map is from, and when an event happened. Each answer is then shown on the map.
const QUIZ_LEN = 8;
// Labels that name a group of peoples or many small states, not one state.
const NOT_A_STATE = /\?|cultur|nomad|tribe|hunter|farmer|gatherer|pastoral|peoples|settlers|herders|\bminor\b|city-states|\b(kingdoms|principalities|chiefdoms|sultanates|emirates|khanates)\b|\bcelts\b/i;
const rand = (n) => Math.floor(Math.random() * n);
const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = rand(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const yearLabel = (y) => calBoth(y);
const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const wideScreen = () => !window.matchMedia('(max-width: 900px)').matches;
let quizToken = 0;

// Level and era: chosen before a round, kept on this device with the best score for each pair.
const QUIZ_ERAS = { all: [MIN_YEAR, MAX_YEAR], ancient: [MIN_YEAR, 499], middle: [500, 1499], modern: [1500, MAX_YEAR], today: [1900, MAX_YEAR] };
const readStore = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const writeStore = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } };
const quizPrefs = () => {
  const p = readStore('atlas.quizPrefs', {});
  return { level: p.level === 'hard' ? 'hard' : 'easy', era: QUIZ_ERAS[p.era] ? p.era : 'all' };
};
const bestKey = (p) => `${p.level}|${p.era}`;

// The first screen: level, era and best score, then Start.
function openQuiz() {
  endTour();
  stopPlay();
  setCompare(null);
  closeCard({ history: false });
  quizToken++;
  state.quiz = { setup: true, ...quizPrefs() };
  document.body.classList.add('quizzing');
  document.body.classList.remove('quiz-ask', 'quiz-year', 'quiz-hard');
  atlas.setQuizMark(null);
  $('quiz').hidden = false;
  atlas.quizBtn?.setAttribute('aria-pressed', 'true');
  $('quizKicker').textContent = t('quiz.open');
  $('quizScore').textContent = '';
  $('quizSetup').hidden = false;
  $('quizPlay').hidden = true;
  renderQuizSetup();
  $('quizSetup').querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true });
}

function renderQuizSetup() {
  const qz = state.quiz;
  const eraLabel = {
    all: t('quiz.era.all'),
    ancient: t('quiz.era.ancient', { year: fmtGreg(500) }),
    middle: t('quiz.era.middle', { from: fmtGreg(500), to: fmtGreg(1500) }),
    modern: t('quiz.era.modern', { year: fmtGreg(1500) }),
    today: t('quiz.era.modern', { year: fmtGreg(1900) }),
  };
  const group = (el, values, current, label, onPick) => {
    el.replaceChildren(...values.map((v) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label(v);
      b.setAttribute('aria-pressed', String(v === current));
      b.addEventListener('click', () => onPick(v));
      return b;
    }));
  };
  group($('quizLevels'), ['easy', 'hard'], qz.level, (v) => t(`quiz.${v}`), (v) => { qz.level = v; renderQuizSetup(); });
  group($('quizEras'), Object.keys(QUIZ_ERAS), qz.era, (v) => eraLabel[v], (v) => { qz.era = v; renderQuizSetup(); });
  $('quizLevelHint').textContent = t(`quiz.${qz.level}Hint`);
  const best = readStore('atlas.quizBest', {})[bestKey(qz)];
  $('quizBest').textContent = best == null ? t('quiz.noBest') : t('quiz.best', { n: num(best), total: num(QUIZ_LEN) });
}

async function startQuiz() {
  const prefs = state.quiz?.setup ? { level: state.quiz.level, era: state.quiz.era } : quizPrefs();
  writeStore('atlas.quizPrefs', prefs);
  endTour();
  stopPlay();
  setCompare(null);
  closeCard({ history: false });
  // Three of the kinds from the layers (battles, monuments, old city names, discoveries) join each round.
  // "Since 1900" leans on the people and events of the last century, which the layers have few of.
  const extra = prefs.era === 'today'
    ? shuffle(['evfirst', 'evfirst', 'alive', 'alive', 'woman', 'battle', 'discfirst', 'litfirst']).slice(0, 4)
    : shuffle(['battle', 'monument', 'cityname', 'oldname', 'citywhere', 'citywhere', 'discfirst', 'discwhere', 'litfirst', 'litwhere', 'evfirst', 'alive', 'woman', 'woman']).slice(0, 3);
  const kinds = shuffle(['ruler', 'ruler', 'year', 'event', 'event', ...extra]).slice(0, QUIZ_LEN);
  state.quiz = { ...prefs, n: 0, score: 0, kinds, used: new Set(), q: null };
  document.body.classList.add('quizzing');
  document.body.classList.toggle('quiz-hard', prefs.level === 'hard');
  $('quiz').hidden = false;
  $('quizSetup').hidden = true;
  $('quizPlay').hidden = false;
  atlas.quizBtn?.setAttribute('aria-pressed', 'true');
  await askQuiz();
}

function endQuiz() {
  if (!state.quiz) return;
  const hadFocus = $('quiz').contains(document.activeElement);
  quizToken++;
  state.quiz = null;
  $('quiz').hidden = true;
  document.body.classList.remove('quizzing', 'quiz-ask', 'quiz-year', 'quiz-hard', 'quiz-cname', 'quiz-nomarks');
  atlas.setQuizMark(null);
  atlas.select(null);
  atlas.quizBtn?.setAttribute('aria-pressed', 'false');
  if (hadFocus) $(isPhone() ? 'dockTools' : 'menuBtn').focus({ preventScroll: true });
}

// The snapshots with states worth asking about (the oldest maps hold mostly cultures).
// The snapshots of the chosen era with states worth asking about (the oldest maps hold mostly
// cultures, so "all ages" starts at 500 BCE).
const inEra = (y) => { const [a, b] = QUIZ_ERAS[state.quiz.era]; return y >= a && y <= b; };
const quizSnaps = () => {
  const s = state.snapshots.filter((x) => inEra(x.year) && (state.quiz.era !== 'all' || x.year >= -500));
  return s.length >= 4 ? s : state.snapshots.filter((x) => x.year >= -500);
};
const hard = () => state.quiz.level === 'hard';
// How many years the chosen era spans (to space out "which came first" choices to fit it).
const eraWidth = () => { const [a, b] = QUIZ_ERAS[state.quiz.era]; return Math.min(b, MAX_YEAR) - Math.max(a, MIN_YEAR); };
const degDist = (a, b) => Math.hypot(a.lat - b.lat, (a.lng - b.lng) * Math.cos(((a.lat + b.lat) / 2) * Math.PI / 180));

async function makeRuler(token) {
  const snaps = quizSnaps();
  for (let tries = 0; tries < 6; tries++) {
    const snap = snaps[rand(snaps.length)];
    const gj = await fetchBorders(snap);
    if (token !== quizToken) return null;
    const best = new Map();
    for (const f of gj.features || []) {
      const name = f.properties?.NAME;
      if (!name || NOT_A_STATE.test(name) || (lang() !== 'en' && nameOf(name) === name)) continue;
      const spot = featureSpot(f);
      if (spot && spot.size > (best.get(name)?.size || 0)) best.set(name, { name, ...spot });
    }
    const big = [...best.values()].sort((a, b) => b.size - a.size).slice(0, hard() ? 30 : 24);
    const fresh = big.slice(0, hard() ? 24 : 10).filter((c) => !state.quiz.used.has(c.name));
    if (big.length < 6 || !fresh.length) continue;
    const answer = fresh[rand(fresh.length)];
    const rest = big.filter((c) => c.name !== answer.name);
    // Hard: the three nearest states. Easy: states far from it.
    const far = rest.filter((c) => degDist(c.anchor, answer.anchor) > 25);
    const others = hard()
      ? rest.sort((a, b) => degDist(a.anchor, answer.anchor) - degDist(b.anchor, answer.anchor)).slice(0, 3)
      : shuffle(far.length >= 3 ? far : rest).slice(0, 3);
    state.quiz.used.add(answer.name);
    return {
      kind: 'ruler', year: snap.year, answer: answer.name, spot: answer.anchor,
      text: t('quiz.q.ruler', { year: yearLabel(snap.year) }),
      options: shuffle([answer, ...others]).map((c) => ({ value: c.name, label: nameOf(c.name) })),
    };
  }
  return null;
}

function makeYear() {
  const snaps = quizSnaps();
  const pool = snaps.filter((s) => !state.quiz.used.has(s.year));
  const i = snaps.indexOf(pool[rand(pool.length)] || snaps[rand(snaps.length)]);
  const answer = snaps[i].year;
  // Hard: the maps just before and after. Easy: maps further away.
  const span = (k) => Math.abs(k - i);
  let near = snaps.filter((s, k) => k !== i && (hard() ? span(k) <= 3 : span(k) >= 3 && span(k) <= 12)).map((s) => s.year);
  if (near.length < 3) near = snaps.filter((s, k) => k !== i).map((s) => s.year);
  const others = shuffle(near).slice(0, 3);
  state.quiz.used.add(answer);
  return {
    kind: 'year', year: answer, answer: String(answer), text: t('quiz.q.year'),
    options: [answer, ...others].sort((a, b) => a - b).map((y) => ({ value: String(y), label: yearLabel(y) })),
  };
}

function makeEvent() {
  const all = state.items.filter((it) => it.type === 'event' && it.start >= -1500 && !state.quiz.used.has(it.id));
  const pool = all.filter((it) => inEra(it.start)).length ? all.filter((it) => inEra(it.start)) : all;
  const item = pool[rand(pool.length)];
  if (!item) return null;
  state.quiz.used.add(item.id);
  const years = new Set([item.start]);
  const steps = hard() ? [-60, -40, -25, -12, -6, 6, 12, 25, 40, 60] : [-400, -250, -150, -90, -50, 50, 90, 150, 250, 400];
  for (const d of shuffle(steps)) {
    const y = item.start + d;
    if (years.size < 4 && y >= MIN_YEAR && y <= 2024 && y !== 0) years.add(y);
  }
  return {
    kind: 'event', year: item.start, answer: String(item.start), item,
    text: t('quiz.q.event', { name: pick(item.name) }),
    options: [...years].sort((a, b) => a - b).map((y) => ({ value: String(y), label: yearLabel(y) })),
  };
}

/** Which of four events came first (hard: all within about forty years of each other). */
function makeEvFirst() {
  const all = inEraOr(state.items.filter((it) => it.type === 'event' && it.start >= -1500), (it) => it.start);
  const pool = all.filter((it) => !state.quiz.used.has(`e:${it.id}`));
  for (let tries = 0; tries < 20; tries++) {
    const a = pool[rand(pool.length)];
    if (!a) return null;
    const span = hard() ? 40 : 400;
    const gap = hard() ? 3 : Math.min(20, eraWidth() / 8);
    const four = [a];
    for (const it of shuffle(all.filter((x) => x !== a && Math.abs(x.start - a.start) <= span))) {
      if (four.length < 4 && four.every((x) => Math.abs(x.start - it.start) >= gap && pick(x.name) !== pick(it.name))) four.push(it);
    }
    if (four.length < 4) continue;
    const first = four.reduce((x, z) => (z.start < x.start ? z : x));
    state.quiz.used.add(`e:${a.id}`);
    return {
      kind: 'evfirst', year: first.start, answer: first.id, item: first,
      text: t('quiz.q.evfirst'),
      options: shuffle(four).map((it) => ({ value: it.id, label: pick(it.name) })),
    };
  }
  return null;
}

/** Which of four people was alive in a year (hard: the others lived just before or after). */
function makeAlive() {
  const people = state.items.filter((it) => it.type === 'person' && it.start >= -1500);
  const lives = (p, y) => y >= p.start && y <= lifeEnd(p);
  for (let tries = 0; tries < 20; tries++) {
    const [ea, eb] = QUIZ_ERAS[state.quiz.era];
    const span = (x) => [Math.max(x.start + 20, ea), Math.min(lifeEnd(x), MAX_YEAR, eb)];
    const free = people.filter((x) => !state.quiz.used.has(`a:${x.id}`) && lifeEnd(x) - x.start >= 25);
    const inside = free.filter((x) => span(x)[0] <= span(x)[1]);
    const pool = inside.length ? inside : free;
    const p = pool[rand(pool.length)];
    if (!p) return null;
    const [from, to] = inside.length ? span(p) : [p.start + 20, Math.min(lifeEnd(p), MAX_YEAR)];
    const year = from + rand(Math.max(1, to - from + 1));
    // Not alive then, and not one whose life overlaps the right one's by much (so the year decides it).
    const out = people.filter((x) => x !== p && !lives(x, year) && pick(x.name) !== pick(p.name));
    const gapOf = (x) => (x.start > year ? x.start - year : year - lifeEnd(x));
    const others = hard() ? out.filter((x) => gapOf(x) >= 3 && gapOf(x) <= 80) : out.filter((x) => gapOf(x) >= 60);
    const three = shuffle(others).slice(0, 3);
    if (three.length < 3) continue;
    state.quiz.used.add(`a:${p.id}`);
    return {
      kind: 'alive', year, answer: p.id, item: p, at: year,
      text: t('quiz.q.alive', { year: yearLabel(year) }),
      options: shuffle([p, ...three]).map((x) => ({ value: x.id, label: pick(x.name) })),
    };
  }
  return null;
}

/** Who a woman of the atlas is, from her card's description (hard: the other three lived within three centuries of her). */
async function makeWoman() {
  await loadDesc(lang()).catch(() => {});
  const women = state.items.filter((it) => it.woman && it.start >= -3000);
  const pool = inEraOr(women, (it) => it.start).filter((it) => !state.quiz.used.has(`w:${it.id}`) && pick(it.desc));
  const w = pool[rand(pool.length)];
  if (!w) return null;
  const near = women.filter((x) => x !== w && pick(x.name) !== pick(w.name) && (!hard() || Math.abs(x.start - w.start) <= 300));
  const three = shuffle(near).slice(0, 3);
  if (three.length < 3) return null;
  state.quiz.used.add(`w:${w.id}`);
  // A description may name her ("Zubaidah's spring"): hide the words of her name in it.
  const words = pick(w.name).split(/[\s()]+/).filter((x) => x.length >= 4);
  let desc = pick(w.desc);
  for (const x of words) desc = desc.split(x).join('…');
  return {
    kind: 'woman', year: w.start, answer: w.id, item: w, at: Math.min(lifeEnd(w), w.start + 30, MAX_YEAR),
    text: t('quiz.q.woman', { desc: localDigits(desc) }),
    options: shuffle([w, ...three]).map((x) => ({ value: x.id, label: pick(x.name) })),
  };
}

const inEraOr = (list, year) => (list.filter((x) => inEra(year(x))).length >= 3 ? list.filter((x) => inEra(year(x))) : list);

/** Who won a battle: its winner and three other states (easy: from far off; hard: of its time). */
function makeBattle() {
  const parties = state.battleParties || {};
  const all = state.places.battles.filter((b) => b.winner != null && b.start >= MIN_YEAR && !state.quiz.used.has(`b:${b.id}`));
  const pool = inEraOr(all, (b) => b.start);
  const b = pool[rand(pool.length)];
  if (!b) return null;
  state.quiz.used.add(`b:${b.id}`);
  const win = b.sides[b.winner];
  const lose = b.sides[1 - b.winner];
  const label = (keys) => keys.map((k) => pick(parties[k] || { en: k })).join(t('battle.and'));
  // Other battles' sides: hard takes those nearest in time, easy any.
  // (none that shares a party with this battle: "Castile" beside "Castile, Aragon and Navarre")
  const mine = new Set(b.sides.flat());
  const others = state.places.battles.filter((x) => x !== b).flatMap((x) => x.sides.map((sd) => ({ keys: sd, gap: Math.abs(x.start - b.start) })))
    .filter((o) => !o.keys.some((k) => mine.has(k)));
  const seen = new Set([label(win), label(lose)]);
  const picks = [{ value: 'w', label: label(win) }, { value: 'l', label: label(lose) }];
  const order = hard() ? others.sort((x, z) => x.gap - z.gap) : shuffle(others);
  for (const o of order) {
    const l = label(o.keys);
    if (picks.length >= 4) break;
    if (!seen.has(l)) { seen.add(l); picks.push({ value: `o${picks.length}`, label: l }); }
  }
  return {
    kind: 'battle', year: b.start, answer: 'w', place: b, placeKind: 'battle',
    text: t('quiz.q.battle', { name: pick(b.name), year: yearLabel(b.start) }),
    options: shuffle(picks),
  };
}

/**
 * Near which city a place is: the city nearest it and three others (hard: the next nearest).
 * A monument, or a discovery (where it was made).
 */
function makeWhere(list, placeKind, textKey) {
  const cities = state.places.cities;
  const near = (m) => cities.map((c) => ({ c, d: degDist(c, m) })).sort((a, z) => a.d - z.d);
  // Not one whose name already says its city (the Alhambra yes, "the Mosque of Kairouan" no).
  const says = (m, c) => pick(m.name).includes(pick(c.name)) || pick(m.name).includes(cityName(c, 2024)) || pick(m.name).includes(cityName(c, m.start));
  const key = (m) => `${placeKind}:${m.id}`;
  const all = list.filter((m) => !state.quiz.used.has(key(m)) && near(m)[0].d < 3 && !says(m, near(m)[0].c));
  const pool = inEraOr(all, (x) => x.start);
  const m = pool[rand(pool.length)];
  if (!m) return null;
  state.quiz.used.add(key(m));
  const [best, ...rest] = near(m);
  const others = hard() ? rest.filter((x) => x.d > best.d + 1.5).slice(0, 3) : shuffle(rest.filter((x) => x.d > 15)).slice(0, 3);
  const year = Math.max(m.start, MIN_YEAR);
  return {
    kind: placeKind, year, answer: best.c.id, place: m, placeKind,
    text: t(textKey, { name: pick(m.name), year: yearLabel(m.start) }),
    options: shuffle([best, ...others]).map((x) => ({ value: x.c.id, label: cityName(x.c, year) })),
  };
}
const makeMonument = () => makeWhere(state.places.monuments, 'monument', 'quiz.q.monument');
const makeDiscWhere = () => makeWhere(state.places.discoveries.filter((d) => !d.lit), 'discovery', 'quiz.q.discwhere');
const makeLitWhere = () => makeWhere(state.places.discoveries.filter((d) => d.lit), 'discovery', 'quiz.q.litwhere');

/** Which of four discoveries came first (hard: all within about two centuries of each other). */
function makeDiscFirst(lit = false) {
  // All four from the chosen era where it has enough (not Gitanjali beside Attar in "Since 1900").
  const all = inEraOr(state.places.discoveries.filter((d) => !d.lit === !lit && d.start != null), (d) => d.start);
  const pool = all.filter((d) => !state.quiz.used.has(`f:${d.id}`));
  for (let tries = 0; tries < 20; tries++) {
    const a = pool[rand(pool.length)];
    if (!a) return null;
    const span = hard() ? 200 : 1500;
    const gap = hard() ? Math.min(15, eraWidth() / 25) : Math.min(80, eraWidth() / 8);
    const near = shuffle(all.filter((d) => d !== a && Math.abs(d.start - a.start) <= span));
    const four = [a];
    for (const d of near) if (four.length < 4 && four.every((x) => Math.abs(x.start - d.start) >= gap)) four.push(d);
    if (four.length < 4) continue;
    const first = four.reduce((x, z) => (z.start < x.start ? z : x));
    state.quiz.used.add(`f:${a.id}`);
    const ev = first.event && state.items.find((it) => it.id === first.event);
    return {
      kind: lit ? 'litfirst' : 'discfirst', year: first.start, answer: first.id, reveal: { place: first, placeKind: 'discovery', ev },
      text: t(lit ? 'quiz.q.litfirst' : 'quiz.q.discfirst'),
      options: shuffle(four).map((d) => ({ value: d.id, label: pick(d.name) })),
    };
  }
  return null;
}

/** A city's name in a year: its name then, and its other names or other cities' names then. */
function makeCityName() {
  const named = state.places.cities.filter((c) => c.names?.length && !state.quiz.used.has(`c:${c.id}`));
  const spans = named.flatMap((c) => c.names.map((e) => {
    const end = e.end ?? 2024;
    return { c, e, year: Math.round(e.start + (end - e.start) * (0.25 + Math.random() * 0.5)) };
  })).filter((x) => !pick(x.e.name).includes(pick(x.c.name)) && !pick(x.c.name).includes(pick(x.e.name)));
  const pool = inEraOr(spans, (x) => x.year);
  const q = pool[rand(pool.length)];
  if (!q) return null;
  state.quiz.used.add(`c:${q.c.id}`);
  const right = pick(q.e.name);
  const seen = new Set([right, pick(q.c.name)]);
  const picks = [{ value: 'r', label: right }];
  const own = q.c.names.map((e) => pick(e.name));
  const theirs = shuffle(state.places.cities.filter((c) => c !== q.c && c.start <= q.year)).map((c) => cityName(c, q.year));
  for (const l of hard() ? [...shuffle(own), ...theirs] : [...theirs]) {
    if (picks.length >= 4) break;
    if (!seen.has(l)) { seen.add(l); picks.push({ value: `o${picks.length}`, label: l }); }
  }
  return {
    kind: 'cityname', year: q.year, answer: 'r', place: q.c, placeKind: 'city',
    text: t('quiz.q.cityname', { name: pick(q.c.name), year: yearLabel(q.year) }),
    options: shuffle(picks),
  };
}

/** Other cities to choose from: far ones (easy) or the nearest ones (hard), alive in year y. */
function otherCities(c, y, n = 3) {
  const alive = state.places.cities.filter((x) => x !== c && x.start <= y && (x.end == null || x.end >= y));
  if (hard()) return alive.map((x) => ({ x, d: degDist(x, c) })).filter((o) => o.d > 0.6).sort((a, b) => a.d - b.d).slice(0, n).map((o) => o.x);
  return shuffle(alive.filter((x) => degDist(x, c) > 12)).slice(0, n);
}

/** Which city had this old name: "Which city was called Byzantium in 300 BCE?" */
function makeOldName() {
  const spans = state.places.cities.filter((c) => c.names?.length && !state.quiz.used.has(`c:${c.id}`)).flatMap((c) => c.names.map((e) => {
    const end = e.end ?? 2024;
    return { c, e, year: Math.round(e.start + (end - e.start) * (0.25 + Math.random() * 0.5)) };
  })).filter((x) => !pick(x.e.name).includes(pick(x.c.name)) && !pick(x.c.name).includes(pick(x.e.name)));
  // only years with enough other cities to choose from
  const pool = inEraOr(spans.filter((x) => otherCities(x.c, x.year).length === 3), (x) => x.year);
  const q = pool[rand(pool.length)];
  if (!q) return null;
  state.quiz.used.add(`c:${q.c.id}`);
  // the choices by today's names (a city gone today by its last name)
  const now = (c) => cityName(c, c.end ?? 2024);
  const picks = [q.c, ...otherCities(q.c, q.year)].map((c) => ({ value: c.id, label: now(c) }));
  return {
    kind: 'oldname', year: Math.max(q.year, MIN_YEAR), answer: q.c.id, place: q.c, placeKind: 'city',
    text: t('quiz.q.oldname', { name: pick(q.e.name), year: yearLabel(q.year) }),
    options: shuffle(picks),
  };
}

/** Which city is the one marked on the map (its name hidden), by its name in that year. */
function makeCityWhere() {
  const all = state.places.cities.filter((c) => !state.quiz.used.has(`c:${c.id}`) && c.lat != null);
  // a year the city stood in, inside the round's era where it can be
  const withYear = all.map((c) => {
    const a = Math.max(c.start, MIN_YEAR, -2500); const b = Math.min(c.end ?? 2024, 2024);
    return { c, year: Math.round(a + (b - a) * Math.random()) };
  }).filter((x) => x.year >= x.c.start && otherCities(x.c, x.year).length === 3);
  const pool = inEraOr(withYear, (x) => x.year);
  const q = pool[rand(pool.length)];
  if (!q) return null;
  state.quiz.used.add(`c:${q.c.id}`);
  const picks = [q.c, ...otherCities(q.c, q.year)].map((c) => ({ value: c.id, label: cityName(c, q.year) }));
  return {
    kind: 'citywhere', year: q.year, answer: q.c.id, place: q.c, placeKind: 'city',
    text: t('quiz.q.citywhere', { year: yearLabel(q.year) }),
    options: shuffle(picks),
  };
}

async function askQuiz() {
  const qz = state.quiz;
  if (!qz) return;
  const token = ++quizToken;
  closeCard({ history: false });
  atlas.select(null);
  atlas.setQuizMark(null);
  const kind = qz.kinds[qz.n];
  const make = { year: makeYear, battle: makeBattle, monument: makeMonument, cityname: makeCityName, oldname: makeOldName, citywhere: makeCityWhere, discfirst: () => makeDiscFirst(), discwhere: makeDiscWhere, litfirst: () => makeDiscFirst(true), litwhere: makeLitWhere, evfirst: makeEvFirst, alive: makeAlive, woman: makeWoman }[kind] || makeEvent;
  let q = kind === 'ruler' ? await makeRuler(token) : await make();
  if (token !== quizToken) return;
  q ??= makeEvent() || makeYear();
  qz.q = q;
  document.body.classList.toggle('quiz-ask', q.kind !== 'event');
  document.body.classList.toggle('quiz-year', q.kind === 'year');
  // People's and events' markers would give "which came first", "who was alive" and "who is she" away.
  document.body.classList.toggle('quiz-nomarks', ['evfirst', 'alive', 'woman'].includes(q.kind));
  if (globe?.on) globe.draw();
  $('quizKicker').textContent = t('quiz.kicker', { n: num(qz.n + 1), total: num(QUIZ_LEN) });
  $('quizScore').textContent = t('quiz.score', { n: num(qz.score) });
  $('quizQ').textContent = q.text;
  $('quizFeedback').textContent = '';
  $('quizNext').hidden = true;
  $('quizSettings').hidden = true;
  $('quizOptions').hidden = false;
  $('quizOptions').replaceChildren(...q.options.map((o, i) => {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.value = o.value;
    const key = document.createElement('span');
    key.className = 'quiz-key';
    key.textContent = num(i + 1);
    key.setAttribute('aria-hidden', 'true');
    b.append(key, document.createTextNode(o.label));
    b.addEventListener('click', () => answerQuiz(o.value));
    li.append(b);
    return li;
  }));
  $('quizQ').focus({ preventScroll: true });
  if (q.place) {
    // The place is named in the question: show where it is, with its marker's name hidden.
    if (q.year !== timeline.year) timeline.setYear(q.year, 'quiz');
    document.body.classList.toggle('quiz-ask', q.kind !== 'battle');
    document.body.classList.toggle('quiz-cname', ['cityname', 'oldname', 'citywhere'].includes(q.kind));
    atlas.setQuizMark([q.place.lat, q.place.lng]);
    atlas.map.flyTo([q.place.lat, q.place.lng], q.kind === 'battle' ? 5 : 6, { duration: 0.8, animate: !reducedMotion() });
    if (q.placeKind === 'discovery') atlas.showPoints(discLayer(q.place));
    return;
  }
  if (q.kind === 'ruler' || q.kind === 'year') {
    if (q.year !== timeline.year) timeline.setYear(q.year, 'quiz');
    await state.bordersReady;
    if (token !== quizToken) return;
  }
  if (q.kind === 'ruler') {
    atlas.setQuizMark(q.spot);
    atlas.map.flyTo(q.spot, 4, { duration: 0.8, animate: !reducedMotion() });
  } else if (q.kind === 'year') {
    atlas.map.flyTo([34, 42], 3, { duration: 0.8, animate: !reducedMotion() });
  }
}

function answerQuiz(value) {
  const qz = state.quiz;
  const q = qz?.q;
  if (!q || q.done || qz.setup) return;
  q.done = true;
  const right = value === q.answer;
  if (right) qz.score++;
  const answerLabel = q.options.find((o) => o.value === q.answer)?.label || '';
  $('quizOptions').querySelectorAll('button').forEach((b) => {
    b.disabled = true;
    if (b.dataset.value === q.answer) b.classList.add('is-right');
    else if (b.dataset.value === value) b.classList.add('is-wrong');
  });
  $('quizFeedback').textContent = right ? t('quiz.right') : t('quiz.wrong', { answer: answerLabel });
  $('quizFeedback').className = `quiz-feedback ${right ? 'is-right' : 'is-wrong'}`;
  $('quizScore').textContent = t('quiz.score', { n: num(qz.score) });
  document.body.classList.remove('quiz-ask', 'quiz-year', 'quiz-cname', 'quiz-nomarks');
  if (globe?.on) globe.draw();
  // Show the answer on the map.
  if (q.kind === 'ruler') atlas.selectByName(q.answer, { fly: false });
  if (q.reveal) {
    // "Which came first": show the first, on the map and in its card.
    const { place, ev } = q.reveal;
    atlas.showPoints(discLayer(place));
    timeline.setYear(place.start, 'quiz');
    if (wideScreen()) { if (ev) openItem(ev, { history: false }); else openPlace(place, 'discovery', { history: false }); }
    atlas.reveal([place.lat, place.lng]);
  }
  if (q.place) {
    atlas.setQuizMark(null);
    if (wideScreen()) {
      const ev = q.place.event && state.items.find((it) => it.id === q.place.event);
      if (ev) openItem(ev, { history: false });
      else openPlace(q.place, q.placeKind, { history: false });
    }
  }
  if (q.item) {
    // An event's year, or for "who was alive" the year asked about.
    timeline.setYear(q.at ?? q.item.start, 'quiz');
    if (wideScreen()) openItem(q.item, { history: false });
    atlas.reveal([q.item.lat, q.item.lng]);
  }
  const last = qz.n + 1 >= QUIZ_LEN;
  $('quizNext').textContent = t(last ? 'quiz.finish' : 'quiz.next');
  $('quizNext').hidden = false;
  $('quizNext').focus({ preventScroll: true });
}

function nextQuiz() {
  const qz = state.quiz;
  if (!qz?.q?.done) return;
  if (qz.q.kind === 'event' || qz.q.place || qz.q.reveal) closeCard({ history: false });
  if (qz.n + 1 < QUIZ_LEN) { qz.n++; askQuiz().catch(console.error); return; }
  // The end: the score (and whether it is a new best), and a way to play again.
  quizToken++;
  qz.q = null;
  const bests = readStore('atlas.quizBest', {});
  const isBest = qz.score > (bests[bestKey(qz)] ?? -1);
  if (isBest) { bests[bestKey(qz)] = qz.score; writeStore('atlas.quizBest', bests); }
  atlas.setQuizMark(null);
  atlas.select(null);
  $('quizKicker').textContent = t('quiz.open');
  $('quizScore').textContent = '';
  $('quizQ').textContent = t('quiz.done', { n: num(qz.score), total: num(QUIZ_LEN) });
  $('quizOptions').hidden = true;
  $('quizFeedback').textContent = isBest && qz.score > 0 ? t('quiz.newBest') : '';
  $('quizFeedback').className = 'quiz-feedback is-right';
  $('quizSettings').hidden = false;
  $('quizNext').textContent = t('quiz.again');
  $('quizNext').hidden = false;
  $('quizNext').dataset.again = '1';
  $('quizQ').focus({ preventScroll: true });
}

function bindQuiz() {
  $('quizClose').addEventListener('click', () => endQuiz());
  $('quizStart').addEventListener('click', () => startQuiz().catch(console.error));
  $('quizSettings').addEventListener('click', () => openQuiz());
  $('quizNext').addEventListener('click', () => {
    if ($('quizNext').dataset.again) { delete $('quizNext').dataset.again; startQuiz().catch(console.error); return; }
    nextQuiz();
  });
  $('quiz').addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); endQuiz(); return; }
    const q = state.quiz?.q;
    const n = parseNum(e.key);
    if (q && !q.done && n >= 1 && n <= q.options.length) { e.preventDefault(); answerQuiz(q.options[n - 1].value); }
  });
}

// ------------------------------------------------------------------ search & legend

// the next frame, or a moment later in a page in the background (which gets no frames)
const nextFrame = () => new Promise((r) => { requestAnimationFrame(() => r()); setTimeout(r, 120); });

// A year typed in search: "1453", "-500", "500 BC", "857 هـ", "١٤٥٣", "MÖ 500"... in any of the
// languages. A bare number is read as Gregorian and, when it can be one, also as a year of
// the other calendars shown; a marked year ("857 AH", "1404 SH") is always understood.
const ERA_MARKS = {
  bce: ['bc', 'bce', 'قم', 'پم', 'avjc', 'ac', 'vchr', 'mö', 'mo', 'sm', 'донэ', 'дон'],
  ce: ['ad', 'ce', 'م', 'ء', 'میلادی', 'aprjc', 'apjc', 'dc', 'nchr', 'ms', 'm', 'нэ'],
  bh: ['bh', 'قه', 'قهـ', 'قھ', 'په', 'avh', 'hö', 'ho', 'vh', 'sh', 'дох'],
  ah: ['ah', 'h', 'هـ', 'ه', 'ھ', 'هق', 'هجري', 'هجرية', 'nh', 'гх', 'х'],
};
function parseYearQuery(raw) {
  const s = String(raw).trim().replace(/[٠-٩۰-۹]/g, (d) => String(parseNum(d)));
  const m = s.match(/^(?<pre>[^\d-]*?)\s*(?<neg>-)?\s*(?<n>\d{1,4})\s*(?<post>[^\d]*)$/u);
  if (!m) return [];
  // the era marker, written before or after the number, without dots, spaces or joiners
  const mark = `${m.groups.pre}${m.groups.post}`.toLowerCase().replace(/[\s.\u200c\u200d'’-]/g, '');
  const n = Number(m.groups.n);
  if (!n) return [];
  const greg = (y) => (y >= -3000 && y <= 2026 ? { year: y, label: calText(fmtGreg(y), inCals(y), WIDE) } : null);
  const hijri = (h) => {
    const y = gregOfHijriYear(h);
    return y >= -3000 && y <= 2026 ? { year: y, label: `${fmtHijri(h)}  ·  ${fmtGreg(y)}` } : null;
  };
  const other = (id, k) => {
    const y = gregOfCalYear(id, k);
    return y >= -3000 && y <= 2026 ? { year: y, label: `${num(k)} ${t(`era.${id}`)}  ·  ${fmtGreg(y)}` } : null;
  };
  // the current language's own markers too ("v. Chr.", "до н. э."...)
  const own = (k) => t(k).toLowerCase().replace(/[\s.\u200c\u200d'’-]/g, '');
  // the reader's own language decides first: Spanish "a. H." is before the Hijra, English "AH" after
  const KEYS = { bce: 'era.greg.before', ce: 'era.greg.after', bh: 'era.hijri.before', ah: 'era.hijri.after' };
  const ownKind = Object.keys(KEYS).find((k) => mark === own(KEYS[k]));
  const marked = ownKind || !mark ? null : Object.keys(CALENDARS).find((id) => id !== 'hijri' && mark === own(`era.${id}`));
  const kind = ownKind || (marked ? null : Object.keys(KEYS).find((k) => ERA_MARKS[k].includes(mark)));
  const neg = Boolean(m.groups.neg);
  let out;
  if (!mark) out = neg ? [greg(-n)] : [greg(n), ...state.cals.map((id) => (id === 'hijri' ? hijri(n) : other(id, n)))];
  else if (marked) out = neg ? [] : [other(marked, n)];
  else if (kind === 'bh') out = [hijri(1 - n)];
  else if (kind === 'ah') out = [hijri(neg ? 1 - n : n)];
  else if (kind === 'bce') out = [greg(-n)];
  else if (kind === 'ce') out = [greg(neg ? -n : n)];
  else return [];
  return out.filter(Boolean);
}

// A day typed in search: "29 May 1453", "1453-05-29", "29/5/1453", "٢٩ أيار ١٤٥٣", "15 Ramadan 1400",
// "15 رمضان 1400 هـ", "29 мая 1453 г."... Month names come from the browser (in English, Arabic and
// the reader's language) plus the common Arabic and Latin spellings. A day before 15 October 1582 is
// read as Julian, like the atlas's own days; a Hijri day is fitted to the Umm al-Qura calendar.
const normWord = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
  .replace(/[أإآٱ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/ـ/g, '')
  .replace(/[^\p{L}\p{N}]/gu, '');
const MONTH_EXTRA = {
  greg: [
    ['كانون الثاني', 'jan', 'janv'], ['شباط', 'feb', 'fev'], ['آذار', 'mar'], ['نيسان', 'إبريل', 'apr', 'avr'], ['أيار', 'may'],
    ['حزيران', 'يونيه', 'jun', 'juin'], ['تموز', 'يوليه', 'jul', 'juil'], ['آب', 'aug', 'aout'], ['أيلول', 'sep', 'sept'],
    ['تشرين الأول', 'oct'], ['تشرين الثاني', 'nov'], ['كانون الأول', 'dec'],
  ],
  hijri: [
    ['muharram', 'moharram', 'muharrem', 'محرم'], ['safar', 'sefer', 'صفر'],
    ['rabi al-awwal', 'rabi ul-awwal', 'rabi i', 'rabiulevvel', 'ربيع الأول', 'ربيع أول'],
    ['rabi al-thani', 'rabi al-akhir', 'rabi ul-akhir', 'rabi ii', 'rabiulahir', 'ربيع الثاني', 'ربيع الآخر', 'ربيع ثاني'],
    ['jumada al-ula', 'jumada al-awwal', 'jumada i', 'cemaziyelevvel', 'جمادى الأولى', 'جمادى الأول', 'جمادى أولى'],
    ['jumada al-akhirah', 'jumada al-thani', 'jumada ii', 'cemaziyelahir', 'جمادى الآخرة', 'جمادى الثانية', 'جمادى الثاني', 'جمادى آخرة'],
    ['rajab', 'recep', 'رجب'], ['shaban', 'shaaban', 'sha\'ban', 'saban', 'شعبان'], ['ramadan', 'ramazan', 'ramadhan', 'رمضان'],
    ['shawwal', 'sevval', 'chawwal', 'شوال'], ['dhu al-qadah', 'dhul qadah', 'dhu al-qidah', 'zilkade', 'ذو القعدة', 'ذي القعدة'],
    ['dhu al-hijjah', 'dhul hijjah', 'zilhicce', 'ذو الحجة', 'ذي الحجة'],
  ],
};
let monthTable = null; // [[normalized name, 'greg' | 'hijri', month 1-12]], longest first
function monthNames() {
  if (monthTable?.lang === lang()) return monthTable.list;
  const seen = new Map();
  const add = (name, cal, m) => { const k = normWord(name); if (k.length >= 2 && !seen.has(k)) seen.set(k, [k, cal, m]); };
  for (const loc of new Set(['en', 'ar', lang()])) {
    for (let m = 1; m <= 12; m++) {
      for (const opts of [{ month: 'long' }, { month: 'short' }, { day: 'numeric', month: 'long' }]) {
        try {
          const parts = new Intl.DateTimeFormat(loc, { ...opts, timeZone: 'UTC' }).formatToParts(Date.UTC(2001, m - 1, 15));
          add(parts.find((p) => p.type === 'month').value, 'greg', m);
        } catch { /* */ }
      }
      try { // a day in each Hijri month of 1420 AH
        const d = new Date(Date.UTC(1999, 3, 17 + Math.round((m - 1) * 29.53) + 12));
        const parts = new Intl.DateTimeFormat(`${loc}-u-ca-islamic-umalqura`, { month: 'long', timeZone: 'UTC' }).formatToParts(d);
        add(parts.find((p) => p.type === 'month').value, 'hijri', hijriParts(d).m);
      } catch { /* */ }
    }
  }
  for (const cal of ['greg', 'hijri']) MONTH_EXTRA[cal].forEach((names, i) => names.forEach((n) => add(n, cal, i + 1)));
  const list = [...seen.values()].sort((a, b) => b[0].length - a[0].length);
  monthTable = { lang: lang(), list };
  return list;
}
/** The Umm al-Qura date of a day: { y, m, d }. */
function hijriParts(date) {
  const parts = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura-nu-latn', { year: 'numeric', month: 'numeric', day: 'numeric', timeZone: 'UTC' }).formatToParts(date);
  const v = (k) => parseInt(parts.find((p) => p.type === k)?.value, 10);
  return { y: v('year'), m: v('month'), d: v('day') };
}
/** A Julian Day number as a day of the atlas's calendar: Julian before 15 Oct 1582, Gregorian after. */
function jdToDay(jd) {
  let c; let dd;
  if (jd < 2299161) { c = jd + 32082; dd = 0; } else {
    const a = jd + 32044; const b = Math.floor((4 * a + 3) / 146097);
    c = a - Math.floor(146097 * b / 4); dd = 100 * b;
  }
  const d = Math.floor((4 * c + 3) / 1461); const e = c - Math.floor(1461 * d / 4); const m = Math.floor((5 * e + 2) / 153);
  const day = e - Math.floor((153 * m + 2) / 5) + 1; const month = m + 3 - 12 * Math.floor(m / 10);
  const astro = dd + d - 4800 + Math.floor(m / 10);
  return { y: astro <= 0 ? astro - 1 : astro, m: month, d: day };
}
const DATE_FILLER = /(^|\s)(de|del|of|the|le|am|den|г|года|yılı|yili|tarihinde|سنة|عام|من)(?=\s|$)/giu;
function parseDateQuery(raw) {
  const s = String(raw).trim().replace(/[٠-٩۰-۹]/g, (d) => String(parseNum(d))).replace(/(\d)(st|nd|rd|th|er|e|\.)(?=\s)/giu, '$1');
  let y; let m; let d; let cal = 'greg'; let mark = '';
  const iso = s.match(/^(-?\d{1,4})-(\d{1,2})-(\d{1,2})$/);
  const nums = s.match(/^(\d{1,2})[/.](\d{1,2})[/.](-?\d{1,4})\s*(\D*)$/u);
  if (iso) { y = Number(iso[1]); m = Number(iso[2]); d = Number(iso[3]); if (y <= 0) y -= 1; } else if (nums) {
    [d, m, y] = [Number(nums[1]), Number(nums[2]), Number(nums[3])];
    if (m > 12 && d <= 12) [d, m] = [m, d];
    mark = normWord(nums[4]);
  } else {
    const found = s.match(/\d{1,4}/g);
    if (!found || found.length !== 2) return [];
    let a = Number(found[0]); let b = Number(found[1]);
    if (a > 31) [a, b] = [b, a];
    if (a < 1 || a > 31) return [];
    d = a; y = b;
    const rest = normWord(s.replace(/-?\d{1,4}/g, ' ').replace(DATE_FILLER, ' ').replace(DATE_FILLER, ' '));
    const hit = monthNames().find(([k]) => rest.startsWith(k) || rest.endsWith(k));
    if (!hit) return [];
    [, cal, m] = hit;
    mark = rest.startsWith(hit[0]) ? rest.slice(hit[0].length) : rest.slice(0, rest.length - hit[0].length);
  }
  if (!y || m < 1 || m > 12 || d < 1 || d > 31) return [];
  const own = (k) => normWord(t(k));
  const KEYS = { bce: 'era.greg.before', ce: 'era.greg.after', bh: 'era.hijri.before', ah: 'era.hijri.after' };
  const kind = mark ? (Object.keys(KEYS).find((k) => mark === own(KEYS[k])) || Object.keys(KEYS).find((k) => ERA_MARKS[k].map(normWord).includes(mark))) : null;
  if (mark && !kind) return [];
  let day;
  if (cal === 'hijri' || kind === 'ah' || kind === 'bh') {
    if (cal !== 'hijri' && !nums) return []; // "29 May 1453 AH" is no date
    if (kind === 'bh' || kind === 'bce' || y > 1500) return [];
    // the tabular Hijri day, then fitted to the Umm al-Qura calendar
    const base = Math.floor((11 * y + 3) / 30) + 354 * y + 30 * m - Math.floor((m - 1) / 2) + d + 1948440 - 385;
    let jd = null;
    for (const k of [0, -1, 1, -2, 2]) {
      const h = hijriParts(new Date((base + k - 2440588) * 86400000));
      if (h.y === y && h.m === m && h.d === d) { jd = base + k; break; }
    }
    if (jd == null) { if (d === 30) return []; jd = base; }
    day = jdToDay(jd);
  } else {
    if (kind === 'bce') y = -Math.abs(y);
    const back = jdToDay(dayToDate(y, m, d).jd);
    if (back.y !== y || back.m !== m || back.d !== d) return []; // 30 February, 10 October 1582...
    day = back;
  }
  if (day.y < -3000 || day.y > MAX_YEAR) return [];
  const key = `${String(day.m).padStart(2, '0')}-${String(day.d).padStart(2, '0')}`;
  return [{ kind: 'date', year: day.y, key, label: fmtDay(day.y, key) }];
}

async function pickResult(r) {
  if (r.kind === 'here') {
    const p = r.place;
    atlas.focusPlace(p, r.placeKind);
    globe?.flyTo(p.lat, p.lng);
    openHere({ lat: p.lat, lng: p.lng }, { km: 100 });
    return;
  }
  if (r.kind === 'year') {
    timeline.setYear(r.year, 'jump');
    return;
  }
  if (r.kind === 'date') {
    timeline.setYear(r.year, 'jump');
    state.dayPick = { y: r.year, key: r.key };
    setPanel(true);
    setPanelTab('day');
    return;
  }
  if (r.kind === 'place') {
    const p = r.place;
    showPlaceKind(r.placeKind, r.place);
    // Stay on the current year if the place exists then; otherwise go to its first year.
    // A journey is shown complete, at its last year.
    if (state.year < p.start || (p.end != null && state.year > p.end)) timeline.setYear(r.placeKind === 'journey' ? p.end : p.start, 'search');
    await nextFrame();
    openPlace(p, r.placeKind, { focus: true });
    atlas.focusPlace(p, r.placeKind);
    return;
  }
  if (r.kind === 'item') {
    const it = r.item;
    // A person is shown in mid-life; an event at its start.
    const y = it.type === 'person' ? Math.round((it.start + lifeEnd(it)) / 2) : it.start;
    if (!passes(it)) {
      state.filters[it.type] = true;
      state.cats.add(it.cat);
      if (!it.alive) state.filters.living = false;
      if (!it.woman) state.filters.women = false;
      syncFilterButtons();
    }
    timeline.setYear(y, 'search');
    await nextFrame(); await nextFrame(); // markers are placed on the next frame
    openItem(it, { focus: true });
    atlas.focus(it);
    return;
  }
  // A polity: stay on the current map if it is there, else go to the nearest map that has it.
  const cur = snapshotFor(state.year)?.year;
  const y = r.years.includes(cur) ? cur
    : r.years.reduce((a, b) => (Math.abs(b - state.year) < Math.abs(a - state.year) ? b : a));
  if (y !== cur) timeline.setYear(y, 'search');
  await state.bordersReady;
  const f = atlas.selectByName(r.name);
  if (f) openPolity(f, { focus: true });
}

/** A row of the map key: its symbol, its name, and whether it is shown; pressing it switches it. */
function keyRow({ sym, name, on, only = false, press }) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'key-row';
  b.innerHTML = '<span class="key-sym" aria-hidden="true"></span><span class="key-name"></span><span class="key-state" aria-hidden="true"></span>';
  b.firstChild.innerHTML = sym;
  b.children[1].textContent = name;
  b.dataset.only = only ? '1' : '';
  b.addEventListener('click', press);
  setKey(b, on);
  return b;
}

function setKey(b, on) {
  const only = b.dataset.only || ['women', 'living'].includes(b.dataset.filter);
  b.classList.toggle('is-on', on);
  b.setAttribute('aria-pressed', String(on));
  b.lastElementChild.textContent = t(only ? (on ? 'key.on' : 'key.off') : (on ? 'key.shown' : 'key.hidden'));
}

function renderLegend() {
  $('legendCats').replaceChildren(...Object.entries(CAT_GLYPH).map(([cat, glyph]) => {
    const b = keyRow({
      sym: `<span class="cg cat-${cat}">${glyph}</span>`, name: t(`cat.${cat}`), on: state.cats.has(cat),
      press: () => {
        if (state.cats.has(cat)) state.cats.delete(cat); else state.cats.add(cat);
        syncFilterButtons();
        renderItems();
        },
    });
    b.dataset.cat = cat;
    b.firstChild.firstChild.style.setProperty('--c', `var(--cat-${cat})`);
    return b;
  }));
  syncFilterButtons();
}

/** The map's other layers (battles, monuments, religions...), switched on and off in the menu. */
function renderLayerChips() {
  const sym = {
    battles: 'pt-battle', monuments: 'pt-monument', discoveries: 'pt-discovery', literature: 'pt-lit',
  };
  $('layerChips').replaceChildren(...Object.entries(atlas.overlays).map(([key, layer]) => {
    const b = keyRow({
      sym: sym[key] ? `<span class="pt ${sym[key]}"><span class="pt-icon">${atlas.layerIcons[key]}</span></span>` : `<span class="${key === 'modern' ? 'lk-modern' : 'key-rel'}"></span>`,
      name: t(`overlay.${key}`, { year: num(2011) }),
      on: atlas.map.hasLayer(layer),
      press: () => (atlas.map.hasLayer(layer) ? layer.remove() : layer.addTo(atlas.map)),
    });
    b.dataset.layer = key;
    return b;
  }));
}

function syncLayerChips() {
  for (const b of $('layerChips').children) setKey(b, atlas.map.hasLayer(atlas.overlays[b.dataset.layer]));
}

function setPlacesFilter(on) {
  state.filters.places = on;
  syncFilterButtons();
  renderItems();
}

function syncFilterButtons() {
  document.querySelectorAll('.key-row[data-filter]').forEach((b) => setKey(b, state.filters[b.dataset.filter]));
  document.querySelectorAll('.key-row[data-cat]').forEach((b) => setKey(b, state.cats.has(b.dataset.cat)));
  // the list says when part of it is switched off
  const f = state.filters;
  $('shownBtn').classList.toggle('is-filtered', !f.person || !f.event || f.women || f.living || state.cats.size < Object.keys(CAT_GLYPH).length);
}

let toastTimer = null;
function toast(msg, ms = 1800) {
  const el = $('toast');
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, ms);
}

// ---------- saving and printing the map

/** What the picture says besides the map: the year, the key in this language, the colours. */
function pictureInfo() {
  const root = getComputedStyle(document.documentElement);
  const v = (name) => root.getPropertyValue(name).trim();
  const has = (sel) => Boolean($('map').querySelector(sel));
  const keys = Object.keys(CAT_GLYPH)
    .filter((c) => state.cats.has(c) && has(`.mk.cat-${c}`))
    .map((c) => ({ label: t(`cat.${c}`), kind: 'dot', color: v(`--cat-${c}`) }));
  if (has('.city:not(.pt)')) keys.push({ label: t('legend.city'), kind: 'city', color: '#fff8e8' });
  if (has('.pt-battle')) keys.push({ label: t('overlay.battles'), kind: 'dot', color: '#a8322d' });
  if (has('.pt-monument')) keys.push({ label: t('overlay.monuments'), kind: 'dot', color: '#6b5a3e' });
  if (has('.pt-discovery:not(.pt-lit)')) keys.push({ label: t('overlay.discoveries'), kind: 'dot', color: '#c9a227' });
  if (has('.pt-lit')) keys.push({ label: t('overlay.literature'), kind: 'dot', color: '#7d3c6b' });
  const lines = [
    ['.route-line.route-trade', 'type.route.trade', '--route-trade', [7, 5]],
    ['.route-line.route-sea', 'type.route.sea', '--route-sea', [2, 4]],
    ['.route-line.route-pilgrimage', 'type.route.pilgrimage', '--route-pilgrimage', [7, 5]],
    ['.journey-line.journey-journey', 'type.journey.journey', '--journey', []],
    ['.journey-line.journey-campaign', 'type.journey.campaign', '--campaign', []],
    ['.modern-line', 'overlay.modernShort', '--modern', [5, 4]],
  ];
  for (const [sel, key, colour, dash] of lines) {
    if (has(sel)) keys.push({ label: key === 'overlay.modernShort' ? t('overlay.modern', { year: num(2011) }) : t(key), kind: 'line', color: v(colour), dash });
  }
  if (has('.region-crusader')) keys.push({ label: t('type.region.crusader'), kind: 'dot', color: v('--region-crusader') });
  if (has('.region-state')) keys.push({ label: t('legend.region'), kind: 'dot', color: v('--region-state') });
  if (has('.region-occupied')) keys.push({ label: t('type.region.occupied'), kind: 'dot', color: v('--region-occupied') });
  if (has('.region-nsgt')) keys.push({ label: t('type.region.nsgt'), kind: 'dot', color: v('--region-nsgt') });
  if (state.filters.blank && !atlas.relMode && atlas.polities.getLayers().some((l) => l.feature.properties.blank)) keys.push({ label: t('blank.name'), kind: 'dot', color: '#969a9f' });
  const badge = $('bordersBadge');
  const sub = [$('cySecondary').textContent, badge.hidden ? '' : badge.textContent].filter(Boolean).join(' · ');
  const credit = (document.querySelector('.leaflet-control-attribution')?.textContent || '').replace(/^\s*Leaflet\s*\|\s*/, '');
  return {
    title: t('app.title'), year: $('cyPrimary').textContent, sub, credit, dir: dir(), keys,
    photosLabel: t('export.photos'), creditsFor: imageCredits,
    fonts: { ui: v('--font-ui'), display: v('--font-display') },
    colours: {
      paper: v('--paper'), ink: v('--ink'), ink2: v('--ink-3'), line: v('--line'),
      night: v('--night'), cream: v('--cream'), gold: v('--gold'), accent: v('--accent-ink'),
    },
  };
}

function pictureName() {
  const y = state.year;
  return `${t('app.title').replace(/[\\/:*?"<>|]+/g, '').trim()} ${y < 0 ? `${-y} BCE` : y}.png`;
}

let picturing = false;
async function makePicture({ poster = false, print = false } = {}) {
  if (picturing) return null;
  picturing = true;
  toast(t('export.busy'));
  try {
    await document.fonts?.ready;
    // wait for tiles still on their way, but not for long
    await new Promise((r) => setTimeout(r, 150));
    const info = pictureInfo();
    if (poster) info.poster = posterInfo();
    // paper shows more detail than a screen: at least twice the size, and about 1500 pixels wide
    const wide = $('map').getBoundingClientRect().width || 1;
    const big = Math.min(4, Math.max(2, 1500 / wide));
    if (print) info.scale = big;
    // the globe view saves the globe, as sharp as the flat map's picture (a poster sharper still)
    if (globe?.on) {
      info.globe = globe.snapshot(poster || print ? big : Math.min(2, Math.max(1, devicePixelRatio || 1)));
    }
    return await mapPictureSafe($('map'), info);
  } catch (e) {
    console.error(e);
    toast(t('export.failed'));
    return null;
  } finally {
    picturing = false;
  }
}

/** The poster's text: the era and its overview, and the people and events of the year (up to 15). */
function posterInfo() {
  const items = visibleItems(state.year).map(({ item }) => item)
    .sort((p, q) => p.start - q.start).slice(0, 15)
    .map((it) => ({ label: pick(it.name), year: fmtGreg(it.start) }));
  const heading = $('eraNote').hidden ? '' : `${$('eraTitle').textContent} · ${$('eraDates').textContent}`.trim();
  return { heading, text: $('eraNote').hidden ? '' : $('eraText').textContent, listTitle: t('poster.list'), items };
}

async function savePicture({ poster = false } = {}) {
  const made = await makePicture({ poster });
  if (!made) return;
  const file = new File([made.blob], pictureName().replace(/\.png$/, poster ? '-poster.png' : '.png'), { type: 'image/png' });
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: t('app.title') }); } catch { /* closed */ }
  } else {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file);
    a.download = file.name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  }
  toast(t(made.tiles ? 'export.saved' : 'export.noTiles'));
}

// Printing prints the same picture, so the page is exactly what the picture shows.
async function printPicture() {
  // Paper gets the day colours even at night: a dark page costs a lot of ink.
  const night = isDark();
  if (night) {
    document.documentElement.dataset.theme = 'light';
    atlas.setTheme(false);
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  }
  let made;
  try {
    made = await makePicture({ print: true });
  } finally {
    if (night) {
      document.documentElement.dataset.theme = 'dark';
      atlas.setTheme(true);
      globe?.restyle();
    }
  }
  if (!made) return;
  const img = $('printPicture');
  const url = URL.createObjectURL(made.blob);
  img.src = url;
  try { await img.decode(); } catch { /* print what there is */ }
  document.body.classList.add('print-picture-on');
  $('toast').hidden = true;
  const done = () => {
    document.body.classList.remove('print-picture-on');
    img.removeAttribute('src');
    URL.revokeObjectURL(url);
    window.removeEventListener('afterprint', done);
  };
  window.addEventListener('afterprint', done);
  window.print();
}

const isPhone = () => matchMedia('(max-width: 600px)').matches;

// ---------- the menu: every tool by name, the map key as switches, the settings and the guide

const iconOf = (id) => [...$(id).querySelectorAll('svg')].find((s) => !s.classList.contains('i-sun'))?.innerHTML || '';

/** The parts of the menu that depend on the language or on what is on. The key is drawn by renderLegend. */
function renderMenu() {
  const tile = ({ svg, title, pressed, on }) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${svg}</svg><span></span>`;
    b.lastChild.textContent = title;
    if (pressed != null) b.setAttribute('aria-pressed', String(pressed));
    b.addEventListener('click', () => { closeMenu(); on(); });
    return b;
  };
  const list = (tab) => () => { if (document.body.classList.contains('panel-hidden')) $('panelToggle').click(); setPanelTab(tab, { focus: true }); };
  const tools = atlas.toolList.map((x) => ({
    ...x,
    // "What happened here? (click a spot on the map)": the hint comes when it is chosen
    title: x.title.replace(/\s*[(（].*$/, ''),
    // only a tool that stays on says so
    pressed: ['compareBtn', 'globeBtn', 'hereBtn'].includes(x.key) ? atlas[x.key]?.getAttribute('aria-pressed') === 'true' : null,
  }));
  $('toolGrid').replaceChildren(...[
    { svg: $('dockList').querySelector('svg').innerHTML, title: t('menu.list'), on: list('era') },
    { svg: iconOf('jumpBtn'), title: t('day.tab'), on: list('day') },
    { svg: '<path d="M12 4l2.4 5 5.5.7-4 3.8 1 5.5-4.9-2.7L7.1 19l1-5.5-4-3.8 5.5-.7z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/>', title: t('fav.tab'), on: list('fav') },
    ...tools.filter((x) => x.key !== 'exportBtn'),
  ].map(tile));
  $('toolBases').replaceChildren(...Object.keys(atlas.bases).map((k) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = t(`base.${k}`);
    b.setAttribute('aria-pressed', String(atlas.baseKey === k));
    b.addEventListener('click', () => {
      atlas.setBase(k);
      for (const x of $('toolBases').children) x.setAttribute('aria-pressed', String(x === b));
    });
    return b;
  }));
  const sym = (inner) => `<svg viewBox="0 0 24 24">${inner}</svg>`;
  const night = keyRow({ sym: sym(iconOf('themeBtn')), name: t('theme.night'), on: isDark(), only: true, press: () => { toggleTheme(); setKey(night, isDark()); } });
  const thick = keyRow({
    sym: sym('<path d="M4 17l5-8 5 4 6-8" fill="none" stroke="currentColor" stroke-width="3.6" stroke-linejoin="round" stroke-linecap="round"/>'),
    name: t('menu.thick'), on: Boolean(atlas.thick), only: true,
    press: () => { setThick(!atlas.thick); setKey(thick, atlas.thick); },
  });
  $('menuSettings').replaceChildren(night, thick);
  const link = (title, on) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = title;
    b.addEventListener('click', () => { closeMenu(); on(); });
    return b;
  };
  $('menuLinks').replaceChildren(...[
    link(t('export.open'), () => setExportMenu(true)),
    link(t('help.open'), () => $('helpBtn').click()),
    link(t('about.open'), () => $('aboutBtn').click()),
    link(t('report.open'), () => $('infoReport').click()),
    !$('installBtn').hidden && link(t('app.install'), () => $('installBtn').click()),
  ].filter(Boolean));
}

function setThick(on) {
  atlas.setThick(on);
  try { localStorage.setItem('atlas.thick', on ? '1' : '0'); } catch { /* private mode */ }
  globe?.restyle();
}

function openMenu({ at = null } = {}) {
  const dlg = $('menu');
  renderMenu();
  if (!dlg.open) {
    // beside the map on a computer, so its switches can be seen working; over it on a phone
    if (isPhone()) dlg.showModal(); else dlg.show();
  }
  $('menuBtn').setAttribute('aria-expanded', 'true');
  dlg.scrollTop = 0;
  if (at) { at.focus({ preventScroll: true }); at.scrollIntoView({ block: 'start' }); } else $('menuClose').focus({ preventScroll: true });
}

function closeMenu() {
  if ($('menu').open) $('menu').close();
}

function bindMenu() {
  const dlg = $('menu');
  $('menuBtn').addEventListener('click', () => (dlg.open ? closeMenu() : openMenu()));
  $('dockTools').addEventListener('click', () => openMenu());
  $('dockList').addEventListener('click', () => { closeMenu(); $('panelToggle').click(); });
  $('shownBtn').addEventListener('click', () => openMenu({ at: $('menuKey') }));
  $('menuClose').addEventListener('click', closeMenu);
  $('panelClose').addEventListener('click', () => { setPanel(false); $('dockList').focus({ preventScroll: true }); });
  dlg.addEventListener('click', (e) => { if (e.target === dlg && isPhone()) closeMenu(); });
  dlg.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeMenu(); } });
  dlg.addEventListener('close', () => {
    $('menuBtn').setAttribute('aria-expanded', 'false');
    $(isPhone() ? 'dockTools' : 'menuBtn').focus({ preventScroll: true });
  });
  atlas.setThick(localStorage.getItem('atlas.thick') === '1');
}

function setExportMenu(open) {
  const menu = $('exportMenu');
  const btn = $(isPhone() ? 'dockTools' : 'menuBtn');
  if (open) {
    const b = btn.getBoundingClientRect();
    menu.hidden = false;
    const m = menu.getBoundingClientRect();
    const rtl = dir() === 'rtl';
    menu.style.top = `${b.bottom + 14}px`;
    menu.style.left = `${rtl ? b.right - m.width : b.left}px`;
    if (isPhone()) { // above its button, not beside it
      menu.style.top = `${Math.max(8, b.top - m.height - 8)}px`;
      menu.style.left = `${rtl ? b.left : b.right - m.width}px`;
    }
    menu.querySelector('button').focus();
  } else {
    if (menu.contains(document.activeElement)) btn?.focus();
    menu.hidden = true;
  }
}

function initExport() {
  bindMenu();
  const menu = $('exportMenu');
  $('exportSave').addEventListener('click', () => { setExportMenu(false); savePicture(); });
  $('exportPrint').addEventListener('click', () => { setExportMenu(false); printPicture(); });
  $('exportPoster').addEventListener('click', () => { setExportMenu(false); savePicture({ poster: true }); });
  menu.addEventListener('keydown', (e) => {
    const items = [...menu.querySelectorAll('button')];
    const i = items.indexOf(document.activeElement);
    if (e.key === 'Escape') { e.stopPropagation(); setExportMenu(false); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      items[(i + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length].focus();
    } else if (e.key === 'Tab') setExportMenu(false);
  });
  document.addEventListener('pointerdown', (e) => {
    if (!menu.hidden && !menu.contains(e.target) && !atlas.exportBtn?.contains(e.target)) setExportMenu(false);
  }, true);
}

// ---------- favourites

const FAV_PARAM = { item: 'i', polity: 's', city: 'c', route: 'r', region: 'g', journey: 'j', battle: 'b', monument: 'm', discovery: 'd' };
const FAV_KIND = { c: 'city', r: 'route', g: 'region', j: 'journey', b: 'battle', m: 'monument', d: 'discovery' };
const PLACE_LIST = PLACE_LISTS;

/** The open card as a favourite key: [letter, id], or null. */
function openFavKey() {
  const o = state.open;
  if (!o) return null;
  if (o.kind === 'item') return ['i', o.item.id];
  if (o.kind === 'polity') return ['s', o.name];
  return FAV_PARAM[o.kind] && o.place?.id ? [FAV_PARAM[o.kind], o.place.id] : null;
}

function renderFavBtn() {
  const key = openFavKey();
  const btn = $('infoFav');
  btn.hidden = !key;
  if (!key) return;
  const on = isFav(...key);
  btn.setAttribute('aria-pressed', String(on));
  btn.title = t(on ? 'fav.remove' : 'fav.add');
  btn.setAttribute('aria-label', btn.title);
}

/** What a favourite shows in the list; null if its data is not loaded (or no longer exists). */
function favView(f) {
  if (f.k === 'i') {
    const item = state.items.find((it) => it.id === f.id);
    if (!item) return null;
    const span = itemSpan(item);
    return {
      name: pick(item.name), type: t(`type.${item.type}`), cls: `item-${item.type} cat-${item.cat}`,
      date: calText(span.g, span.alt),
      glyph: item.type === 'person' ? initialOf(pick(item.name)) : (CAT_GLYPH[item.cat] || '◆'), item,
    };
  }
  const date = calText(fmtGreg(f.y), inCals(f.y));
  if (f.k === 's') return { name: nameOf(f.id), type: t('type.polity'), cls: 'fav-state', date, glyph: initialOf(nameOf(f.id)) };
  const kind = FAV_KIND[f.k];
  const place = state.places?.[PLACE_LIST[kind]]?.find((p) => p.id === f.id);
  if (!place) return null;
  return { name: pick(place.name), type: placeKindName(place, kind), cls: `fav-place fav-${kind}`, date, glyph: { city: '●', route: '⋯', region: '◇', journey: '➝', battle: '⚔', monument: '⌂', discovery: '✦' }[kind] };
}

function openFav(f) {
  const q = new URLSearchParams({ y: String(f.y), l: lang(), [f.k]: f.id });
  history.pushState(null, '', `#${q}`);
  applyHash().catch(console.error);
}

function favRow(f, { removable }) {
  const v = favView(f);
  if (!v) return null;
  const li = document.createElement('li');
  li.className = `item fav-item ${v.cls}`;
  li.dataset.id = f.k === 'i' ? f.id : '';
  li.innerHTML = `
    <button type="button" class="item-btn">
      <span class="item-thumb"><span class="item-glyph"></span></span>
      <span class="item-text"><span class="item-name"></span><span class="item-date"></span></span>
      <span class="item-type"></span>
    </button>`;
  li.querySelector('.item-name').textContent = v.name;
  li.querySelector('.item-date').textContent = v.date;
  li.querySelector('.item-type').textContent = v.type;
  li.querySelector('.item-glyph').textContent = v.glyph;
  li.querySelector('.item-btn').addEventListener('click', () => openFav(f));
  if (v.item) thumbFor(v.item).then((url) => url && setListThumb(v.item.id, url));
  if (removable) {
    const x = document.createElement('button');
    x.type = 'button';
    x.className = 'fav-remove';
    x.textContent = '×';
    x.title = t('fav.removeOne', { name: v.name });
    x.setAttribute('aria-label', x.title);
    x.addEventListener('click', () => {
      // the list is drawn again, so keep focus at the same place in it
      const at = [...$('favList').querySelectorAll('.fav-remove')].indexOf(x);
      removeFav(f.k, f.id);
      const left = $('favList').querySelectorAll('.fav-remove');
      (left[Math.min(at, left.length - 1)] || $('tabFav')).focus();
    });
    li.append(x);
  }
  return li;
}

function renderFavs() {
  const mine = allFavs();
  $('favCount').textContent = mine.length ? num(mine.length) : '';
  const shared = state.sharedFavs;
  $('favShared').hidden = !shared;
  const list = shared || mine;
  if (shared) $('favSharedText').textContent = t('fav.shared', { n: num(shared.length) });
  const rows = list.map((f) => favRow(f, { removable: !shared })).filter(Boolean);
  $('favList').replaceChildren(...rows);
  $('favEmpty').hidden = rows.length > 0 || Boolean(shared);
  $('favActions').hidden = Boolean(shared) || !mine.length;
  renderFavBtn();
  renderDay();
}

// ------------------------------------------------------------------ on this day

const mmdd = (d) => `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** The births, deaths and events of a calendar day ("MM-DD"), oldest first. */
function dayEntries(key) {
  const out = [];
  for (const it of state.items || []) {
    if (it.day === key) out.push({ it, y: it.start, what: it.type === 'person' ? 'born' : 'happened' });
    if (it.endDay === key) out.push({ it, y: it.end, what: it.type === 'person' ? 'died' : 'ended' });
  }
  return out.sort((a, b) => a.y - b.y);
}

/** Today's entries, or (none today) the next day of the year that has some. */
function dayView() {
  const today = new Date();
  for (let k = 0; k < 366; k++) {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + k);
    const list = dayEntries(mmdd(d));
    if (list.length) return { date: d, list, later: k > 0 };
  }
  return { date: today, list: [], later: false };
}

/** "103 years ago", in the right plural form (Arabic and Russian have several). */
function agoText(n) {
  if (n <= 0) return t('day.thisYear');
  let cat = 'other';
  try { cat = new Intl.PluralRules(lang()).select(n); } catch { /* */ }
  return t(`day.ago.${cat}`, { n: num(n) });
}

function renderDay() {
  if (!state.items) return;
  const v = dayView();
  $('dayCount').textContent = v.later || !v.list.length ? '' : num(v.list.length);
  if (!$('sidePanel').classList.contains('show-day')) return;
  const chosen = state.dayPick;
  $('dayBack').hidden = !chosen;
  let list;
  if (chosen) {
    // a day picked in search: that day of the year, the very year first
    list = dayEntries(chosen.key).sort((a, b) => (b.y === chosen.y) - (a.y === chosen.y));
    $('dayDate').textContent = fmtDay(chosen.y, chosen.key);
    $('dayNone').textContent = t('day.pickNone');
    $('dayNone').hidden = list.length > 0;
  } else {
    list = v.list;
    const loc = lang();
    const greg = new Intl.DateTimeFormat(loc, { day: 'numeric', month: 'long' }).format(v.date);
    const today = new Date();
    const noon = new Date(Date.UTC(today.getFullYear(), today.getMonth(), today.getDate(), 12));
    const others = state.cals.map((id) => calDay(id, noon, today.getFullYear())).filter(Boolean);
    $('dayDate').textContent = v.later ? t('day.next', { date: greg }) : [greg, ...others].join(' · ');
    $('dayNone').textContent = t('day.none');
    $('dayNone').hidden = !v.later;
  }
  const now = new Date().getFullYear();
  const rows = list.map(({ it, y, what }) => {
    const li = document.createElement('li');
    li.className = `item item-${it.type} cat-${it.cat}`;
    li.dataset.id = it.id;
    li.innerHTML = `
      <button type="button" class="item-btn">
        <span class="item-thumb"><span class="item-glyph"></span></span>
        <span class="item-text"><span class="item-name"></span><span class="item-date"></span></span>
        <span class="item-type"></span>
      </button>`;
    const ago = now - y - (y < 0 ? 1 : 0); // there is no year 0
    li.querySelector('.item-name').textContent = pick(it.name);
    const exact = chosen && y === chosen.y;
    if (exact) li.classList.add('is-exact');
    li.querySelector('.item-date').textContent = `${t(`day.${what}${it.woman && (what === 'born' || what === 'died') ? 'W' : ''}`, { year: fmtGreg(y) })} · ${exact ? t('day.exact') : agoText(ago)}`;
    li.querySelector('.item-type').textContent = t(`type.${it.type}`);
    li.querySelector('.item-glyph').textContent = it.type === 'person' ? initialOf(pick(it.name)) : (CAT_GLYPH[it.cat] || '◆');
    li.querySelector('.item-btn').addEventListener('click', () => openFav({ k: 'i', id: it.id, y }));
    thumbFor(it).then((url) => url && setListThumb(it.id, url));
    return li;
  });
  $('dayList').replaceChildren(...rows);
}

const PANEL_TABS = { era: 'tabEra', day: 'tabDay', fav: 'tabFav' };
function setPanelTab(tab, { focus = false } = {}) {
  $('sidePanel').classList.toggle('show-favs', tab === 'fav');
  $('sidePanel').classList.toggle('show-day', tab === 'day');
  for (const [k, id] of Object.entries(PANEL_TABS)) {
    $(id).setAttribute('aria-selected', String(k === tab));
    $(id).tabIndex = k === tab ? 0 : -1;
  }
  if (tab !== 'era') renderFavs(); // draws the day list too
  if (focus) $(PANEL_TABS[tab]).focus();
}

function showSharedFavs(list) {
  state.sharedFavs = list.length ? list : null;
  // the list is now on screen; the address goes back to a plain view of the year
  const q = new URLSearchParams(location.hash.slice(1));
  q.delete('fav');
  history.replaceState(null, '', `#${q}`);
  if (!state.sharedFavs) return;
  setPanel(true);
  setPanelTab('fav');
}

async function shareFavs() {
  const q = new URLSearchParams({ y: String(state.year), l: lang(), fav: encodeFavs(allFavs()) });
  const url = `${location.origin}${location.pathname}#${q}`;
  if (navigator.share && matchMedia('(pointer: coarse)').matches) {
    try { await navigator.share({ title: `${t('fav.tab')} · ${t('app.title')}`, url }); } catch { /* cancelled */ }
    return;
  }
  let ok = false;
  try { await navigator.clipboard.writeText(url); ok = true; } catch { ok = copyFallback(url); }
  toast(t(ok ? 'share.copied' : 'share.failed'));
}

function bindFavs() {
  $('infoFav').addEventListener('click', () => {
    const key = openFavKey();
    if (!key) return;
    toast(t(toggleFav(...key, state.year) ? 'fav.added' : 'fav.removed'));
  });
  $('tabEra').addEventListener('click', () => setPanelTab('era'));
  $('tabFav').addEventListener('click', () => setPanelTab('fav'));
  $('tabDay').addEventListener('click', () => setPanelTab('day'));
  $('dayBack').addEventListener('click', () => { state.dayPick = null; renderDay(); $('tabDay').focus(); });
  $('tabEra').parentElement.addEventListener('keydown', (e) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
    e.preventDefault();
    const order = Object.keys(PANEL_TABS);
    const at = order.findIndex((k) => $(PANEL_TABS[k]).getAttribute('aria-selected') === 'true');
    // the tabs run right to left in Arabic, Persian and Urdu
    const fwd = (e.key === 'ArrowRight') !== (document.documentElement.dir === 'rtl');
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? order.length - 1 : (at + (fwd ? 1 : order.length - 1)) % order.length;
    setPanelTab(order[next], { focus: true });
  });
  $('favShare').addEventListener('click', shareFavs);
  $('favKeep').addEventListener('click', () => {
    const n = addFavs(state.sharedFavs || []);
    state.sharedFavs = null;
    renderFavs();
    toast(t('fav.kept', { n: num(n) }));
  });
  $('favBack').addEventListener('click', () => { state.sharedFavs = null; renderFavs(); });
  onFavs(renderFavs);
  renderFavs();
}

// Phones get the system share sheet; elsewhere the link goes to the clipboard.
async function shareView() {
  commitHash('replace');
  const url = location.href;
  if (navigator.share && matchMedia('(pointer: coarse)').matches) {
    try { await navigator.share({ title: `${$('infoTitle').textContent} · ${t('app.title')}`, url }); } catch { /* cancelled */ }
    return;
  }
  let ok = false;
  try { await navigator.clipboard.writeText(url); ok = true; } catch { ok = copyFallback(url); }
  toast(t(ok ? 'share.copied' : 'share.failed'));
}

// For browsers or frames where the Clipboard API is not allowed.
function copyFallback(text) {
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.cssText = 'position:fixed;opacity:0;pointer-events:none';
  document.body.append(ta);
  ta.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { /* */ }
  ta.remove();
  return ok;
}

// ------------------------------------------------------------------ controls

function fillSelects() {
  const ls = $('langSelect');
  ls.replaceChildren(...languages().map((l) => new Option(l.name, l.code, false, l.code === lang())));
  const era = $('eraSelect');
  const cal = $('calSelect');
  const id = state.primaryCal;
  const eraVal = era.value || 'after';
  cal.replaceChildren(...['greg', ...state.cals].map((c) => new Option(t(`cal.${c}`), c)));
  cal.value = id;
  // only Gregorian and Hijri years are counted back from their first as well
  const two = id === 'greg' || id === 'hijri';
  era.replaceChildren(
    new Option(t(two ? `era.${id}.after` : `era.${id}`), 'after'),
    ...(two ? [new Option(t(`era.${id}.before`), 'before')] : []),
  );
  era.value = two ? eraVal : 'after';
}

// Write every date on the page again, after a change of calendar.
function redate() {
  fillSelects();
  renderYear();
  timeline.render();
  renderItems();
  renderPlayOpts();
  renderFavs();
  search?.refresh();
  renderTour();
  redrawCard();
}

// The list of calendars: Gregorian alone, or with one of the others.
function renderCalList() {
  const now = state.cals[0] || 'greg';
  $('calList').replaceChildren(...['greg', ...Object.keys(CALENDARS)].map((id) => {
    const label = document.createElement('label');
    label.className = 'po-check';
    const pick1 = Object.assign(document.createElement('input'), { type: 'radio', name: 'cal', value: id, checked: id === now });
    const name = document.createElement('span');
    name.textContent = t(id === 'greg' ? 'cal.only' : `cal.${id}`);
    label.append(pick1, name);
    return label;
  }));
}

// The calendar button beside the year box, and its list of calendars.
function bindCalendars() {
  const box = $('calOpts');
  const btn = $('calBtn');
  const set = (on) => {
    box.hidden = !on;
    btn.setAttribute('aria-expanded', String(on));
    if (on) $('calList').querySelector('input:checked')?.focus();
  };
  btn.addEventListener('click', () => set(box.hidden));
  $('calList').addEventListener('change', (e) => {
    const id = e.target.value;
    const cals = id === 'greg' ? [] : [id];
    try { localStorage.setItem('atlas.cals', JSON.stringify(cals)); } catch { /* private mode */ }
    applyCalendars();
    $('calList').querySelector(`input[value="${id}"]`)?.focus();
    redate();
  });
  box.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); set(false); btn.focus(); }
  });
  document.addEventListener('pointerdown', (e) => {
    if (!box.hidden && !box.contains(e.target) && !btn.contains(e.target)) set(false);
  }, true);
}

function bindControls() {
  $('langSelect').addEventListener('change', (e) => switchLang(e.target.value));
  $('calSelect').addEventListener('change', (e) => {
    state.primaryCal = e.target.value;
    try { localStorage.setItem('atlas.cal', state.primaryCal); } catch { /* */ }
    redate();
  });
  bindCalendars();
  $('yearForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const n = Math.abs(parseNum($('yearInput').value));
    if (!Number.isFinite(n) || n === 0) return;
    const before = $('eraSelect').value === 'before';
    let y;
    if (state.primaryCal !== 'greg') y = gregOfCalYear(state.primaryCal, before ? 1 - n : n);
    else y = before ? -n : n;
    timeline.setYear(y, 'jump');
    if (jumpOpen()) setJump(false);
    else $('yearInput').select();
  });
  // On a phone the year form is folded into a button above the timeline.
  const jumpOpen = () => $('timeline').classList.contains('is-jumping');
  const setJump = (open) => {
    $('timeline').classList.toggle('is-jumping', open);
    $('jumpBtn').setAttribute('aria-expanded', String(open));
    if (open) $('yearInput').focus();
    else $('jumpBtn').focus({ preventScroll: true });
  };
  $('jumpBtn').addEventListener('click', () => setJump(!jumpOpen()));
  // the year in a phone's header opens it too
  document.querySelector('.current-year').addEventListener('click', () => { if (isPhone()) setJump(!jumpOpen()); });
  // On a phone the map credits fold into one line: the first tap opens them, a tap outside a link folds them.
  document.addEventListener('click', (e) => {
    const box = e.target.closest?.('.leaflet-control-attribution');
    if (!box || !matchMedia('(max-width: 600px)').matches) return;
    if (!box.classList.contains('is-open')) { e.preventDefault(); e.stopPropagation(); box.classList.add('is-open'); }
    else if (!e.target.closest('a')) box.classList.remove('is-open');
  }, true);
  $('yearForm').addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && jumpOpen()) { e.stopPropagation(); setJump(false); }
  });
  $('playBtn').addEventListener('click', togglePlay);
  state.play = loadPlayOpts();
  bindPlayOpts();
  renderPlayOpts();
  $('cmpYear').addEventListener('change', (e) => setCompare(Number(e.target.value)));
  $('cmpClose').addEventListener('click', () => setCompare(null));
  // The arrows by the year: one year a click, and on and on while one is held down.
  for (const [id, by] of [['yearBack', -1], ['yearOn', 1]]) {
    const b = $(id);
    let timer = 0;
    let held = false;
    const go = () => timeline.setYear(addYears(state.year, by), 'key');
    const stop = () => clearTimeout(timer);
    b.addEventListener('pointerdown', (e) => {
      if (e.button) return;
      held = false;
      stop();
      const again = () => { held = true; go(); if (!b.disabled) timer = setTimeout(again, 90); };
      timer = setTimeout(again, 450);
    });
    for (const ev of ['pointerup', 'pointerleave', 'pointercancel', 'blur']) b.addEventListener(ev, stop);
    b.addEventListener('contextmenu', (e) => { if (held) e.preventDefault(); });
    b.addEventListener('click', () => { if (!held) go(); held = false; });
  }
  $('prevBtn').addEventListener('click', () => stepSnapshot(-1));
  $('nextBtn').addEventListener('click', () => stepSnapshot(1));
  $('infoClose').addEventListener('click', () => closeCard());
  $('infoShare').addEventListener('click', shareView);
  $('panelToggle').addEventListener('click', () => setPanel(document.body.classList.contains('panel-hidden')));
  const showTheme = (dark) => {
    $('themeBtn').setAttribute('aria-pressed', String(dark));
    atlas.setTheme(dark);
    globe?.restyle();
    globePoints();
  };
  $('themeBtn').addEventListener('click', toggleTheme);
  onTheme(showTheme);
  showTheme(isDark());
  // On a phone the card and the list are bottom sheets with a handle to drag or tap.
  cardSheet = makeSheet($('infoCard'), { steps: ['peek', 'half', 'full'], start: 'half', onClose: () => closeCard() });
  const panelSheet = makeSheet($('sidePanel'), { steps: ['half', 'full'], onClose: () => setPanel(false) });
  $('panelToggle').addEventListener('click', () => { panelSheet.reset(); $('sidePanel').scrollTop = 0; });
  document.querySelectorAll('.key-row[data-filter]').forEach((b) => {
    b.addEventListener('click', () => {
      const k = b.dataset.filter;
      state.filters[k] = !state.filters[k];
      syncFilterButtons();
      if (k === 'labels') atlas.setLabelsVisible(state.filters[k]);
      else if (k === 'blank') { atlas.setBlanks(state.filters[k]); state.open?.retitle?.(); if (globe) { globe.texDirty = true; if (globe.on) globe.draw(); } }
      else renderItems();
      if (k === 'places' && !state.filters.places && state.open?.place) closeCard();
    });
  });
  // Keyboard shortcuts (the list is in the ? dialog). Letters go by the key's place (e.code), so
  // they work with an Arabic, Persian or Russian layout too.
  const keysDlg = $('keysHelp');
  $('keysOpen').addEventListener('click', () => { $('about').close(); keysDlg.showModal(); });
  $('keysClose').addEventListener('click', () => keysDlg.close());
  keysDlg.addEventListener('click', (e) => { if (e.target === keysDlg) keysDlg.close(); });
  document.addEventListener('keydown', (e) => {
    if (e.target.closest('input, select, textarea, [contenteditable]') || $('about').open || keysDlg.open) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Escape') { closeCard(); return; }
    if (e.key === '?' || (e.code === 'Slash' && e.shiftKey)) { e.preventDefault(); keysDlg.showModal(); return; }
    if (e.key === ' ' && !e.target.closest('button, summary, a')) { e.preventDefault(); togglePlay(); return; }
    if (e.key === '/' || e.code === 'Slash') { e.preventDefault(); $('searchInput').focus(); return; }
    // keys that move in time: not while the map, the timeline or a list has the arrows, or in a tour or quiz
    const busy = document.body.classList.contains('touring') || document.body.classList.contains('quizzing');
    const ownArrows = e.target.closest('.leaflet-container, #track, [role=tablist], [role=menu], [role=listbox], .play-opts');
    const fwd = dir() === 'rtl' ? 'ArrowLeft' : 'ArrowRight';
    const back = dir() === 'rtl' ? 'ArrowRight' : 'ArrowLeft';
    if ((e.key === fwd || e.key === back) && !ownArrows && !busy) {
      e.preventDefault();
      stopPlay();
      timeline.setYear(addYears(state.year, (e.key === fwd ? 1 : -1) * (e.shiftKey ? 10 : 1)), 'key');
      return;
    }
    if ((e.code === 'BracketLeft' || e.code === 'BracketRight') && !busy) {
      e.preventDefault();
      // [ and ] follow the timeline's direction too: in Arabic ] is back in time
      const later = (e.code === 'BracketRight') !== (dir() === 'rtl');
      stepSnapshot(later ? 1 : -1);
      return;
    }
    if (e.code === 'Equal' || e.code === 'NumpadAdd') { e.preventDefault(); atlas.map.zoomIn(); return; }
    if (e.code === 'Minus' || e.code === 'NumpadSubtract') { e.preventDefault(); atlas.map.zoomOut(); return; }
    if (e.shiftKey) return;
    if (e.code === 'KeyY') {
      e.preventDefault();
      if (getComputedStyle($('yearInput')).display === 'none' || !$('yearInput').offsetParent) setJump(true);
      $('yearInput').focus();
      $('yearInput').select();
    } else if (e.code === 'KeyL') setPanel(document.body.classList.contains('panel-hidden'));
    else if (e.code === 'KeyF') { setPanel(true); setPanelTab('fav', { focus: true }); }
    else if (e.code === 'KeyN') toggleTheme();
  });
}

async function switchLang(code) {
  await loadNames(code);
  await setLang(code);
}

onLangChange(() => {
  if (!atlas || !timeline) return;
  applyCalendars();
  // the open card gets its description in the new language once that file is here
  loadDesc(lang()).then(() => { if (state.open?.kind === 'item') showDesc(state.open.item); }, () => {});
  fillSelects();
  if (state.compare != null) fillCompareSelect();
  renderTour();
  renderLegend();
  if ($('menu').open) renderMenu();
  search?.refresh();
  renderYear();
  timeline?.render();
  atlas?.setControls();
  renderLayerChips();
  atlas?.renderLabels();
  renderBadge();
  renderItems();
  renderPlayOpts();
  renderFavs();
  writeHash();
  borderCache.get(snapshotFor(state.year)?.file)?.then(translateVisibleNames);
  if (!redrawCard() && state.open) closeCard();
});

// Open the open card again, in the language and calendars now chosen; false if it cannot be.
function redrawCard() {
  if (state.open?.kind === 'item') openItem(state.open.item, { history: 'replace' });
  else if (state.open?.place) openPlace(state.open.place, state.open.kind, { history: 'replace' });
  else if (state.open && atlas.selected) openPolity(atlas.selected.feature, { history: 'replace' });
  else return false;
  return true;
}

// ------------------------------------------------------------------ boot

let atlas;
let timeline;
let search;

async function boot() {
  await initI18n();
  const fromHash = readHash();
  const code = resolveLang(fromHash.lang || localStorage.getItem('atlas.lang'));
  await loadNames(code);

  await setLang(code);
  applyCalendars();
  const [snaps, items, fixes] = await Promise.all([
    takeEarly('data/snapshots.json').then((r) => r.json()),
    takeEarly('data/items.json').then((r) => r.json()),
    takeEarly('data/corrections.json').then((r) => r.json()).catch(() => ({})),
  ]);
  {
    const q = new URLSearchParams(location.hash.slice(1));
    const k = ['c', 'r', 'g', 'j', 'b', 'm', 'd'].find((x) => q.get(x));
    state.pendingPlace = k ? [k, q.get(k)] : null;
  }
  // Cities and routes are an extra layer: the map works without them.
  Promise.all([
    fetch('data/places.json').then((r) => r.json()),
    fetch('data/journeys.json').then((r) => r.json()).catch(() => ({})),
    fetch('data/battles.json').then((r) => r.json()).catch(() => ({})),
    fetch('data/monuments.json').then((r) => r.json()).catch(() => ({})),
    fetch('data/discoveries.json').then((r) => r.json()).catch(() => ({})),
  ]).then(([d, jd, bd, md, dd]) => {
    // a battle that is also an event takes its name, year and place from the event
    const byId = new Map(state.items.map((it) => [it.id, it]));
    const battles = (bd.battles || []).flatMap((b) => {
      const ev = b.event && byId.get(b.event);
      if (b.event && !ev) return [];
      return [ev ? { ...b, start: ev.start, lat: ev.lat, lng: ev.lng, name: ev.name, wiki: ev.wiki } : b];
    });
    const discoveries = (dd.discoveries || []).flatMap((x) => {
      const ev = x.event && byId.get(x.event);
      if (x.event && !ev) return [];
      return [ev ? { ...x, start: ev.start, lat: ev.lat, lng: ev.lng, name: ev.name, wiki: ev.wiki } : x];
    });
    state.discFields = dd.fields || {};
    state.discEvents = new Set(discoveries.filter((x) => x.event).map((x) => x.event));
    state.discOf = new Map(discoveries.filter((x) => x.event).map((x) => [x.event, x]));
    state.battleParties = bd.parties || {};
    state.battleEvents = new Set(battles.filter((b) => b.event).map((b) => b.event));
    state.battleOf = new Map(battles.filter((b) => b.event).map((b) => [b.event, b]));
    state.goods = d.goods || {};
    state.places = {
      cities: d.cities || [], routes: d.routes || [], regions: d.regions || [], journeys: jd.journeys || [],
      battles, monuments: md.monuments || [], discoveries,
    };
    renderBigCities();
    renderItems();
    renderFavs();
    search?.refresh();
    state.pendingPlace = null;
    if (placeFrom(readHash())) applyHash().catch(console.error);
  }).catch(() => { state.pendingPlace = null; });
  // which names are peoples and cultures, so the map can write them more quietly than states
  fetch('data/peoples.json').then((r) => r.json()).then((d) => { state.peoples = new Set(d.names); atlas.renderLabels(); globe?.draw(); }).catch(() => {});
  fetch('data/eras.json').then((r) => r.json()).then((d) => { state.eras = d.eras || []; renderEra(); }).catch(() => {});
  // The overview stays open or folded as it was last left. On a phone it starts folded, so the
  // half-height sheet has room for the list.
  const phone = matchMedia('(max-width: 600px)').matches;
  const eraKey = phone ? 'atlas.eraOpenPhone' : 'atlas.eraOpen';
  $('eraNote').open = phone ? localStorage.getItem(eraKey) === '1' : localStorage.getItem(eraKey) !== '0';
  // The map key starts folded: open, it would take the list's room.
  $('legend').open = localStorage.getItem('atlas.legendOpen') === '1';
  $('legend').addEventListener('toggle', () => {
    try { localStorage.setItem('atlas.legendOpen', $('legend').open ? '1' : '0'); } catch { /* private mode */ }
  });
  $('legend').querySelector('summary').addEventListener('click', () => {
    // opened by hand: bring it into view if the panel now scrolls
    requestAnimationFrame(() => { if ($('legend').open) $('legend').scrollIntoView({ block: 'nearest' }); });
  });
  $('bigCities').open = localStorage.getItem('atlas.bigCities') === '1';
  $('bigCities').addEventListener('toggle', () => {
    try { localStorage.setItem('atlas.bigCities', $('bigCities').open ? '1' : '0'); } catch { /* private mode */ }
  });
  $('eraNote').addEventListener('toggle', () => {
    try { localStorage.setItem(eraKey, $('eraNote').open ? '1' : '0'); } catch { /* private mode */ }
  });
  state.corrections = fixes.corrections || {};
  state.snapshots = snaps.snapshots;
  state.borderUrls = [snaps.localUrl, snaps.baseUrl].filter(Boolean);
  state.items = items.items;
  // this language's descriptions, once the map is up
  whenIdle(() => loadDesc(code).catch(() => {}));

  atlas = new AtlasMap($('map'), {
    nameOf,
    isPeople,
    onPolityClick: (f, at) => (state.herePick ? openHere(at) : openPolity(f, { focus: true })),
    onBlankClick: (at) => { if (state.herePick || !(state.tour || state.quiz)) openHere(at); },
    onItemClick: (it) => { openItem(it, { focus: true }); atlas.reveal([it.lat, it.lng]); },
    onPlaceClick: (p, kind, at) => {
      const ev = (kind === 'battle' || kind === 'discovery') && p.event && state.items.find((it) => it.id === p.event);
      if (ev) openItem(ev, { focus: true });
      else openPlace(p, kind, { focus: true, at });
    },
    onOverlay: () => { renderItems(); search?.refresh(); },
    onCompare: () => setCompare(state.compare == null ? undefined : null),
    onTours: () => { setGlobe(false); return state.tour ? endTour() : openTour().catch(console.error); },
    onQuiz: () => { setGlobe(false); return state.quiz ? endQuiz() : openQuiz(); },
    onExport: () => setExportMenu($('exportMenu').hidden),
    onHere: () => setHerePick(!state.herePick),
    onGlobe: () => setGlobe(!globe?.on),
    onDynasties: () => openDynasties(),
    // zooming in past the world view swaps in the detailed borders (and back is not needed)
    onZoom: () => updateBorders(),
    covers: () => [
      document.body.classList.contains('touring') ? $('tour') : document.body.classList.contains('quizzing') ? $('quiz') : $('sidePanel'),
      $('infoCard'), $('menu'),
    ],
  });
  renderLayerChips();
  for (const layer of Object.values(atlas.overlays)) layer.on('add remove', () => queueMicrotask(syncLayerChips));
  atlas.openItemId = () => state.open?.item?.id;
  atlas.religionOf = (name, y) => religionAt(name, y ?? state.year);
  atlas.onTourStop = (i) => goTourStop(i);
  atlas.onReligionMode = (on) => {
    if (on) loadReligions().then(() => updateReligionLayer(true)).catch(console.error);
    globe?.restyle(); // the globe takes the religions' colours too
    renderRelLegend();
    if (state.open?.kind === 'polity') renderPolityReligion();
  };
  if (atlas.relMode) atlas.onReligionMode(true);
  timeline = new Timeline({
    track: $('track'), thumb: $('thumb'), thumbLabel: $('thumbLabel'),
    rulerGreg: $('rulerGreg'), rulersAlt: $('rulersAlt'), calendars: () => state.cals, snaps: $('snaps'), eras: $('eras'),
    onChange: onYear,
  });
  // Screen readers hear both calendars as the timeline moves.
  timeline.valueText = (y) => {
    return calText(fmtGreg(y), inCals(y));
  };
  timeline.setSnapshots(state.snapshots.map((s) => s.year));

  $('lifePrev').addEventListener('click', () => goLife(-1).catch(console.error));
  $('lifeNext').addEventListener('click', () => goLife(1).catch(console.error));
  $('searchInput').addEventListener('focus', loadPolityNames);
  $('searchInput').addEventListener('input', loadPolityNames);
  initExport();
  bindFavs();
  search = initSearch({
    input: $('searchInput'),
    list: $('searchResults'),
    getItems: () => state.items,
    getPolities: () => state.polityNames,
    getPlaces: () => [
      ...state.places.cities.map((p) => ({ place: p, kind: 'city' })),
      ...state.places.routes.map((p) => ({ place: p, kind: 'route' })),
      ...state.places.regions.map((p) => ({ place: p, kind: 'region' })),
      ...state.places.journeys.map((p) => ({ place: p, kind: 'journey' })),
      ...state.places.battles.filter((p) => !p.event).map((p) => ({ place: p, kind: 'battle' })),
      ...state.places.monuments.map((p) => ({ place: p, kind: 'monument' })),
      ...state.places.discoveries.filter((p) => !p.event).map((p) => ({ place: p, kind: 'discovery' })),
    ],
    placeMeta: (p, kind) => `${placeKindName(p, kind)} · ${placeDates(p).split('  ·  ')[0]}`,
    nameOf,
    initialOf,
    spanOf: (it) => { const sp = itemSpan(it); return calLead(sp.g, sp.alt); },
    onPick: (r) => pickResult(r).catch(console.error),
    parseYear: parseYearQuery,
    parseDate: parseDateQuery,
  });
  renderLegend();

  bindControls();
  // The atlas opens with the map alone; on a computer the list stays open for whoever left it so.
  const listOpen = !matchMedia('(max-width: 900px)').matches && localStorage.getItem('atlas.listOpen') === '1';
  document.body.classList.toggle('panel-hidden', !listOpen);
  $('panelToggle').setAttribute('aria-pressed', String(listOpen));
  fillSelects();
  timeline.render();
  timeline.setYear(fromHash.year ?? state.year, 'api');
  bindTour();
  bindSpeech();
  bindFamilyTree();
  bindQuiz();
  bindAreaCompare();
  bindDynasties();
  bindGoods();
  if (fromHash.item || fromHash.polity || fromHash.city || fromHash.route || fromHash.region || fromHash.journey || fromHash.battle || fromHash.monument || fromHash.discovery || fromHash.here || fromHash.compare != null || fromHash.tour) applyHash().catch(console.error);
  // a shared favourites list (the address was already rewritten from the page's state by now)
  if (fromHash.fav) showSharedFavs(decodeFavs(fromHash.fav));
  // popstate also fires when the hash is edited by hand.
  window.addEventListener('popstate', () => applyHash().catch(console.error));
  bindReport();
  bindHere();
  if (localStorage.getItem('atlas.globe') === '1') state.bordersReady.then(() => whenIdle(() => setGlobe(true)), () => {});
  setupApp();
  setupAbout();
  setupHelp();
}

// ------------------------------------------------------------------ sources

// Every card says where what it shows comes from: the Wikipedia article for the text and picture,
// the border map for a state, and our own changes to that map where there are any.
const BUILT_MAPS = new Set([1881, 1883, 1884, 1885, 1886, 1887, 1888, 1889, 1890, 1891, 1892, 1893, 1894, 1895, 1896, 1897, 1898, 1899,
  1901, 1902, 1903, 1905, 1906, 1907, 1908, 1909, 1910, 1911, 1912, 1913, 1916, 1917, 1918, 1919, 1921, 1922, 1923, 1924, 1925, 1926, 1929, 1932, 1933, 1935, 1936, 1937, 1939, 1940, 1941, 1942, 1943, 1944, 1946, 1947, 1948, 1949, 1950, 1951, 1952, 1953, 1954, 1956, 1957, 1958, 1959, 1961, 1962, 1963, 1964, 1965, 1966, 1967, 1968, 1969, 1970, 1971, 1972, 1973, 1974, 1975, 1976, 1977, 1978, 1979, 1980, 1981, 1983, 1984, 1988, 1989, 1990, 1991, 1992, 1993, 1997, 1999, 2003, 2006, 2008, 2011]); // tools/build_mid_maps.py, patch_borders.py
const PATCHED_MAPS = new Set([1960, 1994, 2000, 2010]); // tools/patch_borders.py, Natural Earth
const REDRAWN_MAPS = new Set([1880, 1900, 1914, 1920, 1930, 1938, 1945]); // tools/build_africa_maps.py, build_1914_map.py, build_1920_map.py, build_1930s_maps.py, build_late_1800s_maps.py, build_1945_map.py
const DATASET_URL = 'https://github.com/aourednik/historical-basemaps';
const enWikiUrl = (title) => (title ? `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}` : null);

function setSource(parts) {
  const el = $('infoSource');
  const nodes = [];
  for (const p of parts.filter(Boolean)) {
    if (nodes.length) nodes.push(' · ');
    if (p.label) nodes.push(`${p.label}: `);
    nodes.push(p.href
      ? Object.assign(document.createElement('a'), { href: p.href, target: '_blank', rel: 'noopener', textContent: p.text })
      : document.createTextNode(p.text));
  }
  el.replaceChildren(...(nodes.length ? [Object.assign(document.createElement('span'), { className: 'src-k', textContent: t('source.title') }), ' ', ...nodes] : []));
  el.hidden = !nodes.length;
}

/** The Wikipedia part of a card's sources: the article in the page's language once it is known. */
function wikiSource(title, loc) {
  if (!title && !loc) return null;
  return { label: t('source.wikipedia'), text: `«${loc?.title || title}»`, href: loc?.url || enWikiUrl(title) };
}

function bordersSource(year, p) {
  if (year == null) return null;
  let text = t('source.mapOf', { year: fmtGreg(year) });
  if (BUILT_MAPS.has(year)) text += ` ${t('source.built')}`;
  else if (PATCHED_MAPS.has(year)) text += ` ${t('source.patched')}`;
  else if (REDRAWN_MAPS.has(year)) text += ` ${t('source.redrawn')}`;
  const parts = [{ label: t('source.borders'), text: `historical-basemaps${listSep()}${text}`, href: DATASET_URL }];
  if (p?.FIX_WHY) parts.push({ label: t('source.name'), text: t('source.nameFix') });
  return parts;
}

function sourcesFor(open, loc) {
  if (!open) return [];
  if (open.kind === 'item') return [wikiSource(open.item.wiki, loc), { label: t('source.dates'), text: t('source.datesText') }];
  if (open.kind === 'polity') {
    const p = open.props || {};
    const rulers = rulerListFor(open.name);
    return [...bordersSource(state.borderYear, p), wikiSource(wikiTitleFromProps(p) || open.name, loc),
      rulers?.length ? { label: t('source.rulers'), text: t('source.rulersText') } : null];
  }
  if (open.kind === 'here') return bordersSource(state.borderYear) ? [{ label: t('source.borders'), text: 'historical-basemaps', href: DATASET_URL }, { label: t('source.places'), text: t('source.placesText') }] : [];
  const place = open.place;
  const extra = open.kind === 'city' && place.pop ? { label: t('source.pop'), text: t('source.popText') }
    : open.kind === 'region' && place.kind === 'occupied' && place.start > 1946 ? { label: t('source.law'), text: t('source.lawText') }
    : open.kind === 'region' && place.kind === 'nsgt' ? { label: t('source.law'), text: t('source.nsgtText') }
    : null;
  return [wikiSource(place?.wiki, loc), extra];
}

const renderSource = (loc) => setSource(sourcesFor(state.open, loc));

// ------------------------------------------------------------------ report a mistake

// A reader who finds a mistake on a card can say so. On Cloudflare the report is emailed to the
// atlas's owner (worker/index.js). Where that is not set up it opens as a new issue of the GitHub
// project named by <meta name="atlas-issues"> in index.html (the reader sees it first and sends it
// from GitHub, with their own account). Without that tag, GitHub Pages names its own repository
// and anywhere else the report is copied, ready to paste.
function reportRepo() {
  const meta = document.querySelector('meta[name="atlas-issues"]')?.content?.trim();
  if (meta) return meta;
  const host = location.hostname;
  if (!host.endsWith('.github.io')) return null;
  const owner = host.split('.')[0];
  const repo = location.pathname.split('/').filter(Boolean)[0] || host;
  return `${owner}/${repo}`;
}

function reportSubject() {
  if ($('infoCard').hidden) { // from the menu: about the map itself
    return { kind: t('app.title'), what: state.borderYear == null ? t('map.noData') : t('map.bordersAsOf', { year: fmtGreg(state.borderYear) }), year: calText(fmtGreg(state.year), inCals(state.year)), link: location.href };
  }
  const at = state.open?.kind === 'here' ? ` (${$('infoDates').textContent.trim()})` : '';
  const what = $('infoTitle').textContent.trim() + at;
  return { kind: $('infoKicker').textContent.trim(), what, year: calText(fmtGreg(state.year), inCals(state.year)), link: location.href };
}

function reportText() {
  const s = reportSubject();
  const src = $('reportSrc').value.trim();
  return [
    `**${t('report.f.card')}:** ${s.kind} — ${s.what}`,
    `**${t('report.f.year')}:** ${s.year}`,
    `**${t('report.f.link')}:** ${s.link}`,
    `**${t('report.f.lang')}:** ${lang()}`,
    '',
    `**${t('report.f.what')}:**`,
    $('reportText').value.trim(),
    '',
    src ? `**${t('report.f.source')}:** ${src}` : '',
  ].join('\n').trim();
}

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* fall back below */ }
  const ta = Object.assign(document.createElement('textarea'), { value: text });
  ta.style.position = 'fixed'; ta.style.opacity = '0';
  document.body.append(ta);
  ta.select();
  const ok = document.execCommand('copy');
  ta.remove();
  return ok;
}

/** Can this host email reports? Asked when the window opens; only a yes is remembered. */
let canMail = false;
async function askMail() {
  if (canMail) return true;
  try {
    const r = await fetch('/api/report', { cache: 'no-store', signal: AbortSignal.timeout(4000) });
    canMail = r.ok && (await r.json()).on === true;
  } catch { /* no such address, or no connection */ }
  return canMail;
}

/** Emails the report; gives null when it went, else the message to show. */
async function mailReport() {
  const s = reportSubject();
  try {
    const r = await fetch('/api/report', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(20000),
      body: JSON.stringify({
        text: $('reportText').value.trim(), source: $('reportSrc').value.trim(), extra: $('reportExtra').value,
        kind: s.kind.slice(0, 200), what: s.what.slice(0, 300), year: s.year.slice(0, 200), link: s.link.slice(0, 1000), lang: lang(),
      }),
    });
    if (r.ok && (await r.json()).ok) return null;
    return t(r.status === 429 ? 'report.tooMany' : 'report.sendFailed');
  } catch {
    return t('report.sendFailed');
  }
}

function bindReport() {
  const dlg = $('reportDlg');
  const how = (text, error = false) => {
    $('reportHow').textContent = text;
    $('reportHow').classList.toggle('is-error', error);
  };
  let sending = false;
  $('infoReport').addEventListener('click', () => {
    const s = reportSubject();
    $('reportAbout').textContent = `${s.kind} — ${s.what} · ${s.year}`;
    const show = (mail) => {
      const repo = reportRepo();
      how(t(mail ? 'report.howMail' : repo ? 'report.howGithub' : 'report.howCopy'));
      $('reportSend').textContent = t(mail ? 'report.sendMail' : repo ? 'report.send' : 'report.copySend');
      $('reportCopy').hidden = !mail && !repo;
      $('reportSend').disabled = sending;
    };
    if (sending || canMail) show(canMail);
    else {
      // until the host has answered, the reader can already write
      how('');
      $('reportSend').textContent = t('report.sendMail');
      $('reportSend').disabled = true;
      askMail().then(show);
    }
    dlg.showModal();
    $('reportText').focus();
  });
  $('hereBlankBtn').addEventListener('click', () => $('infoReport').click());
  $('reportClose').addEventListener('click', () => dlg.close());
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
  dlg.addEventListener('close', () => $('infoReport').focus({ preventScroll: true }));
  $('reportCopy').addEventListener('click', async () => {
    if (!$('reportText').reportValidity()) return;
    toast(t(await copyText(reportText()) ? 'report.copied' : 'report.copyFailed'));
  });
  $('reportForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (sending) return;
    if (canMail) {
      sending = true;
      $('reportSend').disabled = true;
      how(t('report.sending'));
      const problem = await mailReport();
      sending = false;
      $('reportSend').disabled = false;
      if (problem) { how(problem, true); if (!dlg.open) toast(problem, 4000); return; } // the text stays, to try again or copy
      $('reportText').value = '';
      $('reportSrc').value = '';
      dlg.close();
      toast(t('report.sent'), 4000);
      return;
    }
    const repo = reportRepo();
    const body = reportText();
    if (!repo) {
      toast(t(await copyText(body) ? 'report.copied' : 'report.copyFailed'));
      dlg.close();
      return;
    }
    const s = reportSubject();
    const q = new URLSearchParams({ title: `${t('report.issue')}: ${s.what} (${fmtGreg(state.year)})`, body });
    window.open(`https://github.com/${repo}/issues/new?${q}`, '_blank', 'noopener');
    dlg.close();
    $('reportText').value = '';
    $('reportSrc').value = '';
  });
}

// ------------------------------------------------------------------ what happened here?

// Right-click (or press and hold) any spot, or use the map's "What happened here?" button: the
// card lists the states that held the spot on every border map (data/here, tools/build_here.py)
// and the people, events, battles, monuments, discoveries and cities nearby, in time order.
const HERE_CELL = 0.25;
const HERE_TILE = 10;
const hereTiles = new Map();
let hereNames = null;

function hereTile(lat, lng) {
  const key = `${Math.floor(lat / HERE_TILE) * HERE_TILE}_${Math.floor(lng / HERE_TILE) * HERE_TILE}`;
  if (!hereTiles.has(key)) {
    const p = fetch(`data/here/${key}.json`).then((r) => (r.ok ? r.json() : {}));
    hereTiles.set(key, p);
    p.catch(() => hereTiles.delete(key));
  }
  return hereTiles.get(key);
}

/** The states that held a spot: [{ from, to, name }] (to: the year of the next map, or null). */
async function heldAt(lat, lng) {
  hereNames ??= fetch('data/here/names.json').then((r) => r.json());
  const [names, tile] = await Promise.all([hereNames, hereTile(lat, lng)]);
  const per = HERE_TILE / HERE_CELL;
  const row = Math.floor((lat + 90) / HERE_CELL) % per;
  const col = Math.floor((lng + 180) / HERE_CELL) % per;
  const runs = tile[`${row},${col}`] || [];
  const out = [];
  for (let i = 0; i < runs.length; i += 2) {
    const k = runs[i]; const n = runs[i + 1];
    const next = runs[i + 2];
    out.push({ from: state.snapshots[k]?.year, to: next != null ? state.snapshots[next]?.year : null, name: n >= 0 ? names[n] : null });
  }
  return out.filter((x) => x.from != null);
}

/**
 * As heldAt, but a coastal city that the coarse coastlines put in the sea takes the nearest land
 * square (rings of quarter degrees, up to about 60 km).
 */
async function heldNear(lat, lng) {
  const named = (h) => h.some((x) => x.name);
  for (let ring = 0; ring <= 2; ring++) {
    for (let i = -ring; i <= ring; i++) {
      for (let j = -ring; j <= ring; j++) {
        if (Math.max(Math.abs(i), Math.abs(j)) !== ring) continue;
        const h = await heldAt(lat + i * HERE_CELL, lng + j * HERE_CELL);
        if (named(h)) return h;
      }
    }
  }
  return [];
}

const kmBetween = (a, b) => {
  const r = Math.PI / 180;
  return 6371 * Math.acos(Math.min(1, Math.sin(a.lat * r) * Math.sin(b.lat * r) + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.cos((a.lng - b.lng) * r)));
};

function nearThings(at, km) {
  const out = [];
  const add = (x, k, id, type, name, extra = {}) => {
    if (x.lat == null || x.lng == null) return;
    const d = kmBetween(at, x);
    if (d <= km) out.push({ start: x.start, end: x.end, k, id, type, name, d, ...extra });
  };
  for (const it of state.items) add(it, 'i', it.id, `${t(`type.${it.type}`)} · ${t(`cat.${it.cat}`)}`, pick(it.name), { glyph: CAT_GLYPH[it.cat] });
  for (const b of state.places.battles) if (!b.event) add(b, 'b', b.id, t('type.battle'), pick(b.name), { glyph: '⚔' });
  for (const m of state.places.monuments) add(m, 'm', m.id, t(`type.monument.${monumentKind(m, state.year)}`), pick(m.name), { glyph: '⌂' });
  for (const x of state.places.discoveries) if (!x.event) add(x, 'd', x.id, placeKindName(x, 'discovery'), pick(x.name), { glyph: '✦' });
  for (const c of state.places.cities) add(c, 'c', c.id, t('type.city'), cityName(c, state.year), { glyph: '●' });
  return out.sort((a, b) => a.start - b.start || a.d - b.d);
}

function hereRadius() {
  const z = globe?.on ? Math.log2(globe.zoom) + 2.5 : atlas.map.getZoom();
  return Math.round(Math.min(600, Math.max(60, 4500 / 2 ** (z - 1.5))));
}

const listSep = () => (['ar', 'fa', 'ur'].includes(lang()) ? '، ' : ', ');
const deg = (v) => num(Math.round(Math.abs(v) * 100) / 100);
const fmtCoord = (lat, lng) => `${deg(lat)}° ${t(lat >= 0 ? 'here.n' : 'here.s')}${listSep()}${deg(lng)}° ${t(lng >= 0 ? 'here.e' : 'here.w')}`;

async function openHere(at, { history: h = 'push', focus = true, km = null } = {}) {
  setHerePick(false);
  const spot = { lat: Math.round(at.lat * 100) / 100, lng: Math.round((((at.lng + 540) % 360) - 180) * 100) / 100 };
  const radius = km ?? hereRadius();
  state.open = { kind: 'here', at: spot, km: radius };
  if (h) commitHash(h);
  atlas.select(null);
  globe?.select(null);
  atlas.highlightPlace(null);
  atlas.setHereMark([spot.lat, spot.lng]);
  setHereBtn(null);
  globe?.setMark(spot);
  clearLife();
  for (const id of ['infoReligion', 'infoRulers', 'infoNames', 'infoBattle', 'infoDisc', 'infoGoods', 'infoPop', 'infoStops', 'infoRel', 'infoMedia', 'infoLink', 'infoCredit']) $(id).hidden = true;
  $('infoMedia').replaceChildren();
  $('infoExtract').textContent = '';
  $('infoKicker').textContent = t('here.kicker');
  const title = () => {
    const f = atlas.featureAt(spot);
    const blank = !f && atlas.blankAt(spot);
    $('infoTitle').textContent = f ? nameOf(f.properties.NAME) : t(blank ? 'blank.name' : 'here.title');
    $('hereBlank').hidden = !blank;
    if (blank) $('hereBlankText').textContent = t('blank.note', { year: fmtGreg(state.borderYear) });
  };
  title();
  state.open.retitle = title; // the year's map changes: the state there now
  // the borders of a page just opened may still be on their way
  state.bordersReady.then(() => { if (state.open?.at === spot) title(); }, () => {});
  $('infoDates').textContent = fmtCoord(spot.lat, spot.lng);
  $('infoDays').hidden = true;
  $('infoDesc').textContent = '';
  $('infoHere').hidden = false;
  $('hereHeld').replaceChildren(Object.assign(document.createElement('li'), { className: 'here-wait', textContent: t('here.loading') }));
  $('infoHere').querySelector('.here-strip').hidden = true;
  renderNear();
  renderSource();
  showCard(focus);
  setTimeout(() => { if (state.open?.kind === 'here') atlas.reveal([spot.lat, spot.lng]); }, 300);

  let held = [];
  try { held = await heldAt(spot.lat, spot.lng); } catch { /* offline and never fetched */ }
  if (state.open?.kind !== 'here' || state.open.at !== spot) return;
  state.open.held = held;
  renderHeld();
}

/** A city card's states over time: the same strip as What happened here?, for the city's own spot. */
let cityHeldToken = 0;
async function renderCityHeld(place) {
  const box = $('cityHeld');
  if (!place || place.lat == null) { box.hidden = true; box.dataset.city = ''; return; }
  const token = ++cityHeldToken;
  if (box.dataset.city !== place.id) {
    box.hidden = true;
    let held;
    try { held = await heldNear(place.lat, place.lng); } catch { return; }
    if (token !== cityHeldToken || state.open?.place !== place) return;
    box.dataset.city = place.id;
    box.held = held;
  }
  const held = box.held || [];
  box.hidden = !held.length;
  renderHeldStrip(held, box);
  const now = held.find((x) => x.from <= state.year && (x.to == null || state.year < x.to));
  $('cityHeldNow').textContent = t('city.heldNow', { year: fmtGreg(state.year), name: now?.name ? nameOf(now.name) : t('here.noState') });
}

/** The spot's states as one strip on the timeline's own scale (older to the right in Arabic, as the timeline). */
function renderHeldStrip(held, root) {
  const pos = (y) => Math.max(0, Math.min(1, yearToPos(Math.max(MIN_YEAR, Math.min(MAX_YEAR, y)))));
  const q = (c) => root.querySelector(c);
  root.querySelector('.here-strip').hidden = !held.length;
  q('.here-bars').replaceChildren(...held.map((x) => {
    const a = pos(x.from); const b = pos(x.to ?? MAX_YEAR);
    const bar = document.createElement('span');
    bar.className = x.name ? 'here-bar' : 'here-bar here-gap';
    bar.style.insetInlineStart = `${a * 100}%`;
    bar.style.width = `${Math.max(0.4, (b - a) * 100)}%`;
    if (x.name) bar.style.setProperty('--hue', polityHue(x.name));
    bar.title = `${x.name ? nameOf(x.name) : t('here.noState')} · ${x.to == null ? t('info.since', { year: fmtGreg(x.from) }) : fmtSpan(x.from, x.to).g}`;
    bar.addEventListener('click', () => timeline.setYear(x.from, 'jump'));
    return bar;
  }));
  q('.here-now').style.insetInlineStart = `${pos(state.year) * 100}%`;
  q('.here-ticks').replaceChildren(...[-3000, 1, 1000, 1500, 1900].map((y) => {
    const tk = document.createElement('span');
    tk.style.insetInlineStart = `${pos(y) * 100}%`;
    tk.textContent = y < 1000 ? fmtGreg(y) : num(y); // the later ones stand close together
    return tk;
  }));
}

function renderHeld() {
  const held = state.open?.held || [];
  renderHeldStrip(held, $('infoHere'));
  const ul = $('hereHeld');
  if (!held.length) { ul.replaceChildren(Object.assign(document.createElement('li'), { className: 'here-wait', textContent: t('here.none') })); return; }
  ul.replaceChildren(...held.map((x) => {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'here-run';
    const now = state.year >= x.from && (x.to == null || state.year < x.to);
    if (now) b.setAttribute('aria-current', 'true');
    if (!x.name) b.classList.add('here-empty');
    const span = x.to == null ? t('info.since', { year: fmtGreg(x.from) }) : fmtSpan(x.from, x.to).g;
    b.innerHTML = '<span class="here-years"></span><span class="here-name"></span>';
    b.firstChild.textContent = span;
    b.lastChild.textContent = x.name ? nameOf(x.name) : t('here.noState');
    if (x.name) b.style.setProperty('--hue', polityHue(x.name));
    b.addEventListener('click', () => {
      if (!now) timeline.setYear(x.from, 'jump');
    });
    li.append(b);
    return li;
  }));
}

function renderNear(all = false) {
  const o = state.open;
  if (o?.kind !== 'here') return;
  const list = nearThings(o.at, o.km);
  $('hereNearTitle').textContent = t('here.near', { km: num(o.km) });
  const shown = all ? list : list.slice(0, 30);
  const ul = $('hereNear');
  ul.replaceChildren(...(shown.length ? shown.map((x) => {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'here-thing';
    b.innerHTML = '<span class="here-glyph" aria-hidden="true"></span><span class="here-years"></span><span class="here-name"></span><span class="here-type"></span>';
    b.children[0].textContent = x.glyph || '•';
    const sp = fmtSpan(x.start, x.k === 'i' ? x.end : x.k === 'c' ? null : x.end);
    b.children[1].textContent = calLead(sp.g, sp.alt);
    b.children[2].textContent = x.name;
    b.children[3].textContent = x.type;
    b.addEventListener('click', () => openFav({ k: x.k, id: x.id, y: x.start }));
    li.append(b);
    return li;
  }) : [Object.assign(document.createElement('li'), { className: 'here-wait', textContent: t('here.nothing') })]));
  $('hereMore').hidden = all || list.length <= shown.length;
  $('hereMore').textContent = t('here.more', { n: num(list.length) });
}

function setHerePick(on) {
  state.herePick = on;
  document.body.classList.toggle('here-picking', on);
  atlas.hereBtn?.setAttribute('aria-pressed', String(on));
  if (on) toast(t('here.pick'));
}

function bindHere() {
  atlas.map.on('contextmenu', (e) => { e.originalEvent?.preventDefault?.(); openHere(e.latlng); });
  atlas.map.on('click', (e) => { if (state.herePick) openHere(e.latlng); });
  $('hereMore').addEventListener('click', () => renderNear(true));
  $('infoHereBtn').addEventListener('click', () => {
    const [lat, lng] = $('infoHereBtn').dataset.at.split(',').map(Number);
    if (Number.isFinite(lat)) openHere({ lat, lng }, { km: 100 });
  });
  document.addEventListener('keydown', (e) => {
    if (!state.herePick) return;
    if (e.key === 'Escape') setHerePick(false);
    // keyboard: the middle of the map
    if (e.key === 'Enter' && !e.target.closest('input, textarea, select, button, a')) {
      e.preventDefault();
      const c = globe?.on ? { lat: globe.lat, lng: globe.lng } : atlas.map.getCenter();
      openHere(c);
    }
  });
}

// ------------------------------------------------------------------ 3D globe

let globe = null;
let catColors = null;

let globeCss = null;
function globeColors() {
  const dark = document.documentElement.dataset.theme === 'dark'; // the page's colours now (paper gets day colours)
  if (globeCss?.dark !== dark) {
    const css = getComputedStyle(document.documentElement);
    const v = (k, d) => css.getPropertyValue(k).trim() || d;
    globeCss = {
      dark,
      route: { trade: v('--route-trade', '#8a3f12'), sea: v('--route-sea', '#1d5a8a'), pilgrimage: v('--route-pilgrimage', '#1f7246') },
      journey: { journey: v('--journey', '#0b6b6b'), campaign: v('--campaign', '#b3122e') },
      region: { crusader: v('--region-crusader', '#8c1d2c'), state: v('--region-state', '#4a2c7a'), occupied: v('--region-occupied', '#b3261e'), nsgt: v('--region-nsgt', '#8a5a00') },
      pointBg: { battle: v('--cat-war', '#a33a2a'), monument: v('--cat-culture', '#a06a1c'), discovery: v('--cat-science', '#2f6f8f') },
      city: dark ? '#f3e7cf' : '#fffaf0', cityRing: dark ? '#0d0a07' : '#3a2c1e', casing: dark ? '#0d0a07' : '#fff7e6',
      tour: v('--tour', '#9b1d64'),
    };
  }
  return { ...globeCss, lineW: atlas?.thick ? 2.4 : 1.2, relFill: globeRelFill(dark), relAlpha: dark ? 0.6 : 0.68,
    blank: state.filters.blank && !atlas?.relMode ? (dark ? '#565a60' : '#adb0b3') : null,
    // the sky behind the globe, as in the page (style.css .globe), for saved pictures
    sky: dark ? ['#121a28', '#080b12', '#040508'] : ['#4a5a6e', '#2b3546', '#1b2230'], ...(dark ? {
    // as the flat map at night: deep fills, light borders in each state's own hue, a dark sea
    sea: '#122635', land: '#2c2820', line: 'rgba(255,255,255,.3)', stroke: (h) => (atlas?.thick ? '#fff3d6' : `hsl(${h} 45% 82% / .85)`),
    fill: (h) => `hsl(${h} 42% 40% / .88)`, reliefAlpha: 0.9, light: 0.04,
    label: '#f3e9d4', halo: 'rgba(8,10,16,.82)', glow: 'rgba(120,170,230,.28)', rim: 'rgba(0,0,0,.62)', select: '#ffd27a',
  } : {
    sea: '#a7c6d6', land: '#efe6d0', line: 'rgba(40,30,20,.5)', stroke: (h) => (atlas?.thick ? '#1c1510' : `hsl(${h} 40% 20% / .85)`),
    fill: (h) => `hsl(${h} 52% 66% / .85)`, light: 0.1,
    label: '#241b12', halo: 'rgba(255,255,255,.85)', glow: 'rgba(110,160,210,.45)', rim: 'rgba(10,20,40,.38)', select: '#9a4f1c',
  }) };
}

/** With the religions layer on: a state's fill on the globe by its religion in year y (null: none listed). */
function globeRelFill(dark) {
  if (!atlas?.relMode || !state.religions) return null;
  return (name, y) => {
    const r = religionAt(name, y);
    return r ? r.color : (dark ? 'rgba(120,120,120,.18)' : 'rgba(136,136,136,.12)');
  };
}

function globePoints() {
  if (!globe?.on) return;
  catColors = null;
  const css = getComputedStyle(document.documentElement);
  catColors = Object.fromEntries(Object.keys(CAT_GLYPH).map((c) => [c, css.getPropertyValue(`--cat-${c}`).trim() || '#9a4f1c']));
  globe.setPlaces(visiblePlaces(state.year));
  const asBattles = battleEvents();
  globe.setPoints(visibleItems(state.year).filter(({ item }) => !asBattles?.has(item.id)).map(({ item, fade }) => ({
    lat: item.lat, lng: item.lng, item, fade, color: catColors[item.cat], label: pick(item.name),
  })));
}

function makeGlobe() {
  const g = new Globe(atlas.map.getContainer(), {
    nameOf,
    isPeople,
    tipFor: (name, year) => atlas.tipFor(name, year ?? state.year),
    // the compare divider of the flat map, which stays over the globe
    split: () => (atlas.cmp ? { x: atlas.map.getSize().x * atlas.cmp.frac, mainLeft: document.documentElement.dir !== 'rtl' } : null),
    colors: globeColors,
    blankTip: () => (state.filters.blank ? t('blank.name') : ''),
    year: () => state.year,
    labels: { role: t('globe.role'), help: t('globe.help') },
    onItem: (it) => openItem(it, { focus: true }),
    onPlace: (p, kind, at) => {
      const ev = (kind === 'battle' || kind === 'discovery') && p.event && state.items.find((it) => it.id === p.event);
      if (ev) openItem(ev, { focus: true });
      else openPlace(p, kind, { focus: true, at });
    },
    openPlace: () => state.open?.place || null,
    picking: () => state.herePick,
    onTourStop: (i) => goTourStop(i),
    hidePoints: () => document.body.classList.contains('quiz-nomarks'),
    // zoomed in on the globe: the detailed border map, as on the flat map
    onZoom: () => { if (state.borderLo && !wantLo()) updateBorders(); },
    relief: { big: 'assets/relief.jpg', small: 'assets/relief-2k.jpg' },
    // keep clear of the side panel (not the card, so the globe stays put as cards open)
    inset: () => {
      const M = atlas.map.getContainer().getBoundingClientRect();
      const P = $('sidePanel').getBoundingClientRect();
      const pad = { left: 0, right: 0, top: 0, bottom: 0 };
      // on phones the card is a sheet across the bottom: the globe moves up above it
      const C = $('infoCard').hidden ? null : $('infoCard').getBoundingClientRect();
      if (C && C.width > M.width * 0.6) pad.bottom = Math.min(M.height * 0.6, Math.max(0, M.bottom - C.top));
      if (document.body.classList.contains('panel-hidden') || !P.width) return pad;
      if (P.width > M.width * 0.6) {
        if (P.top > M.top + M.height / 2) pad.bottom = Math.max(pad.bottom, Math.min(M.height * 0.6, M.bottom - P.top));
        return pad;
      }
      if (P.left + P.width / 2 < M.left + M.width / 2) pad.left = Math.max(0, P.right - M.left);
      else pad.right = Math.max(0, M.right - P.left);
      return pad;
    },
    onClick: (ll, f) => {
      if (state.herePick) { openHere(ll); return; }
      if (f) openPolity(f, { focus: true });
      else if (!(state.tour || state.quiz) && atlas.blankAt(ll)) openHere(ll);
      else closeCard();
    },
    onContext: (ll) => openHere(ll),
  });
  // a phone's card sheet pulled up or down: the globe follows
  new MutationObserver(() => setTimeout(() => { if (g.on) g.draw(); }, 280)).observe($('infoCard'), { attributes: true, attributeFilter: ['data-sheet'] });
  atlas.onCompareMove = () => { if (g.on) g.drawSoon(); };
  L.DomEvent.disableClickPropagation(g.el);
  L.DomEvent.disableScrollPropagation(g.el);
  // the zoom buttons zoom the globe while it is shown
  for (const k of ['zoomIn', 'zoomOut']) {
    const own = atlas.map[k].bind(atlas.map);
    atlas.map[k] = (...a) => (globe?.on ? (globe.zoomBy(k === 'zoomIn' ? 1.5 : 1 / 1.5), atlas.map) : own(...a));
  }
  // the land of today's map under every year's states, so unclaimed land is not drawn as sea
  const today = state.snapshots.at(-1);
  if (today) fetchBorders(today, { lo: true }).then((gj) => g.setLand(gj)).catch(() => {});
  return g;
}

function setGlobe(on) {
  if (on === Boolean(globe?.on)) return;
  if (on) {
    globe ??= makeGlobe();
    globe.setCompare(state.compare != null && state.compareGj ? { geojson: state.compareGj, year: state.compare } : null);
    globe.setBorders(state.borderGj);
    const c = atlas.map.getCenter();
    globe.show({ lat: c.lat, lng: c.lng, zoom: 2 ** (atlas.map.getZoom() - 3) });
    globe.select(state.open?.kind === 'polity' ? state.open.name : null);
    globe.setMark(state.open?.kind === 'here' ? state.open.at : null);
    globePoints();
    globe.setSpin(Boolean(state.playing));
  } else if (globe) {
    const v = globe.hide();
    atlas.map.setView([v.lat, v.lng], Math.min(10, Math.max(2, Math.round((Math.log2(v.zoom) + 3) * 2) / 2)), { animate: false });
  }
  document.body.classList.toggle('globe-on', on);
  atlas.globeOn = on;
  atlas.globeBtn?.setAttribute('aria-pressed', String(on));
  try { localStorage.setItem('atlas.globe', on ? '1' : '0'); } catch { /* private mode */ }
  if (on) globe.canvas.focus({ preventScroll: true });
}

// ------------------------------------------------------------------ about

/** The first visit's invitation. Any choice closes it, and so does starting to use the atlas. */
// How much the atlas holds (data/stats.json, counted by tools/build_site_data.py).
const STATS = ['people', 'women', 'events', 'states', 'maps', 'rulers', 'cities', 'battles', 'monuments', 'discoveries', 'tours', 'languages'];
const STATS_FEW = ['people', 'events', 'states', 'maps'];
let statsData = null;
const loadStats = () => (statsData ??= fetch('data/stats.json').then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }).catch((e) => { statsData = null; throw e; }));

/** One figure and its name; a list reads the name first, the style puts the figure on top. */
function statCell(name, value) {
  const div = document.createElement('div');
  const dt = document.createElement('dt'); dt.textContent = name;
  const dd = document.createElement('dd'); dd.textContent = num(value);
  div.append(dt, dd);
  return div;
}

async function renderStats() {
  const s = await loadStats().catch(() => null); // offline before the first save: no figures, no gap
  if (!s) return;
  const cells = (keys) => keys.map((k) => statCell(t(`stats.${k}`), s[k]));
  $('welcomeStats').replaceChildren(...cells(STATS_FEW));
  $('aboutStatsAll').replaceChildren(...cells(STATS));
  const max = Math.max(...Object.values(s.cats));
  $('aboutStatsCats').replaceChildren(...Object.entries(s.cats).map(([c, n]) => {
    const row = statCell(t(`cat.${c}`), n);
    const bar = document.createElement('span');
    bar.className = 'stats-bar'; bar.setAttribute('aria-hidden', 'true');
    bar.style.setProperty('--w', n / max);
    row.lastChild.prepend(bar);
    return row;
  }));
  $('welcomeStats').hidden = $('aboutStats').hidden = false;
}
onLangChange(() => { if (statsData) renderStats(); });

function showWelcome() {
  const box = $('welcome');
  renderStats();
  const close = () => {
    box.hidden = true;
    document.removeEventListener('pointerdown', outside, true);
    document.removeEventListener('keydown', esc, true);
  };
  const outside = (e) => { if (!box.contains(e.target)) close(); };
  const esc = (e) => { if (e.key === 'Escape') close(); };
  $('welcomeTour').addEventListener('click', () => { close(); atlas.onTours(); });
  $('welcomeExplore').addEventListener('click', () => { close(); atlas.map.getContainer().focus({ preventScroll: true }); });
  document.addEventListener('pointerdown', outside, true);
  document.addEventListener('keydown', esc, true);
  box.hidden = false;
}

function setupHelp() {
  const dlg = $('helpDlg');
  $('helpBtn').addEventListener('click', () => { writeStore('atlas.helpSeen', true); dlg.showModal(); });
  $('helpClose').addEventListener('click', () => dlg.close());
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
  dlg.addEventListener('close', () => { if (!$('keysHelp').open && !$('about').open) $('helpBtn').focus(); });
  $('helpKeys').addEventListener('click', () => { dlg.close(); $('keysHelp').showModal(); });
  $('helpAbout').addEventListener('click', () => { dlg.close(); renderStats(); $('about').showModal(); });
  // On a first visit, once: an invitation to a tour (not over a shared link to a card, tour or quiz).
  if (!readStore('atlas.helpSeen', false) && !/[#&](i|tour|quiz|p|d|c)=/.test(location.hash)) {
    writeStore('atlas.helpSeen', true);
    showWelcome();
  }
}

function setupAbout() {
  const dlg = $('about');
  $('aboutBtn').addEventListener('click', () => { renderStats(); dlg.showModal(); });
  $('aboutClose').addEventListener('click', () => dlg.close());
  // A click on the dimmed backdrop (outside the box) closes it too.
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
  dlg.addEventListener('close', () => $('aboutBtn').focus());
}

// ------------------------------------------------------------------ installable, offline

function setupApp() {
  window.addEventListener('offline', () => toast(t('app.offline')));
  window.addEventListener('online', () => toast(t('app.online')));

  let prompt = null;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    prompt = e;
    $('installBtn').hidden = false;
  });
  $('installBtn').addEventListener('click', async () => {
    if (!prompt) return;
    prompt.prompt();
    await prompt.userChoice.catch(() => null);
    prompt = null;
    $('installBtn').hidden = true;
  });
  window.addEventListener('appinstalled', () => { $('installBtn').hidden = true; });

  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.register('sw.js').then(async () => {
    const reg = await navigator.serviceWorker.ready;
    // Save the border maps for offline use, unless the connection is metered or slow, and only once the
    // first map is drawn and the page is quiet, so a first visit is not slowed down. The first visit saves
    // the light world-view copies (about 4 MB); later visits on a fast connection add the full maps
    // (about 7 MB) and the globe's relief picture. Maps looked at are saved as they load in any case.
    const c = navigator.connection;
    if (c?.saveData || /2g/.test(c?.effectiveType || '')) return;
    let visits = 1;
    try { visits = Number(localStorage.getItem('atlas.visits') || 0) + 1; localStorage.setItem('atlas.visits', String(visits)); } catch { /* */ }
    const fast = !/3g/.test(c?.effectiveType || '') && c?.type !== 'cellular';
    setTimeout(() => whenIdle(() => {
      const dirs = visits > 1 && fast ? ['lo/', ''] : ['lo/'];
      const urls = dirs.flatMap((dir) => state.snapshots.map((s) => new URL(state.borderUrls[0] + dir + s.file, location.href).href));
      // the globe's relief picture, for the screen size the globe will use
      if (visits > 1 && fast) urls.push(new URL(Math.min(screen.width, screen.height) > 700 ? 'assets/relief.jpg' : 'assets/relief-2k.jpg', location.href).href);
      reg.active?.postMessage({ type: 'cache-borders', urls });
    }), 15000);
  }).catch((err) => console.warn('service worker', err));
}

boot().catch((err) => {
  console.error(err);
  document.body.insertAdjacentHTML('beforeend', `<div class="fatal">${String(err)}</div>`);
});
