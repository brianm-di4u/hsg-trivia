"""Six trail souvenirs. Render offline with Blender in background mode.

Run from a checkout:
  blender -b --factory-startup --python-exit-code 1 -P tools/map/tokens.py

Optional flags after --: --out DIR, --check (build only), --samples N.
Outside Blender, --meshes writes an unlit scene description for footprint proofs.
No live session, remote resources or runtime geometry.
"""

import argparse
import json
import sys
from math import cos, degrees, pi, radians, sin, sqrt, tau
from pathlib import Path

HERE = Path(__file__).resolve().parent
SHAPES = ('circle', 'square', 'triangle', 'diamond', 'star', 'hexagon')
COLORS = ('#D7263D', '#1D5BD6', '#14904A', '#F2A90C', '#8A43C4', '#F4F1EA')
SURFACES = {
    'rim': '#3a2a1a', 'brass': '#dbab57', 'bronze': '#97602d',
    'cream': '#fff1cf', 'glass': '#1b3942', 'cedar': '#9d4725',
    'pine': '#0c5737', 'shadow': '#503826',
}
W, H, SCALE = 208, 240, 3.6
TILT = radians(45)  # tools/map/terrain.py. Checked against the shipped board when available.
SUN_AZ, SUN_EL = radians(200), radians(34)  # tools/map/build_board.py, west-south-west
AIM = 1.05
U = H / SCALE
FOOT = (W / 2, H / 2 + AIM * sin(TILT) * U)

# Model coordinates: x south (screen right), y east (away), z vertical.
# Rotations and joins are baked into vertices so proof and render use identical geometry.
def shift(a, b):
    return tuple(x + y for x, y in zip(a, b))


def unit(v):
    n = sqrt(sum(x*x for x in v))
    return tuple(x/n for x in v)


def cross(a, b):
    return (a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0])


def turn(p, pitch=0, lean=0, yaw=0):
    x, y, z = p
    a, b, c = map(radians, (pitch, lean, yaw))
    y, z = y*cos(a) + z*sin(a), z*cos(a) - y*sin(a)
    x, z = x*cos(b) + z*sin(b), z*cos(b) - x*sin(b)
    return x*cos(c) - y*sin(c), y*cos(c) + x*sin(c), z


def polygon(n=48, phase=0):
    return [(cos(phase+i*tau/n), sin(phase+i*tau/n)) for i in range(n)]


def footprint(shape):
    if shape == 'circle':
        return polygon()
    if shape == 'square':
        return [(-.82, -.82), (.82, -.82), (.82, .82), (-.82, .82)]
    if shape == 'triangle':
        return [(-1.02, -.59), (1.02, -.59), (0, 1.12)]
    if shape == 'diamond':
        return [(0, -1.08), (.89, 0), (0, 1.08), (-.89, 0)]
    if shape == 'star':
        return [(x*r, y*r) for i, (x, y) in enumerate(polygon(10, pi/2))
                for r in [1.10 if i % 2 == 0 else .52]]
    return polygon(6)


