// KY ROVER-01 零件建模。座標與原始 Blender 模型相同：x 向前、y 向上、z 向右，單位 mm，原點在軸線中點。
// 外形尺寸取自 ky-rover-01-*.blend；內部零件依 docs/BUILD.md 的規格估算重新配置成可採購或可加工的零件。
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const DESIGNS = {
  concept: { label: '原始概念', a: 310, F: 340 },
  sweep: { label: '掃描建議', a: 250, F: 440 },
};
export const LAYERS = ['底盤結構', '軸系與軸承', '履帶臂致動', '行走驅動', '電力', '輪系', '主履帶', '履帶臂', '電控', '外殼', '感測與配件', '緊固件'];

// 履帶幾何（HTD 8M 同步帶加防滑齒）：主輪 75 齒、臂尖輪 44 齒
export const R_PITCH = 95.5, R_TIP_PITCH = 56, R_OUT = 105, R_TIP_OUT = 65.5;
const R_WHEEL = 94.8, R_TIPWHEEL = 55.3, BAND = 2.7, CLEAT = 7.5;

const M = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.6, metalness: 0.3, ...o });
export const MAT = {
  rubber: M(0x222325, { metalness: 0, roughness: 0.9 }), frame: M(0x2e2f33, { metalness: 0.5 }),
  glass: M(0x131619, { roughness: 0.1 }), yellow: M(0xefbd31, { metalness: 0.1, roughness: 0.4 }),
  red: M(0xcd2e26, { metalness: 0.1, roughness: 0.4 }), lens: M(0x1a2531, { metalness: 0.5, roughness: 0.1 }),
  steel: M(0xc1c4c8, { metalness: 0.9, roughness: 0.3 }), led: M(0xf3f7ff, { emissive: 0xf3f7ff, emissiveIntensity: 0.6 }),
  battery: M(0x324352), elec: M(0x4d5a65), motor: M(0x98a1a9, { metalness: 0.9, roughness: 0.3 }),
  wheel: M(0x37383c, { metalness: 0.6, roughness: 0.5 }), shell: M(0x3d4044, { metalness: 0.4 }),
  orange: M(0xdf7332, { metalness: 0.2, roughness: 0.5 }), alu: M(0xaeb4b9, { metalness: 0.8, roughness: 0.45 }),
  gear: M(0x8a8f96, { metalness: 0.9, roughness: 0.35 }), cast: M(0x7b8794, { metalness: 0.6, roughness: 0.55 }),
};

// 兩圓外切線加圓弧的封閉路徑；s 由上切線起點順時針前進
export function beltPath(L, r1, r2) {
  const b = Math.asin((r1 - r2) / L), st = Math.sqrt(L * L - (r1 - r2) ** 2);
  const A1 = r1 * (Math.PI + 2 * b), A2 = r2 * (Math.PI - 2 * b), len = 2 * st + A1 + A2;
  return {
    len, b,
    at(s) {
      s = ((s % len) + len) % len;
      if (s < st) return [r1 * Math.sin(b) + s * Math.cos(b), r1 * Math.cos(b) - s * Math.sin(b), -b];
      s -= st;
      if (s < A2) { const g = Math.PI / 2 - b - s / r2; return [L + r2 * Math.cos(g), r2 * Math.sin(g), g - Math.PI / 2]; }
      s -= A2;
      if (s < st) return [L + r2 * Math.sin(b) - s * Math.cos(b), -r2 * Math.cos(b) - s * Math.sin(b), Math.PI + b];
      s -= st;
      const g = -(Math.PI / 2 - b) - s / r1; return [r1 * Math.cos(g), r1 * Math.sin(g), g - Math.PI / 2];
    },
  };
}
const loopPts = (L, r1, r2, n = 120) => { const p = beltPath(L, r1, r2); return Array.from({ length: n }, (_, i) => { const [x, y] = p.at(i / n * p.len); return new THREE.Vector2(x, y); }); };

