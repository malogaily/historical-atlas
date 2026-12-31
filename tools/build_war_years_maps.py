"""The border maps between 1914 and 1945 that historical-basemaps does not have, and corrections to 1914, 1920, 1930 and 1938.

    python tools/build_war_years_maps.py

Each map stands for the end of its year and is made from the map before it. Shapes come from the finished maps of
1914, 1920, 1930, 1938, 1945 and the 1990s. The lines of the partitions of Poland (1939) and Yugoslavia (1941), of
Northern Transylvania, Jehol and the German civil administrations in the east are drawn roughly by hand.

What is shown: states, annexations, partitions and civil administrations set up by a ruling power. Countries under
military occupation (Belgium in 1914-18; Norway, France, Greece, the Philippines and others in 1940-45) keep their
own borders and names; build_wartime.py hatches them. Germany's colonies stay German until the Treaty of Versailles took effect in January 1920.

Run it after build_1914_map.py, build_1920_map.py, build_1930s_maps.py and build_1945_map.py, and before
build_mid_maps.py. Running it again gives the same files.
"""
import copy
import json
import pathlib
import sys

from shapely.geometry import Point, Polygon, box, shape
from shapely.ops import unary_union
from shapely.validation import make_valid

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from build_mid_maps import Map, load, BORDERS, ROOT, release, rounded  # noqa: E402
from build_africa_maps import settle  # noqa: E402
from build_late_1800s_maps import add, article, has, setgeom, solid, take, tidy  # noqa: E402

GBI, UK, RSFSR = 'United Kingdom of Great Britain and Ireland', 'United Kingdom', 'Russian SFSR'
SCS, AH = 'Kingdom of Serbs, Croats and Slovenes', 'Austro-Hungarian Empire'
P = Polygon
UPPER_SILESIA = box(18, 49.8, 19.6, 50.95)
BURGENLAND = P([(15.98, 46.85), (16.5, 47.0), (16.45, 47.4), (16.75, 47.6), (17.2, 47.7), (17.15, 48.02), (16.9, 48.1),
                (16.5, 47.98), (16.2, 47.7), (16.2, 47.4), (16.05, 47.2)])
FIUME = box(14.3, 45.3, 14.56, 45.5)
CORSICA = box(8.4, 41.3, 9.7, 43.1)
ZARA = box(15.1, 43.95, 15.45, 44.25)
JEHOL = P([(119.9, 39.95), (119.2, 40.3), (118.3, 40.45), (117.5, 40.65), (116.9, 40.75), (116.6, 41.1), (116.4, 41.7),
           (117.0, 42.3), (117.2, 42.9), (118.2, 43.6), (119.3, 43.9), (120.2, 44.2), (123, 45), (123, 40)])
VILNIUS_1939 = P([(24.2, 54.0), (25.3, 54.15), (25.75, 54.2), (25.8, 54.7), (25.6, 54.98), (24.9, 55.05), (24.3, 54.6)])
BIALYSTOK = P([(21.55, 53.6), (21.9, 53.1), (21.9, 52.75), (22.5, 52.6), (23.2, 52.3), (23.7, 52.05), (24.6, 52.6),
               (24.6, 53.95), (22.9, 53.95), (22.6, 53.8), (22.2, 53.65)])
GENERAL_GOVERNMENT = P([(19.6, 49.2), (19.6, 50.0), (19.4, 50.4), (18.95, 50.75), (19.0, 51.2), (19.9, 51.6), (20.0, 52.0),
                        (20.0, 52.4), (20.9, 52.5), (21.4, 52.7), (22.4, 52.8), (24.5, 52.3), (24.5, 49), (21, 49)])
NORTH_TRANSYLVANIA = P([(21.4, 46.95), (22.0, 46.9), (22.7, 46.7), (23.6, 46.65), (24.1, 46.75), (24.5, 46.35), (25.0, 46.25),
                        (25.2, 46.0), (25.6, 45.75), (26.0, 45.6), (26.6, 45.8), (26.6, 48.4), (22, 48.4)])
OSTLAND_BELARUS = P([(23.9, 54.2), (24.3, 53.3), (25.5, 52.6), (28.5, 52.6), (29.0, 53.5), (29.0, 54.6), (28.5, 55.4), (28.2, 56.3),
                     (26.5, 56.0), (25.5, 55.0)])
