// A 3D globe view of the same border map, people and events: drag to turn it, scroll or pinch to
// zoom, click a state or a point to open its card. Drawn on a canvas with no library: the year's
// states are painted once onto a flat world picture (equirectangular), and each frame every pixel
// of the globe looks up its latitude and longitude there (orthographic projection).

import { polityHue, featureSpot, blanksOf } from './map.js';

const RAD = Math.PI / 180;
// From this zoom the world picture is stretched past its pixels: borders are drawn as sharp lines instead.
const SHARP_ZOOM = 1.5;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

function polygonsOf(g) {
  if (!g) return [];
  if (g.type === 'Polygon') return [g.coordinates];
  if (g.type === 'MultiPolygon') return g.coordinates;
  return [];
}

function inRing(x, y, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]; const [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export class Globe {
  /**
   * host: the element the globe fills. opts: nameOf(name), tipFor(name), colors() -> { sea, land,
   * line, label, halo, ... }, onClick(latlng, feature|null), onContext(latlng), onItem(item),
   * labels: { role, help } for screen readers.
   */
  constructor(host, opts) {
    this.opts = opts;
    this.host = host;
    this.lat = 30; this.lng = 35; this.zoom = 1;
    this.feats = [];
    this.land = [];
    this.points = [];
    this.selected = null;
    this.tex = null;
    this.on = false;

    this.el = document.createElement('div');
    this.el.className = 'globe';
    this.el.hidden = true;
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'globe-canvas';
    this.canvas.tabIndex = 0;
    this.canvas.setAttribute('role', 'application');
    this.canvas.setAttribute('aria-roledescription', opts.labels.role);
    this.canvas.setAttribute('aria-label', opts.labels.help);
    this.tip = document.createElement('div');
    this.tip.className = 'globe-tip';
    this.tip.hidden = true;
    this.el.append(this.canvas, this.tip);
    host.append(this.el);
    this.ctx = this.canvas.getContext('2d');
    this.bind();
    new ResizeObserver(() => { if (this.on) this.draw(); }).observe(this.el);
  }

  // ---------- data ----------

  setLand(gj) {
    this.land = (gj?.features || []).filter((f) => f.geometry);
    this.texDirty = true;
    if (this.on) this.draw();
  }

  setBorders(gj) {
    this.feats = this.prep(gj);
    this.blanks = this.prep({ features: blanksOf(gj) }, true);
    this.texDirty = true;
    if (this.selected) this.selected = this.feats.find((x) => x.f.properties.NAME === this.selected.f.properties.NAME) || null;
    if (this.on) this.draw();
  }

  /**
   * Show another year's borders on one side of the compare divider ({ geojson, year }), or stop (null).
   * split() gives { x, mainLeft }: the divider's place (CSS pixels) and the current year's side.
   */
  setCompare(opts) {
    this.cmp = opts ? { year: opts.year, feats: this.prep(opts.geojson), blanks: this.prep({ features: blanksOf(opts.geojson) }, true) } : null;
    this.texDirty = true;
    if (this.on) this.draw();
  }

  /** Which year's map is under screen x: 'main' or 'other'. */
  sideAt(sx) {
    if (!this.cmp) return 'main';
    const s = this.opts.split?.();
    if (!s) return 'main';
    return (sx < s.x) === s.mainLeft ? 'main' : 'other';
  }

  prep(gj, blank = false) {
    return (gj?.features || []).filter((f) => f.geometry && (blank || f.properties?.NAME)).map((f) => {
      let minX = Infinity; let minY = Infinity; let maxX = -Infinity; let maxY = -Infinity;
      for (const poly of polygonsOf(f.geometry)) {
        for (const [x, y] of poly[0]) {
          if (x < minX) minX = x; if (x > maxX) maxX = x;
          if (y < minY) minY = y; if (y > maxY) maxY = y;
        }
      }
      const spot = featureSpot(f);
      return { f, box: [minX, minY, maxX, maxY], spot };
    });
  }

  /**
   * Cities, routes, journeys, battles, monuments, discoveries and regions of the year, as the page
   * lists them for the flat map: [{ place, kind, label, shape?, upto?, fade?, size? }].
   */
  setPlaces(list) {
    this.places = list || [];
    if (this.on) this.drawSoon();
  }

  /** [{ lat, lng, color, label, item }] */
  setPoints(list) {
    this.points = list;
    if (this.on) this.drawSoon();
  }

  /** A guided tour's path, as the flat map's setTourPath takes it, or null. */
  setTourPath(tp) {
    this.tour = tp;
    if (this.on) this.drawSoon();
  }

  drawTour(ctx, col) {
    const tp = this.tour;
    if (!tp) return;
    const { dpr } = this.view;
    this.tourHits = [];
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.setLineDash([]);
    ctx.strokeStyle = col.casing;
    ctx.globalAlpha = 0.5;
    ctx.lineWidth = 4.5 * dpr;
    ctx.beginPath(); this.tracePath(ctx, tp.path); ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.setLineDash([6 * dpr, 7 * dpr]);
    ctx.strokeStyle = col.tour;
    ctx.lineWidth = 2.2 * dpr;
    ctx.beginPath(); this.tracePath(ctx, tp.path); ctx.stroke();
    ctx.setLineDash([]);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    tp.stops.forEach((st, i) => {
      const p = this.project(st.lat, st.lng);
      if (!p) return;
      const cur = i === tp.current;
      const r = (cur ? 11 : 9) * dpr;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, 2 * Math.PI);
      ctx.fillStyle = cur ? col.tour : '#fff7e6';
      ctx.fill();
      ctx.lineWidth = 1.6 * dpr;
      ctx.strokeStyle = col.tour;
      ctx.stroke();
      ctx.fillStyle = cur ? '#fff7e6' : col.tour;
      ctx.font = `700 ${(cur ? 12 : 11) * dpr}px system-ui, sans-serif`;
      ctx.fillText(String(st.n), p.x, p.y + 0.5 * dpr);
      this.tourHits.push({ i: st.i ?? i, x: p.x / dpr, y: p.y / dpr, r: r / dpr + 3 });
    });
  }

  /** A pin for the "What happened here?" spot ({ lat, lng } or null). */
  setMark(ll) {
    this.mark = ll;
    if (this.on) this.drawSoon();
  }

  select(name) {
    this.selected = name ? this.feats.find((x) => x.f.properties.NAME === name) || null : null;
    if (this.on) this.drawSoon();
  }

  restyle() {
    this.texDirty = true;
    if (this.on) this.draw();
  }

  // ---------- showing ----------

  loadRelief(big) {
    if (this.relief || !this.opts.relief) return;
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => { this.texDirty = true; if (this.on) this.draw(); };
    img.src = big ? this.opts.relief.big : this.opts.relief.small;
    this.relief = img;
  }

  show({ lat, lng, zoom }) {
    this.lat = clamp(lat, -80, 80);
    this.lng = lng;
    this.zoom = clamp(zoom, 0.8, 12);
    this.on = true;
    this.el.hidden = false;
    this.draw();
  }

  hide() {
    this.on = false;
    this.el.hidden = true;
    this.tip.hidden = true;
    return { lat: this.lat, lng: ((this.lng + 540) % 360) - 180, zoom: this.zoom };
  }

  /** Turn the globe to a place (a card opened from the list or search). */
  flyTo(lat, lng) {
    if (!this.on || lat == null || lng == null || !this.view) return;
    const seen = this.project(lat, lng);
    if (seen && seen.depth > 0.6) return; // already in view
    const from = { lat: this.lat, lng: this.lng };
    let dl = ((lng - from.lng + 540) % 360) - 180;
    const to = { lat: clamp(lat, -75, 75), lng: from.lng + dl };
    this.stopMotion();
    this.spinAfter = performance.now() + 2500;
    if (reducedMotion()) { Object.assign(this, to); this.draw(); return; }
    const t0 = performance.now();
    cancelAnimationFrame(this.flyRaf);
    const step = (now) => {
      const k = Math.min(1, (now - t0) / 700);
      const e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
      this.lat = from.lat + (to.lat - from.lat) * e;
      this.lng = from.lng + dl * e;
      this.draw(k < 1);
      if (k < 1) this.flyRaf = requestAnimationFrame(step);
    };
    this.flyRaf = requestAnimationFrame(step);
  }

  /**
   * The globe drawn at `scale` pixels per CSS pixel, for a saved or printed picture:
   * { canvas, sky } (sky: the three colours of the backdrop, middle to edge).
   */
  snapshot(scale) {
    this.stopMotion();
    this.texDirty = true; // the theme may have changed for paper
    this.forceDpr = scale;
    try {
      this.draw();
      const c = document.createElement('canvas');
      c.width = this.canvas.width; c.height = this.canvas.height;
      c.getContext('2d').drawImage(this.canvas, 0, 0);
      return { canvas: c, sky: this.opts.colors().sky };
    } finally {
      this.forceDpr = null;
      this.texDirty = true;
      this.draw();
    }
  }

  zoomBy(f) {
    this.zoomTo((this.zoomGoal ?? this.zoom) * f);
  }

  // ---------- motion: gliding zoom, a coast after a flick, a slow turn during playback ----------

  zoomTo(z) {
    this.zoomGoal = clamp(z, 0.8, 12);
    if (reducedMotion()) { this.zoom = this.zoomGoal; this.zoomGoal = null; this.draw(); return; }
    this.animate();
  }

  /** Keep turning after a flick: vel in degrees a millisecond ({ lng, lat }). */
  coast(vel) {
    if (reducedMotion() || Math.hypot(vel.lng, vel.lat) < 0.004) { this.draw(); return; }
    this.vel = vel;
    this.animate();
  }

  stopMotion() {
    this.vel = null;
    this.zoomGoal = null;
  }

  /** A slow turn westward-to-east while the timeline plays (off with reduced motion). */
  setSpin(on) {
    this.spin = on && !reducedMotion();
    if (this.spin) this.animate();
  }

  animate() {
    if (this.animRaf || !this.on) return;
    let last = performance.now();
    let lastFull = 0;
    let rough = false;
    const step = (now) => {
      this.animRaf = null;
      if (!this.on) return;
      const dt = Math.min(64, now - last);
      last = now;
      let busy = false;
      if (this.zoomGoal != null) {
        const k = 1 - Math.exp(-dt / 70);
        this.zoom += (this.zoomGoal - this.zoom) * k;
        if (Math.abs(this.zoomGoal - this.zoom) < 0.002 * this.zoomGoal) { this.zoom = this.zoomGoal; this.zoomGoal = null; } else busy = true;
      }
      if (this.vel) {
        this.lng += this.vel.lng * dt;
        this.lat = clamp(this.lat + this.vel.lat * dt, -80, 80);
        const decay = Math.exp(-dt / 320);
        this.vel = { lng: this.vel.lng * decay, lat: this.vel.lat * decay };
        if (Math.hypot(this.vel.lng, this.vel.lat) < 0.002) this.vel = null; else busy = true;
      }
      const spinning = this.spin && !this.held && now > (this.spinAfter || 0);
      if (spinning) this.lng += (dt / 1000) * 4 / Math.max(1, this.zoom); // 4 degrees a second at the world view
      if (busy) { this.draw(true); rough = true; } else if (spinning) {
        // turning slowly: full detail, at most 20 frames a second, and fewer on a slow device
        // (each frame may use about a third of the time, so playback and the page stay smooth)
        if (now - lastFull > Math.max(50, 3 * (this.fullMs || 0))) {
          const t0 = performance.now();
          this.draw();
          this.fullMs = performance.now() - t0;
          lastFull = now;
          rough = false;
        }
      } else {
        if (rough) { this.draw(); rough = false; }
        // a turn that waits for the hand to rest keeps the loop; otherwise it ends here
        if (!this.spin || this.held) return;
      }
      this.animRaf = requestAnimationFrame(step);
    };
    this.animRaf = requestAnimationFrame(step);
  }

  // ---------- the flat world picture ----------

  buildTexture() {
    const big = Math.min(screen.width, screen.height) > 700 && (navigator.deviceMemory ?? 8) >= 4;
    this.loadRelief(big);
    this.tex = this.paint(this.feats, big ? 4096 : 2048, this.opts.year?.(), { plain: true, blanks: this.blanks });
    // the other year of a comparison, in less detail (it is half the globe at most)
    this.texB = this.cmp ? this.paint(this.cmp.feats, 2048, this.cmp.year, { blanks: this.cmp.blanks }) : null;
    this.texDirty = false;
    this.texVer = (this.texVer || 0) + 1;
    this.detail = null;
  }

  /**
   * The flat world picture of a list of states, W pixels wide. With plain, also the same picture
   * without the border lines (zoomed in, they are drawn sharp over it: see drawBorders).
   */
  paint(feats, W, year, { plain = false, win = null, H = W / 2, blanks = [] } = {}) {
    // win: only this part of the world ({ w, e, s, n } in degrees), without border lines
    const box = win || { w: -180, e: 180, s: -90, n: 90 };
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const g = c.getContext('2d', { willReadFrequently: true });
    const col = this.opts.colors();
    g.fillStyle = col.sea;
    g.fillRect(0, 0, W, H);
    const X = (lng) => ((lng - box.w) / (box.e - box.w)) * W;
    const Y = (lat) => ((box.n - lat) / (box.n - box.s)) * H;
    const meets = (b) => !win || (b[0] <= box.e && b[2] >= box.w && b[1] <= box.n && b[3] >= box.s);
    const path = (geom) => {
      g.beginPath();
      for (const poly of polygonsOf(geom)) {
        for (const ring of poly) {
          ring.forEach(([x, y], i) => (i ? g.lineTo(X(x), Y(y)) : g.moveTo(X(x), Y(y))));
          g.closePath();
        }
      }
    };
    g.fillStyle = col.land;
    for (const f of this.land) { path(f.geometry); g.fill('evenodd'); }
    // land where the map names no state
    if (col.blank) {
      g.fillStyle = col.blank;
      for (const { f, box: b } of blanks) if (meets(b)) { path(f.geometry); g.fill('evenodd'); }
    }
    g.lineJoin = 'round';
    for (const { f, box: b } of feats) {
      if (!meets(b)) continue;
      path(f.geometry);
      // the religions layer: one colour per religion, over the land colour
      if (col.relFill) {
        g.globalAlpha = col.relAlpha;
        g.fillStyle = col.relFill(f.properties.NAME, year);
      } else g.fillStyle = col.fill(polityHue(f.properties.NAME));
      g.fill('evenodd');
      g.globalAlpha = 1;
    }
    // mountains and the sea floor (Natural Earth shaded relief), under the borders
    if (this.relief?.complete && this.relief.naturalWidth) {
      g.globalCompositeOperation = 'multiply';
      g.globalAlpha = col.reliefAlpha ?? 1;
      const iw = this.relief.naturalWidth; const ih = this.relief.naturalHeight;
      g.drawImage(this.relief, ((box.w + 180) / 360) * iw, ((90 - box.n) / 180) * ih,
        ((box.e - box.w) / 360) * iw, ((box.n - box.s) / 180) * ih, 0, 0, W, H);
      g.globalAlpha = 1;
      g.globalCompositeOperation = 'source-over';
    }
    if (win) return { W, H, px: new Uint32Array(g.getImageData(0, 0, W, H).data.buffer), win };
    const bare = plain ? new Uint32Array(g.getImageData(0, 0, W, H).data.buffer) : null;
    g.lineWidth = W / 3000;
    for (const { f } of feats) {
      path(f.geometry);
      g.strokeStyle = col.stroke ? col.stroke(polityHue(f.properties.NAME)) : col.line;
      g.stroke();
    }
    const data = g.getImageData(0, 0, W, H);
    return { W, H, px: new Uint32Array(data.data.buffer), bare };
  }

  // ---------- drawing ----------

  size() {
    const r = this.el.getBoundingClientRect();
    return { w: Math.max(1, r.width), h: Math.max(1, r.height) };
  }

  /** The part of the globe's box not covered by the side panel: { left, right, top, bottom }. */
  inset() {
    // a saved picture has no panels over it: the globe sits in its middle
    if (this.forceDpr) return { left: 0, right: 0, top: 0, bottom: 0 };
    return this.opts.inset?.() || { left: 0, right: 0, top: 0, bottom: 0 };
  }

  radius(w, h) {
    const i = this.inset();
    return (Math.min(w - i.left - i.right, h - i.top - i.bottom) / 2) * 0.86 * this.zoom;
  }

  /** The middle of the free part, in CSS pixels. */
  middle(w, h) {
    const i = this.inset();
    return { x: (i.left + w - i.right) / 2, y: (i.top + h - i.bottom) / 2 };
  }

  drawSoon() {
    if (this.soon) return;
    this.soon = requestAnimationFrame(() => { this.soon = null; this.draw(); });
  }

  /** Draw the globe; rough (half resolution) while it is being turned. */
  draw(rough = false) {
    if (!this.on) return;
    if (this.texDirty || !this.tex) this.buildTexture();
    const { w, h } = this.size();
    const dpr = this.forceDpr ?? Math.min(window.devicePixelRatio || 1, 1.5) * (rough ? 0.5 : 1);
    const cw = Math.round(w * dpr); const ch = Math.round(h * dpr);
    if (this.canvas.width !== cw || this.canvas.height !== ch) { this.canvas.width = cw; this.canvas.height = ch; }
    const ctx = this.ctx;
    const col = this.opts.colors();
    const sharp = !rough && this.zoom >= SHARP_ZOOM && Boolean(this.tex.bare);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, cw, ch);
    const r = this.radius(w, h) * dpr;
    const mid = this.middle(w, h);
    const cx = Math.round(mid.x * dpr); const cy = Math.round(mid.y * dpr);

    // a faint glow around the globe
    const glow = ctx.createRadialGradient(cx, cy, r * 0.98, cx, cy, r * 1.12);
    glow.addColorStop(0, col.glow);
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, cw, ch);

    // the globe, pixel by pixel
    const x0 = Math.max(0, Math.floor(cx - r)); const x1 = Math.min(cw, Math.ceil(cx + r));
    const y0 = Math.max(0, Math.floor(cy - r)); const y1 = Math.min(ch, Math.ceil(cy + r));
    if (x1 > x0 && y1 > y0) {
      const img = ctx.createImageData(x1 - x0, y1 - y0);
      const out = new Uint32Array(img.data.buffer);
      // zoomed in and at rest: the picture without its (stretched, blurry) lines; drawBorders adds sharp ones
      const A = sharp ? { ...this.tex, px: this.tex.bare } : this.tex; const B = this.texB || A;
      const split = this.texB ? this.opts.split?.() : null;
      // pixels left of the divider show the current year where it reads first (left in English)
      const cut = split ? split.x * dpr : Infinity;
      const leftTex = !split || split.mainLeft ? A : B; const rightTex = !split || split.mainLeft ? B : A;
      const phi = this.lat * RAD;
      const sp = Math.sin(phi); const cp = Math.cos(phi);
      const lam = this.lng * RAD;
      const iw = x1 - x0;
      // the part of the world on screen, painted at screen resolution once the view has rested
      const D = sharp && this.detail?.ver === this.texVer ? this.detail : null;
      for (let py = y0; py < y1; py++) {
        const y = (cy - py - 0.5) / r;
        const yy = y * y;
        if (yy >= 1) continue;
        const row = (py - y0) * iw;
        const half = Math.sqrt(1 - yy) * r;
        const a = Math.max(x0, Math.floor(cx - half)); const b = Math.min(x1, Math.ceil(cx + half));
        for (let pxl = a; pxl < b; pxl++) {
          const x = (pxl + 0.5 - cx) / r;
          const d2 = x * x + yy;
          if (d2 >= 1) continue;
          const z = Math.sqrt(1 - d2);
          const lat = Math.asin(clamp(y * cp + z * sp, -1, 1));
          const lng = lam + Math.atan2(x, z * cp - y * sp);
          const T = pxl < cut ? leftTex : rightTex;
          if (D && T === A) {
            const ld = ((lng / RAD + 540) % 360) - 180; const la = lat / RAD;
            const { w, e, s: S, n } = D.win;
            if (ld >= w && ld < e && la > S && la <= n) {
              const dx = Math.floor(((ld - w) / (e - w)) * D.W); const dy = Math.floor(((n - la) / (n - S)) * D.H);
              out[row + pxl - x0] = D.px[Math.min(D.H - 1, dy) * D.W + Math.min(D.W - 1, dx)];
              continue;
            }
          }
          const W = T.W;
          let tx = Math.floor((lng + Math.PI) * (W / (2 * Math.PI))) % W;
          if (tx < 0) tx += W;
          const ty = Math.min(T.H - 1, Math.max(0, Math.floor((Math.PI / 2 - lat) * (T.H / Math.PI))));
          out[row + pxl - x0] = T.px[ty * W + tx];
        }
      }
      ctx.putImageData(img, x0, y0);
    }

    // light from the upper left, darker toward the rim
    const shade = ctx.createRadialGradient(cx - r * 0.35, cy - r * 0.35, r * 0.1, cx, cy, r);
    shade.addColorStop(0, `rgba(255,255,255,${col.light ?? 0.1})`);
    shade.addColorStop(0.7, 'rgba(0,0,0,0)');
    shade.addColorStop(1, col.rim);
    ctx.fillStyle = shade;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, 2 * Math.PI);
    ctx.fill();

    this.view = { cx, cy, r, dpr };
    this.labelBoxes = [];
    // comparing two years: the year's overlays on its own side, the other year's names on the other
    const split = this.cmp && this.opts.split?.();
    const side = (main) => {
      ctx.save();
      if (!split) return;
      const x = split.x * dpr;
      ctx.beginPath();
      if (main === split.mainLeft) ctx.rect(0, 0, x, ch); else ctx.rect(x, 0, cw - x, ch);
      ctx.clip();
    };
    side(true);
    if (sharp) { this.drawBorders(ctx, col); this.detailSoon(); }
    this.drawRegions(ctx, col);
    this.drawSelected(ctx);
    this.drawLines(ctx, col);
    if (!rough) this.drawLabels(ctx, col, this.feats);
    this.drawPlacePoints(ctx, col, rough);
    this.drawPoints(ctx);
    this.drawTour(ctx, col);
    ctx.restore();
    if (split && !rough) {
      side(false);
      this.drawLabels(ctx, col, this.cmp.feats);
      ctx.restore();
    }
    // the page loads the detailed border maps once the globe is zoomed in (and at rest)
    if (!rough && this.zoom !== this.toldZoom) { this.toldZoom = this.zoom; this.opts.onZoom?.(this.zoom); }
  }

  /** Once the view rests, paint the part of the world on screen at screen resolution (see draw). */
  detailSoon() {
    const { cx, cy, r } = this.view;
    const key = `${this.texVer}|${this.lat.toFixed(3)}|${this.lng.toFixed(3)}|${this.zoom.toFixed(3)}|${this.canvas.width}x${this.canvas.height}`;
    if (this.detail?.key === key || this.detailKey === key) return;
    this.detailKey = key;
    clearTimeout(this.detailT);
    this.detailT = setTimeout(() => {
      if (!this.on || this.detailKey !== key) return;
      // the latitudes and longitudes under a grid of screen points (relative to the view's longitude)
      const { dpr } = this.view;
      let w = Infinity; let e = -Infinity; let s = Infinity; let n = -Infinity; let edge = false;
      const W = this.canvas.width; const H = this.canvas.height;
      for (let i = 0; i <= 12; i++) {
        for (let j = 0; j <= 12; j++) {
          const ll = this.unproject((W * i) / 12 / dpr, (H * j) / 12 / dpr);
          if (!ll) { edge = true; continue; }
          const d = ((ll.lng - this.lng + 540) % 360) - 180;
          w = Math.min(w, d); e = Math.max(e, d); s = Math.min(s, ll.lat); n = Math.max(n, ll.lat);
        }
      }
      if (!Number.isFinite(w)) return;
      // the globe's rim on screen: what lies beyond the grid's last points shows too
      const pad = edge ? 8 : 1;
      w = this.lng + w - pad; e = this.lng + e + pad; s = Math.max(-90, s - pad); n = Math.min(90, n + pad);
      if (w < -180 || e > 180 || e - w > 200) return; // across the date line, or most of a hemisphere
      const perDeg = r * RAD; // screen pixels a degree, at the middle of the view
      const scale = Math.min(1, 4096 / ((e - w) * perDeg), 4096 / ((n - s) * perDeg));
      const pw = Math.max(64, Math.round((e - w) * perDeg * scale)); const ph = Math.max(64, Math.round((n - s) * perDeg * scale));
      this.detail = { ...this.paint(this.feats, pw, this.opts.year?.(), { win: { w, e, s, n }, H: ph, blanks: this.blanks }), key, ver: this.texVer };
      this.draw();
    }, 180);
  }

  /**
   * The states' borders as lines at screen resolution, for a zoomed-in view: only states that can be
   * on screen, and points less than about a pixel apart are skipped.
   */
  drawBorders(ctx, col) {
    const { dpr, r, cx, cy } = this.view;
    const W = this.canvas.width; const H = this.canvas.height;
    // how far from the middle of the view (in radians on the globe) the screen's corners reach
    const far = Math.min(Math.PI / 2, Math.asin(Math.min(1, Math.hypot(Math.max(cx, W - cx), Math.max(cy, H - cy)) / r)) + 0.02);
    const p0 = this.lat * RAD; const sp0 = Math.sin(p0); const cp0 = Math.cos(p0);
    const away = ([minX, minY, maxX, maxY]) => {
      const lat = ((minY + maxY) / 2) * RAD; const dl = ((minX + maxX) / 2 - this.lng) * RAD;
      const d = Math.acos(clamp(sp0 * Math.sin(lat) + cp0 * Math.cos(lat) * Math.cos(dl), -1, 1));
      const half = Math.hypot(maxX - minX, maxY - minY) * RAD / 2;
      return d - half > far;
    };
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(1, (col.lineW || 1.2) * dpr);
    const one = !col.stroke;
    if (one) { ctx.strokeStyle = col.line; ctx.beginPath(); }
    for (const { f, box } of this.feats) {
      if (away(box)) continue;
      if (!one) { ctx.strokeStyle = col.stroke(polityHue(f.properties.NAME)); ctx.beginPath(); }
      for (const poly of polygonsOf(f.geometry)) {
        for (const ring of poly) {
          let pen = false; let lx = 0; let ly = 0;
          for (let i = 0; i < ring.length; i++) {
            const pt = this.project(ring[i][1], ring[i][0]);
            if (!pt) { pen = false; continue; }
            if (pen) {
              if (Math.abs(pt.x - lx) + Math.abs(pt.y - ly) < 0.8 && i < ring.length - 1) continue;
              ctx.lineTo(pt.x, pt.y);
            } else ctx.moveTo(pt.x, pt.y);
            pen = true; lx = pt.x; ly = pt.y;
          }
        }
      }
      if (!one) ctx.stroke();
    }
    if (one) ctx.stroke();
    ctx.restore();
  }

  /** Screen position of a place, or null on the far side. */
  project(lat, lng) {
    const { cx, cy, r } = this.view;
    const phi = lat * RAD; const dl = (lng - this.lng) * RAD;
    const p0 = this.lat * RAD;
    const cosc = Math.sin(p0) * Math.sin(phi) + Math.cos(p0) * Math.cos(phi) * Math.cos(dl);
    if (cosc < 0) return null;
    return {
      x: cx + r * Math.cos(phi) * Math.sin(dl),
      y: cy - r * (Math.cos(p0) * Math.sin(phi) - Math.sin(p0) * Math.cos(phi) * Math.cos(dl)),
      depth: cosc,
    };
  }

  /** Latitude and longitude under a screen point (CSS pixels), or null off the globe. */
  unproject(sx, sy) {
    const { cx, cy, r, dpr } = this.view || {};
    if (!r) return null;
    const x = (sx * dpr - cx) / r; const y = (cy - sy * dpr) / r;
    const d2 = x * x + y * y;
    if (d2 > 1) return null;
    const z = Math.sqrt(1 - d2);
    const p0 = this.lat * RAD;
    const lat = Math.asin(y * Math.cos(p0) + z * Math.sin(p0)) / RAD;
    const lng = this.lng + Math.atan2(x, z * Math.cos(p0) - y * Math.sin(p0)) / RAD;
    return { lat, lng: ((lng + 540) % 360) - 180 };
  }

  drawSelected(ctx) {
    if (!this.selected) return;
    ctx.save();
    ctx.lineWidth = 2.2 * this.view.dpr;
    ctx.strokeStyle = this.opts.colors().select;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (const poly of polygonsOf(this.selected.f.geometry)) {
      for (const ring of poly) {
        let pen = false;
        const step = Math.max(1, Math.floor(ring.length / 400));
        for (let i = 0; i < ring.length; i += step) {
          const p = this.project(ring[i][1], ring[i][0]);
          if (!p) { pen = false; continue; }
          if (pen) ctx.lineTo(p.x, p.y); else ctx.moveTo(p.x, p.y);
          pen = true;
        }
      }
    }
    ctx.stroke();
    ctx.restore();
  }

  /** A line through [lat, lng] points, lifted where it goes behind the globe; returns the screen points. */
  tracePath(ctx, pts) {
    let pen = false;
    const seen = [];
    for (const [lat, lng] of pts) {
      const p = this.project(lat, lng);
      if (!p) { pen = false; seen.push(null); continue; }
      if (pen) ctx.lineTo(p.x, p.y); else ctx.moveTo(p.x, p.y);
      pen = true;
      seen.push(p);
    }
    return seen;
  }

  /**
   * Closed rings for filling: points behind the globe are moved to its edge, so an area half out of
   * sight is filled up to the edge. False when no part of it is in front.
   */
  traceArea(ctx, rings) {
    const { cx, cy, r } = this.view;
    const p0 = this.lat * RAD;
    let any = false;
    for (const ring of rings) {
      const pts = ring.map(([lat, lng]) => this.project(lat, lng));
      if (!pts.some(Boolean)) continue;
      any = true;
      pts.forEach((p, i) => {
        let q = p;
        if (!q) {
          const phi = ring[i][0] * RAD; const dl = (ring[i][1] - this.lng) * RAD;
          const x = Math.cos(phi) * Math.sin(dl);
          const y = Math.cos(p0) * Math.sin(phi) - Math.sin(p0) * Math.cos(phi) * Math.cos(dl);
          const d = Math.hypot(x, y) || 1;
          q = { x: cx + (r * x) / d, y: cy - (r * y) / d };
        }
        if (i) ctx.lineTo(q.x, q.y); else ctx.moveTo(q.x, q.y);
      });
      ctx.closePath();
    }
    return any;
  }

  drawRegions(ctx, col) {
    const { dpr, r } = this.view;
    this.regionHits = [];
    const thin = clamp(r / dpr / 450, 0.4, 1); // on a small globe thick outlines would hide narrow areas
    for (const x of this.places || []) {
      if (x.kind !== 'region' || !x.shape) continue;
      const c = col.region[x.place.kind] || col.region.state;
      const hatched = x.place.kind === 'occupied' || x.place.kind === 'nsgt';
      ctx.beginPath();
      if (!this.traceArea(ctx, x.shape.rings)) continue; // all of it is behind the globe
      ctx.fillStyle = hatched ? this.hatch(ctx, c) : c;
      ctx.globalAlpha = hatched ? 0.9 : 0.28;
      ctx.fill('evenodd');
      ctx.globalAlpha = 1;
      ctx.beginPath();
      for (const ring of x.shape.rings) this.tracePath(ctx, ring);
      ctx.strokeStyle = c;
      // the open card's area stands out, as on the flat map
      ctx.lineWidth = (x.place === this.opts.openPlace?.() ? 3.5 : 1.6) * dpr * thin;
      ctx.stroke();
      this.regionHits.push(x);
    }
  }

  hatch(ctx, color) {
    this.hatches ??= new Map();
    const key = `${color}|${this.view.dpr}`;
    if (!this.hatches.has(key)) {
      const s = Math.round(7 * this.view.dpr);
      const c = document.createElement('canvas');
      c.width = s; c.height = s;
      const g = c.getContext('2d');
      g.strokeStyle = color;
      g.lineWidth = Math.max(1, 1.6 * this.view.dpr);
      g.beginPath();
      g.moveTo(0, s); g.lineTo(s, 0);
      g.moveTo(-s / 2, s / 2); g.lineTo(s / 2, -s / 2);
      g.moveTo(s / 2, s * 1.5); g.lineTo(s * 1.5, s / 2);
      g.stroke();
      this.hatches.set(key, ctx.createPattern(c, 'repeat'));
    }
    return this.hatches.get(key);
  }

  drawLines(ctx, col) {
    const { dpr } = this.view;
    this.lineHits = [];
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    for (const x of this.places || []) {
      let paths; let color; let dash;
      if (x.kind === 'route') {
        paths = x.place.paths;
        color = col.route[x.place.kind] || col.route.trade;
        dash = x.place.kind === 'sea' ? [2, 6] : [7, 5];
      } else if (x.kind === 'journey') {
        const upto = Math.max(0, x.upto ?? x.place.stops.length - 1);
        paths = [x.place.stops.slice(0, upto + 1).map((st) => [st.lat, st.lng])];
        color = col.journey[x.place.kind] || col.journey.journey;
        dash = [];
      } else continue;
      for (const path of paths) {
        ctx.setLineDash([]);
        ctx.strokeStyle = col.casing;
        ctx.lineWidth = 4.5 * dpr;
        ctx.globalAlpha = 0.55;
        ctx.beginPath();
        const seen = this.tracePath(ctx, path);
        ctx.stroke();
        ctx.globalAlpha = 1;
        ctx.setLineDash(dash.map((d) => d * dpr));
        ctx.strokeStyle = color;
        ctx.lineWidth = 2.4 * dpr;
        ctx.beginPath();
        this.tracePath(ctx, path);
        ctx.stroke();
        this.lineHits.push({ x, seen: seen.map((q) => q && { x: q.x / dpr, y: q.y / dpr }) });
      }
      if (x.kind === 'journey') {
        const last = paths[0].at(-1);
        const p = last && this.project(last[0], last[1]);
        if (p) {
          ctx.setLineDash([]);
          ctx.beginPath();
          ctx.arc(p.x, p.y, 5 * dpr, 0, 2 * Math.PI);
          ctx.fillStyle = color;
          ctx.fill();
          ctx.lineWidth = 1.5 * dpr;
          ctx.strokeStyle = '#fff';
          ctx.stroke();
        }
      }
    }
    ctx.setLineDash([]);
  }

  drawPlacePoints(ctx, col, rough) {
    const { dpr, r } = this.view;
    this.placeShown = [];
    const GLYPH = { battle: '⚔', monument: '⌂', discovery: '✦' };
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const named = [];
    for (const x of this.places || []) {
      if (!['city', 'battle', 'monument', 'discovery'].includes(x.kind)) continue;
      const p = this.project(x.place.lat, x.place.lng);
      if (!p) continue;
      ctx.globalAlpha = Math.min(1, 0.35 + p.depth) * (x.fade ?? 1);
      if (x.kind === 'city') {
        const rr = (2.2 + (x.size || 0) * 0.8) * dpr;
        ctx.beginPath();
        ctx.arc(p.x, p.y, rr, 0, 2 * Math.PI);
        ctx.fillStyle = col.city;
        ctx.fill();
        ctx.lineWidth = 1.4 * dpr;
        ctx.strokeStyle = col.cityRing;
        ctx.stroke();
        // names of the bigger cities once the globe is large enough to hold them
        if (!rough && p.depth > 0.3 && r / dpr > 300 + (4 - (x.size || 0)) * 200) named.push({ x, p });
      } else {
        const rr = 8 * dpr;
        ctx.beginPath();
        ctx.arc(p.x, p.y, rr, 0, 2 * Math.PI);
        ctx.fillStyle = col.pointBg[x.kind];
        ctx.fill();
        ctx.lineWidth = 1.4 * dpr;
        ctx.strokeStyle = '#fff';
        ctx.stroke();
        ctx.fillStyle = '#fff';
        ctx.font = `${Math.round(10 * dpr)}px system-ui, sans-serif`;
        ctx.fillText(GLYPH[x.kind], p.x, p.y + 0.5 * dpr);
      }
      this.placeShown.push({ x, sx: p.x / dpr, sy: p.y / dpr });
    }
    ctx.globalAlpha = 1;
    ctx.lineJoin = 'round';
    // the biggest cities first; a name that would cover another tries the other side of its dot
    named.sort((a, b) => (b.x.size || 0) - (a.x.size || 0));
    for (const { x, p } of named) {
      const px = (10.5 + (x.size || 0) * 0.5) * dpr;
      ctx.font = `${(x.size || 0) >= 3 ? 600 : 400} ${Math.round(px)}px 'IBM Plex Sans Arabic', system-ui, sans-serif`;
      const tw = ctx.measureText(x.label).width;
      const at = [p.y - 10 * dpr, p.y + 11 * dpr].find((y) => this.claim([p.x - tw / 2 - 2, y - px / 2 - 1, p.x + tw / 2 + 2, y + px / 2 + 1]));
      if (at == null) continue;
      ctx.globalAlpha = Math.min(1, (p.depth - 0.3) * 3) * (x.fade ?? 1);
      ctx.strokeStyle = col.halo;
      ctx.lineWidth = 3 * dpr;
      ctx.strokeText(x.label, p.x, at);
      ctx.fillStyle = col.label;
      ctx.fillText(x.label, p.x, at);
    }
    ctx.globalAlpha = 1;
  }

  /** Room for a name: true (and the room is taken) unless it would cover another name. */
  claim(box) {
    const hit = this.labelBoxes.some((q) => box[0] < q[2] && box[2] > q[0] && box[1] < q[3] && box[3] > q[1]);
    if (!hit) this.labelBoxes.push(box);
    return !hit;
  }

  drawLabels(ctx, col, feats) {
    const { r, dpr } = this.view;
    const scale = r / 90; // pixels per degree near the middle
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    // states and empires first and in heavier letters, then peoples and cultures
    const quiet = (x) => (this.opts.isPeople?.(x.f.properties.NAME) ? 1 : 0);
    const list = feats.filter((x) => x.spot && Math.sqrt(x.spot.size) * scale >= 30 * dpr)
      .map((x) => ({ ...x, people: quiet(x) }))
      .sort((a, b) => a.people - b.people || b.spot.size - a.spot.size);
    const slant = document.documentElement.dir === 'rtl' ? '' : 'italic ';
    for (const { f, spot, people } of list) {
      const side = Math.sqrt(spot.size) * scale;
      const p = this.project(spot.anchor.lat, spot.anchor.lng);
      if (!p || p.depth < 0.25) continue;
      // bigger states get bigger names; a state seen edge-on gets smaller ones
      const px = clamp(side / 9, 11 * dpr, (people ? 13 : 18) * dpr) * (0.75 + 0.25 * p.depth);
      ctx.font = `${people ? `${slant}400` : '600'} ${Math.round(px)}px 'IBM Plex Sans Arabic', system-ui, sans-serif`;
      const text = this.opts.nameOf(f.properties.NAME);
      // a long name goes on two lines rather than spilling out of its state
      let lines = [text];
      if (ctx.measureText(text).width > side * 1.4) {
        const words = text.split(' ');
        if (words.length < 2) continue;
        let best = null;
        for (let i = 1; i < words.length; i++) {
          const a = words.slice(0, i).join(' '); const b = words.slice(i).join(' ');
          const w = Math.max(ctx.measureText(a).width, ctx.measureText(b).width);
          if (!best || w < best.w) best = { w, lines: [a, b] };
        }
        if (best.w > side * 1.4) continue;
        lines = best.lines;
      }
      const tw = Math.max(...lines.map((l) => ctx.measureText(l).width));
      const lh = px * 1.15;
      const top = p.y - (lh * lines.length) / 2;
      if (!this.claim([p.x - tw / 2 - 3, top - 2, p.x + tw / 2 + 3, top + lh * lines.length + 2])) continue;
      ctx.globalAlpha = Math.min(1, (p.depth - 0.25) * 3);
      ctx.strokeStyle = col.halo;
      ctx.lineWidth = 3.2 * dpr;
      lines.forEach((l, i) => {
        const y = top + lh * (i + 0.5);
        ctx.strokeText(l, p.x, y);
        ctx.fillStyle = col.label;
        ctx.fillText(l, p.x, y);
      });
    }
    ctx.globalAlpha = 1;
  }

  drawPoints(ctx) {
    const { dpr } = this.view;
    this.shown = [];
    // a quiz question the people's and events' markers would answer
    if (this.opts.hidePoints?.()) return;
    for (const pt of this.points) {
      const p = this.project(pt.lat, pt.lng);
      if (!p) continue;
      const rr = (pt.item?.type === 'person' ? 5 : 4.5) * dpr;
      ctx.globalAlpha = Math.min(1, 0.35 + p.depth) * (pt.fade ?? 1);
      ctx.beginPath();
      ctx.arc(p.x, p.y, rr, 0, 2 * Math.PI);
      ctx.fillStyle = pt.color;
      ctx.fill();
      ctx.lineWidth = 1.5 * dpr;
      ctx.strokeStyle = '#fff';
      ctx.stroke();
      this.shown.push({ pt, x: p.x / dpr, y: p.y / dpr });
    }
    ctx.globalAlpha = 1;
    const m = this.mark && this.project(this.mark.lat, this.mark.lng);
    if (m) {
      ctx.beginPath();
      ctx.arc(m.x, m.y, 9 * dpr, 0, 2 * Math.PI);
      ctx.fillStyle = this.opts.colors().select;
      ctx.fill();
      ctx.lineWidth = 3 * dpr;
      ctx.strokeStyle = '#fff8e8';
      ctx.stroke();
    }
  }

  // ---------- what is under the pointer ----------

  pointAt(sx, sy) {
    let best = null; let bd = 11 * 11;
    for (const s of this.shown || []) {
      const d = (s.x - sx) ** 2 + (s.y - sy) ** 2;
      if (d < bd) { bd = d; best = s.pt; }
    }
    return best;
  }

  /** A city, battle, monument, discovery, route, journey or region under a screen point. */
  placeAt(sx, sy, ll) {
    let best = null; let bd = 10 * 10;
    for (const s of this.placeShown || []) {
      const d = (s.sx - sx) ** 2 + (s.sy - sy) ** 2;
      if (d < bd) { bd = d; best = s.x; }
    }
    if (best) return best;
    bd = 7 * 7;
    for (const { x, seen } of this.lineHits || []) {
      for (let i = 1; i < seen.length; i++) {
        const a = seen[i - 1]; const b = seen[i];
        if (!a || !b) continue;
        const dx = b.x - a.x; const dy = b.y - a.y;
        const k = Math.max(0, Math.min(1, ((sx - a.x) * dx + (sy - a.y) * dy) / (dx * dx + dy * dy || 1)));
        const d = (a.x + k * dx - sx) ** 2 + (a.y + k * dy - sy) ** 2;
        if (d < bd) { bd = d; best = x; }
      }
    }
    if (best || !ll) return best;
    for (const x of this.regionHits || []) {
      const rings = x.shape.rings.map((ring) => ring.map(([la, ln]) => [ln, la]));
      // inside an odd number of rings, as it is filled: a hole in the area is not part of it
      if (rings.filter((ring) => inRing(ll.lng, ll.lat, ring)).length % 2) return x;
    }
    return null;
  }

  featureAt(lat, lng, feats = this.feats) {
    let best = null; let bestA = Infinity;
    for (const x of feats) {
      const [a, b, c, d] = x.box;
      if (lng < a || lng > c || lat < b || lat > d) continue;
      for (const poly of polygonsOf(x.f.geometry)) {
        if (!inRing(lng, lat, poly[0])) continue;
        if (poly.slice(1).some((hole) => inRing(lng, lat, hole))) continue;
        const area = (c - a) * (d - b);
        if (area < bestA) { bestA = area; best = x.f; }
      }
    }
    return best;
  }

  // ---------- input ----------

  bind() {
    const cv = this.canvas;
    const ptrs = new Map();
    let moved = 0; let pinch = null; let settle = null;
    let track = []; // the last moves of a drag, to measure the flick
    const local = (e) => { const b = cv.getBoundingClientRect(); return { x: e.clientX - b.left, y: e.clientY - b.top }; };
    const roughDraw = () => {
      this.draw(true);
      clearTimeout(settle);
      settle = setTimeout(() => this.draw(), 140);
    };
    cv.addEventListener('pointerdown', (e) => {
      try { cv.setPointerCapture(e.pointerId); } catch { /* a pointer already gone */ }
      ptrs.set(e.pointerId, local(e));
      moved = 0;
      track = [];
      this.stopMotion();
      this.held = true;
      this.tip.hidden = true;
      if (ptrs.size === 2) {
        const [a, b] = [...ptrs.values()];
        pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), zoom: this.zoom };
      }
    });
    cv.addEventListener('pointermove', (e) => {
      const p = local(e);
      if (!ptrs.has(e.pointerId)) { this.hover(p); return; }
      const last = ptrs.get(e.pointerId);
      ptrs.set(e.pointerId, p);
      if (ptrs.size === 2 && pinch) {
        const [a, b] = [...ptrs.values()];
        this.zoom = clamp(pinch.zoom * (Math.hypot(a.x - b.x, a.y - b.y) / (pinch.d || 1)), 0.8, 12);
        moved += 10;
        roughDraw();
        return;
      }
      const dx = p.x - last.x; const dy = p.y - last.y;
      moved += Math.abs(dx) + Math.abs(dy);
      const { w, h } = this.size();
      const r = this.radius(w, h);
      this.lng -= (dx / r) / RAD;
      this.lat = clamp(this.lat + (dy / r) / RAD, -80, 80);
      const now = performance.now();
      track.push({ t: now, lng: this.lng, lat: this.lat });
      while (track.length > 2 && now - track[0].t > 90) track.shift();
      roughDraw();
    });
    const up = (e) => {
      const was = ptrs.has(e.pointerId);
      ptrs.delete(e.pointerId);
      if (ptrs.size < 2) pinch = null;
      if (!ptrs.size) {
        this.held = false;
        this.spinAfter = performance.now() + 2500;
        if (this.spin) this.animate();
      }
      if (was && moved < 6 && e.type === 'pointerup') { this.click(local(e)); return; }
      // a flick: keep turning, slowing down
      const a = track[0]; const b = track.at(-1);
      if (was && !ptrs.size && a && b && b.t > a.t && performance.now() - b.t < 60) {
        clearTimeout(settle);
        this.coast({ lng: (b.lng - a.lng) / (b.t - a.t), lat: (b.lat - a.lat) / (b.t - a.t) });
      }
    };
    cv.addEventListener('pointerup', up);
    cv.addEventListener('pointercancel', up);
    cv.addEventListener('pointerleave', () => { this.tip.hidden = true; });
    cv.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      const ll = this.unproject(local(e).x, local(e).y);
      if (ll) this.opts.onContext?.(ll);
    });
    // press and hold on a touch screen does the same
    let hold = null;
    cv.addEventListener('pointerdown', (e) => {
      clearTimeout(hold);
      if (e.pointerType !== 'touch') return;
      const at = local(e);
      hold = setTimeout(() => { if (moved < 6 && ptrs.size === 1) { ptrs.clear(); const ll = this.unproject(at.x, at.y); if (ll) this.opts.onContext?.(ll); } }, 600);
    });
    cv.addEventListener('pointerup', () => clearTimeout(hold));
    cv.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.spinAfter = performance.now() + 2500;
      this.zoomTo((this.zoomGoal ?? this.zoom) * Math.exp(-e.deltaY * 0.0015));
    }, { passive: false });
    cv.addEventListener('keydown', (e) => {
      const stepDeg = 8 / this.zoom;
      const keys = {
        ArrowLeft: () => { this.lng -= stepDeg; }, ArrowRight: () => { this.lng += stepDeg; },
        ArrowUp: () => { this.lat = clamp(this.lat + stepDeg, -80, 80); }, ArrowDown: () => { this.lat = clamp(this.lat - stepDeg, -80, 80); },
        '+': () => this.zoomBy(1.25), '=': () => this.zoomBy(1.25),
        '-': () => this.zoomBy(1 / 1.25),
        Enter: () => {
          const ll = { lat: this.lat, lng: ((this.lng + 540) % 360) - 180 };
          this.opts.onClick?.(ll, this.featureAt(ll.lat, ll.lng));
        },
      };
      if (!keys[e.key]) return;
      e.preventDefault();
      e.stopPropagation();
      keys[e.key]();
      if (e.key.startsWith('Arrow')) this.draw();
    });
  }

  hover(p) {
    if (this.hoverRaf) return;
    this.hoverRaf = requestAnimationFrame(() => {
      this.hoverRaf = null;
      const main = this.sideAt(p.x) === 'main';
      const pt = main && this.pointAt(p.x, p.y);
      let text = pt?.label;
      const ll = this.unproject(p.x, p.y);
      const place = main && !text && this.placeAt(p.x, p.y, ll);
      if (place) text = place.label;
      if (!text) {
        const f = ll && this.featureAt(ll.lat, ll.lng, main ? this.feats : this.cmp.feats);
        text = f ? this.opts.tipFor(f.properties.NAME, main ? undefined : this.cmp.year) : '';
        if (!f && ll && this.opts.blankTip && this.featureAt(ll.lat, ll.lng, main ? this.blanks : this.cmp.blanks)) text = this.opts.blankTip();
      }
      this.canvas.style.cursor = pt || place ? 'pointer' : 'grab';
      this.tip.hidden = !text;
      if (!text) return;
      this.tip.textContent = text;
      this.tip.style.left = `${p.x}px`;
      this.tip.style.top = `${p.y - 14}px`;
    });
  }

  click(p) {
    if (this.sideAt(p.x) !== 'main') return; // the other year of a comparison only shows
    const stop = this.tour && (this.tourHits || []).find((h) => Math.hypot(h.x - p.x, h.y - p.y) <= h.r);
    if (stop) { this.opts.onTourStop?.(stop.i); return; }
    const pt = this.pointAt(p.x, p.y);
    if (pt?.item) { this.opts.onItem(pt.item); return; }
    const ll = this.unproject(p.x, p.y);
    const place = this.placeAt(p.x, p.y, ll);
    if (place && !this.opts.picking?.()) { this.opts.onPlace?.(place.place, place.kind, ll && [ll.lat, ll.lng]); return; }
    if (!ll) return;
    const f = this.featureAt(ll.lat, ll.lng);
    this.opts.onClick?.(ll, f);
  }
}
