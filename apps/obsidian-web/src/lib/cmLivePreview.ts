import { RangeSetBuilder, StateField, type EditorState, type Extension } from '@codemirror/state';
import {
  Decoration,
  type DecorationSet,
  EditorView,
  ViewPlugin,
  type ViewUpdate,
  WidgetType,
} from '@codemirror/view';
import { parseWikilinkInner, sanitizeExternalUrl } from './wikilink';
import {
  findMarkdownTableBlocks,
  type ParsedMarkdownTable,
} from './markdownTable';
import { findMermaidBlocks } from './mermaidBlocks';

export interface BaseEmbedMountInfo {
  id: string;
  el: HTMLElement;
  targetPath: string;
  subpath?: string;
}

export interface MermaidMountInfo {
  id: string;
  el: HTMLElement;
  code: string;
}

export interface LivePreviewCallbacks {
  onWikilinkClick: (targetPath: string, newTab: boolean) => void;
  onMountBaseEmbed?: (info: BaseEmbedMountInfo) => void;
  onUnmountBaseEmbed?: (id: string) => void;
  onMountMermaid?: (info: MermaidMountInfo) => void;
  onUnmountMermaid?: (id: string) => void;
}

class CheckboxWidget extends WidgetType {
  constructor(
    private readonly statusChar: string,
    private readonly fromPos: number,
  ) {
    super();
  }

  eq(other: CheckboxWidget): boolean {
    return this.statusChar === other.statusChar && this.fromPos === other.fromPos;
  }

  toDOM(view: EditorView): HTMLElement {
    const btn = document.createElement('button');
    btn.type = 'button';
    const lower = this.statusChar.toLowerCase();
    const isChecked = lower === 'x';

    let cls = 'cm-lp-checkbox';
    let glyph = '';
    if (isChecked) {
      cls += ' cm-lp-checkbox-checked';
      glyph = '✓';
    } else if (this.statusChar === '/') {
      cls += ' cm-lp-checkbox-progress';
      glyph = '◐';
    } else if (this.statusChar === '>') {
      cls += ' cm-lp-checkbox-forward';
      glyph = '→';
    } else if (this.statusChar === '-') {
      cls += ' cm-lp-checkbox-cancel';
      glyph = '–';
    } else if (this.statusChar === '!') {
      cls += ' cm-lp-checkbox-important';
      glyph = '!';
    } else if (this.statusChar === '?') {
      cls += ' cm-lp-checkbox-question';
      glyph = '?';
    } else if (this.statusChar === 'i') {
      cls += ' cm-lp-checkbox-info';
      glyph = 'i';
    }

    btn.className = cls;
    btn.setAttribute('aria-pressed', String(isChecked));
    btn.setAttribute('aria-label', isChecked ? '완료됨' : `상태: ${this.statusChar}`);
    btn.textContent = glyph;
    btn.addEventListener('mousedown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const next = isChecked ? '[ ]' : '[x]';
      view.dispatch({
        changes: { from: this.fromPos, to: this.fromPos + 3, insert: next },
      });
    });
    return btn;
  }

  ignoreEvent(): boolean {
    return true;
  }
}

class BulletWidget extends WidgetType {
  eq(): boolean {
    return true;
  }

  toDOM(): HTMLElement {
    const span = document.createElement('span');
    span.className = 'cm-lp-bullet';
    span.textContent = '•';
    return span;
  }
}

class WikilinkWidget extends WidgetType {
  constructor(
    private readonly targetPath: string,
    private readonly alias: string,
    private readonly isEmbed: boolean,
    private readonly onClick: (targetPath: string, newTab: boolean) => void,
  ) {
    super();
  }

  eq(other: WikilinkWidget): boolean {
    return (
      this.targetPath === other.targetPath &&
      this.alias === other.alias &&
      this.isEmbed === other.isEmbed
    );
  }

