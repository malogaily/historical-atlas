"""Correct the 1880 and 1900 border maps outside Africa.

    python tools/build_late_1800s_maps.py NE_COUNTRIES_50M

Run after build_africa_maps.py and build_1914_map.py: it puts the two maps together again with the first (hence the
same file from Natural Earth) and takes most lines from the corrected 1914 map. Each map stands for the end of its
year. The dataset had Kars, Baku, Yerevan and Tbilisi outside Russia, Bessarabia in Romania, Alsace-Lorraine in
France, Crete and Salonica in Bulgaria (1880), Cuba and the Philippines Spanish and Hawaii a kingdom (1900), one
"Arabia", the whole of Vietnam and Burma under one owner (1880), and colonies under later names or without a ruling
power. Drawn here by hand, roughly: Eastern Rumelia, Thessaly, Lorraine, the Ottoman coast of Hasa, Cochinchina and
Upper Burma.
"""
import json
import pathlib
import sys

from shapely import set_precision
from shapely.geometry import shape, box, Polygon
from shapely.ops import unary_union
from shapely.validation import make_valid

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from build_mid_maps import Map, load, BORDERS, ORIG, east_timor_cut  # noqa: E402
from build_africa_maps import setgeom as put, y1880, y1900  # noqa: E402
from build_1914_map import add as put_new, bessarabia, LORRAINE, BORNEO, NORTH_BORNEO, GERMAN_NEW_GUINEA  # noqa: E402
from patch_borders import polys, rounded  # noqa: E402

UK, US = 'United Kingdom of Great Britain and Ireland', 'United States of America'
RU, OT, DE, FR, AH, IT = 'Russian Empire', 'Ottoman Empire', 'Germany', 'France', 'Austria Hungary', 'Italy'
NL, ES, PT, DK, JP, SN = 'Netherlands', 'Spain', 'Portugal', 'Denmark', 'Imperial Japan', 'Sweden–Norway'

CAUCASUS = box(39, 38.2, 50.7, 44.5)
RUMELIA = Polygon([(23.6, 42.35), (24.2, 42.78), (26, 42.8), (27.2, 42.88), (28.2, 42.85), (28.4, 42.05), (27, 42.0), (26.5, 41.95),
                   (26.0, 41.8), (25.3, 41.75), (24.6, 41.85), (24.0, 42.0)])
THESSALY = box(20.15, 39.1, 23.37, 41.5)                 # Greek from 1881
CRETE = box(23.2, 34.7, 26.5, 35.8)
CYPRUS = box(32, 34.4, 34.8, 35.8)
HASA = Polygon([(46.6, 30), (47.6, 28.4), (48.4, 27), (48.9, 25.8), (49.1, 24.6), (50.8, 24.1), (52, 25), (51, 28), (49, 30)])
COCHINCHINA = Polygon([(103, 8), (104.4, 10.4), (105.6, 11.2), (106.2, 11.8), (107.0, 11.6), (107.4, 10.9), (107.9, 10.5), (108, 8)])
LOWER_BURMA = unary_union([box(90, 9, 99.5, 19.45), box(90, 9, 94.1, 21.6)])

ISLES = [(box(19, 59.5, 23.5, 60.6), 'Grand Duchy of Finland'), (box(21, 57.5, 24, 59.4), RU), (box(47, 68, 51, 70), RU),
         (box(12, 67, 24, 72), SN), (box(13.5, 44, 16, 45.6), AH)]
AFRICA_1880 = {UK: ['Basutoland', 'Cape Colony', 'Natal', 'Griqualand West', 'Lagos', 'Sierra Leone', 'Gambia'],
               FR: ['Gabon', 'Ivory Coast'], PT: ['Portuguese Guinea']}

