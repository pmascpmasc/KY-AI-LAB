// 預先讓六台車（TANK600 原機、RD、RE、KY ROVER-01 兩個版本、M4 車行姿態）各跑一趟沙崙賽道，把七關判定存起來，給展示頁的「五台車總表」用。
// 用的是和展示頁同一套動力學模擬（src/dyn.js）、同樣的參數與固定步長。
// node viewer/summary.mjs  ->  ../out/course_summary.json
import { writeFileSync } from 'node:fs';
import { buildRoute } from './src/course.js';
import { createDyn } from './src/dyn.js';
import { FLEET } from './fleet.mjs';

const CUT_H = 150;                                   // 行走狀態：刀盤升到最高
const DEG = Math.PI / 180;
const route = buildRoute();
const out = { cutH: CUT_H, cars: [] };
for (const c of FLEET) {
  const sim = createDyn(c.P, c.def, c.drive, route, { cutH: CUT_H });
  sim.st.run = true;
  for (let i = 0; i < 2e5 && !sim.st.done; i++) sim.step(0.004);
  if (!sim.st.done) throw new Error(`${c.name} 沒有跑完`);
  const stations = sim.st.res.map((r) => ({ n: r.n, name: r.name, status: r.status, why: [...r.fails, ...r.warns].join('；'),
    maxPitch: +(r.maxPitch / DEG).toFixed(1), maxRoll: +(r.maxRoll / DEG).toFixed(1), maxSlip: +r.maxSlip.toFixed(2), maxTorque: +(r.maxF * c.drive.rDrive).toFixed(0), time: +(r.tOut - r.tIn).toFixed(0) }));
  out.cars.push({ id: c.id, name: c.short, full: c.name, time: +sim.st.t.toFixed(0), energyWh: +(sim.st.energy / 3600).toFixed(1), stations });
  console.log(c.name.padEnd(12, '　'), stations.map((s) => s.status).join(' '), `${sim.st.t.toFixed(0)} s`);
}
writeFileSync(new URL('../out/course_summary.json', import.meta.url), JSON.stringify(out, null, 1));
