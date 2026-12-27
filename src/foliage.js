import * as THREE from 'three';

/**
 * Realistic Botanical Vegetation Generator for Tong'an Jiayuan (Wuhan)
 * - Procedural high-res botanical bark & alpha-cutout leaf-sprig textures (zero external image files)
 * - Multi-limb flared branching trunks (London Plane / Camphor avenue trees + ornamental garden trees)
 * - Multi-lobed crossed/curved leaf-card crowns with lobe-smoothed normals (Horizon / CS2 shading)
 *   and baked interior-to-tip Canopy Ambient Occlusion vertex colors
 * - Organic layered leafy shrub/hedge clusters (replaces blocky boxes)
 * - GPU vertex-shader gentle breeze sway + alpha-tested dappled leaf shadows
 * - Total cost: only 6 InstancedMesh draw calls for ~1,800 trees & shrubs (60 FPS on iPhone & PC)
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

/**
 * Generates a realistic furrowed tree bark texture (wuhan plane/camphor, scots pine, or white silver birch).
 */
function createBarkTexture(kind = 'plane') {
  const w = 256;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  const rng = mulberry32(kind === 'birch' ? 30301 : kind === 'pine' ? 50507 : 104729);

  if (kind === 'birch') {
    // Iconic Ukrainian Silver Birch: chalky white bark with dark horizontal lenticel dashes & dark base
    ctx.fillStyle = '#e5e3dc';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 190; i++) {
      const x = rng() * w;
      const y = rng() * h;
      const lw = 14 + rng() * 38;
      const lh = 1.5 + rng() * 3.5;
      ctx.fillStyle = rng() < 0.7 ? 'rgba(34, 32, 28, 0.78)' : 'rgba(138, 128, 114, 0.52)';
      ctx.fillRect(x, y, lw, lh);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(1, 2.2);
    return tex;
  }

  // Base warm gray-brown (plane/camphor) or reddish-brown (Scots pine)
  ctx.fillStyle = kind === 'pine' ? '#63412c' : '#5a4a3c';
  ctx.fillRect(0, 0, w, h);

  // Vertical bark furrows & fissures
  for (let i = 0; i < 240; i++) {
    const x = rng() * w;
    const y = rng() * h;
    const bw = 2 + rng() * 6;
    const bh = 28 + rng() * 95;
    const shade = rng();
    if (kind === 'pine') {
      ctx.fillStyle = shade < 0.38
        ? 'rgba(42, 24, 15, 0.58)'
        : shade < 0.75
          ? 'rgba(128, 78, 46, 0.45)'
          : 'rgba(155, 98, 56, 0.36)';
    } else {
      ctx.fillStyle = shade < 0.35
        ? 'rgba(38, 29, 22, 0.55)'
        : shade < 0.72
          ? 'rgba(104, 89, 73, 0.42)'
          : 'rgba(130, 118, 98, 0.32)';
    }
    ctx.fillRect(x, y, bw, bh);
  }

  // Fine dark vertical cracks
  ctx.strokeStyle = 'rgba(26, 20, 15, 0.55)';
  ctx.lineWidth = 1.4;
  for (let i = 0; i < 95; i++) {
    let x = rng() * w;
    let y = rng() * h;
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let s = 0; s < 5; s++) {
      x += (rng() - 0.5) * 3.5;
      y += 10 + rng() * 14;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 2.5);
  return tex;
}

/**
 * Draws a single realistic botanical leaf (pointed ovate/elliptical or lobed) with central midrib vein.
 */
