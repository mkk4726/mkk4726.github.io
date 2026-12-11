import React, { useEffect, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Clock,
  FileImage,
  FilePlus2,
  FileText,
  Folder,
  Pin,
  Search,
  X,
} from 'lucide-react';
import type { TreeEntry } from '../types';
import { useVault } from '../hooks/useVault';

interface FolderNode {
  name: string;
  fullPath: string;
  children: Map<string, FolderNode>;
  files: TreeEntry[];
  totalFiles: number;
}

function buildFolderTree(entries: TreeEntry[]): FolderNode {
  const root: FolderNode = {
    name: '',
    fullPath: '',
    children: new Map(),
    files: [],
    totalFiles: 0,
  };

  for (const entry of entries) {
    if (!['md', 'pdf', 'png', 'jpg', 'jpeg', 'webp', 'svg'].includes(entry.ext)) continue;
    const parts = entry.folder ? entry.folder.split('/') : [];
    let current = root;
    current.totalFiles++;
    let accPath = '';

    for (const part of parts) {
      accPath = accPath ? `${accPath}/${part}` : part;
      let child = current.children.get(part);
      if (!child) {
        child = {
          name: part,
          fullPath: accPath,
          children: new Map(),
          files: [],
          totalFiles: 0,
        };
        current.children.set(part, child);
      }
      child.totalFiles++;
      current = child;
    }

    current.files.push(entry);
  }

  return root;
}

