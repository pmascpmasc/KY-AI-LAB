// M4（Multi-Modal Mobility Morphobot）的參考模型。
// 依據：Sihite, Kalantari, Nemovi, Ramezani, Gharib, "Multi-Modal Mobility Morphobot (M4) with appendage repurposing
//       for locomotion plasticity enhancement", Nature Communications 14, 3323 (2023)，正文、Fig. 4 與 Table 1。
// node tools/build_m4.mjs  ->  ../out/web_m4.bin / web_m4.json（和其他車相同格式的模型包）、../out/m4_prims.json（基本形狀清單，給 STEP 與設計圖用）
//
// [論文] 車行姿態長 0.7 m、寬與高 0.35 m；輪徑 0.25 m；腿含輪長 0.3 m（→ 髖關節到輪心 175 mm）；
//        飛行姿態高 0.3 m、槳心最遠相距 0.45 m；站立（MIP）高 1.0 m；
//        每條腿兩個髖關節（frontal 外展、sagittal 前後擺），髖伺服 ×8、55 kg·cm、7.4 V；
//        導罩兼作輪圈，輪馬達（25D、9.7:1、12 V 1–3 A）經輪緣齒圈驅動；槳馬達 2514 1500KV（24 V 20–40 A），單顆推力約 2.2 kgf；
//        電池 6S 40C 4000 mAh；主控制器 SAM3X8E、飛控 STM32H743、輪馬達驅動 TB67H420FTG ×4、電調 APD 80F3 ×4、
//        Wi-Fi ESP-WROOM-32、915 MHz 數傳、接收機 R7008SB、Jetson Nano、Intel RealSense；機架與導罩是碳纖維與 3D 列印（Onyx）；
//        Table 1 各組件質量（合計 5.6 kg，不含立體相機），含全部元件約 6.0 kg。
// [推定] 論文沒有給的尺寸：機架外形 400×140×100、髖關節的確切位置、腿板與支架的形狀、輪寬 70、齒圈與小齒輪的齒比、
//        輪圈的支承方式（這裡畫成外側三支輪輻）、起落架與電控的擺放、Table 1 以外四項（Jetson、相機、電調、槳）的質量。
// 座標：x 前、y 上、z 右，單位 mm，原點在地面的機體中心。
import * as THREE from 'three';
import { writeFileSync } from 'node:fs';

const OUT = new URL('../../out/', import.meta.url);
const Q = 16;                       // 位置量化：1/16 mm
const R = 125;                      // 輪半徑 [論文]
const AX = 225;                     // 輪軸前後位置：軸距 450 = 全長 700 − 輪徑 250
const LEG = 175;                    // 髖關節到輪心 = 腿含輪 300 − 輪半徑 125 [論文]
const HIP = { y: R + LEG, z: 50 };  // 髖關節軸心：離地 300；離中心線 50 → 腿外翻 90° 後左右槳心相距 2×(50+175) = 450 [論文]
const WW = 70;                      // 輪寬 [推定]
const WZ = 175 - WW / 2;            // 輪中心離中心線：全寬 350 [論文]
const CH = { x: 200, y0: 250, y1: 350, z: 70 };   // 機架：前後 ±200、高 250–350、寬 ±70 [推定；頂面 = 全高 350]
const SKID = 125;                   // 起落架底面離地：飛行姿態落地時全高 300 [論文] = 輪頂 (300+90+35) − 125
const GEAR = { ring: 105, pinion: 8 };            // 齒圈節圓半徑、小齒輪節圓半徑 [推定]

