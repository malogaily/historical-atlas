"""Build data/names/<lang>.json, the state names for a language, from Wikipedia.

    python tools/build_names.py fr tr fa ur
    python tools/build_names.py ar          # only fills gaps in the hand-curated Arabic list
    python tools/build_names.py --doubtful  # lists matches to check by hand

Each English state name in data/polities.json (and each country in data/modern.json) is looked up on English Wikipedia,
and the title of the linked article in the other language is used. Some English
names match an article about something else (the weather "Hail", "Paganism"...):
names listed in SKIP, and names whose curated Arabic name disagrees with
Wikipedia's Arabic title, are left out, so the map shows them in English.
Names in data/names/<lang>.overrides.json, if that file exists, win over Wikipedia.
"""
import json
import pathlib
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent
UA = 'HistoricalAtlas-name-table/1.0 (static site build script) python-urllib'
CACHE = ROOT / 'tools' / '.wiki-langlinks.json'   # saves re-asking Wikipedia; safe to delete
base = lambda n: re.sub(r'\s*\(.*\)$', '', n).strip()

# English names that Wikipedia matches to the wrong article (checked by hand).
SKIP = set(json.loads((ROOT / 'tools' / 'names_skip.json').read_text(encoding='utf-8'))) \
    if (ROOT / 'tools' / 'names_skip.json').exists() else set()


def ask(params):
    req = urllib.request.Request('https://en.wikipedia.org/w/api.php',
                                 data=urllib.parse.urlencode(params).encode(), headers={'User-Agent': UA})
    for attempt in range(8):
        try:
            return json.load(urllib.request.urlopen(req, timeout=60))
        except urllib.error.HTTPError as e:
            if e.code != 429:
                raise
            time.sleep(int(e.headers.get('Retry-After') or 5 * (attempt + 1)))
    raise SystemExit('Wikipedia keeps refusing (rate limit); try again later')


def langlinks(titles, lang, cache):
    """{english title: title in lang or None} for each title."""
    todo = [t for t in titles if f'{lang}:{t}' not in cache]
    for i in range(0, len(todo), 50):
        chunk = todo[i:i + 50]
        d = ask({'action': 'query', 'titles': '|'.join(chunk), 'prop': 'langlinks|pageprops', 'lllang': lang, 'lllimit': 'max',
                 'ppprop': 'disambiguation', 'redirects': 1, 'format': 'json', 'formatversion': 2})['query']
        m = {t: t for t in chunk}
        for k in ('normalized', 'redirects'):
            for x in d.get(k, []):
                for src, dst in list(m.items()):
                    if dst == x['from']:
                        m[src] = x['to']
        pages = {p['title']: p for p in d['pages']}
        for src, dst in m.items():
            p = pages.get(dst) or {}
            ok = p and not p.get('missing') and 'disambiguation' not in p.get('pageprops', {})
            ll = p.get('langlinks') if ok else None
            cache[f'{lang}:{src}'] = base(ll[0]['title']) if ll else None
        CACHE.write_text(json.dumps(cache, ensure_ascii=False), encoding='utf-8')
        time.sleep(1)
    return {t: cache.get(f'{lang}:{t}') for t in titles}


def main():
    sys.stdout.reconfigure(encoding='utf-8')
    langs = sys.argv[1:]
    cache = json.loads(CACHE.read_text(encoding='utf-8')) if CACHE.exists() else {}
    names = set(json.loads((ROOT / 'data/polities.json').read_text(encoding='utf-8'))['names'])
    # Present-day country names for the modern-borders overlay (data/modern.json).
    modern = ROOT / 'data/modern.json'
    if modern.exists():
        names |= {l['name'] for l in json.loads(modern.read_text(encoding='utf-8'))['labels']}
    names = sorted(names)
    titles = sorted({base(n) for n in names if base(n)})
    ar_curated = json.loads((ROOT / 'data/names/ar.json').read_text(encoding='utf-8'))
    ar_wiki = langlinks(titles, 'ar', cache)
    # Where the curated Arabic name was chosen over Wikipedia's, the match may be wrong.
    doubtful = {t for t in titles if t in ar_curated and ar_wiki.get(t) and ar_curated[t] != ar_wiki[t]}
    if '--doubtful' in langs:
        for t in sorted(doubtful):
            print(f'{t}\t{ar_wiki[t]}\t{ar_curated[t]}')
        return
    for lang in langs:
        found = langlinks(titles, lang, cache)
        target = ROOT / f'data/names/{lang}.json'
        if lang == 'ar':
            # The Arabic names are curated by hand: only add names it does not have yet.
            out = json.loads(target.read_text(encoding='utf-8'))
            new = {t: found[t] for t in titles if t not in out and t not in SKIP and t not in doubtful and found.get(t)}
            out.update(new)
            target.write_text(json.dumps(out, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
            print(lang, len(new), 'names added to the curated list')
            continue
        out = {'_comment': f'State names in this language, from Wikipedia language links (tools/build_names.py).'}
        for t in titles:
            if t in SKIP or not found.get(t):
                continue
            out[t] = found[t]
        over = ROOT / f'data/names/{lang}.overrides.json'
        if over.exists():
            out.update(json.loads(over.read_text(encoding='utf-8')))
        target.write_text(json.dumps(out, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
        print(lang, len(out) - 1, 'names of', len(titles))


if __name__ == '__main__':
    main()
