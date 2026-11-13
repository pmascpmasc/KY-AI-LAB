// 三台車的 3D 模型：解開 tank600r/cad/web_mesh.py 產生的模型包，一個組件一個 Group。
// 履帶只有帶體是固定的網格；履齒與導齒用 InstancedMesh 沿履帶路徑排，setTravel() 可以讓它們跟著履帶跑，輪子跟著轉。

import * as THREE from 'three';
import BIN from '../../out/web_models.bin';
import META from '../../out/web_models.json';
import { makePath, pathAt } from './track.js';

export const MODELS = META;
const MM = 0.001;
let bytes = null;
let dv = null;
const geos = new Map();

function geometry(g) {
  if (geos.has(g.off)) return geos.get(g.off);
  if (!bytes) { bytes = Uint8Array.from(atob(BIN), (c) => c.charCodeAt(0)); dv = new DataView(bytes.buffer); }
  const k = MM / META.quant;                             // 位置：int16，單位 1/quant mm → 公尺
  const pos = new Float32Array(g.nv * 3);
  const nor = new Float32Array(g.nv * 3);
  for (let i = 0, o = g.off; i < g.nv; i++, o += 8) {
    for (let j = 0; j < 3; j++) pos[3 * i + j] = dv.getInt16(o + 2 * j, true) * k;
    let x = dv.getInt8(o + 6) / 127;                     // 法線：八面體編碼
    let y = dv.getInt8(o + 7) / 127;
    const z = 1 - Math.abs(x) - Math.abs(y);
    if (z < 0) { const ox = (1 - Math.abs(y)) * (x >= 0 ? 1 : -1); y = (1 - Math.abs(x)) * (y >= 0 ? 1 : -1); x = ox; }
    const l = Math.hypot(x, y, z) || 1;
    nor[3 * i] = x / l; nor[3 * i + 1] = y / l; nor[3 * i + 2] = z / l;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  geo.setIndex(new THREE.BufferAttribute(new Uint16Array(bytes.buffer, g.off + g.nv * 8, g.ni), 1));
  geo.computeBoundingBox();
  geos.set(g.off, geo);
  return geo;
}

// 履齒：斷面多邊形（x 沿履帶、y 朝外）往橫向拉出 ±half
function lugGeometry(def) {
  const s = new THREE.Shape(def.poly.map(([x, y]) => new THREE.Vector2(x * MM, y * MM)));
  const g = new THREE.ExtrudeGeometry(s, { depth: 2 * def.half * MM, bevelEnabled: false });
  g.translate(0, 0, -def.half * MM);
  return g;
}

// materialFor(key) 回傳該材質的母本；每個零件各自 clone，組裝到位時才能單獨閃一下。
export function buildCar(id, materialFor) {
  const def = META.cars[id];
  const T = def.track;
  const root = new THREE.Group();
  const path = makePath(T.circles.map(([x, z, r]) => [x * MM, z * MM, r * MM]));
  const pitch = path.L / T.n;
  const belts = [];
  const wheels = [];
  const box = new THREE.Box3();
  const parts = def.parts.map((meta, index) => {
    const mesh = new THREE.Group();
    box.makeEmpty();
    const kids = meta.groups.map((g) => {
      const m = new THREE.Mesh(geometry(g), materialFor(g.mat).clone());
      m.castShadow = !m.material.transparent;
      m.receiveShadow = true;
      box.union(m.geometry.boundingBox);
      mesh.add(m);
      return m;
    });
    const home = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    for (const m of kids) m.position.copy(home).negate();   // 幾何是共用的，不能直接平移，改成把網格往回推
    mesh.position.copy(home);
    root.add(mesh);
    const part = { meta, index, mesh, kids, mats: kids.map((m) => m.material), home, size };
    if (meta.kind === 'wheel') wheels.push({ part, r: meta.r * MM, side: meta.id.endsWith('_l') ? 0 : 1 });
    if (meta.kind === 'belt') {
      const z = (meta.side === 'l' ? -1 : 1) * T.y * MM;
      const mk = (lug, off, phase) => {
        const im = new THREE.InstancedMesh(lugGeometry(lug), kids[0].material, T.n);
        im.position.copy(home).negate();
        im.castShadow = im.receiveShadow = true;
        im.frustumCulled = false;
        mesh.add(im);
        return { im, off: off * MM, phase };
      };
      const sets = [mk(T.grouser, T.t, T.grouser_phase)];
      if (T.guide) sets.push(mk(T.guide, 0, 0));
      belts.push({ part, side: meta.side === 'l' ? 0 : 1, z, sets });
    }
    return part;
  });

  const o = { x: 0, y: 0, tx: 0, ty: 0, k: 0 };
  const m4 = new THREE.Matrix4();
  // 履帶走了 d 公尺（左、右各自）：重排履齒、轉動輪子
  function setTravel(dL, dR) {
    for (const b of belts) {
      const d = b.side ? dR : dL;
      for (const s of b.sets) {
        for (let i = 0; i < T.n; i++) {
          pathAt(path, (i + s.phase) * pitch - d, o);
          const nx = o.ty;
          const ny = -o.tx;
          m4.set(-o.tx, nx, 0, o.x + nx * s.off, -o.ty, ny, 0, o.y + ny * s.off, 0, 0, 1, b.z, 0, 0, 0, 1);
          s.im.setMatrixAt(i, m4);
        }
        s.im.instanceMatrix.needsUpdate = true;
      }
    }
    for (const w of wheels) w.part.mesh.rotation.set(0, 0, -(w.side ? dR : dL) / w.r);
  }
  setTravel(0, 0);
  return { id, def, root, parts, setTravel, size: { L: def.size.L * MM, W: def.size.W * MM, H: def.size.H * MM } };
}
