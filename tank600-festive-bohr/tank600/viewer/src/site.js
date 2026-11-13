// 沙崙場地上的東西：樹、路燈、紅綠燈、門架、建物、車輛、告示牌。畫面（course_mesh.js）與碰撞（terrain.js）共用。
//
// 位置是從空拍圖上逐區放大、人工標出來的（圖上座標 px，1 px ≈ 0.125 m），不是測量資料；
// 高度、樹冠大小、桿子的朝向是估計值。照片是斜拍的，標的是物體在地面的根部。
// 圖以外看不清楚的外圍樹帶用等距排列代替。賽道車道與迴轉路線上的東西會被拿掉（見 siteObjects）。

import { W } from './course.js';

const K = 2048 / 255.6;                       // px／m
const wx = (px) => px / K - 83.6;             // 圖上座標 → 場地座標（x 沿車道、z 橫向）
const wz = (py) => py / K - 36.4;

// 樹：[px, py（樹幹根部）, 樹冠半徑 px]
const TREES = [
  [597, 212, 13], [638, 210, 12], [683, 210, 11], [615, 192, 7], [605, 236, 5], [657, 236, 5], [588, 293, 6], [623, 292, 6], [585, 348, 8], [643, 350, 8], [878, 206, 10], [530, 110, 8],
  [1278, 170, 12], [1320, 176, 12], [1363, 172, 12], [1400, 173, 12], [1287, 194, 8], [1373, 194, 8], [1215, 196, 8],
  [970, 280, 7], [1030, 277, 7], [1307, 275, 6], [1337, 272, 6], [1365, 275, 6], [943, 347, 9], [987, 344, 9], [1028, 344, 9], [1073, 338, 9],
  [1520, 260, 13], [1567, 241, 13], [1580, 291, 13], [1523, 295, 11],
  [1633, 193, 13], [1672, 210, 13], [1707, 245, 12], [1727, 285, 12], [1748, 318, 12], [1730, 345, 11], [1757, 361, 12], [1803, 173, 14],
  [1470, 201, 9], [1450, 218, 8], [1440, 338, 8], [1480, 345, 8],
  [577, 391, 15], [643, 405, 12], [553, 378, 7], [707, 383, 8], [520, 545, 10], [597, 541, 9], [640, 551, 12], [555, 575, 9], [593, 578, 11], [633, 575, 8], [683, 575, 11],
  [850, 555, 13], [863, 395, 10], [767, 585, 5], [938, 614, 8], [990, 613, 8], [1038, 611, 14],
  [1670, 381, 12], [1703, 388, 14], [1750, 391, 14], [1767, 375, 11], [1560, 536, 10], [1667, 525, 6], [1667, 545, 6],
];
// 路燈：[px, py（桿根）, 燈臂朝向（度，0 = +x，90 = +z）, 雙臂?]
const LAMPS = [
  [570, 193, 200], [538, 287, 250], [655, 290, 260], [800, 227, 0, 1], [942, 287, 270], [1093, 283, 270], [1228, 180, 270], [1253, 207, 250], [1347, 207, 250],
  [1253, 277, 270], [1278, 280, 270], [1658, 170, 300], [1770, 142, 290], [1730, 252, 310], [1600, 263, 300], [1555, 310, 290], [1507, 257, 270], [1435, 237, 270], [1530, 363, 300],
  [625, 428, 250], [593, 430, 250], [637, 607, 250], [477, 557, 220], [1258, 420, 270], [1310, 477, 270], [1080, 483, 270],
  [1527, 387, 290], [1718, 410, 290], [1812, 487, 280], [1853, 523, 300], [1567, 507, 300], [1750, 570, 270], [1842, 577, 270],
];
// 紅綠燈：[px, py（桿根）, 橫臂朝向（度）, 橫臂長 m]
const SIGNALS = [
  [840, 190, 180, 9], [778, 357, 180, 6], [778, 357, 0, 6], [683, 288, 90, 4], [1122, 210, 0, 5], [1273, 328, 180, 9], [1070, 287, 90, 5],
  [475, 500, 180, 4], [782, 363, 180, 5], [782, 363, 0, 4], [765, 512, 180, 5], [765, 512, 0, 5], [730, 560, 90, 3],
  [1133, 395, 0, 3], [1290, 487, 180, 11], [1700, 507, 180, 4], [1627, 548, 90, 3], [1727, 593, 180, 3],
];
// 門架：橫跨上方道路的桁架，[px1, py1, px2, py2]
const GANTRIES = [[712, 203, 700, 78], [1462, 182, 1440, 70]];
// 告示牌（黃黑箭頭導向牌）：[px, py]
const SIGNS = [[848, 99], [1177, 95], [1540, 83]];
// 停著的車：[px, py, 車頭朝向（度）]。照片上原本有 3 輛白車，已依需求拿掉（地面圖上的車影也修掉了，見 tools/ground_retouch.py）
const CARS = [];
// 其他建物與設備（場地座標，m）：照片上量出的大致範圍，高度是估計值
const BLOCKS = [
  { name: '主建築', kind: 'building', x0: -69, x1: -41, z0: 8, z1: 42, h: 11, color: 0xe9e9e4, roof: 0x4a5560 },
  { name: '倉庫', kind: 'building', x0: 74, x1: 116, z0: 40, z1: 51.5, h: 7, color: 0x8a9484, roof: 0xb9bdc0 },
  { name: '機房', kind: 'building', x0: 81.1, x1: 86.1, z0: 29.6, z1: 33.6, h: 3, color: 0x7f9a7c, roof: 0xa9c79c },
  { name: '車棚', kind: 'canopy', x0: -56.8, x1: -27.1, z0: -18.9, z1: -13.9, h: 3, color: 0x7a8088, roof: 0x34465c },
  { name: '水塔', kind: 'tank', x: 88.3, z: 32.3, r: 1.2, h: 2.6 },
  { name: '水塔', kind: 'tank', x: 92.4, z: 32.3, r: 1.2, h: 2.6 },
];

