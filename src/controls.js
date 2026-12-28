/**
 * Defilade-style RTS Input Controller (Windows Mouse/Keyboard + iPhone Multi-Touch + F5 Direct Control)
 *
 * Windows PC RTS Controls:
 *  - Left-Click / Drag: Select friendly unit / Box-select platoon (Shift to toggle)
 *  - Right-Click: Contextual order (Move on ground, Focus-Fire on enemy, Breach on destructible)
 *  - Right-Click + Drag on ground: Move + Orient Frontal Armor Facing ("Defilade" arrow!)
 *  - WASD / Arrow keys: Pan RTS camera (or drive tank when F5 Direct Control is active)
 *  - Q / E or Middle-Mouse Drag or Alt+Left Drag: Rotate & tilt RTS camera
 *  - Mouse Wheel: Smooth zoom between close combat & macro battlefield overview
 *  - Space: Toggle Tactical Pause (issue orders while paused!)
 *  - 1-4 / Ctrl+A: Select units / Select all
 *  - A / S / G / R / C / F5: Attack-Move / Stop / Toggle AP-HE / Repair / Center / Direct Control
 *
 * iPhone Touch Controls:
 *  - 1-finger drag: Pan camera (or tap ground/enemy in Command mode to move/attack selected units)
 *  - 2-finger pinch/twist: Zoom & rotate RTS camera
 *  - Tap unit or bottom roster card: Select unit
 */
export class RtsInputController {
  constructor(canvas, callbacks) {
    this.canvas = canvas;
    this.cb = callbacks;
    this.keys = new Set();

    // Mouse state
    this.lmbDown = false;
    this.lmbStart = { x: 0, y: 0 };
    this.lmbDragging = false;
    this.rmbDown = false;
    this.rmbStart = { x: 0, y: 0 };
    this.rmbDragging = false;
    this.mmbDown = false;
    this.mmbLast = { x: 0, y: 0 };
    this.airstrikeDown = false;
    this.airstrikeStart = { x: 0, y: 0 };
    this.mousePos = { x: 0, y: 0 };

    // Touch tracking
    this.touches = new Map();
    this.touchStart = { x: 0, y: 0 };
    this.touchMoved = false;
    this.pinchDist = 0;
    this.pinchAngle = 0;
    this.touchCommandMode = true; // true: tap ground = move/attack selected; drag = pan camera

    // Direct control (F5) delta
    this.directAimDx = 0;
    this.directFiring = false;

    this.marqueeEl = document.getElementById('marquee-box');

    this._bindMouse();
    this._bindTouch();
    this._bindKeyboard();
  }

