// KY ROVER-01 圖冊：A3 橫式，一頁一張。總組立、配置圖、每種零件一頁（三視圖、外形尺寸、孔位表）、電路圖、線束表、零件總表。
// 視圖由 parts.js 的同一份模型以正投影算出（第三角法），尺寸數字由模型外框與孔位資料計算，不是從圖上量的。
import * as THREE from 'three';
import { buildRover, DESIGNS, LAYERS } from './parts.js';
import { partDims } from './dims.js';

const design = new URLSearchParams(location.search).get('design') in DESIGNS ? new URLSearchParams(location.search).get('design') : 'concept';
const D = DESIGNS[design], CODE = design === 'concept' ? 'C' : 'S', DATE = '2026-11-12';
const rover = buildRover(design, { bake: true }); rover.root.updateMatrixWorld(true);
const INV = rover.root.matrixWorld.clone().invert();
const V = a => new THREE.Vector3(...a), f1 = v => { const r = Math.round(v * 10) / 10; return Number.isInteger(r) ? String(r) : r.toFixed(1); };
const esc = s => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

// ---------------- 正投影算圖 ----------------
const PX = 7; // 每 mm 紙面的像素
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); renderer.setPixelRatio(1);
const fillMat = new THREE.MeshLambertMaterial({ color: 0xf3f4f6, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1, side: THREE.DoubleSide });
const lineMat = new THREE.LineBasicMaterial({ color: 0x14171b });
const hullMat = new THREE.ShaderMaterial({ uniforms: { t: { value: 0.3 } }, side: THREE.BackSide, vertexShader: 'uniform float t; void main(){ gl_Position = projectionMatrix * modelViewMatrix * vec4(position + normal * t, 1.0); }', fragmentShader: 'void main(){ gl_FragColor = vec4(0.08, 0.09, 0.11, 1.0); }' });
const edgeCache = new Map(), cam = new THREE.OrthographicCamera(), sun = new THREE.DirectionalLight(0xffffff, 1.5);
const VIEWS = { front: { r: [1, 0, 0], u: [0, 1, 0], d: [0, 0, -1] }, top: { r: [1, 0, 0], u: [0, 0, -1], d: [0, -1, 0] }, right: { r: [0, 0, -1], u: [0, 1, 0], d: [-1, 0, 0] } };
{ const d = V([-0.62, -0.5, -0.6]).normalize(), r = d.clone().cross(V([0, 1, 0])).normalize(), u = r.clone().cross(d); VIEWS.iso = { r: r.toArray(), u: u.toArray(), d: d.toArray() }; }

function makeScene(items) { // items: parts.js 的零件；回傳只含這些零件的灰階場景（車體 mm 座標）
  const sc = new THREE.Scene(); sc.background = new THREE.Color(0xffffff); sc.add(new THREE.AmbientLight(0xffffff, 1.9), sun);
  for (const p of items) {
    const c = p.obj.clone(true); c.matrixAutoUpdate = false; c.matrix.copy(INV).multiply(p.obj.matrixWorld); sc.add(c);
    const ms = []; c.traverse(o => { if (o.isMesh) ms.push(o); });
    for (const o of ms) {
      if (o.material.map) { o.visible = false; continue; }
      o.material = fillMat;
      let e = edgeCache.get(o.geometry); if (!e) edgeCache.set(o.geometry, e = new THREE.EdgesGeometry(o.geometry, 32));
      o.add(new THREE.LineSegments(e, lineMat), new THREE.Mesh(o.geometry, hullMat));
    }
  }
  sc.updateMatrixWorld(true); sc.userData.box = new THREE.Box3().setFromObject(sc); return sc;
}
function renderView(sc, view, k, mg = 3, box = sc.userData.box) { // k：紙面 mm／模型 mm
  const r = V(view.r), u = V(view.u), d = V(view.d), lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (let i = 0; i < 8; i++) { const c = V([i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z]); [r, u, d].forEach((ax, j) => { const t = c.dot(ax); lo[j] = Math.min(lo[j], t); hi[j] = Math.max(hi[j], t); }); }
  const W = (hi[0] - lo[0]) * k + 2 * mg, H = (hi[1] - lo[1]) * k + 2 * mg;
  renderer.setSize(Math.ceil(W * PX), Math.ceil(H * PX), false);
  Object.assign(cam, { left: lo[0] - mg / k, right: hi[0] + mg / k, top: hi[1] + mg / k, bottom: lo[1] - mg / k, near: 1, far: hi[2] - lo[2] + 6000 });
  cam.position.copy(d).multiplyScalar(lo[2] - 3000); cam.up.copy(u); cam.lookAt(cam.position.clone().add(d)); cam.updateProjectionMatrix();
  hullMat.uniforms.t.value = 0.2 / k; sun.position.copy(d).multiplyScalar(-1).addScaledVector(u, 0.5).addScaledVector(r, -0.35);
  renderer.render(sc, cam);
  return { url: renderer.domElement.toDataURL('image/png'), W, H, mg, k, w: (hi[0] - lo[0]) * k, h: (hi[1] - lo[1]) * k, sw: hi[0] - lo[0], sh: hi[1] - lo[1],
    map: p => [(p.dot(r) - lo[0]) * k, (hi[1] - p.dot(u)) * k], uv: p => [p.dot(r) - lo[0], p.dot(u) - lo[1]] };
}

