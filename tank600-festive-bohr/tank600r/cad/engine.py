"""DV360 垂直軸單缸氣冷直噴柴油引擎（概念設計，供 TANK600-R 柴油款）。

本地座標：原點 = 安裝面中心，曲軸 = +Z（向下穿過刀盤直結刀座），汽缸朝 +X，汽缸中心線高 ZC。
參數是依 5.5 kW 級小型氣冷柴油機的常見比例訂的設計值，不是某一顆市售引擎的實測尺寸。
"""
import math

import cadquery as cq
from cadquery import Vector as V

from geo import bar_xz, box, cbox, compound, cone, cut, cyl, cyl_x, cyl_y, cyl_z, fuse, hexprism, move, poly_xy, poly_xz, rbox, revolve_z, sphere, wire

# ------------------------------------------------------------------ 設計參數
BORE, STROKE = 82.0, 68.0
ROD = 115.0                      # 連桿中心距
COMP_H = 45.0                    # 活塞壓縮高（銷心到頂面）
ZC = 150.0                       # 汽缸中心線高
CR = 20.0                        # 壓縮比
RPM, P_KW = 3600, 5.5
N_FINS = 5
CRANK_R = STROKE / 2
X_DECK = CRANK_R + ROD + COMP_H + 1.0     # 汽缸體頂面（含 1 mm 餘隙）
X_HEAD = X_DECK + 60
X_COVER = X_HEAD + 36
DISP_CC = math.pi / 4 * BORE ** 2 * STROKE / 1000
BMEP_BAR = P_KW * 1000 / (DISP_CC * 1e-6 * RPM / 120) / 1e5
TORQUE = P_KW * 1000 / (RPM * 2 * math.pi / 60)
V_CLEAR = DISP_CC / (CR - 1)
PISTON_SPEED = 2 * STROKE / 1000 * RPM / 60

SPEC = {
    "型式": "單缸、四行程、氣冷、直噴、垂直軸",
    "缸徑 × 行程": f"Ø{BORE:.0f} × {STROKE:.0f} mm",
    "排氣量": f"{DISP_CC:.0f} cm³",
    "壓縮比": f"{CR:.0f} : 1（燃燒室容積 {V_CLEAR:.1f} cm³）",
    "額定出力": f"{P_KW} kW（{P_KW * 1.341:.1f} HP）／{RPM} rpm",
    "額定扭矩": f"{TORQUE:.1f} N·m",
    "平均有效壓力": f"{BMEP_BAR:.1f} bar",
    "活塞平均速度": f"{PISTON_SPEED:.1f} m/s",
    "連桿比": f"{ROD / CRANK_R:.2f}",
    "燃油系統": "柱塞式噴射泵 + 孔式噴油嘴，開啟壓力約 19.6 MPa",
    "潤滑": "飛濺 + 擺線泵強制潤滑，機油 1.1 L",
    "啟動": "12 V 啟動馬達 + 手拉備援",
    "充電": "飛輪發電線圈 12 V 15 A",
    "乾重": "約 36 kg（估）",
}