# name in the dataset, name then, ruling power in 1880 and in 1900 (None: its own), Wikipedia article
SAME = [
    ('Belize', 'British Honduras', UK, UK, 'British Honduras'),
    ('Netherlands Antilles', 'Curaçao and Dependencies', NL, NL, 'Colony of Curaçao and Dependencies'),
    ('United States Virgin Islands', 'Danish West Indies', DK, DK, 'Danish West Indies'),
    ('Bosnia-Herzegovina', 'Bosnia-Herzegovina', AH, AH, 'Austro-Hungarian rule in Bosnia and Herzegovina'),
    ('Māori', 'New Zealand', UK, UK, 'Colony of New Zealand'),
    ('Oman', 'Muscat and Oman', None, None, 'Muscat and Oman'),
    ('Trucial Oman', 'Trucial Oman', None, UK, 'Trucial States'),
    ('Qatar', 'Qatar', OT, OT, 'Qatar'),
    ('Philippines', 'Philippines', ES, US, None),
]
RULED = {
    UK: ['Canada', 'British Guiana', 'Malaya', 'Brunei', 'Ceylon', 'Fiji', 'Hong Kong', 'Malta', 'Antigua and Barbuda', 'Anguilla',
         'Dominica', 'Montserrat', 'Saint Kitts and Nevis', 'British Raj', 'New South Wales (UK)', 'Northern Territory (UK)',
         'Queensland (UK)', 'South Australia (UK)', 'Victoria (UK)', 'Western Australia (UK)'],
    FR: ['French Guiana', 'Guadeloupe', 'Saint Martin', 'Saint Barthelemy'],
    NL: ['Dutch Guiana', 'Netherlands Indies'],
    DK: ['Greenland', 'Iceland'],
}


def solid(g):
    p = polys(g)
    return unary_union(p) if p else Polygon()


def snapped(g):
    """On the grid the files are written in, so that rounding cannot make lines cross."""
    return solid(set_precision(solid(g), 0.001))


def setgeom(m, name, geom):
    put(m, name, snapped(geom))


def add(m, name, geom, subject=None, wiki=None):
    put_new(m, name, snapped(geom), subject, wiki)


def tidy(m):
    for f in m.feats:
        g = shape(f['geometry'])
        if not g.is_valid:
            f['geometry'] = rounded(snapped(make_valid(g)))


def has(m, name):
    return bool(m.named(name))


def take(m, region, hosts, to=None):
    """Cut `region` out of the named states; crumbs left along the cut go with it. Give it to `to`, or return it."""
    got = []
    for n in hosts:
        if not has(m, n):
            continue
        g = solid(m.geom(n))
        part = solid(g.intersection(region))
        if part.area < 1e-4:
            continue
        rest, whole = [], {round(p.area, 6) for p in polys(g)}
        near = part.buffer(0.02)
        for p in polys(g.difference(part)):
            if p.area < 1e-4:
                continue
            (got if p.area < 0.06 and round(p.area, 6) not in whole and p.intersects(near) else rest).append(p)
        got.append(part)
        if rest:
            setgeom(m, n, unary_union(rest))
        else:
            m.drop(n)
    out = solid(unary_union([p.buffer(1e-4) for p in got])) if got else Polygon()
    if to and not out.is_empty:
        setgeom(m, to, unary_union([m.geom(to), out]))
    return out


def article(m, name, title):
    for f in m.named(name):
        f['properties']['wikipedia'] = 'https://en.wikipedia.org/wiki/' + title.replace(' ', '_')


def own_the_nameless(m, w, called, isles=()):
    """Small islands without an owner go to the state that holds them on the reference map."""
    for f in [f for f in m.feats if not f['properties'].get('NAME') and f.get('geometry')]:
        g = make_valid(shape(f['geometry']))
        if g.area > 5 or g.centroid.y < -20:
            continue
        host = next((n for b, n in isles if b.contains(g)), None)
        if host:
            m.feats.remove(f)
            setgeom(m, host, unary_union([m.geom(host), g]))
            continue
        near = max(w.feats, key=lambda x: make_valid(shape(x['geometry'])).intersection(g).area if x['properties'].get('NAME') else 0)
        n = near['properties'].get('NAME')
        if not n or make_valid(shape(near['geometry'])).intersection(g).area < g.area / 3:
            continue
        n = called.get(n, n)
        if has(m, n):
            m.feats.remove(f)
            setgeom(m, n, unary_union([m.geom(n), g]))


