#!/usr/bin/env python3
"""TANK600 履帶式遙控割草機 — 參數化參考模型 (CadQuery)

座標：X = 前進方向 (前 +)、Y = 左 (+)、Z = 上；單位 mm；原點 = 地面、機體中心。

尺寸來源
  [規格] 規格書給定：全長 920、全寬 980、全高 420、割草寬度 540、割草高度 30~150。
  [推定] 其餘尺寸皆由產品照片比例推估，不是原廠圖面尺寸。

執行：python3 tank600/cad/tank600.py   ->  tank600/out/ 下的 STEP / GLB / parts.json
"""
import json
import math
import struct
from pathlib import Path

import cadquery as cq
from cadquery import Vector as V

OUT = Path(__file__).resolve().parent.parent / "out"

# ------------------------------------------------------------------ 規格書給定
L_TOTAL, W_TOTAL, H_TOTAL = 920, 980, 420
CUT_W = 540
CUT_H_MIN, CUT_H_MAX = 30, 150
CUT_H = 80  # 模型所畫的割草高度狀態

# ------------------------------------------------------------------ 照片推定
X_REAR, X_FRONT = -L_TOTAL / 2, L_TOTAL / 2          # -460 .. +460
Y_OUT = W_TOTAL / 2                                   # 490
BELT_W = 135                                          # 履帶寬
BELT_Y1 = Y_OUT - 10                                  # 履帶外緣 (外側板+螺栓在其外)
BELT_Y0 = BELT_Y1 - BELT_W
BELT_T, LUG_H = 10, 10
TR_XR, TR_ZR, TR_RR = -290, 150, 130                  # 後驅動輪 中心/半徑
TR_XF, TR_ZF, TR_RF = 240, 85, 65                     # 前惰輪
FRAME_Y = 300                                         # 車架半寬
RAIL_Z0, RAIL_Z1 = 230, 260
ENG_X = 55                                            # 引擎/刀軸中心
DECK_Z0 = CUT_H - 15
DECK_Z1 = DECK_Z0 + 85
LIFT_Z = 245                                          # 升降軸高度（穿過縱樑）
LIFT_XS = (285, -82)                                  # 前 / 後升降軸位置
ARM_R, LINK_L = 100, 50                               # 升降臂長、吊桿長
PIN_Z = DECK_Z1 + 25                                  # 刀盤吊耳銷孔高度
BOX_X1 = -340                                         # 電控箱前緣
TOP_Z = 310                                           # 電控箱/上蓋頂面

LAYERS = [
    ("frame", "底盤車架", "CHASSIS FRAME"),
    ("track", "履帶行走組", "TRACK UNITS"),
    ("drive", "驅動馬達", "DRIVE MOTORS"),
    ("deck", "割草刀盤", "DECK & BLADE"),
    ("lift", "升降機構", "LIFT LINKAGE"),
    ("engine", "引擎", "ENGINE"),
    ("power", "電控箱", "CONTROL BOX"),
    ("cover", "上蓋與操作件", "HOOD & CONTROLS"),
    ("front", "前保險桿", "FRONT BUMPER"),
]

# 質量分配（假設值；合計 = 規格書機重 130 kg）。同一項內依零件體積分配，用來估計重心。
MASS_KG = 130
MASS_BUDGET = {  # (組裝層, BOM 名稱或 None=該層其餘零件) -> kg
    ("frame", None): 17,
    ("track", "橡膠履帶"): 13, ("track", "驅動輪"): 6, ("track", "履帶側板"): 9, ("track", None): 8,
    ("drive", None): 12,
    ("deck", "刀盤外殼"): 11, ("deck", None): 4,
    ("lift", None): 8,
    ("engine", None): 17,
    ("power", "電控箱箱體"): 3.5, ("power", "12V 電池（串聯 24V）"): 11, ("power", None): 1.5,
    ("cover", None): 5,
    ("front", None): 4,
}

# 材質鍵 -> (R, G, B)
COLORS = {
    "red": (0.76, 0.06, 0.09),
    "rubber": (0.07, 0.07, 0.08),
    "blacksteel": (0.10, 0.10, 0.11),
    "plastic": (0.13, 0.13, 0.14),
    "castiron": (0.22, 0.23, 0.24),
    "zinc": (0.74, 0.75, 0.77),
    "steel": (0.55, 0.57, 0.60),
    "brass": (0.80, 0.62, 0.24),
    "yellow": (0.96, 0.76, 0.08),
    "amber": (1.00, 0.58, 0.05),
    "green": (0.12, 0.66, 0.30),
    "estop": (0.90, 0.08, 0.08),
    "blue": (0.15, 0.40, 0.85),
}

PARTS = []


# ------------------------------------------------------------------ 幾何小工具
def box(x0, x1, y0, y1, z0, z1):
    return cq.Workplane("XY").box(x1 - x0, y1 - y0, z1 - z0, centered=False).translate((x0, y0, z0)).val()


def rbox(x0, x1, y0, y1, z0, z1, r, sel="|Z"):
    w = cq.Workplane("XY").box(x1 - x0, y1 - y0, z1 - z0, centered=False).translate((x0, y0, z0))
    return w.edges(sel).fillet(r).val()