// ---------------- 圖紙元件 ----------------
const img = (v, x, y) => `<img src="${v.url}" style="left:${x - v.mg}mm;top:${y - v.mg}mm;width:${v.W}mm;height:${v.H}mm" alt="">`; // (x, y)：模型外框左上角在紙面的位置
const arrow = (x, y, dx, dy) => `<path class="a" d="M${x} ${y}l${dx * 2.4 - dy * 0.55} ${dy * 2.4 + dx * 0.55}l${dy * 1.1} ${-dx * 1.1}z"/>`;
const dimH = (x1, x2, y, e1, e2, t) => `<path class="d" d="M${x1} ${e1}V${y + Math.sign(y - e1) * 1.5}M${x2} ${e2}V${y + Math.sign(y - e2) * 1.5}M${x1} ${y}H${x2}"/>${arrow(x1, y, 1, 0)}${arrow(x2, y, -1, 0)}<text class="dt" x="${(x1 + x2) / 2}" y="${y - 0.9}" text-anchor="middle">${t}</text>`;
const dimV = (y1, y2, x, e1, e2, t) => `<path class="d" d="M${e1} ${y1}H${x + Math.sign(x - e1) * 1.5}M${e2} ${y2}H${x + Math.sign(x - e2) * 1.5}M${x} ${y1}V${y2}"/>${arrow(x, y1, 0, 1)}${arrow(x, y2, 0, -1)}<text class="dt" transform="translate(${x - 0.9} ${(y1 + y2) / 2}) rotate(-90)" text-anchor="middle">${t}</text>`;
const lab = (x, y, t, cls = 'vt', anchor = 'start') => `<text class="${cls}" x="${x}" y="${y}" text-anchor="${anchor}">${esc(t)}</text>`;
const SCALES = [[5, '5:1'], [2, '2:1'], [1, '1:1'], [0.5, '1:2'], [0.2, '1:5'], [0.1, '1:10'], [0.05, '1:20']];
const sheets = [];
function sheet({ title, no, scale = '—', mat = '', qty = '', mass = '', body = '', svg = '' }) {
  sheets.push(n => `<section class="sheet"><div class="frame"></div>${body}<svg class="ov" viewBox="0 0 420 297">${svg}</svg>
<table class="tb"><tr><td class="k">名稱</td><td class="big" colspan="3">${esc(title)}</td><td class="k">圖號</td><td class="mono">KY01-${CODE}-${no}</td></tr>
<tr><td class="k">材料／規格</td><td colspan="3" class="sm">${esc(mat)}</td><td class="k">比例</td><td class="mono">${scale}</td></tr>
<tr><td class="k">數量</td><td class="mono">${qty}</td><td class="k">質量（估）</td><td class="mono">${mass}</td><td class="k">頁次</td><td class="mono">${n} / ${sheets.length}</td></tr>
<tr><td class="k">專案</td><td colspan="3">KY ROVER-01 自主越野車・${D.label}（臂 ${D.F}／軸距 ${2 * D.a}）</td><td class="k">日期</td><td class="mono">${DATE}</td></tr>
<tr><td colspan="6" class="warn">概念級圖面：單位 mm，第三角法。尺寸由模型參數計算，未經強度計算、公差設計與干涉檢查，不可直接作為加工圖。</td></tr></table></section>`);
}

// 三視圖：俯視在上、前視（車體側面）在下、右視在右。回傳 HTML、SVG 與各視圖的座標換算
function threeView(sc, { ax = 36, ay = 26, maxW = 262, gap = 26, overall = true, only } = {}) {
  const s = sc.userData.box.getSize(new THREE.Vector3());
  const fit = k => { const w = ax + (s.x + s.z) * k + gap + 8, h = ay + (s.z + s.y) * k + gap + 14; return w <= maxW + 14 && h <= (ax + s.x * k + gap + s.z * k < 222 ? 280 : 240); };
  const [k, sname] = SCALES.find(([kk]) => fit(kk)) || SCALES.at(-1);
  const top = renderView(sc, VIEWS.top, k), front = renderView(sc, VIEWS.front, k), right = renderView(sc, VIEWS.right, k);
  const P = { top: [ax, ay], front: [ax, ay + s.z * k + gap], right: [ax + s.x * k + gap, ay + s.z * k + gap] }, vs = { top, front, right };
  const at = (name, p) => { const [x, y] = vs[name].map(p); return [P[name][0] + x, P[name][1] + y]; };
  let body = '', svg = '';
  for (const n of ['top', 'front', 'right']) { body += img(vs[n], ...P[n]); svg += lab(P[n][0], P[n][1] - 4.5, { top: '俯視', front: '前視', right: '右視' }[n], 'cap'); }
  if (overall) {
    const [fx, fy] = P.front, [tx, ty] = P.top;
    svg += dimH(fx, fx + s.x * k, fy + s.y * k + 9, fy + s.y * k + 1, fy + s.y * k + 1, f1(s.x)) + dimV(fy, fy + s.y * k, fx - 9, fx - 1, fx - 1, f1(s.y)) + dimV(ty, ty + s.z * k, tx - 9, tx - 1, tx - 1, f1(s.z));
  }
  return { body, svg, k, sname, s, at, P, vs };
}
const wrap = (t, n) => { const out = []; let cur = '', w = 0; for (const ch of String(t)) { const cw = ch.charCodeAt(0) > 255 ? 1 : 0.56; if (w + cw > n) { out.push(cur); cur = ''; w = 0; } cur += ch; w += cw; } if (cur) out.push(cur); return out; };

// ---------------- 零件分組（同零件表） ----------------
const groups = []; { const m = new Map(); for (const p of rover.parts) { const key = p.L + '|' + p.n + '|' + p.spec; if (!m.has(key)) { m.set(key, { ...p, qty: 0, items: [] }); groups.push(m.get(key)); } const g = m.get(key); g.qty++; g.items.push(p); } }
const seq = new Map(); groups.forEach(g => { const i = (seq.get(g.L) || 0) + 1; seq.set(g.L, i); g.no = `${String(g.L + 1).padStart(2, '0')}${String(i).padStart(2, '0')}`; });
const drawn = groups.filter(g => g.L <= 10);

// ---------------- 1 封面與圖紙目錄 ----------------
const indexRows = [];
sheet({ title: '封面與圖紙目錄', no: '000', body: `<div class="cover"><h1>KY ROVER-01 自主越野車</h1><h2>設計圖冊・${D.label}（履帶臂 ${D.F} mm／主履帶軸距 ${2 * D.a} mm）</h2>
<p>${rover.parts.length} 件、${groups.length} 種零件，估計質量 ${rover.mass.toFixed(0)} kg，估計重心：軸距中點${rover.cg.x >= 0 ? '前' : '後'} ${Math.abs(rover.cg.x).toFixed(0)} mm、軸線上方 ${rover.cg.y.toFixed(0)} mm。</p>
<p>座標：x 向前、y 向上、z 向右，原點在前後軸線中點。零件圖的視圖方向與裝在車上的方向相同；左右對稱件只畫一件。</p>
<p>加工件的零件圖附尺寸與公差表：未注尺寸依 ISO 2768-mK（折彎件 -cL），配合依 ISO 286（軸承座孔 H7、軸承軸頸 k6、鎖緊套與帶輪座 h6／h7），未注倒角 C0.5。採購件只標外形包絡，細部依型錄。</p></div><div class="idx" id="idx"></div>` });

