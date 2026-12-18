import React, { useEffect, useId, useState } from 'react';

interface MermaidBlockProps {
  code: string;
}

function isDarkTheme(): boolean {
  const root = document.documentElement;
  if (root.classList.contains('dark')) return true;
  if (root.classList.contains('light')) return false;
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export const MermaidBlock: React.FC<MermaidBlockProps> = ({ code }) => {
  const reactId = useId().replace(/:/g, '');
  const [svg, setSvg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setSvg(null);
    setError(null);

    (async () => {
      try {
        const mermaid = (await import('mermaid')).default;
        mermaid.initialize({
          startOnLoad: false,
          securityLevel: 'strict',
          theme: isDarkTheme() ? 'dark' : 'neutral',
          fontFamily: 'Noto Sans KR, Apple SD Gothic Neo, sans-serif',
        });
        const rendered = await mermaid.render(`vp-mmd-${reactId}-${Date.now()}`, code);
        if (!cancelled) setSvg(rendered.svg);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : '다이어그램을 그리지 못했습니다.');
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [code, reactId]);

  if (error) {
    return (
      <div className="my-3 overflow-x-auto rounded-xl border border-amber-500/40 bg-amber-500/8 p-3">
        <div className="mb-2 text-xs font-semibold text-amber-600 dark:text-amber-300">
          Mermaid 렌더 실패
        </div>
        <pre className="whitespace-pre-wrap text-[12px] text-[var(--muted)]">{code}</pre>
      </div>
    );
  }

  if (!svg) {
    return (
      <div className="my-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-4 text-xs text-[var(--muted)]">
        다이어그램 그리는 중...
      </div>
    );
  }

  return (
    <div
      className="vp-mermaid my-3 overflow-x-auto rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3"
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
};
