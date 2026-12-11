import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Calendar,
  Code2,
  Columns2,
  Command,
  Download,
  FilePlus2,
  FileText,
  Moon,
  PanelLeft,
  PanelRight,
  PencilLine,
  RefreshCw,
  Search,
  Settings,
  Sparkles,
  Sun,
} from 'lucide-react';
import { useVault } from '../hooks/useVault';
import { QUICK_SWITCHER_VIEWABLE_EXTS } from '../lib/fileViewer';

export type PaletteMode = 'switcher' | 'commands';

interface CommandPaletteModalProps {
  mode: PaletteMode;
  onClose: () => void;
  onOpenTemplates: () => void;
  onOpenSettings: () => void;
  onToggleLeftSidebar: () => void;
  onToggleRightSidebar: () => void;
}

interface CommandItem {
  id: string;
  label: string;
  shortcut?: string;
  icon: React.ComponentType<{ className?: string }>;
  run: () => void;
}

export const CommandPaletteModal: React.FC<CommandPaletteModalProps> = ({
  mode,
  onClose,
  onOpenTemplates,
  onOpenSettings,
  onToggleLeftSidebar,
  onToggleRightSidebar,
}) => {
  const {
    config,
    treeEntries,
    recentPaths,
    activeTab,
    openTab,
    openDailyNote,
    openVoucher,
    saveNote,
    setTabViewMode,
    splitActiveTab,
    syncNow,
    startOfflinePack,
    updateConfig,
    pushToast,
  } = useVault();

  const [query, setQuery] = useState('');
  const [selectedIdx, setSelectedIdx] = useState(0);

  const commands: CommandItem[] = useMemo(
    () => [
      {
        id: 'daily-today',
        label: 'Daily notes: 오늘 하루기록 열기',
        icon: Calendar,
        run: () => openDailyNote(),
      },
      {
        id: 'mode-live',
        label: 'Editor: Live Preview 모드로 전환',
        shortcut: '⌘E',
        icon: PencilLine,
        run: () => {
          if (activeTab) setTabViewMode(activeTab.id, 'live');
        },
      },
      {
        id: 'mode-read',
        label: 'Editor: Reading View (읽기 전용)로 전환',
        icon: BookOpen,
        run: () => {
          if (activeTab) setTabViewMode(activeTab.id, 'read');
        },
      },
      {
        id: 'mode-source',
        label: 'Editor: Source Mode (원문 YAML 포함)로 전환',
        icon: Code2,
        run: () => {
          if (activeTab) setTabViewMode(activeTab.id, 'source');
        },
      },
      {
        id: 'insert-template',
        label: 'Templates: 템플릿 삽입 (posts/Templates/)',
        icon: Sparkles,
        run: () => onOpenTemplates(),
      },
      {
        id: 'split-right',
        label: 'Workspace: 오른쪽으로 창 분할',
        icon: Columns2,
        run: () => splitActiveTab(),
      },
      {
        id: 'toggle-left',
        label: 'Workspace: 왼쪽 사이드바 토글',
        icon: PanelLeft,
        run: () => onToggleLeftSidebar(),
      },
      {
        id: 'toggle-right',
        label: 'Workspace: 오른쪽 사이드바 토글',
        icon: PanelRight,
        run: () => onToggleRightSidebar(),
      },
      {
        id: 'sync-now',
        label: 'Sync: 지금 GitHub Vault 동기화',
        icon: RefreshCw,
        run: () => void syncNow(true),
      },
      {
        id: 'offline-pack',
        label: 'Offline: 여행 & 데일리 오프라인 팩 다운로드',
        icon: Download,
        run: () => void startOfflinePack(true),
      },
      {
        id: 'theme-toggle',
        label: `Appearance: 테마 전환 (${config.theme === 'dark' ? '라이트' : '다크'})`,
        icon: config.theme === 'dark' ? Sun : Moon,
        run: () => void updateConfig({ theme: config.theme === 'dark' ? 'light' : 'dark' }),
      },
      {
        id: 'settings',
        label: 'Settings: 설정 열기',
        shortcut: '⌘,',
        icon: Settings,
        run: () => onOpenSettings(),
      },
    ],
    [
      activeTab,
      config.theme,
      onOpenSettings,
      onOpenTemplates,
      onToggleLeftSidebar,
      onToggleRightSidebar,
      openDailyNote,
      setTabViewMode,
      splitActiveTab,
      startOfflinePack,
      syncNow,
      updateConfig,
    ],
  );

  const filteredCommands = useMemo(() => {
    if (mode !== 'commands') return [];
    const q = query.trim().toLowerCase();
    if (!q) return commands;
    return commands.filter((c) => c.label.toLowerCase().includes(q));
  }, [mode, query, commands]);

  const switcherItems = useMemo(() => {
    if (mode !== 'switcher') return [];
    const entries = treeEntries.filter(
      (e) => QUICK_SWITCHER_VIEWABLE_EXTS.has(e.ext.toLowerCase()) && !e.path.startsWith('.obsidian/'),
    );
    const q = query.trim().toLowerCase();
    if (!q) {
      const byPath = new Map(entries.map((e) => [e.path, e]));
      const recent = recentPaths
        .map((p) => byPath.get(p))
        .filter((e): e is NonNullable<typeof e> => Boolean(e));
      const rest = entries.filter((e) => !recentPaths.includes(e.path)).slice(0, 30);
      return [...recent, ...rest].slice(0, 35);
    }
    const exactBase: typeof entries = [];
    const startsWith: typeof entries = [];
    const contains: typeof entries = [];
    for (const e of entries) {
      const base = e.basename.toLowerCase();
      const full = e.path.toLowerCase();
      if (base === q) exactBase.push(e);
      else if (base.startsWith(q)) startsWith.push(e);
      else if (base.includes(q) || full.includes(q)) contains.push(e);
      if (exactBase.length + startsWith.length + contains.length >= 60) break;
    }
    return [...exactBase, ...startsWith, ...contains].slice(0, 40);
  }, [mode, query, treeEntries, recentPaths]);

  const totalCount =
    mode === 'commands'
      ? filteredCommands.length
      : switcherItems.length + (query.trim() ? 1 : 0);

  useEffect(() => {
    setSelectedIdx(0);
  }, [query, mode]);

  const executeSelected = async (newTab = false) => {
    if (mode === 'commands') {
      const cmd = filteredCommands[selectedIdx];
      if (!cmd) return;
      onClose();
      cmd.run();
      return;
    }

    if (selectedIdx < switcherItems.length) {
      const entry = switcherItems[selectedIdx];
      if (!entry) return;
      if (entry.ext === 'md' || entry.ext === 'base') {
        openTab(entry.path, { newTab });
      } else {
        openVoucher(entry);
      }
      onClose();
      return;
    }

    // Create new note from typed query
    const raw = query.trim().replace(/^\/+/, '');
    if (!raw) return;
    const fullPath = raw.endsWith('.md') ? raw : `${raw}.md`;
    const title = fullPath.split('/').pop()?.replace(/\.md$/i, '') ?? fullPath;
    await saveNote(fullPath, `# ${title}\n\n`, `web: create ${title}.md`);
    openTab(fullPath, { newTab: true });
    pushToast(`새 노트를 만들었습니다: ${title}`, 'success');
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 px-3 pt-16 backdrop-blur-xs md:pt-24"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 border-b border-[var(--border)] px-3.5 py-3">
          {mode === 'commands' ? (
            <Command className="h-4 w-4 text-[var(--accent)]" />
          ) : (
            <Search className="h-4 w-4 text-[var(--accent)]" />
          )}
          <input
            autoFocus
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                onClose();
              } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                setSelectedIdx((i) => (totalCount > 0 ? (i + 1) % totalCount : 0));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setSelectedIdx((i) => (totalCount > 0 ? (i - 1 + totalCount) % totalCount : 0));
              } else if (e.key === 'Enter') {
                e.preventDefault();
                void executeSelected(e.metaKey || e.ctrlKey);
              }
            }}
            placeholder={
              mode === 'commands'
                ? '명령어 검색...'
                : '노트 찾기 또는 새 노트 이름 입력... (⌘+Enter: 새 탭)'
            }
            className="flex-1 bg-transparent text-sm text-[var(--ink)] placeholder:text-[var(--muted)] focus:outline-none"
          />
          <kbd className="rounded border border-[var(--border)] bg-[var(--surface-subtle)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--muted)]">
            ESC
          </kbd>
        </div>

        <div className="max-h-[55vh] overflow-y-auto p-1.5">
          {mode === 'commands' ? (
            filteredCommands.length === 0 ? (
              <p className="p-4 text-center text-xs text-[var(--muted)]">일치하는 명령이 없습니다.</p>
            ) : (
              filteredCommands.map((cmd, idx) => {
                const Icon = cmd.icon;
                return (
                  <button
                    key={cmd.id}
                    type="button"
                    onMouseEnter={() => setSelectedIdx(idx)}
                    onClick={() => {
                      onClose();
                      cmd.run();
                    }}
                    className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs transition-colors ${
                      idx === selectedIdx
                        ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-semibold'
                        : 'text-[var(--ink)] hover:bg-[var(--surface-subtle)]'
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      <Icon className="h-3.5 w-3.5 shrink-0" />
                      {cmd.label}
                    </span>
                    {cmd.shortcut && (
                      <kbd className="font-mono text-[10px] text-[var(--muted)]">{cmd.shortcut}</kbd>
                    )}
                  </button>
                );
              })
            )
          ) : (
            <>
              {switcherItems.map((entry, idx) => (
                <button
                  key={entry.path}
                  type="button"
                  onMouseEnter={() => setSelectedIdx(idx)}
                  onClick={(e) => {
                    if (entry.ext === 'md' || entry.ext === 'base') {
                      openTab(entry.path, { newTab: e.metaKey || e.ctrlKey });
                    } else {
                      openVoucher(entry);
                    }
                    onClose();
                  }}
                  className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left transition-colors ${
                    idx === selectedIdx
                      ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'text-[var(--ink)] hover:bg-[var(--surface-subtle)]'
                  }`}
                >
                  <FileText className="h-3.5 w-3.5 shrink-0 opacity-70" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-xs font-medium">{entry.basename}</span>
                      {entry.ext !== 'md' && (
                        <span className="shrink-0 rounded bg-[var(--surface-subtle)] px-1 font-mono text-[9px] uppercase text-[var(--muted)]">
                          {entry.ext}
                        </span>
                      )}
                    </div>
                    <div className="truncate text-[10px] text-[var(--muted)]">
                      {entry.folder || '/'}
                    </div>
                  </div>
                </button>
              ))}

              {query.trim() && (
                <button
                  type="button"
                  onMouseEnter={() => setSelectedIdx(switcherItems.length)}
                  onClick={() => void executeSelected(true)}
                  className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs transition-colors ${
                    selectedIdx === switcherItems.length
                      ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-semibold'
                      : 'text-[var(--ink)] hover:bg-[var(--surface-subtle)]'
                  }`}
                >
                  <FilePlus2 className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                  <span>
                    새 노트 만들기: <strong>{query.trim()}</strong>
                  </span>
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
