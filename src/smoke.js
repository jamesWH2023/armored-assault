export const SMOKE_DURATION = 10.0;
export const SMOKE_COOLDOWN = 22.0;
export const SMOKE_RADIUS = 16.0;

/**
 * Create a tactical smoke screen zone centered at (x, z).
 */
export function createSmokeCloud(x, z, radius = SMOKE_RADIUS, duration = SMOKE_DURATION) {
  return {
    x,
    z,
    radius,
    timeLeft: duration,
    maxDuration: duration,
  };
}

/**
 * Advance active smoke clouds and drop expired ones.
 */
export function updateSmokeClouds(clouds, dt) {
  if (!clouds?.length) return;
  for (let i = clouds.length - 1; i >= 0; i--) {
    clouds[i].timeLeft -= dt;
    if (clouds[i].timeLeft <= 0) clouds.splice(i, 1);
  }
}

/**
 * True if point (x, z) is inside any active smoke screen.
 */
export function isInsideSmoke(x, z, clouds, pad = 0) {
  if (!clouds?.length) return false;
  for (let i = 0; i < clouds.length; i++) {
    const c = clouds[i];
    if (c.timeLeft <= 0) continue;
    const r = c.radius + pad;
    const dx = x - c.x;
    const dz = z - c.z;
    if (dx * dx + dz * dz <= r * r) return true;
  }
  return false;
}

/**
 * True if the 2D line segment (ax, az) -> (bx, bz) touches or ends inside any active smoke cloud.
 */
export function isSegmentBlockedBySmoke(ax, az, bx, bz, clouds) {
  if (!clouds?.length) return false;
  const vx = bx - ax;
  const vz = bz - az;
  const lenSq = vx * vx + vz * vz;

  for (let i = 0; i < clouds.length; i++) {
    const c = clouds[i];
    if (c.timeLeft <= 0) continue;
    const rSq = c.radius * c.radius;

    // Target inside smoke screen is always concealed
    const tdx = bx - c.x;
    const tdz = bz - c.z;
    if (tdx * tdx + tdz * tdz <= rSq) return true;

    // Segment intersects smoke disc
    let t = 0;
    if (lenSq > 1e-6) {
      t = ((c.x - ax) * vx + (c.z - az) * vz) / lenSq;
      if (t < 0) t = 0;
      else if (t > 1) t = 1;
    }
    const px = ax + vx * t;
    const pz = az + vz * t;
    const dx = px - c.x;
    const dz = pz - c.z;
    if (dx * dx + dz * dz <= rSq) return true;
  }
  return false;
}

/**
 * True when an enemy unit cannot acquire, aim at, or fire on `target` due to smoke.
 */
export function isTargetConcealedBySmoke(attacker, target, clouds) {
  if (!attacker || !target || !clouds?.length) return false;
  return isSegmentBlockedBySmoke(attacker.x, attacker.z, target.x, target.z, clouds);
}

/**
 * True when an allied vehicle should automatically pop smoke in response to incoming enemy fire.
 */
export function shouldAutoDeploySmoke(unit, attacker, clouds) {
  if (!unit || unit.dead || unit.team !== 'ally' || !unit.cfg?.hasSmoke) return false;
  if (!attacker || attacker.team !== 'enemy') return false;
  if ((unit.smokeCooldown || 0) > 0) return false;
  if (isInsideSmoke(unit.x, unit.z, clouds)) return false;
  return true;
}
