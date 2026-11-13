// TANK600 — snapfit 概念的單頁展示：零件散落在地 → SNAPFIT 逐層組裝 → 分解轉盤 → 復位。
// 三台車可以切換：TANK600 原機、TANK600-RD 柴油款、TANK600-RE 電動款（模型包見 models.js）。
// 放著不動會自動導覽 24.5 秒；任何點按交給使用者，25 秒沒動作再交回導覽。
// 「開上沙崙賽道」切到 run.js 的動力學模擬。

import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { MODELS, buildCar } from './models.js';
import { CARS } from './carinfo.js';
import { createRun } from './run.js';

const SPEC = { cut_h: MODELS.cut_h, cut_h_model: MODELS.cut_h_model };
const MM = 0.001;
const TOUR = 24.5;
const IDLE_BACK = 25;
// 導覽腳本：[秒, 動作]
const SCRIPT = [[1.6, 'drop'], [4.4, 'build'], [11.7, 'cut'], [15.0, 'teardown'], [19.9, 'assemble'], [21.7, 'hero']];

// 原機的材質（顏色在模型包裡）；RD／RE 的材質整組來自 CAD 的材質表
const STD_MATS = {
  red: { roughness: 0.38, metalness: 0.1, clearcoat: 0.7, clearcoatRoughness: 0.25 },
  rubber: { roughness: 0.92, metalness: 0 },
  blacksteel: { roughness: 0.5, metalness: 0.45 },
  plastic: { roughness: 0.62, metalness: 0.05 },
  castiron: { roughness: 0.7, metalness: 0.5 },
  zinc: { roughness: 0.34, metalness: 0.9 },
  steel: { roughness: 0.3, metalness: 0.9 },
  brass: { roughness: 0.34, metalness: 0.9 },
  yellow: { roughness: 0.55, metalness: 0 },
  amber: { roughness: 0.2, metalness: 0, transparent: true, opacity: 0.88, emissive: 0xff8a00, emissiveIntensity: 0.35 },
  green: { roughness: 0.4, metalness: 0 },
  estop: { roughness: 0.4, metalness: 0 },
  blue: { roughness: 0.3, metalness: 0.1 },
};

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const easeInOut = (k) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
const fall = (k) => { // 落地：加速下墜 + 一次小彈跳
  if (k < 0.72) return (k / 0.72) ** 2;
  const b = (k - 0.72) / 0.28;
  return 1 - 0.07 * Math.sin(Math.PI * b);
};
const cadVec = (v) => new THREE.Vector3(v[0] * MM, v[2] * MM, -v[1] * MM); // CAD (X前,Y左,Z上) → three (x前,y上,z右)

const $ = (s) => document.querySelector(s);
const app = $('#app');
const stage = $('#stage');
let run = null; // 沙崙賽道測試模式（run.js）
const canvas = $('#gl');

// ---------------------------------------------------------------- 攝影棚
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.55;
const FOV = 30;
const camera = new THREE.PerspectiveCamera(FOV, 1, 0.05, 60);
const key = new THREE.DirectionalLight(0xffffff, 2.6);
key.position.set(-2.2, 4.6, 2.6);
key.castShadow = true;
key.shadow.mapSize.set(2048, 2048);
Object.assign(key.shadow.camera, { left: -2.6, right: 2.6, top: 2.6, bottom: -2.6, near: 0.5, far: 12 });
key.shadow.bias = -0.0004;
key.shadow.normalBias = 0.006;
key.shadow.radius = 5;
scene.add(key, new THREE.HemisphereLight(0xffffff, 0xd9dcdc, 0.7));
const floor = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), new THREE.ShadowMaterial({ opacity: 0.2 }));
floor.rotation.x = -Math.PI / 2;
floor.receiveShadow = true;
scene.add(floor);

const root = new THREE.Group();
scene.add(root);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.maxPolarAngle = Math.PI * 0.495;
controls.minDistance = 0.8;
controls.maxDistance = 14;

// ---------------------------------------------------------------- 車與零件
const garage = {};
let car = null;      // 目前這台車：模型（models.js）＋顯示資料（carinfo.js）
let parts = [];
let LAYERS = [];
let AXIS = new THREE.Vector3(); // 刀軸
const S = { mode: 'built', auto: true, still: false, variant: 'std', tourT0: 0, lastInput: -1e9, cutT0: -1e9, spin: null, cam: null, camName: 'hero', fired: 0 };
const now = () => performance.now() / 1000;

