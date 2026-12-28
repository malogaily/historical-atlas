"""Make light copies of the border maps for the zoomed-out world view (data/borders/lo/).

    python tools/build_lo_borders.py

Every corner is moved to a grid of 0.05 degrees (about 5 km, less than a pixel up to zoom 4),
then corners that fall on a straight line between their neighbours are dropped. Neighbouring
states share their corners, so they move to the same grid points and their shared borders stay
seamless. A state too small to keep any shape on the grid keeps its outline at 0.01 degrees, so
it does not vanish. The files are about half the size; the site uses them up to zoom 4 and loads
the full map when you zoom in further. Run it again whenever data/borders changes.
"""
import json
import pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = ROOT / 'data' / 'borders'
OUT = SRC / 'lo'
STEP = 0.05


def snap(v):
    return round(round(v / STEP) * STEP, 2)


def ring_lo(ring):
    pts = []
    for x, y in ring:
        p = [snap(x), snap(y)]
        if not pts or pts[-1] != p:
            pts.append(p)
    if len(pts) < 2:
        return None
    kept = [pts[0]]
    for i in range(1, len(pts) - 1):
        a, b, c = kept[-1], pts[i], pts[i + 1]
        if (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) != 0:
            kept.append(b)
    kept.append(pts[-1])
    return kept if len(kept) >= 4 else None


def geometry_lo(g):
    polys = [g['coordinates']] if g['type'] == 'Polygon' else g['coordinates']
    out = []
    for poly in polys:
        outer = ring_lo(poly[0])
        if not outer:
            continue
        out.append([outer] + [r for r in map(ring_lo, poly[1:]) if r])
    if not out and polys:
        out = [[[[round(x, 2), round(y, 2)] for x, y in polys[0][0]]]]
    return {'type': 'MultiPolygon', 'coordinates': out}


def main():
    OUT.mkdir(exist_ok=True)
    before = after = 0
    for path in sorted(SRC.glob('world_*.geojson')):
        target = OUT / path.name
        if target.exists() and target.stat().st_mtime >= path.stat().st_mtime and target.stat().st_mtime >= pathlib.Path(__file__).stat().st_mtime:
            continue  # already made from this file
        raw = path.read_bytes()
        gj = json.loads(raw)
        for f in gj.get('features', []):
            if f.get('geometry'):
                f['geometry'] = geometry_lo(f['geometry'])
        text = json.dumps(gj, ensure_ascii=False, separators=(',', ':'))
        target.write_text(text, encoding='utf-8')
        before += len(raw)
        after += len(text.encode())
    if before:
        print(f'light border maps: {before / 1e6:.1f} MB -> {after / 1e6:.1f} MB')


if __name__ == '__main__':
    main()
