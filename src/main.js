import { initLanguage, isEnglish, t as tr } from './i18n.js';
import './styles.css';
import { dressStreets } from './masonry.js';
import { cityBuildings } from './architecture.js';
import { missions, campaignOutcome } from './campaign.js';
import { repairDemoSpot, attachCrane, canReach, servicePlatoon, updateCrane, releaseCrane } from './repair.js';
import { swarmRoster, launchFirefly, animateFirefly } from './swarm.js';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { VEHICLES, getVehicleConfig } from './vehicles.js';
import { SoundManager } from './audio.js';
import { shapeMap, seat, drive } from './terrain.js';
import { GameWorld } from './world.js';
import { RtsInputController } from './controls.js';
import { Minimap } from './minimap.js';
import { VfxSystem } from './vfx.js';
import { AirstrikeSystem } from './airstrike.js';
import { SMOKE_COOLDOWN, SMOKE_DURATION, SMOKE_RADIUS, createSmokeCloud, updateSmokeClouds, isTargetConcealedBySmoke, isInsideSmoke, shouldAutoDeploySmoke } from './smoke.js';

const MAX_PLATOON = 5;
const vehicleOrder = ['mbt', 'ifv', 'afv6x6', 'afv8x8', 'spm', 'himars', 'swarm', 'repair'];
const defaultRoster = () => Object.fromEntries(vehicleOrder.map((id, i) => [id, Number(i < MAX_PLATOON)]));
const shortNames = { mbt: 'MBT', afv6x6: '6×6', afv8x8: '8×8', ifv: 'IFV', spm: 'Mortar', himars: 'HIMARS', swarm: 'SWARM', repair: 'ARV' };
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const wrapAngle = (a) => {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
};