const matCache = {};
function materialFor(id) {
  const table = MODELS.cars[id].mats;
  if (id === 'std') return (k) => (matCache[`s:${k}`] ??= new THREE.MeshPhysicalMaterial({ color: new THREE.Color().setRGB(...table[k], THREE.SRGBColorSpace), ...STD_MATS[k] }));
  return (k) => (matCache[`r:${k}`] ??= (() => {
    const [r, g, b, metalness, roughness, a] = table[k];
    return new THREE.MeshStandardMaterial({ color: new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace), metalness, roughness, transparent: a < 1, opacity: a, depthWrite: a >= 0.5 });
  })());
}

function getCar(id) {
  if (garage[id]) return garage[id];
  const model = buildCar(id, materialFor(id));
  const info = CARS.find((c) => c.id === id);
  const layers = model.def.layers;
  const exBox = new THREE.Box3();
  for (const p of model.parts) {
    // 平鋪姿態：最薄的方向朝上、最長的方向沿著排
    const ext = [p.size.x, p.size.y, p.size.z];
    const [s, m, l] = [0, 1, 2].sort((a, b) => ext[a] - ext[b]);
    const e = [0, 0, 0, 0, 0, 0, 0, 0, 0]; // row-major 3×3：world ← local
    e[0 * 3 + l] = 1; e[1 * 3 + s] = 1; e[2 * 3 + m] = 1;
    const det = e[0] * (e[4] * e[8] - e[5] * e[7]) - e[1] * (e[3] * e[8] - e[5] * e[6]) + e[2] * (e[3] * e[7] - e[4] * e[6]);
    if (det < 0) e[2 * 3 + m] = -1;
    const flatQ = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().set(e[0], e[1], e[2], 0, e[3], e[4], e[5], 0, e[6], e[7], e[8], 0, 0, 0, 0, 1));
    Object.assign(p, {
      layer: layers.findIndex((x) => x.id === p.meta.layer), ex: p.home.clone().add(cadVec(p.meta.ex)), flatQ, foot: [ext[l], ext[m], ext[s]], flat: new THREE.Vector3(),
      tw: null, dest: 'home', flash: -1e9, lit: false, rides: !!p.meta.rides, spins: p.meta.kind === 'blade', variant: p.meta.variant ?? 'std',
    });
    if (p.variant === 'std') exBox.expandByPoint(p.ex.clone().addScaledVector(p.size, 0.5)).expandByPoint(p.ex.clone().addScaledVector(p.size, -0.5));
  }
  return (garage[id] = { ...model, info, layers, exBox, axis: cadVec([...model.def.blade_axis, 0]) });
}

const active = () => parts.filter((p) => p.variant === S.variant || p.variant === 'std' && !(S.variant === 'plow' && p.meta.id.startsWith('bumper')));

// 平鋪排版：一層一組、由大到小排成列，整體比例跟著可用畫面走
let flatBox = { w: 2, d: 2 };
function layoutFlat() {
  const list = active();
  const gap = 0.035;
  const area = list.reduce((a, p) => a + (p.foot[0] + gap) * (p.foot[1] + gap), 0);
  const W = Math.max(0.95, Math.sqrt(area * clamp(view.aspect, 0.55, 2.1) * 1.45));
  let z = 0;
  let maxX = 0;
  LAYERS.forEach((_, li) => {
    const row = list.filter((p) => p.layer === li).sort((a, b) => b.foot[1] - a.foot[1] || b.foot[0] - a.foot[0]);
    let x = 0;
    let depth = 0;
    for (const p of row) {
      if (x > 0 && x + p.foot[0] > W) { z += depth + gap; x = 0; depth = 0; }
      p.flat.set(x + p.foot[0] / 2, p.foot[2] / 2, z + p.foot[1] / 2);
      x += p.foot[0] + gap;
      depth = Math.max(depth, p.foot[1]);
      maxX = Math.max(maxX, x - gap);
    }
    z += depth + gap * 2.2;
  });
  const D = z - gap * 2.2;
  for (const p of list) { p.flat.x -= maxX / 2; p.flat.z -= D / 2; }
  flatBox = { w: maxX, d: D };
}

