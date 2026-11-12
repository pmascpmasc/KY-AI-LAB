#!/usr/bin/env python3
"""TANK600-R 兩款的模型驗證（檢查設計意圖，不是檢查檔案有沒有產生）。

  1. 外形：全寬 ≤ 980（樓梯寬 1.2 m 要留邊）、履帶貼地
  2. 履帶節數 × 節距 = 內周長（鏈輪才咬得上）
  3. 刀片迴轉直徑 = 540，轉一圈不碰刀盤
  4. 割草高度 30~150 行程內，隨刀盤升降的件（刀盤、引擎或刀盤馬達）不撞固定件
  5. 零件之間無實體干涉（線束與油管是示意走線，不列入；同一組件內的小件不互查）
  6. 估計重心落在承重輪接地範圍內
執行：python3 tank600r/cad/check.py [D|E ...]
"""
import itertools
import sys

from cadquery import Vector as V

import chassis as C
import machine as M
from geo import compound

TOL = 1.0


def common(a, b):
    return sum(x.Volume() for x in a.intersect(b).Solids())


def overlap(a, b):
    return not (a.xmin > b.xmax or b.xmin > a.xmax or a.ymin > b.ymax or b.ymin > a.ymax or a.zmin > b.zmax or b.zmin > a.zmax)


def run(v):
    A = M.build(v)
    fails = []

    def check(name, ok, detail=""):
        print(("PASS  " if ok else "FAIL  ") + name + (f"  [{detail}]" if detail else ""))
        if not ok:
            fails.append(name)

    print(f"\n=== {M.NAMES[v]} ===")
    solid = [q for q in A.parts if q["layer"] != "harness" and not q.get("internal")]
    for q in solid:
        q["bb"] = q["shape"].BoundingBox()
    ymax = max(max(abs(q["bb"].ymin), abs(q["bb"].ymax)) for q in A.parts for _ in [q.setdefault("bb", q["shape"].BoundingBox())])
    zmin = min(q["bb"].zmin for q in A.parts)
    check("全寬 ≤ 980、履帶貼地", 2 * ymax <= C.W_TOTAL + 0.5 and abs(zmin) < 0.5, f"寬 {2 * ymax:.1f}，zmin {zmin:.2f}")
    check("履帶內周長 = 節數 × 節距", abs(C.hull_length(C.CIRC) - C.N_LUG * C.PITCH) < 0.05, f"{C.hull_length(C.CIRC):.2f} = {C.N_LUG} × {C.PITCH:.3f}")

    by = {q["id"]: q for q in A.parts}
    blade = compound(by["blade_0"]["shape"], by["blade_1"]["shape"])
    tips = by["blade_1"]["shape"].BoundingBox()
    check("刀片迴轉直徑 = 540", abs(2 * max(abs(tips.ymin), abs(tips.ymax)) - C.CUT_W) < 0.5, f"{2 * max(abs(tips.ymin), abs(tips.ymax)):.1f}")
    hit = max(common(by["deck_0"]["shape"], blade.rotate(V(0, 0, 0), V(0, 0, 1), a)) for a in range(0, 180, 15))
    check("刀片旋轉不碰刀盤外殼", hit < TOL, f"最大干涉 {hit:.1f} mm³")

    rides = [q for q in solid if q.get("rides") and not q["inst"].startswith("link")]
    fixed = [q for q in solid if not q.get("rides") and q["layer"] != "lift"]
    for h in (C.CUT_H_MIN, C.CUT_H_MAX):
        dz = h - C.CUT_H
        worst = []
        for r in rides:
            m = r["shape"].translate(V(0, 0, dz))
            mb = m.BoundingBox()
            for f in fixed:
                if overlap(mb, f["bb"]):
                    vol = common(m, f["shape"])
                    if vol > TOL:
                        worst.append((vol, r["id"], f["id"]))
        low = min(r["bb"].zmin for r in rides) + dz
        check(f"割草高度 {h}：升降件不撞固定件、不入地", not worst and low > 0, f"{len(worst)} 組，最低點 z={low:.0f}")
        for vol, a, b in sorted(worst, reverse=True)[:8]:
            print(f"        {a} × {b}: {vol:.0f} mm³")

    bad = []
    for a, b in itertools.combinations(solid, 2):
        if a["inst"] == b["inst"] or not overlap(a["bb"], b["bb"]):
            continue
        vol = common(a["shape"], b["shape"])
        if vol > TOL:
            bad.append((vol, a["id"], b["id"]))
    check("零件無實體干涉", not bad, f"{len(bad)} 組")
    for vol, a, b in sorted(bad, reverse=True)[:60]:
        print(f"        {a} × {b}: {vol:.0f} mm³")

    m, cg, _ = A.mass_cg()
    check("估計重心在承重輪接地範圍內", C.ROAD_X[0] < cg[0] < C.ROAD_X[-1] and abs(cg[1]) < C.BELT_Y[0], f"{m:.1f} kg，x={cg[0]:.0f} y={cg[1]:.0f} z={cg[2]:.0f}")
    return fails


if __name__ == "__main__":
    allf = []
    for v in (sys.argv[1:] or ["D", "E"]):
        allf += run(v)
    print("\n" + ("全部通過" if not allf else f"{len(allf)} 項未通過"))
    sys.exit(1 if allf else 0)
