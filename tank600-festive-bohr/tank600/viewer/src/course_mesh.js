// 沙崙越野賽道的 3D 場景：依 course.js 的尺寸與高度函式建出地面、七關設施與標示。
// 配置與配色沿用「KY ROVER-01 SnapFit」頁面的賽道。
// 會被撞動的東西（三角錐、橫桿、石塊）另外由 buildProps 建立，位置每格從模擬讀回來。

import * as THREE from 'three';
import { W, ST, hMud, hCross, hGravel } from './course.js';
import { propList, CONE, BAR } from './terrain.js';
import { SURFACE } from './surface_data.js';
import GROUND from '../../out/ground_site.jpg';
import { siteObjects } from './site.js';
import { buildSite, rockGeometry } from './site_mesh.js';

// 黃黑警示斜紋（橫桿用），n = 沿長邊重複幾次
function hazardTex(n) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d');
  x.fillStyle = '#f2c200'; x.fillRect(0, 0, 64, 64);
  x.fillStyle = '#1a1a1a';
  for (const o of [-64, 0, 64]) { x.beginPath(); x.moveTo(o, 64); x.lineTo(o + 32, 64); x.lineTo(o + 96, 0); x.lineTo(o + 64, 0); x.fill(); }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(n, 1);
  return t;
}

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

  // 地面：沙崙場地的空拍圖（柏油路面、斑馬線與車道標線），位置與大小同 KY ROVER-01 頁面；外圍是草地。
  // 模擬裡的路面種類（surface_data.js）就是從這張圖分出來的，所以看到的和車子壓到的是同一張圖。
  plane(700, 500, M.grass, 44, 22, -0.06);
  const photo = new THREE.TextureLoader().load(GROUND);
  photo.colorSpace = THREE.SRGBColorSpace;
  photo.anisotropy = 8;
  plane(SURFACE.w, SURFACE.d, new THREE.MeshStandardMaterial({ map: photo, roughness: 1 }), SURFACE.cx, SURFACE.cz, -0.01);
  const line = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints(route.path.filter((_, i) => i % 4 === 0).map((p) => new THREE.Vector3(p[0], 0.03, p[1]))),
    new THREE.LineDashedMaterial({ color: 15910144, dashSize: 1.2, gapSize: 0.8 }),
  );
  line.computeLineDistances();
  g.add(line);
  // 賽道旁的建物：照片上它們是平貼在地上的影像，這裡立成 3D（模擬裡是撞不動的實體）。
  // 牆的南面貼上照片裡那一塊立面；地上原本的影像用路面色蓋掉。
  const wallMat = mat(9409430, { roughness: 0.9 });
  const pave = mat(9211795, { roughness: 1 });
  for (const b of W.buildings) {
    const [ix0, iz0, ix1, iz1] = b.img;
    const cover = plane(ix1 - ix0, iz1 - iz0, pave, (ix0 + ix1) / 2, (iz0 + iz1) / 2, 0.004);
    cover.name = 'Building pad';
    const w = b.x1 - b.x0;
    const d = b.z1 - b.z0;
    let face = wallMat;
    if (b.kind === 'wall') {
      const t = photo.clone();                      // 同一張空拍圖，只取這面牆的範圍
      t.repeat.set((ix1 - ix0) / SURFACE.w, (iz1 - iz0) / SURFACE.d);
      t.offset.set((ix0 - SURFACE.x0) / SURFACE.w, 1 - (iz1 - SURFACE.z0) / SURFACE.d);
      t.needsUpdate = true;
      face = new THREE.MeshStandardMaterial({ map: t, roughness: 0.9 });
    }
    if (b.kind !== 'wall') continue;                // 崗亭在下面和其他場地物件一起建
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, b.h, d), [wallMat, wallMat, wallMat, wallMat, face, wallMat]);
    m.position.set((b.x0 + b.x1) / 2, b.h / 2, (b.z0 + b.z1) / 2);
    add(m, b.name);
    if (b.kind === 'wall') {
      for (let x = b.x0 + 1.2; x < b.x1; x += (w - 2.4) / 9) {    // 背面的斜撐與立柱
        const strut = box(0.12, b.h * 0.95, 0.12, M.steel, x, b.h * 0.42, b.z0 - 1.3);
        strut.rotation.x = -0.36;
        box(0.3, 0.25, 0.5, M.concrete, x, 0.125, b.z0 - 2.7);
      }
      label(b.name, (b.x0 + b.x1) / 2, b.h + 0.8, b.z0, true);
    }
  }
  // 場地上的其他東西：樹、路燈、紅綠燈、門架、建物、告示牌、天空。長相在 site_mesh.js，位置在 site.js，碰撞體在 terrain.js。
  const siteGroup = buildSite(siteObjects(route), mat);
  g.add(siteGroup);
  for (const b of W.buildings) if (b.kind !== 'wall') siteGroup.userData.kiosk(b);
  g.userData.tick = siteGroup.userData.tick;
  plane(76, 1.4, M.bypass, 50, ZO + 3, 0.02);
  plane(66, 1.4, M.bypass, 62, ZR - 3, 0.02);

  for (const [z, name, color] of [[ZO, '起點', 13194268], [ZR, '終點', 3108786]]) {
    box(0.15, 3, 0.15, M.steel, 1, 1.5, z - 2);
    box(0.15, 3, 0.15, M.steel, 1, 1.5, z + 2);
    box(0.25, 0.6, 4.2, mat(color), 1, 3, z);
    label(name, 1, 3.8, z);
  }

  // 1 跨越障礙
  for (const [x, h] of W.hurdles) {
    const hz = new THREE.MeshStandardMaterial({ map: hazardTex(8), roughness: 0.7 });
    add(new THREE.Mesh(new THREE.BoxGeometry(0.1, h, 2.4), [hz, hz, M.yellow, M.yellow, M.yellow, M.yellow]), `Hurdle ${h * 100}cm`).position.set(x, h / 2, ZO);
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
  // 6 交叉坡道、7 礫石堆
  const crossX = (W.pitch[0] + W.pitch[1]) / 2;
  const gravelX = (W.gravel[0] + W.gravel[1]) / 2;
  field(20, 160, 16, hCross, M.wood, crossX, ZR, 'Crossing ramps');
  for (const s of [-1, 1]) box(20.2, 0.1, 0.1, M.concrete, crossX, 0.05, ZR + s * 1.25);
  field(20, 100, 14, hGravel, M.gravel, gravelX, ZR, 'Gravel');
  for (const s of [-1, 1]) box(20.4, 0.6, 0.2, M.concrete, gravelX, 0.3, ZR + s * 1.3);

  const at = { 1: [18, ZO + 2.2], 2: [41.4, ZO + 2.2], 3: [77, ZO + 2.2], 4: [83, ZO + 2.2], 5: [110, -2], 6: [82.7, ZR - 2.2], 7: [41.4, ZR - 2.2] };
  for (const s of route.stations) label(`${s.n}｜${s.name}`, at[s.n][0], s.n === 5 ? 4 : 3, at[s.n][1]);
  return g;
}

