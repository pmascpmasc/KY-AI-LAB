// Checks the stair-climbing model against what the vehicle is for, not just that it runs, for every vehicle the
// page offers (DESIGNS):
//  1. on flat floor it sits level on its tracks (pitch 0, axle height = outer track radius);
//  2. with AUTO flippers it climbs all 6 steps to the landing and backs down again, never stalling, never tipping
//     backwards down the flight, never sinking into the stairs. Crossing the top edge the hull must rotate onto the
//     stair line; the flippers have to catch it, so no free tip (COM outside the support) may exceed 15 deg; and on
//     the flight itself (both axles over the steps) the rear tip-over margin stays above 5 deg;
//  3. the solver lays the hull along the stair line: mid-flight, with both flippers aligned to the track underside,
//     the pitch settles at atan(rise/run) (AUTO may hold it lower on purpose: its rear flippers press while climbing);
//  4. with the flippers folded up out of the way, the bare tracks cannot climb the first 170 mm riser (so the flippers
//     are what make it a stair-climber);
//  5. parked under AUTO while backing over the top edge (where the rear flipper reaches deepest), the hull stays put:
//     its pitch moves less than 5 deg in 4 s.
import {DESIGNS, P, SLOPE, STAIRS, createSim, step, readouts, groundAt, outlines, useDesign} from './src/kin.js';

