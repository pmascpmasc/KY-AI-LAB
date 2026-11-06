// KY ROVER-01: the math every panel reads. No three.js in here.
// Side view (sagittal plane): world X forward (up the stairs), Y up. Body frame: x forward, y up, origin midway
// between the two main axles. Pitch th > 0 = nose up.
//
// The reference sheet says 「概念示意｜尺寸與機構待工程驗證」: there are no engineering numbers yet. EVERY value in P
// is an ASSUMPTION chosen to match the proportions of the concept render; replace them when real ones exist.

const D2R = Math.PI / 180;

export const P = {
  // main tracks (one per side)
  axle: 0.62, // m, rear sprocket centre to front idler centre
  rMain: 0.105, // m, wheel + belt, outer radius
  belt: 0.02, // m, belt thickness
  gauge: 0.48, // m, track centreline to centreline
  trackW: 0.1, // m
  // flippers (4), coaxial with the main axles, outboard of the tracks
  flipL: 0.34, // m, pivot to tip pulley centre
  rRoot: 0.105, // m, outer radius at the pivot (= rMain: the flipper belt meets the main belt without a ledge)
  rTip: 0.065, // m, outer radius at the tip
  flipW: 0.07, // m
  flipZ: 0.35, // m, flipper centreline from the vehicle centreline
  flipLim: [-70, 70], // deg
  flipRate: 55, // deg/s, actuator speed
  // body outline below the deck, body frame (collision); the 3D model is built from the same numbers
  body: [[-0.46, 0.25], [-0.46, 0.03], [-0.4, -0.035], [0.4, -0.035], [0.47, 0.03], [0.47, 0.25]],
  com: [0.01, 0.07], // m, centre of mass in the body frame (batteries low in the belly)
  mass: 48, // kg
  vMax: 0.6, // m/s, belt speed
  accel: 1.2, // m/s^2
  vStair: 0.25, // m/s, AUTO speed limit near and on the stairs
  stairZone: [-0.95, 2.25], // m, body origin X where the limit applies
  mu: 0.06, // rolling resistance coefficient on concrete
  eta: 0.72, // drive train efficiency, battery to belt
  vBus: 48, // V
  // the staircase in the scene
  rise: 0.17, // m
  run: 0.28, // m
  steps: 6, // risers
  // the course the vehicle may drive (body origin X)
  xMin: -1.9,
  xMax: 2.55,
};

export const SLOPE = Math.atan2(P.rise, P.run) / D2R; // 31.26 deg

// ------------------------------------------------------------ terrain: floor, treads, landing (a step function)
export const STAIRS = (() => {
  const treads = [{x0: -50, x1: 0, y: 0}];
  for (let k = 1; k < P.steps; k++) treads.push({x0: (k - 1) * P.run, x1: k * P.run, y: k * P.rise});
  treads.push({x0: (P.steps - 1) * P.run, x1: 50, y: P.steps * P.rise});
  const noses = treads.slice(1).map((t) => [t.x0, t.y]);
  return {treads, noses, top: (P.steps - 1) * P.run, height: P.steps * P.rise};
})();
export const groundAt = (x) => {
  let y = 0;
  for (const t of STAIRS.treads) if (x >= t.x0) y = t.y;
  return y;
};

// ------------------------------------------------------------ geometry of the parts that can touch the ground
export const AXLE_F = [P.axle / 2, 0];
export const AXLE_R = [-P.axle / 2, 0];
// flipper angles in deg: front measured from +x, rear from -x; positive = tip up
export const tipF = (phF) => [AXLE_F[0] + P.flipL * Math.cos(phF * D2R), P.flipL * Math.sin(phF * D2R)];
export const tipR = (phR) => [AXLE_R[0] - P.flipL * Math.cos(phR * D2R), P.flipL * Math.sin(phR * D2R)];

