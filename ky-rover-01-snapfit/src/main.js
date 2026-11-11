import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CSS2DRenderer, CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { buildRover, DESIGNS, LAYERS } from './parts.js';
import { buildRoute } from './course.js';
import { buildCourseMeshes } from './course3d.js';
import { createSim } from './sim.js';
import AERIAL from '../assets/shalun-aerial.jpg';

const $ = id => document.getElementById(id), rad = Math.PI / 180;
const view = $('view');
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
view.appendChild(renderer.domElement);
const lr = new CSS2DRenderer(); Object.assign(lr.domElement.style, { position: 'absolute', inset: '0', pointerEvents: 'none' }); view.appendChild(lr.domElement);
const camera = new THREE.PerspectiveCamera(40, 1, 0.05, 900);
const controls = new OrbitControls(camera, renderer.domElement); controls.enableDamping = true; controls.maxPolarAngle = Math.PI * 0.495;

const envMap = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture; // 讓金屬有東西可反射
// ================= 工作檯場景 =================
const studio = new THREE.Scene(); studio.background = new THREE.Color(0xdfe3de); studio.fog = new THREE.Fog(0xdfe3de, 14, 40); studio.environment = envMap; studio.environmentIntensity = 0.55;
function lights(scene, tx, tz, span) {
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8f84, 0.75));
  const sun = new THREE.DirectionalLight(0xffffff, 1.5); sun.position.set(tx - span * 0.35, span, tz + span * 0.7); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -span, right: span, top: span, bottom: -span, near: 0.5, far: span * 4 }); sun.shadow.bias = -0.0004;
  sun.target.position.set(tx, 0, tz); scene.add(sun, sun.target); return sun;
}
lights(studio, -0.6, 0, 4.2);
const floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.MeshStandardMaterial({ color: 0xd3d8d2, roughness: 0.95, envMapIntensity: 0 })); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; studio.add(floor);
const grid = new THREE.GridHelper(12, 24, 0xb4bbb4, 0xc6ccc5); grid.position.y = 0.002; studio.add(grid);
const STAND = new THREE.Vector3(1.25, 0.105, 0);

// ================= 賽道場景 =================
const course = new THREE.Scene(); course.background = new THREE.Color(0xbfd3dc); course.fog = new THREE.Fog(0xbfd3dc, 160, 420); course.environment = envMap; course.environmentIntensity = 0.45;
const sun2 = lights(course, 0, 0, 9);
const route = buildRoute(); const labels = [];
const stripeTex = (() => { const c = document.createElement('canvas'); c.width = 256; c.height = 32; const x = c.getContext('2d'); x.fillStyle = '#f2c500'; x.fillRect(0, 0, 256, 32); x.fillStyle = '#141414'; for (let i = -32; i < 256; i += 32) { x.beginPath(); x.moveTo(i, 32); x.lineTo(i + 16, 32); x.lineTo(i + 32, 0); x.lineTo(i + 16, 0); x.fill(); } const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; })();
const photoTex = new THREE.TextureLoader().load(AERIAL); photoTex.colorSpace = THREE.SRGBColorSpace; photoTex.anisotropy = 8;
course.add(buildCourseMeshes(route, { stripe: stripeTex, photo: photoTex, label(text, x, y, z, minor) { const d = document.createElement('div'); d.className = 'lbl' + (minor ? ' minor' : ''); d.textContent = text; const o = new CSS2DObject(d); o.position.set(x, y, z); course.add(o); labels.push(o); } }));
const scanLine = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0x00d0ff })); scanLine.frustumCulled = false; course.add(scanLine);
const scanPos = new Float32Array(41 * 3); scanLine.geometry.setAttribute('position', new THREE.BufferAttribute(scanPos, 3));

// ================= 車體與零件動畫 =================
let rover, sim, anim = [], bomRows = new Map();
const roverGroup = new THREE.Group(); // 位置與姿態（公尺）
const st = { mode: 'build', p: 0, pTarget: 0, explode: 0, explodeTarget: 0, flip: 0, chase: true, mult: 4, design: 'concept' };
try { const d = localStorage.getItem('ky-design'); if (DESIGNS[d]) st.design = d; } catch { }
const HL = new THREE.MeshStandardMaterial({ color: 0x00b7e0, emissive: 0x0090c0, emissiveIntensity: 0.8, roughness: 0.4 });
const ease = t => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

