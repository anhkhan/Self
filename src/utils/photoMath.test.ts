import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyPhotoStudioPipeline,
  computeLosslessPhotoDimensions,
  computePhotoSheetGrid,
  computePortraitBgAlphaMask,
  createDefaultPhotoEditState,
  createPresetCropRect,
  detectAutoFaceCropRect,
  lanczosResizeRgba,
  PHOTO_SIZE_PRESETS,
} from './photoMath';

test('lossless photo export NEVER reduces native resolution on physical print presets', () => {
  // High-res 2400x3000 cropped portrait for 40x50mm must stay 2400x3000 (not shrunk to 472x591)
  const highRes = computeLosslessPhotoDimensions(2400, 3000, '40x50mm', 1);
  assert.equal(highRes.width, 2400);
  assert.equal(highRes.height, 3000);

  // 2x upscale doubles it to 4800x6000
  const upscaled = computeLosslessPhotoDimensions(2400, 3000, '40x50mm', 2);
  assert.equal(upscaled.width, 4800);
  assert.equal(upscaled.height, 6000);

  // Low-res 200x250 source for 40x50mm gets boosted to 300 DPI minimum (472x591)
  const lowRes = computeLosslessPhotoDimensions(200, 250, '40x50mm', 1);
  assert.ok(lowRes.width >= 472 && lowRes.height >= 591);

  // Exact BD govt job portal presets return exact 300x300 and 300x80 pixels
  const jobPhoto = computeLosslessPhotoDimensions(1200, 1200, '300x300px', 1);
  assert.deepEqual(jobPhoto, { width: 300, height: 300 });
  const jobSig = computeLosslessPhotoDimensions(1200, 320, '300x80px', 1);
  assert.deepEqual(jobSig, { width: 300, height: 80 });
});

test('all required passport, visa, and job presets exist and produce valid crop rects', () => {
  const ids = PHOTO_SIZE_PRESETS.map((p) => p.id);
  for (const required of ['40x50mm', '50x40mm', 'indian-visa-2x2', '300x300px', '300x80px']) {
    assert.ok(ids.includes(required as never), `Missing preset ${required}`);
  }
  const rect = createPresetCropRect('40x50mm', 1200, 1600);
  assert.ok(rect.x >= 0 && rect.y >= 0 && rect.x + rect.w <= 1.0001 && rect.y + rect.h <= 1.0001);
  const ratio = (rect.w * 1200) / (rect.h * 1600);
  assert.ok(Math.abs(ratio - 0.8) < 0.02, `Expected 0.8 aspect ratio, got ${ratio}`);
});

test('portrait background removal separates green backdrop from center skin subject and replaces color', () => {
  const w = 40;
  const h = 40;
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      const inFace = Math.hypot(x - 20, y - 15) < 7;
      if (inFace) {
        // Warm skin tone
        rgba[idx] = 204;
        rgba[idx + 1] = 152;
        rgba[idx + 2] = 118;
      } else {
        // Green foliage background
        rgba[idx] = 58;
        rgba[idx + 1] = 112;
        rgba[idx + 2] = 52;
      }
      rgba[idx + 3] = 255;
    }
  }

  const mask = computePortraitBgAlphaMask(rgba, w, h, 45);
  // Corner should be transparent (0), face center should remain opaque (255)
  assert.ok(mask[0] < 30, `Expected corner transparent, got ${mask[0]}`);
  assert.equal(mask[15 * w + 20], 255, 'Expected face center opaque');

  // Auto face-centered crop frames around the detected face region
  const autoCrop = detectAutoFaceCropRect(rgba, w, h, '40x50mm');
  assert.ok(autoCrop.x >= 0 && autoCrop.y >= 0 && autoCrop.w > 0.2 && autoCrop.h > 0.2);

  // Compositing onto Studio Blue (#0284c7) + 2px border
  const edit = {
    ...createDefaultPhotoEditState(),
    bgRemoved: true,
    bgColor: '#0284c7',
    borderEnabled: true,
    borderColor: '#111827',
  };
  const out = applyPhotoStudioPipeline(rgba, w, h, edit, mask, null);
  // Border pixel at (0,0) should be border color
  assert.equal(out[0], 17);
  // Interior background pixel at (4,4) should be Studio Blue (2, 132, 199)
  const bgIdx = (4 * w + 4) * 4;
  assert.ok(out[bgIdx + 2] > 180 && out[bgIdx] < 30, 'Expected Studio Blue background');
});

test('lanczosResizeRgba cleanly upscales sharp edge pattern by 2x', () => {
  const w = 16;
  const h = 16;
  const src = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = (y * w + x) * 4;
      const v = x < 8 ? 20 : 235;
      src[p] = v;
      src[p + 1] = v;
      src[p + 2] = v;
      src[p + 3] = 255;
    }
  }
  const dst = lanczosResizeRgba(src, w, h, 32, 32);
  assert.equal(dst.length, 32 * 32 * 4);
  assert.ok(dst[(16 * 32 + 4) * 4] < 35, 'Left dark half stays dark');
  assert.ok(dst[(16 * 32 + 27) * 4] > 220, 'Right bright half stays bright');
});

test('computePhotoSheetGrid tiles 40x50mm passport photos accurately on A4 and 4x6 sheets', () => {
  const a4 = computePhotoSheetGrid('a4', 40, 50, 12, 3, 6, 'portrait');
  assert.equal(a4.paperWidthMm, 210);
  assert.equal(a4.paperHeightMm, 297);
  assert.equal(a4.tiles.length, 12);
  assert.ok(a4.maxFitPerPage >= 20, `A4 should fit at least 20 40x50mm photos, got ${a4.maxFitPerPage}`);

  const sheet4R = computePhotoSheetGrid('4x6', 40, 50, 6, 3, 4, 'portrait');
  assert.equal(sheet4R.tiles.length, 6);
  assert.ok(sheet4R.tiles.every((t) => t.xMm >= 0 && t.xMm + t.wMm <= sheet4R.paperWidthMm + 0.1));
});
