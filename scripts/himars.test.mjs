import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { VEHICLES } from '../src/vehicles.js';

test('HIMARS pod has a distinct muzzle for every rocket under both pivots', () => {
  const cfg = VEHICLES.find(v => v.id === 'himars');
  assert.ok(cfg.rocketPod && cfg.indirectRange > 0 && cfg.damageHE > 0);
  assert.equal(cfg.burstCount, 6);
  assert.ok(cfg.burstGap > 0 && cfg.burstGap * (cfg.burstCount - 1) < cfg.reloadTime);
  const glb = readFileSync(new URL('../public/' + cfg.glb, import.meta.url));
  assert.equal(glb.toString('ascii', 0, 4), 'glTF');
  assert.equal(glb.readUInt32LE(8), glb.length);
  const { nodes } = JSON.parse(glb.toString('utf8', 20, 20 + glb.readUInt32LE(12)));
  const children = node => node.children.map(index => nodes[index]);
  const mount = children(nodes.find(n => n.name === 'TurretPivot'));
  assert.ok(mount.some(n => n.name === 'Lift'));
  const pod = children(mount.find(n => n.name === 'GunPivot'));
  assert.ok(pod.some(n => n.name === 'LiftAnchor'));
  const tips = pod.filter(n => n.name.startsWith('MuzzleTip'));
  assert.equal(tips.length, cfg.burstCount);
  assert.equal(new Set(tips.map(t => t.translation.join(','))).size, cfg.burstCount);
  assert.ok(tips.every(t => t.translation[2] < 0));
});
