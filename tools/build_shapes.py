"""Make the small maps of each state's shape over time, shown on a state's card (data/shapes/).

    python tools/build_shapes.py        (tools/update_sw.py runs it too, when the border maps changed)

For every state on two border maps or more, its territory on each of those maps is drawn in one
frame (the box around all of them), so the small maps show it growing and shrinking. Each shape is
an SVG path in a 0-100 box, with corners rounded to whole units and very small islands left out.
The states are split over 16 files by a hash of their name (see shardOf in js/app.js), so a card
loads one small file. Each file also has "_area": the state's area on each map, in km² (from the
light border maps, so about right, not exact), for the chart of its size over time.
"""
import json
import math
import pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
BORDERS = ROOT / 'data' / 'borders' / 'lo'
OUT = ROOT / 'data' / 'shapes'
SHARDS = 16
SIZE = 100


def shard_of(name):
    """The same hash as shardOf() in js/app.js."""
    h = 0
    for ch in name:
        h = (h * 31 + ord(ch)) & 0xFFFFFFFF
    return h % SHARDS


def polygons(geom):
    if not geom:
        return []
    return [geom['coordinates']] if geom['type'] == 'Polygon' else geom['coordinates']


def simplify(ring, tol=0.8):
    """Douglas-Peucker: drop corners closer than `tol` units to the line between their neighbours."""
    if len(ring) < 4:
        return ring
    keep = [False] * len(ring)
    keep[0] = keep[-1] = True
    stack = [(0, len(ring) - 1)]
    while stack:
        a, b = stack.pop()
        (ax, ay), (bx, by) = ring[a], ring[b]
        dx, dy = bx - ax, by - ay
        n = math.hypot(dx, dy) or 1
        best, at = 0, None
        for i in range(a + 1, b):
            px, py = ring[i]
            d = abs(dy * (px - ax) - dx * (py - ay)) / n if (dx or dy) else math.hypot(px - ax, py - ay)
            if d > best:
                best, at = d, i
        if at is not None and best > tol:
            keep[at] = True
            stack += [(a, at), (at, b)]
    return [p for p, k in zip(ring, keep) if k]


def area(ring):
    return abs(sum(ring[i][0] * ring[i - 1][1] - ring[i - 1][0] * ring[i][1] for i in range(len(ring)))) / 2


def sphere_area(ring):
    """The area of a lon/lat ring on the Earth, in km² (the spherical excess formula)."""
    R = 6371.0
    total = 0.0
    for i in range(len(ring)):
        (l1, p1), (l2, p2) = ring[i - 1], ring[i]
        dl = l2 - l1
        if dl > 180:
            dl -= 360
        elif dl < -180:
            dl += 360
        total += math.radians(dl) * (2 + math.sin(math.radians(p1)) + math.sin(math.radians(p2)))
    return abs(total) * R * R / 2


def bbox(polys):
    xs = [p[0] for q in polys for p in q[0]]
    ys = [p[1] for q in polys for p in q[0]]
    return min(xs), min(ys), max(xs), max(ys)


def same_box(a, b):
    """Whether two boxes are nearly the same (each side within a degree, and not tiny)."""
    return all(abs(x - y) <= 1 for x, y in zip(a, b)) and (a[2] - a[0]) * (a[3] - a[1]) > 4


# Names one state has on different maps: its area chart joins them into one line.
SAME_STATE = [
    ['Roman Republic', 'Roman Empire'],
    ['Eastern Roman Empire', 'Byzantine Empire'],
    ['Tsardom of Muscovy', 'Russian Empire'],
    ['Manchu Empire', 'Qing Empire'],
    ['United States', 'United States of America'],
]


def poly_area(poly):
    """A polygon's area: its outer ring less its holes."""
    return max(0.0, sphere_area(poly[0]) - sum(sphere_area(h) for h in poly[1:]))


def up_to_date():
    made = [OUT / f'{i}.json' for i in range(SHARDS)]
    if not all(m.exists() for m in made):
        return False
    oldest = min(m.stat().st_mtime for m in made)
    sources = [*BORDERS.glob('world_*.geojson'), ROOT / 'data' / 'corrections.json', pathlib.Path(__file__)]
    return all(src.stat().st_mtime <= oldest for src in sources)


