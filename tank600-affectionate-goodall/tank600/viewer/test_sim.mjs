// 不開瀏覽器直接跑完整條沙崙賽道，印出七關結果，並檢查模擬本身是否可信。
// node viewer/test_sim.mjs [割草高度 mm，預設 150]
import { readFileSync } from 'node:fs';
import { buildRoute, height, pathAt, W, ST } from './src/course.js';
import { createSim } from './src/sim.js';

const P = JSON.parse(readFileSync(new URL('../out/parts.json', import.meta.url))).sim;
const DEG = Math.PI / 180;
const route = buildRoute();
let failed = 0;
const check = (name, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  [${detail}]` : ''}`); if (!ok) failed++; };

function run(cutH) {
  const sim = createSim(P, route, height, { cutH });
  const probes = {};
  sim.st.run = true;
  const start = { pitch: sim.st.pitch, h: sim.st.h, roll: sim.st.roll };
  const rampMid = (ST.pEnd + ST.rEnd) / 2 - 0.6;            // 20° 下坡中段（路線距離）
  let guard = 0;
  while (!sim.st.done && guard++ < 2e6) {
    sim.step(1 / 60);
    if (!probes.ramp && sim.st.s >= rampMid) probes.ramp = sim.st.pitch;
  }
  return { sim, probes, start };
}

const cutH = +(process.argv[2] || 150);
const { sim, probes, start } = run(cutH);
const L = sim.limits;
console.log(`TANK600 × 沙崙越野賽道  路線 ${route.total.toFixed(1)} m  割草高度 ${cutH} mm  用時 ${sim.st.t.toFixed(0)} s`);
console.log(`重心 x=${(L.cg.x * 1000).toFixed(0)} z=${(L.cg.z * 1000).toFixed(0)} mm｜可攀越 ${(L.stepMax * 100).toFixed(1)} cm｜翻覆角 後 ${(L.tipBack / DEG).toFixed(0)}° 前 ${(L.tipFwd / DEG).toFixed(0)}° 側 ${(L.tipSide / DEG).toFixed(0)}°｜車腹離地 ${(L.clearance * 1000).toFixed(0)} mm\n`);
for (const r of sim.st.res) {
  console.log(`${r.n} ${r.name.padEnd(8, '　')} ${r.status.padEnd(3, '　')} 俯仰 ${(r.maxPitch / DEG).toFixed(1).padStart(5)}° 側傾 ${(r.maxRoll / DEG).toFixed(1).padStart(5)}° μ需求 ${r.maxMu.toFixed(2)} 最高垂直面 ${(r.maxStep * 100).toFixed(0).padStart(2)} cm 用時 ${(r.tOut - r.tIn).toFixed(0).padStart(3)} s  ${[...r.fails, ...r.warns].join('；')}`);
}

console.log('\n模擬本身的檢查');
check('平地起步：俯仰 0、不離地、不側傾', Math.abs(start.pitch) < 0.3 * DEG && Math.abs(start.h) < 1e-3 && Math.abs(start.roll) < 0.1 * DEG,
  `${(start.pitch / DEG).toFixed(2)}° h=${(start.h * 1000).toFixed(1)} mm`);
check('20° 下坡中段：俯仰 ≈ -20°', Math.abs(probes.ramp / DEG + 20) < 1, `${(probes.ramp / DEG).toFixed(1)}°`);
check('偵測到的垂直面 = 4 支橫桿 + 5 階樓梯', sim.steps.length === 9, sim.steps.map((k) => `${(k.h * 100).toFixed(0)}`).join(','));
const r6 = sim.st.res[5];
check('交叉坡道：側傾不超過坡面 15°', r6.maxRoll <= 15.5 * DEG, `${(r6.maxRoll / DEG).toFixed(1)}°`);
check('全程都有抵達終點且七關都有判定', sim.st.done && sim.st.res.every((r) => ['通過', '有風險', '不通過'].includes(r.status)));
if (cutH === 150) check('原型機的判定結果固定：第 1、3 關不通過，其餘通過',
  sim.st.res.map((r) => r.status).join(',') === '不通過,通過,不通過,通過,通過,通過,通過', sim.st.res.map((r) => r.status).join(','));
// 判定要跟著機器的能力變：把可攀越高度調到 25 cm（假設裝了輔助臂），第 1 關就不該再因垂直障礙判不通過
const tall = createSim({ ...P, track: { ...P.track, front: [P.track.front[0], 250, P.track.front[2]] } }, route, height, { cutH });
tall.st.run = true;
for (let i = 0; i < 2e6 && !tall.st.done; i++) tall.step(1 / 60);
check('對照組（前輪軸高 250 mm）：第 1 關不再因垂直障礙不通過', !tall.st.res[0].fails.some((f) => f.includes('垂直障礙')), tall.st.res[0].status);
process.exit(failed ? 1 : 0);
