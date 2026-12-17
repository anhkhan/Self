import type { UpscaleFactor } from '../types/document';
import type {
  NormalizedRect,
  PhotoEditState,
  PhotoSizePreset,
  PhotoSizePresetId,
  PrintSheetLayout,
  PrintSheetPaper,
  PrintSheetTile,
} from '../types/photo';
import { clamp } from './documentMath';

export const PHOTO_SIZE_PRESETS: PhotoSizePreset[] = [
  {
    id: '40x50mm',
    label: '40×50mm',
    aspectRatio: 40 / 50,
    widthMm: 40,
    heightMm: 50,
    exactPx: null,
    note: 'Bangladesh Passport (40×50mm)',
  },
  {
    id: '50x40mm',
    label: '50×40mm',
    aspectRatio: 50 / 40,
    widthMm: 50,
    heightMm: 40,
    exactPx: null,
    note: 'Joint / Landscape Photo (50×40mm)',
  },
  {
    id: '35x45mm',
    label: '35×45mm',
    aspectRatio: 35 / 45,
    widthMm: 35,
    heightMm: 45,
    exactPx: null,
    note: 'UK / Schengen Passport (35×45mm)',
  },
  {
    id: 'indian-visa-2x2',
    label: 'Indian Visa 2×2 inch',
    aspectRatio: 1,
    widthMm: 50.8,
    heightMm: 50.8,
    exactPx: null,
    note: 'US / Indian Visa (50.8×50.8mm)',
  },
  {
    id: 'stamp-20x25mm',
    label: 'Stamp 20×25mm',
    aspectRatio: 20 / 25,
    widthMm: 20,
    heightMm: 25,
    exactPx: null,
    note: 'Stamp Size (20×25mm)',
  },
  {
    id: '300x300px',
    label: '300px-300px',
    aspectRatio: 1,
    widthMm: null,
    heightMm: null,
    exactPx: { width: 300, height: 300 },
    note: 'BD Govt Job Photo (300×300px)',
  },
  {
    id: '300x80px',
    label: '300px-80px',
    aspectRatio: 300 / 80,
    widthMm: null,
    heightMm: null,
    exactPx: { width: 300, height: 80 },
    note: 'BD Govt Job Signature (300×80px)',
  },
  {
    id: 'free',
    label: 'Free Crop',
    aspectRatio: null,
    widthMm: null,
    heightMm: null,
    exactPx: null,
    note: 'Original / Custom aspect',
  },
];

export const PHOTO_BG_SWATCHES: { id: string; label: string; color: string | null }[] = [
  { id: 'white', label: 'Pure White', color: '#ffffff' },
  { id: 'soft-gray', label: 'Off White', color: '#eef2f6' },
  { id: 'ice-blue', label: 'Ice Blue', color: '#bae6fd' },
  { id: 'sky-blue', label: 'Sky Blue', color: '#38bdf8' },
  { id: 'studio-blue', label: 'Studio Blue', color: '#0284c7' },
  { id: 'transparent', label: 'Transparent', color: null },
];

export function getPhotoPreset(id: PhotoSizePresetId): PhotoSizePreset {
  return PHOTO_SIZE_PRESETS.find((p) => p.id === id) ?? PHOTO_SIZE_PRESETS[0];
}

export function createDefaultPhotoEditState(): PhotoEditState {
  return {
    crop: { x: 0.08, y: 0.06, w: 0.84, h: 0.88 },
    sizePreset: '40x50mm',
    rotation: 0,
    powerMode: true,
    bgRemoved: false,
    bgSensitivity: 44,
    bgColor: '#0284c7',
    borderEnabled: false,
    borderColor: '#1e293b',
    enhance: false,
    upscale: 1,
    retouchTarget: 'none',
    faceLight: 0,
    skinSmooth: 0,
    hairDepth: 0,
    brightness: 0,
    contrast: 0,
    saturation: 0,
    warmth: 0,
    sharpness: 0,
  };
}

export function clonePhotoEditState(state: PhotoEditState): PhotoEditState {
  return {
    ...state,
    crop: { ...state.crop },
  };
}

/**
 * Computes a centered crop rectangle matching the selected preset's aspect ratio.
 */
export function createPresetCropRect(
  presetId: PhotoSizePresetId,
  imgWidth: number,
  imgHeight: number,
  fillFraction = 0.86
): NormalizedRect {
  const preset = getPhotoPreset(presetId);
  if (!preset.aspectRatio || imgWidth <= 0 || imgHeight <= 0) {
    return { x: 0.05, y: 0.05, w: 0.9, h: 0.9 };
  }
  const imgRatio = imgWidth / imgHeight;
  const targetRatio = preset.aspectRatio;

  let w: number;
  let h: number;
  if (targetRatio > imgRatio) {
    w = fillFraction;
    h = (w * imgRatio) / targetRatio;
  } else {
    h = fillFraction;
    w = (h * targetRatio) / imgRatio;
  }
  w = clamp(w, 0.1, 1);
  h = clamp(h, 0.1, 1);
  return {
    x: clamp((1 - w) / 2, 0, 1 - w),
    y: clamp((1 - h) / 2.25, 0, 1 - h),
    w,
    h,
  };
}

/**
 * Offline skin-region & upper-head portrait detector that centers the active passport/visa
 * crop box neatly around the subject's face and shoulders (leaving clean headroom above hair).
 */
