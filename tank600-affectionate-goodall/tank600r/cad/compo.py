"""組成圖：把一個組件的組成零件拉開畫成分解等角圖，每種零件一個件號圈，右邊列清單。各圖冊共用。

圖框由呼叫端加（TANK600 兩本用 Sheet.frame；KY ROVER、M4 用自己的圖框，取 Sheet.o 當片段）。
"""
from cadquery import Vector as V

from draw import VIEWS, bounds, hlr, proj
from geo import compound
from sheet import Sheet, fmt

NOTE_BUY = "採購件。內部構造依這類產品的一般做法繪製，用來說明組成與維修時的拆裝順序，不是原廠內部圖；外形與安裝尺寸以選定型號的型錄為準。"
NOTE_MAKE = "圈號對應右表；各零件的尺寸見零件圖。"


def _anchor(shape, N, X):
    """件號圈的引線起點：這個零件自己的可見線上、最靠近零件中心的一點（中心常落在孔裡或零件之間的空隙）。"""
    c = shape.Center()
    px, py = proj((c.x, c.y, c.z), N, X)
    ls = hlr(shape, N, X)[0]
    return min((p for ln in ls for p in ln), key=lambda p: (p[0] - px) ** 2 + (p[1] - py) ** 2) if ls else (px, py)


def sheet(subs, title, head, model="", spec="", ymax=248):
    """subs = [dict(name, spec, qty, shape, ex[, ref])]；head = 右上角資料表 [[欄, 值], …]；model = 對應型號（折行）；spec = 清單下方的說明。
    ex = None 的零件由組件中心往外推開；ref = True 的零件只畫、不編號（跟前面同名的那一列是同一種）。回傳 (Sheet, 比例文字)。"""
    S = Sheet()
    N, X = VIEWS["iso"]
    ctr = compound(*[u["shape"] for u in subs]).Center()
    moved = []
    for u in subs:
        ex = u.get("ex")
        if ex is None:
            cu = u["shape"].Center()
            ex = ((cu.x - ctr.x) * 0.9, (cu.y - ctr.y) * 0.9, (cu.z - ctr.z) * 0.9)
        moved.append(u["shape"].translate(V(*ex)))
    lines = hlr(compound(*moved), N, X)[0]
    b = bounds(lines)
    ax, ay, aw, ah = 34, 30, 206, 208
    s = min(aw / (b[2] - b[0]), ah / (b[3] - b[1]), 4.0) * 0.92            # 小零件最多放大到約 4 倍
    cx, cy = ax + aw / 2, ay + ah / 2
    fx = lambda x: cx + (x - (b[0] + b[2]) / 2) * s
    fy = lambda y: cy - (y - (b[1] + b[3]) / 2) * s
    S.view(lines, fx, fy, 0.16)
    pts, rows = [], []
    for u, m in zip(subs, moved):
        if u.get("ref"):
            continue
        px, py = _anchor(m, N, X)
        no = f"{len(rows) + 1:02d}"
        pts.append((fx(px), fy(py), no))
        rows.append([no, u["name"], str(u["qty"]), u["spec"]])
    S.balloons(pts, (ax, ay + 2, ax + aw, ay + ah - 2), 3.3, pitch=8.6)
    sc = "1 : " + fmt(1 / s) if s < 1 else fmt(s) + " : 1"
    S.text(cx, 20, f"{title}（分解等角，約 {sc}）", 3.2, "middle", 700)
    px0, pw = 266, 140
    y = S.table(px0, 16, [28, pw - 28], head, 4.6, 2.3)
    if model:
        S.text(px0, y + 6, "對應型號／規格", 2.4, weight=700)
        y += 9.5 + S.wrap(px0, y + 10.5, model, pw, 2.3) - 3
    rh = 4.5 if len(rows) <= 22 else 4.0
    y = S.table(px0, y + 5, [9, 50, 11, pw - 70], rows, rh, 2.25 if len(rows) <= 22 else 2.1, head=["圈", "組成零件", "數量", "規格"], aligns=["start", "start", "end"])
    if spec and y + 8 < ymax:
        S.wrap(px0, y + 7, spec, pw, 2.3, col="#333")
    return S, sc
