// 六台車在頁面上顯示的資料與模擬參數。

import STD from '../../out/parts.json';
import SIM_D from '../../../tank600r/out/sim_D.json';
import SIM_E from '../../../tank600r/out/sim_E.json';
import { DEFS } from './models.js';
import { DRIVE, kyParams, m4Params } from './cars.js';

const cut = (p) => ({ k: '割草高度 Cut height', cuth: true, u: 'mm', p, on: ['lift', 'deck'] });
const rCommon = (P) => ({
  kicker: '自主越障割草機',
  P: { ...P, size_h: DEFS[`R${P.variant}`].size.H },
  note: '參考設計：梯形履帶、前惰輪軸心抬到 300 mm、自主巡航感測與運算；尺寸由參數化模型給定，重量是估算值。',
  lim: { step: '前惰輪軸心抬高到 300 mm', cg: `${P.mass_kg} kg，各零件估重加總`, belly: '刀盤、電池托盤、馬達、前保險桿取最低', drive: '48 V 1 kW 伺服 ×2，25:1 減速' },
  runNote: `重心由模型各零件的估計重量加總而得（${P.mass_kg} kg）。驅動是 48 V 1 kW 伺服馬達 ×2 經 25:1 減速，鏈輪扭矩額定 72 N·m、短時 180 N·m；平地車速 ${P.v_max.toFixed(2)} m/s，障礙上 0.25 m/s。`
    + (P.tilt_limit_deg ? `汽油引擎靠飛濺潤滑，允許傾角假設為 ${P.tilt_limit_deg}°，車身傾角超過時判為有風險。` : ''),
});
// KY ROVER-01：模型、零件表與尺寸擷取自 KY ROVER-01 SnapFit 頁面
const ky = (id, tag) => {
  const d = DEFS[id];
  const P = kyParams(d);
  return {
    id, name: `KY ${tag}`, title: 'KY ROVER-01', kicker: `履帶臂越障車 · ${d.label} ${d.F}／${2 * d.a}`, P,
    cards: [
      { k: '行走 Traction', v: '400', u: 'W ×2', p: '48 V 伺服 · 總速比 48:1 · 0.6 m/s', on: ['3'] },
      { k: '電池 Battery', v: '960', u: 'Wh', p: '48 V 10 Ah ×2 並聯', on: ['4'] },
      { k: '履帶臂 Flippers', v: String(d.F), u: 'mm ×4', p: `軸距 ${2 * d.a} mm · ±70° · 55°/s`, on: ['2', '7'] },
      { k: '履帶 Tracks', v: '100', u: 'mm', p: 'HTD 8M 同步帶 · 7.5 mm 防滑齒', on: ['5', '6'] },
      { k: '自主 Autonomy', v: 'Orin', u: 'Nano', p: '16 線光達 · 雙目相機 · IMU', on: ['8', '10'] },
    ],
    note: '模型、零件表與尺寸取自 KY ROVER-01 SnapFit 頁面；質量與重心是估算值，尚未做強度計算與干涉檢查。',
    lim: { step: `履帶臂抬到 70° 時臂尖軸心的高度（臂長 ${d.F} mm）`, cg: `${d.mass} kg，各零件估重加總`, belly: '車腹 70 mm，減速機護底罩 39 mm', drive: '48 V 400 W 伺服 ×2，48:1；短時上限是假設值' },
    runNote: `質量與重心取自 KY ROVER-01 頁面的估算（${d.mass} kg）。行走是 48 V 400 W 伺服 ×2、總速比 48:1，輪上連續約 52 N·m（短時 2.5 倍是假設）；平地 0.6 m/s，障礙上 0.25 m/s。`
      + '履帶臂轉速 55°/s、範圍 ±70°、致動器輸出上限 180 N·m。臂的控制規則改自原頁面：原本讓臂懸在障礙上方 3°，這裡有真的碰撞，改成臂搭上障礙後往下壓把車頭撐起來，否則車鼻會先撞上。',
  };
};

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
    lim: { step: '前惰輪軸心高，無輔助臂', cg: '130 kg 依假設分配', belly: '刀盤、電控箱、馬達取最低', drive: '24 V 350 W ×2；推力上限是假設值' },
    runNote: '重心由機重 130 kg 依假設分配到各組件估得。規格書只給 24 V 350 W ×2 與 0–5 km/h，每側履帶的推力上限是假設值（額定 200 N、短時 600 N）；平地車速 5 km/h，障礙上 0.3 m/s。',
  },
  {
    id: 'RD', name: 'RD 汽油款', title: 'TANK600-RD', ...rCommon(SIM_D),
    cards: [
      { k: '引擎 Engine', v: '7.5', u: 'HP', p: 'LONCIN LC1P75F 汽油 224 cc · 直結刀盤', on: ['power'] },
      { k: '能源 Energy', v: '3', u: 'L', p: '汽油箱 · 48 V 20 Ah 緩衝電池', on: ['energy'] },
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
  ky('KYC', '概念'),
  ky('KYS', '掃描'),
  // M4：輪子同時是螺旋槳導罩的變形機器人。賽道上只跑車行姿態（四輪差速），不飛、不變形
  {
    id: 'M4', name: 'M4 變形', title: 'M4 MORPHOBOT', kicker: 'Caltech · 多模態變形機器人', wheeled: true,
    P: m4Params(DEFS.M4),
    cards: [
      { k: '質量 Mass', v: '6.0', u: 'kg', p: '車行 0.7×0.35×0.35 m · 站立高 1.0 m', on: ['chassis'] },
      { k: '導罩輪 Wheel', v: '250', u: 'mm ×4', p: '導罩就是輪圈 · 25D 齒輪馬達咬輪緣齒圈', on: ['wheel', 'leg'] },
      { k: '推力 Thrust', v: '9', u: 'kgf', p: '2514 1500KV ×4，各約 2.2 kgf · 推重比約 1.5', on: ['thrust'] },
      { k: '關節 Joints', v: '8', u: '伺服', p: '每條腿外展＋擺動 · 55 kg·cm · 腿含輪 0.3 m', on: ['hip'] },
      { k: '電池 Battery', v: '4.0', u: 'Ah', p: '6S 40C 鋰聚 · SAM3X8E＋STM32H743＋Jetson Nano', on: ['power', 'ctrl'] },
    ],
    note: '參考模型，依 Sihite 等人的 M4 論文（Nature Communications 2023）：外形、輪徑、腿長、各組件質量與電控型號取自論文，機架與腿的細部形狀、齒比、輪圈支承是推定。',
    lim: { step: '輪軸高（輪半徑 125 mm）；車行姿態，不用推進器', cg: '6.0 kg，依論文 Table 1 的組件質量', belly: '起落架底面 125 mm，電池 205 mm', drive: '12 V 25D 齒輪馬達 ×4 經輪緣齒圈；推力是假設值' },
    runNote: 'M4 在賽道上先用車行姿態（四輪差速）；輪子卡住或仰角過大、倒車重試也過不去時，改用四足步行再試一次：輪子鎖住當腳，四條腿輪流往前跨，跨步的腿靠外展抬離地面，前方有障礙就跨大步把輪子放上去。不飛、不用推進器，所以實機靠飛行、翻滾或推力輔助能過的關卡，這裡仍會判不通過。每個輪子的胎面是一圈接觸點，和履帶車用同一套接觸與摩擦模型；接觸剛性依車重調低。輪馬達是論文的 25D 9.7:1（12 V、1–3 A），堵轉扭矩取同級市售品的典型值、齒圈齒比 105:8 是推定：每側兩輪合計推力額定 28 N、短時 57 N，平地 0.8 m/s，障礙上 0.2 m/s。',
  },
].map((c) => ({ ...c, drive: DRIVE[c.id], def: DEFS[c.id] }));