class DefiladeArmorGame {
  constructor() {
    this.canvas = document.getElementById('game-canvas');
    const urlParams = new URLSearchParams(window.location.search);
    const hasTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
    this.isDesktop = urlParams.get('platform') === 'win' || (!hasTouch && window.innerWidth >= 900);
    document.body.classList.toggle('platform-win', this.isDesktop);
    document.body.classList.toggle('platform-mobile', !this.isDesktop);

    this.state = 'loading'; // loading | garage | playing | modal
    this.mode = urlParams.get('mode') === 'campaign' ? 'campaign' : 'wave';
    this.selectedMapId = 'donetsk';
    const demoVehicle = urlParams.get('vehicle');
    const demo = vehicleOrder.includes(demoVehicle);
    this.previewVehicleId = demo ? demoVehicle : 'mbt';
    this.roster = demo
      ? Object.fromEntries(vehicleOrder.map(id => [id, Number(id === demoVehicle)]))
      : defaultRoster();
    this.repairDemo = demoVehicle === 'repair';
    if (this.repairDemo) this.roster.mbt = 1;
    if (demo) this.mode = 'free';
    this.highQuality = true;
    this.tacticalPaused = false;
    this.attackMoveArmed = false;
    this.airstrikeArmed = false;
    this.airstrikeOrigin = null;
    this.airstrikeYaw = 0;
    this.directUnit = null; // non-null when in F5 Direct Control mode

    this.sound = new SoundManager();
    this.minimap = new Minimap(document.getElementById('minimap-canvas'), (wx, wz) => {
      if (this.state !== 'playing' || this.directUnit) return;
      const b = this.world?.bounds || { minX: -230, maxX: 370, minZ: -260, maxZ: 320 };
      this.camTargetX = clamp(wx, b.minX + 10, b.maxX - 10);
      this.camTargetZ = clamp(wz, b.minZ + 10, b.maxZ - 10);
    });

    this.vehicleTemplates = new Map();
    this.mapCache = new Map(); // id -> { glbScene, worldData }
    this.activeMapScene = null;
    this.world = null;
    this.garageShowcase = [];
    this.allies = [];
    this.enemies = [];
    this.projectiles = [];
    this.flights = [];
    this.pickups = [];
    this.unitPlates = new Map();

    // Combat metrics
    this.wave = 1;
    this.kills = 0;
    this.destructCount = 0;
    this.waveClearTimer = 0;
    this.repairCooldown = 0;
    this.reinforceCharges = 0;
    this.smokeClouds = [];
    this.cameraShake = 0;

    // Defilade Oblique Top-Down RTS Camera state
    this.camTargetX = -30;
    this.camTargetZ = 62;
    this.camYaw = 0.56;       // Oblique angle looking over 剧院广场 & 顿涅茨克
    this.camZoom = 86;        // Distance from ground target (24..235m)
    this.camPitchOffset = 0;  // Fine tilt adjustment via MMB drag
    this.garageOrbit = 1.08;

    // Right-drag facing preview state
    this.facingDragOrigin = null;
    this.facingDragAngle = 0;

    this.raycaster = new THREE.Raycaster();


    this._initRendererAndScene();
    this._initTacticalOverlays();
    this._initUI();
    this._initInput();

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
    this.scene.fog = new THREE.FogExp2(0xb8d4e6, 0.00145);

    this.camera = new THREE.PerspectiveCamera(46, window.innerWidth / window.innerHeight, 0.5, 1100);

    this.hemi = new THREE.HemisphereLight(0xdbeeff, 0x6b675c, 0.94);
    this.scene.add(this.hemi);

    this.sun = new THREE.DirectionalLight(0xfff4dc, 1.95);
    this.sun.position.set(140, 220, 120);
    this.sun.castShadow = true;
    const shadowRes = this.isDesktop ? 2048 : 1024;
    this.sun.shadow.mapSize.set(shadowRes, shadowRes);
    this.sun.shadow.camera.near = 20;
    this.sun.shadow.camera.far = 520;
    const sc = this.isDesktop ? 165 : 110;
    this.sun.shadow.camera.left = -sc;
    this.sun.shadow.camera.right = sc;
    this.sun.shadow.camera.top = sc;
    this.sun.shadow.camera.bottom = -sc;
    this.sun.shadow.bias = -0.0007;
    this.scene.add(this.sun);
    this.scene.add(this.sun.target);

    const skyGeo = new THREE.SphereGeometry(850, 16, 12);
    this.skyMat = new THREE.ShaderMaterial({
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
    this.scene.add(new THREE.Mesh(skyGeo, this.skyMat));

    this.vfx = new VfxSystem(this.scene);
    this.airstrike = new AirstrikeSystem(this.scene, this.vfx, this.sound, (pos) => this._handleAirstrikeBombImpact(pos));

    const onResize = () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      const maxDpr = this.highQuality ? 2 : 1.25;
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
      this.renderer.setSize(w, h);
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', () => setTimeout(onResize, 180));
  }

  _initTacticalOverlays() {
    this.overlayGroup = new THREE.Group();
    this.scene.add(this.overlayGroup);

    // Firing range ring around primary selected unit
    const rangeGeo = new THREE.RingGeometry(138, 140, 192);
    rangeGeo.rotateX(-Math.PI / 2);
    this.rangeRing = new THREE.Mesh(
      rangeGeo,
      new THREE.MeshBasicMaterial({ color: 0x4ade80, transparent: true, opacity: 0.22, side: THREE.DoubleSide }),
    );
    this.rangeRing.position.y = 0.24;
    this.rangeRing.visible = false;
    this.overlayGroup.add(this.rangeRing);

    // Right-click & drag Defilade facing preview arrow
    this.facingPreview = new THREE.Group();
    const fpRing = new THREE.Mesh(
      new THREE.RingGeometry(2.6, 3.3, 24).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x4ade80, transparent: true, opacity: 0.85, side: THREE.DoubleSide }),
    );
    const fpShaft = new THREE.Mesh(
      new THREE.PlaneGeometry(1.1, 10).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x4ade80, transparent: true, opacity: 0.85, side: THREE.DoubleSide }),
    );
    fpShaft.position.z = -5.5;
    const fpTip = new THREE.Mesh(
      new THREE.ConeGeometry(2.2, 4.2, 4).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x86efac, transparent: true, opacity: 0.92 }),
    );
    fpTip.position.z = -11.5;
    this.facingPreview.add(fpRing, fpShaft, fpTip);
    this.facingPreview.position.y = 0.35;
    this.facingPreview.visible = false;
    this.overlayGroup.add(this.facingPreview);

    // Pulsing ground click feedback markers
    this.orderPings = [];
    this.orderLinesGroup = new THREE.Group();
    this.overlayGroup.add(this.orderLinesGroup);
  }

  _initUI() {
    this.el = {
      garage: document.getElementById('garage-overlay'),
      hud: document.getElementById('hud'),
      platesLayer: document.getElementById('unit-plates-layer'),
      tpBanner: document.getElementById('tactical-pause-banner'),
      directReticle: document.getElementById('direct-reticle'),
      toastLayer: document.getElementById('toast-layer'),
      vehGrid: document.getElementById('veh-grid'),
      specTitle: document.getElementById('spec-title'),
      specDesc: document.getElementById('spec-desc'),
      specBars: document.getElementById('spec-bars'),
      startBtn: document.getElementById('btn-start'),
      loadBarWrap: document.getElementById('load-bar-wrap'),
      loadBarFill: document.getElementById('load-bar-fill'),
      hudModeLabel: document.getElementById('hud-mode-label'),
      hudWave: document.getElementById('hud-wave'),
      hudAllies: document.getElementById('hud-allies'),
      hudEnemies: document.getElementById('hud-enemies'),
      hudKills: document.getElementById('hud-kills'),
      hudDestruct: document.getElementById('hud-destruct'),
      platoonCards: document.getElementById('platoon-cards'),
      btnTacPause: document.getElementById('btn-tac-pause'),
      btnCamReset: document.getElementById('btn-cam-reset'),
      btnQuality: document.getElementById('btn-quality'),
      btnMute: document.getElementById('btn-mute'),
      btnMenu: document.getElementById('btn-menu'),
      btnSelectAll: document.getElementById('btn-select-all'),
      btnReinforce: document.getElementById('btn-reinforce'),
      cmdAttackMove: document.getElementById('cmd-attack-move'),
      cmdStop: document.getElementById('cmd-stop'),
      cmdAmmo: document.getElementById('cmd-ammo'),
      cmdAmmoK: document.getElementById('cmd-ammo-k'),
      cmdAmmoT: document.getElementById('cmd-ammo-t'),
      cmdRepair: document.getElementById('cmd-repair'),
      cmdRepairT: document.getElementById('cmd-repair-t'),
      cmdSmoke: document.getElementById('cmd-smoke'),
      cmdSmokeT: document.getElementById('cmd-smoke-t'),
      cmdAirstrike: document.getElementById('cmd-airstrike'),
      cmdAirstrikeT: document.getElementById('cmd-airstrike-t'),
      cmdDirect: document.getElementById('cmd-direct'),
      cmdDirectT: document.getElementById('cmd-direct-t'),
      cmdTouchMode: document.getElementById('cmd-touch-mode'),
      cmdTouchT: document.getElementById('cmd-touch-t'),
      modal: document.getElementById('modal-overlay'),
      modalKicker: document.getElementById('modal-kicker'),
      modalTitle: document.getElementById('modal-title'),
      modalStats: document.getElementById('modal-stats'),
      modalPrimary: document.getElementById('btn-modal-primary'),
      modalRestart: document.getElementById('btn-modal-restart'),
      modalGarage: document.getElementById('btn-modal-garage'),
    };

    document.getElementById('roster-clear').addEventListener('click', () => {
      for (const id of vehicleOrder) this.roster[id] = 0;
      this._updateRoster();
    });
    document.getElementById('roster-reset').addEventListener('click', () => {
      this.roster = defaultRoster();
      this._updateRoster();
    });
    initLanguage(() => this._refreshLanguage());
    this._renderVehicleCards();

    document.querySelectorAll('.map-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.sound.unlock();
        this._selectMap(btn.dataset.map);
      });
    });

    document.querySelectorAll('.mode-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.mode === this.mode);
      btn.addEventListener('click', () => {
        this.sound.unlock();
        this.mode = btn.dataset.mode;
        document.querySelectorAll('.mode-btn').forEach((b) => b.classList.toggle('active', b === btn));
        this._updateRoster();
      });
    });

    this.el.startBtn.addEventListener('click', () => {
      this._startMatch();
      this.sound.unlock().then(() => {
        if (this.state === 'playing') this.sound.startAmbience();
      });
    });

    document.getElementById('btn-tp-resume').addEventListener('click', () => this._toggleTacticalPause());
    this.el.btnTacPause.addEventListener('click', () => this._toggleTacticalPause());
    this.el.btnCamReset.addEventListener('click', () => this._focusSelectedOrPlatoon());

    this.el.btnQuality.addEventListener('click', () => {
      this.highQuality = !this.highQuality;
      this.el.btnQuality.textContent = this.highQuality ? tr('高画质') : tr('流畅');
      this.renderer.shadowMap.enabled = this.highQuality;
      this.sun.castShadow = this.highQuality;
      const maxDpr = this.highQuality ? 2 : 1.25;
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
      this._toast(this.highQuality ? '已切换至高画质阴影模式' : '已切换至流畅 60FPS 模式');
    });

    this.el.btnMute.addEventListener('click', () => {
      this.sound.unlock();
      const muted = this.sound.toggleMute();
      this.el.btnMute.textContent = muted ? '🔇' : '🔊';
    });

    this.el.btnMenu.addEventListener('click', () => {
      if (this.state === 'playing') this._openModal('paused');
    });

    this.el.btnSelectAll.addEventListener('click', () => this._selectAllAllies());
    this.el.btnReinforce.addEventListener('click', () => this._callReinforcement());

    this.el.cmdAttackMove.addEventListener('click', () => this._armAttackMove());
    this.el.cmdStop.addEventListener('click', () => this._stopSelected());
    this.el.cmdAmmo.addEventListener('click', () => this._toggleSelectedAmmo());
    this.el.cmdRepair.addEventListener('click', () => this._repairSelected());
    this.el.cmdSmoke?.addEventListener('click', () => this._deploySmoke());
    this.el.cmdAirstrike.addEventListener('click', () => this._armAirstrike());
    this.el.cmdDirect.addEventListener('click', () => this._toggleDirectControl());
    this.el.cmdTouchMode.addEventListener('click', () => {
      this.input.touchCommandMode = !this.input.touchCommandMode;
      this.el.cmdTouchT.textContent = this.input.touchCommandMode ? tr('指令模式') : tr('点选模式');
      this._toast(this.input.touchCommandMode ? '点击地面/敌军直接下达行军与集火指令' : '点击单位切换选中状态');
    });

    this.el.modalPrimary.addEventListener('click', () => {
      if (this._modalType === 'paused') this._resumeFromModal();
      else if (this._modalType === 'victory') {
        const next = missions[this.missionIndex + 1];
        if (!next) return this._returnToGarage();
        this._selectMap(next.map);
        this._startMatch();
      } else this._startMatch();
    });
    this.el.modalRestart.addEventListener('click', () => this._startMatch());
    this.el.modalGarage.addEventListener('click', () => this._returnToGarage());
  }

  get missionIndex() {
    return missions.findIndex(m => m.map === this.selectedMapId);
  }

  _selectMap(mapId) {
    if (mapId === this.selectedMapId) return;
    this.selectedMapId = mapId;
    for (const btn of document.querySelectorAll('.map-btn')) {
      btn.classList.toggle('active', btn.dataset.map === mapId);
    }
    if (this.mapCache.has(mapId)) this._activateMap(mapId);
    if (this.state === 'garage') this._updateRoster();
  }

  _initInput() {
    this.input = new RtsInputController(this.canvas, {
      isActive: () => this.state === 'playing',
      isDirectControl: () => Boolean(this.directUnit),
      isAttackMoveArmed: () => this.attackMoveArmed,
      isAirstrikeArmed: () => this.airstrikeArmed,
      onFirstGesture: () => this.sound.unlock(),
      onLeftClick: (x, y, shift) => this._handleLeftClick(x, y, shift),
      onBoxSelect: (x1, y1, x2, y2, shift) => this._handleBoxSelect(x1, y1, x2, y2, shift),
      onRightClick: (x, y) => this._handleContextOrder(x, y, null),
      onRightDragStart: (x, y) => {
        const pt = this._screenToGround(x, y);
        if (pt && this._getSelectedAllies().length > 0) {
          this.facingDragOrigin = pt;
        }
      },
      onRightDragMove: (x, y) => {
        if (!this.facingDragOrigin) return;
        const pt = this._screenToGround(x, y);
        if (!pt) return;
        const dx = pt.x - this.facingDragOrigin.x;
        const dz = pt.z - this.facingDragOrigin.z;
        if (Math.hypot(dx, dz) > 2.0) {
          this.facingDragAngle = Math.atan2(-dx, -dz);
          seat(this.facingPreview, this.height, this.facingDragOrigin.x, this.facingDragOrigin.z, this.facingDragAngle, 0.35);
          this.facingPreview.visible = true;
        }
      },
      onRightDragEnd: (x, y) => {
        this.facingPreview.visible = false;
        if (!this.facingDragOrigin) return;
        const pt = this._screenToGround(x, y);
        let facing = null;
        if (pt) {
          const dx = pt.x - this.facingDragOrigin.x;
          const dz = pt.z - this.facingDragOrigin.z;
          if (Math.hypot(dx, dz) > 2.0) {
            facing = Math.atan2(-dx, -dz);
          }
        }
        this._issueMoveFormation(this.facingDragOrigin.x, this.facingDragOrigin.z, facing, false);
        this.facingDragOrigin = null;
      },
      onAttackMoveClick: (x, y) => {
        this.attackMoveArmed = false;
        this.canvas.classList.remove('attack-cursor');
        this.el.cmdAttackMove.classList.remove('active');
        const pt = this._screenToGround(x, y);
        if (pt) this._issueMoveFormation(pt.x, pt.z, null, true);
      },
      onCancelAttackMove: () => {
        this.attackMoveArmed = false;
        this.canvas.classList.remove('attack-cursor');
        this.el.cmdAttackMove.classList.remove('active');
      },
      onArmAirstrike: () => this._armAirstrike(),
      onCancelAirstrike: () => this._cancelAirstrike(),
      onAirstrikeHover: (x, y) => {
        const pt = this._screenToGround(x, y);
        if (pt) this.airstrike.showPreview(pt.x, pt.z, this.camYaw);
      },
      onAirstrikeDragStart: (x, y) => {
        const pt = this._screenToGround(x, y);
        if (pt) {
          this.airstrikeOrigin = pt.clone();
          this.airstrikeYaw = this.camYaw;
          this.airstrike.showPreview(pt.x, pt.z, this.airstrikeYaw);
        }
      },
      onAirstrikeDragMove: (x, y) => {
        if (!this.airstrikeOrigin) return;
        const pt = this._screenToGround(x, y);
        if (!pt) return;
        const dx = pt.x - this.airstrikeOrigin.x;
        const dz = pt.z - this.airstrikeOrigin.z;
        if (Math.hypot(dx, dz) > 4.0) {
          this.airstrikeYaw = Math.atan2(-dx, -dz);
        }
        this.airstrike.showPreview(this.airstrikeOrigin.x, this.airstrikeOrigin.z, this.airstrikeYaw);
      },
      onAirstrikeConfirm: (x, y) => {
        if (!this.airstrikeOrigin) {
          const pt = this._screenToGround(x, y);
          if (pt) this._confirmAirstrikeAt(pt.x, pt.z, this.camYaw);
          else this._cancelAirstrike();
          return;
        }
        const pt = this._screenToGround(x, y);
        let yaw = this.airstrikeYaw;
        if (pt) {
          const dx = pt.x - this.airstrikeOrigin.x;
          const dz = pt.z - this.airstrikeOrigin.z;
          if (Math.hypot(dx, dz) > 4.0) yaw = Math.atan2(-dx, -dz);
        }
        const { x: tx, z: tz } = this.airstrikeOrigin;
        this.airstrikeOrigin = null;
        this._confirmAirstrikeAt(tx, tz, yaw);
      },
      onAirstrikeTap: (x, y) => {
        const pt = this._screenToGround(x, y);
        if (pt) this._confirmAirstrikeAt(pt.x, pt.z, this.camYaw);
        else this._cancelAirstrike();
      },
      onTouchTap: (x, y, cmdMode) => {
        // First check if user tapped an ally unit
        const hitAlly = this._pickUnitAtScreen(x, y, this.allies);
        if (hitAlly) {
          if (cmdMode && this._assignEscort(hitAlly)) return;
          this._selectOnly(hitAlly);
          return;
        }
        if (cmdMode && this._getSelectedAllies().length > 0) {
          this._handleContextOrder(x, y, null);
        }
      },
      onCameraOrbit: (dx, dy) => {
        this.camYaw = wrapAngle(this.camYaw - dx * 0.0055);
        this.camPitchOffset = clamp(this.camPitchOffset + dy * 0.0035, -0.24, 0.24);
      },
      onCameraZoom: (deltaY) => {
        const factor = deltaY > 0 ? 1.1 : 0.91;
        this.camZoom = clamp(this.camZoom * factor, 24, 235);
      },
      onCameraPanPixels: (dx, dy) => {
        const speed = this.camZoom * 0.0018;
        const cos = Math.cos(this.camYaw);
        const sin = Math.sin(this.camYaw);
        const rx = -dx * speed;
        const rz = -dy * speed;
        const b = this.world?.bounds || { minX: -230, maxX: 370, minZ: -260, maxZ: 320 };
        this.camTargetX = clamp(this.camTargetX + rx * cos + rz * sin, b.minX + 10, b.maxX - 10);
        this.camTargetZ = clamp(this.camTargetZ - rx * sin + rz * cos, b.minZ + 10, b.maxZ - 10);
      },
      onToggleTacticalPause: () => this._toggleTacticalPause(),
      onToggleDirectControl: () => this._toggleDirectControl(),
      onDirectFire: () => {
        if (this.directUnit && !this.directUnit.dead && !this.directUnit.cfg.repairRange && this.directUnit.reloadTimer <= 0 && this.directUnit.burstRemaining <= 0) {
          this.directUnit.reloadTimer = this.directUnit.cfg.reloadTime;
          this.directUnit.burstRemaining = this.directUnit.cfg.burstCount;
          this.directUnit.burstTimer = 0;
        }
      },
      onSelectAll: () => this._selectAllAllies(),
      onSelectUnitIndex: (idx, additive) => {
        const u = this.allies[idx];
        if (!u || u.dead) return;
        if (additive) u.selected = !u.selected;
        else this._selectOnly(u);
        this._syncSelectionVisuals();
      },
      onArmAttackMove: () => this._armAttackMove(),
      onStopSelected: () => this._stopSelected(),
      onToggleAmmo: () => this._toggleSelectedAmmo(),
      onRepairSelected: () => this._repairSelected(),
      onDeploySmoke: () => this._deploySmoke(),
      onFocusSelected: () => this._focusSelectedOrPlatoon(),
      onEscape: () => {
        if (this.directUnit) {
          this._toggleDirectControl();
        } else if (this.airstrikeArmed) {
          this._cancelAirstrike();
        } else if (this.attackMoveArmed) {
          this.attackMoveArmed = false;
          this.canvas.classList.remove('attack-cursor');
          this.el.cmdAttackMove.classList.remove('active');
        } else if (this.state === 'playing') {
          this._openModal('paused');
        } else if (this.state === 'modal' && this._modalType === 'paused') {
          this._resumeFromModal();
        }
      },
    });
  }

  _refreshLanguage() {
    this._renderVehicleCards();
    this._renderMapLabels(this.selectedMapId);
    this.el.toastLayer.replaceChildren();
    if (this.loadFailed) this.el.startBtn.textContent = tr('加载失败，请刷新重试');
    this.el.btnQuality.textContent = tr(this.highQuality ? '高画质' : '流畅');
    this.el.cmdTouchT.textContent = tr(this.input.touchCommandMode ? '指令模式' : '点选模式');
    if (this.state !== 'modal') return;
    this._renderModal(this._modalType);
    this._updateModeHud();
    this.el.btnTacPause.textContent = tr(this.tacticalPaused ? '▶ 恢复' : '⏸ 暂停');
    this.el.cmdDirectT.textContent = tr(this.directUnit ? '返回指挥' : '接管驾驶');
    for (const unit of [...this.allies, ...this.enemies]) {
      if (unit.cfg.id !== 'spm') continue;
      const label = this.unitPlates.get(unit.id)?.el.querySelector('.unit-plate-name');
      if (label) label.textContent = (unit.team === 'ally' ? `[${unit.slot + 1}] ` : '') + tr('迫击炮');
    }
    this._buildPlatoonCards();
    this._syncSelectionVisuals();
    this._updateHudFrame();
  }

  _rosterSize() {
    return vehicleOrder.reduce((total, id) => total + this.roster[id], 0);
  }

  _renderVehicleCards() {
    this.el.vehGrid.replaceChildren();
    for (const id of vehicleOrder) {
      const v = getVehicleConfig(id);
      const row = document.createElement('div');
      row.className = 'veh-card';
      row.dataset.vid = id;
      row.innerHTML = `
        <button type="button" class="veh-info">
          <span class="veh-card-name">${tr(v.name)}</span>
          <span class="veh-card-role">${tr(v.role)}</span>
        </button>
        <div class="quantity">
          <button type="button" data-step="-1" aria-label="${isEnglish ? 'Remove ' : '减少'}${tr(v.name)}">−</button>
          <output></output>
          <button type="button" data-step="1" aria-label="${isEnglish ? 'Add ' : '增加'}${tr(v.name)}">+</button>
        </div>`;
      row.addEventListener('click', event => {
        const step = Number(event.target.closest('[data-step]')?.dataset.step);
        if (step) {
          if (step > 0 && this._rosterSize() >= MAX_PLATOON) return;
          if (step < 0 && !this.roster[id]) return;
          this.roster[id] += step;
        }
        this.sound.unlock();
        this.previewVehicleId = id;
        this._updateRoster(Boolean(step));
      });
      this.el.vehGrid.appendChild(row);
    }
    this._updateRoster(false);
  }

  _updateRoster(rebuild = true) {
    const n = this._rosterSize();
    for (const row of this.el.vehGrid.children) {
      const id = row.dataset.vid;
      const count = this.roster[id];
      row.classList.toggle('active', id === this.previewVehicleId);
      row.classList.toggle('empty', !count);
      row.querySelector('.veh-info').setAttribute('aria-pressed', String(id === this.previewVehicleId));
      row.querySelector('output').textContent = count;
      row.querySelector('[data-step="-1"]').disabled = !count;
      row.querySelector('[data-step="1"]').disabled = n >= MAX_PLATOON;
    }
    document.getElementById('roster-count').textContent = `${n} / ${MAX_PLATOON}`;
    document.getElementById('roster-clear').disabled = !n;
    document.getElementById('roster-note').textContent = tr(n === MAX_PLATOON
      ? '编队已满，先减少一辆即可更换车型。' : '可重复选择同种载具，总计最多 5 辆。');
    this._renderBriefSpecs();
    document.getElementById('campaign-brief').classList.toggle('hidden', this.mode !== 'campaign');
    for (const btn of document.querySelectorAll('.map-btn')) {
      if (this.mode !== 'campaign') {
        delete btn.dataset.mission;
        btn.removeAttribute('aria-label');
        continue;
      }
      const i = missions.findIndex(m => m.map === btn.dataset.map);
      const count = missions[i].enemies.length;
      btn.dataset.mission = isEnglish ? `Mission ${i + 1} · ${count} foes` : `第 ${i + 1} 关 · 敌军 ${count} 辆`;
      btn.setAttribute('aria-label', btn.querySelector('strong').textContent + ' · ' + btn.dataset.mission);
    }
    if (this.state === 'loading') return;
    this.el.startBtn.disabled = n < 1 || n > MAX_PLATOON;
    this.el.startBtn.textContent = n === 0 ? tr('请至少选择 1 辆载具')
      : this.mode === 'campaign'
        ? (isEnglish ? `Start mission ${this.missionIndex + 1} · Deploy ${n}` : `开始第 ${this.missionIndex + 1} 关 · 部署 ${n} 辆载具`)
        : isEnglish ? `Deploy ${n} vehicle${n === 1 ? '' : 's'}` : `部署 ${n} 辆载具 · 进入战场`;
    if (rebuild && this.state === 'garage') this._buildGarageShowcase();
  }

  _renderBriefSpecs() {
    const v = getVehicleConfig(this.previewVehicleId);
    this.el.specTitle.textContent = tr(v.gunLabel);
    this.el.specDesc.textContent = v.repairRange && !this.isDesktop
      ? tr('停车后自动维修附近友车。指令模式下点按友车可跟随，点“前往抢修”可自动寻找受损车辆。')
      : tr(v.desc);
    const rows = v.repairRange ? [
      ['维修/秒', v.repairRate], ['装甲', v.stats.armor], ['机动', v.stats.mobility], ['范围/m', v.repairRange],
    ] : [
      ['火力', v.stats.firepower],
      ['装甲', v.stats.armor],
      ['机动', v.stats.mobility],
      ['装填', v.stats.reload],
    ];
    this.el.specBars.innerHTML = rows
      .map(
        ([k, val]) => `
      <div class="spec-row">
        <span class="spec-k">${tr(k)}</span>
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

    const totalTasks = 8 + VEHICLES.length;
    let done = 0;
    const bump = (label) => {
      done++;
      const pct = Math.round((done / totalTasks) * 100);
      this.el.loadBarFill.style.width = `${pct}%`;
      this.el.startBtn.textContent = `${tr(label)} (${pct}%)`;
    };

    const prepMapScene = (sceneObj) => {
      // The previous city exports combined blank building shells with the landscape.
      // Retain plaza monuments while replacing the shells with destructible facades.
      for (const group of [...sceneObj.children]) {
        if (!group.name.includes('Buildings')) continue;
        for (const child of [...group.children]) {
          if (child.material.name === 'MonumentStone') {
            child.name = 'PlazaMonument';
            sceneObj.attach(child);
          } else child.geometry.dispose();
        }
        group.removeFromParent();
      }
      sceneObj.traverse((obj) => {
        if (obj.isMesh) {
          obj.receiveShadow = true;
          if (obj.name.includes('Buildings') || obj.name.includes('Mass')) {
            obj.castShadow = true;
          }
          if (obj.material) obj.material.side = THREE.FrontSide;
        }
      });
      return sceneObj;
    };

    try {
      // Load Donetsk, Kyiv Suburb, and Kharkiv Warzone maps
      const [donetskData, kyivData, kharkivData, donetskGltf, kyivGltf, kharkivGltf] = await Promise.all([
        fetch('./assets/world_donetsk.json').then((r) => r.json()).then((d) => { bump('加载顿涅茨克数据'); return d; }),
        fetch('./assets/world_kyiv.json').then((r) => r.json()).then((d) => { bump('加载基辅郊区数据'); return d; }),
        fetch('./assets/world_kharkiv.json').then((r) => r.json()).then((d) => { bump('加载哈尔科夫数据'); return d; }),
        loadGlb('./assets/map_donetsk.glb').then((g) => { bump('加载顿涅茨克 3D 地图'); return g; }),
        loadGlb('./assets/map_kyiv.glb').then((g) => { bump('加载基辅郊区 3D 地图'); return g; }),
        loadGlb('./assets/map_kharkiv.glb').then((g) => { bump('加载哈尔科夫 3D 地图'); return g; }),
      ]);

      this.mapCache.set('donetsk', { worldData: donetskData, glbScene: prepMapScene(donetskGltf.scene) });
      this.mapCache.set('kyiv', { worldData: kyivData, glbScene: prepMapScene(kyivGltf.scene) });
      this.mapCache.set('kharkiv', { worldData: kharkivData, glbScene: prepMapScene(kharkivGltf.scene) });
      this._activateMap(this.selectedMapId);

      await Promise.all([
        ...VEHICLES.map(async (v) => {
          const gltf = await loadGlb(v.glb);
          gltf.scene.traverse((obj) => {
            if (obj.isMesh) {
              obj.castShadow = true;
              obj.receiveShadow = true;
            }
          });
          this.vehicleTemplates.set(v.id, gltf.scene);
          bump(isEnglish ? `Loading ${tr(v.name)}` : `加载 ${v.name}`);
        }),
        loadGlb('./assets/vehicles/firefly.glb').then(({scene}) => {
          this.firefly = scene;
          this.firefly.traverse(obj => { if (obj.isMesh) obj.castShadow = true; });
          const beacon = new THREE.Sprite(new THREE.SpriteMaterial({
            map: this.vfx.glowTex, color: 0x41ffed, transparent: true,
            blending: THREE.AdditiveBlending, depthWrite: false,
          }));
          beacon.position.set(0, 0.1, -0.92);
          beacon.scale.set(0.95, 0.95, 1);
          this.firefly.add(beacon);
          bump('加载蜂群无人机');
        }),
        loadGlb('./assets/vehicles/b1b_lancer.glb').then((gltf) => {
          gltf.scene.traverse((obj) => {
            if (obj.isMesh) {
              obj.castShadow = true;
              obj.receiveShadow = true;
            }
          });
          this.airstrike.setBomberTemplate(gltf.scene);
          bump('加载 B-1B 枪骑兵轰炸机');
        }),
      ]);

      this.state = 'garage';
      this._updateRoster(false);
      this.el.loadBarWrap.classList.add('hidden');
      this._buildGarageShowcase();
    } catch (err) {
      console.error('Asset load error:', err);
      this.loadFailed = true;
      this.el.startBtn.textContent = tr('加载失败，请刷新重试');
    }
  }

  _activateMap(mapId) {
    const entry = this.mapCache.get(mapId);
    if (!entry) return;

    if (this.activeMapScene) {
      this.scene.remove(this.activeMapScene);
    }
    if (this.world) {
      this.world.dispose();
    }

    this.activeMapScene = entry.glbScene;
    this.scene.add(this.activeMapScene);
    if (!entry.height) {
      entry.height = shapeMap(entry.glbScene, entry.worldData);
      dressStreets(entry.glbScene);
      entry.glbScene.add(cityBuildings(entry.worldData, entry.height));
    }
    this.height = this.vfx.height = this.airstrike.height = entry.height;
    this.world = new GameWorld(this.scene, entry.worldData, this.isDesktop, this.height, this.activeMapScene);
    this.minimap.bakeStatic(entry.worldData, this.world.obbs);

    // Update atmospheric sky / fog / sun palette per map!
    const sky = entry.worldData.sky || {
      bg: '#9dc3df',
      fog: '#b8d4e6',
      fogDensity: 0.00145,
      top: '#3a77b5',
      horizon: '#cce2f0',
      sunColor: '#fff4dc',
      sunIntensity: 1.95,
      hemiSky: '#dbeeff',
      hemiGround: '#6b675c',
    };
    this.scene.background.set(sky.bg);
    this.scene.fog.color.set(sky.fog);
    this.scene.fog.density = sky.fogDensity;
    this.skyMat.uniforms.topColor.value.set(sky.top);
    this.skyMat.uniforms.horizonColor.value.set(sky.horizon);
    this.sun.color.set(sky.sunColor);
    this.sun.intensity = sky.sunIntensity;
    this.hemi.color.set(sky.hemiSky);
    this.hemi.groundColor.set(sky.hemiGround);

    this._renderMapLabels(mapId);
  }

  _renderMapLabels(mapId) {
    const mapLabel = document.querySelector('.minimap-label');
    if (mapLabel) {
      mapLabel.textContent = mapId === 'kharkiv'
        ? tr('哈尔科夫 · 自由广场')
        : mapId === 'kyiv'
          ? tr('基辅郊区 · 伊尔平河谷')
          : tr('顿涅茨克 · 剧院广场');
    }
    const kicker = document.querySelector('.garage-kicker');
    if (kicker) {
      kicker.textContent = mapId === 'kharkiv'
        ? 'UKRAINE · KHARKIV (FREEDOM SQUARE & SALTIVKA) · DEFILADE RTS'
        : mapId === 'kyiv'
          ? 'UKRAINE · KYIV SUBURB (IRPIN VALLEY) · DEFILADE RTS'
          : "DONETSK · THEATRE SQUARE · DEFILADE TACTICAL RTS";
    }
    const titleEl = document.querySelector('.garage-title');
    if (titleEl) {
      titleEl.textContent = mapId === 'kharkiv'
        ? tr('哈尔科夫 · 装甲突击')
        : mapId === 'kyiv'
          ? tr('基辅郊区 · 装甲突击')
          : tr('顿涅茨克 · 装甲突击');
    }
  }

  _cloneVehicleRig(vehicleId, team) {
    const tpl = this.vehicleTemplates.get(vehicleId);
    const root = tpl.clone(true);
    let turretPivot = null;
    let gunPivot = null;
    const muzzles = [];

    root.traverse((obj) => {
      if (obj.name.startsWith('TurretPivot')) turretPivot = obj;
      else if (obj.name.startsWith('GunPivot')) gunPivot = obj;
      else if (obj.name.startsWith('MuzzleTip')) muzzles.push(obj);

      if (team === 'enemy' && obj.isMesh && obj.material) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        const cloned = mats.map((m) => {
          const cm = m.clone();
          if (cm.color) cm.color.lerp(new THREE.Color(0x9a4838), 0.28);
          return cm;
        });
        obj.material = Array.isArray(obj.material) ? cloned : cloned[0];
      }
    });

    const gunBaseZ = gunPivot ? gunPivot.position.z : 0;

    // Ground selection / team identification ring
    const ringColor = team === 'enemy' ? 0xef4444 : 0x38bdf8;
    const ringGeo = new THREE.RingGeometry(2.8, 3.35, 28);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: ringColor,
      transparent: true,
      opacity: team === 'enemy' ? 0.65 : 0.45,
      side: THREE.DoubleSide,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.y = 0.25;
    root.add(ring);

    // Frontal armor chevron indicator on ground ring (visualizes Defilade facing!)
    const chevGeo = new THREE.ConeGeometry(0.75, 1.5, 3);
    chevGeo.rotateX(-Math.PI / 2);
    const chevMat = new THREE.MeshBasicMaterial({
      color: ringColor,
      transparent: true,
      opacity: 0.78,
    });
    const chevron = new THREE.Mesh(chevGeo, chevMat);
    chevron.position.set(0, 0.28, -4.1);
    root.add(chevron);

    muzzles.sort((a, b) => a.name.localeCompare(b.name));
    const lift = root.getObjectByName('Lift');
    const liftAnchor = gunPivot?.getObjectByName('LiftAnchor');
    return { root, turretPivot, gunPivot, lift, liftAnchor, muzzles, gunBaseZ, ring, chevron };
  }

  _poseLauncher(rig) {
    if (!rig.lift || !rig.liftAnchor) return;
    // Project the upper hinge into the turntable's local YZ plane.
    const { y, z } = rig.liftAnchor.position;
    const pitch = rig.gunPivot.rotation.x;
    const rise = rig.gunPivot.position.y - rig.lift.position.y + y * Math.cos(pitch) - z * Math.sin(pitch);
    const reach = rig.lift.position.z - rig.gunPivot.position.z - z * Math.cos(pitch) - y * Math.sin(pitch);
    rig.lift.rotation.x = Math.atan2(rise, reach);
    rig.lift.scale.z = Math.hypot(rise, reach);
  }

  _formation() {
    const spots = this.world.data.startFormation.map(([, x, z, yaw]) => [x, z, yaw]);
    const ids = vehicleOrder.flatMap(id => Array(this.roster[id]).fill(id));
    if (this.repairDemo && this.mode === 'free' && ids.join() === 'mbt,repair') {
      spots[1] = repairDemoSpot(this.selectedMapId, spots[0]);
    }
    return ids.map((id, slot) => [id, ...spots[slot]]);
  }

  _buildGarageShowcase() {
    this._clearGarageShowcase();
    this._formation().forEach(([id, x, z, yaw]) => {
      const rig = this._cloneVehicleRig(id, 'ally');
      seat(rig.root, this.height, x, z, yaw);
      if (getVehicleConfig(id).indirectRange && rig.gunPivot) {
        rig.gunPivot.rotation.x = 0.62;
        this._poseLauncher(rig);
      }
      this.scene.add(rig.root);
      this.garageShowcase.push(rig);
    });
  }

  _clearGarageShowcase() {
    for (const r of this.garageShowcase) {
      this.scene.remove(r.root);
      // The vehicle meshes share template assets. Only the indicators belong to this rig.
      for (const mesh of [r.ring, r.chevron]) {
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
    }
    this.garageShowcase = [];
  }

  _removeVehicle(u) {
    releaseCrane(u);
    u.wreckMaterials?.forEach(material => material.dispose());
    this.scene.remove(u.rig.root);
  }

  _clearEntities() {
    this._clearGarageShowcase();
    for (const u of [...this.allies, ...this.enemies]) this._removeVehicle(u);
    this.allies = [];
    this.enemies = [];
    for (const flight of this.flights) this.scene.remove(flight.mesh);
    this.flights.length = 0;
    for (const p of this.projectiles) {
      this.scene.remove(p.mesh);
      p.mesh.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) o.material.dispose();
      });
    }
    this.projectiles = [];
    for (const k of this.pickups) {
      this.scene.remove(k.mesh);
      k.mesh.geometry.dispose();
      k.mesh.material.dispose();
    }
    this.pickups = [];
    for (const p of this.orderPings) {
      this.overlayGroup.remove(p.mesh);
      p.mesh.geometry.dispose();
      p.mesh.material.dispose();
    }
    this.orderPings = [];
    this._clearOrderLines();
    this.el.platesLayer.innerHTML = '';
    this.unitPlates.clear();
    this.vfx.clearAll();
    this.airstrike?.clearAll();
  }

  _clearOrderLines() {
    while (this.orderLinesGroup.children.length > 0) {
      const ch = this.orderLinesGroup.children[0];
      this.orderLinesGroup.remove(ch);
      ch.geometry?.dispose();
      ch.material?.dispose();
    }
  }

  _createUnitPlate(unit) {
    const div = document.createElement('div');
    div.className = `unit-plate ${unit.team}`;
    const shortName = unit.cfg.id === 'spm' ? '迫击炮' : shortNames[unit.cfg.id];
    const prefix = unit.team === 'ally' ? `[${unit.slot + 1}] ` : '';
    div.innerHTML = `
      <div class="unit-plate-top">
        <span class="unit-plate-name">${prefix}${tr(shortName)}</span>
        ${unit.team === 'ally' ? `<span class="unit-plate-tag">${unit.ammoType}</span>` : ''}
      </div>
      <div class="unit-plate-hp"><div class="unit-plate-hp-fill"></div></div>
    `;
    this.el.platesLayer.appendChild(div);
    this.unitPlates.set(unit.id, {
      el: div,
      fill: div.querySelector('.unit-plate-hp-fill'),
      tag: div.querySelector('.unit-plate-tag'),
    });
  }

  _removeUnitPlate(unitId) {
    const p = this.unitPlates.get(unitId);
    if (p) {
      p.el.remove();
      this.unitPlates.delete(unitId);
    }
  }

  _spawnAllyUnit(vehicleId, slot, x, z, yaw) {
    const cfg = getVehicleConfig(vehicleId);
    const rig = this._cloneVehicleRig(vehicleId, 'ally');
    if (cfg.repairRange) rig.service = attachCrane(rig.root);
    seat(rig.root, this.height, x, z, yaw);
    this.scene.add(rig.root);

    const unit = {
      id: `ally_${slot}_${Date.now()}`,
      team: 'ally',
      slot,
      cfg,
      rig,
      x,
      z,
      yaw,
      speed: 0,
      turretLocalYaw: 0,
      turretWorldYaw: yaw,
      gunPitch: cfg.indirectRange ? 0.48 : 0,
      recoil: 0,
      hp: cfg.maxHp,
      maxHp: cfg.maxHp,
      ammoType: cfg.repairRange ? 'ARV' : cfg.swarm ? 'UAV' : vehicleId === 'mbt' || cfg.indirectRange ? 'HE' : 'AP',
      reloadTimer: 0,
      burstRemaining: 0,
      burstTimer: 0,
      selected: true,
      order: null, // { type: 'move'|'attackMove'|'attack'|'breach', x, z, facing, target }
      dead: false,
      smokeCooldown: 0,
      statusText: cfg.indirectRange ? '曲射待命' : '待命设伏',
    };
    if (cfg.indirectRange && rig.gunPivot) {
      rig.gunPivot.rotation.x = unit.gunPitch;
      this._poseLauncher(rig);
    }
    this._createUnitPlate(unit);
    return unit;
  }

  _updateModeHud() {
    this.el.hudModeLabel.textContent = tr({ wave: '波次', campaign: '战役', free: '演练' }[this.mode]);
    this.el.hudWave.textContent = this.mode === 'campaign'
      ? `${this.missionIndex + 1}/${missions.length}` : this.mode === 'wave' ? String(this.wave) : tr('自由');
  }

  _startMatch() {
    if (this.state === 'loading' || !this._rosterSize() || this._rosterSize() > MAX_PLATOON) return;
    this._clearEntities();
    this.world.resetDestructibles();
    this.minimap.bakeStatic(this.world.data, this.world.obbs);
    this.input.reset();

    this.allies = this._formation().map(([id, x, z, yaw], slot) => this._spawnAllyUnit(id, slot, x, z, yaw));

    const demoRepair = this.repairDemo && this.mode === 'free' && this.allies.length === 2
      && this.allies[0].cfg.id === 'mbt' && this.allies[1].cfg.id === 'repair';
    if (demoRepair) {
      this.allies[0].hp = Math.round(this.allies[0].maxHp * 0.4);
      this.allies[0].selected = false;
      this.allies[1].order = { type: 'escort', target: this.allies[0] };
    }

    // Position Defilade oblique RTS camera overlooking the platoon & battlefield
    const camInit = this.world.data.cameraStart;
    this.camTargetX = camInit.x;
    this.camTargetZ = camInit.z;
    this.camYaw = camInit.yaw;
    this.camZoom = this.isDesktop ? camInit.zoom : camInit.zoom + 14;
    this.camPitchOffset = 0;
    if (demoRepair) {
      this.camZoom = 32;
      this.camPitchOffset = 0.2;
      this.camTargetX = (this.allies[0].x + this.allies[1].x) / 2;
      this.camTargetZ = (this.allies[0].z + this.allies[1].z) / 2;
    }

    this.wave = 1;
    this.kills = 0;
    this.destructCount = 0;
    this.waveClearTimer = 0;
    this.repairCooldown = 0;
    this.reinforceCharges = this.mode === 'campaign' ? 1 : 0;
    this.smokeClouds = [];
    this.tacticalPaused = false;
    this.attackMoveArmed = false;
    this.airstrikeArmed = false;
    this.airstrikeOrigin = null;
    if (this.airstrike) this.airstrike.cooldown = 0;
    this.directUnit = null;

    this.state = 'playing';
    this.el.garage.classList.add('hidden');
    this.el.modal.classList.add('hidden');
    this.el.hud.classList.remove('hidden');
    this.el.tpBanner.classList.add('hidden');
    this.el.directReticle.classList.add('hidden');
    this.el.btnTacPause.textContent = tr('⏸ 暂停');
    this.el.cmdDirectT.textContent = tr('接管驾驶');
    this.el.btnTacPause.classList.remove('active');
    this.el.cmdDirect.classList.remove('active');
    this.el.cmdAirstrike.classList.remove('active');
    this.el.cmdAttackMove.classList.remove('active');
    this.canvas.classList.remove('attack-cursor');
    this._updateModeHud();

    this._buildPlatoonCards();
    this._syncSelectionVisuals();
    this.sound.startAmbience();

    if (this.mode === 'wave') {
      this._spawnWave(1);
    } else if (this.mode === 'campaign') {
      const mission = missions[this.missionIndex];
      const slots = this.world.data.enemySpawns;
      const lead = this.allies[0];
      for (const [id, slot] of mission.enemies) {
        const [x, z] = slots[slot];
        this._spawnEnemy(id, x, z, Math.atan2(x - lead.x, z - lead.z));
      }
      this._toast(isEnglish
        ? `${tr(mission.title)} · Destroy all ${this.enemies.length} enemies · No respawns`
        : `${mission.title} · 全歼 ${this.enemies.length} 辆敌车 · 敌军不刷新`);
    } else {
      const mapTitle = this.selectedMapId === 'kharkiv'
        ? '哈尔科夫 · 自由广场'
        : this.selectedMapId === 'kyiv'
          ? '基辅郊区 · 伊尔平河谷'
          : '顿涅茨克';
      if (demoRepair) this._toast('维修演练 · 随队抢修受损坦克', 'heal');
      else this._toast(isEnglish ? `${tr(mapTitle)} · Free practice · Select a vehicle to begin.` : `${mapTitle} 自由演练 · 选择载具后下达行军或集火指令`);
      const freeSpawns = this.world.data.freeSpawns;
      for (const [vid, x, z, yaw] of freeSpawns) {
        this._spawnEnemy(vid, x, z, yaw, true);
      }
    }
  }

  _buildPlatoonCards() {
    this.el.platoonCards.innerHTML = '';
    this.el.platoonCards.style.setProperty('--slots', this.allies.length);
    this.allies.forEach((u, idx) => {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'unit-card selected';
      card.dataset.slot = String(idx);
      card.innerHTML = `
        <div class="uc-row1">
          <span class="uc-hotkey">${idx + 1}</span>
          <span class="uc-ammo" data-ammo>${u.ammoType}</span>
        </div>
        <div class="uc-name">${isEnglish ? shortNames[u.cfg.id] : u.cfg.name}</div>
        <div class="uc-hp-bar"><div class="uc-hp-fill" data-hp></div></div>
        <div class="uc-status"><span data-st>${tr('待命')}</span><span data-hpt>${u.hp}</span></div>
      `;
      let lastTap = 0;
      card.addEventListener('click', (e) => {
        this.sound.unlock();
        const unit = this.allies[idx];
        if (!unit || unit.dead) return;
        const now = performance.now();
        if (now - lastTap < 320) {
          this.camTargetX = unit.x;
          this.camTargetZ = unit.z;
        }
        lastTap = now;
        if (e.shiftKey) unit.selected = !unit.selected;
        else this._selectOnly(unit);
        this._syncSelectionVisuals();
      });
      this.el.platoonCards.appendChild(card);
    });
  }

  _getSelectedAllies() {
    return this.allies.filter((u) => !u.dead && u.selected);
  }

  _selectOnly(unit) {
    for (const u of this.allies) u.selected = u === unit;
    this._syncSelectionVisuals();
  }

  _selectAllAllies() {
    for (const u of this.allies) {
      if (!u.dead) u.selected = true;
    }
    this._syncSelectionVisuals();
  }

  _syncSelectionVisuals() {
    const sel = this._getSelectedAllies();
    for (const u of this.allies) {
      if (u.dead) {
        u.rig.ring.visible = false;
        u.rig.chevron.visible = false;
      } else {
        u.rig.ring.visible = true;
        u.rig.chevron.visible = true;
        const col = u.selected ? 0x4ade80 : 0x38bdf8;
        u.rig.ring.material.color.setHex(col);
        u.rig.ring.material.opacity = u.selected ? 0.88 : 0.36;
        u.rig.chevron.material.color.setHex(col);
      }
      const plate = this.unitPlates.get(u.id);
      if (plate) {
        plate.el.classList.toggle('selected', u.selected && !u.dead);
        if (plate.tag) plate.tag.textContent = u.ammoType;
      }
      const card = this.el.platoonCards.children[u.slot];
      if (card) {
        card.classList.toggle('selected', u.selected && !u.dead);
        card.classList.toggle('dead', u.dead);
      }
    }

    // Show ammo type of primary selected unit on command card
    if (sel.length > 0) {
      const primary = sel.find(u => !u.cfg.launcher && !u.cfg.repairRange)
        || sel.find(u => !u.cfg.repairRange) || sel[0];
      this.el.cmdAmmo.title = primary.cfg.repairRange ? tr('前往抢修') + ' (G)' : tr('切换弹种 (G)');
      if (primary.cfg.repairRange) {
        this.el.cmdAmmoK.textContent = 'G';
        this.el.cmdAmmoT.textContent = tr('前往抢修');
        return;
      }
      const a = primary.ammoType;
      this.el.cmdAmmoK.textContent = a;
      this.el.cmdAmmoT.textContent = primary.cfg.swarm ? tr('蜂群投放') : primary.cfg.rocketPod ? tr('高爆火箭') : a === 'HE' ? tr('高爆破拆') : tr('穿甲弹');
    }
  }

  _screenToGround(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(ndc, this.camera);
    const hit = new THREE.Vector3();
    const ray = this.raycaster.ray;
    if (!this.height || ray.direction.y >= -0.001) return null;
    // Find the nearest crossing before refinement so shallow rays cannot pick behind a ridge.
    const far = Math.min(this.camera.far, (ray.origin.y + 4) / -ray.direction.y);
    let lo = 0, hi = 0;
    while (hi < far) {
      hi = Math.min(hi + 2, far);
      ray.at(hi, hit);
      if (hit.y <= this.height(hit.x, hit.z) + 0.14) break;
      lo = hi;
    }
    if (lo === hi) return null;
    for (let i = 0; i < 20; i++) {
      const mid = (lo+hi)/2;
      ray.at(mid, hit);
      if (hit.y > this.height(hit.x,hit.z) + 0.14) lo = mid;
      else hi = mid;
    }
    return hit;
  }

  _projectToScreen(x, y, z) {
    const v = new THREE.Vector3(x, this.height(x,z) + y, z).project(this.camera);
    if (v.z > 1) return null;
    return {
      x: (v.x * 0.5 + 0.5) * window.innerWidth,
      y: (-v.y * 0.5 + 0.5) * window.innerHeight,
    };
  }

  _pickUnitAtScreen(clientX, clientY, list) {
    let best = null;
    let bestDist = 42;
    for (const u of list) {
      if (u.dead) continue;
      const sp = this._projectToScreen(u.x, 1.5, u.z);
      if (!sp) continue;
      const d = Math.hypot(sp.x - clientX, sp.y - clientY);
      if (d < bestDist) {
        bestDist = d;
        best = u;
      }
    }
    return best;
  }

  _pickDestructibleAtScreen(clientX, clientY) {
    let best = null;
    let bestDist = 38;
    for (const d of this.world.destructibles) {
      if (d.destroyed) continue;
      const sp = this._projectToScreen(d.x, 1.8, d.z);
      if (!sp) continue;
      const dist = Math.hypot(sp.x - clientX, sp.y - clientY);
      if (dist < bestDist) {
        bestDist = dist;
        best = d;
      }
    }
    return best;
  }

  _screenRay(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(ndc, this.camera);
    return this.raycaster.ray;
  }

  _pickBuildingAtScreen(clientX, clientY) {
    return this.world.pickBuilding(this._screenRay(clientX, clientY));
  }

  _spawnOrderPing(x, z, color) {
    const geo = new THREE.RingGeometry(1.2, 2.2, 24).rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.92, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(geo, mat);
    seat(mesh, this.height, x, z, 0, 0.34);
    this.overlayGroup.add(mesh);
    this.orderPings.push({ mesh, life: 0.65, maxLife: 0.65 });
  }

  _handleLeftClick(x, y, shift) {
    const hitAlly = this._pickUnitAtScreen(x, y, this.allies);
    if (hitAlly) {
      if (shift) hitAlly.selected = !hitAlly.selected;
      else this._selectOnly(hitAlly);
      this._syncSelectionVisuals();
    } else if (!shift) {
      for (const u of this.allies) u.selected = false;
      this._syncSelectionVisuals();
    }
  }

  _handleBoxSelect(x1, y1, x2, y2, shift) {
    let any = false;
    if (!shift) {
      for (const u of this.allies) u.selected = false;
    }
    for (const u of this.allies) {
      if (u.dead) continue;
      const sp = this._projectToScreen(u.x, 1.5, u.z);
      if (sp && sp.x >= x1 && sp.x <= x2 && sp.y >= y1 && sp.y <= y2) {
        u.selected = true;
        any = true;
      }
    }
    if (any) this._syncSelectionVisuals();
  }

  _assignEscort(target) {
    if (!target || target.dead || this.directUnit) return false;
    const crews = this._getSelectedAllies().filter(u => u.cfg.repairRange && u !== target);
    if (!crews.length) return false;
    for (const u of crews) u.order = { type: 'escort', target };
    this._spawnOrderPing(target.x, target.z, 0x41efba);
    this._toast(isEnglish ? `Escorting ${tr(target.cfg.name)}` : `随队保障 · ${target.cfg.name}`, 'heal');
    return true;
  }

  _handleContextOrder(clientX, clientY, forcedFacing) {
    const sel = this._getSelectedAllies();
    if (sel.length === 0) return;

    if (sel.some(u => u.cfg.repairRange)) {
      const friend = this._pickUnitAtScreen(clientX, clientY, this.allies);
      if (this._assignEscort(friend)) return;
    }
    const fighters = sel.filter(u => !u.cfg.repairRange);
    // 1. Check enemy focus-fire click
    const enemy = this._pickUnitAtScreen(clientX, clientY, this.enemies);
    if (enemy) {
      if (!fighters.length) return this._toast('修理车无武装，请指定友车');
      for (const u of fighters) {
        const path = this.world.findPath(u.x, u.z, enemy.x, enemy.z, u.cfg.radius + 0.7);
        u.order = {
          type: 'attack',
          target: enemy,
          path,
          pathIdx: 0,
          pathGoalX: enemy.x,
          pathGoalZ: enemy.z,
          repathTimer: 0.9,
          stuckTimer: 0,
        };
        u.statusText = '集火目标';
      }
      this._spawnOrderPing(enemy.x, enemy.z, 0xef4444);
      this._toast(isEnglish ? `Focus fire on the enemy ${tr(enemy.cfg.name)}` : `下达集火指令：敌方 ${enemy.cfg.name}`);
      return;
    }

    // 2. Check destructible breach click (cover props, then map buildings)
    const dest = this._pickDestructibleAtScreen(clientX, clientY) || this._pickBuildingAtScreen(clientX, clientY);
    if (dest) {
      if (!fighters.length) return this._toast('修理车无武装，请指定友车');
      for (const u of fighters) {
        if (!u.cfg.swarm) u.ammoType = 'HE';
        const path = this.world.findPath(u.x, u.z, dest.x, dest.z, u.cfg.radius + 0.7);
        u.order = {
          type: 'breach',
          target: dest,
          x: dest.x,
          z: dest.z,
          path,
          pathIdx: 0,
          pathGoalX: dest.x,
          pathGoalZ: dest.z,
          repathTimer: 1.4,
          stuckTimer: 0,
        };
        u.statusText = '高爆破拆';
      }
      this._syncSelectionVisuals();
      this._spawnOrderPing(dest.x, dest.z, 0xf59e0b);
      this._toast(isEnglish ? `HE selected · Targeting the ${tr(dest.name)}` : `切换 HE 破拆目标：${dest.name}`);
      return;
    }

    // 3. Move on ground
    const pt = this._screenToGround(clientX, clientY);
    if (pt) {
      this._issueMoveFormation(pt.x, pt.z, forcedFacing, false);
    }
  }

  _issueMoveFormation(tx, tz, facing, isAttackMove) {
    const sel = this._getSelectedAllies();
    if (sel.length === 0) return;

    // Snap clicked destination out of any building footprint cleanly first
    const baseGoal = this.world.resolveVehiclePosition(tx, tz, 4.2);

    // Compute formation center & orientation (line abreast facing target/drag direction!)
    const avgX = sel.reduce((s, u) => s + u.x, 0) / sel.length;
    const avgZ = sel.reduce((s, u) => s + u.z, 0) / sel.length;
    const moveYaw = facing !== null ? facing : Math.atan2(-(baseGoal.x - avgX), -(baseGoal.z - avgZ));
    // Right vector perpendicular to forward (-sin, -cos) is (cos, -sin)
    const rightX = Math.cos(moveYaw);
    const rightZ = -Math.sin(moveYaw);
    const spacing = 10.5;

    sel.forEach((u, idx) => {
      const offset = (idx - (sel.length - 1) / 2) * spacing;
      const gx = baseGoal.x + rightX * offset;
      const gz = baseGoal.z + rightZ * offset;
      const resolved = this.world.resolveVehiclePosition(gx, gz, u.cfg.radius + 0.7);
      const path = this.world.findPath(u.x, u.z, resolved.x, resolved.z, u.cfg.radius + 0.7);
      const endPt = path[path.length - 1] || resolved;
      u.order = {
        type: isAttackMove ? 'attackMove' : 'move',
        x: endPt.x,
        z: endPt.z,
        facing: facing !== null ? facing : moveYaw,
        path,
        pathIdx: 0,
        pathGoalX: endPt.x,
        pathGoalZ: endPt.z,
        repathTimer: 1.5,
        stuckTimer: 0,
      };
      u.statusText = isAttackMove ? '攻击推进' : facing !== null ? '机动设伏' : '机动行军';
    });

    this._spawnOrderPing(baseGoal.x, baseGoal.z, isAttackMove ? 0xf59e0b : 0x4ade80);
  }

  _armAttackMove() {
    if (this._getSelectedAllies().length === 0) return;
    if (this.airstrikeArmed) this._cancelAirstrike();
    this.attackMoveArmed = !this.attackMoveArmed;
    this.canvas.classList.toggle('attack-cursor', this.attackMoveArmed);
    this.el.cmdAttackMove.classList.toggle('active', this.attackMoveArmed);
    if (this.attackMoveArmed) this._toast('左键点击目标区域下达【攻击推进】指令');
  }

  _armAirstrike() {
    if (this.state !== 'playing' || this.directUnit) return;
    if (this.airstrikeArmed) {
      this._cancelAirstrike();
      return;
    }
    if (!this.airstrike.canCall()) {
      this._toast(isEnglish ? `Airstrike ready in ${Math.ceil(this.airstrike.cooldown)}s` : `轰炸机编队正在重新装弹，剩余 ${Math.ceil(this.airstrike.cooldown)} 秒`);
      return;
    }
    if (this.attackMoveArmed) {
      this.attackMoveArmed = false;
      this.el.cmdAttackMove.classList.remove('active');
    }
    this.airstrikeArmed = true;
    this.airstrikeOrigin = null;
    this.airstrikeYaw = this.camYaw;
    this.canvas.classList.add('attack-cursor');
    this.el.cmdAirstrike.classList.add('active');
    this.airstrike.showPreview(this.camTargetX, this.camTargetZ, this.camYaw);
    if (!this.isDesktop) this._toast(isEnglish ? 'Tap the target area to confirm the airstrike' : '轻触目标区域确认空袭');
    else this._toast('空袭引导就绪：左键点击或按住拖拽指定轰炸走廊方向，右键/ESC 取消');
  }

  _cancelAirstrike() {
    this.airstrikeArmed = false;
    this.airstrikeOrigin = null;
    this.airstrike?.hidePreview();
    this.canvas.classList.remove('attack-cursor');
    this.el.cmdAirstrike.classList.remove('active');
  }

  _confirmAirstrikeAt(tx, tz, yaw) {
    if (!this.airstrike.canCall()) {
      this._cancelAirstrike();
      return;
    }
    this._cancelAirstrike();
    this.airstrike.callAirstrike(tx, tz, yaw);
    this._spawnOrderPing(tx, tz, 0xf97316);
    this._toast('B-1B 枪骑兵轰炸机已切入低空突防航线！（6×500kg 地毯式轰炸）', 'kill');
  }

  _handleAirstrikeBombImpact(pos) {
    this.vfx.spawnExplosion(pos, 2.25, 'mortar');
    this.vfx.spawnDebrisBurst(pos, 16, 0x5c5347, 17, [0.3, 0.85]);

    const distToCam = Math.hypot(pos.x - this.camTargetX, pos.z - this.camTargetZ);
    if (distToCam < 180) {
      this.cameraShake = Math.max(this.cameraShake, 0.72);
    }
    this.sound.play('impact_ground_he', {
      volume: 1.25,
      rate: 0.76,
      distance: distToCam * 0.65,
    });

    const blastRadius = 22.0;
    // Demolish destructible barricades / gates / buildings within 22m
    for (const d of this.world.destructibles) {
      if (d.destroyed) continue;
      const dist = Math.hypot(d.x - pos.x, d.z - pos.z);
      if (dist < blastRadius + d.radius) {
        this._damageDestructible(d, 999, pos, false, true);
      }
    }
    for (const b of this.world.obbs) {
      if (b.destroyed || b.collapsing) continue;
      const dist = Math.hypot(b.x - pos.x, b.z - pos.z);
      if (dist < blastRadius + b.radius) {
        this._damageDestructible(b, 9999, pos, false, true);
      }
    }
    // Obliterate hostile vehicles within 22m (friendly units are safe for clean danger-close CAS!)
    for (const e of this.enemies) {
      if (e.dead) continue;
      const dist = Math.hypot(e.x - pos.x, e.z - pos.z);
      if (dist < blastRadius) {
        const dmg = Math.round(580 * (1 - (dist / blastRadius) * 0.62));
        this._damageUnit(e, dmg, pos, 'HE', null);
      }
    }
  }

  _stopSelected() {
    const sel = this._getSelectedAllies();
    for (const u of sel) {
      u.order = null;
      u.statusText = '原地设伏';
    }
    if (sel.length > 0) this._toast('选中编队已原地停驻设伏');
  }

  _toggleSelectedAmmo() {
    const selected = this._getSelectedAllies();
    if (!selected.length) return;
    if (selected.every(u => u.cfg.repairRange)) {
      if (this.directUnit) return this._toast('停靠友车旁即可自动维修');
      const patient = this.allies.filter(t => !t.dead && t.hp < t.maxHp &&
        selected.some(u => u !== t)).sort((a,b) => a.hp/a.maxHp - b.hp/b.maxHp)[0];
      if (!this._assignEscort(patient)) this._toast('暂无需要抢修的友车');
      return;
    }
    const armed = selected.filter(u => !u.cfg.repairRange);
    const sel = armed.filter(u => !u.cfg.launcher);
    if (!sel.length) return this._toast(armed[0].cfg.swarm ? '投放车仅使用无人机' : '海马斯仅使用高爆火箭');
    const next = sel[0].ammoType === 'AP' ? 'HE' : 'AP';
    for (const u of sel) u.ammoType = next;
    this._syncSelectionVisuals();
    this._toast(next === 'HE' ? '选中单位已切换：HE 高爆破拆弹' : '选中单位已切换：AP 穿甲弹');
  }

  _repairSelected() {
    if (this.repairCooldown > 0) return;
    const sel = this._getSelectedAllies();
    const injured = sel.filter((u) => u.hp < u.maxHp);
    if (injured.length === 0) {
      this._toast('选中载具装甲完好，无需抢修');
      return;
    }
    for (const u of injured) {
      u.hp = Math.min(u.maxHp, u.hp + Math.round(u.maxHp * 0.42));
    }
    this.repairCooldown = 18.0;
    this._toast(isEnglish ? `Repairs complete · Vehicles repaired: ${injured.length}` : `工程抢修完成：已恢复 ${injured.length} 辆载具装甲`, 'heal');
  }

  _triggerSmokeFor(u, auto = false) {
    if (!u || u.dead || !u.cfg?.hasSmoke || (u.smokeCooldown || 0) > 0) return false;
    if (auto && isInsideSmoke(u.x, u.z, this.smokeClouds)) return false;
    u.smokeCooldown = SMOKE_COOLDOWN;
    this.smokeClouds.push(createSmokeCloud(u.x, u.z, SMOKE_RADIUS, SMOKE_DURATION));
    this.vfx.spawnSmokeScreen(
      new THREE.Vector3(u.x, this.height(u.x, u.z), u.z),
      u.turretWorldYaw ?? u.yaw,
      SMOKE_RADIUS,
      SMOKE_DURATION,
    );
    const dist = Math.hypot(u.x - this.camTargetX, u.z - this.camTargetZ);
    this.sound.play('impact_ground_he', { volume: 0.44, rate: 1.65, distance: dist * 0.85 });
    u.statusText = '烟雾遮蔽';
    if (auto) {
      this._toast(
        isEnglish
          ? `MBT under fire · Auto smoke deployed (${SMOKE_DURATION}s)`
          : `主战坦克遇袭，自动释放烟雾弹掩护（${SMOKE_DURATION} 秒）`,
      );
    }
    return true;
  }

  _deploySmoke() {
    if (this.state !== 'playing') return;
    const candidates = this.directUnit && !this.directUnit.dead
      ? [this.directUnit]
      : this._getSelectedAllies();
    const mbts = candidates.filter((u) => !u.dead && u.cfg.hasSmoke);
    if (!mbts.length) {
      this._toast('请先选中主战坦克以释放烟雾弹');
      return;
    }
    const ready = mbts.filter((u) => (u.smokeCooldown || 0) <= 0);
    if (!ready.length) {
      const wait = Math.ceil(Math.min(...mbts.map((u) => u.smokeCooldown || 0)));
      this._toast(isEnglish ? `Smoke ready in ${wait}s` : `烟雾弹装填中，剩余 ${wait} 秒`);
      return;
    }
    for (const u of ready) this._triggerSmokeFor(u, false);
    this._toast(
      isEnglish
        ? `Smoke screen deployed (${ready.length}) · Enemy targeting blocked for ${SMOKE_DURATION}s`
        : `主战坦克已释放烟雾弹（${ready.length} 辆），${SMOKE_DURATION} 秒内敌方无法瞄准射击`,
    );
  }

  _callReinforcement() {
    const deadSlot = this.allies.find((u) => u.dead);
    if (!deadSlot) {
      this._toast('编队无战损，无需增援');
      return;
    }
    if (this.mode !== 'free' && this.reinforceCharges <= 0) {
      this._toast(this.mode === 'campaign' ? '本关增援已用完' : '击破当前敌军波次后将获得 1 次装甲增援额度');
      return;
    }
    if (this.mode !== 'free') this.reinforceCharges--;

    // Respawn on map entry road
    this._removeVehicle(deadSlot);
    this._removeUnitPlate(deadSlot.id);
    const [rx, rz, ryaw] = this.world.data.reinforceSpawn;
    const fresh = this._spawnAllyUnit(deadSlot.cfg.id, deadSlot.slot, rx, rz, ryaw);
    this.allies[deadSlot.slot] = fresh;
    this._buildPlatoonCards();
    this._syncSelectionVisuals();
    this._toast(isEnglish ? `Reinforcements · ${tr(fresh.cfg.name)} back in action` : `增援抵达：${fresh.cfg.name} 已重新加入编队！`, 'heal');
  }

  _toggleTacticalPause() {
    if (this.state !== 'playing' || this.directUnit) return;
    this.tacticalPaused = !this.tacticalPaused;
    this.el.tpBanner.classList.toggle('hidden', !this.tacticalPaused);
    this.el.btnTacPause.classList.toggle('active', this.tacticalPaused);
    this.el.btnTacPause.textContent = this.tacticalPaused ? tr('▶ 恢复') : tr('⏸ 暂停');
  }

  _toggleDirectControl() {
    if (this.state !== 'playing') return;
    if (this.directUnit) {
      // Return smoothly to Defilade RTS commander view centered on that unit
      this.camTargetX = this.directUnit.x;
      this.camTargetZ = this.directUnit.z;
      this.directUnit = null;
      this.el.directReticle.classList.add('hidden');
      this.el.cmdDirect.classList.remove('active');
      this.el.cmdDirectT.textContent = tr('接管驾驶');
      this._toast('已返回 Defilade 战术指挥视角');
      return;
    }
    const sel = this._getSelectedAllies();
    const target = sel[0] || this.allies.find((u) => !u.dead);
    if (!target) return;
    if (this.airstrikeArmed) this._cancelAirstrike();
    if (this.tacticalPaused) this._toggleTacticalPause();
    this._selectOnly(target);
    this.directUnit = target;
    if (target.cfg.launcher) target.gunPitch = 0.48;
    this.directUnit.order = null;
    this.el.directReticle.classList.toggle('hidden', Boolean(target.cfg.repairRange));
    this.el.cmdDirect.classList.add('active');
    this.el.cmdDirectT.textContent = tr('返回指挥');
    if (target.cfg.repairRange) return this._toast('停靠友车旁即可自动维修');
    this._toast(isEnglish ? `Driving ${tr(target.cfg.name)} · WASD to drive · Mouse to aim · Click or Space to fire` : `F5 直接接管：${target.cfg.name}（WASD 驾驶 · 鼠标转向炮塔 · 左键/空格开火）`);
  }

  _focusSelectedOrPlatoon() {
    const sel = this._getSelectedAllies();
    const pool = sel.length > 0 ? sel : this.allies.filter((u) => !u.dead);
    if (pool.length === 0) return;
    this.camTargetX = pool.reduce((s, u) => s + u.x, 0) / pool.length;
    this.camTargetZ = pool.reduce((s, u) => s + u.z, 0) / pool.length;
  }

  _spawnWave(waveNum) {
    this.wave = waveNum;
    const roster =
      waveNum === 1
        ? ['afv6x6', 'afv8x8', 'afv6x6', 'ifv']
        : waveNum === 2
          ? ['mbt', 'ifv', 'afv6x6', 'afv8x8', 'spm']
          : ['mbt', 'mbt', 'ifv', 'spm', 'afv6x6', 'afv8x8', ...(waveNum >= 4 ? ['spm'] : [])];

    const candidates = this.world.data.enemySpawns;

    const alliesCenter = {
      x: this.allies.reduce((s, u) => s + u.x, 0) / Math.max(1, this.allies.length),
      z: this.allies.reduce((s, u) => s + u.z, 0) / Math.max(1, this.allies.length),
    };

    roster.forEach((vid, idx) => {
      let chosen = candidates[idx % candidates.length];
      for (let k = 0; k < candidates.length; k++) {
        const c = candidates[(idx * 2 + k) % candidates.length];
        if (Math.hypot(c[0] - alliesCenter.x, c[1] - alliesCenter.z) > 75 && this.world.isClearSpawn(c[0], c[1])) {
          chosen = c;
          break;
        }
      }
      const yaw = Math.atan2(-(alliesCenter.x - chosen[0]), -(alliesCenter.z - chosen[1]));
      this._spawnEnemy(vid, chosen[0] + (Math.random() - 0.5) * 8, chosen[1] + (Math.random() - 0.5) * 8, yaw, false);
    });

    const mapLabel = this.selectedMapId === 'kharkiv'
      ? '自由广场东侧防线'
      : this.selectedMapId === 'kyiv'
        ? '伊尔平河谷西岸'
        : '剧院广场';
    this._toast(isEnglish ? `Wave ${waveNum} · ${roster.length} enemy vehicles approaching ${tr(mapLabel)}` : `第 ${waveNum} 波敌军装甲群已向${mapLabel}推进！（共 ${roster.length} 辆）`);
  }

  _spawnEnemy(vehicleId, x, z, yaw, passive = false) {
    const cfg = getVehicleConfig(vehicleId);
    const rig = this._cloneVehicleRig(vehicleId, 'enemy');
    seat(rig.root, this.height, x, z, yaw);
    this.scene.add(rig.root);

    const hpScale = this.mode === 'free' ? 0.72 : 0.7 + (this.wave - 1) * 0.1;
    const maxHp = Math.round(cfg.maxHp * hpScale);
    const unit = {
      id: `enemy_${Date.now()}_${Math.random()}`,
      team: 'enemy',
      cfg,
      rig,
      x,
      z,
      yaw,
      speed: 0,
      turretLocalYaw: 0,
      turretWorldYaw: yaw,
      gunPitch: cfg.indirectRange ? 0.55 : 0,
      recoil: 0,
      hp: maxHp,
      maxHp,
      ammoType: cfg.indirectRange ? 'HE' : 'AP',
      reloadTimer: 1.5 + Math.random() * 1.8,
      burstRemaining: 0,
      burstTimer: 0,
      wpIndex: Math.floor(Math.random() * this.world.waypoints.length),
      strafeDir: Math.random() < 0.5 ? 1 : -1,
      passive,
      dead: false,
      deadTimer: 0,
    };
    this._createUnitPlate(unit);
    this.enemies.push(unit);
  }

  _levelGun(unit, x, z, dt) {
    if (unit.cfg.indirectRange || !unit.rig.gunPivot) return;
    const dir = new THREE.Vector3(x-unit.x, this.height(x,z)-this.height(unit.x,unit.z)-0.6, z-unit.z);
    const he = unit.ammoType === 'HE';
    const speed = he ? unit.cfg.shellSpeedHE : unit.cfg.shellSpeedAP;
    dir.y += (he ? 3.5 : 0.9) * dir.lengthSq() / (speed*speed);
    dir.applyQuaternion(unit.rig.root.quaternion.clone().invert());
    const pitch = clamp(Math.atan2(dir.y, Math.hypot(dir.x,dir.z)), -0.24, 0.36);
    unit.gunPitch = THREE.MathUtils.damp(unit.gunPitch || 0, pitch, 9, dt);
  }

  _updateFlights(dt) {
    for (let i = this.flights.length - 1; i >= 0; i--) {
      const f = this.flights[i];
      const state = animateFirefly(f, dt, this.height);
      if (state === 'flying') {
        f.trailTimer -= dt;
        if (f.trailTimer <= 0) {
          this.vfx.spawnTrailPuff(f.mesh.position, false);
          f.trailTimer = 0.13;
        }
        continue;
      }
      // Mesh resources belong to the shared GLB template.
      this.scene.remove(f.mesh);
      this.flights.splice(i, 1);
      if (state === 'expire') continue;
      if (f.target) {
        this._damageUnit(f.target, f.damage, f.end, 'HE', f.shooter);
        this._applySplash(f, f.end);
      } else {
        this._explodeProjectile(f, f.end, 'ground');
      }
    }
  }

  _fireOneRound(shooter, targetPos, preferred = null) {
    seat(shooter.rig.root, this.height, shooter.x, shooter.z, shooter.yaw);
    if (shooter.rig.turretPivot) shooter.rig.turretPivot.rotation.y = shooter.turretLocalYaw;
    if (shooter.rig.gunPivot) shooter.rig.gunPivot.rotation.x = shooter.gunPitch || 0;
    const cfg = shooter.cfg;
    const ammoType = shooter.ammoType || 'AP';
    const muzzleWorld = new THREE.Vector3();
    const shot = cfg.burstCount - shooter.burstRemaining;
    const muzzle = shooter.rig.muzzles[cfg.launcher ? shot : 0];
    if (muzzle) {
      muzzle.getWorldPosition(muzzleWorld);
    } else {
      muzzleWorld.set(shooter.x, this.height(shooter.x,shooter.z) + 2.5, shooter.z);
    }

    const aim = targetPos.clone();
    if (cfg.swarm) {
      if (!shot || !shooter.swarmRoster) {
        shooter.swarmRoster = shooter.order?.type === 'breach'
          ? [] : swarmRoster(shooter, this.enemies, preferred);
        for (const foe of shooter.swarmRoster.slice(0, cfg.burstCount)) {
          this._spawnOrderPing(foe.x, foe.z, 0x50e4d4);
        }
        this.sound.play('autocannon_burst', { volume: 0.32, rate: 1.45 });
      }
      aim.y += this.height(aim.x, aim.z);
      const flight = launchFirefly(this.firefly, shooter, muzzleWorld, aim, shot);
      this.scene.add(flight.mesh);
      this.flights.push(flight);
      this.vfx.spawnTrailPuff(muzzleWorld, false);
      return;
    }
    if (cfg.rocketPod) {
      // Each salvo paints a small hexagon around the selected point.
      const angle = shooter.turretWorldYaw + shot * Math.PI / 3;
      aim.x += Math.cos(angle) * 4.5;
      aim.z += Math.sin(angle) * 4.5;
    } else if (cfg.indirectRange) {
      // Artillery dispersion circle (~3.2 m for allies, ~5.5 m for enemies)
      const disp = shooter.team === 'ally' ? 3.2 : 5.5;
      aim.x += (Math.random() - 0.5) * disp;
      aim.z += (Math.random() - 0.5) * disp;
    } else if (shooter.team === 'enemy') {
      aim.x += (Math.random() - 0.5) * 3.4;
      aim.z += (Math.random() - 0.5) * 3.4;
    } else {
      aim.x += (Math.random() - 0.5) * 1.1;
      aim.z += (Math.random() - 0.5) * 1.1;
    }

    aim.y += this.height(aim.x, aim.z);
    let vel;
    let gravity;
    let life = 2.8;
    const isMortarArc = Boolean(cfg.indirectRange);

    if (isMortarArc) {
      // True high-angle parabolic indirect mortar trajectory (clears Donetsk buildings!)
      const dx = aim.x - muzzleWorld.x;
      const dz = aim.z - muzzleWorld.z;
      const horizDist = Math.max(12, Math.hypot(dx, dz));
      gravity = -24.0;
      const flightTime = cfg.rocketPod
        ? clamp(0.85 + horizDist / 80, 1, 3.4)
        : clamp(1.35 + horizDist / 50, 1.35, 3.85);
      const vx = dx / flightTime;
      const vz = dz / flightTime;
      const vy = (aim.y - muzzleWorld.y - 0.5 * gravity * flightTime * flightTime) / flightTime;
      vel = new THREE.Vector3(vx, vy, vz);
      life = flightTime + 0.9;
      if (!cfg.rocketPod || shot === 0) this._spawnOrderPing(aim.x, aim.z, shooter.team === 'ally' ? 0xf59e0b : 0xef4444);
    } else {
      const speed = ammoType === 'HE' ? cfg.shellSpeedHE : cfg.shellSpeedAP;
      gravity = ammoType === 'HE' ? -7.0 : -1.8;
      const dir = aim.clone().sub(muzzleWorld);
      dir.y -= 0.5 * gravity * dir.lengthSq() / (speed*speed);
      dir.normalize();
      dir.y = clamp(dir.y, -0.42, 0.42);
      dir.normalize();
      vel = dir.multiplyScalar(speed);
    }

    const dmg = ammoType === 'HE' ? cfg.damageHE : cfg.damageAP;
    const isHeavy = cfg.id === 'mbt' || isMortarArc;
    const launchDir = vel.clone().normalize();

    // Multi-layer incandescent shell + glowing tracer halo
    const projGroup = new THREE.Group();
    const coreColor = isMortarArc ? 0xffe49c : ammoType === 'HE' ? 0xffbe55 : shooter.team === 'ally' ? 0xfffce0 : 0xff8080;
    const haloColor = isMortarArc ? 0xff7b00 : ammoType === 'HE' ? 0xff6a00 : shooter.team === 'ally' ? 0xfbbf24 : 0xef4444;

    const boltGeo = cfg.rocketPod
      ? new THREE.CylinderGeometry(0.09, 0.16, 2.5, 8).rotateX(Math.PI / 2)
      : new THREE.BoxGeometry(
          isMortarArc ? 0.28 : isHeavy ? 0.22 : 0.14,
          isMortarArc ? 0.28 : isHeavy ? 0.22 : 0.14,
          isMortarArc ? 1.8 : isHeavy ? 4.6 : 2.9,
        );
    const boltMat = new THREE.MeshBasicMaterial({ color: coreColor });
    projGroup.add(new THREE.Mesh(boltGeo, boltMat));

    // Additive incandescent glow halo attached to shell nose/tail
    const haloMat = new THREE.SpriteMaterial({
      map: this.vfx.glowTex,
      color: haloColor,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const halo = new THREE.Sprite(haloMat);
    const haloSize = isMortarArc ? 3.2 : isHeavy ? 2.4 : 1.35;
    halo.scale.set(haloSize, haloSize, 1);
    if (cfg.rocketPod) halo.position.z = -1.25;
    projGroup.add(halo);

    projGroup.position.copy(muzzleWorld);
    projGroup.lookAt(muzzleWorld.clone().add(launchDir));
    this.scene.add(projGroup);

    this.projectiles.push({
      mesh: projGroup,
      pos: muzzleWorld.clone(),
      vel,
      team: shooter.team,
      shooter,
      ammoType: isMortarArc ? 'HE' : ammoType,
      isMortarArc,
      isHeavy,
      trailTimer: 0,
      damage: shooter.team === 'ally' ? dmg : Math.round(dmg * 0.45),
      splashRadius: ammoType === 'HE' || isMortarArc ? cfg.splashRadius : 2.2,
      life,
      gravity,
    });

    shooter.recoil = cfg.recoilDist;
    this.vfx.spawnMuzzleFlash(muzzleWorld, launchDir, isHeavy, isMortarArc);
    const distToCam = Math.hypot(shooter.x - this.camTargetX, shooter.z - this.camTargetZ);
    if (isHeavy && distToCam < 110) {
      this.cameraShake = Math.max(this.cameraShake, 0.22);
    }
    this.sound.play(cfg.soundKey, { volume: shooter.team === 'ally' ? 0.95 : 0.78, rate: isMortarArc ? 0.84 : 1.0, distance: distToCam * 0.75 });
  }

  _damageDestructible(d, amount, impactPos, byRam = false, silent = false) {
    if (d.destroyed || d.collapsing) return;
    d.hp -= amount;
    const pos = impactPos || new THREE.Vector3(d.x, this.height(d.x, d.z) + 1.4, d.z);
    if (d.isBuilding) {
      this.world.applyBuildingHit(d, pos, amount);
      const dist = Math.hypot(d.x - this.camTargetX, d.z - this.camTargetZ);
      if (d.hp <= 0) {
        d.collapseSilent = silent;
        this.world.beginBuildingCollapse(d);
        this.vfx.spawnExplosion(pos, 1.55, 'building');
        this.vfx.spawnDebrisBurst(pos, Math.min(12, d.debrisCount), d.color, byRam ? 10 : 12, [0.28, 0.82]);
        this.sound.play(d.sound || 'building_hit_collapse', { volume: 1.0, distance: dist * 0.75 });
        this.cameraShake = Math.max(this.cameraShake, dist < 90 ? 0.48 : 0.15);
      } else {
        this.vfx.spawnDebrisBurst(pos, 7, d.color, 9, [0.22, 0.68]);
        this.sound.play(d.sound || 'building_hit_collapse', { volume: 0.62, distance: dist * 0.75 });
        this.cameraShake = Math.max(this.cameraShake, dist < 90 ? 0.18 : 0.08);
      }
      return;
    }
    if (d.hp <= 0) {
      d.destroyed = true;
      if (d.mesh) d.mesh.visible = false;
      this.destructCount++;
      this.vfx.spawnExplosion(pos, 1.2, 'building');
      this.vfx.spawnDebrisBurst(pos, d.debrisCount, d.color, byRam ? 12 : 16, [0.35, 1.05]);
      const dist = Math.hypot(d.x - this.camTargetX, d.z - this.camTargetZ);
      this.sound.play(d.sound || 'building_hit_collapse', { volume: 1.0, distance: dist * 0.75 });
      this.cameraShake = Math.max(this.cameraShake, dist < 90 ? 0.4 : 0.15);
      if (!silent && byRam) {
        this._toast(isEnglish ? `Destroyed the ${tr(d.name)}` : `已摧毁：${d.name}`);
      }
    } else if (impactPos) {
      this.vfx.spawnDebrisBurst(impactPos, 4, d.color, 7, [0.22, 0.55]);
    }
  }

  _onBuildingsCollapsed(list) {
    if (!list?.length) return;
    this.minimap.bakeStatic(this.world.data, this.world.obbs);
    for (const b of list) {
      this.destructCount++;
      if (!b.collapseSilent) {
        this._toast(isEnglish ? `Destroyed the ${tr(b.name)}` : `已摧毁：${b.name}`);
      }
    }
  }

  _damageUnit(target, rawDmg, hitPos, ammoType, shooter) {
    if (target.dead) return;

    // Defilade Frontal Armor Check! Facing your front armor toward the shooter grants high ricochet & armor reduction!
    let frontDot = 0;
    if (shooter) {
      const toShooter = new THREE.Vector3(shooter.x - target.x, 0, shooter.z - target.z).normalize();
      const targetFwd = new THREE.Vector3(-Math.sin(target.yaw), 0, -Math.cos(target.yaw));
      frontDot = toShooter.dot(targetFwd);
    }

    let finalDmg = rawDmg;
    let outcome = 'hit';

    if (ammoType === 'AP' && frontDot > 0.72 && target.cfg.armorFactor < 0.85 && Math.random() < 0.28) {
      finalDmg = Math.round(rawDmg * 0.14);
      outcome = 'ricochet';
    } else if (frontDot < -0.45) {
      finalDmg = Math.round(rawDmg * 1.38);
      outcome = 'crit';
    } else if (frontDot > 0.5) {
      finalDmg = Math.round(rawDmg * target.cfg.armorFactor);
    }

    target.hp = Math.max(0, target.hp - finalDmg);
    const dist = Math.hypot(target.x - this.camTargetX, target.z - this.camTargetZ);

    if (outcome === 'ricochet') {
      const normal = new THREE.Vector3(-Math.sin(target.yaw), 0.3, -Math.cos(target.yaw)).normalize();
      this.vfx.spawnRicochet(hitPos, normal);
      this.sound.play('ricochet_ping', { volume: 0.9, distance: dist * 0.7 });
    } else {
      this.vfx.spawnExplosion(hitPos, outcome === 'crit' ? 1.15 : 0.8, 'he');
      this.sound.play('impact_armor_penetration', { volume: 0.85, distance: dist * 0.7 });
    }

    if (shouldAutoDeploySmoke(target, shooter, this.smokeClouds)) {
      this._triggerSmokeFor(target, true);
    }

    if (target.hp <= 0) {
      target.dead = true;
      target.deadTimer = 18.0;
      target.selected = false;
      if (this.directUnit === target) this._toggleDirectControl();
      if (target.rig.service) {
        target.patient = null;
        target.rig.service.link.visible = false;
      }
      target.rig.ring.visible = false;
      target.rig.chevron.visible = false;
      this._removeUnitPlate(target.id);

      // Allies share their template materials. Darken only this wreck.
      const wreck = target.wreckMaterials = new Map();
      const darken = material => {
        if (!wreck.has(material)) {
          const burnt = target.team === 'ally' ? material.clone() : material;
          burnt.color?.multiplyScalar(0.32);
          wreck.set(material, burnt);
        }
        return wreck.get(material);
      };
      target.rig.root.traverse(o => {
        if (!o.isMesh || !o.material) return;
        o.material = Array.isArray(o.material) ? o.material.map(darken) : darken(o.material);
      });
      if (target.rig.turretPivot) target.rig.turretPivot.rotation.z = 0.2;

      const wp = new THREE.Vector3(target.x, this.height(target.x,target.z)+1.4, target.z);
      this.vfx.spawnExplosion(wp, 1.8, 'kill');
      this.vfx.spawnDebrisBurst(wp, 14, 0x26292e, 14, [0.3, 0.85]);
      this.vfx.addWreckSmoker(wp);
      this.cameraShake = Math.max(this.cameraShake, dist < 110 ? 0.5 : 0.18);

      if (target.team === 'enemy') {
        this.kills++;
        this._toast(isEnglish ? `Enemy ${tr(target.cfg.name)} destroyed` : `击毁敌方 ${target.cfg.name}！`, 'kill');
        if (Math.random() < 0.5) {
          this._spawnRepairPickup(target.x + (Math.random() - 0.5) * 4, target.z + (Math.random() - 0.5) * 4);
        }
      } else {
        this._toast(isEnglish ? `Lost our ${tr(target.cfg.name)}` : `警报：我方 ${target.cfg.name} 被击毁！`, 'kill');
        this._syncSelectionVisuals();
        if (this.mode !== 'campaign' && this.allies.every((a) => a.dead)) {
          const platoon = this.allies;
          setTimeout(() => {
            if (this.state === 'playing' && this.allies === platoon && platoon.every(a => a.dead)) this._openModal('gameover');
          }, 1100);
        }
      }
    }
  }

  _spawnRepairPickup(x, z) {
    const mesh = new THREE.Mesh(
      new THREE.OctahedronGeometry(1.2, 0),
      new THREE.MeshBasicMaterial({ color: 0x4ade80 }),
    );
    mesh.position.set(x, this.height(x,z)+1.5, z);
    this.scene.add(mesh);
    this.pickups.push({ x, z, mesh, life: 40 });
  }

  _toast(text, kind = '') {
    const div = document.createElement('div');
    div.className = `toast-msg ${kind}`;
    div.textContent = tr(text);
    this.el.toastLayer.appendChild(div);
    setTimeout(() => div.remove(), 2350);
  }

  _openModal(type) {
    this._modalType = type;
    this.state = 'modal';
    this.input.reset();
    this.el.modal.classList.remove('hidden');
    this._renderModal(type);
  }

  _renderModal(type) {
    const campaign = this.mode === 'campaign';
    const victory = type === 'victory';
    const next = missions[this.missionIndex + 1];
    this.el.modal.querySelector('.modal-card').classList.toggle('victory', victory);
    this.el.modalRestart.classList.toggle('hidden', type === 'gameover');
    this.el.modalGarage.classList.toggle('hidden', victory && !next);
    this.el.modalRestart.textContent = tr(campaign ? '重玩本关' : '重新部署');
    if (victory) {
      this.el.modalKicker.textContent = tr(missions[this.missionIndex].title);
      this.el.modalTitle.textContent = tr(next ? '本关胜利' : '战役胜利');
      this.el.modalPrimary.textContent = next
        ? `${tr('下一关')} · ${tr(next.title)}` : tr('返回简报大厅');
    } else if (type === 'paused') {
      this.el.modalKicker.textContent = 'COMMAND MENU';
      this.el.modalTitle.textContent = tr('战术指挥暂停');
      this.el.modalPrimary.textContent = tr('继续指挥');
    } else {
      this.el.modalKicker.textContent = 'PLATOON LOST';
      this.el.modalTitle.textContent = tr('我方编队全员战损');
      this.el.modalPrimary.textContent = tr(campaign ? '重玩本关' : '重新部署编队');
    }
    if (campaign) {
      const alive = this.allies.filter(a => !a.dead).length;
      this.el.modalStats.innerHTML = `
        <div class="modal-stat-box"><strong>${this.missionIndex + 1}/${missions.length}</strong><span>${tr('战役')}</span></div>
        <div class="modal-stat-box"><strong>${this.kills}/${missions[this.missionIndex].enemies.length}</strong><span>${tr('击毁敌军')}</span></div>
        <div class="modal-stat-box"><strong>${alive}/${this.allies.length}</strong><span>${tr('我方幸存')}</span></div>
      `;
      return;
    }
    this.el.modalStats.innerHTML = `
      <div class="modal-stat-box"><strong>${this.mode === 'wave' ? this.wave : tr('自由')}</strong><span>${tr('当前波次')}</span></div>
      <div class="modal-stat-box"><strong>${this.kills}</strong><span>${tr('击毁敌军')}</span></div>
      <div class="modal-stat-box"><strong>${this.destructCount}</strong><span>${tr('破拆掩体')}</span></div>
    `;
  }

  _resumeFromModal() {
    this.state = 'playing';
    this.el.modal.classList.add('hidden');
  }

  _returnToGarage() {
    this._clearEntities();
    this.world?.resetDestructibles();
    if (this.world) this.minimap.bakeStatic(this.world.data, this.world.obbs);
    this.sound.stopAmbience();
    this.state = 'garage';
    this.directUnit = null;
    this.tacticalPaused = false;
    this.smokeClouds = [];
    this.el.modal.classList.add('hidden');
    this.el.hud.classList.add('hidden');
    this.el.tpBanner.classList.add('hidden');
    this.el.directReticle.classList.add('hidden');
    this.el.garage.classList.remove('hidden');
    this._updateRoster();
  }

  _findBestEnemyFor(unit, maxRange = 148) {
    let best = null;
    let bestScore = 1e9;
    const range = unit.cfg.indirectRange || maxRange;
    const foes = unit.team === 'ally' ? this.enemies : this.allies;
    for (const f of foes) {
      if (f.dead) continue;
      if (unit.team === 'enemy' && isTargetConcealedBySmoke(unit, f, this.smokeClouds)) continue;
      const d = Math.hypot(f.x - unit.x, f.z - unit.z);
      if (d > range) continue;
      // Indirect fire can clear buildings without direct line of sight.
      if (!unit.cfg.indirectRange && !this.world.hasLineOfSight(unit.x, unit.z, f.x, f.z)) continue;
      if (d < bestScore) {
        bestScore = d;
        best = f;
      }
    }
    return best;
  }

  _steerAndMoveUnit(unit, goalX, goalZ, desiredFacing, dt, speedScale = 1.0, arriveDist = 3.2) {
    const cfg = unit.cfg;
    const dx = goalX - unit.x;
    const dz = goalZ - unit.z;
    const dist = Math.hypot(dx, dz);

    if (dist > arriveDist) {
      const targetYaw = Math.atan2(-dx, -dz);
      const diff = wrapAngle(targetYaw - unit.yaw);
      unit.yaw = wrapAngle(unit.yaw + clamp(diff, -cfg.turnRate * dt, cfg.turnRate * dt));
      const desiredSpd = Math.abs(diff) < 0.72 ? cfg.maxSpeed * speedScale : cfg.maxSpeed * 0.28;
      const travel = drive(unit, desiredSpd, dt, this.height);
      const nx = unit.x - Math.sin(unit.yaw) * travel;
      const nz = unit.z - Math.cos(unit.yaw) * travel;
      const res = this.world.resolveVehiclePosition(nx, nz, cfg.radius);
      unit.x = res.x;
      unit.z = res.z;
      return { arrived: false, hitWall: res.hitWall };
    }

    // Arrived at waypoint: smoothly align frontal armor to Defilade facing direction!
    if (desiredFacing !== null && desiredFacing !== undefined) {
      unit.speed *= Math.max(0, 1 - dt * 8);
      const fDiff = wrapAngle(desiredFacing - unit.yaw);
      if (Math.abs(fDiff) > 0.05) {
        unit.yaw = wrapAngle(unit.yaw + clamp(fDiff, -cfg.turnRate * dt, cfg.turnRate * dt));
        return { arrived: false, hitWall: false };
      }
    }
    return { arrived: true, hitWall: false };
  }

  /**
   * Follow a multi-waypoint A* obstacle-avoidance path cleanly around buildings & across bridges,
   * with smooth lookahead cornering and automatic stuck-recovery replanning.
   */
  _followPath(unit, goalX, goalZ, desiredFacing, dt, speedScale, state, dynamicGoal = false) {
    const pad = unit.cfg.radius + 0.7;
    state.repathTimer = (state.repathTimer || 0) - dt;
    state.stuckTimer = state.stuckTimer || 0;

    const goalShift =
      state.pathGoalX !== undefined ? Math.hypot(goalX - state.pathGoalX, goalZ - state.pathGoalZ) : 999;

    const needRepath =
      !state.path ||
      state.path.length === 0 ||
      state.stuckTimer > 0.45 ||
      (dynamicGoal && goalShift > 10 && state.repathTimer <= 0);

    if (needRepath) {
      state.path = this.world.findPath(unit.x, unit.z, goalX, goalZ, pad);
      state.pathIdx = 0;
      state.pathGoalX = goalX;
      state.pathGoalZ = goalZ;
      state.repathTimer = dynamicGoal ? 1.1 : 2.0;
      state.stuckTimer = 0;
    }

    const path = state.path;
    let idx = state.pathIdx || 0;
    if (idx >= path.length) idx = path.length - 1;

    // Smooth lookahead corner advancement so vehicles glide around building corners without stopping!
    while (idx < path.length - 1) {
      const curWp = path[idx];
      const nextWp = path[idx + 1];
      const distCur = Math.hypot(curWp.x - unit.x, curWp.z - unit.z);
      if (distCur < 6.2) {
        idx++;
        continue;
      }
      if (distCur < 12.0 && this.world.isSegmentClear(unit.x, unit.z, nextWp.x, nextWp.z, pad)) {
        idx++;
        continue;
      }
      break;
    }
    state.pathIdx = idx;

    const isFinal = idx === path.length - 1;
    const wp = path[idx];
    const prevX = unit.x;
    const prevZ = unit.z;
    const mv = this._steerAndMoveUnit(
      unit,
      wp.x,
      wp.z,
      isFinal ? desiredFacing : null,
      dt,
      speedScale,
      isFinal ? 3.2 : 5.5,
    );

    if (!mv.arrived) {
      const moved = Math.hypot(unit.x - prevX, unit.z - prevZ);
      if (mv.hitWall || (moved < unit.cfg.maxSpeed * 0.1 * dt && Math.abs(unit.speed) > 1.5)) {
        state.stuckTimer += dt;
      } else {
        state.stuckTimer = Math.max(0, state.stuckTimer - dt * 1.5);
      }
    } else if (!isFinal) {
      state.pathIdx = idx + 1;
      return { arrived: false, hitWall: false };
    }

    return mv;
  }

  _driveRepair(u, dt) {
    const order = u.order;
    if (order?.type === 'escort') {
      const t = order.target;
      if (t.dead) u.order = null;
      else if (!canReach(u, t, this.world)) {
        this._followPath(u, t.x, t.z, null, dt, 1, order, true);
        u.statusText = '前往抢修';
        return;
      }
    } else if (order) {
      const move = this._followPath(u, order.x, order.z, order.facing, dt, 0.95, order);
      if (move.arrived) u.order = null;
      u.statusText = '机动行军';
      return;
    }
    u.speed = 0;
    u.statusText = u.order ? '随队保障' : '维修待命';
  }

  _updateAllies(dt) {
    if (this.repairCooldown > 0) this.repairCooldown = Math.max(0, this.repairCooldown - dt);
    updateSmokeClouds(this.smokeClouds, dt);

    for (const u of this.allies) {
      if (u.smokeCooldown > 0) u.smokeCooldown = Math.max(0, u.smokeCooldown - dt);
      if (u.dead) continue;
      const cfg = u.cfg;

      // Special case: F5 Direct Control unit
      if (this.directUnit === u) {
        const { throttle, steer, aimDx } = this.input.getDirectDriveInput();
        const targetSpd = throttle >= 0 ? throttle * cfg.maxSpeed : throttle * cfg.reverseSpeed;
        const steerSign = u.speed < -0.5 ? -1 : 1;
        u.yaw = wrapAngle(u.yaw - steer * steerSign * cfg.turnRate * dt);
        const travel = drive(u, targetSpd, dt, this.height);
        const res = this.world.resolveVehiclePosition(
          u.x - Math.sin(u.yaw) * travel,
          u.z - Math.cos(u.yaw) * travel,
          cfg.radius,
        );
        u.x = res.x;
        u.z = res.z;
        u.turretLocalYaw = wrapAngle(u.turretLocalYaw - aimDx * 0.0045);
        u.turretWorldYaw = wrapAngle(u.yaw + u.turretLocalYaw);
        const aimX = u.x - Math.sin(u.turretWorldYaw)*90, aimZ = u.z - Math.cos(u.turretWorldYaw)*90;
        this._levelGun(u, aimX, aimZ, dt);
        const grade = Math.round(100*Math.tan(u.rig.root.rotation.x));
        u.statusText = `${Math.round(u.speed*3.6)} km/h · ${grade>0?'+':''}${grade}%`;

        if (u.reloadTimer > 0) u.reloadTimer = Math.max(0, u.reloadTimer - dt);
        if (u.burstRemaining > 0) {
          u.burstTimer -= dt;
          if (u.burstTimer <= 0) {
            const aimPt = new THREE.Vector3(aimX, 1.6, aimZ);
            this._fireOneRound(u, aimPt);
            u.burstRemaining--;
            u.burstTimer = cfg.burstGap;
          }
        } else if (!cfg.repairRange && this.input.directFiring && u.reloadTimer <= 0) {
          u.reloadTimer = cfg.reloadTime;
          u.burstRemaining = cfg.burstCount;
          u.burstTimer = 0;
        }
      } else if (cfg.repairRange) {
        this._driveRepair(u, dt);
      } else {
        // Autonomous Defilade Tactical AI per friendly unit
        let combatTarget = null;
        let breachTarget = null;

        if (u.order?.type === 'attack') {
          if (u.order.target && !u.order.target.dead) {
            combatTarget = u.order.target;
            const d = Math.hypot(combatTarget.x - u.x, combatTarget.z - u.z);
            const engageMax = cfg.indirectRange || 138;
            const hasLOS = cfg.indirectRange ? d < engageMax : (d < engageMax && this.world.hasLineOfSight(u.x, u.z, combatTarget.x, combatTarget.z));
            if (!hasLOS || d > (cfg.indirectRange ? engageMax - 20 : 115)) {
              this._followPath(u, combatTarget.x, combatTarget.z, null, dt, 0.9, u.order, true);
              u.statusText = cfg.indirectRange ? '机动占领阵地' : '绕障追击';
            } else {
              // Face frontal armor toward enemy!
              const faceYaw = Math.atan2(-(combatTarget.x - u.x), -(combatTarget.z - u.z));
              this._steerAndMoveUnit(u, u.x, u.z, faceYaw, dt, 0.5);
              u.statusText = cfg.swarm ? '蜂群分击' : cfg.rocketPod ? '火箭齐射' : cfg.indirectRange ? '120mm 曲射轰击' : '正面对射';
            }
          } else {
            u.order = null;
            u.statusText = cfg.indirectRange ? '曲射待命' : '待命设伏';
          }
        } else if (u.order?.type === 'breach') {
          if (u.order.target && !u.order.target.destroyed && !u.order.target.collapsing) {
            breachTarget = u.order.target;
            const d = Math.hypot(breachTarget.x - u.x, breachTarget.z - u.z);
            const hasLOS = d < 72 && this.world.hasLineOfSight(u.x, u.z, breachTarget.x, breachTarget.z, 2.1, breachTarget.isBuilding ? breachTarget : null);
            if (!hasLOS || d > 68) {
              this._followPath(u, breachTarget.x, breachTarget.z, null, dt, 0.92, u.order, false);
            } else {
              const faceYaw = Math.atan2(-(breachTarget.x - u.x), -(breachTarget.z - u.z));
              this._steerAndMoveUnit(u, u.x, u.z, faceYaw, dt, 0.5);
            }
            u.statusText = '破拆掩体';
          } else {
            u.order = null;
            u.statusText = '破拆完成';
          }
        } else if (u.order?.type === 'move' || u.order?.type === 'attackMove') {
          const autoEnemy = this._findBestEnemyFor(u, 140);
          if (u.order.type === 'attackMove' && autoEnemy) {
            combatTarget = autoEnemy;
            const faceYaw = Math.atan2(-(autoEnemy.x - u.x), -(autoEnemy.z - u.z));
            this._steerAndMoveUnit(u, u.x, u.z, faceYaw, dt, 0.5);
            u.statusText = '接敌交火';
          } else {
            const mv = this._followPath(u, u.order.x, u.order.z, u.order.facing, dt, 0.95, u.order, false);
            if (mv.arrived) {
              u.order = null;
              u.statusText = '阵地设伏';
            }
          }
        } else {
          u.speed *= Math.max(0, 1 - dt * 6);
        }

        // Independent turret auto-engagement (Defilade smart crew!)
        if (!combatTarget && !breachTarget) {
          combatTarget = this._findBestEnemyFor(u, 145);
          if (combatTarget && !u.order) u.statusText = '自动交火';
          else if (!u.order) u.statusText = '待命设伏';
        }

        const fireGoal = combatTarget
          ? new THREE.Vector3(combatTarget.x, 1.5, combatTarget.z)
          : breachTarget
            ? new THREE.Vector3(breachTarget.x, breachTarget.isBuilding ? Math.min(7.5, (breachTarget.h || 8) * 0.32) : 1.8, breachTarget.z)
            : null;

        if (fireGoal) {
          this._levelGun(u, fireGoal.x, fireGoal.z, dt);
          const desiredWorld = Math.atan2(-(fireGoal.x - u.x), -(fireGoal.z - u.z));
          const desiredLocal = wrapAngle(desiredWorld - u.yaw);
          const diff = wrapAngle(desiredLocal - u.turretLocalYaw);
          u.turretLocalYaw = wrapAngle(u.turretLocalYaw + clamp(diff, -cfg.turretRate * dt, cfg.turretRate * dt));
          u.turretWorldYaw = wrapAngle(u.yaw + u.turretLocalYaw);

          if (cfg.indirectRange) {
            const dist = Math.hypot(fireGoal.x - u.x, fireGoal.z - u.z);
            const targetElev = cfg.launcher ? 0.62 : clamp(1.16 - dist * 0.0014, 0.78, 1.18);
            u.gunPitch += (targetElev - u.gunPitch) * Math.min(1, dt * 3.8);
          }

          const podReady = !cfg.launcher || u.gunPitch > 0.46;
          if (podReady && u.reloadTimer <= 0 && u.burstRemaining <= 0 && Math.abs(diff) < 0.14) {
            const dist = Math.hypot(fireGoal.x - u.x, fireGoal.z - u.z);
            const maxR = cfg.indirectRange || 146;
            if (dist < maxR && (cfg.indirectRange || breachTarget || this.world.hasLineOfSight(u.x, u.z, fireGoal.x, fireGoal.z))) {
              u.reloadTimer = cfg.reloadTime;
              u.burstRemaining = cfg.burstCount;
              u.burstTimer = 0;
            }
          }
        } else {
          // Align turret gently forward when idle
          const diff = wrapAngle(-u.turretLocalYaw);
          u.turretLocalYaw = wrapAngle(u.turretLocalYaw + clamp(diff, -cfg.turretRate * 0.6 * dt, cfg.turretRate * 0.6 * dt));
          u.turretWorldYaw = wrapAngle(u.yaw + u.turretLocalYaw);
          if (cfg.indirectRange) {
            const restPitch = cfg.launcher ? 0 : 0.48;
            u.gunPitch += (restPitch - u.gunPitch) * Math.min(1, dt * 2.5);
          }
        }

        if (u.reloadTimer > 0) u.reloadTimer = Math.max(0, u.reloadTimer - dt);
        if (u.burstRemaining > 0) {
          u.burstTimer -= dt;
          if (u.burstTimer <= 0 && fireGoal) {
            this._fireOneRound(u, fireGoal, combatTarget);
            u.burstRemaining--;
            u.burstTimer = cfg.burstGap;
          } else if (!fireGoal) {
            u.burstRemaining = 0;
          }
        }
      }

      // Ram destructibles cleanly when moving
      for (const d of this.world.destructibles) {
        if (d.destroyed) continue;
        const dist = Math.hypot(u.x - d.x, u.z - d.z);
        if (dist < cfg.radius + d.radius * 0.72) {
          if (Math.abs(u.speed) > 3.5 && cfg.mass >= d.ramMass * 0.7) {
            this._damageDestructible(d, 999, new THREE.Vector3(d.x, this.height(d.x,d.z)+1.4, d.z), true);
            u.speed *= 0.78;
          } else {
            const push = cfg.radius + d.radius * 0.72 - dist;
            const ang = Math.atan2(u.z - d.z, u.x - d.x);
            u.x += Math.cos(ang) * push;
            u.z += Math.sin(ang) * push;
          }
        }
      }

      // Collect repair pickups
      for (let i = this.pickups.length - 1; i >= 0; i--) {
        const k = this.pickups[i];
        if (Math.hypot(k.x - u.x, k.z - u.z) < cfg.radius + 3.5) {
          const heal = Math.round(u.maxHp * 0.4);
          u.hp = Math.min(u.maxHp, u.hp + heal);
          this._toast(isEnglish ? `${tr(u.cfg.name)} collected a repair kit · +${heal} HP` : `${u.cfg.name} 拾取维修箱 +${heal} HP`, 'heal');
          this.scene.remove(k.mesh);
          k.mesh.geometry.dispose();
          k.mesh.material.dispose();
          this.pickups.splice(i, 1);
        }
      }

      u.recoil = Math.max(0, u.recoil - dt * 1.6);
      seat(u.rig.root, this.height, u.x, u.z, u.yaw);
      if (u.rig.turretPivot) u.rig.turretPivot.rotation.y = u.turretLocalYaw;
      if (u.rig.gunPivot) {
        u.rig.gunPivot.position.z = u.rig.gunBaseZ + u.recoil;
        u.rig.gunPivot.rotation.x = u.gunPitch || 0;
        this._poseLauncher(u.rig);
      }
    }

    // Soft separation between all living vehicles
    const allUnits = [...this.allies, ...this.enemies].filter((u) => !u.dead);
    for (let i = 0; i < allUnits.length; i++) {
      for (let j = i + 1; j < allUnits.length; j++) {
        const a = allUnits[i];
        const b = allUnits[j];
        const dx = a.x - b.x;
        const dz = a.z - b.z;
        const minD = a.cfg.radius + b.cfg.radius + 0.6;
        const dist = Math.hypot(dx, dz);
        if (dist > 0.01 && dist < minD) {
          const push = (minD - dist) * 0.45;
          const ra = this.world.resolveVehiclePosition(a.x + (dx / dist) * push, a.z + (dz / dist) * push, a.cfg.radius);
          const rb = this.world.resolveVehiclePosition(b.x - (dx / dist) * push, b.z - (dz / dist) * push, b.cfg.radius);
          a.x = ra.x;
          a.z = ra.z;
          b.x = rb.x;
          b.z = rb.z;
          seat(a.rig.root, this.height, a.x, a.z, a.yaw);
          seat(b.rig.root, this.height, b.x, b.z, b.yaw);
        }
      }
    }
    servicePlatoon(this.allies, this.world, dt);
    for (const u of this.allies) {
      if (u.rig.service && !u.dead) updateCrane(u, dt);
    }
  }

  _updateEnemies(dt) {
    let aliveEnemies = 0;
    const aliveAllies = this.allies.filter((a) => !a.dead);

    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      if (e.dead) {
        e.deadTimer -= dt;
        if (e.deadTimer <= 0) {
          this._removeVehicle(e);
          this.enemies.splice(i, 1);
        }
        continue;
      }
      aliveEnemies++;

      // Pick nearest living ally NOT concealed by smoke
      let targetAlly = null;
      let bestDist = 1e9;
      for (const a of aliveAllies) {
        if (isTargetConcealedBySmoke(e, a, this.smokeClouds)) continue;
        const d = Math.hypot(a.x - e.x, a.z - e.z);
        if (d < bestDist) {
          bestDist = d;
          targetAlly = a;
        }
      }

        if (targetAlly) {
        const engageMax = e.cfg.indirectRange || 145;
        const hasLOS = e.cfg.indirectRange ? bestDist < engageMax : (bestDist < engageMax && this.world.hasLineOfSight(e.x, e.z, targetAlly.x, targetAlly.z));
        if (!e.passive) {
          if (!hasLOS || bestDist > (e.cfg.indirectRange ? 185 : 85)) {
            this._followPath(e, targetAlly.x, targetAlly.z, null, dt, hasLOS ? 0.52 : 0.60, e, true);
          } else {
            // Stop & face frontal armor toward player unit!
            const faceYaw = Math.atan2(-(targetAlly.x - e.x), -(targetAlly.z - e.z));
            this._steerAndMoveUnit(e, e.x, e.z, faceYaw, dt, 0.35);
          }
        }

        const desiredWorld = Math.atan2(-(targetAlly.x - e.x), -(targetAlly.z - e.z));
        const desiredLocal = wrapAngle(desiredWorld - e.yaw);
        const diff = wrapAngle(desiredLocal - e.turretLocalYaw);
        e.turretLocalYaw = wrapAngle(e.turretLocalYaw + clamp(diff, -e.cfg.turretRate * 0.65 * dt, e.cfg.turretRate * 0.65 * dt));
        e.turretWorldYaw = wrapAngle(e.yaw + e.turretLocalYaw);

        this._levelGun(e, targetAlly.x, targetAlly.z, dt);
        if (e.cfg.indirectRange) {
          e.gunPitch = (e.gunPitch || 0.55) + (1.02 - (e.gunPitch || 0.55)) * Math.min(1, dt * 3.0);
        }

        if (!e.passive) {
          e.reloadTimer -= dt;
          if (hasLOS && bestDist < engageMax && Math.abs(diff) < 0.16 && e.reloadTimer <= 0) {
            this._fireOneRound(e, new THREE.Vector3(targetAlly.x, 1.5, targetAlly.z));
            e.reloadTimer = e.cfg.reloadTime * (1.28 + Math.random() * 0.5);
            if (shouldAutoDeploySmoke(targetAlly, e, this.smokeClouds)) {
              this._triggerSmokeFor(targetAlly, true);
            }
          }
        }
      }

      e.recoil = Math.max(0, e.recoil - dt * 1.4);
      seat(e.rig.root, this.height, e.x, e.z, e.yaw);
      if (e.rig.turretPivot) e.rig.turretPivot.rotation.y = e.turretLocalYaw;
      if (e.rig.gunPivot) {
        e.rig.gunPivot.position.z = e.rig.gunBaseZ + e.recoil;
        e.rig.gunPivot.rotation.x = e.gunPitch || 0;
      }
    }

    // Wave progression & reinforcement unlock
    if (this.mode === 'wave' && aliveEnemies === 0 && aliveAllies.length > 0) {
      if (this.waveClearTimer <= 0) {
        this.waveClearTimer = 3.5;
        this.reinforceCharges++;
        for (const a of aliveAllies) {
          a.hp = Math.min(a.maxHp, a.hp + Math.round(a.maxHp * 0.25));
        }
        this._toast(isEnglish ? `Wave ${this.wave} cleared · 25% repairs and one reinforcement` : `第 ${this.wave} 波敌军全歼！编队获 25% 抢修与 1 次增援额度`, 'heal');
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
      pr.pos.addScaledVector(pr.vel, dt);
      pr.pos.y += 0.5 * pr.gravity * dt * dt;
      pr.vel.y += pr.gravity * dt;
      pr.mesh.position.copy(pr.pos);
      pr.mesh.lookAt(pr.pos.clone().add(pr.vel));

      // Emit parabolic mortar smoke arc puffs & supersonic heavy cannon wake
      if (pr.isMortarArc || pr.isHeavy) {
        pr.trailTimer -= dt;
        if (pr.trailTimer <= 0) {
          pr.trailTimer = pr.isMortarArc ? 0.045 : 0.028;
          this.vfx.spawnTrailPuff(pr.pos, pr.isMortarArc);
        }
      }

      let hit = false;
      const steps = Math.max(3, Math.ceil(prevPos.distanceTo(pr.pos)));
      for (let s = 1; s <= steps; s++) {
        const sp = prevPos.clone().lerp(pr.pos, s / steps);

        const floor = this.height(sp.x,sp.z);
        if (sp.y <= floor + 0.16) {
          this._explodeProjectile(pr, new THREE.Vector3(sp.x, floor + 0.2, sp.z), 'ground');
          hit = true;
          break;
        }

        for (const d of this.world.destructibles) {
          if (d.destroyed) continue;
          if (sp.y < this.height(d.x,d.z) + 5.8 && Math.hypot(sp.x - d.x, sp.z - d.z) < d.radius + 0.6) {
            this._damageDestructible(d, pr.ammoType === 'HE' ? pr.damage * 1.45 : pr.damage * 0.7, sp, false);
            this._explodeProjectile(pr, sp, 'building');
            hit = true;
            break;
          }
        }
        if (hit) break;

        // Mortar arcs cleanly clear residential rooftops on ascent!
        if (!pr.isMortarArc || pr.vel.y < -4) {
          const building = this.world.hitsBuilding(sp.x, sp.y, sp.z, 0.15);
          if (building) {
            const dmg = pr.ammoType === 'HE' ? pr.damage * 1.35 : pr.damage * 0.34;
            this._damageDestructible(building, dmg, sp, false);
            this._explodeProjectile(pr, sp, 'building');
            hit = true;
            break;
          }
        }

        const targets = pr.team === 'ally' ? this.enemies : this.allies;
        for (const t of targets) {
          if (t.dead) continue;
          if (sp.y < this.height(t.x,t.z) + 3.6 && Math.hypot(sp.x - t.x, sp.z - t.z) < t.cfg.radius + 0.65) {
            this._damageUnit(t, pr.damage, sp, pr.ammoType, pr.shooter);
            this._applySplash(pr, sp);
            hit = true;
            break;
          }
        }
        if (hit) break;
      }

      if (hit) this._removeProjectile(i);
    }
  }

  _applySplash(pr, pos) {
    if (pr.ammoType !== 'HE') return;
    for (const d of this.world.destructibles) {
      if (d.destroyed) continue;
      const dist = Math.hypot(d.x - pos.x, d.z - pos.z);
      if (dist < pr.splashRadius + d.radius) {
        this._damageDestructible(d, pr.damage * (1 - dist / (pr.splashRadius + d.radius + 2)), pos, false);
      }
    }
    for (const b of this.world.obbs) {
      if (b.destroyed || b.collapsing) continue;
      const dist = Math.hypot(b.x - pos.x, b.z - pos.z);
      if (dist < pr.splashRadius + Math.min(8, b.radius * 0.35)) {
        this._damageDestructible(b, pr.damage * 0.72 * (1 - dist / (pr.splashRadius + 8)), pos, false, true);
      }
    }
    const targets = pr.team === 'ally' ? this.enemies : this.allies;
    for (const t of targets) {
      if (t.dead) continue;
      const dist = Math.hypot(t.x - pos.x, t.z - pos.z);
      if (dist > t.cfg.radius + 0.7 && dist < pr.splashRadius) {
        this._damageUnit(t, Math.round(pr.damage * 0.45 * (1 - dist / pr.splashRadius)), pos, 'HE', pr.shooter);
      }
    }
  }

  _explodeProjectile(pr, pos, surface) {
    const scale = pr.isMortarArc ? 1.85 : pr.ammoType === 'HE' ? 1.35 : 0.82;
    const style = pr.isMortarArc ? 'mortar' : surface;
    this.vfx.spawnExplosion(pos, scale, style);
    if (surface === 'building' || pr.isMortarArc) {
      this.vfx.spawnDebrisBurst(pos, pr.isMortarArc ? 14 : pr.ammoType === 'HE' ? 9 : 4, pr.isMortarArc ? 0x6b5c49 : 0xc4b8a6, pr.isMortarArc ? 15 : 10, [0.24, 0.68]);
    }
    const dist = Math.hypot(pos.x - this.camTargetX, pos.z - this.camTargetZ);
    if (pr.isMortarArc && dist < 140) {
      this.cameraShake = Math.max(this.cameraShake, 0.62);
    } else if (pr.ammoType === 'HE' && dist < 100) {
      this.cameraShake = Math.max(this.cameraShake, 0.34);
    }
    this.sound.play(surface === 'building' ? 'building_hit_collapse' : 'impact_ground_he', {
      volume: pr.isMortarArc ? 1.15 : pr.ammoType === 'HE' ? 0.92 : 0.65,
      rate: pr.isMortarArc ? 0.82 : 1.0,
      distance: dist * 0.72,
    });
    this._applySplash(pr, pos);
  }

  _removeProjectile(idx) {
    const pr = this.projectiles[idx];
    this.scene.remove(pr.mesh);
    pr.mesh.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) o.material.dispose();
    });
    this.projectiles.splice(idx, 1);
  }

  _updateCamera(dt) {
    if (this.state === 'garage') {
      this.garageOrbit += dt * 0.16;

      const isKharkiv = this.selectedMapId === 'kharkiv';
      const isKyiv = this.selectedMapId === 'kyiv';
      const cx = isKharkiv ? -108 : isKyiv ? 168 : -30;
      const cz = isKharkiv ? 0 : isKyiv ? 24 : -21;
      const r = isKharkiv ? 118 : isKyiv ? 62 : 83;
      this.camera.fov = 44;
      this.camera.updateProjectionMatrix();
      this.camera.position.set(cx + Math.cos(this.garageOrbit) * r, this.height(cx,cz) + (isKharkiv ? 68 : isKyiv ? 42 : 46), cz + Math.sin(this.garageOrbit) * r);
      this.camera.lookAt(cx + (isKharkiv ? -22 : isKyiv ? -24 : 0), this.height(cx,cz)+1.5, cz);
      this.sun.target.position.set(cx, 0, cz);
      this.sun.position.set(cx + 95, 165, cz + 80);
      return;
    }

    this.cameraShake = Math.max(0, this.cameraShake - dt * 1.9);
    const sx = (Math.random() - 0.5) * this.cameraShake * 0.9;
    const sy = (Math.random() - 0.5) * this.cameraShake * 0.6;

    // F5 Direct Control 3rd-person camera
    if (this.directUnit && !this.directUnit.dead) {
      const u = this.directUnit;
      const yaw = u.turretWorldYaw;
      this.camera.fov = 56;
      this.camera.updateProjectionMatrix();
      const camX = u.x + Math.sin(yaw) * 14.2;
      const camZ = u.z + Math.cos(yaw) * 14.2;
      // Look over the raised rocket pod rather than through its back plate.
      const chaseHeight = u.cfg.swarm ? 11 : u.cfg.rocketPod ? 9.4 : 5.4;
      this.camera.position.set(camX + sx, this.height(camX,camZ) + chaseHeight + sy, camZ);
      this.camera.lookAt(u.x - Math.sin(yaw) * 20, this.height(u.x-Math.sin(yaw)*20,u.z-Math.cos(yaw)*20)+2.2, u.z - Math.cos(yaw) * 20);
      this.camTargetX = u.x;
      this.camTargetZ = u.z;
      this.sun.target.position.set(u.x, 0, u.z);
      this.sun.position.set(u.x + 95, 165, u.z + 80);
      return;
    }

    // Defilade Oblique Top-Down RTS Camera (works even during Tactical Pause!)
    const { x: panX, z: panZ, rot } = this.input.getCameraPanKeys();
    if (rot !== 0) {
      this.camYaw = wrapAngle(this.camYaw + rot * 1.55 * dt);
    }
    if (panX !== 0 || panZ !== 0) {
      const len = Math.hypot(panX, panZ);
      const nx = panX / len;
      const nz = panZ / len;
      const panSpeed = (28 + this.camZoom * 0.72) * dt;
      const cos = Math.cos(this.camYaw);
      const sin = Math.sin(this.camYaw);
      const b = this.world?.bounds || { minX: -230, maxX: 370, minZ: -260, maxZ: 320 };
      this.camTargetX = clamp(this.camTargetX + (nx * cos + nz * sin) * panSpeed, b.minX + 10, b.maxX - 10);
      this.camTargetZ = clamp(this.camTargetZ + (-nx * sin + nz * cos) * panSpeed, b.minZ + 10, b.maxZ - 10);
    }

    // Dynamic pitch: steeper when zoomed out (macro view), lower oblique when zoomed in close!
    const zoomT = (this.camZoom - 24) / (235 - 24);
    const basePitch = 0.62 + zoomT * 0.50; // ~35 deg close -> ~64 deg macro
    const pitch = clamp(basePitch + this.camPitchOffset, 0.36, 1.32);

    const horiz = Math.cos(pitch) * this.camZoom;
    const height = Math.sin(pitch) * this.camZoom;
    const camX = this.camTargetX + Math.sin(this.camYaw) * horiz;
    const camZ = this.camTargetZ + Math.cos(this.camYaw) * horiz;

    this.camera.fov = 46;
    this.camera.updateProjectionMatrix();
    const eyeY = this.height(this.camTargetX,this.camTargetZ) + Math.max(8, height + sy);
    this.camera.position.set(camX + sx, Math.max(eyeY, this.height(camX,camZ)+3), camZ);
    this.camera.lookAt(this.camTargetX, this.height(this.camTargetX,this.camTargetZ)+1.0, this.camTargetZ);

    this.sun.target.position.set(this.camTargetX, 0, this.camTargetZ);
    this.sun.position.set(this.camTargetX + 100, 190, this.camTargetZ + 85);
  }

  _updateTacticalVisuals(dt) {
    // 1. Update pulsing ground order pings
    for (let i = this.orderPings.length - 1; i >= 0; i--) {
      const p = this.orderPings[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.overlayGroup.remove(p.mesh);
        p.mesh.geometry.dispose();
        p.mesh.material.dispose();
        this.orderPings.splice(i, 1);
        continue;
      }
      const t = 1 - p.life / p.maxLife;
      p.mesh.scale.setScalar(1 + t * 2.4);
      p.mesh.material.opacity = 0.9 * (1 - t);
    }

    // 2. Rebuild live order path lines for selected units
    this._clearOrderLines();
    const sel = this._getSelectedAllies();
    if (sel.length > 0 && !this.directUnit) {
      this.rangeRing.visible = true;
      this.rangeRing.position.set(sel[0].x, 0.22, sel[0].z);
      const isIndirectSel = Boolean(sel[0].cfg.indirectRange);
      const repairRadius = sel[0].cfg.repairRange;
      const scaleFactor = (repairRadius || sel[0].cfg.indirectRange || 140) / 140;
      this.rangeRing.material.opacity = repairRadius ? 0.85 : 0.22;
      this.rangeRing.scale.set(scaleFactor,1,scaleFactor);
      const vertices = this.rangeRing.geometry.attributes.position;
      for (let i=0; i<vertices.count; i++) {
        vertices.setY(i, this.height(sel[0].x + vertices.getX(i)*scaleFactor, sel[0].z + vertices.getZ(i)*scaleFactor));
      }
      vertices.needsUpdate = true;
      this.rangeRing.material.color.setHex(repairRadius ? 0x34ffcd : isIndirectSel ? 0xf59e0b : 0x4ade80);
    } else {
      this.rangeRing.visible = false;
    }

    for (const u of sel) {
      if (!u.order) continue;
      let color = 0x4ade80;
      const pts = [new THREE.Vector3(u.x, 0.48, u.z)];

      if (u.order.type === 'escort' && !u.order.target.dead) {
        if (u.patient === u.order.target) continue;
        color = 0x41efba;
        pts.push(new THREE.Vector3(u.order.target.x, 0.48, u.order.target.z));
      } else if (u.order.type === 'attack' && u.order.target && !u.order.target.dead) {
        color = 0xef4444;
        if (u.order.path && u.order.path.length > 0) {
          for (let k = u.order.pathIdx || 0; k < u.order.path.length; k++) {
            pts.push(new THREE.Vector3(u.order.path[k].x, 0.48, u.order.path[k].z));
          }
        }
        pts.push(new THREE.Vector3(u.order.target.x, 0.48, u.order.target.z));
      } else if (u.order.type === 'breach' && u.order.target && !u.order.target.destroyed && !u.order.target.collapsing) {
        color = 0xf59e0b;
        if (u.order.path && u.order.path.length > 0) {
          for (let k = u.order.pathIdx || 0; k < u.order.path.length; k++) {
            pts.push(new THREE.Vector3(u.order.path[k].x, 0.48, u.order.path[k].z));
          }
        } else {
          pts.push(new THREE.Vector3(u.order.target.x, 0.48, u.order.target.z));
        }
      } else if (u.order.x !== undefined) {
        color = u.order.type === 'attackMove' ? 0xf59e0b : 0x4ade80;
        if (u.order.path && u.order.path.length > 0) {
          for (let k = u.order.pathIdx || 0; k < u.order.path.length; k++) {
            pts.push(new THREE.Vector3(u.order.path[k].x, 0.48, u.order.path[k].z));
          }
        } else {
          pts.push(new THREE.Vector3(u.order.x, 0.48, u.order.z));
        }
      } else continue;

      if (pts.length < 2) continue;
      const samples = [];
      for (let i=1; i<pts.length; i++) {
        const steps = Math.max(1, Math.ceil(pts[i].distanceTo(pts[i-1])/3));
        for (let j=i===1 ? 0 : 1; j<=steps; j++) {
          const v = pts[i-1].clone().lerp(pts[i],j/steps);
          v.y += this.height(v.x,v.z);
          samples.push(v);
        }
      }
      const lineGeo = new THREE.BufferGeometry().setFromPoints(samples);
      const lineMat = new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.85 });
      this.orderLinesGroup.add(new THREE.Line(lineGeo, lineMat));

      // Subtle turn-node / destination beacon ring on the ground for visual clarity
      const endPt = pts[pts.length - 1];
      const dotGeo = new THREE.RingGeometry(0.9, 1.5, 16).rotateX(-Math.PI / 2);
      const dotMat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.78, side: THREE.DoubleSide });
      const dot = new THREE.Mesh(dotGeo, dotMat);
      seat(dot, this.height, endPt.x, endPt.z, 0, 0.34);
      this.orderLinesGroup.add(dot);
    }

    // 3. Spin repair pickups
    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const k = this.pickups[i];
      if (!this.tacticalPaused) k.life -= dt;
      k.mesh.rotation.y += dt * 2.2;
      k.mesh.position.y = this.height(k.x,k.z) + 1.45 + Math.sin(performance.now() * 0.004) * 0.3;
      if (k.life <= 0) {
        this.scene.remove(k.mesh);
        k.mesh.geometry.dispose();
        k.mesh.material.dispose();
        this.pickups.splice(i, 1);
      }
    }

    // 4. Project floating 3D unit plates
    for (const u of [...this.allies, ...this.enemies]) {
      const plate = this.unitPlates.get(u.id);
      if (!plate) continue;
      const eye = this.camera.position;
      const hidden = this.directUnit && u.team === 'enemy' &&
        !this.world.hasLineOfSight(eye.x, eye.z, u.x, u.z, eye.y - this.height(eye.x,eye.z));
      if (u.dead || this.directUnit === u || hidden) {
        plate.el.style.display = 'none';
        continue;
      }
      const sp = this._projectToScreen(u.x, 4.4, u.z);
      if (!sp || sp.x < -60 || sp.x > window.innerWidth + 60 || sp.y < -40 || sp.y > window.innerHeight + 40) {
        plate.el.style.display = 'none';
        continue;
      }
      plate.el.style.display = 'flex';
      plate.el.classList.toggle('servicing', u.team === 'ally' && this.allies.some(a => !a.dead && a.patient === u));
      plate.el.style.transform = `translate3d(${sp.x.toFixed(1)}px, ${sp.y.toFixed(1)}px, 0) translate(-50%, -100%)`;
      plate.fill.style.width = `${Math.round((u.hp / u.maxHp) * 100)}%`;
    }
  }

  _updateHudFrame() {
    const aliveAllies = this.allies.filter((u) => !u.dead).length;
    const aliveEnemies = this.enemies.filter((e) => !e.dead).length;
    if (this.mode === 'wave') this.el.hudWave.textContent = String(this.wave);
    this.el.hudAllies.textContent = String(aliveAllies);
    this.el.hudEnemies.textContent = String(aliveEnemies);
    this.el.hudKills.textContent = String(this.kills);
    this.el.hudDestruct.textContent = String(this.destructCount);

    // Update each platoon card
    this.allies.forEach((u, idx) => {
      const card = this.el.platoonCards.children[idx];
      if (!card) return;
      const hpPct = Math.round((u.hp / u.maxHp) * 100);
      const hpBar = card.querySelector('[data-hp]');
      const stEl = card.querySelector('[data-st]');
      const hptEl = card.querySelector('[data-hpt]');
      const ammoEl = card.querySelector('[data-ammo]');
      if (hpBar) {
        hpBar.style.width = `${hpPct}%`;
        hpBar.className = `uc-hp-fill${hpPct <= 28 ? ' danger' : hpPct <= 55 ? ' warn' : ''}`;
      }
      if (stEl) stEl.textContent = tr(u.dead ? '已战损' : u.statusText);
      if (stEl && u.cfg.swarm && !u.dead) {
        const flying = this.flights.filter(f => f.shooter === u);
        if (flying.length) {
          const targets = new Set(flying.map(f => f.target).filter(Boolean)).size;
          stEl.textContent = isEnglish
            ? `${flying.length} UAV · ${targets} tgt`
            : `${flying.length} 架 · ${targets} 目标`;
        } else if (u.reloadTimer > 0 && u !== this.directUnit) {
          stEl.textContent = (isEnglish ? 'Reload ' : '装填 ') + Math.ceil(u.reloadTimer) + 's';
        }
      }
      if (stEl && u.patient && !u.dead && !u.patient.dead) {
        stEl.textContent = u.patient === u ? tr('自修中') : tr('抢修中') + ' · ' + (u.patient.slot + 1);
      }
      if (hptEl) hptEl.textContent = String(Math.ceil(u.hp));
      if (ammoEl) ammoEl.textContent = u.ammoType;
    });

    // Repair, airstrike & reinforce buttons
    if (this.repairCooldown > 0) {
      this.el.cmdRepair.disabled = true;
      this.el.cmdRepairT.textContent = `${Math.ceil(this.repairCooldown)}s`;
    } else {
      this.el.cmdRepair.disabled = false;
      this.el.cmdRepairT.textContent = tr('应急抢修');
    }

    if (this.el.cmdSmoke && this.el.cmdSmokeT) {
      const smokeCandidates = this.directUnit && !this.directUnit.dead
        ? [this.directUnit]
        : this._getSelectedAllies();
      const mbts = smokeCandidates.filter((u) => !u.dead && u.cfg.hasSmoke);
      const readyMbts = mbts.filter((u) => (u.smokeCooldown || 0) <= 0);
      if (!mbts.length) {
        this.el.cmdSmoke.disabled = true;
        this.el.cmdSmokeT.textContent = tr('烟雾弹');
      } else if (!readyMbts.length) {
        const wait = Math.ceil(Math.min(...mbts.map((u) => u.smokeCooldown || 0)));
        this.el.cmdSmoke.disabled = true;
        this.el.cmdSmokeT.textContent = `${wait}s`;
      } else {
        this.el.cmdSmoke.disabled = false;
        this.el.cmdSmokeT.textContent = tr('烟雾弹');
      }
      this.el.cmdSmoke.classList.toggle(
        'active',
        mbts.some((u) => isInsideSmoke(u.x, u.z, this.smokeClouds)),
      );
    }

    if (this.airstrike && !this.airstrike.canCall()) {
      this.el.cmdAirstrike.disabled = true;
      this.el.cmdAirstrikeT.textContent = `${Math.ceil(this.airstrike.cooldown)}s`;
    } else {
      this.el.cmdAirstrike.disabled = false;
      this.el.cmdAirstrikeT.textContent = this.airstrikeArmed ? tr('选定航线') : tr('轰炸空袭');
    }

    const hasDead = this.allies.some((u) => u.dead);
    this.el.btnReinforce.disabled = !hasDead || (this.mode !== 'free' && this.reinforceCharges <= 0);
    this.el.btnReinforce.textContent = this.mode !== 'free'
      ? `${tr('呼叫增援')} (${this.reinforceCharges})` : tr('重新补员');

    this.minimap.render({
      allies: this.allies,
      enemies: this.enemies,
      pickups: this.pickups,
      destructibles: this.world.destructibles,
      airstrikes: this.airstrike ? this.airstrike.getRadarInfo() : [],
      camTargetX: this.camTargetX,
      camTargetZ: this.camTargetZ,
      camZoom: this.camZoom,
      camYaw: this.camYaw,
    });
  }

  _loop(now) {
    requestAnimationFrame(this._loop);
    const dt = Math.min(0.05, (now - this._lastTime) / 1000);
    this._lastTime = now;

    if (this.state === 'playing') {
      if (!this.tacticalPaused) {
        this._updateAllies(dt);
        this._updateEnemies(dt);
        this._updateProjectiles(dt);
        this._updateFlights(dt);
        this.airstrike?.update(dt);
        this.vfx.update(dt);
        this._onBuildingsCollapsed(this.world?.update(dt));
        // Resolve after all damage in this frame, including airstrikes and drones.
        if (this.mode === 'campaign') {
          const result = campaignOutcome(this.allies, this.enemies);
          if (result) this._openModal(result);
        }
      }
      this._updateCamera(dt);
      this._updateTacticalVisuals(dt);
      this._updateHudFrame();
    } else if (this.state === 'garage') {
      this._onBuildingsCollapsed(this.world?.update(dt));
      this._updateCamera(dt);
    }

    this.renderer.render(this.scene, this.camera);
  }
}

window.__game = new DefiladeArmorGame();
