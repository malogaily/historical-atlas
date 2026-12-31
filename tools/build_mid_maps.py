"""Make border maps for the years between historical-basemaps' 1945, 1960 and 1994 maps.

    python tools/build_mid_maps.py

historical-basemaps jumps from 1945 to 1960 and from 1960 to 1994, which hides the partition of
India, the Korean and Vietnamese splits, most of decolonisation and the end of the Cold War. Its
maps share one set of base shapes, so a map for a year in between is put together from them:
each state takes its shape from the map whose borders it had in that year (merging or splitting
where needed) and the name and ruling power it had then (SUBJECTO, shown on the card as "part of").

It writes world_1950, 1956, 1961 to 1976, 1983, 1992, 2006 and 2008 and adds them to data/snapshots.json. It also
corrects the 1960 map, which shows that year's colonies as independent. Two lines are drawn here,
roughly: North/South Vietnam along the 17th parallel and the 1967-90 border between the two Yemens.
Run tools/patch_borders.py first (the 1960 and 1994 maps it fixes are used here) and build_1945_map.py, whose lists of
names and rulers the 1950 and 1956 maps share. Running this
again rebuilds the same files.
"""
import copy
import json
import pathlib
import sys

from shapely.geometry import shape, Point, Polygon, box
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
    'Cyrenaica': 'Emirate of Cyrenaica', 'Tripolitania': 'British Military Administration (Libya)',
    'Fezzan': 'Fezzan-Ghadames Military Territory', 'Aden Protectorate': 'Aden Protectorate', 'Democratic Republic of the Congo': 'Republic of the Congo (Léopoldville)', 'Spanish Sahara': 'Spanish Sahara',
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

    def missing_isles(self):
        """Islands that several of the dataset's maps leave out go to the state on the mainland beside them."""
        gj = load(ORIG / 'world_1938.geojson')
        for around, mainland in ((box(21.5, 57.8, 23.6, 59.3), Point(25.5, 58.8)),     # Saaremaa and Hiiumaa
                                 (box(14.5, 54.9, 15.3, 55.4), Point(9.2, 56.0)),        # Bornholm
                                 (box(1.0, 38.5, 4.5, 40.3), Point(-3.7, 40.4))):        # the Balearic Islands
            isles = unary_union([p for f in gj['features'] if f.get('geometry') for g in [make_valid(shape(f['geometry']))]
                                 for p in getattr(g, 'geoms', [g]) if around.contains(p)])
            land = [(f, make_valid(shape(f['geometry']))) for f in self.feats if f.get('geometry')]
            if isles.is_empty or any(g.intersection(isles).area > isles.area / 5 for _, g in land):
                continue
            owner = next((f for f, g in land if f['properties'].get('NAME') and g.contains(mainland)), None)
            if owner:
                owner['geometry'] = rounded(unary_union([make_valid(shape(owner['geometry'])), isles]))

    def save(self, year):
        self.missing_isles()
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


