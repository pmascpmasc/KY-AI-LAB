// 六台車的 3D 模型，一個組件一個 Group。來源是三個模型包：
//   web_models   — TANK600 原機、TANK600-RD、TANK600-RE（tank600r/cad/web_mesh.py 由 CAD 轉出）
//   web_kyrover  — KY ROVER-01 的兩個設計版本（viewer/tools/extract_kyrover.cjs 從 KY ROVER-01 SnapFit 頁面擷取）
//   web_m4       — M4 變形機器人的參考模型（viewer/tools/build_m4.mjs 依公開資料的尺寸用程式組出來）
// 履帶的帶體是固定的網格，履齒用 InstancedMesh 沿履帶路徑排；setTravel() 讓履齒跟著履帶跑、輪子跟著轉，
// setArms() 轉動 KY ROVER 的前後履帶臂，setPose() 擺 M4 的四條腿。

import * as THREE from 'three';
import BIN from '../../out/web_models.bin';
import META from '../../out/web_models.json';
import KBIN from '../../out/web_kyrover.bin';
import KMETA from '../../out/web_kyrover.json';
import MBIN from '../../out/web_m4.bin';
import MMETA from '../../out/web_m4.json';
import { pathAt, trackLoops } from './track.js';

const MM = 0.001;
const KY_EN = ['CHASSIS', 'SHAFTS & BEARINGS', 'FLIPPER DRIVE', 'TRACTION DRIVE', 'POWER', 'WHEELS', 'MAIN TRACKS', 'FLIPPERS', 'ELECTRONICS', 'SHELL', 'SENSORS', 'HARNESS', 'FASTENERS'];
const PACKS = [{ b64: BIN, quant: META.quant }, { b64: KBIN, quant: KMETA.quant }, { b64: MBIN, quant: MMETA.quant }];

// 每台車的定義，整理成同一個樣子
export const DEFS = {};
for (const [id, c] of Object.entries(META.cars)) DEFS[id] = { ...c, id, pack: 0, armRest: 0 };
for (const [id, c] of Object.entries(KMETA.cars)) {
  DEFS[id] = {
    ...c, id, pack: 1, armRest: (KMETA.arm_rest * Math.PI) / 180, axle: KMETA.ground_y,
    size: { L: 2 * c.a + 2 * c.F + 130, W: 822, H: 443 },               // 臂放平時的全長；寬、高同原頁面
    layers: KMETA.layers.map((zh, i) => ({ id: String(i), zh, en: KY_EN[i] })),
    parts: c.parts.map((p) => ({ ...p, layer: String(p.layer) })),
    bom: c.bom.map((b) => ({ ...b, layer: String(b.layer) })),
    blade_axis: [0, 0],
  };
}
for (const [id, c] of Object.entries(MMETA.cars)) DEFS[id] = { ...c, id, pack: 2, armRest: 0, blade_axis: [0, 0] };

// M4 的形態：ab = 腿往外翻的角度、sw = 腿前後擺的角度（前腿往前、後腿往後）、lift = 機體升降 mm、pitch = 以後髖關節為支點仰起、
// thrust = 四顆槳都轉、thrustF = 只有前腿的槳轉。size = 這個形態的外形（取景用），cx = 外形中心的前後位置。
// 依論文：飛行時腿外翻 90°，左右槳心相距 0.45 m；站立（MIP）用後兩輪平衡、機身直立、前腿朝上當推進器，高約 1.0 m。
// 匍匐的角度與飛行的懸停高度是示意。
export const POSES = [
  { id: 'ugv', zh: '車行', en: 'UGV', ab: 0, sw: 0, lift: 0, pitch: 0, thrust: 0, thrustF: 0, size: null },
  { id: 'uas', zh: '飛行', en: 'UAS', ab: 90, sw: 0, lift: 100, pitch: 0, thrust: 1, thrustF: 0, size: { L: 700, W: 700, H: 525, cx: 0 } },
  { id: 'crouch', zh: '匍匐', en: 'CROUCH', ab: 0, sw: 60, lift: -87.5, pitch: 0, thrust: 0, thrustF: 0, size: { L: 1003, W: 350, H: 263, cx: 0 } },
  { id: 'mip', zh: '站立', en: 'MIP', ab: 0, sw: 90, lift: 0, pitch: 90, thrust: 0, thrustF: 1, size: { L: 420, W: 350, H: 1050, cx: -240 } },
];

