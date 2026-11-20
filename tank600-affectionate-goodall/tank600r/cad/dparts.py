"""精細的電子與機電小零件：接頭、排針、插槽、散熱器、風扇、晶片、電容、電感、功率電晶體、端子台、螺絲、軸承、繞組…

給 3D 模型（electronics.py）與組成圖（inside.py）共用，讓電路板不再是一塊一塊的方塊。
每個函式回傳 [(形狀, 材質鍵)]：原點在零件底面中心（貼板面 z = 0），板邊接頭的開口朝 −Y。
尺寸取自這類零件的常見規格（USB、RJ45、2.54 mm 排針、TO-220、5.08 mm 端子台…），不是某一個料號的原廠圖。
"""
import math

from cadquery import Vector as V

from geo import box, cbox, compound, cut, cyl_x, cyl_y, cyl_z, fuse, hexprism, move, poly_xz, rbox, sphere

O = V(0, 0, 0)
Z = V(0, 0, 1)


def at(pieces, x=0, y=0, z=0, rz=0):
    """把一組零件繞 Z 轉 rz 度後移到 (x, y, z)。"""
    out = []
    for s, m in pieces:
        if rz:
            s = s.rotate(O, Z, rz)
        out.append((s.translate(V(x, y, z)), m))
    return out


def solid(pieces):
    return compound(*[s for s, _ in pieces])


def span(a, b, n):
    return [a + (b - a) * k / (n - 1) for k in range(n)] if n > 1 else [(a + b) / 2]


# ------------------------------------------------------------------ 板邊接頭
def usb_a(n=2):
    """USB Type-A 母座（n = 2 為雙層）：13.2 寬、17.5 深，金屬殼、舌片與四片接點。"""
    h = 15.6 if n == 2 else 7.2
    shell = box(-6.6, 6.6, -8.75, 8.75, 0, h)
    tongues, pins = [], []
    for k in range(n):
        z0 = 0.9 + k * 7.7
        shell = shell.cut(box(-5.85, 5.85, -9, 6.5, z0, z0 + 5.4))
        tongues.append(box(-5.3, 5.3, -7.8, 6.5, z0 + 2.9, z0 + 4.7))
        pins += [box(x - 0.5, x + 0.5, -7.4, -1.5, z0 + 2.6, z0 + 2.9) for x in (-3.5, -1.0, 1.0, 3.5)]
    lip = cut(box(-7.1, 7.1, -9.3, -8.75, -0.2, h + 0.4), box(-6.6, 6.6, -9.4, -8.7, 0, h))
    return [(fuse(shell, lip), "stainless"), (compound(*tongues), "wblue"), (compound(*pins), "gold")]


def rj45():
    """RJ45 母座：16 寬、21 深、13.5 高，插孔、卡榫缺口、8 片接點、兩顆指示燈。"""
    shell = cut(box(-8, 8, -10.5, 10.5, 0, 13.5), box(-5.85, 5.85, -11, 4, 1.6, 9.6), box(-2.0, 2.0, -11, 0, 9.6, 11.6))
    pins = compound(*[box(x - 0.25, x + 0.25, -8, 3.5, 2.0, 2.5) for x in [-3.57 + 1.02 * k for k in range(8)]])
    leds = compound(box(-7.3, -4.5, -10.7, -10.3, 10.5, 12.7), box(4.5, 7.3, -10.7, -10.3, 10.5, 12.7))
    return [(shell, "stainless"), (box(-5.85, 5.85, 4, 9, 1.6, 9.6), "plastic"), (pins, "gold"), (leds, "wgreen")]


def dp():
    """DisplayPort 母座：18.6 寬、16 深、6.4 高，一角削斜的插孔與舌片。"""
    shell = cut(box(-9.3, 9.3, -8, 8, 0, 6.4), poly_xz([(-8.05, 0.9), (8.05, 0.9), (8.05, 5.5), (-6.2, 5.5), (-8.05, 3.9)], -8.5, 4.5))
    pins = compound(*[box(x - 0.15, x + 0.15, -6, 3, 3.7, 3.9) for x in span(-6.2, 6.2, 10)])
    return [(shell, "stainless"), (box(-6.9, 6.9, -6.5, 4.5, 2.7, 3.7), "plastic"), (pins, "gold")]


