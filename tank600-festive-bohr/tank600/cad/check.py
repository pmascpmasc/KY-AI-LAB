#!/usr/bin/env python3
"""TANK600 模型驗證：檢查的是「這個模型還是不是規格書上那台機器」，不是檔案有沒有產生。

  1. 外形尺寸 = 規格書 920 × 980 × 420，履帶貼地
  2. 刀片迴轉直徑 = 割草寬度 540，且刀片轉一圈不會打到刀盤外殼
  3. 割草高度 30~150 的行程內，刀盤/引擎不會撞到車架
  4. 零件之間沒有實體干涉
  5. 估計重心落在履帶接地範圍內
  6. 輸出的 STEP 重新讀回後，實體數與外形尺寸不變

執行：python3 tank600/cad/check.py
"""
import itertools
import sys

import cadquery as cq
from cadquery import Vector as V

import tank600 as T

TOL_VOL = 1.0  # mm³，小於此視為面接觸


def common(a, b):
    """兩形狀的實體交集體積。面接觸時 OCC 會回傳零厚度的面，不算干涉。"""
    return sum(x.Volume() for x in a.intersect(b).Solids())


def main():
    parts = T.build()
    std = [p for p in parts if p["variant"] == "std"]
    by_id = {p["id"]: p for p in parts}
    fails = []

    def check(name, ok, detail=""):
        print(("PASS  " if ok else "FAIL  ") + name + (f"  [{detail}]" if detail else ""))
        if not ok:
            fails.append(name)

    # 1. 外形
    bb = T.bbox_of(std)
    check("外形 920×980×420", abs(bb.xlen - 920) < 1 and abs(bb.ylen - 980) < 1 and abs(bb.zlen - 420) < 1,
          f"{bb.xlen:.1f}×{bb.ylen:.1f}×{bb.zlen:.1f}")
    check("履帶貼地 (zmin = 0)", abs(bb.zmin) < 0.5, f"zmin={bb.zmin:.2f}")

    # 2. 刀片
    tips = [by_id["blade_tip_l"]["shape"].BoundingBox(), by_id["blade_tip_r"]["shape"].BoundingBox()]
    swing = 2 * max(max(abs(t.ymin), abs(t.ymax)) for t in tips)
    check("刀片迴轉直徑 = 540", abs(swing - T.CUT_W) < 0.5, f"{swing:.1f}")
    blade = cq.Compound.makeCompound([by_id[i]["shape"] for i in ("blade_bar", "blade_tip_l", "blade_tip_r")])
    hit = max(common(by_id["deck"]["shape"], blade.rotate(V(T.ENG_X, 0, 0), V(T.ENG_X, 0, 1), a))
              for a in range(0, 180, 15))
    check("刀片旋轉不碰刀盤外殼", hit < TOL_VOL, f"最大干涉 {hit:.1f} mm³")

    # 3. 割草高度行程：隨刀盤升降的零件（刀盤＋引擎）vs. 固定不動的零件；連桿會擺動，不在此檢查
    rides = [p for p in std if p["layer"] in ("deck", "engine")]
    fixed = [p for p in std if p not in rides and p["layer"] in ("frame", "track", "drive", "cover", "power", "front")]
    fixed_c = cq.Compound.makeCompound([p["shape"] for p in fixed])
    for h in (T.CUT_H_MIN, T.CUT_H_MAX):
        dz = h - T.CUT_H
        moved = cq.Compound.makeCompound([p["shape"].translate(V(0, 0, dz)) for p in rides])
        vol = common(moved, fixed_c)
        low = moved.BoundingBox().zmin
        check(f"割草高度 {h} mm：升降件不撞固定件、不入地", vol < TOL_VOL and low > 0, f"干涉 {vol:.1f} mm³，最低點 z={low:.1f}")

    # 4. 干涉（標準配置；選配推雪鏟另外對不含保險桿的機體檢查）
    def interference(group):
        out = []
        for a, b in itertools.combinations(group, 2):
            ba, bbx = a["shape"].BoundingBox(), b["shape"].BoundingBox()
            if (ba.xmin > bbx.xmax or bbx.xmin > ba.xmax or ba.ymin > bbx.ymax or bbx.ymin > ba.ymax
                    or ba.zmin > bbx.zmax or bbx.zmin > ba.zmax):
                continue
            v = common(a["shape"], b["shape"])
            if v > TOL_VOL:
                out.append((v, a["id"], b["id"]))
        return sorted(out, reverse=True)

    bad = interference(std)
    check("標準配置零件無干涉", not bad, f"{len(bad)} 組")
    for v, a, b in bad[:40]:
        print(f"        {a} × {b}: {v:.0f} mm³")
    plow = [p for p in parts if p["variant"] == "plow"] + [p for p in std if not p["id"].startswith("bumper")]
    bad_p = [x for x in interference(plow) if x[1].startswith("plow") or x[2].startswith("plow")]
    check("選配推雪鏟與機體無干涉", not bad_p, f"{len(bad_p)} 組")
    for v, a, b in bad_p[:10]:
        print(f"        {a} × {b}: {v:.0f} mm³")

    # 5. 估計重心要落在履帶接地範圍內（否則平地就會翻）
    _, cg, _ = T.mass_model(std)
    check("估計重心在履帶接地範圍內", T.TR_XR < cg[0] < T.TR_XF and abs(cg[1]) < T.BELT_Y0 and 0 < cg[2] < T.H_TOTAL,
          f"x={cg[0]:.0f} y={cg[1]:.0f} z={cg[2]:.0f} mm")

    # 6. STEP 讀回
    step = T.OUT / "tank600.step"
    if step.exists():
        back = cq.importers.importStep(str(step))
        n_back = len(back.solids().vals())
        n_src = sum(len(p["shape"].Solids()) for p in std)
        b2 = back.val().BoundingBox() if len(back.vals()) == 1 else cq.Compound.makeCompound(back.vals()).BoundingBox()
        check("STEP 讀回：實體數一致", n_back == n_src, f"{n_back} / {n_src}")
        check("STEP 讀回：外形一致", abs(b2.xlen - bb.xlen) < 0.5 and abs(b2.ylen - bb.ylen) < 0.5 and abs(b2.zlen - bb.zlen) < 0.5,
              f"{b2.xlen:.1f}×{b2.ylen:.1f}×{b2.zlen:.1f}")
    else:
        check("STEP 讀回", False, "找不到 out/tank600.step，請先執行 tank600.py")

    print(f"\n{'全部通過' if not fails else f'{len(fails)} 項未通過：' + '、'.join(fails)}")
    sys.exit(1 if fails else 0)


if __name__ == "__main__":
    main()
