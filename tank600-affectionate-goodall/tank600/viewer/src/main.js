// 沙崙賽道 x KY ROVER — 五台履帶車的單頁展示（snapfit 式的呈現手法）：零件散落在地 → SNAPFIT 逐層組裝 → 分解轉盤 → 復位。
// 五台車可以切換：TANK600 原機、TANK600-RD 汽油款、TANK600-RE 電動款、KY ROVER-01 的兩個設計版本（模型包見 models.js）。
// 右側（手機上是可收合的面板）是「組件說明」：依組裝層列出零件的名稱、數量、規格與來源，點一列會在模型上標出來。
// 放著不動會自動導覽 24.5 秒；任何點按交給使用者，25 秒沒動作再交回導覽。
// 「開上沙崙賽道」切到 run.js 的動力學模擬。

import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { MODELS, DEFS, POSES, buildCar } from './models.js';
import { CARS } from './carinfo.js';
import { createRun } from './run.js';
import { initDocs } from './docs.js';
import { carGlb } from './export_glb.js';
import { createGrab } from './grab.js';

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
const S = { page: 'build', mode: 'built', auto: true, still: false, variant: 'std', pose: 0, tourT0: 0, lastInput: -1e9, cutT0: -1e9, spin: null, cam: null, camName: 'hero', fired: 0 };
const now = () => performance.now() / 1000;

const matCache = {};
function materialFor(id) {
  const table = DEFS[id].mats;
  if (id === 'std') return (k) => (matCache[`s:${k}`] ??= new THREE.MeshPhysicalMaterial({ color: new THREE.Color().setRGB(...table[k], THREE.SRGBColorSpace), ...STD_MATS[k] }));
  const ns = 'rkm'[DEFS[id].pack];                         // 兩台 KY 共用一套材質，RD／RE 共用一套，M4 自己一套
  return (k) => (matCache[`${ns}:${k}`] ??= (() => {
    if (!table[k]) return new THREE.MeshStandardMaterial({ color: 0x222325, roughness: 0.9 });   // 履帶橡膠
    const [r, g, b, metalness, roughness, a, glow] = table[k];
    const m = new THREE.MeshStandardMaterial({ color: new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace), metalness, roughness, transparent: a < 1, opacity: a, depthWrite: a >= 0.5 });
    if (glow) { m.emissive.copy(m.color); m.emissiveIntensity = glow; m.userData.glow = glow; }   // 燈條、指示燈
    return m;
  })());
}

