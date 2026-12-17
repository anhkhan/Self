import { useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  FolderOpen,
  HardDrive,
  Maximize2,
  Puzzle,
  Sparkles,
  X,
} from 'lucide-react';
import {
  OFFLINE_EXTENSION_ZIP_FILENAME,
  buildChromeExtensionManifest,
  downloadOfflineExtensionZip,
} from '../utils/extensionPackage';

interface ExtensionModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function ExtensionModal({ isOpen, onClose }: ExtensionModalProps) {
  const [copied, setCopied] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [downloadSuccess, setDownloadSuccess] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!isOpen) return null;

  const manifestJson = buildChromeExtensionManifest();

  const handleCopyManifest = async () => {
    try {
      await navigator.clipboard.writeText(manifestJson);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard fallback ignored silently
    }
  };

  const handleDownloadZip = async () => {
    setDownloading(true);
    setErrorMsg(null);
    setDownloadSuccess(false);
    try {
      await downloadOfflineExtensionZip();
      setDownloadSuccess(true);
      setTimeout(() => setDownloadSuccess(false), 4000);
    } catch {
      setErrorMsg(
        'অফলাইন Extension ZIP ডাউনলোড করা যায়নি। পেজ রিলোড করে আবার চেষ্টা করুন।'
      );
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/80 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="extension-modal-title"
    >
      <div className="w-full max-w-xl rounded-2xl bg-[#0d1424] border border-slate-700/80 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800 bg-[#111a2e]">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-cyan-500/25 to-blue-600/25 border border-cyan-400/40 flex items-center justify-center text-cyan-300">
              <Puzzle className="w-4.5 h-4.5" />
            </div>
            <div>
              <h2 id="extension-modal-title" className="text-sm font-bold text-white">
                Offline Chrome / Edge Extension (Manifest V3)
              </h2>
              <p className="text-xs text-slate-400">
                ১০০% অফলাইন ফুল-ট্যাব Standalone প্যাকেজ — কোনো সার্ভার, লগইন বা iframe ব্লক নেই
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close extension setup dialog"
            className="w-8 h-8 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 flex items-center justify-center transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4 max-h-[76vh] overflow-y-auto studio-scroll">
          {/* What's bundled inside the single ZIP */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div className="rounded-xl bg-[#080d18] border border-slate-800 p-3 space-y-1">
              <div className="flex items-center gap-1.5 text-cyan-300 text-xs font-bold">
                <HardDrive className="w-3.5 h-3.5" />
                <span>১০০% অফলাইন</span>
              </div>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                সম্পূর্ণ অ্যাপ, PDF ইঞ্জিন ও অফলাইন Neural AI মডেল ZIP-এর ভেতরেই যুক্ত।
              </p>
            </div>

            <div className="rounded-xl bg-[#080d18] border border-slate-800 p-3 space-y-1">
              <div className="flex items-center gap-1.5 text-cyan-300 text-xs font-bold">
                <Maximize2 className="w-3.5 h-3.5" />
                <span>ফুল-ট্যাব স্টুডিও</span>
              </div>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                আইকনে ক্লিক করলেই বড় ফুল ট্যাবে ওপেন হবে — A4 ও পাসপোর্ট কাজের জন্য পারফেক্ট।
              </p>
            </div>

            <div className="rounded-xl bg-[#080d18] border border-slate-800 p-3 space-y-1">
              <div className="flex items-center gap-1.5 text-amber-300 text-xs font-bold">
                <Sparkles className="w-3.5 h-3.5" />
                <span>জিরো এরর / ব্লক</span>
              </div>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                কোনো iframe বা রিফিউজড কানেকশন নেই — সরাসরি ব্রাউজারের ভেতর রান হবে।
              </p>
            </div>
          </div>

          {/* Step-by-step Install Guide */}
          <div className="rounded-xl bg-[#080d18] border border-cyan-500/25 p-4 space-y-2.5 text-xs text-slate-300 leading-relaxed">
            <div className="flex items-center gap-1.5 font-bold text-cyan-300">
              <FolderOpen className="w-4 h-4" />
              <span>Chrome বা Edge-এ ইনস্টল করার ৪টি সহজ ধাপ:</span>
            </div>
            <ol className="list-decimal list-inside space-y-1.5 text-slate-300/95">
              <li>
                নিচের <strong className="text-white">Download Offline Extension (.zip)</strong> বাটনে ক্লিক করে <code className="text-cyan-300 font-mono-num">{OFFLINE_EXTENSION_ZIP_FILENAME}</code> ডাউনলোড করুন।
              </li>
              <li>
                ডাউনলোড করা <code className="text-cyan-300 font-mono-num">.zip</code> ফাইলটিতে Right-click করে <strong className="text-white">Extract All / Unzip</strong> করুন (একটি নতুন ফোল্ডারে)।
              </li>
              <li>
                ব্রাউজারে <code className="text-cyan-300 font-mono-num">chrome://extensions</code> (বা <code className="text-cyan-300 font-mono-num">edge://extensions</code>) ওপেন করে ডানপাশের <strong className="text-white">Developer mode</strong> চালু করুন।
              </li>
              <li>
                <strong className="text-white">Load unpacked</strong> ক্লিক করে Extract করা ফোল্ডারটি সিলেক্ট করুন। এরপর টুলবার থেকে <strong className="text-white">Document &amp; Photo Studio</strong> আইকনে ক্লিক করলেই ফুল ট্যাবে ওপেন হবে!
              </li>
            </ol>
          </div>

          {errorMsg && (
            <div className="rounded-lg bg-rose-950/60 border border-rose-500/40 px-3 py-2 text-xs text-rose-200">
              {errorMsg}
            </div>
          )}

          {downloadSuccess && (
            <div className="rounded-lg bg-emerald-950/60 border border-emerald-500/40 px-3 py-2 text-xs text-emerald-200 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
              <span>
                অফলাইন Extension ZIP ডাউনলোড শুরু হয়েছে! এখন ফাইলটি Unzip করে chrome://extensions থেকে Load unpacked করুন।
              </span>
            </div>
          )}

          {/* Manifest V3 Preview */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-xs font-semibold text-slate-300">
                Bundled manifest.json (Manifest V3 + Offline WASM CSP)
              </span>
              <button
                type="button"
                onClick={handleCopyManifest}
                className="text-xs text-cyan-400 hover:text-cyan-300 flex items-center gap-1 font-medium"
              >
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? 'Copied' : 'Copy JSON'}</span>
              </button>
            </div>
            <pre className="p-3 rounded-xl bg-[#080d18] border border-slate-800 text-[11px] text-cyan-200/90 font-mono-num whitespace-pre-wrap break-words max-h-44 overflow-y-auto studio-scroll">
              {manifestJson}
            </pre>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-slate-800 bg-[#111a2e] flex items-center justify-between gap-2.5">
          <span className="text-[11px] font-mono-num text-slate-400 hidden sm:inline whitespace-nowrap">
            v3.0.0 · Offline MV3
          </span>
          <div className="flex items-center gap-2.5 ml-auto shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-4 rounded-lg border border-slate-700 text-xs font-semibold text-slate-300 hover:text-white hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              Close
            </button>
            <button
              type="button"
              disabled={downloading}
              onClick={handleDownloadZip}
              data-testid="download-offline-extension-zip"
              className="h-9 px-4 rounded-lg bg-gradient-to-r from-cyan-400 to-blue-500 hover:from-cyan-300 hover:to-blue-400 disabled:opacity-60 text-slate-950 text-xs font-extrabold flex items-center gap-1.5 shadow-[0_4px_16px_rgba(34,211,238,0.3)] transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5 shrink-0" />
              <span>
                {downloading ? 'Preparing ZIP...' : 'Download Offline Extension (.zip)'}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
