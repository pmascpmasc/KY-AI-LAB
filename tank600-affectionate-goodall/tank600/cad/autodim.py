"""零件圖的自動標註：從實體的 B-rep 找出特徵（孔、軸段、圓角、倒角、各個平面的位置），畫成一頁 A3 零件圖。

  三視圖（第三角法：正視在左下、俯視在上、右側視在右）＋等角圖；虛線是隱藏線，紅色一點鏈線是中心線。
  座標尺寸：以零件左下後角為基準 0，沿 X（正視圖下方）、Z（正視圖左側）、Y（俯視圖左側）標出每個平面與孔心的位置。
  特徵標註：每種孔／軸徑／圓角／倒角一個引線，寫數量、尺寸與公差等級；右欄的「尺寸與公差表」列出上下偏差。
  公差：配合等級依 ISO 286（JIS B 0401）算出偏差；沒有標等級的尺寸依一般公差（JIS B 0405 / ISO 2768）。

零件的座標是它自己的：X = 最長方向（車削件是軸向），原點在外形的最小角。
"""
import math
import sys
from pathlib import Path

from cadquery import Vector as V
from OCP.BRepAdaptor import BRepAdaptor_Surface
from OCP.GeomAbs import GeomAbs_Cone, GeomAbs_Cylinder, GeomAbs_Plane, GeomAbs_Torus

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "tank600r" / "cad"))
from draw import VIEWS, bounds, hlr  # noqa: E402
from sheet import FS, Sheet, fmt  # noqa: E402

SCALES = [(5, "5 : 1"), (2, "2 : 1"), (1, "1 : 1"), (0.5, "1 : 2"), (0.4, "1 : 2.5"), (1 / 3, "1 : 3"), (0.25, "1 : 4"), (0.2, "1 : 5"), (0.125, "1 : 8"), (0.1, "1 : 10")]

RED = "#b03020"
BLUE = "#1a4fa0"

# ------------------------------------------------------------------ 公差
RANGES = [3, 6, 10, 18, 30, 50, 80, 120, 180, 250, 315, 400, 500]
IT = {5: [4, 5, 6, 8, 9, 11, 13, 15, 18, 20, 23, 25, 27], 6: [6, 8, 9, 11, 13, 16, 19, 22, 25, 29, 32, 36, 40],
      7: [10, 12, 15, 18, 21, 25, 30, 35, 40, 46, 52, 57, 63], 8: [14, 18, 22, 27, 33, 39, 46, 54, 63, 72, 81, 89, 97],
      9: [25, 30, 36, 43, 52, 62, 74, 87, 100, 115, 130, 140, 155], 10: [40, 48, 58, 70, 84, 100, 120, 140, 160, 185, 210, 230, 250],
      11: [60, 75, 90, 110, 130, 160, 190, 220, 250, 290, 320, 360, 400], 12: [100, 120, 150, 180, 210, 250, 300, 350, 400, 460, 520, 570, 630], 13: [140, 180, 220, 270, 330, 390, 460, 540, 630, 720, 810, 890, 970]}
# 軸的基本偏差（上偏差 es，µm）；k 是下偏差 ei
ES = {"d": [-20, -30, -40, -50, -65, -80, -100, -120, -145, -170, -190, -210, -230], "e": [-14, -20, -25, -32, -40, -50, -60, -72, -85, -100, -110, -125, -135],
      "f": [-6, -10, -13, -16, -20, -25, -30, -36, -43, -50, -56, -62, -68], "g": [-2, -4, -5, -6, -7, -9, -10, -12, -14, -15, -17, -18, -20]}
EI_K = [0, 1, 1, 1, 2, 2, 2, 3, 3, 4, 4, 4, 5]


def _rng(d):
    return next(i for i, r in enumerate(RANGES) if d <= r)


def limits(d, fit):
    """配合等級（如 'H7'、'h6'、'f8'、'k6'、'js9'、'JS9'、'N9'）→ (上偏差, 下偏差) mm。"""
    letter = fit.rstrip("0123456789")
    it = IT[int(fit[len(letter):])][_rng(d)] / 1000
    i = _rng(d)
    if letter == "H":
        return it, 0.0
    if letter == "h":
        return 0.0, -it
    if letter in ("js", "JS"):
        return it / 2, -it / 2
    if letter == "k":
        return EI_K[i] / 1000 + it, EI_K[i] / 1000
    if letter in ES:
        es = ES[letter][i] / 1000
        return es, es - it
    if letter == "N":                                   # N9：上偏差 0（鍵槽的緊配合）
        return 0.0, -it
    raise ValueError(fit)


