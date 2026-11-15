// 動力學模擬的無頭測試：node viewer/test_dyn.mjs [std|RD|RE ...] [--trace] [--until=秒]
// 先檢查模擬本身（靜止不漂移、平地等速、下坡角度），再讓指定的車跑完七關並印出結果。
import { buildRoute, ST } from './src/course.js';
import { createDyn, DT } from './src/dyn.js';
import { FLEET } from './fleet.mjs';

const CARS = Object.fromEntries(FLEET.map((c) => [c.id, c]));
const DEG = Math.PI / 180;
const args = process.argv.slice(2);
const ids = args.filter((a) => !a.startsWith('--'));
const trace = args.includes('--trace');
const until = +(args.find((a) => a.startsWith('--until='))?.slice(8) ?? 1e9);
const route = buildRoute();
let failed = 0;
const RESULT = {};
const check = (name, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  [${detail}]` : ''}`); if (!ok) failed++; };

for (const id of ids.length ? ids : FLEET.map((c) => c.id)) {
  const c = CARS[id];
  const t0 = Date.now();
  const sim = createDyn(c.P, c.def, c.drive, route, { cutH: 150, noProps: args.includes('--noprops') });
  const st = sim.st;
  const L = sim.limits;
  console.log(`\n${c.name}  ${c.P.mass_kg} kg  重心 x=${(L.cg.x * 1000).toFixed(0)} z=${(L.cg.z * 1000).toFixed(0)} mm  可攀越 ${(L.stepMax * 100).toFixed(1)} cm  推力 額定 ${L.Frated}／短時 ${L.Fpeak} N`);
  // 靜止：放著 2 秒不該動
  const p0 = [...st.pos];
  st.run = true;
  const hold = sim.vehicle.tracks;
  const y0 = st.pos[1];
  check('起步前靜止在地面', Math.abs(y0) < 0.003 && Math.abs(st.pitch) < 0.5 * DEG && Math.abs(st.roll) < 0.2 * DEG, `高 ${(y0 * 1000).toFixed(2)} mm 俯仰 ${(st.pitch / DEG).toFixed(2)}°`);
  let probes = {};
  let next = 0;
  let steps = 0;
  const rampMid = (ST.pEnd + ST.rEnd) / 2 - 0.6;
  while (!st.done && st.t < until && steps < 3e6) {
    steps += sim.step(0.02);
    if (!probes.flat && st.s > 8) probes.flat = { v: st.v, slip: st.slip, pitch: st.pitch, y: st.pos[1] };
    if (!probes.ramp && st.s >= rampMid && st.res[3].status === '測試中') probes.ramp = st.pitch;
    if (trace && st.t >= next) {
      next += 0.5;
      console.log(`  t=${st.t.toFixed(1).padStart(6)} s=${st.s.toFixed(2).padStart(7)} v=${st.v.toFixed(2)} y=${(st.pos[1] * 100).toFixed(1).padStart(6)}cm 俯仰=${(st.pitch / DEG).toFixed(1).padStart(6)} 側傾=${(st.roll / DEG).toFixed(1).padStart(5)} 滑=${(st.slip * 100).toFixed(0).padStart(3)}% 推力=${st.force.map((f) => f.toFixed(0).padStart(5)).join('/')} u=${hold.map((t) => t.u.toFixed(2)).join('/')}${st.arms ? ` 臂=${st.arms.map((a) => (a / DEG).toFixed(0)).join('/')}°` : ''} ${st.surface} ${st.mode} ${st.contact}`);
    }
  }
  const dt = (Date.now() - t0) / 1000;
  if (probes.flat) check('平地巡航：車速接近上限、幾乎不打滑、不上下跳', Math.abs(probes.flat.v - c.drive.vMax) < 0.08 && probes.flat.slip < 0.05 && Math.abs(probes.flat.y) < 0.004, `v=${probes.flat.v.toFixed(3)} 滑=${(probes.flat.slip * 100).toFixed(1)}% y=${(probes.flat.y * 1000).toFixed(2)} mm`);
  if (probes.ramp !== undefined) check('20° 下坡中段：俯仰 ≈ -20°', Math.abs(probes.ramp / DEG + 20) < 2, `${(probes.ramp / DEG).toFixed(1)}°`);
  for (const r of st.res) {
    console.log(`  ${r.n} ${r.name.padEnd(8, '　')} ${r.status.padEnd(3, '　')} 俯仰 ${(r.maxPitch / DEG).toFixed(1).padStart(5)}° 側傾 ${(r.maxRoll / DEG).toFixed(1).padStart(5)}° 打滑 ${(r.maxSlip * 100).toFixed(0).padStart(3)}% 推力 ${r.maxF.toFixed(0).padStart(5)} N 衝擊 ${r.maxG.toFixed(1)} g 用時 ${(r.tOut - r.tIn).toFixed(0).padStart(3)} s  ${[...r.fails, ...r.warns].join('；')}`);
  }
  RESULT[id] = st.res.map((r) => r.status).join(',');
  const rk = sim.props.rocks;
  if (st.done) check('石塊都還在場上（沒有穿地或飛走）', rk.every((r) => Number.isFinite(r.p[1]) && r.p[1] > -0.1 && r.p[1] < 1.5), `被壓動 ${rk.filter((r) => r.touched).length} 顆`);
  console.log(`  模擬 ${st.t.toFixed(0)} 秒（${steps} 步），計算 ${dt.toFixed(1)} 秒，${(st.t / dt).toFixed(1)}× 即時；耗能 ${(st.energy / 3600).toFixed(1)} Wh；${st.done ? st.mode : '未跑完'}`);
}
// M4 的四足步行：平地上全程用腿走，要能前進、不翻、機身不撞地
if (!ids.length || ids.includes('M4')) {
  const c = CARS.M4;
  const sim = createDyn(c.P, c.def, c.drive, route, { cutH: 150, startS: 2, walk: true });
  sim.st.run = true;
  const s0 = sim.st.s;
  let roll = 0;
  let belly = false;
  for (let i = 0; i < 5000; i++) { sim.step(0.004); roll = Math.max(roll, Math.abs(sim.st.roll)); if (sim.st.contact !== '輪子') belly = true; }
  const v = (sim.st.s - s0) / sim.st.t;
  console.log('\nM4 四足步行');
  check('平地步行會前進（0.1–0.3 m/s）、側傾不超過 15°、機腹不著地', v > 0.1 && v < 0.3 && roll < 15 * DEG && !belly, `v=${v.toFixed(3)} m/s 側傾最大 ${(roll / DEG).toFixed(1)}° ${belly ? '機腹著地' : ''}`);
}
// 判定結果鎖定：改了模擬或參數，結果有變就會在這裡看到
const EXPECT = { std: '不通過,通過,不通過,通過,通過,不通過,有風險', RD: '通過,通過,有風險,通過,通過,有風險,有風險', RE: '通過,通過,通過,通過,通過,有風險,有風險',
  KYC: '通過,通過,有風險,通過,通過,不通過,不通過', KYS: '有風險,通過,有風險,通過,通過,有風險,不通過',
  M4: '不通過,通過,不通過,通過,通過,不通過,不通過' };