class Model:
    def __init__(self, shape, color):
        self.shape = shape
        self.palette = dict(SURFACES, enamel=color)
        self.parts = []

    def stack(self, mat, levels, smooth=False, closed=True):
        """Parallel rings, counterclockwise looking down their axis."""
        n = len(levels[0])
        vertices = [p for row in levels for p in row]
        faces = []
        for j in range(0, len(vertices)-n, n):
            for i in range(n):
                a, b = j+i, j+(i+1) % n
                faces.append((a, b, b+n, a+n))
        smooth_count = len(faces) if smooth else 0
        if closed:
            faces += [tuple(reversed(range(n))), tuple(range(len(vertices)-n, len(vertices)))]
        self.parts.append((mat, vertices, faces, smooth_count))

    def profile(self, mat, rings, at=(0, 0, 0), angles=(), sides=48, perimeter=None, closed=True):
        edge = perimeter or polygon(sides)
        levels = []
        for z, radius in rings:
            levels.append([shift(at, turn((radius*x, radius*y, z), *angles)) for x, y in edge])
        self.stack(mat, levels, smooth=len(edge) > 16, closed=closed)

    def band(self, mat, z, radius, height, bevel=.018, **kw):
        bevel = min(bevel, height*.45, radius*.45)
        self.profile(mat, [(z, radius-bevel), (z+bevel, radius),
                           (z+height-bevel, radius), (z+height, radius-bevel)], **kw)

    def ball(self, mat, at, radius, squash=1, angles=(), sides=20):
        angles_z = [(i/10-.5)*pi for i in range(11)]
        self.profile(mat, [(radius*sin(a)*squash, max(.0001, radius*cos(a))) for a in angles_z],
                     at=at, angles=angles, sides=sides)

    def pipe(self, mat, path, radius, sides=10):
        """Soft round fillets. Parallel transport keeps the tube from twisting."""
        levels = []
        basis = None
        for i, p in enumerate(path):
            q, t = path[max(0, i-1)], path[min(i+1, len(path)-1)]
            normal = unit(tuple(b-a for a, b in zip(q, t)))
            if basis is None:
                basis = (1, 0, 0) if abs(normal[0]) < .85 else (0, 1, 0)
            tangent = unit(cross(normal, basis))
            basis = cross(tangent, normal)
            levels.append([tuple(p[j]+radius*(x*basis[j]+y*tangent[j]) for j in range(3))
                           for x, y in polygon(sides)])
        self.stack(mat, levels, smooth=True)

    def plate(self, mat, points, point, depth, bevel=.018):
        """Raised enamel or metal face, supplied in local x/z, front pointing towards -y."""
        x0 = sum(x for x, _ in points) / len(points)
        z0 = sum(z for _, z in points) / len(points)
        b = min(depth*.44, bevel)
        levels = []
        for y, k in [(depth/2, .95), (depth/2-b, 1), (-depth/2+b, 1), (-depth/2, .95)]:
            levels.append([point(x0+k*(x-x0), y, z0+k*(z-z0)) for x, z in points])
        self.stack(mat, levels)


def pedestal(m):
    # A narrow cast edge and bright inset field, following the actual access shape.
    size = dict(circle=.92, square=.67, triangle=.78, diamond=.81, star=.884, hexagon=.58)[m.shape]
    contour = [(x*size, y*size) for x, y in footprint(m.shape)]
    m.band('rim', 0, 1, .085, perimeter=contour)
    m.band('enamel', .062, .995, .157, .032, perimeter=contour)
    m.band('brass', .193, .948, .045, perimeter=contour)
    m.band('enamel', .211, .875, .062, perimeter=contour)


def dome(m):
    # Bathhouse Row. Petal ribs over the rotunda and a glazed copper lantern.
    m.profile('enamel', [(.25, .62), (.32, .64), (.41, .53),
                         (.55, .46), (.88, .46), (.96, .59)])
    m.band('brass', .32, .60, .065)
    for i in range(16):
        a = i*tau/16
        points = [(r*cos(a), r*sin(a), z) for r, z in [(.53, .403), (.47, .55), (.47, .90)]]
        m.pipe('enamel', points, .048)
    m.band('bronze', .885, .605, .09)
    m.band('brass', .477, .514, .047)
    for x, y in polygon(16, pi/16):
        m.ball('brass', (x*.599, y*.599, .928), .018)
    m.band('brass', .949, .70, .096, .034)
    m.band('rim', 1.015, .67, .069)
    arc = [(1.06+.492*sin(i*pi/22), .64*cos(i*pi/22)) for i in range(11)]
    m.profile('enamel', arc, sides=60)
    for i in range(12):
        a = i*tau/12
        m.pipe('brass', [((r+.008)*cos(a), (r+.008)*sin(a), z) for z, r in arc], .018, 8)
    m.band('brass', 1.493, .214, .081)
    m.band('glass', 1.522, .15, .212, sides=8)
    for x, y in polygon(6):
        m.pipe('brass', [(.145*x, .145*y, 1.55), (.145*x, .145*y, 1.73)], .027)
    m.profile('brass', [(1.704, .156), (1.729, .20), (1.822, .054), (1.891, .037)])
    m.ball('brass', (0, 0, 1.863), .067)


