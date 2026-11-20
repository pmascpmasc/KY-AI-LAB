"""幾何小工具與零件登錄（TANK600-R 共用）。

座標：X = 前進方向、Y = 左、Z = 上；單位 mm；原點 = 地面、履帶接地段中心。
"""
import math

import cadquery as cq
from cadquery import Vector as V

# ------------------------------------------------------------------ 材質表
# 鍵 -> (R, G, B, 金屬度, 粗糙度, 不透明度)。Blender 與預覽都用這張表，零件照實物配色。
MATS = {
    "red": (0.72, 0.06, 0.08, 0.1, 0.38, 1), "darkgrey": (0.20, 0.22, 0.24, 0.3, 0.5, 1), "yellow": (0.95, 0.74, 0.05, 0.1, 0.45, 1),
    "rubber": (0.05, 0.05, 0.055, 0, 0.9, 1), "pu": (0.86, 0.47, 0.10, 0, 0.5, 1),
    "alu": (0.78, 0.79, 0.80, 0.9, 0.35, 1), "alucast": (0.62, 0.63, 0.64, 0.8, 0.6, 1), "steel": (0.56, 0.58, 0.61, 0.9, 0.3, 1),
    "zinc": (0.74, 0.76, 0.80, 0.9, 0.32, 1), "blackox": (0.11, 0.11, 0.12, 0.7, 0.45, 1), "stainless": (0.70, 0.71, 0.72, 0.95, 0.25, 1),
    "brass": (0.80, 0.63, 0.25, 0.9, 0.35, 1), "copper": (0.78, 0.44, 0.24, 0.9, 0.3, 1), "gold": (0.90, 0.72, 0.25, 0.95, 0.3, 1),
    "pcb": (0.05, 0.30, 0.16, 0.1, 0.5, 1), "pcbblack": (0.06, 0.07, 0.08, 0.1, 0.5, 1), "chip": (0.07, 0.07, 0.08, 0.2, 0.4, 1),
    "anoblack": (0.09, 0.09, 0.10, 0.6, 0.4, 1), "anoblue": (0.10, 0.28, 0.62, 0.7, 0.35, 1), "anoorange": (0.90, 0.42, 0.06, 0.7, 0.35, 1),
    "plastic": (0.12, 0.12, 0.13, 0, 0.6, 1), "grey": (0.62, 0.64, 0.66, 0, 0.6, 1), "white": (0.92, 0.92, 0.90, 0, 0.5, 1),
    "cream": (0.90, 0.87, 0.76, 0.1, 0.45, 1), "teal": (0.09, 0.40, 0.48, 0.2, 0.4, 1), "hdpe": (0.93, 0.92, 0.84, 0, 0.5, 0.75),
    "clear": (0.85, 0.92, 0.95, 0, 0.08, 0.18), "glass": (0.06, 0.07, 0.09, 0.2, 0.08, 1), "lens": (0.02, 0.02, 0.03, 0.3, 0.05, 1),
    "amber": (1.0, 0.56, 0.05, 0, 0.2, 0.85), "ledwhite": (0.98, 0.98, 0.92, 0, 0.3, 1), "green": (0.10, 0.62, 0.28, 0, 0.4, 1),
    "estop": (0.86, 0.07, 0.07, 0, 0.4, 1), "blue": (0.12, 0.36, 0.80, 0.1, 0.35, 1), "cellblue": (0.10, 0.33, 0.70, 0.1, 0.45, 1),
    "termgreen": (0.20, 0.62, 0.36, 0, 0.5, 1), "orange": (0.95, 0.45, 0.05, 0, 0.5, 1), "label": (0.96, 0.82, 0.20, 0, 0.6, 1),
    "wred": (0.80, 0.06, 0.06, 0, 0.55, 1), "wblack": (0.06, 0.06, 0.07, 0, 0.55, 1), "worange": (0.96, 0.46, 0.04, 0, 0.55, 1),
    "wyellow": (0.95, 0.80, 0.08, 0, 0.55, 1), "wblue": (0.10, 0.35, 0.85, 0, 0.55, 1), "wgreen": (0.10, 0.60, 0.25, 0, 0.55, 1),
    "wgrey": (0.55, 0.57, 0.60, 0, 0.55, 1), "wwhite": (0.92, 0.92, 0.92, 0, 0.55, 1), "wpurple": (0.50, 0.20, 0.65, 0, 0.55, 1),
    "hose": (0.07, 0.07, 0.08, 0, 0.8, 1), "hoseclear": (0.88, 0.80, 0.45, 0, 0.3, 0.6), "exhaust": (0.45, 0.42, 0.40, 0.8, 0.6, 1),
}


# ------------------------------------------------------------------ 基本形狀
def box(x0, x1, y0, y1, z0, z1):
    return cq.Workplane("XY").box(x1 - x0, y1 - y0, z1 - z0, centered=False).translate((x0, y0, z0)).val()