// ---------------------------------------------------------------- 動作
function send(p, dest, t0, dur, { arc = 0, ease = easeInOut } = {}) {
  const to = dest === 'home' ? p.home : dest === 'ex' ? p.ex : p.flat;
  p.tw = { p0: p.mesh.position.clone(), q0: p.mesh.quaternion.clone(), p1: to.clone(), q1: dest === 'floor' ? p.flatQ.clone() : new THREE.Quaternion(), t0, dur, arc, ease, snap: dest === 'home' };
  p.dest = dest;
}
const ordered = (reverse) => active().slice().sort((a, b) => (a.layer - b.layer || a.index - b.index) * (reverse ? -1 : 1));

const ACT = {
  hero() {
    if (S.mode !== 'built') ACT.assemble();
    flyTo('hero', 1.4);
  },
  drop() {
    layoutFlat();
    const t = now();
    ordered(true).forEach((p, i, a) => send(p, 'floor', t + (i / a.length) * 0.9, 0.75 + 0.25 * Math.random(), { arc: 0.1, ease: fall }));
    setSpin(Math.round(root.rotation.y / (2 * Math.PI)) * 2 * Math.PI, 0.8);
    S.mode = 'flat';
    flyTo('flat', 1.5);
  },
  build() {
    if (S.mode !== 'flat') { ACT.drop(); setTimeout(() => S.mode === 'flat' && ACT.build(), 1900); return; }
    const t = now();
    const list = ordered(false);
    const step = 5.6 / list.length;
    list.forEach((p, i) => send(p, 'home', t + i * step, 0.8, { arc: 0.28 }));
    S.mode = 'built';
    flyTo('build', 5.2);
  },
  cut() {
    if (S.mode !== 'built') return;
    S.cutT0 = Math.max(now(), ...parts.map((p) => (p.tw ? p.tw.t0 + p.tw.dur : 0)));
    flyTo('cut', 1.2);
  },
  teardown() {
    const t = now();
    ordered(true).forEach((p) => send(p, 'ex', t + 0.15 + (LAYERS.length - 1 - p.layer) * 0.09, 1.5, { arc: S.mode === 'flat' ? 0.2 : 0 }));
    S.mode = 'exploded';
    setSpin(root.rotation.y + THREE.MathUtils.degToRad(330), 4.6, 0.2);
    flyTo('teardown', 1.4);
  },
  assemble() {
    if (S.mode === 'built') return;
    const t = now();
    if (S.mode === 'flat') ordered(false).forEach((p, i, a) => send(p, 'home', t + (i / a.length) * 1.4, 0.8, { arc: 0.28 }));
    else ordered(false).forEach((p) => send(p, 'home', t + p.layer * 0.07, 1.0));
    S.mode = 'built';
    setSpin(Math.round(root.rotation.y / (2 * Math.PI) + 0.4) * 2 * Math.PI, 1.6);
    flyTo('hero', 1.6);
  },
};

function setSpin(to, dur, delay = 0) { S.spin = { a0: root.rotation.y, a1: to, t0: now() + delay, dur }; }

function press(act, byUser) {
  if (byUser) { S.lastInput = now(); if (S.auto) setAuto(false); }
  ACT[act]?.();
  for (const b of document.querySelectorAll('[data-act]')) b.classList.toggle('on', b.dataset.act === act);
}

function setAuto(on) {
  S.auto = on;
  $('#auto').setAttribute('aria-pressed', on);
  if (on) { S.tourT0 = now(); S.fired = 0; if (S.mode !== 'built') ACT.assemble(); flyTo('hero', 1.2); }
}

function setVariant(v) {
  S.variant = v;
  for (const p of parts) p.mesh.visible = active().includes(p);
  $('#variant').setAttribute('aria-pressed', v === 'plow');
  $('#variant b').textContent = v === 'plow' ? '推雪鏟' : '保險桿';
  if (S.mode === 'flat') { layoutFlat(); const t = now(); active().forEach((p) => send(p, 'floor', t, 0.5)); flyTo('flat', 0.8); }
  else for (const p of active()) if (!p.tw) { p.mesh.position.copy(S.mode === 'exploded' ? p.ex : p.home); p.mesh.quaternion.identity(); p.dest = S.mode === 'exploded' ? 'ex' : 'home'; }
}