def cyl(p, d, r, h):
    return cq.Solid.makeCylinder(r, h, V(*p), V(*d))


def cyl_x(y, z, r, x0, x1):
    return cyl((x0, y, z), (1, 0, 0), r, x1 - x0)


def cyl_y(x, z, r, y0, y1):
    return cyl((x, y0, z), (0, 1, 0), r, y1 - y0)


def cyl_z(x, y, r, z0, z1):
    return cyl((x, y, z0), (0, 0, 1), r, z1 - z0)


def prof_xz(wp, y0, y1):
    """XZ 平面上的封閉輪廓 (Workplane('XZ') 法向為 -Y)，擠出到 y0..y1。"""
    return wp.extrude(y1 - y0).translate((0, y1, 0)).val()


def poly_xz(pts, y0, y1):
    return prof_xz(cq.Workplane("XZ").polyline(pts).close(), y0, y1)


def bar_xz(p, q, w, y0, y1):
    """XZ 平面上 p→q 的扁鐵（寬 w，兩端各多出半寬），厚度 y0..y1。"""
    dx, dz = q[0] - p[0], q[1] - p[1]
    ln = math.hypot(dx, dz)
    ex, ez, nx, nz = dx / ln * w / 2, dz / ln * w / 2, -dz / ln * w / 2, dx / ln * w / 2
    return poly_xz([(p[0] - ex + nx, p[1] - ez + nz), (q[0] + ex + nx, q[1] + ez + nz),
                    (q[0] + ex - nx, q[1] + ez - nz), (p[0] - ex - nx, p[1] - ez - nz)], y0, y1)


def arm_end(xs):
    """升降臂末端（吊桿上銷）在模型狀態 (CUT_H) 的位置：吊桿垂直掛在刀盤吊耳上。"""
    ze = PIN_Z + LINK_L
    return xs - math.sqrt(ARM_R ** 2 - (ze - LIFT_Z) ** 2), ze


def fuse(*shapes):
    s = shapes[0]
    for o in shapes[1:]:
        s = s.fuse(o)
    return s.clean()


def compound(*shapes):
    return cq.Compound.makeCompound(list(shapes))


def mirror_y(shape):
    return shape.mirror("XZ")


def add(shape, pid, zh, layer, mat, bom, ex=(0, 0, 0), note="", variant="std", qty=1):
    """qty：此零件在 BOM 中算幾件；同一組件的附屬零件給 0。"""
    PARTS.append(dict(id=pid, zh=zh, layer=layer, mat=mat, bom=bom, ex=list(ex), note=note,
                      variant=variant, qty=qty, shape=shape))


def add_lr(shape, pid, zh, layer, mat, bom, ex=(0, 0, 0), **kw):
    """左側零件 + 鏡射出右側。"""
    add(shape, pid + "_l", zh, layer, mat, bom, ex, **kw)
    add(mirror_y(shape), pid + "_r", zh, layer, mat, bom, (ex[0], -ex[1], ex[2]), **kw)


# ------------------------------------------------------------------ 1. 底盤車架
def build_frame():
    L, E = "frame", (0, 0, 300)
    rail = box(-340, 335, 260, 300, RAIL_Z0, RAIL_Z1).cut(box(-341, 336, 263, 297, RAIL_Z0 + 3, RAIL_Z1 - 3))
    for xs in LIFT_XS:
        rail = rail.cut(cyl_y(xs, LIFT_Z, 10, 250, 310))
    add_lr(rail, "rail", "縱樑 40×30 方管", L, "red", "縱樑", E)
    for i, (x0, zh) in enumerate([(-340, "後橫樑"), (-240, "中橫樑"), (305, "前橫樑")]):
        add(box(x0, x0 + 30, -260, 260, RAIL_Z0, RAIL_Z1), f"cross_{i}", zh + " 30×30", L, "red", "橫樑", E)
    tube = cyl_y(320, 332, 17, -FRAME_Y, FRAME_Y)
    add_lr(box(305, 335, 270, 300, RAIL_Z1, 326).cut(tube), "upright", "前立柱（頂部鞍形）", L, "red", "前立柱", E)
    add(tube, "top_tube", "前上橫管 Ø34", L, "red", "前上橫管", E)
    for i, x0 in enumerate([-240, -20, 200]):
        add_lr(box(x0, x0 + 40, 300, 340, 80, RAIL_Z1), f"hanger_{i}", "履帶架吊板", L, "red", "履帶架吊板", E)


