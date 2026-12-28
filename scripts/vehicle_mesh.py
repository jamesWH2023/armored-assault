"""Blender mesh helpers for low-poly game vehicles (+Y forward)."""
import bpy
from math import sin, cos, pi, tau
from mathutils import Euler, Vector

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


def running_gear(centres):
    for y in centres:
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
