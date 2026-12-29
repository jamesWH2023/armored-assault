import * as THREE from 'three';

export function repairDemoSpot(mapId, [x, z]) {
  // Keep the road maps on pavement and place the crew alongside the tank on the plaza.
  if (mapId === 'donetsk') return [x + 11, z + 6, 0.85];
  if (mapId === 'kyiv') return [x + 13, z, -1.57];
  return [x, z + 12, 0.4];
}

export function canReach(unit, target, world) {
  return Math.hypot(target.x - unit.x, target.z - unit.z) <= unit.cfg.repairRange
    && world.hasLineOfSight(unit.x, unit.z, target.x, target.z);
}

// One crew per patient. An assigned escort gets priority, then the most
// damaged nearby ally. Idle crews can service their own vehicle at half rate.
export function servicePlatoon(allies, world, dt) {
  const crews = allies.filter(u => u.cfg.repairRange && !u.dead);
  const busy = new Set();
  const available = (u, t) => t && t.team === u.team && !t.dead && t.hp > 0
    && t.hp < t.maxHp && !busy.has(t) && (u === t || canReach(u, t, world));

  for (const u of crews) {
    u.previousPatient = u.patient;
    u.patient = null;
    if (Math.abs(u.speed) > 0.5) continue;
    if (u.order?.type === 'escort' && available(u, u.order.target)) {
      u.patient = u.order.target;
      busy.add(u.patient);
    }
  }
  for (const u of crews) {
    if (u.patient || Math.abs(u.speed) > 0.5) continue;
    // Complete an ongoing job before changing to another automatic target.
    if (u.previousPatient !== u && available(u, u.previousPatient)) {
      u.patient = u.previousPatient;
      busy.add(u.patient);
      continue;
    }
    for (const t of allies) {
      if (t === u || !available(u, t)) continue;
      if (!u.patient || t.hp / t.maxHp < u.patient.hp / u.patient.maxHp) u.patient = t;
    }
    if (u.patient) busy.add(u.patient);
  }
  for (const u of crews) {
    if (!u.patient && Math.abs(u.speed) <= 0.5 && available(u, u)) u.patient = u;
    const target = u.patient;
    if (!target) continue;
    const rate = u.cfg.repairRate * (u === target ? 0.5 : 1);
    target.hp = Math.min(target.maxHp, target.hp + dt * rate);
  }
}

export function attachCrane(root) {
  const crane = root.getObjectByName('Crane');
  const boom = root.getObjectByName('Boom');
  const hook = root.getObjectByName('Hook');
  const geometry = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
  geometry.setAttribute('lineDistance', new THREE.Float32BufferAttribute([0, 0], 1));
  const link = new THREE.Line(geometry, new THREE.LineDashedMaterial({
    color: 0x49ffbe, dashSize: 0.6, gapSize: 0.24, transparent: true, opacity: 0.95
  }));
  link.visible = false;
  link.frustumCulled = false;
  root.add(link);
  return { crane, boom, hook, link };
}

const a = new THREE.Vector3(), b = new THREE.Vector3();

export function updateCrane(unit, dt) {
  const { root, service } = unit.rig;
  const { crane, boom, hook, link } = service;
  const target = unit.patient;
  const active = target && !target.dead && !unit.dead;
  let angle = 0;
  if (active) {
    b.set(0, 1.85, 0);
    target.rig.root.localToWorld(b);
    root.worldToLocal(b);
    angle = Math.atan2(b.x - crane.position.x, b.z - crane.position.z);
  }
  const delta = angle - crane.rotation.y;
  crane.rotation.y += Math.atan2(Math.sin(delta), Math.cos(delta)) * (1 - Math.exp(-5 * dt));
  boom.rotation.x = THREE.MathUtils.damp(boom.rotation.x, active ? -0.72 : 0, 5, dt);
  hook.rotation.x = -boom.rotation.x;
  link.visible = Boolean(active);
  if (link.visible) {
    a.set(0,-0.97,0);
    hook.localToWorld(a);
    root.worldToLocal(a);
    const pos = link.geometry.attributes.position;
    pos.setXYZ(0,a.x,a.y,a.z);
    pos.setXYZ(1,b.x,b.y,b.z);
    pos.needsUpdate = true;
    const distance = link.geometry.attributes.lineDistance;
    distance.setX(1, a.distanceTo(b));
    distance.needsUpdate = true;
  }
}

export function releaseCrane(unit) {
  const link = unit.rig.service?.link;
  if (!link) return;
  link.removeFromParent();
  link.geometry.dispose();
  link.material.dispose();
}