// 場上可動的物體：繞行區的三角錐與橫桿、礫石堆上的石塊。update(props) 把模擬裡的位置與姿態套上去。
export function buildProps(route) {
  const defs = propList(route);
  const group = new THREE.Group();
  const mat = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, ...o });
  const M = { cone: mat(15751706), white: mat(15921906), black: mat(2236962), yellow: mat(15910144), rock: mat(8223348) };
  const coneGeo = new THREE.ConeGeometry(CONE.r, CONE.h, 16);
  const bandGeo = new THREE.CylinderGeometry(0.105, 0.125, 0.12, 16);
  const plateGeo = new THREE.BoxGeometry(2 * CONE.base, CONE.plate, 2 * CONE.base);
  const cones = defs.cones.map(() => {                      // 原點放在重心，和模擬的剛體一致
    const g = new THREE.Group();
    const add = (geo, m, y) => { const o = new THREE.Mesh(geo, m); o.position.y = y - CONE.cg; o.castShadow = o.receiveShadow = true; g.add(o); };
    add(coneGeo, M.cone, CONE.h / 2); add(bandGeo, M.white, 0.42); add(plateGeo, M.black, CONE.plate / 2);
    group.add(g);
    return g;
  });
  const barGeo = new THREE.BoxGeometry(BAR.len, BAR.sec, BAR.sec);
  const stripe = hazardTex(BAR.len / 0.3);
  const barMat = new THREE.MeshStandardMaterial({ map: stripe, roughness: 0.7 });
  const bars = defs.bars.map(() => { const o = new THREE.Mesh(barGeo, barMat); o.castShadow = o.receiveShadow = true; o.name = 'Barrier bar'; group.add(o); return o; });
  const rocks = new THREE.InstancedMesh(rockGeometry(), new THREE.MeshStandardMaterial({ roughness: 0.95, flatShading: true }), defs.rocks.length);
  defs.rocks.forEach((r, i) => rocks.setColorAt(i, new THREE.Color().setHSL(0.07 + 0.04 * ((r.r * 977) % 1), 0.05 + 0.1 * ((r.r * 331) % 1), 0.22 + 0.2 * ((r.r * 613) % 1))));
  rocks.castShadow = rocks.receiveShadow = true;
  rocks.frustumCulled = false;
  group.add(rocks);
  const base = defs.rocks.map((r) => ({ q: new THREE.Quaternion().setFromEuler(new THREE.Euler(...r.rot)), s: new THREE.Vector3(r.r, r.r * 0.6, r.r * 1.1) }));
  const q = new THREE.Quaternion();
  const p = new THREE.Vector3();
  const m4 = new THREE.Matrix4();
  function update(props) {
    props.cones.forEach((b, i) => { cones[i].position.set(b.p[0], b.p[1], b.p[2]); cones[i].quaternion.set(b.q[0], b.q[1], b.q[2], b.q[3]); });
    props.bars.forEach((b, i) => { bars[i].position.set(b.p[0], b.p[1], b.p[2]); bars[i].quaternion.set(b.q[0], b.q[1], b.q[2], b.q[3]); });
    props.rocks.forEach((b, i) => {
      q.set(b.q[0], b.q[1], b.q[2], b.q[3]).multiply(base[i].q);
      rocks.setMatrixAt(i, m4.compose(p.set(b.p[0], b.p[1], b.p[2]), q, base[i].s));
    });
    rocks.instanceMatrix.needsUpdate = true;
  }
  return { group, update };
}
