"""電路圖、油路圖、引擎設計圖（外形、縱剖面、橫剖面）。由 drawings.py 呼叫 pages()。"""
import math

import chassis as C
import engine as G
import machine as M
from draw import VIEWS, bounds, hlr, proj
from geo import box, compound
from sheet import Sheet, fmt

RED, BLK, ORG, BLU, PUR, YEL, GRY, GRN, V24, V12 = "#c4101a", "#111", "#e8780a", "#1557c0", "#7a2ea0", "#b58900", "#666", "#1a8a4a", "#a0522d", "#c9971a"


class Sch:
    """接線圖小工具：方塊、接線、節點。"""

    def __init__(self, S):
        self.S = S

    def blk(self, x, y, w, h, title, sub="", fill="#fff", tag=""):
        self.S.rect(x, y, w, h, 0.3, fill, rx=1)
        self.S.text(x + w / 2, y + (h / 2 + 1 if not sub else 4.2), title, 2.5, "middle", 700)
        for i, ln in enumerate(sub.split("\n") if sub else []):
            self.S.text(x + w / 2, y + 8.2 + 3.4 * i, ln, 2.2, "middle", col="#333")
        if tag:
            self.S.text(x + 1, y - 0.8, tag, 2.1, weight=700, col="#1557c0")
        return dict(x=x, y=y, w=w, h=h, l=x, r=x + w, t=y, b=y + h, cx=x + w / 2, cy=y + h / 2)

    def motor(self, cx, cy, r, label, sub):
        self.S.circle(cx, cy, r, 0.3, "#fff")
        self.S.text(cx, cy + 1, label, 2.8, "middle", 700)
        self.S.text(cx, cy + r + 3.4, sub, 2.0, "middle", col="#333")

    def wire(self, pts, col=BLK, w=0.5, label="", dash=None, at=0, dy=-1.0, anchor="middle"):
        self.S.poly(pts, w, col, dash=dash)
        if label:
            (x1, y1), (x2, y2) = pts[at], pts[at + 1]
            self.S.text((x1 + x2) / 2, (y1 + y2) / 2 + dy, label, 2.1, anchor, col=col)

    def gnd(self, x, y):
        """接地符號：表示接到共地匯流排。"""
        self.S.line(x, y, x, y + 3, 0.4)
        for k, w in enumerate((2.4, 1.5, 0.6)):
            self.S.line(x - w, y + 3 + 1.1 * k, x + w, y + 3 + 1.1 * k, 0.4)

    def dot(self, x, y, col=BLK):
        self.S.circle(x, y, 0.7, 0, col)


