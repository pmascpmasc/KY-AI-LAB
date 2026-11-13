"""把沙崙場地空拍圖（out/ground.jpg，先用 ground_retouch.py 修掉原有的車）分成路面種類，給動力學模擬決定地面的摩擦係數。

python3 viewer/tools/ground_surface.py  ->  viewer/src/surface_data.js

空拍圖在場景裡鋪成 255.6 m × 117.2 m 的地面（和 KY ROVER-01 頁面相同的位置）。這裡把它切成 0.25 m 的格子，
每格依顏色判成：0 柏油、1 標線（白、黃色油漆：斑馬線、車道線、箭頭）、2 草地與植栽、3 其他（水泥、屋頂等）。
照片是斜拍的，不是正射影像，所以這是「照片上看到什麼就當成什麼」，不是測量過的地圖。
"""
import base64
from pathlib import Path

import numpy as np
from PIL import Image

from ground_retouch import load

ROOT = Path(__file__).resolve().parents[2]
W_M, D_M = 255.6, 117.2            # 地面圖的實際大小
CX, CZ = 44.2, 22.2                # 中心位置（x 沿車道、z 橫向）
CELL = 0.25

im = load().astype(np.int16)                 # 和場景地面同一張修過的圖；車以外的像素和原圖相同
r, g, b = im[..., 0], im[..., 1], im[..., 2]
mx, mn = im.max(axis=2), im.min(axis=2)
cls = np.full(r.shape, 3, np.uint8)
cls[(mx < 178) & (mx - mn < 34)] = 0                                         # 深灰：柏油
cls[(g > r + 12) & (g > b + 12)] = 2                                         # 偏綠：草地、樹
cls[((mn > 165) & (mx - mn < 45)) | ((r > 150) & (g > 115) & (b < 110) & (r - b > 60))] = 1   # 白或黃：標線

nx, nz = round(W_M / CELL), round(D_M / CELL)
grid = np.zeros((nz, nx), np.uint8)
h, w = cls.shape
for j in range(nz):
    y0, y1 = int(j * h / nz), max(int((j + 1) * h / nz), int(j * h / nz) + 1)
    for i in range(nx):
        x0, x1 = int(i * w / nx), max(int((i + 1) * w / nx), int(i * w / nx) + 1)
        blk = cls[y0:y1, x0:x1].ravel()
        cnt = np.bincount(blk, minlength=4)
        grid[j, i] = 1 if cnt[1] * 2 >= blk.size else int(cnt.argmax())      # 一半以上是油漆就算標線

flat = grid.ravel()
pad = (-flat.size) % 4
flat = np.concatenate([flat, np.zeros(pad, np.uint8)])
packed = (flat[0::4] | (flat[1::4] << 2) | (flat[2::4] << 4) | (flat[3::4] << 6)).astype(np.uint8)   # 每格 2 bit
share = np.bincount(grid.ravel(), minlength=4) / grid.size
out = ROOT / "viewer" / "src" / "surface_data.js"
out.write_text(
    "// 由 viewer/tools/ground_surface.py 從 out/ground.jpg（修掉原有的車之後）產生，不要手改。\n"
    "// 沙崙場地空拍圖的路面種類格網：每格 2 bit（0 柏油、1 標線、2 草地、3 其他），一列一列由 z 小到大、x 小到大。\n"
    f"export const SURFACE = {{ x0: {CX - W_M / 2}, z0: {CZ - D_M / 2}, cell: {CELL}, nx: {nx}, nz: {nz}, w: {W_M}, d: {D_M}, cx: {CX}, cz: {CZ},\n"
    f"  data: '{base64.b64encode(packed.tobytes()).decode()}' }};\n")
print(f"{nx}×{nz} 格，{out.stat().st_size / 1024:.0f} KB；柏油 {share[0]:.0%}、標線 {share[1]:.0%}、草地 {share[2]:.0%}、其他 {share[3]:.0%}")
Image.fromarray((np.array([[70, 70, 75], [240, 240, 235], [90, 150, 70], [170, 160, 150]], np.uint8))[grid]).save("/tmp/claude-0/-home-user-000/f849d739-bb56-5454-8f07-cd92c842ae2b/scratchpad/kyrover/surface_preview.png") if Path("/tmp/claude-0/-home-user-000/f849d739-bb56-5454-8f07-cd92c842ae2b/scratchpad/kyrover").exists() else None
