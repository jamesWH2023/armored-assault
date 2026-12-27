r"""
Export iPhone-optimized GLB assets and world_data.json from the existing
Tong'an Jiayuan map and 4 armored vehicle Blender files (read-only).

Run with:
  & 'E:\Blender Foundation\Blender 5.3\blender.exe' -b --factory-startup --python-exit-code 1 -P scripts/export_assets.py
"""
import bpy
import bmesh
import json
import math
import os
import random
from mathutils import Vector, Matrix, Euler

HOME = r"C:\Users\Administrator\orca\projects\Home"
OUT_DIR = os.path.join(HOME, "tongan-armored-mobile", "public", "assets")
VEH_DIR = os.path.join(OUT_DIR, "vehicles")
os.makedirs(VEH_DIR, exist_ok=True)


def b2t_vec(v):
    """Blender (X, Y, Z) -> Three.js glTF (X, Z, -Y)."""
    return [round(float(v[0]), 3), round(float(v[2]), 3), round(float(-v[1]), 3)]


def clean_material_for_gltf(mat, camo_mode=None):
    """Ensure Principled BSDF has clean unlinked values so glTF exports rich PBR."""
    if not mat:
        return
    if not mat.node_tree:
        return
    bsdf = None
    for n in mat.node_tree.nodes:
        if n.type == 'BSDF_PRINCIPLED':
            bsdf = n
            break
    if not bsdf:
        return

    # Capture useful defaults before removing links
    name_l = mat.name.lower()

    def unlink_input(inp):
        if inp and inp.is_linked:
            for link in list(inp.links):
                mat.node_tree.links.remove(link)

    # Extract fallback base color from linked ColorRamp / Mix / RGB if present
    bc_inp = bsdf.inputs.get('Base Color')
    bc = list(bc_inp.default_value[:4]) if bc_inp else [0.5, 0.5, 0.5, 1.0]
    rough_inp = bsdf.inputs.get('Roughness')
    metal_inp = bsdf.inputs.get('Metallic')

    # Curated PBR overrides for procedural vehicle materials whose Base Color was node-driven
    if bc_inp and bc_inp.is_linked:
        unlink_input(bc_inp)
        if 'armor' in name_l or 'cast' in name_l or 'olive' in name_l or 'door' in name_l:
            if camo_mode == 'nato':
                bc = [0.16, 0.21, 0.11, 1.0]
            elif camo_mode == 'urban':
                bc = [0.22, 0.26, 0.29, 1.0]
            else:
                bc = [0.20, 0.25, 0.15, 1.0]
        elif 'rubber' in name_l or 'tire' in name_l or 'pad' in name_l or 'track' in name_l:
            bc = [0.045, 0.045, 0.048, 1.0]
        elif 'gun' in name_l or 'bore' in name_l or 'launcher' in name_l or 'aerial' in name_l:
            bc = [0.06, 0.065, 0.07, 1.0]
        elif 'steel' in name_l or 'iron' in name_l or 'machined' in name_l or 'bolt' in name_l or 'hardware' in name_l:
            bc = [0.22, 0.23, 0.22, 1.0]
        elif 'glass' in name_l or 'optic' in name_l or 'lens' in name_l or 'window' in name_l:
            bc = [0.06, 0.14, 0.18, 1.0]
        elif 'canvas' in name_l:
            bc = [0.14, 0.15, 0.13, 1.0]
        elif 'dark' in name_l:
            bc = [0.07, 0.08, 0.09, 1.0]
        elif 'mid' in name_l:
            bc = [0.18, 0.21, 0.23, 1.0]
        bc_inp.default_value = bc

    # Unlink roughness/metallic/normal procedural nodes so glTF stays clean & fast
    for inp_name in ('Roughness', 'Metallic', 'Normal', 'Coat Weight', 'Specular IOR Level', 'Alpha', 'Emission Color'):
        inp = bsdf.inputs.get(inp_name)
        if inp and inp.is_linked:
            unlink_input(inp)

    if rough_inp:
        if any(k in name_l for k in ('glass', 'optic', 'lens', 'glazing', 'water', 'river')):
            rough_inp.default_value = 0.12
        elif any(k in name_l for k in ('chrome', 'steel', 'machined', 'bolt', 'iron', 'gun')):
            rough_inp.default_value = 0.35
        elif any(k in name_l for k in ('rubber', 'tire', 'asphalt', 'stone', 'lawn', 'dirt')):
            rough_inp.default_value = 0.88
        else:
            rough_inp.default_value = 0.62

    if metal_inp:
        if any(k in name_l for k in ('chrome', 'steel', 'machined', 'bolt', 'iron', 'gun', 'copper')):
            metal_inp.default_value = 0.72
        elif any(k in name_l for k in ('armor', 'cast', 'olive', 'mid', 'dark')):
            metal_inp.default_value = 0.22
        else:
            metal_inp.default_value = 0.04