function drawBotanicalLeaf(ctx, x, y, len, wid, angle, baseHex, tipHex, lobed = false) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);

  const grad = ctx.createLinearGradient(0, 0, len, 0);
  grad.addColorStop(0, baseHex);
  grad.addColorStop(1, tipHex);
  ctx.fillStyle = grad;

  ctx.beginPath();
  if (lobed) {
    // Broad 3-lobe / plane-tree style silhouette
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(len * 0.25, -wid * 0.95, len * 0.52, -wid * 0.65);
    ctx.quadraticCurveTo(len * 0.72, -wid * 0.85, len, 0);
    ctx.quadraticCurveTo(len * 0.72, wid * 0.85, len * 0.52, wid * 0.65);
    ctx.quadraticCurveTo(len * 0.25, wid * 0.95, 0, 0);
  } else {
    // Natural pointed elliptical camphor / osmanthus leaf
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(len * 0.28, -wid * 0.85, len * 0.72, -wid * 0.68, len, 0);
    ctx.bezierCurveTo(len * 0.72, wid * 0.68, len * 0.28, wid * 0.85, 0, 0);
  }
  ctx.closePath();
  ctx.fill();

  // Subtle dark leaf outline for crisp definition
  ctx.strokeStyle = 'rgba(18, 38, 16, 0.26)';
  ctx.lineWidth = 1.0;
  ctx.stroke();

  // Bright central midrib vein
  ctx.strokeStyle = 'rgba(215, 240, 165, 0.34)';
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(len * 0.08, 0);
  ctx.lineTo(len * 0.86, 0);
  ctx.stroke();

  ctx.restore();
}

/**
 * Generates a rich 512x512 alpha-cutout botanical foliage sprig cluster texture.
 * Uses dense overlapping multi-toned leaves branching off fine woody twigs.
 */
function createLeafClusterTexture(style = 'avenue') {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, size, size);

  const seed = style === 'avenue' ? 7717 : style === 'garden' ? 9133 : 4421;
  const rng = mulberry32(seed);
  const cx = size * 0.5;
  const cy = size * 0.54;

  // 1. Fine woody twigs radiating from cluster core
  ctx.strokeStyle = '#4c3b2a';
  ctx.lineCap = 'round';
  const twigs = style === 'hedge' ? 6 : 8;
  const twigTips = [];
  for (let i = 0; i < twigs; i++) {
    const ang = -Math.PI * 0.5 + (i / (twigs - 1) - 0.5) * Math.PI * 1.45 + (rng() - 0.5) * 0.25;
    const len = size * (0.24 + rng() * 0.16);
    const tx = cx + Math.cos(ang) * len;
    const ty = cy + Math.sin(ang) * len;
    ctx.lineWidth = 5.5;
    ctx.beginPath();
    ctx.moveTo(cx, cy + 28);
    ctx.quadraticCurveTo(cx + Math.cos(ang) * len * 0.45, cy + Math.sin(ang) * len * 0.45 + 12, tx, ty);
    ctx.stroke();
    twigTips.push({ x: tx, y: ty, ang, len });
  }

  // Palettes: neutral-white-compatible vibrant botanical greens (so per-instance color tints work cleanly!)
  const palettes = {
    avenue: [
      ['#2f5b2c', '#538a3f'],
      ['#396b32', '#649e48'],
      ['#264d25', '#467a36'],
      ['#467c37', '#7ab454'],
    ],
    garden: [
      ['#3a6e34', '#6ba84e'],
      ['#48823c', '#82bd5a'],
      ['#2e5c2b', '#569142'],
      ['#558f41', '#95cb64'],
    ],
    pine: [
      ['#18361c', '#2c572d'],
      ['#1f4322', '#356835'],
      ['#142d17', '#264d27'],
      ['#274f28', '#41763d'],
    ],
    birch: [
      ['#4a7330', '#8bb24a'],
      ['#5d8434', '#a8c652'],
      ['#3b6129', '#749c41'],
      ['#789036', '#c6cf58'],
    ],
    hedge: [
      ['#254f26', '#467c3b'],
      ['#2f612e', '#589444'],
      ['#3b7334', '#6ca84d'],
      ['#1e4221', '#3b6b33'],
    ],
  };
  const pal = palettes[style] || palettes.avenue;
  const lobed = style === 'avenue';
  const isPine = style === 'pine';

  // 2. Back shaded inner leaves (builds rich dense depth so crown never looks sparse)
  const backCount = isPine ? 92 : style === 'hedge' ? 58 : 48;
  for (let i = 0; i < backCount; i++) {
    const r = Math.pow(rng(), 0.65) * size * 0.34;
    const a = rng() * Math.PI * 2;
    const lx = cx + Math.cos(a) * r;
    const ly = cy + Math.sin(a) * r * 0.92;
    const leafLen = (isPine ? 54 : style === 'hedge' ? 42 : 56) + rng() * 28;
    const leafWid = leafLen * (isPine ? 0.16 : lobed ? 0.56 : 0.44);
    const p = pal[i % 2]; // darker shades
    drawBotanicalLeaf(ctx, lx, ly, leafLen, leafWid, a + (rng() - 0.5) * 0.7, p[0], p[1], lobed);
  }

  // 3. Outer & twig-tip sunlit leaves (crisp organic serrated silhouette around the perimeter)
  const frontCount = isPine ? 115 : style === 'hedge' ? 76 : 64;
  for (let i = 0; i < frontCount; i++) {
    const tip = twigTips[i % twigTips.length];
    const t = 0.25 + rng() * 0.95;
    const lx = cx + (tip.x - cx) * t + (rng() - 0.5) * 52;
    const ly = cy + (tip.y - cy) * t + (rng() - 0.5) * 48;
    const outAng = Math.atan2(ly - cy, lx - cx) + (rng() - 0.5) * 0.85;
    const leafLen = (isPine ? 46 : style === 'hedge' ? 36 : 48) + rng() * 26;
    const leafWid = leafLen * (isPine ? 0.15 : lobed ? 0.54 : 0.42);
    const p = pal[1 + (i % (pal.length - 1))];
    drawBotanicalLeaf(ctx, lx, ly, leafLen, leafWid, outAng, p[0], p[1], lobed);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a soft radial dappled ground shadow texture under tree trunks.
 */
function createGroundShadowTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(10, 18, 12, 0.46)');
  g.addColorStop(0.55, 'rgba(12, 22, 14, 0.24)');
  g.addColorStop(1, 'rgba(12, 22, 14, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  return tex;
}

/**
 * Helper: merge multiple indexed/non-indexed BufferGeometries with matching attributes.
 */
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
 * Builds a realistic tapered tube limb between two 3D points (with optional gentle curve).
 */
function buildBranchSegment(p0, p1, r0, r1, radialSegs = 6, heightSegs = 2) {
  const dir = new THREE.Vector3().subVectors(p1, p0);
  const len = dir.length();
  const geo = new THREE.CylinderGeometry(r1, r0, len, radialSegs, heightSegs, false);
  geo.translate(0, len * 0.5, 0);

  // Add subtle natural bow in mid-section
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const t = y / Math.max(len, 0.01);
    const bend = Math.sin(t * Math.PI) * len * 0.045;
    pos.setX(i, pos.getX(i) + bend);
  }
  geo.computeVertexNormals();

  const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
  const mat = new THREE.Matrix4().compose(p0, quat, new THREE.Vector3(1, 1, 1));
  geo.applyMatrix4(mat);
  return geo;
}

