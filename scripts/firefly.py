"""Firefly game mesh, drawn from scratch. Local -Y becomes glTF +Z.
Visual reference: https://www.ithome.com/0/932/471.htm
"""
from math import cos, sin, tau
from vehicle_mesh import axle, bake, box, solid, faces

ink, graphite, slate, rim = '131c27', '303d49', '495968', '758492'
orange, gold, white, cyan = 'ff8619', 'ffbf3f', 'e6eadf', '43e5ed'


def loft(sections, color):
    """Join polygon loops. Separate paint bands share their boundary positions."""
    n = len(sections[0])
    faces = [list(reversed(range(n)))]
    for k in range(len(sections)-1):
        for j in range(n):
            a, b = k*n+j, k*n+(j+1)%n
            faces.append((a,b,b+n,a+n))
    faces.append(range((len(sections)-1)*n, len(sections)*n))
    solid([p for ring in sections for p in ring], faces, color, (0,0,0), (0,0,0))


def hull(stations, color):
    angles = [tau*i/20 for i in range(20)]
    loft([[(r*cos(a), y, -r*sin(a)) for a in angles] for y,r in stations], color)


def foil(side, bands, dihedral=0):
    # Rounded leading edge and a thin trailing edge. Keep the tips visible from below.
    profile = [(-.5,0),(-.43,-.32),(-.16,-.46),(.49,-.09),
               (.5,.02),(.17,.35),(-.17,.57),(-.41,.38)]
    last = None
    for span, center, width, thick, z, color in bands:
        ring = [(side*(span - h*thick*sin(dihedral)), center + t*width,
                 z + h*thick*cos(dihedral)) for t,h in profile]
        if side < 0:
            ring.reverse()
        if last is not None:
            loft([last,ring], color)
        last = ring


def build_firefly():
    # Satin graphite body, ceramic nose cap and inset turquoise lens.
    hull([(-1.193,.051),(-1.167,.093),(-1.112,.139),(-1.04,.156),(-.944,.157)],ink)
    hull([(-.944,.157),(-.922,.158)],rim)
    hull([(-.922,.158),(-.884,.158)],orange)
    hull([(-.884,.158),(-.63,.162),(.19,.147),(.58,.123),(.88,.099)],graphite)
    hull([(.88,.099),(.907,.099)],rim)
    hull([(.907,.099),(.985,.086),(1.036,.061)],ink)
    body_faces = len(faces)
    axle(0,-1.194,0,.052,.02,rim,'y')
    axle(0,-1.21,0,.042,.015,'125368','y')
    axle(0,-1.222,0,.027,.014,cyan,'y')
    axle(.009,-1.23,.009,.009,.005,white,'y',8)

    # Wing saddle and small access cover, with fasteners and recessed louvers.
    axle(0,-.52,.154,.143,.048,ink,'z')
    axle(0,-.52,.184,.116,.028,rim,'z')
    axle(0,-.52,.201,.088,.012,slate,'z')
    axle(0,-.52,.212,.041,.019,graphite,'z',8)
    box(0,-.068,.151,.21,.452,.027,ink,(-.02,0,0))
    box(0,-.068,.164,.181,.422,.016,slate,(-.02,0,0))
    box(0,-.202,.179,.113,.04,.007,white)
    for j in range(5):
        box(0,-.115+.05*j,.176,.128,.025,.01,ink)
    for y in (.263,.314):
        box(0,y,.145,.081,.022,.009,orange)
    for s in (-1,1):
        for y in (-.25,.11):
            axle(.078*s,y,.177,.009,.01,rim,'z',6)
        box(.137*s,.158,0,.025,.249,.062,ink)
        box(.153*s,.144,0,.011,.165,.026,cyan)
        # Long, nearly straight wings, two asymmetric-width orange bands.
        foil(s,[(.055,-.52,.405,.099,.075,None),
                (.235,-.51,.394,.094,.078,slate),
                (.26,-.506,.388,.091,.079,ink),
                (.32,-.499,.379,.09,.08,rim),
                (1.15,-.407,.312,.072,.112,graphite),
                (1.203,-.401,.309,.071,.114,white),
                (1.434,-.376,.291,.064,.123,orange),
                (1.494,-.369,.283,.061,.125,ink),
                (1.682,-.344,.262,.054,.134,orange),
                (1.727,-.337,.218,.044,.139,gold),
                (1.742,-.333,.145,.027,.142,gold)])
        box(s*.784,-.346,.126,.69,.015,.008,ink,(0,-s*.03,s*.085))
        for x in (.444,.529):
            box(s*x,-.48,.138,.035,.123,.009,white,(0,-s*.03,s*.38))
        # Canted rear fins. Contrasting tips preserve the V in the tactical view.
        foil(s,[(.037,.54,.317,.073,.016,None),(.147,.586,.3,.067,.118,slate),
                (.507,.757,.237,.045,.425,graphite),
                (.551,.778,.229,.042,.463,rim),
                (.678,.837,.204,.038,.567,orange),
                (.693,.845,.18,.025,.58,gold)],.72)
        box(s*.108,.509,.037,.066,.287,.089,slate)
    body = bake('Firefly')
    # Smooth only the curved sides. Keep the cut panel edges and caps crisp.
    for face in body.data.polygons[:body_faces]:
        face.use_smooth = len(face.vertices) == 4

    # Give the two blades their own local origin so each GLB clone can spin.
    for s in (-1,1):
        foil(s,[(.025,0,.069,.032,0,None),(.147,0,.093,.026,.018,slate),
                (.361,0,.058,.022,.054,ink),(.411,0,.046,.017,.06,gold),
                (.426,0,.026,.013,.062,orange)])
    axle(0,0,0,.063,.095,rim,'y')
    axle(0,.057,0,.044,.035,ink,'y')
    bake('Propeller').location.y = 1.068
