# KY ROVER-01 的 Blender 模型、動畫與設計圖

這個資料夾把網頁模擬器裡的 KY ROVER-01 搬進 Blender：依同一組參數建出 3D 模型，把模擬器算出的爬梯過程重播成關鍵影格動畫，並輸出算圖、預覽影片和有尺寸標註的設計圖。兩個設計（原始概念、掃描建議）各一套。

> **Blender 在這裡不做物理。** 車子怎麼動是 `src/kin.js` 算的；Blender 只負責建模、重播和算圖。所以 `.blend` 裡的動作和網頁完全一致，但你在 Blender 裡拖動車子時，它不會自己和樓梯互動。

## 成品（`out/<design>/`，design = `concept` 或 `sweep`）

| 檔案 | 內容 |
|---|---|
| `ky-rover-01-<design>.blend` | 模型、樓梯場景、4 台相機、約 35 秒的上下樓動畫（24 fps）|
| `ky-rover-01-<design>-drawing.pdf` / `.png` | 設計圖：A2、比例 1:5、第三角法三視圖加尺寸 |
| `hero.jpg`、`stairs.jpg`、`stairs_side.jpg` | 算圖：起點主視、樓梯中段 3/4 視角與側視 |
| `internals.jpg` | 拿掉外殼和外殼上的配件後的內部配置：電池、驅動馬達、履帶臂軸、電腦 |
| `ky-rover-01-<design>.mp4` | 動畫預覽影片 |

## 開啟 `.blend`

- 用 **Blender 5.2 或更新版本**開啟（檔案是 5.2.3 存的，較舊的版本可能開不了）。較舊的版本請用下面的腳本自己重新產生。
- 按空白鍵播放。時間軸上有 4 個標記：`climb`（開始爬）、`top`（到頂）、`descent`（開始下樓）、`floor`（回到地面）。
- 相機：`Camera Hero`、`Camera Stairs`、`Camera Side`、`Camera Front`，都跟著車子走。在大綱視窗選一台相機後按 Ctrl+Numpad 0 切換。
- 想看內部：在大綱視窗把 `Shells`（外殼）和 `Fittings`（裝在外殼上的配件）兩個集合隱藏。
- 檔案設定成 Cycles 算圖。有顯示卡的話，可以在算圖設定改用 EEVEE 或 GPU，會快很多。

## 自己重現（4 步）

需要 Node.js 20+、Blender（或 `pip install bpy`）、Python 3。影片另外需要 ffmpeg，轉 PDF 需要 `playwright`。

```
# 1. 從模擬器匯出參數和軌跡 → blender/data/<design>.json
node blender/export.mjs

# 2. 建模、存檔、算圖、輸出三視圖線稿
cd blender
blender -b -P build_rover.py -- --data data/sweep.json --out out/sweep --blend --stills --ortho

# 3. 設計圖：線稿 + 尺寸標註 → SVG → PDF / PNG
python3 drawing_sheet.py data/sweep.json out/sweep
node sheet_to_pdf.cjs out/sweep/ky-rover-01-sweep-drawing.svg

# 4. 動畫：算出影格再合成影片（A B STEP = 起始影格、結束影格、間隔）
blender -b -P build_rover.py -- --data data/sweep.json --out out/sweep --anim 1 833 2 --res 640 360 --samples 16
ffmpeg -framerate 12 -pattern_type glob -i 'out/sweep/frames/*.png' -c:v libx264 -pix_fmt yuv420p out/sweep/ky-rover-01-sweep.mp4
```

驗證產生的 `.blend`（關鍵影格是否等於模擬器、實際外形尺寸是否等於設計圖上的數字、履帶是否落在地面）：

```
python verify_blend.py data/sweep.json out/sweep/ky-rover-01-sweep.blend     # 需要 pip install bpy
```

把 `sweep` 換成 `concept` 就是原始概念設計。沒有安裝 Blender 主程式時，第 2、4 步可以改用 `python build_rover.py -- ...`（需先 `pip install bpy`）。

## 想改設計

所有尺寸的唯一來源是 `src/kin.js`：

1. 改 `P`（共用的假設值）或 `DESIGNS`（每個設計覆寫的值：`flipL` 臂長、`axle` 軸距、`com` 重心）。
2. `node check.mjs` 確認新設計還能安全上下樓梯。
3. 重跑上面的 4 步。模型、動畫、設計圖上的尺寸都會跟著變。

## 模型是怎麼建的（`build_rover.py`）

- **座標**：所有零件都用模擬器的車體座標寫（x 向前、y 向上、z 向右），掛在一個叫 `Frame` 的空物件下；`Frame` 轉 90° 對到 Blender 的 Z 向上世界。所以腳本裡的數字和 `src/kin.js`、`src/rover.js` 一一對應。
- **階層**：`Rover`（位置和俯仰，有關鍵影格）→ `Frame` → 車殼、輪子、4 個 `Flipper` 樞軸（各自繞 z 軸轉，有關鍵影格）→ 臂的側板、滑輪、履帶。
- **零件**：用 `bmesh` 直接建網格。車殼是「2D 外形拉伸」加倒角修改器；輪子是圓柱；臂的側板是兩個圓的外包絡加一個長槽。
- **履帶**：一片履帶片（連結板加防滑齒）用 Array 修改器複製成一整圈，再用 Curve 修改器沿一條封閉曲線彎曲。曲線就是兩個輪子的外切線加圓弧。把履帶片物件沿自己的 x 軸移動，整條履帶就會轉；動畫用模擬器的履帶行程來驅動這個位移。
- **動畫**：`export.mjs` 以 120 Hz 跑模擬、每秒取 24 格，每格 6 個數字（位置 X、高度 h、俯仰、前臂角、後臂角、履帶行程）。`animate()` 把它們逐格寫成關鍵影格。
- **設計圖**：`--ortho` 把車子放平、臂伸直，用白色材質加 Freestyle 描邊，從側面、上方、正前方各算一張正投影，三張的比例相同（每公尺 1500 像素）。`drawing_sheet.py` 把它們排到 A2 圖紙上，尺寸線和數字由參數計算後畫上去，不是從圖上量的。

## 已驗證的部分（`verify_blend.py`，兩個設計都通過）

- 取 6 個影格比對 `.blend` 的姿態（位置、俯仰、前後臂角、履帶行程）和模擬器資料，最大差異約 0.000004。
- 車子放平、臂伸直時，量模型的實際外形（含修改器）：全長、全寬、甲板高、雷達頂高、車腹離地高都等於設計圖上的數字（誤差 1.5 mm 內），履帶最低點在地面上。

## 限制

- 只在 Blender 5.2.3、無顯示卡的 Cycles（CPU）下測試過。腳本沒有在 4.x 上實際跑過。
- 模型是外形模型：沒有壁厚、軸承、螺絲，內部零件只是佔位的方塊和圓柱。它不是可以加工的 CAD 模型。
- 履帶和樓梯的接觸是重播出來的，不是 Blender 算的。履帶片在轉彎處是剛性的小方塊，會有微小的穿插。
- 設計圖的所有尺寸都是假設值，圖上有標示。實體製作請看 `../docs/BUILD.md`。
