// M4（Multi-Modal Mobility Morphobot，Caltech／Northeastern／JPL，Nature Communications 14, 3323, 2023）的參考模型。
// node tools/build_m4.mjs  ->  ../out/web_m4.bin / web_m4.json（和其他車相同格式的模型包）
//
// 取自公開資料的數字：全長 0.7 m、寬與高 0.35 m（車行姿態）、輪徑 0.25 m、總質量約 6.0 kg、
//   四條腿各兩個髖關節伺服（共 8 顆，55 kg·cm，合計 560 g）、導罩兼作輪圈並由輪緣齒圈驅動（25D 齒輪馬達 9.7:1，12 V）、
//   導罩中心的無刷馬達帶三葉槳 T-Motor C7.5×4.6（24 V，單顆最大推力約 2.2 kgf）、6S 4000 mAh 鋰聚電池 590 g、Jetson Nano ＋ 兩顆微控制器。
// 其餘都是推定：腿長、髖關節位置、車架與電控的配置、輪圈的支承方式、各零件的質量分配（只有電池、伺服與總質量有出處）。
// 座標：x 前、y 上、z 右，單位 mm，原點在地面的機體中心。
import * as THREE from 'three';
import { writeFileSync } from 'node:fs';

const OUT = new URL('../../out/', import.meta.url);
const Q = 16;                       // 位置量化：1/16 mm
const R = 125;                      // 輪半徑
const AX = 225;                     // 輪軸前後位置（軸距 450）
const HIP = { y: 275, z: 100 };     // 髖關節軸心：離地高、離中心線
const WZ = 152;                     // 輪中心離中心線
const WW = 52;                      // 輪寬

const LAYERS = [
  { id: 'chassis', zh: '車架', en: 'CHASSIS' },
  { id: 'power', zh: '電源', en: 'POWER' },
  { id: 'hip', zh: '髖關節', en: 'HIP JOINTS' },
  { id: 'leg', zh: '腿與輪驅動', en: 'LEGS & WHEEL DRIVE' },
  { id: 'wheel', zh: '導罩輪', en: 'SHROUD WHEELS' },
  { id: 'thrust', zh: '推進', en: 'THRUSTERS' },
  { id: 'ctrl', zh: '電控', en: 'ELECTRONICS' },
  { id: 'sense', zh: '感測', en: 'SENSORS' },
];
// [r, g, b, 金屬度, 粗糙度, 不透明度, 自發光]
const MATS = {
  carbon: [0.07, 0.075, 0.085, 0.3, 0.45, 1, 0],
  rubber: [0.05, 0.05, 0.055, 0, 0.92, 1, 0],
  servo: [0.12, 0.12, 0.13, 0.2, 0.55, 1, 0],
  alu: [0.76, 0.77, 0.79, 0.9, 0.35, 1, 0],
  print: [0.16, 0.17, 0.19, 0.05, 0.7, 1, 0],
  blue: [0.1, 0.4, 0.85, 0.2, 0.4, 1, 0],
  orange: [0.93, 0.42, 0.08, 0.2, 0.45, 1, 0],
  motor: [0.2, 0.2, 0.22, 0.85, 0.35, 1, 0],
  brass: [0.8, 0.63, 0.25, 0.9, 0.35, 1, 0],
  prop: [0.1, 0.1, 0.11, 0.1, 0.35, 1, 0],
  lipo: [0.13, 0.14, 0.16, 0.1, 0.6, 1, 0],
  label: [0.95, 0.8, 0.1, 0, 0.6, 1, 0],
  pcb: [0.05, 0.3, 0.16, 0.2, 0.6, 1, 0],
  fin: [0.55, 0.56, 0.58, 0.9, 0.4, 1, 0],
  lens: [0.03, 0.03, 0.04, 0.6, 0.1, 1, 0],
};