const NC = 40;
const circle = (c, r, out) => {
  for (let i = 0; i < NC; i++) {
    const a = (i / NC) * 2 * Math.PI;
    out.push([c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)]);
  }
  return out;
};
// each component is convex on its own; the vehicle is their union
export function components(phF, phR) {
  return [
    {id: 'main', track: true, pts: circle(AXLE_R, P.rMain, circle(AXLE_F, P.rMain, []))},
    {id: 'ff', track: true, pts: circle(AXLE_F, P.rRoot, circle(tipF(phF), P.rTip, []))},
    {id: 'rf', track: true, pts: circle(AXLE_R, P.rRoot, circle(tipR(phR), P.rTip, []))},
    {id: 'body', track: false, pts: P.body.map((p) => [...p])},
  ];
}

// convex hull (Andrew), returns [lower chain, full hull], both as flat [x0,y0,x1,y1,...] arrays
const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
function hulls(pts) {
  const s = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const lo = [];
  for (const p of s) {
    while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop();
    lo.push(p);
  }
  const up = [];
  for (let i = s.length - 1; i >= 0; i--) {
    const p = s[i];
    while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop();
    up.push(p);
  }
  return [lo, lo.slice(0, -1).concat(up.slice(0, -1))];
}
const rot = (p, c, s, X) => [X + p[0] * c - p[1] * s, p[0] * s + p[1] * c];

// lower chain evaluated at x (chain is x-sorted)
function chainY(ch, x) {
  for (let i = 0; i < ch.length - 1; i++) {
    const a = ch[i];
    const b = ch[i + 1];
    if (x <= b[0]) {
      const u = b[0] > a[0] ? (x - a[0]) / (b[0] - a[0]) : 0;
      return [a[1] + u * (b[1] - a[1]), i];
    }
  }
  return [ch[ch.length - 1][1], ch.length - 2];
}
// lowest point of a convex lower chain over [a, b]; null when the chain does not reach the interval
function chainMin(ch, a, b) {
  const lo = Math.max(a, ch[0][0]);
  const hi = Math.min(b, ch[ch.length - 1][0]);
  if (lo > hi) return null;
  let [y, seg] = chainY(ch, lo);
  let best = {y, x: lo, seg, left: lo === a};
  for (const p of ch) if (p[0] > lo && p[0] < hi && p[1] < best.y) best = {y: p[1], x: p[0], seg: -1, left: false};
  [y, seg] = chainY(ch, hi);
  if (y < best.y) best = {y, x: hi, seg, left: false};
  return best;
}

// the parts posed at (X, th) with h = 0
function posed(comps, X, th) {
  const c = Math.cos(th * D2R);
  const s = Math.sin(th * D2R);
  return comps.map((k) => {
    const [lo, full] = hulls(k.pts.map((p) => rot(p, c, s, X)));
    return {id: k.id, track: k.track, lo, full};
  });
}
// how high the vehicle must sit so that no part is below the terrain
function liftOf(ps) {
  let h = -Infinity;
  for (const k of ps) for (const t of STAIRS.treads) {
    const m = chainMin(k.lo, t.x0, t.x1);
    if (m && t.y - m.y > h) h = t.y - m.y;
  }
  return h;
}
const comOff = (th) => P.com[0] * Math.sin(th * D2R) + P.com[1] * Math.cos(th * D2R);
export function poseAt(comps, X, th) {
  const ps = posed(comps, X, th);
  const h = liftOf(ps);
  return {X, th, h, ps, comY: h + comOff(th)};
}

// settle: tip the hull about its real support. Nose down pivots on the front-most contact, nose up on the rear-most
// one; a step is taken only if it lowers the centre of mass, at most maxRot degrees per call. So the vehicle balances
// on a nose until its COM passes over it, then tips, and the tracks never slide along the ground while it does.
const STEP = 0.1;
export function settle(comps, X, th0, maxRot = 90) {
  let pose = poseAt(comps, X, th0);
  for (let i = 0; i * STEP < maxRot; i++) {
    const cs = contactsOf(pose);
    if (!cs.length) break;
    const cf = cs.reduce((a, b) => (b.x > a.x ? b : a));
    const cr = cs.reduce((a, b) => (b.x < a.x ? b : a));
    let best = null;
    for (const [c, d] of [[cf, -STEP], [cr, STEP]]) {
      // rotate the body origin about the contact by d, then let the hull rest again
      const a = d * D2R;
      const ox = pose.X - c.x;
      const oy = pose.h - c.y;
      const X1 = c.x + ox * Math.cos(a) - oy * Math.sin(a);
      const q = poseAt(comps, X1, pose.th + d);
      if (q.comY < pose.comY - 1e-7 && (!best || q.comY < best.comY)) best = q;
    }
    if (!best) break;
    pose = best;
  }
  return pose;
}