// 樹幹半徑（離地約半公尺處）＝ 樹冠半徑 × TRUNK_K；畫面（site_mesh.js）與碰撞體用同一個數
export const TRUNK_K = 0.07;
// 車棚的立柱位置：沿長邊約每 5 m 一支，前後兩排
export function canopyPosts(b) {
  const n = Math.max(2, Math.round((b.x1 - b.x0) / 5));
  const out = [];
  for (let i = 0; i <= n; i++) for (const z of [b.z0 + 0.3, b.z1 - 0.3]) out.push([b.x0 + 0.3 + ((b.x1 - b.x0 - 0.6) * i) / n, z]);
  return out;
}

// 小型亂數（位置固定，每次載入都一樣）
function rng(seed) { return () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }; }

// 整理成場地座標，並拿掉擋在賽道上的東西：車道（含兩側 0.6 m）與迴轉路線 1.8 m 之內
export function siteObjects(route) {
  const rnd = rng(7);
  const inLane = (x, z) => x > -1.5 && x < W.L + 2 && (Math.abs(z - W.ZO) < 1.8 || Math.abs(z - W.ZR) < 1.8);
  const nearRoute = (x, z) => { for (let i = 0; i < route.path.length; i += 4) { const p = route.path[i]; if ((p[0] - x) ** 2 + (p[1] - z) ** 2 < 3.24) return true; } return false; };
  const inBlock = (x, z, m = 1) => [...BLOCKS, ...W.buildings].some((b) => b.x0 !== undefined && x > b.x0 - m && x < b.x1 + m && z > b.z0 - m && z < b.z1 + m);
  let removed = 0;
  const keep = (x, z) => { if (inLane(x, z) || nearRoute(x, z)) { removed++; return false; } return true; };

  const trees = [];
  for (const [px, py, r] of TREES) {
    const x = wx(px);
    const z = wz(py);
    if (!keep(x, z)) continue;
    const cr = Math.max(0.6, (r / K) * 0.95);
    trees.push({ x, z, r: cr, h: 1.2 + cr * 1.9 + rnd() * 0.4, hue: rnd() });
  }
  // 外圍樹帶（照片上是連成一片的樹）：南側三排、北側兩排，等距加一點亂數
  const belt = (z0, x0, x1, step) => {
    for (let x = x0; x <= x1; x += step) {
      const tx = x + (rnd() - 0.5) * step * 0.6;
      const tz = z0 + (rnd() - 0.5) * 2;
      if (inBlock(tx, tz, 1.5) || !keep(tx, tz)) continue;
      const cr = 1.4 + rnd() * 1.0;
      trees.push({ x: tx, z: tz, r: cr, h: 1.6 + cr * 1.8 + rnd() * 0.8, hue: rnd() });
    }
  };
  belt(53.5, -50, 150, 4.6); belt(57, -52, 150, 5.2); belt(47.5, -36, 70, 5.4);
  belt(-27.5, -62, 150, 5.6); belt(-31, -60, 150, 6.4);

  const lamps = LAMPS.map(([px, py, dir, twin]) => ({ x: wx(px), z: wz(py), dir: (dir * Math.PI) / 180, twin: !!twin, h: 8 })).filter((o) => keep(o.x, o.z));
  const signals = SIGNALS.map(([px, py, dir, len], i) => ({ x: wx(px), z: wz(py), dir: (dir * Math.PI) / 180, len, h: 6.2, group: Math.round(dir / 90) % 2 })).filter((o) => keep(o.x, o.z));
  const gantries = GANTRIES.map(([a, b, c, d]) => ({ x1: wx(a), z1: wz(b), x2: wx(c), z2: wz(d), h: 6.5 }));
  const signs = SIGNS.map(([px, py]) => ({ x: wx(px), z: wz(py) }));
  const cars = CARS.map(([px, py, dir]) => ({ x: wx(px), z: wz(py), dir: (dir * Math.PI) / 180 })).filter((o) => keep(o.x, o.z));
  return { trees, lamps, signals, gantries, signs, cars, blocks: BLOCKS, removed };
}