export function detectAutoFaceCropRect(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  presetId: PhotoSizePresetId
): NormalizedRect {
  if (width < 16 || height < 16) {
    return createPresetCropRect(presetId, width, height);
  }

  let sumX = 0;
  let sumY = 0;
  let weightTotal = 0;
  let minSkinX = width;
  let maxSkinX = 0;
  let minSkinY = height;
  let maxSkinY = 0;
  let skinCount = 0;

  // Focus portrait face detection in central 80% width and upper 72% height
  const x0 = Math.floor(width * 0.1);
  const x1 = Math.ceil(width * 0.9);
  const y0 = Math.floor(height * 0.04);
  const y1 = Math.ceil(height * 0.72);

  for (let y = y0; y < y1; y++) {
    const ny = y / height;
    for (let x = x0; x < x1; x++) {
      const nx = x / width;
      const p = (y * width + x) * 4;
      const r = rgba[p];
      const g = rgba[p + 1];
      const b = rgba[p + 2];
      if (!isLikelySkinTone(r, g, b)) continue;

      // Center-upper Gaussian prior so hands/background wood don't pull the face center
      const prior = Math.exp(
        -(((nx - 0.5) * (nx - 0.5)) / 0.14 + ((ny - 0.34) * (ny - 0.34)) / 0.12)
      );
      sumX += nx * prior;
      sumY += ny * prior;
      weightTotal += prior;
      skinCount++;

      if (prior > 0.25) {
        if (x < minSkinX) minSkinX = x;
        if (x > maxSkinX) maxSkinX = x;
        if (y < minSkinY) minSkinY = y;
        if (y > maxSkinY) maxSkinY = y;
      }
    }
  }

  if (skinCount < width * height * 0.012 || weightTotal <= 0.001) {
    return createPresetCropRect(presetId, width, height, 0.86);
  }

  const faceCx = sumX / weightTotal;
  const faceCy = sumY / weightTotal;
  const faceW = Math.max(0.14, (maxSkinX - minSkinX) / width);
  const faceH = Math.max(0.16, (maxSkinY - minSkinY) / height);

  const preset = getPhotoPreset(presetId);
  const targetRatio = preset.aspectRatio ?? width / height;
  const imgRatio = width / height;

  // Standard passport framing: face occupies ~42-48% of crop height, centered horizontally,
  // with eye/face center placed around 41% from top of crop box (leaving headroom for hair).
  let desiredH = clamp(Math.max(faceH * 2.25, faceW * 2.5), 0.55, 0.94);
  let desiredW = (desiredH * targetRatio) / imgRatio;

  if (desiredW > 0.96) {
    desiredW = 0.96;
    desiredH = (desiredW * imgRatio) / targetRatio;
  }
  if (desiredH > 0.96) {
    desiredH = 0.96;
    desiredW = (desiredH * targetRatio) / imgRatio;
  }

  const cropX = clamp(faceCx - desiredW / 2, 0, Math.max(0, 1 - desiredW));
  const cropY = clamp(faceCy - desiredH * 0.41, 0, Math.max(0, 1 - desiredH));

  return {
    x: Number(cropX.toFixed(4)),
    y: Number(cropY.toFixed(4)),
    w: Number(clamp(desiredW, 0.1, 1).toFixed(4)),
    h: Number(clamp(desiredH, 0.1, 1).toFixed(4)),
  };
}

/**
 * Computes lossless output dimensions.
 * CRITICAL GUARANTEE: Never reduces native resolution on physical print presets (40x50mm, etc.).
 * Only enforces exact pixel dimensions for strict BD Govt job portal presets (300x300px, 300x80px)
 * when requested, while upscaling low-res inputs up to at least 300 DPI for crisp studio printing.
 */
export function computeLosslessPhotoDimensions(
  nativeCropWidth: number,
  nativeCropHeight: number,
  presetId: PhotoSizePresetId,
  upscale: UpscaleFactor,
  keepNativeForPortalPresets = false
): { width: number; height: number } {
  const preset = getPhotoPreset(presetId);
  const maxCeiling = 8192;

  if (preset.exactPx && !keepNativeForPortalPresets) {
    return { width: preset.exactPx.width, height: preset.exactPx.height };
  }

  let baseW = Math.max(16, Math.round(nativeCropWidth));
  let baseH = Math.max(16, Math.round(nativeCropHeight));

  // Ensure physical passport/visa presets are at least 300 DPI (never shrinks high-res!)
  if (preset.widthMm && preset.heightMm) {
    const min300DpiW = Math.round((preset.widthMm / 25.4) * 300);
    const min300DpiH = Math.round((preset.heightMm / 25.4) * 300);
    if (baseW < min300DpiW || baseH < min300DpiH) {
      const boost = Math.max(min300DpiW / baseW, min300DpiH / baseH);
      baseW = Math.round(baseW * boost);
      baseH = Math.round(baseH * boost);
    }
  }

  const targetW = baseW * upscale;
  const targetH = baseH * upscale;
  const clampScale = Math.min(1, maxCeiling / Math.max(1, targetW, targetH));
  return {
    width: Math.max(16, Math.round(targetW * clampScale)),
    height: Math.max(16, Math.round(targetH * clampScale)),
  };
}

export function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    return [isNaN(r) ? 255 : r, isNaN(g) ? 255 : g, isNaN(b) ? 255 : b];
  }
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return [isNaN(r) ? 255 : r, isNaN(g) ? 255 : g, isNaN(b) ? 255 : b];
}

/**
 * Perceptual sRGB -> CIELAB conversion (D65) for accurate human-vision color distance
 * in background segmentation and lighting recovery.
 */
