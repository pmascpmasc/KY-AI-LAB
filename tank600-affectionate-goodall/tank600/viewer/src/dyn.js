// 沙崙賽道的剛體動力學模擬（純計算，不依賴 three.js；網頁與 node 共用）。
//
// 車體是一個 6 自由度剛體；兩條履帶各有一個自由度（帶速），履齒是跟著履帶走的接觸點。
// 每個接觸點對地形：法向 = 彈簧＋阻尼（罰函數），切向 = 會黏住也會滑動的刷毛摩擦，上限 μN。
// 馬達用速度控制去追目標帶速，出力受扭矩與功率上限限制；地面反力會回到履帶，所以推不動時真的會停、會打滑。
// 行車由路徑追蹤控制（前視點），卡住會倒車重試一次，再不行由場務移到下一關。
// 場上的三角錐、橫桿、礫石是可以被撞動的剛體；泥坑有硬底、濕滑、有額外阻力。
// 固定步長 DT，同樣的輸入每次結果相同。

import { W, height, pathAt as routeAt, STEP } from './course.js';
import { makePath, pathAt, trackLoops } from './track.js';
import { buildTerrain, propList, MAT, CONE, BAR } from './terrain.js';

const DEG = Math.PI / 180;
const MM = 0.001;
const G = 9.81;
export const DT = 0.001;
const KN = 1.5e5;        // 接觸點法向剛性 N/m
const CN = 1100;         // 法向阻尼 N·s/m
const KT = 1.2e5;        // 刷毛（切向）剛性
const CT = 250;
const DMAX = 0.012;
const KE = 3.0e5;        // 障礙稜邊壓進帶面的剛性與阻尼
const CE = 1500;
const MU_EDGE = 1.2;     // 稜邊卡在履齒之間時的等效摩擦係數（履齒勾住稜邊，比平面摩擦抓得住；假設值）      // 彈簧力只算到這個陷入深度，更深的靠阻尼慢慢推出，避免穿入後被彈飛
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

// ---------------------------------------------------------------- 剛體
function makeBody(m, I) {
  return { m, I, p: [0, 0, 0], q: [0, 0, 0, 1], v: [0, 0, 0], w: [0, 0, 0], R: new Float64Array(9), f: [0, 0, 0], t: [0, 0, 0], asleep: false, still: 0 };
}
function setR(b) {
  const [x, y, z, w] = b.q;
  const R = b.R;
  R[0] = 1 - 2 * (y * y + z * z); R[1] = 2 * (x * y - z * w); R[2] = 2 * (x * z + y * w);
  R[3] = 2 * (x * y + z * w); R[4] = 1 - 2 * (x * x + z * z); R[5] = 2 * (y * z - x * w);
  R[6] = 2 * (x * z - y * w); R[7] = 2 * (y * z + x * w); R[8] = 1 - 2 * (x * x + y * y);
}
function addForce(b, fx, fy, fz, px, py, pz) {
  b.f[0] += fx; b.f[1] += fy; b.f[2] += fz;
  const rx = px - b.p[0];
  const ry = py - b.p[1];
  const rz = pz - b.p[2];
  b.t[0] += ry * fz - rz * fy; b.t[1] += rz * fx - rx * fz; b.t[2] += rx * fy - ry * fx;
}
function integrate(b, dt) {
  const { R, I, v, w, p, q, f, t } = b;
  v[0] += (f[0] / b.m) * dt; v[1] += (f[1] / b.m - G) * dt; v[2] += (f[2] / b.m) * dt;
  p[0] += v[0] * dt; p[1] += v[1] * dt; p[2] += v[2] * dt;
  // 角速度在車體座標裡積分（含陀螺項），再轉回世界座標
  let wx = R[0] * w[0] + R[3] * w[1] + R[6] * w[2];
  let wy = R[1] * w[0] + R[4] * w[1] + R[7] * w[2];
  let wz = R[2] * w[0] + R[5] * w[1] + R[8] * w[2];
  const tx = R[0] * t[0] + R[3] * t[1] + R[6] * t[2];
  const ty = R[1] * t[0] + R[4] * t[1] + R[7] * t[2];
  const tz = R[2] * t[0] + R[5] * t[1] + R[8] * t[2];
  const ax = (tx - (wy * I[2] * wz - wz * I[1] * wy)) / I[0];
  const ay = (ty - (wz * I[0] * wx - wx * I[2] * wz)) / I[1];
  const az = (tz - (wx * I[1] * wy - wy * I[0] * wx)) / I[2];
  wx += ax * dt; wy += ay * dt; wz += az * dt;
  w[0] = R[0] * wx + R[1] * wy + R[2] * wz;
  w[1] = R[3] * wx + R[4] * wy + R[5] * wz;
  w[2] = R[6] * wx + R[7] * wy + R[8] * wz;
  const h = 0.5 * dt;
  const [qx, qy, qz, qw] = q;
  q[0] += h * (w[0] * qw + w[1] * qz - w[2] * qy);
  q[1] += h * (w[1] * qw + w[2] * qx - w[0] * qz);
  q[2] += h * (w[2] * qw + w[0] * qy - w[1] * qx);
  q[3] += h * (-w[0] * qx - w[1] * qy - w[2] * qz);
  const il = 1 / Math.hypot(q[0], q[1], q[2], q[3]);
  q[0] *= il; q[1] *= il; q[2] *= il; q[3] *= il;
  f[0] = f[1] = f[2] = 0; t[0] = t[1] = t[2] = 0;
}

// 一個接觸點的受力：法向彈簧阻尼 + 刷毛摩擦。xi 存每個點的刷毛變形（3 個數），pid 存它上次碰到的東西。
const C = { fx: 0, fy: 0, fz: 0, fn: 0, vt: 0, slip: false };
function contact(vx, vy, vz, hit, kn, cn, kt, ct, mu, xi, pid, idx) {
  const { nx, ny, nz } = hit;
  const vn = vx * nx + vy * ny + vz * nz;
  const fn = kn * (hit.d < DMAX ? hit.d : DMAX) - cn * vn;
  const j = idx * 3;
  if (fn <= 0) { pid[idx] = 0; xi[j] = xi[j + 1] = xi[j + 2] = 0; C.fn = 0; return false; }
  if (pid[idx] !== hit.id) { pid[idx] = hit.id; xi[j] = xi[j + 1] = xi[j + 2] = 0; }
  const tx = vx - vn * nx;
  const ty = vy - vn * ny;
  const tz = vz - vn * nz;
  let ex = xi[j] + tx * DT;
  let ey = xi[j + 1] + ty * DT;
  let ez = xi[j + 2] + tz * DT;
  const en = ex * nx + ey * ny + ez * nz;
  ex -= en * nx; ey -= en * ny; ez -= en * nz;
  let fx = -kt * ex - ct * tx;
  let fy = -kt * ey - ct * ty;
  let fz = -kt * ez - ct * tz;
  const ft = Math.hypot(fx, fy, fz);
  const lim = mu * fn;
  C.slip = ft > lim;
  if (C.slip) { const s = lim / ft; fx *= s; fy *= s; fz *= s; ex = -fx / kt; ey = -fy / kt; ez = -fz / kt; }
  xi[j] = ex; xi[j + 1] = ey; xi[j + 2] = ez;
  C.fx = fn * nx + fx; C.fy = fn * ny + fy; C.fz = fn * nz + fz; C.fn = fn; C.vt = Math.sqrt(tx * tx + ty * ty + tz * tz);
  return true;
}

