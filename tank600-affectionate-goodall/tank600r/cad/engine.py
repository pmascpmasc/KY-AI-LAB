"""LC1P75F 級直立軸單缸氣冷汽油引擎（TANK600-RD 汽油款的引擎）。

本地座標：原點 = 安裝面中心，曲軸 = +Z（向下穿過刀盤直結刀座），汽缸朝 +X，汽缸中心線高 ZC。
TANK600 原機的引擎是 LONCIN 7.5 HP 汽油引擎；這裡對應的市售型號是 LONCIN LC1P75F（224 cm³）。
缸徑與行程由型號（75 mm 缸徑）與排氣量推算；其餘尺寸與內部構造是依同級 OHV 汽油引擎的常見做法畫的，
不是 LONCIN 原廠圖：外形、安裝孔位與出力軸以原廠圖為準。
"""
import math

import cadquery as cq
from cadquery import Vector as V

from geo import bar_xz, box, cbox, compound, cone, cut, cyl, cyl_x, cyl_y, cyl_z, fuse, hexprism, move, poly_xy, poly_xz, rbox, revolve_z, sphere, wire

# ------------------------------------------------------------------ 設計參數
MODEL = "LONCIN LC1P75F"
BORE, STROKE = 75.0, 51.0
ROD = 92.0                       # 連桿中心距
COMP_H = 36.0                    # 活塞壓縮高（銷心到頂面）
ZC = 150.0                       # 汽缸中心線高
CR = 8.5                         # 壓縮比
RPM, P_KW = 3600, 5.6            # 標稱最大出力 7.5 HP
N_FINS = 3
SHAFT_D = 22.2                   # 出力軸 7/8″（經銷商刊登值）
MOUNT_BC = 203.2                 # 安裝孔節圓（直立軸引擎常見的 8″ 節圓，未經原廠圖確認）
CRANK_R = STROKE / 2
X_DECK = CRANK_R + ROD + COMP_H + 1.0     # 汽缸體頂面（含 1 mm 餘隙）
X_HEAD = X_DECK + 60
X_COVER = X_HEAD + 36
DISP_CC = math.pi / 4 * BORE ** 2 * STROKE / 1000
BMEP_BAR = P_KW * 1000 / (DISP_CC * 1e-6 * RPM / 120) / 1e5
TORQUE = P_KW * 1000 / (RPM * 2 * math.pi / 60)
V_CLEAR = DISP_CC / (CR - 1)
GASKET = 1.2                     # 汽缸墊片厚
VZ = 21.0                        # 進、排氣門距汽缸中心（上進下排）
XA = X_DECK + 24                 # 氣道所在的 x
ZA = ZC + 120                    # 進氣管與化油器中心高
YCARB = 106.0                    # 化油器中心（+Y 側，汽缸頭外緣之外）
PLUG_TIP = (X_DECK + 4.0, -10.0, ZC + 3.0)                     # 火星塞電極：燃燒室 -Y 側
PLUG_DIR = (0.357, -0.934, 0.0)                                # 火星塞由 -Y 側斜插
PLUG_RZ = math.degrees(math.atan2(PLUG_DIR[1], PLUG_DIR[0]))


def plug_at(t):
    return tuple(PLUG_TIP[i] + PLUG_DIR[i] * t for i in range(3))
PISTON_SPEED = 2 * STROKE / 1000 * RPM / 60

