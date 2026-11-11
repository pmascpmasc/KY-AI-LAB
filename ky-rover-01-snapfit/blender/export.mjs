// 把網頁用的同一份模型匯出給 Blender：賽道一個 GLB，加上每個鏡頭一個擺好姿態的車體 GLB。
// 用法：node blender/export.mjs [concept|sweep]
import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { mkdirSync, writeFileSync } from 'node:fs';
import { buildRover } from '../src/parts.js';
import { buildRoute } from '../src/course.js';
import { buildCourseMeshes } from '../src/course3d.js';
import { createSim } from '../src/sim.js';

globalThis.FileReader = class { // GLTFExporter 寫二進位檔時需要
  readAsArrayBuffer(b) { b.arrayBuffer().then(r => { this.result = r; this.onloadend?.(); }); }
  readAsDataURL(b) { b.arrayBuffer().then(r => { this.result = `data:${b.type};base64,${Buffer.from(r).toString('base64')}`; this.onloadend?.(); }); }
};
const design = process.argv[2] || 'concept', out = new URL('./data/', import.meta.url).pathname;
mkdirSync(out, { recursive: true });
const save = async (obj, name) => { const scene = new THREE.Scene(); scene.add(obj); scene.updateMatrixWorld(true); const buf = await new GLTFExporter().parseAsync(scene, { binary: true }); writeFileSync(out + name, Buffer.from(buf)); console.log(name, (buf.byteLength / 1e6).toFixed(1), 'MB'); };

const route = buildRoute();
await save(buildCourseMeshes(route, { bake: true, noGround: true }), 'course.glb');

const st6 = route.stations[5], st7 = route.stations[6];
const SHOTS = [ // 名稱、路線弧長 s（m）、相機在車的哪一側（+1 右）、距離
  ['1-hurdles', 21.25, 1, 3.2], ['2-mud', 40, -1, 3.4], ['3-stairs', 75.95, 1, 3.6], ['4-ramp', 82.6, 1, 3.6],
  ['5-slalom', 121, -1, 3.8], ['6-crossing-ramps', st6.a + 8.6, 1, 3.4], ['7-gravel', st7.a + 9.5, 1, 3.8],
];
const rover = buildRover(design, { bake: true });
const sim = createSim(rover.design, route, { x: rover.cg.x / 1000, y: rover.cg.y / 1000 }, rover.mass), s = sim.st; s.run = true;
const pose = new THREE.Group(); pose.name = 'Rover'; pose.add(rover.root); pose.rotation.order = 'YZX';
const shots = [];
for (const [name, target, side, dist] of SHOTS) {
  while (s.s < target && !s.done) sim.step(1 / 120);
  pose.position.set(s.x, s.h, s.z); pose.rotation.set(s.roll, Math.atan2(-s.dz, s.dx), s.pitch);
  const f = rover.flippers; f.FL.set(s.ff); f.FR.set(s.ff); f.RL.set(s.fr); f.RR.set(s.fr);
  await save(pose, `rover-${name}.glb`); new THREE.Scene().remove(pose);
  const r = [-s.dz, s.dx]; // 右方
  shots.push({ name, file: `rover-${name}.glb`, s: +s.s.toFixed(2), pitch: +(s.pitch * 57.2958).toFixed(1), roll: +(s.roll * 57.2958).toFixed(1),
    target: [s.x, s.h + 0.15, s.z], camera: [s.x + r[0] * side * dist * 0.8 + s.dx * dist * 0.62, s.h + dist * 0.36, s.z + r[1] * side * dist * 0.8 + s.dz * dist * 0.62] });
}
writeFileSync(out + 'shots.json', JSON.stringify({ design, mass: +rover.mass.toFixed(1), parts: rover.parts.length, shots }, null, 1));
console.log('shots.json', shots.map(x => `${x.name}@${x.s}m pitch ${x.pitch}°`).join(', '));
