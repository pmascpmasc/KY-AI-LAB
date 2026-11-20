"""TANK600-R 共用底盤：車架、越障梯形履帶、行走驅動、割草刀盤與升降機構。"""
import math

import cadquery as cq
from cadquery import Vector as V

from geo import (named, bar_xz, box, cbox, compound, cut, cyl, cyl_x, cyl_y, cyl_z, fuse, hexbolt, hexprism, mirror_y, move, place,
                 poly_xy, poly_xz, rbox, revolve_z)

# ------------------------------------------------------------------ 主要尺寸 (mm)
W_TOTAL = 980
Y_OUT = W_TOTAL / 2
PLATE_OUT = (Y_OUT - 11, Y_OUT - 6)        # 履帶架外側板 y 範圍（外面留 6 給螺栓頭）
BELT_Y = (344, PLATE_OUT[0])               # 履帶 y 範圍
PLATE_IN = (336, 344)                      # 履帶架內側板
YC = (BELT_Y[0] + BELT_Y[1]) / 2           # 履帶中心
BELT_W = BELT_Y[1] - BELT_Y[0]
BELT_T, LUG_H = 10, 15                     # 帶體厚、履齒高
ROAD_X = [-370, -185, 0, 185, 370]         # 承重輪
ROAD_Z, ROAD_R = 85, 60
SPROCKET = (-540, 140, 95)                 # 後驅動鏈輪：壓低當尾撐
SPROCKET_T = 12                            # 齒數
PITCH = 2 * math.pi * SPROCKET[2] / SPROCKET_T
IDLER_Z, IDLER_R = 300, 80                 # 前惰輪軸心高 = 可攀越垂直高度
IDLER_X0 = 590                             # 張緊前的名義位置（實際值由履帶節數決定）
RAIL_Y, RAIL_Z = (260, 300), (230, 270)    # 縱樑 40×40
RAIL_X = (-620, 560)
CROSS_X = [-620, -350, 310, 520]           # 橫樑起點（寬 40）
CUT_W, CUT_H_MIN, CUT_H_MAX, CUT_H = 540, 30, 150, 80
DECK_Z0 = CUT_H - 15
DECK_Z1 = DECK_Z0 + 85
LIFT_Z = 250                               # 升降擺臂支點高
LIFT_XS = (240, -130)
ARM_R, LINK_L = 100, 50
PIN_Z = DECK_Z1 + 30
MOTOR_AXIS = (SPROCKET[0], SPROCKET[1])


# ------------------------------------------------------------------ 履帶包絡線
def hull_circles(idler_x):
    return [(ROAD_X[0], ROAD_Z, ROAD_R), (ROAD_X[-1], ROAD_Z, ROAD_R), (idler_x, IDLER_Z, IDLER_R), SPROCKET]


def hull_segments(circles, off=0.0):
    """沿凸包逆時針：每個輪一段圓弧 + 到下一輪的切線。回傳 [('arc', cx, cz, r, a0, a1), ('line', p, q), ...]。"""
    n = len(circles)
    tang = []
    for i in range(n):
        (x1, z1, r1), (x2, z2, r2) = circles[i], circles[(i + 1) % n]
        r1, r2 = r1 + off, r2 + off
        ux, uz = x2 - x1, z2 - z1
        ln = math.hypot(ux, uz)
        ux, uz = ux / ln, uz / ln
        a = (r1 - r2) / ln
        b = math.sqrt(1 - a * a)
        nx, nz = ux * a + uz * b, uz * a - ux * b            # 切線外法向
        tang.append((math.atan2(nz, nx), (x1 + r1 * nx, z1 + r1 * nz), (x2 + r2 * nx, z2 + r2 * nz)))
    seg = []
    for i in range(n):
        x, z, r = circles[i]
        a_in, a_out = tang[i - 1][0], tang[i][0]
        seg.append(("arc", x, z, r + off, a_in, a_in + (a_out - a_in) % (2 * math.pi)))
        seg.append(("line", tang[i][1], tang[i][2]))
    return seg


def seg_len(s):
    return (s[5] - s[4]) * s[3] if s[0] == "arc" else math.hypot(s[2][0] - s[1][0], s[2][1] - s[1][1])


def hull_length(circles, off=0.0):
    return sum(seg_len(s) for s in hull_segments(circles, off))


def hull_wp(circles, off=0.0):
    seg = hull_segments(circles, off)
    pt = lambda s, a: (s[1] + s[3] * math.cos(a), s[2] + s[3] * math.sin(a))
    w = cq.Workplane("XZ").moveTo(*pt(seg[0], seg[0][4]))
    for s in seg:
        w = w.threePointArc(pt(s, (s[4] + s[5]) / 2), pt(s, s[5])) if s[0] == "arc" else w.lineTo(*s[2])
    return w.close()