RK_UKRAINE = P([(23.3, 51.5), (23.3, 52.5), (24.3, 53.0), (25.5, 52.6), (29.5, 52.4), (30.8, 52.0), (32, 51.9), (33.5, 50.9),
                (34.5, 50.3), (35.2, 49), (35.9, 48.2), (36, 47), (35, 46.25), (33.3, 46.1), (31.9, 46.4), (31.9, 47), (30.9, 47.8),
                (29.2, 48.3), (27.8, 48.6), (26.4, 48.9), (26.2, 50.0), (25.2, 50.2), (24.1, 50.6)])
RK_UKRAINE_1943 = P([(23, 53.1), (29.5, 52.5), (30, 50.3), (31.5, 49), (33.5, 48), (34.4, 47), (33, 46), (23, 46)])
TRANSNISTRIA = P([(27.5, 48.65), (27.8, 48.6), (29.2, 48.3), (30.9, 47.8), (31.9, 47), (31.9, 46.4), (30.7, 46), (29.7, 46.0),
                  (29.0, 46.6), (28.5, 47.9)])
EAST_OF_VISTULA = P([(21.0, 52.7), (21.1, 52.2), (21.5, 51.6), (21.8, 51.1), (21.8, 50.6), (21.2, 50.2), (21.2, 49.1), (25, 49),
                     (25, 54), (22.9, 53.95), (21.6, 53.5), (21.8, 53.2)])
DALMATIA = P([(14.7, 44.25), (15.6, 44.3), (16.2, 43.95), (16.65, 43.5), (16.4, 42.9), (15.0, 43.0)])
SREM = P([(18.95, 45.3), (19.4, 45.2), (20.4, 44.95), (20.35, 44.8), (19.5, 44.85), (18.95, 44.8)])
BACKA = P([(18.7, 45.95), (20.1, 46.25), (20.15, 45.9), (20.1, 45.5), (20.3, 45.2), (19.4, 45.2), (18.9, 45.45)])
HUNGARIAN_WEST = unary_union([box(16.2, 46.35, 17.0, 46.6), box(18.4, 45.55, 18.95, 46.05), box(16.0, 46.55, 16.7, 46.95)])
THRACE = P([(23.3, 41.5), (23.6, 41.05), (23.9, 40.72), (24.5, 40.5), (26.0, 40.7), (26.15, 41.2), (26.7, 41.4), (26.5, 41.85), (23.3, 41.8)])


def give(m, to, region, power=None, title=None, hosts=None):
    """Land inside `region`, whoever holds it (or only the named hosts), goes to `to`, new or already there."""
    names = hosts or sorted({f['properties'].get('NAME') for f in m.feats if f['properties'].get('NAME') and f.get('geometry')
                             and f['properties']['NAME'] != to and make_valid(shape(f['geometry'])).intersects(region)})
    piece = take(m, region, names)
    if piece.is_empty:
        raise SystemExit(f'nothing to give to {to}')
    if has(m, to):
        setgeom(m, to, unary_union([m.geom(to), piece]))
    else:
        add(m, to, piece, power, title or to)


def overlay(m, shapes):
    """Set several neighbours to exact shapes at once; {name: geometry} or {name: (geometry, power, article)}."""
    shapes = {n: v if isinstance(v, tuple) else (v, None, None) for n, v in shapes.items()}
    before = unary_union([make_valid(shape(f['geometry'])) for f in m.feats if f.get('geometry')])
    whole = unary_union([g for g, _, _ in shapes.values()])
    kept = {n: copy.deepcopy(m.named(n)[0]['properties']) for n in shapes if has(m, n)}
    m.drop(*shapes)
    for n in sorted({f['properties'].get('NAME') for f in m.feats if f['properties'].get('NAME') and f.get('geometry')
                     and make_valid(shape(f['geometry'])).intersects(whole)}):
        rest = solid(m.geom(n).difference(whole))
        if rest.area > 1e-4:
            setgeom(m, n, rest)
        else:
            m.drop(n)
    for n, (g, power, title) in shapes.items():
        add(m, n, g, power, title or n)
        if n in kept and not title and not power:
            m.feats[-1]['properties'] = kept[n]
    held = unary_union([make_valid(shape(f['geometry'])) for f in m.feats if f.get('geometry')])
    settle(m, before.difference(held))


