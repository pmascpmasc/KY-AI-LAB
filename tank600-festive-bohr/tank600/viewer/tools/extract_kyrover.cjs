// 從「KY ROVER-01 SnapFit」頁面（https://claude.ai/artifact/2ndRaGV9rs9pq8fznZpNai）擷取車輛模型、零件表與場地空拍底圖，
// 轉成展示頁用的模型包。那個頁面的模型是在瀏覽器裡用程式組出來的，所以做法是：
// 在無頭瀏覽器開啟頁面的存檔、把模型建構函式露出來、執行後把每個零件的網格讀回來。
//
// node viewer/tools/extract_kyrover.cjs <KY ROVER 頁面存檔.html> [--stats]
//   ->  out/web_kyrover.bin、out/web_kyrover.json（兩個設計版本：原始概念 KYC、掃描建議 KYS）
//       out/ground.jpg（頁面內嵌的沙崙場地空拍圖）
const fs = require('fs');
const path = require('path');
const os = require('os');
const { chromium } = require('playwright');

const SRC = process.argv[2];
const STATS = process.argv.includes('--stats');
const OUT = path.resolve(__dirname, '../../out');
const Q = 16;                       // 位置量化 1/16 mm，與 web_models 相同
const GROUND_Y = 105;               // 原頁面的原點在輪軸線上，輪軸離地 105 mm；這裡改成原點在地面
const ARM_REST = 25;                // 組裝頁的履帶臂姿態（度，往上）
const IDS = { concept: 'KYC', sweep: 'KYS' };

if (!SRC) { console.error('用法：node viewer/tools/extract_kyrover.cjs <KY ROVER 頁面存檔.html>'); process.exit(1); }

