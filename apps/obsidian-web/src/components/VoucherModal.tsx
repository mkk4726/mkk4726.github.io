import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  Code2,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileCode2,
  FileImage,
  FileSpreadsheet,
  FileText,
  Film,
  Loader2,
  Music,
  WifiOff,
  WrapText,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useVault } from '../hooks/useVault';
import {
  buildSandboxedHtmlDoc,
  classifyViewerKind,
  parseDelimitedText,
  type ViewerKind,
} from '../lib/fileViewer';
import { PdfCanvasViewer } from './PdfCanvasViewer';
import { PDF_RENDER_ERROR } from '../lib/pdfRender';

/**
 * Only allow opening blob: URLs in a new tab / iframe for non-scripting formats.
 * HTML (`text/html`) and SVG (`image/svg+xml`) are intentionally excluded so embedded scripts
 * can never execute in the app's origin.
 */
const SAFE_DIRECT_OPEN_MIMES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);

const TEXT_BASED_KINDS = new Set<ViewerKind>(['html', 'csv', 'json', 'text']);

export const VoucherModal: React.FC = () => {
  const { activeVoucher, closeVoucher, getAsset, cachedAssetPaths, isOnline, pushToast } =
    useVault();
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [pdfBlob, setPdfBlob] = useState<Blob | null>(null);
  const [textContent, setTextContent] = useState<string | null>(null);
  const [mimeType, setMimeType] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [viewMode, setViewMode] = useState<'preview' | 'source'>('preview');
  const [wrapLines, setWrapLines] = useState(true);
  const [imageZoomed, setImageZoomed] = useState(false);
  const [copied, setCopied] = useState(false);

  const kind: ViewerKind = activeVoucher ? classifyViewerKind(activeVoucher.ext) : 'binary';

  useEffect(() => {
    if (!activeVoucher) {
      setObjectUrl(null);
      setPdfBlob(null);
      setTextContent(null);
      setMimeType('');
      setError(null);
      setViewMode('preview');
      setImageZoomed(false);
      setCopied(false);
      return;
    }

    let active = true;
    let url: string | null = null;
    setLoading(true);
    setError(null);
    setTextContent(null);
    setObjectUrl(null);
    setPdfBlob(null);
    setViewMode('preview');
    setImageZoomed(false);
    setCopied(false);

    const fileKind = classifyViewerKind(activeVoucher.ext);

    getAsset(activeVoucher)
      .then(async (asset) => {
        if (!active) return;
        if (!asset) {
          setError(
            isOnline
              ? '파일을 불러올 수 없습니다.'
              : '오프라인 상태이며 아직 로컬에 캐시되지 않은 파일입니다. 온라인에 연결되면 불러올 수 있습니다.',
          );
          return;
        }
        setMimeType(asset.mimeType);

        if (TEXT_BASED_KINDS.has(fileKind)) {
          const decoded = await asset.blob.text();
          if (!active) return;
          setTextContent(decoded);
          return;
        }

        url = URL.createObjectURL(asset.blob);
        setObjectUrl(url);
        if (fileKind === 'pdf') setPdfBlob(asset.blob);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : '파일 로드 실패');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [activeVoucher, getAsset, isOnline]);

  const sandboxedHtml = useMemo(() => {
    if (kind !== 'html' || textContent === null) return '';
    return buildSandboxedHtmlDoc(textContent);
  }, [kind, textContent]);

  const csvRows = useMemo(() => {
    if (kind !== 'csv' || textContent === null) return [];
    const delimiter = activeVoucher?.ext.toLowerCase() === 'tsv' ? '\t' : ',';
    return parseDelimitedText(textContent, delimiter);
  }, [kind, textContent, activeVoucher?.ext]);

  const formattedJson = useMemo(() => {
    if (kind !== 'json' || textContent === null) return '';
    try {
      return JSON.stringify(JSON.parse(textContent), null, 2);
    } catch {
      return textContent;
    }
  }, [kind, textContent]);

  const handlePdfRenderError = useCallback((message: string) => {
    setError(message || PDF_RENDER_ERROR);
  }, []);

  if (!activeVoucher) return null;

  const canDirectOpen = Boolean(objectUrl && SAFE_DIRECT_OPEN_MIMES.has(mimeType));
  const isCached = cachedAssetPaths.has(activeVoucher.path);
  const filename = activeVoucher.path.split('/').pop() ?? activeVoucher.basename;
  const extLabel = activeVoucher.ext.toUpperCase() || 'FILE';

  const handleCopyText = async () => {
    if (textContent === null) return;
    try {
      await navigator.clipboard.writeText(kind === 'json' ? formattedJson : textContent);
      setCopied(true);
      pushToast('내용을 복사했습니다.', 'success');
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      pushToast('클립보드 복사에 실패했습니다.', 'error');
    }
  };

  const HeaderIcon =
    kind === 'html'
      ? FileCode2
      : kind === 'csv'
        ? FileSpreadsheet
        : kind === 'image'
          ? FileImage
          : kind === 'audio'
            ? Music
            : kind === 'video'
              ? Film
              : FileText;

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-[#0f1218]/95 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label={filename}
    >
      {/* Top Viewer Toolbar */}
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-white/10 bg-[#141820] px-3 py-2.5 pt-[calc(env(safe-area-inset-top)+10px)] text-white">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <HeaderIcon className="h-4 w-4 shrink-0 text-[var(--accent)]" />
            <h2 className="min-w-0 truncate text-sm font-semibold">{filename}</h2>
          </div>
          <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-slate-400">
            <span className="rounded bg-white/10 px-1.5 py-0.2 font-mono text-[10px] text-slate-200">
              {extLabel}
            </span>
            <span>{(activeVoucher.size / 1024).toFixed(0)} KB</span>
            <span>·</span>
            <span>{isCached ? '오프라인 캐시됨' : '원격 로드'}</span>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {/* Preview / Source toggle for HTML & CSV */}
          {(kind === 'html' || kind === 'csv') && textContent !== null && (
            <button
              type="button"
              onClick={() => setViewMode((m) => (m === 'preview' ? 'source' : 'preview'))}
              className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-2.5 py-1.5 text-xs font-medium text-white active:bg-white/20"
            >
              {viewMode === 'preview' ? (
                <>
                  <Code2 className="h-3.5 w-3.5" />
                  소스
                </>
              ) : (
                <>
                  <Eye className="h-3.5 w-3.5" />
                  미리보기
                </>
              )}
            </button>
          )}

          {/* Wrap toggle for source / text / json */}
          {textContent !== null &&
            (kind === 'text' || kind === 'json' || viewMode === 'source') && (
              <button
                type="button"
                onClick={() => setWrapLines((w) => !w)}
                className={`rounded-lg p-1.5 text-xs ${
                  wrapLines ? 'bg-[var(--accent)]/30 text-white' : 'bg-white/10 text-slate-300'
                }`}
                aria-label="줄바꿈 전환"
                title="줄바꿈 전환"
              >
                <WrapText className="h-4 w-4" />
              </button>
            )}

          {/* Copy text */}
          {textContent !== null && (
            <button
              type="button"
              onClick={() => void handleCopyText()}
              className="rounded-lg bg-white/10 p-1.5 text-slate-200 active:bg-white/20"
              aria-label="내용 복사"
              title="내용 복사"
            >
              {copied ? <Check className="h-4 w-4 text-emerald-400" /> : <Copy className="h-4 w-4" />}
            </button>
          )}

          {/* Image zoom toggle */}
          {kind === 'image' && objectUrl && (
            <button
              type="button"
              onClick={() => setImageZoomed((z) => !z)}
              className="rounded-lg bg-white/10 p-1.5 text-slate-200 active:bg-white/20"
              aria-label={imageZoomed ? '화면 맞춤' : '확대'}
              title={imageZoomed ? '화면 맞춤' : '확대'}
            >
              {imageZoomed ? <ZoomOut className="h-4 w-4" /> : <ZoomIn className="h-4 w-4" />}
            </button>
          )}

          {/* Safe direct open & download for non-scripting formats (PDF / PNG / JPG / WebP / GIF) */}
          {canDirectOpen && objectUrl && (
            <>
              <a
                href={objectUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-2 py-1.5 text-xs font-medium text-white active:bg-white/20"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                새 탭
              </a>
              <a
                href={objectUrl}
                download={filename}
                rel="noopener noreferrer"
                className="rounded-lg bg-white/10 p-1.5 text-white active:bg-white/20"
                aria-label="저장"
                title="저장"
              >
                <Download className="h-4 w-4" />
              </a>
            </>
          )}

          <button
            type="button"
            onClick={closeVoucher}
            className="rounded-lg p-1.5 text-slate-300 active:bg-white/10"
            aria-label="닫기"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      </div>

      {/* Viewer Body */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden pb-[env(safe-area-inset-bottom)]">
        {loading ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 text-sm text-slate-200">
            <Loader2 className="h-6 w-6 animate-spin text-[var(--accent)]" />
            <span>파일 불러오는 중...</span>
          </div>
        ) : error ? (
          <div className="flex flex-1 items-center justify-center p-4">
            <div className="max-w-sm rounded-xl border border-white/15 bg-[#1b2230] p-5 text-center text-sm text-slate-200">
              <WifiOff className="mx-auto mb-2 h-6 w-6 text-amber-400" />
              <p>{error}</p>
              {kind === 'pdf' && (
                <p className="mt-2 text-xs text-slate-400">
                  모바일에서 PDF가 바로 보이지 않으면 상단 &apos;새 탭&apos; 또는 저장 버튼으로 여세요.
                </p>
              )}
            </div>
          </div>
        ) : kind === 'html' && textContent !== null ? (
          viewMode === 'preview' ? (
            <div className="flex min-h-0 flex-1 flex-col bg-white">
              <iframe
                srcDoc={sandboxedHtml}
                sandbox=""
                referrerPolicy="no-referrer"
                title={filename}
                className="h-full w-full flex-1 border-0 bg-white"
              />
              <div className="shrink-0 border-t border-white/10 bg-[#141820] px-3 py-1.5 text-center text-[11px] text-slate-400">
                보안 샌드박스 모드(스크립트 차단)로 표시 중 · 원문은 상단 &apos;소스&apos;에서 확인
              </div>
            </div>
          ) : (
            <div className="flex-1 overflow-auto bg-[#141820] p-3.5">
              <pre
                className={`font-mono text-xs leading-relaxed text-slate-200 ${
                  wrapLines ? 'whitespace-pre-wrap break-words' : 'whitespace-pre'
                }`}
              >
                {textContent}
              </pre>
            </div>
          )
        ) : kind === 'csv' && textContent !== null ? (
          viewMode === 'preview' && csvRows.length > 0 ? (
            <div className="flex-1 overflow-auto bg-[var(--bg)] p-3 text-[var(--ink)]">
              <div className="mb-2 text-[11px] text-[var(--muted)]">
                총 {Math.max(0, csvRows.length - 1)}행 · {csvRows[0]?.length ?? 0}열
              </div>
              <div
                onTouchStart={(e) => e.stopPropagation()}
                className="w-full max-w-full overflow-x-auto overscroll-x-contain rounded-xl border border-[var(--border)]"
              >
                <table className="w-full border-collapse text-xs">
                  <thead className="sticky top-0 bg-[var(--surface-subtle)]">
                    <tr>
                      {(csvRows[0] ?? []).map((cell, ci) => (
                        <th
                          key={ci}
                          className="whitespace-nowrap border-b border-[var(--border)] px-3 py-2 text-left font-semibold text-[var(--ink)]"
                        >
                          {cell}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {csvRows.slice(1).map((row, ri) => (
                      <tr
                        key={ri}
                        className="border-b border-[var(--border)]/70 last:border-b-0 odd:bg-[var(--bg)] even:bg-[var(--surface)]/50"
                      >
                        {row.map((cell, ci) => (
                          <td
                            key={ci}
                            className="max-w-[260px] break-words px-3 py-2 align-top text-[var(--ink)]"
                          >
                            {cell}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <div className="flex-1 overflow-auto bg-[#141820] p-3.5">
              <pre
                className={`font-mono text-xs leading-relaxed text-slate-200 ${
                  wrapLines ? 'whitespace-pre-wrap break-words' : 'whitespace-pre'
                }`}
              >
                {textContent}
              </pre>
            </div>
          )
        ) : (kind === 'json' || kind === 'text') && textContent !== null ? (
          <div className="flex-1 overflow-auto bg-[#141820] p-3.5">
            <pre
              className={`font-mono text-xs leading-relaxed text-slate-200 ${
                wrapLines ? 'whitespace-pre-wrap break-words' : 'whitespace-pre'
              }`}
            >
              {kind === 'json' ? formattedJson : textContent}
            </pre>
          </div>
        ) : kind === 'pdf' && pdfBlob ? (
          <PdfCanvasViewer
            blob={pdfBlob}
            filename={filename}
            onRenderError={handlePdfRenderError}
          />
        ) : kind === 'image' && objectUrl ? (
          <div
            className={`flex flex-1 overflow-auto p-3 ${
              imageZoomed ? 'items-start justify-start' : 'items-center justify-center'
            }`}
          >
            <img
              src={objectUrl}
              alt={filename}
              onClick={() => setImageZoomed((z) => !z)}
              className={
                imageZoomed
                  ? 'max-w-none cursor-zoom-out rounded-xl shadow-2xl'
                  : 'max-h-full max-w-full cursor-zoom-in rounded-xl object-contain shadow-2xl'
              }
            />
          </div>
        ) : kind === 'audio' && objectUrl ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-4 p-6 text-slate-200">
            <Music className="h-12 w-12 text-[var(--accent)]" />
            <div className="text-sm font-medium">{filename}</div>
            <audio src={objectUrl} controls className="w-full max-w-md" />
          </div>
        ) : kind === 'video' && objectUrl ? (
          <div className="flex flex-1 items-center justify-center p-3">
            <video
              src={objectUrl}
              controls
              playsInline
              className="max-h-full max-w-full rounded-xl shadow-2xl"
            />
          </div>
        ) : objectUrl ? (
          <div className="flex flex-1 items-center justify-center p-4">
            <div className="max-w-sm space-y-3 rounded-2xl border border-white/15 bg-[#1b2230] p-6 text-center text-slate-200">
              <FileText className="mx-auto h-10 w-10 text-slate-400" />
              <div className="text-sm font-semibold">{filename}</div>
              <p className="text-xs text-slate-400">
                이 형식({extLabel})은 미리보기를 지원하지 않습니다. 기기에 저장해 외부 앱으로 열 수 있습니다.
              </p>
              <a
                href={objectUrl}
                download={filename}
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-white"
              >
                <Download className="h-4 w-4" />
                파일 저장
              </a>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
};
