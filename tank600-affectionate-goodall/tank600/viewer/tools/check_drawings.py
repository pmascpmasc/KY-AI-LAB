"""檢查設計圖冊的排版：文字超出圖框、文字互相重疊。

python3 viewer/tools/check_drawings.py [PDF ...]   （不給參數 = 五本圖冊）
用 pdftotext -bbox 取出每個字詞在頁面上的位置（A3 橫式，1190.55 × 841.89 pt）：
  出框：字詞超出圖框（四邊各留 margin mm）
  重疊：兩個字詞的框（取中間一半的高度）互相蓋住，重疊面積超過較小者的 25%——表格文字擠出欄位、標註疊在一起都會被抓到
抓不到的：文字壓在線條或圖形上、圖形本身出框。標題欄字數的檢查對「圖名裡有很多空格」的頁會誤報。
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


def title_block(pdf):
    """標題欄（右下角）裡的字數比同一本的其他頁多很多 = 有表格或文字闖進標題欄。回傳 [(頁, 字數, 一般字數)]。"""
    cnt = [sum(1 for w in ws if w[0] > 255 * MM and w[1] > 262 * MM) for ws in words(pdf)]
    med = sorted(cnt)[len(cnt) // 2]
    return [(i + 1, c, med) for i, c in enumerate(cnt) if c > med + 5]


def main():
    total = 0
    for pdf in [Path(a) for a in sys.argv[1:]] or BOOKS:
        res = check(pdf)
        for n, c, med in title_block(pdf):
            print(f"  [{pdf.name}] 第 {n} 頁  標題欄裡有 {c} 個字詞（一般 {med}）：可能有內容闖進標題欄")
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
