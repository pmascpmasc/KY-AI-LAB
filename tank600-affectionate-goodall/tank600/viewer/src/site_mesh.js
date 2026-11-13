// 沙崙場地物件的 3D 模型：樹、路燈、紅綠燈、門架、告示牌、建物、水塔、天空。
// 位置與大小來自 site.js（空拍圖上人工標的），碰撞體也在 site.js（siteColliders），這裡只管長相。
// 樹種、建物立面、燈具型式照片上看不出來，用的是台灣常見的樣式，不是現場實物的複製。

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { canopyPosts, TRUNK_K } from './site.js';

const rng = (seed) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);

function canvasTex(w, h, draw, repeat = true) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
const rep = (tex, nx, ny) => { const t = tex.clone(); t.repeat.set(nx, ny); t.needsUpdate = true; return t; };

// 沿一串點拉出的圓管，每個點可以有不同半徑（樹幹、枝條、燈桿、燈臂）。貼圖 u 繞一圈、v 沿長度。
function tube(pts, radii, sides, uRep = 1, vPerM = 1) {
  const pos = [], nor = [], uv = [], idx = [];
  const t = V(), a = V(), b = V(), ref = V(1, 0, 0);
  let len = 0;
  for (let i = 0; i < pts.length; i++) {
    t.copy(pts[Math.min(i + 1, pts.length - 1)]).sub(pts[Math.max(i - 1, 0)]).normalize();
    b.crossVectors(t, ref);
    if (b.lengthSq() < 1e-4) b.crossVectors(t, ref.set(0, 0, 1));
    b.normalize();
    a.crossVectors(b, t).normalize();
    ref.copy(a);
    if (i) len += pts[i].distanceTo(pts[i - 1]);
    for (let k = 0; k <= sides; k++) {
      const th = (k / sides) * Math.PI * 2;
      const nx = a.x * Math.cos(th) + b.x * Math.sin(th), ny = a.y * Math.cos(th) + b.y * Math.sin(th), nz = a.z * Math.cos(th) + b.z * Math.sin(th);
      pos.push(pts[i].x + nx * radii[i], pts[i].y + ny * radii[i], pts[i].z + nz * radii[i]);
      nor.push(nx, ny, nz);
      uv.push((k / sides) * uRep, len * vPerM);
    }
  }
  for (let i = 0; i < pts.length - 1; i++) for (let k = 0; k < sides; k++) { const p = i * (sides + 1) + k, q = p + sides + 1; idx.push(p, p + 1, q, p + 1, q + 1, q); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}
const at = (geo, x, y, z) => { geo.translate(x, y, z); return geo; };

// ---------------------------------------------------------------- 樹
// 三種樹形。尺寸是「標準樹」的公尺數，種到場地上時再依標註的樹冠半徑與樹高縮放。
const KINDS = {
  round: { r: 0.2, trunk: 2.1, scaff: 5, split: 0.85, len: 2.3, lenK: 0.68, kids: [3, 3], bend: 0.05, card: 1.0, flat: 0 },   // 圓冠闊葉樹：主幹低處分叉，樹冠寬圓
  tier: { r: 0.17, H: 8.2, levels: 5, whorl: 4, split: 1.38, len: 2.7, lenK: 0.5, kids: [4], bend: 0.0, card: 1.05, flat: 1 },  // 層狀樹冠：側枝一層一層水平展開
  oval: { r: 0.15, H: 6.6, levels: 6, whorl: 4, split: 0.8, len: 1.45, lenK: 0.62, kids: [3], bend: 0.09, card: 0.85, flat: 0 }, // 卵形樹冠：主幹直上、側枝斜上
};
// lite：遠景用的簡化版，不畫最末端的細枝、葉簇少而大
function makeTree(kind, seed, r0 = KINDS[kind].r, lite = false) {
  const K = KINDS[kind];
  const R = rng(seed);
  const wood = [];
  const cards = [];
  const side = (d, ang, az) => {                 // 從方向 d 偏開 ang，繞 d 轉 az
    const u = Math.abs(d.y) > 0.9 ? V(1, 0, 0) : UP;
    const a = V().crossVectors(d, u).normalize();
    const b = V().crossVectors(d, a);
    return d.clone().multiplyScalar(Math.cos(ang)).addScaledVector(a, Math.sin(ang) * Math.cos(az)).addScaledVector(b, Math.sin(ang) * Math.sin(az)).normalize();
  };
  const card = K.card * (lite ? 1.45 : 1.15);
  const leafAt = (p, n, shade) => { for (let i = 0; i < n; i++) cards.push({ p: p.clone().add(V(R() - 0.5, (R() - 0.5) * (K.flat ? 0.25 : 0.7), R() - 0.5).multiplyScalar(card * 0.8)), s: card * (0.8 + R() * 0.5), shade }); };
  const branch = (from, dir, len, r, depth) => {
    const last = depth > K.kids.length;
    const segs = last ? 2 : 3;
    const pts = [from.clone()], rad = [r], d = dir.clone();
    for (let i = 1; i <= segs; i++) {
      d.x += (R() - 0.5) * 0.24; d.z += (R() - 0.5) * 0.24; d.y += K.bend; d.normalize();
      pts.push(pts[i - 1].clone().addScaledVector(d, len / segs));
      rad.push(r * (1 - 0.5 * (i / segs)));
    }
    if (!last) wood.push(tube(pts, rad, depth === 1 ? 5 : 4, 1, 0.5));
    else if (!lite) wood.push(tube([pts[0], pts[2]], [rad[0], rad[2]], 3, 1, 0.5));
    if (last) { leafAt(pts[1], 1, 1); leafAt(pts[2], lite ? 1 : 2, 1); return; }
    leafAt(pts[segs], 1, 0.72);                                         // 內層的葉子，顏色較暗
    const n = K.kids[depth - 1];
    const az0 = R() * 6.283;
    for (let k = 0; k < n; k++) branch(pts[segs - (k % 2)], side(d, (K.flat ? 0.6 : 0.62) * (0.8 + R() * 0.4), az0 + (k / n) * 6.283 + (R() - 0.5) * 0.6), len * K.lenK * (0.85 + R() * 0.3), r * 0.55, depth + 1);
  };
  // 主幹：根部外擴，略微傾斜
  const lean = V((R() - 0.5) * 0.1, 1, (R() - 0.5) * 0.1).normalize();
  const TH = K.H ? K.H * 0.93 : K.trunk;
  const ys = K.H ? [0, 0.01, 0.03, 0.07, 0.18, 0.32, 0.46, 0.6, 0.74, 0.87, 1] : [0, 0.03, 0.08, 0.18, 0.4, 0.7, 1];
  const tp = ys.map((y) => lean.clone().multiplyScalar(TH * y).add(V(Math.sin(y * 4 + seed) * 0.05 * y, 0, Math.cos(y * 3 + seed) * 0.05 * y)));
  wood.push(tube(tp, ys.map((y) => r0 * (1 - (K.H ? 0.86 : 0.28) * y) * (1 + 0.6 * Math.exp(-(TH * y) / 0.22))), 10, 2, 0.5));
  const top = tp[tp.length - 1];
  if (K.H) {
    for (let j = 0; j < K.levels; j++) {
      const f = j / (K.levels - 1);
      const p = lean.clone().multiplyScalar(TH * (0.36 + 0.6 * f));
      const az0 = R() * 6.283;
      for (let k = 0; k < K.whorl; k++) branch(p, side(lean, K.split * (0.92 + R() * 0.16), az0 + (k / K.whorl) * 6.283 + (R() - 0.5) * 0.4), K.len * (1 - (kind === 'tier' ? 0.62 : 0.45) * f) * (0.85 + R() * 0.3) * (kind === 'oval' ? 0.75 + 0.5 * Math.sin(Math.PI * Math.min(1, f + 0.25)) : 1), r0 * 0.34 * (1 - 0.5 * f), 1);
    }
    leafAt(top, 4, 1);
  } else {
    const az0 = R() * 6.283;
    for (let k = 0; k < K.scaff; k++) branch(top, side(lean, K.split * (0.8 + R() * 0.35), az0 + (k / K.scaff) * 6.283 + (R() - 0.5) * 0.5), K.len * (0.85 + R() * 0.3), r0 * 0.6, 1);
    branch(top, side(lean, 0.18, R() * 6.283), K.len * 1.05, r0 * 0.55, 1);        // 往上的中央枝，補滿樹冠頂
  }
  // 葉片：每一簇是兩片交叉的貼圖面。法線朝樹冠外，整棵樹受光像一團；靠內、靠下的葉子壓暗。
  const c = cards.reduce((s, k) => s.add(k.p), V()).multiplyScalar(1 / cards.length);
  const rc = Math.max(...cards.map((k) => k.p.distanceTo(c)));
  const pos = [], nor = [], uv = [], col = [], idx = [];
  const quad = (p, a, b, s, n, shade) => {
    const i0 = pos.length / 3;
    for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      pos.push(p.x + (a.x * u + b.x * v) * s / 2, p.y + (a.y * u + b.y * v) * s / 2, p.z + (a.z * u + b.z * v) * s / 2);
      nor.push(n.x, n.y, n.z); uv.push((u + 1) / 2, (v + 1) / 2); col.push(shade, shade, shade);
    }
    idx.push(i0, i0 + 1, i0 + 2, i0, i0 + 2, i0 + 3);
  };
  let H0 = 0;
  const radial = [];
  for (const k of cards) {
    const out = k.p.clone().sub(c).normalize();
    const n = out.clone().multiplyScalar(0.85).add(V(0, 0.4, 0)).normalize();
    const f = K.flat ? V((R() - 0.5) * 0.7, 1, (R() - 0.5) * 0.7).normalize() : out.clone().multiplyScalar(0.5).add(V(R() - 0.5, R() - 0.5, R() - 0.5).multiplyScalar(1.6)).normalize();
    const a = V().crossVectors(f, V(R() - 0.5, R() - 0.5, R() - 0.5)).normalize();
    const b = V().crossVectors(f, a);
    const shade = k.shade * (0.58 + 0.42 * Math.min(1, k.p.distanceTo(c) / rc)) * (0.86 + 0.2 * Math.min(1, Math.max(0, (k.p.y - c.y) / rc + 0.5)));
    quad(k.p, a, b, k.s, n, shade);
    quad(k.p, K.flat ? side(a, 0.5, R() * 6.283) : f, b, k.s, n, shade);
    H0 = Math.max(H0, k.p.y + k.s * 0.3);
    radial.push(Math.hypot(k.p.x, k.p.z) + k.s * 0.3);
  }
  radial.sort((x, y) => x - y);
  const leaves = new THREE.BufferGeometry();
  leaves.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  leaves.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  leaves.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  leaves.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  leaves.setIndex(idx);
  return { wood: mergeGeometries(wood), leaves, H0, R0: radial[Math.floor(radial.length * 0.92)], r0: r0 };
}