# ------------------------------------------------------------------ 外觀件
def long_block():
    """曲軸箱、汽缸體（散熱片）、汽缸頭、搖臂室蓋、導風罩、手拉啟動器。"""
    flange = cut(rbox(-140, 140, -125, 125, 0, 14, 18), *[cyl_z(x, y, 5.5, -1, 15) for x in (-118, 118) for y in (-100, 100)])
    case = fuse(flange, rbox(-105, 110, -105, 105, 10, 245, 26))
    case = cut(case, rbox(-93, 98, -93, 93, 22, 233, 18), cyl_x(0, ZC, 47, 90, 120), cyl_z(0, 0, 40.2, 5, 30), cyl_z(0, 0, 40.2, 225, 250))    # 曲軸室、缸套孔、主軸承孔
    case = fuse(case, cut(cyl_z(0, 0, 52, 10, 34), cyl_z(0, 0, 40.2, 5, 40)), cut(cyl_z(0, 0, 52, 221, 245), cyl_z(0, 0, 40.2, 215, 250)))        # 軸承座凸台
    ribs = [box(-105.5, -103, -80 + 40 * k, -76 + 40 * k, 30, 220) for k in range(5)]
    case = fuse(case, *ribs)
    # 汽缸體：鋁鑄，方形散熱片
    barrel = cut(fuse(cyl_x(0, ZC, 56, 110, X_DECK), rbox(110, 122, -70, 70, ZC - 70, ZC + 70, 10, "|X"),
                      *[rbox(128 + k * (X_DECK - 134) / (N_FINS - 1) - 2, 128 + k * (X_DECK - 134) / (N_FINS - 1) + 2, -86, 86, ZC - 86, ZC + 86, 14, "|X") for k in range(N_FINS)]),
                 cyl_x(0, ZC, 46, 100, X_DECK + 1))
    # 汽缸頭：進氣道朝上、排氣道朝 -Y、噴油器孔
    head = rbox(X_DECK, X_HEAD, -78, 78, ZC - 84, ZC + 84, 12, "|X")
    head = cut(head, cyl_x(0, ZC + 20, 15, X_DECK - 1, X_DECK + 9), cyl_x(0, ZC - 20, 13, X_DECK - 1, X_DECK + 9),
               cyl_z(X_DECK + 24, 0, 13, ZC + 20, ZC + 90), cyl_x(0, ZC + 20, 12, X_DECK + 8, X_DECK + 26),                 # 進氣道
               cyl_y(X_DECK + 24, ZC - 20, 12, -90, 0), cyl_x(0, ZC - 20, 11, X_DECK + 8, X_DECK + 26),                    # 排氣道
               cyl_x(0, ZC + 20, 3.6, X_DECK, X_HEAD + 1), cyl_x(0, ZC - 20, 3.6, X_DECK, X_HEAD + 1),                     # 汽門導管孔
               *[box(X_DECK + 12 + 11 * k, X_DECK + 16 + 11 * k, s * 60, s * 79, ZC - 85, ZC + 85) for k in range(4) for s in (-1, 1)])
    cover = cut(rbox(X_HEAD, X_COVER, -62, 62, ZC - 66, ZC + 66, 16, "|X"), rbox(X_HEAD - 1, X_COVER - 4, -56, 56, ZC - 60, ZC + 60, 12, "|X"))
    cbolts = compound(*[fuse(cyl_x(0, ZC + s * 48, 4, X_COVER, X_COVER + 3), move(hexprism(10, 5, "x"), X_COVER + 3, 0, ZC + s * 48)) for s in (-1, 1)])
    studs = compound(*[fuse(cyl_x(sy * 62, ZC + sz * 62, 5, 100, X_HEAD + 8), move(hexprism(14, 8, "x"), X_HEAD, sy * 62, ZC + sz * 62)) for sy in (-1, 1) for sz in (-1, 1)])
    tube = cut(cyl_x(62, ZC, 12, 105, X_DECK + 2), cyl_x(62, ZC, 10, 100, X_DECK + 5))                                        # 推桿護管
    # 導風罩：罩住飛輪風扇，風道往前蓋住汽缸
    blower = cut(fuse(cyl_z(0, 0, 150, 245, 300), rbox(0, X_DECK + 20, -92, 92, ZC + 90, 300, 14, "|X")), cyl_z(0, 0, 144, 240, 296), rbox(60, X_DECK + 16, -88, 88, ZC + 88, 296, 12, "|X"),
                 cyl_z(0, 0, 80, 290, 301))
    recoil = cut(fuse(cyl_z(0, 0, 92, 300, 338), cyl_z(0, 0, 60, 338, 346)), cyl_z(0, 0, 86, 295, 333),
                 *[cbox(0, 0, 341, 150, 8, 14).rotate(V(0, 0, 0), V(0, 0, 1), a) for a in range(0, 180, 30)])
    grip = fuse(cyl_y(-104, 322, 9, -34, 34), cyl_x(0, 322, 5, -104, -90))
    plate = box(-150.6, -150, -40, 40, 258, 288).rotate(V(0, 0, 0), V(0, 0, 1), 0)
    return [(case, "alucast"), (barrel, "alucast"), (head, "alucast"), (cover, "alu"), (cbolts, "zinc"), (studs, "zinc"), (tube, "steel"), (blower, "teal"),
            (recoil, "plastic"), (grip, "anoorange"), (plate, "label")]


