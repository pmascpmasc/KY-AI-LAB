"""採購件的內部組成零件（給各圖冊的「組成圖」用）。

每個函式回傳 [dict(name, spec, qty, shape, ex, ref)]：依組裝順序排列；ex 是分解圖裡的位移，ref=True 表示
「跟前面同名的那一列是同一種零件」，只畫出來、不另外編號。

這些是「這一類產品的一般構造」，用來說明組成、維修時的拆裝順序與備品名稱；不是原廠的內部圖。
只有外形尺寸（由呼叫端給）是對的，內部零件的大小是照比例畫的，齒數、極數也只是示意。
"""
import math

import cadquery as cq
from cadquery import Vector as V

import dparts as D
from geo import box, cbox, compound, cone, cut, cyl_x, cyl_y, cyl_z, fuse, hexprism, rbox, sphere

O = V(0, 0, 0)


def P(name, spec, qty, shape, ex=None, ref=False):
    return dict(name=name, spec=spec, qty=qty, shape=shape, ex=ex, ref=ref)


def stack(items, axis="x", gap=None):
    """把零件沿 axis 依序拉開：每一項排在前一項後面、間隔 gap。項目可以是一個零件，或一組一起移動的零件（list）。回傳攤平的清單。"""
    i = "xyz".index(axis)
    pos, out = None, []
    if gap is None:                                    # 自動：等角圖裡要拉開到看得見下一層，間隔跟零件的橫向尺寸成比例
        bs = [p["shape"].BoundingBox() for it in items for p in (it if isinstance(it, list) else [it])]
        ext = [max(getattr(b, a + "max") for b in bs) - min(getattr(b, a + "min") for b in bs) for a in "xyz"]
        cross = max(e for k, e in enumerate(ext) if k != i)
        gap = max(8, cross * (0.42 if axis == "z" else 0.24))
    for it in items:
        grp = it if isinstance(it, list) else [it]
        bs = [p["shape"].BoundingBox() for p in grp]
        lo = min((b.xmin, b.ymin, b.zmin)[i] for b in bs)
        hi = max((b.xmax, b.ymax, b.zmax)[i] for b in bs)
        d = 0 if pos is None else pos + gap - lo
        for p in grp:
            e = list(p["ex"] or (0, 0, 0))
            e[i] += d
            p["ex"] = tuple(e)
        pos = hi + d
        out += grp
    return out


def turn(parts, axis, deg):
    """整組繞原點轉（形狀和位移一起轉）。"""
    ax = V(*{"x": (1, 0, 0), "y": (0, 1, 0), "z": (0, 0, 1)}[axis])
    for p in parts:
        p["shape"] = p["shape"].rotate(O, ax, deg)
        if p["ex"]:
            v = cq.Vertex.makeVertex(*p["ex"]).rotate(O, ax, deg)
            p["ex"] = (v.X, v.Y, v.Z)
    return parts


def shift(parts, dx=0, dy=0, dz=0):
    for p in parts:
        p["shape"] = p["shape"].translate(V(dx, dy, dz))
    return parts


# ------------------------------------------------------------------ 基本形狀
def ring_x(x0, x1, ro, ri, y=0, z=0):
    return cyl_x(y, z, ro, x0, x1).cut(cyl_x(y, z, ri, x0 - 1, x1 + 1))


def ring_y(y0, y1, ro, ri, x=0, z=0):
    return cyl_y(x, z, ro, y0, y1).cut(cyl_y(x, z, ri, y0 - 1, y1 + 1))


def ring_z(z0, z1, ro, ri, x=0, y=0):
    return cyl_z(x, y, ro, z0, z1).cut(cyl_z(x, y, ri, z0 - 1, z1 + 1))


def gear_x(x0, x1, r, n=14, bore=0, y=0, z=0):
    """正齒輪的示意外形（梯形齒），軸向沿 X；r 是齒頂半徑。"""
    m = 2 * r / (n + 2)
    rr = r - 2.2 * m
    pts = []
    for k in range(n):
        a, da = 2 * math.pi * k / n, 2 * math.pi / n
        for f, rad in ((0.0, rr), (0.22, r), (0.5, r), (0.72, rr)):
            pts.append((rad * math.cos(a + f * da), rad * math.sin(a + f * da)))
    s = cq.Workplane("YZ").polyline(pts).close().extrude(x1 - x0).translate((x0, y, z)).val()
    return s.cut(cyl_x(y, z, bore, x0 - 1, x1 + 1)) if bore else s


def to_y(s):                     # X 向的形狀轉成 Y 向
    return s.rotate(O, V(0, 0, 1), 90)


def to_z(s):                     # X 向的形狀轉成 Z 向
    return s.rotate(O, V(0, 1, 0), -90)


def around_x(s, n, phase=0):
    return compound(*[s.rotate(O, V(1, 0, 0), phase + 360.0 * k / n) for k in range(n)])


def around_z(s, n, phase=0):
    return compound(*[s.rotate(O, V(0, 0, 1), phase + 360.0 * k / n) for k in range(n)])


def grid(fn, xs, ys):
    return compound(*[fn(x, y) for x in xs for y in ys])


def span(a, b, n):
    return [a + (b - a) * k / (n - 1) for k in range(n)] if n > 1 else [(a + b) / 2]


# ------------------------------------------------------------------ 傳動件
def planetary(D=60, L=70, sd=14, sl=30, stages=1, fl=None, gap=9, raw=False):
    """同軸行星減速機，軸向沿 X：輸入端在 x = 0，輸出軸朝 +X。D 殼徑、L 殼長、sd×sl 輸出軸、fl 方法蘭邊長。"""
    r, fl = D / 2, fl or D
    holes = lambda x0, x1: [cyl_x(sy * fl * 0.39, sz * fl * 0.39, max(2.2, D * 0.045), x0, x1) for sy in (-1, 1) for sz in (-1, 1)]
    x0, x1 = 8, L - 10
    w = (x1 - x0) / stages
    parts = [P("輸入法蘭", "配馬達止口與孔位", 1, cut(cbox(4, 0, 0, 8, fl, fl), cyl_x(0, 0, r * 0.5, -1, 9), *holes(-1, 9))),
             P("內齒圈殼體", "合金鋼，內齒氮化", 1, cyl_x(0, 0, r, x0, x1).cut(gear_x(x0 - 1, x1 + 1, r * 0.80, 36))),
             P("輸入軸套與太陽輪", "夾緊式，鎖在馬達軸上", 1, fuse(ring_x(1, x0 + 2, r * 0.34, r * 0.15), gear_x(x0 + 2, x0 + w - 5, r * 0.22, 12)))]
    for k in range(stages):
        a, b = x0 + k * w, x0 + (k + 1) * w
        zh = "" if stages == 1 else "一二三"[k] + "級"
        parts.append(P(zh + "行星輪", "合金鋼滲碳，內裝滾針軸承", 3, around_x(gear_x(a + 2, b - 5, r * 0.26, 14, bore=r * 0.09, z=r * 0.5), 3)))
        car = fuse(cyl_x(0, 0, r * 0.70, b - 4, b), *[cyl_x(0, r * 0.5, r * 0.085, a + 2, b - 4).rotate(O, V(1, 0, 0), 120 * j) for j in range(3)])
        if k == stages - 1:
            parts.append(P(zh + "行星架與輸出軸", f"一體，軸 Ø{sd:g}×{sl:g}", 1, fuse(car, cyl_x(0, 0, sd / 2 + 2, b, L), cyl_x(0, 0, sd / 2, L, L + sl))))
        else:
            parts.append(P(zh + "行星架與" + "一二三"[k + 1] + "級太陽輪", "一體", 1, fuse(car, gear_x(b, b + w - 5, r * 0.22, 12))))
    parts += [P("輸出軸承", "深溝滾珠軸承", 2, ring_x(L - 9, L - 2, r * 0.62, sd / 2 + 2)),
              P("輸出端蓋", "止口、安裝孔 ×4", 1, cut(cbox(L - 5, 0, 0, 10, fl, fl), cyl_x(0, 0, r * 0.64, L - 11, L - 1.5), cyl_x(0, 0, sd / 2 + 1, L - 2, L + 1), *holes(L - 11, L + 1))),
              P("輸出軸油封", "", 1, ring_x(L - 1.5, L + 0.5, sd / 2 + 4, sd / 2)),
              P("平鍵", "", 1, box(L + sl * 0.2, L + sl * 0.8, -sd * 0.16, sd * 0.16, sd / 2 - 1, sd / 2 + sd * 0.16))]
    return parts if raw else stack(parts, "x", gap)


def bldc(F=60, L=100, sd=14, sl=30, brake=False, hall=False, round_=False, conn=True, gap=9, raw=False, key=True):
    """無刷馬達（伺服或霍爾式），軸向沿 X：安裝面在 x = 0，機身在 −X，出力軸朝 +X。F 框號（邊長或直徑）、L 機身長。
    定子畫出齒、槽與每一齒的線圈，轉子畫出表貼磁鐵，軸承畫出內外環、鋼珠與保持架。"""
    r = F / 2
    rl = (40 if brake else 26) if not hall else 16            # 後段（軸承座、煞車、編碼器）的長度
    xs0, xs1, xr = -L + rl, -8, -L
    sec = lambda x0, x1: cyl_x(0, 0, r, x0, x1) if round_ else rbox(x0, x1, -r, r, -r, r, F * 0.12, "|X")
    hs = lambda x0, x1, rr=None: [cyl_x(sy * F * 0.39, sz * F * 0.39, rr or max(2.2, F * 0.045), x0, x1) for sy in (-1, 1) for sz in (-1, 1)]
    shell = cut(sec(xs0, xs1), cyl_x(0, 0, r * 0.86, xs0 - 1, xs1 + 1), *([] if round_ else hs(xs0 - 1, xs1 + 1, F * 0.03)))
    if round_:
        shell = fuse(shell, *[cut(cyl_x(0, 0, r + F * 0.035, x, x + 2.2), cyl_x(0, 0, r - 1, x - 1, x + 3)) for x in D.span(xs0 + 6, xs1 - 8, 7)])     # 散熱環
    core, coils = D.stator_x(xs0 + 6, xs1 - 6, r * 0.85, r * 0.52, 12)
    rcore, mags = D.rotor_x(xs0 + 8, xs1 - 8, r * 0.49, sd / 2 + 1.5, 8)
    shaft = D.shaft_x(xs0 - 9, sl, sd / 2, key=(sl * 0.25, sl * 0.85, sd * 0.32) if key else None, steps=[(xs0 - 9, 0, sd / 2 + 1.5)])
    front = fuse(cut(sec(-8, 0), cyl_x(0, 0, sd / 2 + 4, -9, 1), cyl_x(0, 0, sd / 2 + 7, -9, -1), *([] if round_ else hs(-9, 1))), cut(cyl_x(0, 0, r * 0.7, 0, 2.5), cyl_x(0, 0, sd / 2 + 4, -1, 3)))
    rear = cut(sec(xs0 - 10, xs0), cyl_x(0, 0, sd / 2 + 6, xs0 - 9, xs0 + 1), cyl_x(0, 0, sd / 2 + 2, xs0 - 11, xs0), *([] if round_ else hs(xs0 - 11, xs0 + 1, F * 0.03)))
    x = xs0 - 10
    tail = []
    if brake:
        tail.append(P("斷電煞車", "24 V，彈簧壓合；磁軛、線圈、銜鐵板、摩擦片", 1, compound(cut(cyl_x(0, 0, r * 0.74, x - 9, x - 1), cyl_x(0, 0, sd / 2 + 2, x - 10, x), cut(cyl_x(0, 0, r * 0.6, x - 8, x - 0.5), cyl_x(0, 0, r * 0.4, x - 9, x))),
                                                                                           cut(cyl_x(0, 0, r * 0.58, x - 7.5, x - 1), cyl_x(0, 0, r * 0.42, x - 8, x)), cut(cyl_x(0, 0, r * 0.74, x - 12, x - 9.6), cyl_x(0, 0, sd / 2 + 2, x - 13, x - 9)),
                                                                                           cut(cyl_x(0, 0, r * 0.66, x - 15, x - 12.6), D.solid([(hexprism(sd + 4, 4, "x").translate(V(x - 15.5, 0, 0)), "")])))))
        x -= 16
    if hall:
        tail.append(P("霍爾感測板", "三顆霍爾元件，間隔 120° 電角", 1, compound(cut(cyl_x(0, 0, r * 0.8, x - 2.6, x - 1), cyl_x(0, 0, sd / 2 + 4, x - 3, x)), *[cbox(x - 3.6, 0, r * 0.62, 2, 4, 3).rotate(O, V(1, 0, 0), a) for a in (-30, 0, 30)],
                                                                    cbox(x - 4, 0, -r * 0.6, 3, 10, 4))))
        cap = cut(sec(xr, xs0 - 10), cyl_x(0, 0, r * 0.88, xr + 3, xs0 - 9)) if round_ else cut(sec(xr, xs0 - 10), box(xr + 3, xs0 - 9, -r + 3, r - 3, -r + 3, r - 3))
        capname, capspec = "後蓋", "出線口附護線環"
    else:
        disc = cut(cyl_x(0, 0, r * 0.5, x - 4, x - 3), cyl_x(0, 0, sd / 2 - 1, x - 5, x - 2), *[cbox(x - 3.5, 0, r * 0.42, 2, 1.0, r * 0.1).rotate(O, V(1, 0, 0), 360 / 24 * k) for k in range(24)])
        pcb = compound(cut(cbox(x - 7, 0, 0, 1.6, F * 0.7, F * 0.7), cyl_x(0, 0, sd / 2 + 1, x - 9, x - 5)), cbox(x - 8.4, 0, r * 0.42, 1.2, 6, 6), cbox(x - 9, r * 0.4, -r * 0.3, 2.4, 10, 5))
        tail.append(P("編碼器", "光學碼盤（刻線）＋讀頭電路板", 1, compound(disc, pcb)))
        cap = cut(sec(xr, xs0 - 10), box(xr + 3, xs0 - 9, -r + 3, r - 3, -r + 3, r - 3))
        capname, capspec = "後蓋（編碼器罩）", ""
    capg = [P(capname, capspec, 1, cap)]
    if conn:
        xc = (xr + xs0 - 10) / 2
        if hall:
            capg.append(P("出線（動力＋霍爾）", "三相動力線、5 芯霍爾線", 1, compound(cyl_z(xc, -5, 3.2, r - 1, r + 16), cyl_z(xc, 5, 2.4, r - 1, r + 16), cut(cyl_z(xc, 0, 9, r - 0.5, r + 3), cyl_z(xc, 0, 6.5, r - 1, r + 4))), (0, 0, 10)))
        else:
            cc = lambda cx, cy, rr, n, h: fuse(cyl_z(cx, cy, rr, r - 1, r + h), cut(hexprism(rr * 2.5, 3).translate(V(cx, cy, r + 1)), cyl_z(cx, cy, rr, r, r + 5)),
                                               *[cyl_z(cx + rr * 0.5 * math.cos(2 * math.pi * k / n), cy + rr * 0.5 * math.sin(2 * math.pi * k / n), 0.7, r + h, r + h + 2.5) for k in range(n)])
            capg += [P("動力接頭", "圓形 4 針：U／V／W／PE", 1, cc(xc - 5, -r * 0.4, 7, 4, 14), (0, 0, 10)), P("編碼器接頭", "圓形多針，含煞車線", 1, cc(xc + 3, r * 0.4, 5.5, 8, 12), (0, 0, 10))]
    bolts = P("貫穿螺栓", "鎖前後端蓋，夾住機殼", 4, compound(*[D.solid(D.at(D.screw(max(3, F * 0.06), -xs0 + 4, "cap"), 0, 0, 0)).rotate(O, V(0, 1, 0), -90).translate(V(xs0 - 10, sy * F * 0.39, sz * F * 0.39)) for sy in (-1, 1) for sz in (-1, 1)]))
    parts = [capg] + tail[::-1] + ([] if round_ else [bolts]) + [
        P("後端蓋（軸承座）", "", 1, rear), P("後軸承", "深溝滾珠軸承", 1, D.ball_bearing_x(xs0 - 8, sd + 3, sd + 14, 7)),
        [P("軸", f"Ø{sd:g}，鍵槽", 1, shaft), P("轉子鐵芯", "矽鋼片疊層", 1, rcore), P("永久磁鐵", "釹鐵硼，表貼 8 極", 8, mags)],
        [P("定子鐵芯", "矽鋼片疊層，12 槽", 1, core), P("三相繞組", "漆包線，每齒一組線圈", 12, coils)],
        P("機殼", "鋁擠型" + ("，附散熱環" if round_ else ""), 1, shell), P("前軸承", "深溝滾珠軸承", 1, D.ball_bearing_x(-7.5, sd + 3, sd + 14, 6.5)),
        P("前端蓋（安裝法蘭）", "止口、安裝孔 ×4", 1, front)]
    if key:
        parts.append(P("平鍵", "", 1, box(sl * 0.25, sl * 0.85, -sd * 0.16, sd * 0.16, sd / 2 - sd * 0.14, sd / 2 + sd * 0.16)))
    if raw:
        return parts
    return stack(parts, "x", gap)


