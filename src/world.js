import { seat, makeHeight } from './terrain.js';
import * as THREE from 'three';
import { buildRealisticVegetation } from './foliage.js';

/**
 * Tong'an Jiayuan 3D World:
 * - Instanced foliage (Avenue trees, Garden trees, Hedges in 4 tiny draw calls)
 * - Exact OBB building collision + sliding physics + ray-OBB line-of-sight
 * - Interactive destructible urban props (SE Entrance Gate, guardrails, lamps, retail stalls, barricades)
 * - Road waypoints for enemy AI navigation & safe spawning
 */
export class GameWorld {
  constructor(scene, worldData, castTreeShadows = true, height = makeHeight(!!worldData.riverBarrier)) {
    this.height = height;
    this.scene = scene;
    this.data = worldData;
    this.castTreeShadows = castTreeShadows;
    this.obbs = (worldData.obbs || []).map((b) => ({
      ...b,
      base: height(b.cx,b.cz),
      cos: Math.cos(b.angle),
      sin: Math.sin(b.angle),
    }));
    this.bounds = worldData.bounds || { minX: -260, maxX: 390, minZ: -300, maxZ: 340 };
    this.destructibles = [];
    this.destructGroup = new THREE.Group();
    this.destructGroup.name = 'Destructibles';
    this.scene.add(this.destructGroup);

    // Use map-defined waypoints when available (Kyiv suburb), else Tong'an Jiayuan defaults
    if (Array.isArray(worldData.waypoints) && worldData.waypoints.length > 0) {
      this.waypoints = worldData.waypoints.map(([x, z]) => new THREE.Vector3(x, 0, z));
    } else {
      this.waypoints = [
        new THREE.Vector3(127, 0, 164),   // SE Entrance junction on 后湖大道
        new THREE.Vector3(76, 0, 194),    // Houhu Ave mid-east
        new THREE.Vector3(12, 0, 232),    // Houhu Ave front of Retail strip
        new THREE.Vector3(-60, 0, 276),   // Houhu Ave mid-west
        new THREE.Vector3(-135, 0, 322),  // Houhu Ave west
        new THREE.Vector3(215, 0, 118),   // Houhu Ave east
        new THREE.Vector3(315, 0, 72),    // East crossroads
        new THREE.Vector3(346, 0, -24),   // East avenue mid
        new THREE.Vector3(368, 0, -110),  // East avenue north
        new THREE.Vector3(78, 0, 92),     // Inside SE entrance lane
        new THREE.Vector3(18, 0, 132),    // Inside south lane
        new THREE.Vector3(-42, 0, 152),   // Inside courtyard plaza east
        new THREE.Vector3(-118, 0, 158),  // South garden roundabout
        new THREE.Vector3(-102, 0, 93),   // Fountain roundabout
      ];
    }

    this._buildInstancedFoliage();
    this.resetDestructibles();
    this._buildNavGrid();
  }

  _buildInstancedFoliage() {
    this.foliage = buildRealisticVegetation(this.scene, this.data, this.castTreeShadows, this.height);
  }

  update(dt) {
    this.foliage?.update(dt);
  }