def cbox(cx, cy, cz, sx, sy, sz):
    return box(cx - sx / 2, cx + sx / 2, cy - sy / 2, cy + sy / 2, cz - sz / 2, cz + sz / 2)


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


def sphere(p, r):
    return cq.Solid.makeSphere(r, V(*p))


def cone(p, d, r0, r1, h):
    return cq.Solid.makeCone(r0, r1, h, V(*p), V(*d))


def poly_xz(pts, y0, y1):
    """XZ 輪廓（Workplane('XZ') 法向 -Y）擠出到 y0..y1。"""
    return cq.Workplane("XZ").polyline(pts).close().extrude(y1 - y0).translate((0, y1, 0)).val()


def poly_xy(pts, z0, z1):
    return cq.Workplane("XY").polyline(pts).close().extrude(z1 - z0).translate((0, 0, z0)).val()


def poly_yz(pts, x0, x1):
    return cq.Workplane("YZ").polyline(pts).close().extrude(x1 - x0).translate((x0, 0, 0)).val()


def revolve_z(pts_rz):
    """繞 Z 軸的迴轉體；pts = [(半徑, z), ...] 封閉輪廓。"""
    return cq.Workplane("XZ").polyline(pts_rz).close().revolve(360, (0, 0, 0), (0, 1, 0)).val()


def bar_xz(p, q, w, y0, y1):
    """XZ 平面上 p→q 的扁鐵（寬 w，兩端半圓），厚度 y0..y1。"""
    ln = math.hypot(q[0] - p[0], q[1] - p[1])
    a = math.degrees(math.atan2(q[1] - p[1], q[0] - p[0]))
    s = cq.Workplane("XZ").center((p[0] + q[0]) / 2, (p[1] + q[1]) / 2).transformed(rotate=(0, 0, a)).slot2D(ln + w, w).extrude(y1 - y0)
    return s.translate((0, y1, 0)).val()


def hexprism(af, h, axis="z"):
    s = cq.Workplane("XY").polygon(6, af / math.cos(math.pi / 6)).extrude(h).val()
    return {"z": s, "x": s.rotate(V(0, 0, 0), V(0, 1, 0), 90), "y": s.rotate(V(0, 0, 0), V(1, 0, 0), -90)}[axis]


def hexbolt(d, length, axis="z"):
    """六角螺栓：頭在原點朝 +axis，桿朝 -axis。"""
    head = hexprism(1.6 * d, 0.65 * d)
    s = head.fuse(cyl((0, 0, -length), (0, 0, 1), d / 2, length))
    return {"z": s, "x": s.rotate(V(0, 0, 0), V(0, 1, 0), 90), "y": s.rotate(V(0, 0, 0), V(1, 0, 0), -90)}[axis]


def fuse(*shapes):
    s = shapes[0]
    for o in shapes[1:]:
        s = s.fuse(o)
    return s.clean()


def cut(a, *others):
    for o in others:
        a = a.cut(o)
    return a


def compound(*shapes):
    return cq.Compound.makeCompound(list(shapes))


def mirror_y(s):
    return s.mirror("XZ")


def move(s, dx=0, dy=0, dz=0):
    return s.translate(V(dx, dy, dz))


def place(s, pos=(0, 0, 0), rz=0, ry=0, rx=0):
    """先繞原點依序轉 X、Y、Z（度），再平移。"""
    for axis, a in (((1, 0, 0), rx), ((0, 1, 0), ry), ((0, 0, 1), rz)):
        if a:
            s = s.rotate(V(0, 0, 0), V(*axis), a)
    return s.translate(V(*pos))


def place_pt(p, pos=(0, 0, 0), rz=0, ry=0, rx=0):
    """同 place，但作用在一個點（給接線端子座標用）。"""
    v = cq.Vertex.makeVertex(*p)
    c = place(v, pos, rz, ry, rx)
    return (c.X, c.Y, c.Z)


def wire(points, d):
    """電線／軟管：沿折線的圓柱串，轉角用球補圓。"""
    r = d / 2
    out = []
    for a, b in zip(points, points[1:]):
        v = V(*b) - V(*a)
        if v.Length > 1e-6:
            out.append(cyl(a, (v.x, v.y, v.z), r, v.Length))
    out += [sphere(p, r) for p in points[1:-1]]
    return compound(*out)


# ------------------------------------------------------------------ 零件登錄
LAYERS = [
    ("frame", "車架", "CHASSIS FRAME"), ("track", "履帶行走組", "TRACK UNITS"), ("drive", "行走驅動", "TRACTION DRIVE"),
    ("deck", "割草刀盤", "DECK & BLADE"), ("lift", "刀盤升降", "DECK LIFT"), ("power", "動力系統", "POWERTRAIN"),
    ("energy", "電池與配電", "BATTERY & POWER"), ("ctrl", "電控箱", "CONTROL BOX"), ("sense", "感測與外部件", "SENSORS"),
    ("harness", "線束與油管", "HARNESS & HOSES"),
]


