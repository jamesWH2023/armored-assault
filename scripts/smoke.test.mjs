import test from 'node:test';
import assert from 'node:assert/strict';
import { getVehicleConfig, VEHICLES } from '../src/vehicles.js';
import {
  SMOKE_DURATION,
  SMOKE_RADIUS,
  createSmokeCloud,
  updateSmokeClouds,
  isInsideSmoke,
  isSegmentBlockedBySmoke,
  isTargetConcealedBySmoke,
  shouldAutoDeploySmoke,
} from '../src/smoke.js';

test('only the main battle tank carries tactical smoke launchers', () => {
  assert.equal(getVehicleConfig('mbt').hasSmoke, true);
  for (const v of VEHICLES) {
    if (v.id !== 'mbt') assert.equal(Boolean(v.hasSmoke), false, v.id);
  }
});

test('smoke cloud conceals units inside it and expires after duration', () => {
  const clouds = [createSmokeCloud(10, 20, SMOKE_RADIUS, SMOKE_DURATION)];
  assert.equal(isInsideSmoke(10, 20, clouds), true);
  assert.equal(isInsideSmoke(10 + SMOKE_RADIUS - 0.5, 20, clouds), true);
  assert.equal(isInsideSmoke(10 + SMOKE_RADIUS + 1.0, 20, clouds), false);

  const enemy = { x: 80, z: 20 };
  const mbt = { x: 10, z: 20 };
  assert.equal(isTargetConcealedBySmoke(enemy, mbt, clouds), true);

  updateSmokeClouds(clouds, SMOKE_DURATION + 0.1);
  assert.equal(clouds.length, 0);
  assert.equal(isTargetConcealedBySmoke(enemy, mbt, clouds), false);
});

test('smoke screen blocks enemy line of sight crossing through the cloud', () => {
  const clouds = [createSmokeCloud(0, 0, 14, 10)];
  const enemy = { x: 60, z: 0 };
  const behindSmoke = { x: -40, z: 0 };
  const flankerClear = { x: 10, z: 45 };

  assert.equal(isSegmentBlockedBySmoke(enemy.x, enemy.z, behindSmoke.x, behindSmoke.z, clouds), true);
  assert.equal(isTargetConcealedBySmoke(enemy, behindSmoke, clouds), true);
  assert.equal(isSegmentBlockedBySmoke(enemy.x, enemy.z, flankerClear.x, flankerClear.z, clouds), false);
  assert.equal(isTargetConcealedBySmoke(enemy, flankerClear, clouds), false);
});

test('smoke screen handles empty or expired cloud lists safely', () => {
  const expired = [{ x: 0, z: 0, radius: 20, timeLeft: 0, maxDuration: 10 }];
  assert.equal(isInsideSmoke(0, 0, []), false);
  assert.equal(isInsideSmoke(0, 0, expired), false);
  assert.equal(isTargetConcealedBySmoke({ x: 30, z: 0 }, { x: 0, z: 0 }, expired), false);
});

test('allied MBT auto-deploys smoke under enemy fire when off cooldown and exposed', () => {
  const enemy = { team: 'enemy', x: 60, z: 0 };
  const allyMbt = { team: 'ally', dead: false, x: 0, z: 0, smokeCooldown: 0, cfg: { hasSmoke: true } };
  const allyIfv = { team: 'ally', dead: false, x: 0, z: 0, smokeCooldown: 0, cfg: { hasSmoke: false } };
  const enemyMbt = { team: 'enemy', dead: false, x: 60, z: 0, smokeCooldown: 0, cfg: { hasSmoke: true } };

  assert.equal(shouldAutoDeploySmoke(allyMbt, enemy, []), true);
  assert.equal(shouldAutoDeploySmoke(allyIfv, enemy, []), false);
  assert.equal(shouldAutoDeploySmoke(enemyMbt, { team: 'ally' }, []), false);
  assert.equal(shouldAutoDeploySmoke({ ...allyMbt, smokeCooldown: 5 }, enemy, []), false);
  assert.equal(shouldAutoDeploySmoke({ ...allyMbt, dead: true }, enemy, []), false);
  assert.equal(shouldAutoDeploySmoke(allyMbt, enemy, [createSmokeCloud(0, 0, 16, 10)]), false);
});
