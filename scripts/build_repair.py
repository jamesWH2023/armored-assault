"""Original recovery vehicle. Visual reference: Rheinmetall Bergepanzer 3.
blender -b --factory-startup --python-exit-code 1 -P scripts/build_repair.py
"""
import sys
from pathlib import Path
from math import pi, sin, cos, tau
import bpy

sys.path.insert(0, str(Path(__file__).resolve().parent))
from vehicle_mesh import (box, prism, axle, bake, pivot, black, rubber, steel,
                          sand, glass, amber, red)

olive, sage, shade, rim = '616f50', '85936e', '3d4939', 'a3ac8f'
yellow, gold, silver, mint = 'eaa221', 'ffca47', 'a1aaa6', '40e7b0'

# Recessed seven-wheel running gear and raised ends of the track belts.
for s in (-1,1):
    x = 1.36*s
    for j in range(7):
        y = (j-3)*.831
        axle(x,y,.42,.414,.58,rubber)
        axle(x+s*.296,y,.42,.33,.046,olive)
        axle(x+s*.329,y,.42,.226,.05,shade)
        axle(x+s*.36,y,.42,.118,.052,sage, n=8)
        for k in range(6):
            a = tau*k/6
            axle(x+s*.363,y+.182*cos(a),.42+.182*sin(a),.025,.032,rim,n=6)
    for end in (-1,1):
        axle(x,3.192*end,.876,.423,.62,rubber)
        axle(x+s*.315,3.192*end,.876,.35,.049,steel,n=12)
        axle(x+s*.355,3.192*end,.876,.22,.049,shade,n=10)
        for j in range(7):
            a = -.98+j*.41
            box(x,end*(3.192+.453*cos(a)),.876+.453*sin(a),.739,.117,.162,
                steel,(end*a,0,0))
        for j in range(5):
            box(x,end*(2.57+j*.191),-.058+j*.135,.724,.221,.126,rubber,(end*.614,0,0))
    for i in range(24):
        y = (i-11.5)*.21
        box(x,y,-.068,.74,.196,.136,rubber)
        box(x,y,-.11,.76,.053,.084,steel)
    box(x,0,1.26,.744,6.52,.146,rubber)
bake('Tracks')

# Low hull, asymmetric crew compartment and sloping front armor.
prism(0,0,0,2.32,[(-3.38,.77),(-2.94,.38),(2.99,.38),(3.61,1.04),
                    (3.27,1.51),(-3.38,1.51)],shade)
box(0,-.1,1.472,3.56,6.89,.24,olive)
prism(-.526,0,0,2.32,[(-.94,1.5),(3.265,1.5),(2.253,2.459),(-.76,2.459)],olive)
box(-.526,.744,2.466,2.37,3.046,.082,sage)
for s in (-1,1):
    for j in range(7):
        y=(j-3)*.93
        box(1.718*s,y,1.2,.131,.902,.637,olive if j%3 else sage)
        box(1.798*s,y,1.433,.05,.71,.06,shade)
        for dy in (-.353,.353):
            axle(1.807*s,y+dy,1.05,.039,.038,rim,n=6)
    # Storage cases and rear rack.
    box(1.285*s,-2.263,1.804,.829,2.14,.45,shade)
    for j in range(3):
        y=-1.565-j*.686
        box(1.285*s,y,2.053,.814,.655,.149,sage)
        box(1.285*s,y,2.154,.34,.068,.066,steel)
        box(1.712*s,y,1.914,.081,.103,.274,silver)
    for j in range(2):
        box(s*(.43+j*.31),-3.558,1.497,.213,.105,.135,red if j else amber)
    box(s*1.382,3.191,1.667,.464,.32,.246,shade)
    axle(s*1.372,3.363,1.681,.112,.073,sand,'y')
    box(s*1.137,3.56,.85,.208,1.253,.222,steel,(.28,0,0))
# Broad recovery blade, striped ends, teeth and towing eye.
prism(0,0,0,3.915,[(3.805,.23),(4.115,.18),(4.014,.743),
                     (4.12,1.289),(3.937,1.289),(3.74,.74)],olive)
