#!/usr/bin/env python3
"""TANK600 設計圖冊（A3，一頁一張）。

  封面與目錄、設計說明（資料來源、公差與配合、與 3D 模型的差異）、總組立三視圖、分解圖、零件表、
  九個組裝層各一張組立圖（件號圈＋零件清單＋裝配要點）、每種零件一張零件圖（55 張）、
  電氣：方塊電路圖 3 張（總覽）、IEC 慣例展開圖 3 張、端子台配線表、接線表、電氣元件表（資料在 elec_std.py）。

執行：python3 tank600/cad/book.py [--quick]   ->  out/sheets/*.svg
      node tank600/cad/render_book.cjs          ->  out/tank600_drawings.pdf
--quick：只出封面、說明、零件表、前 3 張零件圖、有組成圖的採購件與電路圖（改版面時用）。

零件圖由 detail.py（零件細部）與 autodim.py（自動標註）產生。尺寸與公差是參考設計，不是原廠圖面。
"""
import math
import sys
from pathlib import Path

from cadquery import Vector as V

import autodim
import detail
import elec_std
import tank600 as T

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "tank600r" / "cad"))
import compo  # noqa: E402
import inside as I  # noqa: E402
import sheet  # noqa: E402
from draw import VIEWS, bounds, hlr, proj  # noqa: E402
from schematics import BLK, BLU, GRN, GRY, ORG, PUR, RED, Sch  # noqa: E402
from sheet import Sheet, fmt  # noqa: E402

sheet.PROJECT = "TANK600 履帶式遙控割草機（參考設計）"
sheet.DATE = "2026-11-19"
OUT = T.OUT
PAGES = []
LZH = {l[0]: l[1] for l in T.LAYERS}
LEN = {l[0]: l[2] for l in T.LAYERS}
LIDX = {l[0]: i + 1 for i, l in enumerate(T.LAYERS)}
GEN = "註：參考設計。外形與配置由照片與規格書推定；倒角、圓角、公差、材質是依一般機械設計慣例訂的，不是原廠圖面。"


def add_page(S, title, no, scale="—", notes=()):
    PAGES.append(dict(S=S, title=title, no=no, scale=scale, notes=tuple(notes)))


# ------------------------------------------------------------------ 資料
PARTS = T.build()
STD = [p for p in PARTS if p["variant"] == "std"]
MASS = T.mass_model(STD)[0]
DET = detail.build_all()                                   # [(layer, bom, shape, spec)]
NUM, ITEMS = {}, []
_k = {}
for layer, bom, shape, spec in DET:
    _k[layer] = _k.get(layer, 0) + 1
    no = f"{LIDX[layer]:02d}-{_k[layer]:02d}"
    group = [p for p in PARTS if p["layer"] == layer and p["bom"] == bom]
    qty = sum(p["qty"] for p in group)
    opt = group[0]["variant"] != "std"
    m = sum(MASS.get(p["id"], 0) for p in group) / qty if not opt else shape.Volume() * 7.85e-6
    buy = not spec.get("ordinates", True) or spec.get("proc", "").startswith(("採購", "引擎"))
    NUM[(layer, bom)] = no
    ITEMS.append(dict(no=no, layer=layer, bom=bom, shape=shape, spec=spec, qty=qty, mass=m, group=group, opt=opt, buy=buy, dwg=f"T-P{len(ITEMS) + 1:02d}"))


# ------------------------------------------------------------------ 採購件：對應的市售型號與內部組成
# 零件表名稱 -> (廠牌, 型號／規格, 查證, 與圖面外形)。查證欄：已查證 ＝ 2026-11 上網核對過型號存在、主要規格相符；
# 未查證 ＝ 依手邊資料填的，下單前要對型錄；未選定 ＝ 只有規格；標準件 ＝ 依標準規格向螺絲行購買。
ENG_ACC = ("Loncin 隆鑫", "LC1P75F 的附件，隨引擎一起來", "未查證", "隨引擎；外形由照片推定")
MODELS = {
    "橡膠履帶": ("—", f"農機用橡膠履帶：寬 {T.BELT_W}、節距約 40 × 38 節（內周長約 1520），向履帶廠依輪徑確認", "未選定", "—"),
    "輪軸螺栓": ("標準件", "凸緣六角螺栓 M12×1.75×25（ISO 4162／DIN 6921），8.8 級鍍鋅，配 Ø26 平墊圈", "標準件", "相符"),
    "無刷減速馬達": ("—", "24 V 350 W 無刷直流（霍爾）＋行星減速機，外徑約 90、長約 155、出力軸 Ø24", "未選定", "安裝孔位依選定機型在側板配鑽"),
    "出力軸": ("Loncin 隆鑫", "LC1P75F 曲軸的出力端（引擎的一部分，不另購）；Ø22.2（7/8″）", "部分查證", "相符（依經銷商刊登的軸徑；1″ 軸的版本要改刀座轂）"),
    "電動推桿 24V": ("—", "24 V DC 電動推桿：行程 100、推力 1500 N、IP65、內建極限開關，收合孔距約 262", "未選定", "孔距依選定型號調整推桿座位置"),
    "引擎本體 LONCIN 7.5HP": ("Loncin 隆鑫", "LC1P75F：直立軸單缸四行程汽油引擎，224 cm³、7.5 HP 級；要訂電啟動的版本", "部分查證（經銷商資料）", "外形由照片推定；安裝孔、出力軸以原廠圖為準"),
    "電啟動馬達": ENG_ACC, "消音器": ENG_ACC, "導風罩": ENG_ACC, "手拉啟動器": ENG_ACC, "啟動器飾蓋": ENG_ACC, "手拉把手": ENG_ACC, "汽油箱 1.4L": ENG_ACC, "油箱蓋": ENG_ACC, "空氣濾清器": ENG_ACC,
    "12V 電池（串聯 24V）": ("GS Yuasa 湯淺", "NP12-12（12 V 12 Ah AGM，151×98×97.5，約 4.05 kg，F2 插片端子）或同尺寸品", "已查證", "相符；20 Ah 級（高 167）裝不進電控箱，所以取 12 Ah"),
    "控制器": ("—", "24 V 雙路無刷驅動器（每路連續 20 A，霍爾）＋2.4 GHz 遙控接收機，約 100×70×60", "未選定", "—"),
    "啟動按鈕": ("Schneider Electric", "Harmony XB5AA31（Ø22 綠色平頭按鈕，自復，1 常開）", "未查證", "待核對"),
    "電壓錶": ("—", "Ø28 圓形數位電壓錶，DC 8–30 V，面板孔 Ø28.5", "未選定", "—"),
    "急停開關": ("Schneider Electric", "Harmony XB5AS8444（Ø40 紅色蘑菇頭急停，旋轉釋放，2 常閉，面板孔 Ø22）；Ø60 黃色警示牌另購", "已查證", "相符（蘑菇頭 Ø40、警示牌 Ø60）；全深約 82"),
    "鑰匙開關": ("Schneider Electric", "Harmony XB5AG21（Ø22 兩段鑰匙選擇開關，1 常開）", "未查證", "面板孔 Ø22.3，相符"),
    "警告標籤": ("—", "PVC 耐候貼紙，依圖面尺寸印製", "訂製", "—"),
    "警示燈": ("—", "24 V 琥珀色 LED 閃光警示燈，底座 Ø52", "未選定", "—"),
    "星形旋鈕": ("標準件", "星形旋鈕 M8×25（DIN 6336 外形），酚醛樹脂頭、鋼螺桿", "標準件", "頭徑以實物為準（圖面 Ø34）"),
    "上蓋螺栓 M8": ("標準件", "凸緣六角螺栓 M8×1.25×16（ISO 4162／DIN 6921），8.8 級鍍鋅", "標準件", "相符"),
}
SHAPE = {p["id"]: p["shape"] for p in PARTS}
INSIDE = {   # 零件表名稱 -> 內部組成零件（給組成圖）
    "無刷減速馬達": lambda: I.gearmotor(90, 155, 24, 40, 60, 2),
    "電動推桿 24V": lambda: I.actuator(100),
    "引擎本體 LONCIN 7.5HP": lambda: I.engine_v(SHAPE["crankcase"], SHAPE["cylinder"], SHAPE["cyl_head"]),
    "12V 電池（串聯 24V）": lambda: I.battery_agm(98, 151, 97.5),
    "控制器": lambda: I.power_box(100, 70, 60, fets=6, fets2=6, caps=2, coil=False, term=8, conns=[("霍爾訊號接頭", "6 針，左右馬達各 1", 2, "jst")], mcu="微控制器", fet="功率電晶體（第一路）",
                              extra=[("遙控接收模組", "2.4 GHz 子板，附屏蔽罩", 1, [("bga", -2, 18, 0, 22, 12, 1.2)]), ("接收機天線座", "同軸接頭", 1, [("jst", 16, 18, 0, 2)])]),
    "啟動按鈕": lambda: I.panel_device([(17, 3), (13, 11)], 22, (("常開接點塊", "1 NO，螺絲端子"),), "按鈕操作頭", "綠色平頭，自復"),
    "電壓錶": lambda: I.voltmeter(16),
    "急停開關": lambda: I.panel_device([(30, 3), (12, 14), (20, 12)], 22, (("常閉接點塊", "1 NC，強制斷開；兩顆分接兩個迴路"), ("常閉接點塊", "")), "急停操作頭", "Ø40 紅色蘑菇頭，旋轉釋放；含 Ø60 黃色警示牌"),
    "鑰匙開關": lambda: I.panel_device([(14.5, 10), (5, 8)], 22, (("常開接點塊", "1 NO"),), "鎖芯與鑰匙", "兩段，鑰匙可在「關」的位置拔出"),
    "警示燈": lambda: I.beacon_led(26, 12, 22, 44),
}