SPEC = {
    "對應型號": f"{MODEL}（外形與內部為同級構造示意）",
    "型式": "單缸、四行程、氣冷、頂置汽門（OHV）、直立軸",
    "缸徑 × 行程": f"Ø{BORE:.0f} × {STROKE:.0f} mm",
    "排氣量": f"{DISP_CC:.0f} cm³",
    "壓縮比": f"{CR:.1f} : 1（燃燒室容積 {V_CLEAR:.1f} cm³）",
    "最大出力（標稱）": f"{P_KW} kW（{P_KW * 1.341:.1f} HP）／{RPM} rpm",
    "扭矩（最大出力點）": f"{TORQUE:.1f} N·m",
    "平均有效壓力": f"{BMEP_BAR:.1f} bar",
    "活塞平均速度": f"{PISTON_SPEED:.1f} m/s",
    "連桿比": f"{ROD / CRANK_R:.2f}",
    "燃油系統": "浮筒式化油器（喉管 Ø22），附斷油電磁閥",
    "燃料": "92 無鉛汽油",
    "點火": "電晶體磁電機點火（TCI），火星塞 F7RTC 同級",
    "潤滑": "飛濺潤滑（攪油齒輪），機油 0.5 L",
    "啟動": "12 V 啟動馬達 + 手拉備援",
    "充電": "飛輪發電線圈 12 V 15 A",
    "出力軸": f"Ø{SHAFT_D}（7/8″）× 80，鍵寬 4.76（3/16″）",
    "乾重": "約 18 kg（估）",
}


# ------------------------------------------------------------------ 外觀件
def long_block():
    """曲軸箱、汽缸體（散熱片）、汽缸頭、搖臂室蓋、導風罩、手拉啟動器。"""
    bc = MOUNT_BC / 2 * math.sqrt(0.5)
    flange = cut(rbox(-140, 140, -140, 140, 0, 14, 18), *[cyl_z(x, y, 4.5, -1, 15) for x in (-bc, bc) for y in (-bc, bc)])
    case = fuse(flange, rbox(-105, 110, -125, 125, 10, 245, 26))
    case = cut(case, rbox(-93, 98, -113, 113, 22, 233, 18), *[cyl_x(-62, ZC + dz, 7, 90, 120) for dz in (30, -30)], cyl_x(0, ZC, BORE / 2 + 6, 90, 120), cyl_z(0, 0, 40.2, -1, 30), cyl_z(0, 0, 40.2, 225, 250))    # 曲軸室、缸套孔、主軸承孔
    case = fuse(case, cut(cyl_z(0, 0, 52, 10, 34), cyl_z(0, 0, 40.2, -1, 40)), cut(cyl_z(0, 0, 52, 221, 245), cyl_z(0, 0, 40.2, 215, 250)))        # 軸承座凸台
    ribs = [box(-105.5, -103, -100 + 40 * k, -96 + 40 * k, 30, 220) for k in range(6)]
    case = fuse(case, *ribs)
    # 汽缸體：鋁鑄，方形散熱片
    barrel = cut(fuse(cyl_x(0, ZC, BORE / 2 + 15, 110, X_DECK), rbox(110, 122, -70, 70, ZC - 70, ZC + 70, 10, "|X"),
                      *[rbox(128 + k * (X_DECK - 134) / (N_FINS - 1) - 2, 128 + k * (X_DECK - 134) / (N_FINS - 1) + 2, -86, 86, ZC - 86, ZC + 86, 14, "|X") for k in range(N_FINS)]),
                 cyl_x(0, ZC, BORE / 2 + 4.5, 100, X_DECK + 1), box(X_DECK - GASKET, X_DECK + 2, -99, 99, ZC - 99, ZC + 99), *[cyl_x(-62, ZC + dz, 9.3, 100, X_DECK + 2) for dz in (30, -30)])
    # 汽缸頭：進氣道朝上、排氣道朝下、浴盆形燃燒室，火星塞由 -Y 側斜插
    head = rbox(X_DECK, X_HEAD, -78, 78, ZC - 84, ZC + 84, 12, "|X")
    head = cut(head, cyl_x(0, ZC + VZ, 14, X_DECK - 1, X_DECK + 9), cyl_x(0, ZC - VZ, 12.5, X_DECK - 1, X_DECK + 9),
               rbox(X_DECK - 1, X_DECK + 6.5, -24, 20, ZC - 37, ZC + 37, 8, "|X"),                                           # 浴盆形燃燒室
               cyl_z(XA, 0, 13, ZC + VZ, ZC + 90), cyl_x(0, ZC + VZ, 12, X_DECK + 8, XA + 2),                              # 進氣道
               cyl_z(XA, 0, 12, ZC - 90, ZC - VZ), cyl_x(0, ZC - VZ, 11, X_DECK + 8, XA + 2),                              # 排氣道
               cyl_x(0, ZC + VZ, 3.6, X_DECK, X_HEAD + 1), cyl_x(0, ZC - VZ, 3.6, X_DECK, X_HEAD + 1),                     # 汽門導管孔
               cyl(plug_at(-3), PLUG_DIR, 7.0, 23), cyl(plug_at(19), PLUG_DIR, 13.0, 60),                                    # 火星塞螺孔 M14 與套筒孔
               *[cyl_x(-62, ZC + dz, 5, X_DECK - 1, X_HEAD + 1) for dz in (30, -30)],                                      # 推桿孔
               *[box(X_DECK + 40 + 9 * k, X_DECK + 44 + 9 * k, 62, 79, ZC - 85, ZC + 85) for k in range(2)])
    cover = cut(rbox(X_HEAD, X_COVER, -76, 62, ZC - 66, ZC + 66, 16, "|X"), rbox(X_HEAD - 1, X_COVER - 4, -70, 56, ZC - 60, ZC + 60, 12, "|X"))
    cbolts = compound(*[fuse(cyl_x(0, ZC + s * 48, 4, X_COVER, X_COVER + 3), move(hexprism(10, 5, "x"), X_COVER + 3, 0, ZC + s * 48)) for s in (-1, 1)])
    studs = compound(*[fuse(cyl_x(sy * 62, ZC + sz * 62, 5, 100, X_HEAD + 8), move(hexprism(14, 8, "x"), X_HEAD, sy * 62, ZC + sz * 62)) for sy in (-1, 1) for sz in (-1, 1)])
    tube = compound(*[cut(cyl_x(-62, ZC + dz, 9, 108, X_DECK + 2), cyl_x(-62, ZC + dz, 7, 100, X_DECK + 5)) for dz in (30, -30)])            # 推桿護管 ×2（-Y 側）
    # 導風罩：罩住飛輪風扇，風道往前蓋住汽缸
    blower = cut(fuse(cyl_z(0, 0, 150, 245, 300), rbox(0, X_DECK - 6, -92, 92, ZC + 90, 300, 14, "|X")), cyl_z(0, 0, 144, 240, 296), rbox(60, X_DECK - 10, -88, 88, ZC + 88, 296, 12, "|X"),
                 cyl_z(0, 0, 80, 290, 301))
    recoil = cut(fuse(cyl_z(0, 0, 92, 300, 338), cyl_z(0, 0, 60, 338, 346)), cyl_z(0, 0, 86, 295, 333),
                 *[cbox(0, 0, 341, 150, 8, 14).rotate(V(0, 0, 0), V(0, 0, 1), a) for a in range(0, 180, 30)])
    grip = fuse(cyl_y(-104, 322, 9, -34, 34), cyl_x(0, 322, 5, -104, -90))
    plate = box(-150.6, -150, -40, 40, 258, 288).rotate(V(0, 0, 0), V(0, 0, 1), 0)
    return [(case, "alucast"), (barrel, "alucast"), (head, "alucast"), (cover, "alu"), (cbolts, "zinc"), (studs, "zinc"), (tube, "steel"), (blower, "teal"),
            (recoil, "plastic"), (grip, "anoorange"), (plate, "label")]