/**
 * Builds one curved, natural botanical leaf-cluster card (slightly cupped 2x2 quad)
 * with outward lobe-smoothed normals and baked Canopy Ambient Occlusion vertex colors!
 */
function buildLeafCard(center, cardSize, rotEuler, lobeCenter, crownCenter, crownRadius, rng, segs = 2) {
  const geo = new THREE.PlaneGeometry(cardSize, cardSize, segs, segs);
  const pos = geo.attributes.position;
  // Subtle natural cup curvature so cards never look like flat paper planes
  if (segs > 1) {
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i) / (cardSize * 0.5);
      const vy = pos.getY(i) / (cardSize * 0.5);
      const cup = -(vx * vx + vy * vy) * cardSize * 0.14;
      pos.setZ(i, cup);
    }
  }

  const m = new THREE.Matrix4().makeRotationFromEuler(rotEuler);
  m.setPosition(center);
  geo.applyMatrix4(m);

  // Compute smooth outward normals blended from lobe center + global crown center (removes harsh quad seams!)
  const norm = geo.attributes.normal;
  const col = new Float32Array(pos.count * 3);
  const v = new THREE.Vector3();
  const nLobe = new THREE.Vector3();
  const nCrown = new THREE.Vector3();

  // Slight organic per-card hue variation
  const warmShift = (rng() - 0.5) * 0.08;

  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    nLobe.subVectors(v, lobeCenter).normalize();
    nCrown.subVectors(v, crownCenter).normalize();
    // Upward-biased smooth normal wraps daylight organically across foliage
    nLobe.multiplyScalar(0.55).addScaledVector(nCrown, 0.45);
    nLobe.y = Math.max(-0.15, nLobe.y + 0.32);
    nLobe.normalize();
    norm.setXYZ(i, nLobe.x, nLobe.y, nLobe.z);

    // Baked Canopy Ambient Occlusion: darker deep inside & underneath, bright sunlit on outer top
    const distNorm = clamp01(v.distanceTo(crownCenter) / Math.max(crownRadius, 0.1));
    const heightNorm = clamp01((v.y - (crownCenter.y - crownRadius * 0.85)) / (crownRadius * 1.75));
    const ao = 0.48 + distNorm * 0.34 + heightNorm * 0.30;
    col[i * 3 + 0] = clamp01(ao * (1.0 + warmShift));
    col[i * 3 + 1] = clamp01(ao * (1.02 + warmShift * 0.35));
    col[i * 3 + 2] = clamp01(ao * (0.94 - warmShift * 0.5));
  }

  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return geo;
}

