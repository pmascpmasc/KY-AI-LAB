// 沙崙越野賽道的 3D 場景：依 course.js 的尺寸與高度函式建出地面、七關設施與標示。
// 配置與配色沿用「KY ROVER-01 SnapFit」頁面的賽道。

import * as THREE from 'three';
import { W, ST, hMud, hCross, hGravel } from './course.js';

export function buildCourse(route, label = () => {}) {
  const g = new THREE.Group();
  g.name = 'Course';
  const mat = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, ...o });
  const M = {
    grass: mat(7309906), lane: mat(11447466), concrete: mat(12170926), steel: mat(10265771, { metalness: 0.5, roughness: 0.5 }),
    mud: mat(6177063, { roughness: 0.35 }), water: mat(8022607, { roughness: 0.08, transparent: true, opacity: 0.55 }),
    wood: mat(13214826), gravel: mat(9276035), rock: mat(8223348), cone: mat(15751706), white: mat(15921906),
    bypass: mat(10133668, { transparent: true, opacity: 0.75 }), black: mat(2236962), yellow: mat(15910144),
  };
  const add = (m, name) => { m.castShadow = m.receiveShadow = true; if (name) m.name = name; g.add(m); return m; };
  const box = (w, h, d, m, x, y, z, name) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); return add(o, name); };
  const plane = (w, d, m, x, z, y = 0) => { const o = new THREE.Mesh(new THREE.PlaneGeometry(w, d), m); o.rotation.x = -Math.PI / 2; o.position.set(x, y, z); o.receiveShadow = true; g.add(o); return o; };
  // 高度場：長 len、寬 2.4 的一塊地，表面高度由 fn(沿向, 橫向) 給
  const field = (len, nx, nz, fn, m, x, z, name) => {
    const geo = new THREE.PlaneGeometry(len, 2.4, nx, nz);
    geo.rotateX(-Math.PI / 2);
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) p.setY(i, fn(p.getX(i) + len / 2, p.getZ(i) + 1.2));
    geo.computeVertexNormals();
    const o = new THREE.Mesh(geo, m);
    o.position.set(x, 0, z);
    add(o, name);
  };
  const { ZO, ZR } = W;

  plane(700, 500, M.grass, 44, 0, -0.012);
  for (const z of [ZO, ZR]) plane(W.L + 2, W.laneW, M.lane, W.L / 2, z, -0.004);       // 兩條車道
  const line = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints(route.path.filter((_, i) => i % 4 === 0).map((p) => new THREE.Vector3(p[0], 0.03, p[1]))),
    new THREE.LineDashedMaterial({ color: 15910144, dashSize: 1.2, gapSize: 0.8 }),
  );
  line.computeLineDistances();
  g.add(line);
  plane(76, 1.4, M.bypass, 50, ZO + 3, 0.002);
  plane(66, 1.4, M.bypass, 62, ZR - 3, 0.002);

  for (const [z, name, color] of [[ZO, '起點', 13194268], [ZR, '終點', 3108786]]) {
    box(0.15, 3, 0.15, M.steel, 1, 1.5, z - 2);
    box(0.15, 3, 0.15, M.steel, 1, 1.5, z + 2);
    box(0.25, 0.6, 4.2, mat(color), 1, 3, z);
    label(name, 1, 3.8, z);
  }

  // 1 跨越障礙
  for (const [x, h] of W.hurdles) {
    box(0.1, h, 2.4, M.yellow, x, h / 2, ZO, `Hurdle ${h * 100}cm`);
    label(`${h * 100} cm`, x, h + 0.5, ZO + 1.6, true);
  }
  // 2 泥水坑
  const mudX = (W.mud[0] + W.mud[1]) / 2;
  for (const s of [-1, 1]) box(20.2, 0.1, 0.1, M.concrete, mudX, 0.05, ZO + s * 1.25);
  field(20, 80, 10, hMud, M.mud, mudX, ZO, 'Mud');
  plane(19.8, 2.3, M.water, mudX, ZO, 0.062);
  // 3 樓梯與平台、4 下坡
  const sw = W.stairs.width;
  for (let i = 0; i < W.stairs.n; i++) {
    const h = W.stairs.rise * (i + 1);
    box(ST.tread, h, sw, M.steel, W.stairs.x0 + i * ST.tread + ST.tread / 2, h / 2, ZO, `Step ${i + 1}`);
  }
  box(W.stairs.platform, ST.top, sw, M.steel, ST.px0 + W.stairs.platform / 2, ST.top / 2, ZO, 'Platform');
  for (const s of [-1, 1]) {
    const len = W.stairs.platform + W.stairs.n * ST.tread;
    box(len, 0.05, 0.05, M.white, W.stairs.x0 + len / 2, 1.95, ZO + (s * sw) / 2);
    for (let i = 0; i <= 4; i++) box(0.05, 1, 0.05, M.white, ST.px0 + i, 1.5, ZO + (s * sw) / 2);
  }
  const tri = new THREE.Shape();
  tri.moveTo(0, 0); tri.lineTo(0, ST.top); tri.lineTo(ST.rampLen, 0); tri.lineTo(0, 0);
  const rampGeo = new THREE.ExtrudeGeometry(tri, { depth: sw, bevelEnabled: false });
  rampGeo.translate(0, 0, -sw / 2);
  const ramp = new THREE.Mesh(rampGeo, M.steel);
  ramp.position.set(ST.pEnd, 0, ZO);
  add(ramp, 'Ramp');
  label('5 階 × 20 cm・35°', W.stairs.x0 + 0.7, 2.4, ZO, true);
  label('20° 下坡', ST.pEnd + ST.rampLen / 2, 1.6, ZO + 1.2, true);
  // 5 繞樁
  const cone = (x, z) => {
    const c = new THREE.Mesh(new THREE.ConeGeometry(0.17, 0.7, 16), M.cone);
    c.position.set(x, 0.35, z); add(c, 'Cone');
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.125, 0.12, 16), M.white);
    band.position.set(x, 0.42, z); add(band);
    box(0.4, 0.03, 0.4, M.black, x, 0.015, z);
  };
  for (const b of route.barriers) {
    cone(...b.a); cone(...b.b);
    const bar = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.06, 0.06), M.yellow);
    bar.position.set((b.a[0] + b.b[0]) / 2, 0.6, (b.a[1] + b.b[1]) / 2);
    bar.rotation.y = b.yaw;
    add(bar, 'Barrier bar');
  }
  // 6 交叉坡道、7 礫石堆
  const crossX = (W.pitch[0] + W.pitch[1]) / 2;
  const gravelX = (W.gravel[0] + W.gravel[1]) / 2;
  field(20, 160, 16, hCross, M.wood, crossX, ZR, 'Crossing ramps');
  for (const s of [-1, 1]) box(20.2, 0.1, 0.1, M.concrete, crossX, 0.05, ZR + s * 1.25);
  field(20, 100, 14, hGravel, M.gravel, gravelX, ZR, 'Gravel');
  for (const s of [-1, 1]) box(20.4, 0.6, 0.2, M.concrete, gravelX, 0.3, ZR + s * 1.3);
  let seed = 11;
  const rnd = () => { seed |= 0; seed = (seed + 1831565813) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const rocks = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), M.rock, 500);
  const o = new THREE.Object3D();
  for (let i = 0; i < 500; i++) {
    const a = rnd() * 20;
    const b = 0.1 + rnd() * 2.2;
    const r = 0.03 + rnd() * 0.05;
    o.position.set(W.gravel[0] + a, hGravel(a, b) + r * 0.1, ZR - 1.2 + b);
    o.scale.set(r, r * 0.6, r * 1.1);
    o.rotation.set(rnd() * 3, rnd() * 3, rnd() * 3);
    o.updateMatrix();
    rocks.setMatrixAt(i, o.matrix);
  }
  rocks.receiveShadow = true;
  g.add(rocks);

  const at = { 1: [18, ZO + 2.2], 2: [41.4, ZO + 2.2], 3: [77, ZO + 2.2], 4: [83, ZO + 2.2], 5: [110, -2], 6: [82.7, ZR - 2.2], 7: [41.4, ZR - 2.2] };
  for (const s of route.stations) label(`${s.n}｜${s.name}`, at[s.n][0], s.n === 5 ? 4 : 3, at[s.n][1]);
  return g;
}
