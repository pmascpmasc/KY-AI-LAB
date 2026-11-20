// M4 變形機器人的設計圖冊（A3 橫式）。
// node tools/m4_drawings.mjs  ->  ../out/m4_drawings.pdf、../out/m4_morphobot.glb
// 做法：把 tools/m4_draw_page.js 打包後放進無頭瀏覽器，用展示頁同一份模型擺出各個形態、以正交投影畫成線圖，
//       這支程式再把圖排到圖框裡、加上尺寸標註與表格，最後由瀏覽器印成 PDF。尺寸標註的數字直接取自模型參數（out/web_m4.json 的 dims）。
// 模型有變就先跑 tools/build_m4.mjs，再跑 build.mjs（GLB 是從建好的展示頁轉出來的），最後跑這支。
import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');   // 用環境裡裝好的 Playwright（和 tools/extract_kyrover.cjs 一樣）
const ROOT = dirname(fileURLToPath(import.meta.url));
const OUT = resolve(ROOT, '../../out');
const M = JSON.parse(readFileSync(resolve(OUT, 'web_m4.json'))).cars.M4;
const SUM = JSON.parse(readFileSync(resolve(OUT, 'course_summary.json'))).cars.find((c) => c.id === 'M4');
const D = M.dims;
const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);

const bundle = await build({ entryPoints: [resolve(ROOT, 'm4_draw_page.js')], bundle: true, format: 'iife', write: false, loader: { '.bin': 'base64', '.jpg': 'dataurl' }, target: 'es2022' });
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage();
page.on('pageerror', (e) => { throw e; });
await page.setContent('<!doctype html><meta charset="utf-8"><body></body>');
await page.addScriptTag({ content: bundle.outputFiles[0].text });
const PX = 9;                                         // 每 1 mm 圖面幾個像素
const render = (scale, o) => page.evaluate((opts) => window.M4.render(opts), { mmPerPx: 1 / (scale * PX), mode: 'line', ...o });

