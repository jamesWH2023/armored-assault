import { seat, makeHeight } from './terrain.js';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { buildRealisticVegetation } from './foliage.js';

function buildingLabel(b) {
  if ((b.id || '').startsWith('depot')) return '仓储厂房';
  if (b.kind === 'retail') return b.h >= 10 ? '临街商铺楼' : '郊区民宅';
  return '住宅楼';
}

function buildingHp(b) {
  const area = (b.hw || 6) * (b.hd || 6);
  const floors = b.floors || Math.max(1, Math.round((b.h || 9) / 3));
  if (b.kind === 'retail' || (b.h || 0) < 12) return Math.round(240 + area * 1.4 + floors * 28);
  return Math.round(420 + area * 1.8 + floors * 52);
}

function interiorStyle(b) {
  const id = b.id || '';
  if (id.startsWith('depot')) return 'depot';
  if (id.startsWith('cottage') || (b.kind === 'retail' && (b.h || 0) < 10)) return 'cottage';
  if (b.kind === 'retail') return 'retail';
  return 'residential';
}

function obbWorld(b, lx, y, lz) {
  return {
    x: b.cx + lx * b.cos - lz * b.sin,
    y,
    z: b.cz + lx * b.sin + lz * b.cos,
  };
}

function obbYaw(b) {
  return -b.angle;
}

function mergeBoxes(boxes) {
  if (!boxes.length) return null;
  const geos = [];
  for (const box of boxes) {
    const geo = new THREE.BoxGeometry(box.w, box.h, box.d);
    const quat = new THREE.Quaternion().setFromEuler(new THREE.Euler(box.rx || 0, box.yaw || 0, box.rz || 0, 'YXZ'));
    const mat = new THREE.Matrix4().compose(
      new THREE.Vector3(box.x, box.y, box.z),
      quat,
      new THREE.Vector3(1, 1, 1),
    );
    geo.applyMatrix4(mat);
    geos.push(geo);
  }
  const merged = mergeGeometries(geos, false);
  for (const geo of geos) geo.dispose();
  return merged;
}