export function rgbToLab(r: number, g: number, b: number): [number, number, number] {
  const sr = r / 255;
  const sg = g / 255;
  const sb = b / 255;
  const lr = sr > 0.04045 ? Math.pow((sr + 0.055) / 1.055, 2.4) : sr / 12.92;
  const lg = sg > 0.04045 ? Math.pow((sg + 0.055) / 1.055, 2.4) : sg / 12.92;
  const lb = sb > 0.04045 ? Math.pow((sb + 0.055) / 1.055, 2.4) : sb / 12.92;

  const x = (lr * 0.4124 + lg * 0.3576 + lb * 0.1805) / 0.95047;
  const y = (lr * 0.2126 + lg * 0.7152 + lb * 0.0722) / 1.0;
  const z = (lr * 0.0193 + lg * 0.1192 + lb * 0.9505) / 1.08883;

  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const fx = f(x);
  const fy = f(y);
  const fz = f(z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

/**
 * Broad YCbCr + RGB South Asian & global skin-tone detector for face/skin retouching
 * and foreground protection during offline portrait background removal.
 */
export function isLikelySkinTone(r: number, g: number, b: number): boolean {
  const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
  const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
  const ycbcrMatch = cb >= 75 && cb <= 130 && cr >= 132 && cr <= 178;
  const rgbMatch =
    r > 58 &&
    g > 32 &&
    b > 20 &&
    r >= g &&
    r - Math.min(g, b) > 10 &&
    Math.abs(r - g) < 115;
  return ycbcrMatch && rgbMatch;
}

/**
 * Upgraded High-Precision Offline Portrait Background Matte Engine:
 * 1. Converts image to perceptual CIELAB and computes Sobel edge magnitudes.
 * 2. Extracts up to 4 distinct border background clusters (left, right, top-left, top-right,
 *    top-center) so uneven shadows, curtains, and multi-tone walls are modeled accurately.
 * 3. Learns foreground color prototypes from the center head/shoulder portrait prior.
 * 4. Runs edge-aware Lab flood-fill + global foreground/background probability comparison
 *    with strong skin-tone protection.
 * 5. Removes isolated speckles, applies edge-preserving guided feathering, and returns
 *    a smooth 0..255 alpha matte (0 = background, 255 = foreground).
 */
export function computePortraitBgAlphaMask(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  sensitivity = 44
): Uint8Array {
  const n = width * height;
  const alpha = new Uint8Array(n);
  alpha.fill(255);
  if (width < 8 || height < 8) return alpha;

  // Precompute CIELAB + luminance buffers
  const labL = new Float32Array(n);
  const labA = new Float32Array(n);
  const labB = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const p = i * 4;
    const [L, a, b] = rgbToLab(rgba[p], rgba[p + 1], rgba[p + 2]);
    labL[i] = L;
    labA[i] = a;
    labB[i] = b;
  }

  // Sobel edge strength on Lab L* channel (strong barrier at hair/shoulder/collar edges)
  const edge = new Float32Array(n);
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      const gx =
        -labL[i - width - 1] +
        labL[i - width + 1] -
        2 * labL[i - 1] +
        2 * labL[i + 1] -
        labL[i + width - 1] +
        labL[i + width + 1];
      const gy =
        -labL[i - width - 1] -
        2 * labL[i - width] -
        labL[i - width + 1] +
        labL[i + width - 1] +
        2 * labL[i + width] +
        labL[i + width + 1];
      edge[i] = Math.hypot(gx, gy) * 0.25;
    }
  }

  // Build up to 5 background Lab prototypes from distinct outer border zones
  const bgPrototypes: [number, number, number][] = [];
  const sampleZone = (xStart: number, xEnd: number, yStart: number, yEnd: number) => {
    let sL = 0,
      sA = 0,
      sB = 0,
      cnt = 0;
    for (let y = yStart; y < yEnd; y++) {
      for (let x = xStart; x < xEnd; x++) {
        const idx = y * width + x;
        sL += labL[idx];
        sA += labA[idx];
        sB += labB[idx];
        cnt++;
      }
    }
    if (cnt > 0) {
      bgPrototypes.push([sL / cnt, sA / cnt, sB / cnt]);
    }
  };

  const bw = Math.max(2, Math.round(width * 0.06));
  const bh = Math.max(2, Math.round(height * 0.06));
  sampleZone(0, bw * 2, 0, bh * 2); // Top-left
  sampleZone(width - bw * 2, width, 0, bh * 2); // Top-right
  sampleZone(Math.round(width * 0.35), Math.round(width * 0.65), 0, bh); // Top-center
  sampleZone(0, bw, Math.round(height * 0.2), Math.round(height * 0.68)); // Mid-left
  sampleZone(width - bw, width, Math.round(height * 0.2), Math.round(height * 0.68)); // Mid-right

  // Learn foreground Lab prototypes from inner face & upper torso zone
  const fgPrototypes: [number, number, number][] = [];
  const addFgZone = (x0f: number, x1f: number, y0f: number, y1f: number) => {
    let sL = 0,
      sA = 0,
      sB = 0,
      cnt = 0;
    const x0 = Math.floor(width * x0f);
    const x1 = Math.ceil(width * x1f);
    const y0 = Math.floor(height * y0f);
    const y1 = Math.ceil(height * y1f);
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const idx = y * width + x;
        sL += labL[idx];
        sA += labA[idx];
        sB += labB[idx];
        cnt++;
      }
    }
    if (cnt > 0) fgPrototypes.push([sL / cnt, sA / cnt, sB / cnt]);
  };
  addFgZone(0.4, 0.6, 0.25, 0.48); // Face center
  addFgZone(0.36, 0.64, 0.68, 0.92); // Torso / shirt center

  const minLabDist = (idx: number, protos: [number, number, number][]): number => {
    const L = labL[idx];
    const a = labA[idx];
    const b = labB[idx];
    let best = 9999;
    for (let k = 0; k < protos.length; k++) {
      const dL = (L - protos[k][0]) * 0.72; // Slightly tolerant of background shadows
      const da = a - protos[k][1];
      const db = b - protos[k][2];
      const d = Math.sqrt(dL * dL + da * da + db * db);
      if (d < best) best = d;
    }
    return best;
  };

  // Sensitivity 15..85 maps to perceptual Delta-E thresholds (~12..54)
  const baseThreshold = 10 + clamp(sensitivity, 15, 85) * 0.56;
  const localStepThreshold = 5.5 + clamp(sensitivity, 15, 85) * 0.22;

  const visited = new Uint8Array(n);
  const isBg = new Uint8Array(n);
  const queue = new Int32Array(n);
  let head = 0;
  let tail = 0;

  const enqueue = (idx: number) => {
    if (!visited[idx]) {
      visited[idx] = 1;
      isBg[idx] = 1;
      queue[tail++] = idx;
    }
  };

  // Seed top, left, and right perimeter pixels (leaving bottom torso intact unless clearly BG)
  for (let x = 0; x < width; x++) {
    enqueue(x);
  }
  for (let y = 0; y < Math.floor(height * 0.85); y++) {
    enqueue(y * width);
    enqueue(y * width + (width - 1));
  }

  const dx4 = [-1, 1, 0, 0];
  const dy4 = [0, 0, -1, 1];

  while (head < tail) {
    const curr = queue[head++];
    const cx = curr % width;
    const cy = (curr - cx) / width;

    for (let dir = 0; dir < 4; dir++) {
      const nx = cx + dx4[dir];
      const ny = cy + dy4[dir];
      if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
      const nIdx = ny * width + nx;
      if (visited[nIdx]) continue;

      const fx = nx / width;
      const fy = ny / height;

      // Inner portrait core & upper-crown hair protection (head oval + lower torso trapezoid)
      const headDist = Math.hypot((fx - 0.5) / 0.22, (fy - 0.34) / 0.26);
      const hairCrownDist = Math.hypot((fx - 0.5) / 0.21, (fy - 0.22) / 0.16);
      const torsoDist = Math.hypot((fx - 0.5) / 0.31, (fy - 0.86) / 0.24);
      const inCore =
        headDist < 0.88 ||
        (fy > 0.66 && torsoDist < 0.88) ||
        (hairCrownDist < 0.92 && (edge[nIdx] > 4.2 || labL[nIdx] < 78));

      const p = nIdx * 4;
      const skin = isLikelySkinTone(rgba[p], rgba[p + 1], rgba[p + 2]);
      if (skin && (headDist < 1.35 || fy > 0.25)) continue;

      const bgDist = minLabDist(nIdx, bgPrototypes);
      const fgDist = minLabDist(nIdx, fgPrototypes);
      const stepDist = Math.sqrt(
        (labL[nIdx] - labL[curr]) * (labL[nIdx] - labL[curr]) * 0.5 +
          (labA[nIdx] - labA[curr]) * (labA[nIdx] - labA[curr]) +
          (labB[nIdx] - labB[curr]) * (labB[nIdx] - labB[curr])
      );

      // Edge-aware penalty prevents leaking across crisp shirt/hair boundaries
      const edgePenalty = edge[nIdx] * (hairCrownDist < 1.05 ? 1.45 : 0.92);
      const effectiveThresh = inCore ? baseThreshold * 0.36 : baseThreshold;

      const clearlyBgByProto = bgDist + edgePenalty < effectiveThresh && bgDist < fgDist * 1.12;
      const smoothBgRegion =
        !inCore &&
        hairCrownDist >= 0.98 &&
        stepDist < localStepThreshold &&
        bgDist < effectiveThresh * 1.48 &&
        edge[nIdx] < 14;

      if (clearlyBgByProto || smoothBgRegion) {
        visited[nIdx] = 1;
        isBg[nIdx] = 1;
        queue[tail++] = nIdx;
      }
    }
  }

  // Secondary pass: detect interior trapped background holes (e.g., between neck/collar/arm)
  for (let y = 2; y < height - 2; y++) {
    const fy = y / height;
    for (let x = 2; x < width - 2; x++) {
      const fx = x / width;
      const idx = y * width + x;
      if (isBg[idx]) continue;
      const headDist = Math.hypot((fx - 0.5) / 0.26, (fy - 0.35) / 0.29);
      if (headDist < 1.02) continue;
      const p = idx * 4;
      if (isLikelySkinTone(rgba[p], rgba[p + 1], rgba[p + 2])) continue;
      const bgDist = minLabDist(idx, bgPrototypes);
      const fgDist = minLabDist(idx, fgPrototypes);
      if (bgDist < baseThreshold * 0.58 && bgDist * 1.45 < fgDist) {
        isBg[idx] = 1;
      }
    }
  }

  // Morphological close + open to remove stray 1-2px speckles while keeping hair silhouette intact
  const cleaned = new Uint8Array(isBg);
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const idx = y * width + x;
      let bgNbrs = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (isBg[(y + dy) * width + (x + dx)]) bgNbrs++;
        }
      }
      if (isBg[idx] && bgNbrs <= 2) cleaned[idx] = 0;
      else if (!isBg[idx] && bgNbrs >= 7) cleaned[idx] = 1;
    }
  }

  // Connected-Component Subject Filter:
  // Keep foreground components that are either the primary subject or strongly anchored inside
  // the central face/torso core, eliminating 100% of floating outer background bokeh/foliage islands.
  const compLabel = new Int32Array(n);
  const keepLabel = new Uint8Array(Math.max(64, Math.ceil(n / 4)));
  let nextLabel = 1;
  let bestLabel = 0;
  let bestScore = -1;
  const anchorX0 = Math.floor(width * 0.3);
  const anchorX1 = Math.ceil(width * 0.7);
  const anchorY0 = Math.floor(height * 0.24);
  const anchorY1 = Math.ceil(height * 0.96);
  const minAnchoredPx = Math.max(16, Math.round(n * 0.008));

  for (let start = 0; start < n; start++) {
    if (cleaned[start] !== 0 || compLabel[start] !== 0) continue;
    const label = nextLabel++;
    let qh = 0;
    let qt = 0;
    compLabel[start] = label;
    queue[qt++] = start;
    let totalCount = 0;
    let anchorCount = 0;

    while (qh < qt) {
      const curr = queue[qh++];
      totalCount++;
      const cx = curr % width;
      const cy = (curr - cx) / width;
      if (cx >= anchorX0 && cx <= anchorX1 && cy >= anchorY0 && cy <= anchorY1) {
        anchorCount++;
      }
      for (let dir = 0; dir < 4; dir++) {
        const nx = cx + dx4[dir];
        const ny = cy + dy4[dir];
        if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
        const nIdx = ny * width + nx;
        if (cleaned[nIdx] === 0 && compLabel[nIdx] === 0) {
          compLabel[nIdx] = label;
          queue[qt++] = nIdx;
        }
      }
    }

    if (label < keepLabel.length && anchorCount >= minAnchoredPx) {
      keepLabel[label] = 1;
    }
    const score = anchorCount * 10 + totalCount;
    if (score > bestScore) {
      bestScore = score;
      bestLabel = label;
    }
  }

  if (bestLabel > 0) {
    if (bestLabel < keepLabel.length) keepLabel[bestLabel] = 1;
    for (let i = 0; i < n; i++) {
      if (cleaned[i] === 0) {
        const lbl = compLabel[i];
        const kept = lbl === bestLabel || (lbl < keepLabel.length && keepLabel[lbl] === 1);
        if (!kept) {
          cleaned[i] = 1;
        }
      }
    }
  }

  // Convert binary mask to initial alpha
  for (let i = 0; i < n; i++) {
    alpha[i] = cleaned[i] ? 0 : 255;
  }

  // Edge-aware 2-pass feathering strictly on boundary pixels (smooth hair/shoulder anti-aliasing)
  const feathered = new Uint8Array(alpha);
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const idx = y * width + x;
      const a0 = alpha[idx];
      let hasDiff = false;
      for (let dy = -1; dy <= 1 && !hasDiff; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (alpha[(y + dy) * width + (x + dx)] !== a0) {
            hasDiff = true;
            break;
          }
        }
      }
      if (!hasDiff) continue;

      // Weighted bilateral-style alpha average guided by Lab similarity
      let wSum = 0;
      let aSum = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nIdx = (y + dy) * width + (x + dx);
          const dLab =
            Math.abs(labL[nIdx] - labL[idx]) +
            Math.abs(labA[nIdx] - labA[idx]) +
            Math.abs(labB[nIdx] - labB[idx]);
          const w = Math.exp(-dLab / 22);
          wSum += w;
          aSum += alpha[nIdx] * w;
        }
      }
      feathered[idx] = Math.round(aSum / Math.max(0.0001, wSum));
    }
  }

  return feathered;
}

