import type {
  CropAspectPreset,
  CropQuad,
  EditState,
  HistoryStack,
  PrintPlacement,
  PrintSettings,
} from '../types/document';

export function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

export function createFullQuad(): CropQuad {
  return {
    tl: { x: 0, y: 0 },
    tr: { x: 1, y: 0 },
    br: { x: 1, y: 1 },
    bl: { x: 0, y: 1 },
  };
}

export function cloneQuad(quad: CropQuad): CropQuad {
  return {
    tl: { x: quad.tl.x, y: quad.tl.y },
    tr: { x: quad.tr.x, y: quad.tr.y },
    br: { x: quad.br.x, y: quad.br.y },
    bl: { x: quad.bl.x, y: quad.bl.y },
  };
}

export function isFullQuad(quad: CropQuad, epsilon = 0.002): boolean {
  return (
    Math.abs(quad.tl.x) <= epsilon &&
    Math.abs(quad.tl.y) <= epsilon &&
    Math.abs(quad.tr.x - 1) <= epsilon &&
    Math.abs(quad.tr.y) <= epsilon &&
    Math.abs(quad.br.x - 1) <= epsilon &&
    Math.abs(quad.br.y - 1) <= epsilon &&
    Math.abs(quad.bl.x) <= epsilon &&
    Math.abs(quad.bl.y - 1) <= epsilon
  );
}

export function createDefaultEditState(): EditState {
  return {
    crop: createFullQuad(),
    rotation: 0,
    straighten: 0,
    flipH: false,
    flipV: false,
    magic: 'none',
    mode: 'normal',
    black: 0,
    color: 0,
    contrast: 0,
    whitePoint: 0,
    sharpness: 0,
    denoise: 0,
    upscale: 1,
  };
}

export function createDefaultPrintSettings(): PrintSettings {
  return {
    paperSize: 'a4',
    margin: 'narrow',
    orientation: 'auto',
    exportFormat: 'png',
    exportQuality: 0.92,
  };
}

export function cloneEditState(state: EditState): EditState {
  return {
    ...state,
    crop: cloneQuad(state.crop),
  };
}

export function areEditStatesEqual(a: EditState, b: EditState): boolean {
  return (
    a.rotation === b.rotation &&
    a.straighten === b.straighten &&
    a.flipH === b.flipH &&
    a.flipV === b.flipV &&
    a.magic === b.magic &&
    a.mode === b.mode &&
    a.black === b.black &&
    a.color === b.color &&
    a.contrast === b.contrast &&
    a.whitePoint === b.whitePoint &&
    a.sharpness === b.sharpness &&
    a.denoise === b.denoise &&
    a.upscale === b.upscale &&
    Math.abs(a.crop.tl.x - b.crop.tl.x) < 1e-4 &&
    Math.abs(a.crop.tl.y - b.crop.tl.y) < 1e-4 &&
    Math.abs(a.crop.tr.x - b.crop.tr.x) < 1e-4 &&
    Math.abs(a.crop.tr.y - b.crop.tr.y) < 1e-4 &&
    Math.abs(a.crop.br.x - b.crop.br.x) < 1e-4 &&
    Math.abs(a.crop.br.y - b.crop.br.y) < 1e-4 &&
    Math.abs(a.crop.bl.x - b.crop.bl.x) < 1e-4 &&
    Math.abs(a.crop.bl.y - b.crop.bl.y) < 1e-4
  );
}

export function createHistory<T>(initial: T): HistoryStack<T> {
  return {
    past: [],
    present: initial,
    future: [],
  };
}

export function pushHistory<T>(
  stack: HistoryStack<T>,
  next: T,
  maxPast = 40
): HistoryStack<T> {
  const past = [...stack.past, stack.present];
  if (past.length > maxPast) {
    past.shift();
  }
  return {
    past,
    present: next,
    future: [],
  };
}

export function undoHistory<T>(stack: HistoryStack<T>): HistoryStack<T> {
  if (stack.past.length === 0) return stack;
  const previous = stack.past[stack.past.length - 1];
  return {
    past: stack.past.slice(0, -1),
    present: previous,
    future: [stack.present, ...stack.future],
  };
}

