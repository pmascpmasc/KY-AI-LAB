// 由準靜態模擬取出兩個越障瞬間的車體姿態（給 Blender 算圖用）：電動款在樓梯上、汽油款跨 20 cm 橫桿。
import { readFileSync } from 'node:fs';
import { buildRoute, height, W, ST } from '../../tank600/viewer/src/course.js';
import { createSim } from '../../tank600/viewer/src/sim.js';

const route = buildRoute();
function poseAt(variant, s) {
  const P = JSON.parse(readFileSync(new URL(`../out/sim_${variant}.json`, import.meta.url)));
  const sim = createSim(P, route, height, { cutH: P.cut_h_travel, cutModel: P.cut_h_model, cfg: { vObstacle: 0.25 } });
  sim.st.run = true;
  for (let i = 0; i < 3e6 && sim.st.s < s && !sim.st.done; i++) sim.step(1 / 60);
  const { x, z, h, pitch, roll, dx, dz } = sim.st;
  return { x, z, h, pitch, roll, dx, dz };
}
// 路線距離 = x - 0.6；樓梯中段、最高的橫桿（x = 22）正壓在車身中段
console.log(JSON.stringify({ E_stairs: poseAt('E', W.stairs.x0 + 2.5 * ST.tread - 0.6), D_hurdle: poseAt('D', 22.05 - 0.6) }));
