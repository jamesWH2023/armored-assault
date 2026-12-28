/**
 * Interactive Defilade-style Tactical Minimap for Tong'an Jiayuan.
 * - Pre-renders roads, river, and 60 buildings to an offscreen buffer
 * - Renders friendly platoon (selected green / ally cyan), enemies (red), waypoints, and camera viewport box
 * - Clicking or dragging on the minimap pans the RTS camera directly to that world location
 */
export class Minimap {
  constructor(canvas, onJump) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.onJump = onJump;
    this.staticCanvas = document.createElement('canvas');
    this.staticCanvas.width = canvas.width;
    this.staticCanvas.height = canvas.height;
    this.bounds = { minX: -250, maxX: 390, minZ: -300, maxZ: 340 };
    this.ready = false;
    this.dragging = false;

    const handlePointer = (e) => {
      const rect = this.canvas.getBoundingClientRect();
      const u = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      const v = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
      const wx = this.bounds.minX + u * (this.bounds.maxX - this.bounds.minX);
      const wz = this.bounds.minZ + v * (this.bounds.maxZ - this.bounds.minZ);
      this.onJump?.(wx, wz);
    };

    this.canvas.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      this.dragging = true;
      this.canvas.setPointerCapture?.(e.pointerId);
      handlePointer(e);
    });
    this.canvas.addEventListener('pointermove', (e) => {
      if (!this.dragging) return;
      e.stopPropagation();
      handlePointer(e);
    });
    const endDrag = () => { this.dragging = false; };
    this.canvas.addEventListener('pointerup', endDrag);
    this.canvas.addEventListener('pointercancel', endDrag);
  }

  worldToMap(x, z) {
    const { minX, maxX, minZ, maxZ } = this.bounds;
    const w = this.canvas.width;
    const h = this.canvas.height;
    return [
      ((x - minX) / (maxX - minX)) * w,
      ((z - minZ) / (maxZ - minZ)) * h,
    ];
  }

  bakeStatic(worldData, obbs = worldData.obbs) {
    this.bounds = worldData.minimapBounds || { minX: -250, maxX: 390, minZ: -300, maxZ: 340 };
    const ctx = this.staticCanvas.getContext('2d');
    const w = this.staticCanvas.width;
    const h = this.staticCanvas.height;

    ctx.fillStyle = '#0c1622';
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.09)';
    ctx.lineWidth = 1;
    for (let i = 1; i < 4; i++) {
      ctx.beginPath();
      ctx.moveTo((w * i) / 4, 0);
      ctx.lineTo((w * i) / 4, h);
      ctx.moveTo(0, (h * i) / 4);
      ctx.lineTo(w, (h * i) / 4);
      ctx.stroke();
    }

    const drawPoly = (pts, stroke, width) => {
      if (!pts || pts.length < 2) return;
      ctx.strokeStyle = stroke;
      ctx.lineWidth = width;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      pts.forEach(([x, z], idx) => {
        const [mx, my] = this.worldToMap(x, z);
        if (idx === 0) ctx.moveTo(mx, my);
        else ctx.lineTo(mx, my);
      });
      ctx.stroke();
    };

    drawPoly(worldData.roads.river, '#1d5d73', 12);
    for (const [px, pz, pw, pd] of worldData.roads.plaza || []) {
      const [mx, my] = this.worldToMap(px, pz);
      const sw = (pw / (this.bounds.maxX - this.bounds.minX)) * w;
      const sh = (pd / (this.bounds.maxZ - this.bounds.minZ)) * h;
      ctx.fillStyle = 'rgba(203, 213, 225, 0.32)';
      ctx.fillRect(mx, my, sw, sh);
    }
    for (const [rx, rz, rr] of worldData.roads.roundabouts || []) {
      const [mx, my] = this.worldToMap(rx, rz);
      const rad = (rr / (this.bounds.maxX - this.bounds.minX)) * w;
      ctx.fillStyle = 'rgba(203, 213, 225, 0.24)';
      ctx.beginPath();
      ctx.arc(mx, my, rad, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(203, 213, 225, 0.55)';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    for (const lane of worldData.roads.lanes || []) {
      drawPoly(lane, 'rgba(148, 163, 184, 0.25)', 2);
    }
    drawPoly(worldData.roads.main, 'rgba(203, 213, 225, 0.6)', 8);
    drawPoly(worldData.roads.east, 'rgba(203, 213, 225, 0.48)', 6);

    const sx = w / (this.bounds.maxX - this.bounds.minX);
    const sz = h / (this.bounds.maxZ - this.bounds.minZ);
    for (const b of obbs || []) {
      const [mx, my] = this.worldToMap(b.cx, b.cz);
      ctx.save();
      ctx.translate(mx, my);
      ctx.rotate(b.angle);
      if (b.destroyed) {
        ctx.fillStyle = 'rgba(120, 113, 108, 0.34)';
        ctx.fillRect(-b.hw * sx, -b.hd * sz, b.hw * 2 * sx, b.hd * 2 * sz);
        ctx.strokeStyle = 'rgba(214, 211, 209, 0.5)';
        ctx.lineWidth = 1;
        ctx.strokeRect(-b.hw * sx, -b.hd * sz, b.hw * 2 * sx, b.hd * 2 * sz);
      } else {
        ctx.fillStyle = b.kind === 'retail' ? 'rgba(217, 119, 6, 0.62)' : 'rgba(100, 116, 139, 0.58)';
        ctx.fillRect(-b.hw * sx, -b.hd * sz, b.hw * 2 * sx, b.hd * 2 * sz);
      }
      ctx.restore();
    }

    this.ready = true;
  }

  render({ allies, enemies, pickups, destructibles, airstrikes, camTargetX, camTargetZ, camZoom, camYaw }) {
    if (!this.ready) return;
    const ctx = this.ctx;
    ctx.drawImage(this.staticCanvas, 0, 0);

    // Intact destructibles
    ctx.fillStyle = 'rgba(245, 158, 11, 0.65)';
    for (const d of destructibles) {
      if (d.destroyed) continue;
      const [mx, my] = this.worldToMap(d.x, d.z);
      ctx.fillRect(mx - 1.5, my - 1.5, 3, 3);
    }

    // Repair pickups
    for (const p of pickups) {
      const [mx, my] = this.worldToMap(p.x, p.z);
      ctx.fillStyle = '#4ade80';
      ctx.beginPath();
      ctx.arc(mx, my, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Move order lines on minimap
    for (const u of allies) {
      if (u.dead || !u.selected || !u.order) continue;
      if (u.order.x !== undefined && u.order.z !== undefined) {
        const [x1, y1] = this.worldToMap(u.x, u.z);
        const [x2, y2] = this.worldToMap(u.order.x, u.order.z);
        ctx.strokeStyle = u.order.type === 'attackMove' ? 'rgba(251, 191, 36, 0.7)' : 'rgba(74, 222, 128, 0.7)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
      }
    }

    // Enemies
    for (const e of enemies) {
      if (e.dead) continue;
      const [mx, my] = this.worldToMap(e.x, e.z);
      ctx.fillStyle = '#ef4444';
      ctx.beginPath();
      ctx.arc(mx, my, 4.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#fecaca';
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    // Friendly platoon units
    for (const u of allies) {
      if (u.dead) continue;
      const [mx, my] = this.worldToMap(u.x, u.z);
      const ang = -u.yaw - Math.PI / 2;
      ctx.save();
      ctx.translate(mx, my);
      ctx.rotate(ang);
      ctx.fillStyle = u.selected ? '#4ade80' : '#38bdf8';
      ctx.beginPath();
      ctx.moveTo(6, 0);
      ctx.lineTo(-4, -3.5);
      ctx.lineTo(-2.2, 0);
      ctx.lineTo(-4, 3.5);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.restore();
    }

    // Active Bomber Airstrikes (red target strip + moving amber jet chevron!)
    for (const st of airstrikes || []) {
      const [tx, ty] = this.worldToMap(st.tx, st.tz);
      ctx.save();
      ctx.translate(tx, ty);
      ctx.rotate(-st.yaw);
      ctx.strokeStyle = 'rgba(239, 68, 68, 0.85)';
      ctx.fillStyle = 'rgba(239, 68, 68, 0.25)';
      ctx.lineWidth = 1.2;
      ctx.fillRect(-4, -12, 8, 24);
      ctx.strokeRect(-4, -12, 8, 24);
      ctx.restore();

      const [bx, by] = this.worldToMap(st.x, st.z);
      ctx.save();
      ctx.translate(bx, by);
      ctx.rotate(-st.yaw - Math.PI / 2);
      ctx.fillStyle = '#fbbf24';
      ctx.beginPath();
      ctx.moveTo(8, 0);
      ctx.lineTo(-4, -7);
      ctx.lineTo(-2, 0);
      ctx.lineTo(-4, 7);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.restore();
    }

    // Camera viewport indicator rectangle
    const [cx, cy] = this.worldToMap(camTargetX, camTargetZ);
    const boxW = Math.max(18, Math.min(82, camZoom * 0.34));
    const boxH = boxW * 0.62;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-camYaw);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.82)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(-boxW / 2, -boxH / 2, boxW, boxH);
    ctx.restore();
  }
}