export function buildRover(designKey) {
  const D = DESIGNS[designKey], { a, F } = D, k = a / 310;
  const XR = -a - 150, XF = a + 160;
  const mm = new THREE.Group(); mm.scale.setScalar(0.001);
  const parts = [], belts = [];

  // ---- 幾何小工具（回傳以外框中心為原點的物件） ----
  const mesh = (g, m) => { const o = new THREE.Mesh(g, m); o.castShadow = o.receiveShadow = true; return o; };
  const B = (x0, x1, y0, y1, z0, z1, m) => { const o = mesh(new THREE.BoxGeometry(Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0)), m); o.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2); return o; };
  const cyl = (r, h, ax, seg = 32) => { const g = new THREE.CylinderGeometry(r, r, Math.abs(h), seg); if (ax === 'z') g.rotateX(Math.PI / 2); if (ax === 'x') g.rotateZ(Math.PI / 2); return g; };
  const CZ = (x, y, z0, z1, r, m) => { const o = mesh(cyl(r, z1 - z0, 'z'), m); o.position.set(x, y, (z0 + z1) / 2); return o; };
  const CY = (x, z, y0, y1, r, m) => { const o = mesh(cyl(r, y1 - y0, 'y'), m); o.position.set(x, (y0 + y1) / 2, z); return o; };
  const CX = (y, z, x0, x1, r, m) => { const o = mesh(cyl(r, x1 - x0, 'x'), m); o.position.set((x0 + x1) / 2, y, z); return o; };
  const RZ = (x, y, z0, z1, ro, ri, m) => { // 圓環
    const s = new THREE.Shape(); s.absarc(0, 0, ro, 0, Math.PI * 2); const h = new THREE.Path(); h.absarc(0, 0, ri, 0, Math.PI * 2, true); s.holes.push(h);
    const g = new THREE.ExtrudeGeometry(s, { depth: Math.abs(z1 - z0), bevelEnabled: false, curveSegments: 24 }); g.translate(0, 0, -Math.abs(z1 - z0) / 2);
    const o = mesh(g, m); o.position.set(x, y, (z0 + z1) / 2); return o;
  };
  const G = (...ms) => { // 多個網格合成一個零件，原點移到外框中心
    const g = new THREE.Group(); ms.forEach(m => g.add(m));
    const c = new THREE.Box3().setFromObject(g).getCenter(new THREE.Vector3());
    ms.forEach(m => m.position.sub(c)); g.position.copy(c); return g;
  };
  const zs = (s, z0, z1) => s > 0 ? [z0, z1] : [-z1, -z0];
  const RHO = { alu: 2.7e-6, steel: 7.85e-6, rubber: 1.2e-6, pu: 1.2e-6 }; // kg/mm³

  // 登錄零件。info: n 名稱, L 分層, src '採購'|'加工', spec 規格, m 質量(kg) 或 rho+fill 由外框體積估算
  function add(obj, info, parent = mm) {
    const size = new THREE.Box3().setFromObject(obj).getSize(new THREE.Vector3());
    const m = info.m ?? size.x * size.y * size.z * RHO[info.rho] * (info.fill ?? 1);
    parent.add(obj);
    parts.push({ obj, parent, size, ...info, m });
    return obj;
  }

  // ================= 0 底盤結構（6061-T6 鋁板，雷射切割後栓接） =================
  const AL = t => `6061-T6 鋁板 t${t}，雷射切割`;
  add(B(XR, XF, -35, -30, -179, 179, MAT.shell), { n: '底板', L: 0, src: '加工', spec: `${AL(5)}；${XF - XR}×358，前後軸下方各開一個 150×120 減速機窗`, rho: 'alu', fill: 0.92 });
  for (const s of [-1, 1]) add(B(XR, XF, -35, 122, ...zs(s, 179, 184), MAT.shell), { n: '側板', L: 0, src: '加工', spec: `${AL(5)}；${XF - XR}×157，軸孔 Ø52 ×2、承重輪軸孔 Ø12 ×4、托帶輪長孔 ×2`, rho: 'alu', fill: 0.9 });
  add(B(XF - 4, XF, -30, 122, -179, 179, MAT.shell), { n: '前隔板', L: 0, src: '加工', spec: `${AL(4)}；358×152，相機與燈條開孔`, rho: 'alu' });
  add(B(XR, XR + 4, -30, 122, -179, 179, MAT.shell), { n: '後隔板', L: 0, src: '加工', spec: `${AL(4)}；358×152`, rho: 'alu' });
  for (const x of [-a + 271, -a + 423]) add(B(x, x + 3, -30, 20, -179, 179, MAT.alu), { n: '橫向肋板', L: 0, src: '加工', spec: `${AL(3)}；358×50，兼作電池擋板`, rho: 'alu' });
  for (const s of [-1, 1]) for (const y of [-30, 102]) add(G(B(XR + 6, XF - 6, y, y + 20, ...zs(s, 176, 179), MAT.alu), B(XR + 6, XF - 6, y === -30 ? y : y + 17, y === -30 ? y + 3 : y + 20, ...zs(s, 159, 179), MAT.alu)),
    { n: '接合角鋁', L: 0, src: '採購', spec: `6063 等邊角鋁 20×20×3，長 ${XF - XR - 12}，鑽 M5 孔`, m: (XF - XR - 12) * 111 * RHO.alu });
  for (const xa of [-a, a]) add(B(xa - 75, xa + 75, -66, -35, -62, 62, MAT.frame), { n: '減速機護底罩', L: 0, src: '加工', spec: 'SS400 鋼板 t4 折彎，150×124×31；此處離地高降為 39 mm，仍在主輪外徑之內', m: 1.2 });
  add(B(XR, XF, 122, 125, -300, 300, MAT.alu), { n: '甲板底板', L: 0, src: '加工', spec: `${AL(3)}；${XF - XR}×600，走線孔與散熱孔`, rho: 'alu', fill: 0.9 });

  // ================= 1 軸系與軸承 =================
  for (const xa of [-a, a]) {
    add(CZ(xa, 0, -399, 399, 12.5, MAT.steel), { n: '履帶臂橫軸', L: 1, src: '加工', spec: 'SCM440 調質，Ø25 h6 × 798，中段 8×7 鍵槽', rho: 'steel', fill: 0.785 });
    for (const s of [-1, 1]) {
      add(G(B(xa - 30, xa + 30, -30, 28, ...zs(s, 100, 122), MAT.cast), CZ(xa, 0, ...zs(s, 98, 124), 23.5, MAT.steel)), { n: '橫軸軸承座', L: 1, src: '加工', spec: '6061 塊料銑削 60×58×22，內裝 6005-2RS（25×47×12）', m: 0.28 });
      add(CZ(xa, 0, ...zs(s, 179, 382), 22.5, MAT.gear), { n: '空心輪軸', L: 1, src: '加工', spec: 'S45C 車削，外徑 45／側板軸頸 40，內孔 37（兩端軸承座）／27，長 203，鍵槽 ×2', rho: 'steel', fill: 0.785 * 0.42 });
      add(RZ(xa, 0, ...zs(s, 184, 190), 36, 20.5, MAT.steel), { n: '側板軸承法蘭', L: 1, src: '加工', spec: 'S45C 車削法蘭 Ø72×6，內裝 61808-2RS（40×52×7），M6×4', m: 0.16 });
      for (const [z0, z1] of [[190.5, 197.5], [374, 381]]) add(RZ(xa, 0, ...zs(s, z0, z1), 24.5, 12.5, MAT.steel), { n: '橫軸支撐軸承', L: 1, src: '採購', spec: '61805-2RS 深溝滾珠軸承 25×37×7（裝在空心輪軸內）', m: 0.022 });
    }
  }

  // ================= 2 履帶臂致動（前後各一組，蝸輪自鎖） =================
  for (const [xa, d] of [[-a, 1], [a, -1]]) {
    add(G(B(xa - 72, xa + 72, -60, 60, -56, 56, MAT.cast), B(xa - 72, xa + 72, 30, 101, -40, 40, MAT.cast)), { n: '臂用蝸輪減速機', L: 2, src: '採購', spec: m => `RV063 級空心軸蝸輪減速機，孔 Ø25、速比 80:1，自鎖。整車由一對臂尖撐起的靜態上界約 ${Math.round(m * 9.81 * F / 1000)} N·m，超過此級距約 200 N·m 的額定，需以電流限制臂扭矩（依型錄確認）`, m: 6.2 });
    add(G(CX(63, 0, xa + d * 72, xa + d * 112, 35, MAT.gear), CX(63, 0, xa + d * 112, xa + d * 232, 40, MAT.motor)), { n: '臂用無刷馬達', L: 2, src: '採購', spec: '48 V 400 W 無刷馬達（80 框）加 4:1 行星減速機，總速比 320:1，臂速約 55°/s', m: 2.9 });
    add(RZ(xa, 0, -92, -78, 26, 12.5, MAT.frame), { n: '臂角絕對式編碼器', L: 2, src: '採購', spec: '空心軸磁性絕對式編碼器，孔 Ø25，12 bit 以上', m: 0.12 });
  }

  // ================= 3 行走驅動（後軸，左右各一組） =================
  for (const s of [-1, 1]) {
    add(B(-a + 55, -a + 115, 10, 70, ...zs(s, 79, 175), MAT.cast), { n: '直角行星減速機', L: 3, src: '採購', spec: '60 框直角行星減速機 12:1（兩段），額定輸出 ≥ 14 N·m，輸出軸 Ø14', m: 1.9 });
    add(G(CZ(-a + 85, 40, ...zs(s, 175, 186), 7, MAT.steel), CZ(-a + 85, 40, ...zs(s, 186, 199), 20.5, MAT.gear)), { n: '驅動小齒輪', L: 3, src: '採購', spec: '正齒輪 M2.5 × 15 齒，齒寬 13，S45C 高週波，孔 Ø14 鍵槽', m: 0.11 });
    add(RZ(-a, 0, ...zs(s, 186, 199), 77.5, 55, MAT.gear), { n: '驅動大齒圈', L: 3, src: '加工', spec: '正齒輪 M2.5 × 60 齒（外徑 155）車成環狀，齒寬 13，M6×6 鎖在主動輪內側；末級 4:1', m: 0.95 });
    add(CX(40, s * 110, -a + 115, -a + 240, 30, MAT.motor), { n: '行走無刷馬達', L: 3, src: '採購', spec: m => `48 V 400 W 無刷伺服馬達（60 框，3000 rpm，1.27 N·m）附增量編碼器；總速比 48:1，輪上連續約 52 N·m，爬梯靜態需求約 ${Math.round(15 * m / 48)} N·m／側`, m: 1.6 });
    add(CX(40, s * 110, -a + 240, -a + 270, 28, MAT.frame), { n: '斷電煞車', L: 3, src: '採購', spec: '24 V 斷電式電磁煞車，保持扭矩 ≥ 2 N·m，裝在馬達尾端', m: 0.45 });
  }

  // ================= 4 電力 =================
  for (const s of [-1, 1]) {
    add(B(-a + 274, -a + 422, -30, 70, ...zs(s, 45, 175), MAT.battery), { n: '電池組', L: 4, src: '採購', spec: '13 串鋰離子 48 V 10 Ah（內建 BMS、30 A 連續），148×100×130（訂製尺寸）；兩組並聯約 960 Wh', m: 3.0 });
    add(B(-a + 272, -a + 424, 70, 73, ...zs(s, 45, 175), MAT.alu), { n: '電池壓板', L: 4, src: '加工', spec: `${AL(3)} 152×130，M5 螺柱鎖到底板`, rho: 'alu' });
  }

  // ================= 5 輪系 =================
  const roadX = [-(a - 100), -(a - 100) / 3, (a - 100) / 3, a - 100], retX = [-(a - 190), a - 190];
  for (const s of [-1, 1]) {
    add(CZ(-a, 0, ...zs(s, 200, 283), R_WHEEL, MAT.wheel), { n: '主動輪', L: 5, src: '加工', spec: 'HTD 8M × 75 齒同步帶輪（節圓 Ø191），鋁 6061，寬 83，孔 Ø45 鍵槽，輪輻減重', rho: 'alu', fill: 0.785 * 0.32 });
    add(CZ(a, 0, ...zs(s, 200, 283), R_WHEEL, MAT.wheel), { n: '前惰輪', L: 5, src: '加工', spec: 'HTD 8M × 75 齒同步帶輪，同主動輪，不裝齒圈', rho: 'alu', fill: 0.785 * 0.32 });
    for (const x of roadX) {
      add(CZ(x, -50, ...zs(s, 201, 279), 44, MAT.wheel), { n: '承重輪', L: 5, src: '採購', spec: 'PU 包膠輪 Ø88×78，內裝 6001 軸承 ×2，孔 Ø12', m: 0.42 });
      add(CZ(x, -50, ...zs(s, 172, 302), 6, MAT.steel), { n: '承重輪軸', L: 5, src: '採購', spec: 'M12 肩螺栓（軸肩 Ø12×110），鎖在側板，外端由裙板支撐', m: 0.12 });
    }
    for (const x of retX) {
      add(CZ(x, 70, ...zs(s, 205, 275), 24, MAT.wheel), { n: '托帶輪', L: 5, src: '採購', spec: 'PU 包膠輪 Ø48×70，孔 Ø10；側板長孔上下調整以張緊履帶', m: 0.16 });
      add(CZ(x, 70, ...zs(s, 172, 290), 5, MAT.steel), { n: '托帶輪軸', L: 5, src: '採購', spec: 'M10 肩螺栓（軸肩 Ø10×100）', m: 0.08 });
    }
    add(B(-(a - 10), a - 10, 56, 72, ...zs(s, 286, 311), MAT.frame), { n: '裙板梁', L: 5, src: '採購', spec: `6063 鋁方管 25×16×2，長 ${2 * a - 20}`, m: (2 * a - 20) * 148 * RHO.alu });
    const hw = (a - 100) / 3 - 6;
    for (const x of roadX) add(B(x - hw, x + hw, -100, 56, ...zs(s, 294, 302), MAT.frame), { n: '裙板', L: 5, src: '加工', spec: `${AL(4)}（圖面厚 8 為外形）${Math.round(2 * hw)}×156，承重輪軸外端支撐孔 Ø12`, rho: 'alu', fill: 0.5 });
  }

  // ================= 6／7 履帶 =================
  function makeBelt(L, rA, rB, width, name, layer, parent, pos) {
    const g = new THREE.Group();
    const sh = new THREE.Shape(loopPts(L, rA + BAND, rB + BAND)); sh.holes.push(new THREE.Path(loopPts(L, rA, rB).reverse()));
    const bg = new THREE.ExtrudeGeometry(sh, { depth: width, bevelEnabled: false }); bg.translate(0, 0, -width / 2);
    g.add(mesh(bg, MAT.rubber));
    const path = beltPath(L, rA + BAND + CLEAT / 2, rB + BAND + CLEAT / 2), n = Math.round(path.len / 32);
    const pads = new THREE.InstancedMesh(new THREE.BoxGeometry(13, CLEAT, width), MAT.rubber, n); pads.castShadow = true; g.add(pads);
    const dm = new THREE.Object3D();
    const belt = { path, n, pads, off: 0, set(off) { this.off = off; for (let i = 0; i < n; i++) { const [x, y, ang] = path.at(off + i / n * path.len); dm.position.set(x, y, 0); dm.rotation.z = ang; dm.updateMatrix(); pads.setMatrixAt(i, dm.matrix); } pads.instanceMatrix.needsUpdate = true; } };
    belt.set(0); pads.frustumCulled = false;
    const teeth = Math.round(beltPath(L, rA === R_WHEEL ? R_PITCH : rA, rB === R_TIPWHEEL ? R_TIP_PITCH : R_PITCH).len / 8);
    g.position.set(...pos);
    // 群組原點保持在後（根）輪心，不移到外框中心，動畫時較單純
    const size = new THREE.Vector3(L + rA + rB + 2 * (BAND + CLEAT), 2 * (rA + BAND + CLEAT), width);
    parent.add(g);
    parts.push({ obj: g, parent, size, center: new THREE.Vector3(L / 2, 0, 0), n: name, L: layer, src: '採購', spec: `HTD 8M 同步帶，寬 ${width}、約 ${teeth} 齒（周長 ${teeth * 8} mm，需確認標準長度），背面硫化 7.5 mm 橡膠防滑齒`, m: teeth * 8 * width * (BAND + 5) * RHO.rubber * 1.25 });
    belts.push(belt); return belt;
  }
  const mainBelts = [-1, 1].map(s => makeBelt(2 * a, R_WHEEL, R_WHEEL, 100, '主履帶', 6, mm, [-a, 0, s * 240]));

  const flippers = {};
  for (const [key, front, s] of [['FL', 1, -1], ['FR', 1, 1], ['RL', 0, -1], ['RR', 0, 1]]) {
    const piv = new THREE.Group(); piv.position.set(front ? a : -a, 0, s * 350); if (!front) piv.rotation.y = Math.PI;
    mm.add(piv);
    const o = front ? s : -s; // 樞軸座標裡的外側方向
    add(CZ(0, 0, -28, 28, R_WHEEL, MAT.wheel), { n: '臂根帶輪', L: 7, src: '加工', spec: 'HTD 8M × 75 齒同步帶輪，寬 56，孔 Ø45 鍵槽；與主輪同外徑，隨空心輪軸轉動', rho: 'alu', fill: 0.785 * 0.32 }, piv);
    add(CZ(F, 0, -28, 28, R_TIPWHEEL, MAT.wheel), { n: '臂尖帶輪', L: 7, src: '加工', spec: 'HTD 8M × 44 齒同步帶輪（節圓 Ø112），寬 56，內裝 6002 軸承 ×2', rho: 'alu', fill: 0.785 * 0.45 }, piv);
    const ps = new THREE.Shape(loopPts(F, 78, 45, 80));
    const slot = new THREE.Path(loopPts(F * 0.36, 20, 20, 40).map(p => new THREE.Vector2(p.x + F * 0.32, p.y)).reverse()); ps.holes.push(slot);
    const bore = new THREE.Path(); bore.absarc(0, 0, 25, 0, Math.PI * 2, true); ps.holes.push(bore);
    const pg = new THREE.ExtrudeGeometry(ps, { depth: 8, bevelEnabled: false }); pg.translate(-F / 2, 0, -4);
    const plate = mesh(pg, MAT.frame); plate.position.set(F / 2, 0, o * 41);
    add(plate, { n: '臂側板', L: 7, src: '加工', spec: `7075-T6 鋁板 t8，雷射或水刀切割；軸孔 Ø50（鎖緊套）、臂長 ${F}，中段減重長孔`, m: (F * 110 + 9000) * 8 * RHO.alu }, piv);
    add(CZ(F, 0, ...zs(o, -30, 37), 7.5, MAT.steel), { n: '臂尖輪軸', L: 7, src: '採購', spec: 'M12 肩螺栓（軸肩 Ø15×60），由臂側板懸臂支撐', m: 0.1 }, piv);
    add(RZ(0, 0, ...zs(o, 45, 61), 25, 12.5, MAT.steel), { n: '臂軸鎖緊套', L: 7, src: '採購', spec: '免鍵鎖緊套 Ø25×Ø50（Z2 型），傳遞扭矩需 ≥ 臂扭矩 1.5 倍', m: 0.2 }, piv);
    add(CZ(F, 0, ...zs(o, 45, 55), 14, MAT.steel), { n: '臂尖端蓋', L: 7, src: '加工', spec: '不鏽鋼車削端蓋 Ø28×10，M5 沉頭', m: 0.04 }, piv);
    const belt = makeBelt(F, R_WHEEL, R_TIPWHEEL, 70, '臂履帶', 7, piv, [0, 0, 0]);
    flippers[key] = { piv, front, belt, set(ang) { piv.rotation.z = ang; } };
  }

  // ================= 8 電控（裝在甲板底板上、上蓋內） =================
  const E = (x0, x1, h, z0, z1, n, spec, m, mat = MAT.elec) => add(B(x0, x1, 125, 125 + h, z0, z1, mat), { n, L: 8, src: '採購', spec, m });
  E(60 * k, 60 * k + 160, 45, -70, 70, '主控電腦', '工業級邊緣電腦（GPU 模組），9–36 V 輸入，跑定位、感知與臂控', 1.1);
  for (const s of [-1, 1]) {
    E(-200 * k - 60, -200 * k + 60, 35, ...zs(s, 150, 230), '行走驅動器', '48 V 無刷伺服驅動器，連續 20 A，CAN 介面，具 STO 安全輸入', 0.45);
    E(-55, 65, 35, ...zs(s, 150, 230), '臂驅動器', '48 V 無刷伺服驅動器，連續 20 A，CAN 介面，具 STO 安全輸入', 0.45);
  }
  E(XR + 190, XR + 250, 70, -40, 20, '主接觸器', '直流接觸器 48 V／100 A，線圈由安全繼電器控制', 0.5, MAT.frame);
  E(XR + 190, XR + 270, 25, 40, 80, '主保險絲座', 'ANL 保險絲 60 A 加絕緣座', 0.15, MAT.frame);
  E(XR + 270, XR + 320, 30, -25, 15, '預充電模組', '預充電阻 47 Ω／50 W 加延時繼電器', 0.15);
  E(-150 * k - 50, -150 * k + 50, 23, -60, 55, '安全繼電器', '雙通道急停安全繼電器（Cat.3／PL d），手動復歸', 0.25, MAT.yellow);
  E(60 * k + 10, 60 * k + 130, 40, 150, 250, 'DC-DC 轉換器', '隔離式 48 V → 12 V／150 W，供電腦、雷達與相機', 0.55);
  E(60 * k + 10, 60 * k + 130, 25, -250, -150, '配電端子排', '匯流排加分路保險絲座（6 路）', 0.3, MAT.frame);
  E(-15, 25, 20, -20, 20, '慣性量測單元', '9 軸 IMU，輸出俯仰與側傾，≥ 100 Hz', 0.05);
  E(XR + 90, XR + 170, 25, -270, -200, '無線模組', '2.4／5 GHz 工業無線橋接器，接車尾天線', 0.2);

  // ================= 9 外殼 =================
  const shellBox = (x0, x1, zHalf, m, caps) => { // 折彎罩：頂板加兩側板，可選前後端板
    const ms = [B(x0, x1, 247, 250, -zHalf, zHalf, m), B(x0, x1, 125, 247, zHalf - 3, zHalf, m), B(x0, x1, 125, 247, -zHalf, -zHalf + 3, m)];
    if (caps > 0) ms.push(B(x1 - 3, x1, 125, 247, -zHalf + 3, zHalf - 3, m)); if (caps < 0) ms.push(B(x0, x0 + 3, 125, 247, -zHalf + 3, zHalf - 3, m));
    return G(...ms);
  };
  const cover = shellBox(-a - 80, a + 60, 300, MAT.orange, 0);
  if (typeof document !== 'undefined') for (const s of [-1, 1]) { // 側面字樣
    const c = document.createElement('canvas'); c.width = 1024; c.height = 160; const x = c.getContext('2d');
    x.fillStyle = '#26272a'; x.font = 'italic 800 132px "Arial Narrow", Arial, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('KY ROVER-01', 512, 86);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    const p = new THREE.Mesh(new THREE.PlaneGeometry(430 * k + 60, (430 * k + 60) * 0.156), new THREE.MeshBasicMaterial({ map: t, transparent: true }));
    p.position.set(-20 * k - cover.position.x, 186 - cover.position.y, s * 300.6); if (s < 0) p.rotation.y = Math.PI; cover.add(p);
  }
  add(cover, { n: '上蓋', L: 9, src: '加工', spec: `5052 鋁板 t2 折彎成 ㄇ 形，${2 * a + 140}×600×125，橘色粉體烤漆，側面字樣`, m: (2 * a + 140) * 850 * 2 * RHO.alu });
  add(shellBox(a + 60, XF, 295, MAT.shell, 1), { n: '前鼻罩', L: 9, src: '加工', spec: '5052 鋁板 t2 折彎焊接，100×590×125，相機開窗', m: 0.9 });
  add(shellBox(XR, -a - 80, 295, MAT.shell, -1), { n: '尾罩', L: 9, src: '加工', spec: '5052 鋁板 t2 折彎焊接，70×590×125', m: 0.75 });

  // ================= 10 感測與配件 =================
  const xe = -a - 30, xl = a - 120, xan = -a - 105.5;
  add(G(B(xe - 43, xe + 43, 250, 264, 147, 233, MAT.yellow), CY(xe, 190, 264, 284, 20, MAT.red), CY(xe, 190, 282, 300, 36, MAT.red)), { n: '急停開關', L: 10, src: '採購', spec: 'Ø40 蘑菇頭急停，雙常閉接點、旋轉復歸，串接安全繼電器', m: 0.15 });
  for (const z of [-140, 120]) add(G(CX(315, z, -200 * k - 11, 40 * k + 11, 11, MAT.frame), ...[-200 * k, 40 * k].flatMap(x => [CY(x, z, 250, 315, 11, MAT.frame), B(x - 20, x + 20, 250, 258, z - 15, z + 15, MAT.frame)])), { n: '把手', L: 10, src: '採購', spec: `Ø22 鋼管把手，孔距 ${Math.round(240 * k)}，M8 鎖穿上蓋到甲板底板`, m: 0.5 });
  add(B(-340 * k, -140 * k, 250, 256, 40, 180, MAT.frame), { n: '檢修蓋', L: 10, src: '加工', spec: `5052 鋁板 t3，${Math.round(200 * k)}×140，四角 M4 快拆`, rho: 'alu', fill: 0.5 });
  add(B(xl - 75, xl + 75, 250, 258, -75, 75, MAT.frame), { n: '雷達座板', L: 10, src: '加工', spec: `${AL(8)} 150×150，依雷達底孔鑽孔`, rho: 'alu' });
  add(G(CY(xl, 0, 258, 274, 54, MAT.steel), CY(xl, 0, 274, 320, 50, MAT.glass), CY(xl, 0, 320, 338, 52, MAT.steel)), { n: '3D 光達', L: 10, src: '採購', spec: '16 線以上 360° 光達，Ø104×80，量邊緣距離、高度與樓梯斜率', m: 0.85 });
  add(G(CY(xan, -250, 250, 280, 15, MAT.frame), CY(xan, -250, 280, 550, 6.5, MAT.rubber)), { n: '天線', L: 10, src: '採購', spec: '2.4／5 GHz 全向天線，長 270，N 型接頭座', m: 0.12 });
  add(G(B(XF, XF + 12, 105, 205, -130, 130, MAT.frame), B(XF + 11, XF + 15, 117, 193, -115, 115, MAT.glass), ...[-62, 62].flatMap(z => [CX(155, z, XF + 9, XF + 19, 22, MAT.steel), CX(155, z, XF + 11, XF + 23, 16, MAT.lens)])), { n: '雙目深度相機', L: 10, src: '採購', spec: '基線約 120 mm 的雙目 RGB-D 相機，鎖在前隔板，量近距離邊緣', m: 0.35 });
  for (const s of [-1, 1]) add(B(XF, XF + 6, 69, 81, ...zs(s, 93, 168), MAT.led), { n: 'LED 燈條', L: 10, src: '採購', spec: '12 V LED 燈條 75×12，鋁殼防水', m: 0.05 });

  // ================= 11 緊固件 =================
  const hY = cyl(4.5, 3.2, 'y', 10), hZ = cyl(4.5, 3.2, 'z', 10), h6 = cyl(5.2, 4, 'z', 10);
  const bolt = (g, x, y, z, n, spec, m) => { const o = mesh(g, MAT.steel); o.position.set(x, y, z); add(o, { n, L: 11, src: '採購', spec, m }); };
  for (const s of [-1, 1]) {
    for (let x = XR + 30; x <= XF - 30; x += 80) { bolt(hY, x, -36.6, s * 168, 'M5×12 圓頭內六角螺栓', '不鏽鋼 A2-70，底板與甲板底板接角鋁，配 M5 防鬆螺帽', 0.004); bolt(hY, x, 126.6, s * 168, 'M5×12 圓頭內六角螺栓', '不鏽鋼 A2-70，底板與甲板底板接角鋁，配 M5 防鬆螺帽', 0.004); }
    for (let x = XR + 70; x <= XF - 70; x += 160) for (const y of [-20, 112]) bolt(hZ, x, y, s * 185.6, 'M5×12 圓頭內六角螺栓', '不鏽鋼 A2-70，底板與甲板底板接角鋁，配 M5 防鬆螺帽', 0.004);
    for (let x = -a - 50; x <= a + 30; x += 110) bolt(hZ, x, 138, s * 301.6, 'M4×10 圓頭內六角螺栓', '不鏽鋼，上蓋鎖到甲板底板的鉚螺帽', 0.002);
    for (const xa of [-a, a]) for (let i = 0; i < 4; i++) bolt(h6, xa + 29 * Math.cos(i * Math.PI / 2 + Math.PI / 4), 29 * Math.sin(i * Math.PI / 2 + Math.PI / 4), s * 192, 'M6×16 內六角螺栓', '合金鋼 12.9，軸承法蘭、齒圈與減速機固定', 0.006);
    for (let i = 0; i < 6; i++) bolt(h6, -a + 66 * Math.cos(i * Math.PI / 3), 66 * Math.sin(i * Math.PI / 3), s * 185, 'M6×16 內六角螺栓', '合金鋼 12.9，軸承法蘭、齒圈與減速機固定', 0.006);
  }
  for (const xa of [-a, a]) for (const dx of [-60, 60]) for (const z of [-45, 45]) bolt(hY, xa + dx, -67.6, z, 'M8×20 內六角螺栓', '合金鋼 12.9，臂用蝸輪減速機與護底罩固定', 0.012);

  // ---- 質量與重心（估計值） ----
  let mass = 0; for (const p of parts) mass += p.m;
  for (const p of parts) if (typeof p.spec === 'function') p.spec = p.spec(mass);
  mass = 0; const cg = new THREE.Vector3(), c = new THREE.Vector3();
  mm.updateMatrixWorld(true); const inv = mm.matrixWorld.clone().invert();
  for (const p of parts) { p.obj.getWorldPosition(c).applyMatrix4(inv); if (p.center) c.add(p.center.clone().applyQuaternion(p.parent.quaternion)); mass += p.m; cg.addScaledVector(c, p.m); }
  cg.divideScalar(mass);
  return { root: mm, parts, flippers, mainBelts, belts, design: D, mass, cg, XR, XF };
}
