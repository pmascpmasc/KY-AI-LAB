// KY ROVER-01 自主巡航的準靜態模擬（非剛體物理）。
// 姿態：左右履帶各自在行進方向的地形剖面上求「不穿入地形且重心最低」的高度與俯仰，再合成側傾。
// 履帶臂：依 docs/BUILD.md 的控制順序，改寫成「臂的下緣貼著前方（後方）地形的上包絡線」。
import { H, poseAt } from './course.js';

const rad = Math.PI / 180, R = 0.105, RT = 0.0655, LAT = 0.29;
export const LIMITS = { vmax: 0.6, vStairs: 0.25, flipRate: 55 * rad, flipMax: 70 * rad, pitchRate: 60 * rad };

export function createSim(design, route, cg, mass) {
  const a = design.a / 1000, F = design.F / 1000, cone = Math.asin((R - RT) / F);
  const XR = -a - 0.15, XF = a + 0.16;
  const st = {
    s: 0.3, v: 0, t: 0, h: R, pitch: 0, roll: 0, ff: 25 * rad, fr: 25 * rad, mode: '待命', run: false, estop: false, done: false,
    side: [{ th: 0, h: R, belly: false }, { th: 0, h: R, belly: false }], travel: 0, scan: [],
    res: route.stations.map(s => ({ ...s, status: '未到', tIn: 0, tOut: 0, maxPitch: 0, maxRoll: 0, belly: false })),
    maxPitch: 0, maxRoll: 0,
  };

  // 車體座標（x 前、y 上）的接地外形取樣點：主履帶、前後履帶臂、車腹
  function outline(ff, fr) {
    const p = []; const arc = (cx, cy, r, a0, a1, n) => { for (let i = 0; i <= n; i++) { const g = a0 + (a1 - a0) * i / n; p.push(cx + r * Math.cos(g), cy + r * Math.sin(g)); } };
    const line = (x0, y0, x1, y1, n) => { for (let i = 1; i < n; i++) p.push(x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n); };
    arc(a, 0, R, -Math.PI, Math.PI, 28); arc(-a, 0, R, -Math.PI, Math.PI, 28); line(-a, -R, a, -R, 28);
    for (const [px, dir, ang] of [[a, 1, ff], [-a, -1, fr]]) {
      const tx = px + dir * F * Math.cos(ang), ty = F * Math.sin(ang);
      arc(tx, ty, RT, -Math.PI, Math.PI, 18);
      for (const sgn of [-1, 1]) { // 上下兩條切線
        const n = [dir * -Math.sin(ang) * sgn, Math.cos(ang) * sgn]; // 臂中心線的法線（近似，不計錐角）
        line(px + n[0] * R, n[1] * R, tx + n[0] * RT, ty + n[1] * RT, 14);
      }
    }
    const nb = p.length / 2;
    line(XR, -0.035, XF, -0.035, 16); p.push(XR, -0.035, XF, -0.035);
    for (const xa of [-a, a]) p.push(xa - 0.075, -0.066, xa + 0.075, -0.066); // 減速機護底罩
    return { p, nb };
  }

  // 單側求解：回傳高度與是否由車腹支撐
  function solveSide(side, ox, oz, dx, dz, lat, pts, dt) {
    const { p, nb } = pts, rx = -dz * lat, rz = dx * lat;
    const eva = th => {
      const c = Math.cos(th), s = Math.sin(th); let h = -1e9, arg = 0;
      for (let i = 0; i < p.length; i += 2) {
        const xi = p[i] * c - p[i + 1] * s, eta = p[i] * s + p[i + 1] * c;
        const v = H(ox + dx * xi + rx, oz + dz * xi + rz) - eta; if (v > h) { h = v; arg = i / 2; }
      }
      return { h, E: h + cg.x * s + cg.y * c, belly: arg >= nb };
    };
    const step = 0.25 * rad, K = Math.max(1, Math.round(LIMITS.pitchRate * dt / step));
    let best = eva(side.th), bth = side.th;
    for (let k = -K; k <= K; k++) { if (!k) continue; const th = side.th + k * step, e = eva(th); if (e.E < best.E - 1e-7) { best = e; bth = th; } }
    side.th = bth; side.h = best.h; side.belly = best.belly;
  }

  const prof = (p, d) => Math.max(H(p.x + p.dx * d - p.dz * LAT, p.z + p.dz * d + p.dx * LAT), H(p.x + p.dx * d + p.dz * LAT, p.z + p.dz * d - p.dx * LAT));

  function step(dt) {
    if (st.done) return;
    const p = poseAt(route, st.s), c = Math.cos(st.pitch), sn = Math.sin(st.pitch);

    // ---- 感知（理想化的光達：直接取前方 2.4 m 的地形剖面） ----
    st.scan.length = 0; let hmin = 1e9, hmax = -1e9, near = 9;
    const h0 = prof(p, a);
    for (let d = -0.4; d <= 2.4; d += 0.06) { const hh = prof(p, a + d); if (d >= 0) st.scan.push(d, hh); if (d <= 1.6) { hmin = Math.min(hmin, hh); hmax = Math.max(hmax, hh); if (d > 0 && near > 8 && Math.abs(hh - h0) > 0.03) near = d; } }
    const flat = hmax - hmin < 0.015 && Math.abs(st.pitch) < 2 * rad && Math.abs(st.roll) < 2 * rad;

    // ---- 履帶臂目標角 ----
    let tf, tr;
    if (flat) { tf = tr = 25 * rad; }
    else {
      const fx = a * c, fy = st.h + a * sn - R, bx = -a * c, by = st.h - a * sn - R;
      let pf = -1.2, pr = -1.2;
      for (let d = 0.10; d <= F + 0.22; d += 0.03) { // 前方上包絡線，邊緣上方留 30 mm
        pf = Math.max(pf, Math.atan2(prof(p, fx + d) + 0.03 * Math.min(1, d / F) - fy, d));
        if (d <= F + 0.05) pr = Math.max(pr, Math.atan2(prof(p, bx - d) - by, d));
      }
      // 多留 3° 讓臂貼近而不頂地；下壓最多 25°，臂只承接、不把車撐起來
      tf = Math.max(-25 * rad, pf - cone - st.pitch + 3 * rad); tr = Math.max(-25 * rad, pr - cone + st.pitch + 3 * rad);
      // 車身仰起超過 10° 時後臂伸直下壓、俯下超過 10° 時前臂伸直，把接地長度延伸到兩支臂
      if (st.pitch > 10 * rad) tr = Math.min(tr, 0); if (st.pitch < -10 * rad) tf = Math.min(tf, 0);
    }
    const lim = LIMITS.flipRate * dt, cl = v => Math.max(-LIMITS.flipMax, Math.min(LIMITS.flipMax, v));
    if (st.run && !st.estop) { // 停車時履帶臂保持原位
      st.ff += Math.max(-lim, Math.min(lim, cl(tf) - st.ff)); st.fr += Math.max(-lim, Math.min(lim, cl(tr) - st.fr));
    }

    // ---- 車速 ----
    const inMud = st.res[1].status === '挑戰中', rough = !flat || near < 1.0;
    let vt = st.run && !st.estop ? (rough ? LIMITS.vStairs : inMud ? 0.35 : LIMITS.vmax) : 0;
    if (Math.abs(cl(tf) - st.ff) > 20 * rad && near < F + 0.15) vt = Math.min(vt, 0.05); // 臂還沒到位先等
    st.v += Math.max(-1.5 * dt, Math.min(0.5 * dt, vt - st.v));
    if (st.estop) st.v = 0;
    st.s += st.v * dt; st.travel += st.v * dt; if (st.run) st.t += dt;

    // ---- 姿態 ----
    const q = poseAt(route, st.s), pts = outline(st.ff, st.fr);
    solveSide(st.side[0], q.x, q.z, q.dx, q.dz, -LAT, pts, dt); solveSide(st.side[1], q.x, q.z, q.dx, q.dz, LAT, pts, dt);
    const [l, r] = st.side;
    st.pitch = (l.th + r.th) / 2; st.h = (l.h + r.h) / 2; st.roll = Math.atan2(l.h - r.h, 2 * LAT);
    st.x = q.x; st.z = q.z; st.dx = q.dx; st.dz = q.dz;
    const belly = l.belly || r.belly;
    st.maxPitch = Math.max(st.maxPitch, Math.abs(st.pitch)); st.maxRoll = Math.max(st.maxRoll, Math.abs(st.roll));

    // ---- 模式與關卡紀錄 ----
    st.mode = st.estop ? '急停鎖定' : !st.run ? '待命' : flat && !inMud ? '巡航' : inMud ? '泥地慢行' : st.pitch > 8 * rad ? '攀爬' : st.pitch < -8 * rad ? '下行' : near < 1.2 ? '接近障礙' : '越野';
    for (const g of st.res) {
      if (g.status === '未到' && st.s >= g.a) { g.status = '挑戰中'; g.tIn = st.t; }
      if (g.status === '挑戰中') {
        g.maxPitch = Math.max(g.maxPitch, Math.abs(st.pitch)); g.maxRoll = Math.max(g.maxRoll, Math.abs(st.roll)); g.belly ||= belly;
        if (st.s >= g.b) { g.status = '通過'; g.tOut = st.t; }
      }
    }
    if (st.s >= route.total - 0.5) { st.done = true; st.run = false; st.v = 0; st.mode = '抵達終點'; }
  }
  return { st, step, mass, a, F };
}
