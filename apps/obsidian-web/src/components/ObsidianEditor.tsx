import React, { useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Compartment, EditorState } from '@codemirror/state';
import { EditorView, keymap, placeholder as cmPlaceholder } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, redo, undo } from '@codemirror/commands';
import { markdown } from '@codemirror/lang-markdown';
import { autocompletion, type CompletionContext } from '@codemirror/autocomplete';
import type { TreeEntry } from '../types';
import {
  createLivePreviewExtension,
  type BaseEmbedMountInfo,
  type MermaidMountInfo,
} from '../lib/cmLivePreview';
import type { BaseContextNote } from '../lib/baseEngine';
import { BaseView } from './BaseView';
import { MermaidBlock } from './MermaidBlock';

export interface ObsidianEditorHandle {
  scrollToLine: (lineNumber: number) => void;
  insertText: (snippet: string, wrapEnd?: string) => void;
  undo: () => void;
  redo: () => void;
  focus: () => void;
  blur: () => void;
  flushPendingChange: () => string | null;
}

interface ObsidianEditorProps {
  value: string;
  livePreview: boolean;
  keyboardOpen?: boolean;
  contextNote?: BaseContextNote;
  onChange: (next: string) => void;
  onSave: () => void;
  onWikilinkClick: (targetPath: string, newTab: boolean) => void;
  onFocusChange?: (focused: boolean) => void;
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
      onFocusChange,
      treeEntries,
    },
    ref,
  ) => {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const viewRef = useRef<EditorView | null>(null);
    const liveCompRef = useRef<Compartment>(new Compartment());
    const onChangeRef = useRef(onChange);
    const onSaveRef = useRef(onSave);
    const onWikilinkRef = useRef(onWikilinkClick);
    const onFocusChangeRef = useRef(onFocusChange);
    const treeRef = useRef(treeEntries);

    const lastEmittedValueRef = useRef<string>(value);
    const emitTimerRef = useRef<number | null>(null);
    const prevKeyboardOpenRef = useRef<boolean>(keyboardOpen);

    const [basePortals, setBasePortals] = useState<Map<string, BaseEmbedMountInfo>>(
      () => new Map(),
    );
    const [mermaidPortals, setMermaidPortals] = useState<Map<string, MermaidMountInfo>>(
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

    const handleMountMermaid = useCallback((info: MermaidMountInfo) => {
      setMermaidPortals((prev) => {
        const existing = prev.get(info.id);
        if (existing && existing.el === info.el && existing.code === info.code) return prev;
        const next = new Map(prev);
        next.set(info.id, info);
        return next;
      });
    }, []);

    const handleUnmountMermaid = useCallback((id: string) => {
      setMermaidPortals((prev) => {
        if (!prev.has(id)) return prev;
        const next = new Map(prev);
        next.delete(id);
        return next;
      });
    }, []);

    onChangeRef.current = onChange;
    onSaveRef.current = onSave;
    onWikilinkRef.current = onWikilinkClick;
    onFocusChangeRef.current = onFocusChange;
    treeRef.current = treeEntries;

    const flushDocToReact = useCallback((): string | null => {
      if (emitTimerRef.current !== null) {
        window.clearTimeout(emitTimerRef.current);
        emitTimerRef.current = null;
      }
      const view = viewRef.current;
      if (!view) return null;
      const docStr = view.state.doc.toString();
      if (docStr !== lastEmittedValueRef.current) {
        lastEmittedValueRef.current = docStr;
        onChangeRef.current(docStr);
      }
      return docStr;
    }, []);

    /**
     * Mobile typewriter caret keeper:
     * Only scrolls the pane if the soft keyboard actually obscured the active caret
     * (or pushed it above the header). If the caret is already comfortably visible,
     * does NOT move the screen at all!
     */
    const ensureCaretVisible = useCallback(() => {
      const view = viewRef.current;
      if (!view || !view.hasFocus) return;
      const scroller = containerRef.current?.closest(
        '[id^="pane-scroll-"]',
      ) as HTMLElement | null;
      if (!scroller) return;

      const head = view.state.selection.main.head;
      const coords = view.coordsAtPos(head);
      if (!coords) return;

      const rect = scroller.getBoundingClientRect();
      const topSafe = rect.top + 36;
      const bottomSafe = rect.bottom - 56;

      if (coords.top >= topSafe && coords.bottom <= bottomSafe) {
        return;
      }

      // Gently position caret in the comfortable middle-upper band (~42% from pane top)
      const desiredY = rect.top + rect.height * 0.42;
      const delta = coords.top - desiredY;
      scroller.scrollTo({
        top: Math.max(0, scroller.scrollTop + delta),
        behavior: 'smooth',
      });
    }, []);

    useImperativeHandle(ref, () => ({
      scrollToLine(lineNumber: number) {
        const view = viewRef.current;
        if (!view) return;
        const clamped = Math.max(1, Math.min(lineNumber, view.state.doc.lines));
        const line = view.state.doc.line(clamped);
        view.dispatch({
          selection: { anchor: line.from },
          effects: EditorView.scrollIntoView(line.from, { y: 'start', yMargin: 48 }),
        });
        view.focus();
      },
      insertText(snippet: string, wrapEnd?: string) {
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
      },
      undo() {
        if (viewRef.current) {
          undo(viewRef.current);
          viewRef.current.focus();
        }
      },
      redo() {
        if (viewRef.current) {
          redo(viewRef.current);
          viewRef.current.focus();
        }
      },
      focus() {
        viewRef.current?.focus();
      },
      blur() {
        flushDocToReact();
        viewRef.current?.contentDOM.blur();
      },
      flushPendingChange() {
        return flushDocToReact();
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
          padding: '4px 0 42vh',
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
        onMountMermaid: handleMountMermaid,
        onUnmountMermaid: handleUnmountMermaid,
      });

      const state = EditorState.create({
        doc: value,
        extensions: [
          history(),
          markdown(),
          EditorView.lineWrapping,
          EditorView.scrollMargins.of(() => ({ top: 48, bottom: 88 })),
          cmPlaceholder('여기를 탭해서 바로 작성하세요...'),
          autocompletion({ override: [wikilinkSource] }),
          liveCompRef.current.of(livePreview ? liveExt : []),
          editorTheme,
          keymap.of([
            {
              key: 'Mod-s',
              run: () => {
                flushDocToReact();
                onSaveRef.current();
                return true;
              },
            },
            ...defaultKeymap,
            ...historyKeymap,
          ]),
          EditorView.domEventHandlers({
            focus: () => {
              onFocusChangeRef.current?.(true);
            },
            blur: () => {
              flushDocToReact();
              onFocusChangeRef.current?.(false);
            },
            compositionend: () => {
              // Flush committed Korean/CJK word cleanly once IME composition finishes
              window.setTimeout(() => flushDocToReact(), 0);
            },
          }),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) {
              // Coalesce React draft updates at 120ms so CodeMirror types at native 60fps
              // with zero React re-renders per Korean jamo keystroke.
              if (emitTimerRef.current !== null) {
                window.clearTimeout(emitTimerRef.current);
              }
              emitTimerRef.current = window.setTimeout(() => {
                emitTimerRef.current = null;
                const docStr = update.view.state.doc.toString();
                if (docStr !== lastEmittedValueRef.current) {
                  lastEmittedValueRef.current = docStr;
                  onChangeRef.current(docStr);
                }
              }, 120);
            }
          }),
        ],
      });

      const view = new EditorView({
        state,
        parent: containerRef.current,
      });
      viewRef.current = view;
      lastEmittedValueRef.current = value;

      return () => {
        if (emitTimerRef.current !== null) {
          window.clearTimeout(emitTimerRef.current);
          emitTimerRef.current = null;
        }
        onFocusChangeRef.current?.(false);
        view.destroy();
        viewRef.current = null;
        setBasePortals(new Map());
        setMermaidPortals(new Map());
      };
    }, [handleMountBase, handleUnmountBase, handleMountMermaid, handleUnmountMermaid, flushDocToReact]);

    // Toggle Live Preview vs Source Mode dynamically without recreating editor
    useEffect(() => {
      const view = viewRef.current;
      if (!view) return;
      if (!livePreview) {
        setBasePortals(new Map());
        setMermaidPortals(new Map());
      }
      const liveExt = createLivePreviewExtension({
        onWikilinkClick: (target, newTab) => onWikilinkRef.current(target, newTab),
        onMountBaseEmbed: handleMountBase,
        onUnmountBaseEmbed: handleUnmountBase,
        onMountMermaid: handleMountMermaid,
        onUnmountMermaid: handleUnmountMermaid,
      });
      view.dispatch({
        effects: liveCompRef.current.reconfigure(livePreview ? liveExt : []),
      });
    }, [livePreview, handleMountBase, handleUnmountBase, handleMountMermaid, handleUnmountMermaid]);

    // Gently keep caret visible ONLY when Android keyboard finishes sliding open and covers caret
    useEffect(() => {
      const wasOpen = prevKeyboardOpenRef.current;
      prevKeyboardOpenRef.current = keyboardOpen;
      if (!wasOpen && keyboardOpen) {
        const timer = window.setTimeout(() => {
          ensureCaretVisible();
        }, 120);
        return () => window.clearTimeout(timer);
      }
    }, [keyboardOpen, ensureCaretVisible]);

    // Sync external value changes (note switch / auto-merge / template insert) without snapping scroll
    useEffect(() => {
      const view = viewRef.current;
      if (!view) return;
      // Never echo back our own emitted typing state into CodeMirror
      if (value === lastEmittedValueRef.current) return;

      const current = view.state.doc.toString();
      lastEmittedValueRef.current = value;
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

        {Array.from(mermaidPortals.values()).map((slot) =>
          createPortal(<MermaidBlock code={slot.code} />, slot.el, slot.id),
        )}
      </div>
    );
  },
);

ObsidianEditor.displayName = 'ObsidianEditor';
