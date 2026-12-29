import * as THREE from 'three';

// Shared 4×4 atlas. Every rectangle occupies one bay or roof section.
// The off-white masonry tiles are tinted per building in linear colour space.
let atlas;
export function masonryAtlas() {
  if (atlas) return atlas;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1024;
  const c = canvas.getContext('2d');
  let seed = 7415;
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  function rect(color, x, y, w, h) {
    c.fillStyle = color;
    c.fillRect(x, y, w, h);
  }
  function fade(a, b, x, y, w, h) {
    const gradient = c.createLinearGradient(x, y, x, y + h);
    gradient.addColorStop(0, a);
    gradient.addColorStop(1, b);
    rect(gradient, x, y, w, h);
  }
  for (let tile = 0; tile < 16; tile++) {
    c.save();
    c.translate((tile % 4) * 256, (tile >> 2) * 256);
    c.beginPath();
    c.rect(0, 0, 256, 256);
    c.clip();
    rect('#efede8', 0, 0, 256, 256);
    if ([1, 2, 4].includes(tile)) {
      const [w, h] = tile === 1 ? [32, 12.8] : tile === 2 ? [85.33, 42.67] : [32, 25.6];
      rect(tile === 1 ? '#ada39a' : '#928f88', 0, 0, 256, 256);
      for (let j = 0; j < 256 / h; j++)
        for (let x = j % 2 ? -w / 2 : 0; x < 255; x += w) {
          const v = 199 + Math.floor(54 * rand());
          rect('rgb(' + v + ',' + (v - 3) + ',' + (v - 6) + ')', x, j * h, w - 1.6, h - 1.6);
          rect('#fffff966', x, j * h, w - 1, 1.6);
          rect('#31291f55', x, (j + 1) * h - 2, w, 2);
        }
    }
    if (tile === 3 || tile === 6) {
      const step = tile === 3 ? 256 : 64;
      for (let k = 0; k < 256; k += step) {
        rect('#79746c', 0, k, 256, 3);
        rect('#fffefa', 0, k + 3, 256, 2);
        rect('#a09b93', k, 0, 2, 256);
        if (tile === 3) for (const a of [12, 244]) for (const b of [12, 244]) rect('#aaa399', a, b, 4, 4);
      }
    }
    if (tile === 5 || tile === 7) {
      const pitch = tile === 5 ? 32 : 12;
      for (let x = 0; x < 256; x += pitch) {
        rect('#797775', x, 0, 3, 256);
        rect('#fff', x + 3, 0, 2, 256);
      }
    }
    if (tile < 8) {
      for (let i = 0; i < 42; i++)
        fade('#60482a10', '#614a2700', rand() * 256, rand() * 210, rand() * 10, rand() * 92);
      if (tile === 2 || tile === 3) fade('#584d423a', '#504c4200', 0, 0, 256, 36);
    } else if (tile === 14 || tile === 15) {
      rect('#333939', 0, 0, 256, 256);
      for (let y = 10; y < 245; y += 14) fade('#b5b7ae', '#616865', 10, y, 236, 12);
      if (tile === 14) for (let x = 22; x < 235; x += 56) rect('#25333a', x, 86, 44, 24);
    } else {
      const arch = tile === 12,
        door = tile === 13,
        industrial = tile === 11;
      if (arch) {
        c.beginPath();
        c.moveTo(0, 256);
        c.lineTo(0, 78);
        c.bezierCurveTo(0, -23, 256, -23, 256, 78);
        c.lineTo(256, 256);
        c.closePath();
        c.clip();
      }
      rect('#272b2c', 0, 0, 256, 256);
      rect(door ? '#765239' : '#e7dfce', 7, 6, 242, 248);
      const cols = industrial ? 6 : tile === 10 ? 4 : arch ? 5 : 2;
      const w = 220 / cols;
      for (let j = 0; j < cols; j++) {
        const x = 18 + j * w;
        fade(tile === 9 ? '#263949' : '#57778b', tile === 9 ? '#526070' : '#142739', x, 16, w - 4, 222);
        rect('#b8c9cc38', x + 5, 23, w * 0.32, 200);
        if (tile === 8 && j === 0) rect('#eedcb84c', x + 4, 19, w * 0.48, 212);
        if (door) rect('#4c3930', x, 155, w - 4, 83);
      }
      for (let y = industrial ? 60 : 80; y < 234; y += industrial ? 46 : arch ? 52 : 200)
        rect('#c2bdae', 14, y, 228, 5);
      if (door) rect('#d6b676', 116, 134, 22, 6);
      fade('#15131195', '#17171700', 0, 0, 256, 50);
      rect('#0f15153b', 0, 0, 20, 256);
      rect('#fff7e5', 0, 246, 256, 10);
    }
    c.restore();
  }
  const pixels = c.getImageData(0, 0, 1024, 1024);
  for (let i = 0; i < pixels.data.length; i += 4) {
    const noise = (rand() - 0.5) * 21;
    for (let j = 0; j < 3; j++) pixels.data[i + j] += noise;
  }
  c.putImageData(pixels, 0, 0);
  atlas = new THREE.CanvasTexture(canvas);
  atlas.colorSpace = THREE.SRGBColorSpace;
  atlas.anisotropy = 4;
  atlas.name = 'City masonry and glazing';
  return atlas;
}