def apply_camo_vertex_colors(obj, camo_mode):
    """Bake procedural NATO 3-tone or Urban Slate camo into vertex colors on armor polygons."""
    if not camo_mode or obj.type != 'MESH' or not obj.data.polygons:
        return
    me = obj.data
    # Check if any material on this mesh is armor-like
    armor_mat_indices = set()
    for idx, m in enumerate(me.materials):
        if not m:
            continue
        nl = m.name.lower()
        if any(k in nl for k in ('armor', 'cast', 'olive', 'door', 'mid')) and 'dark' not in nl:
            armor_mat_indices.add(idx)
    if not armor_mat_indices:
        return

    # Wire Vertex Color node into Base Color on armor materials so glTF exports COLOR_0 camo!
    for idx in armor_mat_indices:
        m = me.materials[idx]
        if m and m.node_tree:
            nt = m.node_tree
            bsdf = next((n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED'), None)
            if bsdf:
                bc_inp = bsdf.inputs['Base Color']
                for lk in list(bc_inp.links):
                    nt.links.remove(lk)
                vc_node = nt.nodes.new(type='ShaderNodeVertexColor')
                vc_node.layer_name = 'Color'
                nt.links.new(vc_node.outputs['Color'], bc_inp)

    col_attr = me.color_attributes.get('Color')
    if not col_attr:
        col_attr = me.color_attributes.new(name='Color', type='BYTE_COLOR', domain='CORNER')

    if camo_mode == 'nato':
        # NATO 3-tone: forest olive, leather brown, charcoal
        c1 = (0.14, 0.21, 0.09, 1.0)
        c2 = (0.24, 0.16, 0.09, 1.0)
        c3 = (0.055, 0.06, 0.055, 1.0)
    elif camo_mode == 'urban':
        # Urban cool slate 3-tone digital
        c1 = (0.20, 0.25, 0.29, 1.0)
        c2 = (0.31, 0.35, 0.38, 1.0)
        c3 = (0.09, 0.11, 0.13, 1.0)
    elif camo_mode == 'desert_artillery':
        # Artillery field olive-khaki / warm sand-tan / charcoal 3-tone
        c1 = (0.36, 0.32, 0.20, 1.0)
        c2 = (0.22, 0.25, 0.14, 1.0)
        c3 = (0.11, 0.12, 0.09, 1.0)
    else:
        c1 = (0.18, 0.24, 0.12, 1.0)
        c2 = (0.13, 0.18, 0.09, 1.0)
        c3 = (0.24, 0.26, 0.15, 1.0)

    verts = me.vertices
    for poly in me.polygons:
        is_armor = poly.material_index in armor_mat_indices
        if not is_armor:
            for li in poly.loop_indices:
                col_attr.data[li].color = (1.0, 1.0, 1.0, 1.0)
            continue

        # Sample smooth spatial wave pattern in local coords
        c = poly.center
        if camo_mode == 'urban':
            # Blocky digital quantization
            qx = math.floor(c.x * 2.2)
            qy = math.floor(c.y * 2.2)
            qz = math.floor(c.z * 2.2)
            h = math.sin(qx * 12.9898 + qy * 78.233 + qz * 37.719) * 43758.5453
            v = h - math.floor(h)
        else:
            v = 0.5 + 0.32 * math.sin(c.x * 1.15 + math.sin(c.y * 1.4) * 1.2) \
                    + 0.24 * math.cos(c.y * 1.35 - c.z * 1.6 + math.cos(c.x * 0.9))
            v = max(0.0, min(1.0, v))

        if v < 0.50:
            col = c1
        elif v < 0.78:
            col = c2
        else:
            col = c3
        for li in poly.loop_indices:
            col_attr.data[li].color = col


def join_meshes(objs, name, decimate_ratio=1.0, camo_mode=None):
    """Duplicate & join a list of mesh objects into a single clean world-space mesh."""
    mesh_objs = [o for o in objs if o and o.type == 'MESH' and o.data and len(o.data.polygons) > 0]
    if not mesh_objs:
        return None

    bpy.ops.object.select_all(action='DESELECT')
    copies = []
    for o in mesh_objs:
        c = o.copy()
        c.data = o.data.copy()
        c.animation_data_clear()
        c.constraints.clear()
        c.modifiers.clear()
        # Bake world transform directly
        wmat = o.matrix_world.copy()
        c.parent = None
        c.matrix_world = wmat
        bpy.context.scene.collection.objects.link(c)
        copies.append(c)

    bpy.ops.object.select_all(action='DESELECT')
    for c in copies:
        c.select_set(True)
    bpy.context.view_layer.objects.active = copies[0]
    if len(copies) > 1:
        bpy.ops.object.join()
    joined = bpy.context.view_layer.objects.active
    joined.name = name

    # Apply transforms so origin is at (0,0,0) with identity matrix
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    # Clean materials
    for m in joined.data.materials:
        clean_material_for_gltf(m, camo_mode=camo_mode)

    # Optional decimation for iPhone triangle budget
    if decimate_ratio < 0.99 and len(joined.data.polygons) > 2500:
        mod = joined.modifiers.new(name='Decimate', type='DECIMATE')
        mod.decimate_type = 'COLLAPSE'
        mod.ratio = decimate_ratio
        bpy.ops.object.modifier_apply(modifier=mod.name)

    if camo_mode:
        apply_camo_vertex_colors(joined, camo_mode)

    return joined


def export_selected_glb(filepath):
    for o in bpy.context.selected_objects:
        if o.type == 'MESH' and o.data:
            o.data.validate(clean_customdata=True)
    bpy.ops.export_scene.gltf(
        filepath=filepath,
        export_format='GLB',
        use_selection=True,
        export_yup=True,
        export_apply=True,
        export_materials='EXPORT',
        export_texcoords=False,
        export_normals=True,
        export_vertex_color='MATERIAL',
        export_animations=False,
        export_lights=False,
        export_cameras=False,
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
        export_draco_position_quantization=14,
        export_draco_normal_quantization=10,
        export_draco_color_quantization=8,
    )


def export_map():
    print("\n=== EXPORTING TONGAN JIAYUAN MAP ===")
    map_blend = os.path.join(HOME, "tongan-jiayuan-3d-map", "tongan_jiayuan_map.blend")
    bpy.ops.wm.open_mainfile(filepath=map_blend)

    # 1. Extract Planting positions (trees + hedges) before deleting high-poly meshes
    trees_avenue = []
    trees_garden = []
    hedges = []
    pcol = bpy.data.collections.get('Planting')
    if pcol:
        for o in pcol.objects:
            if o.type != 'MESH' or not o.data:
                continue
            pos = o.matrix_world.translation
            # Focus within combat + visible surrounding area (-420..460, -450..420)
            if abs(pos.x) > 480 or abs(pos.y) > 480:
                continue
            sc = round(float(o.scale.x), 2)
            rot = round(float(o.rotation_euler.z), 2)
            tpos = b2t_vec(pos)
            dn = o.data.name
            if dn.startswith('Avenue'):
                trees_avenue.append([tpos[0], tpos[2], sc, rot])
            elif dn.startswith('Garden'):
                trees_garden.append([tpos[0], tpos[2], sc, rot])
            elif dn.startswith('Hedge'):
                hedges.append([tpos[0], tpos[2], sc, rot])

    # Downsample hedges slightly for ultra-fast mobile rendering while keeping all avenues/gardens rich
    random.seed(42)
    if len(hedges) > 700:
        hedges = random.sample(hedges, 700)

    # 2. Extract exact building AABBs/OBBs from Mass 01..60 and Retail for collisions & minimap
    # Also read building footprints directly from generate_map.py math so OBBs are exact tight rectangles!
    buildings_meta = []
    root_objs = list(bpy.context.scene.collection.objects)
    mass_objs = [o for o in root_objs if o.type == 'MESH' and (o.name.startswith('Mass ') or o.name.startswith('Retail'))]
    landscape_obj = next((o for o in root_objs if o.type == 'MESH' and o.name.startswith('Landscape')), None)

    for o in mass_objs:
        # Compute world bbox
        pts = [o.matrix_world @ Vector(v) for v in o.bound_box]
        mn = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
        mx = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
        buildings_meta.append({
            "name": o.name,
            "min": b2t_vec(Vector((mn.x, mx.y, mn.z))),  # note -Y flip swaps min/max Z!
            "max": b2t_vec(Vector((mx.x, mn.y, mx.z))),
        })

    # Reconstruct exact tight oriented boxes from generate_map.py building rows for crisp collision
    U = 0.514
    def px_to_three(px, py):
        bx = (px - 780.0) * U
        by = (565.0 - py) * U
        return (bx, -by)  # Three.js (x, z)

    gen_map_path = os.path.join(HOME, "tongan-jiayuan-3d-map", "generate_map.py")
    obbs = []
    roads_three = {"main": [], "east": [], "lanes": [], "river": [], "roundabouts": []}
    with open(gen_map_path, 'r', encoding='utf-8') as f:
        src = f.read()

    # Safely parse rows, main, east, lanes, river from generate_map.py AST
    import ast
    tree = ast.parse(src)
    vars_found = {}
    for node in tree.body:
        if isinstance(node, ast.Assign) and len(node.targets) == 1 and isinstance(node.targets[0], ast.Name):
            n = node.targets[0].id
            if n in ('rows', 'main', 'east', 'lanes', 'river'):
                vars_found[n] = ast.literal_eval(node.value)

    def pairs(p):
        return list(zip(p[::2], p[1::2]))

    def segments_px(P):
        for (x, y), (u, v) in zip(P, P[1:]):
            yield (x + u) / 2.0, (y + v) / 2.0, math.hypot(u - x, v - y), math.atan2(v - y, u - x)

    # Convert building rows to exact Three.js OBBs: {cx, cz, hw, hd, angle, height, floors, kind}
    for idx, row in enumerate(vars_found.get('rows', []), 1):
        floors = row[0]
        pts = pairs(row[1:])
        d_px = 32.0 if floors >= 16 else 24.0
        h = round(floors * 2.95 + 1.0, 1)
        for cx_px, cy_px, l_px, a_px in segments_px(pts):
            # In generate_map.py: xyz(x,y) = ((x-780)*U, (565-y)*U)
            # In Three.js: tx = bx = (x-780)*U, tz = -by = (y-565)*U !
            # Notice (tx, tz) is a pure uniform scale + translation of pixel (x, y) with NO sign flip!
            # Wait: let's double check!
            # bx = (x - 780) * U
            # by = (565 - y) * U
            # tz = -by = (y - 565) * U !!
            # OH! (tx, tz) = ((px - 780)*U, (py - 565)*U)!
            # So angle in (tx, tz) is atan2(tz2 - tz1, tx2 - tx1) = atan2(v - y, u - x) = a_px!
            tx, tz = px_to_three(cx_px, cy_px)
            obbs.append({
                "id": f"mass_{idx}",
                "cx": round(tx, 2),
                "cz": round(tz, 2),
                "hw": round(l_px * U * 0.5 + 0.8, 2),
                "hd": round(d_px * U * 0.5 + 1.2, 2),
                "angle": round(a_px, 4),
                "h": h,
                "floors": floors,
                "kind": "residential",
            })

    # Retail strip segments (western intact part; eastern bay is destructible!)
    for (cx_px, cy_px, l_px, a_px) in segments_px([(621, 1004), (784, 907), (950, 809)]):
        tx, tz = px_to_three(cx_px, cy_px)
        obbs.append({
            "id": "retail",
            "cx": round(tx, 2),
            "cz": round(tz, 2),
            "hw": round(l_px * U * 0.5 + 0.6, 2),
            "hd": round(23.0 * U * 0.5 + 0.8, 2),
            "angle": round(a_px, 4),
            "h": 7.8,
            "floors": 2,
            "kind": "retail",
        })

    # Convert roads & river to Three.js (x, z) polylines
    for key in ('main', 'east', 'river'):
        roads_three[key] = [[round(px_to_three(x, y)[0], 1), round(px_to_three(x, y)[1], 1)] for x, y in pairs(vars_found.get(key, []))]
    for lane in vars_found.get('lanes', []):
        roads_three['lanes'].append([[round(px_to_three(x, y)[0], 1), round(px_to_three(x, y)[1], 1)] for x, y in pairs(lane)])
    for x, y, r in [(545, 875, 28), (579, 746, 33), (557, 1028, 21)]:
        tx, tz = px_to_three(x, y)
        roads_three['roundabouts'].append([round(tx, 1), round(tz, 1), round(r * U, 1)])

    # 3. Build super-clean, low-draw-call map GLB (Landscape + Merged Buildings)
    # Keep only Landscape + Mass 01..60 + Retail (drop high-poly Planting, Combat_VFX, Vehicles, RigidBodyWorld)
    to_join_buildings = mass_objs
    bldg_mesh = join_meshes(to_join_buildings, "TongAn_Buildings", decimate_ratio=1.0)
    land_mesh = join_meshes([landscape_obj], "TongAn_Landscape", decimate_ratio=1.0)

    # Simplify window detail slightly ONLY if building polycount is huge; let's inspect
    print(f"  Landscape polys: {len(land_mesh.data.polygons)}, Buildings polys: {len(bldg_mesh.data.polygons)}")

    bpy.ops.object.select_all(action='DESELECT')
    land_mesh.select_set(True)
    bldg_mesh.select_set(True)
    bpy.context.view_layer.objects.active = land_mesh
    map_glb = os.path.join(OUT_DIR, "map.glb")
    export_selected_glb(map_glb)
    print(f"  Saved {map_glb} ({os.path.getsize(map_glb)/1024:.1f} KB)")

    world_data = {
        "bounds": {"minX": -360, "maxX": 430, "minZ": -380, "maxZ": 440},
        "combatZone": {"centerX": 95, "centerZ": 170, "radius": 290},
        "obbs": obbs,
        "roads": roads_three,
        "treesAvenue": trees_avenue,
        "treesGarden": trees_garden,
        "hedges": hedges,
    }
    world_json = os.path.join(OUT_DIR, "world_data.json")
    with open(world_json, 'w', encoding='utf-8') as f:
        json.dump(world_data, f, separators=(',', ':'))
    print(f"  Saved {world_json} ({os.path.getsize(world_json)/1024:.1f} KB) | OBBs={len(obbs)} AveTrees={len(trees_avenue)} GarTrees={len(trees_garden)} Hedges={len(hedges)}")


def normalize_and_export_vehicle(
    out_name,
    hull_objs,
    turret_objs,
    gun_objs,
    turret_pivot_b,
    gun_pivot_b,
    muzzle_b,
    base_origin_b,
    base_rot_z_deg,
    decimate_hull=1.0,
    decimate_turret=1.0,
    camo_mode=None,
):
    """
    Re-center a vehicle at origin, align bottom to Z=0, rotate so forward is +Y in Blender
    (which becomes -Z forward in Three.js glTF!), and export 3 clean hierarchical nodes:
      VehicleRoot -> Hull
      VehicleRoot -> TurretPivot -> Turret
      VehicleRoot -> TurretPivot -> GunPivot -> Gun + MuzzleTip
    """
    # Compute transform from current world space to normalized local space:
    # Step A: undo base_origin_b & current heading, Step B: rotate +X forward -> +Y forward (+90 deg Z)
    inv_base = Matrix.Rotation(math.radians(-base_rot_z_deg), 4, 'Z') @ Matrix.Translation(-Vector(base_origin_b))
    rot_to_plus_y = Matrix.Rotation(math.radians(90.0), 4, 'Z')
    norm_mat = rot_to_plus_y @ inv_base

    def make_part(objs, name, dec_ratio):
        valid = [o for o in objs if o and o.type == 'MESH' and o.data and len(o.data.polygons) > 0 and not o.hide_render]
        if not valid:
            return None
        bpy.ops.object.select_all(action='DESELECT')
        copies = []
        for o in valid:
            # Skip invisible collider proxy boxes
            if 'collider' in o.name.lower() or 'proxy' in o.name.lower() or o.display_type == 'WIRE':
                continue
            c = o.copy()
            c.data = o.data.copy()
            c.animation_data_clear()
            c.constraints.clear()
            c.modifiers.clear()
            wmat = norm_mat @ o.matrix_world
            c.parent = None
            c.matrix_world = wmat
            bpy.context.scene.collection.objects.link(c)
            copies.append(c)
        if not copies:
            return None
        bpy.ops.object.select_all(action='DESELECT')
        for c in copies:
            c.select_set(True)
        bpy.context.view_layer.objects.active = copies[0]
        if len(copies) > 1:
            bpy.ops.object.join()
        j = bpy.context.view_layer.objects.active
        j.name = name
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
        for m in j.data.materials:
            clean_material_for_gltf(m, camo_mode=camo_mode)
        if dec_ratio < 0.99 and len(j.data.polygons) > 2000:
            mod = j.modifiers.new(name='Decimate', type='DECIMATE')
            mod.decimate_type = 'COLLAPSE'
            mod.ratio = dec_ratio
            bpy.ops.object.modifier_apply(modifier=mod.name)
        if camo_mode:
            apply_camo_vertex_colors(j, camo_mode)
        return j

    hull = make_part(hull_objs, "Hull", decimate_hull)
    turret = make_part(turret_objs, "Turret", decimate_turret)
    gun = make_part(gun_objs, "Gun", 1.0)

    # Shift everything vertically so lowest hull vertex sits exactly at Z = 0
    min_z = min((v.co.z for v in hull.data.vertices), default=0.0)
    z_shift = -min_z
    for part in (hull, turret, gun):
        if part:
            for v in part.data.vertices:
                v.co.z += z_shift
            part.data.update()

    tp = norm_mat @ Vector(turret_pivot_b)
    tp.z += z_shift
    gp = norm_mat @ Vector(gun_pivot_b)
    gp.z += z_shift
    mp = norm_mat @ Vector(muzzle_b)
    mp.z += z_shift

    # Create clean pivot hierarchy so TurretPivot rotates around its local Z (= Three.js Y),
    # and GunPivot pitches around its local X (= Three.js X)!
    root = bpy.data.objects.new("VehicleRoot", None)
    bpy.context.scene.collection.objects.link(root)

    hull.parent = root

    turret_pivot = bpy.data.objects.new("TurretPivot", None)
    turret_pivot.location = tp
    bpy.context.scene.collection.objects.link(turret_pivot)
    turret_pivot.parent = root

    if turret:
        for v in turret.data.vertices:
            v.co -= tp
        turret.data.update()
        turret.parent = turret_pivot

    gun_pivot = bpy.data.objects.new("GunPivot", None)
    gun_pivot.location = gp - tp
    bpy.context.scene.collection.objects.link(gun_pivot)
    gun_pivot.parent = turret_pivot

    if gun:
        for v in gun.data.vertices:
            v.co -= gp
        gun.data.update()
        gun.parent = gun_pivot

    muzzle = bpy.data.objects.new("MuzzleTip", None)
    muzzle.location = mp - gp
    bpy.context.scene.collection.objects.link(muzzle)
    muzzle.parent = gun_pivot

    # Select only this vehicle hierarchy
    bpy.ops.object.select_all(action='DESELECT')
    for o in (root, hull, turret_pivot, turret, gun_pivot, gun, muzzle):
        if o:
            o.select_set(True)
    bpy.context.view_layer.objects.active = root

    out_path = os.path.join(VEH_DIR, out_name)
    export_selected_glb(out_path)

    hull_p = len(hull.data.polygons) if hull else 0
    tur_p = len(turret.data.polygons) if turret else 0
    gun_p = len(gun.data.polygons) if gun else 0
    print(f"  Exported {out_name}: {os.path.getsize(out_path)/1024:.1f} KB | polys hull={hull_p} turret={tur_p} gun={gun_p} | tp={[round(x,2) for x in tp]} gp={[round(x,2) for x in gp]} mp={[round(x,2) for x in mp]}")


def export_mbt_and_6x6_from_map():
    print("\n=== EXPORTING MBT & 6x6 FROM LEVELED MAP RIGS ===")
    map_blend = os.path.join(HOME, "tongan-jiayuan-3d-map", "tongan_jiayuan_map.blend")
    bpy.ops.wm.open_mainfile(filepath=map_blend)
    bpy.context.scene.frame_set(1)
    bpy.context.view_layer.update()

    # --- 1. MBT (Leopard 2 style) ---
    mbt_col = bpy.data.collections['MBT_Leopard2']
    # Reset animations on MBT empties so turret faces forward along hull at frame 1!
    mbt_root = bpy.data.objects['MBT_Root']
    mbt_chassis = bpy.data.objects['MBT_Chassis']
    mbt_tp = bpy.data.objects['MBT_TurretPivot']
    mbt_gp = bpy.data.objects['MBT_GunPivot']
    mbt_rec = bpy.data.objects['MBT_BarrelRecoil']
    mbt_muz = bpy.data.objects['MBT_MuzzleTip']

    for e in (mbt_root, mbt_chassis, mbt_tp, mbt_gp, mbt_rec):
        e.animation_data_clear()
    mbt_root.location = (0, 0, 0)
    mbt_root.rotation_euler = (0, 0, 0)
    mbt_chassis.location = (0, 0, 0)
    mbt_chassis.rotation_euler = (0, 0, 0)
    mbt_tp.rotation_euler = (0, 0, 0)
    mbt_gp.rotation_euler = (0, 0, 0)
    mbt_rec.location = (0, 0, 0)
    bpy.context.view_layer.update()

    mbt_hull, mbt_turret, mbt_gun = [], [], []
    for o in mbt_col.objects:
        if o.type != 'MESH':
            continue
        p = o.parent.name if o.parent else ''
        if p in ('MBT_BarrelRecoil', 'MBT_GunPivot'):
            mbt_gun.append(o)
        elif p == 'MBT_TurretPivot':
            mbt_turret.append(o)
        elif p == 'TankRoot':
            mbt_hull.append(o)

    normalize_and_export_vehicle(
        "mbt.glb",
        mbt_hull, mbt_turret, mbt_gun,
        turret_pivot_b=mbt_tp.matrix_world.translation.copy(),
        gun_pivot_b=mbt_gp.matrix_world.translation.copy(),
        muzzle_b=mbt_muz.matrix_world.translation.copy(),
        base_origin_b=(0, 0, 0),
        base_rot_z_deg=0.0,
        decimate_hull=0.28,
        decimate_turret=0.65,
        camo_mode='nato',
    )

    # --- 2. 6x6 Combat Vehicle ---
    bpy.ops.wm.open_mainfile(filepath=map_blend)
    afv_col = bpy.data.collections['AFV_SixWheel']
    for o in afv_col.objects:
        o.animation_data_clear()
    afv_root = bpy.data.objects['AFV_Root']
    afv_chassis = bpy.data.objects['AFV_Chassis']
    afv_tp = bpy.data.objects['AFV_TurretPivot']
    afv_gp = bpy.data.objects['AFV_GunPivot']
    afv_rec = bpy.data.objects['AFV_BarrelRecoil']
    afv_muz = bpy.data.objects['AFV_MuzzleTip']

    afv_root.location = (0, 0, 0)
    afv_root.rotation_euler = (0, 0, 0)
    afv_chassis.location = (0, 0, 0)
    afv_chassis.rotation_euler = (0, 0, 0)
    afv_tp.rotation_euler = (0, 0, 0)
    afv_gp.rotation_euler = (0, 0, 0)
    afv_rec.location = (0, 0, 0)
    for o in afv_col.objects:
        if o.type == 'EMPTY' and ('WheelSusp' in o.name or 'WheelSpin' in o.name):
            o.rotation_euler = (0, 0, 0)
    bpy.context.view_layer.update()

    afv_hull, afv_turret, afv_gun = [], [], []
    for o in afv_col.objects:
        if o.type != 'MESH':
            continue
        p = o.parent.name if o.parent else ''
        if p in ('AFV_BarrelRecoil', 'AFV_GunPivot'):
            afv_gun.append(o)
        elif p == 'AFV_TurretPivot':
            afv_turret.append(o)
        elif p != 'AFV_Chassis':  # AFV_Chassis child is physics collider box
            afv_hull.append(o)

    normalize_and_export_vehicle(
        "afv6x6.glb",
        afv_hull, afv_turret, afv_gun,
        turret_pivot_b=afv_tp.matrix_world.translation.copy(),
        gun_pivot_b=afv_gp.matrix_world.translation.copy(),
        muzzle_b=afv_muz.matrix_world.translation.copy(),
        base_origin_b=(0, 0, 0),
        base_rot_z_deg=0.0,
        decimate_hull=0.40,
        decimate_turret=0.80,
        camo_mode='urban',
    )


def export_8x8_and_ifv():
    print("\n=== EXPORTING 8x8 & IFV FROM STANDALONE BLENDS ===")
    # --- 3. 8x8 Combat Vehicle ---
    bpy.ops.wm.open_mainfile(filepath=os.path.join(HOME, "eight-wheel-combat-vehicle", "eight_wheel_combat_vehicle.blend"))
    h8, t8, g8 = [], [], []
    for o in bpy.data.objects:
        if o.type != 'MESH' or o.name == 'Ground':
            continue
        if o.name in ('RWSGun', 'RWSMuzzle'):
            g8.append(o)
        elif o.name.startswith('RWS') or o.name.startswith('Smoke'):
            t8.append(o)
        else:
            h8.append(o)

    normalize_and_export_vehicle(
        "afv8x8.glb",
        h8, t8, g8,
        turret_pivot_b=(0.15, 0.08, 2.11),
        gun_pivot_b=(0.35, 0.08, 2.38),
        muzzle_b=(1.32, 0.08, 2.38),
        base_origin_b=(0, 0, 0),
        base_rot_z_deg=0.0,
        decimate_hull=1.0,
        decimate_turret=1.0,
        camo_mode='olive',
    )

    # --- 4. Tracked IFV ---
    bpy.ops.wm.open_mainfile(filepath=os.path.join(HOME, "tracked-infantry-fighting-vehicle", "tracked_infantry_fighting_vehicle.blend"))
    hi, ti, gi = [], [], []
    turret_prefixes = ('IFVTurret', 'Turret', 'CommanderSight', 'GunnerSight', 'Missile', 'Smoke', 'Mantlet', 'Antenna')
    gun_names = ('CannonBreech', 'CannonTube', 'CannonMuzzle', 'MuzzleBrake', 'CoaxMG')
    for o in bpy.data.objects:
        if o.type != 'MESH' or o.name == 'Ground':
            continue
        if o.name in gun_names:
            gi.append(o)
        elif any(o.name.startswith(p) for p in turret_prefixes):
            ti.append(o)
        else:
            hi.append(o)

    normalize_and_export_vehicle(
        "ifv.glb",
        hi, ti, gi,
        turret_pivot_b=(0.05, 0.08, 1.88),
        gun_pivot_b=(0.93, 0.10, 2.08),
        muzzle_b=(2.62, 0.10, 2.08),
        base_origin_b=(0, 0, 0),
        base_rot_z_deg=0.0,
        decimate_hull=0.85,
        decimate_turret=1.0,
        camo_mode='olive',
    )


def export_spm():
    print("\n=== EXPORTING 120MM SELF-PROPELLED MORTAR (SPM) ===")
    bpy.ops.wm.open_mainfile(filepath=os.path.join(HOME, "self-propelled-mortar", "self_propelled_mortar.blend"))
    # Reset preview gun elevation to 0 deg so Three.js drives live high-angle mortar elevation cleanly!
    gun_p = bpy.data.objects.get('GunPivot')
    tur_p = bpy.data.objects.get('TurretPivot')
    muz_p = bpy.data.objects.get('MuzzleTip')
    if gun_p:
        gun_p.rotation_euler = (0.0, 0.0, 0.0)
    if tur_p:
        tur_p.rotation_euler = (0.0, 0.0, 0.0)
    bpy.context.view_layer.update()

    h_objs, t_objs, g_objs = [], [], []
    for o in bpy.data.objects:
        if o.type != 'MESH' or o.name == 'Ground':
            continue
        p = o.parent.name if o.parent else ''
        if p == 'GunPivot':
            g_objs.append(o)
        elif p == 'TurretPivot':
            t_objs.append(o)
        else:
            h_objs.append(o)

    normalize_and_export_vehicle(
        "spm.glb",
        h_objs, t_objs, g_objs,
        turret_pivot_b=tur_p.matrix_world.translation.copy(),
        gun_pivot_b=gun_p.matrix_world.translation.copy(),
        muzzle_b=muz_p.matrix_world.translation.copy(),
        base_origin_b=(0, 0, 0),
        base_rot_z_deg=0.0,
        decimate_hull=1.0,
        decimate_turret=1.0,
        camo_mode='desert_artillery',
    )


if __name__ == '__main__':
    import sys
    if '--only-spm' in sys.argv:
        export_spm()
    else:
        export_map()
        export_mbt_and_6x6_from_map()
        export_8x8_and_ifv()
        export_spm()
    print("\nALL EXPORTS COMPLETED SUCCESSFULLY.")
