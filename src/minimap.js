/**
 * Tactical radar minimap for Tong'an Jiayuan.
 * Pre-renders static roads, river, and 60 building footprints to an offscreen canvas
 * so per-frame updates on iPhone cost <0.1 ms.
 */
export class Minimap {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.staticCanvas = document.createElement('canvas');
    this.staticCanvas.width = canvas.width;
    this.staticCanvas.height = canvas.height;
    this.bounds = { minX: -260, maxX: 380, minZ: -320, maxZ: 340 };
    this.ready = false;
  }

  worldToMap(x, z) {
    const { minX, maxX, minZ, maxZ } = this.bounds;
    const w = this.canvas.width;
    const h = this.canvas.height;
    const u = (x - minX) / (maxX - minX);
    const v = (z - minZ) / (maxZ - minZ);
    return [u * w, v * h];
  }

  bakeStatic(worldData) {
    // Center map nicely around Tong'an Jiayuan + Houhu Avenue combat area
    this.bounds = { minX: -250, maxX: 390, minZ: -300, maxZ: 340 };
    const ctx = this.staticCanvas.getContext('2d');
    const w = this.staticCanvas.width;
    const h = this.staticCanvas.height;

    ctx.fillStyle = '#0c1622';
    ctx.fillRect(0, 0, w, h);

    // Subtle radar grid
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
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

    // Huangxiao River
    drawPoly(worldData.roads.river, '#1d5d73', 10);

    // Community lanes
    for (const lane of worldData.roads.lanes || []) {
      drawPoly(lane, 'rgba(148, 163, 184, 0.25)', 1.8);
    }

    // Main avenues (后湖大道 + 东侧干道)
    drawPoly(worldData.roads.main, 'rgba(203, 213, 225, 0.55)', 6.5);
    drawPoly(worldData.roads.east, 'rgba(203, 213, 225, 0.45)', 5.0);

    // 60 residential buildings + retail
    const sx = w / (this.bounds.maxX - this.bounds.minX);
    const sz = h / (this.bounds.maxZ - this.bounds.minZ);
    for (const b of worldData.obbs || []) {
      const [mx, my] = this.worldToMap(b.cx, b.cz);
      ctx.save();
      ctx.translate(mx, my);
      ctx.rotate(b.angle);
      ctx.fillStyle = b.kind === 'retail' ? 'rgba(217, 119, 6, 0.6)' : 'rgba(100, 116, 139, 0.58)';
      ctx.fillRect(-b.hw * sx, -b.hd * sz, b.hw * 2 * sx, b.hd * 2 * sz);
      ctx.restore();
    }

    this.ready = true;
  }

  render(player, enemies, pickups, destructibles) {
    if (!this.ready) return;
    const ctx = this.ctx;
    ctx.drawImage(this.staticCanvas, 0, 0);

    // Intact destructible clusters (amber ticks)
    ctx.fillStyle = 'rgba(245, 158, 11, 0.72)';
    for (const d of destructibles) {
      if (d.destroyed) continue;
      const [mx, my] = this.worldToMap(d.x, d.z);
      ctx.fillRect(mx - 1.5, my - 1.5, 3, 3);
    }

    // Repair pickups (green crosses)
    for (const p of pickups) {
      const [mx, my] = this.worldToMap(p.x, p.z);
      ctx.fillStyle = '#4ade80';
      ctx.beginPath();
      ctx.arc(mx, my, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Enemies (red triangles / dots)
    for (const e of enemies) {
      if (e.dead) continue;
      const [mx, my] = this.worldToMap(e.x, e.z);
      ctx.fillStyle = '#ef4444';
      ctx.beginPath();
      ctx.arc(mx, my, 3.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#fecaca';
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    // Player view cone & directional chevron
    if (player) {
      const [px, py] = this.worldToMap(player.x, player.z);

      // Camera / turret FOV cone (-Z forward when yaw=0 => map up is -Z, so screen angle = -yaw - PI/2)
      const aimAngle = -player.turretWorldYaw - Math.PI / 2;
      ctx.save();
      ctx.translate(px, py);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, 24, aimAngle - 0.36, aimAngle + 0.36);
      ctx.closePath();
      ctx.fillStyle = 'rgba(56, 189, 248, 0.22)';
      ctx.fill();
      ctx.restore();

      // Player hull arrow
      const hullAngle = -player.yaw - Math.PI / 2;
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(hullAngle);
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.moveTo(6.5, 0);
      ctx.lineTo(-4.5, -4);
      ctx.lineTo(-2.5, 0);
      ctx.lineTo(-4.5, 4);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.restore();
    }
  }
}
