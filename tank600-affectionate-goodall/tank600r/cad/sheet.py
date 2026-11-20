"""A3 圖紙 (SVG)：圖框、標題欄、尺寸標註、引線、件號圈、表格、剖面線。單位 mm。"""
import math

A3 = (420, 297)
FONT = "'Noto Sans TC','WenQuanYi Zen Hei','PingFang TC','Microsoft JhengHei',sans-serif"
DATE = "2026-11-12"
PROJECT = "TANK600-R 自主越障割草機"
DIM = "#1f4e8c"    # 尺寸線與尺寸數字：藍（標示方式比照 KY ROVER-01 圖冊）
CALL = "#c9541c"   # 件號圈、引線與引線文字：橘
FS = 1.25          # 字級倍率：圖上所有文字放大（原本內文 2.3 mm，印成 A3 太小）。表格列高、折行寬度、引線長度跟著放大
SCALES = [(5, "5 : 1"), (2, "2 : 1"), (1, "1 : 1"), (0.5, "1 : 2"), (0.2, "1 : 5"), (0.1, "1 : 10"), (0.05, "1 : 20")]


def esc(s):
    return str(s).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


def fmt(v):
    """尺寸數字：整數不帶小數，否則一位小數。"""
    return f"{v:.0f}" if abs(v - round(v)) < 0.05 else f"{v:.1f}"