// ---------------- 2 總組立 ----------------
{ const all = makeScene(rover.parts.filter(p => p.L !== 11)), tv = threeView(all, { maxW: 392 }), iso = renderView(all, VIEWS.iso, 0.07);
  sheet({ title: '總組立三視圖', no: '001', scale: tv.sname, qty: 1, mass: rover.mass.toFixed(0) + ' kg', mat: '外形包絡：臂伸直。高度含天線。', body: tv.body + img(iso, 290, 150), svg: tv.svg + lab(290, 146, '等角視', 'cap') });
  indexRows.push(['001', '總組立三視圖']);
  const a = D.a, F = D.F, k = 0.2, side = renderView(all, VIEWS.front, k), X = 62, Y = 40, g = (x, y) => { const [u, v] = side.map(V([x, y, 0])); return [X + u, Y + v]; };
  let s = lab(X, Y - 6, '側視（右側）', 'cap'); const gy = g(0, -105)[1], y1 = gy + 12, y2 = gy + 22, y3 = gy + 32, xs = [-a - F, -a, a, a + F].map(x => g(x, 0)[0]);
  s += `<path class="c" d="M${X - 20} ${gy}H${X + side.w + 20}"/><path class="cl" d="M${xs[0] - 6} ${g(0, 0)[1]}H${xs[3] + 6}"/>`;
  s += dimH(xs[0], xs[1], y1, g(0, 0)[1], g(0, 0)[1], F) + dimH(xs[1], xs[2], y1, g(0, 0)[1], g(0, 0)[1], 2 * a) + dimH(xs[2], xs[3], y1, g(0, 0)[1], g(0, 0)[1], F);
  s += dimH(g(-a - F - 65.5, 0)[0], g(a + F + 65.5, 0)[0], y2, gy, gy, 2 * a + 2 * F + 131) + dimH(g(rover.XR, 0)[0], g(rover.XF, 0)[0], y3, g(0, -35)[1], g(0, -35)[1], `車體 ${rover.XF - rover.XR}`);
  const xl = g(-a - F - 65.5, 0)[0] - 12, xr = g(a + F + 65.5, 0)[0] + 12;
  s += dimV(g(0, 250)[1], gy, xl, g(rover.XR, 0)[0], xl + 10, '355（甲板）') + dimV(g(0, 338)[1], gy, xl - 12, g(a - 120, 0)[0], xl + 10, '443（光達頂）') + dimV(g(0, 550)[1], gy, xl - 24, g(-a - 105, 0)[0], xl + 10, '655（天線頂）');
  s += dimV(g(0, -35)[1], gy, xr, g(rover.XF, 0)[0], xr - 10, '70') + dimV(g(0, 105)[1], gy, xr + 12, g(a, 0)[0], xr - 10, 'Ø210') + lab(xr - 6, gy + 5, '護底罩處離地 39', 'vt');
  s += lab(g(a + F, 0)[0] + 2, g(0, 75)[1], '臂尖輪 Ø131', 'vt') + lab(X, y3 + 12, '臂擺幅 ±70°（以前後軸為中心），臂只輔助越障、不單獨撐車。主輪與臂根輪外徑 Ø210（含履帶），臂尖輪 Ø131。', 'vt');
  sheet({ title: '總組立側視與主要尺寸', no: '002', scale: '1:5', qty: 1, mat: `臂長 ${F}、軸距 ${2 * a}、全長 ${2 * a + 2 * F + 131}（臂伸直）`, body: img(side, X, Y), svg: s }); indexRows.push(['002', '總組立側視與主要尺寸']);
  const top = renderView(all, VIEWS.top, k), TX = 62, TY = 34, h = (x, z) => { const [u, v] = top.map(V([x, 0, z])); return [TX + u, TY + v]; };
  const zm = all.userData.box.max.z; let t = lab(TX, TY - 6, '俯視', 'cap'); const bx = h(a + F + 65.5, 0)[0], lx = h(-a - F - 65.5, 0)[0];
  t += dimV(h(0, -zm)[1], h(0, zm)[1], lx - 12, lx, lx, f1(2 * zm)) + dimV(h(0, -300)[1], h(0, 300)[1], bx + 12, h(a + 60, 0)[0], h(a + 60, 0)[0], '600（上蓋）') + dimV(h(0, -240)[1], h(0, 240)[1], bx + 24, h(a, 0)[0], h(a, 0)[0], '480（主履帶中心距）') + dimV(h(0, -350)[1], h(0, 350)[1], bx + 36, h(a + F, 0)[0], h(a + F, 0)[0], '700（臂中心距）');
  t += dimH(lx, bx, h(0, zm)[1] + 12, h(0, 385)[1], h(0, 385)[1], 2 * a + 2 * F + 131) + dimH(h(-a, 0)[0], h(a, 0)[0], h(0, zm)[1] + 22, h(0, 290)[1], h(0, 290)[1], 2 * a);
  t += lab(TX, h(0, zm)[1] + 34, '主履帶寬 100、臂履帶寬 70、車腹內寬 358（兩側板內面）', 'vt');
  sheet({ title: '總組立俯視與寬度尺寸', no: '003', scale: '1:5', qty: 1, mat: `全寬 ${f1(2 * zm)}（含臂軸鎖緊套螺栓頭；原設計圖 822 量到輪轂蓋）`, body: img(top, TX, TY), svg: t }); indexRows.push(['003', '總組立俯視與寬度尺寸']);
}