def fix_1950s(m, year):
    """The names and rulers of 1950 and 1956: the dataset's 1945 map, which these two start from, has later ones."""
    from build_1945_map import ALSO, MERGE          # they import this file, so not at the top
    from build_1930s_maps import NAMES, RULED, US, AU, NZ, SA
    from build_1914_map import add, BORNEO, NORTH_BORNEO
    from build_late_1800s_maps import article, has, own_the_nameless, setgeom, take, tidy, CYPRUS
    m = Map(m.gj)
    late = year == 1956
    if has(m, 'United States'):
        g = m.geom('United States')
        m.drop('United States')
        add(m, 'United States', g, None, 'United States')
    for new, names, power, title in MERGE:
        if new in ('French West Africa', 'French Equatorial Africa'):
            missing = [n for n in names if not has(m, n)]
            if missing:
                raise SystemExit(f'{year}: no state named {missing}')
            g = m.geom(*names)
            m.drop(*names)
            add(m, new, g, power, title)
    if not late:                                    # the State of Vietnam of 1949, in the French Union
        g = m.geom('Tonkin', 'Annam', 'Cochin China')
        m.drop('Tonkin', 'Annam', 'Cochin China')
        add(m, 'Vietnam', g, FR, 'State of Vietnam')
    # independent by then, though the lists for 1945 and earlier have them under a ruling power
    special = [(['Israel'], 'Israel', None, 'Israel'), (['Jordan'], 'Jordan', None, 'Jordan'), (['Burma'], 'Burma', None, 'Post-independence Burma, 1948–1962'),
               (['Libya'], 'Libya', None, 'Kingdom of Libya'),
               (['Sri Lanka'], 'Ceylon', None, 'Dominion of Ceylon'),
               (['United Arab Emirates'], 'Trucial States', UK, 'Trucial States'),
               (['Oman'], 'Muscat and Oman', None, 'Muscat and Oman'),
               (['Somalia'], 'Somalia', 'Italy', 'Trust Territory of Somaliland'),
               (['Yemen'], 'Kingdom of Yemen', None, 'Kingdom of Yemen'),
               (['Eritrea'], 'Eritrea', 'Ethiopia' if late else UK, 'Federation of Ethiopia and Eritrea' if late else 'British Military Administration in Eritrea')]
    if late:
        special += [(['Sudan'], 'Sudan', None, 'Republic of the Sudan (1956–1969)'), (['Morocco'], 'Morocco', None, 'Morocco'),
                    (['Suriname'], 'Suriname', 'Netherlands', 'Suriname (Kingdom of the Netherlands)'),
                    (['Netherlands Antilles'], 'Netherlands Antilles', 'Netherlands', 'Netherlands Antilles'),
                    (['Mozambique (Portugal)'], 'Mozambique', PT, 'Portuguese Mozambique')]
    done = set()
    for names, new, power, title in special + ALSO + NAMES:
        old = next((n for n in names if has(m, n) and n not in done), None)
        if not old or new in done:
            continue
        done |= {new, *names}
        m.rename(old, new, power)
        if not power:
            m.free(new)
        article(m, new, title)

    borneo = take(m, BORNEO, ['Malaysia'])
    m.rename('Malaysia', 'Malaya', UK)
    article(m, 'Malaya', 'Federation of Malaya')
    add(m, 'North Borneo', borneo.intersection(NORTH_BORNEO), UK, 'Crown Colony of North Borneo')
    add(m, 'Sarawak', borneo.difference(NORTH_BORNEO), UK, 'Crown Colony of Sarawak')
    w = Map(load(BORDERS / 'world_1945.geojson'))   # corrected before by build_1945_map.py
    add(m, 'Sultanate of Zanzibar', w.geom('Sultanate of Zanzibar'), UK)
    add(m, 'Cyprus', take(m, CYPRUS, [UK]), UK, 'British Cyprus')

    for power, names in RULED.items():
        m.subject(power, *[n for n in names if has(m, n) and n not in (
            'Eritrea', 'Ceylon', 'Muscat and Oman', 'Philippines') and not (late and n == 'Tunisia')])
    m.free('Philippines', 'Egypt', 'Canada', AU, NZ, SA, 'Japan', 'Iceland')
    if not late:
        m.subject(US, 'Japan')                      # occupied until 1952
    setgeom(m, 'Switzerland', m.geom('Switzerland').difference(m.geom('France')))
    setgeom(m, 'Greece', unary_union([m.geom('Greece'), w.geom('Dodecanese Islands')]))     # Greek from 1947
    own_the_nameless(m, w, {'Japan (USA)': 'Japan'})
    tidy(m)
    return m


