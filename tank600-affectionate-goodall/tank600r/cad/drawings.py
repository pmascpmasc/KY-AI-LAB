#!/usr/bin/env python3
"""TANK600-R 設計圖冊（A3，一頁一張）：由 CAD 模型做隱藏線消除投影並自動標註。

  封面與目錄、彩現圖、兩款總組立圖、分解圖、零件表、每個零件一頁（三視圖＋等角圖＋外形尺寸＋規格）、
  線束表、電路圖、油路圖、引擎設計圖（外形＋剖面）、汽油／電動比較、賽道測試結果。

執行：python3 tank600r/cad/drawings.py [--quick]   ->  out/sheets/*.svg；再用 render_pdf.cjs 合成 PDF
尺寸標註：外形尺寸由幾何量出；「主要尺寸」欄取自模型參數。採購件的圖是外形圖，尺寸以型錄為準。
"""
import base64
import io
import json
import math
import sys
from pathlib import Path

from cadquery import Vector as V

import chassis as C
import compo
import inside as I
import machine as M
from models import MODELS
from draw import VIEWS, bounds, hlr, proj
from geo import LAYERS, compound
from sheet import A3, SCALES, Sheet, fmt

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "tank600" / "cad"))
import autodim  # noqa: E402
import detail_r  # noqa: E402

OUT = M.OUT
PAGES = []
LZH = {l[0]: l[1] for l in LAYERS}
LIDX = {l[0]: i + 1 for i, l in enumerate(LAYERS)}


def add_page(S, title, no, scale="—", notes=(), sub=""):
    PAGES.append(dict(S=S, title=title, no=no, scale=scale, notes=tuple(notes), sub=sub))


