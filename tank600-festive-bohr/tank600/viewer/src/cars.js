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

// KY ROVER-01：48 V 400 W 伺服（1.27 N·m／3000 rpm）× 總速比 48:1，輪上連續約 52 N·m（零件表所載），
//            主動輪節圓半徑 95.5 mm → 推力額定 545 N；短時取 2.5 倍 = 1360 N（假設）；3000 rpm → 0.63 m/s，巡航取 0.6。
DRIVE.KYC = DRIVE.KYS = { ...COMMON, vMax: 0.6, vObstacle: 0.25, vMud: 0.35, rDrive: 0.0955, Frated: 545, Fpeak: 1360, Ppeak: 1000, mBelt: 20 };

// M4（車行姿態，四輪差速轉向）：輪馬達是 25D 9.7:1 12 V 直流齒輪馬達，取同級市售品的典型值（無載約 1000 rpm、堵轉約 0.27 N·m，假設值），
//            經輪緣齒圈再減速 105:8（模型的齒比，推定）→ 每輪堵轉約 3.5 N·m、無載約 1.0 m/s；輪半徑 125 mm → 每輪堵轉推力約 28 N。
//            每側兩輪：短時 57 N、額定取一半 28 N；功率上限 36 W（論文：每顆輪馬達 12 V、1–3 A，取 3 A 的一半變成機械功）；巡航 0.8 m/s。
//            推進器不參與（飛行不在這個模擬裡）。
DRIVE.M4 = { Kp: 200, Ki: 1500, rr: 0.05, visc: 1, vMax: 0.8, vObstacle: 0.2, vMud: 0.3, rDrive: 0.125, Frated: 28, Fpeak: 57, Ppeak: 36, mBelt: 1, muEdge: 0.8 };
export function m4Params(c) {
  return {
    name: 'M4 Morphobot', mass_kg: c.mass, cg: [c.cg[0], -c.cg[2], c.cg[1]], cg_ride_frac: 0,
    belly: [
      { name: '起落架', pts: [[-120, 125], [120, 125]], y: 48, rides: false },
      { name: '電池', pts: [[-75, 205], [75, 205]], y: 25, rides: false },
      { name: '相機', pts: [[178, 219], [202, 219]], y: 40, rides: false },
      { name: '機架', pts: [[-200, 250], [200, 250]], y: 70, rides: false },
    ],
    grade_spec_deg: 45, v_max: 0.8, cut_h_model: 80, tilt_limit_deg: null, size_h: c.size.H, size_w: c.size.W,
    // 四足步行：四條腿各自前後擺（髖伺服 55 kg·cm ≈ 5.4 N·m，論文）；擺速、步幅、抬腳高度是假設值。
    // 擺動中的腿靠外展把輪子抬離地面，模擬裡簡化成把那個輪子往髖關節收 liftMax（外展約 40° 時輪心升高的量）。
    arms: { legs: 4, rest: 0, max: 80, rate: 150, torque: 5.4, L: c.dims.LEG, stride: 25, stepHigh: 70, liftMax: 41, cycle: 1.6 },
  };
}

// KY ROVER-01 的模擬參數：由模型包裡的尺寸與估計質量組出來（c = web_kyrover.json 裡的一個版本）。
// 車腹離地 70 mm、減速機護底罩 39 mm、履帶臂上限（轉速 55°/s、±70°、致動器輸出 ≤ 180 N·m）都取自 KY ROVER-01 頁面。
export function kyParams(c) {
  const { a, F } = c;
  return {
    name: `KY ROVER-01 ${c.label}`, mass_kg: c.mass, cg: [c.cg[0], -c.cg[2], c.cg[1]], cg_ride_frac: 0,
    belly: [
      { name: '車腹', pts: [[-a - 150, 70], [a + 160, 70]], y: 150, rides: false },
      { name: '減速機護底罩', pts: [[a - 75, 39], [a + 75, 39]], y: 60, rides: false },
      { name: '減速機護底罩', pts: [[-a - 75, 39], [-a + 75, 39]], y: 60, rides: false },
    ],
    grade_spec_deg: 45, v_max: 0.6, cut_h_model: 80, tilt_limit_deg: null, size_h: 443, size_w: 822,
    step_max_mm: Math.round(105 + F * Math.sin((70 * Math.PI) / 180)),
    arms: { a, F, rest: 25, max: 70, rate: 55, torque: 180, rRoot: 105, rTip: 65.5, gauge: 290 },
  };
}
