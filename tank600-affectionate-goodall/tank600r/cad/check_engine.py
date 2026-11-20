#!/usr/bin/env python3
"""汽油引擎（LC1P75F 級）內部件的幾何檢查：內部件彼此、以及與機體（曲軸箱、汽缸體、汽缸頭、導風罩）之間不得有實體干涉。"""
import itertools
import sys

import engine as G
from geo import compound


def common(a, b):
    return sum(x.Volume() for x in a.intersect(b).Solids())


def main():
    items = [(n, s) for n, s, _ in G.internals()] + [(f"機體件{i}", s) for i, (s, _) in enumerate(G.long_block()[:4])] + [("導風罩", G.long_block()[7][0]), ("手拉啟動器", G.long_block()[8][0])]
    bad = []
    for (na, a), (nb, b) in itertools.combinations(items, 2):
        ba, bb = a.BoundingBox(), b.BoundingBox()
        if ba.xmin > bb.xmax or bb.xmin > ba.xmax or ba.ymin > bb.ymax or bb.ymin > ba.ymax or ba.zmin > bb.zmax or bb.zmin > ba.zmax:
            continue
        v = common(a, b)
        if v > 1.0:
            bad.append((v, na, nb))
    for v, a, b in sorted(bad, reverse=True):
        print(f"  干涉 {a} × {b}: {v:.0f} mm³")
    print("引擎內部件：" + ("無干涉" if not bad else f"{len(bad)} 組干涉"))
    sys.exit(1 if bad else 0)


if __name__ == "__main__":
    main()
