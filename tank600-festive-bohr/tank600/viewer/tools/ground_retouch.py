"""把空拍圖上原本停在場地裡的車修掉，場景用修過的這一張當地面。

python3 viewer/tools/ground_retouch.py   out/ground.jpg -> out/ground_site.jpg

做法：把車（含影子與旁邊的人）框起來，填上周圍路面的顏色（取框外一圈、排除白色標線後的中位數），
再加一點和路面相近的雜紋，邊緣羽化。車底下如果壓著標線，那一小段標線會跟著不見。
"""
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage as ndi

ROOT = Path(__file__).resolve().parents[2]
# 要修掉的車：圖上的範圍 [x0, y0, x1, y1]（px）
CARS = [
    (482, 241, 515, 271),      # 左上彎道口的白車
    (426, 374, 468, 413),      # 主建築旁的白車（旁邊站著人）
    (1003, 627, 1049, 657),    # 南側水泥鋪面上的白車
]


def retouch(im):
    """im：原圖（float，H×W×3）。回傳修掉車之後的圖，框外的像素完全不動。"""
    im = im.copy()
    rng = np.random.default_rng(3)
    for x0, y0, x1, y1 in CARS:
        pad = 8
        X0, Y0, X1, Y1 = x0 - pad, y0 - pad, x1 + pad, y1 + pad
        win = im[Y0:Y1, X0:X1]
        mask = np.zeros(win.shape[:2], bool)
        mask[pad:-pad, pad:-pad] = True
        ring = win[~mask]
        lum = ring.mean(axis=1)
        base = np.median(ring[lum <= np.percentile(lum, 60)], axis=0)      # 周圍路面的顏色（不含白線）
        grain = ndi.gaussian_filter(rng.normal(0, 1, win.shape[:2]), 0.8)[..., None] * 5 + ndi.gaussian_filter(rng.normal(0, 1, win.shape[:2]), 5)[..., None] * 14
        soft = ndi.gaussian_filter(mask.astype(float), 2.0)[..., None]
        soft[soft < 0.004] = 0
        im[Y0:Y1, X0:X1] = np.clip(win * (1 - soft) + (base + grain) * soft, 0, 255)
    return im


def load():
    return retouch(np.asarray(Image.open(ROOT / "out" / "ground.jpg").convert("RGB")).astype(np.float64))


if __name__ == "__main__":
    Image.fromarray(load().astype(np.uint8)).save(ROOT / "out" / "ground_site.jpg", quality=88)
    print(f"ground_site.jpg {(ROOT / 'out' / 'ground_site.jpg').stat().st_size / 1024:.0f} KB，修掉 {len(CARS)} 輛車")