def gearmotor(D=90, L=155, sd=24, sl=40, lg=60, stages=2, gap=8, hall=True, round_=True, brake=False):
    """無刷減速馬達（馬達＋同軸行星減速機），軸向沿 X，出力軸朝 +X。D 外徑或框號、L 全長（不含軸）、lg 減速機段長。"""
    m = bldc(D, L - lg, sd * 0.6, 10, hall=hall, round_=round_, brake=brake, raw=True, key=False)
    g = planetary(D, lg, sd, sl, stages, raw=True)
    return stack(m + g[1:], "x", gap)                          # 減速機的輸入法蘭和馬達前端蓋是同一件


def worm(a=63, bore=25, ratio=""):
    """蝸輪減速機（RV 型鋁殼、空心輸出軸）。蝸桿軸沿 X（z = 0），蝸輪軸沿 Y（z = a）；a 是中心距。"""
    hw, hd = 1.15 * a, 0.9 * a
    body = cut(rbox(-hw, hw, -hd, hd, -0.62 * a, 2.05 * a, 0.12 * a, "|Y"), cyl_y(0, a, 0.86 * a, -hd - 1, hd + 1), cyl_x(0, 0, 0.34 * a, -hw - 1, hw + 1))
    wheel = fuse(to_y(gear_x(-0.2 * a, 0.2 * a, 0.8 * a, 30)).translate(V(0, 0, a)), cyl_y(0, a, 0.36 * a, -0.86 * a, 0.86 * a)).cut(cyl_y(0, a, bore / 2, -a, a))
    wormshaft = fuse(cyl_x(0, 0, 0.14 * a, -hw, hw), cyl_x(0, 0, 0.2 * a, -0.5 * a, 0.5 * a), *[cyl_x(0, 0, 0.26 * a, x - 0.03 * a, x + 0.03 * a) for x in span(-0.42 * a, 0.42 * a, 7)])
    wb = lambda x: ring_x(x - 0.07 * a, x + 0.07 * a, 0.3 * a, 0.14 * a)
    ob = lambda y: ring_y(y - 0.08 * a, y + 0.08 * a, 0.52 * a, 0.36 * a, 0, a)
    cov = lambda y0, y1: cut(cyl_y(0, a, 0.94 * a, y0, y1), cyl_y(0, a, 0.38 * a, y0 - 1, y1 + 1), *[cyl_y(0.8 * a * math.cos(t), a + 0.8 * a * math.sin(t), 0.035 * a, y0 - 1, y1 + 1) for t in span(0.4, 0.4 + 2 * math.pi * 5 / 6, 6)])
    seal = lambda y0, y1: ring_y(y0, y1, 0.46 * a, 0.36 * a, 0, a)
    flange = cut(rbox(-hw - 0.16 * a, -hw, -0.85 * a, 0.85 * a, -0.85 * a, 0.85 * a, 0.1 * a, "|X"), cyl_x(0, 0, 0.42 * a, -hw - 0.2 * a, -hw + 1), *[cyl_x(sy * 0.66 * a, sz * 0.66 * a, 0.05 * a, -hw - 0.2 * a, -hw + 1) for sy in (-1, 1) for sz in (-1, 1)])
    plug = hexprism(0.16 * a, 0.1 * a).translate(V(0.5 * a, 0, 2.05 * a))
    centre = [P("鋁合金殼體", "壓鑄，附安裝腳孔", 1, body), P("蝸桿（輸入軸）", "合金鋼滲碳研磨，輸入端為空心孔配馬達軸", 1, wormshaft, (-2.9 * a, 0, 0)),
              P("蝸桿軸承", "圓錐或深溝滾珠軸承", 2, wb(-0.85 * a), (-3.5 * a, 0, 0)), P("蝸桿軸承", "", 2, wb(0.85 * a), (-2.3 * a, 0, 0), True),
              P("輸入法蘭", "配馬達或行星減速機的止口", 1, flange, (-3.75 * a, 0, 0)), P("通氣塞／注油塞", "", 1, plug, (0, 0, 0.35 * a))]
    parts = [P("輸出油封", "骨架油封", 2, seal(-hd - 0.2 * a, -hd - 0.12 * a)), P("側蓋", "鋁，6 孔", 2, cov(-hd - 0.1 * a, -hd)), P("輸出軸承", "深溝滾珠軸承", 2, ob(-0.62 * a)), centre,
             P("蝸輪與空心輸出軸", f"錫青銅齒圈＋鑄鐵輪轂，孔 Ø{bore:g} 附鍵槽" + (f"；速比 {ratio}" if ratio else ""), 1, wheel), P("輸出軸承", "", 2, ob(0.62 * a), None, True),
             P("側蓋", "", 2, cov(hd, hd + 0.1 * a), None, True), P("輸出油封", "", 2, seal(hd + 0.12 * a, hd + 0.2 * a), None, True)]
    return stack(parts, "y", 0.22 * a)


def bevel_planetary(F=60, L=95, sd=14, sl=30, gap=8):
    """直角行星減速機：輸入軸沿 −Z（馬達在下方），經螺旋傘齒輪轉 90°，再經行星段，輸出軸朝 +X。F 框號、L 輸出方向的殼長。"""
    r = F / 2
    g = planetary(F, L - F, sd, sl, 1, raw=True)
    shift(g, F)                                                # 行星段接在轉角箱後面（x = F 起）
    g[0]["name"], g[0]["spec"] = "轉角箱接合板", ""
    corner = cut(rbox(0, F, -r, r, -r, r, F * 0.1, "|Y"), cyl_x(0, 0, r * 0.62, F * 0.3, F + 1), cyl_z(F / 2, 0, r * 0.62, -r - 1, 0))
    pin = to_z(fuse(cyl_x(0, 0, r * 0.2, 0, r * 0.5), cq.Solid.makeCone(r * 0.34, r * 0.52, r * 0.3, V(r * 0.5, 0, 0), V(1, 0, 0)))).translate(V(F / 2, 0, -r * 0.9))
    wheel = fuse(cq.Solid.makeCone(r * 0.6, r * 0.42, r * 0.3, V(F * 0.42, 0, 0), V(1, 0, 0)), cyl_x(0, 0, r * 0.2, F * 0.42, F + 4))
    inflange = cut(cbox(F / 2, 0, -r - 4, F, F, 8), cyl_z(F / 2, 0, r * 0.5, -r - 9, -r + 1), *[cyl_z(F / 2 + sx * F * 0.39, sy * F * 0.39, max(2.2, F * 0.045), -r - 9, -r + 1) for sx in (-1, 1) for sy in (-1, 1)])
    inb = ring_z(-r * 0.5, -r * 0.5 + 6, r * 0.55, r * 0.2, F / 2, 0)
    centre = [P("轉角箱殼體", "鋁合金", 1, corner), P("輸入小傘齒輪與夾緊軸套", "螺旋傘齒輪，鎖在馬達軸上", 1, pin, (0, 0, -r * 1.9)), P("輸入軸承", "", 1, inb, (0, 0, -r * 1.2)),
              P("輸入法蘭", "配馬達止口與孔位", 1, inflange, (0, 0, -r * 2.9))]
    g[2] = P("大傘齒輪與太陽輪軸", "螺旋傘齒輪，一體", 1, fuse(wheel, gear_x(F + 10, F + 10 + (L - F - 18) - 5, r * 0.22, 12)))
    return stack([centre] + g, "x", gap)


def brake(D=60, L=30, bore=11, gap=None):
    """斷電式（彈簧壓合）電磁煞車，軸向沿 X。"""
    r = D / 2
    b3 = lambda x0, x1, rr: [cyl_x(0.86 * r * math.cos(t), 0.86 * r * math.sin(t), rr, x0, x1) for t in (0.5, 0.5 + 2.094, 0.5 + 4.189)]
    hexh = hexprism(bore + 6, 8, "x")
    parts = [P("安裝板（摩擦面）", "鋼板", 1, cut(cyl_x(0, 0, r, 0, 3), cyl_x(0, 0, bore / 2 + 5, -1, 4), *b3(-1, 4, 2.2))),
             P("摩擦片（轉子）", "雙面摩擦材，六角內孔", 1, cut(cyl_x(0, 0, r * 0.8, 4, 9), hexh.translate(V(3, 0, 0)))),
             P("六角轂", f"鎖在馬達軸 Ø{bore:g}，止付螺絲", 1, cut(hexh.translate(V(4, 0, 0)), cyl_x(0, 0, bore / 2, 3, 13))),
             P("銜鐵板", "鋼", 1, cut(cyl_x(0, 0, r * 0.94, 10, 14), cyl_x(0, 0, bore / 2 + 5, 9, 15), *b3(9, 15, 3))),
             P("壓縮彈簧", "", 6, compound(*[cyl_x(0.36 * r * math.cos(t), 0.36 * r * math.sin(t), 1.8, 14.5, 22) for t in span(0, 2 * math.pi * 5 / 6, 6)])),
             P("線圈", "24 V DC，環氧樹脂封裝", 1, ring_x(16, L - 7, 0.78 * r, 0.52 * r)),
             P("磁軛（定子）", "低碳鋼，附引線", 1, cut(cyl_x(0, 0, r, 15, L), cyl_x(0, 0, bore / 2 + 5, 14, L + 1), ring_x(14, L - 6, 0.8 * r, 0.5 * r))),
             P("定距螺栓", "調整氣隙 0.2 mm", 3, compound(*b3(0, L + 4, 2)))]
    return stack(parts, "x", gap)


