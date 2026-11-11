# 000
## KY ROVER-01 SnapFit

用 three.js 以程式建模的 KY ROVER-01：零件平鋪、逐層組裝、爆炸檢視、線束，以及在沙崙機器人越野賽道上的自主巡航模擬；同一份模型可匯入 Blender 算圖。

- 直接開啟 `ky-rover-01.html`（單一檔案，可離線；字型離線時改用系統字型）。
- 原始碼在 `src/`：`parts.js` 零件與規格、`course.js`／`course3d.js` 賽道、`sim.js` 巡航模擬、`main.js` 頁面。
- `npm install` 後，`npm run build` 重新產生 HTML，`npm run check` 無頭跑完兩個設計的七關。

### Blender 賽道算圖（`blender/`）

```
node blender/export.mjs sweep            # concept 或 sweep；匯出賽道與各關擺好姿態的車體到 blender/data/（GLB）
python blender/render_course.py          # 需 pip install bpy==5.2.3；或 blender -b -P blender/render_course.py
```

成品在 `blender/out/`：兩個設計各有七關與全景的 JPG（`shalun-<設計>-<關卡>.jpg`）和 `ky-rover-01-<設計>-shalun.blend`（賽道加車體，每個零件一個物件）。車體姿態與履帶臂角度取自 `src/sim.js` 在該位置的模擬結果；Blender 只負責匯入、打光與算圖，不做物理。

### 設計圖冊（`drawings/`）

`ky-rover-01-<設計>-drawings.pdf`：A3 橫式、一頁一張，含總組立三視圖與主要尺寸、車腹與甲板配置圖、每種零件一頁（三視圖、外形尺寸、加工件的孔位表）、主電源電路圖、急停安全迴路圖、訊號方塊圖、線束表與零件總表。

```
npm run build                            # 產生 drawings/drawings.html
node drawings/make_pdf.cjs sweep         # concept 或 sweep；需 playwright 與 Chromium
```

視圖與尺寸數字都由 `src/parts.js` 的模型算出，改模型後重跑即可。

### 限制

外形尺寸取自 ky-rover-01 的 Blender 模型與設計圖；內部零件、質量與重心是估計值，巡航是準靜態模擬（不含牽引力與馬達扭矩限制），不能直接當加工圖或性能驗證。
