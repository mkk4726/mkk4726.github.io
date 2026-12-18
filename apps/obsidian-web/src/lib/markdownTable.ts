export type TableAlign = 'left' | 'center' | 'right';

export interface ParsedMarkdownTable {
  startLine: number; // 1-based inclusive
  endLine: number; // 1-based inclusive
  headers: string[];
  alignments: TableAlign[];
  rows: string[][];
}

const DELIMITER_CELL_RE = /^:?-+:?$/;
const FENCE_RE = /^\s*(`{3,}|~{3,})/;

/**
 * Splits a GFM pipe table row into cells while preserving pipes inside:
 * - Obsidian wikilinks: `[[path/to/note|Display Alias]]`
 * - Inline code spans: `` `a | b` ``
 * - Escaped pipes: `\|`
 */
export function splitMarkdownTableRow(line: string): string[] {
  let trimmed = line.trim();
  if (trimmed.startsWith('|')) trimmed = trimmed.slice(1);
  if (trimmed.endsWith('|') && !trimmed.endsWith('\\|')) {
    trimmed = trimmed.slice(0, -1);
  }

  const cells: string[] = [];
  let buf = '';
  let inCode = false;
  let wikiDepth = 0;

  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    const next = trimmed[i + 1];

    if (ch === '\\' && next === '|') {
      buf += '|';
      i++;
      continue;
    }
    if (ch === '`') {
      inCode = !inCode;
      buf += ch;
      continue;
    }
    if (!inCode) {
      if (ch === '[' && next === '[') {
        wikiDepth++;
        buf += '[[';
        i++;
        continue;
      }
      if (ch === ']' && next === ']' && wikiDepth > 0) {
        wikiDepth--;
        buf += ']]';
        i++;
        continue;
      }
      if (ch === '|' && wikiDepth === 0) {
        cells.push(buf.trim());
        buf = '';
        continue;
      }
    }
    buf += ch;
  }
  cells.push(buf.trim());
  return cells;
}

export function parseTableDelimiterRow(line: string): TableAlign[] | null {
  if (!line.includes('|') && !line.trim().startsWith('-')) return null;
  const trimmed = line.trim();
  if (!trimmed.includes('-')) return null;
  // Must contain at least one pipe to distinguish from `---` horizontal rules
  if (!trimmed.includes('|')) return null;

  const rawCells = splitMarkdownTableRow(trimmed);
  if (rawCells.length === 0) return null;

  const alignments: TableAlign[] = [];
  for (const raw of rawCells) {
    const cell = raw.replace(/\s+/g, '');
    if (!DELIMITER_CELL_RE.test(cell)) return null;
    const left = cell.startsWith(':');
    const right = cell.endsWith(':');
    if (left && right) alignments.push('center');
    else if (right) alignments.push('right');
    else alignments.push('left');
  }
  return alignments;
}

/**
 * Scans document lines (1-based index via `getLine(ln)`) and extracts all GFM pipe tables
 * outside fenced code blocks.
 */
export function findMarkdownTableBlocks(
  lineCount: number,
  getLine: (lineNumber: number) => string,
): ParsedMarkdownTable[] {
  const tables: ParsedMarkdownTable[] = [];
  let openFence: string | null = null;

  let ln = 1;
  while (ln <= lineCount) {
    const text = getLine(ln);
    const fence = text.match(FENCE_RE)?.[1];
    if (fence) {
      if (openFence === null) openFence = fence;
      else if (fence[0] === openFence[0] && fence.length >= openFence.length) openFence = null;
      ln++;
      continue;
    }
    if (openFence !== null) {
      ln++;
      continue;
    }

    if (ln + 1 <= lineCount && text.includes('|')) {
      const nextText = getLine(ln + 1);
      const alignments = parseTableDelimiterRow(nextText);
      if (alignments) {
        const headers = splitMarkdownTableRow(text);
        if (headers.length > 0 && headers.length === alignments.length) {
          const rows: string[][] = [];
          let endLine = ln + 1;
          let scan = ln + 2;
          while (scan <= lineCount) {
            const rowText = getLine(scan);
            if (!rowText.trim() || FENCE_RE.test(rowText) || !rowText.includes('|')) {
              break;
            }
            const parsedRow = splitMarkdownTableRow(rowText);
            // Normalize cell count to header count
            while (parsedRow.length < headers.length) parsedRow.push('');
            rows.push(parsedRow.slice(0, headers.length));
            endLine = scan;
            scan++;
          }
          tables.push({
            startLine: ln,
            endLine,
            headers,
            alignments,
            rows,
          });
          ln = endLine + 1;
          continue;
        }
      }
    }
    ln++;
  }

  return tables;
}