def usb_c():
    """USB Type-C 母座：8.94 寬、7.4 深、3.26 高。"""
    shell = cut(rbox(-4.47, 4.47, -3.7, 3.7, 0, 3.26, 1.5, "|Y"), rbox(-4.17, 4.17, -4, 2.5, 0.3, 2.96, 1.2, "|Y"))
    return [(shell, "stainless"), (box(-3.35, 3.35, -3.2, 2.5, 1.28, 1.98), "plastic")]


def micro_usb():
    shell = cut(box(-3.75, 3.75, -2.8, 2.8, 0, 2.7), poly_xz([(-3.4, 0.35), (3.4, 0.35), (3.4, 1.6), (2.6, 2.4), (-2.6, 2.4), (-3.4, 1.6)], -3, 1.5))
    return [(shell, "stainless"), (box(-2.6, 2.6, -2.4, 1.5, 1.15, 1.65), "plastic")]


def dc_jack():
    """DC 電源插座（5.5 mm）：9 寬、14 深、11 高，圓孔與中心針。"""
    body = cut(box(-4.5, 4.5, -7, 7, 0, 11), cyl_y(0, 6.5, 3.2, -7.5, 2.5))
    ring = cut(cyl_y(0, 6.5, 4.5, -7.7, -7.0), cyl_y(0, 6.5, 3.2, -8, -6))
    return [(body, "plastic"), (cyl_y(0, 6.5, 1.0, -6.5, 2.5), "stainless"), (ring, "stainless")]


def hdmi():
    shell = cut(box(-7.5, 7.5, -5.5, 5.5, 0, 6.2), poly_xz([(-7.0, 0.8), (7.0, 0.8), (7.0, 3.6), (5.4, 5.4), (-5.4, 5.4), (-7.0, 3.6)], -6, 3.5))
    return [(shell, "stainless"), (box(-5.2, 5.2, -4.5, 3.5, 2.7, 3.5), "plastic")]


def sma(L=9.5):
    """SMA 母座（板邊）：方形法蘭、螺紋筒、中心針，朝 −Y 伸出。"""
    fl = box(-3.2, 3.2, -1, 4, 0.3, 6.7)
    barrel = fuse(cyl_y(0, 3.5, 3.1, -L, -1), *[cut(cyl_y(0, 3.5, 3.25, y, y + 0.35), cyl_y(0, 3.5, 2.9, y - 1, y + 1)) for y in span(-L + 0.6, -2.2, 9)])
    barrel = cut(barrel, cyl_y(0, 3.5, 2.0, -L - 1, -L + 3))
    nut = cut(hexprism(8, 2.2, "y").translate(V(0, -3.4, 3.5)), cyl_y(0, 3.5, 3.1, -4, 0))
    return [(fl, "gold"), (barrel, "gold"), (nut, "gold"), (cyl_y(0, 3.5, 0.65, -L + 0.5, -L + 3), "gold")]


def dsub(n=9):
    """D-sub 母座（板邊，直角）：n = 9、15、25。"""
    w = {9: 30.8, 15: 39.2, 25: 53.0}[n]
    body = box(-w / 2 + 5, w / 2 - 5, -4, 8, 0, 12.5)
    fl = cut(box(-w / 2, w / 2, -4.8, -4, 0, 12.5), *[cyl_y(s * (w / 2 - 3), 6.25, 1.6, -5, -3) for s in (-1, 1)])
    face = cut(poly_xz([(-w / 2 + 7.0, 2.3), (w / 2 - 7.0, 2.3), (w / 2 - 6.0, 10.2), (-w / 2 + 6.0, 10.2)], -10.6, -4.8),
               poly_xz([(-w / 2 + 7.9, 3.1), (w / 2 - 7.9, 3.1), (w / 2 - 7.0, 9.4), (-w / 2 + 7.0, 9.4)], -11, -6))
    nx = (n + 1) // 2
    pins = compound(*[cyl_y(x, z, 0.45, -9.8, -6) for x, z in [(-(nx - 1) * 1.385 + 2.77 * k, 7.6) for k in range(nx)] + [(-(nx - 2) * 1.385 + 2.77 * k, 4.9) for k in range(nx - 1)]])
    posts = compound(*[cut(hexprism(5, 5, "y").translate(V(s * (w / 2 - 3), -9.8, 6.25)), cyl_y(s * (w / 2 - 3), 6.25, 1.3, -10, -4)) for s in (-1, 1)])
    return [(body, "plastic"), (fuse(fl, face), "stainless"), (pins, "gold"), (posts, "stainless")]


