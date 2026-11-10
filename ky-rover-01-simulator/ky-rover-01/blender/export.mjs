// Exports what Blender needs from the page's own model: for each design, its parameters and the full AUTO run on the
// page's staircase (wait, climb, wait, back down, wait) sampled at 24 fps. Blender only replays these poses; it does
// no physics of its own, so the .blend animation and the web page cannot disagree.
//   node blender/export.mjs        -> blender/data/<design>.json
import {writeFileSync} from 'node:fs';
import {DESIGNS, P, STAIRS, createSim, step, useDesign} from '../src/kin.js';

const DT = 1 / 120;
const FPS = 24;
const r5 = (v) => Math.round(v * 1e5) / 1e5;

for (const id in DESIGNS) {
  useDesign(id);
  const s = createSim(P.xMin + 0.3);
  const frames = [];
  const marks = {};
  let n = 0;
  let stalls = 0;
  const run = (inp, until, tMax) => {
    for (let t = 0; t < tMax && !until(); t += DT) {
      step(s, inp, DT);
      if (s.stall) stalls++;
      if (n++ % (1 / DT / FPS) === 0) frames.push([s.X, s.h, s.th, s.phF, s.phR, s.odo].map(r5));
    }
  };
  const auto = {speed: 1, auto: true};
  run({...auto, drive: 0}, () => false, 1);
  marks.climb = frames.length;
  run({...auto, drive: 1}, () => s.atEnd, 60);
  marks.top = frames.length;
  run({...auto, drive: 0}, () => false, 1.5);
  marks.descent = frames.length;
  s.atEnd = false;
  run({...auto, drive: -1}, () => s.atEnd, 60);
  marks.floor = frames.length;
  run({...auto, drive: 0}, () => false, 1);
  const out = {
    design: id,
    name: DESIGNS[id].name,
    note: DESIGNS[id].note,
    P: JSON.parse(JSON.stringify(P)),
    stairs: {rise: P.rise, run: P.run, steps: P.steps, treads: STAIRS.treads.slice(1).map((t) => ({x0: r5(t.x0), y: r5(t.y)}))},
    fps: FPS,
    columns: ['X', 'h', 'pitch_deg', 'front_flipper_deg', 'rear_flipper_deg', 'belt_odometer_m'],
    marks,
    frames,
  };
  writeFileSync(new URL(`./data/${id}.json`, import.meta.url), JSON.stringify(out));
  console.log(`${id}: ${frames.length} frames (${(frames.length / FPS).toFixed(1)} s), climb ${marks.climb}..${marks.top}, descent ${marks.descent}..${marks.floor}, stalled steps ${stalls}, end X ${s.X.toFixed(2)} pitch ${s.th.toFixed(1)}`);
}
