#!/usr/bin/env python3
"""在 Blender 建出 TANK600-R 兩款車與沙崙越野賽道，存成 .blend 並算圖。

  車體：匯入 CAD 輸出的 GLB（每個零件一個物件），依 parts_*.json 的材質表建立 Principled BSDF 材質，
        依組裝層分到各集合。原點在地面、接地段中心；X 前、Y 左、Z 上；單位公尺。
  賽道：依 course.py 的尺寸與高度函式建出（與模擬用的賽道逐點一致）。

執行：python3 tank600r/blender/build_scene.py [--no-render]     需要 bpy（Blender 5.x 的 Python 模組）
輸出：tank600r/out/TANK600R_shalun.blend、tank600r/out/render_*.png
"""
import json
import math
import subprocess
import sys
from pathlib import Path

import bpy  # 必須先載入 bpy，bmesh 與 mathutils 才找得到
import bmesh  # noqa: E402
from mathutils import Euler, Vector  # noqa: E402

sys.path.insert(0, str(Path(__file__).resolve().parent))
import course as CS  # noqa: E402

OUT = Path(__file__).resolve().parent.parent / "out"
FONT = "/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc"
W, ST = CS.W, CS.ST
lin = lambda c: c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def P(x, y, z):
    """賽道座標 (x 沿車道, y 向上, z 橫向) → Blender (X, Y, Z 向上)。"""
    return Vector((x, -z, y))


# ------------------------------------------------------------------ 基礎
def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.unit_settings.system = "METRIC"
    sc.unit_settings.scale_length = 1.0
    return sc


def collection(name, parent=None):
    c = bpy.data.collections.new(name)
    (parent or bpy.context.scene.collection).children.link(c)
    return c


