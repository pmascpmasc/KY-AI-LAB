"""KY ROVER-01 design drawing: lays the three orthographic line views rendered by build_rover.py --ortho out on an
A2 sheet at 1:5 (third-angle: top view above the side view, nose view to its right) and draws the dimensions on top.
Every dimension is computed here from the design's parameters (data/<design>.json), not measured off the pictures.

    python drawing_sheet.py data/sweep.json out/sweep        -> out/sweep/ky-rover-01-<design>-drawing.svg
Turn the SVG into PDF / PNG with sheet_to_pdf.mjs, or open it in a browser and print at A2.
"""
import base64
import datetime
import json
import math
import os
import sys

MM = 200.0  # sheet mm per model metre: scale 1:5
INK = '#1c2f45'  # dimensions
AC = '#d9601a'  # centre of mass, flipper sweep
D2R = math.pi / 180


def main(data_path, out):
    with open(data_path) as f:
        data = json.load(f)
    with open(os.path.join(out, 'ortho.json')) as f:
        meta = json.load(f)
    P = data['P']
    axle, fl, rMain, rTip = P['axle'], P['flipL'], P['rMain'], P['rTip']
    a2 = axle / 2
    half = a2 + fl + rTip
    d = (axle - 0.62) / 2
    wid = P['flipZ'] + P['flipW'] / 2 + 0.026  # to the outside of the flipper hub caps
    deckH = rMain + 0.25
    lidarH = rMain + 0.25 + 0.088
    clear = rMain + min(y for _, y in P['body'])
    bodyL = (0.47 + d) + (0.46 + d)
    # length with both flippers folded up to +70 deg: nose / tail, main wheel or folded flipper, whichever sticks out
    fold = a2 + max(rMain, fl * math.cos(70 * D2R) + rTip)
    stowed = max(0.47 + d, fold) + max(0.46 + d, fold)
    mm = lambda v: f'{round(v * 1000)}'

    def img(name):
        with open(os.path.join(out, f'ortho_{name}.png'), 'rb') as f:
            return 'data:image/png;base64,' + base64.b64encode(f.read()).decode()

    # view frames on the sheet: name -> (x, y of the top-left corner in sheet mm)
    V = meta['views']
    side_w = V['side']['w_m'] * MM
    col2 = 26 + side_w + 18
    place = {'top': (26, 20), 'side': (26, 20 + V['top']['h_m'] * MM + 16), 'front': (col2, 20 + V['top']['h_m'] * MM + 16)}
    s = []  # svg fragments

    def T(view):
        """model (u right, v up) -> sheet mm for this view"""
        x0, y0 = place[view]
        cu, cv = V[view]['centre']
        w, h = V[view]['w_m'], V[view]['h_m']
        return lambda u, v: (x0 + (u - (cu - w / 2)) * MM, y0 + ((cv + h / 2) - v) * MM)

    def line(p, q, w=0.18, col=INK, dash=None):
        s.append(f'<line x1="{p[0]:.2f}" y1="{p[1]:.2f}" x2="{q[0]:.2f}" y2="{q[1]:.2f}" stroke="{col}" stroke-width="{w}"' + (f' stroke-dasharray="{dash}"' if dash else '') + '/>')

    def text(p, t, size=3.4, anchor='middle', col=INK, weight=500, rot=0):
        tr = f' transform="rotate({rot} {p[0]:.2f} {p[1]:.2f})"' if rot else ''
        s.append(f'<text x="{p[0]:.2f}" y="{p[1]:.2f}" font-size="{size}" text-anchor="{anchor}" fill="{col}" font-weight="{weight}" paint-order="stroke" stroke="#fff" stroke-width="0.9" stroke-linejoin="round"{tr}>{t}</text>')

    def arrow(p, ang, col=INK):
        a, b = 2.2, 0.55
        c, n = math.cos(ang), math.sin(ang)
        pts = [(p[0], p[1]), (p[0] - a * c + b * n, p[1] - a * n - b * c), (p[0] - a * c - b * n, p[1] - a * n + b * c)]
        s.append('<polygon points="' + ' '.join(f'{x:.2f},{y:.2f}' for x, y in pts) + f'" fill="{col}"/>')

    def dim_h(view, u1, u2, v, label, from_v=None):
        """horizontal dimension between u1 and u2 at height v; extension lines come from from_v (model)"""
        t = T(view)
        p, q = t(u1, v), t(u2, v)
        if from_v is not None:
            for u in (u1, u2):
                a, b = t(u, from_v), t(u, v)
                line(a, (b[0], b[1] + (1.2 if b[1] > a[1] else -1.2)), 0.12)
        line(p, q)
        arrow(p, math.pi)
        arrow(q, 0)
        text(((p[0] + q[0]) / 2, p[1] - 1.1), label)

    def dim_v(view, v1, v2, u, label, from_u=None):
        t = T(view)
        p, q = t(u, v1), t(u, v2)
        if from_u is not None:
            for v in (v1, v2):
                a, b = t(from_u, v), t(u, v)
                line(a, (b[0] + (1.2 if b[0] > a[0] else -1.2), b[1]), 0.12)
        line(p, q)
        arrow(p, math.pi / 2)
        arrow(q, -math.pi / 2)
        m = (p[0] - 1.1, (p[1] + q[1]) / 2)
        text(m, label, rot=-90)

    def leader(view, at, to, label, anchor='start'):
        t = T(view)
        p, q = t(*at), t(*to)
        line(p, q, 0.14)
        s.append(f'<circle cx="{p[0]:.2f}" cy="{p[1]:.2f}" r="0.5" fill="{INK}"/>')
        text((q[0] + (1 if anchor == 'start' else -1), q[1] + 1.2), label, size=3.1, anchor=anchor)

    def centre(view, p, q):
        t = T(view)
        line(t(*p), t(*q), 0.12, INK, '6 1.5 1 1.5')

    # ------------------------------------------------------------ the views
    for name in ('top', 'side', 'front'):
        x, y = place[name]
        w, h = V[name]['w_m'] * MM, V[name]['h_m'] * MM
        s.append(f'<image x="{x:.2f}" y="{y:.2f}" width="{w:.2f}" height="{h:.2f}" href="{img(name)}"/>')
    cap = {'top': '俯視 TOP', 'side': '側視（右側）SIDE', 'front': '前視 FRONT'}
    for name in cap:
        x, y = place[name]
        text((x, y + 3), cap[name], size=3.0, anchor='start', col='#6b7684', weight=700)

    # ------------------------------------------------------------ side view (u = forward, v = height above ground)
    t = T('side')
    g0, g1 = t(-half - 0.07, 0), t(half + 0.07, 0)
    line(g0, g1, 0.35, '#6b7684')  # ground
    for u in (-a2, a2):
        centre('side', (u, rMain - 0.14), (u, rMain + 0.14))
    centre('side', (-half + 0.02, rMain), (half - 0.02, rMain))
    dim_h('side', -a2 - fl, -a2, -0.034, mm(fl), from_v=rMain)
    dim_h('side', -a2, a2, -0.034, mm(axle), from_v=rMain)
    dim_h('side', a2, a2 + fl, -0.034, mm(fl), from_v=rMain)
    dim_h('side', -half, half, -0.078, mm(2 * half), from_v=rMain)
    dim_v('side', 0, deckH, -half - 0.028, mm(deckH), from_u=-0.44 - d)
    dim_v('side', 0, lidarH, half + 0.05, mm(lidarH), from_u=0.19 + d)
    leader('side', (-a2 - rMain * 0.71, rMain + rMain * 0.71), (-a2 - 0.2, rMain + 0.27), f'主輪 / 臂根輪 Ø{mm(2 * rMain)}', 'end')
    leader('side', (a2 + fl + rTip * 0.71, rMain + rTip * 0.71), (a2 + fl - 0.02, rMain + 0.24), f'臂尖輪 Ø{mm(2 * rTip)}')
    # ground clearance, drawn between the road wheels
    c0, c1 = t(0.0, 0), t(0.0, clear)
    line(c0, c1, 0.18)
    arrow(c0, math.pi / 2)
    arrow(c1, -math.pi / 2)
    text((c0[0] + 1.5, (c0[1] + c1[1]) / 2 + 1.2), f'離地 {mm(clear)}', size=3.0, anchor='start')
    # flipper sweep, +70 / -70 deg about each pivot (clipped to the view)
    x, y = place['side']
    s.append(f'<clipPath id="cs"><rect x="{x}" y="{y}" width="{V["side"]["w_m"] * MM}" height="{V["side"]["h_m"] * MM}"/></clipPath>')
    lim = P['flipLim'][1]
    for sg in (1, -1):
        pv = (sg * a2, rMain)
        pts = [t(pv[0] + sg * fl * math.cos(a * D2R), pv[1] + fl * math.sin(a * D2R)) for a in range(-lim, lim + 1, 2)]
        s.append('<polyline clip-path="url(#cs)" fill="none" stroke="' + AC + '" stroke-width="0.25" stroke-dasharray="1.6 1.2" points="' + ' '.join(f'{px:.2f},{py:.2f}' for px, py in pts) + '"/>')
        e = t(pv[0] + sg * fl * math.cos(lim * D2R), pv[1] + fl * math.sin(lim * D2R))
        line(t(*pv), e, 0.2, AC, '1.6 1.2')
        text((e[0] + sg * 1.5, e[1] - 1), f'臂擺幅 ±{lim}°', size=3.0, anchor='start' if sg > 0 else 'end', col=AC)
    # centre of mass
    cm = t(P['com'][0], rMain + P['com'][1])
    s.append(f'<g transform="translate({cm[0]:.2f} {cm[1]:.2f})"><circle r="2.2" fill="#fff" stroke="{AC}" stroke-width="0.35"/><path d="M-2.2 0A2.2 2.2 0 0 1 0 -2.2V0ZM2.2 0A2.2 2.2 0 0 1 0 2.2V0Z" fill="{AC}"/></g>')
    # its label sits in the open space above the handles, on a leader
    lab = t(-0.16, 0.61)
    line(cm, (lab[0] + 6, lab[1] + 1.5), 0.16, AC)
    text((lab[0], lab[1]), f'重心 CG（軸距中點前 {mm(P["com"][0])}，軸線上方 {mm(P["com"][1])}）', size=3.0, anchor='start', col=AC, weight=700)

    # ------------------------------------------------------------ top view (u = forward, v = toward the vehicle's left)
    for v in (-P['gauge'] / 2, P['gauge'] / 2):
        centre('top', (-a2 - 0.16, v), (a2 + 0.22, v))
    for v in (-P['flipZ'], P['flipZ']):
        centre('top', (-half - 0.03, v), (half + 0.05, v))
    centre('top', (-half - 0.05, 0), (half + 0.05, 0))
    dim_v('top', -wid, wid, -half - 0.045, mm(2 * wid), from_u=-a2)
    dim_v('top', -P['flipZ'], P['flipZ'], half + 0.035, mm(2 * P['flipZ']))
    dim_v('top', -P['gauge'] / 2, P['gauge'] / 2, a2 + 0.2, mm(P['gauge']))
    dim_h('top', -0.46 - d, 0.47 + d, wid + 0.028, mm(bodyL), from_v=0.3)
    tt = T('top')
    text(tt(a2 + 0.2 + 0.012, 0.02), '主履帶中心距', size=2.8, anchor='start')
    text(tt(half + 0.035 + 0.012, 0.02), '臂中心距', size=2.8, anchor='start')

    # ------------------------------------------------------------ nose view (u = toward the vehicle's left, v = height)
    t = T('front')
    line(t(-wid - 0.04, 0), t(wid + 0.04, 0), 0.35, '#6b7684')
    centre('front', (0, -0.02), (0, lidarH + 0.06))
    dim_h('front', -wid, wid, -0.07, mm(2 * wid), from_v=rMain)
    dim_h('front', -0.3, 0.3, 0.56, mm(0.6), from_v=deckH)
    dim_h('front', -P['gauge'] / 2 - P['trackW'] / 2, -P['gauge'] / 2 + P['trackW'] / 2, -0.03, mm(P['trackW']))
    dim_h('front', P['flipZ'] - P['flipW'] / 2, P['flipZ'] + P['flipW'] / 2, -0.03, mm(P['flipW']))

    # ------------------------------------------------------------ shaded view and the parameter table
    px, py = col2, 20
    s.append(f'<image x="{px}" y="{py}" width="190" height="114" href="{img("iso")}"/>')
    rows = [
        ('履帶臂長（樞軸–臂尖輪心）', mm(fl)), ('主履帶軸距', mm(axle)),
        ('全長（臂伸直）', mm(2 * half)), ('全長（臂抬起 +70°）', mm(stowed)),
        ('全寬（含臂輪轂蓋）', mm(2 * wid)), ('車體寬（甲板）', '600'),
        ('甲板高 / 雷達頂高', f'{mm(deckH)} / {mm(lidarH)}'), ('離地高（車腹）', mm(clear)),
        ('主輪外徑 / 臂尖輪外徑', f'{mm(2 * rMain)} / {mm(2 * rTip)}'), ('履帶寬（主 / 臂）', f'{mm(P["trackW"])} / {mm(P["flipW"])}'),
        ('重心（x 前 / y 軸線上）', f'{mm(P["com"][0])} / {mm(P["com"][1])}'), ('質量（假設）', f'{P["mass"]} kg'),
    ]
    ty = py + 122
    text((px, ty), '主要尺寸 mm', size=3.4, anchor='start', weight=700)
    for i, (k, v) in enumerate(rows):
        cx = px + (i % 2) * 98
        cy = ty + 6.5 + (i // 2) * 7.2
        line((cx, cy + 1.8), (cx + 92, cy + 1.8), 0.1, '#b9c0c8')
        text((cx, cy), k, size=2.9, anchor='start', col='#4a5563')
        text((cx + 92, cy), v, size=3.2, anchor='end', weight=700)

    # ------------------------------------------------------------ border and title block
    s.append('<rect x="10" y="10" width="574" height="400" fill="none" stroke="#1c2f45" stroke-width="0.5"/>')
    line((10, 392), (584, 392), 0.35)
    for x in (250, 372, 432, 492):
        line((x, 392), (x, 410), 0.2)
    text((14, 399.5), 'KY ROVER-01 自主越野車', size=5.2, anchor='start', weight=800)
    text((14, 406.5), f'概念設計圖 · {data["name"]}（{data["note"]}）', size=3.6, anchor='start')
    text((254, 399), '概念示意｜所有尺寸為假設值，待工程驗證', size=3.4, anchor='start', col=AC, weight=700)
    text((254, 405.5), '不可直接作為加工圖 · 尺寸由模擬器參數計算', size=3.0, anchor='start', col='#4a5563')
    text((376, 399), '比例 SCALE', size=2.8, anchor='start', col='#4a5563')
    text((376, 406), '1 : 5（A2）', size=4.2, anchor='start', weight=700)
    text((436, 399), '單位 UNIT', size=2.8, anchor='start', col='#4a5563')
    text((436, 406), 'mm', size=4.2, anchor='start', weight=700)
    text((496, 399), f'投影 · 來源 · {datetime.date.today().isoformat()}', size=2.8, anchor='start', col='#4a5563')
    text((496, 406), '第三角法 · Blender 正投影 + 參數標註', size=3.0, anchor='start', weight=700)

    svg = (
        '<svg xmlns="http://www.w3.org/2000/svg" width="594mm" height="420mm" viewBox="0 0 594 420" '
        'font-family="\'Noto Sans TC\',\'PingFang TC\',\'Microsoft JhengHei\',\'WenQuanYi Zen Hei\',sans-serif">'
        '<rect width="594" height="420" fill="#ffffff"/>' + ''.join(s) + '</svg>'
    )
    path = os.path.join(out, f'ky-rover-01-{data["design"]}-drawing.svg')
    with open(path, 'w', encoding='utf-8') as f:
        f.write(svg)
    print('wrote', path, f'({len(svg) / 1024:.0f} KB)')
    print('dimensions:', json.dumps({'length': mm(2 * half), 'width': mm(2 * wid), 'deck_h': mm(deckH), 'lidar_h': mm(lidarH), 'clearance': mm(clear), 'body_l': mm(bodyL)}))


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