def hull_at(circles, off, dist):
    """沿包絡線走 dist 後的 (x, z, 外法向角)。"""
    seg = hull_segments(circles, off)
    dist %= sum(seg_len(s) for s in seg)
    for s in seg:
        ln = seg_len(s)
        if dist <= ln:
            if s[0] == "arc":
                a = s[4] + dist / s[3]
                return s[1] + s[3] * math.cos(a), s[2] + s[3] * math.sin(a), a
            k = dist / ln
            tx, tz = s[2][0] - s[1][0], s[2][1] - s[1][1]
            return s[1][0] + tx * k, s[1][1] + tz * k, math.atan2(-tx, tz)
        dist -= ln


def solve_idler():
    """微調前惰輪位置（＝張緊量），讓履帶內周長剛好是鏈輪節距的整數倍。"""
    n = round(hull_length(hull_circles(IDLER_X0)) / PITCH)
    lo, hi = IDLER_X0 - 40, IDLER_X0 + 40
    for _ in range(60):
        mid = (lo + hi) / 2
        lo, hi = (mid, hi) if hull_length(hull_circles(mid)) < n * PITCH else (lo, mid)
    return (lo + hi) / 2, n


IDLER_X, N_LUG = solve_idler()
CIRC = hull_circles(IDLER_X)
OFF = BELT_T + LUG_H
X_REAR = SPROCKET[0] - SPROCKET[2] - OFF
X_FRONT = IDLER_X + IDLER_R + OFF
L_TOTAL = X_FRONT - X_REAR


def top_run_z(x):
    """上側履帶內面在 x 處的高度（放托帶輪用）。"""
    seg = [s for s in hull_segments(CIRC) if s[0] == "line"][2]
    (x0, z0), (x1, z1) = seg[1], seg[2]
    return z0 + (z1 - z0) * (x - x0) / (x1 - x0)


def carrier_z(x, r=30.0):
    """托帶輪中心高：輪面貼住傾斜的上側履帶內面，輪軸避開導齒（導齒高 20）。"""
    slope = top_run_z(1) - top_run_z(0)
    return top_run_z(x) - (r + 0.2) * math.sqrt(1 + slope * slope)


# ------------------------------------------------------------------ 車架
def build_frame(A):
    L = "frame"
    rail = box(RAIL_X[0], RAIL_X[1], RAIL_Y[0], RAIL_Y[1], RAIL_Z[0], RAIL_Z[1])
    rail = cut(rail, box(RAIL_X[0] - 1, RAIL_X[1] + 1, RAIL_Y[0] + 3, RAIL_Y[1] - 3, RAIL_Z[0] + 3, RAIL_Z[1] - 3))
    for xs in LIFT_XS:
        rail = rail.cut(cyl_y(xs, LIFT_Z, 8, 250, 310))
    for x in (-352, -308, 308, 352):                       # 履帶架吊座螺栓孔
        rail = rail.cut(cyl_y(x, (RAIL_Z[0] + RAIL_Z[1]) / 2, 5, 250, 310))
    A.comp("縱樑", L, [(rail, "red")], "rail", mirror=True, mass=4.2, spec="STKR 方管 40×40×t3，長 1180，烤漆紅", dims={"長": 1180, "斷面": "40×40×3"})
    cm = cut(box(0, 40, -RAIL_Y[0], RAIL_Y[0], RAIL_Z[0], RAIL_Z[1]), box(3, 37, -RAIL_Y[0] - 1, RAIL_Y[0] + 1, RAIL_Z[0] + 3, RAIL_Z[1] - 3))
    for i, x in enumerate(CROSS_X):
        A.comp("橫樑", L, [(move(cm, x), "red")], f"cross_{i}", mass=1.8, spec="STKR 方管 40×40×t3，長 520", dims={"長": 520, "斷面": "40×40×3"})
    # 履帶架吊座：縱樑外側到履帶架內側板
    blk = fuse(box(-40, 40, RAIL_Y[1], PLATE_IN[0], RAIL_Z[0], RAIL_Z[1]))
    bolts = compound(*[move(hexbolt(10, 90, "y"), dx, PLATE_IN[1] + 6.5, (RAIL_Z[0] + RAIL_Z[1]) / 2) for dx in (-22, 22)])
    for i, x in enumerate((-330, 330)):
        A.comp("履帶架吊座", L, [(move(blk, x), "red"), (move(bolts, x), "zinc")], f"hanger_{i}", mirror=True, mass=0.9,
               spec="S45C 墊塊 80×36×40，M10×90 螺栓 ×2", dims={"墊塊": "80×36×40", "螺栓": "M10×90"})
    # 前保險桿
    bump = fuse(cyl_y(590, 232, 20, -300, 300), box(560, 590, 200, 230, 222, 242), box(560, 590, -230, -200, 222, 242))
    caps = compound(cyl_y(590, 232, 21, 300, 306), cyl_y(590, 232, 21, -306, -300))
    A.comp("前保險桿", L, [(bump, "yellow"), (caps, "rubber")], "bumper", mass=2.4, spec="鋼管 Ø40×t2，長 600，黃色烤漆，橡膠端塞", dims={"管徑": 40, "長": 600})