function makeRng(seed) {
  let s = (seed * 1664525 + 1013904223) >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function isBuildingSurface(obj) {
  if (!obj?.isMesh || obj.material?.name === 'Paving') return false;
  let node = obj;
  while (node) {
    if ((node.name || '').includes('Buildings')) return true;
    node = node.parent;
  }
  return false;
}

function isWindowMaterial(mat) {
  const name = mat?.name || '';
  return name === 'Glazing' || name === 'Window';
}

function ensureIndexed(geo) {
  if (geo.index) return;
  const count = geo.attributes.position.count;
  const idx = count > 65535 ? new Uint32Array(count) : new Uint16Array(count);
  for (let i = 0; i < count; i++) idx[i] = i;
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
}

function assignTriangleObb(ax, az, bx, bz, cx, cz, obbs) {
  const x = (ax + bx + cx) / 3;
  const z = (az + bz + cz) / 3;
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < obbs.length; i++) {
    const b = obbs[i];
    const dx = x - b.cx;
    const dz = z - b.cz;
    const lx = dx * b.cos + dz * b.sin;
    const lz = -dx * b.sin + dz * b.cos;
    const ox = Math.max(0, Math.abs(lx) - b.hw);
    const oz = Math.max(0, Math.abs(lz) - b.hd);
    const d = ox * ox + oz * oz;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

function rayHitsObb(ray, b) {
  const ox = ray.origin.x - b.cx;
  const oz = ray.origin.z - b.cz;
  const lx = ox * b.cos + oz * b.sin;
  const lz = -ox * b.sin + oz * b.cos;
  const dx = ray.direction.x * b.cos + ray.direction.z * b.sin;
  const dz = -ray.direction.x * b.sin + ray.direction.z * b.cos;
  let tmin = 0;
  let tmax = Infinity;
  const slabs = [
    [lx, dx, -b.hw, b.hw],
    [ray.origin.y, ray.direction.y, b.base, b.base + b.h],
    [lz, dz, -b.hd, b.hd],
  ];
  for (const [o, d, min, max] of slabs) {
    if (Math.abs(d) < 1e-8) {
      if (o < min || o > max) return null;
      continue;
    }
    let t1 = (min - o) / d;
    let t2 = (max - o) / d;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return null;
  }
  return tmin;
}

/**
 * Tong'an Jiayuan 3D World:
 * - Instanced foliage (Avenue trees, Garden trees, Hedges in 4 tiny draw calls)
 * - Exact OBB building collision + sliding physics + ray-OBB line-of-sight
 * - Destructible map buildings plus urban props (gates, lamps, stalls, barricades)
 * - Road waypoints for enemy AI navigation & safe spawning
 */
export class GameWorld {
  constructor(scene, worldData, castTreeShadows = true, height = makeHeight(worldData.terrainProfile || !!worldData.riverBarrier), mapScene = null) {
    this.height = height;
    this.scene = scene;
    this.data = worldData;
    this.castTreeShadows = castTreeShadows;
    this.mapScene = mapScene;
    this.buildingParts = [];
    this.obbs = (worldData.obbs || []).map((b, i) => {
      const hp = buildingHp(b);
      return {
        ...b,
        uid: `${b.id || 'bldg'}_${i}`,
        base: height(b.cx, b.cz),
        cos: Math.cos(b.angle),
        sin: Math.sin(b.angle),
        x: b.cx,
        z: b.cz,
        radius: Math.hypot(b.hw, b.hd),
        hp,
        maxHp: hp,
        ramMass: 999,
        color: b.kind === 'retail' ? 0xc4a484 : 0xb7b1a6,
        sound: 'building_hit_collapse',
        debrisCount: Math.min(22, 10 + Math.round((b.floors || 4) * 0.4)),
        name: buildingLabel(b),
        isBuilding: true,
        destroyed: false,
        collapsing: false,
        collapseT: 0,
        collapseDur: 1.7,
        hits: 0,
        removedCount: 0,
        triCount: 0,
        obbIndex: i,
        chunks: [],
        rubble: null,
        ruinObstacles: null,
        interior: null,
        innerTiles: null,
        lastHit: null,
      };
    });
    this.bounds = worldData.bounds || { minX: -260, maxX: 390, minZ: -300, maxZ: 340 };
    this.destructibles = [];
    this.destructGroup = new THREE.Group();
    this.destructGroup.name = 'Destructibles';
    this.scene.add(this.destructGroup);
    this.rubbleGroup = new THREE.Group();
    this.rubbleGroup.name = 'BuildingRubble';
    this.scene.add(this.rubbleGroup);
    this.chunkGroup = new THREE.Group();
    this.chunkGroup.name = 'BuildingChunks';
    this.scene.add(this.chunkGroup);
    this.interiorGroup = new THREE.Group();
    this.interiorGroup.name = 'BuildingInteriors';
    this.scene.add(this.interiorGroup);
    this.collapseFinished = [];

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
    if (mapScene) this.bindBuildingMeshes(mapScene);
  }

  _buildInstancedFoliage() {
    this.foliage = buildRealisticVegetation(this.scene, this.data, this.castTreeShadows, this.height);
  }

  update(dt) {
    this.foliage?.update(dt);
    return this._updateBuildingPhysics(dt);
  }

  dispose() {
    this.restoreBuildingMeshes();
    this._clearChunks();
    this._clearRubble();
    this._clearInteriors();
    this._disposeInteriorMats();
    this._disposeRuinMats();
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
    this.scene.remove(this.rubbleGroup);
    this.scene.remove(this.chunkGroup);
    this.scene.remove(this.interiorGroup);
  }

  bindBuildingMeshes(mapScene) {
    this.restoreBuildingMeshes();
    this.mapScene = mapScene;
    this.buildingParts = [];
    if (!mapScene || this.obbs.length === 0) return;
    mapScene.updateMatrixWorld(true);
    const vertex = new THREE.Vector3();
    mapScene.traverse((obj) => {
      if (!isBuildingSurface(obj) || !obj.geometry?.attributes?.position) return;
      const geo = obj.geometry;
      ensureIndexed(geo);
      const pos = geo.attributes.position;
      const index = geo.index;
      const originalIndex = index.array.slice();
      const triCount = Math.floor(index.count / 3);
      const triObb = new Uint16Array(triCount);
      const triRemoved = new Uint8Array(triCount);
      const triCx = new Float32Array(triCount);
      const triCy = new Float32Array(triCount);
      const triCz = new Float32Array(triCount);
      for (let t = 0; t < triCount; t++) {
        const ia = index.getX(t * 3);
        const ib = index.getX(t * 3 + 1);
        const ic = index.getX(t * 3 + 2);
        vertex.fromBufferAttribute(pos, ia).applyMatrix4(obj.matrixWorld);
        const ax = vertex.x, ay = vertex.y, az = vertex.z;
        vertex.fromBufferAttribute(pos, ib).applyMatrix4(obj.matrixWorld);
        const bx = vertex.x, by = vertex.y, bz = vertex.z;
        vertex.fromBufferAttribute(pos, ic).applyMatrix4(obj.matrixWorld);
        const cx = vertex.x, cy = vertex.y, cz = vertex.z;
        triObb[t] = assignTriangleObb(ax, az, bx, bz, cx, cz, this.obbs);
        triCx[t] = (ax + bx + cx) / 3;
        triCy[t] = (ay + by + cy) / 3;
        triCz[t] = (az + bz + cz) / 3;
        this.obbs[triObb[t]].triCount++;
      }
      this.buildingParts.push({
        mesh: obj,
        originalIndex,
        triObb,
        triRemoved,
        triCx,
        triCy,
        triCz,
        isWindow: isWindowMaterial(obj.material),
      });
    });
    this.syncBuildingMeshes();
  }

  restoreBuildingMeshes() {
    for (const part of this.buildingParts) {
      part.mesh.geometry.setIndex(Array.from(part.originalIndex));
      part.mesh.geometry.computeBoundingSphere();
    }
    this.buildingParts = [];
  }

  syncBuildingMeshes() {
    for (const part of this.buildingParts) {
      const next = [];
      const { originalIndex, triObb, triRemoved } = part;
      for (let t = 0; t < triObb.length; t++) {
        const obb = this.obbs[triObb[t]];
        if (!obb || obb.destroyed) continue;
        if (triRemoved?.[t]) continue;
        const i = t * 3;
        next.push(originalIndex[i], originalIndex[i + 1], originalIndex[i + 2]);
      }
      part.mesh.geometry.setIndex(next);
      part.mesh.geometry.computeBoundingSphere();
    }
  }

  resetBuildings() {
    this._clearChunks();
    this._clearRubble();
    this._clearInteriors();
    this.collapseFinished = [];
    for (const b of this.obbs) {
      b.hp = b.maxHp;
      b.destroyed = false;
      b.collapsing = false;
      b.collapseT = 0;
      b.hits = 0;
      b.removedCount = 0;
      b.chunks = [];
      b.rubble = null;
      b.ruinObstacles = null;
      b.interior = null;
      b.innerTiles = null;
      b.lastHit = null;
    }
    for (const part of this.buildingParts) part.triRemoved?.fill(0);
    this.syncBuildingMeshes();
    if (this.nav) this._buildNavGrid();
  }

  applyBuildingHit(b, impactPos, amount) {
    if (!b?.isBuilding || b.destroyed || b.collapsing) return;
    b.hits += 1;
    const impactX = impactPos?.x ?? b.cx;
    const impactY = impactPos?.y ?? (b.base + Math.min(6, b.h * 0.32));
    const impactZ = impactPos?.z ?? b.cz;
    let ix = impactX;
    let iy = impactY;
    let iz = impactZ;
    const dmgFrac = Math.min(1, amount / Math.max(1, b.maxHp));
    const radius = THREE.MathUtils.clamp(1.7 + dmgFrac * 8.2 + b.hits * 0.12, 1.9, 6.4);
    const maxRemove = Math.max(8, Math.floor((b.triCount || 24) * 0.4));
    let nearestPart = null;
    let nearestT = -1;
    let nearestD = Infinity;
    for (const part of this.buildingParts) {
      for (let t = 0; t < part.triObb.length; t++) {
        if (part.triObb[t] !== b.obbIndex || part.triRemoved[t]) continue;
        const d = Math.hypot(part.triCx[t] - ix, (part.triCy[t] - iy) * 0.82, part.triCz[t] - iz);
        if (d < nearestD) {
          nearestD = d;
          nearestPart = part;
          nearestT = t;
        }
      }
    }
    if (nearestPart && nearestD > radius * 0.85) {
      ix = nearestPart.triCx[nearestT];
      iy = nearestPart.triCy[nearestT];
      iz = nearestPart.triCz[nearestT];
    }
    const punched = [];
    for (const part of this.buildingParts) {
      for (let t = 0; t < part.triObb.length; t++) {
        if (part.triObb[t] !== b.obbIndex || part.triRemoved[t]) continue;
        const dx = part.triCx[t] - ix;
        const dy = part.triCy[t] - iy;
        const dz = part.triCz[t] - iz;
        const dist = Math.hypot(dx, dy * 0.82, dz);
        const sag = dy < 0 && Math.hypot(dx, dz) < radius * 0.72 && dy > -radius * 1.15;
        if ((dist < radius || sag) && b.removedCount < maxRemove) {
          part.triRemoved[t] = 1;
          b.removedCount++;
          punched.push({ part, t });
        }
      }
    }
    if (b.hp / b.maxHp < 0.48) {
      const roofY = b.base + b.h * 0.72;
      for (const part of this.buildingParts) {
        for (let t = 0; t < part.triObb.length; t++) {
          if (part.triObb[t] !== b.obbIndex || part.triRemoved[t]) continue;
          if (part.triCy[t] < roofY) continue;
          if (Math.hypot(part.triCx[t] - ix, part.triCz[t] - iz) > radius * 1.35) continue;
          if (b.removedCount >= maxRemove) break;
          part.triRemoved[t] = 1;
          b.removedCount++;
          punched.push({ part, t });
        }
      }
    }
    this._spawnFallingChunksFromTris(b, punched, ix, iy, iz, false);
    b.lastHit = { x: impactX, y: impactY, z: impactZ, radius };
    this._revealBuildingInterior(b);
    this.syncBuildingMeshes();
  }

  beginBuildingCollapse(b) {
    if (!b?.isBuilding || b.destroyed || b.collapsing) return;
    b.collapsing = true;
    b.collapseT = 0;
    b.collapseDur = 1.55 + Math.min(1.15, b.h / 68);
    this._shedCollapseTris(b, 0.14);
    this._revealBuildingInterior(b);
    this._syncBuildingInterior(b);
    this.syncBuildingMeshes();
  }

  collapseBuilding(b) {
    this.beginBuildingCollapse(b);
    this._finishBuildingCollapse(b);
  }

  pickBuilding(ray) {
    let best = null;
    let bestT = Infinity;
    for (const b of this.obbs) {
      if (b.destroyed || b.collapsing) continue;
      const t = rayHitsObb(ray, b);
      if (t !== null && t < bestT) {
        bestT = t;
        best = b;
      }
    }
    return best;
  }

  _chunkBudget() {
    let n = 0;
    for (const b of this.obbs) n += b.chunks?.length || 0;
    return n;
  }

  _makeChunkFromTris(entries, material) {
    if (!entries.length) return null;
    const positions = [];
    const normals = [];
    const vertex = new THREE.Vector3();
    const normal = new THREE.Vector3();
    let cx = 0, cy = 0, cz = 0, count = 0;
    for (const { part, t } of entries) {
      const geo = part.mesh.geometry;
      const pos = geo.attributes.position;
      const nrm = geo.attributes.normal;
      const index = part.originalIndex;
      for (let k = 0; k < 3; k++) {
        const vi = index[t * 3 + k];
        vertex.fromBufferAttribute(pos, vi).applyMatrix4(part.mesh.matrixWorld);
        positions.push(vertex.x, vertex.y, vertex.z);
        cx += vertex.x; cy += vertex.y; cz += vertex.z; count++;
        if (nrm) {
          normal.fromBufferAttribute(nrm, vi).transformDirection(part.mesh.matrixWorld);
          normals.push(normal.x, normal.y, normal.z);
        }
      }
    }
    if (!count) return null;
    cx /= count; cy /= count; cz /= count;
    for (let i = 0; i < positions.length; i += 3) {
      positions[i] -= cx;
      positions[i + 1] -= cy;
      positions[i + 2] -= cz;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    if (normals.length === positions.length) geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    else geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, material);
    mesh.position.set(cx, cy, cz);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }

  _spawnFallingChunksFromTris(b, punched, ix, iy, iz, collapsing) {
    if (!punched.length || this._chunkBudget() > 42) return;
    const clusters = new Map();
    for (const entry of punched) {
      const part = entry.part;
      const key = `${part.mesh.uuid}:${Math.round(part.triCx[entry.t] / 3.2)}:${Math.round(part.triCy[entry.t] / 3.4)}:${Math.round(part.triCz[entry.t] / 3.2)}`;
      if (!clusters.has(key)) clusters.set(key, { material: part.mesh.material, entries: [] });
      clusters.get(key).entries.push(entry);
    }
    const groups = [...clusters.values()].sort((a, b2) => b2.entries.length - a.entries.length).slice(0, collapsing ? 10 : 4);
    for (const group of groups) {
      if (this._chunkBudget() > 46) break;
      const mesh = this._makeChunkFromTris(group.entries, group.material);
      if (!mesh) continue;
      this.chunkGroup.add(mesh);
      const outwardX = mesh.position.x - b.cx;
      const outwardZ = mesh.position.z - b.cz;
      const outward = Math.hypot(outwardX, outwardZ) || 1;
      const blast = collapsing ? 2.4 : 3.6;
      b.chunks.push({
        mesh,
        vx: (outwardX / outward) * blast + (Math.random() - 0.5) * 1.6 + (mesh.position.x - ix) * 0.08,
        vy: collapsing ? 1.1 + Math.random() * 1.4 : 2.2 + Math.random() * 2.4,
        vz: (outwardZ / outward) * blast + (Math.random() - 0.5) * 1.6 + (mesh.position.z - iz) * 0.08,
        wx: (Math.random() - 0.5) * (collapsing ? 2.4 : 3.8),
        wy: (Math.random() - 0.5) * 2.2,
        wz: (Math.random() - 0.5) * (collapsing ? 2.4 : 3.8),
        settled: false,
        persist: collapsing,
      });
    }
  }

  _remainingBuildingTris(b) {
    const remaining = [];
    for (const part of this.buildingParts) {
      for (let t = 0; t < part.triObb.length; t++) {
        if (part.triObb[t] !== b.obbIndex || part.triRemoved[t]) continue;
        remaining.push({ part, t, y: part.triCy[t] });
      }
    }
    return remaining;
  }

  _shedCollapseTris(b, fraction) {
    const remaining = this._remainingBuildingTris(b);
    if (!remaining.length) return;
    remaining.sort((a, c) => c.y - a.y);
    const count = Math.max(1, Math.ceil(remaining.length * Math.min(1, fraction)));
    const punched = [];
    for (let i = 0; i < count && i < remaining.length; i++) {
      const { part, t } = remaining[i];
      part.triRemoved[t] = 1;
      b.removedCount++;
      punched.push({ part, t });
    }
    this._spawnFallingChunksFromTris(b, punched, b.cx, b.base + b.h * 0.55, b.cz, true);
  }

  _spawnCollapseChunks(b) {
    this._shedCollapseTris(b, 0.22);
  }

  _updateBuildingPhysics(dt) {
    const finished = [];
    for (const b of this.obbs) {
      if (!b.chunks?.length && !b.collapsing) continue;
      for (const chunk of b.chunks) {
        if (chunk.settled) continue;
        chunk.vy -= 22 * dt;
        chunk.mesh.position.x += chunk.vx * dt;
        chunk.mesh.position.y += chunk.vy * dt;
        chunk.mesh.position.z += chunk.vz * dt;
        chunk.mesh.rotation.x += chunk.wx * dt;
        chunk.mesh.rotation.y += chunk.wy * dt;
        chunk.mesh.rotation.z += chunk.wz * dt;
        const ground = this.height(chunk.mesh.position.x, chunk.mesh.position.z) + 0.35;
        if (chunk.mesh.position.y <= ground) {
          chunk.mesh.position.y = ground;
          if (Math.abs(chunk.vy) > 2.4) {
            chunk.vy *= -0.22;
            chunk.vx *= 0.62;
            chunk.vz *= 0.62;
            chunk.wx *= 0.55;
            chunk.wz *= 0.55;
          } else {
            chunk.vy = 0;
            chunk.vx *= 0.4;
            chunk.vz *= 0.4;
            chunk.settled = true;
          }
        }
      }
      if (!b.collapsing) {
        for (let i = b.chunks.length - 1; i >= 0; i--) {
          const chunk = b.chunks[i];
          if (!chunk.settled || chunk.persist) continue;
          chunk.life = (chunk.life || 0) + dt;
          if (chunk.life > 2.4) {
            this.chunkGroup.remove(chunk.mesh);
            chunk.mesh.geometry.dispose();
            b.chunks.splice(i, 1);
          }
        }
        continue;
      }
      b.collapseT += dt;
      const remainT = Math.max(0.08, b.collapseDur - b.collapseT);
      if (this._remainingBuildingTris(b).length > 0) {
        this._shedCollapseTris(b, Math.min(1, (dt / remainT) * 1.2));
        this.syncBuildingMeshes();
        this._syncBuildingInterior(b);
      }
      const leftover = this._remainingBuildingTris(b).length;
      if (b.collapseT >= b.collapseDur || leftover === 0) {
        this._finishBuildingCollapse(b, false);
        finished.push(b);
      }
    }
    if (finished.length) this._buildNavGrid();
    this.collapseFinished = finished;
    return finished;
  }

  _finishBuildingCollapse(b, rebuildNav = true) {
    if (!b?.isBuilding || b.destroyed) return;
    b.collapsing = false;
    b.destroyed = true;
    for (const part of this.buildingParts) {
      for (let t = 0; t < part.triObb.length; t++) {
        if (part.triObb[t] === b.obbIndex) part.triRemoved[t] = 1;
      }
    }
    for (const chunk of b.chunks) {
      this.chunkGroup.remove(chunk.mesh);
      chunk.mesh.geometry.dispose();
    }
    b.chunks = [];
    this._removeBuildingInterior(b);
    this.syncBuildingMeshes();
    this._spawnRubble(b);
    if (rebuildNav) this._buildNavGrid();
  }

  _interiorMats() {
    if (this.interiorMats) return this.interiorMats;
    this.interiorMats = {
      slab: new THREE.MeshLambertMaterial({ color: 0x9a9388, emissive: 0x2c2924, side: THREE.DoubleSide }),
      plaster: new THREE.MeshLambertMaterial({ color: 0xd8d0c3, emissive: 0x3d3830, side: THREE.DoubleSide }),
      shear: new THREE.MeshLambertMaterial({ color: 0xb7b1a6, emissive: 0x322e29, side: THREE.DoubleSide }),
      column: new THREE.MeshLambertMaterial({ color: 0x8a847a, emissive: 0x26231f }),
      wood: new THREE.MeshLambertMaterial({ color: 0x8b5a34, emissive: 0x2a1a0e }),
      steel: new THREE.MeshLambertMaterial({ color: 0x7b8490, emissive: 0x1c2228 }),
      rebar: new THREE.MeshLambertMaterial({ color: 0x6a4330, emissive: 0x1a100c }),
      cavity: new THREE.MeshLambertMaterial({ color: 0x3a342e, emissive: 0x141210, side: THREE.BackSide }),
    };
    return this.interiorMats;
  }

  _disposeInteriorMats() {
    if (!this.interiorMats) return;
    for (const mat of Object.values(this.interiorMats)) mat.dispose();
    this.interiorMats = null;
  }

  _addMergedMesh(group, boxes, material, floorY = null) {
    const geo = mergeBoxes(boxes);
    if (!geo) return null;
    const mesh = new THREE.Mesh(geo, material);
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    if (floorY != null) mesh.userData.floorY = floorY;
    group.add(mesh);
    return mesh;
  }

  _makeInnerTiles(b) {
    const floors = Math.max(1, b.floors || Math.round((b.h || 9) / 3));
    const floorH = b.h / floors;
    const tiles = [];
    const inset = Math.min(1.15, Math.max(0.72, Math.min(b.hw, b.hd) * 0.16));
    const faces = [
      { axis: 'z', sign: 1, span: Math.max(1.6, (b.hw - inset) * 2) },
      { axis: 'z', sign: -1, span: Math.max(1.6, (b.hw - inset) * 2) },
      { axis: 'x', sign: 1, span: Math.max(1.6, (b.hd - inset) * 2) },
      { axis: 'x', sign: -1, span: Math.max(1.6, (b.hd - inset) * 2) },
    ];
    for (const face of faces) {
      const count = Math.max(2, Math.round(face.span / 2.15));
      const tileW = face.span / count;
      for (let f = 0; f < floors; f++) {
        for (let i = 0; i < count; i++) {
          const u = -face.span * 0.5 + (i + 0.5) * tileW;
          tiles.push({
            face,
            f,
            u,
            tileW,
            y0: b.base + f * floorH,
            y1: b.base + (f + 1) * floorH,
            hidden: false,
          });
        }
      }
    }
    b.innerTiles = tiles;
  }

  _hideInnerTilesNear(b, hit) {
    if (!b.innerTiles || !hit) return;
    const radius = Math.max(2.8, (hit.radius || 2.4) * 1.15);
    const dx = hit.x - b.cx;
    const dz = hit.z - b.cz;
    const hlx = dx * b.cos + dz * b.sin;
    const hlz = -dx * b.sin + dz * b.cos;
    const hitOnX = Math.abs(hlx) / Math.max(0.1, b.hw) >= Math.abs(hlz) / Math.max(0.1, b.hd);
    const hitSign = hitOnX ? Math.sign(hlx) || 1 : Math.sign(hlz) || 1;
    const wipeFace = (b.triCount || 0) > 0 && b.removedCount / b.triCount > 0.18;
    for (const tile of b.innerTiles) {
      const lx = tile.face.axis === 'z' ? tile.u : tile.face.sign * Math.max(0.4, b.hw - 0.95);
      const lz = tile.face.axis === 'x' ? tile.u : tile.face.sign * Math.max(0.4, b.hd - 0.95);
      const p = obbWorld(b, lx, (tile.y0 + tile.y1) * 0.5, lz);
      if (Math.hypot(p.x - hit.x, (p.y - hit.y) * 0.85, p.z - hit.z) < radius + tile.tileW * 0.35) {
        tile.hidden = true;
      }
      if (wipeFace) {
        const onHitFace = hitOnX
          ? tile.face.axis === 'x' && tile.face.sign === hitSign
          : tile.face.axis === 'z' && tile.face.sign === hitSign;
        if (onHitFace) tile.hidden = true;
      }
    }
  }

  _rebuildInnerWalls(b) {
    if (!b.interior || !b.innerTiles) return;
    const mats = this._interiorMats();
    if (b.interior.userData.innerMesh) {
      b.interior.remove(b.interior.userData.innerMesh);
      b.interior.userData.innerMesh.geometry.dispose();
      b.interior.userData.innerMesh = null;
    }
    const remainY = b.collapsing
      ? b.base + b.h * Math.max(0.08, 1 - b.collapseT / Math.max(0.2, b.collapseDur))
      : b.base + b.h;
    const boxes = [];
    for (const tile of b.innerTiles) {
      if (tile.hidden || tile.y0 > remainY) continue;
      const h = Math.max(0.2, Math.min(tile.y1, remainY) - tile.y0);
      const lx = tile.face.axis === 'z' ? tile.u : tile.face.sign * Math.max(0.4, b.hw - 0.95);
      const lz = tile.face.axis === 'x' ? tile.u : tile.face.sign * Math.max(0.4, b.hd - 0.95);
      const p = obbWorld(b, lx, tile.y0 + h * 0.5, lz);
      boxes.push({
        w: tile.face.axis === 'z' ? tile.tileW * 0.98 : 0.16,
        h,
        d: tile.face.axis === 'x' ? tile.tileW * 0.98 : 0.16,
        x: p.x,
        y: p.y,
        z: p.z,
        yaw: obbYaw(b),
      });
    }
    const mesh = this._addMergedMesh(b.interior, boxes, mats.plaster);
    b.interior.userData.innerMesh = mesh;
  }

  _windowFace(b, lx, lz) {
    const onX = Math.abs(lx) / Math.max(0.1, b.hw) >= Math.abs(lz) / Math.max(0.1, b.hd);
    return {
      axis: onX ? 'x' : 'z',
      sign: onX ? Math.sign(lx) || 1 : Math.sign(lz) || 1,
      u: onX ? lz : lx,
    };
  }

  _facadeOpenings(b) {
    const openings = [];
    for (const part of this.buildingParts) {
      for (let t = 0; t < part.triObb.length; t++) {
        if (part.triObb[t] !== b.obbIndex || !part.triRemoved[t]) continue;
        const dx = part.triCx[t] - b.cx;
        const dz = part.triCz[t] - b.cz;
        const lx = dx * b.cos + dz * b.sin;
        const lz = -dx * b.sin + dz * b.cos;
        const onFacade = Math.abs(lx) >= b.hw * 0.72 || Math.abs(lz) >= b.hd * 0.72;
        if (!onFacade) continue;
        const face = this._windowFace(b, lx, lz);
        openings.push({ axis: face.axis, sign: face.sign, u: face.u, y: part.triCy[t] });
      }
    }
    return openings;
  }

  _removeWindowsForInterior(b) {
    if (!b?.isBuilding) return [];
    const openings = this._facadeOpenings(b);
    if (!openings.length) return [];
    const punched = [];
    for (const part of this.buildingParts) {
      if (!part.isWindow) continue;
      for (let t = 0; t < part.triObb.length; t++) {
        if (part.triObb[t] !== b.obbIndex || part.triRemoved[t]) continue;
        const dx = part.triCx[t] - b.cx;
        const dz = part.triCz[t] - b.cz;
        const lx = dx * b.cos + dz * b.sin;
        const lz = -dx * b.sin + dz * b.cos;
        const face = this._windowFace(b, lx, lz);
        const y = part.triCy[t];
        for (const opening of openings) {
          if (opening.axis !== face.axis || opening.sign !== face.sign) continue;
          if (Math.abs(opening.u - face.u) > 2.15) continue;
          if (Math.abs(opening.y - y) > 2.05) continue;
          part.triRemoved[t] = 1;
          punched.push({ part, t });
          break;
        }
      }
    }
    return punched;
  }

  _revealBuildingInterior(b) {
    if (!this.interiorGroup || !b?.isBuilding || b.destroyed) return;
    if (!b.interior) this._buildBuildingInterior(b);
    this._hideInnerTilesNear(b, b.lastHit);
    const glass = this._removeWindowsForInterior(b);
    if (glass.length) {
      const hit = b.lastHit || { x: b.cx, y: b.base + Math.min(6, b.h * 0.4), z: b.cz };
      this._spawnFallingChunksFromTris(b, glass, hit.x, hit.y, hit.z, !!b.collapsing);
    }
    this._rebuildInnerWalls(b);
    this._syncBuildingInterior(b);
  }

  _buildBuildingInterior(b) {
    const mats = this._interiorMats();
    const style = interiorStyle(b);
    const floors = Math.max(1, b.floors || Math.round((b.h || 9) / 3));
    const floorH = b.h / floors;
    const group = new THREE.Group();
    group.name = `Interior_${b.uid || b.obbIndex}`;
    const inset = Math.min(1.15, Math.max(0.72, Math.min(b.hw, b.hd) * 0.16));
    const innerW = Math.max(1.4, b.hw * 2 - inset * 2);
    const innerD = Math.max(1.4, b.hd * 2 - inset * 2);

    const cavity = new THREE.Mesh(
      new THREE.BoxGeometry(innerW * 0.76, Math.max(1.2, b.h - 0.7), innerD * 0.76),
      mats.cavity,
    );
    const cavityPos = obbWorld(b, 0, b.base + b.h * 0.5, 0);
    cavity.position.set(cavityPos.x, cavityPos.y, cavityPos.z);
    cavity.rotation.y = obbYaw(b);
    cavity.userData.floorY = b.base;
    cavity.userData.cavity = true;
    cavity.castShadow = false;
    cavity.receiveShadow = false;
    group.add(cavity);

    for (let f = 1; f <= floors; f++) {
      const y = b.base + Math.min(b.h - 0.08, f * floorH);
      const slabP = obbWorld(b, 0, y - 0.07, 0);
      const boxes = [{
        w: innerW, h: 0.14, d: innerD,
        x: slabP.x, y: slabP.y, z: slabP.z, yaw: obbYaw(b),
      }];
      if (style === 'residential' || style === 'retail') {
        const beamP = obbWorld(b, 0, y - 0.22, 0);
        boxes.push({
          w: innerW * 0.96, h: 0.16, d: 0.22,
          x: beamP.x, y: beamP.y, z: beamP.z, yaw: obbYaw(b),
        });
      }
      this._addMergedMesh(group, boxes, style === 'cottage' ? mats.wood : mats.slab, y);
    }

    if (style === 'residential') {
      const colBoxes = [];
      const nx = Math.max(2, Math.round((b.hw * 2) / 4.2));
      const nz = Math.max(2, Math.round((b.hd * 2) / 4.4));
      for (let f = 0; f < floors; f++) {
        const y = b.base + f * floorH + floorH * 0.5;
        for (let ix = 0; ix < nx; ix++) {
          for (let iz = 0; iz < nz; iz++) {
            const lx = -b.hw + inset + 0.45 + ix * ((b.hw * 2 - inset * 2 - 0.9) / Math.max(1, nx - 1));
            const lz = -b.hd + inset + 0.45 + iz * ((b.hd * 2 - inset * 2 - 0.9) / Math.max(1, nz - 1));
            const p = obbWorld(b, lx, y, lz);
            colBoxes.push({ w: 0.42, h: floorH * 0.96, d: 0.42, x: p.x, y: p.y, z: p.z, yaw: obbYaw(b) });
          }
        }
      }
      this._addMergedMesh(group, colBoxes, mats.column);

      const shearBoxes = [];
      const bay = Math.max(3.4, Math.min(5.2, b.hw * 0.55));
      for (let f = 0; f < floors; f++) {
        const y = b.base + f * floorH + floorH * 0.5;
        for (let lx = -b.hw + bay; lx < b.hw - 0.8; lx += bay) {
          const p = obbWorld(b, lx, y, 0);
          shearBoxes.push({ w: 0.2, h: floorH * 0.92, d: innerD * 0.96, x: p.x, y: p.y, z: p.z, yaw: obbYaw(b) });
        }
        const corridor = obbWorld(b, 0, y, 0);
        shearBoxes.push({ w: innerW * 0.9, h: floorH * 0.9, d: 0.14, x: corridor.x, y: corridor.y, z: corridor.z, yaw: obbYaw(b) });
      }
      this._addMergedMesh(group, shearBoxes, mats.shear);

      const coreH = Math.max(floorH * 1.2, b.h - 0.4);
      const core = obbWorld(b, 0, b.base + coreH * 0.5, 0);
      this._addMergedMesh(group, [
        { w: Math.min(3.4, innerW * 0.28), h: coreH, d: 0.16, x: core.x, y: core.y, z: core.z, yaw: obbYaw(b) },
        { w: 0.16, h: coreH, d: Math.min(3.2, innerD * 0.72), x: core.x, y: core.y, z: core.z, yaw: obbYaw(b) },
      ], mats.shear);
    } else if (style === 'retail') {
      const walls = [];
      for (let f = 0; f < floors; f++) {
        const y = b.base + f * floorH + floorH * 0.48;
        for (let lx = -b.hw + 4.2; lx < b.hw - 1.2; lx += 4.6) {
          const p = obbWorld(b, lx, y, 0);
          walls.push({ w: 0.14, h: floorH * 0.86, d: innerD * 0.88, x: p.x, y: p.y, z: p.z, yaw: obbYaw(b) });
        }
      }
      this._addMergedMesh(group, walls, mats.plaster);
    } else if (style === 'cottage') {
      const y = b.base + floorH * 0.5;
      const mid = obbWorld(b, 0, y, 0);
      const posts = [];
      for (const lx of [-b.hw * 0.45, b.hw * 0.45]) {
        for (const lz of [-b.hd * 0.45, b.hd * 0.45]) {
          const p = obbWorld(b, lx, b.base + b.h * 0.32, lz);
          posts.push({ w: 0.16, h: b.h * 0.58, d: 0.16, x: p.x, y: p.y, z: p.z, yaw: obbYaw(b) });
        }
      }
      const ridge = obbWorld(b, 0, b.base + b.h * 0.62, 0);
      posts.push({ w: innerW * 0.86, h: 0.14, d: 0.14, x: ridge.x, y: ridge.y, z: ridge.z, yaw: obbYaw(b) });
      this._addMergedMesh(group, posts, mats.wood);
      this._addMergedMesh(group, [
        { w: 0.12, h: floorH * 0.9, d: innerD * 0.86, x: mid.x, y: mid.y, z: mid.z, yaw: obbYaw(b) },
      ], mats.plaster);
    } else {
      const cols = [];
      for (let f = 0; f < floors; f++) {
        const y = b.base + f * floorH + floorH * 0.5;
        for (const lx of [-b.hw * 0.55, 0, b.hw * 0.55]) {
          for (const lz of [-b.hd * 0.5, b.hd * 0.5]) {
            const p = obbWorld(b, lx, y, lz);
            cols.push({ w: 0.32, h: floorH * 0.95, d: 0.32, x: p.x, y: p.y, z: p.z, yaw: obbYaw(b) });
          }
        }
      }
      const trussY = b.base + b.h - 0.45;
      for (let lx = -b.hw + 1.4; lx < b.hw - 0.6; lx += 3.2) {
        const p = obbWorld(b, lx, trussY, 0);
        cols.push({ w: 0.12, h: 0.12, d: innerD * 0.9, x: p.x, y: p.y, z: p.z, yaw: obbYaw(b) });
      }
      this._addMergedMesh(group, cols, mats.steel);
    }

    this._makeInnerTiles(b);
    b.interior = group;
    this.interiorGroup.add(group);
    this._rebuildInnerWalls(b);
  }

  _syncBuildingInterior(b) {
    if (!b?.interior) return;
    if (b.destroyed) {
      this._removeBuildingInterior(b);
      return;
    }
    const remainY = b.collapsing
      ? b.base + b.h * Math.max(0.06, 1 - b.collapseT / Math.max(0.2, b.collapseDur))
      : b.base + b.h + 1;
    for (const child of b.interior.children) {
      if (child.userData.cavity) {
        child.visible = remainY > b.base + 0.8;
        const scaleY = Math.max(0.08, (remainY - b.base) / Math.max(0.8, b.h));
        child.scale.y = scaleY;
        child.position.y = b.base + (b.h * scaleY) * 0.5;
        continue;
      }
      if (child.userData.floorY != null) child.visible = child.userData.floorY <= remainY + 0.2;
    }
    const remainKey = Math.round(remainY * 2);
    if (b.collapsing && b.interior.userData.remainKey === remainKey) return;
    b.interior.userData.remainKey = remainKey;
    this._rebuildInnerWalls(b);
  }

  _removeBuildingInterior(b) {
    if (!b?.interior) return;
    this.interiorGroup?.remove(b.interior);
    b.interior.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
    });
    b.interior = null;
    b.innerTiles = null;
  }

  _clearInteriors() {
    if (!this.interiorGroup) return;
    while (this.interiorGroup.children.length > 0) {
      const ch = this.interiorGroup.children[0];
      this.interiorGroup.remove(ch);
      ch.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
      });
    }
    for (const b of this.obbs) {
      b.interior = null;
      b.innerTiles = null;
    }
  }

  _clearChunks() {
    while (this.chunkGroup.children.length > 0) {
      const ch = this.chunkGroup.children[0];
      this.chunkGroup.remove(ch);
      ch.geometry?.dispose();
    }
    for (const b of this.obbs) b.chunks = [];
  }

  _ruinMats() {
    if (this.ruinMats) return this.ruinMats;
    this.ruinMats = {
      foundation: new THREE.MeshLambertMaterial({ color: 0x7a7369 }),
      footing: new THREE.MeshLambertMaterial({ color: 0x625c54 }),
      slab: new THREE.MeshLambertMaterial({ color: 0x9b9386 }),
      concrete: new THREE.MeshLambertMaterial({ color: 0xb1a99c }),
      facadeRes: new THREE.MeshLambertMaterial({ color: 0xc2b9aa }),
      facadeRetail: new THREE.MeshLambertMaterial({ color: 0xc3a382 }),
      brick: new THREE.MeshLambertMaterial({ color: 0x8d5541 }),
      scorch: new THREE.MeshLambertMaterial({ color: 0x3b3631 }),
      rebar: new THREE.MeshLambertMaterial({ color: 0x6c3e2a }),
      steel: new THREE.MeshStandardMaterial({ color: 0x5c6470, metalness: 0.55, roughness: 0.55 }),
      wood: new THREE.MeshLambertMaterial({ color: 0x5e3d25 }),
      rubbleDark: new THREE.MeshLambertMaterial({ color: 0x685f55 }),
      rubbleLight: new THREE.MeshLambertMaterial({ color: 0x91887b }),
    };
    return this.ruinMats;
  }

  _disposeRuinMats() {
    if (!this.ruinMats) return;
    for (const mat of Object.values(this.ruinMats)) mat.dispose();
    this.ruinMats = null;
  }

  _clearRubble() {
    while (this.rubbleGroup.children.length > 0) {
      const ch = this.rubbleGroup.children[0];
      this.rubbleGroup.remove(ch);
      ch.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
      });
    }
    for (const b of this.obbs) {
      b.rubble = null;
      b.ruinObstacles = null;
    }
  }

  _spawnRubble(b) {
    const mats = this._ruinMats();
    const style = interiorStyle(b);
    const rng = makeRng((b.obbIndex + 1) * 7919 + Math.round((b.hw + b.hd) * 100));
    const yaw = obbYaw(b);
    const group = new THREE.Group();
    group.name = `Ruin_${b.uid || b.obbIndex}`;
    const obstacles = [];

    // Sample terrain across the footprint so the foundation always extends into slopes
    // and stays visible above gentle uphill terrain.
    let minGround = b.base;
    let maxGround = b.base;
    for (const sx of [-1, 0, 1]) {
      for (const sz of [-1, 0, 1]) {
        const pt = obbWorld(b, sx * b.hw, 0, sz * b.hd);
        const g = this.height(pt.x, pt.z);
        minGround = Math.min(minGround, g);
        maxGround = Math.max(maxGround, g);
      }
    }
    const plinthH = style === 'cottage' ? 0.44 : style === 'depot' ? 0.56 : 0.64;
    const topY = Math.max(b.base + plinthH, Math.min(maxGround + 0.16, b.base + 1.45));
    const botY = Math.min(minGround, b.base) - 0.9;
    const foundH = Math.max(0.8, topY - botY);
    const footingH = Math.max(0.5, foundH - 0.24);

    const buckets = {
      foundation: [],
      footing: [],
      slab: [],
      concrete: [],
      facade: [],
      brick: [],
      scorch: [],
      rebar: [],
      steel: [],
      wood: [],
      rubbleDark: [],
      rubbleLight: [],
    };

    const pushBox = (key, lx, yBottom, lz, w, h, d, rx = 0, rz = 0, extraYaw = 0) => {
      const p = obbWorld(b, lx, yBottom + h * 0.5, lz);
      buckets[key].push({ w, h, d, x: p.x, y: p.y, z: p.z, rx, yaw: yaw + extraYaw, rz });
    };

    const pushTilted = (key, lx, groundY, lz, w, thick, d, rx = 0, rz = 0, embed = 0.08, extraYaw = 0) => {
      const cy = groundY
        + Math.sin(Math.abs(rx)) * (d * 0.5)
        + Math.sin(Math.abs(rz)) * (w * 0.5)
        + Math.cos(Math.abs(rx)) * Math.cos(Math.abs(rz)) * (thick * 0.5)
        - embed;
      const p = obbWorld(b, lx, cy, lz);
      buckets[key].push({ w, h: thick, d, x: p.x, y: p.y, z: p.z, rx, yaw: yaw + extraYaw, rz });
      return { lx, cy, lz, w, thick, d, rx, rz, extraYaw };
    };

    const addRebarCluster = (lx, yTop, lz, count, spreadX, spreadZ = spreadX, maxLen = 0.95, tiltX = 0, tiltZ = 0) => {
      for (let i = 0; i < count; i++) {
        const len = 0.42 + rng() * (maxLen - 0.35);
        const rx = tiltX + (rng() - 0.5) * 0.42;
        const rz = tiltZ + (rng() - 0.5) * 0.42;
        const ox = lx + (rng() - 0.5) * spreadX;
        const oz = lz + (rng() - 0.5) * spreadZ;
        const p = obbWorld(b, ox, yTop + Math.cos(rx) * Math.cos(rz) * len * 0.3, oz);
        buckets.rebar.push({ w: 0.048, h: len, d: 0.048, x: p.x, y: p.y, z: p.z, rx, yaw, rz });
      }
    };

    const addSlabEdgeRebar = (slab, sideX, count = 4) => {
      // Attach rebar directly along the raised broken edge of a tilted slab.
      const halfSpan = slab.w * 0.5;
      const cosZ = Math.cos(slab.rz);
      const sinZ = Math.sin(slab.rz);
      const edgeX = slab.lx + sideX * halfSpan * cosZ;
      const edgeY = slab.cy + sideX * halfSpan * sinZ;
      const dirX = sideX * cosZ;
      const dirY = sideX * sinZ;
      for (let i = 0; i < count; i++) {
        const len = 0.48 + rng() * 0.55;
        const oz = slab.lz + ((i + 0.5) / count - 0.5) * slab.d * 0.78;
        const rx = (rng() - 0.5) * 0.22;
        const rz = Math.atan2(-dirX, dirY) + (rng() - 0.5) * 0.24;
        const p = obbWorld(b, edgeX + dirX * len * 0.28, edgeY + dirY * len * 0.28, oz);
        buckets.rebar.push({ w: 0.048, h: len, d: 0.048, x: p.x, y: p.y, z: p.z, rx, yaw: yaw + slab.extraYaw, rz });
      }
    };

    const addJaggedWall = (key, lx, lz, span, thick, axis, maxH, minH = 0.42, peakAtStart = true, addObstacle = true, withRebar = true) => {
      const segs = Math.max(3, Math.min(7, Math.round(span / 1.7)));
      const segLen = span / segs;
      let maxSegH = 0;
      let prevH = peakAtStart ? maxH : minH;
      for (let i = 0; i < segs; i++) {
        const t = segs > 1 ? i / (segs - 1) : 0;
        const falloff = peakAtStart ? 1 - t : t;
        const targetH = minH + (maxH - minH) * Math.pow(falloff, 0.85);
        const segH = Math.max(minH, THREE.MathUtils.clamp((targetH * 0.72 + prevH * 0.28) * (0.86 + rng() * 0.26), minH, maxH * 1.05));
        prevH = segH;
        maxSegH = Math.max(maxSegH, segH);
        const u = -span * 0.5 + (i + 0.5) * segLen;
        const slx = axis === 'x' ? lx + u : lx;
        const slz = axis === 'z' ? lz + u : lz;
        const w = axis === 'x' ? segLen * 1.04 : thick;
        const d = axis === 'z' ? segLen * 1.04 : thick;
        pushBox(key, slx, slabTopY - 0.04, slz, w, segH + 0.04, d);
        if (rng() > 0.48 && segH > 0.95) {
          const cw = axis === 'x' ? segLen * (0.42 + rng() * 0.4) : thick * 0.92;
          const cd = axis === 'z' ? segLen * (0.42 + rng() * 0.4) : thick * 0.92;
          pushBox(key, slx + (axis === 'x' ? (rng() - 0.5) * segLen * 0.2 : 0), slabTopY + segH - 0.02, slz + (axis === 'z' ? (rng() - 0.5) * segLen * 0.2 : 0), cw, 0.16 + rng() * 0.26, cd);
        }
        if (withRebar && segH >= 1.3 && rng() > 0.4) {
          const spX = axis === 'x' ? segLen * 0.48 : thick * 0.45;
          const spZ = axis === 'z' ? segLen * 0.48 : thick * 0.45;
          addRebarCluster(slx, slabTopY + segH, slz, 2, spX, spZ, 0.78);
        }
      }
      if (addObstacle && maxSegH >= 1.55) {
        obstacles.push({
          lx,
          lz,
          hw: axis === 'x' ? span * 0.44 : thick * 0.5 + 0.15,
          hd: axis === 'z' ? span * 0.44 : thick * 0.5 + 0.15,
        });
      }
    };

    const addBrokenColumn = (key, lx, lz, size, colH, withRebar = true) => {
      pushBox(key, lx, slabTopY - 0.04, lz, size, colH + 0.04, size);
      if (withRebar) addRebarCluster(lx, slabTopY + colH, lz, 3, size * 0.5, size * 0.5, 0.95);
    };

    const addScorch = (count) => {
      for (let i = 0; i < count; i++) {
        const sw = Math.min(b.hw * 0.72, 2.0 + rng() * Math.min(5.2, b.hw * 0.45));
        const sd = Math.min(b.hd * 0.72, 1.8 + rng() * Math.min(4.4, b.hd * 0.45));
        const lx = (rng() - 0.5) * Math.max(0.5, b.hw * 1.45 - sw);
        const lz = (rng() - 0.5) * Math.max(0.5, b.hd * 1.45 - sd);
        pushBox('scorch', lx, slabTopY - 0.002 + i * 0.002, lz, sw, 0.032, sd, 0, 0, (rng() - 0.5) * 0.5);
      }
    };

    const addFoundationFootings = () => {
      // Exposed low interior strip footings / room grade-beam grid on the floor slab
      const baysX = Math.max(2, Math.min(6, Math.round((b.hw * 2) / 6.2)));
      for (let i = 1; i < baysX; i++) {
        const lx = -b.hw + (i / baysX) * b.hw * 2;
        if (rng() < 0.25) continue;
        const len = Math.max(1.8, (b.hd * 2 - 1.4) * (0.45 + rng() * 0.5));
        const lz = (rng() - 0.5) * Math.max(0.2, b.hd * 2 - 1.4 - len);
        pushBox('concrete', lx, slabTopY - 0.01, lz, 0.26, 0.14 + rng() * 0.22, len);
      }
      if (b.hd > 5.8) {
        const len = Math.max(2.0, (b.hw * 2 - 1.6) * (0.5 + rng() * 0.42));
        const lx = (rng() - 0.5) * Math.max(0.2, b.hw * 2 - 1.6 - len);
        pushBox('concrete', lx, slabTopY - 0.01, (rng() - 0.5) * 0.8, len, 0.16 + rng() * 0.18, 0.26);
      }
    };

    const addRubbleMounds = (innerCount, outerCount, scale = 1.0) => {
      for (let i = 0; i < innerCount; i++) {
        const isPlate = rng() > 0.52;
        const w = (isPlate ? 0.9 + rng() * 1.65 : 0.42 + rng() * 0.95) * scale;
        const d = (isPlate ? 0.75 + rng() * 1.45 : 0.38 + rng() * 0.88) * scale;
        const h = (isPlate ? 0.14 + rng() * 0.18 : 0.24 + rng() * 0.5) * scale;
        const lx = (rng() - 0.5) * Math.max(1, b.hw * 1.65 - w * 0.5);
        const lz = (rng() - 0.5) * Math.max(1, b.hd * 1.65 - d * 0.5);
        const key = rng() > 0.55 ? 'rubbleLight' : (style === 'cottage' && rng() > 0.42 ? 'brick' : 'rubbleDark');
        pushTilted(key, lx, slabTopY, lz, w, h, d, (rng() - 0.5) * 0.38, (rng() - 0.5) * 0.38, isPlate ? 0.05 : 0.08, rng() * Math.PI);
      }
      for (let i = 0; i < outerCount; i++) {
        const side = i % 4;
        const along = (rng() - 0.5) * 1.75;
        const out = 0.25 + rng() * 1.15;
        const lx = side === 0 ? b.hw + out : side === 1 ? -b.hw - out : along * b.hw;
        const lz = side === 2 ? b.hd + out : side === 3 ? -b.hd - out : along * b.hd;
        const p = obbWorld(b, lx, 0, lz);
        const gy = this.height(p.x, p.z);
        const w = (0.45 + rng() * 1.05) * scale;
        const d = (0.38 + rng() * 0.95) * scale;
        const h = (0.14 + rng() * 0.32) * scale;
        const key = rng() > 0.52 ? 'rubbleDark' : 'rubbleLight';
        const q = obbWorld(b, lx, gy + h * 0.3, lz);
        buckets[key].push({
          w,
          h,
          d,
          x: q.x,
          y: q.y,
          z: q.z,
          rx: (rng() - 0.5) * 0.36,
          yaw: yaw + rng() * Math.PI,
          rz: (rng() - 0.5) * 0.36,
        });
      }
    };

    // 1. Stepped concrete foundation & footing anchored into terrain slope
    pushBox('footing', 0, botY, 0, b.hw * 2 + 0.72, footingH, b.hd * 2 + 0.72);
    pushBox('foundation', 0, botY, 0, b.hw * 2 + 0.18, foundH, b.hd * 2 + 0.18);

    // 2. Exposed ground-floor concrete deck slab + interior strip footings
    const slabTopY = topY + 0.07;
    pushBox('slab', 0, topY - 0.02, 0, Math.max(1.2, b.hw * 2 - 0.8), 0.09, Math.max(1.2, b.hd * 2 - 0.8));
    addFoundationFootings();

    // Low broken perimeter foundation curb / grade beam around all 4 edges
    const curbH = style === 'cottage' ? 0.24 : 0.36;
    const curbT = style === 'cottage' ? 0.34 : 0.44;
    for (const sign of [-1, 1]) {
      const segX = Math.max(2, Math.round((b.hw * 2) / 5.5));
      const sxLen = (b.hw * 2) / segX;
      for (let i = 0; i < segX; i++) {
        if (rng() < 0.16) continue;
        const lx = -b.hw + (i + 0.5) * sxLen;
        pushBox('concrete', lx, topY, sign * (b.hd - curbT * 0.45), sxLen * 0.96, curbH * (0.58 + rng() * 0.85), curbT);
      }
      const segZ = Math.max(2, Math.round((b.hd * 2) / 5.5));
      const szLen = (b.hd * 2) / segZ;
      for (let i = 0; i < segZ; i++) {
        if (rng() < 0.16) continue;
        const lz = -b.hd + (i + 0.5) * szLen;
        pushBox('concrete', sign * (b.hw - curbT * 0.45), topY, lz, curbT, curbH * (0.58 + rng() * 0.85), szLen * 0.96);
      }
    }

    // 3. Style-specific ruined remnants
    if (style === 'residential') {
      const coreH = THREE.MathUtils.clamp(b.h * 0.18, 2.8, 5.4);
      const coreX = (rng() - 0.5) * Math.min(4.0, b.hw * 0.35);
      const coreZ = (rng() - 0.5) * Math.min(1.6, b.hd * 0.25);
      const coreW = Math.min(4.6, b.hw * 0.34);
      const coreD = Math.min(3.8, b.hd * 0.52);

      // Surviving elevator/stairwell shear core remnant (L/U-shaped)
      addJaggedWall('concrete', coreX, coreZ - coreD * 0.45, coreW, 0.38, 'x', coreH, 1.5, rng() > 0.5, true, true);
      addJaggedWall('concrete', coreX - coreW * 0.45, coreZ, coreD, 0.38, 'z', coreH * 0.92, 1.35, rng() > 0.5, true, true);
      if (rng() > 0.28) {
        addJaggedWall('concrete', coreX + coreW * 0.45, coreZ, coreD * 0.76, 0.32, 'z', coreH * 0.68, 0.9, false, false, true);
      }
      // Dark stairwell/basement recess pit inside core
      pushBox('scorch', coreX, slabTopY + 0.004, coreZ, coreW * 0.76, 0.04, coreD * 0.76);

      // 2-3 broken corner facade walls (jagged stepped silhouettes)
      const corners = [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ];
      const keepCount = b.hw > 18 ? 3 : 2;
      for (let i = 0; i < corners.length; i++) {
        if (i >= keepCount && rng() > 0.35) continue;
        const [sx, sz] = corners[(i + Math.floor(rng() * 4)) % 4];
        const ch = THREE.MathUtils.clamp(b.h * (0.09 + rng() * 0.08), 1.9, 4.2);
        const spanX = Math.min(b.hw * 0.68, 4.0 + rng() * 4.2);
        const spanZ = Math.min(b.hd * 0.72, 3.0 + rng() * 2.8);
        addJaggedWall('facade', sx * (b.hw - spanX * 0.5 - 0.16), sz * (b.hd - 0.28), spanX, 0.42, 'x', ch, 0.72, sx < 0, true, true);
        addJaggedWall('facade', sx * (b.hw - 0.28), sz * (b.hd - spanZ * 0.5 - 0.16), spanZ, 0.42, 'z', ch * (0.74 + rng() * 0.24), 0.62, sz < 0, true, true);
      }

      // Snapped reinforced concrete columns on structural grid
      const colsX = Math.max(3, Math.min(7, Math.round((b.hw * 2) / 7.2)));
      for (let i = 0; i < colsX; i++) {
        const lx = -b.hw + 1.4 + (i / Math.max(1, colsX - 1)) * (b.hw * 2 - 2.8);
        for (const sz of [-1, 1]) {
          if (rng() < 0.28) continue;
          const colH = 0.85 + rng() * Math.min(3.1, Math.max(1.4, b.h * 0.14));
          addBrokenColumn('concrete', lx, sz * (b.hd - 1.65), 0.44, colH, true);
        }
      }

      // 2-3 collapsed tilted floor slabs resting on the foundation & core
      const slabCount = b.hw > 20 ? 3 : 2;
      for (let i = 0; i < slabCount; i++) {
        const sw = Math.min(b.hw * 0.78, 4.6 + rng() * 4.2);
        const sd = Math.min(b.hd * 0.88, 3.6 + rng() * 3.2);
        const sideX = i === 0 ? (rng() > 0.5 ? 1 : -1) : (i % 2 === 0 ? -1 : 1);
        const slx = THREE.MathUtils.clamp(coreX + sideX * (coreW * 0.5 + sw * 0.32 + rng() * 2.2), -b.hw + sw * 0.55, b.hw - sw * 0.55);
        const slz = (rng() - 0.5) * Math.max(0.5, b.hd * 0.7 - sd * 0.3);
        const rz = -sideX * (0.24 + rng() * 0.2);
        const rx = (rng() - 0.5) * 0.14;
        const slab = pushTilted('slab', slx, slabTopY, slz, sw, 0.24, sd, rx, rz, 0.1, (rng() - 0.5) * 0.1);
        addSlabEdgeRebar(slab, -sideX, 4);
      }

      addScorch(5);
      addRubbleMounds(Math.min(28, 14 + Math.round(b.hw * 0.55)), Math.min(16, 7 + Math.round(b.hw * 0.25)), 1.02);
    } else if (style === 'retail') {
      const wallH = THREE.MathUtils.clamp(b.h * 0.24, 1.8, 3.6);
      addJaggedWall('facade', -b.hw * 0.3, -b.hd + 0.3, Math.min(b.hw * 1.15, 9.0), 0.38, 'x', wallH, 0.85, true, true, true);
      addJaggedWall('brick', b.hw - 0.3, -b.hd * 0.15, Math.min(b.hd * 1.25, 7.2), 0.34, 'z', wallH * 0.85, 0.72, true, true, true);
      addJaggedWall('concrete', 0, 0, Math.min(b.hd * 1.2, 6.0), 0.26, 'z', wallH * 0.75, 0.55, rng() > 0.5, false, true);

      const colsX = Math.max(3, Math.min(5, Math.round((b.hw * 2) / 6.0)));
      for (let i = 0; i < colsX; i++) {
        const lx = -b.hw + 1.2 + (i / Math.max(1, colsX - 1)) * (b.hw * 2 - 2.4);
        addBrokenColumn('concrete', lx, b.hd - 1.2, 0.36, 0.8 + rng() * 1.9, true);
      }
      const sw = Math.min(b.hw * 0.9, 6.2);
      const sd = Math.min(b.hd * 0.9, 4.4);
      const slab = pushTilted('slab', (rng() - 0.5) * 2.4, slabTopY, 0.4, sw, 0.22, sd, 0.24, -0.14, 0.09);
      addSlabEdgeRebar(slab, -1, 3);
      addScorch(4);
      addRubbleMounds(14, 9, 0.9);
    } else if (style === 'cottage') {
      const wallH = THREE.MathUtils.clamp(b.h * 0.3, 1.6, 2.7);
      // Jagged brick/plaster corner walls
      addJaggedWall('brick', -b.hw + 0.26, -b.hd * 0.15, b.hd * 1.25, 0.34, 'z', wallH, 0.75, true, true, false);
      addJaggedWall('facade', -b.hw * 0.25, -b.hd + 0.26, b.hw * 1.15, 0.34, 'x', wallH * 0.9, 0.65, true, true, false);
      addJaggedWall('brick', b.hw - 0.26, b.hd * 0.2, b.hd * 0.9, 0.3, 'z', wallH * 0.72, 0.5, false, false, false);
      // Surviving masonry chimney / gable pier
      const chimX = -b.hw + 1.1 + rng() * Math.max(1.0, b.hw * 0.4);
      const chimZ = -b.hd + 1.0 + rng() * 0.6;
      const chimH = wallH + 0.9 + rng() * 0.8;
      pushBox('brick', chimX, slabTopY - 0.04, chimZ, 0.95, chimH + 0.04, 0.85);
      pushBox('scorch', chimX, slabTopY + chimH - 0.16, chimZ, 0.72, 0.2, 0.62);

      // Fallen charred timber roof rafters & ridge beam
      const rafterCount = 3 + Math.floor(rng() * 3);
      for (let i = 0; i < rafterCount; i++) {
        const len = Math.min(Math.max(b.hw, b.hd) * 1.15, 4.2 + rng() * 2.8);
        const rx = (rng() - 0.5) * 0.5;
        const rz = (rng() > 0.5 ? 1 : -1) * (0.18 + rng() * 0.26);
        pushTilted(
          'wood',
          (rng() - 0.5) * b.hw * 0.75,
          slabTopY,
          (rng() - 0.5) * b.hd * 0.75,
          len,
          0.16,
          0.18,
          rx,
          rz,
          0.05,
          (rng() - 0.5) * 0.65,
        );
      }
      addScorch(3);
      addRubbleMounds(12, 7, 0.72);
    } else {
      // depot (industrial warehouse): weathered knee-walls + steel columns + connected fallen roof girders
      const kneeH = 1.5;
      addJaggedWall('foundation', 0, -b.hd + 0.28, b.hw * 1.65, 0.42, 'x', kneeH + 0.9, 0.78, rng() > 0.5, true, true);
      addJaggedWall('foundation', -b.hw + 0.28, 0, b.hd * 1.35, 0.42, 'z', kneeH + 0.7, 0.66, true, true, true);

      const colsX = Math.max(3, Math.min(6, Math.round((b.hw * 2) / 7.5)));
      const colHeights = [];
      for (let i = 0; i < colsX; i++) {
        const lx = -b.hw + 1.4 + (i / Math.max(1, colsX - 1)) * (b.hw * 2 - 2.8);
        const pair = {};
        for (const sz of [-1, 1]) {
          const ch = 1.8 + rng() * 2.2;
          pair[sz] = { lx, lz: sz * (b.hd - 1.1), ch };
          const p = obbWorld(b, lx, slabTopY + ch * 0.5 - 0.04, sz * (b.hd - 1.1));
          buckets.steel.push({ w: 0.34, h: ch + 0.04, d: 0.34, x: p.x, y: p.y, z: p.z, rx: (rng() - 0.5) * 0.08, yaw, rz: (rng() - 0.5) * 0.08 });
          if (ch > 2.2) {
            obstacles.push({ lx, lz: sz * (b.hd - 1.1), hw: 0.55, hd: 0.55 });
          }
        }
        colHeights.push(pair);
      }
      // Fallen steel roof truss girders spanning cleanly from a surviving column top down to the slab
      for (let i = 0; i < colHeights.length; i++) {
        if (i % 2 === 1 && colHeights.length > 3) continue;
        const side = i % 2 === 0 ? -1 : 1;
        const col = colHeights[i][side];
        const len = Math.max(4.0, (b.hd - 1.1) * (1.28 + rng() * 0.25));
        const endY = slabTopY + 0.14;
        const startY = slabTopY + col.ch - 0.16;
        const dy = endY - startY;
        const dz = -side * Math.sqrt(Math.max(1.0, len * len - dy * dy));
        const midZ = col.lz + dz * 0.5;
        const midY = (startY + endY) * 0.5;
        const signedDy = side < 0 ? dy : -dy;
        const rx = Math.atan2(-signedDy, Math.abs(dz));
        const p = obbWorld(b, col.lx, midY, midZ);
        buckets.steel.push({ w: 0.24, h: 0.34, d: len, x: p.x, y: p.y, z: p.z, rx, yaw, rz: 0 });
      }
      pushTilted('slab', (rng() - 0.5) * b.hw * 0.65, slabTopY, 0, Math.min(b.hw * 0.65, 6.2), 0.18, Math.min(b.hd * 0.85, 5.2), 0.2, 0.22, 0.08);
      addScorch(4);
      addRubbleMounds(15, 10, 0.94);
    }

    const matMap = {
      foundation: mats.foundation,
      footing: mats.footing,
      slab: mats.slab,
      concrete: mats.concrete,
      facade: style === 'retail' || style === 'cottage' ? mats.facadeRetail : mats.facadeRes,
      brick: mats.brick,
      scorch: mats.scorch,
      rebar: mats.rebar,
      steel: mats.steel,
      wood: mats.wood,
      rubbleDark: mats.rubbleDark,
      rubbleLight: mats.rubbleLight,
    };

    for (const [key, boxes] of Object.entries(buckets)) {
      if (!boxes.length) continue;
      const geo = mergeBoxes(boxes);
      if (!geo) continue;
      const mesh = new THREE.Mesh(geo, matMap[key]);
      const shadowHeavy = key === 'foundation' || key === 'concrete' || key === 'facade' || key === 'brick' || key === 'slab' || key === 'steel';
      mesh.castShadow = shadowHeavy;
      mesh.receiveShadow = key !== 'rebar' && key !== 'scorch';
      group.add(mesh);
    }

    this.rubbleGroup.add(group);
    b.rubble = group;
    b.ruinObstacles = obstacles;
  }

  resetDestructibles() {
    this.resetBuildings();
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

        if (b.destroyed) {
          const obsList = b.ruinObstacles;
          if (!obsList?.length) continue;
          let curLx = lx;
          let curLz = lz;
          for (let j = 0; j < obsList.length; j++) {
            const obs = obsList[j];
            const rlx = curLx - obs.lx;
            const rlz = curLz - obs.lz;
            const clx = Math.max(-obs.hw, Math.min(obs.hw, rlx));
            const clz = Math.max(-obs.hd, Math.min(obs.hd, rlz));
            const ox = rlx - clx;
            const oz = rlz - clz;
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
                const penX = obs.hw - Math.abs(rlx);
                const penZ = obs.hd - Math.abs(rlz);
                if (penX < penZ) pushLx = (rlx >= 0 ? 1 : -1) * (penX + radius);
                else pushLz = (rlz >= 0 ? 1 : -1) * (penZ + radius);
              }
              curLx += pushLx;
              curLz += pushLz;
              nx += pushLx * b.cos - pushLz * b.sin;
              nz += pushLx * b.sin + pushLz * b.cos;
              hitWall = true;
            }
          }
          continue;
        }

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
      if (b.destroyed) continue;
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

  hasLineOfSight(ax, az, bx, bz, y = 2.1, ignoreBuilding = null) {
    const dx = bx - ax;
    const dz = bz - az;
    const dist = Math.hypot(dx, dz);
    const steps = Math.max(2, Math.ceil(dist / 3));
    const start = this.height(ax,az) + y, end = this.height(bx,bz) + 1.5;
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const x = ax + dx*t, z = az + dz*t, level = start + (end-start)*t;
      const hit = this.hitsBuilding(x, level, z, -0.2);
      if (level <= this.height(x,z) + 0.16 || (hit && hit !== ignoreBuilding)) {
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
      if (b.destroyed) {
        const obsList = b.ruinObstacles;
        if (!obsList?.length) continue;
        for (let j = 0; j < obsList.length; j++) {
          const obs = obsList[j];
          if (Math.abs(lx - obs.lx) <= obs.hw + pad && Math.abs(lz - obs.lz) <= obs.hd + pad) {
            return true;
          }
        }
        continue;
      }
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
