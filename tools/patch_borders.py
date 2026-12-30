"""Fix the late border maps where historical-basemaps lags behind events, and add a present-day map.

    python tools/patch_borders.py NE_COUNTRIES_50M NE_DISPUTED_10M

The two files are Natural Earth's ne_50m_admin_0_countries.geojson and
ne_10m_admin_0_disputed_areas.geojson (public domain, naturalearthdata.com). The shapes taken
from them are cut to fit the coarser borders of each map, so neighbours stay seamless:

  1960        the West Bank goes back to Jordan (1950-67) and the Gaza Strip is its own area
              under Egyptian administration (1948-67); the dataset had both inside Israel.
  1994-2011   the West Bank with East Jerusalem and the Gaza Strip are Palestine, not Israel
              (the Occupied Palestinian Territory: UN Security Council 242, 2334; ICJ 2004, 2024).
  2000-2011   East Timor, left inside Indonesia by the dataset (UN administration 1999, independent 2002).
  2010-2011   Kosovo (declared independence 2008; ICJ advisory opinion 2010).
  1967-2011   Switzerland, whose name the dataset leaves empty.
  2011        new map, copied from 2010 with South Sudan (independent 9 July 2011).

It also writes tools/occupied_shapes.json, the occupied territories as rings for
tools/build_occupied.py. Running it twice changes nothing more.
"""
import json
import pathlib
import sys

from shapely.geometry import shape, mapping, MultiPolygon, Polygon
from shapely.ops import unary_union
from shapely.validation import make_valid

ROOT = pathlib.Path(__file__).resolve().parent.parent
BORDERS = ROOT / 'data' / 'borders'


def polys(g):
    g = make_valid(g)
    if isinstance(g, Polygon):
        return [g]
    return [q for part in getattr(g, 'geoms', []) for q in polys(part)]


def clean(g, min_area=0.002):
    """Polygons only, without the slivers left where two datasets' borders do not quite agree."""
    parts = [p for p in polys(g) if p.area >= min_area]
    return unary_union(parts) if parts else None


def rounded(geom):
    def r(ring):
        return [[round(x, 3), round(y, 3)] for x, y in ring]
    out = []
    for p in polys(geom):
        out.append([r(p.exterior.coords)] + [r(i.coords) for i in p.interiors])
    return {'type': 'MultiPolygon', 'coordinates': out} if len(out) != 1 else {'type': 'Polygon', 'coordinates': out[0]}


def feature(name, geom, wiki):
    return {'type': 'Feature', 'properties': {'NAME': name, 'ABBREVN': name, 'SUBJECTO': name, 'BORDERPRECISION': 2,
                                              'PARTOF': name, 'wikipedia': f'https://en.wikipedia.org/wiki/{wiki.replace(" ", "_")}'},
            'geometry': rounded(geom)}


def carve(gj, host, cutter, name=None, wiki=None, into=None, also=None):
    """Take the part of `host` inside `cutter`; make it a new state `name`, or join it to state `into`.
    Parts of the host for which `also(part)` is true go too."""
    feats = {f['properties']['NAME']: f for f in gj['features'] if f.get('geometry')}
    if name and name in feats:
        return False
    h = feats[host]
    hg = make_valid(shape(h['geometry']))
    piece = clean(hg.intersection(cutter))
    if piece is None:
        raise SystemExit(f'{host}: nothing inside the cutter for {name or into}')
    rest = hg.difference(piece)
    # crumbs of the host left inside the new area's outline go with it
    crumbs = [p for p in polys(rest) if (p.area < 0.02 and p.distance(piece) < 0.01) or (also and also(p))]
    piece = unary_union([piece, *crumbs])
    h['geometry'] = rounded(clean(hg.difference(piece), 0.0001))
    if into:
        t = feats[into]
        t['geometry'] = rounded(unary_union([make_valid(shape(t['geometry'])), piece]))
    else:
        gj['features'].append(feature(name, piece, wiki))
    return True