# ------------------------------------------------------------------ 排針、插槽、軟排線座
def header(nx, ny=2, pitch=2.54, h=8.5, base=2.5):
    """排針：nx × ny 支 0.64 mm 方針＋塑膠座。"""
    w, d = nx * pitch, ny * pitch
    pins = compound(*[cbox((i - (nx - 1) / 2) * pitch, (j - (ny - 1) / 2) * pitch, h / 2 + 0.2, 0.64, 0.64, h) for i in range(nx) for j in range(ny)])
    return [(box(-w / 2, w / 2, -d / 2, d / 2, 0, base), "plastic"), (pins, "gold")]


def socket(nx, ny=1, pitch=2.54, h=8.5):
    """排母：塑膠座上每一位一個方孔。"""
    w, d = nx * pitch, ny * pitch
    body = cut(box(-w / 2, w / 2, -d / 2, d / 2, 0, h), *[cbox((i - (nx - 1) / 2) * pitch, (j - (ny - 1) / 2) * pitch, h - 1, 1.0, 1.0, 2.4) for i in range(nx) for j in range(ny)])
    return [(body, "plastic")]


def fpc(w=14):
    """軟排線（FPC／CSI）座：米色座體、黑色掀蓋、一排細腳。"""
    pins = compound(*[box(x - 0.12, x + 0.12, 2.2, 3.0, 0, 0.25) for x in span(-w / 2 + 1.2, w / 2 - 1.2, int((w - 2.4) / 0.5) + 1)])
    return [(box(-w / 2, w / 2, -2.2, 2.2, 0, 2.0), "cream"), (box(-w / 2 - 0.6, w / 2 + 0.6, -2.9, -1.2, 1.2, 2.4), "plastic"), (pins, "gold")]


def sodimm(w=73.6):
    """SO-DIMM 260 針插槽：座體、插卡槽、兩側金屬卡扣臂、一排接點。開槽朝 +Y（模組由 +Y 側斜插後壓平）。"""
    body = cut(box(-w / 2, w / 2, -3.2, 3.2, 0, 5.2), box(-33.8, 33.8, -1.0, 3.3, 2.7, 4.1), box(-1.0, 1.0, -1.0, 3.3, 1.5, 4.1).translate(V(-4.5, 0, 0)))
    arms = compound(*[fuse(box(s * w / 2 - 1.6 * (s < 0), s * w / 2 + 1.6 * (s > 0), -3.2, 22, 0, 3.6), box(s * (w / 2 - 1.5) - 1.5 * (s < 0), s * (w / 2 - 1.5) + 1.5 * (s > 0), 19, 22, 3.6, 5.2)) for s in (-1, 1)])
    pins = compound(*[box(x - 0.15, x + 0.15, -4.0, -3.2, 0, 0.3) for x in span(-32.5, 32.5, 66)])
    return [(body, "plastic"), (arms, "stainless"), (pins, "gold")]


def jst(n=4, pitch=2.0):
    """小型線對板接頭（JST 類）：三面圍牆的塑膠座＋針。"""
    w = n * pitch + 2
    body = cut(box(-w / 2, w / 2, -2.4, 2.4, 0, 5.8), box(-w / 2 + 0.7, w / 2 - 0.7, -1.7, 2.5, 1.2, 6))
    pins = compound(*[cbox((k - (n - 1) / 2) * pitch, 0, 3.0, 0.5, 0.5, 5.2) for k in range(n)])
    return [(body, "cream"), (pins, "gold")]


