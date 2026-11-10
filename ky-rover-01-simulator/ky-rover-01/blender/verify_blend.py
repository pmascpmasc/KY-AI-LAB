"""Checks a built .blend against the simulator data it was made from:
  1. the keyframed pose (position, pitch, both flipper angles, belt travel) equals data/<design>.json on sampled frames;
  2. with the vehicle level and the flippers straight, the model's real bounding box (modifiers applied) equals the
     dimensions printed on the drawing: overall length, overall width, deck height, LiDAR-top height, and the tracks
     rest on the ground (lowest point at z = 0).
    python verify_blend.py data/sweep.json out/sweep/ky-rover-01-sweep.blend
"""
import json
import math
import sys

import bpy
from mathutils import Vector

data = json.load(open(sys.argv[1]))
bpy.ops.wm.open_mainfile(filepath=sys.argv[2])
P = data['P']
sc = bpy.context.scene
fails = 0


def ok(cond, msg):
    global fails
    print(('PASS  ' if cond else 'FAIL  ') + msg)
    fails += not cond


# 1. keyframes
root = bpy.data.objects['Rover']
worst = 0.0
frames = sorted(set([0, data['marks']['climb'], (data['marks']['climb'] + data['marks']['top']) // 2, data['marks']['top'], (data['marks']['descent'] + data['marks']['floor']) // 2, len(data['frames']) - 1]))
for i in frames:
    sc.frame_set(i + 1)
    X, h, th, phF, phR, odo = data['frames'][i]
    got = [root.location.x, root.location.z, -math.degrees(root.rotation_euler.y), math.degrees(bpy.data.objects['Flipper FR'].rotation_euler.z), 180 - math.degrees(bpy.data.objects['Flipper RR'].rotation_euler.z), bpy.data.objects['Main belt R'].location.x]
    worst = max(worst, *(abs(a - b) for a, b in zip(got, [X, h, th, phF, phR, odo])))
ok(worst < 1e-3, f'keyframed pose equals the simulator on {len(frames)} sampled frames (largest difference {worst:.2e})')

# 2. dimensions, level with flippers straight
for ob in bpy.data.objects:
    ob.animation_data_clear()
root.location = (0, 0, P['rMain'])
root.rotation_euler = (0, 0, 0)
for name in ('FL', 'FR'):
    bpy.data.objects['Flipper ' + name].rotation_euler = (0, 0, 0)
for name in ('RL', 'RR'):
    bpy.data.objects['Flipper ' + name].rotation_euler = (0, 0, math.pi)
bpy.context.view_layer.update()
dg = bpy.context.evaluated_depsgraph_get()
rover = bpy.data.collections['KY ROVER-01']
lo = Vector((1e9, 1e9, 1e9))
hi = Vector((-1e9, -1e9, -1e9))
tops = {}
for ob in rover.all_objects:
    if ob.type != 'MESH':
        continue
    ev = ob.evaluated_get(dg)
    me = ev.to_mesh()
    zmax = -1e9
    for v in me.vertices:
        w = ev.matrix_world @ v.co
        for k in range(3):
            lo[k] = min(lo[k], w[k])
            hi[k] = max(hi[k], w[k])
        zmax = max(zmax, w.z)
    tops[ob.name] = zmax
    ev.to_mesh_clear()
half = P['axle'] / 2 + P['flipL'] + P['rTip']
wid = P['flipZ'] + P['flipW'] / 2 + 0.026
mm = lambda v: round(v * 1000, 1)
tol = 0.0015
ok(abs((hi.x - lo.x) - 2 * half) < tol, f'overall length {mm(hi.x - lo.x)} mm (drawing: {mm(2 * half)})')
ok(abs((hi.y - lo.y) - 2 * wid) < tol, f'overall width {mm(hi.y - lo.y)} mm (drawing: {mm(2 * wid)})')
ok(abs(lo.z) < tol, f'tracks rest on the ground: lowest point {mm(lo.z)} mm')
ok(abs(tops['Deck'] - (P['rMain'] + 0.25)) < tol, f"deck height {mm(tops['Deck'])} mm (drawing: {mm(P['rMain'] + 0.25)})")
ok(abs(tops['LiDAR cap'] - (P['rMain'] + 0.25 + 0.088)) < tol, f"LiDAR top {mm(tops['LiDAR cap'])} mm (drawing: {mm(P['rMain'] + 0.338)})")
belly = bpy.data.objects['Belly'].evaluated_get(dg)
bz = min((belly.matrix_world @ v.co).z for v in belly.to_mesh().vertices)
clear = P['rMain'] + min(y for _, y in P['body'])
ok(abs(bz - clear) < tol, f'ground clearance under the belly {mm(bz)} mm (drawing: {mm(clear)})')
print('all checks passed' if not fails else f'{fails} check(s) failed')
sys.exit(1 if fails else 0)