def material(name, rgb, metal=0.0, rough=0.5, alpha=1.0, emit=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (lin(rgb[0]), lin(rgb[1]), lin(rgb[2]), 1)
    b.inputs["Metallic"].default_value = metal
    b.inputs["Roughness"].default_value = rough
    b.inputs["Alpha"].default_value = alpha
    if emit:
        b.inputs["Emission Color"].default_value = (lin(rgb[0]), lin(rgb[1]), lin(rgb[2]), 1)
        b.inputs["Emission Strength"].default_value = emit
    if alpha < 1:
        m.surface_render_method = "BLENDED"
    m.diffuse_color = (lin(rgb[0]), lin(rgb[1]), lin(rgb[2]), alpha)
    return m


def mesh_obj(name, verts, faces, mat, coll, smooth=False):
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.update()
    if smooth:
        for p in me.polygons:
            p.use_smooth = True
    ob = bpy.data.objects.new(name, me)
    ob.data.materials.append(mat)
    coll.objects.link(ob)
    return ob


def box(name, sx, sy, sz, x, y, z, mat, coll, yaw=0.0):
    """賽道座標的方塊：sx 沿車道、sy 高、sz 橫向；(x, y, z) 為中心。"""
    hx, hy, hz = sx / 2, sz / 2, sy / 2
    v = [(-hx, -hy, -hz), (hx, -hy, -hz), (hx, hy, -hz), (-hx, hy, -hz), (-hx, -hy, hz), (hx, -hy, hz), (hx, hy, hz), (-hx, hy, hz)]
    f = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
    ob = mesh_obj(name, v, f, mat, coll)
    ob.location = P(x, y, z)
    ob.rotation_euler = (0, 0, yaw)
    return ob


def field(name, length, nx, nz, fn, cx, cz, mat, coll):
    """高度場：長 length、寬 2.4，表面高度 fn(沿向, 橫向)。"""
    v, f = [], []
    for i in range(nx + 1):
        for j in range(nz + 1):
            a, t = length * i / nx, 2.4 * j / nz
            v.append(tuple(P(cx - length / 2 + a, fn(a, t), cz - 1.2 + t)))
    for i in range(nx):
        for j in range(nz):
            k = i * (nz + 1) + j
            f.append((k, k + nz + 1, k + nz + 2, k + 1))
    return mesh_obj(name, v, f, mat, coll, smooth=True)


def text(body, size, x, y, z, mat, coll, flat=True, yaw=0.0):
    """中文標示：用系統字型產生後轉成網格，.blend 不依賴字型檔。"""
    cu = bpy.data.curves.new(body, "FONT")
    cu.body, cu.size, cu.align_x, cu.extrude = body, size, "CENTER", 0.004
    if Path(FONT).exists():
        cu.font = bpy.data.fonts.load(FONT, check_existing=True)
    ob = bpy.data.objects.new(body, cu)
    coll.objects.link(ob)
    ob.location = P(x, y, z)
    ob.rotation_euler = (0 if flat else math.pi / 2, 0, yaw)
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
    new = bpy.data.objects.new("標示 " + body, me)
    new.matrix_world = ob.matrix_world
    new.data.materials.append(mat)
    coll.objects.link(new)
    bpy.data.objects.remove(ob)
    bpy.data.curves.remove(cu)
    return new


# ------------------------------------------------------------------ 賽道
def build_course():
    C = collection("沙崙越野賽道")
    mk = lambda n, hexv, **k: material("賽道 " + n, [((hexv >> s) & 255) / 255 for s in (16, 8, 0)], **k)
    M = dict(grass=mk("草地", 7309906, rough=0.95), lane=mk("車道", 11447466, rough=0.9), concrete=mk("混凝土", 12170926, rough=0.85), steel=mk("鋼構", 10265771, metal=0.5, rough=0.5),
             mud=mk("泥", 6177063, rough=0.35), water=mk("水", 8022607, rough=0.06, alpha=0.55), wood=mk("木板", 13214826, rough=0.8), gravel=mk("礫石", 9276035, rough=0.95),
             rock=mk("石塊", 8223348, rough=0.9), cone=mk("三角錐", 15751706, rough=0.6), white=mk("白", 15921906, rough=0.6), bypass=mk("旁通道", 10133668, rough=0.9),
             black=mk("黑", 2236962, rough=0.6), yellow=mk("黃", 15910144, rough=0.5), start=mk("起點", 13194268, rough=0.5), finish=mk("終點", 3108786, rough=0.5), ink=mk("標示字", 1908001, rough=0.7))
    ZO, ZR = W["ZO"], W["ZR"]
    route = CS.build_route()
    box("草地", 700, 0.02, 500, 44, -0.022, 0, M["grass"], C)
    for z, n in ((ZO, "去程車道"), (ZR, "回程車道")):
        box(n, W["L"] + 2, 0.008, W["laneW"], W["L"] / 2, -0.004, z, M["lane"], C)
    box("旁通道 去程", 76, 0.004, 1.4, 50, 0.0, ZO + 3, M["bypass"], C)
    box("旁通道 回程", 66, 0.004, 1.4, 62, 0.0, ZR - 3, M["bypass"], C)
    # 路線虛線
    v, f, path = [], [], route["path"]
    for i in range(0, len(path) - 24, 40):                     # 每 2 m 一段 1.2 m 的短線
        a, b = path[i], path[i + 24]
        d = math.hypot(b[0] - a[0], b[1] - a[1]) or 1
        nx, nz = -(b[1] - a[1]) / d * 0.04, (b[0] - a[0]) / d * 0.04
        k = len(v)
        v += [tuple(P(a[0] + nx, 0.012, a[1] + nz)), tuple(P(a[0] - nx, 0.012, a[1] - nz)), tuple(P(b[0] - nx, 0.012, b[1] - nz)), tuple(P(b[0] + nx, 0.012, b[1] + nz))]
        f.append((k, k + 1, k + 2, k + 3))
    mesh_obj("巡航路線", v, f, M["yellow"], C)
    for z, name, col in ((ZO, "起點", "start"), (ZR, "終點", "finish")):
        box(f"{name}門柱 A", 0.15, 3, 0.15, 1, 1.5, z - 2, M["steel"], C)
        box(f"{name}門柱 B", 0.15, 3, 0.15, 1, 1.5, z + 2, M["steel"], C)
        box(f"{name}橫樑", 0.25, 0.6, 4.2, 1, 3, z, M[col], C)
        text(name, 0.9, 2.2, 0.02, z - 2.6, M["ink"], C, yaw=-math.pi / 2)
    # 1 跨越障礙
    for x, h in W["hurdles"]:
        box(f"橫桿 {h * 100:.0f} cm", 0.1, h, 2.4, x, h / 2, ZO, M["yellow"], C)
        text(f"{h * 100:.0f} cm", 0.35, x, 0.02, ZO + 1.75, M["ink"], C, yaw=-math.pi / 2)
    # 2 泥水坑
    mx = (W["mud"][0] + W["mud"][1]) / 2
    for s in (-1, 1):
        box("泥坑緣石", 20.2, 0.1, 0.1, mx, 0.05, ZO + s * 1.25, M["concrete"], C)
    field("泥水坑", 20, 80, 10, CS.h_mud, mx, ZO, M["mud"], C)
    box("泥水坑水面", 19.8, 0.002, 2.3, mx, 0.062, ZO, M["water"], C)
    # 3 樓梯與平台、4 下坡
    sw, sx0 = W["stairs"]["width"], W["stairs"]["x0"]
    for i in range(W["stairs"]["n"]):
        h = W["stairs"]["rise"] * (i + 1)
        box(f"樓梯 第 {i + 1} 階", ST["tread"], h, sw, sx0 + i * ST["tread"] + ST["tread"] / 2, h / 2, ZO, M["steel"], C)
    box("樓梯平台", W["stairs"]["platform"], ST["top"], sw, ST["px0"] + W["stairs"]["platform"] / 2, ST["top"] / 2, ZO, M["steel"], C)
    for s in (-1, 1):
        ln = W["stairs"]["platform"] + W["stairs"]["n"] * ST["tread"]
        box("扶手", ln, 0.05, 0.05, sx0 + ln / 2, 1.95, ZO + s * sw / 2, M["white"], C)
        for i in range(5):
            box("扶手立柱", 0.05, 1, 0.05, ST["px0"] + i, 1.5, ZO + s * sw / 2, M["white"], C)
    x0, x1, t, hw = ST["pEnd"], ST["rEnd"], ST["top"], sw / 2
    v = [tuple(P(x0, 0, ZO - hw)), tuple(P(x0, t, ZO - hw)), tuple(P(x1, 0, ZO - hw)), tuple(P(x0, 0, ZO + hw)), tuple(P(x0, t, ZO + hw)), tuple(P(x1, 0, ZO + hw))]
    mesh_obj("20° 下坡", v, [(0, 1, 2), (3, 5, 4), (1, 4, 5, 2), (0, 2, 5, 3), (0, 3, 4, 1)], M["steel"], C)
    # 5 繞樁
    for i, b in enumerate(route["barriers"]):
        for j, (x, z) in enumerate((b["a"], b["b"])):
            bm = bmesh.new()
            bmesh.ops.create_cone(bm, cap_ends=True, segments=20, radius1=0.17, radius2=0.02, depth=0.7)
            me = bpy.data.meshes.new(f"三角錐 {i + 1}{'AB'[j]}")
            bm.to_mesh(me)
            bm.free()
            ob = bpy.data.objects.new(me.name, me)
            ob.data.materials.append(M["cone"])
            ob.location = P(x, 0.35, z)
            C.objects.link(ob)
            box("錐座", 0.4, 0.03, 0.4, x, 0.015, z, M["black"], C)
        box(f"繞樁橫桿 {i + 1}", 1.4, 0.06, 0.06, (b["a"][0] + b["b"][0]) / 2, 0.6, (b["a"][1] + b["b"][1]) / 2, M["yellow"], C, yaw=b["yaw"])
    # 6 交叉坡道、7 礫石堆
    cx, gx = (W["pitch"][0] + W["pitch"][1]) / 2, (W["gravel"][0] + W["gravel"][1]) / 2
    field("交叉俯仰側傾坡道", 20, 160, 16, CS.h_cross, cx, ZR, M["wood"], C)
    field("礫石堆坡面", 20, 100, 14, CS.h_gravel, gx, ZR, M["gravel"], C)
    for s in (-1, 1):
        box("坡道緣石", 20.2, 0.1, 0.1, cx, 0.05, ZR + s * 1.25, M["concrete"], C)
        box("礫石擋牆", 20.4, 0.6, 0.2, gx, 0.3, ZR + s * 1.3, M["concrete"], C)
    state = [11]

    def rnd():                                                   # 與網頁版相同的亂數序列，石塊位置才一致
        state[0] = (state[0] + 1831565813) & 0xFFFFFFFF
        e = state[0]
        t = ((e ^ (e >> 15)) * (1 | e)) & 0xFFFFFFFF
        t = ((t + (((t ^ (t >> 7)) * (61 | t)) & 0xFFFFFFFF)) & 0xFFFFFFFF) ^ t
        return ((t ^ (t >> 14)) & 0xFFFFFFFF) / 4294967296

    bm = bmesh.new()
    for _ in range(500):
        a, b, r = rnd() * 20, 0.1 + rnd() * 2.2, 0.03 + rnd() * 0.05
        rx, ry, rz = rnd() * 3, rnd() * 3, rnd() * 3
        geo = bmesh.ops.create_icosphere(bm, subdivisions=1, radius=1.0)
        mat = Euler((rx, ry, rz)).to_matrix().to_4x4()
        for vtx in geo["verts"]:
            q = mat @ Vector((vtx.co.x * r, vtx.co.y * r * 1.1, vtx.co.z * r * 0.6))
            vtx.co = q + P(W["gravel"][0] + a, CS.h_gravel(a, b) + r * 0.1, ZR - 1.2 + b)
    me = bpy.data.meshes.new("礫石塊")
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new("礫石塊", me)
    ob.data.materials.append(M["rock"])
    C.objects.link(ob)
    at = {1: (18, ZO + 2.3), 2: (41.4, ZO + 2.3), 3: (77, ZO + 2.3), 4: (86, ZO + 2.3), 5: (108, -2), 6: (82.7, ZR - 2.9), 7: (41.4, ZR - 2.9)}
    for n, name in enumerate(route["names"], 1):
        text(f"{n}｜{name}", 0.55, at[n][0], 0.02, at[n][1], M["ink"], C, yaw=0 if n != 5 else 0)
    return C


# ------------------------------------------------------------------ 車體
def import_vehicle(v, mats, loc):
    meta = json.loads((OUT / f"parts_{v}.json").read_text())
    info = {p["id"]: p for p in meta["parts"]}
    top = collection(meta["name"])
    layers = {l["id"]: collection(f"{v} {i + 1:02d} {l['zh']}", top) for i, l in enumerate(meta["layers"])}
    layers["internal"] = collection(f"{v} 引擎內部件", top) if v == "D" else None
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(OUT / f"TANK600R{v}.glb"))
    new = [o for o in bpy.data.objects if o not in before]
    root = bpy.data.objects.new(f"TANK600-R{v}", None)
    root.empty_display_size = 0.3
    top.objects.link(root)
    for o in new:
        if o.type != "MESH":
            continue
        pid = o.name.split(".")[0]
        p = info.get(pid)
        if p is None:
            continue
        world = o.matrix_world.copy()
        for c in list(o.users_collection):
            c.objects.unlink(o)
        (layers["internal"] if p.get("internal") else layers[p["layer"]]).objects.link(o)
        o.parent = root
        o.matrix_parent_inverse.identity()
        o.matrix_basis = world
        o.name = f"{v}_{pid}"
        o.data.name = o.name
        o.data.materials.clear()
        o.data.materials.append(mats[p["mat"]])
        o["bom"], o["layer"], o["rides"] = p["bom"], p["layer"], bool(p["rides"])
        if p.get("internal"):
            o["part"] = p["internal"]
    for o in new:                                               # 匯入時多出來的空物件
        if o.type != "MESH" and o.name in bpy.data.objects:
            bpy.data.objects.remove(o)
    root.location = loc
    root["mass_kg"], root["variant"] = meta["sim"]["mass_kg"], meta["name"]
    return root, meta


