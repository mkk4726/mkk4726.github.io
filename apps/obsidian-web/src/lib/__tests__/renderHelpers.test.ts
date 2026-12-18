import { describe, expect, it } from 'vitest';
import { calloutTone, parseCalloutHeader } from '../callout';
import { findMermaidBlocks } from '../mermaidBlocks';
import { buildSampleVault } from '../sampleVault';
import { parseBaseYaml } from '../baseEngine';

describe('callout headers', () => {
  it('parses plain, foldable, and titled callouts', () => {
    expect(parseCalloutHeader('[!note]')).toEqual({
      kind: 'note',
      fold: 'none',
      title: 'NOTE',
    });
    expect(parseCalloutHeader('[!tip]- 접힌 팁')).toEqual({
      kind: 'tip',
      fold: 'collapsed',
      title: '접힌 팁',
    });
    expect(parseCalloutHeader('[!warning]+ 펼친 경고')).toEqual({
      kind: 'warning',
      fold: 'open',
      title: '펼친 경고',
    });
    expect(parseCalloutHeader('그냥 인용')).toBeNull();
  });

  it('maps callout kinds to tones', () => {
    expect(calloutTone('danger')).toBe('warning');
    expect(calloutTone('success')).toBe('tip');
    expect(calloutTone('quote')).toBe('note');
    expect(calloutTone('info')).toBe('info');
  });
});

describe('mermaid fences', () => {
  it('finds closed mermaid blocks and ignores other fences', () => {
    const md = ['```js', 'console.log(1)', '```', '```mermaid', 'flowchart LR', '  A --> B', '```'].join(
      '\n',
    );
    const lines = md.split('\n');
    const blocks = findMermaidBlocks(lines.length, (ln) => lines[ln - 1]);
    expect(blocks).toHaveLength(1);
    expect(blocks[0].startLine).toBe(4);
    expect(blocks[0].endLine).toBe(7);
    expect(blocks[0].code).toBe('flowchart LR\n  A --> B');
  });
});

describe('sample vault bases', () => {
  it('includes the daily-note base files and matching views', () => {
    const sample = buildSampleVault();
    const goals = sample.notes['일상과 목표/목표.base'];
    const tasks = sample.notes['일상과 목표/할 일/날짜별 할 일.base'];
    expect(goals).toBeTruthy();
    expect(tasks).toBeTruthy();
    expect(parseBaseYaml(goals.content).views.some((v) => v.name === '오늘 걸린 목표')).toBe(true);
    expect(parseBaseYaml(tasks.content).views.some((v) => v.name === '북극성별 보드')).toBe(true);
    expect(sample.notes['일상과 목표/목표/영국여행.md']).toBeTruthy();
  });
});
