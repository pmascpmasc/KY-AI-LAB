// 沙崙越野賽道：尺寸、地形高度函式與巡航路線（純計算，不依賴 three.js）。
// 尺寸與配置沿用「KY ROVER-01 SnapFit／沙崙越野賽道 3D」頁面的定義（依 NCAIR 簡報），
// 正式規格以主辦單位賽前公告為準。座標：x 沿車道、z 橫向、y 向上，單位 m。

export const W = {
  L: 96, ZO: 4.5, ZR: -4.5, laneW: 2.4,
  hurdles: [[14.5, 0.05], [17, 0.1], [19.5, 0.15], [22, 0.2]],        // [x, 橫桿高]，桿厚 0.1
  mud: [31.4, 51.4],
  stairs: { x0: 76, rise: 0.2, n: 5, slope: 35, width: 1.2, platform: 4, ramp: 20 },
  pitch: [72.7, 92.7],
  gravel: [31.4, 51.4],
  loop: [[96, 4.5], [102, 7], [109.5, 8.5], [117, 6], [120.5, -2], [117, -10], [109.5, -12], [102, -9], [96, -4.5]],
  // 賽道旁的建物，位置由空拍圖量出（圖上 1 px ≈ 0.125 m），高度是估計值。x0..x1 沿車道、z0..z1 橫向、h 高。
  // img = 它在空拍圖上佔的範圍 [x0, z0, x1, z1]：照片是斜拍的，牆面在圖上是「倒」在地上的一塊；
  //       場景裡把這一塊貼到 3D 牆的南面，地上原本的影像用路面色蓋掉。
  buildings: [
    { name: '街景立面牆', kind: 'wall', x0: 26.2, x1: 52.7, z0: 15.3, z1: 15.8, h: 7, img: [26.23, 10.4, 52.69, 15.77] },
    { name: '街景立面牆', kind: 'wall', x0: 74.9, x1: 103.0, z0: 14.3, z1: 14.8, h: 7, img: [74.9, 9.53, 102.98, 14.77] },
    { name: '大型看板牆', kind: 'wall', x0: 25.6, x1: 52.8, z0: 28.9, z1: 29.4, h: 6.5, img: [25.6, 24.38, 52.81, 29.37] },
    { name: '大型看板牆', kind: 'wall', x0: 77.4, x1: 105.85, z0: 28.1, z1: 28.6, h: 6.5, img: [77.4, 23.26, 105.85, 28.62] },
    { name: '崗亭', kind: 'kiosk', x0: 35.7, x1: 38.5, z0: -12.2, z1: -9.7, h: 2.8, img: [35.71, -12.56, 38.46, -9.69] },
    { name: '崗亭', kind: 'kiosk', x0: 44.6, x1: 47.4, z0: -12.95, z1: -10.45, h: 2.8, img: [44.58, -13.31, 47.45, -10.44] },
  ],
};
const rad = (d) => (d * Math.PI) / 180;

// 樓梯的衍生尺寸：踏面深、平台起訖、下坡長
export const ST = (() => {
  const s = W.stairs;
  const tread = s.rise / Math.tan(rad(s.slope));
  const px0 = s.x0 + s.n * tread;
  const top = s.rise * s.n;
  const rampLen = top / Math.tan(rad(s.ramp));
  return { tread, px0, pEnd: px0 + s.platform, rampLen, rEnd: px0 + s.platform + rampLen, top };
})();

const T15 = Math.tan(rad(15));
// 各關的局部高度函式：i = 沿車道距離 (0..20)，t = 橫向 (0..2.4)

