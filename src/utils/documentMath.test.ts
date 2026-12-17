import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyDocumentFilters,
  computeAutoCropQuad,
  computeDstToSrcHomography,
  computePrintPlacement,
  createAspectQuad,
  createDefaultEditState,
  createDefaultPrintSettings,
  createFullQuad,
  createHistory,
  isFullQuad,
  perspectiveWarpRgba,
  pushHistory,
  redoHistory,
  undoHistory,
} from './documentMath';

test('auto-crop detects bright white document centered inside dark desk border', () => {
  const w = 100;
  const h = 100;
  const rgba = new Uint8ClampedArray(w * h * 4);
  // Fill dark wood/slate desk background (25, 30, 35)
  for (let i = 0; i < w * h; i++) {
    rgba[i * 4] = 25;
    rgba[i * 4 + 1] = 30;
    rgba[i * 4 + 2] = 35;
    rgba[i * 4 + 3] = 255;
  }
  // Draw white paper sheet inside x:[20..79], y:[15..84]
  for (let y = 15; y <= 84; y++) {
    for (let x = 20; x <= 79; x++) {
      const idx = (y * w + x) * 4;
      rgba[idx] = 245;
      rgba[idx + 1] = 245;
      rgba[idx + 2] = 242;
    }
  }

  const quad = computeAutoCropQuad(rgba, w, h);
  assert.ok(Math.abs(quad.tl.x - 0.2) < 0.03, `Expected tl.x ~0.2, got ${quad.tl.x}`);
  assert.ok(Math.abs(quad.tl.y - 0.15) < 0.03, `Expected tl.y ~0.15, got ${quad.tl.y}`);
  assert.ok(Math.abs(quad.br.x - 0.8) < 0.03, `Expected br.x ~0.8, got ${quad.br.x}`);
  assert.ok(Math.abs(quad.br.y - 0.85) < 0.03, `Expected br.y ~0.85, got ${quad.br.y}`);
  assert.equal(isFullQuad(quad), false);
});

test('homography maps rectangle corners back to exact source quad points', () => {
  const quadPx = {
    tl: [12, 18] as [number, number],
    tr: [88, 10] as [number, number],
    br: [92, 95] as [number, number],
    bl: [8, 86] as [number, number],
  };
  const H = computeDstToSrcHomography(100, 100, quadPx);
  const project = (u: number, v: number) => {
    const d = H[6] * u + H[7] * v + H[8];
    return [(H[0] * u + H[1] * v + H[2]) / d, (H[3] * u + H[4] * v + H[5]) / d];
  };

  const pTL = project(0, 0);
  const pTR = project(100, 0);
  const pBR = project(100, 100);
  const pBL = project(0, 100);

  assert.ok(Math.abs(pTL[0] - 12) < 1e-6 && Math.abs(pTL[1] - 18) < 1e-6);
  assert.ok(Math.abs(pTR[0] - 88) < 1e-6 && Math.abs(pTR[1] - 10) < 1e-6);
  assert.ok(Math.abs(pBR[0] - 92) < 1e-6 && Math.abs(pBR[1] - 95) < 1e-6);
  assert.ok(Math.abs(pBL[0] - 8) < 1e-6 && Math.abs(pBL[1] - 86) < 1e-6);
});

test('perspectiveWarpRgba extracts cropped region colors accurately', () => {
  const w = 20;
  const h = 20;
  const src = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      const inCenter = x >= 5 && x <= 14 && y >= 5 && y <= 14;
      src[idx] = inCenter ? 20 : 200;
      src[idx + 1] = inCenter ? 180 : 200;
      src[idx + 2] = inCenter ? 90 : 200;
      src[idx + 3] = 255;
    }
  }

  const quad = {
    tl: { x: 0.3, y: 0.3 },
    tr: { x: 0.7, y: 0.3 },
    br: { x: 0.7, y: 0.7 },
    bl: { x: 0.3, y: 0.7 },
  };
  const warped = perspectiveWarpRgba(src, w, h, quad, 8, 8);
  // Center pixel of warped output must be the green inner region
  const mid = (4 * 8 + 4) * 4;
  assert.equal(warped[mid], 20);
  assert.equal(warped[mid + 1], 180);
  assert.equal(warped[mid + 2], 90);
});

