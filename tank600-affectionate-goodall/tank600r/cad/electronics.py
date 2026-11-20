"""自主巡航用的電控、感測與電池零件：依實物外形與顏色建模。

每個函式回傳 (pieces, ports)：pieces = [(形狀, 材質鍵), ...]，本地座標以安裝面中心為原點、底面 z = 0；
ports = {名稱: 本地座標}，給線束接線用。尺寸取自各產品公開的外形規格（概略值，下單前以型錄為準）。
"""
import math

from geo import named, box, cbox, compound, cone, cut, cyl, cyl_x, cyl_y, cyl_z, fuse, hexprism, move, rbox, sphere


def _fins(x0, x1, y0, y1, z0, z1, n, axis="x", t=None):
    """散熱鰭片：在方塊頂面沿 axis 開 n-1 條槽。"""
    span = (y1 - y0) if axis == "x" else (x1 - x0)
    pitch = span / n
    t = t or pitch * 0.45
    slots = []
    for k in range(1, n):
        c = (y0 if axis == "x" else x0) + k * pitch
        slots.append(box(x0 - 1, x1 + 1, c - t / 2, c + t / 2, z0, z1 + 1) if axis == "x" else box(c - t / 2, c + t / 2, y0 - 1, y1 + 1, z0, z1 + 1))
    return slots


def jetson_orin_nano():
    """NVIDIA Jetson Orin Nano 開發套件：載板 100×79，模組上有帶風扇的散熱器，後緣一排 I/O。"""
    z = 8.0                                                # 載板底面高（銅柱）
    posts = compound(*[move(hexprism(5.5, z), x, y) for x in (-46, 46) for y in (-35.5, 35.5)])
    pcb = cut(rbox(-50, 50, -39.5, 39.5, z, z + 1.6, 3), *[cyl_z(x, y, 1.6, z - 1, z + 3) for x in (-46, 46) for y in (-35.5, 35.5)])
    som = box(-35, 34.6, -18, 27, z + 6.2, z + 7.4)        # SO-DIMM 模組板
    sock = box(-36, 36, -24, -18, z + 1.6, z + 7.4)
    hs = cut(box(-36, 36, -16, 28, z + 7.4, z + 22), *_fins(-36, 36, -16, 28, z + 12, z + 22, 13, "x"), cyl_z(0, 6, 21, z + 13, z + 23))
    fan = fuse(cut(cyl_z(0, 6, 20, z + 12, z + 21.5), cyl_z(0, 6, 18, z + 14, z + 22)), cyl_z(0, 6, 8, z + 12, z + 21),
               *[cbox(0, 6, z + 17, 34, 2.2, 5).rotate((0, 6, 0), (0, 6, 1), a) for a in range(0, 180, 36)])
    y = -39.5                                              # 後緣 I/O（由左至右）
    zt = z + 1.6
    silver = compound(box(-31, -13.5, y - 2, y + 14, zt, zt + 5.6),                 # DisplayPort
                      box(-10.5, 2.7, y - 2.5, y + 15, zt, zt + 15.6), box(5.2, 18.4, y - 2.5, y + 15, zt, zt + 15.6),   # USB-A 2×2
                      box(21, 37, y - 2.5, y + 19, zt, zt + 13.5),                  # RJ45
                      box(40, 49, y - 1.5, y + 6, zt, zt + 3.2))                    # USB-C
    black = compound(cut(box(-47, -37.5, y - 1, y + 13, zt, zt + 11), cyl_y(-42.2, zt + 6.5, 3.2, y - 2, y + 6)),      # DC 插座
                     box(-22, 29, 33.5, 38.6, zt, zt + 8.5),                        # 40 針排針座
                     box(-46, -32, 33.5, 38.6, zt, zt + 8.5), box(34, 44, 30, 36, zt, zt + 6),
                     *[box(x - 5, x + 5, 4, 14, zt, zt + 1.4) for x in (-44, 44)], box(-49, -41, -8, 0, zt, zt + 2.5))
    gold = compound(*[cbox(-20.7 + 2.54 * i, 36 + dy, zt + 10, 0.64, 0.64, 5) for i in range(20) for dy in (-1.27, 1.27)])
    cream = compound(box(-49.5, -44, -30, -13, zt, zt + 5.5), box(-49.5, -44, 14, 31, zt, zt + 5.5), box(38, 46, 20, 25, zt, zt + 5))   # CSI ×2、風扇座
    ports = {"dc": (-42.2, y - 6, zt + 6.5), "eth": (29, y - 6, zt + 7), "usb1": (-4, y - 6, zt + 11), "usb2": (-4, y - 6, zt + 4), "usb3": (11.8, y - 6, zt + 11),
             "usb4": (11.8, y - 6, zt + 4), "usbc": (44.5, y - 4, zt + 1.6)}
    return [(pcb, "pcbblack"), (posts, "brass"), (som, "pcb"), (sock, "plastic"), (hs, "anoblack"), (fan, "plastic"), (silver, "stainless"), (black, "plastic"),
            (gold, "gold"), (cream, "cream")], ports


def motor_driver():
    """48 V 無刷伺服驅動器 120×76×38：鋁散熱底座、藍色陽極上蓋、綠色插拔端子。"""
    base = cut(box(-60, 60, -38, 38, 0, 12), *[cyl_z(x, y, 2.3, -1, 13) for x in (-54, 54) for y in (-32, 32)], *[box(-61, 61, s * 38 - 3, s * 38 + 3, 4, 8) for s in (-1, 1)])
    cover = cut(rbox(-52, 52, -34, 34, 12, 38, 3), box(-53, -40, -30, 30, 26, 39), box(40, 53, -30, 30, 26, 39))
    term = compound(box(-52, -40, -26, 0, 12, 26), box(-52, -40, 4, 28, 12, 26), box(40, 52, -24, 24, 12, 26))
    screws = compound(*[cyl_z(-46, y, 1.8, 26, 27) for y in (-22, -15.5, -9, -2.5, 8, 16, 24)], *[cyl_z(46, -20 + 8 * i, 1.8, 26, 27) for i in range(6)])
    dsub = box(-15, 15, 34, 39, 16, 28)
    led = compound(cyl_z(-25, 20, 1.5, 38, 38.6), cyl_z(-19, 20, 1.5, 38, 38.6))
    label = box(-30, 30, -24, 6, 38, 38.4)
    ports = {"dc_p": (-46, -22, 27), "dc_n": (-46, -15.5, 27), "u": (-46, 8, 27), "v": (-46, 16, 27), "w": (-46, 24, 27), "sig": (0, 42, 22), "can": (46, 0, 27), "sto": (46, -20, 27)}
    return [(base, "alu"), (cover, "anoblue"), (term, "termgreen"), (screws, "stainless"), (dsub, "stainless"), (led, "green"), (label, "white")], ports