def compound(parts, moved=False):
    return T.compound(*[(p["shape"].translate(V(*p["ex"])) if moved else p["shape"]) for p in parts])


# ------------------------------------------------------------------ 總組立圖
def ga():
    S, s = Sheet(), 0.125
    comp = compound(STD)
    xc, yg, yt, xf = 96, 228, 92, 250                    # yg：地面線。原本 236，前視圖下方第二道尺寸會被標題欄蓋住
    fx = lambda x: xc + x * s
    fz = lambda z: yg - z * s
    S.view(hlr(comp, *VIEWS["side"])[0], fx, fz)
    S.line(fx(T.X_REAR) - 8, yg, fx(T.X_FRONT) + 8, yg, 0.3)
    S.dim_h(fx(T.TR_XR), fx(T.TR_XF), yg, yg + 8, f"{T.TR_XF - T.TR_XR}（輪距）")
    S.dim_h(fx(T.X_REAR), fx(T.X_FRONT), yg, yg + 16, f"{T.L_TOTAL}")
    S.dim_v(fz(T.H_TOTAL), yg, fx(T.X_REAR), fx(T.X_REAR) - 15, f"{T.H_TOTAL}")
    S.dim_v(fz(T.TR_ZR), yg, fx(T.X_REAR), fx(T.X_REAR) - 7, f"{T.TR_ZR}")
    S.dim_v(fz(T.DECK_Z0), yg, fx(T.X_FRONT), fx(T.X_FRONT) + 8, f"{T.DECK_Z0}（刀盤離地）")
    S.dim_v(fz(T.RAIL_Z1), yg, fx(T.X_FRONT), fx(T.X_FRONT) + 24, f"{T.RAIL_Z1}（車架頂）")
    S.leader(fx(T.ENG_X), fz(T.CUT_H), fx(T.ENG_X) + 30, yg + 26, f"割草高度 {T.CUT_H_MIN}–{T.CUT_H_MAX}（圖示 {T.CUT_H}）")
    S.text(xc, yg + 34, "右側視圖  RIGHT SIDE", 3.0, "middle", 600)
    S.text(fx(T.X_FRONT) + 6, fz(T.H_TOTAL) - 3, "前 FRONT →", 2.3, "end", col="#555")
    S.view(hlr(comp, *VIEWS["top"])[0], fx, lambda y: yt - y * s)
    S.circle(fx(T.ENG_X), yt, T.CUT_W / 2 * s, 0.25, "none", "#c4101a", "3 1 0.6 1")
    S.leader(fx(T.ENG_X) + 24, yt - 24, fx(T.X_FRONT) + 6, yt - 66, f"割草寬度 Ø{T.CUT_W}")
    S.dim_v(yt - T.Y_OUT * s, yt + T.Y_OUT * s, fx(T.X_REAR), fx(T.X_REAR) - 15, f"{T.W_TOTAL}")
    S.dim_v(yt - T.FRAME_Y * s, yt + T.FRAME_Y * s, fx(T.X_REAR), fx(T.X_REAR) - 7, f"{2 * T.FRAME_Y}（車架）")
    S.dim_v(yt - T.BELT_Y1 * s, yt - T.BELT_Y0 * s, fx(T.X_FRONT), fx(T.X_FRONT) + 9, f"{T.BELT_W}")
    S.text(xc, yt - T.Y_OUT * s - 5, "俯視圖  TOP", 3.0, "middle", 600)
    S.view(hlr(comp, *VIEWS["front"])[0], lambda y: xf + y * s, fz)
    S.line(xf - T.Y_OUT * s - 6, yg, xf + T.Y_OUT * s + 6, yg, 0.3)
    yc = (T.BELT_Y0 + T.BELT_Y1) / 2
    S.dim_h(xf - yc * s, xf + yc * s, yg, yg + 8, f"{fmt(2 * yc)}（履帶中心距）")
    S.dim_h(xf - T.Y_OUT * s, xf + T.Y_OUT * s, yg, yg + 16, f"{T.W_TOTAL}")
    S.text(xf, fz(T.H_TOTAL) - 5, "前視圖  FRONT", 3.0, "middle", 600)
    iso = hlr(comp, *VIEWS["iso"])[0]
    b = bounds(iso)
    si, ix, iy = 0.088, 340, 80
    gx = lambda x: ix + (x - (b[0] + b[2]) / 2) * si
    gy = lambda y: iy - (y - (b[1] + b[3]) / 2) * si
    S.view(iso, gx, gy, 0.15)
    S.text(ix, iy + (b[3] - b[1]) / 2 * si + 7, "等角圖  ISOMETRIC（圈號 = 組裝層）", 3.0, "middle", 600)
    pts = []
    for lid, zh, en in T.LAYERS:                           # 件號圈：每個組裝層指到該層第一個零件
        bb = next(p for p in STD if p["layer"] == lid)["shape"].BoundingBox()
        px, py = proj((bb.center.x, bb.ymin, bb.center.z), *VIEWS["iso"])
        pts.append((gx(px), gy(py), LIDX[lid]))
    S.balloons(pts, (gx(b[0]), gy(b[3]) + 6, gx(b[2]), gy(b[1]) - 6))
    S.table(318, 196, [9, 52, 25], [[str(LIDX[lid]), zh, f"T-L{LIDX[lid]:02d}"] for lid, zh, en in T.LAYERS], 4.2, 2.2, head=["圈號", "組裝層", "組立圖"])
    sim = T.sim_params(STD)
    rows = [["外形 長×寬×高", f"{T.L_TOTAL} × {T.W_TOTAL} × {T.H_TOTAL} mm（規格書）"], ["機重", f"{T.MASS_KG} kg（規格書）"], ["估計重心 x／z", f"{sim['cg'][0]:.0f}／{sim['cg'][2]:.0f} mm"],
            ["引擎", "LONCIN 7.5 HP，手拉＋電啟動"], ["割草寬度／高度", f"{T.CUT_W}／{T.CUT_H_MIN}–{T.CUT_H_MAX} mm"], ["行走", "24 V 350 W 無刷馬達 ×2，0–5 km/h，爬坡 45°"], ["遙控距離", "500 m"]]
    S.table(308, 132, [30, 70], rows, 5.0, 2.2, head=["項目", "數值"])        # 靠右放：前視圖右上角的操作桿會伸到 x = 305
    add_page(S, "總組立三視圖", "T-A01", "1 : 8", [GEN, "　　紅色一點鏈線是刀片迴轉範圍。規格書給的尺寸不加括號；括號內的說明是由照片推定的位置。"])


