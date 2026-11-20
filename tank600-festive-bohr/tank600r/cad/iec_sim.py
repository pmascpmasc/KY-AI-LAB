"""展開圖的邏輯模擬：照圖上的接線算出「哪些線有電、哪些線圈吸合」，用來驗證上電、急停等動作順序。

只算通／斷（不算電壓、電流）：電源的正極往外「染」，經過保險絲、端子、閉合的接點一路傳下去；負極同樣處理。
負載（線圈、燈、馬達）一腳染到正、一腳染到負就算通電。線圈通電 → 同代號的接點動作 → 重新染一次，直到不再變化。
同一條線同時染到正與負 ＝ 短路，會回報。

  S = Sim(P, plus=["L+"], minus=["M"], blocks=[...])     P 是 solve() 過的 iec.Proj
  S.run(on={"SA1", ...})                                 on = 目前被操作的元件：轉到開的鑰匙、按下的按鈕／急停、送出的指令（"A2:D1 升"）
  S.active("K1")、S.powered("M3")、S.hot("A1", "B+")、S.shorts
方塊設備的行為用 blocks 裡的小函式描述（見 dcdc、driver、module、safety、bms）。
"""
from collections import defaultdict

LOADS = ("coil", "lamp", "motor", "load", "meter")


class Sim:
    def __init__(self, P, plus=(), minus=("M",), blocks=()):
        self.P, self.plus, self.minus, self.blocks = P, list(plus), list(minus), list(blocks)
        self.els = [e for d in P.dias for e in d.els]
        self.latch, self.latch_new = {}, {}
        self.on, self.act = set(), set()

    # --- 查網路
    def net(self, tag, pin=""):
        for e in self.els:
            if e["tag"] == tag and e["k"] != "term":
                for p in e["pins"]:
                    if p["n"] == pin and "net" in p:
                        return id(p["net"])
        raise KeyError(f"{tag} 沒有接腳 {pin!r}")

    def named(self, name):
        return [id(N) for N in self.P.nets if N["name"] == name]

    # --- 一輪：依目前動作中的代號決定哪些接點導通，再把正負極染出去
    def _flood(self, act, extra_edges, extra_plus, extra_minus):
        adj = defaultdict(set)

        def link(a, b):
            adj[a].add(b)
            adj[b].add(a)

        for e in self.els:
            k, pins = e["k"], e["pins"]
            if k == "term":
                if len(e.get("net", {})) == 2:
                    link(id(e["net"]["a"]), id(e["net"]["b"]))
                continue
            n = [id(p["net"]) for p in pins if "net" in p]
            on = e["tag"] in act
            if k in ("fuse", "res") or (k == "no" and on) or (k == "nc" and not on):
                link(n[0], n[1])
            elif k == "co":                                    # 接腳順序 NO、NC、COM
                link(n[2], n[0] if on else n[1])
        for a, b in extra_edges:
            link(a, b)

        def spread(seeds):
            seen, todo = set(seeds), list(seeds)
            while todo:
                for m in adj[todo.pop()]:
                    if m not in seen:
                        seen.add(m)
                        todo.append(m)
            return seen

        plus = spread([n for nm in self.plus for n in self.named(nm)] + list(extra_plus))
        minus = spread([n for nm in self.minus for n in self.named(nm)] + list(extra_minus))
        return plus, minus, adj

    def run(self, on=(), steps=40):
        """算到穩定為止。每次都由「所有繼電器釋放」開始算；只有安全繼電器的自保持會沿用上一次 run 的結果。"""
        self.on = set(on)
        act, coils_prev, edges, xp, xm, last = set(self.on), set(), [], set(), set(), None
        for _ in range(steps):
            self.plus_set, self.minus_set, self.adj = self._flood(act, edges, xp, xm)
            coils = {e["tag"] for e in self.els if e["k"] == "coil" and self._powered(e)}
            new = set(self.on) | {t for t in coils if not self._ton(t) or t in coils_prev}     # 通電延時的線圈晚一輪才動作
            edges, xp, xm, self.latch_new = [], set(), set(), {}
            for fn in self.blocks:
                r = fn(self)
                edges += r.get("edges", [])
                xp |= set(r.get("plus", []))
                xm |= set(r.get("minus", []))
                new |= set(r.get("active", []))
            state = (frozenset(new), frozenset(coils), frozenset(edges), frozenset(xp), frozenset(xm))
            act, coils_prev = new, coils
            if state == last:
                break
            last = state
        else:
            raise RuntimeError("邏輯模擬不收斂（可能有振盪迴路）")
        self.act, self.latch = act, dict(self.latch_new)
        self.plus_set, self.minus_set, self.adj = self._flood(act, edges, xp, xm)
        self.shorts = sorted({N["name"] for N in self.P.nets if id(N) in self.plus_set and id(N) in self.minus_set})
        return self

    def _ton(self, tag):
        return any(e["tag"] == tag and e["k"] == "coil" and e.get("ton") for e in self.els)

    def _powered(self, e):
        a, b = [id(p["net"]) for p in e["pins"][:2]]
        return (a in self.plus_set and b in self.minus_set) or (a in self.minus_set and b in self.plus_set)

    # --- 查結果
    def active(self, tag):
        return tag in self.act

    def powered(self, tag):
        """負載是否通電；回傳 0（沒電）、+1（上／第一支腳接正）、-1（反向）。"""
        for e in self.els:
            if e["tag"] == tag and e["k"] in LOADS and self._powered(e):
                return 1 if id(e["pins"][0]["net"]) in self.plus_set else -1
        return 0

    def hot(self, tag, pin=""):
        return self.net(tag, pin) in self.plus_set

    def gnd(self, tag, pin=""):
        return self.net(tag, pin) in self.minus_set

    def joined(self, a, b):
        """兩個網路目前是否經閉合的接點相通（不看電源）。"""
        seen, todo = {a}, [a]
        while todo:
            for m in self.adj[todo.pop()]:
                if m not in seen:
                    seen.add(m)
                    todo.append(m)
        return b in seen