def dcdc(lx, ly, lz, label="48→24 V"):
    """隔離型 DC-DC 轉換器：擠型鋁殼、端子台。"""
    body = cut(box(-lx / 2, lx / 2, -ly / 2, ly / 2, 0, lz), *_fins(-lx / 2 + 14, lx / 2 - 14, -ly / 2, ly / 2, lz - 6, lz, 9, "x"))
    feet = compound(*[cut(box(s * lx / 2 - (10 if s > 0 else -0), s * lx / 2 + (0 if s > 0 else 10), -ly / 2 - 8, ly / 2 + 8, 0, 3), cyl_z(s * (lx / 2 - 5), t * (ly / 2 + 4), 2.2, -1, 4))
                      for s in (-1, 1) for t in (-1, 1)])
    term = compound(box(-lx / 2 - 0.5, -lx / 2 + 12, -ly / 2 + 6, ly / 2 - 6, 6, lz - 2), box(lx / 2 - 12, lx / 2 + 0.5, -ly / 2 + 6, ly / 2 - 6, 6, lz - 2))
    n = 2
    screws = compound(*[cyl_z(s * (lx / 2 - 6), -8 + 16 * i, 2.5, lz - 2, lz - 0.5) for s in (-1, 1) for i in range(n)])
    lab = box(-lx / 2 + 16, lx / 2 - 16, -ly / 2 - 0.3, -ly / 2, 6, lz - 8)
    ports = {"in_p": (-lx / 2 + 6, -8, lz), "in_n": (-lx / 2 + 6, 8, lz), "out_p": (lx / 2 - 6, -8, lz), "out_n": (lx / 2 - 6, 8, lz)}
    return [(body, "alu"), (feet, "alu"), (term, "plastic"), (screws, "stainless"), (lab, "label")], ports


