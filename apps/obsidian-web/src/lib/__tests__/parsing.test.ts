import { describe, expect, it } from 'vitest';
import { parseBaseYaml, runBaseQuery } from '../baseEngine';
import { formatDateISO } from '../dates';
import { parseFrontmatter, updateFrontmatterScalar } from '../frontmatter';
import { findMarkdownTableBlocks } from '../markdownTable';
import { resolveVaultTarget } from '../wikilink';
import type { CachedNote, TreeEntry } from '../../types';

function entry(path: string): TreeEntry {
  const lastSlash = path.lastIndexOf('/');
  const filename = path.slice(lastSlash + 1);
  const dot = filename.lastIndexOf('.');
  return {
    path,
    repoPath: path,
    sha: 'x',
    size: 1,
    folder: lastSlash >= 0 ? path.slice(0, lastSlash) : '',
    basename: dot > 0 ? filename.slice(0, dot) : filename,
    ext: dot > 0 ? filename.slice(dot + 1) : '',
  };
}

function tables(md: string) {
  const lines = md.split('\n');
  return findMarkdownTableBlocks(lines.length, (ln) => lines[ln - 1]);
}

describe('frontmatter edge cases', () => {
  it('replaces a block-list value without leaving orphaned list items', () => {
    const md = '---\n상태:\n  - Doing\n  - Waiting\n우선순위: 1\n---\nbody\n';
    const out = updateFrontmatterScalar(md, '상태', 'Done');
    expect(out).toBe('---\n상태: Done\n우선순위: 1\n---\nbody\n');
    expect(parseFrontmatter(out).frontmatter).toEqual({ 상태: 'Done', 우선순위: 1 });
  });

  it('also drops unindented `- item` list values', () => {
    const md = '---\ntags:\n- a\n- b\ntitle: x\n---\n';
    expect(updateFrontmatterScalar(md, 'tags', 'c')).toBe('---\ntags: c\ntitle: x\n---\n');
  });

  it('quotes values that YAML would otherwise reinterpret', () => {
    const out = updateFrontmatterScalar('---\na: 1\n---\n', 'a', '- not a list');
    expect(parseFrontmatter(out).frontmatter.a).toBe('- not a list');
  });

  it('recognizes an empty frontmatter block instead of prepending another one', () => {
    const md = '---\n---\nbody';
    const parsed = parseFrontmatter(md);
    expect(parsed.hasFrontmatter).toBe(true);
    expect(parsed.body).toBe('body');
    expect(updateFrontmatterScalar(md, '상태', 'Done')).toBe('---\n상태: Done\n---\nbody');
  });
});

describe('wikilink resolution with dotted names', () => {
  it('resolves note names that contain dots to their .md file', () => {
    const tree = [entry('a/Meeting v1.2.md'), entry('b/Meeting v1.2.md'), entry('x/report.pdf')];
    expect(resolveVaultTarget('b/Meeting v1.2', tree)?.path).toBe('b/Meeting v1.2.md');
    expect(resolveVaultTarget('Meeting v1.2', tree, 'b/today.md')?.path).toBe('b/Meeting v1.2.md');
    expect(resolveVaultTarget('report.pdf', tree)?.path).toBe('x/report.pdf');
  });
});

describe('markdownTable edge cases', () => {
  it('accepts single-dash delimiter cells', () => {
    const found = tables('| a | b |\n|-|:-:|\n| 1 | 2 |');
    expect(found).toHaveLength(1);
    expect(found[0].alignments).toEqual(['left', 'center']);
    expect(found[0].rows).toEqual([['1', '2']]);
  });

  it('ignores tables inside ~~~ fences and does not close on a different fence char', () => {
    const md = ['~~~', '| a | b |', '| --- | --- |', '```', '| c | d |', '| --- | --- |', '~~~', '| e | f |', '| --- | --- |'].join('\n');
    const found = tables(md);
    expect(found).toHaveLength(1);
    expect(found[0].headers).toEqual(['e', 'f']);
  });
});

describe('baseEngine fixes', () => {
  const note = (path: string, fm: Record<string, unknown>): CachedNote => ({
    path,
    content: '',
    remoteSha: '',
    syncedAt: 0,
    frontmatter: fm,
  });

  it('sorts numeric strings numerically', () => {
    const base = parseBaseYaml('views:\n  - type: table\n    name: t\n    sort:\n      - property: 우선순위\n        direction: ASC\n');
    const rows = runBaseQuery(base, base.views[0], [
      note('a.md', { 우선순위: '10' }),
      note('b.md', { 우선순위: '9' }),
      note('c.md', { 우선순위: 2 }),
    ]);
    expect(rows.map((r) => r.basename)).toEqual(['c', 'b', 'a']);
  });

  it('evaluates today() in the local timezone', () => {
    const today = formatDateISO(new Date(), 'auto');
    const base = parseBaseYaml(`filters: 'date(note.d) == today()'\n`);
    const rows = runBaseQuery(base, undefined, [note('t.md', { d: today }), note('y.md', { d: '2000-01-01' })]);
    expect(rows.map((r) => r.basename)).toEqual(['t']);
  });
});