class Pieces(list):
    """組件的實體清單 [(形狀, 材質鍵), ...]，另外帶 sub：這個組件由哪些零件組成（給「組成圖」畫分解圖、件號圈與清單）。"""
    sub = None


def named(pieces, subs, extra=()):
    """幫組件的每個實體取名字，回傳帶 sub 的 Pieces。

    subs 和 pieces 一一對應，每一項是 "名稱"、("名稱", "規格")、("名稱", "規格", 數量)、None（不列出），
    或一串這樣的項目——對應那個實體裡的各個 solid（依建立順序）。名稱相同的合併成一列，數量相加。
    另可在項目最後加一個 3 元組當分解位移 (dx, dy, dz)；不給就由組件中心往外推開。
    extra = [(名稱, 規格, 數量, 形狀[, 位移])]：只畫在組成圖上的內部零件（不進 3D 模型，外形與質量不變）。"""
    out, idx = Pieces(pieces), {}

    def add(item, shape):
        if item is None:
            return
        item = (item,) if isinstance(item, str) else tuple(item)
        ex = item[-1] if isinstance(item[-1], tuple) else None
        item = item[:-1] if ex is not None else item
        name, spec, qty = item[0], (item[1] if len(item) > 1 else ""), (item[2] if len(item) > 2 else 1)
        if name in idx:
            idx[name]["shapes"].append(shape)
            idx[name]["qty"] += qty
        else:
            idx[name] = dict(name=name, spec=spec, qty=qty, shapes=[shape], ex=ex)

    assert len(subs) == len(pieces), (len(subs), len(pieces))
    for (shape, _), item in zip(pieces, subs):
        if isinstance(item, list):
            solids = shape.Solids()
            assert len(solids) == len(item), (len(solids), [i if isinstance(i, str) else i and i[0] for i in item])
            for sol, it in zip(solids, item):
                add(it, sol)
        else:
            add(item, shape)
    for it in extra:
        add((it[0], it[1], it[2]) + ((it[4],) if len(it) > 4 else ()), it[3])
    out.sub = [dict(s, shape=compound(*s.pop("shapes"))) for s in idx.values()]
    return out


class Asm:
    """一台車的零件清單。comp() 登錄一個組件（可由多個不同材質的實體組成）。"""

    def __init__(self, variant):
        self.variant = variant
        self.parts = []      # 每個實體一筆：id, inst, bom, layer, mat, shape, qty, mass
        self.catalog = {}    # BOM 名稱 -> 圖面用的本地座標實體、規格、來源、單件質量、數量
        self.ports = {}      # 接線端子：名稱 -> 全域座標
        self.wires = []      # 線束清單（設計圖冊的線束表用）

    def comp(self, bom, layer, pieces, key, at=None, qty=1, mass=0.0, src="加工", spec="", dims=None, mirror=False, ex=None, rides=False, model=""):
        """pieces = [(本地形狀, 材質鍵), ...]；at = dict(pos, rz, ry, rx) 放到全域；mirror=True 另加右側鏡射件。"""
        at = at or {}
        cat = self.catalog.setdefault(bom, dict(bom=bom, layer=layer, pieces=pieces, src=src, spec=spec, dims=dims or {}, mass=mass, qty=0, key=key,
                                                sub=getattr(pieces, "sub", None), model=model))     # model = 對應的市售型號；sub = 組成零件
        for side in (("_l", False), ("_r", True)) if mirror else (("", False),):
            inst = key + side[0]
            cat["qty"] += qty
            for i, (shape, mat) in enumerate(pieces):
                g = place(shape, **at) if at else shape
                if side[1]:
                    g = mirror_y(g)
                self.parts.append(dict(id=f"{inst}_{i}" if len(pieces) > 1 else inst, inst=inst, bom=bom, layer=layer, mat=mat, shape=g,
                                       qty=qty if i == 0 else 0, mass=mass if i == 0 else 0.0, ex=ex, rides=rides))
        return self

    def port(self, name, p, at=None, mirror=False):
        g = place_pt(p, **at) if at else tuple(p)
        self.ports[name] = (g[0], -g[1], g[2]) if mirror else g

    def instances(self):
        out = {}
        for p in self.parts:
            out.setdefault(p["inst"], []).append(p)
        return out

    def mass_cg(self):
        """各組件質量放在該組件形心，回傳 (總質量, 重心, 隨刀盤升降的質量比例)。"""
        m = 0.0
        c = [0.0, 0.0, 0.0]
        ride = 0.0
        for inst, ps in self.instances().items():
            mi = ps[0]["mass"]
            if not mi:
                continue
            ctr = compound(*[p["shape"] for p in ps]).Center()
            m += mi
            for k, ax in enumerate("xyz"):
                c[k] += mi * getattr(ctr, ax)
            if ps[0].get("rides"):
                ride += mi
        return m, [v / m for v in c], ride / m