def fuel_tank():
    """油箱 3.5 L（鋼板、奶油色烤漆）、油箱蓋、油箱開關。裝在汽缸上方。"""
    tank = rbox(92, 300, -96, 96, 304, 398, 26)
    tank = cq.Workplane("XY").add(tank).faces(">Z").edges().fillet(12).val()
    neck = cyl_z(245, 0, 22, 396, 406)
    cap = fuse(cyl_z(245, 0, 30, 406, 420), *[cbox(245, 0, 413, 64, 6, 12).rotate(V(245, 0, 0), V(245, 0, 1), a) for a in range(0, 180, 45)])
    straps = compound(*[cut(box(x - 9, x + 9, -99, 99, 300, 399.5), box(x - 10, x + 10, -97, 97, 302, 397.5)) for x in (125, 270)])
    cock = fuse(cyl_z(118, -60, 7, 280, 304), cyl_y(118, 286, 5, -84, -60), cbox(118, -86, 286, 22, 4, 10))
    brk = compound(box(96, 104, -60, 60, 296, 304), box(288, 296, -60, 60, 296, 304))
    vol = 0.208 * 0.192 * 0.094 * 1000 * 0.92
    return [(tank, "cream"), (neck, "stainless"), (cap, "stainless"), (straps, "blackox"), (cock, "brass"), (brk, "blackox")], vol


def air_cleaner():
    """乾式空氣濾清器：黑色筒身、黃色端蓋、進氣彎管接汽缸頭上方進氣口。"""
    xa = X_DECK + 24
    body = cyl_x(140, ZC + 120, 52, xa - 110, xa - 10)
    cap = fuse(cyl_x(140, ZC + 120, 54, xa - 10, xa + 6), cyl_x(140, ZC + 120, 20, xa + 6, xa + 12))
    band = cut(cyl_x(140, ZC + 120, 53.5, xa - 70, xa - 58), cyl_x(140, ZC + 120, 52, xa - 71, xa - 57))
    elbow = fuse(cyl_z(xa, 0, 16, ZC + 84, ZC + 120), sphere((xa, 0, ZC + 120), 16), cyl_y(xa, ZC + 120, 16, 0, 90), cyl((xa, 90, ZC + 120), (-0.5, 0.5, 0), 16, 30))
    snork = fuse(cyl_x(140, ZC + 150, 14, xa - 150, xa - 100), cyl_z(xa - 105, 140, 14, ZC + 120, ZC + 150))
    return [(body, "plastic"), (cap, "yellow"), (band, "stainless"), (elbow, "rubber"), (snork, "plastic")]


def muffler():
    """消音器：耐熱銀漆筒身 + 不鏽鋼防燙護罩 + 尾管，接汽缸頭 -Y 側排氣口。"""
    xa = X_DECK + 24
    pipe = fuse(cyl_y(xa, ZC - 20, 14, -120, -78), move(hexprism(44, 6, "y"), xa, -84, ZC - 20))
    body = rbox(80, 262, -196, -120, ZC - 62, ZC + 24, 30, "|X")
    shield = cut(rbox(74, 268, -204, -196.5, ZC - 66, ZC + 28, 4, "|Y"), *[box(92 + 22 * i, 104 + 22 * i, -205, -195, ZC - 50 + 26 * j, ZC - 36 + 26 * j) for i in range(8) for j in range(3)])
    tail = fuse(cyl_x(-160, ZC - 40, 13, 40, 82), cut(cyl_x(-160, ZC - 40, 13, 30, 42), cyl_x(-160, ZC - 40, 10.5, 25, 45)))
    return [(pipe, "exhaust"), (body, "exhaust"), (shield, "stainless"), (tail, "exhaust")]