// 零件表。這裡的 mass 是全車合計（kg），寫進模型包時除以件數變成單件質量（和其他車的零件表一致）；只有電池、髖伺服與總質量有出處，其餘是估計值，線束那一項補到總質量 6.0 kg。
const BOM = [
  { key: 'plate', name: '上下底板', layer: 'chassis', src: '加工', mass: 0.4, spec: '碳纖維板 t3，500×146；上板放電控，下板托電池（配置為推定）' },
  { key: 'side', name: '側板', layer: 'chassis', src: '加工', mass: 0.25, spec: '碳纖維板 t3，500×53；髖關節伺服鎖在兩端' },
  { key: 'bulk', name: '隔板', layer: 'chassis', src: '加工', mass: 0.06, spec: '3D 列印，連接上下底板與側板' },
  { key: 'batt', name: '鋰聚電池', layer: 'power', src: '採購', mass: 0.59, spec: '6S 4000 mAh 40C（論文質量表：590 g）；槳馬達用 24 V，輪馬達用 12 V' },
  { key: 'pdb', name: '配電板', layer: 'power', src: '採購', mass: 0.04, spec: '分電與降壓（推定）' },
  { key: 'servoA', name: '髖伺服（外展）', layer: 'hip', src: '採購', mass: 0.28, spec: '55 kg·cm；把整條腿往外翻 90°，輪子就從立著變成平躺（8 顆伺服合計 560 g）' },
  { key: 'bracket', name: '髖支架', layer: 'hip', src: '加工', mass: 0.12, spec: '3D 列印，接外展伺服的輸出並承載擺動伺服（外形為推定）' },
  { key: 'servoS', name: '髖伺服（擺動）', layer: 'hip', src: '採購', mass: 0.28, spec: '55 kg·cm；腿前後擺，用來壓低車身、行走與站立' },
  { key: 'legp', name: '腿板', layer: 'leg', src: '加工', mass: 0.3, spec: '碳纖維板 t4，髖關節到輪心 150 mm（腿長為推定），含輪馬達臂' },
  { key: 'gearm', name: '輪驅動馬達', layer: 'leg', src: '採購', mass: 0.4, spec: '25D 直流齒輪馬達 9.7:1，12 V 1–3 A；小齒輪帶動輪緣的內齒圈' },
  { key: 'shroud', name: '導罩輪圈', layer: 'wheel', src: '加工', mass: 1.2, spec: '碳纖維與 3D 列印，外徑 250；既是螺旋槳導罩也是輪圈。支承方式為推定' },
  { key: 'tire', name: '胎皮', layer: 'wheel', src: '採購', mass: 0.4, spec: '橡膠，寬 52' },
  { key: 'ring', name: '輪緣齒圈', layer: 'wheel', src: '加工', mass: 0.1, spec: '內齒圈，固定在輪圈內側' },
  { key: 'spoke', name: '輪輻', layer: 'wheel', src: '加工', mass: 0.1, spec: '三支，在輪圈外側（依影片外觀，尺寸為推定）' },
  { key: 'pmotor', name: '槳馬達', layer: 'thrust', src: '採購', mass: 0.38, spec: '無刷外轉子，24 V 20–40 A，在輪心與輪同軸。型號兩份資料不一致：V2812 或 2514 1500KV' },
  { key: 'prop', name: '三葉槳', layer: 'thrust', src: '採購', mass: 0.05, spec: 'T-Motor C7.5×4.6 三葉；單顆最大推力約 2.2 kgf，四顆約 9 kgf' },
  { key: 'esc', name: '電子調速器', layer: 'ctrl', src: '採購', mass: 0.14, spec: '四顆，各帶一顆槳馬達（規格為推定）' },
  { key: 'nano', name: 'Jetson Nano', layer: 'ctrl', src: '採購', mass: 0.25, spec: '高階決策與自主導航' },
  { key: 'mcu', name: '微控制器', layer: 'ctrl', src: '採購', mass: 0.04, spec: '兩顆：一顆管姿態與輪速，一顆管推進器' },
  { key: 'rx', name: '遙控接收機', layer: 'ctrl', src: '採購', mass: 0.03, spec: '含天線（推定）' },
  { key: 'imu', name: '慣性量測單元', layer: 'sense', src: '採購', mass: 0.01, spec: '姿態估測（型號未查到）' },
  { key: 'cam', name: '前視相機', layer: 'sense', src: '採購', mass: 0.1, spec: '自主辨識環境用；型號與位置為推定' },
  { key: 'harness', name: '線束、接頭與扣件', layer: 'ctrl', src: '採購', mass: 0, spec: '模型裡沒有畫；質量補到總質量 6.0 kg' },
];
const bomIndex = Object.fromEntries(BOM.map((b, i) => [b.key, i]));