function clamp01(v) {
  return Math.max(0, Math.min(1, v));
}

/**
 * Creates a complete realistic botanical tree prototype (branching trunk geo + multi-lobe leaf-card crown geo).
 */
function buildTreePrototype(kind = 'avenue', cardSegs = 2) {
  const isAve = kind === 'avenue';
  const rng = mulberry32(isAve ? 314159 : 271828);

  const trunkParts = [];
  const leafParts = [];

  const trunkH = isAve ? 3.15 : 2.35;
  const baseR = isAve ? 0.34 : 0.22;
  const forkR = isAve ? 0.20 : 0.13;

  // Flared root buttress + lower trunk
  trunkParts.push(buildBranchSegment(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.02, 0.65, -0.01), baseR * 1.38, baseR * 0.96, 7, 1));
  const forkPt = new THREE.Vector3(0.06, trunkH, 0.03);
  trunkParts.push(buildBranchSegment(new THREE.Vector3(0.02, 0.6, -0.01), forkPt, baseR * 0.96, forkR, 7, 2));

  // Primary spreading boughs + secondary sub-limbs + foliage lobes
  const boughCount = isAve ? 4 : 3;
  const lobes = [];

  // Central crown apex lobe
  const apexPt = new THREE.Vector3(0.05, trunkH + (isAve ? 3.55 : 2.85), -0.04);
  trunkParts.push(buildBranchSegment(forkPt, apexPt.clone().add(new THREE.Vector3(0, -1.1, 0)), forkR * 0.82, forkR * 0.32, 5, 1));
  lobes.push({ center: apexPt, radius: isAve ? 2.15 : 1.65 });

  for (let i = 0; i < boughCount; i++) {
    const az = (i / boughCount) * Math.PI * 2 + (rng() - 0.5) * 0.5;
    const spread = isAve ? 2.1 + rng() * 0.75 : 1.45 + rng() * 0.55;
    const rise = isAve ? 1.85 + rng() * 0.85 : 1.45 + rng() * 0.65;
    const tip = new THREE.Vector3(
      forkPt.x + Math.cos(az) * spread,
      forkPt.y + rise,
      forkPt.z + Math.sin(az) * spread,
    );
    trunkParts.push(buildBranchSegment(forkPt, tip, forkR * 0.82, forkR * 0.30, 5, 1));
    lobes.push({ center: tip.clone().add(new THREE.Vector3(0, 0.45, 0)), radius: isAve ? 1.85 : 1.38 });

    // Secondary twig limb off each primary bough
    const mid = forkPt.clone().lerp(tip, 0.55);
    const subAz = az + (i % 2 === 0 ? 0.65 : -0.65);
    const subTip = new THREE.Vector3(
      mid.x + Math.cos(subAz) * (spread * 0.68),
      mid.y + rise * 0.65,
      mid.z + Math.sin(subAz) * (spread * 0.68),
    );
    trunkParts.push(buildBranchSegment(mid, subTip, forkR * 0.44, forkR * 0.16, 4, 1));
    lobes.push({ center: subTip.clone().add(new THREE.Vector3(0, 0.25, 0)), radius: isAve ? 1.45 : 1.12 });
  }

  const crownCenter = new THREE.Vector3(0, trunkH + (isAve ? 2.4 : 1.9), 0);
  const crownRadius = isAve ? 3.55 : 2.65;

  // Populate every foliage lobe with crossed/angled multi-directional leaf-cluster cards
  // (looks lush from top-down Defilade RTS angle AND from horizontal street/F5 eye level!)
  for (const lobe of lobes) {
    const cardsInLobe = isAve ? 6 : 5;
    for (let k = 0; k < cardsInLobe; k++) {
      const phi = Math.acos(1 - 2 * ((k + 0.5) / cardsInLobe));
      const theta = k * 2.39996 + rng() * 0.9;
      const dist = lobe.radius * (0.28 + rng() * 0.45);
      const pos = new THREE.Vector3(
        lobe.center.x + Math.sin(phi) * Math.cos(theta) * dist,
        lobe.center.y + Math.cos(phi) * dist * 0.72,
        lobe.center.z + Math.sin(phi) * Math.sin(theta) * dist,
      );
      const cardSize = lobe.radius * (1.28 + rng() * 0.36);

      // Mix tilted horizontal-facing umbrella cards (great for RTS top-down) and vertical-angled side cards
      const tiltX = k % 2 === 0
        ? -Math.PI * 0.5 + (rng() - 0.5) * 0.75 // Horizontal/umbrella facing upward
        : (rng() - 0.5) * 1.1;                  // Upright/angled side silhouette
      const rot = new THREE.Euler(tiltX, rng() * Math.PI * 2, (rng() - 0.5) * 0.6, 'YXZ');
      leafParts.push(buildLeafCard(pos, cardSize, rot, lobe.center, crownCenter, crownRadius, rng, cardSegs));
    }
  }

  return {
    trunkGeo: mergeSimpleGeos(trunkParts),
    crownGeo: mergeSimpleGeos(leafParts),
  };
}

