import './styles.css';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { VEHICLES, getVehicleConfig } from './vehicles.js';
import { SoundManager } from './audio.js';
import { GameWorld } from './world.js';
import { InputController } from './controls.js';
import { Minimap } from './minimap.js';
import { VfxSystem } from './vfx.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const wrapAngle = (a) => {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
};

class ArmoredTankGame {
  constructor() {
    this.canvas = document.getElementById('game-canvas');
    const urlParams = new URLSearchParams(window.location.search);
    const hasTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
    this.isDesktop = urlParams.get('platform') === 'win' || (!hasTouch && window.innerWidth >= 900);
    if (this.isDesktop) {
      document.body.classList.add('platform-win');
    }

    this.state = 'loading'; // loading | garage | playing | paused | gameover
    this.mode = 'wave';     // wave | free
    this.selectedVehicleId = 'mbt';
    this.highQuality = true;

    this.sound = new SoundManager();
    this.minimap = new Minimap(document.getElementById('minimap-canvas'));

    this.vehicleTemplates = new Map();
    this.world = null;
    this.player = null;
    this.garageShowcase = null;
    this.enemies = [];
    this.projectiles = [];
    this.pickups = [];

    // Combat state
    this.wave = 1;
    this.kills = 0;
    this.destructCount = 0;
    this.waveClearTimer = 0;
    this.sniperMode = false;
    this.lockedEnemy = null;
    this.ammoType = 'AP'; // AP | HE
    this.repairCooldown = 0;
    this.cameraShake = 0;
    this.damageArcTimer = 0;
    this.damageArcAngle = 0;

    // Camera rig
    this.camYaw = 0.56;
    this.camPitch = 0.24;
    this.garageOrbit = 0.4;
    this.aimWorldPoint = new THREE.Vector3();

    this._initRendererAndScene();
    this._initUI();
    this.input = new InputController({
      isPlaying: () => this.state === 'playing',
      onFirstGesture: () => this.sound.unlock(),
      onFirePressed: () => this._tryPlayerFire(),
      onToggleSniper: () => this._toggleSniper(),
      onSetSniper: (flag) => this._setSniper(flag),
      onToggleLock: () => this._toggleTargetLock(),
      onSelectAmmo: (t) => this._setAmmoType(t),
      onRepair: () => this._useRepairKit(),
      onPointerLockChange: (locked) => {
        if (this.el.pcLockHint) {
          this.el.pcLockHint.classList.toggle('hidden', locked || this.state !== 'playing');
        }
      },
      onTogglePause: () => {
        if (this.state === 'playing') this._openModal('paused');
        else if (this.state === 'paused') this._resumeGame();
      },
    }, { isDesktop: this.isDesktop });

    this._loadAllAssets();
    this._lastTime = performance.now();
    this._loop = this._loop.bind(this);
    requestAnimationFrame(this._loop);
  }

  _initRendererAndScene() {
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x9dc3df);
    this.scene.fog = new THREE.FogExp2(0xb8d4e6, 0.0019);

    this.camera = new THREE.PerspectiveCamera(58, window.innerWidth / window.innerHeight, 0.4, 950);

    // Warm Wuhan daylight hemisphere + sun light
    const hemi = new THREE.HemisphereLight(0xdbeeff, 0x6b675c, 0.92);
    this.scene.add(hemi);

    this.sun = new THREE.DirectionalLight(0xfff4dc, 1.95);
    this.sun.position.set(140, 210, 120);
    this.sun.castShadow = true;
    const shadowRes = this.isDesktop ? 2048 : 1024;
    this.sun.shadow.mapSize.set(shadowRes, shadowRes);
    this.sun.shadow.camera.near = 20;
    this.sun.shadow.camera.far = 420;
    const sc = this.isDesktop ? 130 : 95;
    this.sun.shadow.camera.left = -sc;
    this.sun.shadow.camera.right = sc;
    this.sun.shadow.camera.top = sc;
    this.sun.shadow.camera.bottom = -sc;
    this.sun.shadow.bias = -0.0008;
    this.scene.add(this.sun);
    this.scene.add(this.sun.target);

