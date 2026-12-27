import * as THREE from 'three';

/**
 * Tactical Bomber Airstrike System (轰炸机地毯式空袭)
 *
 * - Detailed procedural twin-engine swept-wing tactical strike bomber (with glowing afterburners,
 *   wingtip strobes, underwing FAB-500 pylons, and white wingtip contrails)
 * - Ground corridor preview + red smoke flare beacons at target strip
 * - Releases a rippled stick of 6 heavy 500kg aerial bombs that arc nose-down into massive
 *   carpet-bombing explosions with permanent craters, building/barricade demolition & enemy obliteration
 */

function buildBomberMesh() {
  const group = new THREE.Group();

  const bodyMat = new THREE.MeshStandardMaterial({ color: 0x6e8091, metalness: 0.38, roughness: 0.44 });
  const bellyMat = new THREE.MeshStandardMaterial({ color: 0x9db4c6, metalness: 0.22, roughness: 0.55 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x222930, metalness: 0.6, roughness: 0.35 });
  const canopyMat = new THREE.MeshStandardMaterial({ color: 0x16394c, metalness: 0.35, roughness: 0.12 });
  const flameMat = new THREE.MeshBasicMaterial({
    color: 0xffa62b,
    transparent: true,
    opacity: 0.92,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const coreMat = new THREE.MeshBasicMaterial({
    color: 0xe0f2fe,
    transparent: true,
    opacity: 0.95,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  // Aircraft faces -Z locally (standard Three.js forward!)
  // Sleek fuselage + pointed radome nose
  const fuselage = new THREE.Mesh(new THREE.BoxGeometry(2.1, 1.35, 13.5), bodyMat);
  fuselage.castShadow = true;
  group.add(fuselage);

  const belly = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.42, 11.8), bellyMat);
  belly.position.set(0, -0.68, 0.2);
  group.add(belly);

  const nose = new THREE.Mesh(new THREE.ConeGeometry(1.08, 4.6, 8), darkMat);
  nose.rotation.x = -Math.PI * 0.5;
  nose.position.set(0, -0.05, -9.0);
  nose.castShadow = true;
  group.add(nose);

  // Raised tandem cockpit canopy
  const canopy = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.72, 3.4), canopyMat);
  canopy.position.set(0, 0.86, -4.6);
  group.add(canopy);

  // Swept-back main delta/variable wings (left & right)
  const wingShape = new THREE.Shape();
  wingShape.moveTo(0, 0);
  wingShape.lineTo(8.8, 3.8);
  wingShape.lineTo(8.8, 5.4);
  wingShape.lineTo(0, 4.8);
  wingShape.closePath();
  const wingGeo = new THREE.ExtrudeGeometry(wingShape, { depth: 0.26, bevelEnabled: false });
  wingGeo.rotateX(Math.PI * 0.5);

  const wingR = new THREE.Mesh(wingGeo, bodyMat);
  wingR.position.set(0.95, 0.12, -2.0);
  wingR.castShadow = true;
  group.add(wingR);

  const wingL = wingR.clone();
  wingL.scale.x = -1;
  wingL.position.x = -0.95;
  group.add(wingL);

  // Swept horizontal tailplanes
  const tailShape = new THREE.Shape();
  tailShape.moveTo(0, 0);
  tailShape.lineTo(4.0, 1.9);
  tailShape.lineTo(4.0, 3.0);
  tailShape.lineTo(0, 2.5);
  tailShape.closePath();
  const tailGeo = new THREE.ExtrudeGeometry(tailShape, { depth: 0.16, bevelEnabled: false });
  tailGeo.rotateX(Math.PI * 0.5);

  const tailR = new THREE.Mesh(tailGeo, bodyMat);
  tailR.position.set(0.85, 0.1, 4.4);
  group.add(tailR);
  const tailL = tailR.clone();
  tailL.scale.x = -1;
  tailL.position.x = -0.85;
  group.add(tailL);

  // Twin canted vertical tail fins
  for (const sgn of [-1, 1]) {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.18, 2.55, 2.6), bodyMat);
    fin.position.set(sgn * 1.12, 1.45, 5.1);
    fin.rotation.z = -sgn * 0.18;
    fin.castShadow = true;
    group.add(fin);

    // Side jet intake + engine nacelle
    const nac = new THREE.Mesh(new THREE.CylinderGeometry(0.54, 0.62, 6.2, 10), darkMat);
    nac.rotation.x = Math.PI * 0.5;
    nac.position.set(sgn * 0.78, -0.1, 4.1);
    group.add(nac);

    // Glowing afterburner exhaust plumes
    const abOuter = new THREE.Mesh(new THREE.ConeGeometry(0.46, 3.6, 10), flameMat);
    abOuter.rotation.x = Math.PI * 0.5;
    abOuter.position.set(sgn * 0.78, -0.1, 8.9);
    group.add(abOuter);

    const abInner = new THREE.Mesh(new THREE.ConeGeometry(0.24, 2.2, 8), coreMat);
    abInner.rotation.x = Math.PI * 0.5;
    abInner.position.set(sgn * 0.78, -0.1, 8.2);
    group.add(abInner);

    // Wingtip navigation lights (Red port / Green starboard)
    const nav = new THREE.Mesh(
      new THREE.SphereGeometry(0.24, 8, 8),
      new THREE.MeshBasicMaterial({ color: sgn < 0 ? 0xff2a2a : 0x22ff66 }),
    );
    nav.position.set(sgn * 9.75, 0.05, 2.6);
    group.add(nav);
  }

  return group;
}