const LAYERS = [
  { id: 'chassis', zh: '機架', en: 'CHASSIS' },
  { id: 'power', zh: '電源', en: 'POWER' },
  { id: 'hip', zh: '髖關節', en: 'HIP JOINTS' },
  { id: 'leg', zh: '腿與輪驅動', en: 'LEGS & WHEEL DRIVE' },
  { id: 'wheel', zh: '導罩輪', en: 'SHROUD WHEELS' },
  { id: 'thrust', zh: '推進', en: 'THRUSTERS' },
  { id: 'ctrl', zh: '電控', en: 'ELECTRONICS' },
  { id: 'sense', zh: '通訊與感測', en: 'COMMS & SENSING' },
];
// [r, g, b, 金屬度, 粗糙度, 不透明度, 自發光]
const MATS = {
  carbon: [0.07, 0.075, 0.085, 0.3, 0.45, 1, 0],
  rubber: [0.3, 0.3, 0.31, 0, 0.9, 1, 0],
  servo: [0.12, 0.12, 0.13, 0.2, 0.55, 1, 0],
  alu: [0.76, 0.77, 0.79, 0.9, 0.35, 1, 0],
  print: [0.14, 0.15, 0.17, 0.05, 0.7, 1, 0],
  motor: [0.2, 0.2, 0.22, 0.85, 0.35, 1, 0],
  brass: [0.8, 0.63, 0.25, 0.9, 0.35, 1, 0],
  gear: [0.82, 0.83, 0.85, 0.3, 0.5, 1, 0],
  prop: [0.1, 0.1, 0.11, 0.1, 0.35, 1, 0],
  lipo: [0.72, 0.08, 0.08, 0.05, 0.55, 1, 0],
  label: [0.95, 0.8, 0.1, 0, 0.6, 1, 0],
  pcb: [0.05, 0.3, 0.16, 0.2, 0.6, 1, 0],
  pcbblue: [0.08, 0.2, 0.5, 0.2, 0.6, 1, 0],
  yellow: [0.85, 0.68, 0.12, 0.1, 0.5, 1, 0],
  fin: [0.55, 0.56, 0.58, 0.9, 0.4, 1, 0],
  lens: [0.03, 0.03, 0.04, 0.6, 0.1, 1, 0],
};