// 換車：組裝頁換模型與規格卡；在賽道上的話連模擬一起換
function setCar(id, byUser) {
  if (byUser) { S.lastInput = now(); if (S.auto && !run?.on) setAuto(false); }
  if (car?.id === id) return;
  if (car) root.remove(car.root);
  car = getCar(id);
  parts = car.parts;
  LAYERS = car.layers;
  AXIS = car.axis;
  root.add(car.root);
  Object.assign(S, { variant: 'std', mode: 'built', spin: null, cutT0: -1e9 });
  for (const p of parts) { p.tw = null; p.dest = 'home'; p.mesh.position.copy(p.home); p.mesh.quaternion.identity(); p.mesh.visible = p.variant === 'std'; }
  car.setTravel(0, 0);
  fillHud();
  if (run?.on) run.selectCar(car);
  else { root.rotation.set(0, 0, 0); resize(); if (S.auto) { S.tourT0 = now(); S.fired = 0; } }
}

// ---------------------------------------------------------------- 鏡頭
const view = { aspect: 1, top: 0, bottom: 0, side: 0, w: 1, h: 1 };
function fitDist(w, h, pad = 1.12) { // 讓寬 w、高 h 的畫面落在 HUD 以外的可用區
  const tv = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
  const fh = (view.h - view.top - view.bottom) / view.h;
  const fw = (view.w - 2 * view.side) / view.w;
  return pad * Math.max(h / (2 * tv * fh), w / (2 * tv * camera.aspect * fw));
}
function shot(name) {
  const dir = (x, y, z) => new THREE.Vector3(x, y, z).normalize();
  const { L, H } = car.size;
  if (name === 'flat') {
    const d = fitDist(flatBox.w, flatBox.d * 0.97);
    return { pos: new THREE.Vector3(0, d, d * 0.2), tgt: new THREE.Vector3(0, 0, 0) };
  }
  if (name === 'teardown') {                  // 分解後的整體範圍
    const c = car.exBox.getCenter(new THREE.Vector3());
    const s = car.exBox.getSize(new THREE.Vector3());
    const tgt = new THREE.Vector3(c.x, c.y, 0);
    return { pos: tgt.clone().addScaledVector(dir(-0.62, 0.3, 0.72), fitDist(Math.hypot(s.x, s.z) * 0.9, s.y * 1.25)), tgt };
  }
  if (name === 'cut') {
    const tgt = new THREE.Vector3(0.09 * L, 0.2, 0);
    return { pos: tgt.clone().addScaledVector(dir(0.8, 0.2, 0.56), fitDist(1.47 * L, 0.62)), tgt };
  }
  if (name === 'build') {
    const tgt = new THREE.Vector3(0, 0.1, 0); // 斜上方俯視：地上的零件與正在長出來的機體都在畫面裡
    return { pos: tgt.clone().addScaledVector(dir(-0.3, 0.8, 0.52), fitDist(Math.max(1.5 * L, flatBox.w), Math.max(1.3 * L, flatBox.d * 0.82))), tgt };
  }
  const tgt = new THREE.Vector3(0, 0.45 * H, 0);
  return { pos: tgt.clone().addScaledVector(dir(-0.6, 0.4, 0.69), fitDist(1.52 * L, 1.71 * H)), tgt };
}
function flyTo(name, dur) {
  const to = shot(name);
  S.camName = name;
  S.cam = { p0: camera.position.clone(), g0: controls.target.clone(), p1: to.pos, g1: to.tgt, t0: now(), dur };
}

function resize() {
  const w = stage.clientWidth;
  const h = stage.clientHeight;
  if (run?.on) { // 賽道模式：畫面不用避開 HUD
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.clearViewOffset();
    camera.updateProjectionMatrix();
    return;
  }
  const wide = w >= 900;
  const box = (s) => $(s).getBoundingClientRect();
  const s0 = stage.getBoundingClientRect();
  Object.assign(view, {
    w, h, top: (wide ? box('#head') : box('#bom')).bottom - s0.top + 10,
    bottom: s0.bottom - (wide ? box('#dock') : box('#cards')).top + 10,
    side: wide ? box('#bom').width + 28 : 0,
  });
  view.aspect = (w - 2 * view.side) / Math.max(1, h - view.top - view.bottom);
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.setViewOffset(w, h, 0, -(view.top - view.bottom) / 2, w, h);
  camera.updateProjectionMatrix();
  if (S.mode === 'flat') { layoutFlat(); for (const p of active()) if (!p.tw) p.mesh.position.copy(p.flat); }
  if (parts.length) flyTo(S.camName, 0.01);
}

