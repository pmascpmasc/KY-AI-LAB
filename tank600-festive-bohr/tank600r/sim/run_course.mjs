// 讓 TANK600-R（柴油款 D、電動款 E）跑沙崙越野賽道七關。
// node tank600r/sim/run_course.mjs [sim 參數 JSON ...]   預設讀 out/sim_D.json、out/sim_E.json
// 賽道與準靜態求解器共用 tank600/viewer/src 的 course.js、sim.js。
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { buildRoute, height } from '../../tank600/viewer/src/course.js';
import { createSim } from '../../tank600/viewer/src/sim.js';

const DEG = Math.PI / 180;
const route = buildRoute();
// 樓梯：橡膠履齒卡在階緣，牽引靠嚙合而不是平面摩擦，等效係數取 0.9（假設）
const MU = { 3: [0.9, '階緣（履齒嚙合）'] };
const files = process.argv.slice(2).length ? process.argv.slice(2)
  : ['D', 'E'].map((v) => new URL(`../out/sim_${v}.json`, import.meta.url).pathname).filter(existsSync);
let bad = 0;
const report = {};
for (const f of files) {
  const P = JSON.parse(readFileSync(f));
  const sim = createSim(P, route, height, { cutH: P.cut_h_travel ?? 150, cutModel: P.cut_h_model ?? 80, mu: MU, cfg: { vObstacle: 0.25 } });
  sim.st.run = true;
  for (let i = 0; i < 3e6 && !sim.st.done; i++) sim.step(1 / 60);
  const L = sim.limits;
  console.log(`\n${P.name}  質量 ${P.mass_kg} kg  重心 x=${(L.cg.x * 1000).toFixed(0)} z=${(L.cg.z * 1000).toFixed(0)} mm  可攀越 ${(L.stepMax * 100).toFixed(0)} cm  翻覆角 後 ${(L.tipBack / DEG).toFixed(0)}° 前 ${(L.tipFwd / DEG).toFixed(0)}° 側 ${(L.tipSide / DEG).toFixed(0)}°  車腹離地 ${(L.clearance * 1000).toFixed(0)} mm  用時 ${sim.st.t.toFixed(0)} s`);
  for (const r of sim.st.res) {
    console.log(`  ${r.n} ${r.name.padEnd(8, '　')} ${r.status.padEnd(3, '　')} 俯仰 ${(r.maxPitch / DEG).toFixed(1).padStart(5)}° 側傾 ${(r.maxRoll / DEG).toFixed(1).padStart(5)}° μ需求 ${r.maxMu.toFixed(2)}／${r.mu}  ${[...r.fails, ...r.warns].join('；')}`);
    if (r.status === '不通過') bad++;
  }
  report[P.variant || f] = { name: P.name, limits: { stepMax: L.stepMax, tipBack: L.tipBack / DEG, tipFwd: L.tipFwd / DEG, tipSide: L.tipSide / DEG, clearance: L.clearance, cg: L.cg },
    time: sim.st.t, stations: sim.st.res.map((r) => ({ n: r.n, name: r.name, status: r.status, maxPitch: r.maxPitch / DEG, maxRoll: r.maxRoll / DEG, maxMu: r.maxMu, mu: r.mu, notes: [...r.fails, ...r.warns] })) };
}
if (!process.argv.slice(2).length && files.length) writeFileSync(new URL('../out/course_result.json', import.meta.url), JSON.stringify(report, null, 1));
console.log(bad ? `\n有 ${bad} 關不通過` : '\n兩款七關皆無「不通過」');
process.exit(bad ? 1 : 0);
