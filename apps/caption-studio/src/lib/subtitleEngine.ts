import type { ChunkingOptions, RawTranscriptChunk, SubtitleCue } from '../types';

let idSeq = 1;
export function nextCueId(): string {
  return `cue-${Date.now().toString(36)}-${idSeq++}`;
}

/**
 * Removes trailing or inline punctuation commonly omitted in Shorts/Reels/CapCut captions
 * while preserving decimal numbers (e.g. 3.5) and meaningful symbols like ? ! %.
 */
export function cleanCaptionPunctuation(text: string): string {
  return text
    .replace(/,\s*/g, ' ')
    .replace(/(?<!\d)\.(?!\d)/g, '')
    .replace(/[;:"“”‘’]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Splits a single line of text into balanced wrapped lines respecting maxCharsPerLine.
 * Works naturally for both Korean (eojeol spacing) and English words, and gracefully
 * splits long unspaced tokens (e.g. CJK without spaces).
 */
export function wrapTextToLines(text: string, maxCharsPerLine: number): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  if (clean.length <= maxCharsPerLine) return [clean];

  const words = clean.split(' ');
  const lines: string[] = [];
  let current = '';

  const pushLongWord = (word: string) => {
    for (let i = 0; i < word.length; i += maxCharsPerLine) {
      lines.push(word.slice(i, i + maxCharsPerLine));
    }
  };

  for (const word of words) {
    if (!current) {
      if (word.length > maxCharsPerLine) {
        pushLongWord(word);
      } else {
        current = word;
      }
      continue;
    }

    if (current.length + 1 + word.length <= maxCharsPerLine) {
      current = `${current} ${word}`;
    } else {
      lines.push(current);
      if (word.length > maxCharsPerLine) {
        current = '';
        pushLongWord(word);
      } else {
        current = word;
      }
    }
  }

  if (current) lines.push(current);
  return lines;
}

/**
 * Balances 2 lines so the top and bottom lines have similar visual length (looks much better on video).
 */
function balanceTwoLines(text: string, maxCharsPerLine: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxCharsPerLine) return clean;

  const words = clean.split(' ');
  if (words.length <= 1) {
    return wrapTextToLines(clean, maxCharsPerLine).slice(0, 2).join('\n');
  }

  let bestSplit = -1;
  let bestScore = Number.POSITIVE_INFINITY;

  for (let i = 1; i < words.length; i++) {
    const first = words.slice(0, i).join(' ');
    const second = words.slice(i).join(' ');
    if (first.length <= maxCharsPerLine && second.length <= maxCharsPerLine) {
      const diff = Math.abs(first.length - second.length);
      if (diff < bestScore) {
        bestScore = diff;
        bestSplit = i;
      }
    }
  }

  if (bestSplit !== -1) {
    return `${words.slice(0, bestSplit).join(' ')}\n${words.slice(bestSplit).join(' ')}`;
  }

  const wrapped = wrapTextToLines(clean, maxCharsPerLine);
  return wrapped.join('\n');
}

/**
 * Splits a text block into cue-sized strings respecting maxCharsPerCue, preferring
 * sentence boundaries first, then phrase boundaries (commas), then word boundaries.
 */
function splitTextIntoCueStrings(text: string, maxCharsPerCue: number): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  if (clean.length <= maxCharsPerCue) return [clean];

  // First split gently by sentence-ending punctuation if present
  const sentences = clean
    .split(/(?<=[.!?。！？])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const pieces: string[] = [];
  for (const sentence of sentences) {
    if (sentence.length <= maxCharsPerCue) {
      pieces.push(sentence);
      continue;
    }

    // Split by words into balanced groups under maxCharsPerCue
    const words = sentence.split(' ');
    const totalChunks = Math.max(2, Math.ceil(sentence.length / maxCharsPerCue));
    const targetLen = Math.min(maxCharsPerCue, Math.ceil(sentence.length / totalChunks) + 2);

    let buffer = '';
    for (const word of words) {
      if (!buffer) {
        if (word.length > maxCharsPerCue) {
          for (let i = 0; i < word.length; i += maxCharsPerCue) {
            pieces.push(word.slice(i, i + maxCharsPerCue));
          }
        } else {
          buffer = word;
        }
        continue;
      }

      const candidate = `${buffer} ${word}`;
      if (candidate.length <= targetLen || (candidate.length <= maxCharsPerCue && buffer.length < targetLen * 0.55)) {
        buffer = candidate;
      } else {
        pieces.push(buffer);
        if (word.length > maxCharsPerCue) {
          buffer = '';
          for (let i = 0; i < word.length; i += maxCharsPerCue) {
            pieces.push(word.slice(i, i + maxCharsPerCue));
          }
        } else {
          buffer = word;
        }
      }
    }
    if (buffer) pieces.push(buffer);
  }

  return pieces;
}

/**
 * Converts raw Whisper output chunks into clean, editor-ready SubtitleCues
 * according to the selected preset (CapCut Shorts, YouTube, Sentence, Raw, or Custom).
 */
export function buildCuesFromRawChunks(
  rawChunks: RawTranscriptChunk[],
  options: ChunkingOptions,
): SubtitleCue[] {
  const sanitized = rawChunks
    .map((c) => ({
      start: Math.max(0, Number.isFinite(c.start) ? c.start : 0),
      end: Math.max(0, Number.isFinite(c.end) ? c.end : 0),
      text: c.text.replace(/\s+/g, ' ').trim(),
    }))
    .filter((c) => c.text.length > 0)
    .map((c) => ({
      ...c,
      end: c.end > c.start ? c.end : c.start + Math.max(0.8, c.text.length * 0.08),
    }))
    .sort((a, b) => a.start - b.start);

  if (options.preset === 'raw') {
    return sanitized.map((c) => ({
      id: nextCueId(),
      start: round3(c.start),
      end: round3(c.end),
      text: options.stripPunctuation ? cleanCaptionPunctuation(c.text) : c.text,
    }));
  }

  const maxCharsPerCue = Math.max(6, options.maxCharsPerLine * options.maxLines);
  const maxDuration = Math.max(0.8, options.maxDurationSec);

  // Step 1: Merge ultra-tiny adjacent raw chunks (e.g., word-level chunks or <0.6s fragments)
  // that fit comfortably within maxCharsPerCue and maxDuration and have small gap (<0.35s).
  const mergedRaw: RawTranscriptChunk[] = [];
  for (const chunk of sanitized) {
    const prev = mergedRaw[mergedRaw.length - 1];
    if (prev) {
      const gap = chunk.start - prev.end;
      const combinedText = `${prev.text} ${chunk.text}`.trim();
      const combinedDuration = chunk.end - prev.start;
      const endsSentence = /[.!?。！？]$/.test(prev.text);

      if (
        !endsSentence &&
        gap >= -0.05 &&
        gap <= 0.35 &&
        combinedText.length <= maxCharsPerCue &&
        combinedDuration <= maxDuration
      ) {
        prev.text = combinedText;
        prev.end = Math.max(prev.end, chunk.end);
        continue;
      }
    }
    mergedRaw.push({ ...chunk });
  }

  // Step 2: Split oversized raw chunks into crisp cues with proportional character-weighted timestamps.
  const result: SubtitleCue[] = [];
  for (const chunk of mergedRaw) {
    const duration = Math.max(0.2, chunk.end - chunk.start);
    const byDurationMaxChars =
      duration > maxDuration
        ? Math.max(6, Math.floor(chunk.text.length / Math.ceil(duration / maxDuration)))
        : maxCharsPerCue;
    const effectiveMaxChars = Math.min(maxCharsPerCue, byDurationMaxChars);

    const segments = splitTextIntoCueStrings(chunk.text, effectiveMaxChars);
    if (segments.length === 0) continue;

    const weights = segments.map((s) => Math.max(1, s.replace(/\s+/g, '').length));
    const totalWeight = weights.reduce((a, b) => a + b, 0);

    let cursor = chunk.start;
    for (let i = 0; i < segments.length; i++) {
      const segDuration =
        i === segments.length - 1
          ? Math.max(0.15, chunk.end - cursor)
          : Math.max(0.15, (duration * weights[i]) / totalWeight);

      const segEnd = i === segments.length - 1 ? Math.max(cursor + 0.15, chunk.end) : cursor + segDuration;
      let formatted = options.stripPunctuation ? cleanCaptionPunctuation(segments[i]) : segments[i];
      if (options.maxLines === 2 && formatted.length > options.maxCharsPerLine) {
        formatted = balanceTwoLines(formatted, options.maxCharsPerLine);
      }

      if (formatted) {
        result.push({
          id: nextCueId(),
          start: round3(cursor),
          end: round3(segEnd),
          text: formatted,
        });
      }
      cursor = segEnd;
    }
  }

  return fixCueOverlaps(result);
}

/**
 * Ensures cues are strictly ordered and non-overlapping (essential for clean CapCut/Premiere SRT import).
 */
export function fixCueOverlaps(cues: SubtitleCue[]): SubtitleCue[] {
  const sorted = [...cues].sort((a, b) => a.start - b.start);
  return sorted.map((cue, idx) => {
    const start = Math.max(0, round3(cue.start));
    let end = Math.max(start + 0.1, round3(cue.end));
    const next = sorted[idx + 1];
    if (next && end >= next.start) {
      end = Math.max(start + 0.08, round3(next.start - 0.001));
    }
    return { ...cue, start, end };
  });
}

/**
 * Shifts all cues by deltaSeconds (e.g. +0.2 or -0.5), clamping start >= 0.
 */
export function shiftAllCues(cues: SubtitleCue[], deltaSeconds: number): SubtitleCue[] {
  if (!Number.isFinite(deltaSeconds) || deltaSeconds === 0) return cues;
  return cues.map((cue) => {
    const duration = Math.max(0.1, cue.end - cue.start);
    const nextStart = Math.max(0, round3(cue.start + deltaSeconds));
    const nextEnd = Math.max(nextStart + 0.1, round3(cue.end + deltaSeconds));
    return {
      ...cue,
      start: nextStart,
      end: nextStart === 0 && cue.start + deltaSeconds < 0 ? round3(duration) : nextEnd,
    };
  });
}

/**
 * Splits a single cue into two cues at its temporal midpoint and closest word boundary.
 */
export function splitCue(cues: SubtitleCue[], cueId: string): SubtitleCue[] {
  const idx = cues.findIndex((c) => c.id === cueId);
  if (idx === -1) return cues;
  const target = cues[idx];
  const flat = target.text.replace(/\s+/g, ' ').trim();
  const midTime = round3((target.start + target.end) / 2);

  let firstText = flat;
  let secondText = '';
  const words = flat.split(' ');
  if (words.length >= 2) {
    const half = Math.ceil(words.length / 2);
    firstText = words.slice(0, half).join(' ');
    secondText = words.slice(half).join(' ');
  } else if (flat.length >= 2) {
    const half = Math.ceil(flat.length / 2);
    firstText = flat.slice(0, half);
    secondText = flat.slice(half);
  }

  const firstCue: SubtitleCue = {
    ...target,
    end: Math.max(target.start + 0.1, midTime),
    text: firstText,
  };
  const secondCue: SubtitleCue = {
    id: nextCueId(),
    start: Math.max(target.start + 0.1, midTime),
    end: Math.max(midTime + 0.1, target.end),
    text: secondText || firstText,
  };

  const next = [...cues];
  next.splice(idx, 1, firstCue, secondCue);
  return next;
}

/**
 * Merges a cue with the immediately following cue.
 */
export function mergeCueWithNext(cues: SubtitleCue[], cueId: string): SubtitleCue[] {
  const idx = cues.findIndex((c) => c.id === cueId);
  if (idx === -1 || idx >= cues.length - 1) return cues;
  const current = cues[idx];
  const following = cues[idx + 1];

  const merged: SubtitleCue = {
    ...current,
    end: Math.max(current.end, following.end),
    text: `${current.text.trim()} ${following.text.trim()}`.replace(/\s+/g, ' ').trim(),
  };

  const next = [...cues];
  next.splice(idx, 2, merged);
  return next;
}

/**
 * Replaces all occurrences of `find` with `replace` across all cues.
 */
export function findAndReplaceInCues(
  cues: SubtitleCue[],
  find: string,
  replace: string,
  caseSensitive = false,
): { cues: SubtitleCue[]; matchCount: number } {
  if (!find) return { cues, matchCount: 0 };
  const escaped = find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(escaped, caseSensitive ? 'g' : 'gi');

  let matchCount = 0;
  const next = cues.map((cue) => {
    const matches = cue.text.match(regex);
    if (!matches) return cue;
    matchCount += matches.length;
    return {
      ...cue,
      text: cue.text.replace(regex, replace),
    };
  });

  return { cues: next, matchCount };
}

/**
 * Finds the active cue at a given playback time in seconds.
 */
export function findActiveCue(cues: SubtitleCue[], currentTime: number): SubtitleCue | null {
  for (let i = 0; i < cues.length; i++) {
    const cue = cues[i];
    const isLast = i === cues.length - 1;
    const withinEnd = isLast ? currentTime <= cue.end + 0.05 : currentTime < cue.end;
    if (currentTime >= cue.start && withinEnd) {
      return cue;
    }
  }
  return null;
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}
