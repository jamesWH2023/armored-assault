import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { makeHeight, drive, seat, shapeMap } from '../src/terrain.js';
import { VEHICLES } from '../src/vehicles.js';
import { GameWorld } from '../src/world.js';

test('map relief and level bridge decks', () => {
  for (const kyiv of [true, false]) {
    const h = makeHeight(kyiv);
    const samples = [];
    for (let x=-250; x<=250; x+=4) for (let z=-240; z<=240; z+=4) samples.push(h(x,z));
    const relief = Math.max(...samples) - Math.min(...samples);
    assert.ok(relief > (kyiv ? 16 : 10));
    if (kyiv) for (const z of [25,-130]) for (let x=104; x<=160; x++) assert.equal(Math.abs(h(x,z)),0);
  }
  const kh = makeHeight('kharkiv');
  const khSamples = [];
  for (let x=-280; x<=280; x+=8) for (let z=-260; z<=260; z+=8) khSamples.push(kh(x,z));
  assert.ok(Math.max(...khSamples) - Math.min(...khSamples) > 8);
  // Freedom Square circular plaza and both Kharkiv River bridge decks stay level
  for (let x=-140; x<=40; x+=8) assert.equal(Math.abs(kh(x,0)), 0);
  for (const z of [0, -141]) for (let x=140; x<=182; x+=4) assert.equal(Math.abs(kh(x,z)), 0);
});

test('draped road triangles agree with the physics surface', () => {
  const scene = new THREE.Group();
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(330,250).rotateX(-Math.PI/2));
  scene.add(mesh);
  const h = shapeMap(scene, {obbs:[]});
  const p = mesh.geometry.attributes.position;
  for (let i=0; i<p.count; i+=3) {
    const mid = new THREE.Vector3();
    for (let j=0;j<3;j++) mid.add(new THREE.Vector3().fromBufferAttribute(p,i+j));
    mid.divideScalar(3);
    assert.ok(Math.abs(mid.y-h(mid.x,mid.z)) < 0.0001);
  }
});

test('uphill, downhill, reverse, braking and timestep consistency for all vehicles', () => {
  for (const cfg of VEHICLES) {
    const run = (grade, target, hz) => {
      const unit = {x:0,z:0,yaw:0,speed:0,cfg};
      const h = (x,z) => -z*grade;
      for (let i=0;i<hz*5;i++) unit.z -= drive(unit,target,1/hz,h);
      return unit.speed;
    };
    for (const target of [cfg.maxSpeed, -cfg.reverseSpeed]) {
      const slope = 0.15*Math.sign(target);
      const up = Math.abs(run(slope,target,60)), down = Math.abs(run(-slope,target,60));
      assert.ok(up < Math.abs(target) && down > Math.abs(target));
      assert.ok(Math.abs(run(slope,target,30)-run(slope,target,120))<0.01);
    }
    assert.equal(run(0.15,0,60),0);
  }
});

test('hull pitch and roll follow a planar cross slope at any yaw', () => {
  const root = new THREE.Group();
  for (let yaw=0; yaw<6.3; yaw+=0.1) {
    seat(root,(x,z)=>0.14*x-0.17*z,0,0,yaw);
    const up = new THREE.Vector3(0,1,0).applyQuaternion(root.quaternion);
    assert.ok(up.distanceTo(new THREE.Vector3(-0.14,1,0.17).normalize()) < 1e-6);
  }
});

test('a crest interrupts direct line of sight even without buildings', () => {
  const world = Object.create(GameWorld.prototype);
  world.obbs = [];
  world.height = x => Math.max(0,6-Math.abs(x)*0.2);
  assert.equal(world.hasLineOfSight(-45,0,45,0),false);
  assert.equal(world.hasLineOfSight(-25,0,0,0),true);
});