// ---------------- 3 配置圖（俯視加件號） ----------------
function layoutSheet(title, no, show, balloonL, note) {
  const sc = makeScene(rover.parts.filter(show)), k = 0.2, top = renderView(sc, VIEWS.top, k), X = 24, Y = 30; let s = lab(X, Y - 6, '俯視', 'cap'), list = '';
  const gs = groups.filter(g => balloonL.includes(g.L) && g.items.some(show));
  gs.forEach((g, i) => { for (const p of g.items) { const c = new THREE.Box3().setFromObject(p.obj).getCenter(new THREE.Vector3()).applyMatrix4(INV), [u, v] = top.map(c); s += `<circle class="bl" cx="${X + u}" cy="${Y + v}" r="2.5"/><text class="bt" x="${X + u}" y="${Y + v + 1}" text-anchor="middle">${i + 1}</text>`; }
    list += `<tr><td class="mono">${i + 1}</td><td>${esc(g.n)}</td><td class="mono">×${g.qty}</td><td class="mono">${g.no}</td></tr>`; });
  sheet({ title, no, scale: '1:5', mat: note, body: img(top, X, Y) + `<div class="legend"><table><tr><th>件號</th><th>名稱</th><th>數量</th><th>零件圖</th></tr>${list}</table></div>`, svg: s }); indexRows.push([no, title]);
}
layoutSheet('車腹配置圖', '010', p => (p.L <= 4 && p.n !== '甲板底板') || p.L === 5 && /輪$|惰輪/.test(p.n), [1, 2, 3, 4], '拿掉甲板底板以上，顯示車腹內的軸系、致動、驅動與電池');
layoutSheet('甲板電控配置圖', '011', p => p.L === 8 || p.L === 11 || p.n === '甲板底板', [8], '拿掉外殼，顯示甲板底板上的電控與線束走線（示意路徑）');

// ---------------- 4 零件圖：每種零件一頁 ----------------
for (const g of drawn) {
  const p = g.items[0], sc = makeScene([p]), tv = threeView(sc), rel = INV.clone().multiply(p.obj.matrixWorld), box = sc.userData.box;
  const isoK = Math.min(118 / (tv.s.x + tv.s.z), 80 / (tv.s.y + (tv.s.x + tv.s.z) * 0.6)) * 0.95, iso = renderView(sc, VIEWS.iso, isoK);
  let svg = tv.svg + lab(286, 20, '等角視', 'cap'), rows = '';
  const dm = g.src === '加工' ? partDims(g, D) : null, holTol = size => (dm?.hol || []).find(([pre]) => size.startsWith(pre)) || [, 'ISO 2768-m', ''];
  if (g.src === '加工' && g.feat.length) { // 孔位表：依大小分組，座標從該視圖外框左下角量起
    const fs = []; for (const f of g.feat) { const pt = f.p.clone().applyMatrix4(rel), n = f.n.clone().transformDirection(rel), ax = ['x', 'y', 'z'][[Math.abs(n.x), Math.abs(n.y), Math.abs(n.z)].indexOf(Math.max(Math.abs(n.x), Math.abs(n.y), Math.abs(n.z)))];
      const view = { x: 'right', y: 'top', z: 'front' }[ax], vd = VIEWS[view], size = f.t === 'c' ? `Ø${f1(2 * f.r)}` : (() => { const u = f.u.clone().transformDirection(rel).multiplyScalar(f.u.length()), v = f.v.clone().transformDirection(rel).multiplyScalar(f.v.length()), R = V(vd.r); const w = Math.abs(u.dot(R)) > Math.abs(v.dot(R)) ? [f.u.length(), f.v.length()] : [f.v.length(), f.u.length()]; return `長孔 ${f1(w[0])}×${f1(w[1])} R${f1(f.cr)}`; })();
      const [u, v] = tv.vs[view].uv(pt), key = view + size, id = `${f1(u)},${f1(v)}`; let grp = fs.find(x => x.key === key); if (!grp) fs.push(grp = { key, view, size, pts: [], ids: new Set() });
      if (!grp.ids.has(id)) { grp.ids.add(id); grp.pts.push([u, v, tv.at(view, pt)]); } }
    fs.sort((x, y) => x.view.localeCompare(y.view));
    fs.forEach((grp, i) => { const L = String.fromCharCode(65 + i % 26) + (i >= 26 ? "'" : ''); for (const [, , [x, y]] of grp.pts) svg += `<text class="hl" x="${x + 0.8}" y="${y - 0.8}">${L}</text><circle class="hd" cx="${x}" cy="${y}" r="0.35"/>`;
      const [, tol, use] = holTol(grp.size);
      rows += `<tr><td class="mono">${L}</td><td class="mono">${grp.size}</td><td class="mono">${tol}</td><td>${use}</td><td class="mono">×${grp.pts.length}</td><td>${{ top: '俯視', front: '前視', right: '右視' }[grp.view]}</td><td class="mono xy">${grp.pts.slice(0, 12).map(q => `(${f1(q[0])}, ${f1(q[1])})`).join(' ')}${grp.pts.length > 12 ? ' …' : ''}</td></tr>`; });
  }
  const c = box.getCenter(new THREE.Vector3());
  if (dm?.plate) { // 板件：在垂直板厚的視圖標板厚與外轉角半徑
    const view = tv.s.x <= tv.s.y && tv.s.x <= tv.s.z ? 'right' : tv.s.y <= tv.s.z ? 'top' : 'front', [x0, y0] = tv.P[view], x1 = x0 + tv.vs[view].w;
    svg += lab(x0 + 16, y0 - 4.5, `板厚 t${dm.plate.t}`, 'vt');
    if (dm.plate.rn) svg += `<path class="d" d="M${x1 - 0.4} ${y0 + 0.4}L${x1 + 5} ${y0 - 4}h3"/>` + `<text class="dt" x="${x1 + 8.6}" y="${y0 - 3.1}">${dm.plate.rn}×R${dm.plate.r}</text>`;
  }
  if (dm?.steps) { // 車削件：在右視圖標各段直徑與長度鏈（軸線沿 z）
    const sg = Math.abs(c.z) < 1 ? 1 : Math.sign(c.z), [, ry] = tv.P.right, yb = ry + tv.vs.right.h, X = z => tv.at('right', V([c.x, c.y, z * sg]))[0];
    dm.steps.forEach((st, i) => { const xm = (X(st.z0) + X(st.z1)) / 2, yt = tv.at('right', V([c.x, c.y + st.d / 2, 0]))[1], ty = ry - 10 - (i % 2) * 4.5;
      svg += `<path class="d" d="M${xm} ${yt}V${ty + 1}"/>` + arrow(xm, yt, 0, -1) + `<text class="dt" x="${xm}" y="${ty}" text-anchor="middle">Ø${st.d} ${st.tol}</text>`;
      svg += dimH(Math.min(X(st.z0), X(st.z1)), Math.max(X(st.z0), X(st.z1)), yb + 9, yb + 1, yb + 1, f1(Math.abs(st.z1 - st.z0))); });
    if (dm.steps.length > 1) { const zs = dm.steps.flatMap(st => [X(st.z0), X(st.z1)]); svg += dimH(Math.min(...zs), Math.max(...zs), yb + 18, yb + 10, yb + 10, f1(Math.max(...dm.steps.map(st => st.z1)) - Math.min(...dm.steps.map(st => st.z0)))); }
    if (dm.keyway) svg += dimH(X(dm.keyway[1]), X(dm.keyway[0]), yb + 18, yb + 1, yb + 1, `鍵槽 ${dm.keyway[1] - dm.keyway[0]}`);
  }
  const dimTable = dm ? `<table class="holes dims"><tr><th>項目</th><th>尺寸</th><th>公差／配合</th><th>備註</th></tr>${dm.rows.map(r => `<tr><td>${esc(r[0])}</td><td class="mono">${esc(r[1])}</td><td class="mono">${esc(r[2])}</td><td>${esc(r[3])}</td></tr>`).join('')}</table><p class="fn">${dm.gen.map(esc).join('<br>')}</p>` : '';
  const info = `<div class="info"><table><tr><th>分層</th><td>${g.L + 1} ${LAYERS[g.L]}</td></tr><tr><th>來源</th><td>${g.src}${g.src === '採購' ? '（外形為該規格常見樣式，尺寸依實際型錄）' : ''}</td></tr><tr><th>外形</th><td class="mono">${f1(tv.s.x)} × ${f1(tv.s.y)} × ${f1(tv.s.z)}</td></tr><tr><th>裝配位置</th><td class="mono">中心 x ${f1(c.x)}／y ${f1(c.y)}／z ${f1(c.z)}${g.qty > 1 ? `（共 ${g.qty} 件，此為第 1 件）` : ''}</td></tr><tr><th>規格</th><td>${esc(g.spec)}</td></tr></table>
${rows ? `<table class="holes hl6"><tr><th>代號</th><th>孔</th><th>公差</th><th>用途</th><th>數量</th><th>視圖</th><th>中心座標 (橫, 縱)，自該視圖外框左下角</th></tr>${rows}</table><p class="fn">孔皆貫穿；長孔的 R 為轉角半徑。孔位公差：配合孔 ±0.05，其餘 ±0.2。</p>` : ''}${dimTable}</div>`;
  sheet({ title: g.n, no: g.no, scale: tv.sname, qty: g.qty, mass: g.m >= 0.1 ? g.m.toFixed(2) + ' kg' : (g.m * 1000).toFixed(0) + ' g', mat: g.spec.length > 78 ? g.spec.slice(0, 76) + '…' : g.spec, body: tv.body + img(iso, 290, 26) + info, svg });
  indexRows.push([g.no, g.n + (g.qty > 1 ? ` ×${g.qty}` : '')]);
}