def fuel_tank():
    """汽油箱約 3 L（鋼板、奶油色烤漆）、油箱蓋、油箱開關。裝在汽缸上方。"""
    tank = rbox(96, 270, -96, 96, 304, 398, 26)
    tank = cq.Workplane("XY").add(tank).faces(">Z").edges().fillet(12).val()
    neck = cyl_z(225, 0, 22, 396, 406)
    cap = fuse(cyl_z(225, 0, 30, 406, 420), *[cbox(225, 0, 413, 64, 6, 12).rotate(V(225, 0, 0), V(225, 0, 1), a) for a in range(0, 180, 45)])
    straps = compound(*[cut(box(x - 9, x + 9, -99, 99, 300, 399.5), box(x - 10, x + 10, -97, 97, 302, 397.5)) for x in (125, 245)])
    cock = fuse(cyl_z(230, -60, 7, 280, 304), cyl_y(230, 286, 5, -84, -60), cbox(230, -86, 286, 22, 4, 10))                # 油箱開關在導風罩前方、汽缸頭上方
    brk = compound(box(100, 108, -60, 60, 300, 304), box(258, 266, -60, 60, 300, 304))
    vol = 0.178 * 0.192 * 0.094 * 1000 * 0.92
    return [(tank, "cream"), (neck, "stainless"), (cap, "stainless"), (straps, "blackox"), (cock, "brass"), (brk, "blackox")], vol


