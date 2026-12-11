import { useState } from 'react';
import { SlidersHorizontal, Clock, ChevronDown, ChevronUp, Sparkles } from 'lucide-react';
import { CHUNKING_PRESETS, type CaptionPresetId, type ChunkingOptions } from '../types';

interface CaptionToolsBarProps {
  chunkingOptions: ChunkingOptions;
  hasRawSource: boolean;
  hasCues: boolean;
  onApplyPreset: (preset: CaptionPresetId) => void;
  onUpdateCustomOptions: (next: ChunkingOptions) => void;
  onShiftTime: (deltaSeconds: number) => void;
}

const PRESET_BUTTONS: Array<{ id: CaptionPresetId; label: string; hint: string }> = [
  { id: 'shorts', label: '쇼츠·릴스 (캡컷)', hint: '1줄 14자' },
  { id: 'youtube', label: '유튜브 일반', hint: '2줄 20자' },
  { id: 'sentence', label: '문장·대본', hint: '문장 단위' },
  { id: 'raw', label: 'AI 원본', hint: '원래 구간' },
];

export function CaptionToolsBar({
  chunkingOptions,
  hasRawSource,
  hasCues,
  onApplyPreset,
  onUpdateCustomOptions,
  onShiftTime,
}: CaptionToolsBarProps) {
  const [showCustom, setShowCustom] = useState(false);

  return (
    <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3.5 space-y-3">
      {/* Preset Row */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-bold text-[var(--ink)]">
          <Sparkles className="h-3.5 w-3.5 text-cyan-400" />
          <span>캡컷 자막 분할 프리셋</span>
        </div>

        <button
          type="button"
          onClick={() => setShowCustom((v) => !v)}
          className="inline-flex items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface-elevated)] px-2 py-1 text-[11px] font-medium text-[var(--muted)] transition hover:text-[var(--ink)] cursor-pointer"
        >
          <SlidersHorizontal className="h-3 w-3" />
          <span>세부 조절</span>
          {showCustom ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
        </button>
      </div>

      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
        {PRESET_BUTTONS.map((btn) => {
          const active = chunkingOptions.preset === btn.id;
          return (
            <button
              key={btn.id}
              type="button"
              disabled={!hasRawSource && !hasCues}
              onClick={() => onApplyPreset(btn.id)}
              title={
                btn.id !== 'raw' && btn.id !== 'custom'
                  ? CHUNKING_PRESETS[btn.id].description
                  : '추출된 원본 세그먼트 유지'
              }
              className={`flex flex-col items-start rounded-xl border px-2.5 py-2 text-left transition disabled:opacity-40 cursor-pointer ${
                active
                  ? 'border-cyan-400/60 bg-cyan-500/15 text-cyan-100'
                  : 'border-[var(--border)] bg-[var(--surface-elevated)]/70 text-[var(--ink)] hover:border-[var(--border-strong)]'
              }`}
            >
              <span className="text-xs font-bold leading-tight">{btn.label}</span>
              <span className="mt-0.5 text-[10px] text-[var(--muted)]">{btn.hint}</span>
            </button>
          );
        })}
      </div>

      {/* Expandable Custom Chunking Options */}
      {showCustom && (
        <div className="grid grid-cols-1 gap-3 rounded-xl border border-[var(--border)] bg-[var(--bg)]/70 p-3 sm:grid-cols-3">
          <div>
            <div className="mb-1 flex items-center justify-between text-[11px]">
              <span className="text-[var(--muted)]">줄당 최대 글자</span>
              <span className="font-mono font-semibold text-sky-300">
                {chunkingOptions.maxCharsPerLine}자
              </span>
            </div>
            <input
              type="range"
              min={8}
              max={50}
              value={chunkingOptions.maxCharsPerLine}
              onChange={(e) =>
                onUpdateCustomOptions({
                  ...chunkingOptions,
                  preset: 'custom',
                  maxCharsPerLine: Number(e.target.value),
                })
              }
              className="w-full accent-sky-400"
            />
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between text-[11px]">
              <span className="text-[var(--muted)]">자막 최대 시간</span>
              <span className="font-mono font-semibold text-sky-300">
                {chunkingOptions.maxDurationSec.toFixed(1)}초
              </span>
            </div>
            <input
              type="range"
              min={1.2}
              max={8}
              step={0.2}
              value={chunkingOptions.maxDurationSec}
              onChange={(e) =>
                onUpdateCustomOptions({
                  ...chunkingOptions,
                  preset: 'custom',
                  maxDurationSec: Number(e.target.value),
                })
              }
              className="w-full accent-sky-400"
            />
          </div>

          <div className="flex flex-col justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] text-[var(--muted)]">줄 수:</span>
              {([1, 2] as const).map((lines) => (
                <button
                  key={lines}
                  type="button"
                  onClick={() =>
                    onUpdateCustomOptions({
                      ...chunkingOptions,
                      preset: 'custom',
                      maxLines: lines,
                    })
                  }
                  className={`rounded-md px-2 py-0.5 text-[11px] font-semibold cursor-pointer ${
                    chunkingOptions.maxLines === lines
                      ? 'bg-sky-500/25 text-sky-200 border border-sky-400/50'
                      : 'bg-[var(--surface)] text-[var(--muted)] border border-[var(--border)]'
                  }`}
                >
                  {lines}줄
                </button>
              ))}
            </div>
            <label className="flex items-center gap-1.5 text-[11px] text-[var(--ink)] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={chunkingOptions.stripPunctuation}
                onChange={(e) =>
                  onUpdateCustomOptions({
                    ...chunkingOptions,
                    preset: 'custom',
                    stripPunctuation: e.target.checked,
                  })
                }
                className="accent-cyan-400"
              />
              <span>마침표 · 쉼표 자동 제거</span>
            </label>
          </div>
        </div>
      )}

      {/* Global Sync Time Shift Row */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] pt-2.5">
        <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--muted)]">
          <Clock className="h-3.5 w-3.5 text-sky-400" />
          <span>전체 싱크 조절</span>
        </div>
        <div className="flex flex-wrap items-center gap-1">
          {[
            { delta: -0.5, label: '-0.5s' },
            { delta: -0.1, label: '-0.1s' },
            { delta: 0.1, label: '+0.1s' },
            { delta: 0.5, label: '+0.5s' },
          ].map((btn) => (
            <button
              key={btn.label}
              type="button"
              disabled={!hasCues}
              onClick={() => onShiftTime(btn.delta)}
              className="rounded-lg border border-[var(--border)] bg-[var(--surface-elevated)] px-2 py-1 font-mono text-[11px] font-medium text-[var(--ink)] transition hover:border-sky-400/50 hover:text-sky-300 disabled:opacity-40 cursor-pointer"
            >
              {btn.label}
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