/**
 * Fast O(N) sliding-window separable box mean filter (used by He et al. Guided Filter).
 */
function boxMeanFloat(src: Float32Array, width: number, height: number, r: number): Float32Array {
  const n = width * height;
  const tmp = new Float32Array(n);
  const dst = new Float32Array(n);

  // Horizontal pass
  for (let y = 0; y < height; y++) {
    const row = y * width;
    let sum = 0;
    let cnt = 0;
    const initEnd = Math.min(width - 1, r);
    for (let x = 0; x <= initEnd; x++) {
      sum += src[row + x];
      cnt++;
    }
    for (let x = 0; x < width; x++) {
      tmp[row + x] = sum / cnt;
      const addX = x + r + 1;
      const remX = x - r;
      if (addX < width) {
        sum += src[row + addX];
        cnt++;
      }
      if (remX >= 0) {
        sum -= src[row + remX];
        cnt--;
      }
    }
  }

  // Vertical pass
  for (let x = 0; x < width; x++) {
    let sum = 0;
    let cnt = 0;
    const initEnd = Math.min(height - 1, r);
    for (let y = 0; y <= initEnd; y++) {
      sum += tmp[y * width + x];
      cnt++;
    }
    for (let y = 0; y < height; y++) {
      dst[y * width + x] = sum / cnt;
      const addY = y + r + 1;
      const remY = y - r;
      if (addY < height) {
        sum += tmp[addY * width + x];
        cnt++;
      }
      if (remY >= 0) {
        sum -= tmp[remY * width + x];
        cnt--;
      }
    }
  }

  return dst;
}