# ------------------------------------------------------------------ 分解圖
def exploded():
    S = Sheet()
    N, X = VIEWS["iso"]
    lines = hlr(compound(STD, True), N, X)[0]
    b = bounds(lines)
    ax, ay, aw, ah = 16, 22, 262, 228
    s = min(aw / (b[2] - b[0]), ah / (b[3] - b[1])) * 0.92
    cx, cy = ax + aw / 2, ay + ah / 2
    fx = lambda x: cx + (x - (b[0] + b[2]) / 2) * s
    fy = lambda y: cy - (y - (b[1] + b[3]) / 2) * s
    S.view(lines, fx, fy, 0.13)
    off = {"frame": (34, 20), "track": (30, 22), "drive": (-10, 30), "deck": (36, 14), "lift": (36, -8), "engine": (-34, -14), "power": (-34, 10), "cover": (34, -14), "front": (30, 16)}
    rows = []
    for lid, zh, en in T.LAYERS:
        ps = [p for p in STD if p["layer"] == lid]
        bb = ps[0]["shape"].translate(V(*ps[0]["ex"])).BoundingBox()
        px, py = proj((bb.center.x, bb.ymin, bb.center.z), N, X)
        dx, dy = off[lid]
        S.balloon(fx(px), fy(py), fx(px) + dx, fy(py) + dy, LIDX[lid])
        rows.append([str(LIDX[lid]), f"{zh}  {en}", str(sum(1 for i in ITEMS if i["layer"] == lid and not i["opt"])), f"{sum(MASS[p['id']] for p in ps):.1f}", f"T-L{LIDX[lid]:02d}"])
    S.text(cx, 19, f"分解圖  EXPLODED VIEW（約 1 : {1 / s:.0f}，右後上方等角）", 3.0, "middle", 600)
    S.table(286, 20, [10, 62, 14, 18, 18], rows, 6.0, 2.4, head=["圈號", "組裝層", "品項", "質量 kg", "組立圖"], aligns=["start", "start", "end", "end", "start"])
    add_page(S, "分解圖", "T-A02", "NTS", ["註：圈號 = 組裝層，由下往上依序組裝；各層的零件見組立圖 T-L01～T-L09 與零件表 T-B01。質量是把機重 130 kg 依假設分配到各層的估計值。"])


# ------------------------------------------------------------------ 零件表
def bom_pages():
    rows, cur = [], None
    for it in ITEMS:
        if it["layer"] != cur:
            cur = it["layer"]
            rows.append([f"#{LIDX[cur]}  {LZH[cur]}  {LEN[cur]}"])
        sp = it["spec"]
        rows.append([it["no"], it["bom"] + ("" if not it["opt"] else ""), str(it["qty"]), f"{it['mass']:.2f}", "採購" if it["buy"] else "自製", sp.get("mat", "—")[:30], (sp.get("proc", "") if not it["buy"] else (sp.get("rows") or [("", "")])[0][1])[:44], it["dwg"]])
    per = 34                                             # 字放大後一頁放得下的列數（列高 4.9 × 1.25）
    chunks = [rows[i:i + per] for i in range(0, len(rows), per)]
    for i, ch in enumerate(chunks):
        S = Sheet()
        S.text(14, 19, f"零件表  BILL OF MATERIALS（{i + 1}／{len(chunks)}）", 3.4, weight=700)
        S.table(14, 23, [15, 58, 11, 16, 12, 92, 168, 20], ch, 4.9, 2.3, head=["件號", "名稱", "數量", "單重 kg", "來源", "材質", "製程／規格", "零件圖"], aligns=["start", "start", "end", "end"])
        add_page(S, "零件表", f"T-B{i + 1:02d}", notes=["註：件號 = 組裝層-流水號。單重是把機重依假設分配後的估計值，不是實秤值。「自製」的零件依零件圖加工；「採購」的零件圖是外形圖，尺寸以型錄為準。"])


def models_page():
    rows = []
    for it in ITEMS:
        if it["buy"] and not it["opt"]:
            mk, mm, st, fit_ = MODELS.get(it["bom"], ("—", "—", "未選定", "—"))
            rows.append([it["no"], it["bom"], mk, mm, st, fit_, it["dwg"] + ("、" + it["dwg"] + "A" if it["bom"] in INSIDE else "")])
    S = Sheet()
    S.text(14, 19, "採購件對應型號表  PURCHASED PARTS", 3.4, weight=700)
    S.table(14, 23, [14, 44, 36, 128, 46, 96, 28], rows, 4.75, 2.1, head=["件號", "名稱", "廠牌", "對應型號／規格", "查證", "與圖面外形", "零件圖／組成圖"])
    add_page(S, "採購件對應型號表", f"T-B{len([p for p in PAGES if p['no'].startswith('T-B')]) + 1:02d}", notes=[
        "註：「已查證」＝上網核對過型號存在且主要規格相符；「未查證」＝依手邊資料，下單前要對型錄；「未選定」＝只有規格；「標準件」＝依標準規格向螺絲行購買。",
        "　　原機的元件型號沒有公開資料，這裡列的是「買得到、規格對得上」的對應品，不是原廠用料。「不符」的項目，圖面還是原本推定的外形，選定後要改圖。"])


