import {
  Camera,
  Columns2,
  Download,
  FileText,
  Printer,
  Puzzle,
  Redo2,
  RotateCw,
  Scan,
  Undo2,
} from 'lucide-react';

export type ActiveWorkspace = 'document' | 'photo';

interface HeaderBarProps {
  activeWorkspace: ActiveWorkspace;
  onWorkspaceChange: (ws: ActiveWorkspace) => void;
  hasDocument: boolean;
  canUndo: boolean;
  canRedo: boolean;
  splitCompare: boolean;
  isExporting: boolean;
  pageCount: number;
  onUndo: () => void;
  onRedo: () => void;
  onRotate90: () => void;
  onToggleSplitCompare: () => void;
  onPrint: () => void;
  onDownloadPdf: () => void;
  onDownloadImage: () => void;
  onOpenExtensionModal: () => void;
}

export function HeaderBar({
  activeWorkspace,
  onWorkspaceChange,
  hasDocument,
  canUndo,
  canRedo,
  splitCompare,
  isExporting,
  pageCount,
  onUndo,
  onRedo,
  onRotate90,
  onToggleSplitCompare,
  onPrint,
  onDownloadPdf,
  onDownloadImage,
  onOpenExtensionModal,
}: HeaderBarProps) {
  return (
    <header className="flex flex-wrap lg:flex-nowrap items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-2xl bg-[#101829] border border-slate-800/90 shadow-[0_8px_28px_rgba(0,0,0,0.4)] shrink-0">
      {/* Zone 1: Brand + Workspace Switcher */}
      <div className="flex items-center gap-3 min-w-0">
        <div className="flex items-center gap-2.5 shrink-0">
          <div
            className="w-9 h-9 rounded-xl bg-gradient-to-br from-cyan-500 to-blue-600 flex items-center justify-center text-white shadow-[0_4px_14px_rgba(6,182,212,0.3)] shrink-0"
            aria-hidden="true"
          >
            <Scan className="w-4.5 h-4.5" strokeWidth={2.3} />
          </div>
          <div className="min-w-0">
            <h1 className="text-[15.5px] font-extrabold tracking-tight text-white leading-tight whitespace-nowrap">
              Document & Photo Studio
            </h1>
            <p className="text-[11px] text-slate-400 leading-tight truncate hidden xl:block">
              Lossless print-ready studio suite
            </p>
          </div>
        </div>

        {/* Workspace Mode Switcher */}
        <nav
          aria-label="Studio workspace"
          className="flex items-center gap-1 p-1 rounded-xl bg-[#090f1d] border border-slate-800 shrink-0"
        >
          <button
            type="button"
            aria-current={activeWorkspace === 'document' ? 'page' : undefined}
            onClick={() => onWorkspaceChange('document')}
            className={`h-8 px-3 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
              activeWorkspace === 'document'
                ? 'bg-cyan-500 text-slate-950 shadow-sm'
                : 'text-slate-300 hover:text-white hover:bg-slate-800/60'
            }`}
          >
            <FileText className="w-3.5 h-3.5" />
            <span>Document Print</span>
          </button>
          <button
            type="button"
            aria-current={activeWorkspace === 'photo' ? 'page' : undefined}
            onClick={() => onWorkspaceChange('photo')}
            className={`h-8 px-3 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
              activeWorkspace === 'photo'
                ? 'bg-cyan-500 text-slate-950 shadow-sm'
                : 'text-slate-300 hover:text-white hover:bg-slate-800/60'
            }`}
          >
            <Camera className="w-3.5 h-3.5" />
            <span>Photo Studio</span>
          </button>
        </nav>
      </div>

      {/* Zone 2: Document Quick Controls (only shown when in Document Print tab) */}
      {activeWorkspace === 'document' && (
        <div
          className="order-3 lg:order-2 w-full lg:w-auto flex items-center justify-between lg:justify-center gap-1.5 pt-2 lg:pt-0 border-t border-slate-800/90 lg:border-0 shrink-0"
          role="toolbar"
          aria-label="Document quick actions"
        >
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onUndo}
              disabled={!canUndo}
              title="Undo (Ctrl+Z)"
              aria-label="Undo"
              className="w-8 h-8 rounded-lg border border-slate-700/80 bg-[#162036] text-slate-200 flex items-center justify-center transition-colors hover:bg-slate-700/70 disabled:opacity-35 disabled:cursor-not-allowed"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onRedo}
              disabled={!canRedo}
              title="Redo (Ctrl+Y)"
              aria-label="Redo"
              className="w-8 h-8 rounded-lg border border-slate-700/80 bg-[#162036] text-slate-200 flex items-center justify-center transition-colors hover:bg-slate-700/70 disabled:opacity-35 disabled:cursor-not-allowed"
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onRotate90}
              disabled={!hasDocument}
              title="Rotate 90° clockwise"
              aria-label="Rotate 90 degrees clockwise"
              className="w-8 h-8 rounded-lg border border-slate-700/80 bg-[#162036] text-slate-200 flex items-center justify-center transition-colors hover:bg-slate-700/70 disabled:opacity-35 disabled:cursor-not-allowed"
            >
              <RotateCw className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onToggleSplitCompare}
              disabled={!hasDocument}
              aria-pressed={splitCompare}
              title="Split before / after compare"
              aria-label="Toggle before and after split comparison"
              className={`w-8 h-8 rounded-lg border flex items-center justify-center transition-colors disabled:opacity-35 disabled:cursor-not-allowed ${
                splitCompare
                  ? 'bg-amber-400 text-slate-950 border-amber-200 shadow-sm'
                  : 'border-slate-700/80 bg-[#162036] text-amber-300 hover:bg-slate-700/70'
              }`}
            >
              <Columns2 className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={onOpenExtensionModal}
            aria-label="Chrome Extension Setup (Mobile)"
            className="lg:hidden h-8 px-2.5 rounded-lg border border-slate-700/80 bg-[#162036] text-slate-200 text-[11px] font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Puzzle className="w-3.5 h-3.5 text-cyan-400" />
            <span>Extension</span>
          </button>
        </div>
      )}

      {/* Zone 3: Right Export / Extension Actions */}
      <div className="order-2 lg:order-3 flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={onOpenExtensionModal}
          title="Chrome Extension Package"
          aria-label="Chrome Extension Setup"
          className={`${
            activeWorkspace === 'document' ? 'hidden lg:flex' : 'flex'
          } h-8.5 px-3 rounded-lg border border-slate-700/80 bg-[#162036] text-slate-200 text-xs font-semibold items-center gap-1.5 transition-colors hover:bg-slate-700/70 hover:border-cyan-500/40 whitespace-nowrap shrink-0`}
        >
          <Puzzle className="w-3.5 h-3.5 text-cyan-400" />
          <span className="hidden sm:inline">Extension</span>
        </button>

        {activeWorkspace === 'document' && (
          <>
            <button
              type="button"
              onClick={onPrint}
              disabled={!hasDocument || isExporting}
              aria-label="Print document"
              className="h-8.5 px-3 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold flex items-center gap-1.5 transition-colors shadow-sm disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print</span>
            </button>

            <button
              type="button"
              onClick={onDownloadPdf}
              disabled={!hasDocument || isExporting}
              aria-label={pageCount > 1 ? `Download ${pageCount}-page PDF` : 'Download PDF'}
              className="h-8.5 px-3 rounded-lg border border-slate-700 bg-[#162036] hover:bg-slate-700/80 text-slate-100 text-xs font-semibold flex items-center gap-1.5 transition-colors disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
            >
              <FileText className="w-3.5 h-3.5 text-cyan-400" />
              <span className="hidden sm:inline">PDF</span>
            </button>

            <button
              type="button"
              onClick={onDownloadImage}
              disabled={!hasDocument || isExporting}
              aria-label="Download processed image"
              className="h-8.5 px-3.5 rounded-lg bg-cyan-400 hover:bg-cyan-300 text-slate-950 text-xs font-extrabold flex items-center gap-1.5 transition-colors shadow-[0_2px_12px_rgba(34,211,238,0.28)] disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" strokeWidth={2.5} />
              <span className="hidden sm:inline">Download</span>
              <span className="sm:hidden">Save</span>
            </button>
          </>
        )}
      </div>
    </header>
  );
}
