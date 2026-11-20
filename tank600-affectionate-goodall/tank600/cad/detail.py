"""TANK600 零件細部設計：每一種零件（零件表的一項）一個定義，給零件圖用。

總組立模型（tank600.py）是由照片反推的外形，零件都是沒有倒角、圓角的方塊與圓柱。
這裡在同樣的外形與安裝位置上補齊製造需要的細節：倒角、圓角、階梯直徑、軸承座、扣環槽、鍵槽、螺孔、配合公差、材質與表面處理。
這些細節是參考設計（依一般機械設計慣例訂的），不是原廠圖面的數值。

每個定義回傳 (實體, 規格)。實體用零件自己的座標：X = 最長方向（車削件是軸向），之後會平移到最小角 = 原點。
自製件會標座標尺寸；採購件（ordinates=False）只畫外形圖，尺寸以型錄為準。
"""
import math

import cadquery as cq
from cadquery import Vector as V

import tank600 as T

STEEL, RUBBER, PLASTIC, ALU = 7.85, 1.15, 1.2, 2.7
PAINT = "噴砂後粉體烤漆，紅 RAL 3020，膜厚 60–80 µm"
BLACK = "粉體烤漆，消光黑 RAL 9005"
ZN = "電鍍鋅（三價鉻鈍化），膜厚 8 µm 以上"
BOX = "染黑（黑色氧化）＋防鏽油"


# ------------------------------------------------------------------ 造形小工具
def norm(s):
    b = s.BoundingBox()
    return s.translate(V(-b.xmin, -b.ymin, -b.zmin))


def wire2d(pts):
    """2D 多邊形；頂點可以帶 ('f', 半徑) 圓角或 ('c', 邊長) 倒角：(x, y) 或 (x, y, 'f'|'c', 值)。"""
    w = cq.Wire.makePolygon([V(p[0], p[1], 0) for p in pts], close=True)
    ops = {}
    for p in pts:
        if len(p) > 2:
            ops.setdefault((p[2], p[3]), []).append((p[0], p[1]))
    for (kind, val), where in ops.items():
        vs = [v for v in w.Vertices() if any(abs(v.X - x) < 1e-6 and abs(v.Y - y) < 1e-6 for x, y in where)]
        w = w.fillet2D(val, vs) if kind == "f" else w.chamfer2D(val, vs)
    return w


def rev(pts):
    """車削件：半剖面 (軸向 x, 半徑 r) 的封閉輪廓繞 X 軸轉一圈。"""
    return cq.Solid.revolve(cq.Face.makeFromWires(wire2d(pts)), 360, V(0, 0, 0), V(1, 0, 0))


def plate(pts, t):
    """板件：XZ 平面上的外形，厚度沿 Y。"""
    s = cq.Solid.extrudeLinear(cq.Face.makeFromWires(wire2d(pts)), V(0, 0, t))
    return s.rotate(V(0, 0, 0), V(1, 0, 0), 90).translate(V(0, t, 0))


def hole_y(s, x, z, d, y0=-1, y1=999):
    return s.cut(T.cyl_y(x, z, d / 2, y0, y1))


def hole_z(s, x, y, d, z0=-1, z1=999):
    return s.cut(T.cyl_z(x, y, d / 2, z0, z1))


def hole_x(s, y, z, d, x0=-1, x1=999):
    return s.cut(T.cyl_x(y, z, d / 2, x0, x1))


def slot_y(s, x, z, L, w, t=999):
    """長圓孔（沿 X 長 L、寬 w），貫穿 Y。"""
    c = T.box(x - (L - w) / 2, x + (L - w) / 2, -1, t, z - w / 2, z + w / 2)
    for e in (-1, 1):
        c = c.fuse(T.cyl_y(x + e * (L - w) / 2, z, w / 2, -1, t))
    return s.cut(c.clean())


def tube(L, w, h, t, r):
    """矩形管：沿 X 長 L，斷面 w（Y）× h（Z），壁厚 t，外角 R = r。"""
    o = cq.Workplane("XY").box(L, w, h, centered=False).edges("|X").fillet(r).val()
    i = cq.Workplane("XY").box(L + 2, w - 2 * t, h - 2 * t, centered=False).translate((-1, t, t)).edges("|X").fillet(max(r - t, 0.8)).val()
    return o.cut(i)


def link(c, r1, r2, t, d1, d2):
    """連桿板：兩個孔中心距 c，大端半徑 r1（孔 d1）、小端半徑 r2（孔 d2），厚 t（沿 Y）。"""
    a = math.asin((r1 - r2) / c)
    pts = [(r1 * math.sin(a), r1 * math.cos(a)), (c + r2 * math.sin(a), r2 * math.cos(a)), (c + r2 * math.sin(a), -r2 * math.cos(a)), (r1 * math.sin(a), -r1 * math.cos(a))]
    body = cq.Solid.extrudeLinear(cq.Face.makeFromWires(cq.Wire.makePolygon([V(x, y, 0) for x, y in pts], close=True)), V(0, 0, t))
    s = body.fuse(cq.Solid.makeCylinder(r1, t, V(0, 0, 0), V(0, 0, 1))).fuse(cq.Solid.makeCylinder(r2, t, V(c, 0, 0), V(0, 0, 1))).clean()
    s = s.cut(cq.Solid.makeCylinder(d1 / 2, t + 2, V(0, 0, -1), V(0, 0, 1))).cut(cq.Solid.makeCylinder(d2 / 2, t + 2, V(c, 0, -1), V(0, 0, 1)))
    return s.rotate(V(0, 0, 0), V(1, 0, 0), 90)


