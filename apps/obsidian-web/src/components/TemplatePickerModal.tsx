import React, { useMemo, useState } from 'react';
import { Loader2, Search, Sparkles, X } from 'lucide-react';
import { useVault } from '../hooks/useVault';
import { formatDateISO, formatTimeHHMM } from '../lib/dates';

interface TemplatePickerModalProps {
  onClose: () => void;
}

export const TemplatePickerModal: React.FC<TemplatePickerModalProps> = ({ onClose }) => {
  const {
    config,
    treeEntries,
    activeTab,
    getNote,
    requestInsertText,
    pushToast,
  } = useVault();

  const [query, setQuery] = useState('');
  const [loadingPath, setLoadingPath] = useState<string | null>(null);

  const templates = useMemo(() => {
    const q = query.trim().toLowerCase();
    return treeEntries
      .filter((e) => e.ext === 'md' && e.path.startsWith('Templates/'))
      .filter((e) => !q || e.basename.toLowerCase().includes(q))
      .sort((a, b) => a.basename.localeCompare(b.basename, 'ko'));
  }, [treeEntries, query]);

  const handleInsert = async (templatePath: string, title: string) => {
    if (!activeTab) return;
    setLoadingPath(templatePath);
    try {
      const note = await getNote(templatePath);
      if (!note) {
        pushToast('템플릿을 불러오지 못했습니다.', 'error');
        return;
      }
      const now = new Date();
      const todayISO = formatDateISO(now, config.timezone);
      const hhmm = formatTimeHHMM(now, config.timezone);
      const rendered = note.content
        .replace(/\{\{date\}\}/gi, todayISO)
        .replace(/\{\{time\}\}/gi, hhmm);

      requestInsertText(activeTab.id, rendered);
      pushToast(`템플릿 삽입 완료: ${title}`, 'success');
      onClose();
    } finally {
      setLoadingPath(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 px-3 pt-16 backdrop-blur-xs md:pt-24"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[var(--border)] px-4 py-3">
          <div className="flex items-center gap-2 text-sm font-bold text-[var(--ink)]">
            <Sparkles className="h-4 w-4 text-[var(--accent)]" />
            템플릿 삽입 (`Templates/`)
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1 text-[var(--muted)] hover:bg-[var(--surface-subtle)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="border-b border-[var(--border)] px-3 py-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--muted)]" />
            <input
              autoFocus
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="템플릿 검색..."
              className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] py-1.5 pl-8 pr-3 text-xs text-[var(--ink)] focus:border-[var(--accent)] focus:bg-[var(--surface)] focus:outline-none"
            />
          </div>
        </div>

        <div className="max-h-[50vh] overflow-y-auto p-2">
          {templates.length === 0 ? (
            <p className="p-4 text-center text-xs text-[var(--muted)]">
              `Templates/` 폴더에 템플릿이 없습니다.
            </p>
          ) : (
            templates.map((tpl) => (
              <button
                key={tpl.path}
                type="button"
                disabled={loadingPath !== null}
                onClick={() => void handleInsert(tpl.path, tpl.basename)}
                className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs text-[var(--ink)] hover:bg-[var(--surface-subtle)]"
              >
                <span className="truncate font-medium">{tpl.basename}</span>
                {loadingPath === tpl.path && (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--accent)]" />
                )}
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
