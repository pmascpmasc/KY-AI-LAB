#!/usr/bin/env python3
"""TANK600-R 整車組立：汽油款 (D，代號沿用 RD) 與電動款 (E)。

  共用：越障梯形履帶底盤、割草刀盤與升降、48 V 行走驅動、自主巡航電控與感測。
  D 款：LONCIN LC1P75F 級汽油引擎直結刀盤；行走由 48 V 20 Ah 緩衝電池供電，引擎發電線圈經升壓充電器補電。
  E 款：48 V 100 Ah 磷酸鐵鋰電池組；1.5 kW 無刷馬達直結刀盤。

執行：python3 tank600r/cad/machine.py   ->  tank600r/out/ 下的 STEP、GLB、parts_*.json、sim_*.json
"""
import json
import math
import struct
import sys
from pathlib import Path

import cadquery as cq

import chassis as C
import electronics as E
import engine as G
from geo import LAYERS, MATS, Asm, box, cbox, compound, cut, cyl_x, cyl_y, cyl_z, fuse, hexbolt, hexprism, move, rbox, wire

OUT = Path(__file__).resolve().parent.parent / "out"
NAMES = {"D": "TANK600-RD 汽油款", "E": "TANK600-RE 電動款"}
BOX_AT = dict(pos=(-475, 0, 270))            # 電控箱底面中心
PLATE_Z = 285                                # 電控箱安裝板頂面
SENSE_Z = 456                                # 感測平台頂面
LIDAR_Z = 666
ENG_AT = dict(pos=(0, 0, C.DECK_Z1))


def put(A, bom, layer, built, key, at=None, **kw):
    """登錄一個有接線端子的組件；端子以 key.名稱 存到 A.ports。"""
    pieces, ports = built
    A.comp(bom, layer, pieces, key, at=at, **kw)
    for n, p in ports.items():
        A.port(f"{key}.{n}", p, at)


# ------------------------------------------------------------------ 電控箱與內部
def build_control(A, v):
    L = "ctrl"
    put(A, "電控箱", L, E.control_box(), "box", BOX_AT, mass=3.6, src="採購", spec="聚碳酸酯防水箱 300×544×156，透明上蓋，IP66；鋁安裝板 t3；M20 電纜固定頭 ×12",
        dims={"外形": "300×544×156", "安裝板": "284×528×t3"})
    put(A, "後面板操作件", L, E.panel_controls(), "panel", dict(pos=(-625, 0, 332)), mass=0.45, src="採購",
        spec="急停開關 Ø40（雙常閉）、鑰匙開關、啟動鈕、電量錶、充電座", dims={"急停": "Ø40", "開孔": "Ø22"})
    z = PLATE_Z
    P = lambda x, y, rz=90: dict(pos=(x, y, z), rz=rz)
    # 三排：A 後排大電流（驅動器、接觸器、保險絲）、B 中排配電與通訊、C 前排主控電腦與電源轉換。Jetson 的 I/O 朝 -Y，留 50 mm 插線空間。
    put(A, "主控電腦 Jetson Orin Nano", L, E.jetson_orin_nano(), "jet", P(-386, 205, 0), mass=0.25, src="採購",
        spec="NVIDIA Jetson Orin Nano 開發套件 8 GB，載板 100×79，12 V 供電；跑定位、建圖、避障與路徑追蹤", dims={"載板": "100×79", "高": 30, "安裝孔": "86×58 M2.5"})
    for s, y in (("L", 196), ("R", -197)):
        put(A, "行走伺服驅動器", L, E.motor_driver(), f"drv{s}", P(-574, y), mass=0.45, src="採購",
            spec="48 V 30 A 無刷伺服驅動器，CAN 匯流排，STO 安全輸入", dims={"外形": "120×76×38", "安裝孔": "108×64"})
    put(A, "主接觸器", L, E.contactor(), "cont", P(-574, 91), mass=0.45, src="採購", spec="直流接觸器 500 A／900 VDC 級，線圈 24 V", dims={"本體": "Ø54×66", "端子": "M8×2"})
    put(A, "主保險絲座", L, E.anl_fuse(), "anl", P(-574, -6), mass=0.2, src="採購", spec="ANL 保險絲 100 A + 絕緣座，M8 螺柱", dims={"外形": "110×44×36"})
    put(A, "推桿換向繼電器模組", L, E.relay_module(), "rly", P(-574, -99), mass=0.09, src="採購", spec="24 V 雙刀雙擲繼電器 ×3（左、右推桿升降與互鎖），光耦隔離輸入", dims={"外形": "70×50×22"})
    put(A, "DIN 軌道組（端子台＋安全繼電器）", L, E.din_group(), "din", P(-486, 195, 0), mass=0.6, src="採購",
        spec="35 mm DIN 軌道；彈片式端子台 ×10；雙通道安全繼電器（急停 → STO／接觸器）", dims={"軌道長": 105, "端子台": "5.2×10"})
    put(A, "慣性量測單元", L, E.imu(), "imu", P(-486, 105), mass=0.06, src="採購", spec="9 軸 IMU，USB／RS-232，400 Hz", dims={"外形": "57×42×23.5"})
    put(A, "配電保險絲盒", L, E.fuse_box(), "fb", P(-486, 25), mass=0.15, src="採購", spec="6 路片式保險絲盒（10／15／20／5／30／7.5 A）", dims={"外形": "85×50×32"})
    put(A, "無線模組", L, E.router(), "rt", P(-484, -85), mass=0.3, src="採購", spec="2.4／5 GHz 工業無線模組，3 埠乙太網路，12 V", dims={"外形": "100×65×24"})
    put(A, "預充電模組", L, E.precharge(), "pre", P(-476, -190), mass=0.15, src="採購", spec="50 W 100 Ω 鋁殼電阻 + 24 V 繼電器", dims={"電阻": "50×28×16"})
    put(A, "DC-DC 轉換器 48→24 V", L, E.dcdc_din(40, 113.5), "d24", P(-366, 35), mass=0.8, src="採購", spec="明緯 DDR-240C-24：DIN 軌式隔離型 240 W，輸入 33.6–67.2 V，輸出 24 V 10 A、峰值 15 A（推桿、接觸器、安全迴路）", dims={"外形": "40×125.2×113.5"})
    put(A, "DC-DC 轉換器 48→12 V", L, E.dcdc_din(32, 102, "48→12 V"), "d12", P(-404, 35), mass=0.5, src="採購", spec="明緯 DDR-120C-12：DIN 軌式隔離型 120 W，輸入 33.6–67.2 V，輸出 12 V 10 A（Jetson、光達、無線、燈）", dims={"外形": "32×125.2×102"})
    put(A, "USB-CAN 轉接器", L, E.can_adapter(), "can", P(-386, -85, 0), mass=0.05, src="採購", spec="USB 轉 CAN 2.0B，1 Mbps", dims={"外形": "60×34×16"})
    put(A, "遙控接收機", L, E.rc_receiver(), "rc", P(-376, -130, 0), mass=0.03, src="採購", spec="Futaba R7008SB：2.4 GHz FASSTest，8 通道＋S.BUS（人工接管、遠端急停）", dims={"外形": "47.3×24.9×14.3"})
    put(A, "光達介面盒", L, E.lidar_box(), "lb", P(-392, -205, 0), mass=0.2, src="採購", spec="VLP-16 介面盒：乙太網路 + 12 V 電源", dims={"外形": "89×51×25"})


