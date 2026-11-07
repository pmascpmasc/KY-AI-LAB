// KY ROVER-01 geometry, built from code and from the same numbers as kin.js. Body frame: x forward, y up, z to the
// vehicle's right; origin midway between the main axles. update(s) poses the flippers, runs the belts and the e-stop.
import * as THREE from 'three';
import {P, AXLE_F, AXLE_R, tipF, tipR} from './kin.js';

const D2R = Math.PI / 180;
export const ACCENT = '#e8742c';

const std = (o) => new THREE.MeshStandardMaterial({envMapIntensity: 0.6, ...o});
const M = {
  orange: std({color: '#e0742f', roughness: 0.48, metalness: 0.25}),
  shell: std({color: '#3b3e43', roughness: 0.55, metalness: 0.45}),
  frame: std({color: '#2a2c30', roughness: 0.6, metalness: 0.5}),
  rubber: std({color: '#1d1e20', roughness: 0.92, metalness: 0}),
  wheel: std({color: '#34363a', roughness: 0.5, metalness: 0.6}),
  steel: std({color: '#c3c6ca', roughness: 0.32, metalness: 0.95}),
  glass: std({color: '#0c0f13', roughness: 0.12, metalness: 0.3}),
  lens: std({color: '#14202e', roughness: 0.05, metalness: 0.5}),
  red: std({color: '#cf2a22', roughness: 0.4, metalness: 0.1}),
  yellow: std({color: '#f0bf2e', roughness: 0.45, metalness: 0.1}),
  led: new THREE.MeshBasicMaterial({color: '#f4f8ff'}),
  inner: std({color: '#4c5a66', roughness: 0.6, metalness: 0.3}),
  battery: std({color: '#2f4152', roughness: 0.55, metalness: 0.3}),
  motor: std({color: '#9aa3ab', roughness: 0.35, metalness: 0.85}),
};

// ------------------------------------------------------------ belt path: two circles, convex loop, counter-clockwise
// (seen from +z). Returns the length and at(s) -> [x, y, tangent angle]. Pads move clockwise as the odometer runs, so
// the bottom run travels backwards relative to the body while the vehicle drives forward.
export function beltPath(ca, ra, cb, rb) {
  const dx = cb[0] - ca[0];
  const dy = cb[1] - ca[1];
  const d = Math.hypot(dx, dy);
  const al = Math.atan2(dy, dx);
  const be = Math.asin((ra - rb) / d);
  const n1 = al + Math.PI / 2 - be; // upper tangent normal
  const n2 = al - Math.PI / 2 + be; // lower tangent normal
  const tl = Math.sqrt(d * d - (ra - rb) ** 2);
  const sb = rb * (n1 - n2); // arc on b
  const sa = ra * (2 * Math.PI - (n1 - n2)); // arc on a
  const L = 2 * tl + sa + sb;
  const pt = (c, r, a) => [c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)];
  const a0 = pt(ca, ra, n2);
  const b0 = pt(cb, rb, n2);
  const b1 = pt(cb, rb, n1);
  const a1 = pt(ca, ra, n1);
  function at(s) {
    s = ((s % L) + L) % L;
    if (s < tl) {
      const u = s / tl;
      return [a0[0] + (b0[0] - a0[0]) * u, a0[1] + (b0[1] - a0[1]) * u, Math.atan2(b0[1] - a0[1], b0[0] - a0[0])];
    }
    s -= tl;
    if (s < sb) {
      const a = n2 + s / rb;
      const p = pt(cb, rb, a);
      return [p[0], p[1], a + Math.PI / 2];
    }
    s -= sb;
    if (s < tl) {
      const u = s / tl;
      return [b1[0] + (a1[0] - b1[0]) * u, b1[1] + (a1[1] - b1[1]) * u, Math.atan2(a1[1] - b1[1], a1[0] - b1[0])];
    }
    s -= tl;
    const a = n1 + s / ra;
    const p = pt(ca, ra, a);
    return [p[0], p[1], a + Math.PI / 2];
  }
  return {L, at};
}