// Project repeating paving in world space after terrain subdivision.
const surfaces = new Map();
function streets(kind) {
  if (surfaces.has(kind)) return surfaces.get(kind);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const c = canvas.getContext('2d');
  let seed = 11931;
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  c.fillStyle = '#eee';
  c.fillRect(0, 0, 512, 512);
  if (kind === 'stone') {
    for (let j = 0; j < 12; j++)
      for (let i = -1; i < 8; i++) {
        const x = (i + (j % 2) * 0.5) * 64,
          y = (j * 512) / 12;
        c.fillStyle = 'hsl(0 0% ' + (90 + rand() * 9) + '%)';
        c.fillRect(x, y, 64, 43);
        c.strokeStyle = '#b8b8b8';
        c.lineWidth = 1.1;
        c.strokeRect(x, y, 64, 512 / 12);
      }
  }
  const pixels = c.getImageData(0, 0, 512, 512);
  for (let i = 0; i < pixels.data.length; i += 4) {
    const v = pixels.data[i] + (rand() - 0.5) * (kind === 'road' ? 48 : 18);
    pixels.data[i] = pixels.data[i + 1] = pixels.data[i + 2] = v;
  }
  c.putImageData(pixels, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  surfaces.set(kind, tex);
  return tex;
}

export function dressStreets(scene) {
  scene.traverse((obj) => {
    if (!obj.isMesh) return;
    const name = obj.material.name;
    if (!['Paving', 'Square', 'PlazaStone', 'Asphalt', 'Quay'].includes(name)) return;
    const pos = obj.geometry.attributes.position;
    const uv = new Float32Array(pos.count * 2);
    for (let i = 0; i < pos.count; i++) {
      uv[i * 2] = pos.getX(i) / 12;
      uv[i * 2 + 1] = pos.getZ(i) / 12;
    }
    obj.geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    obj.material.map = streets(name === 'Asphalt' ? 'road' : 'stone');
    obj.material.roughness = 0.9;
  });
}

export function dressProp(mesh, tile) {
  const uv = mesh.geometry.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, ((tile % 4) + 0.01 + uv.getX(i) * 0.98) / 4, (3 - (tile >> 2) + 0.01 + uv.getY(i) * 0.98) / 4);
  }
  mesh.material.map = masonryAtlas();
  mesh.material.color.set(0xffffff);
  mesh.material.transparent = false;
  mesh.material.opacity = 1;
}
