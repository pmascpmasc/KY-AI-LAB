// 「沙崙賽道測試」模式：把選定的車放上賽道，跑 dyn.js 的剛體動力學模擬。
// 畫面上的車身姿態、履帶與輪子的轉動、被撞動的三角錐與石塊，還有面板上的數字，全部由模擬狀態讀出。

import * as THREE from 'three';
import { buildRoute } from './course.js';
import { buildCourse, buildProps } from './course_mesh.js';
import { createDyn } from './dyn.js';
import { CARS } from './carinfo.js';
import SUMMARY from '../../out/course_summary.json';

const DEG = Math.PI / 180;
const $ = (s) => document.querySelector(s);
const mmss = (t) => `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
const KIND = { 通過: 'ok', 有風險: 'warn', 不通過: 'fail', 測試中: 'run' };

export function createRun({ scene, camera, controls, root, key, floor, stage }) {
  const route = buildRoute();
  const labels = [];
  const layer = $('#labels');
  const course = buildCourse(route, (text, x, y, z, minor) => {
    const el = document.createElement('span');
    el.className = minor ? 'lbl minor' : 'lbl';
    el.textContent = text;
    el.hidden = true;                       // 進賽道模式後才由 drawLabels 顯示
    layer.appendChild(el);
    labels.push({ el, p: new THREE.Vector3(x, y, z) });
  });
  const propsView = buildProps(route);
  course.add(propsView.group);
  const sims = {};                          // 每台車各留一份模擬，換車再換回來不用重建
  let car = null;
  let sim = null;
  let st = null;
  const R = { on: false, chase: true, mult: 4, last: 0, pos: new THREE.Vector3(), showLabels: true, rate: 0 };
  const keyHome = key.position.clone();
  const keyRun = keyHome.clone().setLength(40);      // 賽道上把主光拉遠、影子範圍放大到車子周圍 ±14 m，樹和路燈的影子才落得到路面
  const shadowBox = (s, near, far, nb) => { Object.assign(key.shadow.camera, { left: -s, right: s, top: s, bottom: -s, near, far }); key.shadow.camera.updateProjectionMatrix(); key.shadow.normalBias = nb; };
  const subHome = $('.sub').textContent;
  scene.add(key.target);

  // 把模擬狀態套到畫面：車身位置與姿態、履帶走了多遠、場上物體
  function place(follow) {
    const prev = R.pos.clone();
    R.pos.set(st.pos[0], st.pos[1], st.pos[2]);
    root.position.copy(R.pos);
    root.quaternion.set(st.quat[0], st.quat[1], st.quat[2], st.quat[3]);
    car.setTravel(st.travel[0], st.travel[1]);
    if (st.arms?.length === 4) car.setLegs(st.arms, st.legLift);   // M4：四條腿
    else if (st.arms) car.setArms(st.arms[0], st.arms[1]);
    propsView.update(sim.props);
    key.position.copy(R.pos).add(keyRun);
    key.target.position.copy(R.pos);
    if (follow && R.chase) {               // 跟車：鏡頭與注視點一起平移，使用者仍可拖曳旋轉
      const d = R.pos.clone().sub(prev);
      camera.position.add(d);
      controls.target.add(d);
    }
  }
  function frameCamera() {
    const dir = new THREE.Vector3(st.dx, 0, st.dz).normalize();
    const side = new THREE.Vector3(-dir.z, 0, dir.x);
    controls.target.copy(R.pos).add(new THREE.Vector3(0, 0.3, 0));
    const far = stage.clientWidth < stage.clientHeight ? 5.2 : 3.8;
    camera.position.copy(controls.target).addScaledVector(dir, -far).addScaledVector(side, far * 0.55).add(new THREE.Vector3(0, far * 0.42, 0));
  }

  // ---------------------------------------------------------------- 面板
  const cache = {};
  const text = (sel, v) => { if (cache[sel] !== v) { cache[sel] = v; $(sel).textContent = v; } };
  function limitsHtml() {
    const L = sim.limits;
    const P = car.info.P;
    const D = car.info.drive;
    const n = car.info.lim;
    const wheeled = !!car.info.wheeled;                                          // M4：四個輪子，沒有履帶的接地面積可算
    const area = 2 * L.contactLen * (car.loops.find((l) => !l.arm) ?? car.loops[0]).w;              // 兩條（主）履帶的接地面積
    const kpa = (P.mass_kg * 9.81) / area / 1000;
    const rows = [
      [car.hasArms ? '履帶臂可抬到的高度' : '可攀越垂直高度（幾何）', `${(L.stepMax * 100).toFixed(1)} cm`, n.step],
      [wheeled ? '每側兩輪推力' : '每側履帶推力', `額定 ${D.Frated} N／短時 ${D.Fpeak} N`, n.drive],
      ['靜態翻覆角', `後 ${(L.tipBack / DEG).toFixed(0)}°／前 ${(L.tipFwd / DEG).toFixed(0)}°／側 ${(L.tipSide / DEG).toFixed(0)}°`, '由估計重心算出'],
      ['估計重心', `前後 ${(L.cg.x * 1000).toFixed(0)} mm、高 ${(L.cg.z * 1000).toFixed(0)} mm`, n.cg],
      ['車腹最低離地', `${(L.clearance * 1000).toFixed(0)} mm`, n.belly],
    ];
    if (wheeled) rows.push(['軸距／輪徑', `${(L.contactLen * 1000).toFixed(0)}／250 mm`, '四輪差速轉向']);
    else rows.push(['接地壓力', `${kpa.toFixed(1)} kPa`, `${P.mass_kg} kg ÷ 接地面積 ${area.toFixed(3)} m²`]);
    if (P.tilt_limit_deg) rows.push(['引擎允許傾角', `${P.tilt_limit_deg}°`, '飛濺潤滑，假設值']);
    if (P.arms?.legs) rows.push(['四足步行（輪子過不去時）', `髖伺服 ≤ ${P.arms.torque} N·m、步幅 ±${P.arms.stride}°`, '輪子鎖住當腳，四條腿輪流跨；擺速與步幅是假設值']);
    else if (P.arms) rows.push(['履帶臂', `±${P.arms.max}°、${P.arms.rate}°/s、≤ ${P.arms.torque} N·m`, '蝸輪自鎖；超過扭矩上限就轉不動']);
    $('#limits').innerHTML = rows.map(([k, v, s]) => `<div><span>${k}</span><b>${v}</b><small>${s}</small></div>`).join('');
  }
  function table() {
    const r0 = car.info.drive.rDrive;
    const html = st.res.map((r) => {
      const seen = r.status !== '未到';
      const why = [...r.fails, ...r.warns].join('；');
      const nums = seen ? `俯仰 ${(r.maxPitch / DEG).toFixed(1)}°・側傾 ${(r.maxRoll / DEG).toFixed(1)}°・打滑 ${(r.maxSlip * 100).toFixed(0)}%・扭矩 ${(r.maxF * r0).toFixed(0)} N·m・衝擊 ${r.maxG.toFixed(1)} g` : '';
      return `<tr><td class="num">${r.n}</td><td>${r.name}<small>${r.info}</small></td>`
        + `<td><span class="pill" data-s="${KIND[r.status] || ''}">${r.status}</span></td>`
        + `<td class="num">${r.tOut ? mmss(r.tOut - r.tIn) : '—'}</td></tr>`
        + (seen ? `<tr class="more"><td></td><td colspan="3"><small class="num">${nums}</small>${why ? `<small class="why">${why}</small>` : ''}</td></tr>` : '');
    }).join('');
    if (cache.table !== html) { cache.table = html; $('#stn').innerHTML = html; }
    const n = (s) => st.res.filter((r) => r.status === s).length;
    text('#verdict', st.done ? `七關結果：通過 ${n('通過')}、有風險 ${n('有風險')}、不通過 ${n('不通過')}` : st.run ? '測試進行中…' : st.t ? '已暫停' : '尚未開始');
  }
  // 六台車總表：viewer/summary.mjs 用同一套模擬預先跑好的結果（刀盤升到最高），目前選的車那一欄加底色
  function compare() {
    const C = SUMMARY.cars;
    const count = (c, s) => c.stations.filter((x) => x.status === s).length;
    $('#cmpHead').innerHTML = `<th>關</th><th>項目</th>${C.map((c) => `<th data-car="${c.id}">${c.name}</th>`).join('')}`;
    $('#cmp').innerHTML = C[0].stations.map((s, i) => `<tr><td class="num">${s.n}</td><td>${s.name}</td>${C.map((c) => {
      const x = c.stations[i];
      return `<td data-car="${c.id}"><span class="pill" data-s="${KIND[x.status] || ''}" title="${x.why}">${x.status}</span></td>`;
    }).join('')}</tr>`).join('')
      + `<tr><td></td><td>通過／有風險／不通過</td>${C.map((c) => `<td class="num" data-car="${c.id}">${count(c, '通過')}／${count(c, '有風險')}／${count(c, '不通過')}</td>`).join('')}</tr>`;
  }
  function hud() {
    const r0 = car.info.drive.rDrive;
    text('#tMode', st.mode);
    $('#tMode').dataset.state = st.done ? 'done' : st.run ? 'run' : 'idle';
    text('#tDist', `${st.s.toFixed(1)} / ${route.total.toFixed(0)}`);
    text('#tTime', mmss(st.t));
    text('#tV', st.v.toFixed(2));
    text('#tPitch', (st.pitch / DEG).toFixed(1));
    text('#tRoll', (st.roll / DEG).toFixed(1));
    text('#tSlip', (st.slip * 100).toFixed(0));
    text('#tTq', `${(st.force[0] * r0).toFixed(0)}／${(st.force[1] * r0).toFixed(0)}`);
    text('#tContact', st.contact);
    text('#tSurf', st.surface || '—');
    if (st.arms) text('#tArms', `${(st.arms[0] / DEG).toFixed(0)}／${(st.arms[1] / DEG).toFixed(0)}`);
    text('#tRate', R.rate ? `${R.rate.toFixed(1)}×` : '—');
    text('#runPlay', st.done ? '重新測試' : st.run ? '暫停' : st.t ? '繼續' : '開始測試');
    table();
  }
  const v = new THREE.Vector3();
  function drawLabels() {
    const w = stage.clientWidth;
    const h = stage.clientHeight;
    for (const l of labels) {
      v.copy(l.p).project(camera);
      const show = R.showLabels && v.z < 1 && Math.abs(v.x) < 1.05 && Math.abs(v.y) < 1.05 && l.p.distanceTo(camera.position) < 45;
      l.el.hidden = !show;
      if (show) l.el.style.transform = `translate(-50%,-50%) translate(${((v.x + 1) / 2) * w}px,${((1 - v.y) / 2) * h}px)`;
    }
  }

  function restart() {
    sim.reset();
    // 車上的零件回到組裝位置；隨刀盤升降的零件依目前割草高度位移
    const lift = (sim.limits.cutH - car.info.P.cut_h_model) * 0.001;
    for (const p of car.parts) { p.mesh.position.copy(p.home); if (p.rides) p.mesh.position.y += lift; p.mesh.quaternion.identity(); }
    R.pos.set(st.pos[0], st.pos[1], st.pos[2]);
    R.rate = 0;
    place(false);
    frameCamera();
    limitsHtml();
    hud();
  }
  // 換車：換模擬參數，從起點重來（模型由 main.js 換好傳進來）
  function selectCar(c) {
    car = c;
    sim = sims[c.id] ??= createDyn(c.info.P, c.info.def, c.info.drive, route, { cutH: +$('#deckH').value });
    if (sim.limits.cutH !== +$('#deckH').value) sim.setCutH(+$('#deckH').value);
    st = sim.st;
    for (const el of document.querySelectorAll('#run [data-car]')) if (el.tagName !== 'BUTTON') el.classList.toggle('cur', el.dataset.car === c.id);
    $('.sub').textContent = '沙崙越野賽道測試';
    $('#armStat').hidden = !c.hasArms;
    $('#deckRow').hidden = c.hasArms || !!c.info.wheeled;   // KY ROVER 與 M4 沒有刀盤
    $('#carNote').textContent = c.info.runNote;
    $('#tSlip').nextElementSibling.textContent = c.info.wheeled ? '輪子打滑 %' : '履帶打滑 %';
    $('#tTq').nextElementSibling.textContent = c.info.wheeled ? '輪扭矩 左／右 N·m（每側兩輪合計）' : '鏈輪扭矩 左／右 N·m';
    restart();
  }
  compare();
  $('#runPlay').addEventListener('click', () => { if (st.done) restart(); st.run = !st.run; if (!st.run) st.mode = '暫停'; R.last = performance.now() / 1000; hud(); });
  $('#runReset').addEventListener('click', restart);
  $('#mult').addEventListener('change', (e) => { R.mult = +e.target.value; });
  $('#deckH').addEventListener('change', (e) => { sim.setCutH(+e.target.value); restart(); });
  $('#chase').addEventListener('click', (e) => { R.chase = !R.chase; e.currentTarget.setAttribute('aria-pressed', R.chase); });
  $('#lblToggle').addEventListener('click', (e) => { R.showLabels = !R.showLabels; e.currentTarget.setAttribute('aria-pressed', R.showLabels); });

  return {
    route, selectCar,
    get sim() { return sim; },
    get on() { return R.on; },
    enter(c) {
      R.on = true;
      shadowBox(14, 1, 80, 0.03);
      scene.add(course);
      floor.visible = false;
      root.rotation.set(0, 0, 0);
      camera.near = 0.1; camera.far = 600; camera.clearViewOffset(); camera.updateProjectionMatrix();
      controls.maxDistance = 120;
      R.last = performance.now() / 1000;
      selectCar(c);
    },
    leave() {
      R.on = false;
      st.run = false;
      scene.remove(course);
      floor.visible = true;
      for (const l of labels) l.el.hidden = true;
      $('.sub').textContent = subHome;
      root.position.set(0, 0, 0);
      root.rotation.set(0, 0, 0);
      key.position.copy(keyHome);
      shadowBox(2.6, 0.5, 12, 0.006);
      key.target.position.set(0, 0, 0);
      camera.near = 0.05; camera.far = 60; camera.updateProjectionMatrix();
      controls.maxDistance = 14;
    },
    frame(t) {
      const dt = Math.min(0.05, t - R.last);
      R.last = t;
      if (st.run) {
        // 每格最多花 12 ms 算物理；算不完就自動放慢，面板會顯示實際倍率
        const t0 = performance.now();
        let left = dt * R.mult;
        let done = 0;
        while (left > 1e-6 && !st.done) {
          const h = Math.min(left, 0.004);
          sim.step(h);
          left -= h; done += h;
          if (performance.now() - t0 > 12) break;
        }
        R.rate += 0.1 * (done / Math.max(dt, 1e-3) - R.rate);
      }
      place(true);
      course.userData.tick?.(t);                  // 紅綠燈換燈號
      controls.update();
      hud();
      drawLabels();
    },
  };
}