test('destroyed buildings stop blocking movement, shots and sight', () => {
  const world = Object.create(GameWorld.prototype);
  world.obbs = [{
    cx: 0, cz: 0, hw: 6, hd: 4, angle: 0, h: 12, base: 0,
    cos: 1, sin: 0, destroyed: false,
  }];
  world.height = () => 0;
  world.bounds = { minX: -80, maxX: 80, minZ: -80, maxZ: 80 };
  world.data = {};
  assert.ok(world.hitsBuilding(0, 3, 0));
  assert.equal(world.isPointBlocked(0, 0, 1), true);
  assert.equal(world.hasLineOfSight(-20, 0, 20, 0), false);
  const pushed = world.resolveVehiclePosition(0, 0, 3);
  assert.equal(pushed.hitWall, true);

  world.obbs[0].destroyed = true;
  assert.equal(world.hitsBuilding(0, 3, 0), null);
  assert.equal(world.isPointBlocked(0, 0, 1), false);
  assert.equal(world.hasLineOfSight(-20, 0, 20, 0), true);
  const open = world.resolveVehiclePosition(0, 0, 3);
  assert.equal(open.hitWall, false);
  assert.equal(open.x, 0);
  assert.equal(open.z, 0);
});

test('building meshes hide only the collapsed footprint', () => {
  const world = Object.create(GameWorld.prototype);
  world.obbs = [
    { cx: 0, cz: 0, hw: 4, hd: 3, angle: 0, h: 8, base: 0, cos: 1, sin: 0, destroyed: false },
    { cx: 20, cz: 0, hw: 4, hd: 3, angle: 0, h: 8, base: 0, cos: 1, sin: 0, destroyed: false },
  ];
  world.buildingParts = [];
  const scene = new THREE.Group();
  const buildings = new THREE.Group();
  buildings.name = 'Test_Buildings';
  const geo = new THREE.BoxGeometry(8, 8, 6);
  const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ name: 'Ivory' }));
  mesh.position.set(0, 4, 0);
  buildings.add(mesh);
  const geoB = new THREE.BoxGeometry(8, 8, 6);
  const meshB = new THREE.Mesh(geoB, new THREE.MeshLambertMaterial({ name: 'Ivory' }));
  meshB.position.set(20, 4, 0);
  buildings.add(meshB);
  scene.add(buildings);

  world.bindBuildingMeshes(scene);
  const intact = mesh.geometry.index.count + meshB.geometry.index.count;
  world.obbs[0].destroyed = true;
  world.syncBuildingMeshes();
  assert.ok(mesh.geometry.index.count < intact);
  assert.equal(mesh.geometry.index.count, 0);
  assert.ok(meshB.geometry.index.count > 0);
  world.obbs[0].destroyed = false;
  world.syncBuildingMeshes();
  assert.equal(mesh.geometry.index.count + meshB.geometry.index.count, intact);
});

function makeDamageWorld() {
  const world = Object.create(GameWorld.prototype);
  world.obbs = [{
    cx: 0, cz: 0, hw: 4, hd: 3, angle: 0, h: 8, base: 0, cos: 1, sin: 0,
    destroyed: false, collapsing: false, collapseT: 0, collapseDur: 1.7,
    hits: 0, removedCount: 0, triCount: 0, obbIndex: 0, chunks: [],
    hp: 400, maxHp: 400, isBuilding: true, x: 0, z: 0, floors: 3, kind: 'residential',
    interior: null, innerTiles: null, lastHit: null,
  }];
  world.buildingParts = [];
  world.chunkGroup = new THREE.Group();
  world.rubbleGroup = new THREE.Group();
  world.interiorGroup = new THREE.Group();
  world.height = () => 0;
  world.bounds = { minX: -80, maxX: 80, minZ: -80, maxZ: 80 };
  world.data = {};
  world.collapseFinished = [];
  const scene = new THREE.Group();
  const buildings = new THREE.Group();
  buildings.name = 'Test_Buildings';
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(8, 8, 6), new THREE.MeshLambertMaterial({ name: 'Ivory' }));
  mesh.position.set(0, 4, 0);
  buildings.add(mesh);
  const windowMat = new THREE.MeshLambertMaterial({ name: 'Glazing' });
  const nearWindow = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 1.4), windowMat);
  nearWindow.position.set(4.02, 3, 0);
  nearWindow.rotation.y = Math.PI / 2;
  buildings.add(nearWindow);
  const farWindow = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 1.4), windowMat);
  farWindow.position.set(-4.02, 3, 0);
  farWindow.rotation.y = -Math.PI / 2;
  buildings.add(farWindow);
  scene.add(buildings);
  world.bindBuildingMeshes(scene);
  return { world, mesh, nearWindow, farWindow };
}

