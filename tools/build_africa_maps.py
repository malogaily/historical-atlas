"""Fill in Africa on the 1880 and 1900 maps, which historical-basemaps leaves mostly blank.

    python tools/build_africa_maps.py NE_COUNTRIES_50M      (Natural Earth's ne_50m_admin_0_countries.geojson)

1880  The dataset names some forty states and leaves the land between them empty. The larger states,
      confederations and peoples of that land are added in ROUGH OUTLINE, drawn here by hand: most had no
      surveyed border. They only fill empty land; what the dataset drew stays, but for the fixes in y1880().
1900  The dataset repeats its 1880 states, many of them conquered by then. Africa is put together again
      from the dataset's own 1914 and 1920 maps, taken back to how it stood at the start of 1900: Kamerun
      before the 1911 enlargement, the Boer republics, the Congo Free State, the protectorates of Nigeria.
      Colonies are shown as the European powers had agreed them, which often ran ahead of any real rule.
      States that still governed themselves are cut out of them (Sokoto to 1903, Wadai to 1909, Darfur to
      1916, the Mauritanian emirates to 1903-09, Kanem-Bornu, the Senussi).

The untouched maps are kept in tools/mid_maps_sources/ on the first run; running it again rebuilds
the same files.
"""
import json
import math
import pathlib
import sys

from shapely.geometry import shape, Polygon, box
from shapely.ops import unary_union
from shapely.validation import make_valid

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from build_mid_maps import Map, load, BORDERS, ORIG  # noqa: E402
from patch_borders import polys, clean, rounded  # noqa: E402

UK, FR, DE, PT, IT, ES, OT = ('United Kingdom of Great Britain and Ireland', 'France', 'Germany', 'Portugal', 'Italy',
                              'Spain', 'Ottoman Empire')

WIKI = {
    'Emirate of Tagant': 'Tagant Plateau', 'Emirate of Adrar': 'Adrar Plateau', 'Sahrawi tribes': 'Sahrawis',
    'Air': 'Sultanate of Agadez', 'Iwellemmedan': 'Iwellemmedan people', 'Toubou': 'Tubu people',
    'Bagirmi': 'Sultanate of Bagirmi', 'Senussi Order': 'Sanusiyya', 'Darfur': 'Sultanate of Darfur',
    'Mangbetu': 'Mangbetu people', 'Azandes': 'Azande people', 'Fang': 'Fang people', 'Gbaya': 'Gbaya people',
    'Banda': 'Banda people', 'Mongo': 'Mongo people', 'Awsa': 'Sultanate of Aussa', 'Oromo': 'Oromo people',
    'Nkore': 'Ankole', 'Kingdom of Karagwe': 'Kingdom of Karagwe', 'Kingdom of Toro': 'Tooro Kingdom', 'Hehe': 'Hehe people',
    'Maasai': 'Maasai people', 'Turkana': 'Turkana people', 'Yao': 'Yao people (East Africa)', 'Makua': 'Makua people',
    'Bemba': 'Bemba people', 'Chewa': 'Chewa people', 'Ngoni': 'Ngoni people', 'Shona': 'Shona people',
    'Tawana': 'Batawana people', 'Tswana chiefdoms': 'Tswana people', 'Khoisan': 'Khoisan', 'Ovambo': 'Ovambo people',
    'Herero': 'Herero people', 'Nama': 'Nama people', 'Chokwe': 'Chokwe people', 'Kingdom of Kasanje': 'Kasanje Kingdom',
    'Nganguela': 'Ganguela', 'Kru': 'Kru people', 'Baoulé': 'Baoulé people', 'Ewe': 'Ewe people', 'Tiv': 'Tiv people',
    'Lozi': 'Barotseland', 'Lunda': 'Lunda Empire', 'Lagos': 'Lagos Colony', 'British East Africa': 'East Africa Protectorate',
    'Uganda': 'Protectorate of Uganda', 'Rhodesia': 'Rhodesia (region)', 'Portuguese East Africa': 'Portuguese Mozambique',
    'Angola': 'Portuguese Angola', 'Algeria': 'French Algeria', 'Tunisia': 'French protectorate of Tunisia',
    'Madagascar': 'French Madagascar', 'Sierra Leone': 'Sierra Leone Colony and Protectorate', 'Rio De Oro': 'Río de Oro',
    'Gambia': 'Gambia Colony and Protectorate', 'Gold Coast': 'Gold Coast (British colony)', 'Eritrea': 'Italian Eritrea',
    'Rwanda': 'Kingdom of Rwanda', 'Burundi': 'Kingdom of Burundi', 'Egypt': 'Khedivate of Egypt',
    'Transvaal': 'South African Republic', 'Ethiopia': 'Ethiopian Empire', 'Wadai Empire': 'Wadai Sultanate',
    'Asante': 'Ashanti Empire', 'Kanem-Bornu': 'Bornu Empire', 'Natal': 'Colony of Natal',
}