// ---------------- 5 電路圖 ----------------
const RD = '#c62828', BK = '#15181c', BL = '#1565c0', GN = '#2e7d32', OR = '#e07010';
const wire = (pts, c = BK, w = 0.5) => `<polyline fill="none" stroke="${c}" stroke-width="${w}" points="${pts.map(p => p.join(',')).join(' ')}"/>`;
const dot = (x, y, c = BK) => `<circle cx="${x}" cy="${y}" r="0.9" fill="${c}"/>`;
const blk = (x, y, w, h, t, sub = '', fill = '#fff') => `<rect class="bx" x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}"/>${lab(x + w / 2, y + (sub ? h / 2 - 0.6 : h / 2 + 1), t, 'et', 'middle')}${sub ? lab(x + w / 2, y + h / 2 + 3, sub, 'es', 'middle') : ''}`;
const fuse = (x, y, vertical, t) => vertical ? `<rect class="bx" x="${x - 1.8}" y="${y}" width="3.6" height="10" fill="#fff"/><path class="c" d="M${x} ${y}v10"/>${lab(x + 3, y + 6, t, 'es')}` : `<rect class="bx" x="${x}" y="${y - 1.8}" width="12" height="3.6" fill="#fff"/><path class="c" d="M${x} ${y}h12"/>${lab(x + 6, y - 3.2, t, 'es', 'middle')}`;
const contact = (x, y, t, nc) => `<path class="c" d="M${x} ${y}h4M${x + 10} ${y}h4M${x + 4} ${y}l${nc ? '6.6 -2.4M' + (x + 10) + ' ' + (y - 3.4) + 'v3.4' : '5.6 -3.2'}"/>${lab(x + 7, y - 4.6, t, 'es', 'middle')}`;
{ // E1 電源
  let s = lab(20, 22, '主電源單線圖（48 V 匯流排、24 V 控制電源、12 V 設備電源）', 'cap');
  const yb = 58, y0 = 236, cols = [206, 240, 274, 308, 346, 382];
  s += wire([[178, yb], [398, yb]], RD, 1) + lab(300, yb - 2.5, '+48 V 匯流排（配電保險絲盒正極排）', 'es', 'middle') + wire([[78, y0], [398, y0]], BK, 1) + lab(240, y0 + 4.5, '0 V（配電保險絲盒負極排）', 'es', 'middle');
  [[70, 'BT1'], [124, 'BT2']].forEach(([y, n], i) => { s += blk(22, y, 48, 34, `${n} 電池組`, '48 V 10 Ah・13S・BMS 30 A') + `<rect class="bx" x="72" y="${y + 5}" width="4" height="6" fill="#f2c200"/><rect class="bx" x="72" y="${y + 23}" width="4" height="6" fill="#f2c200"/>` + lab(74, y + 3.4, `X${i + 1} XT90`, 'es', 'middle');
    s += wire([[70, y + 8], [84, y + 8], [84, i ? 78 : yb]], RD) + wire([[70, y + 26], [78, y + 26], [78, i ? y0 : y + 80]], BK); });
  s += dot(84, 78, RD) + dot(78, 150) + wire([[78, 96], [78, y0]], BK) + wire([[84, yb], [96, yb]], RD) + fuse(96, yb, false, 'F0 ANL 60 A') + wire([[108, yb], [138, yb]], RD) + dot(124, yb, RD) + contact(138, yb, 'K1 主接觸器 100 A') + wire([[152, yb], [178, yb]], RD) + dot(166, yb, RD);
  s += wire([[124, yb], [124, 36], [130, 36]], RD) + `<rect class="bx" x="130" y="34" width="12" height="4" fill="#fff"/>` + lab(136, 31.5, 'R1 47 Ω／50 W', 'es', 'middle') + wire([[142, 36], [148, 36]], RD) + contact(148, 36, 'K2 預充') + wire([[162, 36], [166, 36], [166, yb]], RD);
  s += lab(90, yb + 5, '8 AWG', 'ew') + lab(170, yb + 5, '8 AWG', 'ew');
  const loads = [['A1 行走驅動器', '左・20 A', 'F1 25 A'], ['A2 行走驅動器', '右・20 A', 'F2 25 A'], ['A3 臂驅動器', '後軸・20 A', 'F3 25 A'], ['A4 臂驅動器', '前軸・20 A', 'F4 25 A'], ['U1 DC-DC', '48→24 V 150 W', 'F5 7.5 A'], ['U2 DC-DC', '48→12 V 100 W', 'F6 5 A']];
  loads.forEach(([t, sub, f], i) => { const x = cols[i]; s += dot(x, yb, RD) + wire([[x, yb], [x, 68]], RD) + fuse(x, 68, true, f) + wire([[x, 78], [x, 96]], RD) + blk(x - 14, 96, 28, 28, t, sub);
    if (i < 4) { s += wire([[x + 14, 118], [x + 17, 118], [x + 17, y0]], BK) + dot(x + 17, y0) + [-2, 0, 2].map(d => wire([[x - 3 + d, 124], [x - 3 + d, 143]], OR)).join('') + `<circle class="bx" cx="${x - 3}" cy="150" r="7" fill="#fff"/>` + lab(x - 3, 149.6, `M${i + 1}`, 'et', 'middle') + lab(x - 3, 153.4, '3~ 400 W', 'es', 'middle') + lab(x + 5, 136, 'U V W', 'ew');
      s += i < 2 ? wire([[x - 3, 157], [x - 3, 164]], BL) + blk(x - 13, 164, 20, 10, `Y${i + 1} 斷電煞車`, '') + lab(x - 3, 178, '24 V，由驅動器煞車輸出', 'es', 'middle') + lab(x - 3, 184, '12:1 行星 + 4:1 齒輪', 'es', 'middle') : lab(x - 3, 163, '4:1 行星 + 80:1 蝸輪', 'es', 'middle') + lab(x - 3, 167.5, '（自鎖，臂只輔助）', 'es', 'middle'); }
    else { const c = i === 4 ? BL : GN, rx = x + 18, items = i === 4 ? ['K3 安全繼電器', 'K1／K2 線圈', 'A1–A4 邏輯電源', 'Y1／Y2 煞車'] : ['Jetson Orin Nano', '光達介面盒', '無線橋接器', 'LED 燈條 ×2'];
      s += wire([[x - 14, 118], [x - 17, 118], [x - 17, y0]], BK) + dot(x - 17, y0) + wire([[x + 14, 104], [rx, 104], [rx, 194]], c, 0.7) + lab(rx, 199, i === 4 ? '+24 V' : '+12 V', 'ew', 'middle');
      items.forEach((t2, j) => { s += blk(x - 14, 136 + j * 16, 28, 11, t2) + wire([[x + 14, 141.5 + j * 16], [rx, 141.5 + j * 16]], c) + dot(rx, 141.5 + j * 16, c); }); }
    s += lab(x - 2, 90, i < 4 ? '12 AWG' : i === 4 ? '16 AWG' : '18 AWG', 'ew', 'end'); });
  sheet({ title: '主電源電路圖', no: 'E01', mat: '匯流排 48 V（滿電 54.6 V）；電池連續 2×30 A', svg: s, body: `<div class="enote" style="left:92mm;top:100mm;width:88mm"><b>說明</b><ol><li>兩組電池經 XT90 並聯，主保險絲 F0 之後由主接觸器 K1 接上匯流排。</li><li>上電順序：安全繼電器 K3 輸出後 K2 先吸合，經 R1 對驅動器電容預充，約 0.5 s 後 K1 吸合。</li><li>F1–F4 保護各驅動器分路；F5、F6 保護兩台轉換器。</li><li>行走馬達的斷電煞車由驅動器的煞車輸出供 24 V；驅動器失能或斷電時煞車上鎖。</li><li>線徑與保險絲額定為依連續電流估算的起點，須依實際線長、溫升與廠商資料確認。</li></ol></div>` });
  indexRows.push(['E01', '主電源電路圖']);
}
{ // E2 安全迴路
  let s = lab(20, 22, '急停安全迴路（硬體迴路，Cat.3 雙通道）', 'cap'); const yt = 40, yb = 232;
  s += wire([[30, yt], [395, yt]], BL, 1) + lab(34, yt - 2.5, '+24 V（U1）', 'es') + wire([[30, yb], [395, yb]], BK, 1) + lab(34, yb + 4.5, '0 V', 'es');
  s += `<rect class="bx" x="150" y="76" width="132" height="110" fill="#fff8d6"/>` + lab(198, 128, 'K3 安全繼電器', 'et', 'middle') + lab(198, 133, '雙通道・手動復歸', 'es', 'middle');
  s += wire([[198, yt], [198, 76]], BL) + dot(198, yt, BL) + lab(200, 82, 'A1', 'ew') + wire([[198, 186], [198, yb]], BK) + dot(198, yb) + lab(200, 183, 'A2', 'ew');
  const inp = [[96, 'S11'], [106, 'S12'], [124, 'S21'], [134, 'S22'], [156, 'S33'], [166, 'S34']]; inp.forEach(([y, t]) => { s += lab(152, y + 1, t, 'ew'); });
  s += `<rect class="bx" x="40" y="86" width="62" height="58" fill="#fff" stroke-dasharray="2 1.2"/>` + lab(71, 83, 'S1 急停開關（蘑菇頭，旋轉釋放）', 'es', 'middle');
  s += wire([[150, 96], [116, 96], [116, 101], [86, 101]], '#b58900') + contact(72, 101, '通道 1（常閉）', true) + wire([[72, 101], [56, 101], [56, 111], [122, 111], [122, 106], [150, 106]], '#b58900');
  s += wire([[150, 124], [116, 124], [116, 127], [86, 127]], '#b58900') + contact(72, 127, '通道 2（常閉）', true) + wire([[72, 127], [56, 127], [56, 137], [122, 137], [122, 134], [150, 134]], '#b58900');
  s += `<rect class="bx" x="40" y="150" width="62" height="24" fill="#fff" stroke-dasharray="2 1.2"/>` + lab(71, 178.5, 'S2 復歸按鈕（綠，常開）', 'es', 'middle') + wire([[150, 156], [116, 156], [116, 161], [86, 161]], GN) + contact(72, 161, '', false) + wire([[72, 161], [56, 161], [56, 169], [122, 169], [122, 166], [150, 166]], GN);
  s += wire([[256, yt], [256, 160]], BL) + dot(256, yt, BL);
  for (const [y, p, q] of [[96, '13', '14'], [128, '23', '24'], [160, '33', '34']]) s += wire([[256, y], [262, y]], BL) + dot(256, y, BL) + contact(262, y, '') + lab(262, y + 4, p, 'ew', 'middle') + lab(276, y + 4, q, 'ew', 'middle');
  // 13-14：預充與主接觸器
  s += wire([[276, 96], [290, 96]], BL) + blk(290, 88, 30, 16, 'KT1 延時模組', '預充 0.5 s') + wire([[320, 92], [332, 92]], BL) + blk(332, 86, 26, 12, 'K2 線圈', '') + wire([[358, 92], [394, 92], [394, yb]], BK) + wire([[320, 100], [326, 100], [326, 110], [332, 110]], BL) + blk(332, 104, 26, 12, 'K1 線圈', '') + wire([[358, 110], [394, 110]], BK) + dot(394, 110) + dot(394, yb);
  s += lab(345, 83.5, '先吸合', 'ew', 'middle') + lab(345, 120.5, '延時後吸合', 'ew', 'middle');
  // 23-24、33-34：STO
  s += wire([[276, 128], [373, 128]], OR) + lab(284, 125.5, 'STO1', 'ew') + wire([[276, 160], [383, 160]], OR) + lab(284, 157.5, 'STO2', 'ew');
  [['A1', 288], ['A2', 314], ['A3', 340], ['A4', 366]].forEach(([t, x]) => { s += blk(x, 180, 24, 22, `${t} 驅動器`, 'STO1 STO2') + wire([[x + 7, 128], [x + 7, 180]], OR) + dot(x + 7, 128, OR) + wire([[x + 17, 160], [x + 17, 180]], OR) + dot(x + 17, 160, OR) + wire([[x + 12, 202], [x + 12, yb]], BK) + dot(x + 12, yb); });
  sheet({ title: '急停安全迴路圖', no: 'E02', mat: '安全繼電器輸出：13-14 主接觸器、23-24／33-34 驅動器 STO', svg: s, body: `<div class="enote" style="left:28mm;top:188mm;width:112mm"><b>動作</b><ol><li>按下急停：K3 輸出斷開 → K1、K2 釋放（切斷 48 V 動力電）且四台驅動器 STO 失能 → 行走馬達煞車失電上鎖，履帶臂由蝸輪自鎖保持原位。</li><li>旋轉釋放急停後 K3 不會自行復歸，須按 S2 復歸；復歸後軟體也不自動續行，須重新下巡航指令。</li><li>這個迴路不經過 Jetson 與任何軟體。</li></ol></div>` });
  indexRows.push(['E02', '急停安全迴路圖']);
}
{ // E3 訊號與通訊
  let s = lab(20, 22, '訊號與通訊方塊圖', 'cap');
  s += blk(30, 96, 70, 70, 'Jetson Orin Nano', '主控電腦（定位、感知、臂控）', '#eef6ee');
  const rows = [[44, 'GbE', '光達介面盒', GN], [72, 'USB 3.0（USB-C）', 'ZED 2 雙目相機', BK], [100, 'USB', '慣性量測單元 IMU', BK], [128, 'USB', 'USB 乙太網路轉接器', BK], [156, 'USB', 'USB-CAN 轉接器', BK]];
  rows.forEach(([y, t, n, c], i) => { const ys = 104 + i * 13; s += wire([[100, ys], [116 + i * 4, ys], [116 + i * 4, y + 8], [150, y + 8]], c) + lab(128, y + 6.5, t, 'ew') + blk(150, y, 62, 16, n); });
  s += wire([[212, 52], [240, 52]], GN) + blk(240, 44, 62, 16, '16 線光達（VLP-16 外形）', '乙太網路 + 12 V') + wire([[212, 136], [240, 136]], BL) + lab(215, 134, 'Cat.6', 'ew') + blk(240, 128, 52, 16, '無線橋接器', '2.4／5 GHz') + wire([[292, 136], [312, 136]], BK) + lab(293, 134, 'RG-316', 'ew') + blk(312, 128, 40, 16, '鞭狀天線');
  const yc = 196; s += wire([[212, 164], [226, 164], [226, yc], [392, yc]], '#b58900', 0.9) + lab(300, yc - 2, 'CAN 匯流排（雙絞隔離線，1 Mbit/s）', 'es', 'middle') + blk(382, yc - 9, 14, 6, '120 Ω') + blk(214, yc + 3, 14, 6, '120 Ω');
  [['A1 行走驅動器 左', 240, ['M1 增量編碼器', 'Y1 煞車']], ['A2 行走驅動器 右', 278, ['M2 增量編碼器', 'Y2 煞車']], ['A3 臂驅動器 後', 316, ['M3 編碼器', '後臂角絕對式編碼器']], ['A4 臂驅動器 前', 354, ['M4 編碼器', '前臂角絕對式編碼器']]].forEach(([t, x, subs]) => {
    s += wire([[x + 16, yc], [x + 16, 208]], '#b58900') + dot(x + 16, yc, '#b58900') + blk(x, 208, 34, 12, t); subs.forEach((u, j) => { s += wire([[x + 8 + j * 18, 220], [x + 8 + j * 18, 228 + j * 8]], BK) + lab(x + 8 + j * 18 + 1, 232 + j * 8, u, 'ew'); }); });
  sheet({ title: '訊號與通訊方塊圖', no: 'E03', mat: 'Jetson USB 3.2 Type-A ×4、GbE ×1；CAN 經 USB 轉接', svg: s, body: `<div class="enote" style="left:20mm;top:176mm;width:150mm"><b>說明</b><ol><li>Jetson 以 CAN 下速度與臂角指令給四台驅動器，並讀回馬達電流、編碼器與臂角；臂是否壓上邊緣由臂驅動器的電流判斷。</li><li>俯仰與側傾來自 IMU；邊緣距離、高度與樓梯斜率來自光達與雙目相機。</li><li>臂角絕對式編碼器接臂驅動器的第二編碼器輸入（RS-485 或 SPI，依驅動器型號）。</li><li>USB 乙太網路轉接器、USB-CAN 轉接器、光達介面盒與終端電阻是小件，模型未畫，列在零件總表末段。</li></ol></div>` });
  indexRows.push(['E03', '訊號與通訊方塊圖']);
}
{ // E4 線束表
  const ws = groups.filter(g => g.L === 11), rows = ws.map((g, i) => { const m = g.spec.match(/^(.*)，長約 (\d+) mm$/); return `<tr><td class="mono">W${String(i + 1).padStart(2, '0')}</td><td>${esc(g.n)}</td><td>${esc(m ? m[1] : g.spec)}</td><td class="mono">${m ? m[2] : '—'}</td><td class="mono">×${g.qty}</td></tr>`; });
  for (let i = 0, pg = 1; i < rows.length; i += 26, pg++) { const no = 'E0' + (3 + pg); sheet({ title: `線束表（${pg}）`, no, mat: '長度取自模型走線路徑，下料請加 10% 餘量並實車量測', body: `<div class="table"><table><tr><th>線號</th><th>名稱</th><th>規格與端子</th><th>長度 mm</th><th>數量</th></tr>${rows.slice(i, i + 26).join('')}</table></div>` }); indexRows.push([no, `線束表（${pg}）`]); }
}