export const ExploreTab: React.FC = () => {
  const {
    treeEntries,
    cachedNotePaths,
    cachedAssetPaths,
    pinnedPaths,
    recentPaths,
    openNote,
    openVoucher,
    saveNote,
    searchCachedContent,
  } = useVault();

  const [query, setQuery] = useState('');
  const [contentHits, setContentHits] = useState<Array<{ path: string; snippet: string }>>([]);
  const [expanded, setExpanded] = useState<Set<string>>(
    () => new Set(['Development', 'Development/여행', 'Development/여행/영국여행', '일상과 목표']),
  );
  const [creatingNote, setCreatingNote] = useState(false);
  const [newNotePath, setNewNotePath] = useState('Development/여행/영국여행/새 메모.md');

  const folderTree = useMemo(() => buildFolderTree(treeEntries), [treeEntries]);

  const filenameHits = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const scored: Array<{ entry: TreeEntry; score: number }> = [];

    for (const entry of treeEntries) {
      if (!['md', 'pdf', 'png', 'jpg', 'jpeg', 'webp', 'svg'].includes(entry.ext)) continue;
      const baseLower = entry.basename.toLowerCase();
      const pathLower = entry.path.toLowerCase();
      if (baseLower === q) {
        scored.push({ entry, score: 0 });
      } else if (baseLower.startsWith(q)) {
        scored.push({ entry, score: 1 });
      } else if (baseLower.includes(q)) {
        scored.push({ entry, score: 2 });
      } else if (pathLower.includes(q)) {
        scored.push({ entry, score: 3 });
      }
    }

    return scored
      .sort((a, b) => a.score - b.score || a.entry.path.localeCompare(b.entry.path, 'ko'))
      .slice(0, 40)
      .map((s) => s.entry);
  }, [query, treeEntries]);

  useEffect(() => {
    let active = true;
    if (query.trim().length < 2) {
      setContentHits([]);
      return;
    }
    const timer = window.setTimeout(() => {
      void searchCachedContent(query).then((res) => {
        if (active) setContentHits(res);
      });
    }, 180);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [query, searchCachedContent]);

  const handleOpenEntry = (entry: TreeEntry) => {
    if (entry.ext === 'md') {
      openNote(entry.path);
    } else {
      openVoucher(entry);
    }
  };

  const toggleFolder = (fullPath: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(fullPath)) next.delete(fullPath);
      else next.add(fullPath);
      return next;
    });
  };

  const handleCreateNote = async (e: React.FormEvent) => {
    e.preventDefault();
    let cleaned = newNotePath.trim().replace(/^\/+/, '');
    if (!cleaned) return;
    if (!cleaned.endsWith('.md')) cleaned = `${cleaned}.md`;
    const title = cleaned.split('/').pop()?.replace(/\.md$/i, '') ?? cleaned;
    await saveNote(cleaned, `# ${title}\n\n`, `web: create ${title}`);
    setCreatingNote(false);
    openNote(cleaned);
  };

  const renderFolderNode = (node: FolderNode, depth: number): React.ReactNode => {
    const childFolders = [...node.children.values()].sort((a, b) =>
      a.name.localeCompare(b.name, 'ko'),
    );
    const files = [...node.files].sort((a, b) => b.basename.localeCompare(a.basename, 'ko'));

    return (
      <div className={depth > 0 ? 'ml-3 border-l border-[var(--border)] pl-2' : ''}>
        {childFolders.map((child) => {
          const isOpen = expanded.has(child.fullPath);
          return (
            <div key={child.fullPath}>
              <button
                type="button"
                onClick={() => toggleFolder(child.fullPath)}
                className="flex w-full items-center gap-1.5 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-[var(--surface-subtle)]"
              >
                {isOpen ? (
                  <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[var(--muted)]" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[var(--muted)]" />
                )}
                <Folder className="h-4 w-4 shrink-0 text-[var(--accent)]/80" />
                <span className="min-w-0 flex-1 truncate font-medium text-[var(--ink)]">
                  {child.name}
                </span>
                <span className="font-mono text-[11px] text-[var(--muted)]">
                  {child.totalFiles}
                </span>
              </button>
              {isOpen && renderFolderNode(child, depth + 1)}
            </div>
          );
        })}

        {files.slice(0, 120).map((file) => {
          const isMd = file.ext === 'md';
          const cached = isMd ? cachedNotePaths.has(file.path) : cachedAssetPaths.has(file.path);
          return (
            <button
              key={file.path}
              type="button"
              onClick={() => handleOpenEntry(file)}
              className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-[var(--surface-subtle)]"
            >
              {isMd ? (
                <FileText className="h-3.5 w-3.5 shrink-0 text-[var(--muted)]" />
              ) : (
                <FileImage className="h-3.5 w-3.5 shrink-0 text-[var(--trip)]" />
              )}
              <span className="min-w-0 flex-1 truncate text-[var(--ink)]">{file.basename}</span>
              {!isMd && (
                <span className="rounded bg-[var(--surface-subtle)] px-1 font-mono text-[10px] uppercase text-[var(--muted)]">
                  {file.ext}
                </span>
              )}
              {cached && (
                <span
                  className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--success)]"
                  title="오프라인 캐시됨"
                />
              )}
            </button>
          );
        })}
        {files.length > 120 && (
          <div className="px-3 py-1 text-[11px] text-[var(--muted)]">
            + {files.length - 120}개 더 있음 (검색창으로 빠르게 찾으세요)
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-4 pb-8">
      {/* Search + New Note Bar */}
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--muted)]" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={`전체 ${treeEntries.length.toLocaleString()}개 파일명 · 캐시 본문 검색...`}
            className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] py-2.5 pl-9 pr-9 text-sm text-[var(--ink)] placeholder:text-[var(--muted)] focus:border-[var(--accent)] focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-[var(--muted)] hover:text-[var(--ink)]"
              aria-label="검색어 지우기"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={() => setCreatingNote((v) => !v)}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5 text-xs font-semibold text-[var(--ink)] hover:border-[var(--accent)]"
        >
          <FilePlus2 className="h-4 w-4 text-[var(--accent)]" />
          새 노트
        </button>
      </div>

      {creatingNote && (
        <form
          onSubmit={(e) => void handleCreateNote(e)}
          className="flex flex-col gap-2 rounded-2xl border border-[var(--accent)]/40 bg-[var(--surface)] p-3 sm:flex-row"
        >
          <input
            type="text"
            value={newNotePath}
            onChange={(e) => setNewNotePath(e.target.value)}
            placeholder="경로/노트이름.md"
            className="min-w-0 flex-1 rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2 font-mono text-xs text-[var(--ink)] focus:border-[var(--accent)] focus:outline-none"
          />
          <button
            type="submit"
            className="rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-white"
          >
            생성
          </button>
        </form>
      )}

      {query.trim() ? (
        <div className="space-y-4">
          <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3">
            <div className="mb-2 text-xs font-semibold text-[var(--muted)]">
              파일명 검색 결과 ({filenameHits.length})
            </div>
            {filenameHits.length === 0 ? (
              <p className="py-4 text-center text-xs text-[var(--muted)]">일치하는 파일이 없습니다.</p>
            ) : (
              <div className="space-y-1">
                {filenameHits.map((entry) => (
                  <button
                    key={entry.path}
                    type="button"
                    onClick={() => handleOpenEntry(entry)}
                    className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left hover:bg-[var(--surface-subtle)]"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium text-[var(--ink)]">
                        {entry.basename}
                      </div>
                      <div className="truncate font-mono text-[11px] text-[var(--muted)]">
                        {entry.folder || '/'}
                      </div>
                    </div>
                    {cachedNotePaths.has(entry.path) && (
                      <span className="h-2 w-2 shrink-0 rounded-full bg-[var(--success)]" />
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>

          {contentHits.length > 0 && (
            <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3">
              <div className="mb-2 text-xs font-semibold text-[var(--muted)]">
                캐시된 본문 검색 결과 ({contentHits.length})
              </div>
              <div className="space-y-1.5">
                {contentHits.map((hit) => (
                  <button
                    key={hit.path}
                    type="button"
                    onClick={() => openNote(hit.path)}
                    className="block w-full rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2 text-left hover:border-[var(--accent)]"
                  >
                    <div className="truncate text-xs font-semibold text-[var(--ink)]">
                      {hit.path.split('/').pop()?.replace(/\.md$/i, '')}
                    </div>
                    <p className="mt-0.5 line-clamp-2 text-xs text-[var(--muted)]">{hit.snippet}</p>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        <>
          {/* Pinned & Recent */}
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3.5">
              <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-[var(--muted)]">
                <Pin className="h-3.5 w-3.5 text-[var(--accent)]" />
                고정된 노트
              </div>
              {pinnedPaths.length === 0 ? (
                <p className="text-xs text-[var(--muted)]">노트 상단의 핀 버튼으로 고정할 수 있습니다.</p>
              ) : (
                <div className="space-y-1">
                  {pinnedPaths.map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => openNote(p)}
                      className="block w-full truncate rounded-lg px-2 py-1.5 text-left text-sm font-medium text-[var(--ink)] hover:bg-[var(--surface-subtle)]"
                    >
                      {p.split('/').pop()?.replace(/\.md$/i, '')}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3.5">
              <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-[var(--muted)]">
                <Clock className="h-3.5 w-3.5" />
                최근 본 노트
              </div>
              {recentPaths.length === 0 ? (
                <p className="text-xs text-[var(--muted)]">아직 열어본 노트가 없습니다.</p>
              ) : (
                <div className="space-y-1">
                  {recentPaths.slice(0, 6).map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => openNote(p)}
                      className="block w-full truncate rounded-lg px-2 py-1.5 text-left text-sm text-[var(--ink)] hover:bg-[var(--surface-subtle)]"
                    >
                      {p.split('/').pop()?.replace(/\.md$/i, '')}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Full Folder Tree */}
          <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3.5">
            <div className="mb-2 flex items-center justify-between text-xs">
              <span className="font-semibold text-[var(--muted)]">전체 Vault 폴더</span>
              <span className="flex items-center gap-1.5 text-[11px] text-[var(--muted)]">
                <span className="h-1.5 w-1.5 rounded-full bg-[var(--success)]" />
                오프라인 캐시됨
              </span>
            </div>
            {renderFolderNode(folderTree, 0)}
          </div>
        </>
      )}
    </div>
  );
};