class Sheet:
    def __init__(self):
        self.o = []
        self.defs = []

    def add(self, s):
        self.o.append(s)

    def line(self, x1, y1, x2, y2, w=0.13, dash=None, col="#111"):
        d = f' stroke-dasharray="{dash}"' if dash else ""
        self.add(f'<line x1="{x1:.2f}" y1="{y1:.2f}" x2="{x2:.2f}" y2="{y2:.2f}" stroke="{col}" stroke-width="{w}"{d}/>')

    def poly(self, pts, w=0.25, col="#111", fill="none", dash=None, close=False):
        d = "M" + " L".join(f"{x:.2f},{y:.2f}" for x, y in pts) + (" Z" if close else "")
        da = f' stroke-dasharray="{dash}"' if dash else ""
        self.add(f'<path d="{d}" fill="{fill}" stroke="{col}" stroke-width="{w}" stroke-linejoin="round" stroke-linecap="round"{da}/>')

    def rect(self, x, y, w, h, sw=0.25, fill="none", col="#111", rx=0):
        self.add(f'<rect x="{x:.2f}" y="{y:.2f}" width="{w:.2f}" height="{h:.2f}" rx="{rx}" fill="{fill}" stroke="{col}" stroke-width="{sw}"/>')

    def circle(self, x, y, r, sw=0.25, fill="none", col="#111", dash=None):
        da = f' stroke-dasharray="{dash}"' if dash else ""
        self.add(f'<circle cx="{x:.2f}" cy="{y:.2f}" r="{r:.2f}" fill="{fill}" stroke="{col}" stroke-width="{sw}"{da}/>')

    def text(self, x, y, s, size=2.6, anchor="start", weight=400, rot=0, col="#111"):
        tr = f' transform="rotate({rot} {x:.2f} {y:.2f})"' if rot else ""
        size = round(size * FS, 2)
        self.add(f'<text x="{x:.2f}" y="{y:.2f}" font-size="{size}" text-anchor="{anchor}" font-weight="{weight}" fill="{col}"{tr}>{esc(s)}</text>')

    def wrap(self, x, y, s, width, size=2.4, lh=1.35, col="#111", weight=400):
        """依寬度折行（中文每字算 1、英數算 0.55 個字寬）；回傳用掉的高度。"""
        lines, cur, cw = [], "", 0.0
        fs = size * FS
        for ch in str(s):
            w = fs * (1.0 if ord(ch) > 0x2E7F else 0.55)
            if cw + w > width and cur:
                lines.append(cur)
                cur, cw = "", 0.0
            cur += ch
            cw += w
        if cur:
            lines.append(cur)
        for i, ln in enumerate(lines):
            self.text(x, y + i * fs * lh, ln, size, col=col, weight=weight)
        return len(lines) * fs * lh

    def view(self, lines, fx, fy, w=0.18, col="#111", dash=None):
        if not lines:
            return
        d = " ".join("M" + " L".join(f"{fx(x):.2f},{fy(y):.2f}" for x, y in ln) for ln in lines)
        da = f' stroke-dasharray="{dash}"' if dash else ""
        self.add(f'<path d="{d}" fill="none" stroke="{col}" stroke-width="{w}" stroke-linecap="round" stroke-linejoin="round"{da}/>')

    def arrow(self, x, y, ang, col="#111", L=2.2, Wd=0.38):
        a = math.radians(ang)
        p1 = (x - L * math.cos(a) + Wd * math.sin(a), y - L * math.sin(a) - Wd * math.cos(a))
        p2 = (x - L * math.cos(a) - Wd * math.sin(a), y - L * math.sin(a) + Wd * math.cos(a))
        self.add(f'<path d="M{x:.2f},{y:.2f} L{p1[0]:.2f},{p1[1]:.2f} L{p2[0]:.2f},{p2[1]:.2f} Z" fill="{col}"/>')

    def dim_h(self, x1, x2, y_obj, y_dim, label, size=2.8):
        s = 1 if y_dim > y_obj else -1
        for x in (x1, x2):
            self.line(x, y_obj + s * 1.2, x, y_dim + s * 1.5, col=DIM)
        self.line(x1, y_dim, x2, y_dim, 0.16, col=DIM)
        if abs(x2 - x1) > 6:
            self.arrow(min(x1, x2), y_dim, 180, DIM)
            self.arrow(max(x1, x2), y_dim, 0, DIM)
            self.text((x1 + x2) / 2, y_dim - 1.0, label, size, "middle", col=DIM)
        else:                                               # 太窄：箭頭朝內、數字放外側
            self.arrow(min(x1, x2), y_dim, 0, DIM)
            self.arrow(max(x1, x2), y_dim, 180, DIM)
            self.line(min(x1, x2) - 5, y_dim, max(x1, x2) + 5, y_dim, 0.16, col=DIM)
            self.text(max(x1, x2) + 6, y_dim + 1.0, label, size, col=DIM)

    def dim_v(self, y1, y2, x_obj, x_dim, label, size=2.8):
        s = 1 if x_dim > x_obj else -1
        for y in (y1, y2):
            self.line(x_obj + s * 1.2, y, x_dim + s * 1.5, y, col=DIM)
        self.line(x_dim, y1, x_dim, y2, 0.16, col=DIM)
        lo, hi = min(y1, y2), max(y1, y2)
        if hi - lo > 6:
            self.arrow(x_dim, lo, -90, DIM)
            self.arrow(x_dim, hi, 90, DIM)
            self.text(x_dim - 1.0, (y1 + y2) / 2, label, size, "middle", rot=-90, col=DIM)
        else:
            self.arrow(x_dim, lo, 90, DIM)
            self.arrow(x_dim, hi, -90, DIM)
            self.line(x_dim, lo - 5, x_dim, hi + 5, 0.16, col=DIM)
            self.text(x_dim - 1.0, lo - 6, label, size, "middle", rot=-90, col=DIM)

    def leader(self, x, y, tx, ty, label, anchor="start", size=2.5):
        self.line(x, y, tx, ty, 0.16, col=CALL)
        self.circle(x, y, 0.5, 0, CALL)
        w = sum(size * FS * (1.0 if ord(c) > 0x2E7F else 0.55) for c in str(label)) + 2
        self.line(tx, ty, tx + (w if anchor == "start" else -w), ty, 0.16, col=CALL)
        self.text(tx + (1 if anchor == "start" else -1), ty - 1, label, size, anchor, col=CALL)

    def balloon(self, x, y, bx, by, n, r=3.6):
        d = math.hypot(bx - x, by - y) or 1
        self.line(x, y, bx - (bx - x) / d * r, by - (by - y) / d * r, 0.2, col=CALL)
        self.circle(x, y, 0.55, 0, CALL)
        self.circle(bx, by, r, 0.35, "#fff", CALL)
        self.text(bx, by + r * 0.36, str(n), r * 0.95 / FS, "middle", 700, col=CALL)

    def balloons(self, pts, box, r=3.4, pitch=9.0, out=7.0):
        """把件號圈排在方框 box = (x0, y0, x1, y1) 的左右兩側。pts = [(x, y, 號碼)]。

        靠左的點拉到左側、靠右的拉到右側，兩側各依高度排序，引線就不會互相交叉；一側排不下時把最靠中間的點移到另一側。"""
        x0, y0, x1, y1 = box
        cx = (x0 + x1) / 2
        cap = max(1, int((y1 - y0) // pitch) + 1)
        left = sorted([p for p in pts if p[0] < cx], key=lambda p: p[0])
        right = sorted([p for p in pts if p[0] >= cx], key=lambda p: -p[0])
        while len(left) > cap and len(right) < cap:
            right.append(left.pop())
        while len(right) > cap and len(left) < cap:
            left.append(right.pop())
        for side, sel in ((-1, left), (1, right)):
            sel = sorted(sel, key=lambda p: p[1])
            n = len(sel)
            step = min(max(pitch, (y1 - y0) / max(n, 1)), 16)
            for i, (x, y, lab) in enumerate(sel):
                self.balloon(x, y, (x0 - out) if side < 0 else (x1 + out), (y0 + y1) / 2 + (i - (n - 1) / 2) * step, lab, r)

    def table(self, x, y, widths, rows, rh=4.6, size=2.3, head=None, aligns=None, zebra=True):
        """rows = [[cell, ...], ...]；以 '#' 開頭的列當分組標題。回傳表格底端 y。"""
        tw = sum(widths)
        rh *= FS
        xs = [x]
        for w in widths:
            xs.append(xs[-1] + w)
        y0 = y
        if head:
            self.rect(x, y, tw, rh + 0.6, 0.3, "#e9e9e9")
            for i, h in enumerate(head):
                self.text(xs[i] + 1.2, y + rh - 0.9 * FS, h, size, weight=700)
            y += rh + 0.6
        for k, row in enumerate(rows):
            if row and str(row[0]).startswith("#"):
                self.rect(x, y, tw, rh, 0.12, "#f1f1f1")
                self.text(x + 1.2, y + rh - 1.3 * FS, str(row[0])[1:], size, weight=700)
            else:
                if zebra and k % 2:
                    self.rect(x, y, tw, rh, 0, "#fafafa", "none")
                for i, c in enumerate(row):
                    al = (aligns or [])[i] if aligns and i < len(aligns) else "start"
                    self.text(xs[i + 1] - 1.2 if al == "end" else xs[i] + 1.2, y + rh - 1.3 * FS, c, size, al)
                self.line(x, y + rh, x + tw, y + rh, 0.07, col="#aaa")
            y += rh
        self.rect(x, y0, tw, y - y0, 0.3)
        for xx in xs[1:-1]:
            self.line(xx, y0, xx, y, 0.12)
        return y

    def hatch(self, hid, angle=45, gap=1.6, col="#333", w=0.12):
        self.defs.append(f'<pattern id="{hid}" patternUnits="userSpaceOnUse" width="{gap}" height="{gap}" patternTransform="rotate({angle})">'
                         f'<line x1="0" y1="0" x2="0" y2="{gap}" stroke="{col}" stroke-width="{w}"/></pattern>')

    def frame(self, title, dwg_no, scale="—", page=(1, 1), notes=(), sub=""):
        w, h = A3
        self.rect(10, 10, w - 20, h - 20, 0.5)
        x0, y0, tw, th = w - 10 - 170, h - 10 - 34, 170, 34
        self.rect(x0, y0, tw, th, 0.35, "#fff")
        self.line(x0, y0 + 14, x0 + tw, y0 + 14, 0.2)
        self.line(x0, y0 + 24, x0 + tw, y0 + 24, 0.2)
        for xx in (42.5, 85, 127.5):
            self.line(x0 + xx, y0 + 14, x0 + xx, y0 + th, 0.2)
        self.text(x0 + 3, y0 + 4.0, f"專案 {PROJECT}", 2.1, col="#555")
        self.text(x0 + 3, y0 + 11.4, title, (4.4 if len(title) < 16 else 3.4 if len(title) < 22 else 2.8) / FS * 1.15, weight=700)
        if sub:
            self.text(x0 + tw - 3, y0 + 4.0, sub, 2.1, "end", col="#555")
        cells = [("圖號 DWG NO.", dwg_no), ("比例 SCALE", scale), ("單位 UNIT", "mm"), ("投影法", "第三角法"),
                 ("日期 DATE", DATE), ("版次 REV", "A"), ("繪製", "AI 參考設計"), ("頁次 SHEET", f"{page[0]} / {page[1]}")]
        for i, (k, v) in enumerate(cells):
            cx, cy = x0 + 42.5 * (i % 4), y0 + 14 + 10 * (i // 4)
            self.text(cx + 2, cy + 3.4, k, 1.9, col="#555")
            self.text(cx + 2, cy + 8.4, v, 2.9 / FS * 1.1, weight=600)
        for i, s in enumerate(notes):
            self.text(14, h - 10 - 4 - (len(notes) - 1 - i) * 4.0 * FS, s, 2.35, col="#333")

    def svg(self):
        w, h = A3
        defs = f"<defs>{''.join(self.defs)}</defs>" if self.defs else ""
        return (f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}mm" height="{h}mm" viewBox="0 0 {w} {h}" font-family="{FONT}">\n{defs}'
                f'<rect width="{w}" height="{h}" fill="#fff"/>\n' + "\n".join(self.o) + "\n</svg>\n")