# ------------------------------------------------------------------ 總組立圖
def ga(v, A):
    S, s = Sheet(), 0.1
    comp = compound(*[p["shape"] for p in A.parts if not p.get("internal")])
    sim = M.sim_params(A)
    H = max(p["shape"].BoundingBox().zmax for p in A.parts)
    xc, yg, yt, xf = 100, 226, 94, 247
    fx = lambda x: xc + x * s
    fz = lambda z: yg - z * s
    # 右側視（主視圖）
    S.view(hlr(comp, *VIEWS["side"])[0], fx, fz)
    S.line(fx(C.X_REAR) - 8, yg, fx(C.X_FRONT) + 8, yg, 0.3)
    S.dim_h(fx(C.ROAD_X[0]), fx(C.ROAD_X[-1]), yg, yg + 8, f"{C.ROAD_X[-1] - C.ROAD_X[0]}（接地長）")
    S.dim_h(fx(C.X_REAR), fx(C.X_FRONT), yg, yg + 16, fmt(C.L_TOTAL))
    S.dim_v(fz(H), yg, fx(C.X_REAR), fx(C.X_REAR) - 14, fmt(H))
    S.dim_v(fz(C.SPROCKET[1]), yg, fx(C.X_REAR), fx(C.X_REAR) - 6, fmt(C.SPROCKET[1]))
    S.dim_v(fz(C.IDLER_Z), yg, fx(C.X_FRONT), fx(C.X_FRONT) + 9, f"{C.IDLER_Z}")
    seg = [q for q in C.hull_segments(C.CIRC, C.OFF) if q[0] == "line"]
    ang = lambda q: math.degrees(math.atan2(abs(q[2][1] - q[1][1]), abs(q[2][0] - q[1][0])))   # 履帶斜邊與地面的夾角
    S.leader(fx((seg[1][1][0] + seg[1][2][0]) / 2), fz((seg[1][1][1] + seg[1][2][1]) / 2), fx(C.X_FRONT) + 4, yg - 6, f"接近角 {ang(seg[1]):.0f}°")
    S.leader(fx((seg[3][1][0] + seg[3][2][0]) / 2), fz((seg[3][1][1] + seg[3][2][1]) / 2), fx(C.X_REAR) - 2, yg + 24, f"離去角 {ang(seg[3]):.0f}°", "end")
    cgx, cgz = fx(sim["cg"][0]), fz(sim["cg"][2])
    S.circle(cgx, cgz, 1.6, 0.3, "#fff", "#c4101a")
    S.line(cgx - 2.6, cgz, cgx + 2.6, cgz, 0.3, col="#c4101a")
    S.line(cgx, cgz - 2.6, cgx, cgz + 2.6, 0.3, col="#c4101a")
    S.text(cgx + 3, cgz - 2, "重心", 2.3, col="#c4101a")
    S.text(xc, yg + 27, "右側視圖  RIGHT SIDE", 3.0, "middle", 600)
    S.text(fx(C.X_FRONT) + 6, fz(H) - 3, "前 FRONT →", 2.3, "end", col="#555")
    # 俯視
    S.view(hlr(comp, *VIEWS["top"])[0], fx, lambda y: yt - y * s)
    S.circle(fx(0), yt, C.CUT_W / 2 * s, 0.25, "none", "#c4101a", "3 1 0.6 1")
    S.leader(fx(0) + 19, yt - 19, fx(C.X_FRONT) + 4, yt - 52, f"割草寬度 Ø{C.CUT_W}")
    S.dim_v(yt - C.Y_OUT * s, yt + C.Y_OUT * s, fx(C.X_REAR), fx(C.X_REAR) - 14, fmt(C.W_TOTAL))
    S.dim_v(yt - C.RAIL_Y[1] * s, yt + C.RAIL_Y[1] * s, fx(C.X_REAR), fx(C.X_REAR) - 6, fmt(2 * C.RAIL_Y[1]))
    S.dim_v(yt + C.BELT_Y[0] * s, yt + C.BELT_Y[1] * s, fx(C.X_FRONT), fx(C.X_FRONT) + 9, fmt(C.BELT_W))
    S.text(xc, yt - C.Y_OUT * s - 5, "俯視圖  TOP", 3.0, "middle", 600)
    # 前視
    S.view(hlr(comp, *VIEWS["front"])[0], lambda y: xf + y * s, fz)
    S.line(xf - C.Y_OUT * s - 6, yg, xf + C.Y_OUT * s + 6, yg, 0.3)
    S.dim_h(xf - C.YC * s, xf + C.YC * s, yg, yg + 8, f"{fmt(2 * C.YC)}（履帶中心距）")
    S.dim_h(xf - C.Y_OUT * s, xf + C.Y_OUT * s, yg, yg + 16, fmt(C.W_TOTAL))
    S.text(xf, fz(H) - 5, "前視圖  FRONT", 3.0, "middle", 600)
    # 等角
    iso = hlr(comp, *VIEWS["iso"])[0]
    b = bounds(iso)
    si, ix, iy = 0.078, 322, 80
    gx = lambda x: ix + (x - (b[0] + b[2]) / 2) * si
    gy = lambda y: iy - (y - (b[1] + b[3]) / 2) * si
    S.view(iso, gx, gy, 0.15)
    S.text(ix, iy + (b[3] - b[1]) / 2 * si + 7, "等角圖  ISOMETRIC（圈號 = 組裝層）", 3.0, "middle", 600)
    anchor = dict(ANCHOR, power="eng_0" if v == "D" else "bm_1")
    pts = []
    for lid, zh, en in LAYERS:
        if lid in anchor:
            bb = next(p for p in A.parts if p["id"] == anchor[lid])["shape"].BoundingBox()
            px, py = proj((bb.center.x, bb.ymin, bb.center.z), *VIEWS["iso"])
            pts.append((gx(px), gy(py), LIDX[lid]))
    S.balloons(pts, (gx(b[0]), gy(b[3]) + 4, gx(b[2]), gy(b[1]) - 4))
    rows = [["整備質量", f"{sim['mass_kg']:.0f} kg（估）"], ["重心 x／z", f"{sim['cg'][0]:.0f}／{sim['cg'][2]:.0f} mm"], ["履帶", f"寬 {C.BELT_W:.0f}、節距 {C.PITCH:.1f}×{C.N_LUG}"],
            ["可攀越垂直高度", f"{C.IDLER_Z} mm（惰輪軸心）"], ["車腹離地", f"行走 135／割草 {C.DECK_Z0} mm"], ["最高速度", f"{sim['v_max']:.2f} m/s"],
            ["割草寬度／高度", f"{C.CUT_W}／{C.CUT_H_MIN}~{C.CUT_H_MAX} mm"], ["行走驅動", "48 V 1 kW ×2，25:1"]]
    y = S.table(308, 146, [34, 68], rows, 4.6, 2.3, head=["項目", "數值"])
    lz = [f"{LIDX[lid]}　{zh}" for lid, zh, en in LAYERS]
    half = (len(lz) + 1) // 2
    S.table(308, y + 3, [51, 51], [[lz[i], lz[i + half] if i + half < len(lz) else ""] for i in range(half)], 4.2, 2.2, head=["圈號　組裝層", "（各層組立圖 R-L01 起）"])
    add_page(S, f"{M.NAMES[v]} 總組立圖", f"R-{v}01", "1 : 10", sub=M.NAMES[v], notes=[
        "註：1. 本圖為概念設計的參考圖；質量與重心為各組件估重加總，不是實秤值。圖示割草高度 80 mm。",
        "　　2. 紅色一點鏈線為刀片迴轉範圍；紅色十字為估計重心。線束與油管為示意走線。"])


# ------------------------------------------------------------------ 分解圖
ANCHOR = {"frame": "rail_r", "track": "belt_r", "drive": "motor_r_0", "deck": "deck_0", "lift": "act_r_0", "energy": "tray_0", "ctrl": "box_0", "sense": "splate_0"}
BALLOON = {"frame": (30, 22), "track": (30, 20), "drive": (-8, 30), "deck": (34, 14), "lift": (34, -8), "power": (-34, -16), "energy": (34, -14), "ctrl": (-34, 6), "sense": (34, -16), "harness": (-40, 2)}