function buildBombMesh() {
  const g = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.CylinderGeometry(0.22, 0.28, 2.1, 8),
    new THREE.MeshLambertMaterial({ color: 0x2d353c }),
  );
  body.rotation.x = Math.PI * 0.5;
  const nose = new THREE.Mesh(
    new THREE.ConeGeometry(0.22, 0.65, 8),
    new THREE.MeshLambertMaterial({ color: 0xf59e0b }),
  );
  nose.rotation.x = Math.PI * 0.5;
  nose.position.z = 1.35;
  const fin1 = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.06, 0.55), new THREE.MeshLambertMaterial({ color: 0x475569 }));
  fin1.position.z = -0.95;
  const fin2 = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.72, 0.55), new THREE.MeshLambertMaterial({ color: 0x475569 }));
  fin2.position.z = -0.95;
  g.add(body, nose, fin1, fin2);
  return g;
}

export class AirstrikeSystem {
  constructor(scene, vfx, sound, onBombImpact) {
    this.scene = scene;
    this.vfx = vfx;
    this.sound = sound;
    this.onBombImpact = onBombImpact;

    this.bomberTemplate = null;
    this.strikes = [];
    this.bombs = [];
    this.cooldown = 0;
    this.cooldownDuration = 28.0;

    // Ground carpet-bombing corridor preview (visible while aiming airstrike)
    this.previewGroup = this._buildCorridorMarker(0.75);
    this.previewGroup.visible = false;
    this.scene.add(this.previewGroup);
  }

  setBomberTemplate(templateScene) {
    this.bomberTemplate = templateScene;
  }