const dt = 1 / 120;
let fails = 0;
const ok = (cond, msg) => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${msg}`);
  if (!cond) fails++;
};

// worst penetration of any posed part below the terrain (sampled along each hull edge)
function sink(s) {
  let worst = 0;
  for (const o of outlines(s)) {
    const q = o.pts;
    for (let i = 0; i < q.length; i++) {
      const a = q[i];
      const b = q[(i + 1) % q.length];
      for (let u = 0; u <= 1; u += 0.05) {
        const x = a[0] + (b[0] - a[0]) * u;
        const y = a[1] + (b[1] - a[1]) * u;
        worst = Math.max(worst, groundAt(x) - y);
      }
    }
  }
  return worst;
}

function drive(s, inp, until, tMax) {
  const log = {stalls: 0, minBack: 99, minFwd: 99, freeTip: 0, tip0: null, maxSink: 0, maxRate: 0, minPitch: 99, maxPitch: -99, midPitch: []};
  let th = s.th;
  for (let t = 0; t < tMax && !until(s); t += dt) {
    step(s, inp, dt);
    const r = readouts(s);
    if (s.stall) log.stalls++;
    const tipping = r.margin < 0;
    if (tipping && log.tip0 === null) log.tip0 = th;
    if (!tipping && log.tip0 !== null) log.tip0 = null;
    if (tipping) log.freeTip = Math.max(log.freeTip, Math.abs(s.th - log.tip0));
    log.minFwd = Math.min(log.minFwd, r.fwd);
    log.maxSink = Math.max(log.maxSink, sink(s));
    log.maxRate = Math.max(log.maxRate, Math.abs(s.th - th) / dt);
    log.minPitch = Math.min(log.minPitch, s.th);
    log.maxPitch = Math.max(log.maxPitch, s.th);
    th = s.th;
    const back = s.X - (P.axle / 2) * Math.cos((s.th * Math.PI) / 180);
    if (back > 0.45 && s.X < 1.0) {
      log.midPitch.push(s.th);
      log.minBack = Math.min(log.minBack, r.back);
    }
  }
  return log;
}

for (const id in DESIGNS) {
useDesign(id);
console.log(`\n== ${DESIGNS[id].name} (${DESIGNS[id].note})`);
// 1. flat
{
  const s = createSim(-1.6);
  ok(Math.abs(s.th) < 0.05 && Math.abs(s.h - P.rMain) < 0.001, `flat floor: pitch ${s.th.toFixed(2)} deg, axle height ${(s.h * 1000).toFixed(1)} mm (track radius ${P.rMain * 1000} mm)`);
}

// 2 + 3. AUTO up and back down
{
  const s = createSim(-1.6);
  const t0 = performance.now();
  const up = drive(s, {drive: 1, speed: 1, auto: true}, (s) => s.atEnd, 40);
  const ms = performance.now() - t0;
  const topY = STAIRS.height;
  ok(s.X >= P.xMax - 1e-6 && Math.abs(s.h - (topY + P.rMain)) < 0.003 && Math.abs(s.th) < 0.5, `AUTO climb reaches the landing: X ${s.X.toFixed(2)} m, axle ${(s.h * 1000).toFixed(0)} mm (landing ${topY * 1000} mm + track), pitch ${s.th.toFixed(1)} deg`);
  ok(up.stalls === 0, `AUTO climb never stalls (stalled steps: ${up.stalls})`);
  ok(up.minBack > 5, `AUTO climb: on the flight the rear tip-over margin stays > 5 deg (min ${up.minBack.toFixed(1)} deg)`);
  ok(up.freeTip <= 15, `AUTO climb: flippers catch every edge crossing, free tip <= 15 deg (worst ${up.freeTip.toFixed(1)} deg)`);
  ok(up.maxSink < 0.002, `AUTO climb never sinks into the stairs (worst ${(up.maxSink * 1000).toFixed(2)} mm)`);
  const mid = up.midPitch.reduce((a, b) => a + b, 0) / Math.max(1, up.midPitch.length);
  console.log(`      climb: mean pitch on the flight ${mid.toFixed(1)} deg (stair slope ${SLOPE.toFixed(1)}); pitch ${up.minPitch.toFixed(1)}..${up.maxPitch.toFixed(1)} deg, fastest tip ${up.maxRate.toFixed(0)} deg/s, sim cost ${(ms / (s.t / dt)).toFixed(3)} ms/step`);
  s.atEnd = false;
  const dn = drive(s, {drive: -1, speed: 1, auto: true}, (s) => s.atEnd, 40);
  ok(s.X <= P.xMin + 1e-6 && Math.abs(s.th) < 0.5 && Math.abs(s.h - P.rMain) < 0.003, `AUTO reverse descent returns to the floor: X ${s.X.toFixed(2)} m, pitch ${s.th.toFixed(1)} deg`);
  ok(dn.stalls === 0, `AUTO descent never stalls (stalled steps: ${dn.stalls})`);
  ok(dn.minBack > 5, `AUTO descent: on the flight the rear tip-over margin stays > 5 deg (min ${dn.minBack.toFixed(1)} deg)`);
  ok(dn.freeTip <= 15, `AUTO descent: flippers catch every edge crossing, free tip <= 15 deg (worst ${dn.freeTip.toFixed(1)} deg)`);
  ok(dn.maxSink < 0.002, `AUTO descent never sinks into the stairs (worst ${(dn.maxSink * 1000).toFixed(2)} mm)`);
  console.log(`      descent: pitch ${dn.minPitch.toFixed(1)}..${dn.maxPitch.toFixed(1)} deg, fastest tip ${dn.maxRate.toFixed(0)} deg/s`);
}

// 3. the hull lies along the stair line: climb to mid-flight under AUTO, stop, align both flippers with the track
// underside and let it settle
{
  const s = createSim(-1.6);
  drive(s, {drive: 1, speed: 1, auto: true}, (s) => s.X > 0.62, 30);
  const beta = (Math.asin((P.rRoot - P.rTip) / P.flipL) * 180) / Math.PI;
  drive(s, {drive: 0, speed: 1, auto: false, fCmd: -beta, rCmd: -beta}, () => false, 3);
  ok(Math.abs(s.th - SLOPE) < 1, `flippers aligned mid-flight, the hull settles on the stair line: pitch ${s.th.toFixed(2)} deg vs slope ${SLOPE.toFixed(2)} deg`);
}

// 4. folded flippers: the bare tracks cannot climb a 170 mm riser
{
  const s = createSim(-1.6);
  drive(s, {drive: 1, speed: 1, auto: false, fCmd: 70, rCmd: 70}, (s) => s.X > 0.2, 15);
  ok(s.X < 0 && s.stall, `flippers folded (+70 deg): bare tracks stuck at the first riser (X ${s.X.toFixed(3)} m, stall: ${s.stall ? s.stall.part + '/' + s.stall.why : 'none'})`);
}

// 5. parked at the top edge on the way down
{
  let worst = 0;
  for (const stopX of [1.85, 1.75, 1.7, 1.62]) {
    const s = createSim(P.xMax);
    drive(s, {drive: -1, speed: 1, auto: true}, (s) => s.X <= stopX, 30);
    const th0 = s.th;
    const log = drive(s, {drive: 0, speed: 1, auto: true}, () => false, 4);
    worst = Math.max(worst, th0 - log.minPitch, log.maxPitch - th0);
  }
  ok(worst < 5, `parked under AUTO at the top edge on the way down, the hull stays put (largest pitch change in 4 s: ${worst.toFixed(1)} deg)`);
}
}

console.log(fails ? `\n${fails} check(s) failed` : '\nall checks passed');
process.exit(fails ? 1 : 0);
