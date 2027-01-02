"""Check the atlas data for mistakes.

    python tools/validate_data.py            # offline checks
    python tools/validate_data.py --map      # also: which state each marker falls in
    python tools/validate_data.py --online   # also: Wikipedia titles exist

Exit code 1 if anything is wrong; warnings alone don't fail.
"""
import argparse
import json
import pathlib
import re
import sys
import time
import urllib.parse
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent
DATA = ROOT / 'data'
CATS = {'war', 'politics', 'science', 'religion', 'culture', 'exploration'}
MIN_YEAR, MAX_YEAR = -3000, 2026

errors, warnings = [], []
err = errors.append
warn = warnings.append


def load(path):
    return json.loads((ROOT / path).read_text(encoding='utf-8'))


def check_events():
    items = load('data/events.json')['items']
    seen = set()
    for i, it in enumerate(items):
        where = f"events.json #{i} ({it.get('id', '?')})"
        for k in ('id', 'type', 'cat', 'start', 'lat', 'lng', 'wiki', 'name', 'desc'):
            if k not in it:
                err(f'{where}: missing "{k}"')
        if not re.fullmatch(r'[a-z0-9]+', str(it.get('id', ''))):
            err(f'{where}: id should be lowercase letters and digits only')
        if it.get('id') in seen:
            err(f'{where}: duplicate id')
        seen.add(it.get('id'))
        if it.get('type') not in ('person', 'event'):
            err(f'{where}: type must be person or event')
        if it.get('cat') not in CATS:
            err(f'{where}: unknown category {it.get("cat")!r}')
        s, e = it.get('start'), it.get('end')
        if not isinstance(s, int) or not MIN_YEAR <= s <= MAX_YEAR:
            err(f'{where}: start must be a whole year from {MIN_YEAR} to {MAX_YEAR}')
        if s == 0 or e == 0:
            err(f'{where}: there is no year 0 (1 BCE is -1, 1 CE is 1)')
        if e is not None:
            if not isinstance(e, int) or not isinstance(s, int) or e < s:
                err(f'{where}: end must be a whole year not before start')
            elif it.get('type') == 'person' and not 12 <= e - s <= 110:
                warn(f'{where}: lifespan of {e - s} years looks unlikely')
        if 'woman' in it and (it['woman'] is not True or it.get('type') != 'person'):
            err(f'{where}: "woman": true is only for a person')
        for k in ('day', 'endDay'):
            v = it.get(k)
            if v is not None and not (isinstance(v, str) and re.fullmatch(r'(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])', v)):
                err(f'{where}: {k} must be "MM-DD", not {v!r}')
        if it.get('endDay') and e is None:
            err(f'{where}: endDay without an end year')
        if 'alive' in it and (it['alive'] is not True or e is not None or it.get('type') != 'person'):
            err(f'{where}: "alive": true is only for a person without an end year')
        if it.get('type') == 'person' and e is None and not it.get('alive'):
            warn(f'{where}: person without an end year (shown for 60 years; add "alive": true for a living person)')
        if it.get('alive') and isinstance(s, int) and not 12 <= MAX_YEAR - s <= 110:
            warn(f'{where}: a living person born in {s} looks unlikely')
        if not -90 <= it.get('lat', 0) <= 90 or not -180 <= it.get('lng', 0) <= 180:
            err(f'{where}: coordinates out of range')
        for k in ('name', 'desc'):
            v = it.get(k) or {}
            for lang in ('ar', 'en'):
                if not str(v.get(lang, '')).strip():
                    err(f'{where}: {k}.{lang} is empty')
            if re.search(r'[A-Za-z]{4,}', v.get('ar', '')):
                warn(f'{where}: {k}.ar contains Latin letters')
        if 'noImage' in it and it['noImage'] is not True:
            err(f'{where}: noImage should be true or left out')
        # a picture chosen by hand, for a person whose article has none that may be reused
        if 'image' in it and (it.get('noImage') or not re.fullmatch(
                r'https://upload\.wikimedia\.org/wikipedia/commons/(?:thumb/[0-9a-f]/[0-9a-f]{2}/([^/?#]+)/330px-(?:\1|thumbnail\.jpg)|[0-9a-f]/[0-9a-f]{2}/[^/?#]+\.(?:jpe?g|png))', str(it['image']), re.I)):
            err(f'{where}: image must be the 330px thumbnail of a Commons picture (or the picture itself, if it is smaller), without noImage')
    return items


