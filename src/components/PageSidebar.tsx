import { ArrowDown, ArrowUp, Copy, Plus, Trash2 } from 'lucide-react';
import type { DocumentPage } from '../types/document';

interface PageSidebarProps {
  pages: DocumentPage[];
  activePageId: string | null;
  onAddFilesClick: () => void;
  onSelectPage: (id: string) => void;
  onDuplicatePage: (id: string) => void;
  onDeletePage: (id: string) => void;
  onMovePage: (id: string, direction: -1 | 1) => void;
}

export function PageSidebar({
  pages,
  activePageId,
  onAddFilesClick,
  onSelectPage,
  onDuplicatePage,
  onDeletePage,
  onMovePage,
}: PageSidebarProps) {
  return (
    <aside
      aria-label="Document pages"
      className="w-[116px] sm:w-[132px] shrink-0 rounded-2xl bg-[#101829] border border-slate-800/90 flex flex-col p-2.5 gap-2.5 overflow-hidden"
    >
      {/* Add page dashed button */}
      <button
        type="button"
        onClick={onAddFilesClick}
        aria-label="Add document pages"
        title="Add JPG, PNG, or PDF pages"
        className="w-full aspect-[4/3.6] shrink-0 rounded-xl border border-dashed border-cyan-500/50 bg-[#0d1629]/80 hover:bg-cyan-950/40 hover:border-cyan-400 text-cyan-400 flex flex-col items-center justify-center gap-1 transition-colors focus-visible:outline-2 focus-visible:outline-cyan-400"
      >
        <Plus className="w-6 h-6" strokeWidth={2} />
        <span className="text-[10.5px] font-semibold text-cyan-200/85">Add Page</span>
      </button>

      {/* Thumbnail list */}
      <div className="flex-1 overflow-y-auto studio-scroll space-y-2.5 pr-0.5" data-testid="page-list">
        {pages.map((page, index) => {
          const isActive = page.id === activePageId;
          const pageNum = index + 1;
          return (
            <div
              key={page.id}
              className={`group relative rounded-xl p-1 transition-colors border ${
                isActive
                  ? 'border-cyan-400 bg-cyan-500/10 shadow-[0_0_16px_rgba(6,182,212,0.25)]'
                  : 'border-slate-800 bg-[#0c1322] hover:border-slate-600'
              }`}
            >
              <button
                type="button"
                onClick={() => onSelectPage(page.id)}
                aria-label={`Select page ${pageNum}: ${page.name}`}
                aria-current={isActive ? 'page' : undefined}
                className="w-full block rounded-lg overflow-hidden bg-[#060b13] focus-visible:outline-2 focus-visible:outline-cyan-400"
              >
                <img
                  src={page.thumbnailDataUrl}
                  alt={`Page ${pageNum} preview`}
                  referrerPolicy="no-referrer"
                  className="w-full aspect-[3/3.6] object-cover block"
                />
              </button>

              {/* Page index marker bottom-left */}
              <span
                className={`pointer-events-none absolute left-2 bottom-2 px-1.5 py-0.5 rounded-md text-[10.5px] font-bold font-mono-num leading-none ${
                  isActive
                    ? 'bg-cyan-400 text-slate-950'
                    : 'bg-slate-950/85 text-slate-200 border border-slate-700/80'
                }`}
              >
                {pageNum}
              </span>

              {/* Quick page management overlay actions */}
              <div className="absolute top-1.5 right-1.5 flex flex-col gap-1 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity">
                <button
                  type="button"
                  onClick={() => onDeletePage(page.id)}
                  aria-label={`Delete page ${pageNum}`}
                  title="Delete page"
                  className="w-6 h-6 rounded-md bg-slate-950/90 border border-slate-700/80 text-slate-300 hover:text-rose-400 hover:border-rose-500/50 flex items-center justify-center transition-colors"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() => onDuplicatePage(page.id)}
                  aria-label={`Duplicate page ${pageNum}`}
                  title="Duplicate page"
                  className="w-6 h-6 rounded-md bg-slate-950/90 border border-slate-700/80 text-slate-300 hover:text-cyan-300 hover:border-cyan-500/50 flex items-center justify-center transition-colors"
                >
                  <Copy className="w-3 h-3" />
                </button>
                {index > 0 && (
                  <button
                    type="button"
                    onClick={() => onMovePage(page.id, -1)}
                    aria-label={`Move page ${pageNum} up`}
                    title="Move up"
                    className="w-6 h-6 rounded-md bg-slate-950/90 border border-slate-700/80 text-slate-300 hover:text-cyan-300 flex items-center justify-center transition-colors"
                  >
                    <ArrowUp className="w-3 h-3" />
                  </button>
                )}
                {index < pages.length - 1 && (
                  <button
                    type="button"
                    onClick={() => onMovePage(page.id, 1)}
                    aria-label={`Move page ${pageNum} down`}
                    title="Move down"
                    className="w-6 h-6 rounded-md bg-slate-950/90 border border-slate-700/80 text-slate-300 hover:text-cyan-300 flex items-center justify-center transition-colors"
                  >
                    <ArrowDown className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Quiet page count footer */}
      {pages.length > 0 && (
        <div className="pt-1.5 border-t border-slate-800/80 text-center text-[11px] text-slate-400 font-mono-num">
          {pages.length} {pages.length === 1 ? 'page' : 'pages'}
        </div>
      )}
    </aside>
  );
}
