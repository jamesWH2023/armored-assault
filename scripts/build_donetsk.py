"""Blender background script. Fictional street plan in game metres, not geodata."""
from pathlib import Path
from math import cos, sin, pi
import json
import random
import bpy

out = Path(__file__).resolve().parents[1] / 'public/assets'
rng = random.Random(914)
bpy.ops.wm.read_factory_settings(use_empty=True)
verts, faces, slots, materials = [], [], [], {}
def face(name, color, y, points):
    if name not in materials:
        mat = bpy.data.materials.new(name)
        mat.diffuse_color = [((n / 255 + .055) / 1.055)**2.4 for n in bytes.fromhex(color)] + [1]
        mat.use_nodes = True
        shader = mat.node_tree.nodes.get('Principled BSDF')
        shader.inputs['Base Color'].default_value = mat.diffuse_color
        shader.inputs['Roughness'].default_value = .33 if name=='RiverWater' else .92
        materials[name] = mat
    slots.append(list(materials).index(name))
    faces.append(tuple(range(len(verts), len(verts)+len(points))))
    verts.extend((x,-z,y) for x,z in points)

def rect(name, color, y, x,z,w,d):
    a,b=w/2,d/2
    face(name,color,y,[(x-a,z+b),(x+a,z+b),(x+a,z-b),(x-a,z-b)])

def polar(r,i):
    return -30+r*cos(-i*pi/36), r*sin(-i*pi/36)

buildings=[]
def block(name,x,z,w,d,n,style):
    buildings.append(dict(id=name,kind='retail' if style in ('works','house') else 'residential',
        style=style,cx=x,cz=z,hw=w/2,hd=d/2,angle=0,floors=n,h=n*(4.4 if style in ('opera','works') else 3.35)))
    rect('Paving','bcb4a5',.041,x,z,w+6,d+6)

# Central theatre square, the hotel, department stores and a garden district.
block('opera',-30,-68,58,27,5,'opera')
block('palace',35,-34,40,21,6,'hotel')
block('arcade',-96,-32,27,26,4,'classic')
block('gallery',-96,34,28,30,5,'classic')
block('post',36,35,38,22,4,'classic')
for i,(x,z,w,d) in enumerate([(-84,-89,44,18),(29,-91,50,20),(-76,84,55,16),(17,85,48,17),
        (-72,148,48,18),(23,145,52,19),(-81,205,56,18),(23,205,47,18)]):
    block('boulevard_'+str(i),x,z,w,d,4+i%3,'classic' if i<4 else 'flat')
for i,z in enumerate([-195,-151,-80,-34,42,87,144,203]):
    block('apt_'+str(i),-174,z,50 if i%2 else 57,17,5+(i%3)*2,'flat')
for i,x in enumerate([-90,-32,27]):
    block('apt_n'+str(i),x,-185,39,16,8-i,'flat')
    block('market_'+str(i),x,-150,38,15,3,'classic')
for i,z in enumerate([-183,-74,-29,52,157,206]):
    block('quay_'+str(i),94,z,14,34,3+i%3,'classic')
for i,z in enumerate([-182,-70,58,172]):
    for x in [184,252]:
        block('depot_'+str(x)+'_'+str(i),x,z,38,29,2,'works')
for i,z in enumerate([-170,-80,-32,42,84,152,198]):
    block('cottage_'+str(i),-252,z,15,12,2,'house')

rect('Meadow','899e69',-.045,0,0,1100,1100)
rect('SandBank','ac9e7c',-.02,134,0,40,1080)
rect('RiverWater','427e8d',.012,134,0,34,1080)
for x in [115,153]:
    rect('Quay','b7b5aa',.02,x,0,4,530)
xs=[-222,-126,-30,68,219]
zs=[-224,-119,0,118,230]
lanes=[]
for x in xs:
    lo=49 if x==-30 else -264
    hi=264
    lanes.append([[x,lo],[x,hi]])
    w=28 if x==-30 else 17
    rect('Paving','bcb4a5',.025,x,(lo+hi)/2,w+7,hi-lo)
    rect('Asphalt','62656a',.06,x,(lo+hi)/2,w,hi-lo)
    for z in range(lo,hi,8):
        if min(abs(z-t) for t in zs)<17: continue
        for off in ([-6,6] if x==-30 else [0]):
            rect('RoadPaint','e3ddbd',.098,x+off,z,.23,3.9)
    if x==-30:
        for k in [-.26,.26]: rect('Ochre','dfb96c',.088,x+k,147,.18,158)
for z in zs:
    for lo,hi in ([(-294,291)] if z in [-119,0] else [(-294,112),(158,291)]):
        lanes.append([[lo,z],[hi,z]])
        rect('Paving','bcb4a5',.03,(lo+hi)/2,z,hi-lo,24)
        rect('Asphalt','62656a',.073,(lo+hi)/2,z,hi-lo,18)
        for x in range(lo+5,hi-2,8):
            if min(abs(t-x) for t in xs)>17:
                rect('RoadPaint','e3ddbd',.096,x,z,4,.23)
    for x in xs:
        if x==-30 and z<=0: continue
        for j in range(-6,7): rect('RoadPaint','e3ddbd',.101,x+j,z+12,.53,3.3)
for z in [0,-119]:
    for edge in [-9,9]:
        rect('Kerb','e8dfca',.127,134,z+edge,44,.88)
        for x in range(113,156,4): rect('Stripe','46454a',.148,x,z+edge,2,.81)