def main(force=True):
    if not force and up_to_date():
        return
    snaps = json.loads((ROOT / 'data' / 'snapshots.json').read_text(encoding='utf-8'))['snapshots']
    shapes = {}  # name -> {year: [polygons]}
    boxes = {}  # (name, year) -> [(box, area, polygons)], to find a state drawn twice on one map
    for s in snaps:
        gj = json.loads((BORDERS / s['file']).read_text(encoding='utf-8'))
        for f in gj['features']:
            name = (f.get('properties') or {}).get('NAME')
            polys = polygons(f.get('geometry'))
            if not (name and polys):
                continue
            # Some maps draw a state twice, one shape over the other (the USSR in 1920): when a
            # shape covers nearly the same box as one already there, keep only the larger.
            box, size = bbox(polys), sum(poly_area(q) for q in polys)
            seen = boxes.setdefault((name, s['year']), [])
            twin = next((x for x in seen if same_box(x[0], box)), None)
            if twin:
                if size <= twin[1]:
                    continue
                kept = shapes[name][s['year']]
                for q in twin[2]:
                    kept.remove(q)
                seen.remove(twin)
            seen.append((box, size, polys))
            shapes.setdefault(name, {}).setdefault(s['year'], []).extend(polys)
    # our label fixes rename some states: follow them, so the names match the cards
    fixes = json.loads((ROOT / 'data' / 'corrections.json').read_text(encoding='utf-8'))
    for year, fx in fixes.get('corrections', {}).items():
        if not year.lstrip('-').isdigit():
            continue
        for old, c in fx.items():
            polys = shapes.get(old, {}).pop(int(year), None)
            if polys:
                shapes.setdefault(c['NAME'], {}).setdefault(int(year), []).extend(polys)

    out = [{} for _ in range(SHARDS)]
    for name, years in shapes.items():
        if len(years) < 2:
            continue
        pts = [p for polys in years.values() for poly in polys for p in poly[0]]
        # a state across the date line (Russia, the United States...): count west longitudes from 180 on
        wrap = max(p[0] for p in pts) - min(p[0] for p in pts) > 180
        lon = (lambda x: x + 360 if wrap and x < 0 else x)
        xs = [lon(p[0]) for p in pts]
        ys = [p[1] for p in pts]
        x0, x1, y0, y1 = min(xs), max(xs), min(ys), max(ys)
        k = math.cos(math.radians((y0 + y1) / 2))
        w, h = max((x1 - x0) * k, 1e-6), max(y1 - y0, 1e-6)
        scale = SIZE / max(w, h)
        ox, oy = (SIZE - w * scale) / 2, (SIZE - h * scale) / 2

        def path(polys):
            d = []
            for poly in polys:
                ring = simplify([(ox + (lon(x) - x0) * k * scale, oy + (y1 - y) * scale) for x, y in poly[0]])
                if area(ring) < 1.5:  # an island smaller than a dot on the small map
                    continue
                r = []
                for x, y in ring:
                    p = (round(x), round(y))
                    if not r or r[-1] != p:
                        r.append(p)
                ring = r
                if len(set(ring)) < 3:
                    continue
                d.append('M' + 'L'.join(f'{x} {y}' for x, y in ring) + 'Z')
            if not d:  # too small for the box: a dot where it is
                x, y = polys[0][0][0]
                cx, cy = round(ox + (lon(x) - x0) * k * scale), round(oy + (y1 - y) * scale)
                d = [f'M{cx - 1} {cy - 1}h3v3h-3Z']
            return ''.join(d)

        out[shard_of(name)][name] = {str(y): path(p) for y, p in sorted(years.items())}
        # three significant figures are all the light maps can give
        out[shard_of(name)].setdefault('_area', {})[name] = {
            str(y): float(f'{sum(poly_area(q) for q in p):.3g}') for y, p in sorted(years.items())}

    # one line for a state with several names (SAME_STATE): its own areas, and the others' in
    # years it is not on the map under its own name
    areas = {n: a for d in out for n, a in d.get('_area', {}).items()}
    for group in SAME_STATE:
        joined = {}
        for n in group:
            for y, v in areas.get(n, {}).items():
                joined.setdefault(y, v)
        for n in group:
            if n in areas:
                mine = {**joined, **areas[n]}
                out[shard_of(n)]['_area'][n] = dict(sorted(mine.items(), key=lambda kv: int(kv[0])))

    for d in out:
        d['_same'] = SAME_STATE  # so a tap on a bar can find the state under its other name
    OUT.mkdir(exist_ok=True)
    total = 0
    for i, data in enumerate(out):
        text = json.dumps(data, ensure_ascii=False, separators=(',', ':'))
        (OUT / f'{i}.json').write_text(text, encoding='utf-8')
        total += len(text.encode())
    # every state's areas in one file, for comparing two states on a card (data/areas.json)
    areas = {k: v for d in out for k, v in sorted(d.get('_area', {}).items())}
    areas['_same'] = SAME_STATE
    (OUT.parent / 'areas.json').write_text(json.dumps(dict(sorted(areas.items())), ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    print(f'shapes of {sum(sum(1 for k in d if not k.startswith("_")) for d in out)} states in {SHARDS} files, {total / 1e6:.1f} MB')


if __name__ == '__main__':
    main()