function loadDesign(key) {
  if (rover) roverGroup.remove(rover.root);
  st.design = key; rover = buildRover(key); roverGroup.add(rover.root);
  sim = createSim(rover.design, route, { x: rover.cg.x / 1000, y: rover.cg.y / 1000 }, rover.mass);
  const mm = rover.root; mm.updateMatrixWorld(true);
  // ---- 平鋪排版：依分層順序做貨架式排列，最薄的方向朝上 ----
  const W = 2500, GAP = 28; let cx = 0, cz = 0, rowD = 0; const slots = [];
  const qx = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2), qz = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2);
  let lastL = -1;
  rover.parts.forEach((p, i) => {
    const s = p.size, q = new THREE.Quaternion(); let w = s.x, h = s.y, d = s.z;
    if (s.x < s.y && s.x <= s.z) { q.copy(qz); w = s.y; h = s.x; } else if (s.z < s.y && s.z < s.x) { q.copy(qx); d = s.y; h = s.z; }
    if (p.L !== lastL && lastL >= 0) cx += 50; lastL = p.L;
    if (cx + w > W) { cx = 0; cz += rowD + GAP; rowD = 0; }
    slots.push({ x: cx + w / 2, z: cz + d / 2, h, q }); cx += w + GAP; rowD = Math.max(rowD, d);
  });
  const depth = cz + rowD, c0 = new THREE.Vector3(0, 60, 0), tmp = new THREE.Matrix4(), one = new THREE.Vector3(1, 1, 1);
  anim = rover.parts.map((p, i) => {
    const sl = slots[i], pq = p.parent === mm ? new THREE.Quaternion() : p.parent.quaternion.clone(), pInv = pq.clone().invert();
    const home = p.obj.position.clone(), homeQ = p.obj.quaternion.clone();
    const cen = p.center ? p.center.clone() : new THREE.Vector3();
    // 平鋪時零件外框中心的位置（車體 mm 座標）；工作檯在車的左邊
    const flatC = new THREE.Vector3(-W - 950 + sl.x, -105 + sl.h / 2, sl.z - depth / 2);
    const flatQw = sl.q.clone(), flatQ = pInv.clone().multiply(flatQw); // 物件在父座標的朝向
    const flat = flatC.clone().sub(p.parent === mm ? new THREE.Vector3() : p.parent.position).applyQuaternion(pInv).sub(cen.clone().applyQuaternion(flatQ));
    const worldHome = home.clone().add(cen.clone().applyQuaternion(homeQ)).applyQuaternion(pq).add(p.parent === mm ? new THREE.Vector3() : p.parent.position);
    const ex = worldHome.clone().sub(c0); ex.multiply(new THREE.Vector3(0.75, 0.9, 1.15)); ex.y += (p.L >= 8 ? 260 : p.L === 0 ? -60 : 40); ex.applyQuaternion(pInv);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(pInv);
    return { p, home, homeQ, flat, flatQ, ex, up, k: -1, lift: 260 + 0.12 * worldHome.distanceTo(flatC) };
  });
  // ---- 零件表 ----
  const groups = new Map();
  for (const a of anim) { const key = a.p.L + '|' + a.p.n + '|' + a.p.spec; if (!groups.has(key)) groups.set(key, { ...a.p, qty: 0, items: [] }); const g = groups.get(key); g.qty++; g.items.push(a); }
  const bom = $('bom'); bom.textContent = ''; bomRows = new Map();
  LAYERS.forEach((name, L) => {
    const rows = [...groups.values()].filter(g => g.L === L); if (!rows.length) return;
    const det = document.createElement('details'); det.dataset.layer = L; if (L === 0) det.open = true;
    const sum = document.createElement('summary'), cnt = rows.reduce((s, g) => s + g.qty, 0), kg = rows.reduce((s, g) => s + g.m * g.qty, 0);
    sum.innerHTML = `<span class="ln">${L + 1}</span><span class="lt">${name}</span><span class="lc">${cnt} 件・${kg.toFixed(1)} kg</span>`; det.appendChild(sum);
    for (const g of rows) {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'part';
      b.innerHTML = `<span class="pn">${g.n}<i class="src ${g.src === '採購' ? 'buy' : 'make'}">${g.src}</i></span><span class="pq">×${g.qty}</span><span class="ps">${g.spec}</span>`;
      b.addEventListener('click', () => highlight(g.items)); det.appendChild(b);
    }
    bom.appendChild(det); bomRows.set(L, det);
  });
  $('tot').textContent = rover.parts.length; $('mass').textContent = rover.mass.toFixed(0);
  $('cg').textContent = `x ${rover.cg.x.toFixed(0)}／y ${rover.cg.y.toFixed(0)}`;
  $('dims').textContent = `${2 * rover.design.a + 2 * rover.design.F + 130}×822×443`;
  for (const b of document.querySelectorAll('[data-design]')) b.setAttribute('aria-pressed', b.dataset.design === key);
  applyBuild(true); resetRun(); applyShell();
}
let hlTimer = 0, hlOn = [];
function highlight(items) {
  clearHL(); for (const a of items) a.p.obj.traverse(o => { if (o.isMesh && !o.material.map) { o.userData.m0 = o.material; o.material = HL; hlOn.push(o); } });
  hlTimer = setTimeout(clearHL, 2600);
}
function clearHL() { clearTimeout(hlTimer); for (const o of hlOn) o.material = o.userData.m0; hlOn = []; }