_ASM = None


def asm(*ids, rot=None):
    """直接用總組立模型裡的形狀（採購件的外形圖）。rot = (軸, 角度)：轉到最長方向沿 X。"""
    global _ASM
    if _ASM is None:
        _ASM = {p["id"]: p["shape"] for p in T.build()}
    s = _ASM[ids[0]] if len(ids) == 1 else T.compound(*[_ASM[i] for i in ids])
    if rot:
        s = s.rotate(V(0, 0, 0), V(*AXV[rot[0]]), rot[1])
    return s


AXV = {"x": (1, 0, 0), "y": (0, 1, 0), "z": (0, 0, 1)}
BUY = dict(ordinates=False, proc="採購件", finish="依原廠")
D = {}                                                   # (組裝層, 零件表名稱) -> 產生 (實體, 規格) 的函式


def part(layer, bom):
    def deco(fn):
        D[(layer, bom)] = fn
        return fn
    return deco


# ------------------------------------------------------------------ 1. 底盤車架
@part("frame", "縱樑")
def _():
    s = tube(675, 40, 30, 3, 4)
    for x in (258, 625):
        s = hole_y(s, x, 15, 20)
    for x in (25, 310):
        s = hole_z(s, x, 12, 6.8, 26, 31)
    return s, dict(mat="STKR400 矩形鋼管 40×30×t3", proc="鋸切、鑽孔、攻牙；與橫樑、立柱全周銲接", finish=PAINT, fits={("h", 20): "H9"},
                   calls=[("top", 25, 12, "2×M8×1.25 攻牙（上壁，鑽 Ø6.8）")],
                   notes=["Ø20 H9 兩孔穿過兩側壁，裝升降軸；兩孔同軸度 0.1，孔距 367 ±0.1。", "左右各一件，右件為鏡射（螺孔在外側）。", "銲接後校直，全長直線度 1 mm 以內。"])


@part("frame", "橫樑")
def _():
    return tube(520, 30, 30, 2.3, 3), dict(mat="STKR400 方形鋼管 30×30×t2.3", proc="鋸切；兩端與縱樑內側全周銲接", finish=PAINT, keydims=[("長 520", "1", "0 / -0.5", "配兩縱樑內側"), ("端面垂直度", "2", "0.3", "對管軸")],
                                           notes=["長度 520 = 兩縱樑內側淨距；兩端面垂直度 0.3。", "共 3 件（後、中、前），尺寸相同。"])


@part("frame", "前立柱")
def _():
    s = tube(66, 30, 30, 3, 3).rotate(V(0, 0, 0), V(0, 1, 0), -90)                 # 立起來：管軸沿 Z
    s = norm(s).cut(T.cyl_y(15, 72, 17, -1, 31))
    return s, dict(mat="STKR400 方形鋼管 30×30×t3", proc="鋸切；頂端銑鞍形 R17 配前上橫管；下端銲在縱樑上", finish=PAINT,
                   keydims=[("高 66", "1", "±0.3", "到鞍形兩側最高點"), ("鞍形 R17", "1", "+0.5 / 0", "配 Ø34 橫管"), ("鞍形中心高 72", "1", "±0.2", "由底面")],
                   notes=["鞍形圓弧 R17 的中心在頂面上方 6 mm，與 Ø34 橫管貼合後全周銲接。"])


@part("frame", "前上橫管")
def _():
    s = rev([(0, 15), (0, 17, "c", 1), (600, 17, "c", 1), (600, 15)])
    return s, dict(mat="STKM11A 圓鋼管 Ø34×t2", proc="鋸切、兩端外緣倒角；銲在左右前立柱的鞍形上", finish=PAINT, keydims=[("長 600", "1", "±0.5", ""), ("外徑 Ø34", "1", "±0.25", "管材公差"), ("壁厚 2", "1", "±0.2", "管材公差")], notes=["兼作推桿前支點的橫樑與搬運把手。"])


@part("frame", "履帶架吊板")
def _():
    s = tube(180, 40, 40, 3, 4)
    for x in (25, 65):
        s = hole_y(s, x, 20, 11)
    return s, dict(mat="STKR400 方形鋼管 40×40×t3", proc="鋸切、鑽孔；上端銲在縱樑外側，下端用 M10 螺栓鎖履帶內側板", finish=PAINT, keydims=[("孔距 40", "1", "±0.2", ""), ("孔心到下端 25", "1", "±0.3", ""), ("長 180", "1", "±0.5", "")],
                   notes=["2×Ø11 孔穿過兩側壁，配 M10 螺栓；孔距 40 ±0.2。", "每側 3 件，共 6 件。圖面 X 方向是安裝後的上下方向（0 端朝下）。"])


