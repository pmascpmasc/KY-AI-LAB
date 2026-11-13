// 沙崙越野賽道的 3D 場景：依 course.js 的尺寸與高度函式建出地面、七關設施與標示。
// 配置與配色沿用「KY ROVER-01 SnapFit」頁面的賽道。
// 會被撞動的東西（三角錐、橫桿、石塊）另外由 buildProps 建立，位置每格從模擬讀回來。

import * as THREE from 'three';
import { W, ST, hMud, hGravel, CROSS, crossDir } from './course.js';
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

  // 各關的貼圖：鍍鋅格柵（樓梯、平台、下坡）、OSB 定向纖維板（交叉坡道）、礫石
  let seed = 7;
  const R = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
  const tex = (n, draw) => {
    const c = document.createElement('canvas');
    c.width = c.height = n;
    draw(c.getContext('2d'), n);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 4;
    return t;
  };
  const grating = tex(64, (c, n) => { c.fillStyle = '#9aa1a6'; c.fillRect(0, 0, n, n); c.fillStyle = '#2c3135'; for (let a = 0; a < n; a += 16) for (let b = 0; b < n; b += 8) c.fillRect(a + 3, b + 2, 11, 4); });
  const grate = (rx, ry) => { const t = grating.clone(); t.repeat.set(rx, ry); t.needsUpdate = true; return new THREE.MeshStandardMaterial({ map: t, metalness: 0.5, roughness: 0.55 }); };
  const osb = tex(256, (c, n) => {
    c.fillStyle = '#c9a66d'; c.fillRect(0, 0, n, n);
    for (let k = 0; k < 1100; k++) { c.save(); c.translate(R() * n, R() * n); c.rotate(R() * Math.PI); c.fillStyle = `hsl(${30 + R() * 14}, ${36 + R() * 26}%, ${46 + R() * 28}%)`; c.fillRect(-12, -3, 10 + R() * 24, 3 + R() * 5); c.restore(); }
  });
  const gravelTex = tex(128, (c, n) => {
    c.fillStyle = '#8b8a84'; c.fillRect(0, 0, n, n);
    for (let k = 0; k < 900; k++) { const l = 34 + R() * 40; c.fillStyle = `hsl(${30 + R() * 20}, ${4 + R() * 10}%, ${l}%)`; c.beginPath(); c.ellipse(R() * n, R() * n, 1.5 + R() * 3.5, 1.2 + R() * 2.6, R() * 3, 0, 6.3); c.fill(); }
  });
  gravelTex.repeat.set(16, 2);
  const UPV = new THREE.Vector3(0, 1, 0);
  const rod = (a, b, r, m = M.steel) => {                       // 兩點之間的一支圓管
    const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const o = new THREE.Mesh(new THREE.CylinderGeometry(r, r, d.length(), 8), m);
    o.position.set((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
    o.quaternion.setFromUnitVectors(UPV, d.normalize());
    return add(o);
  };

  // 1 跨越障礙：黃黑斜紋的橫樑（高 5／10／15／20 cm、厚 10 cm、有效寬度 2.4 m），兩端是立柱與底座
  for (const [x, h] of W.hurdles) {
    const hz = new THREE.MeshStandardMaterial({ map: hazardTex(8), roughness: 0.7 });
    add(new THREE.Mesh(new THREE.BoxGeometry(0.1, h, 2.4), [hz, hz, M.yellow, M.yellow, M.yellow, M.yellow]), `Hurdle ${h * 100}cm`).position.set(x, h / 2, ZO);
    for (const sd of [-1, 1]) {
      box(0.14, h + 0.06, 0.14, M.steel, x, (h + 0.06) / 2, ZO + sd * 1.28, 'Hurdle post');
      box(0.36, 0.02, 0.3, M.steel, x, 0.01, ZO + sd * 1.3, 'Hurdle base');
    }
    label(`${h * 100} cm`, x, h + 0.5, ZO + 1.6, true);
  }
  // 2 泥水坑：20 m × 2.4 m、邊框 10 cm；前後是水泥的進入區與離開區
  const mudX = (W.mud[0] + W.mud[1]) / 2;
  for (const s of [-1, 1]) box(20.2, 0.1, 0.1, M.concrete, mudX, 0.05, ZO + s * 1.25);
  for (const x of [W.mud[0] - 0.9, W.mud[1] + 0.9]) plane(1.8, 2.6, M.concrete, x, ZO, 0.004);
  field(20, 80, 10, hMud, M.mud, mudX, ZO, 'Mud');
  plane(19.8, 2.3, M.water, mudX, ZO, 0.062);
  // 3 樓梯與平台、4 下坡：鍍鋅鋼構。踏板、平台、坡面是格柵板，兩側有側樑與扶手，底下是立柱與斜撐。
  // 模擬裡樓梯與平台是實心的台階（履齒碰得到踢面），所以這裡踢面也封起來。
  const sw = W.stairs.width;
  const zs = [ZO - sw / 2, ZO + sw / 2];
  const sx0 = W.stairs.x0;
  for (let i = 0; i < W.stairs.n; i++) {
    const h = W.stairs.rise * (i + 1);
    box(ST.tread, 0.03, sw, [M.steel, M.steel, grate(3, 10), M.steel, M.steel, M.steel], sx0 + i * ST.tread + ST.tread / 2, h - 0.015, ZO, `Step ${i + 1}`);
    box(0.012, W.stairs.rise, sw, M.steel, sx0 + i * ST.tread + 0.006, h - W.stairs.rise / 2, ZO, 'Riser');
  }
  box(W.stairs.platform, 0.04, sw, [M.steel, M.steel, grate(34, 10), M.steel, M.steel, M.steel], ST.px0 + W.stairs.platform / 2, ST.top - 0.02, ZO, 'Platform');
  const rampLen = Math.hypot(ST.rampLen, ST.top);
  const ramp = box(rampLen, 0.04, sw, [M.steel, M.steel, grate(26, 10), M.steel, M.steel, M.steel], ST.pEnd + ST.rampLen / 2, ST.top / 2 - 0.02, ZO, 'Ramp');
  ramp.rotation.z = -Math.atan2(ST.top, ST.rampLen);
  for (const z of zs) {
    rod([sx0, 0.02, z], [ST.px0, ST.top - 0.06, z], 0.045);                    // 樓梯側樑
    rod([ST.px0, ST.top - 0.07, z], [ST.pEnd, ST.top - 0.07, z], 0.045);       // 平台邊樑
    rod([ST.pEnd, ST.top - 0.07, z], [ST.rEnd, 0.0, z], 0.045);                // 下坡邊樑
    for (let i = 0; i <= 4; i++) {                                             // 平台：立柱從地面到扶手，每 1 m 一支
      rod([ST.px0 + i, 0, z], [ST.px0 + i, ST.top + 1, z], 0.025);
      if (i < 4) rod([ST.px0 + i, 0.1, z], [ST.px0 + i + 1, ST.top - 0.12, z], 0.014);
    }
    for (const dy of [0.5, 1]) {                                               // 扶手：上下兩道，沿樓梯、平台、下坡
      rod([sx0, dy + 0.1, z], [ST.px0, ST.top + dy, z], 0.02, M.white);
      rod([ST.px0, ST.top + dy, z], [ST.pEnd, ST.top + dy, z], 0.02, M.white);
      rod([ST.pEnd, ST.top + dy, z], [ST.rEnd, dy + 0.05, z], 0.02, M.white);
    }
    rod([sx0, 0, z], [sx0, 1.1, z], 0.025);
    rod([ST.rEnd, 0, z], [ST.rEnd, 1.05, z], 0.025);
    for (const f of [0.35, 0.7]) rod([ST.pEnd + ST.rampLen * f, 0, z], [ST.pEnd + ST.rampLen * f, ST.top * (1 - f) + 1, z], 0.025);
  }
  for (let i = 0; i <= 4; i += 2) rod([ST.px0 + i, 0.25, zs[0]], [ST.px0 + i, 0.25, zs[1]], 0.014);
  label('5 階 × 20 cm・35°', W.stairs.x0 + 0.7, 2.6, ZO, true);
  label('20° 下坡', ST.pEnd + ST.rampLen / 2, 2.2, ZO + 1.2, true);
  // 6 交叉俯仰側傾坡道：1.2 m 見方、15° 的 OSB 坡板，一塊一塊照 course.js 的排法擺（看到的和模擬用的是同一組坡板）
  const crossX = (W.pitch[0] + W.pitch[1]) / 2;
  const gravelX = (W.gravel[0] + W.gravel[1]) / 2;
  {
    const top = { p: [], u: [], i: [] };
    const side = { p: [], i: [] };
    const sz = CROSS.size;
    for (let r = 0; r < CROSS.rows; r++) for (let c = 0; c < 2; c++) {
      const x = W.pitch[0] + CROSS.i0 + r * sz;
      const z = ZR - 1.2 + c * sz;
      const d = crossDir(r, c);
      const hgt = (u, v) => (CROSS.rise / sz) * (d === 0 ? u : d === 1 ? v : d === 2 ? sz - u : sz - v);
      const cs = [[0, 0], [sz, 0], [sz, sz], [0, sz]];
      const b = top.p.length / 3;
      const ou = R(), ov = R();
      for (const [u, v] of cs) { top.p.push(x + u, CROSS.deck + hgt(u, v), z + v); top.u.push(ou + u / 2.4, ov + v / 2.4); }
      top.i.push(b, b + 3, b + 2, b, b + 2, b + 1);
      for (let k = 0; k < 4; k++) {                               // 四個側面：有高度的才畫
        const [u0, v0] = cs[k];
        const [u1, v1] = cs[(k + 1) % 4];
        const h0 = hgt(u0, v0), h1 = hgt(u1, v1);
        if (h0 + h1 < 1e-6) continue;
        const q = side.p.length / 3;
        side.p.push(x + u0, CROSS.deck, z + v0, x + u1, CROSS.deck, z + v1, x + u1, CROSS.deck + h1, z + v1, x + u0, CROSS.deck + h0, z + v0);
        side.i.push(q, q + 1, q + 2, q, q + 2, q + 3);
      }
    }
    const mk = (o, material, name) => {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(o.p, 3));
      if (o.u) geo.setAttribute('uv', new THREE.Float32BufferAttribute(o.u, 2));
      geo.setIndex(o.i);
      geo.computeVertexNormals();
      add(new THREE.Mesh(geo, material), name);
    };
    mk(top, new THREE.MeshStandardMaterial({ map: osb, roughness: 0.9, side: THREE.DoubleSide }), 'Crossing ramp panels');
    mk(side, new THREE.MeshStandardMaterial({ color: 0x6b5637, roughness: 1, side: THREE.DoubleSide }), 'Crossing ramp sides');
    const deckTex = osb.clone();
    deckTex.repeat.set(8, 1);
    deckTex.needsUpdate = true;
    plane(20, 2.4, new THREE.MeshStandardMaterial({ map: deckTex, roughness: 0.9 }), crossX, ZR, CROSS.deck - 0.002);
  }
  for (const s of [-1, 1]) box(20.2, 0.1, 0.1, M.concrete, crossX, 0.05, ZR + s * 1.25);
  // 7 礫石堆坡面：整條鋪礫石，中段是約 1 m 高的碎石堆，兩側是水泥矮牆
  field(20, 100, 14, hGravel, new THREE.MeshStandardMaterial({ map: gravelTex, roughness: 1 }), gravelX, ZR, 'Gravel');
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