// 零件表。mass 是全車合計（kg），寫進模型包時除以件數變成單件質量。t1 = 對應論文 Table 1 的哪一列（沒有的是推定值）。
const BOM = [
  { key: 'deck', name: '上下層板', layer: 'chassis', src: '加工', mass: 0.3, t1: '機架組件 940 g', spec: '碳纖維板 t2.5，400×140；上層是鏤空的梯形框，下層托電控' },
  { key: 'truss', name: '側桁架', layer: 'chassis', src: '加工', mass: 0.3, t1: '機架組件 940 g', spec: '碳纖維板 t3，400×100，鏤空成桁架' },
  { key: 'endf', name: '端框', layer: 'chassis', src: '加工', mass: 0.16, t1: '機架組件 940 g', spec: 'Onyx 纖維嵌入 3D 列印；髖伺服（外展）鎖在這裡' },
  { key: 'skid', name: '起落架', layer: 'chassis', src: '加工', mass: 0.18, t1: '機架組件 940 g', spec: '3D 列印；飛行姿態落地時用，底面離地 125（外形為推定）' },
  { key: 'batt', name: '鋰聚電池', layer: 'power', src: '採購', mass: 0.59, t1: '電池 590 g', spec: '6S 40C 4000 mAh，24 V 直接供槳馬達；吊在機架下方' },
  { key: 'reg', name: '降壓模組與電流電壓感測', layer: 'power', src: '採購', mass: 0.08, t1: '電力電子 80 g', spec: '7.4 V（髖伺服）與 12 V（輪馬達）降壓各一，另有電流電壓感測' },
  { key: 'servoA', name: '髖伺服（外展 frontal）', layer: 'hip', src: '採購', mass: 0.28, t1: '髖伺服 ×8 560 g', spec: '55 kg·cm、7.4 V 0.1–0.3 A；把整條腿往外翻，輪子從立著變成平躺' },
  { key: 'servoS', name: '髖伺服（擺動 sagittal）', layer: 'hip', src: '採購', mass: 0.28, t1: '髖伺服 ×8 560 g', spec: '55 kg·cm、7.4 V；腿前後擺，用來匍匐、站立與行走' },
  { key: 'bracket', name: '髖支架', layer: 'hip', src: '加工', mass: 0.16, t1: '腿組件 ×4 400 g', spec: '3D 列印；接外展伺服的輸出並承載擺動伺服（外形為推定）' },
  { key: 'legp', name: '腿板', layer: 'leg', src: '加工', mass: 0.24, t1: '腿組件 ×4 400 g', spec: '碳纖維板 t4；髖關節到輪心 175（腿含輪 0.3 m）' },
  { key: 'gearm', name: '輪馬達', layer: 'leg', src: '採購', mass: 0.38, t1: '輪馬達 ×4 380 g', spec: '25D 直流齒輪馬達 9.7:1，12 V 1–3 A；小齒輪咬輪緣齒圈' },
  { key: 'shroud', name: '導罩輪圈', layer: 'wheel', src: '加工', mass: 0.9, t1: '輪胎組件 ×4 1600 g', spec: '碳纖維與 3D 列印，內徑 220、寬 70；既是螺旋槳導罩也是輪圈' },
  { key: 'tire', name: '胎皮', layer: 'wheel', src: '加工', mass: 0.4, t1: '輪胎組件 ×4 1600 g', spec: '外徑 250，橫向胎紋' },
  { key: 'ring', name: '輪緣齒圈', layer: 'wheel', src: '加工', mass: 0.16, t1: '輪胎組件 ×4 1600 g', spec: `固定在輪圈內側；節圓半徑 ${GEAR.ring}，與小齒輪 ${GEAR.pinion} 的齒比 ${(GEAR.ring / GEAR.pinion).toFixed(1)}:1（推定）` },
  { key: 'spoke', name: '輪輻與軸承座', layer: 'wheel', src: '加工', mass: 0.14, t1: '輪胎組件 ×4 1600 g', spec: '三支，在輪圈外側；輪圈的支承方式論文沒有說明，這裡是推定' },
  { key: 'pmotor', name: '槳馬達', layer: 'thrust', src: '採購', mass: 0.27, t1: '槳馬達 ×4 270 g', spec: '2514 1500KV 無刷外轉子，24 V 20–40 A；在輪心與輪同軸' },
  { key: 'prop', name: '三葉槳', layer: 'thrust', src: '採購', mass: 0.032, t1: '', spec: '直徑約 190；單顆最大推力約 2.2 kgf，四顆約 9 kgf。質量為推定' },
  { key: 'main', name: '主控制器', layer: 'ctrl', src: '採購', mass: 0.06, t1: '微控制器 115 g', spec: 'SAM3X8E（ARM Cortex-M3）：姿態（髖伺服 PWM）與輪速控制' },
  { key: 'fc', name: '飛行控制器', layer: 'ctrl', src: '採購', mass: 0.055, t1: '微控制器 115 g', spec: 'STM32H743（ARM Cortex-M7）：推進器控制' },
  { key: 'drv', name: '輪馬達驅動', layer: 'ctrl', src: '採購', mass: 0.107, t1: '馬達驅動 ×4 107 g', spec: 'TB67H420FTG，12 V' },
  { key: 'esc', name: '電子調速器', layer: 'ctrl', src: '採購', mass: 0.048, t1: '', spec: 'APD 80F3，24 V，各帶一顆槳馬達。質量為推定' },
  { key: 'nano', name: 'Jetson Nano', layer: 'ctrl', src: '採購', mass: 0.25, t1: '', spec: '高階決策：多模態路徑規劃（MM-PRM＋A*）。質量為推定' },
  { key: 'wifi', name: 'Wi-Fi 模組', layer: 'sense', src: '採購', mass: 0.02, t1: '通訊 120 g', spec: 'ESP-WROOM-32，接地面站與動作捕捉' },
  { key: 'telem', name: '數傳模組', layer: 'sense', src: '採購', mass: 0.05, t1: '通訊 120 g', spec: '915 MHz TTL UART' },
  { key: 'rx', name: '遙控接收機', layer: 'sense', src: '採購', mass: 0.05, t1: '通訊 120 g', spec: 'R7008SB' },
  { key: 'cam', name: '立體深度相機', layer: 'sense', src: '採購', mass: 0.072, t1: '', spec: 'Intel RealSense，固定在車頭；Table 1 不含。型號細節與質量為推定' },
  { key: 'harness', name: '線材與扣件', layer: 'ctrl', src: '採購', mass: 0.44, t1: '線材、扣件等 440 g', spec: '模型裡沒有畫' },
];
const bomIndex = Object.fromEntries(BOM.map((b, i) => [b.key, i]));