def fix(y, m, w, orig1900, burma):
    late = y == 1900
    a = w.geom
    for f in m.feats:                                        # one spelling for the power, as its own state is called
        for k in ('SUBJECTO', 'PARTOF'):
            if f['properties'].get(k) in ('United Kingdom', 'Great Britain'):
                f['properties'][k] = UK
    for n in (RU, ES, FR):
        setgeom(m, n, m.geom(n))                             # some come in two parts
    blank = [f for f in m.feats if not f['properties'].get('NAME') and f.get('geometry')]
    tasmania = next(f for f in blank if 5 < shape(f['geometry']).area < 8 and shape(f['geometry']).centroid.y < -40)
    m.feats.remove(tasmania)
    add(m, 'Tasmania (UK)', make_valid(shape(tasmania['geometry'])), UK, 'Colony of Tasmania')

    # Russia: the Caucasus with Kars, Bessarabia and Central Asia
    take(m, a(RU).intersection(CAUCASUS).buffer(0.01), ['Persia', OT], RU)
    take(m, fix.bessarabia, ['Romania'], RU)
    if late:
        take(m, box(50, 30, 80, 45), ['central Asian khanates'], RU)
    else:
        take(m, box(70, 36, 80, 45), ['central Asian khanates'], RU)
        m.rename('Bokhara Khanate', 'Turkmen tribes')
        article(m, 'Turkmen tribes', 'Turkmens')
    add(m, 'Grand Duchy of Finland', take(m, a('Grand Duchy of Finland'), [RU]), RU)

    # Europe
    take(m, LORRAINE.union(a('German Empire').intersection(box(6.8, 47.4, 8.4, 49.2))), [FR], DE)
    if late:
        take(m, RUMELIA, [OT], 'Bulgaria')
        add(m, 'Cretan State', take(m, CRETE, [OT, 'Greece']), OT)
    else:
        old = orig1900.geom
        take(m, old(OT).buffer(0.005), ['Bulgaria', 'Greece'], OT)
        add(m, 'Eastern Rumelia', take(m, RUMELIA, [OT, 'Bulgaria']), OT)
        take(m, THESSALY, ['Greece'], OT)
    add(m, 'Cyprus', take(m, CYPRUS, [OT]), UK, 'British Cyprus')

    # Arabia
    whole = ['Arabia', OT]
    aden = a('Aden Protectorate')
    add(m, 'Aden Protectorate', take(m, aden if late else aden.intersection(box(40, 10, 46.8, 20)), whole), UK)
    if not late:
        add(m, 'Hadramaut', take(m, aden, whole), None, 'Hadhramaut')
    else:
        add(m, 'Kuwait', take(m, a('Kuwait').buffer(0.01), whole), UK, 'Sheikhdom of Kuwait')
    take(m, HASA, ['Arabia'], OT)
    hail = make_valid(m.geom('Arabia')) if late else a('Hail').buffer(0.01)
    add(m, 'Hail', take(m, hail, ['Arabia']), None, 'Emirate of Jabal Shammar')
    if not late:
        m.rename('Arabia', 'Nejd')
        article(m, 'Nejd', 'Emirate of Nejd')

    # Asia
    if late:
        taiwan = next(f for f in blank if box(119, 21, 123, 26).contains(shape(f['geometry']).centroid) and shape(f['geometry']).area > 2)
        m.feats.remove(taiwan)
        setgeom(m, JP, unary_union([m.geom(JP), make_valid(shape(taiwan['geometry']))]))
        take(m, box(60, 24, 65, 31), ['India'], 'British Raj')
    else:
        m.merge('Manchu Empire', ['Manchu Empire', 'Taiwan'])
        add(m, 'Cochin China', take(m, COCHINCHINA, ['Annam']), FR, 'French Cochinchina')
        m.rename('French Indochina', 'Cambodia', FR)
        article(m, 'Cambodia', 'French protectorate of Cambodia')
        add(m, 'Burma', take(m, burma.difference(LOWER_BURMA), ['British Raj']), None, 'Konbaung dynasty')
    borneo = take(m, BORNEO, ['Malaya'])
    add(m, 'North Borneo', borneo.intersection(NORTH_BORNEO), UK)
    add(m, 'Sarawak', borneo.difference(NORTH_BORNEO), UK if late else None, 'Raj of Sarawak')
    add(m, 'Portuguese Timor', take(m, east_timor_cut(), ['Netherlands Indies']), PT)

    # the Pacific
    if late:
        guinea = m.geom('Papua New Guinea')
        m.drop('Papua New Guinea')
        add(m, 'German New Guinea', guinea.intersection(GERMAN_NEW_GUINEA), DE)
        add(m, 'British New Guinea', guinea.difference(GERMAN_NEW_GUINEA), UK, 'Territory of Papua')
        m.merge(US, [US, 'Kingdom of Hawaii'])
        m.rename('Samoa', 'German Samoa', DE)
        article(m, 'German Samoa', 'German Samoa')
        m.subject(US, 'American Samoa')
        m.subject(UK, 'Tonga', 'Niue')
        m.subject(FR, 'Wallis and Futuna Islands')
    else:
        m.rename('Papua New Guinea', 'Papuans')
        article(m, 'Papuans', 'Indigenous people of New Guinea')
        m.merge('Samoa', ['Samoa', 'American Samoa'])
        m.rename('Polynesians', 'Rapa Nui')

    # the Americas
    for n in ('Cuba', 'Puerto Rico'):
        add(m, n, take(m, a(n).buffer(0.3), [ES]), US if late else ES,
            'United States Military Government in Cuba' if late and n == 'Cuba' else 'Captaincy General of Cuba' if n == 'Cuba' else None)
    add(m, 'Martinique', take(m, box(-62, 14, -60, 15.2), [FR]), FR)
    add(m, 'Newfoundland Colony', take(m, a('Dominion of Newfoundland').buffer(0.01), ['Canada']), UK)
    if not late:
        m.rename('Kingdom of Brazil', 'Empire of Brazil')
        m.free('Empire of Brazil')
        article(m, 'Empire of Brazil', 'Empire of Brazil')
        m.rename('Algeria (FR)', 'Algeria', FR)
        for power, names in AFRICA_1880.items():
            m.subject(power, *names)
        m.free('Mapuche')

    for old, new, early, then, title in SAME:
        if not has(m, old):
            raise SystemExit(f'{y}: no state named {old}')
        power = then if late else early
        m.rename(old, new, power)
        if not power:
            m.free(new)
        if title:
            article(m, new, title)
    for power, names in RULED.items():
        missing = [n for n in names if not has(m, n)]
        if missing:
            raise SystemExit(f'{y}: no state named {missing}')
        m.subject(power, *names)
    own_the_nameless(m, w, {'German Empire': DE, 'Austro-Hungarian Empire': AH, 'Kingdom of Italy': OT, 'Empire of Japan': JP,
                            'Sweden': SN, 'Norway': SN, 'United States': US}, ISLES)
    tidy(m)
    return m


def main(ne_path):
    ne = {f['properties']['ADMIN']: f['geometry'] for f in load(ne_path)['features']}
    src = {y: load(ORIG / f'world_{y}.geojson') for y in (1880, 1900, 1945)}
    w = Map(load(BORDERS / 'world_1914.geojson'))
    later = Map(src[1945])
    fix.bessarabia = bessarabia(later)
    made = {1880: y1880(src[1880], ne, Map(src[1900])), 1900: y1900(src[1900], ne)}
    for y, m in made.items():
        m = fix(y, m, w, Map(src[1900]), later.geom('Burma'))
        (BORDERS / f'world_{y}.geojson').write_text(json.dumps(m.gj, ensure_ascii=False, separators=(',', ':')), encoding='utf-8', newline='')
        print(y, len(m.feats), 'areas')


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    main(sys.argv[1])
