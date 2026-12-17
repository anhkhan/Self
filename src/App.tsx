import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DocumentWorkspace } from './components/DocumentWorkspace';
import { ExtensionModal } from './components/ExtensionModal';
import { HeaderBar, type ActiveWorkspace } from './components/HeaderBar';
import { InspectorPanel } from './components/InspectorPanel';
import { PageSidebar } from './components/PageSidebar';
import { PhotoStudioView } from './components/PhotoStudioView';
import {
  PrintPreviewModal,
  type PrintableImageSource,
} from './components/PrintPreviewModal';
import type {
  ColorMode,
  CropQuad,
  DocumentPage,
  EditState,
  MagicPreset,
  PrintSettings,
  UpscaleFactor,
} from './types/document';
import {
  createThumbnailFromCanvas,
  detectAutoCropForImage,
  loadImageElement,
  renderOrientedCanvas,
  renderProcessedDocument,
} from './utils/canvasProcessor';
import {
  areEditStatesEqual,
  cloneEditState,
  cloneQuad,
  createDefaultEditState,
  createDefaultPrintSettings,
  createFullQuad,
  createHistory,
  pushHistory,
  redoHistory,
  undoHistory,
} from './utils/documentMath';
import {
  createSampleDocumentPage,
  downloadMultiPagePdf,
  downloadProcessedImage,
  importFilesToDocumentPages,
} from './utils/fileAndExport';

