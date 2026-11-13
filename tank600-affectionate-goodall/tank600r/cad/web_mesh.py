"""把三台車（TANK600 原機、TANK600-RD、TANK600-RE）轉成展示頁用的輕量模型包。

python3 tank600r/cad/web_mesh.py [線性公差 mm] [角度公差 rad]
  ->  tank600/out/web_models.bin、tank600/out/web_models.json

- 一個組件一筆（RD／RE 以「組件實例」為單位，裡面依材質分塊；原機一個零件一筆），帶組裝層、分解位移、
  是否隨刀盤升降、是否會轉（輪、刀）。RD 與 RE 相同的組件幾何只存一份。
- 履帶只輸出帶體；履齒與導齒由展示頁依 track 資料（輪位、節數、斷面）自己排，才能沿履帶跑。
- 座標已轉成 three.js 慣例（x 前、y 上、z 右）。頂點 8 bytes：位置 int16×3（1/16 mm）、法線 int8×2（八面體編碼）。
- 引擎內部零件不輸出。
"""
import json
import sys
from pathlib import Path

import numpy as np
from OCP.BRep import BRep_Tool
from OCP.BRepLib import BRepLib_ToolTriangulatedShape
from OCP.BRepMesh import BRepMesh_IncrementalMesh
from OCP.BRepTools import BRepTools
from OCP.TopAbs import TopAbs_REVERSED
from OCP.TopLoc import TopLoc_Location

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tank600" / "cad"))

import chassis as C          # noqa: E402
import machine as M          # noqa: E402
import tank600 as T0         # noqa: E402
from geo import LAYERS, MATS, cut, mirror_y    # noqa: E402

OUT = ROOT / "tank600" / "out"
Q = 16                      # 位置量化：1/16 mm
MAXV = 65535


def face_meshes(shape, tol, ang):
    """回傳這個實體每個面的 (頂點 mm, 法線, 三角形索引)。法線取曲面的真實法線，退化處改用三角形平均。"""
    BRepTools.Clean_s(shape.wrapped)
    BRepMesh_IncrementalMesh(shape.wrapped, tol, False, ang, True)
    out = []
    for f in shape.Faces():
        loc = TopLoc_Location()
        tri = BRep_Tool.Triangulation_s(f.wrapped, loc)
        if tri is None or tri.NbTriangles() == 0:
            continue
        T = loc.Transformation()
        n = tri.NbNodes()
        P = np.array([(p.X(), p.Y(), p.Z()) for p in (tri.Node(i).Transformed(T) for i in range(1, n + 1))])
        I = np.array([tri.Triangle(i).Get() for i in range(1, tri.NbTriangles() + 1)], dtype=np.int64) - 1
        rev = f.wrapped.Orientation() == TopAbs_REVERSED
        if rev:
            I = I[:, ::-1]
        fn = np.cross(P[I[:, 1]] - P[I[:, 0]], P[I[:, 2]] - P[I[:, 0]])
        A = np.zeros_like(P)
        for k in range(3):
            np.add.at(A, I[:, k], fn)
        ln = np.linalg.norm(A, axis=1, keepdims=True)
        A = np.divide(A, ln, out=np.zeros_like(A), where=ln > 1e-12)
        N = A
        try:
            BRepLib_ToolTriangulatedShape.ComputeNormals_s(f.wrapped, tri)
            E = np.array([(d.X(), d.Y(), d.Z()) for d in (tri.Normal(i).Transformed(T) for i in range(1, n + 1))])
            if rev:
                E = -E
            ok = np.isfinite(E).all(axis=1) & (np.einsum("ij,ij->i", E, A) > 0.3)
            N = np.where(ok[:, None], E, A)
        except Exception:
            pass
        out.append((P, N, I))
    return out


def oct_encode(n):
    n = n / np.maximum(np.abs(n).sum(axis=1, keepdims=True), 1e-12)
    x, y = n[:, 0].copy(), n[:, 1].copy()
    neg = n[:, 2] < 0
    ox = (1 - np.abs(y)) * np.where(x >= 0, 1, -1)
    oy = (1 - np.abs(x)) * np.where(y >= 0, 1, -1)
    x[neg], y[neg] = ox[neg], oy[neg]
    return np.clip(np.round(np.stack([x, y], axis=1) * 127), -127, 127).astype(np.int8)


