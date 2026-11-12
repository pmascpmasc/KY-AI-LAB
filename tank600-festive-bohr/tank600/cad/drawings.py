#!/usr/bin/env python3
"""TANK600 設計圖：由 CAD 模型做隱藏線消除投影，組成 A3 圖紙 (SVG)。

  第 1 張  總組立圖：俯視 / 右側視 / 前視（第三角法，1:8）＋ 等角圖，主要尺寸
  第 2 張  分解圖：各組裝層沿分解方向拉開，附零件表 (BOM)

執行：python3 tank600/cad/drawings.py   ->  out/tank600_drawing_1.svg, _2.svg
      再用 tank600/cad/render_drawings.cjs 轉成 PDF / PNG。
尺寸標註：無括號 = 規格書數值；( ) = 由照片推定的參考尺寸。
"""
import math
from pathlib import Path

import cadquery as cq
from cadquery import Vector as V
from OCP.BRepAdaptor import BRepAdaptor_Curve
from OCP.BRepLib import BRepLib
from OCP.GCPnts import GCPnts_QuasiUniformDeflection
from OCP.gp import gp_Ax2, gp_Dir, gp_Pnt
from OCP.HLRAlgo import HLRAlgo_Projector
from OCP.HLRBRep import HLRBRep_Algo, HLRBRep_HLRToShape
from OCP.TopAbs import TopAbs_EDGE
from OCP.TopExp import TopExp_Explorer
from OCP.TopoDS import TopoDS

import tank600 as T

OUT = T.OUT
DATE = "2026-11-12"
A3 = (420, 297)
FONT = "'Noto Sans TC','WenQuanYi Zen Hei','PingFang TC','Microsoft JhengHei',sans-serif"

ISO_N, ISO_X = (-1, -1, 1), (1, -1, 0)       # 由右後上方看（同產品主照片）
VIEWS = {
    "top": ((0, 0, 1), (1, 0, 0)),            # 俯視：圖 x = 機體 X，圖 y = 機體 Y
    "side": ((0, -1, 0), (1, 0, 0)),          # 右側視：圖 x = X，圖 y = Z
    "front": ((1, 0, 0), (0, 1, 0)),          # 前視（由 +X 看）：圖 x = Y，圖 y = Z
    "iso": (ISO_N, ISO_X),
}


def unit(v):
    n = math.sqrt(sum(c * c for c in v))
    return tuple(c / n for c in v)


def axes(n, vx):
    n, vx = unit(n), unit(vx)
    vy = (n[1] * vx[2] - n[2] * vx[1], n[2] * vx[0] - n[0] * vx[2], n[0] * vx[1] - n[1] * vx[0])
    return vx, vy


def proj(pt, n, vx):
    """3D 點 -> 該視圖的 2D 座標（與 HLR 投影同一組軸）。"""
    ax, ay = axes(n, vx)
    return (sum(a * b for a, b in zip(pt, ax)), sum(a * b for a, b in zip(pt, ay)))


def hlr(shape, n, vx):
    """回傳可見邊的折線清單（視圖座標，mm）。"""
    algo = HLRBRep_Algo()
    algo.Add(shape.wrapped)
    algo.Projector(HLRAlgo_Projector(gp_Ax2(gp_Pnt(0, 0, 0), gp_Dir(*n), gp_Dir(*vx))))
    algo.Update()
    algo.Hide()
    h = HLRBRep_HLRToShape(algo)
    lines = []
    for comp in (h.VCompound(), h.OutLineVCompound()):
        if comp.IsNull():
            continue
        BRepLib.BuildCurves3d_s(comp)
        ex = TopExp_Explorer(comp, TopAbs_EDGE)
        while ex.More():
            crv = BRepAdaptor_Curve(TopoDS.Edge_s(ex.Current()))
            d = GCPnts_QuasiUniformDeflection(crv, 0.4)
            pts = [(d.Value(i).X(), d.Value(i).Y()) for i in range(1, d.NbPoints() + 1)]
            if len(pts) >= 2:
                lines.append(pts)
            ex.Next()
    return lines