export const MODELS = { cut_h: META.cut_h, cut_h_model: META.cut_h_model };

const geos = new Map();
// 模型包：第一次用到才把 base64 解開
function packOf(pack) {
  const P = PACKS[pack];
  if (!P.bytes) { P.bytes = Uint8Array.from(atob(P.b64), (c) => c.charCodeAt(0)); P.dv = new DataView(P.bytes.buffer); }
  return P;
}
function geometry(pack, g) {
  const key = `${pack}:${g.off}`;
  if (geos.has(key)) return geos.get(key);
  const P = packOf(pack);
  const k = MM / P.quant;                                // 位置：int16，單位 1/quant mm → 公尺
  const pos = new Float32Array(g.nv * 3);
  const nor = new Float32Array(g.nv * 3);
  for (let i = 0, o = g.off; i < g.nv; i++, o += 8) {
    for (let j = 0; j < 3; j++) pos[3 * i + j] = P.dv.getInt16(o + 2 * j, true) * k;
    let x = P.dv.getInt8(o + 6) / 127;                   // 法線：八面體編碼
    let y = P.dv.getInt8(o + 7) / 127;
    const z = 1 - Math.abs(x) - Math.abs(y);
    if (z < 0) { const ox = (1 - Math.abs(y)) * (x >= 0 ? 1 : -1); y = (1 - Math.abs(x)) * (y >= 0 ? 1 : -1); x = ox; }
    const l = Math.hypot(x, y, z) || 1;
    nor[3 * i] = x / l; nor[3 * i + 1] = y / l; nor[3 * i + 2] = z / l;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  geo.setIndex(new THREE.BufferAttribute(new Uint16Array(P.bytes.buffer, g.off + g.nv * 8, g.ni), 1));
  geo.computeBoundingBox();
  geos.set(key, geo);
  return geo;
}

// KY ROVER-01 上蓋兩側的「KY ROVER-01」字樣。原頁面是一片貼了文字貼圖的平面；擷取模型時沒有帶到貼圖與貼圖座標，
// 模型包裡這一組只剩平面的四個角（第 2～5 個頂點）。這裡照原頁面的畫法重畫同樣的字（1024×160、斜體粗字、深灰）貼回去。
let letterTex = null;
function lettering(pack, g) {
  const P = packOf(pack);
  const k = MM / P.quant;
  const pts = [1, 2, 3, 4].map((i) => new THREE.Vector3(P.dv.getInt16(g.off + 8 * i, true) * k, P.dv.getInt16(g.off + 8 * i + 2, true) * k, P.dv.getInt16(g.off + 8 * i + 4, true) * k));
  const box = new THREE.Box3().setFromPoints(pts);
  const geo = new THREE.PlaneGeometry(box.max.x - box.min.x, box.max.y - box.min.y);
  if (pts[0].z < 0) geo.rotateY(Math.PI);                       // 另一側的字朝外
  geo.translate((box.min.x + box.max.x) / 2, (box.min.y + box.max.y) / 2, pts[0].z);
  geo.computeBoundingBox();
  if (!letterTex) {
    const c = document.createElement('canvas');
    c.width = 1024; c.height = 160;
    const x = c.getContext('2d');
    x.fillStyle = '#26272a';
    x.font = 'italic 800 132px "Arial Narrow", Arial, sans-serif';
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.fillText('KY ROVER-01', 512, 86);
    letterTex = new THREE.CanvasTexture(c);
    letterTex.colorSpace = THREE.SRGBColorSpace;
    letterTex.anisotropy = 8;
  }
  const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: letterTex, transparent: true, roughness: 0.6, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  m.name = '字樣';
  return m;
}

// 履齒：斷面多邊形（x 沿履帶、y 朝外）往橫向拉出 ±half
function lugGeometry(def) {
  const s = new THREE.Shape(def.poly.map(([x, y]) => new THREE.Vector2(x * MM, y * MM)));
  const g = new THREE.ExtrudeGeometry(s, { depth: 2 * def.half * MM, bevelEnabled: false });
  g.translate(0, 0, -def.half * MM);
  return g;
}
// 帶體：履帶路徑往外偏一個帶厚圍出來的環，往橫向拉出帶寬（KY ROVER 的履帶沒有現成網格，用路徑生出來）
function bandGeometry(loop, ox, oy) {
  const o = {};
  const ring = (off) => {
    const pts = [];
    for (let s = 0; s < loop.path.L; s += 0.008) { pathAt(loop.path, s, o); pts.push(new THREE.Vector2(o.x + o.ty * off - ox, o.y - o.tx * off - oy)); }
    return pts;
  };
  const shape = new THREE.Shape(ring(loop.offBand));
  shape.holes.push(new THREE.Path(ring(0).reverse()));
  const g = new THREE.ExtrudeGeometry(shape, { depth: loop.w, bevelEnabled: false, curveSegments: 1 });
  g.translate(0, 0, -loop.w / 2);
  return g;
}

// materialFor(key) 回傳該材質的母本；每個零件各自 clone，組裝到位時才能單獨閃一下。
export function buildCar(id, materialFor) {
  const def = DEFS[id];
  const loops = trackLoops(def);
  const root = new THREE.Group();
  const belts = [];
  const wheels = [];
  const arms = [];
  const posed = [];
  const rest = def.armRest;
  const box = new THREE.Box3();
  const parts = def.parts.map((meta, index) => {
    const mesh = new THREE.Group();
    const kids = meta.groups.map((g) => {
      const m = def.pack === 1 && g.nv === 5 ? lettering(def.pack, g) : new THREE.Mesh(geometry(def.pack, g), materialFor(g.mat).clone());
      m.castShadow = !m.material.transparent;
      m.receiveShadow = true;
      mesh.add(m);
      return m;
    });
    box.makeEmpty();
    for (const m of kids) box.union(m.geometry.boundingBox);
    let inner = null;
    if (def.pack === 2) {                                       // M4：網格再包一層，形態的位移與轉動都加在這一層，零件本身的位置照舊由組裝動畫管
      inner = new THREE.Group();
      inner.matrixAutoUpdate = false;
      for (const m of kids) inner.add(m);
      mesh.add(inner);
    }
    let home;
    let size;
    const loop = meta.kind === 'belt' ? loops.find((l) => l.part === meta.id) : null;
    if (loop && !kids.length) {
      // KY ROVER 的履帶：帶體與履齒放在一個以臂軸為原點的內層群組，內層先轉到組裝頁的臂角
      const piv = loop.arm ? loop.arm.pivot : [0, 0];
      const a0 = loop.arm ? loop.arm.sign * rest : 0;
      const P = loop.path;
      const mid = [(P.X[0] + P.X[Math.floor(P.N / 2)]) / 2 - piv[0], (P.Y[0] + P.Y[Math.floor(P.N / 2)]) / 2 - piv[1]];   // 路徑上相對兩點的中點 ≈ 履帶中心
      home = new THREE.Vector3(piv[0] + mid[0] * Math.cos(a0) - mid[1] * Math.sin(a0), piv[1] + mid[0] * Math.sin(a0) + mid[1] * Math.cos(a0), loop.z);
      let x0 = 1e9;
      let x1 = -1e9;
      let y0 = 1e9;
      let y1 = -1e9;
      for (let i = 0; i < P.N; i += 8) { x0 = Math.min(x0, P.X[i]); x1 = Math.max(x1, P.X[i]); y0 = Math.min(y0, P.Y[i]); y1 = Math.max(y1, P.Y[i]); }
      size = new THREE.Vector3(x1 - x0 + 2 * loop.offTip, y1 - y0 + 2 * loop.offTip, loop.w);
      const rubber = materialFor('rubber').clone();
      const inner = new THREE.Group();
      inner.position.set(piv[0] - home.x, piv[1] - home.y, 0);
      inner.rotation.z = a0;
      const band = new THREE.Mesh(bandGeometry(loop, piv[0], piv[1]), rubber);
      band.castShadow = band.receiveShadow = true;
      inner.add(band);
      kids.push(band);
      const im = new THREE.InstancedMesh(lugGeometry(loop.grouser), rubber, loop.n);
      im.castShadow = im.receiveShadow = true;
      im.frustumCulled = false;
      inner.add(im);
      mesh.add(inner);
      belts.push({ loop, ox: piv[0], oy: piv[1], z: 0, sets: [{ im, off: loop.offBand, phase: loop.tipPhase }] });
    } else if (meta.c) {
      home = new THREE.Vector3(meta.c[0] * MM, meta.c[1] * MM, meta.c[2] * MM);   // 網格已經是相對零件中心的座標
      size = box.getSize(new THREE.Vector3());
    } else {
      home = box.getCenter(new THREE.Vector3());
      size = box.getSize(new THREE.Vector3());
      for (const m of kids) m.position.copy(home).negate();   // 幾何是共用的，不能直接平移，改成把網格往回推
    }
    mesh.position.copy(home);
    root.add(mesh);
    const part = { meta, index, mesh, kids, mats: [...new Set(kids.map((m) => m.material))], home, size };
    if (inner) {
      posed.push({ part, inner });
      const li = def.layers.findIndex((l) => l.id === meta.layer);          // 分解：從機體中心往外推開，電控與感測往上抬
      part.exVec = new THREE.Vector3(home.x * 0.55, (home.y - 0.125) * 0.9 + (li >= 6 ? 0.2 : li === 1 ? -0.07 : 0), home.z * (meta.leg ? 0.9 + 0.25 * li : 0.5));
    }
    if (meta.kind === 'wheel') wheels.push({ part, r: meta.r * MM, side: meta.id.endsWith('_l') ? 0 : 1 });
    if (loop && meta.groups.length) {                         // TANK 系列：帶體來自模型包，履齒直接排在車體座標裡
      const mk = (lug, off, phase) => {
        const im = new THREE.InstancedMesh(lugGeometry(lug), kids[0].material, loop.n);
        im.position.copy(home).negate();
        im.castShadow = im.receiveShadow = true;
        im.frustumCulled = false;
        mesh.add(im);
        return { im, off, phase };
      };
      const sets = [mk(loop.grouser, loop.offBand, loop.tipPhase)];
      if (loop.guide) sets.push(mk(loop.guide, 0, 0));
      belts.push({ loop, ox: 0, oy: 0, z: loop.z, sets });
    }
    if (meta.arm) {
      const front = meta.arm[0] === 'F';
      arms.push({ part, end: front ? 0 : 1, sign: front ? 1 : -1, px: (front ? def.a : -def.a) * MM, py: def.axle * MM });
    }
    if (def.pack === 1) {
      // KY ROVER 的分解位移：沿用原頁面的算法（以車身中心往外推開，電控以上的層再往上抬）
      const L = +meta.layer;
      part.exVec = new THREE.Vector3(home.x * 0.75, (home.y - def.axle * MM - 0.06) * 0.9 + (L >= 8 ? 0.26 : L === 0 ? -0.06 : 0.04), home.z * 1.15);
    }
    return part;
  });

  const o = { x: 0, y: 0, tx: 0, ty: 0, k: 0 };
  const m4 = new THREE.Matrix4();
  // 履帶走了 d 公尺（左、右各自）：重排履齒、轉動輪子
  function setTravel(dL, dR) {
    for (const b of belts) {
      const d = b.loop.side ? dR : dL;
      for (const s of b.sets) {
        for (let i = 0; i < b.loop.n; i++) {
          pathAt(b.loop.path, (i + s.phase) * b.loop.pitch - d, o);
          const nx = o.ty;
          const ny = -o.tx;
          m4.set(-o.tx, nx, 0, o.x + nx * s.off - b.ox, -o.ty, ny, 0, o.y + ny * s.off - b.oy, 0, 0, 1, b.z, 0, 0, 0, 1);
          s.im.setMatrixAt(i, m4);
        }
        s.im.instanceMatrix.needsUpdate = true;
      }
    }
    for (const w of wheels) w.part.mesh.rotation.set(0, 0, -(w.side ? dR : dL) / w.r);
    if (posed.length) { roll[0] = -dL / 0.125; roll[1] = -dR / 0.125; setPose(lastQ, lastT); }   // M4：輪子的轉動併在形態的矩陣裡
  }
  // 履帶臂角（弧度，往上為正）：臂上的零件繞臂軸轉到位
  function setArms(ff, fr) {
    for (const a of arms) {
      const d = a.sign * ((a.end ? fr : ff) - rest);
      const c = Math.cos(d);
      const s = Math.sin(d);
      const dx = a.part.home.x - a.px;
      const dy = a.part.home.y - a.py;
      a.part.mesh.position.set(a.px + c * dx - s * dy, a.py + s * dx + c * dy, a.part.home.z);
      a.part.mesh.rotation.set(0, 0, d);
    }
  }
  // M4 的形態（q 是 POSES 的一項或兩項之間的內插值；t 用來轉槳）：整機先升降、仰起，腿上的零件再繞髖關節外翻、前後擺
  const G = new THREE.Matrix4();
  const Lm = new THREE.Matrix4();
  const T = new THREE.Matrix4();
  const rad = Math.PI / 180;
  const roll = [0, 0];
  let legs = null;                                           // 賽道上四足步行時每條腿的擺角與抬腳量（setLegs）
  const LEG_OF = { FL: 0, RL: 1, FR: 2, RR: 3 };
  let lastQ = POSES[0];
  let lastT = 0;
  function setPose(q, t = 0) {
    if (!posed.length) return;
    lastQ = q; lastT = t;
    const rx = def.legs.RL.pivot[0] * MM;                    // 仰起的支點：後髖關節
    const ry = def.legs.RL.pivot[1] * MM;
    G.makeTranslation(rx, ry + q.lift * MM, 0).multiply(T.makeRotationZ(q.pitch * rad)).multiply(T.makeTranslation(-rx, -ry, 0));
    for (const { part, inner } of posed) {
      const leg = part.meta.leg && def.legs[part.meta.leg];
      const m = inner.matrix.makeTranslation(-part.home.x, -part.home.y, -part.home.z).multiply(G);
      if (leg) {
        const [px, py, pz] = leg.pivot.map((v) => v * MM);
        // 步行：擺角直接用模擬給的值（往前為正）；抬腳畫成外展，角度由抬高量反推
        const li = legs ? LEG_OF[part.meta.leg] : -1;
        const ab = li < 0 ? q.ab * rad : Math.acos(Math.max(0, 1 - legs.lift[li] / (def.dims.LEG * MM)));
        Lm.makeTranslation(px, py, pz).multiply(T.makeRotationX(-leg.sz * ab));
        if (part.meta.joint === 'sw') Lm.multiply(T.makeRotationZ(li < 0 ? leg.sx * q.sw * rad : legs.th[li]));
        m.multiply(Lm.multiply(T.makeTranslation(-px, -py, -pz)));
      }
      m.multiply(T.makeTranslation(part.home.x, part.home.y, part.home.z));
      if (part.meta.roll) m.multiply(T.makeRotationZ(roll[leg.sz < 0 ? 0 : 1]));
      const th = part.meta.kind === 'prop' ? Math.max(q.thrust, leg.sx > 0 ? q.thrustF : 0) : 0;
      if (th) m.multiply(T.makeRotationZ((leg.sx * leg.sz > 0 ? 1 : -1) * 38 * t * th));
    }
  }
  // th：四條腿的擺角（弧度，順序 左前、左後、右前、右後）；lift：抬腳量（公尺）。傳 null 回到形態自己的角度
  function setLegs(th, lift) { legs = th ? { th, lift } : null; setPose(lastQ, lastT); }
  setPose(POSES[0]);
  setTravel(0, 0);
  return { id, def, root, parts, loops, setTravel, setArms, setPose, setLegs, poses: posed.length ? POSES : null, hasArms: arms.length > 0, size: { L: def.size.L * MM, W: def.size.W * MM, H: def.size.H * MM } };
}
