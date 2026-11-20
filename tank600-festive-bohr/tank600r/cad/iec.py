"""IEC 慣例的展開圖（分離表示法）與端子台配線表。各車的電氣資料（elec_*.py）共用這個模組。

做法
  Proj   一台車的電氣專案：元件表 dev、端子台 strips、若干張展開圖 Dia。
  Dia    一張展開圖。圖面分成編號的欄（電流路徑），符號放在「欄 × 列」的格點上；這裡只記資料，不直接畫。
  solve  由幾何求出網路：線端碰到線、線碰到接腳才算接上，交叉不相連。再推出線號（同電位同號，
         過端子不換號）、端子編號（依圖面位置排序）、線圈與接點的對照位置、端子台配線表，並檢查設計規則。
  pages  把圖畫到 sheet.Sheet（A3 SVG）；表格頁另有 terminal_pages / device_pages / wire_pages。

圖面慣例
  電源母線橫放在上（正）下（負），迴路由上往下畫；接點、線圈分開畫在各自的迴路，用「張.欄」互相對照。
  符號依 IEC 60617：常開接點的動片畫在左側、常閉接點的動片壓在右側的短橫線上。
  設備腳位一律留白，等選定型號後再填；方塊設備的接腳只標功能名稱。
  代號沿用各圖冊原有的兩字母代號（BT、SA、SB、XT…），端子寫成 XT1-1。
"""
import math
from collections import defaultdict

from sheet import Sheet

XL, XR = 16.0, 404.0            # 圖區左右界
Y0, RH = 66.0, 12.6             # 第 0 列的 y、列距
YB = 10.4                       # 底部母線所在的列
BLU, GRY, BRN, RED = "#1557c0", "#555", "#7a5200", "#c4101a"
INSIDE = "箱內"


def Y(r):
    return Y0 + RH * r


# ------------------------------------------------------------------ 元件規格（放進 Dia.v / Dia.h 的串列裡）
def E(k, tag="", val="", **kw):
    return dict(k=k, tag=tag, val=val, **kw)


def fuse(tag, val="", **kw): return E("fuse", tag, val, **kw)
def res(tag, val="", **kw): return E("res", tag, val, **kw)
def no(tag, val="", **kw): return E("no", tag, val, **kw)          # 常開；act = push／estop／key／ton，main = 主接點
def nc(tag, val="", **kw): return E("nc", tag, val, **kw)          # 常閉
def co(tag, val="", **kw): return E("co", tag, val, **kw)          # 轉換：上 NO、側邊 NC、下 COM；flip = NC 畫在右側
def coil(tag, val="", **kw): return E("coil", tag, val, **kw)      # 線圈；ton = 通電延時
def lamp(tag, val="", **kw): return E("lamp", tag, val, **kw)
def meter(tag, val="", **kw): return E("meter", tag, val, **kw)
def motor(tag, val="", **kw): return E("motor", tag, val, **kw)    # 直流馬達
def batt(tag, val="", **kw): return E("batt", tag, val, **kw)
def load(tag, val="", **kw): return E("load", tag, val, **kw)      # 兩腳的方框元件；pn = (上腳功能, 下腳功能)
def term(strip, **kw): return E("term", strip, **kw)               # 端子；編號在 solve 時排


