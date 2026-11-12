// 「沙崙賽道測試」模式：把 TANK600 放上賽道，跑 sim.js 的準靜態模擬，畫面與面板都由模擬狀態算出。

import * as THREE from 'three';
import { buildRoute, height } from './course.js';
import { buildCourse } from './course_mesh.js';
import { createSim } from './sim.js';

const DEG = Math.PI / 180;
const $ = (s) => document.querySelector(s);
const mmss = (t) => `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

export function createRun({ scene, camera, controls, root, key, floor, parts, manifest, stage }) {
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
  const sim = createSim(manifest.sim, route, height, { cutH: 150, cutModel: manifest.spec.cut_h_model });
  const st = sim.st;
  const R = { on: false, chase: true, mult: 4, last: 0, pos: new THREE.Vector3(), showLabels: true };
  const keyHome = key.position.clone();
  scene.add(key.target);
  root.rotation.order = 'YZX';

  // 把模擬姿態套到模型上；隨刀盤升降的零件依目前割草高度位移
  function place(follow) {
    const lift = (sim.limits.cutH - manifest.spec.cut_h_model) * 0.001;
    for (const p of parts) {
      if (!p.mesh.visible) continue;
      p.mesh.position.copy(p.home);
      if (p.rides) p.mesh.position.y += lift;
    }
    const prev = R.pos.clone();
    R.pos.set(st.x, st.h, st.z);
    root.position.copy(R.pos);
    root.rotation.set(st.roll, -Math.atan2(st.dz, st.dx), st.pitch);
    key.position.copy(R.pos).add(keyHome);
    key.target.position.copy(R.pos);
    if (follow && R.chase) {               // 跟車：鏡頭與注視點一起平移，使用者仍可拖曳旋轉
      const d = R.pos.clone().sub(prev);
      camera.position.add(d);
      controls.target.add(d);
    }
  }
  function frameCamera() {
    const dir = new THREE.Vector3(st.dx, 0, st.dz);
    const side = new THREE.Vector3(-st.dz, 0, st.dx);
    controls.target.copy(R.pos).add(new THREE.Vector3(0, 0.3, 0));
    const far = stage.clientWidth < stage.clientHeight ? 5.2 : 3.8;
    camera.position.copy(controls.target).addScaledVector(dir, -far).addScaledVector(side, far * 0.55).add(new THREE.Vector3(0, far * 0.42, 0));
  }

  // ---------------------------------------------------------------- 面板
  const cache = {};
  const text = (sel, v) => { if (cache[sel] !== v) { cache[sel] = v; $(sel).textContent = v; } };
  function limitsHtml() {
    const L = sim.limits;
    const T = manifest.sim.track;
    const area = 2 * ((T.front[0] - T.rear[0]) / 1000) * (T.width / 1000);        // 兩條履帶的接地面積
    const kpa = (manifest.sim.mass_kg * 9.81) / area / 1000;
    const rows = [
      ['可攀越垂直高度', `${(L.stepMax * 100).toFixed(1)} cm`, '前惰輪軸心高，無輔助臂'],
      ['坡度上限', `${manifest.sim.grade_spec_deg}°`, '規格書行走坡度'],
      ['靜態翻覆角', `後 ${(L.tipBack / DEG).toFixed(0)}°／前 ${(L.tipFwd / DEG).toFixed(0)}°／側 ${(L.tipSide / DEG).toFixed(0)}°`, '由估計重心算出'],
      ['估計重心', `前後 ${(L.cg.x * 1000).toFixed(0)} mm、高 ${(L.cg.z * 1000).toFixed(0)} mm`, '130 kg 依假設分配'],
      ['車腹最低離地', `${(L.clearance * 1000).toFixed(0)} mm`, '刀盤、電控箱、馬達取最低'],
      ['接地壓力', `${kpa.toFixed(1)} kPa`, `130 kg ÷ 接地面積 ${area.toFixed(3)} m²`],
    ];
    $('#limits').innerHTML = rows.map(([k, v, n]) => `<div><span>${k}</span><b>${v}</b><small>${n}</small></div>`).join('');
  }
  function table() {
    const html = st.res.map((r) => {
      const kind = { 通過: 'ok', 有風險: 'warn', 不通過: 'fail', 測試中: 'run' }[r.status] || '';
      const seen = r.status !== '未到';
      const why = [...r.fails, ...r.warns].join('；');
      return `<tr><td class="num">${r.n}</td><td>${r.name}<small>${r.info}</small>${why ? `<small class="why">${why}</small>` : ''}</td>`
        + `<td><span class="pill" data-s="${kind}">${r.status}</span></td>`
        + `<td class="num">${seen ? `${(r.maxPitch / DEG).toFixed(1)}°／${(r.maxRoll / DEG).toFixed(1)}°` : '—'}</td>`
        + `<td class="num">${seen ? r.maxMu.toFixed(2) : '—'}<small>假設 ${r.mu}</small></td>`
        + `<td class="num">${r.tOut ? mmss(r.tOut - r.tIn) : '—'}</td></tr>`;
    }).join('');
    if (cache.table !== html) { cache.table = html; $('#stn').innerHTML = html; }
    const n = (s) => st.res.filter((r) => r.status === s).length;
    text('#verdict', st.done ? `七關結果：通過 ${n('通過')}、有風險 ${n('有風險')}、不通過 ${n('不通過')}` : st.run ? '測試進行中…' : st.t ? '已暫停' : '尚未開始');
  }
  function hud() {
    text('#tMode', st.mode);
    $('#tMode').dataset.state = st.done ? 'done' : st.run ? 'run' : 'idle';
    text('#tDist', `${st.s.toFixed(1)} / ${route.total.toFixed(0)}`);
    text('#tTime', mmss(st.t));
    text('#tV', st.v.toFixed(2));
    text('#tPitch', (st.pitch / DEG).toFixed(1));
    text('#tRoll', (st.roll / DEG).toFixed(1));
    text('#tMu', st.mu.toFixed(2));
    text('#tContact', st.contact);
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

  function restart() { sim.reset(); R.pos.set(st.x, st.h, st.z); place(false); frameCamera(); limitsHtml(); hud(); }
  $('#runPlay').addEventListener('click', () => { if (st.done) restart(); st.run = !st.run; if (!st.run) st.mode = '暫停'; hud(); });
  $('#runReset').addEventListener('click', restart);
  $('#mult').addEventListener('change', (e) => { R.mult = +e.target.value; });
  $('#deckH').addEventListener('change', (e) => { sim.setCutH(+e.target.value); restart(); });
  $('#chase').addEventListener('click', (e) => { R.chase = !R.chase; e.currentTarget.setAttribute('aria-pressed', R.chase); });
  $('#lblToggle').addEventListener('click', (e) => { R.showLabels = !R.showLabels; e.currentTarget.setAttribute('aria-pressed', R.showLabels); });

  return {
    route, sim,
    get on() { return R.on; },
    enter() {
      R.on = true;
      for (const p of parts) {                      // 測試用標準配置（前保險桿），零件全部歸位
        p.tw = null; p.dest = 'home';
        p.mesh.visible = p.meta.variant === 'std';
        p.mesh.quaternion.identity();
        p.mat.emissive.setRGB(0, 0, 0);
        if (p.meta.id === 'deck') { p.mat.transparent = false; p.mat.opacity = 1; p.mesh.castShadow = true; }
      }
      scene.add(course);
      floor.visible = false;
      camera.near = 0.1; camera.far = 600; camera.clearViewOffset(); camera.updateProjectionMatrix();
      controls.maxDistance = 120;
      R.last = performance.now() / 1000;
      restart();
    },
    leave() {
      R.on = false;
      st.run = false;
      scene.remove(course);
      floor.visible = true;
      for (const l of labels) l.el.hidden = true;
      root.position.set(0, 0, 0);
      root.rotation.set(0, 0, 0);
      key.position.copy(keyHome);
      key.target.position.set(0, 0, 0);
      camera.near = 0.05; camera.far = 60; camera.updateProjectionMatrix();
      controls.maxDistance = 14;
    },
    frame(t) {
      const dt = Math.min(0.05, t - R.last);
      R.last = t;
      if (st.run) for (let i = 0; i < R.mult; i++) sim.step(dt);
      place(true);
      controls.update();
      hud();
      drawLabels();
    },
  };
}
