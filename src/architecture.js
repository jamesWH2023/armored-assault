import * as THREE from 'three';
import { masonryAtlas } from './masonry.js';

// Three shared material batches, with a footprint ID for each triangle so
// protruding ledges and columns always collapse with their own building.
class Batch {
  constructor(name, metalness, roughness) {
    this.name = name;
    this.surface = { metalness, roughness };
    this.positions = [];
    this.colors = [];
    this.uv = [];
    this.indices = [];
    this.owners = [];
  }

  face(id, corners, hex, tile) {
    const first = this.positions.length / 3;
    const { r, g, b } = tint.setHex(hex);
    const x = (tile % 4) * 256,
      y = 1024 - (tile >> 2) * 256;
    for (let i = 0; i < corners.length; i++) {
      this.positions.push(...corners[i]);
      this.colors.push(r, g, b);
      this.uv.push((x + (i === 0 || i === 3 ? 2 : 254)) / 1024, (y - (i < 2 ? 254 : 2)) / 1024);
    }
    this.indices.push(first, first + 1, first + 2);
    this.owners.push(id);
    if (corners.length === 4) {
      this.indices.push(first, first + 2, first + 3);
      this.owners.push(id);
    }
  }

  finish(map) {
    const geo = new THREE.BufferGeometry();
    geo.setIndex(this.indices);
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    geo.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ name: this.name, map, vertexColors: true, ...this.surface });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = this.name;
    mesh.castShadow = this.name !== 'Window';
    mesh.receiveShadow = true;
    mesh.userData.footprints = new Uint16Array(this.owners);
    return mesh;
  }
}

const tint = new THREE.Color();
const ivory = 0xfff2d9,
  granite = 0x817d74,
  iron = 0x48575b,
  zinc = 0x849293,
  copper = 0x468884;
const walls = [0xc78c69, 0xe5ceaa, 0xe4b475, 0xc1b59c, 0xc37c61, 0xdac7b6];
const panels = [0xb9c1bf, 0xdbc6a6, 0xdfd7cb, 0xb6c3cb, 0xc7b696];
const roofs = [0x964936, 0x586878, 0x95533e, 0x6f756d];

function styleOf(b) {
  if (b.style) return b.style;
  if (b.id.startsWith('cottage')) return 'house';
  if (b.id.startsWith('depot')) return 'works';
  if (b.id.startsWith('derzhprom')) return 'modern';
  if (b.id.startsWith('apt')) return 'flat';
  if (['khova_main', 'civic_hall', 'karazin_univ'].includes(b.id)) return 'civic';
  return 'classic';
}