// ---------------- 6 零件總表 ----------------
{ const extra = [['USB-CAN 轉接器', '隔離式 USB 轉 CAN，1 Mbit/s', 1], ['USB 乙太網路轉接器', 'USB 3.0 轉 GbE', 1], ['光達介面盒', '隨光達附，乙太網路加 12 V 電源', 1], ['CAN 終端電阻', '120 Ω，匯流排兩端各一', 2], ['M4 鉚螺帽', '上蓋固定用，裝在甲板底板', 16], ['M5 防鬆螺帽', '不鏽鋼尼龍嵌件', 60], ['扣環、軸封與墊片', '依選用軸承與輪軸決定', 1]];
  const rows = groups.map((g, i) => [`<tr><td class="mono">${i + 1}</td><td class="mono">${g.L <= 10 ? g.no : '—'}</td><td>${LAYERS[g.L]}</td><td>${esc(g.n)}</td><td>${g.src}</td><td class="mono">${g.qty}</td><td class="mono">${g.m >= 0.1 ? g.m.toFixed(2) : g.m.toFixed(3)}</td><td class="sp">${esc(g.spec)}</td></tr>`, 1 + Math.floor(wrap(g.spec, 62).length / 1.01 - 0.01)])
    .concat(extra.map(([n, sp, q], i) => [`<tr><td class="mono">${groups.length + i + 1}</td><td class="mono">—</td><td>小件（未建模）</td><td>${n}</td><td>採購</td><td class="mono">${q}</td><td class="mono">—</td><td class="sp">${sp}</td></tr>`, 1]));
  let page = [], cost = 0, pg = 1; const flush = () => { const no = 'B' + String(pg).padStart(2, '0'); sheet({ title: `零件總表（${pg}）`, no, mat: `合計 ${rover.parts.length} 件（不含未建模小件），估計質量 ${rover.mass.toFixed(1)} kg`, body: `<div class="table bom"><table><tr><th>項次</th><th>圖號</th><th>分層</th><th>名稱</th><th>來源</th><th>數量</th><th>單件 kg</th><th>規格</th></tr>${page.join('')}</table></div>` }); indexRows.push([no, `零件總表（${pg}）`]); page = []; cost = 0; pg++; };
  for (const [html, c] of rows) { if (cost + c > 33) flush(); page.push(html); cost += c; } if (page.length) flush();
}

document.getElementById('sheets').innerHTML = sheets.map((fn, i) => fn(i + 1)).join('');
{ const el = document.getElementById('idx'), per = Math.ceil(indexRows.length / 4); let h = '';
  for (let c = 0; c < 4; c++) h += `<table><tr><th>圖號</th><th>名稱</th><th>頁</th></tr>${indexRows.slice(c * per, (c + 1) * per).map(([no, t], i) => `<tr><td class="mono">${no}</td><td>${esc(t)}</td><td class="mono">${c * per + i + 2}</td></tr>`).join('')}</table>`;
  el.innerHTML = h; }
document.title = `KY ROVER-01 設計圖冊（${D.label}）`; window.__done = sheets.length;