def injection():
    """噴射泵（曲軸箱 -Y 側，凸輪驅動）、高壓鋼管、噴油器、熄火電磁閥、調速桿。"""
    pump = fuse(box(20, 70, -138, -105, ZC - 20, ZC + 44), cyl_z(45, -122, 14, ZC + 44, ZC + 62), move(hexprism(22, 14), 45, -122, ZC + 62), cyl_z(45, -122, 6, ZC + 76, ZC + 86))
    inlet = fuse(cyl_x(-122, ZC + 10, 6, 70, 84), sphere((84, -122, ZC + 10), 6))
    inj = fuse(cyl((X_DECK + 30, 18, ZC + 60), (-0.30, -0.14, -0.94), 8.5, 60).cut(box(0, 999, -99, 99, 0, ZC + 60 - 58)) if False else cyl((X_DECK + 46, 22, ZC + 112), (-0.30, -0.14, -0.94), 8.5, 62),
               cyl((X_DECK + 46, 22, ZC + 112), (0.30, 0.14, 0.94), 6, 22), cbox(X_DECK + 40, 20, ZC + 90, 50, 14, 8))
    line = wire([(45, -122, ZC + 86), (45, -122, ZC + 104), (120, -100, ZC + 132), (X_DECK + 30, -40, ZC + 140), (X_DECK + 52.6, 25.1, ZC + 132.7)], 6)
    stop = fuse(cyl_x(-122, ZC - 6, 14, -36, 20), cyl_x(-122, ZC - 6, 5, -46, -36))
    lever = fuse(bar_xz((45, ZC + 20), (10, ZC + 76), 14, -144, -140), cyl_y(45, ZC + 20, 5, -146, -138), cyl_y(10, ZC + 76, 6, -152, -140))
    return [(pump, "alu"), (inlet, "brass"), (inj, "steel"), (line, "steel"), (stop, "plastic"), (lever, "zinc")]


def starter():
    """12 V 啟動馬達（含電磁開關），裝在曲軸箱後方，小齒輪咬飛輪齒圈。"""
    body = fuse(cyl_z(-142, -40, 36, 112, 222), cyl_z(-142, -40, 28, 222, 244), cyl_z(-142, -40, 39, 100, 112))
    sol = fuse(cyl_z(-176, 20, 21, 130, 210), cyl_z(-176, 20, 12, 210, 222))
    term = compound(cyl_x(20, 196, 4, -205, -196), cyl_x(8, 150, 3, -203, -196))
    brk = box(-112, -104, -80, 40, 120, 232)
    return [(body, "darkgrey"), (sol, "zinc"), (term, "copper"), (brk, "alucast")]


def fuel_filter():
    """燃油濾清器：透明沉澱杯 + 紅色濾芯，掛在油箱開關下方。"""
    head = box(100, 136, -106, -88, 250, 262)
    bowl = cyl_z(118, -97, 16, 206, 250)
    elem = cyl_z(118, -97, 11, 212, 246)
    nut = move(hexprism(20, 6), 118, -97, 200)
    return [(head, "alu"), (bowl, "clear"), (elem, "wred"), (nut, "brass")]


def regulator():
    """整流調壓器（飛輪發電線圈 → 12 V）。"""
    body = cut(box(-150, -112, 60, 110, 150, 215), *[box(-151, -144, 64 + 6 * k, 67 + 6 * k, 149, 216) for k in range(8)])
    plug = box(-140, -122, 110, 122, 170, 195)
    return [(body, "alu"), (plug, "plastic")]


def oil_parts():
    """機油加油口／油尺（黃）、洩油螺塞。"""
    fill = fuse(cyl((-100, 70, 70), (-0.7, 0, 0.7), 11, 44), cyl((-131, 70, 101), (-0.7, 0, 0.7), 16, 12))
    drain = fuse(move(hexprism(17, 8, "x"), -113, -60, 26), cyl_x(-60, 26, 6, -106, -100))
    return [(fill, "yellow"), (drain, "brass")]


def hoses():
    """引擎上的油管：油箱開關 → 濾清器 → 噴射泵（黑色橡膠管）；噴油器回油 → 油箱（透明管）。"""
    feed1 = wire([(118, -84, 286), (118, -97, 280), (118, -97, 262)], 9)
    feed2 = wire([(104, -106, 256), (92, -128, 240), (88, -126, ZC + 30), (84, -122, ZC + 10)], 9)
    ret = wire([(X_DECK + 52, 24, ZC + 131), (X_DECK + 40, 60, ZC + 150), (200, 92, 300), (160, 100, 320), (150, 96, 340)], 6)
    clamps = compound(*[cyl_z(118, -97, 6.5, z, z + 5) for z in (264, 274)], cyl_x(-122, ZC + 10, 6.8, 74, 80))
    return [(feed1, "hose"), (feed2, "hose"), (ret, "hoseclear"), (clamps, "stainless")]


