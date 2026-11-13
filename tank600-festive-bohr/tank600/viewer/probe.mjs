// 單關測試：node probe.mjs <關卡編號> [車款...]
import { buildRoute } from './src/course.js';
import { createDyn } from './src/dyn.js';
import { FLEET } from './fleet.mjs';
const [n, ...ids] = process.argv.slice(2);
const route = buildRoute();
const stn = route.stations[+n - 1];
for (const c of FLEET.filter((c) => !ids.length || ids.includes(c.id))) {
  const sim = createDyn(c.P, c.def, c.drive, route, { cutH: 150, startS: stn.a - 2.5 });
  sim.st.run = true;
  let i = 0;
  for (; i < 6e4 && !sim.st.done && ['未到', '測試中'].includes(sim.st.res[+n - 1].status); i++) sim.step(0.004);
  const r = sim.st.res[+n - 1];
  console.log(c.id.padEnd(4), r.status, `俯仰 ${(r.maxPitch * 57.3).toFixed(1)}° 側傾 ${(r.maxRoll * 57.3).toFixed(1)}° 打滑 ${(r.maxSlip * 100).toFixed(0)}% 用時 ${(r.tOut - r.tIn).toFixed(0)} s`, [...r.fails, ...r.warns].join('；'));
}