def check_locales():
    index = load('locales/index.json')
    langs = [l['code'] for l in index['languages']]
    base = load('locales/en.json')
    for code in langs:
        path = ROOT / f'locales/{code}.json'
        if not path.exists():
            err(f'locales/{code}.json is listed in index.json but missing')
            continue
        d = json.loads(path.read_text(encoding='utf-8'))
        for k in base:
            if k not in d:
                warn(f'locales/{code}.json: missing "{k}" (English is shown)')
            # a plural form may leave the number out (Arabic "قبل سنة", a year ago), never add one
            elif (set(re.findall(r'{\w+}', base[k])) != set(re.findall(r'{\w+}', d[k]))
                  and not (k.startswith('day.ago.') and set(re.findall(r'{\w+}', d[k])) <= set(re.findall(r'{\w+}', base[k])))):
                err(f'locales/{code}.json: "{k}" has different {{placeholders}} from English')
        for k in d:
            if k not in base:
                warn(f'locales/{code}.json: "{k}" is not used in English')


def check_names_and_fixes():
    for path in sorted((DATA / 'names').glob('*.json')):
        for k, v in json.loads(path.read_text(encoding='utf-8')).items():
            if k != '_comment' and not str(v).strip():
                err(f'{path.name}: empty name for {k!r}')
    snaps = load('data/snapshots.json')['snapshots']
    files = {str(s['year']): s['file'] for s in snaps}
    for year, fixes in load('data/corrections.json')['corrections'].items():
        if year not in files:
            err(f'corrections.json: no border map for {year}')
            continue
        names = {(f.get('properties') or {}).get('NAME') for f in load(f'data/borders/{files[year]}')['features']}
        for old, fix in fixes.items():
            if old not in names:
                err(f'corrections.json: {year} has no state named {old!r}')
            if not isinstance(fix.get('why'), dict) or not fix['why'].get('en'):
                err(f'corrections.json: {year} {old!r} needs a "why" with at least English')
    return snaps


# ---------------------------------------------------------------- cities, routes, tours

# Every language the site offers (locales/index.json) must be filled in.
LANGS = tuple(l['code'] for l in load('locales/index.json')['languages'])


def need_langs(where, value, what):
    if not isinstance(value, dict):
        err(f'{where}: {what} must be an object of languages')
        return
    for code in LANGS:
        if not str(value.get(code, '')).strip():
            err(f'{where}: {what} has no {code}')


def check_places():
    d = load('data/places.json')
    seen = set()
    for kind in ('cities', 'routes', 'regions'):
        for p in d.get(kind, []):
            where = f"places.json {kind} {p.get('id')!r}"
            if p.get('id') in seen:
                err(f'{where}: duplicate id')
            seen.add(p.get('id'))
            need_langs(where, p.get('name'), 'name')
            if not p.get('wiki'):
                err(f'{where}: no wiki title')
            start, end = p.get('start'), p.get('end')
            # A city may be older than the timeline (Uruk): it is then shown from the first year.
            if not isinstance(start, int) or not -10000 <= start <= MAX_YEAR:
                err(f'{where}: bad start {start!r}')
            if end is not None and (not isinstance(end, int) or end < (start or MIN_YEAR)):
                err(f'{where}: bad end {end!r}')
            if kind == 'cities':
                if not (-90 <= p.get('lat', 99) <= 90 and -180 <= p.get('lng', 999) <= 180):
                    err(f'{where}: bad coordinates')
                continue
            need_langs(where, p.get('desc'), 'desc')
            if kind == 'regions':
                check_region(where, p)
                continue
            if p.get('kind') not in ('trade', 'sea', 'pilgrimage'):
                err(f"{where}: unknown kind {p.get('kind')!r}")
            paths = p.get('paths') or []
            if not paths or any(len(path) < 2 for path in paths):
                err(f'{where}: each path needs two points or more')
            for path in paths:
                for pt in path:
                    # Longitudes past 180 keep a Pacific crossing on one side of the map.
                    if len(pt) != 2 or not -90 <= pt[0] <= 90 or not -180 <= pt[1] <= 360:
                        err(f'{where}: bad point {pt!r}')
                        break
    return d


