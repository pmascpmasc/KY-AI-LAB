// One design, one obstacle, one flipper policy -> did it get over, and how safely. Then a whole design evaluated
// over a set of stairs and single steps, each with the best policy from a small grid.
//
// The flipper controller here is generic on purpose: the page's AUTO schedule is hand-tuned to one staircase and one
// vehicle, so comparing designs with it would only measure that tuning. This one reads where the vehicle is relative
// to the obstacle's first edge (a, height h1) and top edge (b) and works its angles out from the vehicle's own
// geometry, with three free numbers per climb (upOff, catch, push) and one per descent (k) that the grid search picks
// per design.
import {P, AXLE_F, AXLE_R, bodyToWorld, configure, contactsOf, createSim, readouts, setTerrain, stairsTreads, step} from '../src/kin.js';

const D2R = Math.PI / 180;
export const DT = Number(process.env.SWEEP_DT) || 1 / 60; // s; 1/60 checked against 1/120 on the baseline
const STOW = 25;
const SPEED = 0.25; // m/s on every obstacle: the page's AUTO stair speed

// ------------------------------------------------------------ obstacles; a, b: first and top edge x; sigma: slope of
// the line through them (deg), the line the tracks lie along while on the obstacle
export const OB = {
  stairs: (rise, run, n = 5) => ({kind: 'stairs', name: `stairs ${rise * 1000}/${run * 1000}`, treads: stairsTreads(rise, run, n), a: 0, b: (n - 1) * run, h1: rise, sigma: Math.atan2(rise, run) / D2R}),
  step: (H) => ({kind: 'step', name: `step ${Math.round(H * 1000)}`, treads: [{x0: -50, x1: 0, y: 0}, {x0: 0, x1: 50, y: H}], a: 0, b: 0, h1: H, sigma: 0}),
  ramp: (deg, len = 1.6) => {
    const k = Math.tan(deg * D2R);
    return {kind: 'ramp', name: `ramp ${deg}`, treads: [{x0: -50, x1: 0, y: 0}, {x0: 0, x1: len, y: 0, k}, {x0: len, x1: 50, y: len * k}], a: 0, b: len, h1: 0, sigma: deg};
  },
};
const sigAt = (o, x) => (x > o.a && x < o.b ? o.sigma : 0);
// under the rear flipper: once the rear axle is over the obstacle, the flight behind it is the obstacle line
const sigRear = (o, rx) => (rx > o.a && rx < o.b + 0.1 ? o.sigma : 0);

