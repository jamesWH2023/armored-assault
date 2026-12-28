import { seat } from './terrain.js';
import * as THREE from 'three';

/**
 * AAA Armored Combat VFX Engine (Mobile + Desktop WebGL2)
 *
 * Replaces faceted geometric spheres with soft procedural fractal-noise cloud/fireball sprites,
 * additive muzzle-brake blast jets, directional ground dust-kick rings, velocity-stretched molten sparks,
 * permanent ground scorch craters, parabolic mortar smoke trails, and flickering burning wrecks.
 */

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Generates a soft billowing multi-lobe cloud / smoke puff texture (256x256 RGBA).
 * Eliminates hard circular / geometric sphere artifacts completely!
 */
function createCloudPuffTexture(seed = 9001, fiery = false) {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const rng = mulberry32(seed);
  ctx.clearRect(0, 0, size, size);

  const cx = size * 0.5;
  const cy = size * 0.5;

  // Build organic irregular cumulus silhouette from 26 soft overlapping radial puffs
  for (let i = 0; i < 26; i++) {
    const a = rng() * Math.PI * 2;
    const dist = Math.pow(rng(), 0.72) * size * 0.23;
    const px = cx + Math.cos(a) * dist;
    const py = cy + Math.sin(a) * dist;
    const r = size * (0.16 + rng() * 0.18);

    const g = ctx.createRadialGradient(px, py, r * 0.05, px, py, r);
    if (fiery) {
      g.addColorStop(0.0, 'rgba(255, 255, 240, 0.72)');
      g.addColorStop(0.35, 'rgba(255, 196, 86, 0.52)');
      g.addColorStop(0.72, 'rgba(235, 92, 18, 0.22)');
      g.addColorStop(1.0, 'rgba(180, 35, 0, 0.0)');
    } else {
      // Top-lit volumetric shading baked subtly into the cloud puff!
      const shade = Math.round(195 + (cy - py) * 0.55 + (rng() - 0.5) * 35);
      const v = Math.max(120, Math.min(255, shade));
      g.addColorStop(0.0, `rgba(${v}, ${v}, ${v}, 0.34)`);
      g.addColorStop(0.55, `rgba(${Math.round(v * 0.88)}, ${Math.round(v * 0.88)}, ${Math.round(v * 0.88)}, 0.18)`);
      g.addColorStop(1.0, `rgba(${Math.round(v * 0.7)}, ${Math.round(v * 0.7)}, ${Math.round(v * 0.7)}, 0.0)`);
    }
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Generates an incandescent radial bloom flash texture (for muzzle flashes, explosion cores, tracer glow).
 */
function createGlowFlashTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const cx = size * 0.5;

  const g = ctx.createRadialGradient(cx, cx, 2, cx, cx, cx);
  g.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
  g.addColorStop(0.18, 'rgba(255, 240, 175, 0.92)');
  g.addColorStop(0.45, 'rgba(255, 138, 28, 0.45)');
  g.addColorStop(0.78, 'rgba(220, 48, 8, 0.12)');
  g.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);

  // Subtle star spikes for crisp cannon flash punch
  ctx.save();
  ctx.translate(cx, cx);
  for (let i = 0; i < 6; i++) {
    ctx.rotate(Math.PI / 3);
    const sg = ctx.createLinearGradient(-cx * 0.82, 0, cx * 0.82, 0);
    sg.addColorStop(0, 'rgba(255, 210, 120, 0)');
    sg.addColorStop(0.5, 'rgba(255, 248, 210, 0.48)');
    sg.addColorStop(1, 'rgba(255, 210, 120, 0)');
    ctx.fillStyle = sg;
    ctx.fillRect(-cx * 0.82, -4, cx * 1.64, 8);
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Generates an irregular scorched blast crater decal stamped onto roads/ground after HE & mortar blasts.
 */
function createScorchCraterTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const rng = mulberry32(4409);
  const cx = size * 0.5;

  // Radial blast rays & soot streaks
  ctx.save();
  ctx.translate(cx, cx);
  for (let i = 0; i < 34; i++) {
    ctx.rotate((Math.PI * 2) / 34 + (rng() - 0.5) * 0.08);
    const len = cx * (0.55 + rng() * 0.42);
    const g = ctx.createLinearGradient(0, 0, len, 0);
    g.addColorStop(0, 'rgba(12, 11, 10, 0.72)');
    g.addColorStop(0.55, 'rgba(26, 23, 20, 0.35)');
    g.addColorStop(1, 'rgba(26, 23, 20, 0.0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(0, -6);
    ctx.lineTo(len, 0);
    ctx.lineTo(0, 6);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // Dark inner crater pit + dusty rim
  const cGrad = ctx.createRadialGradient(cx, cx, 4, cx, cx, cx * 0.65);
  cGrad.addColorStop(0.0, 'rgba(8, 8, 8, 0.90)');
  cGrad.addColorStop(0.32, 'rgba(22, 19, 16, 0.78)');
  cGrad.addColorStop(0.62, 'rgba(72, 62, 50, 0.28)');
  cGrad.addColorStop(1.0, 'rgba(72, 62, 50, 0.0)');
  ctx.fillStyle = cGrad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Generates a delicate feathered supersonic shockwave pressure-front texture (zero hard donut edges!).
 */
function createShockwaveTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const cx = size * 0.5;
  const g = ctx.createRadialGradient(cx, cx, cx * 0.68, cx, cx, cx);
  g.addColorStop(0.0, 'rgba(255, 255, 255, 0.0)');
  g.addColorStop(0.45, 'rgba(255, 244, 214, 0.14)');
  g.addColorStop(0.76, 'rgba(255, 248, 228, 0.58)');
  g.addColorStop(0.86, 'rgba(255, 255, 245, 0.85)');
  g.addColorStop(0.94, 'rgba(255, 232, 185, 0.22)');
  g.addColorStop(1.0, 'rgba(255, 220, 160, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class VfxSystem {
  constructor(scene) {
    this.scene = scene;
    this.sprites = [];
    this.sparks = [];
    this.debris = [];
    this.rings = [];
    this.scorchDecals = [];
    this.smokers = [];
    this.smokeScreens = [];

    // Procedural textures (shared across all sprites — zero GC churn)
    this.smokeTex = createCloudPuffTexture(9001, false);
    this.fireTex = createCloudPuffTexture(3317, true);
    this.glowTex = createGlowFlashTexture();
    this.scorchTex = createScorchCraterTexture();
    this.shockTex = createShockwaveTexture();

    // Shared geometries
    this.boxGeo = new THREE.BoxGeometry(1, 1, 1);
    this.sparkGeo = new THREE.BoxGeometry(0.11, 0.11, 1.35);
    this.ringGeo = new THREE.PlaneGeometry(2, 2);
    this.ringGeo.rotateX(-Math.PI / 2);
    this.decalGeo = new THREE.PlaneGeometry(1, 1);
    this.decalGeo.rotateX(-Math.PI / 2);

    // Dynamic combat flash light (illuminates tanks, foliage & buildings!)
    this.flashLight = new THREE.PointLight(0xffaa38, 0, 58, 1.45);
    this.flashLight.position.set(0, -100, 0);
    this.scene.add(this.flashLight);
    this.flashLightTimer = 0;

    this.maxSprites = 240;
    this.maxSparks = 140;
    this.maxDebris = 130;
    this.maxDecals = 36;
  }

  _triggerLight(pos, intensity, duration) {
    this.flashLight.position.copy(pos).add(new THREE.Vector3(0, 1.6, 0));
    this.flashLight.intensity = Math.max(this.flashLight.intensity, intensity);
    this.flashLightTimer = Math.max(this.flashLightTimer, duration);
  }

  _spawnSprite({
    tex,
    pos,
    vel,
    colorStart = 0xffffff,
    colorEnd = null,
    sizeStart = 1.2,
    sizeEnd = 5.5,
    life = 0.8,
    gravity = 1.0,
    drag = 1.8,
    opacity = 0.9,
    additive = false,
    spin = 0,
  }) {
    if (this.sprites.length >= this.maxSprites) {
      const old = this.sprites.shift();
      this.scene.remove(old.sprite);
      old.sprite.material.dispose();
    }
    const cStart = new THREE.Color(colorStart);
    const cEnd = colorEnd !== null ? new THREE.Color(colorEnd) : cStart.clone();
    const mat = new THREE.SpriteMaterial({
      map: tex,
      color: cStart.clone(),
      transparent: true,
      opacity,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    mat.rotation = Math.random() * Math.PI * 2;
    const sprite = new THREE.Sprite(mat);
    sprite.position.copy(pos);
    sprite.scale.set(sizeStart, sizeStart, 1);
    this.scene.add(sprite);

    this.sprites.push({
      sprite,
      vel: vel.clone(),
      cStart,
      cEnd,
      sizeStart,
      sizeEnd,
      life,
      maxLife: life,
      gravity,
      drag,
      baseOpacity: opacity,
      spin: spin || (Math.random() - 0.5) * 1.4,
    });
  }

  _spawnSpark(pos, vel, color = 0xfff0a0, size = 1.0, life = 0.45) {
    if (this.sparks.length >= this.maxSparks) {
      const old = this.sparks.shift();
      this.scene.remove(old.mesh);
      old.mesh.material.dispose();
    }
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 1.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(this.sparkGeo, mat);
    mesh.position.copy(pos);
    mesh.scale.set(size, size, size * (0.8 + vel.length() * 0.04));
    mesh.lookAt(pos.clone().add(vel));
    this.scene.add(mesh);

    this.sparks.push({ mesh, vel: vel.clone(), life, maxLife: life, size });
  }

  _spawnRing(pos, maxScale, color, life = 0.36, opacity = 0.45) {
    const mat = new THREE.MeshBasicMaterial({
      map: this.shockTex,
      color,
      transparent: true,
      opacity,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const mesh = new THREE.Mesh(this.ringGeo, mat);
    seat(mesh, this.height, pos.x, pos.z, 0, 0.24);
    mesh.scale.setScalar(0.8);
    this.scene.add(mesh);
    this.rings.push({ mesh, life, maxLife: life, maxScale, baseOpacity: opacity });
  }

  spawnScorchDecal(pos, radius) {
    if (this.scorchDecals.length >= this.maxDecals) {
      const old = this.scorchDecals.shift();
      this.scene.remove(old);
      old.material.dispose();
    }
    const mat = new THREE.MeshBasicMaterial({
      map: this.scorchTex,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(this.decalGeo, mat);
    seat(mesh, this.height, pos.x, pos.z, Math.random()*Math.PI*2, 0.205);
    mesh.scale.setScalar(radius * 2.1);
    this.scene.add(mesh);
    this.scorchDecals.push(mesh);
  }

  /**
   * High-impact Tank / Mortar / Autocannon Muzzle Blast:
   * - Incandescent core flash star + forward flame lance
   * - Side muzzle-brake gas vents (for 120mm heavy cannons)
   * - Billowing gun smoke + concentric ground dust kick wave!
   */
  spawnMuzzleFlash(pos, dir, isHeavy = true, isMortar = false) {
    this._triggerLight(pos, isHeavy ? 28 : 13, isHeavy ? 0.15 : 0.09);

    // 1. Blinding incandescent muzzle core bloom
    this._spawnSprite({
      tex: this.glowTex,
      pos: pos.clone().addScaledVector(dir, 0.35),
      vel: dir.clone().multiplyScalar(2.5),
      colorStart: 0xfff8dc,
      colorEnd: 0xff8c1a,
      sizeStart: isHeavy ? 4.4 : 2.1,
      sizeEnd: isHeavy ? 6.8 : 3.2,
      life: isHeavy ? 0.13 : 0.08,
      gravity: 0,
      drag: 4,
      opacity: 1.0,
      additive: true,
    });

    // 2. Forward flame jet lance
    const flameCount = isHeavy ? 4 : 2;
    for (let i = 0; i < flameCount; i++) {
      const spd = (isHeavy ? 14 : 9) + i * 5;
      this._spawnSprite({
        tex: this.fireTex,
        pos: pos.clone().addScaledVector(dir, 0.4 + i * 0.45),
        vel: dir.clone().multiplyScalar(spd).add(new THREE.Vector3((Math.random() - 0.5) * 2.2, (Math.random() - 0.5) * 1.8, (Math.random() - 0.5) * 2.2)),
        colorStart: 0xffe49c,
        colorEnd: 0xff5a00,
        sizeStart: isHeavy ? 1.4 : 0.75,
        sizeEnd: isHeavy ? 3.8 : 1.7,
        life: isHeavy ? 0.18 : 0.11,
        gravity: 1.5,
        drag: 5.5,
        opacity: 0.92,
        additive: true,
      });
    }

    // 3. Muzzle-brake side vents + drifting white-gray cordite gun smoke
    const side = new THREE.Vector3(-dir.z, 0, dir.x).normalize();
    if (isHeavy) {
      for (const sgn of [-1, 1]) {
        const ventVel = side.clone().multiplyScalar(sgn * (7 + Math.random() * 4)).addScaledVector(dir, 2.0);
        this._spawnSprite({
          tex: this.smokeTex,
          pos: pos.clone().addScaledVector(side, sgn * 0.4),
          vel: ventVel,
          colorStart: 0xe6e2d8,
          colorEnd: 0x9aa0a6,
          sizeStart: 1.3,
          sizeEnd: isMortar ? 6.4 : 5.2,
          life: 1.15,
          gravity: 1.1,
          drag: 2.8,
          opacity: 0.56,
        });
      }
      // Subtle shockwave ground dust kick directly under the muzzle!
      if (!isMortar) {
        this._spawnRing(new THREE.Vector3(pos.x + dir.x * 2.5, 0.2, pos.z + dir.z * 2.5), 7.5, 0xd6cab6, 0.36, 0.42);
      }
    }

    // Forward cordite smoke plume
    for (let i = 0; i < (isHeavy ? 4 : 2); i++) {
      this._spawnSprite({
        tex: this.smokeTex,
        pos: pos.clone().addScaledVector(dir, 0.8 + i * 0.5),
        vel: dir.clone().multiplyScalar((isHeavy ? 9 : 5) + Math.random() * 5).add(new THREE.Vector3((Math.random() - 0.5) * 2.5, 1.2 + Math.random() * 1.5, (Math.random() - 0.5) * 2.5)),
        colorStart: 0xdcd7cd,
        colorEnd: 0x7c8288,
        sizeStart: isHeavy ? 1.5 : 0.8,
        sizeEnd: isHeavy ? 6.2 : 2.8,
        life: isHeavy ? 1.25 : 0.65,
        gravity: 1.3,
        drag: 2.4,
        opacity: isHeavy ? 0.54 : 0.38,
      });
    }

    // Hot muzzle powder sparks
    const spCount = isHeavy ? 7 : 3;
    for (let i = 0; i < spCount; i++) {
      const v = dir.clone().multiplyScalar(18 + Math.random() * 16);
      v.x += (Math.random() - 0.5) * 7;
      v.y += (Math.random() - 0.5) * 5;
      v.z += (Math.random() - 0.5) * 7;
      this._spawnSpark(pos.clone().addScaledVector(dir, 0.5), v, 0xffe890, isHeavy ? 0.9 : 0.55, 0.22);
    }
  }

  /**
   * Continuous subtle smoke puff left behind high-arc 120mm mortar bombs & heavy shells in flight.
   */
  spawnTrailPuff(pos, isMortar = false) {
    this._spawnSprite({
      tex: this.smokeTex,
      pos: pos.clone(),
      vel: new THREE.Vector3((Math.random() - 0.5) * 0.8, 0.5 + Math.random() * 0.6, (Math.random() - 0.5) * 0.8),
      colorStart: isMortar ? 0xf2e4cc : 0xe2e8f0,
      colorEnd: 0x94a3b8,
      sizeStart: isMortar ? 0.95 : 0.45,
      sizeEnd: isMortar ? 3.8 : 1.7,
      life: isMortar ? 1.35 : 0.42,
      gravity: 0.4,
      drag: 1.8,
      opacity: isMortar ? 0.44 : 0.28,
    });
  }

  /**
   * Multi-Layered Cinematic Armored Explosion:
   *  - Blinding additive flash core + dynamic orange light
   *  - Expanding ground shockwave ring + permanent blast scorch crater decal
   *  - Billowing volumetric fireball transitioning white-yellow -> blazing orange -> deep ember
   *  - Tall dirt/concrete/charcoal geyser plume rising upward
   *  - Velocity-stretched molten sparks showering outward
   */
  spawnExplosion(pos, scale = 1.0, style = 'he') {
    const isBig = scale >= 1.35;
    this._triggerLight(pos, 32 * scale, 0.28);

    // 1. Permanent ground scorch crater on HE, mortar, building, or vehicle kill blasts!
    if (style === 'he' || style === 'mortar' || style === 'kill' || style === 'ground') {
      this.spawnScorchDecal(pos, Math.min(8.5, 2.2 * scale));
    }

    // 2. Blinding white-gold flash core
    this._spawnSprite({
      tex: this.glowTex,
      pos: pos.clone().add(new THREE.Vector3(0, 0.8 * scale, 0)),
      vel: new THREE.Vector3(0, 1.5, 0),
      colorStart: 0xffffff,
      colorEnd: 0xff7b00,
      sizeStart: 4.2 * scale,
      sizeEnd: 11.5 * scale,
      life: 0.22,
      gravity: 0,
      drag: 3,
      opacity: 1.0,
      additive: true,
    });

    // 3. Expanding feathered supersonic shockwave pressure front
    this._spawnRing(
      pos,
      (style === 'mortar' ? 11.5 : 7.5) * scale,
      style === 'kill' || style === 'mortar' ? 0xffe4b5 : 0xfef3c7,
      0.34,
      0.48,
    );
    if (isBig) {
      this._spawnRing(pos, 13.5 * scale, 0xd8cbb8, 0.52, 0.28);
    }

    // 4. Volumetric billowing fireball cloud puffs
    const fireCount = Math.min(12, Math.round(6 * scale));
    for (let i = 0; i < fireCount; i++) {
      const ang = (i / fireCount) * Math.PI * 2 + Math.random() * 0.6;
      const spd = (2.0 + Math.random() * 6.5) * scale;
      this._spawnSprite({
        tex: this.fireTex,
        pos: pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 1.4 * scale, 0.5 + Math.random() * 0.9 * scale, (Math.random() - 0.5) * 1.4 * scale)),
        vel: new THREE.Vector3(Math.cos(ang) * spd, (3.2 + Math.random() * 6.8) * scale, Math.sin(ang) * spd),
        colorStart: i % 2 === 0 ? 0xfff0b0 : 0xffaa28,
        colorEnd: 0xb82400,
        sizeStart: 2.0 * scale,
        sizeEnd: 7.2 * scale,
        life: 0.45 + Math.random() * 0.35,
        gravity: 1.8,
        drag: 2.4,
        opacity: 0.92,
        additive: true,
      });
    }

    // 5. Tall vertical dirt / concrete / black smoke geyser column!
    const smokeStart = style === 'building' ? 0xd4cab8 : style === 'kill' ? 0x2c2e33 : style === 'mortar' ? 0x6b5d4c : 0x8f8576;
    const smokeEnd = style === 'kill' ? 0x16181c : 0x5c5b58;
    const smokeCount = Math.min(18, Math.round(10 * scale));
    for (let i = 0; i < smokeCount; i++) {
      const isGeyser = i < Math.ceil(smokeCount * 0.45);
      const ang = Math.random() * Math.PI * 2;
      const spd = isGeyser ? (1.2 + Math.random() * 3.0) * scale : (3.5 + Math.random() * 7.8) * scale;
      const upSpd = isGeyser ? (8.5 + Math.random() * 9.5) * scale : (1.8 + Math.random() * 4.5) * scale;
      this._spawnSprite({
        tex: this.smokeTex,
        pos: pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 1.8 * scale, 0.6 + Math.random() * 1.2 * scale, (Math.random() - 0.5) * 1.8 * scale)),
        vel: new THREE.Vector3(Math.cos(ang) * spd, upSpd, Math.sin(ang) * spd),
        colorStart: smokeStart,
        colorEnd: smokeEnd,
        sizeStart: 2.2 * scale,
        sizeEnd: (isGeyser ? 9.5 : 8.2) * scale,
        life: 1.45 + Math.random() * 1.15,
        gravity: isGeyser ? -1.4 : 0.9,
        drag: 1.65,
        opacity: style === 'kill' ? 0.78 : 0.64,
      });
    }

    // 6. Molten flying sparks & armor spall shower
    const sparkCount = Math.min(28, Math.round(14 * scale));
    for (let i = 0; i < sparkCount; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = (9 + Math.random() * 18) * Math.min(1.5, scale);
      this._spawnSpark(
        pos.clone().add(new THREE.Vector3(0, 0.5, 0)),
        new THREE.Vector3(Math.cos(ang) * spd, 6 + Math.random() * 15 * scale, Math.sin(ang) * spd),
        i % 3 === 0 ? 0xffffff : i % 3 === 1 ? 0xffe066 : 0xff8818,
        0.75 + Math.random() * 0.65,
        0.38 + Math.random() * 0.42,
      );
    }
  }

  /**
   * Dramatic Armor Ricochet: bright white-gold spark shower + glowing deflected shell streak!
   */
  spawnRicochet(pos, normal) {
    this._triggerLight(pos, 14, 0.12);

    this._spawnSprite({
      tex: this.glowTex,
      pos: pos.clone(),
      vel: normal.clone().multiplyScalar(2),
      colorStart: 0xffffff,
      colorEnd: 0xffb703,
      sizeStart: 2.4,
      sizeEnd: 4.5,
      life: 0.15,
      gravity: 0,
      drag: 4,
      opacity: 1.0,
      additive: true,
    });

    // Deflected glowing tracer streak flying upward off the glacis!
    const deflect = normal.clone().multiplyScalar(32).add(new THREE.Vector3((Math.random() - 0.5) * 10, 22, (Math.random() - 0.5) * 10));
    this._spawnSpark(pos.clone(), deflect, 0xffffff, 1.5, 0.55);

    for (let i = 0; i < 18; i++) {
      const v = normal.clone().multiplyScalar(10 + Math.random() * 14);
      v.x += (Math.random() - 0.5) * 14;
      v.y += 4 + Math.random() * 11;
      v.z += (Math.random() - 0.5) * 14;
      this._spawnSpark(pos.clone(), v, i % 2 === 0 ? 0xffffff : 0xfbbf24, 0.85, 0.3 + Math.random() * 0.28);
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
        vel: new THREE.Vector3(Math.cos(ang) * spd, 5.2 + Math.random() * impulse * 0.85, Math.sin(ang) * spd),
        rotVel: new THREE.Vector3((Math.random() - 0.5) * 9, (Math.random() - 0.5) * 9, (Math.random() - 0.5) * 9),
        halfY: sy * 0.5,
        life: 9.0 + Math.random() * 5.0,
      });
    }
  }

  addWreckSmoker(pos) {
    this.smokers.push({ pos: pos.clone(), timer: 0, fireTimer: 0, life: 26 });
    if (this.smokers.length > 7) this.smokers.shift();
  }

  clearAll() {
    for (const s of this.sprites) {
      this.scene.remove(s.sprite);
      s.sprite.material.dispose();
    }
    this.sprites = [];
    for (const sp of this.sparks) {
      this.scene.remove(sp.mesh);
      sp.mesh.material.dispose();
    }
    this.sparks = [];
    for (const d of this.debris) {
      this.scene.remove(d.mesh);
      d.mesh.material.dispose();
    }
    this.debris = [];
    for (const r of this.rings) {
      this.scene.remove(r.mesh);
      r.mesh.material.dispose();
    }
    this.rings = [];
    for (const dec of this.scorchDecals) {
      this.scene.remove(dec);
      dec.material.dispose();
    }
    this.scorchDecals = [];
    this.smokers = [];
    this.smokeScreens = [];
    this.flashLight.intensity = 0;
  }

  /**
   * Tactical white-gray smoke grenade screen deployed by Main Battle Tanks.
   * Pops outward across a front fan of canisters and sustains dense billowing cover.
   */
  spawnSmokeScreen(pos, forwardYaw = 0, radius = 16, duration = 10) {
    const baseY = this.height ? this.height(pos.x, pos.z) : pos.y;
    const basePos = new THREE.Vector3(pos.x, baseY + 1.8, pos.z);
    // Initial bursting smoke-grenade discharges fanning slightly around the turret
    const offsets = [-1.15, -0.58, 0, 0.58, 1.15, 2.35];
    for (const aOff of offsets) {
      const a = forwardYaw + aOff;
      const dist = radius * (0.28 + Math.random() * 0.24);
      const px = pos.x - Math.sin(a) * dist;
      const pz = pos.z - Math.cos(a) * dist;
      const py = (this.height ? this.height(px, pz) : baseY) + 1.3;
      this._spawnSprite({
        tex: this.glowTex,
        pos: basePos.clone().add(new THREE.Vector3(-Math.sin(a) * 1.8, 0.8, -Math.cos(a) * 1.8)),
        vel: new THREE.Vector3(-Math.sin(a) * 5, 2.4, -Math.cos(a) * 5),
        colorStart: 0xf1f5f9,
        colorEnd: 0x94a3b8,
        sizeStart: 1.4,
        sizeEnd: 3.4,
        life: 0.22,
        gravity: 0,
        drag: 3,
        opacity: 0.72,
        additive: true,
      });
      for (let k = 0; k < 2; k++) {
        this._spawnSprite({
          tex: this.smokeTex,
          pos: new THREE.Vector3(px + (Math.random() - 0.5) * 3.5, py + Math.random() * 2.2, pz + (Math.random() - 0.5) * 3.5),
          vel: new THREE.Vector3(-Math.sin(a) * (1.8 + Math.random() * 2.2), 1.4 + Math.random() * 1.8, -Math.cos(a) * (1.8 + Math.random() * 2.2)),
          colorStart: 0xf4f7fa,
          colorEnd: 0xcbd5e1,
          sizeStart: 4.8,
          sizeEnd: 13.8,
          life: 2.8 + Math.random() * 1.2,
          gravity: -0.35,
          drag: 1.1,
          opacity: 0.88,
        });
      }
    }
    this.smokeScreens.push({
      x: pos.x,
      z: pos.z,
      radius,
      life: Math.max(0.5, duration - 1.2),
      timer: 0.15,
    });
  }

  update(dt) {
    // Dynamic explosion / muzzle flash illumination fade
    if (this.flashLightTimer > 0) {
      this.flashLightTimer -= dt;
      this.flashLight.intensity *= Math.max(0, 1 - dt * 10);
      if (this.flashLightTimer <= 0) this.flashLight.intensity = 0;
    }

    // Soft volumetric fire & smoke billboard sprites
    for (let i = this.sprites.length - 1; i >= 0; i--) {
      const s = this.sprites[i];
      s.life -= dt;
      if (s.life <= 0) {
        this.scene.remove(s.sprite);
        s.sprite.material.dispose();
        this.sprites.splice(i, 1);
        continue;
      }
      const t = 1 - s.life / s.maxLife;
      const damp = Math.exp(-s.drag * dt);
      s.vel.x *= damp;
      s.vel.z *= damp;
      s.vel.y = s.vel.y * damp + s.gravity * dt;
      s.sprite.position.addScaledVector(s.vel, dt);
      const p = s.sprite.position;
      p.y = Math.max(p.y, this.height(p.x,p.z)+0.3);

      const easeOut = 1 - Math.pow(1 - t, 2.2);
      const sc = s.sizeStart + (s.sizeEnd - s.sizeStart) * easeOut;
      s.sprite.scale.set(sc, sc, 1);
      s.sprite.material.rotation += s.spin * dt;
      s.sprite.material.color.lerpColors(s.cStart, s.cEnd, t);
      // Smooth fade-in then natural dissipation
      const fadeIn = Math.min(1, t * 8);
      const fadeOut = Math.pow(1 - t, 1.35);
      s.sprite.material.opacity = s.baseOpacity * fadeIn * fadeOut;
    }

    // Velocity-stretched glowing molten sparks
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const sp = this.sparks[i];
      sp.life -= dt;
      if (sp.life <= 0) {
        this.scene.remove(sp.mesh);
        sp.mesh.material.dispose();
        this.sparks.splice(i, 1);
        continue;
      }
      sp.vel.y -= 24.0 * dt;
      sp.mesh.position.addScaledVector(sp.vel, dt);
      const floor = this.height(sp.mesh.position.x,sp.mesh.position.z)+0.16;
      if (sp.mesh.position.y < floor) {
        sp.mesh.position.y = floor;
        sp.vel.y = -sp.vel.y * 0.42;
        sp.vel.x *= 0.72;
        sp.vel.z *= 0.72;
      }
      const t = 1 - sp.life / sp.maxLife;
      const stretch = Math.max(0.4, sp.vel.length() * 0.065) * sp.size;
      sp.mesh.scale.set(sp.size * (1 - t * 0.5), sp.size * (1 - t * 0.5), stretch);
      sp.mesh.lookAt(sp.mesh.position.clone().add(sp.vel));
      sp.mesh.material.opacity = 1 - t;
    }

    // Expanding ground shockwave rings
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.life -= dt;
      if (r.life <= 0) {
        this.scene.remove(r.mesh);
        r.mesh.material.dispose();
        this.rings.splice(i, 1);
        continue;
      }
      const t = 1 - r.life / r.maxLife;
      const ease = 1 - Math.pow(1 - t, 2.5);
      r.mesh.scale.setScalar(0.8 + r.maxScale * ease);
      r.mesh.material.opacity = r.baseOpacity * (1 - t);
    }

    // Tumbling 3D physical destruction rubble
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i];
      d.life -= dt;
      if (d.life <= 0) {
        this.scene.remove(d.mesh);
        d.mesh.material.dispose();
        this.debris.splice(i, 1);
        continue;
      }
      const floor = () => this.height(d.mesh.position.x,d.mesh.position.z) + d.halfY;
      if (d.mesh.position.y > floor() + 0.16 || Math.abs(d.vel.y) > 0.25) {
        d.vel.y -= 21.0 * dt;
        d.mesh.position.addScaledVector(d.vel, dt);
        d.mesh.rotation.x += d.rotVel.x * dt;
        d.mesh.rotation.y += d.rotVel.y * dt;
        d.mesh.rotation.z += d.rotVel.z * dt;
        if (d.mesh.position.y <= floor() + 0.14) {
          d.mesh.position.y = floor() + 0.14;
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
      if (d.life < 1.5) d.mesh.scale.multiplyScalar(0.95);
    }

    // Persistent burning armored wrecks (flickering hull fire + thick rising black smoke + drifting embers)
    for (let i = this.smokers.length - 1; i >= 0; i--) {
      const s = this.smokers[i];
      s.life -= dt;
      if (s.life <= 0) {
        this.smokers.splice(i, 1);
        continue;
      }
      s.timer -= dt;
      if (s.timer <= 0) {
        s.timer = 0.20;
        this._spawnSprite({
          tex: this.smokeTex,
          pos: s.pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 1.4, 1.5, (Math.random() - 0.5) * 1.4)),
          vel: new THREE.Vector3(0.8 + (Math.random() - 0.5) * 1.2, 3.8 + Math.random() * 2.2, (Math.random() - 0.5) * 1.2),
          colorStart: 0x26282c,
          colorEnd: 0x101215,
          sizeStart: 1.9,
          sizeEnd: 7.4,
          life: 2.3,
          gravity: 0.7,
          drag: 0.6,
          opacity: 0.68,
        });
      }
      s.fireTimer -= dt;
      if (s.fireTimer <= 0) {
        s.fireTimer = 0.14;
        this._spawnSprite({
          tex: this.fireTex,
          pos: s.pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 1.1, 1.35, (Math.random() - 0.5) * 1.1)),
          vel: new THREE.Vector3((Math.random() - 0.5) * 0.8, 2.6 + Math.random() * 1.6, (Math.random() - 0.5) * 0.8),
          colorStart: 0xffd260,
          colorEnd: 0xd93800,
          sizeStart: 1.4,
          sizeEnd: 3.0,
          life: 0.45,
          gravity: 1.2,
          drag: 1.4,
          opacity: 0.85,
          additive: true,
        });
      }
    }

    // Active MBT tactical smoke screens
    for (let i = this.smokeScreens.length - 1; i >= 0; i--) {
      const sc = this.smokeScreens[i];
      sc.life -= dt;
      if (sc.life <= 0) {
        this.smokeScreens.splice(i, 1);
        continue;
      }
      sc.timer -= dt;
      if (sc.timer <= 0) {
        sc.timer = 0.42;
        const fade = Math.min(1, sc.life / 1.8);
        for (let k = 0; k < 2; k++) {
          const ang = Math.random() * Math.PI * 2;
          const dist = Math.sqrt(Math.random()) * sc.radius * 0.65;
          const px = sc.x + Math.cos(ang) * dist;
          const pz = sc.z + Math.sin(ang) * dist;
          const py = (this.height ? this.height(px, pz) : 0) + 1.6 + Math.random() * 2.8;
          this._spawnSprite({
            tex: this.smokeTex,
            pos: new THREE.Vector3(px, py, pz),
            vel: new THREE.Vector3((Math.random() - 0.5) * 1.6, 0.9 + Math.random() * 1.1, (Math.random() - 0.5) * 1.6),
            colorStart: 0xf1f5f9,
            colorEnd: 0xbec9d6,
            sizeStart: 6.4,
            sizeEnd: 15.2,
            life: 2.3 + Math.random() * 0.9,
            gravity: -0.25,
            drag: 0.9,
            opacity: 0.82 * fade,
          });
        }
      }
    }
  }
}