export default function App() {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const noticeTimerRef = useRef<number | null>(null);

  const [pages, setPages] = useState<DocumentPage[]>([]);
  const [activePageId, setActivePageId] = useState<string | null>(null);
  const [printSettings, setPrintSettings] = useState<PrintSettings>(() =>
    createDefaultPrintSettings()
  );

  // Live slider preview override (commits to history on release so Undo stays crisp)
  const [previewPatch, setPreviewPatch] = useState<Partial<EditState> | null>(null);

  // Active studio workspace ('document' | 'photo')
  const [activeWorkspace, setActiveWorkspace] = useState<ActiveWorkspace>('document');

  // UI modes
  const [splitCompare, setSplitCompare] = useState(false);
  const [isManualCropping, setIsManualCropping] = useState(false);
  const [draftCropQuad, setDraftCropQuad] = useState<CropQuad>(() => createFullQuad());
  const [isExtensionModalOpen, setIsExtensionModalOpen] = useState(false);
  const [printModalState, setPrintModalState] = useState<{
    isOpen: boolean;
    mode: 'document' | 'photo';
    items: PrintableImageSource[];
  }>({
    isOpen: false,
    mode: 'document',
    items: [],
  });
  const [isLoadingFile, setIsLoadingFile] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [activeNotice, setActiveNotice] = useState<string | null>(null);

  // Rendered canvas buffers for active document
  const [beforeCanvas, setBeforeCanvas] = useState<HTMLCanvasElement | null>(null);
  const [afterCanvas, setAfterCanvas] = useState<HTMLCanvasElement | null>(null);
  const [orientedCanvas, setOrientedCanvas] = useState<HTMLCanvasElement | null>(null);
  const [outputDimensions, setOutputDimensions] = useState<{
    width: number;
    height: number;
  } | null>(null);

  const showNotice = useCallback((msg: string) => {
    setActiveNotice(msg);
    if (noticeTimerRef.current) {
      window.clearTimeout(noticeTimerRef.current);
    }
    noticeTimerRef.current = window.setTimeout(() => {
      setActiveNotice(null);
    }, 2400);
  }, []);

  const activePage = useMemo(
    () => pages.find((p) => p.id === activePageId) ?? null,
    [pages, activePageId]
  );

  const effectiveEdit: EditState = useMemo(() => {
    if (!activePage) return createDefaultEditState();
    if (!previewPatch) return activePage.history.present;
    return {
      ...activePage.history.present,
      ...previewPatch,
    };
  }, [activePage, previewPatch]);

  // Commit a new edit state onto the active page's undo/redo history stack
  const commitEditChange = useCallback(
    (updater: (prev: EditState) => EditState) => {
      if (!activePageId) return;
      setPreviewPatch(null);
      setPages((prevPages) =>
        prevPages.map((page) => {
          if (page.id !== activePageId) return page;
          const current = page.history.present;
          const next = updater(cloneEditState(current));
          if (areEditStatesEqual(current, next)) return page;
          return {
            ...page,
            history: pushHistory(page.history, next),
          };
        })
      );
    },
    [activePageId]
  );

  const handleUndo = useCallback(() => {
    if (!activePageId) return;
    setPreviewPatch(null);
    setPages((prev) =>
      prev.map((page) =>
        page.id === activePageId ? { ...page, history: undoHistory(page.history) } : page
      )
    );
  }, [activePageId]);

  const handleRedo = useCallback(() => {
    if (!activePageId) return;
    setPreviewPatch(null);
    setPages((prev) =>
      prev.map((page) =>
        page.id === activePageId ? { ...page, history: redoHistory(page.history) } : page
      )
    );
  }, [activePageId]);

  // Render active document whenever active page or effectiveEdit changes
  useEffect(() => {
    if (!activePage) {
      setBeforeCanvas(null);
      setAfterCanvas(null);
      setOrientedCanvas(null);
      setOutputDimensions(null);
      return;
    }

    let cancelled = false;
    const pageId = activePage.id;

    const timer = window.setTimeout(async () => {
      try {
        const img = await loadImageElement(activePage.sourceDataUrl);
        if (cancelled) return;

        const oriented = renderOrientedCanvas(
          img,
          effectiveEdit.rotation,
          effectiveEdit.straighten,
          effectiveEdit.flipH,
          effectiveEdit.flipV,
          2200
        );
        const result = renderProcessedDocument(img, effectiveEdit, 'preview');
        if (cancelled) return;

        setOrientedCanvas(oriented);
        setBeforeCanvas(result.beforeCanvas);
        setAfterCanvas(result.afterCanvas);
        setOutputDimensions({
          width: result.outputWidth,
          height: result.outputHeight,
        });

        // Update page thumbnail smoothly when committed (not during active slider drag)
        if (!previewPatch) {
          const thumbUrl = createThumbnailFromCanvas(result.afterCanvas, 200);
          setPages((prev) =>
            prev.map((p) => (p.id === pageId ? { ...p, thumbnailDataUrl: thumbUrl } : p))
          );
        }
      } catch {
        // Keep previous canvas on transient error
      }
    }, previewPatch ? 45 : 10);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [activePage?.id, activePage?.sourceDataUrl, effectiveEdit, previewPatch]);

  // File import handler
  const handleFilesSelected = useCallback(
    async (files: FileList | File[]) => {
      if (!files || files.length === 0) return;
      setIsLoadingFile(true);
      try {
        const imported = await importFilesToDocumentPages(files);
        if (imported.length === 0) {
          showNotice('JPG, PNG, WebP বা PDF ফাইল নির্বাচন করুন।');
          return;
        }
        setPages((prev) => [...prev, ...imported]);
        setActivePageId(imported[0].id);
        setIsManualCropping(false);
        showNotice(
          imported.length > 1
            ? `${imported.length} টি পেজ যুক্ত হয়েছে`
            : 'ডকুমেন্ট লোড হয়েছে'
        );
      } catch {
        showNotice('ফাইল লোড করা যায়নি, আবার চেষ্টা করুন।');
      } finally {
        setIsLoadingFile(false);
      }
    },
    [showNotice]
  );

  // Global clipboard paste (Ctrl+V) + Undo/Redo keyboard shortcuts (scoped to Document Print)
  useEffect(() => {
    if (activeWorkspace !== 'document') return;

    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      const imageFiles: File[] = [];
      for (const item of Array.from(items)) {
        if (item.type.startsWith('image/')) {
          const f = item.getAsFile();
          if (f) imageFiles.push(f);
        }
      }
      if (imageFiles.length > 0) {
        e.preventDefault();
        handleFilesSelected(imageFiles);
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          handleRedo();
        } else {
          handleUndo();
        }
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
      }
    };

    window.addEventListener('paste', onPaste);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('paste', onPaste);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [activeWorkspace, handleFilesSelected, handleUndo, handleRedo]);

  const handleLoadSample = useCallback(
    async (variant: 'certificate' | 'id-card') => {
      setIsLoadingFile(true);
      try {
        const sample = await createSampleDocumentPage(variant);
        setPages((prev) => [...prev, sample]);
        setActivePageId(sample.id);
        setIsManualCropping(false);
        showNotice(
          variant === 'id-card'
            ? 'নমুনা Smart ID কার্ড লোড হয়েছে'
            : 'নমুনা ডকুমেন্ট লোড হয়েছে'
        );
      } finally {
        setIsLoadingFile(false);
      }
    },
    [showNotice]
  );

  // Auto Crop handler
  const handleAutoCrop = useCallback(async () => {
    if (!activePage) return;
    try {
      const img = await loadImageElement(activePage.sourceDataUrl);
      const detected = detectAutoCropForImage(img, activePage.history.present);
      commitEditChange((prev) => ({ ...prev, crop: detected }));
      setIsManualCropping(false);
      showNotice('Auto crop সম্পন্ন হয়েছে');
    } catch {
      showNotice('Auto crop করা যায়নি');
    }
  }, [activePage, commitEditChange, showNotice]);

  // Toggle Manual 4-corner perspective crop
  const handleToggleManualCrop = useCallback(() => {
    if (!activePage) return;
    if (isManualCropping) {
      commitEditChange((prev) => ({ ...prev, crop: cloneQuad(draftCropQuad) }));
      setIsManualCropping(false);
      showNotice('Manual crop প্রয়োগ হয়েছে');
    } else {
      setDraftCropQuad(cloneQuad(activePage.history.present.crop));
      setSplitCompare(false);
      setIsManualCropping(true);
    }
  }, [activePage, commitEditChange, draftCropQuad, isManualCropping, showNotice]);

  const handleAutoDetectInOverlay = useCallback(async () => {
    if (!activePage) return;
    const img = await loadImageElement(activePage.sourceDataUrl);
    const detected = detectAutoCropForImage(img, activePage.history.present);
    setDraftCropQuad(detected);
  }, [activePage]);

  const handleApplyManualCrop = useCallback(() => {
    commitEditChange((prev) => ({ ...prev, crop: cloneQuad(draftCropQuad) }));
    setIsManualCropping(false);
    showNotice('4-corner perspective crop প্রয়োগ হয়েছে');
  }, [commitEditChange, draftCropQuad, showNotice]);

  const handleCancelManualCrop = useCallback(() => {
    setIsManualCropping(false);
  }, []);

  const handleRotate90 = useCallback(() => {
    commitEditChange((prev) => ({
      ...prev,
      rotation: (((prev.rotation + 90) % 360) as 0 | 90 | 180 | 270),
    }));
  }, [commitEditChange]);

  const handleFlipH = useCallback(() => {
    commitEditChange((prev) => ({ ...prev, flipH: !prev.flipH }));
  }, [commitEditChange]);

  const handleFlipV = useCallback(() => {
    commitEditChange((prev) => ({ ...prev, flipV: !prev.flipV }));
  }, [commitEditChange]);

  const handleResetCrop = useCallback(() => {
    commitEditChange((prev) => ({ ...prev, crop: createFullQuad() }));
    setDraftCropQuad(createFullQuad());
    showNotice('Crop রিসেট হয়েছে');
  }, [commitEditChange, showNotice]);

  const handleMagicChange = useCallback(
    (magic: MagicPreset) => {
      commitEditChange((prev) => ({ ...prev, magic }));
    },
    [commitEditChange]
  );

  const handleModeChange = useCallback(
    (mode: ColorMode) => {
      commitEditChange((prev) => ({ ...prev, mode }));
    },
    [commitEditChange]
  );

  const handleUpscaleChange = useCallback(
    (upscale: UpscaleFactor) => {
      commitEditChange((prev) => ({ ...prev, upscale }));
      showNotice(
        upscale === 1 ? 'Standard 1x রেজোলিউশন' : `HD Upscale ${upscale}x চালু হয়েছে`
      );
    },
    [commitEditChange, showNotice]
  );

  const handleResetAdjustments = useCallback(() => {
    commitEditChange((prev) => ({
      ...prev,
      black: 0,
      color: 0,
      contrast: 0,
      whitePoint: 0,
      sharpness: 0,
      denoise: 0,
      straighten: 0,
    }));
    showNotice('Adjustments রিসেট হয়েছে');
  }, [commitEditChange, showNotice]);

  const handleApplyToAllPages = useCallback(() => {
    if (!activePage || pages.length < 2) return;
    const template = activePage.history.present;
    setPages((prev) =>
      prev.map((page) => {
        if (page.id === activePage.id) return page;
        const merged: EditState = {
          ...cloneEditState(page.history.present),
          magic: template.magic,
          mode: template.mode,
          black: template.black,
          color: template.color,
          contrast: template.contrast,
          whitePoint: template.whitePoint,
          sharpness: template.sharpness,
          denoise: template.denoise,
          upscale: template.upscale,
        };
        return {
          ...page,
          history: pushHistory(page.history, merged),
        };
      })
    );
    showNotice(`সব ${pages.length} টি পেজে একই সেটিংস প্রয়োগ হয়েছে`);
  }, [activePage, pages.length, showNotice]);

  // Page queue management
  const handleDuplicatePage = useCallback((id: string) => {
    setPages((prev) => {
      const idx = prev.findIndex((p) => p.id === id);
      if (idx === -1) return prev;
      const orig = prev[idx];
      const copy: DocumentPage = {
        ...orig,
        id: `doc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        name: `${orig.name} (Copy)`,
        history: createHistory(cloneEditState(orig.history.present)),
      };
      const next = [...prev];
      next.splice(idx + 1, 0, copy);
      return next;
    });
  }, []);

  const handleDeletePage = useCallback(
    (id: string) => {
      setPages((prev) => {
        const idx = prev.findIndex((p) => p.id === id);
        if (idx === -1) return prev;
        const next = prev.filter((p) => p.id !== id);
        if (id === activePageId) {
          const fallback = next[Math.min(idx, next.length - 1)] ?? null;
          setActivePageId(fallback ? fallback.id : null);
          setIsManualCropping(false);
        }
        return next;
      });
    },
    [activePageId]
  );

  const handleMovePage = useCallback((id: string, direction: -1 | 1) => {
    setPages((prev) => {
      const idx = prev.findIndex((p) => p.id === id);
      const target = idx + direction;
      if (idx === -1 || target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      const [item] = next.splice(idx, 1);
      next.splice(target, 0, item);
      return next;
    });
  }, []);

  // Export & Print actions
  const handleDownloadImage = useCallback(async () => {
    if (!activePage) return;
    setIsExporting(true);
    try {
      await downloadProcessedImage(activePage, printSettings);
      showNotice('প্রিন্ট-রেডি ইমেজ ডাউনলোড শুরু হয়েছে');
    } catch {
      showNotice('ইমেজ ডাউনলোড ব্যর্থ হয়েছে');
    } finally {
      setIsExporting(false);
    }
  }, [activePage, printSettings, showNotice]);

  const handleDownloadPdf = useCallback(async () => {
    if (pages.length === 0) return;
    setIsExporting(true);
    try {
      await downloadMultiPagePdf(pages, printSettings);
      showNotice(
        pages.length > 1
          ? `${pages.length} পেজের PDF ডাউনলোড হয়েছে`
          : 'PDF ডাউনলোড হয়েছে'
      );
    } catch {
      showNotice('PDF তৈরি করা যায়নি');
    } finally {
      setIsExporting(false);
    }
  }, [pages, printSettings, showNotice]);

  const handlePrint = useCallback(async () => {
    if (pages.length === 0) return;
    setIsExporting(true);
    try {
      const printableItems: PrintableImageSource[] = [];
      for (const page of pages) {
        const img = await loadImageElement(page.sourceDataUrl);
        const { afterCanvas: exportCanvas, outputWidth, outputHeight } =
          renderProcessedDocument(img, page.history.present, 'export');
        printableItems.push({
          id: page.id,
          name: page.name,
          dataUrl: exportCanvas.toDataURL('image/png'),
          widthPx: outputWidth,
          heightPx: outputHeight,
          physicalWidthMm: null,
          physicalHeightMm: null,
        });
      }
      setPrintModalState({
        isOpen: true,
        mode: 'document',
        items: printableItems,
      });
    } catch {
      showNotice('প্রিন্ট প্রিভিউ ওপেন করা যায়নি');
    } finally {
      setIsExporting(false);
    }
  }, [pages, showNotice]);

  const handleOpenPhotoPrintModal = useCallback((items: PrintableImageSource[]) => {
    if (items.length === 0) return;
    setPrintModalState({
      isOpen: true,
      mode: 'photo',
      items,
    });
  }, []);

  const triggerFilePicker = () => {
    fileInputRef.current?.click();
  };

  const hasDocument = activePage !== null;
  const canUndo = Boolean(activePage && activePage.history.past.length > 0);
  const canRedo = Boolean(activePage && activePage.history.future.length > 0);

  return (
    <div
      className="h-screen w-screen bg-[#090d16] text-slate-100 p-2.5 sm:p-3 flex flex-col gap-2.5 overflow-hidden"
      data-has-document={hasDocument ? 'true' : 'false'}
      data-active-workspace={activeWorkspace}
    >
      {/* Hidden native multi-file input for Document Print */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="image/*,application/pdf,.pdf"
        className="hidden"
        onChange={(e) => {
          if (e.target.files) {
            handleFilesSelected(e.target.files);
          }
          e.target.value = '';
        }}
      />

      {/* Top Graphite & Cyan-Cobalt Studio Header */}
      <HeaderBar
        activeWorkspace={activeWorkspace}
        onWorkspaceChange={setActiveWorkspace}
        hasDocument={hasDocument}
        canUndo={canUndo}
        canRedo={canRedo}
        splitCompare={splitCompare}
        isExporting={isExporting}
        pageCount={pages.length}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onRotate90={handleRotate90}
        onToggleSplitCompare={() => {
          setIsManualCropping(false);
          setSplitCompare((v) => !v);
        }}
        onPrint={handlePrint}
        onDownloadPdf={handleDownloadPdf}
        onDownloadImage={handleDownloadImage}
        onOpenExtensionModal={() => setIsExtensionModalOpen(true)}
      />

      {/* Workspace 1: Document Print Studio (preserved when hidden) */}
      <div
        className={
          activeWorkspace === 'document'
            ? 'flex-1 min-h-0 flex flex-col lg:flex-row gap-2.5 overflow-y-auto lg:overflow-hidden'
            : 'hidden'
        }
      >
        <div className="flex-1 min-h-[420px] lg:min-h-0 flex gap-2.5 overflow-hidden">
          <PageSidebar
            pages={pages}
            activePageId={activePageId}
            onAddFilesClick={triggerFilePicker}
            onSelectPage={(id) => {
              setActivePageId(id);
              setIsManualCropping(false);
              setPreviewPatch(null);
            }}
            onDuplicatePage={handleDuplicatePage}
            onDeletePage={handleDeletePage}
            onMovePage={handleMovePage}
          />

          <DocumentWorkspace
            hasDocument={hasDocument}
            isLoadingFile={isLoadingFile}
            beforeCanvas={beforeCanvas}
            afterCanvas={afterCanvas}
            orientedCanvas={orientedCanvas}
            sourceDimensions={
              activePage
                ? { width: activePage.sourceWidth, height: activePage.sourceHeight }
                : null
            }
            outputDimensions={outputDimensions}
            printSettings={printSettings}
            onPrintSettingsChange={(patch) =>
              setPrintSettings((prev) => ({ ...prev, ...patch }))
            }
            splitCompare={splitCompare}
            isManualCropping={isManualCropping}
            draftCropQuad={draftCropQuad}
            onDraftCropChange={setDraftCropQuad}
            onAutoDetectCropInOverlay={handleAutoDetectInOverlay}
            onApplyManualCrop={handleApplyManualCrop}
            onCancelManualCrop={handleCancelManualCrop}
            onPickFilesClick={triggerFilePicker}
            onDropFiles={handleFilesSelected}
            onLoadSample={handleLoadSample}
            activeNotice={activeNotice}
          />
        </div>

        <InspectorPanel
          hasDocument={hasDocument}
          pageCount={pages.length}
          edit={effectiveEdit}
          printSettings={printSettings}
          isManualCropping={isManualCropping}
          outputDimensions={outputDimensions}
          onAutoCrop={handleAutoCrop}
          onToggleManualCrop={handleToggleManualCrop}
          onResetCrop={handleResetCrop}
          onFlipH={handleFlipH}
          onFlipV={handleFlipV}
          onMagicChange={handleMagicChange}
          onModeChange={handleModeChange}
          onSliderPreview={(patch) =>
            setPreviewPatch((prev) => ({ ...(prev ?? {}), ...patch }))
          }
          onSliderCommit={(patch) =>
            commitEditChange((prev) => ({ ...prev, ...patch }))
          }
          onUpscaleChange={handleUpscaleChange}
          onResetAdjustments={handleResetAdjustments}
          onApplyToAllPages={handleApplyToAllPages}
          onPrintSettingsChange={(patch) =>
            setPrintSettings((prev) => ({ ...prev, ...patch }))
          }
        />
      </div>

      {/* Workspace 2: Photo Studio (preserved when hidden) */}
      <div
        className={
          activeWorkspace === 'photo'
            ? 'flex-1 min-h-0 flex flex-col overflow-hidden'
            : 'hidden'
        }
      >
        <PhotoStudioView onOpenPrintModal={handleOpenPhotoPrintModal} />
      </div>

      {/* Interactive Print Setup & Printer Selection Modal */}
      <PrintPreviewModal
        isOpen={printModalState.isOpen}
        mode={printModalState.mode}
        items={printModalState.items}
        onClose={() => setPrintModalState((prev) => ({ ...prev, isOpen: false }))}
      />

      {/* Chrome / Edge Extension Builder Modal */}
      <ExtensionModal
        isOpen={isExtensionModalOpen}
        onClose={() => setIsExtensionModalOpen(false)}
      />
    </div>
  );
}
