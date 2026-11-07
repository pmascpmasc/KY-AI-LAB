// The page you drive. The simulation runs at a fixed 120 Hz; buttons, sliders, keys, a drag orbit and a wheel zoom
// steer it. Left alone it tours itself with a cursor that presses the same buttons; any click, drag, wheel or key hands
// control to the visitor, and 25 s of quiet hands it back.
import {P, AXLE_F, DESIGNS, bodyToWorld, createSim, readouts, step, tipF, useDesign} from './kin.js';
import {createConsole, DISPLAY, VIEWS} from './console.js';
import {createStage} from './stage.js';

const W = 1600;
const H = 900;
const DT = 1 / 120;
const IDLE = 25;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const ease = (u) => (u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2);

// camera per view: a target on the vehicle and an offset from it (world axes; the vehicle drives along +X)
const VIEW_FN = {
  hero: (c) => ({t: c, o: [2.3, 1.05, 2.45]}),
  side: (c) => ({t: [c[0] + 0.15, c[1] - 0.05, 0], o: [0, 0.22, 4.9]}),
  front: (c) => ({t: c, o: [3.0, 0.62, 0.75]}),
  top: (c) => ({t: c, o: [0.05, 4.4, 0.55]}),
  flipper: (c, s) => {
    const p = bodyToWorld(s, [AXLE_F[0] + 0.12, 0]);
    return {t: [p[0], p[1], 0.32], o: [0.95, 0.38, 1.15]};
  },
  chase: (c) => ({t: [c[0] + 0.8, c[1] + 0.05, 0], o: [-2.7, 1.35, 0.75]}),
  stairs: (c) => ({t: c, o: [-1.9, 1.4, 2.45]}),
};

const CSS = `
html,body{margin:0;height:100%;background:#e7e8ea;overflow:hidden}
#app{position:absolute;left:0;top:0;width:${W}px;height:${H}px;transform-origin:0 0}
#gl{position:absolute;left:0;top:0;width:${W}px;height:${H}px;touch-action:none;cursor:grab}
#gl.drag{cursor:grabbing}
.turn{position:fixed;left:0;right:0;bottom:14px;text-align:center;font:600 12px system-ui,sans-serif;color:#868c93;display:none}
@media (orientation:portrait) and (max-width:820px){.turn{display:block}}
`;

