#!/usr/bin/env python3
"""汽油款 vs 電動款：用模型的質量、重心與賽道模擬結果，加上明列的假設，算出可比較的數字。

執行：python3 tank600r/cad/compare.py   ->  out/compare.json（設計圖冊與 README 引用）
所有「假設」都列在 ASSUME，改了重跑即可。
"""
import json
import math
from pathlib import Path

import chassis as C
import engine as G

OUT = Path(__file__).resolve().parent.parent / "out"
g = 9.81
ASSUME = {
    "滾動阻力係數（履帶，硬地）": 0.10, "傳動效率（減速機＋履帶）": 0.80, "行走馬達額定扭矩 N·m": 3.2, "減速比": 25, "減速機效率": 0.90, "馬達短時過載倍數": 2.5,
    "電控待機功率 W": 80, "割草時行走功率 W": 350, "電動刀盤平均功率 W": 1200, "電池可用深度": 0.90,
    "汽油引擎割草負載率": 0.60, "汽油油耗率 g/kWh": 370, "汽油密度 kg/L": 0.74, "發電線圈輸出 W": 180, "升壓充電效率": 0.85,
    "汽油引擎允許傾角（瞬間）°": 30, "汽油單價 元/L": 30, "電價 元/kWh": 4.0, "汽油排放 kgCO2/L": 2.31, "電力排放 kgCO2/kWh": 0.49,
    "充電器功率 kW": 1.17, "賽道總爬升 m": 2.8,
}