def air_cleaner():
    """乾式空氣濾清器：黑色筒身、黃色端蓋；橡膠彎管由汽缸頭上方的進氣口接到化油器，化油器另一端接濾清器。"""
    ya, za = 190, ZA
    body = cyl_x(ya, za, 52, XA - 98, XA - 10)
    cap = fuse(cyl_x(ya, za, 54, XA - 10, XA + 6), cyl_x(ya, za, 20, XA + 6, XA + 12))
    band = cut(cyl_x(ya, za, 53.5, XA - 70, XA - 58), cyl_x(ya, za, 52, XA - 71, XA - 57))
    elbow = compound(fuse(cyl_z(XA, 0, 16, ZC + 84, za), sphere((XA, 0, za), 16), cyl_y(XA, za, 16, 0, YCARB - 28)), cyl_y(XA, za, 16, YCARB + 26, ya - 50))
    snork = fuse(cyl_z(XA - 80, ya, 14, za + 40, za + 72), cyl_x(ya, za + 72, 14, XA - 136, XA - 80), sphere((XA - 80, ya, za + 72), 14))
    return [(body, "plastic"), (cap, "yellow"), (band, "stainless"), (elbow, "rubber"), (snork, "plastic")]


def muffler():
    """消音器：排氣由汽缸頭下方排出，彎到 -Y 側的筒身；不鏽鋼防燙護罩 + 尾管。"""
    zp = ZC - 104
    pipe = fuse(cyl_z(XA, 0, 14, zp, ZC - 84), sphere((XA, 0, zp), 14), cyl_y(XA, zp, 14, -132, 0), move(hexprism(40, 5), XA, 0, ZC - 89))
    body = rbox(118, 262, -206, -130, ZC - 118, ZC - 28, 30, "|X")
    shield = cut(rbox(112, 268, -214, -206.5, ZC - 122, ZC - 24, 4, "|Y"), *[box(126 + 22 * i, 138 + 22 * i, -215, -205, ZC - 108 + 26 * j, ZC - 94 + 26 * j) for i in range(6) for j in range(3)])
    tail = fuse(cyl_x(-170, ZC - 80, 13, 78, 120), cut(cyl_x(-170, ZC - 80, 13, 68, 80), cyl_x(-170, ZC - 80, 10.5, 63, 83)))
    return [(pipe, "exhaust"), (body, "exhaust"), (shield, "stainless"), (tail, "exhaust")]


