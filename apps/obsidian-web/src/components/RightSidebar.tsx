import React, { useEffect, useMemo, useState } from 'react';
import { ArrowUpRight, FileImage, Link2, ListTree, Paperclip } from 'lucide-react';
import type { RightSidebarTab } from '../types';
import { useVault } from '../hooks/useVault';
import {
  computeBacklinks,
  extractOutline,
  extractOutgoingLinks,
  type BacklinkItem,
} from '../lib/obsidianMeta';
import { resolveVaultTarget } from '../lib/wikilink';

interface RightSidebarProps {
  activePanel: RightSidebarTab;
  onSelectPanel: (tab: RightSidebarTab) => void;
  onSelectItem?: () => void;
}

export const RightSidebar: React.FC<RightSidebarProps> = ({
  activePanel,
  onSelectPanel,
  onSelectItem,
}) => {
  const {
    activeTab,
    activeNoteSnapshot,
    treeEntries,
    noteRevision,
    openTab,
    openVoucher,
    getAllCachedNotes,
    requestScrollToLine,
    pushToast,
  } = useVault();

  const [backlinks, setBacklinks] = useState<BacklinkItem[]>([]);

  const content =
    activeNoteSnapshot && activeNoteSnapshot.path === activeTab?.path
      ? activeNoteSnapshot.content
      : '';

  const outline = useMemo(() => extractOutline(content), [content]);
  const outgoing = useMemo(
    () => extractOutgoingLinks(content, treeEntries, activeTab?.path ?? ''),
    [content, treeEntries, activeTab?.path],
  );

  // Nearby binary attachments (e.g. PDF/PNG vouchers in same folder or sibling 예약/ folder)
  const nearbyAttachments = useMemo(() => {
    if (!activeTab) return [];
    const folder = activeTab.path.includes('/')
      ? activeTab.path.slice(0, activeTab.path.lastIndexOf('/'))
      : '';
    const parentFolder = folder.includes('/')
      ? folder.slice(0, folder.lastIndexOf('/'))
      : folder;
    return treeEntries
      .filter(
        (e) =>
          e.ext !== 'md' &&
          e.ext !== 'base' &&
          !e.path.startsWith('.obsidian/') &&
          (e.folder === folder || (parentFolder && e.folder.startsWith(`${parentFolder}/예약`))),
      )
      .slice(0, 30);
  }, [activeTab, treeEntries]);

  useEffect(() => {
    if (activePanel !== 'backlinks' || !activeTab) return;
    let active = true;
    getAllCachedNotes().then((notes) => {
      if (active) {
        setBacklinks(computeBacklinks(activeTab.path, notes));
      }
    });
    return () => {
      active = false;
    };
  }, [activePanel, activeTab, noteRevision, getAllCachedNotes]);

  return (
    <div className="flex h-full flex-col bg-[var(--surface)]">
      {/* Panel Switcher */}
      <div className="flex h-9 shrink-0 items-center gap-0.5 border-b border-[var(--border)] px-2">
        {(
          [
            { id: 'outline', icon: ListTree, label: '개요 (Outline)' },
            { id: 'backlinks', icon: Link2, label: '백링크 (Backlinks)' },
            { id: 'links', icon: ArrowUpRight, label: '연결된 링크 & 첨부' },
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

      {/* Panel Content */}
      <div className="flex-1 overflow-y-auto p-3">
        {activePanel === 'outline' && (
          <div className="space-y-1">
            <div className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-[var(--muted)]">
              Outline ({outline.length})
            </div>
            {outline.length === 0 ? (
              <p className="text-xs text-[var(--muted)]">제목(#)이 없는 노트입니다.</p>
            ) : (
              outline.map((h, i) => (
                <button
                  key={`${h.fullLine}-${i}`}
                  type="button"
                  onClick={() => {
                    if (activeTab) {
                      requestScrollToLine(activeTab.id, h.fullLine);
                      onSelectItem?.();
                    }
                  }}
                  style={{ paddingLeft: `${(h.level - 1) * 12 + 6}px` }}
                  className="block w-full truncate rounded-md py-1 pr-2 text-left text-xs text-[var(--ink)]/90 hover:bg-[var(--surface-subtle)] hover:text-[var(--accent)]"
                >
                  {h.text}
                </button>
              ))
            )}
          </div>
        )}

        {activePanel === 'backlinks' && (
          <div className="space-y-2">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--muted)]">
              Linked mentions ({backlinks.length})
            </div>
            {backlinks.length === 0 ? (
              <p className="text-xs text-[var(--muted)]">
                캐시된 노트 중 현재 노트를 가리키는 백링크가 없습니다.
              </p>
            ) : (
              backlinks.map((b) => (
                <button
                  key={b.sourcePath}
                  type="button"
                  onClick={() => {
                    openTab(b.sourcePath);
                    onSelectItem?.();
                  }}
                  className="block w-full rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)]/60 p-2 text-left hover:border-[var(--accent)]"
                >
                  <div className="truncate text-xs font-semibold text-[var(--ink)]">
                    {b.sourceTitle}
                  </div>
                  <div className="mt-1 line-clamp-2 text-[11px] text-[var(--muted)]">
                    {b.snippet}
                  </div>
                </button>
              ))
            )}
          </div>
        )}

        {activePanel === 'links' && (
          <div className="space-y-4">
            <div className="space-y-1">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--muted)]">
                Outgoing links ({outgoing.length})
              </div>
              {outgoing.length === 0 ? (
                <p className="text-xs text-[var(--muted)]">나가는 위키링크가 없습니다.</p>
              ) : (
                outgoing.map((link) => (
                  <button
                    key={link.targetPath}
                    type="button"
                    onClick={() => {
                      const resolved = resolveVaultTarget(
                        link.targetPath,
                        treeEntries,
                        activeTab?.path,
                      );
                      if (!resolved) {
                        pushToast(`대상을 찾지 못했습니다: ${link.targetPath}`, 'warning');
                        return;
                      }
                      if (resolved.ext === 'md') {
                        openTab(resolved.path);
                      } else if (resolved.ext !== 'base') {
                        openVoucher(resolved);
                      }
                      onSelectItem?.();
                    }}
                    className="flex w-full items-center gap-1.5 rounded-md px-2 py-1 text-left text-xs text-[var(--ink)] hover:bg-[var(--surface-subtle)]"
                  >
                    {link.isEmbed ? (
                      <Paperclip className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                    ) : (
                      <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                    )}
                    <span className="truncate">{link.alias}</span>
                  </button>
                ))
              )}
            </div>

            {nearbyAttachments.length > 0 && (
              <div className="space-y-1">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--muted)]">
                  폴더 첨부파일 / 바우처 ({nearbyAttachments.length})
                </div>
                {nearbyAttachments.map((asset) => (
                  <button
                    key={asset.path}
                    type="button"
                    onClick={() => {
                      openVoucher(asset);
                      onSelectItem?.();
                    }}
                    className="flex w-full items-center gap-1.5 rounded-md px-2 py-1 text-left text-xs text-[var(--ink)] hover:bg-[var(--surface-subtle)]"
                  >
                    <FileImage className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                    <span className="min-w-0 flex-1 truncate">{asset.basename}</span>
                    <span className="font-mono text-[9px] uppercase text-[var(--muted)]">
                      {asset.ext}
                    </span>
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