  _bindMouse() {
    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    this.canvas.addEventListener('mousedown', (e) => {
      if (!this.cb.isActive?.()) return;
      this.cb.onFirstGesture?.();
      this.mousePos.x = e.clientX;
      this.mousePos.y = e.clientY;

      // F5 Direct Control mode: LMB fires, RMB/MMB or move aims
      if (this.cb.isDirectControl?.()) {
        if (e.button === 0) {
          this.directFiring = true;
          this.cb.onDirectFire?.();
        }
        return;
      }

      if (e.button === 1 || (e.button === 0 && e.altKey)) {
        // Middle mouse or Alt+Left: Orbit/Tilt camera
        this.mmbDown = true;
        this.mmbLast.x = e.clientX;
        this.mmbLast.y = e.clientY;
        return;
      }

      if (e.button === 0) {
        // Airstrike target designation (click or drag to set bomber run heading!)
        if (this.cb.isAirstrikeArmed?.()) {
          this.airstrikeDown = true;
          this.airstrikeStart = { x: e.clientX, y: e.clientY };
          this.cb.onAirstrikeDragStart?.(e.clientX, e.clientY);
          return;
        }
        // Attack-Move target click?
        if (this.cb.isAttackMoveArmed?.()) {
          this.cb.onAttackMoveClick?.(e.clientX, e.clientY);
          return;
        }
        this.lmbDown = true;
        this.lmbDragging = false;
        this.lmbStart.x = e.clientX;
        this.lmbStart.y = e.clientY;
      } else if (e.button === 2) {
        if (this.cb.isAirstrikeArmed?.()) {
          this.cb.onCancelAirstrike?.();
          return;
        }
        if (this.cb.isAttackMoveArmed?.()) {
          this.cb.onCancelAttackMove?.();
        }
        this.rmbDown = true;
        this.rmbDragging = false;
        this.rmbStart.x = e.clientX;
        this.rmbStart.y = e.clientY;
        this.cb.onRightDragStart?.(e.clientX, e.clientY);
      }
    });

    window.addEventListener('mousemove', (e) => {
      const dx = e.clientX - this.mousePos.x;
      const dy = e.clientY - this.mousePos.y;
      this.mousePos.x = e.clientX;
      this.mousePos.y = e.clientY;

      if (!this.cb.isActive?.()) return;

      if (this.cb.isDirectControl?.()) {
        this.directAimDx += dx;
        return;
      }

      if (this.cb.isAirstrikeArmed?.()) {
        if (this.airstrikeDown) {
          this.cb.onAirstrikeDragMove?.(e.clientX, e.clientY);
        } else {
          this.cb.onAirstrikeHover?.(e.clientX, e.clientY);
        }
        return;
      }

      if (this.mmbDown) {
        const odx = e.clientX - this.mmbLast.x;
        const ody = e.clientY - this.mmbLast.y;
        this.mmbLast.x = e.clientX;
        this.mmbLast.y = e.clientY;
        this.cb.onCameraOrbit?.(odx, ody);
        return;
      }

      if (this.lmbDown) {
        const dist = Math.hypot(e.clientX - this.lmbStart.x, e.clientY - this.lmbStart.y);
        if (dist > 6) {
          this.lmbDragging = true;
          this._updateMarquee(this.lmbStart.x, this.lmbStart.y, e.clientX, e.clientY);
        }
      }

      if (this.rmbDown) {
        const dist = Math.hypot(e.clientX - this.rmbStart.x, e.clientY - this.rmbStart.y);
        if (dist > 14) {
          this.rmbDragging = true;
          this.cb.onRightDragMove?.(e.clientX, e.clientY);
        }
      }
    });

    window.addEventListener('mouseup', (e) => {
      if (this.cb.isDirectControl?.()) {
        if (e.button === 0) this.directFiring = false;
        return;
      }

      if (e.button === 0 && this.airstrikeDown) {
        this.airstrikeDown = false;
        this.cb.onAirstrikeConfirm?.(e.clientX, e.clientY);
        return;
      }

      if (e.button === 1 || (e.button === 0 && this.mmbDown)) {
        this.mmbDown = false;
      }

      if (e.button === 0 && this.lmbDown) {
        this.lmbDown = false;
        this.marqueeEl.classList.add('hidden');
        if (this.lmbDragging) {
          const x1 = Math.min(this.lmbStart.x, e.clientX);
          const y1 = Math.min(this.lmbStart.y, e.clientY);
          const x2 = Math.max(this.lmbStart.x, e.clientX);
          const y2 = Math.max(this.lmbStart.y, e.clientY);
          this.cb.onBoxSelect?.(x1, y1, x2, y2, e.shiftKey);
        } else {
          this.cb.onLeftClick?.(e.clientX, e.clientY, e.shiftKey);
        }
        this.lmbDragging = false;
      }

      if (e.button === 2 && this.rmbDown) {
        this.rmbDown = false;
        if (this.rmbDragging) {
          this.cb.onRightDragEnd?.(e.clientX, e.clientY);
        } else {
          this.cb.onRightClick?.(e.clientX, e.clientY);
        }
        this.rmbDragging = false;
      }
    });

    this.canvas.addEventListener('wheel', (e) => {
      if (!this.cb.isActive?.()) return;
      e.preventDefault();
      this.cb.onCameraZoom?.(e.deltaY);
    }, { passive: false });
  }

  _bindTouch() {
    this.canvas.addEventListener('touchstart', (e) => {
      if (!this.cb.isActive?.()) return;
      e.preventDefault();
      this.cb.onFirstGesture?.();
      for (const t of e.changedTouches) {
        this.touches.set(t.identifier, { x: t.clientX, y: t.clientY });
      }
      if (this.touches.size === 1) {
        const only = Array.from(this.touches.values())[0];
        this.touchStart.x = only.x;
        this.touchStart.y = only.y;
        this.touchMoved = false;
      } else if (this.touches.size === 2) {
        const [a, b] = Array.from(this.touches.values());
        this.pinchDist = Math.hypot(b.x - a.x, b.y - a.y);
        this.pinchAngle = Math.atan2(b.y - a.y, b.x - a.x);
        this.touchMoved = true;
      }
    }, { passive: false });

    this.canvas.addEventListener('touchmove', (e) => {
      if (!this.cb.isActive?.()) return;
      e.preventDefault();
      const prev = new Map();
      for (const [id, pt] of this.touches) prev.set(id, { ...pt });
      for (const t of e.changedTouches) {
        if (this.touches.has(t.identifier)) {
          this.touches.set(t.identifier, { x: t.clientX, y: t.clientY });
        }
      }

      if (this.touches.size === 1) {
        const [id, cur] = Array.from(this.touches.entries())[0];
        const old = prev.get(id);
        if (old) {
          const dx = cur.x - old.x;
          const dy = cur.y - old.y;
          if (Math.hypot(cur.x - this.touchStart.x, cur.y - this.touchStart.y) > 9) {
            this.touchMoved = true;
          }
          if (this.touchMoved) {
            this.cb.onCameraPanPixels?.(dx, dy);
          }
        }
      } else if (this.touches.size === 2) {
        const [a, b] = Array.from(this.touches.values());
        const dist = Math.hypot(b.x - a.x, b.y - a.y);
        const angle = Math.atan2(b.y - a.y, b.x - a.x);
        if (this.pinchDist > 10) {
          this.cb.onCameraZoom?.((this.pinchDist - dist) * 2.2);
          let da = angle - this.pinchAngle;
          while (da > Math.PI) da -= Math.PI * 2;
          while (da < -Math.PI) da += Math.PI * 2;
          this.cb.onCameraOrbit?.(da * 135, 0);
        }
        this.pinchDist = dist;
        this.pinchAngle = angle;
      }
    }, { passive: false });

    const onTouchEnd = (e) => {
      if (!this.cb.isActive?.()) return;
      for (const t of e.changedTouches) {
        const pt = this.touches.get(t.identifier);
        this.touches.delete(t.identifier);
        if (this.touches.size === 0 && !this.touchMoved && pt) {
          if (this.cb.isAirstrikeArmed?.()) {
            this.cb.onAirstrikeTap?.(pt.x, pt.y);
          } else if (this.cb.isAttackMoveArmed?.()) {
            this.cb.onAttackMoveClick?.(pt.x, pt.y);
          } else {
            this.cb.onTouchTap?.(pt.x, pt.y, this.touchCommandMode);
          }
        }
      }
    };
    this.canvas.addEventListener('touchend', onTouchEnd, { passive: false });
    this.canvas.addEventListener('touchcancel', onTouchEnd, { passive: false });
  }

