"""收集「設計圖」「3D 檔」兩個分頁要用的檔案 → out/files/，並寫出清單 viewer/src/files_manifest.json。

python3 viewer/tools/collect_files.py [--skip-images] [--only=M4]

- 設計圖：四本圖冊（TANK600 原機、TANK600-RD／RE、KY ROVER-01 原始概念、掃描建議）的 PDF，
  每一頁另外轉成一張 WebP（150 dpi）給頁面逐張看。圖名取自各圖冊封面的目錄。
- --only=代號（可用逗號列多個）：只重做指定的圖冊與 3D 包，其餘沿用清單裡原有的內容。
  只改了一台車的時候用，不必把另外幾本（約 100 MB 的圖檔）全部重轉。
- 3D 檔：每台車的 STEP／GLB／Blender 檔打包成 zip，給離線版下載。發佈平台不收 zip，
  發佈版改由頁面把內嵌的模型現場轉成 GLB，原始檔只列出在 repo 裡的路徑。

KY ROVER-01 的圖冊是 out/ky-rover-01-*-drawings.pdf（由 claude/zealous-bohr-vtbhw4 分支的產生器出圖，字級放大 1.2 倍，見 tools/ky_drawings_font.patch）；
Blender 檔仍在那個分支，
要先 git fetch origin claude/zealous-bohr-vtbhw4。需要 poppler（pdftoppm、pdftotext）與 Pillow。
out/files/ 不進版控（約 100 MB，都能由這支程式重新產生）。
"""
import json
import re
import subprocess
import sys
import tempfile
import zipfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[2]            # tank600/
REPO = ROOT.parent
R_OUT = REPO / "tank600r" / "out"
KY_REF = "origin/claude/zealous-bohr-vtbhw4"
OUT = ROOT / "out" / "files"
DPI = 150


def git_file(path):
    return subprocess.run(["git", "-C", str(REPO), "show", f"{KY_REF}:{path}"], check=True, capture_output=True).stdout


def cells(pdf, last=1):
    """封面目錄（目錄太長時接到第 2 頁）：把每一行用兩個以上的空白切成格子。"""
    text = subprocess.run(["pdftotext", "-f", "1", "-l", str(last), "-layout", str(pdf), "-"], check=True, capture_output=True, text=True).stdout
    return [[c for c in re.split(r"\s{2,}", line.strip()) if c] for line in text.splitlines()]


def titles_r(pdf):       # 頁 圖號 圖名（三欄並排）
    out = {1: ("R-000", "封面與圖紙目錄")}
    rows = cells(pdf, 2)
    for row in rows:
        for i in range(len(row) - 2):
            if row[i].isdigit() and re.fullmatch(r"R-[A-Z0-9-]+", row[i + 1]):
                out[int(row[i])] = (row[i + 1], row[i + 2])
    if 2 not in out and any("R-000B" in c for row in rows for c in row):      # 目錄續頁本身不列在目錄裡
        out[2] = ("R-000B", "圖紙目錄（續）")
    return out


def titles_ky(pdf):      # 圖號 名稱 頁（四欄並排）
    out = {1: ("000", "封面與圖紙目錄")}
    for row in cells(pdf):
        for i in range(len(row) - 2):
            if re.fullmatch(r"\d{3,4}A?|[A-Z]\d{2}", row[i]) and row[i + 2].isdigit() and not row[i + 1].isdigit():
                out[int(row[i + 2])] = (row[i], row[i + 1])
    return out