function getCar(id) {
  if (garage[id]) return garage[id];
  const model = buildCar(id, materialFor(id));
  const info = CARS.find((c) => c.id === id);
  const layers = model.def.layers;
  const exBox = new THREE.Box3();
  for (const p of model.parts) {
    p.mesh.userData.part = p;                    // 點到網格時找回是哪個零件（grab.js）
    // 平鋪姿態：最薄的方向朝上、最長的方向沿著排
    const ext = [p.size.x, p.size.y, p.size.z];
    const [s, m, l] = [0, 1, 2].sort((a, b) => ext[a] - ext[b]);
    const e = [0, 0, 0, 0, 0, 0, 0, 0, 0]; // row-major 3×3：world ← local
    e[0 * 3 + l] = 1; e[1 * 3 + s] = 1; e[2 * 3 + m] = 1;
    const det = e[0] * (e[4] * e[8] - e[5] * e[7]) - e[1] * (e[3] * e[8] - e[5] * e[6]) + e[2] * (e[3] * e[7] - e[4] * e[6]);
    if (det < 0) e[2 * 3 + m] = -1;
    const flatQ = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().set(e[0], e[1], e[2], 0, e[3], e[4], e[5], 0, e[6], e[7], e[8], 0, 0, 0, 0, 1));
    Object.assign(p, {
      layer: layers.findIndex((x) => x.id === p.meta.layer), ex: p.home.clone().add(p.exVec || cadVec(p.meta.ex)), flatQ, foot: [ext[l], ext[m], ext[s]], flat: new THREE.Vector3(),
      tw: null, dest: 'home', flash: -1e9, mark: -1e9, lit: false, rides: !!p.meta.rides, spins: p.meta.kind === 'blade', variant: p.meta.variant ?? 'std',
    });
    if (p.variant === 'std') exBox.expandByPoint(p.ex.clone().addScaledVector(p.size, 0.5)).expandByPoint(p.ex.clone().addScaledVector(p.size, -0.5));
  }
  // 零件表：每一項對應到模型上的哪些組件
  const bom = model.def.bom.map((b, i) => ({ ...b, index: i, layer: layers.findIndex((x) => x.id === b.layer), parts: model.parts.filter((p) => p.meta.b === i) }));
  return (garage[id] = { ...model, info, layers, bom, exBox, axis: cadVec([...model.def.blade_axis, 0]) });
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
    S.pose = 0;
    poseLabel();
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
    if (car.poses) { setPose((S.pose + 1) % car.poses.length); return; }   // M4 沒有刀盤，這顆鈕改成切換形態
    S.cutT0 = Math.max(now(), ...parts.map((p) => (p.tw ? p.tw.t0 + p.tw.dur : 0)));
    flyTo('cut', 1.2);
  },
  teardown() {
    S.pose = 0;
    poseLabel();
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

// M4 的形態：車行／飛行／匍匐／站立。實際的姿態在 frame() 裡慢慢靠過去
const poseNow = { ...POSES[0] };
function setPose(i) {
  S.pose = i;
  poseLabel();
  flyTo('hero', 1.2);
}
function poseLabel() {
  const b = document.querySelector('[data-act="cut"]');
  const p = car.poses?.[S.pose];
  b.innerHTML = p ? `<small>MORPH</small><b>${p.zh}</b>` : '<small>CUT</small><b>割高</b>';
}

function setSpin(to, dur, delay = 0) { S.spin = { a0: root.rotation.y, a1: to, t0: now() + delay, dur }; }

function press(act, byUser) {
  if (byUser) { S.lastInput = now(); if (S.auto) setAuto(false); }
  grab.reset();
  ACT[act]?.();
  showPick();
  for (const b of document.querySelectorAll('[data-act]')) b.classList.toggle('on', b.dataset.act === act);
}

function setAuto(on) {
  S.auto = on;
  $('#auto').setAttribute('aria-pressed', on);
  if (on) { grab.reset(); putBack(); S.tourT0 = now(); S.fired = 0; if (S.mode !== 'built') ACT.assemble(); flyTo('hero', 1.2); }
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
  grab?.reset();
  if (car) root.remove(car.root);
  car = getCar(id);
  parts = car.parts;
  LAYERS = car.layers;
  AXIS = car.axis;
  root.add(car.root);
  Object.assign(S, { variant: 'std', mode: 'built', spin: null, cutT0: -1e9, pose: 0, camName: 'hero' });   // 換車後是組裝完成的姿態，鏡頭也回到全機（導覽到散落時換車，原本會沿用俯視的遠鏡頭）
  Object.assign(poseNow, POSES[0]);
  for (const p of parts) { p.tw = null; p.dest = 'home'; p.mesh.position.copy(p.home); p.mesh.quaternion.identity(); p.mesh.visible = p.variant === 'std'; }
  car.setTravel(0, 0);
  fillHud();
  fillInfo();
  if (run?.on) run.selectCar(car);
  else { root.rotation.set(0, 0, 0); resize(); if (S.auto) { S.tourT0 = now(); S.fired = 0; } }
}

// ---------------------------------------------------------------- 鏡頭
const view = { aspect: 1, top: 0, bottom: 0, right: 0, w: 1, h: 1 };
function fitDist(w, h, pad = 1.07) { // 讓寬 w、高 h 的畫面落在 HUD 以外的可用區
  const tv = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
  const fh = (view.h - view.top - view.bottom) / view.h;
  const fw = (view.w - view.right) / view.w;
  return pad * Math.max(h / (2 * tv * fh), w / (2 * tv * camera.aspect * fw));
}
function shot(name) {
  const dir = (x, y, z) => new THREE.Vector3(x, y, z).normalize();
  const ps = car.poses?.[S.pose].size;                 // M4 變形後外形不同，取景跟著換
  const { L, W, H } = ps ? { L: ps.L * MM, W: ps.W * MM, H: ps.H * MM } : car.size;
  if (name === 'flat') {
    const d = fitDist(flatBox.w, flatBox.d * 0.97);
    return { pos: new THREE.Vector3(0, d, d * 0.2), tgt: new THREE.Vector3(0, 0, 0) };
  }
  if (name === 'teardown') {                  // 分解後的整體範圍
    const c = car.exBox.getCenter(new THREE.Vector3());
    const s = car.exBox.getSize(new THREE.Vector3());
    const tgt = new THREE.Vector3(c.x, c.y, 0);
    return { pos: tgt.clone().addScaledVector(dir(-0.62, 0.3, 0.72), fitDist(Math.hypot(s.x, s.z) * 0.9, s.y * 1.25, 1.2)), tgt };
  }
  if (name === 'cut') {
    const tgt = new THREE.Vector3(0.09 * L, 0.2, 0);
    return { pos: tgt.clone().addScaledVector(dir(0.8, 0.2, 0.56), fitDist(1.47 * L, 0.62)), tgt };
  }
  if (name === 'build') {
    const tgt = new THREE.Vector3(0, 0.1, 0); // 斜上方俯視：地上的零件與正在長出來的機體都在畫面裡
    return { pos: tgt.clone().addScaledVector(dir(-0.3, 0.8, 0.52), fitDist(Math.max(1.5 * L, flatBox.w), Math.max(1.3 * L, flatBox.d * 0.82))), tgt };
  }
  const tgt = new THREE.Vector3((ps?.cx ?? 0) * MM, 0.45 * H, 0);
  // 全機：寬度用這個視角下車身實際投影的寬（長、寬各佔多少），不再一律抓 1.52 倍車長，長車才不會被縮得太小
  return { pos: tgt.clone().addScaledVector(dir(-0.6, 0.4, 0.69), fitDist((0.755 * L + 0.656 * W) * 1.06, 1.82 * H)), tgt };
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
  const wide = matchMedia('(min-width: 900px)').matches;   // 和樣式表同一個斷點（寬螢幕時右邊多一欄面板，舞台本身不到 900）
  const box = (s) => $(s).getBoundingClientRect();
  const s0 = stage.getBoundingClientRect();
  Object.assign(view, {
    w, h, top: (wide ? box('#head') : box('#bom')).bottom - s0.top + 10,
    bottom: s0.bottom - box(wide || !$('#cards').getClientRects().length ? '#dock' : '#cards').top + 10,   // 視窗矮時規格卡會被樣式藏起來（量不到位置），改以按鈕區為下緣
    right: wide ? box('#cards').width + 28 : 0,          // 寬螢幕：規格卡佔住舞台右邊，模型放在左邊剩下的區域正中
  });
  view.aspect = (w - view.right) / Math.max(1, h - view.top - view.bottom);
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.setViewOffset(w, h, view.right / 2, -(view.top - view.bottom) / 2, w, h);
  camera.updateProjectionMatrix();
  if (S.mode === 'flat') { layoutFlat(); for (const p of active()) if (!p.tw) p.mesh.position.copy(p.flat); }
  if (parts.length) flyTo(S.camName, 0.01);
}

// ---------------------------------------------------------------- HUD
function initHud() {
  for (const b of document.querySelectorAll('[data-act]')) b.addEventListener('click', () => press(b.dataset.act, true));
  for (const b of document.querySelectorAll('button[data-car]')) b.addEventListener('click', () => setCar(b.dataset.car, true));
  $('#auto').addEventListener('click', () => { S.lastInput = now(); setAuto(!S.auto); });
  const toggleInfo = (on) => { app.classList.toggle('info', on); $('#infoBtn').setAttribute('aria-pressed', on); };
  $('#infoBtn').addEventListener('click', () => { S.lastInput = now(); if (S.auto) setAuto(false); toggleInfo(!app.classList.contains('info')); });
  $('#infoClose').addEventListener('click', () => toggleInfo(false));
  $('#variant').addEventListener('click', () => { S.lastInput = now(); if (S.auto) setAuto(false); setVariant(S.variant === 'std' ? 'plow' : 'std'); });
  for (const ev of ['pointerdown', 'wheel', 'keydown']) canvas.addEventListener(ev, () => { S.lastInput = now(); if (S.auto) setAuto(false); }, { passive: true });
}
const hudCache = {};
// 換車後重填：機名、組裝層清單、規格卡、註記
function fillHud() {
  for (const k of Object.keys(hudCache)) delete hudCache[k];
  const info = car.info;
  $('#carTitle').textContent = info.title;
  $('#carKicker').textContent = info.kicker;
  $('#carNote0').textContent = info.note;
  $('#variant').hidden = car.id !== 'std';
  poseLabel();
  for (const b of document.querySelectorAll('button[data-car]')) b.setAttribute('aria-pressed', b.dataset.car === car.id);
  $('#bom ol').innerHTML = LAYERS.map((l, i) => `<li data-l="${i}"><i>${i + 1}</i><span>${l.zh}<small>${l.en}</small></span><b></b><u><s></s></u></li>`).join('');
  $('#cards').innerHTML = info.cards.map((c) => `<div class="card" data-on="${c.on.join(',')}"><small>${c.k}</small><strong>${c.cuth ? '<span id="cuth">80</span>' : c.v}<em>${c.u}</em></strong><p>${c.p}</p></div>`).join('');
}
// 組件說明：機體數據＋依組裝層展開的零件表。點一列，模型上對應的組件亮起來。
function fillInfo() {
  const { info, def, bom } = car;
  const P = info.P;
  $('#iMass').textContent = P.mass_kg.toFixed(0);
  $('#iCg').textContent = `${P.cg[0].toFixed(0)}／${P.cg[2].toFixed(0)}`;
  $('#iDims').textContent = `${def.size.L}×${def.size.W}×${def.size.H}`;
  $('#iParts').textContent = parts.filter((p) => p.variant === 'std').length;
  $('#iNote').textContent = info.note;
  const list = $('#bomList');
  list.textContent = '';
  LAYERS.forEach((l, li) => {
    const items = bom.filter((b) => b.layer === li && b.parts.length);
    if (!items.length) return;
    const d = document.createElement('details');
    d.dataset.layer = li;
    if (li === 0) d.open = true;
    const qty = items.reduce((a, b) => a + b.qty, 0);
    const kg = items.reduce((a, b) => a + b.mass * b.qty, 0);
    const sum = document.createElement('summary');
    sum.innerHTML = `<span class="ln">${li + 1}</span><span class="lt">${l.zh}</span><span class="lc">${qty} 件${kg ? `・${kg.toFixed(1)} kg` : ''}</span>`;
    d.appendChild(sum);
    for (const b of items) {
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'part';
      const src = b.src ? `<i class="src ${b.src === '採購' ? 'buy' : 'make'}">${b.src}</i>` : '';
      row.innerHTML = `<span class="pn"></span><span class="pq">×${b.qty}</span><span class="ps"></span>`;
      row.querySelector('.pn').textContent = b.name;
      row.querySelector('.pn').insertAdjacentHTML('beforeend', src);
      row.querySelector('.ps').textContent = b.spec;
      row.addEventListener('click', () => {
        S.lastInput = now();
        if (S.auto) setAuto(false);
        const t = now();
        for (const q of parts) q.mark = -1e9;
        for (const q of b.parts) q.mark = t;
        for (const r of list.querySelectorAll('.part.on')) r.classList.remove('on');
        row.classList.add('on');
      });
      d.appendChild(row);
    }
    list.appendChild(d);
  });
}
function setText(sel, v) { if (hudCache[sel] !== v) { hudCache[sel] = v; const el = $(sel); if (el) el.textContent = v; } }   // KY ROVER 沒有割草高度那張卡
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
  if (hudCache.cur !== cur) { hudCache.cur = cur; for (const d of document.querySelectorAll('#bomList details')) d.classList.toggle('cur', +d.dataset.layer === cur); }
}