def dcdc_din(w=40, d=113.5, label="48→24 V"):
    """DIN 軌式隔離型 DC-DC 轉換器（明緯 DDR 系列的外形）：寬 w（沿本地 Y，也是軌道方向）、高 125.2（沿本地 X）、深 d（Z）。原點在安裝板上、軌道中心。"""
    h, z0 = 125.2, 7.5
    rail = cut(box(-17.5, 17.5, -w / 2, w / 2, 0, z0), box(-12, 12, -w / 2 - 1, w / 2 + 1, 1, z0 + 1))
    body = cut(rbox(-h / 2, h / 2, -w / 2, w / 2, z0, z0 + d, 3, "|Y"), *[box(sx * h / 2 - 16 * (sx > 0), sx * h / 2 + 16 * (sx < 0), -w / 2 - 1, w / 2 + 1, z0 + d - 20, z0 + d + 1) for sx in (-1, 1)],
               *[box(-h / 2 + 22 + 5 * k, -h / 2 + 24 + 5 * k, -w / 2 - 1, -w / 2 + 1, z0 + 20, z0 + d - 30) for k in range(17)])
    term = compound(*[box(sx * (h / 2 - 16) - 16 * (sx < 0), sx * (h / 2 - 16) + 16 * (sx > 0), -w / 2 + 2, w / 2 - 2, z0 + d - 20, z0 + d - 6) for sx in (-1, 1)])
    n = max(2, int((w - 6) // 7.5))
    ys = [(-w / 2 + 5) + (w - 10) * k / (n - 1) for k in range(n)]
    screws = compound(*[cyl_z(sx * (h / 2 - 8), y, 2.4, z0 + d - 6, z0 + d - 4.5) for sx in (-1, 1) for y in ys])
    clip = box(-h / 2 - 3, -h / 2 + 10, -8, 8, z0 - 2, z0 + 6)
    lab = box(-30, 30, -w / 2 + 3, w / 2 - 3, z0 + d, z0 + d + 0.3)
    led = cyl_z(38, 0, 2, z0 + d, z0 + d + 1)
    zt = z0 + d - 5
    ports = {"in_p": (h / 2 - 8, ys[0], zt), "in_n": (h / 2 - 8, ys[1], zt), "out_p": (-h / 2 + 8, ys[0], zt), "out_n": (-h / 2 + 8, ys[1], zt)}
    return [(rail, "zinc"), (body, "grey"), (term, "plastic"), (screws, "stainless"), (clip, "plastic"), (lab, "label"), (led, "wgreen")], ports


def contactor():
    """主接觸器（EV200 類）：黑色圓筒本體、白色陶瓷座、兩支 M8 銅柱。"""
    body = fuse(cyl_z(0, 0, 27, 4, 58), cut(box(-39, 39, -20, 20, 0, 4), cyl_z(-33, 0, 2.7, -1, 5), cyl_z(33, 0, 2.7, -1, 5)))
    cer = cyl_z(0, 0, 21, 58, 66)
    studs = compound(*[fuse(cyl_z(x, 0, 4, 66, 84), move(hexprism(13, 6.5), x, 0, 68)) for x in (-11, 11)])
    coil = compound(cyl_x(-12, 14, 1.5, 27, 50), cyl_x(-12, 22, 1.5, 27, 50))
    ports = {"a": (-11, 0, 84), "b": (11, 0, 84), "coil": (50, -12, 18)}
    return [(body, "plastic"), (cer, "white"), (studs, "copper"), (coil, "wred")], ports


def anl_fuse():
    """ANL 保險絲座 110×44：黑色絕緣座、黃銅螺柱、透明護蓋。"""
    base = cut(box(-55, 55, -22, 22, 0, 12), cyl_z(-48, 0, 2.5, -1, 13), cyl_z(48, 0, 2.5, -1, 13))
    studs = compound(*[fuse(cyl_z(x, 0, 4, 12, 30), move(hexprism(13, 6.5), x, 0, 17)) for x in (-30, 30)])
    link = fuse(box(-40, 40, -9, 9, 12, 14.5), cbox(0, 0, 16, 30, 16, 5))
    cover = cut(rbox(-54, 54, -21, 21, 12, 36, 4), box(-52, 52, -19, 19, 11, 34))
    ports = {"a": (-30, 0, 30), "b": (30, 0, 30)}
    return [(base, "plastic"), (studs, "brass"), (link, "stainless"), (cover, "clear")], ports


def fuse_box():
    """六路片式保險絲盒 85×50：各色保險絲（10/15/20/5/30/7.5 A）。"""
    base = box(-42.5, 42.5, -25, 25, 0, 12)
    cols = ["estop", "blue", "label", "orange", "green", "plastic"]
    fuses = [(box(-33.5 + 12.5 * i, -28.5 + 12.5 * i, -9.5, 9.5, 12, 26), cols[i]) for i in range(6)]
    blades = compound(*[box(-32 + 12.5 * i, -30 + 12.5 * i, s * 22 - 3, s * 22 + 3, 12, 16) for i in range(6) for s in (-1, 1)], box(-40, 40, 17, 23, 12, 15))
    cover = cut(rbox(-42, 42, -24.5, 24.5, 12, 32, 3), box(-40.5, 40.5, -23, 23, 11, 30.5))
    ports = {"in": (-40, 20, 15), **{f"f{i + 1}": (-31 + 12.5 * i, -22, 16) for i in range(6)}}
    return [(base, "plastic"), *fuses, (blades, "brass"), (cover, "clear")], ports


def din_group(n_term=10):
    """DIN 軌道一段：端子台 ×n（灰、橘色把手）+ 安全繼電器（黃面板）。軌道沿 Y。"""
    ln = 5.2 * n_term + 22.5 + 30
    rail = cut(box(-17.5, 17.5, -ln / 2, ln / 2, 0, 7.5), box(-12, 12, -ln / 2 - 1, ln / 2 + 1, 1, 8), *[cbox(0, -ln / 2 + 12 + 25 * i, 0, 6, 15, 3) for i in range(int(ln // 25))])
    y0 = -ln / 2 + 8
    tb = compound(*[cut(box(-24, 24, y0 + 5.2 * i + 0.2, y0 + 5.2 * (i + 1), 2, 36), box(-25, 25, y0 + 5.2 * i, y0 + 5.2 * i + 5.3, 30, 37).cut(box(-14, 14, -999, 999, 0, 99))) for i in range(n_term)])
    lev = compound(*[box(s * 21 - 3, s * 21 + 3, y0 + 5.2 * i + 1, y0 + 5.2 * i + 4.4, 30, 39) for i in range(n_term) for s in (-1, 1)])
    stop = box(-22, 22, y0 - 7, y0, 2, 30)
    ys = y0 + 5.2 * n_term + 4
    relay = box(-40, 40, ys, ys + 22.5, 2, 70)
    face = box(-30, 30, ys - 0.3, ys + 22.8, 70, 70.6)
    rterm = compound(*[box(s * 34 - 6, s * 34 + 6, ys + 1, ys + 21.5, 62, 70.5) for s in (-1, 1)])
    leds = compound(*[cyl_z(-15 + 10 * i, ys + 11, 1.6, 70.6, 71.2) for i in range(4)])
    ports = {f"t{i + 1}": (21, y0 + 5.2 * i + 2.6, 39) for i in range(n_term)}
    ports.update({"sr_in": (-34, ys + 11, 70.5), "sr_out": (34, ys + 11, 70.5)})
    return [(rail, "zinc"), (tb, "grey"), (lev, "orange"), (stop, "plastic"), (relay, "grey"), (face, "yellow"), (rterm, "termgreen"), (leds, "green")], ports


def router():
    """無線模組 100×65×24：白色機殼、兩個 SMA 天線座、網路埠。"""
    body = rbox(-50, 50, -32.5, 32.5, 0, 24, 5)
    stripe = box(-50.3, 50.3, -20, 20, 9, 12)
    sma = compound(*[cyl_y(x, 14, 3.2, 32.5, 44) for x in (-36, 36)])
    rj = compound(*[box(-24 + 17 * i, -9 + 17 * i, 26, 33.5, 4, 17) for i in range(3)])
    leds = compound(*[cyl_z(-30 + 8 * i, -22, 1.2, 24, 24.5) for i in range(5)])
    ports = {"ant1": (-36, 44, 14), "ant2": (36, 44, 14), "lan1": (-16.5, 36, 10), "lan2": (0.5, 36, 10), "lan3": (17.5, 36, 10), "dc": (44, 36, 8)}
    return [(body, "white"), (stripe, "blue"), (sma, "gold"), (rj, "stainless"), (leds, "green")], ports


def lidar_box():
    """光達介面盒 89×51×25：黑色盒、網路埠、電源座。"""
    body = rbox(-44.5, 44.5, -25.5, 25.5, 0, 25, 3)
    rj = box(-38, -22, 20, 26.5, 5, 19)
    jack = cyl_y(0, 12, 5, 25.5, 30)
    gland = fuse(cyl_x(0, 12, 6, 44.5, 58), move(hexprism(15, 5, "x"), 44.5, 0, 12))
    lab = box(-30, 30, -15, 15, 25, 25.4)
    ports = {"eth": (-30, 30, 12), "dc": (0, 32, 12), "lidar": (58, 0, 12)}
    return [(body, "anoblack"), (rj, "stainless"), (jack, "plastic"), (gland, "grey"), (lab, "white")], ports


def imu():
    """慣性量測單元 57×42×23.5：橘色陽極鋁殼、圓形接頭。"""
    base = cut(box(-28.5, 28.5, -21, 21, 0, 3), *[cyl_z(x, y, 1.6, -1, 4) for x in (-25, 25) for y in (-17.5, 17.5)])
    body = rbox(-23, 23, -21, 21, 3, 23.5, 3)
    conn = fuse(cyl_x(0, 11, 5.5, 23, 34), move(hexprism(12, 3, "x"), 23, 0, 11))
    lab = box(-14, 14, -12, 12, 23.5, 23.9)
    return [(base, "anoorange"), (body, "anoorange"), (conn, "stainless"), (lab, "white")], {"usb": (34, 0, 11)}


def rc_receiver():
    """遙控接收機 Futaba R7008SB 47.3×24.9×14.3（保留人工接管與遠端急停）。"""
    body = rbox(-23.65, 23.65, -12.45, 12.45, 0, 14.3, 2)
    pins = box(16.5, 24.5, -10, 10, 3, 12)
    ant = compound(cyl((-23.6, -8, 10), (-1, 0, 0.6), 0.8, 60), cyl((-23.6, 8, 10), (-1, 0, 0.6), 0.8, 60))
    lab = box(-16, 12, -10, 10, 14.3, 14.7)
    return [(body, "blue"), (pins, "plastic"), (ant, "wgrey"), (lab, "label")], {"sig": (24.5, 0, 8)}


def can_adapter():
    """USB-CAN 轉接器 60×34×16。"""
    body = rbox(-30, 30, -17, 17, 0, 16, 3)
    db9 = box(30, 36, -15.5, 15.5, 2, 14)
    cable = cyl_x(0, 8, 2.5, -42, -30)
    return [(body, "grey"), (db9, "stainless"), (cable, "wblack")], {"usb": (-42, 0, 8), "can": (36, 0, 8)}


def precharge():
    """預充電：鋁殼電阻 50 W + 小繼電器。"""
    res = cut(box(-25, 25, -14, 14, 0, 16), *_fins(-25, 25, -14, 14, 10, 16, 6, "x"))
    lugs = compound(box(-34, -25, -3, 3, 6, 8), box(25, 34, -3, 3, 6, 8))
    relay = box(-14, 14, 20, 48, 0, 26)
    rpins = compound(*[cyl_z(x, y, 1.5, 26, 31) for x in (-8, 8) for y in (26, 42)])
    return [(res, "gold"), (lugs, "stainless"), (relay, "blue"), (rpins, "brass")], {"a": (-34, 0, 7), "b": (34, 0, 7), "coil": (8, 42, 31)}


def relay_module():
    """推桿換向繼電器模組 70×50：兩組雙刀雙擲繼電器（左右推桿升／降），綠色 PCB、藍色繼電器。"""
    pcb = cut(box(-35, 35, -25, 25, 5, 6.6), *[cyl_z(x, y, 1.6, 4, 8) for x in (-31, 31) for y in (-21, 21)])
    posts = compound(*[cyl_z(x, y, 2.5, 0, 5) for x in (-31, 31) for y in (-21, 21)])
    relays = compound(*[box(x - 9.5, x + 9.5, -6, 23, 6.6, 22) for x in (-22, 0, 22)][:2], box(13, 31, -6, 23, 6.6, 22))
    term = compound(box(-33, 3, -24, -12, 6.6, 17), box(7, 33, -24, -12, 6.6, 17))
    led = compound(*[cyl_z(x, -8, 1.3, 6.6, 8) for x in (-22, 0, 22)])
    ports = {"in": (-25, -18, 17), "out_l": (-8, -18, 17), "out_r": (20, -18, 17), "ctl": (30, 0, 8)}
    return [(pcb, "pcb"), (posts, "brass"), (relays, "blue"), (term, "termgreen"), (led, "estop")], ports


def control_box(lx=300, ly=544, h_base=108, h_lid=48):
    """電控箱：灰色聚碳酸酯底座 + 透明上蓋 + 鋁安裝板；側面電纜固定頭。原點在底面中心。"""
    base = cut(rbox(-lx / 2, lx / 2, -ly / 2, ly / 2, 0, h_base, 14), rbox(-lx / 2 + 4, lx / 2 - 4, -ly / 2 + 4, ly / 2 - 4, 4, h_base + 1, 10))
    lid = cut(rbox(-lx / 2, lx / 2, -ly / 2, ly / 2, h_base, h_base + h_lid, 14), rbox(-lx / 2 + 3, lx / 2 - 3, -ly / 2 + 3, ly / 2 - 3, h_base - 1, h_base + h_lid - 3, 11))
    plate = cut(box(-lx / 2 + 8, lx / 2 - 8, -ly / 2 + 8, ly / 2 - 8, 12, 15), *[cyl_z(x, y, 2.5, 11, 16) for x in (-lx / 2 + 16, lx / 2 - 16) for y in (-ly / 2 + 16, 0, ly / 2 - 16)])
    posts = compound(*[cyl_z(x, y, 5, 4, 12) for x in (-lx / 2 + 16, lx / 2 - 16) for y in (-ly / 2 + 16, 0, ly / 2 - 16)])
    screws = compound(*[cyl_z(x, y, 4, h_base + h_lid - 1, h_base + h_lid + 2) for x in (-lx / 2 + 9, lx / 2 - 9) for y in (-ly / 2 + 9, ly / 2 - 9)])
    glands = []
    gp = {}
    for i, (side, x) in enumerate([(1, -90), (1, -30), (1, 30), (1, 90), (-1, -90), (-1, -30), (-1, 30), (-1, 90)]):
        y = side * ly / 2
        glands.append(fuse(cyl((x, y - side * 2, 60), (0, side, 0), 8, 6), move(hexprism(22, 6, "y"), x, y + (4 if side > 0 else -10), 60), cyl((x, y + side * 10, 60), (0, side, 0), 9, 14)))
        gp[f"g{i}"] = (x, y + side * 24, 60)
    for i, y in enumerate((-180, -60, 60, 180)):       # 前壁（+X）四個
        glands.append(fuse(cyl((lx / 2 - 2, y, 60), (1, 0, 0), 8, 6), move(hexprism(22, 6, "x"), lx / 2 + 4, y, 60), cyl((lx / 2 + 10, y, 60), (1, 0, 0), 9, 14)))
        gp[f"f{i}"] = (lx / 2 + 24, y, 60)
    return [(base, "grey"), (lid, "clear"), (plate, "alu"), (posts, "brass"), (screws, "stainless"), (compound(*glands), "grey")], gp


def panel_controls():
    """後面板操作件（本地：面板在 x = 0、朝 -X）：急停、鑰匙開關、啟動鈕、電量錶、充電座。"""
    es = [(cut(box(-3, 0, -36, 36, -36, 36), cyl_x(0, 0, 11, -4, 1)), "yellow"), (fuse(cyl_x(0, 0, 11, -22, -3), cyl_x(0, 0, 20, -38, -22)), "estop")]
    key = [(fuse(cyl_x(-70, 0, 14, -4, 0), cyl_x(-70, 0, 9, -16, -4)), "stainless"), (cbox(-24, -70, 0, 16, 3, 14), "plastic")]
    btn = [(cyl_x(70, 0, 14, -4, 0), "stainless"), (cyl_x(70, 0, 10, -10, -4), "green")]
    meter = [(box(-5, 0, 100, 152, -15, 15), "plastic"), (box(-5.5, -5, 104, 148, -11, 11), "blue")]
    chg = [(fuse(cyl_x(-130, 0, 16, -8, 0), move(hexprism(36, 4, "x"), -4, -130, 0)), "plastic"), (cyl_x(-130, 0, 11, -14, -8), "anoorange")]
    pieces = es + key + btn + meter + chg
    return pieces, {"estop": (4, 0, 0), "key": (4, -70, 0), "start": (4, 70, 0), "meter": (4, 126, 0), "charge": (4, -130, 0)}


# ------------------------------------------------------------------ 感測器
def vlp16():
    """Velodyne VLP-16 光達：Ø103.3×71.7，上下鋁殼、中段深色光學窗，後下方出線。"""
    bot = fuse(cyl_z(0, 0, 51.65, 0, 15), cyl_z(0, 0, 48, 15, 19))
    win = cyl_z(0, 0, 49.5, 19, 53)
    top = fuse(cyl_z(0, 0, 51.65, 53, 68), cone((0, 0, 68), (0, 0, 1), 51.65, 47, 3.7))
    gland = fuse(cyl((-51, 0, 10), (-1, 0, 0), 6, 14), move(hexprism(15, 4, "x"), -55.5, 0, 10))
    lab = box(-20, 20, -51.9, -51, 3, 12)
    return [(bot, "alu"), (win, "glass"), (top, "alu"), (gland, "anoblack"), (lab, "white")], {"cable": (-66, 0, 10)}


def zed2():
    """Stereolabs ZED 2 雙目相機 175×30×33：鋁殼、黑色前面板、基線 120 的兩顆鏡頭（朝 +X）。"""
    body = rbox(-16.5, 13.5, -87.5, 87.5, 0, 30, 9, "|X")
    face = cut(rbox(13.5, 15, -86, 86, 1.5, 28.5, 8, "|X"), *[cyl_x(y, 15, 8.5, 13, 16) for y in (-60, 60)])
    lens = compound(*[fuse(cyl_x(y, 15, 8.5, 12.5, 15.6), cyl_x(y, 15, 5, 15.6, 16.6)) for y in (-60, 60)], *[cyl_x(y, 15, 2.2, 14.8, 15.4) for y in (-22, 0, 22)])
    foot = fuse(box(-10, 8, -14, 14, -4, 0))
    cable = fuse(cyl_x(70, 15, 4, -24, -16.5), cyl_x(70, 15, 6, -19, -16.5))
    return [(body, "alucast"), (face, "glass"), (lens, "lens"), (foot, "anoblack"), (cable, "wblack")], {"usb": (-24, 70, 15)}


def antenna():
    """2.4／5 GHz 全向鞭狀天線，長 195，SMA 穿板座。"""
    base = fuse(cyl_z(0, 0, 4, -8, 6), move(hexprism(8, 4), 0, 0, 0))
    whip = fuse(cyl_z(0, 0, 6.5, 6, 30), cone((0, 0, 30), (0, 0, 1), 6.5, 4, 150), cyl_z(0, 0, 4, 180, 195))
    return [(base, "gold"), (whip, "plastic")], {"sma": (0, 0, -8)}


def beacon(pole=250):
    """警示燈：鋁桿 + 黑色底座 + 琥珀色燈罩。"""
    p = cyl_z(0, 0, 10, 0, pole)
    base = fuse(cyl_z(0, 0, 36, pole, pole + 24), cyl_z(0, 0, 14, pole - 6, pole))
    dome = fuse(cyl_z(0, 0, 31, pole + 24, pole + 60), sphere((0, 0, pole + 60), 31).cut(box(-40, 40, -40, 40, pole + 20, pole + 60)))
    return [(p, "alu"), (base, "plastic"), (dome, "amber")], {"dc": (0, 0, 20)}


def led_bar(ln=300):
    """12 V LED 燈條：鋁殼 + 乳白擴散罩（朝 +X）。"""
    body = cut(box(-10, 8, -ln / 2, ln / 2, 0, 22), *[box(-11, -6, -ln / 2 - 1, ln / 2 + 1, 5 + 6 * k, 8 + 6 * k) for k in range(3)])
    lens = rbox(8, 12, -ln / 2 + 6, ln / 2 - 6, 3, 19, 1.5, "|X")
    ends = compound(box(-10, 12, -ln / 2 - 4, -ln / 2, 0, 22), box(-10, 12, ln / 2, ln / 2 + 4, 0, 22))
    return [(body, "alu"), (lens, "ledwhite"), (ends, "plastic")], {"dc": (-10, -ln / 2 + 20, 11)}


# ------------------------------------------------------------------ 電池與大電流元件
def battery_lfp_100ah(lx=166, ly=444, lz=287):
    """48 V 100 Ah 磷酸鐵鋰電池組（16S，約 5.1 kWh）：16 顆 105 Ah 方形電芯側放 2 層 × 2 排 × 4 顆，含 BMS。原點在底面中心。"""
    case = cut(box(-lx / 2, lx / 2, -ly / 2, ly / 2, 0, lz - 4), box(-lx / 2 + 2.5, lx / 2 - 2.5, -ly / 2 + 2.5, ly / 2 - 2.5, 2.5, lz))
    lid = fuse(box(-lx / 2 - 2, lx / 2 + 2, -ly / 2 - 2, ly / 2 + 2, lz - 4, lz), cut(box(-12, 12, -70, 70, lz, lz + 12), box(-13, 13, -58, 58, lz - 1, lz + 7)))
    cw, ct, ch = 130.3, 36.35, 200.5                       # 電芯：寬 × 厚 × 高（高沿 Y）
    cells, terms, bus = [], [], []
    for layer in range(2):
        for col in (-1, 1):
            for k in range(4):
                cx = -1.5 * ct + k * ct
                cz = 8 + layer * (cw + 2) + cw / 2
                y0, y1 = (0.5, ch + 0.5) if col > 0 else (-ch - 0.5, -0.5)
                cells.append(box(cx - ct / 2 + 0.3, cx + ct / 2 - 0.3, y0, y1, cz - cw / 2, cz + cw / 2))
                ye = y1 if col > 0 else y0
                for dz in (-40, 40):
                    terms.append(cyl((cx, ye, cz + dz), (0, col, 0), 9, 4))
            for k in range(3):                              # 串聯銅排
                cx = -1.5 * ct + k * ct + ct / 2
                cz = 8 + layer * (cw + 2) + cw / 2 + (40 if k % 2 == 0 else -40)
                ye = (ch + 4.5) if col > 0 else (-ch - 6.5)
                bus.append(box(cx - ct / 2 - 6, cx + ct / 2 + 6, ye, ye + 2, cz - 9, cz + 9))
    bms = box(-60, 60, -150, 150, lz - 18, lz - 16)
    fets = cut(box(-50, 50, -130, -40, lz - 16, lz - 6), *_fins(-50, 50, -130, -40, lz - 12, lz - 6, 10, "x"))
    disp = box(lx / 2 + 2, lx / 2 + 3, -40, 40, lz - 60, lz - 25)
    tpos = fuse(cyl_y(-40, lz - 40, 9, ly / 2, ly / 2 + 10), cyl_y(-40, lz - 40, 13, ly / 2 + 2, ly / 2 + 6))
    tneg = fuse(cyl_y(40, lz - 40, 9, ly / 2, ly / 2 + 10), cyl_y(40, lz - 40, 13, ly / 2 + 2, ly / 2 + 6))
    ports = {"pos": (-40, ly / 2 + 10, lz - 40), "neg": (40, ly / 2 + 10, lz - 40), "bms": (0, ly / 2, lz - 80)}
    return [(case, "blue"), (lid, "blue"), (compound(*cells), "cellblue"), (compound(*terms), "alu"), (compound(*bus), "copper"), (bms, "pcb"), (fets, "anoblack"),
            (disp, "glass"), (tpos, "wred"), (tneg, "wblack")], ports


def battery_lfp_20ah(lx=166, ly=200, lz=150):
    """48 V 20 Ah 緩衝電池組（汽油款行走用）：鋁殼、提把、兩個極柱。"""
    case = rbox(-lx / 2, lx / 2, -ly / 2, ly / 2, 0, lz, 6)
    band = compound(box(-lx / 2 - 0.5, lx / 2 + 0.5, -ly / 2 - 0.5, ly / 2 + 0.5, 50, 100).cut(box(-lx / 2 + 0.5, lx / 2 - 0.5, -ly / 2 + 0.5, ly / 2 - 0.5, 40, 110)))
    handle = cut(box(-10, 10, -50, 50, lz, lz + 20), box(-11, 11, -40, 40, lz - 1, lz + 14))
    tpos = fuse(cyl_z(-50, -60, 8, lz, lz + 14), cyl_z(-50, -60, 12, lz + 2, lz + 7))
    tneg = fuse(cyl_z(-50, 60, 8, lz, lz + 14), cyl_z(-50, 60, 12, lz + 2, lz + 7))
    disp = box(lx / 2, lx / 2 + 1, -30, 30, lz - 50, lz - 25)
    return [(case, "alu"), (band, "blue"), (handle, "plastic"), (tpos, "wred"), (tneg, "wblack"), (disp, "glass")], {"pos": (-50, -60, lz + 14), "neg": (-50, 60, lz + 14)}


def battery_12v():
    """12 V 9 Ah 啟動電池 150×87×105（汽油款啟動馬達用）。"""
    case = rbox(-43.5, 43.5, -75, 75, 0, 92, 4)
    lid = rbox(-43.5, 43.5, -75, 75, 92, 100, 4)
    caps = compound(*[cyl_z(0, -50 + 20 * i, 6, 100, 102) for i in range(6)])
    tpos = fuse(box(25, 41, -73, -57, 100, 106), cyl_z(33, -65, 4, 106, 110))
    tneg = fuse(box(25, 41, 57, 73, 100, 106), cyl_z(33, 65, 4, 106, 110))
    lab = box(-43.9, -43.5, -55, 55, 25, 75)
    return [(case, "plastic"), (lid, "white"), (caps, "yellow"), (tpos, "wred"), (tneg, "wblack"), (lab, "label")], {"pos": (33, -65, 110), "neg": (33, 65, 110)}


def power_controller(lx=150, ly=100, lz=50, col="anoblack"):
    """大電流控制器（電動款刀盤馬達控制器／汽油款升壓充電器）：鰭片鋁底座 + 上蓋 + 銅柱。"""
    base = cut(box(-lx / 2, lx / 2, -ly / 2, ly / 2, 0, 16), *_fins(-lx / 2, lx / 2, -ly / 2, ly / 2, 0, 9, 14, "x"), *[cyl_z(x, y, 3, -1, 17) for x in (-lx / 2 + 8, lx / 2 - 8) for y in (-ly / 2 + 8, ly / 2 - 8)])
    cover = rbox(-lx / 2 + 14, lx / 2 - 14, -ly / 2 + 4, ly / 2 - 4, 16, lz, 4)
    studs = compound(*[fuse(cyl_z(-lx / 2 + 30 + 22 * i, ly / 2 - 16, 4, lz, lz + 12), move(hexprism(13, 5), -lx / 2 + 30 + 22 * i, ly / 2 - 16, lz + 2)) for i in range(5)])
    sig = box(-lx / 2 + 24, -lx / 2 + 60, -ly / 2 + 8, -ly / 2 + 20, lz, lz + 10)
    lab = box(-30, 40, -20, 12, lz, lz + 0.4)
    ports = {**{n: (-lx / 2 + 30 + 22 * i, ly / 2 - 16, lz + 12) for i, n in enumerate(("bp", "bn", "u", "v", "w"))}, "sig": (-lx / 2 + 42, -ly / 2 + 14, lz + 10)}
    return [(base, "alu"), (cover, col), (studs, "copper"), (sig, "plastic"), (lab, "label")], ports


def blade_motor():
    """電動款刀盤馬達：48 V 1.5 kW 無刷外殼鰭片馬達，立式直結刀軸。原點在安裝面中心。"""
    flange = cut(cyl_z(0, 0, 95, 0, 10), *[cyl_z(80 * math.cos(a), 80 * math.sin(a), 4.5, -1, 11) for a in (0.785, 2.356, 3.927, 5.498)])
    body = cyl_z(0, 0, 76, 10, 118)
    fins = fuse(*[cut(cyl_z(0, 0, 82, 16 + 9 * k, 20 + 9 * k), cyl_z(0, 0, 75, 15, 120)) for k in range(11)])
    cap = fuse(cyl_z(0, 0, 70, 118, 134), cyl_z(0, 0, 34, 134, 150))
    gland = fuse(cyl((60, 0, 100), (1, 0, 0), 9, 34), move(hexprism(24, 6, "x"), 84, 0, 100))
    shaft = cyl_z(0, 0, 11.1, -60, 0)
    lab = cut(cyl_z(0, 0, 76.4, 60, 90), cyl_z(0, 0, 76, 59, 91), box(-99, 99, -99, 20, 0, 200))
    return [(flange, "alu"), (body, "alu"), (fins, "alu"), (cap, "anoblue"), (gland, "grey"), (shaft, "steel"), (lab, "label")], {"pwr": (94, 0, 100)}


# ------------------------------------------------------------------ 組成零件的名稱（給設計圖冊的「組成圖」）
# 每個組件函式回傳的實體依序取名；有些再加「只畫在組成圖上」的內部零件（不進 3D 模型）。
# 內部構造是依這類產品的一般做法畫的，不是原廠內部圖；外形尺寸以選定型號的型錄為準。
def _imu_inside():
    pcb = cut(box(-20, 20, -18, 18, 8, 9.6), *[cyl_z(x, y, 1.1, 7, 11) for x in (-17, 17) for y in (-15, 15)])
    return [("主電路板", "4 層板，感測融合處理器", 1, pcb, (0, 0, 8)), ("MEMS 慣性感測模組", "三軸陀螺儀＋三軸加速度計", 1, box(-8, 8, -8, 8, 9.6, 12.6), (0, 0, 16)),
            ("磁力計", "三軸", 1, box(10, 16, -3, 3, 9.6, 11.2), (0, 0, 16)), ("板端接頭", "接圓形接頭的軟排線", 1, box(13, 19, 8, 15, 9.6, 14), (0, 0, 16)),
            ("電路板螺絲", "M2×6", 4, compound(*[cyl_z(x, y, 1.8, 9.6, 11.4) for x in (-17, 17) for y in (-15, 15)]), (0, 0, 26))]


_UP = lambda dz: (0, 0, dz)
_SUB = {
    "jetson_orin_nano": [("載板", "100×79，參考載板", 1, _UP(0)), ("六角銅柱", "M2.5×8", 4, _UP(-12)), ("運算模組", "Jetson Orin Nano 8 GB（SO-DIMM 260 針）", 1, _UP(20)),
                         ("SO-DIMM 插槽", "260 針", 1, _UP(8)), ("散熱器", "鋁擠型鰭片", 1, _UP(40)), ("風扇", "5 V PWM", 1, _UP(58)),
                         [("DisplayPort 接頭", "", 1, (0, -20, 0)), ("USB 3.2 Type-A 雙層接頭", "", 1, (0, -20, 0)), ("USB 3.2 Type-A 雙層接頭", "", 1, (0, -20, 0)), ("RJ45 網路接頭", "GbE", 1, (0, -20, 0)),
                          ("USB Type-C 接頭", "", 1, (0, -20, 0))],
                         [("DC 電源插座", "5.5×2.5 mm", 1, (0, -20, 0)), ("40 針擴充排針座", "2.54 mm 2×20", 1, (0, 16, 0)), ("12 針按鍵排針座", "", 1, (0, 16, 0)), ("板上小接頭", "CAN、M.2 固定座等", 1, (0, 16, 0)),
                          ("板上小接頭", "", 1, (14, 0, 0)), ("板上小接頭", "", 1, (-14, 0, 0)), ("板上小接頭", "", 1, (-14, 0, 0))],
                         ("40 針排針", "2×20", 1, (0, 16, 10)), [("CSI 相機接頭", "22 針", 1, (-16, 0, 0)), ("CSI 相機接頭", "22 針", 1, (-16, 0, 0)), ("風扇接頭", "4 針", 1, (14, 0, 0))]],
    "motor_driver": [("散熱底座", "鋁", 1, _UP(-14)), ("上蓋", "藍色陽極鋁", 1, _UP(22)), ("插拔式端子", "動力與控制", 1, (0, -18, 0)), ("固定螺絲", "", 1, _UP(34)), ("D-sub 接頭", "編碼器／通訊", 1, (0, 18, 0)), ("狀態燈", "", 1, _UP(30)),
                     ("銘牌", "", 1, _UP(30))],
    "dcdc_din": [("DIN 軌道", "35×7.5", 1, _UP(-14)), ("外殼", "鋁＋塑膠", 1), ("端子台", "輸入在下、輸出在上", 1, _UP(14)), ("端子螺絲", "", 1, _UP(22)), ("軌道卡扣", "", 1, (-14, 0, 0)), ("銘牌", "", 1, _UP(10)), ("指示燈", "DC OK", 1, _UP(10))],
    "dcdc": [("鋁擠型外殼", "灌膠", 1), ("安裝腳", "", 1, _UP(-10)), ("端子台", "輸入／輸出", 1, (0, -14, 0)), ("端子螺絲", "", 1, (0, -14, 10)), ("銘牌", "", 1, _UP(10))],
    "contactor": [("本體", "密封式直流接觸器", 1), ("陶瓷座", "", 1, _UP(14)), ("主接點螺柱", "M8 銅", 2, _UP(30)), ("線圈引線", "", 1, (0, 16, 0))],
    "anl_fuse": [("絕緣座", "", 1), ("螺柱", "M8 黃銅", 2, _UP(10)), ("ANL 保險絲片", "", 1, _UP(22)), ("透明護蓋", "", 1, _UP(40))],
    "fuse_box": ["底座"] + [("片式保險絲", "ATO／ATC", 1, _UP(16))] * 6 + [("插片端子與正極排", "黃銅", 1, _UP(6)), ("透明護蓋", "", 1, _UP(36))],
    "din_group": [("DIN 軌道", "35×7.5", 1, _UP(-12)), ("彈片式端子台", "5.2 mm 寬", 1), ("端子把手", "", 1, _UP(10)), ("端板與固定座", "", 1, (0, -14, 0)), ("安全繼電器", "雙通道 24 V", 1, (0, 16, 0)), ("安全繼電器面板", "", 1, (0, 16, 12)),
                  ("安全繼電器端子", "", 1, (0, 16, 20)), ("狀態燈", "", 1, (0, 16, 26))],
    "router": [("機殼", "", 1), ("飾條", "", 1, _UP(8)), ("SMA 天線座", "", 2, (-16, 0, 0)), ("RJ45 網路埠", "", 1, (16, 0, 0)), ("狀態燈", "", 1, _UP(8))],
    "lidar_box": [("盒體", "黑色陽極鋁", 1), ("RJ45 網路埠", "", 1, (-14, 0, 0)), ("電源座", "", 1, (-14, 0, 0)), ("光達纜線固定頭", "", 1, (14, 0, 0)), ("銘牌", "", 1, _UP(10))],
    "imu": [("底座", "鋁，4×Ø3.2 安裝孔", 1, _UP(-14)), ("上蓋", "橘色陽極鋁", 1, _UP(34)), ("圓形接頭", "9 針推拉式", 1, (18, 0, 0)), ("銘牌", "", 1, _UP(44))],
    "rc_receiver": [("機殼", "", 1), ("排針", "各通道 3 針", 1, (-12, 0, 0)), ("天線", "2 條", 1, (14, 0, 0)), ("標籤", "", 1, _UP(8))],
    "can_adapter": [("機殼", "", 1), ("D-sub 9 針接頭", "CAN", 1, (16, 0, 0)), ("USB 線", "", 1, (-16, 0, 0))],
    "precharge": [("鋁殼電阻", "100 Ω 50 W", 1), ("電阻接線片", "", 1, _UP(10)), ("繼電器", "24 V 線圈", 1, (0, 14, 0)), ("繼電器接腳", "", 1, (0, 14, -8))],
    "relay_module": [("電路板", "", 1), ("銅柱", "M3×5", 1, _UP(-10)), ("繼電器", "雙刀雙擲 24 V", 1, _UP(16)), ("螺絲端子", "", 1, (0, -12, 0)), ("指示燈", "", 1, _UP(8))],
    "control_box": [("底座", "聚碳酸酯", 1), ("透明上蓋", "聚碳酸酯", 1, _UP(90)), ("安裝板", "A5052 t3", 1, _UP(40)), ("安裝板支柱", "", 1, _UP(20)), ("上蓋螺絲", "不鏽鋼", 4, _UP(120)), ("電纜固定頭", "M20", 12)],
    "panel_controls": [("急停警示牌", "黃", 1, (8, 0, 0)), ("急停開關", "Ø40 蘑菇頭，2 常閉", 1, (-16, 0, 0)), ("鑰匙開關", "兩段", 1, (-12, 0, 0)), ("鑰匙", "", 1, (-26, 0, 0)), ("啟動鈕座", "Ø22", 1), ("啟動鈕", "綠", 1, (-12, 0, 0)),
                       ("電量錶", "48 V", 1), ("電量錶顯示幕", "", 1, (-10, 0, 0)), ("充電座", "", 1), ("充電座防塵蓋", "", 1, (-14, 0, 0))],
    "vlp16": [("下殼", "鋁，底部 1/4-20 螺孔", 1, _UP(-16)), ("光學窗", "紅外線穿透", 1), ("上殼", "鋁", 1, _UP(16)), ("纜線固定頭", "", 1, (-14, 0, -16)), ("銘牌", "", 1, _UP(24))],
    "zed2": [("機殼", "鋁", 1), ("前面板", "", 1, (10, 0, 0)), ("鏡頭", "基線 120", 2, (20, 0, 0)), ("安裝座", "1/4-20", 1, _UP(-12)), ("USB 3.0 線", "", 1, (-12, 0, 0))],
    "antenna": [("SMA 穿板座", "", 1, _UP(-10)), ("鞭狀天線", "2.4／5 GHz", 1, _UP(10))],
    "beacon": [("立桿", "鋁", 1, _UP(-20)), ("底座", "", 1), ("燈罩", "琥珀色", 1, _UP(20))],
    "led_bar": [("鋁殼", "", 1), ("擴散罩", "", 1, (12, 0, 0)), ("端蓋", "", 2)],
    "battery_lfp_100ah": [("外殼", "鋼板烤漆", 1), ("上蓋", "", 1, _UP(140)), ("方形電芯", "磷酸鐵鋰 3.2 V 105 Ah", 16, _UP(40)), ("電芯極柱", "", 1, _UP(50)), ("串接銅排", "", 1, _UP(70)), ("BMS 保護板", "16S 100 A", 1, _UP(100)),
                          ("BMS 功率元件與散熱片", "", 1, _UP(110)), ("顯示幕", "", 1, _UP(150)), ("正極端子", "M8", 1, _UP(170)), ("負極端子", "M8", 1, _UP(170))],
    "battery_lfp_20ah": [("鋁殼", "", 1), ("束帶", "", 1), ("提把", "", 1, _UP(20)), ("正極端子", "", 1, _UP(20)), ("負極端子", "", 1, _UP(20)), ("電量顯示", "", 1, (-10, 0, 0))],
    "battery_12v": [("電槽", "", 1), ("上蓋", "", 1, _UP(14)), ("注液蓋條", "", 1, _UP(24)), ("正極端子", "", 1, _UP(24)), ("負極端子", "", 1, _UP(24)), ("標籤", "", 1, (10, 0, 0))],
    "power_controller": [("鰭片底座", "鋁", 1, _UP(-14)), ("上蓋", "", 1, _UP(16)), ("動力螺柱", "銅", 1, _UP(30)), ("訊號接頭", "", 1, (0, 14, 0)), ("銘牌", "", 1, _UP(24))],
    "blade_motor": [("安裝法蘭", "Ø190", 1, _UP(-20)), ("機殼", "鋁", 1), ("散熱鰭片", "", 1), ("後蓋", "", 1, _UP(40)), ("出線固定頭", "", 1, (16, 0, 0)), ("出力軸", "Ø22.2×60", 1, _UP(-70)), ("銘牌", "", 1, (10, 0, 0))],
}
_EXTRA = {"imu": _imu_inside}


def _wrap(fn, subs, extra):
    def f(*a, **k):
        pieces, ports = fn(*a, **k)
        return named(pieces, subs, extra() if extra else ()), ports
    f.__doc__, f.__name__ = fn.__doc__, fn.__name__
    return f


for _n, _s in _SUB.items():
    globals()[_n] = _wrap(globals()[_n], _s, _EXTRA.get(_n))