# ------------------------------------------------------------------ 感測平台
def build_sense(A, v):
    L = "sense"
    plate = cut(rbox(350, 562, -282, 282, SENSE_Z - 4, SENSE_Z, 14), *[cyl_z(x, y, 3.3, SENSE_Z - 5, SENSE_Z + 1) for x in (374, 536) for y in (-274, 274)], cyl_z(455, 0, 12, SENSE_Z - 5, SENSE_Z + 1))
    posts = compound(*[cut(box(x - 12.5, x + 12.5, s * 274 - 12.5, s * 274 + 12.5, C.RAIL_Z[1], SENSE_Z - 4), box(x - 10, x + 10, s * 274 - 10, s * 274 + 10, C.RAIL_Z[1] - 1, SENSE_Z))
                       for x in (374, 536) for s in (-1, 1)])
    A.comp("感測平台", L, [(plate, "alu"), (posts, "alu")], "splate", mass=2.4, spec="A5052 鋁板 t4 212×564 + 鋁方管 25×25×t2.5 立柱 ×4，高 182", dims={"板": "212×564×t4", "立柱高": 182})
    mast = fuse(cut(cyl_z(455, 0, 20, SENSE_Z, LIDAR_Z - 6), cyl_z(455, 0, 17, SENSE_Z - 1, LIDAR_Z)), cut(cyl_z(455, 0, 45, SENSE_Z, SENSE_Z + 6), cyl_z(455, 0, 17, SENSE_Z - 1, SENSE_Z + 7)),
                cut(cyl_z(455, 0, 56, LIDAR_Z - 6, LIDAR_Z), cyl_z(455, 0, 8, LIDAR_Z - 7, LIDAR_Z + 1)))
    A.comp("光達立桿", L, [(mast, "anoblack")], "mast", mass=0.7, spec="A6061 管 Ø40×t3 + 上下法蘭，黑色陽極，高 210", dims={"管徑": 40, "高": 210, "上法蘭": "Ø112"})
    put(A, "3D 光達 VLP-16", L, E.vlp16(), "lidar", dict(pos=(455, 0, LIDAR_Z)), mass=0.83, src="採購",
        spec="Velodyne VLP-16：16 線、360°×30°、量程 100 m、Ø103.3×71.7", dims={"外徑": 103.3, "高": 71.7})
    put(A, "雙目深度相機 ZED 2", L, E.zed2(), "zed", dict(pos=(544, 0, SENSE_Z + 4)), mass=0.17, src="採購", spec="Stereolabs ZED 2：基線 120、視角 110°、USB 3.0", dims={"外形": "175×30×33", "基線": 120})
    for i, y in enumerate((244, -244)):
        put(A, "無線天線", L, E.antenna(), f"ant{i + 1}", dict(pos=(368, y, SENSE_Z + 8)), mass=0.03, src="採購", spec="2.4／5 GHz 全向鞭狀天線 5 dBi，SMA 穿板座", dims={"長": 195})
    put(A, "警示燈", L, E.beacon(120), "beacon", dict(pos=(372, -190, SENSE_Z)), mass=0.5, src="採購", spec="12 V LED 警示燈（琥珀），自主模式時閃爍", dims={"燈罩": "Ø62", "桿高": 120})
    put(A, "LED 燈條", L, E.led_bar(), "led", dict(pos=(566, 0, SENSE_Z - 30)), mass=0.3, src="採購", spec="12 V 18 W，鋁殼乳白擴散罩，IP67", dims={"長": 300})


