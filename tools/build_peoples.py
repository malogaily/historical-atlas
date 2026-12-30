"""Build data/peoples.json: the names on the border maps that are peoples and cultures, not states.

The maps colour in every area alike, but "Slavonic tribes" had no ruler or border as the Abbasid
Caliphate did. The site writes the names listed here more quietly than those of states and empires.

The border maps don't say which is which, so it goes by the name: words such as "tribes" or
"culture", the lists below, and for the Americas and Australia before 1800 (where the maps name
some 1,900 peoples) everything but the empires and colonies in NEW_WORLD_STATES. Run it again after
changing data/borders/ or data/corrections.json, and read through what it prints:

    python tools/build_peoples.py
"""
import json
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
DATA = ROOT / 'data'

STATE = re.compile(r"empire|kingdom|sultanate|caliphate|emirate|khanate|\bstates?\b|dynasty|republic|"
                   r"colon(y|ies)|viceroyalty|duchy|principalit|confedera(cy|tion)", re.I)
PEOPLE = re.compile(r'hunter|gather|farmer|pastoral|nomad|\btribes?\b|peoples?\b|cultures?\b|foraging|chiefdom|'
                    r'chieftain|\bcomplex\b|aboriginal|burial', re.I)

# Checked by hand: names that the words above get wrong
STATES = {"Korea, Democratic People's Republic of", 'Maya chiefdoms and states', 'Andean states and chiefdoms',
          'Mesoamerican city-states and chiefdoms', 'Minoan', 'Olmec', 'Teotihuacan', 'Monte Albán', 'Norte Chico',
          'Chavin', 'Moche', 'Nazca'}

# Peoples of Europe, Asia, Africa and the Pacific whose names hold no telling word. Dynasties
# (Cholas, Pallavas) and peoples the maps show as a kingdom (Franks, Vandals, Khazars) are left out.
PEOPLES = {x.strip() for x in """
Banda | Baoulé | Bemba | Chewa | Chokwe | Ewe | Fang | Gbaya | Herero | Kru | Maasai | Makua | Mangbetu | Mongo | Nama |
Nganguela | Ngoni | Ovambo | Shona | Somali clans | Tiv | Toubou | Turkana | Yao |
Afanasevo | Ainu | Ainus | Alamans | Alans | Andronovo | Anglo-Saxons | Arabs | Arameans | Austronesians |
Azandes | Balts | Banas | Bantu | Bashkirs | Basques | Beaker | Bedouins | Bega | Berbers | Blemmyes | Boii |
Boihaenum | Bulgars | Burmese | Caucasian Alans | Celtiberians | Celts | Chuds | Chukchi | Cimerians | Curonians |
Cushites | Czechs | Dacians | Danes | Dravidians | Durdzuks | East Getaes | Enets | Ests | Fante | Finns | Frisians |
Geats | Gepids | Goths | Guanches | Guta | Heruli | Huns | Hövsgöl Nuur | Illyrians | Itelmen |
Jōmon | Karakalpaks | Karelians | Khanty | Khitans | Khoisan | Komi | Koreans | Koryaks | Kryvichs | Kurs |
Kurykans | Lake Segozerskoye | Lake Vygozero | Leks | Magyars | Malagasy | Malay | Malays | Mandes | Maori | Maoris |
Mauri | Mon-Khmer | Mongols | Moravians | Mordvinians | Māori | Nenets | Nganasan | Nguni | Norsemen | Northmen |
Oghuz | Oghuz Turks | Oromo | Paleo-Inuit | Paleo-Koreans | Papuan | Papuans | Pechenegs | Permians | Peshemegs |
Picts | Polanes | Polyanians | Polynesians | Proto-Slavs | Prussians | Rapa Nui | Saami | Sabines | Sabini | Sabirs |
Saces | Sami | Samis | Samnites | Samoyèdes | Sarmates | Saxons | Scots | Scythians | Semites | Severians | Siberians |
Sinic | Sintashta | Skirii | Slavs | Sotho | Suomi | Swedes | Swedes and Goths | Sámi | Thai | Tibetans |
Tibeto-Burmanese | Touareg | Tuaregs | Tungus | Turingians | Vazimba | Vedic Aryans | Veps | Warsenis | Welsh |
West Getaes | Xhosa | Yayoi | Yukagir | Yuezhi | Wabanaki (Dawnland Confederacy) | Únětice
""".replace('\n', ' ').split('|')}

