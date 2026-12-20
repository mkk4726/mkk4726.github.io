import React, { useEffect, useRef, useState } from 'react';
import { Loader2, ZoomIn, ZoomOut } from 'lucide-react';
import type { PDFDocumentLoadingTask, PDFDocumentProxy, RenderTask } from 'pdfjs-dist';
import {
  capDevicePixelRatio,
  fitWidthScale,
  formatPdfPageLabel,
  nextZoom,
  pageWithLargestVisibleArea,
  PDF_RENDER_ERROR,
} from '../lib/pdfRender';

function assetBase(): string {
  const base = import.meta.env.BASE_URL || '/';
  return base.endsWith('/') ? base : `${base}/`;
}

export const PdfCanvasViewer: React.FC<{
  blob: Blob;
  filename: string;
  onRenderError: (message: string) => void;
}> = ({ blob, filename, onRenderError }) => {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const pageEls = useRef<Array<HTMLDivElement | null>>([]);
  const canvasEls = useRef<Array<HTMLCanvasElement | null>>([]);
  const docRef = useRef<PDFDocumentProxy | null>(null);
  const loadingTaskRef = useRef<PDFDocumentLoadingTask | null>(null);
  const renderTasks = useRef<Map<number, RenderTask>>(new Map());
  const renderedPages = useRef<Set<number>>(new Set());
  const pageSizes = useRef<Array<{ width: number; height: number }>>([]);
  const zoomRef = useRef(1);

  const [status, setStatus] = useState<'loading' | 'ready'>('loading');
  const [pageCount, setPageCount] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [zoom, setZoom] = useState(1);

  zoomRef.current = zoom;

  useEffect(() => {
    let cancelled = false;
    setStatus('loading');
    setPageCount(0);
    setCurrentPage(1);
    renderedPages.current.clear();
    pageSizes.current = [];

    (async () => {
      try {
        const pdfjs = await import('pdfjs-dist');
        const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
        pdfjs.GlobalWorkerOptions.workerSrc = worker.default;

        const data = new Uint8Array(await blob.arrayBuffer());
        const base = assetBase();
        const loadingTask = pdfjs.getDocument({
          data,
          standardFontDataUrl: `${base}pdfjs/standard_fonts/`,
          cMapUrl: `${base}pdfjs/cmaps/`,
          cMapPacked: true,
          wasmUrl: `${base}pdfjs/wasm/`,
        });
        loadingTaskRef.current = loadingTask;
        const doc = await loadingTask.promise;
        if (cancelled) {
          await loadingTask.destroy();
          return;
        }
        docRef.current = doc;

        const sizes: Array<{ width: number; height: number }> = [];
        for (let n = 1; n <= doc.numPages; n++) {
          const page = await doc.getPage(n);
          const viewport = page.getViewport({ scale: 1 });
          sizes.push({ width: viewport.width, height: viewport.height });
        }
        if (cancelled) return;
        pageSizes.current = sizes;
        setPageCount(doc.numPages);
        setStatus('ready');
      } catch (err) {
        if (cancelled) return;
        console.error('[PDF] load failed', err);
        onRenderError(PDF_RENDER_ERROR);
      }
    })();

    return () => {
      cancelled = true;
      for (const task of renderTasks.current.values()) {
        try {
          task.cancel();
        } catch {
          // already finished
        }
      }
      renderTasks.current.clear();
      renderedPages.current.clear();
      for (const canvas of canvasEls.current) {
        if (!canvas) continue;
        canvas.width = 0;
        canvas.height = 0;
      }
      const task = loadingTaskRef.current;
      loadingTaskRef.current = null;
      docRef.current = null;
      if (task) void task.destroy().catch(() => undefined);
    };
  }, [blob, onRenderError]);

  useEffect(() => {
    if (status !== 'ready') return;
    const scrollEl = scrollRef.current;
    const doc = docRef.current;
    if (!scrollEl || !doc) return;

    let cancelled = false;
    let lastWidth = scrollEl.clientWidth;
    renderedPages.current.clear();

    const renderPage = async (pageNumber: number) => {
      if (cancelled || renderedPages.current.has(pageNumber)) return;
      renderedPages.current.add(pageNumber);
      const canvas = canvasEls.current[pageNumber - 1];
      const pageBox = pageEls.current[pageNumber - 1];
      if (!canvas || !pageBox) {
        renderedPages.current.delete(pageNumber);
        return;
      }
      try {
        const page = await doc.getPage(pageNumber);
        if (cancelled) return;
        const base = page.getViewport({ scale: 1 });
        const fit = fitWidthScale(base.width, scrollEl.clientWidth);
        const scale = fit * zoomRef.current;
        const viewport = page.getViewport({ scale });
        const dpr = capDevicePixelRatio(window.devicePixelRatio || 1);
        canvas.width = Math.max(1, Math.floor(viewport.width * dpr));
        canvas.height = Math.max(1, Math.floor(viewport.height * dpr));
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;
        pageBox.style.width = `${Math.floor(viewport.width)}px`;
        pageBox.style.height = `${Math.floor(viewport.height)}px`;
        const task = page.render({
          canvas,
          viewport,
          transform: dpr === 1 ? undefined : [dpr, 0, 0, dpr, 0, 0],
        });
        renderTasks.current.set(pageNumber, task);
        await task.promise;
      } catch (err) {
        renderedPages.current.delete(pageNumber);
        if (!cancelled && !(err instanceof Error && err.name === 'RenderingCancelledException')) {
          console.error('[PDF] page render failed', err);
          onRenderError(PDF_RENDER_ERROR);
        }
      } finally {
        renderTasks.current.delete(pageNumber);
      }
    };

    const renderVisible = () => {
      const root = scrollEl.getBoundingClientRect();
      pageEls.current.forEach((el, index) => {
        if (!el) return;
        const rect = el.getBoundingClientRect();
        const near = rect.bottom >= root.top - 480 && rect.top <= root.bottom + 480;
        if (near) void renderPage(index + 1);
      });
    };

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const pageNumber = Number((entry.target as HTMLElement).dataset.page);
          if (pageNumber) void renderPage(pageNumber);
        }
      },
      { root: scrollEl, rootMargin: '480px 0px' },
    );

    for (const el of pageEls.current) {
      if (el) observer.observe(el);
    }

    const updateCurrentPage = () => {
      const view = scrollEl.getBoundingClientRect();
      const pages = pageEls.current.map((el) => {
        const rect = el?.getBoundingClientRect();
        return { top: rect?.top ?? 0, bottom: rect?.bottom ?? 0 };
      });
      setCurrentPage(pageWithLargestVisibleArea(pages, view.top, view.bottom));
    };
    scrollEl.addEventListener('scroll', updateCurrentPage, { passive: true });
    updateCurrentPage();
    renderVisible();

    const resize = new ResizeObserver(() => {
      if (scrollEl.clientWidth === lastWidth) return;
      lastWidth = scrollEl.clientWidth;
      renderedPages.current.clear();
      renderVisible();
    });
    resize.observe(scrollEl);

    return () => {
      cancelled = true;
      observer.disconnect();
      resize.disconnect();
      scrollEl.removeEventListener('scroll', updateCurrentPage);
      for (const task of renderTasks.current.values()) {
        try {
          task.cancel();
        } catch {
          // already finished
        }
      }
      renderTasks.current.clear();
    };
  }, [status, zoom, pageCount, onRenderError]);

  return (
    <div className="flex h-full min-h-0 w-full flex-1 flex-col">
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-white/10 bg-[#141820] px-3 py-1.5 text-xs text-slate-200">
        <span className="font-mono" aria-live="polite">
          {formatPdfPageLabel(currentPage, pageCount)}
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setZoom((z) => nextZoom(z, -1))}
            className="rounded-lg bg-white/10 p-1.5 active:bg-white/20"
            aria-label="축소"
            title="축소"
          >
            <ZoomOut className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setZoom(1)}
            className="min-w-12 rounded-lg bg-white/10 px-2 py-1.5 font-mono active:bg-white/20"
            aria-label="화면 맞춤"
            title="화면 맞춤"
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => nextZoom(z, 1))}
            className="rounded-lg bg-white/10 p-1.5 active:bg-white/20"
            aria-label="확대"
            title="확대"
          >
            <ZoomIn className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div ref={scrollRef} className="relative min-h-0 flex-1 overflow-auto bg-[#0b0e14] px-2 py-3">
        {status === 'loading' && (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-sm text-slate-200">
            <Loader2 className="h-6 w-6 animate-spin text-[var(--accent)]" />
            <span>PDF 그리는 중...</span>
          </div>
        )}
        {status === 'ready' &&
          Array.from({ length: pageCount }, (_, index) => {
            const size = pageSizes.current[index];
            const aspect = size && size.width > 0 ? size.height / size.width : 1.414;
            return (
              <div
                key={`${filename}-${index + 1}`}
                ref={(el) => {
                  pageEls.current[index] = el;
                }}
                data-page={index + 1}
                className="mx-auto mb-3 bg-white shadow-lg"
                style={{ width: '100%', aspectRatio: `1 / ${aspect}` }}
              >
                <canvas
                  ref={(el) => {
                    canvasEls.current[index] = el;
                  }}
                  aria-label={`${filename} ${index + 1}페이지`}
                  className="block h-auto w-full"
                />
              </div>
            );
          })}
      </div>
    </div>
  );
};
