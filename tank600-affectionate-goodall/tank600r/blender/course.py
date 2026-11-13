"""沙崙越野賽道（Python 版）：與 tank600/viewer/src/course.js 相同的尺寸、地形高度函式與路線。
Blender 建賽道用；verify_course.py 會逐點比對兩個版本。座標同原始定義：x 沿車道、z 橫向、y 向上（m）。"""
import math

W = dict(L=96, ZO=4.5, ZR=-4.5, laneW=2.4, hurdles=[[14.5, 0.05], [17, 0.1], [19.5, 0.15], [22, 0.2]], mud=[31.4, 51.4],
         stairs=dict(x0=76, rise=0.2, n=5, slope=35, width=1.2, platform=4, ramp=20), pitch=[72.7, 92.7], gravel=[31.4, 51.4],
         loop=[[96, 4.5], [102, 7], [109.5, 8.5], [117, 6], [120.5, -2], [117, -10], [109.5, -12], [102, -9], [96, -4.5]])
_s = W["stairs"]
_tread = _s["rise"] / math.tan(math.radians(_s["slope"]))
_px0 = _s["x0"] + _s["n"] * _tread
_top = _s["rise"] * _s["n"]
_ramp = _top / math.tan(math.radians(_s["ramp"]))
ST = dict(tread=_tread, px0=_px0, pEnd=_px0 + _s["platform"], rampLen=_ramp, rEnd=_px0 + _s["platform"] + _ramp, top=_top)
T15 = math.tan(math.radians(15))


def _saw(i, t):
    return T15 * abs((((i + t) % 2.4) + 2.4) % 2.4 - 1.2)


def h_cross(i, t):
    e = t / 2.4
    n = max(0.0, min(1.0, i / 1.2, (20 - i) / 1.2))
    return 0.002 + (0.02 + _saw(i, 0) * (1 - e) + _saw(i, 1.2) * e) * n


def h_gravel(i, t):
    n = max(0.0, math.sin(math.pi * i / 20)) ** 0.75 * (0.88 + 0.12 * math.sin(math.pi * t / 2.4))
    return max(0.02, n * 0.94 + 0.04 * (math.sin(i * 7.1 + t * 3.3) + math.sin(i * 13.7 - t * 9.1)) * 0.5)


def h_mud(i, t):
    return 0.03 + 0.03 * math.sin(i * 1.7) * math.cos(t * 2.3)


def height(x, z):
    e, n = z - W["ZO"], z - W["ZR"]
    if abs(e) <= 1.2:
        for s, r in W["hurdles"]:
            if abs(x - s) <= 0.05:
                return r
        if W["mud"][0] <= x <= W["mud"][1]:
            return h_mud(x - W["mud"][0], e + 1.2)
        if abs(e) <= _s["width"] / 2 and _s["x0"] <= x <= ST["rEnd"]:
            if x < ST["px0"]:
                return _s["rise"] * (math.floor((x - _s["x0"]) / ST["tread"]) + 1)
            return ST["top"] if x <= ST["pEnd"] else ST["top"] * (1 - (x - ST["pEnd"]) / ST["rampLen"])
    if abs(n) <= 1.2:
        if W["pitch"][0] <= x <= W["pitch"][1]:
            return h_cross(x - W["pitch"][0], n + 1.2)
        if W["gravel"][0] <= x <= W["gravel"][1]:
            return h_gravel(x - W["gravel"][0], n + 1.2)
    return 0.0


def _spline(pts, n):
    out = []
    ext = [[2 * pts[0][0] - pts[1][0], 2 * pts[0][1] - pts[1][1]]] + pts + [[2 * pts[-1][0] - pts[-2][0], 2 * pts[-1][1] - pts[-2][1]]]
    dt = lambda p, q: math.hypot(p[0] - q[0], p[1] - q[1]) ** 0.5 or 1e-4
    for s in range(1, len(ext) - 2):
        r, a, o, c = ext[s - 1], ext[s], ext[s + 1], ext[s + 2]
        h, d = 0.0, dt(r, a)
        u = d + dt(a, o)
        p = u + dt(o, c)
        for x in range(n):
            v = d + (u - d) * x / n
            pt = []
            for f in (0, 1):
                E = (d - v) / (d - h) * r[f] + (v - h) / (d - h) * a[f]
                g = (u - v) / (u - d) * a[f] + (v - d) / (u - d) * o[f]
                w = (p - v) / (p - u) * o[f] + (v - u) / (p - u) * c[f]
                U = (u - v) / (u - h) * E + (v - h) / (u - h) * g
                I = (p - v) / (p - d) * g + (v - d) / (p - d) * w
                pt.append((u - v) / (u - d) * U + (v - d) / (u - d) * I)
            out.append(pt)
    out.append(list(pts[-1]))
    return out


def _cum(pts):
    t = [0.0]
    for e in range(1, len(pts)):
        t.append(t[-1] + math.hypot(pts[e][0] - pts[e - 1][0], pts[e][1] - pts[e - 1][1]))
    return t


def _resample(pts, step):
    e = _cum(pts)
    out, r, a = [], 0, 0.0
    while a <= e[-1]:
        while r < len(e) - 2 and e[r + 1] < a:
            r += 1
        o = (a - e[r]) / ((e[r + 1] - e[r]) or 1)
        out.append([pts[r][0] + (pts[r + 1][0] - pts[r][0]) * o, pts[r][1] + (pts[r + 1][1] - pts[r][1]) * o])
        a += step
    return out


def build_route(step=0.05):
    loop = _resample(_spline(W["loop"], 40), step)

    def at(E):
        g = min(len(loop) - 2, math.floor(E * (len(loop) - 1)))
        w, U = loop[g], loop[g + 1]
        I = math.hypot(U[0] - w[0], U[1] - w[1])
        return w, [(U[0] - w[0]) / I, (U[1] - w[1]) / I]

    barriers, side, E = [], 1, 0.08
    while E < 0.95:
        p, d = at(E)
        U = [-d[1] * side, d[0] * side]
        barriers.append(dict(t=E, side=side, a=[p[0] + U[0] * 0.3, p[1] + U[1] * 0.3], b=[p[0] + U[0] * 1.7, p[1] + U[1] * 1.7], yaw=-math.atan2(U[1], U[0])))
        side *= -1
        E += 0.12
    knots = [[0, 0]] + [[b["t"], -b["side"] * 0.8] for b in barriers] + [[1, 0]]

    def offset(E):
        g = 0
        while g < len(knots) - 2 and knots[g + 1][0] < E:
            g += 1
        w = (E - knots[g][0]) / (knots[g + 1][0] - knots[g][0])
        return knots[g][1] + (knots[g + 1][1] - knots[g][1]) * (0.5 - 0.5 * math.cos(math.pi * max(0, min(1, w))))

    weave = []
    for g, E in enumerate(loop):
        w = g / (len(loop) - 1)
        _, d = at(min(w, 0.9999))
        I = offset(w)
        weave.append([E[0] - d[1] * I, E[1] + d[0] * I])
    path = _resample([[0.6, W["ZO"]], [W["L"], W["ZO"]]] + weave[1:-1] + [[W["L"], W["ZR"]], [0.6, W["ZR"]]], step)
    names = ["跨越障礙", "泥水坑", "樓梯上行與平台", "斜坡下行", "固定障礙繞行", "交叉俯仰側傾坡道", "礫石堆坡面"]
    return dict(path=path, total=_cum(path)[-1], barriers=barriers, names=names)