# The empires and colonies among the names of the Americas and Australia before 1800
NEW_WORLD_STATES = {x.strip() for x in """
Cuba | Cuba (Spain) | Hispaniola (Spain) | Portuguese Brazil | Dutch Brazil | Florida | Florida (Spain) | New France |
New Amsterdam | Saint-Domingue | Turks and Caicos Islands | Santo Domingo (Spain) | Cayenne | Canada |
Virgin Islands (Danemark) | Virgin Islands (UK) | Jamaica (UK) | Guyana (Netherlands) | Barbados (UK) | Barbados |
Saint Kitts and Nevis (UK) | Saint Lucia | Saint Vincent and the Grenadines | Saint Martin | Saint Barthelemy |
Bahamas (UK) | Bahamas | British Guiana | Acadian Peninsula (UK) | United States of America | Guiana | New South Wales |
Louisiana | Luisiana | Virginia | Massachusetts Bay | Quebec | Rupert's Land | South Carolina | Essequibo | Haiti |
Martinique | Guadeloupe | Dominica | Grenada | Montserrat | Anguilla | Antigua and Barbuda | Trinidad | Puerto Rico |
Netherlands Antilles | Belize | Mosquito Coast | Greenland | Dutch settlements | English territory | Dutch Guiana |
French Guiana | Saint Kitts and Nevis | Jamaica
""".replace('\n', ' ').split('|')}


def first_point(geometry):
    c = geometry['coordinates']
    while isinstance(c[0], list):
        c = c[0]
    return c


def main():
    sys.stdout.reconfigure(encoding='utf-8')
    snaps = json.loads((DATA / 'snapshots.json').read_text(encoding='utf-8'))['snapshots']
    fixes = json.loads((DATA / 'corrections.json').read_text(encoding='utf-8')).get('corrections', {})
    first, at = {}, {}
    for s in snaps:
        gj = json.loads((DATA / 'borders' / s['file']).read_text(encoding='utf-8'))
        fix = fixes.get(str(s['year']), {})
        for f in gj['features']:
            n = (f.get('properties') or {}).get('NAME')
            if not n or not f.get('geometry'):
                continue
            n = fix.get(n, {}).get('NAME', n)
            if s['year'] < first.get(n, 9999):
                first[n], at[n] = s['year'], first_point(f['geometry'])

    def new_world(n):
        lng, lat = at[n]
        return -170 < lng < -30 or (lng > 112 and lat < -10)

    def is_people(n):
        if n in STATES or n in NEW_WORLD_STATES:
            return False
        if n in PEOPLES or PEOPLE.search(n):
            return True
        return not STATE.search(n) and new_world(n) and first[n] < 1800

    names = sorted(n for n in first if n.strip() and is_people(n))
    unused = sorted((PEOPLES | STATES | NEW_WORLD_STATES) - set(first))
    out = {'_comment': 'Generated by tools/build_peoples.py. Names on the border maps that are peoples or cultures rather than states.',
           'names': names}
    (DATA / 'peoples.json').write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8', newline='\n')
    print(len(names), 'peoples and cultures of', len(first), 'names')
    print('listed here but on no map:', ', '.join(unused) or 'none')
    print('states of the Americas and Australia, 1400-1800:',
          ' | '.join(sorted(n for n in first if new_world(n) and 1400 <= first[n] <= 1800 and n not in set(names))))


if __name__ == '__main__':
    main()
