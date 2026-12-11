import { describe, expect, it } from 'vitest';
import {
  exportToSrt,
  exportToTxt,
  exportToVtt,
  formatSrtTime,
  parseSubtitleFile,
  parseTimestamp,
} from '../subtitleFormats';
import {
  buildCuesFromRawChunks,
  cleanCaptionPunctuation,
  findActiveCue,
  findAndReplaceInCues,
  mergeCueWithNext,
  shiftAllCues,
  splitCue,
} from '../subtitleEngine';
import { CHUNKING_PRESETS, type RawTranscriptChunk, type SubtitleCue } from '../../types';

const SAMPLE: RawTranscriptChunk[] = [
  {
    start: 0.2,
    end: 6.4,
    text: '안녕하세요, 오늘은 캡컷에서 바로 쓸 수 있는 자막 추출 워크플로우를 보여드릴게요.',
  },
  {
    start: 6.8,
    end: 8.1,
    text: '쇼츠용으로 짧게 끊습니다.',
  },
];

describe('subtitle formats', () => {
  it('formats SRT timestamps with a comma before milliseconds', () => {
    expect(formatSrtTime(0)).toBe('00:00:00,000');
    expect(formatSrtTime(83.45)).toBe('00:01:23,450');
    expect(formatSrtTime(3723.007)).toBe('01:02:03,007');
  });

  it('parses common timestamp shapes', () => {
    expect(parseTimestamp('00:01:23,450')).toBeCloseTo(83.45, 3);
    expect(parseTimestamp('00:01:23.450')).toBeCloseTo(83.45, 3);
    expect(parseTimestamp('01:23.5')).toBeCloseTo(83.5, 3);
    expect(parseTimestamp('12.5')).toBe(12.5);
    expect(parseTimestamp('nope')).toBeNull();
  });

  it('round-trips SRT and VTT cues', () => {
    const cues: SubtitleCue[] = [
      { id: 'a', start: 1.25, end: 3.5, text: '첫 줄\n둘째 줄' },
      { id: 'b', start: 4, end: 5.2, text: '다음 자막' },
    ];
    const fromSrt = parseSubtitleFile(exportToSrt(cues));
    expect(fromSrt).toHaveLength(2);
    expect(fromSrt[0].text).toBe('첫 줄\n둘째 줄');
    expect(fromSrt[0].start).toBeCloseTo(1.25, 2);
    expect(fromSrt[1].text).toBe('다음 자막');

    const fromVtt = parseSubtitleFile(exportToVtt(cues));
    expect(fromVtt[0].text).toBe('첫 줄\n둘째 줄');
    expect(fromVtt[1].end).toBeGreaterThan(fromVtt[1].start);
  });

  it('exports plain caption text in three layouts', () => {
    const cues: SubtitleCue[] = [
      { id: 'a', start: 1, end: 2, text: '안녕\n하세요' },
      { id: 'b', start: 65.2, end: 66, text: '캡컷' },
    ];
    expect(exportToTxt(cues, 'lines')).toBe('안녕 하세요\n캡컷');
    expect(exportToTxt(cues, 'paragraph')).toBe('안녕 하세요 캡컷');
    expect(exportToTxt(cues, 'timestamped')).toContain('캡컷');
    expect(exportToTxt(cues, 'timestamped')).toMatch(/\[01:05\.2\] 캡컷/);
  });
});

describe('caption chunking for CapCut', () => {
  it('breaks a long line into short single-line cues and drops commas', () => {
    const cues = buildCuesFromRawChunks(SAMPLE, {
      preset: 'shorts',
      ...CHUNKING_PRESETS.shorts.options,
    });
    expect(cues.length).toBeGreaterThan(2);
    for (const cue of cues) {
      for (const line of cue.text.split('\n')) {
        expect(line.length).toBeLessThanOrEqual(CHUNKING_PRESETS.shorts.options.maxCharsPerLine);
      }
      expect(cue.end).toBeGreaterThan(cue.start);
      expect(cue.text.includes(',')).toBe(false);
    }
    expect(cues[0].start).toBeGreaterThanOrEqual(0.2);
  });

  it('keeps the model segments when the raw preset is selected', () => {
    const cues = buildCuesFromRawChunks(SAMPLE, {
      preset: 'raw',
      maxCharsPerLine: 80,
      maxLines: 1,
      maxDurationSec: 30,
      stripPunctuation: false,
    });
    expect(cues).toHaveLength(2);
    expect(cues[0].text).toContain('안녕하세요');
  });

  it('strips caption punctuation without eating decimals', () => {
    expect(cleanCaptionPunctuation('3.5배, 정말 좋아요.')).toBe('3.5배 정말 좋아요');
  });

  it('shifts, splits, merges, and replaces cues', () => {
    const base = buildCuesFromRawChunks(SAMPLE, {
      preset: 'raw',
      maxCharsPerLine: 80,
      maxLines: 1,
      maxDurationSec: 30,
      stripPunctuation: false,
    });
    const shifted = shiftAllCues(base, 0.5);
    expect(shifted[0].start).toBeCloseTo(base[0].start + 0.5, 3);

    const clamped = shiftAllCues(base, -10);
    expect(clamped[0].start).toBe(0);

    const split = splitCue(base, base[0].id);
    expect(split).toHaveLength(base.length + 1);
    expect(split[0].text.length).toBeGreaterThan(0);
    expect(split[1].start).toBeGreaterThanOrEqual(split[0].start);

    const merged = mergeCueWithNext(split, split[0].id);
    expect(merged).toHaveLength(split.length - 1);
    expect(merged[0].text.includes(split[0].text.trim())).toBe(true);

    const replaced = findAndReplaceInCues(base, '캡컷', 'CapCut');
    expect(replaced.matchCount).toBe(1);
    expect(replaced.cues[0].text).toContain('CapCut');
  });

  it('highlights the next cue when the playhead sits on a shared boundary', () => {
    const cues: SubtitleCue[] = [
      { id: 'a', start: 0.2, end: 1, text: '앞' },
      { id: 'b', start: 1, end: 1.9, text: '뒤' },
    ];
    expect(findActiveCue(cues, 1)?.id).toBe('b');
    expect(findActiveCue(cues, 0.2)?.id).toBe('a');
    expect(findActiveCue(cues, 1.9)?.id).toBe('b');
  });
});