def ring_encoder(bore=25, D=62, gap=None):
    """離軸磁環式絕對編碼器，軸向沿 X。"""
    r = D / 2
    pcb = cbox(15.8, 0, r * 0.62, 1.6, r * 1.2, r * 0.7)
    parts = [P("磁環座", f"鋁，孔 Ø{bore:g}，止付螺絲 M4×2", 1, fuse(ring_x(0, 10, bore / 2 + 5, bore / 2), ring_x(10, 13, r * 0.86, bore / 2))),
             P("多極磁環", "充磁橡膠磁環，黏在磁環座上", 1, ring_x(13, 17, r * 0.86, r * 0.62)),
             [P("讀頭電路板", "FR-4", 1, pcb), P("磁感測晶片", "14 bit 絕對角度", 1, cbox(14.4, 0, r * 0.74, 1.2, 5, 5)), P("板端接頭", "SPI／RS-485，6 針", 1, cbox(18.6, 0, r * 0.74, 4, 12, 4.5))],
             P("讀頭支架與護蓋", "鋁板折彎，鎖在機殼上", 1, cut(cbox(22, 0, r * 0.62, 6, r * 1.4, r * 0.9), cbox(21, 0, r * 0.62, 6, r * 1.25, r * 0.75)))]
    return stack(parts, "x", gap)


def actuator(stroke=100, gap=8):
    """電動推桿（馬達平行式），軸向沿 X；外形同 TANK600 原機的零件圖（收合時孔距 262）。"""
    tr, rr = 18, 9
    xt1 = 58 + stroke + 20
    xe = xt1 + 84
    housing = cut(fuse(box(10, 58, -24, 24, -24, 24), box(10, 14, -24, 24, 24, 72)), cyl_x(0, 0, 15, 26, 59))
    gears = compound(gear_x(16, 22, 7, 10, z=48), gear_x(16, 22, 15, 20, z=26), gear_x(16, 22, 12, 16))
    screw = fuse(cyl_x(0, 0, 6, 22, xt1 - 8), *[cyl_x(0, 0, 6.8, x, x + 1.2) for x in span(40, xt1 - 14, 16)])
    nut = fuse(ring_x(62, 80, 12.5, 6), cbox(71, 0, 13.5, 14, 6, 3), cbox(71, 0, -13.5, 14, 6, 3))
    rod = ring_x(72, xe - 8, rr, 6.6)
    tube = ring_x(58, xt1, tr, 15)
    eye = cut(fuse(cyl_x(0, 0, rr, xe - 14, xe - 2), cyl_y(xe, 0, 12, -8, 8)), cyl_y(xe, 0, 5, -9, 9))
    clevis = cut(box(-8, 10, -6, 6, -12, 12), cyl_y(0, 0, 5, -7, 7))
    sw = lambda x: cbox(x, tr + 5, 0, 20, 7, 10)
    parts = [P("後安裝耳", "Ø10 銷孔", 1, clevis),
             [P("齒輪箱殼", "鋁壓鑄", 1, housing), P("直流馬達", "24 V，永磁有刷", 1, cyl_x(0, 48, 23, 14, 114), (0, 0, 46))],
             P("減速齒輪組", "三支正齒輪（粉末冶金）", 1, gears), P("螺桿軸承", "止推＋徑向", 1, ring_x(24, 32, 14, 6)),
             P("導螺桿", "梯形螺紋 Tr12×3", 1, screw), P("螺帽", "銅合金或 POM，附防轉凸耳", 1, nut), P("伸縮桿（內管）", "不鏽鋼管 Ø18", 1, rod),
             [P("外管", "鋁擠型，內有防轉導槽", 1, tube), P("極限開關", "微動開關，行程兩端各 1", 2, compound(sw(76), sw(xt1 - 16)), (0, 26, 0))],
             P("前導套與刮塵封", "", 1, ring_x(xt1 - 6, xt1 + 3, tr + 1, rr)), P("前接頭", "Ø10 銷孔", 1, eye)]
    return stack(parts, "x", gap)


def bearing(d, D, B, seal="2RS", gap=None):
    """深溝滾珠軸承，軸向沿 X。"""
    t, rm = (D - d) / 2, (D + d) / 4
    rb = t * 0.3
    n = max(7, int(2 * math.pi * rm / (rb * 3.2)))
    balls = compound(*[sphere((B / 2, rm * math.cos(2 * math.pi * k / n), rm * math.sin(2 * math.pi * k / n)), rb) for k in range(n)])
    sl = lambda x: ring_x(x, x + max(0.6, B * 0.1), D / 2 - t * 0.3, d / 2 + t * 0.3)
    parts = [P("密封蓋", "丁腈橡膠＋鋼骨架" if seal == "2RS" else "鋼板防塵蓋", 2, sl(0)), P("外環", "軸承鋼 SUJ2", 1, ring_x(0, B, D / 2, D / 2 - t * 0.28)),
             P("保持架", "鋼板沖壓", 1, ring_x(B / 2 - rb * 0.45, B / 2 + rb * 0.45, rm + rb * 0.4, rm - rb * 0.4)), P("鋼珠", f"{n} 顆", n, balls),
             P("內環", "軸承鋼 SUJ2", 1, ring_x(0, B, d / 2 + t * 0.28, d / 2)), P("密封蓋", "", 2, sl(B - max(0.6, B * 0.1)), None, True)]
    return stack(parts, "x", gap)


def pu_wheel(D=88, W=78, bore=12, brg="6001", gap=None):
    """PU 包膠輪，軸向沿 X。"""
    r = D / 2
    bo = {"6001": 14, "6000": 13, "6002": 16}.get(brg, bore / 2 + 8)
    bw = {"6001": 8, "6000": 8, "6002": 9}.get(brg, 8)
    b = lambda x: ring_x(x, x + bw, bo, bore / 2)
    parts = [P("軸承", f"{brg}-2RS" if brg else "", 2, b(2)), P("鋁輪芯", "6061 車削，兩端軸承座", 1, cut(cyl_x(0, 0, r * 0.74, 0, W), cyl_x(0, 0, bo - 3, -1, W + 1), cyl_x(0, 0, bo, -1, 2 + bw), cyl_x(0, 0, bo, W - 2 - bw, W + 1))),
             P("PU 胎面", "聚氨酯 Shore 85A–90A，澆注在輪芯上", 1, ring_x(0, W, r, r * 0.74)), P("隔套", "鋼管，頂住兩顆軸承的內環", 1, ring_x(2 + bw, W - 2 - bw, bore / 2 + 2.5, bore / 2)),
             P("軸承", "", 2, b(W - 2 - bw), None, True)]
    return stack(parts, "x", gap)


def lock_bush(d=25, D=50, L=22, n=8, gap=None):
    """免鍵鎖緊套（脹緊套），軸向沿 X。"""
    rm = (d + D) / 4
    parts = [P("鎖緊螺栓", "內六角 12.9 級，對角分次鎖緊", n, compound(*[fuse(cyl_x(rm * math.cos(t), rm * math.sin(t), 2.5, -4, L), cyl_x(rm * math.cos(t), rm * math.sin(t), 4.2, -9, -4)) for t in span(0, 2 * math.pi * (n - 1) / n, n)])),
             P("前壓環", "含螺栓孔", 1, ring_x(0, 6, D / 2 - 1, d / 2 + 1)), P("內錐環", f"開縫，孔 Ø{d:g}", 1, cut(ring_x(6, L - 5, rm + 1, d / 2), box(5, L, -0.8, 0.8, 0, D))),
             P("外錐環", f"開縫，外徑 Ø{D:g}", 1, cut(ring_x(6, L - 5, D / 2, rm + 1), box(5, L, -0.8, 0.8, -D, 0))), P("後壓環", "攻牙", 1, ring_x(L - 5, L, D / 2 - 1, d / 2 + 1))]
    return stack(parts, "x", gap)


# ------------------------------------------------------------------ 引擎與電池
def engine_v(case, barrel, head, bore=70):
    """直立軸單缸氣冷四行程引擎。case、barrel、head 是外形圖已有的曲軸箱、汽缸、汽缸頭（汽缸朝 +X）。"""
    bc, bb, bh = case.BoundingBox(), barrel.BoundingBox(), head.BoundingBox()
    cx, cy = (bc.xmin + bc.xmax) / 2, (bc.ymin + bc.ymax) / 2
    zc = (bb.zmin + bb.zmax) / 2                                   # 汽缸中心線高度
    rb = bore / 2
    throw = bore * 0.36
    crank = fuse(cyl_z(cx, cy, 12.5, bc.zmin - 8, bc.zmax + 16), cyl_z(cx, cy, 40, zc - 20, zc - 11), cyl_z(cx, cy, 40, zc + 11, zc + 20), cyl_z(cx + throw, cy, 11, zc - 11, zc + 11))
    xp = bb.xmin + 26                                              # 活塞銷位置
    rod = cut(fuse(cyl_z(cx + throw, cy, 17, zc - 8, zc + 8), cbox((cx + throw + xp) / 2, cy, zc, xp - cx - throw, 12, 10), cyl_y(xp, zc, 11, cy - 9, cy + 9)), cyl_z(cx + throw, cy, 11, zc - 9, zc + 9), cyl_y(xp, zc, 6, cy - 10, cy + 10))
    piston = cut(cyl_x(cy, zc, rb - 0.5, xp - 22, xp + 20), cyl_x(cy, zc, rb - 6, xp - 23, xp + 8), cyl_y(xp, zc, 6, cy - rb, cy + rb))
    rings = compound(*[ring_x(x, x + 1.6, rb, rb - 3, cy, zc) for x in (xp + 16, xp + 12, xp + 7)])
    wrist = cyl_y(xp, zc, 6, cy - rb + 6, cy + rb - 6)
    cam = fuse(cyl_z(cx + 38, cy - 52, 7, bc.zmin + 6, bc.zmax - 6), to_z(gear_x(0, 8, 26, 24)).translate(V(cx + 38, cy - 52, zc - 34)), *[cbox(cx + 38 + 4, cy - 52, z, 22, 14, 8) for z in (zc - 6, zc + 14)])
    valves = compound(*[fuse(cyl_x(cy + s * 18, zc, 3, bh.xmin - 36, bh.xmin + 4), cyl_x(cy + s * 18, zc, 13, bh.xmin - 39, bh.xmin - 36)) for s in (-1, 1)])
    plug = fuse(cyl_x(cy, zc + 22, 5, bh.xmax - 4, bh.xmax + 16), hexprism(16, 8, "x").translate(V(bh.xmax + 8, cy, zc + 22)), cyl_x(cy, zc + 22, 4, bh.xmax + 16, bh.xmax + 38))
    fly = fuse(cyl_z(cx, cy, 92, bc.zmax + 6, bc.zmax + 26), cyl_z(cx, cy, 30, bc.zmax + 26, bc.zmax + 34))
    fins = compound(*[cbox(74, 0, bc.zmax + 33, 20, 3, 14).rotate(O, V(0, 0, 1), a).translate(V(cx, cy, 0)) for a in range(0, 360, 30)])
    coil = fuse(cbox(cx - 60, cy + 95, bc.zmax + 16, 44, 16, 30), cbox(cx - 60, cy + 84, bc.zmax + 16, 30, 8, 22))
    sump = cut(rbox(bc.xmin, bc.xmax, bc.ymin, bc.ymax, bc.zmin - 10, bc.zmin, 14, "|Z"), cyl_z(cx, cy, 16, bc.zmin - 11, bc.zmin + 1))
    carb = fuse(cbox(cx + 62, bc.ymin - 26, zc + 6, 44, 40, 40), cyl_y(cx + 62, zc + 6, 14, bc.ymin - 60, bc.ymin - 6), cyl_z(cx + 62, bc.ymin - 26, 15, zc - 40, zc - 14))
    gasket = cut(cbox(bh.xmin - 0.6, cy, zc, 1.2, bh.ylen, bh.zlen), cyl_x(cy, zc, rb + 1, bh.xmin - 2, bh.xmin + 2))
    up = bc.zlen + 60
    centre = [P("曲軸箱", "鋁合金壓鑄（含汽缸座）", 1, case), P("曲軸箱底蓋（油底殼）", "含下軸承座與油封", 1, sump, (0, 0, -70)), P("曲軸", "球墨鑄鐵，下端為 Ø25 出力軸", 1, crank, (0, 0, up)),
              P("飛輪", "鑄鐵，內嵌點火磁鐵", 1, fly, (0, 0, up + 150)), P("冷卻風扇葉片", "與飛輪一體或鎖附", 1, fins, (0, 0, up + 150)), P("點火線圈", "電晶體磁電機點火（TCI）", 1, coil, (0, 60, up + 150)),
              P("凸輪軸與正時齒輪", "塑鋼或鑄鐵，含進、排氣凸輪與減壓裝置", 1, cam, (0, -70, up)), P("化油器", "浮筒式，附阻風門與調速連桿", 1, carb, (0, -90, 0))]
    parts = [centre, P("連桿", "鋁合金，大端對開", 1, rod), [P("活塞", "鋁合金", 1, piston), P("活塞環", "兩道壓縮環＋一道油環", 3, rings), P("活塞銷", "附扣環 ×2", 1, wrist, (0, 0, -bore * 0.9))],
             P("汽缸（散熱片）", "鋁合金，鑄鐵缸套", 1, barrel), P("汽缸墊片", "", 1, gasket), P("進、排氣門", "附氣門彈簧與鎖片", 2, valves), P("汽缸頭", "鋁合金（頂置氣門 OHV）", 1, head),
             P("火星塞", "F7RTC 同級", 1, plug)]
    return stack(parts, "x", 26)