def new_ruler(m, old, new):
    for f in m.feats:
        for k in ('SUBJECTO', 'PARTOF'):
            if f['properties'].get(k) == old:
                f['properties'][k] = new


def rename(m, old, new, title=None):
    """A state changes its name; what it ruled follows it."""
    power = m.named(old)[0]['properties'].get('SUBJECTO')
    m.rename(old, new, None if power == old else power)
    if power == old:
        m.free(new)
    new_ruler(m, old, new)
    article(m, new, title or new)


def saved(year):
    return Map(load(BORDERS / f'world_{year}.geojson'))


def settled(*maps):
    """The base maps as they will be in the files, so that a second run starts from the same lines."""
    for m in maps:
        m.missing_isles()
        for f in m.feats:
            if f.get('geometry'):
                g = shape(f['geometry'])
                while True:                                 # rounding can cross two lines once more
                    g = shape(rounded(solid(make_valid(g)) if not g.is_valid else g))
                    if g.is_valid:
                        break
                f['geometry'] = rounded(g.normalize())


def at(m, x, y):
    return next((f['properties'].get('NAME') for f in m.feats if f.get('geometry')
                 and make_valid(shape(f['geometry'])).contains(Point(x, y))), None)


def correct_1920(m, m14, m30, m38):
    """Germany and its neighbours in the lines of 1930, less what was settled only in 1921-24."""
    if has(m, 'Republic of Central Lithuania'):
        return m
    g = m30.geom
    vilnius = solid(g('Poland').intersection(m.geom('Lithuania')))
    silesia = solid(g('Poland').intersection(m14.geom('German Empire')).intersection(UPPER_SILESIA))
    memel = solid(g('Lithuania').intersection(m14.geom('German Empire')))
    burgenland = solid(g('Austria').intersection(BURGENLAND))
    overlay(m, {
        'Germany': unary_union([g('Germany'), silesia]), 'Poland': g('Poland').difference(unary_union([silesia, vilnius])),
        'Republic of Central Lithuania': (vilnius, None, 'Republic of Central Lithuania'),
        'Memel Territory': (memel, 'France', 'Klaipėda Region'), 'Lithuania': g('Lithuania').difference(memel),
        'Danzig': (g('Danzig'), None, 'Free City of Danzig'),
        'Territory of the Saar Basin': (g('Territory of the Saar Basin'), None, 'Territory of the Saar Basin'),
        'Estonia': g('Estonia'), 'Czechoslovakia': g('Czechoslovakia'), 'Romania': g('Romania'),
        'Austria': g('Austria').difference(burgenland), 'Hungary': unary_union([g('Hungary'), burgenland])})
    give(m, 'Free State of Fiume', FIUME, hosts=['Italy'])
    give(m, 'Italy', m38.geom('Italy').intersection(ZARA), hosts=[SCS])
    tidy(m)
    return m


def correct_1938(m, m30):
    if at(m, 118, 41) == 'Manchukuo':
        return m
    g, was = m30.geom, m.geom
    czech = g('Czechoslovakia')
    lost = {n: solid(czech.intersection(was(n)).buffer(-0.01).buffer(0.01)) for n in ('Germany', 'Hungary', 'Poland')}
    overlay(m, {
        'Germany': unary_union([g('Germany', 'Austria', 'Territory of the Saar Basin'), lost['Germany'],
                                was('Germany').intersection(box(12.5, 54.2, 14.4, 54.8))]).buffer(0.03).buffer(-0.03)
        .difference(unary_union([g('Poland', 'Lithuania', 'Danzig'), lost['Poland'], lost['Hungary'], czech.difference(lost['Germany'])])),
        'Poland': unary_union([g('Poland'), lost['Poland']]), 'Hungary': unary_union([g('Hungary'), lost['Hungary']]),
        'Czechoslovakia': czech.difference(unary_union(list(lost.values()))),
        'Lithuania': g('Lithuania'), 'Estonia': g('Estonia').union(was('Estonia').intersection(box(21.5, 57.8, 23.6, 59.3))),
        'Romania': g('Romania'), 'Danzig': g('Danzig')})
    give(m, 'Manchukuo', JEHOL, hosts=['Republic of China'])
    tidy(m)
    return m


