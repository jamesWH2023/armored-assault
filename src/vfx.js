import * as THREE from 'three';

/**
 * Mobile-optimized pooled VFX system:
 * - High-velocity tracer bolts
 * - Explosions, muzzle flashes, concrete dust plumes, armor ricochet sparks
 * - Tumbling 3D destruction debris chunks
 * - Persistent rising smoke from burning wrecks
 */
export class VfxSystem {
  constructor(scene) {
    this.scene = scene;
    this.particles = [];
    this.debris = [];
    this.flashes = [];
    this.smokers = [];

    // Shared lightweight geometries & materials (minimizes mobile shader compiles)
    this.sphereGeo = new THREE.IcosahedronGeometry(0.5, 1);
    this.boxGeo = new THREE.BoxGeometry(1, 1, 1);
    this.sparkGeo = new THREE.BoxGeometry(0.1, 0.1, 0.85);
    this.ringGeo = new THREE.RingGeometry(0.5, 1.0, 20);
    this.ringGeo.rotateX(-Math.PI / 2);

    this.muzzleLight = new THREE.PointLight(0xffaa44, 0, 36, 1.5);
    this.muzzleLight.position.set(0, -100, 0);
    this.scene.add(this.muzzleLight);
    this.muzzleLightTimer = 0;

    this.maxParticles = 140;
    this.maxDebris = 110;
  }

  _spawnParticle({
    pos,
    vel,
    color,
    size = 0.7,
    endSize = 2.8,
    life = 0.6,
    gravity = -4.0,
    emissive = false,
    opacity = 0.9,
    spark = false,
  }) {
    if (this.particles.length >= this.maxParticles) {
      const oldest = this.particles.shift();
      this.scene.remove(oldest.mesh);
      oldest.mesh.material.dispose();
    }
    const mat = emissive
      ? new THREE.MeshBasicMaterial({ color, transparent: true, opacity })
      : new THREE.MeshLambertMaterial({ color, transparent: true, opacity });
    const mesh = new THREE.Mesh(spark ? this.sparkGeo : this.sphereGeo, mat);
    mesh.position.copy(pos);
    mesh.scale.setScalar(size);
    if (spark && vel.lengthSq() > 0.01) {
      mesh.lookAt(pos.clone().add(vel));
    }
    this.scene.add(mesh);
    this.particles.push({
      mesh,
      vel: vel.clone(),
      size,
      endSize,
      life,
      maxLife: life,
      gravity,
      baseOpacity: opacity,
      spark,
    });
  }

  spawnMuzzleFlash(pos, dir, isHeavy = true) {
    this.muzzleLight.position.copy(pos);
    this.muzzleLight.intensity = isHeavy ? 18 : 9;
    this.muzzleLightTimer = isHeavy ? 0.13 : 0.08;

    const count = isHeavy ? 7 : 4;
    for (let i = 0; i < count; i++) {
      const spread = isHeavy ? 3.5 : 2.0;
      const v = dir.clone().multiplyScalar(isHeavy ? 10 + Math.random() * 8 : 7 + Math.random() * 5);
      v.x += (Math.random() - 0.5) * spread;
      v.y += (Math.random() - 0.5) * spread * 0.6;
      v.z += (Math.random() - 0.5) * spread;
      this._spawnParticle({
        pos: pos.clone().addScaledVector(dir, 0.3 + i * 0.15),
        vel: v,
        color: i < 3 ? 0xffd166 : 0x94a3b8,
        size: isHeavy ? (i < 3 ? 0.55 : 0.7) : 0.35,
        endSize: isHeavy ? (i < 3 ? 1.5 : 2.8) : 1.4,
        life: i < 3 ? 0.14 : 0.45,
        gravity: i < 3 ? 0 : 1.2,
        emissive: i < 3,
        opacity: i < 3 ? 0.95 : 0.52,
      });
    }
  }

