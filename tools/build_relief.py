"""Make the globe's relief picture from Natural Earth's gray shaded relief (public domain).

    python tools/build_relief.py path/to/GRAY_50M_SR_OB.zip

Natural Earth: "Gray Earth with Shaded Relief, Hypsography, and Ocean Bottom", 1:50m
(https://www.naturalearthdata.com/downloads/50m-raster-data/50m-gray-earth/).
Only the shading is kept (each pixel against its surroundings), so flat land and sea are near
white and mountain and sea-floor slopes darker; the globe multiplies it over the year's colours
(js/globe.js). It writes assets/relief.jpg (4096 x 2048) and assets/relief-2k.jpg (2048 x 1024, for small screens).
"""
import io
import pathlib
import sys
import zipfile

import numpy as np
from PIL import Image, ImageFilter

ROOT = pathlib.Path(__file__).resolve().parent.parent


def main(src):
    with zipfile.ZipFile(src) as z:
        name = next(n for n in z.namelist() if n.lower().endswith('.tif'))
        img = Image.open(io.BytesIO(z.read(name))).convert('L')
    big = img.resize((4096, 2048), Image.LANCZOS)
    # keep only the shading: each pixel against the average of its surroundings, so flat land and
    # flat sea are both near white and slopes and trenches darker (highlights cannot brighten)
    a = np.asarray(big, dtype=np.float32) + 1
    blur = np.asarray(big.filter(ImageFilter.GaussianBlur(9)), dtype=np.float32) + 1
    ratio = a / blur
    shade = 246 * np.power(ratio, 1.9)
    big = Image.fromarray(np.clip(shade, 90, 255).astype(np.uint8))
    out = ROOT / 'assets'
    big.save(out / 'relief.jpg', quality=78, optimize=True, progressive=True)
    big.resize((2048, 1024), Image.LANCZOS).save(out / 'relief-2k.jpg', quality=78, optimize=True, progressive=True)
    for f in ('relief.jpg', 'relief-2k.jpg'):
        print(f, round((out / f).stat().st_size / 1e6, 2), 'MB')


if __name__ == '__main__':
    main(sys.argv[1])