# ------------------------------------------------------------------ 電池與動力
def build_energy(A, v):
    L = "energy"
    tray = cut(box(350, 520, -234, 234, 146, 228), box(352.5, 517.5, -231.5, 231.5, 149, 229), *[cyl_z(x, y, 12, 145, 150) for x in (395, 475) for y in (-150, 0, 150)])
    lugs = compound(*[fuse(box(x0, x1, s * 180 - 20, s * 180 + 20, 225, 230), move(hexprism(13, 5), (x0 + x1) / 2, s * 180, 220)) for x0, x1 in ((330, 352), (518, 540)) for s in (-1, 1)])
    A.comp("電池托盤", L, [(tray, "red"), (lugs, "zinc")], "tray", mass=3.2, spec="SPCC t2.5 折彎托盤 170×468×82，吊掛於前、中橫樑", dims={"內寬": 165, "內長": 463, "深": 79})
    if v == "E":
        put(A, "48 V 100 Ah 磷酸鐵鋰電池組", L, E.battery_lfp_100ah(160, 444, 287), "bat", dict(pos=(435, 0, 150)), mass=37.0, src="採購",
            spec="16S1P，105 Ah 方形電芯 ×16（130×36×200），標稱 51.2 V／5.1 kWh，內建 100 A BMS", dims={"外形": "160×444×287", "電芯": "130.3×36.35×200.5 ×16"})
        put(A, "刀盤馬達控制器", L, E.power_controller(), "bc", dict(pos=(400, 150, SENSE_Z), rz=90), mass=1.3, src="採購", spec="48 V 60 A 無刷控制器（刀盤馬達），CAN", dims={"外形": "150×100×50"})
    else:
        put(A, "48 V 20 Ah 緩衝電池組", L, E.battery_lfp_20ah(160, 200, 150), "bat", dict(pos=(435, 110, 150)), mass=9.5, src="採購",
            spec="16S 磷酸鐵鋰，標稱 51.2 V／1.0 kWh，內建 60 A BMS；供行走與電控", dims={"外形": "160×200×150"})
        put(A, "12 V 啟動電池", L, E.battery_12v(), "b12", dict(pos=(435, -125, 150)), mass=2.8, src="採購", spec="12 V 9 Ah AGM，供引擎啟動馬達", dims={"外形": "87×150×105"})
        shelf = fuse(box(352, 518, -215, -35, 268, 271), *[cyl_z(x, y, 5, 228, 268) for x in (358, 512) for y in (-209, -41)])
        A.comp("充電器層板", L, [(shelf, "alu")], "shelf", mass=0.5, spec="A5052 t3 166×180 + 支柱 ×4", dims={"板": "166×180×t3"})
        put(A, "升壓充電器", L, E.power_controller(120, 70, 40, "anoblue"), "chg", dict(pos=(435, -125, 271), rz=90), mass=0.7, src="採購",
            spec="12 V → 58.4 V 3 A 升壓充電（引擎發電線圈為緩衝電池補電）", dims={"外形": "120×70×40"})


