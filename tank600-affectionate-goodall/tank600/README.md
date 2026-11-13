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

## 沙崙越野賽道模擬測試

展示頁的「開上沙崙賽道 →」會把 TANK600 放上沙崙越野賽道，依序跑七關，並逐關判定。
賽道模式上方可以換車：TANK600 原機、TANK600-RD 柴油款、TANK600-RE 電動款（後兩款是 `../tank600r/` 的越障改款，
模型是 `../tank600r/cad/web_mesh.py` 轉出的輕量網格）。面板的「三台車總表」是 `viewer/summary.mjs` 預先算好的七關判定。
下表是原機的結果；RD、RE 的結果見 `../tank600r/README.md`。
賽道的尺寸、地形與路線移植自 KY ROVER-01 頁面的沙崙越野賽道（依 NCAIR 簡報），正式規格以主辦單位公告為準。

不開瀏覽器也能跑：`node viewer/test_sim.mjs [割草高度 mm]`。目前結果（刀盤升到 150 mm）：

| 關 | 項目 | 判定 | 主要原因 |
|---|---|---|---|
| 1 | 跨越障礙 | 不通過 | 10／15／20 cm 橫桿高於可攀越的 8.5 cm（前惰輪軸心高）；5 cm 可過 |
| 2 | 泥水坑 | 通過 | 需求摩擦係數 0.13，假設濕泥 0.3 |
| 3 | 樓梯上行與平台 | 不通過 | 20 cm 階高於 8.5 cm |
| 4 | 斜坡下行 | 通過 | 俯仰 20°，低於前翻角 56° |
| 5 | 固定障礙繞行 | 通過 | 平地 |
| 6 | 交叉俯仰側傾坡道 | 通過 | 俯仰 10.8°、側傾 7.8° |
| 7 | 礫石堆坡面 | 通過 | 俯仰 20.3°、側傾 4.1° |

這是**準靜態幾何模擬**：姿態由履帶外形與車腹輪廓貼著地形、重心最低求得，判定依四項規則
（垂直障礙 ≤ 可攀越高度、俯仰／側傾 ≤ 規格坡度與靜態翻覆角、需求摩擦係數 ≤ 地面假設值、車腹不先觸地）。
不含引擎與馬達扭矩、打滑、陷入、衝擊與履帶變形。重心是把機重 130 kg 依 `cad/tank600.py` 的
`MASS_BUDGET` 假設分配估得；各關地面摩擦係數也是假設值。

## 重新產生

```bash
pip install cadquery
python3 cad/tank600.py        # 模型 → STEP / GLB / parts.json
python3 cad/check.py          # 驗證：外形、刀片迴轉、升降行程、零件干涉、STEP 讀回
python3 cad/drawings.py       # 設計圖 SVG（隱藏線消除投影）
node cad/render_drawings.cjs  # SVG → PDF / PNG（需要 playwright + Chromium）
node viewer/summary.mjs       # 三台車的七關總表 → out/course_summary.json（需先有 ../tank600r/out/sim_D.json、sim_E.json）
cd viewer && npm install && node build.mjs   # 展示頁 → out/tank600_snapfit.html
node viewer/test_sim.mjs 150  # 沙崙賽道七關（無頭）
```

尺寸都是 `cad/tank600.py` 開頭的參數，改了重跑即可；`check.py` 會確認模型仍符合規格書。

## 展示頁與 snapfit 的差異

採用的是 snapfit 的呈現手法（單頁離線、散落/逐層組裝/分解轉盤、零件計數、組裝層清單、即時規格卡、24.5 秒自動導覽、
點按後交給使用者、25 秒沒動作交回導覽），程式是另外寫的，沒有使用它的引擎。兩點刻意不同：

- 顏色用產品本身的紅/黑，而不是 snapfit 規定的白甲＋青色配色（青色只留給「零件到位」的狀態）。
- 沒有配樂與假游標。

字型 Unbounded、Space Grotesk 為 SIL OFL 授權（`viewer/fonts/`）；three.js 為 MIT 授權。
