import { seat } from './terrain.js';
import * as THREE from 'three';

/**
 * High-Craft Botanical Vegetation System (Refined Pass)
 *
 * Features:
 * - High-resolution (512px bark / 1024px alpha-cutout leaf & needle clusters) procedural botanical textures:
 *     * Wuhan: Mottled exfoliating London Plane bark, Camphor bark, lobed plane leaves, glossy ovate camphor leaves, osmanthus clusters
 *     * Kyiv:  Reddish-amber flaky upper Scots Pine bark, papery white Silver Birch bark with dark lenticels,
 *              radiating pine-needle fascicle whorls, drooping birch twigs, spruce fronds
 * - Curved multi-segment spline trunks with flared root buttresses & organic secondary/tertiary branching
 * - 3 distinct botanical tree species per biome (eliminates repetitive silhouettes!)
 * - Lobe-smoothed spherical normals + warm Canopy AO + GPU subsurface translucency (sunlit foliage glow, zero black shadows!)
 * - Two-frequency GPU wind animation (slow bough sway + subtle leaf-tip flutter)
 * - Alpha-tested dappled leaf shadows on desktop GPU + adaptive mobile LOD (still only ~8 InstancedMesh draw calls!)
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

function clamp01(v) {
  return Math.max(0, Math.min(1, v));
}

// ==================== 1. HIGH-RES BOTANICAL BARK TEXTURES (512x512) ====================
function createBarkTexture(kind = 'plane') {
  const w = 512;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  const rng = mulberry32(kind === 'birch' ? 30301 : kind === 'pine' ? 50507 : kind === 'camphor' ? 70709 : 104729);

  if (kind === 'birch') {
    // Authentic papery white Silver Birch with horizontal dark lenticels & fissured dark-gray base
    const bg = ctx.createLinearGradient(0, h, 0, 0);
    bg.addColorStop(0, '#504b43');
    bg.addColorStop(0.18, '#b9b4aa');
    bg.addColorStop(0.30, '#e8e5dc');
    bg.addColorStop(1.0, '#f3f1ea');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Subtle papery horizontal peel bands
    for (let i = 0; i < 65; i++) {
      ctx.fillStyle = rng() < 0.5 ? 'rgba(210, 200, 184, 0.35)' : 'rgba(255, 253, 248, 0.35)';
      ctx.fillRect(0, rng() * h, w, 4 + rng() * 12);
    }
    // Crisp dark horizontal lenticel dashes & knot scars
    for (let i = 0; i < 290; i++) {
      const x = rng() * w;
      const y = rng() * h;
      const lw = 14 + rng() * 52;
      const lh = 1.5 + rng() * 4.5;
      ctx.fillStyle = rng() < 0.72 ? 'rgba(38, 35, 31, 0.78)' : 'rgba(116, 104, 90, 0.52)';
      ctx.fillRect(x, y, lw, lh);
    }
    // Dark diamond bark cracks near root base
    ctx.fillStyle = 'rgba(28, 25, 22, 0.85)';
    for (let i = 0; i < 42; i++) {
      const x = rng() * w;
      const y = h * (0.76 + rng() * 0.24);
      ctx.fillRect(x, y, 6 + rng() * 14, 18 + rng() * 48);
    }
  } else if (kind === 'pine') {
    // Authentic Pinus sylvestris (Scots Pine): deep fissured brown lower bark -> warm terracotta-amber upper plates
    const bg = ctx.createLinearGradient(0, h, 0, 0);
    bg.addColorStop(0, '#5a3f2d');
    bg.addColorStop(0.42, '#7d4d32');
    bg.addColorStop(0.75, '#a8643e');
    bg.addColorStop(1.0, '#bf7a4b');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    for (let i = 0; i < 360; i++) {
      const x = rng() * w;
      const y = rng() * h;
      const pw = 5 + rng() * 16;
      const ph = 24 + rng() * 90;
      const s = rng();
      ctx.fillStyle = s < 0.35
        ? 'rgba(52, 31, 20, 0.52)'
        : s < 0.7
          ? 'rgba(182, 114, 68, 0.42)'
          : 'rgba(210, 146, 94, 0.34)';
      ctx.fillRect(x, y, pw, ph);
    }
    ctx.strokeStyle = 'rgba(34, 20, 12, 0.62)';
    ctx.lineWidth = 2.0;
    for (let i = 0; i < 120; i++) {
      let x = rng() * w;
      let y = rng() * h;
      ctx.beginPath();
      ctx.moveTo(x, y);
      for (let s = 0; s < 5; s++) {
        x += (rng() - 0.5) * 5;
        y += 16 + rng() * 20;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  } else if (kind === 'plane') {
    // Authentic Wuhan London Plane (法国梧桐): characteristic exfoliating mottled olive-cream-taupe camouflage bark!
    ctx.fillStyle = '#8b8372';
    ctx.fillRect(0, 0, w, h);
    const patchCols = ['#a9a28c', '#746c5c', '#c2baa0', '#6a6f59', '#998f7a'];
    for (let i = 0; i < 140; i++) {
      ctx.fillStyle = patchCols[i % patchCols.length];
      ctx.globalAlpha = 0.68;
      ctx.beginPath();
      const px = rng() * w;
      const py = rng() * h;
      ctx.ellipse(px, py, 14 + rng() * 34, 26 + rng() * 68, (rng() - 0.5) * 0.4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1.0;
    ctx.strokeStyle = 'rgba(56, 48, 38, 0.35)';
    ctx.lineWidth = 1.6;
    for (let i = 0; i < 80; i++) {
      let x = rng() * w;
      let y = rng() * h;
      ctx.beginPath();
      ctx.moveTo(x, y);
      for (let s = 0; s < 4; s++) {
        x += (rng() - 0.5) * 6;
        y += 18 + rng() * 24;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  } else {
    // Camphor / Osmanthus warm fissured gray-brown bark
    ctx.fillStyle = '#736555';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 320; i++) {
      ctx.fillStyle = rng() < 0.45 ? 'rgba(54, 44, 34, 0.48)' : 'rgba(138, 125, 106, 0.42)';
      ctx.fillRect(rng() * w, rng() * h, 4 + rng() * 10, 26 + rng() * 88);
    }
    ctx.strokeStyle = 'rgba(38, 30, 22, 0.52)';
    ctx.lineWidth = 1.8;
    for (let i = 0; i < 110; i++) {
      let x = rng() * w;
      let y = rng() * h;
      ctx.beginPath();
      ctx.moveTo(x, y);
      for (let s = 0; s < 5; s++) {
        x += (rng() - 0.5) * 4;
        y += 14 + rng() * 20;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 2.0);
  tex.anisotropy = 4;
  return tex;
}

// ==================== 2. ULTRA-CRISP 1024x1024 BOTANICAL LEAF & NEEDLE SHEETS ====================
function drawFineLeaf(ctx, x, y, len, wid, angle, baseHex, tipHex, shape = 'ovate') {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);

  const grad = ctx.createLinearGradient(0, 0, len, 0);
  grad.addColorStop(0, baseHex);
  grad.addColorStop(0.65, tipHex);
  grad.addColorStop(1, tipHex);
  ctx.fillStyle = grad;

  ctx.beginPath();
  if (shape === 'maple') {
    // 5-pointed palmate London Plane / Sycamore leaf silhouette
    ctx.moveTo(0, 0);
    ctx.lineTo(len * 0.24, -wid * 0.72);
    ctx.lineTo(len * 0.36, -wid * 0.42);
    ctx.lineTo(len * 0.62, -wid * 0.92);
    ctx.lineTo(len * 0.68, -wid * 0.38);
    ctx.lineTo(len, 0);
    ctx.lineTo(len * 0.68, wid * 0.38);
    ctx.lineTo(len * 0.62, wid * 0.92);
    ctx.lineTo(len * 0.36, wid * 0.42);
    ctx.lineTo(len * 0.24, wid * 0.72);
  } else if (shape === 'birch') {
    // Delicate triangular-ovate serrated Silver Birch leaf
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(len * 0.22, -wid * 0.88, len * 0.48, -wid * 0.62);
    ctx.lineTo(len * 0.65, -wid * 0.44);
    ctx.lineTo(len, 0);
    ctx.lineTo(len * 0.65, wid * 0.44);
    ctx.lineTo(len * 0.48, wid * 0.62);
    ctx.quadraticCurveTo(len * 0.22, wid * 0.88, 0, 0);
  } else {
    // Glossy elliptical Camphor / Boxwood leaf
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(len * 0.28, -wid * 0.84, len * 0.72, -wid * 0.64, len, 0);
    ctx.bezierCurveTo(len * 0.72, wid * 0.64, len * 0.28, wid * 0.84, 0, 0);
  }
  ctx.closePath();
  ctx.fill();

  // Crisp subtle margin + translucent sunlit midrib & lateral veins
  ctx.strokeStyle = 'rgba(20, 40, 16, 0.22)';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  ctx.strokeStyle = 'rgba(230, 248, 178, 0.36)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(len * 0.06, 0);
  ctx.lineTo(len * 0.84, 0);
  if (len > 48) {
    ctx.moveTo(len * 0.32, 0);
    ctx.lineTo(len * 0.56, -wid * 0.34);
    ctx.moveTo(len * 0.32, 0);
    ctx.lineTo(len * 0.56, wid * 0.34);
  }
  ctx.stroke();

  ctx.restore();
}

/**
 * Draws a photorealistic pine-needle whorl (fan of crisp needles radiating from a woody shoot).
 */