def build_power(A, v):
    L = "power"
    if v == "E":
        put(A, "刀盤無刷馬達", L, E.blade_motor(), "bm", ENG_AT, mass=7.5, src="採購", rides=True, spec="48 V 1.5 kW 無刷馬達，3000 rpm，立式直結刀軸 Ø22.2（7/8″，與汽油款共用刀座轂）", dims={"法蘭": "Ø190", "高": 150, "軸": "Ø22.2×60"})
        return
    kw = dict(at=ENG_AT, rides=True)
    A.comp("汽油引擎本體 LC1P75F", L, G.long_block() + G.oil_parts(), "eng", mass=14.5, src="採購", **kw,
           spec=f"{G.MODEL} 級直立軸單缸氣冷 OHV 汽油引擎，{G.SPEC['缸徑 × 行程']}，{G.DISP_CC:.0f} cm³，標稱 {G.P_KW} kW（7.5 HP）／{G.RPM} rpm（構造示意見引擎圖 R-G01～G03）",
           dims={"缸徑×行程": f"{G.BORE:.0f}×{G.STROKE:.0f}", "安裝孔": f"4×Ø9，節圓 Ø{G.MOUNT_BC:.0f}", "出力軸": f"Ø{G.SHAFT_D}（7/8″）"})
    tank, vol = G.fuel_tank()
    A.comp("汽油油箱 3 L", L, tank, "tank", mass=3.4, **kw, spec=f"SPCC 沖壓焊接油箱，容積約 {vol:.1f} L，含油箱蓋（通氣）與油箱開關；92 無鉛汽油", dims={"外形": "174×192×94", "加油口": "Ø44"})
    A.comp("空氣濾清器", L, G.air_cleaner(), "aircl", mass=0.6, src="採購", **kw, spec="乾式紙質濾芯 Ø104×88，橡膠進氣彎管 Ø32（汽缸頭 → 化油器 → 濾清器）", dims={"筒身": "Ø104×88", "管徑": 32})
    A.comp("消音器", L, G.muffler(), "muff", mass=1.2, src="採購", **kw, spec="膨脹室式消音器 144×76×90，不鏽鋼防燙護罩，排氣管 Ø28", dims={"筒身": "144×76×90", "排氣管": "Ø28"})
    A.comp("化油器與點火系統", L, G.carb_ignition(), "carb", mass=0.9, src="採購", **kw, spec="浮筒式化油器（喉管 Ø22）附 12 V 斷油電磁閥與調速連桿；電晶體磁電機點火（TCI），火星塞 F7RTC 同級，附火星塞帽與高壓線",
           dims={"喉管": "Ø22", "火星塞": "M14×1.25"})
    A.comp("啟動馬達", L, G.starter(), "starter", mass=1.6, src="採購", **kw, spec="12 V 啟動馬達，含電磁開關", dims={"本體": "Ø72×132"})
    A.comp("燃油濾清器", L, G.fuel_filter(), "ffilter", mass=0.2, src="採購", **kw, spec="透明沉澱杯式汽油濾清器，濾芯 10 μm", dims={"杯": "Ø32×44"})
    A.comp("整流調壓器", L, G.regulator(), "reg", mass=0.3, src="採購", **kw, spec="12 V 15 A 整流調壓器（飛輪發電線圈）", dims={"外形": "38×50×65"})
    for name, shape, mat in G.internals():          # 內部件：只在引擎圖與 Blender 剖視用，不另列 BOM
        A.parts.append(dict(id=f"engint_{len(A.parts)}", inst="eng_int", bom="引擎內部件", layer=L, mat=mat, shape=shape.translate(cq.Vector(*ENG_AT["pos"])),
                            qty=0, mass=0.0, ex=None, rides=True, internal=name))
    for n, p in G.PORTS.items():
        A.port(f"eng.{n}", p, ENG_AT)


# ------------------------------------------------------------------ 線束與油管（示意走線）
COMP_ZH = {"jet": "Jetson", "drvL": "左驅動器", "drvR": "右驅動器", "cont": "主接觸器", "anl": "主保險絲座", "pre": "預充電模組", "imu": "IMU", "fb": "保險絲盒", "rt": "無線模組",
           "lb": "光達介面盒", "din": "端子台／安全繼電器", "d24": "DC-DC 24 V", "d12": "DC-DC 12 V", "can": "USB-CAN", "rc": "遙控接收機", "rly": "推桿繼電器模組"}
ENDS = {"pw_bat_pos": "電池正極 → 主保險絲座", "pw_bat_neg": "電池負極 → 負極端子台", "sg_estop": "急停開關 → 安全繼電器", "sg_rc": "遙控接收機 → Jetson",
        "mt_pwr_L": "左驅動器 U/V/W → 左行走馬達", "mt_pwr_R": "右驅動器 U/V/W → 右行走馬達", "mt_sig_L": "左驅動器 → 左馬達編碼器／煞車", "mt_sig_R": "右驅動器 → 右馬達編碼器／煞車",
        "act_l": "推桿繼電器模組 → 左推桿", "act_r": "推桿繼電器模組 → 右推桿", "sn_lidar": "光達介面盒 → VLP-16", "sn_zed": "Jetson USB 3.0 → ZED 2",
        "sn_ant1": "無線模組 → 天線 1", "sn_ant2": "無線模組 → 天線 2", "sn_beacon": "DC-DC 12 V → 警示燈", "sn_led": "DC-DC 12 V → LED 燈條",
        "bl_bat": "電池正極 → 刀盤控制器", "bl_motor": "刀盤控制器 U/V/W → 刀盤馬達", "bl_charge": "充電座 → 電池", "en_start": "啟動電池 + → 啟動馬達 B",
        "en_gnd": "啟動電池 − → 引擎本體", "en_stop": "端子台 → 化油器斷油電磁閥", "en_kill": "引擎控制線分岔 → 點火線圈熄火端", "en_dyn": "整流調壓器 → 升壓充電器", "en_chg": "升壓充電器 → 緩衝電池"}