def carb_ignition():
    """浮筒式化油器（+Y 側，夾在進氣彎管與空氣濾清器之間）、斷油電磁閥、調速連桿；火星塞、火星塞帽與高壓線。"""
    y0, y1, za = YCARB - 22, YCARB + 22, ZA
    body = cut(rbox(XA - 22, XA + 22, y0, y1, za - 21, za + 23, 5, "|Y"), cyl_y(XA, za, 11, y0 - 1, y1 + 1))
    flanges = compound(cut(box(XA - 20, XA + 20, y0 - 6, y0, za - 20, za + 20), cyl_y(XA, za, 11, y0 - 7, y0 + 1)), cut(box(XA - 20, XA + 20, y1, y1 + 4, za - 20, za + 20), cyl_y(XA, za, 11, y1 - 1, y1 + 5)))
    bowl = fuse(cyl_z(XA, YCARB, 19, za - 47, za - 21), cyl_z(XA, YCARB, 21, za - 25, za - 21))
    sol = fuse(cyl_z(XA, YCARB, 8, za - 67, za - 47), move(hexprism(14, 5), XA, YCARB, za - 52))
    levers = compound(fuse(cyl_z(XA - 9, YCARB - 10, 2.5, za + 23, za + 31), cbox(XA - 15, YCARB - 10, za + 31.8, 22, 7, 1.6)), fuse(cyl_z(XA + 9, YCARB + 10, 2.5, za + 23, za + 31), cbox(XA + 15, YCARB + 10, za + 31.8, 22, 7, 1.6)))
    nipple = cyl_x(YCARB, za - 12, 3.5, XA + 22, XA + 34)
    link = compound(wire([(XA + 24, YCARB + 10, za + 32), (XA + 24, 132, za + 10), (XA + 22, 132, 204), (64, 132, 204)], 2.5), fuse(cyl_y(62, 198, 4, 125.5, 134), bar_xz((62, 198), (62, 210), 9, 130.5, 134)))
    plug = fuse(cyl_x(0, 0, 6.9, 0, 19), cyl_x(0, 0, 10, 19.2, 24), move(hexprism(20.8, 10, "x"), 24, 0, 0))
    insul = fuse(cyl_x(0, 0, 5.2, 34, 56), *[cyl_x(0, 0, 6.2, 38 + 4 * k, 39.6 + 4 * k) for k in range(4)], cyl_x(0, 0, 3, 56, 62))
    capb = fuse(cyl_x(0, 0, 9.5, 54, 90), cyl_z(90, 0, 7, 0, 24), sphere((90, 0, 0), 9.5))
    put = lambda sh: sh.rotate(V(0, 0, 0), V(0, 0, 1), PLUG_RZ).translate(V(*PLUG_TIP))
    top = plug_at(90)
    lead = wire([(top[0], top[1], top[2] + 24), (top[0] - 24, top[1] - 8, ZC + 74), (96, -138, 238), (65, -142, 254)], 7)
    return [(body, "alu"), (flanges, "plastic"), (bowl, "zinc"), (sol, "blackox"), (levers, "zinc"), (nipple, "brass"), (link, "steel"),
            (put(plug), "zinc"), (put(insul), "cream"), (put(capb), "rubber"), (lead, "hose")]


def starter():
    """12 V 啟動馬達（含電磁開關），裝在曲軸箱後方，小齒輪咬飛輪齒圈。"""
    body = fuse(cyl_z(-150, -40, 36, 112, 222), cyl_z(-150, -40, 28, 222, 244), cyl_z(-150, -40, 38, 100, 112))
    sol = fuse(cyl_z(-184, 20, 21, 130, 210), cyl_z(-184, 20, 12, 210, 222))
    term = compound(cyl_x(20, 196, 4, -213, -204), cyl_x(8, 150, 3, -211, -204))
    brk = box(-112, -105.6, -80, 40, 120, 232)
    return [(body, "darkgrey"), (sol, "zinc"), (term, "copper"), (brk, "alucast")]


def fuel_filter():
    """燃油濾清器：透明沉澱杯 + 紅色濾芯，掛在油箱開關下方。"""
    head = box(212, 248, -121, -103, 250, 262)
    bowl = cyl_z(230, -112, 16, 206, 250)
    elem = cyl_z(230, -112, 11, 212, 246)
    nut = move(hexprism(20, 6), 230, -112, 200)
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
    """引擎上的油管：油箱開關 → 濾清器 → 化油器（黑色耐油橡膠管）。汽油引擎沒有回油管。"""
    feed1 = wire([(230, -84, 286), (230, -112, 280), (230, -112, 262)], 9)
    feed2 = wire([(212, -112, 256), (232, -96, 250), (240, -40, 238), (240, 60, 240), (228, 100, ZA - 14), (XA + 34, YCARB, ZA - 12)], 9)
    clamps = compound(*[cyl_z(230, -112, 6.5, z, z + 5) for z in (264, 274)], cyl_x(YCARB, ZA - 12, 6.8, XA + 26, XA + 31))
    return [(feed1, "hose"), (feed2, "hose"), (clamps, "stainless")]


PORTS = {"starter_b": (-213, 20, 196), "starter_s": (-211, 8, 150), "stop": (XA, YCARB, ZA - 67), "kill": (-52.0, 142.8, 248), "dynamo": (-131, 122, 182), "ground": (-118, -118, 14)}


