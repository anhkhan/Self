import { jsPDF } from 'jspdf';
import * as pdfjsLib from 'pdfjs-dist';
import type { DocumentPage, PrintSettings } from '../types/document';
import {
  createThumbnailFromCanvas,
  loadImageElement,
  renderProcessedDocument,
} from './canvasProcessor';
import {
  computePrintPlacement,
  createDefaultEditState,
  createHistory,
} from './documentMath';

// Configure pdf.js worker using Vite's static asset URL resolution (works offline)
pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.min.mjs',
  import.meta.url
).toString();

function generateId(): string {
  return `doc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error(`Could not read ${file.name}`));
    reader.readAsDataURL(file);
  });
}

async function createPageFromDataUrl(dataUrl: string, name: string): Promise<DocumentPage> {
  const img = await loadImageElement(dataUrl);
  const thumbCanvas = document.createElement('canvas');
  const scale = Math.min(1, 200 / Math.max(1, img.naturalWidth, img.naturalHeight));
  thumbCanvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
  thumbCanvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
  const ctx = thumbCanvas.getContext('2d');
  if (ctx) {
    ctx.drawImage(img, 0, 0, thumbCanvas.width, thumbCanvas.height);
  }

  return {
    id: generateId(),
    name,
    sourceDataUrl: dataUrl,
    sourceWidth: img.naturalWidth,
    sourceHeight: img.naturalHeight,
    thumbnailDataUrl: thumbCanvas.toDataURL('image/jpeg', 0.82),
    history: createHistory(createDefaultEditState()),
  };
}

async function importPdfFile(file: File): Promise<DocumentPage[]> {
  const buffer = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: buffer }).promise;
  const pages: DocumentPage[] = [];
  const baseName = file.name.replace(/\.pdf$/i, '');
  const maxPages = Math.min(pdf.numPages, 25);

  // True 300 DPI rasterization (300 / 72 = 4.1667x), safely capped at 4200px max edge
  const targetDpiScale = 300 / 72;
  const maxEdgePx = 4200;

  for (let pageNum = 1; pageNum <= maxPages; pageNum++) {
    const page = await pdf.getPage(pageNum);
    const baseViewport = page.getViewport({ scale: 1.0 });
    const longestBase = Math.max(1, baseViewport.width, baseViewport.height);
    const safeScale = Math.min(targetDpiScale, maxEdgePx / longestBase);
    const viewport = page.getViewport({ scale: safeScale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    const ctx = canvas.getContext('2d');
    if (!ctx) continue;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    await page.render({ canvasContext: ctx, viewport, canvas }).promise;
    const dataUrl = canvas.toDataURL('image/png');
    pages.push(
      await createPageFromDataUrl(
        dataUrl,
        pdf.numPages > 1 ? `${baseName} (Page ${pageNum})` : baseName
      )
    );
  }
  return pages;
}

export async function importFilesToDocumentPages(
  files: FileList | File[]
): Promise<DocumentPage[]> {
  const list = Array.from(files);
  const created: DocumentPage[] = [];

  for (const file of list) {
    const lower = file.name.toLowerCase();
    if (file.type === 'application/pdf' || lower.endsWith('.pdf')) {
      const pdfPages = await importPdfFile(file);
      created.push(...pdfPages);
    } else if (
      file.type.startsWith('image/') ||
      /\.(png|jpe?g|webp|bmp|gif)$/i.test(lower)
    ) {
      const dataUrl = await readFileAsDataUrl(file);
      created.push(await createPageFromDataUrl(dataUrl, file.name));
    }
  }
  return created;
}

/**
 * Generates a realistic scanned document photo on a dark desk with subtle shadow
 * gradient so users can immediately experience Auto Crop, Magic Color, Shadow Fix,
 * B&W Print, Split View, and Upscale.
 */
export async function createSampleDocumentPage(
  variant: 'certificate' | 'id-card' = 'certificate'
): Promise<DocumentPage> {
  const canvas = document.createElement('canvas');
  const w = variant === 'id-card' ? 1100 : 1000;
  const h = variant === 'id-card' ? 760 : 1320;
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Dark wooden/slate desk surround (so Auto Crop detects exact document borders!)
  const deskGrad = ctx.createLinearGradient(0, 0, w, h);
  deskGrad.addColorStop(0, '#1e242c');
  deskGrad.addColorStop(1, '#12161d');
  ctx.fillStyle = deskGrad;
  ctx.fillRect(0, 0, w, h);

  // Subtle desk grain
  ctx.fillStyle = 'rgba(255,255,255,0.015)';
  for (let y = 0; y < h; y += 6) {
    ctx.fillRect(0, y, w, 1);
  }

  ctx.save();
  // Slight natural camera tilt & margin
  ctx.translate(w / 2, h / 2);
  ctx.rotate(variant === 'id-card' ? -0.025 : 0.018);

  const docW = variant === 'id-card' ? 840 : 760;
  const docH = variant === 'id-card' ? 530 : 1060;
  const dx = -docW / 2;
  const dy = -docH / 2;

  // Drop shadow on desk
  ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 10;

  // Slightly warm off-white paper tone (like a real phone scan)
  const paperGrad = ctx.createLinearGradient(dx, dy, dx + docW, dy + docH);
  paperGrad.addColorStop(0, '#f4f0e6');
  paperGrad.addColorStop(0.6, '#ece7db');
  paperGrad.addColorStop(1, '#d7d0c0');
  ctx.fillStyle = paperGrad;
  ctx.fillRect(dx, dy, docW, docH);
  ctx.shadowColor = 'transparent';

  if (variant === 'certificate') {
    // Official Receipt / Invoice Document content
    ctx.strokeStyle = '#0f5132';
    ctx.lineWidth = 4;
    ctx.strokeRect(dx + 34, dy + 34, docW - 68, docH - 68);
    ctx.strokeStyle = '#198754';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(dx + 44, dy + 44, docW - 88, docH - 88);

    // Header Crest
    ctx.fillStyle = '#0f5132';
    ctx.beginPath();
    ctx.arc(dx + 104, dy + 114, 30, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 23px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('DP', dx + 104, dy + 122);

    ctx.textAlign = 'left';
    ctx.fillStyle = '#111827';
    ctx.font = 'bold 25px sans-serif';
    ctx.fillText('OFFICIAL TAX CLEARANCE & INVOICE', dx + 150, dy + 106);
    ctx.fillStyle = '#374151';
    ctx.font = '16px sans-serif';
    ctx.fillText('Municipal Revenue Department · Dhaka Division, Bangladesh', dx + 150, dy + 133);

    // Divider
    ctx.strokeStyle = '#9ca3af';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(dx + 68, dy + 174);
    ctx.lineTo(dx + docW - 68, dy + 174);
    ctx.stroke();

    // Document Metadata Grid
    const metaRows = [
      ['Document Ref:', 'BD-TAX-2026-849201', 'Issue Date:', '22 Nov 2026'],
      ['Applicant Name:', 'Md. Nasir Uddin', 'Zone / Circle:', 'Dhaka Metro-04'],
      ['TIN Number:', '4928-1039-5512', 'Status:', 'VERIFIED / PAID'],
    ];
    metaRows.forEach((row, idx) => {
      const yPos = dy + 220 + idx * 40;
      ctx.font = 'bold 15px sans-serif';
      ctx.fillStyle = '#4b5563';
      ctx.fillText(row[0], dx + 68, yPos);
      ctx.font = '600 15.5px sans-serif';
      ctx.fillStyle = '#111827';
      ctx.fillText(row[1], dx + 198, yPos);

      ctx.font = 'bold 15px sans-serif';
      ctx.fillStyle = '#4b5563';
      ctx.fillText(row[2], dx + 412, yPos);
      ctx.font = '600 15.5px sans-serif';
      ctx.fillStyle = idx === 2 ? '#0f766e' : '#111827';
      ctx.fillText(row[3], dx + 522, yPos);
    });

    // Table Header
    ctx.fillStyle = '#0f5132';
    ctx.fillRect(dx + 68, dy + 372, docW - 136, 44);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 15px sans-serif';
    ctx.fillText('SL', dx + 84, dy + 400);
    ctx.fillText('DESCRIPTION OF FEE / SERVICE', dx + 136, dy + 400);
    ctx.fillText('CODE', dx + 462, dy + 400);
    ctx.fillText('AMOUNT (BDT)', dx + 548, dy + 400);

    const items = [
      ['01', 'Annual Trade License Renewal Fee', 'TR-104', '4,500.00'],
      ['02', 'Digital Archive & Verification Charge', 'DG-209', '850.00'],
      ['03', 'Document Processing & Stamp Duty', 'ST-015', '350.00'],
      ['04', 'VAT & Municipal Development Surcharge', 'VT-015', '720.00'],
    ];

    items.forEach((item, idx) => {
      const yPos = dy + 416 + idx * 54;
      ctx.fillStyle = idx % 2 === 0 ? 'rgba(15, 81, 50, 0.05)' : 'transparent';
      ctx.fillRect(dx + 68, yPos, docW - 136, 54);
      ctx.strokeStyle = '#d1d5db';
      ctx.lineWidth = 1;
      ctx.strokeRect(dx + 68, yPos, docW - 136, 54);

      ctx.fillStyle = '#1f2937';
      ctx.font = '15px sans-serif';
      ctx.fillText(item[0], dx + 84, yPos + 32);
      ctx.fillText(item[1], dx + 136, yPos + 32);
      ctx.fillText(item[2], dx + 462, yPos + 32);
      ctx.font = 'bold 15px monospace';
      ctx.fillText(item[3], dx + 562, yPos + 32);
    });

    // Total Row
    ctx.fillStyle = '#111827';
    ctx.font = 'bold 18px sans-serif';
    ctx.fillText('TOTAL PAID AMOUNT:', dx + 322, dy + 682);
    ctx.fillStyle = '#0f5132';
    ctx.font = 'bold 20px monospace';
    ctx.fillText('6,420.00 BDT', dx + 532, dy + 682);

    // Blue Official Ink Stamp (shows off Magic Color vs Grayscale vs B&W!)
    ctx.save();
    ctx.translate(dx + 565, dy + 820);
    ctx.rotate(-0.18);
    ctx.strokeStyle = 'rgba(29, 78, 216, 0.78)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(0, 0, 68, 0, Math.PI * 2);
    ctx.stroke();
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(0, 0, 58, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = 'rgba(29, 78, 216, 0.85)';
    ctx.font = 'bold 15px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('APPROVED & PAID', 0, -6);
    ctx.font = 'bold 13px sans-serif';
    ctx.fillText('DHAKA REVENUE', 0, 14);
    ctx.fillText('22 NOV 2026', 0, 32);
    ctx.restore();

    // Red Seal Accent
    ctx.fillStyle = '#b91c1c';
    ctx.font = 'bold 15px sans-serif';
    ctx.fillText('NOTICE: Valid for official banking and government print submission.', dx + 72, dy + 775);

    // Signature line
    ctx.strokeStyle = '#1f2937';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(dx + 72, dy + 885);
    ctx.lineTo(dx + 280, dy + 885);
    ctx.stroke();
    // Stylized handwritten signature stroke
    ctx.strokeStyle = '#1e3a8a';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(dx + 95, dy + 868);
    ctx.bezierCurveTo(dx + 125, dy + 820, dx + 150, dy + 885, dx + 185, dy + 845);
    ctx.bezierCurveTo(dx + 205, dy + 825, dx + 225, dy + 875, dx + 260, dy + 855);
    ctx.stroke();

    ctx.fillStyle = '#374151';
    ctx.font = '15px sans-serif';
    ctx.fillText('Authorized Signatory', dx + 98, dy + 912);
    ctx.fillText('Revenue Officer, Grade-1', dx + 90, dy + 934);
  } else {
    // Smart ID / NID Style Card Sample
    ctx.fillStyle = '#065f46';
    ctx.fillRect(dx, dy, docW, 92);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 24px sans-serif';
    ctx.fillText('NATIONAL SMART IDENTITY CARD (SAMPLE)', dx + 36, dy + 44);
    ctx.fillStyle = '#a7f3d0';
    ctx.font = '16px sans-serif';
    ctx.fillText('Government Digital Verification · Specimen Document', dx + 36, dy + 72);

    // Portrait placeholder box
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(dx + 40, dy + 130, 175, 225);
    ctx.fillStyle = '#475569';
    ctx.beginPath();
    ctx.arc(dx + 127, dy + 210, 42, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(dx + 127, dy + 335, 68, Math.PI, 0);
    ctx.fill();

    // Gold chip
    ctx.fillStyle = '#d97706';
    ctx.fillRect(dx + 680, dy + 135, 96, 72);
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 2;
    ctx.strokeRect(dx + 680, dy + 135, 96, 72);

    // Card Fields
    const fields = [
      ['Name', 'MD. NASIR UDDIN'],
      ['Father', 'MD. ABDUR RAHMAN'],
      ['Date of Birth', '14 AUG 1995'],
      ['ID Number', '1995 2694 8102 3341'],
      ['Blood Group', 'O+  ·  Place of Birth: Dhaka'],
    ];
    fields.forEach(([label, value], i) => {
      const y = dy + 152 + i * 56;
      ctx.fillStyle = '#475569';
      ctx.font = '600 15px sans-serif';
      ctx.fillText(label, dx + 248, y);
      ctx.fillStyle = i === 3 ? '#b91c1c' : '#0f172a';
      ctx.font = i === 3 ? 'bold 24px monospace' : 'bold 21px sans-serif';
      ctx.fillText(value, dx + 248, y + 26);
    });

    // Bottom barcode bars
    ctx.fillStyle = '#111827';
    for (let x = 0; x < 740; x += 7) {
      const barW = (x % 3 === 0 ? 4 : 2);
      ctx.fillRect(dx + 45 + x, dy + 448, barW, 44);
    }
  }

  // Diagonal phone-camera shadow across bottom-right corner (great showcase for Shadow Fix & Magic Color!)
  const shadowOverlay = ctx.createLinearGradient(dx + docW * 0.25, dy + docH * 0.35, dx + docW, dy + docH);
  shadowOverlay.addColorStop(0, 'rgba(20, 20, 30, 0)');
  shadowOverlay.addColorStop(0.55, 'rgba(35, 28, 18, 0.14)');
  shadowOverlay.addColorStop(1, 'rgba(25, 20, 14, 0.32)');
  ctx.fillStyle = shadowOverlay;
  ctx.fillRect(dx, dy, docW, docH);

  ctx.restore();

  const dataUrl = canvas.toDataURL('image/jpeg', 0.94);
  const name =
    variant === 'id-card' ? 'Sample_Smart_ID_Card.jpg' : 'Sample_Tax_Invoice_Scan.jpg';
  const page = await createPageFromDataUrl(dataUrl, name);
  page.thumbnailDataUrl = createThumbnailFromCanvas(canvas, 200);
  return page;
}

export function downloadCanvasLossless(
  canvas: HTMLCanvasElement,
  filenameBase: string,
  format: 'png' | 'jpeg' | 'webp' = 'png',
  quality = 1.0
): Promise<void> {
  const mimeMap = {
    png: 'image/png',
    jpeg: 'image/jpeg',
    webp: 'image/webp',
  } as const;
  const extMap = { png: 'png', jpeg: 'jpg', webp: 'webp' } as const;
  const mime = mimeMap[format];

  return new Promise((resolve) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          const dataUrl = canvas.toDataURL(mime, format === 'png' ? undefined : quality);
          const link = document.createElement('a');
          link.href = dataUrl;
          link.download = `${filenameBase}.${extMap[format]}`;
          document.body.appendChild(link);
          link.click();
          document.body.removeChild(link);
          resolve();
          return;
        }
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `${filenameBase}.${extMap[format]}`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        resolve();
      },
      mime,
      format === 'png' ? undefined : quality
    );
  });
}

export async function downloadProcessedImage(
  page: DocumentPage,
  settings: PrintSettings
): Promise<void> {
  const img = await loadImageElement(page.sourceDataUrl);
  const { afterCanvas } = renderProcessedDocument(img, page.history.present, 'export');
  const cleanName = page.name.replace(/\.[^/.]+$/, '');
  await downloadCanvasLossless(
    afterCanvas,
    `${cleanName}_fullres_print_ready`,
    settings.exportFormat,
    1.0
  );
}

export async function downloadMultiPagePdf(
  pages: DocumentPage[],
  settings: PrintSettings
): Promise<void> {
  if (pages.length === 0) return;

  let pdf: jsPDF | null = null;

  for (let i = 0; i < pages.length; i++) {
    const page = pages[i];
    const img = await loadImageElement(page.sourceDataUrl);
    const { afterCanvas } = renderProcessedDocument(img, page.history.present, 'export');
    const placement = computePrintPlacement(afterCanvas.width, afterCanvas.height, settings);

    if (!pdf) {
      pdf = new jsPDF({
        orientation: placement.orientation,
        unit: 'mm',
        format: [placement.pageWidthMm, placement.pageHeightMm],
        compress: false,
      });
    } else {
      pdf.addPage([placement.pageWidthMm, placement.pageHeightMm], placement.orientation);
    }

    // Embed lossless PNG at full native resolution so print clarity never drops
    const imgData = afterCanvas.toDataURL('image/png');
    pdf.addImage(
      imgData,
      'PNG',
      placement.drawXMm,
      placement.drawYMm,
      placement.drawWidthMm,
      placement.drawHeightMm,
      undefined,
      'NONE'
    );
  }

  if (pdf) {
    const firstClean = pages[0].name.replace(/\.[^/.]+$/, '');
    const fileName =
      pages.length > 1
        ? `Document_Print_${pages.length}_Pages_Lossless.pdf`
        : `${firstClean}_lossless_print_ready.pdf`;
    pdf.save(fileName);
  }
}

export async function printDocumentPages(
  pages: DocumentPage[],
  settings: PrintSettings
): Promise<void> {
  if (pages.length === 0) return;

  const renderedSheets: { dataUrl: string; widthMm: number; heightMm: number; drawW: number; drawH: number }[] = [];

  for (const page of pages) {
    const img = await loadImageElement(page.sourceDataUrl);
    const { afterCanvas } = renderProcessedDocument(img, page.history.present, 'export');
    const placement = computePrintPlacement(afterCanvas.width, afterCanvas.height, settings);
    renderedSheets.push({
      dataUrl: afterCanvas.toDataURL('image/png'),
      widthMm: placement.pageWidthMm,
      heightMm: placement.pageHeightMm,
      drawW: placement.drawWidthMm,
      drawH: placement.drawHeightMm,
    });
  }

  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);

  const doc = iframe.contentWindow?.document;
  if (!doc) {
    document.body.removeChild(iframe);
    return;
  }

  const first = renderedSheets[0];
  const pagesHtml = renderedSheets
    .map(
      (sheet) => `
      <div class="sheet" style="width:${sheet.widthMm}mm;height:${sheet.heightMm}mm;">
        <img src="${sheet.dataUrl}" style="width:${sheet.drawW}mm;height:${sheet.drawH}mm;" />
      </div>`
    )
    .join('');

  doc.open();
  doc.write(`<!doctype html>
<html>
<head>
  <title>Document Print</title>
  <style>
    @page { size: ${first.widthMm}mm ${first.heightMm}mm; margin: 0; }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { background: #ffffff; }
    .sheet {
      display: flex;
      align-items: center;
      justify-content: center;
      page-break-after: always;
      overflow: hidden;
    }
    .sheet:last-child { page-break-after: auto; }
    img { display: block; object-fit: contain; }
  </style>
</head>
<body>${pagesHtml}</body>
</html>`);
  doc.close();

  setTimeout(() => {
    iframe.contentWindow?.focus();
    iframe.contentWindow?.print();
    setTimeout(() => {
      if (iframe.parentNode) {
        iframe.parentNode.removeChild(iframe);
      }
    }, 1500);
  }, 250);
}