def exploded(v, A):
    S = Sheet()
    parts = [p for p in A.parts if not p.get("internal") and p["layer"] != "harness"]     # 線束不畫進分解圖，另見線束表
    moved = [p["shape"].translate(V(*p["ex"])) for p in parts]
    N, X = VIEWS["iso"]
    lines = hlr(compound(*moved), N, X)[0]
    b = bounds(lines)
    ax, ay, aw, ah = 16, 22, 262, 226
    s = min(aw / (b[2] - b[0]), ah / (b[3] - b[1])) * 0.9
    cx, cy = ax + aw / 2, ay + ah / 2
    fx = lambda x: cx + (x - (b[0] + b[2]) / 2) * s
    fy = lambda y: cy - (y - (b[1] + b[3]) / 2) * s
    S.view(lines, fx, fy, 0.13)
    anchor = dict(ANCHOR, power="eng_0" if v == "D" else "bm_1")
    rows = []
    for lid, zh, en in LAYERS:
        n = sum(1 for c in A.catalog.values() if c["layer"] == lid)
        if lid == "harness":
            rows.append([str(LIDX[lid]), f"{zh}（未畫出，見線束表）", str(n), f"{sum(q['mass'] for q in A.parts if q['layer'] == lid):.1f}"])
            continue
        bb = next(m for p, m in zip(parts, moved) if p["id"] == anchor[lid]).BoundingBox()
        px, py = proj((bb.center.x, bb.ymin, bb.center.z), N, X)
        dx, dy = BALLOON[lid]
        S.balloon(fx(px), fy(py), fx(px) + dx, fy(py) + dy, LIDX[lid])
        rows.append([str(LIDX[lid]), f"{zh}  {en}", str(n), f"{sum(q['mass'] for q in A.parts if q['layer'] == lid):.1f}"])
    S.text(cx, 19, f"分解圖  EXPLODED VIEW（約 1 : {1 / s:.0f}，右後上方等角）", 3.0, "middle", 600)
    S.table(290, 20, [10, 72, 16, 20], rows, 6.0, 2.5, head=["圈號", "組裝層", "BOM 項", "質量 kg"], aligns=["start", "start", "end", "end"])
    add_page(S, f"{M.NAMES[v]} 分解圖", f"R-{v}02", "NTS", sub=M.NAMES[v], notes=["註：圈號 = 組裝層；各層的零件見零件表 R-B01 起，零件圖見 R-P 系列。"])


# ------------------------------------------------------------------ 零件表
def numbering(cats):
    """BOM 名稱 -> 件號（層號-流水號），汽油款與電動款共用同一套編號。"""
    order, seen = [], set()
    for lid, _, _ in LAYERS:
        for cat in cats.values():
            for c in cat.values():
                if c["layer"] == lid and c["bom"] not in seen:
                    seen.add(c["bom"])
                    order.append(c["bom"])
    num, k = {}, {}
    for bom in order:
        lid = next(c[bom]["layer"] for c in cats.values() if bom in c)
        k[lid] = k.get(lid, 0) + 1
        num[bom] = f"{LIDX[lid]:02d}-{k[lid]:02d}"
    return order, num


def bom_pages(cats, order, num):
    rows, cur = [], None
    for bom in order:
        c = next(cat[bom] for cat in cats.values() if bom in cat)
        if c["layer"] != cur:
            cur = c["layer"]
            rows.append([f"#{LIDX[cur]}  {LZH[cur]}"])
        q = [str(cats[v][bom]["qty"]) if bom in cats[v] else "—" for v in "DE"]
        spec = c["spec"] if len(c["spec"]) <= 74 else c["spec"][:73] + "…"
        rows.append([num[bom], bom, q[0], q[1], f"{c['mass']:.2f}" if c["mass"] else "—", c["src"], spec])
    per = 36                                             # 字放大後每頁放得下的列數
    chunks = [rows[i:i + per] for i in range(0, len(rows), per)]
    for i, ch in enumerate(chunks):
        S = Sheet()
        S.text(14, 19, f"零件表  BILL OF MATERIALS（{i + 1}／{len(chunks)}）", 3.4, weight=700)
        S.table(14, 23, [15, 68, 13, 13, 16, 12, 255], ch, 4.75, 2.3, head=["件號", "名稱", "汽油款", "電動款", "單重 kg", "來源", "規格"], aligns=["start", "start", "end", "end", "end"])
        add_page(S, "零件表", f"R-B{i + 1:02d}", notes=["註：數量以組件為單位；單重為估計值。來源「採購」者為市售件，圖面為外形圖；「加工」者需依零件圖製作。"])