// contacts of a pose: which part touches which tread, where, and the part's outward normal there
export function contactsOf(pose, tol = 0.0015) {
  const out = [];
  pose.ps.forEach((k) => {
    STAIRS.treads.forEach((t, ti) => {
      const m = chainMin(k.lo, t.x0, t.x1);
      if (!m || m.y + pose.h - t.y > tol) return;
      let n = [0, -1];
      const nose = m.left && ti > 0;
      if (nose && m.seg >= 0) {
        const a = k.lo[m.seg];
        const b = k.lo[m.seg + 1];
        const dx = b[0] - a[0];
        const dy = b[1] - a[1];
        const l = Math.hypot(dx, dy) || 1;
        n = [dy / l, -dx / l];
      }
      out.push({part: k.id, track: k.track, x: m.x, y: t.y, nose, tread: ti, n});
      // a flat contact is a patch, not a point: every hull vertex lying on the tread is a support point too
      for (const q of k.lo) {
        if (q[0] <= t.x0 || q[0] >= t.x1 || Math.abs(q[0] - m.x) < 1e-9) continue;
        if (q[1] + pose.h - t.y <= tol) out.push({part: k.id, track: k.track, x: q[0], y: t.y, nose: false, tread: ti, n: [0, -1]});
      }
    });
  });
  return out;
}

// a contact blocks motion in direction dir (+1 / -1) when it faces the motion and is too steep to climb:
// a track can drive up a surface whose normal is within 68 deg of straight down; the body is not driven
const CLIMB = Math.cos(68 * D2R);
export function blockOf(cs, dir) {
  for (const c of cs) {
    if (!c.nose || c.n[0] * dir <= 0.05) continue;
    if (!c.track && -c.n[1] < 0.9) return {part: c.part, why: 'body'};
    if (c.track && -c.n[1] < CLIMB) return {part: c.part, why: 'steep'};
  }
  return null;
}

// ------------------------------------------------------------ the AUTO flipper controller (by course position)
// keyframes [X, front, rear] for climbing (dir +1) and for backing down (dir -1)
const AUTO_UP = [[-9, 25, 25], [-0.85, 25, 25], [-0.6, 40, 20], [-0.36, 40, 20], [-0.16, 8, 20], [-0.1, 4, 20], [0.1, -7, -7], [1.0, -7, -7], [1.22, -45, -7], [1.55, -45, -7], [1.85, 25, 25]];
const AUTO_DN = [[-9, 25, 25], [-0.45, 25, 25], [-0.15, 30, -7], [0.5, -7, -7], [1.1, -7, -7], [1.3, -7, -45], [1.85, -7, -45], [2.15, 25, 25]];
const smooth = (u) => u * u * (3 - 2 * u);
export function autoFlippers(X, dir) {
  const K = dir < 0 ? AUTO_DN : AUTO_UP;
  for (let i = 0; i < K.length - 1; i++) {
    const [xa, fa, ra] = K[i];
    const [xb, fb, rb] = K[i + 1];
    if (X <= xb) {
      const u = smooth(Math.min(1, Math.max(0, (X - xa) / (xb - xa))));
      return [fa + (fb - fa) * u, ra + (rb - ra) * u];
    }
  }
  const l = K[K.length - 1];
  return [l[1], l[2]];
}

// ------------------------------------------------------------ the simulation step
export function createSim(X = -1.6) {
  const s = {X, th: 0, h: P.rMain, phF: 25, phR: 25, v: 0, odo: 0, dir: 1, stall: null, estop: false, t: 0};
  const comps = components(s.phF, s.phR);
  const p0 = settle(comps, X, 0, 60);
  Object.assign(s, {th: p0.th, h: p0.h, pose: p0, cs: contactsOf(p0)});
  return s;
}
const toward = (a, b, d) => (Math.abs(b - a) <= d ? b : a + Math.sign(b - a) * d);