def bounds(lines):
    xs = [p[0] for ln in lines for p in ln]
    ys = [p[1] for ln in lines for p in ln]
    return min(xs), min(ys), max(xs), max(ys)


# ------------------------------------------------------------------ SVG 小工具
class Sheet:
    def __init__(self):
        self.o = []

    def add(self, s):
        self.o.append(s)

    def line(self, x1, y1, x2, y2, w=0.13, dash=None, col="#111"):
        d = f' stroke-dasharray="{dash}"' if dash else ""
        self.add(f'<line x1="{x1:.2f}" y1="{y1:.2f}" x2="{x2:.2f}" y2="{y2:.2f}" stroke="{col}" stroke-width="{w}"{d}/>')

    def rect(self, x, y, w, h, sw=0.25, fill="none"):
        self.add(f'<rect x="{x:.2f}" y="{y:.2f}" width="{w:.2f}" height="{h:.2f}" fill="{fill}" stroke="#111" stroke-width="{sw}"/>')

    def text(self, x, y, s, size=2.6, anchor="start", weight=400, rot=0, col="#111"):
        tr = f' transform="rotate({rot} {x:.2f} {y:.2f})"' if rot else ""
        self.add(f'<text x="{x:.2f}" y="{y:.2f}" font-size="{size}" text-anchor="{anchor}" font-weight="{weight}" fill="{col}"{tr}>{s}</text>')

    def view(self, lines, fx, fy, w=0.18):
        """fx, fy：視圖座標 -> 圖紙座標。"""
        d = []
        for ln in lines:
            d.append("M" + " L".join(f"{fx(x):.2f},{fy(y):.2f}" for x, y in ln))
        self.add(f'<path d="{" ".join(d)}" fill="none" stroke="#111" stroke-width="{w}" stroke-linecap="round" stroke-linejoin="round"/>')

    def arrow(self, x, y, ang):
        a, L, Wd = math.radians(ang), 2.2, 0.38
        p1 = (x - L * math.cos(a) + Wd * math.sin(a), y - L * math.sin(a) - Wd * math.cos(a))
        p2 = (x - L * math.cos(a) - Wd * math.sin(a), y - L * math.sin(a) + Wd * math.cos(a))
        self.add(f'<path d="M{x:.2f},{y:.2f} L{p1[0]:.2f},{p1[1]:.2f} L{p2[0]:.2f},{p2[1]:.2f} Z" fill="#111"/>')

    def dim_h(self, x1, x2, y_obj, y_dim, label):
        s = 1 if y_dim > y_obj else -1
        for x in (x1, x2):
            self.line(x, y_obj + s * 1.2, x, y_dim + s * 1.5)
        self.line(x1, y_dim, x2, y_dim)
        self.arrow(x1, y_dim, 180)
        self.arrow(x2, y_dim, 0)
        self.text((x1 + x2) / 2, y_dim - 1.1, label, 2.9, "middle")

    def dim_v(self, y1, y2, x_obj, x_dim, label):
        s = 1 if x_dim > x_obj else -1
        for y in (y1, y2):
            self.line(x_obj + s * 1.2, y, x_dim + s * 1.5, y)
        self.line(x_dim, y1, x_dim, y2)
        self.arrow(x_dim, y1, -90 if y1 < y2 else 90)
        self.arrow(x_dim, y2, 90 if y1 < y2 else -90)
        self.text(x_dim - 1.1, (y1 + y2) / 2, label, 2.9, "middle", rot=-90)

    def leader(self, x, y, tx, ty, label, anchor="start"):
        self.line(x, y, tx, ty)
        self.add(f'<circle cx="{x:.2f}" cy="{y:.2f}" r="0.45" fill="#111"/>')
        ex = tx + (9 if anchor == "start" else -9)
        self.line(tx, ty, ex, ty)
        self.text(tx + (1 if anchor == "start" else -1), ty - 1, label, 2.6, anchor)

    def frame(self, title, dwg_no, scale, sheet_no, notes):
        w, h = A3
        self.rect(10, 10, w - 20, h - 20, 0.5)
        x0, y0, tw, th = w - 10 - 150, h - 10 - 30, 150, 30
        self.rect(x0, y0, tw, th, 0.35)
        self.line(x0, y0 + 12, x0 + tw, y0 + 12, 0.2)
        self.line(x0, y0 + 21, x0 + tw, y0 + 21, 0.2)
        for xx in (50, 100):
            self.line(x0 + xx, y0 + 12, x0 + xx, y0 + th, 0.2)
        self.text(x0 + 3, y0 + 4.2, "品名 TITLE", 2.0, col="#555")
        self.text(x0 + 3, y0 + 9.8, title, 4.2, weight=700)
        cells = [("圖號 DWG NO.", dwg_no), ("比例 SCALE", scale), ("單位 UNIT", "mm"),
                 ("投影法", "第三角法"), ("日期 DATE", DATE), ("張次 SHEET", sheet_no)]
        for i, (k, v) in enumerate(cells):
            cx, cy = x0 + 50 * (i % 3), y0 + 12 + 9 * (i // 3)
            self.text(cx + 2, cy + 3.2, k, 1.9, col="#555")
            self.text(cx + 2, cy + 7.4, v, 3.0, weight=600)
        for i, s in enumerate(notes):
            self.text(14, h - 10 - 4 - (len(notes) - 1 - i) * 4.2, s, 2.5, col="#333")

    def svg(self):
        w, h = A3
        return (f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}mm" height="{h}mm" viewBox="0 0 {w} {h}" '
                f'font-family="{FONT}">\n<rect width="{w}" height="{h}" fill="#fff"/>\n' + "\n".join(self.o) + "\n</svg>\n")


