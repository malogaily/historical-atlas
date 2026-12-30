"""Correct the 1930 and 1938 maps, which historical-basemaps draws with later names and some wrong owners.

    python tools/build_1930s_maps.py

The first is shown for 1930-1937 and stands for the end of 1930, the second for 1938-1944 and stands for the end
of 1938: Austria and the Sudetenland are in Germany, southern Slovakia is in Hungary, the war has not begun.

- Turkey has its own borders: the dataset had the east in Armenia and the south-east in Syria, and in 1938 Izmir in
  Greece. Hatay is Syrian in 1930 and a state of its own in 1938 (from September 1938 to June 1939).
- The Soviet Union is one state ("White Russia", the Far Eastern Republic and the Caucasus in 1930).
- Arabia: Ibn Saud's kingdom ("Hejaz and Nejd" until 1932, then Saudi Arabia) holds the Hejaz, Nejd, Hail, the
  desert north of it, and Asir; Yemen, the Aden Protectorate, Transjordan and Kuwait are apart. The dataset's 1938
  map had two or three owners on top of each other there.
- China is one republic. Manchukuo, set up by Japan in 1932, is apart from Japan in 1938. The parts of China that
  Japan occupied from 1937 are not drawn: the front kept moving.
- Ireland has left the United Kingdom, the Saar is under the League of Nations in 1930, Danzig a free city, Iceland a
  kingdom, Burma (1937) apart from India, and Ethiopia, Eritrea and Italian Somaliland are Italian East Africa (1936).
- Colonies carry the names they had then and the power that ruled them, shown on the card as "part of". The
  dominions stand on their own (Balfour Declaration, 1926; Statute of Westminster, 1931).

Most lines come from the dataset's own 1945 map. The untouched maps are kept in tools/mid_maps_sources/; running this
again rebuilds the same files. Run build_1914_map.py and build_1920_map.py first.
"""
import json
import pathlib
import sys

from shapely.geometry import shape, box, Polygon
from shapely.ops import unary_union
from shapely.validation import make_valid

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from build_mid_maps import Map, load, BORDERS, ORIG, NORTH_YEMEN, east_timor_cut  # noqa: E402
from build_africa_maps import setgeom, settle  # noqa: E402
from build_1914_map import add, DODECANESE, GERMAN_NEW_GUINEA, NORTH_BORNEO, BORNEO  # noqa: E402
from build_1920_map import cut  # noqa: E402
from patch_borders import clean  # noqa: E402

UK, FR, PT, IT, ES, NL, US, BE, AU, NZ, SA, DK, JP = (
    'United Kingdom', 'France', 'Portugal', 'Italy', 'Spain', 'Netherlands', 'United States', 'Belgium', 'Australia',
    'New Zealand', 'Union of South Africa', 'Denmark', 'Empire of Japan')