// inp: {drive: -1|0|1, speed: 0..1, auto: bool, fCmd, rCmd}
export function step(s, inp, dt) {
  s.t += dt;
  if (inp.drive) s.dir = inp.drive;
  const [fA, rA] = autoFlippers(s.X, s.dir);
  const fT = inp.auto ? fA : inp.fCmd;
  const rT = inp.auto ? rA : inp.rCmd;
  const lim = (v) => Math.min(P.flipLim[1], Math.max(P.flipLim[0], v));
  if (!s.estop) {
    s.phF = toward(s.phF, lim(fT), P.flipRate * dt);
    s.phR = toward(s.phR, lim(rT), P.flipRate * dt);
  }
  let vCmd = s.estop ? 0 : inp.drive * inp.speed * P.vMax;
  s.gov = inp.auto && s.X > P.stairZone[0] && s.X < P.stairZone[1];
  if (s.gov) vCmd = Math.sign(vCmd) * Math.min(Math.abs(vCmd), P.vStair);
  s.v = s.estop ? 0 : toward(s.v, vCmd, P.accel * dt);
  const comps = components(s.phF, s.phR);
  const maxRot = 75 * dt; // deg per step: how fast the hull may tip onto a new contact
  let X1 = Math.min(P.xMax, Math.max(P.xMin, s.X + s.v * Math.cos(s.th * D2R) * dt));
  let pose = settle(comps, X1, s.th, maxRot);
  let cs = contactsOf(pose);
  s.stall = null;
  if (s.v !== 0) {
    const b = blockOf(cs, Math.sign(s.v));
    if (b) {
      s.stall = b;
      X1 = s.X;
      pose = settle(comps, X1, s.th, maxRot);
      cs = contactsOf(pose);
    }
  }
  s.atEnd = (X1 === P.xMax && s.v > 0) || (X1 === P.xMin && s.v < 0);
  if (s.atEnd) s.v = 0;
  s.odo += s.v * dt;
  s.vg = s.stall ? 0 : s.v;
  Object.assign(s, {X: X1, th: pose.th, h: pose.h, pose, cs});
  return s;
}

// ------------------------------------------------------------ readouts, all from the pose
export function bodyToWorld(s, p) {
  const c = Math.cos(s.th * D2R);
  const n = Math.sin(s.th * D2R);
  return [s.X + p[0] * c - p[1] * n, s.h + p[0] * n + p[1] * c];
}
export function readouts(s) {
  const g = 9.81;
  const com = bodyToWorld(s, P.com);
  const sup = s.cs.length ? s.cs : [{x: com[0], y: 0}];
  const rear = sup.reduce((a, b) => (b.x < a.x ? b : a));
  const front = sup.reduce((a, b) => (b.x > a.x ? b : a));
  const back = Math.atan2(com[0] - rear.x, com[1] - rear.y) / D2R;
  const fwd = Math.atan2(front.x - com[0], com[1] - front.y) / D2R;
  const th = s.th * D2R;
  const F = P.mass * g * (Math.sin(th) + P.mu * Math.cos(th)); // N, traction to hold or climb at pitch th
  const r = P.rMain - P.belt / 2;
  const torque = (Math.max(0, F) * r) / 2; // N·m per drive sprocket
  const power = Math.abs(F * s.vg) / P.eta; // W from the battery
  const fAx = bodyToWorld(s, AXLE_F);
  const step = STAIRS.noses.filter((n) => n[0] < fAx[0] && n[1] < fAx[1] + 0.01).length;
  const noses = new Set(s.cs.filter((c) => c.nose).map((c) => c.tread)).size;
  return {com, back, fwd, margin: Math.min(back, fwd), F, torque, power, amps: power / P.vBus, step, noses, contacts: s.cs.length, rear, front};
}

// the posed parts as world polygons, for the schematic
export function outlines(s) {
  return s.pose.ps.map((k) => ({id: k.id, pts: k.full.map((p) => [p[0], p[1] + s.h])}));
}
