"""Add names in other languages to people and events in data/events.json,
to the cities in data/places.json and to the rulers in data/rulers.json.

    python tools/build_item_names.py fr tr fa ur

For each entry without a name in that language, the title of the linked
Wikipedia article in that language is used (without a bracketed part, such as
"(1258)"). Names already in the file are never changed, so a hand-written name
can always replace one taken from Wikipedia. Descriptions are not translated.
A city name drops anything after a comma too ("Cordoba, Spain" becomes "Cordoba").
"""
import json
import pathlib
import re
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from build_names import CACHE, langlinks  # noqa: E402

ROOT = pathlib.Path(__file__).resolve().parent.parent


def main():
    sys.stdout.reconfigure(encoding='utf-8')
    path = ROOT / 'data/events.json'
    d = json.loads(path.read_text(encoding='utf-8'))
    cache = json.loads(CACHE.read_text(encoding='utf-8')) if CACHE.exists() else {}
    titles = sorted({it['wiki'] for it in d['items']})
    for lang in sys.argv[1:]:
        found = langlinks(titles, lang, cache)
        added = 0
        for it in d['items']:
            local = found.get(it['wiki'])
            if local and lang not in it['name']:
                it['name'][lang] = re.sub(r'\s*\([^)]*\)\s*$', '', local).strip()
                added += 1
        print(lang, added, 'names added;', sum(lang not in it['name'] for it in d['items']), 'still in English')
    path.write_text(json.dumps(d, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')

    path = ROOT / 'data/places.json'
    d = json.loads(path.read_text(encoding='utf-8'))
    titles = sorted({c['wiki'] for c in d['cities'] if c.get('wiki')})
    for lang in sys.argv[1:]:
        found = langlinks(titles, lang, cache)
        added = 0
        for c in d['cities']:
            local = found.get(c.get('wiki'))
            if local and lang not in c['name']:
                c['name'][lang] = re.sub(r'\s*\([^)]*\)\s*$', '', local).split(',')[0].strip()
                added += 1
        print(lang, added, 'city names added;', sum(lang not in c['name'] for c in d['cities']), 'still missing')
    path.write_text(json.dumps(d, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')

    path = ROOT / 'data/rulers.json'
    d = json.loads(path.read_text(encoding='utf-8'))
    rulers = [r for lst in d['lists'] for r in lst['rulers']]
    titles = sorted({r['wiki'] for r in rulers})
    for lang in sys.argv[1:]:
        found = langlinks(titles, lang, cache)
        added = 0
        for r in rulers:
            local = found.get(r['wiki'])
            if local and lang not in r['name']:
                name = re.sub(r'\s*\([^)]*\)\s*$', '', local).split(',')[0].strip()
                # "again" and similar notes from the English name stay with the other languages too
                note = re.search(r'\(([^)]*)\)$', r['name']['en'])
                r['name'][lang] = name if not note else f"{name} ({note.group(1)})"
                added += 1
        print(lang, added, 'ruler names added;', sum(lang not in r['name'] for r in rulers), 'still missing')
    path.write_text(json.dumps(d, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')


if __name__ == '__main__':
    main()
