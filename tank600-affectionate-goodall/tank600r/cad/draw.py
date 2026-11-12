"""投影與出圖共用：隱藏線消除 (HLR) 把形狀投影成 2D 折線。"""
import math

from OCP.BRepAdaptor import BRepAdaptor_Curve
from OCP.BRepLib import BRepLib
from OCP.GCPnts import GCPnts_QuasiUniformDeflection
from OCP.gp import gp_Ax2, gp_Dir, gp_Pnt
from OCP.HLRAlgo import HLRAlgo_Projector
from OCP.HLRBRep import HLRBRep_Algo, HLRBRep_HLRToShape
from OCP.TopAbs import TopAbs_EDGE
from OCP.TopExp import TopExp_Explorer
from OCP.TopoDS import TopoDS

VIEWS = {  # 名稱 -> (視線朝向觀察者的方向, 圖面 x 軸)
    "top": ((0, 0, 1), (1, 0, 0)), "side": ((0, -1, 0), (1, 0, 0)), "front": ((1, 0, 0), (0, 1, 0)), "rear": ((-1, 0, 0), (0, -1, 0)),
    "iso": ((-1, -1, 1), (1, -1, 0)), "iso_f": ((1, -1, 0.8), (1, 1, 0)), "left": ((0, 1, 0), (-1, 0, 0)),
}


def unit(v):
    n = math.sqrt(sum(c * c for c in v))
    return tuple(c / n for c in v)


def axes(n, vx):
    n, vx = unit(n), unit(vx)
    return vx, (n[1] * vx[2] - n[2] * vx[1], n[2] * vx[0] - n[0] * vx[2], n[0] * vx[1] - n[1] * vx[0])


def proj(pt, n, vx):
    ax, ay = axes(n, vx)
    return (sum(a * b for a, b in zip(pt, ax)), sum(a * b for a, b in zip(pt, ay)))


def hlr(shape, n, vx, hidden=False, defl=0.4):
    """回傳 (可見折線, 隱藏折線)，座標為該視圖的 2D mm。"""
    algo = HLRBRep_Algo()
    algo.Add(shape.wrapped)
    algo.Projector(HLRAlgo_Projector(gp_Ax2(gp_Pnt(0, 0, 0), gp_Dir(*n), gp_Dir(*vx))))
    algo.Update()
    algo.Hide()
    h = HLRBRep_HLRToShape(algo)

    def lines(comps):
        out = []
        for comp in comps:
            if comp.IsNull():
                continue
            BRepLib.BuildCurves3d_s(comp)
            ex = TopExp_Explorer(comp, TopAbs_EDGE)
            while ex.More():
                d = GCPnts_QuasiUniformDeflection(BRepAdaptor_Curve(TopoDS.Edge_s(ex.Current())), defl)
                pts = [(d.Value(i).X(), d.Value(i).Y()) for i in range(1, d.NbPoints() + 1)]
                if len(pts) >= 2:
                    out.append(pts)
                ex.Next()
        return out

    return lines([h.VCompound(), h.OutLineVCompound()]), (lines([h.HCompound(), h.OutLineHCompound()]) if hidden else [])


def bounds(lines):
    xs = [p[0] for ln in lines for p in ln]
    ys = [p[1] for ln in lines for p in ln]
    return min(xs), min(ys), max(xs), max(ys)


def quick_png(shape, path, views=("iso", "side", "top"), size=(18, 6)):
    """除錯用：把幾個視圖畫成一張線稿 PNG。"""
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    from matplotlib.collections import LineCollection
    fig, axs = plt.subplots(1, len(views), figsize=size)
    for ax, v in zip(axs if len(views) > 1 else [axs], views):
        vis, _ = hlr(shape, *VIEWS[v])
        ax.add_collection(LineCollection(vis, colors="k", linewidths=0.4))
        x0, y0, x1, y1 = bounds(vis)
        ax.set_xlim(x0 - 10, x1 + 10); ax.set_ylim(y0 - 10, y1 + 10); ax.set_aspect("equal"); ax.axis("off"); ax.set_title(v, fontsize=8)
    fig.tight_layout()
    fig.savefig(path, dpi=110)
    plt.close(fig)
