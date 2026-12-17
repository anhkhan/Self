import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  FileSpreadsheet,
  FileText,
  IdCard,
  Image as ImageIcon,
  Minus,
  MoveHorizontal,
  Plus,
  RotateCcw,
  ScanLine,
  X,
} from 'lucide-react';
import type { CropAspectPreset, CropQuad, PrintSettings } from '../types/document';
import { clamp, computePrintPlacement, createAspectQuad, createFullQuad } from '../utils/documentMath';

interface DocumentWorkspaceProps {
  hasDocument: boolean;
  isLoadingFile: boolean;
  beforeCanvas: HTMLCanvasElement | null;
  afterCanvas: HTMLCanvasElement | null;
  orientedCanvas: HTMLCanvasElement | null;
  sourceDimensions: { width: number; height: number } | null;
  outputDimensions: { width: number; height: number } | null;
  printSettings: PrintSettings;
  onPrintSettingsChange: (patch: Partial<PrintSettings>) => void;
  splitCompare: boolean;
  isManualCropping: boolean;
  draftCropQuad: CropQuad;
  onDraftCropChange: (quad: CropQuad) => void;
  onAutoDetectCropInOverlay: () => void;
  onApplyManualCrop: () => void;
  onCancelManualCrop: () => void;
  onPickFilesClick: () => void;
  onDropFiles: (files: FileList) => void;
  onLoadSample: (variant: 'certificate' | 'id-card') => void;
  activeNotice: string | null;
}

type CornerKey = keyof CropQuad;

const ASPECT_PRESETS: { id: CropAspectPreset; label: string }[] = [
  { id: 'free', label: 'Free' },
  { id: 'a4', label: 'A4' },
  { id: 'letter', label: 'Letter' },
  { id: 'legal', label: 'Legal' },
  { id: 'id-card', label: 'ID Card' },
];