# ------------------------------------------------------------------ 2. 履帶行走組
def hull(r1, r2):
    """後輪 (半徑 r1) 與前輪 (半徑 r2) 的外切包絡線。"""
    dx, dz = TR_XF - TR_XR, TR_ZF - TR_ZR
    d, th = math.hypot(dx, dz), math.atan2(dz, dx)
    ph = math.acos((r1 - r2) / d)
    a_top, a_bot = th + ph, th - ph

    def pt(cx, cz, r, a):
        return (cx + r * math.cos(a), cz + r * math.sin(a))

    a_mid = (a_top + a_bot) / 2
    return dict(
        a_top=a_top, a_bot=a_bot, run=math.sqrt(d * d - (r1 - r2) ** 2),
        r_bot=pt(TR_XR, TR_ZR, r1, a_bot), f_bot=pt(TR_XF, TR_ZF, r2, a_bot),
        f_top=pt(TR_XF, TR_ZF, r2, a_top), r_top=pt(TR_XR, TR_ZR, r1, a_top),
        f_mid=pt(TR_XF, TR_ZF, r2, a_mid), r_mid=pt(TR_XR, TR_ZR, r1, a_mid + math.pi),
    )


def hull_wp(r1, r2):
    h = hull(r1, r2)
    return (cq.Workplane("XZ").moveTo(*h["r_bot"]).lineTo(*h["f_bot"]).threePointArc(h["f_mid"], h["f_top"])
            .lineTo(*h["r_top"]).threePointArc(h["r_mid"], h["r_bot"]).close())


def belt_path(r1, r2):
    """沿履帶外表面的 (弧長 -> x, z, 外法線角)。"""
    h = hull(r1, r2)
    arc_f = r2 * (h["a_top"] - h["a_bot"])
    arc_r = r1 * (2 * math.pi - (h["a_top"] - h["a_bot"]))
    total = 2 * h["run"] + arc_f + arc_r

    def at(s):
        s %= total
        if s < h["run"]:
            k = s / h["run"]
            return (h["r_bot"][0] + k * (h["f_bot"][0] - h["r_bot"][0]),
                    h["r_bot"][1] + k * (h["f_bot"][1] - h["r_bot"][1]), h["a_bot"])
        s -= h["run"]
        if s < arc_f:
            a = h["a_bot"] + s / r2
            return (TR_XF + r2 * math.cos(a), TR_ZF + r2 * math.sin(a), a)
        s -= arc_f
        if s < h["run"]:
            k = s / h["run"]
            return (h["f_top"][0] + k * (h["r_top"][0] - h["f_top"][0]),
                    h["f_top"][1] + k * (h["r_top"][1] - h["f_top"][1]), h["a_top"])
        s -= h["run"]
        a = h["a_top"] + s / r1
        return (TR_XR + r1 * math.cos(a), TR_ZR + r1 * math.sin(a), a)

    return total, at


def build_tracks():
    L = "track"
    ro1, ro2 = TR_RR + BELT_T, TR_RF + BELT_T
    yc = (BELT_Y0 + BELT_Y1) / 2
    base = prof_xz(hull_wp(ro1, ro2), BELT_Y0, BELT_Y1).cut(prof_xz(hull_wp(TR_RR, TR_RF), BELT_Y0 - 1, BELT_Y1 + 1))
    total, at = belt_path(ro1, ro2)
    n = round(total / 40)
    lugs = []
    for i in range(n):
        x, z, a = at(i * total / n)
        lug = (cq.Workplane("XY").box(LUG_H, BELT_W - 10, 14).rotate((0, 0, 0), (0, -1, 0), math.degrees(a))
               .translate((x + math.cos(a) * LUG_H / 2, yc, z + math.sin(a) * LUG_H / 2)).val())
        lugs.append(lug)
    add_lr(compound(base, *lugs), "belt", f"橡膠履帶 寬{BELT_W}", L, "rubber", "橡膠履帶", (0, 480, 0),
           note=f"節距≈{total / n:.0f}，{n} 齒")

    wy0, wy1 = yc - 55, yc + 55
    drive = cyl_y(TR_XR, TR_ZR, TR_RR, wy0, wy1).cut(cyl_y(TR_XR, TR_ZR, 100, wy1 - 12, wy1 + 1)) \
        .cut(cyl_y(TR_XR, TR_ZR, 100, wy0 - 1, wy0 + 12)).fuse(cyl_y(TR_XR, TR_ZR, 35, wy0, wy1)).cut(cyl_y(TR_XR, TR_ZR, 10, wy0 - 1, wy1 + 1)).clean()
    add_lr(drive, "drive_wheel", f"驅動輪 Ø{2 * TR_RR}", L, "plastic", "驅動輪", (0, 480, 0))
    idler = cyl_y(TR_XF, TR_ZF, TR_RF, wy0, wy1).cut(cyl_y(TR_XF, TR_ZF, 45, wy1 - 10, wy1 + 1)) \
        .cut(cyl_y(TR_XF, TR_ZF, 45, wy0 - 1, wy0 + 10)).fuse(cyl_y(TR_XF, TR_ZF, 22, wy0, wy1)).cut(cyl_y(TR_XF, TR_ZF, 10, wy0 - 1, wy1 + 1)).clean()
    add_lr(idler, "idler", f"前惰輪 Ø{2 * TR_RF}", L, "plastic", "前惰輪", (0, 480, 0))
    for i, x in enumerate([-110, 80]):
        add_lr(cyl_y(x, 50, 30, yc - 50, yc + 50).cut(cyl_y(x, 50, 10, yc - 51, yc + 51)), f"roller_{i}", "承重輪 Ø60", L, "plastic", "承重輪", (0, 480, 0))

    plate_pts = [(-345, 110), (-345, 190), (-320, 215), (-255, 215), (-110, 140), (250, 130), (280, 100),
                 (280, 60), (260, 40), (-310, 40), (-345, 75)]
    slots = [rbox(x - 55, x + 55, 300, 520, 76, 94, 8.5, "|Y") for x in (-30, 150)]
    axles = [(TR_XR, TR_ZR), (TR_XF, TR_ZF), (-110, 50), (80, 50)]
    for side, y0, exy in (("in", BELT_Y0 - 5, 330), ("out", BELT_Y1, 600)):
        p = poly_xz(plate_pts, y0, y0 + 5)
        for s in slots:
            p = p.cut(s)
        for x, z in axles:
            p = p.cut(cyl_y(x, z, 10, y0 - 1, y0 + 6))
        add_lr(p, f"plate_{side}", "履帶側板 t5" + ("（內）" if side == "in" else "（外）"), L, "red", "履帶側板", (0, exy, 0))
    for i, (x, z) in enumerate(axles):
        add_lr(cyl_y(x, z, 10, BELT_Y0 - 5, BELT_Y1 + 5), f"axle_{i}", "輪軸 Ø20", L, "steel", "輪軸", (0, 480, 0))
        add_lr(cyl_y(x, z, 13, BELT_Y1 + 5, Y_OUT), f"axle_bolt_{i}", "輪軸螺栓", L, "zinc", "輪軸螺栓", (0, 670, 0))