// ---------------------------------------------------------------- 每一格
const _p = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
function frame() {
  const t = now();
  if (S.page === 'draw' || S.page === 'files') { requestAnimationFrame(frame); return; }      // 文件分頁：3D 畫面收起來，不必畫
  if (run.on) { run.frame(t); renderer.render(scene, camera); requestAnimationFrame(frame); return; }
  if (!S.auto && !S.still && t - S.lastInput > IDLE_BACK && !grab.busy) setAuto(true);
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
    const g = clamp(1 - (t - p.mark) / 2.6);   // 零件表點到的組件：亮綠色閃爍 2.6 秒
    if (f > 0 || g > 0 || p.lit) {
      p.lit = f > 0 || g > 0;
      const k = g > 0 ? 0.55 + 0.45 * Math.sin(t * 9) : 0;
      for (const m of p.mats) {
        if (g > 0) { m.emissive.setRGB(0, 0.75 * k, 0.5 * k); m.emissiveIntensity = 1; }
        else if (f > 0) { m.emissive.setRGB(0.15 * f, 0.81 * f, 0.88 * f); m.emissiveIntensity = f * 0.9; }
        else if (m.userData.glow) { m.emissive.copy(m.color); m.emissiveIntensity = m.userData.glow; }
        else m.emissive.setRGB(0, 0, 0);
      }
    }
    if (p.meta.id === 'deck' && p.clear !== cutOn) {
      p.clear = cutOn;
      for (const m of p.mats) { m.transparent = cutOn; m.opacity = cutOn ? 0.28 : 1; m.needsUpdate = true; }
      for (const k of p.kids) k.castShadow = !cutOn;
    }
  }

  if (car.poses) {
    const to = car.poses[S.mode === 'built' ? S.pose : 0];
    const k = 1 - Math.exp(-4.5 * Math.min(0.1, t - (S.poseT ?? t)));
    for (const f of ['ab', 'sw', 'lift', 'pitch', 'thrust', 'thrustF']) poseNow[f] += (to[f] - poseNow[f]) * k;
    car.setPose(poseNow, t);
  }
  S.poseT = t;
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
  grab.update();
  controls.update();
  updateHud(cutH);
  renderer.render(scene, camera);
  if (!S.started) { S.started = true; S.tourT0 = now(); } // 第一格（含著色器編譯）畫完才開始算導覽時間
  requestAnimationFrame(frame);
}

