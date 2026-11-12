// KY ROVER-01 零件建模。座標與原始 Blender 模型相同：x 向前、y 向上、z 向右，單位 mm，原點在軸線中點。
// 外形尺寸取自 ky-rover-01-*.blend；內部零件依 docs/BUILD.md 的規格估算重新配置成可採購或可加工的零件，
// 每個零件畫成該類實物的外形與材料顏色（板件有孔位、齒輪有齒、電控有散熱片與接頭、線束沿甲板走線）。
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const DESIGNS = {
  concept: { label: '原始概念', a: 310, F: 340 },
  sweep: { label: '掃描建議', a: 250, F: 440 },
};
export const LAYERS = ['底盤結構', '軸系與軸承', '履帶臂致動', '行走驅動', '電力', '輪系', '主履帶', '履帶臂', '電控', '外殼', '感測與配件', '線束', '緊固件'];

// 履帶幾何（HTD 8M 同步帶加防滑齒）：主輪 75 齒、臂尖輪 44 齒
export const R_PITCH = 95.5, R_TIP_PITCH = 56, R_OUT = 105, R_TIP_OUT = 65.5;
const R_WHEEL = 94.8, R_TIPWHEEL = 55.3, BAND = 2.7, CLEAT = 7.5;

const M = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.6, metalness: 0.3, ...o });
const MT = (c, r = 0.35) => M(c, { metalness: 0.85, roughness: r }), PL = (c, r = 0.6) => M(c, { metalness: 0, roughness: r });
export const MAT = {
  rubber: PL(0x222325, 0.9), alu: MT(0xb9bec3, 0.45), aluDark: MT(0x5d636b, 0.5), chassis: M(0x4b5057, { metalness: 0.4 }),
  shell: M(0x3d4044, { metalness: 0.4 }), orange: M(0xdf7332, { metalness: 0.2, roughness: 0.5 }),
  steel: MT(0xc1c4c8, 0.3), gear: MT(0x8a8f96), blackOx: MT(0x2b2d31, 0.5), cast: MT(0xa7aeb5, 0.55), blueCap: PL(0x2458a6, 0.5),
  pu: PL(0xd89a1e, 0.45), motor: PL(0x26282b, 0.5), brake: M(0x3b6ea8), copper: MT(0xb87333), brass: MT(0xc9a64a), gold: MT(0xd9b23c),
  pcb: PL(0x1f6b3a, 0.5), pcbBlack: PL(0x1a1c1e, 0.5), chip: PL(0x111214, 0.4), port: MT(0xcfd2d6, 0.25), white: PL(0xeeeeea),
  battery: PL(0x1e5fb4, 0.45), xt: PL(0xf2c200, 0.5), greenTerm: PL(0x3aa655, 0.5), yellow: PL(0xf2c200, 0.4), red: PL(0xcd2e26, 0.4),
  imu: M(0xf26a1b, { metalness: 0.5, roughness: 0.4 }), grey: PL(0xb8bcc0), clear: new THREE.MeshStandardMaterial({ color: 0xcfe4ee, transparent: true, opacity: 0.35, roughness: 0.1 }),
  glass: M(0x131619, { roughness: 0.1 }), lens: M(0x1a2531, { metalness: 0.5, roughness: 0.1 }), led: M(0xf3f7ff, { emissive: 0xf3f7ff, emissiveIntensity: 0.6 }), ledG: M(0x4cff7a, { emissive: 0x4cff7a, emissiveIntensity: 0.8 }),
  wRed: PL(0xd0261e, 0.5), wBlack: PL(0x17181a, 0.5), wOrange: PL(0xf07a13, 0.5), wBlue: PL(0x2a62c9, 0.5), wGrey: PL(0x8b9096, 0.5), wYellow: PL(0xe8c81a, 0.5), wGreen: PL(0x2f9a4c, 0.5), wWhite: PL(0xe6e6e0, 0.5),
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

// opts.bake：把履帶防滑齒併成一般網格（匯出到 Blender 用）
export function buildRover(designKey, opts = {}) {
  const D = DESIGNS[designKey], { a, F } = D, k = a / 310;
  const XR = -a - 150, XF = a + 160;
  const mm = new THREE.Group(); mm.scale.setScalar(0.001); mm.name = 'Frame';
  const parts = [], belts = [];

  // ---- 幾何小工具 ----
  const mesh = (g, m) => { const o = new THREE.Mesh(g, m); o.castShadow = o.receiveShadow = true; return o; };
  const B = (x0, x1, y0, y1, z0, z1, m) => { const o = mesh(new THREE.BoxGeometry(Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0)), m); o.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2); return o; };
  const cyl = (r, h, ax, seg = 28) => { const g = new THREE.CylinderGeometry(r, r, Math.abs(h), seg); if (ax === 'z') g.rotateX(Math.PI / 2); if (ax === 'x') g.rotateZ(Math.PI / 2); return g; };
  const CZ = (x, y, z0, z1, r, m, seg) => { const o = mesh(cyl(r, z1 - z0, 'z', seg), m); o.position.set(x, y, (z0 + z1) / 2); return o; };
  const CY = (x, z, y0, y1, r, m, seg) => { const o = mesh(cyl(r, y1 - y0, 'y', seg), m); o.position.set(x, (y0 + y1) / 2, z); return o; };
  const CX = (y, z, x0, x1, r, m, seg) => { const o = mesh(cyl(r, x1 - x0, 'x', seg), m); o.position.set((x0 + x1) / 2, y, z); return o; };
  const circ = (x, y, r) => { const p = new THREE.Path(); p.absarc(x, y, r, 0, Math.PI * 2, true); p._f = { t: 'c', x, y, r }; return p; };
  const rrect = (x0, y0, x1, y1, r, T = THREE.Shape) => { const s = new T(); s.moveTo(x0 + r, y0); s.lineTo(x1 - r, y0); s.absarc(x1 - r, y0 + r, r, -Math.PI / 2, 0); s.lineTo(x1, y1 - r); s.absarc(x1 - r, y1 - r, r, 0, Math.PI / 2); s.lineTo(x0 + r, y1); s.absarc(x0 + r, y1 - r, r, Math.PI / 2, Math.PI); s.lineTo(x0, y0 + r); s.absarc(x0 + r, y0 + r, r, Math.PI, Math.PI * 1.5); return s; };
  const hole = (x0, y0, x1, y1, r = 3) => { const p = rrect(x0, y0, x1, y1, r, THREE.Path); p._f = { t: 's', x: (x0 + x1) / 2, y: (y0 + y1) / 2, w: Math.abs(x1 - x0), h: Math.abs(y1 - y0), cr: r }; return p; };
  // 記下板件上的孔與長孔（位置、軸向、大小），出圖時列成孔位表。map 把形狀平面座標轉成網格座標
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const feat = (o, shape, map) => { o.userData.feat = shape.holes.filter(h => h._f).map(({ _f: f }) => ({ t: f.t, cr: f.cr, p: map(f.x, f.y), n: map(0, 0, 1), r: f.r, u: f.w && map(f.w, 0).sub(map(0, 0)), v: f.h && map(0, f.h).sub(map(0, 0)) })); return o; };
  const ext = (shape, d, seg = 12) => { const g = new THREE.ExtrudeGeometry(shape, { depth: d, bevelEnabled: false, curveSegments: seg }); g.translate(0, 0, -d / 2); return g; };
  const PZ = (shape, z0, z1, m, seg) => { const o = mesh(ext(shape, Math.abs(z1 - z0), seg), m); o.position.z = (z0 + z1) / 2; return feat(o, shape, (x, y, w = 0) => V(x, y, w)); };            // 形狀在 x-y，厚度沿 z
  const PY = (shape, y0, y1, m, seg) => { const g = ext(shape, Math.abs(y1 - y0), seg); g.rotateX(Math.PI / 2); const o = mesh(g, m); o.position.y = (y0 + y1) / 2; return feat(o, shape, (x, y, w = 0) => V(x, -w, y)); }; // 形狀在 x-z
  const PX = (shape, x0, x1, m, seg) => { const g = ext(shape, Math.abs(x1 - x0), seg); g.rotateY(Math.PI / 2); const o = mesh(g, m); o.position.x = (x0 + x1) / 2; return feat(o, shape, (x, y, w = 0) => V(w, y, -x)); }; // 形狀在 (-z)-y
  const RZ = (x, y, z0, z1, ro, ri, m, extra = []) => { const s = new THREE.Shape(); s.absarc(0, 0, ro, 0, Math.PI * 2); s.holes.push(circ(0, 0, ri), ...extra); const o = PZ(s, z0, z1, m, 20); o.position.x = x; o.position.y = y; return o; };
  const toothed = (rp, n, depth, lo = 0.27, hi = 0.12) => { const s = new THREE.Shape(), p = Math.PI * 2 / n; for (let i = 0; i < n; i++) for (const [r, f] of [[rp - depth, -lo], [rp, -hi], [rp, hi], [rp - depth, lo]]) { const g = (i + f) * p, x = r * Math.cos(g), y = r * Math.sin(g); i || f !== -lo ? s.lineTo(x, y) : s.moveTo(x, y); } return s; };
  const ring = (n, r, rh, ph = 0) => Array.from({ length: n }, (_, i) => circ(r * Math.cos(i / n * Math.PI * 2 + ph), r * Math.sin(i / n * Math.PI * 2 + ph), rh));
  const fins = (x0, x1, y0, y1, z0, z1, n, ax, m) => Array.from({ length: n }, (_, i) => { const t = (i + 0.5) / n; return ax === 'x' ? B(x0 + (x1 - x0) * t - 1, x0 + (x1 - x0) * t + 1, y0, y1, z0, z1, m) : B(x0, x1, y0, y1, z0 + (z1 - z0) * t - 1, z0 + (z1 - z0) * t + 1, m); });
  const NI = g => g.index ? g.toNonIndexed() : g.clone();
  // 多個網格合成一個零件：同材質併成一個網格，原點移到外框中心
  const G = (...ms) => {
    const flat = [], feats = [], walk = (o, pm) => { o.updateMatrix(); const m = pm.clone().multiply(o.matrix); if (o.isMesh) flat.push([o.geometry, o.material, m]); for (const f of o.userData.feat || []) feats.push({ ...f, p: f.p.clone().applyMatrix4(m), n: f.n.clone().transformDirection(m), u: f.u && f.u.clone().transformDirection(m).multiplyScalar(f.u.length()), v: f.v && f.v.clone().transformDirection(m).multiplyScalar(f.v.length()) }); o.children.forEach(c => walk(c, m)); };
    ms.flat(3).filter(Boolean).forEach(o => walk(o, new THREE.Matrix4()));
    const by = new Map(), box = new THREE.Box3(), out = [];
    for (const [g, mat, m] of flat) { const gg = NI(g).applyMatrix4(m); for (const kk of Object.keys(gg.attributes)) if (!['position', 'normal', 'uv'].includes(kk)) gg.deleteAttribute(kk); (by.get(mat) || by.set(mat, []).get(mat)).push(gg); }
    for (const [mat, gs] of by) { const g = gs.length > 1 ? mergeGeometries(gs) : gs[0]; g.computeBoundingBox(); box.union(g.boundingBox); out.push([g, mat]); }
    const c = box.getCenter(new THREE.Vector3()), grp = new THREE.Group();
    for (const [g, mat] of out) { g.translate(-c.x, -c.y, -c.z); grp.add(mesh(g, mat)); } grp.position.copy(c); grp.userData.feat = feats.map(f => ({ ...f, p: f.p.sub(c) })); return grp;
  };
  const zs = (s, z0, z1) => s > 0 ? [z0, z1] : [-z1, -z0];
  const RHO = { alu: 2.7e-6, steel: 7.85e-6, rubber: 1.2e-6 }; // kg/mm³
  const tube = (pts, r, m, seg = 6) => { const c = new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(...p)), false, 'catmullrom', 0.12), len = c.getLength(); const o = mesh(new THREE.TubeGeometry(c, Math.max(10, Math.round(len / 14)), r, seg), m); o.userData.len = len; return o; };

  // 登錄零件。info: n 名稱, L 分層, src '採購'|'加工', spec 規格, m 質量(kg) 或 rho+fill 由外框體積估算
  function add(obj, info, parent = mm) {
    const size = new THREE.Box3().setFromObject(obj).getSize(new THREE.Vector3());
    const m = info.m ?? size.x * size.y * size.z * RHO[info.rho] * (info.fill ?? 1);
    obj.name = `${info.n} ${parts.filter(p => p.n === info.n).length + 1}`;
    parent.add(obj); parts.push({ obj, parent, size, feat: obj.userData.feat || [], ...info, m }); return obj;
  }
  const bolt = (r, len, ax, m = MAT.steel) => { // 內六角圓柱頭螺栓的頭部
    const s = new THREE.Shape(); s.absarc(0, 0, r, 0, Math.PI * 2); const hx = new THREE.Path(); for (let i = 0; i < 6; i++) { const g = -i * Math.PI / 3; i ? hx.lineTo(r * 0.55 * Math.cos(g), r * 0.55 * Math.sin(g)) : hx.moveTo(r * 0.55, 0); } s.holes.push(hx);
    const g = mergeGeometries([NI(ext(s, len * 0.5, 8)).translate(0, 0, len * 0.25), NI(cyl(r, len * 0.5, 'z', 12)).translate(0, 0, -len * 0.25)]);
    if (ax === 'y') g.rotateX(-Math.PI / 2); if (ax === '-y') g.rotateX(Math.PI / 2); if (ax === '-z') g.rotateX(Math.PI); if (ax === 'x') g.rotateY(Math.PI / 2); if (ax === '-x') g.rotateY(-Math.PI / 2);
    return m2 => mesh(g, m2 || m);
  };
  const cap5 = { y: bolt(4.25, 5, 'y'), ny: bolt(4.25, 5, '-y'), z: bolt(4.25, 5, 'z'), nz: bolt(4.25, 5, '-z') }, cap4z = bolt(3.5, 4, 'z'), cap4nz = bolt(3.5, 4, '-z');
  const cap6 = { z: bolt(5, 6, 'z', MAT.blackOx), nz: bolt(5, 6, '-z', MAT.blackOx) }, cap8ny = bolt(6.5, 8, '-y', MAT.blackOx);
  const at = (o, x, y, z) => { o.position.set(x, y, z); return o; };

  // ================= 0 底盤結構（6061-T6 鋁板，雷射切割後栓接） =================
  const AL = t => `6061-T6 鋁板 t${t}，雷射切割`;
  const roadX = [-(a - 100), -(a - 100) / 3, (a - 100) / 3, a - 100], retX = [-(a - 190), a - 190];
  const slotsXZ = [[-a + 330, 110], [-a + 330, -110], [-a + 200, 135], [-a + 200, -135], [-a + 150, -60], [a - 150, -70]]; // 甲板底板走線孔
  { const s = rrect(XR, -179, XF, 179, 2); for (const xa of [-a, a]) s.holes.push(hole(xa - 70, -57, xa + 70, 57, 6)); for (const x of [-a + 300, -a + 396]) for (const z of [-110, 110]) s.holes.push(circ(x, z, 3)); for (const xa of [-a, a]) for (const dx of [-22, 22]) for (const z of [-111, 111]) s.holes.push(circ(xa + dx, z, 3.3));
    add(PY(s, -35, -30, MAT.chassis), { n: '底板', L: 0, src: '加工', spec: `${AL(5)}；${XF - XR}×358，前後軸下方各開一個 140×114 減速機窗，電池牙條孔 ×4、橫軸軸承座螺孔 ×8`, rho: 'alu', fill: 0.9 }); }
  for (const s of [-1, 1]) {
    const sh = new THREE.Shape(); sh.moveTo(XR, 122); sh.lineTo(XF, 122); sh.lineTo(XF, -35);
    for (const x of [...roadX].reverse()) { sh.lineTo(x + 20, -35); sh.lineTo(x + 20, -50); sh.absarc(x, -50, 20, 0, -Math.PI, true); sh.lineTo(x - 20, -35); }
    sh.lineTo(XR, -35); sh.lineTo(XR, 122);
    sh.holes.push(circ(-a, 0, 26), circ(a, 0, 26), circ(-a + 85, 40, 16), ...roadX.map(x => circ(x, -50, 6)), ...retX.map(x => hole(x - 5, 58, x + 5, 82, 5)), ...[-a + 180, 0, a - 180].map(x => hole(x - 45, 20, x + 45, 44, 12)));
    add(PZ(sh, ...zs(s, 179, 184), MAT.chassis), { n: '側板', L: 0, src: '加工', spec: `${AL(5)}；${XF - XR}×192（含承重輪吊耳），軸孔 Ø52 ×2、小齒輪軸孔 Ø32、承重輪軸孔 Ø12 ×4、托帶輪長孔 ×2、減重孔 ×3`, rho: 'alu', fill: 0.72 });
  }
  { const s = rrect(-179, -30, 179, 122, 2); s.holes.push(hole(-168, 66, -93, 84, 3), hole(93, 66, 168, 84, 3), circ(0, 40, 12));
    add(PX(s, XF - 4, XF, MAT.chassis), { n: '前隔板', L: 0, src: '加工', spec: `${AL(4)}；358×152，燈條開孔 ×2、線束護線環孔`, rho: 'alu' });
    const r = rrect(-179, -30, 179, 122, 2); r.holes.push(...[-110, 0, 110].map(z => hole(z - 35, 30, z + 35, 90, 8)));
    add(PX(r, XR, XR + 4, MAT.chassis), { n: '後隔板', L: 0, src: '加工', spec: `${AL(4)}；358×152，散熱格柵孔 ×3`, rho: 'alu', fill: 0.8 }); }
  for (const x of [-a + 271, -a + 423]) { const s = rrect(-179, -30, 179, 20, 2); s.holes.push(hole(-40, -14, 40, 8, 8)); add(PX(s, x, x + 3, MAT.alu), { n: '橫向肋板', L: 0, src: '加工', spec: `${AL(3)}；358×50，兼作電池擋板，中央過線孔`, rho: 'alu' }); }
  for (const s of [-1, 1]) for (const y of [-30, 102]) add(G(B(XR + 6, XF - 6, y, y + 20, ...zs(s, 176, 179), MAT.alu), B(XR + 6, XF - 6, y === -30 ? y : y + 17, y === -30 ? y + 3 : y + 20, ...zs(s, 159, 179), MAT.alu)),
    { n: '接合角鋁', L: 0, src: '採購', spec: `6063 等邊角鋁 20×20×3，長 ${XF - XR - 12}，鑽 M5 孔`, m: (XF - XR - 12) * 111 * RHO.alu });
  for (const xa of [-a, a]) { const s = new THREE.Shape(); s.moveTo(xa - 75, -35); s.lineTo(xa - 60, -66); s.lineTo(xa + 60, -66); s.lineTo(xa + 75, -35); s.lineTo(xa + 71, -35); s.lineTo(xa + 57, -62); s.lineTo(xa - 57, -62); s.lineTo(xa - 71, -35);
    add(G(PZ(s, -62, 62, MAT.steel), B(xa - 60, xa + 60, -66, -40, -62, -58, MAT.steel), B(xa - 60, xa + 60, -66, -40, 58, 62, MAT.steel)), { n: '減速機護底罩', L: 0, src: '加工', spec: 'SUS304 板 t4 折彎焊接，150×124×31，前後斜面；此處離地高降為 39 mm，仍在主輪外徑之內', m: 1.2 }); }
  { const s = rrect(XR, -300, XF, 300, 4); for (const [x, z] of slotsXZ) s.holes.push(hole(x - 18, z - 9, x + 18, z + 9, 8)); for (const x of [XR + 40, XF - 40]) for (const z of [-250, 250]) s.holes.push(hole(x - 22, z - 25, x + 22, z + 25, 6));
    add(PY(s, 122, 125, MAT.alu), { n: '甲板底板', L: 0, src: '加工', spec: `${AL(3)}；${XF - XR}×600，走線長孔 ×6、四角散熱孔`, rho: 'alu', fill: 0.92 }); }

  // ================= 1 軸系與軸承 =================
  const bearing = (x, y, z0, z1, ro, ri) => [RZ(x, y, z0, z1, ro, ro - (ro - ri) * 0.28, MAT.steel), RZ(x, y, z0 + 0.6, z1 - 0.6, ro - (ro - ri) * 0.28, ri + (ro - ri) * 0.28, MAT.blueCap), RZ(x, y, z0, z1, ri + (ro - ri) * 0.28, ri, MAT.steel)].map(o => { o.userData.feat = []; return o; });
  const lathe = (pr, x, y, m) => { m = m.clone(); m.side = THREE.DoubleSide; const g = new THREE.LatheGeometry(pr.map(([r, z]) => new THREE.Vector2(r, z)), 28); g.rotateX(Math.PI / 2); return at(mesh(g, m), x, y, 0); }; // 輪廓 [半徑, z]
  for (const xa of [-a, a]) {
    add(G(lathe([[0, -401], [11.5, -401], [12.5, -400], [12.5, 400], [11.5, 401], [0, 401]], xa, 0, MAT.steel), B(xa - 4, xa + 4, 9, 16, -25, 25, MAT.blackOx)), { n: '履帶臂橫軸', L: 1, src: '加工', spec: 'SCM440 調質，Ø25 h6 × 802，兩端倒角，中段 8×7×50 平鍵（接蝸輪減速機）', m: 3.1 });
    for (const s of [-1, 1]) {
      const bs = rrect(xa - 30, -30, xa + 30, 28, 4); bs.holes.push(circ(xa, 0, 23.5));
      add(G(PZ(bs, ...zs(s, 100, 122), MAT.alu), bearing(xa, 0, ...zs(s, 105, 117), 23.5, 12.5)), { n: '橫軸軸承座', L: 1, src: '加工', spec: '6061 塊料銑削 60×58×22，內裝 6005-2RS（25×47×12），底面 M6×2 攻牙，自底板下方鎖入', m: 0.28 });
      const z = v => s * v, pr = [[13.5, z(179)], [19, z(179)], [20, z(180)], [20, z(190)], [22.5, z(190)], [22.5, z(381)], [21.5, z(382)], [18.5, z(382)], [18.5, z(374)], [13.5, z(374)], [13.5, z(198)], [18.5, z(198)], [18.5, z(190.5)], [13.5, z(190.5)], [13.5, z(179)]];
      add(G(lathe(s > 0 ? pr : pr.reverse(), xa, 0, MAT.gear), B(xa - 4, xa + 4, 21, 25, ...zs(s, 215, 270), MAT.blackOx), B(xa - 4, xa + 4, 21, 25, ...zs(s, 326, 374), MAT.blackOx)), { n: '空心輪軸', L: 1, src: '加工', spec: 'S45C 車削，外徑 45／側板軸頸 40，內孔 27、兩端軸承座孔 37，長 203，8×7 平鍵 ×2（主輪與臂根帶輪）', m: 1.1 });
      add(G(RZ(xa, 0, ...zs(s, 184, 190), 36, 26, MAT.steel, ring(4, 29, 3.3, Math.PI / 4)), bearing(xa, 0, ...zs(s, 183.5, 190.5), 26, 20)), { n: '側板軸承法蘭', L: 1, src: '加工', spec: 'S45C 車削法蘭 Ø72×6，內裝 61808-2RS（40×52×7），M6×4', m: 0.16 });
      for (const [z0, z1] of [[190.5, 197.5], [374.5, 381.5]]) add(G(bearing(xa, 0, ...zs(s, z0, z1), 18.5, 12.5)), { n: '橫軸支撐軸承', L: 1, src: '採購', spec: '61805-2RS 深溝滾珠軸承 25×37×7（裝在空心輪軸兩端）', m: 0.022 });
    }
  }

  // ================= 2 履帶臂致動（前後各一組，蝸輪自鎖；臂只輔助、不單獨撐車） =================
  for (const [xa, d] of [[-a, 1], [a, -1]]) {
    const body = rrect(xa - 60, -58, xa + 60, 34, 10); body.holes.push(circ(xa, 0, 12.6));
    add(G(PZ(body, -44, 44, MAT.cast), ...[-1, 1].map(s => [RZ(xa, 0, ...zs(s, 44, 56), 50, 12.6, MAT.cast, ring(6, 41, 3)), RZ(xa, 0, ...zs(s, 54, 57), 20, 12.6, MAT.steel), ...Array.from({ length: 6 }, (_, i) => at((s > 0 ? cap6.z : cap6.nz)(), xa + 41 * Math.cos(i * Math.PI / 3), 41 * Math.sin(i * Math.PI / 3), s * 58))]),
      CX(63, 0, xa - 72, xa + 72, 30, MAT.cast), B(xa - 50, xa + 50, 30, 66, -34, 34, MAT.cast), B(xa + d * 72 - 5, xa + d * 72 + 5, 13, 113, -50, 50, MAT.cast), CX(63, 0, xa - d * 72, xa - d * 80, 20, MAT.blackOx),
      CY(xa + 20, 0, 92, 100, 7, MAT.blueCap, 6), CZ(xa - 40, -40, 44, 50, 6, MAT.blueCap, 6), ...fins(xa - 44, xa + 44, -58, -46, -44, 44, 6, 'x', MAT.cast)),
      { n: '臂用蝸輪減速機', L: 2, src: '採購', spec: m => `RV063 級鋁殼空心軸蝸輪減速機，孔 Ø25、速比 80:1，自鎖。臂只輔助、不單獨撐車：驅動器限電流讓輸出 ≤ 約 180 N·m（整車撐起的靜態上界約 ${Math.round(m * 9.81 * F / 1000)} N·m，不在設計範圍；額定依型錄確認）`, m: 6.2 });
    const x0 = xa + d * 77, dir = (u, v) => [x0 + d * u, x0 + d * v];
    add(G(B(...dir(0, 8), 23, 103, -40, 40, MAT.steel), CX(63, 0, ...dir(8, 48), 34, MAT.steel), B(...dir(48, 56), 23, 103, -40, 40, MAT.alu), at(mesh(ext(rrect(-38, -38, 38, 38, 8), 82).rotateY(Math.PI / 2), MAT.motor), x0 + d * 97, 63, 0),
      ...fins(...dir(60, 134), 100, 104, -30, 30, 9, 'x', MAT.motor), CX(63, 0, ...dir(138, 155), 30, MAT.blackOx), CY(x0 + d * 120, -20, 100, 116, 8, MAT.port, 12), CY(x0 + d * 120, 15, 100, 114, 6, MAT.port, 12), B(...dir(80, 115), 60, 76, 38.2, 38.8, MAT.white)),
      { n: '臂用無刷馬達', L: 2, src: '採購', spec: '48 V 400 W 無刷伺服馬達（80 框，1.27 N·m／3000 rpm）前接 4:1 行星減速機，總速比 320:1，臂速約 55°/s；動力與編碼器圓形接頭', m: 2.9 });
    add(G(RZ(xa, 0, -90, -80, 26, 12.6, MAT.blackOx), RZ(xa, 0, -80, -77, 20, 12.6, MAT.steel), B(xa - 14, xa + 14, 26, 44, -91, -89.4, MAT.pcb), B(xa - 6, xa + 6, 30, 38, -89.4, -86, MAT.chip), B(xa - 9, xa + 9, 40, 46, -89.4, -83, MAT.white)),
      { n: '臂角絕對式編碼器', L: 2, src: '採購', spec: '離軸磁環加讀頭電路板，內孔 Ø25，14 bit 絕對角度，SPI／RS-485', m: 0.12 });
  }

  // ================= 3 行走驅動（後軸，左右各一組） =================
  for (const s of [-1, 1]) {
    const zz = (u, v) => zs(s, u, v), mz = s * 110;
    add(G(B(-a + 55, -a + 115, 10, 70, ...zz(95, 155), MAT.alu), CZ(-a + 85, 40, ...zz(155, 172), 25, MAT.alu), B(-a + 55, -a + 115, 10, 70, ...zz(172, 177), MAT.alu), CZ(-a + 85, 40, ...zz(79, 95), 28, MAT.blackOx), B(-a + 115, -a + 121, 10, 70, mz - 30, mz + 30, MAT.alu), ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([u, v]) => at((s > 0 ? cap4z : cap4nz)(MAT.blackOx), -a + 85 + u * 24, 40 + v * 24, s * 178.5))),
      { n: '直角行星減速機', L: 3, src: '採購', spec: '60 框直角行星減速機 12:1（兩段），額定輸出 ≥ 14 N·m，輸出軸 Ø14 鍵槽，方形法蘭鎖在側板內側', m: 1.9 });
    const gs = toothed(18.75 + 2.5, 15, 5.6); gs.holes.push(circ(0, 0, 7));
    add(G(CZ(-a + 85, 40, ...zz(175, 201), 7, MAT.steel), at(PZ(gs, ...zz(186, 199), MAT.gear), -a + 85, 40, s * 192.5)), { n: '驅動小齒輪', L: 3, src: '採購', spec: '正齒輪 M2.5 × 15 齒，齒寬 13，S45C 高週波，孔 Ø14 鍵槽', m: 0.11 });
    const rs = toothed(75 + 2.5, 60, 5.6); rs.holes.push(circ(0, 0, 55), ...ring(6, 62, 3.3));
    add(G(at(PZ(rs, ...zz(186, 199), MAT.gear), -a, 0, s * 192.5), ...Array.from({ length: 6 }, (_, i) => at((s > 0 ? cap6.nz : cap6.z)(), -a + 62 * Math.cos(i * Math.PI / 3), 62 * Math.sin(i * Math.PI / 3), s * 185.2))), { n: '驅動大齒圈', L: 3, src: '加工', spec: '正齒輪 M2.5 × 60 齒（外徑 155）車成環狀，齒寬 13，M6×6 鎖在主動輪內側；末級 4:1', m: 0.95 });
    add(G(B(-a + 121, -a + 127, 10, 70, mz - 30, mz + 30, MAT.alu), at(mesh(ext(rrect(-29, -29, 29, 29, 6), 95).rotateY(Math.PI / 2), MAT.motor), -a + 174.5, 40, mz), B(-a + 222, -a + 240, 12, 68, mz - 28, mz + 28, MAT.alu), ...fins(-a + 135, -a + 215, 69, 72, mz - 22, mz + 22, 8, 'x', MAT.motor), B(-a + 150, -a + 200, 30, 50, mz + s * 29.2, mz + s * 29.8, MAT.white), CY(-a + 205, mz - 12, 69, 84, 6.5, MAT.port, 12), CY(-a + 205, mz + 12, 69, 82, 5, MAT.port, 12)),
      { n: '行走無刷馬達', L: 3, src: '採購', spec: m => `48 V 400 W 無刷伺服馬達（60 框，3000 rpm，1.27 N·m）附增量編碼器；總速比 48:1，輪上連續約 52 N·m，爬梯靜態需求約 ${Math.round(15 * m / 48)} N·m／側`, m: 1.6 });
    add(G(CX(40, mz, -a + 240, -a + 268, 27, MAT.brake), CX(40, mz, -a + 268, -a + 270, 22, MAT.blackOx), B(-a + 246, -a + 262, 62, 68.5, mz - 9, mz + 9, MAT.yellow), CY(-a + 254, mz, 66, 74, 4, MAT.wBlack, 8)), { n: '斷電煞車', L: 3, src: '採購', spec: '24 V 斷電式（彈簧壓合）電磁煞車，保持扭矩 ≥ 2 N·m，裝在馬達尾端', m: 0.45 });
  }

  // ================= 4 電力 =================
  for (const s of [-1, 1]) {
    const x0 = -a + 274, x1 = -a + 422, zc = s * 110;
    add(G(PZ(rrect(x0, -30, x1, 70, 9), ...zs(s, 45, 175), MAT.battery), B(x0 + 20, x1 - 20, 70, 70.5, zc - 45, zc + 45, MAT.white), B(x0 + 35, x1 - 60, 70.4, 70.9, zc - 30, zc - 10, MAT.wBlack), B(x0 - 0.5, x0, -10, 50, zc - 50, zc + 50, MAT.yellow),
      tube([[x0 + 12, 66, zc - 14], [x0 + 6, 78, zc - 14], [x0 + 16, 86, zc - 8]], 3.4, MAT.wRed), tube([[x0 + 12, 66, zc + 14], [x0 + 6, 78, zc + 14], [x0 + 16, 86, zc + 8]], 3.4, MAT.wBlack), B(x0 + 12, x0 + 38, 80, 96, zc - 13, zc + 13, MAT.xt), B(x1 - 30, x1 - 12, 70, 78, zc - 12, zc + 12, MAT.white)),
      { n: '電池組', L: 4, src: '採購', spec: '13 串鋰離子 48 V 10 Ah，藍色熱縮膜封裝，內建 BMS（30 A 連續），XT90 防火花接頭與平衡線座，148×100×130（訂製尺寸）；兩組並聯約 960 Wh', m: 3.0 });
    const ps = rrect(x0 - 2, zc - 65, x1 + 2, zc + 65, 6); ps.holes.push(hole(x0 + 6, zc - 22, x0 + 44, zc + 22, 6), circ(x0 + 26, zc - 55, 3), circ(x1 - 26, zc - 55, 3), circ(x0 + 26, zc + 55, 3), circ(x1 - 26, zc + 55, 3));
    add(G(PY(ps, 70, 73, MAT.alu), ...[[x0 + 26, -55], [x1 - 26, -55], [x0 + 26, 55], [x1 - 26, 55]].map(([x, dz]) => CY(x, zc + dz, -30, 76, 2.5, MAT.steel, 8))), { n: '電池壓板', L: 4, src: '加工', spec: `${AL(3)} 152×130，接頭讓位孔；M5 不鏽鋼牙條 ×4 鎖到底板`, m: 0.22 });
  }

  // ================= 5 輪系 =================
  const pulley = (x, y, z0, z1, r, n, bore, lighten, m) => { const s = toothed(r, n, 2.6, 0.3, 0.14); s.holes.push(circ(0, 0, bore), ...(lighten ? ring(lighten, r * 0.6, r * 0.2) : [])); const dir = Math.sign(z1 - z0) || 1;
    return [at(PZ(s, z0, z1, m, 10), x, y, (z0 + z1) / 2), RZ(x, y, z0 - dir * 3, z1 + dir * 3, bore + 9, bore, MAT.steel)]; };
  const puWheel = (x, y, z0, z1, r, bore) => [RZ(x, y, z0, z1, r, r - 9, MAT.pu), RZ(x, y, z0 + 2, z1 - 2, r - 9, bore + 8, MAT.alu, ring(5, (r - 9 + bore + 8) / 2, (r - bore - 17) / 3.4)), ...bearing(x, y, z0 + 1, z0 + 9, bore + 8, bore), ...bearing(x, y, z1 - 9, z1 - 1, bore + 8, bore)];
  const shoulder = (x, y, s, z0, z1, r) => { const [u, v] = zs(s, z0, z1); return [CZ(x, y, u, v, r, MAT.steel, 16), CZ(x, y, ...zs(s, z0 - 14, z0), r * 0.8, MAT.gear, 12), at((s > 0 ? bolt(r * 1.5, r, 'z', MAT.blackOx) : bolt(r * 1.5, r, '-z', MAT.blackOx))(), x, y, s * (z1 + r / 2))]; };
  for (const s of [-1, 1]) {
    add(G(pulley(-a, 0, ...zs(s, 200, 283), R_WHEEL, 75, 22.5, 6, MAT.alu)), { n: '主動輪', L: 5, src: '加工', spec: 'HTD 8M × 75 齒同步帶輪（節圓 Ø191），6061 陽極處理，寬 83，孔 Ø45 鍵槽，減重孔 ×6', rho: 'alu', fill: 0.785 * 0.32 });
    add(G(pulley(a, 0, ...zs(s, 200, 283), R_WHEEL, 75, 22.5, 6, MAT.alu)), { n: '前惰輪', L: 5, src: '加工', spec: 'HTD 8M × 75 齒同步帶輪，同主動輪，不裝齒圈', rho: 'alu', fill: 0.785 * 0.32 });
    for (const x of roadX) {
      add(G(puWheel(x, -50, ...zs(s, 201, 279), 44, 6)), { n: '承重輪', L: 5, src: '採購', spec: 'PU 包膠輪 Ø88×78（琥珀色聚氨酯、鋁輪芯），內裝 6001 軸承 ×2，孔 Ø12', m: 0.42 });
      add(G(shoulder(x, -50, s, 184, 300, 6)), { n: '承重輪軸', L: 5, src: '採購', spec: 'M12 肩螺栓（軸肩 Ø12×116，螺紋 M10），鎖在側板吊耳，外端穿過裙板', m: 0.12 });
    }
    for (const x of retX) {
      add(G(puWheel(x, 70, ...zs(s, 205, 275), 24, 5)), { n: '托帶輪', L: 5, src: '採購', spec: 'PU 包膠輪 Ø48×70，孔 Ø10；側板長孔上下調整以張緊履帶', m: 0.16 });
      add(G(shoulder(x, 70, s, 184, 286, 5)), { n: '托帶輪軸', L: 5, src: '採購', spec: 'M10 肩螺栓（軸肩 Ø10×102，螺紋 M8）', m: 0.08 });
    }
    const rs = rrect(-12.5, 56, 12.5, 72, 2); rs.holes.push(hole(-10.5, 58, 10.5, 70, 1));
    const rail = PX(rs, -(a - 10), a - 10, MAT.alu); rail.position.z = s * 298.5;
    add(rail, { n: '裙板梁', L: 5, src: '採購', spec: `6063 鋁方管 25×16×2，長 ${2 * a - 20}`, m: (2 * a - 20) * 148 * RHO.alu });
    const hw = (a - 100) / 3 - 6;
    for (const x of roadX) { const sk = rrect(x - hw, -100, x + hw, 56, 10); sk.holes.push(circ(x, -50, 6.2), circ(x - hw + 14, 44, 2.7), circ(x + hw - 14, 44, 2.7), hole(x - hw + 16, -30, x + hw - 16, 24, 10));
      add(PZ(sk, ...zs(s, 286, 290), MAT.aluDark), { n: '裙板', L: 5, src: '加工', spec: `${AL(4)} 陽極處理，${Math.round(2 * hw)}×156，承重輪軸外端支撐孔 Ø12、減重窗，M5×2 鎖裙板梁`, rho: 'alu', fill: 0.6 }); }
  }

  // ================= 6／7 履帶 =================
  function makeBelt(L, rA, rB, width, name, layer, parent, pos) {
    const g = new THREE.Group();
    const sh = new THREE.Shape(loopPts(L, rA + BAND, rB + BAND)); sh.holes.push(new THREE.Path(loopPts(L, rA, rB).reverse()));
    g.add(mesh(ext(sh, width), MAT.rubber));
    const path = beltPath(L, rA + BAND + CLEAT / 2, rB + BAND + CLEAT / 2), n = Math.round(path.len / 32), padG = new THREE.BoxGeometry(13, CLEAT, width), dm = new THREE.Object3D();
    const place = (i, off) => { const [x, y, ang] = path.at(off + i / n * path.len); dm.position.set(x, y, 0); dm.rotation.z = ang; dm.updateMatrix(); return dm.matrix; };
    let belt;
    if (opts.bake) { g.add(mesh(mergeGeometries(Array.from({ length: n }, (_, i) => padG.clone().applyMatrix4(place(i, 0)))), MAT.rubber)); belt = { off: 0, set() { } }; }
    else {
      const pads = new THREE.InstancedMesh(padG, MAT.rubber, n); pads.castShadow = true; pads.frustumCulled = false; g.add(pads);
      belt = { off: 0, set(off) { this.off = off; for (let i = 0; i < n; i++) pads.setMatrixAt(i, place(i, off)); pads.instanceMatrix.needsUpdate = true; } }; belt.set(0);
    }
    const teeth = Math.round(beltPath(L, R_PITCH, rB === R_TIPWHEEL ? R_TIP_PITCH : R_PITCH).len / 8);
    g.position.set(...pos); g.name = `${name} ${belts.filter(b => b.name === name).length + 1}`; belt.name = name;
    // 群組原點保持在後（根）輪心，不移到外框中心，動畫時較單純
    const size = new THREE.Vector3(L + rA + rB + 2 * (BAND + CLEAT), 2 * (rA + BAND + CLEAT), width);
    parent.add(g);
    parts.push({ obj: g, parent, size, center: new THREE.Vector3(L / 2, 0, 0), n: name, L: layer, src: '採購', spec: `HTD 8M 同步帶，寬 ${width}、約 ${teeth} 齒（周長 ${teeth * 8} mm，需確認標準長度），背面硫化 7.5 mm 黑色橡膠防滑齒`, m: teeth * 8 * width * (BAND + 5) * RHO.rubber * 1.25 });
    belts.push(belt); return belt;
  }
  const mainBelts = [-1, 1].map(s => makeBelt(2 * a, R_WHEEL, R_WHEEL, 100, '主履帶', 6, mm, [-a, 0, s * 240]));

  const flippers = {};
  for (const [key, front, s] of [['FL', 1, -1], ['FR', 1, 1], ['RL', 0, -1], ['RR', 0, 1]]) {
    const piv = new THREE.Group(); piv.position.set(front ? a : -a, 0, s * 350); if (!front) piv.rotation.y = Math.PI; piv.name = 'Flipper ' + key;
    mm.add(piv);
    const o = front ? s : -s; // 樞軸座標裡的外側方向
    add(G(pulley(0, 0, -28, 28, R_WHEEL, 75, 22.5, 6, MAT.alu)), { n: '臂根帶輪', L: 7, src: '加工', spec: 'HTD 8M × 75 齒同步帶輪，寬 56，孔 Ø45 鍵槽；與主輪同外徑，隨空心輪軸轉動', rho: 'alu', fill: 0.785 * 0.3 }, piv);
    add(G(pulley(F, 0, -28, 28, R_TIPWHEEL, 44, 16, 5, MAT.alu), bearing(F, 0, -27, -18, 16, 7.5), bearing(F, 0, 18, 27, 16, 7.5)), { n: '臂尖帶輪', L: 7, src: '加工', spec: 'HTD 8M × 44 齒同步帶輪（節圓 Ø112），寬 56，內裝 6002-2RS 軸承 ×2', rho: 'alu', fill: 0.785 * 0.45 }, piv);
    const ps = new THREE.Shape(loopPts(F, 78, 45, 80));
    ps.holes.push(new THREE.Path(loopPts(F * 0.34, 20, 16, 40).map(p => new THREE.Vector2(p.x + F * 0.36, p.y)).reverse()), circ(0, 0, 25), circ(F, 0, 6.2), ...ring(4, 52, 9, Math.PI / 4).filter((_, i) => i !== 0 && i !== 3));
    add(PZ(ps, ...zs(o, 37, 45), MAT.aluDark), { n: '臂側板', L: 7, src: '加工', spec: `7075-T6 鋁板 t8，水刀切割後陽極處理；軸孔 Ø50（鎖緊套）、臂尖軸孔 Ø12、臂長 ${F}，減重長孔`, m: (F * 110 + 9000) * 8 * RHO.alu }, piv);
    add(G(shoulder(F, 0, o, -30, 45, 7.5)), { n: '臂尖輪軸', L: 7, src: '採購', spec: 'M12 肩螺栓（軸肩 Ø15×75），由臂側板懸臂支撐', m: 0.1 }, piv);
    add(G(RZ(0, 0, ...zs(o, 37, 45), 25, 12.5, MAT.blackOx), RZ(0, 0, ...zs(o, 45, 61), 25, 12.5, MAT.blackOx), ...Array.from({ length: 8 }, (_, i) => at((o > 0 ? cap4z : cap4nz)(), 18.7 * Math.cos(i * Math.PI / 4), 18.7 * Math.sin(i * Math.PI / 4), o * 62))), { n: '臂軸鎖緊套', L: 7, src: '採購', spec: '免鍵鎖緊套 Ø25×Ø50（Z2 型，M6×8 鎖緊螺栓），傳遞扭矩依型錄確認 ≥ 270 N·m', m: 0.2 }, piv);
    add(G(CZ(F, 0, ...zs(o, 51, 57), 14, MAT.steel), at((o > 0 ? cap5.z : cap5.nz)(MAT.blackOx), F, 0, o * 58.5)), { n: '臂尖端蓋', L: 7, src: '加工', spec: '不鏽鋼車削端蓋 Ø28×6，M5 沉頭', m: 0.04 }, piv);
    const belt = makeBelt(F, R_WHEEL, R_TIPWHEEL, 70, '臂履帶', 7, piv, [0, 0, 0]);
    flippers[key] = { piv, front, belt, set(ang) { piv.rotation.z = ang; } };
  }

  // ================= 8 電控（裝在甲板底板上、上蓋內） =================
  const Y0 = 125, anchors = {};
  const E = (obj, n, spec, m, src = '採購') => add(obj, { n, L: 8, src, spec, m });
  { // NVIDIA Jetson Orin Nano 開發套件：載板 100×79，模組加散熱風扇，連接埠在後緣
    const x0 = 60 * k, x1 = x0 + 100, y = Y0 + 6, pcb = rrect(x0, -39.5, x1, 39.5, 3); pcb.holes.push(...[[x0 + 4, -35.5], [x1 - 4, -35.5], [x0 + 4, 35.5], [x1 - 4, 35.5]].map(([x, z]) => circ(x, z, 1.4)));
    const port = (xc, w, h, d, m = MAT.port) => B(x0 + xc - w / 2, x0 + xc + w / 2, y + 1.6, y + 1.6 + h, -41.5, -41.5 + d, m); // 連接埠沿 100 mm 長邊
    const fan = Array.from({ length: 7 }, (_, i) => { const g = new THREE.Group(); g.add(B(-1, 1, y + 13, y + 21.2, 7, 16, MAT.blackOx)); g.position.set(x0 + 50, 0, 0); g.rotation.y = i * Math.PI * 2 / 7 + 0.3; return g; });
    E(G(PY(pcb, y, y + 1.6, MAT.pcbBlack), ...[[x0 + 4, -35.5], [x1 - 4, -35.5], [x0 + 4, 35.5], [x1 - 4, 35.5]].map(([x, z]) => CY(x, z, Y0, y, 2.6, MAT.brass, 6)),
      B(x0 + 15, x0 + 85, y + 1.6, y + 5, -22.5, 22.5, MAT.pcb), B(x0 + 19, x0 + 81, y + 5, y + 8, -20, 20, MAT.motor), ...fins(x0 + 19, x0 + 81, y + 8, y + 19, -20, 20, 12, 'z', MAT.motor),
      CY(x0 + 50, 0, y + 12, y + 21, 17, MAT.chip, 24), CY(x0 + 50, 0, y + 21, y + 21.6, 7, MAT.white, 16), fan,
      port(8, 9, 11, 14, MAT.chip), port(22, 17, 6, 12), port(36, 9.5, 3.4, 8), port(50, 14, 15.5, 18), port(66, 14, 15.5, 18), port(86, 16, 13.5, 21),
      B(x0 + 24.5, x0 + 76, y + 1.6, y + 10, 31.5, 37, MAT.chip), ...Array.from({ length: 20 }, (_, i) => B(x0 + 26 + i * 2.54 - 0.3, x0 + 26 + i * 2.54 + 0.3, y + 10, y + 12.5, 32.5, 36, MAT.gold)),
      B(x1 - 8, x1 - 4.5, y + 1.6, y + 6.5, -30, -8, MAT.white), B(x1 - 8, x1 - 4.5, y + 1.6, y + 6.5, 5, 27, MAT.white), B(x0 + 5, x0 + 9, y + 1.6, y + 4, 26, 31, MAT.ledG)),
      '主控電腦', 'NVIDIA Jetson Orin Nano 開發套件（8 GB）：載板 100×79×21，USB 3.2 Type-A ×4、GbE、DisplayPort、USB-C、40 針排針、CSI ×2，DC 9–19 V（由 12 V 供電），M2.5 銅柱 ×4', 0.18);
    anchors.jet = { dc: [x0 + 8, y + 7, -43], eth: [x0 + 86, y + 8, -43], usb1: [x0 + 50, y + 13, -43], usb2: [x0 + 66, y + 13, -43], usbc: [x0 + 36, y + 3.5, -43], hdr: [x0 + 50, y + 12.5, 34] };
  }
  const driver = (cx, cz, name) => { const x0 = cx - 60, x1 = cx + 60, z0 = cz - 40, z1 = cz + 40;
    E(G(B(x0, x1, Y0, Y0 + 3, z0 - 8, z1 + 8, MAT.alu), B(x0, x1, Y0 + 3, Y0 + 24, z0, z1, MAT.aluDark), ...fins(x0, x1, Y0 + 24, Y0 + 35, z0 + 2, z1 - 2, 13, 'z', MAT.aluDark), B(x0 - 9, x0, Y0 + 5, Y0 + 21, z0 + 6, z0 + 50, MAT.greenTerm), ...Array.from({ length: 5 }, (_, i) => CX(Y0 + 16, z0 + 11 + i * 8.6, x0 - 9.6, x0 - 9, 2.2, MAT.steel, 8)),
      B(x1, x1 + 8, Y0 + 5, Y0 + 19, z0 + 6, z0 + 26, MAT.port), B(x1, x1 + 8, Y0 + 5, Y0 + 19, z0 + 30, z0 + 50, MAT.port), B(x1, x1 + 7, Y0 + 6, Y0 + 14, z0 + 56, z0 + 74, MAT.greenTerm), B(x1, x1 + 1, Y0 + 17, Y0 + 20, z0 + 60, z0 + 64, MAT.ledG), B(x0 + 30, x1 - 30, Y0 + 10, Y0 + 20, z1, z1 + 0.5, MAT.white),
      ...[[x0 + 8, z0 - 4], [x1 - 8, z0 - 4], [x0 + 8, z1 + 4], [x1 - 8, z1 + 4]].map(([x, z]) => at(cap4z().rotateX(-Math.PI / 2), x, Y0 + 5, z))),
      name, '48 V 無刷伺服驅動器，連續 20 A，鋁擠散熱殼 120×80×35；動力為插拔式端子（+、−、U、V、W），CAN ×2（RJ45 串接）、編碼器與 STO 安全輸入', 0.45);
    return { pwr: [x0 - 11, Y0 + 13, z0 + 15], mot: [x0 - 11, Y0 + 13, z0 + 40], can: [x1 + 9, Y0 + 12, z0 + 16], can2: [x1 + 9, Y0 + 12, z0 + 40], sto: [x1 + 8, Y0 + 10, z0 + 65] }; };
  anchors.drv = { L: driver(-200 * k, -190, '行走驅動器'), R: driver(-200 * k, 190, '行走驅動器') }; anchors.arm = { L: driver(5, -190, '臂驅動器'), R: driver(5, 190, '臂驅動器') };
  { const cx = XR + 220, cz = -10;
    E(G(B(cx - 30, cx + 30, Y0, Y0 + 4, cz - 34, cz + 34, MAT.steel), CY(cx, cz, Y0 + 4, Y0 + 46, 27, MAT.port), CY(cx, cz, Y0 + 46, Y0 + 62, 28, MAT.chip), ...[-15, 15].map(dz => [CY(cx, cz + dz, Y0 + 62, Y0 + 72, 4, MAT.copper, 12), CY(cx, cz + dz, Y0 + 64, Y0 + 69, 7.5, MAT.copper, 6)]), B(cx + 24, cx + 34, Y0 + 30, Y0 + 44, cz - 8, cz + 8, MAT.chip), B(cx + 34, cx + 40, Y0 + 35, Y0 + 39, cz - 6, cz - 3, MAT.brass), B(cx + 34, cx + 40, Y0 + 35, Y0 + 39, cz + 3, cz + 6, MAT.brass), B(cx - 12, cx + 12, Y0 + 18, Y0 + 34, cz + 27, cz + 27.6, MAT.white)),
      '主接觸器', '直流接觸器 48 V／100 A（單極常開、M8 銅螺柱 ×2），24 V 線圈由安全繼電器控制', 0.5);
    anchors.ctA = [cx, Y0 + 72, cz + 15]; anchors.ctB = [cx, Y0 + 72, cz - 15]; anchors.coil = [cx + 40, Y0 + 37, cz];
    const fx = XR + 230, fz = 60;
    E(G(B(fx - 40, fx + 40, Y0, Y0 + 10, fz - 20, fz + 20, MAT.chip), ...[-28, 28].map(dx => [CY(fx + dx, fz, Y0 + 10, Y0 + 24, 4, MAT.brass, 12), CY(fx + dx, fz, Y0 + 14, Y0 + 19, 7, MAT.brass, 6)]), B(fx - 34, fx + 34, Y0 + 10, Y0 + 12, fz - 9, fz + 9, MAT.brass), B(fx - 18, fx + 18, Y0 + 12, Y0 + 20, fz - 10, fz + 10, MAT.white), B(fx - 9, fx + 9, Y0 + 20, Y0 + 20.5, fz - 5, fz + 5, MAT.red), B(fx - 40, fx + 40, Y0 + 10, Y0 + 30, fz - 20, fz + 20, MAT.clear)),
      '主保險絲座', 'ANL 保險絲 60 A，絕緣座附透明護蓋，M8 黃銅螺柱 ×2', 0.15);
    anchors.fuseIn = [fx + 28, Y0 + 22, fz]; anchors.fuseOut = [fx - 28, Y0 + 22, fz];
    const px = XR + 295, pz = -5;
    E(G(B(px - 25, px + 25, Y0, Y0 + 1.6, pz - 20, pz + 20, MAT.pcb), B(px - 22, px + 6, Y0 + 1.6, Y0 + 16, pz - 14, pz + 14, MAT.gold), ...fins(px - 22, px + 6, Y0 + 16, Y0 + 19, pz - 14, pz + 14, 6, 'x', MAT.gold), B(px + 9, px + 23, Y0 + 1.6, Y0 + 18, pz - 12, pz + 4, MAT.blueCap), B(px + 9, px + 23, Y0 + 1.6, Y0 + 11, pz + 7, pz + 18, MAT.greenTerm)),
      '預充電模組', '預充電阻 47 Ω／50 W（金色鋁殼）加 24 V 延時繼電器，並聯在主接觸器兩端', 0.15);
    const rx0 = -65, rz0 = 50; // 安全繼電器立在 35 mm DIN 軌上
    E(G(B(rx0 - 10, rx0 + 110, Y0, Y0 + 2, rz0 - 6, rz0 + 28.5, MAT.steel), B(rx0, rx0 + 100, Y0 + 2, Y0 + 100, rz0, rz0 + 22.5, MAT.yellow), B(rx0 + 12, rx0 + 88, Y0 + 100, Y0 + 115, rz0, rz0 + 22.5, MAT.yellow), ...[0, 88].map(dx => B(rx0 + dx, rx0 + dx + 12, Y0 + 86, Y0 + 100, rz0 + 1, rz0 + 21.5, MAT.grey)), ...[14, 30, 46].map(dx => B(rx0 + dx, rx0 + dx + 5, Y0 + 115, Y0 + 115.6, rz0 + 9, rz0 + 14, MAT.ledG)), B(rx0 + 60, rx0 + 82, Y0 + 115, Y0 + 115.4, rz0 + 4, rz0 + 18, MAT.white)),
      '安全繼電器', '雙通道急停安全繼電器（Cat.3／PL d，22.5 mm 寬 DIN 軌式黃色外殼），手動復歸；輸出切主接觸器線圈與驅動器 STO', 0.25);
    anchors.relayIn = [rx0 + 6, Y0 + 100, rz0 + 11]; anchors.relayOut = [rx0 + 94, Y0 + 100, rz0 + 11];
    const dx0 = 60 * k + 30, dx1 = dx0 + 120;
    E(G(B(dx0 - 10, dx1 + 10, Y0, Y0 + 3, 150, 250, MAT.alu), B(dx0, dx1, Y0 + 3, Y0 + 28, 152, 248, MAT.motor), ...fins(dx0, dx1, Y0 + 28, Y0 + 40, 154, 246, 14, 'z', MAT.motor), B(dx0 - 8, dx0, Y0 + 6, Y0 + 20, 165, 235, MAT.chip), ...[175, 192, 209, 226].map(z => CX(Y0 + 15, z, dx0 - 9, dx0 - 8, 3, MAT.steel, 8)), B(dx0 + 25, dx1 - 25, Y0 + 12, Y0 + 24, 151.4, 152, MAT.white)),
      '24 V DC-DC 轉換器', '隔離式降壓 48 V → 24 V／150 W，黑色鋁散熱殼 120×96×37，螺絲端子（輸入 ±、輸出 ±）；供安全繼電器、接觸器線圈、煞車與驅動器邏輯電源', 0.55);
    const ex0 = a - 85, ex1 = a - 5;
    E(G(B(ex0 - 8, ex1 + 8, Y0, Y0 + 3, -30, 30, MAT.alu), B(ex0, ex1, Y0 + 3, Y0 + 22, -28, 28, MAT.aluDark), ...fins(ex0, ex1, Y0 + 22, Y0 + 30, -26, 26, 9, 'z', MAT.aluDark), B(ex0 - 7, ex0, Y0 + 5, Y0 + 17, -22, 22, MAT.greenTerm), ...[-15, -5, 5, 15].map(z => CX(Y0 + 12, z, ex0 - 7.6, ex0 - 7, 2.2, MAT.steel, 8)), B(ex0 + 15, ex1 - 15, Y0 + 9, Y0 + 18, 28, 28.5, MAT.white)),
      '12 V DC-DC 轉換器', '隔離式降壓 48 V → 12 V／100 W，鋁散熱殼 80×56×27，插拔式端子；供 Jetson、光達、無線模組與燈條', 0.3);
    anchors.dc12In = [ex0 - 9, Y0 + 12, -12]; anchors.dc12Out = [ex0 - 9, Y0 + 12, 12];
    anchors.dcIn = [dx0 - 10, Y0 + 15, 183]; anchors.dcOut = [dx0 - 10, Y0 + 15, 218];
    const fuseCols = [MAT.red, MAT.blueCap, MAT.yellow, MAT.red, MAT.greenTerm, MAT.blueCap];
    E(G(B(dx0, dx1, Y0, Y0 + 12, -250, -150, MAT.chip), ...fuseCols.map((m, i) => B(dx0 + 12 + i * 17, dx0 + 22 + i * 17, Y0 + 12, Y0 + 24, -215, -196, m)), ...fuseCols.map((_, i) => CY(dx0 + 17 + i * 17, -232, Y0 + 12, Y0 + 17, 3, MAT.brass, 8)), CY(dx0 + 12, -165, Y0 + 12, Y0 + 24, 4, MAT.brass, 12), CY(dx1 - 12, -165, Y0 + 12, Y0 + 24, 4, MAT.brass, 12), B(dx0 + 10, dx1 - 10, Y0 + 12, Y0 + 14, -178, -170, MAT.copper), B(dx0, dx1, Y0 + 12, Y0 + 28, -250, -150, MAT.clear)),
      '配電保險絲盒', '6 路刀片式保險絲盒附正負匯流排（M6 螺柱）與透明護蓋；F1–F4 25 A 到 4 台驅動器，F5 7.5 A 到 24 V 轉換器，F6 5 A 到 12 V 轉換器', 0.3);
    anchors.busP = [dx0 + 12, Y0 + 25, -165]; anchors.busN = [dx1 - 12, Y0 + 25, -165]; anchors.busOut = i => [dx0 + 17 + i * 17, Y0 + 18, -232];
    E(G(B(-15, 25, Y0, Y0 + 3, -24, 24, MAT.alu), B(-12, 22, Y0 + 3, Y0 + 20, -17, 17, MAT.imu), CX(Y0 + 11, 0, 22, 30, 5, MAT.blackOx, 12), B(-4, 14, Y0 + 20, Y0 + 20.4, -8, 8, MAT.white)), '慣性量測單元', '9 軸 IMU（橘色鋁殼 34×34×17），輸出俯仰與側傾 ≥ 100 Hz，USB／RS-232', 0.05);
    anchors.imu = [31, Y0 + 11, 0];
    const wx = XR + 130, wz = -235;
    E(G(B(wx - 40, wx + 40, Y0, Y0 + 25, wz - 35, wz + 35, MAT.grey), ...[-15, 15].map(d2 => [CX(Y0 + 15, wz + d2, wx - 52, wx - 40, 3.2, MAT.gold, 6)]), B(wx + 40, wx + 44, Y0 + 5, Y0 + 18, wz - 22, wz - 6, MAT.port), B(wx + 40, wx + 43, Y0 + 6, Y0 + 14, wz + 8, wz + 22, MAT.greenTerm), ...[0, 8, 16].map(d2 => B(wx - 10 + d2, wx - 6 + d2, Y0 + 25, Y0 + 25.4, wz + 20, wz + 24, MAT.ledG))),
      '無線模組', '2.4／5 GHz 工業無線橋接器（鋁殼 80×70×25），RP-SMA ×2、RJ45、12 V 端子', 0.2);
    anchors.wifi = { sma: [wx - 53, Y0 + 15, wz - 15], eth: [wx + 45, Y0 + 12, wz - 14], pwr: [wx + 44, Y0 + 10, wz + 15] };
  }

  // ================= 9 外殼 =================
  const shellBox = (x0, x1, zHalf, m, caps, win) => { // 折彎罩：頂板加兩側板，可選前後端板
    const ms = [B(x0, x1, 247, 250, -zHalf, zHalf, m), B(x0, x1, 125, 247, zHalf - 3, zHalf, m), B(x0, x1, 125, 247, -zHalf, -zHalf + 3, m)];
    if (caps) { const s = rrect(-zHalf + 3, 125, zHalf - 3, 247, 1); if (win) s.holes.push(win); ms.push(caps > 0 ? PX(s, x1 - 3, x1, m) : PX(s, x0, x0 + 3, m)); }
    return ms;
  };
  const cover = G(shellBox(-a - 80, a + 60, 300, MAT.orange, 0), ...[-1, 1].flatMap(s => Array.from({ length: 5 }, (_, i) => B(-a - 60 + i * 14, -a - 54 + i * 14, 150, 215, s * 300, s * 300.8, MAT.shell))));
  const lx = -20 * k - cover.position.x, ly = 186 - cover.position.y;
  for (const s of [-1, 1]) { // 側面字樣（Blender 端依空物件位置另放文字）
    const e = new THREE.Object3D(); e.name = 'Lettering ' + (s < 0 ? 'L' : 'R'); e.position.set(lx, ly, s * 301); if (s < 0) e.rotation.y = Math.PI; cover.add(e);
    if (typeof document === 'undefined') continue;
    const c = document.createElement('canvas'); c.width = 1024; c.height = 160; const x = c.getContext('2d');
    x.fillStyle = '#26272a'; x.font = 'italic 800 132px "Arial Narrow", Arial, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('KY ROVER-01', 512, 86);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    const p = new THREE.Mesh(new THREE.PlaneGeometry(430 * k + 60, (430 * k + 60) * 0.156), new THREE.MeshBasicMaterial({ map: t, transparent: true }));
    p.position.set(lx, ly, s * 301); if (s < 0) p.rotation.y = Math.PI; cover.add(p);
  }
  add(cover, { n: '上蓋', L: 9, src: '加工', spec: `5052 鋁板 t2 折彎成 ㄇ 形，${2 * a + 140}×600×125，橘色粉體烤漆，後段兩側散熱百葉，側面字樣`, m: (2 * a + 140) * 850 * 2 * RHO.alu });
  add(G(shellBox(a + 60, XF, 295, MAT.shell, 1, hole(-122, 138, 122, 198, 8))), { n: '前鼻罩', L: 9, src: '加工', spec: '5052 鋁板 t2 折彎焊接，100×590×125，深灰粉體烤漆，相機開窗 244×60', m: 0.9 });
  add(G(shellBox(XR, -a - 80, 295, MAT.shell, -1)), { n: '尾罩', L: 9, src: '加工', spec: '5052 鋁板 t2 折彎焊接，70×590×125，深灰粉體烤漆', m: 0.75 });

  // ================= 10 感測與配件 =================
  const xe = -a - 30, xl = a - 120, xan = -a - 105.5;
  add(G(at(mesh(ext(rrect(-43, -43, 43, 43, 6), 30).rotateX(Math.PI / 2), MAT.yellow), xe, 265, 190), CY(xe, 190, 280, 286, 24, MAT.blackOx), CY(xe, 190, 286, 292, 14, MAT.red), at(mesh(new THREE.SphereGeometry(40, 24, 10, 0, Math.PI * 2, 0, Math.PI * 0.32), MAT.red), xe, 263, 190), B(xe - 30, xe + 30, 280, 280.4, 150, 162, MAT.white), CY(xe - 30, 222, 280, 286, 7, MAT.greenTerm, 16), CY(xe - 30, 222, 280, 282, 9, MAT.steel, 16)),
    { n: '急停開關', L: 10, src: '採購', spec: 'Ø40 紅色蘑菇頭急停附黃色按鈕盒 86×86×30，雙常閉接點、旋轉釋放；盒上另有綠色復歸按鈕（常開），都接到安全繼電器', m: 0.25 });
  for (const z of [-140, 120]) { const hx0 = -200 * k, hx1 = 40 * k, r = 18;
    add(G(tube([[hx0, 252, z], [hx0, 315 - r, z], [hx0 + r * 0.3, 315 - r * 0.3, z], [hx0 + r, 315, z], [hx1 - r, 315, z], [hx1 - r * 0.3, 315 - r * 0.3, z], [hx1, 315 - r, z], [hx1, 252, z]], 11, MAT.steel, 12), ...[hx0, hx1].map(x => [CY(x, z, 250, 256, 20, MAT.steel, 20), at(cap5.y(MAT.blackOx), x - 14, 258, z), at(cap5.y(MAT.blackOx), x + 14, 258, z)]), at(mesh(cyl(12.5, (hx1 - hx0) * 0.5, 'x', 16), MAT.rubber), (hx0 + hx1) / 2, 315, z)),
      { n: '把手', L: 10, src: '採購', spec: `Ø22 不鏽鋼彎管把手，孔距 ${Math.round(240 * k)}、高 65，中段橡膠握套，法蘭 M5×2 鎖穿上蓋到甲板底板`, m: 0.5 }); }
  { const hs = rrect(-340 * k, 40, -140 * k, 180, 8); add(G(PY(hs, 250, 253, MAT.aluDark), ...[[-340 * k + 12, 52], [-140 * k - 12, 52], [-340 * k + 12, 168], [-140 * k - 12, 168]].map(([x, z]) => CY(x, z, 253, 256, 5, MAT.steel, 12)), B(-240 * k - 22, -240 * k + 22, 253, 258, 104, 116, MAT.blackOx)), { n: '檢修蓋', L: 10, src: '加工', spec: `5052 鋁板 t3 陽極處理，${Math.round(200 * k)}×140，四角 1/4 轉快拆扣、拉手`, m: 0.2 }); }
  { const ps = rrect(xl - 75, -75, xl + 75, 75, 10); ps.holes.push(circ(xl, 0, 12), ...[[-55, -55], [55, -55], [-55, 55], [55, 55]].map(([dx, dz]) => circ(xl + dx, dz, 3))); add(PY(ps, 250, 258, MAT.aluDark), { n: '雷達座板', L: 10, src: '加工', spec: `${AL(8)} 陽極處理 150×150，中央過線孔 Ø24，依光達底孔鑽孔`, rho: 'alu' }); }
  add(G(CY(xl, 0, 258, 276, 51.7, MAT.alu), CY(xl, 0, 276, 314, 50.5, MAT.glass), CY(xl, 0, 314, 330, 51.7, MAT.alu), CY(xl, 0, 330, 330.5, 30, MAT.white), CX(266, 0, xl - 62, xl - 51, 7, MAT.blackOx, 12)),
    { n: '3D 光達', L: 10, src: '採購', spec: '16 線 360° 光達（例：Velodyne VLP-16 外形，Ø103×72，約 0.83 kg），量邊緣距離、高度與樓梯斜率；乙太網路加 12 V', m: 0.85 });
  add(G(CY(xan, -250, 250, 256, 15, MAT.steel, 6), CY(xan, -250, 256, 280, 8, MAT.brass, 12), CY(xan, -250, 280, 330, 6.5, MAT.rubber, 12), CY(xan, -250, 330, 550, 4, MAT.rubber, 10)), { n: '天線', L: 10, src: '採購', spec: '2.4／5 GHz 全向鞭狀天線，長 270，N 型穿板接頭座', m: 0.12 });
  { const fr = rrect(-130, 105, 130, 205, 10); fr.holes.push(hole(-115, 117, 115, 193, 6)); const cy = 162;
    add(G(PX(fr, XF, XF + 10, MAT.blackOx), B(XF + 4, XF + 6, 117, 193, -115, 115, MAT.clear), at(mesh(ext(rrect(-87.5, -15, 87.5, 15, 13), 33).rotateY(Math.PI / 2), MAT.aluDark), XF - 22, cy, 0), ...[-60, 60].flatMap(z => [CX(cy, z, XF - 6, XF - 2, 13, MAT.blackOx, 20), CX(cy, z, XF - 3, XF - 1, 8.5, MAT.lens, 20)]), B(XF - 40, XF - 5, 125, cy - 15, -20, 20, MAT.alu), CX(cy, -84, XF - 46, XF - 38, 4, MAT.blackOx, 8)),
      { n: '雙目深度相機', L: 10, src: '採購', spec: '雙目 RGB-D 相機（例：Stereolabs ZED 2 外形，175×30×33，基線 120 mm，USB-C），裝在前鼻罩視窗後的支架上，前方加壓克力護窗框', m: 0.35 }); }
  anchors.cam = [XF - 46, 162, -84];
  for (const s of [-1, 1]) add(G(B(XF, XF + 6, 67, 83, ...zs(s, 91, 170), MAT.alu), B(XF + 6, XF + 7, 69, 81, ...zs(s, 93, 168), MAT.led)), { n: 'LED 燈條', L: 10, src: '採購', spec: '12 V LED 燈條 79×16，鋁殼加乳白擴散罩，IP67', m: 0.05 });

  // ================= 11 線束（沿甲板底板走線，經走線孔下到車腹） =================
  const HY = Y0 + 9, W = (n, spec, kgm, ...tubes) => { const len = Math.round(tubes[0].userData.len); add(G(tubes), { n, L: 11, src: '加工', spec: `${spec}，長約 ${len} mm`, m: len / 1000 * kgm }); };
  const lane = (A, Bp, z, y = HY) => [A, [A[0], y + 6, A[2]], [A[0], y, z], [Bp[0], y, z], [Bp[0], y + 6, Bp[2]], Bp]; // 先到走線道 z，再沿 x
  const pair = (pts, r, m1, m2, dz = 1) => [tube(pts.map(p => [p[0], p[1], p[2] - r * dz]), r, m1), tube(pts.map(p => [p[0], p[1], p[2] + r * dz]), r, m2)];
  const viaSlot = ([sx, sz], from, y = HY) => [from, [sx, Math.min(110, from[1] + 30), sz], [sx, 128, sz], [sx, y, sz]];
  for (const s of [-1, 1]) { // 電池 → 保險絲（正）、匯流排（負）
    const bt = [-a + 300, 92, s * 110], sl = [-a + 330, s * 110];
    W('電池正極線', '8 AWG 紅色矽膠線，XT90 母頭對 M8 圓形端子', 0.095, tube([...viaSlot(sl, [bt[0], bt[1], bt[2] - 5]), [XR + 335, HY, s * 98], [XR + 335, HY, 66], anchors.fuseIn], 3.4, MAT.wRed));
    W('電池負極線', '8 AWG 黑色矽膠線，XT90 母頭對 M6 圓形端子', 0.095, tube([...viaSlot(sl, [bt[0], bt[1], bt[2] + 5]), [-a + 345, HY, s * 122], [60 * k - 14, HY, s * 122], [60 * k - 14, HY, -128], [anchors.busN[0], HY, -128], anchors.busN], 3.4, MAT.wBlack));
  }
  W('保險絲至接觸器線', '8 AWG 紅色矽膠線，M8 圓形端子 ×2', 0.095, tube([anchors.fuseOut, [anchors.fuseOut[0] - 14, Y0 + 40, 45], [anchors.ctA[0], Y0 + 86, 20], anchors.ctA], 3.4, MAT.wRed));
  W('主正極匯流線', '8 AWG 紅色矽膠線，M8 對 M6 圓形端子', 0.095, tube([anchors.ctB, [anchors.ctB[0], Y0 + 86, -40], [XR + 250, HY, -112], [anchors.busP[0] - 20, HY, -112], [anchors.busP[0], HY + 8, -140], anchors.busP], 3.4, MAT.wRed));
  [['L', anchors.drv.L, 0], ['R', anchors.drv.R, 1], ['L', anchors.arm.L, 2], ['R', anchors.arm.R, 3]].forEach(([side, d, i]) =>
    W('驅動器電源線', '12 AWG 紅黑雙線，叉形端子對插拔端子', 0.07, ...pair(lane(anchors.busOut(i), d.pwr, side === 'L' ? -138 + i * 3 : 100 + i * 4), 2.1, MAT.wRed, MAT.wBlack)));
  for (const [s, d] of [[-1, anchors.drv.L], [1, anchors.drv.R]]) { const sl = [-a + 200, s * 135], end = [-a + 205, 86, s * 110];
    W('行走馬達動力線', '4 芯 14 AWG 橘色隔離伺服動力線（U、V、W、PE），圓形接頭', 0.16, tube([d.mot, [d.mot[0] - 12, HY, d.mot[2]], [d.mot[0] - 14, HY, s * 137], [sl[0], HY, sl[1]], [sl[0], 118, sl[1]], [sl[0] + 4, 96, s * 124], [end[0], end[1], end[2] - 12]], 4.2, MAT.wOrange));
    W('行走馬達訊號線', '編碼器加煞車 8 芯灰色隔離線，圓形接頭', 0.06, tube([d.sto, [d.sto[0] + 12, HY, d.sto[2]], [d.sto[0] + 14, HY, s * 139], [sl[0] + 8, HY, sl[1] + s * 3], [sl[0] + 8, 118, sl[1] + s * 3], [sl[0] + 6, 96, s * 126], [end[0], end[1] - 2, end[2] + 12]], 2.6, MAT.wGrey));
  }
  for (const [d, xa, dd, sl] of [[anchors.arm.L, -a, 1, slotsXZ[4]], [anchors.arm.R, a, -1, slotsXZ[5]]]) { const mEnd = [xa + dd * 197, 118, -20], s = Math.sign(d.mot[2]);
    W('臂馬達動力線', '4 芯 14 AWG 橘色隔離伺服動力線，圓形接頭', 0.16, tube([d.mot, [d.mot[0] - 14, HY, d.mot[2]], [d.mot[0] - 16, HY, s * 136], [sl[0], HY, s * 136], [sl[0], HY, sl[1]], [sl[0], 120, sl[1]], mEnd], 4.2, MAT.wOrange));
    W('臂編碼器線', '6 芯灰色隔離線（馬達編碼器與臂角編碼器）', 0.05, tube([d.sto, [d.sto[0] + 12, HY, d.sto[2]], [d.sto[0] + 14, HY, s * 142], [sl[0] + 8, HY, s * 142], [sl[0] + 8, HY, sl[1] + 6], [sl[0] + 8, 118, sl[1] + 6], [xa + dd * 40, 70, -70], [xa, 46, -86]], 2.4, MAT.wGrey));
  }
  { const j = anchors.jet, dl = anchors.drv.L, dr = anchors.drv.R, al = anchors.arm.L, ar = anchors.arm.R;
    W('CAN 匯流排線', '雙絞隔離線 120 Ω（黃綠），Jetson 經 USB-CAN 轉接後串接 4 台驅動器，末端加終端電阻', 0.04, ...pair([j.hdr, [j.hdr[0], HY + 4, 52], [j.hdr[0] - 30, HY, 70], [al.can2[0] + 6, HY, -96], al.can2, [al.can[0] + 10, HY + 4, al.can[2] - 14], [dl.can2[0] + 20, HY, -128], dl.can2, [dl.can[0] + 12, HY + 6, -110], [dr.can[0] + 14, HY, 96], dr.can, [dr.can2[0] + 16, HY + 4, 140], [ar.can[0] - 20, HY, 132], ar.can], 1.3, MAT.wYellow, MAT.wGreen));
    W('24 V 轉換器輸入線', '16 AWG 紅黑雙線，自配電保險絲盒 F5', 0.05, ...pair([anchors.busOut(4), [anchors.busOut(4)[0], HY, -138], [60 * k + 12, HY, -138], [60 * k + 12, HY, 183], anchors.dcIn], 1.8, MAT.wRed, MAT.wBlack));
    W('12 V 轉換器輸入線', '18 AWG 紅黑雙線，自配電保險絲盒 F6', 0.03, ...pair([anchors.busOut(5), [anchors.busOut(5)[0], HY, -142], [anchors.dc12In[0] - 14, HY, -100], [anchors.dc12In[0] - 12, HY + 2, -12], anchors.dc12In], 1.4, MAT.wRed, MAT.wBlack));
    W('Jetson 電源線', '12 V 雙芯線加 5.5×2.5 mm DC 插頭', 0.04, tube([anchors.dc12Out, [anchors.dc12Out[0] - 14, HY, 14], [anchors.dc12Out[0] - 16, HY, -62], [j.dc[0], HY + 4, -60], j.dc], 2.4, MAT.wBlack));
    W('24 V 控制電源線', '18 AWG 紅黑雙線，24 V 轉換器到安全繼電器（A1／A2），並分接驅動器邏輯電源', 0.03, ...pair([anchors.dcOut, [anchors.dcOut[0] - 14, HY, 216], [anchors.dcOut[0] - 18, HY, 104], [anchors.relayOut[0] + 16, HY, 96], [anchors.relayOut[0] + 4, Y0 + 104, anchors.relayOut[2] + 10], anchors.relayOut], 1.4, MAT.wRed, MAT.wBlack));
    W('光達纜線', '光達介面盒纜線（乙太網路加 12 V，藍色護套），經雷達座板過線孔', 0.07, tube([j.eth, [j.eth[0], HY + 3, -60], [j.eth[0] + 30, HY, -74], [xl - 40, HY, -74], [xl - 62, 200, -30], [xl - 70, 258, 0], [xl - 62, 266, 0]], 3, MAT.wBlue));
    W('相機 USB 線', 'USB 3.0 Type-C 對 Type-A 傳輸線（黑色）', 0.05, tube([j.usb1, [j.usb1[0], HY + 8, -62], [j.usb1[0] + 20, HY, -84], [a + 30, HY, -84], [XF - 60, 150, -84], anchors.cam], 2.4, MAT.wBlack));
    W('IMU 連接線', 'USB 傳輸線（黑色）', 0.03, tube([anchors.imu, [anchors.imu[0] + 8, HY, -30], [60 * k - 6, HY, -54], [j.usb2[0], HY + 8, -66], j.usb2], 1.8, MAT.wBlack));
    W('無線模組網路線', 'Cat.6 藍色網路線，經 USB 乙太網路轉接器接 Jetson', 0.04, tube([anchors.wifi.eth, [anchors.wifi.eth[0] + 14, HY, -249], [XR + 330, HY, -146], [j.usbc[0], HY, -146], [j.usbc[0], HY + 2, -62], j.usbc], 2.6, MAT.wBlue));
    W('天線饋線', 'RG-316 同軸線，N 型對 RP-SMA', 0.03, tube([[xan, 248, -250], [xan + 6, 200, -252], [anchors.wifi.sma[0] - 16, HY + 20, -252], anchors.wifi.sma], 1.6, MAT.wBlack));
    W('急停迴路線', '6 芯黃色控制線（雙通道常閉加復歸鈕），急停按鈕盒到安全繼電器', 0.04, tube([[xe, 248, 190], [xe + 10, 190, 186], [xe + 40, HY, 150], [anchors.relayIn[0], HY, 110], [anchors.relayIn[0], Y0 + 118, anchors.relayIn[2] + 16], anchors.relayIn], 2.2, MAT.wYellow));
    W('接觸器線圈線', '2 芯白色控制線，安全繼電器輸出到主接觸器線圈', 0.03, tube([anchors.relayOut, [anchors.relayOut[0] + 6, Y0 + 118, 46], [anchors.relayOut[0] + 14, HY, 30], [XR + 345, HY, 28], [anchors.coil[0] + 12, HY + 20, 6], anchors.coil], 1.8, MAT.wWhite));
    W('STO 安全訊號線', '2 芯白色控制線，安全繼電器串接 4 台驅動器的 STO 輸入', 0.03, tube([anchors.relayOut, [anchors.relayOut[0] + 8, Y0 + 116, 78], [ar.sto[0] + 10, HY, 120], ar.sto, [ar.sto[0] + 14, HY + 5, 236], [dr.sto[0] + 14, HY, 238], dr.sto], 1.5, MAT.wWhite), tube([anchors.relayOut, [anchors.relayOut[0] + 10, Y0 + 116, 30], [al.sto[0] + 12, HY, -100], al.sto, [al.sto[0] + 14, HY + 5, -140], [dl.sto[0] + 14, HY, -142], dl.sto], 1.5, MAT.wWhite));
    for (const s of [-1, 1]) W('燈條電源線', '20 AWG 紅黑雙線，12 V', 0.02, ...pair([anchors.dc12Out, [anchors.dc12Out[0] - 12, HY, 30], [slotsXZ[5][0] + 20, HY, -40], [slotsXZ[5][0], HY, -84], [slotsXZ[5][0], 118, -70], [XF - 30, 80, s * 100], [XF - 4, 75, s * 130]], 1.1, MAT.wRed, MAT.wBlack));
    W('無線模組電源線', '20 AWG 紅黑雙線，12 V', 0.02, ...pair([anchors.dc12Out, [anchors.dc12Out[0] - 10, HY, 40], [anchors.dc12Out[0] - 14, HY, 262], [XR + 190, HY, 262], [XR + 182, HY, -200], anchors.wifi.pwr], 1.1, MAT.wRed, MAT.wBlack));
  }

  // ================= 12 緊固件 =================
  const fast = (o, x, y, z, n, spec, m) => add(at(o, x, y, z), { n, L: 12, src: '採購', spec, m });
  const M5 = ['M5×12 內六角圓柱頭螺栓', '不鏽鋼 A2-70，底板、側板與甲板底板接角鋁，配 M5 防鬆螺帽', 0.004], M6 = ['M6×16 內六角圓柱頭螺栓', '合金鋼 12.9 黑染，軸承法蘭固定', 0.006];
  for (const s of [-1, 1]) {
    for (let x = XR + 30; x <= XF - 30; x += 80) { fast(cap5.ny(), x, -37.5, s * 168, ...M5); fast(cap5.y(), x, 127.5, s * 168, ...M5); }
    for (let x = XR + 70; x <= XF - 70; x += 160) for (const y of [-20, 112]) if (Math.abs(Math.abs(x) - a) > 60 || y > 0) fast((s > 0 ? cap5.z : cap5.nz)(), x, y, s * 186.5, ...M5);
    for (let x = -a - 50; x <= a + 30; x += 110) fast((s > 0 ? cap4z : cap4nz)(), x, 138, s * 302, 'M4×10 內六角圓柱頭螺栓', '不鏽鋼，上蓋鎖到甲板底板的鉚螺帽', 0.002);
    for (const xa of [-a, a]) for (let i = 0; i < 4; i++) fast((s > 0 ? cap6.z : cap6.nz)(), xa + 29 * Math.cos(i * Math.PI / 2 + Math.PI / 4), 29 * Math.sin(i * Math.PI / 2 + Math.PI / 4), s * 193, ...M6);
  }
  for (const xa of [-a, a]) for (const dx of [-48, 48]) for (const z of [-45, 45]) fast(cap8ny(), xa + dx, -70, z, 'M8×20 內六角圓柱頭螺栓', '合金鋼 12.9 黑染，臂用蝸輪減速機與護底罩固定', 0.012);

  // ---- 質量與重心（估計值） ----
  let mass = 0; for (const p of parts) mass += p.m;
  for (const p of parts) if (typeof p.spec === 'function') p.spec = p.spec(mass);
  mass = 0; const cg = new THREE.Vector3(), c = new THREE.Vector3();
  mm.updateMatrixWorld(true); const inv = mm.matrixWorld.clone().invert();
  for (const p of parts) { p.obj.getWorldPosition(c).applyMatrix4(inv); if (p.center) c.add(p.center.clone().applyQuaternion(p.parent.quaternion)); mass += p.m; cg.addScaledVector(c, p.m); }
  cg.divideScalar(mass);
  return { root: mm, parts, flippers, mainBelts, belts, design: D, mass, cg, XR, XF };
}