def parasol(m):
    # Promenade parasol. Raked staff, four bowed silk gores and a piped scalloped valance.
    m.profile('enamel', [(.252, .53), (.329, .52), (.425, .36), (.546, .198), (.616, .179)],
              perimeter=footprint('square'))
    m.band('brass', .576, .234, .095)
    point = lambda x, y, z: shift((.054, -.133, .721), turn((x, y, z), 26, -31, 11))
    m.pipe('brass', [(0, 0, .628), point(0, 0, .021), point(0, 0, 1.33)], .078, 18)
    m.ball('brass', point(0, 0, .021), .115)
    m.ball('enamel', point(0, 0, .51), .116)
    top, hem = [], []
    for j in range(4):
        seam = []
        for i in range(25):
            v = 2*i/24 - 1
            x, y, _ = turn((.521*v, -.521-.037*(1-v*v), 0), 0, 0, j*90)
            z = .799+.042*(1-v*v)
            h = z-.129-.107*abs(sin(i*pi/8))
            if i < 24:
                top.append((x, y, z))
                hem.append((x, y, h))
            seam.append(point(x, y, h))
        m.pipe('cream', seam, .021, 8)
    # A turned edge and a narrow two-colour silk cord under the cap.
    m.stack('enamel', [[point(x, y, h) for x, y, h in hem],
                       [point(x, y, z) for x, y, z in top]], closed=False)
    m.pipe('brass', [point(*p) for p in top+[top[0]]], .018, 8)
    rings = [(1, 0), (.78, .154), (.45, .279), (.028, .434)]
    m.stack('enamel', [[point(k*x, k*y, z + h) for x, y, z in top] for k, h in rings], smooth=True)
    for i in (0, 24, 48, 72):
        x, y, z = top[i]
        m.pipe('brass', [point(k*x, k*y, z+h+.008) for k, h in rings], .025)
        m.ball('brass', point(*hem[i]), .048)
    m.ball('brass', point(0, 0, 1.30), .075)
    m.ball('enamel', point(0, 0, 1.382), .052)


def marker(m):
    # A pine crest and two bare arrow boards on a stepped cedar trailpost.
    contour = footprint('triangle')
    m.band('bronze', .25, .66, .115, perimeter=contour)
    m.profile('enamel', [(.35, .58), (.405, .59), (.54, .39), (.67, .33)], perimeter=contour)
    m.band('brass', .6, .385, .085, perimeter=contour)
    m.profile('cedar', [(.67, .215), (1.29, .198), (1.96, .122), (2.13, .025)],
              perimeter=footprint('square'))
    for z, width in [(1.505, .368), (1.735, .303), (2.003, .216)]:
        m.profile('pine', [(z-.062, width*.926), (z, width), (z+.34, .021)], sides=8)
        m.profile('enamel', [(z+.03, width*.989), (z+.33, .033)], sides=8)
    for s, h, yaw, lean in [(1, 1.615, 14, -2), (-1, 1.037, 21, 3)]:
        arm = lambda x, y, z: shift((s*.223, -.22, h), turn((x, y, z), 14, lean, yaw))
        board = [(-.457, -.154), (.501, -.157), (.681, 0), (.501, .157), (-.457, .154)]
        if s < 0:
            board = [(-x, z) for x, z in reversed(board)]
        m.plate('brass', board, arm, .154)
        m.plate('enamel', [(x*.941, z*.715) for x, z in board],
                lambda x, y, z: arm(x, y-.078, z), .046)
        m.pipe('bronze', [(0, 0, h), arm(-s*.199, -.099, 0)], .04)
        m.ball('brass', arm(-s*.199, -.113, 0), .044)


def horseshoe(m):
    # Oaklawn. A cast U with heel caulks and punched nail holes on a hollow-waisted cup.
    m.profile('enamel', [(.242, .534), (.34, .53), (.432, .381), (.526, .228),
                         (.60, .224), (.68, .259), (.75, .305)])
    m.band('bronze', .368, .461, .076)
    m.band('brass', .52, .264, .086)
    m.band('rim', .704, .304, .079)
    m.band('brass', .766, .348, .057)
    shoe = lambda x, y, z: shift((.072, -.135, 1.359), turn((x, y, z), 21, 8, -6))

    def contour(r):
        return [(-.81*r, .392), (-.978*r, .16)] + [
            (-r*cos(i*pi/22), -.79*r*sin(i*pi/22)) for i in range(23)
        ] + [(.978*r, .16), (.81*r, .392)]

    for material, y, depth, outer, inner in [('bronze', 0, .198, .728, .348),
                                              ('enamel', -.085, .083, .709, .377)]:
        points = contour(outer) + contour(inner)[::-1]
        m.plate(material, points, lambda x, t, z: shoe(x, t+y, z), depth)
    for radius in [.636, .426]:
        m.pipe('brass', [shoe(x, -.129, z) for x, z in contour(radius)], .018)
    for s in [1, -1]:
        heel = lambda x, y, z: shoe(x+s*.43, y-.021, z+.393)
        m.plate('brass', [(-.20, -.065), (.20, -.065), (.20, .068), (-.20, .068)], heel, .284)
        for a in [.45, .0, -.52, -.99]:
            m.ball('rim', shoe(s*.535*cos(a), -.127, .436*sin(a)), .054)