// ---------------------------------------------------------------- 幾何
const parts = [];
function part(id, bom, extra = {}) {
  const p = { id, b: bomIndex[bom], layer: BOM[bomIndex[bom]].layer, ...extra, geo: {} };
  parts.push(p);
  const add = (mat, g, x, y, z) => { g.translate(x, y, z); (p.geo[mat] ??= []).push(g.index ? g.toNonIndexed() : g); return api; };
  const api = {
    box: (mat, sx, sy, sz, x, y, z, rot) => { const g = new THREE.BoxGeometry(sx, sy, sz); if (rot) g.rotateZ(rot); return add(mat, g, x, y, z); },
    // 圓柱：axis 'x'｜'y'｜'z'
    cyl: (mat, r, h, x, y, z, axis = 'z', seg = 28) => {
      const g = new THREE.CylinderGeometry(r, r, h, seg);
      if (axis === 'z') g.rotateX(Math.PI / 2); else if (axis === 'x') g.rotateZ(Math.PI / 2);
      return add(mat, g, x, y, z);
    },
    // 圓環（矩形斷面），軸向 z
    ring: (mat, ro, ri, h, x, y, z) => {
      const s = new THREE.Shape().absarc(0, 0, ro, 0, 2 * Math.PI, false);
      s.holes.push(new THREE.Path().absarc(0, 0, ri, 0, 2 * Math.PI, true));
      const g = new THREE.ExtrudeGeometry(s, { depth: h, bevelEnabled: false, curveSegments: 56 });
      g.translate(0, 0, -h / 2);
      return add(mat, g, x, y, z);
    },
    raw: (mat, g, x, y, z) => add(mat, g, x, y, z),
  };
  return api;
}

// 車架
part('plate_top', 'plate').box('carbon', 500, 3, 146, 0, 291.5, 0);
part('plate_bot', 'plate').box('carbon', 500, 3, 146, 0, 236.5, 0);
for (const s of [-1, 1]) part(`side_${s}`, 'side').box('carbon', 500, 52, 3, 0, 264, s * 71.5).box('blue', 150, 20, 0.6, 60, 264, s * 73.3).box('orange', 90, 20, 0.6, -70, 264, s * 73.3);
for (const [i, x] of [-125, 0, 125].entries()) part(`bulk_${i}`, 'bulk').box('print', 4, 52, 138, x, 264, 0);
// 電源
part('batt', 'batt').box('lipo', 150, 42, 50, -40, 259.5, 0).box('label', 80, 0.6, 30, -40, 280.8, 0);
part('pdb', 'pdb').box('pcb', 40, 4, 40, 90, 240.5, 0);
// 電控（上板上面）
part('nano', 'nano').box('pcb', 100, 3, 80, -70, 294.5, 0).box('fin', 60, 18, 44, -70, 305, 0).box('alu', 18, 14, 20, -112, 303, 22);
for (const s of [-1, 1]) part(`mcu_${s}`, 'mcu').box('pcb', 56, 3, 20, 50, 294.5, s * 32).box('servo', 14, 3, 14, 50, 297.5, s * 32);
[[150, 35], [150, -35], [-170, 35], [-170, -35]].forEach(([x, z], i) => part(`esc_${i}`, 'esc').box('servo', 46, 8, 26, x, 297, z).box('alu', 30, 1.5, 22, x, 301.8, z));
part('rx', 'rx').box('servo', 30, 9, 20, 105, 297.5, 0).cyl('servo', 1.4, 46, 105, 325, 6, 'y', 8);
// 感測
part('imu', 'imu').box('pcb', 22, 3, 22, 0, 294.5, 0).box('servo', 10, 3, 10, 0, 297.5, 0);
part('cam', 'cam').box('alu', 22, 24, 92, 262, 264, 0).cyl('lens', 7, 3, 274, 264, -30, 'x').cyl('lens', 7, 3, 274, 264, 30, 'x').box('print', 6, 30, 60, 252, 264, 0);

