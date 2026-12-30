"""Make the atlas's own base-map tiles from Natural Earth's public-domain world pictures.

    python tools/build_tiles.py path/to/NE1_HR_LC_SR_W_DR.zip path/to/GRAY_HR_SR_OB.zip

Both are 1:10m rasters, 21600 x 10800 (https://www.naturalearthdata.com/downloads/10m-raster-data/):
"Natural Earth I with Shaded Relief, Water, and Drainages" and "Gray Earth with Shaded Relief,
Hypsography, and Ocean Bottom". It writes assets/tiles/<base>/<z>/<x>/<y>.webp for the three bases
of js/map.js:

    physical  Natural Earth I's colours, with a paler sea shaded by the sea floor
    relief    Gray Earth's slopes, on pale land and sea
    plain     flat pale land and blue sea, with a hint of the relief and no other detail

Tiles are 512 px, z 0-5 (Leaflet draws them with zoomOffset -1, so they are sharp up to map zoom 6
and enlarged beyond it). About a minute, and about 1.5 GB of memory.
"""
import io
import math
import pathlib
import shutil
import sys
import zipfile
from concurrent.futures import ThreadPoolExecutor

import numpy as np
from PIL import Image, ImageFilter

Image.MAX_IMAGE_PIXELS = None  # the sources are 233 megapixels
ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / 'assets' / 'tiles'
TILE = 512
ZMAX = 5
QUALITY = {'physical': 82, 'relief': 78, 'plain': 82}
LAND = np.array([243, 238, 224], np.float32)
SEA = np.array([190, 214, 228], np.float32)
RELIEF = np.array([226, 224, 218], np.float32)
RELIEF_SEA = np.array([198, 207, 212], np.float32)


def load(path, mode):
    with zipfile.ZipFile(path) as z:
        name = next(n for n in z.namelist() if n.lower().endswith('.tif'))
        img = Image.open(io.BytesIO(z.read(name)))
        img.load()
    return img if img.mode == mode else img.convert(mode)


def strip(img, ty, z=ZMAX):
    """One row of tiles, (512, width) or (512, width, 3), redrawn from plate carree to Web Mercator."""
    n = TILE * 2 ** z
    y = (np.arange(ty * TILE, (ty + 1) * TILE) + 0.5) / n
    lat = np.degrees(np.arctan(np.sinh(math.pi * (1 - 2 * y))))
    row = (90 - lat) / 180 * img.height - 0.5
    top = max(0, int(row.min()) - 1)
    bottom = min(img.height, int(row.max()) + 3)
    part = np.asarray(img.resize((n, bottom - top), Image.BICUBIC, box=(0, top, img.width, bottom)), np.float32)
    at = np.clip(row - top, 0, bottom - top - 1.001)
    i = at.astype(int)
    f = (at - i).reshape(-1, *[1] * (part.ndim - 1)).astype(np.float32)
    return part[i] * (1 - f) + part[i + 1] * f


def shading(gray, step=1200):
    """Gray Earth's slopes without its heights: each pixel against its surroundings, flat ground at 200."""
    blur = gray.filter(ImageFilter.BoxBlur(40))
    out = Image.new('L', gray.size)
    for y in range(0, gray.height, step):
        box = (0, y, gray.width, min(gray.height, y + step))
        ratio = (np.asarray(gray.crop(box), np.float32) + 1) / (np.asarray(blur.crop(box), np.float32) + 1)
        out.paste(Image.fromarray(np.clip(200 * ratio, 0, 255).astype(np.uint8)), box)
    return out


def looks(rgb, slope):
    """The three bases, from a row of each source."""
    r, b = rgb[..., 0], rgb[..., 2]
    # Natural Earth's water is blue; ice and land have nearly as much red as blue
    sea = np.clip((b - r - 34) / 24, 0, 1)[..., None]
    shade = np.clip(slope / 200, 0.6, 1.25)[..., None]
    water = SEA * (0.6 + 0.4 * shade)
    pick = {
        'physical': rgb * (1 - sea) + water * sea,
        'relief': RELIEF * (0.05 + 0.95 * shade) * (1 - sea) + RELIEF_SEA * (0.5 + 0.5 * shade) * sea,
        'plain': LAND * (0.9 + 0.1 * shade) * (1 - sea) + SEA * (0.85 + 0.15 * shade) * sea,
    }
    return {k: np.clip(v, 0, 255).astype(np.uint8) for k, v in pick.items()}


def save(pool, base, z, ty, row):
    def one(tx):
        d = OUT / base / str(z) / str(tx)
        d.mkdir(parents=True, exist_ok=True)
        Image.fromarray(row[:, tx * TILE:(tx + 1) * TILE]).save(d / f'{ty}.webp', quality=QUALITY[base], method=4)
    return list(pool.map(one, range(row.shape[1] // TILE)))


def main(color, gray):
    if OUT.exists():
        shutil.rmtree(OUT)
    color = load(color, 'RGB')
    gray = shading(load(gray, 'L'))
    half = {}  # the next zoom out, filled in as the rows are made
    with ThreadPoolExecutor(4) as pool:
        for ty in range(2 ** ZMAX):
            for base, row in looks(strip(color, ty), strip(gray, ty)).items():
                save(pool, base, ZMAX, ty, row)
                small = Image.fromarray(row).resize((row.shape[1] // 2, TILE // 2), Image.BOX)
                half.setdefault(base, Image.new('RGB', (small.width, small.width))).paste(small, (0, ty * TILE // 2))
            print(f'row {ty + 1} of {2 ** ZMAX}', end='\r', flush=True)
        del color, gray
        for base, img in half.items():
            for z in range(ZMAX - 1, -1, -1):
                whole = np.asarray(img)
                for ty in range(2 ** z):
                    save(pool, base, z, ty, whole[ty * TILE:(ty + 1) * TILE])
                if z:
                    img = img.resize((img.width // 2, img.height // 2), Image.BOX)
    for base in QUALITY:
        files = list((OUT / base).rglob('*.webp'))
        print(base, len(files), 'tiles', round(sum(f.stat().st_size for f in files) / 1e6, 1), 'MB')


if __name__ == '__main__':
    main(*sys.argv[1:3])