# ------------------------------------------------------------------ 履帶行走組
def track_plate(y0, y1, inner):
    idx, sx, sz = IDLER_X, SPROCKET[0], SPROCKET[1]
    p = fuse(rbox(-425, 425, y0, y1, 42, 132, 20, "|Y"), bar_xz((-400, 90), (sx, sz), 104, y0, y1), bar_xz((380, 100), (idx, IDLER_Z), 92, y0, y1))
    if inner:   # 內側板往上長出吊耳，接車架吊座並裝托帶輪
        p = fuse(p, rbox(-378, -282, y0, y1, 90, 272, 12, "|Y"), rbox(282, 378, y0, y1, 90, top_run_z(330) - 4, 12, "|Y"))
    holes = [cyl_y(x, ROAD_Z, 10, y0 - 1, y1 + 1) for x in ROAD_X] + [cyl_y(x, 92, 17, y0 - 1, y1 + 1) for x in (-277, -92, 92, 277)]
    holes.append(cyl_y(sx, sz, 22, y0 - 1, y1 + 1))
    if inner:
        holes += [cyl_y(x, (RAIL_Z[0] + RAIL_Z[1]) / 2, 5, y0 - 1, y1 + 1) for x in (-352, -308, 308, 352)] + [cyl_y(x, carrier_z(x), 6, y0 - 1, y1 + 1) for x in (-330, 330)]
    a = math.atan2(IDLER_Z - 100, idx - 380)   # 惰輪張緊長孔沿前臂方向
    holes.append(bar_xz((idx - 34 * math.cos(a), IDLER_Z - 34 * math.sin(a)), (idx + 10 * math.cos(a), IDLER_Z + 10 * math.sin(a)), 25, y0 - 1, y1 + 1))
    return cut(p, *holes)


def build_belt():
    base = cut(hull_wp(CIRC, BELT_T).extrude(BELT_W).translate((0, BELT_Y[1], 0)).val(),
               hull_wp(CIRC).extrude(BELT_W + 2).translate((0, BELT_Y[1] + 1, 0)).val())
    grouser = poly_xz([(-11, 0), (11, 0), (7, LUG_H), (-7, LUG_H)], -BELT_W / 2, BELT_W / 2)       # 外側履齒
    guide = poly_xz([(-13, 0), (13, 0), (9, -20), (-9, -20)], -14, 14)                             # 內側導齒（兼驅動齒）
    total_in = hull_length(CIRC)
    total_out = hull_length(CIRC, BELT_T)
    lugs = []
    for i in range(N_LUG):
        x, z, a = hull_at(CIRC, BELT_T, (i + 0.5) / N_LUG * total_out)
        lugs.append(grouser.rotate(V(0, 0, 0), V(0, -1, 0), math.degrees(a) - 90).translate(V(x, YC, z)))
        x, z, a = hull_at(CIRC, 0, i / N_LUG * total_in)
        lugs.append(guide.rotate(V(0, 0, 0), V(0, -1, 0), math.degrees(a) - 90).translate(V(x, YC, z)))
    return compound(base, *lugs)


def sprocket_phase():
    """鏈輪齒要落在兩顆驅動齒中間：找出包在鏈輪上的第一顆導齒角度。"""
    total = hull_length(CIRC)
    for i in range(N_LUG):
        x, z, a = hull_at(CIRC, 0, i / N_LUG * total)
        if abs(math.hypot(x - SPROCKET[0], z - SPROCKET[1]) - SPROCKET[2]) < 0.01 and x < SPROCKET[0] - 30:
            return math.degrees(a) + 180 / SPROCKET_T
    return 0.0