// ---------------------------------------------------------------- 模擬本體
// P = 車輛參數（質量、重心、車腹輪廓…），def = 模型包裡這台車的定義（履帶的輪位、節數、履齒），D = 驅動（出力上限、最高速）
export function createDyn(P, def, D, route, opts = {}) {
  const terrain = buildTerrain(route);
  const cutModel = P.cut_h_model ?? opts.cutModel ?? 80;
  const cfg = { vMax: D.vMax, vObstacle: D.vObstacle ?? 0.3, vMud: D.vMud ?? 0.5, ...opts.cfg };
  let cutH = opts.cutH ?? 150;
  // 接觸剛性與阻尼是為一百多公斤的車調的；輕的車（M4 只有 6 kg）照質量比例調低，固定步長下才不會發散。100 kg 以上不變。
  const ks = Math.min(1, P.mass_kg / 100);
  const kn = KN * ks;
  const cn = CN * ks;
  const kt = KT * ks;
  const ct = CT * ks;
  const BELT = def.hull ? '輪子' : '履帶';                    // 判定文字裡的稱呼
  const muEdge = D.muEdge ?? MU_EDGE;                       // 輪胎沒有履齒可以勾住稜邊，用較低的值

  // ---- 履帶幾何：每側可以有好幾圈（KY ROVER 是主履帶加前後履帶臂），同側共用一個帶速
  const loops = trackLoops(def).map((l) => {
    // 帶面的側視外形（凸多邊形，每邊一個半平面），給「稜邊壓進帶面」的接觸用
    const pts = [];
    for (let s = 0, o = {}; s < l.path.L; s += 0.012) { pathAt(l.path, s, o); pts.push([o.x + o.ty * l.offBand, o.y - o.tx * l.offBand]); }
    const planes = pts.map((a, i) => {
      const b = pts[(i + 1) % pts.length];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const nx = (b[1] - a[1]) / len;
      const ny = -(b[0] - a[0]) / len;
      return [nx, ny, nx * a[0] + ny * a[1], a[0], a[1], len];
    });
    const xs = pts.map((q) => q[0]);
    const ys = pts.map((q) => q[1]);
    const lugH = l.offTip - l.offBand;
    const lugHalf = (l.grouser.poly.reduce((m, q) => Math.max(m, Math.abs(q[0])), 0) * MM + Math.abs(l.grouser.poly[2][0]) * MM) / 2;   // 履齒沿履帶方向的半長（根部與頂部平均）
    return { ...l, zTip: l.grouser.half * MM * 0.8, zBand: l.w / 2 - 0.004, bandPhase: l.tipPhase ? 0 : 0.5, planes, lugH, lugHalf,
      box: [Math.min(...xs) - lugH, Math.max(...xs) + lugH, Math.min(...ys) - lugH, Math.max(...ys) + lugH] };
  });
  const main = loops.find((l) => !l.arm) ?? loops[0];
  // 輪式的車（M4）：每個輪子自己一圈，另外給一個 hull = 同側前後輪外緣圍成的側視外形，用來算車長、接地點與可動物體的碰撞
  const T = def.hull ?? (def.tracks ? def.tracks.find((t) => !t.arm) : def.track);      // 主履帶的原始資料（mm）
  const path = def.hull ? makePath(def.hull.circles.map(([x, y, r]) => [x * MM, y * MM, r * MM])) : main.path;
  const offTip = def.hull ? 0 : main.offTip;
  const zc = Math.abs(main.z);
  const mainW = main.w;
  const A = P.arms || null;                                              // 履帶臂的尺寸與上限
  const gauge = 2 * zc;
  const hullPts = [];                                       // 含履齒的側視外形（多邊形，逆時針）
  for (let s = 0, o = {}; s < path.L; s += 0.025) { pathAt(path, s, o); hullPts.push([o.x + o.ty * offTip, o.y - o.tx * offTip]); }
  const hullPlanes = hullPts.map((a, i) => {
    const b = hullPts[(i + 1) % hullPts.length];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const nx = (b[1] - a[1]) / l;
    const ny = -(b[0] - a[0]) / l;
    return [nx, ny, nx * a[0] + ny * a[1]];
  });
  const xMin = Math.min(...hullPts.map((p) => p[0]));
  const xMax = Math.max(...hullPts.map((p) => p[0]));
  const Hc = (P.size_h ?? opts.height ?? 420) * MM;
  const front = T.circles.reduce((a, c) => (c[0] > a[0] ? c : a));
  const ground = T.circles.filter((c) => Math.abs(c[1] - c[2] - T.t - T.lug) < 2).map((c) => c[0] * MM);

  let veh;
  let limits;
  function setup() {
    const lift = (cutH - cutModel) * MM;
    const cg = [P.cg[0] * MM, P.cg[2] * MM + P.cg_ride_frac * lift, -P.cg[1] * MM];
    const L = xMax - xMin;
    const Wd = P.size_w ? P.size_w * MM : gauge + mainW;
    const k = 0.8 * P.mass_kg / 12;
    const body = makeBody(P.mass_kg, [k * (Wd * Wd + Hc * Hc), k * (L * L + Wd * Wd), k * (L * L + Hc * Hc)]);
    // 車身上不屬於履帶的接觸點：車腹輪廓（會托底的地方）＋外框角點（翻車時靠它們撐住）
    const pts = [];
    const names = [];
    P.belly.forEach((b) => {
      const dy = b.rides ? lift : 0;
      const ni = names.push(b.name) - 1;
      for (let i = 0; i < b.pts.length - 1; i++) {
        const [x0, z0] = b.pts[i];
        const [x1, z1] = b.pts[i + 1];
        const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 60));
        for (let j = 0; j <= n; j++) for (const sd of [-1, 1]) pts.push([(x0 + ((x1 - x0) * j) / n) * MM, (z0 + ((z1 - z0) * j) / n) * MM + dy, sd * b.y * MM, ni]);
      }
    });
    const ni = names.push('車身') - 1;
    for (const x of [xMin + 0.08, (xMin + xMax) / 2, xMax - 0.08]) for (const sd of [-1, 1]) {
      pts.push([x, Hc - 0.02, sd * (Wd / 2 - 0.06), ni], [x, Hc * 0.55, sd * (Wd / 2), ni]);
    }
    const tracks = [0, 1].map(() => ({ u: 0, uRef: 0, travel: 0, integ: 0, F: 0, Q: 0, load: 0, slide: 0, slip: 0, sat: 0 }));
    const ls = loops.map((l) => ({ xi: new Float64Array(l.n * 4 * 3), pid: new Int32Array(l.n * 4) }));
    const rest = A ? A.rest * DEG : 0;
    const nA = A?.legs ?? 2;                                // KY ROVER：前、後兩組履帶臂；M4：四條腿各自一組
    const arr = (v) => Array.from({ length: nA }, () => v);
    const arm = A ? { th: arr(rest), w: arr(0), tgt: arr(rest), acc: arr(0), tq: arr(0), lift: arr(0), liftTgt: arr(0), rate: A.rate * DEG, max: A.max * DEG, rest, tqMax: A.torque } : null;
    veh = { body, cg, pts, names, tracks, loops: ls, arm, xi: new Float64Array(pts.length * 3), pid: new Int32Array(pts.length), lift, matLoad: new Float64Array(MAT.length) };
    limits = {
      stepMax: (P.step_max_mm ?? front[1]) * MM,                                 // 前惰輪軸心高（有履帶臂的車：臂尖能抬到的高度）
      tipBack: Math.atan((cg[0] - Math.min(...ground)) / cg[1]),
      tipFwd: Math.atan((Math.max(...ground) - cg[0]) / cg[1]),
      tipSide: Math.atan(zc / cg[1]),
      grade: P.grade_spec_deg * DEG,
      clearance: Math.min(...pts.filter((p) => names[p[3]] !== '車身').map((p) => p[1])),
      cg: { x: cg[0], z: cg[1] }, cutH,
      Frated: D.Frated, Fpeak: D.Fpeak, contactLen: Math.max(...ground) - Math.min(...ground),
    };
  }

  // 車體外形（給可動物體碰撞用）：兩條履帶的側視多邊形柱 + 中間的車身方塊。座標是車體座標。
  const S = { d: 0, nx: 0, ny: 0, nz: 0, belt: 0 };
  function shape(x, y, z, r) {
    const az = Math.abs(z);
    const z0 = zc - mainW / 2;
    const z1 = zc + mainW / 2;
    if (az > z0 - r && az < z1 + r) {
      let sd = -1e9;
      let k = -1;
      for (let i = 0; i < hullPlanes.length; i++) { const h = hullPlanes[i]; const v = h[0] * x + h[1] * y - h[2]; if (v > sd) { sd = v; k = i; } }
      if (sd < r) {
        let m = r - sd;
        S.nx = hullPlanes[k][0]; S.ny = hullPlanes[k][1]; S.nz = 0; S.belt = z < 0 ? 1 : 2;
        const a = az - z0 + r;
        const b = z1 + r - az;
        if (a < m && a < b) { m = a; S.nx = 0; S.ny = 0; S.nz = z < 0 ? 1 : -1; S.belt = 0; }
        else if (b < m) { m = b; S.nx = 0; S.ny = 0; S.nz = z < 0 ? -1 : 1; S.belt = 0; }
        S.d = m;
        return true;
      }
    }
    if (az <= z0 + r && x > xMin + 0.02 - r && x < xMax - 0.02 + r && y > limits.clearance - r && y < Hc + r) {
      let m = x - (xMin + 0.02) + r; S.nx = -1; S.ny = 0; S.nz = 0;
      let q = xMax - 0.02 + r - x; if (q < m) { m = q; S.nx = 1; }
      q = Hc + r - y; if (q < m) { m = q; S.nx = 0; S.ny = 1; }
      q = y - limits.clearance + r; if (q < m) { m = q; S.nx = 0; S.ny = -1; }
      S.d = m; S.belt = 0;
      return true;
    }
    return false;
  }

  // ---- 可動物體
  const defs = propList(route);
  const props = { cones: [], bars: [], rocks: [] };
  const coneI = [0.05, 0.03, 0.05];
  const conePts = (() => {
    const y0 = -CONE.cg;
    const p = [];
    for (const [x, z] of [[1, 1], [1, -1], [-1, 1], [-1, -1], [1, 0], [-1, 0], [0, 1], [0, -1]]) p.push([x * CONE.base, y0, z * CONE.base]);
    for (let a = 0; a < 6; a++) p.push([0.085 * Math.cos(a * 1.0472), 0.35 + y0, 0.085 * Math.sin(a * 1.0472)]);
    p.push([0, CONE.h + y0, 0]);
    return p;
  })();
  const barPts = (() => {
    const p = [];
    const h = BAR.sec / 2;
    for (let i = 0; i <= 8; i++) for (const [y, z] of [[h, h], [h, -h], [-h, h], [-h, -h]]) p.push([-BAR.len / 2 + (BAR.len * i) / 8, y, z]);
    return p;
  })();
  function initProps() {
    const mk = (m, I, pts, kn, kind) => Object.assign(makeBody(m, I), { pts, kn, cn: 2 * 0.5 * Math.sqrt((kn * m) / 4), kind, xi: new Float64Array(pts.length * 3), pid: new Int32Array(pts.length), cand: terrain.newCand(), asleep: true, touched: false, home: null });
    props.cones = defs.cones.map((c) => { const b = mk(CONE.mass, coneI, conePts, 3e4, 'cone'); b.p = [c.x, CONE.cg, c.z]; b.bar = c.bar; return b; });
    props.bars = defs.bars.map((d) => {
      const b = mk(BAR.mass, [5.4e-4, 0.147, 0.147], barPts, 8e3, 'bar');
      b.p = [d.x, d.y, d.z]; b.q = [0, Math.sin(d.yaw / 2), 0, Math.cos(d.yaw / 2)]; b.cones = d.cones;
      return b;
    });
    props.rocks = defs.rocks.map((r) => ({ kind: 'rock', m: r.mass, rs: r.rs, kn: Math.min(1e5, 2.5e5 * r.mass), kg: Math.min(3e4, 2.5e5 * r.mass), p: [r.x, r.y, r.z], v: [0, 0, 0], f: [0, 0, 0], q: [0, 0, 0, 1], xi: new Float64Array(3), pid: new Int32Array(1), cand: terrain.newCand(), asleep: true, still: 0, touched: false, near: [] }));
    for (const b of [...props.cones, ...props.bars]) setR(b);
    props.moved = 0;
  }

  // ---- 狀態
  const st = {};
  const cand = terrain.newCand();
  const hit = { d: 0, nx: 0, ny: 1, nz: 0, mat: 0, id: 0 };
  const pa = { x: 0, y: 0, tx: 0, ty: 0, k: 0 };
  const org = [0, 0, 0];
  let nearProps = [];
  let tick = 0;
  let ctl;

  function origin() {
    const b = veh.body;
    const R = b.R;
    const c = veh.cg;
    org[0] = b.p[0] - (R[0] * c[0] + R[1] * c[1] + R[2] * c[2]);
    org[1] = b.p[1] - (R[3] * c[0] + R[4] * c[1] + R[5] * c[2]);
    org[2] = b.p[2] - (R[6] * c[0] + R[7] * c[1] + R[8] * c[2]);
  }

  // 把車放到路線距離 s 處，車底貼著那裡最高的地面，靜止
  function placeAt(s) {
    const p = routeAt(route, s);
    const b = veh.body;
    const yaw = Math.atan2(-p.dz, p.dx);
    b.q = [0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)];
    setR(b);
    let top = 0;
    for (let a = xMin; a <= xMax; a += 0.05) for (const g of [-zc, zc]) top = Math.max(top, height(p.x + p.dx * a - p.dz * g, p.z + p.dz * a + p.dx * g));
    const c = veh.cg;
    const R = b.R;
    b.p = [p.x + R[0] * c[0] + R[1] * c[1] + R[2] * c[2], top + 0.01 + c[1], p.z + R[6] * c[0] + R[7] * c[1] + R[8] * c[2]];
    b.v = [0, 0, 0]; b.w = [0, 0, 0];
    for (const tr of veh.tracks) { tr.u = 0; tr.uRef = 0; tr.integ = 0; }
    for (const l of veh.loops) { l.xi.fill(0); l.pid.fill(0); }
    if (veh.arm) { const a = veh.arm; a.th.fill(a.rest); a.tgt.fill(a.rest); a.w.fill(0); a.tq.fill(0); a.lift.fill(0); a.liftTgt.fill(0); }   // 履帶臂（腿）收回行走姿態
    veh.xi.fill(0); veh.pid.fill(0);
    ctl.idx = Math.round(s / STEP); ctl.v = 0; ctl.lastS = s; ctl.lastT = st.t; ctl.phase = 'go'; ctl.tries = 0; ctl.gait = 'roll';
    st.s = s;
    tick = 0;
    origin();                                              // 車換了位置：原點與附近的地形候選都要跟著更新
    terrain.near(org[0], org[2], 1.3, cand);
    nearProps = [];
  }

  function reset() {
    setup();
    initProps();
    ctl = { idx: 0, v: 0, lastS: 0, lastT: 0, phase: 'go', tries: 0, backS: 0, boost: false, upT: 0, gait: 'roll', wp: 0, hi: [0, 0, 0, 0] };
    Object.assign(st, {
      s: 0.5, v: 0, t: 0, pitch: 0, roll: 0, tilt: 0, slip: 0, g: 1, run: false, done: false, mode: '待命', contact: BELT,
      pos: [0, 0, 0], quat: [0, 0, 0, 1], travel: [0, 0], force: [0, 0], torque: [0, 0], power: 0, energy: 0, arms: null, surface: '',
      res: route.stations.map((x) => ({ ...x, status: '未到', tIn: 0, tOut: 0, maxPitch: 0, maxRoll: 0, maxSlip: 0, maxF: 0, maxG: 0, slipT: 0, satT: 0, retried: false, fails: [], warns: [] })),
    });
    placeAt(opts.startS ?? 0.5);                           // startS：測試用，從路線上指定的距離起跑
    for (let i = 0; i < 500; i++) substep(false);          // 落到地面、靜止下來
    readout();
    st.t = 0; st.energy = 0;
    return st;
  }

  // ---- 一個固定步長
  function substep(drive) {
    const b = veh.body;
    const R = b.R;
    setR(b);
    origin();
    if (tick % 32 === 0) {
      terrain.near(org[0], org[2], 1.3, cand);
      nearProps = [];
      for (const k of ['cones', 'bars', 'rocks']) for (const o of props[k]) if (Math.abs(o.p[0] - org[0]) < 1.4 && Math.abs(o.p[2] - org[2]) < 1.4) nearProps.push(o);
      if (nearProps.length) for (const o of nearProps) if (o.kind === 'rock' && !o.asleep) { o.near = props.rocks.filter((q) => q !== o && Math.abs(q.p[0] - o.p[0]) < 0.3 && Math.abs(q.p[2] - o.p[2]) < 0.3); }
    }
    if (tick % 10 === 0) control(drive);
    tick++;

    // 履帶：履齒尖與帶體上的點。履帶臂上的點先繞臂軸轉到目前的臂角，速度再加上臂自己轉動的份。
    let slipMax = 0;
    for (const tr of veh.tracks) { tr.Q = 0; tr.load = 0; tr.slide = 0; }
    const arm = veh.arm;
    if (arm) arm.acc.fill(0);
    for (let li = 0; li < loops.length; li++) {
      const lp = loops[li];
      const ls = veh.loops[li];
      const tr = veh.tracks[lp.side];
      const u = tr.u;
      const am = lp.arm;
      let ca = 1;
      let sa = 0;
      let px = 0;
      let py = 0;
      let wa = 0;
      if (am) { const a = am.sign * arm.th[am.end]; ca = Math.cos(a); sa = Math.sin(a); px = am.pivot[0]; py = am.pivot[1]; wa = am.sign * arm.w[am.end]; }
      for (let i = 0; i < lp.n; i++) for (let kind = 0; kind < 2; kind++) {
        pathAt(lp.path, (i + (kind ? lp.bandPhase : lp.tipPhase)) * lp.pitch - tr.travel, pa);
        let bx = pa.x;
        let by = pa.y;
        let tx = pa.tx;
        let ty = pa.ty;
        if (am) {
          const dx = bx - px;
          const dy = by - py;
          bx = px + ca * dx - sa * dy; by = py + sa * dx + ca * dy;
          const lf = arm.lift[am.end];                    // 抬腳：整個輪子沿著腿往髖關節收
          if (lf) { bx -= sa * lf; by += ca * lf; }
          const t0 = tx;
          tx = ca * t0 - sa * ty; ty = sa * t0 + ca * ty;
        }
        const off = kind ? lp.offBand : lp.offTip;
        const lx = bx + ty * off;
        const ly = by - tx * off;
        const gain = 1 + off * pa.k;                      // 彎段外圈跑得比較快
        if (org[1] + R[3] * lx + R[4] * ly - Math.abs(R[5]) * (Math.abs(lp.z) + lp.w) > cand.yTop) { ls.pid[(i * 2 + kind) * 2] = 0; ls.pid[(i * 2 + kind) * 2 + 1] = 0; continue; }
        for (let e = 0; e < 2; e++) {
          const idx = (i * 2 + kind) * 2 + e;
          const lz = lp.z + (e ? 1 : -1) * (kind ? lp.zBand : lp.zTip);
          const wy = org[1] + R[3] * lx + R[4] * ly + R[5] * lz;
          if (wy > cand.yTop) { ls.pid[idx] = 0; continue; }
          const wx = org[0] + R[0] * lx + R[1] * ly + R[2] * lz;
          const wz = org[2] + R[6] * lx + R[7] * ly + R[8] * lz;
          if (!terrain.query(wx, wy, wz, 0, cand, hit, kind)) { ls.pid[idx] = 0; continue; }
          const rx = wx - b.p[0];
          const ry = wy - b.p[1];
          const rz = wz - b.p[2];
          let cx = b.v[0] + b.w[1] * rz - b.w[2] * ry;     // 車體在這一點的速度
          let cy = b.v[1] + b.w[2] * rx - b.w[0] * rz;
          let cz = b.v[2] + b.w[0] * ry - b.w[1] * rx;
          if (wa) {                                        // 臂在轉：這一點跟著臂繞臂軸走
            const ax = -wa * (ly - py);
            const ay = wa * (lx - px);
            cx += R[0] * ax + R[1] * ay; cy += R[3] * ax + R[4] * ay; cz += R[6] * ax + R[7] * ay;
          }
          const mx = -tx * gain;                           // 帶速 1 時，這一點相對車體的速度（車體座標）
          const my = -ty * gain;
          const gx = R[0] * mx + R[1] * my;
          const gy = R[3] * mx + R[4] * my;
          const gz = R[6] * mx + R[7] * my;
          const m = MAT[hit.mat];
          if (!contact(cx + gx * u, cy + gy * u, cz + gz * u, hit, kn, cn, kt, ct, m.mu, ls.xi, ls.pid, idx)) continue;
          let { fx, fy, fz } = C;
          tr.Q += fx * gx + fy * gy + fz * gz;
          tr.load += C.fn;
          tr.slide += C.fn * C.vt;
          veh.matLoad[hit.mat] += C.fn;
          if (am) arm.acc[am.end] += am.sign * ((lx - px) * (R[1] * fx + R[4] * fy + R[7] * fz) - (ly - py) * (R[0] * fx + R[3] * fy + R[6] * fz));   // 地面對臂軸的力矩
          if (m.rr) { const sp = Math.hypot(cx, cz); if (sp > 0.02) { fx -= (m.rr * C.fn * cx) / sp; fz -= (m.rr * C.fn * cz) / sp; } }
          addForce(b, fx, fy, fz, wx, wy, wz);
        }
      }
    }
    // 障礙的稜邊壓進帶面：用稜邊上的點去試每圈履帶的外形，推力沿帶面法線。履帶斜著搭上橫桿或階緣時靠的就是這個力把車頭抬起來。
    // 稜邊會卡進履齒之間，沿履帶方向的抓力比平面摩擦大，用較高的等效摩擦係數 MU_EDGE 表示。
    if (cand.edges.length && Math.abs(R[8]) > 0.3) {
      for (let k = 0; k < cand.edges.length; k++) {
        const E = cand.edges[k];
        const dx = E.x - org[0];
        const dy = E.y - org[1];
        for (let li = 0; li < loops.length; li++) {
          const lp = loops[li];
          const tr = veh.tracks[lp.side];
          const am = lp.arm;
          for (let e = 0; e < 2; e++) {
            const lz = lp.z + (e ? 0.35 : -0.35) * lp.w;
            const wz = org[2] + (lz - R[2] * dx - R[5] * dy) / R[8];       // 稜邊上、落在這條履帶橫向位置的那一點
            if (wz < E.z0 || wz > E.z1) continue;
            const dz = wz - org[2];
            const bx = R[0] * dx + R[3] * dy + R[6] * dz;
            const by = R[1] * dx + R[4] * dy + R[7] * dz;
            let qx = bx;
            let qy = by;
            let ca = 1;
            let sa = 0;
            let px = 0;
            let py = 0;
            let wa = 0;
            if (am) {
              const a = am.sign * arm.th[am.end];
              ca = Math.cos(a); sa = Math.sin(a); px = am.pivot[0]; py = am.pivot[1]; wa = am.sign * arm.w[am.end];
              qx = px + ca * (bx - px) + sa * (by - py); qy = py - sa * (bx - px) + ca * (by - py) - arm.lift[am.end];
            }
            if (qx < lp.box[0] || qx > lp.box[1] || qy < lp.box[2] || qy > lp.box[3]) continue;
            const pl = lp.planes;
            let sd = -1e9;
            let kk = -1;
            for (let i = 0; i < pl.length; i++) { const v = pl[i][0] * qx + pl[i][1] * qy - pl[i][2]; if (v > sd) { sd = v; kk = i; } }
            if (sd >= 0) continue;
            let nx = pl[kk][0];
            let ny = pl[kk][1];
            const depth = -sd;
            if (am) { const t0 = nx; nx = ca * t0 - sa * ny; ny = sa * t0 + ca * ny; }
            const dnx = nx;
            const dny = ny;
            const wnx = R[0] * dnx + R[1] * dny;
            const wny = R[3] * dnx + R[4] * dny;
            const wnz = R[6] * dnx + R[7] * dny;
            const rx = E.x - b.p[0];
            const ry = E.y - b.p[1];
            const rz = wz - b.p[2];
            let cx = b.v[0] + b.w[1] * rz - b.w[2] * ry;
            let cy = b.v[1] + b.w[2] * rx - b.w[0] * rz;
            let cz = b.v[2] + b.w[0] * ry - b.w[1] * rx;
            if (wa) { const ax = -wa * (by - py); const ay = wa * (bx - px); cx += R[0] * ax + R[1] * ay; cy += R[3] * ax + R[4] * ay; cz += R[6] * ax + R[7] * ay; }
            const gx = R[0] * ny - R[1] * nx;                               // 帶速 1 時帶面在這裡的速度方向
            const gy = R[3] * ny - R[4] * nx;
            const gz = R[6] * ny - R[7] * nx;
            const vx = cx + gx * tr.u;
            const vy = cy + gy * tr.u;
            const vz = cz + gz * tr.u;
            const vn = vx * wnx + vy * wny + vz * wnz;
            const fn = ks * (KE * Math.min(depth, DMAX) + CE * vn);
            if (fn <= 0) continue;
            const tx = vx - vn * wnx;
            const ty = vy - vn * wny;
            const tz = vz - vn * wnz;
            const vt = Math.sqrt(tx * tx + ty * ty + tz * tz);
            const kf = (-Math.max(MAT[E.mat].mu, muEdge) * fn) / Math.max(vt, 0.02);
            const fx = -fn * wnx + tx * kf;
            const fy = -fn * wny + ty * kf;
            const fz = -fn * wnz + tz * kf;
            tr.Q += fx * gx + fy * gy + fz * gz;
            tr.load += fn;
            tr.slide += fn * vt;
            veh.matLoad[E.mat] += fn;
            if (am) arm.acc[am.end] += am.sign * ((bx - px) * (R[1] * fx + R[4] * fy + R[7] * fz) - (by - py) * (R[0] * fx + R[3] * fy + R[6] * fz));
            addForce(b, fx, fy, fz, E.x, E.y, wz);
          }
        }
      }
    }
    // 打滑率：接地點相對地面的滑動速度（以正向力加權平均）÷ 帶速
    for (const tr of veh.tracks) tr.slip = tr.load > 1 ? Math.min(1, tr.slide / tr.load / Math.max(Math.abs(tr.u), 0.1)) : 0;
    // 履帶臂：以固定角速度追目標角；蝸輪自鎖，外力推不動它，但負載超過致動器上限時它也轉不過去
    if (arm) {
      for (let e = 0; e < arm.th.length; e++) {
        arm.lift[e] += clamp(arm.liftTgt[e] - arm.lift[e], -0.4 * DT, 0.4 * DT);
        arm.tq[e] += 0.05 * (arm.acc[e] - arm.tq[e]);
        let w = clamp((clamp(arm.tgt[e], -arm.max, arm.max) - arm.th[e]) / DT, -arm.rate, arm.rate);
        if (arm.tq[e] * w < 0 && Math.abs(arm.tq[e]) > arm.tqMax) { w = 0; arm.stall = (arm.stall ?? 0) + DT; }
        arm.w[e] = w;
        arm.th[e] += w * DT;
      }
    }
    // 車身接觸點
    let touch = -1;
    for (let i = 0; i < veh.pts.length; i++) {
      const q = veh.pts[i];
      const wy = org[1] + R[3] * q[0] + R[4] * q[1] + R[5] * q[2];
      if (wy > cand.yTop) { veh.pid[i] = 0; continue; }
      const wx = org[0] + R[0] * q[0] + R[1] * q[1] + R[2] * q[2];
      const wz = org[2] + R[6] * q[0] + R[7] * q[1] + R[8] * q[2];
      if (!terrain.query(wx, wy, wz, 0, cand, hit)) { veh.pid[i] = 0; continue; }
      const rx = wx - b.p[0];
      const ry = wy - b.p[1];
      const rz = wz - b.p[2];
      if (!contact(b.v[0] + b.w[1] * rz - b.w[2] * ry, b.v[1] + b.w[2] * rx - b.w[0] * rz, b.v[2] + b.w[0] * ry - b.w[1] * rx, hit, kn, cn, kt, ct, 0.4, veh.xi, veh.pid, i)) continue;
      addForce(b, C.fx, C.fy, C.fz, wx, wy, wz);
      if (C.fn > 40) touch = q[3];
    }
    if (touch >= 0) ctl.touch = touch;

    if (!opts.noProps && (nearProps.length || props.moved)) stepProps();

    // 馬達與履帶
    for (let side = 0; side < 2; side++) {
      const tr = veh.tracks[side];
      const e = tr.uRef - tr.u;
      tr.integ = clamp(tr.integ + e * D.Ki * DT, -D.Fpeak, D.Fpeak);
      const lim = Math.min(D.Fpeak, D.Ppeak / Math.max(Math.abs(tr.u), 0.05));
      let F = D.Kp * e + tr.integ;
      if (Math.abs(F) > lim) { F = Math.sign(F) * lim; tr.sat += DT; }
      const loss = D.rr * P.mass_kg * G * 0.5 * Math.tanh(tr.u / 0.02) + D.visc * tr.u;      // 履帶與輪系的內部阻力
      tr.u += ((F + tr.Q - loss) / D.mBelt) * DT;
      tr.travel += tr.u * DT;
      tr.F = F;
      if (tr.slip > slipMax) slipMax = tr.slip;
      if (Math.abs(F) > D.Frated) tr.over = (tr.over ?? 0) + DT;
      st.energy += Math.abs(F * tr.u) * DT;
    }
    veh.slip = slipMax;
    veh.acc = Math.hypot(b.f[0], b.f[1], b.f[2]) / (b.m * G);
    integrate(b, DT);
    st.t += DT;
  }

  // ---- 可動物體：三角錐、橫桿（剛體）與石塊（球）
  const lp = [0, 0, 0];
  function hitVehicle(o, wx, wy, wz, vx, vy, vz, r, kn) {
    const b = veh.body;
    const R = b.R;
    const dx = wx - org[0];
    const dy = wy - org[1];
    const dz = wz - org[2];
    lp[0] = R[0] * dx + R[3] * dy + R[6] * dz; lp[1] = R[1] * dx + R[4] * dy + R[7] * dz; lp[2] = R[2] * dx + R[5] * dy + R[8] * dz;
    if (!shape(lp[0], lp[1], lp[2], r)) return false;
    const nx = R[0] * S.nx + R[1] * S.ny + R[2] * S.nz;
    const ny = R[3] * S.nx + R[4] * S.ny + R[5] * S.nz;
    const nz = R[6] * S.nx + R[7] * S.ny + R[8] * S.nz;
    const rx = wx - b.p[0];
    const ry = wy - b.p[1];
    const rz = wz - b.p[2];
    let ux = b.v[0] + b.w[1] * rz - b.w[2] * ry;
    let uy = b.v[1] + b.w[2] * rx - b.w[0] * rz;
    let uz = b.v[2] + b.w[0] * ry - b.w[1] * rx;
    if (S.belt) {                                           // 碰到履帶表面：加上帶速（表面往切線方向跑）
      const u = veh.tracks[S.belt - 1].u;
      const tx = S.ny * u;
      const ty = -S.nx * u;
      ux += R[0] * tx + R[1] * ty; uy += R[3] * tx + R[4] * ty; uz += R[6] * tx + R[7] * ty;
    }
    const rvx = vx - ux;
    const rvy = vy - uy;
    const rvz = vz - uz;
    const vn = rvx * nx + rvy * ny + rvz * nz;
    const fn = kn * Math.min(S.d, 0.03) - 2 * Math.sqrt(kn * o.m) * 0.4 * vn;
    if (fn <= 0) return false;
    let fx = rvx - vn * nx;
    let fy = rvy - vn * ny;
    let fz = rvz - vn * nz;
    const vt = Math.hypot(fx, fy, fz);
    const k = vt > 1e-6 ? -Math.min(0.5 * fn, 400 * o.m * vt) / vt : 0;
    fx = fn * nx + fx * k; fy = fn * ny + fy * k; fz = fn * nz + fz * k;
    C.fx = fx; C.fy = fy; C.fz = fz;
    addForce(b, -fx, -fy, -fz, wx, wy, wz);
    return true;
  }
  function wake(o) {
    if (!o.asleep) return;
    o.asleep = false; o.still = 0; props.moved++;
    if (!o.touched) { o.touched = true; props.hitAt = st.t; }
    if (o.kind === 'cone') wake(props.bars[o.bar]);
  }
  function stepProps() {
    for (const o of nearProps) {
      if (o.kind === 'rock') {
        if (hitVehicle(o, o.p[0], o.p[1], o.p[2], o.v[0], o.v[1], o.v[2], o.rs, o.kn)) { wake(o); o.f[0] += C.fx; o.f[1] += C.fy; o.f[2] += C.fz; }
      } else {
        const R = o.R;
        for (const q of o.pts) {
          const wx = o.p[0] + R[0] * q[0] + R[1] * q[1] + R[2] * q[2];
          const wy = o.p[1] + R[3] * q[0] + R[4] * q[1] + R[5] * q[2];
          const wz = o.p[2] + R[6] * q[0] + R[7] * q[1] + R[8] * q[2];
          const rx = wx - o.p[0];
          const ry = wy - o.p[1];
          const rz = wz - o.p[2];
          if (hitVehicle(o, wx, wy, wz, o.v[0] + o.w[1] * rz - o.w[2] * ry, o.v[1] + o.w[2] * rx - o.w[0] * rz, o.v[2] + o.w[0] * ry - o.w[1] * rx, 0, 4000)) { wake(o); addForce(o, C.fx, C.fy, C.fz, wx, wy, wz); }
        }
      }
    }
    if (!props.moved) return;
    for (const k of ['cones', 'bars', 'rocks']) for (const o of props[k]) {
      if (o.asleep) continue;
      if (tick % 32 === 1) terrain.near(o.p[0], o.p[2], 0.9, o.cand);
      if (o.kind === 'rock') {
        if (terrain.query(o.p[0], o.p[1], o.p[2], o.rs, o.cand, hit) && contact(o.v[0], o.v[1], o.v[2], hit, o.kg, 2 * 0.6 * Math.sqrt(o.kg * o.m), o.kg * 0.5, Math.sqrt(o.kg * o.m), 0.4, o.xi, o.pid, 0)) { o.f[0] += C.fx; o.f[1] += C.fy; o.f[2] += C.fz; }
        for (const q of o.near) {                          // 石塊互撞
          const dx = o.p[0] - q.p[0];
          const dy = o.p[1] - q.p[1];
          const dz = o.p[2] - q.p[2];
          const d = Math.hypot(dx, dy, dz);
          const pen = o.rs + q.rs - d;
          if (pen <= 0 || d < 1e-6) continue;
          const kn = Math.min(o.kn, q.kn);
          const vn = ((o.v[0] - q.v[0]) * dx + (o.v[1] - q.v[1]) * dy + (o.v[2] - q.v[2]) * dz) / d;
          const fn = Math.max(0, kn * Math.min(pen, 0.01) - Math.sqrt(kn * Math.min(o.m, q.m)) * vn) / d;
          o.f[0] += fn * dx; o.f[1] += fn * dy; o.f[2] += fn * dz;
          wake(q);
          q.f[0] -= fn * dx; q.f[1] -= fn * dy; q.f[2] -= fn * dz;
        }
        const im = 1 / o.m;
        o.v[0] += o.f[0] * im * DT; o.v[1] += (o.f[1] * im - G) * DT; o.v[2] += o.f[2] * im * DT;
        o.p[0] += o.v[0] * DT; o.p[1] += o.v[1] * DT; o.p[2] += o.v[2] * DT;
        o.f[0] = o.f[1] = o.f[2] = 0;
        const sp = Math.hypot(o.v[0], o.v[2]);
        if (sp > 0.02) {                                   // 畫面用：滾動的樣子
          const a = (sp * DT) / o.rs / 2;
          const ax = (o.v[2] / sp) * Math.sin(a);
          const az = (-o.v[0] / sp) * Math.sin(a);
          const c = Math.cos(a);
          const [x, y, z, w] = o.q;
          o.q = [ax * w + c * x - az * y, c * y + az * x - ax * z, az * w + c * z + ax * y, c * w - ax * x - az * z];
        }
      } else {
        setR(o);
        const R = o.R;
        for (let i = 0; i < o.pts.length; i++) {
          const q = o.pts[i];
          const wx = o.p[0] + R[0] * q[0] + R[1] * q[1] + R[2] * q[2];
          const wy = o.p[1] + R[3] * q[0] + R[4] * q[1] + R[5] * q[2];
          const wz = o.p[2] + R[6] * q[0] + R[7] * q[1] + R[8] * q[2];
          if (!terrain.query(wx, wy, wz, 0, o.cand, hit)) { o.pid[i] = 0; continue; }
          const rx = wx - o.p[0];
          const ry = wy - o.p[1];
          const rz = wz - o.p[2];
          if (contact(o.v[0] + o.w[1] * rz - o.w[2] * ry, o.v[1] + o.w[2] * rx - o.w[0] * rz, o.v[2] + o.w[0] * ry - o.w[1] * rx, hit, o.kn, o.cn, o.kn * 0.5, o.cn * 0.5, 0.6, o.xi, o.pid, i)) addForce(o, C.fx, C.fy, C.fz, wx, wy, wz);
        }
        o.w[0] *= 1 - 0.4 * DT; o.w[1] *= 1 - 0.4 * DT; o.w[2] *= 1 - 0.4 * DT;
        integrate(o, DT);
      }
      const quiet = Math.hypot(o.v[0], o.v[1], o.v[2]) < 0.03 && (o.kind === 'rock' || Math.hypot(o.w[0], o.w[1], o.w[2]) < 0.2);
      o.still = quiet ? o.still + DT : 0;
      if (o.still > 0.5 && !nearProps.includes(o)) { o.asleep = true; o.v[0] = o.v[1] = o.v[2] = 0; if (o.w) o.w[0] = o.w[1] = o.w[2] = 0; props.moved--; }
    }
  }

  // ---- 行車控制（100 Hz）：定位到路線、前視點轉向、看前方地形決定車速、卡住處理
  const note = (list, text) => { if (!list.includes(text)) list.push(text); };
  function control(drive) {
    const b = veh.body;
    const R = b.R;
    const dtc = 10 * DT;
    // 路線上的進度：在上次位置附近找最近點
    let best = 1e9;
    let bi = ctl.idx;
    for (let j = Math.max(0, ctl.idx - 20); j <= Math.min(route.path.length - 1, ctl.idx + 60); j++) {
      const d = (route.path[j][0] - org[0]) ** 2 + (route.path[j][1] - org[2]) ** 2;
      if (d < best) { best = d; bi = j; }
    }
    ctl.idx = bi;
    st.s = bi * STEP;
    const lat = Math.sqrt(best);
    const fwd = [R[0], R[3], R[6]];
    const up = R[4];
    const v = b.v[0] * fwd[0] + b.v[1] * fwd[1] + b.v[2] * fwd[2];
    const cur = st.res.find((r) => r.status === '測試中');
    if (!drive || st.done) { for (const tr of veh.tracks) tr.uRef = 0; if (veh.arm) { veh.arm.tgt.fill(veh.arm.rest); veh.arm.liftTgt.fill(0); } return; }

    // 前方 1.6 m 是否平坦，決定車速
    const p = routeAt(route, st.s);
    let lo = 1e9;
    let hi = -1e9;
    for (let a = -0.5; a <= 1.6; a += 0.08) for (const g of [-zc, zc]) {
      const y = height(p.x + p.dx * a - p.dz * g, p.z + p.dz * a + p.dx * g);
      if (y < lo) lo = y;
      if (y > hi) hi = y;
    }
    const pitch = Math.asin(clamp(fwd[1], -1, 1));
    const flat = hi - lo < 0.015 && Math.abs(pitch) < 3 * DEG && up > 0.998;
    let vT = flat ? cfg.vMax : cur?.n === 2 ? cfg.vMud : cfg.vObstacle;
    if (ctl.boost && !flat) vT = Math.min(cfg.vMax, cfg.vObstacle * 2.2);
    if (st.s > route.total - 1.4) vT = Math.min(vT, 0.3);
    if (st.s >= route.total - 0.6) vT = 0;                 // 過終點線：煞停

    // 履帶臂（KY ROVER）：看前後的地形決定臂角。平地收在 25°；遇到障礙時，前臂先抬到障礙上方，
    // 等障礙進到臂搆得到的範圍就往下壓在上面，把車頭撐起來；後臂貼著後方地面，車往後仰時撐住車尾。
    // 轉速、角度範圍與扭矩上限取自 KY ROVER-01 頁面；那一頁的規則是讓臂懸在障礙上方 3°，
    // 在沒有碰撞的幾何模擬裡可行，這裡有真的碰撞，臂不壓上去車鼻就會先撞到，所以改成下壓。
    if (veh.arm && !A.legs) {
      const arm = veh.arm;
      const s0 = A.a * MM;
      const r = A.F * MM;
      const on = A.rRoot * MM;
      const a0 = Math.asin((on - A.rTip * MM) / r);
      const Ei = A.gauge * MM;
      const hAt = (d) => Math.max(height(p.x + p.dx * d - p.dz * Ei, p.z + p.dz * d + p.dx * Ei), height(p.x + p.dx * d + p.dz * Ei, p.z + p.dz * d - p.dx * Ei));
      let tf = arm.rest;
      let tb = arm.rest;
      let near = 9;
      if (!flat) {
        const c = Math.cos(pitch);
        const f = Math.sin(pitch);
        const hAx = org[1] + on * R[4];                     // 輪軸離地高
        const yF = hAx + s0 * f - on;                       // 前、後主輪底的高度
        const yB = hAx - s0 * f - on;
        let over = -1.2;                                    // 要越過前方（含搆不到的地方）最高點的仰角
        let reach = -1.2;                                   // 臂搆得到的範圍內最高點的仰角
        let qb = -1.2;
        for (let m = 0.08; m <= r + 0.22; m += 0.03) {
          const h = hAt(s0 * c + m) - yF;
          if (near > 8 && h > 0.03) near = m;
          over = Math.max(over, Math.atan2(h + 0.03 * Math.min(1, m / r), m));
          if (m <= r * 0.92) reach = Math.max(reach, Math.atan2(h, m));
          if (m <= r + 0.05) qb = Math.max(qb, Math.atan2(hAt(-s0 * c - m) - yB, m));
        }
        // 車身還平的時候（剛碰到障礙）前臂往下多壓 8° 把車頭撐起來；車身已經仰起來（在樓梯上）就只貼著下一個階緣，
        // 讓前臂、主履帶、後臂連成一條直線壓在階緣上——再往下壓會把主履帶撐離階緣，反而沒有抓力。
        const press = 8 * DEG * clamp((15 * DEG - pitch) / (10 * DEG), 0, 1);
        tf = reach > 4 * DEG ? reach - a0 - pitch - press : Math.max(-25 * DEG, over - a0 - pitch + 3 * DEG);
        tb = Math.max(-25 * DEG, qb - a0 + pitch + 1 * DEG);          // 後臂只貼著地面，不主動往下撐（會把車尾頂起來）；車往後仰時它自然就撐住
        if (pitch > 10 * DEG) tb = Math.min(tb, 0);
        if (pitch < -10 * DEG) tf = Math.min(tf, 0);
      }
      arm.tgt[0] = tf; arm.tgt[1] = tb;
      if (Math.abs(clamp(tf, -arm.max, arm.max) - arm.th[0]) > 20 * DEG && near < r + 0.15) vT = Math.min(vT, 0.05);   // 臂還沒到位，先慢下來等
    }

    // 前視點
    const Ld = clamp(0.7 + 0.9 * Math.abs(v), 0.7, 1.8);
    const tgt = routeAt(route, Math.min(route.total, st.s + Ld));
    const dx = tgt.x - org[0];
    const dz = tgt.z - org[2];
    const hl = Math.hypot(fwd[0], fwd[2]) || 1;
    const er = (dx * -fwd[2] + dz * fwd[0]) / hl;           // 目標在車的右邊多遠
    const kap = clamp((2 * er) / (dx * dx + dz * dz), -1.5, 1.5);
    vT = Math.min(vT, 0.55 / Math.max(Math.abs(kap), 0.3));

    // 卡住：一段時間沒有前進 → 倒車再衝一次；第二次還是不行就判定不通過
    if (ctl.phase === 'go') {
      if (st.s > ctl.lastS + 0.08) { ctl.lastS = st.s; ctl.lastT = st.t; }
      else if (st.t - ctl.lastT > 6) {
        if (ctl.gait === 'walk') return fail(cur, '卡住：輪子推不過去，改用四足步行也走不過去');
        if (ctl.tries === 0) { ctl.phase = 'back'; ctl.backS = st.s; ctl.lastT = st.t; ctl.tries = 1; if (cur) cur.retried = true; }
        else if (A?.legs && cur) { ctl.gait = 'walk'; ctl.wp = 0; ctl.lastS = st.s; ctl.lastT = st.t + 6; cur.walked = true; }   // M4：輪子過不去，改用四足步行再試（步行慢，多給一點時間）
        else return fail(cur, `卡住：${BELT}推不過去`);
      }
    } else if (st.s < ctl.backS - 0.5 || st.t - ctl.lastT > 5) { ctl.phase = 'go'; ctl.boost = true; ctl.lastS = st.s; ctl.lastT = st.t; }
    if (up < 0.34) { ctl.upT += dtc; if (ctl.upT > 1) return fail(cur, '翻覆'); } else ctl.upT = 0;
    // 傾角保護（IMU）：仰角接近後翻角就不再硬爬，倒車退開；第二次還是這樣就放棄這一關
    if (ctl.phase === 'go' && pitch > Math.min(0.85 * limits.tipBack, 55 * DEG)) {
      if (ctl.gait === 'walk') return fail(cur, '仰角過大，改用四足步行也上不去');
      if (ctl.tries === 0) { ctl.phase = 'back'; ctl.backS = st.s; ctl.lastT = st.t; ctl.tries = 1; if (cur) cur.retried = true; }
      else if (A?.legs && cur) { ctl.gait = 'walk'; ctl.wp = 0; ctl.lastS = st.s; ctl.lastT = st.t + 6; cur.walked = true; }
      else return fail(cur, '仰角過大，放棄攀爬');
    }
    if (lat > 1.0) return fail(cur, '偏離車道');

    const back = ctl.phase === 'back';
    const want = back ? -0.3 : vT;
    ctl.v += clamp(want - ctl.v, -1.5 * dtc, 0.5 * dtc);
    const om = back ? 0 : -ctl.v * kap;                     // 偏航角速度（左轉為正）
    let uL = ctl.v - om * gauge * 0.65;
    let uR = ctl.v + om * gauge * 0.65;
    const m = Math.max(Math.abs(uL), Math.abs(uR), cfg.vMax) / cfg.vMax;
    veh.tracks[0].uRef = uL / m; veh.tracks[1].uRef = uR / m;

    // 四足步行（M4）：輪子鎖住當腳，四條腿輪流往前跨（左前 → 右後 → 右前 → 左後），其餘三條腿同時往後撥把機體往前送。
    // 跨步的那條腿靠外展抬離地面；前方有比腳下高 3 cm 以上的東西時，那一步跨大一點、抬高一點，把輪子放到障礙上面。
    // 轉向靠左右步幅不同。離開這一關、回到平地後換回輪子。
    if (A?.legs) {
      const arm = veh.arm;
      if (opts.walk) ctl.gait = 'walk';                      // 測試用：全程步行
      else if (ctl.gait === 'walk' && (!cur || back)) ctl.gait = 'roll';
      if (ctl.gait === 'walk') {
        veh.tracks[0].uRef = 0; veh.tracks[1].uRef = 0;
        const prev = ctl.wp;
        ctl.wp = (ctl.wp + dtc / A.cycle) % 1;
        const turn = clamp(1.6 * gauge * kap, -0.7, 0.7);
        for (let i = 0; i < 4; i++) {
          const lp = loops[i].arm;
          const off = [0, 0.75, 0.5, 0.25][i];
          const ph = (ctl.wp + off) % 1;
          if ((prev + off) % 1 > ph || ctl.hi[i] === 0) {     // 這條腿要開始跨步：看落腳處前方有沒有高起來的東西
            const hx = lp.pivot[0];
            const hz = loops[i].z;
            const at = (d) => height(org[0] + R[0] * (hx + d) + R[2] * hz, org[2] + R[6] * (hx + d) + R[8] * hz);
            const base = at(0);
            let rise = 0;
            for (let d = 0.06; d <= 0.34; d += 0.04) rise = Math.max(rise, at(d) - base);
            ctl.hi[i] = rise > 0.03 ? 2 : 1;
          }
          const big = ctl.hi[i] === 2;
          const side = i < 2 ? 1 + turn : 1 - turn;         // 目標在右邊：左邊跨大步
          const fwdA = (big ? A.stepHigh : A.stride * side) * DEG;
          const backA = -A.stride * side * DEG;
          if (ph < 0.25) {
            const k = ph / 0.25;
            arm.tgt[i] = backA + (fwdA - backA) * (k * k * (3 - 2 * k));
            arm.liftTgt[i] = A.liftMax * MM * (k < 0.8 ? 1 : (1 - k) / 0.2);
          } else {
            arm.tgt[i] = fwdA - (fwdA - backA) * ((ph - 0.25) / 0.75);
            arm.liftTgt[i] = 0;
          }
        }
      } else { arm.tgt.fill(0); arm.liftTgt.fill(0); ctl.hi.fill(0); }
    }

    st.mode = ctl.gait === 'walk' ? '四足步行' : back ? '倒車重試' : flat ? '巡航' : cur?.n === 2 ? '泥地慢行' : pitch > 8 * DEG ? '攀爬' : pitch < -8 * DEG ? '下行' : '越野';
    judge(dtc, pitch, R, up);
    if (st.s >= route.total - 0.6) {
      st.mode = '抵達終點';
      if (Math.abs(v) < 0.03) { st.done = true; st.run = false; for (const tr of veh.tracks) tr.uRef = 0; }
    }
  }

  function judge(dtc, pitch, R, up) {
    const roll = Math.asin(clamp(-R[5], -1, 1));
    const tilt = Math.acos(clamp(up, -1, 1));
    for (const r of st.res) {
      if (r.status === '未到' && st.s >= r.a) { r.status = '測試中'; r.tIn = st.t; props.hitAt = -1; ctl.boost = false; ctl.tries = 0; ctl.touch = -1; ctl.gait = 'roll'; }
      if (r.status !== '測試中') continue;
      r.maxPitch = Math.max(r.maxPitch, Math.abs(pitch));
      r.maxRoll = Math.max(r.maxRoll, Math.abs(roll));
      r.maxSlip = Math.max(r.maxSlip, Math.min(1, veh.slipF ?? 0));
      r.maxF = Math.max(r.maxF, Math.abs(veh.tracks[0].Ff ?? 0), Math.abs(veh.tracks[1].Ff ?? 0));
      r.maxG = Math.max(r.maxG, veh.accF ?? 1);
      if ((veh.slipF ?? 0) > 0.5) r.slipT += dtc;
      if (Math.max(Math.abs(veh.tracks[0].Ff ?? 0), Math.abs(veh.tracks[1].Ff ?? 0)) > 0.97 * D.Fpeak) r.satT += dtc;
      if (veh.arm && (veh.arm.stall ?? 0) > 0) { r.armT = (r.armT ?? 0) + veh.arm.stall; veh.arm.stall = 0; }
      if (P.tilt_limit_deg && tilt > P.tilt_limit_deg * DEG) note(r.warns, `傾角超過引擎允許的 ${P.tilt_limit_deg}°（潤滑）`);
      if (ctl.touch >= 0 && veh.names[ctl.touch] !== '車身') { note(r.warns, `${veh.names[ctl.touch]}托底`); st.contact = veh.names[ctl.touch]; } else st.contact = BELT;
      ctl.touch = -1;
      if (r.n === 5 && props.hitAt >= 0) note(r.warns, '碰到三角錐或橫桿');
      if (st.s >= r.b) finish(r);
    }
  }
  function finish(r) {
    if (r.slipT > 1.5) note(r.warns, `${BELT}打滑（最多 ${(r.maxSlip * 100).toFixed(0)}%）`);
    if (r.satT > 0.5) note(r.warns, '馬達出力頂到短時上限');
    if ((r.armT ?? 0) > 0.5) note(r.warns, A?.legs ? '髖伺服扭矩頂到上限' : '履帶臂扭矩頂到上限');
    if (r.retried && !r.fails.length) note(r.warns, '第一次沒過，倒車再衝才過');
    if (r.walked && !r.fails.length) note(r.warns, '輪子過不去，改用四足步行才過');
    r.status = r.fails.length ? '不通過' : r.warns.length ? '有風險' : '通過';
    r.tOut = st.t;
  }
  // 這一關不通過：記下原因，由場務把車移到這一關後面，接著測下一關
  function fail(r, why) {
    if (!r) { st.done = true; st.run = false; st.mode = why; return; }
    note(r.fails, why);
    finish(r);
    const t = st.t;
    placeAt(Math.min(route.total - 0.7, r.b + 0.5));
    st.t = t; ctl.lastT = t;
    st.mode = '場務移車';
  }

  // ---- 給畫面與面板讀的量（每格更新一次）
  function readout() {
    const b = veh.body;
    setR(b);
    origin();
    const R = b.R;
    st.pos[0] = org[0]; st.pos[1] = org[1]; st.pos[2] = org[2];
    st.quat[0] = b.q[0]; st.quat[1] = b.q[1]; st.quat[2] = b.q[2]; st.quat[3] = b.q[3];
    st.pitch = Math.asin(clamp(R[3], -1, 1));
    st.roll = Math.asin(clamp(-R[5], -1, 1));
    st.tilt = Math.acos(clamp(R[4], -1, 1));
    st.v = b.v[0] * R[0] + b.v[1] * R[3] + b.v[2] * R[6];
    st.dx = R[0]; st.dz = R[6];
    for (let i = 0; i < 2; i++) { const tr = veh.tracks[i]; st.travel[i] = tr.travel; st.force[i] = tr.Ff ?? 0; st.torque[i] = (tr.Ff ?? 0) * D.rDrive; }
    st.slip = Math.min(1, veh.slipF ?? 0);
    st.g = veh.accF ?? 1;
    st.arms = veh.arm ? veh.arm.th : null;
    st.armTq = veh.arm ? veh.arm.tq : null;
    st.legLift = veh.arm ? veh.arm.lift : null;
    st.gait = ctl.gait;
    let best = -1;                                          // 這一格履帶主要壓在哪種路面上
    for (let i = 0; i < MAT.length; i++) if (veh.matLoad[i] > (best < 0 ? 0 : veh.matLoad[best])) best = i;
    if (best >= 0) st.surface = MAT[best].name;
    veh.matLoad.fill(0);
  }

  // 前進 dt 秒（切成固定步長）。回傳實際算了幾步。
  let carry = 0;
  function step(dt) {
    if (st.done || !st.run) return 0;
    carry += dt;
    let n = 0;
    while (carry >= DT && !st.done) {
      substep(true);
      carry -= DT;
      n++;
      // 面板與判定用的量做一點低通，才不會被單一步的尖峰帶著跑
      const a = 0.02;
      veh.slipF = (veh.slipF ?? 0) + 0.004 * (veh.slip - (veh.slipF ?? 0));
      veh.accF = (veh.accF ?? 1) + 0.05 * (veh.acc - (veh.accF ?? 1));
      for (const tr of veh.tracks) tr.Ff = (tr.Ff ?? 0) + a * (tr.F - (tr.Ff ?? 0));
    }
    readout();
    return n;
  }

  reset();
  return {
    st, step, reset, props, DT,
    get limits() { return limits; },
    get vehicle() { return veh; },
    setCutH(h) { cutH = h; reset(); },
    loops, terrain,
  };
}