def alsace(m30, m14):
    """Alsace and Lorraine, German from 1871 to 1918 and again from 1940 to 1944."""
    return solid(m30.geom('France').intersection(m14.geom('German Empire')))


def maps_1916_1919(m14, m20, m30, m45):
    m, g20 = Map(m14.gj), m20.geom
    give(m, 'Anglo-Egyptian Sudan', m.geom('Darfur'), hosts=['Darfur'])
    give(m, 'Hejaz', g20('Hejaz'), title='Kingdom of Hejaz', hosts=['Ottoman Empire'])
    m.subject(GBI, 'Qatar', 'Kuwait')                   # protectorates of 1916 and November 1914; the 1914 map stands for July
    tidy(m)
    yield 1916, Map(m.gj)

    rename(m, 'Danish West Indies', 'United States Virgin Islands')
    m.subject('United States', 'United States Virgin Islands')
    rename(m, 'Grand Duchy of Finland', 'Finland')
    m.free('Finland')
    rename(m, 'Russian Empire', RSFSR, 'Russian Soviet Federative Socialist Republic')
    yield 1917, Map(m.gj)

    # the end of 1918: the empires are gone; most lines are those the peace treaties drew
    empire, austria_hungary, russia = m14.geom('German Empire'), m14.geom(AH), m14.geom('Russian Empire')
    kars = solid(g20('Ottoman Empire').intersection(russia))
    poland = g20('Poland').union(g20('Republic of Central Lithuania'))
    core = solid(poland.intersection(m45.geom('Poland')).difference(empire))
    galicia = solid(poland.intersection(austria_hungary).difference(core))
    east = solid(poland.intersection(russia).difference(core))
    volhynia = solid(east.intersection(box(20, 48, 30, 51.9)))
    rename(m, 'Kingdom of Italy', 'Italy', 'Kingdom of Italy')
    rename(m, 'German Empire', 'Germany')
    give(m, 'France', alsace(m30, m14), hosts=['Germany'])
    m.free('Iceland')
    article(m, 'Iceland', 'Kingdom of Iceland')
    give(m, SCS, m.geom('Serbia', 'Montenegro'), title='Kingdom of Yugoslavia', hosts=['Serbia', 'Montenegro'])
    for n in (SCS, 'Italy', 'Romania', 'Czechoslovakia', 'Hungary', 'Austria'):
        give(m, n, g20(n).union(FIUME) if n == 'Italy' else g20(n), hosts=[AH])
    give(m, 'Poland', core, hosts=[AH, RSFSR])
    give(m, "West Ukrainian People's Republic", galicia, hosts=[AH])
    if has(m, AH):
        rest = m.geom(AH)
        m.drop(AH)
        settle(m, rest)
    give(m, 'Romania', g20('Romania'), hosts=[RSFSR])
    give(m, "Ukrainian People's Republic", unary_union([g20('Ukrainian SSR'), volhynia]), hosts=[RSFSR])
    for n in ('Estonia', 'Latvia'):
        give(m, n, g20(n), hosts=[RSFSR])
    give(m, 'Lithuania', g20('Lithuania', 'Republic of Central Lithuania'), hosts=[RSFSR])
    give(m, 'Georgia', g20('Georgia'), title='Democratic Republic of Georgia', hosts=[RSFSR])
    give(m, 'Republic of Armenia', g20('Armenian SSR'), title='First Republic of Armenia', hosts=[RSFSR])
    give(m, 'Azerbaijan Democratic Republic', g20('Azerbaijan SSR'), hosts=[RSFSR])
    give(m, 'Ottoman Empire', kars, hosts=[RSFSR])
    give(m, 'Kingdom of Yemen', g20('Kingdom of Yemen'), title='Kingdom of Yemen', hosts=['Ottoman Empire'])
    give(m, 'Emirate of Asir', g20('Emirate of Asir'), hosts=['Ottoman Empire'])
    tidy(m)
    yield 1918, Map(m.gj)

    # 1919: Greater Poland and Galicia Polish; Soviet power in Ukraine; Kars Armenian; Treaty of Neuilly
    give(m, 'Poland', unary_union([galicia, east, solid(poland.intersection(empire)).intersection(box(14, 50.95, 18.95, 53.25))]),
         hosts=["West Ukrainian People's Republic", "Ukrainian People's Republic", RSFSR, 'Germany'])
    rename(m, "Ukrainian People's Republic", 'Ukrainian SSR', 'Ukrainian Soviet Socialist Republic')
    give(m, 'Republic of Armenia', kars, hosts=['Ottoman Empire'])
    give(m, SCS, solid(g20(SCS).intersection(m14.geom('Bulgaria')).buffer(0.001)), hosts=['Bulgaria'])
    tidy(m)
    yield 1919, Map(m.gj)


