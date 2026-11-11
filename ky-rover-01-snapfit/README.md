# 000
## KY ROVER-01 SnapFit

用 three.js 以程式建模的 KY ROVER-01：零件平鋪、逐層組裝、爆炸檢視，以及在沙崙機器人越野賽道上的自主巡航模擬。

- 直接開啟 `ky-rover-01.html`（單一檔案，可離線；字型離線時改用系統字型）。
- 原始碼在 `src/`：`parts.js` 零件與規格、`course.js` 賽道、`sim.js` 巡航模擬、`main.js` 頁面。
- `npm install` 後，`npm run build` 重新產生 HTML，`npm run check` 無頭跑完兩個設計的七關。

外形尺寸取自 ky-rover-01 的 Blender 模型與設計圖；內部零件、質量與重心是估計值，巡航是準靜態模擬（不含牽引力與馬達扭矩限制），不能直接當加工圖或性能驗證。
