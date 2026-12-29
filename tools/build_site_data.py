"""Write the files the site loads from data/events.json, so a visit downloads less.

    python tools/build_site_data.py      (tools/update_sw.py runs it too)

data/events.json stays the one file to edit. From it this writes:
  data/items.json          every entry without its descriptions (the names in all languages
                           stay, so search works across languages)
  data/desc/<lang>.json    the descriptions in one language: { id: text }
  data/stats.json          how much the atlas holds, for the welcome card and the About window
A visit loads the names first and then only its own language's descriptions.
"""
import json
import pathlib
import re

ROOT = pathlib.Path(__file__).resolve().parent.parent


def count_stats(items, langs):
    def load(name):
        return json.loads((ROOT / 'data' / name).read_text(encoding='utf-8'))
    peoples = set(load('peoples.json')['names'])
    # One state can be on the maps under several names: "Algeria", "Algeria (FR)".
    states = {re.sub(r'\s*\([^)]*\)', '', n).strip() for n in load('polities.json')['names'] if n not in peoples}
    lists = load('rulers.json')['lists']
    cats = {}
    for it in items:
        cats[it['cat']] = cats.get(it['cat'], 0) + 1
    return {
        'people': sum(it['type'] == 'person' for it in items),
        'women': sum(bool(it.get('woman')) for it in items),
        'events': sum(it['type'] == 'event' for it in items),
        'states': len(states - {'', '?'}),
        'maps': len(load('snapshots.json')['snapshots']),
        'rulers': sum(len(l['rulers']) for l in (lists.values() if isinstance(lists, dict) else lists)),
        'cities': len(load('places.json')['cities']),
        'battles': len(load('battles.json')['battles']),
        'monuments': len(load('monuments.json')['monuments']),
        'discoveries': len(load('discoveries.json')['discoveries']),
        'tours': len(load('tours.json')['tours']),
        'languages': len(langs),
        'cats': dict(sorted(cats.items(), key=lambda kv: -kv[1])),
    }


def build():
    src = json.loads((ROOT / 'data/events.json').read_text(encoding='utf-8'))
    langs = [l['code'] for l in json.loads((ROOT / 'locales/index.json').read_text(encoding='utf-8'))['languages']]
    items = [{k: v for k, v in it.items() if k != 'desc'} for it in src['items']]
    out = {'_comment': 'Made by tools/build_site_data.py from data/events.json: edit that file, not this one.', 'items': items}
    files = {ROOT / 'data/items.json': out}
    files[ROOT / 'data/stats.json'] = count_stats(items, langs)
    for code in langs:
        files[ROOT / f'data/desc/{code}.json'] = {it['id']: it['desc'][code] for it in src['items'] if it.get('desc', {}).get(code)}
    (ROOT / 'data/desc').mkdir(exist_ok=True)
    changed = 0
    for path, data in files.items():
        text = json.dumps(data, ensure_ascii=False, separators=(',', ':')) + '\n'
        if not path.exists() or path.read_text(encoding='utf-8') != text:
            path.write_text(text, encoding='utf-8')
            changed += 1
    return changed, len(files)


if __name__ == '__main__':
    changed, total = build()
    print(f'{total} files written from data/events.json ({changed} changed)')