def build_harness(A, v):
    L = "harness"
    p = A.ports
    ZB = PLATE_Z + 56                 # 箱內走線高度
    TL, TR, TZ = 248, -248, 284       # 左、右主幹（沿縱樑內側上緣）

    def up(a, z):
        return (a[0], a[1], z)

    A.wires = []

    def run(key, bom, mat, d, pts, spec, kgm=0.08, ends=""):
        ln = sum(math.dist(a, b) for a, b in zip(pts, pts[1:])) / 1000
        A.wires.append(dict(key=key, bom=bom, mat=mat, d=d, length=round(ln, 2), ends=ends or ENDS.get(key, "")))
        A.comp(bom, L, [(wire([tuple(q) for q in pts], d), mat)], key, mass=round(ln * kgm, 3), src="採購", spec=spec, dims={"線徑": d, "長": f"約 {ln:.2f} m"}, qty=1)

    def box_link(key, bom, mat, d, a, b, spec, dz=0.0, kgm=0.04):
        """箱內兩個端子之間：先升到走線高度，走 X 再走 Y。"""
        z = ZB + dz
        nm = lambda t: COMP_ZH.get(t.split(".")[0], t.split(".")[0])
        run(key, bom, mat, d, [p[a], up(p[a], z), (p[b][0], p[a][1], z), up(p[b], z), p[b]], spec, kgm, ends=f"{nm(a)} → {nm(b)}")

    f = [p[f"box.f{i}"] for i in range(4)]
    g = [p[f"box.g{i}"] for i in range(8)]
    # --- 主電源：電池 → 保險絲 → 接觸器 → 驅動器
    bx = 348
    for pol, mat, y0, gl in (("pos", "wred", TL - 8, f[3]), ("neg", "wblack", TL - 18, f[2])):
        a = p[f"bat.{pol}"]
        tgt = "anl.a" if pol == "pos" else "din.t1"
        run(f"pw_bat_{pol}", "主電源線 8 AWG", mat, 7, [a, (a[0], a[1] + (14 if v == "E" else 0), a[2] + (0 if v == "E" else 20)), (bx, y0, TZ + 60), (bx, y0, TZ), (-300, y0, TZ), (gl[0], gl[1], gl[2]),
                                                       (gl[0] - 30, gl[1], gl[2]), up(p[tgt], gl[2]), p[tgt]], "8 AWG 矽膠線（紅正、黑負），壓接 M8 圓形端子", 0.11)
    box_link("pw_anl_cont", "主電源線 8 AWG", "wred", 7, "anl.b", "cont.a", "", 30, 0.11)
    for s in "LR":
        box_link(f"pw_cont_{s}", "驅動器電源線 12 AWG", "wred", 5, "cont.b", f"drv{s}.dc_p", "12 AWG 紅黑雙線", 38)
        box_link(f"pw_neg_{s}", "驅動器電源線 12 AWG", "wblack", 5, "din.t1", f"drv{s}.dc_n", "", 46)
    box_link("pw_pre", "預充電線 18 AWG", "wyellow", 3, "anl.b", "pre.a", "18 AWG 黃色", 22)
    box_link("pw_fb", "配電線 14 AWG", "wred", 4, "cont.b", "fb.in", "14 AWG 紅色，接觸器後 → 保險絲盒", 16)
    box_link("pw_d24", "配電線 14 AWG", "wred", 4, "fb.f1", "d24.in_p", "", 10)
    box_link("pw_d12", "配電線 14 AWG", "wred", 4, "fb.f4", "d12.in_p", "", 4)
    box_link("pw_jet", "Jetson 電源線", "wblack", 4, "d12.out_p", "jet.dc", "12 V 雙芯線 + 5.5×2.5 DC 插頭", -6)
    box_link("pw_rly", "配電線 14 AWG", "wred", 4, "d24.out_p", "rly.in", "", -2)
    # --- 訊號
    box_link("sg_eth", "乙太網路線", "wblue", 5, "jet.eth", "rt.lan1", "Cat.6 藍色", -12)
    box_link("sg_lb", "乙太網路線", "wblue", 5, "rt.lan2", "lb.eth", "", -18)
    box_link("sg_can_usb", "USB 線", "wblack", 4, "jet.usb1", "can.usb", "USB 2.0 黑色", -24)
    box_link("sg_imu", "USB 線", "wblack", 4, "jet.usb3", "imu.usb", "", -30)
    for s in "LR":
        box_link(f"sg_can_{s}", "CAN 匯流排線", "wpurple", 4, "can.can", f"drv{s}.can", "雙絞隔離線，紫色，120 Ω 終端", 52 if s == "L" else 58)
        box_link(f"sg_sto_{s}", "STO 安全訊號線", "wwhite", 3, "din.sr_out", f"drv{s}.sto", "2 芯白色，安全繼電器 → 驅動器 STO", 64 if s == "L" else 70)
    box_link("sg_coil", "接觸器線圈線", "wwhite", 3, "din.sr_out", "cont.coil", "2 芯白色", 76)
    a = p["panel.estop"]
    run("sg_estop", "急停迴路線", "wyellow", 5, [a, (a[0] + 10, a[1], a[2]), (a[0] + 10, a[1], ZB + 82), up(p["din.sr_in"], ZB + 82), p["din.sr_in"]], "6 芯黃色控制線（雙通道常閉 + 復歸）")
    a = p["rc.sig"]
    run("sg_rc", "遙控訊號線", "wgreen", 3, [a, up(a, ZB - 36), (p["jet.usb2"][0], a[1], ZB - 36), up(p["jet.usb2"], ZB - 36), p["jet.usb2"]], "SBUS 轉 USB，綠色")
    # --- 行走馬達：驅動器 → 側壁固定頭 → 馬達
    for s, sgn, gi in (("L", 1, 0), ("R", -1, 4)):
        gp, gs = g[gi], g[gi + 1]
        m, e = p[f"motor_{s.lower()}_pwr"], p[f"motor_{s.lower()}_sig"]
        u = p[f"drv{s}.u"]
        run(f"mt_pwr_{s}", "行走馬達動力線", "worange", 9, [u, up(u, ZB + 20), (gp[0], u[1], ZB + 20), (gp[0], gp[1] - sgn * 30, gp[2]), gp, (gp[0], gp[1], 300), (m[0], gp[1], 250), (m[0], m[1], 250), m],
            "4 芯 14 AWG 橘色隔離伺服動力線（U、V、W、PE）", 0.18)
        sg = p[f"drv{s}.sig"]
        run(f"mt_sig_{s}", "行走馬達訊號線", "wgrey", 6, [sg, up(sg, ZB + 12), (gs[0], sg[1], ZB + 12), (gs[0], gs[1] - sgn * 30, gs[2]), gs, (gs[0], gs[1], 300), (e[0], gs[1], 240), (e[0], e[1], 240), e],
            "編碼器 + 煞車 8 芯灰色隔離線", 0.07)
    # --- 推桿、感測器：經前壁固定頭沿縱樑往前
    for s, y, gl in (("l", TL, f[3]), ("r", TR, f[0])):
        t = p[f"act_{s}"]
        run(f"act_{s}", "推桿電源線", "wblack", 5, [p[f"rly.out_{s}"], up(p[f"rly.out_{s}"], ZB + 88), (gl[0] - 30, gl[1], ZB + 88), (gl[0] - 30, gl[1], gl[2]), gl, (gl[0] + 20, y, TZ + 6), (t[0], y, TZ + 6), (t[0], t[1], TZ + 30), t],
            "2 芯 16 AWG 黑色護套線，24 V", 0.06)
    lc = p["lidar.cable"]
    run("sn_lidar", "光達纜線", "wblack", 8, [p["lb.lidar"], (p["lb.lidar"][0], p["lb.lidar"][1], ZB), (f[0][0] - 30, f[0][1], ZB), (f[0][0] - 30, f[0][1], f[0][2]), f[0], (f[0][0] + 30, TR + 8, TZ + 14), (380, TR + 8, TZ + 14),
                                                (380, TR + 8, SENSE_Z + 8), (lc[0], lc[1] - 26, SENSE_Z + 8), (lc[0], lc[1] - 26, lc[2]), lc], "VLP-16 原廠纜線 Ø8（乙太網路 + 電源），沿立桿", 0.09)
    zu = p["zed.usb"]
    run("sn_zed", "相機 USB 3.0 線", "wblack", 5, [p["jet.usb4"], up(p["jet.usb4"], ZB - 42), (f[1][0] - 30, f[1][1], ZB - 42), (f[1][0] - 30, f[1][1], f[1][2]), f[1], (f[1][0] + 30, TR + 18, TZ + 8), (392, TR + 18, TZ + 8),
                                                 (392, TR + 18, SENSE_Z + 6), (zu[0], zu[1], SENSE_Z + 6), zu], "USB 3.0 Type-C 對 Type-A，黑色，長 2 m", 0.05)
    for i in (1, 2):
        a, b = p[f"rt.ant{i}"], p[f"ant{i}.sma"]
        y = TL - 28 if b[1] > 0 else TR + 28
        gl = f[2] if b[1] > 0 else f[1]
        run(f"sn_ant{i}", "天線饋線", "wblack", 3, [a, up(a, ZB - 48 - 5 * i), (gl[0] - 34, gl[1], ZB - 48 - 5 * i), (gl[0] - 34, gl[1], gl[2] + 8), (gl[0], gl[1], gl[2] + 8), (gl[0] + 30, y, TZ + 20), (b[0], y, TZ + 20),
                                                    (b[0], b[1], TZ + 20), b], "RG-316 同軸線，SMA", 0.03)
    for key, bom, tgt, yy in (("sn_beacon", "警示燈電源線", "beacon.dc", TR + 36), ("sn_led", "燈條電源線", "led.dc", TR + 44)):
        b = p[tgt]
        run(key, bom, "wred", 4, [p["d12.out_p"], up(p["d12.out_p"], ZB - 60), (f[1][0] - 38, f[1][1] + 14, ZB - 60), (f[1][0] - 38, f[1][1] + 14, f[1][2] - 8), (f[1][0], f[1][1] + 14, f[1][2] - 8), (f[1][0] + 30, yy, TZ + 2),
                                  (b[0], yy, TZ + 2), (b[0], yy, b[2]), b], "20 AWG 紅黑雙線，12 V", 0.03)
    if v == "E":
        bp, mp = p["bc.bp"], p["bm.pwr"]
        run("bl_bat", "刀盤控制器電源線", "wred", 7, [p["bat.pos"], (p["bat.pos"][0], p["bat.pos"][1] + 14, p["bat.pos"][2] + 30), (bp[0], bp[1], bp[2] + 30), bp], "8 AWG 紅黑，經 60 A 保險絲", 0.11)
        run("bl_motor", "刀盤馬達動力線", "worange", 10, [p["bc.u"], (p["bc.u"][0], p["bc.u"][1], p["bc.u"][2] + 24), (340, 150, SENSE_Z + 40), (300, 150, 380), (mp[0] + 60, 60, 330), (mp[0] + 20, mp[1], mp[2]), mp],
            "4 芯 10 AWG 橘色耐撓曲動力線，留升降行程 120 的活動彎", 0.25)
        cp = p["panel.charge"]
        run("bl_charge", "充電線", "wred", 7, [cp, (cp[0] + 12, cp[1], cp[2]), (cp[0] + 12, cp[1], ZB + 96), (g[4][0], g[4][1] + 30, ZB + 96), (g[6][0], g[6][1] + 30, g[6][2]), g[6], (g[6][0], TR - 2, TZ + 26),
                                              (348, TR - 2, TZ + 26), (348, p["bat.neg"][1] - 20, p["bat.neg"][2] + 40), p["bat.neg"]], "8 AWG，充電座 → 電池（BMS 充電口），58.4 V 20 A", 0.11)
    else:
        sb, b12 = p["eng.starter_b"], p["b12.pos"]
        run("en_start", "啟動馬達電源線", "wred", 8, [b12, up(b12, 300), (340, -200, 300), (300, -236, 300), (-240, -236, 300), (-240, sb[1], sb[2] + 30), (sb[0], sb[1], sb[2] + 30), sb], "6 AWG 紅色，12 V 啟動電池 → 啟動馬達 B 端", 0.15)
        gd, bn = p["eng.ground"], p["b12.neg"]
        run("en_gnd", "引擎搭鐵線", "wblack", 8, [bn, up(bn, 290), (340, -60, 290), (300, -228, 276), (gd[0], -228, 276), (gd[0], gd[1] - 20, gd[2] + 30), gd], "6 AWG 黑色，啟動電池負極 → 引擎本體", 0.15)
        st, kl = p["eng.stop"], p["eng.kill"]
        br = (-200, st[1] + 54, st[2] - 3)                              # 引擎控制線走引擎 +Y 側（空氣濾清器下方），在這裡分出熄火線
        run("en_stop", "引擎控制線（斷油電磁閥）", "wgrey", 4, [p["din.t5"], up(p["din.t5"], ZB + 94), (g[2][0], g[2][1] - 30, ZB + 94), (g[2][0], g[2][1] - 30, g[2][2]), g[2], (g[2][0], TL + 4, TZ + 30), (-260, TL - 14, TZ + 30),
                                                        br, (st[0] - 28, st[1] + 54, st[2] - 3), (st[0], st[1] + 24, st[2] - 7), st], "3 芯 18 AWG：斷油電磁閥 12 V（通電運轉、斷電斷油）、熄火線、搭鐵", 0.03)
        run("en_kill", "點火熄火線", "wgrey", 3, [br, (-120, st[1] + 54, kl[2] - 20), (kl[0], kl[1] + 12, kl[2] - 6), kl], "18 AWG：接點火線圈的熄火端，搭鐵即熄火", 0.01)
        dy, cb = p["eng.dynamo"], p["chg.bp"]
        run("en_dyn", "發電線圈輸出線", "wyellow", 5, [dy, (dy[0], dy[1] + 30, dy[2]), (dy[0], TL - 26, 300), (300, TL - 26, 300), (345, 60, 300), (cb[0], cb[1], cb[2] + 26), cb], "2 芯 14 AWG 黃色，整流調壓器 → 升壓充電器", 0.05)
        run("en_chg", "充電輸出線", "wred", 5, [p["chg.u"], up(p["chg.u"], 340), (p["bat.pos"][0], p["bat.pos"][1], 340), p["bat.pos"]], "12 AWG 紅黑，升壓充電器 → 緩衝電池", 0.05)
        A.comp("燃油管", L, G.hoses(), "hoses", at=ENG_AT, rides=True, mass=0.1, src="採購", spec="耐汽油橡膠管 Ø9×Ø5（油箱開關 → 濾清器 → 化油器），不鏽鋼管束", dims={"供油管": "Ø9×Ø5"})


