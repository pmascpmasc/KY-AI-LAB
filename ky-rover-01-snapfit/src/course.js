// 沙崙機器人越野賽道：尺寸與配置沿用「沙崙越野賽道 3D」頁面（依 NCAIR 簡報建模），單位公尺。
// x = 0 在起終點線、+x 向東；z = 0 在去程與回程車道中間、+z 向南。
export const C = {
  L: 96, ZO: 4.5, ZR: -4.5, laneW: 2.4,
  hurdles: [[14.5, 0.05], [17, 0.10], [19.5, 0.15], [22, 0.20]],
  mud: [31.4, 51.4],
  stairs: { x0: 76, rise: 0.2, n: 5, slope: 35, width: 1.2, platform: 4, ramp: 20 },
  pitch: [72.7, 92.7], gravel: [31.4, 51.4],
  loop: [[96, 4.5], [102, 7], [109.5, 8.5], [117, 6], [120.5, -2], [117, -10], [109.5, -12], [102, -9], [96, -4.5]],
};
const rad = d => d * Math.PI / 180;
export const SG = (() => {
  const s = C.stairs, tread = s.rise / Math.tan(rad(s.slope)), px0 = s.x0 + s.n * tread, top = s.rise * s.n, rampLen = top / Math.tan(rad(s.ramp));
  return { tread, px0, pEnd: px0 + s.platform, rampLen, rEnd: px0 + s.platform + rampLen, top };
})();
const k15 = Math.tan(rad(15));
const tri = (x, ph) => k15 * Math.abs((((x + ph) % 2.4) + 2.4) % 2.4 - 1.2);
export const prFn = (u, v) => { const s = v / 2.4, e = Math.max(0, Math.min(1, u / 1.2, (20 - u) / 1.2)); return 0.002 + (0.02 + tri(u, 0) * (1 - s) + tri(u, 1.2) * s) * e; };
export const gfn = (u, v) => {
  const t = u / 20, base = Math.pow(Math.max(0, Math.sin(Math.PI * t)), 0.75) * (0.88 + 0.12 * Math.sin(Math.PI * v / 2.4));
  return Math.max(0.02, base * 0.94 + 0.04 * (Math.sin(u * 7.1 + v * 3.3) + Math.sin(u * 13.7 - v * 9.1)) * 0.5);
};
export const mudFn = (u, v) => 0.03 + 0.03 * Math.sin(u * 1.7) * Math.cos(v * 2.3);

// 地形高度
export function H(x, z) {
  const dzo = z - C.ZO, dzr = z - C.ZR;
  if (Math.abs(dzo) <= 1.2) {
    for (const [hx, h] of C.hurdles) if (Math.abs(x - hx) <= 0.05) return h;
    if (x >= C.mud[0] && x <= C.mud[1]) return mudFn(x - C.mud[0], dzo + 1.2);
    if (Math.abs(dzo) <= C.stairs.width / 2 && x >= C.stairs.x0 && x <= SG.rEnd) {
      if (x < SG.px0) return C.stairs.rise * (Math.floor((x - C.stairs.x0) / SG.tread) + 1);
      if (x <= SG.pEnd) return SG.top;
      return SG.top * (1 - (x - SG.pEnd) / SG.rampLen);
    }
  }
  if (Math.abs(dzr) <= 1.2) {
    if (x >= C.pitch[0] && x <= C.pitch[1]) return prFn(x - C.pitch[0], dzr + 1.2);
    if (x >= C.gravel[0] && x <= C.gravel[1]) return gfn(x - C.gravel[0], dzr + 1.2);
  }
  return 0;
}

// centripetal Catmull-Rom（與 three.js CatmullRomCurve3 的 'centripetal' 相同做法）
function catmull(pts, n) {
  const out = [], P = [[2 * pts[0][0] - pts[1][0], 2 * pts[0][1] - pts[1][1]], ...pts, [2 * pts.at(-1)[0] - pts.at(-2)[0], 2 * pts.at(-1)[1] - pts.at(-2)[1]]];
  for (let i = 1; i < P.length - 2; i++) {
    const [p0, p1, p2, p3] = [P[i - 1], P[i], P[i + 1], P[i + 2]], d = (a, b) => Math.pow(Math.hypot(a[0] - b[0], a[1] - b[1]), 0.5) || 1e-4;
    const t0 = 0, t1 = d(p0, p1), t2 = t1 + d(p1, p2), t3 = t2 + d(p2, p3);
    for (let j = 0; j < n; j++) {
      const t = t1 + (t2 - t1) * j / n, q = [0, 1].map(c => {
        const A1 = (t1 - t) / (t1 - t0) * p0[c] + (t - t0) / (t1 - t0) * p1[c], A2 = (t2 - t) / (t2 - t1) * p1[c] + (t - t1) / (t2 - t1) * p2[c], A3 = (t3 - t) / (t3 - t2) * p2[c] + (t - t2) / (t3 - t2) * p3[c];
        const B1 = (t2 - t) / (t2 - t0) * A1 + (t - t0) / (t2 - t0) * A2, B2 = (t3 - t) / (t3 - t1) * A2 + (t - t1) / (t3 - t1) * A3;
        return (t2 - t) / (t2 - t1) * B1 + (t - t1) / (t2 - t1) * B2;
      });
      out.push(q);
    }
  }
  out.push(pts.at(-1).slice()); return out;
}
const arcLen = pts => { const S = [0]; for (let i = 1; i < pts.length; i++) S.push(S[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])); return S; };
function resample(pts, step) {
  const S = arcLen(pts), total = S.at(-1), out = []; let j = 0;
  for (let s = 0; s <= total; s += step) { while (j < S.length - 2 && S[j + 1] < s) j++; const f = (s - S[j]) / (S[j + 1] - S[j] || 1); out.push([pts[j][0] + (pts[j + 1][0] - pts[j][0]) * f, pts[j][1] + (pts[j + 1][1] - pts[j][1]) * f]); }
  return out;
}