# ------------------------------------------------------------------ 一張展開圖
class Dia:
    def __init__(self, proj, no, title, ncols=20):
        self.P, self.no, self.title, self.n = proj, no, title, ncols
        self.cw = (XR - XL) / ncols
        self.segs, self.els, self.refs, self.rails = [], [], [], {}
        self.funcs, self.texts, self.zones, self.marks, self.notes, self.ticks = [], [], [], [], [], []

    def X(self, c):
        return XL + (c - 0.5) * self.cw

    def at(self, c, r):
        return (self.X(c), Y(r))

    def col(self, x):
        return max(1, min(self.n, int((x - XL) / self.cw) + 1))

    def _y(self, v):
        return None if v is None else self.rails[v]["y"] if isinstance(v, str) else Y(v)

    # --- 連線
    def w(self, *pts, w=0.3, dash=None, a=None):
        for p, q in zip(pts, pts[1:]):
            if math.dist(p, q) > 0.02:
                self.segs.append(dict(p=(tuple(p), tuple(q)), w=w, dash=dash, a=a, d=self))

    def rail(self, name, r, c0=1, c1=None, w=0.5, a=None, ext=(6, 6), pot=True):
        """橫向母線，由第 c0 欄畫到第 c1 欄，兩端各多出 ext mm。同名的母線跨頁相連；pot=False 只是圖上的一段匯流線，不另立電位名稱。"""
        c1 = c1 or self.n
        x0, x1, y = self.X(c0) - ext[0], self.X(c1) + ext[1], Y(r)
        self.rails[name] = dict(name=name, y=y, x0=x0, x1=x1)
        self.w((x0, y), (x1, y), w=w, a=a)
        if pot:
            self.refs += [dict(name=name, pt=(x0, y), d=self, rail="l"), dict(name=name, pt=(x1, y), d=self, rail="r")]
        return y

    def ref(self, name, pt, to="r"):
        """線端的電位名稱（跨頁或跨區相連）。to = 箭頭方向 u／d／l／r。"""
        self.refs.append(dict(name=name, pt=tuple(pt), d=self, to=to))

    def direct(self, pt, label="", show=True):
        """標記這條線是「不經端子台、直接插接」的出箱線（電池主線、隔離馬達線、資料線）。label = 電纜編號；show=False 圖上不重複寫。"""
        self.marks.append(dict(pt=tuple(pt), label=label, d=self, show=show))

    # --- 元件
    def put(self, spec, x, y, hor=False):
        e = dict(spec, x=x, y=y, hor=hor, d=self)
        T = tr(e)
        k = e["k"]
        if k == "co":
            s = 1 if e.get("flip") else -1
            e["pins"] = [dict(n="NO", pt=T(0, -5)), dict(n="NC", pt=T(4 * s, -5)), dict(n="COM", pt=T(0, 5))]
        elif k == "term":
            e["pins"] = [dict(n="a", pt=T(0, -1.1)), dict(n="b", pt=T(0, 1.1))]
        else:
            pn = e.get("pn", ("", ""))
            e["pins"] = [dict(n=pn[0], pt=T(0, -5)), dict(n=pn[1], pt=T(0, 5))]
        self.els.append(e)
        return e

    def v(self, c, top, bot, items, w=0.3, a=None):
        """直向一串：top／bot = 列、母線名或 None（不接線）；items = [(列, 元件規格), ...]。回傳元件。"""
        x, y, out = self.X(c), self._y(top), []
        for r, spec in items:
            e = self.put(spec, x, Y(r))
            if y is not None:
                self.w((x, y), e["pins"][0]["pt"], w=w, a=a)
            y = e["pins"][-1]["pt"][1]
            out.append(e)
        yb = self._y(bot)
        if yb is not None and y is not None:
            self.w((x, y), (x, yb), w=w, a=a)
        return out

    def h(self, r, left, right, items, w=0.3, a=None):
        """橫向一串（由左到右）：left／right = 欄或 None；items = [(欄, 元件規格), ...]。"""
        gx = lambda v: None if v is None else v[0] if isinstance(v, tuple) else self.X(v)
        y, x, out = Y(r), gx(left), []
        for c, spec in items:
            e = self.put(spec, self.X(c), y, hor=True)
            if x is not None:
                self.w((x, y), e["pins"][-1]["pt"], w=w, a=a)
            x = e["pins"][0]["pt"][0]
            out.append(e)
        if right is not None and x is not None:
            self.w((x, y), (gx(right), y), w=w, a=a)
        return out

    def block(self, tag, c0, c1, r0, r1, title="", pins=(), sub="", vert=False, fill="#f7f9fc", owns=(), pad=0.42, tx=None, disp=None):
        """方塊設備。pins = [(邊 t／b／l／r, 位置（欄或列）, 功能名稱[, plug]), ...]；功能名稱可加 #n 區分同名接腳。"""
        x0, x1, y0, y1 = self.X(c0) - self.cw * pad, self.X(c1) + self.cw * pad, Y(r0), Y(r1)
        e = dict(k="block", tag=tag, val="", x=(x0 + x1) / 2, y=(y0 + y1) / 2, box=(x0, y0, x1, y1), title=title, sub=sub, vert=vert, fill=fill, owns=tuple(owns), d=self, hor=False, tx=tx, disp=disp, pins=[])
        for side, pos, lab, *opt in pins:
            pt = (self.X(pos), y0) if side == "t" else (self.X(pos), y1) if side == "b" else (x0, Y(pos)) if side == "l" else (x1, Y(pos))
            e["pins"].append(dict(n=lab, pt=pt, side=side, plug=bool(opt and opt[0])))
        self.els.append(e)
        return e

    def m3(self, tag, c, r, val="", lab="r"):
        """三相馬達：上方三支接腳 U、V、W（間距 1／4 欄）。"""
        x, y, q = self.X(c), Y(r), self.cw / 4
        e = dict(k="m3", tag=tag, val=val, x=x, y=y, d=self, hor=False, lab=lab, q=q, pins=[dict(n=n, pt=(x + i * q, y - 8.5)) for i, n in ((-1, "U"), (0, "V"), (1, "W"))])
        self.els.append(e)
        return e

    def gnd(self, pt, tag="", val=""):
        e = dict(k="gnd", tag=tag, val=val, x=pt[0], y=pt[1], d=self, hor=False, pins=[dict(n="", pt=tuple(pt))])
        self.els.append(e)
        return e

    def pin(self, e, name):
        return next(p["pt"] for p in e["pins"] if p["n"] == name)

    # --- 說明
    def func(self, c0, c1, text):
        self.funcs.append((c0, c1, text))

    def text(self, x, y, s, size=1.9, anchor="start", col="#333", weight=400):
        self.texts.append((x, y, s, size, anchor, col, weight))

    def zone(self, c0, c1, r0, r1, label, pad=0.47):
        """點鏈線框：標出同一個安裝位置（面板、引擎上…）的元件。"""
        self.zones.append((self.X(c0) - self.cw * pad, Y(r0), self.X(c1) + self.cw * pad, Y(r1), label))

    def cable(self, pt, text, anchor="start"):
        """單線表示的多芯電纜：在線上畫一道斜線並註明芯數／規格。"""
        self.ticks.append((tuple(pt), text, anchor))

    def note(self, s):
        self.notes.append(s)


def grp_named(grp):
    return any(N["named"] for N in grp)


def tw(t, size):
    """估文字寬度（mm）：中日韓字 1 個字寬，其餘 0.58。"""
    return sum(size * 1.25 * (1.0 if ord(c) > 0x2E7F else 0.58) for c in str(t))


def tr(e):
    x, y = e["x"], e["y"]
    return (lambda lx, ly: (x - ly, y + lx)) if e.get("hor") else (lambda lx, ly: (x + lx, y + ly))


