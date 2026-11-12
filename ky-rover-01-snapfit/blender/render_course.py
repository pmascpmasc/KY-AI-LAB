"""在 Blender 匯入 export.mjs 產生的賽道與車體，設定天空、太陽與相機，逐一算出各關的靜態圖，並存成 .blend。
用法：python blender/render_course.py [--samples 64] [--res 1600 900] [--only 3-stairs] [--blend-only]   （需 pip install bpy，或 blender -b -P）
座標：three.js 的 (x, y, z) 對到 Blender 的 (x, -z, y)。"""
import bpy, json, math, os, sys
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
DATA, OUT = os.path.join(HERE, 'data'), os.path.join(HERE, 'out')
argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
def opt(name, n, default):
    return [type(d)(v) for d, v in zip(default, argv[argv.index(name) + 1: argv.index(name) + 1 + n])] if name in argv else default
SAMPLES, = opt('--samples', 1, [64]); RES = opt('--res', 2, [1600, 900]); ONLY, = opt('--only', 1, [''])
B = lambda p: Vector((p[0], -p[2], p[1]))
os.makedirs(OUT, exist_ok=True)
meta = json.load(open(os.path.join(DATA, 'shots.json')))

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
def collection(name):
    c = bpy.data.collections.new(name); scene.collection.children.link(c); return c
def import_glb(path, coll):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    objs = [o for o in bpy.data.objects if o not in before]
    for o in objs:
        for c in list(o.users_collection): c.objects.unlink(o)
        coll.objects.link(o)
    return objs

# ---- 賽道 ----
c_course = collection('Course')
import_glb(os.path.join(DATA, 'course.glb'), c_course)
def plane(name, w, d, center, z, mat):
    bpy.ops.mesh.primitive_plane_add(size=1, location=(center[0], center[1], z))
    o = bpy.context.object; o.name = name; o.scale = (w, d, 1); o.data.materials.append(mat)
    for c in list(o.users_collection): c.objects.unlink(o)
    c_course.objects.link(o); return o
grass = bpy.data.materials.new('Grass'); grass.use_nodes = True
grass.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.16, 0.25, 0.085, 1)
grass.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = 0.95
plane('Grass', 700, 500, (44, -22), -0.06, grass)
photo = bpy.data.materials.new('Aerial photo'); photo.use_nodes = True
tex = photo.node_tree.nodes.new('ShaderNodeTexImage'); tex.image = bpy.data.images.load(os.path.join(HERE, '..', 'assets', 'shalun-aerial.jpg'))
bsdf = photo.node_tree.nodes['Principled BSDF']; bsdf.inputs['Roughness'].default_value = 1.0
photo.node_tree.links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
plane('Aerial photo', 255.6, 117.2, (44.2, -22.2), -0.01, photo)   # 基地空拍照，約 7.2 px/m

# ---- 天空與太陽 ----
world = bpy.data.worlds.new('Sky'); world.use_nodes = True; scene.world = world
bg = world.node_tree.nodes['Background']; sky = world.node_tree.nodes.new('ShaderNodeTexSky')
for t in ('MULTIPLE_SCATTERING', 'NISHITA', 'HOSEK_WILKIE'):
    try: sky.sky_type = t; break
    except TypeError: pass
for k, v in (('sun_elevation', math.radians(48)), ('sun_rotation', math.radians(215)), ('sun_intensity', 0.35), ('sun_disc', False)):
    try: setattr(sky, k, v)
    except Exception: pass
world.node_tree.links.new(sky.outputs['Color'], bg.inputs['Color']); bg.inputs['Strength'].default_value = 0.11
sun = bpy.data.lights.new('Sun', 'SUN'); sun.energy = 2.6; sun.angle = math.radians(2.5)
so = bpy.data.objects.new('Sun', sun); scene.collection.objects.link(so); so.rotation_euler = (math.radians(42), 0, math.radians(215 - 180))

# ---- 算圖設定 ----
scene.render.engine = 'CYCLES'; scene.cycles.samples = SAMPLES; scene.cycles.device = 'CPU'
try: scene.cycles.use_denoising = True; scene.cycles.denoiser = 'OPENIMAGEDENOISE'
except Exception as e: print('denoiser:', e)
scene.render.resolution_x, scene.render.resolution_y = RES
scene.render.image_settings.file_format = 'JPEG'; scene.render.image_settings.quality = 92
try: scene.view_settings.view_transform = 'AgX'; scene.view_settings.look = 'AgX - Medium High Contrast'
except Exception: pass
cam = bpy.data.objects.new('Camera', bpy.data.cameras.new('Camera')); scene.collection.objects.link(cam); scene.camera = cam
cam.data.lens = 38; cam.data.clip_end = 2000
def aim(pos, target):
    cam.location = pos; cam.rotation_euler = (target - pos).to_track_quat('-Z', 'Y').to_euler()

# ---- 各關 ----
def lettering(objs):  # 上蓋側面字樣（匯出檔裡是兩個空物件）
    made = []
    for o in [o for o in objs if o.name.startswith('Lettering')]:
        cu = bpy.data.curves.new('Lettering', 'FONT'); cu.body = 'KY ROVER-01'; cu.align_x = 'CENTER'; cu.align_y = 'CENTER'; cu.size = 62; cu.shear = 0.25; cu.extrude = 0.4
        t = bpy.data.objects.new(o.name + ' text', cu); o.users_collection[0].objects.link(t); t.parent = o; t.rotation_euler = (math.radians(90), 0, 0)
        m = bpy.data.materials.get('Lettering') or bpy.data.materials.new('Lettering'); m.use_nodes = True
        m.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.02, 0.02, 0.022, 1); cu.materials.append(m); made.append(t)
    return made
c_rover = collection('KY ROVER-01')
shots = [s for s in meta['shots'] if not ONLY or s['name'] == ONLY]
for i, s in enumerate(shots):
    objs = import_glb(os.path.join(DATA, s['file']), c_rover); objs += lettering(objs)
    tg = B(s['target']); aim(tg + (B(s['camera']) - tg) * 0.7, tg)
    scene.render.filepath = os.path.join(OUT, f"shalun-{meta['design']}-{s['name']}.jpg")
    if '--blend-only' not in argv: bpy.ops.render.render(write_still=True); print('rendered', scene.render.filepath, flush=True)
    if i < len(shots) - 1:
        for o in objs: bpy.data.objects.remove(o, do_unlink=True)
# 全景（最後一關的車留在場景裡）
if not ONLY:
    aim(Vector((-22, -52, 30)), Vector((52, 0, 0))); cam.data.lens = 30
    scene.render.filepath = os.path.join(OUT, f"shalun-{meta['design']}-0-overview.jpg")
    if '--blend-only' not in argv: bpy.ops.render.render(write_still=True)
    last = shots[-1]; tg = B(last['target']); aim(tg + (B(last['camera']) - tg) * 0.7, tg); cam.data.lens = 38
    bpy.ops.file.pack_all()
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, f"ky-rover-01-{meta['design']}-shalun.blend"), compress=True)
print('done')