def build_tracks(A):
    L = "track"
    A.comp("橡膠履帶", L, [(build_belt(), "rubber")], "belt", mirror=True, mass=9.0,
           spec=f"寬 {BELT_W:.0f}，帶體厚 {BELT_T}，履齒高 {LUG_H}，節距 {PITCH:.2f}×{N_LUG} 節，內周長 {hull_length(CIRC):.0f}",
           dims={"寬": round(BELT_W), "節距": round(PITCH, 2), "節數": N_LUG, "履齒高": LUG_H})

    for side, (y0, y1), t in (("in", PLATE_IN, 8), ("out", PLATE_OUT, 5)):
        A.comp(f"履帶架{'內' if side == 'in' else '外'}側板", L, [(track_plate(y0, y1, side == "in"), "darkgrey")], f"tplate_{side}", mirror=True,
               mass=2.6 if side == "in" else 1.3, spec=f"A6061-T6 鋁板 t{t} 雷射切割，深灰陽極", dims={"板厚": t, "承重輪孔距": 185, "承重輪孔": "Ø20×5"})

    # 承重輪：鋁輪轂 + 聚氨酯胎，中間留槽讓導齒通過
    wy = [(YC - 50, YC - 16), (YC + 16, YC + 50)]
    tire = compound(*[cut(cyl_y(0, 0, ROAD_R, a, b), cyl_y(0, 0, 46, a - 1, b + 1)) for a, b in wy])
    rim = fuse(*[cut(cyl_y(0, 0, 46, a, b), cyl_y(0, 0, 30, a + 8, b + 1) if a < YC else cyl_y(0, 0, 30, a - 1, b - 8)) for a, b in wy], cyl_y(0, 0, 22, YC - 50, YC + 50))
    rim = cut(rim, cyl_y(0, 0, 10, YC - 60, YC + 60), *[cyl_y(34 * math.cos(k * 1.2566), 34 * math.sin(k * 1.2566), 7, YC - 60, YC + 60) for k in range(5)])
    axle = fuse(cyl_y(0, 0, 10, PLATE_IN[0], PLATE_OUT[1]), move(hexprism(17, 6, "y"), 0, PLATE_OUT[1]), move(hexprism(17, 6, "y"), 0, PLATE_IN[0] - 6))
    for i, x in enumerate(ROAD_X):
        A.comp("承重輪", L, [(move(tire, x, 0, ROAD_Z), "pu"), (move(rim, x, 0, ROAD_Z), "alu")], f"road_{i}", mirror=True, mass=1.3,
               spec=f"Ø{2 * ROAD_R}×100 雙輪片，鋁輪轂 + PU 90A 胎，6004 軸承 ×2", dims={"外徑": 2 * ROAD_R, "寬": 100, "軸孔": 20})
        A.comp("承重輪軸", L, [(move(axle, x, 0, ROAD_Z), "zinc")], f"raxle_{i}", mirror=True, mass=0.45, spec="S45C Ø20×154，兩端 M12 螺帽", dims={"直徑": 20, "長": 154})

    # 前惰輪 + 張緊器
    idl = fuse(*[cut(cyl_y(0, 0, IDLER_R, a, b), cyl_y(0, 0, IDLER_R - 12, a + 6, b + 1) if a < YC else cyl_y(0, 0, IDLER_R - 12, a - 1, b - 6)) for a, b in wy],
               cyl_y(0, 0, 26, YC - 50, YC + 50))
    idl = cut(idl, cyl_y(0, 0, 12.5, YC - 60, YC + 60), *[cyl_y(46 * math.cos(k * 1.0472), 46 * math.sin(k * 1.0472), 13, YC - 60, YC + 60) for k in range(6)])
    a = math.atan2(IDLER_Z - 100, IDLER_X - 380)
    ca, sa = math.cos(a), math.sin(a)
    def rod(y, t):   # 張緊螺桿 + 軸端滑塊 + 固定座，貼在側板外面
        r = lambda sh: sh.rotate(V(0, y, 0), V(0, -1, 0), math.degrees(a))
        return fuse(cyl((-150 * ca, y, -150 * sa), (ca, 0, sa), 6, 132), r(cbox(0, y, 0, 34, t, 34)), r(cbox(0, y, 0, 26, t, 40)).translate(V(-150 * ca, 0, -150 * sa)))
    slider = cbox(0, PLATE_OUT[1] + 3, 0, 34, 6, 34).rotate(V(0, 0, 0), V(0, -1, 0), math.degrees(a))   # 外側板只放滑塊，不超出全寬
    tens = compound(rod(PLATE_IN[0] - 7, 14), slider)
    iaxle = cyl_y(0, 0, 12.5, PLATE_IN[0] - 12, PLATE_OUT[1])
    A.comp("前惰輪", L, [(move(idl, IDLER_X, 0, IDLER_Z), "alu")], "idler", mirror=True, mass=2.2,
           spec=f"A6061 Ø{2 * IDLER_R}×100 雙輪片，6205 軸承 ×2；軸心高 {IDLER_Z}", dims={"外徑": 2 * IDLER_R, "寬": 100, "軸孔": 25})
    A.comp("惰輪軸與張緊器", L, [(move(iaxle, IDLER_X, 0, IDLER_Z), "zinc"), (move(tens, IDLER_X, 0, IDLER_Z), "zinc")], "tens", mirror=True, mass=1.1,
           spec="軸 Ø25；M12 張緊螺桿，行程 ±22", dims={"軸徑": 25, "螺桿": "M12×132", "行程": 44})

    # 驅動鏈輪：中央齒盤咬導齒，兩側輪鼓托住帶體
    sx, sz, sr = SPROCKET
    drum = fuse(*[cut(cyl_y(0, 0, sr, a, b), cyl_y(0, 0, sr - 10, a + 6, b + 1) if a < YC else cyl_y(0, 0, sr - 10, a - 1, b - 6)) for a, b in ((YC - 50, YC - 17), (YC + 17, YC + 50))],
                cyl_y(0, 0, 74, YC - 13, YC + 13), cyl_y(0, 0, 32, YC - 50, YC + 50))
    tooth = poly_xz([(-10, 70), (10, 70), (6.5, sr - 2), (-6.5, sr - 2)], YC - 13, YC + 13)
    ph = sprocket_phase()
    spr = fuse(drum, *[tooth.rotate(V(0, 0, 0), V(0, -1, 0), ph - 90 + k * 360 / SPROCKET_T) for k in range(SPROCKET_T)])
    spr = cut(spr, cyl_y(0, 0, 15, YC - 60, YC + 60), *[cyl_y(52 * math.cos(k * 1.0472), 52 * math.sin(k * 1.0472), 13, YC - 60, YC + 60) for k in range(6)])
    A.comp("驅動鏈輪", L, [(move(spr, sx, 0, sz), "steel")], "sprocket", mirror=True, mass=4.8,
           spec=f"S45C 節圓 Ø{2 * sr}，{SPROCKET_T} 齒，齒寬 26，鍵槽軸孔 Ø30", dims={"節圓直徑": 2 * sr, "齒數": SPROCKET_T, "齒寬": 26, "軸孔": 30})
    cap = move(cyl_y(0, 0, 30, PLATE_OUT[1], Y_OUT), sx, 0, sz)
    A.comp("軸承端蓋", L, [(cap, "zinc")], "bcap", mirror=True, mass=0.15, src="採購", spec="鏈輪軸承端蓋 Ø60×6", dims={"外徑": 60, "厚": 6})

    # 托帶輪：裝在內側板吊耳上
    for i, x in enumerate((-330, 330)):
        z = carrier_z(x)
        ro = compound(*[cut(cyl_y(x, z, 30, a, b), cyl_y(x, z, 6, a - 1, b + 1)) for a, b in ((YC - 48, YC - 17), (YC + 17, YC + 48))])   # 雙輪片，中間讓導齒過
        ax = cyl_y(x, z, 6, PLATE_IN[0], YC + 50)
        A.comp("托帶輪", L, named([(ro, "pu"), (ax, "zinc")], [("PU 輪片", "Ø60×31", 2), ("肩螺栓與軸套", "M12", 1)]), f"carrier_{i}", mirror=True, mass=0.4, src="採購", spec="PU 雙輪片 Ø60×31 ×2，M12 肩螺栓懸臂安裝", dims={"外徑": 60, "輪片寬": 31})