// 圓環路徑、三角錐橫桿位置，以及繞過橫桿的行車路徑
export function buildRoute() {
  const loop = resample(catmull(C.loop, 40), 0.05), LS = arcLen(loop), loopLen = LS.at(-1);
  const at = t => { const i = Math.min(loop.length - 2, Math.floor(t * (loop.length - 1))); const p = loop[i], q = loop[i + 1], l = Math.hypot(q[0] - p[0], q[1] - p[1]); return { p, d: [(q[0] - p[0]) / l, (q[1] - p[1]) / l] }; };
  const barriers = []; let side = 1;
  for (let t = 0.08; t < 0.95; t += 0.12) { // 兩支三角錐加橫桿，擋住路徑的一側
    const { p, d } = at(t), n = [-d[1] * side, d[0] * side];
    barriers.push({ t, side, a: [p[0] + n[0] * 0.3, p[1] + n[1] * 0.3], b: [p[0] + n[0] * 1.7, p[1] + n[1] * 1.7], yaw: -Math.atan2(n[1], n[0]) });
    side *= -1;
  }
  // 規劃：每道橫桿處往沒被擋的一側偏 0.8 m，橫桿之間以餘弦平滑過渡
  const keys = [[0, 0], ...barriers.map(b => [b.t, -b.side * 0.8]), [1, 0]];
  const off = t => { let i = 0; while (i < keys.length - 2 && keys[i + 1][0] < t) i++; const f = (t - keys[i][0]) / (keys[i + 1][0] - keys[i][0]); return keys[i][1] + (keys[i + 1][1] - keys[i][1]) * (0.5 - 0.5 * Math.cos(Math.PI * Math.max(0, Math.min(1, f)))); };
  const loopPath = loop.map((p, i) => { const t = i / (loop.length - 1), { d } = at(Math.min(t, 0.9999)), o = off(t); return [p[0] - d[1] * o, p[1] + d[0] * o]; });
  const raw = [[0.6, C.ZO], [C.L, C.ZO], ...loopPath.slice(1, -1), [C.L, C.ZR], [0.6, C.ZR]];
  const path = resample(raw, 0.05), S = arcLen(path), total = S.at(-1);
  const sOut = x => x - 0.6, sLoop0 = C.L - 0.6, sBack0 = total - (C.L - 0.6), sRet = x => sBack0 + (C.L - x);
  const stations = [
    { n: 1, name: '跨越障礙', std: 'ASTM E2802', a: sOut(13.5), b: sOut(23.3), info: '橫桿高 5／10／15／20 cm' },
    { n: 2, name: '泥水坑', std: 'ASTM E3380', a: sOut(C.mud[0]), b: sOut(C.mud[1]), info: '20 m × 2.4 m，濕滑鬆軟' },
    { n: 3, name: '樓梯上行與平台', std: 'ASTM E2804', a: sOut(C.stairs.x0 - 0.8), b: sOut(SG.pEnd - 0.6), info: '5 階 × 20 cm，35°，寬 1.2 m' },
    { n: 4, name: '斜坡下行', std: 'ASTM E2803', a: sOut(SG.pEnd - 0.6), b: sOut(SG.rEnd + 0.8), info: '20° 往下' },
    { n: 5, name: '固定障礙繞行', std: 'ASTM F3244', a: sLoop0, b: sBack0, info: '圓環約 50 m，三角錐加橫桿' },
    { n: 6, name: '交叉俯仰側傾坡道', std: 'ASTM E2827', a: sRet(C.pitch[1]), b: sRet(C.pitch[0]), info: '20 m × 2.4 m，坡面 15°' },
    { n: 7, name: '礫石堆坡面', std: 'ASTM E2991', a: sRet(C.gravel[1]), b: sRet(C.gravel[0]), info: '20 m × 2.4 m，最高 1 m' },
  ];
  return { path, S, total, loop, loopLen, barriers, stations };
}

// 行車路徑上弧長 s 處的位置與方向
export function poseAt(route, s) {
  const { path } = route, f = Math.max(0, Math.min(path.length - 1.001, s / 0.05)), i = Math.floor(f), t = f - i;
  const j0 = Math.max(0, i - 4), j1 = Math.min(path.length - 1, i + 5); // 方向取前後各 0.2 m，避免折線抖動
  const dx = path[j1][0] - path[j0][0], dz = path[j1][1] - path[j0][1], l = Math.hypot(dx, dz);
  return { x: path[i][0] + (path[i + 1][0] - path[i][0]) * t, z: path[i][1] + (path[i + 1][1] - path[i][1]) * t, dx: dx / l, dz: dz / l };
}