# Land the dataset leaves empty in 1880: (name, rough outline as lng, lat). An earlier one wins where two meet.
FILL_1880 = [
    # the western Sahara and Sahel
    ('Emirate of Trarza', [(-17.5, 16), (-17.5, 19.4), (-14.9, 19.2), (-14.3, 17.6), (-14.6, 16)]),
    ('Emirate of Brakna', [(-14.6, 15.5), (-14.3, 17.6), (-14.9, 19.2), (-13, 18.6), (-12.3, 17.4), (-12.2, 15)]),
    ('Emirate of Tagant', [(-12.2, 15), (-12.3, 17.4), (-13, 18.6), (-12.4, 19.4), (-9.4, 19), (-8.8, 17.3), (-9.3, 15)]),
    ('Emirate of Adrar', [(-17.5, 19.4), (-17.5, 21.3), (-13, 21.4), (-12.6, 22.8), (-10, 22.4), (-9.4, 19), (-12.4, 19.4),
                          (-13, 18.6), (-14.9, 19.2)]),
    ('Sahrawi tribes', [(-18, 21.3), (-18, 28), (-8.67, 28), (-8.67, 26), (-10, 22.4), (-12.6, 22.8), (-13, 21.4)]),
    # the Tuareg confederations and the Tubu
    ('Kel Ajjer', [(8, 27.8), (11.5, 27.8), (11.6, 23.6), (9.4, 23.4), (7.4, 25.2)]),
    ('Kel Ahaggar', [(1.6, 21.2), (1.4, 25.4), (3.6, 27), (8, 27.6), (7.4, 25.2), (9.4, 23.4), (7.2, 20.6), (4, 20)]),
    ('Kel Adagh', [(-0.4, 18.6), (-0.4, 21), (1.6, 21.6), (4, 20), (4, 18.6)]),
    ('Iwellemmedan', [(-1.6, 15.4), (-1.4, 17.6), (-0.4, 18.6), (4, 18.6), (6.1, 18.1), (6, 15), (2, 13.4), (0, 14.4)]),
    ('Air', [(5.4, 15.2), (5.9, 19.4), (7.2, 20.6), (10.6, 20.2), (11.6, 17.6), (11.4, 15)]),
    ('Toubou', [(13.4, 18), (13.4, 21.8), (15.4, 23.2), (20.4, 22.4), (21.2, 19), (18.6, 17.4), (15, 17.8)]),
    # around Lake Chad and south to the forest
    ('Bagirmi', [(14.8, 12.5), (18.6, 12.7), (20.2, 11), (18.8, 9.2), (16.2, 9), (15, 10.4)]),
    ('Kru', [(-9.4, 4), (-7.8, 6.6), (-5.7, 6.4), (-5.4, 4.6)]),
    ('Baoulé', [(-5.7, 6.2), (-5.7, 8), (-3.6, 8), (-3.4, 6.2)]),
    ('Ewe', [(0, 5.5), (0.1, 7.6), (1.9, 7.6), (1.9, 5.8)]),
    ('Tiv', [(8, 6.3), (7.8, 7.8), (9.8, 7.8), (10.2, 6.6)]),
    ('Kingdom of Bamum', [(10.3, 5.1), (10.4, 6.4), (11.6, 6.5), (11.9, 5.2)]),
    ('Gbaya', [(13.4, 3.8), (13.4, 7.4), (17.6, 7.6), (18.2, 4.4)]),
    ('Banda', [(18.2, 4.6), (17.8, 7.8), (20.6, 8.6), (22.6, 8.2), (24.4, 6.8), (23.4, 5)]),
    ('Mangbetu', [(26.6, 1.8), (26.6, 3.6), (29.6, 3.6), (29.6, 2)]),
    ('Azandes', [(23.2, 3.6), (24.2, 6.4), (27, 6.4), (29.8, 5), (30.3, 3.6), (26.6, 3.6)]),
    ('Fang', [(9, 0.8), (9.6, 3.6), (12.8, 3.6), (13, 0), (11, -0.4), (10.4, 0.6)]),
    ('Kingdom of Loango', [(9.6, -2.2), (11.6, -2), (13.2, -3), (13.4, -4.4), (12, -5.4)]),
    ('Mongo', [(17.6, -2.4), (18.4, 1.6), (22.4, 1.8), (23.4, 0), (22.9, -2.4), (20.6, -3.4)]),
    # the Horn
    ('Awsa', [(40.2, 10.2), (40.2, 14.4), (43.4, 12.8), (42.6, 10.8)]),
    ('Majeerteen Sultanate', [(50.2, 7.6), (47.9, 8.3), (48.2, 9.6), (49.7, 11.8), (52, 12.4), (52, 8)]),
    ('Sultanate of the Geledi', [(42.3, 1), (42.4, 3.4), (45, 3.6), (46.2, 2.2), (44, 0.4)]),
    ('Somali clans', [(41.6, 1), (41.4, 4), (43, 6), (42.6, 9.6), (47, 10), (48.2, 9.6), (47.9, 8.3), (50.2, 7.6), (49, 5), (46, 1.6),
                      (43, -0.6)]),
    ('Kingdom of Kaffa', [(35.4, 6.4), (35.3, 7.6), (37, 7.7), (37, 6.4)]),
    ('Kingdom of Wolaita', [(37, 6.2), (37, 7.3), (38.3, 7.3), (38.3, 6.2)]),
    ('Kingdom of Jimma', [(35.8, 7.55), (35.8, 8.3), (37.6, 8.3), (37.6, 7.3), (37, 7.3)]),
    ('Oromo', [(36.4, 4.4), (36.4, 9), (40.4, 9.2), (42.6, 9.8), (43, 6), (41.4, 4), (40, 2.8), (38, 3.6)]),
    # the great lakes and the east
    ('Kingdom of Toro', [(29.7, 0), (30, 1.2), (31, 1.2), (30.9, 0)]),
    ('Nkore', [(29.7, -1.3), (29.7, 0), (30.9, 0), (31.3, -1)]),
    ('Kingdom of Karagwe', [(30.4, -3), (30.4, -1.1), (31.8, -1), (31.9, -2.9)]),
    ('Busoga', [(33, 0.2), (33, 1.5), (34.1, 1.5), (34.1, 0.2)]),
    ('Turkana', [(34.2, 2), (34.2, 5), (36.3, 4.8), (36.8, 2.2)]),
    ('Maasai', [(34.6, -3.6), (34.8, -1), (35, 1.2), (37, 1.4), (38, -1.6), (38.4, -4), (37.6, -6.2), (35.6, -5.8)]),
    ('Hehe', [(34.2, -9.2), (34, -7), (36, -6.6), (37, -7.6), (36, -9.4)]),
    ('Ngoni', [(32.9, -13), (32.9, -10.6), (34.6, -10.6), (34.5, -13)]),
    ('Bemba', [(30.6, -13), (30.6, -8.8), (32.9, -9.2), (32.9, -13)]),
    ('Yao', [(34.7, -15.4), (34.5, -11.4), (38, -11), (38.2, -13.8), (36, -14.6)]),
    ('Makua', [(35.6, -17.6), (36, -14.6), (38.2, -13.8), (38, -11), (41, -11), (41, -17)]),
    ('Chewa', [(31, -16), (31, -12.8), (34.6, -12.8), (34.8, -16.6)]),
    # the south
    ('Gaza Empire', [(31.9, -25.2), (31.4, -22.2), (32.2, -20), (33.2, -17.8), (35, -17.8), (36, -22), (34, -25.6)]),
    ('Shona', [(29, -22.2), (29, -16.4), (33, -16.2), (33.2, -17.8), (32.2, -20), (31.4, -22.4)]),
    ('Tawana', [(20.9, -21.6), (20.9, -18), (24.6, -17.9), (25.4, -20.4), (24.6, -21.6)]),
    ('Tswana chiefdoms', [(22.6, -28), (23.4, -23.2), (25.4, -22.6), (27, -24), (26, -28)]),
    ('Nama', [(14, -29), (14, -22.8), (20, -22.8), (20, -29)]),
    ('Herero', [(13.6, -22.8), (14, -19.2), (20, -19), (20, -22.8)]),
    ('Ovambo', [(13.4, -18.8), (13.4, -16.2), (18.2, -16.2), (18.2, -18.8)]),
    ('Khoisan', [(20, -28.6), (20, -21.6), (24.6, -21.6), (23.4, -23.2), (22.6, -28)]),
    ('Kingdom of Kasanje', [(16.4, -11), (16.4, -8), (18.4, -8), (18.4, -11)]),
    ('Chokwe', [(18.4, -13), (18.4, -7.6), (21.4, -7.4), (21.4, -10.6), (22.4, -13)]),
    ('Nganguela', [(16, -16.2), (16.1, -11), (18.4, -11), (18.4, -13), (22.2, -13), (22.2, -16.2)]),
]
LUNDA_CORE = Polygon([(21.4, -10.6), (21.4, -7), (24.4, -7), (24.6, -10.6)])
SHEWA = Polygon([(37.4, 8.4), (37.4, 11.6), (40.2, 11.4), (40.2, 8.6)])
BAHR_EL_GHAZAL = Polygon([(23.6, 8.6), (24.4, 6.6), (27, 6.4), (29.8, 5), (31.4, 3.8), (32.6, 6), (31, 10.6), (27, 11)])
ERITREAN_COAST = Polygon([(34.5, 18.4), (34.5, 14.4), (37, 14.6), (40.2, 14.4), (41.6, 13.6), (41, 16), (39, 18.4)])
DARFUR = Polygon([(22, 9.8), (21.6, 13), (22.6, 15.6), (24.2, 17), (26.4, 16.6), (27.6, 14.6), (27.8, 12), (27, 10), (24.6, 9.4)])
KORDOFAN = Polygon([(26.6, 9.6), (27.6, 14.6), (26.2, 16.8), (27.4, 20.4), (32, 20.4), (32, 8)])   # up to the dataset's Egypt

