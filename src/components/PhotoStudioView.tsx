import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  Check,
  Crop,
  Download,
  Eraser,
  FileText,
  Focus,
  Grid2X2,
  Maximize2,
  Minus,
  MoveHorizontal,
  Paintbrush,
  Palette,
  Plus,
  Printer,
  Redo2,
  RotateCcw,
  RotateCw,
  Scissors,
  SlidersHorizontal,
  Smile,
  Sparkles,
  Trash2,
  Undo2,
  Upload,
  User,
  Users,
  X,
  Zap,
} from 'lucide-react';
import type { UpscaleFactor } from '../types/document';
import type {
  NormalizedRect,
  PhotoBrushTool,
  PhotoEditState,
  PhotoItem,
  PhotoRetouchTarget,
  PhotoSizePresetId,
} from '../types/photo';
import { clamp, pushHistory, redoHistory, undoHistory } from '../utils/documentMath';
import {
  clonePhotoEditState,
  computePhotoSheetGrid,
  createPresetCropRect,
  getPhotoPreset,
  PHOTO_BG_SWATCHES,
  PHOTO_SIZE_PRESETS,
} from '../utils/photoMath';
import {
  buildCropRotationKey,
  buildJointPhotoItem,
  createPhotoItemFromUrl,
  detectFaceCropForImage,
  downloadA4PhotoSheet,
  downloadPhotoTrayZip,
  downloadSingleLosslessPhoto,
  importImageFilesToPhotos,
  renderPhotoStudioCanvas,
  runNeuralBackgroundRemoval,
  SAMPLE_PORTRAIT_FEMALE_URL,
  SAMPLE_PORTRAIT_MALE_URL,
} from '../utils/photoProcessor';
import { loadImageElement } from '../utils/canvasProcessor';
import type { PrintableImageSource } from './PrintPreviewModal';

interface PhotoStudioViewProps {
  onOpenPrintModal: (items: PrintableImageSource[]) => void;
}

type LeftSubTab = 'object' | 'filters';
type StageViewMode = 'single' | 'a4-sheet';
type CropDragHandle = 'move' | 'tl' | 'tr' | 'br' | 'bl' | 't' | 'b' | 'l' | 'r';

