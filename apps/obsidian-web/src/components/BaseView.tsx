import React, { useEffect, useMemo, useState } from 'react';
import {
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Database,
  ExternalLink,
  GanttChart,
  Kanban,
  Loader2,
  RefreshCw,
  Table2,
} from 'lucide-react';
import type { TaskNoteItem } from '../types';
import { useVault } from '../hooks/useVault';
import {
  getPropertyDisplayName,
  getRowPropertyValue,
  parseBaseYaml,
  runBaseQuery,
  selectCandidatePaths,
  type BaseContextNote,
  type BaseViewConfig,
  type EvaluatedBaseRow,
  type ParsedBaseFile,
} from '../lib/baseEngine';
import { extractWikilinkLabels, normalizeDateValue } from '../lib/frontmatter';
import { parseWikilinkInner, resolveVaultTarget } from '../lib/wikilink';
import { getNorthStarColor, getPropertyPillStyle } from '../lib/obsidianTheme';

interface BaseViewProps {
  basePath: string;
  initialViewName?: string;
  contextNote?: BaseContextNote;
  embedded?: boolean;
}

function formatSubgroupKey(raw: unknown): string {
  if (raw === null || raw === undefined || raw === '') return '';
  if (Array.isArray(raw)) {
    return raw.map((x) => String(x)).join(', ');
  }
  return String(raw);
}

function buildLabelMap(entries?: string[]): Map<string, string> {
  const map = new Map<string, string>();
  if (!entries) return map;
  for (const item of entries) {
    const idx = item.indexOf('=');
    if (idx > 0) {
      map.set(item.slice(0, idx).trim(), item.slice(idx + 1).trim());
    }
  }
  return map;
}

function prettifyRawGroupLabel(rawKey: string, labelMap: Map<string, string>): string {
  if (!rawKey) return '(미지정)';
  const mapped = labelMap.get(rawKey);
  if (mapped) return mapped;
  const labels = extractWikilinkLabels(rawKey.split(',').map((s) => s.trim()));
  if (labels.length > 0) return labels.join(' · ');
  return rawKey;
}

