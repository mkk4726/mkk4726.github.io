import React, { useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Compartment, EditorState } from '@codemirror/state';
import { EditorView, keymap, placeholder as cmPlaceholder } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, redo, undo } from '@codemirror/commands';
import { markdown } from '@codemirror/lang-markdown';
import { autocompletion, type CompletionContext } from '@codemirror/autocomplete';
import {
  Bold,
  CheckSquare,
  ChevronDown,
  Clock,
  Hash,
  Link2,
  Quote,
  Redo2,
  Save,
  Undo2,
} from 'lucide-react';
import type { TreeEntry } from '../types';
import {
  createLivePreviewExtension,
  type BaseEmbedMountInfo,
} from '../lib/cmLivePreview';
import type { BaseContextNote } from '../lib/baseEngine';
import { formatTimeHHMM } from '../lib/dates';
import { useVault } from '../hooks/useVault';
import { BaseView } from './BaseView';

export interface ObsidianEditorHandle {
  scrollToLine: (lineNumber: number) => void;
  insertText: (snippet: string) => void;
  focus: () => void;
}

interface ObsidianEditorProps {
  value: string;
  livePreview: boolean;
  keyboardOpen?: boolean;
  contextNote?: BaseContextNote;
  onChange: (next: string) => void;
  onSave: () => void;
  onWikilinkClick: (targetPath: string, newTab: boolean) => void;
  onCursorChange?: (info: { line: number; col: number }) => void;
  dirty: boolean;
  treeEntries: TreeEntry[];
}