export function runLive() {
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);
  const app = document.getElementById('app');
  const canvas = document.createElement('canvas');
  canvas.id = 'gl';
  app.appendChild(canvas);
  const st = createStage(canvas);
  const ui = createConsole(app);
  const note = document.createElement('div');
  note.className = 'turn';
  note.textContent = '橫放手機可看到完整控制台';
  document.body.appendChild(note);

  // ------------------------------------------------------------ sizing and quality
  const coarse = matchMedia('(pointer: coarse)').matches || Math.min(innerWidth, innerHeight) < 700;
  st.setQuality({shadow: coarse ? 1024 : 2048});
  let scale = 1;
  const fit = () => {
    scale = Math.min(innerWidth / W, innerHeight / H);
    app.style.transform = `translate(${(innerWidth - W * scale) / 2}px, ${(innerHeight - H * scale) / 2}px) scale(${scale})`;
    st.resize(W, H, clamp((devicePixelRatio || 1) * scale, 0.75, coarse ? 1.25 : 2));
  };
  fit();
  addEventListener('resize', fit);

  // ------------------------------------------------------------ state
  const s = createSim(P.xMin + 0.3);
  const inp = {drive: 0, speed: 1, auto: true, fCmd: 25, rCmd: 25};
  let view = 'hero';
  const disp = Object.fromEntries(DISPLAY.map((k) => [k, k === 'labels' ? 1 : 0]));
  const dispE = {...disp};
  const orbit = {az: 0, el: 0, k: 1};
  let camPos = null;
  let camTgt = null;
  let T = 0;
  let glow = 0;
  let lastPh = [s.phF, s.phR];

  // ------------------------------------------------------------ actions (buttons, keys and the tour all use these)
  const A = {
    fwd: () => !s.estop && (inp.drive = 1),
    rev: () => !s.estop && (inp.drive = -1),
    stop: () => (inp.drive = 0),
    estop: () => {
      s.estop = !s.estop;
      inp.drive = 0;
    },
    auto: () => (inp.auto = true),
    manual: () => {
      inp.auto = false;
      inp.fCmd = Math.round(s.phF);
      inp.rCmd = Math.round(s.phR);
    },
  };
  for (const v of VIEWS) A['view-' + v] = () => ((view = v), Object.assign(orbit, {az: 0, el: 0, k: 1}));
  // switching design rebuilds the vehicle and starts it again at the bottom of the course
  let design = 'concept';
  for (const id in DESIGNS) A['design-' + id] = () => {
    if (id === design) return;
    design = id;
    useDesign(id);
    st.rebuild();
    Object.assign(s, createSim(P.xMin + 0.3), {atEnd: false, stall: null, vg: 0, gov: false});
    inp.drive = 0;
    inp.fCmd = inp.rCmd = 25;
    ui.clearTrace();
  };
  for (const k of DISPLAY) A['disp-' + k] = () => (disp[k] = disp[k] ? 0 : 1);
  for (const id in A) {
    const n = ui.els[id];
    if (n) n.addEventListener('click', () => A[id]());
  }
  ui.els.speed.addEventListener('input', () => (inp.speed = Number(ui.els.speed.value) / 100));
  ui.els.sF.addEventListener('input', () => (inp.fCmd = Number(ui.els.sF.value)));
  ui.els.sR.addEventListener('input', () => (inp.rCmd = Number(ui.els.sR.value)));

  // ------------------------------------------------------------ the tour
  const near = (x) => Math.abs(s.X - x) < 1e-3;
  const TOUR = [
    {set: () => {
      A.auto();
      A['view-hero']();
      inp.speed = 1;
      ui.els.speed.value = 100;
      for (const k of DISPLAY) disp[k] = k === 'labels' ? 1 : 0;
      if (s.estop) A.estop();
    }},
    {skipIf: () => s.X < P.xMin + 0.35, n: 3},
    {click: 'view-side'},
    {click: 'rev'},
    {until: () => s.X < P.xMin + 0.31 || near(P.xMin), max: 40, then: () => A.stop()},
    {wait: 2.6},
    {click: 'fwd'},
    {until: () => s.X > -1.05, max: 10},
    {click: 'view-side'},
    {until: () => s.X > -0.42, max: 12},
    {click: 'view-flipper'},
    {until: () => s.X > 0.25, max: 14},
    {click: 'disp-lidar'},
    {click: 'view-chase'},
    {until: () => s.X > 0.95, max: 14},
    {click: 'disp-lidar'},
    {click: 'view-stairs'},
    {until: () => near(P.xMax), max: 25},
    {wait: 0.5},
    {click: 'disp-xray'},
    {click: 'view-top'},
    {wait: 3.2},
    {click: 'disp-xray'},
    {click: 'view-hero'},
    {click: 'disp-camfov'},
    {wait: 2.8},
    {click: 'disp-camfov'},
    {click: 'rev'},
    {wait: 1.4},
    {click: 'estop'},
    {wait: 2.4},
    {click: 'estop'},
    {click: 'view-side'},
    {click: 'rev'},
    {until: () => s.X < 1.25, max: 25},
    {click: 'view-stairs'},
    {until: () => s.X < -0.6, max: 30},
    {click: 'view-hero'},
    {until: () => near(P.xMin), max: 20},
  ];
  const tour = {on: true, i: 0, phase: 'start', t0: 0, from: [800, 450], to: [800, 450], pos: [800, 450]};
  let lastInput = -99;
  const spot = (id) => {
    const r = ui.els[id].getBoundingClientRect();
    const a = app.getBoundingClientRect();
    return [(r.left + r.width / 2 - a.left) / scale, (r.top + r.height / 2 - a.top) / scale];
  };
  const startTour = () => Object.assign(tour, {on: true, i: 0, phase: 'start', t0: T});
  const takeOver = () => {
    lastInput = T;
    if (tour.on) tour.on = false;
  };
  function runTour() {
    if (!tour.on) {
      ui.cur.style.display = 'none';
      if (T - lastInput > IDLE) startTour();
      return;
    }
    ui.cur.style.display = 'block';
    const stp = TOUR[tour.i];
    const next = () => {
      tour.i = (tour.i + 1) % TOUR.length;
      tour.phase = 'start';
      tour.t0 = T;
    };
    if (tour.phase === 'start') {
      tour.t0 = T;
      if (stp.set) return stp.set(), next();
      if (stp.skipIf) {
        if (stp.skipIf()) tour.i = (tour.i + stp.n) % TOUR.length;
        return next();
      }
      if (stp.click) {
        tour.from = tour.pos.slice();
        tour.to = spot(stp.click);
        tour.phase = 'move';
      } else tour.phase = 'hold';
    }
    const dt = T - tour.t0;
    if (tour.phase === 'move') {
      const u = ease(clamp(dt / 0.7, 0, 1));
      tour.pos = [tour.from[0] + (tour.to[0] - tour.from[0]) * u, tour.from[1] + (tour.to[1] - tour.from[1]) * u];
      if (u >= 1) {
        A[stp.click]();
        ui.ring.style.left = `${tour.to[0]}px`;
        ui.ring.style.top = `${tour.to[1]}px`;
        ui.ring.animate([{opacity: 0.9, transform: 'scale(.5)'}, {opacity: 0, transform: 'scale(1.4)'}], {duration: 450});
        tour.phase = 'after';
        tour.t0 = T;
      }
    } else if (tour.phase === 'after') {
      if (dt > 0.35) next();
    } else if (tour.phase === 'hold') {
      if (stp.wait !== undefined && dt >= stp.wait) next();
      if (stp.until && (stp.until() || dt > stp.max)) {
        if (stp.then) stp.then();
        next();
      }
    }
    ui.cur.style.transform = `translate(${tour.pos[0] - 2}px, ${tour.pos[1] - 2}px)`;
  }
  ui.els.tour.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    if (tour.on) takeOver();
    else startTour();
  });

  // ------------------------------------------------------------ visitor input
  let drag = null;
  addEventListener('pointerdown', (e) => {
    if (e.target === ui.els.tour || ui.els.tour.contains(e.target)) return;
    takeOver();
  }, true);
  canvas.addEventListener('pointerdown', (e) => {
    drag = {x: e.clientX, y: e.clientY, az: orbit.az, el: orbit.el};
    canvas.classList.add('drag');
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!drag) return;
    orbit.az = drag.az - ((e.clientX - drag.x) / scale) * 0.006;
    orbit.el = clamp(drag.el + ((e.clientY - drag.y) / scale) * 0.004, -0.5, 1.0);
  });
  const endDrag = () => {
    drag = null;
    canvas.classList.remove('drag');
  };
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    takeOver();
    orbit.k = clamp(orbit.k * Math.exp(e.deltaY * 0.0012), 0.45, 2.2);
  }, {passive: false});
  addEventListener('keydown', (e) => {
    takeOver();
    const k = e.key.toLowerCase();
    if (k === 'arrowup' || k === 'w') A.fwd();
    else if (k === 'arrowdown' || k === 's') A.rev();
    else if (k === ' ') (A.stop(), e.preventDefault());
    else if (k === 'e') A.estop();
    else if (k === 'x') A['disp-xray']();
    else if (k === 'l') A['disp-lidar']();
    else if (k >= '1' && k <= String(VIEWS.length)) A['view-' + VIEWS[Number(k) - 1]]();
  });

  // ------------------------------------------------------------ the loop
  let acc = 0;
  let prev = performance.now();
  function frame(now) {
    const dt = Math.min(0.1, (now - prev) / 1000);
    prev = now;
    T += dt;
    runTour();
    acc += dt;
    while (acc >= DT) {
      step(s, inp, DT);
      acc -= DT;
    }
    if (s.atEnd) inp.drive = 0;
    const r = readouts(s);
    // displays ease in and out
    for (const k of DISPLAY) dispE[k] += (disp[k] - dispE[k]) * (1 - Math.exp(-dt * 8));
    // the flipper glows while its actuator works
    const moving = Math.abs(s.phF - lastPh[0]) + Math.abs(s.phR - lastPh[1]) > 0.02;
    lastPh = [s.phF, s.phR];
    glow += ((moving ? 0.55 : 0) - glow) * (1 - Math.exp(-dt * 10));
    // camera: the view's target and offset, turned by the orbit, eased toward
    const c = bodyToWorld(s, [0, 0.12]);
    const v = VIEW_FN[view]([c[0], c[1], 0], s);
    const [ox, oy, oz] = v.o;
    const rr = Math.hypot(ox, oy, oz) * orbit.k;
    const az = Math.atan2(oz, ox) + orbit.az;
    const el = clamp(Math.asin(oy / Math.hypot(ox, oy, oz)) + orbit.el, -0.15, 1.45);
    const want = [v.t[0] + rr * Math.cos(el) * Math.cos(az), v.t[1] + rr * Math.sin(el), v.t[2] + rr * Math.cos(el) * Math.sin(az)];
    const k = camPos ? 1 - Math.exp(-dt * 3.2) : 1;
    camPos = camPos ? camPos.map((p, i) => p + (want[i] - p) * k) : want;
    camTgt = camTgt ? camTgt.map((p, i) => p + (v.t[i] - p) * k) : v.t.slice();
    st.frame(s, {pos: camPos, target: camTgt}, {t: T, xray: dispE.xray > 0.02 ? dispE.xray : 0, lidar: dispE.lidar, camfov: dispE.camfov, flipGlow: glow});
    ui.update(s, r, {auto: inp.auto, fT: inp.auto ? s.fA : inp.fCmd, rT: inp.auto ? s.rA : inp.rCmd, drive: inp.drive, speed: inp.speed, view, disp, tour: tour.on, design});
    // callouts follow their parts on screen
    const tip = tipF(s.phF);
    const an = st.rover.anchors;
    const scr = {
      estop: st.toScreen(an.estop),
      lidar: st.toScreen(an.lidar),
      camera: st.toScreen(an.camera),
      flipper: st.toScreen([tip[0], tip[1], P.flipZ + 0.05]),
      track: st.toScreen(an.track),
    };
    ui.placeCalls(scr, view === 'top' || view === 'chase' ? 0 : dispE.labels);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  // hooks for automated screenshots: stop the tour and advance the simulation without waiting for real time
  window.__rover = {s, inp, A, tour, takeOver, advance: (sec) => {
    for (let t = 0; t < sec; t += DT) step(s, inp, DT);
  }};
}