// 分頁：組裝（build）／沙崙賽道（run）／設計圖（draw）／3D 檔（files）
const PAGES = ['build', 'run', 'draw', 'files'];
function setPage(name) {
  if (name === true) name = 'run'; else if (name === false) name = 'build';
  if (!PAGES.includes(name) || name === S.page) return;
  grab.reset();
  const toRun = name === 'run';
  S.page = name;
  app.classList.toggle('run', toRun);
  app.classList.toggle('doc', name === 'draw' || name === 'files');
  $('#run').hidden = !toRun;
  $('#draw').hidden = name !== 'draw';
  $('#files').hidden = name !== 'files';
  for (const b of document.querySelectorAll('#tabs button')) b.setAttribute('aria-selected', b.dataset.page === name);
  try { if (location.hash.slice(1) !== name && (name !== 'build' || location.hash)) location.hash = name; } catch { /* 沒有網址列可寫也無妨 */ }
  for (const b of document.querySelectorAll('[data-act]')) b.classList.remove('on');
  Object.assign(S, { auto: false, spin: null, cam: null, mode: 'built', camName: 'hero', lastInput: now(), cutT0: -1e9 });
  $('#auto').setAttribute('aria-pressed', false);
  setVariant('std');
  for (const p of parts) { p.tw = null; p.dest = 'home'; p.mark = p.flash = -1e9; p.lit = true; p.mesh.position.copy(p.home); p.mesh.quaternion.identity(); }
  app.classList.remove('info');
  $('#infoBtn').setAttribute('aria-pressed', false);
  if (toRun && car.poses) { S.pose = 0; poseLabel(); Object.assign(poseNow, POSES[0]); car.setPose(poseNow); }   // M4 上賽道一律車行姿態
  if (toRun) run.enter(car); else if (run.on) { run.leave(); car.setLegs(null); car.setTravel(0, 0); car.setArms(car.def.armRest, car.def.armRest); }
  docs.open(name);
  resize();
}

