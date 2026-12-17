import { useEffect, useMemo, useState } from 'react';
import { jsPDF } from 'jspdf';
import {
  Check,
  Download,
  Grid2X2,
  Printer,
  Scissors,
  X,
} from 'lucide-react';
import type { PrintSheetPaper } from '../types/photo';
import { computePhotoSheetGrid } from '../utils/photoMath';

export interface PrintableImageSource {
  id: string;
  name: string;
  dataUrl: string;
  widthPx: number;
  heightPx: number;
  /** Physical target size in mm if passport/visa photo, or null for full-page document fit */
  physicalWidthMm: number | null;
  physicalHeightMm: number | null;
}

interface PrintPreviewModalProps {
  isOpen: boolean;
  mode: 'document' | 'photo';
  items: PrintableImageSource[];
  onClose: () => void;
}

type PrinterProfile = 'system' | 'photo-glossy' | 'office-laser' | 'id-card' | 'save-pdf';

const PAPER_OPTIONS: { id: PrintSheetPaper; label: string; desc: string }[] = [
  { id: 'a4', label: 'A4', desc: '210 × 297 mm' },
  { id: '4x6', label: '4×6 (4R)', desc: '101.6 × 152.4 mm' },
  { id: '5x7', label: '5×7 (5R)', desc: '127 × 177.8 mm' },
  { id: 'letter', label: 'Letter', desc: '215.9 × 279.4 mm' },
  { id: 'legal', label: 'Legal', desc: '215.9 × 355.6 mm' },
  { id: 'id-card', label: 'ID Card', desc: '85.6 × 54 mm' },
];

