import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { campaignOutcome, missions, TONGAN_SPAWNS } from '../src/campaign.js';
import { GameWorld } from '../src/world.js';
import { VEHICLES } from '../src/vehicles.js';

for (const mission of missions) {
  test('campaign has distinct, unobstructed enemy positions on ' + mission.map, () => {
    const file = mission.map === 'tongan' ? 'data' : mission.map;
    const data = JSON.parse(readFileSync(new URL('../public/assets/world_' + file + '.json', import.meta.url)));
    const world = Object.assign(Object.create(GameWorld.prototype), {
      data, bounds: data.bounds || { minX: -260, maxX: 390, minZ: -300, maxZ: 340 },
      obbs: data.obbs.map(b => ({ ...b, cos: Math.cos(b.angle), sin: Math.sin(b.angle) })),
    });
    const points = data.enemySpawns || TONGAN_SPAWNS;
    const used = [];
    for (const [id, slot] of mission.enemies) {
      const cfg = VEHICLES.find(v => v.id === id);
      assert.ok(cfg && cfg.reloadTime > 0);
      const [x, z] = points[slot];
      assert.ok(!world.isPointBlocked(x, z, cfg.radius + 0.7));
      assert.ok(used.every(p => Math.hypot(p.x - x, p.z - z) > p.radius + cfg.radius + 0.6));
      used.push({ x, z, radius: cfg.radius });
    }
  });
}

test('each map has one mission with a finite roster', () => {
  assert.deepEqual(missions.map(m => [m.map, m.enemies.length]), [
    ['tongan', 5], ['kyiv', 6], ['kharkiv', 7],
  ]);
});

test('last kill ends the mission even before wrecks disappear', () => {
  const allies = [{ dead: false }];
  const enemies = [{ dead: true }, { dead: false }];
  assert.equal(campaignOutcome(allies, enemies), null);
  enemies[1].dead = true;
  assert.equal(campaignOutcome(allies, enemies), 'victory');
  assert.equal(campaignOutcome(allies, []), 'victory');
});

test('a destroyed platoon loses even if both sides fall in the same frame', () => {
  assert.equal(campaignOutcome([{ dead: true }], [{ dead: false }]), 'gameover');
  assert.equal(campaignOutcome([{ dead: true }], [{ dead: true }]), 'gameover');
});