# ------------------------------------------------------------------ 3. 驅動馬達
def build_drive():
    m = fuse(cyl_y(TR_XR, TR_ZR, 45, 215, 335), cyl_y(TR_XR, TR_ZR, 38, 185, 215), cyl_y(TR_XR, TR_ZR, 12, 335, BELT_Y0 - 5))
    add_lr(m, "motor", "350W 無刷減速馬達", "drive", "zinc", "無刷減速馬達", (0, 170, 130), note="位置推定")


# ------------------------------------------------------------------ 4. 割草刀盤
def build_deck():
    L = "deck"
    deck = (cq.Workplane("XY").box(580, 580, DECK_Z1 - DECK_Z0, centered=(True, True, False))
            .translate((ENG_X, 0, DECK_Z0)).edges("|Z").fillet(70).faces("<Z").shell(-3).val())
    deck = deck.cut(cyl_z(ENG_X, 0, 20, DECK_Z1 - 10, DECK_Z1 + 1))
    add(deck, "deck", "刀盤外殼 580×580", L, "blacksteel", "刀盤外殼", (0, 0, 110))
    for i, xs in enumerate(LIFT_XS):
        x = arm_end(xs)[0]
        add_lr(box(x - 15, x + 15, 246, 252, DECK_Z1, DECK_Z1 + 40), f"deck_tab_{i}", "刀盤吊耳", L, "blacksteel", "刀盤吊耳", (0, 0, 110))
    add(box(245, 300, -60, 60, DECK_Z1, DECK_Z1 + 0.8), "deck_label", "警告標籤", L, "yellow", "警告標籤", (0, 0, 110))
    bz = CUT_H
    add(box(ENG_X - 25, ENG_X + 25, -210, 210, bz + 4, bz + 10), "blade_bar", "一字刀座", L, "steel", "一字刀座", (0, 0, 0))
    tip = box(ENG_X - 22, ENG_X + 22, 170, CUT_W / 2, bz, bz + 4)
    add_lr(tip, "blade_tip", "甩刀片", L, "steel", "甩刀片", (0, 0, 0), note=f"割草寬度 {CUT_W}")
    add(cyl_z(ENG_X, 0, 30, bz + 10, bz + 34), "blade_hub", "刀座轂", L, "blacksteel", "刀座轂", (0, 0, 40))
    add(cyl_z(ENG_X, 0, 11.1, bz + 34, DECK_Z1), "crankshaft", "引擎出力軸 Ø22.2（直結）", L, "steel", "出力軸", (0, 0, 70))


# ------------------------------------------------------------------ 5. 升降機構
def actuator(y):
    """24V 電動推桿：後支點 A(40,285) -> 前支點 B(300,318)。"""
    ax, az, bx, bz = 40, 285, 300, 318
    ln, pitch = math.hypot(bx - ax, bz - az), math.degrees(math.atan2(bz - az, bx - ax))

    def place(s):
        return s.rotate(V(0, 0, 0), V(0, -1, 0), pitch).translate(V(ax, y, az))

    body = fuse(box(10, 58, -24, 24, -24, 24), cyl((58, 0, 0), (1, 0, 0), 18, 120), box(-8, 10, -6, 6, -12, 12))
    motor = cyl((14, 0, 48), (1, 0, 0), 23, 100)
    rod = fuse(cyl((178, 0, 0), (1, 0, 0), 9, ln - 178 - 8), cyl((ln, -7, 0), (0, 1, 0), 12, 16.5))  # 桿端眼，貼著搖臂內側
    return place(body), place(motor), place(rod)