export const ObsidianEditor = React.forwardRef<ObsidianEditorHandle, ObsidianEditorProps>(
  (
    {
      value,
      livePreview,
      keyboardOpen = false,
      contextNote,
      onChange,
      onSave,
      onWikilinkClick,
      onCursorChange,
      dirty,
      treeEntries,
    },
    ref,
  ) => {
    const { config } = useVault();
    const containerRef = useRef<HTMLDivElement | null>(null);
    const viewRef = useRef<EditorView | null>(null);
    const liveCompRef = useRef<Compartment>(new Compartment());
    const onChangeRef = useRef(onChange);
    const onSaveRef = useRef(onSave);
    const onWikilinkRef = useRef(onWikilinkClick);
    const onCursorRef = useRef(onCursorChange);
    const treeRef = useRef(treeEntries);

    const [basePortals, setBasePortals] = useState<Map<string, BaseEmbedMountInfo>>(
      () => new Map(),
    );

    const handleMountBase = useCallback((info: BaseEmbedMountInfo) => {
      setBasePortals((prev) => {
        const existing = prev.get(info.id);
        if (existing && existing.el === info.el) return prev;
        const next = new Map(prev);
        next.set(info.id, info);
        return next;
      });
    }, []);

    const handleUnmountBase = useCallback((id: string) => {
      setBasePortals((prev) => {
        if (!prev.has(id)) return prev;
        const next = new Map(prev);
        next.delete(id);
        return next;
      });
    }, []);

    onChangeRef.current = onChange;
    onSaveRef.current = onSave;
    onWikilinkRef.current = onWikilinkClick;
    onCursorRef.current = onCursorChange;
    treeRef.current = treeEntries;

    useImperativeHandle(ref, () => ({
      scrollToLine(lineNumber: number) {
        const view = viewRef.current;
        if (!view) return;
        const clamped = Math.max(1, Math.min(lineNumber, view.state.doc.lines));
        const line = view.state.doc.line(clamped);
        view.dispatch({
          selection: { anchor: line.from },
          effects: EditorView.scrollIntoView(line.from, { y: 'start', yMargin: 40 }),
        });
        view.focus();
      },
      insertText(snippet: string) {
        const view = viewRef.current;
        if (!view) return;
        const { from, to } = view.state.selection.main;
        view.dispatch({
          changes: { from, to, insert: snippet },
          selection: { anchor: from + snippet.length },
        });
        view.focus();
      },
      focus() {
        viewRef.current?.focus();
      },
    }));

    useEffect(() => {
      if (!containerRef.current) return;

      const wikilinkSource = (context: CompletionContext) => {
        const match = context.matchBefore(/\[\[[^\]\n]*$/);
        if (!match) return null;
        const query = match.text.slice(2).toLowerCase();
        const options = treeRef.current
          .filter((e) => e.ext === 'md' || e.ext === 'base')
          .filter(
            (e) =>
              !query ||
              e.basename.toLowerCase().includes(query) ||
              e.path.toLowerCase().includes(query),
          )
          .slice(0, 24)
          .map((e) => {
            const withoutExt = e.ext === 'md' ? e.path.replace(/\.md$/i, '') : e.path;
            return {
              label: e.basename,
              detail: e.folder || '/',
              apply: `[[${withoutExt}|${e.basename}]]`,
            };
          });

        return {
          from: match.from,
          options,
          filter: false,
        };
      };

      const editorTheme = EditorView.theme({
        '&': {
          backgroundColor: 'transparent',
          color: 'var(--ink)',
          fontSize: '16px',
          lineHeight: '1.75',
          minHeight: '320px',
          width: '100%',
          maxWidth: '100%',
        },
        '.cm-scroller': {
          fontFamily: '"Noto Sans KR", "Apple SD Gothic Neo", system-ui, sans-serif',
          overflowX: 'hidden',
          width: '100%',
          maxWidth: '100%',
        },
        '.cm-content': {
          padding: '4px 0 120px',
          caretColor: 'var(--accent)',
          width: '100%',
          maxWidth: '100%',
          minWidth: '0',
        },
        '.cm-line': {
          padding: '1px 2px',
        },
        '&.cm-focused': {
          outline: 'none',
        },
        '.cm-selectionBackground, ::selection': {
          backgroundColor: 'var(--accent-soft) !important',
        },
        '.cm-tooltip-autocomplete': {
          backgroundColor: 'var(--surface)',
          border: '1px solid var(--border)',
          borderRadius: '10px',
          boxShadow: '0 12px 32px rgba(0,0,0,0.2)',
          overflow: 'hidden',
          zIndex: '60',
        },
        '.cm-tooltip-autocomplete ul li': {
          padding: '6px 10px',
          fontSize: '13px',
        },
        '.cm-tooltip-autocomplete ul li[aria-selected]': {
          backgroundColor: 'var(--accent-soft)',
          color: 'var(--ink)',
        },
      });

      const liveExt = createLivePreviewExtension({
        onWikilinkClick: (target, newTab) => onWikilinkRef.current(target, newTab),
        onMountBaseEmbed: handleMountBase,
        onUnmountBaseEmbed: handleUnmountBase,
      });

      const state = EditorState.create({
        doc: value,
        extensions: [
          history(),
          markdown(),
          EditorView.lineWrapping,
          cmPlaceholder('여기를 탭해서 바로 작성하세요...'),
          autocompletion({ override: [wikilinkSource] }),
          liveCompRef.current.of(livePreview ? liveExt : []),
          editorTheme,
          keymap.of([
            {
              key: 'Mod-s',
              run: () => {
                onSaveRef.current();
                return true;
              },
            },
            ...defaultKeymap,
            ...historyKeymap,
          ]),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) {
              onChangeRef.current(update.state.doc.toString());
            }
            if (update.selectionSet && onCursorRef.current) {
              const head = update.state.selection.main.head;
              const line = update.state.doc.lineAt(head);
              onCursorRef.current({ line: line.number, col: head - line.from + 1 });
            }
          }),
        ],
      });

      const view = new EditorView({
        state,
        parent: containerRef.current,
      });
      viewRef.current = view;

      return () => {
        view.destroy();
        viewRef.current = null;
        setBasePortals(new Map());
      };
    }, [handleMountBase, handleUnmountBase]);

    // Toggle Live Preview vs Source Mode dynamically without recreating editor
    useEffect(() => {
      const view = viewRef.current;
      if (!view) return;
      if (!livePreview) {
        setBasePortals(new Map());
      }
      const liveExt = createLivePreviewExtension({
        onWikilinkClick: (target, newTab) => onWikilinkRef.current(target, newTab),
        onMountBaseEmbed: handleMountBase,
        onUnmountBaseEmbed: handleUnmountBase,
      });
      view.dispatch({
        effects: liveCompRef.current.reconfigure(livePreview ? liveExt : []),
      });
    }, [livePreview, handleMountBase, handleUnmountBase]);

    // Sync external value changes (note switch / auto-merge / template insert) without snapping scroll
    useEffect(() => {
      const view = viewRef.current;
      if (!view) return;
      const current = view.state.doc.toString();
      if (current !== value) {
        const scroller = containerRef.current?.closest(
          '[id^="pane-scroll-"]',
        ) as HTMLElement | null;
        const prevScrollTop = scroller?.scrollTop ?? null;
        const prevAnchor = Math.min(view.state.selection.main.anchor, value.length);
        view.dispatch({
          changes: { from: 0, to: current.length, insert: value },
          selection: { anchor: prevAnchor },
          scrollIntoView: false,
        });
        if (scroller && prevScrollTop !== null && prevScrollTop > 0) {
          requestAnimationFrame(() => {
            scroller.scrollTop = prevScrollTop;
          });
        }
      }
    }, [value]);

    const insertAtCursor = (snippet: string, wrapEnd?: string) => {
      const view = viewRef.current;
      if (!view) return;
      const { from, to } = view.state.selection.main;
      if (wrapEnd) {
        const selected = view.state.sliceDoc(from, to);
        const inserted = `${snippet}${selected}${wrapEnd}`;
        view.dispatch({
          changes: { from, to, insert: inserted },
          selection: { anchor: from + snippet.length + selected.length },
        });
      } else {
        view.dispatch({
          changes: { from, to, insert: snippet },
          selection: { anchor: from + snippet.length },
        });
      }
      view.focus();
    };

    return (
      <div className="flex min-w-0 max-w-full flex-col">
        <div ref={containerRef} className="obsidian-cm-host min-w-0 max-w-full" />

        {/* Live React Portals for inline `![[...base#View]]` blocks inside CodeMirror */}
        {Array.from(basePortals.values()).map((slot) =>
          createPortal(
            <BaseView
              basePath={slot.targetPath}
              initialViewName={slot.subpath}
              contextNote={contextNote}
              embedded
            />,
            slot.el,
            slot.id,
          ),
        )}

        {/* Android Keyboard-Docked Obsidian Formatting Bar */}
        <div
          className={`sticky z-20 mt-2 flex items-center justify-between gap-1 overflow-x-auto border border-[var(--border)] bg-[var(--surface)]/95 px-2 py-1.5 shadow-md backdrop-blur ${
            keyboardOpen ? 'bottom-0 -mx-4 rounded-none border-x-0' : 'bottom-2 rounded-2xl'
          }`}
        >
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                insertAtCursor('- [ ] ');
              }}
              className="rounded-lg p-2 text-[var(--muted)] active:bg-[var(--surface-subtle)] active:text-[var(--ink)]"
              title="체크박스 (- [ ])"
            >
              <CheckSquare className="h-4 w-4" />
            </button>
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                insertAtCursor('[[');
              }}
              className="rounded-lg p-2 text-[var(--muted)] active:bg-[var(--surface-subtle)] active:text-[var(--ink)]"
              title="위키링크 ([[)"
            >
              <Link2 className="h-4 w-4" />
            </button>
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                insertAtCursor('**', '**');
              }}
              className="rounded-lg p-2 text-[var(--muted)] active:bg-[var(--surface-subtle)] active:text-[var(--ink)]"
              title="굵게 (**)"
            >
              <Bold className="h-4 w-4" />
            </button>
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                insertAtCursor('## ');
              }}
              className="rounded-lg p-2 text-[var(--muted)] active:bg-[var(--surface-subtle)] active:text-[var(--ink)]"
              title="제목 (##)"
            >
              <Hash className="h-4 w-4" />
            </button>
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                insertAtCursor('> ');
              }}
              className="rounded-lg p-2 text-[var(--muted)] active:bg-[var(--surface-subtle)] active:text-[var(--ink)]"
              title="인용 (>)"
            >
              <Quote className="h-4 w-4" />
            </button>
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                insertAtCursor(`- ${formatTimeHHMM(new Date(), config.timezone)} `);
              }}
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 font-mono text-[11px] font-medium text-[var(--muted)] active:bg-[var(--surface-subtle)] active:text-[var(--ink)]"
              title="현재 시각 스탬프"
            >
              <Clock className="h-3.5 w-3.5" />
              HH:mm
            </button>
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                if (viewRef.current) undo(viewRef.current);
              }}
              className="rounded-lg p-2 text-[var(--muted)] active:bg-[var(--surface-subtle)] active:text-[var(--ink)]"
              title="실행 취소"
            >
              <Undo2 className="h-4 w-4" />
            </button>
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                if (viewRef.current) redo(viewRef.current);
              }}
              className="rounded-lg p-2 text-[var(--muted)] active:bg-[var(--surface-subtle)] active:text-[var(--ink)]"
              title="다시 실행"
            >
              <Redo2 className="h-4 w-4" />
            </button>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {keyboardOpen && (
              <button
                type="button"
                onClick={() => viewRef.current?.contentDOM.blur()}
                className="rounded-lg p-2 text-[var(--muted)] active:bg-[var(--surface-subtle)]"
                aria-label="키보드 닫기"
              >
                <ChevronDown className="h-4 w-4" />
              </button>
            )}
            <button
              type="button"
              onClick={onSave}
              disabled={!dirty}
              className={`inline-flex shrink-0 items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors ${
                dirty
                  ? 'bg-[var(--accent)] text-white'
                  : 'bg-[var(--surface-subtle)] text-[var(--muted)]'
              }`}
            >
              <Save className="h-3.5 w-3.5" />
              {dirty ? '저장' : '저장됨'}
            </button>
          </div>
        </div>
      </div>
    );
  },
);
ObsidianEditor.displayName = 'ObsidianEditor';
