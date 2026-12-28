"""Build the original M142 game asset. Run from repo root:
blender -b --factory-startup --python-exit-code 1 -P scripts/build_himars.py
Blender +Y is vehicle forward (-Z in Three.js). All sizes are stylized.
"""
import bpy
from math import sin, cos, pi, tau
from mathutils import Euler, Vector
from pathlib import Path

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
finish = bpy.data.materials.new('Field paint')
finish.use_nodes = True
shader = finish.node_tree.nodes.get('Principled BSDF')
shader.inputs['Metallic'].default_value = 0.12
shader.inputs['Roughness'].default_value = 0.72
vertex_color = finish.node_tree.nodes.new('ShaderNodeVertexColor')
vertex_color.layer_name = 'Paint'
finish.node_tree.links.new(vertex_color.outputs['Color'], shader.inputs['Base Color'])


def pivot(name, parent=None, pos=(0, 0, 0)):
    o = bpy.data.objects.new(name, None)
    scene.collection.objects.link(o)
    o.parent, o.location = parent, pos
    return o


# Bake detail into one vertex-painted mesh per moving part.
paint, edge, dark, rubber, steel, glass, sand, amber, red, black = (
    '66704c', '90916a', '394334', '24272a', '505855', '284956',
    'e8dbab', 'fc982f', 'ba4027', '111719')
verts, faces, colors = [], [], []


def solid(points, polys, color, pos, rot):
    base = len(verts)
    transform = Euler(rot).to_matrix()
    verts.extend(Vector(pos) + transform @ Vector(p) for p in points)
    faces.extend(tuple(base + j for j in poly) for poly in polys)
    colors.extend([color] * len(points))


def prism(x, y, z, width, profile, c, rot=(0, 0, 0)):
    # Counterclockwise YZ profile, extruded along X.
    n = len(profile)
    points = [(s*width/2, a, b) for s in (-1, 1) for a, b in profile]
    polys = [tuple(reversed(range(n))), tuple(range(n, 2*n))]
    for i in range(n):
        j = (i+1) % n
        polys.append((i, j, n+j, n+i))
    solid(points, polys, c, (x, y, z), rot)


def box(x, y, z, w, d, h, c=paint, rot=(0, 0, 0)):
    a, b = d/2, h/2
    prism(x, y, z, w, [(-a,-b), (a,-b), (a,b), (-a,b)], c, rot)


def axle(x, y, z, r, depth, c, axis='x', n=16):
    rot = {'x': (0,0,0), 'y': (0,0,pi/2), 'z': (0,-pi/2,0)}[axis]
    prism(x,y,z,depth,[(r*cos(i*tau/n), r*sin(i*tau/n)) for i in range(n)],c,rot)


def bake(name, parent=None, bevel=0):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    mesh.materials.append(finish)
    attr = mesh.color_attributes.new(name='Paint', type='BYTE_COLOR', domain='POINT')
    for v, color in zip(attr.data, colors):
        v.color_srgb = (*(b/255 for b in bytes.fromhex(color)), 1)
    obj = bpy.data.objects.new(name, mesh)
    scene.collection.objects.link(obj)
    obj.parent = parent
    if bevel:
        mod = obj.modifiers.new('Edge highlights', 'BEVEL')
        mod.width, mod.segments = bevel, 1
        mod.use_clamp_overlap = False
        mod.angle_limit = 0.7
    verts.clear()
    faces.clear()
    colors.clear()
    return obj


# Ladder frame, steps, storage boxes and tandem rear bogie.
box(0,0,.9,1.55,7.38,.46,dark)
box(0,-1.1,1.32,2.46,5.7,.18,paint)
for y in (2.42,-1.61,-3.05):
    axle(0,y,.55,.17,2.2,steel)
    for s in (-1,1):
        x = s*1.09
        axle(x,y,.55,.64,.48,rubber,n=24)
        for i in range(20):
            a = tau*i/20
            box(x,y+.644*cos(a),.55+.644*sin(a),.5,.068,.135,'303333',(a,0,0))
        for r, offset, c in [(.43,.24,black),(.365,.26,paint),(.265,.28,dark),(.138,.31,steel)]:
            axle(x+s*offset,y,.55,r,.055,c)
        for i in range(8):
            a = tau*i/8
            axle(x+s*.315,y+.203*cos(a),.55+.203*sin(a),.027,.048,edge,n=6)
bake('RunningGear')
for s in (-1,1):
    for y in (2.42,-1.61,-3.05):
        box(s*1.09,y,1.29,.6,1.4,.09,dark)
    box(s*1.06,-3.8,.85,.55,.09,.83,rubber)
    box(s*1.04,.06,.85,.54,1.63,.71,paint)
    for y in (-.55,.06,.67):
        box(s*1.32,y,.85,.05,.085,.7,dark)
    for h in (.61,.89,1.17):
        box(s*1.13,1.32,h,.5,.66,.07,steel)
    box(s*.92,-3.99,1.12,.48,.08,.19,black)
    box(s*.95,-4.04,1.12,.26,.04,.12,red)
    box(s*.75,-4.04,1.12,.11,.04,.12,amber)
# Armored cab with sloped split windscreen, shallow lower glacis and recessed doors.
cab = [(-.94,1.36),(.69,1.36),(1.04,1.75),(1.04,2.33),
       (.55,3.13),(-.84,3.13),(-1.02,2.89),(-1.02,1.78)]