def check_region(where, p):
    """A region is drawn in the shape of each period: shapes cover start..end without gaps."""
    if p.get('kind') not in ('crusader', 'state', 'occupied', 'nsgt'):
        err(f"{where}: unknown kind {p.get('kind')!r}")
    shapes = p.get('shapes') or []
    if not shapes:
        err(f'{where}: no shapes')
        return
    if shapes[0].get('start') != p.get('start') or shapes[-1].get('end') != p.get('end'):
        err(f'{where}: shapes do not run from start to end')
    for a, b in zip(shapes, shapes[1:]):
        if b.get('start') != a.get('end', 0) + 1:
            err(f"{where}: shapes {a.get('start')}-{a.get('end')} and {b.get('start')}-{b.get('end')} leave a gap or overlap")
    for sh in shapes:
        lab = sh.get('label') or []
        if len(lab) != 2 or not -90 <= lab[0] <= 90 or not -180 <= lab[1] <= 180:
            err(f"{where} {sh.get('start')}: bad label point {lab!r}")
        rings = sh.get('rings') or []
        if not rings or any(len(r) < 3 for r in rings):
            err(f"{where} {sh.get('start')}: each ring needs three points or more")
        for r in rings:
            if any(len(pt) != 2 or not -90 <= pt[0] <= 90 or not -180 <= pt[1] <= 180 for pt in r):
                err(f"{where} {sh.get('start')}: bad point in a ring")
                break


def check_journeys(places):
    """Journeys: dated stops in order, each a city, a named place or an unnamed waypoint."""
    d = load('data/journeys.json')
    cities = {p['id'] for p in places.get('cities', [])}
    seen = set()
    for j in d.get('journeys', []):
        where = f"journeys.json {j.get('id')!r}"
        if j.get('id') in seen:
            err(f'{where}: duplicate id')
        seen.add(j.get('id'))
        need_langs(where, j.get('name'), 'name')
        need_langs(where, j.get('desc'), 'desc')
        if not j.get('wiki'):
            err(f'{where}: no wiki title')
        if j.get('kind') not in ('journey', 'campaign'):
            err(f"{where}: unknown kind {j.get('kind')!r}")
        start, end = j.get('start'), j.get('end')
        if not (isinstance(start, int) and isinstance(end, int) and MIN_YEAR <= start <= end <= MAX_YEAR):
            err(f'{where}: bad years {start!r}-{end!r}')
            continue
        stops = j.get('stops') or []
        if len(stops) < 2:
            err(f'{where}: needs two stops or more')
            continue
        if stops[0].get('year') != start or stops[-1].get('year') != end:
            err(f'{where}: the first and last stops must fall in its start and end years')
        prev = start
        for n, st in enumerate(stops, 1):
            y = st.get('year')
            if not isinstance(y, int) or y < prev or y > end:
                err(f'{where} stop {n}: year {y!r} out of order')
            prev = y if isinstance(y, int) else prev
            if not (-90 <= st.get('lat', 99) <= 90 and -180 <= st.get('lng', 999) <= 180):
                err(f'{where} stop {n}: bad coordinates')
            if st.get('city') and st['city'] not in cities:
                err(f"{where} stop {n}: no city {st['city']!r}")
            if st.get('name'):
                need_langs(f'{where} stop {n}', st['name'], 'name')
        if not any(st.get('city') or st.get('name') for st in (stops[0], stops[-1])):
            err(f'{where}: the first and last stops need names')
    return d.get('journeys', [])