OLD_1900 = """Morocco Portuguese_East_Africa Cape_Colony Natal Basutoland Zululand Swaziland Orange_Free_State Transvaal
Griqualand_West Ndebele Ngwato Lozi Sultanate_of_Zanzibar Shona Barotse Bunyoro Buganda Yeke Mirambo_Unyanyembe_Ukimbu Burundi Nguni
Rwanda Sultanate_of_Utetera Lunda Luba Kuba Angola Ovimbundu Mbailundu Congo Teke Yaka Egypt Tunisia Algeria Kanem-Bornu Ibadan Benin
Lagos Accra Ivory_Coast Asante Sierra_Leone Liberia Gambia Portuguese_Guinea Tukular_Caliphate Senegal Futa_Toro Kong Mossi_States
Futa_Jalon Second_Samori_Empire First_Samori_Empire Ato_trading_confederacy Spanish_Guinea Gabon Ethiopia Harer_(Egypt) Imerina
Madagascar Dahomey Sokoto_Caliphate Borgu_States Oyo Calabar Opobo Cotonou""".split()
AFRICA = Polygon([(-19, 28.2), (-6, 35.95), (0, 37.5), (11.6, 37.6), (12, 33.6), (32.3, 31.8), (34.95, 29.4), (38, 22), (42.6, 13.6),
                  (43.4, 12.4), (52, 12.4), (52, -27), (30, -37), (15, -36), (-19, 0)])
