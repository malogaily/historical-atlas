"""The border maps between 1880 and 1914 that historical-basemaps does not have.

    python tools/build_colonial_years_maps.py

Each map stands for the end of its year and is made from the map before it. Nothing is drawn anew: the peoples and
states of the 1880 map pass to the colonies of the 1900 map, in the shapes those have there, in the year the colony
or protectorate was set up over them; from 1900 on the shapes come from the 1914 map. A date is that of the treaty,
annexation or conquest usually given; real control of the interior often came later.

Run it after build_war_years_maps.py (which corrects the 1914 map). Running it again gives the same files.
"""
import json
import pathlib
import sys

from shapely.geometry import box, shape
from shapely.ops import unary_union
from shapely.validation import make_valid

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from build_mid_maps import Map, load, BORDERS, ROOT, rounded  # noqa: E402
from build_africa_maps import settle  # noqa: E402
from build_late_1800s_maps import add, article, has, setgeom, solid, take, tidy  # noqa: E402
from build_war_years_maps import give, rename, settled  # noqa: E402

UK, FR, DE, PT, IT, ES, US = ('United Kingdom of Great Britain and Ireland', 'France', 'Germany', 'Portugal', 'Italy', 'Spain',
                              'United States of America')
GREY = None                                                 # land where the map records no state
WORLD = box(-180, -60, 180, 90)


def claim(m, to, target, hosts, power=None, title=None, inside=WORLD, called=None):
    """The part of `target`'s shape for `to` that the hosts hold (GREY: that nobody holds) goes to it."""
    region = target.geom(to).intersection(inside)
    name, pieces = called or to, []
    names = [h for h in hosts if h and has(m, h)]
    if names:
        pieces.append(take(m, region, names))
    if GREY in hosts:
        for f in [f for f in m.feats if not f['properties'].get('NAME') and f.get('geometry')]:
            g = make_valid(shape(f['geometry']))
            if g.area > 5000 or not g.intersects(region):
                continue                                    # Antarctica
            pieces.append(solid(g.intersection(region)))
            rest = solid(g.difference(region))
            if rest.area > 1e-3:
                f['geometry'] = rounded(rest)
            else:
                m.feats.remove(f)
    piece = unary_union([p for p in pieces if not p.is_empty])
    if piece.is_empty:
        print(f'nothing for {name} from {hosts}')
        return
    if has(m, name):
        setgeom(m, name, unary_union([m.geom(name), piece]))
    else:
        add(m, name, piece, power, title or name)
        if not title:                                       # the article the finished map has
            link = target.named(to)[0]['properties'].get('wikipedia')
            m.feats[-1]['properties'].pop('wikipedia', None)
            if link:
                m.feats[-1]['properties']['wikipedia'] = link


def sweep(m, first, *names):
    """What is left of a state after its land was shared out: crumbs go to the neighbours."""
    for n in names:
        if has(m, n) and m.geom(n).area < 0.12 * first.geom(n).area:
            rest = m.geom(n)
            m.drop(n)
            settle(m, rest)


