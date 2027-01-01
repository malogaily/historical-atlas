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

// A producer gives false for "there is none", which is remembered. When Wikipedia does not answer (too
// many requests, no connection) the result is null and nothing is remembered, so it is asked again
// later. (Null in an older saved store came from such failures too.)
let failures = 0;
let restUntil = 0;
function cached(key, producer) {
  if (store[key] != null) return Promise.resolve(store[key]);
  if (mem.has(key)) return mem.get(key);
  if (Date.now() < restUntil) return Promise.resolve(null);
  const p = producer().then((v) => { failures = 0; store[key] = v; persist(); mem.delete(key); return v; })
    .catch(() => {
      mem.delete(key);
      // refused several times in a row: leave Wikipedia alone for a while
      if (++failures >= 5) { failures = 0; restUntil = Date.now() + 30000; }
      return null;
    });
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

/** The plain text of a snippet of Commons HTML, without the parts it hides. */
function plain(html) {
  const doc = new DOMParser().parseFromString(html || '', 'text/html');
  doc.querySelectorAll('style, script').forEach((n) => n.remove());
  doc.querySelectorAll('[style]').forEach((n) => { if (/display:\s*none/.test(n.getAttribute('style'))) n.remove(); });
  return doc.body.textContent.replace(/\s+/g, ' ').trim();
}

const credits = new Map();
let creditFile = null; // data/photo_credits.json, made by tools/build_photo_credits.py
/**
 * Who made these Commons pictures and under what licence, as Commons gives it: a Map of url to
 * { text, unknown }. text is "author, licence"; a picture Commons says nothing about (or that could
 * not be asked about) gets its file name, by which its page can be found. unknown: nobody to name.
 * Nearly all are in the atlas's own file; Commons is asked only about pictures changed since it was made.
 */
export async function imageCredits(urls) {
  const fileOf = (url) => {
    const m = url.match(COMMONS);
    try { return m && decodeURIComponent(m[1]).replace(/_/g, ' '); } catch { return m && m[1]; }
  };
  creditFile ??= fetch('data/photo_credits.json').then((r) => (r.ok ? r.json() : {})).then((d) => {
    for (const [f, text] of Object.entries(d)) credits.set(f, { text, unknown: !text });
  }).catch(() => { creditFile = null; });
  await creditFile;
  const files = [...new Set(urls.map(fileOf))].filter((f) => f && !credits.has(f));
  const ask = async (chunk) => {
    const api = 'https://commons.wikimedia.org/w/api.php?action=query&format=json&formatversion=2&origin=*'
      + '&prop=imageinfo&iiprop=extmetadata&iiextmetadatafilter=Artist|Attribution|LicenseShortName'
      + `&titles=${encodeURIComponent(chunk.map((f) => `File:${f}`).join('|'))}`;
    const j = await fetch(api, { signal: AbortSignal.timeout(8000) }).then((r) => r.json());
    const back = {};
    (j.query?.normalized || []).forEach((n) => { back[n.to] = n.from; });
    for (const p of j.query?.pages || []) {
      const x = p.imageinfo?.[0]?.extmetadata;
      if (!x) continue;
      const licence = plain(x.LicenseShortName?.value);
      const who = plain(x.Attribution?.value) || plain(x.Artist?.value);
      if (!who && !licence) continue;
      const free = /public domain|^pd\b|^cc0|no restrictions/i.test(licence);
      const nobody = !who || /^(unknown|anonymous)( (author|artist|photographer))?\.?$/i.test(who);
      if (nobody && !free) continue; // a licence that asks for a name, and none given: the file name
      credits.set((back[p.title] || p.title).replace(/^File:/, ''), {
        text: licence && !who.toLowerCase().includes(licence.toLowerCase()) ? [who, licence].filter(Boolean).join(', ') : who,
        unknown: nobody,
      });
    }
  };
  const chunks = [];
  for (let i = 0; i < files.length; i += 25) chunks.push(files.slice(i, i + 25));
  await Promise.all(chunks.map((c) => ask(c).catch(() => {})));
  return new Map(urls.map((u) => [u, credits.get(fileOf(u)) || { text: `File:${fileOf(u) || u}`, unknown: false }]));
}

/**
 * Summary of an article in a given language wiki: {title, extract, thumb, image, url}; false if there
 * is no such article, null if Wikipedia did not answer.
 */
export function summary(title, lang = 'en') {
  return rawSummary(title, lang).then((s) => s && { ...s, thumb: free(s.thumb), image: free(s.image) });
}

function rawSummary(title, lang) {
  return cached(`s:${lang}:${title}`, async () => {
    const url = `https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, '_'))}`;
    const r = await fetch(url);
    if (r.status === 404) return false;
    if (!r.ok) throw new Error(`Wikipedia: ${r.status}`);
    const j = await r.json();
    if (j.type === 'disambiguation') return false;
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
      if (!j.query) continue; // an error message, not an answer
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

/** The Arabic article's picture, for an English title: false if there is none, null if Wikipedia did not answer. */
export async function arabicThumb(enTitle) {
  const ar = (await langTitles([enTitle], 'ar'))[enTitle];
  if (!ar) return `l:ar:${enTitle}` in store ? false : null;
  const s = await summary(ar, 'ar');
  return s && (s.thumb || false);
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
