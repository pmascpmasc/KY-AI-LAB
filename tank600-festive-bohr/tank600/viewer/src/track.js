// 履帶路徑：帶體內面貼著各輪的包絡線（每個輪一段圓弧，加上到下一輪的切線）。
// 物理模擬（履齒的位置與速度）和畫面（履齒沿履帶跑）共用這份路徑，兩邊才會一致。
// 與 tank600r/cad/chassis.py 的 hull_segments 同一套算法。座標：x 前、y 上，單位 m。

const TAU = 2 * Math.PI;

// circles = [[x, y, r], ...]，逆時針排列（底部往前、前端往上、頂部往後）。回傳每 ds 一筆的查表。
export function makePath(circles, ds = 0.001) {
  const n = circles.length;
  const tg = [];
  for (let i = 0; i < n && n > 1; i++) {
    const [x1, y1, r1] = circles[i];
    const [x2, y2, r2] = circles[(i + 1) % n];
    let ux = x2 - x1;
    let uy = y2 - y1;
    const ln = Math.hypot(ux, uy);
    ux /= ln; uy /= ln;
    const a = (r1 - r2) / ln;
    const b = Math.sqrt(1 - a * a);
    const nx = ux * a + uy * b;                       // 切線的外法向
    const ny = uy * a - ux * b;
    tg.push({ ang: Math.atan2(ny, nx), p: [x1 + r1 * nx, y1 + r1 * ny], q: [x2 + r2 * nx, y2 + r2 * ny] });
  }
  const segs = [];
  if (n === 1) segs.push({ arc: true, x: circles[0][0], y: circles[0][1], r: circles[0][2], a0: -Math.PI / 2, len: TAU * circles[0][2] });   // 單一個輪子：整圈圓，從底部往前
  for (let i = 0; i < n && n > 1; i++) {
    const [x, y, r] = circles[i];
    const a0 = tg[(i + n - 1) % n].ang;
    const a1 = a0 + ((((tg[i].ang - a0) % TAU) + TAU) % TAU);
    segs.push({ arc: true, x, y, r, a0, len: (a1 - a0) * r });
    const { p, q } = tg[i];
    segs.push({ arc: false, p, q, len: Math.hypot(q[0] - p[0], q[1] - p[1]) });
  }
  const L = segs.reduce((s, g) => s + g.len, 0);
  const N = Math.ceil(L / ds);
  const step = L / N;
  const X = new Float64Array(N + 2);
  const Y = new Float64Array(N + 2);
  const TX = new Float64Array(N + 2);
  const TY = new Float64Array(N + 2);
  const K = new Float64Array(N + 2);
  let k = 0;
  let acc = 0;
  for (let i = 0; i <= N; i++) {
    const s = Math.min(i * step, L - 1e-12);
    while (k < segs.length - 1 && s > acc + segs[k].len) { acc += segs[k].len; k++; }
    const g = segs[k];
    const d = s - acc;
    if (g.arc) {
      const a = g.a0 + d / g.r;
      X[i] = g.x + g.r * Math.cos(a); Y[i] = g.y + g.r * Math.sin(a);
      TX[i] = -Math.sin(a); TY[i] = Math.cos(a); K[i] = 1 / g.r;
    } else {
      const tx = (g.q[0] - g.p[0]) / g.len;
      const ty = (g.q[1] - g.p[1]) / g.len;
      X[i] = g.p[0] + tx * d; Y[i] = g.p[1] + ty * d; TX[i] = tx; TY[i] = ty; K[i] = 0;
    }
  }
  X[N + 1] = X[1]; Y[N + 1] = Y[1]; TX[N + 1] = TX[1]; TY[N + 1] = TY[1]; K[N + 1] = K[1];
  return { L, N, step, X, Y, TX, TY, K };
}

// 路徑上弧長 s 處：位置 (x, y)、切向 (tx, ty)、曲率 k。外法向 = (ty, -tx)。
export function pathAt(P, s, o) {
  s = ((s % P.L) + P.L) % P.L;
  const f = s / P.step;
  let i = f | 0;
  if (i >= P.N) i = P.N - 1;
  const t = f - i;
  o.x = P.X[i] + (P.X[i + 1] - P.X[i]) * t;
  o.y = P.Y[i] + (P.Y[i + 1] - P.Y[i]) * t;
  o.tx = P.TX[i] + (P.TX[i + 1] - P.TX[i]) * t;
  o.ty = P.TY[i] + (P.TY[i + 1] - P.TY[i]) * t;
  o.k = P.K[i];
  return o;
}

// 一台車的所有履帶圈。TANK 系列每側一圈；KY ROVER 每側三圈（主履帶＋前、後履帶臂）。
// 物理模擬與畫面都從這裡拿：側別、路徑（履帶臂是臂水平時的路徑）、履齒數與節距、橫向位置、履齒斷面。
// 履帶臂另外帶 arm = { end: 0 前／1 後, sign, pivot }：臂角 θ（往上為正）時，路徑繞 pivot 轉 sign·θ。
const MM = 0.001;
export function trackLoops(def) {
  if (!def.tracks && !def.track) return [];              // 輪式的車（M4）沒有履帶
  const src = def.tracks || ['l', 'r'].map((side) => ({ ...def.track, side, part: `belt_${side}` }));
  return src.map((t) => {
    const path = makePath(t.circles.map(([x, y, r]) => [x * MM, y * MM, r * MM]));
    const n = t.n ?? Math.round((path.L + 2 * Math.PI * (t.t + t.lug / 2) * MM) / (t.lug_pitch * MM));
    return {
      part: t.part, side: t.side === 'l' ? 0 : 1, z: (t.side === 'l' ? -1 : 1) * t.y * MM, w: t.w * MM, path, n, pitch: path.L / n,
      offBand: t.t * MM, offTip: (t.t + t.lug) * MM, tipPhase: t.grouser_phase ?? 0, grouser: t.grouser, guide: t.guide || null,
      // M4 的腿：t.leg = 第幾條腿（各自一個角度），角度往前擺為正
      arm: t.arm ? { end: t.arm === 'F' ? 0 : 1, sign: t.arm === 'F' ? 1 : -1, pivot: [t.pivot[0] * MM, t.pivot[1] * MM] }
        : t.leg != null ? { end: t.leg, sign: 1, pivot: [t.pivot[0] * MM, t.pivot[1] * MM] } : null,
    };
  });
}
