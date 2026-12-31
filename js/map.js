// The Leaflet map: base tiles, polity borders for the current snapshot,
// readable polity labels (collision-avoided), and person/event markers.

/* global L */
import { t, dir, num } from './i18n.js';
import { compareMaps } from './morph.js';

const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// Portraits (42px and their ring) closer than this share one marker while the zoom is below 5.
const CLUSTER_PX = 58;
const CLUSTER_BELOW = 5;

const PHONE = matchMedia('(max-width: 600px)');

// The atlas's own tiles, made from Natural Earth's public-domain pictures by tools/build_tiles.py:
// 512 px, sharp up to map zoom 6 and enlarged beyond it.
const NE = 'Relief: <a href="https://www.naturalearthdata.com/" target="_blank" rel="noopener">Natural Earth</a>';
const BASES = Object.fromEntries(['physical', 'relief', 'plain'].map((k) => [k, {
  url: `assets/tiles/${k}/{z}/{x}/{y}.webp`,
  opts: { tileSize: 512, zoomOffset: -1, minNativeZoom: 1, maxNativeZoom: 6, attribution: NE },
}]));

export const CAT_GLYPH = {
  war: '⚔', politics: '♛', science: '✦', religion: '۞', culture: '◆', exploration: '⚓',
};

export function polityHue(name) {
  let h = 0;
  for (const c of name) h = (h * 31 + c.codePointAt(0)) >>> 0;
  return Math.round(((h * 0.6180339887) % 1) * 360);
}

// ---------- label placement (pole of inaccessibility, simplified) ----------

function ringArea(r) {
  let a = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] - r[i][0]) * (r[j][1] + r[i][1]);
  return a / 2;
}

function thin(ring, max = 160) {
  if (ring.length <= max) return ring;
  const k = Math.ceil(ring.length / max);
  return ring.filter((_, i) => i % k === 0);
}

function segDist2(px, py, a, b) {
  let x = a[0]; let y = a[1];
  let dx = b[0] - x; let dy = b[1] - y;
  if (dx !== 0 || dy !== 0) {
    const tt = ((px - x) * dx + (py - y) * dy) / (dx * dx + dy * dy);
    if (tt > 1) { x = b[0]; y = b[1]; } else if (tt > 0) { x += dx * tt; y += dy * tt; }
  }
  dx = px - x; dy = py - y;
  return dx * dx + dy * dy;
}

function signedDist(x, y, rings) {
  let inside = false;
  let min = Infinity;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a = ring[i]; const b = ring[j];
      if ((a[1] > y) !== (b[1] > y) && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
      min = Math.min(min, segDist2(x, y, a, b));
    }
  }
  return (inside ? 1 : -1) * Math.sqrt(min);
}

function polylabel(rings) {
  const outer = rings[0];
  let minX = Infinity; let minY = Infinity; let maxX = -Infinity; let maxY = -Infinity;
  for (const [x, y] of outer) {
    if (x < minX) minX = x; if (y < minY) minY = y; if (x > maxX) maxX = x; if (y > maxY) maxY = y;
  }
  const w = maxX - minX; const h = maxY - minY;
  const size = Math.min(w, h);
  if (size === 0) return [minX, minY];
  const precision = Math.max(size / 40, 0.05);
  const cell = (x, y, half) => { const d = signedDist(x, y, rings); return { x, y, h: half, d, max: d + half * Math.SQRT2 }; };
  const queue = [];
  let half = size / 2;
  for (let x = minX; x < maxX; x += size) for (let y = minY; y < maxY; y += size) queue.push(cell(x + half, y + half, half));
  let best = cell(minX + w / 2, minY + h / 2, 0);
  let guard = 0;
  while (queue.length && guard++ < 1500) {
    let bi = 0;
    for (let i = 1; i < queue.length; i++) if (queue[i].max > queue[bi].max) bi = i;
    const c = queue.splice(bi, 1)[0];
    if (c.d > best.d) best = c;
    if (c.max - best.d <= precision) continue;
    half = c.h / 2;
    queue.push(cell(c.x - half, c.y - half, half), cell(c.x + half, c.y - half, half),
      cell(c.x - half, c.y + half, half), cell(c.x + half, c.y + half, half));
  }
  return [best.x, best.y];
}

/** Where a state's name goes, and roughly how big it is (square degrees, shrunk toward the poles). */
export function featureSpot(f) {
  const info = labelInfo(f?.geometry);
  if (!info) return null;
  const { sw, ne, anchor } = info;
  return { anchor, size: (ne.lat - sw.lat) * (ne.lng - sw.lng) * Math.cos((anchor.lat * Math.PI) / 180) };
}

function labelInfo(geometry) {
  if (!geometry) return null;
  const polys = geometry.type === 'Polygon' ? [geometry.coordinates]
    : geometry.type === 'MultiPolygon' ? geometry.coordinates : [];
  if (!polys.length) return null;
  let bestPoly = null; let bestA = -1;
  for (const p of polys) {
    const a = Math.abs(ringArea(p[0]));
    if (a > bestA) { bestA = a; bestPoly = p; }
  }
  const rings = bestPoly.map((r) => thin(r));
  const [x, y] = polylabel(rings);
  let minX = Infinity; let minY = Infinity; let maxX = -Infinity; let maxY = -Infinity;
  for (const [px, py] of bestPoly[0]) {
    if (px < minX) minX = px; if (py < minY) minY = py; if (px > maxX) maxX = px; if (py > maxY) maxY = py;
  }
  return { anchor: L.latLng(y, x), sw: L.latLng(minY, minX), ne: L.latLng(maxY, maxX), ring: rings[0] };
}

// ---------------------------------------------------------------------------

// Panes that show the current year; in compare mode they are clipped to its side of the divider.
/**
 * Split a line where it crosses the 180th meridian, so a Pacific crossing goes the short way
 * across the edge of the map instead of back over the whole world.
 */
function splitDateline(pts) {
  if (!pts.length) return [];
  const out = [[pts[0]]];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    if (Math.abs(b[1] - a[1]) > 180) {
      const edge = a[1] > 0 ? 180 : -180;
      const bl = b[1] + (b[1] > a[1] ? -360 : 360);
      const lat = a[0] + ((edge - a[1]) / (bl - a[1])) * (b[0] - a[0]);
      out[out.length - 1].push([lat, edge]);
      out.push([[lat, -edge]]);
    }
    out[out.length - 1].push(b);
  }
  return out;
}

// Names on the map: the places tried for each (steps across and down from the middle of its area),
// the marks they keep clear of, and the letter spacing of the capitals (em, as in style.css).
const LABEL_STEPS = [[0, 0], [0, -1], [0, 1], [-1, 0], [1, 0], [0, -2], [0, 2], [-1, -1], [1, -1], [-1, 1], [1, 1], [-2, 0], [2, 0]];
const MARKS = '.mk-wrap:not(.is-tucked) .mk-dot, .pt-icon, .city-dot';
const LABEL_SPACING = 0.08;

const measurer = document.createElement('canvas').getContext('2d');
const widths = new Map();
/** The width of a name in the map's lettering, in em. */
function textWidth(text, light) {
  const key = `${light ? 1 : 0}${text}`;
  if (!widths.has(key)) {
    measurer.font = `${light ? 400 : 700} 100px Amiri, serif`;
    widths.set(key, measurer.measureText(text).width / 100);
  }
  return widths.get(key);
}
// widths measured before the lettering loaded are off
document.fonts?.addEventListener('loadingdone', () => widths.clear());

/** How much two boxes [x0, y0, x1, y1] overlap, in square pixels. */
const overlap = (a, b) => Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));

/**
 * Land where a border map names no state, as features of their own (properties.blank). Left out:
 * Antarctica, islets (nobody's blank: the maps skip most of them) and what a named state covers.
 */
export function blanksOf(geojson) {
  if (!geojson?.features) return [];
  if (!geojson._blanks) {
    const named = geojson.features.filter((f) => f.geometry && f.properties?.NAME).flatMap((f) => polysOf(f.geometry));
    const covered = ({ lat, lng }) => named.some((p) => insideRing({ lat, lng }, p[0]) && !p.slice(1).some((h) => insideRing({ lat, lng }, h)));
    geojson._blanks = geojson.features.filter((f) => f.geometry && !f.properties?.NAME).flatMap((f) => polysOf(f.geometry))
      .filter((p) => {
        const lats = p[0].map((q) => q[1]);
        if (Math.max(...lats) < -58) return false;
        const mid = lats.reduce((a, b) => a + b, 0) / lats.length;
        const deg = Math.abs(ringArea(p[0])) - p.slice(1).reduce((a, h) => a + Math.abs(ringArea(h)), 0);
        return deg * 12364 * Math.cos((mid * Math.PI) / 180) > BLANK_KM2;
      })
      .map((p) => ({ type: 'Feature', properties: { blank: true }, geometry: { type: 'Polygon', coordinates: p } }))
      .filter((f) => !covered(labelInfo(f.geometry).anchor));
  }
  return geojson._blanks;
}
const BLANK_KM2 = 20000;
const polysOf = (g) => (g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : []);