SETS = [
    dict(id="std", name="TANK600 原機", note="參考設計圖冊：設計說明、總組立、分解、零件表、採購件對應型號表、九層組立圖、55 種零件各一張零件圖（座標尺寸、倒角、圓角、公差）、採購件的組成圖（分解圖＋件號圈＋清單）、電路圖 3 張、IEC 展開圖 3 張、端子台配線表、接線表與元件表。",
         src=ROOT / "out" / "tank600_drawings.pdf", pdf="tank600_drawings.pdf",
         titles=lambda p: {i + 1: tuple(t) for i, t in enumerate(json.loads((ROOT / "out" / "tank600_drawings_index.json").read_text()))}),
    dict(id="R", name="TANK600-RD／RE", note="柴油款與電動款共用一本：總組立、分解、零件表、採購件對應型號表、各層組立圖、零件圖與組成圖（分解圖＋件號圈＋清單）、線束表、電路圖、兩款各自的 IEC 展開圖與端子台配線表、油路圖、引擎圖、比較與賽道結果。",
         src=R_OUT / "TANK600R_drawings.pdf", pdf="TANK600R_drawings.pdf", titles=titles_r),
    dict(id="KYC", name="KY ROVER-01 原始概念", note="履帶臂 340 mm／軸距 620 mm。總組立、配置圖、每種零件一頁、採購件的組成圖（分解圖＋件號圈＋清單）、電路圖、線束表、IEC 展開圖與端子台配線表、零件總表、採購件對應型號表。",
         src=ROOT / "out" / "ky-rover-01-concept-drawings.pdf", pdf="ky-rover-01-concept-drawings.pdf", titles=titles_ky),
    dict(id="KYS", name="KY ROVER-01 掃描建議", note="履帶臂 440 mm／軸距 500 mm。內容與原始概念版相同的編排。",
         src=ROOT / "out" / "ky-rover-01-sweep-drawings.pdf", pdf="ky-rover-01-sweep-drawings.pdf", titles=titles_ky),
    dict(id="M4", name="M4 變形機器人", note="依 M4 論文重建的參考模型：總組立、飛行形態、形態總覽、腿與導罩輪、分解圖、零件表、採購件對應型號表、採購件的組成圖 14 張、電氣架構、展開圖與接點配線表、資料來源對照。",
         src=ROOT / "out" / "m4_drawings.pdf", pdf="m4_drawings.pdf",
         titles=lambda p: {i + 1: tuple(t) for i, t in enumerate(json.loads((ROOT / "out" / "m4_drawings_index.json").read_text()))}),
]
# 3D 檔：每包一個 zip。src 是 (來源, 包內檔名, 說明)
PACKS = [
    dict(id="std", name="TANK600 原機", zip="TANK600_3D.zip", items=[
        (ROOT / "out" / "tank600.step", "tank600.step", "CAD 組立檔（STEP AP214，含零件名稱與顏色）"),
        (ROOT / "out" / "tank600.glb", "tank600.glb", "網格檔（glTF 2.0，公尺、Y 向上）"),
        (ROOT / "out" / "tank600_option_plow.step", "tank600_option_plow.step", "選配推土鏟（STEP）")]),
    dict(id="RD", name="TANK600-RD 柴油款", zip="TANK600-RD_3D.zip", items=[
        (R_OUT / "TANK600RD.step", "TANK600RD.step", "CAD 組立檔（STEP AP214，含柴油引擎內部零件）"),
        (R_OUT / "TANK600RD.glb", "TANK600RD.glb", "網格檔（glTF 2.0）")]),
    dict(id="RE", name="TANK600-RE 電動款", zip="TANK600-RE_3D.zip", items=[
        (R_OUT / "TANK600RE.step", "TANK600RE.step", "CAD 組立檔（STEP AP214）"),
        (R_OUT / "TANK600RE.glb", "TANK600RE.glb", "網格檔（glTF 2.0）")]),
    dict(id="RB", name="TANK600-RD＋RE 與沙崙賽道", zip="TANK600R_shalun_blend.zip", items=[
        (R_OUT / "TANK600R_shalun.blend", "TANK600R_shalun.blend", "Blender 場景（5.3 存檔）：兩款車＋賽道，依組裝層分集合，含材質、燈光與攝影機")]),
    dict(id="KYC", name="KY ROVER-01 原始概念", zip="KY-ROVER-01_concept_blend.zip", items=[
        ("blender/out/ky-rover-01-concept-shalun.blend", "ky-rover-01-concept-shalun.blend", "Blender 場景：車體（每個零件一個物件）＋沙崙賽道")]),
    dict(id="KYS", name="KY ROVER-01 掃描建議", zip="KY-ROVER-01_sweep_blend.zip", items=[
        ("blender/out/ky-rover-01-sweep-shalun.blend", "ky-rover-01-sweep-shalun.blend", "Blender 場景：車體（每個零件一個物件）＋沙崙賽道")]),
    dict(id="M4", name="M4 變形機器人", zip="M4-Morphobot_3D.zip", items=[
        (ROOT / "out" / "m4_morphobot.step", "m4_morphobot.step", "CAD 組立檔（STEP，71 個具名零件、含顏色；車行姿態）"),
        (ROOT / "out" / "m4_morphobot.glb", "m4_morphobot.glb", "網格檔（glTF 2.0，公尺、Y 向上）"),
        (ROOT / "out" / "m4_prims.json", "m4_prims.json", "基本形狀清單（每個零件的方塊／圓柱／圓環尺寸與位置，mm）")]),
]


