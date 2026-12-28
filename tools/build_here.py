"""Which state held each place on every border map, for the map's "What happened here?" card.

    python tools/build_here.py

The world is cut into a grid of quarter-degree cells (about 28 km), and the middle of each cell is
looked up on all the border maps (with data/corrections.json applied). The result is written in
10-degree tiles, so the page fetches only the one tile it needs:

  data/here/names.json            ["Abbasid Caliphate", ...]: the names the tiles refer to
  data/here/<lat>_<lng>.json      {"<row>,<col>": [map, name, map, name, ...]}: for each cell, the
                                  map (index into data/snapshots.json) from which a state held it
                                  (index into names.json, -1 for none), only where it changed

Sea cells that no map covers are left out. Run it again after changing a border map.
"""
import json
import math
import pathlib
import sys

import numpy as np
import shapely
from shapely.geometry import shape
from shapely.validation import make_valid

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / 'data' / 'here'
CELL = 0.25
TILE = 10
PER = int(TILE / CELL)


def main():
    snaps = json.loads((ROOT / 'data' / 'snapshots.json').read_text(encoding='utf-8'))['snapshots']
    fixes = json.loads((ROOT / 'data' / 'corrections.json').read_text(encoding='utf-8')).get('corrections', {})
    lats = np.arange(-90 + CELL / 2, 90, CELL)
    lngs = np.arange(-180 + CELL / 2, 180, CELL)
    gx, gy = np.meshgrid(lngs, lats)
    xs, ys = gx.ravel(), gy.ravel()
    names, ids = [], {}
    held = np.full((len(snaps), len(xs)), -1, dtype=np.int32)
    for k, s in enumerate(snaps):
        gj = json.loads((ROOT / 'data' / 'borders' / s['file']).read_text(encoding='utf-8'))
        fix = fixes.get(str(s['year']), {})
        geoms, nids = [], []
        for f in gj['features']:
            n = (f.get('properties') or {}).get('NAME')
            if not f.get('geometry') or not n:
                continue
            n = fix.get(n, {}).get('NAME', n)
            if n not in ids:
                ids[n] = len(names)
                names.append(n)
            geoms.append(make_valid(shape(f['geometry'])))
            nids.append(ids[n])
        tree = shapely.STRtree(geoms)
        pts = shapely.points(xs, ys)
        pi, gi = tree.query(pts, predicate='within')
        # a point on two overlapping shapes: the smaller (more specific) one wins
        area = np.array([g.area for g in geoms])
        order = np.argsort(-area[gi])
        held[k, pi[order]] = np.array(nids)[gi[order]]
        print(s['year'], len(geoms), int((held[k] >= 0).sum()), file=sys.stderr)

    OUT.mkdir(exist_ok=True)
    for old in OUT.glob('*.json'):
        old.unlink()
    tiles = {}
    cols = len(lngs)
    for c in np.nonzero((held >= 0).any(axis=0))[0]:
        row, col = divmod(int(c), cols)
        runs, last = [], None
        for k in range(len(snaps)):
            v = int(held[k, c])
            if v != last:
                runs += [k, v]
                last = v
        lat0 = math.floor(lats[row] / TILE) * TILE
        lng0 = math.floor(lngs[col] / TILE) * TILE
        key = f'{lat0}_{lng0}'
        tiles.setdefault(key, {})[f'{row % PER},{col % PER}'] = runs
    for key, cells in tiles.items():
        (OUT / f'{key}.json').write_text(json.dumps(cells, separators=(',', ':')), encoding='utf-8')
    (OUT / 'names.json').write_text(json.dumps(names, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    size = sum(p.stat().st_size for p in OUT.glob('*.json'))
    print(f'{len(tiles)} tiles, {len(names)} names, {size / 1e6:.1f} MB')


if __name__ == '__main__':
    main()