// 四條腿。joint：'ab' = 只跟著外展轉（髖支架、擺動伺服）；'sw' = 外展再加前後擺（腿、輪、推進）
const LEGS = {};
for (const sx of [1, -1]) {
  for (const sz of [-1, 1]) {
    const leg = (sx > 0 ? 'F' : 'R') + (sz < 0 ? 'L' : 'R');
    const hx = sx * AX;
    LEGS[leg] = { pivot: [hx, HIP.y, sz * HIP.z], sx, sz };
    part(`servoA_${leg}`, 'servoA').box('servo', 38, 22, 40, sx * 172, 275, sz * 92).cyl('alu', 10, 5, sx * 193.5, 275, sz * 100, 'x').box('print', 30, 30, 4, sx * 172, 264, sz * 74);
    part(`bracket_${leg}`, 'bracket', { leg, joint: 'ab' }).box('print', 4, 40, 44, sx * 198, 275, sz * 100).box('print', 44, 4, 44, sx * 218, 293, sz * 100);
    part(`servoS_${leg}`, 'servoS', { leg, joint: 'ab' }).box('servo', 36, 20, 38, sx * 217, 277, sz * 96).cyl('alu', 10, 4, hx, 275, sz * 117);
    // 腿板：髖關節往下到輪心，再往車身中段伸出一支臂托輪馬達
    part(`leg_${leg}`, 'legp', { leg, joint: 'sw' })
      .box('carbon', 24, 176, 4, hx, 200, sz * 121).box('carbon', 104, 22, 4, hx - sx * 50, R, sz * 121).cyl('alu', 8, 6, hx, R, sz * 126);
    part(`gearm_${leg}`, 'gearm', { leg, joint: 'sw' })
      .cyl('alu', 12.5, 48, hx - sx * 98, R, sz * 95).cyl('brass', 6, 7, hx - sx * 98, R, sz * 127.5, 'z', 14);
    part(`shroud_${leg}`, 'shroud', { leg, joint: 'sw', roll: true }).ring('carbon', 119.5, 110, WW - 4, hx, R, sz * WZ);
    part(`tire_${leg}`, 'tire', { leg, joint: 'sw', roll: true }).ring('rubber', R, 119.5, WW, hx, R, sz * WZ);
    part(`ring_${leg}`, 'ring', { leg, joint: 'sw', roll: true }).ring('alu', 110, 104, 6, hx, R, sz * (WZ - WW / 2 + 5));
    const spoke = part(`spoke_${leg}`, 'spoke', { leg, joint: 'sw', roll: true }).ring('print', 16, 9, 6, hx, R, sz * (WZ + WW / 2 - 5));
    for (let k = 0; k < 3; k++) {
      const a = (k * 2 * Math.PI) / 3 + Math.PI / 2;
      spoke.box('print', 96, 9, 5, hx + 63 * Math.cos(a), R + 63 * Math.sin(a), sz * (WZ + WW / 2 - 5), a);
    }
    part(`pmotor_${leg}`, 'pmotor', { leg, joint: 'sw' }).cyl('motor', 15, 20, hx, R, sz * 139).cyl('alu', 3, 10, hx, R, sz * 152, 'z', 10);
    // 三葉槳：槳葉是略帶攻角的薄板，直徑 190（7.5 吋）
    const prop = part(`prop_${leg}`, 'prop', { leg, joint: 'sw', kind: 'prop' }).cyl('prop', 9, 9, hx, R, sz * 158);
    for (let k = 0; k < 3; k++) {
      const a = (k * 2 * Math.PI) / 3;
      const g = new THREE.BoxGeometry(84, 17, 1.8);
      g.rotateX(-sz * 0.28);
      g.translate(50, 0, 0);
      g.rotateZ(a);
      prop.raw('prop', g, hx, R, sz * 158);
    }
  }
}

