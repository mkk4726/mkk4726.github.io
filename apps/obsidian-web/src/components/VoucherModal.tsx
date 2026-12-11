import React, { useEffect, useState } from 'react';
import { Download, ExternalLink, FileText, Loader2, WifiOff, X } from 'lucide-react';
import { useVault } from '../hooks/useVault';

/**
 * Only allow opening blob: URLs in a new tab / iframe for non-scripting formats.
 * SVG (`image/svg+xml`) is intentionally excluded so embedded scripts can never execute in app origin.
 */
const SAFE_DIRECT_OPEN_MIMES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);

export const VoucherModal: React.FC = () => {
  const { activeVoucher, closeVoucher, getAsset, cachedAssetPaths, isOnline } = useVault();
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [mimeType, setMimeType] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!activeVoucher) {
      setObjectUrl(null);
      setMimeType('');
      setError(null);
      return;
    }

    let active = true;
    let url: string | null = null;
    setLoading(true);
    setError(null);

    getAsset(activeVoucher)
      .then((asset) => {
        if (!active) return;
        if (!asset) {
          setError(
            isOnline
              ? '파일을 불러올 수 없습니다.'
              : '오프라인 상태이며 아직 캐시되지 않은 파일입니다. 온라인에서 오프라인 팩을 받아두세요.',
          );
          return;
        }
        url = URL.createObjectURL(asset.blob);
        setObjectUrl(url);
        setMimeType(asset.mimeType);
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

  if (!activeVoucher) return null;

  const isPdf = activeVoucher.ext === 'pdf' && mimeType === 'application/pdf';
  const canDirectOpen = Boolean(objectUrl && SAFE_DIRECT_OPEN_MIMES.has(mimeType));
  const isCached = cachedAssetPaths.has(activeVoucher.path);
  const filename = activeVoucher.path.split('/').pop() ?? activeVoucher.basename;

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-black/75 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label={filename}
    >
      <div className="flex items-center justify-between gap-2 border-b border-white/10 bg-[#141820] px-4 py-3 text-white">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <FileText className="h-4 w-4 shrink-0 text-blue-400" />
            <h2 className="truncate text-sm font-semibold">{filename}</h2>
          </div>
          <div className="mt-0.5 flex items-center gap-2 text-[11px] text-slate-400">
            <span>{(activeVoucher.size / 1024).toFixed(0)} KB</span>
            <span>·</span>
            <span>{isCached ? '오프라인 캐시됨' : '원격 로드'}</span>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          {canDirectOpen && objectUrl && (
            <>
              <a
                href={objectUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-white/20"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                새 탭
              </a>
              <a
                href={objectUrl}
                download={filename}
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-white/20"
              >
                <Download className="h-3.5 w-3.5" />
                저장
              </a>
            </>
          )}
          <button
            type="button"
            onClick={closeVoucher}
            className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10 hover:text-white"
            aria-label="닫기"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      </div>

      <div className="flex flex-1 items-center justify-center overflow-auto p-3">
        {loading ? (
          <div className="flex flex-col items-center gap-2 text-sm text-slate-200">
            <Loader2 className="h-6 w-6 animate-spin text-blue-400" />
            <span>바우처 불러오는 중...</span>
          </div>
        ) : error ? (
          <div className="max-w-sm rounded-xl border border-white/15 bg-[#1b2230] p-5 text-center text-sm text-slate-200">
            <WifiOff className="mx-auto mb-2 h-6 w-6 text-amber-400" />
            <p>{error}</p>
          </div>
        ) : objectUrl ? (
          isPdf ? (
            <div className="flex h-full w-full max-w-4xl flex-col gap-2">
              <iframe
                src={objectUrl}
                title={filename}
                className="h-full w-full flex-1 rounded-xl border border-white/15 bg-white"
              />
              <p className="text-center text-[11px] text-slate-400">
                모바일 Safari에서 PDF가 1페이지만 보이면 상단 &apos;새 탭&apos; 버튼으로 전체 페이지를 열 수 있습니다.
              </p>
            </div>
          ) : (
            <img
              src={objectUrl}
              alt={filename}
              className="max-h-full max-w-full rounded-xl object-contain shadow-2xl"
            />
          )
        ) : null}
      </div>
    </div>
  );
};