# ------------------------------------------------------------------ 採購件對應型號表
def models_page(cats, order, num):
    rows = []
    for bom in order:
        c = next(cat[bom] for cat in cats.values() if bom in cat)
        if c["src"] == "採購" and c["layer"] != "harness":
            mk, mm, st, fit_ = MODELS.get(bom, ("—", "—", "未選定", "—"))
            rows.append([num[bom], bom, mk, mm, st, fit_])
    per = 36
    for i in range(0, len(rows), per):
        S = Sheet()
        n = (len(rows) + per - 1) // per
        S.text(14, 19, "採購件對應型號表  PURCHASED PARTS" + (f"（{i // per + 1}／{n}）" if n > 1 else ""), 3.4, weight=700)
        S.table(14, 23, [15, 54, 40, 150, 52, 81], rows[i:i + per], 4.75, 2.2, head=["件號", "名稱", "廠牌", "對應型號／規格", "查證", "與圖面外形"])
        add_page(S, "採購件對應型號表", f"R-B{9 - n + i // per + 1:02d}", notes=[
            "註：「已查證」＝上網核對過型號存在且主要規格相符；「未查證」＝依手邊資料，下單前要對型錄；「未選定」＝只有規格。線束（電線、接頭）依線束表的規格採購。",
            "　　「不符」的組件，圖面外形還是原本的概念外形，下一版要依型錄改 3D 模型；改完要重跑干涉檢查與重心。"])


# ------------------------------------------------------------------ 各層組立圖（件號圈＋清單）
def layer_pages(asms, cats, num):
    """每個組裝層一張：等角圖上每種組件一個件號圈，旁邊列清單。兩款不一樣的層（動力、電池）各出一張。透明上蓋不畫，才看得到箱內。"""
    N, X = VIEWS["iso"]
    for lid, zh, en in LAYERS:
        if lid == "harness":
            continue
        names = {v: [b for b, c in cats[v].items() if c["layer"] == lid] for v in "DE"}
        both = names["D"] == names["E"]
        for v in (["E"] if both else ["D", "E"]):
            A = asms[v]
            ps = [p for p in A.parts if p["layer"] == lid and not p.get("internal") and p["mat"] != "clear"]
            if not ps:
                continue
            S = Sheet()
            lines = hlr(compound(*[p["shape"] for p in ps]), N, X)[0]
            b = bounds(lines)
            ax, ay, aw, ah = 46, 34, 196, 192
            s = min(aw / (b[2] - b[0]), ah / (b[3] - b[1])) * 0.9
            cx, cy = ax + aw / 2, ay + ah / 2
            fx = lambda x: cx + (x - (b[0] + b[2]) / 2) * s
            fy = lambda y: cy - (y - (b[1] + b[3]) / 2) * s
            S.view(lines, fx, fy, 0.15)
            pts, rows = [], []
            for bom in names[v]:
                c = cats[v][bom]
                grp = [p for p in ps if p["bom"] == bom]
                ctr = compound(*[p["shape"] for p in grp if p["inst"] == grp[0]["inst"]]).Center()
                px, py = proj((ctr.x, ctr.y, ctr.z), N, X)
                k = num[bom].split("-")[1]
                pts.append((fx(px), fy(py), k))
                rows.append([k, num[bom], bom, str(c["qty"]), c["src"], f"R-P{num[bom]}"])
            S.balloons(pts, (ax, ay + 4, ax + aw, ay + ah - 4), 3.4, pitch=9.5)
            name = M.NAMES[v] if not both else "汽油款／電動款共用"
            S.text(cx, 20, f"{zh} 組立圖  {en}（等角，約 1 : {1 / s:.1f}）", 3.2, "middle", 700)
            S.table(268, 18, [9, 14, 70, 11, 12, 22], rows, 4.6, 2.3, head=["圈", "件號", "名稱", "數量", "來源", "零件圖"], aligns=["start", "start", "start", "end"])
            add_page(S, f"{zh} 組立圖", f"R-L{LIDX[lid]:02d}" + ("" if both else v), "NTS", sub=name,
                     notes=["註：圈號是件號的後兩碼；各組件的外形與組成見零件圖 R-P 系列。" + ("電控箱的透明上蓋未畫出。" if lid == "ctrl" else "")])


# ------------------------------------------------------------------ 零件圖（一頁一件）
def fab_page(c, no, qty):
    """加工件的零件圖：跟 TANK600 原機同一套自動標註（座標尺寸、配合、倒角與圓角、尺寸與公差表）。回傳是否有畫。"""
    r = detail_r.build(c)
    if not r:
        return False
    shape, spec = r
    spec = dict(spec, qty=f"汽油款 {qty[0]}／電動款 {qty[1]}；" + (f"每件約 {c['mass']:.2f} kg（估）" if c["mass"] else "—"), layer=f"{LIDX[c['layer']]}  {LZH[c['layer']]}")
    S, sc = autodim.part_page(shape, spec, no, c["bom"])
    add_page(S, c["bom"], f"R-P{no}", sc, notes=["註：公差與配合依一般機械設計慣例訂定（JIS B 0405、ISO 286），未經公差分析；多件組成的組件只畫主體，附件見註記。開工前請對照組立圖確認。"])
    return True


