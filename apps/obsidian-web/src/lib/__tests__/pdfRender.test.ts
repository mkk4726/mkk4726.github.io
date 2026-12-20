import { describe, expect, it } from 'vitest';
import {
  capDevicePixelRatio,
  fitWidthScale,
  formatPdfPageLabel,
  pageWithLargestVisibleArea,
  isBundledPdfWorkerUrl,
  nextZoom,
  PDF_RENDER_ERROR,
} from '../pdfRender';

describe('pdf render helpers', () => {
  it('caps devicePixelRatio and falls back for invalid values', () => {
    expect(capDevicePixelRatio(3.5)).toBe(2.5);
    expect(capDevicePixelRatio(2)).toBe(2);
    expect(capDevicePixelRatio(0)).toBe(1);
    expect(capDevicePixelRatio(Number.NaN)).toBe(1);
  });

  it('fits a page to the container width', () => {
    expect(fitWidthScale(595, 390, 20)).toBeCloseTo(370 / 595);
    expect(fitWidthScale(0, 390)).toBe(1);
  });

  it('steps zoom within the allowed range', () => {
    expect(nextZoom(1, 1)).toBe(1.25);
    expect(nextZoom(1, -1)).toBe(0.75);
    expect(nextZoom(3, 1)).toBe(3);
    expect(nextZoom(0.5, -1)).toBe(0.5);
  });

  it('picks the page with the largest visible area', () => {
    expect(
      pageWithLargestVisibleArea(
        [
          { top: -200, bottom: 80 },
          { top: 90, bottom: 500 },
        ],
        0,
        400,
      ),
    ).toBe(2);
  });

  it('formats the visible page count', () => {
    expect(formatPdfPageLabel(1, 2)).toBe('1 / 2');
    expect(formatPdfPageLabel(9, 2)).toBe('2 / 2');
    expect(formatPdfPageLabel(0, 0)).toBe('0 / 0');
  });

  it('rejects public CDN worker URLs', () => {
    expect(isBundledPdfWorkerUrl('/assets/pdf.worker.min-abc.mjs')).toBe(true);
    expect(isBundledPdfWorkerUrl('https://cdnjs.cloudflare.com/ajax/libs/pdf.js/pdf.worker.min.js')).toBe(
      false,
    );
    expect(PDF_RENDER_ERROR).toContain('새 탭');
    expect(PDF_RENDER_ERROR).toContain('저장');
  });
});
