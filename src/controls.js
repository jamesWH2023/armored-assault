/**
 * Dual-thumb iPhone touch controls + seamless Desktop keyboard/mouse fallback.
 * - Left floating joystick: independent Touch/Pointer ID for hull throttle & steer
 * - Right aim zone: independent Touch/Pointer ID for smooth camera/turret panning
 * - Hold-to-fire button, Sniper toggle, Auto-Lock toggle, AP/HE ammo, Repair kit
 */
export class InputController {
  constructor(callbacks, options = {}) {
    this.cb = callbacks;
    this.isDesktop = Boolean(options.isDesktop);
    this.canvas = document.getElementById('game-canvas');
    this.pointerLocked = false;

    this.throttle = 0; // -1..1
    this.steer = 0;    // -1..1 (positive = turn right)
    this.aimDeltaX = 0;
    this.aimDeltaY = 0;
    this.firing = false;

    this.keys = new Set();
    this.joyPointerId = null;
    this.joyCenter = { x: 0, y: 0 };
    this.joyMaxRadius = 46;

    this.aimPointerId = null;
    this.aimLast = { x: 0, y: 0 };

    this.joyZone = document.getElementById('joystick-zone');
    this.joyBase = document.getElementById('joystick-base');
    this.joyKnob = document.getElementById('joystick-knob');
    this.aimZone = document.getElementById('aim-zone');
    this.fireBtn = document.getElementById('btn-fire');
    this.sniperBtn = document.getElementById('btn-sniper');
    this.lockBtn = document.getElementById('btn-lock');
    this.ammoApBtn = document.getElementById('btn-ammo-ap');
    this.ammoHeBtn = document.getElementById('btn-ammo-he');
    this.repairBtn = document.getElementById('btn-repair');

    this._bindTouchAndPointer();
    this._bindKeyboard();
    if (this.isDesktop) {
      this._bindDesktopMouse();
    }
  }

