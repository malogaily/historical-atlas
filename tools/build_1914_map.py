"""Correct the 1914 map, which historical-basemaps draws with later names and some wrong owners.

    python tools/build_1914_map.py

The map is shown for 1914-1919 and is put back to how the world stood on the eve of the First World
War, July 1914:

- British and Italian Somaliland were the wrong way round, and Jubaland was British until 1925.
- Georgia, Armenia, Azerbaijan and northern Sakhalin were part of the Russian Empire.
- Kars, Ardahan, Artvin and Igdir had been Russian since 1878. Eastern Thrace, with Edirne and the European
  side of Istanbul, was Ottoman again since 1913; the dataset gave it to Bulgaria.
- The Manchu (Qing) dynasty had fallen in 1912: China was a republic and still ruled Xinjiang.
- Chad belonged to French Equatorial Africa. Darfur governed itself until 1916.
- Crete and the Aegean islands were Greek, the Dodecanese was held by Italy.
- New Guinea was German in the north and Australian in the south; northern Borneo was Sarawak and
  North Borneo, not Malaya; "British Protectorate" was Oman, the Trucial Coast and Aden's hinterland.
- Colonies carry the names they had then and the power that ruled them, shown on the card as "part of".

Most lines come from the dataset's own 1920 map. Drawn here by hand, roughly: the 1878 line west of
Kars, the New Guinea and Borneo lines, and Darfur (from build_africa_maps.py). The untouched map is kept in
tools/mid_maps_sources/; running this again rebuilds the same file. Run build_africa_maps.py first:
Zanzibar's islands are taken from its 1900 map.
"""
import json
import pathlib
import sys

from shapely.geometry import shape, Polygon, box
from shapely.ops import unary_union
from shapely.validation import make_valid

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from build_mid_maps import Map, load, BORDERS, ORIG, east_timor_cut  # noqa: E402
from build_africa_maps import DARFUR, setgeom, settle  # noqa: E402
from patch_borders import clean  # noqa: E402

UK, FR, DE, PT, IT, ES, NL, US, RU, DK = (
    'United Kingdom of Great Britain and Ireland', 'France', 'German Empire', 'Portugal', 'Kingdom of Italy', 'Spain',
    'Netherlands', 'United States', 'Russian Empire', 'Denmark')

# old name: (name in 1914, ruling power or None, Wikipedia article)
NAMES = {
    'Malawi': ('Nyasaland', UK, 'Nyasaland'),
    'Botswana': ('Bechuanaland Protectorate', UK, 'Bechuanaland Protectorate'),
    'Lesotho': ('Basutoland', UK, 'Basutoland'),
    'South Africa': ('Union of South Africa', UK, 'Union of South Africa'),
    'Djibouti': ('French Somaliland', FR, 'French Somaliland'),
    'Mozambique': ('Portuguese East Africa', PT, 'Portuguese Mozambique'),
    'Madagascar (France)': ('Madagascar', FR, 'French Madagascar'),
    'German E. Africa (Tanganyika)': ('German East Africa', DE, 'German East Africa'),
    'Gambia, The': ('Gambia', UK, 'Gambia Colony and Protectorate'),
    'Abyssinia': ('Ethiopia', None, 'Ethiopian Empire'),
    'Guyana': ('British Guiana', UK, 'British Guiana'),
    'Belize': ('British Honduras', UK, 'British Honduras'),
    'Suriname': ('Dutch Guiana', NL, 'Surinam (Dutch colony)'),
    'Netherlands Antilles': ('Curaçao and Dependencies', NL, 'Colony of Curaçao and Dependencies'),
    'United States Virgin Islands': ('Danish West Indies', DK, 'Danish West Indies'),
    'Samoa': ('German Samoa', DE, 'German Samoa'),
}
RULED = {
    UK: ['Sierra Leone', 'Uganda', 'Swaziland', 'Ceylon', 'Malaya', 'Brunei', 'Fiji', 'Tonga', 'Malta', 'British Raj',
         'Hong Kong', 'Canada', 'Australia', 'New Zealand', 'Antigua and Barbuda', 'Barbados', 'Dominica', 'Grenada',
         'Montserrat', 'Anguilla', 'Saint Kitts and Nevis', 'Saint Lucia', 'Saint Vincent and the Grenadines',
         'Niue', 'Anglo-Egyptian Sudan', 'Egypt'],
    FR: ['Tunisia', 'Morocco', 'Algeria', 'French West Africa', 'French Guiana', 'Martinique', 'Guadeloupe',
         'Saint Martin', 'Saint Barthelemy', 'Wallis and Futuna Islands'],
    DE: ['Togoland', 'Kamerun', 'German South-West Africa'],
    PT: ['Portuguese Guinea', 'Angola'],
    IT: ['Eritrea', 'Libya'],
    ES: ['Spanish Morocco', 'Spanish Sahara', 'Rio De Oro', 'Spanish Guinea'],
    NL: ['Netherlands Indies'],
    US: ['Philippines', 'Puerto Rico', 'American Samoa'],
    RU: ['Grand Duchy of Finland'],
    DK: ['Iceland'],
    'Belgium': ['Belgian Congo'],
}
# Germany's part of New Guinea: the mainland north of the 1885 line, and the Bismarck Archipelago
GERMAN_NEW_GUINEA = Polygon([(140, -5), (141, -5), (144, -6), (147, -8), (148.6, -8), (149.5, -7.2), (157, -7.2), (157, 0), (140, 0)])
NORTH_BORNEO = Polygon([(115.3, 8), (115.4, 4.95), (115.65, 4.3), (115.6, 3.8), (120, 3.8), (120, 8)])
BORNEO = box(109, 0, 120, 8)
# the Russian side of the 1878 border, from the Black Sea west of Batumi to Great Ararat
KARS = Polygon([(41.42, 41.55), (41.4, 41.36), (41.62, 41.2), (41.55, 40.98), (41.85, 40.85), (41.75, 40.62), (42.02, 40.45),
                (42.3, 40.3), (42.38, 40.12), (42.62, 39.98), (43.1, 39.88), (43.6, 39.93), (43.95, 39.75), (44.3, 39.7),
                (45.2, 39.4), (45.2, 42), (41.42, 42)])