def maps_1921_1929(m20, m30):
    m, g30 = Map(m20.gj), m30.geom
    rename(m, 'Georgia', 'Georgian SSR', 'Georgian Soviet Socialist Republic')
    give(m, 'Austria', g30('Austria'), hosts=['Hungary'])
    give(m, 'Emirate of Nejd and Hasa', m.geom('Hail'), hosts=['Hail'])
    tidy(m)
    yield 1921, Map(m.gj)

    m.merge('USSR', [RSFSR, 'Far Eastern Republic', 'Byelorussian SSR', 'Ukrainian SSR', 'Georgian SSR', 'Armenian SSR', 'Azerbaijan SSR'])
    article(m, 'USSR', 'Soviet Union')
    release(m, 'Egypt')
    article(m, 'Egypt', 'Kingdom of Egypt')
    give(m, 'Irish Free State', g30('Irish Free State'), hosts=[GBI])
    rename(m, GBI, UK)
    give(m, 'Poland', g30('Poland'), hosts=['Germany', 'Republic of Central Lithuania'])
    m.drop('Republic of Central Lithuania')
    rename(m, 'Ottoman Empire', 'Turkey')
    give(m, 'Turkey', g30('Turkey'), hosts=['Greece'])
    desert = [f for f in m.feats if not f['properties'].get('NAME') and f.get('geometry') and box(30, 20, 55, 40).contains(shape(f['geometry']))]
    land = unary_union([make_valid(shape(f['geometry'])) for f in desert])          # Jawf, taken by Nejd
    m.feats[:] = [f for f in m.feats if f not in desert]
    setgeom(m, 'Emirate of Nejd and Hasa', unary_union([m.geom('Emirate of Nejd and Hasa'), land]))
    tidy(m)
    yield 1922, Map(m.gj)

    give(m, 'Lithuania', m.geom('Memel Territory'), hosts=['Memel Territory'])
    yield 1923, Map(m.gj)
    give(m, 'Italy', m.geom('Free State of Fiume'), hosts=['Free State of Fiume'])
    yield 1924, Map(m.gj)
    give(m, 'Italian Somaliland', g30('Italian Somaliland'), hosts=['Kenya'])       # Jubaland
    yield 1925, Map(m.gj)

    arabia = 'Kingdom of Hejaz and Nejd'
    m.merge(arabia, ['Emirate of Nejd and Hasa', 'Hejaz', 'Emirate of Asir'])
    article(m, arabia, arabia)
    overlay(m, {arabia: g30(arabia), **{n: g30(n) for n in ('Kingdom of Yemen', 'Transjordan', 'Syria and Lebanon')}})
    m.free('Canada', 'Australia', 'New Zealand', 'Union of South Africa')           # the Balfour Declaration
    tidy(m)
    yield 1926, Map(m.gj)

    rename(m, SCS, 'Yugoslavia', 'Kingdom of Yugoslavia')
    overlay(m, {n: g30(n) for n in ('Chile', 'Peru')})                              # Tacna
    tidy(m)
    yield 1929, Map(m.gj)