    // Subtle sky dome gradient
    const skyGeo = new THREE.SphereGeometry(780, 16, 12);
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        topColor: { value: new THREE.Color(0x3a77b5) },
        horizonColor: { value: new THREE.Color(0xcce2f0) },
      },
      vertexShader: `
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 topColor;
        uniform vec3 horizonColor;
        varying vec3 vWorldPos;
        void main() {
          float h = normalize(vWorldPos).y;
          float t = pow(max(h, 0.0), 0.55);
          gl_FragColor = vec4(mix(horizonColor, topColor, t), 1.0);
        }
      `,
    });
    this.scene.add(new THREE.Mesh(skyGeo, skyMat));

    this.vfx = new VfxSystem(this.scene);

    // Resize listener (handles iPhone Safari address bar show/hide & rotation!)
    const onResize = () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      const maxDpr = this.highQuality ? 2 : 1.25;
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
      this.renderer.setSize(w, h);
      this._checkOrientationTip();
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', () => setTimeout(onResize, 180));
  }

  _initUI() {
    this.el = {
      garage: document.getElementById('garage-overlay'),
      hud: document.getElementById('hud'),
      reticle: document.getElementById('reticle'),
      reticleReloadArc: document.getElementById('reticle-reload-arc'),
      reticleDot: document.getElementById('reticle-dot'),
      reticleHit: document.getElementById('reticle-hit'),
      reticleInfo: document.getElementById('reticle-info'),
      sniperOverlay: document.getElementById('sniper-overlay'),
      damageArc: document.getElementById('damage-arc'),
      toastLayer: document.getElementById('toast-layer'),
      portraitTip: document.getElementById('portrait-tip'),
      targetBanner: document.getElementById('target-banner'),
      targetName: document.getElementById('target-name'),
      targetHpFill: document.getElementById('target-hp-fill'),
      targetDist: document.getElementById('target-dist'),
      vehGrid: document.getElementById('veh-grid'),
      specTitle: document.getElementById('spec-title'),
      specDesc: document.getElementById('spec-desc'),
      specBars: document.getElementById('spec-bars'),
      startBtn: document.getElementById('btn-start'),
      loadBarWrap: document.getElementById('load-bar-wrap'),
      loadBarFill: document.getElementById('load-bar-fill'),
      hudModeLabel: document.getElementById('hud-mode-label'),
      hudWave: document.getElementById('hud-wave'),
      hudEnemies: document.getElementById('hud-enemies'),
      hudKills: document.getElementById('hud-kills'),
      hudDestruct: document.getElementById('hud-destruct'),
      hudVehName: document.getElementById('hud-veh-name'),
      hudSpeed: document.getElementById('hud-speed'),
      hudHpFill: document.getElementById('hud-hp-fill'),
      hudHpText: document.getElementById('hud-hp-text'),
      fireBtn: document.getElementById('btn-fire'),
      fireRingFg: document.getElementById('fire-ring-fg'),
      fireLabel: document.getElementById('fire-label'),
      sniperBtn: document.getElementById('btn-sniper'),
      lockBtn: document.getElementById('btn-lock'),
      ammoApBtn: document.getElementById('btn-ammo-ap'),
      ammoHeBtn: document.getElementById('btn-ammo-he'),
      repairBtn: document.getElementById('btn-repair'),
      repairLabel: document.getElementById('repair-label'),
      qualityBtn: document.getElementById('btn-quality'),
      muteBtn: document.getElementById('btn-mute'),
      menuBtn: document.getElementById('btn-menu'),
      modal: document.getElementById('modal-overlay'),
      modalKicker: document.getElementById('modal-kicker'),
      modalTitle: document.getElementById('modal-title'),
      modalStats: document.getElementById('modal-stats'),
      modalPrimary: document.getElementById('btn-modal-primary'),
      modalRestart: document.getElementById('btn-modal-restart'),
      modalGarage: document.getElementById('btn-modal-garage'),
      pcReloadVal: document.getElementById('pc-reload-val'),
      pcReloadFill: document.getElementById('pc-reload-fill'),
      pcLockHint: document.getElementById('pc-lock-hint'),
    };

    if (this.isDesktop) {
      const kicker = document.querySelector('.garage-kicker');
      const hint = document.querySelector('.garage-hint');
      const mini = document.querySelector('.controls-mini');
      if (kicker) kicker.textContent = "WUHAN · TONG'AN JIAYUAN · WINDOWS PC 3D";
      if (hint) hint.textContent = 'Windows 键鼠操控 · 2K 高清阴影与物理破拆';
      if (mini) mini.textContent = 'WASD 驾驶 · 鼠标锁定瞄准 · 左键/空格开火 · 右键/Shift/滚轮 开镜 · F 锁定 · 1/2 弹种';
    }

    // Build 4 vehicle selector cards
    VEHICLES.forEach((v) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `veh-card${v.id === this.selectedVehicleId ? ' active' : ''}`;
      btn.dataset.vid = v.id;
      btn.innerHTML = `
        <span class="veh-card-role">${v.role}</span>
        <span class="veh-card-name">${v.name}</span>
        <span class="veh-card-gun">${v.gunLabel}</span>
      `;
      btn.addEventListener('click', () => {
        this.sound.unlock();
        this._selectVehicle(v.id);
      });
      this.el.vehGrid.appendChild(btn);
    });
    this._renderVehicleSpecs();

    // Mode buttons
    document.querySelectorAll('.mode-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.sound.unlock();
        this.mode = btn.dataset.mode;
        document.querySelectorAll('.mode-btn').forEach((b) => b.classList.toggle('active', b === btn));
      });
    });

    this.el.startBtn.addEventListener('click', () => {
      this._startMatch();
      this.sound.unlock().then(() => {
        if (this.state === 'playing') this.sound.startAmbience();
      });
    });

    document.getElementById('btn-dismiss-portrait').addEventListener('click', () => {
      this._portraitDismissed = true;
      this.el.portraitTip.classList.add('hidden');
    });

    this.el.qualityBtn.addEventListener('click', () => {
      this.highQuality = !this.highQuality;
      this.el.qualityBtn.textContent = this.highQuality ? '高画质' : '流畅';
      this.renderer.shadowMap.enabled = this.highQuality;
      this.sun.castShadow = this.highQuality;
      const maxDpr = this.highQuality ? 2 : 1.25;
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
      this._toast(this.highQuality ? '已切换至高画质阴影模式' : '已切换至流畅省电模式 (60FPS)');
    });

    this.el.muteBtn.addEventListener('click', async () => {
      await this.sound.unlock();
      const muted = this.sound.toggleMute();
      this.el.muteBtn.textContent = muted ? '🔇' : '🔊';
    });

    this.el.menuBtn.addEventListener('click', () => {
      if (this.state === 'playing') this._openModal('paused');
    });

    this.el.modalPrimary.addEventListener('click', () => {
      if (this.state === 'paused') this._resumeGame();
      else this._startMatch();
    });

    this.el.modalRestart.addEventListener('click', () => this._startMatch());
    this.el.modalGarage.addEventListener('click', () => this._returnToGarage());
  }

  _checkOrientationTip() {
    if (this._portraitDismissed || this.state !== 'playing') {
      this.el.portraitTip.classList.add('hidden');
      return;
    }
    const isPortrait = window.innerHeight > window.innerWidth * 1.05 && window.innerWidth < 760;
    this.el.portraitTip.classList.toggle('hidden', !isPortrait);
  }

  _selectVehicle(id) {
    this.selectedVehicleId = id;
    this.el.vehGrid.querySelectorAll('.veh-card').forEach((c) => {
      c.classList.toggle('active', c.dataset.vid === id);
    });
    this._renderVehicleSpecs();
    if (this.state === 'garage') {
      this._updateGarageShowcase();
    }
  }

  _renderVehicleSpecs() {
    const v = getVehicleConfig(this.selectedVehicleId);
    this.el.specTitle.textContent = v.name;
    this.el.specDesc.textContent = v.desc;
    const rows = [
      ['火力', v.stats.firepower],
      ['装甲', v.stats.armor],
      ['机动', v.stats.mobility],
      ['装填', v.stats.reload],
    ];
    this.el.specBars.innerHTML = rows
      .map(
        ([k, val]) => `
      <div class="spec-row">
        <span class="spec-k">${k}</span>
        <div class="spec-track"><div class="spec-fill" style="width:${val}%"></div></div>
        <span class="spec-v">${val}</span>
      </div>`,
      )
      .join('');
  }

  async _loadAllAssets() {
    const dracoLoader = new DRACOLoader();
    dracoLoader.setDecoderPath('./draco/');
    const gltfLoader = new GLTFLoader();
    gltfLoader.setDRACOLoader(dracoLoader);

    const loadGlb = (url) =>
      new Promise((resolve, reject) => {
        gltfLoader.load(url, resolve, undefined, reject);
      });

    const totalTasks = 2 + VEHICLES.length;
    let done = 0;
    const bump = (label) => {
      done++;
      const pct = Math.round((done / totalTasks) * 100);
      this.el.loadBarFill.style.width = `${pct}%`;
      this.el.startBtn.textContent = pct < 100 ? `${label} (${pct}%)` : '进入同安家园战场';
    };

    try {
      // 1. World metadata JSON
      const worldRes = await fetch('./assets/world_data.json');
      const worldData = await worldRes.json();
      bump('加载同安家园地形数据');

      // 2. Map GLB (Draco compressed 1.16 MB)
      const mapGltf = await loadGlb('./assets/map.glb');
      mapGltf.scene.traverse((obj) => {
        if (obj.isMesh) {
          obj.receiveShadow = true;
          // Cast shadows on buildings only (skip huge ground plane for crisp shadow depth)
          if (obj.name.includes('Buildings') || obj.name.includes('Mass')) {
            obj.castShadow = true;
          }
          if (obj.material) {
            obj.material.side = THREE.FrontSide;
          }
        }
      });
      this.scene.add(mapGltf.scene);
      this.world = new GameWorld(this.scene, worldData);
      this.minimap.bakeStatic(worldData);
      bump('加载同安家园 3D 场景');

      // 3. All 4 real armored vehicle GLBs in parallel
      await Promise.all(
        VEHICLES.map(async (v) => {
          const gltf = await loadGlb(v.glb);
          gltf.scene.traverse((obj) => {
            if (obj.isMesh) {
              obj.castShadow = true;
              obj.receiveShadow = true;
            }
          });
          this.vehicleTemplates.set(v.id, gltf.scene);
          bump(`加载 ${v.name}`);
        }),
      );

      this.state = 'garage';
      this.el.startBtn.disabled = false;
      this.el.startBtn.textContent = '开始突击 · 进入同安家园';
      this.el.loadBarWrap.classList.add('hidden');
      this._updateGarageShowcase();
    } catch (err) {
      console.error('Asset load error:', err);
      this.el.startBtn.textContent = '加载失败，请刷新重试';
    }
  }

  _cloneVehicleRig(vehicleId, isEnemy = false) {
    const tpl = this.vehicleTemplates.get(vehicleId);
    const root = tpl.clone(true);
    let turretPivot = null;
    let gunPivot = null;
    let muzzleTip = null;
    let hullMesh = null;

    root.traverse((obj) => {
      if (obj.name.startsWith('TurretPivot')) turretPivot = obj;
      else if (obj.name.startsWith('GunPivot')) gunPivot = obj;
      else if (obj.name.startsWith('MuzzleTip')) muzzleTip = obj;
      else if (obj.isMesh && obj.name.startsWith('Hull')) hullMesh = obj;

      if (isEnemy && obj.isMesh && obj.material) {
        // Subtle warm desert/reddish hostile tint on enemy armor so friends/foes read cleanly on small iPhone screens
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        const cloned = mats.map((m) => {
          const cm = m.clone();
          if (cm.color) {
            cm.color.lerp(new THREE.Color(0x9a4838), 0.24);
          }
          return cm;
        });
        obj.material = Array.isArray(obj.material) ? cloned : cloned[0];
      }
    });

    // Ensure gun recoil pivot wrapper exists
    const gunBaseZ = gunPivot ? gunPivot.position.z : 0;

    // Optional overhead tactical marker ring for enemies
    let hpSprite = null;
    if (isEnemy) {
      const markerGeo = new THREE.RingGeometry(2.6, 3.05, 24);
      markerGeo.rotateX(-Math.PI / 2);
      const markerMat = new THREE.MeshBasicMaterial({
        color: 0xef4444,
        transparent: true,
        opacity: 0.65,
        side: THREE.DoubleSide,
      });
      hpSprite = new THREE.Mesh(markerGeo, markerMat);
      hpSprite.position.y = 0.26;
      root.add(hpSprite);
    }

    return { root, hullMesh, turretPivot, gunPivot, muzzleTip, gunBaseZ, marker: hpSprite };
  }

  _updateGarageShowcase() {
    if (this.garageShowcase) {
      this.scene.remove(this.garageShowcase.root);
      this.garageShowcase = null;
    }
    const rig = this._cloneVehicleRig(this.selectedVehicleId, false);
    rig.root.position.set(116, 0.14, 168);
    rig.root.rotation.y = 0.54;
    this.scene.add(rig.root);
    this.garageShowcase = rig;
  }

  _clearEntities() {
    if (this.garageShowcase) {
      this.scene.remove(this.garageShowcase.root);
      this.garageShowcase = null;
    }
    if (this.player) {
      this.scene.remove(this.player.rig.root);
      this.player = null;
    }
    for (const e of this.enemies) {
      this.scene.remove(e.rig.root);
    }
    this.enemies = [];
    for (const p of this.projectiles) {
      this.scene.remove(p.mesh);
      p.mesh.geometry.dispose();
      p.mesh.material.dispose();
    }
    this.projectiles = [];
    for (const k of this.pickups) {
      this.scene.remove(k.mesh);
      k.mesh.geometry.dispose();
      k.mesh.material.dispose();
    }
    this.pickups = [];
    this.vfx.clearAll();
  }

  _startMatch() {
    this._clearEntities();
    this.world.resetDestructibles();
    this.input.reset();

    const cfg = getVehicleConfig(this.selectedVehicleId);
    const rig = this._cloneVehicleRig(cfg.id, false);

    // Spawn on Houhu Avenue outside Tong'an Jiayuan SE entrance facing SW straight down 后湖大道
    const startX = 118;
    const startZ = 169;
    const startYaw = 2.08; // Aligns cleanly with 后湖大道 boulevard toward retail strip & incoming enemies
    rig.root.position.set(startX, 0.14, startZ);
    rig.root.rotation.y = startYaw;
    this.scene.add(rig.root);

    this.player = {
      cfg,
      rig,
      x: startX,
      z: startZ,
      yaw: startYaw,
      speed: 0,
      turretLocalYaw: 0,
      turretWorldYaw: startYaw,
      gunPitch: 0,
      chassisPitch: 0,
      chassisPitchVel: 0,
      recoil: 0,
      hp: cfg.maxHp,
      maxHp: cfg.maxHp,
      reloadTimer: 0,
      burstRemaining: 0,
      burstTimer: 0,
      dead: false,
    };

    this.camYaw = startYaw;
    this.camPitch = 0.21;
    this.wave = 1;
    this.kills = 0;
    this.destructCount = 0;
    this.waveClearTimer = 0;
    this.sniperMode = false;
    this.lockedEnemy = null;
    this.repairCooldown = 0;
    this._setAmmoType('AP');

    this.state = 'playing';
    this.el.garage.classList.add('hidden');
    this.el.modal.classList.add('hidden');
    this.el.hud.classList.remove('hidden');
    this.el.reticle.classList.remove('hidden');
    this.el.sniperOverlay.classList.add('hidden');
    this.el.sniperBtn.classList.remove('active');
    this.el.lockBtn.classList.remove('active');
    this.el.hudVehName.textContent = cfg.name;
    this.el.hudModeLabel.textContent = this.mode === 'wave' ? '波次' : '模式';
    if (this.el.pcLockHint) {
      this.el.pcLockHint.classList.toggle('hidden', !this.isDesktop || this.input.pointerLocked);
    }
    this._checkOrientationTip();

    this.sound.startAmbience();

    if (this.mode === 'wave') {
      this._spawnWave(1);
    } else {
      this.el.hudWave.textContent = '自由';
      this._toast('自由破拆模式：撞毁门楼、轰击商铺路障或环游同安家园！');
      // Spawn 2 stationary target drones along Houhu Ave for optional gunnery practice
      this._spawnEnemy('afv6x6', 32, 218, -2.1, true);
      this._spawnEnemy('afv8x8', -42, 260, -2.1, true);
    }
    this._updateHudStatic();
  }

  _spawnWave(waveNum) {
    this.wave = waveNum;
    const roster =
      waveNum === 1
        ? ['afv6x6', 'afv8x8', 'afv6x6']
        : waveNum === 2
          ? ['afv6x6', 'ifv', 'afv8x8', 'ifv']
          : ['mbt', 'ifv', 'afv6x6', 'afv8x8', ...(waveNum >= 4 ? ['mbt'] : [])];

    // Candidate spawn spots along Houhu Ave, East Ave, and internal lanes (always far enough from player)
    const candidates = [
      [18, 226],
      [-55, 272],
      [-125, 316],
      [210, 122],
      [295, 82],
      [340, -10],
      [68, 92],
      [-32, 152],
      [-112, 158],
    ].sort((a, b) => {
      const da = Math.hypot(a[0] - this.player.x, a[1] - this.player.z);
      const db = Math.hypot(b[0] - this.player.x, b[1] - this.player.z);
      return Math.abs(da - 135) - Math.abs(db - 135);
    });

    let spotIdx = 0;
    roster.forEach((vid) => {
      // Pick first candidate at least 70m from player
      let chosen = candidates[spotIdx % candidates.length];
      for (let k = 0; k < candidates.length; k++) {
        const c = candidates[(spotIdx + k) % candidates.length];
        if (Math.hypot(c[0] - this.player.x, c[1] - this.player.z) > 65 && this.world.isClearSpawn(c[0], c[1])) {
          chosen = c;
          spotIdx = (spotIdx + k + 1) % candidates.length;
          break;
        }
      }
      const yawToPlayer = Math.atan2(-(this.player.x - chosen[0]), -(this.player.z - chosen[1]));
      this._spawnEnemy(vid, chosen[0], chosen[1], yawToPlayer, false);
    });

    this._toast(`第 ${waveNum} 波敌方装甲编队已进入后湖大道！（共 ${roster.length} 辆）`);
  }

  _spawnEnemy(vehicleId, x, z, yaw, passive = false) {
    const cfg = getVehicleConfig(vehicleId);
    const rig = this._cloneVehicleRig(vehicleId, true);
    rig.root.position.set(x, 0.14, z);
    rig.root.rotation.y = yaw;
    this.scene.add(rig.root);

    // Scale enemy HP modestly so mobile matches feel punchy and rewarding
    const hpScale = this.mode === 'free' ? 0.65 : 0.62 + (this.wave - 1) * 0.1;
    const maxHp = Math.round(cfg.maxHp * hpScale);

    this.enemies.push({
      id: `enemy_${Date.now()}_${Math.random()}`,
      cfg,
      rig,
      x,
      z,
      yaw,
      speed: 0,
      turretLocalYaw: 0,
      turretWorldYaw: yaw,
      gunPitch: 0,
      recoil: 0,
      hp: maxHp,
      maxHp,
      reloadTimer: 1.8 + Math.random() * 1.8,
      aimTimer: 0,
      wpIndex: Math.floor(Math.random() * this.world.waypoints.length),
      strafeDir: Math.random() < 0.5 ? 1 : -1,
      passive,
      dead: false,
      deadTimer: 0,
    });
  }

  _toggleSniper() {
    this._setSniper(!this.sniperMode);
  }

  _setSniper(flag) {
    if (this.state !== 'playing') return;
    this.sniperMode = Boolean(flag);
    this.el.sniperOverlay.classList.toggle('hidden', !this.sniperMode);
    this.el.sniperBtn.classList.toggle('active', this.sniperMode);
  }

  _toggleTargetLock() {
    if (this.state !== 'playing') return;
    if (this.lockedEnemy && !this.lockedEnemy.dead) {
      this.lockedEnemy = null;
      this.el.lockBtn.classList.remove('active');
      this._toast('已解除目标锁定');
      return;
    }
    // Lock nearest alive enemy
    let best = null;
    let bestDist = 260;
    for (const e of this.enemies) {
      if (e.dead) continue;
      const d = Math.hypot(e.x - this.player.x, e.z - this.player.z);
      if (d < bestDist) {
        bestDist = d;
        best = e;
      }
    }
    if (best) {
      this.lockedEnemy = best;
      this.el.lockBtn.classList.add('active');
      this._toast(`已自动锁定：敌方 ${best.cfg.name} (${Math.round(bestDist)}m)`);
    } else {
      this._toast('附近暂无可锁定敌军');
    }
  }

  _setAmmoType(type) {
    this.ammoType = type;
    this.el.ammoApBtn.classList.toggle('active', type === 'AP');
    this.el.ammoHeBtn.classList.toggle('active', type === 'HE');
  }

  _useRepairKit() {
    if (this.state !== 'playing' || !this.player || this.player.dead) return;
    if (this.repairCooldown > 0) return;
    if (this.player.hp >= this.player.maxHp) {
      this._toast('车体装甲完好，无需维修');
      return;
    }
    const heal = Math.round(this.player.maxHp * 0.42);
    this.player.hp = Math.min(this.player.maxHp, this.player.hp + heal);
    this.repairCooldown = 18.0;
    this._toast(`装甲应急抢修 +${heal} HP`, 'heal');
  }

  _tryPlayerFire() {
    if (this.state !== 'playing' || !this.player || this.player.dead) return;
    if (this.player.reloadTimer > 0 || this.player.burstRemaining > 0) return;

    const cfg = this.player.cfg;
    this.player.reloadTimer = cfg.reloadTime;
    this.player.burstRemaining = cfg.burstCount;
    this.player.burstTimer = 0;
  }

  _fireOneRound(shooter, isPlayer, ammoType) {
    const cfg = shooter.cfg;
    const muzzleWorld = new THREE.Vector3();
    if (shooter.rig.muzzleTip) {
      shooter.rig.muzzleTip.getWorldPosition(muzzleWorld);
    } else {
      muzzleWorld.set(shooter.x, 2.2, shooter.z);
    }

    // Compute firing direction from turret world yaw + gun pitch
    let dir;
    if (isPlayer) {
      dir = this.aimWorldPoint.clone().sub(muzzleWorld).normalize();
      // Clamp extreme vertical angles
      dir.y = clamp(dir.y, -0.22, 0.32);
      dir.normalize();
    } else {
      const targetPos = new THREE.Vector3(this.player.x, 1.55, this.player.z);
      // Slight realistic AI dispersion
      targetPos.x += (Math.random() - 0.5) * 3.8;
      targetPos.z += (Math.random() - 0.5) * 3.8;
      dir = targetPos.sub(muzzleWorld).normalize();
    }

    const speed = ammoType === 'HE' ? cfg.shellSpeedHE : cfg.shellSpeedAP;
    const dmg = ammoType === 'HE' ? cfg.damageHE : cfg.damageAP;

    // Bright tracer bolt mesh
    const isHeavy = cfg.id === 'mbt';
    const boltGeo = new THREE.BoxGeometry(isHeavy ? 0.24 : 0.14, isHeavy ? 0.24 : 0.14, isHeavy ? 3.2 : 2.1);
    const boltMat = new THREE.MeshBasicMaterial({
      color: ammoType === 'HE' ? 0xff7b00 : isPlayer ? 0xfef08a : 0xff4d4d,
    });
    const mesh = new THREE.Mesh(boltGeo, boltMat);
    mesh.position.copy(muzzleWorld);
    mesh.lookAt(muzzleWorld.clone().add(dir));
    this.scene.add(mesh);

    this.projectiles.push({
      mesh,
      pos: muzzleWorld.clone(),
      vel: dir.clone().multiplyScalar(speed),
      owner: isPlayer ? 'player' : 'enemy',
      shooter,
      ammoType,
      damage: isPlayer ? dmg : Math.round(dmg * 0.42),
      splashRadius: ammoType === 'HE' ? cfg.splashRadius : 2.2,
      life: 2.8,
      gravity: ammoType === 'HE' ? -7.5 : -2.2,
    });

    // Visual recoil, pitch rock, muzzle flash & audio
    shooter.recoil = cfg.recoilDist;
    if (isPlayer) {
      shooter.chassisPitchVel -= cfg.pitchRock * 9;
      this.cameraShake = Math.max(this.cameraShake, isHeavy ? 0.48 : 0.22);
      if (navigator.vibrate) {
        try {
          navigator.vibrate(isHeavy ? 32 : 16);
        } catch {
          // iOS Safari ignores vibrate safely
        }
      }
    }

    this.vfx.spawnMuzzleFlash(muzzleWorld, dir, isHeavy);
    const dist = isPlayer ? 0 : Math.hypot(shooter.x - this.player.x, shooter.z - this.player.z);
    this.sound.play(cfg.soundKey, { volume: isPlayer ? 1.0 : 0.85, distance: dist });
  }

  _damageDestructible(d, amount, impactPos, byRam = false) {
    if (d.destroyed) return;
    d.hp -= amount;
    if (d.hp <= 0) {
      d.destroyed = true;
      d.mesh.visible = false;
      this.destructCount++;
      const pos = impactPos || new THREE.Vector3(d.x, 1.4, d.z);
      this.vfx.spawnExplosion(pos, 1.15, 'building');
      this.vfx.spawnDebrisBurst(pos, d.debrisCount, d.color, byRam ? 12 : 16, [0.35, 1.05]);
      const dist = Math.hypot(d.x - this.player.x, d.z - this.player.z);
      this.sound.play(d.sound || 'building_hit_collapse', { volume: 1.0, distance: dist });
      this.cameraShake = Math.max(this.cameraShake, dist < 35 ? 0.45 : 0.18);
      if (byRam) {
        this._toast(`强行撞毁：${d.name}！`);
      }
    } else if (impactPos) {
      this.vfx.spawnDebrisBurst(impactPos, 4, d.color, 7, [0.22, 0.55]);
    }
  }

  _damageEnemy(e, rawDmg, hitPos, ammoType) {
    if (e.dead) return;
    // Check frontal armor ricochet chance on AP rounds hitting heavy armor
    const toAttacker = new THREE.Vector3(this.player.x - e.x, 0, this.player.z - e.z).normalize();
    const enemyFwd = new THREE.Vector3(-Math.sin(e.yaw), 0, -Math.cos(e.yaw));
    const frontDot = toAttacker.dot(enemyFwd);

    let finalDmg = rawDmg;
    let outcome = 'hit';

    if (ammoType === 'AP' && frontDot > 0.72 && e.cfg.armorFactor < 0.85 && Math.random() < 0.22) {
      // Ricochet!
      finalDmg = Math.round(rawDmg * 0.15);
      outcome = 'ricochet';
    } else if (frontDot < -0.4) {
      // Rear flank critical penetration!
      finalDmg = Math.round(rawDmg * 1.35);
      outcome = 'crit';
    } else if (frontDot > 0.5) {
      finalDmg = Math.round(rawDmg * e.cfg.armorFactor);
    }

    e.hp = Math.max(0, e.hp - finalDmg);
    this._flashHitMarker();

    const dist = Math.hypot(e.x - this.player.x, e.z - this.player.z);
    if (outcome === 'ricochet') {
      this.vfx.spawnRicochet(hitPos, toAttacker);
      this.sound.play('ricochet_ping', { volume: 0.95, distance: dist * 0.6 });
      this._toast(`跳弹! -${finalDmg}`);
    } else {
      this.vfx.spawnExplosion(hitPos, outcome === 'crit' ? 1.15 : 0.85, 'he');
      this.sound.play('impact_armor_penetration', { volume: 0.95, distance: dist * 0.65 });
      if (outcome === 'crit') this._toast(`侧后致命穿透! -${finalDmg}`);
    }

    if (e.hp <= 0) {
      e.dead = true;
      e.deadTimer = 18.0;
      this.kills++;
      if (this.lockedEnemy === e) {
        this.lockedEnemy = null;
        this.el.lockBtn.classList.remove('active');
      }
      if (e.rig.marker) e.rig.marker.visible = false;
      // Darken wreck & tilt turret askew
      e.rig.root.traverse((o) => {
        if (o.isMesh && o.material) {
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          mats.forEach((m) => m.color && m.color.multiplyScalar(0.32));
        }
      });
      if (e.rig.turretPivot) {
        e.rig.turretPivot.rotation.z = 0.18;
      }
      const wreckPos = new THREE.Vector3(e.x, 1.4, e.z);
      this.vfx.spawnExplosion(wreckPos, 1.75, 'kill');
      this.vfx.spawnDebrisBurst(wreckPos, 14, 0x26292e, 14, [0.3, 0.85]);
      this.vfx.addWreckSmoker(wreckPos);
      this.sound.play('impact_armor_penetration', { volume: 1.15, distance: dist * 0.5 });
      this._toast(`击毁敌方 ${e.cfg.name}！`, 'kill');

      // Spawn a glowing Repair Kit pickup 55% of the time (or always if player HP < 60%)
      if (this.player.hp < this.player.maxHp * 0.65 || Math.random() < 0.55) {
        this._spawnRepairPickup(e.x + (Math.random() - 0.5) * 4, e.z + (Math.random() - 0.5) * 4);
      }
    }
  }

  _damagePlayer(amount, shooter) {
    if (!this.player || this.player.dead) return;
    const dmg = Math.round(amount * this.player.cfg.armorFactor);
    this.player.hp = Math.max(0, this.player.hp - dmg);
    this.cameraShake = Math.max(this.cameraShake, 0.55);

    // Directional red hit arc relative to camera heading
    if (shooter) {
      const worldAngle = Math.atan2(shooter.x - this.player.x, shooter.z - this.player.z);
      // Camera looks along (-sin(camYaw), -cos(camYaw)), i.e. worldAngle = camYaw + PI
      this.damageArcAngle = wrapAngle(this.camYaw - worldAngle);
      this.damageArcTimer = 1.0;
    }

    this.sound.play('impact_armor_penetration', { volume: 0.9 });
    if (this.player.hp <= 0) {
      this.player.dead = true;
      const p = new THREE.Vector3(this.player.x, 1.5, this.player.z);
      this.vfx.spawnExplosion(p, 2.0, 'kill');
      this.vfx.addWreckSmoker(p);
      setTimeout(() => {
        if (this.state === 'playing') this._openModal('gameover');
      }, 1100);
    }
  }

  _spawnRepairPickup(x, z) {
    const geo = new THREE.OctahedronGeometry(1.15, 0);
    const mat = new THREE.MeshBasicMaterial({ color: 0x4ade80 });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, 1.5, z);
    this.scene.add(mesh);
    this.pickups.push({ x, z, mesh, life: 35 });
  }

  _flashHitMarker() {
    this.el.reticleHit.classList.remove('flash');
    void this.el.reticleHit.offsetWidth;
    this.el.reticleHit.classList.add('flash');
    setTimeout(() => this.el.reticleHit.classList.remove('flash'), 180);
  }

  _toast(text, kind = '') {
    const div = document.createElement('div');
    div.className = `toast-msg ${kind}`;
    div.textContent = text;
    this.el.toastLayer.appendChild(div);
    setTimeout(() => div.remove(), 2250);
  }

  _openModal(type) {
    this.state = type;
    this.input.reset();
    this.input.releasePointerLock();
    if (this.el.pcLockHint) this.el.pcLockHint.classList.add('hidden');
    this.el.modal.classList.remove('hidden');
    if (type === 'paused') {
      this.el.modalKicker.textContent = 'TACTICAL PAUSE';
      this.el.modalTitle.textContent = '战斗暂停';
      this.el.modalPrimary.textContent = '继续战斗';
    } else {
      this.el.modalKicker.textContent = 'VEHICLE DESTROYED';
      this.el.modalTitle.textContent = '载具已被击毁';
      this.el.modalPrimary.textContent = '再次挑战';
    }
    this.el.modalStats.innerHTML = `
      <div class="modal-stat-box"><strong>${this.mode === 'wave' ? this.wave : '自由'}</strong><span>当前波次</span></div>
      <div class="modal-stat-box"><strong>${this.kills}</strong><span>击毁敌军</span></div>
      <div class="modal-stat-box"><strong>${this.destructCount}</strong><span>破拆目标</span></div>
    `;
  }

  _resumeGame() {
    this.state = 'playing';
    this.el.modal.classList.add('hidden');
    if (this.el.pcLockHint) {
      this.el.pcLockHint.classList.toggle('hidden', !this.isDesktop || this.input.pointerLocked);
    }
  }

  _returnToGarage() {
    this._clearEntities();
    this.input.releasePointerLock();
    if (this.el.pcLockHint) this.el.pcLockHint.classList.add('hidden');
    this.sound.stopAmbience();
    this.state = 'garage';
    this.el.modal.classList.add('hidden');
    this.el.hud.classList.add('hidden');
    this.el.reticle.classList.add('hidden');
    this.el.sniperOverlay.classList.add('hidden');
    this.el.portraitTip.classList.add('hidden');
    this.el.garage.classList.remove('hidden');
    this._updateGarageShowcase();
  }

  _updatePlayer(dt) {
    const p = this.player;
    if (!p || p.dead) return;
    const cfg = p.cfg;

    // 1. Hull Driving Physics
    const { throttle, steer } = this.input.getDriveInput();
    const targetSpeed = throttle >= 0 ? throttle * cfg.maxSpeed : throttle * cfg.reverseSpeed;
    const prevSpeed = p.speed;
    if (Math.abs(targetSpeed) > 0.05) {
      const step = cfg.accel * dt;
      if (p.speed < targetSpeed) p.speed = Math.min(targetSpeed, p.speed + step);
      else p.speed = Math.max(targetSpeed, p.speed - step * 1.4);
    } else {
      // Smooth braking / rolling resistance
      const decel = cfg.accel * 1.35 * dt;
      if (Math.abs(p.speed) <= decel) p.speed = 0;
      else p.speed -= Math.sign(p.speed) * decel;
    }

    // Braking / acceleration subtle chassis nose-dip
    const accelDelta = (p.speed - prevSpeed) / Math.max(dt, 0.008);
    p.chassisPitchVel += clamp(-accelDelta * 0.0012, -0.04, 0.04);

    // Steering (invert when reversing so backing up feels intuitive like WoT Blitz)
    const steerSign = p.speed < -0.6 ? -1 : 1;
    p.yaw = wrapAngle(p.yaw - steer * steerSign * cfg.turnRate * dt);

    // Forward vector for -Z forward vehicle: (-sin(yaw), 0, -cos(yaw))
    const fwdX = -Math.sin(p.yaw);
    const fwdZ = -Math.cos(p.yaw);
    const nextX = p.x + fwdX * p.speed * dt;
    const nextZ = p.z + fwdZ * p.speed * dt;

    const resolved = this.world.resolveVehiclePosition(nextX, nextZ, cfg.radius);
    if (resolved.hitWall) {
      p.speed *= 0.55;
    }
    p.x = resolved.x;
    p.z = resolved.z;

    // Vehicle-vs-Vehicle collision & ramming
    for (const e of this.enemies) {
      const dx = p.x - e.x;
      const dz = p.z - e.z;
      const minD = cfg.radius + e.cfg.radius;
      const dist = Math.hypot(dx, dz);
      if (dist > 0.01 && dist < minD) {
        const push = (minD - dist) * 0.55;
        p.x += (dx / dist) * push;
        p.z += (dz / dist) * push;
        if (!e.dead) {
          e.x -= (dx / dist) * push;
          e.z -= (dz / dist) * push;
          if (Math.abs(p.speed) > 9.5) {
            this._damageEnemy(e, Math.round(cfg.mass * 2.2), new THREE.Vector3(e.x, 1.3, e.z), 'HE');
            p.speed *= 0.4;
          }
        }
      }
    }

    // Vehicle-vs-Destructible ramming (crush SE gate, guardrails, streetlamps!)
    for (const d of this.world.destructibles) {
      if (d.destroyed) continue;
      const dx = p.x - d.x;
      const dz = p.z - d.z;
      const minD = cfg.radius + d.radius * 0.72;
      const dist = Math.hypot(dx, dz);
      if (dist < minD) {
        if (Math.abs(p.speed) > 4.2 && cfg.mass >= d.ramMass * 0.7) {
          this._damageDestructible(d, 999, new THREE.Vector3(d.x, 1.4, d.z), true);
          p.speed *= 0.78;
        } else {
          const push = minD - dist;
          p.x += (dx / Math.max(dist, 0.01)) * push;
          p.z += (dz / Math.max(dist, 0.01)) * push;
          p.speed *= 0.4;
        }
      }
    }

    // 2. Camera Aiming & Auto-Lock
    const { dx, dy } = this.input.consumeAimDelta(dt);
    const sens = this.sniperMode ? 0.0022 : 0.0056;
    if (Math.abs(dx) > 0.01 || Math.abs(dy) > 0.01) {
      this.camYaw = wrapAngle(this.camYaw - dx * sens);
      this.camPitch = clamp(this.camPitch + dy * sens * 0.85, -0.05, 0.56);
    }

    // Auto-lock target tracking
    if (this.lockedEnemy) {
      if (this.lockedEnemy.dead) {
        this.lockedEnemy = null;
        this.el.lockBtn.classList.remove('active');
      } else {
        const targetYaw = Math.atan2(-(this.lockedEnemy.x - p.x), -(this.lockedEnemy.z - p.z));
        const diff = wrapAngle(targetYaw - this.camYaw);
        this.camYaw = wrapAngle(this.camYaw + diff * Math.min(1, dt * 7.5));
      }
    }

    // Compute world aim point along camera forward ray
    const aimDist = 140;
    const camFwd = new THREE.Vector3(
      -Math.sin(this.camYaw) * Math.cos(this.camPitch * 0.45),
      -Math.sin(this.camPitch * 0.45) + 0.03,
      -Math.cos(this.camYaw) * Math.cos(this.camPitch * 0.45),
    ).normalize();
    this.aimWorldPoint.set(p.x, 2.1, p.z).addScaledVector(camFwd, aimDist);

    // Soft aim-assist magnetism when crosshair is near an enemy (makes iPhone shooting feel GREAT!)
    let hoveredEnemy = null;
    let bestAngle = this.sniperMode ? 0.075 : 0.115;
    for (const e of this.enemies) {
      if (e.dead) continue;
      const toE = new THREE.Vector3(e.x - p.x, 1.5 - 2.1, e.z - p.z);
      const dist = toE.length();
      if (dist > 260) continue;
      const ang = Math.acos(clamp(toE.normalize().dot(camFwd), -1, 1));
      if (ang < bestAngle) {
        bestAngle = ang;
        hoveredEnemy = e;
      }
    }
    if (hoveredEnemy) {
      this.aimWorldPoint.set(hoveredEnemy.x, 1.55, hoveredEnemy.z);
    }
    this._hoveredEnemy = hoveredEnemy;

    // 3. Turret Slew & Gun Recoil Spring
    const desiredWorldYaw = Math.atan2(-(this.aimWorldPoint.x - p.x), -(this.aimWorldPoint.z - p.z));
    const desiredLocalYaw = wrapAngle(desiredWorldYaw - p.yaw);
    const yawDiff = wrapAngle(desiredLocalYaw - p.turretLocalYaw);
    const maxStep = cfg.turretRate * dt;
    p.turretLocalYaw = wrapAngle(p.turretLocalYaw + clamp(yawDiff, -maxStep, maxStep));
    p.turretWorldYaw = wrapAngle(p.yaw + p.turretLocalYaw);

    // Gun pitch & recoil decay
    p.recoil = Math.max(0, p.recoil - dt * 1.65);
    // Damped spring for chassis pitch
    p.chassisPitchVel += (-p.chassisPitch * 38 - p.chassisPitchVel * 8.5) * dt;
    p.chassisPitch = clamp(p.chassisPitch + p.chassisPitchVel * dt, -0.06, 0.06);

    // Apply transforms to GLB rig
    p.rig.root.position.set(p.x, 0.14, p.z);
    p.rig.root.rotation.set(p.chassisPitch, p.yaw, 0, 'YXZ');
    if (p.rig.turretPivot) {
      p.rig.turretPivot.rotation.y = p.turretLocalYaw;
    }
    if (p.rig.gunPivot) {
      p.rig.gunPivot.position.z = p.rig.gunBaseZ + p.recoil;
      const horizDist = Math.max(8, Math.hypot(this.aimWorldPoint.x - p.x, this.aimWorldPoint.z - p.z));
      const targetPitch = clamp(Math.atan2(this.aimWorldPoint.y - 2.1, horizDist), -0.14, 0.26);
      p.gunPitch += (targetPitch - p.gunPitch) * Math.min(1, dt * 8);
      p.rig.gunPivot.rotation.x = p.gunPitch;
    }

    // 4. Reload, Burst Fire & Auto-Fire while button held
    if (p.reloadTimer > 0) p.reloadTimer = Math.max(0, p.reloadTimer - dt);
    if (this.repairCooldown > 0) this.repairCooldown = Math.max(0, this.repairCooldown - dt);

    if (p.burstRemaining > 0) {
      p.burstTimer -= dt;
      if (p.burstTimer <= 0) {
        this._fireOneRound(p, true, this.ammoType);
        p.burstRemaining--;
        p.burstTimer = cfg.burstGap;
      }
    } else if (this.input.firing && p.reloadTimer <= 0) {
      this._tryPlayerFire();
    }

    // 5. Repair Pickup collection
    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const k = this.pickups[i];
      k.life -= dt;
      k.mesh.rotation.y += dt * 2.4;
      k.mesh.position.y = 1.4 + Math.sin(performance.now() * 0.005) * 0.35;
      const dist = Math.hypot(k.x - p.x, k.z - p.z);
      if (dist < cfg.radius + 2.5 || k.life <= 0) {
        if (dist < cfg.radius + 2.5) {
          const heal = Math.round(p.maxHp * 0.35);
          p.hp = Math.min(p.maxHp, p.hp + heal);
          this._toast(`拾取战地维修箱 +${heal} HP`, 'heal');
        }
        this.scene.remove(k.mesh);
        k.mesh.geometry.dispose();
        k.mesh.material.dispose();
        this.pickups.splice(i, 1);
      }
    }

    // Engine hum intensity
    this.sound.setEngineIntensity(Math.abs(p.speed) / cfg.maxSpeed);
  }

  _updateEnemies(dt) {
    const p = this.player;
    if (!p) return;

    let aliveCount = 0;

    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      if (e.dead) {
        e.deadTimer -= dt;
        if (e.deadTimer <= 0) {
          this.scene.remove(e.rig.root);
          this.enemies.splice(i, 1);
        }
        continue;
      }
      aliveCount++;

      const dx = p.x - e.x;
      const dz = p.z - e.z;
      const distToPlayer = Math.hypot(dx, dz);
      const hasLOS = distToPlayer < 175 && this.world.hasLineOfSight(e.x, e.z, p.x, p.z);

      // Movement AI
      if (!e.passive) {
        let goalX, goalZ;
        if (distToPlayer > 72 || !hasLOS) {
          // Advance toward player via nearest open road waypoint when blocked
          if (!hasLOS) {
            const wp = this.world.waypoints[e.wpIndex];
            goalX = wp.x;
            goalZ = wp.z;
            if (Math.hypot(goalX - e.x, goalZ - e.z) < 16) {
              // Pick next waypoint closer to player
              let bestWp = (e.wpIndex + 1) % this.world.waypoints.length;
              let bestScore = 1e9;
              this.world.waypoints.forEach((w, idx) => {
                if (idx === e.wpIndex) return;
                const dFromE = Math.hypot(w.x - e.x, w.z - e.z);
                const dToP = Math.hypot(w.x - p.x, w.z - p.z);
                if (dFromE < 150 && dToP < bestScore) {
                  bestScore = dToP;
                  bestWp = idx;
                }
              });
              e.wpIndex = bestWp;
            }
          } else {
            goalX = p.x;
            goalZ = p.z;
          }
        } else if (distToPlayer < 36) {
          // Back off / flank slightly so enemies don't clump on top of player
          const flankAng = Math.atan2(dz, dx) + e.strafeDir * 1.25;
          goalX = e.x + Math.cos(flankAng) * 28;
          goalZ = e.z + Math.sin(flankAng) * 28;
        } else {
          // Tactical circle-strafe at optimal engagement distance (45-70m)
          const flankAng = Math.atan2(dz, dx) + e.strafeDir * 1.45;
          goalX = e.x + Math.cos(flankAng) * 25;
          goalZ = e.z + Math.sin(flankAng) * 25;
        }

        const desiredYaw = Math.atan2(-(goalX - e.x), -(goalZ - e.z));
        const yawDiff = wrapAngle(desiredYaw - e.yaw);
        e.yaw = wrapAngle(e.yaw + clamp(yawDiff, -e.cfg.turnRate * 0.72 * dt, e.cfg.turnRate * 0.72 * dt));

        const desiredSpd = Math.abs(yawDiff) < 0.85 ? e.cfg.maxSpeed * 0.56 : e.cfg.maxSpeed * 0.22;
        e.speed += (desiredSpd - e.speed) * Math.min(1, dt * 3);

        const nx = e.x - Math.sin(e.yaw) * e.speed * dt;
        const nz = e.z - Math.cos(e.yaw) * e.speed * dt;
        const res = this.world.resolveVehiclePosition(nx, nz, e.cfg.radius);
        if (res.hitWall) {
          e.strafeDir *= -1;
          e.wpIndex = (e.wpIndex + 1) % this.world.waypoints.length;
        }
        e.x = res.x;
        e.z = res.z;
      }

      // Enemy Turret tracking & firing
      const targetWorldYaw = Math.atan2(-dx, -dz);
      const targetLocal = wrapAngle(targetWorldYaw - e.yaw);
      const tDiff = wrapAngle(targetLocal - e.turretLocalYaw);
      e.turretLocalYaw = wrapAngle(e.turretLocalYaw + clamp(tDiff, -e.cfg.turretRate * 0.65 * dt, e.cfg.turretRate * 0.65 * dt));
      e.turretWorldYaw = wrapAngle(e.yaw + e.turretLocalYaw);

      e.recoil = Math.max(0, e.recoil - dt * 1.4);
      e.rig.root.position.set(e.x, 0.14, e.z);
      e.rig.root.rotation.y = e.yaw;
      if (e.rig.turretPivot) e.rig.turretPivot.rotation.y = e.turretLocalYaw;
      if (e.rig.gunPivot) e.rig.gunPivot.position.z = e.rig.gunBaseZ + e.recoil;

      if (!e.passive && !p.dead) {
        e.reloadTimer -= dt;
        if (hasLOS && distToPlayer < 155 && Math.abs(tDiff) < 0.14 && e.reloadTimer <= 0) {
          this._fireOneRound(e, false, 'AP');
          e.reloadTimer = e.cfg.reloadTime * (1.25 + Math.random() * 0.55);
        }
      }
    }

    // Wave progression
    if (this.mode === 'wave' && aliveCount === 0 && !p.dead) {
      if (this.waveClearTimer <= 0) {
        this.waveClearTimer = 3.2;
        this._toast(`第 ${this.wave} 波敌军全歼！准备迎接下一波...`, 'heal');
        // Partial wave-clear repair bonus
        p.hp = Math.min(p.maxHp, p.hp + Math.round(p.maxHp * 0.25));
      } else {
        this.waveClearTimer -= dt;
        if (this.waveClearTimer <= 0) {
          this._spawnWave(this.wave + 1);
        }
      }
    }
  }

  _updateProjectiles(dt) {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const pr = this.projectiles[i];
      pr.life -= dt;
      if (pr.life <= 0) {
        this._removeProjectile(i);
        continue;
      }

      const prevPos = pr.pos.clone();
      pr.vel.y += pr.gravity * dt;
      pr.pos.addScaledVector(pr.vel, dt);
      pr.mesh.position.copy(pr.pos);
      pr.mesh.lookAt(pr.pos.clone().add(pr.vel));

      // Sub-step check so fast 145 m/s shells never tunnel through vehicles or walls
      let hit = false;
      const steps = 3;
      for (let s = 1; s <= steps; s++) {
        const sp = prevPos.clone().lerp(pr.pos, s / steps);

        // 1. Ground impact
        if (sp.y <= 0.16) {
          this._explodeProjectile(pr, new THREE.Vector3(sp.x, 0.2, sp.z), 'ground');
          hit = true;
          break;
        }

        // 2. Destructible urban props
        for (const d of this.world.destructibles) {
          if (d.destroyed) continue;
          if (sp.y < 5.8 && Math.hypot(sp.x - d.x, sp.z - d.z) < d.radius + 0.6) {
            this._damageDestructible(d, pr.ammoType === 'HE' ? pr.damage * 1.4 : pr.damage * 0.7, sp, false);
            this._explodeProjectile(pr, sp, 'building');
            hit = true;
            break;
          }
        }
        if (hit) break;

        // 3. Static Tong'an Jiayuan buildings (hard cover!)
        if (this.world.hitsBuilding(sp.x, sp.y, sp.z, 0.15)) {
          this._explodeProjectile(pr, sp, 'building');
          hit = true;
          break;
        }

        // 4. Vehicle hits
        if (pr.owner === 'player') {
          for (const e of this.enemies) {
            if (e.dead) continue;
            if (sp.y < 3.6 && Math.hypot(sp.x - e.x, sp.z - e.z) < e.cfg.radius + 0.65) {
              this._damageEnemy(e, pr.damage, sp, pr.ammoType);
              this._applySplash(pr, sp);
              hit = true;
              break;
            }
          }
        } else if (this.player && !this.player.dead) {
          if (sp.y < 3.6 && Math.hypot(sp.x - this.player.x, sp.z - this.player.z) < this.player.cfg.radius + 0.5) {
            this._damagePlayer(pr.damage, pr.shooter);
            this.vfx.spawnExplosion(sp, 0.9, 'he');
            hit = true;
            break;
          }
        }
        if (hit) break;
      }

      if (hit) {
        this._removeProjectile(i);
      }
    }
  }

  _applySplash(pr, pos) {
    if (pr.ammoType !== 'HE') return;
    // HE splash damages nearby destructibles & enemies
    for (const d of this.world.destructibles) {
      if (d.destroyed) continue;
      const dist = Math.hypot(d.x - pos.x, d.z - pos.z);
      if (dist < pr.splashRadius + d.radius) {
        this._damageDestructible(d, pr.damage * (1 - dist / (pr.splashRadius + d.radius + 2)), pos, false);
      }
    }
    if (pr.owner === 'player') {
      for (const e of this.enemies) {
        if (e.dead) continue;
        const dist = Math.hypot(e.x - pos.x, e.z - pos.z);
        if (dist > e.cfg.radius + 0.7 && dist < pr.splashRadius) {
          this._damageEnemy(e, Math.round(pr.damage * 0.45 * (1 - dist / pr.splashRadius)), pos, 'HE');
        }
      }
    }
  }

  _explodeProjectile(pr, pos, surface) {
    const scale = pr.ammoType === 'HE' ? 1.25 : 0.72;
    this.vfx.spawnExplosion(pos, scale, surface);
    if (surface === 'building') {
      this.vfx.spawnDebrisBurst(pos, pr.ammoType === 'HE' ? 8 : 4, 0xc4b8a6, 9, [0.22, 0.55]);
    }
    const dist = this.player ? Math.hypot(pos.x - this.player.x, pos.z - this.player.z) : 0;
    this.sound.play(surface === 'building' ? 'building_hit_collapse' : 'impact_ground_he', {
      volume: pr.ammoType === 'HE' ? 0.9 : 0.65,
      distance: dist,
    });
    this._applySplash(pr, pos);
  }

  _removeProjectile(idx) {
    const pr = this.projectiles[idx];
    this.scene.remove(pr.mesh);
    pr.mesh.geometry.dispose();
    pr.mesh.material.dispose();
    this.projectiles.splice(idx, 1);
  }

  _updateCamera(dt) {
    if (this.state === 'garage' && this.garageShowcase) {
      this.garageOrbit += dt * 0.28;
      const cx = 116;
      const cz = 168;
      const r = 11.2;
      this.camera.fov = 46;
      this.camera.updateProjectionMatrix();
      this.camera.position.set(cx + Math.cos(this.garageOrbit) * r, 4.3, cz + Math.sin(this.garageOrbit) * r);
      this.camera.lookAt(cx, 1.85, cz);
      this.sun.target.position.set(cx, 0, cz);
      this.sun.position.set(cx + 85, 140, cz + 70);
      return;
    }

    const p = this.player;
    if (!p) return;

    this.cameraShake = Math.max(0, this.cameraShake - dt * 1.9);
    const sx = (Math.random() - 0.5) * this.cameraShake * 0.7;
    const sy = (Math.random() - 0.5) * this.cameraShake * 0.5;

    const targetFov = this.sniperMode ? 19 : 58;
    if (Math.abs(this.camera.fov - targetFov) > 0.2) {
      this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, dt * 14);
      this.camera.updateProjectionMatrix();
    }

    if (this.sniperMode) {
      // Gunner optical sight camera mounted just above gun mantlet
      const eyeX = p.x - Math.sin(p.turretWorldYaw) * 1.3;
      const eyeZ = p.z - Math.cos(p.turretWorldYaw) * 1.3;
      this.camera.position.set(eyeX + sx * 0.3, 2.55 + sy * 0.3, eyeZ);
      this.camera.lookAt(this.aimWorldPoint);
    } else {
      // 3rd-person WoT-style tactical chase camera slightly above turret roof
      const dist = 13.8;
      const height = 4.6 + Math.sin(this.camPitch) * 7.2;
      const horiz = Math.cos(this.camPitch * 0.65) * dist;
      const camX = p.x + Math.sin(this.camYaw) * horiz;
      const camZ = p.z + Math.cos(this.camYaw) * horiz;
      this.camera.position.set(camX + sx, Math.max(2.6, height + sy), camZ);
      const lookX = p.x - Math.sin(this.camYaw) * 14;
      const lookZ = p.z - Math.cos(this.camYaw) * 14;
      this.camera.lookAt(lookX, 2.35 - this.camPitch * 2.4, lookZ);
    }

    // Keep shadow frustum centered around player for crisp shadows everywhere in Tong'an Jiayuan!
    this.sun.target.position.set(p.x, 0, p.z);
    this.sun.position.set(p.x + 80, 145, p.z + 65);
  }

  _updateHudStatic() {
    if (!this.player) return;
    const aliveEnemies = this.enemies.filter((e) => !e.dead).length;
    this.el.hudWave.textContent = this.mode === 'wave' ? String(this.wave) : '自由';
    this.el.hudEnemies.textContent = String(aliveEnemies);
    this.el.hudKills.textContent = String(this.kills);
    this.el.hudDestruct.textContent = String(this.destructCount);
  }

  _updateHudFrame(dt) {
    const p = this.player;
    if (!p) return;

    this._updateHudStatic();

    // Speed & HP
    this.el.hudSpeed.textContent = String(Math.round(Math.abs(p.speed) * 3.6));
    const hpPct = Math.round((p.hp / p.maxHp) * 100);
    this.el.hudHpFill.style.width = `${hpPct}%`;
    this.el.hudHpFill.className = `hp-bar-fill${hpPct <= 28 ? ' danger' : hpPct <= 55 ? ' warn' : ''}`;
    this.el.hudHpText.textContent = `${p.hp} / ${p.maxHp}`;

    // Reload rings (mobile + center reticle + Windows PC reload bar)
    const reloadFrac = 1 - p.reloadTimer / p.cfg.reloadTime;
    const ready = p.reloadTimer <= 0.02;
    this.el.fireBtn.classList.toggle('reloading', !ready);
    this.el.fireLabel.textContent = ready ? '开火' : `${p.reloadTimer.toFixed(1)}s`;
    this.el.fireRingFg.style.strokeDashoffset = String((1 - reloadFrac) * 276.46);
    this.el.reticleReloadArc.style.strokeDashoffset = String((1 - reloadFrac) * 226.2);
    this.el.reticleReloadArc.style.stroke = ready ? '#22c55e' : '#f59e0b';
    if (this.el.pcReloadVal && this.el.pcReloadFill) {
      this.el.pcReloadVal.textContent = ready ? '装填就绪' : `${p.reloadTimer.toFixed(1)}s`;
      this.el.pcReloadVal.classList.toggle('reloading', !ready);
      this.el.pcReloadFill.style.width = `${Math.round(reloadFrac * 100)}%`;
      this.el.pcReloadFill.classList.toggle('reloading', !ready);
    }

    // Repair kit cooldown
    if (this.repairCooldown > 0) {
      this.el.repairBtn.disabled = true;
      this.el.repairBtn.classList.remove('ready-heal');
      this.el.repairLabel.textContent = `${Math.ceil(this.repairCooldown)}s`;
    } else {
      this.el.repairBtn.disabled = false;
      this.el.repairBtn.classList.toggle('ready-heal', p.hp < p.maxHp);
      this.el.repairLabel.textContent = '急救包';
    }

    // Target / Reticle indicator
    const target = this._hoveredEnemy || this.lockedEnemy;
    if (target && !target.dead) {
      const dist = Math.round(Math.hypot(target.x - p.x, target.z - p.z));
      this.el.reticleDot.className = 'reticle-dot enemy';
      this.el.reticleInfo.textContent = `${target.cfg.name} · ${dist}m`;
      this.el.targetBanner.classList.remove('hidden');
      this.el.targetName.textContent = `敌方 ${target.cfg.name}`;
      this.el.targetHpFill.style.width = `${Math.round((target.hp / target.maxHp) * 100)}%`;
      this.el.targetDist.textContent = `${dist} m`;
    } else {
      this.el.reticleDot.className = 'reticle-dot';
      this.el.reticleInfo.textContent = this.ammoType === 'HE' ? 'HE 高爆破拆' : 'AP 穿甲弹';
      this.el.targetBanner.classList.add('hidden');
    }

    // Incoming damage directional arc
    if (this.damageArcTimer > 0) {
      this.damageArcTimer -= dt;
      this.el.damageArc.classList.remove('hidden');
      this.el.damageArc.style.opacity = String(Math.min(1, this.damageArcTimer));
      this.el.damageArc.style.transform = `rotate(${this.damageArcAngle}rad)`;
    } else {
      this.el.damageArc.classList.add('hidden');
    }

    // Minimap render
    this.minimap.render(p, this.enemies, this.pickups, this.world.destructibles);
  }

  _loop(now) {
    requestAnimationFrame(this._loop);
    const dt = Math.min(0.05, (now - this._lastTime) / 1000);
    this._lastTime = now;

    if (this.state === 'playing') {
      this._updatePlayer(dt);
      this._updateEnemies(dt);
      this._updateProjectiles(dt);
      this.vfx.update(dt);
      this._updateCamera(dt);
      this._updateHudFrame(dt);
    } else if (this.state === 'garage') {
      this._updateCamera(dt);
    }

    this.renderer.render(this.scene, this.camera);
  }
}

window.__game = new ArmoredTankGame();
