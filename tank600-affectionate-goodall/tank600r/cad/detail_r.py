"""TANK600-RD／RE 加工件的零件圖資料：材質、製程、表面處理、配合等級、關鍵尺寸與註記，以及圖面上要補的倒角、圓角。

drawings.py 用這裡的資料加上 ../../tank600/cad/autodim.py（跟 TANK600 原機同一套自動標註）畫出加工件的零件圖：
座標尺寸、孔與軸徑的配合、圓角與倒角的標註、尺寸與公差表。

倒角與圓角只加在零件圖用的形狀上（車削件兩端 C1、雷射切割板件的尖角 R2、銑削塊料的稜邊 C1），3D 組立模型不變。
由多個實體組成的組件（銲接件、含軸承或螺栓的組件）只畫主體，其餘列在註記。
公差與配合是依一般機械設計慣例訂的（JIS B 0405、ISO 286），不是經過公差分析的結果。
"""
import cadquery as cq
from cadquery import Vector as V

O = V(0, 0, 0)
PAINT = "噴砂後粉體烤漆，膜厚 60–80 μm"
ANO = "陽極處理（深灰或黑），膜厚 10–15 μm"
BOX = "染黑（黑色氧化）"


def prep(sh):
    """轉成零件自己的座標：最長方向沿 X，原點在外形的最小角。"""
    b = sh.BoundingBox()
    d = [b.xlen, b.ylen, b.zlen]
    k = d.index(max(d))
    if k == 1:
        sh = sh.rotate(O, V(0, 0, 1), -90)
    elif k == 2:
        sh = sh.rotate(O, V(0, 1, 0), 90)
    b = sh.BoundingBox()
    return sh.translate(V(-b.xmin, -b.ymin, -b.zmin))


def _try(fn, sh):
    try:
        out = fn(sh)
        return out if out.isValid() and len(out.Solids()) == len(sh.Solids()) else sh
    except Exception:  # noqa: BLE001
        return sh


def shaft(sh, c=1.0):
    """車削件：兩端外緣倒角 C。"""
    for sel in (">X", "<X"):
        sh = _try(lambda s: cq.Workplane("XY").add(s).faces(sel).edges().chamfer(c).val(), sh)
    return sh


def plate(sh, r=2.0):
    """板件：平行於板厚方向的尖角倒圓角 R（雷射或水刀切割的外角）。"""
    b = sh.BoundingBox()
    d = [b.xlen, b.ylen, b.zlen]
    ax = "XYZ"[d.index(min(d))]
    for rr in (r, r / 2):
        out = _try(lambda s: cq.Workplane("XY").add(s).edges(f"|{ax}").fillet(rr).val(), sh)
        if out is not sh:
            return out
    return sh


def block(sh, c=1.0):
    """銑削塊料：最長方向的稜邊倒角 C。"""
    return _try(lambda s: cq.Workplane("XY").add(s).edges("|X").chamfer(c).val(), sh)


