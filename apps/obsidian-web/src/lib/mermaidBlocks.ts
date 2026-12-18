export interface MermaidBlockRange {
  startLine: number;
  endLine: number;
  code: string;
}

const OPEN_RE = /^\s*```+\s*mermaid\b/i;
const CLOSE_RE = /^\s*```+\s*$/;

export function findMermaidBlocks(
  lineCount: number,
  getLine: (lineNumber: number) => string,
): MermaidBlockRange[] {
  const blocks: MermaidBlockRange[] = [];
  let ln = 1;
  while (ln <= lineCount) {
    const open = getLine(ln);
    if (!OPEN_RE.test(open)) {
      ln += 1;
      continue;
    }
    const startLine = ln;
    const body: string[] = [];
    ln += 1;
    let closed = false;
    while (ln <= lineCount) {
      const text = getLine(ln);
      if (CLOSE_RE.test(text)) {
        closed = true;
        break;
      }
      body.push(text);
      ln += 1;
    }
    if (closed) {
      blocks.push({
        startLine,
        endLine: ln,
        code: body.join('\n').trim(),
      });
    }
    ln += 1;
  }
  return blocks;
}