def build_lift():
    L, E = "lift", (0, 0, 400)
    for i, (xs, zh) in enumerate(zip(LIFT_XS, ("前升降軸", "後升降軸"))):
        bore = cyl_y(xs, LIFT_Z, 10, 200, 340)
        end = arm_end(xs)
        add(cyl_y(xs, LIFT_Z, 10, -332, 332), f"lift_shaft_{i}", zh + " Ø20", L, "blacksteel", "升降軸", E)
        add_lr(bar_xz((xs, LIFT_Z), end, 24, 246, 252).cut(bore), f"lift_arm_{i}", f"升降臂 R{ARM_R}", L, "blacksteel", "升降臂", E)
        add_lr(bar_xz((xs, LIFT_Z), (xs, 285), 24, 236, 242).cut(bore), f"sync_arm_{i}", "同步臂", L, "blacksteel", "同步臂", E)
        add_lr(bar_xz(end, (end[0], PIN_Z), 18, 252, 257), f"link_{i}", f"吊桿 L{LINK_L}", L, "zinc", "吊桿", (0, 0, 330))
    add_lr(cyl_x(231, 285, 5, LIFT_XS[1], LIFT_XS[0]), "tie_rod", "同步拉桿 M10（黃銅色）", L, "brass", "同步拉桿", (0, 0, 450))
    lever = bar_xz((LIFT_XS[0], LIFT_Z), (300, 318), 24, 325, 331).cut(cyl_y(LIFT_XS[0], LIFT_Z, 10, 300, 340))
    add_lr(lever, "act_lever", "推桿搖臂", L, "blacksteel", "推桿搖臂", E)
    add_lr(box(22, 46, 300, 330, RAIL_Z1 - 20, 300).cut(box(21, 47, 309, 321, 268, 301)), "act_mount", "推桿座", L, "red", "推桿座", E)
    for side, y in (("l", 315), ("r", -315)):
        body, motor, rod = actuator(y)
        ey = 110 if y > 0 else -110
        add(body, f"act_body_{side}", "電動推桿 本體", L, "zinc", "電動推桿 24V", (0, ey, 450), note="割草高度調整")
        add(motor, f"act_motor_{side}", "電動推桿 馬達", L, "zinc", "電動推桿 24V", (0, ey, 500), qty=0)
        add(rod, f"act_rod_{side}", "電動推桿 伸縮桿", L, "steel", "電動推桿 24V", (40, ey, 450), qty=0)


# ------------------------------------------------------------------ 6. 引擎 (LONCIN 7.5HP 垂直軸)
def build_engine():
    L, z0 = "engine", DECK_Z1
    crank = fuse(cyl_z(ENG_X, 0, 105, z0, z0 + 14), cyl_z(ENG_X, 0, 95, z0 + 14, z0 + 100))
    add(crank, "crankcase", "曲軸箱", L, "castiron", "引擎本體 LONCIN 7.5HP", (0, 0, 800))
    barrel = box(ENG_X + 80, ENG_X + 160, -50, 50, z0 + 22, z0 + 92)
    fins = [box(ENG_X + 86 + 14 * i, ENG_X + 92 + 14 * i, -58, 58, z0 + 16, z0 + 98) for i in range(5)]
    add(fuse(barrel, *fins).cut(crank), "cylinder", "汽缸（散熱片）", L, "castiron", "引擎本體 LONCIN 7.5HP", (60, 0, 800), qty=0)
    add(rbox(ENG_X + 160, ENG_X + 180, -55, 55, z0 + 18, z0 + 98, 6, "|X"), "cyl_head", "汽缸頭", L, "castiron", "引擎本體 LONCIN 7.5HP", (110, 0, 800), qty=0)
    add(cyl_z(0, 118, 26, z0 + 14, z0 + 96), "starter", "電啟動馬達", L, "castiron", "電啟動馬達", (0, 70, 800))
    add(rbox(ENG_X + 88, ENG_X + 180, -150, -62, z0 + 30, z0 + 98, 8, "|Y"), "muffler", "消音器護罩", L, "zinc", "消音器", (70, -90, 800))

    sz0 = z0 + 100
    shroud = (cq.Workplane("XY").box(290, 250, 100, centered=False).translate((ENG_X - 120, -125, sz0))
              .edges("|Z").fillet(45).faces(">Z").edges().fillet(22).val())
    add(shroud, "shroud", "導風罩", L, "plastic", "導風罩", (0, 0, 940))
    recoil = cq.Workplane("XY").circle(92).extrude(H_TOTAL - 3 - (sz0 + 100)).translate((ENG_X, 0, sz0 + 100)) \
        .faces(">Z").edges().fillet(12).val()
    add(recoil, "recoil", "手拉啟動器", L, "plastic", "手拉啟動器", (0, 0, 1040))
    add(cyl_z(ENG_X, 0, 28, H_TOTAL - 3, H_TOTAL), "logo", "啟動器飾蓋", L, "estop", "啟動器飾蓋", (0, 0, 1090))
    add(fuse(cyl_y(-78, sz0 + 80, 8, -35, 35), cyl_x(0, sz0 + 80, 5, -78, ENG_X - 120)), "pull_grip", "手拉把手", L, "plastic", "手拉把手", (-60, 0, 940))

    tank = (cq.Workplane("XY").box(170, 84, 90, centered=False).translate((5, 130, sz0 + 5))
            .edges("|Z").fillet(22).faces(">Z").edges().fillet(14).val())
    add(tank, "fuel_tank", "汽油箱 1.4L", L, "plastic", "汽油箱 1.4L", (0, 150, 880))
    add(cyl_z(42, 172, 24, sz0 + 95, sz0 + 111), "fuel_cap", "油箱蓋", L, "plastic", "油箱蓋", (0, 150, 930))
    add(rbox(5, 125, -215, -128, sz0 - 15, sz0 + 80, 12, "|X"), "air_filter", "空氣濾清器", L, "plastic", "空氣濾清器", (0, -150, 880))