def battery_agm(lx, ly, lz, cap=""):
    """密閉式鉛酸電池（AGM）：lx×ly×lz，原點在底面一角，長邊沿 Y。"""
    zc, n, w = lz - 20, 6, (ly - 6) / 6
    case = cut(box(0, lx, 0, ly, 0, zc), *[box(3, lx - 3, 3 + k * w + 1.5, 3 + (k + 1) * w - 1.5, 3, zc + 1) for k in range(n)])
    plates = compound(*[fuse(*[box(7, lx - 7, y, y + (w - 9) / 13, 8, zc - 22) for y in D.span(3 + k * w + 4, 3 + (k + 1) * w - 4 - (w - 9) / 13, 7)],
                             box(lx / 2 - 8 + (10 if k % 2 else -10), lx / 2 + 8 + (10 if k % 2 else -10), 3 + k * w + 4, 3 + (k + 1) * w - 4, zc - 22, zc - 12)) for k in range(n)])
    links = compound(*[cbox(lx / 2 + (10 if k % 2 else -10), 3 + (k + 1) * w, zc - 9, 14, w * 0.7, 5) for k in range(n - 1)])
    lid = cut(box(0, lx, 0, ly, zc, lz - 5), *[cyl_z(lx / 2, 3 + (k + 0.5) * w, 4, zc - 1, lz) for k in range(n)])
    valves = compound(*[cyl_z(lx / 2, 3 + (k + 0.5) * w, 5.2, lz - 9, lz - 5) for k in range(n)])
    strip = box(lx / 2 - 12, lx / 2 + 12, 10, ly - 10, lz - 5, lz - 2.5)
    post = lambda y: fuse(cyl_z(lx / 2, y, 7, lz - 5, lz + 3), cbox(lx / 2, y, lz + 5, 12, 3, 8))
    parts = [P("電槽", "ABS，六格", 1, case), P("極板群", "正、負極板＋AGM 玻璃纖維隔板，每格 2 V", 6, plates), P("跨橋連接條", "鉛合金，串接相鄰兩格", 5, links), P("上蓋", "ABS，與電槽熱熔接合", 1, lid),
             P("安全閥", "橡膠帽，過壓排氣", 6, valves), P("閥蓋板", "ABS", 1, strip), P("端子", "M6 螺栓式，正、負各 1", 2, compound(post(22), post(ly - 22)))]
    return stack(parts, "z", None)


