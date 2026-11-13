// 沙崙越野賽道的 3D 場景：依 course.js 的尺寸與高度函式建出地面、七關設施與標示。
// 配置與配色沿用「KY ROVER-01 SnapFit」頁面的賽道。
// 會被撞動的東西（三角錐、橫桿、石塊）另外由 buildProps 建立，位置每格從模擬讀回來。

import * as THREE from 'three';
import { W, ST, hMud, hCross, hGravel } from './course.js';
import { propList, CONE, BAR } from './terrain.js';
import { SURFACE } from './surface_data.js';
import GROUND from '../../out/ground_site.jpg';
import { siteObjects } from './site.js';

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
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, b.h, d), b.kind === 'wall' ? [wallMat, wallMat, wallMat, wallMat, face, wallMat] : [M.white, M.white, M.white, M.white, mat(2982779), M.white]);
    m.position.set((b.x0 + b.x1) / 2, b.h / 2, (b.z0 + b.z1) / 2);
    add(m, b.name);
    if (b.kind === 'wall') {
      for (let x = b.x0 + 1.2; x < b.x1; x += (w - 2.4) / 9) {    // 背面的斜撐與立柱
        const strut = box(0.12, b.h * 0.95, 0.12, M.steel, x, b.h * 0.42, b.z0 - 1.3);
        strut.rotation.x = -0.36;
        box(0.3, 0.25, 0.5, M.concrete, x, 0.125, b.z0 - 2.7);
      }
      label(b.name, (b.x0 + b.x1) / 2, b.h + 0.8, b.z0, true);
    } else {
      box(w + 0.4, 0.12, d + 0.4, M.white, (b.x0 + b.x1) / 2, b.h + 0.06, (b.z0 + b.z1) / 2);   // 屋簷
    }
  }
  // 場地上的其他東西：樹、路燈、紅綠燈、門架、建物、車、告示牌（位置見 site.js；碰撞體在 terrain.js）
  const site = siteObjects(route);
  const m4 = new THREE.Matrix4();
  const q4 = new THREE.Quaternion();
  const UPY = new THREE.Vector3(0, 1, 0);
  const inst = (geo, material, list) => {             // list = [[x, y, z, sx, sy, sz, 繞 y 軸的角度], ...]
    const im = new THREE.InstancedMesh(geo, material, list.length);
    list.forEach((e, i) => im.setMatrixAt(i, m4.compose(new THREE.Vector3(e[0], e[1], e[2]), q4.setFromAxisAngle(UPY, e[6] || 0), new THREE.Vector3(e[3], e[4], e[5]))));
    im.castShadow = im.receiveShadow = true;
    g.add(im);
    return im;
  };
  const cyl = new THREE.CylinderGeometry(1, 1, 1, 8);
  cyl.translate(0, 0.5, 0);                           // 底面在原點，往上長
  const cube = new THREE.BoxGeometry(1, 1, 1);
  // 樹：樹幹＋樹冠
  inst(cyl, mat(7031609), site.trees.map((t) => [t.x, 0, t.z, 0.09 + t.r * 0.05, t.h - t.r * 0.7, 0.09 + t.r * 0.05]));
  const crowns = inst(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshStandardMaterial({ roughness: 0.95, flatShading: true }),
    site.trees.map((t) => [t.x, t.h - t.r * 0.55, t.z, t.r, t.r * 0.85, t.r, t.hue * 6]));
  site.trees.forEach((t, i) => crowns.setColorAt(i, new THREE.Color().setHSL(0.26 + 0.06 * (t.hue - 0.5), 0.42, 0.27 + 0.1 * t.hue)));
  // 路燈：燈桿、燈臂、燈具
  const grey = mat(11184810, { metalness: 0.6, roughness: 0.45 });
  const arms = [];
  const heads = [];
  for (const l of site.lamps) for (const k of l.twin ? [0, Math.PI] : [0]) {
    const a = l.dir + k;
    arms.push([l.x + Math.cos(a) * 0.9, l.h - 0.1, l.z + Math.sin(a) * 0.9, 1.8, 0.07, 0.07, -a]);
    heads.push([l.x + Math.cos(a) * 1.8, l.h - 0.16, l.z + Math.sin(a) * 1.8, 0.6, 0.1, 0.24, -a]);
  }
  inst(cyl, grey, site.lamps.map((l) => [l.x, 0, l.z, 0.07, l.h, 0.07]));
  inst(cube, grey, arms);
  inst(cube, mat(15658734, { emissive: 16777164, emissiveIntensity: 0.25 }), heads);
  // 紅綠燈：燈桿、橫臂、橫式三色燈頭。兩組方向輪流放行。
  const masts = new Map();
  const sarms = [];
  const boxes3 = [];
  const bulbs = [[[], [], []], [[], [], []]];         // [方向組][紅、黃、綠]
  for (const s of site.signals) {
    masts.set(`${s.x.toFixed(1)},${s.z.toFixed(1)}`, [s.x, 0, s.z, 0.1, s.h, 0.1]);
    const cx = Math.cos(s.dir);
    const cz = Math.sin(s.dir);
    sarms.push([s.x + cx * s.len / 2, s.h - 0.4, s.z + cz * s.len / 2, s.len, 0.12, 0.12, -s.dir]);
    for (const f of s.len > 5 ? [0.45, 0.9] : [0.85]) {
      const hx = s.x + cx * s.len * f;
      const hz = s.z + cz * s.len * f;
      boxes3.push([hx, s.h - 0.75, hz, 1.05, 0.38, 0.3, -s.dir]);
      [-0.33, 0, 0.33].forEach((o, c) => { for (const side of [-1, 1]) bulbs[s.group][c].push([hx + cx * o - cz * side * 0.16, s.h - 0.75, hz + cz * o + cx * side * 0.16, 0.11, 0.11, 0.04, -s.dir + Math.PI / 2]); });
    }
  }
  inst(cyl, grey, [...masts.values()]);
  inst(cube, grey, sarms);
  inst(cube, mat(1710618), boxes3);
  const bulbGeo = new THREE.SphereGeometry(1, 10, 8);
  const lampMats = bulbs.map((grp) => grp.map((list, c) => {
    const m = new THREE.MeshStandardMaterial({ color: [0x501010, 0x504010, 0x0e4020][c], emissive: [0xff2a1a, 0xffc400, 0x22e070][c], emissiveIntensity: 0, roughness: 0.4 });
    inst(bulbGeo, m, list).castShadow = false;
    return m;
  }));
  // t = 秒。一輪 24 秒：綠 10、黃 2、紅 12；兩組方向錯開半輪。
  g.userData.tick = (t) => {
    lampMats.forEach((ms, grp) => {
      const ph = (t + grp * 12) % 24;
      const on = ph < 10 ? 2 : ph < 12 ? 1 : 0;
      ms.forEach((m, c) => { m.emissiveIntensity = c === on ? 2.2 : 0; });
    });
  };
  g.userData.tick(0);
  // 門架：兩支立柱加橫跨道路的桁架
  for (const p of site.gantries) {
    const len = Math.hypot(p.x2 - p.x1, p.z2 - p.z1);
    const yaw = -Math.atan2(p.z2 - p.z1, p.x2 - p.x1);
    for (const [x, z] of [[p.x1, p.z1], [p.x2, p.z2]]) box(0.7, p.h, 0.7, grey, x, p.h / 2, z, 'Gantry leg');
    for (const dy of [0, 0.9]) { const b = box(len, 0.14, 0.7, grey, (p.x1 + p.x2) / 2, p.h + dy, (p.z1 + p.z2) / 2, 'Gantry beam'); b.rotation.y = yaw; }
    const n = Math.round(len / 1.6);
    for (let i = 0; i <= n; i++) { const b = box(0.1, 0.9, 0.7, grey, p.x1 + ((p.x2 - p.x1) * i) / n, p.h + 0.45, p.z1 + ((p.z2 - p.z1) * i) / n); b.rotation.y = yaw; }
  }
  // 導向告示牌
  for (const s of site.signs) {
    box(1.5, 0.5, 0.05, M.yellow, s.x, 1.35, s.z, 'Chevron sign');
    for (const dx of [-0.7, 0.7]) box(0.06, 1.6, 0.06, grey, s.x + dx, 0.8, s.z);
  }
  // 停著的車
  for (const c of site.cars) {
    const car = new THREE.Group();
    const part = (w, h, d, m, x, y, z) => { const o = new THREE.Mesh(cube, m); o.scale.set(w, h, d); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; car.add(o); };
    part(4.4, 0.7, 1.8, M.white, 0, 0.62, 0); part(2.3, 0.55, 1.6, mat(2503224, { roughness: 0.2 }), -0.2, 1.22, 0);
    for (const x of [-1.4, 1.4]) for (const z of [-0.85, 0.85]) part(0.66, 0.66, 0.24, M.black, x, 0.33, z);
    car.position.set(c.x, 0, c.z);
    car.rotation.y = -c.dir;
    car.name = 'Parked car';
    g.add(car);
  }
  // 其他建物與設備
  for (const b of site.blocks) {
    if (b.kind === 'tank') { const o = new THREE.Mesh(cyl, M.black); o.scale.set(b.r, b.h, b.r); o.position.set(b.x, 0, b.z); add(o, b.name); continue; }
    const w = b.x1 - b.x0;
    const d = b.z1 - b.z0;
    const cx = (b.x0 + b.x1) / 2;
    const cz = (b.z0 + b.z1) / 2;
    if (b.kind === 'canopy') {
      box(w, 0.25, d, mat(b.roof, { roughness: 0.3, metalness: 0.4 }), cx, b.h, cz, b.name);
      for (const x of [b.x0 + 0.3, cx, b.x1 - 0.3]) for (const z of [b.z0 + 0.3, b.z1 - 0.3]) box(0.2, b.h, 0.2, grey, x, b.h / 2, z);
    } else {
      box(w, b.h, d, mat(b.color), cx, b.h / 2, cz, b.name);
      box(w - 0.6, 0.3, d - 0.6, mat(b.roof, { roughness: 0.5 }), cx, b.h + 0.15, cz);
    }
  }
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
  const bars = defs.bars.map(() => { const o = new THREE.Mesh(barGeo, M.yellow); o.castShadow = o.receiveShadow = true; o.name = 'Barrier bar'; group.add(o); return o; });
  const rocks = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), M.rock, defs.rocks.length);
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