def tower(m):
    # Hot Springs Mountain. Tapering open truss, X bracing and a flared viewing gallery.
    m.band('bronze', .25, .67, .081, perimeter=footprint('star'))
    m.band('enamel', .315, .588, .083, perimeter=footprint('star'))
    legs = [(-.279, -.072), (.279, -.072), (.279, .072), (-.279, .072)]

    def post(i, step):
        x, y = legs[i % 4]
        k = 1-.261*step
        return x*k, y*k, .36+.557*step

    for i in range(4):
        m.pipe('enamel', [post(i, 0), post(i, 2)], .043)
        for k in range(2):
            for s in range(2):
                m.pipe('brass', [post(i+s, k), post(i+1-s, k+1)], .021, 8)
    m.band('enamel', .901, .276, .084, sides=8)
    m.profile('enamel', [(1.37, .16), (1.45, .18), (1.543, .347)], sides=8)
    m.band('brass', 1.516, .371, .086, sides=8)
    m.band('glass', 1.566, .296, .187, sides=8)
    for x, y in polygon(8):
        m.pipe('brass', [(.299*x, .299*y, 1.569), (.299*x, .299*y, 1.727)], .024)
    m.profile('enamel', [(1.71, .326), (1.747, .368), (1.81, .266)], sides=8)
    m.band('brass', 1.781, .212, .061, sides=8)
    m.ball('enamel', (0, 0, 1.921), .094)


def bell(m):
    # Streetcar bell caught on a diagonal swing. Ceramic body, cast lip, swinging clapper
    # and an open brass bail. The turned body continues inside the bell mouth.
    m.band('bronze', .244, .492, .089, sides=6)
    m.profile('enamel', [(.313, .459), (.431, .386), (.505, .34)], sides=6)
    m.band('brass', .489, .38, .064)
    m.pipe('bronze', [(0, .24, .36), (0, .24, 1.15)], .163)
    at = (.302, -.252, .923)
    angles = (59, -48, -1)
    p = lambda x, y, z: shift(at, turn((x, y, z), *angles))
    m.profile('enamel', [(-.023, .646), (.09, .701), (.172, .594), (.265, .522),
                         (.403, .477), (.609, .432), (.73, .379), (.796, .236), (.81, .081)],
              at=at, angles=angles, closed=False)
    m.band('shadow', .49, .35, .04, at=at, angles=angles)
    for z, radius, mat, height in [(.176, .598, 'bronze', .045), (.628, .451, 'brass', .052),
                                   (.766, .241, 'brass', .123)]:
        m.band(mat, z, radius, height, at=at, angles=angles)
    # Recess the lip by turning a second profile down the inside of the skirt.
    for material, rings in [
            ('bronze', [(.512, .342), (.134, .526), (-.037, .614)]),
            ('rim', [(-.037, .614), (-.064, .629), (-.064, .71), (-.045, .717), (-.01, .717)]),
            ('brass', [(-.012, .717), (.009, .735), (.05, .735), (.083, .708), (.105, .675)])]:
        m.stack(material, [[p(x*r, y*r, z) for x, y in polygon()] for z, r in rings], smooth=True, closed=False)
    m.pipe('bronze', [p(0, 0, .694), p(0, 0, -.301)], .044)
    m.ball('brass', p(.018, 0, -.337), .132)
    arc = [p(.217*cos(i*pi/18), 0, .889+.326*sin(i*pi/18)) for i in range(19)]
    m.pipe('brass', [p(.217, 0, .757)] + arc + [p(-.217, 0, .757)], .058)


def models():
    for shape, color, make in zip(SHAPES, COLORS, (dome, parasol, marker, horseshoe, tower, bell), strict=True):
        m = Model(shape, color)
        pedestal(m)
        make(m)
        yield m


def metadata():
    return dict(w=W, h=H, footX=round(FOOT[0], 1), footY=round(FOOT[1], 1),
                unitPx=round(U, 2), shapes=SHAPES)