  toDOM(): HTMLElement {
    const btn = document.createElement('span');
    btn.className = this.isEmbed ? 'cm-lp-embed-chip' : 'cm-lp-wikilink';
    btn.textContent = this.isEmbed ? `📎 ${this.alias}` : this.alias;
    btn.title = this.targetPath;
    btn.addEventListener('mousedown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.onClick(this.targetPath, e.metaKey || e.ctrlKey);
    });
    return btn;
  }

  ignoreEvent(): boolean {
    return true;
  }
}

class ExternalLinkWidget extends WidgetType {
  constructor(
    private readonly label: string,
    private readonly href: string,
  ) {
    super();
  }

  eq(other: ExternalLinkWidget): boolean {
    return this.label === other.label && this.href === other.href;
  }

  toDOM(): HTMLElement {
    const a = document.createElement('a');
    a.className = 'cm-lp-extlink';
    a.href = this.href;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.textContent = `${this.label} ↗`;
    a.addEventListener('mousedown', (e) => {
      e.stopPropagation();
    });
    return a;
  }

  ignoreEvent(): boolean {
    return true;
  }
}

interface RawDeco {
  from: number;
  to: number;
  isLine: boolean;
  deco: Decoration;
}

function buildLivePreviewDecorations(
  view: EditorView,
  callbacks: LivePreviewCallbacks,
): DecorationSet {
  const doc = view.state.doc;
  const activeLines = new Set<number>();
  for (const range of view.state.selection.ranges) {
    const startLine = doc.lineAt(range.from).number;
    const endLine = doc.lineAt(range.to).number;
    for (let l = startLine; l <= endLine; l++) {
      activeLines.add(l);
    }
  }

  const mermaidBlocks = findMermaidBlocks(doc.lines, (ln) => doc.line(ln).text);
  const hiddenMermaidLines = new Set<number>();
  for (const block of mermaidBlocks) {
    let cursorInside = false;
    for (const activeLn of activeLines) {
      if (activeLn >= block.startLine && activeLn <= block.endLine) {
        cursorInside = true;
        break;
      }
    }
    if (cursorInside) continue;
    for (let ln = block.startLine; ln <= block.endLine; ln++) hiddenMermaidLines.add(ln);
  }

  const decos: RawDeco[] = [];
  let inCodeFence = false;

  for (const { from, to } of view.visibleRanges) {
    // Check fence state above `from` lightly for accurate code blocks
    const firstLineNum = doc.lineAt(from).number;
    inCodeFence = false;
    for (let ln = 1; ln < firstLineNum; ln++) {
      if (/^\s*```/.test(doc.line(ln).text)) {
        inCodeFence = !inCodeFence;
      }
    }

    const lastLineNum = doc.lineAt(to).number;
    for (let ln = firstLineNum; ln <= lastLineNum; ln++) {
      const line = doc.line(ln);
      const text = line.text;

      if (hiddenMermaidLines.has(ln)) {
        if (/^\s*```/.test(text)) inCodeFence = !inCodeFence;
        continue;
      }

      if (/^\s*```/.test(text)) {
        inCodeFence = !inCodeFence;
        decos.push({
          from: line.from,
          to: line.from,
          isLine: true,
          deco: Decoration.line({ class: 'cm-lp-codefence' }),
        });
        continue;
      }

      if (inCodeFence) {
        decos.push({
          from: line.from,
          to: line.from,
          isLine: true,
          deco: Decoration.line({ class: 'cm-lp-codeblock' }),
        });
        continue;
      }

      const isActive = activeLines.has(ln);

      // Skip standalone `.base` embed lines when inactive (handled by block StateField)
      if (!isActive && STANDALONE_BASE_EMBED_RE.test(text)) {
        continue;
      }

      // Horizontal rule
      if (/^\s*(?:---|\*\*\*|___)\s*$/.test(text)) {
        decos.push({
          from: line.from,
          to: line.from,
          isLine: true,
          deco: Decoration.line({ class: isActive ? 'cm-lp-hr-active' : 'cm-lp-hr' }),
        });
        continue;
      }

      let contentOffset = 0;

      // Headings (H1..H6 color-coded per heading-title-colors.css)
      const headingMatch = text.match(/^(#{1,6})(\s+)/);
      if (headingMatch) {
        const level = Math.min(6, headingMatch[1].length);
        decos.push({
          from: line.from,
          to: line.from,
          isLine: true,
          deco: Decoration.line({ class: `cm-lp-h${level}` }),
        });
        contentOffset = Math.max(contentOffset, headingMatch[0].length);
        if (!isActive) {
          decos.push({
            from: line.from,
            to: line.from + headingMatch[0].length,
            isLine: false,
            deco: Decoration.replace({}),
          });
        } else {
          decos.push({
            from: line.from,
            to: line.from + headingMatch[1].length,
            isLine: false,
            deco: Decoration.mark({ class: 'cm-lp-syntax' }),
          });
        }
      }

      // Blockquote & Callouts
      const quoteMatch = text.match(/^(\s*>\s?)/);
      if (quoteMatch) {
        const isCalloutHeader = /^\s*>\s*\[![\w-]+\][+-]?/i.test(text);
        decos.push({
          from: line.from,
          to: line.from,
          isLine: true,
          deco: Decoration.line({
            class: isCalloutHeader ? 'cm-lp-callout-head' : 'cm-lp-quote',
          }),
        });
        contentOffset = Math.max(contentOffset, quoteMatch[0].length);
        if (!isActive) {
          decos.push({
            from: line.from,
            to: line.from + quoteMatch[0].length,
            isLine: false,
            deco: Decoration.replace({}),
          });
        }
      }

      // Task checkbox (`- [ ] `, `- [x] `, plus custom `[/]`, `[>]`, `[-]`, `[!]`, `[?]`, `[i]`)
      const taskMatch = text.match(/^(\s*[-*+]\s+)(\[([ xX/>\-!?i])\])(\s*)/);
      if (taskMatch) {
        const prefixLen = taskMatch[1].length;
        const statusChar = taskMatch[3];
        const checked = statusChar.toLowerCase() === 'x';
        const cancelled = statusChar === '-';
        const bracketStart = line.from + prefixLen;
        contentOffset = Math.max(contentOffset, prefixLen + 3);

        if (!isActive) {
          decos.push({
            from: line.from + (text.match(/^\s*/)?.[0].length ?? 0),
            to: bracketStart + 3,
            isLine: false,
            deco: Decoration.replace({
              widget: new CheckboxWidget(statusChar, bracketStart),
            }),
          });
          if ((checked || cancelled) && line.from + contentOffset < line.to) {
            decos.push({
              from: line.from + contentOffset,
              to: line.to,
              isLine: false,
              deco: Decoration.mark({
                class: cancelled ? 'cm-lp-task-cancel' : 'cm-lp-task-done',
              }),
            });
          }
        } else {
          decos.push({
            from: bracketStart,
            to: bracketStart + 3,
            isLine: false,
            deco: Decoration.mark({ class: 'cm-lp-syntax' }),
          });
        }
      } else {
        // Regular unordered bullet (`- ` or `* `)
        const bulletMatch = text.match(/^(\s*)([-*+])(\s+)/);
        if (bulletMatch && !isActive) {
          const indentLen = bulletMatch[1].length;
          contentOffset = Math.max(contentOffset, indentLen + 1);
          decos.push({
            from: line.from + indentLen,
            to: line.from + indentLen + 1,
            isLine: false,
            deco: Decoration.replace({ widget: new BulletWidget() }),
          });
        }
      }

      // Skip inline replacements on active cursor line so Korean IME & cursor feel 100% native
      if (isActive) continue;

      // Inline replacements: collect non-overlapping spans across the line
      const inlineMatches: Array<{
        start: number;
        end: number;
        apply: () => void;
      }> = [];

      const scanText = text.slice(contentOffset);

      // 1. Wikilinks `[[...]]` and embeds `![[...]]`
      for (const m of scanText.matchAll(/(!)?\[\[([^\]]+)\]\]/g)) {
        if (m.index === undefined) continue;
        const start = line.from + contentOffset + m.index;
        const end = start + m[0].length;
        const isEmbed = Boolean(m[1]);
        const parsed = parseWikilinkInner(m[2], isEmbed);
        inlineMatches.push({
          start,
          end,
          apply: () => {
            decos.push({
              from: start,
              to: end,
              isLine: false,
              deco: Decoration.replace({
                widget: new WikilinkWidget(
                  parsed.targetPath,
                  parsed.alias,
                  isEmbed,
                  callbacks.onWikilinkClick,
                ),
              }),
            });
          },
        });
      }

      // 2. External markdown links `[label](url)`
      for (const m of scanText.matchAll(/\[([^\]\n]+)\]\(([^)\s]+)\)/g)) {
        if (m.index === undefined) continue;
        const safeHref = sanitizeExternalUrl(m[2]);
        if (!safeHref) continue;
        const start = line.from + contentOffset + m.index;
        const end = start + m[0].length;
        inlineMatches.push({
          start,
          end,
          apply: () => {
            decos.push({
              from: start,
              to: end,
              isLine: false,
              deco: Decoration.replace({
                widget: new ExternalLinkWidget(m[1], safeHref),
              }),
            });
          },
        });
      }

      // 3. Inline code `` `code` ``
      for (const m of scanText.matchAll(/`([^`\n]+)`/g)) {
        if (m.index === undefined) continue;
        const start = line.from + contentOffset + m.index;
        const end = start + m[0].length;
        inlineMatches.push({
          start,
          end,
          apply: () => {
            decos.push({ from: start, to: start + 1, isLine: false, deco: Decoration.replace({}) });
            decos.push({
              from: start + 1,
              to: end - 1,
              isLine: false,
              deco: Decoration.mark({ class: 'cm-lp-code' }),
            });
            decos.push({ from: end - 1, to: end, isLine: false, deco: Decoration.replace({}) });
          },
        });
      }

      // 3.5. Highlight `==text==` (heading-title-colors.css warm yellow highlight)
      for (const m of scanText.matchAll(/==([^=\n]+)==/g)) {
        if (m.index === undefined) continue;
        const start = line.from + contentOffset + m.index;
        const end = start + m[0].length;
        inlineMatches.push({
          start,
          end,
          apply: () => {
            decos.push({ from: start, to: start + 2, isLine: false, deco: Decoration.replace({}) });
            decos.push({
              from: start + 2,
              to: end - 2,
              isLine: false,
              deco: Decoration.mark({ class: 'cm-lp-highlight' }),
            });
            decos.push({ from: end - 2, to: end, isLine: false, deco: Decoration.replace({}) });
          },
        });
      }

      // 4. Bold `**text**`
      for (const m of scanText.matchAll(/\*\*([^*\n]+)\*\*/g)) {
        if (m.index === undefined) continue;
        const start = line.from + contentOffset + m.index;
        const end = start + m[0].length;
        inlineMatches.push({
          start,
          end,
          apply: () => {
            decos.push({ from: start, to: start + 2, isLine: false, deco: Decoration.replace({}) });
            decos.push({
              from: start + 2,
              to: end - 2,
              isLine: false,
              deco: Decoration.mark({ class: 'cm-lp-strong' }),
            });
            decos.push({ from: end - 2, to: end, isLine: false, deco: Decoration.replace({}) });
          },
        });
      }

      // 5. Strikethrough `~~text~~`
      for (const m of scanText.matchAll(/~~([^~\n]+)~~/g)) {
        if (m.index === undefined) continue;
        const start = line.from + contentOffset + m.index;
        const end = start + m[0].length;
        inlineMatches.push({
          start,
          end,
          apply: () => {
            decos.push({ from: start, to: start + 2, isLine: false, deco: Decoration.replace({}) });
            decos.push({
              from: start + 2,
              to: end - 2,
              isLine: false,
              deco: Decoration.mark({ class: 'cm-lp-del' }),
            });
            decos.push({ from: end - 2, to: end, isLine: false, deco: Decoration.replace({}) });
          },
        });
      }

      inlineMatches.sort((a, b) => a.start - b.start || b.end - a.end);
      let cursorEnd = -1;
      for (const item of inlineMatches) {
        if (item.start < cursorEnd) continue;
        item.apply();
        cursorEnd = item.end;
      }
    }
  }

  decos.sort(
    (a, b) =>
      a.from - b.from ||
      (a.isLine === b.isLine ? 0 : a.isLine ? -1 : 1) ||
      a.to - b.to,
  );
  const builder = new RangeSetBuilder<Decoration>();
  for (const d of decos) {
    builder.add(d.from, d.to, d.deco);
  }
  return builder.finish();
}

