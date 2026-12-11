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

export interface BaseEmbedMountInfo {
  id: string;
  el: HTMLElement;
  targetPath: string;
  subpath?: string;
}

export interface LivePreviewCallbacks {
  onWikilinkClick: (targetPath: string, newTab: boolean) => void;
  onMountBaseEmbed?: (info: BaseEmbedMountInfo) => void;
  onUnmountBaseEmbed?: (id: string) => void;
}

class CheckboxWidget extends WidgetType {
  constructor(
    private readonly checked: boolean,
    private readonly fromPos: number,
  ) {
    super();
  }

  eq(other: CheckboxWidget): boolean {
    return this.checked === other.checked && this.fromPos === other.fromPos;
  }

  toDOM(view: EditorView): HTMLElement {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = this.checked ? 'cm-lp-checkbox cm-lp-checkbox-checked' : 'cm-lp-checkbox';
    btn.setAttribute('aria-pressed', String(this.checked));
    btn.setAttribute('aria-label', this.checked ? '완료됨' : '미완료');
    btn.textContent = this.checked ? '✓' : '';
    btn.addEventListener('mousedown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const next = this.checked ? '[ ]' : '[x]';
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

      // Headings
      const headingMatch = text.match(/^(#{1,6})(\s+)/);
      if (headingMatch) {
        const level = Math.min(4, headingMatch[1].length);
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
        const isCalloutHeader = /^\s*>\s*\[!\w+\]/i.test(text);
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

      // Task checkbox (`- [ ] ` or `- [x] `) — interactive even on active line!
      const taskMatch = text.match(/^(\s*[-*+]\s+)(\[([ xX])\])(\s*)/);
      if (taskMatch) {
        const prefixLen = taskMatch[1].length;
        const checked = taskMatch[3].toLowerCase() === 'x';
        const bracketStart = line.from + prefixLen;
        contentOffset = Math.max(contentOffset, prefixLen + 3);

        if (!isActive) {
          decos.push({
            from: line.from + (text.match(/^\s*/)?.[0].length ?? 0),
            to: bracketStart + 3,
            isLine: false,
            deco: Decoration.replace({
              widget: new CheckboxWidget(checked, bracketStart),
            }),
          });
          if (checked && line.from + contentOffset < line.to) {
            decos.push({
              from: line.from + contentOffset,
              to: line.to,
              isLine: false,
              deco: Decoration.mark({ class: 'cm-lp-task-done' }),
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

const STANDALONE_BASE_EMBED_RE = /^\s*!\[\[([^\]]+\.base(?:#[^\]|]+)?(?:\|[^\]]+)?)\]\]\s*$/;

function buildBaseEmbedDecorations(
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

  const builder = new RangeSetBuilder<Decoration>();
  for (let ln = 1; ln <= doc.lines; ln++) {
    if (activeLines.has(ln)) continue;
    const line = doc.line(ln);
    const m = line.text.match(STANDALONE_BASE_EMBED_RE);
    if (!m) continue;
    const parsed = parseWikilinkInner(m[1], true);
    if (!parsed.targetPath.toLowerCase().endsWith('.base')) continue;
    builder.add(
      line.from,
      line.to,
      Decoration.replace({
        widget: new BaseEmbedWidget(
          parsed.targetPath,
          parsed.subpath,
          ln,
          callbacks.onMountBaseEmbed,
          callbacks.onUnmountBaseEmbed,
        ),
        block: true,
      }),
    );
  }
  return builder.finish();
}

export function createLivePreviewExtension(callbacks: LivePreviewCallbacks): Extension {
  const baseEmbedField = StateField.define<DecorationSet>({
    create(state) {
      return buildBaseEmbedDecorations(state, callbacks);
    },
    update(prev, tr) {
      const state = tr.state;
      if (tr.docChanged) {
        return buildBaseEmbedDecorations(state, callbacks);
      }
      if (tr.selection) {
        // Only rebuild block widgets when old or new selection touches a `.base` embed line
        const touchesBase = (s: EditorState) => {
          for (const range of s.selection.ranges) {
            const startLine = s.doc.lineAt(range.from).number;
            const endLine = s.doc.lineAt(range.to).number;
            for (let ln = startLine; ln <= endLine; ln++) {
              if (STANDALONE_BASE_EMBED_RE.test(s.doc.line(ln).text)) return true;
            }
          }
          return false;
        };
        if (touchesBase(tr.startState) || touchesBase(state)) {
          return buildBaseEmbedDecorations(state, callbacks);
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

  return [baseEmbedField, inlinePlugin];
}