// ---------------------------------------------------------------- 幾何
const parts = [];
const prims = [];                    // 基本形狀清單（mm、弧度），STEP 與設計圖用
function part(id, bom, extra = {}) {
  const p = { id, b: bomIndex[bom], layer: BOM[bomIndex[bom]].layer, ...extra, geo: {} };
  parts.push(p);
  const add = (mat, g, x, y, z, rec) => {
    g.translate(x, y, z);
    (p.geo[mat] ??= []).push(g.index ? g.toNonIndexed() : g);
    prims.push({ part: id, mat, ...rec, at: [x, y, z] });
    return api;
  };
  const api = {
    // 方塊；rot = 繞 z 軸轉（弧度）
    box: (mat, sx, sy, sz, x, y, z, rot = 0) => {
      const g = new THREE.BoxGeometry(sx, sy, sz);
      if (rot) g.rotateZ(rot);
      return add(mat, g, x, y, z, { t: 'box', s: [sx, sy, sz], rz: rot });
    },
    // 圓柱：axis 'x'｜'y'｜'z'
    cyl: (mat, r, h, x, y, z, axis = 'z', seg = 28) => {
      const g = new THREE.CylinderGeometry(r, r, h, seg);
      if (axis === 'z') g.rotateX(Math.PI / 2); else if (axis === 'x') g.rotateZ(Math.PI / 2);
      return add(mat, g, x, y, z, { t: 'cyl', r, h, axis });
    },
    // 圓環（矩形斷面），軸向 z
    ring: (mat, ro, ri, h, x, y, z) => {
      const s = new THREE.Shape().absarc(0, 0, ro, 0, 2 * Math.PI, false);
      s.holes.push(new THREE.Path().absarc(0, 0, ri, 0, 2 * Math.PI, true));
      const g = new THREE.ExtrudeGeometry(s, { depth: h, bevelEnabled: false, curveSegments: 56 });
      g.translate(0, 0, -h / 2);
      return add(mat, g, x, y, z, { t: 'ring', ro, ri, h });
    },
    // 槳葉：薄板先繞自己的長軸轉攻角、沿徑向外移，再繞槳軸（z）轉到位
    blade: (mat, len, w, th, pitch, r0, a, x, y, z) => {
      const g = new THREE.BoxGeometry(len, w, th);
      g.rotateX(pitch);
      g.translate(r0, 0, 0);
      g.rotateZ(a);
      return add(mat, g, x, y, z, { t: 'blade', s: [len, w, th], pitch, r0, a });
    },
  };
  return api;
}

