"""Write the service worker's list of files to save for offline use, and its version.

Run after adding, removing or changing any of the site's own files:

    python tools/update_sw.py

It first runs tools/build_site_data.py, tools/build_lo_borders.py and tools/build_shapes.py, so the
files made from data/events.json and data/borders are never out of date.

The version is a hash of those files, so browsers pick up a new service worker
whenever the site changes. Border maps are not listed: the page asks for them
separately once it has loaded (see "cache-borders" in sw.js).
"""
import hashlib
import pathlib
import re
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import build_lo_borders  # noqa: E402
import build_shapes  # noqa: E402
import build_site_data  # noqa: E402

ROOT = pathlib.Path(__file__).resolve().parent.parent
PATTERNS = [
    'index.html', 'privacy.html', 'manifest.webmanifest', 'favicon.ico', 'css/*.css', 'js/*.js', 'locales/*.json',
    'data/*.json', 'data/desc/*.json', 'data/shapes/*.json', 'data/names/*.json', 'assets/*.svg', 'assets/icons/*.png',
    'vendor/leaflet/leaflet.js', 'vendor/leaflet/leaflet.css', 'vendor/leaflet/images/layers*.png',
    'vendor/fonts/*.css', 'vendor/fonts/*.woff2',
]


# data/events.json is the source the site's files are made from; the site itself never loads it.
SKIP = {'data/events.json'}


def main():
    build_site_data.build()
    build_lo_borders.main()
    build_shapes.main(force=False)
    files = sorted({p for pat in PATTERNS for p in ROOT.glob(pat) if p.is_file()
                    and p.relative_to(ROOT).as_posix() not in SKIP and not p.name.endswith('.overrides.json')})  # overrides are build input
    digest = hashlib.sha256()
    for p in files:
        digest.update(p.relative_to(ROOT).as_posix().encode())
        digest.update(p.read_bytes())
    urls = ['./'] + [p.relative_to(ROOT).as_posix() for p in files if p.name != 'index.html']
    block = (
        '// <precache>\n'
        f"const VERSION = '{digest.hexdigest()[:10]}';\n"
        'const PRECACHE = [\n' + ''.join(f"  '{u}',\n" for u in urls) + '];\n'
        '// </precache>'
    )
    sw = ROOT / 'sw.js'
    text = sw.read_text(encoding='utf-8')
    text = re.sub(r'// <precache>.*?// </precache>', lambda _: block, text, flags=re.S)
    sw.write_text(text, encoding='utf-8')
    print(len(urls), 'files, version', digest.hexdigest()[:10])


if __name__ == '__main__':
    main()
