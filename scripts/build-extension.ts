import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import JSZip from 'jszip';
import {
  OFFLINE_EXTENSION_ZIP_FILENAME,
  buildChromeExtensionBackgroundJs,
  buildChromeExtensionManifest,
} from '../src/utils/extensionPackage';

const ROOT = path.resolve(import.meta.dirname, '..');
const DIST_EXT = path.join(ROOT, 'dist-ext');
const DOWNLOADS_DIR = path.join(ROOT, 'public', 'downloads');
const OUT_ZIP_PATH = path.join(DOWNLOADS_DIR, OFFLINE_EXTENSION_ZIP_FILENAME);

/**
 * Minimal pure-Node RGBA -> PNG encoder using built-in zlib so we generate crisp
 * 16x16, 48x48, and 128x128 Cyan-Blue Studio toolbar icons with zero extra deps.
 */
function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodeRgbaToPng(width: number, height: number, rgba: Uint8Array): Buffer {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (width * 4 + 1);
    raw[rowStart] = 0; // Filter type 0 (None)
    rgba.subarray(y * width * 4, (y + 1) * width * 4).forEach((v, idx) => {
      raw[rowStart + 1 + idx] = v;
    });
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const compressed = zlib.deflateSync(raw, { level: 9 });
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function generateStudioIconPng(size: number): Buffer {
  const rgba = new Uint8Array(size * size * 4);
  const radius = size * 0.24;
  const cx = (size - 1) / 2;
  const cy = (size - 1) / 2;
  const half = size / 2;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Rounded-square SDF for crisp anti-aliased app icon silhouette
      const dx = Math.abs(x - cx) - (half - radius - 0.5);
      const dy = Math.abs(y - cy) - (half - radius - 0.5);
      const outsideDist = Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - radius;
      const alpha = Math.max(0, Math.min(1, 0.5 - outsideDist));
      if (alpha <= 0) continue;

      const t = (x + y) / (2 * Math.max(1, size - 1));
      // Cyan (#06b6d4) -> Studio Blue (#2563eb) gradient
      let r = Math.round(6 * (1 - t) + 37 * t);
      let g = Math.round(182 * (1 - t) + 99 * t);
      let b = Math.round(212 * (1 - t) + 235 * t);

      // Draw crisp white scanner corner brackets + center document dot
      const nx = x / size;
      const ny = y / size;
      const stroke = Math.max(0.085, 1.4 / size);
      const pad = 0.22;
      const arm = 0.21;

      const nearLeft = nx >= pad && nx <= pad + stroke;
      const nearRight = nx >= 1 - pad - stroke && nx <= 1 - pad;
      const nearTop = ny >= pad && ny <= pad + stroke;
      const nearBottom = ny >= 1 - pad - stroke && ny <= 1 - pad;

      const inTopBand = ny >= pad && ny <= pad + arm;
      const inBottomBand = ny >= 1 - pad - arm && ny <= 1 - pad;
      const inLeftBand = nx >= pad && nx <= pad + arm;
      const inRightBand = nx >= 1 - pad - arm && nx <= 1 - pad;

      const isBracket =
        (nearTop && (inLeftBand || inRightBand)) ||
        (nearBottom && (inLeftBand || inRightBand)) ||
        (nearLeft && (inTopBand || inBottomBand)) ||
        (nearRight && (inTopBand || inBottomBand));

      const isCenterLens = Math.hypot(nx - 0.5, ny - 0.5) <= 0.115;

      if (isBracket || isCenterLens) {
        r = 255;
        g = 255;
        b = 255;
      }

      const p = (y * size + x) * 4;
      rgba[p] = r;
      rgba[p + 1] = g;
      rgba[p + 2] = b;
      rgba[p + 3] = Math.round(alpha * 255);
    }
  }
  return encodeRgbaToPng(size, size, rgba);
}

function walkFiles(dir: string, baseDir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkFiles(full, baseDir));
    } else if (entry.isFile()) {
      out.push(path.relative(baseDir, full).replace(/\\/g, '/'));
    }
  }
  return out;
}

