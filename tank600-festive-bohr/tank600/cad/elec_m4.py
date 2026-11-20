"""M4 變形機器人的電氣資料：IEC 慣例展開圖＋接點（焊點）配線表。

  python3 tank600/cad/elec_m4.py [預覽輸出資料夾]     ->  out/sheets/elec_m4.json（給 viewer/tools/m4_drawings.mjs 放進圖冊）

依論文 Fig. 4c 的方塊圖（圖冊 M4-EL-01）畫成展開圖。論文只有方塊圖，沒有接線圖：代號、配電板與焊點的配置、
線徑都是這裡推定的。M4 是 6 kg 的研究機器人，沒有電控箱也沒有端子台；這裡把配電板上的焊點當成端子來編號
（XT1 是 24 V、XT2 是 12 V、XT3 是 7.4 V），訊號線都是接頭直接插接。
"""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "tank600r" / "cad"))
from iec import YB, Proj, Y, batt, fragments, load, motor, term  # noqa: E402

LOC = "機架"
DEV = {"BT1": ("電池", "鋰聚 6S 40C 4000 mAh（22.2 V，圖上標 24 V）", LOC), "B1": ("電流電壓感測模組", "串在電池與配電板之間，供 5 V 與電流、電壓訊號給飛行控制器", LOC),
       "U1": ("12 V 降壓模組", "24 → 12 V（輪馬達驅動）", LOC), "U2": ("7.4 V 降壓模組", "24 → 7.4 V（髖伺服）", LOC)}
DEV.update({f"U1{k}": ("電子調速器", "APD 80F3", "腿") for k in range(1, 5)})
DEV.update({f"M{k}": ("槳馬達", "2514 1500KV，24 V 20–40 A", "輪轂") for k in range(1, 5)})
DEV.update({f"U2{k}": ("輪馬達驅動", "TB67H420FTG", LOC) for k in range(1, 5)})
DEV.update({f"M{k}": ("輪馬達", "25D 9.7:1，12 V 1–3 A", "腿") for k in range(5, 9)})
DEV.update({f"M1{k}": ("髖伺服", "55 kg·cm，7.4 V 0.1–0.3 A", "髖關節") for k in range(1, 9)})
DEV.update({"A1": ("主控制器", "SAM3X8E（ARM Cortex-M3）：髖伺服與輪速", LOC), "A2": ("飛行控制器", "STM32H743（ARM Cortex-M7）：推進器", LOC),
            "A3": ("Jetson Nano", "高階決策（論文後段加裝；接線與供電為推定）", LOC), "A4": ("Wi-Fi 模組", "ESP-WROOM-32", LOC), "A5": ("數傳模組", "915 MHz TTL UART", LOC),
            "A6": ("遙控接收機", "R7008SB", LOC), "B2": ("立體相機", "Intel RealSense（論文後段加裝）", LOC)})
STRIPS = {"XT1": "配電板 24 V 焊點：電池、電調、兩顆降壓模組", "XT2": "配電板 12 V 焊點：輪馬達驅動", "XT3": "配電板 7.4 V 焊點：髖伺服"}
NOTE = "註：依論文 Fig. 4c 的方塊圖推定的參考接線，不是原廠線路。設備腳位留白，選定型號後填入。"
TABLES = [("terminal", "接點配線表", ["註：M4 沒有電控箱與端子台，這裡把配電板上的焊點當成端子編號（XT1 24 V、XT2 12 V、XT3 7.4 V）；配電板與焊點的配置是推定的。",
                                       "　　腳位欄留白，選定型號後填入。訊號線（PWM、序列、USB）都用接頭直接插在控制器上，不經配電板，見展開圖 3。"]),
          ("device", "電氣元件表", ["註：代號是這次新編的（論文與 M4-EL-01 只寫名稱）。規格取自論文；Jetson Nano 與立體相機是論文後段加上的自主導航配備。"])]