def part_page(c, no, qty):
    S = Sheet()
    comp = compound(*[sh for sh, _ in c["pieces"]])
    bb = comp.BoundingBox()
    lx, ly, lz = bb.xlen, bb.ylen, bb.zlen
    gap, aw, ah = 30, 238, 196
    s, sname = next(((k, n) for k, n in SCALES if (lx + ly) * k + gap <= aw and (lz + ly) * k + gap <= ah), SCALES[-1])
    x0, yb = 34, 240
    fx = lambda x: x0 + (x - bb.xmin) * s
    fz = lambda z: yb - (z - bb.zmin) * s
    yt_b = yb - lz * s - gap                                   # 俯視圖下緣
    fy = lambda y: yt_b - (y - bb.ymin) * s
    xr = x0 + lx * s + gap                                     # 右側視圖左緣
    S.view(hlr(comp, *VIEWS["side"])[0], fx, fz)
    S.view(hlr(comp, *VIEWS["top"])[0], fx, fy)
    S.view(hlr(comp, *VIEWS["front"])[0], lambda y: xr + (y - bb.ymin) * s, fz)
    S.dim_h(fx(bb.xmin), fx(bb.xmax), yb, yb + 9, fmt(lx))
    S.dim_v(fz(bb.zmax), yb, x0, x0 - 10, fmt(lz))
    S.dim_v(fy(bb.ymax), yt_b, x0, x0 - 10, fmt(ly))
    S.dim_h(xr, xr + ly * s, yb, yb + 9, fmt(ly))
    iso = hlr(comp, *VIEWS["iso"])[0]
    b = bounds(iso)
    bw, bh = max(ly * s, 62), max(ly * s, 56)                  # 等角圖放在右上角的空格
    si = min(bw / (b[2] - b[0]), bh / (b[3] - b[1])) * 0.92
    ix, iy = xr + bw / 2, yt_b - bh / 2
    S.view(iso, lambda x: ix + (x - (b[0] + b[2]) / 2) * si, lambda y: iy - (y - (b[1] + b[3]) / 2) * si, 0.14)
    for (tx, ty, t) in ((x0 + lx * s / 2, yb + 16, "側視"), (x0 + lx * s / 2, yt_b - ly * s - 5, "俯視"), (xr + ly * s / 2, yb + 16, "前視"), (ix, yt_b + 6, "等角（不按比例）")):
        S.text(tx, ty, t, 2.4, "middle", col="#555")
    # 右側資料欄
    px, py, pw = 296, 16, 112
    S.text(px, py + 4, c["bom"], 4.0 if len(c["bom"]) < 14 else 3.0, weight=700)
    rows = [["件號", no], ["組裝層", f"{LIDX[c['layer']]}  {LZH[c['layer']]}"], ["數量", f"汽油款 {qty[0]}／電動款 {qty[1]}"], ["單重", f"{c['mass']:.2f} kg（估）" if c["mass"] else "—"],
            ["來源", c["src"]], ["外形 長×寬×高", f"{fmt(lx)} × {fmt(ly)} × {fmt(lz)}"]]
    y = S.table(px, py + 8, [30, pw - 30], rows, 5.2, 2.5)
    if c["dims"]:
        S.text(px, y + 7, "主要尺寸", 2.6, weight=700)
        y = S.table(px, y + 9, [38, pw - 38], [[k, fmt(val) if isinstance(val, (int, float)) else str(val)] for k, val in c["dims"].items()], 5.0, 2.5)
    S.text(px, y + 7, "規格／材質", 2.6, weight=700)
    S.wrap(px, y + 12, c["spec"] or "—", pw, 2.5)
    note = "採購件：本圖為外形與安裝介面示意，實際尺寸以選定型號的型錄為準。" if c["src"] == "採購" else "未標註尺寸依 CAD 模型（STEP）；一般公差 ±0.5，孔位 ±0.2。"
    add_page(S, c["bom"], f"R-P{no}", sname, notes=["註：" + note])