async function main() {
  console.log('[ext-build] Building standalone relative-path production bundle...');
  fs.rmSync(DIST_EXT, { recursive: true, force: true });

  // Build app with relative base './' into dist-ext so chrome-extension:// resolves all JS/CSS/WASM/workers locally
  const viteBin = path.join(ROOT, 'node_modules', '.bin', 'vite');
  execFileSync(viteBin, ['build', '--base=./', '--outDir=dist-ext'], {
    cwd: ROOT,
    stdio: 'inherit',
  });

  // Copy sample portraits used by Photo Studio into dist-ext/src/assets/images
  const srcImagesDir = path.join(ROOT, 'src', 'assets', 'images');
  if (fs.existsSync(srcImagesDir)) {
    fs.cpSync(srcImagesDir, path.join(DIST_EXT, 'src', 'assets', 'images'), {
      recursive: true,
      force: true,
    });
  }

  // Remove non-runtime folders from dist-ext (e.g., previous downloads/ zip or user chat screenshots)
  fs.rmSync(path.join(DIST_EXT, 'downloads'), { recursive: true, force: true });
  fs.rmSync(path.join(DIST_EXT, 'assets', 'aistudio'), { recursive: true, force: true });

  // Convert dist-ext/index.html -> dist-ext/studio.html (strip external Google Fonts CDN links for 100% offline MV3 purity)
  const indexPath = path.join(DIST_EXT, 'index.html');
  const rawHtml = fs.readFileSync(indexPath, 'utf8');
  const offlineHtml = rawHtml
    .replace(/<link[^>]+fonts\.googleapis\.com[^>]*>\s*/gi, '')
    .replace(/<link[^>]+fonts\.gstatic\.com[^>]*>\s*/gi, '');
  fs.writeFileSync(path.join(DIST_EXT, 'studio.html'), offlineHtml, 'utf8');
  fs.rmSync(indexPath, { force: true });

  // Write MV3 manifest.json, background.js, icons, and README-INSTALL.txt
  fs.writeFileSync(path.join(DIST_EXT, 'manifest.json'), buildChromeExtensionManifest(), 'utf8');
  fs.writeFileSync(path.join(DIST_EXT, 'background.js'), buildChromeExtensionBackgroundJs(), 'utf8');

  const iconsDir = path.join(DIST_EXT, 'icons');
  fs.mkdirSync(iconsDir, { recursive: true });
  fs.writeFileSync(path.join(iconsDir, 'icon16.png'), generateStudioIconPng(16));
  fs.writeFileSync(path.join(iconsDir, 'icon48.png'), generateStudioIconPng(48));
  fs.writeFileSync(path.join(iconsDir, 'icon128.png'), generateStudioIconPng(128));

  fs.writeFileSync(
    path.join(DIST_EXT, 'README-INSTALL.txt'),
    [
      'Document & Photo Studio — 100% Offline Chrome / Edge Extension (Manifest V3)',
      '============================================================================',
      '',
      'Installation Steps (Chrome / Microsoft Edge / Brave):',
      '1. Extract this entire ZIP file into a folder on your computer.',
      '2. Open chrome://extensions (or edge://extensions) in your browser.',
      '3. Turn ON "Developer mode" (top-right toggle).',
      '4. Click "Load unpacked" and select the extracted folder containing manifest.json.',
      '5. Pin the "Document & Photo Studio" icon to your toolbar and click it to open Full-Tab Studio offline!',
      '',
      'Includes:',
      '- Document Print (300 DPI PDF/Image import, 4-corner perspective crop, A4 Size Page, lossless print/PDF)',
      '- Photo Studio (Auto Face Crop, Offline Neural AI Remove BG, Studio Enhance, Lanczos-3 2x/4x Upscale, A4 Sheet, Joint Photo)',
      '',
    ].join('\n'),
    'utf8'
  );

  // Zip entire dist-ext directory cleanly into public/downloads/Document-Photo-Studio-Offline-Extension-v3.zip
  console.log('[ext-build] Packaging standalone MV3 ZIP...');
  const zip = new JSZip();
  const files = walkFiles(DIST_EXT, DIST_EXT);
  for (const relPath of files) {
    const absPath = path.join(DIST_EXT, relPath);
    zip.file(relPath, fs.readFileSync(absPath));
  }

  fs.mkdirSync(DOWNLOADS_DIR, { recursive: true });
  const zipBuffer = await zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });
  fs.writeFileSync(OUT_ZIP_PATH, zipBuffer);

  // Clean up temporary dist-ext directory
  fs.rmSync(DIST_EXT, { recursive: true, force: true });

  const sizeMb = (zipBuffer.length / (1024 * 1024)).toFixed(2);
  console.log(`[ext-build] Created ${OUT_ZIP_PATH} (${sizeMb} MB, ${files.length} files)`);
}

main().catch((err) => {
  console.error('[ext-build] Failed:', err);
  process.exit(1);
});