class Pack:
    def __init__(self, tol, ang):
        self.tol, self.ang = tol, ang
        self.blob = bytearray()
        self.tris = 0

    def groups(self, pieces):
        """pieces = [(shape, mat), ...] -> [{mat, nv, ni, off}, ...]，同材質合併。"""
        by = {}
        for shape, mat in pieces:
            for P, N, I in face_meshes(shape, self.tol, self.ang):
                chunks = by.setdefault(mat, [[[], [], [], 0]])
                if chunks[-1][3] + len(P) > MAXV:
                    chunks.append([[], [], [], 0])
                c = chunks[-1]
                c[0].append(P)
                c[1].append(N)
                c[2].append(I + c[3])
                c[3] += len(P)
        out = []
        for mat, chunks in by.items():
            for Ps, Ns, Is, nv in chunks:
                P, N, I = np.concatenate(Ps), np.concatenate(Ns), np.concatenate(Is)
                v = np.zeros(nv, dtype=[("p", "<i2", 3), ("n", "i1", 2)])
                v["p"] = np.round(np.stack([P[:, 0], P[:, 2], -P[:, 1]], axis=1) * Q).astype(np.int16)   # CAD (X前,Y左,Z上) -> three (x前,y上,z右)
                v["n"] = oct_encode(np.stack([N[:, 0], N[:, 2], -N[:, 1]], axis=1))
                idx = I.astype("<u2").ravel()
                out.append(dict(mat=mat, nv=int(nv), ni=int(idx.size), off=len(self.blob)))
                self.blob += v.tobytes() + idx.tobytes()
                if len(self.blob) % 4:
                    self.blob += b"\0" * (4 - len(self.blob) % 4)
                self.tris += len(I)
        return out


def sig(shape):
    bb = shape.BoundingBox()
    return (tuple(round(v, 1) for v in (bb.xmin, bb.ymin, bb.zmin, bb.xmax, bb.ymax, bb.zmax)), round(shape.Volume(), 0))


# ------------------------------------------------------------------ TANK600-R
R_WHEELS = {"road": C.ROAD_R, "idler": C.IDLER_R, "sprocket": C.SPROCKET[2], "carrier": 30.0}


def r_band(side):
    band = cut(C.hull_wp(C.CIRC, C.BELT_T).extrude(C.BELT_W).translate((0, C.BELT_Y[1], 0)).val(),
               C.hull_wp(C.CIRC).extrude(C.BELT_W + 2).translate((0, C.BELT_Y[1] + 1, 0)).val())
    return band if side == "l" else mirror_y(band)


def r_car(v, A, pack, cache):
    parts = []
    bom = []
    bidx = {}
    for inst, ps in A.instances().items():
        ps = [q for q in ps if not q.get("internal")]
        if not ps:
            continue
        q0 = ps[0]
        e = dict(id=inst, layer=q0["layer"], ex=list(q0["ex"] or (0, 0, 0)), rides=bool(q0.get("rides")))
        c = A.catalog[q0["bom"]]
        if c["bom"] not in bidx:                              # 零件表：BOM 一項一筆，展示頁的「組件說明」用
            bidx[c["bom"]] = len(bom)
            bom.append(dict(name=c["bom"], layer=c["layer"], qty=0, mass=c["mass"], src=c["src"], spec=c["spec"]))
        e["b"] = bidx[c["bom"]]
        bom[e["b"]]["qty"] += q0["qty"] or 1
        if inst.startswith("belt_"):
            e["kind"] = "belt"
            e["side"] = inst[-1]
            pieces = [(r_band(inst[-1]), "rubber")]
        else:
            pieces = [(q["shape"], q["mat"]) for q in ps]
            for key, r in R_WHEELS.items():
                if inst.startswith(key + "_"):
                    e["kind"], e["r"] = "wheel", r
            if inst == "blade":
                e["kind"] = "blade"
        key = (inst, e["layer"], e["rides"], tuple((sig(s), m) for s, m in pieces))
        if key not in cache:
            cache[key] = pack.groups(pieces)
        e["groups"] = cache[key]
        parts.append(e)
    size = json.loads((M.OUT / f"parts_{v}.json").read_text())["size"]
    track = dict(circles=[list(c) for c in C.CIRC], t=C.BELT_T, lug=C.LUG_H, n=C.N_LUG, y=C.YC, w=C.BELT_W, grouser_phase=0.5,
                 grouser=dict(poly=[[-11, 0], [11, 0], [7, C.LUG_H], [-7, C.LUG_H]], half=C.BELT_W / 2),
                 guide=dict(poly=[[-13, 0], [13, 0], [9, -20], [-9, -20]], half=14))
    return dict(size=size, layers=[dict(id=i, zh=zh, en=en) for i, zh, en in LAYERS], parts=parts, bom=bom, track=track, blade_axis=[0, 0],
                mats={k: list(MATS[k]) for k in sorted({g["mat"] for p in parts for g in p["groups"]})})


