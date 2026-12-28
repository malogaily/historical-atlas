// Favourites: people, events, states and places kept on this device, in the order they were added.
// An entry is { k, id, y }: k is the address letter of its kind (i item, s state, c city, r route,
// g region, j journey), id is what the address uses for it, and y is the year it was kept at, which
// is where it opens again (a state only exists in some years).

const KEY = 'atlas.favs';
const KINDS = new Set(['i', 's', 'c', 'r', 'g', 'j']);
const MAX = 200;
const listeners = new Set();

function clean(list) {
  const seen = new Set();
  return (Array.isArray(list) ? list : [])
    .filter((f) => f && KINDS.has(f.k) && typeof f.id === 'string' && f.id && Number.isFinite(f.y))
    .filter((f) => { const key = `${f.k}:${f.id}`; if (seen.has(key)) return false; seen.add(key); return true; })
    .slice(0, MAX);
}

let favs = (() => {
  try { return clean(JSON.parse(localStorage.getItem(KEY) || '[]')); } catch { return []; }
})();

function save() {
  try { localStorage.setItem(KEY, JSON.stringify(favs)); } catch { /* private mode: kept until the page closes */ }
  listeners.forEach((fn) => fn(favs));
}

export const allFavs = () => favs;
export const isFav = (k, id) => favs.some((f) => f.k === k && f.id === id);
export const onFavs = (fn) => listeners.add(fn);

/** Add or remove; returns true if it is now a favourite. */
export function toggleFav(k, id, y) {
  if (isFav(k, id)) {
    favs = favs.filter((f) => !(f.k === k && f.id === id));
    save();
    return false;
  }
  favs = clean([{ k, id, y }, ...favs]);
  save();
  return true;
}

export function removeFav(k, id) {
  favs = favs.filter((f) => !(f.k === k && f.id === id));
  save();
}

/** Add a shared list to this device's list; returns how many were new. */
export function addFavs(list) {
  const before = favs.length;
  favs = clean([...favs, ...list]);
  save();
  return favs.length - before;
}

// In a link the list is one address value: entries joined by "~", each "k:year:id".
// The id comes last, so it may hold any character but "~" (state names have spaces and commas).
export function encodeFavs(list) {
  return list.map((f) => `${f.k}:${f.y}:${f.id.replace(/~/g, '')}`).join('~');
}

export function decodeFavs(text) {
  return clean(String(text || '').split('~').map((part) => {
    const m = /^([iscrgj]):(-?\d+):(.+)$/.exec(part);
    return m && { k: m[1], y: Number(m[2]), id: m[3] };
  }));
}