const v3 = new THREE.Vector3(), q4 = new THREE.Quaternion();
function applyBuild(force) {
  const N = anim.length, win = 0.10; let done = 0, curL = 0;
  for (let i = 0; i < N; i++) {
    const a = anim[i], t0 = i / N * (1 - win), k = ease(Math.max(0, Math.min(1, (st.p - t0) / win)));
    if (k >= 1) done++; if (st.p >= t0) curL = a.p.L;
    if (!force && k === a.k && st.explode === a.e) continue; a.k = k; a.e = st.explode;
    v3.lerpVectors(a.flat, a.home, k).addScaledVector(a.up, Math.sin(Math.PI * k) * a.lift).addScaledVector(a.ex, st.explode * k);
    a.p.obj.position.copy(v3); a.p.obj.quaternion.slerpQuaternions(a.flatQ, a.homeQ, k);
  }
  $('cnt').textContent = done; $('prog').value = Math.round(st.p * 1000);
  $('progOut').textContent = st.p >= 1 ? '組裝完成' : st.p <= 0 ? '零件平鋪' : `第 ${curL + 1} 層　${LAYERS[curL]}`;
  for (const [L, det] of bomRows) det.classList.toggle('cur', st.p > 0 && st.p < 1 && L === curL);
  $('goRun').disabled = st.p < 1;
}
function applyShell() { for (const a of anim) if (a.p.L === 9 || a.p.L === 10) a.p.obj.visible = !(st.noShell && st.mode === 'build'); } // 拿掉外殼與外殼上的配件，看內部與線束
function setFlippers(ff, fr) { const f = rover.flippers; f.FL.set(ff); f.FR.set(ff); f.RL.set(fr); f.RR.set(fr); }