# ------------------------------------------------------------------ 行走驅動
def build_drive(A):
    x, z = MOTOR_AXIS
    yg = PLATE_IN[0]
    gear = fuse(cbox(0, yg - 6, 0, 104, 12, 104), cyl_y(0, 0, 46, yg - 112, yg - 12), cyl_y(0, 0, 50, yg - 124, yg - 112))
    gear = cut(gear, *[cyl_y(dx, dz, 4.5, yg - 13, yg + 1) for dx in (-42, 42) for dz in (-42, 42)])
    shaft = cyl_y(0, 0, 15, yg, PLATE_OUT[0] - 2)
    y0 = yg - 124
    body = cut(rbox(-55, 55, y0 - 150, y0, -55, 55, 12, "|Y"), *[box(-56, 56, y0 - 140 + 14 * k, y0 - 134 + 14 * k, 50, 56) for k in range(9)],
               *[box(-56, 56, y0 - 140 + 14 * k, y0 - 134 + 14 * k, -56, -50) for k in range(9)])
    enc = fuse(cyl_y(0, 0, 44, y0 - 192, y0 - 150), cyl_y(0, 0, 30, y0 - 200, y0 - 192))
    conn = compound(cyl_z(20, y0 - 30, 11, 55, 80), cyl_z(-22, y0 - 30, 9, 55, 76))
    # --- 組成圖用的內部零件（依兩級行星減速機的一般構造畫的示意，不進 3D 模型）。沿軸向（Y）依序拉開。
    ring = lambda r1, r0, a, b: cut(cyl_y(0, 0, r1, a, b), cyl_y(0, 0, r0, a - 1, b + 1))
    trio = lambda rr, r, a, b: compound(*[cyl_y(rr * math.cos(math.radians(t)), rr * math.sin(math.radians(t)), r, a, b) for t in (90, 210, 330)])
    mv = lambda sh: move(sh, x, 0, z)
    g_in = [("內齒圈", "兩級共用，滲碳鋼", 1, mv(ring(42, 36, yg - 104, yg - 62)), (0, -72, 0)),
            ("輸出軸承", "深溝滾珠軸承 ×2", 2, mv(compound(ring(27.5, 15, yg - 50, yg - 37), ring(27.5, 15, yg - 30, yg - 17))), (0, -169, 0)),
            ("二級行星架", "與輸出軸一體", 1, mv(cyl_y(0, 0, 32, yg - 62, yg - 54)), (0, -175, 0)),
            ("二級行星輪", "含滾針軸承", 3, mv(trio(23, 13, yg - 80, yg - 64)), (0, -183, 0)),
            ("一級行星架與二級太陽輪", "", 1, mv(fuse(cyl_y(0, 0, 30, yg - 88, yg - 82), cyl_y(0, 0, 9, yg - 82, yg - 62))), (0, -211, 0)),
            ("一級行星輪", "含滾針軸承", 3, mv(trio(19, 11, yg - 102, yg - 88)), (0, -221, 0)),
            ("一級太陽輪", "接馬達軸", 1, mv(cyl_y(0, 0, 7, yg - 104, yg - 86)), (0, -247, 0)),
            ("輸入夾緊聯軸器", "夾馬達軸", 1, mv(ring(14, 7, yg - 122, yg - 104)), (0, -257, 0)),
            ("輸出軸油封", "", 1, mv(ring(24, 15, yg - 14, yg - 7)), (0, 36, 0))]
    gbox = named([(move(gear, x, 0, z), "alu"), (move(shaft, x, 0, z), "steel")], [("殼體", "輸出法蘭 104×104、本體 Ø92、馬達接板", 1, (0, 0, 0)), ("輸出軸", "Ø30，含平鍵", 1, (0, 52, 0))], g_in)
    m_in = [("轉子", "永久磁鐵＋轉軸 Ø19", 1, mv(fuse(cyl_y(0, 0, 28, y0 - 125, y0 - 35), cyl_y(0, 0, 9.5, y0 - 185, y0 + 30))), (0, -195, 0)),
            ("後軸承", "深溝滾珠軸承", 1, mv(ring(20, 9.5, y0 - 150, y0 - 138)), (0, -250, 0)),
            ("斷電煞車", "24 V，失電制動", 1, mv(ring(40, 12, y0 - 172, y0 - 152)), (0, -260, 0)),
            ("編碼器", "增量式", 1, mv(cyl_y(0, 0, 25, y0 - 190, y0 - 178)), (0, -266, 0))]
    mot = named([(move(body, x, 0, z), "darkgrey"), (move(enc, x, 0, z), "anoblue"), (move(conn, x, 0, z), "stainless")],
                [("機殼與定子", "110 框，定子鐵芯與繞組壓在機殼內", 1, (0, 0, 0)), ("後蓋", "煞車與編碼器罩", 1, (0, -320, 0)), [("動力接頭", "U、V、W、PE", 1, (0, 0, 30)), ("編碼器／煞車接頭", "", 1, (0, 0, 30))]], m_in)
    A.comp("行星減速機", "drive", gbox, "gearbox", mirror=True, mass=5.5, src="採購",
           spec="直結行星減速機 PLE90，減速比 25:1，額定輸出 70 N·m，輸出軸 Ø30", dims={"法蘭": "104×104", "本體": "Ø92×112", "減速比": "25:1"})
    A.comp("無刷伺服馬達", "drive", mot, "motor", mirror=True,
           mass=6.2, src="採購", spec="48 V 1 kW 無刷伺服，3000 rpm／3.2 N·m，110 框，含編碼器與斷電煞車", dims={"框號": 110, "長": 150, "額定": "1 kW／3.2 N·m"})
    for s, m in (("l", 1), ("r", -1)):
        A.port(f"motor_{s}_pwr", (x + 20, m * (y0 - 30), z + 80))
        A.port(f"motor_{s}_sig", (x - 22, m * (y0 - 30), z + 76))


