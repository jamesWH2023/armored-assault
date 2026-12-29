import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Texture } from 'three';
import { cityBuildings } from '../src/architecture.js';
import { missions } from '../src/campaign.js';
import { GameWorld } from '../src/world.js';
import { makeHeight } from '../src/terrain.js';

const dataFor = (id) => JSON.parse(readFileSync(new URL('../public/assets/world_' + id + '.json', import.meta.url)));

for (const { map } of missions) {
  test(map + ' buildings have UVs, glazing and individually removable surfaces', () => {
    const data = dataFor(map);
    const city = cityBuildings(data, makeHeight(data.terrainProfile || true), new Texture());
    const world = Object.create(GameWorld.prototype);
    world.obbs = data.obbs.map((b) => ({ ...b, triCount: 0 }));
    world.buildingParts = [];
    world.bindBuildingMeshes(city);
    assert.equal(world.buildingParts.length, 3);
    const counts = world.obbs.map(() => 0);
    for (const part of world.buildingParts) {
      const { position, normal, color, uv } = part.mesh.geometry.attributes;
      assert.ok(position.array.every(Number.isFinite));
      assert.ok(normal.array.every(Number.isFinite));
      assert.equal(uv.count, position.count);
      assert.equal(color.count, position.count);
      assert.ok(uv.array.every((n) => n >= 0 && n <= 1));
      assert.equal(part.triObb.length, part.mesh.userData.footprints.length);
      if (part.isWindow) for (const i of part.triObb) counts[i]++;
    }
    assert.ok(counts.every((n) => n > 0));
    const total = () => city.children.reduce((sum, m) => sum + m.geometry.index.count / 3, 0);
    const initial = total();
    for (const building of world.obbs) {
      assert.ok(building.triCount > 0);
      building.destroyed = true;
    }
    world.syncBuildingMeshes();
    assert.equal(total(), 0);
    world.obbs[0].destroyed = false;
    world.syncBuildingMeshes();
    assert.equal(total(), world.obbs[0].triCount);
    world.restoreBuildingMeshes();
    assert.equal(total(), initial);
  });
}

test('Donetsk plaza, both bridges, and all starting positions are clear', () => {
  const data = dataFor('donetsk');
  const height = makeHeight(data.terrainProfile);
  const world = Object.assign(Object.create(GameWorld.prototype), {
    data,
    bounds: data.bounds,
    obbs: data.obbs.map((b) => ({ ...b, cos: Math.cos(b.angle), sin: Math.sin(b.angle) })),
  });
  for (const [, x, z] of [
    ...data.startFormation,
    ...data.freeSpawns,
    ['repair', -19, 71],
    ['reinforce', ...data.reinforceSpawn],
  ]) {
    assert.equal(world.isPointBlocked(x, z, 4.2), false);
    assert.ok(data.destructiblesSpec.every((p) => Math.hypot(p.x - x, p.z - z) > 6));
  }
  assert.ok(world.isSegmentClear(-30, 65, -30, -46, 4));
  for (const z of [0, -119]) {
    assert.equal(height(134, z), 0);
    assert.ok(world.isSegmentClear(106, z, 163, z, 4));
  }
  assert.equal(world.isPointBlocked(134, 42), true);
});