  _bindTouchAndPointer() {
    // Prevent iOS Safari gesture zoom & double-tap zoom
    document.addEventListener('gesturestart', (e) => e.preventDefault(), { passive: false });
    document.addEventListener('gesturechange', (e) => e.preventDefault(), { passive: false });

    // --- Left Virtual Joystick ---
    const onJoyStart = (e) => {
      if (this.joyPointerId !== null) return;
      e.preventDefault();
      this.cb.onFirstGesture?.();
      this.joyPointerId = e.pointerId;
      this.joyZone.setPointerCapture?.(e.pointerId);
      const rect = this.joyBase.getBoundingClientRect();
      this.joyCenter.x = rect.left + rect.width / 2;
      this.joyCenter.y = rect.top + rect.height / 2;
      this.joyMaxRadius = rect.width * 0.39;
      this._updateJoystick(e.clientX, e.clientY);
    };

    const onJoyMove = (e) => {
      if (e.pointerId !== this.joyPointerId) return;
      e.preventDefault();
      this._updateJoystick(e.clientX, e.clientY);
    };

    const onJoyEnd = (e) => {
      if (e.pointerId !== this.joyPointerId) return;
      this.joyPointerId = null;
      this.throttle = 0;
      this.steer = 0;
      this.joyKnob.style.transform = 'translate3d(0px, 0px, 0px)';
    };

    this.joyZone.addEventListener('pointerdown', onJoyStart, { passive: false });
    this.joyZone.addEventListener('pointermove', onJoyMove, { passive: false });
    this.joyZone.addEventListener('pointerup', onJoyEnd);
    this.joyZone.addEventListener('pointercancel', onJoyEnd);

    // --- Right Screen Aim Pad ---
    const onAimStart = (e) => {
      if (this.aimPointerId !== null) return;
      e.preventDefault();
      this.cb.onFirstGesture?.();
      this.aimPointerId = e.pointerId;
      this.aimZone.setPointerCapture?.(e.pointerId);
      this.aimLast.x = e.clientX;
      this.aimLast.y = e.clientY;
    };

    const onAimMove = (e) => {
      if (e.pointerId !== this.aimPointerId) return;
      e.preventDefault();
      const dx = e.clientX - this.aimLast.x;
      const dy = e.clientY - this.aimLast.y;
      this.aimLast.x = e.clientX;
      this.aimLast.y = e.clientY;
      this.aimDeltaX += dx;
      this.aimDeltaY += dy;
    };

    const onAimEnd = (e) => {
      if (e.pointerId !== this.aimPointerId) return;
      this.aimPointerId = null;
    };

    this.aimZone.addEventListener('pointerdown', onAimStart, { passive: false });
    this.aimZone.addEventListener('pointermove', onAimMove, { passive: false });
    this.aimZone.addEventListener('pointerup', onAimEnd);
    this.aimZone.addEventListener('pointercancel', onAimEnd);

    // --- Fire Button (holdable!) ---
    const fireDown = (e) => {
      e.preventDefault();
      this.cb.onFirstGesture?.();
      this.firing = true;
      this.cb.onFirePressed?.();
    };
    const fireUp = () => {
      this.firing = false;
    };
    this.fireBtn.addEventListener('pointerdown', fireDown, { passive: false });
    this.fireBtn.addEventListener('pointerup', fireUp);
    this.fireBtn.addEventListener('pointercancel', fireUp);
    this.fireBtn.addEventListener('pointerleave', fireUp);

    // --- Tactical Action Buttons ---
    this.sniperBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.cb.onFirstGesture?.();
      this.cb.onToggleSniper?.();
    }, { passive: false });

    this.lockBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.cb.onFirstGesture?.();
      this.cb.onToggleLock?.();
    }, { passive: false });

    this.ammoApBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.cb.onFirstGesture?.();
      this.cb.onSelectAmmo?.('AP');
    }, { passive: false });

    this.ammoHeBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.cb.onFirstGesture?.();
      this.cb.onSelectAmmo?.('HE');
    }, { passive: false });

    this.repairBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.cb.onFirstGesture?.();
      this.cb.onRepair?.();
    }, { passive: false });
  }

  _updateJoystick(clientX, clientY) {
    let dx = clientX - this.joyCenter.x;
    let dy = clientY - this.joyCenter.y;
    const dist = Math.hypot(dx, dy);
    const maxR = this.joyMaxRadius;
    if (dist > maxR) {
      dx = (dx / dist) * maxR;
      dy = (dy / dist) * maxR;
    }
    this.joyKnob.style.transform = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0px)`;

    const nx = dx / maxR;
    const ny = -dy / maxR;
    const dead = 0.12;
    this.steer = Math.abs(nx) < dead ? 0 : Math.sign(nx) * ((Math.abs(nx) - dead) / (1 - dead));
    this.throttle = Math.abs(ny) < dead ? 0 : Math.sign(ny) * ((Math.abs(ny) - dead) / (1 - dead));
  }

  _bindKeyboard() {
    window.addEventListener('keydown', (e) => {
      const code = e.code;
      this.keys.add(code);
      if (code === 'Space') {
        e.preventDefault();
        this.cb.onFirstGesture?.();
        this.firing = true;
        this.cb.onFirePressed?.();
      } else if (code === 'ShiftLeft' || code === 'ShiftRight') {
        this.cb.onToggleSniper?.();
      } else if (code === 'KeyF') {
        this.cb.onToggleLock?.();
      } else if (code === 'Digit1') {
        this.cb.onSelectAmmo?.('AP');
      } else if (code === 'Digit2') {
        this.cb.onSelectAmmo?.('HE');
      } else if (code === 'KeyR' || code === 'Digit3') {
        this.cb.onRepair?.();
      } else if (code === 'Escape') {
        this.cb.onTogglePause?.();
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
      if (e.code === 'Space') this.firing = false;
    });
  }

  _bindDesktopMouse() {
    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    document.addEventListener('pointerlockchange', () => {
      this.pointerLocked = document.pointerLockElement === this.canvas;
      this.cb.onPointerLockChange?.(this.pointerLocked);
    });

    this.canvas.addEventListener('mousedown', (e) => {
      if (!this.cb.isPlaying?.()) return;
      this.cb.onFirstGesture?.();
      if (!this.pointerLocked && e.button === 0) {
        try {
          this.canvas.requestPointerLock?.();
        } catch {
          // Ignore if browser blocks pointer lock
        }
      }
      if (e.button === 0) {
        this.firing = true;
        this.cb.onFirePressed?.();
      } else if (e.button === 2) {
        this.cb.onToggleSniper?.();
      }
    });

    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.firing = false;
    });

    window.addEventListener('mousemove', (e) => {
      if (!this.cb.isPlaying?.()) return;
      if (this.pointerLocked) {
        this.aimDeltaX += e.movementX * 0.65;
        this.aimDeltaY += e.movementY * 0.65;
      }
    });

    window.addEventListener('wheel', (e) => {
      if (!this.cb.isPlaying?.()) return;
      if (e.deltaY < -10) this.cb.onSetSniper?.(true);
      else if (e.deltaY > 10) this.cb.onSetSniper?.(false);
    }, { passive: true });
  }

  releasePointerLock() {
    if (document.pointerLockElement) {
      try {
        document.exitPointerLock?.();
      } catch {
        // Ignore
      }
    }
  }

  getDriveInput() {
    let t = this.throttle;
    let s = this.steer;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) t = 1;
    else if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) t = -1;
    if (this.keys.has('KeyD')) s = 1;
    else if (this.keys.has('KeyA')) s = -1;
    return { throttle: t, steer: s };
  }

  consumeAimDelta(dt) {
    let dx = this.aimDeltaX;
    let dy = this.aimDeltaY;
    this.aimDeltaX = 0;
    this.aimDeltaY = 0;
    // Desktop Q/E or Left/Right arrow turret pan
    const keyPan = 220 * dt;
    if (this.keys.has('KeyE') || this.keys.has('ArrowRight')) dx += keyPan;
    if (this.keys.has('KeyQ') || this.keys.has('ArrowLeft')) dx -= keyPan;
    return { dx, dy };
  }

  reset() {
    this.throttle = 0;
    this.steer = 0;
    this.aimDeltaX = 0;
    this.aimDeltaY = 0;
    this.firing = false;
    this.joyPointerId = null;
    this.aimPointerId = null;
    this.joyKnob.style.transform = 'translate3d(0px, 0px, 0px)';
  }
}