def dimensions(m):
    vertices = [p for _, points, _, _ in m.parts for p in points]
    x = [FOOT[0]+p[0]*U for p in vertices]
    y = [FOOT[1]-(p[1]*cos(TILT)+p[2]*sin(TILT))*U for p in vertices]
    extent = max(sqrt(x*x+y*y) for _, points, _, _ in m.parts[4:] for x, y, z in points)
    if min(p[2] for p in vertices) != 0 or extent > 1:
        raise ValueError(f'{m.shape}: invalid footing or overhang {extent:.5f}')
    if min(x) < 3 or min(y) < 3 or max(x) > W-3 or max(y) > H-3 or (max(y)-min(y)+2)*20/U > 42:
        raise ValueError(f'{m.shape}: projected geometry outside budget')
    return dict(parts=len(m.parts), vertices=len(vertices), overhang=round(extent, 5),
                bounds=[round(a, 3) for a in (min(x), min(y), max(x), max(y))])


def linear(hex_value):
    rgb = [int(hex_value[i:i+2], 16)/255 for i in (1, 3, 5)]
    return tuple(t/12.92 if t < .04045 else ((t+.055)/1.055)**2.4 for t in rgb)


def scene_setup(bpy, samples, check):
    from bpy_extras.object_utils import world_to_camera_view
    from mathutils import Vector, Matrix

    if not bpy.app.background:
        raise RuntimeError('Run in a clean background Blender process only')
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    render = scene.render
    render.engine = 'CYCLES'
    render.resolution_x, render.resolution_y, render.resolution_percentage = W, H, 100
    render.image_settings.file_format = 'PNG'
    render.image_settings.color_mode = 'RGBA'
    render.image_settings.color_depth = '8'
    render.film_transparent = True
    scene.view_settings.view_transform = 'Standard'
    scene.cycles.samples = samples
    scene.cycles.seed = 133
    scene.cycles.max_bounces = 4
    scene.cycles.use_denoising = True
    if not check:
        prefs = bpy.context.preferences.addons['cycles'].preferences
        for backend in ('OPTIX', 'CUDA', 'HIP', 'METAL'):
            try:
                prefs.compute_device_type = backend
                prefs.refresh_devices()
            except (RuntimeError, TypeError):
                continue
            if any(d.type == backend for d in prefs.devices):
                for device in prefs.devices:
                    device.use = device.type == backend
                scene.cycles.device = 'GPU'
                print('Cycles', backend)
                break

    def link(name, data):
        obj = bpy.data.objects.new(name, data)
        scene.collection.objects.link(obj)
        return obj

    cam = link('East', bpy.data.cameras.new('Orthographic board camera'))
    cam.data.type = 'ORTHO'
    cam.data.ortho_scale = SCALE
    fwd = Vector((sin(TILT), 0, -cos(TILT)))
    up = Vector((cos(TILT), 0, sin(TILT)))
    rotation = Matrix((fwd.cross(up), up, -fwd)).transposed()
    cam.matrix_world = Matrix.Translation(Vector((0, 0, AIM))-fwd*20) @ rotation.to_4x4()
    scene.camera = cam
    bpy.context.view_layer.update()
    p = world_to_camera_view(scene, cam, Vector((0, 0, 0)))
    if abs(p.x*W-FOOT[0]) > .01 or abs((1-p.y)*H-FOOT[1]) > .01:
        raise RuntimeError('Sprite origin differs from the board foot')

    def lamp(name, kind, direction, power, colour, size):
        light = link(name, bpy.data.lights.new(name, kind))
        light.location = Vector(direction)
        light.rotation_euler = light.location.to_track_quat('Z', 'Y').to_euler()
        light.data.color = colour
        light.data.energy = power
        if kind == 'SUN':
            light.data.angle = radians(size)
        else:
            light.data.size = size

    lamp('Afternoon', 'SUN', (cos(SUN_EL)*cos(SUN_AZ), cos(SUN_EL)*sin(SUN_AZ), sin(SUN_EL)),
         2.8, (1, .963, .90), 7)
    # Broad reflections draw soft edges on brass. Keep the board-facing WSW key dominant.
    lamp('Window', 'AREA', (1, 3.5, 4), 54, (.75, .87, 1), 3.8)
    lamp('Bounce', 'AREA', (-3.7, 1, 1.1), 14, (1, .855, .644), 2.9)
    world = bpy.data.worlds.new('Daylight')
    world.use_nodes = True
    scene.world = world
    bg = world.node_tree.nodes.get('Background')
    bg.inputs['Color'].default_value = (.69, .77, .9, 1)
    bg.inputs['Strength'].default_value = .50
    return scene