prism(0,2.86,0,2.51,cab,paint)
box(0,2.7,3.15,2.56,1.53,.075,edge)
axle(.54,2.68,3.21,.48,.08,dark,'z')
axle(.54,2.68,3.26,.404,.055,paint,'z')
box(.54,2.68,3.31,.32,.07,.06,steel)
box(0,3.59,1.34,2.22,.54,.32,dark)
box(0,3.92,1.12,2.75,.39,.32,paint)
box(0,3.94,1.98,1.02,.06,.37,black)
for i in range(4):
    box(0,3.985,1.84+i*.09,.98,.045,.035,steel)
for s in (-1,1):
    box(.56*s,3.66,2.755,.93,.066,.54,black,(.55,0,0))
    box(.56*s,3.695,2.775,.796,.056,.405,glass,(.55,0,0))
    box(.56*s,3.71,2.84,.775,.028,.036,'769399',(.55,0,0))
    box(s*.79,3.48,3.13,.32,.09,.085,amber)
    for y in (2.12,3.29):
        box(s*1.267,y,2.34,.04,.044,1.39,dark)
    box(s*1.28,2.72,2.72,.062,.85,.52,black)
    box(s*1.318,2.72,2.72,.035,.69,.386,glass)
    box(s*1.29,2.31,2.21,.073,.23,.06,steel)
    box(s*1.34,3.26,2.46,.34,.054,.06,steel)
    box(s*1.52,3.26,2.66,.14,.14,.43,dark)
    box(s*1.52,3.18,2.66,.11,.03,.32,glass)
    box(s*.99,4.121,1.14,.57,.075,.297,black)
    axle(s*.89,4.17,1.14,.112,.05,sand,'y')
    axle(s*1.14,4.17,1.14,.083,.05,amber,'y')
    for x in (.23,.78,1.14):
        axle(s*x,3.918,2.23,.049,.055,dark,'y',8)
    box(s*.55,4.13,1.1,.19,.14,.2,dark)
    box(s*.98,1.61,1.89,.45,.37,.93,dark)
    for j in range(6):
        box(s*1.214,1.61,1.6+.11*j,.05,.34,.042,steel)
axle(-.83,1.59,2.69,.105,1.21,steel,'z')
axle(-.83,1.59,3.29,.136,.14,black,'z')
axle(0,-1.46,1.48,1.08,.18,steel,'z',24)
bake('Carrier',bevel=.012)

turret = pivot('TurretPivot',pos=(0,-1.46,1.58))
axle(0,0,.09,.965,.18,dark,'z',24)
box(0,-.23,.24,2.05,3.62,.18)
for s in (-1,1):
    prism(s*.985,-1.59,0,.23,[(-.65,.21),(.76,.21),(-.13,.76),(-.58,.76)],edge)
    axle(s*1.13,-1.94,.57,.19,.1,steel)
bake('Turntable',turret,.012)
gun = pivot('GunPivot',turret,(0,-1.94,.57))
pivot('LiftAnchor',gun,(0,2.55,-.22))
box(0,1.39,.41,2.19,4.34,1.28,dark)
for s in (-1,1):
    box(s*1.116,1.4,.43,.105,4.24,1.2,paint)
    for j in range(3):
        y = .02+j*1.38
        box(s*1.18,y,.43,.045,1.24,1.04,'727858')
        box(s*1.216,y,.82,.046,.23,.065,steel)
    for h in (-.16,1.04):
        box(s*1.134,1.4,h,.17,4.39,.1,edge)
    box(s*1.222,2.75,.37,.035,.14,.58,sand,(.45,0,0))
    box(s*1.222,2.42,.37,.035,.14,.58,sand,(.45,0,0))
    box(s*.96,1.4,1.105,.11,4.43,.14,paint)
for j in range(6):
    box(0,-.4+j*.71,1.065,1.86,.645,.055,paint)
box(0,1.4,1.16,.49,4.57,.17,dark)
box(0,1.4,1.26,.32,4.52,.057,edge)
for y in (-.55,3.34):
    box(0,y,1.31,.63,.21,.09,steel)
for s in (-1,1):
    y = 1.39+s*2.19
    box(0,y,.43,2.22,.086,1.28,black)
    for i in range(6):
        x,h = (i%3-1)*.7,.13+.595*(i//3)
        axle(x,y+s*.052,h,.293,.11,edge,'y')
        axle(x,y+s*.113,h,.25,.043,steel,'y')
        axle(x,y+s*.139,h,.204,.023,black if s==1 else dark,'y')
        if s == 1:
            pivot(f'MuzzleTip{i}',gun,(x,y+.51,h))
bake('RocketPod',gun,.009).location.y = .35
# Hydraulic lift: unit-length pair scaled between the rotating mount and pod.
for s in (-1,1):
    axle(s*.81,.28,0,.094,.56,dark,'y',10)
    axle(s*.81,.56,0,.107,.09,edge,'y',10)
    axle(s*.81,.8,0,.058,.4,'b9b9ae','y',10)
bake('Lift',turret).location = (0,-1.27,.32)
out = Path(__file__).resolve().parents[1]/'public/assets/vehicles/himars.glb'
bpy.ops.export_scene.gltf(filepath=str(out), export_format='GLB', export_apply=True,
                          export_draco_mesh_compression_enable=True, export_vertex_color='MATERIAL')