# ------------------------------------------------------------------ 各層組立圖
LAYER_NOTES = {
    "frame": ["縱樑、橫樑、前立柱、前上橫管、吊板全部銲接成一體：先點銲定位、量對角線差 2 mm 以內，再全周銲。", "銲道腳長 3 mm（管壁厚）；銲後清渣、校直，再噴砂烤漆。", "兩縱樑上的 Ø20 H9 升降軸孔要四孔同軸：建議銲接後用長鉸刀一次鉸通。"],
    "track": ["每側：內側板用 M10 螺栓鎖在三支吊板上（長圓孔可前後調 ±45，用來張緊履帶）。", "輪軸穿過內外側板的 Ø20 H9 孔；惰輪與承重輪用軸承在輪軸上轉，驅動輪用平鍵跟馬達軸一起轉。", "輪軸內端裝 C 形扣環 STW-20，外端鎖 M12 輪軸螺栓（70 N·m，塗螺絲固定劑）。", "履帶張力：兩承重輪中間用 5 kg 力往上推，撓度 10–15 mm。"],
    "drive": ["減速馬達法蘭鎖在內側板內面，出力軸穿過側板帶動驅動輪（6×6 平鍵）。", "馬達型號未知，安裝孔位依實際採購的機型在側板上配鑽。", "動力線 4 mm²，霍爾訊號線用隔離線；接線見電路圖 T-E02。"],
    "deck": ["刀座轂套在引擎出力軸上（Ø22.2 H7/h7，3/16″ 方鍵），軸端用 3/8″-24 UNF 螺栓＋大墊圈壓緊（45 N·m）。", "一字刀座用 2×M8 螺栓鎖在刀座轂底面；甩刀片用 M10 銷螺栓＋自鎖螺帽掛在刀座兩端，鎖緊後要能自由擺動。", "裝完用手轉一圈，刀尖與外殼內壁的間隙要在 15 mm 以上。", "四片吊耳銲在外殼頂面，位置對準四支吊桿。"],
    "lift": ["升降軸穿過左右縱樑的孔，兩端裝扣環；升降臂、同步臂、推桿搖臂在軸上定位後銲接（左右臂的角度要一致）。", "吊桿上下兩端用 Ø8 帶頭銷＋開口銷；同步拉桿兩端鎖魚眼接頭，調到前後升降臂同角度後鎖緊背帽。", "電動推桿尾端用 Ø10 銷接推桿座，桿端接推桿搖臂；左右兩支並聯同動。", "推桿全收 = 最低割草高度 30 mm，全伸 = 最高 150 mm；到位由推桿內建的極限開關停止。"],
    "engine": ["引擎底座 4×M8 螺栓穿過刀盤外殼頂面的 Ø9 孔鎖緊（25 N·m），引擎跟著刀盤一起升降。", "油管、熄火線、啟動馬達線要留足夠長度讓刀盤上下 120 mm，並用束帶固定在不會碰到消音器的位置。", "引擎是整組採購件，本圖冊只畫外形。"],
    "power": ["電控箱銲（或鎖）在車架後端；兩顆電池放箱內左右兩側，用壓條固定，中間放控制器。", "面板元件由後斜面板外面裝入，背面鎖螺帽；出線孔裝電纜固定頭。", "箱內配線依接線表 T-E04；主電源線加保護套管，正極端子加絕緣蓋。"],
    "cover": ["上蓋板前 4 孔用 M8 螺栓鎖在縱樑的螺孔上，後 2 孔用星形旋鈕壓住，鬆開旋鈕可以掀開檢修。", "離合桿鎖在馬達減速機的離合撥桿上（功能為推定）。"],
    "front": ["保險桿與兩支支臂銲成一體，支臂用 M8 螺栓鎖在前橫樑上。", "選配推雪鏟：拆下保險桿組，換上推雪鏟支臂與鏟板（T-P54、T-P55）。"],
}


def layer_page(lid):
    S = Sheet()
    ps = [p for p in STD if p["layer"] == lid]
    N, X = VIEWS["iso"]
    lines = hlr(compound(ps), N, X)[0]
    b = bounds(lines)
    ax, ay, aw, ah = 40, 34, 210, 200
    s = min(aw / (b[2] - b[0]), ah / (b[3] - b[1])) * 0.82
    cx, cy = ax + aw / 2, ay + ah / 2
    fx = lambda x: cx + (x - (b[0] + b[2]) / 2) * s
    fy = lambda y: cy - (y - (b[1] + b[3]) / 2) * s
    S.view(lines, fx, fy, 0.16)
    items = [it for it in ITEMS if it["layer"] == lid and not it["opt"]]
    anchors = []
    for it in items:
        c = it["group"][0]["shape"].Center()
        px, py = proj((c.x, c.y, c.z), N, X)
        anchors.append((math.atan2(-(fy(py) - cy), fx(px) - cx), fx(px), fy(py), it))
    anchors.sort(key=lambda a: a[0])
    n = len(anchors)
    rx, ry = aw / 2 + 4, ah / 2 + 2
    for k, (a0, px, py, it) in enumerate(anchors):
        a = -math.pi + (k + 0.5) * 2 * math.pi / n                     # 件號圈沿外圈平均排開，順序同零件所在的方位
        S.balloon(px, py, cx + rx * math.cos(a), cy - ry * math.sin(a), it["no"].split("-")[1], 3.4)
    S.text(cx, 20, f"{LZH[lid]} 組立圖  {LEN[lid]}（等角，約 1 : {1 / s:.1f}）", 3.2, "middle", 700)
    rows = [[it["no"].split("-")[1], it["no"], it["bom"], str(it["qty"]), "採購" if it["buy"] else "自製", it["dwg"]] for it in items]
    y = S.table(276, 18, [9, 14, 62, 10, 12, 18], rows, 5.0, 2.3, head=["圈", "件號", "名稱", "數量", "來源", "零件圖"], aligns=["start", "start", "start", "end"])
    S.text(276, y + 7, "裝配要點", 2.8, weight=700)
    yy = y + 12
    for i, t in enumerate(LAYER_NOTES[lid]):
        yy += S.wrap(276, yy, f"{i + 1}. {t}", 126, 2.4) + 1.2
    add_page(S, f"{LZH[lid]} 組立圖", f"T-L{LIDX[lid]:02d}", "NTS", [GEN])


