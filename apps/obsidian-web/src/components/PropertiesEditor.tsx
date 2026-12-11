import React, { useState } from 'react';
import { ChevronDown, ChevronRight, Plus, Trash2, X } from 'lucide-react';
import { parseWikilinkInner, resolveVaultTarget } from '../lib/wikilink';
import { getPropertyPillStyle } from '../lib/obsidianTheme';
import { useVault } from '../hooks/useVault';

interface PropertiesEditorProps {
  notePath: string;
  frontmatter: Record<string, unknown>;
  onSetProperty: (key: string, value: unknown) => void;
  onRemoveProperty: (key: string) => void;
}

const STATUS_PRESETS = [
  '하는 중',
  '다 함',
  'Not Started',
  'In Progress',
  'Done',
  '확정',
  '확정 일부',
  '미정',
];

export const PropertiesEditor: React.FC<PropertiesEditorProps> = ({
  notePath,
  frontmatter,
  onSetProperty,
  onRemoveProperty,
}) => {
  const { treeEntries, openTab } = useVault();
  const [open, setOpen] = useState(false);
  const [addingProp, setAddingProp] = useState(false);
  const [newKey, setNewKey] = useState('');
  const [newVal, setNewVal] = useState('');
  const [arrayInputKey, setArrayInputKey] = useState<string | null>(null);
  const [arrayInputVal, setArrayInputVal] = useState('');

  const entries = Object.entries(frontmatter);

  const handleAddProperty = (e: React.FormEvent) => {
    e.preventDefault();
    const k = newKey.trim();
    if (!k) return;
    onSetProperty(k, newVal.trim());
    setNewKey('');
    setNewVal('');
    setAddingProp(false);
    setOpen(true);
  };

  const renderChip = (item: unknown, key: string, idx: number, arr: unknown[]) => {
    const str = String(item);
    const wlMatch = str.match(/^\[\[([^\]]+)\]\]$/);
    const label = wlMatch ? parseWikilinkInner(wlMatch[1], false).alias : str;
    const target = wlMatch ? parseWikilinkInner(wlMatch[1], false).targetPath : null;

    return (
      <span
        key={`${key}-${idx}`}
        className="inline-flex items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 text-xs"
      >
        {target ? (
          <button
            type="button"
            onClick={() => {
              const resolved = resolveVaultTarget(target, treeEntries, notePath);
              if (resolved && resolved.ext === 'md') openTab(resolved.path);
            }}
            className="font-medium text-[var(--accent)] hover:underline"
          >
            {label}
          </button>
        ) : (
          <span className="text-[var(--ink)]">{key === 'tags' ? `#${label}` : label}</span>
        )}
        <button
          type="button"
          onClick={() => {
            const next = arr.filter((_, i) => i !== idx);
            onSetProperty(key, next);
          }}
          className="text-[var(--muted)] hover:text-red-500"
          aria-label="항목 제거"
        >
          <X className="h-3 w-3" />
        </button>
      </span>
    );
  };

  return (
    <div className="mb-3 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)]/70">
      <div className="flex items-center justify-between px-3 py-2">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="flex items-center gap-1.5 text-xs font-semibold text-[var(--muted)] hover:text-[var(--ink)]"
        >
          {open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
          <span>Properties</span>
          <span className="font-mono text-[11px] font-normal opacity-75">({entries.length})</span>
        </button>

        <div className="flex items-center gap-1.5">
          {!open && frontmatter['상태'] ? (() => {
            const st = String(frontmatter['상태']);
            const pill = getPropertyPillStyle('상태', st);
            return (
              <span
                style={pill ? { backgroundColor: pill.bg, color: pill.color } : undefined}
                className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 text-[11px] font-semibold text-[var(--ink)]"
              >
                {st}
              </span>
            );
          })() : null}
          {!open && frontmatter['점수'] !== undefined && frontmatter['점수'] !== null && String(frontmatter['점수']) !== '' ? (
            <span className="rounded bg-[var(--accent-soft)] px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[var(--accent)]">
              {String(frontmatter['점수'])}점
            </span>
          ) : null}
          <button
            type="button"
            onClick={() => {
              setOpen(true);
              setAddingProp((v) => !v);
            }}
            className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[11px] font-medium text-[var(--muted)] hover:bg-[var(--surface)] hover:text-[var(--ink)]"
          >
            <Plus className="h-3 w-3" />
            속성
          </button>
        </div>
      </div>

      {open && (
        <div className="border-t border-[var(--border)] px-3 py-2.5 space-y-2">
          {entries.length === 0 && !addingProp && (
            <p className="text-xs text-[var(--muted)]">설정된 속성이 없습니다.</p>
          )}

          {entries.map(([key, val]) => {
            const isArray = Array.isArray(val) || key === 'tags';
            const isDateKey = key === '날짜' || key === '시작일' || key === '작성일' || key === '수정일';
            const isStatusKey = key === '상태';
            const isNumberKey =
              typeof val === 'number' ||
              ['점수', '평균몰입도', '누수시간', '할당시간'].includes(key);

            return (
              <div
                key={key}
                className="group grid grid-cols-[100px_1fr_auto] items-start gap-2 text-xs sm:grid-cols-[120px_1fr_auto]"
              >
                <div className="truncate pt-1.5 font-medium text-[var(--muted)]" title={key}>
                  {key}
                </div>

                <div className="min-w-0">
                  {isArray ? (
                    <div className="flex flex-wrap items-center gap-1 pt-0.5">
                      {(Array.isArray(val) ? val : val ? [val] : []).map((item, idx, arr) =>
                        renderChip(item, key, idx, arr),
                      )}
                      {arrayInputKey === key ? (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            const v = arrayInputVal.trim();
                            if (v) {
                              const current = Array.isArray(val) ? val : val ? [val] : [];
                              onSetProperty(key, [...current, v]);
                            }
                            setArrayInputVal('');
                            setArrayInputKey(null);
                          }}
                          className="inline-flex"
                        >
                          <input
                            autoFocus
                            type="text"
                            value={arrayInputVal}
                            onChange={(e) => setArrayInputVal(e.target.value)}
                            onBlur={() => setArrayInputKey(null)}
                            placeholder="값 입력..."
                            className="w-24 rounded border border-[var(--accent)] bg-[var(--surface)] px-1.5 py-0.5 text-xs text-[var(--ink)] focus:outline-none"
                          />
                        </form>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setArrayInputKey(key);
                            setArrayInputVal('');
                          }}
                          className="rounded px-1.5 py-0.5 text-[11px] text-[var(--muted)] hover:bg-[var(--surface)] hover:text-[var(--ink)]"
                        >
                          + 추가
                        </button>
                      )}
                    </div>
                  ) : isStatusKey ? (() => {
                    const strVal = val === null || val === undefined ? '' : String(val);
                    const pill = getPropertyPillStyle(key, strVal);
                    return (
                      <select
                        value={strVal}
                        onChange={(e) => onSetProperty(key, e.target.value)}
                        style={pill ? { backgroundColor: pill.bg, color: pill.color } : undefined}
                        className="w-full max-w-[200px] rounded-full border border-transparent bg-[var(--surface)] px-2.5 py-1 text-xs font-semibold text-[var(--ink)] hover:border-[var(--border)] focus:border-[var(--accent)] focus:outline-none"
                      >
                        {!STATUS_PRESETS.includes(strVal) && val ? (
                          <option value={strVal}>{strVal}</option>
                        ) : null}
                        <option value="">(비어 있음)</option>
                        {STATUS_PRESETS.map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                    );
                  })() : isDateKey ? (
                    <input
                      type="date"
                      value={val instanceof Date ? val.toISOString().slice(0, 10) : String(val ?? '').slice(0, 10)}
                      onChange={(e) => onSetProperty(key, e.target.value)}
                      className="rounded-lg border border-transparent bg-[var(--surface)] px-2 py-1 font-mono text-xs text-[var(--ink)] hover:border-[var(--border)] focus:border-[var(--accent)] focus:outline-none"
                    />
                  ) : (() => {
                    const strVal = val === null || val === undefined ? '' : String(val);
                    const pill = getPropertyPillStyle(key, strVal);
                    return (
                      <input
                        type={isNumberKey ? 'number' : 'text'}
                        step={key === '평균몰입도' ? '0.1' : 'any'}
                        defaultValue={strVal}
                        key={`${notePath}-${key}-${strVal}`}
                        style={pill ? { backgroundColor: pill.bg, color: pill.color } : undefined}
                        onBlur={(e) => {
                          const raw = e.target.value;
                          const prevStr = val === null || val === undefined ? '' : String(val);
                          if (raw === prevStr) return;
                          if (isNumberKey) {
                            onSetProperty(key, raw === '' ? null : Number(raw));
                          } else {
                            onSetProperty(key, raw);
                          }
                        }}
                        placeholder="(비어 있음)"
                        className={`w-full border border-transparent px-2.5 py-1 text-xs placeholder:text-[var(--muted)]/60 hover:border-[var(--border)] focus:border-[var(--accent)] focus:outline-none ${
                          pill
                            ? 'max-w-[140px] rounded-full font-semibold'
                            : 'rounded-lg bg-transparent text-[var(--ink)] hover:bg-[var(--surface)] focus:bg-[var(--surface)]'
                        }`}
                      />
                    );
                  })()}
                </div>

                <button
                  type="button"
                  onClick={() => onRemoveProperty(key)}
                  className="mt-1 rounded p-1 text-[var(--muted)] opacity-40 hover:bg-[var(--surface)] hover:text-red-500 hover:opacity-100"
                  title="속성 삭제"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            );
          })}

          {addingProp && (
            <form
              onSubmit={handleAddProperty}
              className="flex flex-wrap items-center gap-1.5 border-t border-[var(--border)] pt-2"
            >
              <input
                autoFocus
                type="text"
                value={newKey}
                onChange={(e) => setNewKey(e.target.value)}
                placeholder="속성 이름"
                className="w-28 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-xs text-[var(--ink)] focus:border-[var(--accent)] focus:outline-none"
              />
              <input
                type="text"
                value={newVal}
                onChange={(e) => setNewVal(e.target.value)}
                placeholder="값"
                className="min-w-0 flex-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-xs text-[var(--ink)] focus:border-[var(--accent)] focus:outline-none"
              />
              <button
                type="submit"
                className="rounded-lg bg-[var(--accent)] px-2.5 py-1 text-xs font-semibold text-white"
              >
                추가
              </button>
            </form>
          )}
        </div>
      )}
    </div>
  );
};