def late_names_1960(m):
    """What fix_1960 leaves: states of a few years later, and lands the dataset gives to a neighbour or leaves out.
    The shapes come from the corrected 1956 map."""
    from build_1930s_maps import US, AU, NZ, SA
    from build_1914_map import add, BORNEO, NORTH_BORNEO
    from build_late_1800s_maps import article, has, own_the_nameless, setgeom, take, tidy
    m, w = Map(m.gj), Map(load(BORDERS / 'world_1956.geojson'))
    g = m.geom('United States')
    m.drop('United States')
    add(m, 'United States', g, None, 'United States')
    for old, new, power, title in [
            ('Tanzania, United Republic of', 'Tanganyika Territory', UK, 'Tanganyika Territory'),   # 1961, Tanzania 1964
            ('Samoa', 'Western Samoa', NZ, 'Western Samoa Trust Territory'),                        # 1962
            ('Namibia', 'South West Africa', SA, 'South West Africa'),
            ('South Africa', SA, None, 'Union of South Africa'),                                    # a republic in 1961
            ('Botswana', 'Bechuanaland Protectorate', UK, 'Bechuanaland Protectorate'),
            ('Lesotho', 'Basutoland', UK, 'Basutoland'),
            ('Rhodesia', 'Southern Rhodesia', UK, 'Southern Rhodesia'),
            ('Gambia, The', 'Gambia', UK, 'Gambia Colony and Protectorate'),
            ('Guyana', 'British Guiana', UK, 'British Guiana'),
            ('Belize', 'British Honduras', UK, 'British Honduras'),
            ('Yemen', 'Kingdom of Yemen', None, 'Kingdom of Yemen')]:
        if not has(m, old):
            raise SystemExit(f'1960: no state named {old}')
        m.rename(old, new, power)
        article(m, new, title)
    m.subject('Ethiopia', 'Eritrea')                        # federated with Ethiopia 1952-62
    m.subject(UK, 'Tonga', 'Turks and Caicos Islands')
    m.subject(US, 'American Samoa', 'Puerto Rico')
    m.subject(FR, 'French Guiana', 'Wallis and Futuna Islands')
    m.subject(NZ, 'Niue')
    m.subject('Denmark', 'Greenland')
    m.split('Vietnam', NORTH_VIETNAM, 'North Vietnam', 'South Vietnam')
    union = m.geom('Egypt', 'Syria')                        # one state from February 1958 to September 1961
    m.drop('Egypt', 'Syria')
    add(m, 'United Arab Republic', union, None, 'United Arab Republic')

    borneo = take(m, BORNEO, ['Malaysia'])                  # Malaysia: 1963
    m.rename('Malaysia', 'Malaya')
    article(m, 'Malaya', 'Federation of Malaya')
    add(m, 'North Borneo', borneo.intersection(NORTH_BORNEO), UK, 'Crown Colony of North Borneo')
    add(m, 'Sarawak', borneo.difference(NORTH_BORNEO), UK, 'Crown Colony of Sarawak')
    add(m, 'Netherlands New Guinea', take(m, w.geom('Netherlands New Guinea').buffer(0.01), ['Indonesia']), 'Netherlands', 'Dutch New Guinea')
    add(m, 'British Cameroons', take(m, w.geom('British Cameroons').buffer(0.01), ['Cameroon', 'Nigeria']), UK, 'British Cameroon')
    everything = unary_union([make_valid(shape(f['geometry'])) for f in m.feats])
    for f in w.feats:                                       # Zanzibar and the islands of the Caribbean
        p = f['properties']
        n = p.get('NAME')
        if n and p.get('SUBJECTO') != n and not has(m, n) and make_valid(shape(f['geometry'])).intersection(everything).area < 1e-3:
            m.feats.append(copy.deepcopy(f))
    setgeom(m, 'Greece', unary_union([m.geom('Greece'), w.geom('Greece').difference(everything.buffer(0.01))]))
    drawn = everything.buffer(0.03)
    for n in ('Sweden', 'USSR'):                            # Gotland and the Kuril Islands
        g = w.geom(n)
        lost = [p for p in getattr(g, 'geoms', [g]) if p.intersection(drawn).area < p.area * 0.1]
        setgeom(m, n, unary_union([m.geom(n), *lost]))
    own_the_nameless(m, w, {})
    tidy(m)
    return m


def map_1961(m1960, before):
    """The end of 1961, from the finished 1960 map: Syria had left the United Arab Republic in September."""
    from build_1930s_maps import SA
    from build_1914_map import add
    from build_late_1800s_maps import article, tidy
    m = Map(m1960.gj)
    m.drop('United Arab Republic')
    for n in ('Egypt', 'Syria'):
        add(m, n, before.geom(n), None, n)
    m.rename('Tanganyika Territory', 'Tanganyika')          # independent on 9 December
    article(m, 'Tanganyika', 'Tanganyika (1961–1964)')
    m.free('Sierra Leone', 'Kuwait')
    m.rename(SA, 'South Africa')                            # a republic from 31 May
    article(m, 'South Africa', 'South Africa')
    m.subject('South Africa', 'South West Africa')
    m.merge('Cameroon', ['Cameroon', 'British Cameroons'])
    article(m, 'Cameroon', 'Cameroon')
    tidy(m)
    return m


