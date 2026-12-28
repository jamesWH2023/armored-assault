import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Group, Vector3 } from 'three';
import { getVehicleConfig } from '../src/vehicles.js';
import { swarmRoster, swarmTarget, launchFirefly, animateFirefly } from '../src/swarm.js';

const cfg = getVehicleConfig('swarm');
const unit = { x: 0, z: 0, team: 'ally', cfg };
const enemy = x => ({ x, z: 1, team: 'enemy' });
const terrain = () => 2;
const launch = roster => launchFirefly(new Group(), { ...unit, swarmRoster: roster },
  new Vector3(1, 2, 3), new Vector3(6, 4, 9), 0);

test('the carrier and UAV assets load with eight animated release points', () => {
  function asset(path) {
    const bytes = readFileSync(new URL('../public/' + path, import.meta.url));
    assert.equal(bytes.toString('ascii',0,4),'glTF');
    assert.equal(bytes.readUInt32LE(8),bytes.length);
    return JSON.parse(bytes.toString('utf8',20,20 + bytes.readUInt32LE(12)));
  }
  assert.equal(cfg.burstCount,8);
  const model = asset(cfg.glb);
  const pod = model.nodes.find(n => n.name === 'GunPivot');
  const tips = pod.children.map(i => model.nodes[i]).filter(n => n.name.startsWith('MuzzleTip'));
  assert.equal(new Set(tips.map(n => n.translation.join(','))).size, cfg.burstCount);
  const drone = asset('assets/vehicles/firefly.glb');
  const prop = drone.nodes.find(n => n.name === 'Propeller');
  assert.ok(prop.translation[2] < 0);
  assert.ok(drone.meshes[prop.mesh]);
});

test('each drone animates its own propeller independently of the template', () => {
  const template = new Group();
  const prop = new Group();
  prop.name = 'Propeller';
  template.add(prop);
  const flight = index => launchFirefly(template, { ...unit, swarmRoster: [] },
    new Vector3(), new Vector3(10, 1, 5), index);
  const a = flight(0), b = flight(1);
  animateFirefly(a, 0.02, terrain);
  assert.ok(Math.abs(a.propeller.rotation.z) > 0);
  assert.equal(Math.abs(b.propeller.rotation.z), 0);
  assert.equal(prop.rotation.z, 0);
});

test('start with the selected game piece and spread eight animations across three enemies', () => {
  const a = enemy(1), b = enemy(2), c = enemy(3);
  const roster = swarmRoster(unit, [a, b, c, unit, {...enemy(4), dead:true}, enemy(999)], c);
  assert.deepEqual(roster, [c, a, b]);
  const shots = Array.from({length: cfg.burstCount}, (_,i) => swarmTarget(roster,i));
  assert.deepEqual(shots, [c,a,b,c,a,b,c,a]);
});

test('moving piece changes the animation endpoint, including terrain height', () => {
  const a = enemy(10);
  const f = launch([a]);
  assert.equal(animateFirefly(f,1,terrain),'flying');
  a.x = 32;
  a.z = -8;
  assert.equal(animateFirefly(f,3,terrain),'impact');
  assert.ok(f.mesh.position.distanceTo(new Vector3(32,3.35,-8)) < 1e-6);
});

test('lost targets switch smoothly and an empty group expires without hitting a new wave', () => {
  const a = enemy(10), b = enemy(20);
  const f = launch([a,b]);
  animateFirefly(f,1,terrain);
  const before = f.mesh.position.clone();
  a.dead = true;
  assert.equal(animateFirefly(f,0,terrain),'flying');
  assert.equal(f.target,b);
  assert.ok(f.mesh.position.equals(before));
  b.dead = true;
  assert.equal(animateFirefly(f,0.1,terrain),'expire');
});

test('explicit terrain order keeps its own position', () => {
  const f = launch([]);
  assert.equal(animateFirefly(f,4,terrain),'impact');
  assert.ok(f.mesh.position.distanceTo(new Vector3(6,4,9)) < 1e-6);
});