# ------------------------------------------------------------------ 組成圖（分解等角＋件號圈＋清單）
# 內部組成另外畫的採購件（電路板、線圈、接點…）：零件表名稱 -> 組成零件。沒列在這裡的用 3D 模型裡已命名的零件（geo.named）。
INSIDE = {
    "行走伺服驅動器": lambda: I.power_box(120, 77, 38, fets=6, caps=3, coil=False, term=5, conns=[("CAN 接頭", "RJ45，兩個串接", 2, "rj45"), ("編碼器／STO 接頭", "排針", 1, "hdr")], mcu="控制晶片（DSP）"),
    "主接觸器": lambda: I.contactor(54, 68),
    "主保險絲座": lambda: I.anl_holder(110, 44, 24, 100),
    "配電保險絲盒": lambda: I.fuse_box(85, 50, 32, 6),
    "無線模組": lambda: I.power_box(100, 64, 24, fets=0, caps=2, coil=False, fins=False, term=2, conns=[("RJ45 網路埠", "", 1, "rj45"), ("SMA 天線座", "", 2, "sma")],
                                extra=[("無線模組", "2.4／5 GHz，含屏蔽罩", 1, [("bga", -8, 12, 0, 30, 20, 1.2)])], mcu="處理器與記憶體", base="機殼（下）", lid="機殼（上）"),
    "預充電模組": lambda: I.precharge(),
    "DC-DC 轉換器 48→24 V": lambda: I.din_psu(40, 125.2, 113.5, "24 V 10 A"),
    "DC-DC 轉換器 48→12 V": lambda: I.din_psu(32, 125.2, 102, "12 V 10 A"),
    "主控電腦 Jetson Orin Nano": lambda: I.jetson_orin_nano(),
    "遙控接收機": lambda: I.power_box(47.3, 24.9, 14.3, fets=0, caps=0, coil=False, fins=False, term=0, base="下殼", lid="上殼", mcu="微控制器", screws=False,
                                 extra=[("接收晶片與屏蔽罩", "2.4 GHz", 1, [("bga", 0, -1, 0, 13, 11, 1.0)]), ("通道排針", "8 通道＋S.BUS，3 針一組", 1, [("header", 14.5, 0, 90, 6, 3, 2.54, 6)]), ("天線同軸線", "雙天線分集", 2, [(-17, 5, 0.9, 10), (-17, -6, 0.9, 10)])]),
    "3D 光達 VLP-16": lambda: I.lidar16(103.3, 71.7),
    "雙目深度相機 ZED 2": lambda: I.stereo_cam(175, 33, 30, 120),
    "無線天線": lambda: I.antenna(195, "SMA "),
    "LED 燈條": lambda: I.led_bar(300, 22, 22),
    "12 V 啟動電池": lambda: I.battery_agm(87, 150, 105),
    "刀盤馬達控制器": lambda: I.power_box(150, 100, 50, fets=12, caps=4, coil=False, term=5, conns=[("CAN／訊號接頭", "", 1, "dsub9")], mcu="控制晶片"),
    "刀盤無刷馬達": lambda: I.turn(I.bldc(170, 150, 25, 60, round_=True, hall=True), "y", 90),
}


def sub_page(c, no):
    """由多個零件組成的組件各一張：分解等角圖＋件號圈＋清單（版面在 compo.py，四本圖冊共用）。"""
    subs = INSIDE[c["bom"]]() if c["bom"] in INSIDE else c["sub"]
    if c.get("model"):
        mk, mm, st = c["model"]
        head, model = [["件號", no], ["廠牌", mk], ["查證", st]], mm
    else:
        head, model = [["件號", no], ["來源", c["src"]]], ""
    S, _sc = compo.sheet(subs, f"{c['bom']} 組成圖", head, model, c["spec"] or "")
    add_page(S, f"{c['bom']} 組成圖", f"R-P{no}A", "NTS", notes=["註：" + (compo.NOTE_BUY if c["src"] == "採購" else compo.NOTE_MAKE)])


# ------------------------------------------------------------------ 線束表
COLOR_ZH = {"wred": "紅", "wblack": "黑", "worange": "橘", "wyellow": "黃", "wblue": "藍", "wgreen": "綠", "wgrey": "灰", "wwhite": "白", "wpurple": "紫"}


def harness_page(asms):
    seen = {}
    for v in "DE":
        for w in asms[v].wires:
            seen.setdefault(w["key"], dict(w, vs=""))["vs"] += v
    rows = [[k, w["bom"], COLOR_ZH[w["mat"]], f"Ø{w['d']}", f"{w['length']:.2f}", {"DE": "共用", "D": "汽油款", "E": "電動款"}[w["vs"]], w["ends"]] for k, w in seen.items()]
    per = 37
    for i in range(0, len(rows), per):
        S = Sheet()
        S.text(14, 19, "線束表  WIRE LIST", 3.4, weight=700)
        S.table(14, 23, [26, 52, 12, 14, 18, 20, 250], rows[i:i + per], 4.6, 2.3, head=["編號", "名稱", "顏色", "外徑", "長度 m", "適用", "起點 → 終點"], aligns=["start", "start", "start", "start", "end"])
        add_page(S, "線束表", f"R-W{i // per + 1:02d}", notes=["註：長度由模型中的示意走線量出，實際配線請留 10% 餘量並依現場固定點調整。電路連接關係見電路圖 R-C01、R-C02。",
                                                           "　　接點以展開圖（R-C11 起、R-C21 起）與端子台配線表為準：出電控箱的控制線經端子台 XT1／XT2，表中的起訖只是走線的兩端。"])