JUBALAND = Polygon([(40.5, 5), (41.9, 4), (42.1, 3), (42.5, 1.6), (42.7, 0.4), (42.7, -1), (40.5, -3)])
LAGOS = Polygon([(2, 5), (2, 8.9), (3.6, 8.7), (5, 8), (5.1, 5)])
SOUTH_NIGERIA = Polygon([(5, 4), (5, 7.4), (6.8, 7.2), (8.4, 6.8), (10, 6.8), (10, 4)])
NORTHERN_NATAL = Polygon([(28.5, -29.2), (28.5, -26), (31, -26), (31, -29.2)])


def rough(ring):
    """A hand-drawn outline with its long straight lines gently bent, so it does not look surveyed. The
    bend depends only on where a point lies, so two outlines that share a line still share it."""
    pts = []
    for (x0, y0), (x1, y1) in zip(ring, ring[1:] + ring[:1]):
        flip = (x1, y1) < (x0, y0)      # walk a shared line the same way from both sides
        a, b = ((x1, y1), (x0, y0)) if flip else ((x0, y0), (x1, y1))
        n = max(1, round(math.dist(a, b) / 0.45))
        seg = [(a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n) for i in range(n + 1)]
        pts += (seg[::-1] if flip else seg)[:-1]
    return make_valid(Polygon([(x + 0.17 * math.sin(2.3 * y + 0.7 * x) + 0.1 * math.sin(4.9 * y - 1.1 * x),
                                y + 0.17 * math.sin(2.1 * x + 1.3 * y) + 0.1 * math.sin(5.3 * x - 0.6 * y)) for x, y in pts]))