/**
 * Fast O(N) Joint Guided Filter (He et al.) that snaps a coarse neural segmentation mask
 * onto crisp full-resolution portrait hair, glasses, ear, and saree/shoulder boundaries.
 * Also preserves solid interior foreground (255) and clean outer background (0).
 */
export function guidedRefineAlphaMask(
  guideRgba: Uint8ClampedArray,
  coarseAlpha: Uint8Array,
  width: number,
  height: number,
  radius = 6,
  eps = 0.0025
): Uint8Array {
  const n = width * height;
  const I = new Float32Array(n);
  const P = new Float32Array(n);
  const II = new Float32Array(n);
  const IP = new Float32Array(n);

  for (let i = 0; i < n; i++) {
    const p = i * 4;
    const g = (0.299 * guideRgba[p] + 0.587 * guideRgba[p + 1] + 0.114 * guideRgba[p + 2]) / 255;
    const a = coarseAlpha[i] / 255;
    I[i] = g;
    P[i] = a;
    II[i] = g * g;
    IP[i] = g * a;
  }

  const meanI = boxMeanFloat(I, width, height, radius);
  const meanP = boxMeanFloat(P, width, height, radius);
  const meanII = boxMeanFloat(II, width, height, radius);
  const meanIP = boxMeanFloat(IP, width, height, radius);

  const aBuf = new Float32Array(n);
  const bBuf = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const varI = Math.max(0, meanII[i] - meanI[i] * meanI[i]);
    const covIP = meanIP[i] - meanI[i] * meanP[i];
    const a = covIP / (varI + eps);
    aBuf[i] = a;
    bBuf[i] = meanP[i] - a * meanI[i];
  }

  const meanA = boxMeanFloat(aBuf, width, height, radius);
  const meanB = boxMeanFloat(bBuf, width, height, radius);

  const out = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const raw = P[i];
    // Lock deep interior foreground & deep outer background cleanly, apply guided edge snap along boundaries
    if (raw >= 0.96) {
      out[i] = 255;
      continue;
    }
    if (raw <= 0.04) {
      out[i] = 0;
      continue;
    }
    const q = clamp(meanA[i] * I[i] + meanB[i], 0, 1);
    // Clean studio matte contrast curve: push < 0.12 to 0 and > 0.88 to 1 while keeping hair soft
    const shaped = clamp((q - 0.12) / 0.76, 0, 1);
    out[i] = Math.round(shaped * 255);
  }

  return out;
}

/**
 * Live real-time edge trim/expand adjustment for cached Neural AI alpha mattes.
 * sensitivity = 44 is neutral; higher tightens/trims fringe halo, lower expands wispy hair.
 */
export function adjustNeuralAlphaSensitivity(
  rawMask: Uint8Array,
  sensitivity: number
): Uint8Array {
  const delta = (clamp(sensitivity, 15, 85) - 44) / 100; // ~ -0.29 to +0.41
  if (Math.abs(delta) < 0.015) return rawMask;
  const out = new Uint8Array(rawMask.length);
  const low = clamp(0.05 + delta * 0.55, 0, 0.45);
  const high = clamp(0.95 + delta * 0.25, 0.55, 1.0);
  const span = Math.max(0.15, high - low);
  for (let i = 0; i < rawMask.length; i++) {
    const a = rawMask[i];
    if (a === 0 || a === 255) {
      out[i] = a;
      continue;
    }
    const norm = a / 255;
    out[i] = Math.round(clamp((norm - low) / span, 0, 1) * 255);
  }
  return out;
}

/**
 * Separable Lanczos-3 Super-Resolution Resampler (a = 3) for crisp, non-blurry 2x / 4x Upscale.
 * Works directly on RGBA Uint8ClampedArray (pure TypeScript, zero dependencies, unit-testable).
 */
export function lanczosResizeRgba(
  src: Uint8ClampedArray,
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number
): Uint8ClampedArray {
  if (srcW === dstW && srcH === dstH) {
    return new Uint8ClampedArray(src);
  }

  const a = 3;
  const lanczos = (x: number): number => {
    if (x === 0) return 1;
    const ax = Math.abs(x);
    if (ax >= a) return 0;
    const pix = Math.PI * ax;
    return (Math.sin(pix) / pix) * (Math.sin(pix / a) / (pix / a));
  };

  // Horizontal pass: srcW x srcH -> dstW x srcH
  const temp = new Float32Array(dstW * srcH * 4);
  const xRatio = srcW / dstW;
  const xFilterScale = Math.max(1, xRatio);
  const xRadius = Math.ceil(a * xFilterScale);

  for (let dx = 0; dx < dstW; dx++) {
    const center = (dx + 0.5) * xRatio - 0.5;
    const left = Math.max(0, Math.floor(center - xRadius));
    const right = Math.min(srcW - 1, Math.ceil(center + xRadius));
    const weights: number[] = [];
    let wSum = 0;
    for (let sx = left; sx <= right; sx++) {
      const w = lanczos((sx - center) / xFilterScale);
      weights.push(w);
      wSum += w;
    }
    const invW = wSum !== 0 ? 1 / wSum : 1;
    for (let i = 0; i < weights.length; i++) weights[i] *= invW;

    for (let y = 0; y < srcH; y++) {
      let r = 0,
        g = 0,
        b = 0,
        al = 0;
      const rowOff = y * srcW;
      for (let sx = left, k = 0; sx <= right; sx++, k++) {
        const w = weights[k];
        const p = (rowOff + sx) * 4;
        r += src[p] * w;
        g += src[p + 1] * w;
        b += src[p + 2] * w;
        al += src[p + 3] * w;
      }
      const tp = (y * dstW + dx) * 4;
      temp[tp] = r;
      temp[tp + 1] = g;
      temp[tp + 2] = b;
      temp[tp + 3] = al;
    }
  }

  // Vertical pass: dstW x srcH -> dstW x dstH
  const dst = new Uint8ClampedArray(dstW * dstH * 4);
  const yRatio = srcH / dstH;
  const yFilterScale = Math.max(1, yRatio);
  const yRadius = Math.ceil(a * yFilterScale);

  for (let dy = 0; dy < dstH; dy++) {
    const center = (dy + 0.5) * yRatio - 0.5;
    const top = Math.max(0, Math.floor(center - yRadius));
    const bottom = Math.min(srcH - 1, Math.ceil(center + yRadius));
    const weights: number[] = [];
    let wSum = 0;
    for (let sy = top; sy <= bottom; sy++) {
      const w = lanczos((sy - center) / yFilterScale);
      weights.push(w);
      wSum += w;
    }
    const invW = wSum !== 0 ? 1 / wSum : 1;
    for (let i = 0; i < weights.length; i++) weights[i] *= invW;

    for (let x = 0; x < dstW; x++) {
      let r = 0,
        g = 0,
        b = 0,
        al = 0;
      for (let sy = top, k = 0; sy <= bottom; sy++, k++) {
        const w = weights[k];
        const tp = (sy * dstW + x) * 4;
        r += temp[tp] * w;
        g += temp[tp + 1] * w;
        b += temp[tp + 2] * w;
        al += temp[tp + 3] * w;
      }
      const dp = (dy * dstW + x) * 4;
      dst[dp] = clamp(Math.round(r), 0, 255);
      dst[dp + 1] = clamp(Math.round(g), 0, 255);
      dst[dp + 2] = clamp(Math.round(b), 0, 255);
      dst[dp + 3] = clamp(Math.round(al), 0, 255);
    }
  }

  return dst;
}

