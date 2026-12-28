"""Original game interpretation of the truck shown at Airshow China 2024.
Visual reference: https://www.ithome.com/0/810/819.htm
blender -b --factory-startup --python-exit-code 1 -P scripts/build_swarm.py
"""
import sys
from math import pi
from pathlib import Path
import bpy

sys.path.insert(0, str(Path(__file__).resolve().parent))
from vehicle_mesh import (pivot, prism, box, axle, bake, running_gear,
                          dark, rubber, steel, sand, amber, red, black)

out = Path(__file__).resolve().parents[1]/'public/assets/vehicles'
green, moss, khaki, pine = '556b47', '819063', 'baa678', '314d40'
window, trim, cyan = '274552', '899879', '69e3d6'


def export(name):
    bpy.ops.export_scene.gltf(filepath=str(out/(name+'.glb')), export_format='GLB',
                              export_apply=True, export_draco_mesh_compression_enable=True,
                              export_vertex_color='MATERIAL')


# Flat-front cab, dark visor, split windscreen, integrated steps and grille.
running_gear((2.88,-1.89,-3.34))
box(0,0,.88,1.49,8.35,.48,dark)
box(0,-1.13,1.36,2.56,6.27,.19,pine)
cab = [(-1.02,1.32),(.94,1.32),(1.13,1.6),(1.13,2.28),
       (.92,3.31),(.76,3.44),(-.96,3.44),(-1.02,3.28)]
prism(0,3.01,0,2.58,cab,green)
box(0,3,3.46,2.65,1.98,.09,moss)
box(0,3.99,3.4,2.66,.29,.09,pine)
box(0,4.055,2.815,2.48,.076,1.04,black,(.2,0,0))
box(0,4.15,1.87,1.75,.09,.74,black)
for j in range(5):
    box(0,4.215,1.57+j*.15,1.72,.065,.055,steel)
box(0,4.25,1.94,.32,.06,.12,sand)
box(0,4.08,1.04,2.8,.38,.43,dark)
box(0,4.26,1.06,.72,.064,.19,black)
for s in (-1,1):
    box(s*.61,4.101,2.815,1.13,.052,.92,window,(.2,0,0))
    box(s*.61,4.053,3.14,1.115,.035,.135,'4b6971',(.2,0,0))
    box(s*.54,4.215,2.48,.81,.04,.033,black,(0,.15,0))
    box(s*.94,4.278,1.08,.52,.06,.268,black)
    box(s*.90,4.32,1.09,.31,.034,.171,sand)
    box(s*1.13,4.32,1.09,.106,.034,.171,amber)
    box(s*1.01,3.88,3.496,.31,.103,.08,amber)
    box(s*1.3,2.99,2.806,.055,1.53,1.014,black)
    box(s*1.34,2.99,2.806,.038,1.395,.908,window)
    box(s*1.37,2.67,2.82,.035,.06,.94,dark)
    box(s*1.31,2.18,2.24,.055,.048,1.86,dark)
    box(s*1.33,2.42,2.14,.064,.238,.054,black)
    for h in (2.58,3.24):
        box(s*1.466,3.60,h,.41,.06,.053,steel)
    box(s*1.653,3.595,2.918,.17,.16,.793,dark)
    box(s*1.653,3.507,2.918,.136,.03,.694,window)
    for y in (2.88,-1.89,-3.34):
        box(s*1.09,y,1.293,.62,1.43,.097,rubber)
    for z in (.69,.95,1.19):
        box(s*1.1,3.887,z,.56,.61,.064,steel)
    box(s*1.066,-.22,.88,.59,1.58,.65,green)
    for y in (-.77,.33):
        box(s*1.38,y,.88,.048,.102,.66,steel)
    box(s*1.1,-4.12,.87,.55,.08,.96,rubber)
    box(s*.98,-4.253,1.13,.41,.08,.16,red)
    box(s*1.215,-4.255,1.13,.108,.08,.16,amber)
    # Stepped blocks on doors and equipment locker.
    for y,z,w,h,c in [(3.66,1.84,.71,.24,khaki),(3.35,1.63,.47,.21,khaki),
                       (2.84,1.54,.56,.3,moss),(2.54,1.76,.41,.15,pine),
                       (2.72,1.93,.63,.2,pine),(3.65,2.14,.48,.19,moss)]:
        box(s*1.302,y,z,.03,w,h,c)
