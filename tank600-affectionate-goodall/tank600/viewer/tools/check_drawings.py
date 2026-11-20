"""檢查設計圖冊的排版：文字超出圖框、文字互相重疊。

python3 viewer/tools/check_drawings.py [PDF ...]   （不給參數 = 五本圖冊）
用 pdftotext -bbox 取出每個字詞在頁面上的位置（A3 橫式，1190.55 × 841.89 pt）：
  出框：字詞超出圖框（四邊各留 margin mm）
  重疊：兩個字詞的框（取中間一半的高度）互相蓋住，重疊面積超過較小者的 25%——表格文字擠出欄位、標註疊在一起都會被抓到
另外把每頁轉成影像，檢查圖形有沒有超出圖框、有沒有線條伸進標題欄被蓋住（ink()）。
TANK600 與 TANK600-R 兩本另外讀各頁的 SVG，檢查投影圖的線條有沒有畫進表格裡（view_on_table()）。
抓不到的：文字壓在線條或圖形上、投影圖互相重疊、KY 與 M4 兩本圖框內的重疊。標題欄字數的檢查對「圖名裡有很多空格」的頁會誤報。
"""
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BOOKS = [ROOT / "out" / n for n in ("tank600_drawings.pdf", "m4_drawings.pdf", "ky-rover-01-concept-drawings.pdf", "ky-rover-01-sweep-drawings.pdf")] + [ROOT.parent / "tank600r" / "out" / "TANK600R_drawings.pdf"]
MM = 72 / 25.4
W, H = 420 * MM, 297 * MM


def words(pdf):
    xml = subprocess.run(["pdftotext", "-bbox", str(pdf), "-"], check=True, capture_output=True, text=True).stdout
    pages = []
    for pg in re.split(r"<page ", xml)[1:]:
        ws = [(float(a), float(b), float(c), float(d), t) for a, b, c, d, t in re.findall(r'<word xMin="([\d.-]+)" yMin="([\d.-]+)" xMax="([\d.-]+)" yMax="([\d.-]+)">(.*?)</word>', pg)]
        # 字框的高度含字型的上下留白（中文字型尤其高），相鄰兩列本來就會碰到；只取中間一半的高度來比
        ws = [(a, b + (d - b) * 0.25, c, d - (d - b) * 0.25, t) for a, b, c, d, t in ws]
        pages.append(ws)
    return pages


def check(pdf, margin=8.0):
    out = []
    m = margin * MM
    for n, ws in enumerate(words(pdf), 1):
        off = [w for w in ws if w[0] < m - 1 or w[1] < m - 1 or w[2] > W - m + 1 or w[3] > H - m + 1]
        over = []
        ws2 = sorted(ws, key=lambda w: w[0])
        for i, a in enumerate(ws2):
            for b in ws2[i + 1:]:
                if b[0] >= a[2]:
                    break
                ix = min(a[2], b[2]) - max(a[0], b[0])
                iy = min(a[3], b[3]) - max(a[1], b[1])
                if a[4][-1:] in "）」" and b[4][:1] in "。，、：；" and ix < 1.5 * MM:
                    continue                                   # 括號後面緊接標點：字型把兩個全形符號排得很近，字框會疊一點，不是真的重疊
                if ix > 0.6 and iy > 0.6:
                    small = min((a[2] - a[0]) * (a[3] - a[1]), (b[2] - b[0]) * (b[3] - b[1]))
                    if small > 0 and ix * iy / small > 0.25:
                        over.append((a[4], b[4]))
        if off or over:
            out.append((n, off, over))
    return out


# 圖框邊距 mm、標題欄左上角 (x, y) mm（各圖冊的圖框不同）
FRAMES = {"tank600_drawings.pdf": (10, (240, 253)), "TANK600R_drawings.pdf": (10, (240, 253)), "m4_drawings.pdf": (10, (250, 263)),
          "ky-rover-01-concept-drawings.pdf": (8, (226, 257)), "ky-rover-01-sweep-drawings.pdf": (8, (226, 257))}


def ink(pdf, dpi=50):
    """圖形（不只文字）的檢查：把每頁轉成灰階影像。回傳 [(頁, 圖框外的深色像素數, 緊貼標題欄外緣的深色點數)]。

    圖框外有墨水 = 圖形或文字超出圖框；標題欄的上緣、左緣外側有很多墨水 = 有線條伸進標題欄、被它蓋住。"""
    import glob
    import tempfile

    import numpy as np
    from PIL import Image
    m, tb = FRAMES.get(pdf.name, (10, None))
    px = dpi / 25.4
    out = []
    with tempfile.TemporaryDirectory() as d:
        subprocess.run(["pdftoppm", "-gray", "-r", str(dpi), str(pdf), d + "/p"], check=True)
        for f in sorted(glob.glob(d + "/p-*.pgm")):
            n = int(f.rsplit("-", 1)[1].split(".")[0])
            dark = np.asarray(Image.open(f)) < 200
            H, W = dark.shape
            fr = int(round((m - 1.2) * px))
            outside = dark.copy()
            outside[fr:H - fr, fr:W - fr] = False
            cut = 0
            if tb:
                x0, y0, x1, y1 = int(tb[0] * px), int(tb[1] * px), W - int(m * px), H - int(m * px)
                cut = int(dark[y0 - 3:y0 - 1, x0 + 2:x1 - 2].any(axis=0).sum() + dark[y0 + 2:y1 - 2, x0 - 3:x0 - 1].any(axis=1).sum())
            if outside.sum() > 3 or cut > 6:
                out.append((n, int(outside.sum()), cut))
    return out