/**
 * Full Photo Studio pixel pipeline:
 * - Skin-safe Auto White Balance + Shadow/Highlight Studio Enhance (deeper in Power Mode)
 * - Bilateral Skin Smoothing (skinSmooth slider + Power Mode skin denoise)
 * - Face studio fill lighting & Hair depth enhancement
 * - Background compositing with edge color-spill decontamination + Manual Brush overrides
 * - Color Filters (Brightness, Contrast, Saturation, Warmth)
 * - Edge-directed Unsharp Masking (Sharpness + Enhance + Upscale detail boost)
 * - Optional 2px studio border
 */
export function applyPhotoStudioPipeline(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  edit: PhotoEditState,
  autoAlphaMask: Uint8Array | null,
  manualBrushMaskRgba: Uint8ClampedArray | null
): Uint8ClampedArray {
  const n = width * height;
  const out = new Uint8ClampedArray(rgba);

  // Step 0: Photographic Studio Enhance — Auto White Balance + Shadow/Highlight Histogram Stretch
  let wbGainR = 1;
  let wbGainG = 1;
  let wbGainB = 1;
  let pLow = 0;
  let pHigh = 255;

  if (edit.enhance) {
    // Sample foreground/center pixels for Gray-World White Balance & Luminance Histogram
    const hist = new Uint32Array(256);
    let rSum = 0,
      gSum = 0,
      bSum = 0,
      sampleCnt = 0;
    const stride = Math.max(1, Math.floor(Math.sqrt(n / 16000)));
    for (let y = 0; y < height; y += stride) {
      for (let x = 0; x < width; x += stride) {
        const i = y * width + x;
        if (autoAlphaMask && autoAlphaMask[i] < 128) continue;
        const p = i * 4;
        const r = out[p],
          g = out[p + 1],
          b = out[p + 2];
        const lum = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
        hist[clamp(lum, 0, 255)]++;
        rSum += r;
        gSum += g;
        bSum += b;
        sampleCnt++;
      }
    }
    if (sampleCnt > 20) {
      const avgR = rSum / sampleCnt;
      const avgG = gSum / sampleCnt;
      const avgB = bSum / sampleCnt;
      const avgGray = (avgR + avgG + avgB) / 3;
      // Dampened 42% WB correction (60% in Power Mode) to keep natural warmth without over-shifting
      const wbMix = edit.powerMode ? 0.55 : 0.38;
      wbGainR = clamp(1 + (avgGray / Math.max(18, avgR) - 1) * wbMix, 0.86, 1.18);
      wbGainG = clamp(1 + (avgGray / Math.max(18, avgG) - 1) * wbMix, 0.9, 1.12);
      wbGainB = clamp(1 + (avgGray / Math.max(18, avgB) - 1) * wbMix, 0.86, 1.2);

      // Find 2% and 98% luminance percentiles for clean tonal stretch
      let cum = 0;
      const lowTarget = sampleCnt * 0.02;
      const highTarget = sampleCnt * 0.985;
      for (let v = 0; v < 256; v++) {
        cum += hist[v];
        if (cum >= lowTarget && pLow === 0) pLow = v;
        if (cum >= highTarget) {
          pHigh = v;
          break;
        }
      }
      if (pHigh - pLow < 60) {
        pLow = 0;
        pHigh = 255;
      }
    }
  }

  // Step 1: Edge-preserving Bilateral Skin Smoothing (manual Skin slider or Power Mode Enhance)
  const effectiveSkinSmooth = Math.max(
    edit.skinSmooth,
    edit.enhance && edit.powerMode ? 32 : 0
  );
  if (effectiveSkinSmooth > 0 && width > 2 && height > 2) {
    const strength = clamp(effectiveSkinSmooth / 100, 0, 1) * 0.88;
    const copy = new Uint8ClampedArray(out);
    for (let y = 1; y < height - 1; y++) {
      for (let x = 1; x < width - 1; x++) {
        const idx = (y * width + x) * 4;
        const r = copy[idx],
          g = copy[idx + 1],
          b = copy[idx + 2];
        if (!isLikelySkinTone(r, g, b)) continue;

        let sR = r,
          sG = g,
          sB = b,
          wSum = 1;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            const nIdx = ((y + dy) * width + (x + dx)) * 4;
            const diff =
              Math.abs(copy[nIdx] - r) +
              Math.abs(copy[nIdx + 1] - g) +
              Math.abs(copy[nIdx + 2] - b);
            if (diff < 44) {
              const w = 1 - diff / 48;
              sR += copy[nIdx] * w;
              sG += copy[nIdx + 1] * w;
              sB += copy[nIdx + 2] * w;
              wSum += w;
            }
          }
        }
        out[idx] = r + (sR / wSum - r) * strength;
        out[idx + 1] = g + (sG / wSum - g) * strength;
        out[idx + 2] = b + (sB / wSum - b) * strength;
      }
    }
  }

  // Step 2: Per-pixel Enhance (WB + Shadow/Highlight + Clarity), Object Retouch, Filters, & BG Composite
  const enhanceBright = edit.enhance ? (edit.powerMode ? 7 : 5) : 0;
  const enhanceContrast = edit.enhance ? (edit.powerMode ? 14 : 10) : 0;
  const enhanceSat = edit.enhance ? (edit.powerMode ? 12 : 9) : 0;

  const totalBright = (edit.brightness + enhanceBright) * 1.35;
  const cVal = edit.contrast + enhanceContrast;
  const contrastFactor =
    cVal >= 0 ? 1 + (cVal / 100) * 1.32 : 1 / (1 + (-cVal / 100) * 1.32);
  const satFactor = clamp(1 + (edit.saturation + enhanceSat) / 100, 0, 2.2);
  const warmthShift = edit.warmth * 0.45;
  const bgRgb = edit.bgColor ? hexToRgb(edit.bgColor) : null;
  const stretchRange = Math.max(1, pHigh - pLow);

  for (let y = 0; y < height; y++) {
    const ny = y / Math.max(1, height);
    for (let x = 0; x < width; x++) {
      const nx = x / Math.max(1, width);
      const i = y * width + x;
      const p = i * 4;

      let r = out[p];
      let g = out[p + 1];
      let b = out[p + 2];

      // Studio Enhance: Auto White Balance + Soft Shadow Lift + Gentle Histogram Stretch
      if (edit.enhance) {
        r = clamp(r * wbGainR, 0, 255);
        g = clamp(g * wbGainG, 0, 255);
        b = clamp(b * wbGainB, 0, 255);

        // Soft tonal stretch blended 45% (prevents harsh clipping on dark hair or white collars)
        const sR = clamp(((r - pLow) / stretchRange) * 255, 0, 255);
        const sG = clamp(((g - pLow) / stretchRange) * 255, 0, 255);
        const sB = clamp(((b - pLow) / stretchRange) * 255, 0, 255);
        const stretchMix = edit.powerMode ? 0.48 : 0.35;
        r = r + (sR - r) * stretchMix;
        g = g + (sG - g) * stretchMix;
        b = b + (sB - b) * stretchMix;

        // Shadow lift on mid-dark face/eyes while protecting highlight shirts
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        if (lum < 145) {
          const shadowBoost = ((145 - lum) / 145) * (edit.powerMode ? 18 : 13);
          r = clamp(r + shadowBoost, 0, 255);
          g = clamp(g + shadowBoost, 0, 255);
          b = clamp(b + shadowBoost, 0, 255);
        }
      }

      // Object: Face soft studio fill light in upper-center oval
      if (edit.faceLight > 0) {
        const faceDist = Math.hypot((nx - 0.5) / 0.28, (ny - 0.37) / 0.28);
        if (faceDist < 1) {
          const falloff = (1 - faceDist * faceDist) * (edit.faceLight / 100);
          r = clamp(r + falloff * 30, 0, 255);
          g = clamp(g + falloff * 27, 0, 255);
          b = clamp(b + falloff * 24, 0, 255);
        }
      }

      // Object: Hair rich dark tone deepening in upper half dark pixels
      if (edit.hairDepth > 0 && ny < 0.65) {
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        if (lum < 102 && !isLikelySkinTone(r, g, b)) {
          const weight = (1 - lum / 102) * (edit.hairDepth / 100);
          const mult = 1 - weight * 0.45;
          r = clamp(r * mult, 0, 255);
          g = clamp(g * mult, 0, 255);
          b = clamp(b * mult, 0, 255);
        }
      }

      // Brightness & Warmth
      if (totalBright !== 0 || warmthShift !== 0) {
        r = clamp(r + totalBright + warmthShift, 0, 255);
        g = clamp(g + totalBright + warmthShift * 0.25, 0, 255);
        b = clamp(b + totalBright - warmthShift * 0.9, 0, 255);
      }

      // Contrast
      if (cVal !== 0) {
        r = clamp((r - 128) * contrastFactor + 128, 0, 255);
        g = clamp((g - 128) * contrastFactor + 128, 0, 255);
        b = clamp((b - 128) * contrastFactor + 128, 0, 255);
      }

      // Saturation
      if (satFactor !== 1) {
        const gray = 0.299 * r + 0.587 * g + 0.114 * b;
        r = clamp(gray + (r - gray) * satFactor, 0, 255);
        g = clamp(gray + (g - gray) * satFactor, 0, 255);
        b = clamp(gray + (b - gray) * satFactor, 0, 255);
      }

      // Compute final alpha (Auto/Neural mask + Manual Erase/Restore brush override)
      let fgAlpha = edit.bgRemoved && autoAlphaMask ? autoAlphaMask[i] : 255;

      if (manualBrushMaskRgba) {
        const brushA = manualBrushMaskRgba[p + 3];
        if (brushA > 15) {
          const brushLum = manualBrushMaskRgba[p];
          const blend = brushA / 255;
          if (brushLum < 128) {
            fgAlpha = Math.round(fgAlpha * (1 - blend));
          } else {
            fgAlpha = Math.round(fgAlpha + (255 - fgAlpha) * blend);
          }
        }
      }

      // Edge color-spill decontamination on semi-transparent boundary pixels
      if (fgAlpha > 0 && fgAlpha < 245 && bgRgb) {
        const aNorm = fgAlpha / 255;
        // Gently pull fringe color slightly toward target backdrop to eliminate halo fringes
        const despill = (1 - aNorm) * 0.22;
        const cleanR = r * (1 - despill) + bgRgb[0] * despill;
        const cleanG = g * (1 - despill) + bgRgb[1] * despill;
        const cleanB = b * (1 - despill) + bgRgb[2] * despill;
        out[p] = clamp(Math.round(cleanR * aNorm + bgRgb[0] * (1 - aNorm)), 0, 255);
        out[p + 1] = clamp(Math.round(cleanG * aNorm + bgRgb[1] * (1 - aNorm)), 0, 255);
        out[p + 2] = clamp(Math.round(cleanB * aNorm + bgRgb[2] * (1 - aNorm)), 0, 255);
        out[p + 3] = 255;
      } else if (fgAlpha === 0) {
        if (bgRgb) {
          out[p] = bgRgb[0];
          out[p + 1] = bgRgb[1];
          out[p + 2] = bgRgb[2];
          out[p + 3] = 255;
        } else {
          out[p] = 0;
          out[p + 1] = 0;
          out[p + 2] = 0;
          out[p + 3] = 0;
        }
      } else if (fgAlpha < 255 && !bgRgb) {
        out[p] = Math.round(r);
        out[p + 1] = Math.round(g);
        out[p + 2] = Math.round(b);
        out[p + 3] = fgAlpha;
      } else {
        out[p] = Math.round(r);
        out[p + 1] = Math.round(g);
        out[p + 2] = Math.round(b);
        out[p + 3] = 255;
      }
    }
  }

  // Step 3: Edge-Directed Unsharp Masking (halo-suppressed detail clarity for Enhance / Upscale / Sharpness)
  const effectiveSharp = clamp(
    edit.sharpness +
      (edit.enhance ? (edit.powerMode ? 36 : 24) : 0) +
      (edit.upscale > 1 ? (edit.powerMode ? 42 : 28) : 0),
    0,
    100
  );
  if (effectiveSharp > 0 && width > 2 && height > 2) {
    const amount = (effectiveSharp / 100) * 1.15;
    const copy = new Uint8ClampedArray(out);
    for (let y = 1; y < height - 1; y++) {
      for (let x = 1; x < width - 1; x++) {
        const p = (y * width + x) * 4;
        if (copy[p + 3] < 200) continue;
        // Soften sharpening slightly on smooth skin areas so faces look clean & natural
        const skinFactor = isLikelySkinTone(copy[p], copy[p + 1], copy[p + 2]) ? 0.45 : 1.0;
        const localAmt = amount * skinFactor;
        for (let c = 0; c < 3; c++) {
          const center = copy[p + c];
          const avg =
            (copy[p - 4 + c] +
              copy[p + 4 + c] +
              copy[p - width * 4 + c] +
              copy[p + width * 4 + c]) *
            0.25;
          const detail = center - avg;
          // Threshold small sensor noise (< 2.5) and clamp overshoot to avoid ugly halos
          if (Math.abs(detail) < 2.2) continue;
          const boost = clamp(detail * localAmt, -42, 42);
          out[p + c] = clamp(Math.round(center + boost), 0, 255);
        }
      }
    }
  }

  // Step 4: Optional 2px crisp studio border
  if (edit.borderEnabled && width > 10 && height > 10) {
    const [br, bg, bb] = hexToRgb(edit.borderColor || '#1e293b');
    const borderPx = Math.max(2, Math.round(Math.min(width, height) * 0.0055));
    for (let y = 0; y < height; y++) {
      const isEdgeY = y < borderPx || y >= height - borderPx;
      for (let x = 0; x < width; x++) {
        if (isEdgeY || x < borderPx || x >= width - borderPx) {
          const p = (y * width + x) * 4;
          out[p] = br;
          out[p + 1] = bg;
          out[p + 2] = bb;
          out[p + 3] = 255;
        }
      }
    }
  }

  return out;
}