test('applyDocumentFilters produces neutral grayscale and binary B&W print output', () => {
  const w = 16;
  const h = 16;
  const buf = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      const isText = x >= 6 && x <= 9 && y >= 6 && y <= 9;
      buf[idx] = isText ? 30 : 225;
      buf[idx + 1] = isText ? 40 : 210;
      buf[idx + 2] = isText ? 80 : 195;
      buf[idx + 3] = 255;
    }
  }

  // Grayscale mode
  const grayEdit = { ...createDefaultEditState(), mode: 'grayscale' as const };
  const grayOut = applyDocumentFilters(buf, w, h, grayEdit);
  assert.equal(grayOut[0], grayOut[1]);
  assert.equal(grayOut[1], grayOut[2]);

  // Adaptive B&W Print preset
  const bwEdit = { ...createDefaultEditState(), magic: 'bw' as const };
  const bwOut = applyDocumentFilters(buf, w, h, bwEdit);
  const bgIdx = 0;
  const textIdx = (7 * w + 7) * 4;
  assert.equal(bwOut[bgIdx], 255, 'Paper background should threshold to pure white');
  assert.ok(bwOut[textIdx] <= 20, 'Dark ink should threshold to near-black');
});

test('computePrintPlacement calculates accurate A4 portrait, landscape auto-orientation, and ID card layout', () => {
  const settings = createDefaultPrintSettings();

  // Portrait A4 with narrow margins (6mm)
  const portrait = computePrintPlacement(1000, 1414, settings);
  assert.equal(portrait.orientation, 'portrait');
  assert.equal(portrait.pageWidthMm, 210);
  assert.equal(portrait.pageHeightMm, 297);
  assert.ok(portrait.drawXMm >= 5.9 && portrait.drawYMm >= 5.9);

  // Wide image triggers auto landscape
  const landscape = computePrintPlacement(1600, 900, settings);
  assert.equal(landscape.orientation, 'landscape');
  assert.equal(landscape.pageWidthMm, 297);
  assert.equal(landscape.pageHeightMm, 210);

  // ID Card (CR80)
  const idLayout = computePrintPlacement(856, 540, {
    ...settings,
    paperSize: 'id-card',
    margin: 'none',
  });
  assert.equal(idLayout.pageWidthMm, 85.6);
  assert.equal(idLayout.pageHeightMm, 53.98);
  assert.ok(idLayout.drawXMm >= 0 && idLayout.drawXMm < 0.05);
  assert.equal(idLayout.drawYMm, 0);
});

test('history stack handles push, undo, redo, and branches cleanly', () => {
  let stack = createHistory(createDefaultEditState());
  const step1 = { ...createDefaultEditState(), contrast: 30 };
  const step2 = { ...step1, magic: 'color' as const };

  stack = pushHistory(stack, step1);
  stack = pushHistory(stack, step2);
  assert.equal(stack.past.length, 2);
  assert.equal(stack.present.magic, 'color');

  stack = undoHistory(stack);
  assert.equal(stack.present.contrast, 30);
  assert.equal(stack.present.magic, 'none');
  assert.equal(stack.future.length, 1);

  stack = redoHistory(stack);
  assert.equal(stack.present.magic, 'color');
  assert.equal(stack.future.length, 0);
});

test('createAspectQuad produces valid bounded quad inside [0, 1]', () => {
  const q = createAspectQuad('a4', 1200, 1600);
  assert.equal(isFullQuad(createFullQuad()), true);
  assert.ok(q.tl.x >= 0 && q.tr.x <= 1 && q.tl.y >= 0 && q.bl.y <= 1);
  assert.ok(q.tr.x > q.tl.x && q.bl.y > q.tl.y);
});