def object_for_model(bpy, scene, m):
    """Batch into one Blender mesh, preserving the bevel and flat-cap normals."""
    vertices, faces, surface = [], [], []
    for mat, points, indices, smooth_count in m.parts:
        start = len(vertices)
        vertices.extend((y, -x, z) for x, y, z in points)
        for i, face in enumerate(indices):
            faces.append(tuple(start+j for j in face))
            surface.append((mat, i < smooth_count))
    mesh = bpy.data.meshes.new(m.shape)
    mesh.from_pydata(vertices, [], faces)
    if mesh.validate() or len(mesh.polygons) != len(faces):
        raise ValueError(f'Invalid mesh {m.shape}')
    slots = {}
    for key, colour in m.palette.items():
        mat = bpy.data.materials.new(m.shape+'-'+key)
        mat.use_nodes = True
        bsdf = mat.node_tree.nodes.get('Principled BSDF')
        metal = key in ('brass', 'bronze')
        bsdf.inputs['Base Color'].default_value = (*linear(colour), 1)
        bsdf.inputs['Metallic'].default_value = .87 if metal else 0
        bsdf.inputs['Roughness'].default_value = .31 if metal else .42
        bsdf.inputs['Coat Weight'].default_value = .15 if not metal else .05
        bsdf.inputs['Coat Roughness'].default_value = .23
        slots[key] = len(mesh.materials)
        mesh.materials.append(mat)
    for poly, (key, smooth) in zip(mesh.polygons, surface, strict=True):
        poly.material_index = slots[key]
        poly.use_smooth = smooth
    mesh.update()
    obj = bpy.data.objects.new(m.shape, mesh)
    scene.collection.objects.link(obj)
    return obj


def contour_png(bpy, filename):
    """Composite one texel of umber behind the silhouette, preserving straight alpha."""
    import numpy as np
    image = bpy.data.images.load(str(filename), check_existing=False)
    try:
        # Work in file space, avoiding a second view transform.
        image.colorspace_settings.name = 'Non-Color'
        image.alpha_mode = 'STRAIGHT'
        rgba = np.empty(W*H*4, dtype=np.float32)
        image.pixels.foreach_get(rgba)
        rgba = rgba.reshape((H, W, 4))
        alpha = rgba[:, :, 3].copy()
        edge = np.maximum.reduce([np.roll(alpha, (dy, dx), axis=(0, 1))
                                  for dy, dx in ((0, 0), (1, 0), (-1, 0), (0, 1), (0, -1))])
        ink = np.array([58, 42, 26], dtype=np.float32)/255
        rgb = rgba[:, :, :3]
        rgb[:] = (rgb*alpha[:, :, None]+ink*(edge-alpha)[:, :, None])/np.maximum(edge[:, :, None], 1e-8)
        rgba[:, :, 3] = edge
        image.pixels.foreach_set(rgba.ravel())
        image.update()
        image.save()
    finally:
        bpy.data.images.remove(image)


def main():
    if '--meshes' in sys.argv:
        print(json.dumps([vars(m) for m in models()]))
        return
    parser = argparse.ArgumentParser()
    parser.add_argument('--out', type=Path)
    parser.add_argument('--check', action='store_true')
    parser.add_argument('--samples', type=int, default=48)
    args = parser.parse_args(sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else [])
    checkout = HERE.parent.parent
    board = checkout/'data'/'board-geo.json'
    if board.is_file() and abs(json.loads(board.read_text(encoding='utf-8'))['tilt']-degrees(TILT)) > .001:
        raise ValueError('Board tilt changed. Update the sprite camera first.')
    if not args.out and not board.is_file():
        parser.error('Outside the checkout, specify --out DIR')
    out = args.out or checkout/'art-src'/'tokens'
    out.mkdir(parents=True, exist_ok=True)

    import bpy
    scene = scene_setup(bpy, args.samples, args.check)
    for m in models():
        print('Footprint', m.shape, dimensions(m), flush=True)
        obj = object_for_model(bpy, scene, m)
        if not args.check:
            filename = out/f'token-{m.shape}.png'
            scene.render.filepath = str(filename)
            bpy.ops.render.render(write_still=True)
            contour_png(bpy, filename)
        mesh = obj.data
        bpy.data.objects.remove(obj, do_unlink=True)
        bpy.data.meshes.remove(mesh)
    if not args.check:
        (out/'tokens.json').write_text(json.dumps(metadata()), encoding='utf-8')


if __name__ == '__main__':
    main()