# (names the dataset uses, name then, ruling power or None, Wikipedia article)
NAMES = [
    (['Malawi'], 'Nyasaland', UK, 'Nyasaland'),
    (['Botswana'], 'Bechuanaland Protectorate', UK, 'Bechuanaland Protectorate'),
    (['Lesotho'], 'Basutoland', UK, 'Basutoland'),
    (['Zambia', 'Northern Rhodesia'], 'Northern Rhodesia', UK, 'Northern Rhodesia'),
    (['Zimbabwe', 'Southern Rhodesia'], 'Southern Rhodesia', UK, 'Southern Rhodesia'),
    (['Tanzania, United Republic of'], 'Tanganyika Territory', UK, 'Tanganyika Territory'),
    (['Ghana', 'Gold Coast'], 'Gold Coast', UK, 'Gold Coast (British colony)'),
    (['Gambia, The'], 'Gambia', UK, 'Gambia Colony and Protectorate'),
    (['Sudan'], 'Anglo-Egyptian Sudan', UK, 'Anglo-Egyptian Sudan'),
    (['Kenya'], 'Kenya', UK, 'Kenya Colony'),
    (['Togo'], 'French Togoland', FR, 'French Togoland'),
    (['Madagascar (France)'], 'Madagascar', FR, 'French Madagascar'),
    (['Algeria', 'Algeria (France)'], 'Algeria', FR, 'French Algeria'),
    (['Morocco', 'Morocco (France)'], 'Morocco', FR, 'French protectorate in Morocco'),
    (['Mozambique', 'Mozambique (Portugal)'], 'Portuguese East Africa', PT, 'Portuguese Mozambique'),
    (['Angola', 'Angola (Portugal)'], 'Angola', PT, 'Portuguese Angola'),
    (['Guinea-Bissau'], 'Portuguese Guinea', PT, 'Portuguese Guinea'),
    (['Zaire (Belgium)', 'Belgian Congo'], 'Belgian Congo', BE, 'Belgian Congo'),
    (['Rwanda (Belgium)'], 'Rwanda', BE, 'Kingdom of Rwanda'),
    (['Burundi'], 'Burundi', BE, 'Kingdom of Burundi'),
    (['Libya (IT)', 'Libya'], 'Libya', IT, 'Italian Libya'),
    (['Guyana'], 'British Guiana', UK, 'British Guiana'),
    (['Belize'], 'British Honduras', UK, 'British Honduras'),
    (['Suriname'], 'Dutch Guiana', NL, 'Surinam (Dutch colony)'),
    (['Netherlands Antilles'], 'Curaçao and Dependencies', NL, 'Colony of Curaçao and Dependencies'),
    (['Samoa'], 'Western Samoa', NZ, 'Territory of Western Samoa'),
    (['Mandatory Palestine (GB)'], 'Mandatory Palestine', UK, 'Mandatory Palestine'),
    (['Rattanakosin Kingdom', 'Siam'], 'Siam', None, 'Rattanakosin Kingdom'),
    (['Danzig'], 'Danzig', None, 'Free City of Danzig'),
]
RULED = {
    UK: ['Sierra Leone', 'Uganda', 'Nigeria', 'Swaziland', 'British Somaliland', 'Ceylon', 'Brunei', 'British Raj', 'Hong Kong',
         'Fiji', 'Tonga', 'Qatar', 'Trucial Oman', 'Muscat and Oman', 'Dominion of Newfoundland', 'Jamaica', 'Trinidad', 'Bahamas',
         'Turks and Caicos Islands', 'Antigua and Barbuda', 'Barbados', 'Dominica', 'Grenada', 'Montserrat', 'Anguilla',
         'Saint Kitts and Nevis', 'Saint Lucia', 'Saint Vincent and the Grenadines', 'Gilbert and Ellice Islands'],
    FR: ['Tunisia', 'French West Africa', 'French Equatorial Africa', 'French Cameroons', 'French Somaliland', 'French Guiana',
         'Martinique', 'Guadeloupe', 'Saint Martin', 'Saint Barthelemy', 'Wallis and Futuna Islands', 'New Caledonia'],
    IT: ['Eritrea', 'Italian Somaliland'],
    ES: ['Spanish Morocco', 'Spanish Sahara', 'Rio De Oro', 'Spanish Guinea'],
    NL: ['Dutch East Indies'],
    US: ['Philippines', 'Puerto Rico', 'American Samoa', 'United States Virgin Islands', 'Guam'],
    NZ: ['Niue'],
}
# the Sanjak of Alexandretta, within Turkey's later border
HATAY = Polygon([(35.6, 35.7), (36.75, 35.7), (36.75, 36.5), (36.62, 36.82), (36.4, 36.86), (36.2, 36.74), (36.0, 36.7), (35.6, 36.6)])
ONLY_1938 = {'Gilbert and Ellice Islands', 'New Caledonia', 'Guam', 'Eritrea', 'Italian Somaliland'}
FREE = ['Egypt', 'Canada', AU, NZ, SA, 'Greece', 'Iceland']