// 第 6 關 交叉俯仰側傾坡道（ASTM E2827）：1.2 m 見方、坡面 15° 的坡板排兩排、共 16 列（19.2 m，頭尾各留 0.4 m 平板）。
// 車子是從 i = 20 那一端開進來的：第一列（r = 15）兩塊都是上坡的進場坡；之後每一列一塊前後傾、一塊左右傾，
// 逐列交換方向，四塊坡板的低角湊成一個凹點（風車狀）。相鄰坡板的高邊與低邊之間是直立的台階，最高 32 cm。
// 簡報只給「20 m × 2.4 m、坡面 15°、邊框 10 cm」與一張示意照片；坡板的大小與排法是依 ASTM E2827 與照片推定的。
export const CROSS = { size: 1.2, rows: 16, i0: 0.4, deck: 0.02, rise: 1.2 * T15 };
// 坡板往哪邊升高：0 = +i、1 = +t、2 = −i、3 = −t
export const crossDir = (r, c) => (r === CROSS.rows - 1 ? 2 : r % 2 === 0 ? (c ? 1 : 2) : (c ? 0 : 3));
export const hCross = (i, t) => {
  const s = i - CROSS.i0;
  if (s < 0 || s >= CROSS.rows * CROSS.size || t < 0 || t > 2.4) return CROSS.deck;
  const r = Math.floor(s / CROSS.size);
  const c = t < 1.2 ? 0 : 1;
  const u = s - r * CROSS.size;
  const v = t - c * 1.2;
  const d = crossDir(r, c);
  return CROSS.deck + T15 * (d === 0 ? u : d === 1 ? v : d === 2 ? CROSS.size - u : CROSS.size - v);
};
// 第 7 關 礫石堆坡面（ASTM E2991）：整條車道鋪一層礫石，中段是一堆約 1 m 高的碎石堆（底長約 8 m，最陡約 19°），
// 兩端是比較平的進入區與離開區。簡報的規格是「20 m × 2.4 m、最高礫石堆 1 m」，堆的長度與坡度是照示意圖估的。
export const hGravel = (i, t) => {
  const edge = Math.min(1, i / 0.5, (20 - i) / 0.5);                    // 兩端斜接回地面
  const k = Math.max(0, 1 - Math.abs(i - 10) / 4);
  const pile = 0.9 * k * k * (3 - 2 * k) * (0.9 + 0.1 * Math.sin((Math.PI * t) / 2.4));
  const rough = 0.03 * (Math.sin(i * 7.1 + t * 3.3) + Math.sin(i * 13.7 - t * 9.1)) * 0.5 * (0.4 + k);
  return Math.max(0.02, (0.07 + pile + rough) * edge);
};
export const hMud = (i, t) => 0.03 + 0.03 * Math.sin(i * 1.7) * Math.cos(t * 2.3);

// 賽道上任一點的地面高度
export function height(x, z) {
  const e = z - W.ZO;
  const n = z - W.ZR;
  if (Math.abs(e) <= 1.2) {
    for (const [s, r] of W.hurdles) if (Math.abs(x - s) <= 0.05) return r;
    if (x >= W.mud[0] && x <= W.mud[1]) return hMud(x - W.mud[0], e + 1.2);
    if (Math.abs(e) <= W.stairs.width / 2 && x >= W.stairs.x0 && x <= ST.rEnd) {
      if (x < ST.px0) return W.stairs.rise * (Math.floor((x - W.stairs.x0) / ST.tread) + 1);
      return x <= ST.pEnd ? ST.top : ST.top * (1 - (x - ST.pEnd) / ST.rampLen);
    }
  }
  if (Math.abs(n) <= 1.2) {
    if (x >= W.pitch[0] && x <= W.pitch[1]) return hCross(x - W.pitch[0], n + 1.2);
    if (x >= W.gravel[0] && x <= W.gravel[1]) return hGravel(x - W.gravel[0], n + 1.2);
  }
  return 0;
}

// 向心 Catmull-Rom：每段切 n 份
function spline(pts, n) {
  const out = [];
  const ext = [[2 * pts[0][0] - pts[1][0], 2 * pts[0][1] - pts[1][1]], ...pts,
    [2 * pts.at(-1)[0] - pts.at(-2)[0], 2 * pts.at(-1)[1] - pts.at(-2)[1]]];
  for (let s = 1; s < ext.length - 2; s++) {
    const [r, a, o, c] = [ext[s - 1], ext[s], ext[s + 1], ext[s + 2]];
    const dt = (p, q) => Math.pow(Math.hypot(p[0] - q[0], p[1] - q[1]), 0.5) || 1e-4;
    const h = 0;
    const d = dt(r, a);
    const u = d + dt(a, o);
    const p = u + dt(o, c);
    for (let x = 0; x < n; x++) {
      const v = d + ((u - d) * x) / n;
      out.push([0, 1].map((f) => {
        const E = ((d - v) / (d - h)) * r[f] + ((v - h) / (d - h)) * a[f];
        const g = ((u - v) / (u - d)) * a[f] + ((v - d) / (u - d)) * o[f];
        const w = ((p - v) / (p - u)) * o[f] + ((v - u) / (p - u)) * c[f];
        const U = ((u - v) / (u - h)) * E + ((v - h) / (u - h)) * g;
        const I = ((p - v) / (p - d)) * g + ((v - d) / (p - d)) * w;
        return ((u - v) / (u - d)) * U + ((v - d) / (u - d)) * I;
      }));
    }
  }
  out.push(pts.at(-1).slice());
  return out;
}
const cumLen = (pts) => {
  const t = [0];
  for (let e = 1; e < pts.length; e++) t.push(t[e - 1] + Math.hypot(pts[e][0] - pts[e - 1][0], pts[e][1] - pts[e - 1][1]));
  return t;
};
function resample(pts, step) {
  const e = cumLen(pts);
  const out = [];
  let r = 0;
  for (let a = 0; a <= e.at(-1); a += step) {
    while (r < e.length - 2 && e[r + 1] < a) r++;
    const o = (a - e[r]) / (e[r + 1] - e[r] || 1);
    out.push([pts[r][0] + (pts[r + 1][0] - pts[r][0]) * o, pts[r][1] + (pts[r + 1][1] - pts[r][1]) * o]);
  }
  return out;
}