def maps_1962_1966(m1961, m1967):
    """(year, map) at the end of each year from 1962 to 1966, each made from the year before."""
    from build_1914_map import add
    from build_late_1800s_maps import article, tidy
    m = Map(m1961.gj)

    def become(old, new, title, power=None):
        m.rename(old, new, power)
        article(m, new, title)

    m.free('Algeria', 'Rwanda', 'Burundi', 'Uganda', 'Jamaica', 'Trinidad')
    become('Western Samoa', 'Samoa', 'Samoa')
    become('Kingdom of Yemen', 'North Yemen', 'Yemen Arab Republic')    # a republic from September
    m.merge('Ethiopia', ['Ethiopia', 'Eritrea'])                        # annexed in November
    article(m, 'Ethiopia', 'Ethiopian Empire')
    # the Dutch handed it to the United Nations on 1 October, which gave it to Indonesia on 1 May 1963
    become('Netherlands New Guinea', 'West New Guinea', 'United Nations Temporary Executive Authority')
    tidy(m)
    yield 1962, Map(m.gj)

    m.free('Kenya', 'Sultanate of Zanzibar')
    m.merge('Malaysia', ['Malaya', 'North Borneo', 'Sarawak'])
    article(m, 'Malaysia', 'Malaysia')
    m.merge('Indonesia', ['Indonesia', 'West New Guinea'])
    article(m, 'Indonesia', 'Indonesia')
    tidy(m)
    yield 1963, Map(m.gj)

    m.merge('Tanzania, United Republic of', ['Tanganyika', 'Sultanate of Zanzibar'])
    article(m, 'Tanzania, United Republic of', 'Tanzania')
    become('Nyasaland', 'Malawi', 'Malawi')
    become('Northern Rhodesia', 'Zambia', 'Zambia')
    become('Southern Rhodesia', 'Rhodesia', 'Rhodesia', UK)             # its own independence (1965) was not recognised
    add(m, 'Malta', m1967.geom('Malta'), None, 'Malta')
    tidy(m)
    yield 1964, Map(m.gj)

    become('Gambia', 'Gambia, The', 'The Gambia')
    tidy(m)
    yield 1965, Map(m.gj)

    become('British Guiana', 'Guyana', 'Guyana')
    become('Bechuanaland Protectorate', 'Botswana', 'Botswana')
    become('Basutoland', 'Lesotho', 'Lesotho')
    m.free('Barbados')
    tidy(m)
    yield 1966, Map(m.gj)


def late_names_1967(m1967, w):
    """What the 1994 shapes leave wrong for the end of 1967, put right from the finished 1966 map (w)."""
    from build_1914_map import add
    from build_late_1800s_maps import article, own_the_nameless, setgeom, take, tidy
    m = Map(m1967.gj)
    tanzania = 'Tanzania, United Republic of'
    islands = w.geom(tanzania).difference(m.geom(tanzania).buffer(0.05))    # Zanzibar and Pemba
    setgeom(m, tanzania, unary_union([m.geom(tanzania), *[g for g in getattr(islands, 'geoms', [islands]) if g.area > 0.01]]))
    add(m, 'Spanish Morocco', take(m, w.geom('Spanish Morocco').buffer(0.01), ['Morocco']), ES)     # Ifni, Spanish until 1969
    for old, new, power, title in [('Namibia', 'South West Africa', 'South Africa', 'South West Africa'),  # renamed 1968
                                   ('French Somaliland', AFARS, FR, AFARS),
                                   ('Belize', 'British Honduras', UK, 'British Honduras')]:                 # renamed 1973
        m.rename(old, new, power)
        article(m, new, title)
    ruled = {f['properties']['NAME']: f['properties']['SUBJECTO'] for f in w.feats if f['properties'].get('NAME')}
    for f in m.feats:                                       # Puerto Rico, Greenland, French Guiana ...
        n = f['properties'].get('NAME')
        if n and f['properties'].get('SUBJECTO') == n and ruled.get(n, n) != n:
            m.subject(ruled[n], n)
    # Taiwan is there twice, once finer and without a name; Gotland is Swedish
    own_the_nameless(m, w, {}, [(box(17.8, 56.7, 19.6, 58.2), 'Sweden')])
    tidy(m)
    return m


# Who a territory belonged to from 1976 on, where the dataset leaves it out (until: the year it became independent)
RULED_SINCE_1976 = [
    ('United States', ['American Samoa', 'Puerto Rico', 'United States Virgin Islands'], None),
    (FR, ['French Guiana', 'Guadeloupe', 'Martinique', 'Saint Barthelemy', 'Saint Martin', 'Wallis and Futuna Islands'], None),
    ('Netherlands', ['Netherlands Antilles'], None),
    ('Denmark', ['Greenland'], None),
    (UK, ['Anguilla', 'Montserrat', 'Turks and Caicos Islands'], None),
    (UK, ['Dominica'], 1978), (UK, ['Saint Lucia', 'Saint Vincent and the Grenadines'], 1979),
    (UK, ['Antigua and Barbuda'], 1981), (UK, ['Saint Kitts and Nevis'], 1983),
    ('China', ['Hong Kong'], None)]


