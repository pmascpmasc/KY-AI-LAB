"""KY ROVER-01 in Blender: builds the vehicle from the same parameters as the web simulator, replays the simulator's
stair run as keyframes, and renders stills, drawing views and a preview animation.

Runs in Blender (4.2 LTS or newer) or with the `bpy` Python module:
    blender -b -P build_rover.py -- --data data/sweep.json --out out/sweep --blend --stills
    python build_rover.py -- --data data/sweep.json --out out/sweep --blend --stills

    --blend            save <out>/ky-rover-01-<design>.blend (model + animation)
    --stills           render hero / on-stairs / internals PNGs
    --ortho            render the line-drawing views used by drawing_sheet.py (side, top, front, iso)
    --anim A B STEP    render frames A..B every STEP to <out>/frames/
    --samples N        Cycles samples (default 48)        --res W H   still resolution (default 1600 900)

Geometry is written in the simulator's body frame (x forward, y up, z to the vehicle's right) under an empty called
"Frame" that is rotated into Blender's Z-up world, so every number below matches src/kin.js and src/rover.js.
Blender does no physics here: data/<design>.json (made by export.mjs) holds the pose of every frame.
"""
import json
import math
import os
import sys

import bpy  # first: with the bpy pip module, bmesh only exists once bpy is loaded
import bmesh

D2R = math.pi / 180


# ---------------------------------------------------------------------------------------------- arguments
def parse_args():
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    a = {'data': None, 'out': 'out', 'blend': False, 'stills': False, 'ortho': False, 'anim': None, 'samples': 48, 'res': (1600, 900)}
    i = 0
    while i < len(argv):
        k = argv[i]
        if k in ('--blend', '--stills', '--ortho'):
            a[k[2:]] = True
        elif k == '--anim':
            a['anim'] = tuple(int(v) for v in argv[i + 1:i + 4])
            i += 3
        elif k == '--res':
            a['res'] = (int(argv[i + 1]), int(argv[i + 2]))
            i += 2
        elif k in ('--data', '--out'):
            a[k[2:]] = argv[i + 1]
            i += 1
        elif k == '--samples':
            a['samples'] = int(argv[i + 1])
            i += 1
        else:
            raise SystemExit(f'unknown argument {k}')
        i += 1
    if not a['data']:
        raise SystemExit('--data data/<design>.json is required')
    return a