def maps_1881_1899(m80, m00):
    m, c = Map(m80.gj), lambda to, *hosts, **k: claim(m, to, m00, hosts, **k)
    g00 = m00.geom

    m.subject(FR, 'Tunisia')
    c('Greece', 'Ottoman Empire')                                           # Thessaly
    c('Russian Empire', 'Turkmen tribes', inside=box(50, 34, 60, 43))       # Geok Tepe
    give(m, 'Cape Colony', m.geom('Griqualand West'), hosts=['Griqualand West'])
    tidy(m)
    yield 1881, Map(m.gj)

    m.subject(FR, 'Annam')
    for to in ('Argentina', 'Chile'):
        c(to, 'Mapuche')
    c('Peru', 'Chile')
    sweep(m, m80, 'Mapuche')
    tidy(m)
    yield 1883, Map(m.gj)

    c('German South-West Africa', 'Nama', 'Khoisan', GREY, power=DE)
    c('Togoland', 'Ewe', GREY, power=DE)
    c('Kamerun', 'Fang', 'Calabar', power=DE)
    c('British Somaliland', 'Harer (Egypt)', 'Somali clans', 'Majeerteen Sultanate', power=UK)
    c('German New Guinea', 'Papuans', power=DE)
    c('British New Guinea', 'Papuans', power=UK)
    for to in ('Argentina', 'Chile'):
        c(to, 'Pampas cultures', 'Patagonian shellfish and marine mammal hunters')
    c('Russian Empire', 'Turkmen tribes')                                   # Merv
    sweep(m, m80, 'Papuans', 'Pampas cultures', 'Patagonian shellfish and marine mammal hunters', 'Turkmen tribes', 'Nama')
    tidy(m)
    yield 1884, Map(m.gj)

    # 1885: the Berlin Conference; the Mahdi takes Khartoum
    c('Congo Free State', 'Congo', 'Teke', 'Yaka', 'Mongo', GREY)
    rename(m, 'Gabon', 'French Congo')
    c('French Congo', 'Kingdom of Loango', 'Teke', 'Fang', 'Congo', GREY, inside=box(5, -6, 20, 5))
    c('Kamerun', GREY)
    c('German South-West Africa', 'Herero', 'Tawana')
    c('Bechuanaland Protectorate', 'Ngwato', 'Tswana chiefdoms', 'Tawana', 'Khoisan', GREY, power=UK)
    c('Cape Colony', 'Khoisan', 'Tswana chiefdoms', GREY)
    c('Southern Nigeria Protectorate', 'Calabar', 'Opobo', 'Ato trading confederacy', GREY, power=UK,
      title='Niger Coast Protectorate', called='Niger Coast Protectorate')
    c('Rio De Oro', 'Sahrawi tribes', power=ES)
    c('Sierra Leone', 'Liberia')
    c('Bulgaria', 'Eastern Rumelia', 'Ottoman Empire', inside=box(23.5, 41, 28.5, 43.2))
    sweep(m, m80, 'Eastern Rumelia', 'Kingdom of Loango', 'Teke', 'Mongo', 'Khoisan', 'Ngwato', 'Tswana chiefdoms', 'Tawana', 'Herero',
          'Calabar', 'Opobo', 'Ato trading confederacy')
    c('Eritrea', 'Egypt', power=IT, title='Italian Eritrea', called='Massawa')
    sudan = solid(m.geom('Egypt').intersection(box(20, 0, 42, 22)))
    give(m, 'Mahdist State', sudan, hosts=['Egypt'])
    rename(m, 'Harer (Egypt)', 'Emirate of Harar')
    tidy(m)
    yield 1885, Map(m.gj)

    c('British Raj', 'Burma')
    sweep(m, m80, 'Burma')
    c('German East Africa', 'Maasai', 'Nguni', GREY, power=DE)
    rename(m, 'Angola (Portugal)', 'Angola', 'Portuguese Angola')
    c('Angola', GREY)
    c('Portuguese Guinea', 'Futa Jalon', GREY)
    tidy(m)
    yield 1886, Map(m.gj)

    m.subject(UK, 'Zululand')
    m.subject(FR, 'Wallis and Futuna Islands')
    m.merge('French Indochina', ['Annam', 'Cambodia', 'Cochin China'], FR)
    article(m, 'French Indochina', 'French Indochina')
    c('Ethiopia', 'Emirate of Harar', 'Oromo', inside=box(30, 7.5, 50, 16))
    sweep(m, m, 'Emirate of Harar')
    tidy(m)
    yield 1887, Map(m.gj)

    c('British East Africa', 'Maasai', 'Turkana', GREY, power=UK)
    c('French Somaliland', 'Awsa', power=FR)
    sweep(m, m80, 'Maasai')
    m.subject(UK, 'Sarawak')
    m.subject('Chile', 'Rapa Nui')
    c('Aden Protectorate', 'Hadramaut')
    sweep(m, m80, 'Hadramaut')
    tidy(m)
    yield 1888, Map(m.gj)

    rename(m, 'Empire of Brazil', 'Brazil')
    c('Italian Somaliland', 'Majeerteen Sultanate', 'Somali clans', 'Sultanate of the Geledi', 'Emirate of Harar', power=IT)
    c('British East Africa', 'Sultanate of the Geledi', 'Somali clans')
    sweep(m, m80, 'Majeerteen Sultanate', 'Sultanate of the Geledi', 'Emirate of Harar')
    tidy(m)
    yield 1889, Map(m.gj)

    # 1890: the Heligoland-Zanzibar Treaty and the Company's column in Mashonaland
    c('German East Africa', 'Sultanate of Zanzibar', 'Kingdom of Karagwe', 'Yao')
    c('British East Africa', 'Sultanate of Zanzibar')
    m.subject(UK, 'Sultanate of Zanzibar')
    sweep(m, m80, 'Kingdom of Karagwe')
    rename(m, 'Massawa', 'Eritrea', 'Italian Eritrea')
    c('Rhodesia', 'Shona', 'Lozi', GREY, power=UK, title='Company rule in Rhodesia')
    c('French West Africa', 'Tukular Caliphate', power=FR, title='French Sudan', called='French Sudan')
    give(m, 'Senegal (FR)', m.geom('Futa Toro'), hosts=['Futa Toro'])
    sweep(m, m80, 'Tukular Caliphate')
    tidy(m)
    yield 1890, Map(m.gj)

    rename(m, 'Mozambique', 'Portuguese East Africa', 'Portuguese Mozambique')
    c('Portuguese East Africa', 'Makua', 'Yao', 'Chewa', 'Shona', GREY)
    c('British Central Africa Protectorate', 'Ngoni', 'Chewa', 'Yao', GREY, power=UK)
    c('Angola', 'Nganguela', 'Chokwe', 'Lunda', 'Kingdom of Kasanje', 'Yaka', 'Congo', 'Lozi')
    c('Congo Free State', 'Yeke', 'Lozi')
    c('Rhodesia', 'Yeke', 'Nganguela', 'Chewa')
    sweep(m, m80, 'Makua', 'Yao', 'Chewa', 'Shona', 'Nganguela', 'Chokwe', 'Kingdom of Kasanje', 'Yaka', 'Congo', 'Yeke', 'Lozi')
    m.merge('Hail', ['Hail', 'Nejd'])
    tidy(m)
    yield 1891, Map(m.gj)

    m.subject(UK, 'Trucial Oman')
    c('Liberia', 'Kru', GREY)
    tidy(m)
    yield 1892, Map(m.gj)

    c('French Indochina', 'Rattanakosin Kingdom')                           # Laos
    c('Rhodesia', 'Ndebele')
    c('Bechuanaland Protectorate', 'Ndebele')
    c('Lagos', 'Ibadan', 'Oyo', GREY)
    c('Congo Free State', 'Sultanate of Utetera', 'Luba', 'Lunda', 'Azandes', 'Mangbetu')
    c('German East Africa', 'Mirambo Unyanyembe Ukimbu')
    c('French West Africa', 'Baoulé', 'Kru', called='Ivory Coast')
    sweep(m, m80, 'Ndebele', 'Ibadan', 'Sultanate of Utetera', 'Luba', 'Lunda', 'Mangbetu', 'Mirambo Unyanyembe Ukimbu', 'Baoulé', 'Kru')
    tidy(m)
    yield 1893, Map(m.gj)

    c('Uganda', 'Buganda', 'Busoga', GREY, power=UK)
    sweep(m, m80, 'Buganda', 'Busoga')
    c('French West Africa', 'Dahomey', 'Cotonou', power=FR, title='French Dahomey', called='French Dahomey')
    c('Togoland', 'Dahomey')
    sweep(m, m80, 'Dahomey', 'Cotonou')
    c('French Congo', 'Banda', 'Gbaya', GREY)
    c('Kamerun', 'Gbaya')
    sweep(m, m80, 'Banda', 'Gbaya')
    c('Ethiopia', 'Kingdom of Wolaita', 'Kingdom of Jimma')
    sweep(m, m80, 'Kingdom of Wolaita', 'Kingdom of Jimma')
    tidy(m)
    yield 1894, Map(m.gj)

    c('Imperial Japan', 'Manchu Empire')                                    # Taiwan
    c('Portuguese East Africa', 'Gaza Empire')
    c('Rhodesia', 'Gaza Empire')
    sweep(m, m80, 'Gaza Empire')
    m.merge('French West Africa', ['French Sudan', 'French Dahomey', 'Ivory Coast', 'Senegal (FR)'], FR)
    article(m, 'French West Africa', 'French West Africa')
    c('French West Africa', GREY)
    tidy(m)
    yield 1895, Map(m.gj)

    c('Madagascar', 'Imerina')
    sweep(m, m80, 'Imerina')
    m.subject(FR, 'Madagascar')
    m.subject(UK, 'Asante')
    rename(m, 'Gold Coast (GB)', 'Gold Coast', 'Gold Coast (British colony)')
    c('Gold Coast', GREY)
    c('Sierra Leone', GREY)
    c('Uganda', 'Bunyoro', 'Kingdom of Toro', 'Nkore', 'Turkana')
    c('French West Africa', 'Mossi States', 'Futa Jalon')
    c('Togoland', 'Mossi States')
    c('Ethiopia', 'Awsa')
    c('Eritrea', 'Awsa')
    sweep(m, m80, 'Bunyoro', 'Kingdom of Toro', 'Nkore', 'Turkana', 'Futa Jalon', 'Awsa')
    tidy(m)
    yield 1896, Map(m.gj)

    c('Southern Nigeria Protectorate', 'Benin', called='Niger Coast Protectorate')
    c('Natal', 'Zululand', GREY)
    c('Ethiopia', 'Oromo', 'Kingdom of Kaffa', 'Somali clans', GREY)
    c('British East Africa', 'Oromo', 'Somali clans')
    c('French Congo', 'Bagirmi')
    sweep(m, m80, 'Benin', 'Zululand', 'Oromo', 'Kingdom of Kaffa', 'Somali clans', 'Bagirmi')
    tidy(m)
    yield 1897, Map(m.gj)

    m.subject(US, 'Cuba', 'Puerto Rico', 'Philippines')
    c('United States of America', 'Kingdom of Hawaii')
    c('French West Africa', 'Kong Empire', 'Wassoulou Empire', 'Borgu States')
    c('Gold Coast', 'Kong Empire', 'Mossi States')
    c('German East Africa', 'Hehe', 'Ngoni')
    c('Cretan State', 'Ottoman Empire', power='Ottoman Empire')
    sweep(m, m80, 'Kingdom of Hawaii', 'Kong Empire', 'Wassoulou Empire', 'Mossi States', 'Hehe')
    tidy(m)
    yield 1898, Map(m.gj)

    c('Darfur', 'Mahdist State', GREY)
    c('Anglo-Egyptian Sudan', 'Mahdist State', 'Azandes', GREY, power=UK)
    c('French Congo', 'Mahdist State', 'Azandes')
    sweep(m, m, 'Azandes')
    if has(m, 'Mahdist State'):
        rest = m.geom('Mahdist State')
        m.drop('Mahdist State')
        settle(m, rest)
    c('German Samoa', 'Samoa', power=DE)
    c('American Samoa', 'Samoa', power=US)
    sweep(m, m80, 'Samoa')
    c('Kuwait', 'Ottoman Empire', power=UK)
    m.subject(DE, 'Rwanda', 'Burundi')
    c('Rhodesia', 'Bemba', 'Ngoni')
    c('French West Africa', 'Sultanate of Damagaram')
    c('Argentina', 'Chile')                                                 # the Puna de Atacama
    c('British Guiana', 'Venezuela')
    sweep(m, m80, 'Bemba', 'Ngoni', 'Sultanate of Damagaram')
    tidy(m)
    yield 1899, Map(m.gj)