def maps_1932_1937(m30, m38):
    m, g38 = Map(m30.gj), m38.geom
    rename(m, 'Mandatory Iraq', 'Kingdom of Iraq')
    m.free('Kingdom of Iraq')
    rename(m, 'Kingdom of Hejaz and Nejd', 'Saudi Arabia')
    give(m, 'Manchukuo', g38('Manchukuo').difference(JEHOL.intersection(m30.geom('Republic of China')).difference(manchuria(m38))),
         'Empire of Japan', hosts=['Republic of China'])
    tidy(m)
    yield 1932, Map(m.gj)
    give(m, 'Manchukuo', g38('Manchukuo'), hosts=['Republic of China'])             # Jehol
    tidy(m)
    yield 1933, Map(m.gj)
    give(m, 'Germany', m.geom('Territory of the Saar Basin'), hosts=['Territory of the Saar Basin'])
    rename(m, 'Persia', 'Iran', 'Pahlavi Iran')
    yield 1935, Map(m.gj)
    m.merge('Italian East Africa', ['Ethiopia', 'Eritrea', 'Italian Somaliland'], 'Italy')
    article(m, 'Italian East Africa', 'Italian East Africa')
    yield 1936, Map(m.gj)
    give(m, 'Burma', g38('Burma'), UK, 'British rule in Burma', hosts=['British Raj'])
    rename(m, 'Irish Free State', 'Ireland')
    tidy(m)
    yield 1937, Map(m.gj)


def manchuria(m38):
    """Manchukuo without Jehol."""
    return m38.geom('Manchukuo').difference(P([(119.9, 39.95), (120.6, 40.6), (120.6, 42.2), (121.6, 42.6), (121.6, 43.4), (120.2, 44.2), *JEHOL.exterior.coords[1:10]]).buffer(0))