// ================= 巡航 =================
function resetRun() {
  sim = createSim(rover.design, route, { x: rover.cg.x / 1000, y: rover.cg.y / 1000 }, rover.mass); sim.step(1 / 120); lastTravel = 0; renderRun(true);
}
let lastTravel = 0, uiT = 0;
function placeRover() {
  const s = sim.st;
  roverGroup.position.set(s.x, s.h, s.z); roverGroup.rotation.order = 'YZX'; roverGroup.rotation.set(s.roll, Math.atan2(-s.dz, s.dx), s.pitch);
  setFlippers(s.ff, s.fr);
  const d = (s.travel - lastTravel) * 1000; lastTravel = s.travel;
  if (d) { for (const b of rover.mainBelts) b.set(b.off + d); const f = rover.flippers; for (const k of ['FL', 'FR']) f[k].belt.set(f[k].belt.off + d); for (const k of ['RL', 'RR']) f[k].belt.set(f[k].belt.off - d); }
  // 光達剖面
  const fx = s.x + s.dx * sim.a, fz = s.z + s.dz * sim.a; let n = 0;
  for (let i = 0; i < s.scan.length && n < 41; i += 2, n++) { scanPos[n * 3] = fx + s.dx * s.scan[i]; scanPos[n * 3 + 1] = s.scan[i + 1] + 0.03; scanPos[n * 3 + 2] = fz + s.dz * s.scan[i]; }
  scanLine.geometry.setDrawRange(0, n); scanLine.geometry.attributes.position.needsUpdate = true;
  sun2.position.set(s.x - 3, 10, s.z + 6); sun2.target.position.set(s.x, 0, s.z);
}
const mmss = t => `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
function renderRun(force) {
  const s = sim.st, deg = r => (r / rad).toFixed(1);
  $('tDist').textContent = s.s.toFixed(1); $('tTime').textContent = mmss(s.t); $('tV').textContent = s.v.toFixed(2);
  $('tPitch').textContent = deg(s.pitch); $('tRoll').textContent = deg(s.roll); $('tFf').textContent = deg(s.ff); $('tFr').textContent = deg(s.fr);
  $('tMode').textContent = s.mode; $('tMode').dataset.state = s.estop ? 'stop' : s.run ? 'run' : 'idle';
  $('runPlay').textContent = s.done ? '已抵達終點' : s.run ? '暫停' : s.s > 0.5 ? '繼續巡航' : '開始自主巡航'; $('runPlay').disabled = s.done || s.estop;
  $('estop').textContent = s.estop ? '解除急停' : '急停'; $('estop').setAttribute('aria-pressed', s.estop);
  const tb = $('stn');
  if (force || !tb.children.length) { tb.textContent = ''; for (const g of s.res) { const tr = document.createElement('tr'); tr.innerHTML = `<td class="num">${g.n}</td><td>${g.name}<small>${g.info}</small></td><td><span class="pill"></span></td><td class="num"></td><td class="num"></td>`; tb.appendChild(tr); } }
  s.res.forEach((g, i) => {
    const tr = tb.children[i], pill = tr.children[2].firstChild; pill.textContent = g.status + (g.belly ? '・車腹觸地' : ''); pill.dataset.s = g.status === '通過' ? (g.belly ? 'warn' : 'ok') : g.status === '挑戰中' ? 'run' : '';
    tr.children[3].textContent = g.status === '未到' ? '—' : deg(g.maxPitch) + '°'; tr.children[4].textContent = g.status === '通過' ? mmss(g.tOut - g.tIn) : '—';
  });
}

// ================= 模式切換與相機 =================
const camGoal = { pos: new THREE.Vector3(), tgt: new THREE.Vector3(), t: 1 };
function flyTo(pos, tgt) { camGoal.pos.copy(pos); camGoal.tgt.copy(tgt); camGoal.t = 0; }
function setMode(mode) {
  st.mode = mode; clearHL(); applyShell();
  for (const t of document.querySelectorAll('[role=tab]')) t.setAttribute('aria-selected', t.dataset.mode === mode);
  $('pBuild').hidden = mode !== 'build'; $('pRun').hidden = mode !== 'run'; $('counter').hidden = mode !== 'build'; lr.domElement.hidden = mode !== 'run';
  $('hudsub').textContent = mode === 'build' ? '零件平鋪・逐層組裝・爆炸檢視' : '沙崙機器人越野賽道・自主巡航';
  if (mode === 'build') {
    studio.add(roverGroup); roverGroup.position.copy(STAND); roverGroup.rotation.set(0, 0, 0); st.flip = 0; setFlippers(0, 0);
    camera.position.set(0.9, 4.3, 6.6); controls.target.set(-0.15, 0.1, 0.25); controls.maxDistance = 16; controls.minDistance = 0.6;
  } else {
    st.p = st.pTarget = 1; st.explode = st.explodeTarget = 0; applyBuild(true);
    course.add(roverGroup); placeRover(); controls.maxDistance = 260; controls.minDistance = 1;
    const s = sim.st; camera.position.set(s.x - 3.4, 2.3, s.z + 3.6); controls.target.set(s.x + 0.4, 0.3, s.z);
  }
  resize();
}
function resize() { const w = view.clientWidth, h = view.clientHeight; if (!w || !h) return; renderer.setSize(w, h); lr.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix(); }
new ResizeObserver(resize).observe(view);

// ================= 事件 =================
$('snap').addEventListener('click', () => { st.pTarget = 1; st.explodeTarget = 0; });
$('unsnap').addEventListener('click', () => { st.pTarget = 0; st.explodeTarget = 0; });
$('explode').addEventListener('click', () => { st.pTarget = 1; st.explodeTarget = st.explodeTarget ? 0 : 1; });
$('shell').addEventListener('click', e => { st.noShell = !st.noShell; e.currentTarget.setAttribute('aria-pressed', st.noShell); applyShell(); });
$('prog').addEventListener('input', e => { st.p = st.pTarget = e.target.value / 1000; applyBuild(); });
for (const b of document.querySelectorAll('[data-design]')) b.addEventListener('click', () => { try { localStorage.setItem('ky-design', b.dataset.design); } catch { } const keep = st.p; loadDesign(b.dataset.design); st.p = st.pTarget = keep; applyBuild(true); if (st.mode === 'run') placeRover(); });
for (const t of document.querySelectorAll('[role=tab]')) t.addEventListener('click', () => { if (t.dataset.mode === 'run' && st.p < 1) { st.pTarget = 1; st.explodeTarget = 0; pendingRun = true; return; } setMode(t.dataset.mode); });
let pendingRun = false;
$('goRun').addEventListener('click', () => setMode('run'));
$('runPlay').addEventListener('click', () => { const s = sim.st; if (!s.estop && !s.done) s.run = !s.run; renderRun(); });
$('runReset').addEventListener('click', () => { resetRun(); placeRover(); if (st.chase) { const s = sim.st; camera.position.set(s.x - 3.4, 2.3, s.z + 3.6); controls.target.set(s.x + 0.4, 0.3, s.z); } });
$('estop').addEventListener('click', () => { const s = sim.st; if (s.estop) s.estop = false; else { s.estop = true; s.run = false; } renderRun(); }); // 解除後不自動續行
$('chase').addEventListener('click', e => { st.chase = !st.chase; e.currentTarget.setAttribute('aria-pressed', st.chase); e.currentTarget.textContent = '跟車視角：' + (st.chase ? '開' : '關'); });
$('mult').addEventListener('change', e => { st.mult = +e.target.value; });
$('lblToggle').addEventListener('click', e => { const on = e.currentTarget.getAttribute('aria-pressed') !== 'true'; e.currentTarget.setAttribute('aria-pressed', on); for (const l of labels) l.visible = on; });

// ================= 主迴圈 =================
const clock = new THREE.Clock(), reduce = matchMedia('(prefers-reduced-motion: reduce)').matches, prevP = new THREE.Vector3();
function frame() {
  const dt = Math.min(clock.getDelta(), 0.05);
  if (st.mode === 'build') {
    const sp = reduce ? 10 : 1 / 16; // 整段組裝約 16 秒
    if (st.p !== st.pTarget) { st.p += Math.max(-dt * sp * 2.2, Math.min(dt * sp, st.pTarget - st.p)); applyBuild(); if (pendingRun && st.p >= 1) { pendingRun = false; setMode('run'); } }
    if (st.explode !== st.explodeTarget && st.p >= 1) { st.explode += Math.max(-dt * 1.4, Math.min(dt * 1.4, st.explodeTarget - st.explode)); applyBuild(); }
    const ft = st.p >= 1 && !st.explodeTarget && st.explode === 0 ? 25 * rad : 0; // 組裝完成後臂抬到待命角
    if (st.p < 1 && st.flip) { st.flip = 0; setFlippers(0, 0); }
    else if (st.flip !== ft) { st.flip += Math.max(-dt * 1.2, Math.min(dt * 0.6, ft - st.flip)); setFlippers(st.flip, st.flip); }
    renderer.render(studio, camera);
  } else {
    const s = sim.st; prevP.set(s.x, 0, s.z);
    if (s.run) { const n = Math.round(dt * st.mult * 120); for (let i = 0; i < n && !s.done; i++) sim.step(1 / 120); }
    placeRover();
    if (st.chase && s.run) { v3.set(s.x - prevP.x, 0, s.z - prevP.z); camera.position.add(v3); controls.target.set(s.x + s.dx * 0.4, s.h + 0.2, s.z + s.dz * 0.4); }
    if ((uiT += dt) > 0.12) { uiT = 0; renderRun(); }
    renderer.render(course, camera); lr.render(course, camera);
  }
  controls.update();
  requestAnimationFrame(frame);
}
window.__info = () => ({ tris: renderer.info.render.triangles, calls: renderer.info.render.calls });
window.__cam = (p, t) => { camera.position.set(...p); controls.target.set(...t); }; // 測試截圖用
loadDesign(st.design); setMode('build');
// 開頁先平鋪零件，接著自動組裝一次
st.p = 0; st.pTarget = 1; applyBuild(true);
requestAnimationFrame(frame);