# ------------------------------------------------------------------ TANK600 原機
def std_car(pack):
    T = T0
    parts = []
    bom = []
    bidx = {}
    wheels = {"drive_wheel": T.TR_RR, "idler": T.TR_RF, "roller": 30.0}
    for q in T.build():
        e = dict(id=q["id"], layer=q["layer"], ex=list(q["ex"]), variant=q["variant"],
                 rides=q["layer"] in ("deck", "engine") or q["id"].startswith("link_"))
        key = (q["layer"], q["bom"], q["variant"])
        if key not in bidx:
            bidx[key] = len(bom)
            spec = q["zh"] + ("；" + q["note"] if q["note"] else "") + ("（選配）" if q["variant"] != "std" else "")
            bom.append(dict(name=q["bom"], layer=q["layer"], qty=0, mass=0, src="", spec=spec))
        e["b"] = bidx[key]
        bom[e["b"]]["qty"] += q["qty"]
        shape = q["shape"]
        if q["id"] in ("belt_l", "belt_r"):
            band = T.prof_xz(T.hull_wp(T.TR_RR + T.BELT_T, T.TR_RF + T.BELT_T), T.BELT_Y0, T.BELT_Y1).cut(
                T.prof_xz(T.hull_wp(T.TR_RR, T.TR_RF), T.BELT_Y0 - 1, T.BELT_Y1 + 1))
            shape = band if q["id"].endswith("_l") else T.mirror_y(band)
            e["kind"], e["side"] = "belt", q["id"][-1]
        for key, r in wheels.items():
            if q["id"].startswith(key + "_"):
                e["kind"], e["r"] = "wheel", r
        if q["id"].startswith("blade_") or q["id"] == "crankshaft":
            e["kind"] = "blade"
        e["groups"] = pack.groups([(shape, q["mat"])])
        parts.append(e)
    total, _ = T.belt_path(T.TR_RR + T.BELT_T, T.TR_RF + T.BELT_T)
    track = dict(circles=[[T.TR_XR, T.TR_ZR, T.TR_RR], [T.TR_XF, T.TR_ZF, T.TR_RF]], t=T.BELT_T, lug=T.LUG_H, n=round(total / 40),
                 y=(T.BELT_Y0 + T.BELT_Y1) / 2, w=T.BELT_W, grouser_phase=0.0,
                 grouser=dict(poly=[[-7, 0], [7, 0], [7, T.LUG_H], [-7, T.LUG_H]], half=(T.BELT_W - 10) / 2), guide=None)
    spec = json.loads((OUT / "parts.json").read_text())["spec"]
    for b in bom:
        b["qty"] = max(1, b["qty"])
    return dict(size=dict(L=spec["L"], W=spec["W"], H=spec["H"]), layers=[dict(id=i, zh=zh, en=en) for i, zh, en in T.LAYERS], parts=parts, bom=bom, track=track,
                blade_axis=[T.ENG_X, 0], mats={k: list(v) for k, v in T.COLORS.items()})


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    tol, ang = (float(args[0]), float(args[1])) if len(args) >= 2 else (0.5, 0.5)
    pack = Pack(tol, ang)
    cars = {}
    cars["std"] = std_car(pack)
    n0 = pack.tris
    print(f"原機：{len(cars['std']['parts'])} 個零件，三角形 {n0}")
    cache = {}
    for v in ("D", "E"):
        n1 = pack.tris
        cars["R" + v] = r_car(v, M.build(v), pack, cache)
        print(f"R{v}：{len(cars['R' + v]['parts'])} 個組件，新增三角形 {pack.tris - n1}")
    meta = dict(quant=Q, tolerance=[tol, ang], cut_h=[C.CUT_H_MIN, C.CUT_H_MAX], cut_h_model=C.CUT_H, cars=cars)
    (OUT / "web_models.bin").write_bytes(bytes(pack.blob))
    (OUT / "web_models.json").write_text(json.dumps(meta, ensure_ascii=False))
    print(f"web_models.bin {len(pack.blob) / 1e6:.2f} MB，共 {pack.tris} 個三角形")


if __name__ == "__main__":
    main()
