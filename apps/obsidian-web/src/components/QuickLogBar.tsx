import React, { useState } from 'react';
import { Clock, Send } from 'lucide-react';
import { useVault } from '../hooks/useVault';

interface QuickLogBarProps {
  dateISO: string;
}

export const QuickLogBar: React.FC<QuickLogBarProps> = ({ dateISO }) => {
  const { config, updateConfig, quickLogToday } = useVault();
  const [text, setText] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = text.trim();
    if (!cleaned || submitting) return;
    setSubmitting(true);
    try {
      await quickLogToday(dateISO, cleaned, config.quickLogTimestamp);
      setText('');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form
      onSubmit={(e) => void handleSubmit(e)}
      className="flex items-center gap-2 rounded-2xl border border-[var(--border-strong)] bg-[var(--surface)]/95 p-1.5 shadow-lg backdrop-blur"
    >
      <button
        type="button"
        onClick={() => void updateConfig({ quickLogTimestamp: !config.quickLogTimestamp })}
        title={config.quickLogTimestamp ? '시각 자동 포함 ON (탭해서 끄기)' : '시각 자동 포함 OFF (탭해서 켜기)'}
        className={`inline-flex shrink-0 items-center gap-1 rounded-xl px-2.5 py-2 font-mono text-[11px] font-medium transition-colors ${
          config.quickLogTimestamp
            ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
            : 'bg-[var(--surface-subtle)] text-[var(--muted)]'
        }`}
      >
        <Clock className="h-3.5 w-3.5" />
        {config.quickLogTimestamp ? 'HH:mm' : 'OFF'}
      </button>

      <input
        type="text"
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="잡다한 기록 한 줄 추가..."
        className="min-w-0 flex-1 bg-transparent px-1 py-1.5 text-sm text-[var(--ink)] placeholder:text-[var(--muted)] focus:outline-none"
      />

      <button
        type="submit"
        disabled={!text.trim() || submitting}
        aria-label="기록 추가"
        className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--accent)] text-white transition-opacity disabled:opacity-40"
      >
        <Send className="h-4 w-4" />
      </button>
    </form>
  );
};