// 機架：下層板（實心）、上層梯形框、兩片側桁架、前後端框、起落架
part('deck_bot', 'deck').box('carbon', 2 * CH.x, 2.5, 2 * CH.z, 0, CH.y0 + 1.25, 0);
{
  const top = part('deck_top', 'deck');
  for (const s of [-1, 1]) top.box('carbon', 2 * CH.x, 2.5, 16, 0, CH.y1 - 1.25, s * (CH.z - 8));
  for (const x of [-192, -100, 0, 100, 192]) top.box('carbon', 16, 2.5, 2 * CH.z - 32, x, CH.y1 - 1.25, 0);
}
for (const s of [-1, 1]) {
  const t = part(`truss_${s < 0 ? 'L' : 'R'}`, 'truss');
  const z = s * (CH.z - 1.5);
  const ym = (CH.y0 + CH.y1) / 2;
  t.box('carbon', 2 * CH.x, 9, 3, 0, CH.y0 + 7, z).box('carbon', 2 * CH.x, 9, 3, 0, CH.y1 - 7, z);
  for (const x of [-196, -100, 0, 100, 196]) t.box('carbon', 8, CH.y1 - CH.y0 - 5, 3, x, ym, z);
  const dl = Math.hypot(92, 74);
  const da = Math.atan2(74, 92);
  [-150, -50, 50, 150].forEach((x, i) => t.box('carbon', dl, 7, 3, x, ym, z, (i % 2 ? -1 : 1) * da));
}
for (const sx of [1, -1]) part(`end_${sx > 0 ? 'F' : 'R'}`, 'endf').box('print', 6, CH.y1 - CH.y0 - 5, 2 * CH.z - 6, sx * (CH.x - 3), 300, 0);
for (const s of [-1, 1]) {
  const k = part(`skid_${s < 0 ? 'L' : 'R'}`, 'skid');
  k.box('print', 240, 8, 10, 0, SKID + 4, s * 48).box('print', 10, 8, 10, 123, SKID + 6, s * 48, 0.6).box('print', 10, 8, 10, -123, SKID + 6, s * 48, -0.6);
  for (const x of [-85, 85]) k.box('print', 8, CH.y0 - SKID - 6, 6, x, (CH.y0 + SKID) / 2 + 1, s * 48);
  k.box('print', 180, 6, 6, 0, 200, s * 48);
}
// 電源：電池吊在下層板下面，降壓模組在機架裡
part('batt', 'batt').box('lipo', 150, 44, 50, 0, 227, 0).box('label', 90, 20, 0.6, 0, 227, 25.3).box('label', 90, 20, 0.6, 0, 227, -25.3)
  .box('print', 10, 48, 62, -60, 226, 0).box('print', 10, 48, 62, 60, 226, 0);
part('reg74', 'reg').box('pcbblue', 44, 12, 22, -45, 259, -52).cyl('alu', 5, 10, -52, 266, -52, 'y', 12);
part('reg12', 'reg').box('pcbblue', 44, 12, 22, -45, 259, 52).cyl('alu', 5, 10, -52, 266, 52, 'y', 12);
part('isense', 'reg').box('pcb', 24, 6, 20, -100, 256, -52);
// 電控：在機架裡，放在下層板上
part('main', 'main').box('yellow', 100, 3, 54, 70, 255, 0).box('servo', 14, 3, 14, 60, 258, 0).box('servo', 50, 9, 5, 70, 261, 22).box('servo', 50, 9, 5, 70, 261, -22);
part('fc', 'fc').box('pcb', 38, 3, 38, -5, 255, 0).box('servo', 12, 3, 12, -5, 258, 0);
part('nano', 'nano').box('pcb', 100, 3, 80, 60, 300, 0).box('fin', 60, 20, 44, 60, 311.5, 0).box('alu', 18, 14, 20, 100, 308.5, 26)
  .cyl('alu', 3, 42, 14, 279, 36, 'y', 8).cyl('alu', 3, 42, 14, 279, -36, 'y', 8).cyl('alu', 3, 42, 106, 279, 36, 'y', 8).cyl('alu', 3, 42, 106, 279, -36, 'y', 8);
[[150, 52], [150, -52], [100, 52], [100, -52]].forEach(([x, z], i) => part(`drv_${i}`, 'drv').box('pcb', 30, 3, 20, x, 255, z).box('servo', 9, 2, 9, x, 257.5, z));
[[-120, 30], [-120, -30], [-165, 30], [-165, -30]].forEach(([x, z], i) => part(`esc_${i}`, 'esc').box('servo', 36, 7, 30, x, 257, z).box('alu', 26, 1.5, 22, x, 261.2, z));
// 通訊與感測
part('wifi', 'wifi').box('pcb', 26, 3, 18, -60, 302, 40).box('alu', 16, 3, 12, -62, 305, 40);
part('telem', 'telem').box('servo', 44, 10, 26, -110, 305, -30).cyl('servo', 2, 34, -128, 327, -30, 'y', 8);
part('rx', 'rx').box('servo', 46, 12, 24, -110, 306, 30).cyl('servo', 1, 32, -125, 328, 38, 'y', 6);
part('cam', 'cam').box('alu', 24, 25, 90, 190, 232, 0).cyl('lens', 7, 3, 203, 232, -25, 'x').cyl('lens', 7, 3, 203, 232, 25, 'x').cyl('lens', 4, 3, 203, 232, 0, 'x', 12).box('print', 16, 12, 40, 184, 246, 0);