# ------------------------------------------------------------------ 組立、質量、輸出
EXPLODE = {"frame": (0, 0, 330), "track": (0, 430, 0), "drive": (0, 170, 150), "deck": (0, 0, 110), "lift": (0, 60, 460), "power": (0, 0, 760), "energy": (420, 0, 330),
           "ctrl": (-460, 0, 420), "sense": (330, 0, 720), "harness": (0, 0, 590)}


def build(v):
    A = Asm(v)
    C.build_frame(A); C.build_tracks(A); C.build_drive(A); C.build_deck(A); C.build_lift(A)
    build_control(A, v); build_sense(A, v); build_energy(A, v); build_power(A, v); build_harness(A, v)
    for q in A.parts:                                   # 分解位移：依組裝層，左右對稱件往各自一側
        dx, dy, dz = EXPLODE[q["layer"]]
        cy = q["shape"].BoundingBox().center.y
        q["ex"] = [dx, dy * (1 if cy > 20 else -1 if cy < -20 else 0), dz]
    return A


def sim_params(A):
    m, cg, ride = A.mass_cg()
    off = C.OFF
    wheels = [[C.SPROCKET[0], C.SPROCKET[1], C.SPROCKET[2] + off]] + [[x, C.ROAD_Z, C.ROAD_R + off] for x in C.ROAD_X] + [[round(C.IDLER_X, 1), C.IDLER_Z, C.IDLER_R + off]]
    pwr_low = min(q["shape"].BoundingBox().zmin for q in A.parts if q["layer"] == "energy")
    return dict(
        name=NAMES[A.variant], variant=A.variant, mass_kg=round(m, 1), cg=[round(c, 1) for c in cg], cg_ride_frac=round(ride, 3),
        track=dict(wheels=wheels, contact=[C.ROAD_X[0], C.ROAD_X[-1]], step_max=C.IDLER_Z, y=C.YC, width=C.BELT_W),
        belly=[dict(name="刀盤", pts=[[-290, C.DECK_Z0], [290, C.DECK_Z0]], y=250, rides=True),
               dict(name="電池托盤", pts=[[350, pwr_low], [520, pwr_low]], y=230, rides=False),
               dict(name="驅動馬達", pts=[[C.SPROCKET[0] - 55, C.SPROCKET[1] - 55], [C.SPROCKET[0] + 55, C.SPROCKET[1] - 55]], y=200, rides=False),
               dict(name="前保險桿", pts=[[570, 212], [610, 212]], y=250, rides=False)],
        grade_spec_deg=45, v_max=round(2 * math.pi * C.SPROCKET[2] / 1000 * 3000 / 25 / 60, 3), cut_h_travel=C.CUT_H_MAX, cut_h_model=C.CUT_H,
        tilt_limit_deg=30 if A.variant == "D" else None,
    )