# ---------------------------------------------------------------------------------------------- materials
def material(name, color, rough=0.5, metal=0.0, emit=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    c = [int(color[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    lin = [((v + 0.055) / 1.055) ** 2.4 if v > 0.04045 else v / 12.92 for v in c]
    b.inputs['Base Color'].default_value = (*lin, 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    if emit:
        b.inputs['Emission Color'].default_value = (*lin, 1)
        b.inputs['Emission Strength'].default_value = emit
    m.diffuse_color = (*lin, 1)
    return m


def make_materials():
    return {
        'orange': material('Orange shell', '#e0742f', 0.48, 0.25),
        'shell': material('Dark shell', '#3b3e43', 0.55, 0.45),
        'frame': material('Frame', '#2a2c30', 0.6, 0.5),
        'rubber': material('Rubber', '#1d1e20', 0.92, 0.0),
        'wheel': material('Wheel', '#34363a', 0.5, 0.6),
        'steel': material('Steel', '#c3c6ca', 0.32, 0.95),
        'glass': material('Glass', '#0c0f13', 0.12, 0.3),
        'lens': material('Lens', '#14202e', 0.05, 0.5),
        'red': material('E-stop red', '#cf2a22', 0.4, 0.1),
        'yellow': material('E-stop yellow', '#f0bf2e', 0.45, 0.1),
        'led': material('LED', '#f4f8ff', 0.3, 0.0, emit=4.0),
        'inner': material('Electronics', '#4c5a66', 0.6, 0.3),
        'battery': material('Battery', '#2f4152', 0.55, 0.3),
        'motor': material('Motor', '#9aa3ab', 0.35, 0.85),
        'ink': material('Lettering', '#26282b', 0.6, 0.0),
        'concrete': material('Concrete', '#b9bbbe', 0.9, 0.0),
        'floor': material('Floor', '#d6d7da', 0.6, 0.0),
    }


# ---------------------------------------------------------------------------------------------- mesh helpers
# every helper takes simulator-frame coordinates: x forward, y up, z right
def obj_from_bm(name, bm, parent, mat, loc=(0, 0, 0), rot_z=0.0, bevel=0.0, coll=None):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    (coll or bpy.context.scene.collection).objects.link(ob)
    ob.parent = parent
    ob.location = loc
    ob.rotation_euler = (0, 0, rot_z)
    if mat:
        me.materials.append(mat)
    if bevel:
        b = ob.modifiers.new('Bevel', 'BEVEL')
        b.width = bevel
        b.segments = 2
        b.limit_method = 'ANGLE'
    return ob


def prism(name, pts, a0, a1, parent, mat, axis='z', bevel=0.0, **kw):
    """Extrude a 2D outline. axis 'z': pts are (x, y), extruded from z=a0 to a1. axis 'x': pts are (z, y), along x.
    axis 'y': pts are (x, z), extruded from y=a0 to a1."""
    place = {'z': lambda u, v, a: (u, v, a), 'x': lambda u, v, a: (a, v, u), 'y': lambda u, v, a: (u, a, v)}[axis]
    bm = bmesh.new()
    lo = [bm.verts.new(place(u, v, a0)) for u, v in pts]
    hi = [bm.verts.new(place(u, v, a1)) for u, v in pts]
    bm.faces.new(lo)
    bm.faces.new(hi)
    n = len(pts)
    for i in range(n):
        bm.faces.new((lo[i], lo[(i + 1) % n], hi[(i + 1) % n], hi[i]))
    return obj_from_bm(name, bm, parent, mat, bevel=bevel, **kw)


def box(name, size, center, parent, mat, bevel=0.0, **kw):
    sx, sy, sz = size
    cx, cy, cz = center
    pts = [(cx - sx / 2, cy - sy / 2), (cx + sx / 2, cy - sy / 2), (cx + sx / 2, cy + sy / 2), (cx - sx / 2, cy + sy / 2)]
    return prism(name, pts, cz - sz / 2, cz + sz / 2, parent, mat, bevel=bevel, **kw)


def cyl(name, r, w, center, parent, mat, axis='z', seg=48, r2=None, **kw):
    """Cylinder (or cone frustum r -> r2) of length w centred at `center`, along the given simulator axis."""
    bm = bmesh.new()
    ring = lambda a, rr: {'z': lambda c, s: (rr * c, rr * s, a), 'y': lambda c, s: (rr * c, a, rr * s), 'x': lambda c, s: (a, rr * c, rr * s)}[axis]
    lo = [bm.verts.new(ring(-w / 2, r)(math.cos(i * 2 * math.pi / seg), math.sin(i * 2 * math.pi / seg))) for i in range(seg)]
    hi = [bm.verts.new(ring(w / 2, r if r2 is None else r2)(math.cos(i * 2 * math.pi / seg), math.sin(i * 2 * math.pi / seg))) for i in range(seg)]
    caps = [bm.faces.new(lo), bm.faces.new(hi)]
    for i in range(seg):
        f = bm.faces.new((lo[i], lo[(i + 1) % seg], hi[(i + 1) % seg], hi[i]))
        f.smooth = True
    for c in caps:
        for e in c.edges:
            e.smooth = False
    return obj_from_bm(name, bm, parent, mat, loc=center, **kw)


def round_rect(x0, y0, x1, y1, r, n=6):
    pts = []
    for cx, cy, a0 in ((x1 - r, y0 + r, -90), (x1 - r, y1 - r, 0), (x0 + r, y1 - r, 90), (x0 + r, y0 + r, 180)):
        for i in range(n + 1):
            a = (a0 + 90 * i / n) * D2R
            pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    return pts


def capsule(r0, r1, length, n=20):
    """Outline of the hull of two circles (radius r0 at the origin, r1 at x=length)."""
    be = math.asin((r0 - r1) / length)
    pts = [(r0 * math.cos(a), r0 * math.sin(a)) for a in (math.pi / 2 + be + i * (math.pi - 2 * be) / n for i in range(n + 1))]
    pts += [(length + r1 * math.cos(a), r1 * math.sin(a)) for a in (-math.pi / 2 + be + i * (math.pi - 2 * be) / n for i in range(n + 1))]
    return pts


def plate_with_slot(name, outer, inner, thick, parent, mat, loc, coll=None):
    """A flat plate in the x-y plane with one cut-out, `thick` deep along z."""
    bm = bmesh.new()
    edges = []
    for loop in (outer, inner):
        vs = [bm.verts.new((x, y, 0)) for x, y in loop]
        edges += [bm.edges.new((vs[i], vs[(i + 1) % len(vs)])) for i in range(len(vs))]
    bmesh.ops.triangle_fill(bm, edges=edges, use_beauty=True)
    ob = obj_from_bm(name, bm, parent, mat, loc=loc, coll=coll)
    s = ob.modifiers.new('Solidify', 'SOLIDIFY')
    s.thickness = thick
    s.offset = 0
    return ob


# ---------------------------------------------------------------------------------------------- belts
def belt_path(ca, ra, cb, rb):
    """Convex loop around two circles, counter-clockwise seen from +z. Returns (length, at(s) -> (x, y)).
    Same construction as beltPath() in src/rover.js."""
    dx, dy = cb[0] - ca[0], cb[1] - ca[1]
    d = math.hypot(dx, dy)
    al = math.atan2(dy, dx)
    be = math.asin((ra - rb) / d)
    n1 = al + math.pi / 2 - be
    n2 = al - math.pi / 2 + be
    tl = math.sqrt(d * d - (ra - rb) ** 2)
    sb = rb * (n1 - n2)
    sa = ra * (2 * math.pi - (n1 - n2))
    L = 2 * tl + sa + sb
    pt = lambda c, r, a: (c[0] + r * math.cos(a), c[1] + r * math.sin(a))
    a0, b0, b1, a1 = pt(ca, ra, n2), pt(cb, rb, n2), pt(cb, rb, n1), pt(ca, ra, n1)

    def at(s):
        s %= L
        if s < tl:
            u = s / tl
            return (a0[0] + (b0[0] - a0[0]) * u, a0[1] + (b0[1] - a0[1]) * u)
        s -= tl
        if s < sb:
            return pt(cb, rb, n2 + s / rb)
        s -= sb
        if s < tl:
            u = s / tl
            return (b1[0] + (a1[0] - b1[0]) * u, b1[1] + (a1[1] - b1[1]) * u)
        return pt(ca, ra, n1 + (s - tl) / ra)

    return L, at


def belt(name, parent, ca, ra, cb, rb, width, thick, pitch, mats, z=0.0, coll=None):
    """A track belt as one pad mesh arrayed along a closed curve (Array + Curve modifiers). Sliding the pad object
    along its local x runs the belt; animate() keys that with the simulator's belt odometer. The curve runs
    clockwise so a growing odometer carries the ground run backwards, as on the vehicle."""
    L, at = belt_path(ca, ra, cb, rb)
    n = round(L / pitch)
    sp = L / n
    cu = bpy.data.curves.new(name + ' path', 'CURVE')
    cu.dimensions = '3D'
    cu.twist_mode = 'Z_UP'
    sp_ = cu.splines.new('POLY')
    N = 360
    sp_.points.add(N - 1)
    for i in range(N):
        x, y = at(L - i * L / N)
        sp_.points[i].co = (x, y, 0, 1)
    sp_.use_cyclic_u = True
    path = bpy.data.objects.new(name + ' path', cu)
    (coll or bpy.context.scene.collection).objects.link(path)
    path.parent = parent
    path.location = (0, 0, z)
    path.hide_render = True
    # one pad: a link plate (inner 70 % of the belt thickness) and a grouser (outer 40 %). The curve is the belt's
    # mid-line and +y is its outer side for this clockwise loop (verify_blend.py measures it), so the grouser's
    # outer face is exactly thick / 2 out: the belt's outer surface lands on the design radius (rMain, rTip) and
    # the tracks rest on the ground
    bm = bmesh.new()
    for (sx, sy, cy) in ((sp * 0.84, thick * 0.7, -thick * 0.15), (sp * 0.36, thick * 0.4, thick * 0.3)):
        vs = [bm.verts.new((sx * (i - 0.5), cy + sy * (j - 0.5), width * (k - 0.5))) for i in (0, 1) for j in (0, 1) for k in (0, 1)]
        for q in ((0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)):
            bm.faces.new([vs[i] for i in q])
    pads = obj_from_bm(name, bm, parent, mats['rubber'], loc=(0, 0, z), coll=coll)
    arr = pads.modifiers.new('Array', 'ARRAY')
    arr.fit_type = 'FIXED_COUNT'
    arr.count = n
    arr.use_relative_offset = False
    arr.use_constant_offset = True
    arr.constant_offset_displace = (sp, 0, 0)
    cm = pads.modifiers.new('Curve', 'CURVE')
    cm.object = path
    cm.deform_axis = 'POS_X'
    return pads


# ---------------------------------------------------------------------------------------------- the vehicle
def build_rover(P, M):
    C = bpy.data.collections.new('KY ROVER-01')
    bpy.context.scene.collection.children.link(C)
    I = bpy.data.collections.new('Internals')
    C.children.link(I)
    S = bpy.data.collections.new('Shells')
    C.children.link(S)
    FT = bpy.data.collections.new('Fittings')  # what is bolted onto the shells: hide both to see inside
    C.children.link(FT)
    fk = {'coll': FT}

    def empty(name, parent=None, loc=(0, 0, 0)):
        e = bpy.data.objects.new(name, None)
        e.empty_display_size = 0.08
        C.objects.link(e)
        e.parent = parent
        e.location = loc
        return e

    root = empty('Rover')  # keyed: world position and pitch
    F = empty('Frame', root)  # simulator axes: x forward, y up, z right
    F.rotation_euler = (math.pi / 2, 0, 0)
    kw = {'coll': C}

    axle, rMain, belt_t = P['axle'], P['rMain'], P['belt']
    gz, tw = P['gauge'] / 2, P['trackW']
    fl, rRoot, rTip, fw, fz = P['flipL'], P['rRoot'], P['rTip'], P['flipW'], P['flipZ']
    a2 = axle / 2
    d = (axle - 0.62) / 2  # end parts move with their axle
    k = axle / 0.62  # side parts scale with the axle base
    deckY, topY = 0.125, 0.25
    tIn = gz - tw / 2

    # shells: belly between the tracks (the collision outline of kin.js), orange deck, dark nose and tail caps
    prism('Belly', [(x, min(y, deckY + 0.01)) for x, y in P['body']], -(tIn - 0.006), tIn - 0.006, F, M['shell'], bevel=0.006, coll=S)
    prism('Deck', [(-0.39 - d, deckY), (0.37 + d, deckY), (0.37 + d, topY), (-0.39 - d, topY)], -0.3, 0.3, F, M['orange'], bevel=0.012, coll=S)
    prism('Nose', [(0.36 + d, deckY), (0.47 + d, deckY), (0.47 + d, 0.215), (0.435 + d, topY), (0.36 + d, topY)], -0.295, 0.295, F, M['shell'], bevel=0.01, coll=S)
    prism('Tail', [(-0.46 - d, deckY), (-0.38 - d, deckY), (-0.38 - d, topY), (-0.43 - d, topY), (-0.46 - d, 0.22)], -0.295, 0.295, F, M['shell'], bevel=0.01, coll=S)
    for sz, side in ((-1, 'L'), (1, 'R')):
        for i in range(4):
            box(f'Skirt {side}{i + 1}', (0.128 * k, 0.11, 0.008), (k * (-0.21 + i * 0.14), 0.0, sz * (gz + tw / 2 + 0.008)), F, M['frame'], **kw)
        box(f'Skirt rail {side}', (0.6 * k, 0.016, 0.03), (0, 0.064, sz * (gz + tw / 2 + 0.006)), F, M['frame'], **kw)
        # lettering on the orange sides
        cu = bpy.data.curves.new(f'Lettering {side}', 'FONT')
        cu.body = 'KY ROVER-01'
        cu.size = 0.07 * min(1, k)
        cu.shear = 0.25
        cu.extrude = 0.0006
        cu.offset = 0.0016  # the default font is light; fatten the strokes
        cu.align_x = 'CENTER'
        cu.align_y = 'CENTER'
        t = bpy.data.objects.new(f'Lettering {side}', cu)
        FT.objects.link(t)
        t.parent = F
        t.location = (-0.02 * k, 0.186, sz * 0.3012)
        t.rotation_euler = (0, 0 if sz > 0 else math.pi, 0)
        cu.materials.append(M['ink'])
    # front face: stereo camera window, two lenses, two light bars
    prism('Camera bezel', round_rect(-0.13, 0.105, 0.13, 0.205, 0.022), 0.47 + d, 0.482 + d, F, M['frame'], axis='x', **fk)
    prism('Camera glass', round_rect(-0.115, 0.117, 0.115, 0.193, 0.016), 0.481 + d, 0.485 + d, F, M['glass'], axis='x', **fk)
    for z in (-0.062, 0.062):
        cyl('Lens ring', 0.022, 0.01, (0.484 + d, 0.155, z), F, M['steel'], axis='x', **fk)
        cyl('Lens', 0.016, 0.012, (0.487 + d, 0.155, z), F, M['lens'], axis='x', **fk)
    for z in (-0.13, 0.13):
        box('Light bar', (0.006, 0.012, 0.075), (0.473 + d, 0.075, z), F, M['led'], **fk)
    # deck top: hatch, two handles, e-stop, antenna, LiDAR
    box('Hatch', (0.2 * k, 0.006, 0.14), (-0.24 * k, topY + 0.003, 0.11), F, M['frame'], **fk)
    for z in (-0.14, 0.12):
        x0, x1, hy, r = -0.2 * k, 0.04 * k, 0.065, 0.011
        for x in (x0, x1):
            cyl('Handle post', r, hy, (x, topY + hy / 2, z), F, M['frame'], axis='y', seg=20, **fk)
            box('Handle foot', (0.04, 0.008, 0.03), (x, topY + 0.004, z), F, M['frame'], **fk)
        cyl('Handle bar', r, x1 - x0 + 2 * r, ((x0 + x1) / 2, topY + hy, z), F, M['frame'], axis='x', seg=20, **fk)
    ex, ez = -0.34 - d, 0.19
    cyl('E-stop base', 0.043, 0.014, (ex, topY + 0.007, ez), F, M['yellow'], axis='y', **fk)
    cyl('E-stop stem', 0.02, 0.02, (ex, topY + 0.024, ez), F, M['red'], axis='y', seg=24, **fk)
    cyl('E-stop head', 0.036, 0.018, (ex, topY + 0.041, ez), F, M['red'], axis='y', r2=0.03, **fk)
    cyl('Antenna base', 0.015, 0.03, (-0.415 - d, topY + 0.015, -0.25), F, M['frame'], axis='y', seg=20, **fk)
    cyl('Antenna', 0.0065, 0.27, (-0.415 - d, topY + 0.03 + 0.135, -0.25), F, M['rubber'], axis='y', seg=12, **fk)
    lx = 0.19 + d
    box('LiDAR plate', (0.15, 0.008, 0.15), (lx, topY + 0.004, 0), F, M['frame'], **fk)
    cyl('LiDAR base', 0.054, 0.016, (lx, topY + 0.016, 0), F, M['steel'], axis='y', **fk)
    cyl('LiDAR window', 0.05, 0.046, (lx, topY + 0.047, 0), F, M['glass'], axis='y', **fk)
    cyl('LiDAR cap', 0.052, 0.018, (lx, topY + 0.079, 0), F, M['steel'], axis='y', **fk)

    # main tracks: sprocket (rear), idler (front), 4 road wheels, 2 return rollers a side, belt
    rWheel, rPath = rMain - belt_t, rMain - belt_t / 2
    belts = []
    for sz, side in ((-1, 'L'), (1, 'R')):
        z = sz * gz
        for x, nm in ((-a2, 'Sprocket'), (a2, 'Idler')):
            cyl(f'{nm} {side}', rWheel, tw * 0.86, (x, 0, z), F, M['wheel'], **kw)
            cyl(f'{nm} hub {side}', rWheel * 0.55, tw * 0.9, (x, 0, z), F, M['frame'], **kw)
        for i in range(4):
            cyl(f'Road wheel {side}{i + 1}', 0.04, tw * 0.8, (-(a2 - 0.1) + i * 2 * (a2 - 0.1) / 3, -rWheel + 0.04, z), F, M['wheel'], seg=28, **kw)
        for x in (-(a2 - 0.19), a2 - 0.19):
            cyl(f'Return roller {side}', 0.022, tw * 0.7, (x, rWheel - 0.022, z), F, M['wheel'], seg=20, **kw)
        belts.append(belt(f'Main belt {side}', F, (-a2, 0), rPath, (a2, 0), rPath, tw, belt_t, 0.04, M, z=z, coll=C))

    # flippers: a pivot empty at each main axle end (rotates about z), plate, two pulleys, hub caps, belt
    pivots = {}
    outer = capsule(0.078, 0.046, fl)
    slot = round_rect(0.1, -0.024, fl - 0.1, 0.024, 0.022)
    for end, px in (('F', a2), ('R', -a2)):
        for sz, side in ((-1, 'L'), (1, 'R')):
            p = empty(f'Flipper {end}{side}', F, (px, 0, sz * fz))
            plate_with_slot(f'Flipper plate {end}{side}', outer, slot, 0.008, p, M['frame'], (0, 0, sz * (fw / 2 + 0.006)), coll=C)
            cyl(f'Flipper root pulley {end}{side}', rRoot - belt_t, fw * 0.8, (0, 0, 0), p, M['wheel'], **kw)
            cyl(f'Flipper tip pulley {end}{side}', rTip - belt_t, fw * 0.8, (fl, 0, 0), p, M['wheel'], seg=32, **kw)
            cyl(f'Flipper hub cap {end}{side}', 0.046, 0.016, (0, 0, sz * (fw / 2 + 0.018)), p, M['steel'], **kw)
            cyl(f'Flipper tip cap {end}{side}', 0.028, 0.012, (fl, 0, sz * (fw / 2 + 0.014)), p, M['steel'], seg=28, **kw)
            belts.append(belt(f'Flipper belt {end}{side}', p, (0, 0), rRoot - belt_t / 2, (fl, 0), rTip - belt_t / 2, fw, belt_t, 0.036, M, coll=C))
            pivots[end + side] = p

    # internals (hidden behind the shells): battery where the centre of mass says, drive motors at the rear
    # sprockets, flipper drive shafts, compute box
    box('Battery', (0.36 * k, 0.1, 0.26), (-0.06 * k + (P['com'][0] - 0.01), 0.035 + (P['com'][1] - 0.07) * 0.5, 0), F, M['battery'], bevel=0.004, coll=I)
    for z in (-0.12, 0.12):
        cyl('Drive motor', 0.045, 0.11, (-a2, 0, z), F, M['motor'], coll=I)
    for x, nm in ((a2, 'front'), (-a2, 'rear')):
        cyl(f'Flipper shaft {nm}', 0.032, 0.3, (x, 0, 0), F, M['inner'], seg=24, coll=I)
    box('Compute', (0.12, 0.04, 0.16), (0.24 + d, 0.09, 0), F, M['inner'], bevel=0.003, coll=I)
    return {'root': root, 'frame': F, 'pivots': pivots, 'belts': belts, 'shells': S, 'fittings': FT, 'internals': I}


# ---------------------------------------------------------------------------------------------- scene
def build_scene(data, M):
    P = data['P']
    C = bpy.data.collections.new('Stairs')
    bpy.context.scene.collection.children.link(C)
    world = bpy.data.objects.new('World frame', None)
    C.objects.link(world)
    world.rotation_euler = (math.pi / 2, 0, 0)  # so the helpers' (x, y up, z right) land in Blender's Z-up world
    treads = data['stairs']['treads']
    W, land = 1.5, 4.2
    for i, t in enumerate(treads):
        x1 = treads[i + 1]['x0'] if i + 1 < len(treads) else land
        box(f'Step {i + 1}', (x1 - t['x0'], t['y'], W), ((t['x0'] + x1) / 2, t['y'] / 2, 0), world, M['concrete'], coll=C)
    box('Floor', (30, 0.02, 30), (0, -0.01, 0), world, M['floor'], coll=C)
    # light: pale sky, one sun from front-right-above, as in the web page's studio
    w = bpy.data.worlds.new('Studio')
    w.use_nodes = True
    bg = w.node_tree.nodes['Background']
    bg.inputs['Color'].default_value = (0.8, 0.81, 0.83, 1)
    bg.inputs['Strength'].default_value = 0.55
    bpy.context.scene.world = w
    sun = bpy.data.lights.new('Sun', 'SUN')
    sun.energy = 2.1
    sun.angle = 8 * D2R
    so = bpy.data.objects.new('Sun', sun)
    bpy.context.scene.collection.objects.link(so)
    so.rotation_euler = (38 * D2R, 12 * D2R, 35 * D2R)
    return C, so


def add_cameras(P):
    C = bpy.data.collections.new('Cameras')
    bpy.context.scene.collection.children.link(C)
    tgt = bpy.data.objects.new('Camera target', None)  # keyed: follows the vehicle without pitching
    C.objects.link(tgt)
    cams = {}
    # offsets in simulator axes (x forward, y up, z right), the same views as the web page
    for name, (ox, oy, oz) in {'Hero': (2.3, 1.05, 2.45), 'Stairs': (-1.9, 1.4, 2.45), 'Side': (0.0, 0.22, 4.9), 'Front': (3.0, 0.62, 0.75)}.items():
        cd = bpy.data.cameras.new(name)
        cd.lens = 50
        cam = bpy.data.objects.new('Camera ' + name, cd)
        C.objects.link(cam)
        cam.parent = tgt
        cam.location = (ox, -oz, oy)
        tr = cam.constraints.new('TRACK_TO')
        tr.target = tgt
        tr.track_axis = 'TRACK_NEGATIVE_Z'
        tr.up_axis = 'UP_Y'
        cams[name] = cam
    return tgt, cams


# ---------------------------------------------------------------------------------------------- pose and animation
def pose(R, tgt, X, h, th, phF, phR, odo):
    R['root'].location = (X, 0, h)
    R['root'].rotation_euler = (0, -th * D2R, 0)
    for key, p in R['pivots'].items():
        p.rotation_euler = (0, 0, phF * D2R if key[0] == 'F' else math.pi - phR * D2R)
    for b in R['belts']:
        b.location.x = odo
    if tgt:
        tgt.location = (X, 0, h + 0.12)


def animate(R, tgt, data):
    sc = bpy.context.scene
    sc.render.fps = data['fps']
    sc.frame_start = 1
    sc.frame_end = len(data['frames'])
    for i, f in enumerate(data['frames']):
        pose(R, tgt, *f)
        fr = i + 1
        R['root'].keyframe_insert('location', frame=fr)
        R['root'].keyframe_insert('rotation_euler', index=1, frame=fr)
        for p in R['pivots'].values():
            p.keyframe_insert('rotation_euler', index=2, frame=fr)
        for b in R['belts']:
            b.keyframe_insert('location', index=0, frame=fr)
        tgt.keyframe_insert('location', frame=fr)
    for name, fr in data['marks'].items():
        sc.timeline_markers.new(name, frame=fr + 1)


# ---------------------------------------------------------------------------------------------- rendering
def setup_render(samples, res):
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.samples = samples
    sc.cycles.use_denoising = True
    sc.render.resolution_x, sc.render.resolution_y = res
    sc.render.resolution_percentage = 100
    sc.render.image_settings.file_format = 'PNG'
    sc.view_settings.view_transform = 'Standard'
    sc.render.film_transparent = False


def render(path, cam):
    sc = bpy.context.scene
    sc.camera = cam
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)
    print('rendered', path, flush=True)


def render_ortho(R, P, out, M, scene_coll, sun):
    """Line-drawing views for the drawing sheet: the model as white clay with Freestyle outlines, orthographic,
    all at the same pixels-per-metre. Writes <out>/ortho_*.png and <out>/ortho.json (what each image covers)."""
    sc = bpy.context.scene
    vl = bpy.context.view_layer
    K = 1500  # px per metre
    sc.frame_set(1)
    for ob in [R['root'], *R['pivots'].values(), *R['belts']]:
        ob.animation_data_clear()
    pose(R, None, 0, P['rMain'], 0, 0, 0, 0)  # level on the ground, flippers straight out
    scene_coll.hide_render = True
    sun.hide_render = True  # flat light for the line views
    clay = material('Clay', '#f4f4f4', 1.0, 0.0)
    vl.material_override = clay
    w = sc.world.node_tree.nodes['Background']
    w.inputs['Color'].default_value = (1, 1, 1, 1)
    w.inputs['Strength'].default_value = 1.0
    sc.render.film_transparent = True
    sc.render.use_freestyle = True
    sc.render.line_thickness = 2.2
    vl.use_freestyle = True
    fs = vl.freestyle_settings
    fs.crease_angle = 150 * D2R
    ls = fs.linesets[0] if fs.linesets else fs.linesets.new('Outline')
    ls.select_silhouette = ls.select_border = ls.select_crease = True
    if ls.linestyle is None:  # a line set made in an empty file has no style yet
        ls.linestyle = bpy.data.linestyles.new('Outline')
    ls.linestyle.color = (0.09, 0.1, 0.11)
    sc.cycles.samples = 12
    half = P['axle'] / 2 + P['flipL'] + P['rTip']
    wid = P['flipZ'] + P['flipW'] / 2 + 0.03
    views = {
        # name: (camera location, rotation, view width m, view height m, [u0, v0] model coords of the lower-left)
        'side': ((0, -6, 0.3), (90 * D2R, 0, 0), 2 * half + 0.16, 0.8),
        'top': ((0, 0, 6), (0, 0, 0), 2 * half + 0.16, 2 * wid + 0.1),
        'front': ((6, 0, 0.3), (90 * D2R, 0, 90 * D2R), 2 * wid + 0.1, 0.8),
    }
    meta = {'K': K, 'views': {}}
    for name, (loc, rot, vw, vh) in views.items():
        cd = bpy.data.cameras.new('Ortho ' + name)
        cd.type = 'ORTHO'
        cd.ortho_scale = max(vw, vh)
        cam = bpy.data.objects.new('Ortho ' + name, cd)
        sc.collection.objects.link(cam)
        cam.location = loc
        cam.rotation_euler = rot
        sc.render.resolution_x, sc.render.resolution_y = round(vw * K), round(vh * K)
        render(os.path.join(out, f'ortho_{name}.png'), cam)
        meta['views'][name] = {'w_m': vw, 'h_m': vh, 'px': [round(vw * K), round(vh * K)], 'centre': {'side': [0, 0.3], 'top': [0, 0], 'front': [0, 0.3]}[name]}
    # a shaded 3/4 view for the corner of the sheet, same pose
    vl.material_override = None
    sun.hide_render = False
    sc.render.use_freestyle = False
    sc.cycles.samples = 48
    cd = bpy.data.cameras.new('Iso')
    cd.type = 'ORTHO'
    cd.ortho_scale = 2 * half + 0.25
    cam = bpy.data.objects.new('Iso', cd)
    sc.collection.objects.link(cam)
    cam.location = (4, -4.2, 3.2)
    tr = cam.constraints.new('TRACK_TO')
    tr.target = R['root']
    tr.track_axis = 'TRACK_NEGATIVE_Z'
    tr.up_axis = 'UP_Y'
    sc.render.resolution_x, sc.render.resolution_y = 1500, 900
    render(os.path.join(out, 'ortho_iso.png'), cam)
    with open(os.path.join(out, 'ortho.json'), 'w') as f:
        json.dump(meta, f)


# ---------------------------------------------------------------------------------------------- main
def main():
    a = parse_args()
    with open(a['data']) as f:
        data = json.load(f)
    P = data['P']
    os.makedirs(a['out'], exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    M = make_materials()
    R = build_rover(P, M)
    scene_coll, sun = build_scene(data, M)
    tgt, cams = add_cameras(P)
    animate(R, tgt, data)
    setup_render(a['samples'], a['res'])
    sc = bpy.context.scene
    sc.camera = cams['Hero']
    sc.frame_set(1)
    if a['blend']:
        path = os.path.abspath(os.path.join(a['out'], f"ky-rover-01-{data['design']}.blend"))
        bpy.ops.wm.save_as_mainfile(filepath=path)
        print('saved', path, flush=True)
    if a['stills']:
        sc.frame_set(1)
        render(os.path.join(a['out'], 'hero.png'), cams['Hero'])
        # mid-flight on the way up: the frame where the body origin is nearest the middle of the flight
        mid = data['stairs']['run'] * (data['stairs']['steps'] - 1) / 2
        climb = range(data['marks']['climb'], data['marks']['top'])
        fr = min(climb, key=lambda i: abs(data['frames'][i][0] - mid)) + 1
        sc.frame_set(fr)
        render(os.path.join(a['out'], 'stairs.png'), cams['Stairs'])
        render(os.path.join(a['out'], 'stairs_side.png'), cams['Side'])
        sc.frame_set(1)
        R['shells'].hide_render = R['fittings'].hide_render = True
        render(os.path.join(a['out'], 'internals.png'), cams['Hero'])
        R['shells'].hide_render = R['fittings'].hide_render = False
    if a['anim']:
        a0, a1, st = a['anim']
        os.makedirs(os.path.join(a['out'], 'frames'), exist_ok=True)
        sc.render.resolution_x, sc.render.resolution_y = a['res']
        for fr in range(a0, a1 + 1, st):
            sc.frame_set(fr)
            render(os.path.join(a['out'], 'frames', f'{fr:04d}.png'), cams['Stairs' if fr > data['marks']['descent'] else 'Hero'])
    if a['ortho']:
        render_ortho(R, P, a['out'], M, scene_coll, sun)


if __name__ == '__main__':
    main()