SHEET_DIRS = {"tank600_drawings.pdf": ROOT / "out" / "sheets", "TANK600R_drawings.pdf": ROOT.parent / "tank600r" / "out" / "sheets"}


def view_on_table(pdf):
    """投影圖的線條畫進表格裡（圖框內的重疊，影像檢查抓不到）。只對由 SVG 組成的兩本圖冊做：讀各頁 SVG，
    找出表格的外框（表頭是 #e9e9e9 的方塊），再看投影圖路徑的點有沒有落在表格裡。回傳 [(頁, 落在表格裡的點數)]。"""
    d = SHEET_DIRS.get(pdf.name)
    out = []
    if not d or not d.exists():
        return out
    num = r"(-?[\d.]+)"
    for f in sorted(d.glob("*.svg")):
        svg = f.read_text(encoding="utf-8")
        heads = [tuple(map(float, m)) for m in re.findall(rf'<rect x="{num}" y="{num}" width="{num}" height="{num}" rx="0" fill="#e9e9e9"', svg)]
        outer = [tuple(map(float, m)) for m in re.findall(rf'<rect x="{num}" y="{num}" width="{num}" height="{num}" rx="0" fill="none" stroke="#111" stroke-width="0.3"', svg)]
        tables = [(x, y, x + w, y + h) for x, y, w, h in outer if any(abs(x - hx) < 0.01 and abs(y - hy) < 0.01 and abs(w - hw) < 0.01 for hx, hy, hw, _ in heads)]
        if not tables:
            continue
        n = 0
        for path in re.findall(r'<path d="([^"]+)" fill="none" stroke="#[0-9a-f]+" stroke-width="0\.1[0-9]*" stroke-linecap="round"', svg):
            for x, y in re.findall(rf"{num},{num}", path):
                x, y = float(x), float(y)
                n += any(x0 + 0.6 < x < x1 - 0.6 and y0 + 0.6 < y < y1 - 0.6 for x0, y0, x1, y1 in tables)
        if n:
            out.append((int(f.name[:3]), n))
    return out


def title_block(pdf):
    """標題欄（右下角）裡的字數比同一本的其他頁多很多 = 有表格或文字闖進標題欄。回傳 [(頁, 字數, 一般字數)]。"""
    cnt = [sum(1 for w in ws if w[0] > 255 * MM and w[1] > 262 * MM) for ws in words(pdf)]
    med = sorted(cnt)[min(len(cnt) - 1, int(len(cnt) * 0.9))]          # 取第 90 百分位當「一般」：標題欄裡的規格文字本來就有長有短
    return [(i + 1, c, med) for i, c in enumerate(cnt) if c > med + 5]


def main():
    total = 0
    for pdf in [Path(a) for a in sys.argv[1:]] or BOOKS:
        res = check(pdf)
        for n, c, med in title_block(pdf):
            print(f"  [{pdf.name}] 第 {n} 頁  標題欄裡有 {c} 個字詞（一般 {med}）：可能有內容闖進標題欄")
            total += 1
        for n, k, cut in ink(pdf):
            print(f"  [{pdf.name}] 第 {n} 頁  圖形" + ("超出圖框" if k > 3 else "") + ("、" if k > 3 and cut > 6 else "") + ("伸進標題欄被蓋住" if cut > 6 else "") + f"（框外 {k}、標題欄邊 {cut}）")
            total += 1
        for n, k in view_on_table(pdf):
            print(f"  [{pdf.name}] 第 {n} 頁  投影圖的線條畫進表格裡（{k} 個點）")
            total += 1
        print(f"\n== {pdf.name}：{len(res)} 頁有問題")
        for n, off, over in res:
            total += 1
            s = []
            if off:
                s.append(f"出框 {len(off)}：" + "、".join(w[4] for w in off[:4]))
            if over:
                s.append(f"重疊 {len(over)}：" + "、".join(f"{a}×{b}" for a, b in over[:4]))
            print(f"  第 {n} 頁  " + "；".join(s)[:200])
    print(f"\n合計 {total} 頁")
    return 1 if total else 0


if __name__ == "__main__":
    sys.exit(main())