# ------------------------------------------------------------------ 電路圖（推定的參考設計）
EL_NOTE = "註：電氣參考設計。規格書只有「24 V、350 W 無刷馬達、遙控 500 m、電啟動」，元件型號、保險絲容量與線徑是依負載估算後選的，不是原廠線路。"
EL_BLOCK = "　　本圖是方塊層級的總覽；接線以展開圖 T-E04～T-E06 與端子台配線表為準。"


def e_power():
    S = Sheet()
    K = Sch(S)
    S.text(14, 19, "電路圖 1／3　主電源與保護（24 V）", 3.4, weight=700)
    RAIL, SW, GND = 44, 60, 232
    bt1 = K.blk(18, 96, 34, 26, "BT1", "12 V 12 Ah\nAGM", "#eef4fb")
    bt2 = K.blk(18, 150, 34, 26, "BT2", "12 V 12 Ah\nAGM", "#eef4fb")
    K.wire([(35, 122), (35, 150)], RED, 0.9)
    S.text(12, 128, "串聯", 2.1, col=RED)
    K.wire([(35, 96), (35, RAIL), (64, RAIL)], RED, 0.9, "+24 V（常時）", at=1)
    f1 = K.blk(64, RAIL - 6, 26, 12, "F1 60 A", "主保險絲")
    k1 = K.blk(104, RAIL - 8, 34, 16, "K1 主接觸器", "24 V 線圈，100 A")
    K.wire([(90, RAIL), (104, RAIL)], RED, 0.9)
    K.wire([(138, RAIL), (396, RAIL)], RED, 0.9, "+24 V 母線（K1 吸合後有電）", at=0)
    K.wire([(35, 176), (35, GND), (396, GND)], BLK, 0.9, "0 V 共地母線", at=1, dy=3.2)
    K.gnd(24, GND)
    S.text(14, GND + 11, "車架接地", 2.0, col="#333")
    # 12 V 抽頭（啟動馬達用）
    K.dot(35, 136, RED)
    K.wire([(35, 136), (60, 136)], ORG, 0.7, "+12 V 抽頭 → 見圖 3", at=0)
    # 控制迴路：鑰匙 → 急停 → K1 線圈
    K.dot(58, RAIL, RED)
    K.wire([(58, RAIL), (58, 78), (66, 78)], RED, 0.5)
    f2 = K.blk(66, 72, 22, 12, "F2 7.5 A", "控制")
    sa = K.blk(96, 72, 24, 12, "SA1", "鑰匙開關")
    sb = K.blk(128, 72, 26, 12, "SB0", "急停（常閉）")
    kr = K.blk(162, 72, 26, 12, "K5-1", "遙控失訊斷開")
    K.wire([(88, 78), (96, 78)], RED, 0.5); K.wire([(120, 78), (128, 78)], RED, 0.5); K.wire([(154, 78), (162, 78)], RED, 0.5)
    K.wire([(188, 78), (196, 78), (196, 96), (121, 96), (121, RAIL + 8)], RED, 0.5, "K1 線圈", at=2, dy=-1)
    K.wire([(112, RAIL + 8), (112, 108), (96, 108), (96, GND)], BLK, 0.4, "線圈另一端接 0 V", at=2, dy=0, anchor="start")
    S.text(64, 92, "鑰匙關、急停按下或遙控失訊 → K1 釋放，母線斷電", 2.1, col="#333")
    S.text(124, 70.5, "1L+", 2.1, "middle", col=RED)
    # 負載分支
    loads = [(150, "F3 50 A", "行走驅動器 A1", "見圖 2", RED), (206, "F4 15 A", "升降繼電器 K2／K3", "見圖 3", RED), (262, "F5 5 A", "DC-DC U1", "24 → 12 V 5 A", RED), (318, "F6 3 A", "警示燈 HL1", "24 V LED 閃光", RED), (366, "F7 1 A", "電壓錶 PV1", "8–30 V", RED)]
    for x, fz_, name, sub, col in loads:
        if name.startswith("DC-DC"):                        # U1 接在鑰匙開關後的控制電源 1L+，不接 K1 後的母線（否則 K1 永遠吸不上）
            K.wire([(x + 14, 104), (x + 14, 118)], col, 0.6)
            S.text(x + 14, 98, "1L+", 2.1, "middle", col=RED)
            S.text(x + 14, 102, "（鑰匙開關後）", 1.9, "middle", col="#333")
        else:
            K.dot(x + 14, RAIL, RED)
            K.wire([(x + 14, RAIL), (x + 14, 118)], col, 0.6)
        K.blk(x + 2, 118, 24, 11, fz_)
        K.wire([(x + 14, 129), (x + 14, 150)], col, 0.6)
        b = K.blk(x - 8, 150, 44, 22, name, sub, "#fff8ee")
        K.wire([(x + 14, 172), (x + 14, GND)], BLK, 0.5)
        K.dot(x + 14, GND)
    K.wire([(276, 172), (290, 172), (290, 196), (330, 196)], ORG, 0.6, "+12 V 控制電源 → 接收機 A2、繼電器模組 A3（圖 2、圖 3）", at=2)
    # 充電座
    K.dot(46, RAIL, RED)
    K.wire([(46, RAIL), (46, 30), (150, 30)], RED, 0.5)
    K.blk(150, 24, 24, 12, "F8 10 A")
    K.wire([(174, 30), (190, 30)], RED, 0.5)
    K.blk(190, 22, 46, 16, "XS1 充電座", "24 V 5 A 充電器（外接）", "#eefbf0")
    S.text(242, 31, "充電時請關鑰匙開關；充電座直接接電池，不經 K1。", 2.1, col="#333")
    rows = [["主迴路", "350 W ×2 ÷ 24 V ≈ 29 A 連續，起步短時約 2 倍 → F1 60 A、線 10 mm²"], ["行走", "每顆馬達額定 14.6 A → 驅動器每路 20 A、F3 50 A、線 6 mm²（到馬達 4 mm²）"],
            ["升降", "推桿 2 支並聯，額定 3 A ×2、堵轉 8 A ×2 → F4 15 A、線 1.25 mm²"], ["控制", "K1 線圈約 0.5 A＋U1 輸入最大約 2.5 A（啟動引擎時）→ F2 7.5 A、F5 5 A、線 0.75 mm²"]]
    S.table(52, 238, [18, 164], rows, 4.4, 2.0, head=["迴路", "容量估算"])
    add_page(S, "電路圖 1：主電源與保護", "T-E01", notes=[EL_NOTE, EL_BLOCK])


