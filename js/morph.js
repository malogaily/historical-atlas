// The change from one border map to the next, as movement: land that changes hands is taken by an
// edge that sweeps from the state gaining it, and land that does not change stays still.
//
// Both maps are painted small, one flat colour per state, and compared point by point. Each point that
// changes gets a moment (0..1) from its distance to the new owner's old land. The two full maps are
// then shown through a mask that follows those moments, so nothing is redrawn while it moves.

const SEA = 0;
const BLANK = 1;
const MAX_POINTS = 330000;

const hash1 = (id) => (id * 91) & 63;
const hash2 = (id) => (id * 37 + 11) & 255;

/** Which state each point of the view belongs to. `ids` gives a state's number from its name. */
function ownersOf(layer, view, w, h, s, ids) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.setTransform(s, 0, 0, s, -view.x * s, -view.y * s);
  layer.eachLayer((l) => {
    const p = l.feature?.properties;
    if (!p || !l._parts?.length) return;
    const id = p.blank ? BLANK : ids(p.NAME);
    ctx.fillStyle = `rgb(${id & 255},${(id >> 8) | (hash1(id) << 2)},${hash2(id)})`;
    ctx.beginPath();
    for (const ring of l._parts) {
      ring.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
      ctx.closePath();
    }
    ctx.fill('evenodd');
  });
  const d = ctx.getImageData(0, 0, w, h).data;
  const out = new Uint16Array(w * h);
  for (let i = 0, k = 0; i < out.length; i++, k += 4) {
    if (!d[k + 3]) { out[i] = SEA; continue; }
    const id = d[k] | ((d[k + 1] & 3) << 8);
    // a blended point on an edge names no state: it goes with its neighbour
    const ok = d[k + 3] === 255 && (d[k + 1] >> 2) === hash1(id) && d[k + 2] === hash2(id);
    out[i] = ok ? id : i % w ? out[i - 1] : SEA;
  }
  return out;
}

/** How much of the globe a state covers, in or out of view (the unit does not matter, only the proportion). */
function wholeSize(layer, name) {
  const under = (ring) => Math.abs(ring.reduce((sum, [x, y], i) => {
    const [px, py] = ring[i ? i - 1 : ring.length - 1];
    return sum + (x - px) * (Math.sin(y * Math.PI / 180) + Math.sin(py * Math.PI / 180));
  }, 0));
  let size = 0;
  layer.eachLayer((l) => {
    const g = l.feature?.properties?.NAME === name && l.feature.geometry;
    if (!g) return;
    for (const [outer, ...holes] of g.type === 'Polygon' ? [g.coordinates] : g.coordinates) {
      size += under(outer) - holes.reduce((sum, h) => sum + under(h), 0);
    }
  });
  return size;
}

/**
 * States that only change their name: old number → new, when each covers most of the other. The whole states
 * must be alike as well (`alike`): with only Pakistan in view it is still not British India under a new name.
 */
function renamesOf(A, B, names, oldNames, newNames, alike) {
  const a = new Uint32Array(names.length);
  const b = new Uint32Array(names.length);
  const both = new Map();
  for (let i = 0; i < A.length; i++) {
    a[A[i]]++; b[B[i]]++;
    if (A[i] !== B[i] && A[i] > BLANK && B[i] > BLANK) { const k = A[i] * 1024 + B[i]; both.set(k, (both.get(k) || 0) + 1); }
  }
  const out = new Map();
  for (const [k, n] of both) {
    const from = (k / 1024) | 0;
    const to = k % 1024;
    if (!newNames.has(names[from]) && !oldNames.has(names[to]) && n > a[from] * 0.55 && n > b[to] * 0.55
        && alike(names[from], names[to])) out.set(from, to);
  }
  return { a, b, renames: out };
}

/** What changed in the view: states that appear, leave, grow or shrink, the largest change first. */
function changesOf({ a, b, renames }, total, names, oldNames, newNames) {
  const out = { renamed: [], added: [], larger: [], smaller: [], gone: [] };
  const least = total * 0.003;
  const old = new Map([...renames].map(([from, to]) => [to, from]));
  for (let id = 2; id < names.length; id++) {
    if (renames.has(id)) continue; // told under its new name
    const name = names[id];
    const from = old.get(id);
    const before = a[from ?? id];
    if (from != null && b[id] >= least) out.renamed.push([[names[from], name], b[id]]);
    const diff = b[id] - before;
    if (Math.abs(diff) < least) continue;
    if (from == null && !oldNames.has(name)) out.added.push([name, diff]);
    else if (from == null && !newNames.has(name)) out.gone.push([name, -diff]);
    else if (diff > before * 0.25) out.larger.push([name, diff]);
    else if (-diff > before * 0.25) out.smaller.push([name, -diff]);
  }
  for (const k of Object.keys(out)) out[k] = out[k].sort((x, y) => y[1] - x[1]).map(([n]) => n);
  return out;
}