# ------------------------------------------------------------------ 晶片與被動元件
def qfp(w=10, h=1.4, n=12):
    """QFP 晶片：四邊各 n 支鷗翼腳、第一腳記號。"""
    p = (w - 1.6) / (n - 1)
    lead = []
    for k in range(n):
        t = -w / 2 + 0.8 + k * p
        lead += [cbox(t, s * (w / 2 + 0.5), 0.15, 0.25, 1.0, 0.3) for s in (-1, 1)] + [cbox(s * (w / 2 + 0.5), t, 0.15, 1.0, 0.25, 0.3) for s in (-1, 1)]
    return [(cbox(0, 0, h / 2 + 0.1, w, w, h), "chip"), (compound(*lead), "stainless"), (cyl_z(-w / 2 + 1.2, -w / 2 + 1.2, 0.4, h + 0.1, h + 0.2), "white")]


def bga(w=14, d=None, h=1.2, lid=True):
    """BGA／模組晶片：基板＋金屬上蓋。"""
    d = d or w
    out = [(cbox(0, 0, h / 2, w, d, h), "pcb")]
    if lid and min(w, d) >= 5:
        m = min(1.2, min(w, d) * 0.1)
        out.append((rbox(-w / 2 + m, w / 2 - m, -d / 2 + m, d / 2 - m, h, h + 0.9, min(0.8, (min(w, d) - 2 * m) * 0.2)), "stainless"))
    elif lid:
        out.append((cbox(0, 0, h + 0.3, w * 0.8, d * 0.8, 0.6), "stainless"))
    return out