class BaseEmbedWidget extends WidgetType {
  private readonly portalId: string;

  constructor(
    private readonly targetPath: string,
    private readonly subpath: string | undefined,
    private readonly lineNumber: number,
    private readonly onMount?: (info: BaseEmbedMountInfo) => void,
    private readonly onUnmount?: (id: string) => void,
  ) {
    super();
    this.portalId = `base-${this.lineNumber}-${this.targetPath}#${this.subpath ?? ''}`;
  }

  eq(other: BaseEmbedWidget): boolean {
    return (
      this.targetPath === other.targetPath &&
      this.subpath === other.subpath &&
      this.lineNumber === other.lineNumber
    );
  }

  toDOM(): HTMLElement {
    const wrap = document.createElement('div');
    wrap.className = 'cm-lp-base-embed';
    wrap.setAttribute('contenteditable', 'false');
    // Mount React portal into this container
    this.onMount?.({
      id: this.portalId,
      el: wrap,
      targetPath: this.targetPath,
      subpath: this.subpath,
    });
    return wrap;
  }

  destroy(): void {
    this.onUnmount?.(this.portalId);
  }

  ignoreEvent(): boolean {
    return true;
  }
}

class MermaidEmbedWidget extends WidgetType {
  private readonly portalId: string;

  constructor(
    private readonly code: string,
    private readonly startLine: number,
    private readonly onMount?: (info: MermaidMountInfo) => void,
    private readonly onUnmount?: (id: string) => void,
  ) {
    super();
    this.portalId = `mermaid-${this.startLine}-${this.code.length}`;
  }

