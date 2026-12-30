"""Correct the 1920 map, which historical-basemaps draws with later names and some wrong owners.

    python tools/build_1920_map.py

The map is shown for 1920-1929 and is put back to how the world stood at the end of 1920. Mandates
are shown under the power that had been given them; occupations and treaties that came to nothing are not:

- Turkey: the zones of the Treaty of Sevres, never ratified, are taken off (the dataset had southern
  Anatolia in Italy, the Straits blank, the north of the French zone in Syria and the east in Armenia).
  Smyrna and Eastern Thrace stay with Greece, which ran them until 1922.
- Russia: the USSR dates from December 1922. In its place stand the Russian SFSR, the Ukrainian,
  Byelorussian, Azerbaijani and Armenian Soviet republics, the Far Eastern Republic, and Georgia,
  independent until 1921. Northern Sakhalin, occupied by Japan until 1925, is Russian.
- China is one republic, with Manchuria and Xinjiang; Mongolia and Tibet ran their own affairs for
  most of the decade.
- Arabia: "Yemen" was the Aden Protectorate; Yemen and Asir are cut out of the Hejaz, which had
  swallowed them, and Transjordan and Kuwait out of Mesopotamia.
- Africa and the Pacific: South West Africa is apart from the Union of South Africa, Jubaland is
  still British (Italian from 1925), New Guinea and northern Borneo are divided as in 1914.
- Colonies carry the names they had then and the power that ruled them, shown on the card as "part of".

Most lines come from the dataset's own 1914 and 1945 maps. The untouched map is kept in
tools/mid_maps_sources/; running this again rebuilds the same file. Run build_1914_map.py first.
"""
import json
import pathlib
import sys

from shapely.geometry import shape, box
from shapely.ops import unary_union
from shapely.validation import make_valid

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from build_mid_maps import Map, load, BORDERS, ORIG, NORTH_YEMEN, east_timor_cut  # noqa: E402
from build_africa_maps import setgeom, settle  # noqa: E402
from build_1914_map import add, DODECANESE, GERMAN_NEW_GUINEA, NORTH_BORNEO, BORNEO  # noqa: E402
from patch_borders import clean, polys  # noqa: E402

UK, FR, PT, IT, ES, NL, US, BE, AU, NZ, SA = (
    'United Kingdom of Great Britain and Ireland', 'France', 'Portugal', 'Italy', 'Spain', 'Netherlands',
    'United States', 'Belgium', 'Australia', 'New Zealand', 'Union of South Africa')
RSFSR = 'Russian SFSR'