# ------------------------------------------------------------------ 專案：求網路、編號、檢查
class Proj:
    def __init__(self, key, name, dev, strips, inside=INSIDE, sides=("箱內", "箱外")):
        self.key, self.name, self.dev, self.strips = key, name, dev, strips
        self.dias, self.errors, self.warns = [], [], []
        self.INSIDE, self.sides = inside, sides                # 元件表裡代表「端子台內側」的位置名稱；端子台兩側的稱呼
        self.term_title = "端子台配線表  TERMINAL CONNECTION TABLE"

    def dia(self, title, ncols=20):
        d = Dia(self, len(self.dias) + 1, title, ncols)
        self.dias.append(d)
        return d

    def loc(self, d, pt):
        return f"{d.no}.{d.col(pt[0])}"

    def inside(self, tag):
        return self.dev[tag][2] == self.INSIDE

    def solve(self):
        err = self.errors.append
        nodes = []                                             # 線段與接腳都當節點，用併查集併成網路
        for d in self.dias:
            for s in d.segs:
                nodes.append(dict(t="seg", d=d, s=s))
            for e in d.els:
                for p in e["pins"]:
                    nodes.append(dict(t="pin", d=d, e=e, p=p, pt=p["pt"]))
            for r in d.refs:
                nodes.append(dict(t="ref", d=d, r=r, pt=r["pt"]))
        par = list(range(len(nodes)))

        def find(i):
            while par[i] != i:
                par[i] = par[par[i]]
                i = par[i]
            return i

        def union(i, j):
            par[find(i)] = find(j)

        def on(p, s, tol=0.03):
            (x1, y1), (x2, y2) = s["p"]
            if not (min(x1, x2) - tol <= p[0] <= max(x1, x2) + tol and min(y1, y2) - tol <= p[1] <= max(y1, y2) + tol):
                return 0
            L = math.dist(s["p"][0], s["p"][1])
            if abs((x2 - x1) * (p[1] - y1) - (y2 - y1) * (p[0] - x1)) / L > tol:
                return 0
            return 1 if min(math.dist(p, s["p"][0]), math.dist(p, s["p"][1])) < tol else 2      # 1 = 端點，2 = 線段中間

        self.dots, by_d = [], defaultdict(list)
        for i, n in enumerate(nodes):
            by_d[n["d"].no].append(i)
        for d in self.dias:
            idx = by_d[d.no]
            si = [i for i in idx if nodes[i]["t"] == "seg"]
            pi = [i for i in idx if nodes[i]["t"] != "seg"]
            key = lambda p: (round(p[0], 1), round(p[1], 1))
            deg = defaultdict(int)                             # 每個點的線頭數：線端 1、接腳 1、被別條線從中間穿過 2
            for i in si:
                for p in nodes[i]["s"]["p"]:
                    deg[key(p)] += 1
                    for j in si:
                        if j != i and on(p, nodes[j]["s"]):
                            union(i, j)
            for i in pi:
                p = nodes[i]["pt"]
                deg[key(p)] += 1
                for j in si:
                    if on(p, nodes[j]["s"]):
                        union(i, j)
                for j in pi:
                    if j < i and math.dist(p, nodes[j]["pt"]) < 0.03:
                        union(i, j)
            for k in list(deg):
                deg[k] += 2 * sum(1 for j in si if on(k, nodes[j]["s"], 0.08) == 2)
            for k, c in deg.items():
                if c >= 3:
                    self.dots.append((d, k))
            for i in si:                                       # 懸空線頭
                for p in nodes[i]["s"]["p"]:
                    if deg[key(p)] < 2:
                        err(f"圖 {d.no} 欄 {d.col(p[0])}：線頭懸空 ({p[0]:.1f}, {p[1]:.1f})")
            for a in range(len(si)):                           # 同一直線上重疊的線
                for b in range(a):
                    (p1, p2), (q1, q2) = nodes[si[a]]["s"]["p"], nodes[si[b]]["s"]["p"]
                    if on(p1, nodes[si[b]]["s"]) and on(p2, nodes[si[b]]["s"]) or on(q1, nodes[si[a]]["s"]) and on(q2, nodes[si[a]]["s"]):
                        err(f"圖 {d.no} 欄 {d.col(p1[0])}：兩條線重疊 ({p1[0]:.1f}, {p1[1]:.1f})")
        named = {}
        for i, n in enumerate(nodes):                          # 同名電位跨頁相連
            if n["t"] == "ref":
                if n["r"]["name"] in named:
                    union(i, named[n["r"]["name"]])
                named[n["r"]["name"]] = i
        # --- 網路
        nets = defaultdict(lambda: dict(pins=[], terms=[], names=set(), segs=[], direct=[]))
        for i, n in enumerate(nodes):
            N = nets[find(i)]
            if n["t"] == "seg":
                N["segs"].append(n["s"])
            elif n["t"] == "ref":
                N["names"].add(n["r"]["name"])
            elif n["e"]["k"] == "term":
                N["terms"].append((n["e"], n["p"]["n"]))
                n["e"].setdefault("net", {})[n["p"]["n"]] = N
            else:
                N["pins"].append((n["e"], n["p"]))
                n["p"]["net"] = N
        self.nets = list(nets.values())
        for d in self.dias:
            for m in d.marks:
                hit = [N for N in self.nets if any(s["d"] is d and on(m["pt"], s) for s in N["segs"])]
                if hit:
                    hit[0]["direct"].append(m)
                    m["net"] = hit[0]
                else:
                    err(f"圖 {d.no}：直接接線標記不在線上 {m['pt']}")
        for N in self.nets:
            if len(N["pins"]) + len(N["terms"]) < 2:
                e, p = (N["pins"] or [(None, None)])[0]
                where = f"{e['tag']} {p['n']}" if e else str([t[0]['tag'] for t in N["terms"]] or N["names"])
                err(f"只接到一個接點的網路：{where}（圖 {(e or (N['terms'] or [({'d': self.dias[0]},)])[0][0])['d'].no}）")
            cls = {self.inside(e["tag"]) for e, p in N["pins"] if e["k"] != "gnd"}
            N["cls"] = "in" if cls == {True} else "out" if cls == {False} else "mix" if cls else "none"
            if N["cls"] == "mix" and not N["direct"]:
                err("箱內與箱外的元件直接相連、沒有經端子台：" + "、".join(sorted({e["tag"] for e, p in N["pins"]})))
            if N["cls"] != "mix" and N["direct"]:
                self.warns.append("多餘的直接接線標記：" + "、".join(sorted({e["tag"] for e, p in N["pins"]})))
            sizes = sorted({s["a"] for s in N["segs"] if s["a"]}, key=lambda a: float(a.split()[0]) if a.split()[0].replace(".", "").isdigit() else 0)
            N["a"] = "／".join(sizes) if len(sizes) <= 2 else "依分路"
        # --- 電位（過端子不換號）與線號
        pid = {id(N): i for i, N in enumerate(self.nets)}
        pp = list(range(len(self.nets)))

        def pf(i):
            while pp[i] != i:
                pp[i] = pp[pp[i]]
                i = pp[i]
            return i

        terms = [e for d in self.dias for e in d.els if e["k"] == "term"]
        for t in terms:
            if len(t.get("net", {})) < 2:
                err(f"端子 {t['tag']} 有一側沒接線（圖 {t['d'].no} 欄 {t['d'].col(t['x'])}）")
                continue
            pp[pf(pid[id(t["net"]["a"])])] = pf(pid[id(t["net"]["b"])])
        pots = defaultdict(list)
        for i, N in enumerate(self.nets):
            pots[pf(i)].append(N)

        def first(N):                                          # 網路在圖上最先出現的位置（張、x、y）
            pts = [(s["d"].no, min(s["p"][0][0], s["p"][1][0]), min(s["p"][0][1], s["p"][1][1])) for s in N["segs"]] + [(e["d"].no, p["pt"][0], p["pt"][1]) for e, p in N["pins"]]
            return min(pts) if pts else (99, 0, 0)

        seq = defaultdict(int)
        for grp in sorted(pots.values(), key=lambda g: min(first(N) for N in g)):
            names = set().union(*[N["names"] for N in grp])
            if len(names) > 1:
                err("不同名稱的電位接在一起：" + "、".join(sorted(names)))
            if names:
                name = sorted(names)[0]
            else:
                s = min(first(N) for N in grp)[0]
                seq[s] += 1
                name = f"{s}{seq[s]:02d}"
            for N in grp:
                N["name"], N["named"] = name, bool(names)
        # --- 端子編號：每排端子依（張、欄位置、上下）排序
        self.terms = defaultdict(list)
        for t in sorted(terms, key=lambda t: (t["d"].no, round(t["x"], 1), t["y"])):
            if t["tag"] not in self.strips:
                err(f"端子台 {t['tag']} 沒有登記")
            self.terms[t["tag"]].append(t)
            t["num"] = len(self.terms[t["tag"]])
            t["name"] = f"{t['tag']}-{t['num']}"
            if len(t.get("net", {})) == 2:
                ca, cb = [("in" if N["cls"] == "mix" and N["direct"] else N["cls"]) for N in (t["net"]["a"], t["net"]["b"])]   # 有直接接線記號的混合網路（例如 0 V 母線接電池）算箱內側
                side = {("in", "out"): "a", ("out", "in"): "b", ("none", "out"): "a", ("out", "none"): "b", ("in", "none"): "a", ("none", "in"): "b"}.get((ca, cb))
                if not side:
                    err(f"端子 {t['name']} 兩側分不出箱內／箱外（{ca}／{cb}，圖 {t['d'].no} 欄 {t['d'].col(t['x'])}）")
                t["in"], t["out"] = (t["net"]["a"], t["net"]["b"]) if side != "b" else (t["net"]["b"], t["net"]["a"])
        # --- 線圈與接點對照
        self.coils, self.contacts = {}, defaultdict(list)
        for d in self.dias:
            for e in d.els:
                if e["k"] == "coil":
                    if e["tag"] in self.coils:
                        err(f"線圈 {e['tag']} 重複")
                    self.coils[e["tag"]] = e
                for o in e.get("owns", ()):
                    self.coils[o] = e
                if e["k"] in ("no", "nc", "co"):
                    self.contacts[e["tag"]].append(e)
                if e["tag"] not in self.dev and e["k"] not in ("term", "gnd"):
                    err(f"元件 {e['tag']} 不在元件表（圖 {d.no}）")
        for tag, cs in self.contacts.items():
            if tag.startswith("K") and tag not in self.coils:
                err(f"接點 {tag} 找不到線圈")
        for tag in self.coils:
            if tag not in self.contacts and tag.startswith("K"):
                self.warns.append(f"線圈 {tag} 沒有用到接點")
        used = {e["tag"] for d in self.dias for e in d.els}
        for tag in self.dev:
            if tag not in used and tag not in self.coils:
                self.warns.append(f"元件表的 {tag} 沒有畫在展開圖上")
        self.refs = defaultdict(list)
        for d in self.dias:
            for r in d.refs:
                self.refs[r["name"]].append(r)
        return self

    def report(self):
        for w in self.warns:
            print("  注意：" + w)
        for e in self.errors:
            print("  錯誤：" + e)
        n = sum(len(v) for v in self.terms.values())
        print(f"  {self.name}：展開圖 {len(self.dias)} 張、網路 {len(self.nets)} 個、端子 {n} 個（" + "、".join(f"{k} {len(v)}" for k, v in self.terms.items()) + f"）、錯誤 {len(self.errors)}、注意 {len(self.warns)}")
        return not self.errors

    # ------------------------------------------------------------------ 畫圖
    def xref(self, e):
        """接點旁註線圈位置；手動開關的多組接點互相對照。"""
        tag = e["tag"]
        if tag in self.coils:
            c = self.coils[tag]
            return "/" + self.loc(c["d"], (c["box"][0] + 1 if c["k"] == "block" else c["x"], 0))
        others = [o for o in self.contacts.get(tag, []) if o is not e]
        return "↔" + "、".join(self.loc(o["d"], (o["x"], 0)) for o in others) if others else ""

    def draw(self, d):
        S = Sheet()
        S.text(14, 19, f"展開圖 {d.no}／{len(self.dias)}　{d.title}", 3.4, weight=700)
        S.text(406, 19, f"參照記號「張.欄」：{d.no}.5 ＝ 本圖第 5 欄", 2.0, "end", col=GRY)
        S.rect(XL, 22, XR - XL, 5, 0.25, "#f1f1f1")
        for c in range(1, d.n + 1):
            S.text(d.X(c), 25.9, str(c), 2.3, "middle", 700)
            if c > 1:
                S.line(d.X(c) - d.cw / 2, 22, d.X(c) - d.cw / 2, 27, 0.15)
        S.rect(XL, 27, XR - XL, 9.5, 0.25)
        for c0, c1, t in d.funcs:
            x0, x1 = d.X(c0) - d.cw / 2, d.X(c1) + d.cw / 2
            if c0 > 1:
                S.line(x0, 27, x0, 36.5, 0.15)
            if c1 < d.n:
                S.line(x1, 27, x1, 36.5, 0.15)
            ls = t.split("\n")
            for i, ln in enumerate(ls):
                S.text((x0 + x1) / 2, 32.6 + (i - (len(ls) - 1) / 2) * 3.4, ln, 2.0, "middle")
        for x0, y0, x1, y1, lab in d.zones:
            S.rect(x0, y0, x1 - x0, y1 - y0, 0.2, "none", "#888", 1.2)
            S.o[-1] = S.o[-1].replace("/>", ' stroke-dasharray="5 1.2 1 1.2"/>')
            S.text(x0 + 1.2, y0 + 3.2, lab, 1.9, col="#666")
        for s in d.segs:
            (x1, y1), (x2, y2) = s["p"]
            S.line(x1, y1, x2, y2, s["w"], s["dash"])
        for e in d.els:
            self.draw_el(S, e)
        for dd, (x, y) in self.dots:
            if dd is d:
                S.circle(x, y, 0.62, 0, "#111")
        for m in d.marks:                                      # 直接插接：實心方塊
            x, y = m["pt"]
            S.rect(x - 1.0, y - 1.0, 2.0, 2.0, 0.2, "#111")
        for (x, y), t, anchor in d.ticks:
            S.line(x - 1.2, y + 1.5, x + 1.2, y - 1.5, 0.3)
        for x, y, t, size, anchor, col in self.extra_labels(d):
            S.text(x, y, t, size, anchor, col=col)
        for r in d.refs:
            self.draw_ref(S, d, r)
        self.wire_labels(S, d)
        self.contact_tables(S, d)
        for x, y, s, size, anchor, col, weight in d.texts:
            S.text(x, y, s, size, anchor, weight, col=col)
        y = 229.5
        for n in d.notes:
            y += S.wrap(16, y, n, 386, 2.15, col="#333") + 0.8
        return S

    def extra_labels(self, d):
        """直接插接記號與單線電纜的文字：[(x, y, 文字, 字級, 對齊, 顏色)]。"""
        out = []
        for m in d.marks:
            if m["label"] and m["show"]:
                x, y = m["pt"]
                hor = any(sg["d"] is d and abs(sg["p"][0][1] - sg["p"][1][1]) < 0.01 and abs(sg["p"][0][1] - y) < 0.05 and min(sg["p"][0][0], sg["p"][1][0]) - 0.05 <= x <= max(sg["p"][0][0], sg["p"][1][0]) + 0.05 for sg in d.segs)
                out.append((x, y - 1.9, m["label"], 1.9, "middle", BLU) if hor else (x + 1.9, y + 0.85, m["label"], 1.9, "start", BLU))
        for (x, y), t, anchor in d.ticks:
            out.append((x + (2.0 if anchor == "start" else -2.0), y - 1.3, t, 1.9, anchor, "#333"))
        return out

    def draw_ref(self, S, d, r):
        name, (x, y) = r["name"], r["pt"]
        occ = sorted({(o["d"].no, o["d"].col(o["pt"][0])) for o in self.refs[name] if o is not r and not o.get("rail") == "r"} - {(d.no, d.col(r["pt"][0]))})
        if r.get("rail") == "l":
            prev = [o for o in occ if o[0] < d.no]
            S.text(x + 1.0, y - 1.3, name, 2.3, weight=700)
            if prev:
                S.text(x - 0.5, y + 3.2, f"◁{prev[-1][0]}.{prev[-1][1]}", 1.9, col=GRY)
        elif r.get("rail") == "r":
            nxt = [o for o in occ if o[0] > d.no]
            if nxt:
                S.text(x + 0.5, y - 1.3, f"▷{nxt[0][0]}.{nxt[0][1]}", 1.9, "end", col=GRY)
        else:
            to = r["to"]
            dx, dy = {"r": (1, 0), "l": (-1, 0), "u": (0, -1), "d": (0, 1)}[to]
            S.line(x, y, x + dx * 2.5, y + dy * 2.5, 0.3)
            S.arrow(x + dx * 4.6, y + dy * 4.6, {"r": 0, "l": 180, "u": -90, "d": 90}[to], L=2.2, Wd=0.9)
            t = name + (" → " + "、".join(f"{s}.{c}" for s, c in occ[:3]) if occ and name not in d.rails else "")
            if to == "r":
                S.text(x + 5.6, y + 0.9, t, 1.9, col=BLU)
            elif to == "l":
                S.text(x - 5.6, y + 0.9, t, 1.9, "end", col=BLU)
            else:
                S.text(x + 1.4, y + dy * 5.2 + (2.0 if dy > 0 else 0), t, 1.9, col=BLU)

    def wire_labels(self, S, d):
        """每個網路在每張圖標一次線號：標在直線段左側（並排太密時沿線直寫），避開其他線、符號與文字。"""
        boxes = []                                             # 已占用的範圍 (x0, y0, x1, y1)
        for e in d.els:
            x, y = e["x"], e["y"]
            if e["k"] == "block":
                boxes.append(e["box"])
            elif e["k"] == "m3":
                boxes.append((x - 5.6, y - 5.6, x + 5.6, y + 5.6))
            elif e["k"] == "term":
                boxes.append((x - 1.3, y - 1.3, x + 1.3, y + 1.3))
            else:
                boxes.append((x - 5.5, y - 3.4, x + 3.4, y + 3.4) if not e.get("hor") else (x - 3.4, y - 3.4, x + 3.4, y + 3.4))
            for tx, ty, t, size, anchor, *_ in self.el_labels(e):
                w = tw(t, size)
                x0 = tx if anchor == "start" else tx - w if anchor == "end" else tx - w / 2
                boxes.append((x0, ty - size * 1.25, x0 + w, ty + 0.4))
        for x, y, t, size, anchor, *_ in list(d.texts) + self.extra_labels(d):
            w = tw(t, size)
            x0 = x if anchor == "start" else x - w if anchor == "end" else x - w / 2
            boxes.append((x0, y - size * 1.25, x0 + w, y + 0.4))
        for m in d.marks:
            boxes.append((m["pt"][0] - 1.3, m["pt"][1] - 1.3, m["pt"][0] + 1.3, m["pt"][1] + 1.3))
        for (x, y), *_ in d.ticks:
            boxes.append((x - 1.5, y - 1.8, x + 1.5, y + 1.8))
        lines = [s["p"] for s in d.segs]
        for x0, y0, x1, y1, lab in d.zones:
            lines += [((x0, y0), (x1, y0)), ((x1, y0), (x1, y1)), ((x1, y1), (x0, y1)), ((x0, y1), (x0, y0))]

        def free(b):
            if any(b[0] < o[2] and o[0] < b[2] and b[1] < o[3] and o[1] < b[3] for o in boxes):
                return False
            for (xa, ya), (xb, yb) in lines:
                if min(xa, xb) < b[2] and max(xa, xb) > b[0] and min(ya, yb) < b[3] and max(ya, yb) > b[1]:
                    return False
            return True

        for N in self.nets:
            segs = [s for s in N["segs"] if s["d"] is d]
            if not segs or (N["named"] and any(r["d"] is d and self._on_net(r, N) for rs in self.refs.values() for r in rs)):
                continue
            w = tw(N["name"], 1.9)
            ln = lambda s: math.dist(*s["p"])
            vs = sorted([s for s in segs if abs(s["p"][0][0] - s["p"][1][0]) < 0.01], key=ln, reverse=True)
            hs = sorted([s for s in segs if abs(s["p"][0][1] - s["p"][1][1]) < 0.01], key=ln, reverse=True)
            cands = []
            for s in vs:
                x, (ya, yb) = s["p"][0][0], sorted((s["p"][0][1], s["p"][1][1]))
                for f in (0.5, 0.3, 0.7, 0.16, 0.84):
                    yc = ya + f * (yb - ya)
                    if yb - ya >= 2.8:
                        cands.append(((x - 1.0 - w, yc - 1.4, x - 0.7, yc + 1.4), (x - 1.0, yc + 0.85, "end", 0)))
                    if yb - ya >= w + 1.0:
                        cands.append(((x - 3.1, yc - w / 2, x - 0.5, yc + w / 2), (x - 0.9, yc, "middle", -90)))
            for s in hs:
                y, (xa, xb) = s["p"][0][1], sorted((s["p"][0][0], s["p"][1][0]))
                for f in (0.5, 0.3, 0.7):
                    xc = xa + f * (xb - xa)
                    if xb - xa >= w + 1.0:
                        cands.append(((xc - w / 2, y - 3.2, xc + w / 2, y - 0.5), (xc, y - 0.9, "middle", 0)))
            pick = next((c for c in cands if free(c[0])), cands[0] if cands else None)
            if pick:
                (x, y, anchor, rot) = pick[1]
                S.text(x, y, N["name"], 1.9, anchor, col=BRN, rot=rot)
                boxes.append(pick[0])

    def _on_net(self, r, N):
        return r["name"] in N["names"] and any(s["d"] is r["d"] and (math.dist(r["pt"], s["p"][0]) < 0.05 or math.dist(r["pt"], s["p"][1]) < 0.05) for s in N["segs"])

    def contact_tables(self, S, d):
        """線圈（或擁有繼電器的模組）下方的接點對照表：每組接點的型式與所在的「張.欄」。"""
        ZH = {"no": "常開", "nc": "常閉", "co": "轉換"}
        y = Y(YB) + 5.2
        for e in d.els:
            tags = [e["tag"]] if e["k"] == "coil" else list(e.get("owns", ()))
            for i, tag in enumerate(tags):
                if tag not in self.contacts:
                    continue
                x = e["x"] if e["k"] == "coil" else e["box"][0] + 2 + i * d.cw
                S.text(x - 3, y, tag, 2.1, weight=700)
                S.line(x - 3.4, y + 1.0, x + 9, y + 1.0, 0.15)
                for j, o in enumerate(sorted(self.contacts[tag], key=lambda o: (o["d"].no, o["x"]))):
                    S.text(x - 3, y + 4.2 + 3.3 * j, f"{'主接點' if o.get('main') else ZH[o['k']]} {self.loc(o['d'], (o['x'], 0))}", 1.9, col="#333")

    def draw_el(self, S, e):
        T, k, x, y = tr(e), e["k"], e["x"], e["y"]

        def L(a, b, w=0.3, dash=None):
            S.line(*T(*a), *T(*b), w, dash)

        def R(lx, ly, w, h, fill="#fff", sw=0.3):
            S.poly([T(lx, ly), T(lx + w, ly), T(lx + w, ly + h), T(lx, ly + h)], sw, fill=fill, close=True)

        def arc(a, b, r, sweep=1, w=0.3):
            (x1, y1), (x2, y2) = T(*a), T(*b)
            S.add(f'<path d="M{x1:.2f},{y1:.2f} A{r} {r} 0 0 {sweep} {x2:.2f},{y2:.2f}" fill="none" stroke="#111" stroke-width="{w}"/>')

        if k == "block":
            return self.draw_block(S, e)
        if k == "fuse":
            R(-1.3, -3.2, 2.6, 6.4)
            L((0, -5), (0, 5))
        elif k == "res":
            L((0, -5), (0, -3.2)); L((0, 3.2), (0, 5))
            R(-1.3, -3.2, 2.6, 6.4)
        elif k in ("no", "nc", "co"):
            s = 1 if e.get("flip") else -1
            L((0, 5), (0, 2)); L((0, -5), (0, -2))
            if k == "no":
                L((0, 2), (-2.5, -2.6), 0.42)
                if e.get("main"):
                    arc((0, -3.5), (0, -2), 0.75, 0)
            elif k == "nc":
                L((0, -2), (2.1, -2)); L((0, 2), (2.4, -2.6), 0.42)
            else:
                L((4 * s, -5), (4 * s, -2)); L((4 * s, -2), (2.2 * s, -2)); L((0, 2), (2.5 * s, -2.6), 0.42)
            act = e.get("act")
            if act:
                bx = -1.2 if k == "no" else 1.2
                L((bx, -0.3), (-5.2, -0.3), 0.2, "0.9 0.6")
                if act == "push":
                    L((-5.2, -1.6), (-5.2, 1.0)); L((-5.2, -1.6), (-4.4, -1.6)); L((-5.2, 1.0), (-4.4, 1.0))
                elif act == "estop":
                    L((-5.2, -2.0), (-5.2, 1.4)); arc((-5.2, -2.0), (-5.2, 1.4), 1.7, 0)
                    L((-3.7, -0.3), (-3.2, 0.6), 0.2); L((-3.2, 0.6), (-2.7, -0.3), 0.2)
                elif act == "key":
                    L((-5.2, -1.6), (-5.2, 1.0)); L((-5.2, -1.6), (-5.9, -1.6)); L((-5.2, 1.0), (-4.5, 1.0))
                    S.circle(*T(-6.6, 0.1), 0.85, 0.25)
                elif act == "ton":
                    arc((-5.2, -1.7), (-5.2, 1.1), 1.5, 1)
        elif k == "coil":
            L((0, -5), (0, -2)); L((0, 2), (0, 5))
            R(-3.2, -2, 6.4, 4)
            if e.get("ton"):
                R(-4.9, -2, 1.7, 4); L((-4.9, -2), (-3.2, 2), 0.2); L((-4.9, 2), (-3.2, -2), 0.2)
        elif k == "lamp":
            L((0, -5), (0, -2.6)); L((0, 2.6), (0, 5))
            S.circle(x, y, 2.6, 0.3, "#fff")
            L((-1.84, -1.84), (1.84, 1.84)); L((-1.84, 1.84), (1.84, -1.84))
        elif k in ("meter", "motor"):
            L((0, -5), (0, -3.2)); L((0, 3.2), (0, 5))
            S.circle(x, y, 3.2, 0.3, "#fff")
            S.text(x, y + 1.05, e.get("sym", "V" if k == "meter" else "M"), 2.3, "middle", 700)
        elif k == "load":
            L((0, -5), (0, -3)); L((0, 3), (0, 5))
            R(-3.2, -3, 6.4, 6)
            for i, n in enumerate(e.get("pn", ())):
                if n:
                    S.text(*T(-1.0, -3.6 + 9.4 * i), n, 1.9, "end", col=BLU)
        elif k == "batt":
            L((0, -5), (0, -1.5)); L((0, 1.5), (0, 5)); L((0, -0.5), (0, 0.5), 0.2, "0.5 0.4")
            for ly in (-1.5, 0.5):
                L((-2.8, ly), (2.8, ly), 0.3); L((-1.4, ly + 1), (1.4, ly + 1), 0.9)
            S.text(*T(-4.6, -1.3), "+", 2.0, "middle")
        elif k == "term":
            S.circle(x, y, 1.1, 0.3, "#fff")
        elif k == "gnd":
            L((0, 0), (0, 2.2)); L((-2.4, 2.2), (2.4, 2.2), 0.45)
            for i in range(3):
                L((-2.2 + 2.0 * i, 2.2), (-3.2 + 2.0 * i, 3.9), 0.25)
        elif k == "m3":
            q = e["q"]
            for i in (-1, 0, 1):
                S.line(x + i * q, y - 8.5, x + i * q, y - (math.sqrt(5.4 ** 2 - q * q) if i else 5.4), 0.3)
            S.circle(x, y, 5.4, 0.3, "#fff")
            S.text(x, y + 0.2, "M", 2.5, "middle", 700)
            S.text(x, y + 3.4, "3~", 1.9, "middle")
        for x_, y_, t, size, anchor, wt, col in self.el_labels(e):
            S.text(x_, y_, t, size, anchor, wt, col=col)

    def el_labels(self, e):
        """元件旁的文字：代號、規格、對照位置。回傳 [(x, y, 文字, 字級, 對齊, 粗細, 顏色)]。"""
        k, x, y = e["k"], e["x"], e["y"]
        if k == "term":
            lab = e["name"] if not e.get("short") else str(e["num"])
            if e.get("hor"):
                return [(x, y - 1.9, lab, 1.9, "middle", 400, BLU)]
            return [(x - 1.9, y + 0.85, lab, 1.9, "end", 400, BLU)] if e.get("lab") == "l" else [(x + 1.9, y + 0.85, lab, 1.9, "start", 400, BLU)]
        if k == "gnd":
            return [(x + 3.4, y + 3.4, e["val"] or e["tag"], 1.9, "start", 400, "#333")] if e["tag"] or e["val"] else []
        if k == "block":
            return []
        lines = [(e["tag"], 2.3, 700, "#111")]
        if e["val"]:
            lines += [(v, 1.9, 400, "#333") for v in e["val"].split("\n")]
        xr = self.xref(e) if k in ("no", "nc", "co") else ""
        if xr:
            lines.append((xr, 1.9, 400, GRY))
        if e.get("hor"):
            return [(x, y - 4.2, e["tag"], 2.3, "middle", 700, "#111")] + ([(x, y + 6.0, "　".join(t for t, *_ in lines[1:]), 1.9, "middle", 400, "#333")] if lines[1:] else [])
        left = e.get("lab") == "l"
        off = 6.2 if k == "m3" else 4.0 if k in ("meter", "motor", "coil", "lamp", "batt", "load") else 3.2
        if k == "co" and bool(e.get("flip")) != left:
            off = 5.6
        tx = x - off if left else x + off
        y0 = y + 1.0 - (len(lines) - 1) * 1.6
        return [(tx, y0 + i * 3.2, t, size, "end" if left else "start", wt, col) for i, (t, size, wt, col) in enumerate(lines)]

    def draw_block(self, S, e):
        x0, y0, x1, y1 = e["box"]
        S.rect(x0, y0, x1 - x0, y1 - y0, 0.35, e["fill"], rx=0.8)
        tx, ty = e["tx"] or ((x0 + x1) / 2, (y0 + y1) / 2 - (1.6 if e["sub"] else -1.0) - (1.6 if e["title"] else 0))
        S.text(tx, ty, e["disp"] or e["tag"], 2.5, "middle", 700)
        if e["title"]:
            S.text(tx, ty + 3.6, e["title"], 2.0, "middle", col="#222")
        for i, ln in enumerate(e["sub"].split("\n") if e["sub"] else []):
            S.text(tx, ty + (7.0 if e["title"] else 3.6) + 3.1 * i, ln, 1.9, "middle", col="#444")
        for p in e["pins"]:
            (x, y), lab, side = p["pt"], p["n"].split("#")[0], p["side"]
            if p["plug"]:
                S.rect(x - 1.1, y - 1.1, 2.2, 2.2, 0.25, "#111")
            if not lab:
                continue
            if side in "tb":
                dy = 1 if side == "t" else -1
                if e["vert"]:
                    S.text(x + 0.9, y + dy * 1.2, lab, 1.9, "end" if side == "t" else "start", rot=-90, col=BLU)
                else:
                    S.text(x, y + (3.4 if side == "t" else -1.3), lab, 1.9, "middle", col=BLU)
            else:
                S.text(x + (1.2 if side == "l" else -1.2), y + 0.85, lab, 1.9, "start" if side == "l" else "end", col=BLU)

    def pages(self):
        return [(self.draw(d), d) for d in self.dias]

    # ------------------------------------------------------------------ 表格頁
    def dev_name(self, tag):
        return f"{tag} {self.dev[tag][0]}" if tag in self.dev else tag

    @staticmethod
    def pin_text(e, p):
        return e["tag"] + ("／" + p["n"].split("#")[0] if p["n"] else "")

    def side_text(self, N, me=None):
        """一個網路上接了哪些元件：回傳（元件文字, 功能文字）。"""
        pins = [(e, p) for e, p in N["pins"] if e["k"] != "gnd"]
        tags = sorted({e["tag"] for e, p in pins})
        fn = sorted({p["n"].split("#")[0] for e, p in pins if p["n"]})
        if N["named"] and N["cls"] != "out" and len(tags) > 2:
            return f"{N['name']} 母線", ""
        if not tags:
            return (f"{N['name']} 母線" if N["named"] else "跨接到 " + "、".join(t["name"] for t, _ in N["terms"] if t is not me)), ""
        return "、".join(self.dev_name(t) if len(tags) == 1 else t for t in tags) or "—", "／".join(fn)

    def func_at(self, d, x):
        c = d.col(x)
        return next((t.replace("\n", "　") for c0, c1, t in d.funcs if c0 <= c <= c1), "")

    def terminal_rows(self):
        rows = []
        for strip in self.strips:
            ts = self.terms.get(strip, [])
            rows.append([f"#{strip}　{self.strips[strip]}　共 {len(ts)} 點"])
            for t in ts:
                if "in" not in t:
                    continue
                din, fin = self.side_text(t["in"], t)
                dout, fout = self.side_text(t["out"], t)
                same = [o["name"] for o in ts if o is not t and o.get("in") is t["in"] and t["in"]["pins"]]
                rows.append([t["name"], t["in"]["name"], din, fin, "", "、".join(same[:3]) + ("…" if len(same) > 3 else ""), dout, fout, "", self.term_size(t),
                             self.func_at(t["d"], t["x"]), self.loc(t["d"], (t["x"], 0))])
        return rows

    def term_size(self, t):
        """接在端子上的那條線的線徑（先看箱外側）。"""
        for N, pn in ((t["out"], "b" if t["out"] is t["net"]["b"] else "a"), (t["in"], "a" if t["in"] is t["net"]["a"] else "b")):
            pt = next(p["pt"] for p in t["pins"] if p["n"] == pn)
            for sg in N["segs"]:
                if sg["a"] and sg["d"] is t["d"] and min(math.dist(pt, sg["p"][0]), math.dist(pt, sg["p"][1])) < 0.05:
                    return sg["a"]
        return t["out"]["a"] or t["in"]["a"]

    def table_pages(self, kind, per=39):
        """kind = terminal／device／wire／direct。回傳 [Sheet]（未加圖框）。"""
        IN, OUT = self.sides
        unit = "線徑" if any("AWG" in sg["a"] for d in self.dias for sg in d.segs if sg["a"]) else "線徑 mm²"
        if kind == "terminal":
            title, rows = self.term_title, self.terminal_rows()
            widths, head = [20, 15, 58, 22, 16, 34, 58, 24, 16, 17, 94, 18], ["端子", "線號", f"{IN}接往", "功能", "腳位", "同電位（可跨接）", f"{OUT}接往", "功能／芯線", "腳位", unit, "用途", "圖位"]
        elif kind == "device":
            title, rows = "電氣元件表  DEVICE LIST", self.device_rows()
            widths, head = [20, 44, 176, 34, 18, 100], ["代號", "名稱", "規格（設計值）", "位置", "圖位", "選定型號／腳位資料（待填）"]
        elif kind == "wire":
            title, rows = "接線表（依線號）  WIRE LIST", self.wire_rows()
            widths, head = [18, 150, 62, 142, 20], ["線號", f"{IN}接點", "經過的端子", f"{OUT}接點", unit]
        else:
            title, rows = "直接接線表（不經端子台）  DIRECT CONNECTIONS", self.direct_rows()
            widths, head = [26, 18, 96, 96, 20, 118, 18], ["電纜", "線號", f"{IN}接點", f"{OUT}接點", unit, "用途", "圖位"]
        pages = [[]]
        if kind == "terminal":                                 # 一排端子儘量放在同一頁
            groups = []
            for r in rows:
                groups.append([r]) if str(r[0]).startswith("#") else groups[-1].append(r)
            for g in groups:
                if pages[-1] and len(pages[-1]) + len(g) > per:
                    pages.append([])
                for i in range(0, len(g), per):
                    pages[-1] += g[i:i + per]
                    if i + per < len(g):
                        pages.append([])
        else:
            pages = [rows[i:i + per] for i in range(0, len(rows), per)]
        out = []
        for i, pg in enumerate(pages):
            S = Sheet()
            S.text(14, 19, title + (f"（{i + 1}／{len(pages)}）" if len(pages) > 1 else ""), 3.4, weight=700)
            S.table(14, 23, widths, pg, 4.5, 2.2, head=head)
            rh = 4.5 * 1.25
            for j, r in enumerate(pg):                         # 分組列的文字很長：蓋掉穿過它的直線再重寫
                if str(r[0]).startswith("#"):
                    y = 23 + rh + 0.6 + j * rh
                    S.rect(14.2, y + 0.15, sum(widths) - 0.4, rh - 0.3, 0, "#f1f1f1", "none")
                    S.text(15.2, y + rh - 1.3 * 1.25, str(r[0])[1:], 2.2, weight=700)
            out.append(S)
        return out

    def direct_rows(self):
        rows = []
        for d in self.dias:
            for m in d.marks:
                N = m.get("net")
                if N:
                    ins = sorted({self.pin_text(e, p) for e, p in N["pins"] if self.inside(e["tag"])})
                    if N["named"] and len(ins) > 3:
                        ins = [f"{N['name']} 母線"]
                    outs = sorted({self.pin_text(e, p) for e, p in N["pins"] if not self.inside(e["tag"]) and e["k"] != "gnd"})
                    rows.append([m["label"] or "—", N["name"], "、".join(ins), "、".join(outs), N["a"], self.func_at(d, m["pt"][0]), self.loc(d, m["pt"])])
        return rows

    def device_rows(self):
        first = {}
        for d in self.dias:
            for e in d.els:
                first.setdefault(e["tag"], self.loc(d, (e["box"][0] + 1 if e["k"] == "block" else e["x"], 0)))
        for tag, e in self.coils.items():
            first.setdefault(tag, first.get(e["tag"], ""))
        return [[tag, name, spec, loc, first.get(tag, "—"), ""] for tag, (name, spec, loc) in self.dev.items()]

    def wire_rows(self):
        """接線表：每個電位一列（過端子同號），列出兩側的接點與經過的端子；太長的自動折成多列。"""
        pots = {}
        for N in self.nets:
            pots.setdefault(N["name"], []).append(N)

        def fold(items, width):
            lines, cur = [], ""
            for it in items:
                if cur and tw(cur + "、" + it, 2.2) > width:
                    lines.append(cur + "、")
                    cur = it
                else:
                    cur = cur + "、" + it if cur else it
            return lines + [cur] if cur else ["—"]

        rows = []
        order = {name: i for i, name in enumerate(pots)}       # 母線（有名稱的電位）依出現順序排前面，其餘依線號
        for name, grp in sorted(pots.items(), key=lambda kv: (0, order[kv[0]]) if grp_named(kv[1]) else (1, int(kv[0]))):
            ins = sorted({self.pin_text(e, p) for N in grp for e, p in N["pins"] if e["k"] != "gnd" and self.inside(e["tag"])})
            outs = sorted({self.pin_text(e, p) for N in grp for e, p in N["pins"] if e["k"] != "gnd" and not self.inside(e["tag"])})
            ts = sorted({t["name"] for N in grp for t, _ in N["terms"]}, key=lambda s: (s.split("-")[0], int(s.split("-")[1])))
            if not ts and any(N["direct"] for N in grp):
                ts = ["（直接）"]
            sizes = sorted({x for N in grp for x in N["a"].split("／") if x}, key=lambda a: (a == "依分路", float(a.split()[0]) if a.split()[0].replace(".", "").isdigit() else 0))
            a = "依分路" if "依分路" in sizes or len(sizes) > 2 else "／".join(sizes)
            cols = [fold(ins, 146), fold(ts, 58), fold(outs, 138)]
            for i in range(max(map(len, cols))):
                rows.append([name if i == 0 else "", *[c[i] if i < len(c) else "" for c in cols], a if i == 0 else ""])
        return rows


def fragments(P, tables, notes, prefix, start=1):
    """給用自己圖框的圖冊（KY ROVER、M4）：回傳 [dict(no, title, svg)]，svg 是圖框以內的內容（座標 mm，A3）。

    tables = [(kind, 標題, [註記...]), ...]；notes = 展開圖頁左下角的註記；圖號 = prefix + 兩位流水號。"""
    out, n = [], start

    def add(S, title, lines):
        nonlocal n
        for i, t in enumerate(lines):
            S.text(14, 283 - (len(lines) - 1 - i) * 5.0, t, 2.35, col="#333")
        out.append(dict(no=f"{prefix}{n:02d}", title=title, svg="\n".join(S.o)))
        n += 1

    for S, d in P.pages():
        add(S, f"展開圖 {d.no}：{d.title}", notes)
    for kind, title, lines in tables:
        pgs = P.table_pages(kind)
        for i, S in enumerate(pgs):
            add(S, title + (f"（{i + 1}／{len(pgs)}）" if len(pgs) > 1 else ""), lines)
    return out
