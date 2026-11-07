// Evaluates a stage of designs in parallel (one worker per core) and writes sweep/results/<stage>.json.
//   node sweep/run.mjs oat                         one parameter at a time around the page's design
//   node sweep/run.mjs grid '{"com":[..],"rMain":..}'   flipper length x axle base, the rest fixed as given
//   node sweep/run.mjs refine '[{design}, ...]'    the full evaluation for a hand-picked list
//   node sweep/run.mjs slopes '[{design}, ...]'    steepest ramp up and down, for three traction coefficients
import {Worker, isMainThread, parentPort} from 'node:worker_threads';
import {availableParallelism} from 'node:os';
import {mkdirSync, writeFileSync} from 'node:fs';
import {evalDesign, slopeMax} from './trial.mjs';

if (!isMainThread) {
  parentPort.on('message', ({kind, design}) => parentPort.postMessage(kind === 'slopes' ? slopeMax(design) : evalDesign(design)));
} else {
  const [stage, arg] = process.argv.slice(2);
  let designs;
  if (stage === 'oat') {
    designs = [{}];
    for (const flipL of [0.24, 0.29, 0.39, 0.44]) designs.push({flipL});
    for (const axle of [0.5, 0.56, 0.68, 0.74]) designs.push({axle});
    for (const com of [[-0.05, 0.07], [0.07, 0.07], [0.01, 0.03], [0.01, 0.11]]) designs.push({com});
    for (const rMain of [0.085, 0.125]) designs.push({rMain});
  } else if (stage === 'grid') {
    const fixed = JSON.parse(arg || '{}');
    designs = [];
    for (const flipL of [0.24, 0.29, 0.34, 0.39, 0.44]) for (const axle of [0.5, 0.56, 0.62, 0.68, 0.74]) designs.push({...fixed, flipL, axle});
  } else if (stage.startsWith('refine') || stage === 'slopes') designs = JSON.parse(arg);
  else throw new Error('stage: oat | grid | refine | slopes');

  const t0 = Date.now();
  const out = new Array(designs.length);
  let next = 0;
  let done = 0;
  const n = Math.min(availableParallelism(), designs.length);
  await new Promise((resolve) => {
    for (let w = 0; w < n; w++) {
      const worker = new Worker(new URL(import.meta.url));
      let at = -1;
      const feed = () => {
        if (next >= designs.length) return worker.terminate();
        at = next++;
        worker.postMessage({kind: stage, design: designs[at]});
      };
      worker.on('message', (r) => {
        out[at] = r;
        done++;
        console.log(`[${done}/${designs.length}] ${JSON.stringify(designs[at])}  ${((Date.now() - t0) / 1000).toFixed(0)} s`);
        if (done === designs.length) resolve();
        feed();
      });
      worker.on('error', (e) => {
        console.error('worker error', e);
        process.exit(1);
      });
      feed();
    }
  });
  mkdirSync(new URL('./results/', import.meta.url), {recursive: true});
  writeFileSync(new URL(`./results/${stage}.json`, import.meta.url), JSON.stringify(out, null, 1));
  console.log(`wrote sweep/results/${stage}.json in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
}
