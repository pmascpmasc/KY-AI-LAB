// Reads sweep/results/*.json and prints the comparison. All scoring is plain arithmetic, stated here:
//   capability = 0.5 * steepest stairs passed (normalised over the designs shown) + 0.5 * highest single step
//   safety     = 0.5 * smallest rear tip-over margin on the flights + 0.5 * (15 deg - worst free tip at the edges)
//   compact    = 1 - extended length (normalised)
//   score      = 0.4 capability + 0.4 safety + 0.2 compact, among designs that pass the reference stairs 170/280
// "Passed" means up and back down, safely, with the best flipper policy found for that design.
import {readFileSync, existsSync} from 'node:fs';

const load = (n) => (existsSync(new URL(`./results/${n}.json`, import.meta.url)) ? JSON.parse(readFileSync(new URL(`./results/${n}.json`, import.meta.url))) : []);
export function metrics(r) {
  const passed = r.stairs.filter((s) => s.ok);
  let stairMax = 0;
  for (const s of r.stairs) {
    if (!s.ok) break;
    stairMax = s.deg;
  }
  const ref = r.stairs.find((s) => s.rise === 0.17 && s.run === 0.28);
  const backs = passed.flatMap((s) => [s.up.minBack, s.dn.minBack]).filter((v) => v !== null);
  const tips = passed.flatMap((s) => [s.up.freeTip, s.dn.freeTip]);
  return {
    d: r.design,
    refOk: !!ref?.ok,
    stairMax,
    stepMax: r.stepMax,
    minBack: backs.length ? Math.min(...backs) : null,
    worstTip: tips.length ? Math.max(...tips) : null,
    torque: ref?.ok ? Math.max(ref.up.torque, ref.dn.torque) : null,
    length: r.length,
    pol: ref?.ok ? ref.up.pol : null,
  };
}
export function score(ms, w = [0.4, 0.4, 0.2]) {
  const ok = ms.filter((m) => m.refOk);
  const nrm = (k, f = (m) => m[k]) => {
    const v = ok.map(f);
    const lo = Math.min(...v);
    const hi = Math.max(...v);
    return (m) => (hi > lo ? (f(m) - lo) / (hi - lo) : 1);
  };
  const nS = nrm('stairMax');
  const nH = nrm('stepMax');
  const nB = nrm('minBack');
  const nT = nrm('tip', (m) => 15 - m.worstTip);
  const nL = nrm('length');
  for (const m of ok) {
    m.cap = 0.5 * nS(m) + 0.5 * nH(m);
    m.safe = 0.5 * nB(m) + 0.5 * nT(m);
    m.compact = 1 - nL(m);
    m.score = w[0] * m.cap + w[1] * m.safe + w[2] * m.compact;
  }
  return ok.sort((a, b) => b.score - a.score);
}
const label = (d) => Object.entries(d).map(([k, v]) => `${k}=${Array.isArray(v) ? v.map((x) => x * 1000).join('/') : Math.round(v * 1000)}`).join(' ') || 'baseline';
export function table(ms) {
  const head = '| design | ref stairs | steepest stairs | highest step | min rear margin | worst free tip | length | score |\n|---|---|---|---|---|---|---|---|';
  const rows = ms.map((m) => `| ${label(m.d)} | ${m.refOk ? 'pass' : 'FAIL'} | ${m.stairMax}° | ${m.stepMax} mm | ${m.minBack ?? '–'}° | ${m.worstTip ?? '–'}° | ${Math.round(m.length * 1000)} mm | ${m.score !== undefined ? m.score.toFixed(3) : '–'} |`);
  return [head, ...rows].join('\n');
}

// one row per distinct vehicle across all stages (the same vehicle can appear in several)
const DEF = {flipL: 0.34, axle: 0.62, rMain: 0.105, com: [0.01, 0.07]};
const key = (d) => JSON.stringify({...DEF, ...d, muTrack: undefined});
export function all() {
  const seen = new Map();
  for (const st of ['oat', 'grid', 'refine', 'refine2']) for (const r of load(st)) if (!seen.has(key(r.design))) seen.set(key(r.design), r);
  return [...seen.values()].map(metrics);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const stage = process.argv[2] || 'oat';
  if (stage === 'weights') {
    for (const w of [[0.4, 0.4, 0.2], [0.6, 0.2, 0.2], [0.2, 0.6, 0.2], [0.5, 0.5, 0], [0.3, 0.3, 0.4]]) {
      const top = score(all(), w).slice(0, 3);
      console.log(`weights cap/safe/compact ${w.join('/')}: ${top.map((m) => `${label(m.d)} (${m.score.toFixed(3)})`).join('  >  ')}`);
    }
    process.exit(0);
  }
  const ms = stage === 'all' ? all() : load(stage).map(metrics);
  const ranked = score(ms);
  const failed = ms.filter((m) => !m.refOk);
  console.log(table([...ranked, ...failed]));
}
