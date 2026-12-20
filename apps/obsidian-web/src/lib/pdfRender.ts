export const PDF_MAX_DEVICE_PIXEL_RATIO = 2.5;
export const PDF_MIN_ZOOM = 0.5;
export const PDF_MAX_ZOOM = 3;
export const PDF_ZOOM_STEP = 0.25;

export const PDF_RENDER_ERROR =
  "PDF를 화면에 그리지 못했습니다. 상단 '새 탭' 또는 저장 버튼으로 여세요.";

/** Caps devicePixelRatio so ticket QR codes stay sharp without huge canvases. */
export function capDevicePixelRatio(
  dpr: number,
  max = PDF_MAX_DEVICE_PIXEL_RATIO,
): number {
  if (!Number.isFinite(dpr) || dpr <= 0) return 1;
  return Math.min(dpr, max);
}

export function fitWidthScale(
  pageWidth: number,
  containerWidth: number,
  padding = 20,
): number {
  if (!Number.isFinite(pageWidth) || pageWidth <= 0) return 1;
  const available = Math.max(1, containerWidth - padding);
  return available / pageWidth;
}

export function clampZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return 1;
  return Math.min(PDF_MAX_ZOOM, Math.max(PDF_MIN_ZOOM, zoom));
}

export function nextZoom(zoom: number, direction: 1 | -1): number {
  const stepped = Math.round((clampZoom(zoom) + direction * PDF_ZOOM_STEP) * 100) / 100;
  return clampZoom(stepped);
}

export function pageWithLargestVisibleArea(
  pages: Array<{ top: number; bottom: number }>,
  viewTop: number,
  viewBottom: number,
): number {
  let best = 1;
  let bestArea = -1;
  pages.forEach((page, index) => {
    const visible = Math.max(0, Math.min(page.bottom, viewBottom) - Math.max(page.top, viewTop));
    if (visible > bestArea) {
      bestArea = visible;
      best = index + 1;
    }
  });
  return best;
}

export function formatPdfPageLabel(current: number, total: number): string {
  const safeTotal = Number.isFinite(total) ? Math.max(0, Math.floor(total)) : 0;
  if (safeTotal === 0) return '0 / 0';
  const safeCurrent = Math.min(safeTotal, Math.max(1, Math.floor(current) || 1));
  return `${safeCurrent} / ${safeTotal}`;
}

/** True when the worker URL is same-origin / bundled, not a public CDN. */
export function isBundledPdfWorkerUrl(url: string, origin = ''): boolean {
  if (!url) return false;
  if (/cdnjs\.cloudflare\.com|unpkg\.com|cdn\.jsdelivr\.net|mozilla\.github\.io/i.test(url)) {
    return false;
  }
  if (url.startsWith('/') || url.startsWith('./') || url.startsWith('../')) return true;
  if (origin && url.startsWith(origin)) return true;
  return !/^https?:\/\//i.test(url);
}
