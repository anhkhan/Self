import { FilesetResolver, ImageSegmenter } from '@mediapipe/tasks-vision';
import { guidedRefineAlphaMask } from './photoMath';

let segmenterPromise: Promise<ImageSegmenter> | null = null;

/**
 * Lazily initializes Google MediaPipe Selfie Segmenter (249 KB float16 portrait AI model)
 * from 100% self-hosted local offline files (/mediapipe/wasm + /mediapipe/selfie_segmenter.tflite).
 * Runs in ~60-150ms on CPU WASM with ZERO paid API keys, ZERO WebGL stalls, and ZERO external CDN calls.
 */
async function getOfflinePortraitSegmenter(): Promise<ImageSegmenter> {
  if (!segmenterPromise) {
    segmenterPromise = (async () => {
      const pageHref =
        typeof window !== 'undefined' && window.location.href
          ? window.location.href
          : 'http://localhost:3000/';
      const wasmUrl = new URL('./mediapipe/wasm', pageHref).href.replace(/\/$/, '');
      const modelAssetPath = new URL('./mediapipe/selfie_segmenter.tflite', pageHref).href;
      const vision = await FilesetResolver.forVisionTasks(wasmUrl);

      return await ImageSegmenter.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath,
          delegate: 'CPU',
        },
        runningMode: 'IMAGE',
        outputCategoryMask: false,
        outputConfidenceMasks: true,
      });
    })().catch((err) => {
      segmenterPromise = null;
      throw err;
    });
  }
  return segmenterPromise;
}

/**
 * Runs 100% offline local neural portrait segmentation (Google MediaPipe Selfie Segmenter)
 * on a cropped portrait canvas and refines boundaries at full resolution via an O(N)
 * Joint Guided Filter so gray hair, glasses, earrings, and white/gray sarees stay intact
 * while cluttered outdoor backgrounds are cleanly removed.
 */
export async function segmentPortraitOfflineNeural(
  cropCanvas: HTMLCanvasElement,
  onProgress?: (percent: number, label: string) => void
): Promise<HTMLCanvasElement> {
  onProgress?.(20, 'অফলাইন Neural AI মডেল প্রস্তুত হচ্ছে...');
  const segmenter = await getOfflinePortraitSegmenter();

  onProgress?.(55, 'চুল, মুখ ও পোশাক আলাদা করা হচ্ছে...');
  await new Promise<void>((resolve) => window.setTimeout(resolve, 16));

  // Feed compact 256px max-edge copy to TFLite (native model input is 256x256 -> ~60ms inference!)
  const w = cropCanvas.width;
  const h = cropCanvas.height;
  const inferScale = Math.min(1, 256 / Math.max(w, h));
  const iw = Math.max(64, Math.round(w * inferScale));
  const ih = Math.max(64, Math.round(h * inferScale));

  const inferCanvas = document.createElement('canvas');
  inferCanvas.width = iw;
  inferCanvas.height = ih;
  const iCtx = inferCanvas.getContext('2d', { willReadFrequently: true })!;
  iCtx.imageSmoothingEnabled = true;
  iCtx.imageSmoothingQuality = 'high';
  iCtx.drawImage(cropCanvas, 0, 0, iw, ih);

  // Pass raw CPU ImageData (NOT HTMLCanvasElement) so MediaPipe skips WebGL upload/glReadPixels stalls!
  const inferImageData = iCtx.getImageData(0, 0, iw, ih);
  const result = segmenter.segment(inferImageData);
  const masks = result.confidenceMasks;
  if (!masks || masks.length === 0) {
    result.close();
    throw new Error('No confidence masks returned by MediaPipe segmenter');
  }

  // Extract person/foreground confidence:
  // - 2-mask model: masks[0] = background, masks[1] = person
  // - 1-mask model: masks[0] = person confidence (with automatic center-vs-corner polarity guard)
  const personMaskObj = masks.length >= 2 ? masks[1] : masks[0];
  const mw = personMaskObj.width;
  const mh = personMaskObj.height;
  const rawFloats = personMaskObj.getAsFloat32Array();

  // Polarity sanity check for 1-channel masks: portrait center should score higher than top corners
  let invert = false;
  if (masks.length === 1 && mw >= 8 && mh >= 8) {
    const cx = Math.floor(mw * 0.5);
    const cy = Math.floor(mh * 0.55);
    const centerVal = rawFloats[cy * mw + cx];
    const cornerAvg =
      (rawFloats[1 * mw + 1] +
        rawFloats[1 * mw + (mw - 2)] +
        rawFloats[Math.floor(mh * 0.1) * mw + 1] +
        rawFloats[Math.floor(mh * 0.1) * mw + (mw - 2)]) /
      4;
    if (centerVal + 0.15 < cornerAvg) {
      invert = true;
    }
  }

  const rawMaskCanvas = document.createElement('canvas');
  rawMaskCanvas.width = mw;
  rawMaskCanvas.height = mh;
  const rawCtx = rawMaskCanvas.getContext('2d')!;
  const rawImg = rawCtx.createImageData(mw, mh);
  const d = rawImg.data;
  for (let i = 0; i < rawFloats.length; i++) {
    const raw = invert ? 1 - rawFloats[i] : rawFloats[i];
    const fg = Math.max(0, Math.min(1, raw));
    const v = Math.round(fg * 255);
    const p = i * 4;
    d[p] = v;
    d[p + 1] = v;
    d[p + 2] = v;
    d[p + 3] = 255;
  }
  rawCtx.putImageData(rawImg, 0, 0);
  result.close();

  onProgress?.(82, 'হেয়ার ও বর্ডার এজ রিফাইন হচ্ছে...');

  // Smoothly upsample neural confidence mask to full cropCanvas resolution
  const upMaskCanvas = document.createElement('canvas');
  upMaskCanvas.width = w;
  upMaskCanvas.height = h;
  const upCtx = upMaskCanvas.getContext('2d', { willReadFrequently: true })!;
  upCtx.imageSmoothingEnabled = true;
  upCtx.imageSmoothingQuality = 'high';
  upCtx.drawImage(rawMaskCanvas, 0, 0, w, h);

  const coarseRgba = upCtx.getImageData(0, 0, w, h).data;
  const coarseAlpha = new Uint8Array(w * h);
  for (let i = 0; i < coarseAlpha.length; i++) {
    coarseAlpha[i] = coarseRgba[i * 4];
  }

  const guideCtx = cropCanvas.getContext('2d', { willReadFrequently: true })!;
  const guideRgba = guideCtx.getImageData(0, 0, w, h).data;

  // Snap soft neural boundary onto crisp full-resolution portrait hair/glasses/clothing edges!
  const radius = Math.max(4, Math.min(9, Math.round(Math.min(w, h) * 0.009)));
  const refinedAlpha = guidedRefineAlphaMask(guideRgba, coarseAlpha, w, h, radius, 0.0022);

  const outCanvas = document.createElement('canvas');
  outCanvas.width = w;
  outCanvas.height = h;
  const outCtx = outCanvas.getContext('2d')!;
  const outImg = outCtx.createImageData(w, h);
  for (let i = 0; i < refinedAlpha.length; i++) {
    const a = refinedAlpha[i];
    const p = i * 4;
    outImg.data[p] = a;
    outImg.data[p + 1] = a;
    outImg.data[p + 2] = a;
    outImg.data[p + 3] = 255;
  }
  outCtx.putImageData(outImg, 0, 0);
  onProgress?.(100, 'সম্পন্ন!');
  return outCanvas;
}