// ---------------------------------------------------------------- 打包
const blob = [];
let off = 0;
const oct = (x, y, z) => {
  const s = Math.abs(x) + Math.abs(y) + Math.abs(z) || 1;
  let u = x / s;
  let v = y / s;
  if (z < 0) { const ou = (1 - Math.abs(v)) * (u >= 0 ? 1 : -1); v = (1 - Math.abs(u)) * (v >= 0 ? 1 : -1); u = ou; }
  return [Math.round(u * 127), Math.round(v * 127)];
};
let tris = 0;
const outParts = parts.map((p) => {
  const box = new THREE.Box3();
  for (const list of Object.values(p.geo)) for (const g of list) { g.computeBoundingBox(); box.union(g.boundingBox); }
  const c = box.getCenter(new THREE.Vector3());
  const groups = Object.entries(p.geo).map(([mat, list]) => {
    const nv = list.reduce((n, g) => n + g.attributes.position.count, 0);
    if (nv > 65535) throw new Error(`${p.id}/${mat}：頂點太多（${nv}）`);
    const ni = nv + (nv % 2);                                   // 非索引三角形，索引就是 0..nv-1；補成偶數讓下一組對齊
    const buf = Buffer.alloc(nv * 8 + ni * 2);
    let i = 0;
    for (const g of list) {
      const P = g.attributes.position;
      const N = g.attributes.normal;
      for (let k = 0; k < P.count; k++, i++) {
        const v = [P.getX(k) - c.x, P.getY(k) - c.y, P.getZ(k) - c.z].map((a) => Math.round(a * Q));
        if (v.some((a) => Math.abs(a) > 32767)) throw new Error(`${p.id}：超出量化範圍`);
        v.forEach((a, j) => buf.writeInt16LE(a, i * 8 + 2 * j));
        const [u, w] = oct(N.getX(k), N.getY(k), N.getZ(k));
        buf.writeInt8(u, i * 8 + 6);
        buf.writeInt8(w, i * 8 + 7);
      }
    }
    for (let k = 0; k < ni; k++) buf.writeUInt16LE(Math.min(k, nv - 1), nv * 8 + 2 * k);
    tris += nv / 3;
    const g = { mat, nv, ni: nv, off };
    blob.push(buf);
    off += buf.length;
    return g;
  });
  const { geo, ...meta } = p;
  return { ...meta, c: [c.x, c.y, c.z].map((a) => +a.toFixed(2)), groups };
});

// 質量：線束補到 6.0 kg；重心 = 各零件表項目的質量平均分給它的組件，取組件中心
const TOTAL = 6.0;
const known = BOM.reduce((s, b) => s + b.mass, 0);
const harness = +(TOTAL - known).toFixed(3);
if (harness < 0.2 || harness > 1.2) throw new Error(`線束質量 ${harness} kg 不合理，檢查質量分配`);
BOM[bomIndex.harness].mass = harness;
const cg = [0, 0, 0];
let mSum = 0;
BOM.forEach((b, i) => {
  const mine = outParts.filter((p) => p.b === i);
  for (const p of mine) { const m = b.mass / mine.length; mSum += m; p.c.forEach((a, j) => { cg[j] += a * m; }); }
});
const cgOut = cg.map((a) => Math.round(a / mSum));

const bom = BOM.map(({ key, ...b }) => { const qty = outParts.filter((p) => p.b === bomIndex[key]).length || 1; return { ...b, qty, mass: +(b.mass / qty).toFixed(4) }; });
const car = {
  label: 'Morphobot', mass: TOTAL, cg: cgOut,
  size: { L: 2 * (AX + R), W: 2 * (WZ + WW / 2), H: 350 },
  hip: HIP, legs: LEGS,
  // 賽道模擬用：每個輪子當成一圈只有一個輪的「履帶」，胎面上每 30 mm 一個接觸點；hull 是同側前後輪外緣圍成的外形
  tracks: [['l', 1], ['l', -1], ['r', 1], ['r', -1]].map(([side, sx]) => ({
    part: null, side, arm: null, pivot: null, circles: [[sx * AX, R, R - 5]], t: 3, lug: 2, w: WW, y: WZ, lug_pitch: 30,
    grouser: { poly: [[-6, 0], [6, 0], [5, 2], [-5, 2]], half: WW / 2 },
  })),
  hull: { circles: [[-AX, R, R], [AX, R, R]], t: 0, lug: 0 },
  layers: LAYERS, parts: outParts, bom, mats: MATS,
};
writeFileSync(new URL('web_m4.bin', OUT), Buffer.concat(blob));
writeFileSync(new URL('web_m4.json', OUT), JSON.stringify({ quant: Q, cars: { M4: car } }));
console.log(`web_m4：${outParts.length} 個組件、${Math.round(tris)} 個三角形、${(off / 1024).toFixed(0)} KB；線束 ${harness} kg；重心 ${cgOut.join(', ')} mm；外形 ${car.size.L}×${car.size.W}×${car.size.H}`);