export const BaseView: React.FC<BaseViewProps> = ({
  basePath,
  initialViewName,
  contextNote,
  embedded = false,
}) => {
  const {
    treeEntries,
    noteRevision,
    getNote,
    loadNotesForPaths,
    getTasksForDate,
    updateTaskStatus,
    openTab,
    openVoucher,
  } = useVault();

  const resolvedBaseEntry = useMemo(
    () => resolveVaultTarget(basePath, treeEntries, contextNote?.path),
    [basePath, treeEntries, contextNote?.path],
  );
  const actualBasePath = resolvedBaseEntry?.path ?? basePath;

  const [parsedBase, setParsedBase] = useState<ParsedBaseFile | null>(null);
  const [selectedViewName, setSelectedViewName] = useState<string>(initialViewName ?? '');
  const [rows, setRows] = useState<EvaluatedBaseRow[]>([]);
  const [focusTasks, setFocusTasks] = useState<TaskNoteItem[]>([]);
  const [initialLoading, setInitialLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);
  const loadedBaseKeyRef = React.useRef<string>('');
  const [draggedPath, setDraggedPath] = useState<string | null>(null);
  const [boardFilterCol, setBoardFilterCol] = useState<string>('ALL');
  const [boardLayout, setBoardLayout] = useState<'list' | 'kanban'>('list');
  const [calendarYm, setCalendarYm] = useState(() => {
    const ctxDate = normalizeDateValue(contextNote?.frontmatter['날짜']);
    return ctxDate ? ctxDate.slice(0, 7) : new Date().toISOString().slice(0, 7);
  });

  // Load & parse `.base` file YAML
  useEffect(() => {
    let active = true;
    const isNewBase = loadedBaseKeyRef.current !== actualBasePath;
    if (isNewBase) setInitialLoading(true);
    getNote(actualBasePath)
      .then((note) => {
        if (!active) return;
        if (!note) {
          setParsedBase(null);
          setInitialLoading(false);
          return;
        }
        const parsed = parseBaseYaml(note.content);
        setParsedBase(parsed);
        const targetName =
          initialViewName && parsed.views.some((v) => v.name === initialViewName)
            ? initialViewName
            : parsed.views[0]?.name ?? '';
        setSelectedViewName(targetName);
      })
      .catch(() => {
        if (active) {
          setParsedBase(null);
          setInitialLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [actualBasePath, initialViewName, getNote]);

  const activeView: BaseViewConfig | undefined = useMemo(() => {
    if (!parsedBase) return undefined;
    return parsedBase.views.find((v) => v.name === selectedViewName) ?? parsedBase.views[0];
  }, [parsedBase, selectedViewName]);

  const contextDate = useMemo(
    () => normalizeDateValue(contextNote?.frontmatter['날짜']),
    [contextNote],
  );

  // Load candidate notes and run query — keep existing rows mounted on background refresh so scroll NEVER jumps!
  useEffect(() => {
    if (!parsedBase || !activeView) return;
    let active = true;
    const queryKey = `${actualBasePath}#${activeView.name}`;
    const isFirstForView = loadedBaseKeyRef.current !== queryKey;
    if (isFirstForView) setInitialLoading(true);
    else setIsRefreshing(true);

    (async () => {
      const candidatePaths = selectCandidatePaths(
        parsedBase,
        activeView,
        treeEntries,
        contextNote,
        180,
      );
      const notes = await loadNotesForPaths(candidatePaths);
      if (!active) return;

      const evaluated = runBaseQuery(parsedBase, activeView, notes, contextNote);

      // For focus Gantt (`오늘 걸린 목표`), load today's tasks to link goals & badges
      if (activeView.type === 'northstar-gantt' && activeView.focus && contextDate) {
        const tasks = await getTasksForDate(contextDate);
        if (!active) return;
        setFocusTasks(tasks);
      } else {
        setFocusTasks([]);
      }

      loadedBaseKeyRef.current = queryKey;
      setRows(evaluated);
      setInitialLoading(false);
      setIsRefreshing(false);
    })();

    return () => {
      active = false;
    };
  }, [
    actualBasePath,
    parsedBase,
    activeView,
    treeEntries,
    contextNote,
    contextDate,
    noteRevision,
    refreshTick,
    loadNotesForPaths,
    getTasksForDate,
  ]);

  const baseTitle = actualBasePath.split('/').pop()?.replace(/\.base$/i, '') ?? actualBasePath;

  const handleOpenNote = (path: string, newTab = false) => {
    openTab(path, { newTab });
  };

  const renderCellValue = (row: EvaluatedBaseRow, propKey: string): React.ReactNode => {
    if (propKey === 'file.name' || propKey === 'file.basename') {
      return (
        <button
          type="button"
          onClick={(e) => handleOpenNote(row.note.path, e.metaKey || e.ctrlKey)}
          className="text-left font-medium text-[var(--accent)] hover:underline"
        >
          {row.basename}
        </button>
      );
    }

    if (propKey === 'formula.진행표시' && row.progressPct !== null) {
      const rawText = String(getRowPropertyValue(row, propKey) ?? '');
      return (
        <div className="flex min-w-[120px] items-center gap-2">
          <div className="h-2 flex-1 overflow-hidden rounded-full bg-[var(--surface-subtle)]">
            <div
              className="h-full rounded-full bg-[var(--accent)] transition-all"
              style={{ width: `${row.progressPct}%` }}
            />
          </div>
          <span className="shrink-0 font-mono text-[11px] text-[var(--muted)]">
            {rawText || `${row.progressPct.toFixed(0)}%`}
          </span>
        </div>
      );
    }

    const val = getRowPropertyValue(row, propKey);
    if (val === null || val === undefined || val === '') {
      return <span className="text-[var(--muted)]/50">—</span>;
    }

    if (Array.isArray(val)) {
      return (
        <div className="flex flex-wrap gap-1">
          {val.map((item, idx) => renderSingleToken(item, idx, propKey))}
        </div>
      );
    }

    return renderSingleToken(val, 0, propKey);
  };

  const renderSingleToken = (val: unknown, idx: number, propKey = ''): React.ReactNode => {
    const str = val instanceof Date ? val.toISOString().slice(0, 10) : String(val);
    const wlMatch = str.match(/^\[\[([^\]]+)\]\]$/);
    if (wlMatch) {
      const parsed = parseWikilinkInner(wlMatch[1], false);
      return (
        <button
          key={idx}
          type="button"
          onClick={(e) => {
            const target = resolveVaultTarget(parsed.targetPath, treeEntries, actualBasePath);
            if (!target) return;
            if (target.ext === 'md' || target.ext === 'base') {
              handleOpenNote(target.path, e.metaKey || e.ctrlKey);
            } else {
              openVoucher(target);
            }
          }}
          className="inline-block rounded bg-[var(--accent-soft)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--accent)] hover:underline"
        >
          {parsed.alias}
        </button>
      );
    }
    const pillStyle =
      getPropertyPillStyle(propKey, str) ?? getPropertyPillStyle('상태', str);
    if (pillStyle) {
      return (
        <span
          key={idx}
          style={{ backgroundColor: pillStyle.bg, color: pillStyle.color }}
          className="inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold"
        >
          {str}
        </span>
      );
    }
    return <span key={idx}>{str}</span>;
  };

  // ============================================================================
  // 1. BOARD VIEW / KANBAN RENDERER (`board-view`, `kanban`)
  // ============================================================================
  const renderBoardView = (view: BaseViewConfig) => {
    const colProp = view.groupProperty ?? view.groupBy?.property ?? '상태';
    const subProp = view.subGroupProperty;
    const hiddenSet = new Set(view.hiddenGroups ?? []);
    const labelMap = buildLabelMap(view.subGroupLabels);

    const visibleRows = rows.filter((r) => {
      const colVal = String(getRowPropertyValue(r, colProp) ?? '').trim();
      return !hiddenSet.has(colVal);
    });

    const columns =
      view.columnOrder && view.columnOrder.length > 0
        ? view.columnOrder
        : view.groupOrder && view.groupOrder.length > 0
          ? view.groupOrder
          : Array.from(
              new Set(visibleRows.map((r) => String(getRowPropertyValue(r, colProp) ?? '(미지정)'))),
            );

    const cardFields = (view.order ?? []).filter((f) => f !== 'file.name');

    // Group into swimlanes if subGroupProperty is configured
    const swimlanes: Array<{ key: string; label: string; rows: EvaluatedBaseRow[] }> = [];
    if (subProp) {
      const bySub = new Map<string, EvaluatedBaseRow[]>();
      for (const r of visibleRows) {
        const key = formatSubgroupKey(getRowPropertyValue(r, subProp));
        const list = bySub.get(key) ?? [];
        list.push(r);
        bySub.set(key, list);
      }
      const orderedKeys: string[] = [];
      for (const rk of view.rowOrder ?? []) {
        if (bySub.has(rk)) orderedKeys.push(rk);
      }
      for (const k of bySub.keys()) {
        if (!orderedKeys.includes(k)) orderedKeys.push(k);
      }
      for (const k of orderedKeys) {
        const laneRows = bySub.get(k) ?? [];
        if (view.hideEmptySubGroups && laneRows.length === 0) continue;
        swimlanes.push({
          key: k,
          label: prettifyRawGroupLabel(k, labelMap),
          rows: laneRows,
        });
      }
    } else {
      swimlanes.push({ key: '__all__', label: '', rows: visibleRows });
    }

    const handleMoveCard = async (rowPath: string, nextCol: string) => {
      if (colProp === '상태' || colProp === 'note.상태') {
        await updateTaskStatus(rowPath, nextCol);
      }
    };

    const nextColumnOf = (current: string) => {
      const idx = columns.indexOf(current);
      if (idx === -1) return columns[0];
      return columns[(idx + 1) % columns.length];
    };

    if (visibleRows.length === 0) {
      return (
        <div className="py-6 text-center text-xs text-[var(--muted)]">
          표시할 항목이 없습니다.
        </div>
      );
    }

    const colCounts = new Map<string, number>();
    for (const c of columns) colCounts.set(c, 0);
    for (const r of visibleRows) {
      const cv = String(getRowPropertyValue(r, colProp) ?? '');
      colCounts.set(cv, (colCounts.get(cv) ?? 0) + 1);
    }

    const isStatusCol = colProp === '상태' || colProp === 'note.상태';

    if (boardLayout === 'list') {
      const activeCols =
        boardFilterCol === 'ALL' ? columns : columns.filter((c) => c === boardFilterCol);

      return (
        <div className="min-w-0 max-w-full space-y-2.5">
          {/* Status filter chips + compact layout switcher */}
          <div className="flex min-w-0 max-w-full items-center justify-between gap-2">
            <div
              onTouchStart={(e) => e.stopPropagation()}
              className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto overscroll-x-contain pb-0.5"
            >
              <button
                type="button"
                onClick={() => setBoardFilterCol('ALL')}
                className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                  boardFilterCol === 'ALL'
                    ? 'bg-[var(--accent)] text-white'
                    : 'bg-[var(--surface-subtle)] text-[var(--muted)]'
                }`}
              >
                전체 {visibleRows.length}
              </button>
              {columns.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setBoardFilterCol(c)}
                  className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                    boardFilterCol === c
                      ? 'bg-[var(--accent)] text-white'
                      : 'bg-[var(--surface-subtle)] text-[var(--muted)]'
                  }`}
                >
                  {c} {colCounts.get(c) ?? 0}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setBoardLayout('kanban')}
              className="shrink-0 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2 py-1 text-[10px] font-medium text-[var(--muted)]"
            >
              칸반
            </button>
          </div>

          {swimlanes.map((lane) => {
            const laneFiltered = lane.rows.filter((r) =>
              activeCols.includes(String(getRowPropertyValue(r, colProp) ?? '')),
            );
            if (laneFiltered.length === 0) return null;
            const nsColor = getNorthStarColor(lane.key);

            return (
              <div
                key={lane.key}
                style={nsColor ? { borderLeftWidth: '4px', borderLeftColor: nsColor } : undefined}
                className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--bg)]"
              >
                {lane.label && (
                  <div
                    style={
                      nsColor
                        ? {
                            backgroundColor: `color-mix(in srgb, ${nsColor} 14%, transparent)`,
                          }
                        : undefined
                    }
                    className="flex items-center justify-between border-b border-[var(--border)] bg-[var(--surface-subtle)]/70 px-3 py-1.5 text-xs font-semibold text-[var(--ink)]"
                  >
                    <span
                      style={nsColor ? { color: nsColor } : undefined}
                      className="truncate font-semibold"
                    >
                      {lane.label}
                    </span>
                    <span className="font-mono text-[11px] font-normal text-[var(--muted)]">
                      {laneFiltered.length}
                    </span>
                  </div>
                )}

                <div className="divide-y divide-[var(--border)]/60">
                  {laneFiltered.map((row) => {
                    const colVal = String(getRowPropertyValue(row, colProp) ?? '');
                    const isDone = colVal === 'Done';
                    const isProg = colVal === 'In Progress';
                    const nextCol = nextColumnOf(colVal);
                    return (
                      <div
                        key={row.note.path}
                        className="flex items-start gap-2.5 px-3 py-2.5 active:bg-[var(--surface-subtle)]/60"
                      >
                        {isStatusCol && (
                          <button
                            type="button"
                            onClick={() => void handleMoveCard(row.note.path, nextCol)}
                            aria-label={`${row.basename} 상태 변경 (${colVal} → ${nextCol})`}
                            className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 text-xs font-bold transition-transform active:scale-90 ${
                              isDone
                                ? 'border-emerald-500 bg-emerald-500 text-white'
                                : isProg
                                  ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                                  : 'border-[var(--border-strong)] bg-[var(--surface)] text-transparent'
                            }`}
                          >
                            {isDone ? '✓' : isProg ? '▶' : '·'}
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={(e) => handleOpenNote(row.note.path, e.metaKey || e.ctrlKey)}
                          className="min-w-0 flex-1 text-left"
                        >
                          <div
                            className={`text-sm font-medium leading-snug ${
                              isDone ? 'text-[var(--muted)] line-through' : 'text-[var(--ink)]'
                            }`}
                          >
                            {row.basename}
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--muted)]">
                            <span
                              className={`rounded px-1.5 py-0.5 font-medium ${
                                isDone
                                  ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                                  : isProg
                                    ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                                    : 'bg-[var(--surface-subtle)] text-[var(--muted)]'
                              }`}
                            >
                              {colVal}
                            </span>
                            {cardFields.map((f) => {
                              const v = getRowPropertyValue(row, f);
                              if (v === null || v === undefined || v === '') return null;
                              return (
                                <span key={f} className="truncate">
                                  {renderCellValue(row, f)}
                                </span>
                              );
                            })}
                          </div>
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      );
    }

    return (
      <div className="w-full min-w-0 max-w-full space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] text-[var(--muted)]">좌우로 스와이프해 컬럼을 확인하세요</span>
          <button
            type="button"
            onClick={() => setBoardLayout('list')}
            className="shrink-0 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2 py-1 text-[10px] font-medium text-[var(--muted)]"
          >
            모바일 리스트
          </button>
        </div>
        {swimlanes.map((lane) => {
          const nsColor = getNorthStarColor(lane.key);
          return (
          <div
            key={lane.key}
            style={nsColor ? { borderLeftWidth: '4px', borderLeftColor: nsColor } : undefined}
            className="w-full min-w-0 max-w-full overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--bg)]/70"
          >
            {lane.label && (
              <div
                style={
                  nsColor
                    ? {
                        backgroundColor: `color-mix(in srgb, ${nsColor} 14%, transparent)`,
                      }
                    : undefined
                }
                className="flex items-center justify-between border-b border-[var(--border)] bg-[var(--surface-subtle)]/70 px-3 py-1.5 text-xs font-semibold text-[var(--ink)]"
              >
                <span
                  style={nsColor ? { color: nsColor } : undefined}
                  className="min-w-0 truncate font-semibold"
                >
                  {lane.label}
                </span>
                <span className="shrink-0 font-mono text-[11px] font-normal text-[var(--muted)]">
                  {lane.rows.length}
                </span>
              </div>
            )}

            <div
              onTouchStart={(e) => e.stopPropagation()}
              className="w-full max-w-full overflow-x-auto overscroll-x-contain snap-x snap-mandatory p-2"
            >
              <div className="flex w-max gap-2">
              {columns.map((col) => {
                const colRows = lane.rows.filter(
                  (r) => String(getRowPropertyValue(r, colProp) ?? '') === col,
                );
                const isDoneCol = col === 'Done';
                const isProgCol = col === 'In Progress';
                return (
                  <div
                    key={col}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      const path = e.dataTransfer.getData('text/plain') || draggedPath;
                      setDraggedPath(null);
                      if (path) void handleMoveCard(path, col);
                    }}
                    className="flex min-h-[72px] w-[220px] shrink-0 snap-start flex-col rounded-lg border border-[var(--border)]/70 bg-[var(--surface)]/60 p-2"
                  >
                    <div className="mb-1.5 flex items-center justify-between text-[11px] font-semibold">
                      <span
                        className={
                          isDoneCol
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : isProgCol
                              ? 'text-[var(--accent)]'
                              : 'text-[var(--muted)]'
                        }
                      >
                        {col}
                      </span>
                      <span className="rounded-full bg-[var(--surface-subtle)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--muted)]">
                        {colRows.length}
                      </span>
                    </div>

                    <div className="space-y-1.5">
                      {colRows.map((row) => (
                        <div
                          key={row.note.path}
                          draggable
                          onDragStart={(e) => {
                            setDraggedPath(row.note.path);
                            e.dataTransfer.setData('text/plain', row.note.path);
                          }}
                          className="group rounded-lg border border-[var(--border)] bg-[var(--bg)] p-2 shadow-2xs transition-colors hover:border-[var(--accent)]/60"
                        >
                          <div className="flex items-start justify-between gap-1.5">
                            <button
                              type="button"
                              onClick={(e) => handleOpenNote(row.note.path, e.metaKey || e.ctrlKey)}
                              className={`min-w-0 flex-1 text-left text-xs font-medium leading-snug hover:text-[var(--accent)] ${
                                isDoneCol ? 'text-[var(--muted)] line-through' : 'text-[var(--ink)]'
                              }`}
                            >
                              {row.basename}
                            </button>
                            {(colProp === '상태' || colProp === 'note.상태') && (
                              <button
                                type="button"
                                onClick={() => void handleMoveCard(row.note.path, nextColumnOf(col))}
                                title={`다음 상태로 이동 → ${nextColumnOf(col)}`}
                                className="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium text-[var(--muted)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent)]"
                              >
                                →
                              </button>
                            )}
                          </div>

                          {cardFields.length > 0 && (
                            <div className="mt-1 space-y-0.5 text-[11px] text-[var(--muted)]">
                              {cardFields.map((f) => {
                                const v = getRowPropertyValue(row, f);
                                if (v === null || v === undefined || v === '') return null;
                                return (
                                  <div key={f} className="truncate">
                                    {renderCellValue(row, f)}
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
              </div>
            </div>
          </div>
          );
        })}
      </div>
    );
  };

  // ============================================================================
  // 2. NORTHSTAR GANTT RENDERER (`northstar-gantt`, including `오늘 걸린 목표`)
  // ============================================================================
  const renderGanttView = (view: BaseViewConfig) => {
    const anchorDate = contextDate || new Date().toISOString().slice(0, 10);
    const anchorMs = Date.parse(`${anchorDate}T00:00:00Z`);

    // Compute task links per goal when focus mode (`오늘 걸린 목표`)
    const taskStatsByGoal = new Map<string, { total: number; done: number }>();
    if (view.focus && focusTasks.length > 0) {
      for (const t of focusTasks) {
        for (const g of t.goals) {
          const cur = taskStatsByGoal.get(g) ?? { total: 0, done: 0 };
          cur.total += 1;
          if (t.status === 'Done') cur.done += 1;
          taskStatsByGoal.set(g, cur);
        }
      }
    }

    let ganttRows = rows;
    if (view.focus && focusTasks.length > 0) {
      ganttRows = rows.filter((r) => taskStatsByGoal.has(r.basename));
    }

    if (ganttRows.length === 0) {
      return (
        <div className="py-6 text-center text-xs text-[var(--muted)]">
          {view.focus
            ? `${anchorDate} 할 일에 연결된 목표가 없습니다.`
            : '표시할 간트 항목이 없습니다.'}
        </div>
      );
    }

    // Build window around anchorDate (`1m` -> -14d..+21d, `3m` -> -30d..+60d)
    const is3m = view.range === '3m';
    const dayMs = 86_400_000;
    const winStart = anchorMs - (is3m ? 30 : 12) * dayMs;
    const winEnd = anchorMs + (is3m ? 60 : 20) * dayMs;
    const span = winEnd - winStart;
    const todayPct = Math.max(0, Math.min(100, ((anchorMs - winStart) / span) * 100));

    const startLabel = new Date(winStart).toISOString().slice(5, 10);
    const endLabel = new Date(winEnd).toISOString().slice(5, 10);

    return (
      <div className="space-y-2">
        {/* Timeline scale header */}
        <div className="flex items-center justify-between px-1 text-[10px] font-mono text-[var(--muted)]">
          <span>{startLabel}</span>
          <span className="font-semibold text-[var(--accent)]">
            오늘 {anchorDate.slice(5)} · 목표 {ganttRows.length}개
          </span>
          <span>{endLabel}</span>
        </div>

        <div className="space-y-2">
          {ganttRows.map((row) => {
            const startISO = normalizeDateValue(row.note.frontmatter['시작일']);
            const endISO = normalizeDateValue(row.note.frontmatter['마감일']);
            const sMs = startISO ? Date.parse(`${startISO}T00:00:00Z`) : anchorMs - 5 * dayMs;
            const eMs = endISO ? Date.parse(`${endISO}T00:00:00Z`) : anchorMs + 7 * dayMs;
            const leftPct = Math.max(0, Math.min(96, ((sMs - winStart) / span) * 100));
            const rightPct = Math.max(leftPct + 3, Math.min(100, ((eMs - winStart) / span) * 100));
            const widthPct = Math.max(3, rightPct - leftPct);
            const tStat = taskStatsByGoal.get(row.basename);
            const ns = String(row.formulas['주북극성'] ?? '');

            return (
              <div
                key={row.note.path}
                className="space-y-1.5 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2.5 active:border-[var(--accent)]/60"
              >
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={(e) => handleOpenNote(row.note.path, e.metaKey || e.ctrlKey)}
                    className="min-w-0 flex-1 truncate text-left text-sm font-semibold text-[var(--ink)] hover:text-[var(--accent)]"
                  >
                    {row.basename}
                  </button>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {row.progressPct !== null && (
                      <span className="font-mono text-[11px] font-semibold text-[var(--accent)]">
                        {row.progressPct.toFixed(0)}%
                      </span>
                    )}
                    {tStat && (
                      <span className="rounded-full bg-[var(--accent-soft)] px-2 py-0.5 font-mono text-[10px] font-semibold text-[var(--accent)]">
                        할 일 {tStat.done}/{tStat.total}
                      </span>
                    )}
                  </div>
                </div>

                {(ns && ns !== '(북극성 없음)') || endISO ? (
                  <div className="flex items-center justify-between text-[10px] text-[var(--muted)]">
                    <span className="truncate">{ns !== '(북극성 없음)' ? ns : ''}</span>
                    {endISO && <span className="shrink-0 font-mono">마감 {endISO.slice(5)}</span>}
                  </div>
                ) : null}

                <div className="relative h-5 rounded-md bg-[var(--surface-subtle)]/80">
                  {/* Today marker */}
                  <div
                    className="pointer-events-none absolute bottom-0 top-0 z-10 w-[1.5px] bg-[var(--accent)]/80"
                    style={{ left: `${todayPct}%` }}
                  />
                  {/* Goal span bar */}
                  <div
                    className="absolute top-1 bottom-1 overflow-hidden rounded border border-[var(--accent)]/50 bg-[var(--accent)]/25"
                    style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                    title={`${startISO || '?'} ~ ${endISO || '?'}`}
                  >
                    {row.progressPct !== null && (
                      <div
                        className="h-full bg-[var(--accent)]/80"
                        style={{ width: `${row.progressPct}%` }}
                      />
                    )}
                  </div>
                  {/* Today dot if linked */}
                  {tStat && (
                    <div
                      className="absolute top-1/2 z-20 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[var(--bg)] bg-emerald-500"
                      style={{ left: `${todayPct}%` }}
                      title={`오늘 할 일 ${tStat.total}개 (${tStat.done} 완료)`}
                    />
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  // ============================================================================
  // 3. CALENDAR RENDERER (`calendar`)
  // ============================================================================
  const renderCalendarView = (view: BaseViewConfig) => {
    const dateProp = view.startDate ?? '날짜';
    const [yStr, mStr] = calendarYm.split('-');
    const year = Number(yStr);
    const month = Number(mStr); // 1..12
    const firstDow = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
    const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();

    const byDate = new Map<string, EvaluatedBaseRow[]>();
    for (const r of rows) {
      const iso = normalizeDateValue(getRowPropertyValue(r, dateProp));
      if (!iso || !iso.startsWith(calendarYm)) continue;
      const list = byDate.get(iso) ?? [];
      list.push(r);
      byDate.set(iso, list);
    }

    const shiftMonth = (delta: number) => {
      const d = new Date(Date.UTC(year, month - 1 + delta, 1));
      setCalendarYm(d.toISOString().slice(0, 7));
    };

    const cells: Array<{ day: number | null; iso?: string }> = [];
    for (let i = 0; i < firstDow; i++) cells.push({ day: null });
    for (let d = 1; d <= daysInMonth; d++) {
      cells.push({
        day: d,
        iso: `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
      });
    }

    return (
      <div className="space-y-2">
        <div className="flex items-center justify-between px-1">
          <button
            type="button"
            onClick={() => shiftMonth(-1)}
            className="rounded-md p-1 text-[var(--muted)] hover:bg-[var(--surface-subtle)]"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <span className="font-mono text-xs font-semibold text-[var(--ink)]">{calendarYm}</span>
          <button
            type="button"
            onClick={() => shiftMonth(1)}
            className="rounded-md p-1 text-[var(--muted)] hover:bg-[var(--surface-subtle)]"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>

        <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-medium text-[var(--muted)]">
          {['일', '월', '화', '수', '목', '금', '토'].map((w) => (
            <div key={w}>{w}</div>
          ))}
        </div>

        <div className="grid grid-cols-7 gap-1">
          {cells.map((cell, idx) => {
            const items = cell.iso ? byDate.get(cell.iso) ?? [] : [];
            return (
              <div
                key={idx}
                className={`min-h-[58px] rounded-lg border p-1 ${
                  cell.day
                    ? 'border-[var(--border)] bg-[var(--bg)]'
                    : 'border-transparent bg-transparent'
                }`}
              >
                {cell.day && (
                  <>
                    <div className="font-mono text-[10px] text-[var(--muted)]">{cell.day}</div>
                    <div className="mt-0.5 space-y-0.5">
                      {items.slice(0, 3).map((r) => {
                        const badgeProp = view.order?.[0];
                        const label = badgeProp
                          ? String(getRowPropertyValue(r, badgeProp) ?? r.basename)
                          : r.basename;
                        return (
                          <button
                            key={r.note.path}
                            type="button"
                            onClick={() => handleOpenNote(r.note.path)}
                            className="block w-full truncate rounded bg-[var(--accent-soft)] px-1 py-0.5 text-left text-[10px] font-medium text-[var(--accent)] hover:underline"
                            title={r.basename}
                          >
                            {label}
                          </button>
                        );
                      })}
                    </div>
                  </>
                )}
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  // ============================================================================
  // 4. TABLE RENDERER (`table`, `fileclass-table`, fallback)
  // ============================================================================
  const renderTableView = (view: BaseViewConfig) => {
    const columns =
      view.order && view.order.length > 0 ? view.order : ['file.name', '상태', '날짜'];

    if (rows.length === 0) {
      return (
        <div className="py-6 text-center text-xs text-[var(--muted)]">
          조건에 일치하는 노트가 없습니다.
        </div>
      );
    }

    const groupProp = view.groupBy?.property;
    const groups: Array<{ label: string; rows: EvaluatedBaseRow[] }> = [];
    if (groupProp) {
      const map = new Map<string, EvaluatedBaseRow[]>();
      for (const r of rows) {
        const key = String(getRowPropertyValue(r, groupProp) ?? '(없음)');
        const list = map.get(key) ?? [];
        list.push(r);
        map.set(key, list);
      }
      for (const [k, list] of map.entries()) {
        groups.push({ label: k, rows: list });
      }
    } else {
      groups.push({ label: '', rows });
    }

    return (
      <div
        onTouchStart={(e) => e.stopPropagation()}
        className="w-full max-w-full overflow-x-auto overscroll-x-contain rounded-lg border border-[var(--border)]"
      >
        <table className="w-full border-collapse text-xs">
          <thead className="bg-[var(--surface-subtle)]/90">
            <tr>
              {columns.map((col) => (
                <th
                  key={col}
                  className="whitespace-nowrap border-b border-[var(--border)] px-2.5 py-2 text-left text-[11px] font-semibold text-[var(--muted)]"
                >
                  {parsedBase ? getPropertyDisplayName(parsedBase, col) : col}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {groups.map((grp) => (
              <React.Fragment key={grp.label || '__all__'}>
                {grp.label && (
                  <tr className="bg-[var(--surface-subtle)]/40">
                    <td
                      colSpan={columns.length}
                      className="border-b border-[var(--border)] px-2.5 py-1.5 text-[11px] font-bold text-[var(--ink)]"
                    >
                      {grp.label} ({grp.rows.length})
                    </td>
                  </tr>
                )}
                {grp.rows.map((row) => (
                  <tr
                    key={row.note.path}
                    className="border-b border-[var(--border)]/70 last:border-b-0 hover:bg-[var(--surface-subtle)]/40"
                  >
                    {columns.map((col) => (
                      <td key={col} className="max-w-[260px] px-2.5 py-2 align-top">
                        {renderCellValue(row, col)}
                      </td>
                    ))}
                  </tr>
                ))}
              </React.Fragment>
            ))}
          </tbody>
        </table>
      </div>
    );
  };

  const ViewIcon =
    activeView?.type === 'board-view' || activeView?.type === 'kanban'
      ? Kanban
      : activeView?.type === 'northstar-gantt'
        ? GanttChart
        : activeView?.type === 'calendar'
          ? CalendarIcon
          : Table2;

  return (
    <div
      className={`w-full min-w-0 max-w-full overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)]/80 ${
        embedded ? 'my-3' : ''
      }`}
    >
      {/* Header Bar */}
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-3 py-2">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <ViewIcon className="h-4 w-4 shrink-0 text-[var(--accent)]" />
          <span className="min-w-0 truncate text-xs font-bold text-[var(--ink)]">{baseTitle}</span>

          {parsedBase && parsedBase.views.length > 0 && (
            <select
              value={activeView?.name ?? ''}
              onChange={(e) => setSelectedViewName(e.target.value)}
              className="min-w-0 max-w-[160px] rounded-md border border-[var(--border)] bg-[var(--bg)] px-2 py-0.5 text-[11px] font-medium text-[var(--ink)] focus:border-[var(--accent)] focus:outline-none"
            >
              {parsedBase.views.map((v) => (
                <option key={v.name} value={v.name}>
                  {v.name}
                </option>
              ))}
            </select>
          )}

          {!initialLoading && (
            <span className="shrink-0 font-mono text-[10px] text-[var(--muted)]">
              {rows.length}건
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => setRefreshTick((t) => t + 1)}
            className="rounded-md p-1 text-[var(--muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink)]"
            title="Base 다시 계산"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${initialLoading || isRefreshing ? 'animate-spin' : ''}`} />
          </button>
          {embedded && (
            <button
              type="button"
              onClick={() => openTab(actualBasePath, { newTab: true })}
              className="rounded-md p-1 text-[var(--muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink)]"
              title="Base 새 탭으로 크게 열기"
            >
              <ExternalLink className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Body */}
      <div className="min-w-0 max-w-full p-2.5">
        {initialLoading ? (
          <div className="flex items-center justify-center gap-2 py-6 text-xs text-[var(--muted)]">
            <Loader2 className="h-4 w-4 animate-spin text-[var(--accent)]" />
            <span>{baseTitle} 뷰 계산 중...</span>
          </div>
        ) : !parsedBase || !activeView ? (
          <div className="flex items-center gap-2 py-4 text-xs text-[var(--muted)]">
            <Database className="h-4 w-4" />
            <span>`.base` 파일을 찾을 수 없거나 파싱할 수 없습니다: {actualBasePath}</span>
          </div>
        ) : activeView.type === 'board-view' || activeView.type === 'kanban' ? (
          renderBoardView(activeView)
        ) : activeView.type === 'northstar-gantt' ? (
          renderGanttView(activeView)
        ) : activeView.type === 'calendar' ? (
          renderCalendarView(activeView)
        ) : (
          renderTableView(activeView)
        )}
      </div>
    </div>
  );
};
