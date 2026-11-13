"""把兩款車轉成網頁展示用的輕量網格（給 ../tank600/viewer 的沙崙賽道模式用）。

python3 cad/web_mesh.py [線性公差 mm] [角度公差 rad]   ->  out/web_mesh.bin、out/web_mesh.json
python3 cad/web_mesh.py --stats                          只列出幾組公差的三角形數與檔案大小

做法：兩款共用的零件只存一份（common），各款專有的零件分開存（D、E）；
同一組裡依「材質 × 是否隨刀盤升降」合併成少數幾塊，每塊不超過 65535 個頂點。
座標已轉成 three.js 慣例（x 前、y 上、z 右），頂點 8 bytes：位置 int16×3（1/16 mm）、法線 int8×2（八面體編碼）。
引擎內部零件不輸出（外面看不到）。
"""
import json
import sys

import numpy as np
from OCP.BRep import BRep_Tool
from OCP.BRepLib import BRepLib_ToolTriangulatedShape
from OCP.BRepMesh import BRepMesh_IncrementalMesh
from OCP.BRepTools import BRepTools
from OCP.TopAbs import TopAbs_REVERSED
from OCP.TopLoc import TopLoc_Location

import machine as M
from geo import MATS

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
        # 三角形面積加權的平均法線（備用，也用來檢查真實法線的方向）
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
    """單位法線 -> 八面體編碼的兩個 int8。"""
    n = n / np.maximum(np.abs(n).sum(axis=1, keepdims=True), 1e-12)
    x, y = n[:, 0].copy(), n[:, 1].copy()
    neg = n[:, 2] < 0
    ox = (1 - np.abs(y)) * np.where(x >= 0, 1, -1)
    oy = (1 - np.abs(x)) * np.where(y >= 0, 1, -1)
    x[neg], y[neg] = ox[neg], oy[neg]
    return np.clip(np.round(np.stack([x, y], axis=1) * 127), -127, 127).astype(np.int8)


def signature(q):
    bb = q["shape"].BoundingBox()
    return (q["id"], q["mat"], bool(q.get("rides")), tuple(round(v, 1) for v in (bb.xmin, bb.ymin, bb.zmin, bb.xmax, bb.ymax, bb.zmax)), round(q["shape"].Volume(), 0))


def collect(asms):
    """把零件分成 common／D／E 三組。"""
    sig = {v: {signature(q): q for q in A.parts if not q.get("internal")} for v, A in asms.items()}
    both = set(sig["D"]) & set(sig["E"])
    return {"common": [sig["D"][s] for s in sig["D"] if s in both],
            "D": [sig["D"][s] for s in sig["D"] if s not in both],
            "E": [sig["E"][s] for s in sig["E"] if s not in both]}


def pack(sets, tol, ang):
    blob = bytearray()
    meta = {"quant": Q, "sets": {}, "tris": {}}
    for name, parts in sets.items():
        groups = {}
        for q in parts:
            for P, N, I in face_meshes(q["shape"], tol, ang):
                chunks = groups.setdefault((q["mat"], bool(q.get("rides"))), [[[], [], [], 0]])
                if chunks[-1][3] + len(P) > MAXV:
                    chunks.append([[], [], [], 0])
                c = chunks[-1]
                c[0].append(P)
                c[1].append(N)
                c[2].append(I + c[3])
                c[3] += len(P)
        out = []
        ntri = 0
        for (mat, rides), chunks in sorted(groups.items()):
            for Ps, Ns, Is, nv in chunks:
                P = np.concatenate(Ps)
                N = np.concatenate(Ns)
                I = np.concatenate(Is)
                three = np.stack([P[:, 0], P[:, 2], -P[:, 1]], axis=1)          # CAD (X前,Y左,Z上) -> three (x前,y上,z右)
                n3 = np.stack([N[:, 0], N[:, 2], -N[:, 1]], axis=1)
                v = np.zeros(nv, dtype=[("p", "<i2", 3), ("n", "i1", 2)])
                v["p"] = np.round(three * Q).astype(np.int16)
                v["n"] = oct_encode(n3)
                idx = I.astype("<u2").ravel()
                out.append(dict(mat=mat, rides=rides, nv=int(nv), ni=int(idx.size), off=len(blob)))
                blob += v.tobytes() + idx.tobytes()
                if len(blob) % 4:
                    blob += b"\0" * (4 - len(blob) % 4)
                ntri += len(I)
        meta["sets"][name] = out
        meta["tris"][name] = ntri
    used = sorted({g["mat"] for s in meta["sets"].values() for g in s})
    meta["mats"] = {k: list(MATS[k]) for k in used}
    return meta, bytes(blob)


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    asms = {v: M.build(v) for v in ("D", "E")}
    sets = collect(asms)
    print("零件數：", {k: len(v) for k, v in sets.items()})
    if "--stats" in sys.argv:
        for tol, ang in ((1.2, 0.7), (0.8, 0.6), (0.5, 0.5), (0.3, 0.3)):
            meta, blob = pack(sets, tol, ang)
            print(f"公差 {tol}/{ang}：三角形 {meta['tris']}，{len(blob) / 1e6:.2f} MB，{sum(len(s) for s in meta['sets'].values())} 塊")
        return
    tol, ang = (float(args[0]), float(args[1])) if len(args) >= 2 else (0.8, 0.6)
    meta, blob = pack(sets, tol, ang)
    meta["tolerance"] = [tol, ang]
    (M.OUT / "web_mesh.bin").write_bytes(blob)
    (M.OUT / "web_mesh.json").write_text(json.dumps(meta, ensure_ascii=False))
    print(f"web_mesh.bin {len(blob) / 1e6:.2f} MB；三角形 {meta['tris']}；{sum(len(s) for s in meta['sets'].values())} 塊；材質 {len(meta['mats'])} 種")


if __name__ == "__main__":
    main()