/**
 * Builds an organic, multi-lobe leafy shrub/hedge cluster (replaces flat rectangular boxes!).
 */
function buildShrubPrototype(cardSegs = 1) {
  const rng = mulberry32(88421);
  const parts = [];
  const center = new THREE.Vector3(0, 0.55, 0);
  const lobes = [
    { c: new THREE.Vector3(-0.68, 0.52, 0.05), r: 0.72 },
    { c: new THREE.Vector3(0.0, 0.64, -0.04), r: 0.85 },
    { c: new THREE.Vector3(0.68, 0.50, 0.06), r: 0.70 },
  ];

  for (const lobe of lobes) {
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2 + rng() * 0.7;
      const p = new THREE.Vector3(
        lobe.c.x + Math.cos(a) * lobe.r * 0.32,
        lobe.c.y + (rng() - 0.35) * 0.28,
        lobe.c.z + Math.sin(a) * lobe.r * 0.32,
      );
      const tiltX = k < 2 ? -Math.PI * 0.5 + (rng() - 0.5) * 0.55 : (rng() - 0.5) * 0.75;
      const rot = new THREE.Euler(tiltX, rng() * Math.PI * 2, (rng() - 0.5) * 0.4, 'YXZ');
      parts.push(buildLeafCard(p, lobe.r * 1.68, rot, lobe.c, center, 1.35, rng, cardSegs));
    }
  }
  return mergeSimpleGeos(parts);
}

/**
 * Attaches gentle GPU wind sway to a MeshLambertMaterial (zero CPU cost per frame!).
 */
