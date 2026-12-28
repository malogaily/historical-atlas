// The timeline: a piecewise-linear scale (recent centuries get more room),
// a Gregorian ruler above the track, a Hijri ruler below it, era bands, and
// dots where the border map changes. Follows the page direction (RTL in Arabic).

import { normalizeYear, gregOfHijriYear } from './calendar.js';
import { t, num, dir, fmtGreg } from './i18n.js';

export const MIN_YEAR = -3000;
export const MAX_YEAR = 2026;

// [year, position 0..1]
const STOPS = [
  [-3000, 0], [-1000, 0.12], [-500, 0.2], [1, 0.3], [500, 0.42],
  [1000, 0.55], [1500, 0.70], [1800, 0.84], [MAX_YEAR, 1],
];

// The line of caliphs, shown as a thin row under the track.
const CALIPHATES = [
  { key: 'dyn.rashidun', from: 632, to: 661 },
  { key: 'dyn.umayyad', from: 661, to: 750 },
  { key: 'dyn.abbasid', from: 750, to: 1258 },
  { key: 'dyn.abbasidCairo', from: 1261, to: 1517 },
  { key: 'dyn.ottoman', from: 1517, to: 1924 },
];

const ERAS = [
  { key: 'era.ancient', from: -3000, to: 476 },
  { key: 'era.medieval', from: 476, to: 1453 },
  { key: 'era.earlyModern', from: 1453, to: 1789 },
  { key: 'era.modern', from: 1789, to: MAX_YEAR },
];

export function yearToPos(y) {
  for (let i = 1; i < STOPS.length; i++) {
    const [y1, p1] = STOPS[i];
    if (y <= y1) {
      const [y0, p0] = STOPS[i - 1];
      return p0 + ((y - y0) / (y1 - y0)) * (p1 - p0);
    }
  }
  return 1;
}

export function posToYear(p) {
  p = Math.min(1, Math.max(0, p));
  for (let i = 1; i < STOPS.length; i++) {
    const [y1, p1] = STOPS[i];
    if (p <= p1) {
      const [y0, p0] = STOPS[i - 1];
      return normalizeYear(y0 + ((p - p0) / (p1 - p0)) * (y1 - y0));
    }
  }
  return MAX_YEAR;
}

/** Years covered by a fraction `frac` of the track around year y (used for event windows). */
export function yearsPerFrac(y, frac) {
  for (let i = 1; i < STOPS.length; i++) {
    if (y <= STOPS[i][0]) {
      const [y0, p0] = STOPS[i - 1];
      const [y1, p1] = STOPS[i];
      return ((y1 - y0) / (p1 - p0)) * frac;
    }
  }
  return 10;
}

export class Timeline {
  constructor({ track, thumb, thumbLabel, rulerGreg, rulerHijri, snaps, eras, marks, dynasties, onChange }) {
    Object.assign(this, {
      track, thumb, thumbLabel, rulerGreg, rulerHijri, snapsEl: snaps, erasEl: eras, marksEl: marks, dynEl: dynasties, onChange,
    });
    this.year = 1;
    this.snapYears = [];
    this.marks = [];
    this.bind();
    new ResizeObserver(() => this.render()).observe(track);
  }

  // Position (0..1, in time order) → CSS inline offset in %, honoring RTL.
  css(p) {
    return `${(dir() === 'rtl' ? 1 - p : p) * 100}%`;
  }

  pointerPos(ev) {
    const r = this.track.getBoundingClientRect();
    const x = (ev.clientX - r.left) / r.width;
    return dir() === 'rtl' ? 1 - x : x;
  }