KIND = {"shaft": shaft, "plate": plate, "block": block, "none": lambda s: s}
HOLE = ("孔位", "全部", "±0.2", "基準角；鑽孔 H13")
# 零件表名稱 -> dict(kind, …autodim 的規格欄…)
SPECS = {
    "縱樑": dict(kind="none", tol="c", mat="STKR400 方形鋼管 40×40×t3", proc="鋸切、鑽孔；與橫樑、吊座全周銲接", finish=PAINT + "（紅）",
               keydims=[("全長 1180", "1", "±1.0", ""), ("孔位", "全部", "±0.3", "相對基準端"), ("直線度", "1", "2.0", "銲接後全長")], notes=["鋸切端面去毛邊 C0.5；孔口去毛邊。", "銲道腳長 3（管壁厚），銲後清渣、校直再塗裝。"]),
    "橫樑": dict(kind="none", tol="c", mat="STKR400 方形鋼管 40×40×t3", proc="鋸切；兩端與縱樑內側全周銲接", finish=PAINT + "（紅）",
               keydims=[("全長 520", "1", "0 / -0.5", "配兩縱樑內側"), ("端面垂直度", "2", "0.3", "對管軸")], notes=["鋸切端面去毛邊 C0.5。"]),
    "履帶架吊座": dict(kind="block", mat="S45C 塊料 80×36×40", proc="銑六面、鑽孔；上面銲於縱樑下方", finish=BOX, keydims=[("孔距", "1", "±0.1", ""), ("底面平面度", "1", "0.05", "履帶架的安裝面")],
                  notes=["附件：M10×90 螺栓 ×2、彈簧墊圈（另購）。", "長邊稜線倒角 C1，其餘銳角去毛邊 C0.3。"]),
    "前保險桿": dict(kind="none", tol="c", mat="STKM11A 圓鋼管 Ø40×t2", proc="鋸切、兩端去毛邊；與支臂銲接", finish=PAINT + "（黃）", keydims=[("全長 600", "1", "±1.0", "")], notes=["附件：橡膠端塞 ×2（另購）。"]),
    "履帶架內側板": dict(kind="plate", mat="A6061-T6 鋁板 t8", proc="雷射或水刀切割、軸孔鉸孔、去毛邊", finish=ANO, fits={("h", 20): "H9"}, ra="軸孔 Ra 3.2，其餘 Ra 6.3",
                   keydims=[("孔位", "全部", "±0.1", "相對基準角"), ("平面度", "1", "0.5", "全面"), ("板厚 8", "1", "±0.2", "材料公差")], notes=["Ø20 H9 配承重輪軸；長圓孔配惰輪張緊。", "左右各 1 片，孔位相同（不分左右件）。"]),
    "履帶架外側板": dict(kind="plate", mat="A6061-T6 鋁板 t5", proc="雷射或水刀切割、軸孔鉸孔、去毛邊", finish=ANO, fits={("h", 20): "H9"}, ra="軸孔 Ra 3.2，其餘 Ra 6.3",
                   keydims=[("孔位", "全部", "±0.1", "與內側板配對檢查"), ("平面度", "1", "0.5", "全面")], notes=["孔位與內側板同一組座標，兩片疊在一起檢查同心。"]),
    "承重輪": dict(kind="shaft", mat="輪轂 A6061-T6；胎面 PU Shore 90A", proc="輪轂車削後澆注 PU，再車外圓", finish="輪轂陽極處理", fits={("h", 42): "H7"}, ra="軸承座 Ra 1.6",
                keydims=[("外徑 Ø120", "1", "±0.3", "PU 胎面"), ("兩軸承座同軸度", "1", "Ø0.05", "")], notes=["Ø42 H7 兩端各裝一顆 6004-2RS 軸承（另購）。圖上只畫輪體。"]),
    "承重輪軸": dict(kind="shaft", mat="S45C 研磨圓棒 Ø20", proc="車削、兩端車牙 M12", heat="調質 HRC 22–28", finish=BOX, fits={("s", 20): "h6"}, ra="Ø20 外圓 Ra 1.6",
                 keydims=[("全長 154", "1", "±0.2", ""), ("螺紋 M12×1.75", "2", "6g", "兩端")], notes=["Ø20 h6 配 6004 軸承內環與側板 Ø20 H9 孔。兩端倒角 C1。"]),
    "前惰輪": dict(kind="shaft", mat="A6061-T6 圓棒", proc="車削", finish=ANO, fits={("h", 52): "H7"}, ra="軸承座 Ra 1.6，胎面 Ra 3.2",
                keydims=[("外徑 Ø160", "1", "±0.2", ""), ("兩軸承座同軸度", "1", "Ø0.05", "")], notes=["Ø52 H7 兩端各裝一顆 6205-2RS 軸承（另購）。外緣倒角 C1。"]),
    "惰輪軸與張緊器": dict(kind="shaft", mat="S45C 研磨圓棒 Ø25", proc="車削、銑扁、鑽孔攻牙", heat="調質 HRC 22–28", finish=BOX, fits={("s", 25): "h6"}, ra="Ø25 外圓 Ra 1.6",
                    notes=["圖上只畫惰輪軸。附件：M12×132 張緊螺桿、螺帽與墊圈（另購），行程 ±22。"]),
    "驅動鏈輪": dict(kind="none", mat="S45C 圓棒或鍛件", proc="車削、銑齒、拉鍵槽", heat="齒部高週波淬火 HRC 40–45", finish=BOX, fits={("h", 30): "H7"}, ra="軸孔 Ra 1.6，齒面 Ra 3.2",
                 keydims=[("鍵槽寬 8", "1", "JS9", "孔對邊 33.3 +0.2/0"), ("齒距", "12", "±0.1", "節圓 Ø190"), ("齒部對軸孔偏擺", "1", "0.1", "")], notes=["12 齒，齒寬 26；齒形依選定的履帶驅動孔配作。"]),
    "刀盤外殼": dict(kind="none", tol="c", mat="SPCC 冷軋鋼板 t3", proc="沖壓引伸或四片折彎拼銲後打磨；頂面雷射切孔", finish=PAINT + "（紅）", keydims=[("頂面平面度", "1", "1.0", "引擎安裝面"), ("引擎安裝孔", "4", "±0.2", "節圓 Ø203，45°")],
                 notes=["圖上只畫殼體；4 片吊耳（SS400 t6）銲在頂面，位置見組立圖。", "銲道不得穿孔；折彎內 R3。"]),
    "刀座與甩刀": dict(kind="plate", mat="65Mn 彈簧鋼板 t6", proc="雷射切割、鑽孔、熱處理後校平", heat="淬火回火 HRC 40–45", finish=BOX, fits={("h", 22.2): "H11"}, keydims=[("兩端銷孔距", "1", "±0.2", ""), ("平面度", "1", "0.5", "熱處理後"), ("動平衡", "1", "G16", "含甩刀")],
                  notes=["圖上只畫一字刀座。附件：甩刀 ×2、銷螺栓與自鎖螺帽、刀座轂（孔 Ø22.2 H7、鍵槽 4.76）。"]),
    "升降擺臂": dict(kind="plate", mat="SS400 鋼板 t6", proc="雷射切割、鉸孔", finish=BOX, fits={("h", 16): "H8", ("h", 10): "H9"}, ra="孔 Ra 3.2", keydims=[("兩孔中心距", "1", "±0.1", "")], notes=["Ø16 H8 套在支點銷上，Ø10 H9 接吊桿的銷。"]),
    "擺臂支點銷": dict(kind="shaft", mat="S45C 研磨圓棒 Ø16", proc="車削、兩端車扣環槽", finish=BOX, fits={("s", 16): "f8"}, ra="Ø16 外圓 Ra 1.6", notes=["Ø16 f8 配擺臂 Ø16 H8 孔，穿過縱樑；兩端倒角 C1。"]),
    "吊桿": dict(kind="plate", mat="SS400 鋼板 t5", proc="雷射切割、鉸孔", finish="電鍍鋅", fits={("h", 10): "H9"}, keydims=[("兩孔中心距 50", "1", "±0.1", "")], notes=["附件：Ø10 帶頭銷 ×2、開口銷（另購）。"]),
    "同步拉桿": dict(kind="shaft", mat="SS400 圓棒 Ø10", proc="鋸切、兩端車牙 M10", finish="電鍍黃鋅", keydims=[("螺紋 M10×1.5", "2", "6g", "一端正牙、一端反牙")], notes=["兩端各鎖一顆魚眼接頭（另購），調到前後擺臂同角度後鎖緊背帽。"]),
    "推桿搖臂": dict(kind="plate", mat="SS400 鋼板 t6", proc="雷射切割、鉸孔", finish=BOX, fits={("h", 16): "H8", ("h", 10): "H9"}, keydims=[("兩孔中心距 75", "1", "±0.1", "")], notes=["大孔套在支點銷上，小孔接電動推桿的桿端銷。"]),
    "推桿座": dict(kind="none", mat="SS400 鋼板 t9（折 U 形）或塊料銑製", proc="銑槽、鉸孔；底面銲於縱樑外側", finish=PAINT, fits={("h", 10): "H9"}, keydims=[("槽寬", "1", "+0.3 / +0.1", "配推桿尾端"), ("銷孔同軸度", "1", "Ø0.1", "兩耳")], notes=["Ø10 H9 兩耳同軸，接電動推桿尾端的銷。"]),
    "感測平台": dict(kind="plate", tol="c", mat="A5052 鋁板 t4", proc="雷射切割、去毛邊", finish=ANO, keydims=[HOLE, ("平面度", "1", "1.0", "全面")], notes=["圖上只畫平台板。附件：鋁方管 25×25×t2.5 立柱 ×4（鋸切，高 182，兩端攻 M6）。"]),
    "光達立桿": dict(kind="shaft", mat="A6061 管 Ø40×t3＋上下法蘭", proc="車削法蘭後與管氬銲，再精車兩端面", finish=ANO, keydims=[("全高 210", "1", "±0.3", ""), ("兩端面平行度", "1", "0.2", "光達的水平基準")], notes=["上法蘭的孔位依光達底孔配鑽；兩端面一次裝夾車出。"]),
    "電池托盤": dict(kind="none", tol="c", mat="SPCC 冷軋鋼板 t2.5", proc="雷射切割、折彎（內 R2.5）、點銲", finish=PAINT, keydims=[HOLE, ("內寬", "1", "+1.0 / 0", "配電池外形")], notes=["圖上只畫托盤本體；吊掛於前、中橫樑。折彎線內 R2.5。"]),
    "充電器層板": dict(kind="none", tol="c", mat="A5052 鋁板 t3", proc="雷射切割；四角鉚接或鎖支柱", finish="素材或陽極處理", keydims=[HOLE], notes=["支柱 ×4（Ø10 鋁柱，高 40）與層板一體畫出。"]),
}


def build(c):
    """由 catalog 的一筆加工件回傳 (零件圖用的形狀, 規格)；不在 SPECS 裡的回傳 None。"""
    sp = SPECS.get(c["bom"])
    if not sp:
        return None
    solids = [s for sh, _ in c["pieces"] for s in sh.Solids()]
    main = prep(max(solids, key=lambda s: s.Volume()))
    spec = {k: v for k, v in sp.items() if k != "kind"}
    return KIND[sp["kind"]](main), spec