def maps_1939_1944(m14, m30, m38, m45, late):
    m, g38, g45 = Map(m38.gj), m38.geom, m45.geom
    poland, czech, lorraine = g38('Poland'), g38('Czechoslovakia'), alsace(m30, m14)
    slovak, bohemia = late(1994, 'Slovakia'), late(1994, 'Czech Republic')
    pick = lambda g, by: solid(g.intersection(by))

    # 1939
    give(m, 'Slovak Republic', pick(czech, slovak), title='Slovak Republic (1939–1945)', hosts=['Czechoslovakia'])
    give(m, 'Protectorate of Bohemia and Moravia', pick(czech, bohemia), 'Germany', hosts=['Czechoslovakia'])
    give(m, 'Hungary', pick(m.geom('Czechoslovakia'), box(21.9, 47.5, 25, 49.5)), hosts=['Czechoslovakia'])     # Ruthenia
    if has(m, 'Czechoslovakia'):
        rest = m.geom('Czechoslovakia')
        m.drop('Czechoslovakia')
        settle(m, rest)
    memel = pick(g38('Lithuania'), m14.geom('German Empire'))
    give(m, 'Germany', memel, hosts=['Lithuania'])
    give(m, 'Germany', m.geom('Danzig'), hosts=['Danzig'])
    soviet = solid(poland.difference(g45('Poland')).union(pick(poland, BIALYSTOK)).difference(box(10, 40, 20.5, 56)))
    vilnius = pick(poland, VILNIUS_1939)
    give(m, 'Lithuania', vilnius, hosts=['Poland'])
    give(m, 'USSR', soviet, hosts=['Poland'])
    give(m, 'General Government', GENERAL_GOVERNMENT, 'Germany', hosts=['Poland'])
    give(m, 'Germany', m.geom('Poland'), hosts=['Poland'])
    m.subject('Italy', 'Albania')
    article(m, 'Albania', 'Italian protectorate of Albania (1939–1943)')
    rename(m, 'Siam', 'Thailand')
    give(m, 'Turkey', m.geom('Hatay State'), hosts=['Hatay State'])
    tidy(m)
    yield 1939, Map(m.gj)

    # 1940
    karelia = pick(g38('Finland'), g45('USSR')).intersection(box(20, 59, 35, 68.3))
    petsamo = pick(g38('Finland'), g45('USSR')).difference(box(20, 59, 35, 68.3))
    bessarabia = pick(g38('Romania'), g45('USSR'))
    transylvania = pick(g38('Romania').difference(m14.geom('Romania')).difference(bessarabia), NORTH_TRANSYLVANIA)
    baltic = {n: m.geom(n) for n in ('Estonia', 'Latvia', 'Lithuania')}
    give(m, 'USSR', karelia, hosts=['Finland'])
    give(m, 'USSR', bessarabia, hosts=['Romania'])
    give(m, 'USSR', unary_union(list(baltic.values())), hosts=list(baltic))
    give(m, 'Bulgaria', g45('Bulgaria'), hosts=['Romania'])
    give(m, 'Hungary', transylvania, hosts=['Romania'])
    give(m, 'Germany', lorraine, hosts=['France'])
    tidy(m)
    yield 1940, Map(m.gj)

    # 1941: the German civil administrations in the Soviet west; Yugoslavia divided; Ethiopia free again
    galicia = pick(poland, m14.geom(AH)).difference(g45('Poland'))
    give(m, 'General Government', solid(galicia), hosts=['USSR'])
    give(m, 'Germany', pick(poland, BIALYSTOK), hosts=['USSR'])
    give(m, 'Romania', bessarabia, hosts=['USSR'])
    give(m, 'Finland', karelia, hosts=['USSR'])
    give(m, 'Transnistria Governorate', TRANSNISTRIA, 'Romania', hosts=['USSR'])
    give(m, 'Reichskommissariat Ostland', unary_union([*baltic.values(), OSTLAND_BELARUS]), 'Germany', hosts=['USSR'])
    give(m, 'Reichskommissariat Ukraine', RK_UKRAINE, 'Germany', hosts=['USSR'])

    y = 'Yugoslavia'
    west = pick(late(1992, 'Slovenia').buffer(0.03), m.geom(y))
    give(m, 'Hungary', unary_union([HUNGARIAN_WEST, BACKA]), hosts=[y])
    give(m, 'Italy', unary_union([DALMATIA, pick(west, box(13, 45, 15.4, 46.1))]), hosts=[y])
    give(m, 'Germany', west, hosts=[y])
    give(m, 'Albania', unary_union([late(2011, 'Kosovo'), pick(late(1992, 'Macedonia'), box(20, 40, 21.0, 43))]), hosts=[y])
    give(m, 'Bulgaria', late(1992, 'Macedonia').buffer(0.02), hosts=[y])
    give(m, 'Independent State of Croatia', unary_union([late(1992, 'Croatia', 'Bosnia and Herzegovina'), SREM]), hosts=[y])
    give(m, 'Montenegro', late(2011, 'Montenegro'), 'Italy', 'Italian governorate of Montenegro', hosts=[y])
    rename(m, y, 'Serbia', 'Territory of the Military Commander in Serbia')
    m.subject('Germany', 'Serbia')
    give(m, 'Bulgaria', THRACE, hosts=['Greece'])

    for n, title in (('Ethiopia', 'Ethiopian Empire'), ('Eritrea', 'British Military Administration in Eritrea'),
                     ('Italian Somaliland', 'British Military Administration (Somaliland)')):
        give(m, n, g45(n), None if n == 'Ethiopia' else UK, title, hosts=['Italian East Africa'])
    rest = m.geom('Italian East Africa') if has(m, 'Italian East Africa') else None
    m.drop('Italian East Africa')
    if rest is not None:
        settle(m, rest)
    tidy(m)
    yield 1941, Map(m.gj)

    give(m, 'Germany', m.geom('Luxembourg'), hosts=['Luxembourg'])
    yield 1942, Map(m.gj)

    # 1943: Italy left the war
    for n in ('Cyrenaica', 'Tripolitania', 'Fezzan'):
        f = m45.named(n)[0]['properties']
        give(m, n, g45(n), f['SUBJECTO'], f['wikipedia'].split('/wiki/')[1], hosts=['Libya'])
    if has(m, 'Libya'):
        rest = m.geom('Libya')
        m.drop('Libya')
        settle(m, rest)
    give(m, 'Lebanon', g45('Lebanon'), hosts=['Syria and Lebanon'])
    rename(m, 'Syria and Lebanon', 'Syria', 'Mandate for Syria and the Lebanon')
    m.subject('France', 'Syria')
    release(m, 'Albania')
    article(m, 'Albania', 'German occupation of Albania')
    m.subject('Germany', 'Montenegro')
    article(m, 'Montenegro', 'German-occupied territory of Montenegro')
    give(m, 'Independent State of Croatia', DALMATIA, hosts=['Italy'])
    give(m, 'USSR', solid(m.geom('Reichskommissariat Ukraine').difference(RK_UKRAINE_1943)), hosts=['Reichskommissariat Ukraine'])
    tidy(m)
    yield 1943, Map(m.gj)

    # 1944: the Red Army in the east and the Balkans, the Allies in France
    bialystok = pick(poland, BIALYSTOK)
    give(m, 'USSR', m.geom('Reichskommissariat Ostland', 'Reichskommissariat Ukraine', 'Transnistria Governorate'),
         hosts=['Reichskommissariat Ostland', 'Reichskommissariat Ukraine', 'Transnistria Governorate'])
    give(m, 'USSR', unary_union([bessarabia]), hosts=['Romania'])
    give(m, 'USSR', unary_union([karelia, petsamo]), hosts=['Finland'])
    give(m, 'USSR', pick(unary_union([galicia, bialystok]), g45('USSR')), hosts=['General Government', 'Germany'])
    give(m, 'USSR', pick(czech, g45('USSR')), hosts=['Hungary'])
    give(m, 'Romania', transylvania, hosts=['Hungary'])
    give(m, 'Poland', pick(unary_union([m.geom('General Government'), bialystok]), EAST_OF_VISTULA), hosts=['General Government', 'Germany'])
    article(m, 'Poland', 'Polish Committee of National Liberation')
    give(m, 'France', lorraine, hosts=['Germany'])
    give(m, 'Luxembourg', g38('Luxembourg'), hosts=['Germany'])
    give(m, 'Greece', THRACE, hosts=['Bulgaria'])
    whole = g38(y)
    give(m, y, pick(whole, unary_union([m.geom('Serbia', 'Montenegro'), late(1992, 'Macedonia').buffer(0.02), late(2011, 'Kosovo'), BACKA])),
         title='Democratic Federal Yugoslavia', hosts=['Serbia', 'Montenegro', 'Bulgaria', 'Albania', 'Hungary'])
    article(m, 'Albania', 'Democratic Government of Albania')
    tidy(m)
    yield 1944, Map(m.gj)