export function redoHistory<T>(stack: HistoryStack<T>): HistoryStack<T> {
  if (stack.future.length === 0) return stack;
  const next = stack.future[0];
  return {
    past: [...stack.past, stack.present],
    present: next,
    future: stack.future.slice(1),
  };
}

/**
 * Generates a centered rectangular CropQuad matching a desired aspect ratio
 * relative to the image's natural dimensions.
 */
export function createAspectQuad(
  aspect: CropAspectPreset,
  imageWidth: number,
  imageHeight: number
): CropQuad {
  if (aspect === 'free') {
    return {
      tl: { x: 0.06, y: 0.06 },
      tr: { x: 0.94, y: 0.06 },
      br: { x: 0.94, y: 0.94 },
      bl: { x: 0.06, y: 0.94 },
    };
  }

  const ratios: Record<Exclude<CropAspectPreset, 'free'>, number> = {
    a4: 210 / 297,
    letter: 215.9 / 279.4,
    legal: 215.9 / 355.6,
    'id-card': 85.6 / 53.98,
  };

  let targetRatio = ratios[aspect];
  const imgRatio = imageWidth / Math.max(1, imageHeight);
  // Keep natural orientation unless ID card (which is landscape)
  if (aspect !== 'id-card' && imgRatio > 1.05) {
    targetRatio = 1 / targetRatio;
  }

  let normW = 0.88;
  let normH = (normW * imageWidth) / (targetRatio * Math.max(1, imageHeight));
  if (normH > 0.88) {
    normH = 0.88;
    normW = (normH * targetRatio * imageHeight) / Math.max(1, imageWidth);
  }

  const padX = (1 - normW) / 2;
  const padY = (1 - normH) / 2;

  return {
    tl: { x: clamp(padX, 0, 0.45), y: clamp(padY, 0, 0.45) },
    tr: { x: clamp(1 - padX, 0.55, 1), y: clamp(padY, 0, 0.45) },
    br: { x: clamp(1 - padX, 0.55, 1), y: clamp(1 - padY, 0.55, 1) },
    bl: { x: clamp(padX, 0, 0.45), y: clamp(1 - padY, 0.55, 1) },
  };
}

/**
 * Automatically detects the document boundary inside a darker/contrasting
 * surrounding background (table, desk, scanner margin) using border color
 * sampling and row/column foreground density analysis.
 */