(async () => {
  let html = fs.readFileSync(SRC, 'utf8');
  const hook = 'pu(It.design);Ro("build");';
  if (!html.includes(hook)) throw new Error('找不到頁面啟動碼，頁面版本可能變了');
  html = html.replace(hook, `window.__KY={tu,mc,gc};${hook}`);
  const img = html.match(/data:image\/jpeg;base64,([A-Za-z0-9+/=]+)/);
  if (img && !STATS) fs.writeFileSync(path.join(OUT, 'ground.jpg'), Buffer.from(img[1], 'base64'));
  const tmp = path.join(os.tmpdir(), `kyrover_${process.pid}.html`);
  fs.writeFileSync(tmp, html);

  const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.error('頁面錯誤', String(e)));
  await page.goto('file://' + tmp);
  await page.waitForFunction(() => window.__KY, null, { timeout: 60000 });

  const data = await page.evaluate(({ ARM_REST }) => {
    const b64 = (ta) => { const u = new Uint8Array(ta.buffer, ta.byteOffset, ta.byteLength); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };
    const out = { layers: window.__KY.gc, designs: {} };
    for (const design of Object.keys(window.__KY.mc)) {
      const m = window.__KY.tu(design);
      for (const k of ['FL', 'FR', 'RL', 'RR']) m.flippers[k].set((ARM_REST * Math.PI) / 180);
      m.root.updateMatrixWorld(true);
      const inv = m.root.matrixWorld.clone().invert();
      const mats = [];
      const matId = (mt) => {
        let i = mats.findIndex((x) => x.ref === mt);
        if (i < 0) { i = mats.length; const c = mt.color.clone().convertLinearToSRGB(); mats.push({ ref: mt, v: [+c.r.toFixed(3), +c.g.toFixed(3), +c.b.toFixed(3), mt.metalness ?? 0, mt.roughness ?? 0.6, mt.transparent ? mt.opacity : 1, mt.emissiveIntensity && mt.emissive && (mt.emissive.r + mt.emissive.g + mt.emissive.b) > 0 ? mt.emissiveIntensity : 0], map: !!mt.map }); }
        return i;
      };
      const flip = {};
      for (const k of ['FL', 'FR', 'RL', 'RR']) { const g = m.root.children.find((c) => c.name === 'Flipper ' + k); flip[k] = { pos: g.position.toArray(), rotY: g.rotation.y, obj: g }; }
      const parts = m.parts.map((p) => {
        let arm = null;
        for (const k of Object.keys(flip)) if (p.parent === flip[k].obj) arm = k;
        const meshes = [];
        let belt = false;
        p.obj.traverse((o) => {
          if (o.isInstancedMesh) { belt = true; return; }
          if (!o.isMesh) return;
          const g = o.geometry.clone().applyMatrix4(inv.clone().multiply(o.matrixWorld));
          if (!g.attributes.normal) g.computeVertexNormals();
          meshes.push({ mat: matId(o.material), pos: b64(g.attributes.position.array), nor: b64(g.attributes.normal.array), idx: g.index ? b64(new Uint32Array(g.index.array)) : null });
        });
        let bi = null;
        if (belt) {                                           // 履帶：只記尺寸，網格由展示頁自己排（才能動）
          const w = p.obj.getWorldPosition(new p.size.constructor()).applyMatrix4(inv);
          const len = 2 * p.center.x;
          const r1 = p.size.y / 2 - 10.2;                     // 帶厚 2.7 + 防滑齒 7.5
          bi = { len, w: p.size.z, r1, r2: p.size.x - len - r1 - 20.4, origin: w.toArray() };
        }
        return { n: p.n, L: p.L, src: p.src, spec: String(p.spec), m: p.m, arm, belt: bi, meshes, name: p.obj.name };
      });
      out.designs[design] = { label: m.design.label, a: m.design.a, F: m.design.F, mass: m.mass, cg: m.cg.toArray(), XR: m.XR, XF: m.XF, parts, mats: mats.map((x) => ({ v: x.v, map: x.map })), flip: Object.fromEntries(Object.entries(flip).map(([k, v]) => [k, { pos: v.pos, rotY: v.rotY }])) };
    }
    return out;
  }, { ARM_REST }).catch(async (e) => { throw e; });
  await browser.close();
  fs.unlinkSync(tmp);

  // ---- 轉成模型包
  const blob = [];
  let off = 0;
  const push = (buf) => { blob.push(buf); off += buf.length; if (off % 4) { const pad = Buffer.alloc(4 - (off % 4)); blob.push(pad); off += pad.length; } };
  const f32 = (s) => { const b = Buffer.from(s, 'base64'); return new Float32Array(b.buffer, b.byteOffset, b.length / 4); };
  const cache = new Map();
  const cars = {};
  let tris = 0;
  for (const [design, d] of Object.entries(data.designs)) {
    const parts = [];
    const tracks = [];
    const bom = [];                                          // 零件表：同層、同名、同規格的算一項
    const bomKey = new Map();
    const bomIndex = (p) => {
      const k = `${p.L}|${p.n}|${p.spec}`;
      if (!bomKey.has(k)) { bomKey.set(k, bom.length); bom.push({ name: p.n, layer: p.L, qty: 0, mass: +p.m.toFixed(3), src: p.src, spec: p.spec }); }
      bom[bomKey.get(k)].qty++;
      return bomKey.get(k);
    };
    d.parts.forEach((p, pi) => {
      if (p.belt) {
        const b = p.belt;
        const side = b.origin[2] < 0 ? 'l' : 'r';
        // 輪位（側視，mm，x 前、y 離地高）：主履帶是前後兩個主輪；履帶臂是臂根帶輪（在轉軸上）與臂尖帶輪，這裡給的是臂水平時的位置
        const front = p.arm && p.arm[0] === 'F';
        const circles = !p.arm ? [[b.origin[0], GROUND_Y, b.r1], [b.origin[0] + b.len, GROUND_Y, b.r2]]
          : front ? [[d.a, GROUND_Y, b.r1], [d.a + b.len, GROUND_Y, b.r2]] : [[-d.a - b.len, GROUND_Y, b.r2], [-d.a, GROUND_Y, b.r1]];
        tracks.push({ part: `p${pi}`, side, arm: p.arm ? p.arm[0] : null, pivot: p.arm ? [front ? d.a : -d.a, GROUND_Y] : null, circles: circles.map((c) => c.map((v) => +v.toFixed(2))),
          t: 2.7, lug: 7.5, w: +b.w.toFixed(1), y: +Math.abs(b.origin[2]).toFixed(1), lug_pitch: 32, grouser: { poly: [[-6.5, 0], [6.5, 0], [6.5, 7.5], [-6.5, 7.5]], half: b.w / 2 } });
        parts.push({ id: `p${pi}`, b: bomIndex(p), layer: p.L, arm: p.arm, kind: 'belt', track: tracks.length - 1, groups: [] });
        return;
      }
      // 同材質合併、焊接重複頂點、量化。頂點存成相對零件中心的座標，位置另外記在零件上，
      // 這樣同一種零件（螺栓、輪子、兩個設計版本共用的件）不管放在哪裡都只存一份網格。
      const lo = [1e9, 1e9, 1e9];
      const hi = [-1e9, -1e9, -1e9];
      for (const me of p.meshes) { const pos = f32(me.pos); for (let k = 0; k < pos.length; k++) { const a = k % 3; if (pos[k] < lo[a]) lo[a] = pos[k]; if (pos[k] > hi[a]) hi[a] = pos[k]; } }
      const ctr = [0, 1, 2].map((a) => Math.round(((lo[a] + hi[a]) / 2) * Q) / Q);
      const by = new Map();
      for (const me of p.meshes) {
        const pos = f32(me.pos);
        const nor = f32(me.nor);
        const idx = me.idx ? new Uint32Array(Buffer.from(me.idx, 'base64').buffer.slice(0)) : null;
        const n = idx ? idx.length : pos.length / 3;
        const g = by.get(me.mat) || by.set(me.mat, { key: new Map(), v: [], i: [] }).get(me.mat);
        for (let k = 0; k < n; k++) {
          const s = idx ? idx[k] : k;
          const x = Math.round((pos[3 * s] - ctr[0]) * Q);
          const y = Math.round((pos[3 * s + 1] - ctr[1]) * Q);
          const z = Math.round((pos[3 * s + 2] - ctr[2]) * Q);
          let nx = nor[3 * s];
          let ny = nor[3 * s + 1];
          let nz = nor[3 * s + 2];
          const l1 = Math.abs(nx) + Math.abs(ny) + Math.abs(nz) || 1;
          nx /= l1; ny /= l1; nz /= l1;
          if (nz < 0) { const ox = (1 - Math.abs(ny)) * (nx >= 0 ? 1 : -1); ny = (1 - Math.abs(nx)) * (ny >= 0 ? 1 : -1); nx = ox; }
          const ex = Math.max(-127, Math.min(127, Math.round(nx * 127)));
          const ey = Math.max(-127, Math.min(127, Math.round(ny * 127)));
          const key = `${x},${y},${z},${ex},${ey}`;
          let vi = g.key.get(key);
          if (vi === undefined) { vi = g.v.length / 5; g.key.set(key, vi); g.v.push(x, y, z, ex, ey); }
          g.i.push(vi);
        }
      }
      const groups = [];
      for (const [mat, g] of by) {
        const nv = g.v.length / 5;
        if (nv > 65535) throw new Error(`零件 ${p.n} 的頂點超過 65535`);
        const buf = Buffer.alloc(nv * 8 + g.i.length * 2);
        for (let k = 0; k < nv; k++) { buf.writeInt16LE(g.v[5 * k], 8 * k); buf.writeInt16LE(g.v[5 * k + 1], 8 * k + 2); buf.writeInt16LE(g.v[5 * k + 2], 8 * k + 4); buf.writeInt8(g.v[5 * k + 3], 8 * k + 6); buf.writeInt8(g.v[5 * k + 4], 8 * k + 7); }
        for (let k = 0; k < g.i.length; k++) buf.writeUInt16LE(g.i[k], nv * 8 + 2 * k);
        const h = buf.toString('latin1');
        let o = cache.get(h);                                  // 兩個版本、或同一台車裡相同的零件只存一份
        if (o === undefined) { o = off; cache.set(h, o); push(buf); tris += g.i.length / 3; }
        groups.push({ mat: `k${mat}`, nv, ni: g.i.length, off: o });
      }
      parts.push({ id: `p${pi}`, b: bomIndex(p), layer: p.L, arm: p.arm, c: [ctr[0], ctr[1] + GROUND_Y, ctr[2]], groups });
    });
    cars[IDS[design]] = { label: d.label, a: d.a, F: d.F, mass: +d.mass.toFixed(1), cg: [+d.cg[0].toFixed(1), +(d.cg[1] + GROUND_Y).toFixed(1), +d.cg[2].toFixed(1)], XR: d.XR, XF: d.XF, flip: d.flip, parts, tracks, bom, mats: Object.fromEntries(d.mats.map((m, i) => [`k${i}`, m.v])) };
    const nb = tracks.length;
    console.log(`${IDS[design]} ${d.label}：${parts.length} 個零件（履帶 ${nb} 條）、零件表 ${bom.length} 項，質量 ${d.mass.toFixed(1)} kg，重心 ${d.cg.map((v) => v.toFixed(0)).join('/')}，材質 ${d.mats.length} 種（有貼圖 ${d.mats.filter((m) => m.map).length}）`);
    if (STATS) {
      const per = {};
      for (const p of parts) { const k = `${p.layer} ${data.layers[p.layer]}`; per[k] = per[k] || { n: 0, tri: 0 }; per[k].n++; per[k].tri += p.groups.reduce((a, g) => a + g.ni / 3, 0); }
      console.log(per);
      for (const t of tracks) console.log('  履帶', JSON.stringify(t).slice(0, 260));
    }
  }
  console.log(`共 ${tris} 個三角形，${(off / 1e6).toFixed(2)} MB`);
  if (STATS) return;
  fs.writeFileSync(path.join(OUT, 'web_kyrover.bin'), Buffer.concat(blob));
  fs.writeFileSync(path.join(OUT, 'web_kyrover.json'), JSON.stringify({ quant: Q, ground_y: GROUND_Y, arm_rest: ARM_REST, layers: data.layers, cars }));
})();
