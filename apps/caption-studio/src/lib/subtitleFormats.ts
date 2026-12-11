import type { SubtitleCue } from '../types';

function pad2(n: number): string {
  return String(Math.floor(Math.max(0, n))).padStart(2, '0');
}

function pad3(n: number): string {
  return String(Math.floor(Math.max(0, n))).padStart(3, '0');
}

/**
 * Formats seconds to SRT timestamp: HH:MM:SS,mmm
 */
export function formatSrtTime(seconds: number): string {
  const safe = Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
  const totalMs = Math.round(safe * 1000);
  const hours = Math.floor(totalMs / 3_600_000);
  const minutes = Math.floor((totalMs % 3_600_000) / 60_000);
  const secs = Math.floor((totalMs % 60_000) / 1000);
  const ms = totalMs % 1000;
  return `${pad2(hours)}:${pad2(minutes)}:${pad2(secs)},${pad3(ms)}`;
}

/**
 * Formats seconds to WebVTT timestamp: HH:MM:SS.mmm
 */
export function formatVttTime(seconds: number): string {
  return formatSrtTime(seconds).replace(',', '.');
}

/**
 * Compact display time for UI: MM:SS.d or H:MM:SS.d
 */
export function formatDisplayTime(seconds: number): string {
  const safe = Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
  const totalTenths = Math.floor(safe * 10);
  const tenths = totalTenths % 10;
  const totalSec = Math.floor(totalTenths / 10);
  const hours = Math.floor(totalSec / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hours > 0) {
    return `${hours}:${pad2(minutes)}:${pad2(secs)}.${tenths}`;
  }
  return `${pad2(minutes)}:${pad2(secs)}.${tenths}`;
}

/**
 * Parses timestamps like "00:01:23,450", "00:01:23.450", "01:23.45", or "83.45" into seconds.
 * Returns null if invalid.
 */
export function parseTimestamp(input: string): number | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  // Pure numeric seconds (e.g. "12.5")
  if (/^\d+(\.\d+)?$/.test(trimmed)) {
    const num = Number(trimmed);
    return Number.isFinite(num) ? num : null;
  }

  const normalized = trimmed.replace(',', '.');
  const parts = normalized.split(':');
  if (parts.length === 2) {
    const mins = Number(parts[0]);
    const secs = Number(parts[1]);
    if (!Number.isFinite(mins) || !Number.isFinite(secs) || mins < 0 || secs < 0) return null;
    return mins * 60 + secs;
  }
  if (parts.length === 3) {
    const hrs = Number(parts[0]);
    const mins = Number(parts[1]);
    const secs = Number(parts[2]);
    if (
      !Number.isFinite(hrs) ||
      !Number.isFinite(mins) ||
      !Number.isFinite(secs) ||
      hrs < 0 ||
      mins < 0 ||
      secs < 0
    ) {
      return null;
    }
    return hrs * 3600 + mins * 60 + secs;
  }
  return null;
}

/**
 * Exports SubtitleCue[] to standard SRT format compatible with CapCut, Premiere, DaVinci, YouTube.
 */
export function exportToSrt(cues: SubtitleCue[]): string {
  const valid = cues.filter((c) => c.text.trim().length > 0);
  return valid
    .map((cue, idx) => {
      const start = Math.max(0, cue.start);
      const end = Math.max(start + 0.05, cue.end);
      return `${idx + 1}\r\n${formatSrtTime(start)} --> ${formatSrtTime(end)}\r\n${cue.text.trim()}`;
    })
    .join('\r\n\r\n')
    .concat(valid.length > 0 ? '\r\n' : '');
}

/**
 * Exports SubtitleCue[] to WebVTT format.
 */
