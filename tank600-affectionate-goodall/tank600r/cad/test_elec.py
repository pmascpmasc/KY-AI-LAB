#!/usr/bin/env python3
"""各車展開圖的動作驗證：照圖上的接線做邏輯模擬（iec_sim.py），檢查上電、啟動、急停、升降等順序。

  python3 tank600r/cad/test_elec.py          （M4 沒有繼電器邏輯，只做連線檢查）
每一條 check 都是「這張圖應該做到的事」；圖上少接一條線、接點畫錯型式、電源互等，都會讓它失敗。
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "tank600" / "cad"))
import elec_ky  # noqa: E402
import elec_m4  # noqa: E402
import elec_r  # noqa: E402
import elec_std  # noqa: E402
from iec_sim import Sim, bms, dcdc, driver, module, safety  # noqa: E402

FAIL = []


def check(name, cond):
    print(("  通過  " if cond else "  失敗  ") + name)
    if not cond:
        FAIL.append(name)


def std():
    print("TANK600 原機")
    P = elec_std.build()
    assert not P.errors, P.errors
    S = Sim(P, plus=["L+", "12B"], blocks=[dcdc("U1"), driver("A2", ["D1 升", "D2 降", "D3 啟動", "D4 允許"], ("+12V", "GND")),
                                           module("A3", ("+12V", "GND"), {"IN1": "K2", "IN2": "K3", "IN3": "K6", "IN4": "K7"})])
    LINK = {"SA1", "A2:D4 允許"}
    S.run()
    check("鑰匙關：K1、K5 都不吸合，12 V 控制電源沒電，熄火線接地", not S.active("K1") and not S.active("K5") and not S.hot("A2", "+12V") and S.gnd("T1", "熄火"))
    S.run({"SA1"})
    check("鑰匙開但遙控沒連上：12 V 有電，K5、K1 不吸合，熄火線仍接地", S.hot("A2", "+12V") and not S.active("K5") and not S.active("K1") and S.gnd("T1", "熄火"))
    S.run(LINK)
    check("鑰匙開＋遙控連上：K7 → K5 → K1 吸合，驅動器有電，熄火線放開", S.active("K7") and S.active("K5") and S.active("K1") and S.hot("A1", "B+") and not S.gnd("T1", "熄火"))
    check("　　警示燈與電壓錶通電", S.powered("HL1") and S.powered("PV1"))
    S.run(LINK | {"SB1"})
    check("按啟動鈕：K4 吸合、啟動馬達通電", S.active("K4") and S.powered("M5"))
    S.run(LINK | {"A2:D3 啟動"})
    check("遙控啟動：K6 → K4 吸合、啟動馬達通電", S.active("K6") and S.active("K4") and S.powered("M5"))
    S.run({"SA1", "SB1"})
    check("主接觸器沒吸合時按啟動鈕：K4 不吸合（K1 輔助接點互鎖）", not S.active("K4") and not S.powered("M5"))
    S.run(LINK | {"SB0"})
    check("急停：K1、K5 釋放，驅動器斷電，熄火線接地", not S.active("K1") and not S.active("K5") and not S.hot("A1", "B+") and S.gnd("T1", "熄火"))
    S.run(LINK | {"SB0", "SB1"})
    check("急停中按啟動鈕：啟動馬達不動", not S.powered("M5"))
    up = S.run(LINK | {"A2:D1 升"}).powered("M3"), S.powered("M4"), list(S.shorts)
    dn = S.run(LINK | {"A2:D2 降"}).powered("M3"), S.powered("M4"), list(S.shorts)
    both = S.run(LINK | {"A2:D1 升", "A2:D2 降"}).powered("M3"), S.powered("M4"), list(S.shorts)
    check("升：兩支推桿同向通電；降：反向；沒有短路", up[0] != 0 and up[0] == up[1] and dn[0] == -up[0] and dn[1] == -up[1] and not up[2] and not dn[2])
    check("升降同時下指令：推桿不通電，也不短路", both[0] == 0 and both[1] == 0 and not both[2])
    S.run({"SA1", "A2:D4 允許", "A2:D1 升", "SB0"})
    check("急停中下升降指令：推桿不通電", S.powered("M3") == 0)


def tank_r(v):
    print(elec_r.NAMES[v])
    P = elec_r.build(v)
    assert not P.errors, P.errors
    blocks = [bms("BT1"), dcdc("PS1"), dcdc("PS2"), safety("KS"), driver("U0", ["DO1 升", "DO2 降"] + (["DO3 運轉", "DO4 啟動"] if v == "D" else []), ("12V", "GND")),
              module("A3", ("DC+", "DC−"), {"IN1": "K2", "IN2": "K3", "IN3": "K4"})]
    if v == "D":
        blocks.append(module("A4", ("DC+", "DC−"), {"IN1": "K6", "IN2": "K7"}))
    S = Sim(P, plus=["12B"] if v == "D" else [], blocks=blocks)
    drives = ["U1", "U2"] + (["U3"] if v == "E" else [])
    ON = {"S0", "K8"}
    S.run()
    check("鑰匙關：電池不輸出，24 V 沒電", not S.hot("PS1", "IN+") and not S.hot("KS", "A1"))
    S.run(ON)
    check("鑰匙開：24 V、12 V 有電（保險絲盒在 K1 之前）；還沒按啟動鈕，K1 不吸合、STO 斷開", S.hot("KS", "A1") and S.hot("U0", "12V") and not S.active("K1") and not any(S.hot(d, "STO1") for d in drives))
    S.run(ON | {"S2"})
    check("按啟動鈕：安全繼電器吸合 → K0、KT1、K1 吸合，驅動器有電", S.active("K0") and S.active("KT1") and S.active("K1") and S.hot("U1", "DC+") and S.hot("U2", "DC+"))
    check("　　各驅動器的 STO1、STO2 都有電，推桿電源繼電器 K4 吸合", all(S.hot(d, "STO1") and S.hot(d, "STO2") for d in drives) and S.active("K4"))
    S.run(ON)
    check("放開啟動鈕：安全繼電器自保持，K1 仍吸合", S.active("K1"))
    up = S.run(ON | {"U0:DO1 升"}).powered("A1"), S.powered("A2"), list(S.shorts)
    dn = S.run(ON | {"U0:DO2 降"}).powered("A1"), S.powered("A2"), list(S.shorts)
    both = S.run(ON | {"U0:DO1 升", "U0:DO2 降"}).powered("A1"), S.powered("A2"), list(S.shorts)
    check("升：兩支推桿同向通電；降：反向；同時下指令不通電；都沒有短路", up[0] != 0 and up[0] == up[1] and dn[0] == -up[0] and dn[1] == -up[1] and both[:2] == (0, 0) and not (up[2] or dn[2] or both[2]))
    if v == "D":
        S.run(ON | {"U0:DO3 運轉"})
        check("引擎運轉指令：K6 吸合，斷油電磁閥 Y1 通電、熄火線放開；啟動馬達不動", S.active("K6") and S.powered("Y1") and not S.gnd("T1", "熄火") and not S.powered("M4"))
        S.run(ON | {"U0:DO3 運轉", "U0:DO4 啟動"})
        check("引擎啟動指令：K7 → 啟動電磁開關 K5 吸合，啟動馬達通電", S.active("K7") and S.active("K5") and S.powered("M4"))
    S.run(ON | {"S1"} | ({"U0:DO3 運轉", "U0:DO1 升"} if v == "D" else {"U0:DO1 升"}))
    check("急停：K0、K1、K4 釋放，STO 斷開，推桿不通電" + ("，斷油電磁閥斷電、熄火線搭鐵" if v == "D" else ""),
          not S.active("K0") and not S.active("K1") and not S.active("K4") and not any(S.hot(d, "STO1") or S.hot(d, "STO2") for d in drives) and S.powered("A1") == 0 and (v == "E" or (not S.powered("Y1") and S.gnd("T1", "熄火"))))
    S.run(ON)
    check("鬆開急停但沒按啟動鈕：不會自行復歸", not S.active("K1"))
    S.run(ON | {"S2"})
    S.run({"S0"})
    check("遙控急停（K8 釋放）：K1 釋放、STO 斷開", not S.active("K1") and not S.hot("U1", "STO1"))


def ky():
    print("KY ROVER-01")
    P = elec_ky.build()
    assert not P.errors, P.errors
    S = Sim(P, plus=["L+"], blocks=[dcdc("U1"), dcdc("U2"), safety("K3")])
    drives = ["A1", "A2", "A3", "A4"]
    S.run()
    check("插上電池：24 V、12 V 有電（F5、F6 在 K1 之前）；K1 不吸合、STO 斷開", S.hot("K3", "A1") and S.hot("U0", "12V") and not S.active("K1") and not any(S.hot(d, "STO1") for d in drives))
    S.run({"S2"})
    check("按復歸鈕：K3 吸合 → K2、KT1、K1 吸合，四台驅動器有電且 STO 接通", S.active("K2") and S.active("KT1") and S.active("K1") and all(S.hot(d, "DC+") and S.hot(d, "STO1") and S.hot(d, "STO2") for d in drives))
    S.run()
    check("放開復歸鈕：自保持，K1 仍吸合", S.active("K1"))
    check("　　燈條、主控電腦、驅動器邏輯電源通電", S.powered("E1") and S.powered("E2") and S.powered("U0") and all(S.powered(d) for d in drives))
    S.run({"S1"})
    check("急停：K1、K2 釋放，STO 斷開", not S.active("K1") and not S.active("K2") and not any(S.hot(d, "STO1") or S.hot(d, "STO2") for d in drives))
    S.run()
    check("鬆開急停但沒按復歸：不會自行復歸", not S.active("K1"))
    check("全程沒有短路", not S.shorts)


def m4():
    print("M4 變形機器人")
    P = elec_m4.build()
    check("連線檢查沒有錯誤", not P.errors)
    S = Sim(P, plus=["24V"], blocks=[dcdc("U1"), dcdc("U2")]).run()
    check("24 V 有電時：四顆電調、四顆輪馬達驅動、八顆髖伺服都有電，沒有短路",
          all(S.hot(f"U1{k}", "V+") and S.gnd(f"U1{k}", "GND") for k in range(1, 5)) and all(S.hot(f"U2{k}", "VM") for k in range(1, 5)) and all(S.powered(f"M1{k}") for k in range(1, 9)) and not S.shorts)


if __name__ == "__main__":
    std()
    tank_r("D")
    tank_r("E")
    ky()
    m4()
    print(f"\n{'全部通過' if not FAIL else f'失敗 {len(FAIL)} 項'}")
    sys.exit(1 if FAIL else 0)