  dispose() {
    this.foliage?.dispose();
    while (this.destructGroup.children.length > 0) {
      const ch = this.destructGroup.children[0];
      this.destructGroup.remove(ch);
      ch.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) {
          if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose());
          else o.material.dispose();
        }
      });
    }
    this.scene.remove(this.destructGroup);
  }

  resetDestructibles() {
    // Clear existing meshes cleanly
    while (this.destructGroup.children.length > 0) {
      const ch = this.destructGroup.children[0];
      this.destructGroup.remove(ch);
      ch.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) {
          if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose());
          else o.material.dispose();
        }
      });
    }
    this.destructibles = [];

    const addProp = ({ id, name, x, z, radius, hp, ramMass, color, sound, buildMesh, debrisCount = 10, angle = 0 }) => {
      const group = buildMesh();
      seat(group, this.height, x, z, angle, 0.12);
      this.destructGroup.add(group);
      this.destructibles.push({
        id,
        name,
        x,
        z,
        radius,
        hp,
        maxHp: hp,
        ramMass,
        color,
        sound,
        debrisCount,
        mesh: group,
        destroyed: false,
      });
    };

    const concreteMat = () => new THREE.MeshLambertMaterial({ color: 0xb8b2a6 });
    const slateMat = () => new THREE.MeshLambertMaterial({ color: 0x4b5563 });
    const redMat = () => new THREE.MeshLambertMaterial({ color: 0xdc2626 });
    const steelMat = () => new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.65, roughness: 0.35 });
    const brickMat = () => new THREE.MeshLambertMaterial({ color: 0xa65d47 });
    const awningMat = () => new THREE.MeshLambertMaterial({ color: 0xd97706 });
    const glassMat = () => new THREE.MeshStandardMaterial({ color: 0x38bdf8, metalness: 0.2, roughness: 0.15, transparent: true, opacity: 0.72 });

    const buildGateMesh = () => {
      const g = new THREE.Group();
      const pL = new THREE.Mesh(new THREE.BoxGeometry(1.5, 4.8, 1.5), concreteMat());
      pL.position.set(-4.8, 2.4, 0);
      const pR = new THREE.Mesh(new THREE.BoxGeometry(1.5, 4.8, 1.5), concreteMat());
      pR.position.set(4.8, 2.4, 0);
      const canopy = new THREE.Mesh(new THREE.BoxGeometry(12.2, 0.9, 2.8), slateMat());
      canopy.position.set(0, 5.1, 0);
      const boom = new THREE.Mesh(new THREE.BoxGeometry(8.2, 0.22, 0.22), redMat());
      boom.position.set(0, 1.15, 0.5);
      const booth = new THREE.Mesh(new THREE.BoxGeometry(2.2, 2.6, 2.0), glassMat());
      booth.position.set(-2.5, 1.3, 0);
      g.add(pL, pR, canopy, boom, booth);
      return g;
    };

    const buildBarricadeMesh = () => {
      const g = new THREE.Group();
      for (let k = -1; k <= 1; k++) {
        const blk = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.15, 0.85), concreteMat());
        blk.position.set(k * 2.0, 0.58, 0);
        const stripe = new THREE.Mesh(new THREE.BoxGeometry(1.82, 0.24, 0.88), redMat());
        stripe.position.set(k * 2.0, 0.92, 0);
        g.add(blk, stripe);
      }
      return g;
    };

    const buildLampMesh = () => {
      const g = new THREE.Group();
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.18, 7.2, 6), steelMat());
      pole.position.set(0, 3.6, 0);
      const arm = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.14, 0.14), steelMat());
      arm.position.set(1.0, 7.1, 0);
      const head = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.2, 0.35), new THREE.MeshBasicMaterial({ color: 0xfef08a }));
      head.position.set(1.9, 6.96, 0);
      g.add(pole, arm, head);
      return g;
    };

    const buildRetailMesh = () => {
      const g = new THREE.Group();
      const wall = new THREE.Mesh(new THREE.BoxGeometry(7.2, 3.6, 1.4), brickMat());
      wall.position.set(0, 1.8, -0.8);
      const glass = new THREE.Mesh(new THREE.BoxGeometry(6.6, 2.8, 0.25), glassMat());
      glass.position.set(0, 1.45, 0.45);
      const awning = new THREE.Mesh(new THREE.BoxGeometry(7.8, 0.35, 3.2), awningMat());
      awning.position.set(0, 3.65, 0.8);
      awning.rotation.x = 0.18;
      g.add(wall, glass, awning);
      return g;
    };

    const buildBrickWallMesh = () => {
      const g = new THREE.Group();
      const w = new THREE.Mesh(new THREE.BoxGeometry(7.0, 1.9, 0.7), brickMat());
      w.position.set(0, 0.95, 0);
      const cap = new THREE.Mesh(new THREE.BoxGeometry(7.3, 0.24, 0.95), concreteMat());
      cap.position.set(0, 1.98, 0);
      g.add(w, cap);
      return g;
    };

    // If map JSON defines custom destructiblesSpec (e.g. Kyiv Suburb bridgehead & village), spawn those!
    if (Array.isArray(this.data.destructiblesSpec) && this.data.destructiblesSpec.length > 0) {
      for (const spec of this.data.destructiblesSpec) {
        if (spec.kind === 'gate') {
          addProp({ id: spec.id, name: spec.name, x: spec.x, z: spec.z, radius: 5.5, hp: 260, ramMass: 18, color: 0xb8b2a6, sound: 'ramming_gate_collapse', debrisCount: 18, angle: spec.angle || 0, buildMesh: buildGateMesh });
        } else if (spec.kind === 'barricade') {
          addProp({ id: spec.id, name: spec.name, x: spec.x, z: spec.z, radius: 3.1, hp: 150, ramMass: 15, color: 0x9ca3af, sound: 'building_hit_collapse', debrisCount: 10, angle: spec.angle || 0, buildMesh: buildBarricadeMesh });
        } else if (spec.kind === 'lamp') {
          addProp({ id: spec.id, name: spec.name, x: spec.x, z: spec.z, radius: 1.5, hp: 55, ramMass: 8, color: 0x64748b, sound: 'ramming_gate_collapse', debrisCount: 6, angle: spec.angle || 0, buildMesh: buildLampMesh });
        } else if (spec.kind === 'retail') {
          addProp({ id: spec.id, name: spec.name, x: spec.x, z: spec.z, radius: 4.5, hp: 210, ramMass: 24, color: 0xc87958, sound: 'building_hit_collapse', debrisCount: 16, angle: spec.angle || 0, buildMesh: buildRetailMesh });
        } else if (spec.kind === 'brickwall') {
          addProp({ id: spec.id, name: spec.name, x: spec.x, z: spec.z, radius: 3.6, hp: 170, ramMass: 20, color: 0xa65d47, sound: 'building_hit_collapse', debrisCount: 12, angle: spec.angle || 0, buildMesh: buildBrickWallMesh });
        }
      }
      return;
    }

    // Default Tong'an Jiayuan destructibles
    const gateAngle = 0.56;
    addProp({
      id: 'se_gate',
      name: '小区东南门道闸门楼',
      x: 112,
      z: 144,
      radius: 5.5,
      hp: 260,
      ramMass: 18,
      color: 0xb8b2a6,
      sound: 'ramming_gate_collapse',
      debrisCount: 18,
      angle: gateAngle,
      buildMesh: buildGateMesh,
    });

    // 2. Roadside Concrete & Steel Barricades along Houhu Avenue (后湖大道掩体路障)
    const barricades = [
      [94, 182, 0.54],
      [54, 206, 0.54],
      [14, 228, 0.54],
      [-28, 254, 0.54],
      [168, 140, 0.48],
      [234, 108, 0.45],
      [286, 84, 0.45],
      [62, 114, -0.9],
      [-64, 154, 0.2],
    ];
    barricades.forEach(([x, z, ang], i) => {
      addProp({
        id: `barricade_${i}`,
        name: '混凝土路障与护栏',
        x,
        z,
        radius: 3.1,
        hp: 150,
        ramMass: 15,
        color: 0x9ca3af,
        sound: 'building_hit_collapse',
        debrisCount: 10,
        angle: ang,
        buildMesh: buildBarricadeMesh,
      });
    });

    // 3. Urban Streetlamps along Houhu Avenue (可撞断路灯)
    const lamps = [
      [138, 168],
      [88, 198],
      [38, 226],
      [-12, 256],
      [-66, 288],
      [194, 138],
      [252, 110],
      [310, 82],
    ];
    lamps.forEach(([x, z], i) => {
      addProp({
        id: `lamp_${i}`,
        name: '城市路灯杆',
        x,
        z,
        radius: 1.5,
        hp: 55,
        ramMass: 8,
        color: 0x64748b,
        sound: 'ramming_gate_collapse',
        debrisCount: 6,
        buildMesh: buildLampMesh,
      });
    });

    // 4. Destructible Retail Storefront Canopies & Glass Pavilions (沿街商铺棚架与玻璃展亭)
    const stalls = [
      [82, 144, 0.54],
      [48, 164, 0.54],
      [10, 186, 0.54],
      [-28, 208, 0.54],
    ];
    stalls.forEach(([x, z, ang], i) => {
      addProp({
        id: `retail_bay_${i}`,
        name: '临街商铺雨棚与玻璃幕墙',
        x,
        z,
        radius: 4.5,
        hp: 220,
        ramMass: 28,
        color: 0xc87958,
        sound: 'building_hit_collapse',
        debrisCount: 16,
        angle: ang,
        buildMesh: buildRetailMesh,
      });
    });

    // 5. Low Brick Courtyard Walls (小区红砖矮墙)
    const walls = [
      [102, 122, -0.5],
      [34, 152, 0.52],
      [-86, 178, 0.48],
      [158, 120, 0.45],
    ];
    walls.forEach(([x, z, ang], i) => {
      addProp({
        id: `brickwall_${i}`,
        name: '小区砖砌矮墙',
        x,
        z,
        radius: 3.6,
        hp: 170,
        ramMass: 20,
        color: 0xa65d47,
        sound: 'building_hit_collapse',
        debrisCount: 12,
        angle: ang,
        buildMesh: buildBrickWallMesh,
      });
    });
  }

  /**
   * Resolve circle vs all building OBBs + playable map bounds + Huangxiao River barrier.
   * Returns { x, z, hitWall }.
   */
  resolveVehiclePosition(x, z, radius) {
    let nx = Math.max(this.bounds.minX + 10, Math.min(this.bounds.maxX - 10, x));
    let nz = Math.max(this.bounds.minZ + 10, Math.min(this.bounds.maxZ - 10, z));
    let hitWall = nx !== x || nz !== z;

    // River barrier: Kyiv Irpin River (vertical band with 2 passable bridges!) vs Tong'an Jiayuan Huangxiao River
    const rb = this.data.riverBarrier;
    if (rb && rb.type === 'verticalBand') {
      const onBridge = (rb.bridges || []).some((br) => nz >= br.zMin && nz <= br.zMax);
      if (!onBridge && nx > rb.xMin - radius && nx < rb.xMax + radius) {
        const midX = (rb.xMin + rb.xMax) * 0.5;
        if (nx < midX) nx = rb.xMin - radius;
        else nx = rb.xMax + radius;
        hitWall = true;
      }
    } else {
      const riverPlane = nx + nz;
      if (riverPlane < -248) {
        const push = (-248 - riverPlane) * 0.5;
        nx += push;
        nz += push;
        hitWall = true;
      }
    }

    // Building OBB circle-box pushout (2 iterations for crisp corners)
    for (let iter = 0; iter < 2; iter++) {
      for (let i = 0; i < this.obbs.length; i++) {
        const b = this.obbs[i];
        const dx = nx - b.cx;
        const dz = nz - b.cz;
        // Fast bounding-sphere reject
        const maxR = b.hw + b.hd + radius;
        if (Math.abs(dx) > maxR || Math.abs(dz) > maxR) continue;

        // Transform into OBB local frame
        const lx = dx * b.cos + dz * b.sin;
        const lz = -dx * b.sin + dz * b.cos;

        const clx = Math.max(-b.hw, Math.min(b.hw, lx));
        const clz = Math.max(-b.hd, Math.min(b.hd, lz));
        const ox = lx - clx;
        const oz = lz - clz;
        const distSq = ox * ox + oz * oz;

        if (distSq < radius * radius) {
          let pushLx = 0;
          let pushLz = 0;
          if (distSq > 1e-6) {
            const dist = Math.sqrt(distSq);
            const pen = radius - dist;
            pushLx = (ox / dist) * pen;
            pushLz = (oz / dist) * pen;
          } else {
            // Inside box: push out along shallowest axis
            const penX = b.hw - Math.abs(lx);
            const penZ = b.hd - Math.abs(lz);
            if (penX < penZ) {
              pushLx = (lx >= 0 ? 1 : -1) * (penX + radius);
            } else {
              pushLz = (lz >= 0 ? 1 : -1) * (penZ + radius);
            }
          }
          // Rotate push back to world frame
          nx += pushLx * b.cos - pushLz * b.sin;
          nz += pushLx * b.sin + pushLz * b.cos;
          hitWall = true;
        }
      }
    }

    return { x: nx, z: nz, hitWall };
  }

  /**
   * Check whether a 3D point hits any building OBB (for shells & line-of-sight).
   */
  hitsBuilding(x, y, z, pad = 0.25) {
    for (let i = 0; i < this.obbs.length; i++) {
      const b = this.obbs[i];
      if (y > b.base + b.h + 0.5) continue;
      const dx = x - b.cx;
      const dz = z - b.cz;
      const maxR = b.hw + b.hd + pad;
      if (Math.abs(dx) > maxR || Math.abs(dz) > maxR) continue;
      const lx = dx * b.cos + dz * b.sin;
      const lz = -dx * b.sin + dz * b.cos;
      if (Math.abs(lx) <= b.hw + pad && Math.abs(lz) <= b.hd + pad) {
        return b;
      }
    }
    return null;
  }

  hasLineOfSight(ax, az, bx, bz, y = 2.1) {
    const dx = bx - ax;
    const dz = bz - az;
    const dist = Math.hypot(dx, dz);
    const steps = Math.max(2, Math.ceil(dist / 3));
    const start = this.height(ax,az) + y, end = this.height(bx,bz) + 1.5;
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const x = ax + dx*t, z = az + dz*t, level = start + (end-start)*t;
      if (level <= this.height(x,z) + 0.16 || this.hitsBuilding(x, level, z, -0.2)) {
        return false;
      }
    }
    return true;
  }

  isClearSpawn(x, z, radius = 4.2) {
    const res = this.resolveVehiclePosition(x, z, radius);
    return !res.hitWall;
  }

  /**
   * Check whether a 2D point is blocked by map bounds, river barrier (excluding bridges),
   * or any building OBB inflated by `pad`.
   */
  isPointBlocked(x, z, pad = 3.6) {
    if (
      x < this.bounds.minX + 10 ||
      x > this.bounds.maxX - 10 ||
      z < this.bounds.minZ + 10 ||
      z > this.bounds.maxZ - 10
    ) {
      return true;
    }

    const rb = this.data.riverBarrier;
    if (rb && rb.type === 'verticalBand') {
      const onBridge = (rb.bridges || []).some((br) => z >= br.zMin + 1.5 && z <= br.zMax - 1.5);
      if (!onBridge && x > rb.xMin - pad && x < rb.xMax + pad) {
        return true;
      }
    } else if (x + z < -248 + pad * 1.4) {
      return true;
    }

    for (let i = 0; i < this.obbs.length; i++) {
      const b = this.obbs[i];
      const dx = x - b.cx;
      const dz = z - b.cz;
      const maxR = b.hw + b.hd + pad;
      if (Math.abs(dx) > maxR || Math.abs(dz) > maxR) continue;
      const lx = dx * b.cos + dz * b.sin;
      const lz = -dx * b.sin + dz * b.cos;
      if (Math.abs(lx) <= b.hw + pad && Math.abs(lz) <= b.hd + pad) {
        return true;
      }
    }
    return false;
  }

  /**
   * Continuous swept-segment check ensuring a vehicle of radius `pad` can drive straight
   * from (ax, az) to (bx, bz) without clipping any building OBB or river bank.
   */
  isSegmentClear(ax, az, bx, bz, pad = 3.5) {
    const dx = bx - ax;
    const dz = bz - az;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.5) return !this.isPointBlocked(bx, bz, pad);
    const steps = Math.max(2, Math.ceil(dist / 2.5));
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      if (this.isPointBlocked(ax + dx * t, az + dz * t, pad)) {
        return false;
      }
    }
    return true;
  }

  /**
   * Bake a fast 5m x 5m 2D navigation grid + soft wall-clearance cost field.
   * Takes ~4ms once per map load and enables sub-millisecond A* routing around all buildings & rivers!
   */
  _buildNavGrid() {
    const cell = 5.0;
    const minX = this.bounds.minX;
    const minZ = this.bounds.minZ;
    const cols = Math.ceil((this.bounds.maxX - minX) / cell);
    const rows = Math.ceil((this.bounds.maxZ - minZ) / cell);
    const total = cols * rows;

    const walkable = new Uint8Array(total);
    const penalty = new Float32Array(total);

    for (let r = 0; r < rows; r++) {
      const wz = minZ + (r + 0.5) * cell;
      for (let c = 0; c < cols; c++) {
        const wx = minX + (c + 0.5) * cell;
        const idx = r * cols + c;
        if (this.isPointBlocked(wx, wz, 4.0)) {
          walkable[idx] = 0;
        } else {
          walkable[idx] = 1;
          // Soft clearance preference: hug open avenues & courtyards rather than scraping building corners
          if (this.isPointBlocked(wx, wz, 7.2)) {
            penalty[idx] = 2.6;
          } else if (this.isPointBlocked(wx, wz, 10.2)) {
            penalty[idx] = 0.7;
          }
        }
      }
    }

    this.nav = {
      cell,
      minX,
      minZ,
      cols,
      rows,
      total,
      walkable,
      penalty,
      gScore: new Float32Array(total),
      cameFrom: new Int32Array(total),
      closed: new Uint8Array(total),
      stamp: new Uint32Array(total),
      runId: 0,
    };
  }

  _worldToCell(x, z) {
    const n = this.nav;
    const c = Math.max(0, Math.min(n.cols - 1, Math.floor((x - n.minX) / n.cell)));
    const r = Math.max(0, Math.min(n.rows - 1, Math.floor((z - n.minZ) / n.cell)));
    return [c, r];
  }

  _cellToWorld(c, r) {
    const n = this.nav;
    return {
      x: n.minX + (c + 0.5) * n.cell,
      z: n.minZ + (r + 0.5) * n.cell,
    };
  }

  _findNearestWalkableCell(sc, sr, maxRadius = 14) {
    const n = this.nav;
    if (n.walkable[sr * n.cols + sc]) return [sc, sr];
    let best = null;
    let bestD2 = 1e9;
    for (let rad = 1; rad <= maxRadius; rad++) {
      for (let dr = -rad; dr <= rad; dr++) {
        const r = sr + dr;
        if (r < 0 || r >= n.rows) continue;
        for (let dc = -rad; dc <= rad; dc++) {
          if (Math.abs(dr) !== rad && Math.abs(dc) !== rad) continue;
          const c = sc + dc;
          if (c < 0 || c >= n.cols) continue;
          if (n.walkable[r * n.cols + c]) {
            const d2 = dc * dc + dr * dr;
            if (d2 < bestD2) {
              bestD2 = d2;
              best = [c, r];
            }
          }
        }
      }
      if (best) return best;
    }
    return null;
  }

  /**
   * Compute an obstacle-free, string-pulled smooth path from (sx, sz) to (gx, gz).
   * Automatically routes around all building OBBs & across Irpin River bridges!
   */
  findPath(sx, sz, gx, gz, pad = 3.5) {
    // 1. Resolve target out of any building footprint first
    const resolvedGoal = this.resolveVehiclePosition(gx, gz, pad + 0.4);
    const fx = resolvedGoal.x;
    const fz = resolvedGoal.z;

    // 2. Fast path: if straight line is completely obstacle-free, go direct!
    if (this.isSegmentClear(sx, sz, fx, fz, pad)) {
      return [{ x: fx, z: fz }];
    }

    const n = this.nav;
    if (!n) return [{ x: fx, z: fz }];

    const startCell = this._findNearestWalkableCell(...this._worldToCell(sx, sz));
    const goalCell = this._findNearestWalkableCell(...this._worldToCell(fx, fz));
    if (!startCell || !goalCell) return [{ x: fx, z: fz }];

    const [sc, sr] = startCell;
    const [gc, gr] = goalCell;
    const startIdx = sr * n.cols + sc;
    const goalIdx = gr * n.cols + gc;

    if (startIdx === goalIdx) {
      return [{ x: fx, z: fz }];
    }

    // Increment stamp instead of zeroing large typed arrays on every search!
    n.runId++;
    if (n.runId >= 0xfffffffe) {
      n.stamp.fill(0);
      n.runId = 1;
    }
    const run = n.runId;
    const { cols, rows, walkable, penalty, gScore, cameFrom, closed, stamp } = n;

    // Lightweight inline binary min-heap on [idx, fScore]
    const heapIdx = [];
    const heapF = [];
    const heapPush = (idx, f) => {
      let i = heapIdx.length;
      heapIdx.push(idx);
      heapF.push(f);
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (heapF[p] <= f) break;
        heapIdx[i] = heapIdx[p];
        heapF[i] = heapF[p];
        i = p;
      }
      heapIdx[i] = idx;
      heapF[i] = f;
    };
    const heapPop = () => {
      const top = heapIdx[0];
      const lastIdx = heapIdx.pop();
      const lastF = heapF.pop();
      const len = heapIdx.length;
      if (len > 0) {
        let i = 0;
        while (true) {
          let l = (i << 1) + 1;
          if (l >= len) break;
          let s = l;
          const r = l + 1;
          if (r < len && heapF[r] < heapF[l]) s = r;
          if (lastF <= heapF[s]) break;
          heapIdx[i] = heapIdx[s];
          heapF[i] = heapF[s];
          i = s;
        }
        heapIdx[i] = lastIdx;
        heapF[i] = lastF;
      }
      return top;
    };

    const octile = (c, r) => {
      const dx = Math.abs(c - gc);
      const dz = Math.abs(r - gr);
      return (dx + dz) + (1.41421356 - 2) * Math.min(dx, dz);
    };

    stamp[startIdx] = run;
    gScore[startIdx] = 0;
    cameFrom[startIdx] = -1;
    closed[startIdx] = 0;
    heapPush(startIdx, octile(sc, sr));

    // 8-connected directions (dc, dr, stepCost)
    const dirs = [
      [1, 0, 1.0],
      [-1, 0, 1.0],
      [0, 1, 1.0],
      [0, -1, 1.0],
      [1, 1, 1.41421356],
      [1, -1, 1.41421356],
      [-1, 1, 1.41421356],
      [-1, -1, 1.41421356],
    ];

    let found = false;
    let bestClosestIdx = startIdx;
    let bestClosestH = octile(sc, sr);
    let expansions = 0;
    const maxExpansions = 4200;

    while (heapIdx.length > 0 && expansions < maxExpansions) {
      const cur = heapPop();
      if (stamp[cur] === run && closed[cur]) continue;
      closed[cur] = 1;
      expansions++;

      if (cur === goalIdx) {
        found = true;
        break;
      }

      const cc = cur % cols;
      const cr = (cur / cols) | 0;
      const curG = gScore[cur];

      for (let d = 0; d < 8; d++) {
        const dc = dirs[d][0];
        const dr = dirs[d][1];
        const nc = cc + dc;
        const nr = cr + dr;
        if (nc < 0 || nc >= cols || nr < 0 || nr >= rows) continue;
        const nIdx = nr * cols + nc;
        if (!walkable[nIdx]) continue;
        // Prevent diagonal corner-cutting across building edges!
        if (dc !== 0 && dr !== 0) {
          if (!walkable[cr * cols + nc] || !walkable[nr * cols + cc]) continue;
        }
        if (stamp[nIdx] === run && closed[nIdx]) continue;

        const tentativeG = curG + dirs[d][2] + penalty[nIdx] * 0.28;
        if (stamp[nIdx] !== run || tentativeG < gScore[nIdx]) {
          stamp[nIdx] = run;
          closed[nIdx] = 0;
          gScore[nIdx] = tentativeG;
          cameFrom[nIdx] = cur;
          const h = octile(nc, nr);
          if (h < bestClosestH) {
            bestClosestH = h;
            bestClosestIdx = nIdx;
          }
          heapPush(nIdx, tentativeG + h * 1.04);
        }
      }
    }

    // Reconstruct raw cell path (gracefully fall back to closest reachable cell if goal is walled off)
    const endIdx = found ? goalIdx : bestClosestIdx;
    const raw = [];
    let cur = endIdx;
    while (cur !== -1 && cur !== startIdx) {
      const cc = cur % cols;
      const cr = (cur / cols) | 0;
      raw.push(this._cellToWorld(cc, cr));
      cur = cameFrom[cur];
    }
    raw.reverse();

    if (found) {
      if (raw.length > 0) raw[raw.length - 1] = { x: fx, z: fz };
      else raw.push({ x: fx, z: fz });
    }
    if (raw.length === 0) return [{ x: fx, z: fz }];

    // 3. String-pulling (greedy LOS funnel smoothing) for sleek natural RTS vehicle routes!
    const smooth = [];
    let anchorX = sx;
    let anchorZ = sz;
    let cursor = 0;
    const smoothPad = pad + 0.25;

    while (cursor < raw.length) {
      // Find the furthest point along `raw` directly reachable without clipping any building!
      let furthest = cursor;
      for (let j = raw.length - 1; j > cursor; j--) {
        if (this.isSegmentClear(anchorX, anchorZ, raw[j].x, raw[j].z, smoothPad)) {
          furthest = j;
          break;
        }
      }
      const nextPt = raw[furthest];
      smooth.push(nextPt);
      anchorX = nextPt.x;
      anchorZ = nextPt.z;
      cursor = furthest + 1;
    }

    return smooth;
  }
}