# Broad limestone paving, radial inlays and a brass compass rose.
rect('Square','c7baa3',.12,-30,0,96,108)
for i in range(72):
    for j,(a,b) in enumerate([(10,11),(26,26.75),(34,36),(36.4,36.7)]):
        face('Inlay','80796e',.132,[polar(a,i),polar(b,i),polar(b,i+1),polar(a,i+1)])
    if i%6==0:
        for k,side in enumerate([-1,1]):
            f=[polar(0,0),polar(23 if i%18==0 else 15,i),polar(5,i+3*side)]
            face('Rose'+str(k),['a87e50','ede0bb'][k],.144, f if side==1 else f[::-1])
    if i%3==0:
        face('Border','9b8f79',.134,[polar(27,i),polar(34,i),polar(34,i+.16),polar(27,i+.16)])

trees=[]; gardens=[]; hedges=[]; props=[]
def prop(kind,name,x,z,angle=0):
    props.append(dict(kind=kind,name=name,id='dn_'+str(len(props)),x=x,z=z,angle=angle))
def open_ground(x,z):
    return not any(abs(x-b['cx'])<b['hw']+2.6 and abs(z-b['cz'])<b['hd']+2.6 for b in buildings)
for x in [-236,-208,-140,-112,54,82,109,160,206,232,-49,-11]:
    for z in range(-231,241,12):
        if x in (-49,-11) and z<63: continue
        if min(abs(z-t) for t in zs)<15 or not open_ground(x,z): continue
        trees.append([x,z,round(rng.uniform(.74,1.1),2),round(rng.uniform(0,6.28),2)])
for _ in range(800):
    x,z=rng.randrange(-284,286),rng.randrange(-245,246)
    if (109<x<165 or (abs(x+30)<54 and abs(z)<76) or min(abs(x-t) for t in xs)<16 or
        min(abs(z-t) for t in zs)<16 or not open_ground(x,z)): continue
    gardens.append([x,z,.86,round(rng.random()*6,2)])
for x in [-73,13]:
    for z in [-43,-22,22,43]:
        rect('Garden','718658',.158,x,z,7,13)
        for k in [-4,4]: gardens.append([x,z+k,1,1])
        for k in range(-5,7,2): hedges.append([x,z+k,1.3,1.2])
    for z in [-48,-14,14,48]: prop('lamp','剧院广场路灯',x+(-4 if x>0 else 4),z)
for x in [-45,-15]:
    for z in [60,100,137,173,210]: prop('lamp','林荫大道路灯',x,z)
for x,z in [(108,5),(165,-124),(-133,27),(60,-93),(-218,61),(28,112)]:
    prop('barricade','街道路障',x,z)
for x,z in [(-88,58),(16,60),(-151,-14),(49,-16)]: prop('retail','街角报亭',x,z)
for x,z in [(190,91),(234,-32),(181,-153),(-182,60)]: prop('brickwall','厂区围墙',x,z)
prop('gate','厂区大门',219,34)
bounds=dict(minX=-290,maxX=290,minZ=-256,maxZ=256)
spawns=[[-126,0],[-222,-119],[-30,-119],[68,-119],[219,0],[68,230],[-222,118],[219,118],[68,-224]]
world=dict(id='donetsk',name='Donetsk',terrainProfile='donetsk',foliageTheme='kyiv',
    sky=dict(bg='#a7bfd1',fog='#b9c9d2',fogDensity=.00152,top='#406c89',horizon='#e2d9c7',
             sunColor='#ffe7c6',sunIntensity=2.1,hemiSky='#deeafd',hemiGround='#777267'),
    bounds=bounds,minimapBounds=bounds,
    riverBarrier=dict(type='verticalBand',xMin=117,xMax=151,bridges=[dict(zMin=z-9,zMax=z+9) for z in [0,-119]]),
    startFormation=[['mbt',-30,65,0],['ifv',-40,76,0],['afv6x6',-20,76,0],['afv8x8',-35,88,0],['spm',-24,88,0]],
    cameraStart=dict(x=-30,z=63,yaw=.11,zoom=129),reinforceSpawn=[-30,142,0],
    waypoints=spawns+[[-30,0],[-30,118],[68,0],[68,118],[-126,118],[219,-119]],
    enemySpawns=spawns,freeSpawns=[['ifv',-48,-24,3.14],['afv6x6',-12,-13,3.14],['afv8x8',-103,0,-1.57]],
    roads=dict(main=[[-30,50],[-30,256]],east=[[-290,0],[290,0]],lanes=lanes,river=[[134,-256],[134,256]],plaza=[[-78,-54,96,108]]),
    treesAvenue=trees,treesGarden=gardens,hedges=hedges,obbs=buildings,destructiblesSpec=props)
(out/'world_donetsk.json').write_text(json.dumps(world,ensure_ascii=False,separators=(',',':'))+'\n')
mesh=bpy.data.meshes.new('Donetsk_Landscape')
mesh.from_pydata(verts,[],faces)
for m in materials.values(): mesh.materials.append(m)
for f,i in zip(mesh.polygons,slots): f.material_index=i
mesh.update()
obj=bpy.data.objects.new(mesh.name,mesh)
bpy.context.collection.objects.link(obj)
bpy.ops.export_scene.gltf(filepath=str(out/'map_donetsk.glb'),export_format='GLB',export_draco_mesh_compression_enable=True,
    export_draco_position_quantization=19,export_draco_mesh_compression_level=6)
print(len(buildings),'blocks',len(trees)+len(gardens),'trees')
