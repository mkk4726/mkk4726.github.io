import React, { useEffect, useMemo, useState } from 'react';
import {
  Bookmark,
  ChevronDown,
  ChevronRight,
  Database,
  FileCode2,
  FileImage,
  FilePlus2,
  FileSpreadsheet,
  FileText,
  Folder,
  FolderOpen,
  Hash,
  Search,
  Star,
  X,
} from 'lucide-react';
import type { LeftSidebarTab, TreeEntry } from '../types';
import { useVault } from '../hooks/useVault';
import { collectTagsFromNotes, type TagSummary } from '../lib/obsidianMeta';
import { getFolderAccentColor } from '../lib/obsidianTheme';

interface LeftSidebarProps {
  activePanel: LeftSidebarTab;
  onSelectPanel: (tab: LeftSidebarTab) => void;
  onSelectItem?: () => void;
}

interface FolderNode {
  name: string;
  fullPath: string;
  folders: Map<string, FolderNode>;
  files: TreeEntry[];
}

function buildFolderTree(entries: TreeEntry[]): FolderNode {
  const root: FolderNode = { name: '', fullPath: '', folders: new Map(), files: [] };
  for (const entry of entries) {
    if (entry.path.startsWith('.obsidian/')) continue;
    const parts = entry.path.split('/');
    let cur = root;
    for (let i = 0; i < parts.length - 1; i++) {
      const part = parts[i];
      const nextPath = cur.fullPath ? `${cur.fullPath}/${part}` : part;
      let child = cur.folders.get(part);
      if (!child) {
        child = { name: part, fullPath: nextPath, folders: new Map(), files: [] };
        cur.folders.set(part, child);
      }
      cur = child;
    }
    cur.files.push(entry);
  }
  return root;
}