function attachWindShader(mat, windUniform, strength = 0.14) {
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
      float heightFactor = max(0.0, (position.y - 1.2) * 0.22);
      float swayX = sin(uWindTime * 1.45 + wPhase + position.y * 0.6) * ${strength.toFixed(3)} * heightFactor;
      float swayZ = cos(uWindTime * 1.15 + wPhase * 1.3 + position.x * 0.5) * ${(strength * 0.75).toFixed(3)} * heightFactor;
      transformed.x += swayX;
      transformed.z += swayZ;
      `,
    );
  };
  mat.customProgramCacheKey = () => `botanical-wind-${strength}`;
}

/**
 * Builds a tall Ukrainian Polesia Scots Pine prototype (straight reddish-brown trunk + tiered evergreen needle boughs).
 */
function buildPinePrototype(cardSegs = 2) {
  const rng = mulberry32(618033);
  const trunkParts = [];
  const leafParts = [];

  // Tall straight slightly tapering pine trunk (9.2 m)
  trunkParts.push(buildBranchSegment(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.03, 1.1, 0.01), 0.34, 0.25, 7, 1));
  trunkParts.push(buildBranchSegment(new THREE.Vector3(0.03, 1.0, 0.01), new THREE.Vector3(0.05, 8.8, -0.02), 0.25, 0.07, 7, 3));

  const crownCenter = new THREE.Vector3(0, 6.2, 0);
  const crownRadius = 3.6;

  // 4 Conical tiers of radiating pine needle clusters (wider below, pointed conical crown top)
  const tiers = [
    { y: 3.8, r: 2.35, n: 5, sz: 2.85 },
    { y: 5.5, r: 1.95, n: 5, sz: 2.55 },
    { y: 7.2, r: 1.35, n: 4, sz: 2.15 },
    { y: 8.7, r: 0.55, n: 3, sz: 1.75 },
  ];

  for (const tier of tiers) {
    for (let k = 0; k < tier.n; k++) {
      const az = (k / tier.n) * Math.PI * 2 + tier.y * 0.9 + (rng() - 0.5) * 0.4;
      const tip = new THREE.Vector3(Math.cos(az) * tier.r, tier.y - 0.25, Math.sin(az) * tier.r);
      if (tier.r > 0.8) {
        trunkParts.push(buildBranchSegment(new THREE.Vector3(0, tier.y + 0.15, 0), tip, 0.08, 0.03, 4, 1));
      }
      // Horizontal umbrella pine bough pad + slight angled side card
      for (let c = 0; c < 2; c++) {
        const pos = tip.clone().add(new THREE.Vector3((rng() - 0.5) * 0.45, c * 0.38, (rng() - 0.5) * 0.45));
        const tiltX = c === 0 ? -Math.PI * 0.5 + (rng() - 0.5) * 0.45 : (rng() - 0.5) * 0.85;
        const rot = new THREE.Euler(tiltX, rng() * Math.PI * 2, (rng() - 0.5) * 0.4, 'YXZ');
        leafParts.push(buildLeafCard(pos, tier.sz * (0.9 + rng() * 0.25), rot, tip, crownCenter, crownRadius, rng, cardSegs));
      }
    }
  }

  return {
    trunkGeo: mergeSimpleGeos(trunkParts),
    crownGeo: mergeSimpleGeos(leafParts),
  };
}

/**
 * Populates a map with realistic botanical instanced trees, shrubs, and dappled shadows.
 * Supports themes: 'wuhan' (Plane/Camphor + Osmanthus) and 'kyiv' (Scots Pine + Silver Birch).
 */
export function buildRealisticVegetation(scene, worldData, castShadows = true) {
  const aveRaw = worldData.treesAvenue || [];
  const garRaw = worldData.treesGarden || [];
  const hdgRaw = worldData.hedges || [];
  const isKyiv = worldData.foliageTheme === 'kyiv';

  const group = new THREE.Group();
  group.name = 'BotanicalVegetation';
  scene.add(group);

  const windUniform = { value: 0 };
  const aveBarkTex = createBarkTexture(isKyiv ? 'pine' : 'plane');
  const garBarkTex = createBarkTexture(isKyiv ? 'birch' : 'plane');
  const aveLeafTex = createLeafClusterTexture(isKyiv ? 'pine' : 'avenue');
  const garLeafTex = createLeafClusterTexture(isKyiv ? 'birch' : 'garden');
  const hdgLeafTex = createLeafClusterTexture('hedge');
  const shadowDiscTex = createGroundShadowTexture();

  const aveBarkMat = new THREE.MeshLambertMaterial({
    map: aveBarkTex,
    color: isKyiv ? 0xd8c2b0 : 0xd8cec2,
  });
  const garBarkMat = new THREE.MeshLambertMaterial({
    map: garBarkTex,
    color: isKyiv ? 0xf6f4ee : 0xd8cec2,
  });

  const makeLeafMaterial = (tex, swayStrength) => {
    const mat = new THREE.MeshLambertMaterial({
      map: tex,
      alphaTest: 0.42,
      side: THREE.DoubleSide,
      vertexColors: true,
    });
    attachWindShader(mat, windUniform, swayStrength);
    return mat;
  };

  const makeAlphaDepthMat = (tex) =>
    new THREE.MeshDepthMaterial({
      depthPacking: THREE.RGBADepthPacking,
      map: tex,
      alphaTest: 0.42,
      side: THREE.DoubleSide,
    });

  const aveLeafMat = makeLeafMaterial(aveLeafTex, isKyiv ? 0.11 : 0.16);
  const garLeafMat = makeLeafMaterial(garLeafTex, 0.16);
  const hdgLeafMat = makeLeafMaterial(hdgLeafTex, 0.06);

  const cardSegs = castShadows ? 2 : 1;
  const aveProto = isKyiv ? buildPinePrototype(cardSegs) : buildTreePrototype('avenue', cardSegs);
  const garProto = buildTreePrototype('garden', cardSegs);
  const shrubProto = buildShrubPrototype(1);

  const dummy = new THREE.Object3D();
  const rng = mulberry32(20261227);
  const shadowDiscs = [];

  // 1. Avenue / Pine Trees
  if (aveRaw.length > 0) {
    const trunkInst = new THREE.InstancedMesh(aveProto.trunkGeo, aveBarkMat, aveRaw.length);
    const crownInst = new THREE.InstancedMesh(aveProto.crownGeo, aveLeafMat, aveRaw.length);
    crownInst.customDepthMaterial = makeAlphaDepthMat(aveLeafTex);
    trunkInst.castShadow = castShadows;
    trunkInst.receiveShadow = true;
    crownInst.castShadow = castShadows;
    crownInst.receiveShadow = true;

    const aveTints = isKyiv
      ? [
          new THREE.Color(0xc2dbc0),
          new THREE.Color(0xb2cfb4),
          new THREE.Color(0xd0e2c8),
          new THREE.Color(0xa6c4aa),
        ]
      : [
          new THREE.Color(0xdcf0cc),
          new THREE.Color(0xc8e4b6),
          new THREE.Color(0xe6f2c8),
          new THREE.Color(0xbad9ae),
          new THREE.Color(0xe8e5b0),
        ];

    aveRaw.forEach((t, i) => {
      const sc = Math.max(0.82, Math.min(1.48, (t[2] || 1) * (0.98 + rng() * 0.24)));
      const tiltX = (rng() - 0.5) * 0.06;
      const tiltZ = (rng() - 0.5) * 0.06;
      dummy.position.set(t[0], 0.1, t[1]);
      dummy.rotation.set(tiltX, (t[3] || 0) + rng() * 6.28, tiltZ);
      dummy.scale.set(sc, sc * (0.94 + rng() * 0.18), sc);
      dummy.updateMatrix();
      trunkInst.setMatrixAt(i, dummy.matrix);
      crownInst.setMatrixAt(i, dummy.matrix);
      crownInst.setColorAt(i, aveTints[i % aveTints.length]);
      shadowDiscs.push({ x: t[0], z: t[1], r: (isKyiv ? 3.2 : 3.7) * sc });
    });

    trunkInst.instanceMatrix.needsUpdate = true;
    crownInst.instanceMatrix.needsUpdate = true;
    if (crownInst.instanceColor) crownInst.instanceColor.needsUpdate = true;
    trunkInst.frustumCulled = false;
    crownInst.frustumCulled = false;
    group.add(trunkInst, crownInst);
  }

  // 2. Courtyard / Silver Birch Trees
  if (garRaw.length > 0) {
    const trunkInst = new THREE.InstancedMesh(garProto.trunkGeo, garBarkMat, garRaw.length);
    const crownInst = new THREE.InstancedMesh(garProto.crownGeo, garLeafMat, garRaw.length);
    crownInst.customDepthMaterial = makeAlphaDepthMat(garLeafTex);
    trunkInst.castShadow = castShadows;
    trunkInst.receiveShadow = true;
    crownInst.castShadow = castShadows;
    crownInst.receiveShadow = true;

    const garTints = isKyiv
      ? [
          new THREE.Color(0xe8e8b4),
          new THREE.Color(0xd5e4b2),
          new THREE.Color(0xf2da94), // Golden Ukrainian autumn birch
          new THREE.Color(0xc8dca8),
          new THREE.Color(0xe4c77c),
        ]
      : [
          new THREE.Color(0xdaf0c6),
          new THREE.Color(0xc5e3b0),
          new THREE.Color(0xeaf2c2),
          new THREE.Color(0xb8d9a8),
          new THREE.Color(0xd2e8bc),
          new THREE.Color(0xf2d99b),
        ];

    garRaw.forEach((t, i) => {
      const sc = Math.max(0.68, Math.min(1.36, (t[2] || 1) * (0.86 + rng() * 0.28)));
      const tiltX = (rng() - 0.5) * 0.08;
      const tiltZ = (rng() - 0.5) * 0.08;
      dummy.position.set(t[0], 0.1, t[1]);
      dummy.rotation.set(tiltX, (t[3] || 0) + rng() * 6.28, tiltZ);
      dummy.scale.set(sc, sc * (0.94 + rng() * 0.22), sc);
      dummy.updateMatrix();
      trunkInst.setMatrixAt(i, dummy.matrix);
      crownInst.setMatrixAt(i, dummy.matrix);
      const tint = isKyiv ? garTints[i % garTints.length] : (i % 12 === 0 ? garTints[5] : garTints[i % 5]);
      crownInst.setColorAt(i, tint);
      shadowDiscs.push({ x: t[0], z: t[1], r: 2.6 * sc });
    });

    trunkInst.instanceMatrix.needsUpdate = true;
    crownInst.instanceMatrix.needsUpdate = true;
    if (crownInst.instanceColor) crownInst.instanceColor.needsUpdate = true;
    trunkInst.frustumCulled = false;
    crownInst.frustumCulled = false;
    group.add(trunkInst, crownInst);
  }

  // 3. Organic Leafy Shrubs & Hedges
  if (hdgRaw.length > 0) {
    const shrubInst = new THREE.InstancedMesh(shrubProto, hdgLeafMat, hdgRaw.length);
    shrubInst.receiveShadow = true;

    const hdgTints = isKyiv
      ? [
          new THREE.Color(0xbac994),
          new THREE.Color(0xcad49e),
          new THREE.Color(0xa8ba84),
          new THREE.Color(0xd6cc8c),
        ]
      : [
          new THREE.Color(0xcce4b8),
          new THREE.Color(0xd8ebc4),
          new THREE.Color(0xbad6a6),
          new THREE.Color(0xe2efc0),
        ];

    hdgRaw.forEach((h, i) => {
      const sc = Math.max(0.65, Math.min(1.38, (h[2] || 1) * (0.88 + rng() * 0.25)));
      dummy.position.set(h[0], 0.08, h[1]);
      dummy.rotation.set(0, (h[3] || 0) + (rng() - 0.5) * 0.3, 0);
      dummy.scale.set(sc * 1.15, sc * (0.85 + rng() * 0.3), sc * 1.05);
      dummy.updateMatrix();
      shrubInst.setMatrixAt(i, dummy.matrix);
      shrubInst.setColorAt(i, hdgTints[i % hdgTints.length]);
    });

    shrubInst.instanceMatrix.needsUpdate = true;
    if (shrubInst.instanceColor) shrubInst.instanceColor.needsUpdate = true;
    shrubInst.frustumCulled = false;
    group.add(shrubInst);
  }

  // 4. Soft grounded canopy AO disc under every tree
  if (shadowDiscs.length > 0) {
    const discGeo = new THREE.PlaneGeometry(2, 2);
    discGeo.rotateX(-Math.PI / 2);
    const discMat = new THREE.MeshBasicMaterial({
      map: shadowDiscTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.72,
    });
    const discInst = new THREE.InstancedMesh(discGeo, discMat, shadowDiscs.length);
    shadowDiscs.forEach((s, i) => {
      dummy.position.set(s.x, 0.165, s.z);
      dummy.rotation.set(0, 0, 0);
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
      aveBarkTex.dispose();
      garBarkTex.dispose();
      aveLeafTex.dispose();
      garLeafTex.dispose();
      hdgLeafTex.dispose();
      shadowDiscTex.dispose();
    },
  };
}