// ---------------------------------------------------------------- 圖面元件（單位都是圖紙上的 mm）
const SIDE = { dir: [0, 0, 1] };                       // 右側視：u = x（前在右）、v = y
const TOP = { dir: [0, 1, 0], up: [0, 0, -1] };        // 俯視：u = x、v = −z（左側在上）
const FRONT = { dir: [1, 0, 0] };                      // 前視：u = −z、v = y
const REAR = { dir: [-1, 0, 0] };                      // 後視（由車尾往前看）：u = z（右側在右）、v = y
const ISO = { dir: [1, 0.72, 1.15] };
// 把一張投影圖放到圖紙上 (X, Y)（左上角），回傳座標換算
function place(r, X, Y, scale) {
  const w = r.w * r.mmPerPx * scale;
  const h = r.h * r.mmPerPx * scale;
  return { svg: `<image href="${r.url}" x="${X}" y="${Y}" width="${w}" height="${h}" preserveAspectRatio="none"/>`, w, h, X, Y, r, s: scale, x: (u) => X + (u - r.u0) * scale, y: (v) => Y + h - (v - r.v0) * scale };
}
// 把投影圖放進方框 (x0, y0)–(x1, y1) 的中央；照 scale 放不下就縮小（等角圖原本用固定位置，會超出圖框）
function fit(r, x0, y0, x1, y1, scale) {
  const w = r.w * r.mmPerPx; const h = r.h * r.mmPerPx;
  const s = Math.min(scale, (x1 - x0) / w, (y1 - y0) / h);
  return place(r, (x0 + x1 - w * s) / 2, (y0 + y1 - h * s) / 2, s);
}
const ratio = (V) => `1:${(1 / V.s).toFixed(1).replace(/\.0$/, '')}`;
const FS = 1.22;                                      // 字級倍率：圖上所有文字放大
const T = (x, y, s, o = {}) => `<text x="${x}" y="${y}" font-size="${((o.fs ?? 2.6) * FS).toFixed(2)}" text-anchor="${o.a ?? 'start'}" font-weight="${o.w ?? 400}" fill="${o.c ?? '#111'}"${o.rot ? ` transform="rotate(${o.rot} ${x} ${y})"` : ''}>${esc(s)}</text>`;
const L = (x1, y1, x2, y2, o = {}) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${o.c ?? '#111'}" stroke-width="${o.w ?? 0.18}"${o.dash ? ` stroke-dasharray="${o.dash}"` : ''}/>`;
const arrow = (x, y, dx, dy, c = '#1a4fa0') => { const n = Math.hypot(dx, dy); const ux = dx / n; const uy = dy / n; return `<path d="M${x} ${y} L${x + ux * 2.2 - uy * 0.5} ${y + uy * 2.2 + ux * 0.5} L${x + ux * 2.2 + uy * 0.5} ${y + uy * 2.2 - ux * 0.5}Z" fill="${c}"/>`; };
const DC = '#1f4e8c';                                // 尺寸：藍
const CC = '#c9541c';                                // 件號圈與引線：橘（標示方式比照 KY ROVER-01 圖冊）
// 水平尺寸：u 從 a 到 b，由 vRef 處往下（off > 0）或往上拉出尺寸線
function dimH(V, a, b, vRef, off, text) {
  const x1 = V.x(a); const x2 = V.x(b); const y0 = V.y(vRef); const y = y0 + off;
  return L(x1, y0 + Math.sign(off), x1, y + Math.sign(off) * 1.2, { c: DC, w: 0.12 }) + L(x2, y0 + Math.sign(off), x2, y + Math.sign(off) * 1.2, { c: DC, w: 0.12 })
    + L(x1, y, x2, y, { c: DC, w: 0.15 }) + arrow(x1, y, 1, 0) + arrow(x2, y, -1, 0) + T((x1 + x2) / 2, y - 0.8, text, { a: 'middle', fs: 2.5, c: DC });
}
// 垂直尺寸：v 從 a 到 b，由 uRef 處往右（off > 0）或往左拉出尺寸線
function dimV(V, a, b, uRef, off, text) {
  const y1 = V.y(a); const y2 = V.y(b); const x0 = V.x(uRef); const x = x0 + off;
  return L(x0 + Math.sign(off), y1, x + Math.sign(off) * 1.2, y1, { c: DC, w: 0.12 }) + L(x0 + Math.sign(off), y2, x + Math.sign(off) * 1.2, y2, { c: DC, w: 0.12 })
    + L(x, y1, x, y2, { c: DC, w: 0.15 }) + arrow(x, y1, 0, -1) + arrow(x, y2, 0, 1) + T(x - 0.8, (y1 + y2) / 2, text, { a: 'middle', fs: 2.5, c: DC, rot: -90 });
}
// 引線標註：從零件上的點 (u, v) 拉到 (dx, dy) 外的文字
// 件號圈：由圖上一點拉引線到圈，圈裡是流水號；文字收進 NOTES，由 noteList() 在同一張圖上列成表
let NOTES = [];
function note(V, u, v, dx, dy, text) {
  const x = V.x(u); const y = V.y(v); const n = Math.hypot(dx, dy); const r = 2.7;
  NOTES.push(text);
  const bx = x + dx + dx / n * r; const by = y + dy + dy / n * r;
  return `<circle cx="${x}" cy="${y}" r="0.5" fill="${CC}"/>` + L(x, y, x + dx, y + dy, { w: 0.18, c: CC })
    + `<circle cx="${bx}" cy="${by}" r="${r}" fill="#fff" stroke="${CC}" stroke-width="0.3"/>` + T(bx, by + 1.0, NOTES.length, { a: 'middle', fs: 2.5, w: 700, c: CC });
}
function noteList(x, y, w, cols = 1) {
  const all = NOTES.map((t, i) => [i + 1, t]);
  NOTES = [];
  const per = Math.ceil(all.length / cols);
  return Array.from({ length: cols }, (_, c) => table(x + c * (w + 4), y, [7, w - 7], [['圈', '名稱']].concat(all.slice(c * per, (c + 1) * per)), { rh: 4.6, fs: 2.2 })).join('');
}
const center = (V, u, v, r = 3) => L(V.x(u) - r, V.y(v), V.x(u) + r, V.y(v), { c: '#b03020', w: 0.1, dash: '1.6 0.5 0.3 0.5' }) + L(V.x(u), V.y(v) - r, V.x(u), V.y(v) + r, { c: '#b03020', w: 0.1, dash: '1.6 0.5 0.3 0.5' });
const ground = (V, a, b) => L(V.x(a), V.y(0), V.x(b), V.y(0), { w: 0.35 }) + Array.from({ length: Math.floor((V.x(b) - V.x(a)) / 3) }, (_, i) => L(V.x(a) + i * 3 + 2, V.y(0), V.x(a) + i * 3, V.y(0) + 2, { w: 0.1 })).join('');
const cap = (V, text, sub = '', dy = 5) => T(V.X + V.w / 2, V.Y + V.h + dy, text, { a: 'middle', fs: 3, w: 700 }) + (sub ? T(V.X + V.w / 2, V.Y + V.h + dy + 3.6, sub, { a: 'middle', fs: 2.3, c: '#555' }) : '');
// 表格：cols = 欄寬，rows[0] 是表頭
function table(x, y, cols, rows, o = {}) {
  const rh = (o.rh ?? 5) * (o.tight ? 1 : FS); const fs = o.fs ?? 2.4; const W = cols.reduce((a, b) => a + b, 0);
  let s = `<rect x="${x}" y="${y}" width="${W}" height="${rh}" fill="#e8edf2"/>`;
  rows.forEach((r, i) => {
    let cx = x;
    r.forEach((c, j) => { const right = o.right?.includes(j); s += T(right ? cx + cols[j] - 1.2 : cx + 1.2, y + i * rh + rh * 0.68, c, { fs, w: i === 0 ? 700 : 400, a: right ? 'end' : 'start', c: o.color?.(i, j, c) }); cx += cols[j]; });
    s += L(x, y + (i + 1) * rh, x + W, y + (i + 1) * rh, { w: i === 0 ? 0.25 : 0.08 });
  });
  let cx = x;
  for (const c of [...cols, 0]) { s += L(cx, y, cx, y + rows.length * rh, { w: 0.1 }); cx += c; }
  return s + `<rect x="${x}" y="${y}" width="${W}" height="${rows.length * rh}" fill="none" stroke="#111" stroke-width="0.25"/>`;
}
// 依寬度折行（中文每字算 1、英數算 0.55 個字寬）
function wrapText(lines, width, fs = 2.6) {
  const out = [];
  for (const t of lines) {
    let cur = ''; let w = 0;
    for (const ch of t) { const cw = fs * FS * (ch.charCodeAt(0) > 0x2e7f ? 1 : 0.55); if (w + cw > width && cur) { out.push(cur); cur = ''; w = 0; } cur += ch; w += cw; }
    out.push(cur);
  }
  return out;
}
const para = (x, y, lines, o = {}) => (o.width ? wrapText(lines, o.width, o.fs) : lines).map((t, i) => T(x, y + i * (o.lh ?? 4.2) * FS, t, o)).join('');