def props(name, subject):
    p = {'NAME': name, 'SUBJECTO': subject or name, 'BORDERPRECISION': 1, 'PARTOF': subject or name, 'ABBREVN': name}
    p['wikipedia'] = 'https://en.wikipedia.org/wiki/' + WIKI.get(name, name).replace(' ', '_')
    return p


def add(m, name, geom, subject=None):
    m.add(name, geom, None, subject)
    m.feats[-1]['properties'] = props(name, subject)


def setgeom(m, name, geom):
    f = m.named(name)[0]
    m.feats[:] = [g for g in m.feats if g is f or g['properties'].get('NAME') != name]
    f['geometry'] = rounded(geom)


def blank_land(m):
    return [f for f in m.feats if not f['properties'].get('NAME') and f.get('geometry')
            and make_valid(shape(f['geometry'])).intersection(AFRICA).area > 20]


def islands(ne):
    tz = make_valid(shape(ne['United Republic of Tanzania']))
    return unary_union([p for p in polys(tz) if p.area < 1 and -6.6 < p.centroid.y < -4.7 and p.centroid.x > 39])


def y1880(src, ne, m1900):
    m = Map(src)
    # two states the dataset puts in the wrong place, and two it draws twice
    empty = [m.geom(n) for n in ('Dendi Kingdom', 'Shona')]
    m.drop('Dendi Kingdom', 'Shona')
    m.merge('Lozi', ['Lozi', 'Barotse'])
    malanje = m.geom('Mbailundu')
    m.drop('Mbailundu')
    setgeom(m, 'Angola (Portugal)', unary_union([m.geom('Angola (Portugal)'), malanje.intersection(box(10, -12, 16.4, -6))]))
    empty.append(malanje.intersection(box(16.4, -12, 20, -6)))
    m.free('Congo')      # the kingdom of Kongo, not a French possession
    # Tunis was a self-governing beylik under the sultan
    tunis = m1900.geom('Tunisia').intersection(m.geom(OT))
    setgeom(m, OT, m.geom(OT).difference(tunis))

    blanks = blank_land(m)
    land = unary_union([make_valid(shape(f['geometry'])) for f in blanks] + empty)
    m.feats[:] = [f for f in m.feats if f not in blanks]

    def take(cutter):
        nonlocal land
        got = clean(land.intersection(make_valid(cutter)), 0.02)
        if got is not None:
            land = land.difference(got)
        return got

    add(m, 'Tunisia', tunis, OT)
    m.feats[-1]['properties']['wikipedia'] = 'https://en.wikipedia.org/wiki/Beylik_of_Tunis'
    # Egypt had taken Darfur in 1874 and ruled Bahr el Ghazal and the coast at Massawa
    grow = [take(x) for x in (DARFUR, KORDOFAN, BAHR_EL_GHAZAL, ERITREAN_COAST)]
    setgeom(m, 'Egypt', unary_union([m.geom('Egypt'), *[g for g in grow if g is not None]]).buffer(0))
    for host, more in (('Ethiopia', SHEWA), ('Lunda', LUNDA_CORE)):
        setgeom(m, host, unary_union([m.geom(host), take(rough(list(more.exterior.coords)[:-1]))]))
    for name, ring in FILL_1880:
        got = take(rough(ring))
        if got is None:
            raise SystemExit(f'1880: no empty land left for {name}')
        add(m, name, got)
    add(m, 'Sultanate of Zanzibar', unary_union([m.geom('Sultanate of Zanzibar'), islands(ne)]))
    m.feats[:] = [f for f in m.feats[:-1] if f['properties'].get('NAME') != 'Sultanate of Zanzibar'] + m.feats[-1:]
    # scraps too small to be a gap in the record join the state they touch most
    settle(m, land, keep=lambda p: p.area >= 1.2)
    return m