def glb_to_meters(path):
    raw = path.read_bytes()
    jlen = struct.unpack("<I", raw[12:16])[0]
    doc = json.loads(raw[20:20 + jlen])
    doc["nodes"][doc["scenes"][0]["nodes"][0]]["scale"] = [0.001, 0.001, 0.001]
    js = json.dumps(doc, separators=(",", ":")).encode()
    js += b" " * (-len(js) % 4)
    rest = raw[20 + jlen:]
    path.write_bytes(struct.pack("<4sII", b"glTF", 2, 20 + len(js) + len(rest)) + struct.pack("<I4s", len(js), b"JSON") + js + rest)


def export(A):
    v = A.variant
    nested = cq.Assembly(name=f"TANK600R{v}")
    flat = cq.Assembly(name=f"TANK600R{v}")
    groups = {}
    for q in A.parts:
        col = cq.Color(*MATS[q["mat"]][:3], MATS[q["mat"]][5])
        k = [l[0] for l in LAYERS].index(q["layer"]) + 1
        key = f"L{k:02d}_{q['layer']}"
        groups.setdefault(key, cq.Assembly(name=key)).add(q["shape"], name=q["id"], color=col)
        flat.add(q["shape"], name=q["id"], color=col)
    for key in sorted(groups):
        nested.add(groups[key], name=key)
    nested.export(str(OUT / f"TANK600R{v}.step"))
    flat.export(str(OUT / f"TANK600R{v}.glb"), tolerance=0.3, angularTolerance=0.3)
    glb_to_meters(OUT / f"TANK600R{v}.glb")
    sim = sim_params(A)
    manifest = dict(
        name=NAMES[v], variant=v, units="mm", axes="X=front, Y=left, Z=up",
        size=dict(L=round(C.L_TOTAL), W=C.W_TOTAL, H=round(max(q["shape"].BoundingBox().zmax for q in A.parts))),
        layers=[dict(id=i, zh=zh, en=en) for i, zh, en in LAYERS], mats={k: list(m) for k, m in MATS.items()}, sim=sim,
        bom=[dict(bom=c["bom"], layer=c["layer"], qty=c["qty"], mass=c["mass"], src=c["src"], spec=c["spec"], dims=c["dims"]) for c in A.catalog.values()],
        parts=[dict(id=q["id"], inst=q["inst"], bom=q["bom"], layer=q["layer"], mat=q["mat"], ex=q["ex"], rides=bool(q.get("rides")), internal=q.get("internal")) for q in A.parts],
    )
    (OUT / f"parts_{v}.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=1))
    (OUT / f"sim_{v}.json").write_text(json.dumps(sim, ensure_ascii=False, indent=1))
    return manifest


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    for v in (sys.argv[1:] or ["D", "E"]):
        A = build(v)
        m = export(A)
        s = m["sim"]
        print(f"{NAMES[v]}：{len(A.parts)} 個實體、{len(A.catalog)} 項 BOM；L×W×H = {m['size']['L']}×{m['size']['W']}×{m['size']['H']}；"
              f"質量 {s['mass_kg']} kg；重心 x={s['cg'][0]} y={s['cg'][1]} z={s['cg'][2]}")


if __name__ == "__main__":
    main()
