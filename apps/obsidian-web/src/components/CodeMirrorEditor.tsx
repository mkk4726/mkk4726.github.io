import React, { useEffect, useRef } from 'react';
import { EditorState } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, undo } from '@codemirror/commands';
import { markdown } from '@codemirror/lang-markdown';
import { autocompletion, type CompletionContext } from '@codemirror/autocomplete';
import { CheckSquare, Clock, Hash, Link2, Save, Undo2 } from 'lucide-react';
import type { TreeEntry } from '../types';
import { formatTimeHHMM } from '../lib/dates';
import { useVault } from '../hooks/useVault';

interface CodeMirrorEditorProps {
  value: string;
  onChange: (next: string) => void;
  onSave: () => void;
  dirty: boolean;
  treeEntries: TreeEntry[];
}

export const CodeMirrorEditor: React.FC<CodeMirrorEditorProps> = ({
  value,
  onChange,
  onSave,
  dirty,
  treeEntries,
}) => {
  const { config } = useVault();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);
  const onSaveRef = useRef(onSave);
  const treeRef = useRef(treeEntries);

  onChangeRef.current = onChange;
  onSaveRef.current = onSave;
  treeRef.current = treeEntries;

  useEffect(() => {
    if (!containerRef.current) return;

    const wikilinkSource = (context: CompletionContext) => {
      const match = context.matchBefore(/\[\[[^\]\n]*$/);
      if (!match) return null;
      const query = match.text.slice(2).toLowerCase();
      const options = treeRef.current
        .filter((e) => e.ext === 'md')
        .filter(
          (e) =>
            !query ||
            e.basename.toLowerCase().includes(query) ||
            e.path.toLowerCase().includes(query),
        )
        .slice(0, 20)
        .map((e) => {
          const withoutExt = e.path.replace(/\.md$/i, '');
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
        backgroundColor: 'var(--surface)',
        color: 'var(--ink)',
        fontSize: '15px',
        lineHeight: '1.65',
        minHeight: '55vh',
        borderRadius: '12px',
      },
      '.cm-content': {
        padding: '14px 14px 80px',
        fontFamily: '"Noto Sans KR", system-ui, sans-serif',
        caretColor: 'var(--accent)',
      },
      '.cm-line': {
        padding: '0 2px',
      },
      '&.cm-focused': {
        outline: 'none',
      },
      '.cm-activeLine': {
        backgroundColor: 'var(--surface-subtle)',
      },
      '.cm-selectionBackground, ::selection': {
        backgroundColor: 'var(--accent-soft) !important',
      },
      '.cm-tooltip-autocomplete': {
        backgroundColor: 'var(--surface)',
        border: '1px solid var(--border)',
        borderRadius: '10px',
        boxShadow: '0 10px 28px rgba(0,0,0,0.16)',
        overflow: 'hidden',
      },
      '.cm-tooltip-autocomplete ul li[aria-selected]': {
        backgroundColor: 'var(--accent-soft)',
        color: 'var(--ink)',
      },
    });

    const state = EditorState.create({
      doc: value,
      extensions: [
        history(),
        markdown(),
        EditorView.lineWrapping,
        autocompletion({ override: [wikilinkSource] }),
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
    };
  }, []);

  // Sync external document changes (e.g., switching notes or 3-way auto-merge)
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    if (current !== value) {
      view.dispatch({
        changes: { from: 0, to: current.length, insert: value },
      });
    }
  }, [value]);

  const insertSnippet = (snippet: string, cursorOffset = 0) => {
    const view = viewRef.current;
    if (!view) return;
    const { from, to } = view.state.selection.main;
    view.dispatch({
      changes: { from, to, insert: snippet },
      selection: { anchor: from + snippet.length + cursorOffset },
    });
    view.focus();
  };

  return (
    <div className="space-y-2">
      <div className="sticky top-[52px] z-10 flex items-center justify-between gap-1.5 overflow-x-auto rounded-xl border border-[var(--border)] bg-[var(--surface)]/95 px-2 py-1.5 backdrop-blur">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => insertSnippet('- [ ] ')}
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-[var(--ink)] hover:bg-[var(--surface-subtle)]"
            title="체크박스 삽입"
          >
            <CheckSquare className="h-3.5 w-3.5" />
            체크
          </button>
          <button
            type="button"
            onClick={() => insertSnippet('[[', 0)}
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-[var(--ink)] hover:bg-[var(--surface-subtle)]"
            title="위키링크 자동완성"
          >
            <Link2 className="h-3.5 w-3.5" />
            링크
          </button>
          <button
            type="button"
            onClick={() => insertSnippet(`${formatTimeHHMM(new Date(), config.timezone)} `)}
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-[var(--ink)] hover:bg-[var(--surface-subtle)]"
            title="현재 시각 삽입"
          >
            <Clock className="h-3.5 w-3.5" />
            시각
          </button>
          <button
            type="button"
            onClick={() => insertSnippet('## ')}
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-[var(--ink)] hover:bg-[var(--surface-subtle)]"
            title="소제목"
          >
            <Hash className="h-3.5 w-3.5" />
            제목
          </button>
          <button
            type="button"
            onClick={() => {
              const view = viewRef.current;
              if (view) undo(view);
            }}
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-[var(--muted)] hover:bg-[var(--surface-subtle)]"
            title="되돌리기"
          >
            <Undo2 className="h-3.5 w-3.5" />
          </button>
        </div>

        <button
          type="button"
          onClick={onSave}
          disabled={!dirty}
          className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-semibold transition-colors ${
            dirty
              ? 'bg-[var(--accent)] text-white hover:opacity-95'
              : 'bg-[var(--surface-subtle)] text-[var(--muted)]'
          }`}
        >
          <Save className="h-3.5 w-3.5" />
          {dirty ? '저장' : '저장됨'}
        </button>
      </div>

      <div
        ref={containerRef}
        className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)]"
      />
    </div>
  );
};