export const LeftSidebar: React.FC<LeftSidebarProps> = ({
  activePanel,
  onSelectPanel,
  onSelectItem,
}) => {
  const {
    treeEntries,
    cachedNotePaths,
    cachedAssetPaths,
    pinnedPaths,
    vaultBookmarks,
    activeTab,
    noteRevision,
    openTab,
    openVoucher,
    saveNote,
    searchCachedContent,
    getAllCachedNotes,
    pushToast,
  } = useVault();

  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(
    () => new Set(['일상과 목표', 'Development', 'Development/여행', 'Development/여행/영국여행']),
  );
  const [fileFilter, setFileFilter] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [contentHits, setContentHits] = useState<Array<{ path: string; snippet: string }>>([]);
  const [tags, setTags] = useState<TagSummary[]>([]);
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const [creatingNote, setCreatingNote] = useState(false);
  const [newNotePath, setNewNotePath] = useState('');

  const visibleEntries = useMemo(() => {
    const q = fileFilter.trim().toLowerCase();
    return treeEntries.filter((e) => {
      if (e.path.startsWith('.obsidian/')) return false;
      if (!q) return true;
      return e.basename.toLowerCase().includes(q) || e.path.toLowerCase().includes(q);
    });
  }, [treeEntries, fileFilter]);

  const folderTree = useMemo(() => buildFolderTree(visibleEntries), [visibleEntries]);

  // Search full-text across cached notes
  useEffect(() => {
    if (activePanel !== 'search') return;
    if (searchQuery.trim().length < 2) {
      setContentHits([]);
      return;
    }
    let active = true;
    const timer = window.setTimeout(async () => {
      const hits = await searchCachedContent(searchQuery);
      if (active) setContentHits(hits);
    }, 150);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [activePanel, searchQuery, searchCachedContent]);

  // Compute tags when Tags tab is open
  useEffect(() => {
    if (activePanel !== 'tags') return;
    let active = true;
    getAllCachedNotes().then((notes) => {
      if (active) setTags(collectTagsFromNotes(notes));
    });
    return () => {
      active = false;
    };
  }, [activePanel, noteRevision, getAllCachedNotes]);

  const pathHits = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return treeEntries
      .filter(
        (e) =>
          !e.path.startsWith('.obsidian/') &&
          (e.basename.toLowerCase().includes(q) || e.path.toLowerCase().includes(q)),
      )
      .slice(0, 50);
  }, [treeEntries, searchQuery]);

  const handleOpenEntry = (entry: TreeEntry, newTab = false) => {
    if (entry.ext === 'md' || entry.ext === 'base') {
      openTab(entry.path, { newTab });
      onSelectItem?.();
    } else {
      openVoucher(entry);
      onSelectItem?.();
    }
  };

  const handleCreateNote = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = newNotePath.trim().replace(/^\/+/, '');
    if (!raw) return;
    const fullPath = raw.endsWith('.md') ? raw : `${raw}.md`;
    const title = fullPath.split('/').pop()?.replace(/\.md$/i, '') ?? fullPath;
    await saveNote(fullPath, `# ${title}\n\n`, `web: create ${title}.md`);
    openTab(fullPath, { newTab: true });
    setNewNotePath('');
    setCreatingNote(false);
    onSelectItem?.();
    pushToast(`새 노트를 만들었습니다: ${title}`, 'success');
  };

  const toggleFolder = (folderPath: string) => {
    setExpandedFolders((prev) => {
      const next = new Set(prev);
      if (next.has(folderPath)) next.delete(folderPath);
      else next.add(folderPath);
      return next;
    });
  };

  const renderFolder = (node: FolderNode, depth: number) => {
    const sortedFolders = Array.from(node.folders.values()).sort((a, b) =>
      a.name.localeCompare(b.name, 'ko'),
    );
    const sortedFiles = [...node.files].sort((a, b) => a.basename.localeCompare(b.basename, 'ko'));

    return (
      <div key={node.fullPath || '__root__'}>
        {sortedFolders.map((sub) => {
          const isOpen = Boolean(fileFilter.trim()) || expandedFolders.has(sub.fullPath);
          const accent = getFolderAccentColor(sub.fullPath);
          return (
            <div key={sub.fullPath} className={depth === 0 ? 'mt-1 first:mt-0' : undefined}>
              <button
                type="button"
                onClick={() => toggleFolder(sub.fullPath)}
                style={{
                  paddingLeft: '8px',
                  backgroundColor:
                    isOpen && accent
                      ? `color-mix(in srgb, ${accent} ${depth === 0 ? 12 : 10}%, transparent)`
                      : undefined,
                  boxShadow:
                    isOpen && accent && depth === 0 ? `inset 2.5px 0 0 ${accent}` : undefined,
                }}
                className={`flex w-full items-center gap-1.5 rounded-md py-1.5 pr-2 text-left text-xs transition-colors hover:bg-[var(--surface-subtle)] ${
                  depth === 0 ? 'font-bold text-[var(--ink)]' : 'font-semibold text-[var(--ink)]/90'
                }`}
              >
                {isOpen ? (
                  <ChevronDown
                    style={accent ? { color: accent } : undefined}
                    className="h-3.5 w-3.5 shrink-0 text-[var(--muted)]"
                  />
                ) : (
                  <ChevronRight
                    style={accent ? { color: accent, opacity: 0.7 } : undefined}
                    className="h-3.5 w-3.5 shrink-0 text-[var(--muted)]"
                  />
                )}
                {isOpen ? (
                  <FolderOpen
                    style={accent ? { color: accent } : undefined}
                    className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]"
                  />
                ) : (
                  <Folder
                    style={accent ? { color: accent, opacity: 0.8 } : undefined}
                    className="h-3.5 w-3.5 shrink-0 text-[var(--muted)]"
                  />
                )}
                <span className="truncate">{sub.name}</span>
              </button>
              {isOpen && (
                <div
                  style={{
                    marginLeft: '14px',
                    paddingLeft: '6px',
                    borderLeft: accent
                      ? `1.5px solid color-mix(in srgb, ${accent} 32%, transparent)`
                      : '1px solid var(--border)',
                  }}
                >
                  {renderFolder(sub, depth + 1)}
                </div>
              )}
            </div>
          );
        })}

        {sortedFiles.slice(0, fileFilter.trim() ? 100 : 120).map((file) => {
          const isActive = activeTab?.path === file.path;
          const isCached = cachedNotePaths.has(file.path) || cachedAssetPaths.has(file.path);
          const isMd = file.ext === 'md';
          const fileAccent = getFolderAccentColor(file.path);
          return (
            <button
              key={file.path}
              type="button"
              onClick={(e) => handleOpenEntry(file, e.metaKey || e.ctrlKey)}
              style={{
                paddingLeft: '10px',
                ...(isActive && fileAccent
                  ? {
                      backgroundColor: `color-mix(in srgb, ${fileAccent} 18%, transparent)`,
                      color: fileAccent,
                    }
                  : {}),
              }}
              className={`flex w-full items-center gap-1.5 rounded-md py-1 pr-2 text-left text-xs transition-colors ${
                isActive
                  ? 'bg-[var(--accent-soft)] font-semibold text-[var(--accent)]'
                  : 'text-[var(--ink)]/90 hover:bg-[var(--surface-subtle)]'
              }`}
              title={file.path}
            >
              {isMd ? (
                <FileText className="h-3.5 w-3.5 shrink-0 opacity-70" />
              ) : file.ext === 'base' ? (
                <Database className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
              ) : file.ext === 'html' || file.ext === 'htm' ? (
                <FileCode2 className="h-3.5 w-3.5 shrink-0 text-sky-500" />
              ) : file.ext === 'csv' || file.ext === 'tsv' ? (
                <FileSpreadsheet className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
              ) : (
                <FileImage className="h-3.5 w-3.5 shrink-0 text-amber-500" />
              )}
              <span className="min-w-0 flex-1 truncate">{file.basename}</span>
              {!isMd && (
                <span className="rounded bg-[var(--surface-subtle)] px-1 font-mono text-[9px] uppercase text-[var(--muted)]">
                  {file.ext}
                </span>
              )}
              {isCached && (
                <span
                  className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500/80"
                  title="오프라인 캐시됨"
                />
              )}
            </button>
          );
        })}
      </div>
    );
  };

  return (
    <div className="flex h-full flex-col bg-[var(--surface)]">
      {/* Top Panel Tabs */}
      <div className="flex h-9 shrink-0 items-center justify-between border-b border-[var(--border)] px-2">
        <div className="flex items-center gap-0.5">
          {(
            [
              { id: 'files', icon: Folder, label: '파일' },
              { id: 'search', icon: Search, label: '검색' },
              { id: 'bookmarks', icon: Bookmark, label: '북마크' },
              { id: 'tags', icon: Hash, label: '태그' },
            ] as const
          ).map(({ id, icon: Icon, label }) => (
            <button
              key={id}
              type="button"
              onClick={() => onSelectPanel(id)}
              className={`rounded-md p-1.5 transition-colors ${
                activePanel === id
                  ? 'bg-[var(--surface-subtle)] text-[var(--accent)]'
                  : 'text-[var(--muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink)]'
              }`}
              title={label}
            >
              <Icon className="h-4 w-4" />
            </button>
          ))}
        </div>

        {activePanel === 'files' && (
          <button
            type="button"
            onClick={() => setCreatingNote((v) => !v)}
            className="rounded-md p-1.5 text-[var(--muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink)]"
            title="새 노트 만들기"
          >
            <FilePlus2 className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Panel Body */}
      <div className="flex-1 overflow-y-auto p-2">
        {activePanel === 'files' && (
          <div className="space-y-2">
            {creatingNote && (
              <form
                onSubmit={handleCreateNote}
                className="rounded-lg border border-[var(--accent)]/40 bg-[var(--surface-subtle)] p-2 space-y-1.5"
              >
                <div className="text-[11px] font-semibold text-[var(--ink)]">새 노트 경로</div>
                <input
                  autoFocus
                  type="text"
                  value={newNotePath}
                  onChange={(e) => setNewNotePath(e.target.value)}
                  placeholder="예: Inbox/메모 또는 폴더/노트이름"
                  className="w-full rounded border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-xs text-[var(--ink)] focus:border-[var(--accent)] focus:outline-none"
                />
                <div className="flex justify-end gap-1">
                  <button
                    type="button"
                    onClick={() => setCreatingNote(false)}
                    className="rounded px-2 py-0.5 text-[11px] text-[var(--muted)]"
                  >
                    취소
                  </button>
                  <button
                    type="submit"
                    className="rounded bg-[var(--accent)] px-2 py-0.5 text-[11px] font-semibold text-white"
                  >
                    생성
                  </button>
                </div>
              </form>
            )}

            <div className="relative">
              <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--muted)]" />
              <input
                type="text"
                value={fileFilter}
                onChange={(e) => setFileFilter(e.target.value)}
                placeholder={`파일 필터 (${treeEntries.length.toLocaleString()})`}
                className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] py-1.5 pl-7 pr-6 text-xs text-[var(--ink)] placeholder:text-[var(--muted)] focus:border-[var(--accent)] focus:bg-[var(--surface)] focus:outline-none"
              />
              {fileFilter && (
                <button
                  type="button"
                  onClick={() => setFileFilter('')}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 text-[var(--muted)]"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>

            <div>{renderFolder(folderTree, 0)}</div>
          </div>
        )}

        {activePanel === 'search' && (
          <div className="space-y-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--muted)]" />
              <input
                autoFocus
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="파일명 및 캐시 본문 검색..."
                className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] py-1.5 pl-8 pr-7 text-xs text-[var(--ink)] focus:border-[var(--accent)] focus:bg-[var(--surface)] focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--muted)]"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>

            {!searchQuery.trim() ? (
              <p className="px-1 text-xs text-[var(--muted)]">
                전체 {treeEntries.length.toLocaleString()}개 경로와 캐시된 노트 본문을 즉시 검색합니다.
              </p>
            ) : (
              <>
                {pathHits.length > 0 && (
                  <div className="space-y-1">
                    <div className="px-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--muted)]">
                      파일 ({pathHits.length})
                    </div>
                    {pathHits.map((entry) => (
                      <button
                        key={entry.path}
                        type="button"
                        onClick={(e) => handleOpenEntry(entry, e.metaKey || e.ctrlKey)}
                        className="block w-full rounded-lg px-2 py-1.5 text-left hover:bg-[var(--surface-subtle)]"
                      >
                        <div className="truncate text-xs font-medium text-[var(--ink)]">
                          {entry.basename}
                        </div>
                        <div className="truncate text-[10px] text-[var(--muted)]">
                          {entry.folder || '/'}
                        </div>
                      </button>
                    ))}
                  </div>
                )}

                {contentHits.length > 0 && (
                  <div className="space-y-1">
                    <div className="px-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--muted)]">
                      본문 일치 ({contentHits.length})
                    </div>
                    {contentHits.map((hit) => (
                      <button
                        key={hit.path}
                        type="button"
                        onClick={() => {
                          openTab(hit.path);
                          onSelectItem?.();
                        }}
                        className="block w-full rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)]/60 px-2 py-1.5 text-left hover:border-[var(--accent)]"
                      >
                        <div className="truncate text-xs font-medium text-[var(--ink)]">
                          {hit.path.split('/').pop()?.replace(/\.md$/i, '')}
                        </div>
                        <div className="mt-0.5 line-clamp-2 text-[11px] text-[var(--muted)]">
                          {hit.snippet}
                        </div>
                      </button>
                    ))}
                  </div>
                )}

                {pathHits.length === 0 && contentHits.length === 0 && (
                  <p className="px-1 text-xs text-[var(--muted)]">검색 결과가 없습니다.</p>
                )}
              </>
            )}
          </div>
        )}

        {activePanel === 'bookmarks' && (
          <div className="space-y-3">
            {pinnedPaths.length > 0 && (
              <div className="space-y-0.5">
                <div className="px-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--muted)]">
                  고정한 노트 ({pinnedPaths.length})
                </div>
                {pinnedPaths.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => {
                      openTab(p);
                      onSelectItem?.();
                    }}
                    className="flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-left text-xs text-[var(--ink)] hover:bg-[var(--surface-subtle)]"
                  >
                    <Star className="h-3.5 w-3.5 shrink-0 fill-amber-500 text-amber-500" />
                    <span className="truncate">{p.split('/').pop()?.replace(/\.md$/i, '')}</span>
                  </button>
                ))}
              </div>
            )}

            <div className="space-y-0.5">
              <div className="px-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--muted)]">
                Obsidian 북마크 ({vaultBookmarks.length})
              </div>
              {vaultBookmarks.length === 0 ? (
                <p className="px-1 text-xs text-[var(--muted)]">
                  Vault의 `.obsidian/bookmarks.json` 북마크가 여기에 자동으로 표시됩니다.
                </p>
              ) : (
                vaultBookmarks.map((bm) => {
                  const isBase = bm.path.endsWith('.base');
                  return (
                    <button
                      key={bm.path}
                      type="button"
                      onClick={(e) => {
                        openTab(bm.path, { newTab: e.metaKey || e.ctrlKey });
                        onSelectItem?.();
                      }}
                      className="flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-left text-xs text-[var(--ink)] hover:bg-[var(--surface-subtle)]"
                      title={bm.path}
                    >
                      <Bookmark className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                      <span className="min-w-0 flex-1 truncate">{bm.title}</span>
                      {isBase && (
                        <span className="rounded bg-[var(--surface-subtle)] px-1 font-mono text-[9px] text-[var(--muted)]">
                          base
                        </span>
                      )}
                    </button>
                  );
                })
              )}
            </div>
          </div>
        )}

        {activePanel === 'tags' && (
          <div className="space-y-2">
            {selectedTag ? (
              <div className="space-y-1.5">
                <button
                  type="button"
                  onClick={() => setSelectedTag(null)}
                  className="text-xs font-medium text-[var(--accent)] hover:underline"
                >
                  ← 모든 태그
                </button>
                <div className="text-xs font-bold text-[var(--ink)]">#{selectedTag}</div>
                {(tags.find((t) => t.tag === selectedTag)?.paths ?? []).map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => {
                      openTab(p);
                      onSelectItem?.();
                    }}
                    className="block w-full truncate rounded-md px-2 py-1 text-left text-xs text-[var(--ink)] hover:bg-[var(--surface-subtle)]"
                  >
                    {p.split('/').pop()?.replace(/\.md$/i, '')}
                  </button>
                ))}
              </div>
            ) : tags.length === 0 ? (
              <p className="px-1 text-xs text-[var(--muted)]">
                캐시된 노트에서 발견된 태그가 아직 없습니다. 노트를 열거나 오프라인 팩을 받으면 태그가 자동으로 집계됩니다.
              </p>
            ) : (
              <div className="space-y-0.5">
                {tags.map((t) => (
                  <button
                    key={t.tag}
                    type="button"
                    onClick={() => setSelectedTag(t.tag)}
                    className="flex w-full items-center justify-between rounded-md px-2 py-1 text-left text-xs hover:bg-[var(--surface-subtle)]"
                  >
                    <span className="truncate text-[var(--ink)]">#{t.tag}</span>
                    <span className="font-mono text-[11px] text-[var(--muted)]">{t.count}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