# ------------------------------------------------------------------ 2. 履帶行走組
@part("track", "橡膠履帶")
def _():
    return asm("belt_l"), dict(**BUY, mat="橡膠（內含鋼絲芯線）", rows=[("規格", f"寬 {T.BELT_W}、帶厚 {T.BELT_T}、齒高 {T.LUG_H}"), ("節距／齒數", "約 40 mm × 38 齒（依型錄選最接近的）"), ("內周長", "約 1520 mm")],
                               notes=["外形圖。採購時以輪距 530、驅動輪 Ø260、惰輪 Ø130 向履帶廠確認節距與周長。"])


@part("track", "驅動輪")
def _():
    s = rev([(0, 10, "c", 1), (0, 35, "c", 1), (12, 35, "f", 3), (12, 100, "f", 3), (0, 100), (0, 130, "f", 3), (110, 130, "f", 3), (110, 100), (98, 100, "f", 3), (98, 35, "f", 3), (110, 35, "c", 1), (110, 10, "c", 1)])
    s = s.cut(T.box(-1, 111, -3, 3, 0, 12.8))
    return s, dict(mat="PA66+GF30（玻纖強化尼龍）射出，或 A6061 車製", proc="射出成形後精車內孔與鍵槽", finish="素材（黑）", fits={("h", 20): "H7"}, ra="內孔 Ra 1.6，其餘 Ra 6.3",
                   calls=[("front", 3, 22.8, "鍵槽 寬 6 JS9、孔底到槽底 22.8 +0.1/0")],
                   notes=["Ø20 H7 內孔配馬達出力軸，6×6 平鍵傳動；外圓對內孔同軸度 0.1。", "輪緣外圓 Ø260 與履帶內面接觸；驅動齒的齒形依選用的履帶型錄加工（圖上未畫）。", "兩側減重凹槽 Ø200 深 12，槽底與輪轂的圓角 R3。"])


@part("track", "前惰輪")
def _():
    s = rev([(0, 21, "c", 0.5), (0, 28, "c", 1), (10, 28, "f", 2), (10, 45, "f", 2), (0, 45), (0, 65, "f", 3), (110, 65, "f", 3), (110, 45), (100, 45, "f", 2), (100, 28, "f", 2), (110, 28, "c", 1), (110, 21, "c", 0.5),
             (98, 21), (98, 13), (12, 13), (12, 21)])
    return s, dict(mat="PA66+GF30 射出，或 A6061 車製", proc="射出成形後精車兩端軸承座", finish="素材（黑）", fits={("h", 42): "H7"}, ra="軸承座 Ra 1.6，其餘 Ra 6.3",
                   notes=["兩端軸承座 Ø42 H7 深 12，各裝一顆 6004-2RS 深溝球軸承（20×42×12）；兩座同軸度 0.03。", "中段通孔 Ø26 不接觸輪軸。外圓對軸承座同軸度 0.1。"])


@part("track", "承重輪")
def _():
    s = rev([(0, 16, "c", 0.5), (0, 30, "c", 2), (100, 30, "c", 2), (100, 16, "c", 0.5), (92, 16), (92, 12), (8, 12), (8, 16)])
    return s, dict(mat="PA66+GF30 射出，或 POM 車製", proc="車削", finish="素材（黑）", fits={("h", 32): "H7"}, ra="軸承座 Ra 1.6，其餘 Ra 6.3",
                   notes=["兩端軸承座 Ø32 H7 深 8，各裝一顆 6804-2RS 薄型軸承（20×32×7）；兩座同軸度 0.03。", "每側 2 件，共 4 件。"])


@part("track", "履帶側板")
def _():
    pts = [(0, 50), (0, 165), (25, 190), (90, 190), (235, 115), (595, 105), (625, 75), (625, 35), (605, 15), (480, 0), (180, 0), (35, 15)]
    s = plate([(x, z, "f", 6) for x, z in pts], 5)
    for x, z in ((55, 125), (585, 60), (235, 25), (425, 25)):
        s = hole_y(s, x, z, 20)
    for x in (315, 495):
        s = slot_y(s, x, 60, 110, 18)
    return s, dict(mat="SS400 鋼板 t5", proc="雷射切割；輪軸孔切割後鉸孔", finish=PAINT, fits={("h", 20): "H9"},
                   notes=["4×Ø20 H9 是輪軸孔（驅動輪、惰輪、兩個承重輪）；內外兩片要一起鉸孔，孔位一致。", "2 個長圓孔 110×18 給吊板螺栓調整履帶架前後位置。", "外形各頂點圓角 R6。每側內外各 1 片，共 4 片，尺寸相同。",
                          "與 3D 模型的差異：下緣在承重輪軸孔附近往下加 15 mm（模型裡孔貼著板邊，沒有邊距）。"])