// 四條腿。joint：'ab' = 只跟著外展轉（髖支架、擺動伺服）；'sw' = 外展再加前後擺（腿、輪、推進）
const LEGS = {};
const ZS = HIP.z + 22;              // 擺動伺服的中心（橫向）
const ZL = 96;                      // 腿板的中心（橫向）：貼著輪子內側
for (const sx of [1, -1]) {
  for (const sz of [-1, 1]) {
    const leg = (sx > 0 ? 'F' : 'R') + (sz < 0 ? 'L' : 'R');
    const hx = sx * AX;
    LEGS[leg] = { pivot: [hx, HIP.y, sz * HIP.z], sx, sz };
    // 外展伺服：在機架端部裡面，軸沿前後方向，輸出盤伸出端框
    part(`servoA_${leg}`, 'servoA').box('servo', 40, 38, 20, sx * 176, HIP.y - 8, sz * HIP.z).cyl('alu', 10, 6, sx * 203, HIP.y, sz * HIP.z, 'x')
      .box('servo', 4, 50, 20, sx * 194, HIP.y - 8, sz * HIP.z);
    // 髖支架：貼著外展伺服輸出盤的立板＋托住擺動伺服的上下兩片
    part(`bracket_${leg}`, 'bracket', { leg, joint: 'ab' }).box('print', 5, 46, 64, sx * 208.5, HIP.y, sz * (HIP.z + 14))
      .box('print', 40, 4, 44, sx * 229, HIP.y + 13, sz * ZS).box('print', 40, 4, 44, sx * 229, HIP.y - 13, sz * ZS);
    part(`servoS_${leg}`, 'servoS', { leg, joint: 'ab' }).box('servo', 38, 20, 40, sx * 229, HIP.y, sz * ZS).cyl('alu', 10, 4, hx, HIP.y, sz * (ZS + 22));
    // 腿板：髖關節到輪心；輪馬達鎖在腿板上、靠近髖關節，小齒輪在腿板外側咬齒圈
    const my = R + GEAR.ring + GEAR.pinion;
    part(`leg_${leg}`, 'legp', { leg, joint: 'sw' })
      .box('carbon', 30, LEG + 34, 4, hx, R + LEG / 2, sz * ZL).box('carbon', 44, 34, 4, hx, my, sz * ZL).cyl('alu', 9, 10, hx, R, sz * (ZL + 7));
    part(`gearm_${leg}`, 'gearm', { leg, joint: 'sw' })
      .cyl('alu', 12.5, 52, hx, my, sz * (ZL - 28)).cyl('motor', 11, 14, hx, my, sz * (ZL - 61)).cyl('brass', GEAR.pinion, 6, hx, my, sz * (ZL + 6), 'z', 14);
    const zin = WZ - WW / 2;        // 輪子內側面
    part(`shroud_${leg}`, 'shroud', { leg, joint: 'sw', roll: true }).ring('carbon', 119, 110, WW - 6, hx, R, sz * WZ);
    const tire = part(`tire_${leg}`, 'tire', { leg, joint: 'sw', roll: true }).ring('rubber', 122, 119, WW, hx, R, sz * WZ);
    for (let k = 0; k < 36; k++) {
      const a = (k * 2 * Math.PI) / 36;
      tire.box('rubber', 3, 7, WW, hx + 123.5 * Math.cos(a), R + 123.5 * Math.sin(a), sz * WZ, a);
    }
    part(`ring_${leg}`, 'ring', { leg, joint: 'sw', roll: true }).ring('gear', GEAR.ring, GEAR.ring - 9, 6, hx, R, sz * (zin - 3));
    const spoke = part(`spoke_${leg}`, 'spoke', { leg, joint: 'sw', roll: true }).ring('print', 17, 9, 6, hx, R, sz * (WZ + WW / 2 - 6));
    for (let k = 0; k < 3; k++) {
      const a = (k * 2 * Math.PI) / 3 + Math.PI / 2;
      spoke.box('print', 96, 10, 5, hx + 63 * Math.cos(a), R + 63 * Math.sin(a), sz * (WZ + WW / 2 - 6), a);
    }
    part(`pmotor_${leg}`, 'pmotor', { leg, joint: 'sw' }).cyl('motor', 15, 18, hx, R, sz * (zin + 14)).cyl('alu', 3, 14, hx, R, sz * (zin + 28), 'z', 10);
    // 三葉槳：槳葉是略帶攻角的薄板，直徑 190
    const prop = part(`prop_${leg}`, 'prop', { leg, joint: 'sw', kind: 'prop' }).cyl('prop', 9, 9, hx, R, sz * WZ);
    for (let k = 0; k < 3; k++) prop.blade('prop', 84, 17, 1.8, -sz * 0.28, 50, (k * 2 * Math.PI) / 3, hx, R, sz * WZ);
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

// 質量：Table 1 的 5.6 kg 加上表外四項（Jetson、相機、電調、槳，推定）應該是論文說的「含全部元件約 6.0 kg」
const total = BOM.reduce((s, b) => s + b.mass, 0);
if (Math.abs(total - 6.0) > 0.01) throw new Error(`零件表合計 ${total.toFixed(3)} kg，應為 6.0`);
// 重心：每個零件表項目的質量平均分給它的組件，取組件中心；沒有畫出來的（線材）放在機架中心
const cg = [0, 0, 0];
BOM.forEach((b, i) => {
  const mine = outParts.filter((p) => p.b === i);
  if (!mine.length) { cg[1] += 300 * b.mass; return; }
  for (const p of mine) p.c.forEach((a, j) => { cg[j] += (a * b.mass) / mine.length; });
});
const cgOut = cg.map((a) => Math.round(a / total));

const bom = BOM.map(({ key, ...b }) => { const qty = outParts.filter((p) => p.b === bomIndex[key]).length || 1; return { ...b, qty, mass: +(b.mass / qty).toFixed(4) }; });
const dims = { R, AX, LEG, HIP, WW, WZ, CH, SKID, GEAR };
const car = {
  label: 'Morphobot', mass: +total.toFixed(2), cg: cgOut,
  size: { L: 2 * (AX + R), W: 2 * (WZ + WW / 2), H: CH.y1 },
  dims, hip: HIP, legs: LEGS,
  // 賽道模擬用：每個輪子當成一圈只有一個輪的「履帶」，胎面上每 30 mm 一個接觸點；hull 是同側前後輪外緣圍成的外形
  // leg／pivot：這個輪子掛在第幾條腿上（0 左前、1 左後、2 右前、3 右後）與髖關節的位置，四足步行時整個輪子繞髖關節擺
  tracks: [['l', 1], ['l', -1], ['r', 1], ['r', -1]].map(([side, sx], leg) => ({
    part: null, side, arm: null, leg, pivot: [sx * AX, HIP.y], circles: [[sx * AX, R, R - 5]], t: 3, lug: 2, w: WW, y: WZ, lug_pitch: 30,
    grouser: { poly: [[-6, 0], [6, 0], [5, 2], [-5, 2]], half: WW / 2 },
  })),
  hull: { circles: [[-AX, R, R], [AX, R, R]], t: 0, lug: 0 },
  layers: LAYERS, parts: outParts, bom, mats: MATS,
};
writeFileSync(new URL('web_m4.bin', OUT), Buffer.concat(blob));
writeFileSync(new URL('web_m4.json', OUT), JSON.stringify({ quant: Q, cars: { M4: car } }));
writeFileSync(new URL('m4_prims.json', OUT), JSON.stringify({ unit: 'mm', axes: 'x 前、y 上、z 右', dims, legs: LEGS,
  parts: parts.map((p) => ({ id: p.id, name: BOM[p.b].name, layer: p.layer, leg: p.leg ?? null, joint: p.joint ?? null })), mats: MATS, prims }));
console.log(`web_m4：${outParts.length} 個組件、${Math.round(tris)} 個三角形、${(off / 1024).toFixed(0)} KB；合計 ${total.toFixed(2)} kg；重心 ${cgOut.join(', ')} mm；外形 ${car.size.L}×${car.size.W}×${car.size.H}；基本形狀 ${prims.length} 個`);