# ------------------------------------------------------------------ 方塊設備的行為
def dcdc(tag, i=("IN+", "IN−"), o="OUT+"):
    """DC-DC：輸入有電 → 輸出正極成為電源。"""
    return lambda S: {"plus": [S.net(tag, o)]} if S.hot(tag, i[0]) and S.gnd(tag, i[1]) else {}


def driver(tag, pins, power=None):
    """控制器的輸出腳：on 裡有「代號:腳名」而且控制器有電 → 該腳輸出正電。"""
    def fn(S):
        if power and not (S.hot(tag, power[0]) and S.gnd(tag, power[1])):
            return {}
        return {"plus": [S.net(tag, p) for p in pins if f"{tag}:{p}" in S.on]}
    return fn


def module(tag, power, relays):
    """繼電器模組：模組有電而且輸入腳有訊號 → 對應的繼電器動作。relays = {輸入腳: 繼電器代號}。"""
    def fn(S):
        if not (S.hot(tag, power[0]) and S.gnd(tag, power[1])):
            return {}
        return {"active": [k for p, k in relays.items() if S.hot(tag, p)]}
    return fn


def safety(tag, a=("A1", "A2"), ch=(("S11", "S12"), ("S21", "S22")), reset=("S33", "S34"), outs=(("13", "14"), ("23", "24"), ("33", "34"))):
    """雙通道安全繼電器：有電、兩個通道都接通、按過復歸 → 自保持，輸出接點閉合；任一通道斷開或失電 → 釋放。"""
    def fn(S):
        ok = S.hot(tag, a[0]) and S.gnd(tag, a[1]) and all(S.joined(S.net(tag, x), S.net(tag, y)) for x, y in ch)
        S.latch_new[tag] = ok and (S.latch.get(tag, False) or S.joined(S.net(tag, reset[0]), S.net(tag, reset[1])))
        return {"edges": [(S.net(tag, x), S.net(tag, y)) for x, y in outs]} if S.latch_new[tag] else {}
    return fn


def bms(tag, sw=("SW#1", "SW#2"), out="B+"):
    """電池組的 BMS：開關埠兩腳接通才輸出。"""
    return lambda S: {"plus": [S.net(tag, out)]} if S.joined(S.net(tag, sw[0]), S.net(tag, sw[1])) else {}
