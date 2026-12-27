/**
 * Standalone Windows Desktop Launcher for 同安家园 · 装甲突击
 * Serves the built local dist/ folder offline on a free loopback port and opens
 * a dedicated frameless Chromium app window (Edge or Chrome --app mode).
 * Automatically shuts down cleanly when the game window is closed.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.resolve(__dirname, '..', 'dist');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.glb': 'model/gltf-binary',
  '.wasm': 'application/wasm',
  '.mp3': 'audio/mpeg',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function findBrowser() {
  const candidates = [
    path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Microsoft\\Edge\\Application\\msedge.exe'),
    path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Microsoft\\Edge\\Application\\msedge.exe'),
    path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Google\\Chrome\\Application\\chrome.exe'),
    path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Google\\Chrome\\Application\\chrome.exe'),
    path.join(process.env.LOCALAPPDATA || '', 'Google\\Chrome\\Application\\chrome.exe'),
  ];
  return candidates.find((p) => p && fs.existsSync(p)) || null;
}

if (!fs.existsSync(path.join(DIST_DIR, 'index.html'))) {
  console.error('dist/index.html not found. Please run `npm run build` first.');
  process.exit(1);
}

const server = http.createServer((req, res) => {
  const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
  const safeRel = path.normalize(urlPath).replace(/^(\.\.[/\\])+/, '');
  let filePath = path.join(DIST_DIR, safeRel === path.sep || safeRel === '' ? 'index.html' : safeRel);
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    filePath = path.join(DIST_DIR, 'index.html');
  }
  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=3600',
  });
  fs.createReadStream(filePath).pipe(res);
});

server.listen(0, '127.0.0.1', () => {
  const { port } = server.address();
  const gameUrl = `http://127.0.0.1:${port}/?platform=win`;
  const browser = findBrowser();

  if (!browser) {
    // Fallback to default Windows browser
    spawn('cmd.exe', ['/c', 'start', '', gameUrl], { windowsHide: true, detached: true });
    return;
  }

  const profileDir = path.join(os.tmpdir(), 'tongan-armored-win-app-profile');
  fs.mkdirSync(profileDir, { recursive: true });

  const child = spawn(
    browser,
    [
      `--app=${gameUrl}`,
      `--user-data-dir=${profileDir}`,
      '--window-size=1440,860',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-features=Translate',
    ],
    {
      stdio: 'ignore',
      windowsHide: false,
    },
  );

  child.on('exit', () => {
    server.close(() => process.exit(0));
  });

  child.on('error', () => {
    server.close(() => process.exit(1));
  });
});
