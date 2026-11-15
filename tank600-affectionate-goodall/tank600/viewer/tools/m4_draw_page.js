// M4 設計圖用的繪圖端（由 tools/m4_drawings.mjs 打包後在無頭瀏覽器裡執行）。
// 用展示頁同一份模型（src/models.js 的 buildCar）擺好形態，以正交投影畫成線圖或著色圖，回傳圖檔與投影資訊。
import * as THREE from 'three';
import { buildCar, POSES, DEFS } from '../src/models.js';

const MM = 0.001;
const def = DEFS.M4;
const mats = {};
const materialFor = (k) => (mats[k] ??= (() => {
  const [r, g, b, metalness, roughness] = def.mats[k];
  return new THREE.MeshStandardMaterial({ color: new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace), metalness: metalness * 0.5, roughness });
})());

let renderer;
// opts：pose（POSES 的 id）、q（覆寫形態欄位，例如 lift）、dir（鏡頭所在方向）、up、mmPerPx（每個像素代表幾 mm）、
//       mode 'line'｜'shade'、only（只畫符合的零件：函式字串 (meta) => bool）、explode（分解位移倍率）、pad（四周留白 mm）
function render(opts) {
  const car = buildCar('M4', materialFor);
  const q = { ...POSES.find((p) => p.id === (opts.pose || 'ugv')), ...(opts.q || {}) };
  car.setPose(q, 0.013);
  const only = opts.only ? new Function('m', `return (${opts.only})(m)`) : null;
  for (const p of car.parts) {
    if (only && !only(p.meta)) p.mesh.visible = false;
    if (opts.explode) p.mesh.position.copy(p.home).addScaledVector(p.exVec, opts.explode);
  }
  const scene = new THREE.Scene();
  scene.add(car.root);
  car.root.updateMatrixWorld(true);

  const back = new THREE.Vector3(...opts.dir).normalize();
  const up0 = new THREE.Vector3(...(opts.up || [0, 1, 0]));
  const right = new THREE.Vector3().crossVectors(up0, back).normalize();
  const up = new THREE.Vector3().crossVectors(back, right).normalize();
  // 投影後的範圍（逐頂點）
  let u0 = 1e9; let u1 = -1e9; let v0 = 1e9; let v1 = -1e9;
  const P = new THREE.Vector3();
  const centers = [];
  for (const p of car.parts) {
    if (!p.mesh.visible) continue;
    let cu = 0; let cv = 0; let n = 0;
    p.mesh.traverse((o) => {
      if (!o.isMesh) return;
      const a = o.geometry.attributes.position;
      for (let i = 0; i < a.count; i += 3) {
        P.fromBufferAttribute(a, i).applyMatrix4(o.matrixWorld);
        const u = P.dot(right) / MM; const v = P.dot(up) / MM;
        if (u < u0) u0 = u; if (u > u1) u1 = u; if (v < v0) v0 = v; if (v > v1) v1 = v;
        cu += u; cv += v; n++;
      }
    });
    centers.push({ id: p.meta.id, b: p.meta.b, u: cu / n, v: cv / n });
  }
  const pad = opts.pad ?? 6;
  u0 -= pad; u1 += pad; v0 -= pad; v1 += pad;
  const s = opts.mmPerPx;
  const w = Math.ceil((u1 - u0) / s);
  const h = Math.ceil((v1 - v0) / s);
  u1 = u0 + w * s; v1 = v0 + h * s;
  const cam = new THREE.OrthographicCamera(u0 * MM, u1 * MM, v1 * MM, v0 * MM, 0.01, 20);
  cam.position.copy(back).multiplyScalar(8);
  cam.up.copy(up);
  cam.lookAt(0, 0, 0);
  cam.updateMatrixWorld(true);

  renderer ??= new THREE.WebGLRenderer({ antialias: opts.mode === 'shade', alpha: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.setSize(w, h, false);
  renderer.setClearColor(0x000000, 0);
  const out = document.createElement('canvas');
  out.width = w; out.height = h;
  const ctx = out.getContext('2d');

  if (opts.mode === 'shade') {
    scene.add(new THREE.HemisphereLight(0xffffff, 0x8a9096, 2.2));
    const key = new THREE.DirectionalLight(0xffffff, 2.4);
    key.position.copy(back).multiplyScalar(3).add(up.clone().multiplyScalar(4)).add(right.clone().multiplyScalar(-2));
    scene.add(key);
    renderer.setRenderTarget(null);
    renderer.render(scene, cam);
    ctx.drawImage(renderer.domElement, 0, 0);
  } else {
    const rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.UnsignedByteType });
    const grab = () => { const px = new Uint8Array(w * h * 4); renderer.setRenderTarget(rt); renderer.clear(); renderer.render(scene, cam); renderer.readRenderTargetPixels(rt, 0, 0, w, h, px); return px; };
    scene.overrideMaterial = new THREE.MeshNormalMaterial();
    const nrm = grab();
    scene.overrideMaterial = null;
    let id = 1;
    const tone = [];
    car.root.traverse((o) => {
      if (!o.isMesh) return;
      const c = o.material.color; tone[id] = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
      o.material = new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(((id >> 16) & 255) / 255, ((id >> 8) & 255) / 255, (id & 255) / 255, THREE.LinearSRGBColorSpace) });
      id += 1;
    });
    const ids = grab();
    renderer.setRenderTarget(null);
    rt.dispose();
    const img = ctx.createImageData(w, h);
    const D = img.data;
    const idAt = (i) => (ids[i + 3] ? (ids[i] << 16) | (ids[i + 1] << 8) | ids[i + 2] : 0);
    const nd = (i, j) => Math.abs(nrm[i] - nrm[j]) + Math.abs(nrm[i + 1] - nrm[j + 1]) + Math.abs(nrm[i + 2] - nrm[j + 2]);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;                       // 讀回來的像素是由下往上
      const o = ((h - 1 - y) * w + x) * 4;
      const a = idAt(i);
      const r = x + 1 < w ? idAt(i + 4) : 0;
      const d = y > 0 ? idAt(i - w * 4) : 0;
      let edge = 0;
      if (a !== r || a !== d) edge = a === 0 || r === 0 || d === 0 ? 2 : 1;
      else if (a && ((x + 1 < w && nd(i, i + 4) > 70) || (y > 0 && nd(i, i - w * 4) > 70))) edge = 1;
      if (edge) { D[o] = D[o + 1] = D[o + 2] = edge === 2 ? 0 : 40; D[o + 3] = 255; if (edge === 2 && x > 0) { D[o - 4] = D[o - 3] = D[o - 2] = 0; D[o - 1] = 255; } }
      else if (a) { const t = opts.tint ? 255 - Math.round((1 - Math.min(1, tone[a] * 3)) * 26) : 255; D[o] = D[o + 1] = D[o + 2] = t; D[o + 3] = 255; }
    }
    ctx.putImageData(img, 0, 0);
  }
  return { url: out.toDataURL('image/png'), w, h, u0, v0, mmPerPx: s, parts: centers };
}

window.M4 = { render, def, POSES };