# ------------------------------------------------------------------ 7. 電控箱
BOX_PROFILE = [(BOX_X1, 110), (-425, 110), (X_REAR, 150), (X_REAR, 200), (-395, TOP_Z), (BOX_X1, TOP_Z)]


def on_panel(y, r, h, off=0.0):
    """在後斜面板上、沿面法線長出的圓柱。"""
    (x0, zb), (x1, zt) = BOX_PROFILE[3], BOX_PROFILE[4]
    ln = math.hypot(x1 - x0, zt - zb)
    n = (-(zt - zb) / ln, 0, (x1 - x0) / ln)
    c = ((x0 + x1) / 2 + n[0] * off, y, (zb + zt) / 2 + n[2] * off)
    return cyl(c, n, r, h), n


def build_power():
    L, E = "power", (-470, 0, 300)
    shell = cq.Workplane("XZ").polyline(BOX_PROFILE).close().extrude(2 * FRAME_Y).translate((0, FRAME_Y, 0)).shell(-3).val()
    add(shell, "ebox", "電控箱箱體（鈑金 t3）", L, "red", "電控箱箱體", E)
    EI = (-235, 0, 300)
    for i, y0 in enumerate([60, -211]):
        add(box(-443, -345, y0, y0 + 151, 115, 212.5), f"battery_{i}", "12V 電池", L, "plastic", "12V 電池（串聯 24V）", EI, note="位置推定")
        for j, dy in enumerate([14, 137]):
            add(box(-398, -390, y0 + dy - 3.2, y0 + dy + 3.2, 212.5, 219), f"battery_{i}_post_{j}", "電池樁頭", L, "brass", "12V 電池（串聯 24V）", EI, qty=0)
    add(box(-415, -345, -50, 50, 115, 175), "controller", "遙控接收/馬達控制器", L, "zinc", "控制器", EI, note="位置推定")

    n = on_panel(0, 1, 1)[1]
    EP = (E[0] + n[0] * 90, 0, E[2] + n[2] * 90)
    add(fuse(on_panel(-20, 17, 3)[0], on_panel(-20, 13, 11)[0]), "btn_start", "啟動按鈕（綠）", L, "green", "啟動按鈕", EP)
    add(on_panel(-88, 16, 6)[0], "volt_meter", "電壓錶", L, "blue", "電壓錶", EP)
    add(on_panel(-157, 30, 3)[0], "estop_base", "急停標示環", L, "yellow", "急停開關", EP, qty=0)
    add(fuse(on_panel(-157, 12, 14, 3)[0], on_panel(-157, 20, 12, 14)[0]), "estop", "急停開關", L, "estop", "急停開關", EP)
    add(fuse(on_panel(-225, 14.5, 10)[0], on_panel(-225, 5, 8, 10)[0]), "key_switch", "鑰匙開關", L, "plastic", "鑰匙開關", EP)
    EU = (E[0], 0, E[2] + 90)
    add(box(-392, -348, 20, 185, TOP_Z, TOP_Z + 0.8), "box_label", "警告標籤", L, "yellow", "警告標籤", EU)
    add(cyl_z(-368, 245, 26, TOP_Z, TOP_Z + 12), "beacon_base", "警示燈座", L, "plastic", "警示燈", EU)
    dome = cq.Workplane("XY").circle(22).extrude(44).translate((-368, 245, TOP_Z + 12)).faces(">Z").edges().fillet(10).val()
    add(dome, "beacon", "警示燈罩（琥珀）", L, "amber", "警示燈", (EU[0], 0, EU[2] + 50), qty=0)


