"""Family links for the rulers in data/rulers.json, from Wikidata (father P22, mother P25).

Each ruler gets its Wikidata id ("qid") and, where Wikidata knows them, "father" and "mother" ids.
Parents who are not rulers in the same list are kept in rulers.json "people" with their names in
the site's languages, one generation further up too, so that brothers and cousins join in a tree.

    python -I tools/build_ruler_family.py           (or --prune to only drop unused relatives)

Run it again after adding rulers. Requests are spaced out, as Wikimedia asks of scripts.
"""
import json
import pathlib
import sys
import time
import urllib.parse
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent
PATH = ROOT / 'data/rulers.json'
UA = 'HistoricalAtlas-name-table/1.0 (static site build script) python-urllib'
LANGS = ['en', 'ar', 'fr', 'tr', 'fa', 'ur', 'es', 'de', 'id', 'ru']


def get(url, params):
    q = urllib.parse.urlencode({**params, 'format': 'json', 'maxlag': 5})
    for attempt in range(8):
        try:
            req = urllib.request.Request(f'{url}?{q}', headers={'User-Agent': UA})
            d = json.load(urllib.request.urlopen(req, timeout=60))
            if d.get('error', {}).get('code') == 'maxlag':
                time.sleep(5 * (attempt + 1))
                continue
            time.sleep(1)
            return d
        except urllib.error.HTTPError as e:
            if e.code not in (429, 503):
                raise
            time.sleep(int(e.headers.get('Retry-After') or 5 * (attempt + 1)))
    raise SystemExit('Wikimedia keeps refusing; try again later')


def qids_of(titles):
    """{English Wikipedia title: Wikidata id}, following redirects."""
    out = {}
    titles = sorted(set(titles))
    for i in range(0, len(titles), 50):
        part = titles[i:i + 50]
        d = get('https://en.wikipedia.org/w/api.php', {'action': 'query', 'prop': 'pageprops', 'ppprop': 'wikibase_item',
                                                       'redirects': 1, 'titles': '|'.join(part)})['query']
        back = {}
        for x in d.get('normalized', []) + d.get('redirects', []):
            back[x['to']] = back.get(x['from'], x['from'])
        for p in d.get('pages', {}).values():
            q = p.get('pageprops', {}).get('wikibase_item')
            if q:
                out[back.get(p['title'], p['title'])] = q
    return out


def entities(ids, props):
    out = {}
    ids = sorted(set(ids))
    for i in range(0, len(ids), 50):
        d = get('https://www.wikidata.org/w/api.php', {'action': 'wbgetentities', 'ids': '|'.join(ids[i:i + 50]),
                                                       'props': props, 'languages': '|'.join(LANGS)})
        out.update(d.get('entities', {}))
    return out


def claim(ent, prop):
    for c in ent.get('claims', {}).get(prop, []):
        v = c.get('mainsnak', {}).get('datavalue', {}).get('value', {})
        if isinstance(v, dict) and v.get('id'):
            return v['id']
    return None


def tree_links(rulers, people):
    """The parent of each person in one list's tree, after dropping relatives who join no rulers.

    Same rule as familyTree() in js/app.js: a ruler hangs from a parent who rules in the same list,
    else from the father; a relative hangs from the father. Relatives with no ruler below them go,
    then relatives at the top with a single line below them, until none is left to drop.
    """
    rq = {r['qid'] for r in rulers if r.get('qid')}
    up = {}
    for r in rulers:
        if not r.get('qid'):
            continue
        p = next((x for x in (r.get('father'), r.get('mother')) if x and x in rq), None) or r.get('father')
        up.setdefault(r['qid'], p)
    todo = [q for q in up.values() if q]
    while todo:
        q = todo.pop()
        if q in up or q not in people:
            continue
        up[q] = people[q].get('father')
        if up[q]:
            todo.append(up[q])
    for q in list(up):  # parents with no entry of their own are not drawn
        if up[q] and up[q] not in up:
            up[q] = None
    changed = True
    while changed:
        changed = False
        kids = {}
        for q, p in up.items():
            if p:
                kids.setdefault(p, []).append(q)
        for q in list(up):
            if q in rq:
                continue
            k = kids.get(q, [])
            if not k or (not up[q] and len(k) == 1):
                for c in k:
                    up[c] = None
                if up[q] in kids:
                    kids[up[q]].remove(q)
                del up[q]
                changed = True
                break
    return up


def prune(data):
    """Keep in "people" only the relatives some tree draws."""
    people = data.get('people', {})
    keep = set()
    for l in data['lists']:
        rq = {r.get('qid') for r in l['rulers']}
        keep |= {q for q in tree_links(l['rulers'], people) if q not in rq}
    data['people'] = {q: people[q] for q in sorted(keep)}
    for r in (r for l in data['lists'] for r in l['rulers']):  # a mother who is no ruler is not drawn
        rq_all = {x.get('qid') for l in data['lists'] for x in l['rulers']}
        if r.get('mother') and r['mother'] not in rq_all:
            del r['mother']
    return data


def main():
    sys.stdout.reconfigure(encoding='utf-8')
    if '--prune' in sys.argv:  # only drop unused relatives, without asking Wikidata again
        data = prune(json.loads(PATH.read_text(encoding='utf-8')))
        PATH.write_text(json.dumps(data, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
        print(len(data['people']), 'relatives kept')
        return
    data = json.loads(PATH.read_text(encoding='utf-8'))
    rulers = [r for l in data['lists'] for r in l['rulers']]
    qid = qids_of([r['wiki'] for r in rulers])
    print(len(qid), 'of', len({r['wiki'] for r in rulers}), 'titles have a Wikidata item')
    ents = entities(qid.values(), 'claims')
    ruler_q = set(qid.values())
    for r in rulers:
        q = qid.get(r['wiki'])
        for k in ('qid', 'father', 'mother'):
            r.pop(k, None)
        if not q:
            continue
        r['qid'] = q
        e = ents.get(q, {})
        for k, prop in (('father', 'P22'), ('mother', 'P25')):
            v = claim(e, prop)
            if v:
                r[k] = v
    # parents who are not rulers, and their fathers (one generation more)
    parents = {r[k] for r in rulers for k in ('father', 'mother') if r.get(k)} - ruler_q
    pe = entities(parents, 'claims|labels')
    grand = {claim(e, 'P22') for e in pe.values()} - {None} - ruler_q - parents
    ge = entities(grand, 'labels')
    people = {}
    for q, e in {**pe, **ge}.items():
        labels = e.get('labels', {})
        name = {k: labels[k]['value'] for k in LANGS if k in labels}
        if not name:
            continue
        en = name.get('en') or next(iter(name.values()))
        for k in LANGS:  # Latin-script languages fall back to English, Persian and Urdu to Arabic
            name.setdefault(k, name.get('ar', en) if k in ('fa', 'ur') else en)
        person = {'name': {k: name[k] for k in LANGS}}
        if q in pe and claim(pe[q], 'P22'):
            person['father'] = claim(pe[q], 'P22')
        people[q] = person
    data['people'] = dict(sorted(people.items()))
    prune(data)
    PATH.write_text(json.dumps(data, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
    linked = sum(1 for r in rulers if r.get('father') or r.get('mother'))
    print(f"{linked} rulers with a parent; {len(data['people'])} relatives who join them kept")


if __name__ == '__main__':
    main()