export const STEP = 0.05; // 路線取樣間距

// 路線：去程車道 → 迴轉圈（繞樁蛇行）→ 回程車道；並定出七關在路線上的起訖距離
export function buildRoute() {
  const loop = resample(spline(W.loop, 40), STEP);
  const at = (E) => {
    const g = Math.min(loop.length - 2, Math.floor(E * (loop.length - 1)));
    const w = loop[g];
    const U = loop[g + 1];
    const I = Math.hypot(U[0] - w[0], U[1] - w[1]);
    return { p: w, d: [(U[0] - w[0]) / I, (U[1] - w[1]) / I] };
  };
  const barriers = [];
  let side = 1;
  for (let E = 0.08; E < 0.95; E += 0.12) {
    const { p, d } = at(E);
    const U = [-d[1] * side, d[0] * side];
    barriers.push({ t: E, side, a: [p[0] + U[0] * 0.3, p[1] + U[1] * 0.3], b: [p[0] + U[0] * 1.7, p[1] + U[1] * 1.7], yaw: -Math.atan2(U[1], U[0]) });
    side *= -1;
  }
  const knots = [[0, 0], ...barriers.map((E) => [E.t, -E.side * 0.8]), [1, 0]];
  const offset = (E) => {
    let g = 0;
    while (g < knots.length - 2 && knots[g + 1][0] < E) g++;
    const w = (E - knots[g][0]) / (knots[g + 1][0] - knots[g][0]);
    return knots[g][1] + (knots[g + 1][1] - knots[g][1]) * (0.5 - 0.5 * Math.cos(Math.PI * Math.max(0, Math.min(1, w))));
  };
  const weave = loop.map((E, g) => {
    const w = g / (loop.length - 1);
    const { d } = at(Math.min(w, 0.9999));
    const I = offset(w);
    return [E[0] - d[1] * I, E[1] + d[0] * I];
  });
  const path = resample([[0.6, W.ZO], [W.L, W.ZO], ...weave.slice(1, -1), [W.L, W.ZR], [0.6, W.ZR]], STEP);
  const S = cumLen(path);
  const total = S.at(-1);
  const out = (x) => x - 0.6;                    // 去程：x → 路線距離
  const loopA = W.L - 0.6;
  const loopB = total - (W.L - 0.6);
  const back = (x) => loopB + (W.L - x);         // 回程
  const stations = [
    { n: 1, name: '跨越障礙', std: 'ASTM E2802', a: out(13.5), b: out(23.3), info: '橫桿高 5／10／15／20 cm', mu: 0.6, surface: '硬地' },
    { n: 2, name: '泥水坑', std: 'ASTM E3380', a: out(W.mud[0]), b: out(W.mud[1]), info: '20 m × 2.4 m，濕滑鬆軟', mu: 0.3, surface: '濕泥' },
    { n: 3, name: '樓梯上行與平台', std: 'ASTM E2804', a: out(W.stairs.x0 - 0.8), b: out(ST.pEnd - 0.6), info: '5 階 × 20 cm，35°，寬 1.2 m', mu: 0.5, surface: '鋼板' },
    { n: 4, name: '斜坡下行', std: 'ASTM E2803', a: out(ST.pEnd - 0.6), b: out(ST.rEnd + 0.8), info: '20° 往下', mu: 0.5, surface: '鋼板' },
    { n: 5, name: '固定障礙繞行', std: 'ASTM F3244', a: loopA, b: loopB, info: '圓環約 50 m，三角錐加橫桿', mu: 0.6, surface: '硬地' },
    { n: 6, name: '交叉俯仰側傾坡道', std: 'ASTM E2827', a: back(W.pitch[1]), b: back(W.pitch[0]), info: '20 m × 2.4 m，15° 坡板交錯，台階最高 32 cm', mu: 0.5, surface: '木板' },
    { n: 7, name: '礫石堆坡面', std: 'ASTM E2991', a: back(W.gravel[1]), b: back(W.gravel[0]), info: '20 m × 2.4 m，中段碎石堆高 1 m', mu: 0.5, surface: '礫石' },
  ];
  return { path, S, total, loop, barriers, stations };
}

// 路線距離 s 處的位置與行進方向（方向取前後各約 0.2 m 的平均，轉彎才平順）
export function pathAt(route, s) {
  const { path } = route;
  const n = Math.max(0, Math.min(path.length - 1.001, s / STEP));
  const i = Math.floor(n);
  const r = n - i;
  const a = Math.max(0, i - 4);
  const o = Math.min(path.length - 1, i + 5);
  const c = path[o][0] - path[a][0];
  const l = path[o][1] - path[a][1];
  const h = Math.hypot(c, l);
  return { x: path[i][0] + (path[i + 1][0] - path[i][0]) * r, z: path[i][1] + (path[i + 1][1] - path[i][1]) * r, dx: c / h, dz: l / h };
}