def maps_1901_1913(m00, m14):
    m, c = Map(m00.gj), lambda to, *hosts, **k: claim(m, to, m14, hosts, **k)
    colonies = [n + ' (UK)' for n in ('New South Wales', 'Victoria', 'Queensland', 'South Australia', 'Western Australia', 'Tasmania',
                                      'Northern Territory')]
    m.merge('Australia', colonies, UK)
    article(m, 'Australia', 'Australia')
    yield 1901, Map(m.gj)

    m.subject(UK, 'Transvaal', 'Orange Free State', 'Swaziland')
    article(m, 'Transvaal', 'Transvaal Colony')
    article(m, 'Orange Free State', 'Orange River Colony')
    m.free('Cuba')
    give(m, 'Gold Coast', m.geom('Asante'), hosts=['Asante'])
    c('Argentina', 'Chile')
    tidy(m)
    yield 1902, Map(m.gj)

    c('Panama', 'Colombia')
    c('Brazil', 'Bolivia')                                                  # Acre
    c('Nigeria', 'Sokoto Caliphate', 'Kanem-Bornu', called='Northern Nigeria Protectorate')
    c('French Equatorial Africa', 'Kanem-Bornu', called='French Congo')
    c('French West Africa', 'Kanem-Bornu', 'Sokoto Caliphate', 'Emirate of Trarza', 'Emirate of Brakna')
    c('Kamerun', 'Kanem-Bornu', 'Sokoto Caliphate')
    sweep(m, m00, 'Kanem-Bornu', 'Sokoto Caliphate', 'Emirate of Trarza', 'Emirate of Brakna')
    tidy(m)
    yield 1903, Map(m.gj)

    japan = m14.geom('Empire of Japan')
    give(m, 'Imperial Japan', japan, hosts=['Russian Empire'])              # southern Sakhalin
    m.subject('Imperial Japan', 'Korea')
    for n in ('Norway', 'Sweden'):
        c(n, 'Sweden–Norway')
    sweep(m, m00, 'Sweden–Norway')
    c('French West Africa', 'Emirate of Tagant')
    c('Brazil', 'Venezuela')
    sweep(m, m00, 'Emirate of Tagant')
    tidy(m)
    yield 1905, Map(m.gj)

    rename(m, 'British New Guinea', 'Territory of Papua')
    m.subject('Australia', 'Territory of Papua')
    m.merge('Southern Nigeria Protectorate', ['Southern Nigeria Protectorate', 'Lagos'], UK)
    article(m, 'Southern Nigeria Protectorate', 'Southern Nigeria Protectorate')
    nejd = m14.geom('Emirate of Nejd and Hasa')
    give(m, 'Nejd', nejd, title='Emirate of Riyadh', hosts=['Hail'])
    tidy(m)
    yield 1906, Map(m.gj)

    rename(m, 'British Central Africa Protectorate', 'Nyasaland')
    rename(m, 'Newfoundland Colony', 'Dominion of Newfoundland')
    c('Brazil', 'Colombia')
    tidy(m)
    yield 1907, Map(m.gj)

    rename(m, 'Congo Free State', 'Belgian Congo')
    m.subject('Belgium', 'Belgian Congo')
    give(m, 'Austria Hungary', m.geom('Bosnia-Herzegovina'), hosts=['Bosnia-Herzegovina'])
    tidy(m)
    yield 1908, Map(m.gj)

    c('French West Africa', 'Emirate of Adrar', 'Sahrawi tribes')
    c('French Equatorial Africa', 'Wadai Empire', called='French Congo')
    c('Peru', 'Bolivia')
    sweep(m, m00, 'Emirate of Adrar', 'Wadai Empire')
    tidy(m)
    yield 1909, Map(m.gj)

    m.merge('Union of South Africa', ['Cape Colony', 'Natal', 'Transvaal', 'Orange Free State'], UK)
    article(m, 'Union of South Africa', 'Union of South Africa')
    give(m, 'Imperial Japan', m.geom('Korea'), hosts=['Korea'])
    rename(m, 'French Congo', 'French Equatorial Africa')
    tidy(m)
    yield 1910, Map(m.gj)

    c('Kamerun', 'French Equatorial Africa')                                # Neukamerun
    c('Mongolia', 'Manchu Empire')
    tidy(m)
    yield 1911, Map(m.gj)

    c('Tibet', 'Manchu Empire')
    rename(m, 'Manchu Empire', 'Republic of China', 'Republic of China (1912–1949)')
    c('Spanish Morocco', 'Morocco', power=ES)
    c('Spanish Sahara', 'Sahrawi tribes', 'Morocco', power=ES)
    m.subject(FR, 'Morocco')
    sweep(m, m00, 'Sahrawi tribes')
    c('Libya', 'Ottoman Empire', 'Senussi Order', power=IT)
    sweep(m, m00, 'Senussi Order')
    tidy(m)
    yield 1912, Map(m.gj)

    # 1913: the treaties of London and Bucharest
    give(m, 'Greece', m.geom('Cretan State'), hosts=['Cretan State'])
    for n in ('Albania', 'Serbia', 'Montenegro', 'Bulgaria', 'Greece'):
        c(n, 'Ottoman Empire')
    c('Romania', 'Bulgaria')
    rename(m, 'Nejd', 'Emirate of Nejd and Hasa')
    c('Emirate of Nejd and Hasa', 'Ottoman Empire')
    tidy(m)
    yield 1913, Map(m.gj)