def check_tours(items, places, snaps):
    ids = {it['id'] for it in items}
    cities = {p['id'] for p in places.get('cities', [])}
    routes = {p['id'] for p in places.get('routes', [])}
    regions = {p['id']: p for p in places.get('regions', [])}
    journeys = {p['id']: p for p in places.get('journeys', [])}
    snap_years = [s['year'] for s in snaps]
    fixes = load('data/corrections.json')['corrections']
    names_by_file = {}
    tours = load('data/tours.json')['tours']
    for tour in tours:
        need_langs(f"tours.json {tour.get('id')!r}", tour.get('title'), 'title')
        for n, st in enumerate(tour.get('steps', []), 1):
            where = f"tours.json {tour.get('id')!r} step {n}"
            need_langs(where, st.get('title'), 'title')
            need_langs(where, st.get('text'), 'text')
            y = st.get('year')
            if not isinstance(y, int) or not MIN_YEAR <= y <= MAX_YEAR:
                err(f'{where}: bad year {y!r}')
                continue
            if st.get('item') and st['item'] not in ids:
                err(f"{where}: no item {st['item']!r}")
            if st.get('city') and st['city'] not in cities:
                err(f"{where}: no city {st['city']!r}")
            if st.get('route') and st['route'] not in routes:
                err(f"{where}: no route {st['route']!r}")
            if st.get('journey'):
                jr = journeys.get(st['journey'])
                if not jr:
                    err(f"{where}: no journey {st['journey']!r}")
                elif not jr['start'] <= y <= jr['end']:
                    err(f"{where}: journey {st['journey']!r} is not on the map in {y}")
            if st.get('region'):
                rg = regions.get(st['region'])
                if not rg:
                    err(f"{where}: no region {st['region']!r}")
                elif not rg['start'] <= y <= rg['end']:
                    err(f"{where}: region {st['region']!r} is not on the map in {y}")
            if st.get('compare') is not None and st['compare'] not in snap_years:
                err(f"{where}: compare {st['compare']!r} is not a border map year")
            if st.get('polity'):
                snap = max((s for s in snaps if s['year'] <= y), key=lambda s: s['year'], default=None)
                if not snap:
                    err(f'{where}: no border map in {y}')
                    continue
                if snap['file'] not in names_by_file:
                    names = {(f.get('properties') or {}).get('NAME') for f in load(f"data/borders/{snap['file']}")['features']}
                    for old, fix in fixes.get(str(snap['year']), {}).items():
                        names.discard(old)
                        names.add(fix.get('NAME', old))
                    names_by_file[snap['file']] = names
                if st['polity'] not in names_by_file[snap['file']]:
                    err(f"{where}: the {snap['year']} map has no state named {st['polity']!r}")
    return sum(len(t.get('steps', [])) for t in tours)


# ---------------------------------------------------------------- where markers fall

def inside(x, y, ring):
    c = False
    j = len(ring) - 1
    for i in range(len(ring)):
        xi, yi = ring[i][:2]
        xj, yj = ring[j][:2]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi:
            c = not c
        j = i
    return c


def state_at(gj, lng, lat):
    for f in gj['features']:
        g = f.get('geometry')
        name = (f.get('properties') or {}).get('NAME')
        if not g or not name:
            continue
        for poly in ([g['coordinates']] if g['type'] == 'Polygon' else g['coordinates']):
            if inside(lng, lat, poly[0]) and not any(inside(lng, lat, h) for h in poly[1:]):
                return name
    return None


def check_map(items, snaps):
    cache = {}
    rows = []
    for it in items:
        y = (it['start'] + it.get('end', it['start'] + 60)) // 2 if it['type'] == 'person' else it['start']
        snap = None
        for s in snaps:
            if s['year'] <= y:
                snap = s
        if not snap:
            continue
        if snap['file'] not in cache:
            gj = load(f"data/borders/{snap['file']}")
            fixes = load('data/corrections.json')['corrections'].get(str(snap['year']), {})
            for f in gj['features']:
                p = f.get('properties') or {}
                if p.get('NAME') in fixes:
                    p['NAME'] = fixes[p['NAME']]['NAME']
            cache[snap['file']] = gj
        name = state_at(cache[snap['file']], it['lng'], it['lat'])
        if name is None:
            # Coastal cities often sit just off the map's coarse coastlines; only far misses matter.
            km = nearest_km(cache[snap['file']], it['lng'], it['lat'])
            name = f'(no state; nearest {km:.0f} km)'
            if km > FAR_KM:
                warn(f"{it['id']}: at {it['lat']}, {it['lng']} is {km:.0f} km from any state on the {snap['year']} map")
        rows.append((it['id'], y, snap['year'], name))
    return rows