// 這些東西的碰撞體：樹幹、桿子、門架立柱、建物、車。都是撞不動的方塊 [x0, x1, y0, y1, z0, z1]。
// 尺寸對齊 site_mesh.js 畫出來的東西：樹幹取根部外擴後的寬度，門架一側兩支立柱合成一塊。
export function siteColliders(site) {
  const out = [];
  const post = (x, z, r, h) => out.push([x - r, x + r, 0, h, z - r, z + r]);
  for (const t of site.trees) post(t.x, t.z, Math.max(0.08, t.r * TRUNK_K * 1.3), t.h * 0.3);
  for (const l of site.lamps) post(l.x, l.z, 0.1, l.h);
  const seen = new Set();
  for (const s of site.signals) { const k = `${s.x.toFixed(1)},${s.z.toFixed(1)}`; if (!seen.has(k)) { seen.add(k); post(s.x, s.z, 0.14, s.h); } }
  for (const g of site.gantries) { post(g.x1, g.z1, 0.58, g.h); post(g.x2, g.z2, 0.58, g.h); }
  for (const s of site.signs) { post(s.x - 0.7, s.z, 0.05, 1.6); post(s.x + 0.7, s.z, 0.05, 1.6); }
  for (const c of site.cars) { const ax = Math.abs(Math.cos(c.dir)) * 2.2 + Math.abs(Math.sin(c.dir)) * 0.9; const az = Math.abs(Math.sin(c.dir)) * 2.2 + Math.abs(Math.cos(c.dir)) * 0.9; out.push([c.x - ax, c.x + ax, 0, 1.45, c.z - az, c.z + az]); }
  for (const b of site.blocks) {
    if (b.kind === 'tank') post(b.x, b.z, b.r, b.h);
    else if (b.kind === 'canopy') for (const [x, z] of canopyPosts(b)) post(x, z, 0.08, b.h);
    else out.push([b.x0, b.x1, 0, b.h, b.z0, b.z1]);
  }
  return out;
}