// ---------------------------------------------------------------- HUD
function initHud() {
  for (const b of document.querySelectorAll('[data-act]')) b.addEventListener('click', () => press(b.dataset.act, true));
  for (const b of document.querySelectorAll('button[data-car]')) b.addEventListener('click', () => setCar(b.dataset.car, true));
  $('#auto').addEventListener('click', () => { S.lastInput = now(); setAuto(!S.auto); });
  $('#variant').addEventListener('click', () => { S.lastInput = now(); if (S.auto) setAuto(false); setVariant(S.variant === 'std' ? 'plow' : 'std'); });
  for (const ev of ['pointerdown', 'wheel', 'keydown']) canvas.addEventListener(ev, () => { S.lastInput = now(); if (S.auto) setAuto(false); }, { passive: true });
}
const hudCache = {};
// 換車後重填：機名、組裝層清單、規格卡、註記
function fillHud() {
  for (const k of Object.keys(hudCache)) delete hudCache[k];
  const info = car.info;
  $('h1').textContent = info.title;
  $('.kicker').textContent = info.kicker;
  $('#carNote0').textContent = info.note;
  $('#variant').hidden = car.id !== 'std';
  for (const b of document.querySelectorAll('button[data-car]')) b.setAttribute('aria-pressed', b.dataset.car === car.id);
  $('#bom ol').innerHTML = LAYERS.map((l, i) => `<li data-l="${i}"><i>${i + 1}</i><span>${l.zh}<small>${l.en}</small></span><b></b><u><s></s></u></li>`).join('');
  $('#cards').innerHTML = info.cards.map((c) => `<div class="card" data-on="${c.on.join(',')}"><small>${c.k}</small><strong>${c.cuth ? '<span id="cuth">80</span>' : c.v}<em>${c.u}</em></strong><p>${c.p}</p></div>`).join('');
}
function setText(sel, v) { if (hudCache[sel] !== v) { hudCache[sel] = v; $(sel).textContent = v; } }
function updateHud(cutH) {
  const list = active();
  const per = LAYERS.map(() => [0, 0]);
  let placed = 0;
  for (const p of list) {
    per[p.layer][1]++;
    if (p.dest === 'home' && !p.tw) { per[p.layer][0]++; placed++; }
  }
  setText('#count b', String(placed).padStart(3, '0'));
  setText('#count span', `/ ${list.length}`);
  per.forEach(([a, n], i) => {
    const li = $(`#bom li[data-l="${i}"]`);
    const txt = `${a}/${n}`;
    if (li.dataset.v === txt) return;
    li.dataset.v = txt;
    li.querySelector('b').textContent = txt;
    li.querySelector('s').style.width = `${(100 * a) / n}%`;
    li.classList.toggle('done', a === n);
  });
  const done = (id) => { const i = LAYERS.findIndex((l) => l.id === id); return i < 0 || per[i][0] === per[i][1]; };
  for (const c of document.querySelectorAll('.card')) c.classList.toggle('lit', c.dataset.on.split(',').every(done));
  setText('#cuth', String(Math.round(cutH)));
  const cur = per.findIndex(([a, n]) => a < n);
  setText('#now', cur < 0 ? '組裝完成 · ASSEMBLED' : `${cur + 1} · ${LAYERS[cur].zh}`);
}

