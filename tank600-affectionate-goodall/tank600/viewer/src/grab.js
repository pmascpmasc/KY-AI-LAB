// 用手拿零件與整台車（組裝頁）。點在車或零件上才算，點在空白處拖曳仍然是轉鏡頭。
//   車是組裝好的    拖曳車身＝把整台車拿起來，可以往任何方向翻轉（看車底）
//   零件是散開的    拖曳零件＝拿著它移動，放開就留在那裡
//   點一下零件      拿到眼前細看：拖曳是轉動這個零件，滾輪或兩指是拉近拉遠；再點一下空白處放回去
import * as THREE from 'three';

const TAP_PX = 6;          // 移動不到這麼多就算「點一下」

// parts()：目前看得到的零件；whole()：車是不是組裝好的；tween(p, 位置, 姿態, dest)：把零件送回去；onChange()：狀態變了
export function createGrab({ canvas, camera, controls, root, parts, carSize, enabled, whole, tween, onChange }) {
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const plane = new THREE.Plane();
  const v1 = new THREE.Vector3();
  const v2 = new THREE.Vector3();
  const q1 = new THREE.Quaternion();
  const q2 = new THREE.Quaternion();
  const carQ = new THREE.Quaternion();
  const G = { down: null, look: null, car: false, carBack: false, pts: new Map(), pinch: 0 };

  const aim = (e) => {
    const r = canvas.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
  };
  const partOf = (o) => { for (; o; o = o.parent) if (o.userData.part) return o.userData.part; return null; };
  const pick = (e) => {
    aim(e);
    const hit = ray.intersectObjects(parts().map((p) => p.mesh), true)[0];
    const p = hit && partOf(hit.object);
    return p ? { p, point: hit.point } : null;
  };
  // 依畫面上的位移算出一個轉動：左右拖繞鏡頭的上方軸、上下拖繞鏡頭的右方軸；換算到 parent 的座標裡
  const turn = (dx, dy, parent) => {
    q1.setFromAxisAngle(v1.set(0, 1, 0).applyQuaternion(camera.quaternion), dx * 0.008);
    q2.setFromAxisAngle(v2.set(1, 0, 0).applyQuaternion(camera.quaternion), dy * 0.008);
    q1.multiply(q2);
    if (parent) { parent.getWorldQuaternion(q2); q1.premultiply(q2.clone().invert()).multiply(q2); }
    return q1;
  };
  const placeCar = () => {                                     // 繞車身中心轉，並抬離地面
    const h = carSize().H;
    root.quaternion.copy(carQ);
    root.position.set(0, h * 0.55 + 0.12, 0).add(v1.set(0, h / 2, 0)).sub(v2.set(0, h / 2, 0).applyQuaternion(carQ));
  };

  function look(p) {
    G.look = { p, pos: p.mesh.position.clone(), quat: p.mesh.quaternion.clone(), dest: p.dest, zoom: 1 };
    p.tw = null;
    p.dest = 'held';
    onChange();
  }
  function unlook() {
    if (!G.look) return;
    const { p, pos, quat, dest } = G.look;
    G.look = null;
    tween(p, pos, quat, dest);
    onChange();
  }
  function setCar(on) {
    if (on === G.car) return;
    G.car = on;
    if (on) { carQ.copy(root.quaternion); G.carBack = false; } else G.carBack = true;
    onChange();
  }

  canvas.addEventListener('pointerdown', (e) => {
    if (!enabled() || e.button > 0) return;
    G.pts.set(e.pointerId, [e.clientX, e.clientY]);
    G.pinch = 0;
    const base = { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, moved: false };
    if (G.look) G.down = { ...base, mode: 'spin' };
    else {
      const h = pick(e);
      if (!h) return;                                          // 沒點到零件：交給鏡頭控制
      if (whole()) G.down = { ...base, mode: 'car', p: h.p };
      else {
        plane.setFromNormalAndCoplanarPoint(camera.getWorldDirection(v1), h.point);
        G.down = { ...base, mode: 'part', p: h.p, off: h.p.mesh.getWorldPosition(new THREE.Vector3()).sub(h.point) };
      }
    }
    controls.enabled = false;
    canvas.setPointerCapture(e.pointerId);
  }, { capture: true });                                       // 搶在鏡頭控制之前

  canvas.addEventListener('pointermove', (e) => {
    const d = G.down;
    if (!d || !G.pts.has(e.pointerId)) return;
    G.pts.set(e.pointerId, [e.clientX, e.clientY]);
    if (G.pts.size === 2) {                                    // 細看時兩指拉近拉遠
      const [a, b] = [...G.pts.values()];
      const dist = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (G.pinch && G.look) G.look.zoom = Math.min(4, Math.max(0.4, G.look.zoom * (dist / G.pinch)));
      G.pinch = dist;
      d.moved = true;
      return;
    }
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    d.x = e.clientX; d.y = e.clientY;
    if (!d.moved && Math.hypot(e.clientX - d.x0, e.clientY - d.y0) <= TAP_PX) return;
    d.moved = true;
    if (d.mode === 'spin') G.look.p.mesh.quaternion.premultiply(turn(dx, dy, G.look.p.mesh.parent));
    else if (d.mode === 'car') { setCar(true); carQ.premultiply(turn(dx, dy, root.parent)); placeCar(); }
    else {
      if (d.p.dest !== 'held') { d.p.tw = null; d.p.dest = 'held'; onChange(); }
      aim(e);
      if (ray.ray.intersectPlane(plane, v1)) d.p.mesh.position.copy(d.p.mesh.parent.worldToLocal(v1.add(d.off)));
    }
  });
  const up = (e) => {
    G.pts.delete(e.pointerId);
    G.pinch = 0;
    const d = G.down;
    if (!d || G.pts.size) return;
    G.down = null;
    controls.enabled = true;
    if (d.moved) return;
    if (d.mode === 'spin') unlook(); else look(d.p);           // 點一下：拿起來看／放回去
  };
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('wheel', (e) => {
    if (!G.look) return;
    e.preventDefault();
    e.stopPropagation();
    G.look.zoom = Math.min(4, Math.max(0.4, G.look.zoom * Math.exp(-e.deltaY * 0.0015)));
  }, { passive: false, capture: true });

  return {
    get busy() { return !!(G.look || G.car || G.down); },
    get looking() { return G.look?.p ?? null; },
    get car() { return G.car; },
    unlook, setCar,
    // 放掉手上的東西（換車、換頁、按動作鈕之前）
    reset() { unlook(); setCar(false); G.down = null; controls.enabled = true; },
    // 每一格：細看中的零件飄到鏡頭正前方；放下的車慢慢回正
    update() {
      if (G.look) {
        const p = G.look.p;
        const r = Math.max(0.04, p.size.length() / 2);
        const dist = Math.max(camera.near * 4, (r / Math.sin((camera.fov * Math.PI) / 360)) * 1.5) / G.look.zoom;
        camera.getWorldDirection(v1).multiplyScalar(dist).add(camera.position);
        p.mesh.position.lerp(p.mesh.parent.worldToLocal(v1), 0.2);
      }
      if (G.car) placeCar();
      else if (G.carBack) {
        root.quaternion.slerp(q1.identity(), 0.15);
        root.position.lerp(v1.set(0, 0, 0), 0.15);
        if (root.quaternion.angleTo(q1) < 0.004 && root.position.length() < 0.002) { root.quaternion.identity(); root.position.set(0, 0, 0); G.carBack = false; }
      }
    },
  };
}