# ------------------------------------------------------------------ 電路圖
def circuit(v):
    S = Sheet()
    K = Sch(S)
    S.text(14, 19, f"電路圖  {M.NAMES[v]}（48 V 動力 + 24 V 控制 + 12 V 電控）", 3.4, weight=700)
    BUS, R24, R12, GND = 44, 142, 148, 246
    # --- 主電源鏈
    bat = K.blk(16, 62, 40, 46, "BT1 主電池", "磷酸鐵鋰 16S\n51.2 V 100 Ah\n5.1 kWh，BMS 100 A" if v == "E" else "磷酸鐵鋰 16S\n51.2 V 20 Ah\n1.0 kWh，BMS 60 A", "#eef4fb")
    f1 = K.blk(66, 38, 30, 12, "F0  ANL 100 A")
    k1 = K.blk(108, 36, 34, 16, "K1 主接觸器", "線圈 24 V")
    pre = K.blk(108, 22, 34, 9, "R1 100 Ω + K0 預充電")
    K.wire([(36, 62), (36, BUS), (66, BUS)], RED, 0.9, "8 AWG 紅", at=1)
    K.wire([(96, BUS), (108, BUS)], RED, 0.9)
    K.wire([(102, BUS), (102, 26.5), (108, 26.5)], RED, 0.4)
    K.wire([(142, 26.5), (148, 26.5), (148, BUS)], RED, 0.4)
    K.dot(102, BUS, RED)
    K.dot(148, BUS, RED)
    K.wire([(142, BUS), (404, BUS)], RED, 1.0)
    S.text(404, BUS - 1.5, "48 V 匯流排（接觸器後）", 2.2, "end", 700, col=RED)
    K.wire([(36, 108), (36, GND), (404, GND)], BLK, 1.0)
    S.text(404, GND - 1.5, "48 V 負極／共地", 2.2, "end", 700)
    S.text(38, 116, "8 AWG 黑", 1.9)
    # --- 行走驅動
    for i, (x, nm, tag) in enumerate(((152, "左行走驅動器", "U1"), (198, "右行走驅動器", "U2"))):
        d = K.blk(x, 62, 36, 28, nm, "48 V 30 A\nCAN、STO", "#fff7ec", tag)
        K.wire([(x + 8, BUS), (x + 8, 62)], RED, 0.6, "12 AWG", dy=0, anchor="start")
        K.dot(x + 8, BUS, RED)
        K.gnd(x + 4, 90)
        K.motor(x + 22, 116, 9, f"M{i + 1}", "無刷 1 kW + 編碼器 + 煞車")
        for k in (-3, 0, 3):
            K.wire([(x + 22 + k, 90), (x + 22 + k, 107.3)], ORG, 0.5)
        S.text(x + 27, 100, "U V W 14 AWG", 1.8, col=ORG)
        K.wire([(x + 33, 90), (x + 33, 112), (x + 31, 112)], GRY, 0.35, dash="1.2 0.8")
    # --- 款式差異
    if v == "E":
        bc = K.blk(246, 62, 40, 28, "刀盤馬達控制器", "48 V 60 A\nCAN、STO", "#fff7ec", "U3")
        K.wire([(256, BUS), (256, 62)], RED, 0.8, "8 AWG、F7 60 A", dy=0, anchor="start")
        K.dot(256, BUS, RED)
        K.gnd(250, 90)
        K.motor(270, 116, 9, "M3", "刀盤無刷 1.5 kW")
        for k in (-3, 0, 3):
            K.wire([(270 + k, 90), (270 + k, 107.3)], ORG, 0.6)
        S.text(275, 100, "10 AWG 耐撓曲", 1.8, col=ORG)
        ch = K.blk(16, 24, 40, 12, "X1 充電座", "58.4 V 20 A")
        K.wire([(26, 36), (26, 62)], RED, 0.7, "經 BMS 充電口", dy=0, anchor="start")
    else:
        S.rect(240, 56, 92, 80, 0.2, "none", "#888", 2)
        S.text(242, 60, "引擎電系（12 V）", 2.2, col="#555", weight=700)
        chg = K.blk(244, 64, 40, 20, "升壓充電器", "12 V → 58.4 V 3 A", "#fff7ec", "U3")
        K.wire([(254, 33), (254, 64)], RED, 0.6, "12 AWG 充電（經 FB-3）", dy=6, anchor="start")
        K.dot(254, 33, RED)
        b12 = K.blk(292, 64, 36, 20, "BT2 啟動電池", "12 V 9 Ah AGM", "#eef4fb")
        reg = K.blk(244, 92, 40, 14, "整流調壓器", "12 V 15 A")
        K.motor(262, 121, 6, "G", "飛輪發電線圈")
        K.wire([(262, 106), (262, 115)], YEL, 0.5, "14 AWG 黃", dy=0, anchor="start")
        K.wire([(284, 99), (300, 99), (300, 84)], V12, 0.6)
        K.wire([(284, 74), (292, 74)], V12, 0.6)
        st = K.blk(292, 92, 36, 14, "啟動馬達 + 電磁開關", "12 V 0.8 kW")
        K.wire([(322, 84), (322, 92)], RED, 0.9, "6 AWG", dy=0, anchor="start")
        y1 = K.blk(292, 114, 36, 12, "Y1 斷油電磁閥", "通電運轉")
        K.gnd(322, 126)
        S.text(300, 132.5, "引擎搭鐵 6 AWG", 1.9, "end")
    # --- 配電
    fb = K.blk(344, 60, 58, 22, "FB 保險絲盒", "F1 10 A → 24 V、F4 5 A → 12 V\nF6 1 A → 電量錶" + ("\nF3 20 A ← 升壓充電器；F2、F5 備用" if v == "D" else "\nF2、F3、F5 備用"))
    K.wire([(102, 33), (350, 33), (350, 60)], RED, 0.6, "14 AWG（接在 K1 之前）", at=0, dy=-1.0)       # 先有控制電源，安全繼電器才能吸合 K1
    K.dot(102, 33, RED)
    d24 = K.blk(344, 90, 26, 18, "DC-DC", "48→24 V\n300 W", "#f3f9f0", "PS1")
    d12 = K.blk(376, 90, 26, 18, "DC-DC", "48→12 V\n150 W", "#f3f9f0", "PS2")
    K.wire([(357, 82), (357, 90)], RED, 0.5)
    K.wire([(389, 82), (389, 90)], RED, 0.5)
    K.wire([(357, 108), (357, R24), (14, R24)], V24, 0.7)
    K.wire([(389, 108), (389, R12), (14, R12)], V12, 0.7)
    S.text(16, R24 - 1.2, "24 V", 2.2, weight=700, col=V24)
    S.text(30, R12 + 3.4, "12 V", 2.2, weight=700, col=V12)
    for x in (366, 398):
        K.gnd(x, 108)

    def drop(x, y, rail, col):                     # 由電源軌往下接到元件頂端
        K.wire([(x, rail), (x, y)], col, 0.5)
        K.dot(x, rail, col)

    # --- 安全迴路
    ks = K.blk(16, 160, 36, 24, "KS 安全繼電器", "雙通道\n輸出：STO、K1", "#fff9e0")
    drop(22, 160, R24, V24)
    es = K.blk(16, 196, 36, 14, "S1 急停開關", "2 常閉 + 復歸")
    rs = K.blk(16, 216, 36, 12, "遙控急停", "接收機 CH8")
    K.wire([(30, 184), (30, 196)], YEL, 0.5)
    K.wire([(40, 184), (40, 190), (56, 190), (56, 222), (52, 222)], YEL, 0.5, dash="1.5 0.8")
    sto = (148, 194) + ((242,) if v == "E" else ())           # 各驅動器左側的 STO 輸入
    K.wire([(46, 160), (46, 154), (sto[-1], 154)], YEL, 0.5, "STO（雙通道，黃）", at=1)
    for x in sto:
        K.wire([(x, 154), (x, 76), (x + 4, 76)], YEL, 0.5)
    K.wire([(36, 160), (36, 156), (104, 156), (104, 48), (108, 48)], YEL, 0.5, "K1 線圈", at=2, dy=0, anchor="start")
    # --- 推桿
    rl = K.blk(60, 160, 36, 24, "K2–K4 推桿繼電器", "K2、K3 換向\nK4 電源")
    drop(66, 160, R24, V24)
    for i, x in enumerate((60, 80)):
        K.blk(x, 198, 16, 12, f"A{i + 1}", "推桿")
        K.wire([(x + 8, 184), (x + 8, 198)], V24, 0.5)
    S.text(78, 215, "24 V 電動推桿 ×2（刀盤升降）", 2.0, "middle", col="#333")
    # --- 主控與感測
    jet = K.blk(104, 160, 48, 40, "U0 Jetson Orin Nano", "主控電腦 8 GB\n定位／建圖／避障\n路徑追蹤", "#eef7ee")
    drop(110, 160, R12, V12)
    can = K.blk(160, 160, 30, 13, "USB-CAN", "1 Mbps")
    imu = K.blk(160, 180, 30, 13, "IMU", "9 軸 400 Hz")
    K.wire([(152, 166), (160, 166)], GRN, 0.5, "USB")
    K.wire([(152, 186), (160, 186)], GRN, 0.5, "USB")
    K.wire([(190, 166), (236, 166), (236, 134), (192, 134)], PUR, 0.6, "CAN 匯流排（紫，雙絞，兩端 120 Ω）", at=2, dy=-1.2)
    for x in (192, 238):
        K.wire([(x, 134), (x, 84), (x - 4, 84)], PUR, 0.6)
    K.wire([(236, 134), (238, 134)], PUR, 0.6)
    if v == "E":
        K.wire([(238, 134), (290, 134), (290, 84), (286, 84)], PUR, 0.6)
    K.wire([(192, 134), (60, 134), (60, 100), (56, 100)], PUR, 0.6, "BMS", at=2, dy=0, anchor="start")
    rt = K.blk(198, 174, 34, 16, "無線模組", "2.4／5 GHz", "#eef4fb")
    drop(204, 174, R12, V12)
    K.wire([(152, 196), (156, 196), (156, 204), (215, 204), (215, 190)], BLU, 0.5, "乙太網路（藍）", at=2, dy=3)
    for k in (222, 228):
        K.wire([(k, 174), (k, 168)], GRY, 0.4)
        S.poly([(k - 2, 164), (k, 168), (k + 2, 164)], 0.3, GRY)
    lb = K.blk(244, 174, 34, 16, "光達介面盒", "乙太網路 + 12 V")
    drop(250, 174, R12, V12)
    K.wire([(232, 186), (244, 186)], BLU, 0.5)
    K.blk(244, 198, 34, 13, "VLP-16 光達", "16 線 360°", "#f4f0fa")
    K.wire([(261, 190), (261, 198)], BLK, 0.6)
    K.blk(288, 160, 34, 13, "ZED 2 相機", "USB 3.0", "#f4f0fa")
    K.wire([(152, 172), (156, 172), (156, 208), (283, 208), (283, 166), (288, 166)], GRN, 0.5, "USB 3.0", at=2, dy=3)
    K.blk(288, 180, 34, 13, "遙控接收機", "2.4 GHz 10 CH")
    K.wire([(152, 178), (154, 178), (154, 212), (305, 212), (305, 193)], GRN, 0.5, "SBUS", at=2, dy=3)
    for i, (nm, sub) in enumerate((("H1 警示燈", "12 V 琥珀"), ("E1 LED 燈條", "12 V 18 W"))):
        b = K.blk(330, 160 + 22 * i, 30, 13, nm, sub)
        drop(336 + 12 * i, 160 + 22 * i, R12, V12)
    pn = K.blk(368, 160, 36, 38, "後面板", "S0 鑰匙開關\nS2 啟動鈕\nP1 電量錶", "#f7f7f7")
    drop(374, 160, R24, V24)
    for x, y in ((34, 228), (92, 184), (128, 200), (226, 190), (272, 211), (355, 173), (355, 195), (386, 198)):   # 各元件接共地
        K.gnd(x, y)
    # --- 圖例
    lg = [(RED, "48 V 正極"), (BLK, "負極／共地"), (ORG, "馬達三相"), (V24, "24 V"), (V12, "12 V"), (PUR, "CAN"), (BLU, "乙太網路"), (GRN, "USB／SBUS"), (YEL, "安全迴路")]
    for i, (c, t) in enumerate(lg):
        x, y = 16 + 44 * (i % 5), 254 + 5 * (i // 5)
        S.line(x, y, x + 8, y, 0.9, col=c)
        S.text(x + 9.5, y + 0.9, t, 2.1)
    K.gnd(196, 256)
    S.text(200, 260, "接共地匯流排", 2.1)
    notes = ["註：1. 急停或遙控急停動作 → 安全繼電器同時切斷驅動器 STO 與主接觸器 K1 線圈；復歸需按面板復歸鈕。上電時先經 R1 預充電再吸合 K1。",
             "　　2. 線徑與保險絲為依額定電流的初選值，須依實際線長與環境溫度複核。" + ("刀盤馬達線需留升降行程 120 mm 的活動彎。" if v == "E" else "引擎啟動與熄火由 Jetson 經繼電器控制啟動馬達電磁開關、化油器斷油電磁閥 Y1 與點火熄火線。"),
             "　　3. 本圖是方塊層級的總覽。保險絲盒 FB 接在 K1 之前（電池側），鑰匙開關 S0 接電池 BMS 的開關埠；接線以展開圖與端子台配線表為準。"]
    return S, notes


# ------------------------------------------------------------------ 油路圖（汽油款）
def fuel():
    S = Sheet()
    K = Sch(S)
    S.text(14, 19, "油路圖  汽油款 TANK600-RD：燃油系統與潤滑系統", 3.4, weight=700)
    S.text(14, 30, "A. 燃油與進氣系統（重力供油、化油器）", 3.0, weight=700)

    def flow(pts, col, w, label="", at=0, dy=-1.4, dash=None):
        K.wire(pts, col, w, label, dash, at, dy)
        (x1, y1), (x2, y2) = pts[-2], pts[-1]
        S.arrow(x2, y2, math.degrees(math.atan2(y2 - y1, x2 - x1)), col, 4.2, 1.5)

    vol = G.fuel_tank()[1]
    K.blk(20, 40, 70, 34, "油箱 T1", f"容積約 {vol:.0f} L（鋼板）\n油箱蓋含通氣閥\n位置高於化油器 → 重力供油", "#fff8e6")
    S.rect(22, 62, 66, 10, 0, "#f3d98a", "none")
    S.text(55, 69, "92 無鉛汽油", 2.2, "middle", col="#7a5a00")
    K.blk(112, 48, 26, 16, "V1 油箱開關", "手動球閥")
    K.blk(160, 44, 34, 24, "F1 燃油濾清器", "透明沉澱杯\n濾芯 10 μm")
    K.blk(220, 40, 46, 34, "C1 化油器", "浮筒室維持油面\n喉管 Ø22，節氣門由調速器控制\nY1 斷油電磁閥（12 V）", "#eef4fb")
    K.blk(300, 44, 36, 24, "進氣彎管", "混合氣\n橡膠管 Ø32", "#eef4fb")
    K.blk(360, 40, 44, 34, "燃燒室", f"缸徑 Ø{G.BORE:.0f}，壓縮比 {G.CR:.1f}\n浴盆形燃燒室\n火星塞點火（TCI）", "#fdeeee")
    K.blk(224, 80, 38, 9, "A1 空氣濾清器", "")
    flow([(90, 56), (112, 56)], YEL, 1.0, "Ø9×Ø5 橡膠管")
    flow([(138, 56), (160, 56)], YEL, 1.0)
    flow([(194, 56), (220, 56)], YEL, 1.0, "低壓 ≈ 1.5 kPa")
    flow([(266, 56), (300, 56)], RED, 1.3, "混合氣")
    flow([(336, 56), (360, 56)], RED, 1.3, "進氣門")
    flow([(243, 80), (243, 74)], GRN, 0.9)
    rows = [["供油管", "耐汽油橡膠管 Ø9×Ø5", "油箱開關 → 濾清器 → 化油器", "≈ 1.5 kPa（油位差 0.2 m）"], ["進氣", "橡膠彎管 Ø32", "空氣濾清器 → 化油器 → 汽缸頭進氣口", "自然進氣"],
            ["排氣", "鋼管 Ø28", "汽缸頭排氣口 → 消音器 → 尾管", "—"], ["點火", "高壓線 Ø7", "點火線圈（飛輪旁）→ 火星塞帽 → 火星塞", "約 15–20 kV"],
            ["熄火", "18 AWG 控制線", "點火線圈熄火端 → 端子台（搭鐵即熄火）", "—"]]
    S.table(20, 94, [26, 50, 70, 60], rows, 5.2, 2.4, head=["管路", "規格", "起訖", "壓力／電壓"])
    cons = G.P_KW * 0.6 * 370 / 1000 / 0.74
    S.wrap(236, 98, f"油耗估算：標稱 {G.P_KW} kW、割草負載率 60%、油耗率 370 g/kWh（汽油密度 0.74 kg/L）→ 約 {cons:.2f} L/h；油箱 {vol:.1f} L 可運轉約 {vol / cons:.1f} 小時。"
           "汽油引擎沒有回油管。熄火時同時做兩件事：Y1 斷電切斷主油嘴的供油、點火線圈的熄火端搭鐵。排氣：排氣門 → 消音器 → 尾管（朝車體右後方）。", 166, 2.5, col="#333")
    S.text(14, 140, "B. 潤滑系統（機油，飛濺潤滑）", 3.0, weight=700)
    K.blk(20, 196, 76, 26, "油底殼", "機油 SAE 10W-30，0.5 L\n（曲軸箱底部）", "#f3e9d2")
    K.blk(26, 166, 30, 16, "攪油齒輪", "凸輪齒輪帶動\n把機油甩成油霧")
    K.blk(92, 144, 40, 14, "上、下主軸承", "飛濺＋油霧")
    K.blk(152, 144, 44, 14, "曲柄銷／連桿大端", "飛濺")
    K.blk(216, 144, 52, 14, "缸壁、活塞銷、凸輪", "飛濺")
    K.blk(288, 144, 46, 14, "搖臂室", "油霧經推桿護管")
    flow([(41, 196), (41, 182)], ORG, 0.9)
    flow([(41, 166), (41, 151), (92, 151)], ORG, 0.8, "飛濺、油霧（無機油泵）", at=1, dash="2 1")
    flow([(132, 151), (152, 151)], ORG, 0.7, dash="2 1")
    flow([(196, 151), (216, 151)], ORG, 0.7, dash="2 1")
    flow([(268, 151), (288, 151)], ORG, 0.7, dash="2 1")
    flow([(311, 158), (311, 209), (96, 209)], GRN, 0.7, "重力回油（推桿護管、缸壁）", at=1)
    flow([(174, 158), (174, 204), (96, 204)], GRN, 0.7)
    flow([(112, 158), (112, 199), (96, 199)], GRN, 0.7)
    S.wrap(200, 219, "傾斜限制：飛濺潤滑靠攪油齒輪浸在油面下，車體傾斜時油面會離開攪油齒輪。一般小型直立軸汽油引擎的允許傾角約為連續 15–20°、瞬間 30°（本設計取 30° 當判定值，實際以原廠手冊為準）。"
           "沙崙賽道的樓梯為 35°，模擬中車體俯仰達 38°，已超過，因此汽油款在第 1、3 關列為「有風險」。對策：縮短通過時間、加擋油板，或改用可大傾角的機型。", 204, 2.5, col="#333")
    lg = [(YEL, "低壓燃油"), (RED, "混合氣"), (GRN, "進氣／回油"), (ORG, "機油飛濺")]
    for i, (c, t) in enumerate(lg):
        S.line(20 + 44 * i, 236, 30 + 44 * i, 236, 1.0, col=c)
        S.text(32 + 44 * i, 237, t, 2.3)
    return S, ["註：電動款沒有燃油與機油系統。管徑、壓力與油量是依 5–6 kW 級單缸汽油引擎的常見數值訂的，實際以選定引擎（LONCIN LC1P75F）的規格為準。"]


# ------------------------------------------------------------------ 引擎設計圖
def engine_parts():
    """(名稱, 形狀, 材質)：外觀主要件 + 內部件。"""
    names = ["曲軸箱", "汽缸體", "汽缸頭", "搖臂室蓋", None, "汽缸螺栓", "推桿護管", "導風罩", "手拉啟動器", None, None]
    ext = [(n, s, m) for n, (s, m) in zip(names, G.long_block()) if n]
    ext += [("油箱", G.fuel_tank()[0][0][0], "cream")]
    return ext + G.internals()


def engine_outline(num):
    """引擎外形三視圖（1 : 5）＋等角圖。等角圖上每個組件一個件號圈，右邊列清單。"""
    S = Sheet()
    groups = [("汽油引擎本體 LC1P75F", G.long_block() + G.oil_parts()), ("汽油油箱 3 L", G.fuel_tank()[0]), ("空氣濾清器", G.air_cleaner()), ("消音器", G.muffler()), ("化油器與點火系統", G.carb_ignition()),
              ("啟動馬達", G.starter()), ("燃油濾清器", G.fuel_filter()), ("整流調壓器", G.regulator()), ("燃油管", G.hoses())]
    comp = compound(*[s for _, ps in groups for s, _ in ps])
    bb = comp.BoundingBox()
    s = 0.2                                            # 原本 0.25（1 : 4），俯視圖會超出圖框上緣
    x0, yb = 40, 226
    fx = lambda x: x0 + (x - bb.xmin) * s
    fz = lambda z: yb - (z - bb.zmin) * s
    yt_b = yb - bb.zlen * s - 26
    fy = lambda y: yt_b - (y - bb.ymin) * s
    xr = x0 + bb.xlen * s + 30
    S.view(hlr(comp, *VIEWS["side"])[0], fx, fz)
    S.view(hlr(comp, *VIEWS["top"])[0], fx, fy)
    S.view(hlr(comp, *VIEWS["front"])[0], lambda y: xr + (y - bb.ymin) * s, fz)
    S.dim_h(fx(bb.xmin), fx(bb.xmax), yb, yb + 9, fmt(bb.xlen))
    S.dim_v(fz(bb.zmax), yb, x0, x0 - 10, fmt(bb.zlen))
    S.dim_v(fy(bb.ymax), yt_b, x0, x0 - 10, fmt(bb.ylen))
    S.dim_h(xr, xr + bb.ylen * s, yb, yb + 9, fmt(bb.ylen))
    bc = G.MOUNT_BC / 2 * math.sqrt(0.5)
    S.dim_h(fx(-bc), fx(bc), fy(bb.ymax), fy(bb.ymax) - 7, f"{fmt(2 * bc)}（安裝孔距，節圓 Ø{G.MOUNT_BC:.0f}）")
    S.dim_h(fx(0), fx(G.X_HEAD), fz(G.ZC), fz(bb.zmax) - 5, f"{fmt(G.X_HEAD)}（曲軸中心至汽缸頭端面）")
    S.dim_v(fz(G.ZC), yb, fx(bb.xmax), fx(bb.xmax) + 8, f"{fmt(G.ZC)}（汽缸中心高）")
    S.line(fx(0), fz(bb.zmax) - 3, fx(0), yb + 3, 0.15, "6 1 1 1", "#c4101a")
    S.line(fx(-20), fz(G.ZC), fx(bb.xmax) + 3, fz(G.ZC), 0.15, "6 1 1 1", "#c4101a")
    S.circle(fx(0), fy(0), 3, 0.2, "none", "#c4101a")
    for (tx, ty, t) in ((x0 + bb.xlen * s / 2, yb + 16, "側視（汽缸朝右）"), (x0 + bb.xlen * s / 2, yt_b - bb.ylen * s - 12, "俯視"), (xr + bb.ylen * s / 2, yb + 16, "前視（由汽缸頭側看）")):
        S.text(tx, ty, t, 2.6, "middle", 600)
    # 等角圖＋件號圈
    N, X = VIEWS["iso"]
    iso = hlr(comp, N, X)[0]
    b = bounds(iso)
    bx0, by0, bx1, by1 = 186, 24, 280, 122
    si = min((bx1 - bx0) / (b[2] - b[0]), (by1 - by0) / (b[3] - b[1]))
    gx = lambda x: (bx0 + bx1) / 2 + (x - (b[0] + b[2]) / 2) * si
    gy = lambda y: (by0 + by1) / 2 - (y - (b[1] + b[3]) / 2) * si
    S.view(iso, gx, gy, 0.14)
    pts, rows = [], []
    for name, ps in groups:
        c = compound(*[sh for sh, _ in ps]).Center()
        px, py = proj((c.x, c.y, c.z), N, X)
        k = num[name].split("-")[1]
        pts.append((gx(px), gy(py), k))
        rows.append([k, num[name], name, f"R-P{num[name]}"])
    S.balloons(pts, (bx0, by0 + 4, bx1, by1 - 4), 3.2, pitch=9.0, out=6.0)
    S.text((bx0 + bx1) / 2, by1 + 9, "等角（不按比例；圈號是件號後兩碼）", 2.4, "middle", col="#555")
    y = S.table(300, 18, [34, 76], [[k, val] for k, val in G.SPEC.items()], 4.5, 2.25, head=["項目", "規格"])
    y = S.table(300, y + 4, [9, 15, 62, 24], rows, 4.5, 2.25, head=["圈", "件號", "名稱", "零件圖"])
    S.wrap(300, y + 6, f"安裝：底面 4×Ø9 孔（節圓 Ø{G.MOUNT_BC:.0f}），以 M8 螺栓鎖在刀盤頂板；曲軸下端 Ø{G.SHAFT_D}（7/8″）出力軸穿過刀盤直結刀座。油箱、空氣濾清器、化油器、消音器、啟動馬達都裝在引擎本體上，整顆引擎隨刀盤升降。", 110, 2.3, col="#333")
    return S, ["註：對應的市售引擎是 LONCIN LC1P75F（224 cm³，7.5 HP）。外形與尺寸依同級 OHV 汽油引擎的常見比例繪製，", "　　不是原廠圖；安裝孔位、出力軸與外形以原廠圖為準。"]


def section_view(S, parts, plane, x0, yb, s, hatch_id):
    """把零件沿平面切開、畫出保留側的投影與剖面線。plane = ('y', 0) 由 +Y 看、留 y ≤ 0；('z', h) 由上往下看、留 z ≤ h。"""
    axis, val = plane
    half = box(-999, 999, -999, val, -999, 999) if axis == "y" else box(-999, 999, -999, 999, -999, val)
    N, X = VIEWS["left"] if axis == "y" else VIEWS["top"]
    kept, tris = [], []
    for i, (name, shape, mat) in enumerate(parts):
        k = shape.intersect(half)
        if not k.Solids():
            continue
        kept.append(k)
        for f in k.Faces():
            c = f.Center()
            if f.geomType() == "PLANE" and abs((c.y if axis == "y" else c.z) - val) < 1e-3:
                vs, ts = f.tessellate(0.3)
                tris.append((i, [[proj((vs[j].x, vs[j].y, vs[j].z), N, X) for j in t] for t in ts]))
    comp = compound(*kept)
    lines = hlr(comp, N, X)[0]
    b = bounds(lines)
    fx = lambda x: x0 + (x - b[0]) * s
    fy = lambda y: yb - (y - b[1]) * s
    for i, tl in tris:
        d = " ".join(f"M{fx(t[0][0]):.2f},{fy(t[0][1]):.2f} L{fx(t[1][0]):.2f},{fy(t[1][1]):.2f} L{fx(t[2][0]):.2f},{fy(t[2][1]):.2f} Z" for t in tl)
        S.add(f'<path d="{d}" fill="url(#{hatch_id}{i % 4})" stroke="none"/>')
    S.view(lines, fx, fy, 0.2)
    return fx, fy, b


def engine_section(kind):
    S = Sheet()
    for k, (ang, gap) in enumerate(((45, 1.5), (135, 1.5), (45, 0.9), (135, 0.9))):
        S.hatch(f"h{k}", ang, gap)
    parts = engine_parts()
    xp, xt = G.CRANK_R + G.ROD, G.CRANK_R + G.ROD + G.COMP_H
    if kind == "A":
        s = 0.4
        fx, fy, b = section_view(S, parts, ("y", 0.0), 62, 238, s, "h")
        P = lambda x, z: (fx(-x), fy(z))                         # 引擎座標 (x, z) → 圖紙（由 +Y 看，x 反向）
        items = [("曲軸", (0, 60), (-8, 30)), ("連桿", (G.CRANK_R + 55, G.ZC), (6, 34)), ("活塞", (xt - 12, G.ZC + 30), (-10, -44)), ("活塞銷", (xp, G.ZC), (14, 44)),
                 ("活塞環", (xt - 8, G.ZC + G.BORE / 2 - 1.5), (-22, -36)), ("缸套", (130, G.ZC - G.BORE / 2 - 2.2), (10, 30)), ("汽缸墊片", (G.X_DECK - 0.6, G.ZC + 62), (-30, -24)),
                 ("進氣門", (G.X_DECK + 30, G.ZC + G.VZ), (-34, -34)), ("排氣門", (G.X_DECK + 30, G.ZC - G.VZ), (-26, 28)), ("汽門彈簧", (G.X_HEAD + 10, G.ZC + G.VZ + 9), (-34, -20)),
                 ("搖臂", (G.X_HEAD + 27, G.ZC + 25), (-30, 4)), ("推桿護管", (150, G.ZC + 30), (0, -58)), ("凸輪軸與正時齒輪", (42, 92), (34, 30)), ("主軸承", (30, 235), (30, -30)),
                 ("飛輪", (90, 270), (40, -18)), ("發電線圈", (70, 258), (52, 8)), ("手拉啟動盤", (40, 321), (40, -10)), ("攪油齒輪", (-60, 31), (22, 22)),
                 ("曲軸箱", (-99, 130), (30, 10)), ("汽缸體", (150, G.ZC + 70), (10, -50)), ("汽缸頭", (G.X_DECK + 45, G.ZC - 60), (-24, 30)), ("搖臂室蓋", (G.X_COVER - 2, G.ZC), (-26, 12)),
                 ("導風罩", (-120, 270), (26, -20)), ("油箱", (200, 350), (-10, -22))]
        title, no = "LC1P75F 級汽油引擎 縱剖面圖 A–A", "R-G02"
        cap = "剖面 A–A：通過曲軸與汽缸中心線的鉛直面（由引擎左側看，汽缸朝左）。活塞在上死點。"
        S.dim_h(P(0, 0)[0], P(G.CRANK_R, 0)[0], P(0, G.ZC - 40)[1], fy(b[1]) + 8, f"曲柄半徑 {fmt(G.CRANK_R)}")
        S.dim_h(P(G.CRANK_R, 0)[0], P(xp, 0)[0], P(0, G.ZC - 40)[1], fy(b[1]) + 15, f"連桿中心距 {fmt(G.ROD)}")
        S.dim_v(P(0, G.ZC + G.BORE / 2)[1], P(0, G.ZC - G.BORE / 2)[1], P(xt - 20, 0)[0], fx(b[0]) - 8, f"缸徑 Ø{fmt(G.BORE)}")
    else:
        s = 0.4
        fx, fy, b = section_view(S, parts + [(n, sh, m) for n, (sh, m) in zip([""] * 7 + ["火星塞", "火星塞絕緣體", "火星塞帽"], G.carb_ignition()) if n], ("z", G.ZC + 3.0), 62, 232, s, "h")
        P = lambda x, y: (fx(x), fy(y))
        items = [("曲柄銷", (G.CRANK_R, 0), (-20, 36)), ("連桿大端", (G.CRANK_R + 24, 6), (4, 40)), ("活塞（平頂）", (xt - 8, 0), (-16, 56)), ("缸套", (130, G.BORE / 2 + 2.2), (0, -42)),
                 ("浴盆形燃燒室", (G.X_DECK + 3, 12), (34, -30)), ("火星塞", G.plug_at(28)[:2], (38, 16)), ("火星塞帽與高壓線", G.plug_at(76)[:2], (30, 44)), ("凸輪軸", (42, -64), (-52, 22)),
                 ("推桿護管", (160, -62), (22, 40)), ("曲軸配重", (-30, 20), (-22, -36)), ("曲軸箱", (-99, 60), (-18, -30)), ("汽缸頭", (G.X_DECK + 30, 60), (20, -34)),
                 ("搖臂室蓋", (G.X_COVER - 2, 30), (22, -22)), ("汽缸螺栓", (150, 62), (30, -40))]
        title, no = "LC1P75F 級汽油引擎 橫剖面圖 B–B", "R-G03"
        cap = "剖面 B–B：通過火星塞軸線的水平面（汽缸中心線上方 3 mm，由上往下看）。可見火星塞由 -Y 側斜插入浴盆形燃燒室。"
        S.dim_h(P(0, 0)[0], P(xt, 0)[0], P(0, -105)[1], fy(b[1]) + 8, f"曲軸中心至活塞頂 {fmt(xt)}（上死點）")
    rows = []
    for n, (name, at, off) in enumerate(items, 1):
        px, py = P(*at)
        S.balloon(px, py, px + off[0], py + off[1], n, 3.2)
        rows.append([str(n), name])
    S.text(24, 22, cap, 2.6, col="#333")
    y = S.table(318, 18, [10, 82], rows, 4.5, 2.35, head=["件號", "名稱"])
    S.table(318, y + 6, [34, 58], [["缸徑 × 行程", f"Ø{fmt(G.BORE)} × {fmt(G.STROKE)}"], ["排氣量", f"{G.DISP_CC:.0f} cm³"], ["壓縮比", f"{G.CR:.1f} : 1"], ["連桿中心距", fmt(G.ROD)],
                                    ["活塞壓縮高", fmt(G.COMP_H)], ["汽門", f"進 Ø28／排 Ø25，間距 {fmt(2 * G.VZ)}"]], 4.6, 2.35, head=["設計參數", "數值"])
    return S, title, no, ["註：剖面線疏密與方向只用來區分相鄰零件，不代表材質。構造示意圖：依同級 OHV 汽油引擎的常見構造繪製，不是 LONCIN 原廠圖，未含油封、墊片等細部與公差。"]


def iec_pages(add_page, v, k):
    """IEC 慣例展開圖、端子台配線表、直接接線表、電氣元件表（資料在 elec_r.py）。圖號 R-C1x 是汽油款、R-C2x 是電動款。"""
    import elec_r
    P = elec_r.build(v)
    if not P.report():
        raise SystemExit("展開圖檢查沒過")
    n = 0
    for S, d in P.pages():
        n += 1
        add_page(S, f"展開圖 {d.no}：{d.title}", f"R-C{k}{n}", sub=M.NAMES[v], notes=[elec_r.NOTE])
    tabs = [("terminal", "端子台配線表", ["註：腳位欄留白，選定設備型號後填入。面板元件接 XT1、車上設備接 XT2；「跨接到」表示箱內用一條短線把兩個端子接在一起（面板元件直接連到車上設備時）。",
                                           "　　端子依展開圖上的位置由左到右編號。3D 模型的 DIN 軌道只畫了 10 個端子，依本表需要的數量加長軌道（未回寫 3D 模型）。"]),
            ("direct", "直接接線表", ["註：這些電纜用壓接端子或原廠接頭直接接在設備上，不經端子台（展開圖上的實心方塊記號）。馬達動力線的隔離層在電控箱入口以金屬固定頭 360° 接地。",
                                         "　　線束表（R-W）的長度取自 3D 模型的示意走線：模型把保險絲盒電源畫在 K1 負載側、" + ("刀盤控制器電源畫成由電池直接拉" if v == "E" else "升壓充電器輸出畫成直接接電池") + "，接點以展開圖為準。"]),
            ("device", "電氣元件表", ["註：標「新增」的是原電路圖沒有畫到線、為了把迴路接完整而補上的元件，還沒有放進 3D 模型與零件表。", "　　K2、K3、K4 在 A3 模組上" + ("。" if v == "E" else "；K6、K7 在 A4 模組上。")])]
    for kind, title, notes in tabs:
        pgs = P.table_pages(kind)
        for i, S in enumerate(pgs):
            n += 1
            add_page(S, title + (f"（{i + 1}／{len(pgs)}）" if len(pgs) > 1 else ""), f"R-C{k}{n}", sub=M.NAMES[v], notes=notes)


def pages(add_page, asms, num):
    for i, v in enumerate("DE"):
        S, notes = circuit(v)
        add_page(S, f"電路圖 {M.NAMES[v]}", f"R-C0{i + 1}", sub=M.NAMES[v], notes=notes)
    for i, v in enumerate("DE"):
        iec_pages(add_page, v, i + 1)
    S, notes = fuel()
    add_page(S, "油路圖（燃油與潤滑）", "R-F01", sub=M.NAMES["D"], notes=notes)
    S, notes = engine_outline(num)
    add_page(S, "LC1P75F 級汽油引擎外形圖", "R-G01", "1 : 5", sub=M.NAMES["D"], notes=notes)
    for kind in "AB":
        S, title, no, notes = engine_section(kind)
        add_page(S, title, no, "1 : 2.5", sub=M.NAMES["D"], notes=notes)
