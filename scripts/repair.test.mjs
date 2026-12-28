import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { VEHICLES, getVehicleConfig } from '../src/vehicles.js';
import { repairDemoSpot, servicePlatoon } from '../src/repair.js';

const clear = { hasLineOfSight: () => true };
function vehicle(id = 'repair', damage = 0) {
  const cfg = getVehicleConfig(id);
  return { cfg, team: 'ally', x: 0, z: 0, speed: 0, hp: cfg.maxHp - damage,
    maxHp: cfg.maxHp, dead: false };
}

for (const mapId of ['tongan', 'kyiv', 'kharkiv']) {
  test('repair practice starts in service range on ' + mapId, () => {
    const file = mapId === 'tongan' ? 'world_data' : 'world_' + mapId;
    const map = JSON.parse(readFileSync(new URL('../public/assets/' + file + '.json', import.meta.url)));
    const tank = vehicle('mbt', 200), crew = vehicle();
    const [, x, z] = map.startFormation?.[0] ?? ['mbt', 110, 170];
    tank.x = x;
    tank.z = z;
    [crew.x, crew.z] = repairDemoSpot(mapId, [x, z]);
    const distance = Math.hypot(crew.x - x, crew.z - z);
    assert.ok(distance > tank.cfg.radius + crew.cfg.radius + 0.6);
    assert.ok(distance <= crew.cfg.repairRange, 'spawn distance: ' + distance);
    crew.order = { type: 'escort', target: tank };
    servicePlatoon([tank, crew], clear, 1 / 60);
    assert.equal(crew.patient, tank);
    assert.ok(tank.hp > tank.maxHp - 200);
  });
}

for (const cfg of VEHICLES) {
  test('ARV services ' + cfg.id + ' at the range boundary and stops at full health', () => {
    const arv = vehicle(), t = vehicle(cfg.id, 100);
    t.x = arv.cfg.repairRange;
    servicePlatoon([arv,t], clear, 1);
    assert.equal(arv.patient, t);
    assert.equal(t.hp,t.maxHp - 40);
    servicePlatoon([arv,t],clear,1);
    assert.equal(t.hp,t.maxHp);
    servicePlatoon([arv,t],clear,1);
    assert.equal(arv.patient, null);
  });
}

test('choose by fraction lost, keep working and respect escort priority', () => {
  const arv = vehicle(), tank = vehicle('mbt',500), rocket = vehicle('himars',300);
  const units = [arv,tank,rocket];
  servicePlatoon(units,clear,1);
  assert.equal(arv.patient,rocket);
  servicePlatoon(units,clear,1);
  assert.equal(arv.patient,rocket);
  arv.order = { type:'escort',target:tank };
  servicePlatoon(units,clear,1);
  assert.equal(arv.patient,tank);
  tank.dead = true;
  servicePlatoon(units,clear,1);
  assert.equal(arv.patient,rocket);
});

test('moving, blocked or destroyed crews cannot repair through buildings', () => {
  const arv = vehicle(), tank = vehicle('mbt',120);
  const units = [arv,tank];
  servicePlatoon(units,{hasLineOfSight:()=>false},1);
  arv.speed = -4;
  servicePlatoon(units,clear,1);
  arv.speed = 0;
  arv.dead = true;
  servicePlatoon(units,clear,1);
  assert.equal(tank.hp,tank.maxHp-120);
});

test('exclude enemy, distant and destroyed vehicles, and use half-rate self-service', () => {
  const arv = vehicle('repair',100);
  const enemy = {...vehicle('ifv',90),team:'enemy'};
  const far = {...vehicle('ifv',90),x:19};
  const wreck = {...vehicle('ifv'),hp:0,dead:true};
  servicePlatoon([arv,enemy,far,wreck],clear,1);
  assert.equal(arv.patient,arv);
  assert.equal(arv.hp,arv.maxHp-70);
  assert.equal(enemy.hp,enemy.maxHp-90);
  assert.equal(far.hp,far.maxHp-90);
  assert.equal(wreck.hp,0);
});

test('multiple crews share work without stacking, independent of frame rate', () => {
  for (const hz of [30,60,120]) {
    const crews = [vehicle(),vehicle(),vehicle()];
    const t = vehicle('swarm',300), other = vehicle('spm',180);
    for (const u of crews) u.order={type:'escort',target:t};
    for(let i=0;i<hz;i++) servicePlatoon([...crews,t,other],clear,1/hz);
    assert.equal(t.hp,t.maxHp-240);
    assert.equal(other.hp,other.maxHp-120);
  }
});

test('ARV asset exports nested movable crane, boom and hook', () => {
  const asset = readFileSync(new URL('../public/assets/vehicles/repair.glb', import.meta.url));
  const {nodes} = JSON.parse(asset.toString('utf8',20,20+asset.readUInt32LE(12)));
  const child = (parent, name) => parent.children.map(i=>nodes[i]).find(n=>n.name===name);
  const crane = nodes.find(n=>n.name==='Crane');
  assert.ok(child(child(crane,'Boom'),'Hook'));
});
