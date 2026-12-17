import {
  Crop,
  FlipHorizontal2,
  FlipVertical2,
  Layers,
  Palette,
  Printer,
  RotateCcw,
  ScanLine,
  SlidersHorizontal,
  Sparkles,
  ZoomIn,
} from 'lucide-react';
import type {
  ColorMode,
  EditState,
  ExportFormat,
  MagicPreset,
  MarginPreset,
  OrientationMode,
  PaperSize,
  PrintSettings,
  UpscaleFactor,
} from '../types/document';
import { isFullQuad } from '../utils/documentMath';

interface InspectorPanelProps {
  hasDocument: boolean;
  pageCount: number;
  edit: EditState;
  printSettings: PrintSettings;
  isManualCropping: boolean;
  outputDimensions: { width: number; height: number } | null;
  onAutoCrop: () => void;
  onToggleManualCrop: () => void;
  onResetCrop: () => void;
  onFlipH: () => void;
  onFlipV: () => void;
  onMagicChange: (magic: MagicPreset) => void;
  onModeChange: (mode: ColorMode) => void;
  onSliderPreview: (patch: Partial<EditState>) => void;
  onSliderCommit: (patch: Partial<EditState>) => void;
  onUpscaleChange: (factor: UpscaleFactor) => void;
  onResetAdjustments: () => void;
  onApplyToAllPages: () => void;
  onPrintSettingsChange: (patch: Partial<PrintSettings>) => void;
}

const MAGIC_OPTIONS: { id: MagicPreset; label: string; hint: string }[] = [
  { id: 'color', label: 'Color', hint: 'Clean paper + vivid ink' },
  { id: 'grayscale', label: 'Grayscale', hint: 'Crisp office scan' },
  { id: 'bw', label: 'B&W Print', hint: 'Sharp binary laser text' },
  { id: 'shadow', label: 'Shadow Fix', hint: 'Remove uneven lighting' },
  { id: 'id-card', label: 'ID / NID', hint: 'Micro-text & card clarity' },
];

const MODE_OPTIONS: { id: ColorMode; label: string }[] = [
  { id: 'normal', label: 'Normal (original)' },
  { id: 'grayscale', label: 'Grayscale' },
  { id: 'color', label: 'Color' },
  { id: 'eco', label: 'Eco Toner (White BG)' },
];

const PAPER_SIZES: { id: PaperSize; label: string }[] = [
  { id: 'a4', label: 'A4' },
  { id: 'letter', label: 'Letter' },
  { id: 'legal', label: 'Legal' },
  { id: 'id-card', label: 'ID' },
  { id: 'fit', label: 'Fit' },
];