FAR_KM = 40


def nearest_km(gj, lng, lat):
    import math
    best = float('inf')
    k = math.cos(math.radians(lat))
    for f in gj['features']:
        g = f.get('geometry')
        if not g or not (f.get('properties') or {}).get('NAME'):
            continue
        for poly in ([g['coordinates']] if g['type'] == 'Polygon' else g['coordinates']):
            ring = poly[0]
            for i in range(len(ring) - 1):
                (x1, y1), (x2, y2) = ring[i][:2], ring[i + 1][:2]
                ax, ay = (x1 - lng) * k, y1 - lat
                bx, by = (x2 - lng) * k, y2 - lat
                dx, dy = bx - ax, by - ay
                t = 0 if dx == dy == 0 else max(0, min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy)))
                best = min(best, math.hypot(ax + t * dx, ay + t * dy))
    return best * 111.2


# ---------------------------------------------------------------- Wikipedia

def check_wiki(items, places=None):
    titles = sorted({it['wiki'] for it in items}
                    | {p['wiki'] for k in ('cities', 'routes', 'regions', 'journeys') for p in (places or {}).get(k, [])})
    for i in range(0, len(titles), 50):
        chunk = titles[i:i + 50]
        q = urllib.parse.urlencode({'action': 'query', 'titles': '|'.join(chunk), 'prop': 'pageprops',
                                    'ppprop': 'disambiguation', 'redirects': 1, 'format': 'json', 'formatversion': 2})
        req = urllib.request.Request('https://en.wikipedia.org/w/api.php', data=q.encode(),
                                     headers={'User-Agent': 'HistoricalAtlas-data-check/1.0 (static site) python-urllib'})
        for attempt in range(5):
            try:
                d = json.load(urllib.request.urlopen(req, timeout=60))['query']
                break
            except urllib.error.HTTPError as e:
                if e.code != 429:
                    raise
                time.sleep(int(e.headers.get('Retry-After') or 10))
        m = {t: t for t in chunk}
        for k in ('normalized', 'redirects'):
            for x in d.get(k, []):
                for s, v in list(m.items()):
                    if v == x['from']:
                        m[s] = x['to']
        pages = {p['title']: p for p in d['pages']}
        for s, v in m.items():
            p = pages.get(v, {})
            if p.get('missing'):
                err(f'Wikipedia has no article {s!r}')
            elif 'disambiguation' in p.get('pageprops', {}):
                err(f'Wikipedia {s!r} is a disambiguation page')
            elif s != v:
                warn(f'Wikipedia {s!r} redirects to {v!r}')
        time.sleep(1)


def check_eras():
    """The era overviews: every language, no gaps or overlaps, covering the whole timeline."""
    eras = load('data/eras.json')['eras']
    for i, e in enumerate(eras):
        where = f"eras.json {e.get('from')}"
        need_langs(where, e.get('title'), 'title')
        need_langs(where, e.get('text'), 'text')
        if not e.get('from', 0) < e.get('to', 0):
            err(f'{where}: from must be before to')
        if i and eras[i - 1]['to'] != e['from']:
            err(f'{where}: does not start where the era before it ends ({eras[i - 1]["to"]})')
    if eras and (eras[0]['from'] > -3000 or eras[-1]['to'] < 2026):
        err('eras.json: the eras must cover 3000 BCE to 2026')
    return eras