def main(ne_path, disp_path):
    ne = {f['properties']['ADMIN']: make_valid(shape(f['geometry']))
          for f in json.loads(pathlib.Path(ne_path).read_text(encoding='utf-8'))['features']}
    disp = json.loads(pathlib.Path(disp_path).read_text(encoding='utf-8'))['features']

    def d(*names, note=None):
        gs = [shape(f['geometry']) for f in disp if (f['properties'].get('NAME') in names)
              and (note is None or note in (f['properties'].get('NOTE_BRK') or ''))]
        if not gs:
            raise SystemExit(f'not in the disputed areas file: {names}')
        return make_valid(unary_union(gs))

    west_bank = unary_union([d('West Bank'), d('East Jerusalem'), d("No Man's Land (Jerusalem)"),
                             d("No Man's Land (Fort Latrun)"), d('Mount Scopus')])
    gaza = d('Gaza')
    golan = d('Golan Heights')
    israel = ne['Israel'].difference(unary_union([west_bank, gaza, golan]))
    # a margin around each area, minus the real neighbour, takes in the coarser dataset's edge
    wb_cut = west_bank.buffer(0.05).difference(israel)
    gz_cut = gaza.buffer(0.05).difference(israel).difference(ne['Egypt'])
    ssd_cut = ne['South Sudan'].buffer(0.35).difference(ne['Sudan'])
    tl_cut = ne['East Timor'].buffer(0.15).difference(ne['Indonesia'])
    ks_cut = ne['Kosovo'].buffer(0.05).difference(ne['Republic of Serbia'])

    changed = []
    # the present-day map starts as a copy of 2010
    p2011 = BORDERS / 'world_2011.geojson'
    if not p2011.exists():
        p2011.write_text((BORDERS / 'world_2010.geojson').read_text(encoding='utf-8'), encoding='utf-8')
    for year in (1960, 1994, 2000, 2010, 2011):
        path = BORDERS / f'world_{year}.geojson'
        gj = json.loads(path.read_text(encoding='utf-8'))
        did = []
        names = {f['properties']['NAME'] for f in gj['features']}
        if year == 1960:
            if 'Gaza Strip' not in names:
                did.append(carve(gj, 'Israel', wb_cut, into='Jordan'))
                did.append(carve(gj, 'Israel', gz_cut, 'Gaza Strip', 'Occupation of the Gaza Strip by Egypt'))
        else:
            did.append(carve(gj, 'Israel', unary_union([wb_cut, gz_cut]), 'Palestine', 'State of Palestine'))
        if year >= 2000:
            did.append(carve(gj, 'Indonesia', tl_cut, 'East Timor', 'East Timor'))
        if year >= 2010:
            did.append(carve(gj, 'Serbia', ks_cut, 'Kosovo', 'Kosovo'))
        if year == 2011:
            # the dataset gave Sudan the Ilemi Triangle (run by Kenya, claimed by Sudan and now South Sudan)
            did.append(carve(gj, 'Sudan', ssd_cut, 'South Sudan', 'South Sudan', also=lambda p: p.centroid.y < 8))
        if any(did):
            path.write_text(json.dumps(gj, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
            changed.append(year)

    # Switzerland's name is empty in the dataset's maps from 1967 on
    for path in [*BORDERS.glob('world_*.geojson'), *(BORDERS / 'lo').glob('world_*.geojson')]:
        gj = json.loads(path.read_text(encoding='utf-8'))
        swiss = [f for f in gj['features'] if f['properties'].get('NAME') == '']
        for f in swiss:
            f['properties'].update(dict.fromkeys(('NAME', 'ABBREVN', 'SUBJECTO', 'PARTOF'), 'Switzerland'))
        if swiss:
            path.write_text(json.dumps(gj, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')

    snaps_path = ROOT / 'data' / 'snapshots.json'
    snaps = json.loads(snaps_path.read_text(encoding='utf-8'))
    if not any(s['year'] == 2011 for s in snaps['snapshots']):
        snaps['snapshots'].append({'year': 2011, 'file': 'world_2011.geojson'})
        snaps_path.write_text(json.dumps(snaps, ensure_ascii=False, indent=1), encoding='utf-8')

    # the occupied territories, as [lat, lng] rings, for build_occupied.py
    sinai = ne['Egypt'].intersection(Polygon([(32.30, 31.6), (32.30, 31.25), (32.27, 30.6), (32.38, 30.3), (32.55, 29.95),
                                              (32.6, 29.6), (32.85, 29.05), (33.35, 28.3), (33.85, 27.8), (34.3, 27.3),
                                              (35.5, 27.3), (35.5, 31.6)]))
    areas = {
        'west-bank': west_bank, 'gaza': gaza, 'golan': golan, 'sinai': sinai,
        'n-cyprus': d('N. Cyprus'), 'crimea': d('Crimea'),
        'donbas': d('Ukraine', note='Self admin.; Claimed by Ukraine'),
        'abkhazia': unary_union([p for p in polys(d('Georgia', note='Claimed by Georgia')) if p.centroid.x < 42.5]),
        'south-ossetia': unary_union([p for p in polys(d('Georgia', note='Claimed by Georgia')) if p.centroid.x >= 42.5]),
        'w-sahara': unary_union([d('W. Sahara'), d('Morocco', note='Claimed by Western Sahara')]),
        'kuwait': ne['Kuwait'], 'e-timor': ne['East Timor'], 'namibia': ne['Namibia'],
    }
    out = {}
    for k, g in areas.items():
        parts = []
        for p in sorted(polys(g.simplify(0.01, preserve_topology=True)), key=lambda p: -p.area):
            if p.area < 0.0005 and parts:
                continue
            parts.append(p)
        sep = []
        for p in parts:
            sep.append({'ring': [[round(y, 3), round(x, 3)] for x, y in p.exterior.coords[:-1]],
                        'label': [round(p.representative_point().y, 2), round(p.representative_point().x, 2)],
                        'area': p.area})
        out[k] = sep
    (ROOT / 'tools' / 'occupied_shapes.json').write_text(json.dumps(out), encoding='utf-8')
    print('maps changed:', changed or 'none', '| areas:', {k: len(v) for k, v in out.items()})


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    main(*sys.argv[1:3])