def settle(m, land, keep=lambda p: False):
    """Give each piece of `land` to the neighbour it shares the most border with, or leave it blank."""
    near = {}
    geoms = [(f, make_valid(shape(f['geometry']))) for f in m.feats if f.get('geometry') and f['properties'].get('NAME')]
    blank = []
    for p in polys(land):
        if p.area < 1e-6:
            continue
        ring = p.buffer(0.03)
        best = max(geoms, key=lambda fg: ring.intersection(fg[1]).area if fg[1].intersects(ring) else 0)
        if keep(p) or not best[1].intersects(ring):
            blank.append(p)
        else:
            near.setdefault(id(best[0]), (best[0], best[1], []))[2].append(p)
    for f, g, parts in near.values():
        f['geometry'] = rounded(unary_union([g, *parts]))
    if blank:
        m.feats.append({'type': 'Feature', 'properties': dict.fromkeys(('NAME', 'SUBJECTO', 'PARTOF', 'ABBREVN'), None) | {'BORDERPRECISION': 3},
                        'geometry': rounded(unary_union(blank))})


def y1900(src, ne):
    m = Map(src)
    a = Map(load(ORIG / 'world_1914.geojson'))     # as the dataset has it, before build_1914_map.py
    b = Map(load(ORIG / 'world_1920.geojson'))     # and before build_1920_map.py
    g, h, o = a.geom, b.geom, m.geom
    names = [n.replace('_', ' ') for n in OLD_1900]
    old = {n: o(n) for n in names}
    small = [f for f in m.feats if not f['properties'].get('NAME') and f.get('geometry')
             and AFRICA.contains(shape(f['geometry']).representative_point()) and shape(f['geometry']).area < 20]
    blanks = blank_land(m) + small
    ott = o(OT)
    ott_africa = ott.intersection(AFRICA)
    land = unary_union([*old.values(), ott_africa, *[make_valid(shape(f['geometry'])) for f in blanks]]).intersection(AFRICA.buffer(1))
    tripoli = ott_africa.intersection(g('Libya'))
    m.drop(*names)
    m.feats[:] = [f for f in m.feats if f not in blanks]

    k1914, nig = g('Kamerun'), g('Nigeria')
    kamerun = k1914.intersection(unary_union([h('French Cameroons'), h('Nigeria')]).buffer(0.02))
    equatorial = unary_union([g('French Equatorial Africa'), unary_union([g('French West Africa'), k1914]).intersection(h('French Equatorial Africa'))])
    libya_south = g('Libya').difference(tripoli).intersection(box(16, 15, 26, 29.3))
    egypt, sudan = g('Egypt'), g('Anglo-Egyptian Sudan')
    emirates = [(n, rough(r)) for n, r in FILL_1880 if n.startswith('Emirate of')]
    fwa = g('French West Africa')
    natal = unary_union([old['Natal'], old['Zululand'], *[make_valid(shape(f['geometry'])) for f in small
                         if -28.6 < shape(f['geometry']).centroid.y < -27 and shape(f['geometry']).centroid.x > 29]])
    wadai = Map(load(ORIG / 'world_1880.geojson')).geom('Wadai Empire')
    ea = g('German E. Africa (Tanganyika)')

    # states that governed themselves come first, and the colonies get what is left of their claims
    order = [
        ('Sokoto Caliphate', old['Sokoto Caliphate'].intersection(unary_union([nig, kamerun])), None),
        ('Kanem-Bornu', old['Kanem-Bornu'], None),
        ('Wadai Empire', wadai.intersection(equatorial), None),
        ('Darfur', DARFUR.intersection(sudan), None),
        *[(n, p.intersection(fwa), None) for n, p in emirates],
        ('Sahrawi tribes', g('Spanish Sahara'), None),
        ('Senussi Order', libya_south, None),
        ('Morocco', old['Morocco'], None),
        ('Liberia', g('Liberia'), None),
        ('Ethiopia', g('Abyssinia'), None),
        ('Congo Free State', g('Belgian Congo'), None),
        ('Transvaal', old['Transvaal'], None),
        ('Orange Free State', old['Orange Free State'], None),
        ('Swaziland', g('Swaziland'), None),
        ('Egypt', egypt, None),
        ('Basutoland', g('Lesotho'), UK),
        ('Natal', natal, UK),
        ('Cape Colony', g('South Africa').intersection(box(16, -36, 30.4, -24)), UK),
        ('Bechuanaland Protectorate', g('Botswana'), UK),
        ('Rhodesia', g('Rhodesia'), UK),
        ('British Central Africa Protectorate', g('Malawi'), UK),
        ('Rwanda', ea.intersection(h('Rwanda (Belgium)')), DE),
        ('Burundi', ea.intersection(h('Burundi')), DE),
        ('German East Africa', ea, DE),
        ('Sultanate of Zanzibar', islands(ne), UK),
        ('British East Africa', unary_union([g('British East Africa'), g('British Somaliland').intersection(JUBALAND)]), UK),
        ('Uganda', g('Uganda'), UK),
        ('Italian Somaliland', g('British Somaliland'), IT),     # the 1914 map has these two the wrong way round
        ('British Somaliland', g('Italian Somaliland'), UK),
        ('French Somaliland', g('Djibouti'), FR),
        ('Eritrea', g('Eritrea'), IT),
        ('Anglo-Egyptian Sudan', sudan, UK),
        ('Asante', old['Asante'].intersection(g('Gold Coast')), UK),
        ('Gold Coast', g('Gold Coast'), UK),
        ('Togoland', g('Togoland'), DE),
        ('Lagos', nig.intersection(LAGOS), UK),
        ('Southern Nigeria Protectorate', nig.intersection(SOUTH_NIGERIA), UK),
        ('Northern Nigeria Protectorate', nig, UK),
        ('Kamerun', kamerun, DE),
        ('Sierra Leone', g('Sierra Leone'), UK),
        ('Gambia', g('Gambia, The'), UK),
        ('Portuguese Guinea', g('Portuguese Guinea'), PT),
        ('Spanish Guinea', g('Spanish Guinea'), ES),
        ('Rio De Oro', g('Rio De Oro'), ES),
        ('Algeria', g('Algeria'), FR),
        ('Tunisia', g('Tunisia'), FR),
        ('French Congo', equatorial, FR),
        ('French West Africa', fwa, FR),
        ('Angola', g('Angola'), PT),
        ('Portuguese East Africa', g('Mozambique'), PT),
        ('German South-West Africa', g('German South-West Africa'), DE),
        ('Madagascar', g('Madagascar (France)'), FR),
    ]
    setgeom(m, OT, unary_union([ott.difference(ott_africa).difference(egypt), tripoli]))
    done = tripoli
    for name, geom, subject in order:
        piece = clean(geom.difference(done), 0.004 if name == 'Sultanate of Zanzibar' else 0.12)
        if piece is None:
            raise SystemExit(f'1900: nothing left for {name}')
        done = unary_union([done, piece])
        add(m, name, piece, subject)
    claimed = unary_union([geom for _, geom, _ in order])
    settle(m, unary_union([land, claimed]).difference(done))
    return m


def main(ne_path):
    ne = {f['properties']['ADMIN']: f['geometry'] for f in load(ne_path)['features']}
    for y in (1880, 1900):
        keep = ORIG / f'world_{y}.geojson'
        if not keep.exists():
            keep.write_bytes((BORDERS / f'world_{y}.geojson').read_bytes())
    s1880, s1900 = load(ORIG / 'world_1880.geojson'), load(ORIG / 'world_1900.geojson')
    for y, m in ((1880, y1880(s1880, ne, Map(s1900))), (1900, y1900(s1900, ne))):
        out = BORDERS / f'world_{y}.geojson'
        out.write_text(json.dumps(m.gj, ensure_ascii=False, separators=(',', ':')), encoding='utf-8', newline='')
        print(y, len(m.feats), 'areas')


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    main(sys.argv[1])