export function exportToVtt(cues: SubtitleCue[]): string {
  const valid = cues.filter((c) => c.text.trim().length > 0);
  const body = valid
    .map((cue, idx) => {
      const start = Math.max(0, cue.start);
      const end = Math.max(start + 0.05, cue.end);
      return `${idx + 1}\n${formatVttTime(start)} --> ${formatVttTime(end)}\n${cue.text.trim()}`;
    })
    .join('\n\n');
  return valid.length > 0 ? `WEBVTT\n\n${body}\n` : 'WEBVTT\n';
}

export type TxtExportMode = 'lines' | 'paragraph' | 'timestamped';

/**
 * Exports SubtitleCue[] to plain text for social captions, scripts, or notes.
 */
export function exportToTxt(cues: SubtitleCue[], mode: TxtExportMode = 'lines'): string {
  const valid = cues.filter((c) => c.text.trim().length > 0);
  if (mode === 'paragraph') {
    return valid
      .map((c) => c.text.replace(/\r?\n/g, ' ').trim())
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
  }
  if (mode === 'timestamped') {
    return valid
      .map((c) => {
        const clean = c.text.replace(/\r?\n/g, ' ').trim();
        return `[${formatDisplayTime(c.start)}] ${clean}`;
      })
      .join('\n');
  }
  return valid.map((c) => c.text.replace(/\r?\n/g, ' ').trim()).join('\n');
}

/**
 * Exports SubtitleCue[] to structured JSON.
 */
export function exportToJson(cues: SubtitleCue[]): string {
  const payload = cues
    .filter((c) => c.text.trim().length > 0)
    .map((c, idx) => ({
      index: idx + 1,
      start: Number(Math.max(0, c.start).toFixed(3)),
      end: Number(Math.max(c.start + 0.05, c.end).toFixed(3)),
      text: c.text.trim(),
    }));
  return JSON.stringify(payload, null, 2);
}

/**
 * Parses an existing SRT or VTT string into SubtitleCue[].
 */
export function parseSubtitleFile(content: string): SubtitleCue[] {
  const cleaned = content.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const blocks = cleaned.split(/\n{2,}/);
  const cues: SubtitleCue[] = [];
  let counter = 1;

  for (const rawBlock of blocks) {
    const lines = rawBlock
      .split('\n')
      .map((l) => l.trimEnd())
      .filter((l, i, arr) => !(i === 0 && l.trim() === '') && !(i === arr.length - 1 && l.trim() === ''));

    if (lines.length === 0) continue;
    if (lines[0].trim().startsWith('WEBVTT') || lines[0].trim().startsWith('NOTE')) {
      continue;
    }

    const timeLineIdx = lines.findIndex((line) => line.includes('-->'));
    if (timeLineIdx === -1) continue;

    const timeLine = lines[timeLineIdx];
    const [rawStart, rawEndPart] = timeLine.split('-->');
    if (!rawStart || !rawEndPart) continue;

    // Strip VTT cue settings after end timestamp (e.g. "00:00:05.000 align:start")
    const rawEnd = rawEndPart.trim().split(/\s+/)[0];
    const start = parseTimestamp(rawStart);
    const end = parseTimestamp(rawEnd);
    if (start === null || end === null) continue;

    const text = lines
      .slice(timeLineIdx + 1)
      .join('\n')
      .replace(/<[^>]+>/g, '')
      .trim();

    if (!text) continue;

    cues.push({
      id: `cue-import-${counter++}`,
      start,
      end: Math.max(start + 0.1, end),
      text,
    });
  }

  return cues.sort((a, b) => a.start - b.start);
}

/**
 * Triggers a browser file download with optional UTF-8 BOM (helpful for older Windows apps).
 */
export function downloadTextFile(
  filename: string,
  content: string,
  mimeType = 'text/plain;charset=utf-8',
  includeBom = false,
): void {
  const payload = includeBom ? `\uFEFF${content}` : content;
  const blob = new Blob([payload], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function stripFileExtension(filename: string): string {
  return filename.replace(/\.[^/.]+$/, '') || 'captions';
}