def look_at(cam, eye, target):
    cam.location = eye
    cam.rotation_euler = (Vector(target) - Vector(eye)).to_track_quat("-Z", "Y").to_euler()


def pose(root, st, lift=0.07):
    """把模擬算出的姿態套到車上（供越障算圖）；隨刀盤升降的零件升到行走高度。"""
    root.location = P(st["x"], st["h"], st["z"])
    root.rotation_mode = "XYZ"
    root.rotation_euler = (st["roll"], -st["pitch"], math.atan2(-st["dz"], st["dx"]))
    for o in root.children:
        if o.get("rides"):
            o.location.z += lift


def main():
    sc = reset()
    meta0 = json.loads((OUT / "parts_D.json").read_text())
    mats = {k: material("車 " + k, m[:3], m[3], m[4], m[5], emit=1.5 if k in ("amber", "ledwhite") else 0) for k, m in meta0["mats"].items()}
    build_course()
    d, _ = import_vehicle("D", mats, P(5.5, 0, W["ZO"]))          # 汽油款停在起點後的去程車道
    e, _ = import_vehicle("E", mats, P(5.5, 0, W["ZO"] + 3.0))    # 電動款停在旁通道
    # 光與天空
    sun = bpy.data.objects.new("太陽", bpy.data.lights.new("太陽", "SUN"))
    sun.data.energy, sun.data.angle = 4.0, math.radians(3)
    sun.rotation_euler = (math.radians(50), 0, math.radians(-35))
    sc.collection.objects.link(sun)
    world = bpy.data.worlds.new("天空")
    if world.node_tree is None:
        world.use_nodes = True
    world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.55, 0.70, 0.90, 1)
    world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.9
    sc.world = world
    cam = bpy.data.objects.new("攝影機", bpy.data.cameras.new("攝影機"))
    cam.data.lens = 50
    sc.collection.objects.link(cam)
    sc.camera = cam
    look_at(cam, P(1.6, 2.6, 11.0), P(5.6, 0.3, 6.0))
    cam.data.lens = 40
    sc.render.engine = "CYCLES"
    sc.cycles.device = "CPU"
    sc.cycles.samples = 48
    sc.cycles.use_denoising = True
    quick = "--quick" in sys.argv                              # 低解析度試算
    sc.render.resolution_x, sc.render.resolution_y = (800, 450) if quick else (1600, 900)
    sc.cycles.samples = 16 if quick else 48
    sc.view_settings.view_transform = "Standard"
    for m in [m for m in bpy.data.materials if m.users == 0]:    # 清掉匯入 GLB 時帶進來、已被取代的材質
        bpy.data.materials.remove(m)
    bpy.ops.wm.save_as_mainfile(filepath=str(OUT / "TANK600R_shalun.blend"), compress=True)
    n_obj = sum(1 for o in bpy.data.objects if o.type == "MESH")
    n_tri = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in bpy.data.objects if o.type == "MESH")
    print(f"已存檔 TANK600R_shalun.blend：{n_obj} 個網格物件、{n_tri} 個三角面、{len(bpy.data.materials)} 種材質")
    if "--no-render" in sys.argv:
        return

    def shot(name, eye, target, lens=50):
        cam.data.lens = lens
        look_at(cam, eye, target)
        sc.render.filepath = str(OUT / f"render_{name}.png")
        bpy.ops.render.render(write_still=True)
        print("算圖", name)

    shot("1_both", P(1.6, 2.6, 11.0), P(5.6, 0.3, 6.0), 40)
    shot("2_gasoline", P(8.4, 1.6, 1.6), P(5.45, 0.33, 4.5), 50)
    shot("3_electric", P(2.9, 1.8, 10.3), P(5.5, 0.33, 7.5), 55)
    shot("4_electronics", P(4.15, 1.25, 8.25), P(5.03, 0.36, 7.5), 60)
    shot("8_gasoline_engine", P(6.9, 1.25, 3.2), P(5.6, 0.42, 4.5), 60)
    # 越障姿態：由準靜態模擬取得
    poses = json.loads(subprocess.run(["node", str(Path(__file__).parent / "pose_at.mjs")], capture_output=True, text=True, check=True).stdout)
    pose(e, poses["E_stairs"])
    pose(d, poses["D_hurdle"])
    se, sd = poses["E_stairs"], poses["D_hurdle"]
    shot("5_electric_stairs", P(se["x"] - 2.6, se["h"] + 1.6, se["z"] + 3.4), P(se["x"] + 0.2, se["h"] + 0.3, se["z"]), 50)
    shot("6_gasoline_hurdle", P(sd["x"] + 2.8, 1.3, sd["z"] + 3.0), P(sd["x"], sd["h"] + 0.3, sd["z"]), 50)
    shot("7_course", P(58, 92, 78), P(60, 0, -1), 32)


if __name__ == "__main__":
    main()
