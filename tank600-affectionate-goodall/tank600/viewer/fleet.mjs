// node 端（測試與預先計算）用的六台車清單：模擬參數、模型包裡的車輛定義、驅動參數。
// 展示頁的對應資料在 src/carinfo.js，兩邊用的是同一批 JSON 與 src/cars.js。
import { readFileSync } from 'node:fs';
import { DRIVE, kyParams, m4Params } from './src/cars.js';

const json = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url)));
const std = json('../out/parts.json');
const MODELS = json('../out/web_models.json');
const KY = json('../out/web_kyrover.json');
const M4 = json('../out/web_m4.json');

export const FLEET = [
  { id: 'std', name: 'TANK600 原機', short: '原機', P: { ...std.sim, cut_h_model: std.spec.cut_h_model, size_h: std.spec.H }, def: MODELS.cars.std },
  { id: 'RD', name: 'TANK600-RD 汽油款', short: 'RD 汽油', P: { ...json('../../tank600r/out/sim_D.json'), size_h: MODELS.cars.RD.size.H }, def: MODELS.cars.RD },
  { id: 'RE', name: 'TANK600-RE 電動款', short: 'RE 電動', P: { ...json('../../tank600r/out/sim_E.json'), size_h: MODELS.cars.RE.size.H }, def: MODELS.cars.RE },
  { id: 'KYC', name: 'KY ROVER-01 原始概念', short: 'KY 概念', P: kyParams(KY.cars.KYC), def: KY.cars.KYC },
  { id: 'KYS', name: 'KY ROVER-01 掃描建議', short: 'KY 掃描', P: kyParams(KY.cars.KYS), def: KY.cars.KYS },
  { id: 'M4', name: 'M4 變形機器人（車行）', short: 'M4 變形', P: m4Params(M4.cars.M4), def: M4.cars.M4 },
].map((c) => ({ ...c, drive: DRIVE[c.id] }));