function drawPineNeedleWhorl(ctx, x, y, radius, baseAngle, pal, rng) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(baseAngle);
  const needles = 14 + Math.floor(rng() * 8);
  for (let i = 0; i < needles; i++) {
    const a = (i / (needles - 1) - 0.5) * Math.PI * 1.45 + (rng() - 0.5) * 0.12;
    const nl = radius * (0.68 + rng() * 0.42);
    const p = pal[i % pal.length];
    const grad = ctx.createLinearGradient(0, 0, Math.cos(a) * nl, Math.sin(a) * nl);
    grad.addColorStop(0, p[0]);
    grad.addColorStop(1, p[1]);
    ctx.strokeStyle = grad;
    ctx.lineWidth = 3.2 + rng() * 1.8;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(
      Math.cos(a) * nl * 0.5 + (rng() - 0.5) * 5,
      Math.sin(a) * nl * 0.5 + (rng() - 0.5) * 5,
      Math.cos(a) * nl,
      Math.sin(a) * nl,
    );
    ctx.stroke();
  }
  ctx.restore();
}

function createLeafClusterTexture(style = 'plane', texSize = 1024) {
  const size = texSize;
  const s = size / 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, size, size);

  const seedMap = { plane: 7717, camphor: 9133, osmanthus: 5521, pine: 6181, spruce: 3347, birch: 8291, hedge: 4421 };
  const rng = mulberry32(seedMap[style] || 7717);
  const cx = size * 0.5;
  const cy = size * 0.53;

  // Fine branching woody sub-twigs inside every leaf cluster
  ctx.strokeStyle = style === 'pine' || style === 'spruce' ? '#6d4a30' : style === 'birch' ? '#7a6f62' : '#584838';
  ctx.lineCap = 'round';
  const twigCount = style === 'pine' || style === 'spruce' ? 9 : 11;
  const twigPts = [];
  for (let i = 0; i < twigCount; i++) {
    const ang = -Math.PI * 0.5 + (i / (twigCount - 1) - 0.5) * Math.PI * 1.65 + (rng() - 0.5) * 0.2;
    const len = size * (0.24 + rng() * 0.16);
    const tx = cx + Math.cos(ang) * len;
    const ty = cy + Math.sin(ang) * len;
    const mx = cx + Math.cos(ang) * len * 0.5 + (rng() - 0.5) * 28 * s;
    const my = cy + Math.sin(ang) * len * 0.5 + (rng() - 0.5) * 24 * s;
    ctx.lineWidth = (style === 'birch' ? 2.6 : 4.2) * s;
    ctx.beginPath();
    ctx.moveTo(cx, cy + 20 * s);
    ctx.quadraticCurveTo(mx, my, tx, ty);
    ctx.stroke();
    twigPts.push({ x: mx, y: my, ang });
    twigPts.push({ x: tx, y: ty, ang });
  }

  // Sunlit, vivid, natural sRGB-calibrated palettes (never crushed black!)
  const palettes = {
    plane: [
      ['#3e7334', '#6eab49'],
      ['#4b853c', '#82be54'],
      ['#34632d', '#5c9640'],
      ['#5b9442', '#99cf60'],
    ],
    camphor: [
      ['#2f6332', '#559648'],
      ['#3a753a', '#68ab54'],
      ['#28572c', '#48853e'],
      ['#4b8942', '#7fc05f'],
    ],
    osmanthus: [
      ['#4a7d38', '#83b853'],
      ['#5c8f40', '#9ece60'],
      ['#3d6e32', '#6ea348'],
      ['#729c42', '#bdd96c'],
    ],
    // Bright sunlit Scots Pine & Spruce needles (calibrated so Canopy AO stays lush evergreen, never black!)
    pine: [
      ['#2b5830', '#4d8746'],
      ['#346837', '#5e9b52'],
      ['#234c29', '#41763d'],
      ['#437a40', '#77b25f'],
    ],
    spruce: [
      ['#255233', '#448250'],
      ['#2e613c', '#53945d'],
      ['#1e462c', '#397045'],
      ['#3b7346', '#67a96a'],
    ],
    birch: [
      ['#568234', '#98c454'],
      ['#6b943a', '#b8d95e'],
      ['#47722e', '#82b048'],
      ['#8ba23c', '#d9df66'],
    ],
    hedge: [
      ['#306430', '#5b9a47'],
      ['#3c7538', '#6eb052'],
      ['#275528', '#4d873e'],
      ['#4e893f', '#87c55d'],
    ],
  };

  const pal = palettes[style] || palettes.plane;

  if (style === 'pine' || style === 'spruce') {
    // Rich overlapping pine/spruce needle fascicle whorls along every branchlet!
    for (let i = 0; i < 42; i++) {
      const r = Math.pow(rng(), 0.7) * size * 0.31;
      const a = rng() * Math.PI * 2;
      drawPineNeedleWhorl(ctx, cx + Math.cos(a) * r, cy + Math.sin(a) * r, (46 + rng() * 24) * s, a, pal.slice(0, 2), rng);
    }
    for (let i = 0; i < 58; i++) {
      const tp = twigPts[i % twigPts.length];
      const lx = tp.x + (rng() - 0.5) * 78 * s;
      const ly = tp.y + (rng() - 0.5) * 78 * s;
      const outA = Math.atan2(ly - cy, lx - cx);
      drawPineNeedleWhorl(ctx, lx, ly, (38 + rng() * 24) * s, outA, pal.slice(1), rng);
    }
  } else {
    const shape = style === 'plane' ? 'maple' : style === 'birch' ? 'birch' : 'ovate';
    const baseLen = style === 'plane' ? 44 : style === 'birch' ? 30 : style === 'hedge' ? 30 : 38;
    const widRatio = style === 'plane' ? 0.68 : style === 'birch' ? 0.56 : 0.46;

    // Layer 1: Inner shaded leaves
    for (let i = 0; i < 95; i++) {
      const r = Math.pow(rng(), 0.68) * size * 0.34;
      const a = rng() * Math.PI * 2;
      const l = (baseLen + rng() * 22) * s;
      const p = pal[i % 2];
      drawFineLeaf(ctx, cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.94, l, l * widRatio, a + (rng() - 0.5) * 0.9, p[0], p[1], shape);
    }
    // Layer 2: Outer & twig-tip sunlit serrated leaves
    for (let i = 0; i < 135; i++) {
      const tp = twigPts[i % twigPts.length];
      const lx = tp.x + (rng() - 0.5) * 78 * s;
      const ly = tp.y + (rng() - 0.5) * 74 * s;
      const outA = Math.atan2(ly - cy, lx - cx) + (rng() - 0.5) * 0.95;
      const l = (baseLen * 0.85 + rng() * 20) * s;
      const p = pal[1 + (i % (pal.length - 1))];
      drawFineLeaf(ctx, lx, ly, l, l * widRatio, outA, p[0], p[1], shape);
    }
    // Subtle golden-cream osmanthus blossom accents
    if (style === 'osmanthus') {
      ctx.fillStyle = 'rgba(248, 224, 128, 0.78)';
      for (let i = 0; i < 65; i++) {
        const a = rng() * Math.PI * 2;
        const r = Math.pow(rng(), 0.7) * size * 0.36;
        ctx.beginPath();
        ctx.arc(cx + Math.cos(a) * r, cy + Math.sin(a) * r, (2.2 + rng() * 2.2) * s, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

function createGroundShadowTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(12, 22, 14, 0.42)');
  g.addColorStop(0.55, 'rgba(14, 24, 16, 0.20)');
  g.addColorStop(1, 'rgba(14, 24, 16, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(canvas);
}

// ==================== 3. CURVED SPLINE BRANCHING & LEAF CARD BUILDERS ====================
function mergeSimpleGeos(geos) {
  let totalVerts = 0;
  let totalIdx = 0;
  const hasColor = geos.every((g) => g.attributes.color);

  for (const g of geos) {
    totalVerts += g.attributes.position.count;
    totalIdx += g.index ? g.index.count : g.attributes.position.count;
  }

  const pos = new Float32Array(totalVerts * 3);
  const norm = new Float32Array(totalVerts * 3);
  const uv = new Float32Array(totalVerts * 2);
  const col = hasColor ? new Float32Array(totalVerts * 3) : null;
  const idx = new Uint32Array(totalIdx);

  let vOff = 0;
  let iOff = 0;
  for (const g of geos) {
    const p = g.attributes.position;
    const n = g.attributes.normal;
    const u = g.attributes.uv;
    const c = g.attributes.color;
    const count = p.count;

    pos.set(p.array, vOff * 3);
    norm.set(n.array, vOff * 3);
    uv.set(u.array, vOff * 2);
    if (hasColor && c) col.set(c.array, vOff * 3);

    if (g.index) {
      const gi = g.index.array;
      for (let k = 0; k < gi.length; k++) idx[iOff + k] = gi[k] + vOff;
      iOff += gi.length;
    } else {
      for (let k = 0; k < count; k++) idx[iOff + k] = vOff + k;
      iOff += count;
    }
    vOff += count;
    g.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  if (hasColor) merged.setAttribute('color', new THREE.BufferAttribute(col, 3));
  merged.setIndex(new THREE.BufferAttribute(idx, 1));
  return merged;
}

/**
 * Builds a smooth tapered organic spline branch tube through control points (eliminates rigid straight-cylinder joints!).
 */
function buildCurvedBranch(points, rStart, rEnd, radialSegs = 7, tubularSegs = 6) {
  const curve = new THREE.CatmullRomCurve3(points);
  const frames = curve.computeFrenetFrames(tubularSegs, false);

  const verts = [];
  const norms = [];
  const uvs = [];
  const indices = [];

  const pt = new THREE.Vector3();
  const n = new THREE.Vector3();

  for (let i = 0; i <= tubularSegs; i++) {
    const t = i / tubularSegs;
    curve.getPointAt(t, pt);
    // Slight natural root flare at t < 0.12 if starting near ground
    const flare = points[0].y < 0.15 && t < 0.18 ? 1 + (1 - t / 0.18) * 0.42 : 1.0;
    const rad = (rStart + (rEnd - rStart) * t) * flare;

    const N = frames.normals[i];
    const B = frames.binormals[i];

    for (let j = 0; j <= radialSegs; j++) {
      const u = j / radialSegs;
      const ang = u * Math.PI * 2;
      // Subtle root buttress fluting near ground
      const flute = points[0].y < 0.15 && t < 0.22 ? 1 + Math.sin(ang * 4) * 0.14 * (1 - t / 0.22) : 1.0;
      const cos = Math.cos(ang);
      const sin = Math.sin(ang);
      n.set(
        cos * N.x + sin * B.x,
        cos * N.y + sin * B.y,
        cos * N.z + sin * B.z,
      ).normalize();

      verts.push(pt.x + n.x * rad * flute, pt.y + n.y * rad * flute, pt.z + n.z * rad * flute);
      norms.push(n.x, n.y, n.z);
      uvs.push(u, t);
    }
  }

  const row = radialSegs + 1;
  for (let i = 0; i < tubularSegs; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = i * row + j;
      const b = (i + 1) * row + j;
      const c = (i + 1) * row + (j + 1);
      const d = i * row + (j + 1);
      indices.push(a, b, d, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(norms, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

/**
 * Builds one gently cupped botanical leaf-cluster card with lobe-smoothed outward normals
 * and rich, lifted Canopy Ambient Occlusion vertex colors (lush sunlit tips, softly shaded interior).
 */
function buildLeafCard(center, cardSize, rotEuler, lobeCenter, crownCenter, crownRadius, rng, segs = 2) {
  const geo = new THREE.PlaneGeometry(cardSize, cardSize, segs, segs);
  const pos = geo.attributes.position;
  if (segs > 1) {
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i) / (cardSize * 0.5);
      const vy = pos.getY(i) / (cardSize * 0.5);
      const cup = -(vx * vx + vy * vy) * cardSize * 0.16;
      pos.setZ(i, cup);
    }
  }

  const m = new THREE.Matrix4().makeRotationFromEuler(rotEuler);
  m.setPosition(center);
  geo.applyMatrix4(m);

  const norm = geo.attributes.normal;
  const col = new Float32Array(pos.count * 3);
  const v = new THREE.Vector3();
  const nLobe = new THREE.Vector3();
  const nCrown = new THREE.Vector3();
  const warmShift = (rng() - 0.5) * 0.08;

  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    nLobe.subVectors(v, lobeCenter).normalize();
    nCrown.subVectors(v, crownCenter).normalize();
    nLobe.multiplyScalar(0.55).addScaledVector(nCrown, 0.45);
    nLobe.y = Math.max(-0.08, nLobe.y + 0.40);
    nLobe.normalize();
    norm.setXYZ(i, nLobe.x, nLobe.y, nLobe.z);

    // Lifted botanical AO: rich forest shade inside (0.64) -> bright sunlit outer canopy (1.16)
    const distNorm = clamp01(v.distanceTo(crownCenter) / Math.max(crownRadius, 0.1));
    const heightNorm = clamp01((v.y - (crownCenter.y - crownRadius * 0.85)) / (crownRadius * 1.75));
    const ao = 0.64 + distNorm * 0.28 + heightNorm * 0.24;
    col[i * 3 + 0] = clamp01(ao * (1.0 + warmShift));
    col[i * 3 + 1] = clamp01(ao * (1.02 + warmShift * 0.35));
    col[i * 3 + 2] = clamp01(ao * (0.96 - warmShift * 0.45));
  }

  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return geo;
}

// ==================== 4. MULTI-SPECIES BOTANICAL TREE PROTOTYPES ====================
/**
 * Broadleaf tree builder (Plane / Camphor / Osmanthus / Silver Birch) with curved spline boughs & tertiary forks.
 */
function buildBroadleafPrototype(species = 'plane', cardSegs = 2) {
  const seedMap = { plane: 314159, camphor: 271828, osmanthus: 161803, birch: 891234 };
  const rng = mulberry32(seedMap[species] || 314159);

  const trunkParts = [];
  const leafParts = [];

  const isPlane = species === 'plane';
  const isBirch = species === 'birch';
  const isCamphor = species === 'camphor';

  const trunkH = isPlane ? 3.25 : isBirch ? 3.1 : isCamphor ? 2.6 : 2.15;
  const baseR = isPlane ? 0.33 : isBirch ? 0.18 : isCamphor ? 0.27 : 0.20;
  const forkR = baseR * 0.60;

  // Gracefully curving main trunk
  const leanX = (rng() - 0.5) * 0.35;
  const leanZ = (rng() - 0.5) * 0.35;
  const forkPt = new THREE.Vector3(leanX, trunkH, leanZ);
  trunkParts.push(
    buildCurvedBranch(
      [
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(leanX * 0.35, trunkH * 0.38, leanZ * 0.35),
        new THREE.Vector3(leanX * 0.78, trunkH * 0.74, leanZ * 0.78),
        forkPt,
      ],
      baseR,
      forkR,
      7,
      6,
    ),
  );

  const boughCount = isPlane ? 4 : isCamphor ? 4 : 3;
  const lobes = [];

  // Central upward leader bough
  const apexH = isPlane ? 3.65 : isBirch ? 3.7 : isCamphor ? 3.2 : 2.55;
  const apexPt = forkPt.clone().add(new THREE.Vector3((rng() - 0.5) * 0.5, apexH, (rng() - 0.5) * 0.5));
  trunkParts.push(
    buildCurvedBranch(
      [
        forkPt,
        forkPt.clone().lerp(apexPt, 0.45).add(new THREE.Vector3(0.14, 0.1, -0.1)),
        forkPt.clone().lerp(apexPt, 0.82),
      ],
      forkR * 0.76,
      forkR * 0.22,
      5,
      4,
    ),
  );
  lobes.push({ center: apexPt, radius: isPlane ? 2.25 : isBirch ? 1.75 : 1.85 });

  // Sweeping arched primary boughs + forked secondary limbs
  for (let i = 0; i < boughCount; i++) {
    const az = (i / boughCount) * Math.PI * 2 + (rng() - 0.5) * 0.45;
    const spread = isPlane ? 2.4 + rng() * 0.7 : isBirch ? 1.55 + rng() * 0.55 : isCamphor ? 2.0 + rng() * 0.5 : 1.55 + rng() * 0.4;
    const rise = isPlane ? 2.05 + rng() * 0.75 : isBirch ? 2.45 + rng() * 0.7 : 1.7 + rng() * 0.65;

    const mid = new THREE.Vector3(
      forkPt.x + Math.cos(az) * spread * 0.52,
      forkPt.y + rise * 0.62,
      forkPt.z + Math.sin(az) * spread * 0.52,
    );
    const tip = new THREE.Vector3(
      forkPt.x + Math.cos(az) * spread,
      forkPt.y + rise * (isBirch ? 0.88 : 1.0), // Birches droop gently at outer tips!
      forkPt.z + Math.sin(az) * spread,
    );

    trunkParts.push(buildCurvedBranch([forkPt, mid, tip], forkR * 0.78, forkR * 0.24, 5, 4));
    lobes.push({ center: tip.clone().add(new THREE.Vector3(0, isBirch ? 0.15 : 0.48, 0)), radius: isPlane ? 1.95 : isBirch ? 1.48 : 1.62 });

    // Secondary forked limb splitting outward & upward
    const subAz = az + (i % 2 === 0 ? 0.68 : -0.68);
    const subTip = new THREE.Vector3(
      mid.x + Math.cos(subAz) * spread * 0.62,
      mid.y + rise * 0.62,
      mid.z + Math.sin(subAz) * spread * 0.62,
    );
    trunkParts.push(buildCurvedBranch([mid, mid.clone().lerp(subTip, 0.55).add(new THREE.Vector3(0, 0.22, 0)), subTip], forkR * 0.42, forkR * 0.13, 4, 3));
    lobes.push({ center: subTip.clone().add(new THREE.Vector3(0, 0.22, 0)), radius: isPlane ? 1.55 : 1.25 });
  }

  const crownCenter = new THREE.Vector3(leanX, trunkH + (isPlane ? 2.5 : 2.1), leanZ);
  const crownRadius = isPlane ? 3.85 : isBirch ? 3.1 : 3.15;

  for (const lobe of lobes) {
    const cardsInLobe = isPlane ? 6 : 5;
    for (let k = 0; k < cardsInLobe; k++) {
      const phi = Math.acos(1 - 2 * ((k + 0.5) / cardsInLobe));
      const theta = k * 2.39996 + rng() * 0.9;
      const dist = lobe.radius * (0.26 + rng() * 0.44);
      const pos = new THREE.Vector3(
        lobe.center.x + Math.sin(phi) * Math.cos(theta) * dist,
        lobe.center.y + Math.cos(phi) * dist * (isBirch ? 0.92 : 0.70),
        lobe.center.z + Math.sin(phi) * Math.sin(theta) * dist,
      );
      const cardSize = lobe.radius * (1.28 + rng() * 0.34);
      const tiltX = k % 2 === 0
        ? -Math.PI * 0.5 + (rng() - 0.5) * 0.68
        : (rng() - 0.5) * 0.95;
      const rot = new THREE.Euler(tiltX, rng() * Math.PI * 2, (rng() - 0.5) * 0.5, 'YXZ');
      leafParts.push(buildLeafCard(pos, cardSize, rot, lobe.center, crownCenter, crownRadius, rng, cardSegs));
    }
  }

  return {
    trunkGeo: mergeSimpleGeos(trunkParts),
    crownGeo: mergeSimpleGeos(leafParts),
  };
}

/**
 * Mature Polesia Scots Pine (欧洲赤松) — tall bare reddish-amber lower trunk + layered umbrella/tiered evergreen crown!
 */
function buildScotsPinePrototype(cardSegs = 2) {
  const rng = mulberry32(618033);
  const trunkParts = [];
  const leafParts = [];

  // Tall organic curved pine trunk (9.8 m)
  trunkParts.push(
    buildCurvedBranch(
      [
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(0.08, 3.2, -0.05),
        new THREE.Vector3(-0.04, 6.4, 0.06),
        new THREE.Vector3(0.03, 9.4, -0.02),
      ],
      0.30,
      0.06,
      7,
      7,
    ),
  );

  const crownCenter = new THREE.Vector3(0, 7.2, 0);
  const crownRadius = 3.6;

  // Classic Scots Pine upper crown tiers (open lower trunk showing reddish bark, lush umbrella crown above!)
  const tiers = [
    { y: 4.8, r: 2.35, n: 5, sz: 2.85 },
    { y: 6.3, r: 2.15, n: 5, sz: 2.70 },
    { y: 7.8, r: 1.55, n: 4, sz: 2.30 },
    { y: 9.2, r: 0.65, n: 3, sz: 1.95 },
  ];

  for (const tier of tiers) {
    for (let k = 0; k < tier.n; k++) {
      const az = (k / tier.n) * Math.PI * 2 + tier.y * 0.95 + (rng() - 0.5) * 0.38;
      const mid = new THREE.Vector3(Math.cos(az) * tier.r * 0.55, tier.y - 0.15, Math.sin(az) * tier.r * 0.55);
      const tip = new THREE.Vector3(Math.cos(az) * tier.r, tier.y + 0.12, Math.sin(az) * tier.r);
      if (tier.r > 0.8) {
        trunkParts.push(buildCurvedBranch([new THREE.Vector3(0, tier.y + 0.1, 0), mid, tip], 0.085, 0.025, 4, 3));
      }
      for (let c = 0; c < 2; c++) {
        const pos = tip.clone().add(new THREE.Vector3((rng() - 0.5) * 0.45, c * 0.42, (rng() - 0.5) * 0.45));
        const tiltX = c === 0 ? -Math.PI * 0.5 + (rng() - 0.5) * 0.42 : (rng() - 0.5) * 0.80;
        const rot = new THREE.Euler(tiltX, rng() * Math.PI * 2, (rng() - 0.5) * 0.35, 'YXZ');
        leafParts.push(buildLeafCard(pos, tier.sz * (0.92 + rng() * 0.24), rot, tip, crownCenter, crownRadius, rng, cardSegs));
      }
    }
  }

  return {
    trunkGeo: mergeSimpleGeos(trunkParts),
    crownGeo: mergeSimpleGeos(leafParts),
  };
}

/**
 * Full Conical Spruce / Fir (欧洲云杉) — lush cascading boughs from near ground to pointed spire!
 */
function buildSprucePrototype(cardSegs = 2) {
  const rng = mulberry32(424242);
  const trunkParts = [];
  const leafParts = [];

  trunkParts.push(
    buildCurvedBranch(
      [new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.02, 4.5, 0), new THREE.Vector3(0, 8.6, 0)],
      0.24,
      0.05,
      6,
      5,
    ),
  );

  const crownCenter = new THREE.Vector3(0, 4.6, 0);
  const crownRadius = 3.8;
  const tiers = [
    { y: 1.9, r: 2.35, n: 6, sz: 2.65 },
    { y: 3.4, r: 1.95, n: 5, sz: 2.45 },
    { y: 5.0, r: 1.48, n: 5, sz: 2.15 },
    { y: 6.5, r: 0.95, n: 4, sz: 1.75 },
    { y: 7.9, r: 0.40, n: 3, sz: 1.40 },
  ];

  for (const tier of tiers) {
    for (let k = 0; k < tier.n; k++) {
      const az = (k / tier.n) * Math.PI * 2 + tier.y * 0.8 + (rng() - 0.5) * 0.3;
      const tip = new THREE.Vector3(Math.cos(az) * tier.r, tier.y - 0.35, Math.sin(az) * tier.r);
      const pos = tip.clone().add(new THREE.Vector3(0, 0.25, 0));
      const rot = new THREE.Euler(-Math.PI * 0.42 + (rng() - 0.5) * 0.45, az + Math.PI * 0.5, (rng() - 0.5) * 0.35, 'YXZ');
      leafParts.push(buildLeafCard(pos, tier.sz * (0.9 + rng() * 0.22), rot, tip, crownCenter, crownRadius, rng, cardSegs));
    }
  }

  return {
    trunkGeo: mergeSimpleGeos(trunkParts),
    crownGeo: mergeSimpleGeos(leafParts),
  };
}

/**
 * Multi-lobe organic leafy shrub / hedge cluster.
 */
function buildShrubPrototype(cardSegs = 1) {
  const rng = mulberry32(88421);
  const parts = [];
  const center = new THREE.Vector3(0, 0.58, 0);
  const lobes = [
    { c: new THREE.Vector3(-0.74, 0.50, 0.08), r: 0.74 },
    { c: new THREE.Vector3(0.0, 0.68, -0.05), r: 0.90 },
    { c: new THREE.Vector3(0.74, 0.52, 0.06), r: 0.72 },
  ];

  for (const lobe of lobes) {
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2 + rng() * 0.7;
      const p = new THREE.Vector3(
        lobe.c.x + Math.cos(a) * lobe.r * 0.34,
        lobe.c.y + (rng() - 0.35) * 0.28,
        lobe.c.z + Math.sin(a) * lobe.r * 0.34,
      );
      const tiltX = k < 2 ? -Math.PI * 0.5 + (rng() - 0.5) * 0.55 : (rng() - 0.5) * 0.75;
      const rot = new THREE.Euler(tiltX, rng() * Math.PI * 2, (rng() - 0.5) * 0.4, 'YXZ');
      parts.push(buildLeafCard(p, lobe.r * 1.72, rot, lobe.c, center, 1.4, rng, cardSegs));
    }
  }
  return mergeSimpleGeos(parts);
}

// ==================== 5. GPU WIND + SUBSURFACE LEAF TRANSLUCENCY SHADER ====================
function attachBotanicalShader(mat, windUniform, strength = 0.14) {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = windUniform;
    shader.vertexShader = `uniform float uWindTime;\n` + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `
      #include <begin_vertex>
      #ifdef USE_INSTANCING
        float wPhase = instanceMatrix[3][0] * 0.13 + instanceMatrix[3][2] * 0.11;
      #else
        float wPhase = 0.0;
      #endif
      float heightFactor = max(0.0, (position.y - 1.0) * 0.22);
      // Primary slow bough sway + secondary crisp leaf-tip flutter
      float swayX = sin(uWindTime * 1.35 + wPhase + position.y * 0.5) * ${strength.toFixed(3)} * heightFactor
                  + sin(uWindTime * 3.8 + position.x * 2.4 + wPhase) * ${(strength * 0.22).toFixed(3)} * heightFactor;
      float swayZ = cos(uWindTime * 1.1 + wPhase * 1.3 + position.z * 0.5) * ${(strength * 0.75).toFixed(3)} * heightFactor;
      transformed.x += swayX;
      transformed.z += swayZ;
      `,
    );
    // Warm sunlit subsurface translucency lift (prevents dark harsh undersides on pine/broadleaf foliage!)
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <lights_fragment_end>',
      `
      #include <lights_fragment_end>
      reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(0.24, 0.29, 0.16);
      `,
    );
  };
  mat.customProgramCacheKey = () => `botanical-sss-wind-${strength}`;
}

// ==================== 6. MAIN BIOME VEGETATION BUILDER ====================
export function buildRealisticVegetation(scene, worldData, castShadows = true, height = () => 0) {
  const aveRaw = worldData.treesAvenue || [];
  const garRaw = worldData.treesGarden || [];
  const hdgRaw = worldData.hedges || [];
  const isKyiv = worldData.foliageTheme === 'kyiv';

  const group = new THREE.Group();
  group.name = 'BotanicalVegetation';
  scene.add(group);

  const windUniform = { value: 0 };
  const texRes = castShadows ? 1024 : 512;
  const cardSegs = castShadows ? 2 : 1;
  const texturesToDispose = [];
  const trackTex = (t) => { texturesToDispose.push(t); return t; };

  const makeLeafMat = (tex, sway) => {
    const mat = new THREE.MeshLambertMaterial({
      map: tex,
      alphaTest: 0.40,
      side: THREE.DoubleSide,
      vertexColors: true,
    });
    attachBotanicalShader(mat, windUniform, sway);
    return mat;
  };

  const makeDepthMat = (tex) =>
    new THREE.MeshDepthMaterial({
      depthPacking: THREE.RGBADepthPacking,
      map: tex,
      alphaTest: 0.40,
      side: THREE.DoubleSide,
    });

  const dummy = new THREE.Object3D();
  const rng = mulberry32(20261227);
  const shadowDiscs = [];

  const spawnSpecies = (items, proto, barkMat, leafMat, leafTex, tints, scaleMult, shadowR, castSh) => {
    if (items.length === 0) return;
    const trunkInst = new THREE.InstancedMesh(proto.trunkGeo, barkMat, items.length);
    const crownInst = new THREE.InstancedMesh(proto.crownGeo, leafMat, items.length);
    crownInst.customDepthMaterial = makeDepthMat(leafTex);
    trunkInst.castShadow = castSh;
    trunkInst.receiveShadow = true;
    crownInst.castShadow = castSh;
    crownInst.receiveShadow = true;

    items.forEach((t, i) => {
      const sc = Math.max(0.72, Math.min(1.48, (t[2] || 1) * scaleMult * (0.90 + rng() * 0.24)));
      dummy.position.set(t[0], height(t[0],t[1]) + 0.09, t[1]);
      dummy.rotation.set((rng() - 0.5) * 0.06, (t[3] || 0) + rng() * 6.28, (rng() - 0.5) * 0.06);
      dummy.scale.set(sc, sc * (0.92 + rng() * 0.20), sc);
      dummy.updateMatrix();
      trunkInst.setMatrixAt(i, dummy.matrix);
      crownInst.setMatrixAt(i, dummy.matrix);
      crownInst.setColorAt(i, tints[i % tints.length]);
      shadowDiscs.push({ x: t[0], z: t[1], r: shadowR * sc });
    });

    trunkInst.instanceMatrix.needsUpdate = true;
    crownInst.instanceMatrix.needsUpdate = true;
    if (crownInst.instanceColor) crownInst.instanceColor.needsUpdate = true;
    trunkInst.frustumCulled = false;
    crownInst.frustumCulled = false;
    group.add(trunkInst, crownInst);
  };

  if (isKyiv) {
    // --- KYIV SUBURB (IRPIN VALLEY): 3 Distinct Boreal/Temperate Species ---
    // Split aveRaw into 65% Mature Scots Pines + 35% Conical Spruces, plus garRaw as Silver Birches!
    const pines = [];
    const spruces = [];
    aveRaw.forEach((t, i) => (i % 3 === 0 ? spruces.push(t) : pines.push(t)));

    const pineBarkTex = trackTex(createBarkTexture('pine'));
    const birchBarkTex = trackTex(createBarkTexture('birch'));
    const pineLeafTex = trackTex(createLeafClusterTexture('pine', texRes));
    const spruceLeafTex = trackTex(createLeafClusterTexture('spruce', texRes));
    const birchLeafTex = trackTex(createLeafClusterTexture('birch', texRes));

    const pineBarkMat = new THREE.MeshLambertMaterial({ map: pineBarkTex, color: 0xebd7c4 });
    const birchBarkMat = new THREE.MeshLambertMaterial({ map: birchBarkTex, color: 0xfbf9f4 });

    spawnSpecies(
      pines,
      buildScotsPinePrototype(cardSegs),
      pineBarkMat,
      makeLeafMat(pineLeafTex, 0.11),
      pineLeafTex,
      [new THREE.Color(0xd2ecd0), new THREE.Color(0xc2e2c2), new THREE.Color(0xddf2d4), new THREE.Color(0xb8dab8)],
      1.06,
      3.1,
      castShadows,
    );

    spawnSpecies(
      spruces,
      buildSprucePrototype(cardSegs),
      pineBarkMat,
      makeLeafMat(spruceLeafTex, 0.08),
      spruceLeafTex,
      [new THREE.Color(0xc6e8cf), new THREE.Color(0xb6ddc2), new THREE.Color(0xd4f0d8)],
      1.02,
      2.9,
      castShadows,
    );

    spawnSpecies(
      garRaw,
      buildBroadleafPrototype('birch', cardSegs),
      birchBarkMat,
      makeLeafMat(birchLeafTex, 0.17),
      birchLeafTex,
      [
        new THREE.Color(0xedf0be),
        new THREE.Color(0xdbe8b8),
        new THREE.Color(0xf6df9b), // Golden Ukrainian autumn birch
        new THREE.Color(0xcde2ae),
        new THREE.Color(0xebd288),
      ],
      1.02,
      2.6,
      castShadows,
    );
  } else {
    // --- WUHAN (TONG'AN JIAYUAN): 3 Distinct Urban Botanical Species ---
    // Avenue: London Plane (法国梧桐); Garden split into 65% Camphor (香樟) + 35% Golden Osmanthus (桂花)!
    const camphors = [];
    const osmanthus = [];
    garRaw.forEach((t, i) => (i % 3 === 0 ? osmanthus.push(t) : camphors.push(t)));

    const planeBarkTex = trackTex(createBarkTexture('plane'));
    const camphorBarkTex = trackTex(createBarkTexture('camphor'));
    const planeLeafTex = trackTex(createLeafClusterTexture('plane', texRes));
    const camphorLeafTex = trackTex(createLeafClusterTexture('camphor', texRes));
    const osmLeafTex = trackTex(createLeafClusterTexture('osmanthus', texRes));

    const planeBarkMat = new THREE.MeshLambertMaterial({ map: planeBarkTex, color: 0xe6dfd3 });
    const camphorBarkMat = new THREE.MeshLambertMaterial({ map: camphorBarkTex, color: 0xddd4c8 });

    spawnSpecies(
      aveRaw,
      buildBroadleafPrototype('plane', cardSegs),
      planeBarkMat,
      makeLeafMat(planeLeafTex, 0.16),
      planeLeafTex,
      [
        new THREE.Color(0xe2f5d2),
        new THREE.Color(0xd0ebc0),
        new THREE.Color(0xebf7ce),
        new THREE.Color(0xc2e2b8),
        new THREE.Color(0xeee8b6),
      ],
      1.06,
      3.7,
      castShadows,
    );

    spawnSpecies(
      camphors,
      buildBroadleafPrototype('camphor', cardSegs),
      camphorBarkMat,
      makeLeafMat(camphorLeafTex, 0.14),
      camphorLeafTex,
      [new THREE.Color(0xd6f0c8), new THREE.Color(0xc6e6ba), new THREE.Color(0xe2f4ce), new THREE.Color(0xbadcb2)],
      0.95,
      2.8,
      castShadows,
    );

    spawnSpecies(
      osmanthus,
      buildBroadleafPrototype('osmanthus', cardSegs),
      camphorBarkMat,
      makeLeafMat(osmLeafTex, 0.15),
      osmLeafTex,
      [new THREE.Color(0xe8f4c6), new THREE.Color(0xf4e4a8), new THREE.Color(0xdcf0bc), new THREE.Color(0xefe6b4)],
      0.88,
      2.3,
      castShadows,
    );
  }

  // Organic Leafy Shrubs & Hedges
  if (hdgRaw.length > 0) {
    const hdgLeafTex = trackTex(createLeafClusterTexture('hedge', 512));
    const hdgMat = makeLeafMat(hdgLeafTex, 0.06);
    const shrubInst = new THREE.InstancedMesh(buildShrubPrototype(1), hdgMat, hdgRaw.length);
    shrubInst.receiveShadow = true;

    const hdgTints = isKyiv
      ? [new THREE.Color(0xc8d8a2), new THREE.Color(0xd8e2ae), new THREE.Color(0xb6ca92), new THREE.Color(0xe2d89a)]
      : [new THREE.Color(0xd4ecc0), new THREE.Color(0xe2f4cc), new THREE.Color(0xc2deb0), new THREE.Color(0xebf6ca)];

    hdgRaw.forEach((h, i) => {
      const sc = Math.max(0.65, Math.min(1.4, (h[2] || 1) * (0.90 + rng() * 0.25)));
      dummy.position.set(h[0], height(h[0],h[1]) + 0.08, h[1]);
      dummy.rotation.set(0, (h[3] || 0) + (rng() - 0.5) * 0.35, 0);
      dummy.scale.set(sc * 1.18, sc * (0.85 + rng() * 0.32), sc * 1.08);
      dummy.updateMatrix();
      shrubInst.setMatrixAt(i, dummy.matrix);
      shrubInst.setColorAt(i, hdgTints[i % hdgTints.length]);
    });

    shrubInst.instanceMatrix.needsUpdate = true;
    if (shrubInst.instanceColor) shrubInst.instanceColor.needsUpdate = true;
    shrubInst.frustumCulled = false;
    group.add(shrubInst);
  }

  // Soft grounded canopy AO discs under trunks
  if (shadowDiscs.length > 0) {
    const shadowDiscTex = trackTex(createGroundShadowTexture());
    const discGeo = new THREE.PlaneGeometry(2, 2);
    discGeo.rotateX(-Math.PI / 2);
    const discMat = new THREE.MeshBasicMaterial({
      map: shadowDiscTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.68,
    });
    const discInst = new THREE.InstancedMesh(discGeo, discMat, shadowDiscs.length);
    shadowDiscs.forEach((s, i) => {
      seat(dummy, height, s.x, s.z, 0, 0.165);
      dummy.scale.set(s.r, 1, s.r);
      dummy.updateMatrix();
      discInst.setMatrixAt(i, dummy.matrix);
    });
    discInst.instanceMatrix.needsUpdate = true;
    discInst.frustumCulled = false;
    group.add(discInst);
  }

  return {
    group,
    update(dt) {
      windUniform.value += dt;
    },
    dispose() {
      scene.remove(group);
      group.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) {
          if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose());
          else o.material.dispose();
        }
      });
      for (const t of texturesToDispose) t.dispose();
    },
  };
}
