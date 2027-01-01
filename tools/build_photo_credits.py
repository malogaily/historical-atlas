"""Who took the portraits: data/photo_credits.json, printed under saved pictures and posters.

For every person in data/items.json, asks Wikipedia for the article's lead picture (as the page does:
the English article, else the Arabic one; both are kept here, and so are pictures chosen by hand, "image") and Wikimedia Commons for that file's author and licence.
Run it after adding people:

    python tools/build_photo_credits.py          only pictures not in the file yet
    python tools/build_photo_credits.py --all    every picture again

The file maps a Commons file name to "author, licence"; "" means public domain with no known author,
so there is nobody to name. A picture that Commons names nobody for is left out: the page then asks
Commons itself, and failing that prints the file name. js/wiki.js reads snippets the same way.
"""
import json
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from html.parser import HTMLParser
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'data' / 'photo_credits.json'
COMMONS = re.compile(r'/wikipedia/commons/(?:thumb/)?[0-9a-f]/[0-9a-f]{2}/([^/?#]+)')
# Commons gives a paragraph here instead of a name
FIXED = {'Valentina Tereshkova (2024-02-29) crop.jpg': 'www.kremlin.ru, CC BY 4.0'}
VOID = {'br', 'img', 'hr', 'wbr', 'input', 'meta', 'link'}


class Plain(HTMLParser):
    """Text of a snippet of HTML, without styles and hidden parts."""

    def __init__(self):
        super().__init__()
        self.stack, self.out = [], []

    def handle_starttag(self, tag, attrs):
        if tag not in VOID:
            hidden = tag in ('style', 'script') or re.search(r'display:\s*none', dict(attrs).get('style') or '')
            self.stack.append((tag, bool(hidden)))

    def handle_endtag(self, tag):
        for i in range(len(self.stack) - 1, -1, -1):
            if self.stack[i][0] == tag:
                del self.stack[i:]
                break

    def handle_data(self, data):
        if not any(h for _, h in self.stack):
            self.out.append(data)


def plain(html):
    p = Plain()
    p.feed(html or '')
    p.close()
    return re.sub(r'\s+', ' ', ''.join(p.out)).strip()


def ask(host, **params):
    """One API request, a second apart from the last, waiting when the server says to."""
    q = urllib.parse.urlencode({'action': 'query', 'format': 'json', 'formatversion': 2, **params})
    req = urllib.request.Request(f'https://{host}/w/api.php', data=q.encode(),
                                 headers={'User-Agent': 'atlas-photo-credits/1.0 (python-urllib)'})
    for _ in range(6):
        time.sleep(1)
        try:
            with urllib.request.urlopen(req, timeout=40) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            if e.code not in (429, 503):
                raise
            wait = int(e.headers.get('Retry-After') or 0) or 20
            print(f'  {host} asks to wait {wait} s', flush=True)
            if wait > 300:
                sys.exit('too long: run this again later')
            time.sleep(wait)
    sys.exit(f'{host} keeps refusing: run this again later')


def pages(host, titles, **params):
    """{the title asked for: its page}, following spelling fixes and redirects; all parts of long answers."""
    out = {}
    titles = list(titles)
    for i in range(0, len(titles), 50):
        chunk, more = titles[i:i + 50], {}
        while True:
            j = ask(host, titles='|'.join(chunk), **params, **more)
            q = j.get('query', {})
            to = {n['from']: n['to'] for k in ('normalized', 'redirects') for n in q.get(k, [])}
            by = {p['title']: p for p in q.get('pages', [])}
            for t in chunk:
                end, steps = t, 0
                while end in to and steps < 5:
                    end, steps = to[end], steps + 1
                if end in by:
                    out.setdefault(t, {}).update(by[end])
            more = j.get('continue')
            if not more:
                break
    return out


def lead(host, titles):
    """{title: Commons file name} of the articles' lead pictures."""
    got = pages(host, titles, prop='pageimages', piprop='thumbnail', pithumbsize=120, pilicense='any', pilimit=50, redirects=1)
    out = {}
    for t, p in got.items():
        m = COMMONS.search((p.get('thumbnail') or {}).get('source', ''))
        if m:
            out[t] = urllib.parse.unquote(m[1]).replace('_', ' ')
    return out


def credit(meta):
    """The line to print, '' for nobody to name, None when Commons does not say enough."""
    v = lambda k: plain((meta.get(k) or {}).get('value'))
    licence, who = v('LicenseShortName'), v('Attribution') or v('Artist')
    free = re.search(r'public domain|^pd\b|^cc0|no restrictions', licence, re.I)
    nobody = not who or re.fullmatch(r'(unknown|anonymous)( (author|artist|photographer))?\.?', who, re.I)
    if nobody:
        return '' if free else None
    return line(who, licence, free)


def line(who, licence, free):
    """"author, licence" in one line; a long story about a picture in the public domain is cut short."""
    who = re.sub(r'\s*\[[\d?]+\]', '', who).strip()
    if free and len(who) > 110:
        who = who[:110].rsplit(' ', 1)[0].rstrip(' ,;:.(') + '…'
    # "CC-BY-SA 3.0" in the author's own wording and "CC BY-SA 3.0 de" are the same licence
    flat = lambda s: re.sub(r'[\s-]+', ' ', s).lower()
    said = re.sub(r' [a-z]{2}$', '', flat(licence))
    return who if not licence or said in flat(who) else f'{who}, {licence}'


def main():
    old = {} if '--all' in sys.argv or not OUT.exists() else json.loads(OUT.read_text(encoding='utf8'))
    items = json.loads((ROOT / 'data' / 'items.json').read_text(encoding='utf8'))
    items = items if isinstance(items, list) else items['items']
    wiki = sorted({x['wiki'].replace('_', ' ') for x in items if x.get('type') == 'person' and x.get('wiki') and not x.get('noImage')})
    files = lead('en.wikipedia.org', wiki)
    links = pages('en.wikipedia.org', wiki, prop='langlinks', lllang='ar', lllimit='max', redirects=1)
    arabic = {p['langlinks'][0]['title']: t for t, p in links.items() if p.get('langlinks')}
    chosen = {urllib.parse.unquote(COMMONS.search(x['image'])[1]).replace('_', ' ') for x in items if x.get('image')}
    names = sorted(set(files.values()) | set(lead('ar.wikipedia.org', arabic).values()) | chosen)
    out = {f: old[f] for f in names if f in old}
    todo = [f for f in names if f not in out]
    print(f'{len(wiki)} people, {len(names)} pictures, {len(todo)} to look up', flush=True)
    got = pages('commons.wikimedia.org', [f'File:{f}' for f in todo], prop='imageinfo', iiprop='extmetadata',
                iiextmetadatafilter='Artist|Attribution|LicenseShortName') if todo else {}
    unsaid = []
    for f in todo:
        info = got.get(f'File:{f}', {}).get('imageinfo') or [{}]
        c = FIXED.get(f) or credit(info[0].get('extmetadata') or {})
        if c is None:
            unsaid.append(f)
        else:
            out[f] = c
    with open(OUT, 'w', encoding='utf8', newline='\n') as h:
        json.dump(dict(sorted(out.items())), h, ensure_ascii=False, indent=0)
        h.write('\n')
    print(f'{len(out)} credits, {sum(not c for c in out.values())} of them public domain with no known author; '
          f'Commons names nobody for {len(unsaid)}')
    for f in unsaid:
        print('  ', f)


if __name__ == '__main__':
    main()
