export interface Point2D {
  x: number; // Normalized 0..1 relative to rotated/flipped source image
  y: number; // Normalized 0..1 relative to rotated/flipped source image
}

/** 4 corners in clockwise order: top-left, top-right, bottom-right, bottom-left */
export interface CropQuad {
  tl: Point2D;
  tr: Point2D;
  br: Point2D;
  bl: Point2D;
}

export type MagicPreset = 'none' | 'color' | 'grayscale' | 'bw' | 'shadow' | 'id-card';

export type ColorMode = 'normal' | 'grayscale' | 'color' | 'eco';

export type UpscaleFactor = 1 | 2 | 4;

export type CropAspectPreset = 'free' | 'a4' | 'letter' | 'legal' | 'id-card';

export interface EditState {
  crop: CropQuad;
  rotation: 0 | 90 | 180 | 270;
  straighten: number; // -15 to +15 degrees
  flipH: boolean;
  flipV: boolean;
  magic: MagicPreset;
  mode: ColorMode;
  black: number; // -100 to 100
  color: number; // -100 to 100
  contrast: number; // -100 to 100
  whitePoint: number; // -100 to 100
  sharpness: number; // 0 to 100
  denoise: number; // 0 to 100
  upscale: UpscaleFactor;
}

export interface HistoryStack<T> {
  past: T[];
  present: T;
  future: T[];
}

export interface DocumentPage {
  id: string;
  name: string;
  sourceDataUrl: string;
  sourceWidth: number;
  sourceHeight: number;
  thumbnailDataUrl: string;
  history: HistoryStack<EditState>;
}

export type PaperSize = 'a4' | 'letter' | 'legal' | 'id-card' | 'fit';
export type MarginPreset = 'none' | 'narrow' | 'normal';
export type OrientationMode = 'auto' | 'portrait' | 'landscape';
export type ExportFormat = 'png' | 'jpeg' | 'webp';

export interface PrintSettings {
  paperSize: PaperSize;
  margin: MarginPreset;
  orientation: OrientationMode;
  exportFormat: ExportFormat;
  exportQuality: number; // 0.6 to 1.0
}

export interface PrintPlacement {
  pageWidthMm: number;
  pageHeightMm: number;
  drawXMm: number;
  drawYMm: number;
  drawWidthMm: number;
  drawHeightMm: number;
  orientation: 'portrait' | 'landscape';
}