def general(d, cls="m"):
    """一般公差（線性尺寸）：JIS B 0405 中級 m／粗級 c。"""
    t = {"m": [(3, 0.1), (6, 0.1), (30, 0.2), (120, 0.3), (400, 0.5), (1000, 0.8), (2000, 1.2)],
         "c": [(3, 0.2), (6, 0.3), (30, 0.5), (120, 0.8), (400, 1.2), (1000, 2.0), (2000, 3.0)]}[cls]
    return next((v for lim, v in t if d <= lim), t[-1][1])


def edge_tol(d):
    """倒角與圓角的一般公差。"""
    return 0.2 if d <= 3 else 0.5 if d <= 6 else 1.0


def dev(u, l):
    f = lambda v: "0" if abs(v) < 1e-9 else f"{v:+.3f}".rstrip("0").rstrip(".")
    return f"±{abs(u):.3f}".rstrip("0").rstrip(".") if abs(u + l) < 1e-9 else f"{f(u)} / {f(l)}"


# ------------------------------------------------------------------ 特徵
AX = {"x": (1, 0, 0), "y": (0, 1, 0), "z": (0, 0, 1)}


def _axis_name(d):
    for k, a in AX.items():
        if abs(abs(d[0] * a[0] + d[1] * a[1] + d[2] * a[2]) - 1) < 1e-4:
            return k
    return None


def features(shape):
    """回傳 dict：cyl（整圈圓柱：孔與軸段）、arc（不到整圈：圓角、槽端）、cham（倒角）、planes（各軸向平面的位置）。"""
    cyl, arcs, cham = {}, {}, {}
    planes = {"x": set(), "y": set(), "z": set()}
    for f in shape.Faces():
        ad = BRepAdaptor_Surface(f.wrapped)
        t = ad.GetType()
        u0, u1, v0, v1 = ad.FirstUParameter(), ad.LastUParameter(), ad.FirstVParameter(), ad.LastVParameter()
        pm = ad.Value((u0 + u1) / 2, (v0 + v1) / 2)
        pt = (pm.X(), pm.Y(), pm.Z())
        if t == GeomAbs_Plane:
            n = f.normalAt(V(*pt))
            nn = (n.x, n.y, n.z)
            k = _axis_name(nn)
            if k:
                planes[k].add(round(pt["xyz".index(k)], 2))
                continue
            nz = sorted((abs(c), i) for i, c in enumerate(nn))
            if nz[0][0] < 1e-4:                                     # 法線落在一個座標平面內的斜面：窄的才當倒角
                bb = f.BoundingBox()
                ext = [bb.xlen, bb.ylen, bb.zlen]
                a, b = ext[nz[1][1]], ext[nz[2][1]]
                if max(a, b) <= 6.5:
                    key = (round(min(a, b), 1), round(max(a, b), 1))
                    cham.setdefault(key, []).append(pt)
            continue
        if t == GeomAbs_Cylinder:
            c = ad.Cylinder()
            r, ax = c.Radius(), c.Axis()
            loc, d = ax.Location(), ax.Direction()
            dd = (d.X(), d.Y(), d.Z())
            k = _axis_name(dd)
            n = f.normalAt(V(*pt))
            w = [pt[i] - (loc.X(), loc.Y(), loc.Z())[i] for i in range(3)]
            t_ax = sum(w[i] * dd[i] for i in range(3))
            rad = [w[i] - t_ax * dd[i] for i in range(3)]
            ext = n.x * rad[0] + n.y * rad[1] + n.z * rad[2] > 0
            base = [(loc.X(), loc.Y(), loc.Z())[i] - sum((loc.X(), loc.Y(), loc.Z())[j] * dd[j] for j in range(3)) * dd[i] for i in range(3)]   # 軸線上離原點最近的點
            sgn = 1 if (dd[0] + dd[1] + dd[2]) > 0 else -1
            a0, a1 = sorted(((loc.X() * dd[0] + loc.Y() * dd[1] + loc.Z() * dd[2]) + v * 1) * sgn for v in (v0, v1))
            key = (k or tuple(round(sgn * c, 3) for c in dd), tuple(round(c, 2) for c in base), round(r, 3), ext, round(a0, 1), round(a1, 1))
            g = cyl.setdefault(key, dict(span=0.0, a0=a0, a1=a1, pt=pt, axis=k, base=base, r=r, ext=ext, dir=dd))
            g["span"] += u1 - u0
            g["a0"], g["a1"] = min(g["a0"], a0), max(g["a1"], a1)
            continue
        if t == GeomAbs_Cone:
            c = ad.Cone()
            d = c.Axis().Direction()
            L = abs(v1 - v0) * math.cos(c.SemiAngle())
            rr = abs(v1 - v0) * abs(math.sin(c.SemiAngle()))
            if max(L, rr) <= 6.5:
                cham.setdefault((round(min(L, rr), 1), round(max(L, rr), 1)), []).append(pt)
            continue
        if t == GeomAbs_Torus:
            arcs.setdefault(round(ad.Torus().MinorRadius(), 2), []).append((pt, None))
    full = []
    for g in cyl.values():
        if g["span"] > 1.5 * math.pi:                                # 整圈，或被鍵槽切掉一小段的孔
            full.append(g)
        else:
            arcs.setdefault(round(g["r"], 2), []).append((g["pt"], g["axis"]))
    return dict(cyl=full, arc=arcs, cham=cham, planes=planes)