test('building hits punch a local hole and leave the rest standing', () => {
  const { world, mesh } = makeDamageWorld();
  const intact = mesh.geometry.index.count;
  world.applyBuildingHit(world.obbs[0], new THREE.Vector3(4, 3, 0), 48);
  assert.ok(world.obbs[0].removedCount > 0);
  assert.ok(mesh.geometry.index.count < intact);
  assert.ok(mesh.geometry.index.count > 0);
  assert.equal(world.obbs[0].destroyed, false);
  assert.equal(world.obbs[0].collapsing, false);
  assert.ok(world.hitsBuilding(0, 3, 0));
  world.applyBuildingHit(world.obbs[0], new THREE.Vector3(18, 2, 0), 36);
  assert.ok(world.obbs[0].removedCount > 1);
  assert.ok(mesh.geometry.index.count > 0);
});

test('building collapse sheds over time instead of vanishing at once', () => {
  const { world, mesh } = makeDamageWorld();
  const intact = mesh.geometry.index.count;
  world.beginBuildingCollapse(world.obbs[0]);
  assert.equal(world.obbs[0].destroyed, false);
  assert.equal(world.obbs[0].collapsing, true);
  assert.ok(mesh.geometry.index.count < intact);
  assert.ok(mesh.geometry.index.count > 0);
  assert.ok(world.hitsBuilding(0, 3, 0));
  const afterStart = mesh.geometry.index.count;
  world.update(0.2);
  assert.equal(world.obbs[0].destroyed, false);
  assert.ok(mesh.geometry.index.count <= afterStart);
  for (let i = 0; i < 50; i++) world.update(0.05);
  assert.equal(world.obbs[0].destroyed, true);
  assert.equal(world.obbs[0].collapsing, false);
  assert.equal(mesh.geometry.index.count, 0);
  assert.equal(world.hitsBuilding(0, 3, 0), null);
});

test('damaged buildings reveal interior floors walls and columns', () => {
  const { world } = makeDamageWorld();
  world.applyBuildingHit(world.obbs[0], new THREE.Vector3(4, 3, 0), 48);
  const interior = world.obbs[0].interior;
  assert.ok(interior);
  assert.ok(interior.children.length >= 4);
  assert.ok(world.obbs[0].innerTiles.some((tile) => tile.hidden));
  assert.ok(world.obbs[0].innerTiles.some((tile) => !tile.hidden));
  world.resetBuildings();
  assert.equal(world.obbs[0].interior, null);
  assert.equal(world.interiorGroup.children.length, 0);
});

test('revealed interior bays drop the matching facade windows', () => {
  const { world, nearWindow, farWindow } = makeDamageWorld();
  const nearIntact = nearWindow.geometry.index.count;
  const farIntact = farWindow.geometry.index.count;
  world.applyBuildingHit(world.obbs[0], new THREE.Vector3(4, 3, 0), 48);
  assert.ok(nearWindow.geometry.index.count < nearIntact);
  assert.equal(farWindow.geometry.index.count, farIntact);
  world.resetBuildings();
  assert.equal(nearWindow.geometry.index.count, nearIntact);
  assert.equal(farWindow.geometry.index.count, farIntact);
});

test('rotated building interiors stay inside the outer shell', () => {
  const { world } = makeDamageWorld();
  const b = world.obbs[0];
  b.angle = -0.5281;
  b.cos = Math.cos(b.angle);
  b.sin = Math.sin(b.angle);
  b.hw = 12;
  b.hd = 4.2;
  world.applyBuildingHit(b, new THREE.Vector3(b.cx, 3, b.cz + 4), 48);
  const pos = b.interior.children[1].geometry.attributes.position;
  let maxAbsLx = 0;
  let maxAbsLz = 0;
  for (let i = 0; i < pos.count; i++) {
    const dx = pos.getX(i) - b.cx;
    const dz = pos.getZ(i) - b.cz;
    const lx = dx * b.cos + dz * b.sin;
    const lz = -dx * b.sin + dz * b.cos;
    maxAbsLx = Math.max(maxAbsLx, Math.abs(lx));
    maxAbsLz = Math.max(maxAbsLz, Math.abs(lz));
  }
  assert.ok(maxAbsLx < b.hw - 0.35);
  assert.ok(maxAbsLz < b.hd - 0.35);
});