# ------------------------------------------------------------------ 比較與測試結果
def compare_page():
    d = json.loads((OUT / "compare.json").read_text())
    S = Sheet()
    S.text(14, 19, "動力方案比較：汽油款 vs 電動款", 3.6, weight=700)
    y = S.table(14, 23, [48, 86, 76, 182], d["rows"], 6.0, 2.45, head=["項目", "汽油款 TANK600-RD", "電動款 TANK600-RE", "說明"])
    S.text(14, y + 8, "結論", 2.9, weight=700)
    h = S.wrap(14, y + 13, d["verdict"], 390, 2.7)
    y2 = y + 13 + h + 5
    S.text(14, y2, "計算採用的假設（可在 compare.py 的 ASSUME 修改後重算）", 2.6, weight=700)
    items = [f"{k} = {val}" for k, val in d["assume"].items()]
    for i, t in enumerate(items):
        S.text(14 + 132 * (i % 3), y2 + 5 + 4.2 * (i // 3), "• " + t, 2.3, col="#333")
    add_page(S, "汽油／電動動力方案比較", "R-X01", notes=["註：汽油款沿用原機的 LONCIN 7.5 HP 汽油引擎（對應型號 LC1P75F）。能源單價、排放係數與引擎允許傾角為假設值。"])


def course_page():
    res = json.loads((OUT / "course_result.json").read_text())
    S = Sheet()
    S.text(14, 19, "沙崙越野賽道七關：準靜態模擬結果", 3.6, weight=700)
    y = 24
    for v in "DE":
        r = res[v]
        L = r["limits"]
        S.text(14, y + 5, r["name"], 3.0, weight=700)
        S.text(70, y + 5, f"可攀越 {L['stepMax'] * 100:.0f} cm｜靜態翻覆角 後 {L['tipBack']:.0f}° 前 {L['tipFwd']:.0f}° 側 {L['tipSide']:.0f}°｜行走時車腹離地 {L['clearance'] * 1000:.0f} mm｜全程 {r['time']:.0f} s", 2.5, col="#333")
        rows = [[str(s["n"]), s["name"], s["status"], f"{s['maxPitch']:.1f}°", f"{s['maxRoll']:.1f}°", f"{s['maxMu']:.2f}／{s['mu']}", "；".join(s["notes"]) or "—"] for s in r["stations"]]
        y = S.table(14, y + 8, [10, 52, 20, 24, 24, 30, 232], rows, 5.6, 2.5, head=["關", "項目", "判定", "最大俯仰", "最大側傾", "需求 μ／假設", "備註"]) + 6
    notes = ["方法：左右履帶各自把側視外形（履帶包絡 + 車腹輪廓）放到地形上，取不穿入地面且重心最低的俯仰角；兩側平均得俯仰與高度，高度差得側傾。",
             "判定：垂直障礙高於可攀越高度、俯仰超過 45° 或靜態翻覆角 → 不通過；需求摩擦係數超過地面假設值、車腹先觸地、傾角超過引擎允許值 → 有風險。",
             "限制：不含動力、扭矩、打滑、陷入、衝擊與履帶變形；樓梯的牽引以履齒卡階的等效係數 0.9 估計。賽道尺寸依 NCAIR 簡報，正式規格以主辦單位公告為準。",
             "與原型機比較：TANK600 原型（前惰輪軸心高 85 mm）在同一模擬中第 1、3 關不通過；本設計把惰輪軸心抬到 300 mm、接地長加到 740 mm、後鏈輪壓低當尾撐。"]
    for i, t in enumerate(notes):
        S.wrap(14, y + 6 + i * 9, t, 392, 2.5, col="#333")
    add_page(S, "賽道測試結果", "R-X02", notes=["註：模擬程式 tank600r/sim/run_course.mjs，賽道與求解器共用 tank600/viewer/src。"])


def embed(S, name, x, y, w):
    """把 out/render_<name>.png 縮成 JPEG 後嵌進圖紙。"""
    from PIL import Image
    p = OUT / f"render_{name}.png"
    if not p.exists():
        return
    im = Image.open(p).convert("RGB")
    im.thumbnail((1400, 1400))
    buf = io.BytesIO()
    im.save(buf, "JPEG", quality=84)
    h = w * im.height / im.width
    S.add(f'<image x="{x}" y="{y}" width="{w}" height="{h:.2f}" href="data:image/jpeg;base64,{base64.b64encode(buf.getvalue()).decode()}"/>')
    S.rect(x, y, w, h, 0.2)


def render_pages():
    for k, (title, shots) in enumerate([("彩現圖（一）外觀", [("1_both", "兩款並列：左後為汽油款、右前為電動款"), ("2_gasoline", "汽油款 TANK600-RD"), ("3_electric", "電動款 TANK600-RE"), ("4_electronics", "電控箱（透明上蓋）")]),
                                        ("彩現圖（二）越障與賽道", [("5_electric_stairs", "電動款上樓梯（姿態取自模擬）"), ("6_gasoline_hurdle", "汽油款跨 20 cm 橫桿（姿態取自模擬）"), ("7_course", "沙崙越野賽道全景"), ("8_gasoline_engine", "汽油引擎與感測平台")])]):
        S = Sheet()
        for i, (name, cap) in enumerate(shots):
            x, y = 14 + 198 * (i % 2), 16 + 118 * (i // 2)
            embed(S, name, x, y, 192)
            S.text(x, y + 113, cap, 2.6, col="#333")
        add_page(S, title, f"R-00{k + 1}", notes=["註：Blender Cycles 算圖，場景檔 TANK600R_shalun.blend。"])


def cover():
    S = Sheet()
    S.text(20, 34, "TANK600-R 自主越障割草機", 9, weight=700)
    S.text(20, 44, "設計圖冊 — 汽油款 TANK600-RD／電動款 TANK600-RE", 4.4, col="#333")
    S.wrap(20, 52, "由 TANK600 履帶式遙控割草機改為可自主巡航並跨越沙崙越野賽道七關的競賽版。本圖冊為概念設計的參考圖：尺寸、質量與零件選型為設計值或估計值，下單與製造前須以實際型錄與強度計算確認。", 250, 2.7, col="#333")
    embed(S, "1_both", 290, 14, 116)
    cap = 4 * 30                                         # 封面放得下的列數（四欄 × 30 列）；放不下的接到下一頁「圖紙目錄（續）」
    extra = len(PAGES) > cap
    rows = [[str(i + (3 if extra else 2)), p["no"], p["title"]] for i, p in enumerate(PAGES)]
    first = rows[:cap] if extra else rows
    per = min(30, math.ceil(len(first) / 4))
    for k in range(4):
        S.table(20 + 97 * k, 86, [10, 22, 63], first[k * per:(k + 1) * per], 4.2, 2.1, head=["頁", "圖號", "圖名"], zebra=False)
    PAGES.insert(0, dict(S=S, title="封面與圖紙目錄", no="R-000", scale="—", notes=(), sub=""))
    if extra:
        S2 = Sheet()
        S2.text(14, 19, "圖紙目錄（續）", 3.4, weight=700)
        rest = rows[cap:]
        per = math.ceil(len(rest) / 4)
        for k in range(4):
            S2.table(20 + 97 * k, 24, [10, 22, 63], rest[k * per:(k + 1) * per], 4.2, 2.1, head=["頁", "圖號", "圖名"], zebra=False)
        PAGES.insert(1, dict(S=S2, title="圖紙目錄（續）", no="R-000B", scale="—", notes=(), sub=""))


# ------------------------------------------------------------------ 主流程
def main():
    quick = "--quick" in sys.argv
    asms = {v: M.build(v) for v in "DE"}
    cats = {v: asms[v].catalog for v in "DE"}
    order, num = numbering(cats)
    render_pages()
    for v in "DE":
        ga(v, asms[v])
        exploded(v, asms[v])
    bom_pages(cats, order, num)
    models_page(cats, order, num)
    for cat in cats.values():                              # 組成圖右上角要印對應型號
        for bom, c in cat.items():
            c["model"] = MODELS.get(bom, ("", "", "", ""))[:3] if bom in MODELS else None
    layer_pages(asms, cats, num)
    plist = [b for b in order if next(c[b] for c in cats.values() if b in c)["layer"] != "harness"]
    pick = plist[:3] + [b for b in plist if any(k in b for k in ("Jetson", "慣性", "行星", "伺服馬達", "電動推桿", "後面板")) or b in INSIDE or b in detail_r.SPECS]     # --quick：前幾件＋幾個有組成圖的
    for b in (pick if quick else plist):
        c = next(cat[b] for cat in cats.values() if b in cat)
        qty = [cats[v][b]["qty"] if b in cats[v] else "—" for v in "DE"]
        if c["src"] == "採購" or not fab_page(c, num[b], qty):
            part_page(c, num[b], qty)
        if b in INSIDE or (c.get("sub") and len(c["sub"]) > 1):
            sub_page(c, num[b])
    harness_page(asms)
    import schematics
    schematics.pages(add_page, asms, num)
    compare_page()
    course_page()
    cover()
    d = OUT / "sheets"
    d.mkdir(exist_ok=True)
    for f in d.glob("*.svg"):
        f.unlink()
    for i, p in enumerate(PAGES):
        p["S"].frame(p["title"], p["no"], p["scale"], (i + 1, len(PAGES)), p["notes"], p["sub"])
        (d / f"{i + 1:03d}_{p['no']}.svg").write_text(p["S"].svg(), encoding="utf-8")
    print(f"已輸出 {len(PAGES)} 張圖到 {d}")


if __name__ == "__main__":
    main()