DODECANESE = Polygon([(26.2, 37.45), (27.6, 37.45), (28.6, 36.6), (28.6, 35.7), (27.9, 35.7), (26.9, 35.2), (26.2, 36.3)])


LORRAINE = Polygon([(5.9, 49.6), (6.0, 49.1), (6.25, 48.9), (6.75, 48.65), (7.1, 48.5), (7.05, 48.1), (6.9, 47.75), (7.1, 47.45),
                    (7.8, 47.4), (8.5, 49.1), (7.4, 49.4), (6.4, 49.65)])


def bessarabia(m1945):
    """Between the Prut and the Dniester: Russian from 1812 (the south again from 1878) to 1918."""
    return m1945.geom('USSR').buffer(0.01).intersection(box(26.5, 45, 31, 48.7)).union(box(26.42, 48.27, 28.6, 49))   # with Khotyn


def add(m, name, geom, subject=None, wiki=None):
    m.add(name, geom, None, subject)
    p = m.feats[-1]['properties']
    p['BORDERPRECISION'] = 1
    p['wikipedia'] = 'https://en.wikipedia.org/wiki/' + (wiki or name).replace(' ', '_')


def move(m, piece, host, to, least=0.05):
    """Hand land from one state to another."""
    piece = clean(m.geom(host).intersection(piece), 0.02)
    setgeom(m, host, clean(m.geom(host).difference(piece), least))
    setgeom(m, to, unary_union([m.geom(to), piece]))


def nameless(m):
    """Islands the dataset leaves without an owner."""
    out = []
    for f in m.feats:
        if f['properties'].get('NAME') or not f.get('geometry'):
            continue
        g = make_valid(shape(f['geometry']))
        c = g.representative_point()
        if c.y < -60:
            continue                                            # Antarctica
        to = ('Denmark' if c.y > 61.2 and c.x < -5 else UK if c.y > 50 else
              'Kingdom of Italy' if DODECANESE.contains(c) else 'Greece')
        out.append((f, g, to))
    return out


