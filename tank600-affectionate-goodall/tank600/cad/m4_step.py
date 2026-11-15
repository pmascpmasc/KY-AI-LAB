#!/usr/bin/env python3
"""M4 變形機器人參考模型 → STEP 組立檔（CadQuery）。

幾何來自 viewer/tools/build_m4.mjs 寫出的 out/m4_prims.json（每個零件由哪些方塊、圓柱、圓環、槳葉組成），
這裡照同樣的尺寸用 CAD 核心重建成實體，所以 STEP 和展示頁、設計圖是同一份模型。
零件各自是一個具名、帶顏色的組件（同一個零件裡的幾塊形狀合成一個 compound，沒有做布林聯集）。

座標：輸出時轉成和其他車一樣的 X = 前、Y = 左、Z = 上，單位 mm，原點在地面的機體中心。車行（UGV）姿態。

執行：python3 tank600/cad/m4_step.py   ->  tank600/out/m4_morphobot.step
"""
import json
import math
from pathlib import Path

import cadquery as cq

OUT = Path(__file__).resolve().parent.parent / "out"
DEG = 180 / math.pi


def solid(p):
    t = p["t"]
    if t == "box":
        s = cq.Workplane("XY").box(*p["s"])
        if p.get("rz"):
            s = s.rotate((0, 0, 0), (0, 0, 1), p["rz"] * DEG)
    elif t == "cyl":
        s = cq.Workplane("XY").cylinder(p["h"], p["r"])                 # 軸沿 z、置中
        if p["axis"] == "x":
            s = s.rotate((0, 0, 0), (0, 1, 0), 90)
        elif p["axis"] == "y":
            s = s.rotate((0, 0, 0), (1, 0, 0), 90)
    elif t == "ring":
        s = cq.Workplane("XY").circle(p["ro"]).circle(p["ri"]).extrude(p["h"]).translate((0, 0, -p["h"] / 2))
    elif t == "blade":
        s = (cq.Workplane("XY").box(*p["s"]).rotate((0, 0, 0), (1, 0, 0), p["pitch"] * DEG)
             .translate((p["r0"], 0, 0)).rotate((0, 0, 0), (0, 0, 1), p["a"] * DEG))
    else:
        raise ValueError(t)
    # 模型座標（x 前、y 上、z 右）→ CAD 座標（X 前、Y 左、Z 上）：繞 X 軸轉 +90°
    return s.translate(tuple(p["at"])).rotate((0, 0, 0), (1, 0, 0), 90).val()


def main():
    data = json.loads((OUT / "m4_prims.json").read_text())
    by_part = {}
    for p in data["prims"]:
        by_part.setdefault(p["part"], []).append(p)
    assy = cq.Assembly(name="M4_Morphobot")
    layers = {}
    n = 0
    for meta in data["parts"]:
        prims = by_part[meta["id"]]
        sub = layers.get(meta["layer"])
        if sub is None:
            sub = layers[meta["layer"]] = cq.Assembly(name=meta["layer"])
        # 同一個零件裡不同材質的形狀分開，各帶自己的顏色
        mats = {}
        for p in prims:
            mats.setdefault(p["mat"], []).append(solid(p))
        for mat, solids in mats.items():
            r, g, b = data["mats"][mat][:3]
            name = meta["id"] if len(mats) == 1 else f"{meta['id']}_{mat}"
            sub.add(cq.Compound.makeCompound(solids), name=name, color=cq.Color(r, g, b))
            n += len(solids)
    for name, sub in layers.items():
        assy.add(sub, name=name)
    out = OUT / "m4_morphobot.step"
    assy.export(str(out))
    bb = assy.toCompound().BoundingBox()
    print(f"{out.name}：{len(data['parts'])} 個零件、{n} 個實體，{out.stat().st_size / 1e6:.1f} MB；"
          f"外形 X {bb.xmin:.0f}..{bb.xmax:.0f}、Y {bb.ymin:.0f}..{bb.ymax:.0f}、Z {bb.zmin:.0f}..{bb.zmax:.0f} mm")


if __name__ == "__main__":
    main()