# old name: (name in 1920, ruling power or None, Wikipedia article)
NAMES = {
    'Malawi': ('Nyasaland', UK, 'Nyasaland'),
    'Botswana': ('Bechuanaland Protectorate', UK, 'Bechuanaland Protectorate'),
    'Lesotho': ('Basutoland', UK, 'Basutoland'),
    'Zambia': ('Northern Rhodesia', UK, 'Northern Rhodesia'),
    'Zimbabwe': ('Southern Rhodesia', UK, 'Southern Rhodesia'),
    'Tanzania, United Republic of': ('Tanganyika Territory', UK, 'Tanganyika Territory'),
    'Ghana': ('Gold Coast', UK, 'Gold Coast (British colony)'),
    'Gambia, The': ('Gambia', UK, 'Gambia Colony and Protectorate'),
    'Sudan': ('Anglo-Egyptian Sudan', UK, 'Anglo-Egyptian Sudan'),
    'Togo': ('French Togoland', FR, 'French Togoland'),
    'Madagascar (France)': ('Madagascar', FR, 'French Madagascar'),
    'Mozambique': ('Portuguese East Africa', PT, 'Portuguese Mozambique'),
    'Guinea-Bissau': ('Portuguese Guinea', PT, 'Portuguese Guinea'),
    'Zaire (Belgium)': ('Belgian Congo', BE, 'Belgian Congo'),
    'Rwanda (Belgium)': ('Rwanda', BE, 'Kingdom of Rwanda'),
    'Libya (IT)': ('Libya', IT, 'Italian Libya'),
    'Guyana': ('British Guiana', UK, 'British Guiana'),
    'Belize': ('British Honduras', UK, 'British Honduras'),
    'Suriname': ('Dutch Guiana', NL, 'Surinam (Dutch colony)'),
    'Netherlands Antilles': ('Curaçao and Dependencies', NL, 'Colony of Curaçao and Dependencies'),
    'Samoa': ('Western Samoa', NZ, 'Territory of Western Samoa'),
    'Mandatory Palestine (GB)': ('Mandatory Palestine', UK, 'Mandatory Palestine'),
    'Mesopotamia (GB)': ('Mandatory Iraq', UK, 'Mandatory Iraq'),
    'Syria (France)': ('Syria and Lebanon', FR, 'Mandate for Syria and the Lebanon'),
    "Emirate of Bin Shal'an": ('Emirate of Nejd and Hasa', None, 'Emirate of Nejd and Hasa'),
    'Iran': ('Persia', None, 'Qajar Iran'),
    'Yugoslavia': ('Kingdom of Serbs, Croats and Slovenes', None, 'Kingdom of Yugoslavia'),
    'Ukraine': ('Ukrainian SSR', None, 'Ukrainian Soviet Socialist Republic'),
    'White Russia': ('Byelorussian SSR', None, 'Byelorussian Soviet Socialist Republic'),
    'Far Eastern SSR': ('Far Eastern Republic', None, 'Far Eastern Republic'),
}
RULED = {
    UK: ['Sierra Leone', 'Uganda', 'Kenya', 'Nigeria', 'Swaziland', 'Egypt', 'British Somaliland', 'Ceylon', 'Brunei',
         'British Raj', 'Hong Kong', 'Fiji', 'Tonga', 'Qatar', 'Trucial Oman', 'Muscat and Oman', 'Canada', 'Australia',
         'New Zealand', 'Union of South Africa', 'Dominion of Newfoundland', 'Jamaica', 'Trinidad', 'Bahamas',
         'Turks and Caicos Islands', 'Antigua and Barbuda', 'Barbados', 'Dominica', 'Grenada', 'Montserrat', 'Anguilla',
         'Saint Kitts and Nevis', 'Saint Lucia', 'Saint Vincent and the Grenadines'],
    FR: ['Algeria', 'Tunisia', 'Morocco', 'French West Africa', 'French Equatorial Africa', 'French Cameroons',
         'French Somaliland', 'French Guiana', 'Martinique', 'Guadeloupe', 'Saint Martin', 'Saint Barthelemy',
         'Wallis and Futuna Islands'],
    PT: ['Angola'],
    IT: ['Eritrea', 'Italian Somaliland'],
    ES: ['Spanish Morocco', 'Spanish Sahara', 'Rio De Oro', 'Spanish Guinea'],
    NL: ['Dutch East Indies'],
    US: ['Philippines', 'Puerto Rico', 'American Samoa', 'United States Virgin Islands'],
    BE: ['Burundi'],
    NZ: ['Niue'],
}
HATAY = box(35.6, 35.7, 36.75, 36.95)               # Syrian until 1938
ASIR = box(38, 17.35, 43.7, 19.8)


def cut(m, hosts, piece):
    """Take `piece` out of the named states and return what was there."""
    got = []
    for n in hosts:
        g = m.geom(n)
        part = clean(g.intersection(piece), 0.01)
        if part is not None:
            got.append(part)
            setgeom(m, n, clean(g.difference(part), 0.0003))      # small islands stay
    return unary_union(got)


