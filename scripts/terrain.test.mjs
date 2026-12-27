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