@part("track", "輪軸")
def _():
    s = rev([(0, 0), (0, 10, "c", 1), (4, 10), (4, 9.5), (5.3, 9.5), (5.3, 10), (145, 10, "c", 1), (145, 0)])
    s = s.cut(T.cyl_x(0, 0, 5.1, 120, 146))
    return s, dict(mat="S45C 圓棒", proc="車削、銑扣環槽、端面鑽孔攻牙", heat="調質 HRC 22–28", finish=BOX, fits={("s", 20): "h6", ("s", 19): "h11"}, ra="Ø20 外圓 Ra 1.6，其餘 Ra 6.3",
                   calls=[("side", 145, 10, "M12×1.75 攻牙 深 20（鑽 Ø10.2 深 25）")],
                   notes=["Ø20 h6 配軸承內圈與側板孔。", "扣環槽 Ø19 h11、寬 1.3 +0.14/0，距內端 4 mm，裝 C 形扣環 STW-20。", "外端 M12 螺孔鎖輪軸螺栓，把外側板夾緊。每側 4 支，共 8 支。"])


@part("track", "輪軸螺栓")
def _():
    return asm("axle_bolt_0_l", rot=("z", 90)), dict(**BUY, mat="鋼，強度等級 8.8，鍍鋅", rows=[("規格", "M12×1.75×25 凸緣六角螺栓＋Ø26 平墊圈"), ("鎖緊扭矩", "70 N·m，塗螺絲固定劑")])


# ------------------------------------------------------------------ 3. 驅動馬達
@part("drive", "無刷減速馬達")
def _():
    return asm("motor_l", rot=("z", 90)), dict(**BUY, mat="—", rows=[("規格", "24 V 350 W 無刷直流＋行星減速機"), ("出力軸", "Ø24，6×6 平鍵（配驅動輪處車成 Ø20）"), ("額定", "約 14.6 A；輪上車速 0–5 km/h")],
                                               notes=["外形圖；規格書只有 24 V、350 W，機型與減速比未知，位置是推定的。", "安裝面與出力軸尺寸以實際採購的機型為準。"])


# ------------------------------------------------------------------ 4. 割草刀盤
@part("deck", "刀盤外殼")
def _():
    s = cq.Workplane("XY").box(580, 580, 85, centered=(True, True, False)).edges("|Z").fillet(70).faces(">Z").edges().fillet(6).faces("<Z").shell(-3).val()
    s = s.cut(T.cyl_z(0, 0, 20, 70, 90))
    for k in range(4):
        a = math.radians(45 + 90 * k)
        s = s.cut(T.cyl_z(101.5 * math.cos(a), 101.5 * math.sin(a), 4.5, 70, 90))
    return s, dict(mat="SPHC 熱軋鋼板 t3", proc="沖壓引伸成形或四片銲接後打磨；頂面雷射切孔", finish=BLACK, tol="c", keydims=[("引擎孔節圓 Ø203", "1", "±0.2", "4×Ø9 等分，起始角 45°"), ("中央孔 Ø40", "1", "+0.5 / 0", ""), ("頂面平面度", "1", "1.0", "")],
                   notes=["中央 Ø40 孔讓引擎出力軸穿過；4×Ø9 在節圓 Ø203 上、與前後方向夾 45°，鎖引擎底座。", "四個立角 R70、頂面周緣 R6；下緣朝下開口。", "頂面平面度 1 mm；銲接處不得有穿孔。四片吊耳的位置見組立圖。"])


@part("deck", "刀盤吊耳")
def _():
    s = hole_y(plate([(0, 0), (30, 0), (30, 40, "f", 8), (0, 40, "f", 8)], 6), 15, 25, 8)
    return s, dict(mat="SS400 鋼板 t6", proc="雷射切割、鉸孔；下緣銲在刀盤外殼頂面", finish=BLACK, fits={("h", 8): "H9"}, notes=["Ø8 H9 配吊桿下銷；孔心距底面 25 ±0.1。", "共 4 片。"])


@part("deck", "警告標籤")
def _():
    return norm(asm("deck_label", rot=("z", 90))), dict(**BUY, mat="PVC 貼紙，耐候油墨", rows=[("內容", "旋轉刀片危險、遠離、斷電後才可檢修")])


@part("deck", "一字刀座")
def _():
    s = cq.Workplane("XY").box(420, 50, 6, centered=False).edges("|Z").fillet(10).val()
    for x in (20, 210, 400):
        s = hole_z(s, x, 25, 10.5)
    return s, dict(mat="65Mn 彈簧鋼板 t6", proc="雷射切割、鑽孔、熱處理後校平", heat="淬火回火 HRC 40–45", finish=BOX, fits={("h", 10.5): "H11"},
                   notes=["中央孔鎖在刀座轂上；兩端孔裝甩刀片的銷螺栓 M10，孔距 380 ±0.2。", "熱處理後平面度 0.5 mm；裝配後做動平衡，不平衡量 15 g·cm 以內。"])


@part("deck", "甩刀片")
def _():
    s = cq.Workplane("XY").box(100, 44, 4, centered=False).edges("|Z").fillet(6).val()
    for pts in ([(-0.01, 2.5), (4, 4.01), (-0.01, 4.01)], [(44.01, 2.5), (40, 4.01), (44.01, 4.01)]):     # 兩長邊上緣的刃口：斜面 1.5×4，長 84
        s = s.cut(cq.Workplane("YZ").polyline(pts).close().extrude(84).translate((8, 0, 0)).val())
    s = hole_z(s, 20, 22, 10.5)
    return s, dict(mat="65Mn 彈簧鋼板 t4", proc="沖裁、磨刃、熱處理", heat="淬火回火 HRC 45–50", finish=BOX, fits={("h", 10.5): "H11"},
                   notes=["兩長邊上緣磨刃 1.5×4（刃口角約 20°），刃長 84；四個立角 R6。Ø10.5 孔套在銷螺栓上，可自由擺動。", "兩片重量差 2 g 以內；割草寬度 540 = 兩刀尖距離。"])


