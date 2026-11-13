// 沙崙賽道的碰撞幾何與場上可動物體的清單（純計算，不依賴 three.js）。
// 靜態：地面、橫桿、樓梯與平台、下坡、路緣、欄杆柱、起終點門柱（方塊／楔形），
//       以及三塊高度場：泥水坑、交叉坡道、礫石堆。
// 可動：繞行區的三角錐與橫桿、礫石堆上的石塊（由 dyn.js 當成剛體模擬）。
// 座標同 course.js：x 沿車道、y 向上、z 橫向，單位 m。

import { W, ST, hMud, hCross, hGravel } from './course.js';
import { SURFACE } from './surface_data.js';
import { siteObjects, siteColliders } from './site.js';

// 地面材質：mu = 橡膠履帶對它的摩擦係數（假設值），rr = 鬆軟造成的額外滾動阻力係數
export const MAT = [
  { key: 'hard', name: '硬地', mu: 0.6, rr: 0 },
  { key: 'steel', name: '鋼板', mu: 0.5, rr: 0 },
  { key: 'mud', name: '濕泥', mu: 0.3, rr: 0.15 },
  { key: 'wood', name: '木板', mu: 0.5, rr: 0 },
  { key: 'gravel', name: '礫石', mu: 0.5, rr: 0.08 },
  // 場地地面：依空拍圖分的路面種類（surface_data.js）。乾柏油抓地最好；標線油漆較滑；草地較滑且有阻力。
  { key: 'asphalt', name: '柏油', mu: 0.8, rr: 0 },
  { key: 'paint', name: '標線', mu: 0.55, rr: 0 },
  { key: 'grass', name: '草地', mu: 0.45, rr: 0.06 },
  { key: 'concrete', name: '水泥', mu: 0.65, rr: 0 },
];
const M = Object.fromEntries(MAT.map((m, i) => [m.key, i]));

// 地面上某一點是哪種路面（回傳 MAT 的索引）；圖以外當成草地
const SURF = [M.asphalt, M.paint, M.grass, M.concrete];
const cells = Uint8Array.from(atob(SURFACE.data), (c) => c.charCodeAt(0));
export function surfaceAt(x, z) {
  const i = Math.floor((x - SURFACE.x0) / SURFACE.cell);
  const j = Math.floor((z - SURFACE.z0) / SURFACE.cell);
  if (i < 0 || j < 0 || i >= SURFACE.nx || j >= SURFACE.nz) return M.grass;
  for (const b of W.buildings) if (x >= b.img[0] && x <= b.img[2] && z >= b.img[1] && z <= b.img[3]) return M.concrete;   // 建物在照片上佔的那一塊：實際是鋪面
  const k = j * SURFACE.nx + i;
  return SURF[(cells[k >> 2] >> ((k & 3) * 2)) & 3];
}

export const MUD_DEPTH = 0.05;       // 泥面到硬底的深度
export const WATER_Y = 0.062;
const smooth = (e) => (e >= 1 ? 1 : e <= 0 ? 0 : e * e * (3 - 2 * e));
// 泥坑的硬底：比泥面低 MUD_DEPTH，兩端 0.5 m 內漸漸接回地面
export const mudBase = (i, t) => (hMud(i, t) - MUD_DEPTH) * smooth(Math.min(i, 20 - i) / 0.5);

const NEVER = Infinity;