# ------------------------------------------------------------------ 割草刀盤
def build_deck(A):
    L = "deck"
    deck = (cq.Workplane("XY").box(580, 580, DECK_Z1 - DECK_Z0, centered=(True, True, False)).translate((0, 0, DECK_Z0))
            .edges("|Z").fillet(70).faces("<Z").shell(-3).val().Solids()[0])   # shell 回傳 Compound，取出實體才能再熔合
    ribs = [box(-250, 250, y - 2, y + 2, DECK_Z1 - 2, DECK_Z1 + 14) for y in (-150, 150)]   # 往下吃進頂板 2 mm 再熔合
    tabs = [box(x - 16, x + 16, s * 252 - 3, s * 252 + 3, DECK_Z1 - 2, DECK_Z1 + 44).cut(cyl_y(x, PIN_Z, 5, s * 252 - 4, s * 252 + 4))
            for x in [xs - math.sqrt(ARM_R ** 2 - (PIN_Z + LINK_L - LIFT_Z) ** 2) for xs in LIFT_XS] for s in (1, -1)]
    deck = cut(fuse(deck, *ribs, *tabs), cyl_z(0, 0, 22, DECK_Z1 - 10, DECK_Z1 + 1))
    label = box(215, 265, -60, 60, DECK_Z1, DECK_Z1 + 0.8)
    A.comp("刀盤外殼", L, [(deck, "red"), (label, "label")], "deck", mass=11.5, rides=True,
           spec="SPCC 鋼板 t3 沖壓焊接 580×580×85，含 4 吊耳，烤漆紅", dims={"外形": "580×580×85", "板厚": 3, "吊耳孔": "Ø10×4"})
    bz = CUT_H
    bar = cut(fuse(box(-27, 27, -212, 212, bz + 4, bz + 10), cyl_z(0, 0, 40, bz + 4, bz + 10)), cyl_z(0, 0, 11.1, bz, bz + 12))
    tips = compound(*[cut(poly_xy([(-24, s * 168), (24, s * 168), (24, s * 262), (-10, s * CUT_W / 2), (-24, s * 250)], bz, bz + 4), cyl_z(0, s * 190, 5, bz - 1, bz + 5))
                      for s in (1, -1)])
    pins = compound(*[move(hexbolt(10, 16), 0, s * 190, bz + 16.5) for s in (1, -1)])
    hub = cut(fuse(cyl_z(0, 0, 32, bz + 10, bz + 30), cyl_z(0, 0, 22, bz + 30, DECK_Z1 - 4)), cyl_z(0, 0, 11.1, bz, DECK_Z1))
    A.comp("刀座與甩刀", L, [(bar, "steel"), (tips, "stainless"), (pins, "zinc"), (hub, "blackox")], "blade", mass=3.4, rides=True,
           spec=f"一字刀座 424×54×t6 + 甩刀 ×2，割草寬度 {CUT_W}；刀座轂孔 Ø22.2（7/8″）、鍵槽 4.76（3/16″），配引擎出力軸", dims={"割草寬度": CUT_W, "刀座長": 424, "軸孔": 22.2})


