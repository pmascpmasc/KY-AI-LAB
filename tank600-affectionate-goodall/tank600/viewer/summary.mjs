// 預先算出三台車（TANK600 原機、TANK600-RD、TANK600-RE）在沙崙賽道七關的判定，給展示頁的「三台車總表」用。
// R 車的模擬每台要跑幾秒，不適合在網頁載入時算，所以先算好存成 JSON；設定與展示頁逐車測試時相同。
// node viewer/summary.mjs  ->  ../out/course_summary.json
import { readFileSync, writeFileSync } from 'node:fs';
import { buildRoute, height } from './src/course.js';
import { createSim } from './src/sim.js';
import { R_SIM_OPTS } from './src/r_opts.js';

const json = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url)));
const std = json('../out/parts.json');
const CUT_H = 150;                                   // 行走狀態：刀盤升到最高
const cars = [
  { id: 'std', name: 'TANK600 原機', P: std.sim, opts: {} },
  { id: 'RD', name: 'RD 柴油款', P: json('../../tank600r/out/sim_D.json'), opts: R_SIM_OPTS },
  { id: 'RE', name: 'RE 電動款', P: json('../../tank600r/out/sim_E.json'), opts: R_SIM_OPTS },
];
const route = buildRoute();
const out = { cutH: CUT_H, cars: [] };
for (const c of cars) {
  const sim = createSim(c.P, route, height, { cutH: CUT_H, cutModel: c.P.cut_h_model ?? std.spec.cut_h_model, ...c.opts });
  sim.st.run = true;
  for (let i = 0; i < 3e6 && !sim.st.done; i++) sim.step(1 / 60);
  if (!sim.st.done) throw new Error(`${c.name} 沒有跑完`);
  const stations = sim.st.res.map((r) => ({ n: r.n, name: r.name, status: r.status, why: [...r.fails, ...r.warns].join('；') }));
  out.cars.push({ id: c.id, name: c.name, stations });
  console.log(c.name.padEnd(12, '　'), stations.map((s) => s.status).join(' '));
}
writeFileSync(new URL('../out/course_summary.json', import.meta.url), JSON.stringify(out, null, 1));