def liion_pack(lx=148, ly=100, lz=130, s=13, p=2, cell=(21.2, 70.2), spec=""):
    """鋰離子電池組（圓柱電芯，熱縮膜封裝）。電芯軸向沿 Y；lx×ly×lz 是成品外形，原點在底面一角。"""
    d, h = cell
    n = s * p
    cols = int((lx - 6) // (d + 0.8))
    rows = math.ceil(n / cols)
    pts = [(lx / 2 + (c - (cols - 1) / 2) * (d + 0.8), 8 + d / 2 + r_ * (d + 0.6)) for r_ in range(rows) for c in range(cols)][:n]
    y0 = (ly - h) / 2
    cells = compound(*[cyl_y(x, z, d / 2, y0, y0 + h) for x, z in pts])
    zt = 8 + rows * (d + 0.6) + 2
    holder = lambda ya, yb: cut(box(3, lx - 3, ya, yb, 5, zt), *[cyl_y(x, z, d / 2 + 0.2, ya - 1, yb + 1) for x, z in pts])
    nickel = lambda y: compound(*[cbox((pts[k][0] + pts[k + 1][0]) / 2, y, pts[k][1], d * 1.7, 0.3, 8) for k in range(0, n - 1, 2)])
    bms = fuse(box(8, lx - 8, 14, ly - 14, zt + 3, zt + 4.6), *[cbox(x, ly / 2 - 12, zt + 7, 9, 6, 4.5) for x in span(26, lx - 26, 6)], cbox(lx / 2, ly / 2 + 16, zt + 6.5, 30, 10, 4))
    wrap = cut(box(0, lx, 0, ly, 0, lz), box(1, lx - 1, 1, ly - 1, 1, lz + 1))
    lead = compound(cyl_z(lx * 0.3, ly * 0.72, 3.2, zt + 4, lz + 26), cyl_z(lx * 0.3 + 9, ly * 0.72, 3.2, zt + 4, lz + 26), cbox(lx * 0.3 + 4.5, ly * 0.72, lz + 36, 22, 9, 20))
    bal = compound(cbox(lx * 0.72, ly * 0.72, lz + 6, 6, 3, lz - zt + 6), cbox(lx * 0.72, ly * 0.72, lz + 14, 36, 6, 8))
    mid = [P("電芯", f"21700 鋰離子 3.6 V 5 Ah，{s} 串 {p} 並共 {n} 顆", n, cells), P("BMS 保護板", f"{s} 串，30 A 連續；過充、過放、過流、均衡", 1, bms, (0, 0, 44)),
           P("輸出線與接頭", "10 AWG 矽膠線＋XT90 防火花母頭", 1, lead, (0, 0, 70)), P("平衡線與線座", f"JST-XH {s + 1} 針", 1, bal, (0, 0, 70))]
    parts = [P("絕緣端板", "青稞紙／環氧板", 2, box(3, lx - 3, y0 - 6.5, y0 - 5.5, 5, zt)), P("鎳片", "純鎳 0.2 mm，點焊串並聯", 1, nickel(y0 - 5)), P("電芯支架", "ABS 蜂巢支架", 2, holder(y0 - 4, y0 + 6)), mid,
             P("電芯支架", "", 2, holder(y0 + h - 6, y0 + h + 4), None, True), P("鎳片", "", 1, nickel(y0 + h + 5), None, True), P("絕緣端板", "", 2, box(3, lx - 3, y0 + h + 5.5, y0 + h + 6.5, 5, zt), None, True)]
    out = stack(parts, "y", 16)
    out.append(P("熱縮膜與緩衝墊", "藍色 PVC 熱縮膜，內襯 EVA 泡棉", 1, wrap, (lx + 60, 0, 0)))
    return out


def lipo(lx=140, ly=44, lz=48, n=6, cap="6S 4000 mAh"):
    """鋰聚合物電池（軟包電芯疊成一包）：長邊沿 X。"""
    t = (lz - 4) / n
    cells = compound(*[box(8, lx - 4, 2, ly - 2, 2 + k * t + 0.4, 2 + (k + 1) * t - 0.4) for k in range(n)])
    tabs = compound(*[box(2, 8, ly * 0.2 + (ly * 0.4 if k % 2 else 0), ly * 0.2 + (ly * 0.4 if k % 2 else 0) + ly * 0.2, 2 + (k + 0.5) * t - 0.2, 2 + (k + 0.5) * t + 0.2) for k in range(n)])
    pcb = box(0, 1.6, 3, ly - 3, 3, lz - 3)
    lead = compound(cyl_x(ly * 0.35, lz * 0.7, 2.6, -34, 0), cyl_x(ly * 0.65, lz * 0.7, 2.6, -34, 0), cbox(-44, ly / 2, lz * 0.7, 20, 16, 8))
    bal = compound(cbox(-14, ly / 2, lz * 0.25, 28, 12, 1.6), cbox(-32, ly / 2, lz * 0.25, 8, 20, 6))
    wrap = cut(box(0, lx, 0, ly, 0, lz), box(-1, lx - 1, 1, ly - 1, 1, lz - 1))
    parts = [[P("主輸出線與接頭", "12 AWG 矽膠線＋XT60／XT90", 1, lead), P("平衡線與線座", f"JST-XH {n + 1} 針", 1, bal)], P("極耳連接板", "電路板，串接各電芯極耳", 1, pcb), P("極耳", "鋁（正）、鍍鎳銅（負）", 2 * n, tabs),
             P("軟包電芯", f"3.7 V，{n} 片串聯（{cap}）", n, cells), P("熱縮膜與護板", "PVC 熱縮膜，兩面加玻纖護板", 1, wrap)]
    return stack(parts, "x", 14)


# ------------------------------------------------------------------ 電路板類
def _geo(g, z):
    """板上零件的幾何：(x, y, 長, 寬, 高[, 離板高度]) 方塊、(x, y, 半徑, 高) 圓柱，或 ("零件種類", x, y, 轉角, *參數) 取 dparts 的精細零件。"""
    if isinstance(g[0], str):
        return D.solid(D.at(getattr(D, g[0])(*g[4:]), g[1], g[2], z, g[3]))
    if len(g) >= 5:
        return cbox(g[0], g[1], z + (g[5] if len(g) == 6 else 0) + g[4] / 2, g[2], g[3], g[4])
    return cyl_z(g[0], g[1], g[2], z, z + g[3])


def board(lx, ly, comps, z=0, t=1.6, name="電路板", spec="FR-4，雙面或四層", holes=True):
    """電路板＋板上零件，板中心在原點、板面朝 +Z。comps = [(名稱, 規格, 數量, [幾何…])]，幾何寫法見 _geo。回傳 (板, [零件…])。"""
    pcb = cbox(0, 0, z + t / 2, lx, ly, t)
    if holes and min(lx, ly) > 24:
        pcb = cut(pcb, *[cyl_z(sx * (lx / 2 - 3), sy * (ly / 2 - 3), 1.6, z - 1, z + t + 1) for sx in (-1, 1) for sy in (-1, 1)])
    out = []
    for nm, sp, q, geo_ in comps:
        ss = [_geo(g, z + t) for g in geo_]
        out.append(P(nm, sp, q, ss[0] if len(ss) == 1 else compound(*ss)))
    return P(name, spec, 1, pcb), out


def smd_pts(x0, x1, y0, y1, n, seed=3):
    """在一塊區域裡排 n 顆小零件的位置（固定的假亂數，每次出圖都一樣）。"""
    pts, k = [], seed
    for i in range(n):
        k = (k * 1103515245 + 12345) % 2147483648
        u = (k >> 8) % 1000 / 1000
        k = (k * 1103515245 + 12345) % 2147483648
        v = (k >> 8) % 1000 / 1000
        pts.append((x0 + (x1 - x0) * u, y0 + (y1 - y0) * v, i % 2))
    return pts


def module(lx, ly, comps, gap=None, **kw):
    """裸板模組：電路板在下、板上零件整組往上拉開。"""
    pcb, cs = board(lx, ly, comps, **kw)
    return stack([pcb, cs], "z", gap)


CONN = {"rj45": (16, "rj45", ()), "dsub9": (30.8, "dsub", (9,)), "dsub15": (39.2, "dsub", (15,)), "sma": (6.4, "sma", ()), "usb_a": (13.2, "usb_a", (1,)), "usb_c": (8.9, "usb_c", ()),
        "jst": (10, "jst", (4,)), "tb2": (10.2, "tblock", (2,)), "tb3": (15.3, "tblock", (3,)), "hdr": (15.3, "header", (6, 2))}


def power_box(lx, ly, lz, fets=6, caps=3, coil=True, fins=True, term=4, conns=(), extra=(), lid="上蓋", base="散熱底座", mcu="控制晶片", fet="功率電晶體", screws=True, gap=None, trafo=False, fets2=0):
    """有外殼的電力電子（驅動器、DC-DC、控制器、無線模組）：底座、電路板、板上零件、上蓋。中心在原點、底面 z = 0，電源端子在 −X 端，訊號接頭在 +X 端。
    板上的配置：功率電晶體沿 +Y 邊（背面鎖在殼體上）、電解電容沿 −Y 邊靠左、電感在右下、控制晶片在左中、其餘空位是小電阻電容。
    conns = [(名稱, 規格, 數量, 種類)]，種類見 CONN；extra = 另外加的板上零件（同 board 的 comps）。"""
    tb = 5 if fins else 2.5
    tray = cut(box(-lx / 2, lx / 2, -ly / 2, ly / 2, 0, lz * 0.45), box(-lx / 2 + 2.5, lx / 2 - 2.5, -ly / 2 + 2.5, ly / 2 - 2.5, tb, lz),
               *[cyl_z(sx * (lx / 2 - 5), sy * (ly / 2 - 5), 1.3, lz * 0.45 - 6, lz) for sx in (-1, 1) for sy in (-1, 1)])
    if fins:
        tray = fuse(tray, *[box(-lx / 2 + 6, lx / 2 - 6, y - 0.8, y + 0.8, -lz * 0.16, 0) for y in D.span(-ly / 2 + 5, ly / 2 - 5, max(4, int(ly / 9)))])
    bx, by = lx - 8, ly - 8
    comps = []
    if fets:
        comps.append((fet, "MOSFET（TO-220），散熱片鎖在殼體上", fets, [("to220", x, by / 2 - 4.5, 0) for x in D.span(-bx / 2 + 12, bx / 2 - 18, fets)]))
    if trafo:
        comps.append(("高頻變壓器", "鐵氧體磁芯，一、二次側隔離", 1, [("transformer", bx * 0.22, -by * 0.12, 0, min(22, bx * 0.24), min(20, by * 0.4), min(18, lz * 0.5))]))
    elif coil:
        r = min(by * 0.2, 11)
        comps.append(("環形電感", "鐵粉芯＋漆包線", 1, [("toroid", bx * 0.24, -by * 0.2, 0, r, r * 0.45, min(8, lz * 0.3), 14)]))
    if fets2:                                                    # 第二排功率電晶體沿 −Y 邊（雙路驅動器）
        comps.append((fet + "（第二路）", "MOSFET（TO-220）", fets2, [("to220", x, -by / 2 + 4.5, 180) for x in D.span(-bx / 2 + 12, bx / 2 - 18, fets2)]))
    if caps:
        r = min(5, by * 0.1)
        yc = -by / 2 + r + 3 if not fets2 else -by * 0.14
        comps.append(("電解電容", "低 ESR，105 °C", caps, [("ecap", x, yc, 0, r, min(16, lz * 0.5)) for x in D.span(-bx * 0.24, 0, caps)] if not fets2 else [("ecap", bx * 0.16 + k * (2 * r + 2), yc, 0, r, min(16, lz * 0.5)) for k in range(caps)]))
    comps.append((mcu, "QFP 封裝", 1, [("qfp", -bx * 0.2, by * 0.08, 0, min(10, by * 0.22), 1.4, 10)]))
    comps.append(("閘極驅動晶片與穩壓晶片", "SOIC", 3, [("soic", -bx * 0.2 + dx, by * 0.08 + dy, rz, 8) for dx, dy, rz in ((14, 4, 0), (14, -5, 0), (-2, -12, 90))]))
    comps.append(("電流感測電阻", "毫歐級分流器", 2, [(bx * 0.05 + k * 7, by * 0.24, 6.4, 3.2, 0.7) for k in range(2)]))
    comps.append(("表面黏著電阻與電容", "0603／0805", 24, [("smd_field", 0, 0, 0, smd_pts(-bx * 0.36, bx * 0.02, by * 0.2, by * 0.34, 8, 5) + smd_pts(-bx * 0.02, bx * 0.3, -by * 0.02, by * 0.16, 9, 7) + smd_pts(-bx * 0.38, -bx * 0.3, -by * 0.3, by * 0.04, 7, 9))]))
    if term:
        comps.append(("電源端子台", f"{term} 位，螺絲式", 1, [("tblock", -bx / 2 + 5, 0, 90, term, min(7.62, (by - 6) / term))]))
    y = -by / 2 + 6
    for nm, sp, q, kind in conns:
        w, fn, args = CONN[kind]
        geo_ = []
        for _ in range(q):
            geo_.append((fn, bx / 2 - 9, y + w / 2, -90, *args))
            y += w + 3
        comps.append((nm, sp, q, geo_))
    comps += list(extra)
    pcb, cs = board(bx, by, comps, z=tb + 3)
    posts = P("電路板銅柱", "M3×3", 4, compound(*[D.solid(D.at(D.standoff(3, 5.0, 3), sx * (bx / 2 - 3), sy * (by / 2 - 3), tb)) for sx in (-1, 1) for sy in (-1, 1)]))
    cover = cut(box(-lx / 2, lx / 2, -ly / 2, ly / 2, lz * 0.45, lz), box(-lx / 2 + 2, lx / 2 - 2, -ly / 2 + 2, ly / 2 - 2, lz * 0.45 - 1, lz - 2), box(-lx / 2 - 1, -lx / 2 + 3, -ly / 2 + 6, ly / 2 - 6, lz * 0.45 - 1, lz * 0.8),
                box(lx / 2 - 3, lx / 2 + 1, -ly / 2 + 6, ly / 2 - 6, lz * 0.45 - 1, lz * 0.8), *[cyl_z(sx * (lx / 2 - 5), sy * (ly / 2 - 5), 1.7, lz - 3, lz + 1) for sx in (-1, 1) for sy in (-1, 1)],
                *[box(x - 0.9, x + 0.9, -ly * 0.22, ly * 0.22, lz - 2.5, lz + 1) for x in D.span(lx * 0.08, lx * 0.34, 5)])
    items = [P(base, "鋁，陽極處理" if fins else "鋁或工程塑膠", 1, tray), posts, pcb, cs, P(lid, "附散熱孔", 1, cover)]
    if screws:
        items.append(P("上蓋螺絲", "M3×8 內六角", 4, compound(*[D.solid(D.at(D.screw(3, 8, "cap"), sx * (lx / 2 - 5), sy * (ly / 2 - 5), lz)) for sx in (-1, 1) for sy in (-1, 1)])))
    return stack(items, "z", gap)


def din_psu(w=40, h=125.2, d=113.5, out="24 V 10 A", gap=None):
    """DIN 軌式隔離型 DC-DC 轉換器的內部（側躺著畫：X = 高 h、Y = 深 d、Z = 寬 w）。前面板在 +Y，DIN 卡扣在 −Y。"""
    half = lambda z0, z1, zo: cut(box(-h / 2, h / 2, -d / 2, d / 2, z0, z1), box(-h / 2 + 2, h / 2 - 2, -d / 2 + 2, d / 2 - 2, z0 + zo, z1 + zo),
                                  *[box(sx * h / 2 - 17 * (sx > 0), sx * h / 2 + 17 * (sx < 0), d / 2 - 22, d / 2 + 1, z0 - 1, z1 + 1) for sx in (-1, 1)],
                                  *[box(x - 1, x + 1, -d * 0.3, d * 0.2, z0 - 1, z1 + 1) for x in D.span(-h * 0.3, h * 0.3, 9)])
    bx, by, hc = h - 8, d - 10, w - 9
    comps = [("高頻變壓器", "一、二次側隔離", 1, [("transformer", 0, -by * 0.08, 0, 26, 24, min(22, hc))]),
             ("輸入電解電容", "耐壓 100 V", 2, [("ecap", -bx * 0.3, -by * 0.3 + k * 14, 0, 6, min(20, hc)) for k in range(2)]),
             ("輸出電解電容", "低 ESR", 3, [("ecap", bx * 0.3, -by * 0.34 + k * 12, 0, 5, min(18, hc)) for k in range(3)]),
             ("一次側功率電晶體", "MOSFET（TO-220）＋鋁散熱片", 2, [("to220", -bx * 0.3 + k * 13, by * 0.12, 0) for k in range(2)] + [(-bx * 0.3 + 6.5, by * 0.12 + 5.2, 30, 2, min(20, hc))]),
             ("二次側整流器", "蕭特基（TO-220）＋鋁散熱片", 2, [("to220", bx * 0.14 + k * 13, by * 0.2, 0) for k in range(2)] + [(bx * 0.14 + 6.5, by * 0.2 + 5.2, 30, 2, min(20, hc))]),
             ("輸出電感", "環形", 1, [("toroid", bx * 0.12, -by * 0.34, 0, 9, 4, 7, 12)]),
             ("PWM 控制晶片與光耦合器", "SOIC／DIP", 3, [("soic", -bx * 0.1, by * 0.34, 0, 8), ("soic", 0, by * 0.34, 0, 8), ("soic", -bx * 0.08, -by * 0.36, 90, 8)]),
             ("輸入端子台", "螺絲式（在下）", 1, [("tblock", -bx / 2 + 7, by / 2 - 6, 0, 2, 7.62)]), ("輸出端子台", "螺絲式（在上）", 1, [("tblock", bx / 2 - 12, by / 2 - 6, 0, 4, 5.08)]),
             ("電壓調整鈕與指示燈", "Vadj、DC OK", 2, [(bx * 0.02, by / 2 - 4, 3.2, 5), ("led", -bx * 0.08, by / 2 - 4, 0)]),
             ("表面黏著電阻與電容", "", 20, [("smd_field", 0, 0, 0, smd_pts(-bx * 0.42, -bx * 0.14, -by * 0.02, by * 0.06, 8, 31) + smd_pts(bx * 0.2, bx * 0.42, by * 0.02, by * 0.12, 6, 33) + smd_pts(-bx * 0.12, bx * 0.1, by * 0.24, by * 0.3, 6, 35))])]
    pcb, cs = board(bx, by, comps, z=3)
    clip = fuse(box(-9, 9, -d / 2 - 6, -d / 2, 2, w - 2), box(-9, 9, -d / 2 - 9, -d / 2 - 6, 2, 8))
    return stack([[P("外殼（下半）", "鋁＋塑膠，附通風槽", 1, half(0, w * 0.5, 2)), P("DIN 軌卡扣", "35 mm 軌道，附彈簧", 1, clip, (0, -14, 0))], pcb, cs,
                  P("外殼（上半）", f"銘牌：輸出 {out}", 1, half(w * 0.5, w, -2))], "z", gap)


def _jetson_items():
    """NVIDIA Jetson Orin Nano 開發套件：[(名稱, 規格, 數量, [(形狀, 材質)], 層)]。載板中心在原點、板頂面 z = 0，I/O 邊在 −Y；尺寸依官方外形（載板 100×79、全高 21）。"""
    y0, items = -39.5, []
    C = lambda name, spec, q, ps, lvl=2: items.append((name, spec, q, ps, lvl))
    pcb = cut(rbox(-50, 50, -39.5, 39.5, -1.6, 0, 3), *[cyl_z(x, y, 1.6, -3, 1) for x in (-46, 46) for y in (-35.5, 35.5)])
    C("六角銅柱", "M2.5×5", 4, sum((D.at(D.standoff(5, 5.0, 2.5), x, y, -6.6) for x in (-46, 46) for y in (-35.5, 35.5)), []), 0)
    C("載板", "100×79，四角 M2.5 安裝孔", 1, [(pcb, "pcbblack")], 1)
    C("DC 電源插座", "5.5×2.5 mm，9–19 V", 1, D.at(D.dc_jack(), -42.2, y0 + 6))
    C("DisplayPort 接頭", "", 1, D.at(D.dp(), -22.3, y0 + 6.5))
    C("USB 3.2 Type-A 雙層接頭", "共 4 埠", 2, D.at(D.usb_a(2), -3.9, y0 + 6.75) + D.at(D.usb_a(2), 11.8, y0 + 6.75))
    C("RJ45 網路接頭", "GbE，附指示燈", 1, D.at(D.rj45(), 29, y0 + 8.5))
    C("USB Type-C 接頭", "裝置模式／除錯", 1, D.at(D.usb_c(), 44.3, y0 + 2.7))
    C("40 針擴充排針", "2×20，2.54 mm", 1, D.at(D.header(20, 2), 46.4, 6, rz=90))
    C("CSI 相機接頭", "22 針軟排線座", 2, D.at(D.fpc(14), -46.8, -24, rz=90) + D.at(D.fpc(14), -46.8, -3, rz=90))
    C("風扇接頭", "4 針 PWM", 1, D.at(D.jst(4, 1.25), -45.5, 22, rz=90))
    C("12 針按鍵排針", "電源鍵、重置、強制回復", 1, D.at(D.header(6, 2), -28, 36.6))
    C("SO-DIMM 插槽", "260 針，兩側金屬卡扣臂", 1, D.at(D.sodimm(), -6, -14))
    C("降壓電感與電源晶片", "板上電源轉換", 3, D.at(D.inductor(6, 3), -44, -15.5) + D.at(D.inductor(6, 3), -36, -22) + D.at(D.soic(8), -30, -22))
    C("表面黏著電阻與電容", "0402／0603", 30, D.smd_field(smd_pts(-24, 40, -23.5, -19.5, 16, 11) + smd_pts(-44, -40, 2, 16, 6, 13) + smd_pts(32, 42, -16, 34, 8, 17), (1.0, 0.5, 0.35)))
    zm = 2.8                                                     # 模組插在插槽裡，離載板面 2.8
    som = cut(box(-40.8, 28.8, -12.4, 32.6, zm, zm + 1.2), cyl_z(-36, 29.5, 1.5, zm - 1, zm + 2), cyl_z(24, 29.5, 1.5, zm - 1, zm + 2))
    C("運算模組電路板", "Jetson Orin Nano 8 GB，69.6×45", 1, [(som, "pcb")], 3)
    C("系統晶片", "NVIDIA Orin SoC", 1, D.at(D.bga(17, 17, 1.2), -6, 12, zm + 1.2), 3)
    C("記憶體", "LPDDR5 8 GB", 1, D.at(D.bga(12, 8, 1.0, lid=False), -27, 12, zm + 1.2), 3)
    C("電源管理晶片與電感", "", 3, D.at(D.qfp(6, 1.0, 8), 16, 22, zm + 1.2) + D.at(D.inductor(5, 2.5), 17, 7, zm + 1.2) + D.at(D.inductor(5, 2.5), 17, 0, zm + 1.2), 3)
    C("模組上的電阻與電容", "0402", 24, D.at(D.smd_field(smd_pts(-38, 26, -10, -2, 14, 21) + smd_pts(-38, -16, 22, 30, 10, 23), (1.0, 0.5, 0.35)), 0, 0, zm + 1.2), 3)
    C("模組固定螺絲與銅柱", "M2.5", 2, sum((D.at(D.standoff(2.8, 4.5, 2.5), x, 29.5) + D.at(D.screw(2.5, 5, "pan"), x, 29.5, zm + 1.2) for x in (-36, 24)), []), 3)
    zh = zm + 3.4                                                # 散熱器底面
    base = box(-38, 26, -10, 32, zh, zh + 1.5)
    fins = D.at(D.heatsink(16, 42, 0.01, 6.7, 11, along="x"), -30, 11, zh + 1.5)
    shroud = cut(box(-22, 26, -10, 32, zh + 1.5, zh + 8.2), cyl_z(2, 11, 18.5, zh, zh + 9), box(-22.1, -19.5, -8, 30, zh + 1.5, zh + 7))
    C("散熱器", "鋁，底板＋鰭片＋風罩", 1, [(base, "anoblack")] + fins + [(shroud, "anoblack")], 4)
    C("風扇", "5 V PWM，11 片葉片", 1, D.at(D.fan_rotor(35, 6, 11), 2, 11, zh + 1.6), 5)
    return items


def jetson_orin_nano():
    """Jetson Orin Nano 開發套件的組成圖零件：銅柱、載板、板上接頭、模組、散熱器、風扇，由下往上拉開。"""
    lv = {}
    for name, spec, q, ps, k in _jetson_items():
        lv.setdefault(k, []).append(P(name, spec, q, D.solid(ps)))
    return stack([lv[k] for k in sorted(lv)], "z", 30)


def jetson_pieces():
    """給 3D 模型：[(形狀, 材質)]（同材質的合成一件），原點在銅柱底面中心；另回傳接線點。"""
    by = {}
    for _n, _s, _q, ps, _k in _jetson_items():
        for sh, m in ps:
            by.setdefault(m, []).append(sh.translate(V(0, 0, 6.6)))
    zt, y = 6.6, -45.5
    ports = {"dc": (-42.2, y, zt + 6.5), "eth": (29, y, zt + 7), "usb1": (-3.9, y, zt + 11.5), "usb2": (-3.9, y, zt + 3.8), "usb3": (11.8, y, zt + 11.5), "usb4": (11.8, y, zt + 3.8), "usbc": (44.3, y + 2, zt + 1.6)}
    return [(compound(*ss), m) for m, ss in by.items()], ports


# ------------------------------------------------------------------ 面板元件、指示件
def panel_device(steps, d=22, blocks=(("常開接點塊", "1 NO，螺絲端子"),), head="操作頭", head_spec="", extra=None, gap=None):
    """Ø22／Ø19 面板元件（按鈕、急停、鑰匙開關），軸向沿 Z：面板在 z = 0，操作頭朝 +Z。steps = 操作頭的 [(半徑, 高)]。"""
    z, hs = 0, []
    for r, h in steps:
        hs.append(cyl_z(0, 0, r, z, z + h))
        z += h
    headp = fuse(*hs, ring_z(-13, 0, d / 2, d / 2 - 2.5))
    nb = len(blocks)
    bl = lambda k: fuse(cbox((k - (nb - 1) / 2) * 11, 0, -33, 10, 30, 22), cbox((k - (nb - 1) / 2) * 11, 12, -45, 4, 4, 3), cbox((k - (nb - 1) / 2) * 11, -12, -45, 4, 4, 3))
    parts = []
    names = {}
    for k, (nm, sp) in enumerate(blocks):
        parts.append(P(nm, sp, sum(1 for b in blocks if b[0] == nm), bl(k), None, nm in names))
        names[nm] = 1
    grp = parts
    out = [grp, P("接點座（固定夾）", "卡在操作頭尾端，鎖緊螺絲 ×1", 1, cut(cbox(0, 0, -18, 30, 40, 8), cyl_z(0, 0, d / 2 - 2.5, -23, -13))),
           P("固定螺帽", f"M{d:g}，面板背面鎖緊", 1, cut(hexprism(d + 7, 5).translate(V(0, 0, -8)), cyl_z(0, 0, d / 2, -9, -2))), P("防水墊圈", "NBR", 1, ring_z(-1.2, 0, d / 2 + 4, d / 2)),
           P(head, head_spec, 1, headp)]
    if extra:
        out.append(extra)
    return stack(out, "z", gap)


def voltmeter(r=16, gap=None):
    """Ø28 圓形數位電壓錶，軸向沿 Z。"""
    disp, cs = board(20, 20, [("七段顯示器", "三位數 LED", 1, [(0, 2, 16, 9, 5)]), ("量測晶片與分壓電阻", "", 1, [(0, -6, 8, 4, 1.5)])], z=-8)
    parts = [P("引線", "紅、黑各 1，附 6.3 mm 插片", 2, compound(cyl_z(-4, 0, 1.2, -44, -24), cyl_z(4, 0, 1.2, -44, -24))), P("後殼", "ABS，外螺紋 M28", 1, cut(cyl_z(0, 0, 14, -24, 0), cyl_z(0, 0, 12, -22, 1))),
             P("固定螺帽", "塑膠，面板背面鎖緊", 1, ring_z(-9, -4, 19, 14)), disp, cs, P("前框與鏡片", "ABS 前框＋壓克力鏡片", 1, fuse(ring_z(0, 6, r, 12), cyl_z(0, 0, 12, 4, 5.5)))]
    return stack(parts, "z", gap)


def beacon_led(rb=26, hb=12, rd=22, hd=44, gap=None):
    """LED 閃光警示燈，軸向沿 Z。rb×hb 底座、rd×hd 燈罩。"""
    drv, cs = board(rb * 1.3, rb * 1.3, [("驅動晶片與電容", "定電流、閃爍控制", 1, [(0, 0, 8, 6, 3), (8, 6, 3, 6)])], z=hb + 1)
    led = fuse(cyl_z(0, 0, rd * 0.34, hb + 6, hb + hd * 0.55), *[cbox(rd * 0.36 * math.cos(t), rd * 0.36 * math.sin(t), hb + 8 + k * 7, 3, 3, 3) for t in span(0, 2 * math.pi * 5 / 6, 6) for k in range(3)])
    dome = fuse(ring_z(hb, hb + hd - rd, rd, rd - 2), sphere((0, 0, hb + hd - rd), rd).cut(sphere((0, 0, hb + hd - rd), rd - 2)).cut(cyl_z(0, 0, rd + 1, hb - rd, hb + hd - rd)))
    base = cut(cyl_z(0, 0, rb, 0, hb), cyl_z(0, 0, rb - 3, 3, hb + 1), cyl_z(0, 0, 4, -1, 4))
    parts = [P("固定螺絲與引線", "M4 ×2；紅、黑引線穿過底孔", 2, compound(cyl_z(rb * 0.6, 0, 2, -14, 2), cyl_z(-rb * 0.6, 0, 2, -14, 2), cyl_z(0, 0, 2.2, -22, 0))), P("底座", "ABS 或鋁", 1, base),
             P("密封墊圈", "矽膠", 1, ring_z(hb, hb + 1, rb, rb - 4)), drv, cs, P("LED 燈柱", "琥珀色 LED ×18", 1, led), P("燈罩", "聚碳酸酯，琥珀色", 1, dome)]
    return stack(parts, "z", gap)


def estop_box(w=86, h=30, gap=None):
    """急停按鈕盒：w×w×h 的盒子，上面一顆 Ø40 蘑菇頭急停和一顆復歸按鈕。盒中心在原點，底面 z = 0。"""
    bottom = cut(rbox(-w / 2, w / 2, -w / 2, w / 2, 0, h * 0.4, 6, "|Z"), box(-w / 2 + 3, w / 2 - 3, -w / 2 + 3, w / 2 - 3, 3, h))
    top = cut(rbox(-w / 2, w / 2, -w / 2, w / 2, h * 0.4, h, 6, "|Z"), box(-w / 2 + 3, w / 2 - 3, -w / 2 + 3, w / 2 - 3, h * 0.4 - 1, h - 3), cyl_z(-14, 0, 11.2, h - 4, h + 1), cyl_z(24, 0, 11.2, h - 4, h + 1))
    es = fuse(cyl_z(-14, 0, 15, h, h + 5), cyl_z(-14, 0, 12, h + 5, h + 16), cyl_z(-14, 0, 20, h + 16, h + 28), ring_z(h - 14, h, 11, 8.5, -14, 0))
    rs = fuse(cyl_z(24, 0, 14.5, h, h + 4), cyl_z(24, 0, 11, h + 4, h + 9), ring_z(h - 14, h, 11, 8.5, 24, 0))
    blk = lambda x, k: cbox(x + k * 11, 0, h - 26, 10, 30, 16)
    gland = fuse(to_y(hexprism(22, 6, "x")).translate(V(0, -w / 2 - 6, h * 0.22)), cyl_y(0, h * 0.22, 8, -w / 2 - 18, -w / 2 - 6))
    screws = compound(*[fuse(cyl_z(sx * (w / 2 - 6), sy * (w / 2 - 6), 1.8, h - 8, h), cyl_z(sx * (w / 2 - 6), sy * (w / 2 - 6), 3.2, h, h + 2)) for sx in (-1, 1) for sy in (-1, 1)])
    parts = [[P("盒底", "ABS／聚碳酸酯，黃色", 1, bottom), P("電纜固定頭", "M16×1.5，IP67", 1, gland, (0, -22, 0))],
             [P("常閉接點塊", "強制斷開，接安全繼電器兩個通道", 2, compound(blk(-14, -0.5), blk(-14, 0.5))), P("常開接點塊", "復歸用", 1, blk(24, 0))], P("盒蓋", "ABS／聚碳酸酯，黃色，附密封條", 1, top),
             [P("急停操作頭", "Ø40 紅色蘑菇頭，旋轉釋放", 1, es), P("復歸按鈕", "Ø22 綠色自復", 1, rs)], P("盒蓋螺絲", "不鏽鋼 M4", 4, screws)]
    return stack(parts, "z", gap)


def contactor(D=56, H=62, gap=None):
    """密封式直流接觸器，軸向沿 Z：底面 z = 0，主接點螺柱朝 +Z。"""
    r = D / 2
    base = cut(fuse(cyl_z(0, 0, r, 0, 4), box(-r - 12, r + 12, -9, 9, 0, 4)), cyl_z(-r - 6, 0, 2.8, -1, 5), cyl_z(r + 6, 0, 2.8, -1, 5))
    can = cut(cyl_z(0, 0, r, 4, H * 0.72), cyl_z(0, 0, r - 2, 3, H * 0.72 - 2), cyl_z(0, 0, r * 0.5, H * 0.72 - 3, H))
    cer = cut(cyl_z(0, 0, r * 0.86, H * 0.72, H), cyl_z(0, 0, r * 0.7, H * 0.72 - 1, H - 4))
    stud = lambda x: fuse(cyl_z(x, 0, 4, H - 12, H + 16), cyl_z(x, 0, 7, H - 4, H))
    nut = lambda x: compound(ring_z(H + 2, H + 3.5, 8.5, 4.2, x, 0), cut(hexprism(13, 6).translate(V(x, 0, H + 4)), cyl_z(x, 0, 4, H + 3, H + 11)))
    lead = compound(cyl_y(-6, H * 0.3, 1.3, r - 1, r + 26), cyl_y(6, H * 0.3, 1.3, r - 1, r + 26))
    parts = [P("安裝底座", "鋼板，孔距依型錄", 1, base), P("線圈", "漆包線繞組＋骨架，內建節能電路", 1, ring_z(8, H * 0.5, r * 0.84, r * 0.34)), P("動鐵芯與推桿", "", 1, fuse(cyl_z(0, 0, r * 0.3, 12, H * 0.5), cyl_z(0, 0, 3, H * 0.5, H * 0.74))),
             P("復歸彈簧", "", 1, ring_z(H * 0.5, H * 0.6, r * 0.28, r * 0.2)), P("動接點橋", "銅合金鍍銀", 1, cbox(0, 0, H * 0.76, r * 1.2, 10, 3)),
             [P("外殼", "鋼殼，內充氣體密封", 1, can), P("線圈引線", "", 2, lead, (0, 14, 0))], P("陶瓷密封座", "氧化鋁陶瓷，釬焊", 1, cer),
             P("主接點螺柱", "銅，M8", 2, compound(stud(-r * 0.42), stud(r * 0.42))), P("螺帽與彈簧墊圈", "M8", 2, compound(nut(-r * 0.42), nut(r * 0.42)))]
    return stack(parts, "z", gap)


def anl_holder(lx=96, ly=40, lz=22, amp=60, gap=None):
    """ANL 保險絲座，中心在原點、底面 z = 0。"""
    px = lx * 0.3
    base = cut(fuse(box(-lx / 2, lx / 2, -ly / 2, ly / 2, 0, lz * 0.5), box(-lx / 2, -lx / 2 + 6, -ly / 2, ly / 2, 0, lz), box(lx / 2 - 6, lx / 2, -ly / 2, ly / 2, 0, lz)), cyl_z(-lx / 2 + 10, ly / 2 - 6, 2.5, -1, lz), cyl_z(lx / 2 - 10, -ly / 2 + 6, 2.5, -1, lz))
    studs = compound(*[fuse(cyl_z(s * px, 0, 4, lz * 0.5 - 6, lz * 0.5 + 18), hexprism(13, 4).translate(V(s * px, 0, lz * 0.5))) for s in (-1, 1)])
    fuse_ = cut(fuse(box(-px - 9, px + 9, -9.5, 9.5, lz * 0.5 + 5, lz * 0.5 + 7), cbox(0, 0, lz * 0.5 + 6, px * 0.9, 16, 9)), cyl_z(-px, 0, 4.3, 0, lz * 2), cyl_z(px, 0, 4.3, 0, lz * 2))
    nuts = compound(*[fuse(ring_z(lz * 0.5 + 8, lz * 0.5 + 9.5, 8.5, 4.2, s * px, 0), cut(hexprism(13, 6).translate(V(s * px, 0, lz * 0.5 + 10)), cyl_z(s * px, 0, 4, 0, lz * 2))) for s in (-1, 1)])
    cover = cut(box(-lx / 2 + 6.5, lx / 2 - 6.5, -ly / 2, ly / 2, lz * 0.5 + 2, lz + 12), box(-lx / 2 + 5, lx / 2 - 5, -ly / 2 + 2, ly / 2 - 2, lz * 0.5, lz + 10))
    return stack([P("絕緣座", "酚醛或 PA66", 1, base), P("螺柱", "M8 黃銅", 2, studs), P("ANL 保險絲", f"{amp} A，32 V DC 以上（48 V 系統請選 80 V 級）", 1, fuse_), P("螺帽與墊圈", "M8", 2, nuts), P("透明護蓋", "聚碳酸酯", 1, cover)], "z", gap)


def fuse_box(lx=130, ly=48, lz=36, n=6, gap=None):
    """片式保險絲盒（附正負匯流排），中心在原點、底面 z = 0。"""
    xs = span(-lx / 2 + 26, lx / 2 - 14, n)
    base = cut(box(-lx / 2, lx / 2, -ly / 2, ly / 2, 0, lz * 0.42), *[cbox(x, 0, lz * 0.42, 7, 22, 8) for x in xs])
    plus = fuse(box(-lx / 2 + 6, lx / 2 - 6, 6, 12, lz * 0.2, lz * 0.2 + 1.5), cyl_z(-lx / 2 + 12, 9, 3, lz * 0.2, lz * 0.2 + 16))
    minus = fuse(box(-lx / 2 + 6, lx / 2 - 6, -ly / 2 + 3, -ly / 2 + 9, lz * 0.42, lz * 0.42 + 1.5), cyl_z(-lx / 2 + 12, -ly / 2 + 6, 3, lz * 0.42, lz * 0.42 + 14), *[cyl_z(x, -ly / 2 + 6, 1.8, lz * 0.42, lz * 0.42 + 5) for x in xs])
    outs = compound(*[fuse(cbox(x, -7, lz * 0.3, 6.3, 0.8, 12), cbox(x, -11, lz * 0.42 + 2, 6.3, 8, 0.8)) for x in xs])
    fz = compound(*[fuse(cbox(x, 0, lz * 0.42 + 9, 5, 19, 12), cbox(x, 7, lz * 0.42, 0.8, 5, 8), cbox(x, -7, lz * 0.42, 0.8, 5, 8)) for x in xs])
    cover = cut(box(-lx / 2, lx / 2, -ly / 2, ly / 2, lz * 0.42 + 1, lz), box(-lx / 2 + 2, lx / 2 - 2, -ly / 2 + 2, ly / 2 - 2, lz * 0.42, lz - 2))
    return stack([P("底座", "PA66，附安裝孔", 1, base), [P("正極匯流排", "黃銅鍍錫，M6 螺柱", 1, plus), P("輸出插片", "6.3 mm 快速接頭", n, outs)], P("負極匯流排", "黃銅鍍錫，M6 螺柱＋螺絲 ×" + str(n), 1, minus),
                  P("片式保險絲", "ATO／ATC（48 V 系統請選 58 V 或 80 V 級）", n, fz), P("透明護蓋", "聚碳酸酯，附標籤", 1, cover)], "z", gap)


def precharge(gap=None):
    """預充電模組：鋁殼電阻＋延時繼電器，裝在一片小板上。"""
    res = fuse(box(-25, 25, -14, 14, 3, 31), *[box(-25, 25, y - 0.8, y + 0.8, 31, 35) for y in span(-11, 11, 6)], cyl_x(0, 17, 3, -36, 36))
    lugs = compound(cbox(-40, 0, 17, 8, 7, 1), cbox(40, 0, 17, 8, 7, 1))
    relay = box(-14, 14, 24, 37, 12, 40)
    sock = fuse(box(-16, 16, 22, 39, 3, 12), *[cbox(x, 30.5, 1.5, 3, 5, 3) for x in (-11, -4, 4, 11)])
    plate = cut(box(-48, 48, -20, 44, 0, 3), *[cyl_z(sx * 43, y, 2.3, -1, 4) for sx in (-1, 1) for y in (-15, 39)])
    return stack([P("安裝板", "鋁板 t3", 1, plate), [P("鋁殼電阻", "47 Ω／50 W（金色鋁殼，底面塗導熱膏）", 1, res), P("電阻接線片", "焊片式", 2, lugs), P("繼電器底座", "螺絲端子", 1, sock)],
                  P("延時繼電器", "24 V 線圈，通電延時 0.1–10 s", 1, relay)], "z", gap)


def safety_relay(w=22.5, h=98, d=114, gap=None):
    """DIN 軌式安全繼電器：寬 w（沿 Y）、高 h（沿 Z）、深 d（沿 X，前面板在 +X）。"""
    shell_a = cut(box(-d / 2, d / 2, -w / 2, 0, -h / 2, h / 2), box(-d / 2 + 2, d / 2 - 2, -w / 2 + 1.5, 1, -h / 2 + 2, h / 2 - 2))
    shell_b = cut(box(-d / 2, d / 2, 0, w / 2, -h / 2, h / 2), box(-d / 2 + 2, d / 2 - 2, -1, w / 2 - 1.5, -h / 2 + 2, h / 2 - 2))
    pcb = box(-d / 2 + 6, d / 2 - 8, -0.8, 0.8, -h / 2 + 14, h / 2 - 14)
    rel = compound(box(-d / 2 + 14, -d / 2 + 44, 0.8, 9, -h / 2 + 18, -2), box(-d / 2 + 14, -d / 2 + 44, 0.8, 9, 2, h / 2 - 18))
    trafo = box(d / 2 - 44, d / 2 - 22, 0.8, 9, -14, 14)
    term = compound(*[box(x0, x0 + 22, -w / 2 + 1, w / 2 - 1, z0, z0 + 11) for x0 in (-d / 2 + 6, d / 2 - 40) for z0 in (-h / 2 - 1, h / 2 - 10)])
    face = fuse(box(d / 2, d / 2 + 1.2, -w / 2 + 2, w / 2 - 2, -h / 2 + 22, h / 2 - 22), *[cyl_x(0, z, 1.6, d / 2, d / 2 + 2.2) for z in (-12, 0, 12)])
    clip = box(-d / 2 - 4, -d / 2, -w / 2 + 3, w / 2 - 3, -h / 2 + 4, -h / 2 + 22)
    parts = [[P("外殼（左半）", "PA66，黃色", 1, shell_a), P("DIN 軌卡扣", "35 mm 軌道", 1, clip, (-18, 0, 0))],
             [P("電路板", "雙通道監控電路", 1, pcb), P("強制導引繼電器", "兩顆串聯，接點互相監控（EN 61810-3）", 2, rel), P("電源與邏輯電路", "24 V DC", 1, trafo)],
             [P("外殼（右半）", "PA66，黃色", 1, shell_b), P("前面板與指示燈", "電源、通道 1、通道 2", 1, face, (16, 0, 0))], P("插拔式端子排", "螺絲或彈片式，上下各兩排", 4, term, (0, 0, 0))]
    out = stack(parts, "y", gap)
    out[-1]["ex"] = (0, out[-1]["ex"][1], 0)
    return out


def imu(lx=34, ly=34, lz=17, conn="板端 USB／RS-232 接頭", gap=None):
    """慣性量測單元：鋁殼＋一片電路板。中心在原點、底面 z = 0。"""
    base = cut(box(-lx / 2, lx / 2, -ly / 2, ly / 2, 0, lz * 0.35), box(-lx / 2 + 2, lx / 2 - 2, -ly / 2 + 2, ly / 2 - 2, 2, lz), *[cyl_z(sx * (lx / 2 - 3.5), sy * (ly / 2 - 3.5), 1.4, -1, lz) for sx in (-1, 1) for sy in (-1, 1)])
    pcb, cs = board(lx - 6, ly - 6, [("三軸陀螺儀＋加速度計", "MEMS", 1, [(-3, 2, 4, 4, 1.2)]), ("三軸磁力計", "", 1, [(6, 6, 3, 3, 1)]), ("微控制器", "姿態解算", 1, [(4, -5, 6, 6, 1.2)]),
                                    (conn, "", 1, [(-lx / 2 + 7.5, -4, 7, 9, 4)])], z=3.5)
    top = cut(box(-lx / 2, lx / 2, -ly / 2, ly / 2, lz * 0.35, lz), box(-lx / 2 + 2, lx / 2 - 2, -ly / 2 + 2, ly / 2 - 2, lz * 0.35 - 1, lz - 2), box(-lx / 2 - 1, -lx / 2 + 3, -9, 1, lz * 0.35 - 1, lz * 0.75))
    screws = compound(*[fuse(cyl_z(sx * (lx / 2 - 3.5), sy * (ly / 2 - 3.5), 1.2, lz - 6, lz), cyl_z(sx * (lx / 2 - 3.5), sy * (ly / 2 - 3.5), 2.2, lz, lz + 1.5)) for sx in (-1, 1) for sy in (-1, 1)])
    return stack([P("底座", "鋁，陽極處理，安裝孔 ×4", 1, base), pcb, cs, P("上蓋", "鋁，橘色陽極處理", 1, top), P("螺絲", "M2.5", 4, screws)], "z", gap)


def lidar16(D=103, H=72, gap=None):
    """16 線旋轉式光達，軸向沿 Z。"""
    r = D / 2
    base = fuse(cyl_z(0, 0, r, 0, H * 0.2), to_y(cyl_x(0, 0, 4, 0, 30)).translate(V(0, r - 4, H * 0.1)))
    motor = fuse(cyl_z(0, 0, r * 0.3, H * 0.2, H * 0.36), cyl_z(0, 0, 4, H * 0.36, H * 0.8))
    mb = cut(cyl_z(0, 0, r * 0.86, H * 0.22, H * 0.22 + 1.6), cyl_z(0, 0, r * 0.34, 0, H))
    head = fuse(ring_z(H * 0.4, H * 0.44, r * 0.8, 5), cbox(r * 0.3, 0, H * 0.6, 6, r * 1.2, H * 0.3), cbox(-r * 0.3, 0, H * 0.6, 6, r * 1.2, H * 0.3), *[cyl_x(s * r * 0.3, H * 0.6, r * 0.14, r * 0.3, r * 0.72) for s in (-1, 1)])
    win = ring_z(H * 0.2, H * 0.84, r, r - 2.5)
    cap = cyl_z(0, 0, r, H * 0.84, H)
    parts = [P("底座", "鋁，底面 1/4-20 螺孔與定位銷孔，側出纜線", 1, base), P("主電路板", "電源、乙太網路、時間同步", 1, mb), P("馬達與軸承", "無刷，5–20 Hz", 1, motor),
             P("旋轉光學組", "16 組 905 nm 雷射發射與接收，含鏡片", 1, head), P("光學窗", "紅外線穿透的聚碳酸酯筒", 1, win), P("上蓋", "鋁", 1, cap)]
    return stack(parts, "z", gap)


def stereo_cam(lx=175, ly=33, lz=30, base_line=120, usb="USB-C 傳輸線", gap=None, extra=()):
    """雙目相機：長邊沿 X，鏡頭朝 +Y。中心在原點。"""
    lens = lambda x: fuse(cyl_y(x, 0, lz * 0.3, ly * 0.05, ly * 0.42), cbox(x, ly * 0.02, 0, lz * 0.8, 1.6, lz * 0.8))
    front = cut(box(-lx / 2, lx / 2, 0, ly / 2, -lz / 2, lz / 2), box(-lx / 2 + 2, lx / 2 - 2, -1, ly / 2 - 2, -lz / 2 + 2, lz / 2 - 2), *[cyl_y(s * base_line / 2, 0, lz * 0.3, 0, ly) for s in (-1, 1)])
    rear = fuse(cut(box(-lx / 2, lx / 2, -ly / 2, 0, -lz / 2, lz / 2), box(-lx / 2 + 2, lx / 2 - 2, -ly / 2 + 2, 1, -lz / 2 + 2, lz / 2 - 2)), *[box(x - 0.6, x + 0.6, -ly / 2 - 2.5, -ly / 2, -lz / 2 + 3, lz / 2 - 3) for x in span(-lx * 0.3, lx * 0.3, 9)])
    pcb = box(-lx / 2 + 5, lx / 2 - 5, -3, -1.4, -lz / 2 + 4, lz / 2 - 4)
    chips = compound(cbox(0, -4.2, 0, 12, 1.6, 12), cbox(lx * 0.22, -4, 0, 5, 1.2, 5))
    cable = compound(cbox(-lx / 2 + 16, -ly / 2 - 6, 0, 9, 12, 4), cyl_y(-lx / 2 + 16, 0, 2.2, -ly / 2 - 40, -ly / 2 - 12))
    mid = [P("主電路板", "影像處理與 USB 介面", 1, pcb), P("處理晶片與慣性感測器", "", 1, chips)]
    for nm, sp, q, sh in extra:
        mid.append(P(nm, sp, q, sh))
    parts = [P(usb, "", 1, cable), P("後殼（散熱）", "鋁，鰭片", 1, rear), mid, P("鏡頭與影像感測模組", f"基線 {base_line:g}", 2, compound(lens(-base_line / 2), lens(base_line / 2))), P("前殼", "鋁，鏡頭窗附保護鏡片", 1, front)]
    return stack(parts, "y", gap)


def antenna(L=270, conn="N 型", gap=10):
    """鞭狀天線＋穿板接頭座，軸向沿 Z（面板在 z = 0）。"""
    seat = fuse(cyl_z(0, 0, 8, -18, 0), cyl_z(0, 0, 11, 0, 3), cyl_z(0, 0, 6.5, 3, 16))
    whip = fuse(cyl_z(0, 0, 6.5, 16, 34), cyl_z(0, 0, 5, 34, L * 0.5), cyl_z(0, 0, 4, L * 0.5, L))
    parts = [P("固定螺帽", "", 1, cut(hexprism(19, 4).translate(V(0, 0, -10)), cyl_z(0, 0, 8, -11, -5))), P("鎖緊墊圈", "", 1, ring_z(-4, -3, 11, 8)), P(conn + "穿板接頭座", "附防水墊圈，背面接同軸饋線", 1, seat),
             P("天線本體", "2.4／5 GHz 全向，玻纖桿", 1, whip)]
    return stack(parts, "z", gap)


def led_bar(L=79, w=16, h=14, gap=None):
    """LED 燈條：長邊沿 X。"""
    ch = cut(box(-L / 2, L / 2, -w / 2, w / 2, 0, h * 0.7), box(-L / 2 - 1, L / 2 + 1, -w / 2 + 1.5, w / 2 - 1.5, 2, h))
    pcb, cs = board(L - 6, w - 5, [("LED 燈珠", "白光 5630／2835", 6, [(x, 0, 3, 3, 1) for x in span(-L / 2 + 10, L / 2 - 10, 6)]), ("限流電阻", "", 2, [(x, 3, 2, 1.2, 0.6) for x in (-L / 4, L / 4)])], z=2.5, t=1.2, name="鋁基電路板", spec="MCPCB")
    lens = box(-L / 2, L / 2, -w / 2 + 1.5, w / 2 - 1.5, h * 0.7, h)
    cap = lambda s: box(s * L / 2, s * L / 2 + s * 2.5, -w / 2, w / 2, 0, h) if s > 0 else box(-L / 2 - 2.5, -L / 2, -w / 2, w / 2, 0, h)
    wire = cyl_x(0, h * 0.35, 1.6, -L / 2 - 30, -L / 2 - 2.5)
    out = stack([P("鋁殼", "鋁擠型，兼散熱", 1, ch), pcb, cs, P("擴散罩", "乳白聚碳酸酯", 1, lens)], "z", gap)
    out += [P("端蓋", "矽膠密封，IP67", 2, cap(-1), (-14, 0, 0)), P("端蓋", "", 2, cap(1), (14, 0, 0), True), P("電源線", "2 芯，紅、黑", 1, wire, (-30, 0, 0))]
    return out


def handle(pitch=240, h=65, d=22, gap=None):
    """彎管把手：兩腳沿 X 排列、朝 −Z 鎖附。"""
    bar = fuse(cyl_x(0, h, d / 2, -pitch / 2, pitch / 2), cyl_z(-pitch / 2, 0, d / 2, 0, h), cyl_z(pitch / 2, 0, d / 2, 0, h), sphere((-pitch / 2, 0, h), d / 2), sphere((pitch / 2, 0, h), d / 2))
    grip = ring_x(-pitch * 0.3, pitch * 0.3, d / 2 + 3, d / 2, 0, h)
    fl = lambda x: cut(cyl_z(x, 0, d * 0.9, -3, 0), cyl_z(x - d * 0.6, 0, 2.7, -4, 1), cyl_z(x + d * 0.6, 0, 2.7, -4, 1))
    bolts = compound(*[cyl_z(x + s * d * 0.6, 0, 2.5, -22, -3) for x in (-pitch / 2, pitch / 2) for s in (-1, 1)])
    return stack([P("固定螺栓", "M5 內六角，由下方鎖入", 4, bolts), P("法蘭座", "不鏽鋼，焊在管端", 2, compound(fl(-pitch / 2), fl(pitch / 2))), P("彎管", f"SUS304 Ø{d:g} 管", 1, bar), P("橡膠握套", "", 1, grip)], "z", gap)


# ------------------------------------------------------------------ 小型馬達、伺服機
def gearmotor_25d(L_motor=31, L_gear=21, D=25, gap=7):
    """25D 金屬齒輪直流減速馬達，軸向沿 X：輸出軸朝 +X。"""
    r = D / 2
    motor = fuse(cyl_x(0, 0, r - 0.3, -L_motor, 0), cyl_x(0, 0, 3, -L_motor - 2, -L_motor), cbox(-L_motor - 3, 6, 0, 4, 1, 4), cbox(-L_motor - 3, -6, 0, 4, 1, 4))
    plate = lambda x: cut(cyl_x(0, 0, r, x, x + 1.2), cyl_x(0, 0, 1.6, x - 1, x + 3))
    post = compound(*[cyl_x(0.82 * r * math.cos(t), 0.82 * r * math.sin(t), 1.4, 0, L_gear) for t in (0.6, 2.2, 3.9, 5.4)])
    gears = compound(gear_x(4, 7, 6, 12, y=4, z=3), gear_x(8, 11, 7, 14, y=-4, z=2), gear_x(12, 15, 7.5, 14, y=2, z=-4), gear_x(15.5, 19, 8, 16))
    shaft = cut(cyl_x(0, 0, 2, 15, L_gear + 12.5), box(L_gear + 2, L_gear + 13, -3, 3, 1.5, 3))
    parts = [P("直流馬達", "12 V 有刷，碳刷式", 1, motor), P("馬達小齒輪", "黃銅，壓入馬達軸", 1, gear_x(1, 4, 3, 9)), P("齒輪箱板", "黃銅板 ×3", 3, compound(plate(0), plate(L_gear * 0.5), plate(L_gear - 1.2))),
             P("支柱", "", 4, post), P("減速齒輪組", "金屬正齒輪，9.7:1", 1, gears), P("輸出軸", "Ø4 D 形", 1, shaft), P("輸出軸襯套", "黃銅含油襯套", 1, ring_x(L_gear, L_gear + 3, 3.5, 2))]
    return stack(parts, "x", gap)


def outrunner(Ds=25, Hs=14, gap=7):
    """外轉子無刷馬達，軸向沿 Z：底座在下，轉子鐘罩在上。Ds×Hs 是定子尺寸（如 2514）。"""
    ro = Ds / 2 + 3.5
    base = cut(fuse(cyl_z(0, 0, ro, 0, 4), cyl_z(0, 0, 5, 4, 4 + Hs + 2)), cyl_z(0, 0, 2.6, -1, 4 + Hs + 3), *[cyl_z(8 * math.cos(t), 8 * math.sin(t), 1.6, -1, 5) for t in span(0.785, 0.785 + 4.712, 4)])
    stator = to_z(cyl_x(0, 0, Ds / 2, 0, Hs).cut(cyl_x(0, 0, 5.2, -1, Hs + 1)).cut(compound(*[cbox(Hs / 2, (Ds / 2 - 1.5) * math.cos(t), (Ds / 2 - 1.5) * math.sin(t), Hs + 2, 2.2, 2.2) for t in span(0, 2 * math.pi * 11 / 12, 12)]))).translate(V(0, 0, 5))
    bell = cut(fuse(cyl_z(0, 0, ro, 5, 5 + Hs + 3), cyl_z(0, 0, ro, 5 + Hs + 3, 5 + Hs + 6)), cyl_z(0, 0, Ds / 2 + 0.6, 4, 5 + Hs + 2), *[cyl_z(6 * math.cos(t), 6 * math.sin(t), 1.5, 5 + Hs + 1, 5 + Hs + 8) for t in span(0, 4.712, 4)])
    shaft = cyl_z(0, 0, 2.5, -3, 5 + Hs + 10)
    brg = lambda z: ring_z(z, z + 4, 5, 2.5)
    parts = [P("C 形扣環", "卡在軸下端", 1, ring_z(-2, -1.3, 4.5, 2.5)), P("底座", "鋁 CNC，安裝孔 ×4", 1, base), P("軸承", "深溝滾珠軸承 ×2", 2, compound(brg(1), brg(4 + Hs - 3))), P("定子", "矽鋼片 12 槽＋漆包線繞組", 1, stator),
             P("軸", "硬化鋼 Ø5", 1, shaft), P("轉子鐘罩", "鋁罩＋鋼環，內貼 14 極釹鐵硼磁鐵", 1, bell), P("槳座螺絲", "M3 ×4", 4, compound(*[cyl_z(6 * math.cos(t), 6 * math.sin(t), 1.5, 5 + Hs + 6, 5 + Hs + 14) for t in span(0, 4.712, 4)]))]
    return stack(parts, "z", gap)


def rc_servo(lx=40, ly=20, lz=40.5, gap=7):
    """標準尺寸數位伺服機：長 lx（X）、寬 ly（Y）、高 lz（Z），輸出軸朝 +Z、偏在 +X 端。"""
    xo = lx / 2 - 10
    bottom = cut(box(-lx / 2, lx / 2, -ly / 2, ly / 2, 0, 8), box(-lx / 2 + 1.5, lx / 2 - 1.5, -ly / 2 + 1.5, ly / 2 - 1.5, 1.5, 9))
    pcb, cs = board(lx - 5, ly - 4, [("控制晶片與 H 橋", "", 1, [(-4, 0, 6, 6, 1.2), (8, 0, 5, 4, 1.5)])], z=3)
    motor = cyl_z(-lx / 2 + 9, 0, 7.5, 9, 30)
    pot = fuse(cyl_z(xo, 0, 6, 12, 20), cyl_z(xo, 0, 1.5, 20, 30))
    mid = cut(fuse(box(-lx / 2, lx / 2, -ly / 2, ly / 2, 8, lz - 10), box(-lx / 2 - 7, lx / 2 + 7, -ly / 2, ly / 2, lz - 13, lz - 10.5)), box(-lx / 2 + 1.5, lx / 2 - 1.5, -ly / 2 + 1.5, ly / 2 - 1.5, 7, lz - 12), cyl_z(-lx / 2 + 9, 0, 3, lz - 13, lz), cyl_z(xo, 0, 3, lz - 13, lz),
              *[cyl_z(sx * (lx / 2 + 4), sy * 5, 2.2, lz - 14, lz - 9) for sx in (-1, 1) for sy in (-1, 1)])
    gears = compound(to_z(gear_x(0, 2.5, 3, 9)).translate(V(-lx / 2 + 9, 0, lz - 9.5)), to_z(gear_x(0, 2.5, 7, 16)).translate(V(-lx / 2 + 18, 0, lz - 9.5)), to_z(gear_x(0, 2.5, 6, 14)).translate(V(0, 2, lz - 6.5)), to_z(gear_x(0, 3, 8, 18)).translate(V(xo, 0, lz - 6.5)))
    top = cut(box(-lx / 2, lx / 2, -ly / 2, ly / 2, lz - 10, lz), box(-lx / 2 + 1.5, lx / 2 - 1.5, -ly / 2 + 1.5, ly / 2 - 1.5, lz - 11, lz - 1.5), cyl_z(xo, 0, 4.2, lz - 2, lz + 1))
    out_shaft = fuse(cyl_z(xo, 0, 3, lz - 3.5, lz + 4), to_z(gear_x(0, 2.5, 3.1, 20)).translate(V(xo, 0, lz + 1.5)))
    horn = cut(fuse(cyl_z(xo, 0, 10, lz + 4.5, lz + 7), cyl_z(xo, 0, 5, lz + 2, lz + 4.5)), cyl_z(xo, 0, 1.6, lz, lz + 8), *[cyl_z(xo + 7 * math.cos(t), 7 * math.sin(t), 1, lz + 4, lz + 8) for t in span(0, 4.712, 4)])
    wire = cyl_x(0, 4, 1.6, -lx / 2 - 30, -lx / 2 + 1)
    parts = [[P("底蓋", "鋁，兼散熱", 1, bottom), P("訊號線", "3 芯：電源、地、PWM", 1, wire, (-12, 0, 0))], pcb, cs, [P("直流馬達", "空心杯或無刷", 1, motor), P("位置感測器", "電位器或磁編碼器，接輸出軸", 1, pot)],
             P("中殼", "鋁 CNC，附安裝耳", 1, mid), P("金屬齒輪組", "鋼／鈦合金，四級減速", 1, gears), P("輸出軸與軸承", "25 齒花鍵，雙滾珠軸承", 1, out_shaft), P("上殼", "工程塑膠或鋁", 1, top),
             P("舵盤", "鋁，25T", 1, horn), P("舵盤螺絲", "M3", 1, cyl_z(xo, 0, 1.5, lz + 7, lz + 13))]
    return stack(parts, "z", gap)