def islands_and_rulers(m, year, w):
    """Maps from 1976 on: Zanzibar, the rulers of small territories, and islands without an owner,
    the last two taken from the finished 1967 map (w)."""
    from build_late_1800s_maps import article, own_the_nameless, setgeom
    tanzania = 'Tanzania, United Republic of'
    lost = w.geom(tanzania).difference(m.geom(tanzania).buffer(0.05))
    lost = [g for g in getattr(lost, 'geoms', [lost]) if g.area > 0.01]
    if lost:
        setgeom(m, tanzania, unary_union([m.geom(tanzania), *lost]))
    for power, names, until in RULED_SINCE_1976:
        if (until is None or year < until) and not (power == 'China' and year < 1997):
            m.subject(power, *names)
    own_the_nameless(m, w, {})
    if 1992 <= year < 2006:                                 # one state until June 2006, called Serbia and Montenegro from 2003
        name = 'Serbia and Montenegro' if year >= 2003 else 'Federal Republic of Yugoslavia'
        m.merge(name, ['Serbia', 'Montenegro'])
        article(m, name, 'Serbia and Montenegro')
    return m


AFARS = 'French Territory of the Afars and the Issas'        # French Somaliland from July 1967 to 1977


def maps_1968_1975(m1967, m1976):
    """(year, map) at the end of each year from 1968 to 1975, each made from the year before.
    Shapes that change (Bangladesh, Cyprus) come from the finished 1976 map."""
    from build_1914_map import add
    from build_late_1800s_maps import tidy
    m = Map(m1967.gj)

    def free(*names):
        m.free(*names)
        for f in m.named(*names):                           # no longer the article on the colony
            f['properties'].pop('wikipedia', None)

    free('Swaziland')
    m.rename('Spanish Guinea', 'Equatorial Guinea')
    m.rename('South West Africa', 'Namibia', 'South Africa')    # renamed by the United Nations
    yield 1968, Map(m.gj)

    m.merge('Morocco', ['Morocco', 'Spanish Morocco'])      # Ifni
    tidy(m)
    yield 1969, Map(m.gj)

    free('Tonga', 'Fiji')
    m.rename('Muscat and Oman', 'Oman')
    yield 1970, Map(m.gj)

    land = m.geom('Pakistan')
    m.drop('Pakistan')
    east = m1976.geom('Bangladesh')
    add(m, 'Bangladesh', east)
    add(m, 'Pakistan', land.difference(east.buffer(0.02)))
    free('Qatar')
    m.rename('Trucial States', 'United Arab Emirates')
    m.rename('Democratic Republic of the Congo', 'Zaire')
    tidy(m)
    yield 1971, Map(m.gj)

    m.rename('Ceylon', 'Sri Lanka')
    yield 1972, Map(m.gj)

    free('Bahamas')
    m.rename('British Honduras', 'Belize', UK)
    yield 1973, Map(m.gj)

    free('Grenada', 'Niue')
    m.rename('Portuguese Guinea', 'Guinea-Bissau')          # declared 1973, recognised by Portugal in 1974
    m.drop('Cyprus')                                        # divided since the summer of 1974
    m.feats.extend(copy.deepcopy(m1976.named('Cyprus', 'Turkish Cypriot-administered area')))
    tidy(m)
    yield 1974, Map(m.gj)

    # Timor stays Portuguese under Indonesian occupation (December), Western Sahara Spanish until February 1976
    free('Angola', 'Mozambique', 'Papua New Guinea', 'Suriname')
    m.rename('Dahomey', 'Benin')
    yield 1975, Map(m.gj)


# ---- the years between the maps above: each year in which a border, a name or a ruling power changed, made from
# the map before it. Shapes that change are taken from the finished map that follows, so nothing is drawn anew.

def bring(m, source, names, power=None, instead=()):
    """Take states over from another map, in place of the ones named in `instead`."""
    m.drop(*names, *instead)
    for n in names:
        found = copy.deepcopy(source.named(n))
        if not found:
            raise SystemExit(f'no state named {n} to take over')
        m.feats.extend(found)
    if power:
        m.subject(power, *names)