export function computeAutoCropQuad(
  rgba: Uint8ClampedArray,
  width: number,
  height: number
): CropQuad {
  if (width < 8 || height < 8) return createFullQuad();

  // Sample 4 corner patches (4x4 each) to estimate background color
  const samplePatch = (sx: number, sy: number) => {
    let r = 0, g = 0, b = 0, count = 0;
    const xEnd = Math.min(width, sx + 4);
    const yEnd = Math.min(height, sy + 4);
    for (let y = sy; y < yEnd; y++) {
      for (let x = sx; x < xEnd; x++) {
        const idx = (y * width + x) * 4;
        r += rgba[idx];
        g += rgba[idx + 1];
        b += rgba[idx + 2];
        count++;
      }
    }
    return [r / count, g / count, b / count];
  };

  const corners = [
    samplePatch(0, 0),
    samplePatch(Math.max(0, width - 4), 0),
    samplePatch(0, Math.max(0, height - 4)),
    samplePatch(Math.max(0, width - 4), Math.max(0, height - 4)),
  ];

  const bgR = (corners[0][0] + corners[1][0] + corners[2][0] + corners[3][0]) / 4;
  const bgG = (corners[0][1] + corners[1][1] + corners[2][1] + corners[3][1]) / 4;
  const bgB = (corners[0][2] + corners[1][2] + corners[2][2] + corners[3][2]) / 4;

  // Color distance threshold to separate document from surrounding surface
  const threshold = 28;
  const rowCounts = new Uint32Array(height);
  const colCounts = new Uint32Array(width);

  let minX = width;
  let maxX = 0;
  let minY = height;
  let maxY = 0;
  let fgTotal = 0;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      const dr = rgba[idx] - bgR;
      const dg = rgba[idx + 1] - bgG;
      const db = rgba[idx + 2] - bgB;
      const dist = Math.sqrt(dr * dr + dg * dg + db * db);
      if (dist > threshold) {
        rowCounts[y]++;
        colCounts[x]++;
        fgTotal++;
      }
    }
  }

  // If image has almost no distinct border or is uniform, return gentle safe trim
  if (fgTotal < width * height * 0.04) {
    return createFullQuad();
  }

  const minRowPixels = Math.max(3, Math.floor(width * 0.08));
  const minColPixels = Math.max(3, Math.floor(height * 0.08));

  for (let y = 0; y < height; y++) {
    if (rowCounts[y] >= minRowPixels) {
      minY = y;
      break;
    }
  }
  for (let y = height - 1; y >= 0; y--) {
    if (rowCounts[y] >= minRowPixels) {
      maxY = y;
      break;
    }
  }
  for (let x = 0; x < width; x++) {
    if (colCounts[x] >= minColPixels) {
      minX = x;
      break;
    }
  }
  for (let x = width - 1; x >= 0; x--) {
    if (colCounts[x] >= minColPixels) {
      maxX = x;
      break;
    }
  }

  if (maxX <= minX + 4 || maxY <= minY + 4) {
    return createFullQuad();
  }

  // Detect extreme corner points of the foreground polygon for perspective deskew
  // Using projections (x+y), (x-y) on foreground pixels inside the detected bbox
  let tlScore = Infinity, tlX = minX, tlY = minY;
  let trScore = -Infinity, trX = maxX, trY = minY;
  let brScore = -Infinity, brX = maxX, brY = maxY;
  let blScore = Infinity, blX = minX, blY = maxY;

  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const idx = (y * width + x) * 4;
      const dr = rgba[idx] - bgR;
      const dg = rgba[idx + 1] - bgG;
      const db = rgba[idx + 2] - bgB;
      if (dr * dr + dg * dg + db * db > threshold * threshold) {
        const sum = x + y;
        const diff = x - y;
        if (sum < tlScore) { tlScore = sum; tlX = x; tlY = y; }
        if (sum > brScore) { brScore = sum; brX = x; brY = y; }
        if (diff > trScore) { trScore = diff; trX = x; trY = y; }
        if (diff < blScore) { blScore = diff; blX = x; blY = y; }
      }
    }
  }

  // Verify the 4-point quad covers a sane area (>= 25% of bounding box), else fallback to bbox
  const boxArea = (maxX - minX) * (maxY - minY);
  const quadArea =
    0.5 *
    Math.abs(
      tlX * trY - trX * tlY +
      trX * brY - brX * trY +
      brX * blY - blX * brY +
      blX * tlY - tlX * blY
    );

  const useQuad = quadArea >= boxArea * 0.55;

  const pad = 0.004;
  if (useQuad) {
    return {
      tl: { x: clamp(tlX / (width - 1) - pad, 0, 0.9), y: clamp(tlY / (height - 1) - pad, 0, 0.9) },
      tr: { x: clamp(trX / (width - 1) + pad, 0.1, 1), y: clamp(trY / (height - 1) - pad, 0, 0.9) },
      br: { x: clamp(brX / (width - 1) + pad, 0.1, 1), y: clamp(brY / (height - 1) + pad, 0.1, 1) },
      bl: { x: clamp(blX / (width - 1) - pad, 0, 0.9), y: clamp(blY / (height - 1) + pad, 0.1, 1) },
    };
  }

  return {
    tl: { x: clamp(minX / (width - 1), 0, 0.9), y: clamp(minY / (height - 1), 0, 0.9) },
    tr: { x: clamp(maxX / (width - 1), 0.1, 1), y: clamp(minY / (height - 1), 0, 0.9) },
    br: { x: clamp(maxX / (width - 1), 0.1, 1), y: clamp(maxY / (height - 1), 0.1, 1) },
    bl: { x: clamp(minX / (width - 1), 0, 0.9), y: clamp(maxY / (height - 1), 0.1, 1) },
  };
}

/**
 * Solves 8x8 linear system using Gaussian elimination with partial pivoting
 * to find projective homography mapping destination rectangle (0..w, 0..h)
 * back to source quad pixel coordinates.
 */