export function buildTerrain(route) {
  const { ZO, ZR } = W;
  const boxes = [];
  // nxLo／pxLo：-x 面、+x 面在多高以上才露出（NEVER = 被鄰塊擋住）；bottom = 懸空的方塊才有底面
  const box = (x0, x1, y0, y1, z0, z1, mat, o = {}) => boxes.push({ x0, x1, y0, y1, z0, z1, mat, nxLo: o.nxLo ?? -1, pxLo: o.pxLo ?? -1, bottom: !!o.bottom, noEdge: !!o.noEdge, id: boxes.length + 1 });

  for (const [x, h] of W.hurdles) box(x - 0.05, x + 0.05, 0, h, ZO - 1.2, ZO + 1.2, M.hard);
  const s = W.stairs;
  const hw = s.width / 2;
  for (let i = 0; i < s.n; i++) box(s.x0 + i * ST.tread, s.x0 + (i + 1) * ST.tread, 0, s.rise * (i + 1), ZO - hw, ZO + hw, M.steel, { nxLo: s.rise * i, pxLo: NEVER });
  box(ST.px0, ST.pEnd, 0, ST.top, ZO - hw, ZO + hw, M.steel, { nxLo: NEVER, pxLo: NEVER });
  for (const sd of [-1, 1]) {
    for (let i = 0; i <= 4; i++) box(ST.px0 + i - 0.025, ST.px0 + i + 0.025, 1, 2, ZO + sd * hw - 0.025, ZO + sd * hw + 0.025, M.steel, { bottom: true });
    const mudX = (W.mud[0] + W.mud[1]) / 2;
    const crossX = (W.pitch[0] + W.pitch[1]) / 2;
    const gravelX = (W.gravel[0] + W.gravel[1]) / 2;
    box(mudX - 10.1, mudX + 10.1, 0, 0.1, ZO + sd * 1.25 - 0.05, ZO + sd * 1.25 + 0.05, M.hard);
    box(crossX - 10.1, crossX + 10.1, 0, 0.1, ZR + sd * 1.25 - 0.05, ZR + sd * 1.25 + 0.05, M.hard);
    box(gravelX - 10.2, gravelX + 10.2, 0, 0.6, ZR + sd * 1.3 - 0.1, ZR + sd * 1.3 + 0.1, M.hard);
    for (const z of [ZO, ZR]) box(0.925, 1.075, 0, 3, z + sd * 2 - 0.075, z + sd * 2 + 0.075, M.steel);
  }
  // 賽道旁的建物：立面牆、看板牆、崗亭，都是撞不動的實體
  for (const b of W.buildings) box(b.x0, b.x1, 0, b.h, b.z0, b.z1, M.concrete, { noEdge: true });
  // 場地上其他的東西：樹幹、路燈與紅綠燈的桿子、門架立柱、建物、停著的車
  const site = route ? siteObjects(route) : null;
  if (site) for (const [x0, x1, y0, y1, z0, z1] of siteColliders(site)) box(x0, x1, y0, y1, z0, z1, M.concrete, { noEdge: true });
  // 方塊頂面朝前、朝後的稜邊（沿橫向 z）。履帶斜著搭上障礙時，是這條稜邊壓進帶面，dyn.js 會另外處理這種接觸。
  const edges = [];
  for (const b of boxes) {
    if (b.bottom || b.noEdge) continue;
    if (b.nxLo < b.y1) edges.push({ x: b.x0, y: b.y1, z0: b.z0, z1: b.z1, mat: b.mat, box: b });
    if (b.pxLo < b.y1) edges.push({ x: b.x1, y: b.y1, z0: b.z0, z1: b.z1, mat: b.mat, box: b });
  }
  // 20° 下坡：從平台高度降到地面
  const ramp = { x0: ST.pEnd, x1: ST.rEnd, H: ST.top, zc: ZO, hw, cos: Math.cos((s.ramp * Math.PI) / 180), sin: Math.sin((s.ramp * Math.PI) / 180), mat: M.steel, id: 1001 };
  const fields = [
    { x0: W.mud[0], x1: W.mud[1], zc: ZO, h: mudBase, top: 0.02, mat: M.mud, id: 2001, mud: true },
    { x0: W.pitch[0], x1: W.pitch[1], zc: ZR, h: hCross, top: 0.36, mat: M.wood, id: 2002 },
    { x0: W.gravel[0], x1: W.gravel[1], zc: ZR, h: hGravel, top: 1.02, mat: M.gravel, id: 2003 },
  ];
  const inField = (x, z) => {
    for (const f of fields) if (x >= f.x0 && x <= f.x1 && Math.abs(z - f.zc) <= 1.2) return f;
    return null;
  };

  // 車附近的候選清單，每隔幾十毫秒更新一次
  function near(cx, cz, rad, out) {
    out.boxes.length = 0;
    out.edges.length = 0;
    out.yTop = 0.001;
    for (const b of boxes) {
      if (cx + rad < b.x0 || cx - rad > b.x1 || cz + rad < b.z0 || cz - rad > b.z1) continue;
      out.boxes.push(b);
      if (b.y1 > out.yTop) out.yTop = b.y1;
    }
    for (const e of edges) if (out.boxes.includes(e.box)) out.edges.push(e);
    out.ramp = cx + rad > ramp.x0 && cx - rad < ramp.x1 && Math.abs(cz - ramp.zc) < rad + hw;
    if (out.ramp) out.yTop = Math.max(out.yTop, ramp.H);
    out.fields = false;
    for (const f of fields) if (cx + rad > f.x0 && cx - rad < f.x1 && Math.abs(cz - f.zc) < rad + 1.2) { out.fields = true; out.yTop = Math.max(out.yTop, f.top); }
    return out;
  }

  // 半徑 r 的球（r = 0 就是點）在 (x, y, z) 是否陷入地形；有的話把最深的一處寫進 hit：d = 陷入深度、n = 推出方向
  // noBox：不算方塊（帶面上的點用，方塊對帶面的接觸改由稜邊那一套處理）
  function query(x, y, z, r, cand, hit, noBox) {
    if (y - r > cand.yTop) return false;
    let d = 0;
    let nx = 0;
    let ny = 1;
    let nz = 0;
    let mat = 0;
    let id = 0;
    const f = cand.fields ? inField(x, z) : null;
    if (f) {
      const i = x - f.x0;
      const t = z - f.zc + 1.2;
      const ys = f.h(i, t);
      if (y - r < ys) {
        const e = 0.01;
        const hx = (f.h(i + e, t) - f.h(i - e, t)) / (2 * e);
        const hz = (f.h(i, t + e) - f.h(i, t - e)) / (2 * e);
        const il = 1 / Math.sqrt(1 + hx * hx + hz * hz);
        d = (ys - y) * il + r; nx = -hx * il; ny = il; nz = -hz * il; mat = f.mat; id = f.id;
      }
    } else if (y - r < 0) { d = r - y; mat = surfaceAt(x, z); id = 1; }
    for (let k = 0; !noBox && k < cand.boxes.length; k++) {
      const b = cand.boxes[k];
      if (x < b.x0 - r || x > b.x1 + r || z < b.z0 - r || z > b.z1 + r || y > b.y1 + r || y < b.y0 - r) continue;
      let m = b.y1 + r - y;
      let ax = 0;
      let ay = 1;
      let az = 0;
      let q;
      if (y > b.nxLo && (q = x - b.x0 + r) < m) { m = q; ax = -1; ay = 0; az = 0; }
      if (y > b.pxLo && (q = b.x1 + r - x) < m) { m = q; ax = 1; ay = 0; az = 0; }
      if ((q = z - b.z0 + r) < m) { m = q; ax = 0; ay = 0; az = -1; }
      if ((q = b.z1 + r - z) < m) { m = q; ax = 0; ay = 0; az = 1; }
      if (b.bottom && (q = y - b.y0 + r) < m) { m = q; ax = 0; ay = -1; az = 0; }
      if (m > d) { d = m; nx = ax; ny = ay; nz = az; mat = b.mat; id = b.id; }
    }
    if (cand.ramp && x >= ramp.x0 && x <= ramp.x1 + r) {
      const dz = Math.abs(z - ramp.zc);
      if (dz < ramp.hw + r) {
        const top = ramp.H * (1 - (x - ramp.x0) / (ramp.x1 - ramp.x0));
        let m = (top - y) * ramp.cos + r;
        if (m > 0) {
          let ax = ramp.sin;
          let ay = ramp.cos;
          let az = 0;
          const q = ramp.hw + r - dz;
          if (q < m) { m = q; ax = 0; ay = 0; az = z > ramp.zc ? 1 : -1; }
          if (m > d) { d = m; nx = ax; ny = ay; nz = az; mat = ramp.mat; id = ramp.id; }
        }
      }
    }
    if (d <= 0) return false;
    hit.d = d; hit.nx = nx; hit.ny = ny; hit.nz = nz; hit.mat = mat; hit.id = id;
    return true;
  }

  // 泥水面以下的深度（> 0 表示泡在泥水裡）
  const mudDepth = (x, y, z) => (x > W.mud[0] && x < W.mud[1] && Math.abs(z - ZO) < 1.2 ? WATER_Y - y : 0);

  return { boxes, ramp, fields, site, near, query, mudDepth, surfaceAt, newCand: () => ({ boxes: [], edges: [], yTop: 0, ramp: false, fields: false }) };
}