export function PhotoStudioView({ onOpenPrintModal }: PhotoStudioViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const displayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const beforeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const cropSourceCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const cropStageBoxRef = useRef<HTMLDivElement | null>(null);
  const brushCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const [photos, setPhotos] = useState<PhotoItem[]>([]);
  const [activePhotoId, setActivePhotoId] = useState<string | null>(null);
  const [leftTab, setLeftTab] = useState<LeftSubTab>('object');
  const [stageView, setStageView] = useState<StageViewMode>('single');

  // A4 Sheet Dashboard Mode controls
  const [a4Copies, setA4Copies] = useState<number>(8);
  const [a4GapMm, setA4GapMm] = useState<number>(3);
  const [a4MarginMm, setA4MarginMm] = useState<number>(6);
  const [a4CutGuides, setA4CutGuides] = useState<boolean>(true);
  const [a4PreviewUrl, setA4PreviewUrl] = useState<string | null>(null);

  // Interactive modes
  const [isCropping, setIsCropping] = useState(false);
  const [draftCrop, setDraftCrop] = useState<NormalizedRect>({ x: 0.1, y: 0.08, w: 0.8, h: 0.84 });
  const [draftPreset, setDraftPreset] = useState<PhotoSizePresetId>('40x50mm');
  const [draftRotation, setDraftRotation] = useState<number>(0);
  const [cropZoom, setCropZoom] = useState<number>(1);
  const [cropPan, setCropPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [showCropGuides, setShowCropGuides] = useState<boolean>(true);

  const [brushTool, setBrushTool] = useState<PhotoBrushTool>('none');
  const [brushSize, setBrushSize] = useState<number>(28);
  const [compareMode, setCompareMode] = useState(false);
  const [comparePercent, setComparePercent] = useState(50);
  const [draggingCompare, setDraggingCompare] = useState(false);

  const [isLoading, setIsLoading] = useState(false);
  const [neuralProgress, setNeuralProgress] = useState<{
    active: boolean;
    percent: number;
    label: string;
  }>({ active: false, percent: 0, label: '' });
  const [notice, setNotice] = useState<string | null>(null);
  const [customBgHex, setCustomBgHex] = useState('#1d4ed8');
  const [exportDims, setExportDims] = useState<{ width: number; height: number } | null>(null);
  const [fullRotatedDims, setFullRotatedDims] = useState<{ width: number; height: number }>({
    width: 800,
    height: 1000,
  });

  // Joint Photo Modal
  const [isJointModalOpen, setIsJointModalOpen] = useState(false);
  const [jointLeftId, setJointLeftId] = useState<string>('');
  const [jointRightId, setJointRightId] = useState<string>('');

  // Pointer drag tracking for 8-handle Crop + Pan
  const cropDragRef = useRef<{
    handle: CropDragHandle;
    startX: number;
    startY: number;
    startRect: NormalizedRect;
    stageW: number;
    stageH: number;
  } | null>(null);

  const isPaintingRef = useRef(false);
  const noticeTimerRef = useRef<number | null>(null);

  const showNotice = useCallback((msg: string) => {
    setNotice(msg);
    if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = window.setTimeout(() => setNotice(null), 2800);
  }, []);

  const activePhoto = useMemo(
    () => photos.find((p) => p.id === activePhotoId) ?? null,
    [photos, activePhotoId]
  );

  const currentEdit: PhotoEditState | null = activePhoto ? activePhoto.history.present : null;

  const commitPhotoEdit = useCallback(
    (updater: (prev: PhotoEditState) => PhotoEditState) => {
      if (!activePhotoId) return;
      setPhotos((prev) =>
        prev.map((p) => {
          if (p.id !== activePhotoId) return p;
          const next = updater(clonePhotoEditState(p.history.present));
          return { ...p, history: pushHistory(p.history, next) };
        })
      );
    },
    [activePhotoId]
  );

  const handleUndo = useCallback(() => {
    if (!activePhotoId) return;
    setPhotos((prev) =>
      prev.map((p) => (p.id === activePhotoId ? { ...p, history: undoHistory(p.history) } : p))
    );
  }, [activePhotoId]);

  const handleRedo = useCallback(() => {
    if (!activePhotoId) return;
    setPhotos((prev) =>
      prev.map((p) => (p.id === activePhotoId ? { ...p, history: redoHistory(p.history) } : p))
    );
  }, [activePhotoId]);

  // Render active photo canvas + A4 live preview URL whenever active photo or edit state updates
  useEffect(() => {
    if (!activePhoto || !currentEdit) {
      setExportDims(null);
      setA4PreviewUrl(null);
      return;
    }

    let cancelled = false;
    const renderEdit: PhotoEditState = isCropping
      ? { ...currentEdit, rotation: draftRotation }
      : currentEdit;

    const timer = window.setTimeout(async () => {
      try {
        const res = await renderPhotoStudioCanvas(activePhoto, renderEdit, 'preview');
        if (cancelled) return;

        setExportDims({ width: res.exportWidth, height: res.exportHeight });
        setFullRotatedDims({
          width: res.fullRotatedCanvas.width,
          height: res.fullRotatedCanvas.height,
        });

        if (isCropping) {
          const cropCanvas = cropSourceCanvasRef.current;
          if (cropCanvas) {
            cropCanvas.width = res.fullRotatedCanvas.width;
            cropCanvas.height = res.fullRotatedCanvas.height;
            const ctx = cropCanvas.getContext('2d');
            if (ctx) {
              ctx.clearRect(0, 0, cropCanvas.width, cropCanvas.height);
              ctx.drawImage(res.fullRotatedCanvas, 0, 0);
            }
          }
        } else {
          const dest = displayCanvasRef.current;
          if (dest) {
            dest.width = res.afterCanvas.width;
            dest.height = res.afterCanvas.height;
            const ctx = dest.getContext('2d');
            if (ctx) {
              ctx.clearRect(0, 0, dest.width, dest.height);
              ctx.drawImage(res.afterCanvas, 0, 0);
            }
          }
          const bDest = beforeCanvasRef.current;
          if (bDest) {
            bDest.width = res.beforeCanvas.width;
            bDest.height = res.beforeCanvas.height;
            const ctx = bDest.getContext('2d');
            if (ctx) {
              ctx.clearRect(0, 0, bDest.width, bDest.height);
              ctx.drawImage(res.beforeCanvas, 0, 0);
            }
          }
          if (stageView === 'a4-sheet') {
            setA4PreviewUrl(res.afterCanvas.toDataURL('image/png'));
          }
        }
      } catch {
        // Ignore transient decode failure
      }
    }, 20);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [activePhoto, currentEdit, isCropping, draftRotation, stageView]);

  // Compute A4 Sheet live layout when in A4 Print Sheet mode
  const a4SheetLayout = useMemo(() => {
    if (!currentEdit) return null;
    const preset = getPhotoPreset(currentEdit.sizePreset);
    const wMm = preset.widthMm ?? 40;
    const hMm = preset.heightMm ?? 50;
    return computePhotoSheetGrid('a4', wMm, hMm, a4Copies, a4GapMm, a4MarginMm, 'portrait');
  }, [currentEdit, a4Copies, a4GapMm, a4MarginMm]);

  // Sync manual brush canvas overlay when brush tool activates
  useEffect(() => {
    const bCanvas = brushCanvasRef.current;
    if (!bCanvas || !activePhoto || brushTool === 'none') return;
    bCanvas.width = 600;
    bCanvas.height = Math.max(
      200,
      Math.round((600 * (exportDims?.height ?? 500)) / Math.max(1, exportDims?.width ?? 400))
    );
    const ctx = bCanvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, bCanvas.width, bCanvas.height);
    if (activePhoto.manualMaskDataUrl) {
      const img = new Image();
      img.onload = () => {
        ctx.drawImage(img, 0, 0, bCanvas.width, bCanvas.height);
      };
      img.src = activePhoto.manualMaskDataUrl;
    }
  }, [brushTool, activePhoto?.id, exportDims?.width, exportDims?.height]);

  // Upload images into Image Tray (auto-opens face-centered Crop on first upload!)
  const handleFilesAdded = useCallback(
    async (files: FileList | File[]) => {
      if (!files || files.length === 0) return;
      setIsLoading(true);
      try {
        const created = await importImageFilesToPhotos(files);
        if (created.length === 0) {
          showNotice('JPG, PNG বা WebP ছবি সিলেক্ট করুন');
          return;
        }
        setPhotos((prev) => [...prev, ...created]);
        const first = created[0];
        setActivePhotoId(first.id);
        setDraftCrop({ ...first.history.present.crop });
        setDraftPreset(first.history.present.sizePreset);
        setDraftRotation(0);
        setCropZoom(1);
        setCropPan({ x: 0, y: 0 });
        setStageView('single');
        setIsCropping(true);
        showNotice(
          `${first.sourceWidth}×${first.sourceHeight}px ফুল রেজোলিউশন লোড হয়েছে (অটো ফেস ক্রপ রেডি)`
        );
      } finally {
        setIsLoading(false);
      }
    },
    [showNotice]
  );

  // Load studio sample portraits (1 or 2 photos for instant testing & Joint Photo)
  const handleLoadSamplePortraits = useCallback(
    async (count: 1 | 2) => {
      setIsLoading(true);
      try {
        const list: PhotoItem[] = [];
        list.push(await createPhotoItemFromUrl(SAMPLE_PORTRAIT_FEMALE_URL, 'Portrait_Studio_01.jpg'));
        if (count === 2) {
          list.push(await createPhotoItemFromUrl(SAMPLE_PORTRAIT_MALE_URL, 'Portrait_Studio_02.jpg'));
        }
        setPhotos((prev) => [...prev, ...list]);
        const first = list[0];
        setActivePhotoId(first.id);
        setDraftCrop({ ...first.history.present.crop });
        setDraftPreset(first.history.present.sizePreset);
        setDraftRotation(0);
        setCropZoom(1);
        setCropPan({ x: 0, y: 0 });
        setStageView('single');
        setIsCropping(true);
        showNotice(
          count === 2
            ? '২টি নমুনা পোর্ট্রেট লোড হয়েছে (Joint Photo ও A4 Sheet রেডি)'
            : 'নমুনা পোর্ট্রেট লোড হয়েছে — অটো ফেস ক্রপ রেডি'
        );
      } finally {
        setIsLoading(false);
      }
    },
    [showNotice]
  );

  // Enter / exit Crop Mode
  const openCropMode = () => {
    if (!activePhoto || !currentEdit) return;
    setBrushTool('none');
    setCompareMode(false);
    setStageView('single');
    setDraftCrop({ ...currentEdit.crop });
    setDraftPreset(currentEdit.sizePreset);
    setDraftRotation(currentEdit.rotation);
    setCropZoom(1);
    setCropPan({ x: 0, y: 0 });
    setIsCropping(true);
  };

  const applyCropMode = () => {
    commitPhotoEdit((prev) => ({
      ...prev,
      crop: { ...draftCrop },
      sizePreset: draftPreset,
      rotation: draftRotation,
    }));
    setIsCropping(false);
    showNotice(`ফুল রেজোলিউশন ক্রপ প্রয়োগ হয়েছে (${getPhotoPreset(draftPreset).label})`);
  };

  const cancelCropMode = () => {
    setIsCropping(false);
  };

  const handleAutoCenterFace = async () => {
    if (!activePhoto) return;
    try {
      const img = await loadImageElement(activePhoto.sourceDataUrl);
      const faceRect = detectFaceCropForImage(img, draftPreset);
      setDraftCrop(faceRect);
      setCropZoom(1);
      setCropPan({ x: 0, y: 0 });
      showNotice('অটো ফেস সেন্টার করা হয়েছে');
    } catch {
      setDraftCrop(createPresetCropRect(draftPreset, fullRotatedDims.width, fullRotatedDims.height));
    }
  };

  const handleDraftPresetChange = async (presetId: PhotoSizePresetId) => {
    setDraftPreset(presetId);
    if (activePhoto && presetId !== 'free') {
      try {
        const img = await loadImageElement(activePhoto.sourceDataUrl);
        setDraftCrop(detectFaceCropForImage(img, presetId));
        return;
      } catch {
        // fallback below
      }
    }
    setDraftCrop(createPresetCropRect(presetId, fullRotatedDims.width, fullRotatedDims.height));
  };

  // Toggle Power Mode (Free In-Browser Neural AI + Pro Studio DSP)
  const handleTogglePowerMode = () => {
    if (!currentEdit) return;
    const nextPower = !currentEdit.powerMode;
    commitPhotoEdit((prev) => ({ ...prev, powerMode: nextPower }));
    showNotice(
      nextPower
        ? 'Neural AI Power Mode ON — ফ্রি ব্রাউজার AI কাটআউট ও প্রো এনহ্যান্স চালু'
        : 'Fast Offline Mode — ইনস্ট্যান্ট অফলাইন ইঞ্জিন চালু'
    );
  };

  // Run 100% Offline Self-Hosted Neural Portrait AI BG Removal (with automatic fallback)
  const triggerNeuralBgRemoval = useCallback(
    async (overrideBgColor?: string | null) => {
      if (!activePhoto || !currentEdit) return;
      const targetColor =
        overrideBgColor !== undefined ? overrideBgColor : (currentEdit.bgColor ?? '#0284c7');
      const editForCutout = {
        ...currentEdit,
        bgRemoved: true,
        bgColor: targetColor,
        powerMode: true,
      };
      const cropKey = buildCropRotationKey(editForCutout);

      // If cached neural mask already matches current crop+rotation, apply instantly (0ms)!
      if (activePhoto.neuralMaskDataUrl && activePhoto.neuralMaskKey === cropKey) {
        commitPhotoEdit((prev) => ({
          ...prev,
          bgRemoved: true,
          bgColor: targetColor,
        }));
        return;
      }

      setNeuralProgress({ active: true, percent: 12, label: 'অফলাইন Neural AI চালু হচ্ছে...' });
      try {
        const { maskDataUrl, maskKey } = await runNeuralBackgroundRemoval(
          activePhoto,
          editForCutout,
          (percent, label) => {
            setNeuralProgress({ active: true, percent, label });
          }
        );

        setPhotos((prev) =>
          prev.map((p) => {
            if (p.id !== activePhoto.id) return p;
            const nextEdit: PhotoEditState = {
              ...clonePhotoEditState(p.history.present),
              bgRemoved: true,
              bgColor: targetColor,
            };
            return {
              ...p,
              neuralMaskDataUrl: maskDataUrl,
              neuralMaskKey: maskKey,
              history: pushHistory(p.history, nextEdit),
            };
          })
        );
        showNotice('অফলাইন Neural AI দিয়ে নিখুঁত ব্যাকগ্রাউন্ড রিমুভ সম্পন্ন হয়েছে!');
      } catch {
        commitPhotoEdit((prev) => ({
          ...prev,
          bgRemoved: true,
          bgColor: targetColor,
        }));
        showNotice('অফলাইন ল্যাব ম্যাট দিয়ে ব্যাকগ্রাউন্ড রিমুভ হয়েছে (ব্রাশ দিয়ে ফাইন-টিউন করুন)');
      } finally {
        setNeuralProgress({ active: false, percent: 0, label: '' });
      }
    },
    [activePhoto, currentEdit, commitPhotoEdit, showNotice]
  );

  // Main Remove BG click handler — runs fast 100% offline Neural Portrait AI automatically!
  const handleToggleRemoveBg = async () => {
    if (!currentEdit) return;
    setIsCropping(false);

    if (currentEdit.bgRemoved) {
      commitPhotoEdit((prev) => ({ ...prev, bgRemoved: false }));
      showNotice('মূল ব্যাকগ্রাউন্ড ফিরিয়ে আনা হয়েছে');
      return;
    }

    await triggerNeuralBgRemoval();
  };

  // Crop box 8-handle & move pointer handlers
  const startCropDrag = (handle: CropDragHandle, e: React.PointerEvent) => {
    e.stopPropagation();
    const box = cropStageBoxRef.current?.getBoundingClientRect();
    if (!box || box.width <= 0 || box.height <= 0) return;
    cropDragRef.current = {
      handle,
      startX: e.clientX,
      startY: e.clientY,
      startRect: { ...draftCrop },
      stageW: box.width,
      stageH: box.height,
    };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const moveCropDrag = (e: React.PointerEvent) => {
    const drag = cropDragRef.current;
    if (!drag) return;
    const dx = (e.clientX - drag.startX) / drag.stageW;
    const dy = (e.clientY - drag.startY) / drag.stageH;
    const r = drag.startRect;
    const preset = getPhotoPreset(draftPreset);
    const imgRatio = fullRotatedDims.width / Math.max(1, fullRotatedDims.height);
    const lockRatio = preset.aspectRatio ? preset.aspectRatio / imgRatio : null;
    const minSize = 0.12;

    if (drag.handle === 'move') {
      setDraftCrop({
        x: clamp(r.x + dx, 0, 1 - r.w),
        y: clamp(r.y + dy, 0, 1 - r.h),
        w: r.w,
        h: r.h,
      });
      return;
    }

    let x = r.x;
    let y = r.y;
    let w = r.w;
    let h = r.h;

    if (drag.handle.includes('l')) {
      const nextX = clamp(r.x + dx, 0, r.x + r.w - minSize);
      w = r.x + r.w - nextX;
      x = nextX;
    }
    if (drag.handle.includes('r')) {
      w = clamp(r.w + dx, minSize, 1 - r.x);
    }
    if (drag.handle.includes('t')) {
      const nextY = clamp(r.y + dy, 0, r.y + r.h - minSize);
      h = r.y + r.h - nextY;
      y = nextY;
    }
    if (drag.handle.includes('b')) {
      h = clamp(r.h + dy, minSize, 1 - r.y);
    }

    if (lockRatio) {
      if (drag.handle === 't' || drag.handle === 'b') {
        w = h * lockRatio;
        x = clamp(r.x + (r.w - w) / 2, 0, Math.max(0, 1 - w));
        if (w > 1) {
          w = 1;
          h = w / lockRatio;
        }
      } else {
        h = w / lockRatio;
        if (drag.handle.includes('t')) {
          y = r.y + r.h - h;
        }
        if (y < 0) {
          y = 0;
          h = r.y + r.h;
          w = h * lockRatio;
        }
        if (y + h > 1) {
          h = 1 - y;
          w = h * lockRatio;
        }
      }
      x = clamp(x, 0, Math.max(0, 1 - w));
      y = clamp(y, 0, Math.max(0, 1 - h));
    }

    setDraftCrop({ x, y, w: clamp(w, minSize, 1), h: clamp(h, minSize, 1) });
  };

  const endCropDrag = () => {
    cropDragRef.current = null;
  };

  // Manual Erase BG / Restore FG Brush stroke handlers
  const paintBrushAt = (e: React.PointerEvent) => {
    const canvas = brushCanvasRef.current;
    if (!canvas || brushTool === 'none') return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const x = ((e.clientX - rect.left) / rect.width) * canvas.width;
    const y = ((e.clientY - rect.top) / rect.height) * canvas.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const r = (brushSize / 2) * (canvas.width / rect.width);
    const grad = ctx.createRadialGradient(x, y, r * 0.25, x, y, r);
    const col = brushTool === 'erase' ? '0,0,0' : '255,255,255';
    grad.addColorStop(0, `rgba(${col}, 0.95)`);
    grad.addColorStop(1, `rgba(${col}, 0)`);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  };

  const commitBrushMask = () => {
    const canvas = brushCanvasRef.current;
    if (!canvas || !activePhotoId) return;
    const maskUrl = canvas.toDataURL('image/png');
    setPhotos((prev) =>
      prev.map((p) => (p.id === activePhotoId ? { ...p, manualMaskDataUrl: maskUrl } : p))
    );
  };

  // Joint Photo Composer
  const openJointPhotoModal = () => {
    if (photos.length < 2) {
      showNotice('Joint Photo তৈরি করতে ট্রে-তে কমপক্ষে ২টি ছবি আপলোড করুন');
      return;
    }
    setJointLeftId(photos[0].id);
    setJointRightId(photos[1].id);
    setIsJointModalOpen(true);
  };

  const handleGenerateJointPhoto = async () => {
    const left = photos.find((p) => p.id === jointLeftId);
    const right = photos.find((p) => p.id === jointRightId);
    if (!left || !right) return;
    setIsLoading(true);
    try {
      const bg = currentEdit?.bgColor ?? '#0284c7';
      const joint = await buildJointPhotoItem(left, right, bg, Boolean(currentEdit?.borderEnabled));
      setPhotos((prev) => [...prev, joint]);
      setActivePhotoId(joint.id);
      setIsJointModalOpen(false);
      setIsCropping(false);
      setStageView('single');
      showNotice('50×40mm লসলেস Joint Photo তৈরি হয়েছে!');
    } finally {
      setIsLoading(false);
    }
  };

  // Export & Print actions
  const handleDownloadLossless = async () => {
    if (!activePhoto) return;
    setIsLoading(true);
    try {
      if (stageView === 'a4-sheet') {
        await downloadA4PhotoSheet(activePhoto, a4Copies, a4GapMm, a4MarginMm, a4CutGuides, 'png');
        showNotice(`A4 300 DPI শিট (${a4Copies} কপি) লসলেস PNG ডাউনলোড হয়েছে`);
      } else {
        await downloadSingleLosslessPhoto(activePhoto, 'png');
        showNotice('১০০% লসলেস ফুল রেজোলিউশন PNG ডাউনলোড হয়েছে');
      }
    } finally {
      setIsLoading(false);
    }
  };

  const handleDownloadA4Pdf = async () => {
    if (!activePhoto) return;
    setIsLoading(true);
    try {
      await downloadA4PhotoSheet(activePhoto, a4Copies, a4GapMm, a4MarginMm, a4CutGuides, 'pdf');
      showNotice(`A4 300 DPI প্রিন্ট-রেডি PDF (${a4Copies} কপি) ডাউনলোড হয়েছে`);
    } finally {
      setIsLoading(false);
    }
  };

  const handleDownloadZip = async () => {
    if (photos.length === 0) return;
    setIsLoading(true);
    try {
      await downloadPhotoTrayZip(photos);
      showNotice(`${photos.length} টি লসলেস ছবি ZIP আকারে ডাউনলোড হয়েছে`);
    } finally {
      setIsLoading(false);
    }
  };

  const handleOpenPrint = async () => {
    if (!activePhoto || !currentEdit) return;
    setIsLoading(true);
    try {
      const rendered = await renderPhotoStudioCanvas(activePhoto, currentEdit, 'export');
      const preset = getPhotoPreset(currentEdit.sizePreset);
      const item: PrintableImageSource = {
        id: activePhoto.id,
        name: activePhoto.name,
        dataUrl: rendered.afterCanvas.toDataURL('image/png'),
        widthPx: rendered.exportWidth,
        heightPx: rendered.exportHeight,
        physicalWidthMm: preset.widthMm ?? 40,
        physicalHeightMm: preset.heightMm ?? 50,
      };
      onOpenPrintModal([item]);
    } finally {
      setIsLoading(false);
    }
  };

  const canUndo = Boolean(activePhoto && activePhoto.history.past.length > 0);
  const canRedo = Boolean(activePhoto && activePhoto.history.future.length > 0);
  const hasNeuralMask = Boolean(
    activePhoto &&
      currentEdit &&
      activePhoto.neuralMaskDataUrl &&
      activePhoto.neuralMaskKey === buildCropRotationKey(currentEdit)
  );

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-2.5 overflow-hidden">
      {/* Hidden multi-image upload input */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          if (e.target.files) handleFilesAdded(e.target.files);
          e.target.value = '';
        }}
      />

      {/* Photo Studio Top Sub-Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 rounded-xl bg-[#101829] border border-slate-800/90 shrink-0">
        {/* Left: Photo Studio Title + Free Neural AI Power Mode Toggle + Stage Mode Switcher */}
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-2">
            <span className="text-sm font-extrabold text-cyan-400 tracking-tight whitespace-nowrap">
              Photo Studio
            </span>
            <button
              type="button"
              disabled={!activePhoto || neuralProgress.active}
              onClick={handleTogglePowerMode}
              aria-pressed={Boolean(currentEdit?.powerMode)}
              title="Toggle Free In-Browser Neural AI & Pro Studio Engine (Zero API Key)"
              className={`h-7 px-2.5 rounded-lg border text-[11px] font-bold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 disabled:opacity-40 ${
                currentEdit?.powerMode
                  ? 'bg-amber-400/15 border-amber-400/70 text-amber-300 shadow-[0_0_12px_rgba(245,158,11,0.2)]'
                  : 'bg-[#162036] border-slate-700/80 text-slate-300 hover:border-slate-500'
              }`}
            >
              <Zap className="w-3 h-3" />
              <span>{currentEdit?.powerMode ? 'POWER MODE ON (AI)' : 'POWER MODE OFF'}</span>
            </button>
          </div>

          {/* Single Photo vs Live A4 Print Sheet Dashboard Switcher */}
          {activePhoto && (
            <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[#090f1d] border border-slate-800">
              <button
                type="button"
                aria-pressed={stageView === 'single'}
                onClick={() => setStageView('single')}
                className={`h-7 px-2.5 rounded-md text-[11px] font-bold transition-colors whitespace-nowrap ${
                  stageView === 'single'
                    ? 'bg-cyan-500 text-slate-950'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                Single Photo
              </button>
              <button
                type="button"
                aria-pressed={stageView === 'a4-sheet'}
                onClick={() => {
                  setIsCropping(false);
                  setBrushTool('none');
                  setCompareMode(false);
                  setStageView('a4-sheet');
                }}
                className={`h-7 px-2.5 rounded-md text-[11px] font-bold flex items-center gap-1 transition-colors whitespace-nowrap ${
                  stageView === 'a4-sheet'
                    ? 'bg-cyan-500 text-slate-950'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <Grid2X2 className="w-3 h-3" />
                <span>A4 Size Page</span>
              </button>
            </div>
          )}
        </div>

        {/* Center: Undo/Redo, Erase/Restore BG Brushes, Before/After Compare */}
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 p-1 rounded-lg bg-[#0a101f] border border-slate-800">
            <button
              type="button"
              onClick={handleUndo}
              disabled={!canUndo}
              aria-label="Undo photo edit"
              title="Undo"
              className="w-8 h-7 rounded-md text-slate-300 hover:bg-slate-800 disabled:opacity-35 flex items-center justify-center transition-colors"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={handleRedo}
              disabled={!canRedo}
              aria-label="Redo photo edit"
              title="Redo"
              className="w-8 h-7 rounded-md text-slate-300 hover:bg-slate-800 disabled:opacity-35 flex items-center justify-center transition-colors"
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex items-center gap-1 p-1 rounded-lg bg-[#0a101f] border border-slate-800">
            <button
              type="button"
              disabled={!activePhoto || isCropping || stageView === 'a4-sheet'}
              aria-pressed={brushTool === 'erase'}
              onClick={() => {
                setCompareMode(false);
                if (currentEdit && !currentEdit.bgRemoved) {
                  commitPhotoEdit((prev) => ({
                    ...prev,
                    bgRemoved: true,
                    bgColor: prev.bgColor ?? '#0284c7',
                  }));
                }
                setBrushTool((t) => (t === 'erase' ? 'none' : 'erase'));
              }}
              title="Erase Background Brush"
              aria-label="Erase background brush"
              className={`w-8 h-7 rounded-md flex items-center justify-center transition-colors disabled:opacity-35 ${
                brushTool === 'erase'
                  ? 'bg-rose-500 text-white shadow-sm'
                  : 'bg-rose-500/20 text-rose-300 hover:bg-rose-500/35'
              }`}
            >
              <Eraser className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={!activePhoto || isCropping || stageView === 'a4-sheet'}
              aria-pressed={brushTool === 'restore'}
              onClick={() => {
                setCompareMode(false);
                setBrushTool((t) => (t === 'restore' ? 'none' : 'restore'));
              }}
              title="Restore Foreground Brush"
              aria-label="Restore foreground brush"
              className={`w-8 h-7 rounded-md flex items-center justify-center transition-colors disabled:opacity-35 ${
                brushTool === 'restore'
                  ? 'bg-blue-500 text-white shadow-sm'
                  : 'bg-blue-500/20 text-blue-300 hover:bg-blue-500/35'
              }`}
            >
              <Paintbrush className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            type="button"
            disabled={!activePhoto || isCropping || stageView === 'a4-sheet'}
            aria-pressed={compareMode}
            onClick={() => {
              setBrushTool('none');
              setCompareMode((v) => !v);
            }}
            title="Before / After Compare"
            aria-label="Compare before and after"
            className={`w-9 h-8 rounded-lg border flex items-center justify-center transition-colors disabled:opacity-35 ${
              compareMode
                ? 'bg-amber-400 text-slate-950 border-amber-200'
                : 'bg-amber-500/15 border-amber-500/35 text-amber-300 hover:bg-amber-500/25'
            }`}
          >
            <MoveHorizontal className="w-4 h-4" />
          </button>
        </div>

        {/* Right: Lossless Download, A4 PDF (in sheet mode), ZIP Batch, & Print Menu */}
        <div className="flex items-center gap-1.5">
          {stageView === 'a4-sheet' && activePhoto && (
            <button
              type="button"
              disabled={isLoading}
              onClick={handleDownloadA4Pdf}
              className="h-8 px-3 rounded-lg border border-cyan-500/40 bg-cyan-950/50 hover:bg-cyan-900/60 text-cyan-100 text-xs font-bold flex items-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>A4 PDF</span>
            </button>
          )}
          <button
            type="button"
            disabled={!activePhoto || isLoading}
            onClick={handleDownloadLossless}
            title="Download 100% Lossless Full-Resolution PNG"
            aria-label="Download lossless photo"
            className="h-8 px-3 rounded-lg bg-cyan-400 hover:bg-cyan-300 text-slate-950 text-xs font-extrabold flex items-center gap-1.5 transition-colors disabled:opacity-40 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" strokeWidth={2.5} />
            <span className="hidden sm:inline">
              {stageView === 'a4-sheet' ? 'A4 PNG' : 'Download'}
            </span>
          </button>
          <button
            type="button"
            disabled={photos.length === 0 || isLoading}
            onClick={handleDownloadZip}
            title="Download All Photos as Lossless ZIP"
            aria-label="Download all photos as ZIP"
            className="h-8 px-2.5 rounded-lg bg-[#162238] hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-semibold flex items-center gap-1 transition-colors disabled:opacity-40 whitespace-nowrap"
          >
            <Archive className="w-3.5 h-3.5 text-cyan-400" />
            <span className="hidden sm:inline">ZIP</span>
          </button>
          <button
            type="button"
            disabled={!activePhoto || isLoading}
            onClick={handleOpenPrint}
            title="Print Setup & Passport Sheet Preview"
            aria-label="Open photo print preview"
            className="h-8 px-3 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold flex items-center gap-1.5 transition-colors disabled:opacity-40 whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Print</span>
          </button>
        </div>
      </div>

      {/* Main 3-Column Photo Studio Layout */}
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row gap-2.5 overflow-y-auto lg:overflow-hidden">
        {/* LEFT PANEL: 2x2 Action Grid + Object / Filters Tabs */}
        <aside className="w-full lg:w-[254px] shrink-0 rounded-2xl bg-[#0e1526] border border-slate-800/90 p-3 flex flex-col gap-3 overflow-y-auto studio-scroll">
          {/* 2x2 Core Tool Buttons (Crop, Remove BG, Enhance, Upscale) */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={!activePhoto}
              aria-pressed={isCropping}
              onClick={openCropMode}
              className={`h-11 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition-colors disabled:opacity-40 ${
                isCropping
                  ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                  : 'bg-[#152236] border-slate-700/80 text-slate-200 hover:border-cyan-500/50'
              }`}
            >
              <Crop className="w-3.5 h-3.5 text-cyan-400" />
              <span>Crop</span>
            </button>

            <button
              type="button"
              disabled={!activePhoto || neuralProgress.active}
              aria-pressed={Boolean(currentEdit?.bgRemoved)}
              onClick={handleToggleRemoveBg}
              className={`h-11 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition-colors disabled:opacity-40 ${
                currentEdit?.bgRemoved
                  ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                  : 'bg-[#152236] border-slate-700/80 text-slate-200 hover:border-cyan-500/50'
              }`}
            >
              <Scissors className="w-3.5 h-3.5 text-cyan-400" />
              <span>Remove BG</span>
            </button>

            <button
              type="button"
              disabled={!activePhoto}
              aria-pressed={Boolean(currentEdit?.enhance)}
              onClick={() => {
                commitPhotoEdit((prev) => ({ ...prev, enhance: !prev.enhance }));
                showNotice(
                  currentEdit?.enhance
                    ? 'Studio Enhance বন্ধ হয়েছে'
                    : 'Auto White Balance + Shadow Recovery + Clarity চালু হয়েছে'
                );
              }}
              className={`h-11 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition-colors disabled:opacity-40 ${
                currentEdit?.enhance
                  ? 'bg-amber-400/20 border-amber-400 text-amber-200'
                  : 'bg-[#152236] border-slate-700/80 text-slate-200 hover:border-amber-400/50'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5 text-amber-400" />
              <span>Enhance</span>
            </button>

            <button
              type="button"
              disabled={!activePhoto}
              aria-pressed={Boolean(currentEdit && currentEdit.upscale > 1)}
              onClick={() => {
                const nextScale: UpscaleFactor =
                  currentEdit?.upscale === 1 ? 2 : currentEdit?.upscale === 2 ? 4 : 1;
                commitPhotoEdit((prev) => ({ ...prev, upscale: nextScale }));
                showNotice(
                  nextScale === 1
                    ? 'Original 1x রেজোলিউশন'
                    : `Lanczos-3 Super-Resolution ${nextScale}x চালু হয়েছে`
                );
              }}
              className={`h-11 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition-colors disabled:opacity-40 ${
                currentEdit && currentEdit.upscale > 1
                  ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                  : 'bg-[#152236] border-slate-700/80 text-slate-200 hover:border-cyan-500/50'
              }`}
            >
              <Maximize2 className="w-3.5 h-3.5 text-cyan-400" />
              <span>
                Upscale{currentEdit && currentEdit.upscale > 1 ? ` ${currentEdit.upscale}x` : ''}
              </span>
            </button>
          </div>

          {/* Remove BG Fine-Tune Panel (Live Neural AI Edge Refine + Manual Brush Clear) */}
          {currentEdit?.bgRemoved && (
            <div className="p-2.5 rounded-xl bg-[#121c30] border border-slate-800 space-y-2.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-slate-300 font-semibold">
                  {hasNeuralMask ? 'Neural AI Edge Refine' : 'Offline Edge Cut'}
                </span>
                <span className="font-mono-num text-cyan-300">{currentEdit.bgSensitivity}%</span>
              </div>

              <input
                type="range"
                min={15}
                max={85}
                value={currentEdit.bgSensitivity}
                aria-label="Background edge refine"
                onChange={(e) =>
                  commitPhotoEdit((prev) => ({
                    ...prev,
                    bgSensitivity: parseInt(e.target.value, 10),
                  }))
                }
                className="studio-slider"
              />

              {!hasNeuralMask && (
                <button
                  type="button"
                  disabled={neuralProgress.active}
                  onClick={() => triggerNeuralBgRemoval()}
                  className="w-full h-8 rounded-lg bg-amber-400/15 hover:bg-amber-400/25 border border-amber-400/45 text-amber-200 text-[11px] font-bold flex items-center justify-center gap-1.5 transition-colors disabled:opacity-40"
                >
                  <Zap className="w-3 h-3" />
                  <span>Run Offline Neural AI Cutout</span>
                </button>
              )}

              {activePhoto?.manualMaskDataUrl && (
                <button
                  type="button"
                  onClick={() => {
                    setPhotos((prev) =>
                      prev.map((p) =>
                        p.id === activePhoto.id ? { ...p, manualMaskDataUrl: null } : p
                      )
                    );
                    showNotice('ম্যানুয়াল ব্রাশ স্ট্রোক ক্লিয়ার হয়েছে');
                  }}
                  className="w-full h-7 rounded-md bg-slate-800/80 hover:bg-slate-700 text-[11px] text-slate-300 font-medium"
                >
                  Clear Brush Strokes
                </button>
              )}
            </div>
          )}

          {/* Brush Size slider when Erase/Restore brush is active */}
          {brushTool !== 'none' && (
            <div className="p-2.5 rounded-xl bg-[#121c30] border border-cyan-500/35 space-y-1.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-semibold text-cyan-200">
                  {brushTool === 'erase' ? 'Erase BG Brush' : 'Restore FG Brush'}
                </span>
                <span className="font-mono-num text-slate-300">{brushSize}px</span>
              </div>
              <input
                type="range"
                min={8}
                max={72}
                value={brushSize}
                onChange={(e) => setBrushSize(parseInt(e.target.value, 10))}
                className="studio-slider"
              />
            </div>
          )}

          {/* Object & Filters Tabs */}
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#090f1d] border border-slate-800">
            <button
              type="button"
              aria-pressed={leftTab === 'object'}
              onClick={() => setLeftTab('object')}
              className={`h-8 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-colors ${
                leftTab === 'object'
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <User className="w-3.5 h-3.5" />
              <span>Object</span>
            </button>
            <button
              type="button"
              aria-pressed={leftTab === 'filters'}
              onClick={() => setLeftTab('filters')}
              className={`h-8 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-colors ${
                leftTab === 'filters'
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Filters</span>
            </button>
          </div>

          {/* Object Sub-Panel: Face / Skin / Hair */}
          {leftTab === 'object' ? (
            <div className="space-y-3">
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: 'face', label: 'Face', icon: Smile },
                    { id: 'skin', label: 'Skin', icon: User },
                    { id: 'hair', label: 'Hair', icon: Scissors },
                  ] as const
                ).map(({ id, label, icon: Icon }) => {
                  const active = currentEdit?.retouchTarget === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      disabled={!activePhoto}
                      aria-pressed={active}
                      onClick={() =>
                        commitPhotoEdit((prev) => {
                          const nextTarget: PhotoRetouchTarget =
                            prev.retouchTarget === id ? 'none' : id;
                          return {
                            ...prev,
                            retouchTarget: nextTarget,
                            faceLight: id === 'face' && prev.faceLight === 0 ? 40 : prev.faceLight,
                            skinSmooth:
                              id === 'skin' && prev.skinSmooth === 0 ? 45 : prev.skinSmooth,
                            hairDepth: id === 'hair' && prev.hairDepth === 0 ? 45 : prev.hairDepth,
                          };
                        })
                      }
                      className={`py-2.5 rounded-xl border flex flex-col items-center justify-center gap-1 text-[11px] font-semibold transition-colors disabled:opacity-40 ${
                        active
                          ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                          : 'bg-[#141e33] border-slate-700/80 text-slate-300 hover:border-slate-500'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                      <span>{label}</span>
                    </button>
                  );
                })}
              </div>

              {currentEdit && currentEdit.retouchTarget !== 'none' ? (
                <div className="p-2.5 rounded-xl bg-[#121c30] border border-slate-800 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-200">
                      {currentEdit.retouchTarget === 'face'
                        ? 'Face Studio Fill Light'
                        : currentEdit.retouchTarget === 'skin'
                          ? 'Skin Smooth (Bilateral)'
                          : 'Hair Dark Depth'}
                    </span>
                    <span className="font-mono-num text-cyan-300">
                      {currentEdit.retouchTarget === 'face'
                        ? currentEdit.faceLight
                        : currentEdit.retouchTarget === 'skin'
                          ? currentEdit.skinSmooth
                          : currentEdit.hairDepth}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={
                      currentEdit.retouchTarget === 'face'
                        ? currentEdit.faceLight
                        : currentEdit.retouchTarget === 'skin'
                          ? currentEdit.skinSmooth
                          : currentEdit.hairDepth
                    }
                    onChange={(e) => {
                      const val = parseInt(e.target.value, 10);
                      commitPhotoEdit((prev) => ({
                        ...prev,
                        faceLight: prev.retouchTarget === 'face' ? val : prev.faceLight,
                        skinSmooth: prev.retouchTarget === 'skin' ? val : prev.skinSmooth,
                        hairDepth: prev.retouchTarget === 'hair' ? val : prev.hairDepth,
                      }));
                    }}
                    className="studio-slider"
                  />
                </div>
              ) : (
                <p className="text-[11px] text-slate-400 leading-relaxed px-1">
                  Select Face, Skin or Hair to retouch portrait details naturally.
                </p>
              )}
            </div>
          ) : (
            /* Filters Sub-Panel */
            <div className="space-y-3">
              {(
                [
                  { key: 'brightness', label: 'Brightness', min: -50, max: 50 },
                  { key: 'contrast', label: 'Contrast', min: -50, max: 50 },
                  { key: 'saturation', label: 'Color / Saturation', min: -50, max: 50 },
                  { key: 'warmth', label: 'Warmth', min: -50, max: 50 },
                  { key: 'sharpness', label: 'Sharpness', min: 0, max: 100 },
                ] as const
              ).map((item) => (
                <div key={item.key} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-300 font-medium">{item.label}</span>
                    <span className="font-mono-num text-cyan-300">
                      {currentEdit ? currentEdit[item.key] : 0}
                    </span>
                  </div>
                  <input
                    type="range"
                    disabled={!activePhoto}
                    min={item.min}
                    max={item.max}
                    value={currentEdit ? currentEdit[item.key] : 0}
                    onChange={(e) => {
                      const val = parseInt(e.target.value, 10);
                      commitPhotoEdit((prev) => ({ ...prev, [item.key]: val }));
                    }}
                    className="studio-slider disabled:opacity-40"
                  />
                </div>
              ))}
            </div>
          )}
        </aside>

        {/* CENTER STAGE: Checkerboard Photo Editor OR Live A4 Size Page Sheet */}
        <main className="flex-1 min-w-0 min-h-[420px] flex flex-col gap-2.5 overflow-hidden">
          <div className="relative flex-1 rounded-2xl border border-slate-800/90 bg-[#0b1120] overflow-hidden flex items-center justify-center p-3">
            {/* Non-blocking status toast */}
            {notice && (
              <div
                role="status"
                aria-live="polite"
                className="absolute bottom-3 left-1/2 -translate-x-1/2 z-30 px-3.5 py-1.5 rounded-lg bg-[#0c1b2e]/95 border border-cyan-400/45 text-cyan-100 text-xs font-medium shadow-xl pointer-events-none whitespace-nowrap"
              >
                {notice}
              </div>
            )}

            {/* Loading / Neural AI Progress Overlay */}
            {(isLoading || neuralProgress.active) && (
              <div className="absolute inset-0 z-30 bg-slate-950/85 flex flex-col items-center justify-center gap-3 px-6">
                <div className="w-9 h-9 rounded-full border-2 border-cyan-400 border-t-transparent animate-spin" />
                <p className="text-xs font-semibold text-cyan-100 text-center">
                  {neuralProgress.active ? neuralProgress.label : 'লসলেস রেজোলিউশনে প্রসেস হচ্ছে...'}
                </p>
                {neuralProgress.active && (
                  <div className="w-56 h-2 rounded-full bg-slate-800 overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-cyan-400 to-amber-400 transition-all duration-150"
                      style={{ width: `${neuralProgress.percent}%` }}
                    />
                  </div>
                )}
              </div>
            )}

            {/* EMPTY STATE */}
            {!activePhoto && (
              <div className="w-full max-w-[440px] rounded-2xl border border-dashed border-cyan-500/45 bg-[#0e1627]/95 p-7 text-center flex flex-col items-center gap-4 shadow-2xl">
                <div className="w-15 h-15 rounded-2xl bg-gradient-to-br from-cyan-500 to-blue-600 text-white flex items-center justify-center shadow-[0_8px_24px_rgba(6,182,212,0.35)]">
                  <Upload className="w-7 h-7" />
                </div>
                <div className="space-y-1">
                  <h2 className="text-lg font-bold text-white">Photo Studio-তে ছবি আপলোড করুন</h2>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    পাসপোর্ট (40×50mm), ভিসা (2×2&quot;), জব (300×300px), A4 শিট, ফ্রি Neural AI Remove BG ও Joint Photo তৈরি করুন — 100% ফুল রেজোলিউশনে।
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="h-10 px-5 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-white text-xs font-bold flex items-center gap-2 shadow-lg"
                >
                  <Upload className="w-4 h-4" />
                  <span>ছবি নির্বাচন করুন</span>
                </button>
                <div className="w-full pt-3 border-t border-slate-800 space-y-2">
                  <p className="text-[11px] text-slate-400">অথবা নমুনা পোর্ট্রেট দিয়ে টেস্ট করুন</p>
                  <div className="flex items-center justify-center gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={() => handleLoadSamplePortraits(1)}
                      className="h-8 px-3 rounded-lg border border-slate-700 bg-[#141f35] hover:border-cyan-400/50 text-slate-200 text-xs font-medium"
                    >
                      নমুনা পোর্ট্রেট
                    </button>
                    <button
                      type="button"
                      onClick={() => handleLoadSamplePortraits(2)}
                      className="h-8 px-3 rounded-lg border border-slate-700 bg-[#141f35] hover:border-cyan-400/50 text-slate-200 text-xs font-medium flex items-center gap-1.5"
                    >
                      <Users className="w-3.5 h-3.5 text-cyan-400" />
                      <span>২টি ছবি (Joint / A4 টেস্ট)</span>
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* CROP MODE STAGE (Auto Face-Centered + Zoom/Pan + 8-Handle Resizable + Passport Guides) */}
            {activePhoto && isCropping && (
              <div
                onWheel={(e) => {
                  e.preventDefault();
                  const delta = e.deltaY < 0 ? 0.12 : -0.12;
                  setCropZoom((z) => clamp(Number((z + delta).toFixed(2)), 1, 3));
                }}
                className="w-full h-full flex items-center justify-center checker-bg rounded-xl overflow-hidden p-3"
              >
                <div
                  style={{
                    transform: `translate3d(${cropPan.x}px, ${cropPan.y}px, 0) scale(${cropZoom})`,
                    transformOrigin: 'center center',
                  }}
                  className="transition-transform duration-75 will-change-transform flex items-center justify-center max-w-full max-h-full"
                >
                  <div
                    ref={cropStageBoxRef}
                    onPointerMove={moveCropDrag}
                    onPointerUp={endCropDrag}
                    className="relative inline-block max-w-full max-h-full shadow-2xl select-none"
                    style={{
                      aspectRatio: `${fullRotatedDims.width} / ${fullRotatedDims.height}`,
                      maxHeight: 'calc(100vh - 285px)',
                    }}
                  >
                    <canvas
                      ref={cropSourceCanvasRef}
                      data-testid="photo-crop-canvas"
                      className="block w-full h-full max-h-[calc(100vh-285px)] object-contain"
                    />

                    {/* Darkened outside mask */}
                    <svg
                      viewBox="0 0 100 100"
                      preserveAspectRatio="none"
                      className="absolute inset-0 w-full h-full pointer-events-none"
                    >
                      <path
                        d={`M0,0 H100 V100 H0 Z M${draftCrop.x * 100},${draftCrop.y * 100} h${draftCrop.w * 100} v${draftCrop.h * 100} h-${draftCrop.w * 100} Z`}
                        fill="rgba(4, 9, 18, 0.56)"
                        fillRule="evenodd"
                      />
                    </svg>

                    {/* Active Interactive Crop Box + Passport Eye-line / Head Guides + 8 Handles */}
                    <div
                      onPointerDown={(e) => startCropDrag('move', e)}
                      style={{
                        left: `${draftCrop.x * 100}%`,
                        top: `${draftCrop.y * 100}%`,
                        width: `${draftCrop.w * 100}%`,
                        height: `${draftCrop.h * 100}%`,
                      }}
                      className="absolute border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.5)] cursor-move touch-none"
                    >
                      {showCropGuides && (
                        <>
                          {/* Rule of thirds grid */}
                          <div className="absolute inset-0 pointer-events-none">
                            <div className="absolute left-1/3 top-0 bottom-0 w-px bg-white/30" />
                            <div className="absolute left-2/3 top-0 bottom-0 w-px bg-white/30" />
                            <div className="absolute top-1/3 left-0 right-0 h-px bg-white/30" />
                            <div className="absolute top-2/3 left-0 right-0 h-px bg-white/30" />
                          </div>
                          {/* Passport Head-Top & Eye-Line guide */}
                          <div className="absolute inset-0 pointer-events-none">
                            <div className="absolute top-[12%] left-2 right-2 border-t border-dashed border-cyan-300/75" />
                            <div className="absolute top-[41%] left-2 right-2 border-t border-dashed border-amber-300/80" />
                            <div className="absolute left-1/2 top-2 bottom-2 border-l border-dashed border-cyan-300/45" />
                          </div>
                        </>
                      )}

                      {(
                        [
                          { id: 'tl', pos: '-left-1.5 -top-1.5 cursor-nwse-resize' },
                          { id: 't', pos: 'left-1/2 -translate-x-1/2 -top-1.5 cursor-ns-resize' },
                          { id: 'tr', pos: '-right-1.5 -top-1.5 cursor-nesw-resize' },
                          { id: 'r', pos: '-right-1.5 top-1/2 -translate-y-1/2 cursor-ew-resize' },
                          { id: 'br', pos: '-right-1.5 -bottom-1.5 cursor-nwse-resize' },
                          { id: 'b', pos: 'left-1/2 -translate-x-1/2 -bottom-1.5 cursor-ns-resize' },
                          { id: 'bl', pos: '-left-1.5 -bottom-1.5 cursor-nesw-resize' },
                          { id: 'l', pos: '-left-1.5 top-1/2 -translate-y-1/2 cursor-ew-resize' },
                        ] as const
                      ).map((h) => (
                        <button
                          key={h.id}
                          type="button"
                          aria-label={`Resize crop ${h.id}`}
                          onPointerDown={(e) => startCropDrag(h.id, e)}
                          className={`absolute w-3.5 h-3.5 bg-white border border-slate-900 shadow-md ${h.pos}`}
                        />
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* LIVE A4 SIZE PAGE DASHBOARD SHEET VIEW */}
            {activePhoto && !isCropping && stageView === 'a4-sheet' && a4SheetLayout && (
              <div className="w-full h-full flex flex-col items-center justify-center gap-2.5 p-2 overflow-hidden">
                <div className="flex flex-wrap items-center justify-center gap-2 text-xs">
                  <span className="text-slate-300 font-semibold">Copies on A4:</span>
                  {[2, 4, 6, 8, 12, 16, 20, 24]
                    .filter((c) => c <= a4SheetLayout.maxFitPerPage)
                    .map((cnt) => (
                      <button
                        key={cnt}
                        type="button"
                        onClick={() => setA4Copies(cnt)}
                        className={`h-7 min-w-[32px] px-2 rounded-md text-xs font-bold font-mono-num border transition-colors ${
                          a4Copies === cnt
                            ? 'bg-cyan-400 text-slate-950 border-cyan-300'
                            : 'bg-[#152036] border-slate-700 text-slate-300 hover:border-slate-500'
                        }`}
                      >
                        {cnt}
                      </button>
                    ))}
                  <span className="w-px h-5 bg-slate-700 mx-0.5" aria-hidden="true" />
                  <label className="flex items-center gap-1.5 text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={a4CutGuides}
                      onChange={(e) => setA4CutGuides(e.target.checked)}
                      className="w-3.5 h-3.5 accent-cyan-500"
                    />
                    <span className="text-[11px] font-medium">Cut Guides</span>
                  </label>
                </div>

                <div className="flex-1 min-h-0 w-full flex items-center justify-center">
                  <div
                    data-testid="photo-a4-sheet-preview"
                    className="relative bg-white shadow-[0_20px_55px_rgba(0,0,0,0.65)] ring-1 ring-slate-200/30 overflow-hidden"
                    style={{
                      aspectRatio: `${a4SheetLayout.paperWidthMm} / ${a4SheetLayout.paperHeightMm}`,
                      height: '100%',
                      maxHeight: 'calc(100vh - 285px)',
                      maxWidth: '100%',
                    }}
                  >
                    {a4PreviewUrl &&
                      a4SheetLayout.tiles.map((tile, idx) => (
                        <div
                          key={idx}
                          style={{
                            left: `${(tile.xMm / a4SheetLayout.paperWidthMm) * 100}%`,
                            top: `${(tile.yMm / a4SheetLayout.paperHeightMm) * 100}%`,
                            width: `${(tile.wMm / a4SheetLayout.paperWidthMm) * 100}%`,
                            height: `${(tile.hMm / a4SheetLayout.paperHeightMm) * 100}%`,
                          }}
                          className={`absolute overflow-hidden ${
                            a4CutGuides ? 'outline outline-1 outline-dashed outline-slate-400/85' : ''
                          }`}
                        >
                          <img
                            src={a4PreviewUrl}
                            alt={`A4 tile ${idx + 1}`}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-contain block"
                          />
                        </div>
                      ))}
                  </div>
                </div>
              </div>
            )}

            {/* SINGLE PROCESSED PHOTO VIEW (+ Compare + Brush Painting Overlay) */}
            {activePhoto && !isCropping && stageView === 'single' && (
              <div className="w-full h-full flex items-center justify-center checker-bg rounded-xl p-3 overflow-hidden">
                <div className="relative inline-block shadow-[0_20px_55px_rgba(0,0,0,0.6)] ring-1 ring-white/15 rounded overflow-hidden">
                  <canvas
                    ref={displayCanvasRef}
                    data-testid="photo-processed-canvas"
                    className="block max-w-full max-h-[calc(100vh-285px)] w-auto h-auto object-contain"
                  />

                  {brushTool !== 'none' && (
                    <canvas
                      ref={brushCanvasRef}
                      onPointerDown={(e) => {
                        isPaintingRef.current = true;
                        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                        paintBrushAt(e);
                      }}
                      onPointerMove={(e) => {
                        if (isPaintingRef.current) paintBrushAt(e);
                      }}
                      onPointerUp={() => {
                        if (isPaintingRef.current) {
                          isPaintingRef.current = false;
                          commitBrushMask();
                        }
                      }}
                      className="absolute inset-0 w-full h-full opacity-35 cursor-crosshair touch-none"
                    />
                  )}

                  {compareMode && (
                    <>
                      <div
                        style={{ clipPath: `inset(0 ${100 - comparePercent}% 0 0)` }}
                        className="absolute inset-0 pointer-events-none"
                      >
                        <canvas
                          ref={beforeCanvasRef}
                          className="block w-full h-full object-contain"
                        />
                      </div>
                      <span className="pointer-events-none absolute top-2 left-2 px-2 py-0.5 rounded bg-slate-950/80 text-[10px] font-semibold text-slate-200 border border-slate-700">
                        Before
                      </span>
                      <span className="pointer-events-none absolute top-2 right-2 px-2 py-0.5 rounded bg-cyan-950/90 text-[10px] font-semibold text-cyan-200 border border-cyan-500/40">
                        After
                      </span>
                      <div
                        onPointerDown={(e) => {
                          setDraggingCompare(true);
                          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                        }}
                        onPointerMove={(e) => {
                          if (!draggingCompare) return;
                          const rect = displayCanvasRef.current?.getBoundingClientRect();
                          if (!rect || rect.width <= 0) return;
                          setComparePercent(
                            clamp(((e.clientX - rect.left) / rect.width) * 100, 3, 97)
                          );
                        }}
                        onPointerUp={() => setDraggingCompare(false)}
                        style={{ left: `${comparePercent}%` }}
                        className="absolute top-0 bottom-0 -translate-x-1/2 w-7 flex items-center justify-center cursor-ew-resize z-20 touch-none"
                      >
                        <div className="w-0.5 h-full bg-amber-400" />
                        <div className="absolute w-7 h-7 rounded-full bg-amber-400 border-2 border-white text-slate-950 flex items-center justify-center shadow-lg">
                          <MoveHorizontal className="w-3.5 h-3.5" />
                        </div>
                      </div>
                    </>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* BOTTOM CONTROL BAR (Crop controls OR A4/Single Resolution Readout) */}
          <div className="min-h-12 px-3 py-1.5 rounded-xl bg-[#101829] border border-slate-800/90 flex flex-wrap items-center justify-between gap-2 shrink-0">
            {activePhoto && isCropping ? (
              <>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setDraftRotation((r) => (r + 90) % 360)}
                    className="h-8 px-2.5 rounded-lg bg-[#162036] border border-slate-700 text-xs font-semibold text-slate-200 hover:border-cyan-400/50 flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <RotateCw className="w-3.5 h-3.5 text-cyan-400" />
                    <span className="font-mono-num">{draftRotation}°</span>
                  </button>
                  <div className="w-20 shrink-0 flex items-center">
                    <input
                      type="range"
                      min={-45}
                      max={45}
                      value={draftRotation > 45 ? 0 : draftRotation}
                      aria-label="Fine straighten angle"
                      onChange={(e) => setDraftRotation(parseInt(e.target.value, 10))}
                      className="studio-slider"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setDraftRotation(0);
                      setCropZoom(1);
                      setCropPan({ x: 0, y: 0 });
                    }}
                    title="Reset rotation & zoom"
                    aria-label="Reset rotation"
                    className="w-8 h-8 rounded-lg bg-[#162036] border border-slate-700 text-slate-300 hover:text-white flex items-center justify-center"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>

                  {/* Zoom controls inside crop stage */}
                  <div className="flex items-center gap-1 ml-0.5">
                    <button
                      type="button"
                      onClick={() => setCropZoom((z) => clamp(Number((z - 0.2).toFixed(2)), 1, 3))}
                      aria-label="Crop zoom out"
                      className="w-7 h-8 rounded-lg bg-[#162036] border border-slate-700 text-slate-200 flex items-center justify-center"
                    >
                      <Minus className="w-3 h-3" />
                    </button>
                    <span className="text-[11px] font-mono-num text-cyan-300 min-w-[32px] text-center">
                      {cropZoom.toFixed(1)}x
                    </span>
                    <button
                      type="button"
                      onClick={() => setCropZoom((z) => clamp(Number((z + 0.2).toFixed(2)), 1, 3))}
                      aria-label="Crop zoom in"
                      className="w-7 h-8 rounded-lg bg-[#162036] border border-slate-700 text-slate-200 flex items-center justify-center"
                    >
                      <Plus className="w-3 h-3" />
                    </button>
                  </div>

                  {/* Auto Center Face */}
                  <button
                    type="button"
                    onClick={handleAutoCenterFace}
                    className="h-8 px-2.5 rounded-lg bg-cyan-950/60 border border-cyan-500/40 text-cyan-200 hover:bg-cyan-900/60 text-xs font-semibold flex items-center gap-1 whitespace-nowrap"
                  >
                    <Focus className="w-3.5 h-3.5" />
                    <span>Auto Face</span>
                  </button>

                  {/* Guides toggle */}
                  <button
                    type="button"
                    aria-pressed={showCropGuides}
                    onClick={() => setShowCropGuides((v) => !v)}
                    className={`h-8 px-2 rounded-lg border text-[11px] font-semibold ${
                      showCropGuides
                        ? 'bg-[#1a2942] border-cyan-500/40 text-cyan-200'
                        : 'bg-[#162036] border-slate-700 text-slate-400'
                    }`}
                  >
                    Guides
                  </button>
                </div>

                {/* Preset Dropdown + Apply / Cancel */}
                <div className="flex items-center gap-1.5">
                  <select
                    aria-label="Photo size preset"
                    value={draftPreset}
                    onChange={(e) => handleDraftPresetChange(e.target.value as PhotoSizePresetId)}
                    className="h-8 px-2.5 rounded-lg bg-[#162036] border border-slate-600 text-xs font-semibold text-white focus:outline-none focus:border-cyan-400"
                  >
                    {PHOTO_SIZE_PRESETS.map((preset) => (
                      <option key={preset.id} value={preset.id}>
                        {preset.label}
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    onClick={applyCropMode}
                    className="h-8 px-3.5 rounded-lg bg-cyan-400 hover:bg-cyan-300 text-slate-950 text-xs font-extrabold flex items-center gap-1 transition-colors whitespace-nowrap"
                  >
                    <Check className="w-3.5 h-3.5" strokeWidth={2.7} />
                    <span>Apply</span>
                  </button>

                  <button
                    type="button"
                    onClick={cancelCropMode}
                    className="h-8 px-3 rounded-lg bg-[#162036] hover:bg-slate-700 border border-slate-700 text-slate-300 text-xs font-semibold flex items-center gap-1 transition-colors whitespace-nowrap"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>Cancel</span>
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="flex items-center gap-2 text-xs text-slate-400">
                  {activePhoto && currentEdit ? (
                    <>
                      <span className="font-semibold text-slate-200">
                        {stageView === 'a4-sheet'
                          ? `A4 Print Sheet (210×297mm · ${a4Copies} Copies)`
                          : getPhotoPreset(currentEdit.sizePreset).note}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-num text-cyan-300">
                        Original {activePhoto.sourceWidth}×{activePhoto.sourceHeight}
                      </span>
                    </>
                  ) : (
                    <span>কোনো ছবি নির্বাচন করা হয়নি</span>
                  )}
                </div>

                {activePhoto && exportDims && (
                  <div className="flex items-center gap-2 font-mono-num text-[11.5px] text-cyan-200">
                    <span>
                      Output: {stageView === 'a4-sheet' ? '2480 × 3508 px (300 DPI)' : `${exportDims.width} × ${exportDims.height} px`}
                    </span>
                    <span aria-hidden="true" className="text-slate-600">·</span>
                    <span className="text-slate-300">100% Lossless</span>
                  </div>
                )}
              </>
            )}
          </div>
        </main>

        {/* RIGHT PANEL: Image Tray, Colors, 2px Border, & Joint Photo */}
        <aside className="w-full lg:w-[272px] shrink-0 rounded-2xl bg-[#0e1526] border border-slate-800/90 p-3.5 flex flex-col gap-4 overflow-y-auto studio-scroll">
          {/* Image Tray */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold text-slate-200">Image Tray</h3>
              {photos.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setPhotos([]);
                    setActivePhotoId(null);
                    setIsCropping(false);
                    setStageView('single');
                  }}
                  className="text-[11px] font-semibold text-rose-400 hover:text-rose-300 flex items-center gap-1"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>Clear All</span>
                </button>
              )}
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                aria-label="Upload photos to tray"
                className="w-13 h-13 rounded-xl bg-blue-600 hover:bg-blue-500 text-white flex items-center justify-center shadow-md transition-colors shrink-0"
              >
                <Upload className="w-5 h-5" />
              </button>

              {photos.map((photo) => {
                const isSelected = photo.id === activePhotoId;
                return (
                  <div
                    key={photo.id}
                    className={`relative group w-13 h-13 rounded-xl overflow-hidden border-2 transition-all cursor-pointer shrink-0 ${
                      isSelected
                        ? 'border-cyan-400 shadow-[0_0_0_2px_rgba(34,211,238,0.28)]'
                        : 'border-slate-700 hover:border-slate-500'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setActivePhotoId(photo.id);
                        setIsCropping(false);
                        setBrushTool('none');
                      }}
                      className="w-full h-full block"
                    >
                      <img
                        src={photo.thumbnailDataUrl}
                        alt={photo.name}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    </button>
                    <button
                      type="button"
                      aria-label={`Remove ${photo.name}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        setPhotos((prev) => {
                          const next = prev.filter((item) => item.id !== photo.id);
                          if (photo.id === activePhotoId) {
                            setActivePhotoId(next[0]?.id ?? null);
                          }
                          return next;
                        });
                      }}
                      className="absolute top-0.5 right-0.5 w-4 h-4 rounded-full bg-slate-950/85 text-slate-200 hover:bg-rose-600 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity"
                    >
                      <X className="w-2.5 h-2.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          </section>

          <hr className="border-slate-800/90" />

          {/* Background Colors Swatches */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold text-slate-200">Colors</h3>
              <span className="text-[10.5px] text-slate-400 font-mono-num">
                {currentEdit?.bgRemoved
                  ? currentEdit.bgColor ?? 'Transparent'
                  : 'Click to apply BG'}
              </span>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              {PHOTO_BG_SWATCHES.map((swatch) => {
                const isSelected =
                  Boolean(currentEdit?.bgRemoved) && currentEdit?.bgColor === swatch.color;
                return (
                  <button
                    key={swatch.id}
                    type="button"
                    disabled={!activePhoto}
                    title={swatch.label}
                    aria-label={`Background color ${swatch.label}`}
                    onClick={() => {
                      setIsCropping(false);
                      void triggerNeuralBgRemoval(swatch.color);
                    }}
                    style={swatch.color ? { backgroundColor: swatch.color } : undefined}
                    className={`w-8 h-8 rounded-lg border-2 transition-transform hover:scale-105 disabled:opacity-40 ${
                      swatch.color === null ? 'checker-bg' : ''
                    } ${
                      isSelected
                        ? 'border-white ring-2 ring-cyan-400'
                        : 'border-slate-600/80'
                    }`}
                  />
                );
              })}

              {/* Custom Color Wheel Picker */}
              <label
                title="Custom background color"
                className="relative w-8 h-8 rounded-lg border-2 border-slate-600/80 bg-gradient-to-tr from-rose-500 via-amber-400 to-cyan-400 flex items-center justify-center cursor-pointer hover:scale-105 transition-transform"
              >
                <Palette className="w-4 h-4 text-slate-950" />
                <input
                  type="color"
                  disabled={!activePhoto}
                  value={customBgHex}
                  onChange={(e) => {
                    const hex = e.target.value;
                    setCustomBgHex(hex);
                    setIsCropping(false);
                    void triggerNeuralBgRemoval(hex);
                  }}
                  className="sr-only"
                />
              </label>
            </div>
          </section>

          <hr className="border-slate-800/90" />

          {/* 2px Border Toggle */}
          <label className="flex items-center justify-between cursor-pointer select-none">
            <span className="text-xs font-semibold text-slate-200 flex items-center gap-2.5">
              <input
                type="checkbox"
                disabled={!activePhoto}
                checked={Boolean(currentEdit?.borderEnabled)}
                onChange={(e) =>
                  commitPhotoEdit((prev) => ({ ...prev, borderEnabled: e.target.checked }))
                }
                className="w-4 h-4 accent-cyan-500 rounded"
              />
              <span>2px Border</span>
            </span>
            {currentEdit?.borderEnabled && (
              <input
                type="color"
                aria-label="Border color"
                value={currentEdit.borderColor}
                onChange={(e) =>
                  commitPhotoEdit((prev) => ({ ...prev, borderColor: e.target.value }))
                }
                className="w-6 h-6 rounded border border-slate-600 bg-transparent cursor-pointer"
              />
            )}
          </label>

          <hr className="border-slate-800/90" />

          {/* Quick A4 Print Sheet Shortcut + Joint Photo CTA */}
          <div className="space-y-2">
            <button
              type="button"
              onClick={openJointPhotoModal}
              className="w-full h-11 rounded-xl bg-gradient-to-r from-cyan-500 to-teal-500 hover:from-cyan-400 hover:to-teal-400 text-slate-950 text-xs font-extrabold flex items-center justify-center gap-2 shadow-[0_6px_20px_rgba(6,182,212,0.28)] transition-all"
            >
              <Users className="w-4 h-4" strokeWidth={2.4} />
              <span>Joint Photo</span>
            </button>

            <button
              type="button"
              disabled={!activePhoto}
              onClick={() => {
                setIsCropping(false);
                setStageView((v) => (v === 'a4-sheet' ? 'single' : 'a4-sheet'));
              }}
              className={`w-full h-10 rounded-xl border text-xs font-bold flex items-center justify-center gap-2 transition-colors disabled:opacity-40 ${
                stageView === 'a4-sheet'
                  ? 'bg-blue-600 border-blue-400 text-white'
                  : 'bg-[#152236] border-slate-700 text-slate-200 hover:border-cyan-400/50'
              }`}
            >
              <Grid2X2 className="w-4 h-4" />
              <span>{stageView === 'a4-sheet' ? 'Back to Single Photo' : 'A4 Size Page Layout'}</span>
            </button>

            <p className="text-[11px] text-slate-400 text-center leading-relaxed">
              ২টি পোর্ট্রেট মিলিয়ে 50×40mm জয়েন্ট ফটো অথবা সরাসরি A4 সাইজ পেজে ২০+ কপি সাজান।
            </p>
          </div>
        </aside>
      </div>

      {/* Joint Photo Composer Modal */}
      {isJointModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="joint-photo-title"
        >
          <div className="w-full max-w-md rounded-2xl bg-[#0d1424] border border-slate-700/80 shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-800 bg-[#111a2e]">
              <h3 id="joint-photo-title" className="text-sm font-bold text-white">
                Create Joint Photo (50×40mm Lossless)
              </h3>
              <button
                type="button"
                onClick={() => setIsJointModalOpen(false)}
                aria-label="Close joint photo modal"
                className="w-7 h-7 rounded-lg text-slate-400 hover:text-white flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label htmlFor="joint-left" className="text-xs font-semibold text-slate-300">
                    Left Person
                  </label>
                  <select
                    id="joint-left"
                    value={jointLeftId}
                    onChange={(e) => setJointLeftId(e.target.value)}
                    className="w-full h-9 px-2.5 rounded-lg bg-[#141e33] border border-slate-700 text-xs text-white"
                  >
                    {photos.map((p, idx) => (
                      <option key={p.id} value={p.id}>
                        #{idx + 1} · {p.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="joint-right" className="text-xs font-semibold text-slate-300">
                    Right Person
                  </label>
                  <select
                    id="joint-right"
                    value={jointRightId}
                    onChange={(e) => setJointRightId(e.target.value)}
                    className="w-full h-9 px-2.5 rounded-lg bg-[#141e33] border border-slate-700 text-xs text-white"
                  >
                    {photos.map((p, idx) => (
                      <option key={p.id} value={p.id}>
                        #{idx + 1} · {p.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <p className="text-xs text-slate-400">
                দুটি ছবি পাশাপাশি বসিয়ে 50×40mm ল্যান্ডস্কেপ জয়েন্ট ফটো ফুল লসলেস রেজোলিউশনে ট্রে-তে যুক্ত হবে।
              </p>
            </div>
            <div className="px-5 py-3 border-t border-slate-800 bg-[#111a2e] flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsJointModalOpen(false)}
                className="h-9 px-4 rounded-lg border border-slate-700 text-xs font-semibold text-slate-300"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleGenerateJointPhoto}
                className="h-9 px-4 rounded-lg bg-cyan-400 hover:bg-cyan-300 text-slate-950 text-xs font-extrabold"
              >
                Combine Joint Photo
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
