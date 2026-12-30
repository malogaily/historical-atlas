"""Correct the 1945 border map: the names, rulers and owners of the end of that year.

    python tools/build_1945_map.py

The dataset already shows many states of later years: Pakistan, Bangladesh, Israel, Sri Lanka, Zaire, Tanzania and
the states of French Africa. Here India is still the British Raj, Palestine and Transjordan are mandates, the African
colonies have their names of the time, and Manchuria, Xinjiang and Taiwan belong to the Republic of China. Italy's
former colonies are under British and French administration. Indonesia keeps its name (independence was declared in
August 1945, though the Netherlands accepted it only in 1949). Run after build_1930s_maps.py; the untouched map is
kept in tools/mid_maps_sources/, and the scripts of the other maps read that copy.
"""
import json
import pathlib
import sys

from shapely.ops import unary_union

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from build_mid_maps import Map, load, BORDERS, ORIG, NORTH_YEMEN, east_timor_cut  # noqa: E402
from build_1914_map import BORNEO, NORTH_BORNEO  # noqa: E402
from build_1930s_maps import NAMES, RULED, UK, FR, PT, IT, ES, NL, US, AU, NZ, SA, JP  # noqa: E402
from build_late_1800s_maps import add, article, has, own_the_nameless, setgeom, take, tidy  # noqa: E402

JAPAN = 'Japan (USA)'
MERGE = [   # new name, the dataset's pieces, ruling power, Wikipedia article
    ('British Raj', ['India', 'Pakistan', 'Bangladesh'], UK, 'British Raj'),
    ('Republic of China', ['China', 'Manchuria', 'Xinjiang', 'Taiwan'], None, 'Republic of China (1912–1949)'),
    ('French West Africa', ['Mali', 'Niger', 'Mauritania', 'Senegal', 'Guinea', 'Ivory Coast', 'Burkina Faso', 'Benin'], FR, 'French West Africa'),
    ('French Equatorial Africa', ['Chad', 'Central African Republic', 'Congo', 'Gabon'], FR, 'French Equatorial Africa'),
    ('Germany (France)', ['Germany (France)', 'Saar Protectorate'], FR, 'French occupation zone in Germany'),
    ('United States', ['United States'], None, 'United States'),
    ('Indonesia', ['Indonesia'], None, 'Indonesia'),
]
ALSO = [    # what the list of the 1930s maps does not have
    (['Israel'], 'Mandatory Palestine', UK, 'Mandatory Palestine'),
    (['Jordan'], 'Transjordan', UK, 'Emirate of Transjordan'),
    (['Zaire'], 'Belgian Congo', 'Belgium', 'Belgian Congo'),
    (['Rwanda'], 'Rwanda', 'Belgium', 'Kingdom of Rwanda'),
    (['Rhodesia'], 'Southern Rhodesia', UK, 'Southern Rhodesia'),
    (['Namibia'], 'South West Africa', SA, 'South West Africa'),
    (['South Africa'], SA, None, 'Union of South Africa'),
    (['Sri Lanka'], 'Ceylon', UK, 'British Ceylon'),
    (['Burma'], 'Burma', UK, 'British rule in Burma'),
    (['United Arab Emirates'], 'Trucial Oman', UK, 'Trucial States'),
    (['Kuwait'], 'Kuwait', UK, 'Sheikhdom of Kuwait'),
    (['Oman'], 'Muscat and Oman', UK, 'Muscat and Oman'),
    (['Jamaica (UK)'], 'Jamaica', UK, 'Colony of Jamaica'),
    (['Martinique (France)'], 'Martinique', FR, 'Martinique'),
    (['Guinea-Bissau (Portugal)'], 'Portuguese Guinea', PT, 'Portuguese Guinea'),
    (['Djibouti'], 'French Somaliland', FR, 'French Somaliland'),
    (['Somalia'], 'Italian Somaliland', UK, 'British Military Administration (Somaliland)'),
    (['Eritrea'], 'Eritrea', UK, 'British Military Administration in Eritrea'),
    (['Cyraneica (UK Lybia)'], 'Cyrenaica', UK, 'British Military Administration (Libya)'),
    (['Tripolitana (UK Lybia)'], 'Tripolitania', UK, 'British Military Administration (Libya)'),
    (['Fezzan (Frech Lybia)'], 'Fezzan', FR, 'Fezzan-Ghadames Military Territory'),
    (['Cameroon'], 'French Cameroons', FR, 'French Cameroon'),
    (['Southern Cameroon'], 'British Cameroons', UK, 'British Cameroon'),
    (['Dutch Guinea'], 'Netherlands New Guinea', NL, 'Dutch New Guinea'),
    (['Papua New Guinea'], 'Papua New Guinea', AU, 'Territory of Papua and New Guinea'),
]