def e_drive():
    S = Sheet()
    K = Sch(S)
    S.text(14, 19, "電路圖 2／3　行走驅動與遙控", 3.4, weight=700)
    tx = K.blk(18, 40, 44, 26, "遙控器（手持）", "2.4 GHz，6 動\n有效距離 500 m", "#f3eefb")
    rx = K.blk(18, 96, 44, 84, "A2 接收機", "12 V 供電", "#f3eefb")
    K.wire([(40, 66), (40, 96)], PUR, 0.4, "無線", dash="2 1.2", at=0, dy=0, anchor="start")
    chans = [("CH1 左右（轉向）", 112), ("CH2 前後（油門）", 122), ("CH3 升／降", 132), ("CH4 啟動引擎", 142), ("CH5 熄火", 152), ("失訊保護輸出", 166)]
    for t, y in chans:
        S.text(64, y - 0.8, t, 2.0, col=PUR)
    a1 = K.blk(170, 74, 60, 86, "A1 行走驅動器", "24 V 雙路無刷\n每路連續 20 A\n混控：左右履帶差速", "#fff8ee")
    K.wire([(62, 112), (150, 112), (150, 100), (170, 100)], PUR, 0.4, "S1 轉向（PWM）", at=0)
    K.wire([(62, 122), (156, 122), (156, 110), (170, 110)], PUR, 0.4, "S2 油門（PWM）", at=0, dy=3)
    a3 = K.blk(96, 176, 46, 34, "A3 繼電器模組", "12 V，4 路\nK2 K3 K6 K7", "#eefbf0")
    for y, yy in ((132, 182), (142, 190), (152, 198), (166, 206)):
        K.wire([(62, y), (78 + (y - 132) * 0.3, y), (78 + (y - 132) * 0.3, yy), (96, yy)], PUR, 0.35)
    S.text(146, 186, "K2／K3 升降、K6 遙控啟動、K7 運轉允許 → 圖 3", 2.1, col="#333")
    K.wire([(200, 44), (200, 74)], RED, 0.8, "+24 V（F3 50 A）", at=0, dy=0, anchor="start")
    K.wire([(200, 160), (200, 232)], BLK, 0.8)
    K.gnd(200, 232)
    for k, (name, y) in enumerate((("M1 左履帶馬達", 70), ("M2 右履帶馬達", 150))):
        K.motor(330, y + 16, 15, f"M{k + 1}", f"{name}　24 V 350 W 無刷＋減速機")
        for j, (ph, col) in enumerate((("U", "#b58900"), ("V", "#1a8a4a"), ("W", "#1557c0"))):
            yy = y + 8 + j * 6
            K.wire([(230, 84 + k * 44 + j * 5), (262 + j * 6, 84 + k * 44 + j * 5), (262 + j * 6, yy), (316, yy)], col, 0.7, f"{ph}（4 mm²）" if j == 0 else ph, at=2)
        hb = K.blk(356, y + 2, 38, 28, "霍爾感測", "+5 V、HA、HB、HC\nGND（隔離線）", "#eef4fb")
        K.wire([(356, y + 26), (350, y + 26), (350, y + 40), (246, y + 40), (246, 100 + k * 44), (230, 100 + k * 44)], BLU, 0.35, "霍爾訊號 5 芯", at=2)
    rows = [["前進／後退", "油門搖桿 → 兩顆馬達同向，車速 0–5 km/h（依搖桿量）"], ["轉向", "轉向搖桿 → 兩側差速；打到底時一側反轉，原地迴轉"], ["失訊", "接收機 0.5 秒收不到訊號 → 油門歸零、K5 釋放（主接觸器斷電、引擎熄火）"],
            ["保護", "驅動器過流、欠壓（21 V）、過溫時停止出力；馬達線短路由 F3 保護"]]
    S.table(18, 216, [22, 150], rows, 5.0, 2.2, head=["動作", "說明"])
    add_page(S, "電路圖 2：行走驅動與遙控", "T-E02", notes=[EL_NOTE, EL_BLOCK])


def e_engine():
    S = Sheet()
    K = Sch(S)
    S.text(14, 19, "電路圖 3／3　引擎啟動、熄火與升降推桿", 3.4, weight=700)
    # 啟動
    S.text(18, 34, "A. 引擎電啟動（12 V）", 2.8, weight=700)
    K.wire([(18, 50), (40, 50)], ORG, 0.9, "+12 V 抽頭（BT2 +）", at=0)
    K.blk(40, 44, 26, 12, "F9 100 A", "啟動")
    K.wire([(66, 50), (84, 50)], ORG, 0.9)
    K.blk(84, 42, 34, 16, "K4 啟動繼電器", "12 V，120 A")
    K.wire([(118, 50), (150, 50)], ORG, 0.9, "16 mm²", at=0)
    K.motor(164, 50, 13, "M5", "引擎啟動馬達 12 V")
    K.wire([(177, 50), (192, 50), (192, 84)], BLK, 0.9)
    K.gnd(192, 84)
    K.wire([(18, 74), (34, 74)], ORG, 0.4, "+12 V（U1）", at=0)
    K.blk(34, 68, 26, 12, "SB1", "啟動按鈕（綠）")
    K.blk(34, 86, 26, 12, "K6", "遙控啟動")
    K.wire([(26, 74), (26, 92), (34, 92)], ORG, 0.4)
    K.dot(26, 74, ORG)
    K.wire([(60, 74), (70, 74), (70, 92), (60, 92)], ORG, 0.4)
    K.dot(70, 74, ORG)
    K.blk(78, 68, 30, 12, "K1 輔助接點", "主接觸器吸合才可啟動")
    K.wire([(70, 74), (78, 74)], ORG, 0.4)
    K.wire([(108, 74), (114, 74), (114, 62), (101, 62), (101, 58)], ORG, 0.4, "K4 線圈", at=2)
    S.text(18, 106, "面板按鈕與遙控並聯；啟動馬達一次通電不超過 5 秒，間隔 10 秒。", 2.1, col="#333")
    # 熄火
    S.text(222, 34, "B. 熄火（磁電機一次側接地）", 2.8, weight=700)
    K.blk(222, 44, 40, 20, "引擎磁電機", "熄火線（黑）", "#eef4fb")
    K.wire([(262, 54), (286, 54)], BLK, 0.5, "熄火線", at=0)
    K.blk(286, 46, 36, 16, "K5-2", "常閉接點")
    K.wire([(322, 54), (344, 54), (344, 84)], BLK, 0.5)
    K.gnd(344, 84)
    S.text(222, 76, "K5 吸合（正常）＝接點打開，引擎可運轉；", 2.1, col="#333")
    S.text(222, 80.5, "K5 釋放（急停、鑰匙關、遙控失訊或按熄火）＝熄火線接地，引擎熄火。", 2.1, col="#333")
    S.text(222, 85, "斷電即熄火：線斷了也會停。", 2.1, col="#333")
    K.wire([(222, 100), (240, 100)], ORG, 0.4, "+12 V", at=0)
    K.blk(240, 94, 24, 12, "SB0-2", "急停")
    K.blk(272, 94, 28, 12, "K7", "運轉允許")
    K.blk(308, 94, 26, 12, "K5 線圈", "12 V")
    K.wire([(264, 100), (272, 100)], ORG, 0.4); K.wire([(300, 100), (308, 100)], ORG, 0.4)
    K.wire([(334, 100), (352, 100), (352, 84)], BLK, 0.4)
    # 充電線圈
    S.text(222, 124, "C. 引擎充電線圈", 2.8, weight=700)
    K.blk(222, 132, 36, 16, "充電線圈", "交流 12 V 3 A", "#eef4fb")
    K.wire([(258, 140), (274, 140)], "#b58900", 0.5)
    K.blk(274, 132, 34, 16, "整流穩壓器", "14.4 V")
    K.wire([(308, 140), (322, 140)], ORG, 0.5)
    K.blk(322, 134, 22, 12, "F10 10 A")
    K.wire([(344, 140), (372, 140)], ORG, 0.5, "→ BT2 +", at=0)
    S.text(222, 156, "只補充 BT2（啟動用的那一顆）；兩顆電池用外接 24 V 充電器一起充，避免長期不平衡。", 2.1, col="#333")
    # 升降
    S.text(18, 124, "D. 升降推桿（24 V，正反轉）", 2.8, weight=700)
    K.wire([(18, 140), (38, 140)], RED, 0.6, "+24 V（F4 15 A）", at=0)
    k2 = K.blk(38, 132, 30, 16, "K2 升", "單刀雙擲")
    k3 = K.blk(38, 160, 30, 16, "K3 降", "單刀雙擲")
    K.wire([(30, 140), (30, 168), (38, 168)], RED, 0.6)
    K.dot(30, 140, RED)
    K.wire([(68, 140), (96, 140), (96, 148)], RED, 0.6, "A", at=0)
    K.wire([(68, 168), (112, 168), (112, 160)], BLU, 0.6, "B", at=0)
    for i, x in enumerate((104, 150)):
        K.motor(x, 154, 9, f"M{3 + i}", "左推桿" if i == 0 else "右推桿")
    K.wire([(96, 148), (96, 154), (95, 154)], RED, 0.6)
    K.wire([(112, 160), (113, 154)], BLU, 0.6)
    K.wire([(96, 140), (141, 140), (141, 154)], RED, 0.5)
    K.wire([(112, 168), (159, 168), (159, 154)], BLU, 0.5)
    K.wire([(52, 176), (52, 190)], BLK, 0.5)
    K.gnd(52, 190)
    rows = [["升", "K2 吸合：A = +24 V、B = 0 V → 推桿伸出，刀盤上升"], ["降", "K3 吸合：A = 0 V、B = +24 V → 推桿縮回，刀盤下降"], ["同時吸合", "A、B 同為 +24 V，推桿不動也不短路，所以不需要互鎖"], ["到位", "推桿內建上下極限開關，到底自動斷電"]]
    S.table(18, 206, [16, 120], rows, 5.0, 2.2, head=["動作", "說明"])
    add_page(S, "電路圖 3：引擎啟動、熄火與升降", "T-E03", notes=[EL_NOTE, EL_BLOCK])