// 風：樹幹以上跟著時間左右擺，葉片另外有細碎的顫動。uTime 由 tick() 更新。
const uTime = { value: 0 };
function windy(material, flutter) {
  material.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = uTime;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;').replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
        float swPh = instanceMatrix[3].x * 0.37 + instanceMatrix[3].z * 0.29;
      #else
        float swPh = 0.0;
      #endif
      float swK = max(position.y - 1.4, 0.0);
      transformed.x += (sin(uTime * 1.3 + swPh) + 0.4 * sin(uTime * 2.7 + swPh * 1.9 + position.y)) * 0.011 * swK;
      transformed.z += (cos(uTime * 1.1 + swPh * 1.3) + 0.4 * sin(uTime * 3.1 + swPh + position.x)) * 0.008 * swK;
      ${flutter ? 'transformed += normal * sin(uTime * 5.5 + position.x * 7.0 + position.z * 5.0 + position.y * 3.0) * 0.014;' : ''}`);
    // 葉片兩面都用同一個朝外的法線，背面不翻轉，不然樹冠會一半發黑
    if (flutter) sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace('gl_FrontFacing ? 1.0 : - 1.0', '1.0'));
  };
  material.customProgramCacheKey = () => `windy${flutter ? 1 : 0}`;
  return material;
}

// ---------------------------------------------------------------- 整個場地
export function buildSite(site, mat) {
  const g = new THREE.Group();
  g.name = 'Site';
  const m4 = new THREE.Matrix4();
  const q4 = new THREE.Quaternion();
  const inst = (geo, material, list, shadow = true) => {      // list = [[x, y, z, sx, sy, sz, 繞 y 軸的角度], ...]
    const im = new THREE.InstancedMesh(geo, material, list.length);
    list.forEach((e, i) => im.setMatrixAt(i, m4.compose(V(e[0], e[1], e[2]), q4.setFromAxisAngle(UP, e[6] || 0), V(e[3] ?? 1, e[4] ?? 1, e[5] ?? 1))));
    im.castShadow = shadow; im.receiveShadow = true;
    g.add(im);
    return im;
  };
  const add = (geo, material, x = 0, y = 0, z = 0, name = '') => { const o = new THREE.Mesh(geo, material); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; o.name = name; g.add(o); return o; };
  const box = (w, h, d, material, x, y, z, name) => add(new THREE.BoxGeometry(w, h, d), material, x, y, z, name);
  const grey = mat(0xaab0b4, { metalness: 0.6, roughness: 0.42 });        // 熱浸鍍鋅鋼
  const dark = mat(0x23272a, { roughness: 0.6 });
  const concrete = mat(0xb9b9b2, { roughness: 0.95 });

  // 天空：地平線偏白、天頂偏藍的圓頂
  const sky = new THREE.Mesh(new THREE.SphereGeometry(480, 24, 12), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: 'varying float vY; void main() { vY = normalize(position).y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'varying float vY; void main() { float k = pow(clamp(vY, 0.0, 1.0), 0.55); gl_FragColor = vec4(mix(vec3(0.86, 0.91, 0.94), vec3(0.47, 0.66, 0.86), k), 1.0); }',
  }));
  sky.position.set(50, -2, 0);
  sky.name = 'Sky';
  g.add(sky);

  // ---- 樹：每種樹形兩個樣本，全場共用（InstancedMesh）
  const bark = canvasTex(128, 256, (c, w, h) => {
    const R = rng(11);
    c.fillStyle = '#756a5b'; c.fillRect(0, 0, w, h);
    for (let i = 0; i < 300; i++) {
      const x = R() * w, y = R() * h - 40, len = 20 + R() * 80;
      c.strokeStyle = `rgba(${R() < 0.62 ? '40,33,26' : '160,150,132'},${0.22 + R() * 0.4})`;
      c.lineWidth = 1 + R() * 2.6;
      c.beginPath(); c.moveTo(x, y); c.bezierCurveTo(x + (R() - 0.5) * 9, y + len * 0.3, x + (R() - 0.5) * 9, y + len * 0.7, x + (R() - 0.5) * 6, y + len); c.stroke();
    }
  });
  const leafTex = canvasTex(256, 256, (c) => {
    const R = rng(5);
    for (let i = 0; i < 52; i++) {
      const a = R() * 6.283, d = Math.sqrt(R()) * 98, L = 26 + R() * 22, wd = L * (0.32 + R() * 0.14), l = 22 + R() * 20;
      c.save(); c.translate(128 + Math.cos(a) * d, 128 + Math.sin(a) * d); c.rotate(R() * 6.283);
      c.fillStyle = `hsl(${88 + R() * 32}, ${40 + R() * 18}%, ${l}%)`;
      c.beginPath(); c.moveTo(-L / 2, 0); c.quadraticCurveTo(0, -wd, L / 2, 0); c.quadraticCurveTo(0, wd, -L / 2, 0); c.fill();
      c.strokeStyle = `hsla(92, 42%, ${l + 16}%, .75)`; c.lineWidth = 1; c.beginPath(); c.moveTo(-L / 2, 0); c.lineTo(L / 2, 0); c.stroke();
      c.restore();
    }
  }, false);
  const barkMat = windy(new THREE.MeshStandardMaterial({ map: bark, bumpMap: bark, bumpScale: 0.6, roughness: 0.95 }), false);
  const leafMat = windy(new THREE.MeshStandardMaterial({ map: leafTex, alphaTest: 0.42, side: THREE.DoubleSide, vertexColors: true, roughness: 0.82 }), true);
  const variants = [['round', 3], ['round', 17], ['tier', 5], ['tier', 23], ['oval', 9], ['oval', 31]].map(([kind, seed]) => {
    const R0 = makeTree(kind, seed).R0;                      // 先量樹冠半徑，再用「樹冠半徑 × TRUNK_K」的幹徑重做同一棵
    return { kind, ...makeTree(kind, seed, R0 * TRUNK_K), lite: makeTree(kind, seed, R0 * TRUNK_K, true), list: [] };
  });
  for (const t of site.trees) {
    const pick = Math.floor(t.hue * 1000);
    const kind = t.r < 0.95 ? 'oval' : pick % 5 < 3 ? 'round' : 'tier';
    variants.filter((v) => v.kind === kind)[pick % 2].list.push(t);
  }
  let tris = 0;
  for (const v of variants) {
    if (!v.list.length) continue;
    // 橫向依樹冠半徑縮放（樹幹跟著變粗，和碰撞體的算法一致）、高度依樹高，各自轉一個角度
    // 賽道附近的樹用完整版並投影子（影子只算車子周圍那一塊）；遠處的樹帶用簡化版、不投影子
    const nearCourse = (t) => Math.abs(t.z) < 22 && t.x > -25 && t.x < 140;
    for (const near of [true, false]) {
      const list = v.list.filter((t) => nearCourse(t) === near);
      if (!list.length) continue;
      const m = near ? v : v.lite;                           // 遠處用簡化版
      const rows = list.map((t) => [t.x, 0, t.z, t.r / m.R0, t.h / m.H0, t.r / m.R0, t.hue * 6.283]);
      inst(m.wood, barkMat, rows, near).name = `Trees ${v.kind} wood`;
      const lf = inst(m.leaves, leafMat, rows, near);
      tris += list.length * (m.wood.index.count + m.leaves.index.count) / 3;
      lf.name = `Trees ${v.kind} leaves`;
      list.forEach((t, i) => lf.setColorAt(i, new THREE.Color().setHSL(0.24 + 0.07 * (t.hue - 0.5), 0.22, 0.74 + 0.22 * ((t.hue * 7) % 1))));
    }
  }
  g.userData.treeTris = Math.round(tris);
  g.userData.treeCount = site.trees.length;

  // ---- 路燈：錐形燈桿（底座、檢修孔蓋）、上彎的燈臂、LED 燈具
  const armPts = [];
  for (let i = 0; i <= 8; i++) { const t = i / 8; armPts.push(V(2 * (1 - t) * t * 0.25 + t * t * 1.9, 7.55 * (1 - t) * (1 - t) + 2 * (1 - t) * t * 8.5 + t * t * 8.42, 0)); }
  const poleGeo = mergeGeometries([
    tube([V(0, 0.45, 0), V(0, 4, 0), V(0, 7.6, 0)], [0.095, 0.075, 0.055], 12),
    at(new THREE.CylinderGeometry(0.115, 0.125, 0.45, 12), 0, 0.225, 0), at(new THREE.CylinderGeometry(0.21, 0.21, 0.03, 12), 0, 0.015, 0),
    at(new THREE.BoxGeometry(0.03, 0.26, 0.1), 0.1, 0.95, 0), at(new THREE.SphereGeometry(0.058, 8, 6), 0, 7.6, 0),
  ]);
  const armGeo = mergeGeometries([tube(armPts, armPts.map((_, i) => 0.04 - 0.008 * (i / 8)), 8), at(new THREE.SphereGeometry(1, 12, 8).scale(0.36, 0.07, 0.15), 2.2, 8.44, 0)]);
  const lensGeo = at(new THREE.BoxGeometry(0.44, 0.016, 0.18), 2.22, 8.385, 0);
  const armRows = site.lamps.flatMap((l) => (l.twin ? [0, Math.PI] : [0]).map((k) => [l.x, l.h - 8, l.z, 1, 1, 1, -(l.dir + k)]));
  inst(poleGeo, grey, site.lamps.map((l) => [l.x, 0, l.z, 1, l.h / 8, 1, -l.dir])).name = 'Lamp poles';
  inst(armGeo, grey, armRows).name = 'Lamp arms';
  inst(lensGeo, mat(0xf2f2ea, { emissive: 0xfff6d8, emissiveIntensity: 0.35, roughness: 0.3 }), armRows, false);

  // ---- 紅綠燈：錐形號誌桿、懸臂、橫式三色燈頭（兩面，各有遮光罩）。兩組方向輪流放行。
  const mastGeo = mergeGeometries([
    tube([V(0, 0, 0), V(0, 3, 0), V(0, 6.2, 0)], [0.14, 0.12, 0.1], 14),
    at(new THREE.CylinderGeometry(0.26, 0.26, 0.035, 14), 0, 0.018, 0), at(new THREE.CylinderGeometry(0.105, 0.105, 0.04, 14), 0, 6.22, 0),
    at(new THREE.BoxGeometry(0.03, 0.3, 0.12), 0.14, 1.0, 0),
  ]);
  const sarmGeo = tube([V(0, 5.72, 0), V(0.5, 5.86, 0), V(1, 5.92, 0)], [0.085, 0.07, 0.05], 10);        // 長度 1，種的時候沿 x 拉長
  const visor = (x, z) => { const v = new THREE.CylinderGeometry(0.165, 0.165, 0.22, 12, 1, true, Math.PI / 2, Math.PI); v.rotateX(Math.PI / 2); return at(v, x, 0, z); };
  const headGeo = mergeGeometries([
    new THREE.BoxGeometry(1.26, 0.44, 0.2),
    ...[-0.4, 0, 0.4].flatMap((x) => [visor(x, 0.21), visor(x, -0.21)]),
    at(new THREE.BoxGeometry(0.05, 0.34, 0.05), -0.4, 0.38, 0), at(new THREE.BoxGeometry(0.05, 0.34, 0.05), 0.4, 0.38, 0),
  ]);
  const lens = new THREE.CircleGeometry(0.135, 20);
  const masts = new Map();
  const sarms = [];
  const heads = [];
  const bulbs = [[[], [], []], [[], [], []]];         // [方向組][紅、黃、綠]
  for (const s of site.signals) {
    masts.set(`${s.x.toFixed(1)},${s.z.toFixed(1)}`, [s.x, 0, s.z, 1, s.h / 6.2, 1, -s.dir]);
    const cx = Math.cos(s.dir), cz = Math.sin(s.dir), y0 = s.h - 6.2;
    sarms.push([s.x, y0, s.z, s.len, 1, 1, -s.dir]);
    for (const f of s.len > 5 ? [0.5, 0.92] : [0.88]) {
      const hx = s.x + cx * s.len * f, hz = s.z + cz * s.len * f, hy = y0 + 5.72 + 0.2 * f - 0.52;
      heads.push([hx, hy, hz, 1, 1, 1, -s.dir]);
      [-0.4, 0, 0.4].forEach((o, c) => { for (const sd of [-1, 1]) bulbs[s.group][c].push([hx + cx * o * sd - cz * sd * 0.102, hy, hz + cz * o * sd + cx * sd * 0.102, 1, 1, 1, -s.dir + (sd > 0 ? 0 : Math.PI)]); });
    }
  }
  inst(mastGeo, grey, [...masts.values()]).name = 'Signal masts';
  inst(sarmGeo, grey, sarms).name = 'Signal arms';
  inst(headGeo, mat(0x15181a, { roughness: 0.55, side: THREE.DoubleSide }), heads).name = 'Signal heads';
  const lampMats = bulbs.map((grp) => grp.map((list, c) => {
    const m = new THREE.MeshStandardMaterial({ color: [0x3a0c0c, 0x3a2e0a, 0x0a2e18][c], emissive: [0xff2a1a, 0xffc400, 0x22e070][c], emissiveIntensity: 0, roughness: 0.35 });
    inst(lens, m, list, false);
    return m;
  }));

  // ---- 細鋼管：門架的桁架、告示牌立柱（全部一個 InstancedMesh）
  const struts = [];
  const strut = (a, b, r) => struts.push([a, b, r]);
  // 門架：兩側各兩支立柱加斜撐，上面是四根弦桿的方形桁架橫跨道路
  for (const p of site.gantries) {
    const A = V(p.x1, 0, p.z1), B = V(p.x2, 0, p.z2);
    const u = B.clone().sub(A).normalize();
    const w = V(-u.z, 0, u.x).multiplyScalar(0.45);
    const top = p.h + 0.9;
    for (const E of [A, B]) {
      for (const s of [-1, 1]) {
        strut(E.clone().addScaledVector(w, s), E.clone().addScaledVector(w, s).setY(top), 0.11);
        box(0.5, 0.04, 0.5, grey, E.x + w.x * s, 0.02, E.z + w.z * s, 'Gantry base');
      }
      for (let y = 1.2, k = 0; y < p.h; y += 1.3, k++) {
        strut(E.clone().sub(w).setY(y), E.clone().add(w).setY(y), 0.035);
        if (y + 1.3 < p.h) strut(E.clone().addScaledVector(w, k % 2 ? 1 : -1).setY(y), E.clone().addScaledVector(w, k % 2 ? -1 : 1).setY(y + 1.3), 0.03);
      }
    }
    const len = A.distanceTo(B);
    const n = Math.max(2, Math.round(len / 1.5));
    for (const s of [-1, 1]) for (const y of [p.h, top]) strut(A.clone().addScaledVector(w, s).setY(y), B.clone().addScaledVector(w, s).setY(y), 0.055);
    for (let i = 0; i <= n; i++) {
      const P = A.clone().lerp(B, i / n), Q = A.clone().lerp(B, Math.min(1, (i + 1) / n));
      for (const s of [-1, 1]) {
        strut(P.clone().addScaledVector(w, s).setY(p.h), P.clone().addScaledVector(w, s).setY(top), 0.028);
        if (i < n) strut(P.clone().addScaledVector(w, s).setY(i % 2 ? top : p.h), Q.clone().addScaledVector(w, s).setY(i % 2 ? p.h : top), 0.024);
      }
      for (const y of [p.h, top]) strut(P.clone().sub(w).setY(y), P.clone().add(w).setY(y), 0.028);
    }
  }
  // 導向告示牌：黃底黑箭頭的反光牌面，兩支立柱
  const chevron = canvasTex(256, 86, (c, w, h) => {
    c.fillStyle = '#f2c200'; c.fillRect(0, 0, w, h);
    c.strokeStyle = '#141414'; c.lineWidth = 15; c.lineJoin = 'miter';
    for (let x = 22; x < w; x += 58) { c.beginPath(); c.moveTo(x, 8); c.lineTo(x + 28, h / 2); c.lineTo(x, h - 8); c.stroke(); }
    c.lineWidth = 5; c.strokeRect(2, 2, w - 4, h - 4);
  }, false);
  const signFace = new THREE.MeshStandardMaterial({ map: chevron, roughness: 0.45 });
  for (const s of site.signs) {
    add(new THREE.BoxGeometry(1.5, 0.5, 0.03), [grey, grey, grey, grey, signFace, signFace], s.x, 1.35, s.z, 'Chevron sign');
    for (const dx of [-0.7, 0.7]) strut(V(s.x + dx, 0, s.z - 0.04), V(s.x + dx, 1.62, s.z - 0.04), 0.03);
  }

  // ---- 建物與設備
  const tex = {
    // 辦公樓一個開間（3.6 m 見方）：外牆、帶狀窗、窗框
    office: (wall) => canvasTex(128, 128, (c, w, h) => {
      c.fillStyle = wall; c.fillRect(0, 0, w, h);
      c.fillStyle = 'rgba(0,0,0,.07)'; c.fillRect(0, h - 5, w, 5);
      const gr = c.createLinearGradient(0, 30, 0, 96);
      gr.addColorStop(0, '#74909f'); gr.addColorStop(1, '#33424e');
      c.fillStyle = gr; c.fillRect(8, 30, w - 16, 66);
      c.fillStyle = '#cfd4d6';
      for (const x of [8, 46, 84, w - 11]) c.fillRect(x, 30, 3, 66);
      c.fillRect(8, 30, w - 16, 3); c.fillRect(8, 93, w - 16, 3); c.fillRect(8, 60, w - 16, 2);
    }),
    // 浪板：直條的明暗
    corrugated: (base) => canvasTex(64, 64, (c, w, h) => { c.fillStyle = base; c.fillRect(0, 0, w, h); for (let x = 0; x < w; x += 8) { c.fillStyle = 'rgba(255,255,255,.16)'; c.fillRect(x, 0, 3, h); c.fillStyle = 'rgba(0,0,0,.16)'; c.fillRect(x + 4, 0, 3, h); } }),
    shutter: () => canvasTex(64, 64, (c, w, h) => { c.fillStyle = '#8d949a'; c.fillRect(0, 0, w, h); for (let y = 0; y < h; y += 6) { c.fillStyle = 'rgba(0,0,0,.22)'; c.fillRect(0, y, w, 2); } }),
    solar: () => canvasTex(128, 128, (c, w, h) => { c.fillStyle = '#16233a'; c.fillRect(0, 0, w, h); c.strokeStyle = '#8f9aa6'; c.lineWidth = 3; c.strokeRect(1, 1, w - 2, h - 2); c.strokeStyle = 'rgba(190,205,220,.35)'; c.lineWidth = 1; for (let i = 16; i < w; i += 16) { c.beginPath(); c.moveTo(i, 0); c.lineTo(i, h); c.moveTo(0, i); c.lineTo(w, i); c.stroke(); } }),
    // 崗亭的一面：下半牆板、上半玻璃窗
    booth: (door) => canvasTex(128, 128, (c, w, h) => {
      c.fillStyle = '#eceeed'; c.fillRect(0, 0, w, h);
      const gr = c.createLinearGradient(0, 24, 0, 78);
      gr.addColorStop(0, '#8fb0c0'); gr.addColorStop(1, '#3d5563');
      c.fillStyle = gr; c.fillRect(10, 24, w - 20, 54);
      c.fillStyle = '#9aa2a6'; c.fillRect(10, 24, w - 20, 3); c.fillRect(10, 75, w - 20, 3); c.fillRect(62, 24, 3, 54);
      if (door) { c.fillStyle = '#d5d8d6'; c.fillRect(74, 22, 40, 106); c.strokeStyle = '#7d8589'; c.lineWidth = 2; c.strokeRect(74, 22, 40, 106); c.fillStyle = gr; c.fillRect(80, 30, 28, 42); c.fillStyle = '#555'; c.fillRect(78, 82, 4, 9); }
      c.fillStyle = 'rgba(0,0,0,.1)'; c.fillRect(0, h - 8, w, 8);
    }, false),
  };
  for (const b of site.blocks) {
    if (b.kind === 'tank') {                                 // 塑膠水塔：桶身有補強環、圓頂、人孔蓋，放在水泥座上
      const prof = [new THREE.Vector2(0, 0), new THREE.Vector2(b.r, 0)];
      for (let i = 0; i <= 10; i++) prof.push(new THREE.Vector2(b.r * (1 + (i % 2 ? 0.035 : 0)), 0.05 + b.h * 0.84 * (i / 10)));
      prof.push(new THREE.Vector2(b.r * 0.86, b.h * 0.93), new THREE.Vector2(b.r * 0.5, b.h * 0.99), new THREE.Vector2(b.r * 0.24, b.h), new THREE.Vector2(b.r * 0.24, b.h + 0.07), new THREE.Vector2(0, b.h + 0.07));
      add(new THREE.LatheGeometry(prof, 28), dark, b.x, 0.12, b.z, b.name);
      box(b.r * 2.3, 0.12, b.r * 2.3, concrete, b.x, 0.06, b.z);
      continue;
    }
    const w = b.x1 - b.x0, d = b.z1 - b.z0, cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2;
    const hex = `#${b.color.toString(16).padStart(6, '0')}`;
    if (b.kind === 'canopy') {                               // 車棚：兩排立柱、橫樑、微斜的太陽能板屋頂
      const posts = canopyPosts(b);
      for (const [x, z] of posts) strut(V(x, 0, z), V(x, b.h + (z > cz ? 0.25 : 0), z), 0.07);
      for (const x of [...new Set(posts.map((p) => p[0]))]) strut(V(x, b.h, b.z0 + 0.3), V(x, b.h + 0.25, b.z1 - 0.3), 0.06);
      const t = tex.solar();
      t.repeat.set(Math.round(w / 1.1), Math.round(d / 1.7));
      const roof = box(w, 0.08, d + 0.4, [grey, grey, new THREE.MeshStandardMaterial({ map: t, roughness: 0.25, metalness: 0.3 }), grey, grey, grey], cx, b.h + 0.22, cz, b.name);
      roof.rotation.x = Math.atan2(0.25, d);
    } else if (b.h > 9) {                                    // 主建築：三層樓的帶狀窗立面、女兒牆、屋頂的樓梯間與空調主機
      const floors = Math.round(b.h / 3.6);
      const t = tex.office(hex);
      const mx = new THREE.MeshStandardMaterial({ map: rep(t, Math.round(d / 3.6), floors), roughness: 0.6 });
      const mz = new THREE.MeshStandardMaterial({ map: rep(t, Math.round(w / 3.6), floors), roughness: 0.6 });
      const roof = mat(b.roof, { roughness: 0.9 });
      add(new THREE.BoxGeometry(w, b.h, d), [mx, mx, roof, roof, mz, mz], cx, b.h / 2, cz, b.name);
      const wall = mat(b.color);
      for (const s of [-1, 1]) { box(w, 0.9, 0.25, wall, cx, b.h + 0.45, cz + s * (d / 2 - 0.125)); box(0.25, 0.9, d, wall, cx + s * (w / 2 - 0.125), b.h + 0.45, cz); }
      box(6, 3, 5, wall, cx - w / 4, b.h + 1.5, cz - d / 4, 'Stair penthouse');
      for (let i = 0; i < 4; i++) { box(2.2, 1.5, 1.1, grey, cx + 3 + (i % 2) * 3.2, b.h + 0.85, cz + 4 + Math.floor(i / 2) * 3, 'Rooftop unit'); }
      box(7, 0.25, 2.4, wall, cx + w / 2 + 1.2, 3.3, cz, 'Entrance canopy').rotation.y = Math.PI / 2;
    } else if (w > 20) {                                     // 倉庫：浪板牆、斜屋頂、朝賽道的那一面有四扇鐵捲門
      const t = tex.corrugated(hex);
      const mx = new THREE.MeshStandardMaterial({ map: rep(t, d / 1.2, 1), roughness: 0.55, metalness: 0.3 });
      const mz = new THREE.MeshStandardMaterial({ map: rep(t, w / 1.2, 1), roughness: 0.55, metalness: 0.3 });
      add(new THREE.BoxGeometry(w, b.h, d), [mx, mx, mz, mz, mz, mz], cx, b.h / 2, cz, b.name);
      const gable = new THREE.Shape();
      gable.moveTo(-d / 2 - 0.4, 0); gable.lineTo(0, 1.7); gable.lineTo(d / 2 + 0.4, 0); gable.lineTo(-d / 2 - 0.4, 0);
      const roofGeo = new THREE.ExtrudeGeometry(gable, { depth: w + 0.8, bevelEnabled: false });
      roofGeo.rotateY(Math.PI / 2);
      const rt = tex.corrugated(`#${b.roof.toString(16).padStart(6, '0')}`);
      rt.repeat.set(0.8, 0.8);
      add(roofGeo, new THREE.MeshStandardMaterial({ map: rt, roughness: 0.4, metalness: 0.5 }), b.x0 - 0.4, b.h, cz, 'Warehouse roof');
      const sh = tex.shutter();
      sh.repeat.set(2, 8);
      const shMat = new THREE.MeshStandardMaterial({ map: sh, roughness: 0.5, metalness: 0.4 });
      for (let i = 0; i < 4; i++) box(4.6, 5, 0.12, shMat, b.x0 + (w * (i + 0.5)) / 4, 2.5, b.z0 - 0.04, 'Roller door');
    } else {                                                 // 機房：水泥小屋、平屋頂、門與百葉
      box(w, b.h, d, mat(b.color, { roughness: 0.9 }), cx, b.h / 2, cz, b.name);
      box(w + 0.5, 0.16, d + 0.5, mat(b.roof, { roughness: 0.8 }), cx, b.h + 0.08, cz);
      box(1.0, 2.1, 0.06, mat(0x4d6a55, { roughness: 0.6 }), cx - 0.8, 1.05, b.z0 - 0.03, 'Door');
      const lv = tex.shutter();
      lv.repeat.set(1, 3);
      box(1.2, 0.8, 0.06, new THREE.MeshStandardMaterial({ map: lv, roughness: 0.6 }), cx + 1.1, 2.0, b.z0 - 0.03, 'Louvre');
    }
  }
  // 崗亭：四面玻璃窗的小亭子，一面有門，屋頂外挑，上面一台冷氣室外機
  g.userData.kiosk = (b) => {
    const w = b.x1 - b.x0, d = b.z1 - b.z0, cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2;
    const face = new THREE.MeshStandardMaterial({ map: tex.booth(false), roughness: 0.5 });
    const front = new THREE.MeshStandardMaterial({ map: tex.booth(true), roughness: 0.5 });
    const white = mat(0xf0f1ef);
    add(new THREE.BoxGeometry(w, b.h, d), [face, face, white, white, front, face], cx, b.h / 2, cz, b.name);
    box(w + 0.7, 0.12, d + 0.7, white, cx, b.h + 0.06, cz, 'Kiosk roof');
    box(0.8, 0.55, 0.3, grey, cx + w / 4, b.h + 0.4, cz - d / 4, 'AC unit');
    box(w + 0.3, 0.1, d + 0.3, concrete, cx, 0.05, cz);
  };

  // 細鋼管一次種完
  const cylU = new THREE.CylinderGeometry(1, 1, 1, 8);
  const sm = new THREE.InstancedMesh(cylU, grey, struts.length);
  struts.forEach(([a, b, r], i) => {
    const dv = b.clone().sub(a);
    sm.setMatrixAt(i, m4.compose(a.clone().add(b).multiplyScalar(0.5), q4.setFromUnitVectors(UP, dv.clone().normalize()), V(r, dv.length(), r)));
  });
  sm.castShadow = sm.receiveShadow = true;
  sm.name = 'Steel tubes';
  g.add(sm);

  // t = 秒。紅綠燈一輪 24 秒：綠 10、黃 2、紅 12，兩組方向錯開半輪；樹跟著風擺。
  g.userData.tick = (t) => {
    uTime.value = t;
    lampMats.forEach((ms, grp) => {
      const ph = (t + grp * 12) % 24;
      const on = ph < 10 ? 2 : ph < 12 ? 1 : 0;
      ms.forEach((m, c) => { m.emissiveIntensity = c === on ? 2.4 : 0; });
    });
  };
  g.userData.tick(0);
  return g;
}

// 礫石堆上的石塊：把二十面體的頂點推進推出，做成不規則、有稜角的石頭（單位大小，種的時候再縮放）
export function rockGeometry() {
  const geo = new THREE.IcosahedronGeometry(1, 1);
  const p = geo.attributes.position;
  const seen = new Map();
  const R = rng(41);
  for (let i = 0; i < p.count; i++) {
    const key = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
    if (!seen.has(key)) seen.set(key, 0.78 + R() * 0.32);
    const k = seen.get(key);
    p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k);
  }
  geo.computeVertexNormals();
  return geo;
}