# ------------------------------------------------------------------ 刀盤升降
def arm_end(xs):
    ze = PIN_Z + LINK_L
    return xs - math.sqrt(ARM_R ** 2 - (ze - LIFT_Z) ** 2), ze


def actuator_pieces():
    """24 V 電動推桿（本地座標：後支點在原點、桿朝 +X）。"""
    ln = math.hypot(255, 33)
    body = fuse(box(12, 60, -22, 22, -22, 22), cyl((60, 0, 0), (1, 0, 0), 17, 118), box(-8, 12, -6, 6, -11, 11))
    body = cut(body, cyl((0, -8, 0), (0, 1, 0), 4, 16))
    motor = fuse(cyl((16, 0, 46), (1, 0, 0), 22, 96), cyl((112, 0, 46), (1, 0, 0), 14, 8))
    rod = fuse(cyl((178, 0, 0), (1, 0, 0), 8, ln - 190), cut(cyl((ln, -7, 0), (0, 1, 0), 11, 14), cyl((ln, -8, 0), (0, 1, 0), 4, 16)), cyl((ln - 14, 0, 0), (1, 0, 0), 9, 6))
    side = (0, -70, 0)                                 # 內部零件往側面拉開（示意，不進 3D 模型）
    inside = [("導螺桿", "梯形螺紋 Tr12×3", 1, cyl((62, 0, 0), (1, 0, 0), 6, 112), side), ("螺帽", "銅合金，帶動內管", 1, cyl((122, 0, 0), (1, 0, 0), 12, 16), side),
              ("減速齒輪組", "三級正齒輪", 1, compound(cyl((22, 0, 0), (1, 0, 0), 18, 8), cyl((22, 0, 26), (1, 0, 0), 9, 8), cyl((22, 0, 46), (1, 0, 0), 6, 8)), side),
              ("螺桿軸承", "止推軸承", 1, cut(cyl((50, 0, 0), (1, 0, 0), 13, 8), cyl((49, 0, 0), (1, 0, 0), 6, 10)), side),
              ("極限開關", "收合／伸出各一", 2, compound(box(66, 78, -4, 4, 9, 15), box(150, 162, -4, 4, 9, 15)), (0, -70, 20))]
    return named([(body, "alucast"), (motor, "anoblack"), (rod, "stainless")], [("本體", "齒輪箱、外管與後叉頭", 1, (0, 0, 0)), ("直流馬達", "24 V", 1, (0, 0, 46)), ("推桿內管", "不鏽鋼 Ø16，前叉頭", 1, (90, 0, 0))], inside), math.degrees(math.atan2(33, 255))