def main():
    sim = {v: json.loads((OUT / f"sim_{v}.json").read_text()) for v in "DE"}
    res = json.loads((OUT / "course_result.json").read_text())
    A = ASSUME
    r = C.SPROCKET[2] / 1000
    out = {"assume": A, "rows": [], "calc": {}}
    for v in "DE":
        s, rr = sim[v], res[v]
        m = s["mass_kg"]
        pitch = max(st["maxPitch"] for st in rr["stations"])
        F = m * g * (math.sin(math.radians(pitch)) + A["滾動阻力係數（履帶，硬地）"] * math.cos(math.radians(pitch)))
        t_need = F / 2 * r
        t_rated = A["行走馬達額定扭矩 N·m"] * A["減速比"] * A["減速機效率"]
        e_race = (m * g * A["賽道總爬升 m"] + m * g * A["滾動阻力係數（履帶，硬地）"] * 256) / A["傳動效率（減速機＋履帶）"] + A["電控待機功率 W"] * rr["time"]
        out["calc"][v] = dict(mass=m, cg=s["cg"], pitch_max=round(pitch, 1), force_N=round(F), torque_need=round(t_need, 1), torque_rated=round(t_rated, 1),
                              torque_peak=round(t_rated * A["馬達短時過載倍數"], 1), v_max=s["v_max"], race_time=round(rr["time"]), race_kwh=round(e_race / 3.6e6, 3),
                              tip=[round(rr["limits"][k]) for k in ("tipBack", "tipFwd", "tipSide")], status=[st["status"] for st in rr["stations"]])
    cD, cE = out["calc"]["D"], out["calc"]["E"]
    nb = {v: len(json.loads((OUT / f"parts_{v}.json").read_text())["bom"]) for v in "DE"}
    # 割草續航
    bat_E, bat_D = 5.12, 1.02
    p_E = (A["電動刀盤平均功率 W"] + A["割草時行走功率 W"] + A["電控待機功率 W"]) / 1000
    h_E = bat_E * A["電池可用深度"] / p_E
    lph = G.P_KW * A["汽油引擎割草負載率"] * A["汽油油耗率 g/kWh"] / 1000 / A["汽油密度 kg/L"]
    tank = round(G.fuel_tank()[1], 1)
    h_fuel = tank / lph
    net = (A["割草時行走功率 W"] + A["電控待機功率 W"] - A["發電線圈輸出 W"] * A["升壓充電效率"]) / 1000
    h_buf = bat_D * A["電池可用深度"] / net
    h_D = min(h_fuel, h_buf)
    out["calc"]["mow"] = dict(E_kw=round(p_E, 2), E_hours=round(h_E, 1), D_lph=round(lph, 2), D_fuel_hours=round(h_fuel, 1), D_buffer_hours=round(h_buf, 1), D_hours=round(h_D, 1),
                              E_charge_hours=round(bat_E / A["充電器功率 kW"], 1), cost_D=round(lph * A["汽油單價 元/L"]), cost_E=round(p_E * A["電價 元/kWh"], 1),
                              co2_D=round(lph * A["汽油排放 kgCO2/L"], 2), co2_E=round(p_E * A["電力排放 kgCO2/kWh"], 2))
    mw = out["calc"]["mow"]
    R = out["rows"]
    R += [
        ["整備質量", f"{cD['mass']:.0f} kg", f"{cE['mass']:.0f} kg", "模型各組件估重加總；汽油款多出引擎與油箱約 23 kg，電動款多出電池 37 kg"],
        ["重心（前後／高）", f"{cD['cg'][0]:.0f}／{cD['cg'][2]:.0f} mm", f"{cE['cg'][0]:.0f}／{cE['cg'][2]:.0f} mm", "電動款電池在前下方，重心偏前，爬梯較穩"],
        ["靜態翻覆角 後／前／側", "／".join(f"{a}°" for a in cD["tip"]), "／".join(f"{a}°" for a in cE["tip"]), "由重心與接地範圍算出（行走狀態，刀盤升到 150）"],
        ["沙崙七關（準靜態模擬）", f"通過 {cD['status'].count('通過')}、有風險 {cD['status'].count('有風險')}、不通過 {cD['status'].count('不通過')}",
         f"通過 {cE['status'].count('通過')}、有風險 {cE['status'].count('有風險')}、不通過 {cE['status'].count('不通過')}", "汽油款的風險來自引擎傾角"],
        ["最大俯仰（樓梯）", f"{cD['pitch_max']}°", f"{cE['pitch_max']}°", f"汽油引擎飛濺潤滑的允許傾角假設 {A['汽油引擎允許傾角（瞬間）°']}°，樓梯已超過"],
        ["爬梯所需鏈輪扭矩（每側）", f"{cD['torque_need']} N·m", f"{cE['torque_need']} N·m", f"行走驅動兩款相同：額定 {cD['torque_rated']} N·m、短時 {cD['torque_peak']} N·m"],
        ["最高行走速度", f"{cD['v_max']:.2f} m/s", f"{cE['v_max']:.2f} m/s", "3000 rpm ÷ 25，鏈輪節圓 Ø190（約 4.3 km/h）"],
        ["跑一趟賽道的能量", f"{cD['race_kwh']} kWh", f"{cE['race_kwh']} kWh", "256 m、約 7 分鐘；兩款電池都遠遠夠用，續航不是比賽的限制"],
        ["行走能源", "48 V 20 Ah 緩衝電池（1.0 kWh）+ 引擎發電補電", "48 V 100 Ah 電池（5.1 kWh）", "兩款行走都是電動，操控響應相同"],
        ["割草動力", f"汽油引擎 {G.P_KW} kW（7.5 HP）直結刀盤", "無刷馬達 1.5 kW 直結刀盤", "原設計 540 mm 刀盤；電動款以平均 1.2 kW 估算"],
        ["割草續航", f"{mw['D_hours']} h（油箱 {tank} L，{mw['D_lph']} L/h）", f"{mw['E_hours']} h（{mw['E_kw']} kW）", "汽油款加油 2 分鐘可續；電動款充滿約 %.1f h" % mw["E_charge_hours"]],
        ["每小時能源費", f"約 {mw['cost_D']} 元", f"約 {mw['cost_E']} 元", f"假設汽油 {A['汽油單價 元/L']} 元/L、電價 {A['電價 元/kWh']} 元/kWh"],
        ["每小時碳排", f"{mw['co2_D']} kgCO₂", f"{mw['co2_E']} kgCO₂", "汽油 2.31 kg/L；電力以 0.49 kg/kWh 估"],
        ["噪音與振動", "單缸汽油引擎，有噪音；振動會干擾 IMU、光達與相機，需隔振", "幾乎只有履帶與刀片聲", "定性比較"],
        ["排氣與場地", "有廢氣與熱源，室內或密閉場地不宜", "零排放，室內外皆可", "比賽規則是否允許內燃機需向主辦確認"],
        ["保養", "機油、空濾、汽油濾清器、火星塞、化油器、汽門間隙", "幾乎免保養，電池循環壽命約 3000 次", ""],
        ["零件數（BOM 項）", f"{nb['D']} 項", f"{nb['E']} 項", "汽油款多出引擎周邊、啟動電池、充電器與油路"],
    ]
    out["verdict"] = ("比賽用建議電動款：七關全數通過、重心較低較前、沒有引擎傾角與振動問題，一趟賽道只用掉約 %.2f kWh。" % cE["race_kwh"]
                      + "汽油款的強項是長時間割草作業與快速補給；若要拿汽油款上樓梯，要確認引擎的允許傾角，必要時加擋油板或換可大傾角運轉的機型。")
    (OUT / "compare.json").write_text(json.dumps(out, ensure_ascii=False, indent=1))
    for row in R:
        print(f"{row[0]:<14}｜ {row[1]:<34}｜ {row[2]}")
    print("\n" + out["verdict"])


if __name__ == "__main__":
    main()
