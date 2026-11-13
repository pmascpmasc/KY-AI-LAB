// 三台車的驅動參數（動力學模擬用）。網頁、viewer/summary.mjs、viewer/test_dyn.mjs 共用。
// 出力上限以「每條履帶在地面的推力」表示：推力 = 鏈輪扭矩 ÷ 驅動輪半徑。
//
// TANK600-R：48 V 1 kW 伺服馬達 3.2 N·m × 25:1 減速 × 效率 0.9 = 鏈輪 72 N·m（額定），短時 2.5 倍 = 180 N·m；
//            鏈輪節圓半徑 95 mm → 推力 758 N（額定）／1895 N（短時）；3000 rpm → 1.19 m/s。
// TANK600 原機：規格書只有 24 V 350 W ×2、0–5 km/h、爬坡 45°。推力上限是假設值：
//            額定 = 350 W × 0.8 ÷ 1.39 m/s ≈ 200 N，短時取 3 倍 600 N（130 kg 爬 45° 每側要 451 N，所以至少要這麼多）。
const COMMON = { Kp: 4000, Ki: 30000, rr: 0.05, visc: 20 };   // 帶速控制增益、履帶與輪系內部阻力（重量的 5% ＋ 黏滯）

export const DRIVE = {
  std: { ...COMMON, vMax: 1.389, vObstacle: 0.3, rDrive: 0.13, Frated: 200, Fpeak: 600, Ppeak: 700, mBelt: 20 },
  RD: { ...COMMON, vMax: 1.194, vObstacle: 0.25, rDrive: 0.095, Frated: 758, Fpeak: 1895, Ppeak: 2500, mBelt: 30 },
  RE: { ...COMMON, vMax: 1.194, vObstacle: 0.25, rDrive: 0.095, Frated: 758, Fpeak: 1895, Ppeak: 2500, mBelt: 30 },
};