// ---------------------------------------------------------------- 用手拿零件與整台車
function putBack() {                               // 被拿開的零件送回原位
  const t = now();
  for (const p of parts) if (p.dest === 'held' && p !== grab.looking) send(p, S.mode === 'exploded' ? 'ex' : S.mode === 'flat' ? 'floor' : 'home', t, 0.5);
}
function showPick() {                              // 畫面上方的小卡：手上拿著什麼、怎麼放回去
  const p = grab.looking;
  const held = parts.some((x) => x.dest === 'held' && x !== p);
  $('#pick').hidden = !(p || grab.car || held);
  let name = '零件已移動';
  let spec = '拖曳零件可以繼續移動，點一下拿到眼前細看';
  let back = '全部放回';
  if (p) {
    const b = car.def.bom?.[p.meta.b];
    p.flash = now();
    name = b?.name ?? p.meta.name ?? p.meta.id;
    spec = [b?.spec, b?.qty > 1 ? `全車 ${b.qty} 件` : '', '拖曳轉動・滾輪或兩指縮放'].filter(Boolean).join('｜');
    back = '放回去';
  } else if (grab.car) { name = '整台車已拿起'; spec = '拖曳車身可以往任何方向翻轉；點一下零件可以拿到眼前細看'; back = '放下'; }
  $('#pickName').textContent = name;
  $('#pickSpec').textContent = spec;
  $('#pickBack').textContent = back;
}
const grab = createGrab({
  canvas, camera, controls, root,
  parts: () => active(),
  carSize: () => car.size,
  enabled: () => S.page === 'build',
  whole: () => S.mode === 'built' && parts.every((p) => p.dest === 'home' && !p.tw),
  tween: (p, pos, quat, dest) => { p.tw = { p0: p.mesh.position.clone(), q0: p.mesh.quaternion.clone(), p1: pos, q1: quat, t0: now(), dur: 0.45, arc: 0, ease: easeInOut, snap: false }; p.dest = dest; },
  onChange: showPick,
});
$('#pickBack').addEventListener('click', () => { S.lastInput = now(); if (grab.looking) grab.unlook(); else if (grab.car) grab.setCar(false); else putBack(); showPick(); });