def build_lift(A):
    L = "lift"
    for i, xs in enumerate(LIFT_XS):
        end = arm_end(xs)
        crank = cut(fuse(bar_xz((xs, LIFT_Z), end, 24, 246, 252), bar_xz((xs, LIFT_Z), (xs, LIFT_Z + 42), 24, 246, 252)), cyl_y(xs, LIFT_Z, 8, 240, 260), cyl_y(end[0], end[1], 5, 240, 260))
        pin = fuse(cyl_y(xs, LIFT_Z, 8, 246, 334 if i == 0 else 306), cyl_y(xs, LIFT_Z, 12, 242, 246))
        link = cut(bar_xz(end, (end[0], PIN_Z), 18, 255, 259), cyl_y(end[0], end[1], 5, 250, 262), cyl_y(end[0], PIN_Z, 5, 250, 262))
        lp = compound(cyl_y(end[0], end[1], 5, 246, 259), cyl_y(end[0], PIN_Z, 5, 249, 259))
        A.comp("升降擺臂", L, [(crank, "blackox")], f"crank_{i}", mirror=True, mass=0.5, spec=f"SS400 t6，臂長 {ARM_R}，同步臂 42", dims={"臂長": ARM_R, "板厚": 6, "支點孔": 16})
        A.comp("擺臂支點銷", L, [(pin, "zinc")], f"lpin_{i}", mirror=True, mass=0.18, spec="S45C Ø16，穿過縱樑", dims={"直徑": 16})
        A.comp("吊桿", L, [(link, "zinc"), (lp, "stainless")], f"link_{i}", mirror=True, mass=0.12, rides=True, spec=f"SS400 t5，孔距 {LINK_L}，Ø10 銷 ×2", dims={"孔距": LINK_L, "板厚": 5})
    tie = fuse(cyl_x(240.5, LIFT_Z + 42, 5, LIFT_XS[1], LIFT_XS[0]), *[cbox(x, 240.5, LIFT_Z + 42, 22, 10, 16) for x in LIFT_XS])
    A.comp("同步拉桿", L, [(tie, "brass")], "tie", mirror=True, mass=0.35, spec="M10 牙桿 + 魚眼接頭 ×2，鍍黃鋅", dims={"長": LIFT_XS[0] - LIFT_XS[1], "螺紋": "M10"})
    lever = cut(bar_xz((LIFT_XS[0], LIFT_Z), (255, 324), 24, 325, 331), cyl_y(LIFT_XS[0], LIFT_Z, 8, 320, 336))
    A.comp("推桿搖臂", L, [(lever, "blackox")], "lever", mirror=True, mass=0.25, spec="SS400 t6，孔距 75", dims={"孔距": 75, "板厚": 6})
    mount = cut(box(-18, 6, 300, 330, 252, 303), box(-19, 7, 309, 321, 273, 304))
    A.comp("推桿座", L, [(mount, "red")], "amount", mirror=True, mass=0.2, spec="SS400 t9 U 形座，焊於縱樑外側", dims={"槽寬": 12})
    pieces, pitch = actuator_pieces()
    A.comp("電動推桿", L, pieces, "act", at=dict(pos=(0, 315, 291), ry=-pitch), mirror=True, mass=1.4, src="採購",
           spec="24 V 電動推桿，行程 100，推力 1500 N，IP65", dims={"行程": 100, "收合長": 257, "推力": "1500 N"})
    for s, m in (("l", 1), ("r", -1)):
        A.port(f"act_{s}", (60, m * 315, 345))
