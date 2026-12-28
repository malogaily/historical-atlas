"""Make border maps for the years between historical-basemaps' 1945, 1960 and 1994 maps.

    python tools/build_mid_maps.py

historical-basemaps jumps from 1945 to 1960 and from 1960 to 1994, which hides the partition of
India, the Korean and Vietnamese splits, most of decolonisation and the end of the Cold War. Its
maps share one set of base shapes, so a map for a year in between is put together from them:
each state takes its shape from the map whose borders it had in that year (merging or splitting
where needed) and the name and ruling power it had then (SUBJECTO, shown on the card as "part of").

It writes world_1950, 1956, 1967, 1976, 1983 and 1992 and adds them to data/snapshots.json. It also
corrects the 1960 map, which shows that year's colonies as independent. Two lines are drawn here,
roughly: North/South Vietnam along the 17th parallel and the 1967-90 border between the two Yemens.
Run tools/patch_borders.py first (the 1960 and 1994 maps it fixes are used here). Running this
again rebuilds the same files.
"""
import copy
import json
import pathlib
import sys

from shapely.geometry import shape, Polygon, box
from shapely.ops import unary_union
from shapely.validation import make_valid

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from patch_borders import polys, rounded  # noqa: E402

ROOT = pathlib.Path(__file__).resolve().parent.parent
BORDERS = ROOT / 'data' / 'borders'
ORIG = ROOT / 'tools' / 'mid_maps_sources'   # untouched copy of the 1960 map, kept on first run

# North of this line was North Yemen (lng, lat); the desert part of the border was never marked.
YEMEN_LINE = [(43.3, 12.55), (43.55, 12.75), (44.05, 13.25), (44.45, 13.45), (44.75, 13.75), (45.35, 13.8),
              (45.75, 14.15), (45.95, 14.65), (46.05, 15.2), (46.4, 15.65), (47.1, 16.1), (47.6, 17.2), (47.9, 18.5)]
NORTH_YEMEN = Polygon(YEMEN_LINE + [(47.9, 19.5), (41.0, 19.5), (41.0, 12.55)])
NORTH_VIETNAM = box(100.0, 17.0, 110.0, 24.0)   # the Ben Hai river runs close to 17°N

USSR = ['Russia', 'Ukraine', 'Byelarus', 'Moldova', 'Estonia', 'Latvia', 'Lithuania', 'Georgia', 'Armenia',
        'Azerbaijan', 'Kazakhstan', 'Uzbekistan', 'Turkmenistan', 'Kyrgyzstan', 'Tajikistan']
YUGOSLAVIA = ['Slovenia', 'Croatia', 'Bosnia and Herzegovina', 'Macedonia', 'Serbia', 'Montenegro']
UK, FR, PT, ES = 'United Kingdom', 'France', 'Portugal', 'Spain'
WIKI = {
    'North Vietnam': 'North Vietnam', 'South Vietnam': 'South Vietnam', 'North Yemen': 'Yemen Arab Republic',
    'South Yemen': 'South Yemen', 'Trucial States': 'Trucial States', 'Palestinian territories': 'Palestinian territories',
    'Upper Volta': 'Republic of Upper Volta', 'Dahomey': 'Republic of Dahomey', 'Ceylon': 'Dominion of Ceylon',
    'Portuguese Guinea': 'Portuguese Guinea', 'Spanish Guinea': 'Spanish Guinea', 'French Somaliland': 'French Somaliland',
    'Rhodesia': 'Rhodesia', 'Northern Rhodesia': 'Northern Rhodesia', 'Nyasaland': 'Nyasaland',
    'Muscat and Oman': 'Muscat and Oman', 'Libya': 'Kingdom of Libya', 'Portuguese Timor': 'Portuguese Timor',
    'Aden Protectorate': 'Aden Protectorate', 'Democratic Republic of the Congo': 'Republic of the Congo (Léopoldville)', 'Spanish Sahara': 'Spanish Sahara',
}


def load(path):
    return json.loads(pathlib.Path(path).read_text(encoding='utf-8'))


