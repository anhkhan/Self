import type { HistoryStack, UpscaleFactor } from './document';

export type PhotoSizePresetId =
  | 'free'
  | '40x50mm'
  | '50x40mm'
  | '35x45mm'
  | 'indian-visa-2x2'
  | 'stamp-20x25mm'
  | '300x300px'
  | '300x80px';

export interface PhotoSizePreset {
  id: PhotoSizePresetId;
  label: string;
  aspectRatio: number | null; // width / height, null for free
  widthMm: number | null;
  heightMm: number | null;
  exactPx: { width: number; height: number } | null;
  note: string;
}

export interface NormalizedRect {
  x: number; // 0..1
  y: number; // 0..1
  w: number; // 0..1
  h: number; // 0..1
}

export type PhotoRetouchTarget = 'none' | 'face' | 'skin' | 'hair';
export type PhotoBrushTool = 'none' | 'erase' | 'restore';

export interface PhotoEditState {
  crop: NormalizedRect;
  sizePreset: PhotoSizePresetId;
  rotation: number; // degrees, e.g., -45..45 or 90-degree multiples
  powerMode: boolean; // Free in-browser Neural AI + Pro Studio DSP toggle
  bgRemoved: boolean;
  bgSensitivity: number; // 15..85
  bgColor: string | null; // null = transparent, or hex color like '#0284c7'
  borderEnabled: boolean; // 2px border
  borderColor: string;
  enhance: boolean;
  upscale: UpscaleFactor;
  retouchTarget: PhotoRetouchTarget;
  faceLight: number; // 0..100
  skinSmooth: number; // 0..100
  hairDepth: number; // 0..100
  brightness: number; // -50..50
  contrast: number; // -50..50
  saturation: number; // -50..50
  warmth: number; // -50..50
  sharpness: number; // 0..100
}

export interface PhotoItem {
  id: string;
  name: string;
  sourceDataUrl: string;
  sourceWidth: number;
  sourceHeight: number;
  thumbnailDataUrl: string;
  /** Optional user brush strokes on normalized mask canvas (white = keep, black = erase, transparent = auto) */
  manualMaskDataUrl: string | null;
  /** Cached neural AI alpha matte (grayscale PNG dataUrl) for instant background color swapping */
  neuralMaskDataUrl: string | null;
  /** Crop+rotation signature for which neuralMaskDataUrl is valid */
  neuralMaskKey: string | null;
  history: HistoryStack<PhotoEditState>;
}

export type PrintSheetPaper = 'a4' | '4x6' | '5x7' | 'letter' | 'legal' | 'id-card';

export interface PrintSheetTile {
  xMm: number;
  yMm: number;
  wMm: number;
  hMm: number;
  rotated?: boolean;
}

export interface PrintSheetLayout {
  paperWidthMm: number;
  paperHeightMm: number;
  orientation: 'portrait' | 'landscape';
  tiles: PrintSheetTile[];
  maxFitPerPage: number;
}