def main():
    m80, m00, m14 = (Map(load(BORDERS / f'world_{y}.geojson')) for y in (1880, 1900, 1914))
    settled(m80, m00, m14)
    epirus = solid(m00.geom('Greece').intersection(box(20.13, 39.25, 21.15, 40.4)))
    if epirus.area > 0.01:                                  # Ottoman until 1913
        give(m00, 'Ottoman Empire', epirus, hosts=['Greece'])
    m00.subject('Ottoman Empire', 'Egypt')                  # in name, until December 1914; Britain occupied it in 1882
    settled(m00)
    guiana = solid(m14.geom('British Guiana').intersection(m00.geom('Venezuela')))
    if guiana.area > 1:                                     # the award of 1899
        give(m00, 'British Guiana', guiana, hosts=['Venezuela'])
        settled(m00)
    made = [(1880, m80), (1900, m00), *maps_1881_1899(m80, m00), *maps_1901_1913(m00, m14)]
    for y, m in made:
        m.save(y)
    path = ROOT / 'data' / 'snapshots.json'
    text = path.read_bytes().decode('utf-8')
    data = json.loads(text)
    have = {s['year'] for s in data['snapshots']}
    data['snapshots'] += [{'year': y, 'file': f'world_{y}.geojson'} for y, _ in made if y not in have]
    data['snapshots'].sort(key=lambda s: s['year'])
    if len(data['snapshots']) != len(have):
        path.write_text(json.dumps(data, ensure_ascii=False, indent=1) + '\n', encoding='utf-8', newline='\r\n' if '\r\n' in text else '')
    print('maps written:', *sorted(y for y, _ in made))


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    main()