def fix_1920(src, src1914, m1914, m1945):
    m, old, now = Map(src), src1914.geom, m1914.geom
    everything = unary_union([make_valid(shape(f['geometry'])) for f in m.feats])

    # Russia: the dataset draws one USSR over everything and a second one cut to its neighbours
    ussr = sorted(m.named('USSR'), key=lambda f: -make_valid(shape(f['geometry'])).area)
    m.feats.remove(ussr[0])
    m.merge(RSFSR, ['USSR', 'South Russia'])
    sakhalin = cut(m, ['Empire of Japan'], old('Sakhalin (RU)'))
    setgeom(m, RSFSR, unary_union([m.geom(RSFSR), sakhalin]))

    # Turkey, the Caucasus and Persia
    turkey = m1945.geom('Turkey').difference(HATAY).difference(m.geom('Greece'))
    zones = [f for f in m.named('Italy') if shape(f['geometry']).centroid.x > 25]
    straits = [f for f in m.feats if not f['properties'].get('NAME') and f.get('geometry')
               and box(25.5, 39, 31, 42).contains(shape(f['geometry']))]
    caucasus = unary_union([m.geom('Armenia'), m.geom('Azerbaijan')])
    loose = unary_union([m.geom('Ottoman Sultanate'), caucasus, m.geom('Syria (France)').intersection(turkey),
                         m.geom('Mesopotamia (GB)').intersection(turkey),
                         *[make_valid(shape(f['geometry'])) for f in zones + straits]])
    rhodes = unary_union([p for p in polys(loose) if p.area < 0.4 and DODECANESE.contains(p.representative_point())])
    loose = loose.difference(rhodes)
    m.feats[:] = [f for f in m.feats if f not in zones and f not in straits]
    setgeom(m, IT, unary_union([m.geom(IT), rhodes]))
    m.drop('Ottoman Sultanate', 'Armenia', 'Azerbaijan')
    for n in ('Syria (France)', 'Mesopotamia (GB)'):
        setgeom(m, n, clean(m.geom(n).difference(turkey), 0.02))
    parts = []
    for name, g, wiki in (('Armenian SSR', old('Armenia'), 'Armenian Soviet Socialist Republic'),
                          ('Azerbaijan SSR', old('Azerbaijan'), 'Azerbaijan Soviet Socialist Republic')):
        parts.append(name)
        add(m, name, g.difference(m.geom('Georgia')), None, wiki)
    persia = loose.intersection(old('Persia'))
    setgeom(m, 'Iran', unary_union([m.geom('Iran'), persia]))
    add(m, 'Ottoman Empire', clean(loose.difference(unary_union([persia, m.geom('Georgia', RSFSR, *parts)])), 0.05), None)
    m.free('Georgia')
    m.named('Georgia')[0]['properties']['wikipedia'] = 'https://en.wikipedia.org/wiki/Democratic_Republic_of_Georgia'

    # China and Indochina
    m.merge('Republic of China', ['Chinese Warlords', 'Manchuria', 'Xinjiang'])
    m.named('Republic of China')[0]['properties']['wikipedia'] = 'https://en.wikipedia.org/wiki/Republic_of_China_(1912–1949)'
    m.merge('French Indochina', ['French Indo-China', 'Annam', 'Cochin China'], FR)
    m.named('French Indochina')[0]['properties']['wikipedia'] = 'https://en.wikipedia.org/wiki/French_Indochina'

    # Arabia
    m.rename('Yemen', 'Aden Protectorate', UK)
    m.named('Aden Protectorate')[0]['properties']['wikipedia'] = 'https://en.wikipedia.org/wiki/Aden_Protectorate'
    yemen = cut(m, ['Hejaz', 'Aden Protectorate', "Emirate of Bin Shal'an"], NORTH_YEMEN.intersection(box(40, 12, 48, 17.35)))
    add(m, 'Kingdom of Yemen', yemen)
    add(m, 'Emirate of Asir', cut(m, ['Hejaz'], ASIR))
    jordan = m1945.geom('Jordan').difference(m.geom('Mandatory Palestine (GB)'))
    add(m, 'Transjordan', cut(m, ['Mesopotamia (GB)', 'Syria (France)'], jordan), UK, 'Emirate of Transjordan')
    for host, area, to in (('Mesopotamia (GB)', box(34, 28, 38, 34), 'Transjordan'), ('Hejaz', box(40, 12, 46, 17.4), 'Aden Protectorate'),
                           ('Hejaz', box(43.6, 17.3, 46, 19.8), "Emirate of Bin Shal'an")):
        scrap = cut(m, [host], area)
        setgeom(m, to, unary_union([m.geom(to), scrap]).buffer(0))
    add(m, 'Kuwait', cut(m, ['Mesopotamia (GB)', "Emirate of Bin Shal'an"], now('Kuwait')), UK, 'Emirate of Kuwait')

    # Africa
    add(m, 'South West Africa', cut(m, [SA], now('German South-West Africa')), SA)
    jubaland = cut(m, ['Italian Somaliland'], now('British East Africa'))
    setgeom(m, 'Kenya', unary_union([m.geom('Kenya'), jubaland]))
    m.named('Kenya')[0]['properties']['wikipedia'] = 'https://en.wikipedia.org/wiki/Kenya_Colony'
    add(m, 'Sultanate of Zanzibar', now('Sultanate of Zanzibar'), UK)

    # New Guinea and Borneo
    guinea, malaya = m.geom('Papua New Guinea'), m.geom('Malaysia')
    m.drop('Papua New Guinea', 'Malaysia')
    add(m, 'Territory of New Guinea', guinea.intersection(GERMAN_NEW_GUINEA), AU)
    add(m, 'Territory of Papua', guinea.difference(GERMAN_NEW_GUINEA), AU)
    borneo = malaya.intersection(BORNEO)
    add(m, 'Malaya', malaya.difference(BORNEO), UK, 'British Malaya')
    add(m, 'North Borneo', borneo.intersection(NORTH_BORNEO), UK)
    add(m, 'Sarawak', borneo.difference(NORTH_BORNEO), UK, 'Raj of Sarawak')

    # Europe
    m.merge('Germany', ['Germany', 'East Prussia'])
    m.merge('United States', ['United States'])

    # islands without an owner, and three the dataset left out
    for f in [f for f in m.feats if not f['properties'].get('NAME') and f.get('geometry')]:
        g = make_valid(shape(f['geometry']))
        c = g.representative_point()
        if c.y < -60 or g.area > 20:
            continue                                            # Antarctica, the desert north of Hail
        to = (RSFSR if c.x > 60 else 'Sweden' if c.x > 17 else IT if c.x > 10 else 'Denmark' if c.y > 61.2 else UK)
        m.feats.remove(f)
        setgeom(m, to, unary_union([m.geom(to), g]))
    isles = now('Greece').difference(everything.buffer(0.03))
    setgeom(m, 'Greece', unary_union([m.geom('Greece'), clean(isles, 0.03)]))
    setgeom(m, 'Mexico', unary_union([m.geom('Mexico'), now('Mexico').difference(everything)]).buffer(0))

    for was, (new, subject, wiki) in NAMES.items():
        if not m.named(was):
            raise SystemExit(f'1920: no state named {was}')
        m.rename(was, new, subject)
        m.named(new)[0]['properties']['wikipedia'] = 'https://en.wikipedia.org/wiki/' + wiki.replace(' ', '_')
    for power, names in RULED.items():
        missing = [n for n in names if not m.named(n)]
        if missing:
            raise SystemExit(f'1920: no state named {missing}')
        m.subject(power, *names)
    m.named(RSFSR)[0]['properties']['wikipedia'] = 'https://en.wikipedia.org/wiki/Russian_Soviet_Federative_Socialist_Republic'

    # slivers between lines taken from different maps
    held = unary_union([make_valid(shape(f['geometry'])) for f in m.feats])
    settle(m, everything.difference(held))
    m.carve('Dutch East Indies', east_timor_cut(), 'Portuguese Timor', PT)
    return m


def main():
    keep = ORIG / 'world_1920.geojson'
    if not keep.exists():
        keep.write_bytes((BORDERS / 'world_1920.geojson').read_bytes())
    m = fix_1920(load(keep), Map(load(ORIG / 'world_1914.geojson')), Map(load(BORDERS / 'world_1914.geojson')),
                 Map(load(ORIG / 'world_1945.geojson')))
    (BORDERS / 'world_1920.geojson').write_text(json.dumps(m.gj, ensure_ascii=False, separators=(',', ':')), encoding='utf-8', newline='')
    print(1920, len(m.feats), 'areas')


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    main()