def to_webp(job):
    png, dst = job
    Image.open(png).convert("RGB").save(dst, "WEBP", quality=84, method=4)
    return dst.stat().st_size


def main():
    images = "--skip-images" not in sys.argv
    only = next((set(a[7:].split(",")) for a in sys.argv if a.startswith("--only=")), None)
    mf_path = ROOT / "viewer" / "src" / "files_manifest.json"
    old = json.loads(mf_path.read_text()) if only else dict(sets=[], packs=[])
    keep = lambda kind, i: next((x for x in old[kind] if x["id"] == i), None)
    manifest = dict(sets=[], packs=[])
    for s in SETS:
        if only and s["id"] not in only:
            if keep("sets", s["id"]):
                manifest["sets"].append(keep("sets", s["id"]))
            continue
        pdf = OUT / "pdf" / s["pdf"]
        pdf.parent.mkdir(parents=True, exist_ok=True)
        pdf.write_bytes(s["src"].read_bytes() if "src" in s else git_file(s["git"]))
        pages = int(re.search(r"Pages:\s+(\d+)", subprocess.run(["pdfinfo", str(pdf)], check=True, capture_output=True, text=True).stdout).group(1))
        titles = s["titles"](pdf)
        missing = [p for p in range(1, pages + 1) if p not in titles]
        if missing:
            print(f"  {s['id']}：目錄裡找不到第 {missing} 頁的圖名，改用頁次")
        d = OUT / "draw" / s["id"]
        d.mkdir(parents=True, exist_ok=True)
        total = 0
        if images:
            with tempfile.TemporaryDirectory() as tmp:
                subprocess.run(["pdftoppm", "-r", str(DPI), "-png", str(pdf), f"{tmp}/p"], check=True)
                pngs = sorted(Path(tmp).glob("p-*.png"), key=lambda f: int(f.stem.split("-")[1]))
                assert len(pngs) == pages, (len(pngs), pages)
                with ThreadPoolExecutor(8) as ex:
                    total = sum(ex.map(to_webp, [(png, d / f"{i + 1:03d}.webp") for i, png in enumerate(pngs)]))
        else:
            total = sum(f.stat().st_size for f in d.glob("*.webp"))
        manifest["sets"].append(dict(id=s["id"], name=s["name"], note=s["note"], pdf=s["pdf"], size=pdf.stat().st_size,
                                     sheets=[list(titles.get(p, ("", f"第 {p} 頁"))) for p in range(1, pages + 1)]))
        print(f"{s['id']:4s} {pages:3d} 頁，PDF {pdf.stat().st_size / 1e6:.1f} MB，圖檔 {total / 1e6:.1f} MB")
    for p in PACKS:
        if only and p["id"] not in only:
            if keep("packs", p["id"]):
                manifest["packs"].append(keep("packs", p["id"]))
            continue
        z = OUT / "3d" / p["zip"]
        z.parent.mkdir(parents=True, exist_ok=True)
        items = []
        with zipfile.ZipFile(z, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
            for src, name, desc in p["items"]:
                data = src.read_bytes() if isinstance(src, Path) else git_file(src)
                zf.writestr(name, data)
                where = str(src.relative_to(REPO)) if isinstance(src, Path) else f"{src}（{KY_REF.split('/', 1)[1]} 分支）"
                items.append(dict(name=name, size=len(data), desc=desc, path=where))
        manifest["packs"].append(dict(id=p["id"], name=p["name"], zip=p["zip"], size=z.stat().st_size, items=items))
        print(f"{p['zip']:34s} {z.stat().st_size / 1e6:5.1f} MB")
    mf_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=1) + "\n")


if __name__ == "__main__":
    main()