def check_rulers():
    """The ruler lists: every name in every language, reigns in order, and states that are on a border map."""
    lists = load('data/rulers.json')['lists']
    states = load('data/polities.json')['names']
    seen = set()
    for lst in lists:
        where = f"rulers.json {lst.get('id')}"
        for name in lst.get('match', []):
            if name not in states:
                err(f'{where}: "{name}" is not a state on any border map')
            if name in seen:
                err(f'{where}: "{name}" already has a ruler list')
            seen.add(name)
        prev = None
        for r in lst.get('rulers', []):
            w = f"{where} {r.get('wiki')}"
            need_langs(w, r.get('name'), 'name')
            if not r.get('wiki'):
                err(f'{w}: no Wikipedia title')
            if r.get('start', 0) > r.get('end', 0):
                err(f'{w}: reign ends before it starts')
            if prev and r['start'] < prev['start']:
                err(f'{w}: listed out of order (after {prev["wiki"]})')
            if prev and r['start'] < prev['end'] - 1 and not lst.get('partial'):
                warn(f'{w}: reign overlaps the one before ({prev["wiki"]})')
            prev = r
    # family links: Wikidata ids, and every relative who is not a ruler named in every language
    data = load('data/rulers.json')
    people = data.get('people', {})
    qids = {r.get('qid') for l in lists for r in l['rulers']}
    for l in lists:
        for r in l['rulers']:
            for k in ('qid', 'father', 'mother'):
                v = r.get(k)
                if v is not None and not re.fullmatch(r'Q\d+', v):
                    err(f"rulers.json {l['id']} {r['wiki']}: {k} {v!r} is not a Wikidata id")
            if r.get('qid') and r.get('qid') in (r.get('father'), r.get('mother')):
                err(f"rulers.json {l['id']} {r['wiki']}: is their own parent")
    for q, person in people.items():
        need_langs(f'rulers.json people {q}', person.get('name'), 'name')
        if q in qids:
            warn(f'rulers.json people {q}: is also a ruler')
    return lists


def check_flags():
    """Flags by era: states that are on a border map, one list each, years in order and not overlapping."""
    lists = load('data/flags.json')['lists']
    states = load('data/polities.json')['names']
    seen = set()
    for lst in lists:
        where = f"flags.json {lst.get('id')}"
        for name in lst.get('match', []):
            if name not in states:
                err(f'{where}: "{name}" is not a state on any border map')
            if name in seen:
                err(f'{where}: "{name}" already has a flag list')
            seen.add(name)
        prev = None
        for f in lst.get('flags', []):
            w = f"{where} {f.get('file')}"
            if not f.get('file'):
                err(f'{w}: no Commons file')
            if f.get('start', 0) > f.get('end', 0):
                err(f'{w}: ends before it starts')
            if prev and f['start'] < prev['end']:
                err(f'{w}: overlaps the flag before ({prev["file"]})')
            prev = f
    return lists


def check_religions():
    """Religions: every key known and named in every language, states on a border map, periods in order."""
    d = load('data/religions.json')
    kinds = d['religions']
    states = load('data/polities.json')['names']
    for k, v in kinds.items():
        need_langs(f'religions.json {k}', v.get('name'), 'name')
    for pat, k in d.get('patterns', []):
        if k not in kinds:
            err(f'religions.json pattern {pat!r}: unknown religion {k!r}')
    for s in d['states']:
        where = f"religions.json {s['name']}"
        if s['name'] not in states:
            err(f'{where}: not a state on any border map')
        prev = None
        for y, k in s['from']:
            if k not in kinds:
                err(f'{where}: unknown religion {k!r}')
            if y is not None and prev is not None and y <= prev:
                err(f'{where}: periods out of order')
            if y is not None:
                prev = y
    return d['states']


def check_battles():
    """Battles: sides named in every language, a winner that is a side, events that exist, places on the globe."""
    d = load('data/battles.json')
    parties = d['parties']
    events = {e['id'] for e in load('data/events.json')['items']}
    seen = set()
    for k, v in parties.items():
        need_langs(f'battles.json party {k}', v, 'name')
    for b in d['battles']:
        where = f"battles.json {b['id']}"
        if b['id'] in seen:
            err(f'{where}: id used twice')
        seen.add(b['id'])
        if b.get('event'):
            if b['event'] not in events:
                err(f"{where}: no event {b['event']!r} in events.json")
        else:
            need_langs(where, b.get('name'), 'name')
            if not (-90 <= b.get('lat', 99) <= 90 and -180 <= b.get('lng', 999) <= 180):
                err(f'{where}: no place on the globe')
            if not b.get('wiki'):
                err(f'{where}: no Wikipedia title')
        if len(b.get('sides', [])) != 2 or not all(b['sides']):
            err(f'{where}: needs two sides')
        for k in (k for side in b.get('sides', []) for k in side):
            if k not in parties:
                err(f'{where}: unknown side {k!r}')
        if b.get('winner') not in (0, 1, None):
            err(f'{where}: winner must be 0, 1 or null')
    return d['battles']