box(0,-4.165,1.01,2.55,.125,.43,steel)
box(0,1.216,2.245,2.45,1.276,1.585,green)
box(0,1.216,3.067,2.55,1.35,.105,pine)
box(0,1.04,3.17,1.31,.66,.131,moss)
for s in (-1,1):
    box(s*1.241,1.204,2.244,.06,1.14,1.39,dark)
    for j in range(10):
        box(s*1.29,1.204,1.654+.13*j,.061,1.024,.054,steel)
    axle(s*.934,.76,3.31,.076,.43,steel,'z')
    axle(s*.934,.76,3.91,.022,.93,black,'z',8)
# Spare wheel and folding supports.
for r,x,c in ((.616,1.342,rubber),(.437,1.526,black),(.341,1.55,moss),(.174,1.568,steel)):
    axle(x,1.222,2.252,r,.31 if r>.5 else .066,c,n=24)
for s in (-1,1):
    for y in (.79,-3.935):
        axle(s*1.36,y,.943,.091,1.041,steel,'z')
        axle(s*1.36,y,.446,.215,.084,dark,'z')
axle(0,-1.92,1.569,1.02,.231,dark,'z',24)
bake('CabAndDeck',bevel=.012)

base = pivot('TurretPivot',pos=(0,-1.92,1.7))
box(0,0,.13,2.53,4.32,.23,green)
for s in (-1,1):
    prism(s*1.15,-1.71,0,.21,[(-.43,.24),(.76,.24),(.22,.68),(-.33,.68)],pine)
    axle(s*1.28,-1.71,.5,.18,.112,trim)
bake('Saddle',base,.012)
pod = pivot('GunPivot',base,(0,-1.71,.5))
pivot('LiftAnchor',pod,(0,2.8,-.2))
for s in (-1,1):
    axle(s*.85,.255,0,.095,.51,pine,'y')
    axle(s*.85,.733,0,.065,.534,'bec7b6','y')
bake('Lift',base).location=(0,-1.16,.289)
box(0,1.62,.699,2.55,4.014,1.862,green)
for s in (-1,1):
    for h in (-.233,1.628):
        box(1.276*s,1.62,h,.107,4.109,.096,pine)
    for j in range(4):
        box(s*1.294,-.16+j*1.18,.716,.056,.071,1.848,trim)
    for y,z,d,h,c in [(.479,.78,.68,.47,pine),(.172,.476,.53,.248,pine),
                       (.862,1.12,.61,.22,khaki),(.387,1.336,1.15,.27,khaki),
                       (1.24,.303,.751,.477,moss),(1.75,.518,.333,.38,moss),
                       (2.02,.77,.604,.373,pine),(2.18,1.042,.333,.184,pine),
                       (2.949,1.352,1.16,.446,moss),(3.165,1.049,.62,.183,moss),
                       (3.27,.329,.615,.534,khaki),(2.846,.188,.39,.21,khaki)]:
        box(s*1.282,y,z,.025,d,h,c)
    for j in range(3):
        box(s*1.326,1.398+j*.19,1.31,.035,.092,.32,sand,(.35,0,0))
    box(s*.996,1.62,1.66,.122,4,.08,trim)
    box(s*.86,3.265,1.71,.339,.17,.067,cyan)
for j in range(5):
    box(0,.053+j*.774,1.659,1.787,.687,.068,moss if j%2 else green)
    box(0,.053+j*.774,1.706,.383,.086,.035,dark)
# Gridded square canister faces, grouped into eight launch-animation sockets.
for s in (-1,1):
    y = 1.62 + s*2.043
    box(0,y,.7,2.56,.068,1.857,dark)
    for col in range(6):
        for row in range(4):
            x,z=(col-2.5)*.416,.034+row*.446
            box(x,y+s*.071,z,.38,.115,.403,trim)
            box(x,y+s*.132,z,.317,.042,.337,green if s<0 else black)
            box(x,y+s*.164,z+.129,.13,.038,.043,khaki)
for i in range(8):
    pivot('MuzzleTip'+str(i),pod,(((i%4)-1.5)*.625,3.888,.307+.81*(i//4)))
bake('Hive',pod,.009)
export('swarm')

# A separate, reusable stylized flying wing. Local +Z in glTF points at the goal.
bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)
prism(0,0,0,.282,[(-1,0),(-.59,-.165),(.78,-.12),(.875,.08),(-.38,.175)],'d8ded6')
for s in (-1,1):
    box(s*.692,.031,0,1.474,.51,.088,'b7c9c6',(0,0,s*.47))
    box(s*1.151,.263,.008,.172,.527,.094,amber,(0,0,s*.47))
    box(s*1.327,.344,.083,.074,.384,.275,pine)
    box(s*.343,.71,0,.604,.259,.068,pine,(0,0,s*.26))
box(0,-.299,.163,.201,.42,.085,window)
box(0,.879,.019,.217,.091,.125,cyan)
bake('Firefly',bevel=.016)
export('firefly')