@part("deck", "刀座轂")
def _():
    s = rev([(0, 11.1, "c", 1), (0, 30, "c", 1), (24, 30, "c", 1), (24, 11.1, "c", 1)])
    s = s.cut(T.box(-1, 25, -2.38, 2.38, 0, 13.5))
    for y in (-20, 20):
        s = s.cut(T.cyl_x(y, 0, 3.4, -1, 25))
    return s, dict(mat="S45C 圓棒", proc="車削、拉鍵槽、鑽孔攻牙", finish=BOX, fits={("h", 22.2): "H7"}, ra="內孔 Ra 1.6，兩端面 Ra 3.2",
                   calls=[("front", -20, 0, "2×M8×1.25 攻牙 貫穿（鑽 Ø6.8），節圓 Ø40"), ("front", 2.4, 13.5, "鍵槽 寬 4.76（3/16″）JS9、孔底到槽底 24.6 +0.2/0")],
                   notes=["Ø22.2 H7（7/8″）配引擎出力軸，3/16″ 方鍵傳動。兩端面對內孔垂直度 0.05。", "軸徑依經銷商刊登的 LC1P75F 規格（7/8″）；訂到 1″ 軸的版本時，內孔與鍵槽要跟著改。"])


@part("deck", "出力軸")
def _():
    s = rev([(0, 0), (0, 11.1), (36, 11.1, "c", 1), (36, 0)])
    s = s.cut(T.box(4, 37, -2.38, 2.38, 8.7, 12)).cut(T.cyl_x(0, 0, 4.25, 16, 37))
    return s, dict(**dict(BUY, proc="引擎曲軸的出力端（引擎原廠件）"), mat="引擎原廠", fits={("s", 22.2): "h7"}, rows=[("規格", "Ø22.2（7/8″）直軸，鍵槽寬 4.76（3/16″）"), ("軸端", "3/8″-24 UNF 螺孔（常見規格，以引擎型錄為準）")], notes=["畫出來的是露在引擎底面以下的一段（長 36），尺寸以引擎型錄為準。"])


# ------------------------------------------------------------------ 5. 升降機構
@part("lift", "升降軸")
def _():
    g = lambda x: [(x, 9.5), (x + 1.3, 9.5)]
    s = rev([(0, 0), (0, 10, "c", 1), (4, 10)] + g(4) + [(5.3, 10), (658.7, 10)] + g(658.7) + [(660, 10), (664, 10, "c", 1), (664, 0)])
    return s, dict(mat="S45C 研磨圓棒 Ø20", proc="鋸切、車兩端倒角與扣環槽；升降臂、同步臂、搖臂定位後銲接", finish=BOX, fits={("s", 20): "f8", ("s", 19): "h11"}, ra="Ø20 外圓 Ra 1.6",
                   notes=["Ø20 f8 穿過左右縱樑的 Ø20 H9 孔轉動（間隙配合），兩端用 C 形扣環 STW-20 擋住。", "扣環槽 Ø19 h11、寬 1.3 +0.14/0。前後各 1 支，共 2 支。全長直線度 0.3。"])


@part("lift", "升降臂")
def _():
    return link(100, 18, 9, 6, 20, 8), dict(mat="SS400 鋼板 t6", proc="雷射切割、鉸孔；大端套在升降軸上銲接", finish=BLACK, fits={("h", 20): "H8", ("h", 8): "H9"},
                                            notes=["兩孔中心距 100 ±0.1（升降臂長）。大端 R18、小端 R9，兩圓外切線相連。", "共 4 片。與 3D 模型的差異：模型畫成等寬 24 的扁鐵，Ø20 孔旁只剩 2 mm，這裡把大端加大。"])


@part("lift", "同步臂")
def _():
    return link(40, 18, 9, 6, 20, 10), dict(mat="SS400 鋼板 t6", proc="雷射切割、鉸孔；大端套在升降軸上銲接", finish=BLACK, fits={("h", 20): "H8", ("h", 10): "H9"},
                                           notes=["兩孔中心距 40 ±0.1；Ø10 H9 接同步拉桿的魚眼接頭。共 4 片。", "與 3D 模型的差異：大端加大到 R18（理由同升降臂）。"])


@part("lift", "吊桿")
def _():
    return link(50, 9, 9, 5, 8, 8), dict(mat="SS400 鋼板 t5", proc="雷射切割、鉸孔", finish=ZN, fits={("h", 8): "H9"}, notes=["兩孔中心距 50 ±0.1；上孔接升降臂、下孔接刀盤吊耳，用 Ø8 帶頭銷＋開口銷。共 4 片。"])