def build():
    P = Proj("M4", "M4 變形機器人", DEV, STRIPS, inside="配電板", sides=("配電板", "設備"))
    P.term_title = "接點配線表（配電板焊點）  CONNECTION TABLE"
    # ---------------------------------------------------------------- 1 電池與 24 V 推進
    D = P.dia("電池與 24 V 推進")
    for c0, c1, t in ((1, 4, "電池、電流電壓感測模組"),) + tuple((5 + 4 * k, 8 + 4 * k, f"電調 U1{k + 1}、槳馬達 M{k + 1}\n（{['右前', '左前', '右後', '左後'][k]}）") for k in range(4)):
        D.func(c0, c1, t)
    D.rail("24V", -1.8, 4, 20, ext=(0, 6))
    D.rail("M", YB, 1, 20)
    b1 = D.block("B1", 2.2, 3, 1.6, 6.4, "電流電壓感測", [("l", 2.4, "B+"), ("l", 5.6, "B−"), ("t", 3, "P+"), ("b", 3, "P−")], "", pad=0.35, tx=(D.X(2.6), Y(3.8)))
    D.v(1, 2.4, 5.6, [(4.0, batt("BT1", "6S\n4000 mAh"))], w=0.5, a="10 AWG")
    D.w(D.at(1, 2.4), D.pin(b1, "B+"), w=0.5, a="10 AWG")
    D.w(D.at(1, 5.6), D.pin(b1, "B−"), w=0.5, a="10 AWG")
    D.text(D.X(1.1), Y(2.4) - 1.6, "電池接頭", 1.9)
    D.v(3, -1.8, 1.6, [(0.0, term("XT1"))], w=0.5, a="10 AWG")
    D.w((D.X(3), Y(-1.8)), (D.X(4), Y(-1.8)), w=0.5, a="10 AWG")
    D.v(3, 6.4, "M", [(8.4, term("XT1"))], w=0.5, a="10 AWG")
    for k in range(4):
        c = 5.3 + 3.9 * k
        tag = f"U1{k + 1}"
        u = D.block(tag, c, c + 1.5, 1.8, 4.2, "電子調速器", [("t", c, "V+"), ("b", c, "GND"), ("b", c + 0.7, "U"), ("b", c + 0.95, "V"), ("b", c + 1.2, "W")], "APD 80F3", pad=0.3)
        D.v(c, "24V", 1.8, [(0.2, term("XT1"))], w=0.5, a="14 AWG")
        D.v(c, 4.2, "M", [(8.9, term("XT1"))], w=0.5, a="14 AWG")
        m = D.m3(f"M{k + 1}", c + 0.95, 7.7, "槳馬達", lab="r")
        for n in "UVW":
            D.w(D.pin(u, n), D.pin(m, n), a="16 AWG")
    D.note("電池經接頭接電流電壓感測模組 B1，再到配電板的 24 V 焊點（XT1）；四顆電調各用一對焊點取電，直接驅動槳馬達。電調的 PWM 訊號線接飛行控制器，見圖 3。"
           "圖上的「24 V」是論文的標示，實際是 6S 鋰聚電池的電壓（22.2 V，滿電 25.2 V）。")
    D.note("電池接頭的型式與線徑論文沒有寫，圖上的線徑是依電流估的起點：四顆槳馬達各 20–40 A，合計 80–160 A，電池主線至少 10 AWG、接頭至少 XT90 等級；電調 14 AWG、馬達三相 16 AWG。都要依實測電流複核。")
    # ---------------------------------------------------------------- 2 12 V 與 7.4 V
    D = P.dia("12 V 與 7.4 V 配電")
    for c0, c1, t in ((1, 2, "12 V 降壓模組 U1"), (3, 10, "輪馬達驅動 U21–U24、輪馬達 M5–M8（右前、左前、右後、左後）"), (11, 12, "7.4 V 降壓模組 U2"), (13, 20, "髖伺服 M11–M18（每條腿 2 顆：前後擺動、收折）")):
        D.func(c0, c1, t)
    D.rail("24V", -1.8, 1, 11)
    D.rail("12V", -1.0, 2, 9.4, ext=(0, 6))
    D.rail("7V4", -1.0, 12, 20, ext=(0, 6))
    D.rail("M", YB, 1, 20)
    for c, tag, sub, rail, strip in ((1, "U1", "24→12 V", "12V", "XT2"), (11, "U2", "24→7.4 V", "7V4", "XT3")):
        b = D.block(tag, c, c + 1, 2.0, 3.6, "降壓模組", [("t", c, "IN+"), ("b", c, "IN−"), ("t", c + 1, "OUT+"), ("b", c + 1, "OUT−")], sub)
        D.v(c, "24V", 2.0, [(0.4, term("XT1"))], a="16 AWG")
        D.v(c, 3.6, "M", [(8.4, term("XT1"))], a="16 AWG")
        D.v(c + 1, rail, 2.0, [(0.9, term(strip))], a="16 AWG")
        D.v(c + 1, 3.6, "M", [(9.2, term(strip))], a="16 AWG")
    for k in range(4):
        c = 3.5 + 1.75 * k
        u = D.block(f"U2{k + 1}", c, c + 0.6, 2.4, 4.4, "", [("t", c, "VM"), ("b", c, "GND"), ("b", c + 0.45, "OUT1"), ("b", c + 0.9, "OUT2")], "", pad=0.3, vert=True, tx=(D.X(c + 0.5), Y(3.6)))
        u["box"] = (u["box"][0], u["box"][1], D.X(c + 0.9) + D.cw * 0.3, u["box"][3])
        D.v(c, "12V", 2.4, [(0.9, term("XT2"))], a="20 AWG")
        D.v(c, 4.4, "M", [(9.2, term("XT2"))], a="20 AWG")
        D.v(c + 0.45, 4.4, 7.9, [(6.5, motor(f"M{k + 5}"))], a="20 AWG")
        D.w(D.at(c + 0.45, 7.9), D.at(c + 0.9, 7.9), D.pin(u, "OUT2"), a="20 AWG")
    for k in range(8):
        c = 13.2 + 0.95 * k
        D.v(c, "7V4", "M", [(1.6, term("XT3")), (4.5, load(f"M1{k + 1}", pn=("+", "−"))), (7.4, term("XT3"))], a="22 AWG")
    D.note("兩顆降壓模組由配電板的 24 V 焊點取電，輸出各自回到配電板的 12 V、7.4 V 焊點再分給各負載。輪馬達驅動的 OUT1／OUT2 直接接輪馬達（正反轉由驅動器換向）。"
           "伺服與驅動器的 PWM 訊號線接主控制器，見圖 3；伺服的三芯線中電源兩芯接 7.4 V 焊點，訊號一芯另接。")
    D.note("髖伺服的編號：M11／M12 右前、M13／M14 左前、M15／M16 右後、M17／M18 左後（單數是前後擺動、雙數是收折）。這個順序是這裡訂的，論文沒有編號。")
    # ---------------------------------------------------------------- 3 控制與通訊
    D = P.dia("控制與通訊（單線）")
    for c0, c1, t in ((1, 5, "通訊"), (6, 12, "控制"), (13, 20, "致動器與感測")):
        D.func(c0, c1, t)
    a1 = D.block("A1", 8, 10, 1.6, 4.4, "主控制器", [("l", 2.2, "序列#1"), ("r", 2.2, "PWM ×8"), ("r", 3.4, "PWM ×4"), ("b", 8.6, "序列#2"), ("b", 9.6, "5 V"), ("t", 9, "序列#3")], "SAM3X8E", pad=0.4)
    a2 = D.block("A2", 8, 10, 6.0, 8.8, "飛行控制器", [("t", 8.6, "序列#1"), ("t", 9.6, "5 V"), ("l", 6.8, "序列#2"), ("l", 8.0, "PWM 入"), ("r", 6.8, "PWM ×4"), ("r", 8.0, "電源／感測")], "STM32H743", pad=0.4)
    a3 = D.block("A3", 8, 10, -0.9, 0.3, "Jetson Nano", [("b", 9, "序列"), ("r", -0.3, "USB")], pad=0.4)
    D.w(D.pin(a1, "序列#2"), D.pin(a2, "序列#1"), a="序列")
    D.w(D.pin(a1, "5 V"), D.pin(a2, "5 V"), a="5 V")
    D.w(D.pin(a3, "序列"), D.pin(a1, "序列#3"), dash="1.5 1", a="推定")
    for tag, zh, r, src, pin, tick in (("A4", "Wi-Fi 模組", 2.2, a1, "序列#1", "序列"), ("A5", "數傳模組", 6.8, a2, "序列#2", "序列"), ("A6", "遙控接收機", 8.0, a2, "PWM 入", "PWM")):
        b = D.block(tag, 3, 4.4, r - 0.5, r + 0.5, zh, [("r", r, "埠")], pad=0.4)
        D.w(D.pin(b, "埠"), D.pin(src, pin), a=tick)
        D.cable((D.X(6.3), Y(r)), tick)
    for tag, disp, zh, r, src, pin, tick in (("M11", "M11–M18", "髖伺服 ×8", 2.2, a1, "PWM ×8", "PWM ×8"), ("U21", "U21–U24", "輪馬達驅動 ×4", 3.4, a1, "PWM ×4", "PWM ×4（速度與方向）"),
                                              ("U11", "U11–U14", "電調 ×4", 6.8, a2, "PWM ×4", "PWM ×4"), ("B1", None, "電流電壓感測", 8.0, a2, "電源／感測", "5 V＋電流、電壓（序列）"),
                                              ("B2", None, "立體相機", -0.3, a3, "USB", "USB")):
        b = D.block(tag, 16, 18, r - 0.5, r + 0.5, zh, [("l", r, "訊號")], pad=0.4, disp=disp)
        D.w(D.pin(src, pin), D.pin(b, "訊號"), a=tick)
        D.cable((D.X(12.2), Y(r)), tick)
    D.note("本圖用單線表示訊號線（一條線代表一束線），線旁的數字是線號。主控制器管姿態（髖伺服）與輪速，飛行控制器管推進器，兩者用序列埠互通，主控制器的 5 V 取自飛行控制器。"
           "飛行控制器的電源與電流、電壓訊號來自 B1。虛線是推定：Jetson Nano 與立體相機是論文後段（Fig. 7）加上的自主導航配備，接線方式與供電論文沒有畫。")
    D.note("動作捕捉電腦與地面站電腦經 Wi-Fi 連到 A4，地面站另經 915 MHz 數傳連到 A5，遙控發射機連到 A6（都是無線，圖上不畫）。")
    return P.solve()


if __name__ == "__main__":
    P = build()
    ok = P.report()
    out = Path(__file__).resolve().parents[1] / "out" / "sheets"
    out.mkdir(parents=True, exist_ok=True)
    (out / "elec_m4.json").write_text(json.dumps(fragments(P, TABLES, [NOTE], "M4-EL-", start=11), ensure_ascii=False), encoding="utf-8")
    if len(sys.argv) > 1:
        prev = Path(sys.argv[1])
        prev.mkdir(parents=True, exist_ok=True)
        for S, d in P.pages():
            S.frame(f"展開圖 {d.no}：{d.title}", f"M4-EL-1{d.no}", notes=[NOTE])
            (prev / f"m4_{d.no}.svg").write_text(S.svg(), encoding="utf-8")
    sys.exit(0 if ok else 1)