def release(m, *names):
    """Independent from now on: its own ruler, and no longer the article on the colony."""
    for n in names:
        if not m.named(n):
            raise SystemExit(f'no state named {n}')
    m.free(*names)
    for f in m.named(*names):
        f['properties'].pop('wikipedia', None)


def maps_1946_1949(m1945, m1950):
    from build_1914_map import add
    from build_late_1800s_maps import article, setgeom, tidy
    m = Map(m1945.gj)
    release(m, 'Philippines', 'Transjordan')
    yield 1946, Map(m.gj)

    bring(m, m1950, ['India', 'Pakistan'], instead=['British Raj'])
    bring(m, m1950, ['Greece'], instead=['Dodecanese Islands'])
    saar = m1950.geom('Saar Protectorate')
    setgeom(m, 'Germany (France)', m.geom('Germany (France)').difference(saar))
    bring(m, m1950, ['Saar Protectorate'])
    tidy(m)
    yield 1947, Map(m.gj)

    bring(m, m1950, ['Burma', 'Ceylon'])
    bring(m, m1950, ['Korea, Republic of', "Korea, Democratic People's Republic of"], instead=['Korea (USA)', 'Korea (USSR)'])
    # the lines of the armistice of 1949; Transjordan held the West Bank
    bring(m, m1950, ['Israel', 'Gaza Strip', 'Jordan'], instead=['Mandatory Palestine', 'Transjordan'])
    m.rename('Jordan', 'Transjordan')
    article(m, 'Transjordan', 'Emirate of Transjordan')
    tidy(m)
    yield 1948, Map(m.gj)

    m.rename('Transjordan', 'Jordan')
    article(m, 'Jordan', 'Jordan')
    bring(m, m1950, ['Canada'], instead=['Dominion of Newfoundland'])
    bring(m, m1950, ['East Germany', 'West Germany'], instead=['Germany (Soviet)', 'Germany (UK)', 'Germany (USA)', 'Germany (France)'])
    mainland = m.geom('Republic of China (1912–1949)' if m.named('Republic of China (1912–1949)') else 'Republic of China')
    bring(m, m1950, ['Taiwan'], instead=['Republic of China'])
    add(m, 'China', mainland.difference(m1950.geom('Taiwan').buffer(0.02)), None, 'China')      # Tibet until 1950
    bring(m, m1950, ['Vietnam'], instead=['Tonkin', 'Annam', 'Cochin China'])
    tidy(m)
    yield 1949, Map(m.gj)


def maps_1951_1954(m1950, m1956):
    m = Map(m1950.gj)
    bring(m, m1956, ['China'], instead=['Tibet'])
    bring(m, m1956, ['Libya'], instead=['Cyrenaica', 'Tripolitania', 'Fezzan'])
    bring(m, m1956, ['Mozambique'], instead=['Portuguese East Africa'])
    yield 1951, Map(m.gj)
    bring(m, m1956, ['Japan', 'Eritrea'])
    yield 1952, Map(m.gj)
    bring(m, m1956, ['Laos', 'Cambodia'])
    yield 1953, Map(m.gj)
    bring(m, m1956, ['North Vietnam', 'South Vietnam'], instead=['Vietnam'])
    bring(m, m1956, ['Suriname', 'Netherlands Antilles'], instead=['Dutch Guiana', 'Curaçao and Dependencies'])
    yield 1954, Map(m.gj)


def maps_1957_1959(m1956, m1960):
    from build_1914_map import add
    from build_late_1800s_maps import setgeom, tidy
    m = Map(m1956.gj)
    bring(m, m1960, ['Ghana'], instead=['Gold Coast'])
    bring(m, m1960, ['Malaya'])
    bring(m, m1960, ['West Germany'], instead=['Saar Protectorate'])
    yield 1957, Map(m.gj)

    bring(m, m1960, ['United Arab Republic'], instead=['Egypt', 'Syria'])
    west = m.geom('French West Africa').difference(m1960.geom('Guinea').buffer(0.01))
    bring(m, m1960, ['Guinea'])
    setgeom(m, 'French West Africa', west)
    tidy(m)
    yield 1958, Map(m.gj)

    # republics of the French Community; Senegal and the Sudanese Republic formed the Mali Federation
    bring(m, m1960, ['Mauritania', 'Niger', 'Upper Volta', 'Dahomey', 'Ivory Coast'], FR, ['French West Africa'])
    add(m, 'Mali Federation', m1960.geom('Senegal', 'Mali'), FR, 'Mali Federation')
    bring(m, m1960, ['Chad', 'Central African Republic', 'Congo', 'Gabon'], FR, ['French Equatorial Africa'])
    tidy(m)
    yield 1959, Map(m.gj)