const SHEETS = [];
function sheet(no, title, scale, body) { SHEETS.push({ no, title, scale, body }); }
function frame(s, i, n) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 420 297" width="420mm" height="297mm" font-family="'Noto Sans CJK TC','Noto Sans TC','PingFang TC','Microsoft JhengHei',sans-serif">
<rect width="420" height="297" fill="#fff"/><rect x="10" y="10" width="400" height="277" fill="none" stroke="#111" stroke-width="0.5"/>
${s.body}
<g><rect x="250" y="263" width="160" height="24" fill="#fff" stroke="#111" stroke-width="0.35"/>
${L(250, 271, 410, 271)}${L(250, 279, 410, 279)}${L(330, 263, 330, 287)}${L(378, 271, 378, 287)}
${T(252, 268.6, 'M4 MORPHOBOT 參考模型', { fs: 3.2, w: 700 })}${T(332, 268.6, s.title, { fs: 3.2, w: 700 })}
${T(252, 276.4, '依 Sihite 等，Nat. Commun. 14, 3323 (2023) 重建', { fs: 2.3 })}${T(332, 276.4, `圖號 ${s.no}`, { fs: 2.6 })}${T(380, 276.4, `比例 ${s.scale}`, { fs: 2.6 })}
${T(252, 284.4, '非原廠圖面；單位 mm；藍色尺寸取自模型參數', { fs: 2.3 })}${T(332, 284.4, '沙崙賽道 x KY ROVER', { fs: 2.4 })}${T(380, 284.4, `第 ${i + 1}／${n} 張`, { fs: 2.6 })}</g>
</svg>`;
}

// ---------------------------------------------------------------- 各張圖
const half = M.size.L / 2;
const wz = D.WZ; const ww = D.WW; const hy = D.HIP.y; const hz = D.HIP.z; const ch = D.CH;

// 總組立三視圖（車行）
{
  const sc = 1 / 4;
  const [rs, rt, rf, ri] = await Promise.all([render(sc, SIDE), render(sc, TOP), render(sc, FRONT), render(1 / 5, { ...ISO, tint: true })]);
  const S = place(rs, 30, 40, sc); const P = place(rt, 30, 158, sc); const F = place(rf, 262, 40, sc); const I = fit(ri, 272, 140, 406, 244, 1 / 5);
  sheet('M4-GA-01', '總組立三視圖（車行 UGV）', '1:4', [S.svg, P.svg, F.svg, I.svg,
    ground(S, -half - 30, half + 30), ground(F, -200, 200),
    center(S, D.AX, D.R), center(S, -D.AX, D.R), center(S, D.AX, hy, 2), center(S, -D.AX, hy, 2),
    dimH(S, -half, half, 0, 16, `全長 ${M.size.L}`), dimH(S, -D.AX, D.AX, 0, 9, `軸距 ${2 * D.AX}`), dimH(S, -ch.x, ch.x, ch.y1, -7, `機架 ${2 * ch.x}`),
    dimV(S, 0, ch.y1, half, 12, `全高 ${ch.y1}`), dimV(S, 0, hy, -half, -8, `髖關節軸高 ${hy}`), dimV(S, 0, D.SKID, 0, 26, `${D.SKID}`), dimV(S, 0, 2 * D.R, -half, -17, `輪徑 ⌀${2 * D.R}`),
    note(S, D.AX, hy, 10, -16, '髖關節（外展＋擺動）'), note(S, 0, 227, -12, 34, '電池 6S 4000 mAh'), note(S, 60, D.SKID + 4, 20, 22, '起落架'), note(S, D.AX, D.R + D.GEAR.ring + D.GEAR.pinion, 24, 2, '輪馬達＋小齒輪'),
    dimH(P, -half, half, -wz - ww / 2, 9, `${M.size.L}`), dimV(P, -(wz + ww / 2), wz + ww / 2, half, 12, `全寬 ${M.size.W}`), dimV(P, -ch.z, ch.z, -ch.x, -34, `機架 ${2 * ch.z}`), dimV(P, -wz, wz, -half, -8, `輪距 ${2 * wz}`),
    note(P, D.AX, -hz, 14, 12, `髖關節軸（距中心線 ${hz}）`), note(P, 60, 0, 6, -30, 'Jetson Nano（機架內）'), note(P, -110, 30, -8, -34, '數傳、接收機'),
    dimH(F, -(wz + ww / 2), wz + ww / 2, 0, 9, `${M.size.W}`), dimH(F, wz - ww / 2, wz + ww / 2, 2 * D.R, -6, `輪寬 ${ww}`), dimV(F, 0, ch.y1, wz + ww / 2, 10, `${ch.y1}`), dimH(F, -hz, hz, hy, -30, `${2 * hz}`),
    note(F, 0, 232, -30, 30, '立體相機 RealSense'),
    cap(S, '右側視圖', '', 23), cap(P, '俯視圖', '前方在右', 16), cap(F, '前視圖', '', 16), cap(I, '等角圖', ratio(I)),
    noteList(226, 150, 42),
  ].join(''));
}
// 飛行形態（落地：靠起落架站在地上）
{
  const sc = 1 / 5;
  const q = { lift: -D.SKID };
  const [rt, rf, rs, ri] = await Promise.all([render(sc, { ...TOP, pose: 'uas', q }), render(sc, { ...FRONT, pose: 'uas', q }), render(sc, { ...SIDE, pose: 'uas', q }), render(1 / 6, { ...ISO, pose: 'uas', q, tint: true })]);
  const P = place(rt, 28, 30, sc); const F = place(rf, 215, 38, sc); const S = place(rs, 215, 130, sc); const I = fit(ri, 28, 186, 200, 246, 1 / 6);
  const pz = hz + D.LEG; const top = hy - D.SKID + (wz - hz) + ww / 2;
  sheet('M4-GA-02', '飛行形態三視圖（UAS）', '1:5', [P.svg, F.svg, S.svg, I.svg, ground(F, -390, 390), ground(S, -390, 390),
    center(P, D.AX, pz, 5), center(P, D.AX, -pz, 5), center(P, -D.AX, pz, 5), center(P, -D.AX, -pz, 5),
    dimH(P, -D.AX, D.AX, pz + D.R, -8, `槳心前後 ${2 * D.AX}`), dimV(P, -pz, pz, D.AX + D.R, 10, `槳心左右 ${2 * pz}`), dimH(P, -half, half, -pz - D.R, 9, `${2 * (D.AX + D.R)}`), dimV(P, -pz - D.R, pz + D.R, -half, -9, `${2 * (pz + D.R)}`),
    note(P, D.AX, pz, 16, -18, '三葉槳 ⌀190（在導罩裡）'), note(P, 0, 0, 40, 46, '機架 400×140'),
    dimV(F, 0, top, pz + D.R, 10, `落地全高 ${top}`), dimH(F, -pz, pz, top, -7, `${2 * pz}`), dimV(F, 0, hy - D.SKID, -pz - D.R, -9, `${hy - D.SKID}`),
    note(F, 48, 4, 22, 12, '起落架著地'), dimH(S, -D.AX, D.AX, top, -7, `${2 * D.AX}`), dimV(S, 0, top, half, 10, `${top}`),
    cap(P, '俯視圖', '', 16), cap(F, '前視圖', '落地狀態', 8), cap(S, '右側視圖', '落地狀態', 8), cap(I, '等角圖', ratio(I)),
    noteList(352, 16, 52),
    para(215, 215, ['變形順序（論文 Fig. 4a）：腿先前後擺開，再由外展伺服把四條腿往外翻 90°，', '輪子從立著變成平躺，導罩裡的螺旋槳朝上，四個輪子就成了四顆推進器。',
      `論文數值：飛行形態高 0.3 m、槳心最遠相距 0.45 m；單顆推力約 2.2 kgf，四顆約 9 kgf（推重比約 1.5）。`, `本模型：落地全高 ${top} mm、槳心 ${2 * D.AX}×${2 * pz} mm。展示頁裡的飛行形態畫的是離地懸停。`], { fs: 2.7 }),
  ].join(''));
}
// 形態總覽
{
  const sc = 1 / 6;
  const [ru, rc, rm, ra] = await Promise.all([render(sc, SIDE), render(sc, { ...SIDE, pose: 'crouch' }), render(sc, { ...SIDE, pose: 'mip' }), render(1 / 7, { ...ISO, pose: 'uas', q: { lift: -D.SKID }, tint: true })]);
  const U = place(ru, 24, 40, sc); const C = place(rc, 24, 150, sc); const Mi = place(rm, 232, 28, sc); const A = fit(ra, 300, 34, 406, 150, 1 / 7);
  const cl = D.LEG * Math.sin(Math.PI / 3); const drop = D.LEG * (1 - Math.cos(Math.PI / 3)); const mh = hy + 2 * D.AX + D.LEG + D.R;
  sheet('M4-GA-03', '形態總覽', '1:6', [U.svg, C.svg, Mi.svg, A.svg, ground(U, -400, 400), ground(C, -540, 540), ground(Mi, -420, 60),
    dimH(U, -half, half, 0, 8, `${M.size.L}`), dimV(U, 0, ch.y1, half, 9, `${ch.y1}`),
    dimH(C, -(D.AX + cl + D.R), D.AX + cl + D.R, 0, 8, `${Math.round(2 * (D.AX + cl + D.R))}`), dimV(C, 0, ch.y1 - drop, D.AX + cl + D.R, 9, `${(ch.y1 - drop).toFixed(1)}`), dimV(C, 0, D.SKID - drop, 0, 14, `${(D.SKID - drop).toFixed(1)}`),
    note(C, D.AX, hy - drop, 8, -14, '腿前後各擺 60°（示意）'),
    dimV(Mi, 0, mh, -D.AX + D.R, 12, `${mh}（論文：約 1.0 m）`), dimV(Mi, 0, hy, -D.AX - 200, -8, `${hy}`), note(Mi, -D.AX, hy + 2 * D.AX + D.LEG, -22, 10, '前腿朝上，槳當推進器'), note(Mi, -D.AX, D.R, -24, -8, '後兩輪著地平衡'),
    cap(U, '車行 UGV', '四輪差速轉向', 15), cap(C, '匍匐 CROUCH', '壓低機身鑽過低矮障礙', 15), cap(Mi, '站立 MIP', '倒單擺：後兩輪平衡，機身直立', 8), cap(A, '飛行 UAS', ratio(A)),
    noteList(300, 166, 60),
    para(232, 222, ['論文列出的移動方式：四輪車行、匍匐、倒單擺站立（MIP）、推力輔助 MIP（爬 45° 坡，仿鳥類 WAIR）、', '四足行走、翻滾越過大障礙、站立時用上方兩輪夾取物品、四旋翼飛行。',
      '這張圖畫的四種是展示頁「MORPH」鈕可以切換的形態；匍匐的擺角是示意，站立與飛行的外形尺寸與論文相符。'], { fs: 2.6 }),
  ].join(''));
}
// 腿與導罩輪
{
  const sc = 1 / 2.5;
  const only = "(m) => m.leg === 'FR' || m.id === 'servoA_FR'";
  const [rs, rf, rx] = await Promise.all([render(sc, { ...SIDE, only }), render(sc, { ...REAR, only }), render(1 / 3.4, { dir: [1, 0.5, 1.4], only, explode: 1.1, tint: true })]);
  const S = place(rs, 40, 34, sc); const F = place(rf, 186, 34, sc); const X = place(rx, 290, 30, 1 / 3.4);
  const my = D.R + D.GEAR.ring + D.GEAR.pinion;
  sheet('M4-LEG-01', '腿與導罩輪組件（右前）', '1:2.5', [S.svg, F.svg, X.svg,
    center(S, D.AX, D.R, 8), center(S, D.AX, hy, 4), center(S, D.AX, my, 3),
    dimV(S, D.R, hy, D.AX - D.R, -8, `髖關節到輪心 ${D.LEG}`), dimV(S, 0, 2 * D.R, D.AX + D.R, 9, `輪徑 ⌀${2 * D.R}`), dimH(S, D.AX - 110, D.AX + 110, 0, 8, '導罩內徑 ⌀220'), dimV(S, D.R, my, D.AX + D.R, 19, `${D.GEAR.ring + D.GEAR.pinion}`),
    note(S, D.AX + 74, D.R + 74, 20, -26, `輪緣齒圈，節圓 R${D.GEAR.ring}`), note(S, D.AX, my, -34, -4, `小齒輪 R${D.GEAR.pinion}`), note(S, D.AX + 50, D.R + 4, 30, 30, '三葉槳 ⌀190'), note(S, D.AX - 45, D.R - 78, -20, 14, '輪輻（支承為推定）'), note(S, D.AX, hy, -30, -8, '擺動軸（sagittal）'),
    L(F.x(0), F.Y - 4, F.x(0), F.y(0) + 4, { c: '#b03020', w: 0.1, dash: '3 0.8 0.4 0.8' }), T(F.x(0) + 1, F.y(0) + 4, '機體中心線', { fs: 2.2, c: '#b03020' }),
    dimH(F, wz - ww / 2, wz + ww / 2, 0, 8, `輪寬 ${ww}`), dimH(F, 0, hz, hy + 26, -5, `${hz}`), dimH(F, hz, wz, hy + 26, -5, `${wz - hz}`), dimV(F, D.R, hy, wz + ww / 2, 9, `${D.LEG}`),
    note(F, hz, hy, -14, 26, '外展軸（frontal）'), note(F, wz - 10, D.R, 26, 44, '槳馬達 2514 1500KV'), note(F, 60, my, -20, 16, '輪馬達 25D 9.7:1'), note(F, 96, 190, -30, 26, '腿板 碳纖維 t4'), note(F, hz + 22, hy + 8, 30, -12, '擺動伺服'), note(F, hz - 6, hy - 20, -22, 52, '外展伺服'),
    cap(S, '外側視圖', '', 16), cap(F, '後視圖', '由車尾往前看', 16), cap(X, '分解等角圖', '1:3.4'),
    noteList(40, 234, 96, 2),
    para(40, 206, ['一條腿的自由度：外展（frontal，把腿往外翻）、擺動（sagittal，腿前後擺）、輪圈轉動（rolling）、螺旋槳轉動。',
      '四條腿共 8 顆髖伺服（55 kg·cm，7.4 V）、4 顆輪馬達、4 顆槳馬達，合計 16 個致動器。',
      '導罩同時是輪圈：輪馬達的小齒輪咬輪圈內側的齒圈讓它轉動；槳馬達在輪心，和輪同軸，不隨輪圈轉。',
      `齒比 ${(D.GEAR.ring / D.GEAR.pinion).toFixed(1)}:1、輪寬、腿板與支架的外形、輪圈的支承方式論文沒有給，是依 Fig. 4b 的外觀推定。`], { fs: 2.6 }),
  ].join(''));
}
// 分解圖
{
  const r = await render(1 / 4.4, { dir: [1, 0.62, 1.25], explode: 1.25, tint: true });
  const X = place(r, 30, 22, 1 / 4.4);
  const seen = new Set();
  const spots = [];                                             // 件號圈互相疊到時往右挪開（導罩輪圈與胎皮的位置幾乎一樣）
  const balloons = r.parts.filter((p) => !seen.has(p.b) && seen.add(p.b)).map((p) => {
    let bx = X.x(p.u); const by = X.y(p.v);
    while (spots.some(([qx, qy]) => Math.hypot(qx - bx, qy - by) < 5.6)) bx += 5.8;
    spots.push([bx, by]);
    return `<circle cx="${bx}" cy="${by}" r="2.6" fill="#fff" stroke="${CC}" stroke-width="0.3"/>${T(bx, by + 0.95, p.b + 1, { a: 'middle', fs: 2.6, w: 700, c: CC })}`;
  }).join('');
  const names = M.bom.map((b, i) => [i + 1, b.name]); const per = Math.ceil(names.length / 3);          // 同一頁就列出圈號對應的零件
  const lst = [0, 1, 2].map((c) => table(14 + c * 49, 228, [8, 40], [['圈', '名稱']].concat(names.slice(c * per, (c + 1) * per)), { rh: 4.9, fs: 2.3, tight: true })).join('');
  sheet('M4-EX-01', '分解圖', '1:4.4', [X.svg, balloons, lst, T(30, 20, '圓圈裡的號碼對應左下角的清單（同 M4-BOM-01 零件表的項次）；相同的零件只標一處。', { fs: 2.6, c: '#555' })].join(''));
}
// 零件表
{
  const rows = [['項', '名稱', '組裝層', '數量', '單件 g', '合計 g', '來源', '論文 Table 1', '規格與說明']];
  M.bom.forEach((b, i) => rows.push([i + 1, b.name, M.layers.find((l) => l.id === b.layer).zh, b.qty, (b.mass * 1000).toFixed(0), (b.mass * b.qty * 1000).toFixed(0), b.src, b.t1 || '表外（推定）', b.spec]));
  rows.push(['', '合計', '', M.bom.reduce((a, b) => a + (b.name === '線材與扣件' ? 0 : b.qty), 0), '', (M.bom.reduce((a, b) => a + b.mass * b.qty, 0) * 1000).toFixed(0), '', 'Table 1 合計 5602 g', '表外四項（槳、電調、Jetson Nano、立體相機）共 402 g → 6.0 kg']);
  sheet('M4-BOM-01', '零件表', '—', table(14, 16, [8, 40, 22, 11, 14, 14, 12, 38, 233], rows, { rh: 8.1, fs: 2.35, tight: true, right: [3, 4, 5], color: (i, j, c) => (j === 7 && String(c).startsWith('表外') ? '#b03020' : undefined) }));
}
// 電氣架構
{
  const box = (x, y, w, h, a, b = '', fill = '#fff') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="1" fill="${fill}" stroke="#111" stroke-width="0.25"/>${T(x + w / 2, y + (b ? h / 2 - 0.6 : h / 2 + 1), a, { a: 'middle', fs: 2.7, w: 700 })}${b ? T(x + w / 2, y + h / 2 + 3.4, b, { a: 'middle', fs: 2.3 }) : ''}`;
  const pw = (pts, label, lx, ly) => `<polyline points="${pts}" fill="none" stroke="#c4101a" stroke-width="0.7"/>${label ? T(lx, ly, label, { fs: 2.5, c: '#c4101a', w: 700 }) : ''}`;
  const sig = (pts, c, label, lx, ly) => `<polyline points="${pts}" fill="none" stroke="${c}" stroke-width="0.3"/>${label ? T(lx, ly, label, { fs: 2.3, c }) : ''}`;
  const B = '#1a4fa0';
  sheet('M4-EL-01', '電氣架構圖', '—', [
    `<rect x="18" y="24" width="112" height="204" fill="#f6f7f9" stroke="#999" stroke-width="0.15"/><rect x="134" y="24" width="96" height="204" fill="#eefbfb" stroke="#999" stroke-width="0.15"/><rect x="234" y="24" width="170" height="204" fill="#fdf3f0" stroke="#999" stroke-width="0.15"/>`,
    T(74, 224, '通訊', { a: 'middle', fs: 3, w: 700 }), T(182, 224, '控制', { a: 'middle', fs: 3, w: 700 }), T(319, 224, '電力電子與致動器', { a: 'middle', fs: 3, w: 700 }),
    // 電力
    box(340, 78, 58, 14, '鋰聚電池', '6S 40C 4000 mAh'), box(340, 44, 58, 14, '電流電壓感測'), box(292, 44, 40, 14, '12 V 降壓'), box(240, 44, 44, 14, '7.4 V 降壓'),
    pw('369,78 369,58', '24 V', 371, 70), pw('369,44 369,34 262,34 262,44', '', 0, 0), pw('312,34 312,44', '', 0, 0), pw('250,34 250,186 262,186', '24 V', 252, 120),
    box(262, 178, 52, 16, '電子調速器 ×4', 'APD 80F3'), box(336, 178, 62, 16, '槳馬達 ×4', '2514 1500KV · 20–40 A'), pw('314,186 336,186', '', 0, 0),
    box(262, 132, 52, 16, '輪馬達驅動 ×4', 'TB67H420FTG'), box(336, 132, 62, 16, '輪馬達 ×4', '25D 9.7:1 · 12 V 1–3 A'), pw('312,58 312,132', '12 V', 314, 100), pw('314,140 336,140', '', 0, 0),
    box(262, 88, 52, 16, '髖伺服 ×8', '55 kg·cm · 7.4 V 0.1–0.3 A'), pw('270,58 270,88', '7.4 V', 272, 76),
    // 控制
    box(146, 110, 72, 20, '主控制器', 'SAM3X8E（ARM Cortex-M3）'), box(146, 164, 72, 20, '飛行控制器', 'STM32H743（ARM Cortex-M7）'),
    sig('182,130 182,164', '#111', '序列', 184, 149), pw('196,130 196,164', '5 V', 198, 149),
    sig('182,110 182,96 262,96', B, 'PWM', 222, 94), sig('218,120 240,120 240,140 262,140', B, 'PWM', 226, 118), sig('218,174 240,174 240,190 262,190', B, 'PWM', 226, 172),
    sig('398,51 402,51 402,210 182,210 182,184', '#111', '序列（電流、電壓）', 286, 208),
    box(146, 40, 72, 28, 'Jetson Nano', '高階決策：MM-PRM＋A* 路徑規劃', '#fffbe6'), box(146, 74, 72, 12, '立體相機 Intel RealSense', '', '#fffbe6'),
    `<polyline points="182,68 182,74" fill="none" stroke="#111" stroke-width="0.3"/><polyline points="160,68 160,104 160,110" fill="none" stroke="#111" stroke-width="0.3" stroke-dasharray="1.5 1"/>`,
    T(136, 37, '黃底兩項是論文後段（Fig. 7）加上的自主導航配備，接線方式論文沒有畫，虛線是推定', { fs: 2.2, c: '#8a6d00' }),
    // 通訊
    box(74, 104, 50, 16, 'Wi-Fi 模組', 'ESP-WROOM-32'), box(74, 150, 50, 16, '數傳模組', '915 MHz TTL UART'), box(74, 186, 50, 16, '遙控接收機', 'R7008SB'),
    box(22, 76, 44, 14, '動作捕捉電腦'), box(22, 128, 44, 14, '地面站電腦'), box(22, 186, 44, 16, '遙控發射機'),
    sig('124,112 146,112', '#111', '序列', 130, 110), sig('124,158 136,158 136,170 146,170', '#111', '序列', 126, 156), sig('124,194 136,194 136,178 146,178', B, 'PWM', 126, 199),
    sig('44,90 44,98 86,98 86,104', '#111', 'Wi-Fi', 52, 96), sig('66,132 99,132 99,120', '#111', 'Wi-Fi', 70, 130), sig('66,138 86,138 86,150', '#111', '無線', 70, 144), sig('66,194 74,194', '#111', '無線', 66, 184),
    // 圖例
    pw('24,240 40,240', '', 0, 0), T(43, 241, '電力線', { fs: 2.6 }), sig('70,240 86,240', '#111', '', 0, 0), T(89, 241, '資料', { fs: 2.6 }), sig('110,240 126,240', B, '', 0, 0), T(129, 241, '控制訊號（PWM）', { fs: 2.6 }),
    para(24, 250, ['依論文 Fig. 4c 重畫。兩顆微控制器分工：主控制器管姿態（髖伺服）與輪速，飛行控制器管推進器；電池 24 V 直接供電調與槳馬達，', '另外降成 12 V 給輪馬達驅動、7.4 V 給髖伺服。論文的戶外自主測試再加上 Jetson Nano 與立體深度相機。'], { fs: 2.6 }),
  ].join(''));
}
// IEC 慣例展開圖、接點配線表、電氣元件表：由 tank600/cad/elec_m4.py 產生（先跑它，產物在 out/sheets/elec_m4.json）
for (const p of JSON.parse(readFileSync(resolve(OUT, 'sheets/elec_m4.json'), 'utf8'))) sheet(p.no, p.title, '—', p.svg);
// 資料與來源對照、賽道模擬
{
  const src = [['項目', '數值', '出處'],
    ['車行姿態外形', '長 0.7 m、寬 0.35 m、高 0.35 m', '論文'], ['輪徑／腿含輪長', '0.25 m／0.3 m', '論文'], ['站立（MIP）高度', '1.0 m', '論文'], ['飛行形態', '高 0.3 m；槳心最遠相距 0.45 m', '論文'],
    ['質量', '含全部元件約 6.0 kg；Table 1 合計 5.6 kg（不含立體相機）', '論文'], ['推力', '單顆約 2.2 kgf，合計約 9 kgf', '論文'], ['致動器', '16 個；含機體位置與姿態共 22 個自由度', '論文'],
    ['髖伺服', '×8，55 kg·cm，7.4 V 0.1–0.3 A', '論文'], ['輪馬達', '×4，25D、9.7:1，12 V 1–3 A', '論文'], ['槳馬達', '×4，2514 1500KV，24 V 20–40 A', '論文'], ['電池', '6S 40C 4000 mAh，590 g', '論文'],
    ['爬坡', '推力輔助下 45°（WAIR）；純車行或步行上不去', '論文'], ['材料', '碳纖維與 Onyx 纖維嵌入 3D 列印', '論文'],
    ['機架外形', `${2 * ch.x}×${2 * ch.z}×${ch.y1 - ch.y0} mm 桁架盒`, '推定（Fig. 4b 外觀）'], ['髖關節位置', `軸高 ${hy}、離中心線 ${hz}（由腿長與槳心距反推）`, '推定'], ['輪寬', `${ww} mm`, '推定'],
    ['齒圈齒比', `${D.GEAR.ring}:${D.GEAR.pinion}`, '推定'], ['輪圈支承', '外側三支輪輻', '推定'], ['起落架', `底面離地 ${D.SKID}（由飛行形態高 0.3 m 反推）`, '推定'], ['電控擺放、表外四項質量', '見零件表', '推定']];
  const t1 = [['論文 Table 1', 'g'], ['電池（6S 4Ah）', 590], ['機架組件', 940], ['微控制器', 115], ['通訊', 120], ['電力電子', 80], ['線材、扣件等', 440], ['腿組件 ×4', 400], ['髖伺服 ×8', 560], ['槳馬達 ×4', 270], ['輪馬達 ×4', 380], ['輪胎組件 ×4', 1600], ['馬達驅動 ×4', 107], ['合計', 5602]];
  const sim = [['關', '項目', '判定', '說明']].concat(SUM.stations.map((s) => [s.n, s.name, s.status, (s.why || '—').split('；').slice(0, 2).join('；')]));
  sheet('M4-DATA-01', '資料來源對照與賽道模擬', '—', [
    T(14, 20, '一、尺寸與規格的出處', { fs: 3.2, w: 700 }), table(14, 23, [40, 112, 40], src, { rh: 5.9, fs: 2.3, tight: true, color: (i, j, c) => (j === 2 && String(c).startsWith('推定') ? '#b03020' : undefined) }),
    T(214, 20, '二、組件質量（論文 Table 1）', { fs: 3.2, w: 700 }), table(214, 23, [44, 18], t1, { rh: 5.9, fs: 2.3, tight: true, right: [1] }),
    T(288, 20, '三、模型的質量與重心', { fs: 3.2, w: 700 }),
    para(288, 27, [`零件表合計 ${M.mass.toFixed(1)} kg（Table 1 的 5.6 kg ＋ 表外四項 0.4 kg）。`, `重心：前後 ${M.cg[0]} mm、離地 ${M.cg[1]} mm（車行姿態）。`, '算法：每一項的質量平均分給它在模型裡的組件，', '取組件中心加權；線材與扣件放在機架中心。'], { fs: 2.4, width: 118 }),
    T(214, 118, '四、沙崙賽道模擬（車行，過不去時改四足步行；不飛、不用推進器）', { fs: 3.2, w: 700 }), table(214, 121, [8, 38, 16, 130], sim, { rh: 5.9, fs: 2.3, tight: true, color: (i, j, c) => (j === 2 ? ({ 通過: '#1f7a4d', 有風險: '#9a5f00', 不通過: '#c4101a' })[c] : undefined) }),
    para(214, 176, ['模擬把每個輪子的胎面當成一圈接觸點，和履帶車用同一套接觸與摩擦模型；接觸剛性依車重調低。',
      '輪馬達堵轉扭矩取 25D 9.7:1 同級市售品的典型值（假設），經齒圈 105:8：每側兩輪推力額定 28 N、短時 57 N，平地 0.8 m/s。',
      '輪子卡住或仰角過大、倒車重試也過不去時，改用四足步行再試：輪子鎖住當腳，四條腿輪流往前跨（步幅 ±25°，有障礙時前跨到 70°），',
      '跨步的腿靠外展抬離地面。平地步行約 0.18 m/s。髖伺服扭矩上限 5.4 N·m（55 kg·cm）；擺速與步幅是假設值。',
      '步行沒有多過任何一關：15 cm 橫桿高過起落架底面（125 mm），機腹架在橫桿上，腿伸直也搆不到地；20 cm 的階梯與礫石堆的陡坡同樣上不去。',
      '實機遇到這些障礙會改用飛行、翻滾或推力輔助，這個模擬沒有包含。'], { fs: 2.3, width: 190, lh: 3.6 }),
    para(14, 156, ['出處欄的「論文」＝ Sihite, Kalantari, Nemovi, Ramezani, Gharib, "Multi-Modal Mobility Morphobot (M4) with appendage repurposing',
      'for locomotion plasticity enhancement", Nature Communications 14, 3323 (2023)。', '紅字是這個參考模型自己補的，不能當成實機尺寸。'], { fs: 2.3, c: '#555' }),
  ].join(''));
}
// 採購件對應型號表與組成圖：由 tank600/cad/compo_books.py 產生（先跑它，產物在 out/sheets/compo_m4.json），接在零件表後面
{
  const cp = JSON.parse(readFileSync(resolve(OUT, 'sheets/compo_m4.json'), 'utf8'));
  const at = SHEETS.findIndex((s) => s.no === 'M4-BOM-01') + 1;
  SHEETS.splice(at, 0, ...cp.filter((p) => !p.no.includes('-CP-')).concat(cp.filter((p) => p.no.includes('-CP-'))).map((p) => ({ no: p.no, title: p.title, scale: p.no.includes('-CP-') ? 'NTS' : '—', body: p.svg })));
}
// 封面
{
  const r = await render(1 / 4.3, { ...ISO, mode: 'shade' });
  const I = place(r, 20, 52, 1 / 4.3);
  const list = [['張', '圖號', '圖名', '比例'], ['1', 'M4-000', '封面與圖紙目錄', '—']].concat(SHEETS.map((s, i) => [i + 2, s.no, s.title, s.scale]));
  const two = list.length > 20, hf = Math.ceil((list.length - 1) / 2);          // 圖多的時候目錄排兩欄（不列比例）
  const y1 = 31 + (two ? hf + 1 : list.length) * 5.6, y2 = y1 + 11 + 9 * 5.6;      // 目錄表、規格表的底端：圖變多時下面的內容跟著往下排
  const idx = two ? [0, 1].map((c) => table(250 + c * 79, 31, [8, 25, 45], [list[0].slice(0, 3)].concat(list.slice(1 + c * hf, 1 + (c + 1) * hf).map((r) => r.slice(0, 3))), { rh: 5.6, fs: 2.45, tight: true })).join('')
    : table(250, 31, [10, 30, 86, 20], list, { rh: 5.6, fs: 2.7, tight: true });
  SHEETS.unshift({ no: 'M4-000', title: '封面與圖紙目錄', scale: '—', body: [I.svg,
    T(22, 28, 'M4 MORPHOBOT', { fs: 9, w: 800 }), T(22, 37, 'Multi-Modal Mobility Morphobot ・ 多模態變形機器人 ・ 參考模型設計圖', { fs: 4.2 }),
    T(250, 28, '圖紙目錄', { fs: 3.6, w: 700 }), idx,
    T(250, y1 + 8, '規格摘要', { fs: 3.6, w: 700 }), table(250, y1 + 11, [44, 102], [['項目', '數值'], ['外形（車行）', `${M.size.L}×${M.size.W}×${M.size.H} mm`], ['質量', '約 6.0 kg'], ['輪', '⌀250 導罩輪 ×4，輪馬達經輪緣齒圈驅動'], ['推進', '三葉槳 ×4，各約 2.2 kgf，合計約 9 kgf'], ['關節', '髖伺服 ×8（每條腿外展＋擺動）'], ['電池', '6S 40C 4000 mAh（24 V）'], ['運算', 'SAM3X8E、STM32H743、Jetson Nano'], ['形態', '車行、匍匐、站立、飛行、行走、翻滾等']], { rh: 5.6, fs: 2.7, tight: true }),
    para(250, y2 + 8, ['這是依公開論文重建的參考模型，不是原廠圖面：', '外形、輪徑、腿長、各組件質量與電控型號取自論文；', '機架與腿的細部形狀、齒比、輪圈支承、起落架是推定。', '逐項出處見 M4-DATA-01。不可直接作為製造依據。'], { fs: 2.8 }),
    para(250, y2 + 35, ['M4 由 Caltech、Northeastern 大學與 JPL 的研究人員開發，', '論文：Nature Communications 14, 3323（2023 年 6 月）。', '3D 檔：out/m4_morphobot.step、out/m4_morphobot.glb。'], { fs: 2.6, c: '#555' }),
  ].join('') });
}

