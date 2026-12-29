import * as THREE from 'three';

const STEP = 8, N = 64, SIZE = 2 * N + 1;
function smooth(t) {
  t = THREE.MathUtils.clamp(t, 0, 1);
  return t * t * (3 - 2 * t);
}

// Game elevations in metres. Keep the river channels, bridge approaches and Freedom Square level.
export function makeHeight(mode) {
  const profile = typeof mode === 'string' ? mode : (mode ? 'kyiv' : 'uplands');
  const samples = new Float32Array(SIZE * SIZE);
  for (let j = -N; j <= N; j++) for (let i = -N; i <= N; i++) {
    const x = i * STEP, z = j * STEP;
    let fade = 0;
    let relief = 0;
    if (profile === 'donetsk') {
      const core = Math.max(Math.abs(x+30)-70, Math.abs(z)-95);
      fade = smooth(core/95) * smooth((Math.abs(x-134)-34)/65)
        * smooth((512-Math.max(Math.abs(x),Math.abs(z)))/108);
      relief = 5.8 + 2.4*Math.sin(x/64 + z/81) + 2.2*Math.cos(z/57);
    } else if (profile === 'kharkiv') {
      const riverBand = (Math.abs(x - 160) - 34) / 56;
      const sqDist = Math.max(Math.hypot(x + 108, z) - 72, -1);
      const espDist = Math.hypot(Math.max(0, Math.abs(x + 8) - 104), Math.max(0, Math.abs(z) - 36));
      const flatSquare = smooth(Math.min(sqDist < 0 ? 0 : sqDist, espDist) / 52);
      const border = smooth((512 - Math.max(Math.abs(x), Math.abs(z))) / 108);
      fade = smooth(riverBand) * flatSquare * border;
      relief = 6.5 + 3.8 * Math.sin(x / 52 - z / 74) + 2.6 * Math.cos(z / 42 + x / 88)
        + 1.1 * Math.sin((x - z) / 31);
    } else if (profile === 'kyiv') {
      const shore = (Math.abs(x - 132) - 44) / 83;
      fade = smooth(shore) * smooth((512 - Math.max(Math.abs(x), Math.abs(z))) / 108);
      relief = 9 + 5.6 * Math.sin(x / 46 + z / 78) + 3.6 * Math.cos(z / 35 - x / 85)
        + 1.5 * Math.sin((x + z) / 27);
    } else {
      const shore = (x + z + 218) / 145;
      fade = smooth(shore) * smooth((512 - Math.max(Math.abs(x), Math.abs(z))) / 108);
      relief = 5 + 3.4 * Math.sin(x / 49 - z / 84) + 2.1 * Math.cos(z / 43 + x / 92)
        + 1.1 * Math.sin((x + z) / 26);
    }
    samples[(j + N) * SIZE + i + N] = relief * fade;
  }
  return (x, z) => {
    const u = x / STEP + N, v = z / STEP + N;
    if (u < 0 || v < 0 || u >= SIZE - 1 || v >= SIZE - 1) return 0;
    const i = Math.floor(u), j = Math.floor(v), k = j * SIZE + i;
    const a = u - i, b = v - j;
    return a + b <= 1
      ? samples[k] * (1-a-b) + samples[k+1] * a + samples[k+SIZE] * b
      : samples[k+SIZE+1] * (a+b-1) + samples[k+1] * (1-b) + samples[k+SIZE] * (1-a);
  };
}

// Cut each source polygon on the same grid and diagonals as makeHeight.
// Independent layers (road, paint, grass) thus retain their original separation.
function drape(geo, height) {
  const p = geo.attributes.position, idx = geo.index;
  const out = [];
  function cut(poly, axis) {
    if (axis === 3) {
      for (let i = 2; i < poly.length; i++) {
        for (const v of [poly[0], poly[i-1], poly[i]]) out.push(v.x, v.y + height(v.x, v.z), v.z);
      }
      return;
    }
    const coord = v => axis === 0 ? v.x : axis === 1 ? v.z : v.x + v.z;
    let lo = Infinity, hi = -Infinity;
    for (const v of poly) {
      lo = Math.min(lo, coord(v));
      hi = Math.max(hi, coord(v));
    }
    const first = Math.floor((lo + 1e-5) / STEP) + 1;
    const last = Math.ceil((hi - 1e-5) / STEP) - 1;
    if (axis < 2 && (hi <= -512 || lo >= 512)) return cut(poly, 3);
    if (last < first) return cut(poly, axis+1);
    const plane = Math.floor((first + last) / 2) * STEP;
    const left = [], right = [];
    let prev = poly[poly.length-1];
    for (const v of poly) {
      const a = coord(prev) - plane, b = coord(v) - plane;
      if (a * b < 0) {
        const cross = prev.clone().lerp(v, a / (a-b));
        left.push(cross);
        right.push(cross);
      }
      if (b <= 0) left.push(v);
      if (b >= 0) right.push(v);
      prev = v;
    }
    cut(left, axis);
    cut(right, axis);
  }
  const vertex = i => new THREE.Vector3().fromBufferAttribute(p, idx ? idx.getX(i) : i);
  for (let i = 0; i < (idx?.count ?? p.count); i += 3) {
    const a = vertex(i), b = vertex(i+1), c = vertex(i+2);
    if (Math.max(a.y,b.y,c.y) < -2) continue;
    cut([a,b,c], 0);
  }
  const result = new THREE.BufferGeometry();
  result.setAttribute('position', new THREE.Float32BufferAttribute(out, 3));
  result.computeVertexNormals();
  return result;
}

