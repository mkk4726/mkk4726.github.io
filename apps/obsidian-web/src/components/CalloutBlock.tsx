import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Info,
  Lightbulb,
  StickyNote,
} from 'lucide-react';
import { calloutTone, type CalloutFold } from '../lib/callout';

interface CalloutBlockProps {
  kind: string;
  title: string;
  fold: CalloutFold;
  children: React.ReactNode;
}

export const CalloutBlock: React.FC<CalloutBlockProps> = ({ kind, title, fold, children }) => {
  const foldable = fold !== 'none';
  const [open, setOpen] = useState(fold !== 'collapsed');
  const tone = calloutTone(kind);

  const toneClass =
    tone === 'warning'
      ? 'border-amber-500/40 bg-amber-500/8'
      : tone === 'tip'
        ? 'border-emerald-500/40 bg-emerald-500/8'
        : tone === 'note'
          ? 'border-[var(--border-strong)] bg-[var(--surface)]'
          : 'border-blue-500/35 bg-blue-500/8';

  const Icon =
    tone === 'warning'
      ? AlertTriangle
      : tone === 'tip'
        ? kind === 'success' || kind === 'check' || kind === 'done'
          ? CheckCircle2
          : Lightbulb
        : tone === 'note'
          ? StickyNote
          : Info;

  return (
    <div className={`my-3 rounded-xl border px-3.5 py-2.5 text-sm text-[var(--ink)] ${toneClass}`}>
      <button
        type="button"
        disabled={!foldable}
        onClick={() => foldable && setOpen((v) => !v)}
        className="flex w-full items-center gap-1.5 text-left font-semibold disabled:cursor-default"
        aria-expanded={foldable ? open : undefined}
      >
        {foldable ? (
          open ? (
            <ChevronDown className="h-4 w-4 shrink-0 text-[var(--muted)]" />
          ) : (
            <ChevronRight className="h-4 w-4 shrink-0 text-[var(--muted)]" />
          )
        ) : (
          <Icon className="h-4 w-4 shrink-0" />
        )}
        {foldable && <Icon className="h-4 w-4 shrink-0" />}
        <span className="min-w-0 flex-1">{title}</span>
      </button>
      {open && children ? <div className="mt-1 space-y-1 text-[13.5px]">{children}</div> : null}
    </div>
  );
};