/** The moment each changing point changes, and how fast the edge passes there. */
function schedule(was, B, w, h, renames) {
  const n = was.length;
  // a state that only changes its name keeps its land: its colour fades to the new one
  const A = renames.size ? was.map((id) => renames.get(id) ?? id) : was;
  const tau = new Float32Array(n).fill(-1);
  const pace = new Float32Array(n); // points the edge crosses in the whole change; 0 = a plain fade
  const seen = new Uint8Array(n);
  const part = new Int32Array(n);
  const queue = new Int32Array(n);
  const dist = new Int32Array(n).fill(-1);
  const active = [];
  const near = (i, eight) => {
    const x = i % w; const l = x > 0; const r = x < w - 1; const u = i >= w; const d = i < n - w;
    const out = [];
    if (l) out.push(i - 1);
    if (r) out.push(i + 1);
    if (u) out.push(i - w);
    if (d) out.push(i + w);
    if (eight) {
      if (l && u) out.push(i - w - 1);
      if (r && u) out.push(i - w + 1);
      if (l && d) out.push(i + w - 1);
      if (r && d) out.push(i + w + 1);
    }
    return out;
  };
  for (let start = 0; start < n; start++) {
    if (seen[start] || A[start] === B[start]) continue;
    // one connected piece of land with one new owner
    const owner = B[start];
    let len = 0;
    let sx = 0;
    let sy = 0;
    part[len++] = start;
    seen[start] = 1;
    let tail = 0;
    for (let k = 0; k < len; k++) {
      const i = part[k];
      sx += i % w; sy += (i / w) | 0;
      let edge = false;
      for (const j of near(i)) {
        if (B[j] !== owner) continue;
        if (A[j] === owner) edge = true;
        else if (!seen[j]) { seen[j] = 1; part[len++] = j; }
      }
      if (edge) { dist[i] = 0; queue[tail++] = i; }
    }
    if (!tail) {
      // a new state: it grows from its middle
      const cx = sx / len; const cy = sy / len;
      let best = start; let bd = Infinity;
      for (let k = 0; k < len; k++) {
        const d = (part[k] % w - cx) ** 2 + (((part[k] / w) | 0) - cy) ** 2;
        if (d < bd) { bd = d; best = part[k]; }
      }
      dist[best] = 0;
      queue[tail++] = best;
    }
    let far = 0;
    for (let q = 0; q < tail; q++) {
      const i = queue[q];
      const d = dist[i];
      far = d;
      // every other ring takes the corners too, which keeps the edge round
      for (const j of near(i, d % 2 === 1)) if (dist[j] < 0 && B[j] === owner && A[j] !== owner) { dist[j] = d + 1; queue[tail++] = j; }
    }
    // over a wide stretch the edge runs unevenly, like a coast, not as a ruler
    const sway = far > 24 ? far * 0.07 : 0;
    for (let k = 0; k < len; k++) {
      const i = part[k];
      let d = dist[i] < 0 ? far : dist[i];
      if (sway) {
        const x = i % w; const y = (i / w) | 0;
        d += sway * Math.min(1, d / 20) * (Math.sin(x / 23 + y / 31) + Math.sin(y / 17 - x / 41 + 2) + 0.6 * Math.sin(x / 9 - y / 13));
      }
      tau[i] = Math.min(far, Math.max(0, d)) / (far + 1);
      pace[i] = far + 1;
      active.push(i);
    }
  }
  if (A !== was) for (let i = 0; i < n; i++) if (tau[i] < 0 && was[i] !== B[i]) { tau[i] = 0; active.push(i); }
  // the lines have some width: the points beside a change go with it
  let from = 0;
  for (let ring = 0; ring < 2; ring++) {
    const to = active.length;
    for (let k = from; k < to; k++) {
      const i = active[k];
      for (const j of near(i, true)) if (tau[j] < 0) { tau[j] = tau[i]; pace[j] = pace[i]; active.push(j); }
    }
    from = to;
  }
  return { tau, pace, active };
}

/**
 * Compare two polygon layers in the view. Returns { changes, play }: play(opts) shows the movement on a
 * canvas over the map and returns a function that ends it at once.
 */