# ------------------------------------------------------------------ 第 1 張：總組立圖
def sheet1(std):
    comp = cq.Compound.makeCompound([p["shape"] for p in std])
    S, s = Sheet(), 1 / 8
    L, W, H = T.L_TOTAL, T.W_TOTAL, T.H_TOTAL
    xc, yg, yt, xf = 98, 222, 86, 262          # 側/俯視中心 x、地面線 y、俯視中心 y、前視中心 x

    # 右側視（主視圖）
    S.view(hlr(comp, *VIEWS["side"]), lambda x: xc + x * s, lambda z: yg - z * s)
    S.line(xc - L / 2 * s - 8, yg, xc + L / 2 * s + 8, yg, 0.3)
    x_tr0, x_tr1 = T.TR_XR - T.TR_RR - T.BELT_T - T.LUG_H, T.TR_XF + T.TR_RF + T.BELT_T + T.LUG_H
    S.dim_h(xc + x_tr0 * s, xc + x_tr1 * s, yg, yg + 9, f"({x_tr1 - x_tr0:.0f})")
    S.dim_h(xc - L / 2 * s, xc + L / 2 * s, yg, yg + 18, f"{L}")
    S.dim_v(yg - H * s, yg, xc - L / 2 * s, xc - L / 2 * s - 11, f"{H}")
    S.leader(xc + (T.ENG_X + 240) * s, yg - (T.DECK_Z0 + 12) * s, xc + L / 2 * s + 6, yg - 30,
             f"割草高度 {T.CUT_H_MIN}~{T.CUT_H_MAX}（圖示 {T.CUT_H}）")
    S.text(xc, yg + 27, "右側視圖  RIGHT SIDE", 3.0, "middle", 600)
    S.text(xc + L / 2 * s + 2, yg - H * s - 3, "前 FRONT →", 2.3, "end", col="#555")

    # 俯視（第三角法：置於主視圖上方）
    S.view(hlr(comp, *VIEWS["top"]), lambda x: xc + x * s, lambda y: yt - y * s)
    r = T.CUT_W / 2 * s
    S.add(f'<circle cx="{xc + T.ENG_X * s:.2f}" cy="{yt}" r="{r:.2f}" fill="none" stroke="#c4101a" stroke-width="0.25" stroke-dasharray="3 1 0.6 1"/>')
    S.leader(xc + T.ENG_X * s + r * 0.707, yt - r * 0.707, xc + L / 2 * s + 6, yt - W / 2 * s + 6, f"割草寬度 Ø{T.CUT_W}")
    S.dim_v(yt - W / 2 * s, yt + W / 2 * s, xc - L / 2 * s, xc - L / 2 * s - 11, f"{W}")
    S.dim_v(yt - T.FRAME_Y * s, yt + T.FRAME_Y * s, xc - L / 2 * s, xc - L / 2 * s - 3.5, f"({2 * T.FRAME_Y})")
    yb0, yb1 = yt + T.BELT_Y0 * s, yt + T.BELT_Y1 * s
    S.dim_v(yb0, yb1, xc + x_tr1 * s, xc + L / 2 * s + 8, f"({T.BELT_W})")
    S.text(xc, yt - W / 2 * s - 5, "俯視圖  TOP", 3.0, "middle", 600)

    # 前視（置於主視圖右側 = 由機體前方看）
    S.view(hlr(comp, *VIEWS["front"]), lambda y: xf + y * s, lambda z: yg - z * s)
    S.line(xf - W / 2 * s - 8, yg, xf + W / 2 * s + 8, yg, 0.3)
    gauge = T.BELT_Y0 + T.BELT_Y1
    S.dim_h(xf - gauge / 2 * s, xf + gauge / 2 * s, yg, yg + 9, f"({gauge:.0f})")
    S.dim_h(xf - W / 2 * s, xf + W / 2 * s, yg, yg + 18, f"{W}")
    S.dim_v(yg - H * s, yg, xf + W / 2 * s, xf + W / 2 * s + 9, f"{H}")
    S.text(xf, yg + 27, "前視圖  FRONT", 3.0, "middle", 600)

    # 等角圖
    iso = hlr(comp, *VIEWS["iso"])
    bx0, by0, bx1, by1 = bounds(iso)
    ix, iy, si = 300, 88, 1 / 8
    S.view(iso, lambda x: ix + (x - (bx0 + bx1) / 2) * si, lambda y: iy - (y - (by0 + by1) / 2) * si)
    S.text(ix, iy + (by1 - by0) / 2 * si + 8, "等角圖  ISOMETRIC（右後上方）", 3.0, "middle", 600)

    S.frame("TANK600 履帶式遙控割草機 總組立圖", "TANK600-GA-01", "1 : 8", "1 / 2", [
        "註：1. 本圖為依產品照片與規格書反推的參考圖，非原廠圖面，不可直接作為製造依據。",
        "　　2. 無括號尺寸取自規格書（全長 920、全寬 980、全高 420、割草寬度 540、割草高度 30~150）；( ) 內為照片比例推定值。",
        "　　3. 紅色一點鏈線為刀片迴轉範圍。標準配置為前保險桿；推雪鏟為選配（另見 tank600_option_plow.step）。",
    ])
    return S.svg()