@part("lift", "同步拉桿")
def _():
    return rev([(0, 0), (0, 5, "c", 1), (367, 5, "c", 1), (367, 0)]), dict(mat="SS400 圓棒 Ø10", proc="鋸切、兩端車牙", finish="電鍍彩色鋅", calls=[("side", 20, 5, "兩端 M10×1.5-6g，牙長 40")], keydims=[("螺紋 M10×1.5", "2", "6g", "牙長 40 ±1"), ("全長 367", "1", "±0.5", "")],
                                                                          notes=["兩端各鎖一個 M10 魚眼接頭（一正牙一反牙可調長度），連接前後同步臂，讓前後升降軸同步轉動。", "左右各 1 支。"])


@part("lift", "推桿搖臂")
def _():
    return link(74.5, 18, 10, 6, 20, 10), dict(mat="SS400 鋼板 t6", proc="雷射切割、鉸孔；大端套在前升降軸上銲接", finish=BLACK, fits={("h", 20): "H8", ("h", 10): "H9"},
                                              notes=["兩孔中心距 74.5 ±0.1；Ø10 H9 接電動推桿的桿端眼。左右各 1 片。"])


@part("lift", "推桿座")
def _():
    s = T.box(0, 24, 0, 30, 0, 60).cut(T.box(-1, 25, 9, 21, 28, 61))
    s = cq.Workplane("XY").add(s).edges("|Y and >Z").chamfer(3).val()
    s = hole_y(s, 12, 45, 10)
    return s, dict(mat="SS400 鋼板 t9 折 U 形，或方塊銑製", proc="銑槽、鉸孔；底面銲在縱樑上", finish=PAINT, fits={("h", 10): "H9"},
                   notes=["槽寬 12 +0.2/0 夾電動推桿的尾端支耳；Ø10 H9 穿 Ø10 帶頭銷。孔心距底面 45 ±0.1。左右各 1 件。"])


@part("lift", "電動推桿 24V")
def _():
    body = T.fuse(T.box(10, 58, -24, 24, -24, 24), T.cyl((58, 0, 0), (1, 0, 0), 18, 120), T.box(-8, 10, -6, 6, -12, 12))
    s = T.compound(body, T.cyl((14, 0, 48), (1, 0, 0), 23, 100), T.fuse(T.cyl((178, 0, 0), (1, 0, 0), 9, 76), T.cyl((262, -8, 0), (0, 1, 0), 12, 16)))
    return s, dict(**BUY, mat="—", rows=[("規格", "24 V DC，行程 100 mm，推力 1500 N"), ("速度／電流", "約 10 mm/s；額定 3 A、堵轉 8 A"), ("安裝", "兩端 Ø10 銷孔；收合時孔距 262"), ("防護", "IP65，內建極限開關")],
                   notes=["外形圖（收合狀態）。伸出時把推桿搖臂往前推，升降軸轉動、刀盤上升；割草高度 30–150 mm。", "左右各 1 支，並聯同動。"])


# ------------------------------------------------------------------ 6. 引擎（整組採購，零件圖是外形圖）
ENG = dict(BUY, mat="引擎原廠")
for _bom, _ids, _rows in [
    ("引擎本體 LONCIN 7.5HP", ("crankcase", "cylinder", "cyl_head"), [("規格", "垂直軸四行程單缸汽油引擎，7.5 HP"), ("啟動", "手拉＋12 V 電啟動"), ("安裝", "底座 4×Ø9，節圓 Ø203")]),
    ("電啟動馬達", ("starter",), [("規格", "12 V 啟動馬達，瞬間約 80–100 A")]),
    ("消音器", ("muffler",), [("注意", "表面高溫，四周留 30 mm 以上間隙")]),
    ("導風罩", ("shroud",), [("材質", "PP 射出")]),
    ("手拉啟動器", ("recoil",), [("功能", "電啟動失效時的備援")]),
    ("啟動器飾蓋", ("logo",), [("材質", "ABS")]),
    ("手拉把手", ("pull_grip",), [("材質", "PP")]),
    ("汽油箱 1.4L", ("fuel_tank",), [("容量", "1.4 L，92 無鉛汽油")]),
    ("油箱蓋", ("fuel_cap",), [("功能", "含通氣閥")]),
    ("空氣濾清器", ("air_filter",), [("保養", "每 25 小時清潔濾芯")]),
]:
    D[("engine", _bom)] = (lambda ids=_ids, rows=_rows: (asm(*ids), dict(ENG, rows=rows, notes=["引擎總成的一部分，隨引擎採購；圖是由照片推定的外形，尺寸以引擎型錄為準。"])))