PORTS = {"starter_b": (-205, 20, 196), "starter_s": (-203, 8, 150), "stop": (-46, -122, ZC - 6), "dynamo": (-131, 122, 182), "ground": (-118, -100, 14)}


# ------------------------------------------------------------------ 內部件（剖面圖用）
def internals():
    """回傳 [(名稱, 形狀, 材質)]：曲軸、連桿、活塞、缸套、汽門機構、凸輪軸、飛輪等。活塞畫在上死點。"""
    out = []
    # 曲軸：下主軸頸 → 曲柄臂 → 曲柄銷 → 曲柄臂 → 上主軸頸 → 飛輪錐部；下端出力軸直結刀座
    web = lambda z0, z1: fuse(poly_xy([(-22, -30), (CRANK_R + 8, -26), (CRANK_R + 8, 26), (-22, 30)], z0, z1),
                              cut(cyl_z(0, 0, 76, z0, z1), box(-10, 99, -99, 99, z0 - 1, z1 + 1)))
    crank = fuse(cyl_z(0, 0, 12.5, -70, 22), cyl_z(0, 0, 20, 22, ZC - 28), web(ZC - 28, ZC - 12), cyl_z(CRANK_R, 0, 19, ZC - 12, ZC + 12), web(ZC + 12, ZC + 28),
                 cyl_z(0, 0, 20, ZC + 28, 250), cone((0, 0, 250), (0, 0, 1), 16, 12, 42), cyl_z(0, 0, 8, 292, 310))
    out.append(("曲軸", crank, "steel"))
    xp = CRANK_R + ROD                                                                   # 活塞銷位置（上死點）
    rod = cut(fuse(cyl_z(CRANK_R, 0, 29, ZC - 11, ZC + 11), cyl_z(xp, 0, 18, ZC - 11, ZC + 11), box(CRANK_R + 20, xp - 12, -9, 9, ZC - 7, ZC + 7)),
              cyl_z(CRANK_R, 0, 19, ZC - 12, ZC + 12), cyl_z(xp, 0, 11, ZC - 12, ZC + 12))
    out.append(("連桿", rod, "steel"))
    xt = xp + COMP_H
    piston = cut(cyl_x(0, ZC, BORE / 2 - 0.2, xp - 34, xt), cyl_x(0, ZC, BORE / 2 - 7, xp - 35, xt - 22),                     # 裙部內腔
                 cyl_x(0, ZC, 21, xt - 15, xt + 1), cone((xt - 15, 0, ZC), (1, 0, 0), 0, 12, 9) if False else cyl_x(0, ZC, 0.1, xt - 15, xt - 14),   # ω 形燃燒室
                 *[cut(cyl_x(0, ZC, BORE / 2 + 1, xt - 9 - 7 * k, xt - 6.5 - 7 * k), cyl_x(0, ZC, BORE / 2 - 4, xt - 10 - 7 * k, xt - 5 - 7 * k)) for k in range(3)])
    piston = fuse(piston, cut(box(xp - 14, xp + 14, -BORE / 2 + 7.5, BORE / 2 - 7.5, ZC - 30, ZC + 30), box(xp - 15, xp + 15, -13, 13, ZC - 13, ZC + 13)))                # 銷座
    piston = cut(piston, cyl_z(xp, 0, 11, ZC - 40, ZC + 40))
    out.append(("活塞", piston, "alu"))
    out.append(("活塞銷", cut(cyl_z(xp, 0, 11, ZC - 31, ZC + 31), cyl_z(xp, 0, 6, ZC - 32, ZC + 32)), "steel"))
    rings = compound(*[cut(cyl_x(0, ZC, BORE / 2, xt - 8.7 - 7 * k, xt - 6.8 - 7 * k), cyl_x(0, ZC, BORE / 2 - 3.6, xt - 9 - 7 * k, xt - 6 - 7 * k)) for k in range(3)])
    out.append(("活塞環（氣環 ×2、油環 ×1）", rings, "blackox"))
    out.append(("缸套", cut(cyl_x(0, ZC, 46, 96, X_DECK), cyl_x(0, ZC, BORE / 2, 95, X_DECK + 1)), "darkgrey"))
    out.append(("汽缸墊片", cut(box(X_DECK - 0.01, X_DECK + 1.2, -70, 70, ZC - 70, ZC + 70), cyl_x(0, ZC, BORE / 2 + 1.5, X_DECK - 1, X_DECK + 2)).translate(V(-1.2, 0, 0)), "copper"))
    for nm, dz, rv in (("進氣門", 20, 15), ("排氣門", -20, 13)):
        v = fuse(cone((X_DECK + 0.5, 0, ZC + dz), (1, 0, 0), rv, 5, 6), cyl_x(0, ZC + dz, 3.5, X_DECK + 4, X_HEAD + 28))
        out.append((nm, v, "stainless"))
        sp = compound(*[cut(cyl_x(0, ZC + dz, 11, X_HEAD + 2 + 5 * k, X_HEAD + 4.4 + 5 * k), cyl_x(0, ZC + dz, 8.6, X_HEAD + 1 + 5 * k, X_HEAD + 5 + 5 * k)) for k in range(5)],
                      cut(cyl_x(0, ZC + dz, 12, X_HEAD + 26, X_HEAD + 29), cyl_x(0, ZC + dz, 3.5, X_HEAD + 25, X_HEAD + 30)))
        out.append((f"{nm}彈簧與彈簧座", sp, "zinc"))
        out.append((f"{nm}搖臂", fuse(box(X_HEAD + 26, X_HEAD + 33, -6, 68, ZC + dz - 6, ZC + dz + 6), cyl_z(X_HEAD + 22, 31, 7, ZC + dz - 8, ZC + dz + 8)), "steel"))
        out.append((f"{nm}推桿", cyl_x(62, ZC + dz * 0.4, 3.5, 84, X_HEAD + 26), "steel"))
    cam = fuse(cyl_z(55, 62, 9, 60, 230), cyl_z(55, 62, 55, 86, 98), *[cyl_z(55 + 5, 62, 16, ZC + dz * 0.4 - 7, ZC + dz * 0.4 + 7) for dz in (20, -20)], cyl_z(55 + 4, 62, 15, ZC + 40, ZC + 52))
    out.append(("凸輪軸與正時齒輪（含噴射泵凸輪）", cam, "steel"))
    out.append(("曲軸正時齒輪", cut(cyl_z(0, 0, 27.5, 86, 98), cyl_z(0, 0, 20, 85, 99)), "steel"))
    for nm, z0 in (("下主軸承", 8), ("上主軸承", 226)):
        out.append((nm, cut(cyl_z(0, 0, 40, z0, z0 + 18), cyl_z(0, 0, 20, z0 - 1, z0 + 19)), "stainless"))
    fly = cut(fuse(cyl_z(0, 0, 122, 252, 288), cyl_z(0, 0, 128, 252, 262), *[cbox(0, 96, 296, 3, 44, 16).rotate(V(0, 0, 0), V(0, 0, 1), a) for a in range(0, 360, 30)]),
              cone((0, 0, 250), (0, 0, 1), 16, 12, 42), cut(cyl_z(0, 0, 108, 251, 276), cyl_z(0, 0, 40, 250, 277)))
    out.append(("飛輪（含風扇葉片、齒圈、磁鐵）", fly, "darkgrey"))
    stator = cut(cyl_z(0, 0, 100, 250, 266), cyl_z(0, 0, 48, 249, 267), *[cbox(0, 0, 258, 220, 10, 20).rotate(V(0, 0, 0), V(0, 0, 1), a) for a in range(0, 180, 30)])
    out.append(("發電線圈", stator, "copper"))
    out.append(("手拉啟動盤", cut(cyl_z(0, 0, 70, 312, 330), cyl_z(0, 0, 8, 311, 331)), "plastic"))
    out.append(("機油泵與濾網", fuse(cyl_z(-52, -40, 14, 14, 34), cyl_z(-52, -40, 5, 34, 80)), "zinc"))
    out.append(("噴油嘴", cyl((X_DECK + 27.4, 13.3, ZC + 53.7), (-0.30, -0.14, -0.94), 3.5, 44), "steel"))
    return out