# ------------------------------------------------------------------ 8. 上蓋與操作件
def build_cover():
    L = "cover"
    plate = box(BOX_X1, 0, -FRAME_Y, FRAME_Y, TOP_Z, TOP_Z + 3)
    plate = cq.Workplane("XY").add(plate).edges(cq.selectors.BoxSelector((-10, -310, 300), (10, 310, 320))).edges("|Z").fillet(45).val()
    cut = rbox(-115, 60, -185, 185, TOP_Z - 5, TOP_Z + 8, 40)
    hood = plate.cut(cut)
    for s in (1, -1):
        y0, y1 = (FRAME_Y - 3, FRAME_Y) if s > 0 else (-FRAME_Y, -FRAME_Y + 3)
        hood = hood.fuse(box(BOX_X1, -120, y0, y1, RAIL_Z1 + 2, TOP_Z))
    add(hood.clean(), "hood", "上蓋板（U 形缺口）", L, "red", "上蓋板", (0, 0, 680))
    for i, (x, y) in enumerate([(-315, 272), (-315, -272)]):
        knob = fuse(cyl_z(x, y, 17, TOP_Z + 3, TOP_Z + 15), cyl_z(x, y, 9, TOP_Z + 15, TOP_Z + 21))
        add(knob, f"knob_{i}", "星形旋鈕", L, "plastic", "星形旋鈕", (0, 0, 760))
    for i, (x, y) in enumerate([(-30, 272), (-30, -272), (-150, 240), (-150, -240)]):
        add(cyl_z(x, y, 9, TOP_Z + 3, TOP_Z + 9), f"hood_bolt_{i}", "上蓋螺栓 M8", L, "zinc", "上蓋螺栓 M8", (0, 0, 760))
    rod = cyl((-325, 306, 215), (-0.45, 0.25, 0.86), 5, 130)
    grip = cyl((-325 - 0.45 * 125, 306 + 0.25 * 125, 215 + 0.86 * 125), (-0.45, 0.25, 0.86), 13, 45).cut(rod)
    add_lr(rod, "lever_rod", "離合桿", L, "steel", "離合桿（手推釋放）", (-150, 150, 300), note="功能推定")
    add_lr(grip, "lever_grip", "離合桿握把", L, "plastic", "離合桿（手推釋放）", (-150, 150, 300), qty=0)


# ------------------------------------------------------------------ 9. 前端：保險桿 (標準) / 推雪鏟 (選配)
def build_front():
    L = "front"
    z0, z1 = 225, 265
    bar = box(X_FRONT - 20, X_FRONT, -270, 270, z0, z1)
    for s in (1, -1):
        end = cq.Workplane("XY").box(20, 85, z1 - z0, centered=(False, False, False)).translate((-20, 0, z0)) \
            .rotate((0, 0, 0), (0, 0, 1), 45).translate((X_FRONT, 270, 0)).val()
        bar = bar.fuse(end if s > 0 else mirror_y(end))
    add(bar.clean(), "bumper", "前保險桿", L, "blacksteel", "前保險桿", (230, 0, 300))
    add_lr(box(335, X_FRONT - 20, 180, 210, 235, 255), "bumper_arm", "保險桿支臂", L, "blacksteel", "保險桿支臂", (150, 0, 300))

    # 選配：推雪鏟 (照片 2~5)。安裝時取代保險桿。
    blade = prof_xz(cq.Workplane("XZ").moveTo(505, 15).threePointArc((470, 112), (500, 215)).lineTo(494, 216)
                    .threePointArc((464, 112), (499, 13)).close(), -475, 475)
    add(blade, "plow_blade", "推雪鏟板 950 寬", L, "blacksteel", "推雪鏟板（選配）", (300, 0, 0), variant="plow")
    arm = fuse(box(335, 363, 185, 210, 235, 255), box(348, 363, 185, 210, 110, 255), box(348, 480, 185, 210, 110, 140),
               box(440, 480, 185, 210, 60, 180)).cut(blade.fuse(box(470, 520, 180, 215, 0, 230).cut(blade)))
    add_lr(arm, "plow_arm", "推雪鏟支臂", L, "blacksteel", "推雪鏟支臂（選配）", (180, 0, 0), variant="plow")


# ------------------------------------------------------------------ 組裝與輸出
def bbox_of(parts):
    bb = None
    for p in parts:
        b = p["shape"].BoundingBox()
        bb = b if bb is None else bb.add(b)
    return bb


def build():
    PARTS.clear()
    build_frame(); build_tracks(); build_drive(); build_deck(); build_lift()
    build_engine(); build_power(); build_cover(); build_front()
    return PARTS


def mass_model(std):
    """依 MASS_BUDGET 把 130 kg 分到每個零件，回傳 (各零件質量, 重心 mm, 隨刀盤升降的質量比例)。"""
    assert abs(sum(MASS_BUDGET.values()) - MASS_KG) < 1e-6, sum(MASS_BUDGET.values())
    named = {k for k in MASS_BUDGET if k[1]}
    mass = {}
    for (layer, bom), kg in MASS_BUDGET.items():
        group = [p for p in std if p["layer"] == layer and (p["bom"] == bom if bom else (layer, p["bom"]) not in named)]
        vol = sum(p["shape"].Volume() for p in group)
        for p in group:
            mass[p["id"]] = kg * p["shape"].Volume() / vol
    assert len(mass) == len(std)
    cg = [sum(mass[p["id"]] * getattr(p["shape"].Center(), ax) for p in std) / MASS_KG for ax in "xyz"]
    ride = sum(mass[p["id"]] for p in std if p["layer"] in ("deck", "engine")) / MASS_KG
    return mass, cg, ride


