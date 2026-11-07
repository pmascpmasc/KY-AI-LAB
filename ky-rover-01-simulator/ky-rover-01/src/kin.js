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
  muTrack: 0.7, // traction coefficient, rubber track on dry concrete (assumed); limits smooth slopes, not stair noses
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

// ------------------------------------------------------------ terrain: a list of treads {x0, x1, y, k?}, each a straight
// segment starting at height y with slope k (k omitted = level). A step up between treads is a vertical riser.
// The page uses the staircase below; the design sweep swaps in other terrain with setTerrain().
const tY = (t, x) => t.y + (t.k || 0) * (x - t.x0);
function makeTerrain(treads) {
  // a tread's left end is a convex edge when a riser rises to it ('riser', a stair nose the grousers hook on) or the
  // slope eases there ('crest', the top of a ramp)
  treads.forEach((t, i) => {
    const p = treads[i - 1];
    t.edge = !p ? null : tY(p, p.x1) < t.y - 1e-9 ? 'riser' : (p.k || 0) > (t.k || 0) + 1e-9 ? 'crest' : null;
  });
  const noses = treads.filter((t) => t.edge).map((t) => [t.x0, t.y]);
  // what the flipper controller needs to know about the obstacle (from the map, or the LiDAR in a real vehicle):
  // a, b: first and top edge x; h1: height of the first edge; sigma: slope of the line through them (deg)
  const t1 = treads[1];
  const a = t1 ? t1.x0 : 0;
  const b = noses.length ? noses[noses.length - 1][0] : a;
  const yb = (treads.find((t) => t.x0 === b) || t1 || treads[0]).y;
  const feat = {a, b, h1: t1 ? t1.y - tY(treads[0], a) : 0, sigma: b > a ? Math.atan2(yb - t1.y, b - a) / D2R : 0};
  return {treads, noses, feat, top: noses.length ? noses[noses.length - 1][0] : 0, height: treads[treads.length - 1].y};
}
export function stairsTreads(rise, run, steps) {
  const treads = [{x0: -50, x1: 0, y: 0}];
  for (let k = 1; k < steps; k++) treads.push({x0: (k - 1) * run, x1: k * run, y: k * rise});
  treads.push({x0: (steps - 1) * run, x1: 50, y: steps * rise});
  return treads;
}
export let STAIRS = makeTerrain(stairsTreads(P.rise, P.run, P.steps));
export function setTerrain(treads) {
  STAIRS = makeTerrain(treads);
  return STAIRS;
}
export const groundAt = (x) => {
  let y = 0;
  for (const t of STAIRS.treads) if (x >= t.x0) y = tY(t, x);
  return y;
};

// ------------------------------------------------------------ geometry of the parts that can touch the ground
export let AXLE_F = [P.axle / 2, 0];
export let AXLE_R = [-P.axle / 2, 0];