// ---------------------------------------------------------------- 每一格
const _p = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
function frame() {
  const t = now();
  if (run.on) { run.frame(t); renderer.render(scene, camera); requestAnimationFrame(frame); return; }
  if (!S.auto && !S.still && t - S.lastInput > IDLE_BACK) setAuto(true);
  if (S.auto) {
    const tt = t - S.tourT0;
    if (tt >= TOUR) { S.tourT0 = t; S.fired = 0; }
    else while (S.fired < SCRIPT.length && tt >= SCRIPT[S.fired][0]) press(SCRIPT[S.fired++][1], false);
  }

  // 割草高度：80 → 150 → 30 → 80 mm，刀片轉動，刀盤外殼變透明
  const ck = clamp((t - S.cutT0) / 3.1);
  const cutOn = ck > 0 && ck < 1 && S.mode === 'built';
  const cutH = cutOn ? SPEC.cut_h_model + (ck < 0.3 ? (SPEC.cut_h[1] - SPEC.cut_h_model) * easeInOut(ck / 0.3) : ck < 0.75 ? SPEC.cut_h[1] - SPEC.cut_h_model + (SPEC.cut_h[0] - SPEC.cut_h[1]) * easeInOut((ck - 0.3) / 0.45) : (SPEC.cut_h[0] - SPEC.cut_h_model) * (1 - easeInOut((ck - 0.75) / 0.25))) : SPEC.cut_h_model;
  const lift = (cutH - SPEC.cut_h_model) * MM;
  const bladeA = cutOn ? 26 * Math.sin(Math.PI * ck) ** 2 * (t - S.cutT0) : 0;

  for (const p of parts) {
    const w = p.tw;
    if (w) {
      const k = clamp((t - w.t0) / w.dur);
      const e = w.ease(k);
      p.mesh.position.lerpVectors(w.p0, w.p1, e);
      p.mesh.position.y += w.arc * Math.sin(Math.PI * k);
      p.mesh.quaternion.slerpQuaternions(w.q0, w.q1, easeInOut(k));
      if (k >= 1) { p.tw = null; if (w.snap) p.flash = t; }
    } else if (p.dest === 'home') {
      p.mesh.position.copy(p.home);
      p.mesh.quaternion.identity();
      if (cutOn && p.rides) p.mesh.position.y += lift;
      if (cutOn && p.spins) {
        _p.copy(p.home).sub(AXIS).applyAxisAngle(UP, bladeA).add(AXIS);
        p.mesh.position.set(_p.x, p.home.y + lift, _p.z);
        p.mesh.quaternion.setFromAxisAngle(UP, bladeA);
      }
    }
    const f = clamp(1 - (t - p.flash) / 0.4); // 到位時的青色閃一下
    if (f > 0 || p.lit) {
      p.lit = f > 0;
      for (const m of p.mats) { m.emissive.setRGB(0.15 * f, 0.81 * f, 0.88 * f); m.emissiveIntensity = f * 0.9; }
    }
    if (p.meta.id === 'deck' && p.clear !== cutOn) {
      p.clear = cutOn;
      for (const m of p.mats) { m.transparent = cutOn; m.opacity = cutOn ? 0.28 : 1; m.needsUpdate = true; }
      for (const k of p.kids) k.castShadow = !cutOn;
    }
  }

  if (S.spin) {
    const k = clamp((t - S.spin.t0) / S.spin.dur);
    root.rotation.y = S.spin.a0 + (S.spin.a1 - S.spin.a0) * easeInOut(k);
    if (k >= 1) S.spin = null;
  }
  if (S.cam) {
    const k = clamp((t - S.cam.t0) / S.cam.dur);
    const e = easeInOut(k);
    camera.position.lerpVectors(S.cam.p0, S.cam.p1, e);
    controls.target.lerpVectors(S.cam.g0, S.cam.g1, e);
    if (k >= 1) S.cam = null;
  } else if (S.auto && S.mode === 'built' && !S.spin) {
    root.rotation.y += 0.0016; // 導覽時慢慢轉
  }
  controls.update();
  updateHud(cutH);
  renderer.render(scene, camera);
  if (!S.started) { S.started = true; S.tourT0 = now(); } // 第一格（含著色器編譯）畫完才開始算導覽時間
  requestAnimationFrame(frame);
}

// 組裝 ↔ 沙崙賽道測試
function setPage(toRun) {
  app.classList.toggle('run', toRun);
  $('#run').hidden = !toRun;
  for (const b of document.querySelectorAll('[data-act]')) b.classList.remove('on');
  Object.assign(S, { auto: false, spin: null, cam: null, mode: 'built', camName: 'hero', lastInput: now(), cutT0: -1e9 });
  $('#auto').setAttribute('aria-pressed', false);
  setVariant('std');
  for (const p of parts) { p.tw = null; p.dest = 'home'; p.mesh.position.copy(p.home); p.mesh.quaternion.identity(); for (const m of p.mats) m.emissive.setRGB(0, 0, 0); }
  if (toRun) run.enter(car); else { run.leave(); car.setTravel(0, 0); }
  resize();
}

initHud();
run = createRun({ scene, camera, controls, root, key, floor, stage });
setCar('std');
$('#goRun').addEventListener('click', () => setPage(true));
$('#backBuild').addEventListener('click', () => setPage(false));
resize();
new ResizeObserver(resize).observe(stage);
S.still = matchMedia('(prefers-reduced-motion: reduce)').matches; // 減少動態時不自動播放
S.auto = !S.still;
S.tourT0 = now();
$('#auto').setAttribute('aria-pressed', S.auto);
camera.position.copy(shot('hero').pos);
controls.target.copy(shot('hero').tgt);
stage.classList.add('ready');
window.SIM = { press: (a) => press(a, true), setAuto, setVariant, setPage, setCar, run, state: S, get parts() { return parts; }, get car() { return car; } };
frame();