export function compareMaps(oldLayer, newLayer, view, size) {
  const s = Math.min(1, Math.sqrt(MAX_POINTS / (size.x * size.y)));
  const w = Math.max(1, Math.round(size.x * s));
  const h = Math.max(1, Math.round(size.y * s));
  const names = [null, null];
  const known = new Map();
  const ids = (name) => {
    if (!known.has(name)) { known.set(name, Math.min(names.length, 1023)); if (names.length < 1024) names.push(name); }
    return known.get(name);
  };
  const namesOf = (layer) => {
    const out = new Set();
    layer.eachLayer((l) => { const p = l.feature?.properties; if (p && !p.blank) out.add(p.NAME); });
    return out;
  };
  const A = ownersOf(oldLayer, view, w, h, s, ids);
  const B = ownersOf(newLayer, view, w, h, s, ids);
  const oldNames = namesOf(oldLayer);
  const newNames = namesOf(newLayer);
  const alike = (from, to) => {
    const x = wholeSize(oldLayer, from);
    const y = wholeSize(newLayer, to);
    return Math.min(x, y) > Math.max(x, y) * 0.55;
  };
  const found = renamesOf(A, B, names, oldNames, newNames, alike);
  const changes = changesOf(found, A.length, names, oldNames, newNames);

  function play({ pane, oldCanvas, newCanvas, oldAt, newAt, ms, dark, onEnd }) {
    const { tau, pace, active } = schedule(A, B, w, h, found.renames);
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    const make = (cw, ch) => Object.assign(document.createElement('canvas'), { width: cw, height: ch });
    const W = Math.round(size.x * ratio); const H = Math.round(size.y * ratio);
    const top = make(W, H);
    top.className = 'morph-canvas';
    Object.assign(top.style, { width: `${size.x}px`, height: `${size.y}px`, left: `${view.x}px`, top: `${view.y}px` });
    const part = make(W, H);
    const mask = make(w, h);
    const line = make(w, h);
    const tc = top.getContext('2d'); const pc = part.getContext('2d');
    const mc = mask.getContext('2d'); const lc = line.getContext('2d');
    const mi = mc.createImageData(w, h); const li = lc.createImageData(w, h);
    const [r, g, b] = dark ? [243, 230, 200] : [52, 38, 26];
    for (let i = 0, k = 0; i < tau.length; i++, k += 4) {
      mi.data[k + 3] = tau[i] < 0 ? 255 : 0;
      li.data[k] = r; li.data[k + 1] = g; li.data[k + 2] = b;
    }
    // the part of a map's own canvas that lies in the view
    const put = (ctx, canvas, at) => {
      const k = canvas.width / at.w;
      ctx.drawImage(canvas, (view.x - at.x) * k, (view.y - at.y) * k, size.x * k, size.y * k, 0, 0, W, H);
    };
    const paint = (T) => {
      for (const i of active) {
        const k = i * 4 + 3;
        if (!pace[i]) { mi.data[k] = T * 255; continue; }
        const past = (T - tau[i]) * pace[i];
        mi.data[k] = past <= -0.5 ? 0 : past >= 0.5 ? 255 : (past + 0.5) * 255;
        li.data[k] = pace[i] > 3 && past > -0.6 && past < 1.4 ? 205 : 0;
      }
      mc.putImageData(mi, 0, 0);
      lc.putImageData(li, 0, 0);
      pc.globalCompositeOperation = 'copy';
      pc.drawImage(mask, 0, 0, W, H);
      pc.globalCompositeOperation = 'source-in';
      put(pc, newCanvas, newAt);
      tc.globalCompositeOperation = 'source-over';
      tc.clearRect(0, 0, W, H);
      put(tc, oldCanvas, oldAt);
      tc.globalCompositeOperation = 'destination-out';
      tc.drawImage(mask, 0, 0, W, H);
      tc.globalCompositeOperation = 'lighter';
      tc.drawImage(part, 0, 0);
      tc.globalCompositeOperation = 'source-over';
      tc.drawImage(line, 0, 0, W, H);
    };
    let raf = 0;
    let done = false;
    const end = () => {
      if (done) return;
      done = true;
      cancelAnimationFrame(raf);
      onEnd();
      top.remove();
    };
    paint(0);
    pane.append(top);
    const t0 = performance.now();
    const step = () => {
      if (done) return;
      const t = (performance.now() - t0) / ms;
      if (t >= 1) { end(); return; }
      paint((t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) ** 2) * 1.01);
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return end;
  }
  return { changes, play };
}