  spawnExplosion(pos, scale = 1.0, style = 'he') {
    this.muzzleLight.position.copy(pos).add(new THREE.Vector3(0, 1.5, 0));
    this.muzzleLight.intensity = 22 * scale;
    this.muzzleLightTimer = 0.22;

    // Ground shockwave ring
    const ringMat = new THREE.MeshBasicMaterial({
      color: style === 'kill' ? 0xf97316 : 0xfde68a,
      transparent: true,
      opacity: 0.78,
      side: THREE.DoubleSide,
    });
    const ring = new THREE.Mesh(this.ringGeo, ringMat);
    ring.position.set(pos.x, Math.max(0.22, pos.y * 0.2), pos.z);
    ring.scale.setScalar(0.8 * scale);
    this.scene.add(ring);
    this.flashes.push({ mesh: ring, life: 0.35, maxLife: 0.35, maxScale: 9.5 * scale });

    // Fire core
    const fireCount = Math.round(7 * scale);
    for (let i = 0; i < fireCount; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = (2.5 + Math.random() * 6) * scale;
      this._spawnParticle({
        pos: pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * scale, 0.3, (Math.random() - 0.5) * scale)),
        vel: new THREE.Vector3(Math.cos(ang) * spd, 3.5 + Math.random() * 7 * scale, Math.sin(ang) * spd),
        color: i % 2 === 0 ? 0xff7b00 : 0xffdd55,
        size: 0.75 * scale,
        endSize: 3.0 * scale,
        life: 0.35 + Math.random() * 0.25,
        gravity: 1.5,
        emissive: true,
        opacity: 0.95,
      });
    }

    // Concrete dust / dark smoke plume
    const dustColor = style === 'building' ? 0xc2b8a3 : style === 'kill' ? 0x1e242b : 0x8b8579;
    const dustCount = Math.round(9 * scale);
    for (let i = 0; i < dustCount; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = (2.0 + Math.random() * 7.5) * scale;
      this._spawnParticle({
        pos: pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 1.4, 0.5, (Math.random() - 0.5) * 1.4)),
        vel: new THREE.Vector3(Math.cos(ang) * spd, 2.5 + Math.random() * 6 * scale, Math.sin(ang) * spd),
        color: dustColor,
        size: 0.9 * scale,
        endSize: 4.5 * scale,
        life: 0.8 + Math.random() * 0.7,
        gravity: 0.8,
        emissive: false,
        opacity: 0.65,
      });
    }

    // Hot sparks
    const sparkCount = style === 'ricochet' ? 14 : Math.round(8 * scale);
    for (let i = 0; i < sparkCount; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 10 + Math.random() * 14;
      this._spawnParticle({
        pos: pos.clone(),
        vel: new THREE.Vector3(Math.cos(ang) * spd, 4 + Math.random() * 10, Math.sin(ang) * spd),
        color: 0xfef08a,
        size: 0.9,
        endSize: 0.3,
        life: 0.28 + Math.random() * 0.22,
        gravity: -24,
        emissive: true,
        opacity: 1,
        spark: true,
      });
    }
  }

  spawnRicochet(pos, normal) {
    for (let i = 0; i < 12; i++) {
      const v = normal.clone().multiplyScalar(8 + Math.random() * 10);
      v.x += (Math.random() - 0.5) * 12;
      v.y += 3 + Math.random() * 8;
      v.z += (Math.random() - 0.5) * 12;
      this._spawnParticle({
        pos: pos.clone(),
        vel: v,
        color: i % 2 === 0 ? 0xffffff : 0xfbbf24,
        size: 0.85,
        endSize: 0.25,
        life: 0.26 + Math.random() * 0.18,
        gravity: -22,
        emissive: true,
        opacity: 1,
        spark: true,
      });
    }
  }

  spawnDebrisBurst(pos, count, color, impulse = 10, sizeRange = [0.35, 0.9]) {
    for (let i = 0; i < count; i++) {
      if (this.debris.length >= this.maxDebris) {
        const old = this.debris.shift();
        this.scene.remove(old.mesh);
        old.mesh.material.dispose();
      }
      const sx = sizeRange[0] + Math.random() * (sizeRange[1] - sizeRange[0]);
      const sy = sizeRange[0] + Math.random() * (sizeRange[1] - sizeRange[0]) * 0.7;
      const sz = sizeRange[0] + Math.random() * (sizeRange[1] - sizeRange[0]);
      const mat = new THREE.MeshLambertMaterial({ color });
      const mesh = new THREE.Mesh(this.boxGeo, mat);
      mesh.scale.set(sx, sy, sz);
      mesh.position.set(
        pos.x + (Math.random() - 0.5) * 2.2,
        Math.max(0.4, pos.y + Math.random() * 2.2),
        pos.z + (Math.random() - 0.5) * 2.2,
      );
      mesh.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      this.scene.add(mesh);

      const ang = Math.random() * Math.PI * 2;
      const spd = impulse * (0.4 + Math.random() * 0.85);
      this.debris.push({
        mesh,
        vel: new THREE.Vector3(Math.cos(ang) * spd, 4.5 + Math.random() * impulse * 0.8, Math.sin(ang) * spd),
        rotVel: new THREE.Vector3((Math.random() - 0.5) * 9, (Math.random() - 0.5) * 9, (Math.random() - 0.5) * 9),
        halfY: sy * 0.5,
        life: 9.0 + Math.random() * 5.0,
      });
    }
  }

  addWreckSmoker(pos) {
    this.smokers.push({ pos: pos.clone(), timer: 0, life: 22 });
    if (this.smokers.length > 6) this.smokers.shift();
  }

  clearAll() {
    for (const p of this.particles) {
      this.scene.remove(p.mesh);
      p.mesh.material.dispose();
    }
    this.particles = [];
    for (const d of this.debris) {
      this.scene.remove(d.mesh);
      d.mesh.material.dispose();
    }
    this.debris = [];
    for (const f of this.flashes) {
      this.scene.remove(f.mesh);
      f.mesh.material.dispose();
    }
    this.flashes = [];
    this.smokers = [];
    this.muzzleLight.intensity = 0;
  }

  update(dt) {
    if (this.muzzleLightTimer > 0) {
      this.muzzleLightTimer -= dt;
      if (this.muzzleLightTimer <= 0) this.muzzleLight.intensity = 0;
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.scene.remove(p.mesh);
        p.mesh.material.dispose();
        this.particles.splice(i, 1);
        continue;
      }
      p.vel.y += p.gravity * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      if (p.mesh.position.y < 0.15) {
        p.mesh.position.y = 0.15;
        p.vel.y *= -0.25;
        p.vel.x *= 0.6;
        p.vel.z *= 0.6;
      }
      const t = 1 - p.life / p.maxLife;
      const sc = p.size + (p.endSize - p.size) * t;
      p.mesh.scale.setScalar(Math.max(0.05, sc));
      p.mesh.material.opacity = p.baseOpacity * (1 - t);
      if (p.spark) {
        p.mesh.lookAt(p.mesh.position.clone().add(p.vel));
      }
    }

    for (let i = this.flashes.length - 1; i >= 0; i--) {
      const f = this.flashes[i];
      f.life -= dt;
      if (f.life <= 0) {
        this.scene.remove(f.mesh);
        f.mesh.material.dispose();
        this.flashes.splice(i, 1);
        continue;
      }
      const t = 1 - f.life / f.maxLife;
      f.mesh.scale.setScalar(0.8 + f.maxScale * t);
      f.mesh.material.opacity = 0.75 * (1 - t);
    }

    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i];
      d.life -= dt;
      if (d.life <= 0) {
        this.scene.remove(d.mesh);
        d.mesh.material.dispose();
        this.debris.splice(i, 1);
        continue;
      }
      if (d.mesh.position.y > d.halfY + 0.16 || Math.abs(d.vel.y) > 0.25) {
        d.vel.y -= 21.0 * dt;
        d.mesh.position.addScaledVector(d.vel, dt);
        d.mesh.rotation.x += d.rotVel.x * dt;
        d.mesh.rotation.y += d.rotVel.y * dt;
        d.mesh.rotation.z += d.rotVel.z * dt;
        if (d.mesh.position.y <= d.halfY + 0.14) {
          d.mesh.position.y = d.halfY + 0.14;
          d.vel.y = -d.vel.y * 0.34;
          d.vel.x *= 0.62;
          d.vel.z *= 0.62;
          d.rotVel.multiplyScalar(0.55);
          if (Math.abs(d.vel.y) < 0.8) {
            d.vel.set(0, 0, 0);
            d.rotVel.set(0, 0, 0);
          }
        }
      }
      if (d.life < 1.5) {
        d.mesh.scale.multiplyScalar(0.95);
      }
    }

    // Persistent burning wreck smoke
    for (let i = this.smokers.length - 1; i >= 0; i--) {
      const s = this.smokers[i];
      s.life -= dt;
      if (s.life <= 0) {
        this.smokers.splice(i, 1);
        continue;
      }
      s.timer -= dt;
      if (s.timer <= 0) {
        s.timer = 0.24;
        this._spawnParticle({
          pos: s.pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 1.1, 1.5, (Math.random() - 0.5) * 1.1)),
          vel: new THREE.Vector3((Math.random() - 0.5) * 1.0, 3.2 + Math.random() * 1.6, (Math.random() - 0.5) * 1.0),
          color: Math.random() < 0.22 ? 0xf97316 : 0x1b1f24,
          size: 0.7,
          endSize: 3.4,
          life: 1.6,
          gravity: 0.5,
          emissive: false,
          opacity: 0.58,
        });
      }
    }
  }
}
