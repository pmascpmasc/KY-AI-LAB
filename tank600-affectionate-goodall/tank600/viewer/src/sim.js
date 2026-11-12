// TANK600 在賽道上的準靜態模擬（純計算，不依賴 three.js，可在 Node 直接跑）。
//
// 姿態：左右履帶各自把「側視外形」（履帶包絡 + 會先碰地的車腹輪廓）放到地形上，
// 在不穿入地面的前提下取重心最低的俯仰角；兩側平均得俯仰與高度，高度差得側傾。
// 這只回答「幾何上會擺成什麼姿態」。能不能真的過，另外用四個判定：
//   1. 垂直障礙高度 ≤ 可攀越高度（無輔助臂的履帶車，約為前惰輪軸心高）
//   2. 俯仰 ≤ min(規格坡度, 靜態前/後翻覆角)，側傾 ≤ 靜態側翻角
//   3. 需求摩擦係數 tan(傾角) ≤ 該關地面的假設摩擦係數（超過列為打滑風險）
//   4. 車腹（刀盤、電控箱…）不可先於履帶觸地（列為托底風險）
// 不含動力、扭矩、打滑、衝擊與履帶變形。

import { pathAt } from './course.js';

const DEG = Math.PI / 180;
const MM = 0.001;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

export function createSim(P, route, height, opts = {}) {
  // 履帶側視外形 = 各輪（含履帶厚度）圓的凸包。舊格式只給後輪與前輪；新格式給 wheels 清單。
  const wheels = (P.track.wheels || [P.track.rear, P.track.front]).map((w) => w.map((v) => v * MM));
  const [rx, fx] = (P.track.contact || [P.track.rear[0], P.track.front[0]]).map((v) => v * MM); // 接地段前後端
  const stepMax = (P.track.step_max ?? wheels.at(-1)[1] / MM) * MM;                              // 前惰輪軸心高
  const yT = P.track.y * MM;
  const hull = (() => {
    const c = [];
    for (const [cx, cz, r] of wheels) for (let a = 0; a < 360; a += 5) c.push([cx + r * Math.cos(a * DEG), cz + r * Math.sin(a * DEG)]);
    c.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
    const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const half = (pts) => { const h = []; for (const p of pts) { while (h.length >= 2 && cross(h.at(-2), h.at(-1), p) <= 0) h.pop(); h.push(p); } h.pop(); return h; };
    const ring = [...half(c), ...half(c.slice().reverse())];
    const out = [];                                                        // 沿凸包每 2 cm 取一點
    ring.forEach((p, i) => {
      const q = ring[(i + 1) % ring.length];
      const n = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / 0.02));
      for (let j = 0; j < n; j++) out.push([p[0] + ((q[0] - p[0]) * j) / n, p[1] + ((q[1] - p[1]) * j) / n]);
    });
    return out;
  })();
  const xTip = Math.max(...hull.map((p) => p[0]));
  const surface = opts.mu || {};                                           // 各關地面摩擦係數的覆寫 {關: [μ, 說明]}
  const cutModel = opts.cutModel ?? 80;
  const cfg = { vMax: P.v_max, vObstacle: 0.3, vMud: 0.5, pitchRate: 60 * DEG, ...opts.cfg };

  let cutH = opts.cutH ?? 150;
  let cg;
  let pts;      // [x, z, 橫向取樣位置, 車腹索引(-1 = 履帶)]
  let limits;

  function setup() {
    const lift = (cutH - cutModel) * MM;
    cg = { x: P.cg[0] * MM, z: P.cg[2] * MM + P.cg_ride_frac * lift };
    pts = [];
    for (const [x, z] of hull) pts.push([x, z, yT, -1]);
    P.belly.forEach((b, bi) => {
      const dz = b.rides ? lift : 0;
      for (let k = 0; k < b.pts.length - 1; k++) {
        const [x0, z0] = b.pts[k];
        const [x1, z1] = b.pts[k + 1];
        const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 20));
        for (let j = 0; j <= n; j++) pts.push([(x0 + ((x1 - x0) * j) / n) * MM, (z0 + ((z1 - z0) * j) / n) * MM + dz, b.y * MM, bi]);
      }
    });
    limits = {
      stepMax,                                              // 可攀越垂直高度 ≈ 前惰輪軸心高
      tipBack: Math.atan((cg.x - rx) / cg.z),               // 上坡（車頭朝上）向後翻的極限
      tipFwd: Math.atan((fx - cg.x) / cg.z),                // 下坡向前翻的極限
      tipSide: Math.atan(yT / cg.z),
      grade: P.grade_spec_deg * DEG,
      clearance: Math.min(...pts.filter((p) => p[3] >= 0).map((p) => p[1])),
      cg, cutH,
    };
  }

  // 路線上的垂直障礙：2 cm 內上升 ≥ 4 cm 視為垂直面（兩側履帶位置都掃）
  const steps = [];
  for (let s = 0.02; s < route.total - 0.02; s += 0.01) {
    let rise = 0;
    for (const g of [-yT, yT]) {
      const a = pathAt(route, s - 0.01);
      const b = pathAt(route, s + 0.01);
      rise = Math.max(rise, height(b.x - b.dz * g, b.z + b.dx * g) - height(a.x - a.dz * g, a.z + a.dx * g));
    }
    if (rise >= 0.04) {
      const last = steps.at(-1);
      if (last && s - last.s < 0.05) last.h = Math.max(last.h, rise);
      else steps.push({ s, h: rise });
    }
  }

  const st = {};
  function reset() {
    setup();
    Object.assign(st, {
      s: 0.5, v: 0, t: 0, pitch: 0, roll: 0, h: 0, mu: 0, run: false, done: false, mode: '待命', contact: '履帶',
      side: [{ th: 0, h: 0, belly: -1 }, { th: 0, h: 0, belly: -1 }], stepIdx: 0,
      res: route.stations.map((x) => ({ ...x, ...(surface[x.n] ? { mu: surface[x.n][0], surface: surface[x.n][1] } : {}), status: '未到', tIn: 0, tOut: 0, maxPitch: 0, maxRoll: 0, maxMu: 0, maxStep: 0, fails: [], warns: [] })),
    });
    solve(1);
    return st;
  }

  // 一側履帶的姿態：在 ±pitchRate·dt 內找重心最低的俯仰角
  function solveSide(sd, p, g, dt) {
    const evalAt = (th) => {
      const c = Math.cos(th);
      const sn = Math.sin(th);
      let hMax = -1e9;
      let who = -1;
      for (const q of pts) {
        const along = q[0] * c - q[1] * sn;
        const lat = g * (q[2] / yT);
        const need = height(p.x + p.dx * along - p.dz * lat, p.z + p.dz * along + p.dx * lat) - (q[0] * sn + q[1] * c);
        if (need > hMax) { hMax = need; who = q[3]; }
      }
      return { h: hMax, E: hMax + cg.x * sn + cg.z * c, belly: who };
    };
    const dTh = 0.25 * DEG;
    const n = Math.max(1, Math.round((cfg.pitchRate * dt) / dTh));
    let best = evalAt(sd.th);
    let th = sd.th;
    for (let k = -n; k <= n; k++) {
      if (!k) continue;
      const c = evalAt(sd.th + k * dTh);
      if (c.E < best.E - 1e-7) { best = c; th = sd.th + k * dTh; }
    }
    sd.th = th; sd.h = best.h; sd.belly = best.belly;
  }

  function solve(dt) {
    const p = pathAt(route, st.s);
    // 起步時一次就要收斂到靜止姿態，所以多解幾輪
    for (let i = 0; i < (dt >= 1 ? 40 : 1); i++) {
      solveSide(st.side[0], p, -yT, dt >= 1 ? 1 / 60 : dt);
      solveSide(st.side[1], p, yT, dt >= 1 ? 1 / 60 : dt);
    }
    const [l, r] = st.side;
    st.pitch = (l.th + r.th) / 2;
    st.h = (l.h + r.h) / 2;
    st.roll = Math.atan2(l.h - r.h, 2 * yT);          // 正 = 左側較高
    Object.assign(st, { x: p.x, z: p.z, dx: p.dx, dz: p.dz });
    const b = l.belly >= 0 ? l.belly : r.belly;
    st.contact = b >= 0 ? P.belly[b].name : '履帶';
    st.mu = Math.tan(Math.acos(clamp(Math.cos(st.pitch) * Math.cos(st.roll), -1, 1)));
  }

  const note = (list, text) => { if (!list.includes(text)) list.push(text); };
  const cm = (m) => `${Math.round(m * 1000) / 10} cm`;

  function step(dt) {
    if (st.done || !st.run) return st;
    const p = pathAt(route, st.s);
    // 前方 1.6 m 是否平坦，決定車速
    let lo = 1e9;
    let hi = -1e9;
    for (let a = -0.5; a <= 1.6; a += 0.06) for (const g of [-yT, yT]) {
      const y = height(p.x + p.dx * a - p.dz * g, p.z + p.dz * a + p.dx * g);
      lo = Math.min(lo, y); hi = Math.max(hi, y);
    }
    const flat = hi - lo < 0.015 && Math.abs(st.pitch) < 2 * DEG && Math.abs(st.roll) < 2 * DEG;
    const cur = st.res.find((r) => r.status === '測試中');
    const vT = flat ? cfg.vMax : cur?.n === 2 ? cfg.vMud : cfg.vObstacle;
    st.v += clamp(vT - st.v, -1.5 * dt, 0.5 * dt);
    st.s += st.v * dt;
    st.t += dt;
    solve(dt);

    st.mode = flat ? '巡航' : cur?.n === 2 ? '泥地慢行' : st.pitch > 8 * DEG ? '攀爬' : st.pitch < -8 * DEG ? '下行' : '越野';
    const tip = st.s + xTip;                                // 履帶前緣在路線上的位置
    while (st.stepIdx < steps.length && steps[st.stepIdx].s <= tip) {
      const k = steps[st.stepIdx++];
      const r = st.res.find((q) => k.s >= q.a && k.s <= q.b);
      if (!r) continue;
      r.maxStep = Math.max(r.maxStep, k.h);
      if (k.h > limits.stepMax + 1e-6) {             // 同一關的過高障礙合併成一句
        r.tooHigh = [...new Set([...(r.tooHigh || []), Math.round(k.h * 100)])];
        const msg = `垂直障礙 ${r.tooHigh.join('／')} cm 高於可攀越的 ${cm(limits.stepMax)}`;
        const i = r.fails.findIndex((f) => f.startsWith('垂直障礙'));
        if (i < 0) r.fails.unshift(msg); else r.fails[i] = msg;
      }
    }
    for (const r of st.res) {
      if (r.status === '未到' && st.s >= r.a) { r.status = '測試中'; r.tIn = st.t; }
      if (r.status !== '測試中') continue;
      r.maxPitch = Math.max(r.maxPitch, Math.abs(st.pitch));
      r.maxRoll = Math.max(r.maxRoll, Math.abs(st.roll));
      r.maxMu = Math.max(r.maxMu, st.mu);
      const pitchLim = Math.min(limits.grade, st.pitch > 0 ? limits.tipBack : limits.tipFwd);
      if (Math.abs(st.pitch) > pitchLim) note(r.fails, `俯仰超過上限 ${(pitchLim / DEG).toFixed(0)}°`);
      if (Math.abs(st.roll) > limits.tipSide) note(r.fails, `側傾超過側翻角 ${(limits.tipSide / DEG).toFixed(0)}°`);
      if (st.mu > r.mu) note(r.warns, `需求摩擦係數超過${r.surface}假設的 ${r.mu}`);
      if (P.tilt_limit_deg && Math.atan(st.mu) > P.tilt_limit_deg * DEG) note(r.warns, `傾角超過引擎允許的 ${P.tilt_limit_deg}°（潤滑）`);
      if (st.contact !== '履帶') note(r.warns, `${st.contact}托底`);
      if (st.s >= r.b) { r.status = r.fails.length ? '不通過' : r.warns.length ? '有風險' : '通過'; r.tOut = st.t; }
    }
    if (st.s >= route.total - 0.6) { st.done = true; st.run = false; st.v = 0; st.mode = '抵達終點'; }
    return st;
  }

  reset();
  return {
    st, step, reset, steps,
    get limits() { return limits; },
    setCutH(h) { cutH = h; reset(); },
  };
}
