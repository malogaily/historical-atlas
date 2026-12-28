// Wikipedia helpers: images, summaries and cross-language titles.
// Wikipedia's APIs allow cross-origin requests, so this runs straight from the browser.

const mem = new Map();
const LS_KEY = 'atlas.wiki.v1';
let store = {};
try { store = JSON.parse(localStorage.getItem(LS_KEY) || '{}'); } catch { store = {}; }
let saveTimer = null;

function persist() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      const keys = Object.keys(store);
      if (keys.length > 4000) keys.slice(0, keys.length - 3000).forEach((k) => delete store[k]);
      localStorage.setItem(LS_KEY, JSON.stringify(store));
    } catch { /* quota or private mode */ }
  }, 800);
}

function cached(key, producer) {
  if (key in store) return Promise.resolve(store[key]);
  if (mem.has(key)) return mem.get(key);
  const p = producer().then((v) => { store[key] = v; persist(); mem.delete(key); return v; })
    .catch(() => { mem.delete(key); return null; });
  mem.set(key, p);
  return p;
}

const stripParen = (s) => s.replace(/\s*\([^)]*\)\s*$/, '').trim();

// Only pictures on Wikimedia Commons are freely licensed. Files kept on a single
// language wiki are usually used there under "fair use" and may not be reused here.
const COMMONS = /\/wikipedia\/commons\/(?:thumb\/)?[0-9a-f]\/[0-9a-f]{2}\/([^/?#]+)/;
const free = (u) => (u && COMMONS.test(u) ? u : null);

/** The Commons page of a picture, which gives its author and licence. */
export function imagePage(url) {
  const m = url?.match(COMMONS);
  return m ? `https://commons.wikimedia.org/wiki/File:${m[1]}` : null;
}

/** Summary of an article in a given language wiki: {title, extract, thumb, image, url}. */
export function summary(title, lang = 'en') {
  return rawSummary(title, lang).then((s) => s && { ...s, thumb: free(s.thumb), image: free(s.image) });
}

function rawSummary(title, lang) {
  return cached(`s:${lang}:${title}`, async () => {
    const url = `https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, '_'))}`;
    const r = await fetch(url);
    if (!r.ok) return null;
    const j = await r.json();
    if (j.type === 'disambiguation') return null;
    return {
      title: j.title,
      extract: j.extract || '',
      thumb: j.thumbnail?.source || null,
      image: j.originalimage?.source || null,
      url: j.content_urls?.desktop?.page || `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(title)}`,
    };
  });
}

/** Map English titles to titles in `lang` (batched, 50 per request). Returns {en: local}. */
export async function langTitles(enTitles, lang) {
  const out = {};
  if (lang === 'en') { enTitles.forEach((t) => { out[t] = t; }); return out; }
  const todo = [];
  for (const t of enTitles) {
    const k = `l:${lang}:${t}`;
    if (k in store) { if (store[k]) out[t] = store[k]; } else todo.push(t);
  }
  for (let i = 0; i < todo.length; i += 50) {
    const chunk = todo.slice(i, i + 50);
    try {
      const url = 'https://en.wikipedia.org/w/api.php?action=query&format=json&formatversion=2&origin=*'
        + `&prop=langlinks&lllang=${lang}&lllimit=max&redirects=1&titles=${encodeURIComponent(chunk.join('|'))}`;
      const j = await fetch(url).then((r) => r.json());
      // Follow normalisation and redirects back to the titles we asked for.
      const back = {};
      (j.query?.normalized || []).forEach((n) => { back[n.to] = n.from; });
      (j.query?.redirects || []).forEach((n) => { back[n.to] = back[n.from] || n.from; });
      const found = {};
      (j.query?.pages || []).forEach((p) => {
        const local = p.langlinks?.[0]?.title;
        const orig = back[p.title] || p.title;
        if (local) found[orig] = local;
      });
      chunk.forEach((t) => {
        store[`l:${lang}:${t}`] = found[t] || null;
        if (found[t]) out[t] = found[t];
      });
      persist();
    } catch { /* offline: leave names in English */ }
  }
  return out;
}

/** Localized summary for an English article title, falling back to English. */
export async function localizedSummary(enTitle, lang) {
  if (!enTitle) return null;
  if (lang !== 'en') {
    const map = await langTitles([enTitle], lang);
    if (map[enTitle]) {
      const s = await summary(map[enTitle], lang);
      if (s) return { ...s, lang };
    }
  }
  const s = await summary(enTitle, 'en');
  return s ? { ...s, lang: 'en' } : null;
}

export { stripParen };