def wiki(m, name, article):
    for f in m.named(name):
        f['properties']['wikipedia'] = 'https://en.wikipedia.org/wiki/' + article.replace(' ', '_')


def grow(m, name, *geoms):
    setgeom(m, name, unary_union([m.geom(name), *geoms]))


def nameless(m):
    return [f for f in m.feats if not f['properties'].get('NAME') and f.get('geometry')]


def fix(year, m, m1914, orig1914, m1920, orig1930, m1945):
    late = year == 1938
    t45 = m1945.geom
    everything = unary_union([make_valid(shape(f['geometry'])) for f in m.feats])

    # duplicates
    if late:
        m.drop('Israel', 'India', 'Oman (British Raj)', 'Yemen (UK)', 'Saudi Arabia')
        for n in ('Qatar', 'Trucial Oman'):
            m.feats.remove(m.named(n)[0])
        setgeom(m, 'Ecuador', orig1930.geom('Ecuador'))         # the land east of it was Peru's in fact
        setgeom(m, FR, m.geom(FR).difference(m.geom('Switzerland')))
        m.merge('French Equatorial Africa', ['French Equatorial Africa', 'Congo (France)'])
        m.merge(SA, [SA, 'Walbis Bay'])

    # islands without an owner
    solomons, mandate = [], []
    for f in nameless(m):
        g = make_valid(shape(f['geometry']))
        c = g.representative_point()
        if c.y < -60 or g.area > 20:
            continue                                            # Antarctica; the desert north of Hail, below
        m.feats.remove(f)
        if c.x > 100:
            if c.y > 12:
                grow(m, US, g)                                  # Wake
            elif c.y > 0:
                mandate.append(g)
            elif c.y < -15:
                grow(m, 'New Caledonia', g)
            elif c.x < 156.05 and c.y > -7:
                grow(m, AU, g)                                  # Bougainville, taken into New Guinea below
            elif c.x < 155:
                grow(m, AU, g)
            else:
                solomons.append(g)
            continue
        to = (IT if DODECANESE.contains(c) or 13 < c.x < 16 and c.y < 50 else 'Finland' if 19.2 < c.x < 21 and c.y > 59.5 else
              'Estonia' if c.x > 21 else 'Sweden' if c.x > 17 else 'Germany' if c.x > 10 else DK if c.y > 61.2 else
              UK if late else 'United Kingdom of Great Britain and Ireland')
        grow(m, to, g)
    if late:
        add(m, 'South Seas Mandate', unary_union([m.geom('Saipan'), *mandate]), JP)
        m.drop('Saipan')
        add(m, 'Solomon Islands', unary_union(solomons), UK, 'British Solomon Islands')
        m.free('New Hebrides')                                  # ruled by Britain and France together

    # the Middle East and the Soviet Union, drawn again with the lines of 1945
    turks = [n for n in ('Turkey', 'Republic of Turkey') if m.named(n)]
    soviet = [n for n in ('USSR', 'White Russia', 'Far Eastern SSR', 'Georgia', 'Armenia', 'Azerbaijan') if m.named(n)]
    others = ['Iran', 'Mesopotamia (GB)', 'Syria (France)', 'Hejaz', 'Hail', "Emirate of Bin Shal'an", 'Yemen']
    if late:
        aegean = cut(m, ['Greece'], t45('Turkey'))
    else:
        aegean = m1914.geom('Bulgaria').intersection(box(0, 0, 0, 0))
        m.merge(IT, [IT, 'Dodecanese Islands'])
    for f in nameless(m):
        if box(25.5, 39, 30, 41).contains(shape(f['geometry'])):
            m.feats.remove(f)                                   # Marmara, drawn as a line
    desert = [make_valid(shape(f['geometry'])) for f in nameless(m) if box(30, 20, 55, 40).contains(shape(f['geometry']))]
    m.feats[:] = [f for f in m.feats if f['properties'].get('NAME') or not box(30, 20, 55, 40).contains(shape(f['geometry']))]
    russia = m.geom(*soviet).difference(m.geom('Finland'))
    whole = unary_union([m.geom(*turks, *others), russia, aegean, *desert])
    north = whole.intersection(box(20, 35.5, 62, 90).union(box(62, 20, 200, 90)).union(box(-200, 0, 20, 90)))
    m.drop(*turks, *others, *soviet)
    yemen = t45('Yemen')
    pieces = [
        ('Turkey', t45('Turkey').difference(HATAY), None, 'Turkey'),
        ('Iran' if late else 'Persia', t45('Iran'), None, 'Pahlavi Iran'),
        ('Kingdom of Iraq' if late else 'Mandatory Iraq', t45('Iraq'), None if late else UK, 'Kingdom of Iraq' if late else 'Mandatory Iraq'),
        ('Transjordan', t45('Jordan'), UK, 'Emirate of Transjordan'),
        ('Kuwait', t45('Kuwait'), UK, 'Emirate of Kuwait'),
        ('Saudi Arabia' if late else 'Kingdom of Hejaz and Nejd', t45('Saudi Arabia'), None, 'Saudi Arabia' if late else 'Kingdom of Hejaz and Nejd'),
        ('Kingdom of Yemen', yemen.intersection(NORTH_YEMEN), None, 'Kingdom of Yemen'),
        ('Aden Protectorate', yemen.difference(NORTH_YEMEN), UK, 'Aden Protectorate'),
        ('Syria and Lebanon', unary_union([t45('Syria', 'Lebanon'), *([] if late else [HATAY.intersection(t45('Turkey'))])]), FR,
         'Mandate for Syria and the Lebanon'),
        ('USSR', north.intersection(russia).difference(t45('Turkey', 'Iran')), None, 'Soviet Union'),
    ]
    if late:
        pieces.insert(1, ('Hatay State', t45('Turkey').intersection(HATAY), None, 'Hatay State'))
    left = whole
    for name, g, power, article in pieces:
        part = left.intersection(g)
        part = clean(part.buffer(-0.01).buffer(0.0101).intersection(part), 0.0003)     # no threads of land
        left = left.difference(part)
        add(m, name, part, power, article)
    caucasus = left.intersection(t45('USSR'))
    grow(m, 'USSR', caucasus)
    settle(m, left.difference(caucasus))

    # the Far East
    japan = cut(m, [JP], orig1914.geom('Sakhalin (RU)'))
    grow(m, 'USSR', japan)
    if late:
        manchuria = cut(m, [JP], orig1930.geom('Manchuria'))
        add(m, 'Manchukuo', manchuria, JP)
        m.merge('Republic of China', ['Chinese warlords', 'Xinjiang'])
        add(m, 'Burma', cut(m, ['British Raj'], t45('Burma')), UK, 'British rule in Burma')
    else:
        m.merge('Republic of China', ['Chinese Warlords', 'Manchuria', 'Xinjiang'])
    wiki(m, 'Republic of China', 'Republic of China (1912–1949)')
    m.merge('French Indochina', ['French Indo-China', 'Annam', 'Cochin China', 'Laos', 'Cambodia'], FR)
    wiki(m, 'French Indochina', 'French Indochina')

    # Europe
    if late:
        add(m, 'Danzig', cut(m, ['Germany', 'Poland'], orig1930.geom('Danzig')))
        cut(m, [DK], m1920.geom('Iceland'))
        add(m, 'Iceland', m1920.geom('Iceland'), None, 'Kingdom of Iceland')
        m.merge(IT, [IT])
    else:
        m.merge('Germany', ['Germany', 'East Prussia'])
        m.merge('Greece', ['Greece'])
        m.merge('United States', ['United States'])
        m.rename('United Kingdom of Great Britain and Ireland', UK)
        wiki(m, UK, 'United Kingdom')
        wiki(m, 'Iceland', 'Kingdom of Iceland')
        add(m, 'Irish Free State', cut(m, [UK], fix.ireland))
        add(m, 'Territory of the Saar Basin', cut(m, [FR], fix.germany38.intersection(box(6.2, 49, 7.6, 49.75))))
    isles = m1914.geom('Greece').difference(everything.buffer(0.03))
    grow(m, 'Greece', clean(isles, 0.03))

    # Africa
    add(m, 'South West Africa', cut(m, [SA], m1914.geom('German South-West Africa')), SA)
    add(m, 'Sultanate of Zanzibar', m1914.geom('Sultanate of Zanzibar'), UK)
    if late:
        m.merge('Italian East Africa', ['Ethiopia (Italy)', 'Eritrea (Italy)', 'Italian Somaliland'], IT)
        wiki(m, 'Italian East Africa', 'Italian East Africa')

    # New Guinea and Borneo
    if late:
        guinea = m.geom(AU).intersection(box(140.8, -12, 156.1, 0))
        guinea = guinea.difference(orig1930.geom(AU))
        setgeom(m, AU, m.geom(AU).difference(guinea))
    else:
        guinea = m.geom('Papua New Guinea')
        m.drop('Papua New Guinea')
    add(m, 'Territory of New Guinea', guinea.intersection(GERMAN_NEW_GUINEA), AU)
    add(m, 'Territory of Papua', guinea.difference(GERMAN_NEW_GUINEA), AU)
    malaya = m.geom('Malaysia')
    m.drop('Malaysia')
    borneo = malaya.intersection(BORNEO)
    add(m, 'Malaya', malaya.difference(BORNEO), UK, 'British Malaya')
    add(m, 'North Borneo', borneo.intersection(NORTH_BORNEO), UK)
    add(m, 'Sarawak', borneo.difference(NORTH_BORNEO), UK, 'Raj of Sarawak')

    for was, new, power, article in NAMES:
        found = [n for n in was if m.named(n)]
        if len(found) != 1:
            raise SystemExit(f'{year}: {len(found)} states named {was}')
        m.rename(found[0], new, power)
        wiki(m, new, article)
    for power, names in RULED.items():
        missing = [n for n in names if not m.named(n)]
        if not set(missing) <= ONLY_1938:
            raise SystemExit(f'{year}: no state named {missing}')
        m.subject(power, *names)
    m.free(*FREE)
    if late:
        m.subject(UK, 'Trucial Oman', 'Qatar')

    # slivers between lines taken from different maps
    held = unary_union([make_valid(shape(f['geometry'])) for f in m.feats])
    settle(m, everything.difference(held))
    m.carve('Dutch East Indies', east_timor_cut(), 'Portuguese Timor', PT)
    m.feats[:] = [f for f in m.feats if f['properties'].get('NAME') or make_valid(shape(f['geometry'])).area > 1]
    setgeom(m, IT, m.geom(IT).difference(m.geom('Greece')))
    return m


def main():
    for y in (1930, 1938):
        keep = ORIG / f'world_{y}.geojson'
        if not keep.exists():
            keep.write_bytes((BORDERS / f'world_{y}.geojson').read_bytes())
    was = {y: Map(load(ORIG / f'world_{y}.geojson')) for y in (1914, 1930, 1938)}
    now = {y: Map(load(BORDERS / f'world_{y}.geojson')) for y in (1914, 1920)}
    fix.ireland = was[1938].geom('Ireland')
    fix.germany38 = was[1938].geom('Germany')
    for y in (1930, 1938):
        m = fix(y, Map(was[y].gj), now[1914], was[1914], now[1920], was[1930], Map(load(ORIG / 'world_1945.geojson')))
        (BORDERS / f'world_{y}.geojson').write_text(json.dumps(m.gj, ensure_ascii=False, separators=(',', ':')), encoding='utf-8', newline='')
        print(y, len(m.feats), 'areas')


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    main()