# ------------------------------------------------------------------ 內部件（剖面圖用）
def internals():
    """回傳 [(名稱, 形狀, 材質)]：曲軸、連桿、活塞、缸套、汽門機構、凸輪軸、飛輪等。活塞畫在上死點。"""
    out = []
    # 曲軸：下主軸頸 → 曲柄臂 → 曲柄銷 → 曲柄臂 → 上主軸頸 → 飛輪錐部；下端出力軸直結刀座
    web = lambda z0, z1: fuse(poly_xy([(-22, -30), (CRANK_R + 8, -26), (CRANK_R + 8, 26), (-22, 30)], z0, z1),
                              cut(cyl_z(0, 0, 52, z0, z1), box(-10, 99, -99, 99, z0 - 1, z1 + 1)))
    crank = fuse(cyl_z(0, 0, SHAFT_D / 2, -80, 22), cyl_z(0, 0, 20, 22, ZC - 28), web(ZC - 28, ZC - 12), cyl_z(CRANK_R, 0, 15, ZC - 12, ZC + 12), web(ZC + 12, ZC + 28),
                 cyl_z(0, 0, 20, ZC + 28, 250), cone((0, 0, 250), (0, 0, 1), 16, 12, 42), cyl_z(0, 0, 8, 292, 310))
    out.append(("曲軸", crank, "steel"))
    xp = CRANK_R + ROD                                                                   # 活塞銷位置（上死點）
    rod = cut(fuse(cyl_z(CRANK_R, 0, 23, ZC - 11, ZC + 11), cyl_z(xp, 0, 14, ZC - 11, ZC + 11), box(CRANK_R + 16, xp - 10, -8, 8, ZC - 6, ZC + 6)),
              cyl_z(CRANK_R, 0, 15, ZC - 12, ZC + 12), cyl_z(xp, 0, 9, ZC - 12, ZC + 12))
    out.append(("連桿", rod, "steel"))
    xt = xp + COMP_H
    piston = cut(cyl_x(0, ZC, BORE / 2 - 0.2, xp - 28, xt), cyl_x(0, ZC, BORE / 2 - 7, xp - 29, xt - 22),                     # 裙部內腔
                 *[cut(cyl_x(0, ZC, BORE / 2 + 1, xt - 9 - 6 * k, xt - 6.5 - 6 * k), cyl_x(0, ZC, BORE / 2 - 4, xt - 10 - 6 * k, xt - 5 - 6 * k)) for k in range(3)])
    boss = cut(box(xp - 14, xp + 14, -BORE / 2 + 7.5, BORE / 2 - 7.5, ZC - 30, ZC + 30), box(xp - 20, xp + 20, -99, 99, ZC - 13, ZC + 13))            # 銷座：上下兩塊，中間讓連桿擺動
    piston = fuse(piston, boss.intersect(cyl_x(0, ZC, BORE / 2 - 1, xp - 30, xt)))
    piston = cut(piston, cyl_z(xp, 0, 9, ZC - 40, ZC + 40))
    out.append(("活塞", piston, "alu"))
    out.append(("活塞銷", cut(cyl_z(xp, 0, 9, ZC - 30, ZC + 30), cyl_z(xp, 0, 5, ZC - 31, ZC + 31)), "steel"))
    rings = compound(*[cut(cyl_x(0, ZC, BORE / 2, xt - 8.7 - 6 * k, xt - 6.8 - 6 * k), cyl_x(0, ZC, BORE / 2 - 3.6, xt - 9 - 6 * k, xt - 6 - 6 * k)) for k in range(3)])
    out.append(("活塞環（氣環 ×2、油環 ×1）", rings, "blackox"))
    out.append(("缸套", cut(cyl_x(0, ZC, BORE / 2 + 4.5, 96, X_DECK - GASKET), cyl_x(0, ZC, BORE / 2, 95, X_DECK + 1)), "darkgrey"))
    out.append(("汽缸墊片", cut(box(X_DECK - GASKET, X_DECK, -70, 70, ZC - 70, ZC + 70), cyl_x(0, ZC, BORE / 2 + 1.5, X_DECK - 2, X_DECK + 1), *[cyl_x(-62, ZC + dz, 9.3, X_DECK - 2, X_DECK + 1) for dz in (30, -30)],
                           *[cyl_x(sy * 62, ZC + sz * 62, 5.5, X_DECK - 2, X_DECK + 1) for sy in (-1, 1) for sz in (-1, 1)]), "copper"))
    for nm, dz, rv in (("進氣門", VZ, 14), ("排氣門", -VZ, 12.5)):
        v = fuse(cone((X_DECK + 0.5, 0, ZC + dz), (1, 0, 0), rv, 5, 6), cyl_x(0, ZC + dz, 3.5, X_DECK + 4, X_HEAD + 24))
        out.append((nm, v, "stainless"))
        sp = compound(*[cut(cyl_x(0, ZC + dz, 11, X_HEAD + 2 + 5 * k, X_HEAD + 4.4 + 5 * k), cyl_x(0, ZC + dz, 8.6, X_HEAD + 1 + 5 * k, X_HEAD + 5 + 5 * k)) for k in range(4)],
                      cut(cyl_x(0, ZC + dz, 12, X_HEAD + 20, X_HEAD + 23), cyl_x(0, ZC + dz, 3.6, X_HEAD + 19, X_HEAD + 24)))
        out.append((f"{nm}彈簧與彈簧座", sp, "zinc"))
        zr, zp = ZC + dz * 1.21, ZC + (30 if dz > 0 else -30)                                            # 搖臂高度、推桿高度
        out.append((f"{nm}搖臂", box(X_HEAD + 24.2, X_HEAD + 31, -67, 6, zr - 8, zr + 8), "steel"))
        out.append((f"{nm}推桿與挺桿", fuse(cyl_x(-62, zp, 3.5, 78, X_HEAD + 24), cyl_x(-62, zp, 6.5, 62, 84)), "steel"))
    cam = fuse(cyl_z(42, -62, 9, 60, 230), cyl_z(42, -62, 49.8, 86, 98), *[cyl_z(42 + 5, -62, 14, ZC + dz - 7, ZC + dz + 7) for dz in (30, -30)])
    out.append(("凸輪軸與正時齒輪", cam, "steel"))
    out.append(("曲軸正時齒輪", cut(cyl_z(0, 0, 24.9, 86, 98), cyl_z(0, 0, 20, 85, 99)), "steel"))
    for nm, z0 in (("下主軸承", 8), ("上主軸承", 226)):
        out.append((nm, cut(cyl_z(0, 0, 40, z0, z0 + 18), cyl_z(0, 0, 20, z0 - 1, z0 + 19)), "stainless"))
    fly = cut(fuse(cyl_z(0, 0, 122, 252, 288), cyl_z(0, 0, 128, 252, 262), *[cbox(0, 96, 291.5, 3, 44, 7).rotate(V(0, 0, 0), V(0, 0, 1), a) for a in range(0, 360, 30)]),
              cone((0, 0, 250), (0, 0, 1), 16, 12, 42), cut(cyl_z(0, 0, 108, 251, 276), cyl_z(0, 0, 40, 250, 277)))
    out.append(("飛輪（含風扇葉片、齒圈、磁鐵）", fly, "darkgrey"))
    stator = cut(cyl_z(0, 0, 100, 250, 266), cyl_z(0, 0, 48, 249, 267), *[cbox(0, 0, 258, 220, 10, 20).rotate(V(0, 0, 0), V(0, 0, 1), a) for a in range(0, 180, 30)])
    out.append(("發電線圈", stator, "copper"))
    out.append(("手拉啟動盤", cut(cyl_z(0, 0, 70, 312, 330), cyl_z(0, 0, 8, 311, 331)), "plastic"))
    out.append(("攪油齒輪（飛濺潤滑）", fuse(cyl_z(-60, -46, 14, 22, 40), cyl_z(-60, -46, 5, 40, 80)), "zinc"))
    out.append(("點火線圈（TCI）", cbox(134, 0, 274, 16, 36, 24).rotate(V(0, 0, 0), V(0, 0, 1), 110), "blackox"))
    return out
