import * as THREE from 'three';

// One roster per in-game volley. Keep the clicked enemy first and spread
// subsequent animations over the remaining living pieces on the board.
export function swarmRoster(unit, foes, preferred) {
  const roster = foes.filter(f => !f.dead && f.team !== unit.team &&
    Math.hypot(f.x - unit.x, f.z - unit.z) <= unit.cfg.indirectRange);
  const first = roster.indexOf(preferred);
  if (first > 0) roster.unshift(...roster.splice(first, 1));
  return roster;
}

export function swarmTarget(roster, index) {
  const live = roster.filter(f => !f.dead);
  return live.length ? live[index % live.length] : null;
}

// Scripted animation in scene space. The endpoint is bound to a game piece.
// No independent physics or collision solver is needed for this ability.
export function launchFirefly(template, unit, start, fallback, index) {
  const mesh = template.clone();
  mesh.position.copy(start);
  mesh.scale.setScalar(0.25);
  const roster = unit.swarmRoster;
  const target = swarmTarget(roster, index);
  return {
    propeller: mesh.getObjectByName('Propeller'),
    mesh, target, roster, index, start, end: fallback.clone(), elapsed: 0, age: 0,
    duration: 3.2 + (index % 3) * 0.21,
    drift: (index % 2 ? 1 : -1) * (7 + index * 1.6),
    shooter: unit, damage: unit.cfg.damageHE, splashRadius: unit.cfg.splashRadius,
    team: unit.team, ammoType: 'HE', trailTimer: 0,
  };
}

const previous = new THREE.Vector3();
const facing = new THREE.Vector3();

export function animateFirefly(f, dt, height) {
  if (f.target?.dead) {
    const next = swarmTarget(f.roster, f.index);
    if (!next) return 'expire';
    // Start a new visual segment at the current point, with no teleport.
    f.start.copy(f.mesh.position);
    f.target = next;
    f.duration = Math.max(1.1, f.duration - f.elapsed);
    f.elapsed = 0;
    f.drift *= 0.35;
  }
  if (f.target) {
    const { x, z } = f.target;
    f.end.set(x, height(x,z) + 1.35, z);
  }
  f.elapsed += dt;
  f.age += dt;
  if (f.propeller) f.propeller.rotation.z = f.index + f.age * 38;
  const t = Math.min(1, f.elapsed / f.duration);
  const arc = Math.sin(Math.PI * t);
  const { position } = f.mesh;
  previous.copy(position);
  position.lerpVectors(f.start, f.end, t*t*(3-2*t));
  position.x += arc * f.drift;
  position.z += arc * (f.index - 3.5) * 2;
  position.y += arc * (12 + (f.index % 4) * 2.2);
  facing.subVectors(position, previous);
  if (facing.lengthSq() > 0.000001) f.mesh.lookAt(facing.add(position));
  f.mesh.rotateZ(arc * Math.sign(f.drift) * 0.36);
  f.mesh.scale.setScalar(Math.min(1.48, 0.25 + f.age * 3.5));
  return t >= 1 ? 'impact' : 'flying';
}