  _bindKeyboard() {
    window.addEventListener('keydown', (e) => {
      const code = e.code;
      this.keys.add(code);

      if (!this.cb.isActive?.()) {
        if (code === 'Escape') this.cb.onEscape?.();
        return;
      }

      if (code === 'Space') {
        e.preventDefault();
        if (this.cb.isDirectControl?.()) {
          this.directFiring = true;
          this.cb.onDirectFire?.();
        } else {
          this.cb.onToggleTacticalPause?.();
        }
      } else if (code === 'F5') {
        e.preventDefault();
        this.cb.onToggleDirectControl?.();
      } else if (code === 'Escape') {
        this.cb.onEscape?.();
      } else if (code === 'KeyA' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        this.cb.onSelectAll?.();
      } else if (!this.cb.isDirectControl?.()) {
        if (code === 'Digit1') this.cb.onSelectUnitIndex?.(0, e.shiftKey);
        else if (code === 'Digit2') this.cb.onSelectUnitIndex?.(1, e.shiftKey);
        else if (code === 'Digit3') this.cb.onSelectUnitIndex?.(2, e.shiftKey);
        else if (code === 'Digit4') this.cb.onSelectUnitIndex?.(3, e.shiftKey);
        else if (code === 'Digit5') this.cb.onSelectUnitIndex?.(4, e.shiftKey);
        else if (code === 'KeyA' && !this.keys.has('KeyW') && !this.keys.has('KeyS') && !this.keys.has('KeyD') && e.shiftKey) {
          this.cb.onArmAttackMove?.();
        } else if (code === 'KeyX') {
          this.cb.onArmAttackMove?.();
        } else if (code === 'KeyH') {
          this.cb.onStopSelected?.();
        } else if (code === 'KeyG') {
          this.cb.onToggleAmmo?.();
        } else if (code === 'KeyR') {
          this.cb.onRepairSelected?.();
        } else if (code === 'KeyB') {
          this.cb.onArmAirstrike?.();
        } else if (code === 'KeyF') {
          this.cb.onDeploySmoke?.();
        } else if (code === 'KeyC' || code === 'Home') {
          this.cb.onFocusSelected?.();
        }
      } else {
        // Direct control hotkeys
        if (code === 'KeyG') this.cb.onToggleAmmo?.();
        else if (code === 'KeyR') this.cb.onRepairSelected?.();
        else if (code === 'KeyF') this.cb.onDeploySmoke?.();
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
      if (e.code === 'Space') this.directFiring = false;
    });
  }

  _updateMarquee(x1, y1, x2, y2) {
    const left = Math.min(x1, x2);
    const top = Math.min(y1, y2);
    const width = Math.abs(x2 - x1);
    const height = Math.abs(y2 - y1);
    this.marqueeEl.style.left = `${left}px`;
    this.marqueeEl.style.top = `${top}px`;
    this.marqueeEl.style.width = `${width}px`;
    this.marqueeEl.style.height = `${height}px`;
    this.marqueeEl.classList.remove('hidden');
  }

  getCameraPanKeys() {
    let x = 0;
    let z = 0;
    let rot = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) z -= 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) z += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) x -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) x += 1;
    if (this.keys.has('KeyQ')) rot -= 1;
    if (this.keys.has('KeyE')) rot += 1;
    return { x, z, rot };
  }

  getDirectDriveInput() {
    let throttle = 0;
    let steer = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) throttle = 1;
    else if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) throttle = -1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) steer = 1;
    else if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) steer = -1;
    const dx = this.directAimDx;
    this.directAimDx = 0;
    return { throttle, steer, aimDx: dx };
  }

  reset() {
    this.lmbDown = false;
    this.lmbDragging = false;
    this.rmbDown = false;
    this.rmbDragging = false;
    this.mmbDown = false;
    this.airstrikeDown = false;
    this.directFiring = false;
    this.touches.clear();
    this.marqueeEl.classList.add('hidden');
  }
}
