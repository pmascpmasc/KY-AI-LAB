// 三台車在頁面上顯示的資料與模擬參數。

import STD from '../../out/parts.json';
import SIM_D from '../../../tank600r/out/sim_D.json';
import SIM_E from '../../../tank600r/out/sim_E.json';
import META from '../../out/web_models.json';
import { DRIVE } from './cars.js';

const cut = (p) => ({ k: '割草高度 Cut height', cuth: true, u: 'mm', p, on: ['lift', 'deck'] });
const rCommon = (P) => ({
  kicker: '自主越障割草機',
  P: { ...P, size_h: META.cars[`R${P.variant}`].size.H },
  note: '參考設計：梯形履帶、前惰輪軸心抬到 300 mm、自主巡航感測與運算；尺寸由參數化模型給定，重量是估算值。',
  lim: { step: '前惰輪軸心抬高到 300 mm', grade: '沿用原機規格的行走坡度', cg: `${P.mass_kg} kg，各零件估重加總`, belly: '刀盤、電池托盤、馬達、前保險桿取最低', drive: '48 V 1 kW 伺服 ×2，25:1 減速' },
  runNote: `重心由模型各零件的估計重量加總而得（${P.mass_kg} kg）。驅動是 48 V 1 kW 伺服馬達 ×2 經 25:1 減速，鏈輪扭矩額定 72 N·m、短時 180 N·m；平地車速 ${P.v_max.toFixed(2)} m/s，障礙上 0.25 m/s。`
    + (P.tilt_limit_deg ? `柴油引擎靠飛濺潤滑，允許傾角假設為 ${P.tilt_limit_deg}°，車身傾角超過時判為有風險。` : ''),
});

export const CARS = [
  {
    id: 'std', name: 'TANK600 原機', title: 'TANK600', kicker: 'MAX-POWER · 履帶式遙控割草機',
    P: { ...STD.sim, cut_h_model: STD.spec.cut_h_model, size_h: STD.spec.H },
    cards: [
      { k: '引擎 Engine', v: '7.5', u: 'HP', p: 'LONCIN 隆鑫 · 手拉＋電動啟動', on: ['engine'] },
      { k: '割草寬度 Cut width', v: '540', u: 'mm', p: '一字刀座 2 支刀 · 直結式', on: ['deck'] },
      cut('範圍 30–150 mm · 電動推桿'),
      { k: '行走 Tracks', v: '0–5', u: 'km/h', p: '爬坡 45° · 350 W 無刷馬達', on: ['track', 'drive'] },
      { k: '遙控 Remote', v: '500', u: 'm', p: '24 V · 機重 130 kg', on: ['power'] },
    ],
    note: '參考模型：外形 920×980×420 mm 與割草寬度 540 mm 取自規格書，其餘尺寸由照片推定。',
    lim: { step: '前惰輪軸心高，無輔助臂', grade: '規格書行走坡度', cg: '130 kg 依假設分配', belly: '刀盤、電控箱、馬達取最低', drive: '24 V 350 W ×2；推力上限是假設值' },
    runNote: '重心由機重 130 kg 依假設分配到各組件估得。規格書只給 24 V 350 W ×2 與 0–5 km/h，每側履帶的推力上限是假設值（額定 200 N、短時 600 N）；平地車速 5 km/h，障礙上 0.3 m/s。',
  },
  {
    id: 'RD', name: 'RD 柴油款', title: 'TANK600-RD', ...rCommon(SIM_D),
    cards: [
      { k: '引擎 Engine', v: '5.5', u: 'kW', p: '單缸柴油 359 cc · 直結刀盤', on: ['power'] },
      { k: '能源 Energy', v: '3.5', u: 'L', p: '柴油箱 · 48 V 20 Ah 緩衝電池', on: ['energy'] },
      cut('割草寬度 540 mm · 範圍 30–150'),
      { k: '越障 Step', v: '30', u: 'cm', p: '梯形履帶 · 1 kW 伺服 ×2', on: ['track', 'drive'] },
      { k: '自主 Autonomy', v: 'Orin', u: 'Nano', p: 'VLP-16 光達 · ZED 2 · IMU', on: ['ctrl', 'sense'] },
    ],
  },
  {
    id: 'RE', name: 'RE 電動款', title: 'TANK600-RE', ...rCommon(SIM_E),
    cards: [
      { k: '刀盤馬達 Blade', v: '1.5', u: 'kW', p: '無刷馬達 · 直結刀盤', on: ['power'] },
      { k: '電池 Battery', v: '5.1', u: 'kWh', p: '48 V 100 Ah 磷酸鐵鋰', on: ['energy'] },
      cut('割草寬度 540 mm · 範圍 30–150'),
      { k: '越障 Step', v: '30', u: 'cm', p: '梯形履帶 · 1 kW 伺服 ×2', on: ['track', 'drive'] },
      { k: '自主 Autonomy', v: 'Orin', u: 'Nano', p: 'VLP-16 光達 · ZED 2 · IMU', on: ['ctrl', 'sense'] },
    ],
  },
].map((c) => ({ ...c, drive: DRIVE[c.id], track: META.cars[c.id].track }));