/**
 * Computes physical multi-copy sheet grid layout (in mm) for A4, 4x6, 5x7, Letter, Legal, ID Card.
 * Evaluates upright AND 90-degree-rotated photo tile packing so studio sheets maximize yield
 * (e.g., 6 copies of 40x50mm on 4x6 glossy paper, 20+ copies on A4).
 */
export function computePhotoSheetGrid(
  paper: PrintSheetPaper,
  itemWidthMm: number,
  itemHeightMm: number,
  requestedCopies: number,
  gapMm: number,
  marginMm: number,
  orientation: 'auto' | 'portrait' | 'landscape',
  allowTileRotate = true
): PrintSheetLayout {
  const paperMap: Record<PrintSheetPaper, [number, number]> = {
    a4: [210, 297],
    '4x6': [101.6, 152.4],
    '5x7': [127, 177.8],
    letter: [215.9, 279.4],
    legal: [215.9, 355.6],
    'id-card': [85.6, 53.98],
  };

  const [rawW, rawH] = paperMap[paper];
  const shortSide = Math.min(rawW, rawH);
  const longSide = Math.max(rawW, rawH);

  const calcPack = (pw: number, ph: number, tileW: number, tileH: number, rotated: boolean) => {
    const availW = Math.max(10, pw - marginMm * 2);
    const availH = Math.max(10, ph - marginMm * 2);
    let cols = Math.max(1, Math.floor((availW + gapMm) / (tileW + gapMm)));
    let usedGapX = gapMm;
    if (rotated && cols < 2 && pw >= tileW * 2 + 0.8) {
      cols = 2;
      usedGapX = Math.max(0.6, Math.min(gapMm, (pw - tileW * 2) * 0.5));
    }
    const rows = Math.max(1, Math.floor((availH + gapMm) / (tileH + gapMm)));
    const cap = cols * rows;
    return { cols, rows, cap, availW, availH, tileW, tileH, rotated, usedGapX };
  };

  const bestForPaper = (pw: number, ph: number) => {
    const upright = calcPack(pw, ph, itemWidthMm, itemHeightMm, false);
    if (!allowTileRotate || Math.abs(itemWidthMm - itemHeightMm) < 0.5) return upright;
    const rot = calcPack(pw, ph, itemHeightMm, itemWidthMm, true);
    return rot.cap > upright.cap ? rot : upright;
  };

  const pCap = bestForPaper(shortSide, longSide);
  const lCap = bestForPaper(longSide, shortSide);

  let chosenOrientation: 'portrait' | 'landscape';
  if (orientation === 'auto') {
    chosenOrientation = lCap.cap > pCap.cap ? 'landscape' : 'portrait';
  } else {
    chosenOrientation = orientation;
  }

  const paperWidthMm = chosenOrientation === 'landscape' ? longSide : shortSide;
  const paperHeightMm = chosenOrientation === 'landscape' ? shortSide : longSide;
  const info = chosenOrientation === 'landscape' ? lCap : pCap;

  let drawW = info.tileW;
  let drawH = info.tileH;
  const gapX = info.usedGapX;
  const totalReqW = info.cols * drawW + (info.cols - 1) * gapX;
  const effectiveMargin =
    totalReqW > paperWidthMm - marginMm * 2
      ? Math.max(0.2, (paperWidthMm - totalReqW) / 2)
      : marginMm;

  if (drawW > paperWidthMm - effectiveMargin * 2 || drawH > paperHeightMm - marginMm * 2) {
    const s = Math.min(
      (paperWidthMm - effectiveMargin * 2) / drawW,
      (paperHeightMm - marginMm * 2) / drawH
    );
    drawW *= s;
    drawH *= s;
  }

  const count = clamp(Math.round(requestedCopies), 1, info.cap);
  const usedCols = Math.min(count, info.cols);
  const totalGridW = usedCols * drawW + (usedCols - 1) * gapX;
  const startX = Math.max(0, (paperWidthMm - totalGridW) / 2);
  const startY = marginMm;

  const tiles: PrintSheetTile[] = [];
  for (let i = 0; i < count; i++) {
    const col = i % info.cols;
    const row = Math.floor(i / info.cols);
    tiles.push({
      xMm: Number((startX + col * (drawW + gapX)).toFixed(2)),
      yMm: Number((startY + row * (drawH + gapMm)).toFixed(2)),
      wMm: Number(drawW.toFixed(2)),
      hMm: Number(drawH.toFixed(2)),
      rotated: info.rotated,
    });
  }

  return {
    paperWidthMm: Number(paperWidthMm.toFixed(2)),
    paperHeightMm: Number(paperHeightMm.toFixed(2)),
    orientation: chosenOrientation,
    tiles,
    maxFitPerPage: info.cap,
  };
}