export function PrintPreviewModal({
  isOpen,
  mode,
  items,
  onClose,
}: PrintPreviewModalProps) {
  const [printerProfile, setPrinterProfile] = useState<PrinterProfile>('system');
  const [paper, setPaper] = useState<PrintSheetPaper>('a4');
  const [orientation, setOrientation] = useState<'auto' | 'portrait' | 'landscape'>('auto');
  const [copiesPerSheet, setCopiesPerSheet] = useState<number>(mode === 'photo' ? 8 : 1);
  const [sheetCopies, setSheetCopies] = useState<number>(1);
  const [gapMm, setGapMm] = useState<number>(3);
  const [marginMm, setMarginMm] = useState<number>(mode === 'photo' ? 6 : 6);
  const [showCutGuides, setShowCutGuides] = useState<boolean>(mode === 'photo');
  const [colorMode, setColorMode] = useState<'color' | 'bw'>('color');
  const [activeSheetIdx, setActiveSheetIdx] = useState<number>(0);
  const [isBusy, setIsBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  // Reset defaults when opening for photo vs document
  useEffect(() => {
    if (!isOpen) return;
    setActiveSheetIdx(0);
    setStatusMessage(null);
    if (mode === 'photo') {
      setPaper('a4');
      setCopiesPerSheet(8);
      setMarginMm(6);
      setGapMm(3);
      setShowCutGuides(true);
    } else {
      setPaper('a4');
      setCopiesPerSheet(1);
      setMarginMm(6);
      setGapMm(0);
      setShowCutGuides(false);
    }
  }, [isOpen, mode]);

  const handlePrinterProfileChange = (profile: PrinterProfile) => {
    setPrinterProfile(profile);
    if (profile === 'photo-glossy') {
      setPaper('4x6');
      setMarginMm(4);
      setColorMode('color');
      if (mode === 'photo') setCopiesPerSheet(6);
    } else if (profile === 'office-laser') {
      setPaper('a4');
      setMarginMm(8);
      setColorMode('bw');
    } else if (profile === 'id-card') {
      setPaper('id-card');
      setMarginMm(0);
      setCopiesPerSheet(1);
      setColorMode('color');
    }
  };

  const activeItem = items[Math.min(activeSheetIdx, Math.max(0, items.length - 1))] ?? null;

  // Compute physical layout for preview & output
  const sheetLayout = useMemo(() => {
    if (!activeItem) return null;
    if (mode === 'photo') {
      const itemW = activeItem.physicalWidthMm ?? 40;
      const itemH = activeItem.physicalHeightMm ?? 50;
      return computePhotoSheetGrid(
        paper,
        itemW,
        itemH,
        copiesPerSheet,
        gapMm,
        marginMm,
        orientation
      );
    }
    // Document mode: single full-page image preserving exact aspect ratio
    const imgRatio = activeItem.widthPx / Math.max(1, activeItem.heightPx);
    const docOrient =
      orientation === 'auto'
        ? imgRatio > 1.05
          ? 'landscape'
          : 'portrait'
        : orientation;
    const baseGrid = computePhotoSheetGrid(paper, 1000, 1000 / imgRatio, 1, 0, marginMm, docOrient);
    return baseGrid;
  }, [activeItem, mode, paper, copiesPerSheet, gapMm, marginMm, orientation]);

  if (!isOpen || !activeItem || !sheetLayout) return null;

  const buildPdfAndSave = async () => {
    setIsBusy(true);
    setStatusMessage(null);
    try {
      const pdf = new jsPDF({
        orientation: sheetLayout.orientation,
        unit: 'mm',
        format: [sheetLayout.paperWidthMm, sheetLayout.paperHeightMm],
        compress: false,
      });

      const sheetsToRender = mode === 'photo' ? [activeItem] : items;

      for (let sIdx = 0; sIdx < sheetsToRender.length; sIdx++) {
        const current = sheetsToRender[sIdx];
        const layout =
          mode === 'photo'
            ? sheetLayout
            : computePhotoSheetGrid(
                paper,
                1000,
                1000 / (current.widthPx / Math.max(1, current.heightPx)),
                1,
                0,
                marginMm,
                orientation === 'auto'
                  ? current.widthPx > current.heightPx * 1.05
                    ? 'landscape'
                    : 'portrait'
                  : orientation
              );

        for (let copyNum = 0; copyNum < sheetCopies; copyNum++) {
          if (sIdx > 0 || copyNum > 0) {
            pdf.addPage([layout.paperWidthMm, layout.paperHeightMm], layout.orientation);
          }

          // Optional B&W conversion or 90-degree rotation for lossless print PDF
          let srcDataUrl = current.dataUrl;
          if (colorMode === 'bw') {
            srcDataUrl = await convertDataUrlToGrayscalePng(srcDataUrl);
          }
          const needsRotatedImg = layout.tiles.some((t) => t.rotated);
          const rotatedDataUrl = needsRotatedImg ? await rotateDataUrl90Png(srcDataUrl) : srcDataUrl;

          for (const tile of layout.tiles) {
            pdf.addImage(
              tile.rotated ? rotatedDataUrl : srcDataUrl,
              'PNG',
              tile.xMm,
              tile.yMm,
              tile.wMm,
              tile.hMm,
              undefined,
              'NONE'
            );
            if (showCutGuides) {
              pdf.setDrawColor(148, 163, 184);
              pdf.setLineWidth(0.15);
              pdf.rect(tile.xMm, tile.yMm, tile.wMm, tile.hMm);
            }
          }
        }
      }

      const fileLabel =
        mode === 'photo'
          ? `Photo_Print_Sheet_${paper.toUpperCase()}_${sheetLayout.tiles.length}x_300DPI.pdf`
          : `Document_Print_Sheet_${paper.toUpperCase()}_Lossless.pdf`;
      pdf.save(fileLabel);
      setStatusMessage('300 DPI Lossless Print PDF ডাউনলোড হয়েছে!');
    } finally {
      setIsBusy(false);
    }
  };

  const triggerNativePrinterDialog = async () => {
    if (printerProfile === 'save-pdf') {
      await buildPdfAndSave();
      return;
    }

    setIsBusy(true);
    setStatusMessage(null);
    try {
      // Mount an isolated @media print root directly inside document.body so OS native
      // printer selector (Epson / Canon / HP / Save as PDF) prints cleanly with exact mm dimensions.
      let printRoot = document.getElementById('studio-print-root');
      if (!printRoot) {
        printRoot = document.createElement('div');
        printRoot.id = 'studio-print-root';
        document.body.appendChild(printRoot);
      }

      // Inject dynamic @page rule matching exact chosen paper size & orientation
      let pageStyle = document.getElementById('studio-print-page-style');
      if (!pageStyle) {
        pageStyle = document.createElement('style');
        pageStyle.id = 'studio-print-page-style';
        document.head.appendChild(pageStyle);
      }
      pageStyle.textContent = `@media print { @page { size: ${sheetLayout.paperWidthMm}mm ${sheetLayout.paperHeightMm}mm; margin: 0; } }`;

      const sheetsToRender = mode === 'photo' ? [activeItem] : items;
      const bwFilter = colorMode === 'bw' ? 'filter: grayscale(100%);' : '';
      let html = '';

      for (const current of sheetsToRender) {
        const layout =
          mode === 'photo'
            ? sheetLayout
            : computePhotoSheetGrid(
                paper,
                1000,
                1000 / (current.widthPx / Math.max(1, current.heightPx)),
                1,
                0,
                marginMm,
                orientation === 'auto'
                  ? current.widthPx > current.heightPx * 1.05
                    ? 'landscape'
                    : 'portrait'
                  : orientation
              );

        const hasRot = layout.tiles.some((t) => t.rotated);
        const rotSrc = hasRot ? await rotateDataUrl90Png(current.dataUrl) : current.dataUrl;

        for (let copyNum = 0; copyNum < sheetCopies; copyNum++) {
          const tilesHtml = layout.tiles
            .map(
              (t) =>
                `<img src="${t.rotated ? rotSrc : current.dataUrl}" style="position:absolute;left:${t.xMm}mm;top:${t.yMm}mm;width:${t.wMm}mm;height:${t.hMm}mm;object-fit:contain;${bwFilter}${
                  showCutGuides ? 'outline:0.2mm dashed #94a3b8;' : ''
                }" />`
            )
            .join('');
          html += `<div class="print-sheet-page" style="width:${layout.paperWidthMm}mm;height:${layout.paperHeightMm}mm;">${tilesHtml}</div>`;
        }
      }

      printRoot.innerHTML = html;

      // Wait briefly for images to decode before triggering OS native printer dialog
      await new Promise((r) => setTimeout(r, 180));
      window.print();
      setStatusMessage('সিস্টেম প্রিন্টার ডায়ালগ পাঠানো হয়েছে।');
    } finally {
      setIsBusy(false);
    }
  };

  const quickCopyCounts = [1, 2, 4, 6, 8, 12, 16, 20].filter(
    (c) => c <= sheetLayout.maxFitPerPage || c === 1
  );

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="print-studio-title"
    >
      <div className="w-full max-w-5xl max-h-[92vh] rounded-2xl bg-[#0d1424] border border-slate-700/80 shadow-2xl flex flex-col overflow-hidden">
        {/* Modal Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-800 bg-[#111a2e] shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-cyan-500/15 border border-cyan-400/30 text-cyan-300 flex items-center justify-center">
              <Printer className="w-4.5 h-4.5" />
            </div>
            <div>
              <h2 id="print-studio-title" className="text-sm font-bold text-white">
                Print Setup & Printer Preview
              </h2>
              <p className="text-xs text-slate-400">
                প্রিন্টার, পেপার সাইজ ও কপি সংখ্যা সিলেক্ট করে 300 DPI লসলেস প্রিন্ট করুন
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close print preview modal"
            className="w-8 h-8 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 flex items-center justify-center transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Modal Body: Left Live Paper Preview + Right Printer Settings */}
        <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-y-auto lg:overflow-hidden">
          {/* Left: Live Physical Paper Preview */}
          <div className="flex-1 bg-[#080d18] p-5 flex flex-col items-center justify-center gap-3 min-h-[340px] border-b lg:border-b-0 lg:border-r border-slate-800/90">
            <div className="w-full flex items-center justify-between text-xs text-slate-400 max-w-lg">
              <span className="font-mono-num">
                {paper.toUpperCase()} · {sheetLayout.paperWidthMm} × {sheetLayout.paperHeightMm} mm
              </span>
              <span className="text-cyan-300 font-semibold font-mono-num">
                {mode === 'photo'
                  ? `${sheetLayout.tiles.length} copies on sheet`
                  : `Page ${activeSheetIdx + 1} of ${items.length}`}
              </span>
            </div>

            {/* Paper Sheet Visual Stage */}
            <div className="flex-1 w-full flex items-center justify-center min-h-[280px] p-2">
              <div
                data-testid="print-sheet-preview"
                className="relative bg-white shadow-[0_18px_50px_rgba(0,0,0,0.65)] ring-1 ring-slate-300/20 overflow-hidden"
                style={{
                  aspectRatio: `${sheetLayout.paperWidthMm} / ${sheetLayout.paperHeightMm}`,
                  height: sheetLayout.paperHeightMm >= sheetLayout.paperWidthMm ? '420px' : 'auto',
                  width: sheetLayout.paperHeightMm < sheetLayout.paperWidthMm ? '440px' : 'auto',
                  maxWidth: '100%',
                  maxHeight: '56vh',
                }}
              >
                {sheetLayout.tiles.map((tile, idx) => (
                  <div
                    key={idx}
                    style={{
                      left: `${(tile.xMm / sheetLayout.paperWidthMm) * 100}%`,
                      top: `${(tile.yMm / sheetLayout.paperHeightMm) * 100}%`,
                      width: `${(tile.wMm / sheetLayout.paperWidthMm) * 100}%`,
                      height: `${(tile.hMm / sheetLayout.paperHeightMm) * 100}%`,
                    }}
                    className={`absolute overflow-hidden ${
                      showCutGuides ? 'outline outline-1 outline-dashed outline-slate-400/85' : ''
                    }`}
                  >
                    <img
                      src={activeItem.dataUrl}
                      alt={`Print tile ${idx + 1}`}
                      referrerPolicy="no-referrer"
                      style={
                        tile.rotated
                          ? {
                              position: 'absolute',
                              top: '50%',
                              left: '50%',
                              width: `${(tile.hMm / tile.wMm) * 100}%`,
                              height: `${(tile.wMm / tile.hMm) * 100}%`,
                              transform: 'translate(-50%, -50%) rotate(90deg)',
                              objectFit: 'contain',
                            }
                          : undefined
                      }
                      className={`${tile.rotated ? '' : 'w-full h-full object-contain block'} ${
                        colorMode === 'bw' ? 'grayscale' : ''
                      }`}
                    />
                  </div>
                ))}
              </div>
            </div>

            {/* Multi-page navigator for Document Print */}
            {mode === 'document' && items.length > 1 && (
              <div className="flex items-center gap-2">
                {items.map((it, idx) => (
                  <button
                    key={it.id}
                    type="button"
                    onClick={() => setActiveSheetIdx(idx)}
                    className={`h-7 px-2.5 rounded-md text-xs font-mono-num font-semibold border transition-colors ${
                      idx === activeSheetIdx
                        ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                        : 'bg-[#111a2e] border-slate-700 text-slate-400 hover:text-white'
                    }`}
                  >
                    Page {idx + 1}
                  </button>
                ))}
              </div>
            )}

            <p className="text-[11px] text-slate-400 text-center font-mono-num">
              Native Resolution: {activeItem.widthPx} × {activeItem.heightPx} px · Zero Downscaling
            </p>
          </div>

          {/* Right: Printer Selection & Sheet Controls */}
          <div className="w-full lg:w-[340px] shrink-0 p-4 space-y-4 overflow-y-auto studio-scroll bg-[#0d1424]">
            {/* 1. Printer / Destination Selector */}
            <div className="space-y-1.5">
              <label
                htmlFor="printer-destination-select"
                className="text-xs font-bold text-slate-200 block"
              >
                Destination / Printer সিলেক্ট করুন
              </label>
              <select
                id="printer-destination-select"
                value={printerProfile}
                onChange={(e) => handlePrinterProfileChange(e.target.value as PrinterProfile)}
                className="w-full h-9 px-3 rounded-lg bg-[#141e33] border border-slate-700 text-xs font-medium text-slate-100 focus:outline-none focus:border-cyan-400"
              >
                <option value="system">System Printer Dialog (Epson / Canon / HP / USB)</option>
                <option value="photo-glossy">Photo Glossy Printer (4×6 / 4R Color)</option>
                <option value="office-laser">Office Laser Printer (A4 Black & White)</option>
                <option value="id-card">ID / PVC Card Printer (CR80 Borderless)</option>
                <option value="save-pdf">Save Print-Ready Sheet as Lossless PDF</option>
              </select>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                Print Now চাপলে আপনার কম্পিউটারে কানেক্ট থাকা প্রিন্টার (Epson L805/L3210, Canon, HP) সরাসরি সিলেক্ট করতে পারবেন।
              </p>
            </div>

            {/* 2. Paper Size */}
            <div className="space-y-1.5">
              <span className="text-xs font-bold text-slate-200 block">Paper Size</span>
              <div className="grid grid-cols-3 gap-1.5">
                {PAPER_OPTIONS.map((opt) => {
                  const active = paper === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setPaper(opt.id)}
                      className={`py-1.5 px-2 rounded-lg border text-center transition-colors ${
                        active
                          ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                          : 'bg-[#141e33] border-slate-700/80 text-slate-300 hover:border-slate-500'
                      }`}
                    >
                      <span className="block text-xs font-bold">{opt.label}</span>
                      <span className="block text-[9.5px] text-slate-400 font-mono-num">
                        {opt.desc}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 3. Multi-Copy Grid Controls (for Photo Studio) or Sheet Copies */}
            {mode === 'photo' ? (
              <div className="space-y-2 rounded-xl bg-[#111a2e] border border-slate-800 p-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-200 flex items-center gap-1.5">
                    <Grid2X2 className="w-3.5 h-3.5 text-cyan-400" />
                    <span>Photos per Sheet</span>
                  </span>
                  <span className="text-[11px] font-mono-num text-cyan-300">
                    Max {sheetLayout.maxFitPerPage}
                  </span>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {quickCopyCounts.map((cnt) => (
                    <button
                      key={cnt}
                      type="button"
                      onClick={() => setCopiesPerSheet(cnt)}
                      className={`h-7 min-w-[36px] px-2 rounded-md text-xs font-bold font-mono-num border transition-colors ${
                        copiesPerSheet === cnt
                          ? 'bg-cyan-500 text-slate-950 border-cyan-300'
                          : 'bg-[#18233a] border-slate-700 text-slate-300 hover:border-slate-500'
                      }`}
                    >
                      {cnt}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-2 gap-2 pt-1">
                  <div>
                    <label htmlFor="print-gap" className="text-[11px] text-slate-400 block mb-1">
                      Photo Gap: {gapMm}mm
                    </label>
                    <input
                      id="print-gap"
                      type="range"
                      min={0}
                      max={10}
                      step={1}
                      value={gapMm}
                      onChange={(e) => setGapMm(parseInt(e.target.value, 10))}
                      className="studio-slider"
                    />
                  </div>
                  <div>
                    <label htmlFor="print-margin" className="text-[11px] text-slate-400 block mb-1">
                      Margin: {marginMm}mm
                    </label>
                    <input
                      id="print-margin"
                      type="range"
                      min={0}
                      max={16}
                      step={1}
                      value={marginMm}
                      onChange={(e) => setMarginMm(parseInt(e.target.value, 10))}
                      className="studio-slider"
                    />
                  </div>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <label htmlFor="doc-sheet-copies" className="text-xs font-semibold text-slate-300 block">
                    Copies
                  </label>
                  <input
                    id="doc-sheet-copies"
                    type="number"
                    min={1}
                    max={20}
                    value={sheetCopies}
                    onChange={(e) =>
                      setSheetCopies(Math.max(1, Math.min(20, parseInt(e.target.value, 10) || 1)))
                    }
                    className="w-full h-9 px-3 rounded-lg bg-[#141e33] border border-slate-700 text-xs text-white font-mono-num focus:outline-none focus:border-cyan-400"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="doc-margin-select" className="text-xs font-semibold text-slate-300 block">
                    Margins
                  </label>
                  <select
                    id="doc-margin-select"
                    value={marginMm}
                    onChange={(e) => setMarginMm(parseInt(e.target.value, 10))}
                    className="w-full h-9 px-2.5 rounded-lg bg-[#141e33] border border-slate-700 text-xs text-white focus:outline-none focus:border-cyan-400"
                  >
                    <option value={0}>Borderless (0mm)</option>
                    <option value={6}>Narrow (6mm)</option>
                    <option value={12}>Normal (12mm)</option>
                  </select>
                </div>
              </div>
            )}

            {/* 4. Orientation & Color Mode */}
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <label htmlFor="print-orientation" className="text-xs font-semibold text-slate-300 block">
                  Orientation
                </label>
                <select
                  id="print-orientation"
                  value={orientation}
                  onChange={(e) =>
                    setOrientation(e.target.value as 'auto' | 'portrait' | 'landscape')
                  }
                  className="w-full h-9 px-2.5 rounded-lg bg-[#141e33] border border-slate-700 text-xs text-slate-100 focus:outline-none focus:border-cyan-400"
                >
                  <option value="auto">Auto</option>
                  <option value="portrait">Portrait</option>
                  <option value="landscape">Landscape</option>
                </select>
              </div>

              <div className="space-y-1">
                <span className="text-xs font-semibold text-slate-300 block">Print Color</span>
                <div className="grid grid-cols-2 gap-1">
                  <button
                    type="button"
                    aria-pressed={colorMode === 'color'}
                    onClick={() => setColorMode('color')}
                    className={`h-9 rounded-lg border text-xs font-semibold transition-colors ${
                      colorMode === 'color'
                        ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                        : 'bg-[#141e33] border-slate-700 text-slate-300'
                    }`}
                  >
                    Color
                  </button>
                  <button
                    type="button"
                    aria-pressed={colorMode === 'bw'}
                    onClick={() => setColorMode('bw')}
                    className={`h-9 rounded-lg border text-xs font-semibold transition-colors ${
                      colorMode === 'bw'
                        ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                        : 'bg-[#141e33] border-slate-700 text-slate-300'
                    }`}
                  >
                    B&W
                  </button>
                </div>
              </div>
            </div>

            {/* 5. Cut Guides Toggle */}
            <label className="flex items-center justify-between p-2.5 rounded-xl bg-[#111a2e] border border-slate-800 cursor-pointer">
              <span className="text-xs font-semibold text-slate-200 flex items-center gap-2">
                <Scissors className="w-3.5 h-3.5 text-cyan-400" />
                <span>Cut Guide Marks (কাটিং লাইন)</span>
              </span>
              <input
                type="checkbox"
                checked={showCutGuides}
                onChange={(e) => setShowCutGuides(e.target.checked)}
                className="w-4 h-4 accent-cyan-500 rounded"
              />
            </label>

            {statusMessage && (
              <div className="px-3 py-2 rounded-lg bg-cyan-950/70 border border-cyan-500/40 text-cyan-200 text-xs flex items-center gap-2">
                <Check className="w-3.5 h-3.5 shrink-0" />
                <span>{statusMessage}</span>
              </div>
            )}
          </div>
        </div>

        {/* Modal Footer Actions */}
        <div className="px-5 py-3.5 border-t border-slate-800 bg-[#111a2e] flex flex-wrap items-center justify-between gap-2.5 shrink-0">
          <span className="text-xs text-slate-400 hidden sm:inline">
            লসলেস 300 DPI আউটপুট · রেজোলিউশন অক্ষুণ্ণ থাকবে
          </span>
          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-4 rounded-lg border border-slate-700 text-xs font-semibold text-slate-300 hover:text-white hover:bg-slate-800 transition-colors"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={isBusy}
              onClick={buildPdfAndSave}
              className="h-9 px-4 rounded-lg border border-cyan-500/40 bg-cyan-950/50 hover:bg-cyan-900/60 text-cyan-100 text-xs font-semibold flex items-center gap-1.5 transition-colors disabled:opacity-40"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Save Print PDF</span>
            </button>
            <button
              type="button"
              disabled={isBusy}
              onClick={triggerNativePrinterDialog}
              className="h-9 px-5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold flex items-center gap-1.5 shadow-[0_4px_16px_rgba(37,99,235,0.38)] transition-colors disabled:opacity-40"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print Now</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

async function convertDataUrlToGrayscalePng(dataUrl: string): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      const ctx = c.getContext('2d');
      if (!ctx) {
        resolve(dataUrl);
        return;
      }
      ctx.drawImage(img, 0, 0);
      const id = ctx.getImageData(0, 0, c.width, c.height);
      const d = id.data;
      for (let i = 0; i < d.length; i += 4) {
        const g = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
        d[i] = d[i + 1] = d[i + 2] = g;
      }
      ctx.putImageData(id, 0, 0);
      resolve(c.toDataURL('image/png'));
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

async function rotateDataUrl90Png(dataUrl: string): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = img.naturalHeight;
      c.height = img.naturalWidth;
      const ctx = c.getContext('2d');
      if (!ctx) {
        resolve(dataUrl);
        return;
      }
      ctx.translate(c.width / 2, c.height / 2);
      ctx.rotate(Math.PI / 2);
      ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
      resolve(c.toDataURL('image/png'));
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}