export function computeDstToSrcHomography(
  dstW: number,
  dstH: number,
  srcQuadPx: { tl: [number, number]; tr: [number, number]; br: [number, number]; bl: [number, number] }
): number[] {
  const dstPts: [number, number][] = [
    [0, 0],
    [dstW, 0],
    [dstW, dstH],
    [0, dstH],
  ];
  const srcPts: [number, number][] = [
    srcQuadPx.tl,
    srcQuadPx.tr,
    srcQuadPx.br,
    srcQuadPx.bl,
  ];

  // Build 8x9 augmented matrix A|b for H * [u, v, 1]^T ~ [x, y, 1]^T
  const M: number[][] = [];
  for (let i = 0; i < 4; i++) {
    const [u, v] = dstPts[i];
    const [x, y] = srcPts[i];
    M.push([u, v, 1, 0, 0, 0, -x * u, -x * v, x]);
    M.push([0, 0, 0, u, v, 1, -y * u, -y * v, y]);
  }

  for (let col = 0; col < 8; col++) {
    let pivotRow = col;
    let maxVal = Math.abs(M[col][col]);
    for (let row = col + 1; row < 8; row++) {
      const val = Math.abs(M[row][col]);
      if (val > maxVal) {
        maxVal = val;
        pivotRow = row;
      }
    }
    if (pivotRow !== col) {
      const tmp = M[col];
      M[col] = M[pivotRow];
      M[pivotRow] = tmp;
    }

    const pivot = M[col][col];
    if (Math.abs(pivot) < 1e-12) continue;

    for (let j = col; j < 9; j++) {
      M[col][j] /= pivot;
    }
    for (let row = 0; row < 8; row++) {
      if (row === col) continue;
      const factor = M[row][col];
      for (let j = col; j < 9; j++) {
        M[row][j] -= factor * M[col][j];
      }
    }
  }

  return [
    M[0][8], M[1][8], M[2][8],
    M[3][8], M[4][8], M[5][8],
    M[6][8], M[7][8], 1,
  ];
}

/**
 * Computes natural output pixel dimensions for a 4-corner perspective crop.
 */
export function computeWarpedDimensions(
  srcW: number,
  srcH: number,
  quad: CropQuad
): { width: number; height: number } {
  const dist = (ax: number, ay: number, bx: number, by: number) =>
    Math.hypot((bx - ax) * srcW, (by - ay) * srcH);

  const topW = dist(quad.tl.x, quad.tl.y, quad.tr.x, quad.tr.y);
  const botW = dist(quad.bl.x, quad.bl.y, quad.br.x, quad.br.y);
  const leftH = dist(quad.tl.x, quad.tl.y, quad.bl.x, quad.bl.y);
  const rightH = dist(quad.tr.x, quad.tr.y, quad.br.x, quad.br.y);

  return {
    width: Math.max(16, Math.round(Math.max(topW, botW))),
    height: Math.max(16, Math.round(Math.max(leftH, rightH))),
  };
}

/**
 * Warps a 4-corner quadrilateral region of an RGBA buffer into a clean rectangular
 * RGBA buffer using bilinear interpolation.
 */