  bind() {
    let dragging = false;
    const move = (ev) => this.setYear(posToYear(this.pointerPos(ev)), 'drag');
    this.track.addEventListener('pointerdown', (ev) => {
      if (ev.target.closest('.tl-snap')) return;
      dragging = true;
      this.track.setPointerCapture(ev.pointerId);
      this.track.classList.add('is-dragging');
      move(ev);
    });
    this.track.addEventListener('pointermove', (ev) => { if (dragging) move(ev); });
    const end = () => {
      if (!dragging) return;
      dragging = false;
      this.track.classList.remove('is-dragging');
      this.onChange?.(this.year, 'dragend');
    };
    this.track.addEventListener('pointerup', end);
    this.track.addEventListener('pointercancel', end);

    this.track.addEventListener('keydown', (ev) => {
      const forward = dir() === 'rtl' ? 'ArrowLeft' : 'ArrowRight';
      const back = dir() === 'rtl' ? 'ArrowRight' : 'ArrowLeft';
      const step = ev.shiftKey ? 0.02 : 0.002;
      let p = yearToPos(this.year);
      if (ev.key === forward || ev.key === 'ArrowUp') p += step;
      else if (ev.key === back || ev.key === 'ArrowDown') p -= step;
      else if (ev.key === 'Home') p = 0;
      else if (ev.key === 'End') p = 1;
      else return;
      ev.preventDefault();
      const y = posToYear(p);
      this.setYear(y === this.year ? y + (p > yearToPos(this.year) ? 1 : -1) : y, 'key');
    });
  }

  setSnapshots(years) {
    this.snapYears = years;
    this.renderSnaps();
  }

  setYear(y, source = 'api') {
    y = normalizeYear(Math.min(MAX_YEAR, Math.max(MIN_YEAR, y)));
    const changed = y !== this.year;
    this.year = y;
    this.updateThumb();
    if (changed || source === 'api') this.onChange?.(y, source);
  }

  updateThumb() {
    this.thumb.style.insetInlineStart = '';
    this.thumb.style.left = this.css(yearToPos(this.year));
    this.thumbLabel.textContent = fmtGreg(this.year);
    this.track.setAttribute('aria-valuenow', this.year);
    this.track.setAttribute('aria-valuetext', this.valueText ? this.valueText(this.year) : fmtGreg(this.year));
  }

  render() {
    this.renderRuler(this.rulerGreg, this.gregTicks());
    this.renderRuler(this.rulerHijri, this.hijriTicks());
    this.renderEras();
    this.renderSnaps();
    this.renderMarks();
    this.renderDynasties();
    this.updateThumb();
  }

  /** Marks along the track where people and events are: [{ year, type, cat }]. */
  setMarks(list) {
    this.marks = list;
    this.renderMarks();
  }

  renderMarks() {
    if (!this.marksEl) return;
    this.marksEl.replaceChildren(...this.marks.map((m) => {
      const d = document.createElement('span');
      d.className = `tl-mark tl-mark-${m.type} cat-${m.cat}`;
      d.style.left = this.css(yearToPos(m.year));
      return d;
    }));
  }

  renderDynasties() {
    if (!this.dynEl) return;
    const width = this.track.clientWidth || 800;
    const rtl = dir() === 'rtl';
    const caption = document.createElement('span');
    caption.className = 'tl-dyn-caption';
    caption.textContent = t('dyn.caption');
    caption.style.left = this.css(yearToPos(CALIPHATES[0].from));
    const bands = CALIPHATES.map((c, i) => {
      const a = yearToPos(c.from);
      const b = yearToPos(c.to);
      const el = document.createElement('button');
      el.type = 'button';
      el.className = `tl-dyn tl-dyn-${i}`;
      el.style.left = this.css(rtl ? b : a);
      el.style.width = `${(b - a) * 100}%`;
      const name = t(c.key);
      el.title = `${name} · ${fmtGreg(c.from)} – ${fmtGreg(c.to)}`;
      el.setAttribute('aria-label', el.title);
      // Only write the name where it fits; the narrow bands keep it in the tooltip.
      if ((b - a) * width > name.length * 6.5 + 12) el.textContent = name;
      el.addEventListener('pointerdown', (ev) => ev.stopPropagation());
      el.addEventListener('click', () => this.setYear(c.from, 'jump'));
      return el;
    });
    this.dynEl.replaceChildren(caption, ...bands);
  }

