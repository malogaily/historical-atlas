// Save the map as a picture. The map is made of three kinds of layer: tile images, canvases and SVG
// for borders and routes, and page elements for labels and markers. This module draws each of them
// onto one canvas in the order the map stacks them, then adds a title band and a key underneath.
// It needs no library, and what it draws follows the live styles, so the night theme carries over.

const SCALE = () => Math.min(2, Math.max(1, window.devicePixelRatio || 1));

function alphaOf(el, stop) {
  let a = 1;
  for (let n = el; n && n !== stop; n = n.parentElement) a *= Number(getComputedStyle(n).opacity || 1);
  return a;
}

function visible(el) {
  const cs = getComputedStyle(el);
  return cs.display !== 'none' && cs.visibility !== 'hidden' && el.getClientRects().length > 0;
}

/** The first colour and size of a CSS box-shadow ring such as "rgb(255, 248, 232) 0px 0px 0px 2px". */
function ringOf(shadow) {
  const m = /^(rgba?\([^)]*\)|#[0-9a-f]+)\s+0px\s+0px\s+0px\s+([\d.]+)px/i.exec(shadow || '');
  return m ? { color: m[1], size: Number(m[2]) } : null;
}

function haloOf(shadow) {
  const m = /(rgba?\([^)]*\)|#[0-9a-f]+)/i.exec(shadow || '');
  return shadow && shadow !== 'none' && m ? m[1] : null;
}

function roundRect(ctx, x, y, w, h, r) {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(x, y, w, h, r);
  else ctx.rect(x, y, w, h);
}

const images = new Map();
/** Load a picture so it can be drawn without spoiling the canvas; null if its server forbids it. */
function loadImage(src) {
  if (!images.has(src)) {
    images.set(src, new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.referrerPolicy = 'no-referrer';
      // a picture that fails or hangs is left out this time, and tried again for the next picture
      const giveUp = () => { images.delete(src); resolve(null); };
      const timer = setTimeout(giveUp, 8000);
      img.onload = () => { clearTimeout(timer); resolve(img); };
      img.onerror = () => { clearTimeout(timer); giveUp(); };
      // Wikimedia lets a browser copy its thumbnails only at the plain address, without ?utm_…
      img.src = /^https:\/\/(?:upload|thumb)\.wikimedia\.org\//.test(src) ? src.split('?')[0] : src;
    }));
  }
  return images.get(src);
}

function drawCover(ctx, img, x, y, w, h) {
  const s = Math.max(w / img.naturalWidth, h / img.naturalHeight);
  const iw = img.naturalWidth * s, ih = img.naturalHeight * s;
  ctx.drawImage(img, x + (w - iw) / 2, y + (h - ih) / 2, iw, ih);
}

const pictureOf = (cs) => /url\("?([^")]+)"?\)/.exec(cs.backgroundImage || '')?.[1];

/** Whether any part of a marker is on the map's visible area (its wrapper itself has no size). */
function onMap(el, box) {
  return [el, ...el.querySelectorAll('*')].some((n) => {
    const r = n.getBoundingClientRect();
    return (r.width || r.height) && r.right > box.left && r.left < box.right && r.bottom > box.top && r.top < box.bottom;
  });
}