def e_iec():
    """IEC 慣例展開圖、端子台配線表、接線表、電氣元件表：都由 elec_std.py 的同一份資料產生。"""
    P = elec_std.build()
    if not P.report():
        raise SystemExit("展開圖檢查沒過")
    n = 3
    for S, d in P.pages():
        n += 1
        add_page(S, f"展開圖 {d.no}：{d.title}", f"T-E{n:02d}", notes=[elec_std.NOTE])
    tabs = [("terminal", "端子台配線表", ["註：腳位欄留白，選定設備型號後填入。出電控箱的線與面板元件一律經端子台；同電位的端子可用跨接片並聯，箱內只拉一條線。",
                                           "　　端子依展開圖上的位置由左到右編號。XT1 用 16 mm² 級螺絲端子，XT2 用 2.5 mm² 級，XT3 用 1.5 mm² 級；每排兩端加端板與固定座。"]),
            ("wire", "接線表", ["註：一個電位一個線號，過端子不換號；L+、1L+、2L+、12V、12B、M 是母線名稱，其餘線號的百位數是展開圖的張次。",
                                "　　線材用耐熱 105°C 的車用低壓電線（AVSS 或同等品）：+24 V 紅、0 V 黑、12 V 橙、馬達三相黃／綠／藍、訊號用隔離線。動力線兩端壓接端子並加熱縮套管。"]),
            ("device", "電氣元件表", [EL_NOTE, "　　K2、K3、K6、K7 是 A3 繼電器模組上的四顆繼電器。T1、G1、U2、M5、K4 是引擎上的元件。"])]
    for kind, title, notes in tabs:
        pages = P.table_pages(kind)
        for i, S in enumerate(pages):
            n += 1
            add_page(S, title + (f"（{i + 1}／{len(pages)}）" if len(pages) > 1 else ""), f"T-E{n:02d}", notes=notes)


# ------------------------------------------------------------------ 設計說明
FITS = [("升降軸 ↔ 縱樑孔", 20, "H9", "f8", "間隙配合，軸在孔裡轉動"), ("輪軸 ↔ 履帶側板孔", 20, "H9", "h6", "間隙配合，螺栓與扣環固定"), ("驅動輪內孔 ↔ 馬達軸", 20, "H7", "h6", "滑動配合＋平鍵"),
        ("刀座轂內孔 ↔ 引擎出力軸", 25, "H7", "h7", "滑動配合＋平鍵"), ("升降臂／同步臂／搖臂大孔 ↔ 升降軸", 20, "H8", "f8", "間隙配合，定位後銲接"), ("吊桿、吊耳銷孔 ↔ Ø8 銷", 8, "H9", "f8", "間隙配合，銷可轉動"),
        ("搖臂、推桿座銷孔 ↔ Ø10 銷", 10, "H9", "f8", "間隙配合")]


