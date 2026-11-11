// 無頭檢查：兩個設計各建一次模型、跑完整條賽道，列出零件數、估計質量與每關結果。
import { buildRover, DESIGNS, LAYERS } from './src/parts.js';
import { buildRoute, H } from './src/course.js';
import { createSim } from './src/sim.js';

const deg = r => (r * 180 / Math.PI).toFixed(1);
let bad = 0;
for (const key of Object.keys(DESIGNS)) {
  const rv = buildRover(key), route = buildRoute();
  const cg = { x: rv.cg.x / 1000, y: rv.cg.y / 1000 };
  console.log(`\n== ${key}：${rv.parts.length} 件，估計 ${rv.mass.toFixed(1)} kg，重心 x ${rv.cg.x.toFixed(0)} / y ${rv.cg.y.toFixed(0)} / z ${rv.cg.z.toFixed(0)} mm；路線 ${route.total.toFixed(1)} m`);
  console.log(LAYERS.map((l, i) => `${l} ${rv.parts.filter(p => p.L === i).length}`).join('｜'));
  const sim = createSim(rv.design, route, cg, rv.mass), st = sim.st;
  st.run = true; let stuckT = 0, lastS = 0, minClear = 1;
  for (let i = 0; i < 120 * 3600 && !st.done; i++) {
    sim.step(1 / 120);
    if (i % 120 === 0) { if (st.s - lastS < 0.01) stuckT++; else stuckT = 0; lastS = st.s; if (stuckT > 20) { console.log('卡住於 s =', st.s.toFixed(2)); bad++; break; } }
    if (!Number.isFinite(st.h + st.pitch)) { console.log('數值發散'); bad++; break; }
  }
  for (const g of st.res) console.log(`${g.n} ${g.name}: ${g.status} ${(g.tOut - g.tIn).toFixed(0)} s 最大俯仰 ${deg(g.maxPitch)}° 側傾 ${deg(g.maxRoll)}° ${g.belly ? '車腹觸地' : ''}`);
  console.log(`完成 ${st.done}，用時 ${st.t.toFixed(0)} s，全程最大俯仰 ${deg(st.maxPitch)}°、側傾 ${deg(st.maxRoll)}°`);
  if (!st.done || st.res.some(g => g.status !== '通過') || st.maxPitch > 1.0) bad++;
}
process.exit(bad ? 1 : 0);