export function perspectiveWarpRgba(
  src: Uint8ClampedArray,
  srcW: number,
  srcH: number,
  quad: CropQuad,
  outW: number,
  outH: number
): Uint8ClampedArray {
  const H = computeDstToSrcHomography(outW - 1, outH - 1, {
    tl: [quad.tl.x * (srcW - 1), quad.tl.y * (srcH - 1)],
    tr: [quad.tr.x * (srcW - 1), quad.tr.y * (srcH - 1)],
    br: [quad.br.x * (srcW - 1), quad.br.y * (srcH - 1)],
    bl: [quad.bl.x * (srcW - 1), quad.bl.y * (srcH - 1)],
  });

  const out = new Uint8ClampedArray(outW * outH * 4);
  const maxSx = srcW - 1;
  const maxSy = srcH - 1;

  for (let y = 0; y < outH; y++) {
    for (let x = 0; x < outW; x++) {
      const denom = H[6] * x + H[7] * y + H[8];
      const sx = (H[0] * x + H[1] * y + H[2]) / denom;
      const sy = (H[3] * x + H[4] * y + H[5]) / denom;

      const outIdx = (y * outW + x) * 4;

      if (sx < 0 || sy < 0 || sx > maxSx || sy > maxSy) {
        out[outIdx] = 255;
        out[outIdx + 1] = 255;
        out[outIdx + 2] = 255;
        out[outIdx + 3] = 255;
        continue;
      }

      const x0 = Math.floor(sx);
      const y0 = Math.floor(sy);
      const x1 = Math.min(maxSx, x0 + 1);
      const y1 = Math.min(maxSy, y0 + 1);
      const fx = sx - x0;
      const fy = sy - y0;

      const w00 = (1 - fx) * (1 - fy);
      const w10 = fx * (1 - fy);
      const w01 = (1 - fx) * fy;
      const w11 = fx * fy;

      const i00 = (y0 * srcW + x0) * 4;
      const i10 = (y0 * srcW + x1) * 4;
      const i01 = (y1 * srcW + x0) * 4;
      const i11 = (y1 * srcW + x1) * 4;

      out[outIdx] = src[i00] * w00 + src[i10] * w10 + src[i01] * w01 + src[i11] * w11;
      out[outIdx + 1] = src[i00 + 1] * w00 + src[i10 + 1] * w10 + src[i01 + 1] * w01 + src[i11 + 1] * w11;
      out[outIdx + 2] = src[i00 + 2] * w00 + src[i10 + 2] * w10 + src[i01 + 2] * w01 + src[i11 + 2] * w11;
      out[outIdx + 3] = 255;
    }
  }

  return out;
}

/**
 * Builds an integral image (summed-area table) over a single-channel luminance array
 * for O(1) local box-mean computation (used in Shadow Removal & Adaptive B&W).
 */
function buildIntegralImage(gray: Float32Array, width: number, height: number): Float64Array {
  const stride = width + 1;
  const integral = new Float64Array(stride * (height + 1));
  for (let y = 0; y < height; y++) {
    let rowSum = 0;
    const rowOffset = (y + 1) * stride;
    const prevRowOffset = y * stride;
    const grayOffset = y * width;
    for (let x = 0; x < width; x++) {
      rowSum += gray[grayOffset + x];
      integral[rowOffset + x + 1] = integral[prevRowOffset + x + 1] + rowSum;
    }
  }
  return integral;
}

function queryLocalMean(
  integral: Float64Array,
  width: number,
  height: number,
  cx: number,
  cy: number,
  radius: number
): number {
  const x0 = Math.max(0, cx - radius);
  const y0 = Math.max(0, cy - radius);
  const x1 = Math.min(width - 1, cx + radius);
  const y1 = Math.min(height - 1, cy + radius);
  const stride = width + 1;
  const sum =
    integral[(y1 + 1) * stride + (x1 + 1)] -
    integral[y0 * stride + (x1 + 1)] -
    integral[(y1 + 1) * stride + x0] +
    integral[y0 * stride + x0];
  const area = (x1 - x0 + 1) * (y1 - y0 + 1);
  return sum / area;
}

/**
 * Runs the complete document enhancement pipeline on an RGBA buffer in-place.
 * Handles Magic presets (Color, Grayscale, B&W Print, Shadow Fix, ID/NID),
 * Color Modes (Normal, Grayscale, Color, Eco Toner), and fine adjustments
 * (Black, Color, Contrast, White Point, Denoise, Sharpness).
 */