  gregTicks() {
    const out = [];
    for (let y = -3000; y <= 2000; y += 50) {
      if (y === 0) continue;
      const pr = y % 1000 === 0 ? 0 : y % 500 === 0 ? 1 : y % 250 === 0 ? 2 : y % 100 === 0 ? 3 : 4;
      const { n, before } = y < 0 ? { n: -y, before: true } : { n: y, before: false };
      out.push({ p: yearToPos(y), pr, label: num(n), era: t(before ? 'era.greg.before' : 'era.greg.after') });
    }
    out.push({ p: yearToPos(1), pr: 0, label: num(1), era: t('era.greg.after') });
    return out;
  }

  hijriTicks() {
    const out = [{ p: yearToPos(622), pr: 0, label: num(1), era: t('era.hijri.after'), mark: true }];
    for (let h = 50; h <= 1450; h += 50) {
      const pr = h % 500 === 0 ? 1 : h % 100 === 0 ? 2 : 4;
      out.push({ p: yearToPos(gregOfHijriYear(h)), pr, label: num(h), era: t('era.hijri.after') });
    }
    for (let n = 100; n <= 3600; n += 100) {
      const pr = n % 1000 === 0 ? 1 : n % 500 === 0 ? 2 : 4;
      out.push({ p: yearToPos(gregOfHijriYear(1 - n)), pr, label: num(n), era: t('era.hijri.before') });
    }
    return out.filter((x) => x.p >= 0 && x.p <= 1);
  }

  renderRuler(el, ticks) {
    const width = this.track.clientWidth || 800;
    const minGap = 74;
    const placed = [];
    ticks.slice().sort((a, b) => a.pr - b.pr).forEach((tk) => {
      const x = tk.p * width;
      if (placed.every((q) => Math.abs(q.p * width - x) >= minGap)) placed.push(tk);
    });
    el.replaceChildren(...placed.map((tk) => {
      const d = document.createElement('div');
      d.className = `tick${tk.mark ? ' tick-mark' : ''}`;
      d.style.left = this.css(tk.p);
      d.innerHTML = `<span class="tick-n"></span> <span class="tick-era"></span>`;
      d.firstChild.textContent = tk.label;
      d.lastChild.textContent = tk.era;
      return d;
    }));
  }

  renderEras() {
    this.erasEl.replaceChildren(...ERAS.map((e, i) => {
      const a = yearToPos(e.from);
      const b = yearToPos(e.to);
      const d = document.createElement('div');
      d.className = `tl-era tl-era-${i}`;
      d.style.left = this.css(dir() === 'rtl' ? b : a);
      d.style.width = `${(b - a) * 100}%`;
      d.textContent = t(e.key);
      return d;
    }));
  }

  /** Mark the border maps a state is on (null clears): their dots, and a band from first to last. */
  setLife(years) {
    this.lifeYears = years && years.length ? years : null;
    this.renderLife();
  }

  renderLife() {
    if (!this.snapsEl) return;
    const on = new Set(this.lifeYears || []);
    this.snapsEl.querySelectorAll('.tl-snap').forEach((b) => b.classList.toggle('is-life', on.has(Number(b.dataset.year))));
    let band = this.snapsEl.querySelector('.tl-life');
    if (!this.lifeYears) { band?.remove(); return; }
    if (!band) {
      band = document.createElement('div');
      band.className = 'tl-life';
      band.setAttribute('aria-hidden', 'true');
      this.snapsEl.prepend(band);
    }
    const a = yearToPos(this.lifeYears[0]);
    const b = yearToPos(this.lifeYears[this.lifeYears.length - 1]);
    band.style.left = this.css(dir() === 'rtl' ? b : a);
    band.style.width = `${Math.max((b - a) * 100, 0.5)}%`;
  }

  renderSnaps() {
    this.snapsEl.replaceChildren(...this.snapYears.map((y) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'tl-snap';
      b.dataset.year = String(y);
      b.style.left = this.css(yearToPos(y));
      b.title = t('map.bordersAsOf', { year: fmtGreg(y) });
      b.setAttribute('aria-label', b.title);
      // 48 dots would be 48 Tab stops: the keyboard has the slider and the Previous/Next map buttons.
      b.tabIndex = -1;
      b.addEventListener('click', (ev) => { ev.stopPropagation(); this.setYear(y, 'snap'); });
      return b;
    }));
    this.renderLife();
  }
}
