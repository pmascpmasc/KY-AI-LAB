// The console, laid out at 1600 x 900: header, vehicle state, flippers, drive, stability schematic, power, views,
// the course profile and the callouts with leaders into the 3D model. update() redraws every live part from the
// simulation state and its readouts; nothing here computes physics.
import {DESIGNS, P, STAIRS, SLOPE, outlines} from './kin.js';

export const C = {ink: '#24272b', mute: '#868c93', faint: '#d3d7db', line: '#e0e3e6', panel: 'rgba(250,251,252,.94)', ac: '#e8742c', green: '#2f9e6a', red: '#d23a2e'};
export const VIEWS = ['hero', 'side', 'front', 'top', 'flipper', 'chase', 'stairs'];
const VIEW_LABEL = {hero: '主視', side: '側視', front: '正面', top: '俯視', flipper: '臂特寫', chase: '跟隨', stairs: '爬階'};
export const DISPLAY = ['labels', 'xray', 'lidar', 'camfov'];
const DISPLAY_LABEL = {labels: '標註 LABELS', xray: '透視 X-RAY', lidar: '雷達點雲 LIDAR', camfov: '相機視野 CAMERA'};
const TC = `"Noto Sans TC","PingFang TC","Microsoft JhengHei","WenQuanYi Zen Hei",system-ui,sans-serif`;
const MO = `"JetBrains Mono","SF Mono",Menlo,Consolas,"WenQuanYi Zen Hei Mono",monospace`;

const CSS = `
#app{font-family:${TC};color:${C.ink};-webkit-font-smoothing:antialiased;font-variant-numeric:tabular-nums}
.ui{position:absolute;inset:0;pointer-events:none}
.mo{font-family:${MO}}
.cp{position:absolute;background:${C.panel};border:1px solid ${C.line};border-radius:8px;box-shadow:0 2px 12px rgba(40,50,60,.07)}
.ph{position:absolute;display:flex;align-items:center;gap:8px;font:700 12px ${TC};letter-spacing:1px;white-space:nowrap}
.ph i{display:block;width:3px;height:14px;background:${C.ac}}
.ph em{font:600 9.5px ${MO};font-style:normal;color:${C.mute};letter-spacing:1.4px}
.pn{position:absolute;font:500 10px ${MO};color:${C.mute};letter-spacing:1px}
.k{position:absolute;font:500 11px ${TC};color:${C.mute};white-space:nowrap}
.k em{font:500 9px ${MO};font-style:normal;letter-spacing:1px;margin-left:4px}
.v{position:absolute;font:600 15px ${MO};color:${C.ink};text-align:right;white-space:nowrap}
.v small{font-size:10px;color:${C.mute};font-weight:500;margin-left:3px}
.bt{position:absolute;height:28px;padding:0 10px;display:flex;align-items:center;justify-content:center;gap:5px;border:1px solid ${C.faint};border-radius:5px;background:#fff;font:600 11.5px ${TC};color:${C.ink};white-space:nowrap;pointer-events:auto;cursor:pointer;user-select:none;box-sizing:border-box}
.bt:hover{filter:brightness(.97)}
.bt.on{background:${C.ink};border-color:${C.ink};color:#fff}
.bt.ac.on{background:${C.ac};border-color:${C.ac}}
.bt.dis{opacity:.35;pointer-events:none}
.chip{position:absolute;height:24px;padding:0 10px;border-radius:12px;display:flex;align-items:center;gap:7px;font:700 11.5px ${TC};color:#fff;white-space:nowrap}
.chip b{width:7px;height:7px;border-radius:50%;background:#fff;display:block}
input.rg{position:absolute;pointer-events:auto;accent-color:${C.ac};margin:0;height:18px;cursor:pointer}
.call{position:absolute;white-space:nowrap;padding:4px 8px;background:rgba(255,255,255,.92);border:1px solid ${C.line};border-radius:4px;font:700 13px ${TC};color:${C.ink};box-shadow:0 1px 6px rgba(0,0,0,.06)}
.call span{display:block;font:500 9px ${MO};letter-spacing:1.2px;color:${C.mute};margin-top:1px}
.cur{position:absolute;left:0;top:0;z-index:50;filter:drop-shadow(0 1px 2px rgba(0,0,0,.35));display:none}
.ring{position:absolute;width:38px;height:38px;margin:-19px 0 0 -19px;border-radius:50%;border:2px solid ${C.ac};opacity:0;z-index:49}
.banner{position:absolute;left:800px;top:104px;transform:translateX(-50%);padding:7px 16px;border-radius:6px;font:700 14px ${TC};color:#fff;white-space:nowrap;display:none}
.tour{position:absolute;left:800px;top:72px;transform:translateX(-50%);display:flex;align-items:center;gap:7px;height:24px;padding:0 12px;border:1px solid ${C.line};border-radius:12px;background:rgba(255,255,255,.95);font:600 11px ${TC};white-space:nowrap;cursor:pointer;pointer-events:auto}
.tour i{display:block;width:7px;height:7px;border-radius:50%;background:${C.ac}}
.tour.on i{animation:bl 1.2s steps(2) infinite}
@keyframes bl{50%{opacity:.15}}
`;
const el = (h) => {
  const d = document.createElement('div');
  d.innerHTML = h.trim();
  return d.firstElementChild;
};
const svgEl = (tag, attrs) => {
  const n = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const k in attrs) n.setAttribute(k, attrs[k]);
  return n;
};
const clampN = (x, a, b) => Math.min(b, Math.max(a, x));
const f1 = (v) => (Math.abs(v) < 0.05 ? '0.0' : v.toFixed(1));