initHud();
run = createRun({ scene, camera, controls, root, key, floor, stage });
setCar('std');
// 3D 檔分頁的 GLB：另外做一台組裝完成的新模型來轉，不動畫面上那一台
const exportCar = (id) => carGlb(buildCar(id, materialFor(id)), CARS.find((c) => c.id === id).title);
const docs = initDocs({ showCar: (id) => { setCar(id, true); setPage('build'); }, exportCar });
$('#goRun').addEventListener('click', () => setPage('run'));
$('#backBuild').addEventListener('click', () => setPage('build'));
for (const b of document.querySelectorAll('#tabs button')) b.addEventListener('click', () => setPage(b.dataset.page));
const fromHash = () => setPage(location.hash.slice(1) || 'build');     // 網址的 #run、#draw、#files 直接開到那一頁
addEventListener('hashchange', fromHash);
resize();
new ResizeObserver(resize).observe(stage);
S.still = matchMedia('(prefers-reduced-motion: reduce)').matches; // 減少動態時不自動播放
S.auto = !S.still;
S.tourT0 = now();
$('#auto').setAttribute('aria-pressed', S.auto);
camera.position.copy(shot('hero').pos);
controls.target.copy(shot('hero').tgt);
stage.classList.add('ready');
fromHash();
window.SIM = { exportCar, grab, camera, info: () => renderer.info.render, press: (a) => press(a, true), setAuto, setVariant, setPage, setCar, run, state: S, get parts() { return parts; }, get car() { return car; },
  view(p, t) { camera.position.set(...p); controls.target.set(...t); controls.update(); } };   // 測試與截圖用：直接擺鏡頭
frame();