def main():
    m14, m30, m45 = saved(1914), saved(1930), saved(1945)
    late_maps = {y: saved(y) for y in (1992, 1994, 2011)}
    if at(m14, 9.1, 42.2) != 'France':
        give(m14, 'France', CORSICA, hosts=['Kingdom of Italy'])
    dobruja = solid(m14.geom('Bulgaria').intersection(m30.geom('Romania')))
    if dobruja.area > 0.3:                                          # Romanian from the Treaty of Bucharest of 1913
        give(m14, 'Romania', dobruja, hosts=['Bulgaria'])
    m38 = correct_1938(saved(1938), m30)
    if at(m30, 15.3, 44.1) == 'Yugoslavia':
        give(m30, 'Italy', m38.geom('Italy').intersection(ZARA), hosts=['Yugoslavia'])
    setgeom(m14, 'Emirate of Nejd and Hasa', m14.geom('Emirate of Nejd and Hasa').difference(m14.geom('Hail')))
    settled(m14, m30, m38, m45)
    m20 = correct_1920(saved(1920), m14, m30, m38)
    settled(m20)
    made = [(1914, m14), (1920, m20), (1930, m30), (1938, m38), (1945, m45), *maps_1916_1919(m14, m20, m30, m45), *maps_1921_1929(m20, m30),
            *maps_1932_1937(m30, m38), *maps_1939_1944(m14, m30, m38, m45, lambda y, *n: late_maps[y].geom(*n))]
    for y, m in made:
        m.save(y)
    path = ROOT / 'data' / 'snapshots.json'
    text = path.read_bytes().decode('utf-8')
    data = json.loads(text)
    have = {s['year'] for s in data['snapshots']}
    data['snapshots'] += [{'year': y, 'file': f'world_{y}.geojson'} for y, _ in made if y not in have]
    data['snapshots'].sort(key=lambda s: s['year'])
    if len(data['snapshots']) != len(have):
        out = json.dumps(data, ensure_ascii=False, indent=1)
        path.write_text(out + '\n', encoding='utf-8', newline='\r\n' if '\r\n' in text else '')
    print('maps written:', *sorted(y for y, _ in made))


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    main()