# ------------------------------------------------------------------ 第 2 張：分解圖 + BOM
BALLOON = {  # 層 -> (指向的零件, 件號圓圈相對於指示點的位移 [圖紙 mm])
    "frame": ("rail_r", (30, 26)), "track": ("belt_r", (34, -18)), "drive": ("motor_r", (-6, 30)),
    "deck": ("deck", (40, 14)), "lift": ("act_body_r", (40, -6)), "engine": ("shroud", (38, -16)),
    "power": ("ebox", (-20, 34)), "cover": ("hood", (-36, -16)), "front": ("bumper", (22, -22)),
}


def bom_rows(parts):
    rows = []
    for li, (lid, zh, en) in enumerate(T.LAYERS, 1):
        seen = {}
        for p in parts:
            if p["layer"] != lid:
                continue
            r = seen.setdefault(p["bom"], dict(name=p["bom"], qty=0, note=""))
            r["qty"] += p["qty"]
            if p["note"] and p["qty"]:
                r["note"] = p["note"]
        rows.append((li, zh, en, list(seen.values())))
    return rows


def sheet2(parts):
    std = [p for p in parts if p["variant"] == "std"]
    S = Sheet()
    moved = [p["shape"].translate(V(*p["ex"])) for p in std]
    lines = hlr(cq.Compound.makeCompound(moved), ISO_N, ISO_X)
    bx0, by0, bx1, by1 = bounds(lines)
    area = (16, 22, 250, 238)                      # x, y, w, h
    s = min(area[2] / (bx1 - bx0), area[3] / (by1 - by0)) * 0.88
    cx, cy = area[0] + area[2] / 2, area[1] + area[3] / 2
    fx = lambda x: cx + (x - (bx0 + bx1) / 2) * s
    fy = lambda y: cy - (y - (by0 + by1) / 2) * s
    S.view(lines, fx, fy, 0.15)

    for li, (lid, zh, en) in enumerate(T.LAYERS, 1):
        pid, (dx, dy) = BALLOON[lid]
        bb = next(m for p, m in zip(std, moved) if p["id"] == pid).BoundingBox()
        # 指在零件朝向視點的那一面（-Y 側），刀盤則指在露出車架外的側緣
        pt = (bb.center.x, bb.ymin, bb.center.z) if lid != "deck" else (bb.xmax - 120, bb.ymin, bb.center.z)
        px, py = proj(pt, ISO_N, ISO_X)
        px, py = fx(px), fy(py)
        bx, by = px + dx, py + dy
        k = 4.2 / math.hypot(dx, dy)
        S.line(px, py, bx - dx * k, by - dy * k, 0.18)
        S.add(f'<circle cx="{px:.2f}" cy="{py:.2f}" r="0.6" fill="#111"/>')
        S.add(f'<circle cx="{bx:.2f}" cy="{by:.2f}" r="4.2" fill="#fff" stroke="#111" stroke-width="0.3"/>')
        S.text(bx, by + 1.5, str(li), 4.2, "middle", 700)
    S.text(cx, 20, f"分解圖  EXPLODED VIEW（比例約 1 : {1 / s:.0f}，右後上方等角）", 3.0, "middle", 600)

    # 零件表
    x0, y, widths, rh = 272, 14, (11, 62, 10, 55), 3.45
    xs = [x0, x0 + widths[0], x0 + widths[0] + widths[1], x0 + sum(widths[:3]), x0 + sum(widths)]
    S.rect(x0, y, sum(widths), 5, 0.3, "#eee")
    for i, hname in enumerate(["件號", "名稱", "數量", "備註"]):
        S.text(xs[i] + 1.2, y + 3.6, hname, 2.5, weight=700)
    y += 5
    y_top = y
    for li, zh, en, items in bom_rows(parts):
        S.rect(x0, y, sum(widths), rh, 0.15, "#f6f6f6")
        S.text(xs[0] + 1.2, y + 2.55, str(li), 2.4, weight=700)
        S.text(xs[1] + 1.2, y + 2.55, f"{zh}  {en}", 2.4, weight=700)
        y += rh
        for j, r in enumerate(items, 1):
            S.line(x0, y + rh, xs[-1], y + rh, 0.08, col="#999")
            S.text(xs[0] + 1.2, y + 2.5, f"{li}-{j}", 2.2, col="#444")
            S.text(xs[1] + 1.2, y + 2.5, r["name"], 2.3)
            S.text(xs[3] - 1.5, y + 2.5, str(r["qty"]), 2.3, "end")
            S.text(xs[3] + 1.2, y + 2.5, r["note"], 2.0, col="#444")
            y += rh
    S.rect(x0, y_top - 5, sum(widths), y - y_top + 5, 0.3)
    for xx in xs[1:4]:
        S.line(xx, y_top - 5, xx, y, 0.15)

    S.frame("TANK600 履帶式遙控割草機 分解圖", "TANK600-EX-02", "NTS", "2 / 2", [
        "註：1. 圈號 = 組裝層（由內而外的組裝順序 1→9），與零件表的件號首碼對應。",
        "　　2. 數量以組件為單位（例：電動推桿含本體/馬達/伸縮桿算 1 件）。備註「推定」者為照片看不到、依規格推測的零件。",
    ])
    return S.svg()


def main():
    parts = T.build()
    std = [p for p in parts if p["variant"] == "std"]
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "tank600_drawing_1.svg").write_text(sheet1(std), encoding="utf-8")
    (OUT / "tank600_drawing_2.svg").write_text(sheet2(parts), encoding="utf-8")
    print("wrote tank600_drawing_1.svg, tank600_drawing_2.svg")


if __name__ == "__main__":
    main()