const n = SHEETS.length;
const html = `<!doctype html><html><head><meta charset="utf-8"><style>@page{size:420mm 297mm;margin:0}body{margin:0}svg{display:block;page-break-after:always}</style></head><body>${SHEETS.map((s, i) => frame(s, i, n)).join('')}</body></html>`;
await page.setContent(html);
await page.waitForTimeout(500);
await page.pdf({ path: resolve(OUT, 'm4_drawings.pdf'), width: '420mm', height: '297mm', printBackground: true });
writeFileSync(resolve(OUT, 'm4_drawings_index.json'), JSON.stringify(SHEETS.map((s) => [s.no, s.title])));

// GLB：從建好的展示頁把 M4 轉出來（和頁面上「下載 GLB」同一支匯出程式）
const p2 = await browser.newPage();
await p2.goto(`file://${resolve(OUT, 'shalun_ky_rover.html')}`);
await p2.waitForFunction(() => window.SIM?.exportCar);
const b64 = await p2.evaluate(async () => { const u8 = new Uint8Array(await window.SIM.exportCar('M4')); let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(s); });
writeFileSync(resolve(OUT, 'm4_morphobot.glb'), Buffer.from(b64, 'base64'));
await browser.close();
console.log(`m4_drawings.pdf：${n} 張；m4_morphobot.glb ${(b64.length * 0.75 / 1024).toFixed(0)} KB`);