// ------------------------------------------------------------ the generic controller: [front, rear] targets in deg
function control(s, o, pol, dir, mem) {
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
    // once a front flipper presses on the first edge (felt as motor current), stop hooking and lever the front up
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

// ------------------------------------------------------------ one trial
// ok: reached the far end and settled level. safe: no free tip (COM outside the support) over 15 deg, and on a
// flight (both axles over the obstacle) a rear tip-over margin above 5 deg.
export function trial(design, o, pol, dir, onFrame) {
  configure(design);
  setTerrain(o.treads);
  const half = P.axle / 2 + P.flipL + P.rTip;
  const x0 = o.a - half - 0.45;
  const x1 = o.b + half + 0.35;
  P.xMin = x0 - 0.05;
  P.xMax = x1;
  const s = createSim(dir > 0 ? x0 : x1);
  const inp = {drive: dir, speed: SPEED / P.vMax, auto: false, fCmd: STOW, rCmd: STOW};
  let stallT = 0;
  let tip0 = null;
  let freeTip = 0;
  let minBack = 99;
  let torque = 0;
  let prevTh = s.th;
  const mem = {};
  const res = (ok, why) => ({ok, why, safe: ok && freeTip <= 15 && minBack > 5, freeTip: +freeTip.toFixed(1), minBack: minBack === 99 ? null : +minBack.toFixed(1), torque: +torque.toFixed(1), t: +s.t.toFixed(1)});
  for (let t = 0; t < 70; t += DT) {
    [inp.fCmd, inp.rCmd] = control(s, o, pol, dir, mem);
    step(s, inp, DT);
    if (s.stall) {
      stallT += DT;
      if (stallT > 1) return res(false, s.stall.why);
    } else stallT = 0;
    const r = readouts(s, contactsOf(s.pose, 0.004));
    if (r.margin < 0) {
      if (tip0 === null) tip0 = prevTh;
      freeTip = Math.max(freeTip, Math.abs(s.th - tip0));
    } else tip0 = null;
    const fx = bodyToWorld(s, AXLE_F)[0];
    const rx = bodyToWorld(s, AXLE_R)[0];
    if (o.b > o.a && rx > o.a + 0.05 && fx < o.b - 0.05) minBack = Math.min(minBack, r.back);
    torque = Math.max(torque, r.torque);
    prevTh = s.th;
    if (onFrame) onFrame(s, r, fx, rx);
    if (s.atEnd) {
      inp.drive = 0;
      for (let k = 0; k < 180; k++) {
        [inp.fCmd, inp.rCmd] = control(s, o, pol, dir, mem);
        step(s, inp, DT);
      }
      return res(Math.abs(s.th) < 1, Math.abs(s.th) < 1 ? '' : 'not level');
    }
  }
  return res(false, 'timeout');
}

// ------------------------------------------------------------ best policy for one obstacle and direction
export const GRID_UP = [];
for (const upOff of [0, 10]) for (const c of [-30, -50, -70]) for (const push of [0, 15, 30]) GRID_UP.push({upOff, catch: c, push});
export const GRID_DN = [0.5, 1, 1.5, 2].map((k) => ({k}));
// first: stop at the first safe success (capability searches); otherwise keep the safest (largest flight margin,
// then smallest free tip)
export function best(design, o, dir, first = false) {
  let top = null;
  for (const pol of dir > 0 ? GRID_UP : GRID_DN) {
    const r = trial(design, o, pol, dir);
    if (!r.safe) continue;
    const key = [r.minBack ?? 99, -r.freeTip];
    if (!top || key[0] > top.key[0] || (key[0] === top.key[0] && key[1] > top.key[1])) top = {...r, pol, key};
    if (first) break;
  }
  if (!top) return {ok: false};
  delete top.key;
  return top;
}

// ------------------------------------------------------------ a whole design
export const STAIR_SET = [[0.15, 0.3], [0.17, 0.28], [0.18, 0.26], [0.19, 0.25], [0.2, 0.24]];
export function evalDesign(design) {
  const stairs = STAIR_SET.map(([rise, run]) => {
    const o = OB.stairs(rise, run);
    const up = best(design, o, 1);
    const dn = up.ok ? best(design, o, -1) : {ok: false};
    return {rise, run, deg: +o.sigma.toFixed(1), up, dn, ok: up.ok && dn.ok};
  });
  // highest single step it gets up safely: every height from 160 mm up in 20 mm steps must pass (no bisection: the
  // pass/fail boundary is not always monotonic)
  let lo = 0.14;
  const tried = {};
  for (let H = 0.16; H < 0.461; H += 0.02) {
    const r = best(design, OB.step(H), 1, true);
    tried[Math.round(H * 1000)] = r.ok;
    if (!r.ok) break;
    lo = H;
  }
  configure(design);
  const length = P.axle + 2 * (P.flipL + P.rTip);
  return {design, length: +length.toFixed(3), stairs, stepMax: Math.round(lo * 1000), stepTried: tried};
}

// ------------------------------------------------------------ steepest ramp (2.5 deg resolution) it gets up and back
// down safely, for each assumed traction coefficient
export function slopeMax(design) {
  const out = {design};
  for (const mu of [0.5, 0.7, 0.9]) {
    const d = {...design, muTrack: mu};
    let lo = 10;
    let hi = 50;
    while (hi - lo > 2.5 + 1e-9) {
      const mid = lo + Math.max(2.5, Math.floor((hi - lo) / 5) * 2.5);
      const o = OB.ramp(mid);
      const ok = best(d, o, 1, true).ok && best(d, o, -1, true).ok;
      if (ok) lo = mid;
      else hi = mid;
    }
    out[`mu${mu}`] = lo;
  }
  return out;
}