export function cityBuildings(data, height, map = masonryAtlas()) {
  const mass = new Batch('Masonry', 0, 0.88);
  const glass = new Batch('Window', 0.08, 0.28);
  const trim = new Batch('Sheet metal', 0.32, 0.52);
  data.obbs.forEach((b, id) => {
    const style = styleOf(b),
      house = style === 'house',
      works = style === 'works';
    const palace = style === 'hotel',
      opera = style === 'opera',
      classical = style === 'classic' || palace || opera || style === 'civic';
    const pitched = house || works || style === 'classic' || palace;
    const base = height(b.cx, b.cz),
      floors = b.floors,
      rise = pitched ? Math.min(b.h * 0.26, b.hd * 0.36, 3.6) : 0;
    const eaves = b.h - rise,
      step = eaves / floors,
      a = b.hw,
      d = b.hd;
    const paint = opera
      ? 0xf7ddb1
      : palace
        ? 0xf3d5a4
        : works
          ? 0xb87961
          : style === 'modern'
            ? 0xd4d9d5
            : style === 'flat'
              ? panels[id % panels.length]
              : walls[id % walls.length];
    const wallTile = works || house ? 1 : classical ? 2 : 3;
    const cover = palace ? copper : works ? zinc : roofs[id % roofs.length];
    const cs = Math.cos(b.angle),
      sn = Math.sin(b.angle);
    let side = 0;
    function p(x, y, z) {
      if (side === 1) [x, z] = [z, -x];
      if (side === 2) [x, z] = [-x, -z];
      if (side === 3) [x, z] = [-z, x];
      return [b.cx + cs * x - sn * z, base + y, b.cz + sn * x + cs * z];
    }
    function face(points, color, tile = 0, layer = mass) {
      layer.face(
        id,
        points.map((v) => p(...v)),
        color,
        tile,
      );
    }
    function panel(x, y, z, w, h, color, tile = 0, layer = mass) {
      const l = x - w / 2,
        r = x + w / 2;
      face(
        [
          [l, y, z],
          [r, y, z],
          [r, y + h, z],
          [l, y + h, z],
        ],
        color,
        tile,
        layer,
      );
    }
    function box(x, y, z, w, h, depth, color, tile = 0, layer = mass) {
      const l = x - w / 2,
        r = x + w / 2,
        f = z + depth / 2,
        k = z - depth / 2,
        t = y + h;
      panel(x, y, f, w, h, color, tile, layer);
      face(
        [
          [r, y, k],
          [l, y, k],
          [l, t, k],
          [r, t, k],
        ],
        color,
        tile,
        layer,
      );
      face(
        [
          [r, y, f],
          [r, y, k],
          [r, t, k],
          [r, t, f],
        ],
        color,
        tile,
        layer,
      );
      face(
        [
          [l, y, k],
          [l, y, f],
          [l, t, f],
          [l, t, k],
        ],
        color,
        tile,
        layer,
      );
      face(
        [
          [l, t, f],
          [r, t, f],
          [r, t, k],
          [l, t, k],
        ],
        color,
        tile,
        layer,
      );
      face(
        [
          [l, y, k],
          [r, y, k],
          [r, y, f],
          [l, y, f],
        ],
        color,
        tile,
        layer,
      );
    }
    function drum(x, z, y, h, r0, r1, color, n = 12, layer = mass) {
      for (let i = 0; i < n; i++) {
        const u = (-i * 2 * Math.PI) / n,
          v = (-(i + 1) * 2 * Math.PI) / n;
        const ring = (angle, r, level) => [x + r * Math.cos(angle), level, z + r * Math.sin(angle)];
        face([ring(u, r0, y), ring(v, r0, y), ring(v, r1, y + h), ring(u, r1, y + h)], color, 0, layer);
      }
    }

    for (side = 0; side < 4; side++) {
      const half = side % 2 ? d : a,
        depth = side % 2 ? a : d;
      const bays = Math.max(3, Math.round((half * 2) / (works ? 5.6 : opera ? 5 : 3.75)));
      const w = (2 * half) / bays;
      const front = side === (d > a ? 1 : 0);
      const portico = (opera || style === 'civic') && front;
      box(0, -3, depth - 0.15, 2 * half, 0.58 + 3, 0.46, granite, 2);
      for (const sign of [-1, 1]) {
        box(sign * (half - 0.64), 0.08, depth + 0.14, 0.13, eaves, 0.14, iron, 0, trim);
      }
      for (let j = 0; j < bays; j++) {
        const x = -half + (j + 0.5) * w;
        const entrance = front && j === Math.floor(bays / 2);
        for (let f = 0; f < floors; f++) {
          const ground = !f,
            y = f * step;
          const shop = ground && classical;
          const balcony = style === 'flat' && f > 0 && j % 4 === 1 && half > 10;
          const accent = style === 'flat' && (j === 1 || j === bays - 2);
          const wall = accent ? (id % 2 ? 0x9e6247 : 0x6d858c) : paint;
          panel(x, y, depth, w, step, wall, shop ? 2 : wallTile);
          if (portico && Math.abs(x) < (opera ? w * 4 : half * 0.76) && f > 0) {
            if (f === 1) panel(x, y + 0.4, depth + 0.06, w * 0.72, eaves - step - 2, ivory, 12, glass);
            continue;
          }
          const gate = works && ground && j % 2 === 1;
          if (works && ground && !gate && !entrance) continue;
          const tall = entrance && ground;
          const tile = gate ? 14 : tall ? 13 : works ? 11 : shop ? 10 : (j * 3 + id + 7 * f) % 5 < 2 ? 9 : 8;
          const ww = w * (gate ? 0.86 : shop || style === 'modern' || works ? 0.8 : house ? 0.46 : 0.56);
          const wh = step * (gate || tall ? 0.91 : shop ? 0.74 : works ? 0.43 : 0.57);
          const sill = y + (gate || tall ? 0.08 : shop ? 0.37 : step * 0.25);
          panel(x, sill, depth + 0.047, ww, wh, 0xffffff, tile, glass);
          if (classical || house) {
            box(x, sill - 0.11, depth + 0.12, ww + 0.27, 0.13, 0.32, ivory);
            if (!ground && (f === 1 || palace)) box(x, sill + wh, depth + 0.11, ww + 0.32, 0.16, 0.31, ivory);
          }
          if (balcony || tall || (shop && j % 3 === 0)) {
            const tone = id % 2 ? 0x59796e : 0xa24a37;
            box(x, balcony ? y + 0.08 : y + wh + 0.17, depth + 0.56, w * 0.92, 0.16, 1.25, balcony ? ivory : tone);
            if (balcony) {
              box(x, y + 0.25, depth + 1.12, w * 0.9, 0.77, 0.14, wall, 3);
              box(x, y + 1.03, depth + 1.12, w * 0.91, 0.095, 0.17, iron, 0, trim);
              for (const k of [-1, 1]) box(x + k * w * 0.43, y + 0.22, depth + 0.55, 0.1, 0.8, 1.1, wall);
            } else if (shop && !tall) {
              for (let k = -2; k <= 2; k++)
                panel(x + k * w * 0.17, y + wh + 0.05, depth + 1.2, w * 0.09, 0.27, ivory);
            }
          }
        }
        if (classical && (j === 0 || j === bays - 1 || j % 4 === 2)) {
          box(x + (j === bays - 1 ? 1 : -1) * (w / 2 - 0.18), 0.45, depth + 0.07, 0.36, eaves - 0.45, 0.21, ivory, 2);
        }
      }
      if (classical || style === 'modern') {
        for (const y of [step, eaves - 0.78]) box(0, y, depth + 0.13, half * 2 + 0.26, 0.22, 0.42, ivory);
      }
      if (works || style === 'modern') {
        for (let j = 0; j <= bays; j++)
          box(-half + w * j, 0.08, depth + 0.06, 0.25, eaves, 0.3, works ? granite : ivory);
      }
      if (portico) {
        const span = opera ? w * 4 : half * 0.76;
        for (let j = 0; j < 4; j++)
          box(0, j * 0.14, depth + 1, 2 * span + 3 - j * 0.4, 0.15, 4.2 - j * 0.36, granite);
        const cols = opera ? 9 : 7;
        for (let j = 0; j < cols; j++) {
          const x = ((j / (cols - 1)) * 2 - 1) * span;
          box(x, 0.48, depth + 1.84, 1.44, 0.72, 1.44, ivory);
          drum(x, depth + 1.84, 1.2, eaves - 2.6, 0.59, 0.47, ivory);
          box(x, eaves - 1.4, depth + 1.84, 1.38, 0.68, 1.38, ivory);
        }
        box(0, eaves - 0.72, depth + 1, span * 2 + 3, 1.25, 3.58, ivory, 2);
        box(0, eaves + 0.48, depth + 1, span * 2 + 3.5, 0.26, 4, granite);
        if (opera) {
          face(
            [
              [-span - 1, eaves + 0.7, depth + 2.64],
              [span + 1, eaves + 0.7, depth + 2.64],
              [0, eaves + 4.3, depth + 1],
            ],
            ivory,
          );
          for (const sign of [-1, 1]) {
            const slope = [
              [0, eaves + 4.35, depth + 1.15],
              [sign * (span + 1.5), eaves + 0.65, depth + 2.9],
              [sign * (span + 1.5), eaves + 0.65, depth - 4],
              [0, eaves + 4.35, depth - 4],
            ];
            face(sign > 0 ? slope : slope.reverse(), copper, 5, trim);
          }
        }
      }
    }
    side = 0;
    box(0, eaves - 0.24, 0, 2 * a + 0.86, 0.36, 2 * d + 0.86, classical ? ivory : granite);
    if (pitched) {
      for (const sign of [-1, 1]) {
        // Subdivide roof slopes so panel seams keep their scale and individual sections can break.
        const count = Math.ceil((2 * a + 1.1) / 6);
        for (let j = 0; j < count; j++) {
          const left = -a - 0.55 + ((2 * a + 1.1) * j) / count,
            right = left + (2 * a + 1.1) / count;
          const slope = [
            [left, eaves + 0.13, sign * (d + 0.6)],
            [right, eaves + 0.13, sign * (d + 0.6)],
            [right, b.h, 0],
            [left, b.h, 0],
          ];
          face(sign > 0 ? slope : slope.reverse(), cover, house ? 4 : 5, trim);
        }
        const gable = [
          [sign * a, eaves, d],
          [sign * a, eaves, -d],
          [sign * a, b.h, 0],
        ];
        face(sign > 0 ? gable : gable.reverse(), paint, wallTile);
      }
      box(0, b.h - 0.06, 0, 2 * a + 1.21, 0.24, 0.4, cover, 0, trim);
      box(-a * 0.6, b.h - rise * 0.6, d * 0.4, 1.18, 1.67 + rise * 0.31, 0.93, works ? granite : 0x94543b, 1);
      if (works) {
        for (let j = -1; j <= 1; j++) box(j * a * 0.53, b.h - 0.65, 0, a * 0.32, 1.2, 3, iron, 11, glass);
        drum(a * 0.71, -d * 0.62, b.h - rise, 12, 1.16, 0.81, 0xb5573b);
        for (const y of [6, 9]) drum(a * 0.71, -d * 0.62, b.h - rise + y, 1.15, 1.01, 0.98, ivory);
        drum(a * 0.71, -d * 0.62, b.h - rise + 12, 0.4, 0.87, 0.55, iron);
      }
      if (palace) {
        const x = -a + 5,
          z = d - 4;
        drum(x, z, eaves, 4.6, 5.2, 5.2, ivory, 24);
        for (let j = 0; j < 12; j++) {
          const mid = (-j * Math.PI) / 6;
          const v = (ang, y) => [x + 5.3 * Math.cos(ang), y, z + 5.3 * Math.sin(ang)];
          const hi = eaves + 4.33,
            lo = eaves + 0.45;
          face([v(mid + 0.163, lo), v(mid - 0.163, lo), v(mid - 0.163, hi), v(mid + 0.163, hi)], ivory, 12, glass);
        }
        drum(x, z, eaves + 4.6, 0.4, 5.7, 5.7, granite, 24);
        for (let i = 0; i < 8; i++) {
          const r = (i) => 5.5 * Math.cos((Math.PI * i) / 16);
          drum(x, z, eaves + 5 + i * 0.8, 0.81, r(i), r(i + 1), copper, 24, trim);
        }
        drum(x, z, eaves + 11, 3.5, 0.37, 0.04, 0xffce79, 10, trim);
      }
    } else {
      const nx = Math.ceil(a / 5),
        nz = Math.ceil(d / 5);
      for (let i = 0; i < nx; i++)
        for (let j = 0; j < nz; j++) {
          const x = -a + (i * 2 * a) / nx,
            z = -d + (j * 2 * d) / nz;
          face(
            [
              [x, eaves + 0.14, z],
              [x, eaves + 0.14, z + (2 * d) / nz],
              [x + (2 * a) / nx, eaves + 0.14, z + (2 * d) / nz],
              [x + (2 * a) / nx, eaves + 0.14, z],
            ],
            0x736f69,
            6,
          );
        }
      for (const k of [-1, 1]) {
        box(0, eaves, k * d, a * 2 + 0.52, 0.59, 0.31, ivory);
        box(k * a, eaves, 0, 0.31, 0.59, d * 2, ivory);
      }
      box(-a * 0.45, eaves, 0, 5, 2.1, 4, paint, 3);
      box(-a * 0.45, eaves + 2, 0, 5.37, 0.32, 4.44, iron, 0, trim);
      box(0.16 * a, eaves + 0.15, 0, a, 0.42, 0.74, zinc, 0, trim);
      for (let k = -1; k <= 1; k++) {
        box(a * 0.53, eaves + 0.18, d * k * 0.49, 2.4, 1.23, 1.79, zinc, 15, trim);
        box(a * 0.53, eaves + 1.4, d * k * 0.49, 2.48, 0.1, 1.87, 0xc9cbbe, 0, trim);
      }
      if (opera || style === 'modern') {
        box(0, eaves + 0.17, -d * 0.32, 1.14 * a, 3.7, d * 0.85, paint, 2);
        box(0, eaves + 3.8, -d * 0.32, 1.18 * a, 0.34, d * 0.87, copper, 5, trim);
      }
    }
  });
  const group = new THREE.Group();
  group.name = 'Buildings';
  for (const batch of [mass, glass, trim]) if (batch.indices.length) group.add(batch.finish(map));
  return group;
}
