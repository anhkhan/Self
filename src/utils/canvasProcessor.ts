import type { CropQuad, EditState } from '../types/document';
import {
  applyDocumentFilters,
  computeAutoCropQuad,
  computeWarpedDimensions,
  isFullQuad,
  perspectiveWarpRgba,
} from './documentMath';

const imageCache = new Map<string, HTMLImageElement>();

export function loadImageElement(src: string): Promise<HTMLImageElement> {
  const cached = imageCache.get(src);
  if (cached && cached.complete && cached.naturalWidth > 0) {
    return Promise.resolve(cached);
  }
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      imageCache.set(src, img);
      resolve(img);
    };
    img.onerror = () => reject(new Error('Failed to load document image'));
    img.src = src;
  });
}

/**
 * Renders the source image with 90-degree rotation, fine straighten angle, and flip transforms.
 */
export function renderOrientedCanvas(
  img: HTMLImageElement,
  rotation: 0 | 90 | 180 | 270,
  straighten: number,
  flipH: boolean,
  flipV: boolean,
  maxDimension: number
): HTMLCanvasElement {
  const isQuarterTurn = rotation === 90 || rotation === 270;
  const rawW = isQuarterTurn ? img.naturalHeight : img.naturalWidth;
  const rawH = isQuarterTurn ? img.naturalWidth : img.naturalHeight;

  const scale = Math.min(1, maxDimension / Math.max(1, rawW, rawH));
  const outW = Math.max(1, Math.round(rawW * scale));
  const outH = Math.max(1, Math.round(rawH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return canvas;

  // Fill neutral paper-safe background behind straighten corners
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, outW, outH);

  ctx.save();
  ctx.translate(outW / 2, outH / 2);
  const totalRad = ((rotation + straighten) * Math.PI) / 180;
  ctx.rotate(totalRad);
  ctx.scale(flipH ? -1 : 1, flipV ? -1 : 1);

  const drawW = img.naturalWidth * scale;
  const drawH = img.naturalHeight * scale;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
  ctx.restore();

  return canvas;
}

/**
 * Runs fast edge/background detection on an oriented preview to detect document borders.
 */
export function detectAutoCropForImage(
  img: HTMLImageElement,
  edit: EditState
): CropQuad {
  const sampleCanvas = renderOrientedCanvas(
    img,
    edit.rotation,
    edit.straighten,
    edit.flipH,
    edit.flipV,
    340
  );
  const ctx = sampleCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return edit.crop;
  const imgData = ctx.getImageData(0, 0, sampleCanvas.width, sampleCanvas.height);
  return computeAutoCropQuad(imgData.data, sampleCanvas.width, sampleCanvas.height);
}

export interface ProcessRenderResult {
  beforeCanvas: HTMLCanvasElement;
  afterCanvas: HTMLCanvasElement;
  outputWidth: number;
  outputHeight: number;
}

/**
 * Renders both the cropped "before" (original colors/lighting) and fully enhanced
 * "after" canvas (with Magic presets, Mode, Adjustments, and Upscale applied).
 */
export function renderProcessedDocument(
  img: HTMLImageElement,
  edit: EditState,
  mode: 'preview' | 'export'
): ProcessRenderResult {
  // Export NEVER downscales (100% native resolution); Preview uses crisp 2200px HiDPI ceiling!
  const baseMaxDim = mode === 'export' ? Number.POSITIVE_INFINITY : 2200;
  const oriented = renderOrientedCanvas(
    img,
    edit.rotation,
    edit.straighten,
    edit.flipH,
    edit.flipV,
    baseMaxDim
  );

  // Step 1: Apply 4-corner perspective crop if quad is not full frame
  let croppedCanvas = oriented;
  if (!isFullQuad(edit.crop)) {
    const orientedCtx = oriented.getContext('2d', { willReadFrequently: true });
    if (orientedCtx) {
      const srcData = orientedCtx.getImageData(0, 0, oriented.width, oriented.height);
      const dims = computeWarpedDimensions(oriented.width, oriented.height, edit.crop);
      const warpedRgba = perspectiveWarpRgba(
        srcData.data,
        oriented.width,
        oriented.height,
        edit.crop,
        dims.width,
        dims.height
      );
      croppedCanvas = document.createElement('canvas');
      croppedCanvas.width = dims.width;
      croppedCanvas.height = dims.height;
      const cCtx = croppedCanvas.getContext('2d', { willReadFrequently: true });
      if (cCtx) {
        cCtx.putImageData(new ImageData(new Uint8ClampedArray(warpedRgba), dims.width, dims.height), 0, 0);
      }
    }
  }

  // Compute exact lossless output dimensions reflecting Upscale factor
  const rawNaturalCroppedW = Math.round(
    (croppedCanvas.width / Math.max(1, oriented.width)) *
      (edit.rotation === 90 || edit.rotation === 270 ? img.naturalHeight : img.naturalWidth)
  );
  const rawNaturalCroppedH = Math.round(
    (croppedCanvas.height / Math.max(1, oriented.height)) *
      (edit.rotation === 90 || edit.rotation === 270 ? img.naturalWidth : img.naturalHeight)
  );
  const logicalOutW = rawNaturalCroppedW * edit.upscale;
  const logicalOutH = rawNaturalCroppedH * edit.upscale;

  // Step 2: Apply crisp multi-step progressive resampling when Upscale > 1 (full 8192px ceiling on export)
  let workingCanvas = croppedCanvas;
  if (edit.upscale > 1) {
    const maxAllowed = mode === 'export' ? 8192 : 2800;
    const desiredW = croppedCanvas.width * edit.upscale;
    const desiredH = croppedCanvas.height * edit.upscale;
    const clampScale = Math.min(1, maxAllowed / Math.max(1, desiredW, desiredH));
    const upW = Math.max(croppedCanvas.width, Math.round(desiredW * clampScale));
    const upH = Math.max(croppedCanvas.height, Math.round(desiredH * clampScale));

    if (upW > croppedCanvas.width || upH > croppedCanvas.height) {
      let cur = croppedCanvas;
      const steps = edit.upscale >= 4 ? 2 : 1;
      for (let s = 1; s <= steps; s++) {
        const nextW = s === steps ? upW : Math.round((croppedCanvas.width + upW) / 2);
        const nextH = s === steps ? upH : Math.round((croppedCanvas.height + upH) / 2);
        const stepCanvas = document.createElement('canvas');
        stepCanvas.width = nextW;
        stepCanvas.height = nextH;
        const uCtx = stepCanvas.getContext('2d', { willReadFrequently: true });
        if (uCtx) {
          uCtx.imageSmoothingEnabled = true;
          uCtx.imageSmoothingQuality = 'high';
          uCtx.drawImage(cur, 0, 0, nextW, nextH);
          cur = stepCanvas;
        }
      }
      workingCanvas = cur;
    }
  }

  // Clone workingCanvas for "before" reference in Split Comparison
  const beforeCanvas = document.createElement('canvas');
  beforeCanvas.width = workingCanvas.width;
  beforeCanvas.height = workingCanvas.height;
  const bCtx = beforeCanvas.getContext('2d');
  if (bCtx) {
    bCtx.drawImage(workingCanvas, 0, 0);
  }

  // Step 3: Run pixel filter pipeline
  const afterCanvas = document.createElement('canvas');
  afterCanvas.width = workingCanvas.width;
  afterCanvas.height = workingCanvas.height;
  const aCtx = afterCanvas.getContext('2d', { willReadFrequently: true });
  if (aCtx) {
    aCtx.drawImage(workingCanvas, 0, 0);
    const hasFilters =
      edit.magic !== 'none' ||
      edit.mode !== 'normal' ||
      edit.black !== 0 ||
      edit.color !== 0 ||
      edit.contrast !== 0 ||
      edit.whitePoint !== 0 ||
      edit.sharpness > 0 ||
      edit.denoise > 0 ||
      edit.upscale > 1;

    if (hasFilters) {
      const imgData = aCtx.getImageData(0, 0, afterCanvas.width, afterCanvas.height);
      const filtered = applyDocumentFilters(
        imgData.data,
        afterCanvas.width,
        afterCanvas.height,
        edit
      );
      aCtx.putImageData(
        new ImageData(new Uint8ClampedArray(filtered), afterCanvas.width, afterCanvas.height),
        0,
        0
      );
    }
  }

  return {
    beforeCanvas,
    afterCanvas,
    outputWidth: logicalOutW,
    outputHeight: logicalOutH,
  };
}

export function createThumbnailFromCanvas(source: HTMLCanvasElement, maxSize = 200): string {
  const scale = Math.min(1, maxSize / Math.max(1, source.width, source.height));
  const w = Math.max(1, Math.round(source.width * scale));
  const h = Math.max(1, Math.round(source.height * scale));
  const thumb = document.createElement('canvas');
  thumb.width = w;
  thumb.height = h;
  const ctx = thumb.getContext('2d');
  if (ctx) {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(source, 0, 0, w, h);
  }
  return thumb.toDataURL('image/jpeg', 0.82);
}