export function applyDocumentFilters(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  edit: EditState
): Uint8ClampedArray {
  const n = width * height;
  const out = new Uint8ClampedArray(rgba);

  // Step 1: Optional Denoise (gentle 3x3 edge-preserving background smoother)
  if (edit.denoise > 0 && width > 2 && height > 2) {
    const strength = clamp(edit.denoise / 100, 0, 1);
    const edgeThreshold = 26 + strength * 22;
    const copy = new Uint8ClampedArray(out);
    for (let y = 1; y < height - 1; y++) {
      for (let x = 1; x < width - 1; x++) {
        const idx = (y * width + x) * 4;
        const cR = copy[idx];
        const cG = copy[idx + 1];
        const cB = copy[idx + 2];
        let sumR = cR, sumG = cG, sumB = cB, wSum = 1;

        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            const nIdx = ((y + dy) * width + (x + dx)) * 4;
            const diff =
              Math.abs(copy[nIdx] - cR) +
              Math.abs(copy[nIdx + 1] - cG) +
              Math.abs(copy[nIdx + 2] - cB);
            if (diff < edgeThreshold * 3) {
              sumR += copy[nIdx];
              sumG += copy[nIdx + 1];
              sumB += copy[nIdx + 2];
              wSum++;
            }
          }
        }
        out[idx] = cR + ((sumR / wSum) - cR) * strength;
        out[idx + 1] = cG + ((sumG / wSum) - cG) * strength;
        out[idx + 2] = cB + ((sumB / wSum) - cB) * strength;
      }
    }
  }

  // Step 2: Magic Scan Presets (local illumination normalization & adaptive document clean)
  if (edit.magic !== 'none') {
    const lum = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const p = i * 4;
      lum[i] = 0.299 * out[p] + 0.587 * out[p + 1] + 0.114 * out[p + 2];
    }

    const needsLocal =
      edit.magic === 'color' ||
      edit.magic === 'grayscale' ||
      edit.magic === 'bw' ||
      edit.magic === 'shadow';

    const integral = needsLocal ? buildIntegralImage(lum, width, height) : null;
    const radius = Math.max(8, Math.min(44, Math.round(Math.min(width, height) * 0.045)));

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = y * width + x;
        const p = i * 4;
        let r = out[p];
        let g = out[p + 1];
        let b = out[p + 2];
        const l = lum[i];

        if (edit.magic === 'shadow' && integral) {
          const localMean = Math.max(24, queryLocalMean(integral, width, height, x, y, radius));
          // Divide out uneven shadow lighting while preserving paper white
          const gain = clamp(238 / localMean, 0.85, 2.35);
          r = clamp(r * gain, 0, 255);
          g = clamp(g * gain, 0, 255);
          b = clamp(b * gain, 0, 255);
        } else if (edit.magic === 'color' && integral) {
          const localMean = Math.max(28, queryLocalMean(integral, width, height, x, y, radius));
          const gain = clamp(248 / localMean, 0.9, 2.5);
          r = clamp(r * gain, 0, 255);
          g = clamp(g * gain, 0, 255);
          b = clamp(b * gain, 0, 255);

          // Push near-white paper cleanly to white, deepen dark ink & boost stamp chroma
          const nl = 0.299 * r + 0.587 * g + 0.114 * b;
          if (nl > 218) {
            const blend = clamp((nl - 218) / 28, 0, 1);
            r = r + (255 - r) * blend;
            g = g + (255 - g) * blend;
            b = b + (255 - b) * blend;
          } else {
            // Subtle contrast & saturation lift for crisp color scans
            const sat = 1.28;
            r = clamp(nl + (r - nl) * sat, 0, 255);
            g = clamp(nl + (g - nl) * sat, 0, 255);
            b = clamp(nl + (b - nl) * sat, 0, 255);
            r = clamp((r - 128) * 1.18 + 122, 0, 255);
            g = clamp((g - 128) * 1.18 + 122, 0, 255);
            b = clamp((b - 128) * 1.18 + 122, 0, 255);
          }
        } else if (edit.magic === 'grayscale' && integral) {
          const localMean = Math.max(28, queryLocalMean(integral, width, height, x, y, radius));
          let v = clamp((l / localMean) * 246, 0, 255);
          // Clean paper threshold + crisp ink curve
          if (v > 214) {
            v = 255;
          } else {
            v = clamp((v - 115) * 1.48 + 115, 0, 255);
          }
          r = g = b = v;
        } else if (edit.magic === 'bw' && integral) {
          const bwRadius = Math.max(6, Math.min(24, Math.round(Math.min(width, height) * 0.025)));
          const localMean = queryLocalMean(integral, width, height, x, y, bwRadius);
          // Adaptive local thresholding (clean text extraction regardless of shadows)
          const threshold = localMean * 0.89 - 4;
          const v = l < threshold ? 12 : 255;
          r = g = b = v;
        } else if (edit.magic === 'id-card') {
          // Balanced clarity for NID/Smart cards without clipping portrait highlights
          const sat = 1.15;
          r = clamp(l + (r - l) * sat, 0, 255);
          g = clamp(l + (g - l) * sat, 0, 255);
          b = clamp(l + (b - l) * sat, 0, 255);
          r = clamp((r - 128) * 1.16 + 132, 0, 255);
          g = clamp((g - 128) * 1.16 + 132, 0, 255);
          b = clamp((b - 128) * 1.16 + 132, 0, 255);
        }

        out[p] = r;
        out[p + 1] = g;
        out[p + 2] = b;
      }
    }
  }

  // Step 3: Color Mode + Slider Adjustments (Black, Color, Contrast, White Point)
  const blackShift = edit.black * 0.85; // positive deepens blacks / lowers black point
  const whiteShift = edit.whitePoint * 0.9; // positive brightens whites / lifts paper
  const contrastFactor =
    edit.contrast >= 0
      ? 1 + (edit.contrast / 100) * 1.45
      : 1 / (1 + (-edit.contrast / 100) * 1.45);
  const satFactor = clamp(1 + edit.color / 100, 0, 2.5);

  for (let i = 0; i < n; i++) {
    const p = i * 4;
    let r = out[p];
    let g = out[p + 1];
    let b = out[p + 2];

    // Mode transformations
    if (edit.mode === 'grayscale') {
      const gray = 0.299 * r + 0.587 * g + 0.114 * b;
      r = g = b = gray;
    } else if (edit.mode === 'color') {
      const gray = 0.299 * r + 0.587 * g + 0.114 * b;
      r = clamp(gray + (r - gray) * 1.35, 0, 255);
      g = clamp(gray + (g - gray) * 1.35, 0, 255);
      b = clamp(gray + (b - gray) * 1.35, 0, 255);
    } else if (edit.mode === 'eco') {
      // Toner-saver mode: aggressively whiten light/mid background while keeping ink readable
      const gray = 0.299 * r + 0.587 * g + 0.114 * b;
      if (gray > 186) {
        r = g = b = 255;
      } else {
        r = clamp(r * 0.95 + 14, 0, 255);
        g = clamp(g * 0.95 + 14, 0, 255);
        b = clamp(b * 0.95 + 14, 0, 255);
      }
    }

    // Apply Black point (affects darker tones stronger than highlights)
    if (blackShift !== 0) {
      const darkWeightR = 1 - r / 255;
      const darkWeightG = 1 - g / 255;
      const darkWeightB = 1 - b / 255;
      r = clamp(r - blackShift * darkWeightR * 1.25, 0, 255);
      g = clamp(g - blackShift * darkWeightG * 1.25, 0, 255);
      b = clamp(b - blackShift * darkWeightB * 1.25, 0, 255);
    }

    // Apply White point / brightness (affects highlights & paper tones stronger)
    if (whiteShift !== 0) {
      const lightWeightR = 0.35 + 0.65 * (r / 255);
      const lightWeightG = 0.35 + 0.65 * (g / 255);
      const lightWeightB = 0.35 + 0.65 * (b / 255);
      r = clamp(r + whiteShift * lightWeightR, 0, 255);
      g = clamp(g + whiteShift * lightWeightG, 0, 255);
      b = clamp(b + whiteShift * lightWeightB, 0, 255);
    }

    // Apply Contrast
    if (edit.contrast !== 0) {
      r = clamp((r - 128) * contrastFactor + 128, 0, 255);
      g = clamp((g - 128) * contrastFactor + 128, 0, 255);
      b = clamp((b - 128) * contrastFactor + 128, 0, 255);
    }

    // Apply Color (Saturation)
    if (edit.color !== 0 && edit.mode !== 'grayscale' && edit.magic !== 'grayscale' && edit.magic !== 'bw') {
      const gray = 0.299 * r + 0.587 * g + 0.114 * b;
      r = clamp(gray + (r - gray) * satFactor, 0, 255);
      g = clamp(gray + (g - gray) * satFactor, 0, 255);
      b = clamp(gray + (b - gray) * satFactor, 0, 255);
    }

    out[p] = r;
    out[p + 1] = g;
    out[p + 2] = b;
  }

  // Step 4: Sharpness (3x3 Unsharp Mask + subtle extra clarity when Upscale or ID preset active)
  const effectiveSharpness = clamp(
    edit.sharpness +
      (edit.magic === 'id-card' ? 25 : 0) +
      (edit.upscale > 1 ? 22 : 0),
    0,
    100
  );

  if (effectiveSharpness > 0 && width > 2 && height > 2) {
    const amount = (effectiveSharpness / 100) * 1.35;
    const copy = new Uint8ClampedArray(out);
    for (let y = 1; y < height - 1; y++) {
      for (let x = 1; x < width - 1; x++) {
        const idx = (y * width + x) * 4;
        const up = ((y - 1) * width + x) * 4;
        const down = ((y + 1) * width + x) * 4;
        const left = (y * width + (x - 1)) * 4;
        const right = (y * width + (x + 1)) * 4;

        for (let c = 0; c < 3; c++) {
          const center = copy[idx + c];
          const avg = (copy[up + c] + copy[down + c] + copy[left + c] + copy[right + c]) * 0.25;
          const sharpened = center + (center - avg) * amount;
          out[idx + c] = clamp(sharpened, 0, 255);
        }
      }
    }
  }

  return out;
}