def notes_page():
    S = Sheet()
    S.text(14, 20, "設計說明", 4.2, weight=700)
    y = 28
    S.text(14, y, "一、這份圖的性質", 3.0, weight=700)
    y += 5
    for t in ["TANK600 的 3D 模型是依 MAX-POWER TANK600 規格書與 6 張產品照片反推的：外形 920×980×420、割草寬度 540、割草高度 30–150、24 V、350 W 無刷馬達、機重 130 kg、遙控 500 m 取自規格書，其餘尺寸由照片比例推定。",
              "原廠沒有公開零件圖。這份圖冊的零件細節（倒角、圓角、階梯直徑、軸承座、扣環槽、鍵槽、配合公差、材質、熱處理、表面處理）與整套電路，是在同樣的外形與安裝位置上依一般機械與電機設計慣例補上的參考設計。",
              "可以拿來估料、詢價、討論做法；真的要開工，要先對照實機量測，並做強度計算與公差分析。採購件的零件圖是外形圖，尺寸以型錄為準。"]:
        y += S.wrap(14, y, "・" + t, 190, 2.5) + 1.2
    y += 3
    S.text(14, y, "二、圖面慣例", 3.0, weight=700)
    y += 5
    for t in ["第三角法；單位 mm；一頁一張。零件圖的座標：X = 最長方向（車削件是軸向），基準 0 在零件的左下後角。",
              "藍色數字是座標尺寸（由基準量到各面與孔心）；黑色引線標註孔、軸徑、圓角（R）、倒角（C）的尺寸、數量與公差等級；右欄「尺寸與公差表」列出上下偏差。",
              "一般公差：切削件 JIS B 0405-m（中級），鈑金與銲接件 JIS B 0405-c（粗級）；配合公差依 JIS B 0401（ISO 286）。未註銳角去毛邊 C0.3。",
              "表面粗糙度未註者 Ra 6.3；配合面、軸承座 Ra 1.6。幾何公差寫在各零件的註記裡。"]:
        y += S.wrap(14, y, "・" + t, 190, 2.5) + 1.2
    y += 3
    S.text(14, y, "三、零件圖與 3D 模型不同的地方", 3.0, weight=700)
    y += 5
    for t in ["履帶側板：下緣在承重輪軸孔附近往下加 15 mm。模型裡軸孔貼著板邊，沒有邊距。",
              "升降臂、同步臂、推桿搖臂：套升降軸的大端加大到 R18。模型畫成等寬 24 的扁鐵，Ø20 孔旁只剩 2 mm。",
              "前惰輪輪轂加大到 Ø56，才放得下 6004 軸承（Ø42）。承重輪、惰輪加上軸承座；輪軸、升降軸加上扣環槽與螺孔。",
              "刀盤外殼加上引擎安裝孔與頂面圓角；電控箱箱體加上面板開孔；上蓋板、縱樑、吊板、吊耳等加上螺栓孔與銷孔。",
              "以上修改沒有回寫到 3D 模型與展示頁（外形與安裝位置不變）。"]:
        y += S.wrap(14, y, "・" + t, 190, 2.5) + 1.2
    S.text(222, 28, "四、配合一覽", 3.0, weight=700)
    rows = []
    for name, d, h, s_, kind in FITS:
        hu, hl = autodim.limits(d, h)
        su, sl = autodim.limits(d, s_)
        rows.append([name, f"Ø{d} {h}/{s_}", autodim.dev(hu, hl), autodim.dev(su, sl), f"{hl - su:.3f} – {hu - sl:.3f}", kind])
    y2 = S.table(222, 32, [50, 20, 22, 26, 24, 44], rows, 5.2, 2.05, head=["位置", "配合", "孔偏差", "軸偏差", "間隙 mm", "性質"])
    S.text(222, y2 + 8, "五、軸承與標準件", 3.0, weight=700)
    rows = [["前惰輪軸承", "6004-2RS（20×42×12）", "4", "軸承座 Ø42 H7"], ["承重輪軸承", "6804-2RS（20×32×7）", "8", "軸承座 Ø32 H7"], ["C 形扣環", "STW-20（軸用）", "12", "槽 Ø19 h11 × 1.3"],
            ["平鍵", "6×6×40（驅動輪）、3/16″ 方鍵×20（刀座轂）", "2＋1", "鍵槽寬 JS9"], ["帶頭銷＋開口銷", "Ø8×25（吊桿）、Ø10×40（推桿）", "8＋4", "孔 H9"], ["魚眼接頭", "M10 正牙、反牙各 1", "2 組", "同步拉桿兩端"],
            ["輪軸螺栓", "M12×25 凸緣螺栓", "8", "70 N·m"], ["吊板螺栓", "M10×70＋自鎖螺帽", "12", "45 N·m"]]
    y3 = S.table(222, y2 + 12, [34, 76, 16, 60], rows, 5.2, 2.2, head=["品項", "規格", "數量", "備註"])
    S.text(222, y3 + 8, "六、圖號", 3.0, weight=700)
    S.wrap(222, y3 + 13, "T-A 總組立與分解、T-B 零件表、T-L 各層組立圖、T-P 零件圖（依零件表順序）、T-E 電路圖與接線表、T-N 設計說明。", 186, 2.5)
    add_page(S, "設計說明", "T-N01")


def part_pages(quick=False):
    for i, it in enumerate([x for k, x in enumerate(ITEMS) if not quick or k < 3 or x["bom"] in INSIDE]):
        sp = dict(it["spec"], qty=f"{it['qty']} 件／每件約 {it['mass']:.2f} kg" + ("（選配）" if it["opt"] else ""), layer=f"{LIDX[it['layer']]}  {LZH[it['layer']]}")
        S, sc = autodim.part_page(it["shape"], sp, it["no"], it["bom"])
        add_page(S, it["bom"], it["dwg"], sc, ["註：參考設計，不是原廠圖面。" + ("採購件：外形圖，尺寸以型錄為準。" if it["buy"] else "尺寸、公差與材質依一般機械設計慣例訂定，開工前請對照實機確認。")])
        print(f"  {it['dwg']} {it['bom']}", flush=True)
        if it["bom"] in INSIDE:                              # 由多個零件組成的採購件：再出一張組成圖（分解圖＋件號圈＋清單）
            mk, mm, st, _ = MODELS.get(it["bom"], ("—", "", "未選定", "—"))
            S, _sc = compo.sheet(INSIDE[it["bom"]](), f"{it['bom']} 組成圖", [["件號", it["no"]], ["廠牌", mk], ["查證", st]], mm, "　".join(f"{k}：{v}" for k, v in it["spec"].get("rows", [])))
            add_page(S, f"{it['bom']} 組成圖", it["dwg"] + "A", "NTS", ["註：" + compo.NOTE_BUY])


def cover():
    S = Sheet()
    S.text(20, 30, "TANK600 履帶式遙控割草機", 8, weight=800)
    S.text(20, 40, "設計圖冊（參考設計）：總組立、分解、零件表、各層組立圖、全部零件圖、電路圖", 4.0)
    rows = [[str(i + 2), p["no"], p["title"], p["scale"]] for i, p in enumerate(PAGES)]
    per = math.ceil(len(rows) / 4)
    for c in range(4):
        S.table(20 + c * 97, 50, [9, 17, 58, 11], rows[c * per:(c + 1) * per], 4.6, 2.05, head=["頁", "圖號", "圖名", "比例"])
    PAGES.insert(0, dict(S=S, title="封面與圖紙目錄", no="T-000", scale="—", notes=(GEN,)))


def main():
    quick = "--quick" in sys.argv
    notes_page()
    if not quick:
        ga()
        exploded()
    bom_pages()
    models_page()
    if not quick:
        for lid, _, _ in T.LAYERS:
            layer_page(lid)
            print(f"  組立圖 {lid}", flush=True)
    part_pages(quick)
    e_power()
    e_drive()
    e_engine()
    e_iec()
    cover()
    d = OUT / "sheets"
    d.mkdir(exist_ok=True)
    for f in d.glob("*.svg"):
        f.unlink()
    for i, p in enumerate(PAGES):
        p["S"].frame(p["title"], p["no"], p["scale"], (i + 1, len(PAGES)), p["notes"])
        (d / f"{i + 1:03d}_{p['no']}.svg").write_text(p["S"].svg(), encoding="utf-8")
    (OUT / "tank600_drawings_index.json").write_text(__import__("json").dumps([[p["no"], p["title"]] for p in PAGES], ensure_ascii=False))
    print(f"已輸出 {len(PAGES)} 張圖到 {d}")


if __name__ == "__main__":
    main()
