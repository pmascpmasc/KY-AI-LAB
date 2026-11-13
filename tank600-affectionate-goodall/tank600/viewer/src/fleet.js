// TANK600-R 柴油款／電動款：賽道模式用的輕量模型與模擬參數。
// 網格來自 tank600r/cad/web_mesh.py（兩款共用的零件只存一份），第一次選到 R 車時才解碼。

import * as THREE from 'three';
import BIN from '../../../tank600r/out/web_mesh.bin';
import META from '../../../tank600r/out/web_mesh.json';
import SIM_D from '../../../tank600r/out/sim_D.json';
import SIM_E from '../../../tank600r/out/sim_E.json';

const car = (P, zh) => ({
  id: `R${P.variant}`, name: `TANK600-R${P.variant} ${zh}`, title: `TANK600-R${P.variant}`, kicker: `自主越障割草機 · ${zh}`, P,
  notes: { step: '前惰輪軸心抬高到 300 mm', grade: '沿用原機規格的行走坡度', cg: `${P.mass_kg} kg，各零件估重加總`, belly: '刀盤、電池托盤、馬達、前保險桿取最低' },
  note: `重心由模型各零件的估計重量加總而得（${P.mass_kg} kg）；各關地面的摩擦係數是假設值，不是實測，其中樓梯取 0.9（橡膠履齒卡住階緣）。`
    + `車速平地 ${P.v_max.toFixed(2)} m/s，障礙上 0.25 m/s。`
    + (P.tilt_limit_deg ? `柴油引擎靠飛濺潤滑，允許傾角假設為 ${P.tilt_limit_deg}°，車身傾角超過時判為有風險。` : ''),
});
export const R_CARS = [car(SIM_D, '柴油款'), car(SIM_E, '電動款')];

let sets = null;
function decode() {
  if (sets) return sets;
  const bytes = Uint8Array.from(atob(BIN), (c) => c.charCodeAt(0));
  const dv = new DataView(bytes.buffer);
  const k = 0.001 / META.quant;                       // 位置：int16，單位 1/quant mm → 公尺
  const mats = {};
  const material = (key) => (mats[key] ??= (() => {
    const [r, g, b, metalness, roughness, a] = META.mats[key];
    return new THREE.MeshStandardMaterial({ color: new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace), metalness, roughness, transparent: a < 1, opacity: a, depthWrite: a >= 0.5 });
  })());
  sets = {};
  for (const [name, groups] of Object.entries(META.sets)) {
    sets[name] = groups.map((g) => {
      const pos = new Float32Array(g.nv * 3);
      const nor = new Float32Array(g.nv * 3);
      for (let i = 0, o = g.off; i < g.nv; i++, o += 8) {
        for (let j = 0; j < 3; j++) pos[3 * i + j] = dv.getInt16(o + 2 * j, true) * k;
        let x = dv.getInt8(o + 6) / 127;              // 法線：八面體編碼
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
      return { geo, mat: material(g.mat), rides: g.rides, solid: META.mats[g.mat][5] >= 0.5 };
    });
  }
  return sets;
}

// 回傳 { group, ride }：group 是整台車（原點在地面、履帶接地段中心），ride 裝隨刀盤升降的零件。
export function buildCar(variant) {
  const s = decode();
  const group = new THREE.Group();
  const ride = new THREE.Group();
  group.rotation.order = 'YZX';
  group.add(ride);
  for (const g of [...s.common, ...s[variant]]) {
    const m = new THREE.Mesh(g.geo, g.mat);
    m.castShadow = g.solid;
    m.receiveShadow = true;
    (g.rides ? ride : group).add(m);
  }
  return { group, ride };
}