/**
 * Computes exact physical paper dimensions and centered image draw box in mm
 * for PDF export and Print preview.
 */
export function computePrintPlacement(
  imgWidthPx: number,
  imgHeightPx: number,
  settings: PrintSettings
): PrintPlacement {
  const safeW = Math.max(1, imgWidthPx);
  const safeH = Math.max(1, imgHeightPx);
  const imgRatio = safeW / safeH;

  if (settings.paperSize === 'fit') {
    // 150 DPI baseline mapping for fit-to-image PDF pages
    const pxToMm = 25.4 / 150;
    const pageW = Math.max(40, safeW * pxToMm);
    const pageH = Math.max(40, safeH * pxToMm);
    return {
      pageWidthMm: Number(pageW.toFixed(2)),
      pageHeightMm: Number(pageH.toFixed(2)),
      drawXMm: 0,
      drawYMm: 0,
      drawWidthMm: Number(pageW.toFixed(2)),
      drawHeightMm: Number(pageH.toFixed(2)),
      orientation: pageW > pageH ? 'landscape' : 'portrait',
    };
  }

  const paperMap: Record<Exclude<PrintSettings['paperSize'], 'fit'>, [number, number]> = {
    a4: [210, 297],
    letter: [215.9, 279.4],
    legal: [215.9, 355.6],
    'id-card': [85.6, 53.98],
  };

  let [baseW, baseH] = paperMap[settings.paperSize];

  let orientation: 'portrait' | 'landscape';
  if (settings.orientation === 'auto') {
    if (settings.paperSize === 'id-card') {
      orientation = imgRatio >= 0.9 ? 'landscape' : 'portrait';
    } else {
      orientation = imgRatio > 1.05 ? 'landscape' : 'portrait';
    }
  } else {
    orientation = settings.orientation;
  }

  // Ensure dimensions match chosen orientation
  const shortSide = Math.min(baseW, baseH);
  const longSide = Math.max(baseW, baseH);
  const pageWidthMm = orientation === 'landscape' ? longSide : shortSide;
  const pageHeightMm = orientation === 'landscape' ? shortSide : longSide;

  const marginMap: Record<PrintSettings['margin'], number> = {
    none: 0,
    narrow: settings.paperSize === 'id-card' ? 2 : 6,
    normal: settings.paperSize === 'id-card' ? 4 : 12,
  };
  const margin = marginMap[settings.margin];

  const availW = Math.max(10, pageWidthMm - margin * 2);
  const availH = Math.max(10, pageHeightMm - margin * 2);

  let drawW = availW;
  let drawH = availW / imgRatio;
  if (drawH > availH) {
    drawH = availH;
    drawW = availH * imgRatio;
  }

  const drawX = (pageWidthMm - drawW) / 2;
  const drawY = (pageHeightMm - drawH) / 2;

  return {
    pageWidthMm: Number(pageWidthMm.toFixed(2)),
    pageHeightMm: Number(pageHeightMm.toFixed(2)),
    drawXMm: Number(drawX.toFixed(2)),
    drawYMm: Number(drawY.toFixed(2)),
    drawWidthMm: Number(drawW.toFixed(2)),
    drawHeightMm: Number(drawH.toFixed(2)),
    orientation,
  };
}