// ------------------------------------------------------------ helpers
const cyl = (r, w, mat, seg = 40) => {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, w, seg), mat);
  m.rotation.x = Math.PI / 2; // axis along z
  return m;
};
const box = (sx, sy, sz, mat) => new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), mat);
const at = (m, x, y, z) => (m.position.set(x, y, z), m);
function extrudeXY(pts, depth, mat, bevel = 0.008) {
  const sh = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
  const g = new THREE.ExtrudeGeometry(sh, {depth: depth - 2 * bevel, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 16});
  g.translate(0, 0, -(depth - 2 * bevel) / 2);
  return new THREE.Mesh(g, mat);
}
function roundRect(x0, y0, x1, y1, r) {
  const s = new THREE.Shape();
  s.moveTo(x0 + r, y0);
  s.lineTo(x1 - r, y0);
  s.quadraticCurveTo(x1, y0, x1, y0 + r);
  s.lineTo(x1, y1 - r);
  s.quadraticCurveTo(x1, y1, x1 - r, y1);
  s.lineTo(x0 + r, y1);
  s.quadraticCurveTo(x0, y1, x0, y1 - r);
  s.lineTo(x0, y0 + r);
  s.quadraticCurveTo(x0, y0, x0 + r, y0);
  return s;
}
// the hull of two circles as a 2D shape (flipper side plate)
function capsule(r0, r1, L, n = 24) {
  const be = Math.asin((r0 - r1) / L);
  const s = new THREE.Shape();
  for (let i = 0; i <= n; i++) {
    const a = Math.PI / 2 + be + (i / n) * (Math.PI - 2 * be);
    const p = [r0 * Math.cos(a), r0 * Math.sin(a)];
    i ? s.lineTo(...p) : s.moveTo(...p);
  }
  for (let i = 0; i <= n; i++) {
    const a = -Math.PI / 2 + be + (i / n) * (Math.PI - 2 * be);
    s.lineTo(L + r1 * Math.cos(a), r1 * Math.sin(a));
  }
  return s;
}
function textTexture(lines) {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 256;
  const g = c.getContext('2d');
  g.clearRect(0, 0, c.width, c.height);
  g.fillStyle = '#26282b';
  g.font = 'italic 800 112px "Arial Black", "Helvetica Neue", Arial, sans-serif';
  g.textBaseline = 'middle';
  g.fillText(lines, 40, 120);
  g.fillStyle = '#26282b';
  for (let i = 0; i < 2; i++) {
    g.beginPath();
    const x = 860 + i * 46;
    g.moveTo(x, 236);
    g.lineTo(x + 22, 236);
    g.lineTo(x + 52, 186);
    g.lineTo(x + 30, 186);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// ------------------------------------------------------------ the vehicle
export function buildRover() {
  const root = new THREE.Group(); // posed in the world by (X, h, th)
  const shells = []; // meshes that go see-through in X-RAY
  const inner = new THREE.Group(); // drive parts revealed by X-RAY
  inner.visible = false;
  root.add(inner);
  const gz = P.gauge / 2;
  const tIn = gz - P.trackW / 2; // inner face of the tracks
  const deckY = 0.125;
  const topY = 0.25;
  // the body keeps its overhangs past the axles (as configure() in kin.js does for the collision outline): parts at
  // the ends move with their axle by d, parts along the sides scale with the axle base by k (d = 0, k = 1 for the
  // concept vehicle)
  const d = (P.axle - 0.62) / 2;
  const k = P.axle / 0.62;
  const a2 = P.axle / 2;
  // a rebuild starts from opaque shells, whatever X-RAY left on the shared materials
  for (const m of [M.orange, M.shell]) {
    if (m.transparent) m.needsUpdate = true;
    Object.assign(m, {transparent: false, opacity: 1, depthWrite: true});
  }

  // belly between the tracks: the lower part of the collision outline in kin.js
  const belly = extrudeXY(P.body.map(([x, y]) => [x, Math.min(y, deckY + 0.01)]), 2 * (tIn - 0.006), M.shell, 0.006);
  root.add(belly);
  shells.push(belly);
  // orange deck over everything
  const deck = extrudeXY([[-0.39 - d, deckY], [0.37 + d, deckY], [0.37 + d, topY], [-0.39 - d, topY]], 0.6, M.orange, 0.012);
  root.add(deck);
  shells.push(deck);
  // dark nose and tail caps, chamfered on top
  const nose = extrudeXY([[0.36 + d, deckY], [0.47 + d, deckY], [0.47 + d, 0.215], [0.435 + d, topY], [0.36 + d, topY]], 0.59, M.shell, 0.01);
  const tail = extrudeXY([[-0.46 - d, deckY], [-0.38 - d, deckY], [-0.38 - d, topY], [-0.43 - d, topY], [-0.46 - d, 0.22]], 0.59, M.shell, 0.01);
  root.add(nose, tail);
  shells.push(nose, tail);
  // side skirts over the road wheels, outboard of the tracks (4 plates a side)
  for (const sz of [-1, 1]) {
    for (let i = 0; i < 4; i++) {
      const x = k * (-0.21 + i * 0.14);
      root.add(at(box(0.128 * k, 0.11, 0.008, M.frame), x, 0.0, sz * (gz + P.trackW / 2 + 0.008)));
    }
    root.add(at(box(0.6 * k, 0.016, 0.03, M.frame), 0, 0.064, sz * (gz + P.trackW / 2 + 0.006)));
    // lettering on the orange sides
    const ks = Math.min(1, k);
    const lab = new THREE.Mesh(new THREE.PlaneGeometry(0.46 * ks, 0.115 * ks), new THREE.MeshBasicMaterial({map: textTexture('KY ROVER-01'), transparent: true, depthWrite: false}));
    lab.userData.own = true;
    lab.position.set(-0.02 * k, 0.186, sz * 0.3015);
    if (sz < 0) lab.rotation.y = Math.PI;
    lab.renderOrder = 2;
    root.add(lab);
  }
  // front face: stereo camera window, two lenses, two light bars
  {
    const win = new THREE.Mesh(new THREE.ExtrudeGeometry(roundRect(-0.13, -0.05, 0.13, 0.05, 0.022), {depth: 0.012, bevelEnabled: false}), M.frame);
    win.rotation.y = Math.PI / 2;
    win.position.set(0.47 + d, 0.155, 0);
    const glass = new THREE.Mesh(new THREE.ExtrudeGeometry(roundRect(-0.115, -0.038, 0.115, 0.038, 0.016), {depth: 0.004, bevelEnabled: false}), M.glass);
    glass.rotation.y = Math.PI / 2;
    glass.position.set(0.481 + d, 0.155, 0);
    root.add(win, glass);
    for (const z of [-0.062, 0.062]) {
      const l = cyl(0.022, 0.01, M.steel);
      l.rotation.set(0, 0, Math.PI / 2);
      const g = cyl(0.016, 0.012, M.lens);
      g.rotation.set(0, 0, Math.PI / 2);
      root.add(at(l, 0.484 + d, 0.155, z), at(g, 0.487 + d, 0.155, z));
    }
    for (const z of [-0.13, 0.13]) root.add(at(box(0.006, 0.012, 0.075, M.led), 0.473 + d, 0.075, z));
  }
  // deck top: hatch, two handles, e-stop, antenna, LiDAR
  root.add(at(box(0.2 * k, 0.006, 0.14, M.frame), -0.24 * k, topY + 0.003, 0.11));
  for (const z of [-0.14, 0.12]) {
    const h = new THREE.Group();
    const r = 0.011;
    const x0 = -0.2 * k;
    const x1 = 0.04 * k;
    const hy = 0.065;
    h.add(at(cyl(r, 0.01, M.frame), 0, 0, 0));
    const post = (x) => at(new THREE.Mesh(new THREE.CylinderGeometry(r, r, hy, 16), M.frame), x, topY + hy / 2, z);
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(r, r, x1 - x0, 16), M.frame);
    bar.rotation.z = Math.PI / 2;
    bar.position.set((x0 + x1) / 2, topY + hy, z);
    root.add(post(x0), post(x1), bar);
    for (const x of [x0, x1]) root.add(at(new THREE.Mesh(new THREE.SphereGeometry(r, 16, 12), M.frame), x, topY + hy, z));
    for (const x of [x0, x1]) root.add(at(box(0.04, 0.008, 0.03, M.frame), x, topY + 0.004, z));
  }
  const estop = new THREE.Group();
  {
    estop.position.set(-0.34 - d, topY, 0.19);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.044, 0.014, 40), M.yellow);
    base.position.y = 0.007;
    estop.add(base);
    const cap = new THREE.Group();
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.02, 24), M.red);
    stem.position.y = 0.024;
    const head = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.036, 0.016, 40), M.red);
    head.position.y = 0.04;
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.034, 32, 12, 0, Math.PI * 2, 0, Math.PI / 5), M.red);
    dome.position.y = 0.022;
    cap.add(stem, head, dome);
    estop.add(cap);
    estop.userData.cap = cap;
    root.add(estop);
  }
  {
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.016, 0.03, 20), M.frame);
    base.position.set(-0.415 - d, topY + 0.015, -0.25);
    const whip = new THREE.Mesh(new THREE.CylinderGeometry(0.0055, 0.0075, 0.27, 12), M.rubber);
    whip.position.set(-0.415 - d, topY + 0.03 + 0.135, -0.25);
    root.add(base, whip);
  }
  const lidar = new THREE.Group();
  {
    lidar.position.set(0.19 + d, topY, 0);
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.008, 0.15), M.frame);
    plate.position.y = 0.004;
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.053, 0.055, 0.016, 48), M.steel);
    ring.position.y = 0.016;
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.046, 48), M.glass);
    band.position.y = 0.047;
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.053, 0.018, 48), M.steel);
    cap.position.y = 0.079;
    lidar.add(plate, ring, band, cap);
    root.add(lidar);
  }

  // main tracks: sprocket (rear), idler (front), 4 road wheels, 2 return rollers a side
  const rPath = P.rMain - P.belt / 2;
  const rWheel = P.rMain - P.belt;
  for (const sz of [-1, 1]) {
    const z = sz * gz;
    for (const a of [AXLE_R, AXLE_F]) {
      root.add(at(cyl(rWheel, P.trackW * 0.86, M.wheel), a[0], a[1], z));
      root.add(at(cyl(rWheel * 0.55, P.trackW * 0.9, M.frame), a[0], a[1], z));
    }
    for (let i = 0; i < 4; i++) root.add(at(cyl(0.04, P.trackW * 0.8, M.wheel, 24), -(a2 - 0.1) + (i * 2 * (a2 - 0.1)) / 3, -rWheel + 0.04, z));
    for (const x of [-(a2 - 0.19), a2 - 0.19]) root.add(at(cyl(0.022, P.trackW * 0.7, M.wheel, 20), x, rWheel - 0.022, z));
  }
  const mainPath = beltPath(AXLE_R, rPath, AXLE_F, rPath);
  const nMain = Math.round(mainPath.L / 0.04);
  const padGeo = new THREE.BoxGeometry(1, 1, 1);
  const mainPads = new THREE.InstancedMesh(padGeo, M.rubber, nMain * 2);
  const flipPads = [];
  root.add(mainPads);

  // flippers: a group per flipper at its pivot, local +x along the flipper
  const flippers = [];
  const plateShape = capsule(0.078, 0.046, P.flipL);
  plateShape.holes.push(roundRect(0.1, -0.024, P.flipL - 0.1, 0.024, 0.022));
  const plateGeo = new THREE.ExtrudeGeometry(plateShape, {depth: 0.008, bevelEnabled: true, bevelThickness: 0.002, bevelSize: 0.002, bevelSegments: 1});
  const flipMat = std({color: '#2d2f33', roughness: 0.5, metalness: 0.55, emissive: new THREE.Color(ACCENT), emissiveIntensity: 0});
  for (const end of ['F', 'R']) {
    for (const sz of [-1, 1]) {
      const g = new THREE.Group();
      const piv = end === 'F' ? AXLE_F : AXLE_R;
      g.position.set(piv[0], piv[1], sz * P.flipZ);
      const out = sz * (P.flipW / 2 + 0.006);
      const plate = new THREE.Mesh(plateGeo, flipMat);
      plate.position.z = out - (sz < 0 ? 0.008 : 0);
      g.add(plate);
      g.add(at(cyl(P.rRoot - P.belt, P.flipW * 0.8, M.wheel), 0, 0, 0));
      g.add(at(cyl(P.rTip - P.belt, P.flipW * 0.8, M.wheel, 32), P.flipL, 0, 0));
      g.add(at(cyl(0.046, 0.016, M.steel), 0, 0, sz * (P.flipW / 2 + 0.018)));
      g.add(at(cyl(0.028, 0.012, M.steel, 28), P.flipL, 0, sz * (P.flipW / 2 + 0.014)));
      g.userData = {end, sz};
      root.add(g);
      flippers.push(g);
    }
  }
  const flipPath0 = beltPath([0, 0], P.rRoot - P.belt / 2, [P.flipL, 0], P.rTip - P.belt / 2);
  const nFlip = Math.round(flipPath0.L / 0.036);
  const flipPadMesh = new THREE.InstancedMesh(padGeo, M.rubber, nFlip * 4);
  root.add(flipPadMesh);
  flipPads.push(flipPadMesh);

  // X-RAY internals: battery (it carries most of the mass, so it sits where the centre of mass says), two drive
  // motors at the rear sprockets, two flipper actuators, the compute box
  inner.add(at(box(0.36 * k, 0.1, 0.26, M.battery), -0.06 * k + (P.com[0] - 0.01), 0.035 + (P.com[1] - 0.07) * 0.5, 0));
  for (const z of [-0.12, 0.12]) inner.add(at(cyl(0.045, 0.11, M.motor), AXLE_R[0], 0, z));
  for (const x of [AXLE_F[0], AXLE_R[0]]) inner.add(at(cyl(0.032, 0.3, M.inner, 24), x, 0.0, 0));
  inner.add(at(box(0.12, 0.04, 0.16, M.inner), 0.24 + d, 0.09, 0));

  root.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });

  // ------------------------------------------------------------ pose the moving parts
  const mtx = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const Z = new THREE.Vector3(0, 0, 1);
  const v = new THREE.Vector3();
  const sc = new THREE.Vector3();
  const place = (mesh, i, x, y, z, ang, len, th, w) => {
    q.setFromAxisAngle(Z, ang);
    mtx.compose(v.set(x, y, z), q, sc.set(len, th, w));
    mesh.setMatrixAt(i, mtx);
  };
  let xray = 0;
  function update(s, opt = {}) {
    // main belts
    const spM = mainPath.L / nMain;
    for (let i = 0; i < nMain; i++) {
      const [x, y, a] = mainPath.at(i * spM - s.odo);
      for (let k = 0; k < 2; k++) place(mainPads, i * 2 + k, x, y, (k ? 1 : -1) * gz, a, spM * 0.82, P.belt, P.trackW);
    }
    mainPads.instanceMatrix.needsUpdate = true;
    // flippers and their belts
    const tips = {F: tipF(s.phF), R: tipR(s.phR)};
    let i = 0;
    for (const g of flippers) {
      const {end, sz} = g.userData;
      g.rotation.z = end === 'F' ? s.phF * D2R : Math.PI - s.phR * D2R;
      if (sz < 0) {
        const piv = end === 'F' ? AXLE_F : AXLE_R;
        const path = beltPath(piv, P.rRoot - P.belt / 2, tips[end], P.rTip - P.belt / 2);
        const sp = path.L / nFlip;
        for (let j = 0; j < nFlip; j++) {
          const [x, y, a] = path.at(j * sp - s.odo);
          for (const z of [-1, 1]) place(flipPadMesh, i++, x, y, z * P.flipZ, a, sp * 0.8, P.belt * 0.9, P.flipW);
        }
      }
    }
    flipPadMesh.instanceMatrix.needsUpdate = true;
    flipMat.emissiveIntensity = opt.flipGlow || 0;
    estop.userData.cap.position.y = s.estop ? -0.012 : 0;
    // X-RAY: shells fade, internals appear
    const xr = opt.xray || 0;
    if (xr !== xray) {
      xray = xr;
      for (const m of new Set(shells.map((n) => n.material))) {
        const tr = xr > 0.01;
        if (m.transparent !== tr) m.needsUpdate = true; // opaque materials compile with alpha forced to 1
        m.transparent = tr;
        m.opacity = 1 - 0.85 * xr;
        m.depthWrite = xr < 0.5;
      }
      inner.visible = xr > 0.05;
    }
  }
  // anchors for labels, in the body frame
  const anchors = {
    estop: [-0.34 - d, topY + 0.05, 0.19],
    lidar: [0.19 + d, topY + 0.09, 0],
    camera: [0.49 + d, 0.155, 0.06],
    flipper: null, // follows the front-right flipper tip
    track: [-0.05 * k, -0.1, gz + 0.06],
  };
  return {root, update, anchors, lidarMount: [0.19 + d, topY + 0.05, 0], cams: [[0.487 + d, 0.155, -0.062], [0.487 + d, 0.155, 0.062]], materials: M};
}