// ---------------------------------------------------------------- 可動物體
function rng(seed) {
  return () => { seed |= 0; seed = (seed + 1831565813) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export const CONE = { r: 0.17, h: 0.7, base: 0.2, plate: 0.03, mass: 2.4, cg: 0.11 };        // 70 cm 三角錐，含 40 cm 方形底座
export const BAR = { len: 1.4, sec: 0.06, y: 0.6, mass: 0.9 };                     // 橫在兩支三角錐上的 PVC 桿

// 場上會動的東西：位置都由 course.js 的路線與尺寸決定，所以畫面和物理拿到的是同一份
export function propList(route) {
  const cones = [];
  const bars = [];
  route.barriers.forEach((b, k) => {
    cones.push({ x: b.a[0], z: b.a[1], bar: k }, { x: b.b[0], z: b.b[1], bar: k });
    bars.push({ x: (b.a[0] + b.b[0]) / 2, y: BAR.y, z: (b.a[1] + b.b[1]) / 2, yaw: b.yaw, cones: [2 * k, 2 * k + 1] });
  });
  const rnd = rng(11);
  const rocks = [];
  for (let i = 0; i < 500; i++) {
    const a = rnd() * 20;
    const b = 0.1 + rnd() * 2.2;
    const r = 0.03 + rnd() * 0.05;
    const rot = [rnd() * 3, rnd() * 3, rnd() * 3];
    const rs = r * 0.55;                                           // 物理上當成球的等效半徑（石塊是扁的）
    rocks.push({ x: W.gravel[0] + a, y: hGravel(a, b) + rs, z: W.ZR - 1.2 + b, r, rs, rot, mass: 2600 * (4 / 3) * Math.PI * r * (r * 0.6) * (r * 1.1) });
  }
  return { cones, bars, rocks };
}