def maps_1977_1981(m1976):
    m = Map(m1976.gj)
    m.rename(AFARS, 'Djibouti')
    yield 1977, Map(m.gj)
    release(m, 'Dominica')
    yield 1978, Map(m.gj)
    release(m, 'Saint Lucia', 'Saint Vincent and the Grenadines')
    yield 1979, Map(m.gj)
    m.rename('Rhodesia', 'Zimbabwe')
    yield 1980, Map(m.gj)
    release(m, 'Belize', 'Antigua and Barbuda')
    yield 1981, Map(m.gj)


def maps_1984_1991(m1983, m1992):
    from build_1914_map import add
    from build_late_1800s_maps import tidy
    m = Map(m1983.gj)
    release(m, 'Brunei')
    m.rename('Upper Volta', 'Burkina Faso')
    yield 1984, Map(m.gj)
    bring(m, m1992, ['Palestine'], instead=['Palestinian territories'])     # the name used at the UN from December 1988
    yield 1988, Map(m.gj)
    yield 1989, Map(m.gj)                                                   # Burma is Myanmar (data/corrections.json)
    release(m, 'Namibia')
    bring(m, m1992, ['Yemen'], instead=['North Yemen', 'South Yemen'])
    bring(m, m1992, ['Germany'], instead=['East Germany', 'West Germany'])
    yield 1990, Map(m.gj)
    m = Map(m1992.gj)                                       # end of 1991: no Soviet Union; Bosnia left Yugoslavia in 1992
    rest = m.geom('Federal Republic of Yugoslavia', 'Bosnia and Herzegovina')
    m.drop('Federal Republic of Yugoslavia', 'Bosnia and Herzegovina')
    add(m, 'Yugoslavia', rest)
    tidy(m)
    yield 1991, Map(m.gj)