export function createConsole(app) {
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);
  const ui = el(`<div class="ui"></div>`);
  app.appendChild(ui);
  const add = (h) => ui.appendChild(el(h));
  const els = {};
  const panel = (x, y, w, h, title, en, n) => {
    add(`<div class="cp" style="left:${x}px;top:${y}px;width:${w}px;height:${h}px"></div>`);
    add(`<div class="ph" style="left:${x + 14}px;top:${y + 12}px"><i></i>${title}<em>${en}</em></div>`);
    add(`<div class="pn" style="right:${1600 - x - w + 14}px;top:${y + 14}px">${n}</div>`);
  };
  const row = (x, y, w, k, en, id, unit) => {
    add(`<div class="k" style="left:${x}px;top:${y}px">${k}<em>${en}</em></div>`);
    els[id] = add(`<div class="v" style="right:${1600 - x - w}px;top:${y - 3}px">–</div>`);
    els[id].dataset.unit = unit;
  };
  const setV = (id, txt) => {
    const n = els[id];
    const u = n.dataset.unit;
    const h = u ? `${txt}<small>${u}</small>` : txt;
    if (n._h !== h) n.innerHTML = n._h = h;
  };
  const button = (id, x, y, w, label, cls = '') => {
    els[id] = add(`<div class="bt ${cls}" style="left:${x}px;top:${y}px;width:${w}px">${label}</div>`);
    return els[id];
  };

  // ------------------------------------------------------------ header
  add(`<div style="position:absolute;left:0;top:0;width:132px;height:88px;background:${C.ac}"></div>`);
  add(`<div class="mo" style="position:absolute;left:26px;top:22px;color:#fff;font-size:34px;font-weight:800;font-style:italic;letter-spacing:-1px">KY</div>`);
  add(`<div class="mo" style="position:absolute;left:28px;top:62px;color:#fff;font-size:9px;letter-spacing:2px;opacity:.85">ROVER-01</div>`);
  add(`<div class="mo" style="position:absolute;left:154px;top:10px;font-size:36px;font-style:italic;font-weight:800;letter-spacing:-1px">KY ROVER-01</div>`);
  add(`<div style="position:absolute;left:156px;top:56px;font-size:15px;font-weight:600;letter-spacing:4px">自主越野車 · 爬階模擬器 <span class="mo" style="font-size:10px;letter-spacing:2px;color:${C.mute};margin-left:8px">STAIR-CLIMBING SIMULATOR</span></div>`);
  add(`<div style="position:absolute;right:24px;top:20px;padding:6px 12px;border:1px dashed ${C.ac};border-radius:5px;font-size:12px;font-weight:600;color:${C.ink};background:rgba(255,255,255,.8)">概念示意｜所有尺寸為假設值，待工程驗證</div>`);
  add(`<div class="mo" style="position:absolute;right:24px;top:56px;font-size:10px;letter-spacing:1.4px;color:${C.mute}">${P.steps} 階 · 級高 ${P.rise * 1000} mm · 級深 ${P.run * 1000} mm · 斜率 ${SLOPE.toFixed(1)}°</div>`);
  // the vehicle: the concept's proportions, or the sweep's recommendation (sweep/RESULTS.md)
  add(`<div class="k" style="left:640px;top:12px">車輛設計<em>DESIGN</em></div>`);
  Object.entries(DESIGNS).forEach(([id, d], i) => button('design-' + id, 640 + i * 178, 32, 172, `${d.name}<span class="mo" style="font-size:9.5px;font-weight:500;opacity:.75">${d.note}</span>`));
  els.tour = add(`<div class="tour"><i></i><span>自動導覽中 · 點任意處接手</span></div>`);
  els.banner = add(`<div class="banner"></div>`);

  // ------------------------------------------------------------ 01 vehicle state
  panel(24, 104, 300, 262, '機體狀態', 'VEHICLE', '01');
  add(`<div class="k" style="left:38px;top:146px">俯仰角<em>PITCH</em></div>`);
  els.pitch = add(`<div class="mo" style="position:absolute;left:36px;top:160px;font-size:46px;font-weight:700;letter-spacing:-1.5px">0.0°</div>`);
  els.chip = add(`<div class="chip" style="right:1290px;top:150px"><b></b><span>停止</span></div>`);
  els.why = add(`<div class="k" style="right:1290px;top:182px;font-size:10.5px"></div>`);
  row(38, 230, 272, '位置', 'X', 'x', 'm');
  row(38, 256, 272, '前軸所在階', 'STEP', 'step', '');
  row(38, 282, 272, '履帶速度', 'BELT', 'belt', 'm/s');
  row(38, 308, 272, '對地速度', 'GROUND', 'ground', 'm/s');
  row(38, 334, 272, '重心高度', 'COM', 'comy', 'm');

  // ------------------------------------------------------------ 02 flippers
  panel(24, 378, 300, 236, '輔助履帶臂', 'FLIPPERS', '02');
  const dial = (cx, label) => {
    const s = svgEl('svg', {width: 120, height: 92, style: `position:absolute;left:${cx - 60}px;top:414px;overflow:visible`});
    s.appendChild(svgEl('path', {d: 'M18 52 A42 42 0 0 1 102 52', fill: 'none', stroke: C.line, 'stroke-width': 6}));
    s.appendChild(svgEl('line', {x1: 18, y1: 52, x2: 102, y2: 52, stroke: C.faint, 'stroke-dasharray': '2 3'}));
    const tgt = svgEl('line', {x1: 60, y1: 52, x2: 60, y2: 14, stroke: C.faint, 'stroke-width': 2});
    const arm = svgEl('line', {x1: 60, y1: 52, x2: 102, y2: 52, stroke: C.ink, 'stroke-width': 5, 'stroke-linecap': 'round'});
    s.appendChild(tgt);
    s.appendChild(arm);
    s.appendChild(svgEl('circle', {cx: 60, cy: 52, r: 6, fill: C.ink}));
    ui.appendChild(s);
    // the arm sweeps one side only (front: right, rear: left, at most 70 deg), so the text sits on the other side
    const flip = label.startsWith('後');
    const pos = flip ? `left:${cx - 8}px;width:70px;text-align:right` : `left:${cx - 62}px;width:70px;text-align:left`;
    add(`<div class="k" style="${pos};top:476px">${label}</div>`);
    const val = add(`<div class="mo" style="position:absolute;${pos};top:490px;font-size:17px;font-weight:700">0°</div>`);
    return {arm, tgt, val, flip};
  };
  els.dF = dial(98, '前臂 FRONT');
  els.dR = dial(250, '後臂 REAR');
  button('auto', 38, 524, 132, '自動 AUTO', 'ac');
  button('manual', 178, 524, 132, '手動 MANUAL');
  add(`<div class="k" style="left:38px;top:562px">前 F</div>`);
  els.sF = add(`<input class="rg" type="range" min="${P.flipLim[0]}" max="${P.flipLim[1]}" step="1" value="25" style="left:70px;top:560px;width:240px">`);
  add(`<div class="k" style="left:38px;top:586px">後 R</div>`);
  els.sR = add(`<input class="rg" type="range" min="${P.flipLim[0]}" max="${P.flipLim[1]}" step="1" value="25" style="left:70px;top:584px;width:240px">`);

  // ------------------------------------------------------------ 05 drive
  panel(24, 626, 300, 172, '驅動', 'DRIVE', '05');
  button('rev', 38, 664, 84, '◀ 倒車');
  button('stop', 130, 664, 84, '■ 停止');
  button('fwd', 222, 664, 88, '前進 ▶');
  add(`<div class="k" style="left:38px;top:708px">速度上限<em>SPEED</em></div>`);
  els.speed = add(`<input class="rg" type="range" min="10" max="100" step="5" value="100" style="left:38px;top:728px;width:150px">`);
  els.speedV = add(`<div class="mo" style="position:absolute;left:38px;top:750px;font-size:11px;color:${C.mute}"></div>`);
  els.gov = add(`<div class="k" style="left:38px;top:770px;font-size:10px;color:${C.ac}"></div>`);
  els.estop = add(`<div style="position:absolute;left:214px;top:702px;width:86px;height:86px;border-radius:50%;background:radial-gradient(circle at 40% 35%,#f05a4c,#c4221a 70%);border:6px solid #f0bf2e;box-sizing:border-box;display:flex;align-items:center;justify-content:center;flex-direction:column;color:#fff;font-size:15px;font-weight:800;cursor:pointer;pointer-events:auto;box-shadow:0 2px 6px rgba(0,0,0,.2)">急停<span class="mo" style="font-size:8px;letter-spacing:1px;font-weight:600">E-STOP</span></div>`);

  // ------------------------------------------------------------ 03 stability
  panel(1276, 104, 300, 300, '爬階穩定性', 'STABILITY', '03');
  const SW = 272;
  const SH = 170;
  const sch = svgEl('svg', {width: SW, height: SH, style: `position:absolute;left:1290px;top:138px;overflow:hidden;border-radius:4px;background:#f3f4f6`});
  ui.appendChild(sch);
  const g = {
    ter: svgEl('path', {fill: '#d5d8dc', stroke: '#a9aeb4', 'stroke-width': 1}),
    hulls: svgEl('g', {}),
    grav: svgEl('line', {stroke: C.ink, 'stroke-width': 1, 'stroke-dasharray': '3 3'}),
    arm: svgEl('line', {stroke: C.ac, 'stroke-width': 1.5}),
    arc: svgEl('path', {fill: 'rgba(232,116,44,.18)', stroke: C.ac, 'stroke-width': 1}),
    cts: svgEl('g', {}),
    com: svgEl('g', {}),
  };
  g.com.appendChild(svgEl('circle', {r: 6, fill: '#fff', stroke: C.ink, 'stroke-width': 1.5}));
  g.com.appendChild(svgEl('path', {d: 'M-6 0A6 6 0 0 1 0 -6V0ZM6 0A6 6 0 0 1 0 6V0Z', fill: C.ink}));
  for (const k of ['ter', 'hulls', 'arc', 'grav', 'arm', 'cts', 'com']) sch.appendChild(g[k]);
  add(`<div class="k" style="left:1292px;top:312px;font-size:10px">側視剖面 · 與 3D 模型同一組數學 · 1 格 = 10 cm</div>`);
  row(1290, 334, 272, '後翻餘裕', 'REAR TIP', 'back', '°');
  row(1290, 358, 272, '接觸階緣 / 接觸點', 'CONTACTS', 'cts', '');
  els.tipWarn = add(`<div class="k" style="left:1290px;top:382px;font-size:10px;color:${C.red}"></div>`);

  // ------------------------------------------------------------ 04 power
  panel(1276, 416, 300, 198, '驅動負載', 'LOAD', '04');
  row(1290, 452, 272, '所需牽引力', 'TRACTION', 'force', 'N');
  row(1290, 478, 272, '每側鏈輪扭矩', 'TORQUE', 'torque', 'N·m');
  add(`<div style="position:absolute;left:1290px;top:502px;width:272px;height:6px;border-radius:3px;background:${C.line}"></div>`);
  els.tbar = add(`<div style="position:absolute;left:1290px;top:502px;width:0;height:6px;border-radius:3px;background:${C.ac}"></div>`);
  row(1290, 520, 272, '電池功率', 'POWER', 'power', 'W');
  row(1290, 546, 272, `電流 @ ${P.vBus} V`, 'CURRENT', 'amps', 'A');
  add(`<div class="k" style="left:1290px;top:574px;font-size:9.5px;line-height:13px">假設：${P.mass} kg、滾阻係數 ${P.mu}、傳動效率 ${P.eta * 100}%<br>F = m·g·(sinθ + μ·cosθ)，兩側平分</div>`);

  // ------------------------------------------------------------ 06 views and displays
  panel(1276, 626, 300, 172, '檢視', 'VIEW', '06');
  VIEWS.forEach((v, i) => button('view-' + v, 1290 + (i % 4) * 68, 660 + Math.floor(i / 4) * 32, 64, VIEW_LABEL[v]));
  DISPLAY.forEach((d, i) => button('disp-' + d, 1290 + (i % 2) * 140, 730 + Math.floor(i / 2) * 32, 132, DISPLAY_LABEL[d], 'ac'));

  // ------------------------------------------------------------ 07 course profile
  const CX = 344;
  const CW = 912;
  add(`<div class="cp" style="left:${CX}px;top:810px;width:${CW}px;height:72px"></div>`);
  add(`<div class="ph" style="left:${CX + 14}px;top:820px"><i></i>路線剖面<em>COURSE · 俯仰角紀錄</em></div>`);
  add(`<div class="pn" style="right:${1600 - CX - CW + 14}px;top:822px">07</div>`);
  const crs = svgEl('svg', {width: CW - 220, height: 56, style: `position:absolute;left:${CX + 200}px;top:818px;overflow:visible`});
  ui.appendChild(crs);
  const cx0 = P.xMin - 0.1;
  const cx1 = P.xMax + 0.3;
  const cxs = (x) => ((x - cx0) / (cx1 - cx0)) * (CW - 220);
  const cys = (y) => 50 - (y / STAIRS.height) * 34;
  {
    let d = `M0 ${cys(0)}`;
    for (const t of STAIRS.treads.slice(1)) d += ` H${cxs(t.x0).toFixed(1)} V${cys(t.y).toFixed(1)}`;
    d += ` H${CW - 220} V54 H0Z`;
    crs.appendChild(svgEl('path', {d, fill: '#e4e6e9', stroke: '#b8bdc2'}));
  }
  const ptY = (p) => 50 - (p / 40) * 46;
  crs.appendChild(svgEl('line', {x1: 0, x2: CW - 220, y1: ptY(SLOPE), y2: ptY(SLOPE), stroke: C.faint, 'stroke-dasharray': '3 3'}));
  crs.appendChild(svgEl('text', {x: 2, y: ptY(SLOPE) - 3, 'font-size': 9, fill: C.mute, 'font-family': MO})).textContent = `樓梯斜率 ${SLOPE.toFixed(1)}°`;
  const trace = svgEl('polyline', {fill: 'none', stroke: C.ac, 'stroke-width': 1.6});
  crs.appendChild(trace);
  const mark = svgEl('g', {});
  mark.appendChild(svgEl('line', {y1: -2, y2: 54, stroke: C.ink, 'stroke-width': 1}));
  mark.appendChild(svgEl('circle', {r: 3.5, fill: C.ink}));
  crs.appendChild(mark);
  add(`<div class="k" style="left:${CX + 16}px;top:846px;font-size:10px;line-height:14px">灰：樓梯剖面<br><span style="color:${C.ac}">橘：俯仰角 0–40°</span></div>`);
  const hist = [];

  // ------------------------------------------------------------ callouts, cursor, ring
  const lead = svgEl('svg', {width: 1600, height: 900, style: 'position:absolute;left:0;top:0;overflow:visible'});
  ui.insertBefore(lead, ui.firstChild);
  const CALL = {
    estop: ['實體急停', 'E-STOP', [-150, -70]],
    lidar: ['3D 雷達', 'LIDAR', [60, -86]],
    camera: ['雙目相機', 'STEREO CAMERA', [70, -40]],
    flipper: ['可動輔助履帶臂', 'FLIPPER × 4', [60, 50]],
    track: ['主履帶', 'MAIN TRACK', [-170, 60]],
  };
  const calls = {};
  for (const k in CALL) {
    const n = add(`<div class="call">${CALL[k][0]}<span>${CALL[k][1]}</span></div>`);
    const l = svgEl('polyline', {fill: 'none', stroke: C.ink, 'stroke-width': 1});
    const d = svgEl('circle', {r: 3, fill: C.ac});
    lead.appendChild(l);
    lead.appendChild(d);
    calls[k] = {n, l, d, off: CALL[k][2]};
  }
  const cur = add(`<svg class="cur" width="22" height="26" viewBox="0 0 22 26"><path d="M2 2 L2 21 L7 16.5 L10.5 24 L14 22.5 L10.5 15 L17 15 Z" fill="#fff" stroke="#1d1f22" stroke-width="1.6" stroke-linejoin="round"/></svg>`);
  const ring = add(`<div class="ring"></div>`);

  // ------------------------------------------------------------ redraw from the frame's state
  function update(s, r, st) {
    els.pitch.textContent = `${f1(s.th)}°`;
    const moving = Math.abs(s.vg) > 0.005;
    let chip = ['停止 STOP', C.mute];
    let why = '';
    if (s.estop) [chip, why] = [['急停 E-STOP', C.red], '已鎖定 · 再按一次解除'];
    else if (s.stall) [chip, why] = [['打滑 STALL', C.red], s.stall.why === 'body' ? '車體撞到踢面 · 抬起前臂' : '履帶前緣接觸點過陡'];
    else if (moving && Math.abs(s.th) > 4) chip = ['爬階 CLIMBING', C.ac];
    else if (moving) chip = ['行駛 DRIVE', C.green];
    else if (s.atEnd) why = '已到路線端點';
    els.chip.style.background = chip[1];
    if (els.chip._t !== chip[0]) els.chip.lastChild.textContent = els.chip._t = chip[0];
    if (els.why._t !== why) els.why.textContent = els.why._t = why;
    setV('x', s.X.toFixed(2));
    setV('step', `${r.step} / ${P.steps}`);
    setV('belt', Math.abs(s.v).toFixed(2));
    setV('ground', Math.abs(s.vg).toFixed(2));
    setV('comy', r.com[1].toFixed(3));
    // banner
    const ban = s.estop ? ['急停已觸發：履帶與履帶臂鎖定', C.red] : s.stall ? [s.stall.why === 'body' ? '打滑：車體撞到第一階踢面，需要前臂先搭上階緣' : '打滑：接觸點太陡，履帶推不上去', C.red] : null;
    els.banner.style.display = ban ? 'block' : 'none';
    if (ban) {
      els.banner.style.background = ban[1];
      if (els.banner._t !== ban[0]) els.banner.textContent = els.banner._t = ban[0];
    }
    // flippers: dial arms (front points right, rear points left; up = positive)
    for (const [d, a, t] of [[els.dF, s.phF, st.fT], [els.dR, s.phR, st.rT]]) {
      const sg = d.flip ? -1 : 1;
      const p = (deg, len) => [60 + sg * len * Math.cos((deg * Math.PI) / 180), 52 - len * Math.sin((deg * Math.PI) / 180)];
      const [x, y] = p(a, 42);
      d.arm.setAttribute('x2', x.toFixed(1));
      d.arm.setAttribute('y2', y.toFixed(1));
      const [tx, ty] = p(t, 46);
      d.tgt.setAttribute('x2', tx.toFixed(1));
      d.tgt.setAttribute('y2', ty.toFixed(1));
      d.arm.setAttribute('stroke', Math.abs(a - t) > 0.5 ? C.ac : C.ink);
      d.val.textContent = `${a > 0.5 ? '+' : ''}${a.toFixed(0)}°`;
    }
    els.auto.classList.toggle('on', st.auto);
    els.manual.classList.toggle('on', !st.auto);
    for (const k of ['sF', 'sR']) els[k].disabled = st.auto;
    els.sF.style.opacity = els.sR.style.opacity = st.auto ? 0.4 : 1;
    if (st.auto) {
      els.sF.value = Math.round(s.phF);
      els.sR.value = Math.round(s.phR);
    }
    // drive
    els.rev.classList.toggle('on', st.drive < 0);
    els.fwd.classList.toggle('on', st.drive > 0);
    els.stop.classList.toggle('on', st.drive === 0);
    els.speedV.textContent = `${Math.round(st.speed * 100)}% · ${(st.speed * P.vMax).toFixed(2)} m/s`;
    els.gov.textContent = s.gov ? `AUTO 樓梯限速 ${P.vStair} m/s 啟用中` : '';
    // stability schematic: a 1.7 m x 1.07 m window centred on the centre of mass
    const sc = SW / 1.7;
    const ox = r.com[0] - 0.85;
    const oy = r.com[1] - 0.62;
    const X = (x) => ((x - ox) * sc).toFixed(1);
    const Y = (y) => (SH - (y - oy) * sc).toFixed(1);
    let d = `M-5 ${SH + 5} L-5 ${Y(0)}`;
    let py = 0;
    for (const t of STAIRS.treads.slice(1)) {
      d += ` L${X(t.x0)} ${Y(py)} L${X(t.x0)} ${Y(t.y)}`;
      py = t.y;
    }
    d += ` L${SW + 5} ${Y(STAIRS.height)} L${SW + 5} ${SH + 5}Z`;
    g.ter.setAttribute('d', d);
    const os = outlines(s);
    while (g.hulls.childNodes.length < os.length) g.hulls.appendChild(svgEl('path', {}));
    os.forEach((o, i) => {
      const n = g.hulls.childNodes[i];
      n.setAttribute('d', 'M' + o.pts.map((p) => `${X(p[0])} ${Y(p[1])}`).join('L') + 'Z');
      const body = o.id === 'body';
      n.setAttribute('fill', body ? 'rgba(232,116,44,.22)' : 'rgba(36,39,43,.16)');
      n.setAttribute('stroke', body ? C.ac : C.ink);
      n.setAttribute('stroke-width', 1);
    });
    g.com.setAttribute('transform', `translate(${X(r.com[0])} ${Y(r.com[1])})`);
    const gy = r.com[1] - 0.6;
    g.grav.setAttribute('x1', X(r.com[0]));
    g.grav.setAttribute('y1', Y(r.com[1]));
    g.grav.setAttribute('x2', X(r.com[0]));
    g.grav.setAttribute('y2', Y(gy));
    g.arm.setAttribute('x1', X(r.com[0]));
    g.arm.setAttribute('y1', Y(r.com[1]));
    g.arm.setAttribute('x2', X(r.rear.x));
    g.arm.setAttribute('y2', Y(r.rear.y));
    {
      // the wedge between the vertical and the line to the rear-most contact: the rear tip-over margin
      const R = 0.16;
      const a0 = -Math.PI / 2;
      const a1 = Math.atan2(r.rear.y - r.com[1], r.rear.x - r.com[0]);
      const p0 = [r.com[0] + R * Math.cos(a0), r.com[1] + R * Math.sin(a0)];
      const p1 = [r.com[0] + R * Math.cos(a1), r.com[1] + R * Math.sin(a1)];
      const sweep = a1 < a0 ? 1 : 0;
      g.arc.setAttribute('d', `M${X(r.com[0])} ${Y(r.com[1])} L${X(p0[0])} ${Y(p0[1])} A${(R * sc).toFixed(1)} ${(R * sc).toFixed(1)} 0 0 ${sweep} ${X(p1[0])} ${Y(p1[1])}Z`);
    }
    while (g.cts.childNodes.length < s.cs.length) g.cts.appendChild(svgEl('circle', {r: 3.2, fill: C.ac, stroke: '#fff', 'stroke-width': 1}));
    g.cts.childNodes.forEach((n, i) => {
      const c = s.cs[i];
      n.style.display = c ? '' : 'none';
      if (c) {
        n.setAttribute('cx', X(c.x));
        n.setAttribute('cy', Y(c.y));
      }
    });
    setV('back', f1(r.back));
    els.back.style.color = r.back < 5 ? C.red : C.ink;
    els.tipWarn.textContent = r.back < 0 ? '重心已越過最後接觸點：正在向後翻' : r.fwd < 0 ? '重心越過最前接觸點：向前翻落中（由臂承接）' : '';
    setV('cts', `${r.noses} / ${r.contacts}`);
    // power
    setV('force', Math.max(0, r.F).toFixed(0));
    setV('torque', r.torque.toFixed(1));
    els.tbar.style.width = `${Math.min(272, (r.torque / 20) * 272).toFixed(0)}px`;
    setV('power', r.power.toFixed(0));
    setV('amps', r.amps.toFixed(1));
    // course
    const last = hist[hist.length - 1];
    if (!last || Math.abs(last[0] - s.X) > 0.004) {
      hist.push([s.X, s.th]);
      if (hist.length > 900) hist.shift();
      trace.setAttribute('points', hist.map(([x, p]) => `${cxs(x).toFixed(1)},${ptY(Math.max(-2, p)).toFixed(1)}`).join(' '));
    }
    mark.setAttribute('transform', `translate(${cxs(s.X).toFixed(1)} 0)`);
    mark.lastChild.setAttribute('cy', ptY(s.th).toFixed(1));
    // views and displays
    for (const id in DESIGNS) els['design-' + id].classList.toggle('on', st.design === id);
    for (const v of VIEWS) els['view-' + v].classList.toggle('on', st.view === v);
    for (const k of DISPLAY) els['disp-' + k].classList.toggle('on', !!st.disp[k]);
    els.tour.classList.toggle('on', st.tour);
    els.tour.lastChild.textContent = st.tour ? '自動導覽中 · 點任意處接手' : '手動操作中 · 25 秒無操作後恢復導覽（點此立即開始）';
  }
  function placeCalls(screen, on) {
    for (const k in calls) {
      const c = calls[k];
      const p = screen[k];
      const vis = on > 0.02 && p;
      c.n.style.display = c.l.style.display = c.d.style.display = vis ? '' : 'none';
      if (!vis) continue;
      // labels stay in the open middle of the console, between the side panels and above the course strip
      const [ox, oy] = c.off;
      const w = c.n.offsetWidth || 90;
      const lx = ox < 0 ? clampN(p[0] + ox, 344 + w, 1262) : clampN(p[0] + ox, 344, 1262 - w);
      const ly = clampN(p[1] + oy, 128, 788);
      const left = ox < 0 ? lx - w : lx;
      c.n.style.left = `${left.toFixed(0)}px`;
      c.n.style.top = `${(ly - 18).toFixed(0)}px`;
      c.n.style.opacity = on;
      const ex = ox < 0 ? lx : lx;
      const kx = p[0] + (lx - p[0]) * 0.55;
      c.l.setAttribute('points', `${p[0].toFixed(1)},${p[1].toFixed(1)} ${kx.toFixed(1)},${ly.toFixed(1)} ${ex.toFixed(1)},${ly.toFixed(1)}`);
      c.l.style.opacity = on;
      c.d.setAttribute('cx', p[0].toFixed(1));
      c.d.setAttribute('cy', p[1].toFixed(1));
    }
  }
  return {root: ui, els, update, placeCalls, cur, ring, clearTrace: () => hist.splice(0)};
}