def fix_1914(src, m1900, m1920, m1945):
    m, h = Map(src), m1920.geom

    # Africa
    north, south = m.geom('Italian Somaliland'), m.geom('British Somaliland')
    m.drop('Italian Somaliland', 'British Somaliland')
    add(m, 'British Somaliland', north, UK, 'British Somaliland')
    add(m, 'Italian Somaliland', clean(south.difference(m.geom('British East Africa')), 0.02), IT, 'Italian Somaliland')
    move(m, h('French Equatorial Africa'), 'French West Africa', 'French Equatorial Africa')
    m.carve('Anglo-Egyptian Sudan', DARFUR, 'Darfur')
    m.feats[-1]['properties']['wikipedia'] = 'https://en.wikipedia.org/wiki/Sultanate_of_Darfur'
    add(m, 'Sultanate of Zanzibar', m1900.geom('Sultanate of Zanzibar'), UK)
    east = m.geom('German E. Africa (Tanganyika)')
    for new, old in (('Rwanda', 'Rwanda (Belgium)'), ('Burundi', 'Burundi')):
        piece = clean(east.intersection(h(old)), 0.05)
        east = east.difference(piece)
        add(m, new, piece, DE, f'Kingdom of {new}')
    setgeom(m, 'German E. Africa (Tanganyika)', clean(east, 0.05))

    # Russia and China
    m.merge(RU, [RU, 'Georgia', 'Armenia', 'Azerbaijan', 'Sakhalin (RU)'])
    move(m, KARS, 'Ottoman Empire', RU)
    move(m, m1945.geom('Turkey').buffer(0.05).intersection(box(26, 39.9, 29.5, 42.3)), 'Bulgaria', 'Ottoman Empire')
    move(m, bessarabia(m1945), 'Romania', RU, 0.0003)
    move(m, LORRAINE, 'France', 'German Empire', 0.0003)
    china = m.geom('Manchu Empire', 'Xinjiang')
    m.drop('Manchu Empire', 'Xinjiang')
    add(m, 'Republic of China', china, None, 'Republic of China (1912–1949)')

    # Arabia
    coast = m.geom('British Protectorate')
    nejd = [p for p in m.named('Arabia (Nejd)')]
    musandam = min(nejd, key=lambda f: shape(f['geometry']).area)
    coast = unary_union([coast, make_valid(shape(musandam['geometry']))])
    main_nejd = make_valid(shape(max(nejd, key=lambda f: shape(f['geometry']).area)['geometry']))
    m.drop('British Protectorate', 'Arabia (Nejd)')
    trucial, oman = coast.intersection(h('Trucial Oman')), coast.intersection(h('Muscat and Oman'))
    aden = coast.intersection(h('Yemen'))
    add(m, 'Trucial Oman', clean(trucial, 0.02), UK, 'Trucial States')
    add(m, 'Muscat and Oman', clean(oman, 0.02), UK)
    add(m, 'Aden Protectorate', clean(aden, 0.02), UK)
    hail = clean(main_nejd.intersection(h('Hail')), 0.05)
    add(m, 'Hail', hail, None, 'Emirate of Jabal Shammar')
    add(m, 'Emirate of Nejd and Hasa', main_nejd.difference(hail), None)
    settle_in(m, coast, ['Trucial Oman', 'Muscat and Oman', 'Aden Protectorate'])

    # New Guinea and Borneo
    guinea = m.geom('Papua New Guinea')
    m.drop('Papua New Guinea')
    add(m, 'German New Guinea', guinea.intersection(GERMAN_NEW_GUINEA), DE)
    add(m, 'Territory of Papua', guinea.difference(GERMAN_NEW_GUINEA), 'Australia')
    malaya = m.geom('Malaya')
    borneo = malaya.intersection(BORNEO)
    setgeom(m, 'Malaya', malaya.difference(BORNEO))
    add(m, 'North Borneo', borneo.intersection(NORTH_BORNEO), UK)
    add(m, 'Sarawak', borneo.difference(NORTH_BORNEO), UK, 'Raj of Sarawak')

    m.carve('Netherlands Indies', east_timor_cut(), 'Portuguese Timor', PT)

    # islands without an owner
    for f, g, to in nameless(m):
        m.feats.remove(f)
        setgeom(m, to, unary_union([m.geom(to), g]))

    for old, (new, subject, wiki) in NAMES.items():
        if not m.named(old):
            raise SystemExit(f'1914: no state named {old}')
        m.rename(old, new, subject)
        m.named(new)[0]['properties']['wikipedia'] = 'https://en.wikipedia.org/wiki/' + wiki.replace(' ', '_')
    for power, names in RULED.items():
        missing = [n for n in names if not m.named(n)]
        if missing:
            raise SystemExit(f'1914: no state named {missing}')
        m.subject(power, *names)
    m.free(RU, IT)
    for f in m.feats:
        p = f['properties']
        for k in ('SUBJECTO', 'PARTOF'):
            p[k] = {'United Kingdom': UK, 'Russia': RU, 'Italy': IT, 'British Empire': UK}.get(p.get(k), p.get(k))
        if p.get('SUBJECTO') and p['SUBJECTO'] != p['NAME']:
            p['PARTOF'] = p['SUBJECTO']
    return m


def settle_in(m, land, names):
    """Slivers of `land` that the pieces cut from it left over join the piece they touch."""
    others = [f for f in m.feats if f['properties'].get('NAME') not in names]
    part = Map({'features': []})
    part.gj['features'] = [f for f in m.feats if f['properties'].get('NAME') in names]
    settle(part, land.difference(part.geom(*names)))
    m.gj['features'] = others + part.gj['features']


def main():
    keep = ORIG / 'world_1914.geojson'
    if not keep.exists():
        keep.write_bytes((BORDERS / 'world_1914.geojson').read_bytes())
    m = fix_1914(load(keep), Map(load(BORDERS / 'world_1900.geojson')), Map(load(ORIG / 'world_1920.geojson')),
                 Map(load(ORIG / 'world_1945.geojson')))
    (BORDERS / 'world_1914.geojson').write_text(json.dumps(m.gj, ensure_ascii=False, separators=(',', ':')), encoding='utf-8', newline='')
    print(1914, len(m.feats), 'areas')


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    main()
