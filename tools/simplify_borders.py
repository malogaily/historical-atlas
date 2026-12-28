"""Simplify the border maps so they load faster (about 61 MB -> 21 MB, 6.8 MB gzipped).

Uses mapshaper (https://github.com/mbloch/mapshaper), which simplifies shared
borders once so neighbours stay seamless. Each state is split into its separate
pieces first, so small islands are kept, then put back together. An island that
simplifying would shrink by more than a quarter (Crete, Trinidad, the Bahamas...)
keeps a lightly simplified outline of its own instead (corners at least about 1 km apart).

    python tools/simplify_borders.py SOURCE_DIR [--keep interval=5000]

The default removes detail smaller than about 5 km, which keeps peninsulas like
Attica and cities on the coast (Athens, Istanbul) inside their states.

SOURCE_DIR holds the original world_*.geojson files from historical-basemaps.
The results replace data/borders/*.geojson. Needs Node.js (npx downloads mapshaper).
"""
import argparse
import json
import math
import pathlib
import subprocess
import tempfile
from collections import Counter

OUT = pathlib.Path(__file__).resolve().parent.parent / 'data' / 'borders'
PART = 'ATLAS_PART'  # mapshaper treats a field named FID specially, so use our own
MIN_KEPT = 0.75      # islands keep their original outline if simplifying loses more area than this


def polygons(geom):
    if not geom:
        return []
    return [geom['coordinates']] if geom['type'] == 'Polygon' else geom['coordinates']


def area(poly):
    def ring(r):
        return abs(sum(r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1] for i in range(len(r) - 1))) / 2
    lat = sum(c[1] for c in poly[0]) / len(poly[0])
    return (ring(poly[0]) - sum(ring(h) for h in poly[1:])) * math.cos(math.radians(lat))


def light(ring, tol=0.01):
    """Douglas-Peucker on one ring, tolerance in degrees (0.01 is about 1 km)."""
    pts = [(round(x, 3), round(y, 3)) for x, y, *_ in ring]
    if len(pts) < 8:
        return [list(p) for p in pts]
    keep = [False] * len(pts)
    keep[0] = keep[-1] = True
    # the ring is closed (first == last): split it at the point farthest from the start
    far = max(range(len(pts)), key=lambda i: (pts[i][0] - pts[0][0]) ** 2 + (pts[i][1] - pts[0][1]) ** 2)
    keep[far] = True
    stack = [(0, far), (far, len(pts) - 1)]
    while stack:
        a, b = stack.pop()
        (x1, y1), (x2, y2) = pts[a], pts[b]
        dx, dy = x2 - x1, y2 - y1
        n = (dx * dx + dy * dy) ** 0.5
        best, at = 0, None
        for i in range(a + 1, b):
            x, y = pts[i]
            d = abs(dy * (x - x1) - dx * (y - y1)) / n if n else ((x - x1) ** 2 + (y - y1) ** 2) ** 0.5
            if d > best:
                best, at = d, i
        if at is not None and best > tol:
            keep[at] = True
            stack += [(a, at), (at, b)]
    out = [list(p) for p, k in zip(pts, keep) if k]
    return out if len(out) >= 4 else [list(p) for p in pts]


def simplify(src, dst, keep):
    d = json.loads(src.read_text(encoding='utf-8'))
    # One feature per piece, tagged "state:piece", so each result can be matched to its original.
    pieces, originals = [], {}
    for i, f in enumerate(d['features']):
        for j, poly in enumerate(polygons(f.get('geometry'))):
            originals[f'{i}:{j}'] = poly
            pieces.append({'type': 'Feature', 'properties': {**(f.get('properties') or {}), PART: f'{i}:{j}'},
                           'geometry': {'type': 'Polygon', 'coordinates': poly}})
        if not f.get('geometry'):
            pieces.append({'type': 'Feature', 'properties': {**(f.get('properties') or {}), PART: f'{i}:-'},
                           'geometry': None})
    # A piece is an island if none of its corners is shared with another piece.
    corner_count = Counter()
    for poly in originals.values():
        corner_count.update({(round(x, 6), round(y, 6)) for x, y, *_ in poly[0]})
    islands = {k for k, poly in originals.items()
               if all(corner_count[(round(x, 6), round(y, 6))] == 1 for x, y, *_ in poly[0])}

    with tempfile.TemporaryDirectory() as tmp:
        a, b = pathlib.Path(tmp, 'in.geojson'), pathlib.Path(tmp, 'out.geojson')
        a.write_text(json.dumps({'type': 'FeatureCollection', 'features': pieces}, ensure_ascii=False), encoding='utf-8')
        subprocess.run(['npx', '--yes', 'mapshaper@0.8.27', str(a),
                        '-simplify', keep, 'weighted', 'keep-shapes',
                        '-o', str(b), 'precision=0.001', 'format=geojson'],
                       check=True, capture_output=True, shell=(subprocess.os.name == 'nt'))
        parts = json.loads(b.read_text(encoding='utf-8'))['features']
    groups = {}
    restored = 0
    for f in parts:
        p = dict(f['properties'])
        tag = p.pop(PART)
        g = groups.setdefault(int(tag.split(':')[0]), {'props': p, 'polys': []})
        for poly in polygons(f.get('geometry')):
            orig = originals.get(tag)
            if tag in islands and area(poly) < MIN_KEPT * area(orig):
                poly = [light(r) for r in orig]
                if area(poly) < MIN_KEPT * area(orig):
                    poly = [[[round(x, 3), round(y, 3)] for x, y, *_ in r] for r in orig]
                restored += 1
            g['polys'].append(poly)
    feats = []
    for k in sorted(groups):
        polys = groups[k]['polys']
        geom = None if not polys else ({'type': 'Polygon', 'coordinates': polys[0]} if len(polys) == 1
                                        else {'type': 'MultiPolygon', 'coordinates': polys})
        feats.append({'type': 'Feature', 'properties': groups[k]['props'], 'geometry': geom})
    dst.write_text(json.dumps({'type': 'FeatureCollection', 'features': feats},
                              ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    return restored


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('source')
    ap.add_argument('--keep', default='interval=5000', help='mapshaper amount: interval=METRES (default 5 km) or a percentage of points')
    args = ap.parse_args()
    for src in sorted(pathlib.Path(args.source).glob('world_*.geojson')):
        dst = OUT / src.name
        if dst.exists():
            restored = simplify(src, dst, args.keep)
            print(src.name, dst.stat().st_size // 1024, 'KB,', restored, 'islands kept as they were')


if __name__ == '__main__':
    main()
