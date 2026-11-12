# TANK600 履帶式遙控割草機 — 3D 參考模型

依產品照片與 MAX-POWER TANK600 規格書反推的參數化 3D 模型，並以
[Kaivenofficial/snapfit](https://github.com/Kaivenofficial/snapfit) 的概念呈現：
零件散落在地 → SNAPFIT 逐層組裝 → 分解轉盤 → 復位，全部在一個可離線開啟的 HTML 裡。

> 這是**參考模型**，不是原廠圖面。只有外形 920×980×420 mm、割草寬度 540 mm、割草高度 30~150 mm
> 取自規格書，其餘尺寸皆由照片比例推定，不可直接作為製造依據。

## 檔案（`out/`）

| 檔案 | 內容 |
|---|---|
| `tank600.step` | CAD 組立檔（AP214，125 個零件、依 9 個組裝層分組、含名稱與顏色），可用 SolidWorks / Fusion / FreeCAD 開啟 |
| `tank600_option_plow.step` | 選配推雪鏟（與主檔同一座標系，可直接插入；安裝時取代前保險桿） |
| `tank600.glb` | 網格檔（glTF 2.0，公尺、Y 向上，含推雪鏟），可用 Blender / Windows 3D 檢視器 / 網頁開啟 |
| `tank600_snapfit.html` | snapfit 概念的展示頁（單一檔案、離線可開） |
| `tank600_drawings.pdf` | 設計圖 A3 ×2：總組立三視圖＋等角圖（1:8）、分解圖＋零件表 |
| `tank600_drawing_1/2.svg`、`.png` | 同上，向量檔與預覽圖 |
| `parts.json` | 零件清單（名稱、組裝層、材質、分解位移、邊界框） |

座標：X = 前進方向、Y = 左、Z = 上，原點在地面的機體中心，單位 mm（GLB 為公尺）。

## 資料來源與假設

- **規格書**（TANK600）：LONCIN 7.5 HP、割草寬度 540、割草高度 30~150、體積 920×980×420、24 V、350 W 無刷馬達、遙控 500 m、130 kg。
- **照片**（made-in-china 商品頁 6 張）：外觀、零件配置與比例。商品頁標題寫遙控 1000 m，與規格書的 500 m 不一致，本模型一律以規格書為準。
- 「體積 920×980×420」解讀為 長×寬×高（照片俯視的長寬比約 1:1.07，與 920:980 吻合）。
- 全高 420 假設對應割草高度 80 mm 的狀態（引擎直結在刀盤上，會隨割草高度升降）。
- 照片看不到的零件（驅動馬達、電池、控制器的位置，離合桿的功能）為推定，零件表備註欄有標示。
- 標準配置為前保險桿（規格書與主照片）；照片 2~5 的推雪鏟做成選配。

## 重新產生

```bash
pip install cadquery
python3 cad/tank600.py        # 模型 → STEP / GLB / parts.json
python3 cad/check.py          # 驗證：外形、刀片迴轉、升降行程、零件干涉、STEP 讀回
python3 cad/drawings.py       # 設計圖 SVG（隱藏線消除投影）
node cad/render_drawings.cjs  # SVG → PDF / PNG（需要 playwright + Chromium）
cd viewer && npm install && node build.mjs   # 展示頁 → out/tank600_snapfit.html
```

尺寸都是 `cad/tank600.py` 開頭的參數，改了重跑即可；`check.py` 會確認模型仍符合規格書。

## 展示頁與 snapfit 的差異

採用的是 snapfit 的呈現手法（單頁離線、散落/逐層組裝/分解轉盤、零件計數、組裝層清單、即時規格卡、24.5 秒自動導覽、
點按後交給使用者、25 秒沒動作交回導覽），程式是另外寫的，沒有使用它的引擎。兩點刻意不同：

- 顏色用產品本身的紅/黑，而不是 snapfit 規定的白甲＋青色配色（青色只留給「零件到位」的狀態）。
- 沒有配樂與假游標。

字型 Unbounded、Space Grotesk 為 SIL OFL 授權（`viewer/fonts/`）；three.js 為 MIT 授權。