# ------------------------------------------------------------------ 零件圖
def _stagger(vals, to_px, pitch):
    """座標標註的文字位置：照順序排，太近的往後推。回傳 [(值, 線的位置, 字的位置)]。"""
    out, last = [], -1e9
    for v in sorted(vals):
        p = to_px(v)
        q = max(p, last + pitch)
        out.append((v, p, q))
        last = q
    return out


def part_page(shape, spec, no, title):
    """spec：mat 材質、finish 表面處理、heat 熱處理、tol 'm'|'c'、ra 粗糙度、fits {('h'|'s', 直徑): 等級}、
    notes [備註...]、rows [(項目, 內容)...]、ordinates False = 採購件，只標外形與圓柱。"""
    S = Sheet()
    bb = shape.BoundingBox()
    lx, ly, lz = bb.xlen, bb.ylen, bb.zlen
    F = features(shape)
    cls = spec.get("tol", "m")
    ordi = spec.get("ordinates", True)
    gap, aw, ah = 40, 226, 182
    s, sname = next(((k, n) for k, n in SCALES if (lx + ly) * k + gap <= aw and (lz + ly) * k + gap <= ah), SCALES[-1])
    x0 = 46
    yb = min(232, 22 + (212 + lz * s + gap + ly * s) / 2)          # 三視圖整塊在圖框裡上下置中
    fx = lambda x: x0 + (x - bb.xmin) * s
    fz = lambda z: yb - (z - bb.zmin) * s
    yt_b = yb - lz * s - gap
    fy = lambda y: yt_b - (y - bb.ymin) * s
    xr = x0 + lx * s + gap
    fyr = lambda y: xr + (y - bb.ymin) * s
    views = {"side": (fx, fz), "top": (fx, fy), "front": (fyr, fz)}
    for name in ("side", "top", "front"):
        vis, hid = hlr(shape, *VIEWS[name], hidden=True, defl=min(0.4, 0.06 / s))
        S.view(hid, *views[name], w=0.1, col="#666", dash="1.2 0.8")
        S.view(vis, *views[name], w=0.25)
    # 中心線
    for g in F["cyl"]:
        k, b, r = g["axis"], g["base"], g["r"]
        if not k:
            continue
        e = max(2.5, r * s * 0.35)
        cl = dict(w=0.1, col=RED, dash="4 0.8 0.6 0.8")
        if k == "y":
            S.line(fx(b[0]) - r * s - e, fz(b[2]), fx(b[0]) + r * s + e, fz(b[2]), **cl); S.line(fx(b[0]), fz(b[2]) - r * s - e, fx(b[0]), fz(b[2]) + r * s + e, **cl)
            S.line(fx(b[0]), fy(g["a0"]) + e, fx(b[0]), fy(g["a1"]) - e, **cl); S.line(fyr(g["a0"]) - e, fz(b[2]), fyr(g["a1"]) + e, fz(b[2]), **cl)
        elif k == "z":
            S.line(fx(b[0]) - r * s - e, fy(b[1]), fx(b[0]) + r * s + e, fy(b[1]), **cl); S.line(fx(b[0]), fy(b[1]) - r * s - e, fx(b[0]), fy(b[1]) + r * s + e, **cl)
            S.line(fx(b[0]), fz(g["a0"]) + e, fx(b[0]), fz(g["a1"]) - e, **cl); S.line(fyr(b[1]), fz(g["a0"]) + e, fyr(b[1]), fz(g["a1"]) - e, **cl)
        else:
            S.line(fyr(b[1]) - r * s - e, fz(b[2]), fyr(b[1]) + r * s + e, fz(b[2]), **cl); S.line(fyr(b[1]), fz(b[2]) - r * s - e, fyr(b[1]), fz(b[2]) + r * s + e, **cl)
            S.line(fx(g["a0"]) - e, fz(b[2]), fx(g["a1"]) + e, fz(b[2]), **cl); S.line(fx(g["a0"]) - e, fy(b[1]), fx(g["a1"]) + e, fy(b[1]), **cl)

    # 外形尺寸
    S.dim_h(fx(bb.xmin), fx(bb.xmax), yb + (18 if ordi else 0), yb + (26 if ordi else 9), fmt(lx))
    S.dim_v(fz(bb.zmax), yb, x0 - (19 if ordi else 0), x0 - (27 if ordi else 10), fmt(lz))
    S.dim_v(fy(bb.ymax), yt_b, x0 - (19 if ordi else 0), x0 - (27 if ordi else 10), fmt(ly))
    S.dim_h(xr, xr + ly * s, yb, yb + 9, fmt(ly))

    # 座標尺寸（基準 = 最小角）
    if ordi:
        cx = {"x": set(F["planes"]["x"]), "y": set(F["planes"]["y"]), "z": set(F["planes"]["z"])}
        for g in F["cyl"]:
            for k in "xyz":
                if g["axis"] and k != g["axis"]:
                    cx[k].add(round(g["base"]["xyz".index(k)], 2))
        o = (bb.xmin, bb.ymin, bb.zmin)
        for k in "xyz":
            cx[k] = sorted({round(v - o["xyz".index(k)], 1) for v in cx[k]})
            if len(cx[k]) > 22:                                     # 太多（齒、散熱片）：只留頭尾與等距抽樣
                cx[k] = sorted(set(cx[k][:: max(1, len(cx[k]) // 20)] + [cx[k][-1]]))
        for v, p, q in _stagger(cx["x"], lambda v: fx(v + bb.xmin), 3.1 * FS):
            S.line(p, yb + 1, p, yb + 4, 0.1, col=BLUE); S.line(p, yb + 4, q, yb + 6.5, 0.1, col=BLUE)
            S.text(q + 0.9, yb + 7.2, fmt(v), 2.2, "end", rot=-90, col=BLUE)
        for v, p, q in _stagger(cx["z"], lambda v: -fz(v + bb.zmin), 2.9 * FS):
            S.line(x0 - 1, -p, x0 - 4, -p, 0.1, col=BLUE); S.line(x0 - 4, -p, x0 - 6.5, -q, 0.1, col=BLUE)
            S.text(x0 - 7.2, -q + 0.8, fmt(v), 2.2, "end", col=BLUE)
        for v, p, q in _stagger(cx["y"], lambda v: -fy(v + bb.ymin), 2.9 * FS):
            S.line(x0 - 1, -p, x0 - 4, -p, 0.1, col=BLUE); S.line(x0 - 4, -p, x0 - 6.5, -q, 0.1, col=BLUE)
            S.text(x0 - 7.2, -q + 0.8, fmt(v), 2.2, "end", col=BLUE)

    # 特徵標註
    fits = spec.get("fits", {})
    rows, calls = [], []
    groups = {}
    for g in F["cyl"]:
        # 同軸同直徑、被槽隔開的幾段軸徑算同一個特徵；孔則依深度分開（兩端各一個軸承座 = 2 個）
        groups.setdefault((g["ext"], round(2 * g["r"], 2), g["axis"], tuple(round(c, 1) for c in g["base"]) if g["ext"] else round(g["a1"] - g["a0"], 1)), []).append(g)
    c45 = math.cos(math.pi / 4)
    for (ext, d, k, ln), gs in sorted(groups.items(), key=lambda kv: (kv[0][0], -kv[0][1])):
        fit = fits.get(("s" if ext else "h", d))
        through = not ext and k and abs(ln - (lx, ly, lz)["xyz".index(k)]) < 0.6
        if ext:
            ln = sum(q["a1"] - q["a0"] for q in gs)
            gs = [max(gs, key=lambda q: q["a1"] - q["a0"])]
        lab = f"{len(gs)}×" if len(gs) > 1 else ""
        lab += f"Ø{fmt(d) if abs(d - round(d, 1)) < 1e-6 else d:}" + (f" {fit}" if fit else "")
        depth = "" if ext else ("貫穿" if through else f"深 {fmt(ln)}")
        g = gs[0]
        b, r = g["base"], g["r"]
        if k is None:                                              # 斜面上的孔：引線指到它在正視圖上的位置
            anchor = ("side", g["pt"][0], g["pt"][2])
        elif ext:
            mid = (g["a0"] + g["a1"]) / 2
            anchor = {"x": ("side", mid, b[2] + r), "z": ("side", b[0] + r, mid), "y": ("top", b[0] + r, mid)}[k]
        else:
            ang = math.pi / 4 + len(calls) * 0.9
            ca, sa = math.cos(ang), math.sin(ang)
            anchor = {"y": ("side", b[0] + r * ca, b[2] + r * sa), "z": ("top", b[0] + r * ca, b[1] + r * sa), "x": ("front", b[1] + r * ca, b[2] + r * sa)}[k]
        calls.append((anchor, lab + (f" {depth}" if depth else "")))
        u, l = limits(d, fit) if fit else (general(d, cls), -general(d, cls))
        rows.append([("軸徑 " if ext else "孔 ") + f"Ø{fmt(d) if abs(d - round(d, 1)) < 1e-6 else d}" + (f" {fit}" if fit else ""), str(len(gs)), dev(u, l), (f"長 {fmt(ln)}" if ext else depth)])
    for r, lst in sorted(F["arc"].items()):
        pt, k = lst[0]
        anchor = {"y": ("side", pt[0], pt[2]), "z": ("top", pt[0], pt[1]), "x": ("front", pt[1], pt[2]), None: ("side", pt[0], pt[2])}[k]
        calls.append((anchor, (f"{len(lst)}×" if len(lst) > 1 else "") + f"R{fmt(r)}"))
        rows.append([f"圓角 R{fmt(r)}", str(len(lst)), f"±{edge_tol(r)}", ""])
    for (a, b), lst in sorted(F["cham"].items()):
        pt = lst[0]
        name = f"C{fmt(a)}" if abs(a - b) < 0.11 else f"{fmt(a)}×{fmt(b)}"
        calls.append((("side", pt[0], pt[2]), (f"{len(lst)}×" if len(lst) > 1 else "") + name))
        rows.append([f"倒角 {name}", str(len(lst)), f"±{edge_tol(max(a, b))}", ""])
    rows += [list(r) for r in spec.get("keydims", [])]                # 關鍵尺寸的指定公差（幾何上抓不到的：孔距、長度、幾何公差）
    for extra in spec.get("calls", []):                                # 手動加的標註：(視圖, u, v, 文字)
        calls.append(((extra[0], extra[1] + (bb.ymin if extra[0] == "front" else bb.xmin), extra[2] + (bb.ymin if extra[0] == "top" else bb.zmin)), extra[3]))
    cen = {"side": (x0 + lx * s / 2, yb - lz * s / 2), "top": (x0 + lx * s / 2, yt_b - ly * s / 2), "front": (xr + ly * s / 2, yb - lz * s / 2)}
    used = []
    for i, (anchor, lab) in enumerate(calls):
        if not anchor:
            continue
        vw, u, v = anchor
        fu, fv = views[vw]
        px, py = fu(u), fv(v)
        dx = 1 if px >= cen[vw][0] else -1
        dy = -1 if py <= cen[vw][1] else 1
        if vw == "side":
            dy = -1                                                   # 正視圖下方留給座標尺寸，引線一律往上
        if vw in ("top", "side"):
            dx = 1                                                    # 俯視圖、正視圖的左邊留給座標尺寸，引線一律往右
        L = 7
        tx, ty = px + dx * L, py + dy * L
        while any(abs(ty - yy) < 3.4 * FS and abs(tx - xx) < 34 for xx, yy in used) and L < 44:
            L += 3.6
            tx, ty = px + dx * L * 0.8, py + dy * L
        tw = sum(2.4 * FS * (1.0 if ord(c) > 0x2E7F else 0.55) for c in lab) + 3
        if dx < 0 and tx - tw < 13:                                  # 往左會超出圖框：改往右
            dx, tx = 1, px + L * 0.8
        if dx > 0 and tx + tw > 286:
            dx, tx = -1, px - L * 0.8
        used.append((tx, ty))
        S.leader(px, py, tx, ty, lab, "start" if dx > 0 else "end", 2.4)

    # 等角圖
    iso = hlr(shape, *VIEWS["iso"], defl=min(0.4, 0.1 / s))[0]
    b = bounds(iso)
    top = yt_b - ly * s                                              # 俯視圖上緣
    if top - 34 > 44:                                                # 上方有空：等角圖放在三視圖上方
        bw, bh = 150, min(78, top - 40)
        ix, iy = x0 + 100, 22 + (top - 22 - 10) / 2
        cap_y = iy + bh / 2 + 5
    else:                                                            # 否則放在俯視圖右邊（不超出到資料欄）
        bw, bh = max(min(ly * s, 284 - xr), 40), max(ly * s, 46)
        ix, iy = min(xr + bw / 2, 284 - bw / 2), yt_b - bh / 2 - 4
        cap_y = yt_b + 2
    si = min(bw / (b[2] - b[0]), bh / (b[3] - b[1])) * 0.9
    S.view(iso, lambda x: ix + (x - (b[0] + b[2]) / 2) * si, lambda y: iy - (y - (b[1] + b[3]) / 2) * si, 0.14)
    for (tx, ty, t) in ((x0 + lx * s / 2, yb + (34 if ordi else 17), "正視圖"), (x0 + lx * s / 2, yt_b - ly * s - 4, "俯視圖"), (xr + ly * s / 2, yb + 17, "右側視圖"), (ix, cap_y, "等角圖（不按比例）")):
        S.text(tx, ty, t, 2.4, "middle", col="#555")

    # 右側資料欄
    px, py, pw = 290, 16, 118
    S.text(px, py + 4, title, 4.0 if len(title) < 14 else 3.0, weight=700)
    info = [["件號", no], ["組裝層", spec.get("layer", "")], ["數量／單重", spec.get("qty", "")], ["材質", spec.get("mat", "—")], ["製程", spec.get("proc", "—")], ["表面處理", spec.get("finish", "—")]]
    if spec.get("heat"):
        info.append(["熱處理", spec["heat"]])
    info += [["一般公差", ("JIS B 0405-m（中級）" if cls == "m" else "JIS B 0405-c（粗級）") if ordi else "依型錄"], ["表面粗糙度", spec.get("ra", "Ra 6.3（未註）")],
             ["外形 X×Y×Z", f"{fmt(lx)} × {fmt(ly)} × {fmt(lz)}"]]
    info += [list(r) for r in spec.get("rows", [])]
    y = S.table(px, py + 8, [28, pw - 28], info, 4.6, 2.2)
    if rows:
        S.text(px, y + 6, "尺寸與公差表", 2.6, weight=700)
        y = S.table(px, y + 8, [42, 11, 36, 29], rows[:14], 4.3, 2.1, head=["特徵", "數量", "偏差 mm", "深／長"])
    notes = list(spec.get("notes", []))
    if ordi:
        notes += ["藍色數字是座標尺寸：由左下後角（基準 0）量到各面與孔心的距離。", "未註銳角去毛邊 C0.3；未註尺寸依一般公差。"]
    if notes:
        S.text(px, y + 6, "註記", 2.6, weight=700)
        yy = y + 10
        for i, n in enumerate(notes):
            yy += S.wrap(px, yy, f"{i + 1}. {n}", pw, 2.1) + 0.8
    return S, sname
