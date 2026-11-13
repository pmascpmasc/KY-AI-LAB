// 把頁面裡的車輛模型轉成 GLB，再包成 zip。
// 發佈平台不能代管 .step／.glb／.blend，下載功能也只收 zip 這類副檔名，所以由頁面用自己內嵌的模型現場產生。
import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// 履齒是 InstancedMesh；不少軟體不認得 glTF 的實例化擴充，匯出前攤平成一般網格
function flatten(root) {
  const list = [];
  root.traverse((o) => { if (o.isInstancedMesh) list.push(o); });
  const m = new THREE.Matrix4();
  for (const im of list) {
    const gs = [];
    for (let i = 0; i < im.count; i++) { im.getMatrixAt(i, m); gs.push(im.geometry.clone().applyMatrix4(m)); }
    const mesh = new THREE.Mesh(mergeGeometries(gs), im.material);
    mesh.name = im.name || '履齒';
    mesh.position.copy(im.position); mesh.quaternion.copy(im.quaternion); mesh.scale.copy(im.scale);
    im.parent.add(mesh);
    im.parent.remove(im);
  }
}

// model：buildCar() 做出來、沒有放進場景的新模型（組裝完成的姿態）。回傳 GLB 的 ArrayBuffer。
export async function carGlb(model, name) {
  model.root.name = name;
  // 節點用零件表的名稱；每個零件原本各有一份材質（為了單獨打亮），匯出時相同的併成一個
  model.parts.forEach((p, i) => { const meta = model.def.parts[i]; p.mesh.name = model.def.bom?.[meta.b]?.name || meta.id || `part_${i}`; });
  const mats = new Map();
  model.root.traverse((o) => {
    if (!o.isMesh) return;
    const m = o.material;
    const key = [m.type, m.color.getHexString(), m.roughness, m.metalness, m.opacity, m.transparent, m.emissive?.getHexString(), m.emissiveIntensity, m.clearcoat, m.map?.uuid].join('|');
    if (!mats.has(key)) { m.name ||= `材質 ${mats.size + 1}`; mats.set(key, m); }
    o.material = mats.get(key);
  });
  flatten(model.root);
  model.root.updateMatrixWorld(true);
  return new GLTFExporter().parseAsync(model.root, { binary: true, onlyVisible: true });
}

const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
function crc32(u8) {
  let c = 0xffffffff;
  for (let i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// 不壓縮的 zip。files：[{ name, data: Uint8Array }]
export function zipStore(files) {
  const enc = new TextEncoder();
  const body = [];
  const central = [];
  let off = 0;
  for (const f of files) {
    const nm = enc.encode(f.name);
    const crc = crc32(f.data);
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true);      // 檔名是 UTF-8
    lh.setUint16(12, 0x21, true);                                                                      // 日期欄填 1980-01-01
    lh.setUint32(14, crc, true); lh.setUint32(18, f.data.length, true); lh.setUint32(22, f.data.length, true); lh.setUint16(26, nm.length, true);
    body.push(lh.buffer, nm, f.data);
    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true); ch.setUint16(14, 0x21, true);
    ch.setUint32(16, crc, true); ch.setUint32(20, f.data.length, true); ch.setUint32(24, f.data.length, true); ch.setUint16(28, nm.length, true); ch.setUint32(42, off, true);
    central.push(ch.buffer, nm);
    off += 30 + nm.length + f.data.length;
  }
  const size = central.reduce((a, b) => a + b.byteLength, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true); end.setUint32(12, size, true); end.setUint32(16, off, true);
  return new Blob([...body, ...central, end.buffer], { type: 'application/zip' });
}