def sim_params(std):
    """賽道準靜態模擬用的參數：重心、履帶側視外形、會先碰地的車腹輪廓（單位 mm）。"""
    _, cg, ride = mass_model(std)
    lug = BELT_T + LUG_H
    return dict(
        mass_kg=MASS_KG, cg=[round(v, 1) for v in cg], cg_ride_frac=round(ride, 3),
        mass_budget=[dict(layer=k[0], item=k[1] or "其餘", kg=v) for k, v in MASS_BUDGET.items()],
        track=dict(rear=[TR_XR, TR_ZR, TR_RR + lug], front=[TR_XF, TR_ZF, TR_RF + lug],
                   y=(BELT_Y0 + BELT_Y1) / 2, width=BELT_W),
        # 車腹輪廓：側視折線 [x, z]，y = 取樣的橫向位置；rides = 隨割草高度升降
        belly=[
            dict(name="刀盤", pts=[[ENG_X - 290, DECK_Z0], [ENG_X + 290, DECK_Z0]], y=250, rides=True),
            dict(name="電控箱", pts=[[X_REAR, 150], [-425, 110], [BOX_X1, 110]], y=250, rides=False),
            dict(name="驅動馬達", pts=[[TR_XR - 45, TR_ZR - 45], [TR_XR + 45, TR_ZR - 45]], y=260, rides=False),
            dict(name="前保險桿", pts=[[X_FRONT - 20, 225], [X_FRONT, 225]], y=250, rides=False),
        ],
        grade_spec_deg=45, v_max=5 / 3.6,
    )


def assembly(parts, nested):
    assy = cq.Assembly(name="TANK600")
    groups = {}
    for p in parts:
        col = cq.Color(*COLORS[p["mat"]])
        if nested:
            order = [i for i, _, _ in LAYERS].index(p["layer"]) + 1
            key = f"L{order}_{p['layer']}"  # 層名加序號，避免與零件 id 撞名
            if key not in groups:
                groups[key] = cq.Assembly(name=key)
            groups[key].add(p["shape"], name=p["id"], color=col)
        else:
            assy.add(p["shape"], name=p["id"], color=col)
    for g in groups.values():
        assy.add(g, name=g.name)
    return assy


def glb_to_meters(path):
    """glTF 規範的長度單位是公尺；OCC 輸出的是 mm，在根節點補上 0.001 縮放。"""
    raw = path.read_bytes()
    jlen = struct.unpack("<I", raw[12:16])[0]
    doc = json.loads(raw[20:20 + jlen])
    doc["nodes"][doc["scenes"][0]["nodes"][0]]["scale"] = [0.001, 0.001, 0.001]
    js = json.dumps(doc, separators=(",", ":")).encode()
    js += b" " * (-len(js) % 4)
    rest = raw[20 + jlen:]
    path.write_bytes(struct.pack("<4sII", b"glTF", 2, 12 + 8 + len(js) + len(rest))
                     + struct.pack("<I4s", len(js), b"JSON") + js + rest)


def main():
    parts = build()
    OUT.mkdir(parents=True, exist_ok=True)
    std = [p for p in parts if p["variant"] == "std"]
    bb = bbox_of(std)
    dims = dict(L=bb.xlen, W=bb.ylen, H=bb.zlen)
    print(f"parts: {len(parts)} (std {len(std)})  bbox L×W×H = {bb.xlen:.1f} × {bb.ylen:.1f} × {bb.zlen:.1f}  zmin={bb.zmin:.2f}")
    # 規格書的外形尺寸必須成立，否則模型就不是這台機器。
    assert abs(bb.xlen - L_TOTAL) < 1 and abs(bb.ylen - W_TOTAL) < 1 and abs(bb.zlen - H_TOTAL) < 1, dims
    assert abs(bb.zmin) < 0.5, "履帶底面必須貼地"

    assembly(std, nested=True).export(str(OUT / "tank600.step"))
    assembly([p for p in parts if p["variant"] == "plow"], nested=False).export(str(OUT / "tank600_option_plow.step"))
    assembly(parts, nested=False).export(str(OUT / "tank600.glb"), tolerance=0.25, angularTolerance=0.25)
    glb_to_meters(OUT / "tank600.glb")

    manifest = dict(
        model="TANK600", units="mm", axes="X=front, Y=left, Z=up",
        spec=dict(L=L_TOTAL, W=W_TOTAL, H=H_TOTAL, cut_w=CUT_W, cut_h=[CUT_H_MIN, CUT_H_MAX], cut_h_model=CUT_H),
        layers=[dict(id=i, zh=zh, en=en) for i, zh, en in LAYERS],
        colors=COLORS,
        sim=sim_params(std),
        parts=[{k: v for k, v in p.items() if k != "shape"} | dict(
            bbox=[round(v, 1) for v in (lambda b: (b.xmin, b.ymin, b.zmin, b.xmax, b.ymax, b.zmax))(p["shape"].BoundingBox())])
            for p in parts],
    )
    (OUT / "parts.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=1))
    print("wrote", ", ".join(sorted(f.name for f in OUT.iterdir())))


if __name__ == "__main__":
    main()
