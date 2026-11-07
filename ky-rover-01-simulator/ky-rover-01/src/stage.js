// The studio: a pale grey floor, a concrete flight of P.steps steps and a landing, soft shadows, one key light.
// frame(s, cam, opt) poses the rover from the simulation state, refreshes the LiDAR scan and draws.
import * as THREE from 'three';
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js';
import {P, STAIRS, bodyToWorld} from './kin.js';
import {buildRover, ACCENT} from './rover.js';

const D2R = Math.PI / 180;
export const BG = '#e7e8ea';
const STAIR_W = 1.5; // m, across
const LAND_END = 4.2; // m, landing far edge

function concrete() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#b8babd';
  g.fillRect(0, 0, 256, 256);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 2600; i++) {
    const v = 150 + rnd() * 70;
    g.fillStyle = `rgba(${v},${v + 2},${v + 4},${0.25 + rnd() * 0.3})`;
    g.fillRect(rnd() * 256, rnd() * 256, 1 + rnd() * 3, 1 + rnd() * 3);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function createStage(canvas) {
  const renderer = new THREE.WebGLRenderer({canvas, antialias: true, powerPreference: 'high-performance'});
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.setClearColor(BG);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(BG);
  scene.fog = new THREE.Fog(BG, 7, 16);
  const pm = new THREE.PMREMGenerator(renderer);
  scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;

  // light: soft sky, one key from front-left-above with shadows, a cool fill
  scene.add(new THREE.HemisphereLight('#ffffff', '#b9bcc2', 0.9));
  const key = new THREE.DirectionalLight('#ffffff', 2.2);
  key.position.set(2.5, 5, 3.2);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.02;
  Object.assign(key.shadow.camera, {left: -2.2, right: 2.2, top: 2.2, bottom: -2.2, near: 0.5, far: 14});
  scene.add(key, key.target);
  const fill = new THREE.DirectionalLight('#dfe8ff', 0.5);
  fill.position.set(-3, 2, -2);
  scene.add(fill);

  // floor and the flight: one block per tread so no two faces overlap
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.MeshStandardMaterial({color: '#dcdde0', roughness: 0.55, metalness: 0.05, envMapIntensity: 0.4}));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);
  const tex = concrete();
  const stairMat = new THREE.MeshStandardMaterial({color: '#c4c6c9', map: tex, roughness: 0.88, metalness: 0, envMapIntensity: 0.3});
  const noseMat = new THREE.MeshStandardMaterial({color: '#9a9ca0', roughness: 0.8});
  for (const t of STAIRS.treads.slice(1)) {
    const x1 = Math.min(t.x1, LAND_END);
    const b = new THREE.Mesh(new THREE.BoxGeometry(x1 - t.x0, t.y, STAIR_W), stairMat);
    b.position.set((t.x0 + x1) / 2, t.y / 2, 0);
    b.castShadow = b.receiveShadow = true;
    scene.add(b);
    // a thin worn strip on each nose, so the edges the tracks ride on read
    const n = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.004, STAIR_W - 0.02), noseMat);
    n.position.set(t.x0 + 0.015, t.y + 0.0021, 0);
    scene.add(n);
  }

  // the stairwell wall on the far side: a backdrop, and something for the LiDAR to see
  const WALL = [-2.6, LAND_END, 0, 2.6, -STAIR_W / 2 - 0.12, -STAIR_W / 2 - 0.02];
  {
    const w = new THREE.Mesh(new THREE.BoxGeometry(WALL[1] - WALL[0], WALL[3] - WALL[2], WALL[5] - WALL[4]), new THREE.MeshStandardMaterial({color: '#d7d9dc', roughness: 0.92, envMapIntensity: 0.3}));
    w.position.set((WALL[0] + WALL[1]) / 2, (WALL[2] + WALL[3]) / 2, (WALL[4] + WALL[5]) / 2);
    w.receiveShadow = true;
    scene.add(w);
  }

  // the rover (rebuilt when the page switches design)
  let rover = buildRover();
  scene.add(rover.root);

  // LiDAR: 16 channels, -15..+15 deg, 3 deg azimuth steps, ray-cast against the floor and the step blocks
  const CH = 16;
  const AZ = 120;
  const N = CH * AZ;
  const pos = new Float32Array(N * 3);
  const col = new Float32Array(N * 3);
  const ptsGeo = new THREE.BufferGeometry();
  ptsGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  ptsGeo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const pts = new THREE.Points(ptsGeo, new THREE.PointsMaterial({size: 0.022, vertexColors: true, transparent: true, depthWrite: false}));
  pts.frustumCulled = false;
  pts.visible = false;
  scene.add(pts);
  const boxes = STAIRS.treads.slice(1).map((t) => [t.x0, Math.min(t.x1, LAND_END), 0, t.y, -STAIR_W / 2, STAIR_W / 2]).concat([WALL]);
  const hit = [];
  function scan(s) {
    const c = Math.cos(s.th * D2R);
    const sn = Math.sin(s.th * D2R);
    const [ox, oy] = bodyToWorld(s, rover.lidarMount);
    const oz = rover.lidarMount[2];
    hit.length = 0;
    let k = 0;
    for (let a = 0; a < AZ; a++) {
      const az = (a / AZ) * 2 * Math.PI;
      for (let e = 0; e < CH; e++) {
        const el = (-15 + (30 * e) / (CH - 1)) * D2R;
        // ray in the body frame, then pitched with the body
        const bx = Math.cos(el) * Math.cos(az);
        const by = Math.sin(el);
        const bz = Math.cos(el) * Math.sin(az);
        const dx = bx * c - by * sn;
        const dy = bx * sn + by * c;
        const dz = bz;
        let tBest = 6;
        if (dy < -1e-6) tBest = Math.min(tBest, -oy / dy); // floor
        for (const b of boxes) {
          let t0 = 0;
          let t1 = tBest;
          const sl = (o, d, lo, hi) => {
            if (Math.abs(d) < 1e-9) return o >= lo && o <= hi;
            let u = (lo - o) / d;
            let w = (hi - o) / d;
            if (u > w) [u, w] = [w, u];
            t0 = Math.max(t0, u);
            t1 = Math.min(t1, w);
            return t0 <= t1;
          };
          if (sl(ox, dx, b[0], b[1]) && sl(oy, dy, b[2], b[3]) && sl(oz, dz, b[4], b[5]) && t0 > 0.02) tBest = Math.min(tBest, t0);
        }
        if (tBest < 6) {
          pos[k * 3] = ox + dx * tBest;
          pos[k * 3 + 1] = oy + dy * tBest + 0.004;
          pos[k * 3 + 2] = oz + dz * tBest;
          hit.push(a);
          k++;
        }
      }
    }
    ptsGeo.setDrawRange(0, k);
    ptsGeo.attributes.position.needsUpdate = true;
    return k;
  }
  const acc = new THREE.Color(ACCENT);
  const dim = new THREE.Color('#9aa0a8');
  const tmp = new THREE.Color();
  function sweep(t) {
    // brightest just behind the spinning head (10 Hz), fading over one turn
    const head = (t * 10) % 1;
    for (let i = 0; i < hit.length; i++) {
      const age = (((head - hit[i] / AZ) % 1) + 1) % 1;
      tmp.copy(acc).lerp(dim, Math.min(1, age * 1.4));
      col[i * 3] = tmp.r;
      col[i * 3 + 1] = tmp.g;
      col[i * 3 + 2] = tmp.b;
    }
    ptsGeo.attributes.color.needsUpdate = true;
  }

  // stereo camera field of view: two frusta, 70 x 45 deg, 1.2 m deep, in the body frame
  function makeFov() {
    const fov = new THREE.Group();
    const v = [];
    const d = 1.2;
    const hx = Math.tan(35 * D2R) * d;
    const hy = Math.tan(22.5 * D2R) * d;
    for (const c of rover.cams) {
      const o = new THREE.Vector3(...c);
      const corners = [[hy, hx], [hy, -hx], [-hy, -hx], [-hy, hx]].map(([y, z]) => new THREE.Vector3(c[0] + d, c[1] + y, c[2] + z));
      for (let i = 0; i < 4; i++) v.push(o, corners[i], corners[i], corners[(i + 1) % 4]);
    }
    const g = new THREE.BufferGeometry().setFromPoints(v);
    fov.add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({color: ACCENT, transparent: true, opacity: 0.85})));
    const face = new THREE.Mesh(new THREE.PlaneGeometry(2 * hx + 0.124, 2 * hy), new THREE.MeshBasicMaterial({color: ACCENT, transparent: true, opacity: 0.07, side: THREE.DoubleSide, depthWrite: false}));
    face.rotation.y = Math.PI / 2;
    face.position.set(rover.cams[0][0] + d, rover.cams[0][1], 0);
    fov.add(face);
    fov.visible = false;
    return fov;
  }
  let fov = makeFov();
  rover.root.add(fov);
  // a new vehicle from the current P: drop the old meshes (shared materials stay), build, re-attach the camera view
  function rebuild() {
    scene.remove(rover.root);
    rover.root.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.userData.own) {
        o.material.map?.dispose();
        o.material.dispose();
      }
    });
    rover = buildRover();
    scene.add(rover.root);
    fov = makeFov();
    rover.root.add(fov);
    lastScan = -1;
  }

  // camera
  const camera = new THREE.PerspectiveCamera(30, 16 / 9, 0.05, 60);
  let W = 1600;
  let H = 900;
  function resize(w, h, pr) {
    W = w;
    H = h;
    renderer.setPixelRatio(pr);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  function setQuality(q) {
    key.shadow.mapSize.set(q.shadow, q.shadow);
    if (key.shadow.map) {
      key.shadow.map.dispose();
      key.shadow.map = null;
    }
  }

  const proj = new THREE.Vector3();
  // body-frame point -> screen px (or null when behind the camera)
  function toScreen(p) {
    proj.set(...p).applyMatrix4(rover.root.matrixWorld).project(camera);
    if (proj.z > 1) return null;
    return [(proj.x * 0.5 + 0.5) * W, (-proj.y * 0.5 + 0.5) * H];
  }
  let lastScan = -1;
  function frame(s, cam, opt) {
    rover.root.position.set(s.X, s.h, 0);
    rover.root.rotation.set(0, 0, s.th * D2R);
    rover.update(s, opt);
    rover.root.updateMatrixWorld(true);
    // the key light and its shadow follow the vehicle
    key.target.position.set(s.X, s.h, 0);
    key.position.set(s.X + 2.5, s.h + 5, 3.2);
    pts.visible = opt.lidar > 0.5;
    pts.material.opacity = Math.min(1, opt.lidar);
    if (pts.visible) {
      const slot = Math.floor(opt.t * 10);
      if (slot !== lastScan) {
        lastScan = slot;
        scan(s);
      }
      sweep(opt.t);
    }
    fov.visible = opt.camfov > 0.5;
    camera.position.set(...cam.pos);
    camera.up.set(0, 1, 0);
    camera.lookAt(...cam.target);
    renderer.render(scene, camera);
  }
  return {frame, resize, setQuality, toScreen, rebuild, renderer, get rover() {
    return rover;
  }};
}