  eq(other: MermaidEmbedWidget): boolean {
    return this.code === other.code && this.startLine === other.startLine;
  }

  toDOM(): HTMLElement {
    const wrap = document.createElement('div');
    wrap.className = 'cm-lp-mermaid-embed';
    wrap.setAttribute('contenteditable', 'false');
    this.onMount?.({
      id: this.portalId,
      el: wrap,
      code: this.code,
    });
    return wrap;
  }

  destroy(): void {
    this.onUnmount?.(this.portalId);
  }

  ignoreEvent(): boolean {
    return true;
  }
}

const STANDALONE_BASE_EMBED_RE = /^\s*!\[\[([^\]]+\.base(?:#[^\]|]+)?(?:\|[^\]]+)?)\]\]\s*$/;

const TABLE_CELL_INLINE_RE =
  /(<br\s*\/?>|`[^`]+`|\[\[[^\]]+\]\]|\[[^\]]+\]\([^)]+\)|==[^=\n]+==|\*\*[^*]+\*\*|~~[^~]+~~|\*[^*\s][^*]*\*)/gi;

function appendFormattedCellContent(
  parent: HTMLElement,
  rawText: string,
  onWikilinkClick: (targetPath: string, newTab: boolean) => void,
) {
  let lastIdx = 0;
  TABLE_CELL_INLINE_RE.lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = TABLE_CELL_INLINE_RE.exec(rawText)) !== null) {
    if (match.index > lastIdx) {
      parent.appendChild(document.createTextNode(rawText.slice(lastIdx, match.index)));
    }
    const token = match[0];

    if (/^<br\s*\/?>$/i.test(token)) {
      parent.appendChild(document.createElement('br'));
    } else if (token.startsWith('`') && token.endsWith('`')) {
      const code = document.createElement('code');
      code.className = 'cm-lp-code';
      code.textContent = token.slice(1, -1);
      parent.appendChild(code);
    } else if (token.startsWith('[[') && token.endsWith(']]')) {
      const parsed = parseWikilinkInner(token.slice(2, -2), false);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'cm-lp-wikilink';
      btn.textContent = parsed.alias;
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        onWikilinkClick(parsed.targetPath, e.metaKey || e.ctrlKey);
      });
      parent.appendChild(btn);
    } else if (token.startsWith('[') && token.includes('](') && token.endsWith(')')) {
      const sep = token.indexOf('](');
      const label = token.slice(1, sep);
      const rawUrl = token.slice(sep + 2, -1);
      const safe = sanitizeExternalUrl(rawUrl);
      if (safe) {
        const a = document.createElement('a');
        a.className = 'cm-lp-extlink';
        a.href = safe;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.textContent = `${label} ↗`;
        a.addEventListener('click', (e) => e.stopPropagation());
        parent.appendChild(a);
      } else {
        parent.appendChild(document.createTextNode(label));
      }
    } else if (token.startsWith('==') && token.endsWith('==')) {
      const mark = document.createElement('mark');
      mark.className = 'cm-lp-highlight';
      mark.textContent = token.slice(2, -2);
      parent.appendChild(mark);
    } else if (token.startsWith('**') && token.endsWith('**')) {
      const strong = document.createElement('strong');
      strong.className = 'cm-lp-strong';
      strong.textContent = token.slice(2, -2);
      parent.appendChild(strong);
    } else if (token.startsWith('~~') && token.endsWith('~~')) {
      const del = document.createElement('del');
      del.className = 'cm-lp-del';
      del.textContent = token.slice(2, -2);
      parent.appendChild(del);
    } else if (token.startsWith('*') && token.endsWith('*')) {
      const em = document.createElement('em');
      em.textContent = token.slice(1, -1);
      parent.appendChild(em);
    } else {
      parent.appendChild(document.createTextNode(token));
    }

    lastIdx = match.index + token.length;
  }

  if (lastIdx < rawText.length) {
    parent.appendChild(document.createTextNode(rawText.slice(lastIdx)));
  }
}

class MarkdownTableWidget extends WidgetType {
  private readonly signature: string;

  constructor(
    private readonly table: ParsedMarkdownTable,
    private readonly onWikilinkClick: (targetPath: string, newTab: boolean) => void,
  ) {
    super();
    this.signature = JSON.stringify([
      table.startLine,
      table.endLine,
      table.headers,
      table.alignments,
      table.rows,
    ]);
  }

  eq(other: MarkdownTableWidget): boolean {
    return this.signature === other.signature;
  }

  toDOM(view: EditorView): HTMLElement {
    const outer = document.createElement('div');
    outer.className = 'cm-lp-table-wrap';
    outer.setAttribute('contenteditable', 'false');

    const focusSourceLine = (lineNum: number) => {
      const clamped = Math.max(1, Math.min(lineNum, view.state.doc.lines));
      const pos = view.state.doc.line(clamped).from;
      view.dispatch({
        selection: { anchor: pos },
      });
      view.focus();
    };

    // Subtle header bar with row count + tap-to-edit button
    const bar = document.createElement('div');
    bar.className = 'cm-lp-table-bar';

    const meta = document.createElement('span');
    meta.className = 'cm-lp-table-meta';
    meta.textContent = `표 · ${this.table.rows.length}행`;

    const editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.className = 'cm-lp-table-edit-btn';
    editBtn.textContent = '편집';
    editBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      focusSourceLine(this.table.startLine);
    });

    bar.appendChild(meta);
    bar.appendChild(editBtn);
    outer.appendChild(bar);

    const scroller = document.createElement('div');
    scroller.className = 'cm-lp-table-scroll';
    scroller.addEventListener('touchstart', (e) => e.stopPropagation(), { passive: true });

    const tableEl = document.createElement('table');
    tableEl.className = 'cm-lp-table';

    const thead = document.createElement('thead');
    const headTr = document.createElement('tr');
    this.table.headers.forEach((cellText, ci) => {
      const th = document.createElement('th');
      th.style.textAlign = this.table.alignments[ci] ?? 'left';
      appendFormattedCellContent(th, cellText, this.onWikilinkClick);
      headTr.appendChild(th);
    });
    thead.appendChild(headTr);
    tableEl.appendChild(thead);

    const tbody = document.createElement('tbody');
    this.table.rows.forEach((rowCells, ri) => {
      const tr = document.createElement('tr');
      const sourceLine = this.table.startLine + 2 + ri;
      rowCells.forEach((cellText, ci) => {
        const td = document.createElement('td');
        td.style.textAlign = this.table.alignments[ci] ?? 'left';
        appendFormattedCellContent(td, cellText, this.onWikilinkClick);
        td.addEventListener('dblclick', (e) => {
          e.stopPropagation();
          focusSourceLine(sourceLine);
        });
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    });
    tableEl.appendChild(tbody);

    scroller.appendChild(tableEl);
    outer.appendChild(scroller);
    return outer;
  }

  ignoreEvent(): boolean {
    return true;
  }
}

interface PendingBlockWidget {
  from: number;
  to: number;
  deco: Decoration;
}

function buildBlockWidgetDecorations(
  state: EditorState,
  callbacks: LivePreviewCallbacks,
): DecorationSet {
  const doc = state.doc;
  const activeLines = new Set<number>();
  for (const range of state.selection.ranges) {
    const startLine = doc.lineAt(range.from).number;
    const endLine = doc.lineAt(range.to).number;
    for (let l = startLine; l <= endLine; l++) activeLines.add(l);
  }

  const widgets: PendingBlockWidget[] = [];

  // 1. Standalone `.base` embed blocks
  for (let ln = 1; ln <= doc.lines; ln++) {
    if (activeLines.has(ln)) continue;
    const line = doc.line(ln);
    const m = line.text.match(STANDALONE_BASE_EMBED_RE);
    if (!m) continue;
    const parsed = parseWikilinkInner(m[1], true);
    if (!parsed.targetPath.toLowerCase().endsWith('.base')) continue;
    widgets.push({
      from: line.from,
      to: line.to,
      deco: Decoration.replace({
        widget: new BaseEmbedWidget(
          parsed.targetPath,
          parsed.subpath,
          ln,
          callbacks.onMountBaseEmbed,
          callbacks.onUnmountBaseEmbed,
        ),
        block: true,
      }),
    });
  }

  // 2. Mermaid diagram fences
  const mermaidBlocks = findMermaidBlocks(doc.lines, (ln) => doc.line(ln).text);
  for (const block of mermaidBlocks) {
    let cursorInside = false;
    for (const activeLn of activeLines) {
      if (activeLn >= block.startLine && activeLn <= block.endLine) {
        cursorInside = true;
        break;
      }
    }
    if (cursorInside) continue;
    widgets.push({
      from: doc.line(block.startLine).from,
      to: doc.line(block.endLine).to,
      deco: Decoration.replace({
        widget: new MermaidEmbedWidget(
          block.code,
          block.startLine,
          callbacks.onMountMermaid,
          callbacks.onUnmountMermaid,
        ),
        block: true,
      }),
    });
  }

  // 3. GFM Markdown table blocks
  const tables = findMarkdownTableBlocks(doc.lines, (ln) => doc.line(ln).text);
  for (const tbl of tables) {
    let cursorInside = false;
    for (const activeLn of activeLines) {
      if (activeLn >= tbl.startLine && activeLn <= tbl.endLine) {
        cursorInside = true;
        break;
      }
    }
    if (cursorInside) continue;
    const from = doc.line(tbl.startLine).from;
    const to = doc.line(tbl.endLine).to;
    widgets.push({
      from,
      to,
      deco: Decoration.replace({
        widget: new MarkdownTableWidget(tbl, callbacks.onWikilinkClick),
        block: true,
      }),
    });
  }

  widgets.sort((a, b) => a.from - b.from || a.to - b.to);

  const builder = new RangeSetBuilder<Decoration>();
  let lastTo = -1;
  for (const w of widgets) {
    if (w.from < lastTo) continue;
    builder.add(w.from, w.to, w.deco);
    lastTo = w.to;
  }
  return builder.finish();
}

export function createLivePreviewExtension(callbacks: LivePreviewCallbacks): Extension {
  const blockWidgetField = StateField.define<DecorationSet>({
    create(state) {
      return buildBlockWidgetDecorations(state, callbacks);
    },
    update(prev, tr) {
      const state = tr.state;
      const touchesBlockLine = (s: EditorState) => {
        const mermaidBlocks = findMermaidBlocks(s.doc.lines, (ln) => s.doc.line(ln).text);
        for (const range of s.selection.ranges) {
          const startLine = s.doc.lineAt(range.from).number;
          const endLine = s.doc.lineAt(range.to).number;
          for (let ln = startLine; ln <= endLine; ln++) {
            const txt = s.doc.line(ln).text;
            if (txt.includes('|') || STANDALONE_BASE_EMBED_RE.test(txt) || /^\s*```/.test(txt)) {
              return true;
            }
            if (mermaidBlocks.some((block) => ln >= block.startLine && ln <= block.endLine)) {
              return true;
            }
          }
        }
        return false;
      };

      if (tr.docChanged) {
        if (
          tr.isUserEvent('input.type.compose') &&
          !touchesBlockLine(tr.startState) &&
          !touchesBlockLine(state)
        ) {
          return prev.map(tr.changes);
        }
        return buildBlockWidgetDecorations(state, callbacks);
      }
      if (tr.selection) {
        if (touchesBlockLine(tr.startState) || touchesBlockLine(state)) {
          return buildBlockWidgetDecorations(state, callbacks);
        }
      }
      return prev;
    },
    provide: (f) => EditorView.decorations.from(f),
  });

  const inlinePlugin = ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      lastActiveLineKey: string;
      constructor(view: EditorView) {
        this.decorations = buildLivePreviewDecorations(view, callbacks);
        this.lastActiveLineKey = this.computeActiveLineKey(view);
      }
      computeActiveLineKey(view: EditorView): string {
        const doc = view.state.doc;
        const headLine = doc.lineAt(view.state.selection.main.head).number;
        const anchorLine = doc.lineAt(view.state.selection.main.anchor).number;
        return `${anchorLine}:${headLine}`;
      }
      update(update: ViewUpdate) {
        const nextLineKey = this.computeActiveLineKey(update.view);
        // Protect Korean/CJK IME composition on Android: map decorations in place while
        // composing on the same line so DOM mutations never break composition or jerk scroll.
        if (
          update.view.composing &&
          !update.viewportChanged &&
          nextLineKey === this.lastActiveLineKey
        ) {
          if (update.docChanged) {
            this.decorations = this.decorations.map(update.changes);
          }
          return;
        }
        if (update.docChanged || update.selectionSet || update.viewportChanged) {
          this.lastActiveLineKey = nextLineKey;
          this.decorations = buildLivePreviewDecorations(update.view, callbacks);
        }
      }
    },
    {
      decorations: (v) => v.decorations,
    },
  );

  return [blockWidgetField, inlinePlugin];
}