export function DocumentWorkspace({
  hasDocument,
  isLoadingFile,
  beforeCanvas,
  afterCanvas,
  orientedCanvas,
  sourceDimensions,
  outputDimensions,
  printSettings,
  onPrintSettingsChange,
  splitCompare,
  isManualCropping,
  draftCropQuad,
  onDraftCropChange,
  onAutoDetectCropInOverlay,
  onApplyManualCrop,
  onCancelManualCrop,
  onPickFilesClick,
  onDropFiles,
  onLoadSample,
  activeNotice,
}: DocumentWorkspaceProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const displayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const beforeDisplayRef = useRef<HTMLCanvasElement | null>(null);
  const cropCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const cropBoxRef = useRef<HTMLDivElement | null>(null);

  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState(false);
  const panOriginRef = useRef({ mx: 0, my: 0, px: 0, py: 0 });

  const [splitPercent, setSplitPercent] = useState(50);
  const [draggingSplit, setDraggingSplit] = useState(false);
  const [draggingCorner, setDraggingCorner] = useState<CornerKey | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const [pageViewMode, setPageViewMode] = useState<'canvas' | 'a4-page'>('canvas');

  const a4Placement =
    afterCanvas && pageViewMode === 'a4-page'
      ? computePrintPlacement(afterCanvas.width, afterCanvas.height, printSettings)
      : null;

  // Sync processed canvases into visible canvas elements (including when switching Fit Canvas <-> A4 Size Page)
  useEffect(() => {
    const dest = displayCanvasRef.current;
    if (!dest || !afterCanvas || isManualCropping) return;
    dest.width = afterCanvas.width;
    dest.height = afterCanvas.height;
    const ctx = dest.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, dest.width, dest.height);
      ctx.drawImage(afterCanvas, 0, 0);
    }
  }, [afterCanvas, isManualCropping, pageViewMode]);

  useEffect(() => {
    const dest = beforeDisplayRef.current;
    if (!dest || !beforeCanvas || !splitCompare || isManualCropping) return;
    dest.width = beforeCanvas.width;
    dest.height = beforeCanvas.height;
    const ctx = dest.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, dest.width, dest.height);
      ctx.drawImage(beforeCanvas, 0, 0);
    }
  }, [beforeCanvas, splitCompare, isManualCropping, pageViewMode]);

  useEffect(() => {
    const dest = cropCanvasRef.current;
    if (!dest || !orientedCanvas || !isManualCropping) return;
    dest.width = orientedCanvas.width;
    dest.height = orientedCanvas.height;
    const ctx = dest.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, dest.width, dest.height);
      ctx.drawImage(orientedCanvas, 0, 0);
    }
  }, [orientedCanvas, isManualCropping]);

  // Reset pan/zoom when entering manual crop mode
  useEffect(() => {
    if (isManualCropping) {
      setZoom(1);
      setPan({ x: 0, y: 0 });
    }
  }, [isManualCropping]);

  const handleResetView = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  const handleZoomStep = (delta: number) => {
    setZoom((prev) => clamp(Number((prev + delta).toFixed(2)), 0.25, 4));
  };

  const handleWheel = (e: React.WheelEvent) => {
    if (!hasDocument || isManualCropping) return;
    e.preventDefault();
    const factor = e.deltaY < 0 ? 0.14 : -0.14;
    setZoom((prev) => clamp(Number((prev + factor).toFixed(2)), 0.25, 4));
  };

  const handleStagePointerDown = (e: React.PointerEvent) => {
    if (!hasDocument || isManualCropping || draggingSplit) return;
    if (e.button !== 0) return;
    setIsPanning(true);
    panOriginRef.current = { mx: e.clientX, my: e.clientY, px: pan.x, py: pan.y };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const handleStagePointerMove = (e: React.PointerEvent) => {
    if (!isPanning) return;
    const dx = e.clientX - panOriginRef.current.mx;
    const dy = e.clientY - panOriginRef.current.my;
    setPan({ x: panOriginRef.current.px + dx, y: panOriginRef.current.py + dy });
  };

  const handleStagePointerUp = (e: React.PointerEvent) => {
    if (isPanning) {
      setIsPanning(false);
      if ((e.currentTarget as HTMLElement).hasPointerCapture(e.pointerId)) {
        (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
      }
    }
  };

  const handleSplitPointerMove = (e: React.PointerEvent) => {
    if (!draggingSplit) return;
    const rect = displayCanvasRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    const pct = clamp(((e.clientX - rect.left) / rect.width) * 100, 2, 98);
    setSplitPercent(pct);
  };

  const handleCornerPointerMove = (e: React.PointerEvent) => {
    if (!draggingCorner || !cropBoxRef.current) return;
    const rect = cropBoxRef.current.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const nx = clamp((e.clientX - rect.left) / rect.width, 0, 1);
    const ny = clamp((e.clientY - rect.top) / rect.height, 0, 1);
    onDraftCropChange({
      ...draftCropQuad,
      [draggingCorner]: { x: nx, y: ny },
    });
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    if (!isDragOver) setIsDragOver(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    if (e.currentTarget.contains(e.relatedTarget as Node)) return;
    setIsDragOver(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      onDropFiles(e.dataTransfer.files);
    }
  };

  const applyAspectPreset = (preset: CropAspectPreset) => {
    const w = orientedCanvas?.width ?? 1000;
    const h = orientedCanvas?.height ?? 1400;
    onDraftCropChange(createAspectQuad(preset, w, h));
  };

  // Compute SVG points for 4-corner perspective polygon
  const q = draftCropQuad;
  const polyPts = `${q.tl.x * 100},${q.tl.y * 100} ${q.tr.x * 100},${q.tr.y * 100} ${q.br.x * 100},${q.br.y * 100} ${q.bl.x * 100},${q.bl.y * 100}`;
  const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

  return (
    <main className="flex-1 min-w-0 flex flex-col gap-2.5 overflow-hidden">
      {/* Main canvas stage */}
      <div
        ref={stageRef}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        onWheel={handleWheel}
        onPointerDown={handleStagePointerDown}
        onPointerMove={handleStagePointerMove}
        onPointerUp={handleStagePointerUp}
        data-testid="document-stage"
        className={`relative flex-1 rounded-2xl border overflow-hidden flex items-center justify-center canvas-dot-grid transition-colors select-none ${
          isDragOver
            ? 'border-cyan-400 bg-cyan-950/20'
            : 'border-slate-800/90'
        } ${hasDocument && !isManualCropping ? (isPanning ? 'cursor-grabbing' : 'cursor-grab') : ''}`}
      >
        {/* Subtle transient action toast inside canvas */}
        {activeNotice && (
          <div
            role="status"
            aria-live="polite"
            className="absolute bottom-3 left-1/2 -translate-x-1/2 z-30 px-3.5 py-1.5 rounded-lg bg-[#0c1b2e]/95 border border-cyan-400/45 text-cyan-100 text-xs font-medium shadow-xl pointer-events-none"
          >
            {activeNotice}
          </div>
        )}

        {/* Loading overlay */}
        {isLoadingFile && (
          <div className="absolute inset-0 z-30 bg-slate-950/70 backdrop-blur-xs flex flex-col items-center justify-center gap-3">
            <div className="w-9 h-9 rounded-full border-2 border-cyan-400 border-t-transparent animate-spin" />
            <p className="text-xs font-medium text-cyan-100">ডকুমেন্ট প্রসেস হচ্ছে...</p>
          </div>
        )}

        {/* EMPTY STATE (Redesigned Graphite & Cyan-Blue studio dropzone) */}
        {!hasDocument && (
          <div className="w-full max-w-[450px] mx-4 rounded-2xl border border-dashed border-cyan-500/45 bg-[#0e1627]/95 shadow-[0_18px_55px_rgba(0,0,0,0.45)] px-7 py-10 text-center flex flex-col items-center gap-4">
            <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-cyan-500 to-blue-600 shadow-[0_8px_28px_rgba(6,182,212,0.35)] flex items-center justify-center text-white">
              <ImageIcon className="w-8 h-8" strokeWidth={2} />
            </div>

            <div className="space-y-1.5">
              <h2 className="text-[22px] font-bold text-white tracking-tight">
                কোনো ডকুমেন্ট নেই
              </h2>
              <p className="text-xs sm:text-[13px] text-slate-400 leading-relaxed">
                ডকুমেন্টের ছবি বা PDF ড্র্যাগ করুন অথবা পেস্ট করুন — 100% লসলেস রেজোলিউশনে প্রিন্ট রেডি হবে।
              </p>
            </div>

            <button
              type="button"
              onClick={onPickFilesClick}
              className="mt-1 h-11 px-6 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-white text-sm font-bold flex items-center gap-2 shadow-[0_6px_22px_rgba(6,182,212,0.32)] transition-transform active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-cyan-300"
            >
              <Plus className="w-4 h-4" strokeWidth={2.6} />
              <span>ফাইল বেছে নিন</span>
            </button>

            <div className="flex items-center gap-2 text-[11px] font-semibold font-mono-num text-cyan-300/85 pt-0.5">
              <span>JPG</span>
              <span aria-hidden="true" className="text-slate-600">·</span>
              <span>PNG</span>
              <span aria-hidden="true" className="text-slate-600">·</span>
              <span>WEBP</span>
              <span aria-hidden="true" className="text-slate-600">·</span>
              <span>PDF</span>
            </div>

            <div className="w-full pt-4 mt-1 border-t border-slate-800/80 space-y-2">
              <p className="text-[11px] text-slate-400">অথবা নমুনা ডকুমেন্ট দিয়ে টেস্ট করুন</p>
              <div className="flex items-center justify-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() => onLoadSample('certificate')}
                  className="h-8 px-3 rounded-lg border border-slate-700/80 bg-[#141f35] hover:border-cyan-500/50 hover:text-cyan-200 text-slate-300 text-xs font-medium flex items-center gap-1.5 transition-colors"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-cyan-400" />
                  <span>নমুনা ইনভয়েস</span>
                </button>
                <button
                  type="button"
                  onClick={() => onLoadSample('id-card')}
                  className="h-8 px-3 rounded-lg border border-slate-700/80 bg-[#141f35] hover:border-cyan-500/50 hover:text-cyan-200 text-slate-300 text-xs font-medium flex items-center gap-1.5 transition-colors"
                >
                  <IdCard className="w-3.5 h-3.5 text-cyan-400" />
                  <span>নমুনা ID কার্ড</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* MANUAL 4-CORNER PERSPECTIVE CROP MODE */}
        {hasDocument && isManualCropping && orientedCanvas && (
          <div className="w-full h-full flex flex-col items-center justify-between p-3 gap-3">
            {/* Floating Crop Toolbar */}
            <div
              className="z-20 flex flex-wrap items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-[#0e1628]/95 border border-cyan-500/35 shadow-xl"
              onPointerDown={(e) => e.stopPropagation()}
            >
              {ASPECT_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => applyAspectPreset(preset.id)}
                  className="h-7 px-2.5 rounded-md bg-[#162238] hover:bg-cyan-900/50 border border-slate-700/80 text-[11px] font-semibold text-slate-200 transition-colors"
                >
                  {preset.label}
                </button>
              ))}
              <span className="w-px h-5 bg-slate-700/80 mx-1" aria-hidden="true" />
              <button
                type="button"
                onClick={onAutoDetectCropInOverlay}
                className="h-7 px-2.5 rounded-md bg-[#162238] hover:bg-cyan-900/50 border border-cyan-500/40 text-[11px] font-semibold text-cyan-300 flex items-center gap-1 transition-colors"
              >
                <ScanLine className="w-3 h-3" />
                <span>Auto</span>
              </button>
              <button
                type="button"
                onClick={() => onDraftCropChange(createFullQuad())}
                className="h-7 px-2.5 rounded-md bg-[#162238] hover:bg-slate-800 border border-slate-700 text-[11px] font-semibold text-slate-300 transition-colors"
              >
                Full
              </button>
              <span className="w-px h-5 bg-slate-700/80 mx-1" aria-hidden="true" />
              <button
                type="button"
                onClick={onCancelManualCrop}
                className="h-7 px-2.5 rounded-md border border-slate-700 text-[11px] font-semibold text-slate-300 hover:text-white hover:bg-slate-800 flex items-center gap-1 transition-colors"
              >
                <X className="w-3 h-3" />
                <span>Cancel</span>
              </button>
              <button
                type="button"
                onClick={onApplyManualCrop}
                className="h-7 px-3 rounded-md bg-cyan-400 hover:bg-cyan-300 text-slate-950 text-[11px] font-bold flex items-center gap-1 transition-colors"
              >
                <Check className="w-3.5 h-3.5" strokeWidth={2.6} />
                <span>Apply Crop</span>
              </button>
            </div>

            {/* Interactive 4-Corner Crop Frame */}
            <div className="flex-1 min-h-0 w-full flex items-center justify-center p-2">
              <div
                ref={cropBoxRef}
                onPointerMove={handleCornerPointerMove}
                onPointerUp={() => setDraggingCorner(null)}
                className="relative inline-flex items-center justify-center max-w-full max-h-full shadow-2xl"
                style={{
                  aspectRatio: `${orientedCanvas.width} / ${orientedCanvas.height}`,
                  maxHeight: '100%',
                  maxWidth: '100%',
                }}
              >
                <canvas
                  ref={cropCanvasRef}
                  data-testid="crop-canvas"
                  className="w-full h-full max-h-[calc(100vh-270px)] object-contain block rounded-md"
                />

                {/* SVG perspective polygon & grid overlay */}
                <svg
                  viewBox="0 0 100 100"
                  preserveAspectRatio="none"
                  className="absolute inset-0 w-full h-full pointer-events-none"
                >
                  <path
                    d={`M0,0 H100 V100 H0 Z M${q.tl.x * 100},${q.tl.y * 100} L${q.tr.x * 100},${q.tr.y * 100} L${q.br.x * 100},${q.br.y * 100} L${q.bl.x * 100},${q.bl.y * 100} Z`}
                    fill="rgba(4, 9, 18, 0.58)"
                    fillRule="evenodd"
                  />
                  {[1 / 3, 2 / 3].map((t) => (
                    <g key={t} stroke="rgba(34, 211, 238, 0.45)" strokeWidth="0.3">
                      <line
                        x1={lerp(q.tl.x, q.bl.x, t) * 100}
                        y1={lerp(q.tl.y, q.bl.y, t) * 100}
                        x2={lerp(q.tr.x, q.br.x, t) * 100}
                        y2={lerp(q.tr.y, q.br.y, t) * 100}
                      />
                      <line
                        x1={lerp(q.tl.x, q.tr.x, t) * 100}
                        y1={lerp(q.tl.y, q.tr.y, t) * 100}
                        x2={lerp(q.bl.x, q.br.x, t) * 100}
                        y2={lerp(q.bl.y, q.br.y, t) * 100}
                      />
                    </g>
                  ))}
                  <polygon
                    points={polyPts}
                    fill="none"
                    stroke="#22d3ee"
                    strokeWidth="0.65"
                  />
                </svg>

                {(['tl', 'tr', 'br', 'bl'] as CornerKey[]).map((key) => {
                  const pt = q[key];
                  const labels: Record<CornerKey, string> = {
                    tl: 'Top-left crop corner',
                    tr: 'Top-right crop corner',
                    br: 'Bottom-right crop corner',
                    bl: 'Bottom-left crop corner',
                  };
                  return (
                    <button
                      key={key}
                      type="button"
                      aria-label={labels[key]}
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        setDraggingCorner(key);
                        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                      }}
                      onPointerUp={(e) => {
                        e.stopPropagation();
                        setDraggingCorner(null);
                      }}
                      style={{
                        left: `${pt.x * 100}%`,
                        top: `${pt.y * 100}%`,
                      }}
                      className="absolute -translate-x-1/2 -translate-y-1/2 w-6 h-6 rounded-full bg-cyan-400 border-[3px] border-white shadow-[0_0_0_3px_rgba(6,182,212,0.45),0_4px_12px_rgba(0,0,0,0.6)] cursor-move touch-none hover:scale-110 transition-transform focus-visible:outline-2 focus-visible:outline-white"
                    />
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* PROCESSED DOCUMENT PREVIEW (+ LIVE A4 SIZE PAGE MODE + SPLIT BEFORE/AFTER MODE) */}
        {hasDocument && !isManualCropping && (
          <div
            style={{
              transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
              transformOrigin: 'center center',
            }}
            className="relative max-w-[92%] max-h-[88%] flex flex-col items-center justify-center transition-transform duration-75 will-change-transform"
          >
            {pageViewMode === 'a4-page' && a4Placement ? (
              <div
                data-testid="document-a4-page-canvas"
                className="relative bg-white shadow-[0_24px_65px_rgba(0,0,0,0.72)] ring-1 ring-slate-200/40 overflow-hidden"
                style={{
                  aspectRatio: `${a4Placement.pageWidthMm} / ${a4Placement.pageHeightMm}`,
                  height:
                    a4Placement.pageHeightMm >= a4Placement.pageWidthMm
                      ? 'min(64vh, 540px)'
                      : 'auto',
                  width:
                    a4Placement.pageHeightMm < a4Placement.pageWidthMm
                      ? 'min(68vw, 620px)'
                      : 'auto',
                }}
              >
                {/* Printable margin guide hairline */}
                {(() => {
                  const mMm =
                    printSettings.margin === 'none'
                      ? 0
                      : printSettings.margin === 'narrow'
                        ? 6
                        : 12;
                  return mMm > 0 ? (
                    <div
                      style={{
                        left: `${(mMm / a4Placement.pageWidthMm) * 100}%`,
                        top: `${(mMm / a4Placement.pageHeightMm) * 100}%`,
                        right: `${(mMm / a4Placement.pageWidthMm) * 100}%`,
                        bottom: `${(mMm / a4Placement.pageHeightMm) * 100}%`,
                      }}
                      className="absolute border border-dashed border-cyan-500/40 pointer-events-none z-10"
                    />
                  ) : null;
                })()}

                <div
                  style={{
                    left: `${(a4Placement.drawXMm / a4Placement.pageWidthMm) * 100}%`,
                    top: `${(a4Placement.drawYMm / a4Placement.pageHeightMm) * 100}%`,
                    width: `${(a4Placement.drawWidthMm / a4Placement.pageWidthMm) * 100}%`,
                    height: `${(a4Placement.drawHeightMm / a4Placement.pageHeightMm) * 100}%`,
                  }}
                  className="absolute overflow-hidden"
                >
                  <canvas
                    ref={displayCanvasRef}
                    data-testid="processed-canvas"
                    className="block w-full h-full object-contain"
                  />
                  {splitCompare && (
                    <div
                      style={{ clipPath: `inset(0 ${100 - splitPercent}% 0 0)` }}
                      className="absolute inset-0 pointer-events-none"
                    >
                      <canvas
                        ref={beforeDisplayRef}
                        className="block w-full h-full object-contain"
                      />
                    </div>
                  )}
                </div>

                {/* Subtle A4 corner dimension stamp (unboxed) */}
                <span className="pointer-events-none absolute bottom-1.5 right-2 text-[10px] font-mono-num text-slate-400">
                  {printSettings.paperSize.toUpperCase()} · {a4Placement.pageWidthMm}×{a4Placement.pageHeightMm}mm
                </span>
              </div>
            ) : (
              <div className="relative rounded-md shadow-[0_22px_60px_rgba(0,0,0,0.65)] ring-1 ring-white/10 overflow-hidden bg-white">
                <canvas
                  ref={displayCanvasRef}
                  data-testid="processed-canvas"
                  className="block max-w-full max-h-[calc(100vh-205px)] w-auto h-auto object-contain"
                />

                {splitCompare && (
                  <>
                    <div
                      style={{ clipPath: `inset(0 ${100 - splitPercent}% 0 0)` }}
                      className="absolute inset-0 pointer-events-none"
                    >
                      <canvas
                        ref={beforeDisplayRef}
                        className="block w-full h-full object-contain"
                      />
                    </div>

                    <span className="pointer-events-none absolute top-2.5 left-2.5 px-2 py-0.5 rounded bg-slate-950/80 text-[10.5px] font-semibold text-slate-200 border border-slate-700/80">
                      Original
                    </span>
                    <span className="pointer-events-none absolute top-2.5 right-2.5 px-2 py-0.5 rounded bg-cyan-950/90 text-[10.5px] font-semibold text-cyan-200 border border-cyan-500/40">
                      Enhanced
                    </span>

                    <div
                      role="slider"
                      tabIndex={0}
                      aria-label="Before and after split comparison position"
                      aria-valuemin={2}
                      aria-valuemax={98}
                      aria-valuenow={Math.round(splitPercent)}
                      onKeyDown={(e) => {
                        if (e.key === 'ArrowLeft') setSplitPercent((v) => clamp(v - 4, 2, 98));
                        if (e.key === 'ArrowRight') setSplitPercent((v) => clamp(v + 4, 2, 98));
                      }}
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        setDraggingSplit(true);
                        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                      }}
                      onPointerMove={handleSplitPointerMove}
                      onPointerUp={(e) => {
                        e.stopPropagation();
                        setDraggingSplit(false);
                      }}
                      style={{ left: `${splitPercent}%` }}
                      className="absolute top-0 bottom-0 -translate-x-1/2 w-8 flex items-center justify-center cursor-ew-resize z-20 touch-none"
                    >
                      <div className="w-0.5 h-full bg-amber-400 shadow-[0_0_12px_rgba(251,191,36,0.9)]" />
                      <div className="absolute w-8 h-8 rounded-full bg-amber-400 border-2 border-white text-slate-950 flex items-center justify-center shadow-lg">
                        <MoveHorizontal className="w-4 h-4" strokeWidth={2.5} />
                      </div>
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Bottom Viewport Controls Bar (+ A4 Size Page Toggle) */}
      <div className="min-h-12 px-3 py-1.5 rounded-xl bg-[#101829] border border-slate-800/90 flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            onClick={() => handleZoomStep(-0.2)}
            disabled={!hasDocument || isManualCropping}
            aria-label="Zoom out"
            className="w-8 h-8 rounded-lg bg-[#162036] border border-slate-700/80 text-slate-200 hover:bg-slate-700/80 disabled:opacity-40 flex items-center justify-center transition-colors"
          >
            <Minus className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => handleZoomStep(0.2)}
            disabled={!hasDocument || isManualCropping}
            aria-label="Zoom in"
            className="w-8 h-8 rounded-lg bg-[#162036] border border-slate-700/80 text-slate-200 hover:bg-slate-700/80 disabled:opacity-40 flex items-center justify-center transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handleResetView}
            disabled={!hasDocument || isManualCropping}
            className="h-8 px-2.5 rounded-lg bg-[#162036] border border-slate-700/80 text-slate-200 hover:bg-slate-700/80 disabled:opacity-40 text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5 text-slate-400" />
            <span>Reset</span>
          </button>

          {/* A4 Size Page Workspace Switcher */}
          <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[#090f1d] border border-slate-800 ml-1">
            <button
              type="button"
              disabled={!hasDocument || isManualCropping}
              aria-pressed={pageViewMode === 'canvas'}
              onClick={() => setPageViewMode('canvas')}
              className={`h-7 px-2.5 rounded-md text-[11px] font-bold transition-colors whitespace-nowrap disabled:opacity-40 ${
                pageViewMode === 'canvas'
                  ? 'bg-cyan-500 text-slate-950'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              Fit Canvas
            </button>
            <button
              type="button"
              disabled={!hasDocument || isManualCropping}
              aria-pressed={pageViewMode === 'a4-page'}
              onClick={() => {
                onPrintSettingsChange({ paperSize: 'a4' });
                setPageViewMode('a4-page');
              }}
              className={`h-7 px-2.5 rounded-md text-[11px] font-bold flex items-center gap-1 transition-colors whitespace-nowrap disabled:opacity-40 ${
                pageViewMode === 'a4-page'
                  ? 'bg-cyan-500 text-slate-950'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <FileText className="w-3 h-3" />
              <span>A4 Size Page</span>
            </button>
          </div>

          {pageViewMode === 'a4-page' && hasDocument && (
            <select
              aria-label="A4 orientation"
              value={printSettings.orientation}
              onChange={(e) =>
                onPrintSettingsChange({
                  orientation: e.target.value as PrintSettings['orientation'],
                })
              }
              className="h-8 px-2 rounded-lg bg-[#162036] border border-slate-700 text-[11px] font-semibold text-slate-200 focus:outline-none focus:border-cyan-400"
            >
              <option value="auto">Auto</option>
              <option value="portrait">A4 Portrait</option>
              <option value="landscape">A4 Landscape</option>
            </select>
          )}
        </div>

        {/* Clean unboxed tabular zoom + lossless resolution readout */}
        <div className="flex items-center gap-2.5 text-xs font-mono-num min-w-0">
          {sourceDimensions && outputDimensions && (
            <span className="hidden md:inline text-slate-400 whitespace-nowrap">
              Original {sourceDimensions.width}×{sourceDimensions.height} · Output{' '}
              <span className="text-cyan-300 font-semibold">
                {outputDimensions.width}×{outputDimensions.height} px
              </span>{' '}
              · 300 DPI Lossless
            </span>
          )}
          <span className="text-cyan-200 text-[11.5px] font-semibold whitespace-nowrap">
            {zoom.toFixed(1)}x
          </span>
        </div>
      </div>
    </main>
  );
}