export function shapeMap(scene, data) {
  const profile = data.terrainProfile || !!data.riverBarrier;
  const height = makeHeight(profile);
  const blocks = data.obbs.map(b => ({...b, c: Math.cos(b.angle), s: Math.sin(b.angle), base: height(b.cx,b.cz)}));
  // Spatial buckets keep the facade/window lookup local even on dense city blocks.
  const buckets = new Map();
  const key = (x,z) => Math.floor(x/32) + 1000*Math.floor(z/32);
  for (const b of blocks) {
    const r = Math.hypot(b.hw,b.hd) + 6;
    for (let x=b.cx-r; x<=b.cx+r+32; x+=32) for (let z=b.cz-r; z<=b.cz+r+32; z+=32) {
      const id = key(x,z);
      if (!buckets.has(id)) buckets.set(id, []);
      buckets.get(id).push(b);
    }
  }
  scene.traverse(obj => {
    if (!obj.isMesh) return;
    const geo = obj.geometry;
    if (!obj.parent.name.includes('Buildings') || obj.material.name === 'Paving') {
      if (['RiverWater', 'SandBank', 'PontoonWood', 'MonumentStone'].includes(obj.material.name)) return;
      obj.geometry = drape(geo, height);
      if (['Lawn','Meadow'].includes(obj.material.name)) {
        // Cool low ground and sun-dried crests help read the relief from above.
        const pos = obj.geometry.attributes.position;
        const colors = new THREE.BufferAttribute(new Float32Array(pos.count*3), 3);
        for (let i=0; i<pos.count; i++) {
          const t = smooth(pos.getY(i)/(data.riverBarrier ? 18 : 11));
          colors.setXYZ(i, 0.74 + 0.44*t, 0.89 + 0.14*t, 1 - 0.29*t);
        }
        obj.geometry.setAttribute('color', colors);
        obj.material.vertexColors = true;
      }
      geo.dispose();
      return;
    }
    const p = geo.attributes.position;
    for (let i=0; i<p.count; i++) {
      const x=p.getX(i), z=p.getZ(i), y=p.getY(i);
      let best=25, base=height(x,z);
      for (const b of buckets.get(key(x,z)) || []) {
        const dx=x-b.cx, dz=z-b.cz;
        const d = Math.max(0, Math.abs(dx*b.c+dz*b.s)-b.hw)**2
                + Math.max(0, Math.abs(dz*b.c-dx*b.s)-b.hd)**2;
        if (d < best) { best=d; base=b.base; }
      }
      // Extend the base into the downhill side while keeping roofs level.
      p.setY(i, y < 0.4 ? Math.min(base+y, height(x,z)-0.65) : base+y);
    }
    p.needsUpdate = true;
    geo.computeBoundingBox();
    geo.computeBoundingSphere();
  });
  return height;
}

export function seat(root, height, x, z, yaw, offset=0.14, length=2.6) {
  const s=Math.sin(yaw), c=Math.cos(yaw);
  const front=height(x-s*length,z-c*length), rear=height(x+s*length,z+c*length);
  const right=height(x+c*1.45,z-s*1.45), left=height(x-c*1.45,z+s*1.45);
  const pitch = Math.atan2(front-rear,2*length);
  root.rotation.set(pitch, yaw, Math.atan((right-left)*Math.cos(pitch)/2.9), 'YXZ');
  root.position.set(x, Math.max(height(x,z), (front+rear+left+right)/4)+offset, z);
}

export function drive(unit, target, dt, height) {
  const {x,z,yaw,cfg} = unit;
  const dx=3*Math.sin(yaw), dz=3*Math.cos(yaw);
  const grade=(height(x-dx,z-dz)-height(x+dx,z+dz))/6;
  const cos=1/Math.hypot(1,grade);
  const gravity=-9.81*grade*cos;
  // Power-limited climbing, governed descents and automatic braking at zero throttle.
  const limit=target * THREE.MathUtils.clamp(1 + Math.sign(target)*gravity/6, 0.52, 1.24);
  const accel = target !== 0 && Math.sign(target)*unit.speed < Math.abs(limit)
    ? cfg.accel + Math.sign(target)*gravity : 28;
  const delta=(limit-unit.speed)*(1-Math.exp(-4.8*dt));
  unit.speed += THREE.MathUtils.clamp(delta,-accel*dt,accel*dt);
  return unit.speed * cos * dt;
}