box(0,4.099,.221,3.992,.121,.177,steel)
box(0,4.044,1.28,3.986,.173,.092,silver)
for s in (-1,1):
    box(s*1.498,4.111,.807,.875,.072,.574,yellow)
    for j in (-1,0,1):
        box(s*(1.498+j*.272),4.159,.807,.124,.051,.571,black,(0,s*.42,0))
    for j in range(5):
        axle(s*(.25+j*.379),4.177,.222,.042,.029,rim,'y',8)
    box(s*.35,4.04,.807,.137,.136,.48,shade)
axle(0,4.103,.847,.106,.706,steel)
box(0,4.177,.853,.235,.202,.226,amber)
# Hatch, vision blocks, intakes, tool lockers and amber work lamps.
axle(-.99,1.245,2.57,.524,.13,shade,'z',24)
axle(-.99,1.245,2.662,.429,.094,olive,'z',24)
box(-.99,1.245,2.744,.347,.075,.085,steel)
for j in range(3):
    x=-1.312+j*.705
    box(x,2.246,2.453,.496,.191,.192,shade)
    box(x,2.349,2.465,.392,.038,.096,glass)
box(-.64,-.366,2.602,1.44,.577,.215,shade)
for j in range(9):
    box(-1.23+j*.148,-.366,2.722,.092,.474,.053,rim)
for x in (-.45,.45):
    box(x,-2.235,1.61,.839,2.353,.105,black)
    for j in range(12):
        box(x,-3.231+j*.183,1.71,.78,.103,.103,steel)
for x in (-1.424,.265):
    axle(x,-.576,2.69,.099,.37,steel,'z')
    axle(x,-.576,2.929,.105,.168,amber,'z')
# Spares on the side, a high contrast spanner emblem on the roof.
for y in (-.32,.55):
    axle(-1.746,y,1.99,.389,.163,rubber)
    axle(-1.846,y,1.99,.274,.077,sage)
    axle(-1.888,y,1.99,.115,.089,shade)
box(.017,1.029,2.524,.811,1.594,.042,shade)
box(.017,1.015,2.564,.148,.771,.044,sand)
axle(.017,.609,2.566,.176,.05,sand,'z',10)
axle(.017,.609,2.598,.086,.026,shade,'z',8)
box(.017,1.376,2.564,.374,.156,.043,sand)
for s in (-1,1):
    box(.017+s*.176,1.501,2.564,.118,.283,.043,sand,(0,0,-s*.23))
bake('RecoveryHull',bevel=.011)

# Side mounted articulated crane, telescopic sections and a hanging hook.
mount=pivot('Crane',pos=(1.062,.871,1.622))
axle(0,0,.157,.677,.302,shade,'z',24)
axle(0,0,.329,.626,.093,yellow,'z',24)
box(0,.169,.693,1.057,1.051,.706,olive)
box(0,.69,.779,1.121,.347,.794,shade)
for s in (-1,1):
    box(s*.41,0,1.019,.199,.774,.818,sage)
    axle(s*.519,0,1.248,.163,.087,steel)
bake('CraneBase',mount,.012)
boom=pivot('Boom',mount,(0,0,1.25))
box(0,-1.262,0,.568,2.924,.484,yellow)
box(0,-1.275,.248,.422,2.756,.056,gold)
box(0,-2.616,0,.616,.222,.556,shade)
box(0,-3.237,0,.423,1.131,.34,steel)
box(0,-3.878,0,.311,.813,.242,silver)
for s in (-1,1):
    for j in range(4):
        box(s*.295,-.461-.28*j,0,.033,.134,.441,black,(.48,0,0))
    box(s*.296,-1.955,0,.038,.761,.181,shade)
    box(s*.32,-1.955,0,.021,.553,.063,mint)
axle(0,-4.25,0,.242,.454,yellow)
axle(0,-4.25,0,.143,.479,steel)
bake('BoomFrame',boom,.008)
hook=pivot('Hook',boom,(0,-4.25,0))
for x in (-.081,.081):
    axle(x,0,-.35,.023,.69,black,'z',8)
box(0,0,-.709,.282,.181,.218,yellow)
axle(0,0,-.886,.046,.219,steel,'z')
box(.059,0,-.987,.2,.079,.069,steel)
box(.158,0,-.929,.059,.081,.147,steel,(0,.25,0))
bake('Hoist',hook,.006)

out=Path(__file__).resolve().parents[1]/'public/assets/vehicles/repair.glb'
bpy.ops.export_scene.gltf(filepath=str(out),export_format='GLB',export_apply=True,
                          export_draco_mesh_compression_enable=True,export_vertex_color='MATERIAL')