export function InspectorPanel({
  hasDocument,
  pageCount,
  edit,
  printSettings,
  isManualCropping,
  outputDimensions,
  onAutoCrop,
  onToggleManualCrop,
  onResetCrop,
  onFlipH,
  onFlipV,
  onMagicChange,
  onModeChange,
  onSliderPreview,
  onSliderCommit,
  onUpscaleChange,
  onResetAdjustments,
  onApplyToAllPages,
  onPrintSettingsChange,
}: InspectorPanelProps) {
  const hasCrop = !isFullQuad(edit.crop);
  const hasAdjustments =
    edit.black !== 0 ||
    edit.color !== 0 ||
    edit.contrast !== 0 ||
    edit.whitePoint !== 0 ||
    edit.sharpness !== 0 ||
    edit.denoise !== 0 ||
    edit.straighten !== 0;

  return (
    <aside
      aria-label="Document enhancement controls"
      className="w-full lg:w-[310px] xl:w-[328px] shrink-0 rounded-2xl bg-[#101829] border border-slate-800/90 p-3 overflow-y-auto studio-scroll space-y-3"
    >
      {/* SECTION 1: CROP & GEOMETRY */}
      <section className="rounded-xl bg-[#141e33] border border-slate-800/90 p-3.5 space-y-2.5">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-bold tracking-wider text-slate-200 flex items-center gap-2">
            <Crop className="w-3.5 h-3.5 text-cyan-400" />
            <span>Crop & Geometry</span>
          </h2>
          {hasCrop && hasDocument && (
            <button
              type="button"
              onClick={onResetCrop}
              className="text-[11px] font-medium text-cyan-400 hover:text-cyan-300 transition-colors"
            >
              Reset crop
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={onAutoCrop}
          disabled={!hasDocument}
          className="w-full h-10 px-4 rounded-lg bg-cyan-500 hover:bg-cyan-400 active:bg-cyan-600 text-slate-950 text-xs font-extrabold flex items-center justify-center gap-2 transition-colors shadow-[0_2px_12px_rgba(6,182,212,0.28)] disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap focus-visible:outline-2 focus-visible:outline-cyan-300"
        >
          <ScanLine className="w-4 h-4" />
          <span>Auto crop</span>
        </button>

        <button
          type="button"
          onClick={onToggleManualCrop}
          disabled={!hasDocument}
          aria-pressed={isManualCropping}
          className={`w-full h-10 px-4 rounded-lg border text-xs font-semibold flex items-center justify-center gap-2 transition-colors disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap focus-visible:outline-2 focus-visible:outline-cyan-300 ${
            isManualCropping
              ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
              : 'bg-[#1a2640] border-slate-700/80 text-slate-200 hover:bg-[#21304f] hover:border-slate-600'
          }`}
        >
          <Crop className="w-4 h-4" />
          <span>{isManualCropping ? 'Done manual crop' : 'Manual 4-corner crop'}</span>
        </button>

        {/* Fine Straighten + Flip controls */}
        <div className="pt-1 space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <label htmlFor="slider-straighten" className="text-slate-300 font-medium">
              Straighten
            </label>
            <span className="text-slate-400 font-mono-num">
              {edit.straighten > 0 ? `+${edit.straighten.toFixed(1)}°` : `${edit.straighten.toFixed(1)}°`}
            </span>
          </div>
          <input
            id="slider-straighten"
            type="range"
            min={-15}
            max={15}
            step={0.5}
            disabled={!hasDocument}
            value={edit.straighten}
            onChange={(e) => onSliderPreview({ straighten: parseFloat(e.target.value) })}
            onMouseUp={(e) =>
              onSliderCommit({ straighten: parseFloat((e.target as HTMLInputElement).value) })
            }
            onTouchEnd={(e) =>
              onSliderCommit({ straighten: parseFloat((e.target as HTMLInputElement).value) })
            }
            className="studio-slider"
          />
          <div className="grid grid-cols-2 gap-2 pt-1">
            <button
              type="button"
              onClick={onFlipH}
              disabled={!hasDocument}
              aria-pressed={edit.flipH}
              className={`h-8 px-2.5 rounded-lg border text-[11.5px] font-medium flex items-center justify-center gap-1.5 transition-colors disabled:opacity-40 ${
                edit.flipH
                  ? 'bg-cyan-500/20 border-cyan-400/70 text-cyan-200'
                  : 'bg-[#18233a] border-slate-700/70 text-slate-300 hover:bg-[#202f4d]'
              }`}
            >
              <FlipHorizontal2 className="w-3.5 h-3.5" />
              <span>Flip H</span>
            </button>
            <button
              type="button"
              onClick={onFlipV}
              disabled={!hasDocument}
              aria-pressed={edit.flipV}
              className={`h-8 px-2.5 rounded-lg border text-[11.5px] font-medium flex items-center justify-center gap-1.5 transition-colors disabled:opacity-40 ${
                edit.flipV
                  ? 'bg-cyan-500/20 border-cyan-400/70 text-cyan-200'
                  : 'bg-[#18233a] border-slate-700/70 text-slate-300 hover:bg-[#202f4d]'
              }`}
            >
              <FlipVertical2 className="w-3.5 h-3.5" />
              <span>Flip V</span>
            </button>
          </div>
        </div>
      </section>

      {/* SECTION 2: MAGIC SCAN PRESETS */}
      <section className="rounded-xl bg-[#141e33] border border-slate-800/90 p-3.5 space-y-2.5">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-bold tracking-wider text-slate-200 flex items-center gap-2">
            <Sparkles className="w-3.5 h-3.5 text-cyan-400" />
            <span>Magic Scan</span>
          </h2>
          {edit.magic !== 'none' && hasDocument && (
            <button
              type="button"
              onClick={() => onMagicChange('none')}
              className="text-[11px] font-medium text-cyan-400 hover:text-cyan-300 transition-colors"
            >
              Clear
            </button>
          )}
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          {MAGIC_OPTIONS.map((opt, idx) => {
            const active = edit.magic === opt.id;
            const spanFull = idx === MAGIC_OPTIONS.length - 1;
            return (
              <button
                key={opt.id}
                type="button"
                disabled={!hasDocument}
                aria-pressed={active}
                aria-label={`Magic ${opt.label}`}
                title={opt.hint}
                onClick={() => onMagicChange(active ? 'none' : opt.id)}
                className={`h-8.5 px-3 rounded-lg border text-xs font-semibold transition-colors disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap focus-visible:outline-2 focus-visible:outline-cyan-300 ${
                  spanFull ? 'col-span-2' : ''
                } ${
                  active
                    ? 'bg-cyan-500 border-cyan-300 text-slate-950 font-bold shadow-[0_2px_10px_rgba(6,182,212,0.3)]'
                    : 'bg-[#1a2640] border-slate-700/80 text-slate-200 hover:bg-[#21304f] hover:border-slate-600'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </section>

      {/* SECTION 3: MODE */}
      <section className="rounded-xl bg-[#141e33] border border-slate-800/90 p-3 space-y-2">
        <h2 className="text-xs font-bold tracking-wider text-slate-200 flex items-center gap-2">
          <Palette className="w-3.5 h-3.5 text-cyan-400" />
          <span>Mode</span>
        </h2>

        <div className="space-y-1.5">
          {MODE_OPTIONS.map((opt) => {
            const active = edit.mode === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                disabled={!hasDocument}
                aria-pressed={active}
                aria-label={`Mode ${opt.label}`}
                onClick={() => onModeChange(opt.id)}
                className={`w-full h-8.5 px-3.5 rounded-lg border text-xs font-semibold transition-colors disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap focus-visible:outline-2 focus-visible:outline-cyan-300 ${
                  active
                    ? 'bg-blue-600 border-blue-400/80 text-white shadow-[0_2px_10px_rgba(37,99,235,0.32)]'
                    : 'bg-[#1a2640] border-slate-700/80 text-slate-200 hover:bg-[#21304f] hover:border-slate-600'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </section>

      {/* SECTION 4: ADJUSTMENTS & UPSCALE */}
      <section className="rounded-xl bg-[#141e33] border border-slate-800/90 p-3.5 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-bold tracking-wider text-slate-200 flex items-center gap-2">
            <SlidersHorizontal className="w-3.5 h-3.5 text-cyan-400" />
            <span>Adjustments</span>
          </h2>
          {hasAdjustments && hasDocument && (
            <button
              type="button"
              onClick={onResetAdjustments}
              className="text-[11px] font-medium text-cyan-400 hover:text-cyan-300 flex items-center gap-1 transition-colors"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset</span>
            </button>
          )}
        </div>

        <SliderControl
          id="slider-black"
          label="Black"
          min={-100}
          max={100}
          value={edit.black}
          disabled={!hasDocument}
          onPreview={(v) => onSliderPreview({ black: v })}
          onCommit={(v) => onSliderCommit({ black: v })}
        />

        <SliderControl
          id="slider-color"
          label="Color"
          min={-100}
          max={100}
          value={edit.color}
          disabled={!hasDocument}
          onPreview={(v) => onSliderPreview({ color: v })}
          onCommit={(v) => onSliderCommit({ color: v })}
        />

        <SliderControl
          id="slider-contrast"
          label="Contrast"
          min={-100}
          max={100}
          value={edit.contrast}
          disabled={!hasDocument}
          onPreview={(v) => onSliderPreview({ contrast: v })}
          onCommit={(v) => onSliderCommit({ contrast: v })}
        />

        <SliderControl
          id="slider-white"
          label="White Point"
          min={-100}
          max={100}
          value={edit.whitePoint}
          disabled={!hasDocument}
          onPreview={(v) => onSliderPreview({ whitePoint: v })}
          onCommit={(v) => onSliderCommit({ whitePoint: v })}
        />

        <SliderControl
          id="slider-sharpness"
          label="Sharpness"
          min={0}
          max={100}
          value={edit.sharpness}
          disabled={!hasDocument}
          onPreview={(v) => onSliderPreview({ sharpness: v })}
          onCommit={(v) => onSliderCommit({ sharpness: v })}
        />

        <SliderControl
          id="slider-denoise"
          label="Clean BG / Denoise"
          min={0}
          max={100}
          value={edit.denoise}
          disabled={!hasDocument}
          onPreview={(v) => onSliderPreview({ denoise: v })}
          onCommit={(v) => onSliderCommit({ denoise: v })}
        />

        {/* Upgraded Lossless Upscale Control */}
        <div className="pt-1 space-y-2">
          <div className="flex items-center justify-between text-[11.5px]">
            <span className="font-semibold text-slate-300 flex items-center gap-1.5">
              <ZoomIn className="w-3.5 h-3.5 text-cyan-400" />
              <span>HD Upscale</span>
            </span>
            {outputDimensions && (
              <span className="text-slate-400 font-mono-num">
                {outputDimensions.width} × {outputDimensions.height}
              </span>
            )}
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {([1, 2, 4] as UpscaleFactor[]).map((factor) => {
              const active = edit.upscale === factor;
              return (
                <button
                  key={factor}
                  type="button"
                  disabled={!hasDocument}
                  aria-pressed={active}
                  onClick={() => onUpscaleChange(factor)}
                  className={`h-9 rounded-lg border text-xs font-bold transition-colors disabled:opacity-40 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-cyan-300 ${
                    active
                      ? 'bg-cyan-500 border-cyan-300 text-slate-950 shadow-[0_2px_10px_rgba(6,182,212,0.28)]'
                      : 'bg-[#1a2640] border-slate-700/80 text-slate-300 hover:bg-[#21304f]'
                  }`}
                >
                  {factor === 1 ? '1x Native' : factor === 2 ? '2x HD' : '4x Print'}
                </button>
              );
            })}
          </div>
        </div>

        {/* Batch apply when multi-page */}
        {pageCount > 1 && (
          <button
            type="button"
            onClick={onApplyToAllPages}
            className="w-full h-9 px-3 rounded-lg border border-cyan-500/40 bg-cyan-950/40 hover:bg-cyan-900/50 text-cyan-200 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Apply settings to all {pageCount} pages</span>
          </button>
        )}
      </section>

      {/* SECTION 5: PRINT & EXPORT SETUP */}
      <section className="rounded-xl bg-[#141e33] border border-slate-800/90 p-3.5 space-y-3">
        <h2 className="text-xs font-bold tracking-wider text-slate-200 flex items-center gap-2">
          <Printer className="w-3.5 h-3.5 text-cyan-400" />
          <span>Print & Export Setup</span>
        </h2>

        {/* Paper Size */}
        <div className="space-y-1.5">
          <span className="text-[11px] font-medium text-slate-400 block">Paper Size</span>
          <div className="grid grid-cols-5 gap-1">
            {PAPER_SIZES.map((p) => {
              const active = printSettings.paperSize === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onPrintSettingsChange({ paperSize: p.id })}
                  className={`h-8 rounded-md text-[11px] font-semibold transition-colors border ${
                    active
                      ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                      : 'bg-[#1a2640] border-slate-700/70 text-slate-300 hover:bg-[#21304f]'
                  }`}
                >
                  {p.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Margins & Orientation */}
        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1">
            <label htmlFor="select-margin" className="text-[11px] font-medium text-slate-400 block">
              Margins
            </label>
            <select
              id="select-margin"
              value={printSettings.margin}
              onChange={(e) =>
                onPrintSettingsChange({ margin: e.target.value as MarginPreset })
              }
              className="w-full h-8 px-2 rounded-lg bg-[#1a2640] border border-slate-700/80 text-xs text-slate-200 focus:outline-none focus:border-cyan-400"
            >
              <option value="none">Borderless</option>
              <option value="narrow">Narrow (6mm)</option>
              <option value="normal">Normal (12mm)</option>
            </select>
          </div>

          <div className="space-y-1">
            <label htmlFor="select-orient" className="text-[11px] font-medium text-slate-400 block">
              Orientation
            </label>
            <select
              id="select-orient"
              value={printSettings.orientation}
              onChange={(e) =>
                onPrintSettingsChange({ orientation: e.target.value as OrientationMode })
              }
              className="w-full h-8 px-2 rounded-lg bg-[#1a2640] border border-slate-700/80 text-xs text-slate-200 focus:outline-none focus:border-cyan-400"
            >
              <option value="auto">Auto</option>
              <option value="portrait">Portrait</option>
              <option value="landscape">Landscape</option>
            </select>
          </div>
        </div>

        {/* Export format */}
        <div className="space-y-1.5">
          <span className="text-[11px] font-medium text-slate-400 block">
            Image Format (Lossless Full Res)
          </span>
          <div className="grid grid-cols-3 gap-1.5">
            {(['png', 'jpeg', 'webp'] as ExportFormat[]).map((fmt) => {
              const active = printSettings.exportFormat === fmt;
              return (
                <button
                  key={fmt}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onPrintSettingsChange({ exportFormat: fmt })}
                  className={`h-8 rounded-md text-[11px] font-semibold uppercase transition-colors border ${
                    active
                      ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                      : 'bg-[#1a2640] border-slate-700/70 text-slate-300 hover:bg-[#21304f]'
                  }`}
                >
                  {fmt === 'jpeg' ? 'JPG' : fmt}
                </button>
              );
            })}
          </div>
        </div>
      </section>
    </aside>
  );
}

interface SliderControlProps {
  id: string;
  label: string;
  min: number;
  max: number;
  value: number;
  disabled: boolean;
  onPreview: (value: number) => void;
  onCommit: (value: number) => void;
}

function SliderControl({
  id,
  label,
  min,
  max,
  value,
  disabled,
  onPreview,
  onCommit,
}: SliderControlProps) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-xs">
        <label htmlFor={id} className="text-slate-200 font-semibold">
          {label}
        </label>
        <span className="text-slate-400 font-mono-num">
          {value > 0 ? `+${value}` : value}
        </span>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={1}
        disabled={disabled}
        value={value}
        onChange={(e) => onPreview(parseInt(e.target.value, 10))}
        onMouseUp={(e) => onCommit(parseInt((e.target as HTMLInputElement).value, 10))}
        onTouchEnd={(e) => onCommit(parseInt((e.target as HTMLInputElement).value, 10))}
        onKeyUp={(e) => onCommit(parseInt((e.target as HTMLInputElement).value, 10))}
        className="studio-slider"
      />
    </div>
  );
}