# ------------------------------------------------------------------ 7. 電控箱
@part("power", "電控箱箱體")
def _():
    # 用「外形減內腔」做箱體（shell 出來的實體再挖孔會壞掉）
    outer = cq.Workplane("XZ").polyline(T.BOX_PROFILE).close().extrude(2 * T.FRAME_Y).translate((0, T.FRAME_Y, 0)).val()
    inner = cq.Workplane("XZ").polyline(T.BOX_PROFILE).close().offset2D(-3).extrude(2 * T.FRAME_Y - 6).translate((0, T.FRAME_Y - 3, 0)).val()
    s = outer.cut(inner)
    for y, r in ((-20, 11.15), (-88, 14.25), (-157, 11.15), (-225, 11.15)):
        s = s.cut(T.on_panel(y, r, 12, -6)[0])
    s = s.cut(T.cyl_z(-368, 245, 5, T.TOP_Z - 6, T.TOP_Z + 1))
    for y in (-150, 150):
        s = s.cut(T.cyl_x(y, 180, 10.25, T.BOX_X1 - 6, T.BOX_X1 + 1))
    s = s.rotate(V(0, 0, 0), V(0, 0, 1), 90)                        # 箱寬（600）沿圖面 X；後斜面板在俯視圖的上緣
    return s, dict(mat="SPCC 冷軋鋼板 t3", proc="雷射切割、折彎（內 R3）、接縫滿銲後打磨", finish=PAINT, tol="c",
                   keydims=[("面板孔 Ø22.3（按鈕、急停、鑰匙開關）", "3", "+0.4 / 0", "配 Ø22 元件"), ("面板孔 Ø28.5（電壓錶）", "1", "+0.5 / 0", ""), ("折彎內圓角 R3", "全部折線", "±0.5", "圖上未畫"), ("箱寬 600", "1", "0 / -1.0", "配車架內寬")],
                   notes=["後斜面板開 4 孔：Ø22.3 ×3（啟動按鈕、急停開關、鑰匙開關）、Ø28.5（電壓錶）；孔的軸線垂直於斜面。", "頂面 Ø10 孔穿警示燈的線；前面板 2×Ø20.5 裝 PG13.5 電纜固定頭。",
                          "圖上畫成封閉的箱體；實際上頂面要另開檢修口並加蓋板與防水條（開口尺寸依電池與控制器的實物決定）。", "折彎處內 R3（圖上未畫）。防護等級目標 IP54。"])


@part("power", "12V 電池（串聯 24V）")
def _():
    return asm("battery_0", "battery_0_post_0", "battery_0_post_1", rot=("z", 90)), dict(**BUY, mat="—", rows=[("規格", "12 V 12 Ah 密閉式鉛酸（AGM），151×98×97.5，2 顆串聯成 24 V"), ("端子", "6.35 mm 插片（F2）"), ("固定", "壓條＋橡膠墊，防翻倒")],
                                                                                         notes=["外形圖（湯淺 NP12-12 同尺寸）。容量是推定值：規格書只寫 24 V；20 Ah 級的電池（高 167）裝不進電控箱，所以取 12 Ah。位置是推定的。"])


@part("power", "控制器")
def _():
    return asm("controller", rot=("z", 90)), dict(**BUY, mat="—", rows=[("規格", "24 V 雙路無刷馬達驅動器，每路連續 20 A"), ("輸入", "遙控接收機 PWM／序列訊號，霍爾感測"), ("保護", "過流、欠壓（21 V）、過溫")],
                                                  notes=["外形圖。規格書只寫遙控 500 m，接收機與驅動器的機型未知；這裡畫成一個盒子。"])


def _dev(steps):
    """面板元件：沿 Z 疊起來的圓柱 [(半徑, 高)]，面板在 z = 0，背後另有 Ø22 螺紋本體。"""
    z, parts = 0, [T.cyl_z(0, 0, 11, -30, 0)]
    for r, h in steps:
        parts.append(T.cyl_z(0, 0, r, z, z + h))
        z += h
    return T.fuse(*parts)


for _bom, _steps, _rows in [
    ("啟動按鈕", [(17, 3), (13, 11)], [("規格", "Ø22 綠色自復按鈕，1 常開，IP65"), ("功能", "按住啟動引擎")]),
    ("電壓錶", [(16, 6)], [("規格", "Ø28 數位電壓錶，8–30 V"), ("功能", "顯示 24 V 電池電壓")]),
    ("急停開關", [(30, 3), (12, 14), (20, 12)], [("規格", "Ø22 蘑菇頭急停，旋轉復歸，2 常閉，IP65"), ("功能", "切斷主接觸器並讓引擎熄火")]),
    ("鑰匙開關", [(14.5, 10), (5, 8)], [("規格", "Ø22 兩段鑰匙選擇開關，1 常開"), ("功能", "總電源")]),
]:
    D[("power", _bom)] = (lambda steps=_steps, rows=_rows: (_dev(steps), dict(BUY, mat="—", rows=rows + [("面板開孔", "見電控箱箱體")], notes=["外形圖，尺寸以型錄為準。面板以下 30 mm 是螺紋本體與接點。"])))


@part("power", "警告標籤")
def _():
    return norm(asm("box_label", rot=("z", 90))), dict(**BUY, mat="PVC 貼紙，耐候油墨", rows=[("內容", "高壓電、檢修前關閉總電源")])


@part("power", "警示燈")
def _():
    return asm("beacon_base", "beacon"), dict(**BUY, mat="—", rows=[("規格", "24 V LED 琥珀色閃光警示燈，Ø52"), ("功能", "通電後閃爍")])