function insideRing({ lat, lng }, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]; const [xj, yj] = ring[j];
    if ((yi > lat) !== (yj > lat) && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

const CLIPPED_PANES = ['overlayPane', 'labels', 'routes', 'cities', 'markerPane'];

function labelsOf(geojson, feats) {
  if (!geojson._labels) {
    geojson._labels = feats.map((f) => {
      const info = labelInfo(f.geometry);
      return info && { ...info, name: f.properties.NAME };
    }).filter(Boolean);
  }
  return geojson._labels;
}

// The battle and monument marks (drawn in currentColor).
const SWORDS = '<svg viewBox="0 0 24 24" width="14" height="14"><path d="M4 3l9.5 9.5M3 4.5l1.5-1.5M20 3l-9.5 9.5M21 4.5L19.5 3M7 14l3 3M5.5 15.5l3 3M4 20l2.5-2.5M17 14l-3 3M18.5 15.5l-3 3M20 20l-2.5-2.5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>';
const BOOK = '<svg viewBox="0 0 24 24" width="14" height="14"><path d="M4 5.5C6.5 4 9.5 4 12 6c2.5-2 5.5-2 8-.5v13c-2.5-1.5-5.5-1.5-8 .5-2.5-2-5.5-2-8-.5z" fill="currentColor"/><path d="M12 6v13" stroke="#fff" stroke-width="1.2" opacity=".7"/></svg>';
const BULB = '<svg viewBox="0 0 24 24" width="14" height="14"><path d="M12 2.5a6.5 6.5 0 0 0-3.8 11.8c.6.5.8 1.1.8 1.8v.4h6v-.4c0-.7.3-1.3.8-1.8A6.5 6.5 0 0 0 12 2.5z" fill="currentColor"/><path d="M9.5 19h5M10.5 21.5h3" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
const BUILDING = '<svg viewBox="0 0 24 24" width="14" height="14"><path d="M12 2.5L2.5 8h19z" fill="currentColor"/><path d="M5 10v8M9.7 10v8M14.3 10v8M19 10v8" stroke="currentColor" stroke-width="2.2"/><path d="M3 20.5h18" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>';

// Places on the map take focus from bindKeys, not from Tab: a busy year has hundreds of them.
L.Marker.addInitHook(function onInit() {
  this.on('add', () => { const el = this.getElement(); if (el && this.options.keyboard) el.tabIndex = -1; });
});

export class AtlasMap {
  constructor(el, { nameOf, onPolityClick, onBlankClick, onItemClick, onPlaceClick, onCompare, onTours, onQuiz, onExport, onZoom, onOverlay, onDynasties, onHere, onGlobe, covers, isPeople }) {
    this.onHere = onHere;
    this.onGlobe = onGlobe;
    this.nameOf = nameOf;
    this.isPeople = isPeople || (() => false); // a people or culture rather than a state
    this.covers = covers || (() => []); // elements lying over the map (side panel, info card)
    this.onPolityClick = onPolityClick;
    this.onQuiz = onQuiz;
    this.onExport = onExport;
    this.onZoom = onZoom;
    this.onOverlay = onOverlay;
    this.onDynasties = onDynasties;
    this.onBlankClick = onBlankClick;
    this.onItemClick = onItemClick;
    this.onPlaceClick = onPlaceClick;
    this.onCompare = onCompare;
    this.onTours = onTours;
    this.showLabels = true;
    this.selected = null;
    this.markers = new Map();

    this.map = L.map(el, {
      preferCanvas: true, worldCopyJump: true, minZoom: 2, maxZoom: 10,
      zoomControl: false, zoomSnap: 0.5, maxBounds: [[-88, -400], [88, 400]],
    }).setView([30, 35], 3);
    this.map.attributionControl.setPrefix('<a href="https://leafletjs.com" target="_blank" rel="noopener">Leaflet</a>');
    this.map.attributionControl.addAttribution('Borders: <a href="https://github.com/aourednik/historical-basemaps" target="_blank" rel="noopener">historical-basemaps</a> (GPL-3.0) · Wikipedia');

    this.baseKey = localStorage.getItem('atlas.base') || 'physical';
    this.bases = {};
    this.setBase = (key) => {
      for (const [k, layer] of Object.entries(this.bases)) if (k !== key) layer.remove();
      this.bases[key].addTo(this.map);
      this.baseKey = key;
      try { localStorage.setItem('atlas.base', key); } catch { /* private mode */ }
    };
    for (const [k, b] of Object.entries(BASES)) this.bases[k] = L.tileLayer(b.url, { ...b.opts, crossOrigin: 'anonymous', className: `base-${k}` });
    this.bases[this.baseKey]?.addTo(this.map) || this.bases.physical.addTo(this.map);
    this.map.on('baselayerchange', (e) => {
      const k = Object.keys(this.bases).find((key) => this.bases[key] === e.layer);
      if (k) { this.baseKey = k; try { localStorage.setItem('atlas.base', k); } catch { /* */ } }
    });

    this.polities = this.makePolityLayer().addTo(this.map);

    this.labelPane = this.map.createPane('labels');
    this.labelPane.style.zIndex = 450;
    this.labelPane.style.pointerEvents = 'none';
    this.labels = L.layerGroup().addTo(this.map);
    // Trade and pilgrimage routes (SVG, so only the lines take clicks) and cities, under the markers.
    this.map.createPane('routes').style.zIndex = 430;
    this.map.getPane('routes').style.pointerEvents = 'none';
    this.routeRenderer = L.svg({ pane: 'routes', padding: 0.5 });
    this.map.createPane('cities').style.zIndex = 560;
    this.map.createPane('points').style.zIndex = 565;
    // Present-day borders (the 2011 map) over any year: lines and country names, fetched when first shown.
    this.map.createPane('modern').style.zIndex = 440;
    this.map.createPane('tour').style.zIndex = 600;
    this.map.getPane('tour').style.pointerEvents = 'none';
    this.map.createPane('quiz').style.zIndex = 650;
    this.map.getPane('quiz').style.pointerEvents = 'none';
    this.map.getPane('modern').style.pointerEvents = 'none';
    // Religions: an overlay with nothing on it of its own; switched on, it recolours every state by
    // its main religion in the year shown (this.religionOf, set by the page).
    this.religionLayer = L.layerGroup();
    this.religionLayer.on('add', () => this.setReligionMode(true));
    this.religionLayer.on('remove', () => this.setReligionMode(false));
    // Battles and monuments: overlays with nothing of their own; the page shows the points (setPlaces).
    // A first visit starts with fewer layers on the map; whoever has been here keeps theirs.
    try {
      if (PHONE.matches || ['atlas.helpSeen', 'atlas.visits'].every((k) => localStorage.getItem(k) == null)) {
        for (const k of ['monuments', 'discoveries', 'literature']) if (localStorage.getItem(`atlas.${k}`) == null) localStorage.setItem(`atlas.${k}`, '0');
      }
    } catch { /* private mode */ }
    this.show = {
      battles: localStorage.getItem('atlas.battles') === '1',
      monuments: localStorage.getItem('atlas.monuments') !== '0',
      discoveries: localStorage.getItem('atlas.discoveries') !== '0',
      literature: localStorage.getItem('atlas.literature') !== '0',
    };
    this.pointLayers = { battles: L.layerGroup(), monuments: L.layerGroup(), discoveries: L.layerGroup(), literature: L.layerGroup() };
    for (const [key, layer] of Object.entries(this.pointLayers)) {
      layer.on('add remove', (ev) => {
        const on = ev.type === 'add';
        if (this.show[key] === on) return;
        this.show[key] = on;
        try { localStorage.setItem(`atlas.${key}`, on ? '1' : '0'); } catch { /* private mode */ }
        this.onOverlay?.(key, on);
      });
    }
    this.modern = L.layerGroup();
    this.modern.on('add', () => { this.saveModern(true); this.loadModern(); });
    this.modern.on('remove', () => this.saveModern(false));
    // what the side panel's "More layers" switches on and off
    this.overlays = { ...this.pointLayers, religion: this.religionLayer, modern: this.modern };
    this.places = L.layerGroup().addTo(this.map);
    this.placeLayers = new Map();
    this.items = L.layerGroup().addTo(this.map);
    this.labelInfo = [];
    this.labelSpots = new Map(); // where each name last went

    this.map.on('movestart zoomstart', () => { this.moving = true; });
    this.map.on('moveend', () => { this.moving = false; });
    this.map.on('zoomend moveend', () => this.renderLabels());
    const zoomClass = () => {
      const c = this.map.getContainer();
      const z = this.map.getZoom();
      c.classList.toggle('z-low', z < 4);
      for (const n of [4, 5, 6]) c.classList.toggle(`z-ge${n}`, z >= n);
    };
    this.map.on('zoomend', () => { zoomClass(); this.layoutItems(); this.onZoom?.(); });
    zoomClass();
    this.map.on('click', () => this.select(null));
    if (localStorage.getItem('atlas.modern') === '1') this.modern.addTo(this.map);
    if (localStorage.getItem('atlas.religion') === '1') this.religionLayer.addTo(this.map);
    for (const [key, layer] of Object.entries(this.pointLayers)) if (this.show[key]) layer.addTo(this.map);
    this.bindKeys();
    this.setControls();
    PHONE.addEventListener('change', () => this.leadCtl?.setPosition(this.leadPos()));
  }

  /**
   * The map is one Tab stop (see the init hook above). Enter steps from it onto the place nearest the
   * middle, the arrows go to the next place in their direction, and Esc steps back to the map.
   */
  bindKeys() {
    const box = this.map.getContainer();
    const places = () => {
      const { x: W, y: H } = this.map.getSize();
      const out = [];
      this.map.eachLayer((m) => {
        const el = m instanceof L.Marker && m.options.keyboard && m.getElement();
        if (!el || el.classList.contains('is-tucked')) return;
        const p = this.map.latLngToContainerPoint(m.getLatLng());
        if (p.x > -W / 2 && p.y > -H / 2 && p.x < W * 1.5 && p.y < H * 1.5) out.push({ m, el, p });
      });
      return out;
    };
    const go = (x) => {
      if (!x) return;
      const pad = this.freePadding();
      this.map.panInside(x.m.getLatLng(), {
        paddingTopLeft: [pad.left + 40, pad.top + 40], paddingBottomRight: [pad.right + 40, pad.bottom + 40], animate: false,
      });
      x.el.focus({ preventScroll: true });
    };
    const nearest = (list, cost) => list.reduce((a, x) => { const c = cost(x); return c < (a?.c ?? Infinity) ? { ...x, c } : a; }, null);
    box.addEventListener('keydown', (ev) => {
      if (ev.ctrlKey || ev.metaKey || ev.altKey || document.body.classList.contains('globe-on')) return;
      if (ev.target === box) {
        // while picking a spot for "What happened here?", Enter picks it
        if (ev.key !== 'Enter' || document.body.classList.contains('here-picking')) return;
        ev.preventDefault();
        const pad = this.freePadding(); const size = this.map.getSize();
        const c = L.point((pad.left + size.x - pad.right) / 2, (pad.top + size.y - pad.bottom) / 2);
        go(nearest(places(), ({ p }) => p.distanceTo(c)));
        return;
      }
      const from = ev.target.closest?.('.leaflet-marker-icon');
      if (!from) return;
      const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[ev.key];
      if (step) {
        ev.preventDefault();
        const list = places();
        const at = list.find((x) => x.el === from)?.p;
        if (!at) return;
        go(nearest(list, ({ el, p }) => {
          if (el === from) return Infinity;
          const dx = p.x - at.x; const dy = p.y - at.y;
          const along = dx * step[0] + dy * step[1];
          const off = Math.abs(dx * step[1]) + Math.abs(dy * step[0]);
          return along > 0 && off <= along * 2 ? along + off * 2 : Infinity;
        }));
      } else if (ev.key === 'Escape') {
        ev.preventDefault();
        box.focus({ preventScroll: true });
      }
    });
  }

  leadPos() {
    return `${PHONE.matches ? 'top' : 'bottom'}${dir() === 'rtl' ? 'left' : 'right'}`;
  }

  setControls() {
    const pos = dir() === 'rtl' ? 'bottomleft' : 'bottomright';
    this.zoomCtl?.remove();
    this.layersCtl?.remove();
    this.toolsCtl?.remove();
    this.leadCtl?.remove();
    // Tours and the quiz, with their names, above the other map buttons; the rest in a small bar of icons below.
    const tools = [
      this.onTours && { key: 'toursBtn', lead: true, cls: 'tour-btn', title: t('tour.open'), on: this.onTours, pressed: false,
        svg: '<path d="M6 20V4.5M6 5h11l-2.5 3.5L17 12H6" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>' },
      this.onQuiz && { key: 'quizBtn', lead: true, cls: 'quiz-btn', title: t('quiz.open'), on: this.onQuiz, pressed: false,
        svg: '<path d="M8 4h8v5.5a4 4 0 0 1-8 0zM8 5.8H4.8c0 3 1.2 4.7 3.5 4.9M16 5.8h3.2c0 3-1.2 4.7-3.5 4.9M12 13.5V17M8.5 20h7M9.8 20c0-2 .8-3 2.2-3s2.2 1 2.2 3" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>' },
      this.onDynasties && { key: 'dynBtn', cls: 'dyn-btn', title: t('dyn.open'), on: this.onDynasties, pressed: false,
        svg: '<path d="M3.5 6.5h9M8 12h12.5M3.5 17.5h7.5M14.5 17.5h6" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/>' },
      this.onCompare && { key: 'compareBtn', cls: 'cmp-btn', title: t('compare.open'), on: this.onCompare, pressed: Boolean(this.cmp),
        svg: '<rect x="3.5" y="5" width="17" height="14" rx="2" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M12 3v18" stroke="currentColor" stroke-width="1.7"/><path d="M8.5 10l-2 2 2 2M15.5 10l2 2-2 2" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>' },
      this.onHere && { key: 'hereBtn', cls: 'here-btn', title: t('here.open'), on: this.onHere, pressed: false,
        svg: '<path d="M12 21s-6.5-6.2-6.5-11a6.5 6.5 0 0 1 13 0c0 4.8-6.5 11-6.5 11z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M12 7v3.2l2 1.3" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>' },
      this.onGlobe && { key: 'globeBtn', cls: 'globe-btn', title: t('globe.open'), on: this.onGlobe, pressed: Boolean(this.globeOn),
        svg: '<circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="1.7"/><ellipse cx="12" cy="12" rx="3.8" ry="8.5" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M3.8 9h16.4M3.8 15h16.4" fill="none" stroke="currentColor" stroke-width="1.4"/>' },
      this.onExport && { key: 'exportBtn', cls: 'export-btn', title: t('export.open'), on: this.onExport, pressed: null,
        svg: '<rect x="3.5" y="5" width="17" height="13" rx="2" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M3.8 15.5l4.6-4.4 3.4 3.1 2.6-2.3 5.8 4.6" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><circle cx="15.5" cy="8.8" r="1.4" fill="currentColor"/>' },
    ].filter(Boolean);
    this.toolList = tools;
    this.layerIcons = { battles: SWORDS, monuments: BUILDING, discoveries: BULB, literature: BOOK };
    const bar = (list, cls, position = pos) => {
      if (!list.length) return null;
      const Ctl = L.Control.extend({
        onAdd: () => {
          const box = L.DomUtil.create('div', `leaflet-bar ${cls}`);
          for (const tool of list) {
            const b = L.DomUtil.create('button', tool.cls, box);
            b.type = 'button';
            b.title = tool.title;
            b.setAttribute('aria-label', tool.title);
            if (tool.pressed == null) {
              b.setAttribute('aria-haspopup', 'menu');
              b.setAttribute('aria-expanded', 'false');
            } else b.setAttribute('aria-pressed', String(tool.pressed));
            b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${tool.svg}</svg>`;
            if (tool.lead) L.DomUtil.create('span', 'tool-label', b).textContent = tool.title;
            L.DomEvent.on(b, 'click', () => tool.on());
            this[tool.key] = b;
          }
          L.DomEvent.disableClickPropagation(box);
          return box;
        },
      });
      return new Ctl({ position }).addTo(this.map);
    };
    this.toolsCtl = bar(tools.filter((x) => !x.lead), 'tools-ctl');
    this.zoomCtl = L.control.zoom({ position: pos, zoomInTitle: t('map.zoomIn'), zoomOutTitle: t('map.zoomOut') }).addTo(this.map);
    const named = {};
    for (const k of Object.keys(this.bases)) named[t(`base.${k}`)] = this.bases[k];
    this.layersCtl = L.control.layers(named, null, { position: pos }).addTo(this.map);
    // on a phone they take the top corner, clear of the middle of the map and of the card's sheet
    this.leadCtl = bar(tools.filter((x) => x.lead), 'lead-ctl', this.leadPos());
    this.relabelModern();
    const toggle = this.layersCtl.getContainer().querySelector('.leaflet-control-layers-toggle');
    if (toggle) { toggle.title = t('map.layers'); toggle.setAttribute('aria-label', toggle.title); }
  }

  saveModern(on) {
    try { localStorage.setItem('atlas.modern', on ? '1' : '0'); } catch { /* private mode */ }
  }

  async loadModern() {
    this.modernLoad ??= fetch('data/modern.json').then((r) => r.json()).then((d) => {
      L.polyline(d.lines, {
        pane: 'modern', renderer: L.svg({ pane: 'modern', padding: 0.5 }), interactive: false,
        className: 'modern-line', weight: 1.4, dashArray: '5 4', opacity: 0.9,
      }).addTo(this.modern);
      this.modernNames = d.labels.map((l) => {
        const m = L.marker([l.lat, l.lng], {
          pane: 'modern', interactive: false, keyboard: false,
          icon: L.divIcon({ className: 'modern-wrap', iconSize: [0, 0], html: `<span class="modern-name r${l.rank}"></span>` }),
        });
        m.atlasName = l.name;
        m.on('add', () => this.relabelModern());
        return m.addTo(this.modern);
      });
      this.relabelModern();
    }).catch((err) => { this.modernLoad = null; console.error(err); });
    return this.modernLoad;
  }

  /** Country names in the current language (called again when the language changes). */
  relabelModern() {
    for (const m of this.modernNames || []) {
      const el = m.getElement()?.querySelector('.modern-name');
      if (el) el.textContent = this.nameOf(m.atlasName);
    }
  }

  /** Switch a points overlay on (from search or a link): 'battles' or 'monuments'. */
  showPoints(key) {
    if (!this.show[key]) this.pointLayers[key].addTo(this.map);
  }

  setReligionMode(on) {
    if (this.relMode === on) return;
    this.relMode = on;
    try { localStorage.setItem('atlas.religion', on ? '1' : '0'); } catch { /* private mode */ }
    this.map.getContainer().classList.toggle('religion-mode', on);
    this.onReligionMode?.(on);
    this.restyle();
  }

  /** Draw every state again (its religion may have changed with the year). */
  restyle() {
    for (const group of [this.polities, this.cmp?.layer]) group?.eachLayer((l) => group.resetStyle(l));
    if (this.selected) this.select(this.selected);
  }

  /** The tooltip of a state: its name, and its religion when the religions layer is on. */
  tipFor(name, year) {
    const r = this.relMode && this.religionOf?.(name, year);
    return r ? `${this.nameOf(name)} · ${r.label}` : this.nameOf(name);
  }

  /** Show or hide the grey on land where the border map names no state. */
  setBlanks(on) {
    this.noBlanks = !on;
    this.restyle();
  }

  styleFor(f, year) {
    if (f.properties.blank) {
      // (the religions layer has its own meaning for uncoloured land)
      const show = !this.noBlanks;
      return { stroke: false, fill: true, interactive: show, fillColor: this.dark ? '#a3a7ad' : '#5c636d', fillOpacity: !show || this.relMode ? 0 : this.dark ? 0.32 : 0.46 };
    }
    const rel = this.relMode && this.religionOf ? this.religionOf(f.properties.NAME, year) : undefined;
    const hue = polityHue(f.properties.NAME || '?');
    // Dark lines (light ones at night) with a little of the state's own hue, so neighbours stand apart
    // without relying on colour. "Thicker borders" in the menu makes them plain and wide.
    const line = this.thick
      ? { color: this.dark ? '#fff3d6' : '#1c1510', weight: 2.6, opacity: 0.95 }
      : { color: rel !== undefined ? (this.dark ? '#d9ccb0' : '#33271a') : `hsl(${hue} ${this.dark ? '45% 82%' : '40% 20%'})`, weight: 1.4, opacity: 0.85 };
    if (rel !== undefined) {
      // the religions layer: one colour per religion; a state with none listed is left almost clear
      return rel ? { ...line, fillColor: rel.color, fillOpacity: this.dark ? 0.55 : 0.62 }
        : { ...line, opacity: line.opacity * 0.7, fillColor: '#888', fillOpacity: 0.06 };
    }
    return this.dark
      ? { ...line, fillColor: `hsl(${hue} 50% 50%)`, fillOpacity: 0.36 }
      : { ...line, fillColor: `hsl(${hue} 55% 58%)`, fillOpacity: 0.38 };
  }

  setThick(on) {
    if (this.thick === on) return;
    this.thick = on;
    this.restyle();
  }

  /** Switch the border colours between the day and night themes. */
  setTheme(dark) {
    if (this.dark === dark) return;
    this.dark = dark;
    this.restyle();
  }

  select(layer) {
    if (this.selected) this.polities.resetStyle(this.selected);
    this.selected = layer;
    if (layer) layer.setStyle({ weight: this.thick ? 4.4 : 3, opacity: 1, fillOpacity: 0.6 });
  }

  /** Select the polity with this dataset NAME and fit the map to it; returns its feature or null. */
  selectByName(name, { fly = true } = {}) {
    const layers = this.polities.getLayers().filter((l) => l.feature.properties.NAME === name);
    if (!layers.length) return null;
    const bounds = L.latLngBounds([]);
    layers.forEach((l) => bounds.extend(l.getBounds()));
    // Several shapes can share a name: highlight the largest one.
    const size = (l) => { const b = l.getBounds(); return (b.getEast() - b.getWest()) * (b.getNorth() - b.getSouth()); };
    const main = layers.reduce((a, b) => (size(b) > size(a) ? b : a));
    this.select(main);
    if (!fly) return main.feature;
    // Fly on the next frame, once the caller has opened the card, so its space is left free.
    requestAnimationFrame(() => {
      const pad = this.freePadding();
      this.map.flyToBounds(bounds, {
        maxZoom: 6, duration: 0.8, animate: !reducedMotion(),
        paddingTopLeft: [pad.left + 30, pad.top + 30], paddingBottomRight: [pad.right + 30, pad.bottom + 30],
      });
    });
    return main.feature;
  }

  /** The quiz's "?" over a place (null removes it). */
  setQuizMark(latlng) {
    this.quizMarker?.remove();
    this.quizMarker = null;
    if (!latlng) return;
    this.quizMarker = L.marker(latlng, {
      pane: 'quiz', interactive: false, keyboard: false,
      icon: L.divIcon({ className: 'quiz-mark-wrap', iconSize: [0, 0], html: '<div class="quiz-mark" aria-hidden="true">?</div>' }),
    }).addTo(this.map);
  }

  /**
   * A guided tour's path: dashed arcs between its stops and a numbered badge at each
   * ({ path: [[lat, lng]…], stops: [{ lat, lng, n, title }], current }), or none (null).
   * A badge, clicked, goes to its stop (onTourStop).
   */
  setTourPath(tp) {
    this.tourLayer?.remove();
    this.tourLayer = null;
    if (!tp) return;
    const g = L.layerGroup();
    const style = { renderer: this.routeRenderer, interactive: false };
    for (const seg of splitDateline(tp.path)) {
      L.polyline(seg, { ...style, className: 'route-casing', weight: 5, opacity: 0.45, color: '#fff7e6' }).addTo(g);
      L.polyline(seg, { ...style, className: 'tour-path', weight: 2.2, opacity: 0.9, dashArray: '6 7' }).addTo(g);
    }
    tp.stops.forEach((st, i) => {
      const m = L.marker([st.lat, st.lng], {
        pane: 'tour', keyboard: false, title: st.title, riseOnHover: true,
        icon: L.divIcon({ className: 'tour-stop-wrap', iconSize: [0, 0], html: `<span class="tour-stop${i === tp.current ? ' is-current' : ''}" aria-hidden="true">${st.n}</span>` }),
      }).addTo(g);
      m.on('click', (ev) => { L.DomEvent.stopPropagation(ev); this.onTourStop?.(st.i ?? i); });
    });
    g.addTo(this.map);
    this.tourLayer = g;
  }

  /** The pin of the "What happened here?" card, or none (null). */
  setHereMark(latlng) {
    this.hereMarker?.remove();
    this.hereMarker = null;
    if (!latlng) return;
    this.hereMarker = L.marker(latlng, {
      pane: 'quiz', interactive: false, keyboard: false,
      icon: L.divIcon({ className: 'quiz-mark-wrap', iconSize: [0, 0], html: '<div class="here-mark" aria-hidden="true"></div>' }),
    }).addTo(this.map);
  }

  /** The state of the shown border map at a place ({ lat, lng }), or null. */
  featureAt({ lat, lng }, blank = false) {
    const inRing = (x, y, ring) => {
      let inside = false;
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [xi, yi] = ring[i]; const [xj, yj] = ring[j];
        if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
      }
      return inside;
    };
    const x = ((lng + 540) % 360) - 180;
    let best = null; let bestA = Infinity;
    this.polities.eachLayer((l) => {
      if (Boolean(l.feature.properties.blank) !== blank) return;
      const b = l.getBounds?.();
      if (!b || !b.contains([lat, x])) return;
      const g = l.feature.geometry;
      const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
      for (const poly of polys) {
        if (!inRing(x, lat, poly[0]) || poly.slice(1).some((h) => inRing(x, lat, h))) continue;
        const a = (b.getEast() - b.getWest()) * (b.getNorth() - b.getSouth());
        if (a < bestA) { bestA = a; best = l.feature; }
      }
    });
    return best;
  }

  /** Whether a place is on land where the shown border map names no state. */
  blankAt(at) {
    return !this.noBlanks && !this.featureAt(at) && Boolean(this.featureAt(at, true));
  }

  // How much of each map edge is hidden by the panel or the card, in pixels.
  freePadding() {
    const M = this.map.getContainer().getBoundingClientRect();
    const pad = { left: 0, right: 0, top: 0, bottom: 0 };
    for (const el of this.covers()) {
      if (!el || el.hidden || getComputedStyle(el).opacity === '0') continue;
      const R = el.getBoundingClientRect();
      const w = Math.min(R.right, M.right) - Math.max(R.left, M.left);
      const h = Math.min(R.bottom, M.bottom) - Math.max(R.top, M.top);
      if (w <= 0 || h <= 0) continue;
      if (w > M.width * 0.6) { // spans the map: it covers the top or the bottom
        if (R.top + R.height / 2 > M.top + M.height / 2) pad.bottom = Math.max(pad.bottom, M.bottom - R.top);
        else pad.top = Math.max(pad.top, R.bottom - M.top);
      } else if (R.left + R.width / 2 < M.left + M.width / 2) pad.left = Math.max(pad.left, R.right - M.left);
      else pad.right = Math.max(pad.right, M.right - R.left);
    }
    // Always leave at least 35% of the map in each direction.
    const cap = (a, b, total) => { const over = a + b - total * 0.65; return over > 0 ? [a - over * (a / (a + b)), b - over * (b / (a + b))] : [a, b]; };
    [pad.left, pad.right] = cap(pad.left, pad.right, M.width);
    [pad.top, pad.bottom] = cap(pad.top, pad.bottom, M.height);
    return pad;
  }

  // Map centre that puts `latlng` in the middle of the uncovered part of the map.
  centerFor(latlng, zoom) {
    const pad = this.freePadding();
    const shift = L.point((pad.left - pad.right) / 2, (pad.top - pad.bottom) / 2);
    return this.map.unproject(this.map.project(latlng, zoom).subtract(shift), zoom);
  }

  /** Fly to a view, centred in the part of the map not covered by the panels. */
  view(center, zoom) {
    const z = Math.min(Math.max(zoom, this.map.getMinZoom()), this.map.getMaxZoom());
    this.map.flyTo(this.centerFor(L.latLng(center), z), z, { duration: 1.1, animate: !reducedMotion() });
  }

  /** Pan just enough that a point hidden under the panel or the card comes into view. */
  reveal(latlng) {
    const pad = this.freePadding();
    const p = this.map.latLngToContainerPoint(latlng);
    const size = this.map.getSize();
    const m = 40;
    if (p.x >= pad.left + m && p.x <= size.x - pad.right - m && p.y >= pad.top + m && p.y <= size.y - pad.bottom - m) return;
    const z = this.map.getZoom();
    this.map.flyTo(this.centerFor(latlng, z), z, { duration: 0.6, animate: !reducedMotion() });
  }

  // Each border map gets its own canvas, so a new map can fade in over the old one.
  makePolityLayer() {
    const layer = L.geoJSON(null, {
      renderer: L.canvas({ padding: 0.5 }),
      style: (f) => this.styleFor(f),
      onEachFeature: (f, l) => {
        if (f.properties.blank) {
          l.bindTooltip(() => t('blank.name'), { sticky: true, direction: 'top', className: 'polity-tip', opacity: 1 });
          l.on('click', (ev) => { L.DomEvent.stopPropagation(ev); this.select(null); this.onBlankClick?.(ev.latlng); });
          return;
        }
        l.bindTooltip(() => this.tipFor(f.properties.NAME), { sticky: true, direction: 'top', className: 'polity-tip', opacity: 1 });
        l.on('click', (ev) => { L.DomEvent.stopPropagation(ev); this.select(l); this.onPolityClick?.(f, ev.latlng); });
        l.on('mouseover', () => { if (l !== this.selected) l.setStyle({ fillOpacity: 0.55 }); });
        l.on('mouseout', () => { if (l !== this.selected) layer.resetStyle(l); });
      },
    });
    return layer;
  }

  /**
   * Show a border map. A new year's map moves in: each state's edge sweeps over the land it gains
   * (morph.js). With `still`, or where that can't be shown, the new map fades in over the old one.
   * `this.changed` then holds what changed in the view ({ added, larger, smaller, gone }) or null.
   */
  setBorders(geojson, { still = false, ms = 1100 } = {}) {
    this.endMorph?.();
    this.select(null);
    const old = this.polities;
    const hadMap = old.getLayers().length > 0;
    this.polities = this.makePolityLayer().addTo(this.map);
    const layer = this.polities;
    this.labelInfo = [];
    const feats = geojson ? geojson.features.filter((f) => f.geometry && f.properties?.NAME) : [];
    layer.addData({ type: 'FeatureCollection', features: [...blanksOf(geojson), ...feats] });
    if (geojson) this.labelInfo = labelsOf(geojson, feats);
    this.renderLabels();

    const renderer = layer.options.renderer;
    const oldRenderer = old.options.renderer;
    const canvas = renderer._container; // it exists once shapes are added
    const oldCanvas = oldRenderer._container;
    const drop = () => { this.map.removeLayer(old); if (this.map.hasLayer(oldRenderer)) this.map.removeLayer(oldRenderer); };
    const fade = () => {
      if (oldCanvas && this.map.hasLayer(oldRenderer)) {
        oldCanvas.classList.add('polity-canvas', 'is-leaving');
        setTimeout(drop, 450);
      } else drop();
      if (canvas) {
        canvas.classList.add('polity-canvas', 'is-entering');
        requestAnimationFrame(() => requestAnimationFrame(() => canvas.classList.remove('is-entering')));
      }
    };
    this.changed = Promise.resolve(null);
    const size = this.map.getSize();
    if (!geojson || !hadMap || !canvas || !oldCanvas || still || this.globeOn || !size.x || !size.y) { fade(); return; }

    const move = !this.moving && !reducedMotion();
    if (move) canvas.style.visibility = 'hidden'; else fade();
    this.changed = new Promise((resolve) => {
      let stop = null;
      let over = false;
      const end = () => {
        if (over) return;
        over = true;
        this.map.off('movestart zoomstart resize', end);
        if (this.endMorph === end) this.endMorph = null;
        stop?.();
        canvas.style.visibility = '';
        if (move) drop();
        resolve(null); // (does nothing when the changes are already told)
      };
      this.endMorph = end;
      this.map.on('movestart zoomstart resize', end);
      // two frames on, Leaflet has drawn the new map
      requestAnimationFrame(() => requestAnimationFrame(() => {
        if (over) return;
        try {
          const cmp = compareMaps(old, layer, this.map.containerPointToLayerPoint([0, 0]), size);
          resolve(cmp.changes);
          if (!move) { end(); return; }
          const at = (r) => ({ x: r._bounds.min.x, y: r._bounds.min.y, w: r._bounds.getSize().x });
          stop = cmp.play({
            pane: this.map.getPane('overlayPane'), oldCanvas, newCanvas: canvas, oldAt: at(oldRenderer), newAt: at(renderer),
            ms, dark: this.dark, onEnd: end,
          });
          oldCanvas.style.visibility = 'hidden';
        } catch (err) { console.error(err); end(); }
      }));
    });
  }

  /** Whether a place is in the part of the map no panel covers. */
  inView([lat, lng]) {
    const p = this.map.latLngToContainerPoint([lat, lng]);
    const s = this.map.getSize();
    const pad = this.freePadding();
    return p.x > pad.left && p.y > pad.top && p.x < s.x - pad.right && p.y < s.y - pad.bottom;
  }

  // ---------- compare two years (swipe) ----------
  // A second border map is drawn over the first and clipped to one side of a divider the
  // reader drags. The current year (with its labels, markers, cities and routes) keeps the
  // side where reading starts: left in English, right in Arabic.

  /** Show `geojson` as the comparison map ({ geojson, mainTag, otherTag }), or stop comparing (null). */
  setCompare(opts) {
    if (!opts) {
      if (!this.cmp) return;
      this.map.removeLayer(this.cmp.layer);
      this.map.removeLayer(this.cmp.labels);
      this.cmp.divider.remove();
      this.map.off('move zoom zoomend resize viewreset', this.cmp.onMove);
      for (const pane of CLIPPED_PANES) this.map.getPane(pane).style.clip = '';
      this.cmp = null;
      this.compareBtn?.setAttribute('aria-pressed', 'false');
      return;
    }
    if (!this.cmp) {
      if (!this.map.getPane('cmp')) {
        this.map.createPane('cmp').style.zIndex = 405;
        const lp = this.map.createPane('cmpLabels');
        lp.style.zIndex = 450;
        lp.style.pointerEvents = 'none';
      }
      const divider = L.DomUtil.create('div', 'cmp-divider', this.map.getContainer());
      divider.innerHTML = '<span class="cmp-tag cmp-tag-a"></span><span class="cmp-tag cmp-tag-b"></span>'
        + '<button type="button" class="cmp-handle" role="slider" aria-valuemin="0" aria-valuemax="100"><span aria-hidden="true">⇆</span></button>';
      L.DomEvent.disableClickPropagation(divider);
      L.DomEvent.disableScrollPropagation(divider);
      // Start the divider in the middle of the part of the map that no panel covers.
      const pad = this.freePadding();
      const w = this.map.getSize().x || 1;
      const frac = Math.min(0.8, Math.max(0.2, (pad.left + (w - pad.left - pad.right) / 2) / w));
      this.cmp = { frac, divider, labels: L.layerGroup().addTo(this.map), labelInfo: [], layer: null };
      this.cmp.onMove = () => this.clipCompare();
      this.map.on('move zoom zoomend resize viewreset', this.cmp.onMove);
      this.bindDivider(divider);
      this.compareBtn?.setAttribute('aria-pressed', 'true');
    }
    this.cmp.year = opts.year;
    if (this.cmp.geojson !== opts.geojson) {
      this.cmp.geojson = opts.geojson;
      if (this.cmp.layer) this.map.removeLayer(this.cmp.layer);
      const feats = opts.geojson ? opts.geojson.features.filter((f) => f.geometry && f.properties?.NAME) : [];
      this.cmp.layer = L.geoJSON({ type: 'FeatureCollection', features: [...blanksOf(opts.geojson), ...feats] }, {
        pane: 'cmp',
        renderer: L.canvas({ pane: 'cmp', padding: 0.5 }),
        style: (f) => this.styleFor(f, this.cmp?.year),
        onEachFeature: (f, l) => {
          if (f.properties.blank) {
            l.bindTooltip(() => t('blank.name'), { sticky: true, direction: 'top', className: 'polity-tip', opacity: 1 });
            l.on('click', (ev) => L.DomEvent.stopPropagation(ev));
            return;
          }
          l.bindTooltip(() => this.tipFor(f.properties.NAME, this.cmp?.year), { sticky: true, direction: 'top', className: 'polity-tip', opacity: 1 });
          l.on('click', (ev) => L.DomEvent.stopPropagation(ev));
          l.on('mouseover', () => l.setStyle({ fillOpacity: 0.55 }));
          l.on('mouseout', () => this.cmp?.layer.resetStyle(l));
        },
      }).addTo(this.map);
      this.cmp.labelInfo = opts.geojson ? labelsOf(opts.geojson, feats) : [];
    }
    this.cmp.tags = [opts.mainTag, opts.otherTag];
    this.cmp.handleLabel = opts.handleLabel || '';
    this.clipCompare();
    this.renderLabels();
  }

  bindDivider(divider) {
    const handle = divider.querySelector('.cmp-handle');
    const toFrac = (clientX) => {
      const r = this.map.getContainer().getBoundingClientRect();
      return Math.min(0.97, Math.max(0.03, (clientX - r.left) / r.width));
    };
    let dragging = false;
    const move = (ev) => { if (dragging) { this.cmp.frac = toFrac(ev.clientX); this.clipCompare(); } };
    const up = () => { dragging = false; divider.classList.remove('is-dragging'); };
    handle.addEventListener('pointerdown', (ev) => {
      dragging = true;
      divider.classList.add('is-dragging');
      try { handle.setPointerCapture(ev.pointerId); } catch { /* a pointer already gone */ }
      ev.preventDefault();
    });
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', up);
    handle.addEventListener('pointercancel', up);
    handle.addEventListener('keydown', (ev) => {
      const steps = { ArrowLeft: -0.05, ArrowRight: 0.05, ArrowDown: -0.05, ArrowUp: 0.05, PageDown: -0.2, PageUp: 0.2 };
      if (ev.key in steps) this.cmp.frac += steps[ev.key];
      else if (ev.key === 'Home') this.cmp.frac = 0.03;
      else if (ev.key === 'End') this.cmp.frac = 0.97;
      else return;
      ev.preventDefault();
      this.cmp.frac = Math.min(0.97, Math.max(0.03, this.cmp.frac));
      this.clipCompare();
    });
  }

  clipCompare() {
    const c = this.cmp;
    if (!c) return;
    const size = this.map.getSize();
    const x = Math.round(size.x * c.frac);
    const nw = this.map.containerPointToLayerPoint([0, 0]);
    const se = this.map.containerPointToLayerPoint(size);
    const cut = this.map.containerPointToLayerPoint([x, 0]).x;
    const left = `rect(${nw.y}px, ${cut}px, ${se.y}px, ${nw.x}px)`;
    const right = `rect(${nw.y}px, ${se.x}px, ${se.y}px, ${cut}px)`;
    const mainLeft = dir() !== 'rtl';
    for (const pane of CLIPPED_PANES) this.map.getPane(pane).style.clip = mainLeft ? left : right;
    for (const pane of ['cmp', 'cmpLabels']) this.map.getPane(pane).style.clip = mainLeft ? right : left;
    c.divider.style.left = `${x}px`;
    const [a, b] = c.divider.querySelectorAll('.cmp-tag');
    // Tag A sits left of the line, tag B right of it.
    a.textContent = mainLeft ? c.tags[0] : c.tags[1];
    b.textContent = mainLeft ? c.tags[1] : c.tags[0];
    const handle = c.divider.querySelector('.cmp-handle');
    handle.setAttribute('aria-valuenow', String(Math.round(c.frac * 100)));
    handle.setAttribute('aria-valuetext', `${a.textContent} | ${b.textContent}`);
    handle.setAttribute('aria-label', c.handleLabel);
    handle.title = c.handleLabel;
    this.onCompareMove?.();
  }

  renderLabels() {
    if (this.labelSpots.size > 2000) this.labelSpots.clear();
    this.placeCityNames(this.drawLabels(this.labels, this.labelInfo, 'labels'));
    if (this.cmp) this.drawLabels(this.cmp.labels, this.cmp.labelInfo, 'cmpLabels');
  }

  /**
   * Write the names on the map. States and empires come first and are set larger and heavier than
   * peoples and cultures (isPeople). A long name takes two lines, and each one moves a little within
   * its own borders when a portrait or an icon would cover it.
   */
  drawLabels(group, infos, pane) {
    group.clearLayers();
    if (!this.showLabels || !infos.length) return [];
    // a name that was not on the map a moment ago comes in softly
    const before = this.shown?.[pane] || new Set();
    const shown = new Set();
    (this.shown ??= {})[pane] = shown;
    const z = this.map.getZoom();
    const view = this.map.getBounds().pad(0.15);
    const size = this.map.getSize();
    const ltr = dir() !== 'rtl';
    const cands = [];
    for (const li of infos) {
      if (!view.contains(li.anchor)) continue;
      const a = this.map.project(li.sw, z);
      const b = this.map.project(li.ne, z);
      const w = Math.abs(b.x - a.x);
      const h = Math.abs(b.y - a.y);
      if (w < 46 || h < 16) continue;
      const p = this.map.latLngToContainerPoint(li.anchor);
      if (p.x < -50 || p.y < -20 || p.x > size.x + 50 || p.y > size.y + 20) continue;
      const people = this.isPeople(li.name);
      const c = this.fitLabel(this.nameOf(li.name), w, h, people, ltr);
      if (c) cands.push({ ...c, li, p, w, h, people, area: w * h });
    }
    cands.sort((x, y) => x.people - y.people || y.area - x.area);
    const marks = this.markBoxes();
    const boxes = [];
    for (const c of cands) {
      const spot = this.labelSpot(c, boxes, marks, `${pane}|${z}|${c.li.name}|${c.li.anchor.lat}`);
      if (!spot) continue;
      boxes.push(spot.box);
      shown.add(c.li.name);
      const icon = L.divIcon({
        className: 'polity-label-wrap', iconSize: [0, 0],
        html: `<span class="polity-label${c.people ? ' is-people' : ''}${c.big ? ' is-big' : ''}${before.has(c.li.name) ? '' : ' is-new'}" style="font-size:${c.fs.toFixed(1)}px"></span>`,
      });
      const at = spot.dx || spot.dy ? this.map.containerPointToLatLng([c.p.x + spot.dx, c.p.y + spot.dy]) : c.li.anchor;
      const m = L.marker(at, { icon, interactive: false, keyboard: false, pane });
      m.addTo(group);
      m.getElement().firstChild.append(...c.lines.map((l) => {
        const el = document.createElement('span');
        el.textContent = l;
        return el;
      }));
    }
    return boxes;
  }

  /**
   * City names stand beside, above or below their dots, where there is room, the largest cities first. One that would
   * run into another name is left out until there is room or the pointer is on the city.
   */
  placeCityNames(taken) {
    const map = this.map.getContainer();
    if (map.classList.contains('z-low')) return;
    const o = map.getBoundingClientRect();
    const boxOf = (el) => { const r = el.getBoundingClientRect(); return [r.left - o.left, r.top - o.top, r.right - o.left, r.bottom - o.top]; };
    const shown = (b) => b[2] > b[0];
    const all = [...taken, ...[...map.querySelectorAll('.mk-wrap:not(.is-tucked) :is(.mk-dot, .mk-name)')].map(boxOf).filter(shown)];
    const cities = [...map.querySelectorAll('.city')].map((el) => {
      const name = el.querySelector('.city-name');
      return {
        el, dot: boxOf(el.firstElementChild), w: name.offsetWidth, h: name.offsetHeight,
        rank: (el.closest('.is-selected') ? 100 : 0) + (Number(el.dataset.size) || 0) - (el.classList.contains('pt') ? 10 : 0),
      };
    }).filter((c) => c.w).sort((a, b) => b.rank - a.rank);
    const dots = cities.map((c) => c.dot);
    for (const c of cities) {
      const [x0, y0, x1, y1] = c.dot;
      const mid = (y0 + y1) / 2;
      const at = (x) => [x, mid - c.h / 2 + 2, x + c.w, mid + c.h / 2 - 2];
      const free = (b) => !all.some((q) => overlap(b, q)) && !dots.some((q) => q !== c.dot && overlap(b, q) > 12);
      const cx = (x0 + x1) / 2 - c.w / 2;
      const spots = [['', at(x1 + 4)], ['name-left', at(x0 - 4 - c.w)], ['name-up', [cx, y0 - c.h, cx + c.w, y0 - 2]], ['name-down', [cx, y1 + 2, cx + c.w, y1 + c.h]]];
      const spot = spots.find(([, b]) => free(b)) || (c.rank >= 100 ? spots[0] : null);
      if (spot) all.push(spot[1]);
      for (const cls of ['name-left', 'name-up', 'name-down']) c.el.classList.toggle(cls, spot?.[0] === cls);
      c.el.classList.toggle('name-off', !spot);
    }
  }

  /** The size and lines of a name in an area w by h pixels, or null when it doesn't fit. */
  fitLabel(text, w, h, people, ltr) {
    const [min, max] = people ? [12.5, 15.5] : [12.5, 21];
    const words = text.split(' ');
    const splits = [[text]];
    for (let i = 1; i < words.length; i++) splits.push([words.slice(0, i).join(' '), words.slice(i).join(' ')]);
    const fit = (lines) => {
      const unit = (big) => Math.max(...lines.map((l) => textWidth(big ? l.toLocaleUpperCase() : l, people) + (big ? l.length * LABEL_SPACING : 0)));
      const at = (big) => Math.min(max, w / unit(big), (h * 0.5) / lines.length);
      // capitals are for the big names of states; a script without them only gets larger
      let big = !people && at(ltr) >= 14;
      let fs = at(big && ltr);
      if (!big) fs = Math.min(fs, people ? max : 14);
      if (fs < min) { big = false; fs = min; }
      return { lines, big, fs, tw: unit(big && ltr) * fs, th: lines.length * fs * 1.15 };
    };
    const one = fit(splits[0]);
    const two = splits.slice(1).map(fit).sort((a, b) => b.fs - a.fs || a.tw - b.tw)[0];
    // two lines when they allow larger letters, or keep a long name from sprawling
    const best = two && (two.fs > one.fs + 1 || (two.fs >= one.fs - 1 && one.tw > Math.min(w * 0.85, 190))) ? two : one;
    return best.tw > w * (people ? 1.15 : 1.5) ? null : best;
  }

  /** Where a name goes: { dx, dy, box }, off the other names and as clear of the markers as its area allows. */
  labelSpot(c, boxes, marks, key) {
    const stepX = Math.min(c.w * 0.2, c.tw * 0.5);
    const stepY = Math.min(c.h * 0.2, Math.max(c.th, 26));
    const was = this.labelSpots.get(key);
    let best = null;
    for (const [i, j] of LABEL_STEPS) {
      const dx = i * stepX; const dy = j * stepY;
      const x = c.p.x + dx; const y = c.p.y + dy;
      if ((i || j) && !insideRing(this.map.containerPointToLatLng([x, y]), c.li.ring)) continue;
      const box = [x - c.tw / 2 - 4, y - c.th / 2 - 2, x + c.tw / 2 + 4, y + c.th / 2 + 2];
      if (boxes.some((q) => overlap(box, q))) continue;
      const covered = marks.reduce((sum, q) => sum + overlap(box, q) * q[4], 0) / ((box[2] - box[0]) * (box[3] - box[1]));
      // a name stays where it was unless another place is clearly better, so it doesn't jump about
      const cost = covered + (Math.abs(i) + Math.abs(j)) * 0.03 - (was === `${i},${j}` ? 0.12 : 0);
      if (!best || cost < best.cost) best = { cost, covered, dx, dy, box, key: `${i},${j}` };
    }
    // a people's name that would still be mostly hidden is left out
    if (!best || (c.people && best.covered > 0.45)) return null;
    this.labelSpots.set(key, best.key);
    return best;
  }

  /** The boxes [x0, y0, x1, y1, weight] of the portraits, icons and city dots on the map, in its own pixels. */
  markBoxes() {
    const o = this.map.getContainer().getBoundingClientRect();
    return [...this.map.getContainer().querySelectorAll(MARKS)].map((el) => [el.getBoundingClientRect(), el.classList.contains('city-dot')])
      // a dot is small, but on a letter it hides it
      .filter(([r]) => r.width).map(([r, dot]) => [r.left - o.left, r.top - o.top, r.right - o.left, r.bottom - o.top, dot ? 3 : 1]);
  }

  /** Place the names again once new markers have settled. */
  labelsSoon() {
    clearTimeout(this.labelT);
    this.labelT = setTimeout(() => this.renderLabels(), 350);
  }

  setLabelsVisible(v) {
    this.showLabels = v;
    this.renderLabels();
  }

  // ---------- persons & events ----------

  setItems(list) {
    const keep = new Set(list.map((x) => x.item.id));
    for (const [id, m] of this.markers) if (!keep.has(id)) { this.items.removeLayer(m); this.markers.delete(id); }
    for (const { item, fade, label, thumb } of list) {
      let m = this.markers.get(item.id);
      if (!m) {
        m = L.marker([item.lat, item.lng], { icon: this.iconFor(item), riseOnHover: true, keyboard: true, title: label });
        const open = () => (m.cluster ? this.openCluster(m) : this.onItemClick?.(item));
        m.on('click', open);
        m.person = item.type === 'person';
        m.itemId = item.id;
        m.addTo(this.items);
        // Enter or Space opens it from the keyboard (Leaflet only listens to the old keypress event).
        m.getElement()?.addEventListener('keydown', (ev) => {
          if (ev.key !== 'Enter' && ev.key !== ' ') return;
          ev.preventDefault();
          ev.stopPropagation();
          open();
        });
        this.markers.set(item.id, m);
      }
      m.label = label;
      const el = m.getElement();
      if (el) {
        el.style.setProperty('--fade', fade.toFixed(2));
        el.querySelector('.mk-name').textContent = label;
        if (thumb) this.setThumb(item.id, thumb);
      }
    }
    this.layoutItems();
    this.labelsSoon();
  }

  iconFor(item) {
    const glyph = item.type === 'person' ? '' : (CAT_GLYPH[item.cat] || '◆');
    return L.divIcon({
      className: 'mk-wrap', iconSize: [0, 0],
      html: `<div class="mk mk-${item.type} cat-${item.cat}"><div class="mk-dot"><span class="mk-glyph">${glyph}</span></div><span class="mk-count" hidden></span><span class="mk-name"></span></div>`,
    });
  }

  setThumb(id, url) {
    const el = this.markers.get(id)?.getElement()?.querySelector('.mk-dot');
    if (el && url && !el.dataset.img) {
      el.dataset.img = '1';
      el.style.backgroundImage = `url("${url.replace(/"/g, '%22')}")`;
      el.classList.add('has-img');
    }
  }

  setInitial(id, ch) {
    const g = this.markers.get(id)?.getElement()?.querySelector('.mk-glyph');
    if (g && g.textContent !== ch) g.textContent = ch;
  }

  // Zoomed out, people and events whose markers would touch share one, with their number on it: the
  // open card's if it is among them, else the first person. The rest are tucked away.
  clusterPeople(z) {
    const open = this.openItemId?.();
    const people = [...this.markers.values()]
      .sort((a, b) => (b.itemId === open) - (a.itemId === open) || b.person - a.person)
      .map((m) => ({ m, p: this.map.project(m.getLatLng(), z) }));
    const taken = new Set();
    for (const a of people) {
      if (taken.has(a.m)) continue;
      const near = z >= CLUSTER_BELOW ? [a]
        : people.filter((b) => !taken.has(b.m) && a.p.distanceTo(b.p) < CLUSTER_PX);
      near.forEach((b) => { taken.add(b.m); b.m.tucked = b !== a; b.m.cluster = null; });
      if (near.length > 1) a.m.cluster = near.map((b) => b.m);
    }
    for (const { m } of people) {
      const el = m.getElement();
      if (!el) continue;
      el.classList.toggle('is-tucked', m.tucked);
      el.firstElementChild.classList.toggle('is-cluster', Boolean(m.cluster));
      const count = el.querySelector('.mk-count');
      count.hidden = !m.cluster;
      count.textContent = m.cluster ? num(m.cluster.length) : '';
      el.title = m.cluster ? m.cluster.map((x) => x.label).join(dir() === 'rtl' ? '، ' : ', ') : m.label;
    }
  }

  /** Zoom in on a shared portrait, far enough that its people stand apart. */
  openCluster(m) {
    const bounds = L.latLngBounds(m.cluster.map((x) => x.getLatLng()));
    const z = Math.max(CLUSTER_BELOW, this.map.getZoom() + 1);
    this.map.flyTo(this.centerFor(bounds.getCenter(), z), z, { duration: 0.8, animate: !reducedMotion() });
  }

  // Fan out markers that sit on top of each other at the current zoom, on a ring
  // wide enough that neighbours don't touch. In groups of 3+ names show on hover only.
  layoutItems() {
    const z = this.map.getZoom();
    this.clusterPeople(z);
    const pts = [...this.markers.entries()].filter(([, m]) => !m.tucked)
      .map(([id, m]) => ({ id, m, p: this.map.project(m.getLatLng(), z) }));
    const used = new Set();
    for (const a of pts) {
      if (used.has(a.id)) continue;
      const group = pts.filter((b) => !used.has(b.id) && a.p.distanceTo(b.p) < 40);
      group.forEach((g) => used.add(g.id));
      const n = group.length;
      const r = n > 1 ? Math.max(26, 25 / Math.sin(Math.PI / n)) : 0;
      group.forEach((g, i) => {
        const el = g.m.getElement()?.querySelector('.mk');
        if (!el) return;
        el.classList.toggle('in-group', n >= 3);
        const ang = (2 * Math.PI * i) / n - Math.PI / 2;
        el.style.setProperty('--dx', `${(Math.cos(ang) * r).toFixed(1)}px`);
        el.style.setProperty('--dy', `${(Math.sin(ang) * r).toFixed(1)}px`);
      });
    }
  }

  /**
   * Show these places ([{ place, kind: 'city'|'route'|'region', label, shape? }]) and remove the rest.
   * Routes are dashed lines coloured by kind; cities are dots whose names show from zoom 4;
   * regions are outlined areas (in the shape they had that year) with their name.
   */
  setPlaces(list) {
    const keep = new Map(list.map((x) => [x.place, x.shape]));
    for (const [p, layer] of this.placeLayers) {
      if (!keep.has(p) || layer.shape !== keep.get(p)) { this.places.removeLayer(layer); this.placeLayers.delete(p); }
    }
    for (const { place, kind, label, shape, upto, fade, size } of list) {
      let layer = this.placeLayers.get(place);
      if (!layer) {
        layer = kind === 'route' ? this.routeLayer(place)
          : kind === 'region' ? this.regionLayer(place, shape, label)
          : kind === 'journey' ? this.journeyLayer(place, label) : this.cityMarker(place, label, kind);
        layer.addTo(this.places);
        this.placeLayers.set(place, layer);
        if (this.selectedPlace === place) this.highlightPlace(place);
      }
      if (kind === 'route') layer.label = label;
      else if (kind === 'region') layer.setLabel(label);
      else if (kind === 'journey') { layer.setLabel(label); layer.setProgress(upto); }
      else {
        const el = layer.getElement();
        if (el) {
          el.querySelector('.city-name').textContent = label;
          el.title = label;
          el.setAttribute('aria-label', label);
          el.style.opacity = fade == null ? '' : String(fade);
          if (size != null) el.firstElementChild.dataset.size = String(size);
        }
      }
    }
  }

  routeLayer(route) {
    const group = L.featureGroup();
    const style = { renderer: this.routeRenderer, interactive: false };
    for (const path of route.paths) {
      // A dark casing under a dashed line keeps it readable on every base map.
      L.polyline(path, { ...style, className: 'route-casing', weight: 4.5, opacity: 0.55, color: '#fff7e6' }).addTo(group);
      L.polyline(path, { ...style, className: `route-line route-${route.kind}`, weight: 2.4, opacity: 0.95, dashArray: route.kind === 'sea' ? '2 6' : '7 5' }).addTo(group);
      // A wide invisible line makes the thin route easy to hover and click.
      const hit = L.polyline(path, { renderer: this.routeRenderer, weight: 14, opacity: 0, className: 'route-hit' }).addTo(group);
      hit.bindTooltip(() => group.label || '', { sticky: true, direction: 'top', className: 'polity-tip route-tip', opacity: 1 });
      hit.on('click', (ev) => { L.DomEvent.stopPropagation(ev); this.onPlaceClick?.(route, 'route', ev.latlng); });
      hit.on('mouseover', () => group.eachLayer((l) => l.getElement()?.classList.add('is-hover')));
      hit.on('mouseout', () => group.eachLayer((l) => l.getElement()?.classList.remove('is-hover')));
    }
    return group;
  }

  regionLayer(region, shape, label) {
    const group = L.featureGroup();
    group.shape = shape;
    const area = L.polygon(shape.rings, {
      renderer: this.routeRenderer, className: `region-area region-${region.kind}`,
      weight: 2, opacity: 0.95, dashArray: '6 4', fillOpacity: 0.2,
    }).addTo(group);
    area.bindTooltip(() => group.label || '', { sticky: true, direction: 'top', className: 'polity-tip', opacity: 1 });
    area.on('click', (ev) => { L.DomEvent.stopPropagation(ev); this.onPlaceClick?.(region, 'region', ev.latlng); });
    // The name sits on the area and is the keyboard way in.
    const name = L.marker(shape.label, {
      pane: 'cities', keyboard: true,
      icon: L.divIcon({ className: 'region-wrap', iconSize: [0, 0], html: `<div class="region-name region-${region.kind}${region.quiet ? ' is-quiet' : ''}"></div>` }),
    }).addTo(group);
    name.on('click', () => this.onPlaceClick?.(region, 'region'));
    name.on('add', () => {
      name.getElement()?.addEventListener('keydown', (ev) => {
        if (ev.key !== 'Enter' && ev.key !== ' ') return;
        ev.preventDefault();
        ev.stopPropagation();
        this.onPlaceClick?.(region, 'region');
      });
    });
    group.setLabel = (text) => {
      group.label = text;
      const el = name.getElement();
      if (!el) return;
      el.querySelector('.region-name').textContent = text;
      el.title = text;
      el.setAttribute('aria-label', text);
      el.setAttribute('role', 'button');
    };
    name.on('add', () => group.setLabel(group.label || label));
    group.label = label;
    return group;
  }

  /**
   * A journey: the line so far (solid), the rest of the way (faint), a dot at each named stop
   * and, at the furthest point reached, a head with the journey's name.
   */
  journeyLayer(j, label) {
    const group = L.featureGroup();
    const pts = j.stops.map((s) => [s.lat, s.lng]);
    const cls = `journey-${j.kind}`;
    const style = { renderer: this.routeRenderer, interactive: false };
    const ahead = L.polyline([], { ...style, className: `journey-ahead ${cls}`, weight: 2, opacity: 0.55, dashArray: '2 6' }).addTo(group);
    const casing = L.polyline([], { ...style, className: 'route-casing', weight: 6, opacity: 0.6, color: '#fff7e6' }).addTo(group);
    const done = L.polyline([], { ...style, className: `journey-line ${cls}`, weight: 3.2, opacity: 0.95 }).addTo(group);
    const open = (ev) => {
      if (ev) L.DomEvent.stopPropagation(ev);
      this.onPlaceClick?.(j, 'journey', ev?.latlng);
    };
    const hit = L.polyline(splitDateline(pts), { renderer: this.routeRenderer, weight: 14, opacity: 0, className: 'route-hit' }).addTo(group);
    hit.bindTooltip(() => group.label || '', { sticky: true, direction: 'top', className: 'polity-tip route-tip', opacity: 1 });
    hit.on('click', open);
    hit.on('mouseover', () => group.eachLayer((l) => l.getElement?.()?.classList.add('is-hover')));
    hit.on('mouseout', () => group.eachLayer((l) => l.getElement?.()?.classList.remove('is-hover')));
    const dots = j.stops.map((s) => ((s.city || s.name)
      ? L.circleMarker([s.lat, s.lng], { ...style, radius: 3.5, weight: 2, className: `journey-stop ${cls}` }).addTo(group)
      : null));
    const head = L.marker(pts[0], {
      pane: 'cities', keyboard: true,
      icon: L.divIcon({ className: 'journey-wrap', iconSize: [0, 0], html: `<div class="journey-head ${cls}"><span class="journey-dot"></span><span class="journey-name"></span></div>` }),
    }).addTo(group);
    head.on('click', () => open());
    head.on('add', () => {
      head.getElement()?.addEventListener('keydown', (ev) => {
        if (ev.key !== 'Enter' && ev.key !== ' ') return;
        ev.preventDefault();
        ev.stopPropagation();
        open();
      });
      group.setLabel(group.label || label);
    });
    group.label = label;
    group.setLabel = (text) => {
      group.label = text;
      const el = head.getElement();
      if (!el) return;
      el.querySelector('.journey-name').textContent = text;
      el.title = text;
      el.setAttribute('aria-label', text);
      el.setAttribute('role', 'button');
    };
    group.setProgress = (upto) => {
      if (group.upto === upto) return;
      group.upto = upto;
      const soFar = splitDateline(pts.slice(0, upto + 1));
      done.setLatLngs(soFar);
      casing.setLatLngs(soFar);
      ahead.setLatLngs(upto < pts.length - 1 ? splitDateline(pts.slice(upto)) : []);
      dots.forEach((d, i) => d?.getElement()?.classList.toggle('is-reached', i <= upto));
      head.setLatLng(pts[upto]);
    };
    return group;
  }

  /** A city's dot and name; a battle (crossed swords) or a monument (a small building) the same way. */
  cityMarker(city, label, kind = 'city') {
    const icon = kind === 'discovery' && city.lit ? BOOK : { battle: SWORDS, monument: BUILDING, discovery: BULB }[kind];
    const mark = icon ? `<span class="pt-icon" aria-hidden="true">${icon}</span>` : '<span class="city-dot"></span>';
    const sub = kind === 'monument' ? ` pt-${city.kind}` : kind === 'discovery' ? ` pt-f-${city.field}${city.lit ? ' pt-lit' : ''}` : '';
    const cls = kind === 'city' ? 'city' : `city pt pt-${kind}${sub}`;
    const m = L.marker([city.lat, city.lng], {
      pane: kind === 'city' ? 'cities' : 'points', keyboard: true, title: label,
      icon: L.divIcon({ className: 'city-wrap', iconSize: [0, 0], html: `<div class="${cls}">${mark}<span class="city-name"></span></div>` }),
    });
    m.on('click', () => this.onPlaceClick?.(city, kind));
    m.on('add', () => {
      m.getElement()?.addEventListener('keydown', (ev) => {
        if (ev.key !== 'Enter' && ev.key !== ' ') return;
        ev.preventDefault();
        ev.stopPropagation();
        this.onPlaceClick?.(city, kind);
      });
    });
    return m;
  }

  /** Fly to a city or a whole route. */
  focusPlace(place, kind) {
    const animate = !reducedMotion();
    if (kind === 'city' || kind === 'battle' || kind === 'monument' || kind === 'discovery') {
      const z = Math.max(this.map.getZoom(), 5);
      this.map.flyTo(this.centerFor(L.latLng(place.lat, place.lng), z), z, { duration: 0.8, animate });
      return;
    }
    const layer = this.placeLayers.get(place);
    const bounds = kind === 'region' ? (layer ? layer.getBounds() : L.latLngBounds(place.shapes[0].rings.flat()))
      : kind === 'journey' ? L.latLngBounds(place.stops.map((s) => [s.lat, s.lng]))
      : L.latLngBounds(place.paths.flat());
    requestAnimationFrame(() => {
      const pad = this.freePadding();
      this.map.flyToBounds(bounds, {
        maxZoom: 6, duration: 0.8, animate,
        paddingTopLeft: [pad.left + 30, pad.top + 30], paddingBottomRight: [pad.right + 30, pad.bottom + 30],
      });
    });
  }

  /**
   * Small pictures of a route's goods spread along its longest line (icons: ['🧵', ...]), or
   * none (null). They go when another place is marked.
   */
  showGoods(route, icons) {
    this.goodsLayer?.remove();
    this.goodsLayer = null;
    this.goodsRoute = route;
    this.goodsIcons = icons;
    // spaced by length on screen: drawn again after each zoom
    if (!this.goodsZoom) {
      this.goodsZoom = () => { if (this.goodsRoute) this.showGoods(this.goodsRoute, this.goodsIcons); };
      this.map.on('zoomend', this.goodsZoom);
    }
    if (!route || !icons?.length) return;
    const path = route.paths.reduce((a, b) => (b.length > a.length ? b : a), []);
    if (path.length < 2) return;
    // distance along the line, in degrees (good enough to space a few pictures evenly)
    const acc = [0];
    for (let i = 1; i < path.length; i++) acc.push(acc[i - 1] + Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]));
    const total = acc[acc.length - 1] || 1;
    const px = path.slice(1).reduce((sum, p, i) => sum + this.map.latLngToLayerPoint(p).distanceTo(this.map.latLngToLayerPoint(path[i])), 0);
    const n = Math.max(1, Math.min(10, icons.length * (icons.length < 3 ? 3 : 2), Math.floor(px / 70)));
    const at = (f) => {
      const d = f * total;
      let i = acc.findIndex((v) => v >= d);
      if (i <= 0) return path[Math.max(0, i)];
      const t = (d - acc[i - 1]) / ((acc[i] - acc[i - 1]) || 1);
      return [path[i - 1][0] + t * (path[i][0] - path[i - 1][0]), path[i - 1][1] + t * (path[i][1] - path[i - 1][1])];
    };
    this.goodsLayer = L.layerGroup(Array.from({ length: n }, (_, i) => L.marker(at((i + 0.5) / n), {
      pane: 'points', interactive: false, keyboard: false,
      icon: L.divIcon({ className: 'goods-wrap', iconSize: [0, 0], html: `<span class="goods-mark" style="animation-delay:${i * 40}ms">${icons[i % icons.length]}</span>` }),
    }))).addTo(this.map);
  }

  /** Mark the open route or city (null clears it). */
  highlightPlace(place) {
    this.selectedPlace = place;
    if (this.goodsRoute && this.goodsRoute !== place) this.showGoods(null);
    for (const [p, layer] of this.placeLayers) {
      const on = p === place;
      if (layer.eachLayer) layer.eachLayer((l) => l.getElement()?.classList.toggle('is-selected', on));
      else layer.getElement()?.classList.toggle('is-selected', on);
    }
  }

  focus(item) {
    const z = Math.max(this.map.getZoom(), 5);
    this.map.flyTo(this.centerFor(L.latLng(item.lat, item.lng), z), z, { duration: 0.8, animate: !reducedMotion() });
    this.pulse(item.id);
  }

  pulse(id) {
    const el = this.markers.get(id)?.getElement()?.querySelector('.mk');
    if (!el) return;
    el.classList.remove('is-pulse');
    void el.offsetWidth;
    el.classList.add('is-pulse');
  }
}