// the design sweep tries other vehicles: configure(over) resets every value to the defaults above, then applies
// over. The body keeps its overhangs past the axles (it grows with the axle base), and the flipper root pulley keeps
// the main wheel's radius unless over says otherwise. Mass stays 48 kg: what a part change weighs is not modelled.
export const DEFAULTS = JSON.parse(JSON.stringify(P));
export function configure(over = {}) {
  Object.assign(P, JSON.parse(JSON.stringify(DEFAULTS)), over);
  if (over.rMain !== undefined && over.rRoot === undefined) P.rRoot = P.rMain;
  const d = (P.axle - DEFAULTS.axle) / 2;
  if (!over.body) P.body = DEFAULTS.body.map(([x, y]) => [x + Math.sign(x) * d, y]);
  AXLE_F = [P.axle / 2, 0];
  AXLE_R = [-P.axle / 2, 0];
}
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
// lowest point of a convex lower chain over tread t, measured against the tread's slope: v is the chain height minus
// the tread's rise from its left end, so for a level tread v is just the height. null when the chain misses t.
function chainGap(ch, t) {
  const k = t.k || 0;
  const v = (x, y) => y - k * (x - t.x0);
  const lo = Math.max(t.x0, ch[0][0]);
  const hi = Math.min(t.x1, ch[ch.length - 1][0]);
  if (lo > hi) return null;
  let [y, seg] = chainY(ch, lo);
  let best = {v: v(lo, y), x: lo, seg, left: lo === t.x0};
  for (const p of ch) if (p[0] > lo && p[0] < hi && v(p[0], p[1]) < best.v) best = {v: v(p[0], p[1]), x: p[0], seg: -1, left: false};
  [y, seg] = chainY(ch, hi);
  if (v(hi, y) < best.v) best = {v: v(hi, y), x: hi, seg, left: false};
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
    const m = chainGap(k.lo, t);
    if (m && t.y - m.v > h) h = t.y - m.v;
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
      const m = chainGap(k.lo, t);
      if (!m || m.v + pose.h - t.y > tol) return;
      const tk = t.k || 0;
      let n = tk ? [tk / Math.hypot(1, tk), -1 / Math.hypot(1, tk)] : [0, -1];
      const nose = m.left && !!t.edge;
      if (nose && m.seg >= 0) {
        const a = k.lo[m.seg];
        const b = k.lo[m.seg + 1];
        const dx = b[0] - a[0];
        const dy = b[1] - a[1];
        const l = Math.hypot(dx, dy) || 1;
        n = [dy / l, -dx / l];
      }
      out.push({part: k.id, track: k.track, x: m.x, y: tY(t, m.x), nose, edge: nose ? t.edge : null, tread: ti, n});
      // a flat contact is a patch, not a point: every hull vertex lying on the tread is a support point too
      for (const q of k.lo) {
        if (q[0] <= t.x0 || q[0] >= t.x1 || Math.abs(q[0] - m.x) < 1e-9) continue;
        if (q[1] + pose.h - tY(t, q[0]) <= tol) out.push({part: k.id, track: k.track, x: q[0], y: tY(t, q[0]), nose: false, edge: null, tread: ti, n: tk ? n : [0, -1]});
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

// ------------------------------------------------------------ the AUTO flipper controller
// Generic: it reads where the vehicle is relative to the obstacle's first edge (o.a, height o.h1) and top edge (o.b)
// and works its angles out from this vehicle's own geometry, so any design in DESIGNS (and any design the sweep
// tries) runs on it. Four numbers per design (pol) are picked by the sweep's grid search: upOff (extra hook angle),
// catch (front flipper angle over the top), push (rear flipper press while climbing), k (rear flipper feedback while
// backing down). mem keeps whether a front flipper has hooked the first edge. Returns [front, rear] targets, deg.
export const STOW = 25;
const sigAt = (o, x) => (x > o.a && x < o.b ? o.sigma : 0);
// under the rear flipper: once the rear axle is over the obstacle, the flight behind it is the obstacle line
const sigRear = (o, rx) => (rx > o.a && rx < o.b + 0.1 ? o.sigma : 0);
export function flipperAuto(s, o, pol, dir, mem) {
  const beta = Math.asin((P.rRoot - P.rTip) / P.flipL) / D2R; // the flipper underside rises by beta toward its tip
  const fx = bodyToWorld(s, AXLE_F)[0];
  const rx = bodyToWorld(s, AXLE_R)[0];
  const th = s.th;
  let f;
  let r;
  if (dir > 0) {
    // hooking angle: the tip pulley's underside 30 mm above the first edge (the edge height comes from the sensors)
    const need = Math.asin(Math.min(1, Math.max(-1, (o.h1 + 0.03 - P.rMain + P.rTip) / P.flipL))) / D2R;
    const up = Math.min(70, Math.max(15, need)) + pol.upOff;
    // once a front flipper presses on the first edge (felt as motor current), stop hooking and lever the front up;
    // back on the approach, start over
    if (fx < o.a - P.flipL - 0.35) mem.hooked = false;
    if (!mem.hooked && s.cs.some((c) => c.part === 'ff' && c.nose && c.x <= o.a + 0.01)) mem.hooked = true;
    if (fx < o.a - P.flipL - 0.35) f = STOW;
    else if (fx < o.a + 0.02 && !mem.hooked) f = up; // reach up and hook the first edge
    else if (fx < o.b - 0.15) f = sigAt(o, fx + 0.2) - th - beta; // lie along the obstacle line
    else if (fx < o.b + 0.45) f = pol.catch; // over the top: reach down to catch the nose-over
    else f = STOW;
    if (rx < o.a - 0.4) r = STOW;
    else if (rx < o.b + 0.05 || th > 4) r = th - sigRear(o, rx) - beta - pol.push; // lie along what is behind, pressing
    else r = STOW;
  } else {
    if (rx > o.b + 0.25 && th < 4) r = STOW;
    // backing over the top: reach down to the flight behind, further the flatter the body still is, so the hull is
    // lowered onto the stair line instead of dropping onto it
    else if (th < o.sigma - 2 && rx > o.a) r = th - o.sigma - beta - pol.k * (o.sigma - th);
    else if (rx > o.a - 0.05) r = th - sigRear(o, rx) - beta;
    else r = th < 3 ? STOW : th - beta;
    if (fx > o.b + 0.3 && th < 4 && rx > o.b + 0.25) f = STOW;
    else if (fx > o.a + 0.25) f = sigAt(o, fx - 0.1) - th - beta;
    else f = 30; // lift off the first edge at the bottom
  }
  return [f, r];
}

// ------------------------------------------------------------ the vehicles on the page
// concept: the proportions of the reference render. sweep: the recommendation of sweep/RESULTS.md for a ~1.5 m
// vehicle. pol: each one's best controller numbers for the page's staircase, from the sweep's grid search.
export const DESIGNS = {
  concept: {name: '原始概念', note: '臂 340 · 軸距 620', over: {}, pol: {upOff: 0, catch: -70, push: 15, k: 1.5}},
  sweep: {name: '掃描建議', note: '臂 440 · 軸距 500', over: {flipL: 0.44, axle: 0.5, com: [0.04, 0.03]}, pol: {upOff: 10, catch: -30, push: 15, k: 0.5}},
};
export let DESIGN = DESIGNS.concept;
export function useDesign(id) {
  DESIGN = DESIGNS[id];
  configure(DESIGN.over);
}

// ------------------------------------------------------------ the simulation step
export function createSim(X = -1.6) {
  const s = {X, th: 0, h: P.rMain, phF: 25, phR: 25, v: 0, odo: 0, dir: 1, stall: null, estop: false, t: 0, mem: {}, fA: STOW, rA: STOW};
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
  let [fA, rA] = flipperAuto(s, STAIRS.feat, DESIGN.pol, s.dir, s.mem);
  // AUTO moves the flippers as part of a traverse. Parked (no drive asked, tracks at rest) it holds them: its angles
  // assume the vehicle keeps moving, and held still at the top edge the deep rear reach would lift the tail
  if (!inp.drive && s.v === 0) [fA, rA] = [s.phF, s.phR];
  s.fA = fA;
  s.rA = rA;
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
  // traction: when every contact is on a smooth slope steeper than the traction coefficient allows (tan > muTrack),
  // the belts slip, up or down. A part still on level ground or hooked on a stair nose keeps the vehicle driving.
  const slipping = cs.length > 0 && cs.every((c) => Math.abs(STAIRS.treads[c.tread].k || 0) > P.muTrack);
  if (s.v !== 0 && !s.stall && slipping) {
    s.stall = {part: 'main', why: 'slip'};
    X1 = s.X;
    pose = settle(comps, X1, s.th, maxRot);
    cs = contactsOf(pose);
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
// support: the contacts that count as holding the vehicle up. A flipper pressing on a step can sit up to one tipping
// step (0.1 deg, ~1.6 mm at its tip) above it while carrying load, more than contactsOf's 1.5 mm default, so the
// support set uses 4 mm. Readouts never feed back into step(), so this changes what the panels show, not the motion.
export const SUPPORT_TOL = 0.004;
export function readouts(s, support = contactsOf(s.pose, SUPPORT_TOL)) {
  const g = 9.81;
  const com = bodyToWorld(s, P.com);
  const sup = support.length ? support : [{x: com[0], y: 0}];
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
