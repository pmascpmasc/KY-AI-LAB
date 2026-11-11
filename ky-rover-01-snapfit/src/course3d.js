// 沙崙賽道的 3D 網格：網頁與 Blender 匯出共用。
// opts.stripe／opts.photo 為貼圖（可省略），opts.label 放標籤，opts.bake 把礫石併成一般網格。
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { C, SG, prFn, gfn, mudFn } from './course.js';

export function buildCourseMeshes(route, opts = {}) {
  const course = new THREE.Group(); course.name = 'Course';
  const label = opts.label || (() => { });
  const Mt = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.85, ...o });
  const mat = { grass: Mt(0x6f8a52), concrete: Mt(0xb9b6ae), steel: Mt(0x9ca4ab, { metalness: 0.5, roughness: 0.5 }), mud: Mt(0x5e4127, { roughness: 0.35 }), water: Mt(0x7a6a4f, { roughness: 0.08, transparent: true, opacity: 0.55 }), wood: Mt(0xc9a46a), gravel: Mt(0x8d8a83), rock: Mt(0x7d7a74), cone: Mt(0xf05a1a), white: Mt(0xf2f2f2), bypass: Mt(0x9aa0a4, { transparent: true, opacity: 0.75 }), black: Mt(0x222222), yellow: Mt(0xf2c500) };
  const stripeMat = () => opts.stripe ? new THREE.MeshStandardMaterial({ map: opts.stripe }) : mat.yellow;
  const put = (o, name) => { o.castShadow = o.receiveShadow = true; if (name) o.name = name; course.add(o); return o; };
  const box = (w, h, d, m, x, y, z, name) => { const g = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); g.position.set(x, y, z); return put(g, name); };
  const plane = (w, d, m, x, z, y = 0, name) => { const g = new THREE.Mesh(new THREE.PlaneGeometry(w, d), m); g.rotation.x = -Math.PI / 2; g.position.set(x, y, z); g.receiveShadow = true; if (name) g.name = name; course.add(g); return g; };
  const field = (len, sx, sz, fn, m, cx, cz, name) => { const g = new THREE.PlaneGeometry(len, 2.4, sx, sz); g.rotateX(-Math.PI / 2); const p = g.attributes.position; for (let i = 0; i < p.count; i++) p.setY(i, fn(p.getX(i) + len / 2, p.getZ(i) + 1.2)); g.computeVertexNormals(); const o = new THREE.Mesh(g, m); o.position.set(cx, 0, cz); put(o, name); };
  const { ZO, ZR } = C;

  if (!opts.noGround) plane(700, 500, mat.grass, 44, 22, -0.06, 'Grass');
  if (opts.photo) plane(255.6, 117.2, new THREE.MeshStandardMaterial({ map: opts.photo, roughness: 1 }), 44.2, 22.2, -0.01);
  if (!opts.bake) { const rl = new THREE.Line(new THREE.BufferGeometry().setFromPoints(route.path.filter((_, i) => i % 4 === 0).map(p => new THREE.Vector3(p[0], 0.04, p[1]))), new THREE.LineDashedMaterial({ color: 0xf2c500, dashSize: 1.2, gapSize: 0.8 })); rl.computeLineDistances(); course.add(rl); }
  plane(76, 1.4, mat.bypass, 50, ZO + 3, 0.02, 'Bypass out'); plane(66, 1.4, mat.bypass, 62, ZR - 3, 0.02, 'Bypass back');
  for (const [z, txt, col] of [[ZO, '起點', 0xc9541c], [ZR, '終點', 0x2f6fb2]]) { box(0.15, 3, 0.15, mat.steel, 1, 1.5, z - 2); box(0.15, 3, 0.15, mat.steel, 1, 1.5, z + 2); box(0.25, 0.6, 4.2, Mt(col), 1, 3, z, txt === '起點' ? 'Start gate' : 'Finish gate'); label(txt, 1, 3.8, z); }

  // 第 1 關：橫桿 5／10／15／20 cm
  for (const [x, h] of C.hurdles) { const sm = stripeMat(), y = mat.yellow; const m = new THREE.Mesh(new THREE.BoxGeometry(0.10, h, 2.4), opts.stripe ? [sm, sm, y, y, y, y] : y); m.position.set(x, h / 2, ZO); put(m, `Hurdle ${h * 100}cm`); label(`${h * 100} cm`, x, h + 0.5, ZO + 1.6, true); }
  // 第 2 關：泥水坑
  const mc = (C.mud[0] + C.mud[1]) / 2; for (const s of [-1, 1]) box(20.2, 0.1, 0.1, mat.concrete, mc, 0.05, ZO + s * 1.25);
  field(20, 80, 10, mudFn, mat.mud, mc, ZO, 'Mud'); plane(19.8, 2.3, mat.water, mc, ZO, 0.062, 'Mud water');
  // 第 3、4 關：樓梯、平台、下坡
  const SW = C.stairs.width; for (let i = 0; i < 5; i++) { const h = 0.2 * (i + 1); box(SG.tread, h, SW, mat.steel, C.stairs.x0 + i * SG.tread + SG.tread / 2, h / 2, ZO, `Step ${i + 1}`); }
  box(4, 1.0, SW, mat.steel, SG.px0 + 2, 0.5, ZO, 'Platform');
  for (const s of [-1, 1]) { box(4 + 5 * SG.tread, 0.05, 0.05, mat.white, C.stairs.x0 + (4 + 5 * SG.tread) / 2, 1.95, ZO + s * SW / 2); for (let k = 0; k <= 4; k++) box(0.05, 1.0, 0.05, mat.white, SG.px0 + k, 1.5, ZO + s * SW / 2); }
  { const s = new THREE.Shape(); s.moveTo(0, 0); s.lineTo(0, 1); s.lineTo(SG.rampLen, 0); s.lineTo(0, 0); const g = new THREE.ExtrudeGeometry(s, { depth: SW, bevelEnabled: false }); g.translate(0, 0, -SW / 2); const m = new THREE.Mesh(g, mat.steel); m.position.set(SG.pEnd, 0, ZO); put(m, 'Ramp'); }
  label('5 階 × 20 cm・35°', C.stairs.x0 + 0.7, 2.4, ZO, true); label('20° 下坡', SG.pEnd + SG.rampLen / 2, 1.6, ZO + 1.2, true);
  // 第 5 關：三角錐加橫桿
  const cone = (x, z) => { const c = new THREE.Mesh(new THREE.ConeGeometry(0.17, 0.7, 16), mat.cone); c.position.set(x, 0.35, z); put(c, 'Cone'); const b = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.125, 0.12, 16), mat.white); b.position.set(x, 0.42, z); put(b); box(0.4, 0.03, 0.4, mat.black, x, 0.015, z); };
  for (const b of route.barriers) { cone(...b.a); cone(...b.b); const bar = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.06, 0.06), stripeMat()); bar.position.set((b.a[0] + b.b[0]) / 2, 0.6, (b.a[1] + b.b[1]) / 2); bar.rotation.y = b.yaw; put(bar, 'Barrier bar'); }
  // 第 6、7 關：交叉坡道、礫石堆
  const pc = (C.pitch[0] + C.pitch[1]) / 2, gc = (C.gravel[0] + C.gravel[1]) / 2;
  field(20, 160, 16, prFn, mat.wood, pc, ZR, 'Crossing ramps'); for (const s of [-1, 1]) box(20.2, 0.1, 0.1, mat.concrete, pc, 0.05, ZR + s * 1.25);
  field(20, 100, 14, gfn, mat.gravel, gc, ZR, 'Gravel'); for (const s of [-1, 1]) box(20.4, 0.6, 0.2, mat.concrete, gc, 0.3, ZR + s * 1.3);
  let seed = 11; const rnd = () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const rockG = new THREE.DodecahedronGeometry(1, 0), dm = new THREE.Object3D(), mats = [];
  for (let i = 0; i < 500; i++) { const u = rnd() * 20, v = 0.1 + rnd() * 2.2, s = 0.03 + rnd() * 0.05; dm.position.set(C.gravel[0] + u, gfn(u, v) + s * 0.1, ZR - 1.2 + v); dm.scale.set(s, s * 0.6, s * 1.1); dm.rotation.set(rnd() * 3, rnd() * 3, rnd() * 3); dm.updateMatrix(); mats.push(dm.matrix.clone()); }
  if (opts.bake) put(new THREE.Mesh(mergeGeometries(mats.map(x => rockG.clone().applyMatrix4(x))), mat.rock), 'Rocks');
  else { const rocks = new THREE.InstancedMesh(rockG, mat.rock, mats.length); mats.forEach((x, i) => rocks.setMatrixAt(i, x)); rocks.receiveShadow = true; course.add(rocks); }

  const lab = { 1: [18, ZO + 2.2], 2: [41.4, ZO + 2.2], 3: [77, ZO + 2.2], 4: [83, ZO + 2.2], 5: [110, -2], 6: [82.7, ZR - 2.2], 7: [41.4, ZR - 2.2] };
  for (const s of route.stations) label(`${s.n}｜${s.name}`, lab[s.n][0], s.n === 5 ? 4 : 3, lab[s.n][1]);
  return course;
}