def soic(n=8):
    L = n / 2 * 1.27 + 0.4
    leads = compound(*[cbox(-L / 2 + 0.85 + 1.27 * k, s * 2.6, 0.12, 0.4, 1.3, 0.25) for k in range(n // 2) for s in (-1, 1)])
    return [(cbox(0, 0, 0.85, L, 3.9, 1.5), "chip"), (leads, "stainless")]


def smd_field(pts, size=(1.6, 0.8, 0.5), mat="chip"):
    """一片表面黏著小零件（電阻、電容）：pts = [(x, y, 是否轉 90°)]。"""
    a, b, c = size
    return [(compound(*[cbox(x, y, c / 2, b if r else a, a if r else b, c) for x, y, r in pts]), mat)]


def ecap(r=4, h=10):
    """鋁質電解電容：鋁殼、頂面防爆刻痕、底座。"""
    can = cut(cyl_z(0, 0, r, 0.6, h), box(-r * 0.7, r * 0.7, -0.15, 0.15, h - 0.3, h + 1), box(-0.15, 0.15, -r * 0.7, r * 0.7, h - 0.3, h + 1),
              cut(cyl_z(0, 0, r + 1, h * 0.14, h * 0.2), cyl_z(0, 0, r - 0.35, h * 0.1, h * 0.25)))
    return [(can, "alu"), (cyl_z(0, 0, r * 0.94, 0, 0.6), "plastic")]


def toroid(ro=9, ri=4, h=7, turns=14):
    """環形電感：鐵芯＋繞線。"""
    core = cut(cyl_z(0, 0, ro, 1, 1 + h), cyl_z(0, 0, ri, 0, h + 2))
    one = cut(cbox((ro + ri) / 2, 0, 1 + h / 2, ro - ri + 1.6, 1.3, h + 1.6), cbox((ro + ri) / 2, 0, 1 + h / 2, ro - ri, 2, h))
    return [(core, "blackox"), (compound(*[one.rotate(O, Z, 360.0 / turns * k) for k in range(turns)]), "copper")]


def inductor(w=7, h=4):
    return [(rbox(-w / 2, w / 2, -w / 2, w / 2, 0, h, w * 0.18), "chip"), (cyl_z(0, 0, w * 0.3, h, h + 0.15), "stainless")]


def transformer(w=22, d=20, h=18):
    """高頻變壓器：鐵氧體磁芯（EE 形）、線軸、接腳。"""
    core = cut(box(-w / 2, w / 2, -d * 0.3, d * 0.3, 2, h), box(-w * 0.34, -w * 0.12, -d, d, 5, h - 3), box(w * 0.12, w * 0.34, -d, d, 5, h - 3))
    bobbin = cut(box(-w * 0.34, w * 0.34, -d / 2, d / 2, 4.5, h - 2.5), box(-w * 0.12, w * 0.12, -d * 0.3, d * 0.3, 0, h))
    pins = compound(*[cbox(x, s * (d / 2 - 0.8), 2.2, 0.7, 0.7, 4.5) for x in span(-w * 0.3, w * 0.3, 4) for s in (-1, 1)])
    return [(core, "blackox"), (bobbin, "wyellow"), (pins, "stainless")]


def to220():
    """TO-220 功率電晶體（直立）：本體、帶孔散熱片、三支腳。散熱片朝 +Y。"""
    tab = cut(box(-5, 5, 1.6, 2.9, 3.5, 19), cyl_y(0, 15.8, 1.8, 1, 3.5))
    legs = compound(*[box(x - 0.4, x + 0.4, -0.25, 0.25, 0, 3.6) for x in (-2.54, 0, 2.54)])
    return [(box(-5, 5, -1.6, 1.6, 3.5, 12.7), "chip"), (tab, "stainless"), (legs, "stainless")]


def dpak():
    return [(cbox(0, 0.6, 1.15, 6.5, 6.1, 2.3), "chip"), (cbox(0, 4.4, 0.4, 5.3, 1.6, 0.8), "stainless"), (compound(cbox(-2.28, -3.8, 0.2, 0.8, 2.6, 0.4), cbox(2.28, -3.8, 0.2, 0.8, 2.6, 0.4)), "stainless")]


def tblock(n=2, pitch=5.08, h=10, d=8):
    """螺絲式端子台：每一位一顆一字螺絲與一個進線孔（孔朝 −Y）。"""
    w = n * pitch
    xs = [-w / 2 + pitch * (k + 0.5) for k in range(n)]
    body = cut(box(-w / 2, w / 2, -d / 2, d / 2, 0, h), *[cyl_z(x, 0.8, 1.9, h - 3.5, h + 1) for x in xs], *[box(x - 1.6, x + 1.6, -d / 2 - 1, -d / 2 + 4, 1.2, 4.4) for x in xs])
    screws = compound(*[cut(cyl_z(x, 0.8, 1.7, h - 5, h - 1.2), box(x - 1.8, x + 1.8, 0.55, 1.05, h - 1.9, h)) for x in xs])
    return [(body, "wgreen"), (screws, "stainless")]


def relay(w=15.5, d=29, h=25.5):
    """電路板繼電器：透明／黑色外殼、頂面標示框、接腳。"""
    body = cut(rbox(-w / 2, w / 2, -d / 2, d / 2, 0.6, h, 1.0), cut(box(-w / 2 + 1.5, w / 2 - 1.5, -d / 2 + 2, d / 2 - 2, h - 0.2, h + 1), box(-w / 2 + 2, w / 2 - 2, -d / 2 + 2.5, d / 2 - 2.5, h - 1, h + 2)))
    pins = compound(*[cbox(s * (w / 2 - 2.5), y, 0.1, 0.9, 0.5, 1.6) for s in (-1, 1) for y in span(-d / 2 + 4, d / 2 - 4, 4)])
    return [(body, "wblue"), (pins, "stainless")]


def tact():
    return [(box(-3, 3, -3, 3, 0, 3.4), "stainless"), (cyl_z(0, 0, 1.7, 3.4, 4.6), "chip")]


def crystal():
    return [(rbox(-5.6, 5.6, -2.3, 2.3, 0, 3.5, 2.2), "stainless")]


def led(r=1.5):
    return [(fuse(cyl_z(0, 0, r, 0, r * 1.4), sphere((0, 0, r * 1.4), r)), "wgreen")]


def xt(amp=90):
    """XT60／XT90 電池接頭（公座）：黃色殼體、兩支圓形接點。"""
    w, d, h, r = (21.2, 10.8, 24, 2.25) if amp == 90 else (15.6, 8.1, 16, 1.75)
    body = cut(poly_xz([(-w / 2, 0), (w / 2, 0), (w / 2, h * 0.75), (w / 2 - 2.5, h), (-w / 2, h)], -d / 2, d / 2), *[cyl_z(s * w * 0.21, 0, r + 0.9, h * 0.35, h + 1) for s in (-1, 1)])
    return [(body, "wyellow"), (compound(*[cyl_z(s * w * 0.21, 0, r, 0, h * 0.9) for s in (-1, 1)]), "gold")]


# ------------------------------------------------------------------ 散熱器、風扇、螺絲
def heatsink(lx, ly, hb=2.5, hf=10, n=12, along="x", t=None):
    """擠型散熱器：底板＋ n 片鰭片（鰭片沿 along 方向延伸）。"""
    wid = ly if along == "x" else lx
    t = t or max(0.8, wid / n * 0.42)
    cs = span(-wid / 2 + t / 2, wid / 2 - t / 2, n)
    fins = [box(-lx / 2, lx / 2, c - t / 2, c + t / 2, hb, hb + hf) if along == "x" else box(c - t / 2, c + t / 2, -ly / 2, ly / 2, hb, hb + hf) for c in cs]
    return [(fuse(box(-lx / 2, lx / 2, -ly / 2, ly / 2, 0, hb), *fins), "anoblack")]


def fan_rotor(d=40, h=8, blades=9):
    """軸流風扇的扇葉：輪轂＋斜葉片。"""
    one = cbox(d * 0.33, 0, h / 2, d * 0.27, 1.0, h * 0.86).rotate(V(0, 0, h / 2), V(1, 0, h / 2), 34)
    hub = cut(cyl_z(0, 0, d * 0.2, 0, h), cyl_z(0, 0, d * 0.13, h - 0.4, h + 1))
    return [(fuse(hub, cyl_z(0, 0, d * 0.13, h - 0.4, h - 0.2)), "plastic"), (compound(*[one.rotate(O, Z, 360.0 / blades * k + 8) for k in range(blades)]), "plastic")]


def fan_frame(d=40, h=10):
    """風扇框：方框、圓孔、四角安裝孔、三支支架。"""
    fr = cut(rbox(-d / 2, d / 2, -d / 2, d / 2, 0, h, d * 0.1), cyl_z(0, 0, d * 0.47, -1, h + 1), *[cyl_z(sx * d * 0.4, sy * d * 0.4, d * 0.045, -1, h + 1) for sx in (-1, 1) for sy in (-1, 1)])
    struts = compound(*[cbox(d * 0.3, 0, 0.6, d * 0.34, 1.6, 1.2).rotate(O, Z, a) for a in (20, 140, 260)])
    return [(fr, "plastic"), (struts, "plastic")]


def screw(d=3, L=8, head="cap"):
    """螺絲：cap＝內六角圓柱頭、pan＝十字圓頭、hex＝六角頭。頭在 z ≥ 0，螺桿朝 −Z。"""
    shank = fuse(cyl_z(0, 0, d / 2, -L, 0), *[cut(cyl_z(0, 0, d / 2 + 0.12, z, z + d * 0.14), cyl_z(0, 0, d / 2 - 0.2, z - 1, z + 1)) for z in span(-L + d * 0.3, -d * 0.5, max(2, int(L / (d * 0.45))))])
    if head == "cap":
        hd = cut(cyl_z(0, 0, d * 0.75, 0, d), hexprism(d * 0.85, d * 0.6).translate(V(0, 0, d * 0.45)))
    elif head == "hex":
        hd = hexprism(d * 1.6, d * 0.65)
    else:
        hd = cut(fuse(cyl_z(0, 0, d * 0.9, 0, d * 0.35), sphere((0, 0, d * 0.05), d * 0.8).intersect(cyl_z(0, 0, d * 0.9, d * 0.3, d))), box(-d * 0.6, d * 0.6, -d * 0.09, d * 0.09, d * 0.4, d), box(-d * 0.09, d * 0.09, -d * 0.6, d * 0.6, d * 0.4, d))
    return [(fuse(hd, shank), "stainless")]


def standoff(h=8, af=5.0, d=2.5):
    return [(cut(hexprism(af, h), cyl_z(0, 0, d / 2, h - 4, h + 1)), "brass")]


def spring_z(r, z0, z1, n=6, w=1.2):
    """壓縮彈簧（用一圈一圈的環表示）。"""
    return compound(*[cut(cyl_z(0, 0, r + w / 2, z, z + w), cyl_z(0, 0, r - w / 2, z - 1, z + w + 1)) for z in span(z0, z1 - w, n)])


# ------------------------------------------------------------------ 軸承與電機內部
def ball_bearing_x(x0, d, D, B, y=0, z=0):
    """深溝滾珠軸承（軸向沿 X）：外環、內環、鋼珠、保持架。回傳一個組合形狀。"""
    t, rm = (D - d) / 2, (D + d) / 4
    rb = t * 0.3
    n = max(7, int(2 * math.pi * rm / (rb * 3.2)))
    ring = lambda ro, ri: cyl_x(y, z, ro, x0, x0 + B).cut(cyl_x(y, z, ri, x0 - 1, x0 + B + 1))
    balls = [sphere((x0 + B / 2, y + rm * math.cos(2 * math.pi * k / n), z + rm * math.sin(2 * math.pi * k / n)), rb) for k in range(n)]
    cage = cyl_x(y, z, rm + rb * 0.35, x0 + B / 2 - rb * 0.4, x0 + B / 2 + rb * 0.4).cut(cyl_x(y, z, rm - rb * 0.35, x0, x0 + B))
    return compound(ring(D / 2, D / 2 - t * 0.28), ring(d / 2 + t * 0.28, d / 2), cage, *balls)


def stator_x(x0, x1, ro, ri, slots=12):
    """無刷馬達定子（軸向沿 X）：矽鋼片鐵芯（齒與槽）＋每一齒上的線圈。回傳 (鐵芯, 線圈)。"""
    L = x1 - x0
    yoke = cyl_x(0, 0, ro, x0, x1).cut(cyl_x(0, 0, ro - (ro - ri) * 0.3, x0 - 1, x1 + 1))
    wt = 2 * math.pi * ri / slots * 0.42
    tooth = fuse(box(x0, x1, -wt / 2, wt / 2, ri + 0.6, ro - (ro - ri) * 0.25), box(x0, x1, -wt * 0.95, wt * 0.95, ri, ri + (ro - ri) * 0.12))
    coil = cut(box(x0 - (ro - ri) * 0.22, x1 + (ro - ri) * 0.22, -wt * 1.05, wt * 1.05, ri + (ro - ri) * 0.16, ro - (ro - ri) * 0.34),
               box(x0 + 0.01, x1 - 0.01, -wt / 2 - 0.01, wt / 2 + 0.01, ri, ro))
    rot = lambda s: compound(*[s.rotate(O, V(1, 0, 0), 360.0 / slots * k) for k in range(slots)])
    return fuse(yoke, *[tooth.rotate(O, V(1, 0, 0), 360.0 / slots * k) for k in range(slots)]), rot(coil)


def rotor_x(x0, x1, r, shaft_r, poles=8):
    """表貼式永磁轉子（軸向沿 X）：轉子鐵芯＋一片一片的磁鐵。回傳 (鐵芯, 磁鐵)。"""
    core = cyl_x(0, 0, r * 0.84, x0, x1).cut(cyl_x(0, 0, shaft_r, x0 - 1, x1 + 1))
    ang = 360.0 / poles
    w = 2 * r * math.sin(math.radians(ang * 0.42))
    mag = box(x0 + 1, x1 - 1, -w / 2, w / 2, r * 0.84, r).intersect(cyl_x(0, 0, r, x0, x1))
    return core, compound(*[mag.rotate(O, V(1, 0, 0), ang * k) for k in range(poles)])


def shaft_x(x0, x1, r, key=None, steps=()):
    """軸（沿 X）：steps = [(xa, xb, 半徑)] 加粗段；key = (xa, xb, 寬) 鍵槽。"""
    s = cyl_x(0, 0, r, x0, x1)
    for a, b, rr in steps:
        s = s.fuse(cyl_x(0, 0, rr, a, b))
    if key:
        s = s.cut(box(key[0], key[1], -key[2] / 2, key[2] / 2, r - key[2] * 0.45, r + 1))
    return s