for (const [id, got] of Object.entries(RESULT)) if (until > 1e8) check(`${id} 七關判定`, got === EXPECT[id], got);

// 場上物體的物理：把一支三角錐搬到直線車道中央，車開過去應該把它撞倒推開，架在上面的橫桿會掉下來
if (!ids.length || args.includes('--props')) {
  console.log('\n可動物體');
  const sim = createDyn(CARS.RE.P, CARS.RE.def, CARS.RE.drive, route, { cutH: 150 });
  const cone = sim.props.cones[0];
  const bar = sim.props.bars[cone.bar];
  cone.p[0] = 5; cone.p[2] = 4.5 + 0.3;
  const x0 = cone.p[0];
  sim.st.run = true;
  let n = 0;
  while (sim.st.s < 9 && n++ < 1e4) sim.step(0.02);
  for (let i = 0; i < 100; i++) sim.step(0.02);
  const moved = Math.hypot(cone.p[0] - x0, cone.p[2] - 4.8);
  const tilt = Math.acos(Math.min(1, Math.abs(1 - 2 * (cone.q[0] ** 2 + cone.q[2] ** 2)))) * 180 / Math.PI;
  check('三角錐被車撞開', moved > 0.2 && Number.isFinite(moved), `移動 ${moved.toFixed(2)} m，傾斜 ${tilt.toFixed(0)}°，高 ${(cone.p[1] * 100).toFixed(1)} cm`);
  check('三角錐留在地面上（沒有穿地或飛走）', cone.p[1] > -0.02 && cone.p[1] < 0.5, `重心高 ${(cone.p[1] * 100).toFixed(1)} cm`);
  check('架在三角錐上的橫桿掉到地上', bar.p[1] < 0.12 && bar.p[1] > 0, `高 ${(bar.p[1] * 100).toFixed(1)} cm`);
  check('車子沒被三角錐卡住', sim.st.s > 9, `s=${sim.st.s.toFixed(1)} m`);
}
// 場地：路面種類與建物
{
  console.log('\n場地');
  const sim = createDyn(CARS.RE.P, CARS.RE.def, CARS.RE.drive, route, { cutH: 150 });
  const T = sim.terrain;
  const cand = T.newCand();
  const hit = {};
  const names = (await import('./src/terrain.js')).MAT.map((m) => m.name);
  const kinds = new Set();
  for (let x = 0; x <= 96; x += 0.25) kinds.add(names[T.surfaceAt(x, 4.5)]);
  check('去程車道上同時有柏油與標線（斑馬線、車道線）', kinds.has('柏油') && kinds.has('標線'), [...kinds].join('、'));
  const W = (await import('./src/course.js')).W;
  const b = W.buildings[0];
  T.near((b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2, 2, cand);
  check('建物是實體：牆裡面的點會被推出來', T.query((b.x0 + b.x1) / 2, 2, (b.z0 + b.z1) / 2, 0, cand, hit) && hit.d > 0, `${b.name}，往 z=${hit.nz} 推 ${(hit.d * 100).toFixed(0)} cm`);
  const far = Math.min(...W.buildings.map((q) => Math.min(...route.path.map((p) => Math.hypot(Math.max(q.x0 - p[0], 0, p[0] - q.x1), Math.max(q.z0 - p[1], 0, p[1] - q.z1))))));
  check('路線沒有穿過建物', far > 1, `最近 ${far.toFixed(1)} m`);
  // 樹、路燈、紅綠燈、門架、車輛、其他建物
  const { siteColliders } = await import('./src/site.js');
  const site = T.site;
  const cols = siteColliders(site);
  const gap = Math.min(...cols.map((q) => Math.min(...route.path.map((p) => Math.hypot(Math.max(q[0] - p[0], 0, p[0] - q[1]), Math.max(q[4] - p[1], 0, p[1] - q[5]))))));
  check('場地物件都在：樹、路燈、紅綠燈、門架、建物；照片上原有的車已拿掉', site.trees.length > 200 && site.lamps.length > 25 && site.signals.length > 12 && site.gantries.length === 2 && site.cars.length === 0, `樹 ${site.trees.length}、路燈 ${site.lamps.length}、紅綠燈 ${site.signals.length}、碰撞體 ${cols.length}`);
  check('路線離所有場地物件至少 1.2 m（車身半寬約 0.5 m）', gap > 1.2, `最近 ${gap.toFixed(2)} m`);
  const tr = site.trees[0];
  T.near(tr.x, tr.z, 1, cand);
  check('樹幹是實體', T.query(tr.x, 0.5, tr.z, 0, cand, hit) && hit.d > 0, `(${tr.x.toFixed(1)}, ${tr.z.toFixed(1)})`);
}
if (failed) { console.log(`\n${failed} 項檢查沒過`); process.exit(1); }