def check_discoveries():
    """Discoveries: fields named, names in every language, "after" and "by" that exist, no loops."""
    d = load('data/discoveries.json')
    fields = d['fields']
    events = {e['id']: e for e in load('data/events.json')['items']}
    items = d['discoveries']
    ids = {x['id'] for x in items}
    for k, v in fields.items():
        need_langs(f'discoveries.json field {k}', v, 'name')
    for x in items:
        where = f"discoveries.json {x['id']}"
        if x.get('field') not in fields:
            err(f'{where}: unknown field')
        if x.get('event'):
            if x['event'] not in events:
                err(f"{where}: no event {x['event']!r}")
        else:
            need_langs(where, x.get('name'), 'name')
        if x.get('after') and x['after'] not in ids:
            err(f"{where}: after {x['after']!r} is not a discovery")
        if x.get('by') and events.get(x['by'], {}).get('type') != 'person':
            err(f"{where}: by {x['by']!r} is not a person")
        seen, a = {x['id']}, x.get('after')
        while a:
            if a in seen:
                err(f'{where}: its line loops')
                break
            seen.add(a)
            a = next((y.get('after') for y in items if y['id'] == a), None)
    return items


def check_dynasties():
    """Dynasties: regions named, names in every language, start before end."""
    d = load('data/dynasties.json')
    for k, v in d['regions'].items():
        need_langs(f'dynasties.json region {k}', v, 'name')
    for x in d['dynasties']:
        where = f"dynasties.json {x['id']}"
        if x.get('region') not in d['regions']:
            err(f'{where}: unknown region')
        need_langs(where, x.get('name'), 'name')
        if x.get('end') is not None and x['end'] < x['start']:
            err(f'{where}: ends before it starts')
    return d['dynasties']


def check_monuments():
    """Monuments: names in every language, a known kind, built before they were lost."""
    kinds = {'wonder', 'temple', 'church', 'mosque', 'palace', 'fort', 'tomb', 'other'}
    ms = load('data/monuments.json')['monuments']
    for m in ms:
        where = f"monuments.json {m['id']}"
        need_langs(where, m.get('name'), 'name')
        if m.get('kind') not in kinds or any(k not in kinds for _, k in m.get('became', [])):
            err(f'{where}: unknown kind')
        if m.get('end') is not None and m['end'] < m['start']:
            err(f'{where}: lost before it was built')
        if not m.get('wiki'):
            err(f'{where}: no Wikipedia title')
    return ms


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--map', action='store_true', help='list the state each marker falls in')
    ap.add_argument('--online', action='store_true', help='check Wikipedia titles')
    args = ap.parse_args()
    sys.stdout.reconfigure(encoding='utf-8')

    items = check_events()
    check_locales()
    snaps = check_names_and_fixes()
    places = check_places()
    places['journeys'] = check_journeys(places)
    steps = check_tours(items, places, snaps)
    eras = check_eras()
    rulers = check_rulers()
    flags = check_flags()
    religions = check_religions()
    battles = check_battles()
    monuments = check_monuments()
    discoveries = check_discoveries()
    dynasties = check_dynasties()
    if args.map:
        for row in check_map(items, snaps):
            print('  %-18s %5d (map %5d)  %s' % row)
    if args.online:
        check_wiki(items, places)

    for w in warnings:
        print('warning:', w)
    for e in errors:
        print('ERROR:', e)
    n = {k: len(places.get(k, [])) for k in ('cities', 'routes', 'regions', 'journeys')}
    print(f"{len(items)} entries, {n['cities']} cities, {n['routes']} routes, {n['regions']} regions, "
          f"{n['journeys']} journeys, {steps} tour steps, {len(eras)} eras, "
          f"{sum(len(x['rulers']) for x in rulers)} rulers, {sum(len(x['flags']) for x in flags)} flags, {len(religions)} state religions, {len(battles)} battles, {len(monuments)} monuments, {len(discoveries)} discoveries, {len(dynasties)} dynasties checked: "
          f'{len(errors)} errors, {len(warnings)} warnings')
    sys.exit(1 if errors else 0)


if __name__ == '__main__':
    main()