/** Draw one page element (a marker, a label or a part of one) and then its children. */
async function drawElement(ctx, el, origin, stop, photos) {
  if (!visible(el)) return;
  const cs = getComputedStyle(el);
  const r = el.getBoundingClientRect();
  const cx = r.left - origin.left + r.width / 2;
  const cy = r.top - origin.top + r.height / 2;
  const w = el.offsetWidth || r.width, h = el.offsetHeight || r.height;
  const bg = cs.backgroundColor;
  const hasBg = bg && !/rgba\(0, 0, 0, 0\)|transparent/.test(bg);
  const url = pictureOf(cs);
  const borderTop = parseFloat(cs.borderTopWidth) > 0 && cs.borderTopStyle !== 'none';

  if (hasBg || url || borderTop) {
    ctx.save();
    ctx.globalAlpha = alphaOf(el, stop);
    ctx.translate(cx, cy);
    const m = cs.transform && cs.transform !== 'none' ? new DOMMatrix(cs.transform) : null;
    if (m) ctx.transform(m.a, m.b, m.c, m.d, 0, 0);
    const radius = parseFloat(cs.borderTopLeftRadius) || 0;
    const ring = ringOf(cs.boxShadow);
    if (ring && (hasBg || url)) {
      ctx.fillStyle = ring.color;
      roundRect(ctx, -w / 2 - ring.size, -h / 2 - ring.size, w + ring.size * 2, h + ring.size * 2, radius + ring.size);
      ctx.fill();
    }
    if (hasBg) {
      ctx.fillStyle = bg;
      roundRect(ctx, -w / 2, -h / 2, w, h, radius);
      ctx.fill();
    }
    if (url) {
      // a portrait is drawn only if it is among those credited under the map
      const img = el.classList.contains('has-img') ? photos.get(url) : await loadImage(url);
      if (img) {
        ctx.save();
        roundRect(ctx, -w / 2, -h / 2, w, h, radius);
        ctx.clip();
        drawCover(ctx, img, -w / 2, -h / 2, w, h);
        ctx.restore();
      }
    }
    if (borderTop) {
      // the line keys: dashed, dotted or solid
      const lw = parseFloat(cs.borderTopWidth);
      ctx.strokeStyle = cs.borderTopColor;
      ctx.lineWidth = lw;
      ctx.setLineDash(cs.borderTopStyle === 'dashed' ? [lw * 2, lw * 1.4] : cs.borderTopStyle === 'dotted' ? [lw, lw] : []);
      ctx.beginPath();
      ctx.moveTo(-w / 2, -h / 2 + lw / 2);
      ctx.lineTo(w / 2, -h / 2 + lw / 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  const text = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('').trim();
  if (text) {
    ctx.save();
    ctx.globalAlpha = alphaOf(el, stop);
    ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    if ('letterSpacing' in ctx && cs.letterSpacing !== 'normal') ctx.letterSpacing = cs.letterSpacing;
    ctx.direction = cs.direction === 'rtl' ? 'rtl' : 'ltr';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const shown = cs.textTransform === 'uppercase' ? text.toLocaleUpperCase() : text;
    const halo = haloOf(cs.textShadow);
    if (halo) {
      ctx.strokeStyle = halo;
      ctx.lineWidth = 4;
      ctx.lineJoin = 'round';
      ctx.strokeText(shown, cx, cy);
    }
    ctx.fillStyle = cs.color;
    ctx.fillText(shown, cx, cy);
    if (cs.textDecorationLine?.includes('underline')) {
      const tw = ctx.measureText(shown).width;
      ctx.fillRect(cx - tw / 2, cy + parseFloat(cs.fontSize) * 0.55, tw, 1);
    }
    ctx.restore();
  }
  for (const child of el.children) await drawElement(ctx, child, origin, stop, photos);
}

/** A striped fill (the <pattern>s of index.html) for a canvas, which cannot use url(#id) itself. */
function hatchFill(ctx, url) {
  const el = document.getElementById(url.match(/#([\w-]+)/)?.[1]);
  const line = el?.querySelector('line');
  if (!line) return 'transparent';
  const K = 4; // drawn larger, so the stripes stay sharp in a big picture
  const w = el.width.baseVal.value; const h = el.height.baseVal.value;
  const tile = Object.assign(document.createElement('canvas'), { width: w * K, height: h * K });
  const g = tile.getContext('2d');
  const rect = el.querySelector('rect');
  if (rect) {
    const rs = getComputedStyle(rect);
    g.globalAlpha = Number(rs.fillOpacity);
    g.fillStyle = rs.fill;
    g.fillRect(0, 0, tile.width, tile.height);
  }
  const ls = getComputedStyle(line);
  g.globalAlpha = Number(ls.strokeOpacity);
  g.fillStyle = ls.stroke;
  g.fillRect(0, 0, (parseFloat(ls.strokeWidth) / 2) * K, tile.height); // the half of the line inside the tile
  const pat = ctx.createPattern(tile, 'repeat');
  const turn = el.patternTransform.baseVal.consolidate()?.matrix;
  pat.setTransform(new DOMMatrix(turn ? [turn.a, turn.b, turn.c, turn.d, turn.e, turn.f] : undefined).scale(1 / K));
  return pat;
}

function drawSvg(ctx, svg, origin, stop) {
  const r = svg.getBoundingClientRect();
  const vb = svg.viewBox?.baseVal;
  if (!r.width || !vb || !vb.width) return;
  const paneAlpha = alphaOf(svg, stop);
  for (const path of svg.querySelectorAll('path')) {
    const d = path.getAttribute('d');
    if (!d || d === 'M0 0') continue;
    const cs = getComputedStyle(path);
    if (cs.display === 'none' || cs.visibility === 'hidden') continue;
    ctx.save();
    ctx.translate(r.left - origin.left, r.top - origin.top);
    ctx.scale(r.width / vb.width, r.height / vb.height);
    ctx.translate(-vb.x, -vb.y);
    const p = new Path2D(d);
    const opacity = paneAlpha * Number(cs.opacity || 1);
    if (cs.fill !== 'none' && Number(cs.fillOpacity) > 0) {
      ctx.globalAlpha = opacity * Number(cs.fillOpacity);
      ctx.fillStyle = cs.fill.startsWith('url(') ? hatchFill(ctx, cs.fill) : cs.fill;
      ctx.fill(p, cs.fillRule === 'evenodd' ? 'evenodd' : 'nonzero');
    }
    if (cs.stroke !== 'none' && Number(cs.strokeOpacity) > 0 && parseFloat(cs.strokeWidth) > 0) {
      ctx.globalAlpha = opacity * Number(cs.strokeOpacity);
      ctx.strokeStyle = cs.stroke;
      ctx.lineWidth = parseFloat(cs.strokeWidth);
      ctx.lineCap = cs.strokeLinecap;
      ctx.lineJoin = cs.strokeLinejoin;
      ctx.setLineDash(cs.strokeDasharray === 'none' ? [] : cs.strokeDasharray.split(/[ ,]+/).map(parseFloat).filter((n) => !Number.isNaN(n)));
      ctx.stroke(p);
    }
    ctx.restore();
  }
}

/** Draw everything inside the map's moving pane onto ctx; returns false if a tile could not be drawn. */
/** The globe view: its sky, then the globe picture made for the export (globe.snapshot). */
function drawGlobe(ctx, g, W, H) {
  const sky = ctx.createRadialGradient(W / 2, H * 0.45, 0, W / 2, H * 0.45, Math.hypot(W, H) * 0.55);
  g.sky.forEach((c, i) => sky.addColorStop([0, 0.65, 1][i], c));
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, H);
  ctx.drawImage(g.canvas, 0, 0, W, H);
}

const marksOnMap = (mapEl) => {
  const box = mapEl.getBoundingClientRect();
  return [...mapEl.querySelectorAll('.leaflet-map-pane .leaflet-marker-icon')].filter((el) => onMap(el, box));
};

/** The portraits in view, asked for all at once: a Map of address to image, and whose each one is. */
async function portraits(mapEl) {
  const names = new Map();
  for (const el of marksOnMap(mapEl)) {
    for (const n of el.querySelectorAll('.has-img')) {
      const url = visible(n) && pictureOf(getComputedStyle(n));
      if (url && !names.has(url) && onMap(n, mapEl.getBoundingClientRect())) names.set(url, el.querySelector('.mk-name')?.textContent.trim() || '');
    }
  }
  const photos = new Map();
  await Promise.all([...names.keys()].map(async (url) => {
    const img = await loadImage(url);
    if (img) photos.set(url, img);
  }));
  return { photos, names };
}

async function drawMap(ctx, mapEl, photos) {
  const origin = mapEl.getBoundingClientRect();
  ctx.fillStyle = getComputedStyle(mapEl).backgroundColor;
  ctx.fillRect(0, 0, origin.width, origin.height);
  const panes = [...mapEl.querySelectorAll('.leaflet-map-pane .leaflet-pane')]
    .filter((p) => !/leaflet-(tooltip|popup|shadow)-pane/.test(p.className))
    .map((p, i) => ({ p, z: Number(getComputedStyle(p).zIndex) || 0, i }))
    .sort((a, b) => a.z - b.z || a.i - b.i)
    .map((x) => x.p);
  const marks = new Set(marksOnMap(mapEl));
  for (const pane of panes) {
    if (!visible(pane)) continue;
    if (pane.classList.contains('leaflet-tile-pane')) {
      for (const layer of pane.children) {
        const filter = getComputedStyle(layer).filter;
        for (const img of layer.querySelectorAll('img.leaflet-tile-loaded')) {
          const r = img.getBoundingClientRect();
          ctx.save();
          ctx.globalAlpha = alphaOf(img, mapEl);
          if (filter && filter !== 'none' && 'filter' in ctx) ctx.filter = filter;
          // tiles overlap by a fraction of a pixel so no seams show
          ctx.drawImage(img, r.left - origin.left, r.top - origin.top, r.width + 0.5, r.height + 0.5);
          ctx.restore();
        }
      }
      continue;
    }
    for (const el of pane.children) {
      if (el.tagName === 'CANVAS') {
        if (!visible(el)) continue;
        const r = el.getBoundingClientRect();
        ctx.save();
        ctx.globalAlpha = alphaOf(el, mapEl);
        ctx.drawImage(el, r.left - origin.left, r.top - origin.top, r.width, r.height);
        ctx.restore();
      } else if (el.tagName === 'svg') {
        drawSvg(ctx, el, origin, mapEl);
      } else if (marks.has(el)) {
        await drawElement(ctx, el, origin, mapEl, photos);
      }
    }
  }
}

function wrapLine(ctx, text, maxWidth) {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let s = text;
  while (s.length > 1 && ctx.measureText(`${s}…`).width > maxWidth) s = s.slice(0, -1);
  return `${s.trimEnd()}…`;
}

/** Text broken into lines that fit maxWidth, at most maxLines (the last one cut with …). */
function wrapLines(ctx, text, maxWidth, maxLines) {
  const words = text.split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (ctx.measureText(next).width <= maxWidth || !line) line = next;
    else { lines.push(line); line = w; }
    if (lines.length === maxLines) break;
  }
  if (lines.length < maxLines && line) lines.push(line);
  else if (line && lines.length === maxLines) lines[maxLines - 1] = wrapLine(ctx, `${lines[maxLines - 1]} …`, maxWidth);
  return lines;
}

/**
 * Make a PNG of the map. With info.poster ({ heading, text, listTitle, items: [{ label, year }] })
 * it is a poster: drawn at twice the size, with the era's overview and the main people and
 * events of the year under the key. `info` has title, year (the big year line), sub (smaller lines),
 * credit, dir, fonts {ui, display}, colours {paper, ink, ink2, line, accent} and keys: an
 * array of { label, kind: 'dot'|'line'|'city', color, dash }.
 */
export async function mapPicture(mapEl, info, { withTiles = true } = {}) {
  const poster = info.poster;
  const { width: W, height: H } = mapEl.getBoundingClientRect();
  // a poster is at least about 1500 pixels wide, so one made on a phone still prints sharp
  const s = poster ? Math.min(4, Math.max(2, 1500 / W)) : info.scale || SCALE();
  const rtl = info.dir === 'rtl';
  const pad = 18;
  const headH = 64;

  // lay the key out in rows first, so the canvas can be sized to fit it
  const measure = document.createElement('canvas').getContext('2d');
  measure.font = `500 13px ${info.fonts.ui}`;
  const rows = [[]];
  let x = 0;
  for (const k of info.keys) {
    const w = 26 + measure.measureText(k.label).width + 22;
    if (x + w > W - pad * 2 && rows.at(-1).length) { rows.push([]); x = 0; }
    rows.at(-1).push({ ...k, w });
    x += w;
  }
  const keyH = rows.length * 24 + 18;
  // the poster's part: the era, its overview, and the people and events in columns
  let posterH = 0;
  let textLines = [];
  const cols = W > 900 ? 3 : 2;
  if (poster) {
    measure.font = `400 14px ${info.fonts.ui}`;
    textLines = poster.text ? wrapLines(measure, poster.text, W - pad * 2, 6) : [];
    const itemRows = Math.ceil(poster.items.length / cols);
    posterH = 20 + (poster.heading ? 28 : 0) + textLines.length * 21 + (itemRows ? 20 + 26 + itemRows * 22 : 0) + 8;
  }
  // who took the portraits, as their licences ask: under the map's credit, in small letters
  const { photos, names } = info.globe ? { photos: new Map(), names: new Map() } : await portraits(mapEl);
  const PHOTO = 9.5;
  let photoLines = [];
  if (photos.size && info.creditsFor) {
    const by = await info.creditsFor([...photos.keys()]);
    const list = [...photos.keys()].filter((u) => !by.get(u).unknown)
      .map((u) => `${names.get(u) ? `${names.get(u)}: ` : ''}\u2068${by.get(u).text}\u2069`);
    measure.font = `400 ${PHOTO}px ${info.fonts.ui}`;
    if (list.length) photoLines = wrapLines(measure, `${info.photosLabel}: ${list.join(' · ')}`, W - pad * 2, Infinity);
  }
  // a credit is kept in its own reading direction; one that runs over two lines, on both
  let inside = false;
  photoLines = photoLines.map((l) => {
    const line = inside ? `\u2068${l}` : l;
    inside = line.lastIndexOf('\u2068') > line.lastIndexOf('\u2069');
    return inside ? `${line}\u2069` : line;
  });
  const photoH = photoLines.length ? photoLines.length * 13 + 6 : 0;
  const footH = keyH + 26 + posterH + photoH;

  const canvas = document.createElement('canvas');
  canvas.width = Math.round(W * s);
  canvas.height = Math.round((headH + H + footH) * s);
  const ctx = canvas.getContext('2d');
  ctx.scale(s, s);
  const c = info.colours;

  // title band
  ctx.fillStyle = c.night;
  ctx.fillRect(0, 0, W, headH);
  ctx.direction = rtl ? 'rtl' : 'ltr';
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = rtl ? 'right' : 'left';
  const startX = rtl ? W - pad : pad;
  ctx.fillStyle = c.cream;
  ctx.font = `700 24px ${info.fonts.display}`;
  ctx.fillText(info.year, startX, 34);
  ctx.font = `500 13px ${info.fonts.ui}`;
  ctx.fillStyle = c.gold;
  ctx.fillText(wrapLine(ctx, info.sub, W * 0.62), startX, 54);
  ctx.textAlign = rtl ? 'left' : 'right';
  ctx.font = `700 17px ${info.fonts.display}`;
  ctx.fillStyle = c.cream;
  ctx.fillText(info.title, rtl ? pad : W - pad, 38);

  // the map
  ctx.save();
  ctx.translate(0, headH);
  ctx.beginPath();
  ctx.rect(0, 0, W, H);
  ctx.clip();
  if (info.globe) drawGlobe(ctx, info.globe, W, H);
  else if (withTiles) await drawMap(ctx, mapEl, photos);
  else {
    const tiles = mapEl.querySelector('.leaflet-tile-pane');
    tiles.style.visibility = 'hidden';
    try { await drawMap(ctx, mapEl, photos); } finally { tiles.style.visibility = ''; }
  }
  ctx.restore();

  // the key and the credits
  ctx.fillStyle = c.paper;
  ctx.fillRect(0, headH + H, W, footH);
  ctx.fillStyle = c.line;
  ctx.fillRect(0, headH + H, W, 1);
  ctx.font = `500 13px ${info.fonts.ui}`;
  ctx.textBaseline = 'middle';
  rows.forEach((row, ri) => {
    let kx = rtl ? W - pad : pad;
    const y = headH + H + 18 + ri * 24;
    for (const k of row) {
      const sx = rtl ? kx - 18 : kx;
      ctx.save();
      if (k.kind === 'line') {
        ctx.strokeStyle = k.color;
        ctx.lineWidth = 3;
        ctx.setLineDash(k.dash || []);
        ctx.beginPath();
        ctx.moveTo(sx, y);
        ctx.lineTo(sx + 18, y);
        ctx.stroke();
      } else if (k.kind === 'city') {
        ctx.fillStyle = '#3a2a1a';
        ctx.beginPath(); ctx.arc(sx + 9, y, 6, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = k.color;
        ctx.beginPath(); ctx.arc(sx + 9, y, 4, 0, Math.PI * 2); ctx.fill();
      } else {
        ctx.fillStyle = k.color;
        roundRect(ctx, sx + 2, y - 7, 14, 14, 4);
        ctx.fill();
      }
      ctx.restore();
      ctx.fillStyle = c.ink;
      ctx.textAlign = rtl ? 'right' : 'left';
      ctx.fillText(k.label, rtl ? kx - 26 : kx + 26, y + 1);
      kx += rtl ? -k.w : k.w;
    }
  });
  if (poster) {
    const x0 = rtl ? W - pad : pad;
    let y = headH + H + keyH + 14;
    ctx.fillStyle = c.line;
    ctx.fillRect(pad, y - 6, W - pad * 2, 1);
    ctx.textAlign = rtl ? 'right' : 'left';
    ctx.textBaseline = 'alphabetic';
    if (poster.heading) {
      ctx.font = `700 19px ${info.fonts.display}`;
      ctx.fillStyle = c.accent || c.ink;
      ctx.fillText(wrapLine(ctx, poster.heading, W - pad * 2), x0, y + 22);
      y += 28;
    }
    ctx.font = `400 14px ${info.fonts.ui}`;
    ctx.fillStyle = c.ink;
    for (const line of textLines) { ctx.fillText(line, x0, y + 18); y += 21; }
    if (poster.items.length) {
      y += 20;
      ctx.font = `700 15px ${info.fonts.display}`;
      ctx.fillStyle = c.ink;
      ctx.fillText(poster.listTitle, x0, y + 8);
      y += 26;
      const colW = (W - pad * 2) / cols;
      const per = Math.ceil(poster.items.length / cols);
      poster.items.forEach((it, i) => {
        const col = Math.floor(i / per);
        const row = i % per;
        const cx = rtl ? W - pad - col * colW : pad + col * colW;
        const cy = y + row * 22 + 6;
        ctx.font = `600 13px ${info.fonts.ui}`;
        ctx.fillStyle = c.ink2;
        const yr = `${it.year}  `;
        ctx.fillText(yr, cx, cy);
        const yw = ctx.measureText(yr).width;
        ctx.font = `500 13.5px ${info.fonts.ui}`;
        ctx.fillStyle = c.ink;
        ctx.fillText(wrapLine(ctx, it.label, colW - yw - 14), rtl ? cx - yw : cx + yw, cy);
      });
    }
  }
  ctx.font = `400 11px ${info.fonts.ui}`;
  ctx.fillStyle = c.ink2;
  ctx.textAlign = rtl ? 'right' : 'left';
  ctx.textBaseline = 'middle';
  // the credit is always whole: smaller letters where the picture is narrow
  const cw = ctx.measureText(info.credit).width;
  if (cw > W - pad * 2) ctx.font = ctx.font.replace(/([\d.]+)px/, (m, px) => `${Math.max(7, (px * (W - pad * 2)) / cw - 0.05).toFixed(2)}px`);
  ctx.fillText(wrapLine(ctx, info.credit, W - pad * 2), rtl ? W - pad : pad, headH + H + keyH + 10 + posterH);
  ctx.font = `400 ${PHOTO}px ${info.fonts.ui}`;
  photoLines.forEach((line, k) => ctx.fillText(line, rtl ? W - pad : pad, headH + H + keyH + posterH + 28 + k * 13));

  return new Promise((resolve, reject) => {
    try {
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('empty'))), 'image/png');
    } catch (e) {
      reject(e); // a tile server that forbids copying "taints" the canvas
    }
  });
}

/** Make the picture; if the base map's server forbids copying, make it again without the tiles. */
export async function mapPictureSafe(mapEl, info) {
  try {
    return { blob: await mapPicture(mapEl, info), tiles: true };
  } catch (e) {
    if (e?.name !== 'SecurityError') throw e;
    return { blob: await mapPicture(mapEl, info, { withTiles: false }), tiles: false };
  }
}