class Map:
    def __init__(self, gj):
        self.gj = copy.deepcopy(gj)

    @property
    def feats(self):
        return self.gj['features']

    def named(self, *names):
        return [f for f in self.feats if f['properties'].get('NAME') in names and f.get('geometry')]

    def geom(self, *names):
        return make_valid(unary_union([make_valid(shape(f['geometry'])) for f in self.named(*names)]))

    def drop(self, *names):
        self.gj['features'] = [f for f in self.feats if f['properties'].get('NAME') not in names]

    def add(self, name, geom, like=None, subject=None):
        props = dict(like['properties']) if like else {'BORDERPRECISION': 3}
        props.update({'NAME': name, 'ABBREVN': name, 'SUBJECTO': subject or name, 'PARTOF': subject or name})
        props.pop('wikipedia', None)
        if name in WIKI:
            props['wikipedia'] = 'https://en.wikipedia.org/wiki/' + WIKI[name].replace(' ', '_')
        self.feats.append({'type': 'Feature', 'properties': props, 'geometry': rounded(geom)})

    def merge(self, new, names, subject=None):
        """Join states into one (new may be one of them)."""
        found = self.named(*names)
        if not found:
            return
        like = next((f for f in found if f['properties']['NAME'] == new), found[0])
        g = self.geom(*names)
        self.drop(*names)
        self.add(new, g, like, subject)

    def rename(self, old, new, subject=None):
        for f in self.named(old):
            p = f['properties']
            p.update({'NAME': new, 'ABBREVN': new, 'SUBJECTO': subject or new, 'PARTOF': subject or new})
            p.pop('wikipedia', None)
            if new in WIKI:
                p['wikipedia'] = 'https://en.wikipedia.org/wiki/' + WIKI[new].replace(' ', '_')

    def subject(self, power, *names):
        for f in self.named(*names):
            f['properties']['SUBJECTO'] = power
            f['properties']['PARTOF'] = power

    def free(self, *names):
        for f in self.named(*names):
            n = f['properties']['NAME']
            f['properties']['SUBJECTO'] = n
            f['properties']['PARTOF'] = n

    def split(self, name, cutter, inside, outside):
        """Cut a state in two: the part inside `cutter` and the rest."""
        found = self.named(name)
        g = self.geom(name)
        self.drop(name)
        self.add(inside, g.intersection(cutter), found[0])
        self.add(outside, g.difference(cutter), found[0])

    def replace(self, names, other, src_names):
        """Swap states for another map's states over the same land (e.g. Germany for East and West
        Germany): each piece is cut to the land, and land left over joins the piece it touches most."""
        region = self.geom(*names)
        like = self.named(*names)[0]
        pieces = []
        for f in other.named(*src_names):
            g = make_valid(shape(f['geometry'])).intersection(region)
            if not g.is_empty:
                pieces.append([f['properties']['NAME'], g, f])
        rest = region.difference(unary_union([p[1] for p in pieces]))
        for part in polys(rest):
            best = max(pieces, key=lambda p: p[1].buffer(0.02).intersection(part).area + (1e-9 if p[1].distance(part) < 0.05 else 0))
            best[1] = unary_union([best[1], part])
        self.drop(*names)
        for name, g, f in pieces:
            self.add(name, g, f, f['properties'].get('SUBJECTO'))
        del like

    def carve(self, host, cutter, name, subject=None):
        found = self.named(host)
        g = self.geom(host)
        piece = g.intersection(cutter)
        if piece.is_empty:
            return
        self.drop(host)
        self.add(host, g.difference(piece), found[0], found[0]['properties'].get('SUBJECTO'))
        self.add(name, piece, found[0], subject)

    def save(self, year):
        for f in self.feats:
            if f.get('geometry'):
                f['geometry'] = rounded(make_valid(shape(f['geometry'])))
        (BORDERS / f'world_{year}.geojson').write_text(json.dumps(self.gj, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')


def east_timor_cut():
    ne = ROOT / 'tools' / 'occupied_shapes.json'
    parts = load(ne)['e-timor']
    return unary_union([Polygon([(x, y) for y, x in p['ring']]) for p in parts]).buffer(0.15)


def common_cold_war(m, m1960):
    """The Soviet bloc, Yugoslavia, two Germanys and the Horn of Africa as they were until 1990-93."""
    m.merge('USSR', USSR)
    m.merge('Yugoslavia', YUGOSLAVIA)
    m.merge('Czechoslovakia', ['Czech Republic', 'Slovakia'])
    m.merge('Ethiopia', ['Ethiopia', 'Eritrea'])
    m.replace(['Germany'], m1960, ['East Germany', 'West Germany'])
    m.split('Yemen', NORTH_YEMEN, 'North Yemen', 'South Yemen')
    m.rename('Palestine', 'Palestinian territories')


def fix_1960(m):
    """The 1960 map as it was that year: most of these were still colonies (independence in brackets)."""
    m.merge('China', ['China', 'Tibet'])
    m.split('Yemen', NORTH_YEMEN, 'Yemen', 'Aden Protectorate')
    m.subject(UK, 'Aden Protectorate')
    m.subject(FR, 'Algeria', 'Djibouti')                    # 1962, 1977
    m.rename('Djibouti', 'French Somaliland', FR)
    m.subject(PT, 'Angola', 'Mozambique')                   # 1975
    m.rename('Guinea-Bissau', 'Portuguese Guinea', PT)      # 1974
    m.subject(UK, 'Kenya', 'Uganda', 'Tanzania, United Republic of', 'Botswana', 'Lesotho', 'Swaziland',
              'Sierra Leone', 'Gambia, The', 'Qatar', 'Kuwait', 'Jamaica', 'Trinidad', 'Guyana', 'Belize',
              'Brunei', 'Fiji', 'Bahamas')
    m.rename('Zambia', 'Northern Rhodesia', UK)             # 1964
    m.rename('Malawi', 'Nyasaland', UK)                     # 1964
    m.rename('Zimbabwe', 'Rhodesia', UK)
    m.rename('United Arab Emirates', 'Trucial States', UK)  # 1971
    m.rename('Oman', 'Muscat and Oman')
    m.subject('Belgium', 'Rwanda', 'Burundi')               # 1962
    m.subject('South Africa', 'Namibia')
    m.subject('Netherlands', 'Suriname')
    m.subject('Australia', 'Papua New Guinea')
    m.rename('Zaire', 'Democratic Republic of the Congo')
    m.rename('Benin', 'Dahomey')
    m.rename('Burkina Faso', 'Upper Volta')
    m.rename('Sri Lanka', 'Ceylon')


def main():
    ORIG.mkdir(exist_ok=True)
    src1960 = ORIG / 'world_1960.geojson'
    if not src1960.exists():
        src1960.write_text((BORDERS / 'world_1960.geojson').read_text(encoding='utf-8'), encoding='utf-8')
    m1945 = Map(load(BORDERS / 'world_1945.geojson'))
    m1960 = Map(load(src1960))
    m1994 = Map(load(BORDERS / 'world_1994.geojson'))
    timor = east_timor_cut()

    # ---- 1950: partition of India, Israel, two Germanys, two Koreas, the People's Republic of China
    m = Map(m1945.gj)
    m.drop('Germany (France)', 'Germany (Soviet)', 'Germany (UK)', 'Germany (USA)', 'Korea (USA)', 'Korea (USSR)',
           'Israel', 'Jordan', 'India', 'Pakistan', 'Bangladesh', 'China', 'Manchuria', 'Xinjiang', 'Tibet')
    for f in m1960.named('West Germany', 'East Germany', 'Korea, Republic of', "Korea, Democratic People's Republic of",
                         'Israel', 'Jordan', 'Gaza Strip', 'India', 'Pakistan', 'China', 'Tibet'):
        m.feats.append(copy.deepcopy(f))
    saar = m.geom('Saar Protectorate')
    wg = m.named('West Germany')[0]
    wg['geometry'] = rounded(make_valid(shape(wg['geometry'])).difference(saar))
    m.merge('China', ['China', 'Tibet'])
    m.merge('Canada', ['Canada', 'Dominion of Newfoundland'])
    m.rename('Japan (USA)', 'Japan')
    m.free('Egypt')
    m.subject('Italy', 'Somalia')                           # UN trust territory 1950-60
    m.subject('South Africa', 'Namibia')
    m.split('Yemen', NORTH_YEMEN, 'Yemen', 'Aden Protectorate')
    m.subject(UK, 'Aden Protectorate')
    m.save(1950)

    # ---- 1956: Indochina divided, Libya, Sudan, Morocco and Tunisia independent
    m1950 = Map(m.gj)
    m.drop('Tonkin', 'Annam', 'Cochin China', 'Morocco', 'Spanish Morocco')
    for f in m1960.named('Vietnam', 'Morocco', 'Spanish Morocco'):
        m.feats.append(copy.deepcopy(f))
    m.split('Vietnam', NORTH_VIETNAM, 'North Vietnam', 'South Vietnam')
    m.free('Laos', 'Cambodia', 'Sudan', 'Tunisia', 'Morocco')
    m.merge('Libya', ['Cyraneica (UK Lybia)', 'Tripolitana (UK Lybia)', 'Fezzan (Frech Lybia)'])
    m.subject('Ethiopia', 'Eritrea')                        # federated with Ethiopia 1952
    m.save(1956)
    del m1950

    # ---- 1960: as it was that year
    m = Map(m1960.gj)
    fix_1960(m)
    m.save(1960)

    # ---- 1967: after most of decolonisation, before the Gulf and Portuguese independences
    m = Map(m1994.gj)
    common_cold_war(m, m1960)
    m.merge('Cyprus', ['Cyprus', 'Turkish Cypriot-administered area'])
    m.merge('Pakistan', ['Pakistan', 'Bangladesh'])
    m.split('Vietnam', NORTH_VIETNAM, 'North Vietnam', 'South Vietnam')
    m.rename('Western Sahara', 'Spanish Sahara', ES)
    m.rename('Equatorial Guinea', 'Spanish Guinea', ES)    # 1968
    m.subject(PT, 'Angola', 'Mozambique')
    m.rename('Guinea-Bissau', 'Portuguese Guinea', PT)
    m.carve('Indonesia', timor, 'Portuguese Timor', PT)
    m.rename('Djibouti', 'French Somaliland', FR)
    m.subject('South Africa', 'Namibia')
    m.rename('Zimbabwe', 'Rhodesia', UK)                    # declared independence 1965, unrecognised
    m.subject(UK, 'Swaziland', 'Qatar', 'Bahrain', 'Belize', 'Brunei', 'Bahamas', 'Fiji')
    m.rename('United Arab Emirates', 'Trucial States', UK)
    m.rename('Oman', 'Muscat and Oman')
    m.subject('Netherlands', 'Suriname')
    m.subject('Australia', 'Papua New Guinea')
    m.rename('Zaire', 'Democratic Republic of the Congo')
    m.rename('Benin', 'Dahomey')
    m.rename('Burkina Faso', 'Upper Volta')
    m.rename('Sri Lanka', 'Ceylon')
    m.save(1967)

    # ---- 1976: after Bangladesh, the Gulf states, the Portuguese colonies and Vietnam's reunification
    m = Map(m1994.gj)
    common_cold_war(m, m1960)
    m.subject('South Africa', 'Namibia')
    m.rename('Zimbabwe', 'Rhodesia', UK)
    m.subject(FR, 'Djibouti')                               # 1977
    m.subject(UK, 'Belize', 'Brunei')
    m.rename('Burkina Faso', 'Upper Volta')
    m.save(1976)

    # ---- 1983: Zimbabwe independent; Cold War borders unchanged
    m = Map(m1994.gj)
    common_cold_war(m, m1960)
    m.subject('South Africa', 'Namibia')
    m.subject(UK, 'Brunei')                                 # January 1984
    m.rename('Burkina Faso', 'Upper Volta')                 # renamed August 1984
    m.save(1983)

    # ---- 1992: Soviet Union and Yugoslavia gone; Czechoslovakia and Ethiopia still whole
    m = Map(m1994.gj)
    m.merge('Czechoslovakia', ['Czech Republic', 'Slovakia'])
    m.merge('Ethiopia', ['Ethiopia', 'Eritrea'])
    m.save(1992)

    snaps_path = ROOT / 'data' / 'snapshots.json'
    snaps = load(snaps_path)
    have = {s['year'] for s in snaps['snapshots']}
    for y in (1950, 1956, 1967, 1976, 1983, 1992):
        if y not in have:
            snaps['snapshots'].append({'year': y, 'file': f'world_{y}.geojson'})
    snaps['snapshots'].sort(key=lambda s: s['year'])
    snaps_path.write_text(json.dumps(snaps, ensure_ascii=False, indent=1), encoding='utf-8')
    print('maps written: 1950 1956 1960 1967 1976 1983 1992')


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    main()