def main():
    from build_late_1800s_maps import article
    ORIG.mkdir(exist_ok=True)
    for y in (1960, 1994, 2000, 2010, 2011):                # kept as they were before this script changed them
        if not (ORIG / f'world_{y}.geojson').exists():
            (ORIG / f'world_{y}.geojson').write_text((BORDERS / f'world_{y}.geojson').read_text(encoding='utf-8'), encoding='utf-8')
    m1945 = Map(load(ORIG / 'world_1945.geojson'))
    m1960 = Map(load(ORIG / 'world_1960.geojson'))
    m1994 = Map(load(ORIG / 'world_1994.geojson'))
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
    m.rename('Cyraneica (UK Lybia)', 'Cyrenaica', UK)       # under British and French administration until 1951
    m.rename('Tripolitana (UK Lybia)', 'Tripolitania', UK)
    m.rename('Fezzan (Frech Lybia)', 'Fezzan', FR)
    m.carve('Indonesia', timor, 'Portuguese Timor', PT)
    as_1950 = fix_1950s(m, 1950)
    tibet = Map(load(BORDERS / 'world_1945.geojson'))       # joined to China by the agreement of May 1951
    as_1950.split('China', tibet.geom('Tibet'), 'Tibet', 'China')
    bring(as_1950, tibet, ['Tibet'])
    as_1950.save(1950)

    # ---- 1956: Indochina divided, Libya, Sudan, Morocco and Tunisia independent
    m1950 = Map(m.gj)
    m.drop('Tonkin', 'Annam', 'Cochin China', 'Morocco', 'Spanish Morocco')
    for f in m1960.named('Vietnam', 'Morocco', 'Spanish Morocco'):
        m.feats.append(copy.deepcopy(f))
    m.split('Vietnam', NORTH_VIETNAM, 'North Vietnam', 'South Vietnam')
    m.free('Laos', 'Cambodia', 'Sudan', 'Tunisia', 'Morocco')
    m.merge('Libya', ['Cyrenaica', 'Tripolitania', 'Fezzan'])
    m.subject('Ethiopia', 'Eritrea')                        # federated with Ethiopia 1952
    as_1956 = fix_1950s(m, 1956)
    as_1956.save(1956)
    del m1950

    # ---- 1960: as it was that year
    m = Map(m1960.gj)
    fix_1960(m)
    m.carve('Indonesia', timor, 'Portuguese Timor', PT)
    as_1960 = late_names_1960(m)
    as_1960.save(1960)

    # ---- 1961: the union of Egypt and Syria is over
    as_1961 = map_1961(as_1960, m)
    as_1961.save(1961)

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
    for y, later in maps_1962_1966(as_1961, m):
        later.save(y)
    as_1967 = late_names_1967(m, later)
    as_1967.save(1967)

    # ---- 1976: after Bangladesh, the Gulf states, the Portuguese colonies and Vietnam's reunification
    m = Map(m1994.gj)
    common_cold_war(m, m1960)
    m.subject('South Africa', 'Namibia')
    m.rename('Zimbabwe', 'Rhodesia', UK)
    m.rename('Djibouti', AFARS, FR)                         # independent 1977
    article(m, AFARS, AFARS)
    m.subject(UK, 'Belize', 'Brunei')
    m.rename('Burkina Faso', 'Upper Volta')
    as_1976 = islands_and_rulers(m, 1976, as_1967)
    as_1976.save(1976)
    for y, between in maps_1968_1975(as_1967, as_1976):
        between.save(y)

    # ---- 1983: Zimbabwe independent; Cold War borders unchanged
    m = Map(m1994.gj)
    common_cold_war(m, m1960)
    m.subject('South Africa', 'Namibia')
    m.subject(UK, 'Brunei')                                 # January 1984
    m.rename('Burkina Faso', 'Upper Volta')                 # renamed August 1984
    as_1983 = islands_and_rulers(m, 1983, as_1967)
    as_1983.save(1983)

    # ---- 1992: Soviet Union and Yugoslavia gone; Czechoslovakia and Ethiopia still whole
    m = Map(m1994.gj)
    m.merge('Czechoslovakia', ['Czech Republic', 'Slovakia'])
    m.merge('Ethiopia', ['Ethiopia', 'Eritrea'])
    as_1992 = islands_and_rulers(m, 1992, as_1967)
    as_1992.save(1992)

    # ---- the dataset's own late maps (from their untouched copies)
    islands_and_rulers(Map(m1994.gj), 1994, as_1967).save(1994)
    # 2006 is the 2000 map with Montenegro apart (3 June 2006), 2008 the 2010 map with Kosovo (17 February 2008)
    # 1993 is the 1994 map, 1997 the same with Hong Kong returned, 1999 the 2000 map with East Timor under the UN
    for y, source in ((1993, 1994), (1997, 1994), (1999, 2000), (2000, 2000), (2003, 2000), (2006, 2000), (2008, 2010), (2010, 2010), (2011, 2011)):
        islands_and_rulers(Map(load(ORIG / f'world_{source}.geojson')), y, as_1967).save(y)

    # ---- the years between, back to 1945
    as_1945 = Map(load(BORDERS / 'world_1945.geojson'))     # corrected before by build_1945_map.py
    between = [*maps_1946_1949(as_1945, as_1950), *maps_1951_1954(as_1950, as_1956), *maps_1957_1959(as_1956, as_1960),
               *maps_1977_1981(as_1976), *maps_1984_1991(as_1983, as_1992)]
    for y, made in between:
        made.save(y)

    snaps_path = ROOT / 'data' / 'snapshots.json'
    snaps = load(snaps_path)
    have = {s['year'] for s in snaps['snapshots']}
    for y in (*[y for y, _ in between], 1950, 1956, *range(1961, 1977), 1983, 1992, 1993, 1997, 1999, 2003, 2006, 2008):
        if y not in have:
            snaps['snapshots'].append({'year': y, 'file': f'world_{y}.geojson'})
    snaps['snapshots'].sort(key=lambda s: s['year'])
    for s in snaps['snapshots']:                            # drawn like the map before it: playing says nothing
        if s['year'] in (1994, 2000, 2010):
            s['same'] = True
    snaps_path.write_text(json.dumps(snaps, ensure_ascii=False, indent=1), encoding='utf-8')
    print('maps written:', *sorted({y for y, _ in between} | {1950, 1956, 1983, 1992, 1993, 1994, 1997, 1999, 2000, 2003, 2006, 2008, 2010, 2011}
                                   | set(range(1960, 1977))))


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    main()