def fix_1945(m, w):
    for new, names, power, title in MERGE:
        missing = [n for n in names if not has(m, n)]
        if missing:
            raise SystemExit(f'1945: no state named {missing}')
        g = m.geom(*names)
        m.drop(*names)
        add(m, new, g, power, title)
    done = set()
    for names, new, power, title in ALSO + NAMES:
        old = next((n for n in names if has(m, n)), None)
        if not old or new in done or new in ('Siam', 'Danzig'):
            continue
        done.add(new)
        m.rename(old, new, power)
        if not power:
            m.free(new)
        article(m, new, title)

    yemen = m.geom('Yemen')
    m.drop('Yemen')
    add(m, 'Kingdom of Yemen', yemen.intersection(NORTH_YEMEN), None, 'Kingdom of Yemen')
    add(m, 'Aden Protectorate', yemen.difference(NORTH_YEMEN), UK)
    borneo = take(m, BORNEO, ['Malaysia'])
    m.rename('Malaysia', 'Malaya', UK)
    article(m, 'Malaya', 'British Malaya')
    if not borneo.is_empty:
        add(m, 'North Borneo', borneo.intersection(NORTH_BORNEO), UK)
        add(m, 'Sarawak', borneo.difference(NORTH_BORNEO), UK, 'Raj of Sarawak')
    add(m, 'Portuguese Timor', take(m, east_timor_cut(), ['Indonesia']), PT)
    add(m, 'Sultanate of Zanzibar', w.geom('Sultanate of Zanzibar'), UK)
    add(m, 'Cyprus', take(m, w.geom(UK).buffer(0.01).intersection(fix_1945.cyprus), [UK]), UK, 'British Cyprus')
    for n, power in (('Solomon Islands', UK), ('New Caledonia', FR), ('New Hebrides', None), ('Gilbert and Ellice Islands', UK),
                     ('Guam', US), ('South Seas Mandate', US)):
        if not has(m, n):
            add(m, n, w.geom(n), power, 'New Hebrides' if n == 'New Hebrides' else None)
    setgeom(m, 'Switzerland', m.geom('Switzerland').difference(m.geom('France')))

    for power, names in RULED.items():
        m.subject(power, *[n for n in names if has(m, n) and n not in ('Eritrea', 'Italian Somaliland')])
    m.free('Egypt', 'Canada', AU, NZ, 'Greece', 'Iceland')
    for f in m.feats:
        p = f['properties']
        if p.get('SUBJECTO') == 'USA':
            p['SUBJECTO'] = p['PARTOF'] = US
    own_the_nameless(m, w, {JP: JAPAN, IT: 'Dodecanese Islands'})
    tidy(m)
    return m


def main():
    from build_late_1800s_maps import CYPRUS
    from shapely.geometry import shape
    from shapely.validation import make_valid
    from build_1914_map import DODECANESE
    fix_1945.cyprus = CYPRUS
    m, w = Map(load(ORIG / 'world_1945.geojson')), Map(load(BORDERS / 'world_1938.geojson'))
    isles = w.geom(IT).intersection(DODECANESE)
    add(m, 'Dodecanese Islands', isles, UK, 'Dodecanese')
    m = fix_1945(m, w)
    held = unary_union([make_valid(shape(f['geometry'])) for f in m.feats if f['properties'].get('NAME')])
    m.feats[:] = [f for f in m.feats if f['properties'].get('NAME') or make_valid(shape(f['geometry'])).difference(held).area > 1e-3]
    (BORDERS / 'world_1945.geojson').write_text(json.dumps(m.gj, ensure_ascii=False, separators=(',', ':')), encoding='utf-8', newline='')
    print(1945, len(m.feats), 'areas')


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    main()