  _spawnBomberInstance() {
    if (!this.bomberTemplate) {
      return { root: buildBomberMesh(), wingL: null, wingR: null, afterburners: [] };
    }
    const root = new THREE.Group();
    const model = this.bomberTemplate.clone(true);
    let wingL = null;
    let wingR = null;
    model.traverse((obj) => {
      if (obj.isMesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
      }
      if (obj.name === 'WingPivot_L') wingL = obj;
      else if (obj.name === 'WingPivot_R') wingR = obj;
    });
    root.add(model);

    // 4x GE F101-GE-102 glowing supersonic Mach-diamond afterburner plumes!
    // Exact nozzle coordinates from Blender B-1B (X = ±2.54, ±3.66; Y_three = -0.76; Z_three = +9.05)
    const flameMat = new THREE.MeshBasicMaterial({
      color: 0xff9a28,
      transparent: true,
      opacity: 0.90,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const coreMat = new THREE.MeshBasicMaterial({
      color: 0xdcf4ff,
      transparent: true,
      opacity: 0.96,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const afterburners = [];
    for (const nx of [-3.66, -2.54, 2.54, 3.66]) {
      const abGroup = new THREE.Group();
      abGroup.position.set(nx, -0.76, 9.05);

      const abOuter = new THREE.Mesh(new THREE.ConeGeometry(0.38, 4.4, 10), flameMat);
      abOuter.rotation.x = Math.PI * 0.5;
      abOuter.position.z = 2.15;
      abGroup.add(abOuter);

      const abInner = new THREE.Mesh(new THREE.ConeGeometry(0.20, 2.7, 8), coreMat);
      abInner.rotation.x = Math.PI * 0.5;
      abInner.position.z = 1.30;
      abGroup.add(abInner);

      root.add(abGroup);
      afterburners.push(abGroup);
    }

    // Wingtip navigation lights (attached to swing-wing pivots so they sweep with the wings!)
    const navRed = new THREE.Mesh(new THREE.SphereGeometry(0.26, 8, 8), new THREE.MeshBasicMaterial({ color: 0xff2a2a }));
    const navGreen = new THREE.Mesh(new THREE.SphereGeometry(0.26, 8, 8), new THREE.MeshBasicMaterial({ color: 0x22ff66 }));
    if (wingL) {
      navRed.position.set(-8.85, -0.16, 9.55);
      wingL.add(navRed);
    }
    if (wingR) {
      navGreen.position.set(8.85, -0.16, 9.55);
      wingR.add(navGreen);
    }

    // Tail fin anti-collision white strobe at top of B-1B vertical stabilizer
    const tailStrobe = new THREE.Mesh(new THREE.SphereGeometry(0.24, 8, 8), new THREE.MeshBasicMaterial({ color: 0xf8fafc }));
    tailStrobe.position.set(0, 6.82, 14.55);
    root.add(tailStrobe);

    return { root, wingL, wingR, afterburners };
  }

  _buildCorridorMarker(opacity = 0.72) {
    const g = new THREE.Group();
    // 58m long x 20m wide red-amber carpet bombing strip
    const rectMat = new THREE.MeshBasicMaterial({
      color: 0xef4444,
      transparent: true,
      opacity: opacity * 0.28,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const rect = new THREE.Mesh(new THREE.PlaneGeometry(20, 58, 5, 15).rotateX(-Math.PI / 2), rectMat);
    g.add(rect);

    // Crisp dashed border frame & flight direction chevrons
    const borderMat = new THREE.MeshBasicMaterial({ color: 0xf97316, transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false });
    for (const sgn of [-1, 1]) {
      const sideBar = new THREE.Mesh(new THREE.PlaneGeometry(0.65, 58, 1, 15).rotateX(-Math.PI / 2), borderMat);
      sideBar.position.x = sgn * 10;
      g.add(sideBar);
      const endBar = new THREE.Mesh(new THREE.PlaneGeometry(20, 0.65, 5, 1).rotateX(-Math.PI / 2), borderMat);
      endBar.position.z = sgn * 29;
      g.add(endBar);
    }

    // 3 directional flight chevrons pointing along -Z
    const chevMat = new THREE.MeshBasicMaterial({ color: 0xfde047, transparent: true, opacity: opacity * 0.9, side: THREE.DoubleSide, depthWrite: false });
    for (const cz of [16, 0, -16]) {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(3.2, 5.2, 3).rotateX(-Math.PI / 2), chevMat);
      cone.position.set(0, 0.08, cz);
      g.add(cone);
    }

    g.position.y = 0.34;
    return g;
  }

  _placeMarker(group, x, z, yaw) {
    group.position.set(x, 0.36, z);
    group.rotation.y = yaw;
    const c = Math.cos(yaw), s = Math.sin(yaw);
    for (const part of group.children) {
      const p = part.geometry.attributes.position;
      if (part.geometry.type === 'ConeGeometry') {
        part.position.y = 0.08 + this.height(x+s*part.position.z,z+c*part.position.z);
        continue;
      }
      for (let i=0; i<p.count; i++) {
        const dx = part.position.x + p.getX(i), dz = part.position.z + p.getZ(i);
        p.setY(i, this.height(x+c*dx+s*dz,z+c*dz-s*dx));
      }
      p.needsUpdate = true;
      part.geometry.computeBoundingSphere();
    }
  }

  showPreview(x, z, yaw) {
    this._placeMarker(this.previewGroup,x,z,yaw);
    this.previewGroup.visible = true;
  }

  hidePreview() {
    this.previewGroup.visible = false;
  }

  canCall() {
    return this.cooldown <= 0.05;
  }

  /**
   * Launches a tactical bomber run centered on (tx, tz) flying along heading `yaw` (-Z forward).
   */
  callAirstrike(tx, tz, yaw) {
    this.cooldown = this.cooldownDuration;
    this.hidePreview();

    const dirX = -Math.sin(yaw);
    const dirZ = -Math.cos(yaw);
    const altitude = 54 + this.height(tx,tz);
    const speed = 104; // m/s fast tactical strike jet!

    // Start 240m behind target so player sees & hears the bomber roar in across the skyline
    const startX = tx - dirX * 240;
    const startZ = tz - dirZ * 240;

    const { root: mesh, wingL, wingR, afterburners } = this._spawnBomberInstance();
    mesh.position.set(startX, altitude, startZ);
    mesh.rotation.y = yaw;
    this.scene.add(mesh);

    // Active ground target corridor beacon (fades after bombs land)
    const marker = this._buildCorridorMarker(0.85);
    this._placeMarker(marker,tx,tz,yaw);
    this.scene.add(marker);

    // Precompute 6 carpet-bombing release slots evenly spaced along the 56m corridor
    const bombCount = 6;
    const dropSlots = [];
    for (let i = 0; i < bombCount; i++) {
      const along = -24 + i * 9.6; // -24m .. +24m across target center
      const lateral = (i % 2 === 0 ? -1 : 1) * (1.8 + Math.random() * 2.2);
      const rightX = Math.cos(yaw);
      const rightZ = -Math.sin(yaw);
      dropSlots.push({
        targetX: tx + dirX * along + rightX * lateral,
        targetZ: tz + dirZ * along + rightZ * lateral,
        triggerDist: 240 + along - 62, // Release 62m before bomb impact spot so arc lands dead-on!
        dropped: false,
      });
    }

    this.sound.playJetFlyby();

    this.strikes.push({
      mesh,
      wingL,
      wingR,
      afterburners,
      marker,
      x: startX,
      y: altitude,
      z: startZ,
      tx,
      tz,
      yaw,
      dirX,
      dirZ,
      speed,
      traveled: 0,
      maxTravel: 560,
      contrailTimer: 0,
      flareTimer: 0,
      dropSlots,
    });
  }

  _releaseBomb(strike, slot) {
    const mesh = buildBombMesh();
    const startPos = new THREE.Vector3(strike.x, strike.y - 1.2, strike.z);
    mesh.position.copy(startPos);
    this.scene.add(mesh);

    const gravity = -34.0;
    const drop = startPos.y - this.height(slot.targetX,slot.targetZ) - 0.25;
    const tFall = (Math.sqrt(4 - 2*gravity*drop)-2) / -gravity;
    const vx = (slot.targetX - startPos.x) / tFall;
    const vz = (slot.targetZ - startPos.z) / tFall;
    const vel = new THREE.Vector3(vx, -2.0, vz);
    mesh.lookAt(startPos.clone().add(vel));

    this.sound.playBombWhistle(Math.max(0, tFall - 0.72));

    this.bombs.push({
      mesh,
      pos: startPos,
      vel,
      gravity,
      trailTimer: 0,
    });
  }

  getRadarInfo() {
    return this.strikes.map((s) => ({
      x: s.x,
      z: s.z,
      yaw: s.yaw,
      tx: s.tx,
      tz: s.tz,
    }));
  }

  clearAll() {
    this.hidePreview();
    for (const s of this.strikes) {
      this.scene.remove(s.mesh);
      this.scene.remove(s.marker);
    }
    this.strikes = [];
    for (const b of this.bombs) {
      this.scene.remove(b.mesh);
    }
    this.bombs = [];
  }

  update(dt) {
    if (this.cooldown > 0) this.cooldown = Math.max(0, this.cooldown - dt);

    // 1. Update active strike bombers
    for (let i = this.strikes.length - 1; i >= 0; i--) {
      const s = this.strikes[i];
      const step = s.speed * dt;
      s.x += s.dirX * step;
      s.z += s.dirZ * step;
      s.traveled += step;

      // Subtle dynamic banking roll on ingress & egress
      const bank = s.traveled < 100 ? -0.14 : s.traveled > 340 ? 0.24 : 0;
      s.mesh.position.set(s.x, s.y, s.z);
      s.mesh.rotation.set(0, s.yaw, bank, 'YXZ');

      // Iconic B-1B variable-sweep swing wings: smoothly sweep aft into supersonic combat dash!
      const sweepT = Math.min(1, Math.max(0, (s.traveled - 40) / 180));
      const sweepAngle = -0.22 + sweepT * 0.34; // Spread on approach -> sharp 65 deg dash over target!
      if (s.wingL) s.wingL.rotation.y = sweepAngle;
      if (s.wingR) s.wingR.rotation.y = -sweepAngle;

      // Dynamic flickering Mach-diamond afterburners (throttle boost on bomb run & egress!)
      const throttle = s.traveled > 160 ? 1.25 : 0.95;
      for (const ab of s.afterburners) {
        const flicker = throttle * (0.88 + Math.random() * 0.26);
        ab.scale.set(1.0, 1.0, flicker);
      }

      // White twin wingtip condensation contrails aligned with B-1B swept wingtips!
      s.contrailTimer -= dt;
      if (s.contrailTimer <= 0) {
        s.contrailTimer = 0.032;
        const rightX = Math.cos(s.yaw);
        const rightZ = -Math.sin(s.yaw);
        const tipSpan = 12.2 - sweepT * 1.4;
        const tipAft = 7.4 + sweepT * 2.1;
        for (const sgn of [-1, 1]) {
          this.vfx.spawnTrailPuff(
            new THREE.Vector3(s.x + rightX * sgn * tipSpan - s.dirX * tipAft, s.y - 0.15, s.z + rightZ * sgn * tipSpan - s.dirZ * tipAft),
            false,
          );
        }
      }

      // Red target marking smoke flare on ground until bombs finish dropping
      const allDropped = s.dropSlots.every((d) => d.dropped);
      if (!allDropped) {
        s.flareTimer -= dt;
        if (s.flareTimer <= 0) {
          s.flareTimer = 0.16;
          this.vfx._spawnSprite({
            tex: this.vfx.smokeTex,
            pos: new THREE.Vector3(s.tx + (Math.random() - 0.5) * 4, 0.8, s.tz + (Math.random() - 0.5) * 4),
            vel: new THREE.Vector3((Math.random() - 0.5) * 1.5, 4.2, (Math.random() - 0.5) * 1.5),
            colorStart: 0xff4d36,
            colorEnd: 0xb91c1c,
            sizeStart: 1.4,
            sizeEnd: 5.2,
            life: 1.1,
            gravity: 0.8,
            drag: 1.2,
            opacity: 0.62,
          });
        }
      } else if (s.traveled > 410) {
        s.marker.visible = false;
      }

      // Release 500kg bombs along corridor
      for (const slot of s.dropSlots) {
        if (!slot.dropped && s.traveled >= slot.triggerDist) {
          slot.dropped = true;
          this._releaseBomb(s, slot);
        }
      }

      if (s.traveled >= s.maxTravel) {
        this.scene.remove(s.mesh);
        this.scene.remove(s.marker);
        this.strikes.splice(i, 1);
      }
    }

    // 2. Update falling 500kg aerial bombs
    for (let i = this.bombs.length - 1; i >= 0; i--) {
      const b = this.bombs[i];
      const previous = b.pos.clone();
      b.pos.addScaledVector(b.vel, dt);
      b.pos.y += 0.5*b.gravity*dt*dt;
      b.vel.y += b.gravity * dt;
      b.mesh.position.copy(b.pos);
      b.mesh.lookAt(b.pos.clone().add(b.vel));

      b.trailTimer -= dt;
      if (b.trailTimer <= 0) {
        b.trailTimer = 0.04;
        this.vfx.spawnTrailPuff(b.pos, false);
      }

      const floor = this.height(b.pos.x,b.pos.z);
      if (b.pos.y <= floor + 0.25) {
        const before = previous.y - this.height(previous.x,previous.z) - 0.25;
        const impact = previous.lerp(b.pos, before / (before + floor + 0.25 - b.pos.y));
        impact.y = this.height(impact.x,impact.z) + 0.3;
        this.scene.remove(b.mesh);
        this.bombs.splice(i, 1);
        this.onBombImpact?.(impact);
      }
    }
  }
}