# ------------------------------------------------------------------ 8. 上蓋與操作件
@part("cover", "上蓋板")
def _():
    s = asm("hood")
    for x, y in ((-315, 272), (-315, -272), (-30, 272), (-30, -272), (-150, 240), (-150, -240)):
        s = s.cut(T.cyl_z(x, y, 4.5, T.TOP_Z - 1, T.TOP_Z + 4))
    return s, dict(mat="SPCC 冷軋鋼板 t3", proc="雷射切割、兩側折邊（內 R3）", finish=PAINT, tol="c", keydims=[("螺栓孔位置", "6", "±0.3", "相對基準角"), ("折邊高 48", "2", "±0.5", ""), ("折彎內圓角 R3", "2", "±0.5", "圖上未畫")],
                   notes=["6×Ø9 孔：前 4 孔鎖 M8 螺栓，後 2 孔穿星形旋鈕的螺桿，鬆開旋鈕可以掀開上蓋。", "U 形缺口讓引擎穿過，內角 R40；前端兩外角 R45。兩側折邊高 48。"])


@part("cover", "星形旋鈕")
def _():
    return asm("knob_0"), dict(**BUY, mat="酚醛樹脂＋鋼螺桿", rows=[("規格", "M8×25 星形旋鈕，頭徑 Ø34")])


@part("cover", "上蓋螺栓 M8")
def _():
    return asm("hood_bolt_0"), dict(**BUY, mat="鋼 8.8 級，鍍鋅", rows=[("規格", "M8×1.25×16 凸緣六角螺栓"), ("鎖緊扭矩", "20 N·m")])


@part("cover", "離合桿（手推釋放）")
def _():
    s = T.fuse(rev([(0, 0), (0, 5, "c", 1), (130, 5), (130, 0)]), rev([(125, 0), (125, 13, "f", 3), (170, 13, "f", 6), (170, 0)]))
    return s, dict(mat="桿：SS400 圓棒 Ø10；握把：PVC 套", proc="車削、握把壓入", finish="桿電鍍鋅；握把黑", calls=[("side", 10, 5, "下端 M10×1.5，牙長 15")],
                   notes=["扳動後讓馬達減速機的離合器脫開，可以用手推動機器（功能為推定）。左右各 1 支。", "安裝時向外後方傾斜，圖面畫成直立。"])


# ------------------------------------------------------------------ 9. 前端
@part("front", "前保險桿")
def _():
    s = cq.Workplane("XY").add(asm("bumper", rot=("z", 90))).edges("|X or |Y").edges(cq.selectors.BoxSelector((-600, -1000, -1000), (600, 1000, 1000))).chamfer(2).val()
    return s, dict(mat="SS400 扁鐵 40×20", proc="鋸切、兩端 45° 折彎或拼銲；背面與支臂銲接；外露稜邊倒角", finish=BLACK, tol="c",
                   keydims=[("中段長 540", "1", "±1.0", ""), ("兩端折角 45°", "2", "±1°", ""), ("端段長 85", "2", "±1.0", "")], notes=["中段長 540，兩端各向後折 45°、長 85。", "圖面的 Y 方向是車的前後方向。"])


@part("front", "保險桿支臂")
def _():
    s = cq.Workplane("XY").add(norm(asm("bumper_arm_l"))).edges("|X").chamfer(1).val()
    for x in (15, 45):
        s = hole_z(s, x, 15, 9)
    return s, dict(mat="SS400 扁鐵 30×20", proc="鋸切、鑽孔；前端銲在保險桿背面", finish=BLACK, fits={("h", 9): "H13"}, keydims=[("孔距 30", "1", "±0.2", ""), ("長 105", "1", "±0.5", "")], notes=["2×Ø9 孔用 M8 螺栓鎖在前橫樑上，孔距 30 ±0.2。左右各 1 支。"])


@part("front", "推雪鏟板（選配）")
def _():
    return asm("plow_blade", rot=("z", 90)), dict(mat="SS400 鋼板 t6 滾圓", proc="滾圓 R≈105、裁邊", finish=BLACK, tol="c", ordinates=False, rows=[("規格", "寬 950、弧高約 200、板厚 6"), ("安裝", "取代前保險桿")],
                                                  notes=["選配件。弧形斷面的尺寸見右側視圖；下緣可加鎖耐磨橡膠條。"])


@part("front", "推雪鏟支臂（選配）")
def _():
    return asm("plow_arm_l"), dict(mat="SS400 鋼板 t25 切割或方管拼銲", proc="切割、銲接", finish=BLACK, tol="c", notes=["選配件，左右各 1 支；後端鎖在前橫樑，前端銲在鏟板背面。"])


DENSITY = {"橡膠": RUBBER, "PA66": PLASTIC, "PVC": PLASTIC}


def build_all():
    """回傳 [(組裝層, 名稱, 實體, 規格)]，順序同總組立模型的零件表。"""
    seen, out = set(), []
    for p in T.build():
        k = (p["layer"], p["bom"])
        if k in seen:
            continue
        seen.add(k)
        shape, spec = D[k]()
        assert shape.isValid(), f"{k} 的實體不合法（倒角或圓角做壞了）"
        out.append((k[0], k[1], norm(shape), spec))
    return out
