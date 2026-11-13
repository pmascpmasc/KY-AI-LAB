// 輸出 JS 版賽道在一批取樣點的高度與路線資料，給 Python 版比對。
import { buildRoute, height } from '../../tank600/viewer/src/course.js';
const r = buildRoute();
const pts = [];
for (let x = 0; x <= 122; x += 0.37) for (const z of [-5.6, -4.9, -4.5, -3.8, 0, 3.6, 4.0, 4.5, 5.0, 5.6]) pts.push([+x.toFixed(4), z, height(x, z)]);
console.log(JSON.stringify({ total: r.total, n: r.path.length, path: r.path.filter((_, i) => i % 97 === 0), barriers: r.barriers.map((b) => [...b.a, ...b.b, b.yaw]), pts }));
